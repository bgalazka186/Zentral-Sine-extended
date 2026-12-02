"use strict";
/* Owner report: opening the sidebar by hover in compact mode lags; the same sidebar toggled for good with Ctrl+S does
 * not. Zen animates the compact reveal by rewriting the sidebar's inline style every frame, and each rewrite queued a
 * full Zentral layout pass (forced reflow + a root custom-property write that restyles the window). In compact mode
 * the passes are now spaced out; everywhere else they are untouched. The runtime cannot boot here, so the helper is
 * cut from the real source and run, and the wiring is pinned by source checks. This does NOT measure the lag in Zen:
 * the owner checks it, and the diagnostics report now prints the pass counters ("Sidebar layout"). */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const src = fs.readFileSync(path.join(__dirname, "..", "loader/ZentralRuntime.js"), "utf8");
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

const a = src.indexOf("    const SIDEBAR_LAYOUT_GAP_MS = ");
const b = src.indexOf("    function installSidebarLayoutTracking()");
assert.ok(a > 0 && b > a, "helper found");
const ctx = vm.createContext({});
vm.runInContext(src.slice(a, b) + "\nglobalThis.delay = sidebarLayoutDelay; globalThis.GAP = SIDEBAR_LAYOUT_GAP_MS;", ctx);

test("outside compact mode a pass never waits", () => {
  assert.equal(ctx.delay({ compact: false, now: 1000, lastRun: 999 }), 0);
  assert.equal(ctx.delay({}), 0);
});
test("in compact mode passes are at least one gap apart, and the wait never goes negative", () => {
  assert.equal(ctx.GAP, 60);
  assert.equal(ctx.delay({ compact: true, now: 1000, lastRun: 1000 }), 60);
  assert.equal(ctx.delay({ compact: true, now: 1020, lastRun: 1000 }), 40);
  assert.equal(ctx.delay({ compact: true, now: 1060, lastRun: 1000 }), 0);
  assert.equal(ctx.delay({ compact: true, now: 5000, lastRun: 1000 }), 0);
});
test("a burst of 60 style rewrites (one per frame for 1 s) becomes about 17 passes, the last one trailing", () => {
  let lastRun = 0, passes = 0, timerAt = null;
  for (let t = 0; t <= 1000; t += 16) { // Zen's animation: one queue() per frame
    if (timerAt !== null && t >= timerAt) { passes++; lastRun = t; timerAt = null; }
    const wait = ctx.delay({ compact: true, now: t, lastRun });
    if (timerAt !== null) continue;          // already waiting: queue() returns
    if (wait > 0) timerAt = t + wait; else { passes++; lastRun = t; }
  }
  assert.ok(passes >= 10 && passes <= 20, "passes: " + passes);
  assert.ok(passes < 60 / 2, "far fewer than one per frame");
});
test("queue() uses it, keeps the trailing pass, and cleans its timer up", () => {
  assert.match(src, /const queue = \(\) => \{\s*if \(disposed \|\| frame != null \|\| waitTimer != null\) return;/);
  assert.match(src, /compact: document\.documentElement\.getAttribute\("zen-compact-mode"\) === "true"/);
  assert.match(src, /waitTimer = window\.setTimeout\(\(\) => \{\s*waitTimer = null;\s*if \(!disposed && frame == null\) frame = window\.requestAnimationFrame\(update\);/, "the trailing pass");
  assert.match(src, /if \(waitTimer != null\) window\.clearTimeout\(waitTimer\);/, "and the timer is cleared on dispose");
});
test("every pass is counted and timed, and the report shows it", () => {
  assert.match(src, /sidebarLayoutStats\.passes\+\+;/);
  assert.match(src, /sidebarLayoutStats\.slowestMs = took/);
  assert.match(src, /registerDiagnosticReporter\?\.\("Sidebar layout"/);
});
console.log(`\n${passed} passed`);
