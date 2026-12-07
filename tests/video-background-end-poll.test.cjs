'use strict';
// VQ-3.8: actual delay decision with fake document and media state.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { functionBlock } = require('./helpers/source-blocks.cjs');
const root = process.env.VQ38_ROOT || path.resolve(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'additional/video/ZentralVideoPreview.uc.js'), 'utf8');
const ctx = { watchBrowser: {}, watchLease: {}, document: { hidden: true }, watchState: { time: 93, duration: 100, paused: false } };
const pollDelay = vm.runInNewContext(functionBlock(src, 'pollDelay').text + '\npollDelay', ctx);
assert.equal(pollDelay(), 1000, 'VQ-3.8: hidden playback within eight seconds polls every second');
ctx.watchState.time = 92; assert.equal(pollDelay(), 5000, 'exactly eight seconds is not within eight');
ctx.watchState.time = 20; assert.equal(pollDelay(), 5000, 'hidden ordinary playback keeps the slow cadence');
ctx.watchState.time = 99; ctx.watchState.live = true; assert.equal(pollDelay(), 5000, 'live flag suppresses stale finite duration');
ctx.watchState.live = false;
ctx.watchState.duration = Infinity; assert.equal(pollDelay(), 5000, 'live duration does not invent an ending');
ctx.watchState.duration = 0; assert.equal(pollDelay(), 5000, 'unknown duration does not invent an ending');
ctx.document.hidden = false; ctx.watchState.paused = true; assert.equal(pollDelay(), 2500, 'visible paused cadence is unchanged');
ctx.watchState.paused = false; assert.equal(pollDelay(), 1000, 'visible playing cadence is unchanged');
ctx.watchLease = null; assert.equal(pollDelay(), 0, 'closed player schedules nothing');
console.log('VQ-3.8: near-end background polling and neighboring cadence passed (fake only)');
