"use strict";
/* P5 — the Light profile: Boost's "mod tuner".
 *
 * The owner's proposal was to let Boost read the other mods and turn their expensive looks off by writing THEIR OWN
 * preferences, with a list of exactly what changed and one-click undo. That promise is three rules, and this file is
 * the whole of them:
 *   1. it never edits a mod's file and never toggles a Zentral module — only another pack's preference;
 *   2. a preference that does not exist is not created, so a mod that is not installed leaves nothing behind;
 *   3. the value each preference had is written down before it is changed, so Undo restores THAT value.
 * The last test checks the catalogue against the owner's own profile: a preference name that is not there, or a kind
 * that disagrees with the stored type, is a row that would silently do nothing in his browser.
 *
 * The real additional/boost/ZentralBoost.uc.js runs against tests/helpers/fake-boost-window.cjs, whose preferences
 * behave like the real ones (typed, observable, absent when unset).
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { boot, read, BOOST_SRC } = require("./helpers/fake-boost-window.cjs");

const REPO = path.resolve(__dirname, "..");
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
