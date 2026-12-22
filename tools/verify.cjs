#!/usr/bin/env node
"use strict";
/* One read-only verify command: the build checks, then every test file through a worker pool.
 *
 *   node tools/verify.cjs              # workers = CPU count
 *   node tools/verify.cjs --jobs 8
 *
 * Prints only failures (name plus the last lines of output) and the total time. Exit 1 on any failure.
 * Performance files run one at a time after the pool, with the same single retry as tests/run-all.cjs.
 */
const os = require("node:os");
const { execFile } = require("node:child_process");
const path = require("node:path");
const { discover, runFile, isPerfFile } = require("../tests/run-all.cjs");

const ROOT = path.resolve(__dirname, "..");
const TAIL_LINES = 15;
const CHECKS = [
  ["tools/build-preferences.cjs", "--check"],
  ["tools/build-standalone.cjs", "--check"],
  ["tools/check-settings-consistency.cjs"],
  ["tools/build-z-map.cjs", "--check"],
  ["tools/check-todo.cjs"],
  ["tools/apply-console-clipboard.cjs", "--check"],
];

async function pool(items, limit, work) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) await work(items[next++]);
  }));
}

const tail = (result) => (result.stdout + "\n" + result.stderr).trimEnd().split(/\r?\n/).slice(-TAIL_LINES);

async function verify({ checks = CHECKS, files = discover(), jobs = os.availableParallelism(), log = console.log } = {}) {
  const started = Date.now();
  const failed = [];
  let skipped = 0;
  const report = (name, result) => {
    if (result.code === 0) {
      if (/^SKIP:/m.test(result.stdout)) skipped++;
      return;
    }
    failed.push(name);
    log("FAIL " + name);
    for (const line of tail(result)) log("    " + line);
  };
  const run = (file, perf = false, env = {}) => runFile(file, perf, env, { heartbeat: false });
  const name = (file) => path.relative(ROOT, file);

  // Checks run one at a time and before the tests: a stale build explains many red tests.
  for (const [script, ...args] of checks) report([script, ...args].join(" "), await runCheck(path.resolve(ROOT, script), args));

  await pool(files.filter((file) => !isPerfFile(file)), jobs, async (file) => report(name(file), await run(file)));
  for (const file of files.filter(isPerfFile)) {
    let result = await run(file, true);
    if (result.code !== 0) result = await run(file, true);
    report(name(file), result);
  }

  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  log((failed.length ? failed.length + " failed" : "All passed") + ": " + checks.length + " checks, " + files.length +
    " test files" + (skipped ? " (" + skipped + " skipped)" : "") + ", " + jobs + " workers, " + seconds + " s");
  return failed;
}

function runCheck(script, args) {
  return new Promise((resolve) => {
    execFile(process.execPath, [script, ...args], { cwd: ROOT, encoding: "utf8", maxBuffer: 16 * 1024 * 1024, timeout: 300000 },
      (error, stdout, stderr) => resolve({ code: error ? 1 : 0, stdout, stderr: stderr || (error ? error.message : "") }));
  });
}

if (require.main === module) {
  const at = process.argv.indexOf("--jobs");
  const jobs = at < 0 ? undefined : Number(process.argv[at + 1]);
  if (at >= 0 && !(Number.isInteger(jobs) && jobs > 0)) {
    console.error("Usage: node tools/verify.cjs [--jobs N]");
    process.exitCode = 2;
  } else {
    verify({ jobs }).then(
      (failed) => { process.exitCode = failed.length ? 1 : 0; },
      (error) => { console.error("verify failed:", error); process.exitCode = 1; },
    );
  }
}

module.exports = { verify, CHECKS };
