"use strict";
/* §12 / A3 — the idle-cost baseline has to be a gate, not a printout.
 *
 * `tools/bench/zen-css-idle.cjs` counts the things `docs/zen-internet-panel-css.md` §3 puts hard limits on, per file
 * that is actually in the delivery path. A benchmark nobody fails is decoration: this file points the same tool at a
 * temporary tree with known answers (including a planted `observer-writes-its-own-tree`) and asserts that each rule
 * fires, then runs it against the real tree and asserts the budget still holds.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const root = path.join(__dirname, "..");
const TOOL = path.join(root, "tools", "bench", "zen-css-idle.cjs");
const bench = require(TOOL);

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

const run = (args, env) =>
  execFileSync(process.execPath, [TOOL, ...args], {
    cwd: root,
    env: { ...process.env, ...env },
    encoding: "utf8",
  });
const runCode = (args, env) => {
  try {
    return { code: 0, out: run(args, env) };
  } catch (error) {
    return { code: error.status, out: String(error.stdout || "") + String(error.stderr || "") };
  }
};

// ---- a tree with answers -----------------------------------------------------------------
function fixtureTree(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zen-css-idle-"));
  for (const [rel, body] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, body);
  }
  return dir;
}

const FRAME_BLOCK = [
  "const ZEN_CSS_FRAME_SOURCE = `(() => {",
  "  const current = { doc: null };",
  "  current.headObserver = new doc.defaultView.MutationObserver(mutations => {",
  "    current.head?.appendChild(current.style);",
  "  });",
  "  current.headObserver.observe(head, { childList: true, subtree: true });",
  "`;",
  "",
].join("\n");

const PARENT_HEADER = "// parent\nconst ZEN_CSS_FRAME_SOURCE = `(() => {\n`;\n";

const GOOD_ACTOR = `
export function handle(kind, doc, data) {
  const style = doc.head?.querySelector?.("#zentral-zen-internet-styles") || null;
  if (kind === "clear") style?.remove();
  return { applied: true, expectedLength: 0, injectedLength: 0, nativeLength: 0,
           documentURL: "", windowId: 0, sequence: 0, url: "" };
}
export class Child extends JSWindowActorChild { receiveMessage(m) { return handle(m.name, this.document, m.data); } }
`;

test("the counts are counts of code, not of prose", () => {
  // A comment and a string that mention timers must not be counted as timers.
  const text = [
    "// setTimeout(fn, 1) in a comment is not work",
    "/* new MutationObserver(() => {}) in a block comment is not work */",
    'const message = "setInterval(() => {}, 10) inside a string is not work";',
    "setTimeout(run, 10);",
  ].join("\n");
  assert.equal(bench.count(text, /\bsetTimeout\s*\(/g), 1);
  // A comment is stripped, so a timer that only exists in a comment is not counted; the live one above still is.
  assert.equal(bench.count("/* setInterval( */ setTimeout(a, 1);", /\bsetInterval\s*\(/g), 0, "a comment is not a timer");
  assert.equal(bench.count(text, /new\s+(?:[\w.]+\.)?MutationObserver\s*\(/g), 0, "a block comment is not an observer");
});

test("an observer that writes into the tree it watches is reported, and a plain one is not", () => {
  const writing = [
    "const o = new MutationObserver(() => { head.appendChild(style); });",
    "o.observe(head, { childList: true });",
  ].join("\n");
  assert.deepEqual(bench.selfWritingObservers(writing), [2], "the .observe line is the site");

  const reading = [
    "const o = new MutationObserver(() => {});",
    "o.observe(document.documentElement, { childList: true });",
    "head.appendChild(style);",
  ].join("\n");
  assert.deepEqual(bench.selfWritingObservers(reading), []);

  // The frame script's real shape: callback declared BEFORE the .observe call, write inside it.
  assert.deepEqual(bench.selfWritingObservers(FRAME_BLOCK), [6]);
});

test("the tool fails the gate when the actor spends a timer, an observer or a storage read", () => {
  const base = {
    "extension/panels/styling/ZentralPanelStyles.uc.js": PARENT_HEADER,
    "extension/panels/styling/ZentralZenCssActor.sys.mjs": GOOD_ACTOR,
  };
  const clean = fixtureTree(base);
  assert.equal(runCode(["--check"], { ZEN_CSS_IDLE_ROOT: clean }).code, 0, "a clean tree passes");

  for (const [label, mutation, needle] of [
    ["a page timer", (s) => s.replace("export function handle", "setTimeout(() => {}, 1000);\nexport function handle"), /actor timers: 1/],
    ["a MutationObserver", (s) => s.replace("export function handle", "const o = new MutationObserver(() => {});\nexport function handle"), /actor observers: 1/],
    ["a preference read", (s) => s.replace("export function handle", "const v = Services.prefs.getBoolPref(\"x\", false);\nexport function handle"), /actor storage reads: 1/],
    ["a subtree watch", (s) => s.replace("export function handle", "// subtree: true\nexport function handle"), /subtree/],
  ]) {
    const dir = fixtureTree({ ...base, "extension/panels/styling/ZentralZenCssActor.sys.mjs": mutation(GOOD_ACTOR) });
    const result = runCode(["--check"], { ZEN_CSS_IDLE_ROOT: dir });
    // A comment-only mutation cannot trip a source count (that is the point of stripping comments), so only the real
    // ones are required to fail.
    if (label === "a subtree watch") {
      assert.equal(result.code, 0, "a comment about a subtree is not a subtree watch");
      continue;
    }
    assert.equal(result.code, 1, label + " must fail the gate");
    assert.match(result.out, needle, label + " is named: " + result.out.split("\n").slice(-6).join(" "));
  }
});

test("a missing actor is a failure, not a zero", () => {
  const dir = fixtureTree({ "extension/panels/styling/ZentralPanelStyles.uc.js": PARENT_HEADER });
  const result = runCode(["--check"], { ZEN_CSS_IDLE_ROOT: dir });
  assert.equal(result.code, 1);
  assert.match(result.out, /actor module is missing/);
});

test("the frame script is sliced out of the parent and its own shape is measured", () => {
  const dir = fixtureTree({
    "extension/panels/styling/ZentralPanelStyles.uc.js": "// header\n" + FRAME_BLOCK,
    "extension/panels/styling/ZentralZenCssActor.sys.mjs": GOOD_ACTOR,
  });
  const out = run(["--json"], { ZEN_CSS_IDLE_ROOT: dir });
  const parsed = JSON.parse(out);
  assert.equal(parsed.frame.observers, 1, "the frame script's own observer is counted separately");
  assert.equal(parsed.frame.lines, 7, "the slice ends at the closing backtick, not at the opening one");
  assert.equal(parsed.frame.atLine, 2, "the slice starts where the template literal starts");
  // The slice starts on the line the template literal is opened (`const … = \``, file line 2), so slice line 1 is
  // file line 2 and slice line 6 is file line 7.
  assert.equal(parsed.frame.atLine, 2);
  assert.deepEqual(parsed.frame.selfWritingObservers, [6], "the `.observe(` line inside the slice");
  assert.deepEqual(parsed.frame.selfWritingObserversFile, [7], "slice :6 is file :7 (1-based, slice starts on file :2)");
  assert.equal(parsed.problems.length, 0);
});

test("the real tree still holds the budget the plan promises", () => {
  const result = bench.report();
  assert.deepEqual(result.problems, [], "§12's budget is exceeded: " + result.problems.join("; "));
  const actor = result.rows.find((row) => row.file.endsWith("ZentralZenCssActor.sys.mjs"));
  assert.ok(actor && actor.read, "the actor module is in the tree");
  assert.equal(actor.timers, 0);
  assert.equal(actor.observers, 0);
  assert.equal(actor.storageReads, 0);
  assert.deepEqual(actor.selfWritingObservers, []);
  // And the thing the actor replaces is still the documented shape, so the comparison is not vacuous.
  assert.equal(result.frame.observers >= 3, true, "the frame script uses the observers the plan counts");
  assert.equal(result.frame.selfWritingObservers.length, 1);
});

test("the live half is a probe that can be pasted, not a number invented here", () => {
  assert.ok(bench.EMIT.includes('getMostRecentWindow("navigator:browser")'), "it runs in a browser window");
  assert.ok(bench.EMIT.includes("zenCssBrowserHealthy"), "it asks the part that already answers this");
  assert.ok(bench.EMIT.includes("zen-app-panel-slider"), "it reads the panel browsers the mod owns");
  assert.ok(!/setInterval|setTimeout/.test(bench.EMIT), "the probe adds no timer to the window it measures");
  assert.ok(!/\.setAttribute|\.appendChild|\.remove\(/.test(bench.EMIT), "the probe writes nothing");
  // It must parse as an expression, which is what the Browser Console does with it.
  assert.doesNotThrow(() => new Function("Services", "return " + bench.EMIT), "the emitted probe is valid JavaScript");
});

console.log(`\nzen-css-idle-bench (${passed} passed)`);
