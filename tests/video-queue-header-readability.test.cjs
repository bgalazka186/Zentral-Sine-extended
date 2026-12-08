'use strict';
// FAKE-SUBSET: CSS declarations and title semantics, not rendered Gecko contrast or hit testing.
const assert = require('node:assert/strict'), fs = require('node:fs');
const css = fs.readFileSync(process.env.VIDEO_CSS || 'additional/video/ZentralVideoPreview.css','utf8');
const js = fs.readFileSync('additional/video/ZentralVideoPreview.uc.js','utf8');
function rule(selector) { const start = css.indexOf(selector+' {'); assert.ok(start >= 0, selector+' exists'); const body=css.slice(start+selector.length+2); return body.slice(0,body.indexOf('}')); }
const head=rule('#zentral-video-watch-queue .zvp-card-head');
const big=rule('#zentral-video-watch-queue[data-enlarged]:not([data-enlarged-fullscreen]) .zvp-card-head');
const fullscreen=rule('#zentral-video-watch-queue[data-enlarged-fullscreen] .zvp-card-head');
assert.match(head,/font:\s*600 12px\//,'normal queue header uses readable font size');
assert.match(big,/padding-top:\s*24px/,'Big header reserves space below drag and scale furniture');
assert.match(fullscreen,/font-size:\s*12px/,'fullscreen header stays readable while smaller');
assert.match(fullscreen,/padding:\s*1px 6px/,'fullscreen head uses a compact inset');
assert.match(fullscreen,/background:\s*#111/,'fullscreen header has opaque background independent of video');
assert.match(rule('#zentral-video-watch-queue .zvp-queue-title'),/text-overflow:\s*ellipsis/,'long title remains bounded');
assert.match(rule('#zentral-video-watch-queue .zvp-card-head .zvp-card-meta'),/white-space:\s*nowrap/,'position remains unbroken');
assert.match(js,/setIfChanged\(ui\.titleEl, 'title', ui\.titleEl\.textContent\)/,'full truncated title remains available');
console.log('VQ-1.36 fake-only queue header contracts passed');
