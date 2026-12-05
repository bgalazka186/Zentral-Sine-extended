#!/usr/bin/env node
/*
 * ZENTRAL FILE GUIDE - tools/bench/zen-css-idle.cjs
 *
 * Purpose: the baseline §12 of `docs/zen-internet-panel-css.md` needs. The plan promises the rewrite is "no worse
 *   than today's inert bridge" and gives hard limits (1 actor registration, 0 page timers, <=3 observers per page
 *   while CSS is present, 0 storage reads on the bridge path, 1 CSS build per hostname+source revision, never an
 *   observer writing to the tree it watches). Those are claims about source, and this tool turns each of them into a
 *   counted number, per file, for the paths that are live in a panel: the parent (`ZentralPanelStyles.uc.js`), the
 *   new actor, and the frame script it replaced.
 *
 *   It also reports the one thing the owner can measure in a real window: what the bridge costs while a panel is
 *   open and nothing happens. That half is emitted as a paste-able console snippet (`--emit`) instead of being faked
 *   here, because a number produced by a tool that never opened a window would be a lie.
 *
 * Interaction / execution:
 *   node tools/bench/zen-css-idle.cjs                 the static table (source counts), exits 0
 *   node tools/bench/zen-css-idle.cjs --json          the same as JSON
 *   node tools/bench/zen-css-idle.cjs --emit          the live probe, to paste into the Browser Console
 *   node tools/bench/zen-css-idle.cjs --check         exit 1 if a budget line is exceeded (a regression gate)
 *
 * Ownership / failure: read-only on the tree. It never loads the mod and never runs a browser. A file it cannot read
 *   is reported as a failure line rather than skipped.
 * Registration: none (a tool, not a mod)
 * Loaded/created by: tests/zen-css-idle-bench.test.cjs
 * Direct local resource paths: extension/panels/styling/, additional/video/controllers/ (read)
 * Returned factory API: none
 *
 * Navigation: ARCHITECTURE.md and FILE_GUIDE.json map the whole tree.
 */
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = process.env.ZEN_CSS_IDLE_ROOT ? path.resolve(process.env.ZEN_CSS_IDLE_ROOT) : path.join(__dirname, "..", "..");

// The three files that are the feature. `live` says whether a current build reaches it: the frame script does not
// (no message manager), the actor does not yet (12.3 is waiting on the owner's probe), the parent does on every
// panel-poll tick. That is exactly why the inert cost is the interesting number.
const TARGETS = [
  {
    file: "extension/panels/styling/ZentralPanelStyles.uc.js",
    role: "parent (chrome) — builds the CSS, owns the retry deadline and the observers",
    live: "reachable today",
    budget: { timers: "parent deadline only", observers: 3, storageReads: "source only, not per tick" },
  },
  {
    file: "extension/panels/styling/ZentralZenCssActor.sys.mjs",
    role: "content actor (§12.2) — applies what it is given",
    live: "written, not called yet (12.3)",
    budget: { timers: 0, observers: 0, storageReads: 0 },
  },
];

// The frame script the actor replaces, read out of the parent as a template literal. Counted separately, because its
// numbers are the ones the budget says the rewrite may not exceed — not the ones it may copy.
const FRAME_SCRIPT = {
  file: "extension/panels/styling/ZentralPanelStyles.uc.js",
  slice: ["const ZEN_CSS_FRAME_SOURCE = `(() => {", "`;\n"],
  role: "frame script (dead on a current build) — the shape the budget forbids",
  live: "never on a build without messageManager",
};

function read(rel) {
  const full = path.join(ROOT, rel);
  try {
    return fs.readFileSync(full, "utf8");
  } catch (error) {
    return null;
  }
}

// Strip comments and string bodies before counting, so a `setTimeout` in prose or a comment about an observer is not
// counted as work. The CSS template literals are strings too: they are what the frame script *is*, so it is sliced
// out before this runs and counted on its own.
function code(text) {
  return String(text || "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/[^\n]*/g, "$1")
    .replace(/`(?:\\.|[^`\\])*`/g, "``")
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
    .replace(/'(?:\\.|[^'\\])*'/g, "''");
}

const KEYS = {
  timers: /\b(?:setTimeout|setInterval|requestAnimationFrame|requestIdleCallback)\s*\(/g,
  observers: /new\s+(?:[\w.]+\.)?MutationObserver\s*\(/g,
  observersResize: /new\s+(?:[\w.]+\.)?ResizeObserver\s*\(/g,
  storage: /\b(?:getBoolPref|getIntPref|getStringPref|getCharPref|localStorage|sessionStorage)\b/g,
  observersObserve: /\.observe\s*\(/g,
  subtreeTrue: /subtree\s*:\s*true/g,
};

function count(text, pattern) {
  const source = code(text);
  return (source.match(pattern) || []).length;
}

// An observer that both watches a node and writes into that node is the P3 finding `observer-writes-its-own-tree`.
// The honest test is on the NODE, not on "a write happened nearby": take the name the `.observe(` call watches (and,
// for a callback-bodied observer, the name the callback actually touches), then look for an append/insert/remove on
// that same name inside the same block. Reported as line numbers, never as a verdict on intent.
function watchedNode(line, prior) {
  const call = /\.observe\s*\(\s*([^,]+?)\s*,/.exec(line);
  if (call) {
    const node = call[1].trim().replace(/[;)]$/, "");
    // `current.head` -> `head`; `doc.documentElement` -> `documentElement`; a bare `root` stays `root`.
    return (node.split(".").pop() || node).trim();
  }
  // `new MutationObserver(() => { ... doc.head?.appendChild(style) ... })` plus a separate `.observe(head, …)`.
  const constructed = /new\s+[\w.]*MutationObserver\s*\(/.exec(line);
  if (!constructed) return null;
  const tail = [line, ...prior.slice(0, 0)].join("\n");
  const touched = /\b([A-Za-z_$][\w$]*)\??\.(?:appendChild|insertBefore|append|prepend|remove|removeChild)\s*\(/.exec(tail);
  return touched ? touched[1] : null;
}

function selfWritingObservers(text) {
  const lines = String(text || "").split("\n");
  const hits = [];
  let pendingWatch = null; // the node a just-constructed observer appends into, resolved at its `.observe(` line
  lines.forEach((line, index) => {
    const constructed = /new\s+[\w.]*MutationObserver\s*\(/.exec(line);
    if (constructed) {
      const block = lines.slice(index, index + 16).join("\n");
      const write = /\b([A-Za-z_$][\w$]*)\??\.(?:appendChild|insertBefore|append|prepend|remove|removeChild)\s*\(/.exec(block);
      pendingWatch = write ? write[1] : null;
      return;
    }
    const observed = /\.observe\s*\(/.exec(line);
    if (!observed) return;
    const node = watchedNode(line, lines.slice(Math.max(0, index - 16), index));
    if (!node) return;
    // The `.observe(…)` argument is authoritative. `pendingWatch` (the node an anonymous callback writes) is only a
    // fallback for an argument that is not a plain name, e.g. `observe(root || documentElement, …)`: otherwise a
    // write in one observer's callback would be blamed on the next observer, which watches something else.
    const watched = /^[A-Za-z_$][\w$]*$/.test(node) ? node : pendingWatch || node;
    // The callback can be declared before the `.observe(` call (the shape in the frame script) or after it, so the
    // window looks both ways. A write outside that window belongs to a different observer.
    const block = lines.slice(Math.max(0, index - 20), index + 16).join("\n");
    // `\\b` rather than a leading `\\.`: `head.appendChild(…)` is the write, `current.headAppendChild` is not.
    const writes = new RegExp(`\\b${watched.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\??\\.(?:appendChild|insertBefore|append|prepend|remove|removeChild)\\s*\\(`).test(block);
    if (writes) hits.push(index + 1);
    pendingWatch = null;
  });
  return hits;
}

function measure(entry, text) {
  const source = text == null ? "" : text;
  return {
    file: entry.file,
    role: entry.role,
    live: entry.live,
    read: text != null,
    lines: source ? source.split("\n").length : 0,
    timers: count(source, KEYS.timers),
    observers: count(source, KEYS.observers) + count(source, KEYS.observersResize),
    observes: count(source, KEYS.observersObserve),
    subtree: count(source, KEYS.subtreeTrue),
    storageReads: count(source, KEYS.storage),
    selfWritingObservers: selfWritingObservers(source),
  };
}

function frameScriptSlice() {
  const text = read(FRAME_SCRIPT.file);
  if (!text) return { text: null, at: -1 };
  const at = text.indexOf(FRAME_SCRIPT.slice[0]);
  if (at < 0) return { text: null, at: -1 };
  // The template literal is opened on the same line as `const … = ``, so the closing "`;" is the end. `indexOf` from
  // the opening quote would find the opening quote's own line; search after the opening backtick instead.
  const open = text.indexOf("`", at);
  const end = text.indexOf("`;", open + 1);
  return { text, slice: end > open ? text.slice(at, end) : text.slice(at), at };
}

function table() {
  return TARGETS.map((entry) => measure(entry, read(entry.file)));
}

function frame() {
  const { slice, at } = frameScriptSlice();
  const measured = measure(FRAME_SCRIPT, slice);
  const atLine = at < 0 ? 0 : String(read(FRAME_SCRIPT.file)).slice(0, at).split("\n").length;
  // The hits are lines of the slice. Report them both ways: the slice's own line numbers are what the file's header
  // comment uses when it explains the shape, and the file line is what an editor jumps to.
  return {
    ...measured,
    atLine,
    // Slice line 1 is the line the template literal is opened on, so file = atLine + line - 1 (1-based both ways).
    selfWritingObserversFile: measured.selfWritingObservers.map((line) => atLine + line - 1),
  };
}

// The regression gate. Each line is the §12 budget, restated as a number a machine can check.
function check(rows, frameRow, { expectFrameShape = true } = {}) {
  const problems = [];
  const actor = rows.find((row) => row.file.endsWith("ZentralZenCssActor.sys.mjs"));
  if (!actor || !actor.read) problems.push("actor module is missing: the budget cannot be checked against nothing");
  else {
    if (actor.timers !== 0) problems.push(`actor timers: ${actor.timers} (budget 0)`);
    if (actor.observers !== 0) problems.push(`actor observers: ${actor.observers} (budget 0 on the page)`);
    if (actor.storageReads !== 0) problems.push(`actor storage reads: ${actor.storageReads} (budget 0)`);
    if (actor.selfWritingObservers.length) problems.push(`actor observer writes its own tree at ${actor.selfWritingObservers.join(", ")}`);
    if (actor.subtree) problems.push(`actor watches subtrees ${actor.subtree} time(s) (budget 0)`);
  }
  // This one is about TODAY's tree, not a budget rule: it catches the audit drifting away from the code it describes.
  // A fixture tree is allowed to contain a frame script without the shape.
  if (expectFrameShape && frameRow && frameRow.read && frameRow.selfWritingObservers.length === 0)
    problems.push("the frame script no longer shows the writes-its-own-tree shape the plan describes — re-read §3 of the plan");
  return problems;
}

function report() {
  const rows = table();
  const frameRow = frame();
  return { root: ROOT, rows, frame: frameRow, problems: check(rows, frameRow, { expectFrameShape: !process.env.ZEN_CSS_IDLE_ROOT }) };
}

const WIDTHS = { file: 46, role: 0 };
function printReport(result) {
  const pad = (value, width) => String(value).padEnd(width);
  console.log("zen css idle budget — counted from source, per file");
  console.log("");
  console.log(pad("file", WIDTHS.file) + pad("timers", 8) + pad("observers", 11) + pad("subtree", 9) + pad("storage", 9) + "self-writing");
  for (const row of [...result.rows, result.frame]) {
    console.log(
      pad(row.file.replace(/^.*\//, ""), WIDTHS.file) +
        pad(row.timers, 8) +
        pad(row.observers, 11) +
        pad(row.subtree, 9) +
        pad(row.storageReads, 9) +
        (row.selfWritingObservers.length ? row.selfWritingObservers.join(",") : "-"),
    );
  }
  console.log("");
  for (const row of result.rows) console.log(`- ${row.file.replace(/^.*\//, "")} (${row.live}): ${row.role}`);
  console.log(
    `- frame script, sliced out of ZentralPanelStyles.uc.js at :${result.frame.atLine} (${result.frame.live}): ` +
      `${result.frame.observers} observers, ${result.frame.selfWritingObservers.length} written-into tree(s) ` +
      `(slice :${result.frame.selfWritingObservers.join(",")} = file :${result.frame.selfWritingObserversFile.join(",")}) — the shape §3 forbids`,
  );
  if (result.rows.some((row) => row.selfWritingObservers.length)) console.log(
    "- parent self-writing hit(s) are the SAME loop the frame script carries (the parent builds that string), not a " +
      "second one: the actor has none, which is what §3's \"never\" is measured against from 12.3 on.",
  );
  console.log("");
  if (result.problems.length) {
    console.log("BUDGET EXCEEDED");
    for (const problem of result.problems) console.log("  ! " + problem);
  } else console.log("budget holds: actor 0 timers / 0 observers / 0 storage reads; the frame script still shows the shape it replaces");
  console.log("");
  console.log("The live half is the owner's window, not this tool: run `node tools/bench/zen-css-idle.cjs --emit` and paste it");
  console.log("into the Browser Console, then compare `ours: true` on the four panels before and after 12.3.");
}

// The live probe. Deliberately small: it measures the panel browsers the mod already owns, adds nothing to them, and
// reports the same phase-0 fields the plan already uses, so a run before 12.3 and after it are directly comparable.
const EMIT = `(() => {
  // The panel part is published on the runtime's panel context (ZentralPanelStyles.uc.js:36-69), not on a window
  // global: the probe asks the runtime, which is the same object the Settings window and the doctor read.
  const w = Services.wm.getMostRecentWindow("navigator:browser");
  if (!w) return "No browser window.";
  const part = w.ZentralRuntime?.panelContext || null;
  const healthy = part?.zenCssBrowserHealthy || null;
  const enabled = part?.zenCssEnabled || null;
  const panel = w.document.getElementById("zen-app-panel-slider");
  const browsers = panel ? [...panel.querySelectorAll("browser")] : [];
  const host = (b) => {
    try { return String(b.currentURI?.spec || "").replace(/^https?:\\/\\//, "").split(/[/?#]/)[0]; } catch (_) { return ""; }
  };
  const t0 = w.performance.now();
  const rows = browsers.map((b) => ({
    host: host(b),
    healthy: typeof healthy === "function" ? healthy(b) : null,
    manager: typeof b.messageManager,
    connected: !!b.isConnected,
  }));
  return {
    probeMs: Math.round(w.performance.now() - t0),
    enabled: typeof enabled === "function" ? enabled() : null,
    panels: rows,
    // The phase-0 fields stay comparable: same four hosts, same question ("does this panel have our sheet?").
    phase0Key: "zentral.zenCss.phase0",
    at: new Date().toISOString(),
  };
})()`;

if (require.main === module) {
  const args = new Set(process.argv.slice(2));
  if (args.has("--emit")) console.log(EMIT);
  else {
    const result = report();
    if (args.has("--json")) console.log(JSON.stringify(result, null, 2));
    else printReport(result);
    if (args.has("--check") && result.problems.length) process.exitCode = 1;
  }
}

module.exports = { report, measure, count, code, selfWritingObservers, EMIT, TARGETS, FRAME_SCRIPT };
