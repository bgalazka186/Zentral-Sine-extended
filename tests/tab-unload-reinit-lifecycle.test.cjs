'use strict';
// FAKE-SUBSET: exercise a real tab-unload feature across dispose/reinitialization and a late unload callback.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(process.env.TAB_UNLOAD_SOURCE || path.resolve(__dirname, '../additional/tabs/unloading/ZentralTabUnload.uc.js'), 'utf8');
const listeners = new Map(), capture = value => typeof value === 'boolean' ? value : !!value?.capture;
let def;
const win = {
  gBrowser: { tabs: [] }, ZentralRuntime: { register(d) { def = d; } },
  setTimeout() { throw new Error('unexpected timer'); }, clearTimeout() {},
  addEventListener(type, fn, options) { const set = listeners.get(type) || []; set.push({ fn, capture: capture(options) }); listeners.set(type, set); },
  removeEventListener(type, fn, options) {
    const set = listeners.get(type) || [], i = set.findIndex(entry => entry.fn === fn && entry.capture === capture(options));
    if (i >= 0) set.splice(i, 1);
  },
};
vm.runInNewContext(source, { window: win, globalThis: { Services: { prefs: {}, obs: {} } }, console });
assert.equal(def.id, 'tab-unload');
const first = def.init();
const oldUnload = listeners.get('unload')[0].fn;
first();
assert.equal(listeners.get('unload').length, 0, 'disposed feature removes its unload listener');
const second = def.init();
assert.notEqual(second, first, 'fresh init creates its own disposer');
oldUnload();
assert.equal(win.ZentralTabUnload?.destroy, second, 'late old disposer cannot unpublish the replacement');
assert.equal(listeners.get('auxclick').length, 1, 'late old disposer cannot remove replacement gesture listener');
second();
assert.equal(listeners.get('unload').length, 0, 'replacement removes its unload listener on disposal');
assert.equal(listeners.get('auxclick').length, 0, 'replacement gesture listeners are removed');
const third = def.init();
const foreign = { destroy() {} };
win.ZentralTabUnload = foreign;
third();
assert.equal(win.ZentralTabUnload, foreign, 'disposer leaves a newer published owner untouched');
assert.equal(listeners.get('auxclick').length, 0, 'its own gesture listeners still come off if publication changed');
console.log('fake tab-unload reinitialization ownership passed');
