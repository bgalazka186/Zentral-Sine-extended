/*
 * ZENTRAL FILE GUIDE - extension/performance/ZentralPerfHarness.uc.js
 *
 * Purpose: The measurement harness that follows P4. It measures this window at rest and with features switched
 *   off, one row per state, and copies the report. It is inert until it is called: no timer, no listener, no
 *   wrapper and no CPU reader exist before `ZentralPerfHarness.run()` (or `.measure()`, `.audit()`).
 * Interaction / execution: Registered as the catalog feature `perf-harness` (alwaysOn, like the mode, so it is
 *   there in a window where everything else is off). It reads ZentralRuntime.snapshot(), suspend / resume /
 *   setAvailable and the Hardcore level, and nothing else; it never writes a module switch. The passes, the
 *   unload policy and the safety rules are in docs/perf-harness-design.md.
 * Ownership / failure: Owns window.ZentralPerfHarness, the timer wrappers it installs for the length of one
 *   measurement, and its suspension bookkeeping. Every exit (the end, stop(), the window closing, the feature
 *   being destroyed) resumes what it suspended and puts the level back. A feature that does not come back is
 *   reported by name and is not touched again in this window.
 * Registration: perf-harness
 * Loaded/created by: loader/ZentralCatalog.js
 * Direct local resource paths: none
 * Returned factory API: none (init returns a disposer; window.ZentralPerfHarness is the console API)
 *
 * Navigation: ARCHITECTURE.md and FILE_GUIDE.json map the whole tree. Symbols below are static
 * contracts from this source, not a promise that every collaborator is enabled at runtime.
 */
(function () {
  "use strict";
  const ZentralRuntime = window.ZentralRuntime;
  // Full pack only: a standalone module has no other feature to measure.
  if (!ZentralRuntime) return;

  const PREF = "zen.workspace.zentral.hardcore_level";
  // The four modules Hardcore level 2 already suspends and resumes: the only ones a series may unload without an
  // audit (docs/perf-harness-design.md, "Unload policy").
  const SAFE = ["video", "rss", "widgets", "notes"];
  // Never unloaded in a live window: the panel suite (its parts are generators owned by the coordinator's cleanup
  // list, not feature scopes), the mode that owns the level, and the harness itself.
  const NEVER = new Set(["apps", "base-bridge", "panels", "panel-enhancements", "hardcore", "perf-harness"]);
  // What the owner is asked to repeat in pass 4, per feature.
  const ACTIONS = {
    "compact-hover": "move the pointer into the window over the sidebar edge and out again",
    notes: "open and close the Notes panel",
    rss: "open and close the RSS panel",
    widgets: "open and close the widgets panel",
    video: "start and stop a video preview",
    "tab-groups": "expand and collapse a tab group",
    "colorful-folders": "open a folder's context menu, then Folder colors",
    "library-resize": "open the Library panel and resize it",
    startup: "switch to a tab that was not loaded",
    "tab-drag": "drag a tab and drop it",
    "tab-unload": "middle-click a tab to unload it, then switch to it",
    boost: "open and close the Boost card",
    logger: "switch tabs",
    "theme-service": "switch between a light tab and a dark tab",
  };
  const DEFAULT_ACTION = "open and close the panel it belongs to";
  const DEFAULTS = { seconds: 10, settleMs: 2000, auditMs: 400, countdownMs: 5000, top: 3 };
  // What a caller may ask for at most: a mistyped number must not turn a series into an hour.
  const LIMITS = { seconds: 600, settleMs: 60000, auditMs: 10000, countdownMs: 60000, top: 10 };
  const PASSES = [0, 1, 2, 3, 4];
  const REFUSED_ELSEWHERE =
    "Another window is running a series. The Hardcore level is one preference for every window, so two series would change each other's numbers. Wait for it to end (or call ZentralPerfHarness.stop() in that window) and try again.";
  // A number the caller gave, or the default; never more than the limit.
  const num = (value, fallback, max) => (Number.isFinite(value) && value > 0 ? Math.min(max, value) : fallback);
  const whole = (value, fallback, max) => (Number.isInteger(value) && value > 0 ? Math.min(max, value) : fallback);

  const r1 = (n) => Math.round(n * 10) / 10;
  const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);
  const top = (map, n) =>
    [...map]
      .sort((a, b) => b[1] - a[1])
      .slice(0, n)
      .map(([key, count]) => key + " " + count)
      .join(", ") || "(none)";
  const stats = (values) => {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b);
    // Nearest rank: with 20 values p95 is the 19th, not the 20th (`floor` would always answer the maximum).
    const at = (p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * p) - 1))];
    return {
      n: values.length,
      mean: values.reduce((a, b) => a + b, 0) / values.length,
      p95: at(0.95),
      max: sorted[sorted.length - 1],
      over50: values.filter((v) => v > 50).length,
    };
  };

  ZentralRuntime.register({
    id: "perf-harness",
    init({ lifecycle, runtime }) {
      const now = () => window.performance?.now?.() ?? Date.now();
      // The scripts of this mod run in the browser window, where Services is a global; the fallback is for a
      // scope that has none.
      const Services =
        globalThis.Services ||
        (() => {
          try {
            return ChromeUtils.importESModule("resource://gre/modules/Services.sys.mjs").Services;
          } catch (error) {
            console.warn("[perf harness] Services is not available", error);
            return null;
          }
        })();
      // The harness's own timers use the functions as they were at start-up, so the wrappers it installs while it
      // measures do not count the harness itself.
      const raw = {
        setTimeout: window.setTimeout.bind(window),
        setInterval: window.setInterval.bind(window),
        requestAnimationFrame: window.requestAnimationFrame.bind(window),
        cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
        clearInterval: window.clearInterval.bind(window),
        clearTimeout: window.clearTimeout.bind(window),
      };
      const cores = window.navigator?.hardwareConcurrency || 1;

      let running = false,
        cancelled = false,
        wake = null,
        currentPass = null,
        rows = [],
        notes = [],
        lastReport = "",
        lastRun = null,
        lastAudit = null,
        cpu = null,
        savedLevel = null,
        wroteLevel = null,
        driftNoted = false,
        finished = Promise.resolve(""),
        finish = null;
      const suspended = new Map(); // id -> { available }
      const audited = new Set();
      const broken = new Set();

      /* ---------------------------------------------------------- small helpers */
      // The series must unwind at once when it was stopped or when its feature was destroyed.
      const halted = () => cancelled || !lifecycle.active;
      // A sleep stop() can cut short. `own` timers are created with the unwrapped functions.
      const sleep = (ms, own = false) =>
        new Promise((resolve) => {
          // A series that is already stopping never waits again, even if stop() came between two sleeps.
          if (halted()) return resolve();
          let id = null;
          let cut = null;
          const done = () => {
            if (wake === cut) wake = null;
            resolve();
          };
          cut = () => {
            if (id !== null) {
              if (own) raw.clearTimeout(id);
              else lifecycle.clearTimeout(id);
              id = null;
            }
            done();
          };
          id = own ? raw.setTimeout(done, ms) : lifecycle.setTimeout(done, ms);
          wake = cut;
        });
      const step = async (ms) => {
        await sleep(ms);
        return !halted();
      };
      const begin = () => {
        finished = new Promise((resolve) => (finish = resolve));
      };
      const end = (value) => {
        const resolve = finish;
        finish = null;
        resolve?.(value);
      };

      const features = () => {
        try {
          return runtime.snapshot?.().features || [];
        } catch (_) {
          return [];
        }
      };
      const feature = (id) => features().find((row) => row.id === id) || null;
      // What every feature scope holds right now: { id, state, cleanups, timers, frames }.
      const liveCounts = () =>
        features()
          .filter((row) => row.live)
          .map((row) => ({ id: row.id, state: row.state, ...row.live }));

      /* ---------------------------------------------------------- the level */
      const readLevel = () => {
        const type = Services.prefs.getPrefType(PREF);
        const value =
          type === 32
            ? Services.prefs.getStringPref(PREF)
            : type === 64
              ? Services.prefs.getIntPref(PREF)
              : type === 128
                ? Services.prefs.getBoolPref(PREF)
                : null;
        return { type, hadUser: Services.prefs.prefHasUserValue(PREF), value };
      };
      const sameLevel = (a, b) => a.type === b.type && a.hadUser === b.hadUser && a.value === b.value;
      // The level is the one thing the harness changes in the window. When it is not what the harness last wrote,
      // someone changed it during the series: false, or the value it was changed to.
      const levelDrifted = () => {
        if (wroteLevel === null) return false;
        try {
          const current = readLevel();
          return current.type === 32 && current.value === wroteLevel ? false : JSON.stringify(current.value);
        } catch (_) {
          return false;
        }
      };
      // Says once that the level was changed, and answers what it was changed to (or false). It is said from the
      // first place that notices (a row, or a pass that needs another level), and only once.
      const noteDrift = (because) => {
        const drift = levelDrifted();
        if (drift && !driftNoted) {
          driftNoted = true;
          notes.push(
            `the Hardcore level was changed to ${drift} during the series; ` +
              (because || `the rows marked "level changed" were taken under a level the harness did not set`),
          );
        }
        return drift;
      };
      // True when the level is what it was asked to be afterwards. A write that fails is not pretended to work:
      // a row measured at another level would be labelled with a level it did not have.
      const ensureLevel = (value) => {
        try {
          const current = readLevel();
          noteDrift("the series goes on with the level it needs");
          if (current.type === 32 && current.value === value) {
            wroteLevel = value;
            return true;
          }
          Services.prefs.setStringPref(PREF, value);
          wroteLevel = value;
          return true;
        } catch (error) {
          console.warn("[perf harness] could not set the level", error);
          return false;
        }
      };
      const restoreLevel = () => {
        const saved = savedLevel;
        const wrote = wroteLevel;
        savedLevel = null;
        wroteLevel = null;
        if (!saved) return;
        // Reading the level back can fail without meaning the value cannot be written, so the saved level is
        // written unless the read succeeded and says it is already there.
        let current = null;
        try {
          current = readLevel();
        } catch (_) {}
        if (current) {
          // A change made after the last level the harness needed: always said, in its own words, so the report
          // keeps both halves ("what it was changed to" and "what it was put back to") even when a row already
          // reported the change.
          if (wrote !== null && !(current.type === 32 && current.value === wrote))
            notes.push(
              `at the end of the series the Hardcore level was ${JSON.stringify(current.value)}, not ${JSON.stringify(wrote)}; it was put back to ${saved.hadUser ? JSON.stringify(saved.value) : "(no value of its own, so the default)"}`,
            );
          else if (sameLevel(current, saved)) return;
        }
        try {
          if (!saved.hadUser) Services.prefs.clearUserPref(PREF);
          else if (saved.type === 64) Services.prefs.setIntPref(PREF, saved.value);
          else if (saved.type === 128) Services.prefs.setBoolPref(PREF, saved.value);
          else if (saved.type === 32) Services.prefs.setStringPref(PREF, saved.value);
        } catch (error) {
          console.warn("[perf harness] could not put the level back", error);
        }
      };

      /* ---------------------------------------------------------- suspend / resume */
      const suspend = (id) => {
        if (suspended.has(id) || broken.has(id)) return false;
        const row = feature(id);
        // A feature the snapshot does not list cannot be put back by resume(): nothing is suspended here.
        if (!row) return false;
        let ok = false;
        try {
          ok = runtime.suspend?.(id) === true;
        } catch (error) {
          console.warn("[perf harness] suspend failed", id, error);
        }
        if (ok) suspended.set(id, { available: row?.available !== false });
        return ok;
      };
      const resume = (id) => {
        const entry = suspended.get(id);
        if (!entry) return false;
        suspended.delete(id);
        let ok = false;
        try {
          ok = runtime.resume?.(id) === true;
        } catch (error) {
          console.warn("[perf harness] resume failed", id, error);
        }
        // A feature that was unavailable before is made unavailable again. A feature the runtime left disabled (the
        // owner switched its module off while it was held) stays disabled: availability would not change anything
        // there, and the module switch is not the harness's to fight.
        if (ok && !entry.available && feature(id)?.state !== "disabled") {
          try {
            runtime.setAvailable?.(id, false);
          } catch (_) {}
        }
        return ok;
      };
      const resumeAll = () => {
        for (const id of [...suspended.keys()]) resume(id);
      };
      // "Came back" means: the runtime re-initialized it and its own postcondition held, in the state it was in.
      // null when it did; otherwise why it did not. Only a real failure is remembered as broken: a module switch
      // the owner turned off during the series is not a broken feature.
      const cameBack = (id, before) => {
        const row = feature(id);
        if (row?.state === "disabled") return "its module switch was turned off during the series";
        if (row && row.state === before && !row.error) return null;
        broken.add(id);
        return "did not come back (" + (row?.state || "missing") + "); it is left alone from here on";
      };

      /* ---------------------------------------------------------- CPU: process and main thread */
      // A FILETIME is two 32-bit halves of 100 ns units.
      const makeCpu = () => {
        if (Services?.appinfo?.OS !== "WINNT") return null;
        // js-ctypes is not a global of a browser window. It is imported from its module (moz-src:// is how the
        // browser's own modules import it) or asked for from its component, which puts ctypes on the scope it is
        // called with. An older build has the bare global; the first of the three that works is used.
        let K = null;
        try {
          if (typeof ctypes === "object" && ctypes) K = ctypes;
        } catch (_) {}
        if (!K) {
          try {
            K = ChromeUtils.importESModule("moz-src:///toolkit/components/ctypes/ctypes.sys.mjs")?.ctypes || null;
          } catch (_) {}
        }
        if (!K) {
          try {
            const scope = {};
            const classes = globalThis.Cc || Components.classes;
            classes["@mozilla.org/jsctypes;1"].createInstance()(scope);
            K = scope.ctypes || null;
          } catch (_) {}
        }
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
            const creation = new FILETIME(),
              exit = new FILETIME(),
              kernel = new FILETIME(),
              user = new FILETIME();
            if (!call(handle, creation.address(), exit.address(), kernel.address(), user.address()))
              throw new Error("GetProcessTimes / GetThreadTimes failed");
            return units(kernel) + units(user);
          };
          return {
            sample: () => ({ process: read(getProcessTimes, currentProcess()), thread: read(getThreadTimes, currentThread()) }),
            close: () => {
              try {
                lib.close();
              } catch (_) {}
            },
          };
        } catch (error) {
          console.warn("[perf harness] CPU time is not available", error);
          try {
            lib?.close();
          } catch (_) {}
          return null;
        }
      };
      const sampleCpu = () => {
        if (cpu === null) cpu = makeCpu() || false;
        if (!cpu) return null;
        try {
          return cpu.sample();
        } catch (error) {
          console.warn("[perf harness] CPU time is not available", error);
          cpu = false;
          return null;
        }
      };

      /* ---------------------------------------------------------- timer wrappers */
      // For the length of one measurement the window's three timer functions are wrapped: how many were created,
      // how many fired, how late they fired and how long their callbacks ran. The wrappers are transparent and
      // are removed before the measurement returns.
      const installWrappers = () => {
        const names = ["setTimeout", "setInterval", "requestAnimationFrame"];
        const original = {};
        const wasOwn = {};
        for (const name of names) {
          original[name] = window[name];
          wasOwn[name] = Object.prototype.hasOwnProperty.call(window, name);
        }
        const mine = {};
        const buckets = {
          timeout: { created: 0, fired: 0, ms: 0, late: 0, maxLate: 0 },
          interval: { created: 0, fired: 0, ms: 0, late: 0, maxLate: 0 },
          raf: { created: 0, fired: 0, ms: 0, late: 0, maxLate: 0 },
        };
        const due = new Map(); // interval id -> when its next callback is due
        const run = (kind, callback, expected, self, args) => {
          const bucket = buckets[kind];
          const at = now();
          bucket.fired++;
          if (expected !== null) {
            const late = Math.max(0, at - expected);
            bucket.late += late;
            if (late > bucket.maxLate) bucket.maxLate = late;
          }
          const started = now();
          try {
            // A timer callback is called with the window as its `this`, also when the timer was created by a bare
            // setTimeout(...) in strict code.
            return callback.apply(self || window, args);
          } finally {
            bucket.ms += now() - started;
          }
        };
        const restore = () => {
          for (const name of names) {
            // Only what the harness installed is removed, and the window is left as it was: a wrapper another mod
            // put there in the meantime stays, and a function the window inherited is inherited again.
            if (window[name] !== mine[name]) continue;
            if (wasOwn[name]) window[name] = original[name];
            else delete window[name];
          }
        };
        try {
          window.setTimeout = mine.setTimeout = function (callback, delay, ...rest) {
            buckets.timeout.created++;
            if (typeof callback !== "function") return original.setTimeout.call(window, callback, delay, ...rest);
            const expected = now() + (Number(delay) > 0 ? Number(delay) : 0);
            return original.setTimeout.call(window, function (...args) {
              return run("timeout", callback, expected, this, args);
            }, delay, ...rest);
          };
          window.setInterval = mine.setInterval = function (callback, delay, ...rest) {
            buckets.interval.created++;
            if (typeof callback !== "function") return original.setInterval.call(window, callback, delay, ...rest);
            const wait = Number(delay) > 0 ? Number(delay) : 0;
            const id = original.setInterval.call(window, function (...args) {
              const at = now();
              const expected = due.has(id) ? due.get(id) : at;
              due.set(id, at + wait);
              return run("interval", callback, expected, this, args);
            }, delay, ...rest);
            if (due.size > 5000) due.clear();
            due.set(id, now() + wait);
            return id;
          };
          window.requestAnimationFrame = mine.requestAnimationFrame = function (callback) {
            buckets.raf.created++;
            if (typeof callback !== "function") return original.requestAnimationFrame.call(window, callback);
            return original.requestAnimationFrame.call(window, function (...args) {
              return run("raf", callback, null, this, args);
            });
          };
        } catch (error) {
          restore();
          throw error;
        }
        return { buckets, restore };
      };

      /* ---------------------------------------------------------- one measurement */
      const measureRow = async (label, extra = {}) => {
        // A row is never started for a series that is already stopping.
        if (halted()) return null;
        const seconds = num(extra.seconds, DEFAULTS.seconds, LIMITS.seconds);
        // A row taken under a level the harness did not set is kept and marked: it is not comparable with the
        // others. Checked when the row begins and when it ends, so a change made during the row marks it too.
        let drift = noteDrift();
        const frames = [],
          late = [];
        const mutations = { total: 0, attributes: 0, childList: 0, characterData: 0 };
        const kinds = new Map(),
          targets = new Map();
        let paints = 0,
          longTasks = null,
          longObserver = null,
          stopped = false,
          rafId = null,
          heartbeat = null,
          wrappers = null,
          t1 = null,
          after = null,
          cut = false;
        // A window with no MutationObserver (or one that refuses the whole document) is still measured: the row
        // says "0 mutations" and nothing else changes.
        const countRecords = (records) => {
          for (const record of records) {
            mutations.total++;
            if (mutations[record.type] !== undefined) mutations[record.type]++;
            const kind = record.attributeName ? "@" + record.attributeName : record.type;
            kinds.set(kind, (kinds.get(kind) || 0) + 1);
            const node = record.target;
            const name = node.id ? "#" + node.id : node.nodeName || "?";
            if (targets.has(name) || targets.size < 300) targets.set(name, (targets.get(name) || 0) + 1);
          }
        };
        let mo = null;
        try {
          mo = new window.MutationObserver(countRecords);
        } catch (error) {
          console.warn("[perf harness] the document observer is not available", error);
          mo = null;
        }
        const onPaint = () => {
          paints++;
        };
        const liveStart = liveCounts();
        const before = sampleCpu();
        const t0 = now();
        try {
          mo?.observe(window.document, { subtree: true, childList: true, attributes: true, characterData: true });
          window.addEventListener("MozAfterPaint", onPaint, true);
          try {
            const types = window.PerformanceObserver?.supportedEntryTypes;
            const kind = types?.includes("longtask") ? "longtask" : types?.includes("long-animation-frame") ? "long-animation-frame" : null;
            if (kind) {
              longTasks = { kind, count: 0, total: 0, max: 0 };
              longObserver = new window.PerformanceObserver((list) => {
                for (const entry of list.getEntries()) {
                  longTasks.count++;
                  longTasks.total += entry.duration;
                  longTasks.max = Math.max(longTasks.max, entry.duration);
                }
              });
              longObserver.observe({ type: kind, buffered: false });
            }
          } catch (_) {}
          wrappers = installWrappers();
          let last = null;
          const tick = (timestamp) => {
            if (stopped) return;
            if (last !== null) frames.push(timestamp - last);
            last = timestamp;
            rafId = raw.requestAnimationFrame(tick);
          };
          rafId = raw.requestAnimationFrame(tick);
          let expected = now() + 100;
          heartbeat = raw.setInterval(() => {
            const at = now();
            late.push(Math.max(0, at - expected));
            expected = at + 100;
          }, 100);
          await sleep(seconds * 1000, true);
          // The CPU reading is taken next to the wall-clock reading, so the clean-up below is not in the number.
          t1 = now();
          after = sampleCpu();
          cut = halted();
        } finally {
          stopped = true;
          if (rafId !== null) raw.cancelAnimationFrame(rafId);
          if (heartbeat !== null) raw.clearInterval(heartbeat);
          window.removeEventListener("MozAfterPaint", onPaint, true);
          try {
            mo?.disconnect();
          } catch (_) {}
          try {
            longObserver?.disconnect();
          } catch (_) {}
          wrappers?.restore();
        }
        const wall = (t1 ?? now()) - t0;
        drift = noteDrift() || drift;
        const liveEnd = liveCounts();
        return {
          label,
          ...extra,
          cut,
          drift: !!drift,
          hidden: window.document?.hidden === true,
          seconds: wall / 1000,
          paints,
          // 100 ns units -> ms (/ 10000), then a share of the wall time.
          cpu: before && after ? { process: pct((after.process - before.process) / 10000, wall), thread: pct((after.thread - before.thread) / 10000, wall) } : null,
          frames: stats(frames),
          late: stats(late),
          mutations,
          kinds,
          targets,
          longTasks,
          timers: wrappers ? wrappers.buckets : null,
          live: liveEnd,
          liveStart,
        };
      };
      // A row is kept only when it was started: a series stopped between two rows does not add an empty one. A row
      // that was cut short in the middle is kept and marked, so the report says what was measured.
      const addRow = async (label, extra) => {
        const row = await measureRow(label, extra);
        if (row) rows.push(row);
        return row;
      };

      const rate = (count, row) => (row.seconds >= 0.5 ? r1(count / row.seconds) : "n/a");
      // A short row keeps two decimals: 50 ms must not read as 0.1 s.
      const secs = (row) => (row.seconds >= 1 ? r1(row.seconds) : Math.round(row.seconds * 100) / 100);
      const perSecond = (count, row) => {
        const value = rate(count, row);
        return value === "n/a" ? value : value + "/s";
      };
      const number = (value) => (typeof value === "number" ? value : 0);

      /* ---------------------------------------------------------- the audit */
      // Suspend and resume each candidate once. "Audited" means: it came back in the state it was in, with the
      // runtime's own postcondition true. It is not a visual check.
      const auditLine = (r) =>
        `audit: tested=${r.tested.length} ok=${r.ok.join(",") || "(none)"} failed=${r.failed.map((f) => f.id + " (" + f.why + ")").join("; ") || "(none)"} skipped=${r.skipped.length}`;
      const audit = async (options = {}) => {
        if (running) return { error: "A series is running. Call ZentralPerfHarness.stop() first." };
        if (busyElsewhere()) return { error: REFUSED_ELSEWHERE };
        const stage = notReady();
        if (stage) return { error: `The mod is not ready in this window (start-up stage: ${stage}). Wait until it is ready and try again.` };
        running = true;
        cancelled = false;
        begin();
        const wait = num(options.settleMs, DEFAULTS.auditMs, LIMITS.auditMs);
        const result = { tested: [], ok: [], failed: [], skipped: [] };
        try {
          const list = features();
          const needed = new Map();
          for (const row of list)
            for (const dep of [...(row.requires || []), ...(row.sources || [])]) {
              if (!needed.has(dep)) needed.set(dep, []);
              needed.get(dep).push(row.id);
            }
          for (const row of list) {
            if (halted()) break;
            if (row.part) {
              result.skipped.push({ id: row.id, why: "a panel part is never suspended on its own" });
              continue;
            }
            if (NEVER.has(row.id)) {
              result.skipped.push({ id: row.id, why: "never suspended by the harness" });
              continue;
            }
            if (SAFE.includes(row.id)) {
              result.skipped.push({ id: row.id, why: "already on the safe list" });
              continue;
            }
            if (broken.has(row.id)) {
              result.skipped.push({ id: row.id, why: "did not come back earlier" });
              continue;
            }
            if (!["active", "dormant"].includes(row.state)) {
              result.skipped.push({ id: row.id, why: "state " + row.state });
              continue;
            }
            if (needed.has(row.id)) {
              result.skipped.push({ id: row.id, why: "needed by " + needed.get(row.id).join(", ") });
              continue;
            }
            result.tested.push(row.id);
            if (!suspend(row.id)) {
              result.failed.push({ id: row.id, why: "the runtime refused to suspend it" });
              continue;
            }
            if (!(await step(wait))) break;
            resume(row.id);
            if (!(await step(wait))) break;
            const back = feature(row.id);
            if (back?.state === "disabled") {
              // Not a broken feature: the owner switched the module off while the audit was running.
              result.failed.push({ id: row.id, why: "its module switch was turned off during the audit" });
            } else if (back && back.state === row.state && !back.error) {
              audited.add(row.id);
              result.ok.push(row.id);
            } else {
              broken.add(row.id);
              result.failed.push({
                id: row.id,
                why: "came back as " + (back?.state || "missing") + (back?.error ? " (" + back.error + ")" : ""),
              });
            }
          }
        } catch (error) {
          console.warn("[perf harness] the audit failed", error);
          result.failed.push({ id: "(audit)", why: String(error?.message || error) });
        } finally {
          resumeAll();
          running = false;
          lastAudit = result;
          end(result);
        }
        // The console shows the object; this line is the part to read out loud.
        console.log("[perf harness] " + auditLine(result) + (cancelled ? " (stopped early)" : ""));
        return result;
      };

      /* ---------------------------------------------------------- the passes */
      const resolveTargets = (value) => {
        const wanted = [...new Set(value === "audited" ? [...SAFE, ...audited] : Array.isArray(value) ? value : SAFE)];
        if (!Array.isArray(value) && value !== "audited" && value !== "safe")
          notes.push(`${JSON.stringify(value) ?? String(value)} is not a target list ("safe", "audited" or an array of ids); the safe list is used.`);
        const out = [];
        for (const id of wanted) {
          if (typeof id !== "string") continue;
          if (NEVER.has(id)) {
            notes.push(id + " is never suspended by the harness.");
            continue;
          }
          if (broken.has(id)) {
            notes.push(id + " did not come back from an earlier suspension and is left alone.");
            continue;
          }
          const row = feature(id);
          if (!row || row.part || !["active", "dormant"].includes(row.state)) {
            notes.push(id + " is " + (row?.state || "missing") + " and is left alone.");
            continue;
          }
          if (!SAFE.includes(id) && !audited.has(id)) {
            notes.push(id + " has not been audited in this window; run ZentralPerfHarness.audit() first.");
            continue;
          }
          if (!out.includes(id)) out.push(id);
        }
        // A target that needs another target could not come back alone in pass 3.
        return out.filter((id) => {
          const row = feature(id);
          const deps = [...(row.requires || []), ...(row.sources || [])].filter((dep) => out.includes(dep));
          if (deps.length) notes.push(id + " needs " + deps.join(", ") + ", which the series also unloads; it is left alone.");
          return !deps.length;
        });
      };

      // Returns false when the series cannot go on: every row after pass 1 is compared with the level being "off".
      const pass1 = async (cfg) => {
        if (!ensureLevel("2")) {
          notes.push(
            "Pass 1 was skipped: the Hardcore level could not be set to 2 (the console says why), so its row would have measured the level this window is already at.",
          );
          return true;
        }
        if (!(await step(cfg.settleMs))) return true;
        await addRow("1 · whole mod, live (level 2)", { pass: 1, seconds: cfg.seconds });
        // A level that stays at 2 would leave every row after this one measured with the whole mod live, under a
        // label that says "off": the series stops here instead.
        if (!ensureLevel("off")) {
          notes.push(
            "the series stopped after pass 1: the Hardcore level could not be put back to \"off\" (the console says why), so every later row would have been measured with the whole mod still live",
          );
          return false;
        }
        await step(cfg.settleMs);
        return true;
      };

      const pass2 = async (targets, cfg) => {
        if (!targets.length) notes.push("Pass 2 has no target to unload: no feature is on the safe list, audited, or named in the options.");
        for (const id of targets) {
          if (halted()) break;
          const before = feature(id)?.state;
          if (!suspend(id)) {
            rows.push({ skipped: true, pass: 2, target: id, why: "the runtime refused to suspend it" });
            continue;
          }
          if (!(await step(cfg.settleMs))) break;
          await addRow(`2 · without ${id}`, { pass: 2, target: id, seconds: cfg.seconds });
          resume(id);
          if (!(await step(cfg.settleMs))) break;
          const why = cameBack(id, before);
          if (why) rows.push({ skipped: true, pass: 2, target: id, why });
        }
      };

      const pass3 = async (targets, cfg) => {
        if (!targets.length) {
          notes.push("Pass 3 has no target to unload, so there is no all-out row: every row after it would be the same window again.");
          return;
        }
        const out = [];
        const before = new Map();
        for (const id of targets) {
          before.set(id, feature(id)?.state);
          if (suspend(id)) out.push(id);
          else
            rows.push({
              skipped: true,
              pass: 3,
              target: id,
              why: broken.has(id) ? "left alone: it did not come back earlier" : "the runtime refused to suspend it; it is not in the all-out row",
            });
        }
        if (!(await step(cfg.settleMs))) return;
        await addRow("3 · all listed features out", { pass: 3, target: null, seconds: cfg.seconds });
        // A feature that is out for good once it has been resumed (switched off, or it did not come back): the rows
        // after this one are still all-out rows, so the loop goes on without it.
        const gone = new Set();
        for (const id of out) {
          if (halted()) break;
          resume(id);
          if (!(await step(cfg.settleMs))) break;
          const row = feature(id);
          if (row?.state === "disabled") {
            gone.add(id);
            rows.push({ skipped: true, pass: 3, target: id, why: "its module switch was turned off during the series; it stays out, so the rows after this one are still all-out rows" });
            continue;
          }
          if (!row || row.error || !["active", "dormant"].includes(row.state)) {
            gone.add(id);
            broken.add(id);
            rows.push({ skipped: true, pass: 3, target: id, why: "did not come back (" + (row?.state || "missing") + "); it is out, so the rows after this one are still all-out rows, and it is left alone from here on" });
            continue;
          }
          await addRow(`3 · only ${id} back`, { pass: 3, target: id, seconds: cfg.seconds });
          if (!suspend(id)) {
            // Without it the rows that follow would no longer be "all out" rows.
            rows.push({ skipped: true, pass: 3, target: id, why: "could not be suspended again; the rows after this one are not all-out rows" });
            break;
          }
          if (!(await step(cfg.settleMs))) break;
        }
        for (const id of out) {
          if (halted()) break;
          if (gone.has(id)) continue;
          resume(id);
          if (!(await step(cfg.settleMs))) break;
          const why = cameBack(id, before.get(id));
          if (why) rows.push({ skipped: true, pass: 3, target: id, why });
        }
      };

      // How much a row differs from its reference: main-thread CPU when there is a CPU reading, otherwise paints
      // and mutations per second.
      const scoreOf = (row, reference) => {
        if (row.cpu && reference.cpu) return Math.abs(row.cpu.thread - reference.cpu.thread);
        return (
          Math.abs(number(rate(row.paints, row)) - number(rate(reference.paints, reference))) / 10 +
          Math.abs(number(rate(row.mutations.total, row)) - number(rate(reference.mutations.total, reference))) / 100
        );
      };
      const suspects = (count) => {
        const base = rows.find((row) => row.pass === 0);
        const allOut = rows.find((row) => row.pass === 3 && !row.target);
        const best = new Map();
        for (const row of rows) {
          // A row the owner cut short is not a measurement, so it never makes a feature a suspect.
          if (row.skipped || row.cut || !row.target || (row.pass !== 2 && row.pass !== 3)) continue;
          const reference = row.pass === 2 ? base : allOut;
          if (!reference) continue;
          const score = scoreOf(row, reference);
          if (!best.has(row.target) || best.get(row.target).score < score) best.set(row.target, { id: row.target, score });
        }
        return [...best.values()].sort((a, b) => b.score - a.score).slice(0, count);
      };

      const pass4 = async (cfg) => {
        const list = suspects(cfg.top);
        if (!list.length) {
          notes.push("Pass 4 has no suspect: a feature is a suspect only with a row in pass 2 (compared with pass 0) or in pass 3 (compared with the all-out row), and there is none.");
          return;
        }
        for (const { id } of list) {
          if (halted()) break;
          const action = ACTIONS[id] || DEFAULT_ACTION;
          console.log(`[perf harness] ${id}: ${action}, for ${cfg.seconds} s — starting in ${cfg.countdownMs / 1000} s`);
          if (!(await step(cfg.countdownMs))) break;
          await addRow(`4 · ${id} · ${action}`, { pass: 4, target: id, action, seconds: cfg.seconds });
        }
      };

      /* ---------------------------------------------------------- the report */
      const cpuLine = (row) =>
        row.cpu
          ? `process ${row.cpu.process}% of one core (${r1(row.cpu.process / cores)}% of the machine) · main thread ${row.cpu.thread}% of one core (${r1(row.cpu.thread / cores)}% of the machine)`
          : "n/a";
      const frameLine = (row) => {
        if (row.frames)
          return `n=${row.frames.n} mean=${r1(row.frames.mean)}ms p95=${r1(row.frames.p95)}ms max=${r1(row.frames.max)}ms over50=${row.frames.over50}`;
        // A hidden window gets no animation frames at all: the numbers of such a row are not a resting window's.
        if (row.hidden) return "none (the window was hidden or minimized, so it was not being painted: no frame and no paint figure here)";
        return "none (no animation frame fired during this row: the window was not being painted)";
      };
      const lateLine = (row) =>
        row.late ? `n=${row.late.n} mean=${r1(row.late.mean)}ms max=${r1(row.late.max)}ms over50=${row.late.over50}` : "none";
      const timerLine = (row) => {
        const t = row.timers;
        if (!t) return "n/a (the wrappers could not be installed)";
        const timed = t.timeout.fired + t.interval.fired;
        return `created ${t.timeout.created + t.interval.created + t.raf.created} (timeout ${t.timeout.created}, interval ${t.interval.created}, raf ${t.raf.created}) · fired ${timed + t.raf.fired} · callback time ${r1(t.timeout.ms + t.interval.ms + t.raf.ms)} ms · late mean ${timed ? r1((t.timeout.late + t.interval.late) / timed) : 0} ms, max ${r1(Math.max(t.timeout.maxLate, t.interval.maxLate))} ms`;
      };
      const liveLine = (list) => {
        const held = (list || []).filter((f) => f.timers || f.frames);
        const cleanups = (list || []).reduce((sum, f) => sum + (f.cleanups || 0), 0);
        const part = held.length
          ? held
              .map((f) => `${f.id} ${[f.timers ? f.timers + " timer(s)" : "", f.frames ? f.frames + " frame(s)" : ""].filter(Boolean).join(", ")}`)
              .join(" · ")
          : "no feature holds a timer or an animation frame";
        return `${part} · ${(list || []).length} feature(s) hold ${cleanups} cleanups`;
      };
      const deltaOf = (row, reference) => (row.cpu && reference?.cpu ? row.cpu.thread - reference.cpu.thread : null);
      const signed = (value) => (value === null ? "—" : (value > 0 ? "+" : "") + r1(value));
      const fired = (row) => (row.timers ? row.timers.timeout.fired + row.timers.interval.fired + row.timers.raf.fired : "n/a");

      const buildReport = (cfg, inert) => {
        const lines = [];
        const passes = inert ? "inert window" : cfg.passes.includes(-1) ? "single measurement" : cfg.passes.join(",");
        lines.push(`ZENTRAL PERF HARNESS  ${new Date().toISOString()}  seconds/row=${cfg.seconds}  passes=${passes}${cancelled ? "  (stopped early)" : ""}`);
        lines.push(`zen=${Services?.appinfo?.version || "?"}  zentral=${runtime.version || "none"}  window=${window.innerWidth}x${window.innerHeight}  cores=${cores}  cpu=${cpu ? "kernel32 GetProcessTimes + GetThreadTimes" : "n/a"}`);
        lines.push("wrappers on: setTimeout, setInterval and requestAnimationFrame are counted during every row; the harness's own timers are not");
        lines.push("cpu is the parent process (the browser UI) and its main thread; web content runs in other processes and is not counted");
        lines.push("the harness's own cost (one frame loop, one 100 ms timer, one document observer, the timer wrappers) and the open Browser Console are inside every number");
        if (inert) lines.push("this window started at level 3: Zentral is switched off in it, so there is nothing to unload and one row is all there is");
        for (const note of notes) lines.push("note: " + note);
        if (lastAudit)
          lines.push(`audit: ok=${lastAudit.ok.join(",") || "(none)"}  failed=${lastAudit.failed.map((f) => f.id).join(",") || "(none)"}  skipped=${lastAudit.skipped.length}`);
        if (broken.size) lines.push("did not come back, left alone for this window: " + [...broken].join(", "));
        const base = rows.find((row) => row.pass === 0);
        const allOut = rows.find((row) => row.pass === 3 && !row.target);
        for (const row of rows) {
          if (row.skipped) {
            lines.push("", `== pass ${row.pass} · ${row.target} ==  skipped: ${row.why}`);
            continue;
          }
          lines.push("", `== ${row.label} ==  (${secs(row)} s${row.cut ? ", cut short" : ""}${row.drift ? ", level changed" : ""})`);
          lines.push("  cpu: " + cpuLine(row));
          lines.push(`  paints: ${row.paints} (${perSecond(row.paints, row)})`);
          lines.push("  frames: " + frameLine(row));
          lines.push("  100 ms timer late by: " + lateLine(row));
          lines.push("  timers: " + timerLine(row));
          lines.push(`  mutations: ${row.mutations.total} (${perSecond(row.mutations.total, row)})  attributes ${row.mutations.attributes}  childList ${row.mutations.childList}  characterData ${row.mutations.characterData}`);
          lines.push("    by kind: " + top(row.kinds, 8));
          lines.push("    by target: " + top(row.targets, 8));
          lines.push("  long tasks: " + (row.longTasks ? `${row.longTasks.kind} n=${row.longTasks.count} total=${r1(row.longTasks.total)}ms max=${r1(row.longTasks.max)}ms` : "n/a (no longtask / long-animation-frame entry type)"));
          lines.push("  held at rest: " + liveLine(row.live));
          if (JSON.stringify(row.liveStart) !== JSON.stringify(row.live)) lines.push("  held when the row began: " + liveLine(row.liveStart));
        }
        // A report with no measurement in it has no table: the notes above are the whole report.
        if (rows.some((row) => !row.skipped))
          lines.push("", "SUMMARY  row | main thread % of machine | Δ main thread | paints/s | mutations/s | timers fired | frames over 50 ms | max late ms");
        for (const row of rows) {
          if (row.skipped) continue;
          const reference = row.pass === 2 ? base : row.pass === 3 && row.target ? allOut : null;
          lines.push(
            [
              row.label + (row.cut ? " (cut short)" : "") + (row.drift ? " (level changed)" : ""),
              row.cpu ? r1(row.cpu.thread / cores) : "n/a",
              signed(deltaOf(row, reference)),
              rate(row.paints, row),
              rate(row.mutations.total, row),
              fired(row),
              row.frames ? row.frames.over50 : "n/a",
              row.late ? r1(row.late.max) : "n/a",
            ].join(" | "),
          );
        }
        return lines.join("\n");
      };

      const copy = (text) => {
        try {
          const classes = globalThis.Cc || Components.classes;
          const interfaces = globalThis.Ci || Components.interfaces;
          classes["@mozilla.org/widget/clipboardhelper;1"].getService(interfaces.nsIClipboardHelper).copyString(text);
          return true;
        } catch (error) {
          console.warn("[perf harness] clipboard failed", error);
          return false;
        }
      };

      /* ---------------------------------------------------------- ready, and one window at a time */
      // The runtime re-initializes a resumed feature only once its activation pass is ready. Before that a
      // suspend / resume cycle would leave the feature "registered", so a series or an audit waits for it.
      const notReady = () => {
        try {
          const snap = runtime.snapshot?.();
          return snap && snap.ready !== true ? String(snap.startupStage || "not ready") : null;
        } catch (_) {
          return null;
        }
      };
      // The Hardcore level is one preference for every window: a series in one window changes what another window
      // measures, and pass 1 of one series would suspend the four modules under the other. One window at a time.
      const busyElsewhere = () => {
        let windows = null;
        try {
          windows = Services?.wm?.getEnumerator?.("navigator:browser");
        } catch (_) {}
        if (!windows) return false;
        // A window enumerator is iterable in current builds; the older hasMoreElements / getNext pair is the
        // fallback, with a cap so a broken enumerator cannot keep the console call spinning.
        const others = [];
        try {
          if (typeof windows[Symbol.iterator] === "function") for (const other of windows) others.push(other);
          else for (let i = 0; i < 50 && windows.hasMoreElements?.(); i++) others.push(windows.getNext());
        } catch (_) {
          return false;
        }
        let busy = false;
        for (const other of others) {
          if (!other || other.closed) continue;
          try {
            const harness = other.ZentralPerfHarness;
            if (harness && harness !== window.ZentralPerfHarness && harness.busy?.() === true) busy = true;
          } catch (_) {}
        }
        return busy;
      };

      /* ---------------------------------------------------------- the console API */
      const run = async (options = {}) => {
        if (running) return "A series is already running. Call ZentralPerfHarness.stop() first.";
        if (busyElsewhere()) return REFUSED_ELSEWHERE;
        const inert = runtime.hardcore?.startupLevel === 3;
        // An inert window measures as it is. In a live window a feature suspended before the runtime is ready
        // would not be re-initialized when it is resumed.
        const stage = inert ? null : notReady();
        if (stage)
          return `The mod is not ready in this window (start-up stage: ${stage}). A feature suspended now would not be re-initialized when it is resumed. Wait until it is ready and try again.`;
        const cfg = {
          ...DEFAULTS,
          ...options,
          passes: Array.isArray(options.passes) ? [...new Set(options.passes.filter((pass) => PASSES.includes(pass)))] : PASSES,
          targets: options.targets === undefined ? "safe" : options.targets,
          seconds: num(options.seconds, DEFAULTS.seconds, LIMITS.seconds),
          settleMs: num(options.settleMs, DEFAULTS.settleMs, LIMITS.settleMs),
          countdownMs: num(options.countdownMs, DEFAULTS.countdownMs, LIMITS.countdownMs),
          top: whole(options.top, DEFAULTS.top, LIMITS.top),
        };
        running = true;
        cancelled = false;
        currentPass = null;
        rows = [];
        notes = [];
        driftNoted = false;
        if (!inert && !cfg.passes.length)
          notes.push("none of the passes in the options exists (they are 0, 1, 2, 3 and 4), so the series has nothing to measure.");
        begin();
        try {
          if (inert) {
            // Nothing was loaded in this window and the level is not the harness's to change: one row, no write.
            await addRow("inert window (started at level 3)", { pass: 1, seconds: cfg.seconds });
          } else {
            savedLevel = readLevel();
            // Every row of the series must start from the same level; without it there is nothing to compare.
            if (!ensureLevel("off"))
              throw new Error("the Hardcore level could not be set to \"off\" (the console says why), so the series was not run and nothing was changed");
            if (!(await step(cfg.settleMs))) throw new Error("stopped");
            const targets = resolveTargets(cfg.targets);
            if (feature("hardcore")?.state !== "active")
              notes.push("Hardcore Performance Mode is not active in this window; pass 1 measures the same window as pass 0.");
            for (const pass of cfg.passes) {
              if (halted()) break;
              currentPass = pass;
              if (pass === 0) await addRow("0 · wrappers only", { pass: 0, seconds: cfg.seconds });
              else if (pass === 1) {
                if ((await pass1(cfg)) === false) break;
              }
              else if (pass === 2) await pass2(targets, cfg);
              else if (pass === 3) await pass3(targets, cfg);
              else if (pass === 4) await pass4(cfg);
            }
          }
        } catch (error) {
          if (!halted()) {
            notes.push("the series stopped on an error: " + (error?.message || error));
            console.warn("[perf harness] the series failed", error);
          }
        } finally {
          resumeAll();
          restoreLevel();
          running = false;
          currentPass = null;
        }
        try {
          lastReport = buildReport(cfg, inert);
          lastRun = new Date().toISOString();
          copy(lastReport);
          console.log(lastReport);
        } catch (error) {
          console.warn("[perf harness] the report failed", error);
          lastReport = "The series ended and everything was put back, but the report could not be built: " + (error?.message || error);
        } finally {
          end(lastReport);
        }
        return lastReport;
      };

      const measure = async (options = {}) => {
        if (running) return "A series is running. Call ZentralPerfHarness.stop() first.";
        if (busyElsewhere()) return REFUSED_ELSEWHERE;
        const cfg = { ...DEFAULTS, ...options, passes: [-1], seconds: num(options.seconds, DEFAULTS.seconds, LIMITS.seconds) };
        running = true;
        cancelled = false;
        currentPass = -1;
        // The rows of an earlier series must not end up under this header when the row fails.
        rows = [];
        notes = [];
        driftNoted = false;
        const stage = notReady();
        if (stage) notes.push(`the mod is not ready in this window (start-up stage: ${stage}); the row was taken anyway`);
        begin();
        try {
          const row = await measureRow(options.label || "single measurement", { pass: -1, seconds: cfg.seconds });
          if (row) rows.push(row);
        } catch (error) {
          notes.push("the measurement failed: " + (error?.message || error));
          console.warn("[perf harness] the measurement failed", error);
        } finally {
          running = false;
          currentPass = null;
        }
        try {
          lastReport = buildReport(cfg, false);
          lastRun = new Date().toISOString();
          copy(lastReport);
          console.log(lastReport);
        } catch (error) {
          console.warn("[perf harness] the report failed", error);
          lastReport = "The measurement ended, but the report could not be built: " + (error?.message || error);
        } finally {
          end(lastReport);
        }
        return lastReport;
      };

      // Ends the series at once. The promise settles when every suspended feature and the level are back.
      const stop = () => {
        if (!running) return Promise.resolve("Nothing is running.");
        cancelled = true;
        wake?.();
        return finished.then(() => "Stopped: every suspended feature and the level are put back.");
      };

      const status = () => ({
        running,
        pass: currentPass,
        rows: rows.length,
        suspended: [...suspended.keys()],
        audited: [...audited],
        broken: [...broken],
        inert: runtime.hardcore?.startupLevel === 3,
        // Whatever type the level has in this profile, not just the string the schema expects.
        level: (() => {
          try {
            return readLevel().value;
          } catch (_) {
            return "off";
          }
        })(),
        lastRun,
      });

      const api = {
        run,
        measure,
        audit,
        stop,
        status,
        // Read by the harness of another window: it must not call status() there, which would call back here.
        busy: () => running,
        report: () => lastReport,
        safeList: () => [...SAFE],
        auditedList: () => [...audited],
      };
      window.ZentralPerfHarness = api;
      const unregister = runtime.registerDiagnosticReporter?.("Performance harness", () => ({
        state: running ? "running" : "idle",
        pass: currentPass,
        rows: rows.length,
        suspended: [...suspended.keys()],
        audited: [...audited],
        broken: [...broken],
        lastRun,
        lastAudit: lastAudit ? { ok: lastAudit.ok, failed: lastAudit.failed } : null,
      }));
      lifecycle.own(() => {
        try {
          unregister?.();
        } catch (_) {}
      });

      return () => {
        cancelled = true;
        wake?.();
        resumeAll();
        restoreLevel();
        try {
          if (cpu && typeof cpu.close === "function") cpu.close();
        } catch (_) {}
        cpu = false;
        if (window.ZentralPerfHarness === api) delete window.ZentralPerfHarness;
      };
    },
    verify: () => typeof window.ZentralPerfHarness?.run === "function",
  });
})();
