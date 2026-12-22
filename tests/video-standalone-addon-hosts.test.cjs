'use strict';
/* N14: the built standalone video package brings its own Add-on Hosts bridge (the full pack's code, pasted in by the
 * builder). This runs that part of the BUILT bundle against a minimal fake tabbrowser without Zen's folder API.
 * FAKE-SUBSET: tabs, browsers and prefs only; SponsorBlock itself can only be checked in a real Zen. */
const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const bundle = fs.readFileSync('additional/video/ZentralVideoPreview.standalone.uc.js', 'utf8');
const start = bundle.indexOf('// N14: the Add-on Hosts bridge');
const end = bundle.indexOf('\n},\nfunction (window, runtime, lifecycle)', start);
assert.ok(start > 0 && end > start, 'the bundle carries the bridge');
const body = bundle.slice(start, end);

const { El, document } = require('./helpers/fake-dom.cjs')();
document.querySelector = (selector) => document.documentElement.querySelector(selector);
document.createXULElement = document.createElement;
function world(prefs = {}) {
  const listeners = new Set(), observers = new Map(), tabs = [];
  const tab = (url) => {
    const t = new El('tab'), stack = new El('stack'), browser = new El('browser');
    document.body.append(t, stack); stack.append(browser);
    browser.currentURI = { spec: url }; browser.loadURI = () => {};
    Object.assign(t, { linkedBrowser: browser, pinned: false });
    tabs.push(t);
    return t;
  };
  const gBrowser = {
    tabs, _selected: tab('https://example.com/'), get selectedTab() { return this._selected; }, set selectedTab(t) { this._selected = t; },
    addTab: (url) => tab(url),
    removeTab: (t) => { tabs.splice(tabs.indexOf(t), 1); t.linkedBrowser.parentNode.remove(); t.remove(); },
    pinTab: (t) => { t.pinned = true; }, unpinTab: (t) => { t.pinned = false; },
    getTabForBrowser: (b) => tabs.find((t) => t.linkedBrowser === b) || null,
    addTabsProgressListener() {}, removeTabsProgressListener() {},
    tabContainer: { _i: 0, _s: null, get selectedItem() { return this._s; }, set selectedItem(t) { this._s = t; }, get selectedIndex() { return this._i; }, set selectedIndex(i) { this._i = i; } },
  };
  const Services = {
    prefs: { getBoolPref: (n, f) => (n in prefs ? prefs[n] : f), addObserver: (n, o) => observers.set(n, o), removeObserver: (n) => observers.delete(n) },
    scriptSecurityManager: { getSystemPrincipal: () => ({}) },
  };
  const window = {
    document, gBrowser, Services, setTimeout: () => 1, clearTimeout() {},
    addEventListener: (type, fn) => listeners.add(type + fn.name), removeEventListener: (type, fn) => listeners.delete(type + fn.name),
  };
  window.window = window;
  const stop = vm.runInNewContext(`(function (window) {\n${body}\n})(window)`,
    { window, document, gBrowser, Services, console: { warn() {}, error(...a) { throw new Error(a.join(' ')); }, log() {} }, Symbol, Promise });
  return { window, gBrowser, stop, listeners, observers, prefs };
}

{ // 1. a real tab is lent, parked and closed again
  const w = world(), before = w.gBrowser.tabs.length;
  const api = w.window.ZentralAddonHosts;
  assert.ok(api, 'the bridge is published');
  const host = api.acquire('zentral-video-embed', 'Video player');
  assert.ok(host?.browser && host.tab, 'a browser with a tab, which is what add-ons need');
  assert.equal(w.gBrowser.tabs.length, before + 1);
  assert.equal(host.tab.getAttribute('bgalazka-addon-host'), 'true');
  assert.equal(typeof host.browser._zentralMoveTo, 'function', 'the player can move it into the card');
  assert.equal(api.acquire('zentral-video-embed', 'Video player').tab, host.tab, 'one tab, reused');
  const card = new El('div'); document.body.append(card); host.browser._zentralMoveTo(card);
  assert.equal(host.browser.parentNode, card);
  assert.equal(api.restore('zentral-video-embed'), true);
  assert.notEqual(host.browser.parentNode, card, 'back in its tab');
  api.release('zentral-video-embed');
  assert.equal(w.gBrowser.tabs.length, before, 'the tab is closed');
  w.stop();
}
{ // 2. unloading the mod leaves nothing behind
  const w = world(), before = w.gBrowser.tabs.length;
  w.window.ZentralAddonHosts.acquire('zentral-video-embed', 'Video player');
  w.stop();
  assert.equal(w.window.ZentralAddonHosts, undefined);
  assert.equal(w.gBrowser.tabs.length, before);
  assert.equal(w.observers.size, 0);
  assert.equal(w.listeners.size, 0, 'listeners left: ' + [...w.listeners].join(', '));
  assert.equal(document.getElementById('zentral-video-addon-hosts-style'), null);
}
{ // 3. the setting off means no tab, and the player falls back to its bare browser
  const w = world({ 'zen.workspace.bgalazka.addon_tab_id_bridge': false });
  assert.equal(w.window.ZentralAddonHosts.acquire('zentral-video-embed', 'Video player'), null);
  w.stop();
}
assert.match(body, /zen-folder\[bgalazka-addon-host-folder/, 'the folder-hiding CSS ships with it');
assert.doesNotMatch(body, /__SHARED/);
console.log('video-standalone-addon-hosts (3 groups passed)');
