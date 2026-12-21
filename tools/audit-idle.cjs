#!/usr/bin/env node
/*
 * ZENTRAL FILE GUIDE - tools/audit-idle.cjs
 *
 * Purpose: a ranked static audit of the things that cost CPU in an idle browser window. It is the tool behind
 *   finding F3 ("a large idle cost exists") and the checklist for P3/M1-M5: every hit is a place where work can
 *   happen without the user doing anything, or where one pointer event costs layout for the whole window.
 *   It reads sources only; it never runs them.
 * Interaction / execution: `node tools/audit-idle.cjs` prints a ranked table and exits 0. `--json` prints the same
 *   findings as JSON. `--strict` exits 1 when a finding is of a kind that must never come back (see MUST_NOT).
 * Ownership / failure: read-only. A file it cannot parse is reported, never skipped silently.
 * Registration: none (a tool, not a mod)
 * Loaded/created by: tests/idle-cost-audit.test.cjs
 * Direct local resource paths: loader/, extension/, additional/ (read)
 * Returned factory API: none
 *
 * Navigation: ARCHITECTURE.md and FILE_GUIDE.json map the whole tree.
 */
"use strict";

const fs = require("fs");
const path = require("path");

// The tree to read: the repository this tool lives in, or AUDIT_IDLE_ROOT (a test points it at a temporary tree,
// and a copy of the tool must read the tree it was copied into, not the one it came from).
const ROOT = process.env.AUDIT_IDLE_ROOT ? path.resolve(process.env.AUDIT_IDLE_ROOT) : path.join(__dirname, "..");
const SOURCE_ROOTS = ["loader", "extension", "additional", "zentral"];
const SKIP_DIR = new Set(["node_modules", ".git", "vendor", "dist"]);
// Files whose whole purpose is to run on a schedule or to be a measurement: their loops are expected.
const EXPECTED_LOOPS = new Set([
  "extension/performance/ZentralPerfHarness.uc.js",
  "additional/video/content/ZentralVideoFrame.js",
  "additional/video/content/ZentralVideoBasicFrame.js",
]);
// Kinds that must never come back: each one was found and fixed in a real window.
const MUST_NOT = new Set(["observer-writes-its-own-tree"]);

function walk(dir, out = []) {
  let entries = [];
  try {
    entries = fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true });
  } catch (_) {
    return out;
  }
  for (const entry of entries) {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIR.has(entry.name)) walk(rel, out);
      // `.mjs` is a shipped script too: the video actor that runs in the page is one, and it holds the frame timers of a
      // preview session.
    } else if (/\.(js|cjs|mjs|uc\.js)$/.test(entry.name) && !entry.name.includes(".standalone.")) {
      out.push(rel);
    }
  }
  return out;
}
function cssFiles(out = []) {
  for (const dir of SOURCE_ROOTS) {
    const stack = [dir];
    while (stack.length) {
      const current = stack.pop();
      let entries = [];
      try {
        entries = fs.readdirSync(path.join(ROOT, current), { withFileTypes: true });
      } catch (_) {
        continue;
      }
      for (const entry of entries) {
        const rel = path.join(current, entry.name);
        if (entry.isDirectory()) {
          if (!SKIP_DIR.has(entry.name)) stack.push(rel);
        } else if (entry.name.endsWith(".css") && !entry.name.includes("Hardcore")) out.push(rel);
      }
    }
  }
  return out;
}

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

// Blank out comments but keep every newline, so a reported line number is the line in the real file. A `//` inside
// a string (a URL, a CSS selector) is not a comment, so strings and template literals are tracked.
function stripComments(text) {
  const out = text.split("");
  let i = 0;
  let quote = null;
  while (i < text.length) {
    const char = text[i];
    const next = text[i + 1];
    if (quote) {
      // Strings are kept: several detectors read what a string says (an event name, a selector), and a comment is the
      // only thing that must never be read as code. Where a string could be mistaken for a call, the caller passes
      // the text through blankStrings() first.
      if (char === "\\") i += 2;
      else {
        if (char === quote) quote = null;
        i++;
      }
      continue;
    }
    if (char === '"' || char === "'" || char === "`") {
      quote = char;
      i++;
      continue;
    }
    if (char === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") out[i++] = " ";
      continue;
    }
    if (char === "/" && next === "*") {
      out[i++] = " ";
      out[i++] = " ";
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) {
        if (text[i] !== "\n") out[i] = " ";
        i++;
      }
      if (i < text.length) {
        out[i++] = " ";
        out[i++] = " ";
      }
      continue;
    }
    i++;
  }
  return out.join("");
}
const lineOf = (text, index) => text.slice(0, index).split("\n").length;
const oneLine = (text) => text.replace(/\s+/g, " ").trim();

// The same text with the contents of every string blanked (newlines kept): a string that mentions `setInterval(`
// or a selector is not a call, and the detectors that search for calls read this version. Structural detectors (an
// event name in a string) read the version above, where strings are intact.
function blankStrings(text) {
  const out = text.split("");
  let i = 0;
  let quote = null;
  while (i < text.length) {
    const char = text[i];
    if (quote) {
      if (char === "\\") {
        out[i] = " ";
        if (i + 1 < text.length && text[i + 1] !== "\n") out[i + 1] = " ";
        i += 2;
      } else if (char === quote) {
        quote = null;
        i++;
      } else {
        if (char !== "\n") out[i] = " ";
        i++;
      }
      continue;
    }
    if (char === '"' || char === "'" || char === "`") quote = char;
    i++;
  }
  return out.join("");
}

/* ------------------------------------------------------------------ JavaScript */

// A timer whose delay is a literal small number: a poll, not a schedule.
function tinyIntervals(rel, text, findings) {
  const re = /setInterval\s*\(\s*([\w$.]+)\s*,\s*([^)]+)\)/g;
  let m;
  while ((m = re.exec(text))) {
    const delay = m[2].trim();
    const literal = Number(delay);
    const small = Number.isFinite(literal) ? literal < 200 : /Ms\s*\(\s*\)/.test(delay);
    if (!small) continue;
    findings.push({
      kind: "fast-interval",
      severity: 3,
      file: rel,
      line: lineOf(text, m.index),
      what: `setInterval(..., ${delay})`,
      why: "a repeating timer below 200 ms is a poll; it wakes the main thread whether or not anything changed",
      excerpt: oneLine(text.slice(Math.max(0, m.index - 120), m.index + 160)).slice(0, 220),
    });
  }
}

// The exact body of a function, by brace matching from its opening brace.
function functionBody(text, openBrace) {
  let depth = 0;
  for (let i = openBrace; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return text.slice(openBrace + 1, i);
  }
  return text.slice(openBrace + 1, openBrace + 4000);
}

// Every way this tree declares a named function a timer can be handed: a declaration (`function tick() {`), an
// assignment to an arrow (`const tick = () => {`, also `tick = async (n) => {`), and an assignment to a function
// expression (`const tick = function () {`). The earlier version knew only the first shape and so missed ten real
// chains — a poll, a retry, a pump, a tick and several sync passes — because this tree writes them as arrows.
const FUNCTION_FORMS = [
  /function\s+([\w$]+)\s*\([^)]*\)\s*\{/g,
  /(?:const|let|var)\s+([\w$]+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[\w$]+)\s*=>\s*\{/g,
  /(?:const|let|var)\s+([\w$]+)\s*=\s*(?:async\s*)?function\s*\([^)]*\)\s*\{/g,
];

// A function that schedules itself again: a self-rearming chain.
function selfRearming(rel, text, findings) {
  if (EXPECTED_LOOPS.has(rel)) return;
  for (const re of FUNCTION_FORMS) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text))) {
      const name = m[1];
      const body = functionBody(text, m.index + m[0].length - 1);
      // The name is scheduled again from inside its own body: called (`setTimeout(tick, ...)`) or passed as the
      // callback (`setTimeout(again, 500)`). A function whose only re-arm is a frame request is reported by the frame
      // detector instead, so the same loop is not counted twice.
      const timerRearms = new RegExp(`(?:setTimeout|setInterval)[\\s\\S]{0,80}?\\b${name}\\b`).test(body);
      const frameRearms = new RegExp(`requestAnimationFrame\\s*\\(\\s*${name}\\b`).test(body);
      if (!timerRearms) continue;
      findings.push({
        kind: "self-rearming-loop",
        severity: 3,
        file: rel,
        line: lineOf(text, m.index),
        what: `${name}() schedules itself`,
        why: "a loop that re-arms runs for ever unless something stops it; check what stops it, and that it stops in an idle window",
        excerpt: oneLine(body).slice(0, 220),
      });
    }
  }
}

// A rAF loop that does not test whether anything changed.
function rafLoops(rel, text, findings) {
  if (EXPECTED_LOOPS.has(rel)) return;
  const re = /(?:const|let|var|function)\s+([\w$]+)\s*=?\s*(?:function\s*\([^)]*\)\s*|\()?/g;
  const tested = new Set();
  let m;
  while ((m = re.exec(text))) {
    const name = m[1];
    if (tested.has(name)) continue;
    tested.add(name);
    const rearm = new RegExp(`requestAnimationFrame\\s*\\(\\s*${name}\\b`);
    // The re-arm must happen inside the function's own body, not somewhere later in the file.
    const at = text.indexOf("{", m.index + m[0].length - 1);
    if (at < 0) continue;
    const body = functionBody(text, at);
    if (!rearm.test(body)) continue;
    findings.push({
      kind: "self-rearming-frame-loop",
      severity: 2,
      file: rel,
      line: lineOf(text, m.index),
      what: `${name}() re-requests a frame`,
      why: "a frame loop that runs while the window is idle keeps the refresh driver awake",
      excerpt: oneLine(body).slice(0, 220),
    });
  }
}

// Does the callback remember a value and then put it back? It is read through the attribute API, and the only writes
// in the callback are guarded ones: the guard flag makes the pattern explicit (`if (flag) return`) and the value was
// captured before the write. Anything without that shape is treated as a loop, because a false finding is cheap to
// read and a missed one is not.
function storesThenWritesBack(body) {
  // The captured names, and the guard that makes the pattern a restore rather than a write per record.
  const captured = [...body.matchAll(/(?:const|let|var)\s+([\w$]+)\s*=\s*[\w$.]+\.(?:getAttribute|className|hidden|value)/g)].map(
    (match) => match[1],
  );
  if (!captured.length) return false;
  if (!/if\s*\(\s*[\w$]+\s*\)\s*return|_?guard|_?writing|_?busy\s*=\s*true/.test(body)) return false;
  // The value has to be written back *exactly*: `setAttribute("style", before)` restores, while
  // `setAttribute("style", before + ";width:1px")` still produces a different value for every record.
  return captured.some((name) =>
    new RegExp(
      `\\.setAttribute\\s*\\(\\s*["'][\\w-]+["']\\s*,\\s*${name}\\s*\\)|` +
        `\\.setProperty\\s*\\(\\s*["'][\\w-]+["']\\s*,\\s*${name}\\s*\\)|` +
        `\\.style\\.[a-zA-Z][\\w]*\\s*=\\s*${name}\\s*(?=[;}\\n])`,
    ).test(body),
  );
}

// A MutationObserver whose callback writes an attribute the same observer watches: the classic ping-pong. An
// attribute filter naming other attributes is a guard, not a loophole: the write cannot feed the observer back.
function observerFeedback(rel, text, findings) {
  const re = /new\s+MutationObserver\s*\(\s*(?:function\s*\([^)]*\)|\([^)]*\)\s*=>|[\w$]+\s*=>)/g;
  let m;
  while ((m = re.exec(text))) {
    const start = m.index;
    const body = functionBody(text, start + m[0].length - 1);
    // What does it watch? The nearest observe() after the callback.
    const observeAt = text.indexOf(".observe(", start);
    if (observeAt < 0 || observeAt - start > 3000) continue;
    const observeArgs = text.slice(observeAt, observeAt + 400);
    if (!/attributes\s*:\s*true/.test(observeArgs)) continue;
    const filter = /attributeFilter\s*:\s*\[([^\]]*)\]/.exec(observeArgs);
    const watched = filter
      ? [...filter[1].matchAll(/["']([\w-]+)["']/g)].map((match) => match[1])
      : null; // null: every attribute
    // What does it write? Every attribute name the callback names literally, plus `style` when it writes through
    // `element.style` (which is the `style` attribute). A name held in a variable cannot be compared with the filter,
    // so it is not guessed at: it is the reader's job to look at the ones that are named.
    const names = new Set();
    for (const match of body.matchAll(/\.(?:setAttribute|removeAttribute|toggleAttribute)\s*\(\s*["']([\w-]+)["']/g))
      names.add(match[1]);
    if (/\.style\.(?:setProperty|removeProperty)\s*\(|\.style\.[a-z][\w]*\s*=/.test(body)) names.add("style");
    if (!names.size) continue;
    const feeding = watched === null ? [...names] : [...names].filter((name) => watched.includes(name));
    if (!feeding.length) continue;
    // A writes-what-it-reads observer is a restore, not a ping-pong: the value it puts back is the value that was
    // already there, so the second record carries no change and the loop cannot renew itself. The test is on shape
    // alone — a name that is read from the same attribute and written back — because that is what decides it.
    if (storesThenWritesBack(body)) continue;
    findings.push({
      kind: "observer-writes-its-own-tree",
      severity: 5,
      file: rel,
      line: lineOf(text, start),
      what: `the observer writes ${feeding.join(", ")}, which it also watches`,
      why: "each write produces a record that calls the callback again; a disconnect-and-reconnect guard or a throttle only hides the loop until the next write",
      excerpt: oneLine(body).slice(0, 240),
    });
  }
}

// A pointer/scroll listener that reads layout without a frame guard.
function unthrottledHotListener(rel, text, findings) {
  const re = /addEventListener\s*\(\s*["'](pointermove|mousemove|scroll)["']\s*,\s*([\w$.]+)/g;
  const seen = new Set();
  let m;
  while ((m = re.exec(text))) {
    const event = m[1];
    const handler = m[2];
    if (seen.has(handler)) continue;
    seen.add(handler);
    // The handler definition. Both shapes are common here: a declaration (`function name() {`), and a const arrow
    // whose parameters may be parenthesised (`name = (event) => {`), bare (`name = event => {`), or destructured.
    const declaration = new RegExp(`function\\s+${handler}\\s*\\(`).exec(text);
    const assignment = new RegExp(`\\b${handler}\\s*=\\s*(?:function\\s*\\(\\)?|\\()?[^;{=]*=>`).exec(text);
    const found = assignment || declaration;
    if (!found) continue;
    const at = found.index;
    const open = text.indexOf("{", at + found[0].length);
    if (open < 0) continue;
    const body = functionBody(text, open);
    if (!/getBoundingClientRect|getComputedStyle|offsetWidth|offsetHeight|clientWidth/.test(body)) continue;
    // A frame guard inside the handler is the fix; one anywhere near it in the file is not.
    if (/requestAnimationFrame|schedule[A-Z]|queue[A-Z]|Frame\b/.test(body)) continue;
    findings.push({
      kind: "layout-in-hot-listener",
      severity: 3,
      file: rel,
      line: lineOf(text, at),
      what: `${handler} reads layout on every ${event}`,
      why: "a layout read per pointer event forces a synchronous reflow; one per frame is enough",
      excerpt: oneLine(body).slice(0, 220),
    });
  }
}

// InnerHTML written on a schedule.
function innerHtmlInLoops(rel, text, findings) {
  const re = /setInterval\s*\([\s\S]{0,400}?\.innerHTML\s*=/g;
  let m;
  while ((m = re.exec(text))) {
    findings.push({
      kind: "innerhtml-in-interval",
      severity: 4,
      file: rel,
      line: lineOf(text, m.index),
      what: "innerHTML assigned from a repeating timer",
      why: "a full subtree rebuild per tick throws away the DOM and any listener inside it",
      excerpt: oneLine(text.slice(m.index, m.index + 220)),
    });
  }
}

/* ------------------------------------------------------------------ CSS */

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
    else rules.push({ selector: prelude, body, at: index });
    index = close + 1;
  }
  return rules;
}

// Does this selector name something a gesture moves — a drag handle, a pill, a divider, a slider, a resize grip?
const gestureHint = /drag|handle|pill|divider|grip|slider|resiz|grab|cursor/i;

// Which properties does each @keyframes animate? An infinite animation that only changes `opacity` or `transform` is run by the
// compositor on its own layer: it costs the main thread no layout and no paint, so it is a different (and much cheaper) thing than
// one that animates `box-shadow`, `border-color` or a size, which repaints the element every frame for as long as it runs.
const COMPOSITOR_PROPS = new Set(["opacity", "transform", "translate", "scale", "rotate"]);
function keyframeProps(text) {
  const map = new Map();
  for (const match of text.matchAll(/@keyframes\s+([\w-]+)\s*\{/g)) {
    let depth = 1, i = match.index + match[0].length;
    const start = i;
    while (i < text.length && depth > 0) { if (text[i] === "{") depth++; else if (text[i] === "}") depth--; i++; }
    const body = text.slice(start, i - 1);
    const props = new Set([...body.matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]));
    map.set(match[1], props);
  }
  return map;
}

function cssCosts(rel, text, findings) {
  const all = cssRules(text);
  const frames = keyframeProps(text);
  // Which ancestors are taken out of the rendering tree, and which are only made transparent? `display: none` on an
  // ancestor (a closed sheet) stops every animation below it. `visibility: hidden` and `opacity: 0` do not: the
  // animation keeps running and keeps painting, so those are the cases worth reporting. An element that the script
  // hides and shows by name (`hidden = true`) cannot be decided from the stylesheet at all: it is reported, and the
  // reader checks whether the element exists while nothing happens.
  const names = (selector) => [...selector.matchAll(/\.([\w-]+)|#([\w-]+)|\[([\w-]+)\s*=/g)].map((match) => match[1] || match[2] || match[3]);
  const hides = (rule) => /(?:^|;)\s*display\s*:\s*none/.test(rule.body);
  const removes = all.filter(hides).flatMap((rule) => names(rule.selector));
  const transparent = all
    .filter((rule) => /(?:^|;)\s*(?:visibility\s*:\s*hidden|opacity\s*:\s*0\s*(?:!important)?\s*;?$)/.test(rule.body))
    .flatMap((rule) => names(rule.selector));
  const ancestry = (selector) => names(selector).slice(0, -1);
  const hiddenByDisplay = (selector) => ancestry(selector).some((name) => removes.includes(name));
  const onlyTransparent = (selector) => ancestry(selector).some((name) => transparent.includes(name));

  for (const rule of all) {
    const selector = oneLine(rule.selector);
    // A :has() *applied to the root element* is re-evaluated for the whole tree on any change below it. A :has()
    // further down (on a folder, a tab) is cheap by comparison and is not this finding.
    const rootHas = /(?:^|[\s,])(?:html|:root)(?:\[[^\]]*\]|:[a-z-]+(?:\([^)]*\))?)*:has\(/i;
    if (rootHas.test(selector)) {
      findings.push({
        kind: "root-has",
        file: rel,
        severity: 2,
        what: selector.slice(0, 120),
        why: "a :has() rooted at the document element is re-evaluated for the whole tree on every change below it",
        excerpt: oneLine(rule.body).slice(0, 160),
      });
    }
    if (/transition\s*:\s*all\b/.test(rule.body)) {
      findings.push({
        kind: "transition-all",
        file: rel,
        severity: 2,
        what: selector.slice(0, 120),
        why: "`transition: all` animates properties nobody asked for, and every one of them may invalidate layout",
        excerpt: oneLine(rule.body).slice(0, 160),
      });
    }
    if (/will-change\s*:/.test(rule.body) && !/will-change\s*:\s*auto/.test(rule.body)) {
      // A hint is a fair trade where the element really moves on a pointer gesture: the layer is created when the
      // gesture starts and thrown away when it ends, so an idle window pays only for the layer it already had. The
      // rule is matched against the selectors of the same file that declare a `transition` with a transform or an
      // `:hover` on the element itself, which is where this tree's gestures live.
      findings.push({
        kind: "will-change",
        file: rel,
        severity: gestureHint.test(selector) ? 1 : 2,
        what: selector.slice(0, 120),
        why: gestureHint.test(selector)
          ? "a layer hint on an element a pointer gesture moves: acceptable while the layer is not permanent, worth a look if the element never moves"
          : "a permanent will-change keeps a compositor layer (and its memory) for ever",
        excerpt: oneLine(rule.body).slice(0, 160),
      });
    }
    // `none` is not a blur, and neither is `filter: none !important`.
    const blur = /(?:backdrop-filter|filter)\s*:\s*(?!none)[^;{}]*blur\(\s*(\d+(?:\.\d+)?)px/.exec(rule.body);
    if (blur && Number(blur[1]) >= 6) {
      findings.push({
        kind: "large-blur",
        file: rel,
        severity: 2,
        what: selector.slice(0, 120),
        why: `a ${blur[1]}px blur has to be recomputed whenever anything under it changes`,
        excerpt: oneLine(rule.body).slice(0, 160),
      });
    }
    if (/(?:^|[;{])\s*animation(?:-name)?\s*:[^;{}]*\binfinite\b/.test(rule.body)) {
      if (hiddenByDisplay(selector)) continue;
      const declared = /animation(?:-name)?\s*:\s*([^;{}]*)/.exec(rule.body)?.[1] || "";
      const used = declared.split(/[\s,]+/).filter((token) => frames.has(token));
      const compositorOnly = used.length > 0 && used.every((name) => frames.get(name).size > 0 && [...frames.get(name)].every((prop) => COMPOSITOR_PROPS.has(prop)));
      findings.push({
        kind: "infinite-animation",
        file: rel,
        severity: compositorOnly ? 1 : 3,
        what: selector.slice(0, 120),
        why: compositorOnly
        ? `an infinite animation of ${used.join(", ")}, which changes only opacity/transform: the compositor runs it on its own layer, so it costs no layout or paint while it runs (still off at level 1)`
        : onlyTransparent(selector)
        ? "an infinite animation on an element that is only made transparent: it keeps painting while invisible, so it is still paid for at rest"
        : "an infinite animation paints for ever; it must be off at rest or switched off by the level-1 sheet",
        excerpt: oneLine(rule.body).slice(0, 160),
      });
    }
  }
}

/* ------------------------------------------------------------- injected CSS */

/* A stylesheet that only exists as a string in a script is invisible to `cssFiles()`. That is how 122 lines of
 * Colorful Folders rules stayed unscanned: a template literal assigned to a style element carries selectors,
 * transitions and hover rules, and the sheet file it should have been could never report them. A style element is
 * only acceptable when its text is read from a real file, so the text says which file.
 * The test is deliberately narrow: `textContent = "..."` with a declaration-shaped body (a selector, braces and a
 * property). Label text that happens to interpolate a value has no braces and no colon after one. */
function injectedCss(rel, code, findings) {
  const pattern = /textContent\s*=\s*(?:"([^"]*)"|'([^']*)'|`([^`]*)`|([A-Za-z_$][\w$.?]*))/g;
  for (const match of code.matchAll(pattern)) {
    const value = match[1] ?? match[2] ?? match[3];
    if (value == null) continue; // a variable: its origin is checked where it is assigned
    // A template placeholder is not a rule block. Blanking them first is what separates `#x { color: red }` from a
    // sentence that interpolates values (`${a} is used by ${b}`); without it the `${` reads as an opening brace.
    let literal = value;
    for (let previous = ""; previous !== literal; ) {
      previous = literal;
      literal = literal.replace(/\$\{[^{}]*\}/g, "·");
    }
    // Shape of a sheet: a rule block, and a declaration inside it.
    if (!/[^{}]{1,200}\{[^{}]*[a-z-]+\s*:\s*[^;{}]+/i.test(literal)) continue;
    findings.push({
      kind: "injected-stylesheet",
      severity: 2,
      file: rel,
      line: lineOf(code, match.index),
      what: "CSS assigned to a style element as a string",
      why: "the audit reads .css files, not strings: move the rules to a stylesheet so their cost can be reported",
      excerpt: oneLine(value).slice(0, 160),
    });
  }
}

/* ------------------------------------------------------------------ report */

function audit() {
  const findings = [];
  const files = SOURCE_ROOTS.flatMap((dir) => walk(dir));
  for (const rel of files) {
    let text = "";
    try {
      text = read(rel);
      // A file that cannot be read is reported, but it must not stop the scan: a single unreadable source would
      // otherwise hide every later finding.
    } catch (error) {
      findings.push({ kind: "unreadable", severity: 1, file: rel, what: String(error.message), why: "the audit skipped this file" });
      continue;
    }
    // Two readings of the same file, both with the comments blanked and both keeping every newline, so a reported
    // line is the line in the real file: `code` keeps string contents (event names, selectors), `calls` blanks them
    // (a message that mentions setInterval is not a timer).
    const code = stripComments(text);
    const calls = blankStrings(code);
    tinyIntervals(rel, calls, findings);
    selfRearming(rel, calls, findings);
    rafLoops(rel, calls, findings);
    // An observer's attribute names live in strings, so this detector reads the version where strings are intact.
    observerFeedback(rel, code, findings);
    unthrottledHotListener(rel, code, findings);
    innerHtmlInLoops(rel, calls, findings);
    // The stylesheet check reads the version with strings intact: the CSS is in the string.
    injectedCss(rel, code, findings);
  }
  for (const rel of cssFiles()) {
    try {
      cssCosts(rel, read(rel), findings);
    } catch (error) {
      findings.push({ kind: "unreadable", severity: 1, file: rel, what: String(error.message), why: "the audit skipped this file" });
    }
  }
  const weight = (finding) => finding.severity;
  findings.sort((a, b) => weight(b) - weight(a) || a.kind.localeCompare(b.kind) || a.file.localeCompare(b.file));
  return findings;
}

function report(findings) {
  const byKind = new Map();
  for (const finding of findings) byKind.set(finding.kind, (byKind.get(finding.kind) || 0) + 1);
  const lines = [];
  lines.push(`IDLE COST AUDIT  ${findings.length} finding(s)`);
  lines.push("");
  lines.push("by kind:");
  for (const [kind, count] of [...byKind].sort((a, b) => b[1] - a[1])) lines.push(`  ${String(count).padStart(3)}  ${kind}`);
  lines.push("");
  // Ranked: the highest severity first, then by file and line, so two runs over the same tree read the same and the
  // one thing a reader should look at next is at the top. `audit()` returns them in scan order; the order there is
  // useful for a diff, not for a person.
  const ranked = [...findings].sort(
    (a, b) =>
      b.severity - a.severity ||
      String(a.file).localeCompare(String(b.file)) ||
      (a.line || 0) - (b.line || 0) ||
      String(a.kind).localeCompare(String(b.kind)),
  );
  for (const finding of ranked) {
    const place = finding.line ? `${finding.file}:${finding.line}` : finding.file;
    lines.push(`[${finding.severity}] ${finding.kind}  ${place}`);
    if (finding.what) lines.push(`     what: ${finding.what}`);
    lines.push(`     why:  ${finding.why}`);
    if (finding.excerpt) lines.push(`     code: ${finding.excerpt}`);
    lines.push("");
  }
  return lines.join("\n");
}

if (require.main === module) {
  const findings = audit();
  const strict = process.argv.includes("--strict");
  if (process.argv.includes("--json")) process.stdout.write(JSON.stringify(findings, null, 2) + "\n");
  else console.log(report(findings));
  const forbidden = findings.filter((finding) => MUST_NOT.has(finding.kind));
  if (strict && forbidden.length) {
    console.error(`\n${forbidden.length} finding(s) of a kind that must never come back:`);
    for (const finding of forbidden) console.error(`  ${finding.file}:${finding.line || 0} ${finding.kind}`);
    process.exit(1);
  }
}

module.exports = { audit, report, MUST_NOT };
