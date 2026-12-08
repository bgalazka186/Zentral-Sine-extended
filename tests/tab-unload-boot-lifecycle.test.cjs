'use strict';
// FAKE-SUBSET: registration, actual tab-unload initialization and listener cleanup; not a Zen gesture test.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const file = process.env.TAB_UNLOAD_SOURCE || path.resolve(__dirname, '../additional/tabs/unloading/ZentralTabUnload.uc.js');
const source = fs.readFileSync(file, 'utf8');
const registrations = [], listeners = new Map();
const win = {
  gBrowser: { tabs: [] },
  ZentralRuntime: { register(def) { registrations.push(def); } },
  setTimeout() { throw new Error('boot must not schedule a timer'); },
  clearTimeout() {},
  addEventListener(type, fn, options) {
    const list = listeners.get(type) || [];
    list.push({ fn, options }); listeners.set(type, list);
  },
  removeEventListener(type, fn, options) {
    const list = listeners.get(type) || [];
    const index = list.findIndex(item => item.fn === fn && item.options === options);
    if (index >= 0) list.splice(index, 1);
  },
};
const services = { prefs: { getBoolPref: (_key, fallback) => fallback }, obs: {} };
vm.runInNewContext(source, { window: win, globalThis: { Services: services }, console });
assert.equal(registrations.length, 1, 'one feature registers');
assert.equal(registrations[0].id, 'tab-unload', 'the tab-unload feature registers');
assert.equal(listeners.size, 0, 'source registration does not start the feature');
const destroy = registrations[0].init();
assert.equal(typeof destroy, 'function', 'initialization returns a disposer');
assert.equal(win.ZentralTabUnload.destroy, destroy, 'public disposer belongs to this initialization');
for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'auxclick']) {
  assert.equal(listeners.get(type)?.length, 1, `boot installs one ${type} capture listener`);
  assert.equal(listeners.get(type)[0].options, true, `${type} listener is captured`);
}
assert.equal(listeners.get('unload')?.length, 1, 'window unload cleanup is registered');
assert.equal(registrations[0].init(), destroy, 'duplicate initialization returns the original disposer');
assert.equal(listeners.get('auxclick').length, 1, 'duplicate initialization does not add another gesture listener');
destroy();
for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'auxclick'])
  assert.equal(listeners.get(type).length, 0, `dispose removes ${type} capture listener`);
assert.equal(win.ZentralTabUnload, undefined, 'dispose unpublishes the feature');
console.log('fake tab-unload boot and gesture-listener teardown passed');
