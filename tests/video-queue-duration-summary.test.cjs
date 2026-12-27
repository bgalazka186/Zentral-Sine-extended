'use strict';
// VQ-11.12: queue duration accounting. Lift shipped pure functions; this is fake-only, not a Gecko measurement.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { functionBlock } = require('./helpers/source-blocks.cjs');
const src = fs.readFileSync('additional/video/ZentralVideoPreview.uc.js', 'utf8');
const lift = name => functionBlock(src, name).text;
const { learn, totals, label } = vm.runInNewContext(`(() => {
  const t = value => value;
  ${lift('queueLearnDuration')}
  ${lift('queueDurationTotals')}
  ${lift('queueDurationLabel')}
  return {learn: queueLearnDuration, totals: queueDurationTotals, label: queueDurationLabel};
})()`);
const a = {}, b = {}, c = {};
assert.equal(learn(a, {duration:120, live:false, adShowing:false}, false), true);
assert.equal(learn(b, {duration:60, live:false, adShowing:true}, false), false, 'ad duration must never be learned');
assert.equal(learn(b, {duration:60, live:true}, false), false, 'live duration must stay unknown');
assert.equal(learn(b, {duration:60}, true), false, 'diverged player must stay unknown');
assert.equal(learn(b, {duration:60}, false), true);
assert.equal(learn(c, {duration:Infinity}, false), false);
let sum = totals([a,b,c], 0, 30);
assert.equal(sum.total, 180); assert.equal(sum.remaining, 150); assert.equal(sum.unknown, 1);
assert.match(label(sum), /partial/i); assert.match(label(sum), /\?/);
assert.match(label(sum), /known total/, 'partial total is explicitly known-only');
assert.match(label(sum), /known left/, 'partial remaining is explicitly known-only');
const unknownOnly = label(totals([{}, {}], 0, 0));
assert.match(unknownOnly, /No durations known/, 'all-unknown queue is not a zero-length estimate');
assert.doesNotMatch(unknownOnly, /≈ 0 m/, 'all-unknown queue does not claim zero minutes');

sum = totals([a,b], 1, 15);
assert.equal(sum.total, 180); assert.equal(sum.remaining, 45); assert.equal(sum.unknown, 0);
assert.doesNotMatch(label(sum), /partial/i);
assert.doesNotMatch(label(sum), /known total|known left/, 'complete totals retain the normal labels');
assert.equal(totals([a], 0, 999).remaining, 0, 'remaining never goes negative');
assert.equal(totals([b, a], 0, 15).remaining, 165, 'reordered entries keep their own durations');
assert.equal(learn(c, {duration:0}, false), false, 'zero is not a known duration');
assert.equal(totals([a], 0, NaN).remaining, 120, 'invalid clock cannot subtract time');
const poll = lift('refreshQueueClock');
assert.match(poll, /queueLearnDuration\(watchItems\[watchIndex\], media, watchDiverged\(\)\)/, 'duration learns from the queue clock');
// N35 (owner request): the header is "list · videos · time left"; the full summary is its tooltip.
assert.match(lift('watchControls'), /const totals = queueDurationTotals\(watchItems, watchIndex, watchState\.time\);[\s\S]*queueHeaderText\(totals\)[\s\S]*'title', queueDurationLabel\(totals\)/, 'header and tooltip show the summary');
console.log('VQ-11.12 fake-only duration summary passed');
