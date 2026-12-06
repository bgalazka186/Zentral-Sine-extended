"use strict";
/* P4 — idle work budget.
 *
 * The open issue this guards: with Zentral on, a window at rest still costs main-thread time. A repeating timer or
 * a never-ending animation is the kind of thing that does that, so both are budgeted here.
 *   1. Every setInterval() call site in the shipped sources is listed, with the reason it is not idle work.
 *   2. Every timer that re-arms itself has a bound (a deadline, a retry list, a counter or a queue).
 *   3. Every infinite CSS animation is switched off by the level-1 effects sheet.
 * A new interval, a new self-rearming timer or a new infinite animation fails this file until it is listed.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const TREES = ["extension", "zentral", "additional", "loader"];
const SKIP = new Set([".git", "node_modules", "upstream", "patches", "docs", "tools", "tests", ".kilo"]);
const rel = (file) => path.relative(ROOT, file).split(path.sep).join("/");

const scripts = [];
const sheets = [];
for (const tree of TREES) {
  (function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (SKIP.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.css$/.test(entry.name)) sheets.push(full);
      else if (/\.(js|mjs|uc\.js)$/.test(entry.name) && !/\.standalone\.uc\.js$/.test(entry.name)) scripts.push(full);
    }
  })(path.join(ROOT, tree));
}
scripts.sort();
sheets.sort();
const source = new Map(scripts.map((file) => [rel(file), fs.readFileSync(file, "utf8")]));

/* ------------------------------------------------------------------ 1. intervals */
// file -> { count, why }. `why` is the review note: what keeps this interval from being idle work.
const INTERVALS = {
  "additional/video/ZentralVideoPreview.uc.js": {
    count: 3,
    why: "discovery, source-visibility and caption timers of the preview; scanIntervalMs() answers 0 while the pause switch is held (level 1). The queue's transport sample is no longer a setInterval: it is one self-rescheduling read (1 s playing, 2.5 s paused, 5 s hidden) owned by the queue card and cancelled when the card closes",
  },
  "additional/video/content/ZentralVideoActor.sys.mjs": {
    count: 2,
    why: "draw and monitor of ONE preview session in the page; nothing is created until the parent starts a session",
  },
  "additional/video/content/ZentralVideoBasicFrame.js": {
    count: 1,
    why: "30 fps canvas copy of ONE preview session",
  },
  "additional/video/content/ZentralVideoFrame.js": {
    count: 2,
    why: "draw and monitor of ONE preview session in the page",
  },
  "extension/panels/ZentralPanels.uc.js": {
    count: 2,
    why: "the scope's interval wrapper, and the panel fallback poll: off unless periodic_fallback_polling is on (default false) and stopped while the pause switch is held",
  },
  "zentral/apps/controllers/ZentralAppNotifications.js": {
    count: 1,
    why: "app badge poll: needs badge_poll_interval_ms > 0 (default 0) and at least one app",
  },
  "extension/performance/ZentralPerfHarness.uc.js": {
    count: 1,
    why: "the 100 ms heartbeat of ONE measurement: the harness is inert until the owner calls it, and the timer is cleared when the measurement returns",
  },
};

const intervalCounts = {};
for (const [file, text] of source) {
  const lines = text.split("\n").filter(
    (line) =>
      /(^|[^\w$])(?:[\w$]+\.)?setInterval\(/.test(line) &&
      !/\b(?:const|let|var|function)\s+setInterval\b/.test(line),
  );
  if (lines.length) intervalCounts[file] = lines.length;
}

/* ------------------------------------------------------------------ 2. self-rearming timers */
// A function that passes its own name to setTimeout / setInterval / requestIdleCallback / requestAnimationFrame.
const BOUND = [
  /(?:Date\.now\(\)|performance\.now\(\))\s*-\s*\w+\s*[<>]=?\s*[\w.]+/, // a deadline (a number or a named limit)
  /\bdelays\.length\b/, // a fixed list of retry delays
  /\b(?:tries|attempts|waited|attempt|index|remaining)\b[^\n;]{0,14}[<>]=?\s*(?:\d|delays)/, // a counter
  /\bqueue\.size\b/, // drains a queue
  /\bif\s*\(\s*!\s*(?:\w+\s*\?\s*\w+\s*\.\s*\w+\s*:\s*)?delay\s*\)\s*return\b/, // no player, no next deadline
];
const TIMERS = "setTimeout|setInterval|requestIdleCallback|requestAnimationFrame";
const chains = new Map();
for (const [file, text] of source) {
  const names = new Set();
  for (const match of text.matchAll(new RegExp(`\\b(?:${TIMERS})\\(\\s*([A-Za-z_$][\\w$]*)\\b`, "g"))) names.add(match[1]);
  for (const name of names) {
    const escaped = name.replace(/\$/g, "\\$");
    const declaration = new RegExp(
      `(?:function\\s+${escaped}\\s*\\(|(?:const|let|var)\\s+${escaped}\\s*=\\s*(?:async\\s*)?(?:function\\s*\\(|\\([^)]*\\)\\s*=>|[A-Za-z_$][\\w$]*\\s*=>))`,
      "g",
    );
    for (const found of text.matchAll(declaration)) {
      const open = text.indexOf("{", found.index);
      if (open < 0) continue;
      let depth = 0;
      let close = -1;
      for (let index = open; index < text.length; index++) {
        if (text[index] === "{") depth++;
        else if (text[index] === "}" && --depth === 0) {
          close = index;
          break;
        }
      }
      if (close < 0) continue;
      const body = text.slice(open, close + 1);
      if (!new RegExp(`\\b(?:${TIMERS})\\(\\s*${escaped}\\b`).test(body)) continue;
      const key = `${file}::${name}`;
      const bounded = BOUND.some((pattern) => pattern.test(body));
      if (!chains.has(key)) chains.set(key, { bounded, raf: /requestAnimationFrame\(\s*/.test(body) && new RegExp(`requestAnimationFrame\\(\\s*${escaped}\\b`).test(body) });
      else if (!bounded) chains.get(key).bounded = false;
    }
  }
}
const CHAINS = [
  "additional/folders/ZentralColorfulFolders.uc.js::poll",
  "additional/folders/ZentralColorfulFolders.uc.js::waitUntilClosed",
  "additional/notes/ZentralNotes.uc.js::check",
  "additional/notes/ZentralNotes.uc.js::retryTick",
  // §10.4 / VQ-1.13: the resume poll of a Notes video. It exists only while a video is mounted in a note; its pacing
  // is a FIXED LIST of retry delays (5 s, 10 s, 20 s, then every 30 s) rather than the old three-strikes stop, so a
  // slow start or an ad no longer costs the note its position; and the player lease's onRelease (unload, close, sheet
  // teardown) is what ends it. `notesClockDelay` is covered by `video-skip-failed`.
  "additional/notes/ZentralNotes.uc.js::tick",
  "additional/tabs/startup/ZentralStartup.uc.js::pump",
  "additional/video/ZentralVideoPreview.uc.js::schedulePoll",
  "additional/video/content/ZentralVideoActor.sys.mjs::tick",
  "additional/video/content/ZentralVideoFrame.js::tick",

  "extension/panels/ZentralPanels.uc.js::hideWhenReady",
  "extension/panels/styling/ZentralPanelStyles.uc.js::deliver",
  "zentral/apps/controllers/ZentralPanelPosition.js::rafLoop",
];
// Chains that exist only while a measurement is running. They are listed with the reason instead of a bound, and
// the file that owns them is checked to be inert until it is called.
const MEASUREMENT_ONLY = {
  "loader/ZentralRuntime.js::tick": "Explicit two-second diagnostics sample with a three-second background timeout; never started by window initialization.",
  "extension/performance/ZentralPerfHarness.uc.js::tick":
    "the frame sampler of ONE measurement: measure() starts it, the measurement's finally sets stopped and cancels the frame, and nothing creates it before the owner calls the harness",
};

/* ------------------------------------------------------------------ 3. infinite animations */
function cssRules(text) {
  const src = text.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [];
  let index = 0;
  while (index < src.length) {
    const open = src.indexOf("{", index);
    if (open < 0) break;
    const prelude = src.slice(index, open).trim();
    let depth = 0;
    let close = -1;
    for (let cursor = open; cursor < src.length; cursor++) {
      if (src[cursor] === "{") depth++;
      else if (src[cursor] === "}" && --depth === 0) {
        close = cursor;
        break;
      }
    }
    if (close < 0) break;
    const body = src.slice(open + 1, close);
    if (prelude.startsWith("@")) rules.push(...cssRules(body));
    else rules.push({ selector: prelude, body });
    index = close + 1;
  }
  return rules;
}
// Top-level comma split: a comma inside :is(...), :not(...), [attr="a,b"] is not a separator.
function selectors(text) {
  const parts = [];
  let depth = 0;
  let current = "";
  for (const char of text) {
    if (char === "(" || char === "[") depth++;
    else if (char === ")" || char === "]") depth--;
    if (char === "," && depth === 0) {
      parts.push(current);
      current = "";
    } else current += char;
  }
  parts.push(current);
  return parts.map((part) => part.replace(/\s+/g, " ").trim()).filter(Boolean).sort();
}
const isInfinite = (body) => /(?:^|[;{])\s*animation(?:-name)?\s*:[^;{}]*\binfinite\b/.test(body);
const sheet = fs.readFileSync(path.join(ROOT, "extension/performance/ZentralHardcoreEffects.css"), "utf8");
const neutralized = new Map();
for (const rule of cssRules(sheet)) {
  if (!/(?:^|[;{])\s*animation\s*:\s*none\b/.test(rule.body)) continue;
  const key = selectors(rule.selector).join(" , ");
  neutralized.set(key, (neutralized.get(key) || 0) + 1);
}
const infinite = [];
for (const file of sheets) {
  const name = rel(file);
  if (name === "extension/performance/ZentralHardcoreEffects.css") continue;
  for (const rule of cssRules(fs.readFileSync(file, "utf8"))) {
    if (isInfinite(rule.body)) infinite.push({ file: name, selector: selectors(rule.selector).join(" , ") });
  }
}

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log("ok -", name);
};

test("the shipped trees are the ones this file scans", () => {
  assert.ok(scripts.length >= 90, `only ${scripts.length} scripts found`);
  assert.ok(sheets.length >= 30, `only ${sheets.length} stylesheets found`);
  for (const tree of TREES) assert.ok(fs.existsSync(path.join(ROOT, tree)), tree);
  assert.ok(source.has("loader/ZentralRuntime.js") && source.has("extension/panels/ZentralPanels.uc.js"));
});

test("every setInterval() in the shipped sources is listed, with a reason", () => {
  assert.deepEqual(intervalCounts, Object.fromEntries(Object.entries(INTERVALS).map(([file, entry]) => [file, entry.count])));
  for (const [file, entry] of Object.entries(INTERVALS)) assert.ok(entry.why.length > 20, file + " needs a reason");
});

test("the interval count is small and every interval is reachable from the pause switch or a session", () => {
  const total = Object.values(intervalCounts).reduce((sum, count) => sum + count, 0);
  assert.equal(total, 12);
  // The harness's heartbeat lives and dies with one measurement.
  assert.match(source.get("extension/performance/ZentralPerfHarness.uc.js"), /heartbeat = raw\.setInterval\(/);
  assert.match(source.get("extension/performance/ZentralPerfHarness.uc.js"), /if \(heartbeat !== null\) raw\.clearInterval\(heartbeat\);/);
  // The two polls that can run in a resting window are both off by default and both stop while the switch is held.
  assert.match(source.get("extension/panels/ZentralPanels.uc.js"), /!automaticWakeBlocked\(\) &&\s*panelMaintenanceVisible\(\)/);
  assert.match(source.get("extension/panels/navigation/ZentralPanelToolbar.uc.js"), /PERIODIC_FALLBACK_POLLING,\s*false,/);
  assert.match(source.get("zentral/apps/controllers/ZentralAppNotifications.js"), /if \(!Number\.isFinite\(raw\) \|\| raw <= 0\) return;/);
  // The preview's three timers are rebuilt on every pause change.
  assert.match(source.get("additional/video/ZentralVideoPreview.uc.js"), /videoPerformance\?\.subscribe\?\.\(\(\) => \{[\s\S]{0,160}restartDiscoveryTimer\(\)/);
});

test("every timer that re-arms itself is listed and has a bound", () => {
  assert.deepEqual([...chains.keys()].sort(), [...CHAINS, ...Object.keys(MEASUREMENT_ONLY)].sort());
  for (const [key, entry] of chains) {
    if (key in MEASUREMENT_ONLY) {
      assert.ok(MEASUREMENT_ONLY[key].length > 40, key + " needs a reason");
      continue;
    }
    assert.ok(entry.bounded, key + " has no deadline, retry list, counter or queue");
  }
  // The one measurement-only loop really is one: it returns as soon as the measurement stopped, and the
  // measurement stops it in its finally, whatever happened.
  const harness = source.get("extension/performance/ZentralPerfHarness.uc.js");
  assert.match(harness, /const tick = \(timestamp\) => \{\s*if \(stopped\) return;/);
  assert.match(harness, /\} finally \{\s*stopped = true;\s*if \(rafId !== null\) raw\.cancelAnimationFrame\(rafId\);/);
});

test("the only self-rearming animation-frame loop in a resting window is the panel position burst, and it stops", () => {
  const rafChains = [...chains.entries()].filter(([, entry]) => entry.raf).map(([key]) => key);
  assert.deepEqual(
    rafChains.filter((key) => !(key in MEASUREMENT_ONLY)),
    ["zentral/apps/controllers/ZentralPanelPosition.js::rafLoop"],
  );
  const text = source.get("zentral/apps/controllers/ZentralPanelPosition.js");
  const from = text.indexOf("const rafLoop = () => {");
  const to = text.indexOf("const triggerBurst = () => {", from);
  assert.ok(from > 0 && to > from);
  const loop = text.slice(from, to);
  assert.match(loop, /Date\.now\(\) - lastActivityTime < 200/, "it keeps running only for 200 ms after the last change");
  assert.match(loop, /\} else \{\s*rafId = null;/, "and then lets the frame callback go");
  assert.doesNotMatch(loop, /mousemove|pointermove/, "pointer movement does not keep it alive");
});

test("every infinite CSS animation is switched off by the level-1 effects sheet", () => {
  assert.ok(infinite.length >= 4, `only ${infinite.length} infinite animations found; the scan is broken`);
  for (const rule of infinite) {
    assert.ok(neutralized.has(rule.selector), `${rule.file}: no "animation: none" rule for ${rule.selector}`);
  }
  // The sheet is generated: the tool is what has to know about a new one.
  assert.match(fs.readFileSync(path.join(ROOT, "tools/build-hardcore-css.cjs"), "utf8"), /animation/);
  assert.doesNotMatch(sheet, /\binfinite\b/);
});

console.log(`\nidle-timer-budget (${passed} passed) — ${Object.values(intervalCounts).reduce((a, b) => a + b, 0)} intervals, ${chains.size} self-rearming timers, ${infinite.length} infinite animations`);
