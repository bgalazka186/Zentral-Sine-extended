'use strict';
/* ONE WRITER FOR THE BUILD AND THE HELPER ID.
 *
 * The round-11/12 bug: `BUILD` was bumped in the parent while `EXPERIMENT_BUILD` stayed at the old
 * value in the actor and in the frame helper. Nothing compared them, so the parent refused every
 * clone as a "stale helper" and the owner restarted into the same line.
 *
 * `tests/video-build-contract.test.cjs` now fails when the three values drift. That is the alarm,
 * not the cure: it still leaves three files to edit by hand, three chances to forget one, and a
 * hand-edited block that no tool owns. `additional/video/build.json` is the one record, and
 * `tools/sync-video-build.cjs` is the only writer:
 *
 *   node tools/sync-video-build.cjs --check     exit 1 and name every file that disagrees, record included
 *   node tools/sync-video-build.cjs             make all three agree, in place
 *   node tools/sync-video-build.cjs --set <id>  change both values everywhere in one step
 *
 * This test drives the real tool against a throwaway copy of the three files (`--root`), so it can
 * prove both directions without touching the checkout:
 *
 *   1. on the tree as committed, `--check` passes and `--set` changes nothing;
 *   2. a drift in ANY of the three files is reported with that file named, in both values;
 *   3. plain run rewrites every file and `--check` then passes;
 *   4. `--set` changes build and helper id together -- the parent's `BUILD` sits OUTSIDE the
 *      generated helper block, so the tool must know all four places, not just the block.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const TOOL = path.join(root, 'tools/sync-video-build.cjs');
const RECORD = 'additional/video/build.json';
const FILES = {
  parent: 'additional/video/ZentralVideoPreview.uc.js',
  actor: 'additional/video/content/ZentralVideoActor.sys.mjs',
  frame: 'additional/video/content/ZentralVideoFrame.js',
};
const LINES = {
  parent: [
    ['helperId', /(const EXPERIMENT_HELPER_ID = ")([^"]+)(";)/],
    ['build', /(const BUILD = ")([^"]+)(";)/],
  ],
  actor: [
    ['helperId', /(const EXPERIMENT_HELPER_ID = ")([^"]+)(";)/],
    ['build', /(const EXPERIMENT_BUILD = ")([^"]+)(";)/],
  ],
  frame: [
    ['helperId', /(const EXPERIMENT_HELPER_ID = ")([^"]+)(";)/],
    ['build', /(const EXPERIMENT_BUILD = ")([^"]+)(";)/],
  ],
};

let passed = 0;
const ok = (name) => { passed++; console.log('ok -', name); };

function copy(root) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zvp-build-'));
  for (const file of [...Object.values(FILES), RECORD]) {
    const target = path.join(dir, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(root, file), target);
  }
  return dir;
}
const read = (dir, key) => fs.readFileSync(path.join(dir, FILES[key]), 'utf8');
const values = (dir, key) => Object.fromEntries(LINES[key].map(([name, re]) => {
  const match = re.exec(read(dir, key));
  assert.ok(match, name + " constant missing from " + FILES[key]);
  return [name, match[2]];
}));
const run = (dir, ...args) => spawnSync(process.execPath, [TOOL, '--root', dir, ...args], { encoding: 'utf8' });

// ---- 1. the whole file system has one writer, and today it agrees with itself ----------
{
  assert.ok(fs.existsSync(TOOL), 'tools/sync-video-build.cjs exists');
  const check = run(root, '--check');
  assert.equal(check.status, 0, 'the committed tree is in sync: ' + (check.stdout + check.stderr).trim());
  assert.match(check.stdout, /in sync/i);
  // In sync AND writing what it read: a run must leave every byte where it was.
  const dir = copy(root);
  const before = Object.keys(FILES).map((key) => read(dir, key));
  const write = run(dir);
  assert.equal(write.status, 0, 'a plain run succeeds: ' + (write.stdout + write.stderr).trim());
  assert.deepEqual(Object.keys(FILES).map((key) => read(dir, key)), before,
    'a synced tree is not rewritten, not even whitespace');
  fs.rmSync(dir, { recursive: true, force: true });
  ok('the tool exists, the committed tree is in sync, and a run is a no-op on it');
}

// ---- 2. drift in any single file is caught and named --------------------------------
{
  const reference = values(root, 'parent').build;
  for (const culprit of Object.keys(FILES)) {
    const dir = copy(root);
    const file = path.join(dir, FILES[culprit]);
    const before = fs.readFileSync(file, 'utf8');
    // A real, single-field drift: the parent's build, changed by one character, in one file.
    const drifted = before.replace(new RegExp('(const (?:BUILD|EXPERIMENT_BUILD) = ")' + reference.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(")'),
      (_all, open, close) => open + (reference.replace(/-twitch$|-fix$/, '-drifted') !== reference ? reference.replace(/-twitch$|-fix$/, '-drifted') : reference + '-drifted') + close);
    fs.writeFileSync(file, drifted);
    assert.notEqual(fs.readFileSync(file, 'utf8'), before, 'the drift was actually written to ' + culprit);

    const check = run(dir, '--check');
    assert.equal(check.status, 1, culprit + ' drifted but --check passed');
    assert.ok((check.stdout + check.stderr).includes(FILES[culprit]),
      'the report names the file that disagrees');
    assert.ok((check.stdout + check.stderr).includes('DRIFT'), 'and marks the row');

    const fix = run(dir);
    assert.equal(fix.status, 0, 'repair of ' + culprit + ' failed: ' + (fix.stdout + fix.stderr).trim());
    assert.equal(run(dir, '--check').status, 0, culprit + ' is still out of sync after a run');
    assert.deepEqual(values(dir, culprit), values(root, culprit),
      'the repaired file carries the parent values again');
    fs.rmSync(dir, { recursive: true, force: true });
  }
  ok('a drift in the parent, the actor or the frame is named, and one run repairs it');
}

// ---- 2b. the record wins over a drifted source file --------------------------------
// The tool must never take its order from whichever file it reads first: a parent whose BUILD was
// bumped while the record was not would then rewrite both helpers to match the mistake.
{
  const dir = copy(root);
  const parent = path.join(dir, FILES.parent);
  fs.writeFileSync(parent, fs.readFileSync(parent, 'utf8').replace(/(const BUILD = ")[^"]+(")/,
    '$1video-preview-2026-12-02-26-window-and-record-wins$2'));
  const check = run(dir, '--check');
  assert.equal(check.status, 1, 'a drifted parent is a drift, even though the parent is the refuser');
  assert.ok((check.stdout + check.stderr).includes(FILES.parent), 'and the report names it');
  assert.equal(run(dir).status, 0);
  assert.deepEqual(values(dir, 'parent'), values(dir, 'actor'),
    'the helpers were NOT rewritten to match the drifted parent, the parent came back to the record');
  assert.equal(values(dir, 'parent').build, values(root, 'parent').build, 'the record value won');
  fs.rmSync(dir, { recursive: true, force: true });
  ok('the record is the authority: a drifted parent is repaired, not obeyed');
}

// ---- 2c. a drifted record still fails closed --------------------------------------
{
  const dir = copy(root);
  const record = path.join(dir, RECORD);
  const data = JSON.parse(fs.readFileSync(record, 'utf8'));
  data.helperId = 'ffffffffffffffff';
  fs.writeFileSync(record, JSON.stringify(data, null, 2));
  const check = run(dir, '--check');
  assert.equal(check.status, 1, 'a record that disagrees with the files is a drift');
  assert.match(check.stdout + check.stderr, /ffffffffffffffff/, 'and it shows the recorded value');
  fs.rmSync(dir, { recursive: true, force: true });
  ok('a drifted record is reported with its own value, not silently preferred');
}

// ---- 3. --set changes both values in all four places --------------------------------
{
  const dir = copy(root);
  const set = run(dir, '--set', 'video-preview-2099-01-01-09-test', '--helper', '0123456789abcdef');
  assert.equal(set.status, 0, '--set failed: ' + (set.stdout + set.stderr).trim());
  for (const key of Object.keys(FILES)) {
    assert.deepEqual(values(dir, key), { helperId: '0123456789abcdef', build: 'video-preview-2099-01-01-09-test' },
      key + ' did not take both new values');
  }
  const record = JSON.parse(fs.readFileSync(path.join(dir, RECORD), 'utf8'));
  assert.deepEqual({ build: record.build, helperId: record.helperId },
    { build: 'video-preview-2099-01-01-09-test', helperId: '0123456789abcdef' },
    '--set moves the single record too, or the next run puts the old values back');
  assert.equal(run(dir, '--check').status, 0, 'the tree it just wrote is in sync');
  // The parent's BUILD lives outside the generated helper block; a tool that only rewrote inside
  // BEGIN/END GENERATED would leave it behind -- exactly the round-11 bug.
  const parent = read(dir, 'parent');
  const begin = parent.indexOf('// BEGIN GENERATED EXPERIMENTAL HELPERS');
  const end = parent.indexOf('// END GENERATED EXPERIMENTAL HELPERS');
  assert.ok(begin > 0 && end > begin, 'the generated block markers are still there');
  assert.ok(parent.indexOf('const BUILD = "video-preview-2099-01-01-09-test";') > end,
    'BUILD outside the generated block was rewritten too');
  fs.rmSync(dir, { recursive: true, force: true });
  ok('--set writes build and helper id into every place, including BUILD outside the generated block');
}

// ---- 4. it refuses to guess: malformed input is an error, not a silent edit -----------
{
  const dir = copy(root);
  // Two `const BUILD` declarations would make "the" value ambiguous.
  fs.writeFileSync(path.join(dir, FILES.parent),
    read(dir, 'parent').replace('const BUILD = "', 'const BUILD = "x";\n        const BUILD = "'));
  const check = run(dir, '--check');
  assert.notEqual(check.status, 0, 'an ambiguous file must fail the check, not pick one');
  assert.match(check.stdout + check.stderr, /exactly once|ambiguous/i,
    'and it says why (got: ' + (check.stdout + check.stderr).trim().split('\n')[0] + ')');
  fs.rmSync(dir, { recursive: true, force: true });

  const bad = run(copy(root), '--set', 'not a build');
  assert.notEqual(bad.status, 0, 'a build string must match the build format');
  const bad2 = run(copy(root), '--helper', 'xyz');
  assert.notEqual(bad2.status, 0, 'a helper id is 16 hex characters');
  ok('ambiguous or malformed input fails loudly instead of rewriting the wrong constant');
}

console.log(`\nvideo-build-sync (${passed} passed)`);
