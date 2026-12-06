"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

/* FIXTURES LIVE OUTSIDE THE REPOSITORY. These were created inside `tests/`, so their printed
 * lines -- `tests/.tmp-run-all-hang-CqUrXd/hanging.test.cjs` and its deliberate "did not finish
 * within 1 s" -- appeared in the CI log looking exactly like a genuine failing test file. A
 * reviewer read one as a real failure, and this suite exists to make that impossible. The
 * system temp directory is also where a fixture belongs: nothing here is part of the tree. */
const mkFixture = (label) => fs.mkdtempSync(path.join(os.tmpdir(), "zentral-run-all-" + label + "-"));

test("run-all fails on a failing child and reports TODO tests", () => {
  const fixtureDir = mkFixture("fail");
  try {
    fs.writeFileSync(path.join(fixtureDir, "failing.test.cjs"), [
      "const test = require('node:test');",
      "const assert = require('node:assert/strict');",
      "test('deliberately failing fixture', () => assert.equal(1, 2, 'fixture expected assertion'));",
      "",
    ].join("\n"));
    fs.writeFileSync(path.join(fixtureDir, "todo.test.cjs"), [
      "const test = require('node:test');",
      "test('deliberately unfinished fixture', { todo: 'fixture TODO' }, () => {});",
      "",
    ].join("\n"));

    const runner = path.join(__dirname, "run-all.cjs");
    const summaryFile = path.join(fixtureDir, "step-summary.md");
    // `GITHUB_ACTIONS` is set on purpose here: this fixture asserts that the runner WRITES a summary and an
    // annotation. It must write them to `summaryFile`, never to the job summary the owner reads.
    const result = spawnSync(process.execPath, [runner], {
      cwd: path.resolve(__dirname, ".."),
      env: { ...process.env, ZENTRAL_TEST_DIR: fixtureDir, GITHUB_ACTIONS: "true", GITHUB_STEP_SUMMARY: summaryFile },
      encoding: "utf8",
      timeout: 15000,
    });
    const output = (result.stdout || "") + "\n" + (result.stderr || "");
    assert.ifError(result.error);
    assert.equal(result.status, 1, output);
    assert.match(output, /1 failed/);
    assert.match(output, /1 TODO failing: todo\.test\.cjs: deliberately unfinished fixture/);
    assert.match(output, /Failed files: failing\.test\.cjs/);
    assert.match(output, /REGRESSION FAILURE DETAILS/);
    assert.match(output, /fixture expected assertion/);
    assert.match(output, /failing\.test\.cjs:\d+:\d+/);
    assert.match(output, /::error file=.+failing\.test\.cjs,line=\d+/);
    // ...and the annotation must carry a usable file for a fixture that lives OUTSIDE the repo,
    // which is where all three fixtures now live. The locator used to accept only paths under
    // tests/, additional/ or tools/, so every annotation for a temp-dir fixture silently lost
    // its `file=`, and GitHub could not attach the error to anything.
    const annotation = (output.match(/::error[^\n]*/) || [""])[0];
    const file = (annotation.match(/file=([^,]+)/) || [])[1];
    assert.ok(file, "the annotation names a file: " + annotation.slice(0, 160));
    assert.match(decodeURIComponent(file.replace(/%2C/g, ",")), /failing\.test\.cjs$/,
      "and it is the failing file, not a neighbour");
    const summary = fs.readFileSync(summaryFile, "utf8");
    assert.match(summary, /Regression test failure details/);
    assert.match(summary, /fixture expected assertion/);
    assert.match(summary, /failing\.test\.cjs:\d+:\d+/);
  } finally {
    fs.rmSync(fixtureDir, { recursive: true, force: true });
  }
});

test("run-all stops a test file that never finishes and reports it as a failure", () => {
  const fixtureDir = mkFixture("hang");
  try {
    fs.writeFileSync(path.join(fixtureDir, "hanging.test.cjs"), 'console.log("output before the endless part");\nfor (;;) {}\n');
    fs.writeFileSync(path.join(fixtureDir, "passing.test.cjs"), 'console.log("ok - fixture that ends");\n');
    const started = Date.now();
    // The limit is what this test spends in wall time: the child runner waits the whole timeout before it stops the
    // file. At 2000 ms the self-test itself finished a few milliseconds over two seconds, which is the per-test budget
    // a CI reporter applies, so it reported "did not finish within 2 s" as a FAILURE OF THIS TEST rather than as the
    // message it was checking for. 1000 ms is the runner's own floor (`Math.max(1000, ...)`), proves exactly the same
    // thing, and halves the wait — the self-test stops being the slowest file in this directory.
    const LIMIT_MS = 1000;
    // A DELIBERATE FAILURE MUST NOT REACH THE REAL JOB SUMMARY. This spawn inherits the CI environment, so the inner
    // runner saw `GITHUB_ACTIONS=true` and the real `GITHUB_STEP_SUMMARY`, and appended its fixture's failure to it --
    // `1 failed · 1/2 test files passed` with a path under /tmp, sitting in the pull request next to the real result.
    // The fixture is a test of the runner, so its summary goes to the fixture directory.
    const result = spawnSync(process.execPath, [path.join(__dirname, "run-all.cjs")], {
      cwd: path.resolve(__dirname, ".."),
      env: {
        ...process.env,
        ZENTRAL_TEST_DIR: fixtureDir,
        ZENTRAL_TEST_TIMEOUT_MS: String(LIMIT_MS),
        GITHUB_STEP_SUMMARY: path.join(fixtureDir, "step-summary.md"),
      },
      encoding: "utf8",
      timeout: 60000,
    });
    const output = (result.stdout || "") + "\n" + (result.stderr || "");
    assert.ifError(result.error);
    assert.equal(result.status, 1, output);
    assert.ok(Date.now() - started < 30000, "the run ended soon after the limit");
    assert.match(output, /Test files: 1\/2 passed; 1 failed/);
    assert.match(output, /Failed files: hanging\.test\.cjs/);
    assert.match(output, new RegExp("What failed: Error: hanging\\.test\\.cjs did not finish within " + LIMIT_MS / 1000 + " s and was stopped\\."));
    assert.match(output, /compare them with ===/, "the message names the usual cause");
    assert.match(output, /output before the endless part/, "what the file printed before it stalled is kept");
  } finally {
    fs.rmSync(fixtureDir, { recursive: true, force: true });
  }
});

test("run-all --tz runs calendar and reminder fixtures in the four declared zones only", () => {
  const fixtureDir = mkFixture("tz");
  try {
    fs.writeFileSync(path.join(fixtureDir, "notes-calendar-zone.test.cjs"), 'console.log("zone:" + process.env.TZ);\n');
    fs.writeFileSync(path.join(fixtureDir, "plain.test.cjs"), 'console.log("plain fixture must not run");\n');
    fs.writeFileSync(path.join(fixtureDir, "notes-calendar-perf.test.cjs"), 'console.log("perf fixture must not run");\n');
    const runner = path.join(__dirname, "run-all.cjs");
    const result = spawnSync(process.execPath, [runner, "--tz"], {
      cwd: path.resolve(__dirname, ".."),
      env: { ...process.env, ZENTRAL_TEST_DIR: fixtureDir, GITHUB_STEP_SUMMARY: path.join(fixtureDir, "step-summary.md") },
      encoding: "utf8",
      timeout: 30000,
    });
    const output = (result.stdout || "") + "\n" + (result.stderr || "");
    assert.ifError(result.error);
    assert.equal(result.status, 0, output);
    for (const zone of ["UTC", "Europe/Warsaw", "America/Los_Angeles", "Pacific/Auckland"]) {
      assert.match(output, new RegExp("zone:" + zone));
      assert.match(output, new RegExp("TZ=" + zone));
    }
    assert.doesNotMatch(output, /plain fixture must not run/);
    assert.doesNotMatch(output, /perf fixture must not run/);
    assert.match(output, /Timezone matrix files: 4\/4 passed/);
  } finally {
    fs.rmSync(fixtureDir, { recursive: true, force: true });
  }
});

/* Every fixture spawn above inherits `process.env`, which on CI carries `GITHUB_ACTIONS` and the real
 * `GITHUB_STEP_SUMMARY`. A fixture that fails on purpose then writes its own failure -- a temp path, a
 * deliberate "did not finish within 1 s" -- into the job summary that the owner reads as the build result.
 * The test above for the hang fixture fixed the one case that was visible; this keeps the next fixture honest. */
test("every fixture spawn in this file redirects the job summary", () => {
  const self = fs.readFileSync(__filename, "utf8");
  const body = self.slice(self.indexOf("FIXTURES LIVE OUTSIDE"), self.indexOf('test("every fixture spawn'));
  const spawns = [...body.matchAll(/spawnSync\(process\.execPath/g)].length;
  assert.ok(spawns >= 3, "the fixture runs are still here: " + spawns);
  // Either the literal path, or the `summaryFile` it was built from -- both are inside the fixture directory.
  const redirected = [...body.matchAll(/GITHUB_STEP_SUMMARY: (path\.join\(fixtureDir|summaryFile)/g)].length;
  assert.equal(redirected, spawns, "each spawn names its own step summary, not the job's: " + redirected + " of " + spawns);
});
