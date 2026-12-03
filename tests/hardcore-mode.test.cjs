"use strict";
/* P4 — Hardcore Performance Mode, the feature that applies a level to one window.
 *
 * The real extension/performance/ZentralHardcore.uc.js is run against a fake window: a preference store that tells
 * its observers, a `windowUtils` that records sheet loads and removals, the real pause switch (so a hold is a hold,
 * not a spy), and a runtime that records suspend/resume. The scope is the same shape the runtime hands a feature.
 *
 * What is pinned here is the contract the mode promises:
 *   - off by default, and "off" touches nothing;
 *   - level 0 = the effects sheet alone, no hold (the D3 addition: the calmest rung costs no timer);
 *   - level 1 = level 0 + a named pause hold; level 2 adds the four background modules; level 3 in a running
 *     window is level 2 plus the restart button;
 *   - every step is reversible in the same window, and a module switch is never written;
 *   - an inert window (started at level 3) loads no sheet, takes no hold, suspends nothing, and still has a way out.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const SOURCE = fs.readFileSync(path.join(ROOT, "extension/performance/ZentralHardcore.uc.js"), "utf8");
const SWITCH = fs.readFileSync(path.join(ROOT, "loader/ZentralPerformanceSwitch.js"), "utf8");
const PREF = "zen.workspace.zentral.hardcore_level";
const EFFECTS = "chrome://zentral-test/extension/performance/ZentralHardcoreEffects.css";
const BACKGROUND = ["video", "rss", "widgets", "notes"];
const plain = (value) => JSON.parse(JSON.stringify(value));

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log("ok -", name);
};

/* ------------------------------------------------------------------ fakes */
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
    dispatch(type, event = {}) {
      for (const fn of [...(listeners.get(type) || [])]) fn({ target: el, ...event });
    },
    get listenerCount() {
      let total = 0;
      for (const set of listeners.values()) total += set.size;
      return total;
    },
  };
  return el;
}

function makeSwitch() {
  const w = {};
  vm.runInNewContext(SWITCH, { window: w, console: { warn() {} } });
  return w.ZentralPerformanceSwitch.create();
}

// `level` is the preference value, verbatim: "off" is the mode off, "0" is the calmest rung. `mode: "off"` is the
// same thing spelled for the tests that only ever talk about the state.
function boot({ level = "off", startupLevel = 0, pause = "holds" } = {}) {
  const prefs = new Map([[PREF, level]]);
  const observers = [];
  const writes = [];
  const sheets = [];
  const suspended = [];
  const resumed = [];
  const reporters = new Map();
  const quitCalls = [];
  const legacyPause = [];
  const featureStates = new Map(BACKGROUND.map((id) => [id, "active"]));
  const root = makeElement("html");
  const body = makeElement("body");
  const docListeners = [];
  const winListeners = [];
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
    for (const entry of [...observers]) if (entry.key === key) entry.observer.observe(null, "nsPref:changed", key);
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
        if (typeof value !== "string") throw new TypeError("not a string preference");
        return value;
      },
      setIntPref(key, value) {
        writes.push([key, value]);
        prefs.set(key, value);
        notify(key);
      },
      setStringPref(key, value) {
        writes.push([key, value]);
        prefs.set(key, value);
        notify(key);
      },
      addObserver(key, observer) {
        observers.push({ key, observer });
      },
      removeObserver(key, observer) {
        const index = observers.findIndex((o) => o.key === key && o.observer === observer);
        if (index >= 0) observers.splice(index, 1);
      },
    },
    io: { newURI: (spec) => ({ spec }) },
    startup: { quit: (flags) => quitCalls.push(flags) },
  };
  const realSwitch = makeSwitch();
  const runtime = {
    rootURI: "chrome://zentral-test/",
    performance:
      pause === "holds"
        ? realSwitch
        : {
            isPaused: () => legacyPause.length > 0 && legacyPause[legacyPause.length - 1] === true,
            setPaused: (value) => legacyPause.push(Boolean(value)),
          },
    hardcore: { pref: PREF, startupLevel },
    suspend(id) {
      suspended.push(id);
      featureStates.set(id, "suspended");
      return true;
    },
    resume(id) {
      resumed.push(id);
      featureStates.set(id, "active");
      return true;
    },
    registerDiagnosticReporter(name, fn) {
      reporters.set(name, fn);
      return () => reporters.delete(name);
    },
    snapshot: () => ({ features: [...featureStates].map(([id, state]) => ({ id, state })) }),
  };
  const win = {
    document,
    Services,
    ZentralRuntime: runtime,
    windowUtils: {
      USER_SHEET: 1,
      loadSheet(uri, type) {
        sheets.push({ op: "load", uri: uri.spec, type });
      },
      removeSheet(uri, type) {
        sheets.push({ op: "remove", uri: uri.spec, type });
      },
    },
    addEventListener(type, fn) {
      winListeners.push({ type, fn });
    },
    removeEventListener(type, fn) {
      const index = winListeners.findIndex((l) => l.type === type && l.fn === fn);
      if (index >= 0) winListeners.splice(index, 1);
    },
  };
  win.window = win;
  let registration = null;
  runtime.register = (definition) => {
    registration = definition;
  };
  const context = vm.createContext({ window: win, document, Services, Ci: { nsIAppStartup: { eAttemptQuit: 1, eRestart: 2 } }, console: { warn() {}, error() {} } });
  vm.runInContext(SOURCE, context, { filename: "ZentralHardcore.uc.js" });

  // The scope the runtime would hand the feature (same method names and the same cleanup order).
  const cleanups = [];
  const timers = new Map();
  let active = true;
  let nextTimer = 1;
  const scope = {
    get active() {
      return active;
    },
    own(fn) {
      if (typeof fn !== "function") throw new TypeError("Cleanup must be a function");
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
      return scope.own(() => target.removeEventListener(type, guarded, options));
    },
    preference(prefix, callback) {
      if (!active) return () => {};
      const observer = {
        observe(...args) {
          if (active) callback(...args);
        },
      };
      Services.prefs.addObserver(prefix, observer);
      return scope.own(() => Services.prefs.removeObserver(prefix, observer));
    },
    setTimeout(callback, delay = 0) {
      if (!active) return null;
      const id = nextTimer++;
      timers.set(id, { callback, delay });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    destroy() {
      if (!active) return;
      active = false;
      timers.clear();
      for (const fn of cleanups.splice(0).reverse()) fn();
    },
    runTimers() {
      for (const [id, timer] of [...timers]) {
        timers.delete(id);
        timer.callback();
      }
    },
    get pending() {
      return { cleanups: cleanups.length, timers: timers.size };
    },
  };
  const start = () => {
    const cleanup = registration.init({ lifecycle: scope, shared: null, services: {}, runtime });
    if (typeof cleanup === "function") scope.own(cleanup);
  };

  const find = (id) => body.children.find((child) => child.id === id) || null;
  return {
    registration,
    runtime,
    scope,
    start,
    root,
    body,
    document,
    win,
    prefs,
    writes,
    sheets,
    suspended,
    resumed,
    reporters,
    quitCalls,
    legacyPause,
    switch: realSwitch,
    observers,
    docListeners,
    winListeners,
    status: () => plain(win.ZentralHardcore.status()),
    button: () => find("zentral-hardcore-button"),
    panel: () => find("zentral-hardcore-panel"),
    actions: () => {
      const panel = find("zentral-hardcore-panel");
      const group = panel?.children.find((child) => child.className === "zentral-hardcore-actions");
      return group ? group.children.map((child) => child.textContent) : [];
    },
    panelText: () => find("zentral-hardcore-panel")?.children.find((child) => child.tagName === "P")?.textContent,
    // An outside change (about:config, another window): the store changes and the observers hear about it.
    setLevel(value) {
      prefs.set(PREF, value);
      notify(PREF);
    },
    // A write through the preference service, the way the settings window changes the level: the option values
    // of extension/performance/settings.json, a string enumeration.
    writeLevel(value) {
      Services.prefs.setStringPref(PREF, value);
    },
    sheetOps: () => sheets.map((entry) => entry.op),
    fireWindow(type) {
      for (const entry of [...winListeners]) if (entry.type === type) entry.fn({ type });
    },
    fireDocument(type, event = {}) {
      for (const entry of [...docListeners]) if (entry.type === type) entry.fn({ type, ...event });
    },
  };
}

/* ------------------------------------------------------------------ registration */
test("it registers one always-on feature with a postcondition, and does nothing without a runtime", () => {
  const world = boot();
  assert.equal(world.registration.id, "hardcore");
  assert.equal(typeof world.registration.init, "function");
  assert.equal(typeof world.registration.verify, "function");
  world.start();
  assert.equal(world.registration.verify(), true);
  const bare = { window: {} };
  vm.runInNewContext(SOURCE, bare, { filename: "ZentralHardcore.uc.js" });
  assert.equal(bare.window.ZentralHardcore, undefined, "a standalone window has no mode");
});

test('"off" (the default) touches nothing: no sheet, no hold, no module, no attribute, no button', () => {
  const world = boot();
  world.start();
  assert.deepEqual(world.sheetOps(), []);
  assert.equal(world.switch.isPaused(), false);
  assert.deepEqual(world.suspended, []);
  assert.equal(world.root.hasAttribute("zentral-hardcore-level"), false);
  assert.equal(world.button(), null);
  assert.deepEqual(world.status(), { level: 0, saved: 0, on: false, minimum: 0, startedInert: false, effects: false, paused: false, suspended: [], button: false });
  assert.equal(world.observers.length, 1, "one preference observer, for the level");
  assert.equal(world.observers[0].key, PREF);
});

test("level 0 loads the effects sheet and nothing else: no hold, no module, no button", () => {
  const world = boot({ level: "0" });
  world.start();
  // The D3 request: the calmest state must cost no timer, because a window that takes this rung is already slow.
  // The sheet is removed first, then loaded: that is how loadEffects makes it the last user sheet.
  assert.deepEqual(world.sheetOps(), ["remove", "load"]);
  assert.deepEqual(world.sheets.at(-1), { op: "load", uri: EFFECTS, type: 1 });
  assert.equal(world.switch.isPaused(), false, "nothing is paused at level 0");
  assert.equal(world.switch.isHeld("hardcore"), false, "and no hold is taken");
  assert.deepEqual(world.suspended, []);
  assert.equal(world.root.getAttribute("zentral-hardcore-level"), "0", "the window says which rung it is on");
  assert.equal(world.button(), null, "levels 0-2 are left from the settings window, not a corner button");
  assert.deepEqual(world.status(), { level: 0, saved: 0, on: true, minimum: 0, startedInert: false, effects: true, paused: false, suspended: [], button: false });
  // Raising to level 1 adds the hold; lowering back to 0 removes it and keeps the sheet.
  world.setLevel(1);
  assert.equal(world.switch.isHeld("hardcore"), true);
  world.setLevel(0);
  assert.equal(world.switch.isHeld("hardcore"), false);
  assert.equal(world.sheets.at(-1).op, "load", "the sheet stays: it is the rung's whole effect");
  // Off is not level 0: it takes the sheet away and the attribute with it.
  world.setLevel("off");
  assert.deepEqual(world.sheetOps().slice(-1), ["remove"]);
  assert.equal(world.root.hasAttribute("zentral-hardcore-level"), false);
  assert.equal(world.status().on, false);
});

test("level 1 loads the effects sheet as a user sheet and takes a named hold on the pause switch", () => {
  const world = boot({ level: 1 });
  world.start();
  assert.deepEqual(world.sheets.at(-1), { op: "load", uri: EFFECTS, type: 1 });
  assert.equal(world.sheets.filter((entry) => entry.op === "load").length, 1);
  assert.equal(world.switch.isHeld("hardcore"), true);
  assert.equal(world.switch.isPaused(), true);
  assert.equal(world.switch.snapshot().gamePaused, false, "the hold is not Game Mode");
  assert.equal(world.root.getAttribute("zentral-hardcore-level"), "1");
  assert.deepEqual(world.suspended, []);
  assert.equal(world.button(), null);
  assert.deepEqual(world.status(), { level: 1, saved: 1, on: true, minimum: 0, startedInert: false, effects: true, paused: true, suspended: [], button: false });
});

test("level 2 also suspends exactly the background modules, once", () => {
  const world = boot({ level: 2 });
  world.start();
  assert.deepEqual(world.suspended, BACKGROUND);
  assert.deepEqual(world.resumed, []);
  assert.equal(world.switch.isHeld("hardcore"), true);
  assert.equal(world.root.getAttribute("zentral-hardcore-level"), "2");
  assert.deepEqual(world.status().suspended, BACKGROUND);
  world.setLevel(2); // the same level again is not a change
  assert.deepEqual(world.suspended, BACKGROUND);
});

test("lowering the level gives everything back in the same window, rung by rung", () => {
  const world = boot({ level: 2 });
  world.start();
  world.setLevel(1);
  assert.deepEqual(world.resumed, BACKGROUND, "the modules come back at level 1");
  assert.equal(world.switch.isHeld("hardcore"), true, "level 1 still pauses the timers");
  assert.equal(world.sheets.at(-1).op, "load", "the effects sheet stays");
  assert.equal(world.root.getAttribute("zentral-hardcore-level"), "1");
  world.setLevel(0);
  // Level 0 keeps the sheet and gives the timers back: it is a rung, not "off".
  assert.equal(world.switch.isHeld("hardcore"), false);
  assert.equal(world.switch.isPaused(), false);
  assert.equal(world.sheets.at(-1).op, "load");
  assert.equal(world.root.getAttribute("zentral-hardcore-level"), "0");
  assert.deepEqual(world.status(), { level: 0, saved: 0, on: true, minimum: 0, startedInert: false, effects: true, paused: false, suspended: [], button: false });
  world.setLevel("off");
  assert.deepEqual(world.sheetOps().slice(-1), ["remove"], "off takes the sheet away");
  assert.equal(world.root.hasAttribute("zentral-hardcore-level"), false);
  assert.deepEqual(world.status(), { level: 0, saved: 0, on: false, minimum: 0, startedInert: false, effects: false, paused: false, suspended: [], button: false });
});

test("level 3 in a running window is level 2 plus a restart button, and the button's panel can turn the mode off", () => {
  const world = boot({ level: 3 });
  world.start();
  assert.deepEqual(world.suspended, BACKGROUND);
  assert.equal(world.switch.isHeld("hardcore"), true);
  const button = world.button();
  assert.ok(button, "the button is in the page");
  assert.equal(button.textContent, "Hardcore 3 · restart to apply");
  assert.equal(button.type, "button");
  assert.equal(world.panel(), null, "the panel opens on click, not on its own");
  button.dispatch("click");
  const panel = world.panel();
  assert.ok(panel);
  assert.equal(panel.getAttribute("role"), "dialog");
  assert.equal(world.panelText(), "Level 3 switches Zentral off. It takes effect after a restart.");
  assert.deepEqual(world.actions(), ["Turn off", "Restart now", "Close"]);
  const [turnOff, restart] = panel.children.find((child) => child.className === "zentral-hardcore-actions").children;
  restart.dispatch("click");
  assert.deepEqual(world.quitCalls, [3], "eAttemptQuit | eRestart");
  turnOff.dispatch("click");
  assert.deepEqual(world.writes, [[PREF, "off"]], "the only preference it writes is the level");
  assert.equal(world.button(), null, "and the button goes away with the level");
  assert.equal(world.panel(), null, "with no restart to offer, the panel closes");
  assert.deepEqual(world.docListeners, []);
  assert.deepEqual(world.resumed, BACKGROUND);
  assert.equal(world.switch.isPaused(), false);
  assert.equal(world.sheets.at(-1).op, "remove");
});

test("level 3 then level 2 removes the button without a restart", () => {
  const world = boot({ level: 3 });
  world.start();
  assert.ok(world.button());
  world.setLevel(2);
  assert.equal(world.button(), null);
  assert.equal(world.panel(), null);
  assert.deepEqual(world.docListeners, []);
  assert.equal(world.switch.isHeld("hardcore"), true);
});

test("an inert window loads no sheet, takes no hold, suspends nothing, and still has the button", () => {
  const world = boot({ level: 3, startupLevel: 3 });
  world.start();
  assert.deepEqual(world.sheets, []);
  assert.equal(world.switch.isPaused(), false);
  assert.deepEqual(world.suspended, []);
  assert.equal(world.root.getAttribute("zentral-hardcore-level"), "3");
  assert.equal(world.button().textContent, "Hardcore 3 · Zentral off");
  assert.deepEqual(world.status(), { level: 3, saved: 3, on: true, minimum: 0, startedInert: true, effects: false, paused: false, suspended: [], button: true });
  world.button().dispatch("click");
  assert.equal(world.panelText(), "Zentral is switched off in this window. Turn the mode off and restart to bring it back.");
  assert.deepEqual(world.actions(), ["Turn off", "Restart now", "Close"]);
});

test("turning the mode off in an inert window leaves only the restart", () => {
  const world = boot({ level: 3, startupLevel: 3 });
  world.start();
  world.button().dispatch("click");
  const group = world.panel().children.find((child) => child.className === "zentral-hardcore-actions");
  group.children[0].dispatch("click"); // Turn off
  assert.deepEqual(world.writes, [[PREF, "off"]]);
  assert.equal(world.button().textContent, "Restart to bring Zentral back");
  assert.equal(world.root.hasAttribute("zentral-hardcore-level"), false);
  assert.equal(world.status().level, 0);
  assert.equal(world.status().startedInert, true, "the window is still inert until it restarts");
  assert.ok(world.panel(), "the panel stays open and shows the new state");
  assert.equal(world.panelText(), "Zentral comes back after a restart.");
  assert.deepEqual(world.actions(), ["Restart now", "Close"]);
  world.panel().children.find((child) => child.className === "zentral-hardcore-actions").children[0].dispatch("click");
  assert.deepEqual(world.quitCalls, [3]);
  assert.deepEqual(world.sheets, [], "still no stylesheet in an inert window");
  world.button().dispatch("click");
  assert.equal(world.panel(), null, "the button still toggles the panel");
});

test("the panel closes on Escape, on a click outside, on Close, and toggles on a second button click", () => {
  const world = boot({ level: 3 });
  world.start();
  const button = world.button();
  button.dispatch("click");
  assert.ok(world.panel());
  world.fireDocument("keydown", { key: "Escape" });
  assert.equal(world.panel(), null);
  assert.deepEqual(world.docListeners, [], "closing removes the document listeners");
  button.dispatch("click");
  world.fireDocument("pointerdown", { target: world.document.body });
  assert.equal(world.panel(), null, "a click outside closes it");
  button.dispatch("click");
  world.fireDocument("pointerdown", { target: world.panel().children[0] });
  assert.ok(world.panel(), "a click inside keeps it");
  world.fireDocument("pointerdown", { target: button });
  assert.ok(world.panel(), "a click on the button itself is handled by the button");
  button.dispatch("click");
  assert.equal(world.panel(), null, "the button toggles");
  button.dispatch("click");
  world.actions().includes("Close") && world.panel().children.find((c) => c.className === "zentral-hardcore-actions").children.at(-1).dispatch("click");
  assert.equal(world.panel(), null);
});

test("destroying the scope removes the sheet, the hold, the attribute, the button and every listener", () => {
  const world = boot({ level: 3 });
  world.start();
  world.button().dispatch("click");
  assert.ok(world.panel());
  assert.equal(world.reporters.size, 1);
  world.scope.destroy();
  assert.equal(world.sheets.at(-1).op, "remove");
  assert.equal(world.switch.isHeld("hardcore"), false);
  assert.equal(world.switch.isPaused(), false);
  assert.equal(world.root.hasAttribute("zentral-hardcore-level"), false);
  assert.equal(world.button(), null);
  assert.equal(world.panel(), null);
  assert.deepEqual(world.docListeners, []);
  assert.deepEqual(world.winListeners, []);
  assert.deepEqual(world.observers, []);
  assert.equal(world.reporters.size, 0, "the diagnostic reporter is unregistered");
  assert.equal(world.win.ZentralHardcore, undefined);
  assert.deepEqual(world.scope.pending, { cleanups: 0, timers: 0 });
  const before = world.sheets.length;
  world.setLevel(2);
  assert.equal(world.sheets.length, before, "a dead scope hears nothing");
  world.scope.destroy(); // idempotent
});

test("another owner's stylesheet loaded later does not win: the effects sheet is put last again, once per frame", () => {
  const world = boot({ level: 1 });
  world.start();
  const before = world.sheets.length;
  world.fireWindow("zentral-runtime-change");
  world.fireWindow("zentral-runtime-change");
  world.fireWindow("zentral-runtime-change");
  assert.equal(world.scope.pending.timers, 1, "three events, one reload");
  assert.equal(world.sheets.length, before, "and nothing before the timer runs");
  world.scope.runTimers();
  assert.deepEqual(world.sheetOps().slice(-2), ["remove", "load"]);
  assert.equal(world.sheets.length, before + 2);
  const off = boot();
  off.start();
  off.fireWindow("zentral-runtime-change");
  assert.equal(off.scope.pending.timers, 0, "off has nothing to reapply");
  off.scope.runTimers();
  assert.deepEqual(off.sheets, []);
});

test("a runtime older than the named holds still pauses through setPaused", () => {
  const world = boot({ level: 1, pause: "legacy" });
  world.start();
  assert.deepEqual(world.legacyPause, [true]);
  world.setLevel(0);
  assert.deepEqual(world.legacyPause, [true, false]);
  assert.equal(world.status().paused, false, "status reports the hold only when the switch has holds");
});

test("the level is read from the preference, whatever its type: 0-3 are levels, anything else is off", () => {
  // The first nine rows are the settings window's option values; the integers are what an older build or an
  // import left behind. The startup reader of loader/ZentralRuntime.js reads 3 out of the same values, and only 3
  // (hardcore-startup-gate): every other value is "not 3" there.
  for (const [value, expected] of [
    ["off", 0],
    ["0", 0],
    ["on", 0],
    ["2", 2],
    ["3", 3],
    [" 2 ", 2],
    ["", 0],
    ["x", 0],
    ["4", 0],
    [1, 1],
    [2, 2],
    [3, 3],
    [0, 0],
    [4, 0],
    [-1, 0],
    [-0.5, 0],
    [2.5, 0],
    [true, 0],
    [null, 0],
  ]) {
    const world = boot({ level: value });
    world.start();
    assert.equal(world.status().level, expected, `preference ${JSON.stringify(value)}`);
    // Level 0 and off both answer level 0 (every reader outside the mode has always read off as 0), so the rung
    // is what tells them apart: `on` is true only for a value this reader accepted as a level.
    const isLevel = ["0", "1", "2", "3", " 2 ", 0, 1, 2, 3].includes(value);
    assert.equal(world.status().on, isLevel, `on, for ${JSON.stringify(value)}`);
  }
});

test("the settings window's string write is followed live, and the feature's own write is the same string", () => {
  const world = boot({ level: "off" });
  world.start();
  world.writeLevel("2");
  assert.equal(world.status().level, 2);
  assert.equal(world.switch.isHeld("hardcore"), true);
  assert.deepEqual(world.suspended, BACKGROUND);
  world.writeLevel("1");
  assert.equal(world.status().level, 1);
  assert.deepEqual(world.resumed, BACKGROUND);
  assert.deepEqual(world.writes, [
    [PREF, "2"],
    [PREF, "1"],
  ]);
  assert.equal(world.button(), null, "no button outside an inert window");
});

test("the diagnostic reporter and status() describe the live state", () => {
  const world = boot({ level: 2 });
  world.start();
  const report = world.reporters.get("hardcore");
  assert.equal(typeof report, "function");
  assert.deepEqual(plain(report()), { level: 2, saved: 2, on: true, minimum: 0, startedInert: false, effects: true, paused: true, suspended: BACKGROUND, button: false });
  assert.equal(world.win.ZentralHardcore.level(), 2);
});

test("the feature, the runtime and the settings row agree on one preference name and one effects file", () => {
  const runtime = fs.readFileSync(path.join(ROOT, "loader/ZentralRuntime.js"), "utf8");
  const descriptor = JSON.parse(fs.readFileSync(path.join(ROOT, "extension/performance/settings.json"), "utf8"));
  assert.match(runtime, new RegExp(`const HARDCORE_PREF = "${PREF}"`));
  assert.match(SOURCE, new RegExp(`const PREF = "${PREF}"`));
  assert.deepEqual(descriptor.schema.map((item) => item.property), [PREF]);
  assert.match(SOURCE, /const EFFECTS_FILE = "extension\/performance\/ZentralHardcoreEffects\.css"/);
  assert.match(SOURCE, /const BACKGROUND_MODULES = \["video", "rss", "widgets", "notes"\];/);
  assert.doesNotMatch(SOURCE, /setBoolPref|modules\.[a-z-]+\.enabled/, "no module switch is ever written here");
});

console.log(`\nhardcore-mode (${passed} passed)`);
