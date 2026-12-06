"use strict";
/* P3: the panel position burst must not chase a compact sidebar reveal.
 *
 * Zen slides the compact sidebar across the window when it is revealed on hover. `startPositionTracking()` in
 * zentral/apps/controllers/ZentralPanelPosition.js used to reposition the panel and the apps bar on every frame of
 * that slide, and to go on for 200 ms after it had ended: that is the "cursor still lags after I open the sidebar"
 * the owner reported. The runtime's layout pass places the panel once, with the final geometry, so while
 * `ZentralRuntime.sidebarRevealMoving()` is true the burst does no layout work, gives the apps bar one settle on the
 * first frame after the reveal, and ends. Everything else (a width, a margin, a window resize) is followed frame by
 * frame as before.
 *
 * The controller cannot boot here, so the real file is run in a `vm` against a fake window with a stepped clock.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

// PANEL_POSITION_FILE: run the same checks against another copy of the controller (used for the RED check).
const file = process.env.PANEL_POSITION_FILE || path.join(__dirname, "..", "zentral/apps/controllers/ZentralPanelPosition.js");
const source = fs.readFileSync(file, "utf8");

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log("ok -", name);
};

const ANCHOR_IDS = [
  "sidebar-box",
  "sidebar-container",
  "vertical-tabs",
  "navigator-toolbox",
  "zen-appcontent-navbar-wrapper",
  "nav-bar",
  "TabsToolbar",
  "titlebar",
  "zen-window-controls",
  "titlebar-buttonbox-container",
  "zen-appcontent-wrapper",
  "tabbrowser-tabbox",
  "zentral-apps-vertical-bar",
  "tabbrowser-tabpanels",
  "appcontent",
];

function makeWorld({ verticalBar = true, panelOpen = true, reveal = false } = {}) {
  const counters = { positionPanel: 0, verticalBar: 0 };
  const clock = { now: 5000 };
  let nextId = 1;
  const frames = new Map();
  const listeners = [];
  const resizeObservers = [];
  const mutationObservers = [];
  const nodes = new Map();
  const makeNode = (id) => {
    const node = {
      id,
      parentElement: null,
      isConnected: true,
      getBoundingClientRect: () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }),
    };
    nodes.set(id, node);
    return node;
  };
  for (const id of ANCHOR_IDS) makeNode(id);
  const root = makeNode("html");
  const tabs = makeNode("tabbrowser-tabs");
  const document = {
    documentElement: root,
    getElementById: (id) => nodes.get(id) || null,
    querySelector: (selector) => (selector.startsWith(".") ? nodes.get(selector.slice(1)) || null : null),
  };
  let revealMoving = reveal;
  const window = {
    innerWidth: 2560,
    innerHeight: 1440,
    ZentralRuntime: { sidebarRevealMoving: () => revealMoving },
    addEventListener(type, fn) {
      listeners.push({ type, fn });
    },
    removeEventListener(type, fn) {
      const index = listeners.findIndex((entry) => entry.type === type && entry.fn === fn);
      if (index >= 0) listeners.splice(index, 1);
    },
  };
  const gBrowser = { tabContainer: tabs };
  class FakeResizeObserver {
    constructor(callback) {
      this.callback = callback;
      this.targets = [];
      resizeObservers.push(this);
    }
    observe(node) {
      this.targets.push(node);
    }
    disconnect() {
      this.targets = [];
      this.disconnected = true;
    }
  }
  class FakeMutationObserver {
    constructor(callback) {
      this.callback = callback;
      this.targets = [];
      mutationObservers.push(this);
    }
    observe(node, options = {}) {
      this.targets.push({ node, filter: options.attributeFilter || null });
    }
    disconnect() {
      this.targets = [];
      this.disconnected = true;
    }
  }
  const ctx = vm.createContext({
    window,
    document,
    gBrowser,
    ResizeObserver: FakeResizeObserver,
    MutationObserver: FakeMutationObserver,
    requestAnimationFrame: (fn) => {
      const id = nextId++;
      frames.set(id, fn);
      return id;
    },
    cancelAnimationFrame: (id) => {
      frames.delete(id);
    },
    console: { log() {}, warn() {}, error() {} },
    __clock: clock,
  });
  vm.runInContext("Date.now = function () { return __clock.now; };", ctx);

  let factory = null;
  window.ZentralModuleLoader = {
    define(name, fn) {
      factory = fn;
    },
  };
  vm.runInContext(source, ctx, { filename: "ZentralPanelPosition.js" });
  assert.equal(typeof factory, "function", "the controller registers a factory");

  const access = {
    state: { activeAppId: panelOpen ? "app" : "" },
    dom: { root: { hasAttribute: (name) => name === "open" && panelOpen } },
  };
  const api = factory({
    Services: {},
    shared: { Constants: { Apps: {} }, Core: {}, createSVGElement: () => ({}), SVG_STRINGS: {}, WELL_KNOWN_SERVICES: {} },
    runtime: {},
    access,
  });
  api.positionPanel = () => {
    counters.positionPanel++;
  };
  api.isPlacementVerticalBar = () => verticalBar;
  api.updateVerticalBarBounds = () => {
    counters.verticalBar++;
  };

  const world = {
    api,
    counters,
    clock,
    nodes,
    root,
    listeners,
    resizeObservers,
    mutationObservers,
    toolbox: nodes.get("navigator-toolbox"),
    setReveal(value) {
      revealMoving = value;
    },
    pendingFrames: () => frames.size,
    step(ms) {
      clock.now += ms;
      const due = [...frames.values()];
      frames.clear();
      for (const fn of due) fn(clock.now);
    },
    fire(type, event = {}) {
      for (const entry of [...listeners]) if (entry.type === type) entry.fn({ type, ...event });
    },
    mutateRoot(attribute) {
      for (const observer of mutationObservers)
        for (const target of [...observer.targets])
          if (target.node === root && (!target.filter || target.filter.includes(attribute)))
            observer.callback([{ target: root, attributeName: attribute }], observer);
    },
    deliverResize(node) {
      for (const observer of resizeObservers) if (observer.targets.includes(node)) observer.callback([{ target: node }], observer);
    },
    snapshot: () => ({ ...counters }),
  };
  return world;
}

// ---- a compact reveal ----------------------------------------------------------------------------------------------
test("a reveal: no layout work while the sidebar is slid, one settle for the apps bar, and the burst is over", () => {
  const w = makeWorld();
  try {
    w.api.startPositionTracking();
    assert.deepEqual(w.snapshot(), { positionPanel: 1, verticalBar: 0 }, "the start places the panel once");
    const base = w.snapshot();

    w.setReveal(true);
    w.fire("transitionstart", { target: w.toolbox, propertyName: "translate" });
    for (let i = 0; i < 20; i++) w.step(16); // 320 ms of sliding
    assert.deepEqual(w.snapshot(), base, "nothing is placed while the sidebar is being slid");
    assert.ok(w.pendingFrames() > 0, "the burst is waiting for the end of the reveal");

    w.setReveal(false);
    w.fire("transitionend", { target: w.toolbox, propertyName: "translate" });
    w.step(16);
    assert.deepEqual(w.snapshot(), { positionPanel: base.positionPanel, verticalBar: base.verticalBar + 1 }, "one settle, and the panel is left to the layout pass");
    assert.equal(w.pendingFrames(), 0, "no 200 ms tail after the reveal");
    w.step(400);
    assert.deepEqual(w.snapshot(), { positionPanel: base.positionPanel, verticalBar: base.verticalBar + 1 }, "and nothing afterwards");
  } finally {
    w.api.stopPositionTracking();
  }
});

test("a reveal with the panel open and no vertical bar: still no placement during the slide", () => {
  const w = makeWorld({ verticalBar: false, panelOpen: true });
  try {
    w.api.startPositionTracking();
    const base = w.snapshot();
    w.setReveal(true);
    w.fire("transitionstart", { target: w.toolbox, propertyName: "translate" });
    for (let i = 0; i < 15; i++) w.step(16);
    assert.deepEqual(w.snapshot(), base);
    w.setReveal(false);
    w.fire("transitionend", { target: w.toolbox, propertyName: "translate" });
    w.step(16);
    assert.deepEqual(w.snapshot(), base, "no apps bar to settle, and the panel is the layout pass's");
    assert.equal(w.pendingFrames(), 0);
  } finally {
    w.api.stopPositionTracking();
  }
});

test("a reveal driven from script, noticed through a root attribute: the same", () => {
  const w = makeWorld();
  try {
    w.api.startPositionTracking();
    const base = w.snapshot();
    w.setReveal(true);
    w.mutateRoot("zen-compact-sidebar-visible"); // the build marks the reveal on the root
    for (let i = 0; i < 15; i++) w.step(16);
    assert.deepEqual(w.snapshot(), base, "a root attribute that changes during a reveal does not place anything");
    w.setReveal(false);
    w.step(16);
    assert.deepEqual(w.snapshot(), { positionPanel: base.positionPanel, verticalBar: base.verticalBar + 1 });
    assert.equal(w.pendingFrames(), 0);
  } finally {
    w.api.stopPositionTracking();
  }
});

test("a reveal that never ends: the burst gives up after two seconds, settles once and stops", () => {
  const w = makeWorld();
  try {
    w.api.startPositionTracking();
    const base = w.snapshot();
    w.setReveal(true);
    w.mutateRoot("zen-compact-sidebar-visible");
    for (let i = 0; i < 120; i++) w.step(16); // 1.92 s
    assert.deepEqual(w.snapshot(), base, "still waiting");
    w.step(200);
    assert.deepEqual(w.snapshot(), { positionPanel: base.positionPanel, verticalBar: base.verticalBar + 1 }, "one settle at the limit");
    assert.equal(w.pendingFrames(), 0);
  } finally {
    w.api.stopPositionTracking();
  }
});

test("a reveal interrupted by a width transition: the width is followed once the reveal is over", () => {
  const w = makeWorld();
  try {
    w.api.startPositionTracking();
    const base = w.snapshot();
    w.setReveal(true);
    w.fire("transitionstart", { target: w.toolbox, propertyName: "translate" });
    w.step(16);
    w.fire("transitionstart", { target: w.toolbox, propertyName: "width" });
    for (let i = 0; i < 10; i++) w.step(16);
    assert.deepEqual(w.snapshot(), base, "the reveal is still running: nothing is placed");
    w.setReveal(false);
    w.fire("transitionend", { target: w.toolbox, propertyName: "translate" });
    w.step(16);
    const settled = w.snapshot();
    assert.equal(settled.verticalBar, base.verticalBar + 1, "the settle");
    w.step(16);
    assert.ok(w.snapshot().positionPanel > settled.positionPanel, "and then the width transition is followed, panel included");
  } finally {
    w.api.stopPositionTracking();
  }
});

test("a size change of an anchor during a reveal is held back and settles after it", () => {
  const w = makeWorld();
  try {
    w.api.startPositionTracking();
    const base = w.snapshot();
    w.setReveal(true);
    w.fire("transitionstart", { target: w.toolbox, propertyName: "translate" });
    w.step(16);
    w.deliverResize(w.toolbox); // the sidebar host gets its content width
    w.deliverResize(w.nodes.get("titlebar"));
    for (let i = 0; i < 10; i++) w.step(16);
    assert.deepEqual(w.snapshot(), base, "nothing is placed while the sidebar is being slid");
    w.setReveal(false);
    w.fire("transitionend", { target: w.toolbox, propertyName: "translate" });
    w.step(16);
    assert.deepEqual(w.snapshot(), { positionPanel: base.positionPanel, verticalBar: base.verticalBar + 1 }, "one settle");
    assert.equal(w.pendingFrames(), 0);
  } finally {
    w.api.stopPositionTracking();
  }
});

// ---- everything else is unchanged ----------------------------------------------------------------------------------
test("outside a reveal a width transition is followed frame by frame, and for 200 ms after it", () => {
  const w = makeWorld();
  try {
    w.api.startPositionTracking();
    const base = w.snapshot();
    w.fire("transitionstart", { target: w.toolbox, propertyName: "width" });
    for (let i = 0; i < 5; i++) w.step(16);
    const during = w.snapshot();
    assert.equal(during.positionPanel, base.positionPanel + 5, "one placement per frame");
    assert.equal(during.verticalBar, base.verticalBar + 5);
    w.fire("transitionend", { target: w.toolbox, propertyName: "width" });
    for (let i = 0; i < 10; i++) w.step(16);
    const tail = w.snapshot();
    assert.ok(tail.positionPanel > during.positionPanel, "the tail after the transition still follows");
    w.step(400); // the frame after the 200 ms window is the last one
    const ended = w.snapshot();
    assert.ok(ended.positionPanel - tail.positionPanel <= 1, "at most one more frame: " + (ended.positionPanel - tail.positionPanel));
    assert.equal(w.pendingFrames(), 0, "and the burst is over");
    w.step(400);
    assert.deepEqual(w.snapshot(), ended, "nothing afterwards");
  } finally {
    w.api.stopPositionTracking();
  }
});

test("a root attribute change outside a reveal places at once and starts a burst", () => {
  const w = makeWorld();
  try {
    w.api.startPositionTracking();
    const base = w.snapshot();
    w.mutateRoot("zen-sidebar-expanded");
    assert.deepEqual(w.snapshot(), { positionPanel: base.positionPanel + 1, verticalBar: base.verticalBar + 1 });
    w.step(16);
    assert.equal(w.snapshot().positionPanel, base.positionPanel + 2);
    w.step(400);
    const after = w.snapshot();
    w.step(400);
    assert.deepEqual(w.snapshot(), after, "the burst ends 200 ms after the last activity");
  } finally {
    w.api.stopPositionTracking();
  }
});

test("a window resize and a size change of the sidebar are never held back", () => {
  // WHAT THIS GUARDS, exactly: not "synchronously", but "a resize is never deferred until a reveal ends". The window
  // listener used to call `reposition()` on every event; it now arms ONE frame per drag (a drag emits a resize per
  // frame, and each one did the full placement), so the placement lands on the next frame instead of inside the event.
  // That is a coalescing, not a hold: the frame runs at the next paint whether or not the sidebar is being slid.
  // An assertion of "at once" would pin the per-event work as if it were the point -- it was never the point.
  const w = makeWorld();
  try {
    w.api.startPositionTracking();
    const base = w.snapshot();
    w.fire("resize");
    w.step(16);
    assert.equal(w.snapshot().positionPanel, base.positionPanel + 1, "one frame later, the resize has placed the panel");
    // A drag is many events: they must collapse into ONE placement, not one per event.
    const afterOne = w.snapshot();
    for (let i = 0; i < 20; i += 1) w.fire("resize");
    w.step(16);
    assert.equal(w.snapshot().positionPanel, afterOne.positionPanel + 1,
      "twenty events of one drag place once, not twenty times");
    w.step(400);
    const afterResize = w.snapshot();
    w.deliverResize(w.toolbox);
    assert.equal(w.snapshot().positionPanel, afterResize.positionPanel + 1, "a size change places at once");
  } finally {
    w.api.stopPositionTracking();
  }
});

test("a window resize DURING a compact reveal still places -- it is not queued behind the slide", () => {
  // The distinction the routing is built on: a SIDEBAR size change may wait for the reveal to end (the tests above), a
  // WINDOW resize may not -- the window is the space the panel is placed in, and it changed whatever the sidebar is
  // doing. Sending the listener through `triggerBurst()` (the obvious one-line change) would have deferred it, so this
  // is here to stop that change being made later.
  const w = makeWorld();
  try {
    w.api.startPositionTracking();
    w.setReveal(true);
    w.fire("transitionstart", { target: w.toolbox, propertyName: "translate" });
    w.step(16);
    const base = w.snapshot();
    w.fire("resize");
    w.step(16);
    assert.equal(w.snapshot().positionPanel, base.positionPanel + 1,
      "the panel is placed for the new viewport while the sidebar is still sliding");
    w.setReveal(false);
    w.fire("transitionend", { target: w.toolbox, propertyName: "translate" });
    w.step(400);
  } finally {
    w.api.stopPositionTracking();
  }
});

test("with the panel closed and no vertical bar the burst never starts", () => {
  const w = makeWorld({ verticalBar: false, panelOpen: false });
  try {
    w.api.startPositionTracking();
    const base = w.snapshot();
    w.fire("transitionstart", { target: w.toolbox, propertyName: "width" });
    w.step(32);
    assert.deepEqual(w.snapshot(), base);
    assert.equal(w.pendingFrames(), 0);
  } finally {
    w.api.stopPositionTracking();
  }
});

test("stopping the tracking stops the burst and removes every listener", () => {
  const w = makeWorld();
  w.api.startPositionTracking();
  w.fire("transitionstart", { target: w.toolbox, propertyName: "width" });
  w.step(16);
  assert.ok(w.pendingFrames() > 0);
  w.api.stopPositionTracking();
  assert.equal(w.pendingFrames(), 0, "the frame is cancelled");
  assert.equal(w.listeners.length, 0, "no listener is left on the window");
  assert.ok(w.resizeObservers.every((observer) => observer.disconnected));
  assert.ok(w.mutationObservers.every((observer) => observer.disconnected));
  const after = w.snapshot();
  w.fire("transitionstart", { target: w.toolbox, propertyName: "width" });
  w.mutateRoot("zen-sidebar-expanded");
  w.step(400);
  assert.deepEqual(w.snapshot(), after);
});

console.log(`\n${passed} panel position reveal tests passed`);
