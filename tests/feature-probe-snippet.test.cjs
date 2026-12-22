"use strict";
/* tools/console/probe-feature-cost.js is pasted into the Browser Console by the owner to find out WHICH feature costs
 * the CPU that Hardcore level 2 removes. Real Zen cannot run here, so the probe is replayed against a fake window:
 * a fake runtime with real module records, fake preferences, a fake kernel32 and a fake requestProcInfo. What is
 * pinned is the part that can lose the owner's state if it is wrong:
 *   - one feature is switched off per row, through the same suspend/resume door level 2 uses, and every one of them is
 *     resumed afterwards — including after an early stop or a throw;
 *   - a refused switch becomes a note, not a measurement;
 *   - Game Mode is never toggled and existing pause holds are left as they were;
 *   - the level preference is never written by this probe at all;
 *   - the per-process numbers come from requestProcInfo's own cpuTime, and the summary is the median across passes.
 */
const assert = require("node:assert/strict");
const { reportOutput } = require("./helpers/diagnostic-report.cjs");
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
    Cc: { "@mozilla.org/widget/clipboardhelper;1": { getService: () => ({ copyString: (text) => clipboard.push(reportOutput(text)) }) } },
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
  await test("first baseline is flagged as possible warm-up without changing summary membership", async () => {
    const { report } = await run();
    assert.match(report, /first baseline is a possible warm-up and remains included in the summary/,
      "header warns that the first baseline remains in the calculation");
    assert.match(report, /== baseline \(all on, pass 1\) ==[^\n]*\[POSSIBLE WARM-UP\]/,
      "first baseline is visibly flagged as possible warm-up");
    assert.doesNotMatch(report, /== baseline \(all on, after, pass 1\) ==[^\n]*\[POSSIBLE WARM-UP\]/,
      "the later baseline is not flagged");
    assert.equal(count(report, /\[POSSIBLE WARM-UP\]/g), 1, "only one row is flagged");
    assert.match(report, /^baseline \|.*\| 2$/m, "both baseline rows still enter the summary");
    const without = fast.replace("baseline: true,", "baseline: false,");
    assert.notEqual(without, fast, "the no-baseline neighbor exercises the actual option");
    const noBaseline = await run({}, without);
    assert.doesNotMatch(noBaseline.report, /POSSIBLE WARM-UP|first baseline is a possible warm-up/,
      "no nonexistent baseline is labeled");
  });

  await test("the probe is valid JavaScript, does its work in passes, and says how to run it", () => {
    assert.doesNotThrow(() => new vm.Script(src));
    assert.notEqual(fast, src);
    assert.match(src, /const CONFIG = \{\n {4}seconds: 12,/);
    assert.match(src, /passes: 3, *\/\/ whole runs over the list/);
    assert.match(src, /Paste this whole file into the Browser Console/);
    assert.match(src, /runtime\.suspend\?\.\(id\)/, "a row uses the same door level 2 uses");
  });

  await test("every row announces itself as x/y with a clock, so a long run cannot look stuck", async () => {
    const { logs } = await run();
    const steps = logs.filter((line) => /^\[feature probe\] \d+\/\d+ {2}pass \d+\/\d+/.test(line));
    // Two baselines + two features, one pass, is four steps, and they are numbered without gaps.
    assert.equal(steps.length, 4, "one line per step: " + JSON.stringify(steps));
    assert.deepEqual(steps.map((line) => line.split(" ")[2]), ["1/4", "2/4", "3/4", "4/4"]);
    for (const line of steps) assert.match(line, /\(left ~(?:\d+ s|\d+ min \d+ s|\?)\)$/, "each line ends with the time left");
    assert.match(steps[1], /suspending widgets/);
    // And what the row found, while it is still fresh.
    assert.ok(logs.some((line) => /^\[feature probe\] {7}widgets: .* mutations .* paints .*resumed/.test(line)), "the row's own result is printed");
    assert.ok(logs.some((line) => /measuring done in \d+ s/.test(line)), "and so is the total");
  });

  await test("the heartbeat says it is still measuring, and stops when the report starts", async () => {
    const { logs } = await run({ seconds: 3.2 }, slow);
    const beats = logs.filter((line) => /^\[feature probe\] still measuring /.test(line));
    assert.ok(beats.length >= 1, "a row longer than 3 s prints a heartbeat: " + JSON.stringify(logs.slice(0, 6)));
    assert.match(beats[0], /still measuring (baseline \(all on\)|widgets|notes|baseline \(all on, after\))/);
    const reportIndex = logs.findIndex((line) => line.includes("ZENTRAL FEATURE PROBE"));
    const lastBeat = logs.map((line) => /still measuring /.test(line)).lastIndexOf(true);
    assert.ok(lastBeat < reportIndex, "no heartbeat after the report was printed");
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
    assert.match(report, /\d+ feature\(s\) not verified restored/);
    assert.match(report, /0 feature\(s\) not verified restored/);
    assert.match(message, /Feature probe done: \d+ row group\(s\), 1 pass\(es\)/);
  });

  await test("a refused switch is a note, not a measurement, and nothing is resumed behind it", async () => {
    const { report, suspended, resumed } = await run({ refuse: ["notes"] });
    assert.deepEqual(suspended, ["widgets"]);
    assert.deepEqual(resumed, ["widgets"]);
    assert.match(report, /== notes == {2}skipped: refused \(active\)/);
    assert.equal(count(report, /== notes off ==/g), 0, "no row was measured for it");
  });

  await test("a row that comes back `failed` or `blocked` is retried once and says why", async () => {
    // The owner's run: `panels` came back `failed` after the first resume and never recovered, and
    // `panel-enhancements` sat `blocked` behind it. Both must get one retry, and the console must say what is wrong.
    const w = world({ failOn: ["widgets"], blockOn: ["notes"] });
    w.reasons.set("notes", "panels — panels failed: TypeError: ctx.periodicFallbackPollingEnabled is not a function");
    w.errors.set("widgets", "Error: boom\n  at init (ZentralPanels.uc.js:1)");
    const message = await vm.runInNewContext(fast, w.sandbox);
    assert.match(message, /Feature probe done/);
    assert.deepEqual(w.retried, ["widgets", "notes"], "each broken row was retried once");
    assert.equal(w.features.get("widgets"), "active", "and the retry put it back");
    assert.equal(w.features.get("notes"), "active");
    assert.ok(
      w.logs.some((line) => /widgets: .*resumed \(retried after being failed\)/.test(line)),
      "the row line says the retry is what brought it back: " + JSON.stringify(w.logs.filter((line) => line.includes("widgets"))),
    );
    const report = w.logs.find((line) => line.includes("ZENTRAL FEATURE PROBE"));
    assert.match(report, /switched: suspended → resumed \(retried after being blocked\)/, "the report names the state it recovered from");
  });

  await test("a refusal prints the runtime's own reason, and the report lists what was never measured", async () => {
    const w = world({ refuse: ["notes"] });
    w.reasons.set("notes", "Owner feature failed: boom");
    await vm.runInNewContext(fast, w.sandbox);
    assert.ok(
      w.logs.some((line) => /notes: refused \(active\), no measurement spent; retry: unchanged — reason recorded/.test(line)),
      "the console says why: " + JSON.stringify(w.logs.filter((line) => line.includes("notes"))),
    );
    const report = w.logs.find((line) => line.includes("ZENTRAL FEATURE PROBE"));
    assert.match(report, /NOT MEASURED/);
    assert.match(report, /notes {2,}refused \(active\) — reason recorded/);
  });

  await test("the per-process columns come from requestProcInfo's own cpuTime", async () => {
    const { report } = await run();
    // The fake: the fake parent burns half a core, its web child twice as much, and memory is summed over all three.
    assert.match(report, /processes: web [\d.]+% of a core \(1×, 400 MB\) · parent [\d.]+% of a core \(1×, 900 MB\)/);
    assert.match(report, /browser memory at the end: 1360 MB across every process/);
    assert.match(report, /cpu: process 50% of one core \(8\.3% of the machine\) · main thread 25% of one core \(4\.2% of the machine\)/);
    assert.match(report, /\| content % of a core \|/);
    // The content column exists and is filled from that same dtype. The exact percentages depend on how long the row
    // really took (a loaded machine stretches a 0.1 s row), so the summary row is checked for shape, not for values.
    assert.match(report, /^baseline \| [\d.]+ \| [\d.]+ \| [\d.]+ \| [\d.]+ \|/m, "the web child's own cpuTime is a column of its own");
    // Nanoseconds, not milliseconds: the fake advances 250 ms of CPU per reading and its web child twice as fast, so
    // the two shares keep a 2:1 ratio and both stay in the hundreds of percent however slow the row ran — never
    // millions, which is what dividing nanoseconds by 1000 printed.
    const web = Number(report.match(/processes: web ([\d.]+)% of a core \(1×, 400 MB\)/)?.[1]);
    const parent = Number(report.match(/· parent ([\d.]+)% of a core \(1×, 900 MB\)/)?.[1]);
    assert.ok(Number.isFinite(web) && Number.isFinite(parent), "both processes are reported");
    assert.ok(web < 20000 && parent < 20000, `a share of a core, not millions: web ${web}, parent ${parent}`);
    assert.ok(Math.abs(web - parent * 2) <= Math.max(2, parent * 0.1), `the web child's cpuTime is twice the parent's (web ${web}, parent ${parent})`);
    assert.match(report, /SUMMARY \(median of each row's passes\) {2}what \| process % of a core/);
  });

  await test("the report identifies a safe attribute and parent without arbitrary IDs", async () => {
    const { report } = await run();
    assert.match(report, /by kind: @data-zw-space 1, childList 1/);
    assert.match(report, /by target: section in #zentral-sidebar-widgets 1, button 1/);
  });

  await test("Game Mode is never toggled; an active mode prevents a misleading experiment", async () => {
    const w = world({ gameOn: true });
    await vm.runInNewContext(fast, w.sandbox);
    assert.deepEqual(w.gameCalls, [], "probe never writes the Game Mode preference");
    assert.deepEqual(w.suspended, [], "no feature is suspended while Game Mode is active");
    assert.ok(w.warns.some(line => /Game Mode.*active/i.test(line)), "refusal is explained");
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

  await test("a resume that throws is reported, retried at the end, and counted as not verified restored", async () => {
    const w = world();
    // suspend() works, resume() explodes: the probe must not claim the feature came back.
    w.win.ZentralRuntime.resume = () => {
      throw new Error("resume exploded");
    };
    const message = await vm.runInNewContext(fast, w.sandbox);
    assert.match(message, /Feature probe done/);
    assert.ok(w.warns.some((line) => /resume failed/.test(line)), "the failure is reported");
    const report = w.logs.find((line) => line.includes("ZENTRAL FEATURE PROBE"));
    assert.match(report, /switched: suspended → refused \(suspended\)/, "the row says the switch back failed");
    assert.match(report, /2 feature\(s\) not verified restored/, "and the report does not pretend it was handed back");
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
    const report = w.logs.find((line) => line.includes("ZENTRAL FEATURE PROBE"));
    assert.equal(count(report, /WARNING: the feature was active again/g), 2, "both rows said so");
    assert.match(report, /state while measured: active/);
  });

  await test("the report is printed once, copied once, and reads like a table", async () => {
    const { report, clipboard, logs } = await run();
    // The report is one entry; the progress lines are separate entries and come first.
    assert.equal(logs.filter((line) => line.includes("ZENTRAL FEATURE PROBE")).length, 1, "printed once");
    assert.equal(logs.filter((line) => /^\[feature probe\] \d+\/\d+/.test(line)).length, 4, "with one progress line per step");
    assert.equal(clipboard.length, 1);
    assert.equal(clipboard[0], report);
    assert.match(report, /ZENTRAL FEATURE PROBE {2}seconds\/row=0\.1 {2}passes=1/);
    assert.match(report, /mode=one feature suspended at a time/);
    assert.match(report, /\nbaseline \| [\d.]+ \| [\d.]+ \|/);
    assert.match(report, /COMPARISON.*not causal/i);
    assert.match(report, /\n {2}widgets {2,}[+-][\d.]+% of a core/);
  });

  /* ------------------------------------------------------------------ what the 2026-12-05 run taught it */
  // That run (docs/perf-feature-cost-2026-12-05.md) produced three readings a healthy feature cannot produce: a row
  // that overran its window, rows whose own passes disagreed by more than the baseline, and an "off" state that cost
  // more than the whole baseline. Each one now has to be visible in the report instead of being averaged away.
  await test("a row that cannot serve its own wait is flagged, not averaged silently", async () => {
    const { report } = await runDeadline(world(), { stallMs: 1000 });
    assert.match(report, /\[OVERRAN its [\d.]+ s window by /, "the overrun is printed next to the row");
    assert.match(report, /the wait is a timer and its callback was delayed/);
  });

  await test("an increased off-state cost is not declared impossible", async () => {
    // A baseline row and a feature row whose process share is larger while the feature is OFF.
    const impossible = (baselineShare, featureShare) => {
      // A row has to carry every field the summary reads; only the CPU numbers differ between these cases.
      const row = (kind, feature, process) => ({
        kind, feature, label: feature ?? "baseline", seconds: 12,
        cpu: { process, thread: 4 }, procs: { byType: [] },
        paints: 0, frames: { over50: 0 }, late: { max: 1 }, mutations: { total: 0 },
      });
      const rows = [row("baseline", null, baselineShare), row("feature", "boost", featureShare)];
      return summarizeForTest(rows);
    };
    const report = impossible(8.5, 109.9);
    assert.match(report, /off state.*higher/i, "a larger off state is possible and needs investigation");
    assert.doesNotMatch(report, /IMPOSSIBLE/);
    // The honest case stays clean: a feature that costs less than the baseline is a plain saving with no marks.
    const clean = impossible(8.5, 5.1);
    assert.doesNotMatch(clean, /IMPOSSIBLE/);
    assert.doesNotMatch(clean, /high variation; interpret cautiously/);
  });

  await test("a row whose passes disagree by more than the baseline is marked as noise", async () => {
    const row = (kind, feature, process) => ({
      kind, feature, label: feature ?? "baseline", seconds: 12,
      cpu: { process, thread: 4 }, procs: { byType: [] },
      paints: 0, frames: { over50: 0 }, late: { max: 1 }, mutations: { total: 0 },
    });
    const rows = [
      row("baseline", null, 8.5),
      row("feature", "video", 18),
      row("feature", "video", 16),
      row("feature", "video", 8),
    ];
    const report = summarizeForTest(rows);
    assert.match(report, /\[its own passes disagree by \d+(\.\d+)? points — high variation; interpret cautiously\]/, report);
  });
  await test("invalid active-state rows stay visible but do not enter comparisons", async () => {
    const w = world(); w.win.ZentralRuntime.suspend = () => true;
    await vm.runInNewContext(fast, w.sandbox);
    const report = w.logs.find(line => line.includes("ZENTRAL FEATURE PROBE"));
    assert.match(report, /state while measured: active/);
    assert.match(report, /excluded from comparison/i);
    assert.doesNotMatch(report, /^widgets \|/m, "invalid feature row is not in summary");
  });
  await test("all content process types count and process churn is disclosed", async () => {
    const w=world(); const original=w.sandbox.ChromeUtils.requestProcInfo;
    let count=0;
    w.sandbox.ChromeUtils.requestProcInfo=async()=>{const p=await original();count++;p.children.push({pid:4,type:"privilegedabout",cpuTime:count*500000000,memory:4e6,children:[]});return p};
    await vm.runInNewContext(fast,w.sandbox);
    const report=w.logs.find(line=>line.includes("ZENTRAL FEATURE PROBE"));
    const row=report.match(/^baseline \| ([\d.]+) \| [\d.]+ \| [\d.]+ \| ([\d.]+) \|/m);
    assert.ok(row);
    const pairs=[...report.matchAll(/processes: web ([\d.]+)% of a core \(1×, 400 MB\) · privilegedabout ([\d.]+)% of a core/g)].map(m=>Number(m[1])+Number(m[2]));
    assert.ok(pairs.length>=2, 'both content types appear in detailed process lines');
    assert.ok(Math.abs(+row[2]-(pairs[0]+pairs.at(-1))/2)<2, 'summary sums both content types');
    const churn=world(), originalChurn=churn.sandbox.ChromeUtils.requestProcInfo; let i=0;
    churn.sandbox.ChromeUtils.requestProcInfo=async()=>{const p=await originalChurn();if(++i%2===0)p.children.push({pid:5,type:"web",cpuTime:5,memory:3e6});return p};
    await vm.runInNewContext(fast,churn.sandbox);
    const churnReport=churn.logs.find(line=>line.includes("ZENTRAL FEATURE PROBE"));
    assert.match(churnReport,/process coverage.*changed/i);
    assert.match(churnReport,/^baseline \| [\d.]+ \| [\d.]+ \| [\d.]+ \| n\/a \|/m,'partial content CPU is not summarized as a total');
  });
  await test("unexpected measurement error restores features and settles the probe handle", async () => {
    const w=world();let calls=0; const old=w.win.MutationObserver;
    w.win.MutationObserver=class extends old { observe(...args) { if (++calls===2) throw Error('measurement setup failed'); return super.observe(...args); } };
    await assert.rejects(vm.runInNewContext(fast,w.sandbox),/measurement setup failed/);
    assert.equal(w.features.get('widgets'),'active','exception resumes the suspended feature');
    assert.equal(w.win.__featureProbe,null,'exception clears the run handle');
    assert.equal(w.listeners.get('unload')?.size||0,0,'exception removes unload listener');
  });
  await test("an existing probe hold is never released or treated as our hold", async () => {
    const w=world();w.holds.add('feature-probe');const paused=fast.replace('pauseWhile: false,','pauseWhile: true,');
    await vm.runInNewContext(paused,w.sandbox);
    assert.equal(w.holds.has('feature-probe'),true);assert.deepEqual(w.pauseCalls,[]);
  });
  await test("refused previously failed features are not retried or activated", async () => {
    const w=world({refuse:['notes']});w.features.set('notes','failed');
    await vm.runInNewContext(fast,w.sandbox);
    assert.deepEqual(w.retried,[]);assert.equal(w.features.get('notes'),'failed');
  });
  await test("unavailable process snapshots are reported as unavailable", async () => {
    const w=world();w.sandbox.ChromeUtils.requestProcInfo=async()=>{throw Error('unavailable')};
    await vm.runInNewContext(fast,w.sandbox);const report=w.clipboard.at(-1);
    assert.match(report,/process coverage unavailable/);assert.match(report,/processes: n\/a/);
  });
  await test("counter resets and missing memory cannot become complete totals", async () => {
    const w=world(), orig=w.sandbox.ChromeUtils.requestProcInfo; let n=0;
    w.sandbox.ChromeUtils.requestProcInfo=async()=>{const p=await orig();p.children[0].cpuTime=++n%2 ? 1000 : 1;p.children[0].memory=null;return p};
    await vm.runInNewContext(fast,w.sandbox);const report=w.clipboard.at(-1);
    assert.match(report,/process coverage changed:.*invalid counters/);
    assert.match(report,/browser memory at the end: n\/a/);
    assert.match(report,/^baseline \| [\d.]+ \| [\d.]+ \| [\d.]+ \| n\/a \|/m);
  });
  await test("slow process snapshots do not enter content CPU summary", async () => {
    const w=world(),orig=w.sandbox.ChromeUtils.requestProcInfo;
    w.sandbox.ChromeUtils.requestProcInfo=async()=>{await new Promise(resolve=>setTimeout(resolve,510));return orig()};
    await vm.runInNewContext(fast,w.sandbox);const report=w.clipboard.at(-1);
    assert.match(report,/process snapshot latency high; content summary unavailable/);
    assert.match(report,/^baseline \| [\d.]+ \| [\d.]+ \| [\d.]+ \| n\/a \|/m);
  });
  await test("baseline state changes invalidate the affected row", async () => {
    const w=world();let calls=0;const old=w.win.ZentralRuntime.snapshot;
    w.win.ZentralRuntime.snapshot=()=>{const v=old(); if(++calls>=4) v.features.find(x=>x.id==='rss').state='disabled';return v};
    await vm.runInNewContext(fast,w.sandbox);const report=w.clipboard.at(-1);
    assert.match(report,/EXCLUDED FROM COMPARISON:.*feature states differ/);
  });
  await test("report omits arbitrary runtime errors and unrelated console lines", async () => {
    const w=world({refuse:['notes']});w.reasons.set('notes','private-reason-123');
    const pending=vm.runInNewContext(fast,w.sandbox);w.sandbox.console.log('private-other-console-456');await pending;
    const report=w.clipboard.at(-1);assert.doesNotMatch(report,/private-reason-123|private-other-console-456/);
  });
  await test("class and known launcher mutation buckets remain visible", async () => {
    const w=world();w.win.MutationObserver=class {constructor(cb){this.cb=cb} observe(){this.cb(['class','bgalazka-tab-panel-launcher'].map(attributeName=>({type:'attributes',attributeName,target:{nodeName:'button'}})))} disconnect(){}};
    await vm.runInNewContext(fast,w.sandbox);const report=w.clipboard.at(-1);
    assert.match(report,/@class 1/);assert.match(report,/@bgalazka-tab-panel-launcher 1/);
  });
  await test("process type strings cannot reveal origins", async () => {
    const w=world(), original=w.sandbox.ChromeUtils.requestProcInfo;
    w.sandbox.ChromeUtils.requestProcInfo=async()=>{const p=await original();p.children[0].type='webIsolated=https://private-origin.example';return p};
    await vm.runInNewContext(fast,w.sandbox);const report=w.clipboard.at(-1);
    assert.doesNotMatch(report,/private-origin\.example/,'process category is not a raw origin');
    assert.match(report,/processes: web /,'web process still counts');
  });
  await test("pending mutation records are included before observer disconnect", async () => {
    const w=world();w.win.MutationObserver=class {constructor(cb){this.cb=cb} observe(){} takeRecords(){return [{type:'attributes',attributeName:'hidden',target:{nodeName:'button'}}]} disconnect(){} };
    await vm.runInNewContext(fast,w.sandbox);const report=w.clipboard.at(-1);
    assert.match(report,/by kind: @hidden 1/, 'pending final records must be counted');
  });
  await test("arbitrary mutation IDs are not copied into the report", async () => {
    const w=world();w.win.MutationObserver=class { constructor(cb){this.cb=cb} observe(){this.cb([{type:'attributes',attributeName:'private-attribute-123',target:{id:'private-secret-123',nodeName:'div',parentElement:{id:'private-parent-456'}}}])} disconnect(){} };
    await vm.runInNewContext(fast,w.sandbox);
    const report=w.clipboard.at(-1);
    assert.ok(report);assert.doesNotMatch(report,/private-secret-123|private-parent-456|private-attribute-123/);
  });
})();
