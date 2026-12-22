/* Zentral idle probe — what does a resting window cost, and which Hardcore level removes it?
 *
 * Paste this whole file into the Browser Console (Ctrl+Shift+J) and press Enter. Keep the window at rest for about
 * a minute: no mouse movement, no typing, no tab switching. The probe measures the window once per Hardcore level
 * (off, 1, 2 — the window changes three times, that is the point) and puts the level back the way it found it.
 * Level 3 needs a restart, so it is not in the series: restart with level 3 and run the probe again for that row.
 *
 * Per level it reports:
 *   - CPU time of the whole process and of the main thread (Windows, through js-ctypes: kernel32!GetProcessTimes
 *     and GetThreadTimes; "n/a" on other systems). Both are given per core and per machine, so they can be read
 *     next to Task Manager.
 *   - paints per second (MozAfterPaint), the frame intervals of one requestAnimationFrame loop, and how late a
 *     100 ms timer fires: three independent signs of a busy main thread.
 *   - DOM mutations in the chrome document: what is being touched while nothing happens.
 *   - long tasks, when the window has a PerformanceObserver for them.
 *
 * The probe reads only, except zen.workspace.zentral.hardcore_level, which it sets once per level and restores
 * (also when the window closes or the probe is stopped). The report is copied to the clipboard and printed below;
 * paste it back in the chat.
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
var __pasteLog = __zentralAutoClipboard();
(async () => {
  const CONFIG = { seconds: 12, settleMs: 2500, levels: ["off", "1", "2"] };
  const PREF = "zen.workspace.zentral.hardcore_level";
  const w = Services.wm.getMostRecentWindow("navigator:browser");
  if (!w) return "No browser window.";
  // A probe that is still running is stopped and waited for, so the level it is about to restore is the real one.
  try {
    const previous = w.__idleProbe;
    previous?.stop?.();
    await previous?.done;
  } catch (_) {}
  const doc = w.document;
  const now = () => w.performance.now();
  const r1 = (n) => Math.round(n * 10) / 10;
  const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);
  const top = (map, n) =>
    [...map].sort((a, b) => b[1] - a[1]).slice(0, n).map(([key, count]) => key + " " + count).join(", ") || "(none)";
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
  let finish = null;
  const done = new Promise((resolve) => {
    finish = resolve;
  });
  w.__idleProbe = {
    stop() {
      cancelled = true;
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

  // ---- CPU time of the process and of this (main) thread. A FILETIME is two 32-bit halves of 100 ns units. ----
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
      console.warn("[idle probe] CPU time is not available", error);
      try { lib?.close(); } catch (_) {}
      return null;
    }
  };
  const cpu = makeCpu();
  const cores = w.navigator?.hardwareConcurrency || 1;

  // ---- the level the probe found, and how to put it back ----
  const type = Services.prefs.getPrefType(PREF);
  const hadUser = Services.prefs.prefHasUserValue(PREF);
  const saved =
    type === 32 ? Services.prefs.getStringPref(PREF) : type === 64 ? Services.prefs.getIntPref(PREF) : type === 128 ? Services.prefs.getBoolPref(PREF) : null;
  let restored = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    try { w.removeEventListener("unload", restore, true); } catch (_) {}
    try {
      if (!hadUser) Services.prefs.clearUserPref(PREF);
      else if (type === 64) Services.prefs.setIntPref(PREF, saved);
      else if (type === 128) Services.prefs.setBoolPref(PREF, saved);
      else if (type === 32) Services.prefs.setStringPref(PREF, saved);
    } catch (error) {
      console.warn("[idle probe] could not put the level back", error);
    }
  };
  w.addEventListener("unload", restore, true);

  // ---- one measurement ----
  const measure = async (level) => {
    const frames = [], late = [];
    const mutations = { total: 0, attributes: 0, childList: 0, characterData: 0 };
    const attrNames = new Map(), targets = new Map(), added = new Map(), removed = new Map();
    // Which surface each mutation lands on. `targets` keys on `#id` else a bare nodeName, so every `.zn-cal-*` div and
    // every anonymous `<div>` collapses into one bucket and a report says "445 childList on div" — which names nothing.
    // The component prefix (`zn-cal-`, `zw-`, `zbw-`) is the part that matters: it says which feature is repainting.
    const components = new Map();
    const componentOf = (el) => {
      for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
        if (node.id === "zentral-notes-sheet" || node.id?.startsWith("zn-")) return "notes";
        if (node.id === "zentral-boost-widget" || node.id?.startsWith("zbw-")) return "boost-widget";
        if (node.id?.startsWith("zw-")) return "widgets";
        const cls = typeof node.className === "string" ? node.className : "";
        const m = /\b(zn|zbw|zw)-[a-z]/.exec(cls);
        if (m) return m[1] === "zn" ? "notes" : m[1] === "zbw" ? "boost-widget" : "widgets";
      }
      return null;
    };
    // Is the Notes card on screen at all? A calendar repainting while the card is closed is a different bug from one
    // repainting because a person is looking at it, and the two need different fixes.
    const notesOpen = () => {
      const sheet = doc.querySelector("#zentral-notes-sheet");
      if (!sheet) return "absent";
      const hidden = sheet.hidden === true || sheet.getAttribute("hidden") !== null;
      const box = sheet.getBoundingClientRect?.() || null;
      const shown = box && box.width > 0 && box.height > 0;
      return hidden || !shown ? "closed" : "open";
    };
    let paints = 0, raf = 0, heartbeat = 0, stopped = false, longTasks = null, observer = null;
    const mo = new w.MutationObserver((records) => {
      for (const record of records) {
        mutations.total++;
        if (mutations[record.type] !== undefined) mutations[record.type]++;
        const key = record.attributeName ? "@" + record.attributeName : record.type;
        attrNames.set(key, (attrNames.get(key) || 0) + 1);
        const node = record.target;
        const label = node.id ? "#" + node.id : node.nodeName || "?";
        if (targets.has(label) || targets.size < 300) targets.set(label, (targets.get(label) || 0) + 1);
        // A childList record names the node that came or went, too: "624 childList on the toolbar" cannot be acted on,
        // "624 childList on the toolbar because .zw-card was re-inserted" can.
        // A bare `.className` is not enough on this window: the toolbar churn is `<label>`, `<toolbaritem>` and other
        // XUL nodes whose class is empty or shared, so the name is `<nodeName>#id.class` with the id kept (which is how
        // an extension's own node is told apart from ours), capped so a long class list cannot flood the report.
        const input = record.target;
        const component = componentOf(input);
        if (component) components.set(component, (components.get(component) || 0) + 1);
        const nameOf = (el) => {
          if (!el) return "?";
          const kind = el.nodeName || "?";
          const id = el.id ? "#" + el.id : "";
          const cls = typeof el.className === "string" && el.className.trim() ? "." + el.className.trim().split(/\s+/)[0] : "";
          return (kind + id + cls).slice(0, 48);
        };
        for (const child of record.addedNodes || []) added.set(nameOf(child), (added.get(nameOf(child)) || 0) + 1);
        for (const child of record.removedNodes || []) removed.set(nameOf(child), (removed.get(nameOf(child)) || 0) + 1);
      }
    });
    mo.observe(doc, { subtree: true, childList: true, attributes: true, characterData: true });
    const onPaint = () => { paints++; };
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
    const status = w.ZentralHardcore?.status?.() ?? null;
    const pause = w.ZentralRuntime?.performance?.snapshot?.() ?? null;
    const before = cpu ? cpu.sample() : null;
    const t0 = now();
    let t1 = t0;
    let after = before;
    // The listeners, the rAF loop and the two observers are released on the way out of the row, whatever happened in
    // it. Before, they were released after the await on the happy path only: a throw in between (a getter that is gone
    // after a hot reload, a sample that fails) left a rAF loop and a document observer running in the window, which is
    // exactly the cost the probe exists to measure.
    try {
      await sleep(CONFIG.seconds * 1000);
      t1 = now();
      after = cpu ? cpu.sample() : null;
    } finally {
      stopped = true;
      w.cancelAnimationFrame(raf);
      w.clearInterval(heartbeat);
      w.removeEventListener("MozAfterPaint", onPaint, true);
      mo.disconnect();
      try { observer?.disconnect(); } catch (_) {}
    }
    const wall = t1 - t0;
    return {
      level, seconds: wall / 1000, status, pause, paints,
      // 100 ns units -> ms (/ 10000), then a share of the wall time.
      cpu: cpu ? { process: pct((after.process - before.process) / 10000, wall), thread: pct((after.thread - before.thread) / 10000, wall) } : null,
      frames: stats(frames), late: stats(late), mutations, attrNames, targets, components, notes: notesOpen(),
      // The five busiest node NAMES, not ids: `.zn-cal-time-view`, `.zn-cal-time-grid-row` and friends are the thing a
      // person can be pointed at, and they were invisible in the old report because they carry neither id nor tag alone.
      nodes: [...targets.keys()]
        .filter((key) => !key.startsWith("#"))
        .map((key) => [key, targets.get(key)])
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6),
      added, removed, longTasks,
    };
  };

  // ---- the series ----
  const rows = [];
  for (const level of CONFIG.levels) {
    if (cancelled) break;
    try {
      Services.prefs.setStringPref(PREF, level);
    } catch (error) {
      console.error("[idle probe] cannot set the level", error);
      break;
    }
    await sleep(CONFIG.settleMs);
    if (cancelled) break;
    rows.push(await measure(level));
  }
  restore();
  cpu?.close();

  // ---- the report ----
  const cpuLine = (row) =>
    row.cpu
      ? `process ${row.cpu.process}% of one core (${r1(row.cpu.process / cores)}% of the machine) · main thread ${row.cpu.thread}% of one core (${r1(row.cpu.thread / cores)}% of the machine)`
      : "n/a";
  // A window that was cut short (stop) has no meaningful rate.
  const rate = (count, row) => (row.seconds >= 0.5 ? r1(count / row.seconds) : "n/a");
  const perSecond = (count, row) => {
    const value = rate(count, row);
    return value === "n/a" ? value : value + "/s";
  };
  const frameLine = (row) =>
    row.frames
      ? `n=${row.frames.n} mean=${r1(row.frames.mean)}ms p95=${r1(row.frames.p95)}ms max=${r1(row.frames.max)}ms over50=${row.frames.over50}`
      : "none";
  const lateLine = (row) =>
    row.late ? `n=${row.late.n} mean=${r1(row.late.mean)}ms max=${r1(row.late.max)}ms over50=${row.late.over50}` : "none";
  const lines = [];
  lines.push(`ZENTRAL IDLE PROBE  seconds/level=${CONFIG.seconds}  levels=${CONFIG.levels.join(",")}${cancelled ? "  (stopped early)" : ""}`);
  lines.push(`zen=${Services.appinfo.version}  zentral=${w.ZentralRuntime?.version || "none"}  window=${w.innerWidth}x${w.innerHeight}  cores=${cores}  cpu=${cpu ? "kernel32 GetProcessTimes + GetThreadTimes" : "n/a"}`);
  lines.push("the probe's own cost (one rAF loop, one 100 ms timer, one document observer) is inside every number");
  lines.push("cpu is the parent process (the browser UI) and its main thread; web content runs in other processes and is not counted");
  if (w.ZentralRuntime?.hardcore?.startupLevel === 3)
    lines.push("this window started at level 3: Zentral is switched off in it, so the three rows are the same window");
  for (const row of rows) {
    lines.push("", `== level ${row.level} ==  (${r1(row.seconds)} s)`);
    lines.push("  applied: " + JSON.stringify(row.status));
    lines.push("  pause switch: " + JSON.stringify(row.pause));
    lines.push("  cpu: " + cpuLine(row));
    lines.push(`  paints: ${row.paints} (${perSecond(row.paints, row)})`);
    lines.push("  frames: " + frameLine(row));
    lines.push("  100 ms timer late by: " + lateLine(row));
    lines.push(`  mutations: ${row.mutations.total} (${perSecond(row.mutations.total, row)})  attributes ${row.mutations.attributes}  childList ${row.mutations.childList}  characterData ${row.mutations.characterData}`);
    lines.push("    by kind: " + top(row.attrNames, 8));
    lines.push("    by component: " + (row.components?.size ? top(row.components, 6) : "none of ours"));
    lines.push("    Notes card while measuring: " + row.notes);
    lines.push("    by target: " + top(row.targets, 8));
    if (row.nodes?.length) lines.push("    busiest node names: " + row.nodes.map(([n, c]) => `${n} ${c}`).join(", "));
    if (row.added?.size || row.removed?.size) {
      lines.push("    added: " + top(row.added, 6));
      lines.push("    removed: " + top(row.removed, 6));
    }
    lines.push("  long tasks: " + (row.longTasks ? `${row.longTasks.kind} n=${row.longTasks.count} total=${r1(row.longTasks.total)}ms max=${r1(row.longTasks.max)}ms` : "n/a (no longtask / long-animation-frame entry type)"));
  }
  lines.push("", "SUMMARY  level | process % of machine | main thread % of machine | paints/s | frames over 50 ms | max frame ms | timer max late ms | mutations/s");
  for (const row of rows) {
    lines.push([
      row.level,
      row.cpu ? r1(row.cpu.process / cores) : "n/a",
      row.cpu ? r1(row.cpu.thread / cores) : "n/a",
      rate(row.paints, row),
      row.frames ? row.frames.over50 : "n/a",
      row.frames ? r1(row.frames.max) : "n/a",
      row.late ? r1(row.late.max) : "n/a",
      rate(row.mutations.total, row),
    ].join(" | "));
  }
  const text = lines.join("\n");
  try {
    Cc["@mozilla.org/widget/clipboardhelper;1"].getService(Ci.nsIClipboardHelper).copyString(typeof __pasteLog?.format === "function" ? __pasteLog.format(text) : text);
  } catch (error) {
    console.error("[idle probe] clipboard failed", error);
  }
  console.log(text);
  w.__idleProbe = null;
  finish();
  return `Idle probe done: ${rows.length} level(s) measured, the level is back to ${hadUser ? String(saved) : "its default"}. The report is in the clipboard (${text.length} chars).`;
})()
