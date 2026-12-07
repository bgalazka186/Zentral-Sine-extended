'use strict';
// VQ-11.4: fake-only tests of current-time link construction and clipboard action.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { functionBlock } = require('./helpers/source-blocks.cjs');
const src = fs.readFileSync('additional/video/ZentralVideoPreview.uc.js', 'utf8');
const lift = name => functionBlock(src, name).text;
const calls = [], notices = [];
const sandbox = { URL, Number, Math, Services: {prefs:{ getBoolPref: () => true }},
  canonicalMediaKey: url => ({ 'yt': 'yt:abcdefghijk', 'vod':'tw:v:12345', 'channel':'tw:c:example', 'clip':'tw:clip:slug', 'bad':null })[url],
  queueCopyToClipboard: text => { calls.push(text); return true; }, notifyQueue: text => notices.push(text), t: text => text,
  watchItems:[{url:'yt'}], watchIndex:0, watchState:{time:75.9, live:false, adShowing:false},
  watchBrowser:{}, watchMedia:{}, watchDiverged:()=>false };
const api = vm.runInNewContext(`(() => { ${lift('queueCurrentTimeURL')} ${lift('queueCopyCurrentTime')} return {url:queueCurrentTimeURL, copy:queueCopyCurrentTime}; })()`, sandbox);
assert.equal(api.url('yt', 75.9, true), 'https://youtu.be/abcdefghijk?t=75');
assert.equal(api.url('yt', 75.9, false), 'https://www.youtube.com/watch?v=abcdefghijk&t=75');
assert.equal(api.url('vod', 3723, true), 'https://www.twitch.tv/videos/12345?t=1h2m3s');
for (const item of ['channel','clip','bad']) assert.equal(api.url(item, 5, true), '', 'unsupported source is refused');
for (const time of [-1, NaN, Infinity, Number.MAX_VALUE]) assert.equal(api.url('yt', time, true), '', 'invalid clock is refused');
assert.equal(api.copy(), true); assert.deepEqual(calls, ['https://youtu.be/abcdefghijk?t=75']);
sandbox.Services.prefs.getBoolPref = () => false;
assert.equal(api.copy(), true); assert.equal(calls[1], 'https://www.youtube.com/watch?v=abcdefghijk&t=75', 'preference controls YouTube link form');
sandbox.watchState.adShowing = true; assert.equal(api.copy(), false, 'ad clock must never be copied');
sandbox.watchState.adShowing = false; sandbox.watchState.live = true; assert.equal(api.copy(), false, 'live clock is not a VOD timestamp');
sandbox.watchState.live = false; sandbox.watchDiverged = () => true; assert.equal(api.copy(), false, 'known divergence is refused');
sandbox.watchDiverged = () => false; sandbox.watchMedia = null; assert.equal(api.copy(), false, 'clock must have been read');
assert.equal(calls.length, 2, 'refused copies do not overwrite clipboard');
sandbox.watchMedia = {}; sandbox.queueCopyToClipboard = () => false; assert.equal(api.copy(), false, 'clipboard errors are not reported as success');
const actual = vm.runInNewContext(`(() => {
 const MEDIA_KEY_YOUTUBE_MODES = new Set(['videoseries','live_stream']);
 const MEDIA_KEY_TWITCH_RESERVED = new Set(['videos','directory']);
 ${lift('canonicalMediaKey')} ${lift('queueCurrentTimeURL')} return queueCurrentTimeURL;
})()`, {URL, Number, Math});
assert.equal(actual('https://youtu.be/abcdefghijk?si=tracking', 3, true), 'https://youtu.be/abcdefghijk?t=3');
assert.equal(actual('https://www.twitch.tv/videos/12345?private=secret', 0, true), 'https://www.twitch.tv/videos/12345?t=0h0m0s');
assert.equal(actual('https://youtu.be.evil.example/abcdefghijk', 1, true), '', 'lookalike host refused');
assert.match(lift('buildWatchCard'), /queueCopyCurrentTime\(\)/, 'button invokes the action');
assert.match(src, /zen\.workspace\.zentral\.video_preview\.queue_copy_short_link/);
console.log('VQ-11.4 fake-only current-time copy passed');
