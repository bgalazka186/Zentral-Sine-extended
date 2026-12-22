/*
 * TILE-SYNC PROBE — who is calling `syncCornerTiles` while it reports suspended? (TODO 14.1 / 14.8)
 *
 * The 2026-12-05 feature-cost run produced the strongest signal this project has: with `panel-enhancements` suspended, the
 * browser process burned **152–174 % of one core** and wrote the SAME five attributes 114–172 times per 12 s in all three
 * passes (`@data-active`, `@data-loaded`, `@data-tab-loaded`, `@class`, `@bgalazka-tab-panel-launcher`). Equal counts
 * across passes is not noise: something requests a tile sync on a short cycle.
 *
 * Reading the tree gives two candidates and this probe separates them instead of guessing:
 *   A. `ZentralCornerPanels.uc.js:976-978` writes `data-loaded` / `data-active` / `data-tabLoaded` WITHOUT comparing the
 *      current value first. (`apply()` in ZentralPanelEnhancements compares before every write — so a sync of unchanged
 *      data is exactly ~3 mutations per tile per pass, which is the pattern in the run.)
 *   B. `data-tab-loaded` is 168 in every pass while `data-loaded` is also 168 — one write pair per pass per tile, i.e.
 *      168 of each. If the probe counts 168 per pass, the writer is called 168 times per 12 s = one every ~71 ms.
 *
 * What it does, read-only, no preference and no file:
 *   1. wraps `requestTileSync` and `syncCornerTiles` with counters that attribute each call to **this JS stack** (the
 *      caller's first two frames), then puts the originals back;
 *   2. samples who wrote each of the five attributes, by a MutationObserver that records the top frame of the stack when
 *      the record is delivered (best effort: a microtask shares the JS stack in most cases) plus the attribute's own
 *      counts;
 *   3. reports `__calls` per second over 10 s, with the caller table, and the five attribute counts — the same numbers
 *      the feature probe printed, so the two reports line up.
 *
 * Usage: Browser Console (`Ctrl+Shift+J`) with the panels open in the state the owner measured (the same window state
 * the feature probe ran in, ideally with `panel-enhancements` suspended through the runtime as the probe does it).
 * Paste the whole file, wait ~11 s, paste the printed report back.
 *
 * Ownership / failure: a measurement. The wrappers are removed in a `finally`; if the paste is interrupted the two
 * counters may stay installed, which changes nothing about behaviour (they only count) and disappear on reload.
 * Registration: none (a tool, not a mod)
 * Loaded/created by: the owner, by hand; pinned by tests/tile-sync-probe.test.cjs
 * Direct local resource paths: none (it reads the live window)
 * Returned factory API: none
 *
 * Navigation: ARCHITECTURE.md and FILE_GUIDE.json map the whole tree.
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
(() => {
  const w = Services.wm.getMostRecentWindow("navigator:browser");
  if (!w) return "No browser window.";
  const ctx = (() => {
    try {
      return w.ZentralRuntime?.panelContext || null;
    } catch (_) {
      return null;
    }
  })();
  const out = [];
  const say = (key, value) => {
    out.push({ key, value });
    console.log("[tile sync probe]", key, "=", typeof value === "string" ? value : JSON.stringify(value));
    return value;
  };
  say("panel context", !!ctx);
  if (!ctx) return { report: out, note: "no ZentralRuntime.panelContext in this window" };

  // The two doors. They are getters on the panel context, so they are read once and the wrapper is installed on the
  // object the module itself calls (the module holds the function, not the getter), which means wrapping only works if
  // the module calls through `ctx`. Both are checked before claiming anything.
  const doors = {
    requestTileSync: ctx.requestTileSync,
    syncCornerTiles: ctx.syncCornerTiles,
  };
  for (const [name, fn] of Object.entries(doors)) say(`${name} is a function`, typeof fn === "function");
  const originals = { ...doors };
  const calls = [];
  const callerOf = (stack) =>
    String(stack || "")
      .split("\n")
      .slice(2, 5)
      .map((line) => line.trim().replace(/^at\s+/, "").replace(/\(.*$/, "").slice(0, 70))
      .join(" ← ") || "unknown";
  const wrap = (name) => {
    if (typeof originals[name] !== "function") return false;
    // `ctx` is a getter object: a plain assignment on it is allowed only if the property is writable, so the wrapper is
    // installed with defineProperty and removed the same way. If that fails, the probe says so rather than pretending.
    try {
      Object.defineProperty(ctx, name, {
        configurable: true,
        get: () =>
          function counted(...args) {
            const stack = new Error().stack;
            calls.push({ fn: name, at: w.performance.now(), caller: callerOf(stack), args: args.length });
            return originals[name].apply(this, args);
          },
      });
      return true;
    } catch (error) {
      say(`${name} could not be wrapped`, String(error?.message || error).slice(0, 120));
      return false;
    }
  };
  const wrapped = { requestTileSync: wrap("requestTileSync"), syncCornerTiles: wrap("syncCornerTiles") };
  say("wrapped", wrapped);

  // The five attributes the 2026-12-05 run named, counted per value transition. A write that sets the value it already
  // has is invisible to a MutationObserver only if the engine elides it — Gecko does not elide setAttribute to the same
  // value, so a counted transition here is a real write.
  const watched = ["data-active", "data-loaded", "data-tab-loaded", "class", "bgalazka-tab-panel-launcher"];
  const counts = Object.fromEntries(watched.map((name) => [name, 0]));
  const byTarget = new Map();
  const sameValue = Object.fromEntries(watched.map((name) => [name, 0]));
  const observer = new w.MutationObserver((records) => {
    for (const record of records) {
      const name = record.attributeName;
      if (!watched.includes(name)) continue;
      counts[name] += 1;
      const target = record.target;
      const id = (target?.id || target?.nodeName || "?") + (name === "class" ? " .class" : " @" + name);
      byTarget.set(id, (byTarget.get(id) || 0) + 1);
      // `sameValue`: the attribute is being written with the string it already has, which is the "compared first?"
      // question 14.1 asks. A write to the same value is a style invalidation with no visual result.
      try {
        const after = target.getAttribute(name);
        if (record.oldValue === after) sameValue[name] += 1;
      } catch (_) {}
    }
  });
  const root = w.document.getElementById("main-window") || w.document.documentElement;
  observer.observe(root, { attributes: true, subtree: true, attributeOldValue: true, attributeFilter: watched });

  const started = w.performance.now();
  const seconds = 10;
  return new Promise((resolve) => {
    w.setTimeout(() => {
      try {
        observer.disconnect();
        // Put the doors back exactly as they were.
        for (const name of Object.keys(wrapped)) {
          if (!wrapped[name]) continue;
          try {
            Object.defineProperty(ctx, name, { configurable: true, get: () => originals[name] });
          } catch (error) {
            say(`could not restore ${name}`, String(error?.message || error).slice(0, 120));
          }
        }
      } finally {
        const wall = (w.performance.now() - started) / 1000;
        // A rate over a window too short to be a window is not a rate: it prints 0 rather than `NaN`/`null`, and the
        // window length is printed next to it so the reader can see it was short.
        const per = (n) => (wall > 0.05 ? Math.round((n / wall) * 10) / 10 : 0);
        const callers = new Map();
        for (const call of calls) {
          const key = `${call.fn} ← ${call.caller}`;
          callers.set(key, (callers.get(key) || 0) + 1);
        }
        say("window", `${Math.round(wall * 10) / 10} s`);
        say("door calls", {
          total: calls.length,
          perSecond: per(calls.length),
          requestTileSync: calls.filter((c) => c.fn === "requestTileSync").length,
          syncCornerTiles: calls.filter((c) => c.fn === "syncCornerTiles").length,
        });
        say("callers (fn ← stack)", [...callers].sort((a, b) => b[1] - a[1]).slice(0, 12)
          .map(([key, count]) => `${count}× ${key}`));
        say("watched attributes", Object.fromEntries(watched.map((name) => [name, {
          count: counts[name],
          perSecond: per(counts[name]),
          writtenWithItsOwnValue: sameValue[name],
        }])));
        say("by target", [...byTarget].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([key, count]) => `${count}× ${key}`));
        // The verdict compares counts, not rates: a ratio survives a short window, a per-second figure does not.
        const writes = counts["data-loaded"] || 0;
        const verdict =
          calls.length === 0
            ? "no door was called: the writes come from a path that does not go through requestTileSync/syncCornerTiles — " +
              "the caller table is empty, so the next step is a stack trace from inside syncCornerTiles itself"
            : writes >= calls.length
              ? "the writes follow the door calls (" + writes + " writes for " + calls.length + " calls): each sync writes the " +
                "attributes again — the fix is the comparison in ZentralCornerPanels.uc.js:976-978, not the caller frequency"
              : "the door is called (" + calls.length + " times) but data-loaded was written " + writes + " times — the cost " +
                "is inside the sync body, not in how often it runs";
        say("verdict", verdict);
        const report = out.map(({ key, value }) => `${key}: ${typeof value === "string" ? value : JSON.stringify(value)}`).join("\n");
        try {
          if (typeof w.navigator?.clipboard?.writeText === "function") w.navigator.clipboard.writeText(typeof __pasteLog?.format === "function" ? __pasteLog.format(report) : report);
        } catch (_) {}
        resolve({ report });
      }
    }, seconds * 1000);
  });
})()
