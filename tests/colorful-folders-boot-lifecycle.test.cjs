'use strict';
// FAKE-SUBSET: real feature and runtime scope in a fake window; no claim about Zen painting or startup cost.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const makeDom = require('./helpers/fake-dom.cjs');
const { functionBlock } = require('./helpers/source-blocks.cjs');
const feature = fs.readFileSync(process.env.FOLDER_BOOT_SOURCE || 'additional/folders/ZentralColorfulFolders.uc.js', 'utf8');
const core = fs.readFileSync('loader/ZentralRuntime.js', 'utf8');
const {document, El} = makeDom();
const tabbar = new El('vbox'); tabbar.id = 'tabbrowser-tabs'; document.body.append(tabbar);
const timers = new Map(), observers = [], mutations = [], events = [], registrations = [];
let next = 0;
class MutationObserver {
  constructor(callback) { this.callback = callback; this.connected = false; mutations.push(this); }
  observe(target, options) { this.target = target; this.options = options; this.connected = true; }
  disconnect() { this.connected = false; }
}
const prefs = {
  getStringPref: (_k, d) => d, getBoolPref: (_k, d) => d, getIntPref: (_k, d) => d,
  setStringPref() {}, setIntPref() {}, setBoolPref() {},
  addObserver(prefix, observer) { observers.push({prefix, observer}); },
  removeObserver(prefix, observer) { const i = observers.findIndex(x => x.prefix === prefix && x.observer === observer); if (i >= 0) observers.splice(i, 1); },
};
const win = {
  document, ZentralRuntime: {register(def) { registrations.push(def); }},
  ZentralModuleLoader: {readText() { return fs.readFileSync('additional/folders/ZentralColorfulFolders.css', 'utf8'); }},
  setTimeout(fn, delay) { const id = ++next; timers.set(id, {fn, delay}); return id; },
  clearTimeout(id) { timers.delete(id); }, cancelAnimationFrame() {},
  addEventListener(type, fn, options) { events.push({type, fn, options}); },
  removeEventListener(type, fn, options) { const i = events.findIndex(x => x.type === type && x.fn === fn && x.options === options); if (i >= 0) events.splice(i, 1); },
  dispatchEvent() {},
};
const Services = {prefs};
const createScope = vm.runInNewContext('let stopped = false;\n' + functionBlock(core, 'createFeatureScope').text + '\ncreateFeatureScope', {window:win, Services, console});
vm.runInNewContext(feature, {window:win, document, globalThis:{Services}, ChromeUtils:{}, MutationObserver, Event:class {constructor(type){this.type=type;}}, TextEncoder, Uint8Array, Uint32Array, DataView, console});
assert.equal(registrations.length, 1); assert.equal(registrations[0].id, 'colorful-folders');
assert.equal(events.length, 0, 'registration installs no window listeners');
assert.equal(timers.size, 0, 'registration schedules no work');
assert.equal(observers.length, 0, 'registration adds no preference observers');
const first = createScope('colorful-folders');
registrations[0].init({lifecycle:first});
assert.equal(mutations.length, 1); assert.equal(mutations[0].connected, true);
assert.equal(mutations[0].target, tabbar, 'mutation observer is restricted to the tab tree');
assert.equal(observers.length, 8, 'boot registers expected preference observers');
assert.equal(timers.size, 5, 'boot schedules four bounded initial passes and one coalesced paint');
assert.ok(document.getElementById('zentral-colorful-folders-style'), 'owned stylesheet is installed');
const oldObserver = mutations[0], oldPref = observers[0].observer, staleTimer = [...timers.values()][0].fn;
first.destroy();
assert.equal(timers.size, 0, 'scope cleanup removes all startup timers');
assert.deepEqual({...first.counts()}, {cleanups:0, timers:0, frames:0}, 'scope retains no owned work after disposal');
assert.equal(observers.length, 0, 'scope cleanup removes preference observers');
assert.equal(events.length, 0, 'scope cleanup removes window listeners');
assert.equal(oldObserver.connected, false, 'scope cleanup disconnects tree observer');
assert.equal(document.getElementById('zentral-colorful-folders-style'), null, 'scope cleanup removes owned stylesheet');
assert.equal(win.__zentralFolderColorStyleBridge, undefined, 'scope cleanup unpublishes owned bridge');
const second = createScope('colorful-folders'); registrations[0].init({lifecycle:second});
const before = timers.size, currentBridge = win.__zentralFolderColorStyleBridge;
first.destroy(); oldObserver.callback([]); oldPref.observe(null, 'nsPref:changed', 'zen.workspace.zentral.folder_colors.enabled'); staleTimer();
assert.equal(timers.size, before, 'retired callbacks cannot arm work in a replacement');
assert.equal(win.__zentralFolderColorStyleBridge, currentBridge, 'retired cleanup cannot unpublish the replacement bridge');
assert.equal(mutations[1].connected, true, 'retired cleanup does not disconnect the replacement observer');
second.destroy(); assert.equal(timers.size, 0); assert.equal(observers.length, 0); assert.equal(events.length, 0);
console.log('colorful-folders fake boot and scoped lifecycle passed');
