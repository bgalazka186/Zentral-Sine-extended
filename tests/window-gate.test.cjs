"use strict";
/* Zentral does not load in popups. A browser.xhtml window is not always a browser: web pages open popups in the same
 * document type (login and OAuth windows, calendar invitations, the popups a panel page asks for) with no toolbar, and
 * loading the whole mod there only costs memory and timers. Optional: "first window only" skips every other normal
 * window. The gate fails open (anything unexpected = load). The real loader runs in a vm with fake windows. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const src = fs.readFileSync(path.join(__dirname, "..", "loader/Zentral.uc.js"), "utf8");
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

const win = (attrs = {}, { toolbarVisible, throws = false } = {}) => ({
  toolbar: toolbarVisible === undefined ? { visible: true } : { visible: toolbarVisible },
  document: {
    documentElement: {
      getAttribute: (n) => { if (throws) throw new Error("x"); return attrs[n] ?? null; },
      // A real documentElement always has this; Little Zen's marker is read through it.
      hasAttribute: (n) => { if (throws) throw new Error("x"); return attrs[n] != null; },
    },
  },
});
const a = src.indexOf("  function zentralWindowSkipReason("), b = src.indexOf("  {\n    let reason = \"\";", a);
assert.ok(a > 0 && b > a, "gate found");
const ctx = vm.createContext({});
vm.runInContext(src.slice(a, b) + "\nglobalThis.gate = zentralWindowSkipReason;", ctx);
const gate = (w, mode, all) => ctx.gate(w, mode, all);

test("a normal browser window loads Zentral", () => {
  const w = win({ windowtype: "navigator:browser" });
  assert.equal(gate(w, "all", [w]), "");
  assert.equal(gate(win(), "all", []), "", "no attributes at all: load");
});
test("a popup never does (no toolbar, or the toolbar is hidden by chromehidden)", () => {
  assert.match(gate(win({}, { toolbarVisible: false }), "all", []), /popup window \(no toolbar\)/);
  assert.match(gate(win({ chromehidden: "menubar toolbar location directories status extrachrome" }), "all", []), /toolbar hidden/);
  assert.equal(gate(win({ chromehidden: "menubar" }), "all", []), "", "a window that only hides the menu bar is still a browser");
});
test("a window that is not a navigator:browser window never loads it", () => {
  assert.match(gate(win({ windowtype: "devtools:toolbox" }), "all", []), /not a browser window \(devtools:toolbox\)/);
});
test("'first window only': the first normal window loads, later ones do not, popups do not count", () => {
  const first = win(), second = win(), popup = win({}, { toolbarVisible: false });
  assert.equal(gate(first, "main", [first, second]), "");
  assert.match(gate(second, "main", [first, second]), /not the first browser window/);
  assert.equal(gate(second, "main", [popup, second]), "", "a popup opened first does not make the second window a follower");
  assert.equal(gate(second, "all", [first, second]), "", "'all' loads every normal window");
  assert.equal(gate(first, "main", []), "", "a window the mediator does not list yet loads");
});
test("it fails open: a window whose attributes throw is loaded", () => {
  assert.equal(gate(win({}, { throws: true }), "all", []), "");
  const first = win({}, { throws: true }), second = win();
  assert.match(gate(second, "main", [first, second]), /not the first browser window/, "an unreadable earlier window counts as a normal one, so the second window follows it");
});

function boot(w, { mode = "all", all = null } = {}) {
  const logs = [];
  const prefs = { "zen.workspace.zentral.windows": mode };
  const window = Object.assign(w, { addEventListener() {}, dispatchEvent() {} });
  const Services = {
    prefs: { getStringPref: (k, d) => (k in prefs ? prefs[k] : d) },
    wm: { getEnumerator: () => (all || [window])[Symbol.iterator]() },
    io: { newURI: (rel) => ({ spec: rel === "../" ? "chrome://sine/content/zentral/" : rel }) },
    scriptloader: { loadSubScript() {} },
  };
  const ctx = vm.createContext({ window, Services, performance: { now: () => 0 }, Components: { stack: { filename: "chrome://sine/content/zentral/loader/Zentral.uc.js" } },
    console: { info: (...x) => logs.push(x.join(" ")), error() {}, warn() {}, log() {} }, CustomEvent: class {}, document: {}, globalThis: null });
  ctx.globalThis = ctx;
  vm.runInContext(src, ctx);
  return { window, logs };
}
test("the real loader: a popup gets no loader, no runtime, one console line and a reason on the window", () => {
  const popup = win({}, { toolbarVisible: false });
  const r = boot(popup);
  assert.equal(r.window.ZentralModuleLoader, undefined);
  assert.match(r.window.ZentralSkippedWindow, /popup window/);
  assert.equal(r.logs.length, 1);
  assert.match(r.logs[0], /Not loaded in this window: a popup window/);
});
test("the real loader: a normal window gets the loader; the second window is skipped only in 'main' mode", () => {
  const normal = win({ windowtype: "navigator:browser" });
  assert.ok(boot(normal).window.ZentralModuleLoader);
  const first = win();
  const secondA = win(), secondB = win(); // a fresh window object per boot: the loader marks the window it runs in
  assert.ok(boot(secondA, { mode: "all", all: [first, secondA] }).window.ZentralModuleLoader);
  const r = boot(secondB, { mode: "main", all: [first, secondB] });
  assert.equal(r.window.ZentralModuleLoader, undefined);
  assert.match(r.window.ZentralSkippedWindow, /not the first browser window/);
});
test("the setting exists, defaults to 'all', and is shown under Modules", () => {
  const read = (rel) => JSON.parse(fs.readFileSync(path.join(__dirname, "..", rel), "utf8"));
  const item = read("loader/settings.json").schema.find((x) => x.property === "zen.workspace.zentral.windows");
  assert.equal(item.defaultValue, "all");
  assert.deepEqual(item.options.map((o) => o.value), ["all", "main"]);
  assert.ok(read("extension/settings/layout.json").order.includes("zen.workspace.zentral.windows"));
  assert.match(src, /getStringPref\("zen\.workspace\.zentral\.windows", "all"\)/);
});

// ---- standalone mods use the same gate (each carries its own copy: they must work alone) ----
const shim = fs.readFileSync(path.join(__dirname, "..", "loader/standalone/ZentralStandaloneShim.js"), "utf8");
const gateText = (text, from, to) => text.slice(text.indexOf(from), text.indexOf(to, text.indexOf(from))).replace(/\s+/g, " ").trim();
test("the standalone shim carries the same gate, word for word, and register() asks it", () => {
  assert.equal(gateText(shim, "function zentralWindowSkipReason(", "  let windowSkipReason"), gateText(src, "function zentralWindowSkipReason(", '  {\n    let reason = ""'));
  assert.match(shim, /if \(window\.ZentralRuntime\) return;\s*\/\/ 1b\. Popups and other technical windows never start a mod\.\s*if \(windowSkipped\(\)\) return;/);
});
function bundle(file, popup) {
  const logs = [];
  const bundleSrc = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
  const w = { addEventListener() {}, removeEventListener() {}, dispatchEvent() {}, setTimeout: () => 0, clearTimeout() {},
    document: { documentElement: { getAttribute: (name) => (popup && name === "zen-little-window-urlbar-only" ? "true" : null), hasAttribute: (name) => Boolean(popup && name === "zen-little-window-urlbar-only") }, addEventListener() {}, getElementById: () => null, querySelector: () => null, readyState: "loading" },
    toolbar: { visible: !popup } };
  w.window = w;
  const Services = { prefs: { getPrefType: () => 0, getStringPref: (k, d) => d, getBoolPref: (k, d) => d, getIntPref: (k, d) => d, addObserver() {}, removeObserver() {}, prefHasUserValue: () => false },
    wm: { getEnumerator: () => [w][Symbol.iterator]() }, io: { newURI: (r) => ({ spec: r }) }, obs: { addObserver() {}, removeObserver() {} }, scriptloader: { loadSubScript() {} } };
  const c = vm.createContext({ window: w, Services, console: { info: (...a) => logs.push(a.join(" ")), warn() {}, error() {}, log() {} },
    Components: { stack: { filename: "chrome://sine/content/zentral/" + file } }, ChromeUtils: { importESModule: () => ({ Services }) },
    performance: { now: () => 0 }, CustomEvent: class {}, globalThis: null, MutationObserver: class { observe() {} disconnect() {} }, ResizeObserver: class { observe() {} disconnect() {} } });
  c.globalThis = c;
  vm.runInContext(bundleSrc, c);
  return { features: Object.keys(w.__zentralStandalone || {}), skipped: w.ZentralSkippedWindow, logs };
}
test("a built standalone mod starts in a normal window and not in a popup", () => {
  for (const [file, id] of [["additional/tabs/unloading/ZentralTabUnload.standalone.uc.js", "tab-unload"], ["additional/tabs/startup/ZentralStartup.standalone.uc.js", "startup"]]) {
    const normal = bundle(file, false);
    assert.deepEqual(normal.features, [id], file);
    assert.equal(normal.skipped, undefined);
    const popup = bundle(file, true);
    assert.deepEqual(popup.features, [], file + " must not start in a popup");
    assert.match(popup.skipped, /popup window|Little Zen/);
    assert.equal(popup.logs.length, 1);
  }
});
test("Little Zen (Twilight 1.25t) is skipped: it is browser.xhtml with no room for a sidebar", () => {
  // The 1.25t readiness audit deferred this: "the exact Little Zen window type, DOM, toolbox, sidebar ... are not
  // available in a tagged build". They are now. `src/zen/little-window/ZenLittleWindow.sys.mjs` opens the window with
  // `BrowserWindowTracker.openWindow`, so it is the SAME browser.xhtml chrome as a normal window — the technical gate
  // below (toolbar, chromehidden, windowtype) sees nothing wrong with it, and the whole mod would load into a window
  // that has no sidebar to draw in. `ZenLittleWindowChrome.mjs` marks its document element with
  // `zen-little-window-urlbar-only`; that is the marker to gate on, and the class prefix is checked too because the
  // attribute is only set in the URL-bar-only mode.
  const reason = (attrs) => gate(win(attrs), "all", []);
  assert.match(reason({ "zen-little-window-urlbar-only": "true" }), /Little Zen/, "the marked window is named");
  assert.match(reason({ class: "zen-little-window-download-close" }), /Little Zen/, "and so is the class-marked one");
  assert.equal(reason({}), "", "a normal window still loads");
  assert.equal(reason({ windowtype: "navigator:browser" }), "", "a normal navigator:browser window still loads");
});

test("OW-152: Little Zen is skipped even after Zen removes the URL-bar-only marker", () => {
  // Owner's report: a link opened in Little Zen, the mod loaded there and lagged. Zen's own source explains it, in two
  // files that disagree about a marker's lifetime:
  //   * `src/zen/common/ZenPreloadedScripts.js` copies the window's creation arguments onto the document element —
  //     `zen-little-window="true"` for BOTH Little Zen modes — and never removes it;
  //   * `src/zen/little-window/ZenLittleWindowChrome.mjs` `#maybeLeaveUrlbarOnly()` REMOVES
  //     `zen-little-window-urlbar-only` as soon as a page loads, and sets `zen-little-window-expanding` instead.
  // Gating only on the removable attribute therefore missed exactly the window that had been opened for a link.
  const reason = (attrs) => gate(win(attrs), "all", []);
  assert.match(reason({ "zen-little-window": "true" }), /Little Zen/, "the persistent marker alone is enough");
  assert.match(reason({ "zen-little-window": "true", "zen-little-window-expanding": "true",
    windowtype: "navigator:browser" }), /Little Zen/, "an expanded Little Zen window is still skipped");
  assert.match(reason({ "zen-little-window": "true", "zen-little-window-urlbar-only": "true" }),
    /Little Zen/, "and the URL-bar-only state still is");
  assert.equal(reason({ "zen-little-window": "false" }), "", "an explicit false is not a Little Zen window");
  assert.equal(reason({ windowtype: "navigator:browser", class: "browser-toolbar" }), "", "a normal window still loads");
});

console.log(`\n${passed} passed`);
