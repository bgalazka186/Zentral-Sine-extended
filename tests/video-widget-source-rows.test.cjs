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

// Controls never move: the owner rejected the text grid that used to pull eight buttons
// out of the bar, and the skip buttons stay next to play/pause in every state.
const el = tag => document.createElement(tag);
const back = el('button'), forward = el('button');
const picture = el('div'), controlBar = el('div'), playButton = el('button');
controlBar.append(playButton);
// The small shared fake DOM does not implement Element.after.
playButton.after = (...kids) => controlBar.append(...kids);
Object.assign(deps, {box: {_skipBackButton: back, _skipForwardButton: forward, _hideButton: el('button')},
  current: {data: {kind: 'video'}}, picture, controlBar, playButton});
ui.arrangeControls();
assert.deepEqual(deps.picture.children, [], 'nothing is stacked over the picture');
assert.deepEqual(controlBar.children, [playButton, back, forward], 'skip buttons stay in the bar');
const before = [...controlBar.children];
ui.arrangeControls();
assert.deepEqual(controlBar.children, before, 'a steady refresh moves nothing');
deps.videoHidden = true; ui.arrangeControls();
assert.deepEqual(deps.picture.children, [], 'hiding the video never reparents the skips');
deps.videoHidden = false; deps.current.data.kind = 'audio'; ui.arrangeControls();
assert.deepEqual(deps.picture.children, [], 'audio sources keep the same bar');
console.log('PASS: icon row is stable; no control is ever moved over the picture');
