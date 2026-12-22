"use strict";
/* tools/console/measure-idle.js is pasted into the Browser Console by the owner to find out what a resting window
 * costs at each Hardcore level. Real Zen cannot run here, so the probe is replayed against a fake window, fake
 * preferences and a fake kernel32: the level series, the restore of the preference (four saved shapes), the CPU
 * arithmetic, the mutation / paint / long-task counters, the early stop and the clipboard copy are all checked. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const PREF = "zen.workspace.zentral.hardcore_level";
const src = fs.readFileSync(path.join(__dirname, "..", "tools/console/measure-idle.js"), "utf8");
// The real probe measures 12 s per level; the replay measures 0.2 s and does not wait between levels.
const fast = src.replace("seconds: 12", "seconds: 0.2").replace("settleMs: 2500", "settleMs: 0");
// One replay with a window long enough for the per-second columns (the probe leaves them out below 0.5 s).
const withRates = src.replace("seconds: 12", "seconds: 0.6").replace("settleMs: 2500", "settleMs: 0");

let passed = 0;
const test = async (name, fn) => {
  await fn();
  passed++;
  console.log("ok -", name);
};

function world({ os = "WINNT", ctypesSource = "module", saved = null, longTasks = false, deterministicRates = false, rateDelayMs = 0 } = {}) {
  let fakeNow = 0, frameNow = 0, rateTarget = 600;
  const clockNow = () => deterministicRates ? fakeNow : performance.now();
  const writes = [], logs = [], clipboard = [], warns = [], observers = [], perfObservers = [], paints = [], calls = [];
  const prefs = new Map();
  if (saved !== null) prefs.set(PREF, { type: typeof saved === "string" ? 32 : typeof saved === "number" ? 64 : 128, value: saved });
  const read = (name, type) => {
    const entry = prefs.get(name);
    if (!entry || entry.type !== type) throw new Error("not that kind of preference: " + name);
    return entry.value;
  };
  const write = (kind, type) => (name, value) => {
    writes.push([kind, name, value]);
    prefs.set(name, { type, value });
  };
  const Services = {
    appinfo: { OS: os, version: "1.25b" },
    wm: { getMostRecentWindow: (kind) => (kind === "navigator:browser" ? win : null) },
    prefs: {
      getPrefType: (name) => prefs.get(name)?.type || 0,
      prefHasUserValue: (name) => prefs.has(name),
      getStringPref: (name) => read(name, 32),
      getIntPref: (name) => read(name, 64),
      getBoolPref: (name) => read(name, 128),
      setStringPref: write("string", 32),
      setIntPref: write("int", 64),
      setBoolPref: write("bool", 128),
      clearUserPref: (name) => {
        writes.push(["clear", name]);
        prefs.delete(name);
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
        const units = Math.round(clockNow() * SHARE[name] * 10000); // 100 ns units
        // GetProcessTimes(handle, creation, exit, kernel, user): the fourth argument is the kernel time.
        const kernel = params[3].self;
        kernel.low = units % 4294967296;
        kernel.high = Math.floor(units / 4294967296);
        return true;
      },
      close: () => {},
    }),
  };
  const listeners = new Map();
  const win = {
    innerWidth: 2560,
    innerHeight: 1440,
    navigator: { hardwareConcurrency: 8 },
    performance: { now: clockNow },
    // The probe asks whether the Notes card is on screen (OW-144/OW-146): a document with no `querySelector` cannot
    // answer, and that threw out of the row loop. No sheet is the honest answer here — this window has none.
    document: {
      nodeName: "#document",
      id: "",
      querySelector: () => null,
      getElementById: () => null,
    },
    setTimeout: (fn, ms) => {
      if (deterministicRates && ms === 600) rateTarget = fakeNow + 600;
      return setTimeout(() => {
        if (deterministicRates && ms === 600) fakeNow = rateTarget;
        fn();
      }, ms === 600 ? ms + rateDelayMs : ms);
    },
    clearTimeout: (id) => clearTimeout(id),
    setInterval: (fn, ms) => setInterval(() => {
      if (deterministicRates) fakeNow = Math.min(fakeNow + ms, rateTarget - 100);
      fn();
    }, ms),
    clearInterval: (id) => clearInterval(id),
    requestAnimationFrame: (fn) => setTimeout(() => fn(deterministicRates ? (frameNow += 16) : performance.now()), 16),
    cancelAnimationFrame: (id) => clearTimeout(id),
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
      // The window paints twice while the probe listens.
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
            { type: "childList", target: { id: "", nodeName: "tab" },
              addedNodes: [{ id: "", className: "zw-card", nodeName: "section" }],
              removedNodes: [{ id: "", className: "", nodeName: "spacer" }] },
          ]);
        }, 5);
      }
      disconnect() {
        this.disconnected = true;
      }
    },
    ZentralRuntime: {
      version: "3.4.3",
      performance: {
        snapshot: () => {
          const level = prefs.get(PREF)?.value;
          return { paused: level !== "off", gamePaused: false, holds: level === "off" ? [] : ["hardcore"] };
        },
      },
    },
    ZentralHardcore: { status: () => ({ level: Number(prefs.get(PREF)?.value) || 0 }) },
  };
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
  const sandbox = {
    Services,
    Cc: { "@mozilla.org/widget/clipboardhelper;1": { getService: () => ({ copyString: (text) => clipboard.push(require('./helpers/diagnostic-report.cjs').reportOutput(text)) }) } },
    Ci: { nsIClipboardHelper: "clipboard" },
    ChromeUtils: {
      importESModule: (uri) => {
        if (uri !== "resource://gre/modules/ctypes.sys.mjs") throw new Error("no such module: " + uri);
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
  return { sandbox, win, prefs, writes, logs, clipboard, warns, observers, perfObservers, paints, calls, listeners };
}

async function run(opts) {
  const w = world(opts);
  const message = await vm.runInNewContext(fast, w.sandbox);
  return { ...w, message, report: w.logs.length ? w.logs[0] : "" };
}
const count = (text, pattern) => (text.match(pattern) || []).length;
// Objects made in the vm realm have another Object.prototype: compare their plain shape.
const plain = (value) => JSON.parse(JSON.stringify(value));

(async () => {
  await test("the probe is valid JavaScript and its two durations are the ones the replay shortens", () => {
    assert.doesNotThrow(() => new vm.Script(src));
    assert.notEqual(fast, src);
    assert.equal(fast.includes("seconds: 12"), false);
    assert.equal(fast.includes("settleMs: 2500"), false);
    assert.match(src, /const CONFIG = \{ seconds: 12, settleMs: 2500, levels: \["off", "1", "2"\] \};/);
    assert.match(src, /Paste this whole file into the Browser Console/);
  });

  await test("a window with no saved level: the three levels are measured and the level is cleared again", async () => {
    const { report, message, writes, prefs, clipboard, logs } = await run({});
    assert.deepEqual(writes, [
      ["string", PREF, "off"],
      ["string", PREF, "1"],
      ["string", PREF, "2"],
      ["clear", PREF],
    ]);
    assert.equal(prefs.has(PREF), false, "the preference is back to its default");
    assert.match(message, /3 level\(s\) measured, the level is back to its default/);
    assert.equal(logs.length, 1, "the report is printed once");
    assert.equal(clipboard.length, 1, "and copied once");
    assert.equal(clipboard[0], report);
    assert.match(report, /^ZENTRAL IDLE PROBE {2}seconds\/level=0\.2 {2}levels=off,1,2\n/);
    for (const level of ["off", "1", "2"]) assert.ok(report.includes(`== level ${level} ==`), level);
    assert.deepEqual(
      report.match(/ {2}applied: .*/g),
      ['  applied: {"level":0}', '  applied: {"level":1}', '  applied: {"level":2}'],
      "the level the probe set is the level the mode reports",
    );
    assert.deepEqual(
      report.match(/ {2}pause switch: .*/g),
      [
        '  pause switch: {"paused":false,"gamePaused":false,"holds":[]}',
        '  pause switch: {"paused":true,"gamePaused":false,"holds":["hardcore"]}',
        '  pause switch: {"paused":true,"gamePaused":false,"holds":["hardcore"]}',
      ],
    );
  });

  await test("the CPU columns are the process and the main thread, per core and per machine", async () => {
    const { report, calls } = await run({});
    assert.match(report, /cores=8 {2}cpu=kernel32 GetProcessTimes \+ GetThreadTimes/);
    // The fake burns half a core in the process and a quarter on the main thread.
    assert.equal(count(report, /cpu: process 50% of one core \(6\.3% of the machine\) · main thread 25% of one core \(3\.1% of the machine\)/g), 3);
    assert.equal(count(report, /^off \| 6\.3 \| 3\.1 \|/gm), 1);
    assert.equal(count(report, /^1 \| 6\.3 \| 3\.1 \|/gm), 1);
    assert.equal(count(report, /^2 \| 6\.3 \| 3\.1 \|/gm), 1);
    for (const name of ["GetProcessTimes", "GetThreadTimes"]) {
      const call = calls.find((c) => c.name === name);
      assert.equal(call.dll, "kernel32.dll");
      assert.equal(call.abi, "winapi");
      assert.equal(call.ret, "bool");
      assert.deepEqual(call.args, ["voidptr_t", "FILETIME.ptr", "FILETIME.ptr", "FILETIME.ptr", "FILETIME.ptr"]);
    }
    assert.deepEqual(
      [...new Set(calls.filter((c) => /Times$/.test(c.name)).map((c) => c.name))].sort(),
      ["GetProcessTimes", "GetThreadTimes"],
      "no other kernel32 call is made",
    );
    assert.ok(calls.some((c) => c.name === "GetCurrentProcess") && calls.some((c) => c.name === "GetCurrentThread"));
  });

  await test("paints, mutations and the long-task line describe what the resting window did", async () => {
    const { report } = await run({});
    assert.equal(count(report, /paints: 2 \(/g), 3, "two paints per level");
    assert.equal(count(report, /mutations: 2 \(.*\) {2}attributes 1 {2}childList 1 {2}characterData 0/g), 3);
    assert.equal(count(report, /by kind: @style 1, childList 1/g), 3);
    assert.equal(count(report, /by target: #navigator-toolbox 1, tab 1/g), 3);
    // OW-135: a childList record also names the node that came or went, with its node kind and id, because the
    // toolbar churn is XUL `<label>` / `<toolbaritem>` nodes whose class name is empty or shared.
    assert.equal(count(report, /added: section\.zw-card 1/g), 3);
    assert.equal(count(report, /removed: spacer 1/g), 3);
    assert.equal(count(report, /long tasks: n\/a \(no longtask \/ long-animation-frame entry type\)/g), 3);
    assert.match(report, /the probe's own cost \(one rAF loop, one 100 ms timer, one document observer\) is inside every number/);
  });

  await test("a full window reports rates; the summary repeats them", async () => {
    // A delayed callback must not make the test fixture's measurement depend on a busy machine.
    // The fake clock advances exactly 600 ms per measurement even though each real wait is delayed.
    const w = world({ deterministicRates: true, rateDelayMs: 550 });
    await vm.runInNewContext(withRates, w.sandbox);
    const report = w.logs[0];
    assert.equal(count(report, /paints: 2 \(3\.3\/s\)/g), 3, "two paints in each controlled 0.6 s window");
    assert.equal(count(report, /mutations: 2 \(3\.3\/s\) {2}attributes 1 {2}childList 1 {2}characterData 0/g), 3,
      "two mutations in each controlled 0.6 s window");
    assert.equal(count(report, /^(?:off|1|2) \| 6\.3 \| 3\.1 \| 3\.3 \| 0 \| [\d.]+ \| [\d.]+ \| 3\.3$/gm), 3,
      "summary repeats the exact controlled rates for every level");
    assert.match(report, /SUMMARY {2}level \| process % of machine \| main thread % of machine \| paints\/s \| frames over 50 ms \| max frame ms \| timer max late ms \| mutations\/s/);
  });

  await test("long tasks are counted when the window has the entry type", async () => {
    const { report } = await run({ longTasks: true });
    assert.equal(count(report, /long tasks: longtask n=2 total=200ms max=120ms/g), 3);
  });

  await test("a saved level is put back exactly, whatever its type", async () => {
    for (const [saved, last, value] of [
      ["1", ["string", PREF, "1"], "1"],
      [2, ["int", PREF, 2], 2],
      [true, ["bool", PREF, true], true],
    ]) {
      const { writes, prefs, message } = await run({ saved });
      assert.deepEqual(writes.at(-1), last, "saved " + JSON.stringify(saved));
      assert.deepEqual(prefs.get(PREF), { type: last[0] === "string" ? 32 : last[0] === "int" ? 64 : 128, value });
      assert.match(message, new RegExp("the level is back to " + String(saved).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    }
  });

  await test("not Windows, or no ctypes: the CPU column says n/a, the series still runs and the level is restored", async () => {
    for (const opts of [{ os: "Darwin" }, { ctypesSource: "none" }]) {
      const { report, writes, calls, warns, prefs } = await run(opts);
      assert.equal(writes.length, 4, JSON.stringify(opts));
      assert.equal(prefs.has(PREF), false);
      assert.equal(calls.length, 0, "kernel32 is never opened");
      assert.deepEqual(warns, []);
      assert.match(report, /cpu=n\/a/);
      assert.equal(count(report, / {2}cpu: n\/a/g), 3);
      assert.equal(count(report, /^(?:off|1|2) \| n\/a \| n\/a \|/gm), 3);
    }
    // An older build with the bare global is used as it is.
    const global = await run({ ctypesSource: "global" });
    // The share is 50 % and 25 % by construction, but the probe samples the fake CPU just
    // AFTER it reads its closing timestamp, so the span it divides by is a hair longer than the
    // row's wall clock. That is invisible on an idle laptop and is milliseconds on a loaded CI
    // runner, where 50 % prints as 49 or 51 -- which is how this line reported "2 !== 3" for a
    // correct probe. Assert the share within the drift, and assert the three rows separately, so
    // a real regression (a wrong formula, a lost level) still fails while a busy machine does not.
    const shares = [...global.report.matchAll(/process (\d+(?:\.\d+)?)% of one core/g)].map((m) => Number(m[1]));
    const threads = [...global.report.matchAll(/main thread (\d+(?:\.\d+)?)% of one core/g)].map((m) => Number(m[1]));
    assert.equal(shares.length, 3, "three levels are measured, not two: got " + shares.length);
    for (const value of shares)
      assert.ok(Math.abs(value - 50) <= 3, "the fake process share is 50 % of the wall clock, measured " + value + "%");
    for (const value of threads)
      assert.ok(Math.abs(value - 25) <= 3, "the fake main-thread share is 25 %, measured " + value + "%");
    const rows = [...global.report.matchAll(/^== level (\S+) ==/gm)].map((m) => m[1]);
    assert.deepEqual(rows, ["off", "1", "2"], "three levels are measured, not two");
  });

  await test("stop() ends the measurement early and still puts the level back", async () => {
    const w = world({});
    setTimeout(() => w.win.__idleProbe?.stop?.(), 40);
    const message = await vm.runInNewContext(fast, w.sandbox);
    assert.match(message, /1 level\(s\) measured, the level is back to its default/);
    assert.deepEqual(w.writes, [
      ["string", PREF, "off"],
      ["clear", PREF],
    ]);
    assert.match(w.logs[0], /levels=off,1,2 {2}\(stopped early\)/);
    assert.match(w.logs[0], /paints: \d+ \(n\/a\)/, "a cut-short window has no rate");
    assert.match(w.logs[0], /mutations: \d+ \(n\/a\)/);
    assert.equal(w.win.__idleProbe, null);
  });

  await test("a second paste while the first is running waits for it, and the level is still the original one", async () => {
    const w = world({});
    const first = vm.runInNewContext(fast, w.sandbox);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(w.prefs.get(PREF)?.value, "off", "the first run is measuring");
    const second = vm.runInNewContext(fast, w.sandbox);
    const [a, b] = await Promise.all([first, second]);
    assert.match(a, /1 level\(s\) measured, the level is back to its default/);
    assert.match(b, /3 level\(s\) measured, the level is back to its default/);
    // The first run is cut short and clears the preference; only then does the second one save it (as "no value").
    assert.deepEqual(w.writes, [
      ["string", PREF, "off"],
      ["clear", PREF],
      ["string", PREF, "off"],
      ["string", PREF, "1"],
      ["string", PREF, "2"],
      ["clear", PREF],
    ]);
    assert.equal(w.prefs.has(PREF), false);
  });

  await test("an inert window (started at level 3) is said to be one", async () => {
    const w = world({});
    w.win.ZentralRuntime.hardcore = { startupLevel: 3 };
    await vm.runInNewContext(fast, w.sandbox);
    assert.match(w.logs[0], /this window started at level 3: Zentral is switched off in it, so the three rows are the same window/);
    const normal = await run({});
    assert.equal(normal.report.includes("started at level 3"), false);
  });

  await test("nothing is left behind: observers disconnected, listeners removed, the unload restore removed", async () => {
    const w = await run({ longTasks: true });
    assert.equal(w.observers.length, 3);
    for (const observer of w.observers) {
      assert.equal(observer.disconnected, true);
      assert.equal(observer.target, w.win.document);
      assert.deepEqual(plain(observer.options), { subtree: true, childList: true, attributes: true, characterData: true });
    }
    assert.equal(w.perfObservers.length, 3);
    for (const observer of w.perfObservers) {
      assert.equal(observer.disconnected, true);
      assert.deepEqual(plain(observer.options), { type: "longtask", buffered: false });
    }
    assert.equal(w.paints.length, 6, "two paints per level, no more");
    for (const [type, set] of w.listeners) assert.equal(set.size, 0, type + " listener left");
  });

  await test("the probe writes no preference but the level, and uses only real js-ctypes names", () => {
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, ""); // comments name things that are not calls
    const setters = [...code.matchAll(/Services\.prefs\.(setStringPref|setIntPref|setBoolPref|clearUserPref)\(\s*([^,)]+)/g)];
    assert.equal(setters.length, 5, "the series writes the level, and the restore writes one of four kinds");
    for (const [, , name] of setters) assert.equal(name, "PREF");
    assert.equal(/Services\.prefs\.(?:set|clear)\w*Pref\(\s*["'`]/.test(code), false, "no literal preference name is written");
    // js-ctypes: mozilla-firefox/firefox, js/src/ctypes/typedefs.h and js/src/ctypes/CTypes.cpp. No wchar_t.
    const MEMBERS = new Set(["bool", "int8_t", "int16_t", "int32_t", "uint8_t", "uint16_t", "uint32_t", "int64_t", "uint64_t",
      "size_t", "intptr_t", "uintptr_t", "float32_t", "float64_t", "char", "char16_t", "voidptr_t", "void_t", "jschar",
      "StructType", "ArrayType", "PointerType", "FunctionType", "open", "cast", "getCData", "winapi_abi", "stdcall_abi",
      "cdecl_abi", "default_abi"]);
    const used = new Set([...code.matchAll(/\bK\.(\w+)/g)].map((m) => m[1]));
    assert.deepEqual([...used].sort(), ["StructType", "bool", "open", "uint32_t", "voidptr_t", "winapi_abi"]);
    for (const name of used) assert.ok(MEMBERS.has(name), "js-ctypes has no " + name);
    assert.match(src, /K\.StructType\("FILETIME", \[\{ low: K\.uint32_t \}, \{ high: K\.uint32_t \}\]\)/, "a FILETIME is two 32-bit halves");
    assert.match(src, /time\.high \* 4294967296 \+ time\.low/);
  });

  console.log(`\nidle-probe-snippet (${passed} passed)`);
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
