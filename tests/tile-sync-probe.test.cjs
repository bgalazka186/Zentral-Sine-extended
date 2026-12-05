"use strict";
/* tools/console/tile-sync-probe.js — the probe that answers TODO 14.1/14.8 ("who writes these attributes while the
 * feature that owns them is suspended?"), replayed against a fake window so it cannot be a probe that lies.
 *
 * The properties that matter, and why each is here:
 *   - it wraps the two doors the module actually calls, counts them, names the caller from the stack, and **puts them
 *     back** — a probe that leaves the window's functions replaced is a probe that changed the thing it measured;
 *   - it counts a write to an attribute even when the value is the one it already had, because that is exactly the
 *     "compared first?" question the 2026-12-05 run raised;
 *   - it distinguishes "the door is called" from "the body writes", because those two fixes are in different files;
 *   - it writes no preference and no file.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const src = fs.readFileSync(path.join(__dirname, "..", "tools", "console", "tile-sync-probe.js"), "utf8");

let passed = 0;
const test = async (name, fn) => { await fn(); passed++; console.log("ok -", name); };

/** A window with the two doors on the panel context, N tiles, and a controllable number of calls. */
function world({ callTileSync = 0, callCornerTiles = 0, writes = 0, doorMissing = null } = {}) {
  const logs = [], clipboard = [];
  const tiles = [{ id: "tile-a", nodeName: "BUTTON", attrs: new Map([["data-loaded", "true"]]) },
    { id: "tile-b", nodeName: "BUTTON", attrs: new Map([["data-loaded", "false"]]) }];
  for (const tile of tiles) {
    tile.getAttribute = (name) => tile.attrs.get(name) ?? null;
    tile.setAttribute = (name, value) => tile.attrs.set(name, value);
  }
  const observers = [];
  class MutationObserverStub {
    constructor(callback) { this.callback = callback; this.records = []; observers.push(this); }
    observe() { this.observed = true; }
    disconnect() { this.observed = false; }
    // The probe is handed synthetic records by the test, exactly as Gecko would deliver them.
    deliver(list) { if (this.observed) this.callback(list); }
  }
  let tileSync = 0, cornerSync = 0;
  // One stable function per door, as the module holds them: a getter that built a new function per read would make the
  // "is it back to the original?" assertion meaningless.
  const stable = {
    requestTileSync: function requestTileSync(...args) { tileSync += 1; return true; },
    syncCornerTiles: function syncCornerTiles(...args) { cornerSync += 1; return true; },
  };
  const doorFor = (name) => (doorMissing === name ? undefined : stable[name]);
  const parts = {};
  Object.defineProperty(parts, "requestTileSync", { configurable: true, get: () => doorFor("requestTileSync") });
  Object.defineProperty(parts, "syncCornerTiles", { configurable: true, get: () => doorFor("syncCornerTiles") });
  const win = {
    performance: { now: () => Date.now() },
    setTimeout: (fn) => { setTimeout(fn, 0); return 1; },
    document: {
      getElementById: (id) => (id === "main-window" ? { nodeName: "window" } : null),
      documentElement: { nodeName: "html" },
    },
    MutationObserver: MutationObserverStub,
    navigator: { clipboard: { writeText: (text) => clipboard.push(text) } },
    ZentralRuntime: { panelContext: parts },
  };
  const scope = { Services: { wm: { getMostRecentWindow: () => win } }, console: { log: (...a) => logs.push(a.join(" ")) }, setTimeout, Promise, Date, Math, JSON, Object, String, Number, Error, Array };
  return { scope, parts, observers, logs, clipboard, calls: () => ({ tileSync, cornerSync }), tiles,
    plan: { callTileSync, callCornerTiles, writes } };
}

const run = async (w) => {
  const result = await vm.runInNewContext(src, w.scope);
  return result;
};

(async () => {
  await test("it parses as the expression a console evaluates, and returns a report", async () => {
    const body = src.slice(src.indexOf("(() => {")).trim();
    assert.ok(body.endsWith("})()"));
    assert.doesNotThrow(() => new Function("Services", "return " + body));
    const w = world();
    const result = await run(w);
    assert.match(result.report, /panel context: true/);
  });

  await test("it wraps both doors, counts them, and restores them", async () => {
    const w = world();
    const before = w.parts.requestTileSync;
    const result = await run(w);
    assert.match(result.report, /requestTileSync is a function: true/);
    assert.match(result.report, /wrapped: \{"requestTileSync":true,"syncCornerTiles":true\}/);
    // The two doors are back to the originals: the same function object the module had before the paste.
    assert.equal(w.parts.requestTileSync, before);
    // And the report says how many calls arrived, which in this fake is none (nothing called them).
    assert.match(result.report, /door calls: \{"total":0,"perSecond":0/);
    assert.match(result.report, /verdict: no door was called/);
  });

  await test("a counted call names its caller from the stack", async () => {
    const w = world();
    // The probe installs its wrappers synchronously, before its first await.
    const pending = run(w);
    function fromPanelMaintenance() { return w.parts.requestTileSync(0); }
    fromPanelMaintenance();
    const result = await pending;
    assert.match(result.report, /door calls: \{"total":1,"perSecond":[\d.]+,"requestTileSync":1,"syncCornerTiles":0\}/);
    assert.match(result.report, /1× requestTileSync ← /, result.report);
    assert.match(result.report, /fromPanelMaintenance/, "the caller is named: " + result.report);
  });

  await test("it counts a write of the value the attribute already had — the 14.1 question", async () => {
    const w = world();
    const pending = run(w);
    const observer = w.observers[0];
    // Ten writes of data-loaded, all to the value the tile already carries.
    observer.deliver(Array.from({ length: 10 }, () => ({
      attributeName: "data-loaded", oldValue: "true", target: w.tiles[0],
    })));
    const result = await pending;
    const line = result.report.split("\n").find((l) => l.startsWith("watched attributes:"));
    const parsed = JSON.parse(line.slice(line.indexOf(":") + 1));
    assert.equal(parsed["data-loaded"].count, 10);
    assert.equal(parsed["data-loaded"].writtenWithItsOwnValue, 10, "a no-op write is still a write");
    assert.match(result.report, /by target: \["10× tile-a @data-loaded"\]/);
  });

  await test("its verdict separates a frequently called door from a body that rewrites", async () => {
    // Case 1: the door is called and the attributes follow → the fix is the comparison.
    const busy = world();
    const first = run(busy);
    for (let i = 0; i < 5; i += 1) busy.parts.syncCornerTiles();
    busy.observers[0].deliver(Array.from({ length: 20 }, () => ({ attributeName: "data-loaded", oldValue: "true", target: busy.tiles[0] })));
    const r1 = await first;
    assert.match(r1.report, /verdict: the writes follow the door calls \(20 writes for 5 calls\)/, r1.report);

    // Case 2: the door is called but the attributes are not rewritten → the cost is inside the sync body.
    const quiet = world();
    const second = run(quiet);
    for (let i = 0; i < 5; i += 1) quiet.parts.syncCornerTiles();
    const r2 = await second;
    assert.match(r2.report, /verdict: the door is called \(5 times\) but data-loaded was written 0 times/, r2.report);
  });

  await test("a missing door is reported, not wrapped into existence", async () => {
    const w = world({ doorMissing: "syncCornerTiles" });
    const result = await run(w);
    assert.match(result.report, /syncCornerTiles is a function: false/);
    assert.match(result.report, /wrapped: \{"requestTileSync":true,"syncCornerTiles":false\}/);
  });

  await test("it writes no preference and no file, and copies its report once", async () => {
    assert.doesNotMatch(src, /setBoolPref|setIntPref|setStringPref|setCharPref/);
    assert.doesNotMatch(src, /writeFile|PathUtils|IOUtils/);
    const w = world();
    await run(w);
    assert.equal(w.clipboard.length, 1, "copied once, so the owner can paste it");
  });

  console.log(`\ntile-sync-probe (${passed} passed)`);
})();
