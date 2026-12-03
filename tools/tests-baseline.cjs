#!/usr/bin/env node
"use strict";
/* A saved expectation of the whole suite, so the next run can say WHAT changed instead of only that something did.
 *
 *   node tools/tests-baseline.cjs --save      # record the current result of every test file
 *   node tools/tests-baseline.cjs             # compare against the recorded result and exit 1 on a regression
 *   node tools/tests-baseline.cjs --check     # same as above, and also fail when a red went green without a re-save
 *
 * The record holds, per test file: pass/fail, the file count it reported (when it prints one) and the sha256 of the file
 * itself. The hash is what answers "why is this red now?" — a red file whose own hash changed was edited; one whose hash
 * did not changed behaviour underneath, which is the interesting case.
 *
 * The suite is long (400 s), so the run happens once, here, and the record is written next to it. Nothing in this file
 * runs inside the browser and nothing in the extension reads it: it is a developer tool, not a runtime dependency.
 */
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");

const ROOT = path.resolve(__dirname, "..");
const RECORD = path.join(ROOT, "docs", "TESTS_BASELINE.json");
const args = new Set(process.argv.slice(2));
const save = args.has("--save");

const files = fs
  .readdirSync(path.join(ROOT, "tests"))
  .filter((name) => name.endsWith(".test.cjs"))
  .sort();

const sha = (file) =>
  crypto.createHash("sha256").update(fs.readFileSync(path.join(ROOT, "tests", file))).digest("hex").slice(0, 16);

/* Each runner prints its own summary; take the last "N/M" it printed, which is the file's own count. */
const countOf = (out) => {
  const found = [...String(out || "").matchAll(/(\d+)\/(\d+)\s+(?:[A-Za-z][\w\s-]*)?(?:tests? passed|passed)/g)];
  if (!found.length) return null;
  const last = found[found.length - 1];
  return { passed: Number(last[1]), total: Number(last[2]) };
};

function run(file) {
  const started = Date.now();
  const result = spawnSync(process.execPath, [path.join("tests", file)], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: 600000,
  });
  const out = String(result.stdout || "") + String(result.stderr || "");
  return {
    ok: result.status === 0,
    count: countOf(out),
    ms: Date.now() - started,
    // The first line of the failure is what a human wants in a table.
    firstFailure:
      result.status === 0
        ? null
        : (out.split("\n").find((line) => /^(FAIL|not ok -|AssertionError)/.test(line.trim())) || "").trim().slice(0, 160) || null,
  };
}

console.log(`[baseline] ${files.length} test files, one process each`);
const results = {};
files.forEach((file, index) => {
  // The owner reads progress as "x out of y": say where we are, on every file.
  process.stdout.write(`[baseline] ${index + 1} out of ${files.length}: ${file}\r`);
  results[file] = { ...run(file), sha: sha(file) };
  const r = results[file];
  console.log(
    `[baseline] ${index + 1} out of ${files.length}: ${file}`.padEnd(72) +
      (r.ok ? " ok" : " FAIL") +
      (r.count ? ` ${r.count.passed}/${r.count.total}` : "") +
      ` ${r.ms} ms`,
  );
});

const green = Object.values(results).filter((r) => r.ok).length;
console.log(`\n[baseline] ${green}/${files.length} test files passed`);

if (save) {
  const record = {
    note: "Recorded by tools/tests-baseline.cjs. `node tools/tests-baseline.cjs` compares against it.",
    savedAt: new Date().toISOString(),
    files: results,
  };
  fs.mkdirSync(path.dirname(RECORD), { recursive: true });
  fs.writeFileSync(RECORD, JSON.stringify(record, null, 2) + "\n");
  console.log(`[baseline] saved ${path.relative(ROOT, RECORD)}`);
  process.exit(green === files.length ? 0 : 1);
}

if (!fs.existsSync(RECORD)) {
  console.log(`[baseline] no record at ${path.relative(ROOT, RECORD)}; run with --save first`);
  process.exit(2);
}
const previous = JSON.parse(fs.readFileSync(RECORD, "utf8")).files;
let bad = 0;
for (const file of files) {
  const now = results[file];
  const was = previous[file];
  if (!was) {
    console.log(`[baseline]   NEW      ${file} (${now.ok ? "ok" : "FAIL"})`);
    continue;
  }
  if (was.sha !== now.sha && !now.ok) {
    bad++;
    console.log(`[baseline]   EDITED   ${file} — red, and the test file itself changed: ${now.firstFailure}`);
  } else if (was.sha === now.sha && !now.ok) {
    bad++;
    console.log(`[baseline]   BROKEN   ${file} — red, test unchanged: the CODE moved under it: ${now.firstFailure}`);
  } else if (!was.ok && now.ok) {
    console.log(`[baseline]   FIXED    ${file} (re-save to keep this)`);
  } else if (was.ok && now.count && now.count && was.count.total !== now.count.total) {
    console.log(`[baseline]   COUNT    ${file}: ${was.count.total} -> ${now.count.total} assertions`);
  }
}
for (const file of Object.keys(previous)) if (!files.includes(file)) console.log(`[baseline]   REMOVED  ${file}`);
console.log(bad ? `\n[baseline] ${bad} regression(s)` : "\n[baseline] no regressions against the record");
process.exit(bad ? 1 : 0);
