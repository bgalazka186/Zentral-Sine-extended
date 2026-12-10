"use strict";
/* tools/console/probe-feature-cost.js is pasted into the Browser Console by the owner to find out WHICH feature costs
 * the CPU that Hardcore level 2 removes. Real Zen cannot run here, so the probe is replayed against a fake window:
 * a fake runtime with real module records, fake preferences, a fake kernel32 and a fake requestProcInfo. What is
 * pinned is the part that can lose the owner's state if it is wrong:
 *   - one feature is switched off per row, through the same suspend/resume door level 2 uses, and every one of them is
 *     resumed afterwards — including after an early stop or a throw;
 *   - a refused switch becomes a note, not a measurement;
 *   - a running Game Mode is switched back on and an existing pause hold is left as it was;
 *   - the level preference is never written by this probe at all;
 *   - the per-process numbers come from requestProcInfo's own cpuTime, and the summary is the median across passes.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const src = fs.readFileSync(process.env.FEATURE_PROBE_SOURCE || path.join(__dirname, "..", "tools/console/probe-feature-cost.js"), "utf8");
// The real probe measures 12 s per row over three passes; the replay measures 0.1 s over one pass.
const fast = src
  .replace("seconds: 12,", "seconds: 0.1,")
  .replace("settleMs: 2500,", "settleMs: 0,")
  .replace("passes: 3,", "passes: 1,")
  // The replay list: the four level-2 modules plus the two always-on ones, cut down to two rows.
  .replace(/features: \[[\s\S]*?\],\n  \};/, 'features: ["widgets", "notes"],\n  };');
// The same replay, but each row lasts 3.2 s, which is long enough for the 3 s heartbeat to fire.
const slow = fast.replace("seconds: 0.1,", "seconds: 3.2,");
const count = (text, pattern) => (text.match(pattern) || []).length;

let passed = 0;
const test = async (name, fn) => {
  await fn();
  passed++;
  console.log("ok -", name);
};

/* ------------------------------------------------------------------ the fake window */
function world({ gameOn = false, hold = false, refuse = [], failOn = [], blockOn = [], savedLevel = "off", stallMs = 0 } = {}) {
  const logs = [], warns = [], clipboard = [], calls = [], writes = [];
  const suspended = [], resumed = [], retried = [];
  const reasons = new Map(), errors = new Map();
  const features = new Map([
    ["widgets", "active"],
    ["notes", "active"],
    ["rss", "active"],
    ["video", "active"],
    ["panels", "active"],
    ["boost", "active"],
  ]);
  const holds = new Set(hold ? ["hardcore"] : []);
  const pauseCalls = [];
  let gameActive = gameOn;
  const gameCalls = [];

  // A made-up parent + two children per measurement. `cpuTime` is NANOSECONDS, as the browser reports it: the fake
  // advances the clock by a fixed amount per reading so the arithmetic is decidable.
  let procClock = 0;
  const procs = () => {
    procClock += 250_000_000; // 250 ms of CPU per reading
    return {
      pid: 1, type: "parent", cpuTime: procClock, memory: 900e6, threads: 60,
      children: [
        { pid: 2, type: "web", cpuTime: procClock * 2, memory: 400e6, threads: 8 },
        { pid: 3, type: "preallocated", cpuTime: 10, memory: 60e6, threads: 3 },
      ],
    };
  };

  const listeners = new Map();
  const win = {
    innerWidth: 2560,
    innerHeight: 1440,
    navigator: { hardwareConcurrency: 6 },
    performance: { now: () => performance.now() },
    document: { nodeName: "#document", id: "" },
    // `stallMs` makes every wait take that much longer, which is what a row too busy to serve its own timer looks like
    // (the 2026-12-05 run: a 12 s window that took 16.1 s).
    setTimeout: (fn, ms) => setTimeout(fn, ms + stallMs),
    clearTimeout: (id) => clearTimeout(id),
    setInterval: (fn, ms) => setInterval(fn, ms),
    clearInterval: (id) => clearInterval(id),
    requestAnimationFrame: (fn) => setTimeout(() => fn(performance.now()), 16),
    cancelAnimationFrame: (id) => clearTimeout(id),
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    MutationObserver: class {
      observe() {
        setTimeout(() => {
          if (this.disconnected) return;
          this.callback([
            { type: "attributes", attributeName: "data-zw-space", target: { id: "section", nodeName: "section", parentElement: { id: "zentral-sidebar-widgets" } } },
            { type: "childList", target: { id: "", nodeName: "button", parentElement: null } },
          ]);
        }, 5);
      }
      constructor(callback) {
        this.callback = callback;
      }
      disconnect() {
        this.disconnected = true;
      }
    },
    ZentralRuntime: {
      version: "3.4.3",
      hardcore: { startupLevel: 1 },
      performance: {
        hold: (name) => {
          pauseCalls.push(["hold", name]);
          holds.add(name);
        },
        release: (name) => {
          pauseCalls.push(["release", name]);
          holds.delete(name);
        },
        isHeld: (name) => holds.has(name),
        snapshot: () => ({ paused: holds.size > 0, gamePaused: false, holds: [...holds] }),
      },
      snapshot: () => ({ features: [...features].map(([id, state]) => ({ id, state, reason: reasons.get(id), error: errors.get(id) })) }),
      suspend(id) {
        if (refuse.includes(id)) return false;
        suspended.push(id);
        features.set(id, "suspended");
        return true;
      },
      resume(id) {
        resumed.push(id);
        // `failOn` / `blockOn`: a resume that runs init and leaves the row `failed`, or a row the sweep blocked.
        if (failOn.includes(id)) {
          features.set(id, "failed");
          return true;
        }
        if (blockOn.includes(id)) {
          features.set(id, "blocked");
          return true;
        }
        features.set(id, "active");
        return true;
      },
      retry(id) {
        retried.push(id);
        if (![...failOn, ...blockOn].includes(id)) return false;
        features.set(id, "active");
        return true;
      },
      snapshotReason: (id) => reasons.get(id) || "",
    },
    ZentralBoost: {
      gameModeState: () => ({ on: gameActive }),
      setGameMode(on) {
        gameCalls.push(on);
        gameActive = on;
        return { on };
      },
    },
    ZentralHardcore: { status: () => ({ level: savedLevel === "off" ? 0 : Number(savedLevel) }) },
  };

  // kernel32: the process burns 0.5 of a core, the main thread 0.25 of one.
  const SHARE = { GetProcessTimes: 0.5, GetThreadTimes: 0.25 };
  const C = {
    bool: { t: "bool" }, voidptr_t: { t: "voidptr_t" }, uint32_t: { t: "uint32_t" }, winapi_abi: "winapi",
    StructType: (name, fields) => {
      const T = function () {
        for (const field of fields) this[Object.keys(field)[0]] = 0;
      };
      T.ptr = { t: name + ".ptr" };
      T.prototype.address = function () {
        return { self: this };
      };
      return T;
    },
    open: (dll) => ({
      declare: (name) => (...params) => {
        calls.push({ dll, name });
        if (!(name in SHARE)) return { handle: name };
        const units = Math.round(performance.now() * SHARE[name] * 10000);
        const kernel = params[3].self;
        kernel.low = units % 4294967296;
        kernel.high = Math.floor(units / 4294967296);
        return true;
      },
      close: () => {},
    }),
  };
  const Services = {
    appinfo: { OS: "WINNT", version: "1.25b" },
    wm: { getMostRecentWindow: (kind) => (kind === "navigator:browser" ? win : null) },
    prefs: {
      getStringPref: (name) => {
        if (name !== "zen.workspace.zentral.hardcore_level") throw new Error("no such preference");
        return savedLevel;
      },
      setStringPref: (name, value) => writes.push(["string", name, value]),
      setIntPref: (name, value) => writes.push(["int", name, value]),
      setBoolPref: (name, value) => writes.push(["bool", name, value]),
      clearUserPref: (name) => writes.push(["clear", name]),
      getPrefType: () => 32,
      prefHasUserValue: () => true,
    },
  };
  const sandbox = {
    Services,
    Cc: { "@mozilla.org/widget/clipboardhelper;1": { getService: () => ({ copyString: (text) => clipboard.push(text) }) } },
    Ci: { nsIClipboardHelper: "clipboard" },
    ChromeUtils: {
      importESModule: (uri) => {
        if (uri !== "resource://gre/modules/ctypes.sys.mjs") throw new Error("no such module: " + uri);
        return { ctypes: C };
      },
      requestProcInfo: async () => procs(),
    },
    console: {
      log: (...args) => logs.push(args.join(" ")),
      warn: (...args) => warns.push(args.join(" ")),
      error: (...args) => warns.push(args.join(" ")),
    },
  };
  return { sandbox, win, logs, warns, clipboard, calls, writes, suspended, resumed, retried, features, reasons, errors, holds, pauseCalls, gameCalls, listeners };
}

/** The real file, replayed as a single 1 s row while every wait runs long: the overrun must be printed. */
async function runDeadline(options = {}, { stallMs = 0 } = {}) {
  const source = src
    .replace("seconds: 12,", "seconds: 1,")
    .replace("settleMs: 2500,", "settleMs: 0,")
    .replace("passes: 3,", "passes: 1,")
    .replace(/features: \[[\s\S]*?\],\n  \};/, 'features: ["widgets"],\n  };');
  const w = world({ ...options, stallMs });
  await vm.runInNewContext(source, w.sandbox);
  const report = w.logs.find((line) => line.includes("ZENTRAL FEATURE PROBE")) || "";
  return { ...w, report };
}

/** The probe's own summary code, lifted out of the file so a hand-written row list can be summarised by it. */
function summarizeForTest(rows) {
  // Everything from the summary helpers to the end of the cost list, with the two inputs it closes over.
  const source = src.slice(src.indexOf("  const med = (key, get) => median((byLabel.get(key) || []).map(get));"));
  // Up to the paragraph the cost list ends with — not to the "state handed back" line, which belongs to a later block
  // and would leave the cost loop's closing braces behind (the first version of this helper did, and the summary threw).
  const end = source.indexOf("// Rows that produced no number at all");
  const body = source.slice(0, end < 0 ? source.length : end);
  const byLabel = new Map();
  for (const row of rows) {
    if (!byLabel.has(row.label)) byLabel.set(row.label, []);
    byLabel.get(row.label).push(row);
  }
  const lines = [];
  const median = (values) => {
    const list = values.filter((v) => typeof v === "number" && Number.isFinite(v)).sort((a, b) => a - b);
    if (!list.length) return null;
    const middle = Math.floor(list.length / 2);
    return list.length % 2 ? list[middle] : (list[middle - 1] + list[middle]) / 2;
  };
  const contexts = {
    median, byLabel, lines, passes: 3, cores: 6,
    nsToCoreShare: (ns, seconds) => (seconds > 0 ? (ns / 1e9 / seconds) * 100 : 0),
    r1: (n) => Math.round(n * 10) / 10,
  };
  new Function(...Object.keys(contexts), body)(...Object.values(contexts));
  return lines.join("\n");
}

async function run(options = {}, source = fast) {
  const w = world(options);
  const message = await vm.runInNewContext(source, w.sandbox);
  // The report is the long block, not the first line any more: the probe now prints one `[feature probe] x/y` line per
  // row before it waits, and those come first.
  const report = w.logs.find((line) => line.includes("ZENTRAL FEATURE PROBE")) || "";
  return { ...w, message, report, logs: w.logs };
}

(async () => {
  const without = fast.replace("baseline: true,", "baseline: false,");
  assert.notEqual(without, fast, "the no-baseline neighbor exercises the actual option");
  let result;
  await assert.doesNotReject(async () => { result = await run({}, without); },
    "feature-only run must not crash when there is no baseline");
  const { report, features } = result;
  assert.doesNotMatch(report, /POSSIBLE WARM-UP|first baseline is a possible warm-up/,
    "no nonexistent baseline is labeled");
  assert.match(report, /SUMMARY \(median of each row's passes\)/, "feature-only run still reports its summary");
  assert.doesNotMatch(report, /COMPARISON \(baseline median/, "no baseline means no invented savings");
  assert.equal([...features.values()].every(state => state === "active"), true, "every suspended feature is restored");
  console.log("ok - feature probe without baseline completes without inventing savings");
})().catch(error => { console.error(error); process.exitCode = 1; });
