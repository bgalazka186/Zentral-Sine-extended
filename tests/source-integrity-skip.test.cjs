'use strict';
/* N01: tests/source-integrity.test.cjs reads `git ls-files`. Without a .git (a zip of the tree) it must SKIP with exit 0 and say so;
 * inside a repository it must still FAIL on what it was written to catch (a merge-conflict marker). The second half is the proof
 * that the skip did not turn the check off. */
const assert = require('node:assert/strict');
const { spawnSync, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const script = path.join(__dirname, 'source-integrity.test.cjs');
const run = (root) => spawnSync(process.execPath, [script], { env: { ...process.env, ZENTRAL_SOURCE_ROOT: root }, encoding: 'utf8' });

const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'zentral-nogit-'));
fs.writeFileSync(path.join(bare, 'a.js'), 'const a = 1;\n');
let r = run(bare);
assert.equal(r.status, 0, 'no .git: exit 0'); assert.match(r.stdout, /^SKIP: no \.git/m, 'and it says why');

let gitOk = true;
try { execFileSync('git', ['--version'], { stdio: 'ignore' }); } catch (_) { gitOk = false; }
if (gitOk) {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'zentral-git-'));
  const git = (...a) => execFileSync('git', ['-C', repo, ...a], { stdio: 'ignore' });
  git('init', '-q'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't');
  fs.writeFileSync(path.join(repo, 'broken.js'), '<<<<<<< HEAD\nconst a = 1;\n=======\nconst a = 2;\n>>>>>>> branch\n');
  git('add', 'broken.js');
  r = run(repo);
  assert.notEqual(r.status, 0, 'inside a repository a conflict marker still fails the check');
  assert.ok(!/^SKIP/m.test(r.stdout), 'and it is not skipped there');
  fs.rmSync(repo, { recursive: true, force: true });
}
fs.rmSync(bare, { recursive: true, force: true });
console.log('source-integrity-skip (' + (gitOk ? '2' : '1') + ' groups passed)');
