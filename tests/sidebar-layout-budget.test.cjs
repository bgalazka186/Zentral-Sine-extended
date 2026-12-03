"use strict";
/* The sidebar layout pass has a budget. Zen reveals the compact sidebar on hover by moving it for a quarter of a
 * second; a pass that runs while it moves forces a reflow in the middle of that animation and rewrites the root for
 * a position that is not final. The budget for one reveal is therefore:
 *   - no pass and no root write while the sidebar is moving,
 *   - one pass on the frame after it has stopped (the panel follows the sidebar there),
 *   - at most three writes on the root, all in that one pass.
 * A hover cycle (reveal, keep-hover, hide) costs two passes.
 *
 * The runtime cannot boot here, so the real tracking (nativeSidebarElement ... installSidebarLayoutTracking) is cut
 * out of loader/ZentralRuntime.js and run against a small fake window: a clock the test steps, a sidebar whose rect
 * it moves, and transition events, attribute mutations and resize entries delivered the way the browser delivers
 * them. The pass's own counters (passes, deferred, rootWrites, panelMoves, panelKept) and the fake's counters
 * (reads, root writes, positionPanel calls) are what the assertions look at. The tracking also answers
 * `runtime.sidebarRevealMoving()` for the panel layer, which is checked here too. This does NOT measure the lag in
 * Zen: the owner checks that with tools/console/measure-compact-reveal.js, whose report now shows the new counters.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "..", "loader/ZentralRuntime.js"), "utf8");
const from = source.indexOf("    function nativeSidebarElement() {");
const to = source.indexOf("    return { installSidebarLayoutTracking };", from);
assert.ok(from > 0 && to > from, "the sidebar tracking is still where the tests cut it");
const factory = new Function(
  "runtime", "getPref", "disposers", "window", "document", "ResizeObserver", "MutationObserver", "Services", "console",
  source.slice(from, to) +
    "\n  return { installSidebarLayoutTracking, sidebarLayoutStats, sidebarLayoutPlan, sidebarLayoutDelay," +
    " SIDEBAR_LAYOUT_GAP_MS, SIDEBAR_LAYOUT_QUIET_MS, SIDEBAR_LAYOUT_MAX_WAIT_MS, panelLayoutKey };",
);

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log("ok -", name);
};

// ---- a fake window with a sidebar the test can move --------------------------------------------------------------
const SIDEBAR_WIDTH = 300;
const HIDDEN_LEFT = 2560 - 5; // the sliver that triggers the reveal stays on screen
function makeWorld(options = {}) {
  const { compact = true, panelOpen = true, panelWritesRoot = true } = options;
  const log = [];
  const counters = { reads: 0, rootWrites: 0, positionPanel: 0, sync: 0, grid: 0 };
  const timeline = []; // one entry per change of the pass / root-write counters: { at, passes, rootWrites }
  const nodes = new Map();
  const clock = { now: 100000, timers: [], frames: [], nextId: 1 };

  const makeNode = (id, rect, computed = {}) => {
    const props = new Map();
    const node = {
      id,
      attrs: new Map(),
      rect: { ...rect },
      computed: { display: "flex", visibility: "visible", opacity: "1", left: "auto", right: "auto", ...computed },
      parentElement: null,
      style: {
        setProperty(name, value) {
          props.set(name, String(value));
          log.push(`write:${id}:${name}`);
          if (id === "html") counters.rootWrites++;
        },
        getPropertyValue: (name) => props.get(name) ?? "",
        removeProperty(name) {
          props.delete(name);
        },
      },
      get isConnected() {
        return nodes.get(id) === node;
      },
      getAttribute: (name) => (node.attrs.has(name) ? node.attrs.get(name) : null),
      hasAttribute: (name) => node.attrs.has(name),
      setAttribute(name, value) {
        node.attrs.set(name, String(value));
      },
      removeAttribute(name) {
        node.attrs.delete(name);
      },
      getBoundingClientRect() {
        counters.reads++;
        log.push(`read:${id}`);
        const r = node.rect;
        return {
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
          width: r.right - r.left,
          height: r.bottom - r.top,
        };
      },
    };
    nodes.set(id, node);
    return node;
  };
  const root = makeNode("html", { left: 0, top: 0, right: 2560, bottom: 1440 });
  const wrapper = makeNode("zen-appcontent-wrapper", { left: 0, top: 0, right: 2560, bottom: 1440 });
  const toolbox = makeNode("navigator-toolbox", { left: HIDDEN_LEFT, top: 0, right: HIDDEN_LEFT + SIDEBAR_WIDTH, bottom: 1400 });
  const tabs = makeNode("tabbrowser-tabs", { left: HIDDEN_LEFT, top: 0, right: HIDDEN_LEFT + SIDEBAR_WIDTH, bottom: 1400 });
  const bar = makeNode("zentral-apps-vertical-bar", { left: 0, top: 0, right: 44, bottom: 1440 });
  const panel = makeNode("zen-app-panel-root", { left: 44, top: 0, right: 464, bottom: 1440 });
  wrapper.parentElement = root;
  toolbox.parentElement = wrapper;
  tabs.parentElement = toolbox;
  root.setAttribute("zen-right-side", "true");
  if (compact) root.setAttribute("zen-compact-mode", "true");
  if (panelOpen) panel.setAttribute("open", "true");

  const document = {
    documentElement: root,
    getElementById: (id) => nodes.get(id) || null,
    elementFromPoint: () => null,
  };

  const mutationObservers = [];
  class FakeMutationObserver {
    constructor(callback) {
      this.callback = callback;
      this.targets = [];
      mutationObservers.push(this);
    }
    observe(node, opts = {}) {
      this.targets.push({ node, filter: opts.attributeFilter || null });
    }
    disconnect() {
      this.targets = [];
      this.disconnected = true;
    }
  }
  const resizeObservers = [];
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
  // The browser delivers mutation records after the attribute has changed; the test does the same, at once.
  const mutate = (node, attribute) => {
    for (const observer of mutationObservers)
      for (const target of [...observer.targets])
        if (target.node === node && (!target.filter || target.filter.includes(attribute)))
          observer.callback([{ target: node, attributeName: attribute }], observer);
  };
  const deliverResize = (node) => {
    for (const observer of resizeObservers)
      if (observer.targets.includes(node)) observer.callback([{ target: node, contentRect: node.rect }], observer);
  };

  const listeners = [];
  const win = {
    innerWidth: 2560,
    innerHeight: 1440,
    gNavToolbox: toolbox,
    gBrowser: { tabContainer: tabs },
    getComputedStyle(node) {
      counters.reads++;
      log.push(`read:style:${node.id}`);
      return node.computed;
    },
    requestAnimationFrame(fn) {
      const id = clock.nextId++;
      clock.frames.push({ id, fn });
      return id;
    },
    cancelAnimationFrame(id) {
      clock.frames = clock.frames.filter((frame) => frame.id !== id);
    },
    setTimeout(fn, ms) {
      const id = clock.nextId++;
      clock.timers.push({ id, at: clock.now + Math.max(0, ms), fn });
      return id;
    },
    clearTimeout(id) {
      clock.timers = clock.timers.filter((timer) => timer.id !== id);
    },
    addEventListener(type, fn, capture) {
      listeners.push({ type, fn, capture: !!capture });
    },
    removeEventListener(type, fn) {
      for (let i = listeners.length - 1; i >= 0; i--)
        if (listeners[i].type === type && listeners[i].fn === fn) listeners.splice(i, 1);
    },
    Zentral: {
      Apps: {
        // The real one reads the sidebar, the tab container, the apps bar, the content box and the navbar, and
        // writes the panel and one root property (the apps bar push). The fake keeps the shape that matters here.
        positionPanel() {
          counters.positionPanel++;
          log.push("positionPanel");
          panel.getBoundingClientRect();
          tabs.getBoundingClientRect();
          if (panelWritesRoot) root.style.setProperty("--zentral-appsbar-push-extra", "0px");
        },
        scheduleRepositionGrid() {
          counters.grid++;
        },
      },
    },
  };
  const fire = (type, event = {}) => {
    for (const listener of [...listeners]) if (listener.type === type) listener.fn({ type, ...event });
  };

  const prefObservers = [];
  const prefs = {
    "zen.tabs.vertical.right-side": true,
    "zen.view.use-single-toolbar": false,
    "zen.view.sidebar-expanded": false,
    "zen.workspace.apps.sidebar.placement": "vertical-bar",
  };
  const getPref = (key, fallback) => (key in prefs ? prefs[key] : fallback);
  const Services = {
    prefs: {
      addObserver(prefix, observer) {
        prefObservers.push({ prefix, observer });
      },
      removeObserver(prefix, observer) {
        for (let i = prefObservers.length - 1; i >= 0; i--)
          if (prefObservers[i].prefix === prefix && prefObservers[i].observer === observer) prefObservers.splice(i, 1);
      },
    },
  };
  const firePref = (name) => {
    for (const entry of [...prefObservers]) if (name.startsWith(entry.prefix)) entry.observer.observe(null, name, "pref");
  };

  const reporters = {};
  const runtime = {
    panelContext: {
      syncSidebarLayout() {
        counters.sync++;
        log.push("syncSidebarLayout");
      },
      floating: { owns: () => false, apply: () => log.push("floating.apply") },
    },
    registerDiagnosticReporter(name, fn) {
      reporters[name] = fn;
    },
  };
  const disposers = [];

  // One animation frame: timers that are due run first, then the frame callbacks.
  let stats = null;
  const step = (ms) => {
    clock.now += ms;
    for (;;) {
      const due = clock.timers
        .filter((timer) => timer.at <= clock.now)
        .sort((a, b) => a.at - b.at || a.id - b.id)[0];
      if (!due) break;
      clock.timers = clock.timers.filter((timer) => timer !== due);
      clock.now = Math.max(clock.now, due.at);
      due.fn();
    }
    const frames = clock.frames;
    clock.frames = [];
    for (const frame of frames) frame.fn(clock.now);
    if (stats) {
      const last = timeline[timeline.length - 1];
      if (!last || last.passes !== stats.passes || last.rootWrites !== counters.rootWrites)
        timeline.push({ at: clock.now, passes: stats.passes, rootWrites: counters.rootWrites });
    }
  };

  const realNow = Date.now;
  Date.now = () => clock.now;
  const api = factory(runtime, getPref, disposers, win, document, FakeResizeObserver, FakeMutationObserver, Services, {
    warn() {},
    error() {},
    log() {},
  });
  stats = api.sidebarLayoutStats;
  api.installSidebarLayoutTracking();
  const dispose = () => {
    for (const fn of disposers.splice(0)) fn();
    Date.now = realNow;
  };

  // 0 = hidden (only the sliver is on screen), 1 = revealed.
  const moveSidebar = (p) => {
    const hiddenLeft = HIDDEN_LEFT,
      shownLeft = 2560 - SIDEBAR_WIDTH;
    toolbox.rect.left = tabs.rect.left = hiddenLeft + (shownLeft - hiddenLeft) * p;
    toolbox.rect.right = tabs.rect.right = toolbox.rect.left + SIDEBAR_WIDTH;
  };
  const writeSidebarStyle = () => {
    toolbox.style.setProperty("translate", `${Math.round(toolbox.rect.left - HIDDEN_LEFT)}px`);
    mutate(toolbox, "style");
  };
  // Zen's reveal: a transition of `translate` on the sidebar, reported through transition events.
  const transition = (from, to, duration = 250, frame = 16) => {
    fire("transitionrun", { target: toolbox, propertyName: "translate" });
    let t = 0;
    while (t < duration) {
      step(frame);
      t += frame;
      moveSidebar(from + (to - from) * Math.min(1, t / duration));
      if (t === frame) fire("transitionstart", { target: toolbox, propertyName: "translate" });
    }
    fire("transitionend", { target: toolbox, propertyName: "translate" });
  };
  // A reveal driven from script: the sidebar's inline style is rewritten on every animation frame.
  const scripted = (from, to, duration = 250, frame = 16, every = frame) => {
    let t = 0,
      next = 0;
    while (t < duration) {
      step(frame);
      t += frame;
      moveSidebar(from + (to - from) * Math.min(1, t / duration));
      if (t >= next) {
        next = t + every;
        writeSidebarStyle();
      }
    }
  };
  const baseline = () => ({
    at: clock.now,
    passes: stats.passes,
    deferred: stats.deferred,
    throttled: stats.throttled,
    panelMoves: stats.panelMoves,
    panelKept: stats.panelKept,
    rootWrites: stats.rootWrites,
    anyRootWrite: counters.rootWrites,
    positionPanel: counters.positionPanel,
    sync: counters.sync,
    reads: counters.reads,
    logLength: log.length,
  });
  const since = (base) => ({
    passes: stats.passes - base.passes,
    deferred: stats.deferred - base.deferred,
    throttled: stats.throttled - base.throttled,
    panelMoves: stats.panelMoves - base.panelMoves,
    panelKept: stats.panelKept - base.panelKept,
    rootWrites: stats.rootWrites - base.rootWrites,
    anyRootWrite: counters.rootWrites - base.anyRootWrite,
    positionPanel: counters.positionPanel - base.positionPanel,
    sync: counters.sync - base.sync,
    reads: counters.reads - base.reads,
    log: log.slice(base.logLength),
  });

  return {
    api, stats, counters, timeline, log, clock, nodes, root, toolbox, tabs, wrapper, bar, panel, win, document,
    step, fire, mutate, deliverResize, firePref, prefs, reporters, listeners, mutationObservers, resizeObservers,
    prefObservers, runtime, dispose, moveSidebar, writeSidebarStyle, transition, scripted, baseline, since,
  };
}
const quiet = (w) => {
  w.step(1000); // the pass the install runs is now long ago
  return w.baseline();
};

// ---- the budget ----------------------------------------------------------------------------------------------------
test("a reveal driven by a transition: no pass while the sidebar moves, one pass on the frame after it ends", () => {
  const w = makeWorld();
  try {
    const base = quiet(w);
    w.transition(0, 1);
    assert.equal(w.stats.passes, base.passes, "no pass while the sidebar was moving");
    assert.equal(w.counters.rootWrites, base.anyRootWrite, "and nothing was written on the root");
    assert.equal(w.stats.deferred, base.deferred + 1, "the request was held back once");
    w.step(16);
    assert.equal(w.stats.passes, base.passes + 1, "one pass on the frame after the transition ended");
    const done = w.since(base);
    assert.equal(done.positionPanel, 1, "the panel followed the sidebar in that pass");
    assert.equal(done.sync, 1);
    assert.ok(done.anyRootWrite >= 1 && done.anyRootWrite <= 3, "the root was written by that one pass only: " + done.anyRootWrite);
    assert.equal(done.rootWrites, 1, "one safe-area value changed (--zentral-safe-right)");
    assert.equal(w.root.style.getPropertyValue("--zentral-safe-right"), SIDEBAR_WIDTH + "px");
    assert.equal(w.root.style.getPropertyValue("--zentral-safe-left"), "44px", "the other side did not change");
  } finally {
    w.dispose();
  }
});

test("a reveal driven from script (inline style rewritten every frame): the same budget", () => {
  const w = makeWorld();
  try {
    const base = quiet(w);
    w.scripted(0, 1);
    const stopped = w.clock.now;
    assert.equal(w.stats.passes, base.passes, "no pass while the sidebar was moving");
    assert.equal(w.counters.rootWrites, base.anyRootWrite, "and nothing was written on the root");
    w.step(w.api.SIDEBAR_LAYOUT_QUIET_MS + 16);
    assert.equal(w.stats.passes, base.passes + 1, "one pass once the sidebar has been still for the quiet period");
    assert.ok(w.clock.now - stopped <= w.api.SIDEBAR_LAYOUT_QUIET_MS + 32, "and it did not wait longer than that");
    assert.ok(w.since(base).anyRootWrite <= 3);
  } finally {
    w.dispose();
  }
});

test("a reveal that is both a transition and per-frame style writes, on slow frames: the same budget", () => {
  const w = makeWorld();
  try {
    const base = quiet(w);
    w.fire("transitionrun", { target: w.toolbox, propertyName: "translate" });
    w.scripted(0, 1, 250, 60, 60); // the main thread is busy: one frame takes 60 ms
    assert.equal(w.stats.passes, base.passes, "no pass while the sidebar was moving");
    w.fire("transitionend", { target: w.toolbox, propertyName: "translate" });
    w.step(16);
    assert.equal(w.stats.passes, base.passes, "the last style write was a moment ago: the sidebar is not still yet");
    w.step(w.api.SIDEBAR_LAYOUT_QUIET_MS);
    assert.equal(w.stats.passes, base.passes + 1, "one pass once it has been still for the quiet period");
  } finally {
    w.dispose();
  }
});

test("a hover cycle (reveal, keep-hover, hide) costs two passes and at most six root writes", () => {
  const w = makeWorld();
  try {
    const base = quiet(w);
    w.transition(0, 1);
    const revealed = w.clock.now;
    w.step(16);
    const afterReveal = w.stats.passes;
    w.step(450); // keep-hover: the sidebar stays revealed and nothing moves
    assert.equal(w.stats.passes, afterReveal, "nothing runs while the sidebar simply stays revealed");
    w.transition(1, 0);
    w.step(16);
    const done = w.since(base);
    assert.equal(done.passes, 2, "one pass after the reveal, one after the hide");
    assert.equal(done.positionPanel, 2);
    assert.ok(done.anyRootWrite <= 6, "root writes: " + done.anyRootWrite);
    const times = w.timeline.filter((entry) => entry.passes > base.passes).map((entry) => entry.at);
    assert.equal(times.length, 2);
    assert.ok(times[0] >= revealed && times[1] >= revealed + 450, "both passes ran after an animation had ended");
    assert.equal(w.root.style.getPropertyValue("--zentral-safe-right"), "5px", "back to the hidden geometry");
  } finally {
    w.dispose();
  }
});

test("with the panel closed a reveal costs one pass and one root write", () => {
  const w = makeWorld({ panelOpen: false });
  try {
    const base = quiet(w);
    w.transition(0, 1);
    w.step(16);
    const done = w.since(base);
    assert.equal(done.passes, 1);
    assert.equal(done.positionPanel, 0);
    assert.equal(done.anyRootWrite, 1);
    // The pass reads everything it needs before it writes the root: nothing after the write forces the new style.
    const written = done.log.findIndex((entry) => entry.startsWith("write:html:"));
    assert.ok(written >= 0, "the pass wrote the root");
    assert.ok(
      !done.log.slice(written + 1).some((entry) => entry.startsWith("read:")),
      "no read after the root write: " + done.log.join(" "),
    );
  } finally {
    w.dispose();
  }
});

test("a transition whose end never arrives cannot hold the layout back for long", () => {
  const w = makeWorld();
  try {
    const base = quiet(w);
    w.fire("transitionrun", { target: w.toolbox, propertyName: "translate" });
    const asked = w.clock.now;
    w.step(w.api.SIDEBAR_LAYOUT_MAX_WAIT_MS - 16);
    assert.equal(w.stats.passes, base.passes, "nothing before the maximum wait");
    w.step(48);
    assert.equal(w.stats.passes, base.passes + 1, "one pass at the maximum wait");
    assert.ok(w.clock.now - asked <= w.api.SIDEBAR_LAYOUT_MAX_WAIT_MS + 64);
    // The stale transition is dropped after its deadline, so the next change is not held back at all.
    w.step(5000);
    w.root.setAttribute("inFullscreen", "true");
    w.mutate(w.root, "inFullscreen");
    w.step(16);
    assert.equal(w.stats.passes, base.passes + 2, "a later change runs its pass on the next frame");
  } finally {
    w.dispose();
  }
});

test("a sidebar that never stops moving gets one pass per maximum wait, and never more", () => {
  const w = makeWorld();
  try {
    const base = quiet(w);
    const start = w.clock.now;
    for (let t = 0; t < 3000; t += 16) {
      w.step(16);
      w.moveSidebar(0.5 + 0.5 * Math.sin(t / 90));
      w.writeSidebarStyle();
    }
    const done = w.since(base);
    assert.ok(done.passes >= 2 && done.passes <= 4, "passes in three seconds of motion: " + done.passes);
    const first = w.timeline.find((entry) => entry.passes > base.passes);
    assert.ok(first.at - start >= w.api.SIDEBAR_LAYOUT_MAX_WAIT_MS - 16, "the first pass waited for the maximum");
    assert.ok(done.anyRootWrite <= 3 * done.passes, "root writes only in passes");
  } finally {
    w.dispose();
  }
});

test("the pass waits for the last of two transitions on the sidebar", () => {
  const w = makeWorld();
  try {
    const base = quiet(w);
    w.fire("transitionrun", { target: w.toolbox, propertyName: "translate" });
    w.fire("transitionrun", { target: w.toolbox, propertyName: "opacity" });
    w.step(250);
    w.fire("transitionend", { target: w.toolbox, propertyName: "translate" });
    w.step(16);
    assert.equal(w.stats.passes, base.passes, "the opacity transition is still running");
    w.step(150);
    w.fire("transitionend", { target: w.toolbox, propertyName: "opacity" });
    w.step(16);
    assert.equal(w.stats.passes, base.passes + 1);
  } finally {
    w.dispose();
  }
});

// ---- what is never held back ---------------------------------------------------------------------------------------
test("a deliberate change is not held back: the sidebar toggled for good runs its pass on the next frame", () => {
  const w = makeWorld();
  try {
    const base = quiet(w);
    w.toolbox.rect.right = w.tabs.rect.right = HIDDEN_LEFT + 62; // the collapsed width
    w.root.setAttribute("zen-sidebar-expanded", "true");
    w.mutate(w.root, "zen-sidebar-expanded");
    w.step(16);
    const done = w.since(base);
    assert.equal(done.passes, 1);
    assert.equal(done.positionPanel, 1, "the panel follows the new sidebar width");
    assert.equal(done.deferred, 0);
  } finally {
    w.dispose();
  }
});

test("a window resize is not held back by a reveal in progress", () => {
  const w = makeWorld();
  try {
    const base = quiet(w);
    w.fire("transitionrun", { target: w.toolbox, propertyName: "translate" });
    w.step(16);
    w.win.innerWidth = 2400;
    w.toolbox.rect.left = w.tabs.rect.left = 2400 - SIDEBAR_WIDTH;
    w.toolbox.rect.right = w.tabs.rect.right = 2400;
    w.fire("resize");
    w.step(16);
    assert.equal(w.stats.passes, base.passes + 1, "the resize pass ran although the transition is still running");
  } finally {
    w.dispose();
  }
});

test("requestSidebarLayout runs a pass on the next frame, during motion and inside the gap", () => {
  const w = makeWorld();
  try {
    const base = quiet(w);
    w.writeSidebarStyle();
    w.step(16);
    assert.equal(w.stats.passes, base.passes, "the rewrite alone only asks for a pass later");
    w.runtime.requestSidebarLayout();
    w.step(16);
    assert.equal(w.stats.passes, base.passes + 1, "the caller gets it on the next frame");
    w.runtime.requestSidebarLayout();
    w.step(16);
    assert.equal(w.stats.passes, base.passes + 2, "and again inside the gap");
    assert.equal(w.since(base).positionPanel, 2, "a pass a caller asked for always places the panel");
  } finally {
    w.dispose();
  }
});

test("a preference change is not held back by a reveal in progress", () => {
  const w = makeWorld();
  try {
    const base = quiet(w);
    w.fire("transitionrun", { target: w.toolbox, propertyName: "translate" });
    w.step(16);
    w.firePref("zen.view.sidebar-expanded");
    w.step(16);
    assert.equal(w.stats.passes, base.passes + 1);
  } finally {
    w.dispose();
  }
});

// ---- a pass that has nothing to do ---------------------------------------------------------------------------------
test("a pass that finds nothing changed places no panel and writes nothing on the root", () => {
  const w = makeWorld();
  try {
    const base = quiet(w);
    w.root.setAttribute("inFullscreen", "true"); // watched by the pass, but nothing it places from
    w.mutate(w.root, "inFullscreen");
    w.step(16);
    let done = w.since(base);
    assert.equal(done.passes, 1);
    assert.equal(done.positionPanel, 0, "the panel is already where this pass would put it");
    assert.equal(done.panelKept, 1);
    assert.equal(done.sync, 1, "the panel layer's own sync still runs");
    assert.equal(done.anyRootWrite, 0, "nothing on the root");
    assert.ok(!done.log.some((entry) => entry.startsWith("write:")), "and no style write at all: " + done.log.join(" "));
    w.root.setAttribute("zen-compact-sidebar-visible", "true"); // this one the panel is placed from
    w.mutate(w.root, "zen-compact-sidebar-visible");
    w.step(w.api.SIDEBAR_LAYOUT_GAP_MS + 16); // the pass before this one was a moment ago: passes stay spaced out
    done = w.since(base);
    assert.equal(done.passes, 2);
    assert.equal(done.positionPanel, 1);
    assert.equal(w.root.style.getPropertyValue("--zentral-safe-right"), "22px", "the 22 px the reveal bezel keeps");
  } finally {
    w.dispose();
  }
});

test("the panel is placed again when the sidebar itself has moved", () => {
  const w = makeWorld();
  try {
    const base = quiet(w);
    w.moveSidebar(1);
    w.root.setAttribute("zen-sidebar-hidden", "true"); // any watched change that comes with the new geometry
    w.mutate(w.root, "zen-sidebar-hidden");
    w.step(16);
    const done = w.since(base);
    assert.equal(done.passes, 1);
    assert.equal(done.positionPanel, 1);
    assert.equal(done.rootWrites, 1);
  } finally {
    w.dispose();
  }
});

test("one look at the sidebar per pass, also when its side has to be measured", () => {
  const w = makeWorld();
  try {
    quiet(w);
    w.root.removeAttribute("zen-right-side");
    w.prefs["zen.tabs.vertical.right-side"] = false;
    w.root.setAttribute("inFullscreen", "true");
    w.mutate(w.root, "inFullscreen");
    const base = w.baseline();
    w.step(16);
    const done = w.since(base);
    assert.equal(done.passes, 1);
    const looks = done.log.filter((entry) => entry === "read:style:navigator-toolbox").length;
    assert.equal(looks, 2, "resolved once, then read for the safe bounds: " + done.log.join(" "));
    assert.equal(w.api.panelLayoutKey !== undefined, true);
  } finally {
    w.dispose();
  }
});

// ---- what did not change -------------------------------------------------------------------------------------------
test("outside compact mode nothing waits: the panel keeps following the sidebar while it animates", () => {
  const w = makeWorld({ compact: false });
  try {
    const base = quiet(w);
    w.fire("transitionrun", { target: w.toolbox, propertyName: "translate" });
    for (let i = 0; i < 5; i++) w.step(16);
    assert.ok(w.stats.passes - base.passes >= 5, "a pass on every frame while the transition runs");
    assert.equal(w.stats.deferred, base.deferred, "nothing was held back");
    const during = w.stats.passes;
    w.fire("transitionend", { target: w.toolbox, propertyName: "translate" });
    w.step(16);
    assert.equal(w.stats.passes, during + 1, "one more pass when it ends");
    w.step(64);
    assert.equal(w.stats.passes, during + 1, "and then nothing");
  } finally {
    w.dispose();
  }
});

test("the panel layer can ask whether the sidebar is being slid: only a translation in compact mode counts", () => {
  const w = makeWorld();
  try {
    quiet(w);
    assert.equal(w.runtime.sidebarRevealMoving(), false, "nothing is moving");
    w.fire("transitionrun", { target: w.toolbox, propertyName: "width" });
    assert.equal(w.runtime.sidebarRevealMoving(), false, "a width change is real geometry, not a reveal");
    w.fire("transitionend", { target: w.toolbox, propertyName: "width" });
    const before = w.reporters["Sidebar layout"]().reveals;
    w.fire("transitionrun", { target: w.toolbox, propertyName: "translate" });
    assert.equal(w.runtime.sidebarRevealMoving(), true, "a translation of the sidebar is a reveal");
    w.runtime.sidebarRevealMoving();
    assert.equal(w.reporters["Sidebar layout"]().reveals, before + 1, "and it is counted once for the diagnostics line");
    w.fire("transitionend", { target: w.toolbox, propertyName: "translate" });
    assert.equal(w.runtime.sidebarRevealMoving(), false, "and it ends with the transition");
    w.fire("transitionrun", { target: w.toolbox, propertyName: "translate" });
    w.step(5000);
    assert.equal(w.runtime.sidebarRevealMoving(), false, "a transition whose end never arrives stops counting at its deadline");
    w.writeSidebarStyle();
    assert.equal(w.runtime.sidebarRevealMoving(), true, "a reveal driven from script rewrites the sidebar's inline style");
    w.step(w.api.SIDEBAR_LAYOUT_QUIET_MS);
    assert.equal(w.runtime.sidebarRevealMoving(), false, "until the sidebar has been still for the quiet period");
  } finally {
    w.dispose();
  }
});

test("outside compact mode the sidebar is never reported as being revealed", () => {
  const w = makeWorld({ compact: false });
  try {
    quiet(w);
    w.fire("transitionrun", { target: w.toolbox, propertyName: "translate" });
    w.writeSidebarStyle();
    assert.equal(w.runtime.sidebarRevealMoving(), false);
  } finally {
    w.dispose();
  }
});

test("teardown stops the tracking and takes the root variables away", () => {
  const w = makeWorld();
  try {
    quiet(w);
    assert.equal(w.root.style.getPropertyValue("--zentral-safe-left"), "44px");
    w.dispose();
    assert.equal(w.runtime.requestSidebarLayout, undefined);
    assert.equal(w.runtime.sidebarRevealMoving, undefined);
    assert.equal(w.root.style.getPropertyValue("--zentral-safe-left"), "");
    assert.equal(w.root.getAttribute("zentral-safe-layout"), null);
    assert.equal(w.root.getAttribute("zentral-native-sidebar-side"), null);
    assert.equal(w.prefObservers.length, 0);
    assert.ok(w.mutationObservers.every((observer) => observer.disconnected));
    assert.ok(w.resizeObservers.every((observer) => observer.disconnected));
    const passes = w.stats.passes;
    w.fire("transitionrun", { target: w.toolbox, propertyName: "translate" });
    w.fire("resize");
    w.mutate(w.toolbox, "style");
    w.step(200);
    assert.equal(w.stats.passes, passes, "nothing runs after teardown");
  } finally {
    w.dispose();
  }
});

test("the diagnostics line carries the counters and the three waits", () => {
  const w = makeWorld();
  try {
    const base = quiet(w);
    w.transition(0, 1);
    w.step(16);
    const report = w.reporters["Sidebar layout"]();
    assert.equal(report.passes, base.passes + 1);
    assert.equal(report.deferred, base.deferred + 1);
    assert.equal(report.rootWrites, base.rootWrites + 1);
    assert.equal(report.panelMoves, base.panelMoves + 1);
    assert.equal(report.throttled, base.throttled);
    assert.equal(report.compactMode, true);
    assert.equal(report.gapMs, 60);
    assert.equal(report.quietMs, 120);
    assert.equal(report.maxWaitMs, 1000);
    assert.equal(typeof report.lastMs, "number");
    assert.equal(typeof report.slowestMs, "number");
    // The probe reads this line as JSON: it has to stay one line of JSON.
    assert.equal(JSON.parse(JSON.stringify(report)).passes, report.passes);
  } finally {
    w.dispose();
  }
});

console.log(`\n${passed} sidebar layout budget tests passed`);
