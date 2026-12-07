'use strict';
// VQ-12.10, fake-only: opted-in background track notifications, no timers or extra content.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { functionBlock } = require('./helpers/source-blocks.cjs');
const src = fs.readFileSync('additional/video/ZentralVideoPreview.uc.js', 'utf8');
const lift = name => functionBlock(src, name).text;
let enabled = false, hidden = true, minimized = false, calls = [];
const scope = { Services:{prefs:{getBoolPref: () => enabled},alerts:{showAlertNotification: (...args) => calls.push(args)}},
  document:{get hidden(){return hidden}}, window:{STATE_MINIMIZED:2,get windowState(){return minimized ? 2 : 0}} };
const notice = vm.runInNewContext(`(${lift('queueTrackChangeNotice')})`, scope);
const first={title:'private title'}, next={title:'next title',url:'https://private.invalid/path'};
assert.equal(notice(first,next), false, 'default off');
enabled=true; hidden=false; assert.equal(notice(first,next), false, 'visible window stays quiet');
hidden=true; assert.equal(notice(first,first), false, 'repeat is not a track change');
assert.equal(notice(first,next), true); assert.equal(calls.length, 1);
assert.equal(calls[0][0], null, 'no picture'); assert.equal(calls[0][1], 'next title'); assert.equal(calls[0][2], '', 'title only');
assert.equal(calls[0][6], 'zentral-video-queue-track-change', 'stable name replaces earlier notice');
assert.ok(!JSON.stringify(calls).includes('private.invalid'));
hidden=false; minimized=true; assert.equal(notice(first,next), true, 'minimized is included');
assert.equal(calls[1][6], calls[0][6]);
scope.Services.alerts.showAlertNotification = () => { throw Error('platform failure'); };
assert.equal(notice(first,next), false, 'platform failure never breaks advancement');
const play = lift('playWatch');
assert.match(play, /const priorEntry = watchCard \? watchItems\[watchIndex\] : null/, 'opening a fresh queue is not a change');
assert.match(play, /if \(ok\).*queueTrackChangeNotice\(priorEntry, entry\)/, 'only a successful new item notifies');
assert.match(lift('queueAdvanceSchedule'), /playWatch\(index, false\)/, 'poster advance still goes through playWatch');
assert.match(lift('queueAdvanceTo'), /playWatch\(index\)/, 'automatic play still goes through playWatch');
const changes = [];
const fakePlay = vm.runInNewContext(`(() => {
  let watchItems = [{title:'one'}, {title:'two'}, {title:'three'}], watchIndex = 0;
  let watchCard = {_controls:{}}, box = {parentNode:{}}, watchState, watchEnded, watchFailedSkipFor, watchFailedSkipAt;
  let queueAdvancePending = false; const disposed = false;
  const enabled = () => true, queueAdvanceCancel = () => {}, mount = () => {}, unloadWatch = () => {};
  const queueDropUnmuteGesture = () => {}, queueMarkStarted = () => {}, watchControls = () => {};
  const openWatch = entry => entry.title !== 'three';
  const queueTrackChangeNotice = (a,b) => changes.push([a.title,b.title]);
  ${lift('playWatch')}
  return playWatch;
})()`, {changes});
assert.equal(fakePlay(1, false), true); assert.equal(JSON.stringify(changes), '[ ["one","two"] ]'.replaceAll(' ',''), 'poster change reaches notice');
assert.equal(fakePlay(2), false); assert.equal(changes.length, 1, 'failed player does not notify');
console.log('VQ-12.10 fake-only hidden notice passed');
