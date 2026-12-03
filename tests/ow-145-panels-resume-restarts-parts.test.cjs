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

const ROOT = path.resolve(__dirname, "..");
const SOURCE = fs.readFileSync(path.join(ROOT, "loader/ZentralRuntime.js"), "utf8");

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

// The four panel parts the coordinator starts, plus a module that is not a part at all.
const MANIFEST = [
  { id: "panels" },
  { id: "geometry", part: true, requires: ["panels"] },
  { id: "corner-panels", part: true, requires: ["panels"] },
  { id: "panel-toolbar", part: true, requires: ["panels"] },
  { id: "browser-integrations", part: true, requires: ["panels", "apps"] },
  { id: "notes" },
];

function makeWorld({ states = {}, iterators = {} } = {}) {
  const records = new Map();
  const parts = new Map();
  for (const entry of MANIFEST) {
    // The runtime builds a record by spreading the manifest entry, so `part` is on the record too.
    records.set(entry.id, { ...entry, state: states[entry.id] || "active" });
    if (entry.part)
      parts.set(entry.id, { iterator: iterators[entry.id] ?? { halfRun: true } });
  }
  const scopes = new Map([["panels", { destroy() {} }]]);
  const availability = new Map();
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
    MANIFEST,
    scopes,
    availability,
    () => {},
    () => {},
    { warn: () => {} },
  );
  return { runtime, records, parts, availability };
}

test("suspend leaves every part of the coordinator re-runnable", () => {
  const world = makeWorld();
  assert.equal(world.runtime.suspend("panels"), true);
  for (const id of ["geometry", "corner-panels", "panel-toolbar"]) {
    assert.equal(world.records.get(id).state, "registered", id + " is back to registered");
    assert.equal(world.parts.get(id).iterator, null, id + " has no stale iterator");
  }
  assert.equal(world.records.get("panels").state, "suspended");
});

test("a part whose own dependency is not active is left alone", () => {
  // `browser-integrations` requires `apps`; a resume that restarts it while `apps` is held would fail on the next
  // activation pass and park the whole coordinator again.
  const world = makeWorld({ states: { apps: "suspended" } });
  world.records.set("apps", { id: "apps", state: "suspended" });
  world.runtime.suspend("panels");
  assert.equal(world.records.get("browser-integrations").state, "active", "still active, untouched");
  assert.notEqual(world.parts.get("browser-integrations").iterator, null, "and its iterator kept");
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

test("suspending an ordinary feature leaves the parts of the coordinator alone", () => {
  const world = makeWorld();
  assert.equal(world.records.get("geometry").state, "active", "the world starts with running parts");
  world.runtime.suspend("notes");
  assert.equal(world.records.get("notes").state, "suspended");
  assert.equal(world.records.get("geometry").state, "active", "an unrelated suspend does not touch panels");
});

test("the reset is present in the real suspend, not only in this cut", () => {
  assert.match(SUSPEND, /if \(!row\.part\) resetPartsOf\(id\);/, "suspend calls it for a coordinator");
  assert.match(SOURCE, /function resetPartsOf\(coordinator\) \{/, "and the helper exists");
  // The failure path keeps its own reset; the two must not drift apart.
  assert.match(SOURCE, /if \(pr\.state !== "disabled"\) pr\.state = "registered";/);
  assert.match(SOURCE, /if \(prepared\) prepared\.iterator = null;/);
});

console.log(`\now-145-panels-resume-restarts-parts (${passed} passed)`);
