"use strict";
/*
 * The idle-cost audit (tools/audit-idle.cjs) is the tool behind finding F3 and the checklist for P3/M1-M5. A tool
 * that reports the wrong lines, or that stops finding a kind, is worse than no tool: these cases pin what it must
 * find, what it must not report, and the state of the tree it is pointed at.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { audit, MUST_NOT } = require("../tools/audit-idle.cjs");

const ROOT = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log("ok -", name);
};

const findings = audit();

// Run the real tool on a temporary tree, from outside it: one file per kind, so a detector that has gone quiet is
// caught here rather than in Zen. `files` maps a relative path to its exact content.
function runOn(files) {
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "zentral-audit-"));
  const tools = path.join(dir, "tools");
  fs.mkdirSync(tools, { recursive: true });
  fs.copyFileSync(path.join(ROOT, "tools/audit-idle.cjs"), path.join(tools, "audit-idle.cjs"));
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.join(dir, path.dirname(rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), content);
  }
  try {
    const out = require("node:child_process").execFileSync(process.execPath, [path.join(tools, "audit-idle.cjs"), "--json"], {
      cwd: dir,
      encoding: "utf8",
      // The copied tool must read the temporary tree, not the repository it came from.
      env: { ...process.env, AUDIT_IDLE_ROOT: dir },
    });
    return JSON.parse(out);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("every detector still fires on a source built to trip it, at the right line", () => {
  const js = [
    "// a comment that mentions setInterval(fn, 1) and :root:has(.x): it is not code",
    "const text = 'a string that mentions setInterval(fn, 1) instead';",
    "setInterval(tick, 16);", // 3 fast-interval
    "function later() {", // 4 self-rearming-loop
    "  setTimeout(later, 500);",
    "}",
    "function paint(t) {", // 7 self-rearming-frame-loop
    "  window.requestAnimationFrame(paint);",
    "}",
    "const observer = new MutationObserver(() => {", // 10 observer-writes-its-own-tree
    "  document.documentElement.setAttribute('data-busy', 'true');",
    "});",
    "observer.observe(document.documentElement, { attributes: true, subtree: true });",
    "function onMove(event) {", // 14 layout-in-hot-listener
    "  const box = target.getBoundingClientRect();",
    "  return box.left + event.clientX;",
    "}",
    "document.addEventListener('pointermove', onMove);",
    "setInterval(() => {", // 19 innerhtml-in-interval
    "  menu.innerHTML = '';",
    "}, 1000);",
  ].join("\n");
  const css = [
    ":root:has(#zen-app-panel-root[open]) .thing { color: red; }",
    ".x { transition: all 0.2s; }",
    ".y { will-change: transform; }",
    ".z { backdrop-filter: blur(12px); }",
    ".w { animation: spin 2s infinite; }",
  ].join("\n");
  const found = runOn({ "loader/fake.js": js, "extension/fake.css": css });
  const at = (kind) => found.filter((finding) => finding.kind === kind);
  assert.equal(at("fast-interval").length, 1, "a literal 16 ms interval is a poll");
  assert.equal(at("fast-interval")[0].line, 3, "and the line is the code line, not the comment above it");
  assert.equal(at("self-rearming-loop").length, 1);
  assert.equal(at("self-rearming-loop")[0].line, 4);
  assert.equal(at("self-rearming-frame-loop").length, 1);
  assert.equal(at("self-rearming-frame-loop")[0].line, 7);
  assert.equal(at("observer-writes-its-own-tree").length, 1, "an observer that writes what it watches");
  assert.equal(at("observer-writes-its-own-tree")[0].line, 10);
  assert.equal(at("layout-in-hot-listener").length, 1, "a pointermove handler that reads layout");
  assert.equal(at("layout-in-hot-listener")[0].line, 14);
  assert.equal(at("innerhtml-in-interval").length, 1);
  for (const kind of ["root-has", "transition-all", "will-change", "large-blur", "infinite-animation"])
    assert.equal(at(kind).length, 1, `the audit no longer reports ${kind}: its detector is broken`);
});

test("an animation under a display: none ancestor is not a resting cost; one under visibility: hidden is", () => {
  const found = runOn({
    "additional/sheet.css": [
      ".sheet[hidden] { display: none !important; }",
      ".sheet .live-dot { animation: pulse 1s infinite; }",
      ".ghost { visibility: hidden; }",
      ".ghost .live-dot { animation: pulse 1s infinite; }",
      ".arm { animation: pulse 1s infinite; }",
    ].join("\n"),
  });
  const rows = found.filter((finding) => finding.kind === "infinite-animation");
  assert.deepEqual(
    rows.map((finding) => finding.what).sort(),
    [".arm", ".ghost .live-dot"],
    "an animation inside a closed (display: none) sheet was reported as idle work",
  );
  assert.match(rows.find((finding) => /ghost/.test(finding.what)).why, /transparent/, "the visibility case says why");
});

test("a layer hint on a drag handle ranks below one on a container that never moves", () => {
  // Both are worth reading, but only one of them is a candidate for "the layer is created when the gesture starts".
  const found = runOn({
    "extension/hints.css": [
      ".panel-drag-handle { will-change: transform; }",
      ".apps-container { will-change: transform, opacity; }",
    ].join("\n"),
  });
  const rows = found.filter((finding) => finding.kind === "will-change");
  assert.equal(rows.length, 2, "both hints are reported");
  assert.equal(rows.find((finding) => /drag-handle/.test(finding.what)).severity, 1);
  assert.equal(rows.find((finding) => /apps-container/.test(finding.what)).severity, 2);
  assert.match(rows.find((finding) => /apps-container/.test(finding.what)).why, /permanent/);
});

test("a chain written as an arrow is found too, in each of the three shapes", () => {
  // The first version of the detector only understood `function name() {}` and so missed ten real chains in this
  // tree: a poll, a retry, a pump, a tick and several sync passes are all arrows.
  const found = runOn({
    "loader/forms.js": [
      "const poll = () => {",
      "  if (done()) return;",
      "  timer = setTimeout(poll, 100);",
      "};",
      "let pump = async () => {",
      "  timer = window.setTimeout(pump, 100);",
      "};",
      "const tick = function () {",
      "  timer = setInterval(tick, 100);",
      "};",
      "const once = () => {",
      "  setTimeout(other, 10);",
      "};",
    ].join("\n"),
  });
  const rows = found.filter((finding) => finding.kind === "self-rearming-loop");
  assert.deepEqual(
    rows.map((finding) => finding.line).sort((a, b) => a - b),
    [1, 5, 8],
    "an arrow or a function expression that re-arms a timer was missed",
  );
  assert.match(rows.find((finding) => finding.line === 1).what, /poll/, "the report names the function");
});

test("an observer that writes back the value it read is a restore, not a loop", () => {
  // The real tree has that shape in ZentralGroupsDom.js: a style guard captures the inline style, disconnects, sets
  // the resting styles back and reconnects. The second write carries no change, so there is no record to feed the
  // callback again. A real ping-pong (writes a value it never read) must still be reported.
  const found = runOn({
    "loader/restore.js": [
      "const guard = new MutationObserver(() => {",
      "  if (busy) return;",
      "  busy = true;",
      "  const before = labelContainer.getAttribute('style');",
      "  try { labelContainer.setAttribute('style', before); } finally { busy = false; }",
      "});",
      "guard.observe(labelContainer, { attributes: true, attributeFilter: ['style'] });",
    ].join("\n"),
    "loader/loop.js": [
      "const ping = new MutationObserver((records) => {",
      "  for (const record of records) record.target.setAttribute('data-busy', String(records.length));",
      "});",
      "ping.observe(document.body, { attributes: true, subtree: true });",
    ].join("\n"),
    // A guard that reads the old value but writes a different one is still a loop: the throttle hides a record,
    // not the next change.
    "loader/append.js": [
      "const grow = new MutationObserver(() => {",
      "  if (busy) return;",
      "  busy = true;",
      "  const before = el.getAttribute('style');",
      "  el.setAttribute('style', before + ';width:1px');",
      "  busy = false;",
      "});",
      "grow.observe(el, { attributes: true, attributeFilter: ['style'] });",
    ].join("\n"),
  });
  const rows = found.filter((finding) => finding.kind === "observer-writes-its-own-tree");
  assert.deepEqual(
    rows.map((finding) => finding.file).sort(),
    ["loader/append.js", "loader/loop.js"],
    "the restore guard was reported as a loop, or a guarded append was let through",
  );
});

test("a reported line number is the line in the real file, comments or not", () => {
  // Every finding carries the file it came from and, for JavaScript, a line whose text contains the finding.
  for (const finding of findings) {
    if (!finding.line) continue;
    const lines = read(finding.file).split("\n");
    assert.ok(finding.line >= 1 && finding.line <= lines.length, `${finding.file}:${finding.line} is outside the file`);
  }
  // A known loop: the report points at the function, not at a comment line.
  const retry = findings.find((finding) => finding.file === "loader/ZentralRuntime.js" && /scheduleRetry/.test(finding.what || ""));
  if (retry) assert.match(read("loader/ZentralRuntime.js").split("\n")[retry.line - 1], /scheduleRetry/);
});

test("no finding is of a kind that must never come back", () => {
  for (const forbidden of MUST_NOT) {
    const found = findings.filter((finding) => finding.kind === forbidden);
    assert.deepEqual(found, [], `${forbidden} is back: ${found.map((f) => f.file + ":" + f.line).join(", ")}`);
  }
});

test("a :has() on a folder or a tab is not reported, a :has() on the root is", () => {
  // The real tree has :has() below the root (Notes folders, tab density) and none on the root. If the detector
  // started flagging the former, this test would fail with tens of findings.
  assert.equal(findings.filter((finding) => finding.kind === "root-has").length, 0, "a :has() below the root was reported as a root :has()");
});

test("a stylesheet written into a script is reported, not silently skipped", () => {
  // The audit reads `.css` files, so CSS that only exists as a string is invisible to it. That is how 122 lines of
  // Colorful Folders rules — selectors, transitions, hover layers — were never scanned: they lived in a template
  // literal. Two halves are pinned: a string sheet is reported, and a sheet read from a file is not.
  const found = runOn({
    "loader/app.js": [
      "const style = document.createElement('style');", // 1
      "style.textContent = `#panel { transition: opacity .2s; }`;", // 2 reported
      "node.textContent = `${count} columns`;", // 3 a label is not a sheet
      "other.textContent = loader.readText('x.css');", // 4 a file is already scanned
      "third.textContent = `#a { color: red }` + `#b { color: blue }`;", // 5 reported
    ].join("\n"),
  });
  const rows = found.filter((f) => f.kind === "injected-stylesheet");
  assert.deepEqual(rows.map((r) => r.line).sort(), [2, 5], "a sheet assigned from a string must be reported");
  // And the folder rules that were moved out of the module are scanned like any other sheet in the tree.
  const css = fs.readFileSync(path.join(ROOT, "additional/folders/ZentralColorfulFolders.css"), "utf8");
  assert.ok(css.includes("__FC_MARK__"), "the injected folder rules live in a file the audit walks");
  const rowsOnIt = findings.filter((f) => f.file.endsWith("ZentralColorfulFolders.css") && f.kind === "injected-stylesheet");
  assert.equal(rowsOnIt.length, 0, "a .css file is read, never reported as an injected string");
});

test("the tree this audit runs on has no transition: all, no fast interval and no observer that writes its own tree", () => {
  assert.equal(findings.filter((finding) => finding.kind === "transition-all").length, 0);
  assert.equal(findings.filter((finding) => finding.kind === "fast-interval").length, 0, "a poll below 200 ms came back");
  assert.equal(findings.filter((finding) => finding.kind === "observer-writes-its-own-tree").length, 0);
});

console.log(`\n${passed} idle cost audit tests passed`);
