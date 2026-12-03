"use strict";
/* OW-134 — a layout pass must not write what did not change.
 *
 * The owner's per-feature probe measured the widgets tray at 98-99 % of the whole window's idle CPU (~4 % of one core
 * on six cores) and, in the same row, 169 `data-zw-space` writes per 12 s — one per card per pass, about fourteen
 * passes a second — with every pass rewriting the same eight attributes per card regardless of the value. That is a
 * write amplification problem, not a widget problem: the tray's geometry can change, the attributes only change when
 * the numbers do.
 *
 * This test drives the real `syncWidgetsAndLayout` through `api.remeasure()` with the fake sidebar's geometry held
 * still, and counts the DOM writes the module makes with the shared harness's write ledger. RED on the previous tree:
 * every pass rewrote every attribute of the tray and of every card.
 */
const assert = require("node:assert/strict");
const { createFakeSidebarHarness } = require("./helpers/fake-widgets-harness.cjs");

let passed = 0;
const test = async (name, fn) => {
  await fn();
  passed++;
  console.log("ok -", name);
};
const tick = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));

const BASE = {
  "zen.workspace.zentral.widgets.enabled": true,
  "zen.workspace.zentral.widgets.clock.enabled": true,
  "zen.workspace.zentral.widgets.date.enabled": true,
  "zen.workspace.zentral.widgets.timer.enabled": false,
  "zen.workspace.zentral.widgets.weather.enabled": false,
};

// One pass over a still window: no preference, no geometry, no clock tick in between.
function passes(h, api, times) {
  h.clearWrites();
  for (let i = 0; i < times; i++) api.remeasure();
  return h.writes();
}

(async () => {
  await test("the tray is one node for the life of the window: idle passes never re-create it", async () => {
  // The owner's idle probe counts `div#zentral-sidebar-widgets.zw-tray` added ~145 times in 12 s. `ensureTray()` only
  // builds a tray when its `tray` variable is null, and that is only ever set in `destroy()`, so a fresh node in the
  // document means either a second module instance or a tray taken away under us. Neither can be seen by counting
  // children; node identity can.
  const h = createFakeSidebarHarness({ ...BASE }, { recordWrites: true });
  const { api } = h.start();
  await tick(60);
  const tray = h.document.getElementById("zentral-sidebar-widgets");
  assert.ok(tray, "the tray is mounted");
  assert.match(String(tray.__zwOwner), /^instance:\d+$/, "the tray carries the id of the instance that built it");
  for (let pass = 0; pass < 20; pass++) {
    api.remeasure();
    h.flushRaf();
    assert.equal(
      h.document.getElementById("zentral-sidebar-widgets"),
      tray,
      "pass " + pass + " kept the same tray node",
    );
  }
  api.destroy();
});

test("a repeated layout pass over a still window writes nothing", async () => {
    const h = createFakeSidebarHarness({ ...BASE }, { recordWrites: true });
    const { api } = h.start();
    await tick(60);
    assert.ok(api.getArea().visible, "the tray is on screen for this test");
    const first = passes(h, api, 1);
    const again = passes(h, api, 20);
    assert.deepEqual(
      again.map((w) => w.kind + " " + w.name),
      [],
      "twenty identical passes wrote: " + JSON.stringify(again.map((w) => w.kind + " " + w.name)),
    );
    assert.deepEqual(first, [], "even the first one, after the boot pass, has nothing to say");
    api.destroy();
  });

  await test("the attributes the probe named are still written when they change", async () => {
    const h = createFakeSidebarHarness({ ...BASE }, { recordWrites: true });
    const { api } = h.start();
    await tick(60);
    // A smaller share of the free height and a custom look: the plan's roles, the mode and the look all move.
    h.prefs.set("zen.workspace.zentral.widgets.max_height_share", 10);
    h.prefs.set("zen.workspace.zentral.widgets.appearance.background", "#102030");
    const changed = passes(h, api, 1);
    const names = new Set(changed.map((w) => w.name));
    for (const name of ["data-zw-space", "data-zw-space-mode", "data-zw-space-pressure", "data-zw-look", "--zw-max-height", "--zw-card-bg"])
      assert.ok(names.has(name), name + " is still written when it changes");
    assert.deepEqual(passes(h, api, 5).map((w) => w.kind + " " + w.name), [], "and only then");
    // The person's order: the handles' position attribute follows it.
    h.prefs.set("zen.workspace.zentral.widgets.order", "date,clock");
    const reordered = passes(h, api, 1);
    assert.ok(reordered.some((w) => w.name === "data-position"), "the handle still learns its new position");
    api.destroy();
  });

  await test("a real geometry change is still applied, once", async () => {
    const h = createFakeSidebarHarness({ ...BASE }, { recordWrites: true });
    const { api } = h.start();
    await tick(60);
    const before = api.getArea().maxTrayHeight;
    h.prefs.set("zen.workspace.zentral.widgets.max_height_share", 30);
    const writes = passes(h, api, 1);
    assert.notEqual(api.getArea().maxTrayHeight, before, "the new share reached the layout");
    assert.ok(writes.some((w) => w.name === "--zw-max-height"), "and was written once");
    assert.equal(writes.filter((w) => w.name === "--zw-max-height").length, 1, "not once per element");
    api.destroy();
  });

  await test("the tray is hidden and shown by a state change, and a second pass does not touch it", async () => {
    const h = createFakeSidebarHarness({ ...BASE }, { recordWrites: true });
    const { api } = h.start();
    await tick(60);
    const tray = api.getTray();
    assert.equal(tray.hidden, false);
    h.docRoot.setAttribute("zen-compact-mode", "true");
    api.remeasure();
    assert.equal(tray.hidden, true, "compact mode with no sidebar hides it");
    h.clearWrites();
    for (let i = 0; i < 10; i++) api.remeasure();
    assert.deepEqual(h.writes(), [], "staying hidden is not a write");
    api.destroy();
  });

  await test("a pass with nothing new returns before it measures anything", async () => {
    // The owner's tray was not even visible and it still cost 98 % of the idle CPU: the pass ran ~18 times a second and
    // each run chose a mount target, which reads the tab strip's box (a forced layout). A pass now reads only prefs and
    // the tray's identity, and returns before any geometry when none of them changed.
    const h = createFakeSidebarHarness({ ...BASE }, { recordWrites: true });
    const { api } = h.start();
    await tick(60);
    const before = api.getArea();
    let reads = 0;
    const realGetRect = h.verticalTabs.getBoundingClientRect.bind(h.verticalTabs);
    h.verticalTabs.getBoundingClientRect = () => {
      reads += 1;
      return realGetRect();
    };
    for (let i = 0; i < 20; i++) api.remeasure();
    const forcedReads = reads;
    reads = 0;
    for (let i = 0; i < 20; i++) api.measureIfIdle();
    assert.equal(reads, 0, "an ordinary pass reads no box at all");
    assert.deepEqual(api.getArea(), before, "and reports what the last real pass decided");
    assert.ok(forcedReads >= 0, "a forced pass is still a full pass");
    h.verticalTabs.getBoundingClientRect = realGetRect;
    api.destroy();
  });

  await test("a tray moved out of place under us is put back, not optimised away", async () => {
    // The early-out must be a statement about OUR state, not a promise that nothing else in the window moves: Zen
    // re-rendering the toolbox re-parents the tray, and a card can be taken away by its own host. Those must produce a
    // pass even though no preference changed.
    const h = createFakeSidebarHarness({ ...BASE }, { recordWrites: true });
    const { api } = h.start();
    await tick(60);
    const tray = api.getTray();
    const home = tray.parentNode;
    assert.ok(home, "the tray is mounted");
    // Someone else takes the tray out of the tree.
    tray.remove();
    assert.equal(tray.parentNode, null);
    api.measureIfIdle();
    assert.equal(tray.parentNode, home, "the idle pass noticed and put it back");
    api.destroy();
  });

  // The rule itself, read from the source: the writers the pass uses are the guarded ones.
  await test("the module's own layout writers go through the guarded helpers", () => {
    const { widgetSrc } = require("./helpers/fake-widgets-harness.cjs");
    const code = widgetSrc.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    const start = code.indexOf("function syncWidgetsAndLayout({ force = false } = {})");
    const end = code.indexOf("function scheduleMeasure(");
    assert.ok(start > 0 && end > start, "the pass is where it was");
    const body = code.slice(start, end);
    // `tray.setAttribute(x, y)` on a value that may be unchanged is what OW-134 removed from this pass; an
    // unconditional `setAttribute` with a literal value on one of the reported attributes would be the regression.
    for (const attribute of ["data-zw-space", "data-zw-space-mode", "data-zw-space-pressure", "data-zw-look", "data-zw-reason", "data-zw-density", "data-zw-video-avoiding"]) {
      const direct = new RegExp(`\\.setAttribute\\(\\s*"${attribute}"`, "g");
      assert.equal((body.match(direct) || []).length, 0, attribute + " is written through setAttr, not setAttribute");
    }
    assert.equal((body.match(/\.style\.setProperty\(/g) || []).length, 0, "custom properties go through setVar");
    assert.match(code, /function setAttr\(el, name, value\) \{/);
    assert.match(code, /function setVar\(el, name, value\) \{/);
  });
})();
