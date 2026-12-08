"use strict";
/* G12 — Game Mode takes Hardcore level 2 for as long as it lasts, with no restart.
 *
 * The owner's live measurement was level 2 (main process roughly ten times less CPU), and the request is that Game
 * Mode give that same level automatically. The two contracts this file pins are the whole design:
 *   1. Boost asks for level 2 by NAME and never writes `hardcore_level` — so the person's own saved level is still
 *      theirs when the game ends, and a saved level 3 is never lowered by a game;
 *   2. the release really puts the window back: the effects sheet is removed, the pause hold is released and the four
 *      background modules are resumed, all in the same window, with no restart.
 *
 * This is not a source scan: the real `extension/performance/ZentralHardcore.uc.js` runs in a fake window (the same
 * shape `hardcore-mode.test.cjs` uses), the real `additional/boost/ZentralBoost.uc.js` runs in a fake browser (the
 * shape `ow-94-game-mode-run.test.cjs` uses), and Boost is given the mode the way the browser gives it: published
 * on the window. RED on the pre-G12 tree: there is no `setMinimum` on `window.ZentralHardcore`, and Boost's Game Mode
 * never reaches for the mode at all.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const REPO = path.resolve(__dirname, "..");
const HARDCORE_SRC = fs.readFileSync(path.join(REPO, "extension/performance/ZentralHardcore.uc.js"), "utf8");
const BOOST_SRC = fs.readFileSync(process.env.BOOST_SOURCE || path.join(REPO, "additional/boost/ZentralBoost.uc.js"), "utf8");
const SWITCH_SRC = fs.readFileSync(path.join(REPO, "loader/ZentralPerformanceSwitch.js"), "utf8");
const POLICY_SRC = fs.readFileSync(path.join(REPO, "loader/ZentralTabPolicy.js"), "utf8");
const PREF = "zen.workspace.zentral.hardcore_level";
const BACKGROUND = ["video", "rss", "widgets", "notes"];
const plain = (value) => JSON.parse(JSON.stringify(value));

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

/* ------------------------------------------------------------------ one element, enough for both fakes */
function makeElement(tag) {
  const listeners = new Map();
  const attrs = new Map();
  const el = {
    tagName: String(tag).toUpperCase(),
    id: "",
    className: "",
    type: "",
    title: "",
    textContent: "",
    children: [],
    parentElement: null,
    setAttribute(name, value) {
      attrs.set(name, String(value));
    },
    getAttribute(name) {
      return attrs.has(name) ? attrs.get(name) : null;
    },
    hasAttribute(name) {
      return attrs.has(name);
    },
    removeAttribute(name) {
      attrs.delete(name);
    },
    appendChild(child) {
      child.parentElement = el;
      el.children.push(child);
      return child;
    },
    append(...nodes) {
      for (const node of nodes) el.appendChild(node);
    },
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
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    focus() {},
    dispatch(type, event = {}) {
      for (const fn of [...(listeners.get(type) || [])]) fn({ type, ...event });
    },
  };
  return el;
}

/* ------------------------------------------------------------------ the world: prefs, switch, modules, Boost */
function boot({ level = "off", startupLevel = 0 } = {}) {
  const prefs = new Map([[PREF, level]]);
  const prefObservers = [];
  const writes = [];
  const sheets = [];
  const suspended = [];
  const resumed = [];
  const reporters = new Map();
  const moduleStates = new Map(BACKGROUND.map((id) => [id, "active"]));
  const docListeners = [];
  const root = makeElement("html");
  const body = makeElement("body");
  const document = {
    documentElement: root,
    body,
    createElement: (tag) => makeElement(tag),
    addEventListener(type, fn, options) {
      docListeners.push({ type, fn, options });
    },
    removeEventListener(type, fn, options) {
      const index = docListeners.findIndex((l) => l.type === type && l.fn === fn && l.options === options);
      if (index >= 0) docListeners.splice(index, 1);
    },
  };
  const notify = (key) => {
    for (const entry of [...prefObservers]) {
      if (entry.key === key) entry.observer.observe(null, "nsPref:changed", key);
    }
  };
  const Services = {
    prefs: {
      getIntPref(key, fallback) {
        const value = prefs.get(key);
        if (value === undefined) {
          if (arguments.length < 2) throw new TypeError("no such preference");
          return fallback;
        }
        if (typeof value !== "number") throw new TypeError("not an integer preference");
        return value;
      },
      getStringPref(key, fallback) {
        const value = prefs.get(key);
        if (value === undefined) return fallback;
        return String(value);
      },
      setStringPref(key, value) {
        writes.push([key, value]);
        prefs.set(key, value);
        notify(key);
      },
      addObserver(key, observer) {
        prefObservers.push({ key, observer });
      },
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

  // The real shared switch: a hold is a real hold, not a spy.
  const switchSandbox = { window: {}, console };
  vm.createContext(switchSandbox);
  vm.runInContext(SWITCH_SRC, switchSandbox, { filename: "ZentralPerformanceSwitch.js" });
  const performance = switchSandbox.window.ZentralPerformanceSwitch.create();

  const winListeners = new Map();
  const timers = new Map();
  let nextTimer = 1;
  const win = {
    document,
    Services,
    performance,
    windowUtils: {
      USER_SHEET: 1,
      loadSheet: (uri, type) => sheets.push({ op: "load", uri: uri.spec, type }),
      removeSheet: (uri, type) => sheets.push({ op: "remove", uri: uri.spec, type }),
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(event) {
      for (const fn of [...(winListeners.get(event.type) || [])]) fn(event);
      return true;
    },
    setTimeout(fn) {
      const id = nextTimer++;
      timers.set(id, fn);
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    requestIdleCallback: () => 1,
    console: { warn() {}, log() {}, error() {} },
  };
  win.window = win;
  win.globalThis = win;

  // The runtime both features see. Hardcore is registered by its own file; Boost is a global too, so the second
  // `register` call must not overwrite the first.
  const definitions = new Map();
  const runtime = {
    rootURI: "chrome://zentral-test/",
    performance,
    hardcore: { pref: PREF, startupLevel },
    register(definition) {
      definitions.set(definition.id, definition);
    },
    suspend(id) {
      suspended.push(id);
      moduleStates.set(id, "suspended");
      return true;
    },
    resume(id) {
      resumed.push(id);
      moduleStates.set(id, "active");
      return true;
    },
    registerDiagnosticReporter(name, fn) {
      reporters.set(name, fn);
      return () => reporters.delete(name);
    },
    snapshot: () => ({ features: [...moduleStates].map(([id, state]) => ({ id, state })) }),
  };
  win.ZentralRuntime = runtime;

  // Boost's own window needs a browser, a tab policy and a panel host. Three tabs, none audible: one is looked at.
  const fakeBrowser = () => ({ isConnected: true, docShellIsActive: true, renderLayers: true, isRemoteBrowser: true });
  const fakeTab = (label, selected) => ({
    label, isConnected: true, closing: false, linkedPanel: "p1", linkedBrowser: fakeBrowser(),
    soundPlaying: false, selected, lastAccessed: 0, pinned: false,
    hasAttribute: () => false, getAttribute: () => null, matches: () => false,
  });
  const selectedTab = fakeTab("selected", true);
  const idleTab = fakeTab("idle", false);
  win.gBrowser = { tabs: [selectedTab, idleTab], selectedTab, selectedBrowser: selectedTab.linkedBrowser };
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

  // One context, so `window.X = ...` from one feature is visible to the other, exactly as in the browser.
  const context = vm.createContext({
    ...win,
    ChromeUtils: { requestProcInfo: () => ({ memory: 900_000_000 }), forceGC() {}, forceCC() {} },
    Cc: win.Cc,
    Ci: win.Ci,
    console: win.console,
    Promise, Set, Map, WeakMap, WeakSet, Array, Object, Number, Math, String, Symbol, Error, TypeError, Date, JSON,
    globalThis: win,
  });

  // The scopes the runtime hands a feature: real cleanup order, real preference observers.
  function scope() {
    const cleanups = [];
    const scopeTimers = new Map();
    let active = true;
    let id = 1;
    return {
      get active() {
        return active;
      },
      own(fn) {
        if (active) cleanups.push(fn);
        else fn();
        return () => {};
      },
      listen(target, type, callback, options) {
        if (!active) return () => {};
        const guarded = (...args) => {
          if (active) callback.apply(target, args);
        };
        target.addEventListener(type, guarded, options);
        return this.own(() => target.removeEventListener(type, guarded, options));
      },
      preference(prefix, callback) {
        if (!active) return () => {};
        const observer = {
          observe(...args) {
            if (active) callback(...args);
          },
        };
        Services.prefs.addObserver(prefix, observer);
        return this.own(() => Services.prefs.removeObserver(prefix, observer));
      },
      setTimeout(callback) {
        if (!active) return null;
        const timerId = id++;
        scopeTimers.set(timerId, callback);
        return timerId;
      },
      clearTimeout(timerId) {
        scopeTimers.delete(timerId);
      },
      destroy() {
        if (!active) return;
        active = false;
        scopeTimers.clear();
        for (const fn of cleanups.splice(0).reverse()) fn();
      },
    };
  }

  // Boot order, as the catalog has it: Hardcore is last, but Boost publishes its own API before the mode starts.
  vm.runInContext(BOOST_SRC, context, { filename: "ZentralBoost.uc.js" });
  vm.runInContext(HARDCORE_SRC, context, { filename: "ZentralHardcore.uc.js" });
  assert.ok(definitions.has("boost"), "Boost registered its feature");
  assert.ok(definitions.has("hardcore"), "Hardcore registered its feature");

  const boostScope = scope();
  definitions.get("boost").init({ lifecycle: boostScope, runtime, shared: null, services: {} });
  const boost = win.ZentralBoost;
  assert.ok(boost, "Boost published its API");

  const startHardcore = () => {
    const hardcoreScope = scope();
    definitions.get("hardcore").init({ lifecycle: hardcoreScope, runtime, shared: null, services: {} });
    return hardcoreScope;
  };
  const hardcoreScopes = [];

  return {
    win,
    boost,
    runtime,
    performance,
    prefs,
    writes,
    sheets,
    suspended,
    resumed,
    reporters,
    moduleStates,
    document,
    body,
    root,
    winListeners,
    restartBoost() {
      definitions.get("boost").init({ lifecycle: scope(), runtime, shared: null, services: {} });
      return win.ZentralBoost;
    },
    startHardcore() {
      const s = startHardcore();
      hardcoreScopes.push(s);
      return s;
    },
    // The settings window: a string write through the preference service.
    writeLevel(value) {
      Services.prefs.setStringPref(PREF, value);
    },
    status: () => plain(win.ZentralHardcore?.status?.() || null),
    level: () => win.ZentralHardcore?.level?.(),
    gameState: () => plain(win.ZentralBoost.gameModeState()),
    sheetOps: () => sheets.map((entry) => entry.op),
    effectsLoaded: () => sheets.some((entry) => entry.op === "load" && /ZentralHardcoreEffects\.css$/.test(entry.uri)),
    destroy() {
      boost.destroy();
      for (const s of hardcoreScopes.slice().reverse()) s.destroy();
    },
  };
}

/* ------------------------------------------------------------------ the contract */
test("a disposed Boost cannot release a replacement game's Hardcore hold", () => {
  const world = boot();
  const old = [...(world.winListeners.get("unload") || [])];
  assert.equal(old.length, 2, "initial Boost registers its two unload callbacks");
  world.boost.destroy();
  assert.equal(world.winListeners.get("unload").size, 0, "Boost disposal removes both unload callbacks");
  world.startHardcore();
  const replacement = world.restartBoost();
  replacement.setGameMode(true);
  assert.equal(world.level(), 2, "replacement game holds level 2");
  for (const fn of old) fn({ type: "unload" });
  assert.equal(world.level(), 2, "late old unload callbacks cannot release replacement game hold");
  assert.equal(world.win.ZentralBoost, replacement, "late old callbacks cannot unpublish replacement Boost");
  replacement.destroy();
  assert.equal(world.level(), 0, "replacement teardown still releases its own level");
  world.destroy();
});

test("active Boost unload releases Hardcore and removes its callbacks", () => {
  const world = boot();
  world.startHardcore();
  world.boost.setGameMode(true);
  assert.equal(world.level(), 2);
  world.win.dispatchEvent({ type: "unload" });
  assert.equal(world.level(), 0, "active unload hands back the game minimum");
  assert.equal(world.win.ZentralBoost, undefined, "active unload destroys Boost");
  assert.equal(world.winListeners.get("unload").size, 0, "active unload detaches Boost callbacks");
  world.destroy();
});

test("switching Game Mode on applies Hardcore 2 in the same window, with no restart", () => {
  const world = boot();
  world.startHardcore();
  assert.equal(world.level(), 0, "before: the mode is off and nothing is loaded");
  assert.deepEqual(world.sheetOps(), []);

  const state = world.boost.setGameMode(true);
  assert.equal(state.on, true);
  assert.equal(state.hardcore, "held", "the report says who is holding the level");
  assert.equal(state.hardcoreLevel, 2, "level 2 is in force");
  assert.equal(world.level(), 2, "the mode agrees");
  assert.equal(world.status().paused, true, "the pause hold is taken");
  assert.deepEqual(world.suspended, BACKGROUND, "all four background modules are suspended");
  assert.equal(world.effectsLoaded(), true, "and the effects sheet is loaded");
  assert.equal(world.root.getAttribute("zentral-hardcore-level"), "2", "the window is marked as level 2");
  world.destroy();
});

test("a game preserves the queue controller and a Notes player; explicit Hardcore still wins", () => {
  const w = boot(); w.startHardcore();
  w.win.ZentralVideoPreview={watchQueue:{}};
  w.win.ZentralMediaPlayer={current:{owner:"notes"}};
  w.boost.setGameMode(true);
  assert.deepEqual(w.suspended,["rss","widgets"]);
  w.writeLevel("2"); assert.deepEqual(w.suspended,["rss","widgets","video","notes"]);
  w.boost.setGameMode(false); assert.deepEqual(w.resumed,[]);
  w.writeLevel("off"); assert.equal(w.resumed.length,4); w.destroy();
});

test("the person's own preference is never written by Game Mode", () => {
  const world = boot({ level: "1" });
  world.startHardcore();
  world.boost.setGameMode(true);
  assert.equal(world.level(), 2, "the game is still level 2 even though the saved level is 1");
  assert.deepEqual(world.writes, [], "no preference was written");
  assert.equal(world.prefs.get(PREF), "1", "the saved level is untouched");
  world.destroy();
});

test("switching Game Mode off gives the window back the saved level, live", () => {
  const world = boot({ level: "1" });
  world.startHardcore();
  world.boost.setGameMode(true);
  assert.equal(world.status().suspended.length, 4);

  const state = world.boost.setGameMode(false);
  assert.equal(state.hardcore, "released");
  assert.equal(state.hardcoreLevel, 1, "the saved level is what is left");
  assert.equal(world.level(), 1);
  assert.equal(world.status().paused, true, "level 1 still holds the pause switch");
  assert.equal(world.root.getAttribute("zentral-hardcore-level"), "1");
  assert.deepEqual(world.resumed, BACKGROUND, "the four modules are resumed in the same window");
  assert.deepEqual(world.writes, [], "still no preference write");
  world.destroy();
});

test("a saved 'off' comes back off: every part the game added is removed", () => {
  const world = boot();
  world.startHardcore();
  world.boost.setGameMode(true);
  world.boost.setGameMode(false);
  assert.equal(world.level(), 0);
  assert.equal(world.status().paused, false, "the hold is released");
  assert.equal(world.effectsLoaded(), true, "loaded once, during the game");
  assert.deepEqual(world.sheetOps().at(-1), "remove", "and the sheet is removed on exit");
  assert.equal(world.root.getAttribute("zentral-hardcore-level"), null);
  assert.deepEqual(world.resumed, BACKGROUND);
  assert.equal(world.gameState().hardcore, "released");
  world.destroy();
});

test("a saved level 3 is never lowered by a game", () => {
  const world = boot({ level: "3" });
  world.startHardcore();
  world.boost.setGameMode(true);
  assert.equal(world.boost.gameModeState().hardcoreLevel, 3, "the stronger saved level wins");
  assert.equal(world.level(), 3);
  world.boost.setGameMode(false);
  assert.equal(world.level(), 3, "and is still 3 after the game");
  world.destroy();
});

test("a level changed while the game is on is applied again when the game ends", () => {
  const world = boot();
  world.startHardcore();
  world.boost.setGameMode(true);
  world.writeLevel("1");
  assert.equal(world.level(), 2, "the game still holds level 2 while it lasts");
  assert.equal(world.status().saved, 1, "the saved level followed the settings window");
  world.boost.setGameMode(false);
  assert.equal(world.level(), 1, "and is what is applied when the game ends");
  world.destroy();
});

test("two holds do not stack, and a window that started inert is left alone", () => {
  const world = boot();
  world.startHardcore();
  world.win.ZentralHardcore.setMinimum("game-mode", 2);
  world.win.ZentralHardcore.setMinimum("game-mode", 2);
  assert.equal(world.status().minimum, 2, "one named minimum, not a counter that can drift");
  assert.equal(world.level(), 2);
  world.win.ZentralHardcore.releaseMinimum("someone-else");
  assert.equal(world.level(), 2, "an unknown name releases nothing");
  world.win.ZentralHardcore.releaseMinimum("game-mode");
  assert.equal(world.level(), 0);
  world.destroy();

  const inert = boot({ level: "3", startupLevel: 3 });
  inert.startHardcore();
  inert.boost.setGameMode(true);
  assert.equal(inert.win.ZentralHardcore.status().minimum, 0, "an inert window takes no minimum");
  assert.equal(inert.boost.gameModeState().hardcoreLevel, 3);
  inert.destroy();
});

test("a pack without the mode installed still runs Game Mode", () => {
  const world = boot();
  // No `startHardcore()`: nothing publishes `window.ZentralHardcore`.
  assert.equal(world.win.ZentralHardcore, undefined);
  const state = world.boost.setGameMode(true);
  assert.equal(state.on, true, "the game still starts");
  assert.equal(state.hardcore, "unavailable", "and says the level was not taken");
  world.boost.setGameMode(false);
  assert.equal(world.gameState().on, false);
  world.destroy();
});

test("a window torn down in the middle of a game hands the level back", () => {
  const world = boot();
  const hardcoreScope = world.startHardcore();
  world.boost.setGameMode(true);
  assert.equal(world.level(), 2);
  // The window goes away: Boost's own cleanup turns the game off, then the mode's scope is destroyed.
  world.boost.destroy();
  assert.equal(world.level(), 0, "no level 2 is left behind by the teardown");
  hardcoreScope.destroy();
});

/* ------------------------------------------------------------------ literal reads of both shipped files */
// Comments explain the design and are allowed to name the preference; what is checked is the code that runs.
const code = (source) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "");

test("Boost never writes the hardcore preference and Hardcore still owns the only level writer", () => {
  assert.doesNotMatch(code(BOOST_SRC), /hardcore_level/,
    "Boost's code does not name the hardcore preference at all: the minimum is the whole interface");
  assert.match(code(HARDCORE_SRC), /Services\.prefs\.setStringPref\(PREF,/,
    "the mode is still the one writer of its own preference");
  assert.match(BOOST_SRC, /const HARDCORE_OWNER = "game-mode";/);
  assert.match(BOOST_SRC, /mode\.setMinimum\(HARDCORE_OWNER, 2\)/);
  assert.match(BOOST_SRC, /mode\.releaseMinimum\(HARDCORE_OWNER\)/);
  assert.match(HARDCORE_SRC, /function setMinimum\(name, value\)/);
  assert.match(HARDCORE_SRC, /function releaseMinimum\(name\)/);
  assert.match(HARDCORE_SRC, /const MIN_LEVEL = new Map\(\);/);
});

(async () => {
  for (const [name, fn] of tests) {
    await fn();
    passed += 1;
    console.log("ok -", name);
  }
  console.log(`\n${passed}/${tests.length} G12 tests passed`);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
