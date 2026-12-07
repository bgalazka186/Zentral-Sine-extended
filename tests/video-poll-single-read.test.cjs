'use strict';
/* AUD-09: one clock read per poll tick; attachTransport must not read once itself and then again through schedulePoll. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const file = fs.readFileSync(path.join(__dirname, '..', 'additional/video/ZentralVideoPreview.uc.js'), 'utf8');
function fn(name) {
  const a = file.indexOf('        function ' + name + '('); assert.ok(a > 0, name);
  let d = 0;
  for (let i = file.indexOf('{', a); i < file.length; i++) { if (file[i] === '{') d++; else if (file[i] === '}' && --d === 0) return file.slice(a, i + 1); }
}
let reads = 0; const timers = [];
const scope = {
  watchBrowser: {}, watchLease: { browser: {} }, watchState: { paused: false }, watchPoll: null, watchAutoplay: null,
  document: { hidden: false }, refreshQueueClock: () => { reads++; }, detachTransport: () => {},
  watchOpenedAt: 0, Date, clearTimeout() {}, setTimeout: (f, ms) => { timers.push(ms); return timers.length; },
};
const api = vm.runInNewContext(['pollDelay', 'schedulePoll', 'attachTransport'].map(fn).join('\n') + '\n({ attachTransport })', scope);
api.attachTransport({ browser: {} });
assert.equal(reads, 1, 'AUD-09: opening a player must cost ONE clock read (a message round trip to the content process), got ' + reads);
console.log('ok - single read at open');
