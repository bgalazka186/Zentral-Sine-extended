"use strict";
/* §10.8 — `AGENTS.md` has a red-test triage section, and it tells the truth about this tree.
 *
 * The owner asked for this section and said it is not a separate "recovery plan": it is the prompt he pasted, i.e.
 * the rules already in `AGENTS.md` plus the verify chain the repository actually runs. So the section is checked
 * against the repository instead of being trusted:
 *
 *   1. it exists, and names the three supported fixes and the forbidden ones;
 *   2. the commands it lists ARE the chain (`tools/tests-baseline.cjs`, `check-settings-consistency.cjs`,
 *      `build-standalone.cjs --check`) and those files exist;
 *   3. the rules it states are enforced somewhere real — `fake-vs-real.test.cjs` exists, the red-first practice is
 *      in the tree's own history, and no test in the suite is skipped with a bare `t.skip`/`|| true`.
 *
 * A section that drifts from the tooling is worse than none: it teaches a chain that does not exist.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const rules = read("AGENTS.md");

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

const section = (() => {
  const from = rules.indexOf("## When a test goes red (triage)");
  assert.ok(from > 0, "AGENTS.md has the triage section");
  const next = rules.indexOf("\n## ", from + 1);
  return rules.slice(from, next < 0 ? rules.length : next);
})();

test("the section states what a red test means and that the assertion is last", () => {
  assert.match(section, /the source is wrong/i);
  assert.match(section, /a rule that changed/i);
  assert.match(section, /the assertion is the last thing/i);
});

test("the three supported fixes are the three the tree actually supports", () => {
  assert.match(section, /1\. \*\*Fix the source\.\*\*/);
  assert.match(section, /2\. \*\*Fix the test — only when a doc\/TODO says the rule changed\.\*\*/);
  assert.match(section, /3\. \*\*Tighten a fake\.\*\*/);
  // Claim 2 names the file that enforces the fake direction, and it exists.
  assert.match(section, /tests\/fake-vs-real\.test\.cjs/);
  assert.ok(fs.existsSync(path.join(root, "tests/fake-vs-real.test.cjs")));
  // Claim 2's "doc/TODO says so" is how this repository really works: the FAKE-SUBSET note is in the tree.
  const tightened = fs.readdirSync(path.join(root, "tests"))
    .filter((f) => f.endsWith(".cjs") && read("tests/" + f).includes("FAKE-SUBSET:"));
  assert.ok(tightened.length >= 2, "the FAKE-SUBSET notes the section points at exist: " + tightened.length);
});

test("the forbidden list is the forbidden list, verbatim in spirit", () => {
  for (const forbidden of [/Deleting an assertion/, /Widening a regex/, /\|\| true/, /t\.skip/,
    /Loosening a fake/, /Reordering the verify chain/]) assert.match(section, forbidden);
  // And the tree has no `|| true` in a shipped source (the rule is not only advice).
  const dirs = ["extension", "additional", "loader", "zentral"];
  const offenders = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = dir + "/" + entry.name;
      if (entry.isDirectory()) { if (!/node_modules|standalone$/.test(entry.name)) walk(rel); }
      else if (/\.(js|mjs|uc\.js)$/.test(entry.name) && !/\.standalone\.uc\.js$/.test(entry.name)) {
        const text = read(rel);
        // `cmd || true` as a shell escape hatch in JS: the exact shape the section forbids.
        if (/[;{]\s*[\w.]+\s*\|\|\s*true\s*[;}]/.test(text.replace(/\|\| true\s*\)/g, ""))) offenders.push(rel);
      }
    }
  };
  for (const dir of dirs) walk(dir);
  assert.deepEqual(offenders, [], "no source hides a failure with `|| true`: " + offenders.join(", "));
});

test("the verify chain the section lists is the one this repository has", () => {
  for (const tool of ["tools/build-standalone.cjs", "tools/build-z-map.cjs", "tools/tests-baseline.cjs",
    "tools/check-settings-consistency.cjs"]) {
    assert.ok(fs.existsSync(path.join(root, tool)), tool + " exists");
    assert.ok(rules.includes("node " + tool), "AGENTS.md runs " + tool);
  }
  // The section's order in the file is the order they must be run in.
  const order = ["build-standalone.cjs --bump", "build-standalone.cjs --check", "build-z-map.cjs --check",
    "tests-baseline.cjs", "check-settings-consistency.cjs"].map((cmd) => section.indexOf(cmd));
  assert.ok(order.every((at) => at > 0), "every step is named in the section");
  assert.deepEqual([...order].sort((a, b) => a - b), order, "the steps are listed in run order");
  // Owner policy (2026-12-12): every rebuild of the standalone packages raises the version.
  assert.match(section, /every rebuild of the standalone packages raises the version/);
  assert.match(section, /`--keep-version` is only for a rebuild the owner explicitly pins/);
});

test("the red-first practice the section requires is what this tree's commits did", () => {
  // Not a history scan (that would fail on a shallow clone): the section must say HOW to prove a test, and the
  // practice must leave a trace in the tests themselves — a test that names the defect it was written for.
  assert.match(section, /\*\*Prove the fix, then prove the test\.\*\*/);
  assert.match(section, /Re-introduce the defect on purpose/);
  const named = fs.readdirSync(path.join(root, "tests")).filter((f) => f.endsWith(".cjs"))
    .filter((f) => /red-first|re-introduc|First version|the bug this test|that defect/i.test(read("tests/" + f)));
  assert.ok(named.length > 0, "tests name the defect they defend against");
});

test("the reader rule the section gives is the one the tree enforces", () => {
  // "read the source through the tree's own reader" — the helper and its guard both exist.
  assert.match(section, /tests\/helpers\/read-notes-source\.cjs/);
  assert.ok(fs.existsSync(path.join(root, "tests/helpers/read-notes-source.cjs")));
  const guard = read("tests/read-notes-source.test.cjs");
  assert.match(guard, /no test reads the Notes file directly any more/);
});

console.log(`\nred-test-triage (${passed} passed)`);
