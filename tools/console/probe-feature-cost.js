/* Zentral feature probe — which feature costs what in a resting window, one feature at a time.
 *
 * The level series in measure-idle.js answers "does level 2 help". This answers "which part of level 2 helps", which
 * is the question the owner's first run left open: the effects sheet alone changed nothing, so the cost is inside the
 * four modules
 * level 2 suspends. This script switches ONE Zentral feature off at a time, measures the window, and puts it back.
 *
 * Paste this whole file into the Browser Console (Ctrl+Shift+J), press Enter, and leave the window at rest: no mouse
 * movement, no typing, no tab switching, nothing else running that talks to the browser. Suspending features can close
 * their surfaces and disrupt playback or other transient state; use a disposable profile/window, not an active session.
 * It runs three passes by
 * default (about 6 minutes); change PASSES below for a faster or steadier run.
 *
 * What it measures, per row:
 *   - CPU of the parent process (the browser UI) and of its main thread, from kernel32!GetProcessTimes and
 *     GetThreadTimes when running on Windows. The number you watched in Task Manager.
 *   - Everything the browser itself reports per process (ChromeUtils.requestProcInfo): interval CPU deltas,
 *     resident memory and threads. Content processes included — a tab that keeps painting shows up
 *     there even though it never shows up in the parent's CPU.
 *   - paints per second (MozAfterPaint), frame intervals of one requestAnimationFrame loop, how late a 100 ms timer
 *     fires, and the chrome-document mutations by attribute and by target: "what is being touched while nothing
 *     happens".
 *   - Which feature a row had switched off, and what the runtime says about it afterwards (`active`, `suspended`,
 *     `disabled`) — so a row that did not really change anything is visible instead of being believed.
 *
 * How a row is made: every feature is suspended with the same door Hardcore level 2 uses (`runtime.suspend(id)` /
 * `runtime.resume(id)`), which ends the feature's scope and removes its stylesheets. Nothing is uninstalled, no
 * preference is written, and probe-owned suspensions are restored on normal completion, stop or error. The probe
 * refuses to start while Game Mode is active, never changes its preference, and leaves pre-existing holds alone.
 *
 * Reading it: a feature is worth chasing when the baseline rows are steady and every row that turns it off is
 * clearly lower; the per-attribute and per-target mutation lines usually name the culprit before the CPU does.
 */

/* zentral-clipboard-prelude:start
 *
 * Pasted at the top of every console tool in this folder, so a run copies itself without anyone selecting text.
 *
 * Why it exists: the two things that used to get lost were the printed *warnings* and the *errors*. A probe that throws
 * never reaches its own clipboard call, and a line printed with console.warn never entered a report at all. So this
 * records every console line from the moment it is installed, and copies when the console has been quiet for a moment —
 * a tool that answers with `return` inside an IIFE, or from a `setTimeout` after 10 s, both end the same way: quiet, then
 * a copy that contains the whole run.
 *
 * It is inlined verbatim into each tool by tools/apply-console-clipboard.cjs (which is also how `--check` proves the
 * copies have not drifted), and tests/console-clipboard-prelude.test.cjs replays it against a fake console: the original
 * output still goes out, warn/error are recorded, a thrown error still copies, and the wrapper is removed afterwards.
 *
 * It never changes behaviour: no preference, no file, no DOM. If the clipboard is unavailable it says so in one line and
 * the recording is printed instead.
 */
var __zentralAutoClipboard = function (options) {
  const opts = options || {};
  const lines = [];
  const original = { log: console.log, warn: console.warn, error: console.error, info: console.info };
  // WHICH BUILD MEASURED THIS. The first SponsorBlock reports could not say which build was running or which embed flags it had,
  // and a report that does not name its build cannot be compared with the next one. One line, every field optional, nothing
  // personal: the Zentral version, the video build, the browser name and version. Anything that cannot be read is simply left out.
  const identityLine = () => {
    const pick = (fn) => { try { const v = fn(); return v === undefined || v === null || v === "" ? null : String(v); } catch (_) { return null; } };
    // (a named function, not an IIFE: tests locate a probe's own code by the first IIFE in the file)
    function currentWindow() {
      try { return Services.wm.getMostRecentBrowserWindow() || (typeof window !== "undefined" ? window : null); }
      catch (_) { return typeof window !== "undefined" ? window : null; }
    }
    const win = currentWindow();
    const parts = [];
    const zentral = pick(() => win.ZentralRuntime.version);
    const video = pick(() => win.ZentralVideoPreview.diagnostics().build);
    const browser = pick(() => Services.appinfo.name + " " + Services.appinfo.version);
    if (zentral) parts.push("Zentral " + zentral);
    if (video) parts.push("video " + video);
    if (browser) parts.push(browser);
    return "[zentral build] " + (parts.join(" · ") || "unknown (not run in a browser window)");
  };
  const toText = (value) => {
    if (typeof value === "string") return value;
    // Not `instanceof Error`: an error thrown by another realm (a panel's content process, a frame script) fails that
    // test and used to be recorded as "{}" — which is exactly the line that must survive.
    if (value && typeof value === "object" && typeof value.message === "string" &&
        (typeof value.name === "string" || typeof value.stack === "string"))
      return (value.name || "Error") + ": " + value.message;
    try {
      const json = JSON.stringify(value);
      return json === undefined ? String(value) : json;
    } catch (_) {
      return String(value);
    }
  };
  // "Zentral diagnostic report v1" (docs/DIAGNOSTICS.md): header, build line, `== Title ==` sections of `key: value`
  // lines, one final RESULT line. Every output line gets a key, so stripping the key gives the original text back.
  const formatReport = (entries, result) => ["Zentral diagnostic report v1", identityLine(), "", "== Run ==",
    "copied: " + new Date().toISOString(), "lines: " + entries.length, "", "== Output ==", ...entries, "", "RESULT: " + result].join("\n");
  const keyed = (key, text) => String(text).split("\n").map((line) => key + ": " + line);
  const verdict = (text, fallback) => {
    const found = String(text).match(/^RESULT\b[:\s-]*.*$/gm);
    return found ? found[found.length - 1].replace(/^RESULT\b[:\s-]*/, "") : fallback;
  };
  let failed = false;
  const recordedReport = () => {
    const entries = [];
    const count = { error: 0, warn: 0 };
    for (const line of lines) {
      const level = /^\[(warn|error|info)\] /.exec(line);
      if (level && level[1] !== "info") count[level[1]] += 1;
      entries.push(...keyed(level ? level[1] : "log", level ? line.slice(level[0].length) : line));
    }
    return formatReport(entries, failed ? "stopped by an uncaught error" :
      verdict(lines.join("\n"), "finished, " + count.error + " error line(s), " + count.warn + " warning line(s)"));
  };
  let quiet = null;
  let copied = false;
  let dirty = false;
  const copy = (exact) => {
    // A header, because the owner pastes this into a chat next to other reports: it says which run and how big it is.
    // `exact` is for the tools whose copy is consumed by their own tests (a JSON report, a one-line RESULT): those get
    // the recording when it carries nothing but their own output, and the clipboard text they wrote themselves
    // otherwise — so an improvement for a person never changes what a test reads.
    const recorded = lines.join("\n");
    const text = exact === true ? recorded : recordedReport();
    if (!recorded.trim()) return false;
    try {
      Cc["@mozilla.org/widget/clipboardhelper;1"].getService(Ci.nsIClipboardHelper).copyString(text);
      return true;
    } catch (_) {}
    try {
      if (typeof navigator !== "undefined" && navigator?.clipboard?.writeText) {
        navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) {}
    return false;
  };
  const restore = () => {
    for (const name of Object.keys(original)) console[name] = original[name];
  };
  const finish = () => {
    if (quiet === null) return false; // already finished and restored
    clearTimeout(quiet);
    quiet = null;
    copied = true;
    const ok = copy();
    restore();
    original.log.call(console,
      ok
        ? "[clipboard] " + lines.length + " console line(s) copied — paste them in the chat."
        : "[clipboard] could not copy; the report is printed above.");
    return ok;
  };
  // One copy per quiet period, not per line: a MutationObserver dump of 300 lines must not write the clipboard 300
  // times. The timer is armed by a *new line*, never by itself — an always-armed timer keeps a node replay of this
  // file alive forever, which is how the first version of this block made every harness time out at 600 s.
  // `hold()` is for a tool that prints setup lines and then waits for a person: nothing is copied while held (the window
  // would fill the clipboard with instructions), and `release()` arms the copy for the next quiet period. It is opt-in,
  // so every existing tool keeps the old behaviour exactly.
  let held = false;
  const arm = () => {
    dirty = true;
    if (opts.quiet === false) return; // a tool that finishes by hand (read-only, no timer of its own)
    // A host without timers (a replay in a sandbox, an older console) must not turn the prelude into the crash it is
    // supposed to report: without a timer there is simply no automatic copy, and `finish()` still works.
    if (typeof setTimeout !== "function") return;
    if (quiet !== null && typeof clearTimeout === "function") clearTimeout(quiet);
    quiet = setTimeout(function () {
      quiet = null;
      if (held) return;
      if (!dirty || !lines.length) return;
      // NOTE: `dirty` stays true. The next console line re-arms another copy anyway, so leaving it set costs nothing and
      // removes a silent failure: this used to clear it, and a tool that prints, waits for the owner, and prints again
      // (the fullscreen probe runs three phases minutes apart) copied its INSTALL lines 1.2 s in and could never copy
      // again — `[zentral console report] 4 line(s)` and no report. One copy per quiet period is still what happens; a
      // quiet period is only ever ended by a new line.
      // `exact: true` is for the tools whose clipboard text their own test parses as JSON: the recording *is* their
      // report (they print exactly one thing), so the header is left off and the bytes stay what the test expects.
      // `passive` is for a tool that already copies its own formatted report and appends `__pasteLog.lines` to it: the
      // prelude records, and never overwrites that copy with the recording.
      const ok = opts.passive === true ? false : copy(opts.exact === true);
      if (ok) {
        copied = true;
        if (opts.onCopied) { try { opts.onCopied(lines.join("\n")); } catch (_) {} }
        // Say it, or the owner has no way to know whether the clipboard is current. Not recorded, because it is a
        // statement about the copy, not part of the report. Still installed: the next line arms another copy, so the
        // last copy of a run is the complete one.
        original.log.call(console, "[clipboard] " + lines.length + " console line(s) copied — paste them in the chat.");
      }
    }, opts.quietMs || 1200);
  };
  for (const name of Object.keys(original)) {
    console[name] = function (...args) {
      // Cap the recording at the NEWEST 600 lines: a person reads this, and the report is the last thing a probe
      // prints — dropping the tail would drop the answer and keep the setup noise.
      lines.push((name === "log" ? "" : "[" + name + "] ") + args.map(toText).join(" "));
      if (lines.length > 600) lines.splice(0, lines.length - 600);
      arm();
      return original[name].apply(console, args);
    };
  }
  // A thrown error is the case that used to lose everything: copy first, then let it propagate as usual.
  try {
    if (typeof addEventListener === "function") {
      addEventListener("error", () => { failed = true; finish(); });
      addEventListener("unhandledrejection", () => { failed = true; finish(); });
    }
  } catch (_) {}
  arm();
  return { finish, copy, restore, lines, get copied() { return copied; },
    // For a tool that copies its own report: the same format, its text under `out:`.
    format(report) { return formatReport(keyed("out", report), verdict(report, "see the output above")); },
    // Copy the recording RIGHT NOW. For a tool that prints setup lines, waits for a person, then prints a report: the
    // automatic copy cannot know which moment is the report, but the tool does. Deterministic, no timers involved.
    copyNow() {
      if (!lines.length) return false;
      const ok = copy(opts.exact === true);
      if (ok) copied = true;
      original.log.call(console, ok
        ? "[clipboard] " + lines.length + " console line(s) copied — paste them in the chat."
        : "[clipboard] could not copy; the report is printed above.");
      return ok;
    },
    hold(reason) { held = true; return true; },
    // Releasing re-arms a copy: the next quiet period after this point copies.
    release() { held = false; arm(); return true; },
    get held() { return held; } };
};
/* zentral-clipboard-prelude:end */
var __pasteLog = __zentralAutoClipboard({ passive: true });
(async () => {
  const CONFIG = {
    seconds: 12,          // measured window per row
    settleMs: 2500,       // after switching a feature, before measuring
    passes: 3,            // whole runs over the list; the report gives the median, which kills one-off spikes
    baseline: true,       // measure a full row with every feature on, before and after each pass
    pauseWhile: false,    // true = take the pause hold (what level 1 adds) instead of one module at a time
    features: [
      // The four Hardcore level 2 suspends. These are the candidates.
      "widgets",
      "notes",
      "rss",
      "video",
      // Always-on features reached every frame. Cheap to try, and a surprise if one of them is not cheap.
      "panels",
      "panel-enhancements",
      "boost",
    ],
  };
  const w = Services.wm.getMostRecentWindow("navigator:browser");
  if (!w) { __pasteLog.restore(); return "No browser window."; }
  const runtime = w.ZentralRuntime;
  if (!runtime) { __pasteLog.restore(); return "Zentral is not loaded in this window."; }
  // A previous probe is stopped and waited for, so the state this one reads is the real one.
  try {
    const previous = w.__featureProbe;
    previous?.stop?.();
    await previous?.done;
  } catch (_) {}
  if (w.ZentralBoost?.gameModeState?.()?.on) {
    console.warn("[feature probe] Game Mode is active; turn it off yourself before running this comparison. No features changed.");
    __pasteLog.restore();
    return "Game Mode active; feature probe not started.";
  }
  const doc = w.document;
  const now = () => w.performance.now();
  const r1 = (n) => Math.round(n * 10) / 10;
  const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);
  // requestProcInfo reports `cpuTime` in NANOSECONDS: ns / 1e9 = seconds of CPU, over the row's wall time = a share of
  // one core. (The first version divided by 1000 and printed millions of percent; docs/PLAN_DIAGNOSTICS.md is the
  // reference for the unit.)
  const nsToCoreShare = (ns, seconds) => (seconds > 0 && Number.isFinite(ns) ? pct(ns / 1e9, seconds) : 0);
  const top = (map, n) =>
    [...map].sort((a, b) => b[1] - a[1]).slice(0, n).map(([key, count]) => key + " " + count).join(", ") || "(none)";
  const median = (values) => {
    const list = values.filter((v) => typeof v === "number" && Number.isFinite(v)).sort((a, b) => a - b);
    if (!list.length) return null;
    const middle = Math.floor(list.length / 2);
    return list.length % 2 ? list[middle] : (list[middle - 1] + list[middle]) / 2;
  };
  const stats = (values) => {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b);
    const at = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
    return {
      n: values.length,
      mean: values.reduce((a, b) => a + b, 0) / values.length,
      p95: at(0.95),
      max: sorted[sorted.length - 1],
      over50: values.filter((v) => v > 50).length,
    };
  };

  // A sleep the probe can cut short: stop() wakes it.
  let wake = null;
  let cancelled = false;
  let heartbeatTimer = null;
  let finish = null;
  const done = new Promise((resolve) => {
    finish = resolve;
  });
  w.__featureProbe = {
    stop() {
      cancelled = true;
      w.clearInterval(heartbeatTimer);
      wake?.();
    },
    done,
  };
  const sleep = (ms) =>
    new Promise((resolve) => {
      const id = w.setTimeout(resolve, ms);
      wake = () => {
        w.clearTimeout(id);
        resolve();
      };
    });

  let cpu = null;
  let restore = () => {};
  try {
  /* ---------------------------------------------------------------- CPU time of the parent process and main thread */
  const loadCtypes = () => {
    try {
      if (typeof ctypes === "object" && ctypes) return ctypes;
    } catch (_) {}
    try {
      return ChromeUtils.importESModule("resource://gre/modules/ctypes.sys.mjs")?.ctypes || null;
    } catch (_) {
      return null;
    }
  };
  const makeCpu = () => {
    if (Services.appinfo.OS !== "WINNT") return null;
    const K = loadCtypes();
    if (!K) return null;
    let lib = null;
    try {
      const FILETIME = K.StructType("FILETIME", [{ low: K.uint32_t }, { high: K.uint32_t }]);
      lib = K.open("kernel32.dll");
      const getProcessTimes = lib.declare("GetProcessTimes", K.winapi_abi, K.bool, K.voidptr_t, FILETIME.ptr, FILETIME.ptr, FILETIME.ptr, FILETIME.ptr);
      const getThreadTimes = lib.declare("GetThreadTimes", K.winapi_abi, K.bool, K.voidptr_t, FILETIME.ptr, FILETIME.ptr, FILETIME.ptr, FILETIME.ptr);
      const currentProcess = lib.declare("GetCurrentProcess", K.winapi_abi, K.voidptr_t);
      const currentThread = lib.declare("GetCurrentThread", K.winapi_abi, K.voidptr_t);
      const units = (time) => time.high * 4294967296 + time.low;
      const read = (call, handle) => {
        const creation = new FILETIME(), exit = new FILETIME(), kernel = new FILETIME(), user = new FILETIME();
        if (!call(handle, creation.address(), exit.address(), kernel.address(), user.address()))
          throw new Error("GetProcessTimes / GetThreadTimes failed");
        return units(kernel) + units(user);
      };
      return {
        sample: () => ({ process: read(getProcessTimes, currentProcess()), thread: read(getThreadTimes, currentThread()) }),
        close: () => { try { lib.close(); } catch (_) {} },
      };
    } catch (error) {
      console.warn("[feature probe] CPU time is not available", error);
      try { lib?.close(); } catch (_) {}
      return null;
    }
  };
  cpu = makeCpu();
  const cores = w.navigator?.hardwareConcurrency || 1;

  /* ---------------------------------------------------------------- every process the browser knows about */
  // `ChromeUtils.requestProcInfo()` reports each process with its own `cpuTime` (ns of CPU since it started) and
  // `memory` (bytes). Taking a reading before and after a row turns that into CPU used during the row, per process
  // type: the only way to see a content process that keeps working while the UI process is idle.
  // The API returns a Promise (the browser has to ask its own process manager), and the owner's first run showed what
  // happens when that is forgotten: every per-process column empty while the CPU columns looked fine. It is awaited.
  const procInfo = async () => {
    try {
      if (typeof ChromeUtils?.requestProcInfo !== "function") return null;
      return await ChromeUtils.requestProcInfo();
    } catch (error) {
      console.warn("[feature probe] requestProcInfo failed", error);
      return null;
    }
  };
  const safeProcessType = (raw) => {
    const type = String(raw || "").toLowerCase();
    if (type.startsWith("web")) return "web";
    if (type.startsWith("privilegedabout")) return "privilegedabout";
    if (type.startsWith("privilegedmoz")) return "privilegedmoz";
    if (type.startsWith("content")) return "content";
    return new Set(["parent", "browser", "gpu", "rdd", "socket", "utility", "preallocated", "extension", "media-plugin"]).has(type) ? type : "other";
  };
  const flattenProcs = (info) => {
    if (!info || typeof info !== "object") return null;
    const rows = [];
    const walk = (proc, parent) => {
      if (!proc || typeof proc !== "object") return;
      rows.push({
        pid: proc.pid,
        type: safeProcessType(proc.type || proc.processType),
        cpuTime: proc.cpuTime == null ? NaN : Number(proc.cpuTime),
        memory: proc.memory == null ? NaN : Number(proc.memory),
        threads: Number(proc.threads),
        parent: parent == null ? null : parent,
      });
      for (const child of Array.isArray(proc.children) ? proc.children : []) walk(child, proc.pid);
    };
    walk(info, null);
    return rows;
  };
  const procDelta = (before, after) => {
    if (!before || !after) return null;
    const seen = new Map(before.map((row) => [row.pid, row]));
    const byType = new Map();
    const rows = [];
    const afterIds = new Set(after.map(row => row.pid));
    let added = 0, removed = before.filter(row => !afterIds.has(row.pid)).length, invalid = 0;
    for (const row of after) {
      const was = seen.get(row.pid);
      if (!was) added++;
      const delta = was && was.type === row.type && Number.isFinite(row.cpuTime) && Number.isFinite(was.cpuTime) ? row.cpuTime - was.cpuTime : null;
      const used = delta !== null && delta >= 0 ? delta : null;
      if (was && used === null) invalid++;
      const entry = { pid: row.pid, type: row.type, cpuNs: used, memoryMB: Number.isFinite(row.memory) ? Math.round(row.memory / 1e6) : null, threads: row.threads };
      rows.push(entry);
      if (used == null) continue;
      const sum = byType.get(entry.type) || { cpuNs: 0, memoryMB: 0, count: 0 };
      sum.cpuNs += used;
      sum.memoryMB += entry.memoryMB || 0;
      sum.count += 1;
      byType.set(entry.type, sum);
    }
    return { byType: [...byType].map(([type, sum]) => ({ type, ...sum })).sort((a, b) => b.cpuNs - a.cpuNs), rows, added, removed, invalid };
  };
  const procTotalMB = (info) => {
    if (!info) return null;
    const rows = flattenProcs(info);
    if (rows.some(row => !Number.isFinite(row.memory) || row.memory < 0)) return null;
    const sum = rows.reduce((total, row) => total + row.memory, 0);
    return Math.round(sum / 1e6);
  };

  /* ---------------------------------------------------------------- what the probe found, and how to put it back */
  // Read for the report only: this probe never writes the level, so there is nothing to put back there. The state it
  // does change — probe-owned suspended features and any probe-owned pause hold — is restored below.
  const levelText = () => {
    try {
      return String(w.ZentralHardcore?.status?.().level ?? Services.prefs.getStringPref("zen.workspace.zentral.hardcore_level", "off"));
    } catch (_) {
      return "off";
    }
  };
  const pause = runtime.performance;
  const holdWas = Boolean(pause?.isHeld?.("feature-probe"));
  let probeHold = false;
  let levelRestored = "not needed";
  let restored = false;
  const sleepers = new Set(); // features this probe suspended and still has to resume
  const initialPause = pause?.snapshot?.() ?? null;
  const initialHardcore = w.ZentralHardcore?.status?.() ?? null;
  restore = () => {
    if (restored) return;
    restored = true;
    try { w.removeEventListener("unload", restore, true); } catch (_) {}
    // A feature that refuses to come back stays in the set: the report counts it, so a failed hand-back can never
    // read as a clean one.
    for (const id of [...sleepers]) {
      let ok = false;
      try {
        ok = runtime.resume?.(id) === true;
      } catch (error) {
        console.warn("[feature probe] could not resume", id, error);
      }
      try {
        if (ok && !["suspended", "failed", "blocked", "registered", "missing"].includes(stateOf(id))) sleepers.delete(id);
      } catch (error) { console.warn("[feature probe] could not verify resumed state", id, error); }
    }
    try {
      if (probeHold) pause?.release?.("feature-probe");
    } catch (error) {
      console.warn("[feature probe] could not release the pause hold", error);
    }
    levelRestored = levelText() + " (never written by this probe)";
  };
  w.addEventListener("unload", restore, true);

  /* ---------------------------------------------------------------- one measurement */
  const measure = async (label) => {
    const frames = [], late = [];
    const mutations = { total: 0, attributes: 0, childList: 0, characterData: 0 };
    const attrNames = new Map(), targets = new Map();
    let paints = 0, raf = 0, heartbeat = 0, stopped = false, longTasks = null, observer = null;
    const safeAttributes = new Set(["class", "style", "hidden", "disabled", "open", "aria-hidden", "aria-expanded", "data-zw-space", "data-position", "data-can-move", "data-loaded", "data-active", "bgalazka-tab-panel-launcher"]);
    const safeIds = new Set(["zentral-sidebar-widgets", "zentral-boost-widget", "zentral-video-preview", "zentral-video-watch-queue", "zen-app-panel-slider", "zen-app-panel-toolbar", "main-window"]);
    const safeNodes = new Set(["#document", "div", "span", "button", "section", "strong", "label", "tab", "hbox", "vbox", "box", "stack", "toolbar", "browser"]);
    const safeName = (item) => {
      if (safeIds.has(item?.id)) return "#" + item.id;
      const name = String(item?.nodeName || "").toLowerCase();
      return safeNodes.has(name) ? name : "other-node";
    };
    let mo = null, countMutations = null;
    const onPaint = () => { paints++; };
    let wall = 0, instrumentStart = 0, instrumentEnd = 0, before = null, after = null, procsBefore = null, procsAfter = null, procStart = 0, procEnd = 0, procLatency = 0;
    let status = null, statusEnd = null, pauseState = null, pauseEnd = null, startState = null, endState = null, visibilityStart = null, visibilityEnd = null, sizeStart = null, sizeEnd = null, gameStart = false, gameEnd = false;
    try {
      countMutations = (records) => {
        for (const record of records) {
          mutations.total++;
          if (mutations[record.type] !== undefined) mutations[record.type]++;
          const key = record.attributeName ? (safeAttributes.has(record.attributeName) ? "@" + record.attributeName : "@other") : record.type;
          attrNames.set(key, (attrNames.get(key) || 0) + 1);
          const node = record.target;
          const name = safeName(node), parent = node.parentElement;
          const targetKey = safeIds.has(parent?.id) ? name + " in #" + parent.id : name;
          if (targets.has(targetKey) || targets.size < 300) targets.set(targetKey, (targets.get(targetKey) || 0) + 1);
        }
      };
      mo = new w.MutationObserver(countMutations);
      instrumentStart = now();
      mo.observe(doc, { subtree: true, childList: true, attributes: true, characterData: true });
      w.addEventListener("MozAfterPaint", onPaint, true);
      try {
        const types = w.PerformanceObserver?.supportedEntryTypes;
        const kind = types?.includes("longtask") ? "longtask" : types?.includes("long-animation-frame") ? "long-animation-frame" : null;
        if (kind) {
          longTasks = { kind, count: 0, total: 0, max: 0 };
          observer = new w.PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              longTasks.count++;
              longTasks.total += entry.duration;
              longTasks.max = Math.max(longTasks.max, entry.duration);
            }
          });
          observer.observe({ type: kind, buffered: false });
        }
      } catch (_) {}
      let last = null;
      const tick = (timestamp) => {
        if (stopped) return;
        if (last !== null) frames.push(timestamp - last);
        last = timestamp;
        raf = w.requestAnimationFrame(tick);
      };
      raf = w.requestAnimationFrame(tick);
      let expected = now() + 100;
      heartbeat = w.setInterval(() => {
        const at = now();
        late.push(at - expected);
        expected = at + 100;
      }, 100);
      status = w.ZentralHardcore?.status?.() ?? null;
      pauseState = pause?.snapshot?.() ?? null;
      startState = featureStates();
      visibilityStart = doc.visibilityState || "unknown";
      sizeStart = [w.innerWidth, w.innerHeight, w.devicePixelRatio || null];
      gameStart = Boolean(w.ZentralBoost?.gameModeState?.()?.on);
      let sampleStart = now();
      procsBefore = flattenProcs(await procInfo());
      let sampleFinish = now();
      procStart = (sampleStart + sampleFinish) / 2;
      procLatency = sampleFinish - sampleStart;
      before = cpu ? cpu.sample() : null;
      const t0 = now();
      await sleep(CONFIG.seconds * 1000);
      const t1 = now();
      wall = t1 - t0;
      after = cpu ? cpu.sample() : null;
      sampleStart = now();
      procsAfter = flattenProcs(await procInfo());
      sampleFinish = now();
      procEnd = (sampleStart + sampleFinish) / 2;
      procLatency = Math.max(procLatency, sampleFinish - sampleStart);
      endState = featureStates();
      statusEnd = w.ZentralHardcore?.status?.() ?? null;
      pauseEnd = pause?.snapshot?.() ?? null;
      visibilityEnd = doc.visibilityState || "unknown";
      sizeEnd = [w.innerWidth, w.innerHeight, w.devicePixelRatio || null];
      gameEnd = Boolean(w.ZentralBoost?.gameModeState?.()?.on);
    } finally {
      instrumentEnd = now();
      stopped = true;
      w.cancelAnimationFrame(raf);
      w.clearInterval(heartbeat);
      w.removeEventListener("MozAfterPaint", onPaint, true);
      try { if (mo?.takeRecords && countMutations) countMutations(mo.takeRecords()); } catch (_) {}
      mo?.disconnect();
      try { observer?.disconnect(); } catch (_) {}
    }
    // The 2026-12-05 run showed a row that was told to wait 12 s taking 16.1 s, because `sleep` is a `setTimeout` and a
    // blocked main thread is exactly what a saturated row looks like. The window is therefore the wall clock, not the
    // requested length: flagged so the report cannot average an overrun into a normal row without saying so.
    const overrun = wall / 1000 - CONFIG.seconds;
    return {
      label, seconds: wall / 1000, overrun, status, pause: pauseState, paints,
      startState, endState, statusEnd, pauseEnd, visibilityStart, visibilityEnd, sizeStart, sizeEnd, gameStart, gameEnd,
      instrumentSeconds: (instrumentEnd - instrumentStart) / 1000, interrupted: cancelled || wall < CONFIG.seconds * 800,
      procSeconds: (procEnd - procStart) / 1000, procLatency,
      // 100 ns units -> ms (/ 10000), then a share of the wall time.
      cpu: cpu ? { process: pct((after.process - before.process) / 10000, wall), thread: pct((after.thread - before.thread) / 10000, wall) } : null,
      procs: procDelta(procsBefore, procsAfter),
      frames: stats(frames), late: stats(late), mutations, attrNames, targets, longTasks,
    };
  };

  /* ---------------------------------------------------------------- switching one feature */
  const featureStates = () => {
    const rows = runtime.snapshot?.().features;
    if (!Array.isArray(rows)) return null;
    return Object.fromEntries(rows.filter(row => typeof row.id === "string" && typeof row.state === "string").map(row => [row.id, row.state]).sort((a, b) => a[0].localeCompare(b[0])));
  };
  const referenceState = featureStates();
  const rowOf = (id) => runtime.snapshot?.().features?.find((feature) => feature.id === id) || null;
  const stateOf = (id) => rowOf(id)?.state || "missing";
  // Why a row is not what it should be. The runtime keeps `reason` (and the first line of `error`) on the record; the
  // owner's run reported `state now: failed` with no cause, which is unusable.
  const whyOf = (id) => {
    const row = rowOf(id);
    if (!row) return "";
    return [row.reason ? "reason recorded" : "", row.error ? "error recorded" : ""].filter(Boolean).join(" · ");
  };
  const available = CONFIG.features.filter((id) => rowOf(id));
  const missing = CONFIG.features.filter((id) => !rowOf(id));
  const turnOff = (id) => {
    if (CONFIG.pauseWhile) {
      if (holdWas) return "refused (existing feature-probe hold)";
      if (!probeHold) {
        if (typeof pause?.hold !== "function") return "refused (pause unavailable)";
        pause.hold("feature-probe");
        probeHold = true;
      }
      return "paused";
    }
    let ok = false;
    try {
      ok = runtime.suspend?.(id) === true;
    } catch (error) {
      console.warn("[feature probe] suspend failed", id, error);
    }
    if (ok) sleepers.add(id);
    return ok ? "suspended" : "refused (" + stateOf(id) + ")";
  };
  const turnOn = (id) => {
    // In this mode every row is the same window state, so the hold is held across the series and released once in
    // restore(); releasing it per row would measure the transition over and over.
    if (CONFIG.pauseWhile) return "held for the series";
    if (!sleepers.has(id)) return "unchanged";
    let ok = false;
    try {
      ok = runtime.resume?.(id) === true;
    } catch (error) {
      console.warn("[feature probe] resume failed", id, error);
    }
    // `resume()` returns true once it has handed the row to the activation pass, NOT once the feature is running: when
    // `init` throws after that, the row is `failed` and the return value still says true. The owner's run is exactly
    // that (`state now: failed`, no retry), so the state is what decides, never the return value.
    // `blocked` is the same story one level down: a feature that requires a failed one is blocked by the activation
    // sweep, so `panels` failing also parks `panel-enhancements`.
    let state = stateOf(id);
    if (["failed", "blocked"].includes(state) && typeof runtime.retry === "function") {
      const broken = state;
      try {
        ok = runtime.retry(id) === true;
      } catch (error) {
        console.warn("[feature probe] retry failed", id, error);
      }
      state = stateOf(id);
      if (!["failed", "blocked"].includes(state)) {
        sleepers.delete(id);
        return "resumed (retried after being " + broken + ")";
      }
      console.warn("[feature probe] " + id + " is still " + state + ": " + (whyOf(id) || "no reason recorded"));
      return "refused (" + state + ")";
    }
    // A feature that did not come back keeps the feature on the list, so restore() tries again at the end and the
    // report can say how many were not verified restored instead of claiming a clean hand-back.
    if (ok && state === "active") sleepers.delete(id);
    return ok ? "resumed" : "refused (" + state + ")";
  };

  /* ---------------------------------------------------------------- progress */
  // A full run is `passes` × (2 baselines + every feature) rows plus settling and snapshot time.
  // Silence that long reads as a hang, so every step prints `x/y` with a running clock before it starts waiting.
  const steps = [];
  for (let pass = 1; pass <= (Number(CONFIG.passes) || 1); pass++) {
    if (CONFIG.baseline) steps.push({ pass, id: null, label: "baseline (all on)" });
    for (const id of available) steps.push({ pass, id, label: id });
    if (CONFIG.baseline) steps.push({ pass, id: null, label: "baseline (all on, after)" });
  }
  let step = 0;
  const startedAt = now();
  const clock = (ms) => {
    const left = Math.max(0, Math.round(ms / 1000));
    return (left >= 90 ? Math.floor(left / 60) + " min " + (left % 60) + " s" : left + " s");
  };
  const eta = () => {
    const done = step > 0 ? (now() - startedAt) / step : 0;
    return done > 0 ? clock(done * (steps.length - step)) : "?";
  };
  const progress = (what) => {
    step++;
    console.log(`[feature probe] ${step}/${steps.length}  pass ${steps[step - 1]?.pass || 1}/${passes}  ${what}  (left ~${eta()})`);
  };
  // A 12 s row is the longest the console can stay quiet: a heartbeat every 3 s says the probe is inside one.
  let quiet = 0;
  heartbeatTimer = w.setInterval(() => {
    quiet++;
    if (quiet % 3 === 0) console.log(`[feature probe] still measuring ${steps[Math.max(0, step - 1)]?.label || ""} (${Math.round(CONFIG.seconds)} s row, ${quiet / 3 * 3} s in)`);
  }, 1000);

  /* ---------------------------------------------------------------- the series */
  const rows = [];
  const qualify = (row, feature) => {
    const reasons = [];
    if (row.interrupted) reasons.push("interrupted or short");
    if (row.visibilityStart !== row.visibilityEnd || row.visibilityStart === "hidden") reasons.push("window hidden or visibility changed");
    if (JSON.stringify(row.sizeStart) !== JSON.stringify(row.sizeEnd)) reasons.push("window size or scale changed");
    if (row.gameStart || row.gameEnd) reasons.push("Game Mode active");
    if (CONFIG.pauseWhile) reasons.push("pause-only experiment is not a feature comparison");
    else if (JSON.stringify(row.pause) !== JSON.stringify(initialPause) || JSON.stringify(row.pauseEnd) !== JSON.stringify(initialPause)) reasons.push("pause state changed");
    // Hardcore status includes its derived suspended list, which may reflect the experimental feature itself.
    const mode = value => value ? [value.level, value.saved, value.on, value.minimum, value.effects, value.paused] : null;
    if (JSON.stringify(mode(row.status)) !== JSON.stringify(mode(initialHardcore)) || JSON.stringify(mode(row.statusEnd)) !== JSON.stringify(mode(initialHardcore))) reasons.push("Hardcore state changed");
    if (!referenceState || !row.startState || !row.endState) reasons.push("feature state unavailable");
    else {
      const expected = { ...referenceState };
      if (feature && !CONFIG.pauseWhile) expected[feature] = "suspended";
      if (JSON.stringify(expected) !== JSON.stringify(row.startState) || JSON.stringify(expected) !== JSON.stringify(row.endState)) reasons.push("feature states differ from baseline");
    }
    row.excluded = reasons;
  };
  const measureBaseline = async (pass, where) => {
    progress("baseline (" + where + ")");
    quiet = 0;
    const row = await measure("baseline (" + where + ", pass " + pass + ")");
    row.kind = "baseline";
    row.pass = pass;
    qualify(row, null);
    // Startup can contaminate the first baseline; retain it in summaries but identify the limitation.
    row.possibleWarmup = pass === 1 && where === "all on";
    rows.push(row);
  };
  const measureFeature = async (id, pass) => {
    progress("suspending " + id);
    quiet = 0;
    const applied = turnOff(id);
    // A refused switch measures nothing: say so instead of spending a window on a row that changed no state.
    if (applied !== "suspended" && applied !== "paused") {
      // Never retry or activate a feature the probe did not successfully suspend.
      console.log(`[feature probe]       ${id}: ${applied}, no measurement spent; retry: unchanged` + (whyOf(id) ? " — " + whyOf(id) : ""));
      rows.push({ kind: "skipped", feature: id, pass, skipped: applied, recovered: "unchanged", seconds: 0 });
      return;
    }
    await sleep(CONFIG.settleMs);
    const row = await measure(id);
    // Read BEFORE the resume: this is the state the window was in while it was measured.
    row.stateWhile = stateOf(id);
    qualify(row, id);
    const back = turnOn(id);
    row.kind = "off";
    row.feature = id;
    row.pass = pass;
    row.applied = applied;
    row.back = back;
    row.stateAfter = stateOf(id);
    rows.push(row);
    console.log(
      `[feature probe]       ${id}: ${row.cpu ? r1(row.cpu.process) + "% of a core" : "n/a"}` +
      ` · ${row.mutations.total} mutations · ${row.paints} paints · ${back}` +
      // After the resume the row is active again on purpose, so read the reason only when it did NOT come back.
      (["failed", "blocked", "suspended"].includes(row.stateAfter) ? " — now " + row.stateAfter + ": " + (whyOf(id) || "no reason recorded") : ""),
    );
  };
  const passes = Math.max(1, Number(CONFIG.passes) || 1);
  for (let pass = 1; pass <= passes && !cancelled; pass++) {
    if (CONFIG.baseline) {
      await sleep(CONFIG.settleMs);
      if (cancelled) break;
      await measureBaseline(pass, "all on");
    }
    for (const id of available) {
      if (cancelled) break;
      await measureFeature(id, pass);
      if (cancelled) break;
      await sleep(CONFIG.settleMs);
    }
    if (cancelled) break;
    if (CONFIG.baseline) await measureBaseline(pass, "all on, after");
  }
  // Resuming a feature is a change of its own: let the window settle before the state is read and handed back.
  await sleep(Math.min(CONFIG.settleMs, 1000));
  w.clearInterval(heartbeatTimer);
  console.log(`[feature probe] measuring done in ${clock(now() - startedAt)}; putting ${sleepers.size} feature(s) back`);
  restore();
  const totalMB = procTotalMB(await procInfo());

  /* ---------------------------------------------------------------- the report */
  const rate = (count, row) => ((row.instrumentSeconds || row.seconds) >= 0.5 ? r1(count / (row.instrumentSeconds || row.seconds)) : "n/a");
  const perSecond = (count, row) => {
    const value = rate(count, row);
    return value === "n/a" ? value : value + "/s";
  };
  const cpuLine = (row) =>
    row.cpu
      ? `process ${r1(row.cpu.process)}% of one core (${r1(row.cpu.process / cores)}% of the machine) · main thread ${r1(row.cpu.thread)}% of one core (${r1(row.cpu.thread / cores)}% of the machine)`
      : "n/a";
  const procLine = (row) => {
    if (!row.procs) return "processes: n/a";
    const parts = row.procs.byType.map((entry) => `${entry.type} ${r1(nsToCoreShare(entry.cpuNs, row.procSeconds || row.seconds))}% of a core (${entry.count}×, ${entry.memoryMB} MB)`);
    return "processes: " + (parts.join(" · ") || "(none)");
  };
  const frameLine = (row) =>
    row.frames
      ? `n=${row.frames.n} mean=${r1(row.frames.mean)}ms p95=${r1(row.frames.p95)}ms max=${r1(row.frames.max)}ms over50=${row.frames.over50}`
      : "none";
  const lateLine = (row) =>
    row.late ? `n=${row.late.n} mean=${r1(row.late.mean)}ms max=${r1(row.late.max)}ms over50=${row.late.over50}` : "none";
  const lines = [];
  lines.push(`ZENTRAL FEATURE PROBE  seconds/row=${CONFIG.seconds}  passes=${passes}  rows=${rows.length}${cancelled ? "  (stopped early)" : ""}`);
  lines.push(`zen=${Services.appinfo.version}  zentral=${runtime.version || "none"}  window=${w.innerWidth}x${w.innerHeight}  cores=${cores}  cpu=${cpu ? "kernel32 GetProcessTimes + GetThreadTimes" : "n/a"}`);
  lines.push(`mode=one feature suspended at a time${probeHold ? " (pause hold taken instead)" : ""}  features=${available.join(",")}${missing.length ? "  missing=" + missing.join(",") : ""}`);
  lines.push("the probe's own cost (one rAF loop, one 100 ms timer, one document observer) is inside every number");
  lines.push("baseline = initial feature states, not necessarily all enabled; comparisons are observational, not causal");
  if (rows.some(row => row.possibleWarmup))
    lines.push("first baseline is a possible warm-up and remains included in the summary; compare it with later baselines");
  lines.push("cpu = parent process and main thread; processes = requestProcInfo interval deltas, matched by PID/type (PID reuse cannot be ruled out); process timing uses snapshot midpoints");
  // The 2026-12-05 run had a reader ask why `applied.suspended` was `[]` on a row that was suspended. Both blocks are
  // true and they answer different questions; the report has to say which is which, or the cheaper-looking answer wins.
  lines.push("applied = the H-level record (level and pause suspends only) · state while measured = the runtime's per-module state, which is what this probe changes");
  if (w.ZentralRuntime?.hardcore?.startupLevel === 3)
    lines.push("this window started at level 3: Zentral is not loaded in it, so there is nothing to switch");
  for (const row of rows) {
    if (row.kind === "skipped") {
      lines.push("", `== ${row.feature || "?"} ==  skipped: ${row.skipped}`);
      continue;
    }
    const title = row.kind === "baseline" ? `== ${row.label} ==` : `== ${row.feature} off ==  (pass ${row.pass})`;
    lines.push("", `${title}  (${r1(row.seconds)} s)` +
      (row.possibleWarmup ? "  [POSSIBLE WARM-UP]" : "") +
      (row.overrun > Math.max(0.5, CONFIG.seconds * 0.1) ? `  [OVERRAN its ${CONFIG.seconds} s window by ${r1(row.overrun)} s: the wait is a timer and its callback was delayed]` : ""));
    if (row.kind === "off") {
      lines.push(`  switched: ${row.applied} → ${row.back}  · state now: ${row.stateAfter}  · state while measured: ${row.stateWhile}`);
      if (row.stateWhile === "active" && row.applied !== "paused")
        lines.push("  WARNING: the feature was active again while it was measured — this row is a baseline, not a result");
    }
    if (row.excluded?.length) lines.push("  EXCLUDED FROM COMPARISON: " + row.excluded.join(", "));
    lines.push(`  visibility: ${row.visibilityStart} → ${row.visibilityEnd}; window: ${row.sizeStart.join("×")} → ${row.sizeEnd.join("×")}; instrument window: ${r1(row.instrumentSeconds)}s; process snapshot max latency: ${r1(row.procLatency)}ms`);
    if (row.procLatency > Math.max(500, row.seconds * 100)) lines.push("  process snapshot latency high; content summary unavailable");
    if (!row.procs) lines.push("  process coverage unavailable");
    else if (row.procs.added || row.procs.removed || row.procs.invalid) lines.push(`  process coverage changed: ${row.procs.added} added, ${row.procs.removed} removed, ${row.procs.invalid} invalid counters; CPU totals are incomplete`);
    lines.push("  applied: " + JSON.stringify(row.status));
    lines.push("  pause switch: " + JSON.stringify(row.pause ? { paused: Boolean(row.pause.paused), gamePaused: Boolean(row.pause.gamePaused), holdCount: Array.isArray(row.pause.holds) ? row.pause.holds.length : null } : null));
    lines.push("  cpu: " + cpuLine(row));
    lines.push("  " + procLine(row));
    lines.push(`  paints: ${row.paints} (${perSecond(row.paints, row)})`);
    lines.push("  frames: " + frameLine(row));
    lines.push("  100 ms timer late by: " + lateLine(row));
    lines.push(`  mutations: ${row.mutations.total} (${perSecond(row.mutations.total, row)})  attributes ${row.mutations.attributes}  childList ${row.mutations.childList}  characterData ${row.mutations.characterData}`);
    lines.push("    by kind: " + top(row.attrNames, 8));
    lines.push("    by target: " + top(row.targets, 8));
    lines.push("  long tasks: " + (row.longTasks ? `${row.longTasks.kind} n=${row.longTasks.count} total=${r1(row.longTasks.total)}ms max=${r1(row.longTasks.max)}ms` : "n/a (no longtask / long-animation-frame entry type)"));
  }

  // The median across passes: one spike in a 12 s window must not decide the answer.
  const byLabel = new Map();
  for (const row of rows) {
    if (row.kind === "skipped" || row.excluded?.length) continue;
    const key = row.kind === "baseline" ? "baseline" : row.feature;
    if (!byLabel.has(key)) byLabel.set(key, []);
    byLabel.get(key).push(row);
  }
  const med = (key, get) => median((byLabel.get(key) || []).map(get));
  const baseline = med("baseline", (row) => row.cpu?.process ?? null);
  const medLine = (key) => {
    const rowsOf = byLabel.get(key) || [];
    if (!rowsOf.length) return null;
    const proc = med(key, (row) => row.cpu?.process ?? null);
    return {
      key,
      process: proc,
      processMachine: proc == null ? null : r1(proc / cores),
      thread: med(key, (row) => row.cpu?.thread ?? null),
      content: med(key, (row) => {
        if (!row.procs || row.procs.added || row.procs.removed || row.procs.invalid || row.procLatency > Math.max(500, row.seconds * 100)) return null;
        const content = row.procs.byType.filter((entry) => /content|web|privilegedabout|privilegedmoz/i.test(entry.type));
        return content?.length ? nsToCoreShare(content.reduce((sum, entry) => sum + entry.cpuNs, 0), row.procSeconds || row.seconds) : null;
      }),
      paints: med(key, (row) => row.paints / (row.instrumentSeconds || row.seconds)),
      over50: med(key, (row) => row.frames?.over50 ?? null),
      lateMax: med(key, (row) => row.late?.max ?? null),
      mutations: med(key, (row) => row.mutations.total / (row.instrumentSeconds || row.seconds)),
      // max − min of the one number every conclusion rests on. A median of three scores that disagree by 30 points is
      // arithmetic, not evidence, and the report has to say which one it is.
      spread: (() => {
        const list = rowsOf.map((row) => row.cpu?.process).filter((v) => typeof v === "number" && Number.isFinite(v));
        return list.length > 1 ? Math.max(...list) - Math.min(...list) : 0;
      })(),
      n: rowsOf.length,
    };
  };
  const summary = [...byLabel.keys()].map(medLine).filter(Boolean);
  const summaryRow = (entry) => [
    entry.key,
    entry.process == null ? "n/a" : r1(entry.process),
    entry.processMachine == null ? "n/a" : entry.processMachine,
    entry.thread == null ? "n/a" : r1(entry.thread),
    entry.content == null ? "n/a" : r1(entry.content),
    [entry.paints == null ? "n/a" : r1(entry.paints), entry.over50 == null ? "n/a" : Math.round(entry.over50), entry.lateMax == null ? "n/a" : r1(entry.lateMax), entry.mutations == null ? "n/a" : r1(entry.mutations)].join(" | "),
    entry.n,
  ];
  lines.push("", "SUMMARY (median of each row's passes)  what | process % of a core | % of the machine | main thread % of a core | content % of a core | paints/s | frames over 50 ms | timer max late ms | mutations/s | rows");
  for (const entry of summary) lines.push(summaryRow(entry).join(" | "));

  // The answer to "which feature costs what": baseline minus that feature's rows.
  const base = summary.find((entry) => entry.key === "baseline");
  if (base && base.process != null) {
    lines.push("", "COMPARISON (baseline median − off median; observational, not causal)");
    for (const entry of summary) {
      if (entry.key === "baseline" || entry.process == null) continue;
      const saving = base.process - entry.process;
      const share = base.process > 0 ? Math.round((saving / base.process) * 100) : null;
      // Three honesty marks, each from the 2026-12-05 run: a thin row is not a median; a row whose own passes disagree by
      // more than the baseline's spread is noise, not a saving; and a negative "saving" larger than the whole baseline
      // means the feature's *off* state was the expensive one — a bug, never a saving, and it must not read as one.
      const spread = entry.spread;
      const thin = entry.n < 3 || entry.n < passes ? `  [${entry.n}/${passes} passes — limited samples, read with care]` : "";
      const noisy = base.spread != null && spread != null && spread > Math.max(2, base.spread) && entry.n < 5
        ? `  [its own passes disagree by ${r1(spread)} points — high variation; interpret cautiously]` : "";
      const inverted = saving < -Math.abs(base.process)
        ? `  [off state is higher by ${r1(-saving)}% of a core; investigate interactions and noise]` : "";
      lines.push(`  ${String(entry.key).padEnd(20)} ${(saving >= 0 ? "+" : "")}${r1(saving)}% of a core` + (share == null ? "" : `  (${share}% of the baseline)`) + thin + noisy + inverted);
    }
  }
  // Rows that produced no number at all, with the runtime's own reason for each: otherwise they simply vanish from
  // the summary and the run looks complete when a feature was never measured.
  const skipped = rows.filter((row) => row.kind === "skipped");
  if (skipped.length) {
    const byFeature = new Map();
    for (const row of skipped) {
      const note = [row.recovered && row.recovered !== "unchanged" ? "retry: " + row.recovered : "", whyOf(row.feature)].filter(Boolean).join(" — ");
      byFeature.set(row.feature, row.skipped + (note ? " — " + note : ""));
    }
    lines.push("", "NOT MEASURED");
    for (const [feature, why] of byFeature) lines.push(`  ${String(feature).padEnd(20)} ${why}`);
  }
  lines.push("", `state handed back: level ${levelRestored}${holdWas ? ", pre-existing probe hold left unchanged" : ""}, ${sleepers.size} feature(s) not verified restored`);
  lines.push(`browser memory at the end: ${totalMB == null ? "n/a" : totalMB + " MB across every process"}`);

  const text = lines.join("\n");
  let copied = false;
  try {
    Cc["@mozilla.org/widget/clipboardhelper;1"].getService(Ci.nsIClipboardHelper).copyString(__pasteLog.format(text));
    copied = true;
  } catch (error) {
    console.error("[feature probe] clipboard failed; copy the report printed below", error);
  }
  console.log(text);
  return `Feature probe done: ${summary.length} row group(s), ${passes} pass(es). ${copied ? `The report is in the clipboard (${text.length} chars).` : "Clipboard unavailable; copy the printed report."}`;
  } finally {
    try { w.clearInterval(heartbeatTimer); } catch (_) {}
    try { restore(); } catch (error) { console.warn("[feature probe] cleanup failed", error); }
    try { cpu?.close(); } finally {
      w.__featureProbe = null;
      finish();
      __pasteLog.restore();
    }
  }
})().catch((error) => {
  // A throw must not leave a feature suspended or a level changed behind it.
  try {
    const w = Services.wm.getMostRecentWindow("navigator:browser");
    w?.__featureProbe?.stop?.();
  } catch (_) {}
  console.error("[feature probe]", error);
  throw error;
});
