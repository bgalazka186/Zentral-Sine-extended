"use strict";
/* P4 — the shared pause switch with named holds.
 *
 * Hardcore Performance Mode and Game Mode can both want every repeating timer stopped, and either one can end while
 * the other still holds. A single boolean cannot say that, so the switch keeps Game Mode's flag (`setPaused`) and
 * adds named holds (`hold` / `release` / `isHeld`). What this file pins is the rule that makes two owners safe:
 * listeners are told only when the EFFECTIVE pause flips, so a second hold taken while Game Mode is on wakes nobody,
 * and Game Mode switching off under a hold resumes nobody.
 *
 * The real loader/ZentralPerformanceSwitch.js is run here; nothing is re-implemented.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const SOURCE = fs.readFileSync(path.join(__dirname, "..", "loader/ZentralPerformanceSwitch.js"), "utf8");

function load() {
  const w = {};
  vm.runInNewContext(SOURCE, { window: w, console: { warn() {} } }, { filename: "ZentralPerformanceSwitch.js" });
  assert.equal(typeof w.ZentralPerformanceSwitch?.create, "function", "the factory is published on window");
  return w.ZentralPerformanceSwitch.create;
}

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log("ok -", name);
};
const calls = (list) => list.map((entry) => entry[0]);
// The switch runs in its own vm realm, so its objects have another Object.prototype: compare plain data.
const plain = (value) => JSON.parse(JSON.stringify(value));

test("the Game Mode contract is unchanged: flag, toggle, subscribe/onChange, snapshot, reset", () => {
  const create = load();
  let clock = 1000;
  const sw = create({ now: () => clock });
  const seen = [];
  const off = sw.subscribe((paused, state) => seen.push([paused, state]));
  assert.equal(sw.onChange, sw.subscribe, "the plan's name is the same function");
  assert.equal(sw.isPaused(), false);
  assert.deepEqual(plain(sw.snapshot()), { paused: false, changes: 0, lastChangeAt: 0, gamePaused: false, holds: [] });
  sw.setPaused(true);
  clock += 5;
  sw.setPaused(true); // idempotent: no second notification
  assert.deepEqual(calls(seen), [true]);
  assert.equal(sw.snapshot().lastChangeAt, 1000, "the change time is when the flag flipped");
  assert.equal(sw.snapshot().changes, 1);
  assert.equal(sw.toggle().paused, false, "toggle returns the new snapshot");
  assert.equal(sw.isPaused(), false);
  assert.deepEqual(calls(seen), [true, false]);
  off();
  sw.setPaused(true);
  assert.deepEqual(calls(seen), [true, false], "an unsubscribed listener is not called");
  assert.equal(sw.listenerCount(), 0);
  sw.reset();
  assert.deepEqual(plain(sw.snapshot()), { paused: false, changes: 0, lastChangeAt: 0, gamePaused: false, holds: [] });
});

test("a hold pauses without touching the Game Mode flag, and releasing it resumes", () => {
  const sw = load()();
  const seen = [];
  sw.subscribe((paused) => seen.push(paused));
  sw.hold("hardcore");
  assert.equal(sw.isPaused(), true);
  assert.equal(sw.isHeld("hardcore"), true);
  assert.deepEqual(plain(sw.snapshot()), { paused: true, changes: 1, lastChangeAt: sw.snapshot().lastChangeAt, gamePaused: false, holds: ["hardcore"] });
  sw.release("hardcore");
  assert.equal(sw.isPaused(), false);
  assert.equal(sw.isHeld("hardcore"), false);
  assert.deepEqual(seen, [true, false]);
  assert.deepEqual(plain(sw.snapshot().holds), []);
});

test("a second hold taken while paused notifies nobody; releasing one of two holds resumes nobody", () => {
  const sw = load()();
  const seen = [];
  sw.subscribe((paused) => seen.push(paused));
  sw.hold("hardcore");
  sw.hold("other");
  sw.hold("other"); // idempotent
  assert.deepEqual(seen, [true], "only the first hold is a change");
  assert.deepEqual(plain(sw.snapshot().holds), ["hardcore", "other"]);
  sw.release("other");
  sw.release("other"); // idempotent
  assert.deepEqual(seen, [true]);
  assert.equal(sw.isPaused(), true);
  sw.release("hardcore");
  assert.deepEqual(seen, [true, false]);
});

test("Game Mode switching off under a hold resumes nobody; the hold has to be released", () => {
  const sw = load()();
  const seen = [];
  sw.subscribe((paused) => seen.push(paused));
  sw.setPaused(true);
  sw.hold("hardcore");
  assert.deepEqual(seen, [true], "taking the hold while Game Mode is on is not a change");
  assert.equal(sw.snapshot().gamePaused, true);
  sw.setPaused(false);
  assert.equal(sw.isPaused(), true, "the hold still pauses");
  assert.deepEqual(seen, [true]);
  sw.release("hardcore");
  assert.deepEqual(seen, [true, false]);
  assert.equal(sw.snapshot().gamePaused, false);
});

test("a hold taken while Game Mode is off, then Game Mode switched on and off, pauses once and resumes once", () => {
  const sw = load()();
  const seen = [];
  sw.subscribe((paused) => seen.push(paused));
  sw.hold("hardcore");
  sw.setPaused(true);
  sw.setPaused(false);
  assert.deepEqual(seen, [true], "Game Mode going on and off under the hold changes nothing");
  assert.equal(sw.isPaused(), true);
  sw.release("hardcore");
  assert.deepEqual(seen, [true, false]);
});

test("an empty name is not a hold, and releasing an unknown name is a no-op", () => {
  const sw = load()();
  const seen = [];
  sw.subscribe((paused) => seen.push(paused));
  sw.hold("");
  sw.hold(undefined);
  sw.hold(null);
  sw.release("");
  sw.release("never-held");
  assert.equal(sw.isPaused(), false);
  assert.deepEqual(seen, []);
  assert.deepEqual(plain(sw.snapshot().holds), []);
  assert.equal(sw.isHeld(""), false);
});

test("a listener that throws does not stop the others, and one that unsubscribes itself is not called twice", () => {
  const sw = load()();
  const order = [];
  const off = sw.subscribe(() => {
    order.push("first");
    off();
  });
  sw.subscribe(() => {
    order.push("throws");
    throw new Error("listener failure");
  });
  sw.subscribe(() => order.push("last"));
  sw.hold("hardcore");
  assert.deepEqual(order, ["first", "throws", "last"]);
  assert.equal(sw.listenerCount(), 2);
  sw.release("hardcore");
  assert.deepEqual(order, ["first", "throws", "last", "throws", "last"]);
});

test("a non-function subscriber gets an unsubscribe that does nothing", () => {
  const sw = load()();
  const off = sw.subscribe("not a function");
  assert.equal(typeof off, "function");
  off();
  assert.equal(sw.listenerCount(), 0);
  sw.hold("hardcore");
  assert.equal(sw.isPaused(), true);
});

test("reset() clears the holds as well as the flag", () => {
  const sw = load()();
  sw.setPaused(true);
  sw.hold("hardcore");
  sw.reset();
  assert.equal(sw.isPaused(), false);
  assert.deepEqual(plain(sw.snapshot().holds), []);
  assert.equal(sw.isHeld("hardcore"), false);
});

test("the switch is frozen and its header documents the holds", () => {
  const sw = load()();
  assert.equal(Object.isFrozen(sw), true);
  assert.throws(() => {
    "use strict";
    sw.hold = () => {};
  }, TypeError);
  assert.match(SOURCE, /function hold\(name\)/);
  assert.match(SOURCE, /function release\(name\)/);
  assert.match(SOURCE, /isHeld: \(name\) => holds\.has/);
  assert.match(SOURCE, /gamePaused: paused,\s*\n\s*holds: \[\.\.\.holds\],/, "the snapshot says who is holding");
});

console.log(`\nhardcore-pause-holds (${passed} passed)`);
