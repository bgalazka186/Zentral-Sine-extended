"use strict";
// N09: tools/verify.cjs names a broken test with its last lines of output, stays quiet about passing ones.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { verify, CHECKS } = require("../tools/verify.cjs");

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zentral-verify-"));
  const file = (name, source) => {
    const full = path.join(dir, name);
    fs.writeFileSync(full, source);
    return full;
  };
  try {
    const files = [
      file("good.test.cjs", "console.log('quiet-marker');"),
      file("broken.test.cjs", "console.log('early');for(let i=0;i<30;i++)console.log('line'+i);process.exit(1);"),
      file("skip.test.cjs", "console.log('SKIP: nothing to do');"),
      file("slow-perf.test.cjs", "process.exit(0);"),
    ];
    const lines = [];
    const failed = await verify({ checks: [], files, jobs: 2, log: (line) => lines.push(line) });
    const text = lines.join("\n");
    assert.equal(failed.length, 1);
    assert.match(failed[0], /broken\.test\.cjs$/);
    assert.match(text, /FAIL .*broken\.test\.cjs/);
    assert.match(text, /line29/, "the last lines are shown");
    assert.doesNotMatch(text, /early|quiet-marker/, "nothing else is printed");
    assert.match(text, /1 failed: 0 checks, 4 test files \(1 skipped\), 2 workers, [\d.]+ s$/);

    const bad = await verify({ checks: [[file("check.cjs", "process.exit(process.argv[2]==='--check'?1:0)"), "--check"]], files: [], jobs: 1, log: () => {} });
    assert.equal(bad.length, 1, "a failing check fails the run and receives its arguments");
    for (const [script] of CHECKS) assert.ok(fs.existsSync(path.join(__dirname, "..", script)), script);
    console.log("verify: 2/2 tests passed");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
