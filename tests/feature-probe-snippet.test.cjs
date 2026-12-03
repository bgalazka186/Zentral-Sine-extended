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

const src = fs.readFileSync(path.join(__dirname, "..", "tools/console/probe-feature-cost.js"), "utf8");
// The real probe measures 12 s per row over three passes; the replay measures 0.1 s over one pass.
const fast = src
  .replace("seconds: 12,", "seconds: 0.1,")
  .replace("settleMs: 2500,", "settleMs: 0,")
  .replace("passes: 3,", "passes: 1,")
  // The replay list: the four level-2 modules plus the two always-on ones, cut down to two rows.
  .replace(/features: \[[\s\S]*?\],\n  \};/, 'features: ["widgets", "notes"],\n  };');
const count = (text, pattern) => (text.match(pattern) || []).length;

let passed = 0;
const test = async (name, fn) => {
  await fn();
  passed++;
  console.log("ok -", name);
};

/* ------------------------------------------------------------------ the fake window */
function world({ gameOn = false, hold = false, refuse = [], savedLevel = "off" } = {}) {
  const logs = [], warns = [], clipboard = [], calls = [], writes = [];
  const suspended = [], resumed = [];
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

  // A made-up parent + two children per measurement: the fake reports cpuTime that grows while a row runs.
  let procClock = 0;
  const procs = () => {
    procClock += 40;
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
    setTimeout: (fn, ms) => setTimeout(fn, ms),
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
      snapshot: () => ({ features: [...features].map(([id, state]) => ({ id, state })) }),
      suspend(id) {
        if (refuse.includes(id)) return false;
        suspended.push(id);
        features.set(id, "suspended");
        return true;
      },
      resume(id) {
        resumed.push(id);
        features.set(id, "active");
        return true;
      },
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
  return { sandbox, win, logs, warns, clipboard, calls, writes, suspended, resumed, features, holds, pauseCalls, gameCalls, listeners };
}

async function run(options = {}, source = fast) {
  const w = world(options);
  const message = await vm.runInNewContext(source, w.sandbox);
  return { ...w, message, report: w.logs.length ? w.logs[0] : "" };
}

(async () => {
  await test("the probe is valid JavaScript, does its work in passes, and says how to run it", () => {
    assert.doesNotThrow(() => new vm.Script(src));
    assert.notEqual(fast, src);
    assert.match(src, /const CONFIG = \{\n {4}seconds: 12,/);
    assert.match(src, /passes: 3, *\/\/ whole runs over the list/);
    assert.match(src, /Paste this whole file into the Browser Console/);
    assert.match(src, /runtime\.suspend\?\.\(id\)/, "a row uses the same door level 2 uses");
  });

  await test("one feature is switched off per row and every one of them is resumed", async () => {
    const { report, suspended, resumed, features, message } = await run();
    assert.deepEqual(suspended, ["widgets", "notes"], "exactly the configured features were suspended");
    assert.deepEqual(resumed, ["widgets", "notes"], "and each one resumed, in the same order");
    assert.deepEqual([...features.values()].every((state) => state === "active"), true, "nothing is left suspended");
    assert.match(report, /== baseline \(all on, pass 1\) ==/);
    assert.match(report, /== baseline \(all on, after, pass 1\) ==/);
    assert.match(report, /== widgets off == {2}\(pass 1\)/);
    assert.match(report, /== notes off == {2}\(pass 1\)/);
    assert.match(report, /switched: suspended → resumed {2}· state now: active {2}· state while measured: suspended/);
    assert.equal(count(report, /WARNING: the feature was active again/g), 0, "an honest row is not warned about");
    assert.match(report, /\d+ feature\(s\) still suspended/);
    assert.match(report, /0 feature\(s\) still suspended/);
    assert.match(message, /Feature probe done: \d+ row group\(s\), 1 pass\(es\)/);
  });

  await test("a refused switch is a note, not a measurement, and nothing is resumed behind it", async () => {
    const { report, suspended, resumed } = await run({ refuse: ["notes"] });
    assert.deepEqual(suspended, ["widgets"]);
    assert.deepEqual(resumed, ["widgets"]);
    assert.match(report, /== notes == {2}skipped: refused \(active\)/);
    assert.equal(count(report, /== notes off ==/g), 0, "no row was measured for it");
  });

  await test("the per-process columns come from requestProcInfo's own cpuTime", async () => {
    const { report } = await run();
    // The fake: the fake parent burns half a core, its web child twice as much, and memory is summed over all three.
    assert.match(report, /processes: web [\d.]+% of a core \(1×, 400 MB\) · parent [\d.]+% of a core \(1×, 900 MB\)/);
    assert.match(report, /browser memory at the end: 1360 MB across every process/);
    assert.match(report, /cpu: process 50% of one core \(8\.3% of the machine\) · main thread 25% of one core \(4\.2% of the machine\)/);
    assert.match(report, /\| content % of a core \|/);
    assert.match(report, /^baseline \| 50 \| 8\.3 \| 25 \| \d+(?:\.\d+)? \|/m, "the web child's own cpuTime is a column of its own");
    assert.match(report, /SUMMARY \(median of each row's passes\) {2}what \| process % of a core/);
  });

  await test("the report blames the right attribute and the right parent element", async () => {
    const { report } = await run();
    assert.match(report, /by kind: @data-zw-space 1, childList 1/);
    assert.match(report, /by target: #section in #zentral-sidebar-widgets 1, button 1/);
  });

  await test("a running Game Mode is switched off for the series and back on afterwards", async () => {
    const { report, gameCalls } = await run({ gameOn: true });
    assert.deepEqual(gameCalls, [true], "switched back on once, at the end");
    assert.match(report, /state handed back: level 0 \(never written by this probe\), Game Mode on again/);
  });

  await test("a pause hold that already existed is left alone; the probe's own hold is released", async () => {
    const alone = await run();
    assert.deepEqual(alone.pauseCalls, [], "no hold was taken, so none was released");
    assert.deepEqual(alone.gameCalls, [], "no Game Mode, so none was touched");
    const held = await run({ hold: true });
    assert.deepEqual(held.pauseCalls, [], "the owner's hold is not the probe's to take or release");
    assert.equal(held.holds.has("hardcore"), true, "and it is still there");
  });

  await test("the probe never writes the level preference", async () => {
    const { writes, report } = await run();
    assert.deepEqual(writes, [], "no preference write of any kind");
    assert.match(report, /level 0 \(never written by this probe\)/);
  });

  await test("stop() ends the series early and still puts every feature back", async () => {
    const w = world();
    const running = vm.runInNewContext(fast, w.sandbox);
    await new Promise((resolve) => setTimeout(resolve, 120));
    w.win.__featureProbe?.stop?.();
    const message = await running;
    assert.match(message, /Feature probe done/);
    assert.equal(w.features.get("widgets"), "active", "the feature of the interrupted row is back");
    assert.equal([...w.features.values()].every((state) => state === "active"), true);
    assert.equal(w.win.__featureProbe, null, "the handle is gone");
  });

  await test("a resume that throws is reported, retried at the end, and counted as still suspended", async () => {
    const w = world();
    // suspend() works, resume() explodes: the probe must not claim the feature came back.
    w.win.ZentralRuntime.resume = () => {
      throw new Error("resume exploded");
    };
    const message = await vm.runInNewContext(fast, w.sandbox);
    assert.match(message, /Feature probe done/);
    assert.ok(w.warns.some((line) => /resume failed/.test(line)), "the failure is reported");
    assert.match(w.logs[0], /switched: suspended → refused \(suspended\)/, "the row says the switch back failed");
    assert.match(w.logs[0], /2 feature\(s\) still suspended/, "and the report does not pretend it was handed back");
  });

  await test("pauseWhile measures the pause hold itself, once, and releases it at the end", async () => {
    const paused = fast.replace("pauseWhile: false,", "pauseWhile: true,");
    assert.notEqual(paused, fast);
    const { report, pauseCalls, holds, suspended, resumed, features } = await run({}, paused);
    assert.deepEqual(suspended, [], "no module is suspended in this mode");
    assert.deepEqual(resumed, []);
    assert.deepEqual(pauseCalls, [["hold", "feature-probe"], ["release", "feature-probe"]], "taken once and released once, not per row");
    assert.equal(holds.has("feature-probe"), false, "and released at the end");
    assert.equal([...features.values()].every((state) => state === "active"), true, "every module is still active");
    assert.match(report, /mode=one feature suspended at a time \(pause hold taken instead\)/);
  });

  await test("a feature that is active while it is measured is called out, and only that row", async () => {
    const w = world();
    // suspend() says yes, resume() is never reached, but the runtime still reports the feature as active.
    const realSnapshot = w.win.ZentralRuntime.snapshot;
    w.win.ZentralRuntime.suspend = () => true;
    w.win.ZentralRuntime.snapshot = () => ({ features: realSnapshot().features.map((f) => ({ ...f, state: "active" })) });
    await vm.runInNewContext(fast, w.sandbox);
    const report = w.logs[0];
    assert.equal(count(report, /WARNING: the feature was active again/g), 2, "both rows said so");
    assert.match(report, /state while measured: active/);
  });

  await test("the report is printed once, copied once, and reads like a table", async () => {
    const { report, clipboard, logs } = await run();
    assert.equal(logs.length, 1);
    assert.equal(clipboard.length, 1);
    assert.equal(clipboard[0], report);
    assert.match(report, /ZENTRAL FEATURE PROBE {2}seconds\/row=0\.1 {2}passes=1/);
    assert.match(report, /mode=one feature suspended at a time/);
    assert.match(report, /\nbaseline \| [\d.]+ \| [\d.]+ \|/);
    assert.match(report, /WHAT EACH FEATURE COSTS \(baseline median − its median; positive = this feature uses it\)/);
    assert.match(report, /\n {2}widgets {2,}[+-][\d.]+% of a core/);
  });
})();
