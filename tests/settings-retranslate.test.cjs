"use strict";
/* The Settings window follows the central language while it is open, and on its next open when it was closed.
 *
 * Every settings text is generated from its English key (settingsText / st / the DOM pass), so a window that was built
 * in one language cannot be re-translated in place: it is built again. These tests run the shipped pieces:
 *   - captureSettingsWindow / restoreSettingsWindow, cut from loader/ZentralRuntime.js, against the fake DOM;
 *   - the wiring around them (the language observer, the Settings.open wrapper), cut from the same file;
 *   - ZentralSettings.recreate() from the real shell, with only createModal() replaced by a small stand-in.
 * RED before the change: none of these exists.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { Ev, document } = require("./helpers/fake-dom.cjs")();

const root = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const RUNTIME = read("loader/ZentralRuntime.js");
const SHELL = read("extension/settings/controllers/ZentralSettingsShell.js");
const FEATURES = read("extension/settings/controllers/ZentralFeatureSettings.js");
const FOLDERS = read("additional/folders/ZentralColorfulFolders.uc.js");
let passed = 0;
// The fake document is shared: every test starts and ends with an empty body, so one window cannot be found
// through document.getElementById by the next test.
const test = (name, fn) => {
  for (const node of [...document.body.children]) node.remove();
  fn();
  for (const node of [...document.body.children]) node.remove();
  passed++;
  console.log("ok -", name);
};
const quiet = { warn() {}, error() {}, log() {} };
const cut = (from, to) => {
  const a = RUNTIME.indexOf(from), b = RUNTIME.indexOf(to, a);
  assert.ok(a > 0 && b > a, "the runtime still has: " + from);
  return RUNTIME.slice(a, b);
};

// ---- what the user was looking at -------------------------------------------------------------------------------------
const STATE_SOURCE = cut("  function captureSettingsWindow(modal) {", "  function rebuildSettingsWindow() {");
const captureSettingsWindow = new Function("console", "document", STATE_SOURCE + "\nreturn captureSettingsWindow;")(quiet, document);
const restoreSettingsWindow = new Function("console", "document", "Event", STATE_SOURCE + "\nreturn restoreSettingsWindow;")(quiet, document, Ev);

function makeWindow({ active = "essentials", query = "", open = [], bodyScroll = 0, panelScroll = 0 } = {}) {
  const modal = document.createElement("div");
  modal.id = "zentral-settings-modal";
  const body = document.createElement("div");
  body.className = "zs-body";
  body.scrollTop = bodyScroll;
  const bar = document.createElement("div");
  bar.className = "zs-tab-bar";
  const buttons = ["essentials", "theme"].map((id) => {
    const b = document.createElement("button");
    b.className = "zs-tab-btn";
    b.setAttribute("data-settings-category", id);
    b.dataset.settingsCategory = id; // the fake DOM does not link dataset and attributes
    b.setAttribute("data-active", id === active ? "true" : "false");
    bar.append(b);
    return b;
  });
  const search = document.createElement("input");
  search.id = "zs-settings-search";
  search.value = query;
  let searches = 0;
  search.addEventListener("input", () => { searches++; });
  bar.append(search);
  const panel = document.createElement("div");
  panel.className = "zs-tab-panel";
  panel.setAttribute("data-settings-category", "theme");
  panel.dataset.settingsCategory = "theme";
  panel.scrollTop = panelScroll;
  const details = [0, 1].map((i) => { const d = document.createElement("details"); d.open = open.includes(i); panel.append(d); return d; });
  const row = document.createElement("div");
  row.setAttribute("data-setting-key", "zen.workspace.zentral.language");
  row.dataset.settingKey = "zen.workspace.zentral.language";
  const control = document.createElement("select");
  row.append(control);
  body.append(bar, panel, row);
  modal.append(body);
  document.body.append(modal);
  return { modal, body, search, panel, details, control, buttons, searches: () => searches };
}
const selectInto = (calls) => (modal, id) => {
  calls.push(id);
  for (const b of modal.querySelectorAll(".zs-tab-btn")) b.setAttribute("data-active", b.dataset.settingsCategory === id ? "true" : "false");
};

test("the category, the search text, the open sections, the scroll position and the focus survive the rebuild", () => {
  const old = makeWindow({ active: "theme", query: "color", open: [1], bodyScroll: 120, panelScroll: 340 });
  old.control.focus();
  const state = captureSettingsWindow(old.modal);
  const fresh = makeWindow({}); // a new window: another category, no search, nothing open, no scroll, no focus
  const selected = [];
  restoreSettingsWindow(fresh.modal, state, selectInto(selected));
  assert.deepEqual(selected, ["theme"]);
  assert.equal(fresh.modal.querySelector('.zs-tab-btn[data-active="true"]').dataset.settingsCategory, "theme");
  assert.equal(fresh.search.value, "color");
  assert.equal(fresh.searches(), 1, "the search runs again, in the new language");
  assert.deepEqual(fresh.details.map((d) => d.open), [false, true], "the section that was open is open again");
  assert.equal(fresh.body.scrollTop, 120);
  assert.equal(fresh.panel.scrollTop, 340);
  assert.equal(document.activeElement, fresh.control, "the control that had the focus gets it back");
});

test("a window with nothing to remember is only put back on its category", () => {
  const old = makeWindow({});
  const state = captureSettingsWindow(old.modal);
  assert.deepEqual(state, { category: "essentials", query: "", sections: [], scroll: [], focus: "" });
  const fresh = makeWindow({ active: "theme" });
  const selected = [];
  restoreSettingsWindow(fresh.modal, state, selectInto(selected));
  assert.deepEqual(selected, ["essentials"]);
  assert.equal(fresh.search.value, "");
  assert.equal(fresh.searches(), 0);
  assert.deepEqual(fresh.details.map((d) => d.open), [false, false]);
  assert.equal(fresh.body.scrollTop, 0);
});

// ---- the shell: recreate() ---------------------------------------------------------------------------------------------
function loadShell() {
  const listeners = [];
  const win = {
    innerWidth: 1200, innerHeight: 800, getComputedStyle: () => null,
    addEventListener: (type, fn) => listeners.push({ type, fn }),
    removeEventListener: (type, fn) => { const i = listeners.findIndex((l) => l.type === type && l.fn === fn); if (i >= 0) listeners.splice(i, 1); },
  };
  win.window = win;
  let factory = null;
  const loader = { define: (name, fn) => { factory = fn; }, readText: () => "" };
  win.ZentralModuleLoader = loader; // the shell asks window.ZentralModuleLoader for it
  const sandbox = {
    window: win, document, console: quiet, setTimeout, clearTimeout, queueMicrotask, URL, Date, JSON, Math, Promise, RegExp, Number, String, Array, Object, Map, Set,
    ZentralModuleLoader: loader,
  };
  vm.createContext(sandbox);
  vm.runInContext(SHELL, sandbox);
  const Settings = factory({
    Services: {}, Core: { getPref: () => undefined, log() {} }, Constants: { Apps: {}, TabGroups: {}, Diagnostics: {} },
    createSVGElement: () => document.createElement("span"), SVG_STRINGS: {}, WELL_KNOWN_SERVICES: {}, runtime: {},
  });
  let built = 0;
  // The real createModal() writes a large HTML string; the stand-in makes the same element and the same window listener.
  Settings.createModal = function () {
    built++;
    const m = document.createElement("div");
    m.id = "zentral-settings-modal";
    m.setAttribute("data-open", "true");
    document.body.append(m);
    this.modal = m;
    this._matrixMouseUpHandler = () => {};
    win.addEventListener("mouseup", this._matrixMouseUpHandler);
  };
  return { Settings, listeners, built: () => built };
}

test("recreate() replaces the window: the old one is gone, the new one is open, nothing is left running", () => {
  const { Settings, listeners, built } = loadShell();
  Settings.open();
  const first = document.getElementById("zentral-settings-modal");
  assert.ok(first && first.getAttribute("data-open") === "true", "the window is open");
  let stopped = 0;
  Settings._stopShortcutRecordings.add(() => { stopped++; });
  const count = (type) => listeners.filter((l) => l.type === type).length;
  assert.equal(count("mouseup"), 1);
  Settings.recreate();
  const second = document.getElementById("zentral-settings-modal");
  assert.notEqual(second, first);
  assert.equal(first.parent, null, "the old window is removed from the document");
  assert.equal(second.getAttribute("data-open"), "true", "the new window is open");
  assert.equal(built(), 2);
  assert.equal(stopped, 1, "a key recording in progress is stopped");
  assert.equal(count("mouseup"), 1, "the old window's window listener is gone");
  assert.equal(count("keydown"), 1);
  assert.equal(count("resize"), 1);
  Settings.recreate();
  assert.equal(count("mouseup"), 1, "and it stays one after another rebuild");
  assert.equal(count("keydown"), 1);
  assert.equal(count("resize"), 1);
  assert.equal(Settings._stopShortcutRecordings.size, 0);
});

// ---- the wiring in the runtime -------------------------------------------------------------------------------------------
const WIRING_SOURCE = cut("  // ---- Settings window language: a window follows", "  disposers.push(() => Settings.destroy());");
function loadWiring({ language = "en" } = {}) {
  const prefs = new Map([["zen.workspace.zentral.language", language]]);
  const observers = [], disposers = [], calls = [], timers = [];
  const settingsLanguage = () => prefs.get("zen.workspace.zentral.language");
  const win = {
    modal: null,
    open() {
      calls.push("open");
      if (!this.modal) {
        const m = document.createElement("div");
        m.id = "zentral-settings-modal";
        document.body.append(m);
        this.modal = m;
      }
      this.modal.setAttribute("data-open", "true");
      return "opened";
    },
    recreate() { calls.push("recreate"); const old = this.modal; this.modal = null; if (old) old.remove(); return this.open(); },
  };
  const assembleSettings = (modal) => { calls.push("assemble"); if (modal) modal.dataset.settingsLang = settingsLanguage(); };
  const selectSettingsCategory = (modal, id) => { calls.push("select:" + id); };
  const Services = {
    prefs: {
      addObserver: (name, o) => observers.push([name, o]),
      removeObserver: (name, o) => { const i = observers.findIndex((x) => x[0] === name && x[1] === o); if (i >= 0) observers.splice(i, 1); },
    },
  };
  const names = ["document", "Settings", "selectSettingsCategory", "settingsLanguage", "settingsLanguageCache", "assembleSettings",
    "Services", "disposers", "SETTINGS_LANGUAGE_PREF", "setTimeout", "clearTimeout", "console", "Event", "window", "CustomEvent"];
  const notifications=[];
  const api = new Function(...names,
    "return (function (settingsLanguageCache) {\n" + WIRING_SOURCE +
    "\nreturn { open: Settings.open, stale: settingsWindowStale, rebuild: rebuildSettingsWindow, observer: settingsLanguageObserver };\n})(settingsLanguageCache);")
    (document, win, selectSettingsCategory, settingsLanguage, { at: 0, code: "en" }, assembleSettings, Services, disposers,
      "zen.workspace.zentral.language", (fn) => { timers.push(fn); return timers.length; }, (id) => { timers[id - 1] = null; }, quiet, Ev, {dispatchEvent:e=>notifications.push(e.type)}, Ev);
  return { ...api, notifications, win, prefs, observers, disposers, calls, timers, runTimers: () => { for (const fn of timers.splice(0)) if (fn) fn(); } };
}
const modalNow = () => document.getElementById("zentral-settings-modal");

test("an open window is rebuilt at once when the central language changes", () => {
  const w = loadWiring({ language: "en" });
  w.open();
  assert.deepEqual(w.calls, ["open", "assemble"]);
  const first = modalNow();
  assert.equal(first.dataset.settingsLang, "en", "the window remembers the language it was built in");
  w.calls.length = 0;
  w.prefs.set("zen.workspace.zentral.language", "pl");
  w.observer.observe();
  assert.deepEqual(w.notifications,["zentral-language-change"]);
  assert.deepEqual(w.calls, [], "the change event that set the preference finishes first");
  w.runTimers();
  assert.deepEqual(w.calls, ["recreate", "open", "assemble"]);
  const second = modalNow();
  assert.notEqual(second, first);
  assert.equal(first.parent, null);
  assert.equal(second.dataset.settingsLang, "pl");
});

test("a closed window is not rebuilt in the background; it is rebuilt when it is opened", () => {
  const w = loadWiring({ language: "en" });
  w.open();
  const first = modalNow();
  first.setAttribute("data-open", "false");
  w.calls.length = 0;
  w.prefs.set("zen.workspace.zentral.language", "pl");
  w.observer.observe();
  w.runTimers();
  assert.deepEqual(w.calls, [], "nothing is built while the window is closed");
  assert.equal(modalNow(), first);
  w.open();
  assert.deepEqual(w.calls, ["recreate", "open", "assemble"]);
  assert.notEqual(modalNow(), first);
  assert.equal(modalNow().dataset.settingsLang, "pl");
});

test("a window that is already in the current language is not rebuilt", () => {
  const w = loadWiring({ language: "pl" });
  w.open();
  w.calls.length = 0;
  w.open();
  assert.deepEqual(w.calls, ["open", "assemble"], "reopening only refreshes the window, as before");
  w.prefs.set("zen.workspace.zentral.language", "pl");
  w.observer.observe();
  w.runTimers();
  assert.deepEqual(w.calls, ["open", "assemble"], "a preference write that changes nothing rebuilds nothing");
});

test("the language observer is registered once and removed on teardown", () => {
  const w = loadWiring({ language: "en" });
  assert.deepEqual(w.observers.map(([name]) => name), ["zen.workspace.zentral.language"]);
  w.open();
  w.calls.length = 0;
  w.prefs.set("zen.workspace.zentral.language", "pl");
  w.observer.observe();
  for (const dispose of w.disposers) dispose();
  assert.equal(w.observers.length, 0, "the observer is gone");
  w.runTimers();
  assert.deepEqual(w.calls, [], "and a change after teardown rebuilds nothing");
});

// ---- the places that would otherwise leak a window listener on every rebuild -----------------------------------------------
test("the window is stamped with its language, and a stale one is recognised", () => {
  assert.match(RUNTIME, /modal\.dataset\.settingsLang = settingsLanguage\(\);/, "assembleSettings stamps the window");
  assert.match(RUNTIME, /const settingsWindowStale = \(modal\) =>/, "a window built in another language is recognised");
  assert.match(RUNTIME, /if \(settingsWindowStale\(existing\) && rebuildSettingsWindow\(\)\) return;/, "Settings.open rebuilds a stale window");
});
test("a panel rebuilt into a new window does not keep its old window listener", () => {
  assert.match(FEATURES, /const panelWindowStops = \[\];/, "FeatureSettings keeps the per-window cleanups");
  assert.match(FEATURES, /for \(const stop of panelWindowStops\.splice\(0\)\) stop\(\);/, "and drops them before it builds a new panel");
});
test("the Colorful folders section does not keep its old window listeners", () => {
  assert.match(FOLDERS, /if \(hookModal && hookModal !== modal\) for \(const release of hookReleases\.splice\(0\)\) release\(\);/,
    "the hook releases the listeners of the window it replaces, and keeps them for the same window");
});

console.log(`\n${passed} settings re-translate tests passed`);
