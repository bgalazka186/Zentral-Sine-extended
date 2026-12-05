"use strict";
/* Start the real Video module in a sandbox and hand back its test seam.
 *
 * The seam (`window.__zentralVideoTestSeam`) is filled at the END of the module's setup, so a suite that only evaluates
 * the source sees an empty object. `init()` is what the module itself registers with the runtime, so calling it is the
 * closest a unit test gets to "the extension loaded". Copied from `ow-113-video-source-tab.test.cjs`, which has run
 * this harness against every module change since it was written. */
const vm = require("node:vm");
const assert = require("node:assert/strict");
const { readVideoSource } = require("./read-video-source.cjs");

function bootVideo() {
  const noop = () => {};
  const element = () => ({
    style: {}, dataset: {}, classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
    setAttribute: noop, removeAttribute: noop, getAttribute: () => null, addEventListener: noop,
    removeEventListener: noop, appendChild: noop, append: noop, remove: noop, querySelector: () => null,
    querySelectorAll: () => [], children: [], childNodes: [], setPointerCapture: noop, releasePointerCapture: noop,
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }),
  });
  const registrations = [];
  const store = new Map();
  const Services = {
    prefs: {
      getPrefType: (k) => (!store.has(k) ? 0 : typeof store.get(k) === "string" ? 32 : typeof store.get(k) === "number" ? 64 : 128),
      getBoolPref: (k, f = false) => (store.has(k) ? Boolean(store.get(k)) : f),
      getIntPref: (k, f = 0) => (store.has(k) ? Number(store.get(k)) : f),
      getStringPref: (k, f = "") => (store.has(k) ? String(store.get(k)) : f),
      addObserver: noop, removeObserver: noop, prefHasUserValue: (k) => store.has(k),
    },
    obs: { addObserver: noop, removeObserver: noop },
  };
  const win = {
    __zentralVideoTestSeam: {},
    ZentralRuntime: { register: (def) => registrations.push(def), services: {} },
    ZentralModuleLoader: {
      load: () => false,
      create: () => new Proxy({ unavailableReason: () => "" }, { get: (target, prop) => (prop in target ? target[prop] : () => undefined) }),
      has: () => false, readText: () => "", sourceFor: () => "", destroy: noop,
    },
    addEventListener: noop, removeEventListener: noop,
    setTimeout: noop, clearTimeout: noop, setInterval: noop, clearInterval: noop,
    requestAnimationFrame: noop, cancelAnimationFrame: noop,
  };
  win.window = win;
  const document = {
    documentElement: element(), createElement: () => element(), getElementById: () => null,
    querySelector: () => null, querySelectorAll: () => [],
    addEventListener: noop, removeEventListener: noop,
    readyState: "complete", visibilityState: "visible", hidden: false,
  };
  const gBrowser = {
    tabs: [], selectedTab: null,
    tabContainer: { addEventListener: noop, removeEventListener: noop, addTabsProgressListener: noop, removeTabsProgressListener: noop },
    addTabsProgressListener: noop, removeTabsProgressListener: noop,
    selectedBrowser: null, browsers: [], tabbrowser: null, pinnedTabCount: 0, visibleTabs: [],
  };
  const sandbox = {
    window: win, document, Services, gBrowser,
    ChromeUtils: { importESModule: () => ({ Services }) },
    Components: { classes: {}, interfaces: {}, utils: { import: () => ({}) } },
    console, URL, Date, JSON, Math, Promise, Map, Set, Number, String, Array, Object, RegExp,
    setTimeout: noop, clearTimeout: noop, setInterval: noop, clearInterval: noop,
    requestAnimationFrame: noop, cancelAnimationFrame: noop,
    customElements: { define: noop, get: () => null },
    MutationObserver: class { observe() {} disconnect() {} },
    CustomEvent: class { constructor(type) { this.type = type; } },
    Event: class { constructor(type) { this.type = type; } },
    getComputedStyle: () => ({}),
  };
  sandbox.globalThis = sandbox;
  try { vm.runInNewContext(readVideoSource(), sandbox); } catch (_) {}
  const def = registrations.find((r) => r.id === "video") || registrations[0];
  assert.ok(def?.init, "the video module registers a feature");
  try { def.init(); } catch (error) { assert.fail("video init threw: " + error); }
  return { win, seam: win.__zentralVideoTestSeam, sandbox };
}

module.exports = { bootVideo };
