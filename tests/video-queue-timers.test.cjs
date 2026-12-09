'use strict';
// VQ-8.2 / AUD-08: fake timers around actual queue transport and close functions.
// The sleep deadline is a separate one-shot, not a recurring playback timer.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = process.env.AUD08_ROOT || path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'additional/video/ZentralVideoPreview.uc.js'), 'utf8');
function fn(name) {
  const at = source.indexOf('        function ' + name + '(');
  assert.ok(at >= 0, name + ' exists');
  let depth = 0;
  for (let i = source.indexOf(') {', at) + 2; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(at, i + 1);
  }
  throw Error('unbounded function: ' + name);
}
let next = 0;
const timers = new Map();
const scope = {
  queueDurationRun: null,
  watchBrowser: {}, watchLease: { browser: {} }, watchState: { paused: false }, document: { hidden: false },
  watchPoll: null, watchMedia: null, watchPollBusy: false, watchPollCount: 0, watchOpenedAt: 0,
  watchAutoplay: null, watchAutoplayReads: 0, watchActivationFor: null, watchPosterWarned: false, watchEnded: false,
  queueSleepTimer: null, queueSleepMode: 'off', queueAdvanceTimer: null, queueAdvanceDeadline: 0, queueAdvanceTarget: null,
  queueRemoveOffer: null, queueShuffleUndoTimer: null, queueShuffleUndo: null,
  Services: { prefs: { getIntPref: () => 3 } }, disposed: false, queueAdvanceChain() {},
  refreshQueueClock() {}, watchControls() {}, queueSleepFire() {},
  sleepOffer: null, playQueue: null, watchCard: { hasAttribute: () => false, remove() {} }, watchPicture: null,
  watchNotice: null, watchItems: [{}, {}], watchIndex: 0, clearClosingOffer() {}, queueRememberClear() {},
  queueSettingsReset() {}, refreshMenu() {}, setQueueBig() {}, t: x => x, notifyQueue() {},
  setTimeout(callback, delay) { const id = ++next; timers.set(id, { callback, delay }); return id; },
  clearTimeout(id) { timers.delete(id); }, Date,
};
const script = 'let queuePlaylistOffer=null; function queuePlaylistCancel() {}\n' + ['queueDurationCancel', 'detachTransport', 'pollDelay', 'schedulePoll', 'attachTransport', 'queueSleepCancel', 'queueSleepArm', 'queueAdvanceDelaySeconds', 'queueAdvanceRemaining', 'queueAdvanceCancel', 'queueAutoplayNext', 'queueAdvanceSchedule', 'queueDropRemoveOffer', 'queueDropShuffleUndo', 'closeWatch']
  .map(fn).join('\n') + '\n({ attachTransport, detachTransport, queueSleepArm, queueAdvanceSchedule, closeWatch })';
const api = vm.runInNewContext(script, scope);
scope.unloadWatch = () => { api.detachTransport(); scope.watchBrowser = null; scope.watchLease = null; };
api.attachTransport(scope.watchLease);
assert.equal(timers.size, 1, 'playing queue owns exactly one recurring poll timeout');
const [id, tick] = [...timers][0]; timers.delete(id); tick.callback();
assert.equal(timers.size, 1, 'one poll rearms exactly one successor');
assert.equal(api.queueSleepArm(15), true);
assert.equal(timers.size, 2, 'sleep adds one one-shot without a second recurring poll');
assert.equal(api.queueAdvanceSchedule(1), true);
assert.equal(timers.size, 3, 'countdown adds exactly one separate one-shot');
api.closeWatch();
assert.equal(timers.size, 0, 'closing clears poll, sleep and countdown deadlines');
assert.equal(scope.queueSleepTimer, null);
assert.equal(scope.queueSleepMode, 'off');
console.log('VQ-8.2: queue poll and sleep close lifecycle passed (fake only)');
