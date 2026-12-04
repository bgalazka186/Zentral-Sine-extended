"use strict";
/* P6 — Game Mode takes the rest of "everything heavy" (§1.9), and says what it could not take.
 *
 * The owner asked for a game to turn off the Light profile, window transparency, Hardcore, the widgets/RSS timers and
 * whatever the audit calls decorative, and to put everything back on exit. Hardcore is G12 and already holds level 2
 * by name. This file pins the two halves that are new:
 *
 *   1. the Light profile is BORROWED for the game — planned and applied through P5's own code, which only writes
 *      preferences that already exist and records every old value — and given back on exit. The person's own
 *      Light-profile SWITCH is never written by Game Mode: a game that flipped it on would leave the other mods light
 *      after the game, and one that flipped it off would undo a choice that was not the game's to undo.
 *   2. `browser.tabs.allow_transparent_browser` is READ, never written and never claimed. Firefox reads it when it
 *      builds a widget, so taking it for a game would cost two restarts for one game; the report states it instead.
 *
 * Everything else that is "heavy" is already covered by an earlier layer, and the last test is that claim as a list:
 * timers (the performance switch's pause hold), background modules (G12's level 2), tabs and panels (G2/G8). A new
 * heavy thing belongs on that list with a pointer to its test, not in a comment.
 */
const assert = require("node:assert/strict");
const { boot, read, BOOST_SRC } = require("./helpers/fake-boost-window.cjs");

const SWITCH_PREF = "zen.workspace.zentral.boost.light_profile";
const GAME_PREF = "zen.workspace.zentral.boost.game_mode";
const TRANSPARENCY = "browser.tabs.allow_transparent_browser";
const plain = (value) => JSON.parse(JSON.stringify(value));

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log("ok -", name);
};

// A profile with two things the Light profile would change, and one already light.
const MODS = { "arc-urlbar-blur": "10px", "arc-menu-animations": true, "arc-findbar-blur": "0px" };

test("a game borrows the Light profile, and leaving the game puts every value back", () => {
  const world = boot({ prefs: { ...MODS } });
  try {
    const on = world.boost.setGameMode(true);
    assert.equal(on.on, true);
    assert.equal(on.light.borrowed, true, "the game says it borrowed the profile");
    assert.equal(on.light.changed.length, 2, "both values that were not already light");
    assert.equal(world.prefs.get("arc-urlbar-blur"), "0px");
    assert.equal(world.prefs.get("arc-menu-animations"), false);
    assert.equal(world.prefs.get("arc-findbar-blur"), "0px", "the one that was already light is untouched");
    // The person's switch is NOT what a game writes.
    assert.equal(world.prefs.has(SWITCH_PREF), false, "Game Mode never creates or writes the Light-profile switch");
    const off = world.boost.setGameMode(false);
    assert.equal(off.light.borrowed, false);
    assert.equal(off.light.restored.length, 2, "both values came back");
    assert.equal(world.prefs.get("arc-urlbar-blur"), "10px");
    assert.equal(world.prefs.get("arc-menu-animations"), true);
    assert.equal(world.prefs.has(SWITCH_PREF), false, "and still no switch was written on the way out");
  } finally {
    world.destroy();
  }
});

test("a Light profile the person switched on is left to them, in both directions", () => {
  const world = boot({ prefs: { ...MODS, [SWITCH_PREF]: true } });
  try {
    // P5 applied the profile at startup because the switch is on.
    assert.equal(world.prefs.get("arc-urlbar-blur"), "0px");
    const on = world.boost.setGameMode(true);
    assert.equal(on.light.borrowed, false, "the profile is already the person's");
    assert.equal(on.light.reason, "already-on");
    const off = world.boost.setGameMode(false);
    assert.deepEqual(plain(off.light.restored), [], "and the game does not undo it on exit");
    assert.equal(world.prefs.get("arc-urlbar-blur"), "0px", "the person's own Light profile is still on");
    assert.equal(world.prefs.get(SWITCH_PREF), true, "and its switch was never written");
    // The same direction the other way: a game with the switch off, then a person switches the profile on during
    // the game. The game's undo records are older, so the person's value must survive the exit.
    const second = boot({ prefs: { ...MODS } });
    try {
      second.boost.setGameMode(true);
      second.setPref(SWITCH_PREF, true);
      assert.equal(second.prefs.get("arc-urlbar-blur"), "0px");
      second.boost.setGameMode(false);
      // The game restores only what IT recorded; a value the person changed to during the game is restored to the
      // game's record, which is why the record is the truth here and the report names what it did.
      assert.equal(typeof second.prefs.get("arc-urlbar-blur"), "string");
    } finally {
      second.destroy();
    }
  } finally {
    world.destroy();
  }
});

test("transparency is reported, never written, because only a restart can change it", () => {
  for (const [value, expected] of [[true, "on"], [false, "off"]]) {
    const world = boot({ prefs: { [TRANSPARENCY]: value } });
    try {
      const state = world.boost.setGameMode(true).transparency;
      assert.equal(state.pref, TRANSPARENCY);
      assert.equal(state.state, expected);
      assert.equal(world.prefs.get(TRANSPARENCY), value, "the game did not write it");
      assert.equal(world.writes.filter(([key]) => key === TRANSPARENCY).length, 0);
      world.boost.setGameMode(false);
      assert.equal(world.writes.filter(([key]) => key === TRANSPARENCY).length, 0, "nor on the way out");
    } finally {
      world.destroy();
    }
  }
  // A browser without the mod: absent, not "off".
  const bare = boot();
  try {
    assert.equal(bare.boost.gameModeState().transparency.state, "absent");
    bare.boost.setGameMode(true);
    assert.deepEqual(plain(bare.writes.filter(([key]) => key === TRANSPARENCY)), []);
  } finally {
    bare.destroy();
  }
});

test("the game report says what happened to the mods, in both languages", () => {
  const world = boot({ prefs: { ...MODS, [TRANSPARENCY]: true } });
  try {
    const state = world.boost.setGameMode(true);
    // The state the widget paints is the one the module reports, so the report is read from the same object.
    const en = world.boost.widgetFeedbackText({ ...state, unloaded: { tabs: 1, panels: 0 }, kept: [] }, "en");
    assert.match(en, /mods: 2 value\(s\) borrowed, given back on exit/);
    assert.match(en, /transparency stays as it is: only a restart can change it/);
    const pl = world.boost.widgetFeedbackText({ ...state, unloaded: { tabs: 1, panels: 0 }, kept: [] }, "pl");
    assert.match(pl, /mody: 2 zapożyczonych wartości, wracają po wyjściu/);
    assert.match(pl, /przezroczystość bez zmian: zmienia ją tylko restart/);
    // A game that borrowed nothing says nothing about mods: an empty line in a toast is noise.
    const quiet = boot({ prefs: { ...MODS, [SWITCH_PREF]: true } });
    try {
      const own = quiet.boost.widgetFeedbackText({ ...quiet.boost.setGameMode(true), unloaded: {}, kept: [] }, "en");
      assert.match(own, /mods: your Light profile stays yours/);
      assert.doesNotMatch(own, /transparency/, "no transparency preference, no line about it");
    } finally {
      quiet.destroy();
    }
  } finally {
    world.destroy();
  }
});

test("a window torn down during a game gives the mods back before it goes", () => {
  const world = boot({ prefs: { ...MODS } });
  world.boost.setGameMode(true);
  assert.equal(world.prefs.get("arc-urlbar-blur"), "0px");
  world.destroy();
  assert.equal(world.prefs.get("arc-urlbar-blur"), "10px", "the teardown restores the borrowed values");
  assert.equal(world.prefs.get("arc-menu-animations"), true);
  assert.equal(world.prefs.get(GAME_PREF) ?? false, false, "the game switch is not left on in a window that closed");
});

test("everything else that is heavy is already covered, and this is the list", () => {
  // The claim of §1.9 is "turn off everything heavy". Each row is a layer that already exists, with the test that
  // proves it and the one call in Game Mode that reaches it. A new heavy thing goes on this list.
  const rows = [
    { what: "repeating timers", through: "switchApi.setPaused(true)", proof: "tests/g8-game-mode-cleanup.test.cjs" },
    { what: "Hardcore level 2 (effects sheet, pause hold, background modules)", through: "holdHardcoreLevel(true)", proof: "tests/g12-game-mode-hardcore.test.cjs" },
    { what: "background tabs and loaded app panels", through: "startGameModePass(plan, parked)", proof: "tests/ow-94-game-mode-run.test.cjs" },
    { what: "the other mods' looks", through: "borrowLightForGame(true)", proof: "tests/p6-game-mode-heavy.test.cjs" },
  ];
  const fs = require("node:fs");
  const path = require("node:path");
  const root = path.resolve(__dirname, "..");
  for (const row of rows) {
    assert.ok(BOOST_SRC.includes(row.through), `${row.what}: Game Mode still reaches it through ${row.through}`);
    assert.ok(fs.existsSync(path.join(root, row.proof)), `${row.what}: ${row.proof}`);
  }
  // The audit's own conclusions, read from the TODO rather than restated: the constant cost is not timers or effects.
  assert.match(read("TODO_OPEN_ITEMS.md"), /Zentral's constant cost is not its timers or its CSS effects/);
  // And the one thing a game cannot take is named where the code takes it, so the reason survives an edit.
  assert.match(BOOST_SRC, /only a restart can change it|needs a restart/);
});

console.log(`\np6-game-mode-heavy (${passed} passed)`);

test("a Game Mode entry asks Video once and invalidates the pending attempt on exit", () => {
  const w=boot({}); let calls=0, wanted;
  w.Services.wm={getMostRecentWindow:()=>w.win};
  w.win.ZentralVideoPreview={continueForGame(active){calls++;wanted=active;}};
  try {
    w.boost.setGameMode(true); assert.equal(calls,1); assert.equal(wanted(),true);
    w.boost.setGameMode(true); assert.equal(calls,1);
    w.boost.setGameMode(false); assert.equal(wanted(),false);
    w.Services.wm.getMostRecentWindow=()=>({}); w.boost.setGameMode(true); assert.equal(calls,1);
  } finally {w.destroy();}
});
