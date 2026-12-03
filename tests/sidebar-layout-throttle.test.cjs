"use strict";
/* Owner report: opening the sidebar by hover in compact mode lags; the same sidebar toggled for good with Ctrl+S
 * does not. Zen moves the compact sidebar for a quarter of a second when it is revealed, and a layout pass that
 * runs in that time forces a reflow in the middle of the animation and rewrites the root for a position that is
 * not final. In compact mode a pass is therefore spaced out (SIDEBAR_LAYOUT_GAP_MS), waits until the sidebar has
 * been still (SIDEBAR_LAYOUT_QUIET_MS) or until the transition that moves it has ended, and never waits longer
 * than SIDEBAR_LAYOUT_MAX_WAIT_MS. Everywhere else nothing waits. The runtime cannot boot here, so the helpers
 * are cut from the real source and run, and the wiring is pinned by source checks. The budget itself (passes and
 * root writes per reveal, with the real tracking on a fake window) is tests/sidebar-layout-budget.test.cjs. This
 * does NOT measure the lag in Zen: the owner checks it, and the diagnostics report prints the counters
 * ("Sidebar layout"). */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const src = fs.readFileSync(path.join(__dirname, "..", "loader/ZentralRuntime.js"), "utf8");
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

const a = src.indexOf("    const SIDEBAR_LAYOUT_GAP_MS = ");
const b = src.indexOf("    // Everything positionPanel() places the panel from");
assert.ok(a > 0 && b > a, "helper found");
const ctx = vm.createContext({});
vm.runInContext(
  src.slice(a, b) +
    "\nglobalThis.plan = sidebarLayoutPlan; globalThis.delay = sidebarLayoutDelay; globalThis.stats = sidebarLayoutStats;" +
    "\nglobalThis.GAP = SIDEBAR_LAYOUT_GAP_MS; globalThis.QUIET = SIDEBAR_LAYOUT_QUIET_MS; globalThis.MAX = SIDEBAR_LAYOUT_MAX_WAIT_MS;",
  ctx,
);

test("outside compact mode a pass never waits", () => {
  assert.equal(ctx.delay({ compact: false, now: 1000, lastRun: 999 }), 0);
  assert.equal(ctx.delay({}), 0);
  assert.equal(ctx.delay({ compact: false, now: 1000, lastRun: 1000, lastMotion: 999 }), 0);
  assert.equal(ctx.delay({ compact: false, now: 1000, lastRun: 1000, transitioning: true }), 0);
});
test("in compact mode passes are at least one gap apart, and the wait never goes negative", () => {
  assert.equal(ctx.GAP, 60);
  assert.equal(ctx.delay({ compact: true, now: 1000, lastRun: 1000 }), 60);
  assert.equal(ctx.delay({ compact: true, now: 1020, lastRun: 1000 }), 40);
  assert.equal(ctx.delay({ compact: true, now: 1060, lastRun: 1000 }), 0);
  assert.equal(ctx.delay({ compact: true, now: 5000, lastRun: 1000 }), 0);
});
test("a sidebar that has just moved holds the pass back for the quiet period", () => {
  assert.equal(ctx.QUIET, 120);
  assert.equal(ctx.delay({ compact: true, now: 1000, lastRun: 0, lastMotion: 990 }), 110);
  assert.equal(ctx.delay({ compact: true, now: 1000, lastRun: 0, lastMotion: 1000 }), 120);
  // Every further movement pushes the wait out; a pass never runs between two frames of an animation.
  assert.equal(ctx.delay({ compact: true, now: 1016, lastRun: 0, lastMotion: 1016 }), 120);
  assert.equal(ctx.delay({ compact: true, now: 1110, lastRun: 0, lastMotion: 1110 }), 120);
  // Once the sidebar has been still for the quiet period the pass goes.
  assert.equal(ctx.delay({ compact: true, now: 1000, lastRun: 0, lastMotion: 880 }), 0);
  assert.equal(ctx.delay({ compact: true, now: 1000, lastRun: 0, lastMotion: 0 }), 0, "nothing has moved yet");
});
test("a transition that moves the sidebar holds the pass back until it ends", () => {
  assert.equal(ctx.delay({ compact: true, now: 1000, lastRun: 0, transitioning: true }), 120);
  assert.equal(ctx.delay({ compact: true, now: 1300, lastRun: 0, transitioning: true }), 120, "still moving");
  // The transition events ask for the pass themselves when the transition ends.
  assert.equal(ctx.delay({ compact: true, now: 1500, lastRun: 0, transitioning: false, lastMotion: 1016 }), 0);
});
test("the wait is never longer than the maximum", () => {
  assert.equal(ctx.MAX, 1000);
  const first = ctx.plan({ compact: true, now: 0, lastRun: 0, transitioning: true });
  assert.equal(first.wait, 120);
  // A transition that never ends: the next looks come every quiet period, and the last one no later than the maximum.
  for (const moving of [(now) => ({ transitioning: true }), (now) => ({ lastMotion: now })]) {
    const asked = 5000; // the wait starts at the first request
    let now = asked,
      pendingSince = 0;
    for (;;) {
      const plan = ctx.plan({ compact: true, now, lastRun: 0, pendingSince, ...moving(now) });
      if (plan.wait === 0) break;
      if (!pendingSince) pendingSince = now;
      now += plan.wait;
      assert.ok(now - asked <= ctx.MAX, "a look is never scheduled after the maximum wait: " + (now - asked));
    }
    assert.equal(now - asked, ctx.MAX);
  }
  // A wait that started earlier is already at its maximum.
  assert.equal(ctx.delay({ compact: true, now: 2000, lastRun: 0, lastMotion: 1999, pendingSince: 1000 }), 0);
});
test("the gap still applies while the pass waits for the sidebar: it waits for the longer of the two", () => {
  const plan = ctx.plan({ compact: true, now: 1000, lastRun: 1000, lastMotion: 990 });
  assert.equal(plan.gapWait, 60);
  assert.equal(plan.motionWait, 110);
  assert.equal(plan.wait, 110);
  assert.equal(plan.moving, true);
  const gapWins = ctx.plan({ compact: true, now: 1000, lastRun: 1000, lastMotion: 960 });
  assert.equal(gapWins.motionWait, 80);
  assert.equal(gapWins.wait, 80);
  const still = ctx.plan({ compact: true, now: 1000, lastRun: 1000, lastMotion: 800 });
  assert.equal(still.moving, false);
  assert.equal(still.wait, 60);
});
test("sidebarLayoutDelay is the wait of the plan", () => {
  for (const options of [
    { compact: true, now: 1000, lastRun: 1000, lastMotion: 990 },
    { compact: true, now: 1000, lastRun: 0, transitioning: true },
    { compact: false, now: 1000, lastRun: 1000 },
    {},
  ])
    assert.equal(ctx.delay(options), ctx.plan(options).wait);
});
test("the counters start at zero and the diagnostics report shows them", () => {
  assert.deepEqual({ ...ctx.stats }, {
    passes: 0, throttled: 0, deferred: 0, rootWrites: 0, panelMoves: 0, panelKept: 0, reveals: 0, slowestMs: 0, lastMs: 0,
  });
  assert.match(src, /registerDiagnosticReporter\?\.\("Sidebar layout", \(\) => \(\{/);
  assert.match(src, /quietMs: SIDEBAR_LAYOUT_QUIET_MS,\s*maxWaitMs: SIDEBAR_LAYOUT_MAX_WAIT_MS,/);
  assert.match(src, /sidebarLayoutStats\.passes\+\+;/);
  assert.match(src, /sidebarLayoutStats\.slowestMs = took/);
  assert.match(src, /sidebarLayoutStats\.rootWrites\+\+;/);
});
test("queue() plans every request, keeps one timer and cleans it up", () => {
  assert.match(src, /const queue = \(options\) => \{\s*if \(disposed\) return;/);
  assert.match(src, /if \(frame != null\) return;\s*if \(waitTimer != null\) \{\s*window\.clearTimeout\(waitTimer\);\s*waitTimer = null;\s*\}/);
  assert.match(src, /compact: compactMode\(\),\s*now,\s*lastRun,\s*lastMotion: waitForStill \? lastMotion : 0,\s*transitioning: waitForStill && sidebarTransitioning\(\),\s*pendingSince,/);
  assert.match(src, /waitTimer = window\.setTimeout\(\(\) => \{\s*waitTimer = null;\s*queue\(\);\s*\}, plan\.wait\);/, "the next look");
  assert.match(src, /if \(waitTimer != null\) window\.clearTimeout\(waitTimer\);/, "and the timer is cleared on dispose");
  assert.match(src, /if \(!pendingSince\) \{\s*pendingSince = now;\s*if \(plan\.motionWait > plan\.gapWait\) sidebarLayoutStats\.deferred\+\+;\s*else sidebarLayoutStats\.throttled\+\+;\s*\}/, "one count per wait");
});
test("a caller and a deliberate change are never held back", () => {
  assert.match(src, /runtime\.requestSidebarLayout = \(\) => queue\(true\);/);
  assert.match(src, /const rebind = \(\) => \{\s*bind\(\);\s*queue\(\{ ignoreMotion: true \}\);\s*\};/);
  assert.match(src, /observe: \(\) => \{\s*window\.Zentral\?\.Apps\?\.scheduleRepositionGrid\?\.\(0\);\s*queue\(\{ ignoreMotion: true \}\);/);
});
test("the sidebar moving is noticed: its inline style and a transition that starts", () => {
  // The write also stamps `lastStyleMotion`, which is what tells the panel layer a reveal is being slid.
  assert.match(src, /record\.attributeName === "style" && record\.target === native\)\s*\{\s*noteMotion\(\);\s*lastStyleMotion = Date\.now\(\);\s*\}/);
  assert.match(src, /props\.set\(event\.propertyName, Date\.now\(\) \+ 5000\);\s*noteMotion\(\);/);
  assert.match(src, /const sidebarTransitioning = \(\) => \{/, "a transition whose end never arrives is dropped");
});
test("the panel is placed only when something it is placed from has changed", () => {
  assert.match(src, /const key = panelVisible \? panelLayoutKey\(bounds, side, native\) : null;/);
  assert.match(src, /if \(forced \|\| !key \|\| key !== lastPanelKey\) \{\s*window\.Zentral\?\.Apps\?\.positionPanel\?\.\(\);\s*sidebarLayoutStats\.panelMoves\+\+;\s*\} else \{\s*sidebarLayoutStats\.panelKept\+\+;\s*\}\s*runtime\.panelContext\?\.syncSidebarLayout\?\.\(\);/);
  assert.match(src, /lastPanelKey = panelVisible \? key : undefined;/);
});
test("outside compact mode the panel still follows the sidebar while it animates", () => {
  assert.match(src, /if \(!compactMode\(\) && sidebarTransitioning\(\) && \(panelVisible \|\| superPinned\)\)\s*queue\(\);/);
});
console.log(`\n${passed} passed`);
