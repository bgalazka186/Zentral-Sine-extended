"use strict";
/* OW-145 — a resumed coordinator must actually restart its parts.
 *
 * The owner's feature probe printed `switched: suspended -> resumed (retried after being failed)` on every pass. The
 * retry is the probe rescuing the feature, and the comment in `retry()` already says why the rescue was needed once
 * before (`panels.init()` runs before a panel part has published its getters). This is a second, different cause, and
 * it is a real bug rather than a probe artefact: a feature that cannot resume is broken, because suspending is the
 * level-3 tier and the user's route back out of it is `resume`.
 *
 * What happened: `suspend()` destroys the feature scope, which runs the coordinator's cleanup list, so every part's
 * listeners and nodes are gone. But the parts' OWN bookkeeping survived — `runPart()` returns early for a record that
 * is still `active`, and `prepareParts()` skips a part that still has an iterator. A resumed coordinator therefore
 * asked to start parts that were "already running" while they had just been torn down, and the mismatch is what threw.
 * The failure path for `panels` already knew this (`registered` + `iterator = null`, with a comment saying exactly
 * why); `suspend` simply never did it.
 *
 * This file runs the real `suspend` out of loader/ZentralRuntime.js against a fake records/parts world, the same way
 * tests/hardcore-startup-gate.test.cjs runs the rest of the runtime.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const SOURCE = fs.readFileSync(path.join(ROOT, "loader/ZentralRuntime.js"), "utf8");

// The REAL catalog, evaluated the way the runtime's module loader evaluates it. This matters: the first version of
// this file used an invented manifest whose parts carried `requires: ["panels"]`, the fix matched on that, the test
// passed, and the fix did nothing at all in the browser — the real parts link to their coordinator through
// `contextDependencies` and set no `requires`. A test with a manifest of its own can only prove that the test agrees
// with itself.
const CATALOG = (() => {
  const defs = {};
  const sandbox = { window: { ZentralModuleLoader: { define: (name, fn) => (defs[name] = fn()) } } };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "loader/ZentralCatalog.js"), "utf8"), sandbox);
  assert.ok(defs.catalog?.MANIFEST, "the catalog no longer defines MANIFEST");
  return defs.catalog.MANIFEST;
})();
const PARTS = CATALOG.filter((m) => m.part).map((m) => m.id);

let passed = 0;
const test = (name, fn) => {
  try {
    fn();
    passed++;
    console.log("ok - " + name);
  } catch (error) {
    console.log("not ok - " + name);
    console.log((error && error.stack) || error);
    process.exitCode = 1;
  }
};

function cut(startMarker, endMarker) {
  const from = SOURCE.indexOf(startMarker);
  assert.ok(from >= 0, "the runtime no longer has: " + startMarker);
  const to = SOURCE.indexOf(endMarker, from + startMarker.length);
  assert.ok(to > from, "the runtime no longer has: " + endMarker);
  return SOURCE.slice(from, to);
}

const RESET = cut("  function resetPartsOf(coordinator) {", "\n  const fail = ");
const SUSPEND = cut("    suspend(id) {", "    resume(id) {");

// A world built from the real catalog, plus one whole feature the parts may depend on (`apps`) and one that is not a
// part at all (`notes`), so "does this touch the wrong things" can be answered.
function makeWorld({ states = {} } = {}) {
  const records = new Map();
  const parts = new Map();
  for (const entry of [...CATALOG.filter((m) => m.part), { id: "panels" }, { id: "notes" }, { id: "apps" }]) {
    // The runtime builds a record by spreading the manifest entry, so `part` is on the record too.
    records.set(entry.id, { ...entry, state: states[entry.id] || "active" });
    if (entry.part) parts.set(entry.id, { iterator: { halfRun: true } });
  }
  const scopes = new Map([["panels", { destroy() {} }]]);
  const runtime = new Function(
    "records",
    "parts",
    "MANIFEST",
    "featureScopes",
    "availability",
    "syncOwnerStyles",
    "emit",
    "console",
    RESET + "\nreturn {" + SUSPEND + "};",
  )(
    records,
    parts,
    CATALOG,
    scopes,
    new Map(),
    () => {},
    () => {},
    { warn: () => {} },
  );
  return { runtime, records, parts };
}

test("every real part of `panels` is re-runnable after a suspend", () => {
  const world = makeWorld();
  assert.equal(world.runtime.suspend("panels"), true);
  // ALL seven, from the real catalog: each names `panels` in its contextDependencies.
  assert.equal(PARTS.length, 7, "the catalog's panel parts");
  for (const id of PARTS) {
    assert.equal(world.records.get(id).state, "registered", id + " is back to registered");
    assert.equal(world.parts.get(id).iterator, null, id + " has no stale iterator");
  }
  assert.equal(world.records.get("panels").state, "suspended");
});

test("siblings in a dependency cycle do not block each other", () => {
  // `corner-panels` names `panel-toolbar`, which names `corner-panels`, and every one of them was just torn down.
  // Requiring an active sibling would skip all seven and bring back the bug, so this is asserted as a property of the
  // real catalog rather than assumed.
  const cyclic = PARTS.filter((id) => {
    const entry = CATALOG.find((m) => m.id === id);
    return (entry.contextDependencies || []).some((dep) => PARTS.includes(dep));
  });
  assert.ok(cyclic.length > 0, "the catalog really does have siblings naming each other");
  const world = makeWorld();
  world.runtime.suspend("panels");
  for (const id of cyclic) assert.equal(world.records.get(id).state, "registered", id + " still restarts");
});

test("the catalog is what links a part to its coordinator, not `requires`", () => {
  // The regression this file exists for: the reset was written against `requires`, which no panel part sets, so it
  // matched nothing. Pin the field that actually carries the link.
  for (const id of PARTS) {
    const entry = CATALOG.find((m) => m.id === id);
    assert.ok((entry.contextDependencies || []).includes("panels"), id + " names its coordinator");
    assert.equal(entry.requires, undefined, id + " still has no `requires` (that field is for whole features)");
  }
  assert.ok((CATALOG.find((m) => m.id === "panels").requires || []).includes("apps"), "panels itself requires apps");
});

test("a switched-off part stays switched off across a suspend", () => {
  const world = makeWorld({ states: { "corner-panels": "disabled" } });
  world.runtime.suspend("panels");
  assert.equal(world.records.get("corner-panels").state, "disabled", "the person's switch is not undone");
});

test("a part is never suspended on its own", () => {
  const world = makeWorld();
  assert.equal(world.runtime.suspend("corner-panels"), false, "parts are stopped by their coordinator");
  assert.equal(world.records.get("corner-panels").state, "active");
});

test("suspending an ordinary feature leaves the panel parts alone", () => {
  const world = makeWorld();
  assert.equal(world.records.get("geometry").state, "active", "the world starts with running parts");
  world.runtime.suspend("notes");
  assert.equal(world.records.get("notes").state, "suspended");
  for (const id of PARTS) assert.equal(world.records.get(id).state, "active", id + " is untouched by an unrelated suspend");
});

test("the reset is present in the real suspend, not only in this cut", () => {
  assert.match(SUSPEND, /if \(!row\.part\) resetPartsOf\(id\);/, "suspend calls it for a coordinator");
  assert.match(SOURCE, /function resetPartsOf\(coordinator\) \{/, "and the helper exists");
  // The failure path keeps its own reset; the two must not drift apart.
  assert.match(SOURCE, /if \(pr\.state !== "disabled"\) pr\.state = "registered";/);
  assert.match(SOURCE, /if \(prepared\) prepared\.iterator = null;/);
});

console.log(`\now-145-panels-resume-restarts-parts (${passed} passed)`);
