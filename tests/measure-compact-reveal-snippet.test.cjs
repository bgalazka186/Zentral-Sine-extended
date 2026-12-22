"use strict";
/* tools/console/measure-compact-reveal.js is pasted into the Browser Console by the owner to measure the compact sidebar
 * reveal (lag, reveals that never happen, sidebar hiding too fast). It cannot be tried here against real Zen, so it is run
 * against a fake window: attribute changes, edge touches and frames are replayed and the report is checked. It must also
 * only OBSERVE: no layout reads (getBoundingClientRect throws in the fake), no writes. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const file = process.env.PROBE_FILE || path.join(__dirname, "..", "tools/console/measure-compact-reveal.js"); // PROBE_FILE: also run the one-line version
const src = fs.readFileSync(file, "utf8");
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

function world({ withZentral = true } = {}) {
  let clock = 0;
  const observers = new Set();
  class El {
    constructor(localName, id = "") { this.localName = localName; this.id = id; this.attrs = new Map(); }
    getAttribute(n) { return this.attrs.has(n) ? this.attrs.get(n) : null; }
    getAttributeNames() { return [...this.attrs.keys()]; }
    setAttribute(n, v) { this.attrs.set(n, String(v)); this._notify(n); }
    removeAttribute(n) { this.attrs.delete(n); this._notify(n); }
    _notify(n) { for (const o of observers) if (o.targets.has(this)) o.cb([{ attributeName: n, target: this }]); }
    getBoundingClientRect() { throw new Error("the probe must not force layout"); }
  }
  const root = new El("html"), toolbox = new El("navigator-toolbox", "navigator-toolbox"), side = new El("div", "zen-sidebar-top-buttons"), other = new El("div", "tabbar");
  const all = [toolbox, side, other];
  const listeners = [];
  const timers = [];
  let rafQueue = [];
  let reportRuns = 0;
  const copied = [];
  const logs = [];
  const w = {
    innerWidth: 1280, innerHeight: 800,
    performance: { now: () => clock },
    document: { documentElement: root, getElementById: (id) => all.find((e) => e.id === id) || null,
      querySelectorAll: (sel) => all.filter((e) => /sidebar/i.test(e.id) || e.id.startsWith("zen-")) },
    MutationObserver: class { constructor(cb) { this.cb = cb; this.targets = new Set(); observers.add(this); } observe(el) { this.targets.add(el); } disconnect() { this.targets.clear(); observers.delete(this); } },
    addEventListener: (type, fn, cap) => listeners.push({ type, fn, cap }),
    removeEventListener: (type, fn) => { const i = listeners.findIndex((l) => l.type === type && l.fn === fn); if (i >= 0) listeners.splice(i, 1); },
    requestAnimationFrame: (fn) => { rafQueue.push(fn); return rafQueue.length; },
    cancelAnimationFrame: () => { rafQueue = []; },
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
  };
  // The "Sidebar layout" line carries the P2 counters (deferred, rootWrites, panelMoves, panelKept, quietMs, maxWaitMs) as well; the probe prints the line as it is.
  if (withZentral) w.ZentralRuntime = { version: "3.4.3", diagnosticsReport: () => "x\n== Sidebar layout ==\n" + JSON.stringify({ passes: 27 + reportRuns * 10, throttled: 10 + reportRuns * 6, deferred: 4 + reportRuns * 3, rootWrites: 9 + reportRuns * 5, panelMoves: 2 + reportRuns, panelKept: 1, slowestMs: 7, lastMs: 6, compactMode: true, gapMs: 60, quietMs: 120, maxWaitMs: 1000 }) + "\n== next ==\n", };
  const prefs = { "zen.view.compact.hide-tabbar": true, "zen.view.sidebar-expanded": false, "zen.workspace.zentral.experimental.compact_window_entry_reveal": true, "zen.workspace.zentral.notes.language": "pl" };
  const Services = { wm: { getMostRecentWindow: () => w }, appinfo: { version: "1.25b" },
    prefs: { setStringPref:(k,v)=>{ prefs[k]=v; }, getChildList: () => Object.keys(prefs), getPrefType: (k) => (typeof prefs[k] === "boolean" ? 128 : 32), getBoolPref: (k) => prefs[k], getStringPref: (k) => prefs[k], getIntPref: (k) => prefs[k] } };
  const Cc = { "@mozilla.org/widget/clipboardhelper;1": { getService: () => ({ copyString: (t) => copied.push(require('./helpers/diagnostic-report.cjs').reportOutput(t)) }) } };
  const ctx = vm.createContext({ Services, Cc, Ci: { nsIClipboardHelper: {} }, console: { log: (...a) => logs.push(a.join(" ")), error: (...a) => logs.push("ERR " + a.join(" ")) }, Math, JSON, Set, Map, String, Number, RegExp });
  const run = () => vm.runInContext(src, ctx);
  return {
    w, root, toolbox, copied, logs, timers, listeners, run, observers, prefs,
    at(ms) { clock = ms; },
    fire(type, e) { for (const l of [...listeners]) if (l.type === type) l.fn(e); },
    frame(ts) { const q = rafQueue; rafQueue = []; for (const fn of q) fn(ts); },
    bumpLayout() { reportRuns++; },
  };
}

const STEP = 16; // a clean 62.5 Hz cadence: every normal frame is under the 16.7 ms line, with no rounding noise
// The frames a 60 Hz window would produce, with one 80 ms stall while the sidebar slides in.
function frameTimes() {
  const out = [];
  for (let t = 0; t <= 1200; t += STEP) out.push(t);
  out.push(1280); // the stall: 80 ms since the previous frame
  for (let t = 1280 + STEP; t <= 1400; t += STEP) out.push(t);
  return out;
}
function replay(x) {
  const frames = frameTimes();
  let i = 0;
  const upTo = (ms) => { while (i < frames.length && frames[i] <= ms) { x.at(frames[i]); x.frame(frames[i]); i++; } };
  upTo(990);
  x.at(990); x.fire("mousemove", { clientX: 1 });                       // touches the left edge
  upTo(1000);
  x.at(1000); x.fire("mouseover", { relatedTarget: null });             // enters the window
  upTo(1119);
  x.at(1120); x.root.setAttribute("zen-has-hover", "true");             // sidebar reveals 130 ms after the edge touch
  x.toolbox.setAttribute("style", "transform: translateX(-8px)"); x.toolbox.setAttribute("style", "transform: translateX(-4px)");
  upTo(1299);
  x.at(1300); x.root.removeAttribute("zen-has-hover");                  // hides after 180 ms: too fast
  upTo(1400);
  x.at(2900); x.fire("mousemove", { clientX: 1279 });                   // right edge
  x.at(3000); x.root.setAttribute("zen-has-hover", "true");
  x.at(4500); x.root.removeAttribute("zen-has-hover");
  x.at(4600); x.fire("mouseout", { relatedTarget: null });
  x.at(5000); x.root.setAttribute("zen-compact-mode", "true");          // a different attribute, never removed
  x.at(5100); x.root.setAttribute("data-unrelated", "1");               // not interesting: ignored
  return frames;
}

test("it starts, tells the owner what to do, and only observes (no layout read, no writes of its own)", () => {
  const x = world();
  const message = x.run();
  assert.match(message, /Measuring for 45 s \(label: zentral-on\)/);
  assert.equal(x.timers.length, 1);
  assert.equal(x.timers[0].ms, 45000);
  assert.equal(x.observers.size, 1);
  assert.equal([...x.observers][0].targets.size, 3, "root, toolbox and the one sidebar-looking element are watched; an unrelated element is not");
  assert.deepEqual([...x.listeners.map((l) => l.type)].sort(), ["mousemove", "mouseout", "mouseover"]);
  assert.equal(x.root.attrs.size, 0, "nothing was written to the window");
});
test("the report: versions, prefs, frame stats, attribute transitions, edge latency, layout counters", () => {
  const x = world();
  x.run();
  const frames = replay(x);
  x.at(7000);
  x.bumpLayout();
  x.timers[0].fn();
  assert.equal(x.copied.length, 1, "copied to the clipboard once");
  const text = x.copied[0];
  assert.match(text, /^COMPACT REVEAL PROBE  label=zentral-on  seconds=7/);
  assert.match(text, /zen=1\.25b  zentral=3\.4\.3  window=1280x800/);
  assert.match(text, /zen\.view\.compact\.hide-tabbar=true/);
  assert.match(text, /zen\.workspace\.zentral\.experimental\.compact_window_entry_reveal=true/);
  assert.doesNotMatch(text, /notes\.language/, "unrelated prefs are left out");
  assert.match(text, new RegExp("^all: n=" + (frames.length - 1) + " .* max=80ms over16\\.7=1 over33=1 over50=1$", "m"), "the 80 ms stall is the only slow frame");
  const activeN = frames.filter((t) => t >= 1120).length; // the frames from the first change on (all within 400 ms of a later change)
  assert.match(text, new RegExp("^active: n=" + activeN + " .* max=80ms over16\\.7=1 over33=1 over50=1$", "m"), "frames within 400 ms of a change are the active ones");
  assert.match(text, /^html@zen-has-hover {2}sets=2 removes=2 shown min\/med\/max=180\/1500\/1500ms under500ms=1/m, "the first reveal hid after 180 ms");
  assert.match(text, /^html@zen-compact-mode {2}sets=1 removes=0$/m);
  assert.doesNotMatch(text, /data-unrelated/);
  assert.match(text, /^navigator-toolbox: 2$/m, "style writes are counted per element, not logged");
  assert.match(text, /^edge at 990ms -> 130 ms$/m);
  assert.match(text, /^edge at 2900ms -> 100 ms$/m);
  assert.match(text, /\{"passes":27,.*"throttled":10,.*\}\n\{"passes":37,.*"throttled":16,/, "counters before and after");
  assert.match(text, /\{"passes":27,.*"deferred":4,"rootWrites":9,"panelMoves":2,"panelKept":1,.*"quietMs":120,"maxWaitMs":1000\}\n\{"passes":37,.*"deferred":7,"rootWrites":14,"panelMoves":3,"panelKept":1,.*"quietMs":120,"maxWaitMs":1000\}/, "the P2 counters travel with the line, so the owner's report shows them without a change to the probe");
  assert.match(text, /\d+ {2}window {2}cursor entered the window/);
  assert.match(text, /\d+ {2}window {2}cursor left the window/);
  assert.match(text, /\d+ {2}attr {2}html@zen-has-hover=true/);
  assert.match(text, /html@zen-has-hover=\(removed\)/);
});
test("stopping twice is harmless, listeners and observers are released, and a second run replaces the first", () => {
  const x = world();
  x.run();
  x.at(1000);
  const first = x.w.__compactRevealProbe.stop();
  assert.ok(typeof first === "string");
  assert.equal(x.w.__compactRevealProbe.stop(), null);
  assert.equal(x.listeners.length, 0);
  assert.equal(x.observers.size, 0);
  x.run(); x.run(); // the second run stops the first one
  assert.equal(x.observers.size, 1);
  assert.equal(x.listeners.length, 3);
});
test("it works without Zentral loaded, and without any edge touch or attribute change", () => {
  const x = world({ withZentral: false });
  x.run();
  x.at(3000);
  x.timers[0].fn();
  const text = x.copied[0];
  assert.match(text, /zentral=none/);
  assert.match(text, /\(no relevant attribute changed\)/);
  assert.match(text, /\(the cursor never touched the left or right edge\)/);
  assert.match(text, /^all: no frames$/m);
  assert.match(text, /^null\nnull$/m, "no Zentral counters");
});
test("only completed runs enter the bounded profile comparison", () => {
  const x=world(), key="zen.workspace.zentral.diagnostics.reveal_history";
  x.run(); x.frame(0); x.frame(16); x.at(300); x.w.__compactRevealProbe.stop();
  assert.equal(x.prefs[key],undefined);
  x.prefs[key]="damaged";
  for(let i=0;i<10;i++) {
    x.at(i*50000); x.run(); x.frame(0); x.frame(16); x.at(i*50000+45000);
    assert.match(x.w.__compactRevealProbe.stop(), /completed reveal runs/);
  }
  const rows=JSON.parse(x.prefs[key]); assert.equal(rows.length,8);
  assert.deepEqual(rows[0],["zentral-on","1.25b","1280x800",0,1,16,0,0]);
});
test("the label and duration are editable at the top of the file", () => {
  if (process.env.PROBE_FILE) return; // the one-line version has them inline as strings
  assert.match(src, /const LABEL = "zentral-on";/);
  assert.match(src, /const SECONDS = 45;/);
});
console.log(`\n${passed} passed`);
