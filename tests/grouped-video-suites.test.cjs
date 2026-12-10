'use strict';
// Test grouping is an additional guard: each original test remains independently discovered and isolated.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { groups, runGroup } = require(process.env.GROUP_RUNNER || '../tools/run-test-group.cjs');
const layout = groups['video-chat-layout'];
assert.ok(layout, 'video-chat-layout group is available');
for (const name of ['video-chat-layout.test.cjs', 'video-chat-sidebar-body.test.cjs', 'video-big-no-dead-space.test.cjs',
  'video-big-stale-state.test.cjs', 'video-big-drag-writes.test.cjs', 'video-queue-fullscreen.test.cjs',
  'video-chat-layout-probe.test.cjs', 'video-queue-chat-open.test.cjs', 'video-chat-controller.test.cjs',
  'video-embed-zoom-settings.test.cjs', 'video-chat-zoom-probe.test.cjs', 'video-chat-text-zoom.test.cjs', 'video-chat-detached-probe.test.cjs']) {
  assert.ok(layout.includes(name), `${name} is a neighboring behavior in the group`);
  assert.ok(fs.existsSync(path.join(__dirname, name)), `${name} still exists as an independently discoverable test`);
}
assert.equal(new Set(layout).size, layout.length, 'a group does not run a file twice');
for (const name of layout) {
  assert.match(name, /^[a-z0-9.-]+\.test\.cjs$/, 'a group contains only test basenames');
  assert.ok(fs.existsSync(path.join(__dirname, name)), `${name} exists`);
}
const realMessages = [];
assert.equal(runGroup('video-chat-layout', {log:line=>realMessages.push(line)}), 0, 'real grouped children pass in separate processes');
assert.equal(realMessages.filter(line=>line.startsWith('PASS ')).length, layout.length, 'every real child reports its result');
const visited = [], messages = [];
const fake = (_exec, args, options) => {
  visited.push({name:path.basename(args[0]), options});
  return {status:visited.length === 2 ? 1 : 0, stdout:'', stderr:''};
};
const code = runGroup('video-chat-layout', { spawn:fake, log:line=>messages.push(line) });
assert.equal(code, 1, 'one failing child makes the whole group fail');
assert.deepEqual(visited.map(x=>x.name), layout, 'all members run despite an earlier failure');
assert.ok(visited.every(x=>x.options.shell === false), 'child commands never use a shell');
assert.ok(messages.some(x=>x.includes(layout[1]) && x.includes('FAIL')), 'the failed member is named');
assert.throws(() => runGroup('missing', {spawn:fake}), /Unknown test group/, 'unknown groups are not silently skipped');
assert.equal(runGroup('video-chat-layout', {spawn:()=>({status:null,signal:'SIGTERM'}),log:()=>{}}), 1, 'a killed child is a failure');
console.log('grouped video test selection, isolation and failure propagation passed');
