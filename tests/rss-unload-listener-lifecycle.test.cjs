'use strict';
// FAKE-SUBSET: real RSS init/dispose in a fake window; no real Zen teardown or provider behavior.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { El, document } = require('./helpers/fake-dom.cjs')();
document.documentElement.toggleAttribute = function (key, enabled) { if (enabled) this.setAttribute(key, ''); else this.removeAttribute(key); };
const window = new El('window'), strip = new El('tabs'), observers = new Map();
const services = { prefs: {
  getBoolPref: (_key, fallback) => fallback,
  prefHasUserValue: () => false,
  addObserver(key, fn) { observers.set(key, fn); },
  removeObserver(key, fn) { if (observers.get(key) === fn) observers.delete(key); },
} };
let feature;
window.gBrowser = { tabContainer: strip };
window.ZentralRuntime = { services: {}, register(def) { feature = def; } };
const source = fs.readFileSync(process.env.RSS_SOURCE || path.resolve(__dirname, '../additional/rss/ZentralRssDisplay.uc.js'), 'utf8');
vm.runInNewContext(source, { window, document, globalThis: { Services: services }, console, URL,
  MutationObserver: class { observe() {} disconnect() {} }, setTimeout, clearTimeout });
assert.equal(feature.id, 'rss');
const unloads = () => window.listeners.filter(entry => entry.type === 'unload');
for (let i = 0; i < 3; i++) {
  const dispose = feature.init(), api = window.ZentralRuntime.services.rss;
  assert.equal(unloads().length, 1, 'RSS boot installs exactly one unload listener');
  const stale = unloads()[0].fn;
  dispose();
  assert.equal(unloads().length, 0, 'RSS disposal removes its unload listener');
  assert.equal(observers.size, 0, 'RSS disposal removes its preference observers');
  assert.equal(window.ZentralRuntime.services.rss, undefined, 'RSS disposal unpublishes its service');
  dispose(); stale();
  assert.equal(window.ZentralRuntime.services.rss, undefined, 'late unload after disposal is inert');
  assert.ok(api);
}
const dispose = feature.init();
const replacement = window.ZentralRuntime.services.rss;
assert.equal(unloads().length, 1, 'replacement has its own unload listener');
unloads()[0].fn();
assert.equal(window.ZentralRuntime.services.rss, undefined, 'live window unload destroys the active service');
assert.equal(unloads().length, 0, 'window unload removes its listener');
assert.equal(observers.size, 0, 'window unload removes preference observers');
dispose(); assert.ok(replacement);
console.log('fake RSS unload listener lifecycle passed');
