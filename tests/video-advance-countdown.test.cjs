'use strict';
// VQ-3.6: fake-clock contract for the real countdown lifecycle.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { functionBlock } = require('./helpers/source-blocks.cjs');
const root = process.env.VQ36_ROOT || path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'additional/video/ZentralVideoPreview.uc.js'), 'utf8');
const names = ['queueAdvanceDelaySeconds', 'queueAdvanceCancel', 'queueAutoplayNext', 'queueAdvanceSchedule', 'queueAdvanceRemaining'];
for (const name of names) assert.ok(source.includes('function ' + name + '('), 'VQ-3.6: ' + name + ' exists');
let now = 1000, id = 0, seconds = 3; const timers = new Map(), opened = [];
const entries = [{ title: 'first' }, { title: 'next' }], sourceBrowser = {};
const ctx = { queueAdvanceTimer: null, queueAdvanceDeadline: 0, queueAdvanceTarget: null,
  watchItems: entries, watchIndex: 0, watchBrowser: sourceBrowser, watchCard: {}, disposed: false,
  Services: { prefs: { getIntPref: () => seconds } }, Date: { now: () => now },
  setTimeout(fn, delay) { const key = ++id; timers.set(key, { fn, delay }); return key; },
  clearTimeout(key) { timers.delete(key); }, queueAdvanceChain(index) { opened.push(index); }, watchControls() {} };
const api = vm.runInNewContext(names.map(name => functionBlock(source, name).text).join('\n') + '\n({queueAdvanceSchedule,queueAdvanceCancel,queueAdvanceRemaining})', ctx);
assert.equal(api.queueAdvanceSchedule(1), true);
assert.equal(timers.size, 1, 'one one-shot timer');
assert.equal([...timers.values()][0].delay, 3000, 'default three seconds');
assert.equal(api.queueAdvanceRemaining(), 3);
now += 1100; assert.equal(api.queueAdvanceRemaining(), 2, 'remaining seconds follow real time without another timer');
const [firstId, firstTimer] = [...timers][0]; timers.delete(firstId); now += 1900; firstTimer.fn();
assert.deepEqual(opened, [1], 'deadline advances once');
assert.equal(timers.size, 0);
api.queueAdvanceSchedule(1); const canceledCallback = [...timers.values()][0].fn;
api.queueAdvanceCancel(); assert.equal(timers.size, 0, 'cancel clears the one-shot');
api.queueAdvanceSchedule(1); canceledCallback();
assert.deepEqual(opened, [1], 'an already-queued canceled callback cannot fire a new countdown');
assert.equal(timers.size, 1, 'a stale callback does not cancel the successor');
api.queueAdvanceCancel();
api.queueAdvanceSchedule(1); entries.splice(1, 1); const [key, timer] = [...timers][0]; timers.delete(key); timer.fn();
assert.deepEqual(opened, [1], 'removed target cannot be started by a stale timeout');
entries.push({ title: 'other' }); seconds = 99;
api.queueAdvanceSchedule(1); assert.equal([...timers.values()][0].delay, 10000, 'preference clamps to ten seconds');
api.queueAdvanceCancel();
seconds = 0;
api.queueAdvanceSchedule(1); assert.deepEqual(opened, [1, 1], 'zero seconds advances immediately');
assert.equal(timers.size, 0);
seconds = 3; api.queueAdvanceSchedule(1);
ctx.watchBrowser = {}; const [replacedId, replaced] = [...timers][0]; timers.delete(replacedId); replaced.fn();
assert.deepEqual(opened, [1, 1], 'a replaced source cannot trigger a stale advance');
const close = functionBlock(source, 'closeWatch').text, play = functionBlock(source, 'playWatch').text;
assert.match(functionBlock(source, 'openWatch').text, /onRelease\(\)\s*\{\s*queueAdvanceCancel\(\)/, 'external lease release cancels countdown');
assert.match(close, /queueAdvanceCancel\(\)/, 'close cancels countdown');
assert.match(play, /queueAdvanceCancel\(\)/, 'manual/new playback cancels old countdown');
const refresh = functionBlock(source, 'refreshQueueClock').text;
assert.match(refresh, /queueAdvanceSchedule\(next\)/, 'end-of-item schedules the real countdown');
const card = functionBlock(source, 'buildWatchCard').text;
assert.match(card, /cancelAdvance\.addEventListener\('click', \(\) => queueAdvanceCancel\(\)\)/, 'cancel icon invokes the actual countdown cancel');
assert.match(functionBlock(source, 'watchControls').text, /queueAdvanceRemaining\(\)/, 'the existing poll repaints remaining time');
const pref = JSON.parse(fs.readFileSync(path.join(root, 'additional/video/settings.json'), 'utf8'));
const text = JSON.stringify(pref);
assert.match(text, /queue_advance_delay/, 'countdown delay is exposed in the settings catalog');
console.log('VQ-3.6: countdown, cancellation and stale-target contract passed (fake only)');
