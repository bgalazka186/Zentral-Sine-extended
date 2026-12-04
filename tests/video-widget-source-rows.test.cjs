'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { document } = require('./helpers/fake-dom.cjs')();
const list = document.createElement('div');
const deps = { sourceList: list, sources: [{ id: 'one', label: 'First' }],
  sourceKey: s => s.id, sourceLabel: s => s.label, sameSource: (a,b) => a?.id === b?.id };
let ui;
const loader = { load() {}, create() {}, define(_, make) { ui = make(deps); } };
vm.runInNewContext(fs.readFileSync(require.resolve('../additional/video/controllers/ZentralVideoSidebar.js'),'utf8'),
  { Services: {}, window: { ZentralModuleLoader: loader }, document });
ui.renderSidebarSources();
const first = list.firstChild;
deps.sources = [{ id: 'one', label: 'Now playing' }, { id: 'two', label: 'Second' }];
deps.current = deps.sources[0];
ui.renderSidebarSources();
assert.equal(list.firstChild, first);
assert.equal(first.textContent, 'Now playing');
assert.equal(first.getAttribute('aria-selected'), 'true');
const second = list.children[1]; deps.sources.reverse(); ui.renderSidebarSources();
assert.equal(list.firstChild, second);
deps.sources.pop(); ui.renderSidebarSources();
assert.equal(list.children.length, 1); assert.equal(list._sourceRows.size, 1);
console.log('PASS: source controls survive refresh and reorder; missing sources are released');

// Controls never move, except the two ±10 s buttons: the owner asked for them as the
// picture's own edge strips, and the bar keeps them for audio / hidden-video states.
const el = tag => document.createElement(tag);
const back = el('button'), forward = el('button');
const picture = el('div'), controlBar = el('div'), playButton = el('button');
controlBar.append(playButton);
playButton.after = (...kids) => controlBar.append(...kids);
Object.assign(deps, {box: {_skipBackButton: back, _skipForwardButton: forward, _hideButton: el('button')},
  current: {data: {kind: 'video'}}, picture, controlBar, playButton});
ui.arrangeControls();
assert.deepEqual(picture.children, [back, forward], 'a video gets its skip edges on the picture');
assert.deepEqual(controlBar.children, [playButton], 'and they leave the bar');
const before = [...picture.children];
ui.arrangeControls();
assert.deepEqual(picture.children, before, 'a steady refresh moves nothing');
deps.videoHidden = true; ui.arrangeControls();
assert.deepEqual(picture.children, [], 'hiding the video returns them to the bar');
assert.deepEqual(controlBar.children, [playButton, back, forward]);
deps.videoHidden = false; deps.current.data.kind = 'audio'; ui.arrangeControls();
assert.deepEqual(picture.children, [], 'audio sources never get edge strips');
assert.deepEqual(controlBar.children, [playButton, back, forward], 'the bar keeps them');
console.log('PASS: ±10 s live on the picture edge for video, in the bar otherwise');

// ---- no second pair of skip buttons ------------------------------------------------
// A video source already gets the queue's edge strips. The sidebar must not create a
// second pair that it then moves onto the same picture (the owner: "2 sets of them").
{
  const sidebar = fs.readFileSync(require.resolve('../additional/video/controllers/ZentralVideoSidebar.js'), 'utf8');
  assert.match(sidebar, /const wantsSkip = deps\.current\?\.data\.kind !== "video" \|\| !!deps\.videoHidden;/,
    'the skip pair is created only where the picture has none');
  assert.match(sidebar, /if \(skipButtons\.length\) \{/, 'no buttons, no insertion');
}
// Hovering the middle of the picture must not draw the arrows over the video.
{
  const css = fs.readFileSync(require.resolve('../additional/video/ZentralVideoPreview.css'), 'utf8');
  assert.ok(!/\.zentral-video-preview-picture:is\(:hover,:focus-within\)\s*\n?\s*>\s*\.zentral-video-preview-skip/.test(css),
    'the picture itself never reveals the skip strips');
  assert.ok(!css.includes("[data-enlarged] .zentral-video-preview-picture:is(:hover,:focus-within)"),
    'the enlarged preview never pins them open either');
}
console.log('PASS one pair of skip strips, revealed only by their own hover');
