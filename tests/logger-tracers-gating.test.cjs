"use strict";
/* P3: the logger's observers and tracers exist only while the logger is on.
 *
 * `additional/diagnostics/ZentralLogger.uc.js` says "Run observers & tracers ONLY if enabled", but it attached them
 * unconditionally: a MutationObserver on the root without an attribute filter, one on the apps grid, one on the whole
 * tab strip (subtree, child lists and attributes), the tab context menu and tab drag tracers, and patches on the
 * split-view engine and the tab drag prototype. With `zen.workspace.zentral.debug` off (the default) every one of
 * those callbacks returned on its first line, so the browser paid for the records and the calls and got nothing.
 *
 * Now the preference decides: off -> nothing is attached; on -> everything is attached; off again -> everything is
 * detached and the patches are restored. The root observer also carries the four attribute names it reads.
 *
 * The real file is run in a `vm` through `ZentralRuntime.register().init()` against a fake window.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const file = process.env.LOGGER_FILE || path.join(__dirname, "..", "additional/diagnostics/ZentralLogger.uc.js");
const source = fs.readFileSync(file, "utf8");
const DEBUG_PREF = "zen.workspace.zentral.debug";
const ROOT_ATTRIBUTES = ["zen-right-side", "zen-sidebar-collapsed", "zen-single-toolbar", "zentral-label-opacity-below-85"];
const TRACER_EVENTS = ["contextmenu", "popupshowing", "popupshown", "popuphiding", "command", "dragstart", "dragend", "drop", "TabSelect"];

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log("ok -", name);
};

function makeElement(id) {
  const listeners = [];
  return {
    id,
    listeners,
    getAttribute: () => null,
    classList: { contains: () => false },
    addEventListener: (type, fn) => listeners.push({ type, fn }),
    removeEventListener: (type, fn) => {
      const index = listeners.findIndex((entry) => entry.type === type && entry.fn === fn);
      if (index >= 0) listeners.splice(index, 1);
    },
  };
}

function boot({ debug = false } = {}) {
  const store = new Map([[DEBUG_PREF, debug]]);
  const prefObservers = [];
  const hostUnloads = [];
  const mutationObservers = [];
  const windowListeners = [];
  const grid = makeElement("zen-apps-sidebar-grid");
  const tabStrip = makeElement("tabbrowser-tabs");
  const root = makeElement("html");
  const fakeConsole = { log() {}, warn() {}, error() {}, debug() {}, info() {} };
  const splitTabs = function splitTabs() {};
  const startTabDrag = function startTabDrag() {};
  const splitter = { splitTabs, activateSplitView() {}, deactivateCurrentSplitView() {} };
  function ZenDragAndDrop() {}
  ZenDragAndDrop.prototype.startTabDrag = startTabDrag;
  const win = {
    console: fakeConsole,
    innerWidth: 2560,
    innerHeight: 1440,
    gZenViewSplitter: splitter,
    ZenDragAndDrop,
    addEventListener(type, fn) {
      windowListeners.push({ type, fn });
    },
    removeEventListener(type, fn) {
      const index = windowListeners.findIndex((entry) => entry.type === type && entry.fn === fn);
      if (index >= 0) windowListeners.splice(index, 1);
    },
    setTimeout,
    clearTimeout,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  };
  win.window = win;
  const nativeWarnings = [];
  win._zentralNativeConsole = { log() {}, warn(...args) { nativeWarnings.push(args); }, error() {}, debug() {}, info() {} };
  const document = {
    readyState: "complete",
    documentElement: root,
    body: makeElement("body"),
    getElementById: (id) => ({ "zen-apps-sidebar-grid": grid, "tabbrowser-tabs": tabStrip })[id] || null,
    querySelector: () => null,
    addEventListener() {},
    removeEventListener() {},
  };
  win.document = document;
  const Services = {
    prefs: {
      getBoolPref: (name, fallback = false) => (store.has(name) ? Boolean(store.get(name)) : fallback),
      getIntPref: (name, fallback = 0) => (store.has(name) ? Number(store.get(name)) : fallback),
      getStringPref: (name, fallback = "") => (store.has(name) ? String(store.get(name)) : fallback),
      addObserver: (name, fn) => prefObservers.push({ name, fn }),
      removeObserver: (name, fn) => {
        const index = prefObservers.findIndex((entry) => entry.name === name && entry.fn === fn);
        if (index >= 0) prefObservers.splice(index, 1);
      },
      prefHasUserValue: (name) => store.has(name),
    },
    obs: { addObserver() {}, removeObserver() {} },
    prompt: { alert() {} },
  };
  class FakeMutationObserver {
    constructor(callback) {
      this.callback = callback;
      this.targets = [];
      this.disconnected = false;
      mutationObservers.push(this);
    }
    observe(node, options = {}) {
      this.targets.push({ node, options });
    }
    disconnect() {
      this.disconnected = true;
      this.targets = [];
    }
    takeRecords() {
      return [];
    }
  }
  let registered = null;
  win.ZentralRuntime = {
    register: (def) => (registered = def),
    registerHostUnload(fn) { hostUnloads.push(fn); },
  };
  const sandbox = {
    window: win,
    document,
    Services,
    console: fakeConsole,
    Components: { classes: {}, interfaces: {}, utils: { import: () => ({}) }, stack: { filename: "resource://zentral/additional/diagnostics/ZentralLogger.uc.js" } },
    ChromeUtils: { importESModule: () => ({ Services }) },
    Cc: {},
    Ci: {},
    CustomEvent: class {
      constructor(type) {
        this.type = type;
      }
    },
    MutationObserver: FakeMutationObserver,
    URL,
    Date,
    JSON,
    Math,
    Promise,
    RegExp,
    Number,
    Map,
    Set,
    WeakMap,
    WeakSet,
    Array,
    Object,
    String,
    Boolean,
    Error,
    TypeError,
    setTimeout,
    clearTimeout,
    getComputedStyle: () => ({}),
    alert() {},
    location: { href: "chrome://browser/content/browser.xhtml" },
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: "ZentralLogger.uc.js" });
  assert.ok(registered && typeof registered.init === "function", "the module registers an init");

  const world = {
    win,
    nativeWarnings,
    hostUnloads,
    store,
    prefObservers,
    mutationObservers,
    windowListeners,
    grid,
    tabStrip,
    root,
    splitter,
    ZenDragAndDrop,
    splitTabs,
    startTabDrag,
    init: () => registered.init(),
    setDebug(value) {
      store.set(DEBUG_PREF, value);
      for (const entry of [...prefObservers]) if (entry.name === DEBUG_PREF) entry.fn();
    },
    liveObservers: () => mutationObservers.filter((observer) => !observer.disconnected),
    windowTypes: () => windowListeners.map((entry) => entry.type),
    observerOn: (node) => mutationObservers.find((observer) => !observer.disconnected && observer.targets.some((entry) => entry.node === node)),
  };
  return world;
}

test("with the logger off nothing is observed, no tracer listens and nothing is patched", () => {
  const w = boot({ debug: false });
  w.init();
  assert.deepEqual(w.liveObservers(), [], "no MutationObserver is attached");
  assert.deepEqual(w.tabStrip.listeners, [], "nothing listens on the tab strip");
  for (const type of TRACER_EVENTS) assert.ok(!w.windowTypes().includes(type), `no ${type} tracer`);
  assert.equal(w.splitter.splitTabs, w.splitTabs, "the split-view engine is not patched");
  assert.equal(w.ZenDragAndDrop.prototype.startTabDrag, w.startTabDrag, "the tab drag prototype is not patched");
});

test("the logger's own always-on listeners stay", () => {
  const w = boot({ debug: false });
  w.init();
  for (const type of ["error", "unhandledrejection", "unload", "ZentralCaptureLog"]) assert.ok(w.windowTypes().includes(type), type);
  assert.equal(w.prefObservers.filter((entry) => entry.name === DEBUG_PREF).length, 1, "the preference is observed");
});

test("turning the logger on attaches the observers, the tracers and the patches", () => {
  const w = boot({ debug: false });
  w.init();
  w.setDebug(true);
  const rootObserver = w.observerOn(w.root);
  assert.ok(rootObserver, "the root is observed");
  assert.deepEqual([...rootObserver.targets[0].options.attributeFilter], ROOT_ATTRIBUTES, "only the four names it reads");
  assert.ok(!rootObserver.targets[0].options.subtree);
  assert.ok(w.observerOn(w.grid), "the apps grid is observed");
  const stripObserver = w.observerOn(w.tabStrip);
  assert.ok(stripObserver, "the tab strip is observed");
  assert.equal(stripObserver.targets[0].options.subtree, true);
  for (const type of TRACER_EVENTS) assert.ok(w.windowTypes().includes(type), `${type} tracer`);
  assert.deepEqual(w.tabStrip.listeners.map((entry) => entry.type), ["mousedown", "mouseup"]);
  assert.notEqual(w.splitter.splitTabs, w.splitTabs, "the split-view engine is traced");
  assert.notEqual(w.ZenDragAndDrop.prototype.startTabDrag, w.startTabDrag, "the tab drag is traced");
  assert.equal(w.liveObservers().length, 3);
});

test("starting with the logger on attaches the same things once", () => {
  const w = boot({ debug: true });
  w.init();
  assert.equal(w.liveObservers().length, 3);
  assert.equal(w.windowListeners.filter((entry) => entry.type === "contextmenu").length, 1);
  assert.equal(w.tabStrip.listeners.length, 2);
  w.setDebug(true);
  assert.equal(w.liveObservers().length, 3, "a repeated notification changes nothing");
  assert.equal(w.windowListeners.filter((entry) => entry.type === "contextmenu").length, 1);
});

test("turning the logger off again detaches everything and restores the patches", () => {
  const w = boot({ debug: true });
  w.init();
  w.setDebug(false);
  assert.deepEqual(w.liveObservers(), [], "every observer is disconnected");
  assert.deepEqual(w.tabStrip.listeners, [], "the tab strip listeners are gone");
  for (const type of TRACER_EVENTS) assert.ok(!w.windowTypes().includes(type), `no ${type} tracer`);
  assert.equal(w.splitter.splitTabs, w.splitTabs, "the split-view engine is restored");
  assert.equal(w.ZenDragAndDrop.prototype.startTabDrag, w.startTabDrag, "the tab drag prototype is restored");
  assert.ok(w.windowTypes().includes("error"), "the logger's own listeners stay");
  w.setDebug(true);
  assert.equal(w.liveObservers().length, 3, "and it can be turned on again");
  assert.notEqual(w.splitter.splitTabs, w.splitTabs);
});

test("unloading the logger detaches the tracers and stops watching the preference", () => {
  const w = boot({ debug: true });
  w.init();
  w.win._zentralLoggerCleanup();
  assert.deepEqual(w.liveObservers(), []);
  assert.equal(w.splitter.splitTabs, w.splitTabs);
  assert.equal(w.ZenDragAndDrop.prototype.startTabDrag, w.startTabDrag);
  assert.equal(w.prefObservers.filter((entry) => entry.name === DEBUG_PREF).length, 0, "the preference observer is removed");
  assert.deepEqual(w.windowListeners, [], "no listener is left on the window");
});

test("cleanup restores only console methods the logger still owns", () => {
  const w = boot({ debug: true });
  w.init();
  const oldWarn = w.win.console.warn;
  const logger = w.win.ZentralLogger;
  oldWarn("live console sample");
  assert.ok(logger.entries.some(line => line.includes("live console sample")), "active logger records console output");
  const replacement = (...args) => oldWarn(...args);
  w.win.console.warn = replacement; // another integration replaced one hook after logger start
  w.win._zentralLoggerCleanup();
  assert.equal(w.win.console.warn, replacement, "cleanup must not overwrite a later console owner");
  replacement("retired console sample");
  assert.equal(w.nativeWarnings.at(-1)[0], "retired console sample", "retired wrapper still forwards native output");
  assert.ok(!logger.entries.some(line => line.includes("retired console sample")), "a captured retired wrapper no longer collects");
  for (const method of ["log", "error", "debug", "info"])
    assert.equal(w.win.console[method], w.win._zentralNativeConsole[method], `${method} still restores its native method`);
  assert.equal(w.prefObservers.length, 0);
  assert.deepEqual(w.liveObservers(), []);
});

test("a stale host-unload callback cannot tear down a reinitialized logger", () => {
  const w = boot({ debug: true });
  w.init();
  const oldCleanup = w.win._zentralLoggerCleanup;
  const oldHostUnload = w.hostUnloads[0];
  const oldLogger = w.win.ZentralLogger;
  w.init();
  const current = w.win.ZentralLogger;
  const currentWarn = w.win.console.warn;
  assert.notEqual(current, oldLogger);
  assert.equal(w.hostUnloads.length, 2);
  assert.equal(w.liveObservers().length, 3);
  assert.equal(w.prefObservers.filter(entry => entry.name === DEBUG_PREF).length, 1);
  oldCleanup();
  oldHostUnload();
  assert.equal(w.win.ZentralLogger, current, "old loader callback leaves the replacement logger in place");
  assert.equal(w.win.console.warn, currentWarn, "old callbacks leave its console capture in place");
  assert.equal(w.liveObservers().length, 3, "replacement observers remain active");
  assert.equal(w.prefObservers.filter(entry => entry.name === DEBUG_PREF).length, 1);
  w.win.console.warn("replacement remains active");
  assert.ok(current.entries.some(line => line.includes("replacement remains active")));
  w.hostUnloads[1]();
  assert.equal(w.win.ZentralLogger, undefined);
  assert.equal(w.liveObservers().length, 0);
  assert.equal(w.prefObservers.length, 0);
  assert.equal(w.win.console.warn, w.win._zentralNativeConsole.warn);
});

test("the root observer logs the four layout attributes it is there for", () => {
  const w = boot({ debug: true });
  w.init();
  const rootObserver = w.observerOn(w.root);
  const logged = [];
  w.win.ZentralLogger.layout = (tag, message) => logged.push(`${tag}: ${message}`);
  rootObserver.callback([{ type: "attributes", target: w.root, attributeName: "zen-right-side" }], rootObserver);
  assert.deepEqual(logged, ['Root: Attribute "zen-right-side" -> "null"']);
});

console.log(`\n${passed} logger tracer gating tests passed`);
