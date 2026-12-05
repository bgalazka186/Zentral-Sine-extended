"use strict";
/* The A8 answers, checked against the tree they quote.
 *
 * `docs/owner-questions-answered.md` answers seven of §8's fifteen questions from the repository instead of from the
 * owner. An answer like "nothing in this tree writes that pref" is only worth having if it stays true, so this test
 * re-runs the searches the document reports and checks the citations it prints.
 *
 * It also guards the failure that produced this file twice: `docs/*` is gitignored, so an un-excepted document is
 * silently left out of the commit that claims it. The .gitignore exceptions are part of the assertion.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const lines = (rel) => read(rel).split("\n");

/** Every tracked file whose name matches, minus the standalone builds (they are derived artifacts, not sources). */
const walk = (dir, out = []) => {
  for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    if (["node_modules", ".git", "dist", "build", "out"].includes(entry.name)) continue;
    const rel = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) walk(rel, out);
    else if (/\.(cjs|js|mjs|uc\.js|json)$/.test(entry.name) && !/\.standalone\./.test(entry.name)) out.push(rel);
  }
  return out;
};

const answers = read("docs/owner-questions-answered.md");
const todo = read("TODO_OPEN_ITEMS.md");
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

test("the document is the one the TODO promises, and both are committed", () => {
  assert.match(todo, /docs\/owner-questions-answered\.md/, "the TODO still points at it");
  const ignore = read(".gitignore");
  assert.match(ignore, /^!docs\/owner-questions-answered\.md$/m, "it is excepted from the docs/* ignore");
  assert.match(ignore, /^!docs\/message-manager-measurement\.md$/m, "and so is the measurement record");
});

test("Q3: no mod of this tree writes the two compact prefs the owner asked about", () => {
  const files = walk(".");
  const writers = [];
  for (const rel of files) {
    const text = read(rel);
    for (const pref of ["zen.view.compact.sidebar-keep-hover.duration", "zen.view.compact.outside-window-edge-offset.horizontal"]) {
      if (!text.includes(pref)) continue;
      // A write is a set*Pref call whose argument is one of these names, in any quoting style.
      const write = new RegExp(`set(?:Int|Bool|String|Char)?Pref\\(\\s*["'\`]${pref.replace(/\./g, "\\.")}`);
      if (write.test(text)) writers.push(rel + " → " + pref);
    }
  }
  assert.deepEqual(writers, [], "the answer 'no mod writes it' still holds");
});

test("Q3: the citations it gives are readers, and the two it calls settings rows really are rows", () => {
  const hover = lines("extension/panels/interaction/ZentralPanelHover.js");
  assert.match(hover[1427], /zen\.view\.compact\.sidebar-keep-hover\.duration/, "the clamp reads it at :1428");
  assert.match(hover[1423], /250/, "and the clamp's floor is 250");
  const settings = lines("extension/settings/controllers/ZentralNativeBrowserSettings.js");
  assert.match(settings[59], /zen\.view\.compact\.sidebar-keep-hover\.duration/, "the row at :60");
  assert.match(settings[66], /zen\.view\.compact\.outside-window-edge-offset\.horizontal/, "the row at :67");
  const compactHover = lines("additional/tabs/compact-hover/ZentralCompactHover.uc.js");
  assert.match(compactHover[560], /sidebar-keep-hover\.duration/, "the tunable read at :561");
  assert.match(compactHover[739], /sidebar-keep-hover\.duration/, "and the observer at :740");
});

test("Q8: LIGHT_TARGETS is still the list, with the page blur still the only look", () => {
  const boost = lines("additional/boost/ZentralBoost.uc.js");
  const start = boost.findIndex((l) => /const LIGHT_TARGETS = Object\.freeze\(\[/.test(l));
  assert.ok(start > 0, "the frozen list exists");
  const block = boost.slice(start, start + 30).join("\n");
  for (const key of ["arc-compact-sidebar-blur", "arc-urlbar-blur", "arc-findbar-blur", "arc-mediaplayer-blur",
    "mod.sameerasw_zen_animations", "mod.sameerasw.zen_no_shadow", "mod.sameerasw.zen_bg_blur",
    "librarytweaks-content-animate"]) {
    assert.ok(block.includes(key), "the list still carries " + key);
  }
  const looks = block.split("\n").filter((l) => /^\s*\{ key:.*looks: true/.test(l));
  assert.equal(looks.length, 1, "exactly one entry is a look");
  assert.match(looks[0], /zen_bg_blur/, "and it is the page background blur");
  // The undo entry keeps the previous value per target.
  const push = boost.findIndex((l) => /light\.undo\.push\(\{ key: target\.key, kind: target\.kind, value: row\.from \}\)/.test(l));
  assert.ok(push > start, "undo stores the value it replaced");
});

test("Q1: neither paste is stored, so the answer says 'assumed' rather than inventing a match", () => {
  assert.match(answers, /neither is stored|not written to a file/);
  assert.match(todo, /\| E \| Wanted mods, \*\*no Zentral\*\* \(assumed, see Q1\)/, "the TODO still labels it assumed");
});

test("the count is honest: seven answered, and the heading says seven", () => {
  assert.match(todo, /^\*\*Seven of the fifteen are answered from the tree/m);
  assert.match(answers, /One correction to the count[\s\S]{0,400}?\*\*seven\*\*/);
  for (const q of ["Q1", "Q3", "Q5", "Q6", "Q7", "Q8", "Q10"]) {
    assert.match(answers, new RegExp(`## ${q} `), q + " has its own answer section");
  }
});

console.log(`\nowner-questions-answered (${passed} passed)`);
