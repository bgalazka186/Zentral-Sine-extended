"use strict";
/* The measurement harness — extension/performance/ZentralPerfHarness.uc.js.
 *
 * Real Zen cannot run here, so the real file is replayed against a fake window, a fake runtime (snapshot, suspend,
 * resume, setAvailable), fake preferences with the real default and a fake kernel32. What is checked is what
 * docs/perf-harness-design.md promises: the harness is inert until it is called; one row measures what the window
 * did; the audit and the series suspend and resume only what they may; every exit puts the level and every
 * suspended feature back; nothing but the level is ever written.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const PREF = "zen.workspace.zentral.hardcore_level";
const SOURCE = fs.readFileSync(path.join(__dirname, "..", "extension/performance/ZentralPerfHarness.uc.js"), "utf8");

let passed = 0;
const test = async (name, fn) => {
  await fn();
  passed++;
  console.log("ok -", name);
};
// Objects made in the vm realm have another Object.prototype: compare their plain shape.
const plain = (value) => JSON.parse(JSON.stringify(value));
const count = (text, pattern) => (text.match(pattern) || []).length;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// A loaded machine can be slow to reach a state: wait for it instead of sleeping a fixed time.
const until = async (predicate, ms = 3000) => {
  const deadline = performance.now() + ms;
  while (!predicate() && performance.now() < deadline) await wait(5);
  return predicate();
};

// The catalog's whole features, in catalog order, plus one that is switched off.
const FEATURES = [
  { id: "apps", state: "active" },
  { id: "base-bridge", state: "active", requires: ["apps"] },
  { id: "panels", state: "active", requires: ["apps", "base-bridge"], sources: ["geometry"] },
  { id: "panel-enhancements", state: "active", requires: ["panels", "base-bridge"] },
  { id: "geometry", state: "active", part: true },
  { id: "extension-settings", state: "active", part: true },
  { id: "colorful-folders", state: "active" },
  { id: "library-resize", state: "dormant" },
  { id: "compact-hover", state: "active" },
  { id: "logger", state: "active" },
  { id: "theme-service", state: "active" },
  { id: "tab-groups", state: "active" },
  { id: "notes", state: "active" },
  { id: "rss", state: "active" },
  { id: "startup", state: "active" },
  { id: "tab-drag", state: "active" },
  { id: "tab-unload", state: "active" },
  { id: "boost", state: "active" },
  { id: "video", state: "active" },
  { id: "widgets", state: "active" },
  { id: "perf-harness", state: "active" },
  { id: "hardcore", state: "active" },
  { id: "switched-off", state: "disabled" },
];
const CANDIDATES = ["colorful-folders", "library-resize", "compact-hover", "logger", "theme-service", "tab-groups", "startup", "tab-drag", "tab-unload", "boost"];
const SAFE = ["video", "rss", "widgets", "notes"];

function world({ os = "WINNT", ctypesSource = "module", saved = null, startupLevel = 0, longTasks = false, onResume = null, liveAfter = Infinity, liveEnd = {}, others = [], ready = true, inheritedTimers = false, noFrames = false } = {}) {
  // What a test may change while the window is live.
  const hooks = { onInterval: null };
  const writes = [], logs = [], clipboard = [], warns = [], observers = [], perfObservers = [], paints = [], calls = [], events = [];
  const timers = { created: 0 };
  const listeners = new Map();
  const reporters = new Map();
  const user = new Map();
  // The real preference is a string enumeration whose schema default is "off".
  const defaults = new Map([[PREF, { type: 32, value: "off" }]]);
  if (saved !== null) user.set(PREF, { type: typeof saved === "string" ? 32 : typeof saved === "number" ? 64 : 128, value: saved });
  const entry = (name) => user.get(name) || defaults.get(name) || null;
  const read = (name, type) => {
    const found = entry(name);
    if (!found || found.type !== type) throw new Error("not that kind of preference: " + name);
    return found.value;
  };
  const write = (kind, type) => (name, value) => {
    writes.push([kind, name, value]);
    if (hooks.writeThrows) throw new Error("the preference service refused the write");
    user.set(name, { type, value });
  };
  const Services = {
    appinfo: { OS: os, version: "1.25b" },
    // Other browser windows, as Services.wm hands them out: this window first, then `others`.
    wm: others.length
      ? {
          getEnumerator: () =>
            hooks.enumerator === "hasMoreElements"
              ? (() => {
                  const list = [win, ...others];
                  let i = 0;
                  return { hasMoreElements: () => i < list.length, getNext: () => list[i++] };
                })()
              : {
                  *[Symbol.iterator]() {
                    yield win;
                    yield* others;
                  },
                },
        }
      : undefined,
    prefs: {
      // A preference store that stops answering: the harness must still put the saved level back.
      getPrefType: (name) => hooks.levelReadThrows ? (() => { throw new Error("the preference service is unavailable"); })() : entry(name)?.type || 0,
      prefHasUserValue: (name) => user.has(name),
      getStringPref: (name) => read(name, 32),
      getIntPref: (name) => read(name, 64),
      getBoolPref: (name) => read(name, 128),
      setStringPref: write("string", 32),
      setIntPref: write("int", 64),
      setBoolPref: write("bool", 128),
      clearUserPref: (name) => {
        writes.push(["clear", name]);
        user.delete(name);
      },
    },
  };
  // The fake CPU burns a fixed share of the wall clock: the process half a core, the main thread a quarter.
  const SHARE = { GetProcessTimes: 0.5, GetThreadTimes: 0.25 };
  const C = {
    bool: { t: "bool" },
    voidptr_t: { t: "voidptr_t" },
    uint32_t: { t: "uint32_t" },
    winapi_abi: "winapi",
    StructType: (name, fields) => {
      const T = function () {
        for (const field of fields) this[Object.keys(field)[0]] = 0;
      };
      T.ptr = { t: name + ".ptr" };
      T.prototype.address = function () {
        return { struct: name, self: this };
      };
      return T;
    },
    open: (dll) => ({
      declare: (name, abi, ret, ...args) => (...params) => {
        calls.push({ dll, name, abi, ret: ret.t, args: args.map((a) => a.t) });
        if (!(name in SHARE)) return { handle: name };
        const units = Math.round(performance.now() * SHARE[name] * 10000); // 100 ns units
        // GetProcessTimes(handle, creation, exit, kernel, user): the fourth argument is the kernel time.
        const kernel = params[3].self;
        kernel.low = units % 4294967296;
        kernel.high = Math.floor(units / 4294967296);
        return true;
      },
      close: () => {},
    }),
  };

  let registration = null;
  let snapshots = 0;
  const rows = new Map(FEATURES.map((f) => [f.id, { ...f }]));
  const availability = new Map([...rows.values()].map((r) => [r.id, r.state !== "dormant"]));
  const live = new Map(
    Object.entries({
      notes: { cleanups: 5, timers: 2, frames: 0 },
      widgets: { cleanups: 3, timers: 0, frames: 1 },
    }),
  );
  const runtime = {
    version: "3.4.3",
    hardcore: { pref: PREF, startupLevel },
    register(def) {
      registration = def;
    },
    registerDiagnosticReporter(name, fn) {
      reporters.set(name, fn);
      return () => reporters.delete(name);
    },
    // The count the liveAfter option is compared with: the test calls it before a row starts.
    resetSnapshots() {
      snapshots = 0;
    },
    snapshot() {
      snapshots++;
      // The same two fields as loader/ZentralRuntime.js.
      return {
        ready,
        startupStage: ready ? "ready" : "waiting-native-restoration",
        features: [...rows.values()].map((r) => ({
          ...r,
          available: availability.get(r.id) !== false,
          live: ["active", "dormant"].includes(r.state)
            ? (snapshots > liveAfter && liveEnd[r.id]) || live.get(r.id) || { cleanups: 2, timers: 0, frames: 0 }
            : null,
        })),
      };
    },
    // The same contract as loader/ZentralRuntime.js.
    suspend(id) {
      const row = rows.get(id);
      if (!row || row.part || !["active", "dormant"].includes(row.state)) return false;
      row.state = "suspended";
      availability.set(id, false);
      events.push("suspend:" + id);
      return true;
    },
    resume(id) {
      const row = rows.get(id);
      if (!row || row.state !== "suspended") return false;
      availability.set(id, true);
      // onResume answers true (came back), false (failed) or a state the runtime would leave it in.
      const verdict = onResume ? onResume(id) : true;
      const comesBack = verdict !== false;
      row.state = typeof verdict === "string" ? verdict : comesBack ? "active" : "failed";
      if (!comesBack && typeof verdict !== "string") row.error = "postcondition failed";
      events.push("resume:" + id);
      return true;
    },
    setAvailable(id, value) {
      availability.set(id, !!value);
      const row = rows.get(id);
      if (!row) return;
      if (!value && ["registered", "active"].includes(row.state)) row.state = "dormant";
      else if (value && row.state === "dormant") row.state = "active";
    },
  };

  let win = {
    innerWidth: 2560,
    innerHeight: 1440,
    navigator: { hardwareConcurrency: 8 },
    performance: { now: () => performance.now() },
    document: { nodeName: "#document", id: "" },
    setTimeout: (fn, ms) => {
      timers.created++;
      return setTimeout(fn, ms);
    },
    clearTimeout: (id) => clearTimeout(id),
    setInterval: (fn, ms) => {
      timers.created++;
      // Called when the harness starts the 100 ms timer of a row, which is after it has installed its wrappers.
      if (hooks.onInterval) hooks.onInterval();
      return setInterval(fn, ms);
    },
    clearInterval: (id) => clearInterval(id),
    // A window that is not being painted never calls the frame callback back.
    requestAnimationFrame: (fn) => {
      timers.created++;
      return noFrames ? 0 : setTimeout(() => fn(performance.now()), 16);
    },
    cancelAnimationFrame: (id) => {
      if (!noFrames) clearTimeout(id);
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
      // The window paints twice while the harness listens.
      if (type === "MozAfterPaint")
        for (const delay of [5, 10])
          setTimeout(() => {
            if (!listeners.get(type)?.has(fn)) return;
            paints.push(type);
            fn({ type });
          }, delay);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    MutationObserver: class {
      constructor(callback) {
        this.callback = callback;
        observers.push(this);
      }
      observe(target, options) {
        this.target = target;
        this.options = options;
        setTimeout(() => {
          if (this.disconnected) return;
          this.callback([
            { type: "attributes", attributeName: "style", target: { id: "navigator-toolbox", nodeName: "toolbar" } },
            { type: "childList", target: { id: "", nodeName: "tab" } },
          ]);
        }, 5);
      }
      disconnect() {
        this.disconnected = true;
      }
    },
  };
  // A window whose timer functions are inherited from its prototype, as they are in a real window.
  if (inheritedTimers) {
    const derived = Object.create(win);
    for (const name of ["ZentralRuntime"]) derived[name] = win[name];
    win = derived;
  }
  const originals = { setTimeout: win.setTimeout, setInterval: win.setInterval, requestAnimationFrame: win.requestAnimationFrame };
  // The harness registers through window.ZentralRuntime and works with the runtime init hands it.
  win.ZentralRuntime = runtime;
  if (longTasks) {
    win.PerformanceObserver = class {
      constructor(callback) {
        this.callback = callback;
        perfObservers.push(this);
      }
      observe(options) {
        this.options = options;
        setTimeout(() => {
          if (this.disconnected) return;
          this.callback({ getEntries: () => [{ duration: 120 }, { duration: 80 }] });
        }, 5);
      }
      disconnect() {
        this.disconnected = true;
      }
    };
    win.PerformanceObserver.supportedEntryTypes = ["longtask", "paint"];
  }

  // The feature scope: what the runtime hands to init.
  const lifecycle = {
    active: true,
    cleanups: [],
    timers: new Set(),
    own(fn) {
      lifecycle.cleanups.push(fn);
      return () => {};
    },
    setTimeout(fn, ms) {
      if (!lifecycle.active) return null;
      const id = win.setTimeout(fn, ms);
      lifecycle.timers.add(id);
      return id;
    },
    clearTimeout(id) {
      win.clearTimeout(id);
      lifecycle.timers.delete(id);
    },
    destroy() {
      lifecycle.active = false;
      for (const id of lifecycle.timers) clearTimeout(id);
      lifecycle.timers.clear();
      for (const fn of [...lifecycle.cleanups].reverse()) fn();
      lifecycle.cleanups.length = 0;
    },
  };

  const sandbox = {
    window: win,
    document: win.document,
    Services,
    Cc: {
      "@mozilla.org/widget/clipboardhelper;1": { getService: () => ({ copyString: (text) => clipboard.push(text) }) },
      // The component that puts ctypes on the scope it is called with (toolkit/components/ctypes/ctypes.sys.mjs).
      ...(ctypesSource === "component"
        ? {
            "@mozilla.org/jsctypes;1": {
              createInstance: () => (scope) => {
                scope.ctypes = C;
              },
            },
          }
        : {}),
    },
    Ci: { nsIClipboardHelper: "clipboard" },
    ChromeUtils: {
      importESModule: (uri) => {
        // The URI the browser's own modules import js-ctypes from.
        if (uri !== "moz-src:///toolkit/components/ctypes/ctypes.sys.mjs") throw new Error("no such module: " + uri);
        if (ctypesSource !== "module") throw new Error("the ctypes module is missing");
        return { ctypes: C };
      },
    },
    console: {
      log: (...args) => logs.push(args.join(" ")),
      warn: (...args) => warns.push(args.join(" ")),
      error: (...args) => warns.push(args.join(" ")),
    },
  };
  if (ctypesSource === "global") sandbox.ctypes = C;
  return {
    sandbox, win, originals, Services, runtime, lifecycle, rows, availability, user, defaults,
    writes, logs, clipboard, warns, observers, perfObservers, paints, calls, events, timers, listeners, reporters, hooks,
    get registration() {
      return registration;
    },
  };
}

function boot(opts = {}) {
  const w = world(opts);
  vm.runInNewContext(opts.source || SOURCE, w.sandbox, { filename: "ZentralPerfHarness.uc.js" });
  assert.equal(typeof w.registration?.init, "function", "the file did not register a feature");
  const cleanup = w.registration.init({ lifecycle: w.lifecycle, runtime: w.runtime });
  // What the runtime does with the disposer init returns.
  w.lifecycle.own(cleanup);
  return { ...w, cleanup, api: w.win.ZentralPerfHarness };
}
const state = (w, id) => w.rows.get(id).state;
const fast = { seconds: 0.02, settleMs: 1, countdownMs: 10 };

(async () => {
  await test("the file is valid JavaScript, registers perf-harness and is inert until it is called", () => {
    assert.doesNotThrow(() => new vm.Script(SOURCE));
    const w = boot();
    assert.equal(w.registration.id, "perf-harness");
    assert.equal(w.registration.verify(), true, "the runtime's postcondition holds");
    assert.deepEqual(Object.keys(w.api).sort(), ["audit", "auditedList", "busy", "measure", "report", "run", "safeList", "status", "stop"]);
    assert.equal(w.api.busy(), false);
    assert.deepEqual(plain(w.api.safeList()), SAFE);
    assert.deepEqual(plain(w.api.auditedList()), []);
    assert.equal(w.api.report(), "");
    // Inert: no timer, no listener, no observer, no wrapper, no CPU reader.
    assert.equal(w.timers.created, 0, "a timer was created at start-up");
    assert.equal(w.listeners.size, 0, "a listener was added at start-up");
    assert.equal(w.observers.length, 0);
    assert.equal(w.calls.length, 0, "kernel32 was opened at start-up");
    assert.equal(w.win.setTimeout, w.originals.setTimeout);
    assert.equal(w.win.setInterval, w.originals.setInterval);
    assert.equal(w.win.requestAnimationFrame, w.originals.requestAnimationFrame);
    assert.deepEqual(plain(w.api.status()), {
      running: false, pass: null, rows: 0, suspended: [], audited: [], broken: [], inert: false, level: "off", lastRun: null,
    });
    assert.equal(w.reporters.get("Performance harness")().state, "idle", "one diagnostics reporter, and it says idle");
    // A standalone window has no runtime to measure.
    const bare = { window: {} };
    vm.runInNewContext(SOURCE, bare);
    assert.equal(bare.window.ZentralPerfHarness, undefined);
  });

  await test("the safe list, the never list and the console API are the ones the design names", () => {
    assert.match(SOURCE, /const SAFE = \["video", "rss", "widgets", "notes"\];/);
    assert.match(SOURCE, /const NEVER = new Set\(\["apps", "base-bridge", "panels", "panel-enhancements", "hardcore", "perf-harness"\]\);/);
    assert.match(SOURCE, /targets: options\.targets === undefined \? "safe" : options\.targets/);
    assert.match(SOURCE, /const LIMITS = \{ seconds: 600, settleMs: 60000, auditMs: 10000, countdownMs: 60000, top: 10 \};/);
    assert.match(SOURCE, /value === "audited" \? \[\.\.\.SAFE, \.\.\.audited\]/);
    assert.match(SOURCE, /registerDiagnosticReporter\?\.\("Performance harness"/);
    assert.match(SOURCE, /verify: \(\) => typeof window\.ZentralPerfHarness\?\.run === "function"/);
    for (const id of [...SAFE, ...CANDIDATES]) assert.match(SOURCE, new RegExp(`["']?${id}["']?: "`), id + " has no pass-4 action");
  });

  await test("measure() takes one row of what the resting window did, and leaves nothing behind", async () => {
    const w = boot({ longTasks: true });
    const report = await w.api.measure({ seconds: 0.6 });
    assert.equal(w.logs.length, 1, "the report is printed once");
    assert.equal(w.clipboard.length, 1, "and copied once");
    assert.equal(w.clipboard[0], report);
    assert.match(report, /^ZENTRAL PERF HARNESS {2}\d{4}-\d\d-\d\dT[\d:.]+Z {2}seconds\/row=0\.6 {2}passes=single measurement\n/);
    assert.match(report, /zen=1\.25b {2}zentral=3\.4\.3 {2}window=2560x1440 {2}cores=8 {2}cpu=kernel32 GetProcessTimes \+ GetThreadTimes/);
    assert.match(report, /cpu is the parent process \(the browser UI\) and its main thread; web content runs in other processes and is not counted/);
    assert.match(report, /the harness's own cost \(one frame loop, one 100 ms timer, one document observer, the timer wrappers\) and the open Browser Console are inside every number/);
    assert.match(report, /== single measurement == {2}\(0\.6\d? s\)/);
    // The fake burns half a core in the process and a quarter on the main thread, so the machine shares are an
    // eighth of that. One decimal of tolerance: the CPU reading and the wall-clock reading are not the same call.
    assert.match(report, / {2}cpu: process 5\d(?:\.\d)?% of one core \(6\.\d% of the machine\) · main thread 2\d(?:\.\d)?% of one core \(3\.\d% of the machine\)/);
    assert.match(report, / {2}paints: 2 \([23]\.\d\/s\)/);
    assert.match(report, / {2}frames: n=\d+ mean=[\d.]+ms p95=[\d.]+ms max=[\d.]+ms over50=\d+/);
    assert.match(report, / {2}100 ms timer late by: n=\d+ mean=[\d.]+ms max=[\d.]+ms over50=\d+/);
    assert.match(report, / {2}timers: created 0 \(timeout 0, interval 0, raf 0\) · fired 0 · callback time 0 ms · late mean 0 ms, max 0 ms/);
    assert.match(report, / {2}mutations: 2 \([23]\.\d\/s\) {2}attributes 1 {2}childList 1 {2}characterData 0/);
    assert.match(report, / {4}by kind: @style 1, childList 1/);
    assert.match(report, / {4}by target: #navigator-toolbox 1, tab 1/);
    assert.match(report, / {2}long tasks: longtask n=2 total=200ms max=120ms/);
    assert.match(report, / {2}held at rest: notes 2 timer\(s\) · widgets 1 frame\(s\) · 22 feature\(s\) hold 48 cleanups/);
    assert.match(report, /SUMMARY {2}row \| main thread % of machine \| Δ main thread \| paints\/s \| mutations\/s \| timers fired \| frames over 50 ms \| max late ms/);
    assert.match(report, /^single measurement \| 3\.\d \| — \| [23]\.\d \| [23]\.\d \| 0 \| \d+ \| [\d.]+$/m);
    // The CPU reader is the real one: kernel32, the winapi ABI, a FILETIME for each of the four outputs.
    for (const name of ["GetProcessTimes", "GetThreadTimes"]) {
      const call = w.calls.find((c) => c.name === name);
      assert.equal(call.dll, "kernel32.dll");
      assert.equal(call.abi, "winapi");
      assert.equal(call.ret, "bool");
      assert.deepEqual(call.args, ["voidptr_t", "FILETIME.ptr", "FILETIME.ptr", "FILETIME.ptr", "FILETIME.ptr"]);
    }
    assert.deepEqual([...new Set(w.calls.filter((c) => /Times$/.test(c.name)).map((c) => c.name))].sort(), ["GetProcessTimes", "GetThreadTimes"]);
    // Nothing is left behind.
    assert.equal(w.observers.length, 1);
    assert.equal(w.observers[0].disconnected, true);
    assert.equal(w.observers[0].target, w.win.document);
    assert.deepEqual(plain(w.observers[0].options), { subtree: true, childList: true, attributes: true, characterData: true });
    assert.equal(w.perfObservers.length, 1);
    assert.equal(w.perfObservers[0].disconnected, true);
    assert.deepEqual(plain(w.perfObservers[0].options), { type: "longtask", buffered: false });
    assert.equal(w.paints.length, 2, "two paints, and no more after the listener was removed");
    for (const [type, set] of w.listeners) assert.equal(set.size, 0, type + " listener left");
    assert.equal(w.win.setTimeout, w.originals.setTimeout);
    assert.equal(w.win.setInterval, w.originals.setInterval);
    assert.equal(w.win.requestAnimationFrame, w.originals.requestAnimationFrame);
    assert.deepEqual(w.writes, [], "a single measurement writes no preference");
    assert.equal(plain(w.api.status()).running, false);
  });

  await test("the timer wrappers count the window's own timers, not the harness's, and are removed afterwards", async () => {
    const w = boot();
    let ticks = 0,
      timeouts = 0,
      frames = 0;
    const spin = () => {
      const until = performance.now() + 2;
      while (performance.now() < until);
    };
    setTimeout(() => {
      const id = w.win.setInterval(() => {
        ticks++;
        spin();
      }, 20);
      w.win.setTimeout(() => {
        timeouts++;
        spin();
      }, 30);
      w.win.requestAnimationFrame(() => {
        frames++;
        spin();
      });
      setTimeout(() => w.win.clearInterval(id), 200);
    }, 10);
    const report = await w.api.measure({ seconds: 0.4 });
    const line = report.match(/ {2}timers: (.*)/)[1];
    assert.match(line, /^created 3 \(timeout 1, interval 1, raf 1\) · fired \d+ · callback time [\d.]+ ms · late mean [\d.]+ ms, max [\d.]+ ms$/);
    assert.ok(ticks >= 5 && timeouts === 1 && frames === 1, `the wrapped timers ran as usual: ${ticks} ticks, ${timeouts} timeout, ${frames} frame`);
    const fired = Number(line.match(/· fired (\d+)/)[1]);
    assert.ok(fired >= ticks + 2, "every wrapped callback is counted once");
    assert.ok(Number(line.match(/callback time ([\d.]+) ms/)[1]) >= ticks * 1.5, "and the time its callback took is measured");
    assert.equal(w.win.setTimeout, w.originals.setTimeout);
    assert.equal(w.win.setInterval, w.originals.setInterval);
    assert.equal(w.win.requestAnimationFrame, w.originals.requestAnimationFrame);
    // A timer created after the row is not counted.
    await new Promise((resolve) => w.win.setTimeout(resolve, 5));
    assert.equal(w.api.report(), report);
  });

  await test("a row says what every feature holds, and when that changed during the row", async () => {
    const w = boot({ liveAfter: 2, liveEnd: { notes: { cleanups: 5, timers: 0, frames: 0 }, rss: { cleanups: 2, timers: 1, frames: 0 } } });
    w.runtime.resetSnapshots();
    // measure() asks whether the runtime is ready (snapshot 1), then reads what is held when the row begins
    // (snapshot 2, still the old numbers) and when it ends (snapshot 3, the new ones).
    const report = await w.api.measure({ seconds: 0.05 });
    assert.match(report, / {2}held at rest: rss 1 timer\(s\) · widgets 1 frame\(s\) · 22 feature\(s\) hold 48 cleanups/);
    // A window that is not being painted says why there is no frame figure.
    const dark = boot({ noFrames: true });
    const darkReport = await dark.api.measure({ seconds: 0.05 });
    assert.match(darkReport, / {2}frames: none \(no animation frame fired during this row: the window was not being painted\)/);
    // A hidden window says it was hidden, which is not the same thing.
    const hidden = boot({ noFrames: true });
    hidden.win.document.hidden = true;
    const hiddenReport = await hidden.api.measure({ seconds: 0.05 });
    assert.match(hiddenReport, / {2}frames: none \(the window was hidden or minimized, so it was not being painted: no frame and no paint figure here\)/);
    assert.match(darkReport, /^single measurement \| 3\.\d \| — \| n\/a \| n\/a \| 0 \| n\/a \| n\/a$/m);
    assert.match(report, /== single measurement == {2}\(0\.0\d s\)/, "a short row keeps two decimals");
    assert.match(report, / {2}held when the row began: notes 2 timer\(s\) · widgets 1 frame\(s\) · 22 feature\(s\) hold 48 cleanups/);
  });

  await test("not Windows, or no ctypes: the CPU column says n/a and the row is still taken", async () => {
    for (const opts of [{ os: "Darwin" }, { ctypesSource: "none" }]) {
      const w = boot(opts);
      const report = await w.api.measure({ seconds: 0.05 });
      assert.match(report, /cpu=n\/a/);
      assert.match(report, / {2}cpu: n\/a/);
      assert.match(report, /^single measurement \| n\/a \| — \|/m);
      assert.equal(w.calls.length, 0, "kernel32 is never opened");
      assert.deepEqual(w.warns, []);
    }
    // An older build with the bare global is used as it is. (A 50 ms row is short enough for the sampling gap
    // between the CPU reading and the wall-clock reading to show in the first decimal.)
    const global = boot({ ctypesSource: "global" });
    assert.match(await global.api.measure({ seconds: 0.05 }), /cpu: process 50(?:\.\d)?% of one core/);
    // A build whose module cannot be imported: the component is asked instead.
    const component = boot({ ctypesSource: "component" });
    assert.match(await component.api.measure({ seconds: 0.05 }), /cpu: process 50(?:\.\d)?% of one core/);
    assert.deepEqual(component.warns, []);
    assert.equal(component.calls.length, 8, "the process and the main thread were sampled twice each");
  });

  await test("audit() suspends and resumes every candidate once, and says what it skipped", async () => {
    const w = boot();
    const result = plain(await w.api.audit({ settleMs: 1 }));
    assert.deepEqual(result.tested, CANDIDATES);
    assert.deepEqual(result.ok, CANDIDATES);
    assert.deepEqual(result.failed, []);
    assert.deepEqual(result.skipped, [
      { id: "apps", why: "never suspended by the harness" },
      { id: "base-bridge", why: "never suspended by the harness" },
      { id: "panels", why: "never suspended by the harness" },
      { id: "panel-enhancements", why: "never suspended by the harness" },
      { id: "geometry", why: "a panel part is never suspended on its own" },
      { id: "extension-settings", why: "a panel part is never suspended on its own" },
      { id: "notes", why: "already on the safe list" },
      { id: "rss", why: "already on the safe list" },
      { id: "video", why: "already on the safe list" },
      { id: "widgets", why: "already on the safe list" },
      { id: "perf-harness", why: "never suspended by the harness" },
      { id: "hardcore", why: "never suspended by the harness" },
      { id: "switched-off", why: "state disabled" },
    ]);
    // One suspension and one resume each, in that order.
    assert.deepEqual(w.events, CANDIDATES.flatMap((id) => ["suspend:" + id, "resume:" + id]));
    // Everything is as it was: the dormant feature is dormant and unavailable again.
    for (const [id, row] of w.rows) assert.equal(row.state, FEATURES.find((f) => f.id === id).state, id);
    assert.equal(w.availability.get("library-resize"), false);
    assert.deepEqual(plain(w.api.auditedList()), CANDIDATES);
    assert.deepEqual(plain(w.api.status()).suspended, []);
    assert.deepEqual(w.writes, [], "the audit writes no preference");
    assert.deepEqual(plain(w.reporters.get("Performance harness")().lastAudit), { ok: CANDIDATES, failed: [] });
    // One line in the console, for the owner to read out loud.
    assert.deepEqual(w.logs, [`[perf harness] audit: tested=${CANDIDATES.length} ok=${CANDIDATES.join(",")} failed=(none) skipped=13`]);
  });

  await test("a feature that does not come back is reported by name and is not touched again in this window", async () => {
    const w = boot({ onResume: (id) => id !== "tab-drag" });
    const result = plain(await w.api.audit({ settleMs: 1 }));
    assert.deepEqual(result.failed, [{ id: "tab-drag", why: "came back as failed (postcondition failed)" }]);
    assert.equal(result.ok.includes("tab-drag"), false);
    assert.equal(result.ok.length, CANDIDATES.length - 1);
    assert.deepEqual(plain(w.api.status()).broken, ["tab-drag"]);
    assert.equal(state(w, "tab-drag"), "failed", "it is left as the runtime left it");

    const again = plain(await w.api.audit({ settleMs: 1 }));
    assert.equal(again.tested.includes("tab-drag"), false);
    assert.deepEqual(again.skipped.find((s) => s.id === "tab-drag"), { id: "tab-drag", why: "did not come back earlier" });

    const report = await w.api.run({ ...fast, passes: [0, 2, 3], targets: ["tab-drag", "notes"] });
    assert.match(report, /note: tab-drag did not come back from an earlier suspension and is left alone\./);
    assert.match(report, /did not come back, left alone for this window: tab-drag/);
    assert.equal(count(report, /^== 2 · without notes ==/gm), 1);
    assert.equal(count(w.events.join(" "), /suspend:tab-drag\b/g), 1, "it was suspended once, in the audit, and never again");
    // It was already broken when the series resolved its targets: it is not one of them, and has no row.
    assert.equal(count(report, /^== 3 · only notes back ==/gm), 1);
    assert.equal(count(report, /^== 3 · only tab-drag back ==/gm), 0);

    // A feature that breaks during the series itself (a safe-list module, so no audit is needed): pass 3 leaves
    // it out of the all-out row and says so.
    const late = boot({ onResume: (id) => id !== "notes" });
    const lateReport = await late.api.run({ ...fast, passes: [2, 3], targets: ["notes", "rss"] });
    assert.match(lateReport, /== pass 2 · notes == {2}skipped: did not come back \(failed\); it is left alone from here on/);
    assert.match(lateReport, /== pass 3 · notes == {2}skipped: left alone: it did not come back earlier/);
    assert.equal(count(lateReport, /^== 3 · only rss back ==/gm), 1);
    assert.equal(count(lateReport, /^== 3 · only notes back ==/gm), 0);
    assert.equal(count(late.events.join(" "), /suspend:notes\b/g), 1, "and it is never suspended again");
    assert.deepEqual(plain(late.api.status()).broken, ["notes"]);
    assert.equal(state(late, "rss"), "active", "the other target is back");
  });

  await test("run() measures the five passes over the safe list, writes only the level, and puts everything back", async () => {
    const w = boot();
    const report = await w.api.run(fast);
    assert.match(report, /^ZENTRAL PERF HARNESS .*seconds\/row=0\.02 {2}passes=0,1,2,3,4\n/);
    // 0: one row. 1: one row. 2: one row per target. 3: the all-out row and one row per target. 4: the top three.
    assert.equal(count(report, /^== /gm), 1 + 1 + SAFE.length + 1 + SAFE.length + 3);
    assert.equal(count(report, /^== 0 · wrappers only ==/gm), 1);
    assert.equal(count(report, /^== 1 · whole mod, live \(level 2\) ==/gm), 1);
    assert.deepEqual(report.match(/^== 2 · without ([\w-]+) ==/gm), SAFE.map((id) => `== 2 · without ${id} ==`));
    assert.equal(count(report, /^== 3 · all listed features out ==/gm), 1);
    assert.deepEqual(report.match(/^== 3 · only ([\w-]+) back ==/gm), SAFE.map((id) => `== 3 · only ${id} back ==`));
    assert.equal(count(report, /^== 4 · /gm), 3);
    assert.equal(count(report, /^SUMMARY/m), 1);
    // Pass 4 asked for the action, with a countdown.
    const asked = w.logs.filter((line) => line.startsWith("[perf harness] "));
    assert.equal(asked.length, 3);
    for (const line of asked) assert.match(line, /: .+, for 0\.02 s — starting in 0\.01 s$/);
    // Only the level was written, and only because pass 1 needs it: 2, back to off, and the user value cleared.
    assert.deepEqual(w.writes, [
      ["string", PREF, "2"],
      ["string", PREF, "off"],
      ["clear", PREF],
    ]);
    assert.equal(w.user.has(PREF), false, "the preference is back to its default");
    // Every suspension has its resume: pass 2 (1+1 each) and pass 3 (1+1, then 1+1 each).
    for (const id of SAFE) {
      assert.equal(count(w.events.join(" "), new RegExp("suspend:" + id + "\\b", "g")), 3, id);
      assert.equal(count(w.events.join(" "), new RegExp("resume:" + id + "\\b", "g")), 3, id);
      assert.equal(state(w, id), "active", id);
    }
    assert.deepEqual(plain(w.api.status()).suspended, []);
    assert.equal(plain(w.api.status()).running, false);
    // The references are the ones the design names: pass 2 against pass 0, pass 3 against the all-out row.
    assert.match(report, /^0 · wrappers only \| 3\.\d \| — \|/m);
    assert.match(report, /^2 · without video \| 3\.\d \| [-+]?\d+(\.\d+)? \|/m);
    assert.match(report, /^3 · only video back \| 3\.\d \| [-+]?\d+(\.\d+)? \|/m);
    assert.match(report, /^1 · whole mod, live \(level 2\) \| 3\.\d \| — \|/m);
    assert.match(report, /^4 · .+ \| 3\.\d \| — \|/m);
  });

  await test("run({ targets: 'audited' }) adds the audited features; anything else is refused with a note", async () => {
    const w = boot();
    await w.api.audit({ settleMs: 1 });
    const report = await w.api.run({ ...fast, targets: "audited" });
    const targets = [...SAFE, ...CANDIDATES];
    assert.deepEqual(report.match(/^== 2 · without ([\w-]+) ==/gm), targets.map((id) => `== 2 · without ${id} ==`));
    assert.deepEqual(report.match(/^== 3 · only ([\w-]+) back ==/gm), targets.map((id) => `== 3 · only ${id} back ==`));
    for (const id of targets) assert.equal(state(w, id), FEATURES.find((f) => f.id === id).state, id);

    const fresh = boot();
    const refused = await fresh.api.run({ ...fast, passes: [0], targets: ["tab-drag", "panels", "notes", "switched-off"] });
    assert.match(refused, /note: tab-drag has not been audited in this window; run ZentralPerfHarness\.audit\(\) first\./);
    assert.match(refused, /note: panels is never suspended by the harness\./);
    assert.match(refused, /note: switched-off is disabled and is left alone\./);
    assert.equal(count(refused, /^== /gm), 1, "only pass 0 was measured");
    assert.deepEqual(fresh.events, []);
  });

  await test("a series is refused while one is running, and stop() ends it and puts everything back", async () => {
    const w = boot({ saved: "1" });
    assert.equal(await w.api.stop(), "Nothing is running.");
    const series = w.api.run({ seconds: 5, settleMs: 1, countdownMs: 1 });
    assert.ok(await until(() => w.api.status().pass === 0), "pass 0 is measuring");
    assert.equal(plain(w.api.status()).running, true);
    assert.equal(await w.api.run(), "A series is already running. Call ZentralPerfHarness.stop() first.");
    assert.equal(await w.api.measure(), "A series is running. Call ZentralPerfHarness.stop() first.");
    assert.deepEqual(plain(await w.api.audit()), { error: "A series is running. Call ZentralPerfHarness.stop() first." });
    const message = await w.api.stop();
    assert.equal(message, "Stopped: every suspended feature and the level are put back.");
    const report = await series;
    assert.match(report, /\(stopped early\)\n/);
    assert.match(report, /cut short/);
    // The promise settled only after everything was back.
    assert.deepEqual(plain(w.api.status()).suspended, []);
    assert.equal(plain(w.api.status()).running, false);
    assert.deepEqual(w.user.get(PREF), { type: 32, value: "1" });
    assert.deepEqual(w.writes.at(-1), ["string", PREF, "1"]);
    assert.equal(w.win.setTimeout, w.originals.setTimeout);
    for (const [type, set] of w.listeners) assert.equal(set.size, 0, type + " listener left");
    for (const observer of w.observers) assert.equal(observer.disconnected, true);
  });

  await test("stop() in the middle of pass 2 leaves no feature suspended", async () => {
    const w = boot();
    const series = w.api.run({ seconds: 5, settleMs: 1, passes: [2] });
    assert.ok(await until(() => w.api.status().suspended.length === 1), "pass 2 is measuring without video");
    assert.deepEqual(plain(w.api.status()).suspended, ["video"]);
    await w.api.stop();
    await series;
    assert.deepEqual(plain(w.api.status()).suspended, []);
    assert.equal(state(w, "video"), "active");
    assert.equal(count(w.events.join(" "), /suspend:video\b/g), 1);
    assert.equal(count(w.events.join(" "), /resume:video\b/g), 1);
  });

  await test("destroying the feature in the middle of a series resumes everything and puts the level back", async () => {
    const w = boot({ saved: "1" });
    const series = w.api.run({ seconds: 5, settleMs: 1, passes: [2] });
    assert.ok(await until(() => w.api.status().suspended.length === 1), "pass 2 is measuring without video");
    assert.deepEqual(plain(w.api.status()).suspended, ["video"]);
    w.lifecycle.destroy();
    // The window is closing: the disposer has already put everything back.
    assert.equal(state(w, "video"), "active");
    assert.deepEqual(w.user.get(PREF), { type: 32, value: "1" });
    assert.equal(w.win.ZentralPerfHarness, undefined, "the console API is gone");
    assert.equal(w.reporters.size, 0, "and so is the diagnostics reporter");
    // The series itself unwinds and still reports.
    const report = await series;
    assert.match(report, /\(stopped early\)/);
    assert.equal(state(w, "video"), "active");
    for (const [type, set] of w.listeners) assert.equal(set.size, 0, type + " listener left");
    assert.equal(w.win.setTimeout, w.originals.setTimeout);
  });

  await test("an inert window (started at level 3) gets one row and no write", async () => {
    const w = boot({ startupLevel: 3, saved: "3" });
    assert.equal(plain(w.api.status()).inert, true);
    const report = await w.api.run({ seconds: 0.05 });
    assert.match(report, /passes=inert window/);
    assert.match(report, /this window started at level 3: Zentral is switched off in it, so there is nothing to unload and one row is all there is/);
    assert.match(report, /== inert window \(started at level 3\) ==/);
    assert.equal(count(report, /^== /gm), 1);
    assert.deepEqual(w.writes, [], "the level of an inert window is not the harness's to change");
    assert.deepEqual(w.events, []);
    assert.deepEqual(w.user.get(PREF), { type: 32, value: "3" });
  });

  await test("the level is put back exactly, whatever its type", async () => {
    for (const [saved, last, value] of [
      ["1", ["string", PREF, "1"], "1"],
      [2, ["int", PREF, 2], 2],
      [true, ["bool", PREF, true], true],
      [null, ["clear", PREF], undefined],
    ]) {
      const w = boot({ saved });
      await w.api.run({ ...fast, passes: [1] });
      assert.deepEqual(w.writes.at(-1), last, "saved " + JSON.stringify(saved));
      assert.deepEqual(w.user.get(PREF), value === undefined ? undefined : { type: last[0] === "string" ? 32 : last[0] === "int" ? 64 : 128, value });
      for (const id of SAFE) assert.equal(state(w, id), "active", id);
    }
  });

  await test("a series in another window refuses every operation: the level is one preference for every window", async () => {
    const REFUSED =
      "Another window is running a series. The Hardcore level is one preference for every window, so two series would change each other's numbers. Wait for it to end (or call ZentralPerfHarness.stop() in that window) and try again.";
    const running = { closed: false, ZentralPerfHarness: { busy: () => true, status: () => assert.fail("status() must not be called in another window") } };
    const w = boot({ others: [running] });
    assert.equal(await w.api.run(), REFUSED);
    assert.equal(await w.api.measure(), REFUSED);
    assert.deepEqual(plain(await w.api.audit()), { error: REFUSED });
    assert.equal(w.timers.created, 0, "nothing was started");
    assert.deepEqual(w.writes, []);
    assert.deepEqual(w.events, []);
    assert.equal(w.api.busy(), false);

    // A window that is idle, closed or gone does not hold this one back.
    for (const other of [
      { closed: false, ZentralPerfHarness: { busy: () => false } },
      { closed: false },
      { closed: true, get ZentralPerfHarness() { throw new Error("a closed window"); } },
      null,
    ]) {
      const free = boot({ others: [other] });
      const report = await free.api.run({ ...fast, passes: [0] });
      assert.match(report, /^ZENTRAL PERF HARNESS /);
      assert.equal(count(free.events.join(" "), /suspend:/g), 0);
    }
  });

  await test("a module switch turned off during the series is reported, not remembered as broken", async () => {
    const w = boot({ onResume: (id) => (id === "notes" ? "disabled" : true) });
    const report = await w.api.run({ ...fast, passes: [2], targets: ["notes", "rss"] });
    assert.match(report, /== pass 2 · notes == {2}skipped: its module switch was turned off during the series/);
    assert.equal(count(report, /^== 2 · without rss ==/gm), 1);
    assert.deepEqual(plain(w.api.status()).broken, [], "a switched-off module is not a broken feature");
    assert.equal(state(w, "notes"), "disabled", "and it is left as the owner switched it");
    assert.equal(count(w.events.join(" "), /resume:notes\b/g), 1, "it is not resumed again");
    // The audit says the same.
    const audit = boot({ onResume: (id) => (id === "boost" ? "disabled" : true) });
    const result = plain(await audit.api.audit({ settleMs: 1 }));
    assert.deepEqual(result.failed, [{ id: "boost", why: "its module switch was turned off during the audit" }]);
    assert.deepEqual(plain(audit.api.status()).broken, []);
  });

  await test("the options are numbers: garbage falls back to the default and a huge value is clamped", async () => {
    // The same file with short defaults and limits, so the fallbacks can be measured.
    const fastSource = SOURCE.replace(
      "const DEFAULTS = { seconds: 10, settleMs: 2000, auditMs: 400, countdownMs: 5000, top: 3 };",
      "const DEFAULTS = { seconds: 0.05, settleMs: 1, auditMs: 1, countdownMs: 1, top: 3 };",
    ).replace(
      "const LIMITS = { seconds: 600, settleMs: 60000, auditMs: 10000, countdownMs: 60000, top: 10 };",
      "const LIMITS = { seconds: 0.1, settleMs: 5, auditMs: 5, countdownMs: 5, top: 10 };",
    );
    assert.notEqual(fastSource, SOURCE, "the defaults moved: this replay no longer shortens anything");
    const w = boot({ source: fastSource });
    for (const bad of [NaN, -1, 0, "5", null, undefined, Infinity]) {
      const report = await w.api.measure({ seconds: bad });
      assert.match(report, /seconds\/row=0\.05 {2}passes=single measurement/, "seconds " + String(bad));
      assert.match(report, /== single measurement == {2}\(0\.0\d s\)/);
    }
    const clamped = await w.api.measure({ seconds: 1e9 });
    assert.match(clamped, /seconds\/row=0\.1 {2}/, "a mistyped number does not turn a row into an hour");
    const series = await w.api.run({ seconds: "x", settleMs: -3, countdownMs: 0, top: 0, passes: "all", targets: "everything" });
    assert.match(series, /seconds\/row=0\.05 {2}passes=0,1,2,3,4/);
    assert.match(series, /note: "everything" is not a target list \("safe", "audited" or an array of ids\); the safe list is used\./);
    // A passes list is filtered to the passes that exist, and a duplicate is measured once.
    const filtered = await w.api.run({ ...fast, passes: [2, 2, 9, -1] });
    assert.match(filtered, /passes=2\n/);
    assert.equal(count(filtered, /^== 2 · without /gm), SAFE.length);
    // A target named twice is one target, and a refused one is refused once.
    const twice = await w.api.run({ ...fast, passes: [2], targets: ["notes", "notes", "panels", "panels"] });
    assert.equal(count(twice, /^== 2 · without notes ==/gm), 1);
    assert.equal(count(twice, /note: panels is never suspended by the harness\./g), 1);
    // Anything that is not a list at all says so too, and a passes list with nothing usable in it measures nothing.
    const objects = await w.api.run({ ...fast, passes: [0], targets: { notes: true } });
    assert.match(objects, /note: \{"notes":true\} is not a target list/);
    const nothing = await w.api.run({ ...fast, passes: [] });
    assert.match(nothing, /note: none of the passes in the options exists \(they are 0, 1, 2, 3 and 4\), so the series has nothing to measure\./);
    assert.equal(count(nothing, /^[0-4] · /gm), 0);
    assert.equal(plain(w.api.status()).rows, 0);
  });

  await test("a series and an audit wait for the runtime to be ready; a single row does not", async () => {
    const w = boot({ ready: false });
    const refusal =
      "The mod is not ready in this window (start-up stage: waiting-native-restoration). A feature suspended now would not be re-initialized when it is resumed. Wait until it is ready and try again.";
    assert.equal(await w.api.run({ ...fast, passes: [2] }), refusal);
    assert.deepEqual(plain(await w.api.audit({ settleMs: 1 })), {
      error: "The mod is not ready in this window (start-up stage: waiting-native-restoration). Wait until it is ready and try again.",
    });
    assert.equal(w.timers.created, 0);
    assert.deepEqual(w.writes, []);
    assert.deepEqual(w.events, []);
    // One row changes nothing in the window, so it is taken, and the report says that the mod was not ready.
    const report = await w.api.measure({ seconds: 0.02 });
    assert.match(report, /note: the mod is not ready in this window \(start-up stage: waiting-native-restoration\); the row was taken anyway/);
    assert.match(report, /== single measurement ==/);
    // An inert window is measured as it is, ready or not: nothing in it can be suspended.
    const inert = boot({ ready: false, startupLevel: 3 });
    assert.match(await inert.api.run({ ...fast }), /== inert window \(started at level 3\) ==/);
    assert.deepEqual(inert.writes, []);
  });

  await test("the owner changing the Hardcore level during a series is reported, and the saved level is put back", async () => {
    let w = null;
    w = boot({
      onResume: (id) => {
        if (id === "notes") w.Services.prefs.setStringPref(PREF, "1");
        return true;
      },
    });
    const report = await w.api.run({ ...fast, passes: [0, 2], targets: ["notes"] });
    assert.match(report, /note: at the end of the series the Hardcore level was "1", not "off"; it was put back to \(no value of its own, so the default\)/);
    assert.deepEqual(w.writes.at(-1), ["clear", PREF], "and it really is the default again");
    // A series nobody interfered with says nothing about it.
    const quiet = await boot().api.run({ ...fast, passes: [0] });
    assert.doesNotMatch(quiet, /was changed to/);

    // A row taken after the change is marked: it was measured under a level the harness did not set.
    const marked = boot({
      onResume: (id) => {
        if (id === "notes") marked.Services.prefs.setStringPref(PREF, "1");
        return true;
      },
    });
    const markedReport = await marked.api.run({ ...fast, passes: [2], targets: ["notes", "rss"] });
    assert.match(markedReport, /note: the Hardcore level was changed to "1" during the series; the rows marked "level changed" were taken under a level the harness did not set/);
    assert.match(markedReport, /note: at the end of the series the Hardcore level was "1", not "off"; it was put back to \(no value of its own, so the default\)/);
    assert.match(markedReport, /== 2 · without notes == {2}\(0\.0\d s\)/, "the row before the change is not marked");
    assert.match(markedReport, /== 2 · without rss == {2}\(0\.0\d s, level changed\)/);
    assert.match(markedReport, /^2 · without notes \|/m);
    assert.match(markedReport, /^2 · without rss \(level changed\) \|/m);

    // A change made while a row is running marks that row as well.
    const during = boot();
    during.hooks.onInterval = () => during.Services.prefs.setStringPref(PREF, "1");
    const duringReport = await during.api.run({ ...fast, passes: [0] });
    assert.match(duringReport, /== 0 · wrappers only == {2}\(0\.0\d s, level changed\)/);
    assert.match(duringReport, /the rows marked "level changed" were taken under a level the harness did not set/);
    assert.match(duringReport, /it was put back to \(no value of its own, so the default\)/);
    assert.equal(during.user.has(PREF), false);
  });

  await test("the saved level is written back even when the preference cannot be read at the end", async () => {
    const w = boot({ saved: "1" });
    // The store stops answering after the series has set the level: the read at the end fails, the write must not.
    w.hooks.onInterval = () => {
      w.hooks.levelReadThrows = true;
    };
    const report = await w.api.run({ ...fast, passes: [0] });
    assert.deepEqual(w.writes.at(-1), ["string", PREF, "1"], "the saved level is written back, not left at the harness's");
    assert.deepEqual(w.user.get(PREF), { type: 32, value: "1" });
    assert.match(report, /== 0 · wrappers only == {2}\(0\.0\d s\)/, "a read that failed is not a change to report");
    assert.doesNotMatch(report, /at the end of the series/);
  });

  await test("pass 3 goes on when a feature is switched off, or fails, while it is resumed", async () => {
    // notes comes back the first time (pass 2) and is switched off the second time (pass 3).
    const switched = new Map();
    const off = boot({ onResume: (id) => (id === "notes" ? (switched.set(id, (switched.get(id) || 0) + 1), switched.get(id) > 1 ? "disabled" : true) : true) });
    const offReport = await off.api.run({ ...fast, passes: [2, 3], targets: ["notes", "rss"] });
    assert.match(offReport, /== pass 3 · notes == {2}skipped: its module switch was turned off during the series; it stays out, so the rows after this one are still all-out rows/);
    assert.equal(count(offReport, /== pass 3 · notes ==/g), 1, "said once");
    assert.equal(count(offReport, /^== 3 · only rss back ==/gm), 1, "the rows after it are still taken");
    assert.equal(count(offReport, /^== 3 · only notes back ==/gm), 0, "a feature that is not back has no row");
    assert.doesNotMatch(offReport, /could not be suspended again/);
    assert.equal(state(off, "notes"), "disabled");
    assert.equal(state(off, "rss"), "active");
    assert.deepEqual(plain(off.api.status()).broken, []);

    // The same, for a feature that fails when it is resumed in pass 3.
    const failed = new Map();
    const bad = boot({ onResume: (id) => (id === "notes" ? (failed.set(id, (failed.get(id) || 0) + 1), failed.get(id) > 1 ? false : true) : true) });
    const badReport = await bad.api.run({ ...fast, passes: [2, 3], targets: ["notes", "rss"] });
    assert.match(badReport, /== pass 3 · notes == {2}skipped: did not come back \(failed\); it is out, so the rows after this one are still all-out rows, and it is left alone from here on/);
    assert.equal(count(badReport, /== pass 3 · notes ==/g), 1);
    assert.equal(count(badReport, /^== 3 · only rss back ==/gm), 1);
    assert.equal(count(badReport, /^== 3 · only notes back ==/gm), 0);
    assert.equal(count(bad.events.join(" "), /suspend:notes\b/g), 2, "pass 2 and the all-out row, and never again");
    assert.deepEqual(plain(bad.api.status()).broken, ["notes"]);
    assert.equal(state(bad, "rss"), "active");
  });

  await test("a failed measurement prints no row of an earlier series", async () => {
    const w = boot();
    await w.api.run({ ...fast, passes: [0] });
    assert.equal(plain(w.api.status()).rows, 1);
    // A window whose observer refuses the document: the row cannot be taken (the failure is not swallowed).
    w.win.MutationObserver = class {
      constructor() {}
      observe() {
        throw new Error("the observer refused the document");
      }
      disconnect() {}
    };
    const report = await w.api.measure({ seconds: 0.02 });
    assert.match(report, /note: the measurement failed: the observer refused the document/);
    assert.doesNotMatch(report, /== 0 · wrappers only ==/);
    assert.doesNotMatch(report, /== single measurement ==/);
    assert.equal(plain(w.api.status()).rows, 0);
    assert.equal(w.api.busy(), false);
    assert.equal(w.win.setTimeout, w.originals.setTimeout, "no wrapper was left behind");
  });

  await test("pass 2 and pass 3 with nothing to unload say so instead of measuring the same window again", async () => {
    const w = boot();
    const report = await w.api.run({ ...fast, passes: [2, 3], targets: [] });
    assert.match(report, /note: Pass 2 has no target to unload: no feature is on the safe list, audited, or named in the options\./);
    assert.match(report, /note: Pass 3 has no target to unload, so there is no all-out row: every row after it would be the same window again\./);
    assert.doesNotMatch(report, /== 3 · all listed features out ==/);
    assert.doesNotMatch(report, /SUMMARY/);
    assert.equal(plain(w.api.status()).rows, 0);
  });

  await test("a level that cannot be set is reported, and no row is measured at a level it does not have", async () => {
    // The series cannot put the window at level "off" (it starts at "1", so a write is needed): it does not run at
    // all, and nothing is left changed.
    const refused = boot({ saved: "1" });
    refused.hooks.writeThrows = true;
    const report = await refused.api.run({ ...fast, passes: [0, 1] });
    assert.match(report, /note: the series stopped on an error: the Hardcore level could not be set to "off"/);
    assert.doesNotMatch(report, /== 0 · wrappers only ==/);
    assert.doesNotMatch(report, /== 1 · whole mod/);
    assert.equal(plain(refused.api.status()).rows, 0);
    assert.equal(refused.api.busy(), false);
    // The set failed and the series said so. The level was never changed, so nothing has to be put back.
    assert.match(refused.warns[0], /\[perf harness\] could not set the level/);
    assert.match(refused.warns[1], /\[perf harness\] the series failed/);
    assert.equal(refused.warns.length, 2);
    assert.deepEqual(refused.user.get(PREF), { type: 32, value: "1" }, "the owner's level is untouched");

    // The series starts, and level 2 is refused: pass 1 is skipped and says so, the other passes are measured.
    const half = boot({ saved: "1" });
    half.hooks.onInterval = () => {
      half.hooks.writeThrows = true;
    };
    const halfReport = await half.api.run({ ...fast, passes: [0, 1] });
    assert.match(halfReport, /note: Pass 1 was skipped: the Hardcore level could not be set to 2/);
    assert.match(halfReport, /== 0 · wrappers only ==/);
    assert.doesNotMatch(halfReport, /== 1 · whole mod/);
    assert.match(halfReport, /^0 · wrappers only \|/m, "the row that was taken stays in the table");

    // Level 2 is set and "off" is refused: the series stops after pass 1, and pass 2 is not measured at level 2.
    const stuck = boot({ saved: "1" });
    stuck.hooks.onInterval = () => {
      // "off" is written before pass 1 and "2" for it; from the start of the pass-1 row on, the store refuses.
      stuck.hooks.writeThrows = true;
    };
    const stuckReport = await stuck.api.run({ ...fast, passes: [1, 2], targets: ["notes"] });
    assert.match(stuckReport, /== 1 · whole mod, live \(level 2\) ==/);
    assert.match(stuckReport, /note: the series stopped after pass 1: the Hardcore level could not be put back to "off"/);
    assert.doesNotMatch(stuckReport, /== 2 · without notes ==/);
    assert.doesNotMatch(stuckReport, /all listed features out/);
  });

  await test("the other-window check also reads the older enumerator, which is not iterable", async () => {
    const other = { ZentralPerfHarness: { busy: () => true } };
    const w = boot({ others: [other] });
    w.hooks.enumerator = "hasMoreElements";
    assert.match(await w.api.measure({ seconds: 0.02 }), /^Another window is running a series\./);

    // A window whose harness is idle does not stop this one.
    const free = boot({ others: [{ ZentralPerfHarness: { busy: () => false } }] });
    free.hooks.enumerator = "hasMoreElements";
    assert.match(await free.api.measure({ seconds: 0.02 }), /== single measurement ==/);
  });

  await test("status() reports the level whatever its type, and refuses nothing when it cannot read it", async () => {
    const strings = boot({ saved: "2" });
    assert.equal(strings.api.status().level, "2");
    const ints = boot({ saved: 2 });
    assert.equal(ints.api.status().level, 2, "an integer level is reported as it is, not as \"off\"");
    const broken = boot();
    broken.hooks.levelReadThrows = true;
    assert.equal(broken.api.status().level, "off", "an unreadable level does not throw out of status()");
  });

  await test("a window with no MutationObserver is measured anyway: the row says zero mutations", async () => {
    const w = boot();
    w.win.MutationObserver = undefined;
    const report = await w.api.measure({ seconds: 0.05 });
    assert.doesNotMatch(report, /note: the measurement failed/);
    assert.match(report, /== single measurement == {2}\(0\.0\d s\)/);
    assert.match(report, / {2}mutations: 0 \(n\/a\) {2}attributes 0 {2}childList 0 {2}characterData 0/);
    assert.deepEqual(w.observers.length, 0);
  });

  await test("the wrappers leave the window as they found it: an inherited function is inherited again, another mod's wrapper stays", async () => {
    const inherited = boot({ inheritedTimers: true });
    assert.equal(Object.prototype.hasOwnProperty.call(inherited.win, "setTimeout"), false, "the fake window inherits its timers");
    await inherited.api.measure({ seconds: 0.02 });
    for (const name of ["setTimeout", "setInterval", "requestAnimationFrame"]) {
      assert.equal(Object.prototype.hasOwnProperty.call(inherited.win, name), false, name + " is not an own property any more");
      assert.equal(inherited.win[name], inherited.originals[name]);
    }
    // A window with own properties gets the same functions back.
    const own = boot();
    await own.api.measure({ seconds: 0.02 });
    assert.equal(own.win.setTimeout, own.originals.setTimeout);
    assert.equal(Object.prototype.hasOwnProperty.call(own.win, "setTimeout"), true);

    // Another mod wraps setTimeout while the row is running: the harness must not overwrite that wrapper.
    const theirs = boot();
    const wrapper = function () {
      return "theirs";
    };
    theirs.hooks.onInterval = () => {
      theirs.win.setTimeout = wrapper;
    };
    await theirs.api.measure({ seconds: 0.02 });
    assert.equal(theirs.win.setTimeout, wrapper, "the other mod's wrapper is still there");
    assert.equal(theirs.win.setInterval, theirs.originals.setInterval, "and what the harness installed is gone");
    assert.equal(theirs.win.requestAnimationFrame, theirs.originals.requestAnimationFrame);
  });

  await test("nothing but the level is ever written, and only real js-ctypes names are used", () => {
    const code = SOURCE.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, ""); // comments name things that are not calls
    const setters = [...code.matchAll(/Services\.prefs\.(setStringPref|setIntPref|setBoolPref|clearUserPref)\(\s*([^,)]+)/g)];
    assert.equal(setters.length, 5, "the level is set once and put back as one of four kinds");
    for (const [, , name] of setters) assert.equal(name, "PREF");
    assert.equal(/Services\.prefs\.(?:set|clear)\w*Pref\(\s*["'`]/.test(code), false, "no literal preference name is written");
    assert.equal(/\.enabled\b/.test(code), false, "no module switch is read or written");
    // js-ctypes: mozilla-firefox/firefox, js/src/ctypes/typedefs.h and js/src/ctypes/CTypes.cpp. No wchar_t.
    const MEMBERS = new Set(["bool", "int8_t", "int16_t", "int32_t", "uint8_t", "uint16_t", "uint32_t", "int64_t", "uint64_t",
      "size_t", "intptr_t", "uintptr_t", "float32_t", "float64_t", "char", "char16_t", "voidptr_t", "void_t", "jschar",
      "StructType", "ArrayType", "PointerType", "FunctionType", "open", "cast", "getCData", "winapi_abi", "stdcall_abi",
      "cdecl_abi", "default_abi"]);
    const used = new Set([...code.matchAll(/\bK\.(\w+)/g)].map((m) => m[1]));
    assert.deepEqual([...used].sort(), ["StructType", "bool", "open", "uint32_t", "voidptr_t", "winapi_abi"]);
    for (const name of used) assert.ok(MEMBERS.has(name), "js-ctypes has no " + name);
    assert.match(SOURCE, /K\.StructType\("FILETIME", \[\{ low: K\.uint32_t \}, \{ high: K\.uint32_t \}\]\)/, "a FILETIME is two 32-bit halves");
    assert.match(SOURCE, /time\.high \* 4294967296 \+ time\.low/);
    // js-ctypes is not a global of a browser window: it is imported from the module the browser's own modules
    // import it from (toolkit/components/ctypes/ctypes.sys.mjs), or asked for from its component. There is no
    // module under resource://gre/modules/.
    assert.match(SOURCE, /ChromeUtils\.importESModule\("moz-src:\/\/\/toolkit\/components\/ctypes\/ctypes\.sys\.mjs"\)/);
    assert.equal(/resource:\/\/gre\/modules\/ctypes\.sys\.mjs/.test(SOURCE), false, "that module does not exist");
    assert.match(SOURCE, /classes\["@mozilla\.org\/jsctypes;1"\]\.createInstance\(\)\(scope\)/);
    // Services is a global of the browser window; the fallback is the module every module imports it from.
    assert.match(SOURCE, /globalThis\.Services \|\|/);
    assert.match(SOURCE, /ChromeUtils\.importESModule\("resource:\/\/gre\/modules\/Services\.sys\.mjs"\)\.Services/);
  });

  console.log(`\nperf-harness (${passed} passed)`);
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
