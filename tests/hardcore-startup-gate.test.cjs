"use strict";
/* P4 — the runtime side of Hardcore Performance Mode.
 *
 * The runtime cannot boot in a test, so the pieces that decide what an inert window loads are cut out of the real
 * loader/ZentralRuntime.js and run against small fakes (the same technique tests/sidebar-layout-budget.test.cjs uses):
 *   - the startup level reader and the `enabled` gate;
 *   - the stylesheet availability rule (`ownerStylesAvailable`, `loadCSS`, `syncOwnerStyles`);
 *   - `suspend` / `resume` / `setAvailable` on the runtime object;
 *   - the protected-module set and the boot wiring.
 * The catalog is evaluated for real. A cut that no longer finds its markers fails loudly instead of testing nothing.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const SOURCE = fs.readFileSync(path.join(ROOT, "loader/ZentralRuntime.js"), "utf8");
const CATALOG = fs.readFileSync(path.join(ROOT, "loader/ZentralCatalog.js"), "utf8");
const PREF = "zen.workspace.zentral.modules.";
// The catalog is evaluated in its own vm realm: compare plain data.
const plain = (value) => JSON.parse(JSON.stringify(value));

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log("ok -", name);
};

function cut(startMarker, endMarker) {
  const from = SOURCE.indexOf(startMarker);
  assert.ok(from >= 0, "the runtime no longer has: " + startMarker);
  const to = SOURCE.indexOf(endMarker, from + startMarker.length);
  assert.ok(to > from, "the runtime no longer has: " + endMarker);
  return SOURCE.slice(from, to);
}

/* ------------------------------------------------------------------ startup level */
const STARTUP_LEVEL = cut('  const HARDCORE_PREF = "', "\n  // Catalog entries that start whatever the level is");
const readStartupLevel = (raw) =>
  new Function("getPref", STARTUP_LEVEL + "\nreturn hardcoreStartupLevel;")(() => raw);

test("the startup level is read once from the preference: only 3 is read here, and level 0 does not start inert", () => {
  // This gate answers one question at startup ("did this window start with Zentral off?"), so 3 is the only level it
  // keeps; 0-2 are live levels the feature applies. Level 0 matters here for a cost reason: it must stay a level
  // that is cheap to reach, never a reason to skip loading.
  for (const [raw, expected] of [
    ["0", 0],
    [1, 1],
    [2, 2],
    [3, 3],
    [0, 0],
    [4, 0],
    [-1, 0],
    [2.5, 0],
    ["2", 2],
    ["3", 3],
    ["", 0],
    ["x", 0],
    [true, 0],
    [false, 0],
    [null, 0],
    [undefined, 0],
    [NaN, 0],
  ])
    assert.equal(readStartupLevel(raw), expected, `preference ${JSON.stringify(raw)}`);
  assert.match(STARTUP_LEVEL, /zen\.workspace\.zentral\.hardcore_level/);
});

/* ------------------------------------------------------------------ enabled */
const ENABLED = cut("  const enabled = (id) =>", "\n  const emit = () =>");
const makeEnabled = ({
  alwaysOn = new Set(["perf-harness", "hardcore"]),
  startupInert = false,
  settingsSupport = true,
  protectedModules = new Set(["apps", "panels"]),
  unsafe = false,
  prefs = {},
} = {}) =>
  new Function(
    "alwaysOn",
    "startupInert",
    "settingsSupport",
    "protectedModules",
    "unsafeCoreDisabled",
    "getPref",
    "PREF",
    ENABLED + "\nreturn enabled;",
  )(
    alwaysOn,
    startupInert,
    settingsSupport,
    protectedModules,
    () => unsafe,
    (key, fallback) => (key in prefs ? prefs[key] : fallback),
    PREF,
  );

test("a normal window is unchanged: protected modules stay on, the others follow their switch", () => {
  const enabled = makeEnabled({ prefs: { [PREF + "notes.enabled"]: false } });
  assert.equal(enabled("hardcore"), true, "the mode is always on");
  assert.equal(enabled("perf-harness"), true, "and so is the measurement harness");
  assert.equal(enabled("apps"), true, "a protected module ignores its switch");
  assert.equal(enabled("panels"), true);
  assert.equal(enabled("notes"), false, "an ordinary module follows its switch");
  assert.equal(enabled("rss"), true, "and defaults to on");
  assert.equal(enabled("extension-settings"), true);
  assert.equal(makeEnabled({ settingsSupport: false })("extension-settings"), false);
  const unsafe = makeEnabled({ unsafe: true, prefs: { [PREF + "apps.enabled"]: false } });
  assert.equal(unsafe("apps"), false, "allow_unsafe_core_disable still wins over protection");
});

test("an inert window starts every feature off, except the ones the catalog marks alwaysOn", () => {
  const enabled = makeEnabled({ startupInert: true });
  for (const id of ["apps", "panels", "geometry", "corner-panels", "panel-toolbar", "browser-integrations", "panel-styles", "notes", "rss", "widgets", "video", "boost", "startup", "logger", "extension-settings", "addon-x"])
    assert.equal(enabled(id), false, id + " must not start in an inert window");
  assert.equal(enabled("hardcore"), true);
  assert.equal(enabled("perf-harness"), true, "the harness has to be there in a window where everything else is off");
  const bare = makeEnabled({ startupInert: true, alwaysOn: new Set() });
  assert.equal(bare("hardcore"), false, "without the catalog flag even the mode is off");
  assert.equal(bare("perf-harness"), false);
});

test("the protected set gained exactly the mode and the harness, and the catalog marks both alwaysOn, the mode last", () => {
  const set = new Function(cut("  const protectedModules = new Set([", "\n  const protectedCSS = new Set([") + "\nreturn protectedModules;")();
  assert.deepEqual([...set].sort(), ["apps", "browser-integrations", "corner-panels", "geometry", "hardcore", "panel-styles", "panel-toolbar", "panels", "perf-harness"]);
  assert.match(SOURCE, /for \(const item of MANIFEST\) if \(item\.alwaysOn\) alwaysOn\.add\(item\.id\);/);

  const definitions = {};
  const w = { ZentralModuleLoader: { define: (name, factory) => (definitions[name] = factory) } };
  vm.runInNewContext(CATALOG, { window: w }, { filename: "ZentralCatalog.js" });
  const { MANIFEST, CSS_MANIFEST } = definitions.catalog();
  assert.equal(MANIFEST.at(-1).id, "hardcore", "it activates after everything else, so its sheet is loaded last");
  assert.equal(MANIFEST.at(-1).alwaysOn, true);
  assert.equal(MANIFEST.at(-1).file, "extension/performance/ZentralHardcore.uc.js");
  assert.ok(fs.existsSync(path.join(ROOT, MANIFEST.at(-1).file)));
  assert.deepEqual(plain(MANIFEST.filter((item) => item.alwaysOn).map((item) => item.id)), ["perf-harness", "hardcore"]);
  // The harness is before the mode: the mode's effects sheet must stay the last user sheet in the window.
  const harness = MANIFEST.find((item) => item.id === "perf-harness");
  assert.equal(harness.file, "extension/performance/ZentralPerfHarness.uc.js");
  assert.equal(harness.alwaysOn, true);
  assert.equal(harness.part, undefined);
  assert.ok(fs.existsSync(path.join(ROOT, harness.file)));
  assert.equal(MANIFEST.indexOf(harness), MANIFEST.length - 2);
  assert.equal(CSS_MANIFEST.some((item) => item.owners?.includes("perf-harness")), false, "the harness owns no stylesheet");
  const sheet = CSS_MANIFEST.find((item) => item.id === "Hardcore");
  assert.deepEqual(plain({ file: sheet.file, owners: sheet.owners }), { file: "extension/performance/ZentralHardcore.css", owners: ["hardcore"] });
  assert.equal(CSS_MANIFEST.some((item) => item.file.includes("HardcoreEffects")), false, "the effects sheet is loaded and removed by the mode itself");
});

/* ------------------------------------------------------------------ stylesheets */
const STYLES = cut("  function ownerStylesAvailable(owners) {", "\n  // Resume features when an initially disabled base engine becomes available.");
function makeStyles({ startupInert = false, alwaysOn = new Set(["hardcore"]), records = new Map(), availability = new Map(), shell = false, cssPrefs = {} } = {}) {
  const styles = new Map();
  const calls = [];
  const disposers = [];
  const window = {
    windowUtils: {
      USER_SHEET: 1,
      loadSheet: (uri, type) => calls.push(["load", uri.spec, type]),
      removeSheet: (uri, type) => calls.push(["remove", uri.spec, type]),
    },
  };
  const api = new Function(
    "startupInert",
    "alwaysOn",
    "availability",
    "records",
    "moduleLoader",
    "protectedCSS",
    "unsafeCoreDisabled",
    "stopped",
    "getPref",
    "PREF",
    "ROOT",
    "window",
    "Services",
    "disposers",
    "styles",
    "console",
    STYLES + "\nreturn { loadCSS, syncOwnerStyles, ownerStylesAvailable };",
  )(
    startupInert,
    alwaysOn,
    availability,
    records,
    { has: (id) => id === "settings-shell" && shell },
    new Set(["Base"]),
    () => false,
    false,
    (key, fallback) => (key in cssPrefs ? cssPrefs[key] : fallback),
    PREF,
    "chrome://test/",
    window,
    { io: { newURI: (spec) => ({ spec }) } },
    disposers,
    styles,
    { warn() {}, error() {} },
  );
  return { ...api, styles, calls, disposers };
}
const row = (state) => ({ state });

test("a normal window loads a sheet while one of its owners is available", async () => {
  const world = makeStyles({ records: new Map([["notes", row("active")], ["rss", row("disabled")]]) });
  await world.loadCSS({ id: "Notes", file: "a.css", owners: ["notes"] });
  await world.loadCSS({ id: "Rss", file: "b.css", owners: ["rss"] });
  await world.loadCSS({ id: "Appearance", file: "c.css", owners: [] });
  await world.loadCSS({ id: "Settings", file: "d.css", owners: ["settings"] });
  assert.deepEqual([...world.styles.values()].map((r) => r.state), ["loaded", "blocked", "loaded", "blocked"]);
  assert.equal(world.styles.get("Rss").reason, "Owner source unavailable or disabled");
  assert.deepEqual(world.calls, [["load", "chrome://test/a.css", 1], ["load", "chrome://test/c.css", 1]]);
  assert.equal(world.disposers.length, 2, "every loaded sheet is removed when the runtime is destroyed");

  const dormant = makeStyles({ records: new Map([["notes", row("dormant")]]) });
  await dormant.loadCSS({ id: "Notes", file: "a.css", owners: ["notes"] });
  assert.equal(dormant.styles.get("Notes").state, "loaded", "a dormant owner keeps its sheet");
  const unavailable = makeStyles({ records: new Map([["notes", row("active")]]), availability: new Map([["notes", false]]) });
  await unavailable.loadCSS({ id: "Notes", file: "a.css", owners: ["notes"] });
  assert.equal(unavailable.styles.get("Notes").state, "blocked");
  const shell = makeStyles({ shell: true });
  await shell.loadCSS({ id: "Settings", file: "d.css", owners: ["settings"] });
  assert.equal(shell.styles.get("Settings").state, "loaded");
  const off = makeStyles({ records: new Map([["notes", row("active")]]), cssPrefs: { [PREF + "css.Notes.enabled"]: false } });
  await off.loadCSS({ id: "Notes", file: "a.css", owners: ["notes"] });
  assert.equal(off.styles.get("Notes").state, "disabled", "the CSS switch still applies");
});

test("an inert window loads only what an always-on feature owns", async () => {
  const world = makeStyles({
    startupInert: true,
    shell: true,
    records: new Map([["hardcore", row("registered")], ["notes", row("active")], ["panels", row("active")]]),
  });
  await world.loadCSS({ id: "Hardcore", file: "extension/performance/ZentralHardcore.css", owners: ["hardcore"] });
  await world.loadCSS({ id: "Notes", file: "a.css", owners: ["notes"] });
  await world.loadCSS({ id: "Panels", file: "b.css", owners: ["panels"] });
  await world.loadCSS({ id: "Appearance", file: "c.css", owners: [] });
  await world.loadCSS({ id: "Settings", file: "d.css", owners: ["settings"] });
  await world.loadCSS({ id: "Both", file: "e.css", owners: ["notes", "hardcore"] });
  assert.deepEqual([...world.styles.values()].map((r) => r.state), ["loaded", "blocked", "blocked", "blocked", "blocked", "loaded"]);
  for (const id of ["Notes", "Panels", "Appearance", "Settings"])
    assert.equal(world.styles.get(id).reason, "Hardcore level 3: Zentral is switched off in this window");
  assert.deepEqual(world.calls.map((call) => call[1]), ["chrome://test/extension/performance/ZentralHardcore.css", "chrome://test/e.css"]);
  assert.equal(world.ownerStylesAvailable([]), false);
  assert.equal(world.ownerStylesAvailable(["hardcore"]), true);
  assert.equal(world.ownerStylesAvailable(["notes", "hardcore"]), true);
});

test("an owner toggling loads or removes its sheet, and an inert window never reloads a switched-off owner's", async () => {
  const records = new Map([["notes", row("disabled")]]);
  const world = makeStyles({ records });
  await world.loadCSS({ id: "Notes", file: "a.css", owners: ["notes"] });
  assert.equal(world.styles.get("Notes").state, "blocked");
  records.set("notes", row("active"));
  world.syncOwnerStyles("notes");
  await Promise.resolve();
  assert.equal(world.styles.get("Notes").state, "loaded");
  records.set("notes", row("disabled"));
  world.syncOwnerStyles("notes");
  assert.equal(world.styles.get("Notes").state, "blocked");
  assert.deepEqual(world.calls.map((call) => call[0]), ["load", "remove"]);

  const inertRecords = new Map([["notes", row("disabled")], ["hardcore", row("registered")]]);
  const inert = makeStyles({ startupInert: true, records: inertRecords });
  await inert.loadCSS({ id: "Notes", file: "a.css", owners: ["notes"] });
  await inert.loadCSS({ id: "Hardcore", file: "h.css", owners: ["hardcore"] });
  inertRecords.set("notes", row("active")); // cannot happen in an inert window, but the rule must hold anyway
  inert.syncOwnerStyles("notes");
  await Promise.resolve();
  assert.equal(inert.styles.get("Notes").state, "blocked");
  assert.equal(inert.calls.filter((call) => call[0] === "load").length, 1, "only the button's sheet was ever loaded");
});

/* ------------------------------------------------------------------ suspend / resume */
const METHODS = cut("    suspend(id) {", "    failFeature(id, error) {");
// `suspend` now resets a coordinator's parts (OW-145), so this cut needs that helper and the world it reads. Passed as
// real arguments in the same order the runtime has them; a missing marker fails the cut loudly above.
const PARTS_RESET = cut("  function resetPartsOf(coordinator) {", "\n  const fail = ");
function makeRegistry({ records = new Map(), scopes = new Map(), availability = new Map(), enabled = () => true, activationReady = true, ready = true } = {}) {
  const events = [];
  const registry = new Function(
    "records",
    "featureScopes",
    "availability",
    "enabled",
    "activationReady",
    "activateReady",
    "ready",
    "syncOwnerStyles",
    "emit",
    "console",
    "parts",
    "MANIFEST",
    PARTS_RESET + "\nreturn {" + METHODS + "};",
  )(
    records,
    scopes,
    availability,
    enabled,
    activationReady,
    () => events.push("activate"),
    ready,
    (id) => events.push("styles:" + id),
    () => events.push("emit"),
    { warn: (...args) => events.push("warn:" + args[1]) },
    new Map(),
    [],
  );
  return { registry, events };
}
const feature = (id, state, extra = {}) => ({ id, state, ...extra });
const destroyedScope = (log) => ({ destroy: () => log.push("destroy") });

test("suspend ends a running feature: its scope is destroyed, it is marked unavailable and held", () => {
  const log = [];
  const records = new Map([["notes", feature("notes", "active")]]);
  const scopes = new Map([["notes", destroyedScope(log)]]);
  const availability = new Map([["notes", true]]);
  const { registry, events } = makeRegistry({ records, scopes, availability });
  assert.equal(registry.suspend("notes"), true);
  assert.deepEqual(log, ["destroy"]);
  assert.equal(scopes.has("notes"), false);
  assert.equal(availability.get("notes"), false);
  assert.equal(records.get("notes").state, "suspended");
  assert.equal(records.get("notes").reason, "Held by Hardcore Performance Mode");
  assert.deepEqual(events, ["styles:notes", "emit"]);
  assert.equal(registry.suspend("notes"), false, "already held");
  assert.equal(registry.suspend("unknown"), false);
  assert.deepEqual(log, ["destroy"]);
});

test("suspend refuses everything that is not a running whole feature", () => {
  const log = [];
  const records = new Map([
    ["registered", feature("registered", "registered")],
    ["disabled", feature("disabled", "disabled")],
    ["failed", feature("failed", "failed")],
    ["blocked", feature("blocked", "blocked")],
    ["part", feature("part", "active", { part: true })],
    ["dormant", feature("dormant", "dormant")],
  ]);
  const scopes = new Map([...records.keys()].map((id) => [id, destroyedScope(log)]));
  const { registry } = makeRegistry({ records, scopes });
  for (const id of ["registered", "disabled", "failed", "blocked", "part"]) assert.equal(registry.suspend(id), false, id);
  assert.deepEqual(log, []);
  assert.equal(registry.suspend("dormant"), true, "a dormant feature has a scope to end as well");
  assert.deepEqual(log, ["destroy"]);
});

test("a scope that throws while it is being destroyed still leaves the feature held", () => {
  const records = new Map([["notes", feature("notes", "active")]]);
  const scopes = new Map([["notes", { destroy: () => { throw new Error("boom"); } }]]);
  const { registry, events } = makeRegistry({ records, scopes });
  assert.equal(registry.suspend("notes"), true);
  assert.equal(records.get("notes").state, "suspended");
  assert.ok(events.some((event) => event.startsWith("warn:notes")));
});

test("resume puts a held feature back through the normal activation pass", () => {
  const records = new Map([["notes", feature("notes", "suspended", { reason: "Held by Hardcore Performance Mode" })]]);
  const availability = new Map([["notes", false]]);
  const { registry, events } = makeRegistry({ records, availability });
  assert.equal(registry.resume("notes"), true);
  assert.equal(availability.get("notes"), true);
  assert.equal(records.get("notes").state, "registered");
  assert.equal(records.get("notes").reason, undefined);
  assert.deepEqual(events, ["styles:notes", "activate", "emit"]);
  assert.equal(registry.resume("notes"), false, "not held any more");
  assert.equal(registry.resume("unknown"), false);
});

test("resume respects the module switch and the activation stage", () => {
  const switchedOff = new Map([["notes", feature("notes", "suspended")]]);
  const world = makeRegistry({ records: switchedOff, enabled: () => false });
  assert.equal(world.registry.resume("notes"), true);
  assert.equal(switchedOff.get("notes").state, "disabled");
  assert.equal(switchedOff.get("notes").reason, "Module switch is off");
  assert.deepEqual(world.events, ["styles:notes", "emit"], "a switched-off module is not activated");

  const early = new Map([["notes", feature("notes", "suspended")]]);
  const beforeReady = makeRegistry({ records: early, activationReady: false });
  assert.equal(beforeReady.registry.resume("notes"), true);
  assert.equal(early.get("notes").state, "registered");
  assert.deepEqual(beforeReady.events, ["styles:notes", "emit"]);
});

test("retry recovers a feature whose init threw, and touches nothing else", () => {
  // The owner's console log: `panels.init()` threw (`ctx.periodicFallbackPollingEnabled is not a function`), the row
  // went `failed`, and `resume` refuses a row that is not suspended, so the feature stayed dead until a restart.
  const records = new Map([
    ["panels", feature("panels", "failed", { error: "ctx.periodicFallbackPollingEnabled is not a function" })],
    ["notes", feature("notes", "active")],
    ["rss", feature("rss", "suspended")],
    ["part", feature("part", "failed", { part: true })],
  ]);
  const availability = new Map([["panels", true]]);
  const { registry, events } = makeRegistry({ records, availability });
  assert.equal(registry.retry("panels"), true);
  assert.equal(records.get("panels").state, "registered", "a failed row is re-armed for the activation pass");
  assert.equal(records.get("panels").error, undefined, "the old error is not left on the row");
  assert.deepEqual(events, ["styles:panels", "activate", "emit"]);
  for (const id of ["notes", "rss", "part"]) assert.equal(registry.retry(id), false, id + " is not failed, so it is left alone");
  assert.equal(records.get("notes").state, "active");
  assert.equal(records.get("rss").state, "suspended");
  assert.equal(registry.retry("unknown"), false);
});

test("retry also frees a blocked row, because one failure parks every feature that required it", () => {
  // The owner's run: `panels` went failed, so the activation sweep blocked `panel-enhancements` (it requires panels)
  // and both rows stayed dead for the whole session.
  const records = new Map([
    ["panel-enhancements", feature("panel-enhancements", "blocked", { reason: "panels" })],
  ]);
  const { registry, events } = makeRegistry({ records });
  assert.equal(registry.retry("panel-enhancements"), true);
  assert.equal(records.get("panel-enhancements").state, "registered");
  assert.equal(records.get("panel-enhancements").reason, "Retried");
  assert.deepEqual(events, ["styles:panel-enhancements", "activate", "emit"]);
  // ...but a suspended row is still `resume`'s business, not `retry`'s.
  records.set("rss", feature("rss", "suspended"));
  assert.equal(registry.retry("rss"), false);
  assert.equal(records.get("rss").state, "suspended");
});

test("retry respects the module switch, like resume", () => {
  const records = new Map([["panels", feature("panels", "failed")]]);
  const world = makeRegistry({ records, enabled: () => false });
  assert.equal(world.registry.retry("panels"), true);
  assert.equal(records.get("panels").state, "disabled", "a switch turned off meanwhile wins");
  assert.equal(records.get("panels").reason, "Module switch is off");
  assert.deepEqual(world.events, ["styles:panels", "emit"], "and nothing is activated");
});

test("retry respects the activation stage, like resume", () => {
  const records = new Map([["panels", feature("panels", "failed")]]);
  const early = makeRegistry({ records, activationReady: false });
  assert.equal(early.registry.retry("panels"), true);
  assert.equal(records.get("panels").state, "registered");
  assert.deepEqual(early.events, ["styles:panels", "emit"], "nothing is activated before the activation stage");
});

test("setAvailable keeps its meaning next to suspend and resume", () => {
  const records = new Map([["notes", feature("notes", "active")], ["rss", feature("rss", "active")]]);
  const availability = new Map();
  const { registry } = makeRegistry({ records, availability });
  registry.setAvailable("notes", false);
  assert.equal(records.get("notes").state, "dormant");
  assert.equal(availability.get("notes"), false);
  registry.setAvailable("notes", true);
  assert.equal(records.get("notes").state, "active");
  registry.suspend("rss");
  registry.setAvailable("rss", true);
  assert.equal(records.get("rss").state, "suspended", "availability alone does not undo a hold");
  registry.setAvailable("unknown", false);
});

/* ------------------------------------------------------------------ optional parts and blocked reasons */
// `runPart` reads `enabled`/`MANIFEST`/`records`/`parts` from its closure, so it is cut out with those stand-ins.
const RUN_PART = cut("    runPart(id) {", "\n    // Widened range of a numeric setting");
const runPartWith = ({ optional, hasIterator = true, enabled = true }) => {
  const records = new Map([["panel-enhancements", feature("panel-enhancements", "registered")]]);
  const parts = new Map([["panel-enhancements", hasIterator ? { iterator: [1] } : { iterator: null }]]);
  const fn = new Function(
    "records", "parts", "MANIFEST", "enabled", "runPartBody",
    "return {" + RUN_PART + "};",
  )(records, parts, [{ id: "panel-enhancements", optional }], () => enabled, RUN_PART);
  return { runPart: fn.runPart, records };
};

test("an optional part with no source is blocked, never thrown, and an active one is left alone", () => {
  // The throw used to run for an optional part too (`optional` was only checked after it), so `Blocked` was dead code.
  const missing = runPartWith({ optional: true, hasIterator: false });
  assert.equal(missing.runPart("panel-enhancements"), undefined, "no throw");
  assert.equal(missing.records.get("panel-enhancements").state, "blocked");
  assert.equal(missing.records.get("panel-enhancements").reason, "Optional source unavailable");
  const required = runPartWith({ optional: false, hasIterator: false });
  assert.throws(() => required.runPart("panel-enhancements"), /Panel phase was not prepared/, "a required part still fails loudly");
  const running = runPartWith({ optional: true });
  running.records.get("panel-enhancements").state = "active";
  running.runPart("panel-enhancements");
  assert.equal(running.records.get("panel-enhancements").state, "active", "a running part is not touched");
  const off = runPartWith({ optional: true, enabled: false });
  off.runPart("panel-enhancements");
  assert.equal(off.records.get("panel-enhancements").state, "disabled");
});

test("a blocked row names its unmet dependency, and the failure behind it", () => {
  const SWEEP = cut("      for (const r of records.values())\n        if (r.state === \"registered\" || r.state === \"blocked\") {", "\n    } finally {");
  // The rule itself lives in one predicate now, shared with the activation loop, so the test runs the real one
  // instead of a second copy that can drift from it.
  const PREDICATE = cut("  const STARTABLE_SOURCE_STATES = ", "  function activateReady() {");
  const sweep = (rows) => {
    const records = new Map(rows.map((row) => [row.id, row]));
    const MANIFEST = rows.filter((row) => row.part).map((row) => ({ id: row.id, part: true }));
    new Function("records", "MANIFEST", "return (() => {" + PREDICATE + "\n" + SWEEP + "})();")(records, MANIFEST);
    return records;
  };
  const blocked = sweep([
    { id: "panels", state: "failed", error: "TypeError: ctx.periodicFallbackPollingEnabled is not a function\n  at init" },
    { id: "panel-enhancements", state: "registered", requires: ["panels"] },
    { id: "geometry", part: true, state: "active" },
  ]);
  const reason = blocked.get("panel-enhancements").reason;
  assert.match(reason, /^panels=failed/, "the unmet dependency is named first, with its own state");
  assert.match(reason, /panels failed: TypeError: ctx\.periodicFallbackPollingEnabled is not a function/, "and the first line of the error behind it");
  // The owner's `panels` row listed all six sources and named nothing: each one now carries its state.
  const panels = sweep([
    { id: "panels", state: "blocked", sources: ["geometry", "panel-toolbar", "panel-styles"] },
    // (panel-styles has no row at all: that is the only kind of source that can stop a coordinator.)
    { id: "geometry", part: true, state: "active" },
    { id: "panel-toolbar", part: true, state: "blocked" },
  ]);
  // A `blocked` part is startable (its coordinator resumes it), so only the one with no source at all is named.
  assert.equal(panels.get("panels").reason, "panel-styles=missing",
    "only the sources that cannot start are listed, each with its state");
  assert.doesNotMatch(reason, /\n/, "the stack is not pasted into the reason");
  // THE DEADLOCK (owner's run, 2026-12-03): `panels` was blocked in every pass with all six of its sources
  // `stopped`, and `panel-enhancements` was parked behind it. A source is a part of the coordinator itself, armed by
  // `panels.init()` via `runPart`, so demanding it `active` first blocks the only thing that can activate it — and
  // every real start begins with those parts `stopped`. The gate is `unmetDependencies`, run here for real.
  const gate = (rows, id) => {
    const records = new Map(rows.map((row) => [row.id, row]));
    const MANIFEST = rows.filter((row) => row.part).map((row) => ({ id: row.id, part: true }));
    return new Function("records", "MANIFEST", "return (() => {" + PREDICATE + "\nreturn unmetDependencies;})();")(
      records,
      MANIFEST,
    )(records.get(id) || { requires: [id] });
  };
  const parts = ["geometry", "corner-panels", "panel-toolbar", "extension-settings", "browser-integrations", "panel-styles"];
  const fresh = [
    { id: "panels", state: "registered", requires: ["apps", "base-bridge"], sources: parts },
    { id: "apps", state: "active" },
    { id: "base-bridge", state: "active" },
    ...parts.map((id) => ({ id, part: true, state: "stopped" })),
  ];
  assert.deepEqual(gate(fresh, "panels"), [],
    "a coordinator is never held back by parts that only it can activate");
  // A dead or absent part is a different matter: that is a real fault, and it is named.
  const dead = fresh.map((row) => (row.id === "geometry" ? { id: "geometry", part: true, state: "failed" } : row))
    .filter((row) => row.id !== "panel-styles");
  assert.deepEqual(gate(dead, "panels"), ["geometry", "panel-styles"], "a failed part and a missing one both count");
  const swept = sweep([
    { id: "panels", state: "registered", requires: ["apps"], sources: ["geometry"] },
    { id: "apps", state: "active" },
    { id: "geometry", part: true, state: "failed", error: "TypeError: boom\n at geometry" },
    { id: "panel-enhancements", state: "registered", requires: ["panels"] },
  ]);
  assert.equal(swept.get("panels").reason, "geometry=failed — geometry failed: TypeError: boom",
    "and the report behind it names the part and its error");
  assert.equal(swept.get("panel-enhancements").reason, "panels=blocked", "what requires it says so precisely");
  const cycle = sweep([{ id: "a", state: "registered", requires: [] }]);
  assert.equal(cycle.get("a").reason, "Dependency cycle", "a row with no unmet dependency keeps the old wording");
});

/* ------------------------------------------------------------------ wiring */
test("the boot sequence leaves an inert window with the mode only", () => {
  assert.match(SOURCE, /const settingsSupport = catalogSettingsSupport && !startupInert;/);
  assert.match(SOURCE, /moduleLoader\.diagnosticsOnly = !settingsSupport;/);
  assert.match(SOURCE, /if \(!startupInert\) \{\s*const arcSidebarObserver = \{ observe: syncArcSidebar \};/);
  assert.match(SOURCE, /if \(!startupInert\) syncArcSidebar\(\);/);
  assert.match(SOURCE, /if \(!startupInert\) startNumericPrefSync\(\);/);
  assert.match(SOURCE, /if \(!startupInert\) installSidebarLayoutTracking\(\);/);
  assert.match(SOURCE, /hardcore: Object\.freeze\(\{ pref: HARDCORE_PREF, startupLevel: hardcoreStartupLevel \}\)/);
  assert.match(SOURCE, /state: enabled\(m\.id\) \? "pending" : "disabled",\s*\n\s*enabledAtStart: enabled\(m\.id\),/);
  assert.match(SOURCE, /if \(!r\.enabledAtStart\) continue;/, "a disabled feature's source is never loaded");
  // The order matters: nothing else in the boot path may run before the gate is computed.
  assert.ok(SOURCE.indexOf("const startupInert = hardcoreStartupLevel === 3;") < SOURCE.indexOf("const unsafeCorePref ="));
});

console.log(`\nhardcore-startup-gate (${passed} passed)`);
