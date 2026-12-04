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
