"use strict";
/* A fake Boost window, shared by the suites that have to run the real `additional/boost/ZentralBoost.uc.js`.
 *
 * It is only as big as Boost needs: a typed, observable preference service (an absent preference is absent, a string
 * preference is a string), the real performance switch and tab policy from `loader/`, a window with a gBrowser, a tab
 * policy, a panel host and one `runtime` the feature registers with. Hardcore's feature is booted too, because Boost's
 * Game Mode takes a level for the length of a game.
 *
 * `boot()` returns handles to everything a test wants to inspect: the API, the preference store, the writes, the
 * preferences it created, the observers, and a `setPref` that behaves like about:config (the observers hear it).
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const REPO = path.resolve(__dirname, "..", "..");
const read = (rel) => fs.readFileSync(path.join(REPO, rel), "utf8");
const BOOST_SRC = read("additional/boost/ZentralBoost.uc.js");
const HARDCORE_SRC = read("extension/performance/ZentralHardcore.uc.js");
const SWITCH_SRC = read("loader/ZentralPerformanceSwitch.js");
const POLICY_SRC = read("loader/ZentralTabPolicy.js");
/* ------------------------------------------------------------------ a fake window, only as big as Boost needs */
function makeElement(tag) {
  const listeners = new Map();
  const attrs = new Map();
  const el = {
    tagName: String(tag).toUpperCase(), id: "", className: "", type: "", title: "", textContent: "",
    children: [], parentElement: null,
    setAttribute: (name, value) => attrs.set(name, String(value)),
    getAttribute: (name) => (attrs.has(name) ? attrs.get(name) : null),
    hasAttribute: (name) => attrs.has(name),
    removeAttribute: (name) => attrs.delete(name),
    appendChild(child) { child.parentElement = el; el.children.push(child); return child; },
    append(...nodes) { for (const node of nodes) el.appendChild(node); },
    remove() {
      const parent = el.parentElement;
      if (!parent) return;
      const index = parent.children.indexOf(el);
      if (index >= 0) parent.children.splice(index, 1);
      el.parentElement = null;
    },
    contains(node) {
      for (let current = node; current; current = current.parentElement) if (current === el) return true;
      return false;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    focus() {},
    dispatch(type, event = {}) { for (const fn of [...(listeners.get(type) || [])]) fn({ type, ...event }); },
  };
  return el;
}

function boot({ prefs: initial = {}, level = "off", hooks = {} } = {}) {
  // `prefs` is the initial store. A value's JS type is the preference's type, as with the real service.
  const prefs = new Map(Object.entries(initial));
  const PREF_BOOL = 128, PREF_INT = 64, PREF_STRING = 32, PREF_INVALID = 0;
  const prefObservers = [];
  const writes = [];
  const created = [];
  const notify = (key) => {
    for (const entry of [...prefObservers]) if (entry.key === key) entry.observer.observe(null, "nsPref:changed", key);
  };
  const Services = {
    prefs: {
      PREF_BOOL, PREF_INT, PREF_STRING, PREF_INVALID,
      getPrefType(key) {
        if (!prefs.has(key)) return PREF_INVALID;
        const value = prefs.get(key);
        if (typeof value === "boolean") return PREF_BOOL;
        if (typeof value === "number") return PREF_INT;
        return PREF_STRING;
      },
      getBoolPref(key, fallback) {
        if (!prefs.has(key)) {
          if (arguments.length > 1) return fallback;
          throw new TypeError("no such preference");
        }
        if (typeof prefs.get(key) !== "boolean") throw new TypeError("not a boolean preference");
        return prefs.get(key);
      },
      getIntPref(key, fallback) {
        if (!prefs.has(key)) {
          if (arguments.length > 1) return fallback;
          throw new TypeError("no such preference");
        }
        if (typeof prefs.get(key) !== "number") throw new TypeError("not an integer preference");
        return prefs.get(key);
      },
      getStringPref(key, fallback) {
        if (!prefs.has(key)) {
          if (arguments.length > 1) return fallback;
          throw new TypeError("no such preference");
        }
        if (typeof prefs.get(key) !== "string") throw new TypeError("not a string preference");
        return prefs.get(key);
      },
      setBoolPref(key, value) {
        if (!prefs.has(key)) created.push(key);
        prefs.set(key, Boolean(value));
        writes.push([key, Boolean(value)]);
        notify(key);
      },
      setIntPref(key, value) {
        if (!prefs.has(key)) created.push(key);
        prefs.set(key, Math.round(Number(value)));
        writes.push([key, Math.round(Number(value))]);
        notify(key);
      },
      setStringPref(key, value) {
        if (!prefs.has(key)) created.push(key);
        prefs.set(key, String(value));
        writes.push([key, String(value)]);
        notify(key);
      },
      prefHasUserValue: (key) => prefs.has(key),
      addObserver(key, observer) { prefObservers.push({ key, observer }); },
      removeObserver(key, observer) {
        const index = prefObservers.findIndex((o) => o.key === key && o.observer === observer);
        if (index >= 0) prefObservers.splice(index, 1);
      },
    },
    io: { newURI: (spec) => ({ spec }) },
    startup: { quit() {} },
    appinfo: { OS: "Linux" },
    obs: { addObserver() {}, removeObserver() {} },
  };

  const switchSandbox = { window: {}, console };
  vm.createContext(switchSandbox);
  vm.runInContext(SWITCH_SRC, switchSandbox, { filename: "ZentralPerformanceSwitch.js" });
  const performance = switchSandbox.window.ZentralPerformanceSwitch.create();

  const winListeners = new Map();
  const timers = new Map();
  let nextTimer = 1;
  const root = makeElement("html");
  const document = {
    documentElement: root,
    body: makeElement("body"),
    createElement: (tag) => makeElement(tag),
    addEventListener() {},
    removeEventListener() {},
    querySelector: () => null,
  };
  const win = {
    document,
    Services,
    performance,
    windowUtils: { USER_SHEET: 1, loadSheet() {}, removeSheet() {} },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    dispatchEvent(event) {
      for (const fn of [...(winListeners.get(event.type) || [])]) fn(event);
      return true;
    },
    setTimeout(fn) { const id = nextTimer++; timers.set(id, fn); return id; },
    clearTimeout(id) { timers.delete(id); },
    requestIdleCallback: () => 1,
    console: { warn() {}, log() {}, error() {} },
    navigator: { language: "en" },
  };
  win.window = win;
  win.globalThis = win;

  const definitions = new Map();
  const runtime = {
    rootURI: "chrome://zentral-test/",
    performance,
    hardcore: { pref: "zen.workspace.zentral.hardcore_level", startupLevel: 0 },
    register(definition) { definitions.set(definition.id, definition); },
    suspend() { return true; },
    resume() { return true; },
    registerDiagnosticReporter() { return () => {}; },
    snapshot: () => ({ features: [] }),
  };
  win.ZentralRuntime = runtime;

  const fakeBrowser = () => ({ isConnected: true, docShellIsActive: true, renderLayers: true, isRemoteBrowser: true });
  const fakeTab = (label, selected) => ({
    label, isConnected: true, closing: false, linkedPanel: "p1", linkedBrowser: fakeBrowser(),
    soundPlaying: false, selected, lastAccessed: 0, pinned: false,
    hasAttribute: () => false, getAttribute: () => null, matches: () => false,
  });
  const selectedTab = fakeTab("selected", true);
  win.gBrowser = { tabs: [selectedTab], selectedTab, selectedBrowser: selectedTab.linkedBrowser };
  win.Zentral = { Panels: { essentialPanels: new Map(), syncAppPanelBrowserActivity() {} } };
  win.Cc = { "@mozilla.org/memory-reporter-manager;1": { getService: () => ({ minimizeMemoryUsage: (cb) => cb?.run?.() }) } };
  win.Ci = { nsIMemoryReporterManager: Symbol("mgr") };
  win.SessionStore = { getTabState: () => JSON.stringify({ entries: [{ url: "https://example.com/" }], index: 1 }) };
  win.ZentralTabPolicy = (() => {
    const sandbox = { window: {}, console };
    vm.createContext(sandbox);
    vm.runInContext(POLICY_SRC, sandbox, { filename: "ZentralTabPolicy.js" });
    return sandbox.window.ZentralTabPolicy;
  })();

  const context = vm.createContext({
    ...win,
    ChromeUtils: { requestProcInfo: () => ({ memory: 900_000_000 }), forceGC() {}, forceCC() {} },
    Cc: win.Cc, Ci: win.Ci, console: win.console,
    Promise, Set, Map, WeakMap, WeakSet, Array, Object, Number, Math, String, Symbol, Error, TypeError, Date, JSON,
    globalThis: win,
  });

  function scope() {
    const cleanups = [];
    let active = true;
    return {
      get active() { return active; },
      own(fn) { if (active) cleanups.push(fn); else fn(); return () => {}; },
      listen(target, type, callback, options) {
        if (!active) return () => {};
        const guarded = (...args) => { if (active) callback.apply(target, args); };
        target.addEventListener(type, guarded, options);
        return this.own(() => target.removeEventListener(type, guarded, options));
      },
      preference(prefix, callback) {
        if (!active) return () => {};
        const observer = { observe(...args) { if (active) callback(...args); } };
        Services.prefs.addObserver(prefix, observer);
        return this.own(() => Services.prefs.removeObserver(prefix, observer));
      },
      setTimeout(callback) { return null && callback; },
      clearTimeout() {},
      destroy() {
        if (!active) return;
        active = false;
        for (const fn of cleanups.splice(0).reverse()) fn();
      },
    };
  }

  vm.runInContext(BOOST_SRC, context, { filename: "ZentralBoost.uc.js" });
  vm.runInContext(HARDCORE_SRC, context, { filename: "ZentralHardcore.uc.js" });
  assert.ok(definitions.has("boost"), "Boost registered its feature");

  const boostScope = scope();
  definitions.get("boost").init({ lifecycle: boostScope, runtime, shared: null, services: {} });
  const boost = win.ZentralBoost;
  assert.ok(boost, "Boost published its API");

  return {
    boost, prefs, writes, created, prefObservers, win, boostScope, Services,
    // A preference set from outside (about:config, the mod's own UI): the observers hear it.
    setPref(key, value) {
      prefs.set(key, value);
      for (const entry of [...prefObservers]) if (entry.key === key) entry.observer.observe(null, "nsPref:changed", key);
    },
    // The window going away: Boost's own teardown, which is what `window unload` runs in the browser (the API
    // destroy releases the feature's cleanups; the lifecycle scope only owns the widget's listeners).
    destroy() {
      try {
        boost.destroy?.();
      } finally {
        boostScope.destroy();
      }
    },
  };
}

module.exports = { boot, makeElement, read, BOOST_SRC, HARDCORE_SRC, SWITCH_SRC, POLICY_SRC, REPO };
