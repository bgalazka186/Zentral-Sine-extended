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

// Real controls move, rather than acquiring duplicate listeners/identities in each mode.
const el = tag => document.createElement(tag);
const grid = el('div'), tools = el('details'), extra = Array.from({length:8}, () => el('button'));
const back = el('button'), forward = el('button');
Object.assign(deps, {box: {_toolLayout:{grid, tools, extra}, _skipBackButton:back, _skipForwardButton:forward},
  current:{data:{kind:'video'}}, picture:el('div'), controlBar:el('div'), playButton:el('button')});
deps.controlBar.append(deps.playButton);
// The small shared fake DOM does not implement Element.after.
deps.playButton.after = (...kids) => deps.controlBar.append(...kids);
ui.arrangeControls(false);
assert.deepEqual(grid.children,extra); assert.deepEqual(deps.picture.children,[back,forward]);
const append = grid.append; grid.append = () => assert.fail('steady refresh moved a focused tool');
ui.arrangeControls(false); grid.append = append;
ui.arrangeControls(true); assert.equal(tools.hidden,true); assert.equal(grid.children.length,0);
assert.ok([...extra,back,forward].every(b=>b.parent===deps.controlBar));
deps.videoHidden=true; ui.arrangeControls(false); assert.equal(tools.hidden,false); assert.deepEqual(grid.children,extra);
assert.ok([back,forward].every(b=>b.parent===deps.controlBar));
deps.videoHidden=false; ui.arrangeControls(false); assert.deepEqual(deps.picture.children,[back,forward]);
deps.current.data.kind='audio'; ui.arrangeControls(false); assert.equal(deps.picture.children.length,0);
console.log('PASS: seek and secondary controls survive enlarge, restore, hide and audio-only transitions');
