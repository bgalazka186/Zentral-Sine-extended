'use strict';
/* AUD-09: one clock read per poll tick; attachTransport must not read once itself and then again through schedulePoll. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = process.env.AUD09_ROOT || path.join(__dirname, '..');
const file = fs.readFileSync(path.join(root, 'additional/video/ZentralVideoPreview.uc.js'), 'utf8');
function fn(name) {
  const a = file.indexOf('        function ' + name + '('); assert.ok(a > 0, name);
  let d = 0;
  for (let i = file.indexOf('{', a); i < file.length; i++) { if (file[i] === '{') d++; else if (file[i] === '}' && --d === 0) return file.slice(a, i + 1); }
}
let reads = 0, nextId = 0; const timers = new Map();
const scope = {
  queueLoopState: null, watchBrowser: {}, watchLease: { browser: {} }, watchState: { paused: false }, watchPoll: null, watchAutoplay: null,
  document: { hidden: false }, refreshQueueClock: () => { reads++; }, detachTransport: () => {},
  watchOpenedAt: 0, Date, clearTimeout: id => timers.delete(id), setTimeout: (f, ms) => { const id = ++nextId; timers.set(id, { f, ms }); return id; },
};
const api = vm.runInNewContext(['pollDelay', 'schedulePoll', 'attachTransport'].map(fn).join('\n') + '\n({ attachTransport })', scope);
api.attachTransport({ browser: {} });
assert.equal(reads, 1, 'AUD-09: opening a player must cost ONE clock read (a message round trip to the content process), got ' + reads);
console.log('ok - single read at open');
for (let n = 0; n < 3; n++) {
  assert.equal(timers.size, 1, 'one timeout before tick ' + n);
  const [id, timer] = [...timers][0];
  assert.equal(timer.ms, 400, 'undecided autoplay uses a bounded short re-arm');
  timers.delete(id); timer.f();
  assert.equal(reads, n + 2, 'one clock read per tick ' + n);
}
assert.equal(reads, 4, 'open and three ticks cost four reads total');
scope.watchAutoplay = { result: 'playing' };
const [id, timer] = [...timers][0]; timers.delete(id); timer.f();
assert.equal([...timers.values()][0].ms, 1000, 'decided autoplay returns to normal playing cadence');
scope.watchState.paused = true;
const [pausedId, pausedTick] = [...timers][0]; timers.delete(pausedId); pausedTick.f();
assert.equal([...timers.values()][0].ms, 2500, 'paused playback keeps its slower cadence');
scope.document.hidden = true;
const [hiddenId, hiddenTick] = [...timers][0]; timers.delete(hiddenId); hiddenTick.f();
assert.equal([...timers.values()][0].ms, 5000, 'hidden playback keeps its slower cadence');
scope.watchLease = null;
const [lastId, lastTimer] = [...timers][0]; timers.delete(lastId); lastTimer.f();
assert.equal(timers.size, 0, 'no lease means no new poll');
console.log('ok - one read per tick and autoplay cadence settles');
