#!/usr/bin/env node
'use strict';
// Opt-in neighboring tests; this does not replace full-suite discovery or make fake DOM into Gecko evidence.
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const root = path.resolve(__dirname, '..');
const groups = Object.freeze({
  'video-chat-layout': Object.freeze([
    'video-chat-controller.test.cjs',
    'video-chat-identity-evidence.test.cjs',
    'video-queue-chat-open.test.cjs',
    'video-chat-layout.test.cjs',
    'video-chat-sidebar-body.test.cjs',
    'video-big-no-dead-space.test.cjs',
    'video-big-stale-state.test.cjs',
    'video-big-drag-writes.test.cjs',
    'video-queue-fullscreen.test.cjs',
    'video-chat-layout-probe.test.cjs',
    'video-embed-zoom-settings.test.cjs',
    'video-chat-zoom-probe.test.cjs',
    'video-chat-text-zoom.test.cjs',
    'video-chat-detached-probe.test.cjs',
    'video-zoom-persistence-probe.test.cjs',
  ]),
});
function runGroup(name, {spawn = spawnSync, log = console.log} = {}) {
  if (!Object.prototype.hasOwnProperty.call(groups, name)) throw new Error(`Unknown test group: ${name}`);
  let failures = 0;
  for (const file of groups[name]) {
    let result;
    try {
      result = spawn(process.execPath, [path.join(root, 'tests', file)], {
        cwd: root, shell: false, encoding: 'utf8', timeout: 300000, maxBuffer: 16 * 1024 * 1024,
      });
    } catch (error) {
      result = {status: null, error};
    }
    const ok = result && result.status === 0 && !result.error && !result.signal;
    if (!ok) failures++;
    log(`${ok ? 'PASS' : 'FAIL'} ${file}`);
    if (!ok) {
      if (result?.stdout) log(result.stdout.trimEnd());
      if (result?.stderr) log(result.stderr.trimEnd());
      if (result?.error) log(String(result.error));
      if (result?.signal) log(`terminated by ${result.signal}`);
    }
  }
  log(`${groups[name].length - failures}/${groups[name].length} tests passed in ${name}`);
  return failures ? 1 : 0;
}
if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--list') console.log(Object.keys(groups).join('\n'));
  else if (args.length !== 1 || !Object.prototype.hasOwnProperty.call(groups, args[0])) {
    console.error('Usage: node tools/run-test-group.cjs --list | <group>');
    process.exitCode = 2;
  } else process.exitCode = runGroup(args[0]);
}
module.exports = {groups, runGroup};
