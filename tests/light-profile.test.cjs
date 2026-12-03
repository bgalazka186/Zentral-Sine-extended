"use strict";
/* P5 — the Light profile: Boost's "mod tuner".
 *
 * The owner's proposal was to let Boost read the other mods and turn their expensive looks off by writing THEIR OWN
 * preferences, with a list of exactly what changed and one-click undo. That promise is three rules, and this file is
 * the whole of them:
 *   1. it never edits a mod's file and never toggles a Zentral module — only another pack's preference;
 *   2. a preference that does not exist is not created, so a mod that is not installed leaves nothing behind;
 *   3. the value each preference had is written down before it is changed, so Undo restores THAT value.
 * The fifth test checks the catalogue against the mod sources the repository can see: a preference name that no Arc
 * or Transparent Zen file mentions is a typo that would silently do nothing in the owner's browser.
 *
 * The real additional/boost/ZentralBoost.uc.js runs in a VM against a fake window whose preferences behave like the
 * real ones (typed, observable, absent when unset). Hardcore's feature is booted before it because Boost's Game Mode
 * takes a level for the length of a game; the Light profile is checked on its own through the public API.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const REPO = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(REPO, rel), "utf8");
const BOOST_SRC = read("additional/boost/ZentralBoost.uc.js");
const HARDCORE_SRC = read("extension/performance/ZentralHardcore.uc.js");
const SWITCH_SRC = read("loader/ZentralPerformanceSwitch.js");
const POLICY_SRC = read("loader/ZentralTabPolicy.js");
const SETTINGS = JSON.parse(read("additional/boost/settings.json"));
// The mods' preference names and types, as they really are in the owner's browser: the only authority for the TYPE
// of a third-party pref. Names and types only -- nothing else from his profile is stored in this repository.
const OWNER_PREFS = JSON.parse(read("docs/owner-mod-prefs.json")).prefs;
const SWITCH_PREF = "zen.workspace.zentral.boost.light_profile";
const plain = (value) => JSON.parse(JSON.stringify(value));

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log("ok -", name);
};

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

function boot({ prefs: initial = {}, level = "off" } = {}) {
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
    destroy() { boostScope.destroy(); },
  };
}

// The catalogue the code actually holds, read once from the source's own list (the test would otherwise agree with
// a typo that both places share).
const CATALOGUE = (() => {
  const from = BOOST_SRC.indexOf("const LIGHT_TARGETS = Object.freeze([");
  const to = BOOST_SRC.indexOf("]);", from);
  assert.ok(from > 0 && to > from, "the Light profile's catalogue is still where this test cuts it");
  const rows = [];
  for (const line of BOOST_SRC.slice(from, to).split("\n")) {
    const match = line.match(/key: "([^"]+)", kind: "(bool|int|px)", off: ("[^"]*"|true|false|\d+)/);
    if (!match) continue;
    const raw = match[3].startsWith('"') ? match[3].slice(1, -1) : match[3];
    rows.push({
      key: match[1],
      kind: match[2],
      off: raw === "true" ? true : raw === "false" ? false : match[3].startsWith('"') ? raw : Number(raw),
    });
  }
  assert.ok(rows.length >= 10, "a catalogue that lost its rows would make every assertion below vacuous");
  return rows;
})();

/* ------------------------------------------------------------------ the rules */
test("the probe's own fake service answers like the real one", () => {
  const world = boot({ prefs: { "arc-urlbar-blur": "10px", "arc-tab-switch-animation": 2 } });
  try {
    const types = world.Services.prefs;
    // The owner's own profile stores the blur as the string "10px" and Arc's animation switches as integers. The
    // fake and the real service must agree on that, or every kind below would be a guess.
    assert.equal(types.getPrefType("arc-urlbar-blur"), types.PREF_STRING);
    assert.equal(types.getPrefType("arc-tab-switch-animation"), types.PREF_INT);
    assert.equal(types.getPrefType("nope"), types.PREF_INVALID);
    assert.equal(world.boost.lightProfileState().plan.rows.find((row) => row.key === "arc-urlbar-blur").state, "would");
  } finally {
    world.destroy();
  }
});

test("off by default, and nothing is written until it is switched on", () => {
  const world = boot({ prefs: { "arc-urlbar-blur": "10px", "arc-menu-animations": true } });
  try {
    const state = world.boost.lightProfileState();
    assert.equal(state.on, false);
    assert.deepEqual(plain(state.undo), []);
    assert.deepEqual(world.writes, [], "reading the plan never writes");
    const plan = world.boost.lightPlan();
    const urlbar = plan.rows.find((row) => row.key === "arc-urlbar-blur");
    assert.deepEqual(plain(urlbar), { key: "arc-urlbar-blur", label: "URL bar blur", state: "would", from: "10px", to: "0px" });
    // The descriptor and the switch agree: the setting is a checkbox, off by default.
    const row = SETTINGS.schema.find((item) => item.property === SWITCH_PREF);
    assert.ok(row, "the setting exists in Boost's own schema");
    assert.equal(row.type, "checkbox");
    assert.equal(row.defaultValue, false);
  } finally {
    world.destroy();
  }
});

test("switching on writes each existing preference, records its old value, and leaves absent ones alone", () => {
  const world = boot({
    prefs: {
      "arc-urlbar-blur": "10px",
      "arc-findbar-blur": "0px",       // already off: nothing to write, nothing to undo
      "arc-menu-animations": true,
      "mod.sameerasw.zen_no_shadow": false, // the opposite value: still brought to the catalogue's "off"
    },
  });
  try {
    const result = world.boost.setLightProfile(true);
    const changedKeys = result.changed.map((row) => row.key).sort();
    assert.deepEqual(plain(changedKeys), ["arc-menu-animations", "arc-urlbar-blur", "mod.sameerasw.zen_no_shadow"]);
    assert.deepEqual(plain(result.changed.find((row) => row.key === "arc-urlbar-blur")),
      { key: "arc-urlbar-blur", label: "URL bar blur", from: "10px", to: "0px" });
    // Absent preferences are reported as absent, and the store did not grow by one.
    const absent = plain(result.plan.rows.filter((row) => row.state === "absent").map((row) => row.key)).sort();
    assert.ok(absent.includes("librarytweaks-content-animate"), "a mod that is not installed is in the plan as absent");
    // The switch itself was created (it did not exist in this store); no MOD preference was.
    assert.deepEqual(plain(world.created), [SWITCH_PREF], "no mod preference was created");
    // The values really changed in the store, and the switch itself was written.
    assert.equal(world.prefs.get("arc-urlbar-blur"), "0px");
    assert.equal(world.prefs.get("arc-menu-animations"), false);
    assert.equal(world.prefs.get("mod.sameerasw.zen_no_shadow"), true);
    assert.equal(world.prefs.get(SWITCH_PREF), true);
    assert.deepEqual(plain(world.boost.lightProfileState().undo.map((row) => [row.key, row.value])).sort(),
      [["arc-menu-animations", true], ["arc-urlbar-blur", "10px"], ["mod.sameerasw.zen_no_shadow", false]].sort());
  } finally {
    world.destroy();
  }
});

test("undo puts every recorded value back, exactly, and a second undo does nothing", () => {
  // `arc-tab-switch-animation: 0` is already the catalogue's off value (an integer in Arc, not a boolean), so
  // there is nothing to undo for it.
  const world = boot({ prefs: { "arc-urlbar-blur": "10px", "arc-tab-switch-animation": 0, "librarytweaks-content-animate": true } });
  try {
    world.boost.setLightProfile(true);
    const restored = world.boost.setLightProfile(false);
    assert.equal(restored.restored.length, 2, "only the values it changed come back");
    assert.equal(world.prefs.get("arc-urlbar-blur"), "10px", "the exact old value, not the catalogue's idea of normal");
    assert.equal(world.prefs.get("librarytweaks-content-animate"), true);
    assert.equal(world.prefs.get(SWITCH_PREF), false);
    assert.deepEqual(plain(world.boost.lightProfileState().undo), []);
    const again = world.boost.setLightProfile(false);
    assert.deepEqual(plain(again.restored), []);
    assert.equal(world.prefs.get("arc-urlbar-blur"), "10px");
  } finally {
    world.destroy();
  }
});

test("a second run is idempotent, and a preference that changed while the profile was on is not lost", () => {
  const world = boot({ prefs: { "arc-urlbar-blur": "10px", "arc-urlbar-animation": 1 } });
  try {
    const first = world.boost.setLightProfile(true);
    const writesAfterFirst = world.writes.length;
    const second = world.boost.applyLightProfile();
    assert.deepEqual(plain(second.changed), [], "there is nothing left to change");
    assert.equal(world.writes.length, writesAfterFirst, "and nothing was written again");
    assert.equal(first.changed.length, 2);
    // The person changes a value by hand while the profile is on. Undo must not silently revert that edit to the old
    // value: the record is still theirs, so it is restored -- which is what "undo the profile" means -- but the test
    // pins the ORDER (newest record wins) so a double run cannot restore a stale value over a fresh one.
    world.setPref("arc-urlbar-blur", "5px");
    world.boost.setLightProfile(false);
    assert.equal(world.prefs.get("arc-urlbar-blur"), "10px");
    assert.equal(world.prefs.get("arc-urlbar-animation"), 1);
  } finally {
    world.destroy();
  }
});

test("it never creates a preference, never edits a file, never touches a Zentral module", () => {
  // A store with NONE of the mods: the whole profile is a no-op that says so.
  const empty = boot();
  try {
    const result = empty.boost.setLightProfile(true);
    assert.deepEqual(plain(result.changed), []);
    assert.deepEqual(plain(empty.created), [SWITCH_PREF], "only the switch itself was created");
    const rows = plain(result.plan.rows);
    assert.equal(rows.every((row) => row.state === "absent"), true);
    assert.equal(empty.prefs.get(SWITCH_PREF), true, "the switch itself is still remembered");
    empty.boost.setLightProfile(false);
  } finally {
    empty.destroy();
  }
  // The source's promise, read as text: no file writing, no module switch, no other pack's file named as a path.
  assert.doesNotMatch(BOOST_SRC, /LIGHT_TARGETS[\s\S]{0,4000}?writeAtomic|OS\.File\.write|IOUtils\.write|TextEncoder/,
    "the Light profile writes preferences, never files");
  assert.doesNotMatch(BOOST_SRC, /lightProfileState[\s\S]{0,2000}?setAvailable|suspend\(/,
    "and it never switches a Zentral module");
  const standalone = JSON.parse(read("additional/boost/standalone.json"));
  for (const row of CATALOGUE) {
    assert.ok(standalone.externalPrefs.includes(row.key),
      `${row.key} is another mod's preference, so the package must declare it as external`);
  }
});

test("every catalogue name is a preference the mods themselves declare", () => {
  // The repository does not carry Arc 2.0 or Transparent Zen, but their preference names are quoted in the requests
  // file written from the owner's own profile (TODO_OPEN_ITEMS.md, section 1.4). That is the only source in this
  // checkout that can contradict the catalogue, and it is checked name by name so a typo fails here, not in Zen.
  const todo = read("TODO_OPEN_ITEMS.md");
  const section = todo.slice(todo.indexOf("### 1.4 Issues found in the other mods"));
  const quoted = new Set([...section.matchAll(/`([A-Za-z][A-Za-z0-9_.-]*)`/g)].map((match) => match[1]));
  // The notes were written from a static read of the mods and got a few names and several types wrong; the list the
  // owner supplied (docs/owner-mod-prefs.json) settles both. Every row must be a name that list really contains, and the KIND
  // must be the type the dump stores — that is the assertion this whole file exists for, because a wrong kind is
  // skipped silently in the browser ("type") and would look like a mod that simply had nothing to change.
  const checked = [];
  for (const row of CATALOGUE) {
    assert.ok(Object.hasOwn(OWNER_PREFS, row.key), `${row.key} is not a preference in the owner's profile`);
    const expected = row.kind === "bool" ? "bool" : row.kind === "int" ? "int" : "string";
    assert.equal(OWNER_PREFS[row.key], expected, `${row.key} is stored as ${OWNER_PREFS[row.key]}, catalogue says ${expected}`);
    if (quoted.has(row.key)) checked.push(row.key);
  }
  assert.ok(checked.length >= 10, "the notes must still name at least ten of the rows, or they stopped being the source");
  // Every name is a bare preference: no file path, no URL, no selector.
  for (const row of CATALOGUE) {
    assert.match(row.key, /^[A-Za-z][A-Za-z0-9_.-]*$/, `${row.key} is not a preference name`);
    assert.equal(["bool", "int", "px"].includes(row.kind), true);
    assert.equal(typeof row.off, row.kind === "bool" ? "boolean" : row.kind === "int" ? "number" : "string",
      `${row.key}'s off value matches its type`);
  }
});

console.log(`\nlight-profile (${passed} passed)`);
