"use strict";
/* 14.1, the one writer that can be proved from the tree alone.
 *
 * Until this change, `syncCornerTiles` ended every pass over an Essential tab with:
 *
 *     tile.dataset.active = active === record.app.id || ... ? "true" : "false";
 *     tile.dataset.loaded = panelLoaded ? "true" : "false";
 *     tile.dataset.tabLoaded = tabLoaded ? "true" : "false";
 *
 * None of the three compares the value it already has — unlike `apply()` in `ZentralPanelEnhancements.js`, which compares
 * before every write, and unlike `tile.title` three lines above. A DOM write of the value an attribute already carries is
 * still a mutation: it invalidates style for the subtree, and the 2026-12-05 feature-cost run counted ~114–172 writes of
 * these exact three attributes per 12 s with `panel-enhancements` suspended.
 *
 * This test drives the real `syncCornerTiles` (extracted from the real file with its braces balanced, plus a fake `ctx`)
 * and counts how many `dataset` writes land per pass, twice, with nothing changed in between. Before the fix the second
 * pass wrote the same three attributes again (3 writes per tile per pass); after it, a no-op pass writes none — which is
 * the whole point, because a write of the value an attribute already has still wakes style and the tile observers.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const file = path.join(root, "extension/panels/corner-tiles/ZentralCornerPanels.uc.js");
const source = fs.readFileSync(file, "utf8");

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

/** The real `syncCornerTiles`, lifted with its own helper closure, plus a dataset that counts every write. */
function harness({ essential = true, running = true } = {}) {
  const writes = [];
  const makeTile = () => {
    const attrs = new Map([["title", "tile — tab loaded; panel loaded. Click to toggle panel."]]);
    const tile = {
      id: "tile",
      isConnected: true,
      parentNode: null,
      dataset: new Proxy({}, {
        set(target, key, value) {
          writes.push(`dataset.${String(key)}=${value}`);
          if (writes.length > 20) throw new Error("runaway: " + writes.join(" "));
          target[key] = value;
          return true;
        },
      }),
      getAttribute: (name) => attrs.get(name) ?? null,
      setAttributeLog: [],
      addEventListener() {},
      removeEventListener() {},
      appendChild() {},
      remove() {},
      setAttribute(name, value) { this.setAttributeLog.push(name); attrs.set(name, value); },
      querySelector: () => icon,
      classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
    };
    return tile;
  };
  const tile = makeTile();
  const host = {
    appendChild() {},
    querySelector: () => null,
    insertBefore() {},
    firstChild: null,
    classList: { add() {}, remove() {}, contains: () => false },
  };
  const icon = { getAttribute: () => "page-icon:https://example.com/", setAttribute() {} };
  tile.parentNode = null; // set to the tab below: an Essential tile's host is its own tab

  const tab = {
    isConnected: true,
    closing: false,
    label: "Messenger",
    hasAttribute: (name) => (essential && name === "zen-essential" ? true : false),
    getAttribute: () => null,
    removeAttribute() {},
    setAttribute() {},
    appendChild() {},
    insertBefore() {},
    firstChild: null,
    classList: { add() {}, remove() {}, contains: () => false },
    linkedBrowser: { isConnected: true, browsingContext: {}, currentURI: { spec: "https://example.com/" } },
    closest: () => null,
    // An Essential has no `.tab-icon-stack`; without this the fixture rebuilt the tile on every pass and the count
    // measured the fixture, not the module.
    querySelector: () => null,
  };
  tile.parentNode = tab;
  const record = { tab, app: { id: "app-1", url: "https://example.com/", title: "Messenger" }, tile, iconHost: host, wasEssential: essential };

  // Everything `syncCornerTiles` touches, as stubs whose answers do not change between two passes.
  const ctx = {
    EXT_PREFS: { CORNER_TILES: "corner", ALL_TAB_PANELS: "all", HIDE_UNATTACHED_APP_CONTROLS: "hide" },
    getPref: () => true,
    clearTimeout,
    setTimeout,
    getActiveAppBrowser: () => null,
    getAllAppBrowsers: () => [],
    requestTileSync: () => {},
    retryPanelTask: () => {},
    cancelPanelRetry: () => {},
    syncAppPanelBrowserActivity: () => {},
    registerCleanup: () => {},
  };
  const window = {
    gZenWorkspaces: { allStoredTabs: [tab], activeWorkspace: "w1" },
    gBrowser: { tabs: [tab], selectedTab: null },
    // Every dispatch is recorded: 16.4 is about a wake-up that fired on every pass.
    __emitted: [],
    dispatchEvent(event) { window.__emitted.push(event.type); },
    addEventListener: () => {},
    removeEventListener: () => {},
    Zentral: { Core: { getPref: () => true }, Apps: { closeApp: () => {}, extractBadgeFromTitle: null, updateAppBadge: null } },
    requestAnimationFrame: (fn) => fn(),
    cancelAnimationFrame: () => {},
    MutationObserver: class { observe() {} disconnect() {} },
  };
  const document = {
    getElementById: () => null,
    querySelectorAll: () => [],
    createElement: () => makeTile(),
    documentElement: { nodeName: "html" },
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  const sandbox = {
    window, document, ctx, console: { log() {}, warn() {}, error() {} },
    CustomEvent: class { constructor(type) { this.type = type; } },
    Element: class {},
    MutationObserver: window.MutationObserver,
    Services: { prefs: { getBoolPref: () => true, addObserver() {}, removeObserver() {} } },
    ChromeUtils: { importESModule: () => ({ SessionStore: null }) },
  };
  return { sandbox, writes, record, tab, tile, essentialPanels: new Map([["app-1", record]]), tabMap: new Map([[tab, record]]) };
}

/** `syncCornerTiles` exactly as the module has it, braces balanced — not a re-implementation. */
function functionBody() {
  const start = source.indexOf("    function syncCornerTiles() {");
  assert.ok(start > 0, "syncCornerTiles is still in the module");
  let depth = 0, end = -1;
  for (let i = source.indexOf("{", start); i < source.length; i += 1) {
    if (source[i] === "{") depth += 1;
    else if (source[i] === "}") { depth -= 1; if (depth === 0) { end = i + 1; break; } }
  }
  return source.slice(start, end);
}

/** Call the real function twice over one unchanged fixture. */
function twoPasses(options) {
  const h = harness(options);
  const body = functionBody();
  const prelude = `
    const essentialPanels = locals.essentialPanels;
    const essentialTabRecords = locals.tabMap;
    const isSyncingTiles = { value: false };
    const essentialIdPrefix = "bgalazka-essential-";
    let nextEssentialId = 0;
    function isNotesAgendaPseudoTab() { return false; }
    function isEssentialPanelTab(tab) { return !!tab.hasAttribute?.("zen-essential"); }
    function releaseTabPanelLauncher() {}
    function promoteEssentialPanel() { return true; }
    function saveEssentialSettings() {}
    function scheduleEssentialPreload() {}
    function syncEssentialBadge() {}
    function pruneIsolationTiles() {}
    function isolateTile() {}
    function getEssentialSource() { return "https://example.com/"; }
    function getRestoredEssentialSource() { return "https://example.com/"; }
    function linkedPairFor() { return null; }
    function normalPanelIdExists() { return false; }
    function readEssentialSettings() { return {}; }
    function essentialSessionStore() { return null; }
  `;
  // `isSyncingTiles` is a module-level `let`, so the extracted body's assignment must reach this object.
  const patched = body.replace(/isSyncingTiles = true;/g, "isSyncingTiles.value = true;")
    .replace(/isSyncingTiles = false;/g, "isSyncingTiles.value = false;")
    .replace(/if \(isSyncingTiles\) return;/g, "if (isSyncingTiles.value) return;")
    .replace(/function syncCornerTiles\(\) \{/, "function syncCornerTiles() {");
  const fn = vm.runInNewContext(`(() => { const ctx = locals.sandbox.ctx, window = locals.sandbox.window, document = locals.sandbox.document, gBrowser = locals.sandbox.window.gBrowser; ${prelude}\n${patched}\n return syncCornerTiles; })()`, {
    ...h.sandbox, locals: h,
  });
  fn();
  const afterFirst = h.writes.length;
  const firstPass = h.writes.slice(0, afterFirst);
  fn();
  const secondPass = h.writes.slice(afterFirst);
  return { first: afterFirst, secondPass: secondPass.length, writes: firstPass, allWrites: h.writes, emitted: h.sandbox.window.__emitted };
}

test("a second sync with nothing changed writes nothing", () => {
  const { secondPass, allWrites } = twoPasses();
  assert.equal(secondPass, 0, "a no-op pass wrote " + secondPass + " attributes: " + JSON.stringify(allWrites));
});

test("the first pass still writes the three attributes the feature probe counted", () => {
  const { writes } = twoPasses();
  const names = writes.filter((entry) => entry.startsWith("dataset.")).map((entry) => entry.split("=")[0]);
  for (const name of ["dataset.loaded", "dataset.active", "dataset.tabLoaded"]) {
    assert.ok(names.includes(name), name + " is written; saw " + JSON.stringify([...new Set(names)]));
  }
  // No stray attribute: the fix must not add a fourth counter.
  assert.deepEqual([...new Set(names)].sort(), ["dataset.active", "dataset.loaded", "dataset.tabLoaded"]);
});

test("a tile whose values are already correct is the case the fix must make free", () => {
  // The measurement the fix has to move: two passes, nothing changed, 2× the writes. Recorded as a number so a later
  // read of this file can say "0" and mean it.
  const { first, secondPass } = twoPasses();
  assert.ok(first > 0);
  assert.equal(secondPass, 0, "the pass after an identical one must cost nothing");
});

test("the three dataset writers compare before writing, and `title` still does too", () => {
  const body = functionBody();
  // One guarded loop over the three names, instead of three unguarded assignments. The guard is what this asserts;
  // the body of the `if` gained a `tilesChanged` flag in 16.4, so the pattern stops at the assignment.
  // The braces are optional here on purpose: this asserts the GUARD, not where a flag sits inside it.
  assert.match(body, /if \(tile\.dataset\[key\] !== summary\[key\]\)\s*\{?\s*\n?\s*tile\.dataset\[key\] = summary\[key\];/);
  for (const bare of [/\btile\.dataset\.active =\s*\n/, /\btile\.dataset\.loaded = /, /\btile\.dataset\.tabLoaded = /])
    assert.doesNotMatch(body, bare, "an unguarded write came back: " + String(bare));
  // And the contrast that makes it a bug rather than a style: three lines above, `title` IS compared.
  assert.match(body, /if \(tile\.title !== title\)/);
});

// ---- 16.4: the two writers the probe named, and the wake-up event ----------------
test("the launcher attribute is written only when its value differs (16.4)", () => {
  const body = functionBody();
  assert.match(body, /const launcher = tab\.getAttribute\("bgalazka-tab-panel-launcher"\);/,
    "the attribute is read before it is written");
  assert.match(body, /if \(!essential && launcher !== "true"\)/);
  assert.match(body, /else if \(essential && launcher !== null\)/);
  // The unguarded pair cannot come back.
  assert.doesNotMatch(body, /if \(!essential\)\s*\n\s*tab\.setAttribute\("bgalazka-tab-panel-launcher"/,
    "the unconditional setAttribute is gone");
});

test("the icon-host class token is compared before it is added (16.4)", () => {
  const body = functionBody();
  assert.match(body, /if \(iconHost && !iconHost\.classList\.contains\("bgalazka-panel-icon-host"\)\)/);
  assert.doesNotMatch(body, /\n\s*iconHost\?\.classList\.add\("bgalazka-panel-icon-host"\);\n\s*if \(!essential\)/,
    "the unconditional classList.add is gone");
});

test("a pass that changed nothing announces nothing, and a real change still does (16.4)", () => {
  const { emitted } = twoPasses();
  assert.equal(emitted.length, 1, "two identical passes produce one change event, not two: " + emitted.length);
  // Both passes ran; only the first wrote, so only the first may announce. The event is what
  // `ZentralPanels.uc.js:3807` answers with `retryPanelTask("startup-panel")`.
  const body = functionBody();
  assert.match(body, /if \(tilesChanged\)\s*\n\s*window\.dispatchEvent\(\s*\n\s*new CustomEvent\("zentral-essential-tiles-changed"\),/);
});

console.log(`\ncorner-tiles-noop-writes (${passed} passed)`);
