/* Zentral doctor — READ-ONLY. Paste this whole file into the Browser Console (Ctrl+Shift+J) and send back the report.
 *
 * It answers the questions the probes cannot: which features are actually running in THIS window, why any of them is
 * not, whether our nodes sit where they should, and whether anything of ours is left over from an earlier load. It is
 * safe to run at any time: it writes NO preference, NO attribute, NO DOM node and NO file except the clipboard copy of
 * its own report, and it installs no timer, no interval and no observer that outlives the call. Every read is wrapped,
 * so one missing API produces one line instead of an exception.
 *
 * Why it is separate from the probes: `measure-idle.js` and `probe-feature-cost.js` answer "what does this cost", and
 * they change state (they set the level, they suspend features) to do it. This answers "what is the state", and is
 * therefore safe to paste while working in the window.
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
  const lines = [];
  const errors = [];
  const read = (name, fn) => {
    try {
      return fn();
    } catch (error) {
      errors.push(name + ": " + String((error && error.message) || error));
      return null;
    }
  };
  const say = (text) => lines.push(text);

  const runtime = window.ZentralRuntime || window.__zentralStandaloneRuntime || null;
  say("ZENTRAL DOCTOR (read-only — nothing is written)");
  // The version comes from the runtime the doctor already resolved. The older expression read
  // `window.ZentralRuntimeVersion`, which nothing in the tree defines, so every report said `zentral=?` — the one
  // fact worth checking first was missing exactly when it mattered.
  say("zentral=" + (runtime?.version || window.Zentral?.version || "not loaded in this window") +
      "  zen=" + read("appinfo", () => Services.appinfo.version) +
      "  windowtype=" + read("windowtype", () => document.documentElement.getAttribute("windowtype")) +
      // Both Little Zen markers: `zen-little-window` is permanent, `zen-little-window-urlbar-only` is removed when the
      // window expands (OW-152). Reporting only the second one hid the case that mattered.
      "  littlezen=" + read("little", () =>
        document.documentElement.hasAttribute("zen-little-window") ||
        document.documentElement.hasAttribute("zen-little-window-urlbar-only")));

  /* ---- 1. which window is this, and would the gate load here ------------------------------------------------ */
  say("\n== window ==");
  say("  ZentralSkippedWindow: " + (window.ZentralSkippedWindow || "(not skipped)"));
  say("  runtime present: " + Boolean(runtime));
  say("  instance seq: " + read("instance", () => window.__zwInstanceSeq || "none") +
      " (two ids in one window would mean the widgets module loaded twice)");

  /* ---- 2. features: state, and the reason for anything not running ----------------------------------------- */
  say("\n== features ==");
  const snap = read("snapshot", () => runtime?.snapshot?.() || null);
  const features = snap?.features || [];
  if (!features.length) say("  (no snapshot: this window is not running the full pack, or it is inert)");
  for (const row of features) {
    const bits = [String(row.state || "?").padEnd(9), String(row.id || "?").padEnd(20)];
    if (row.reason && row.reason !== row.state) bits.push("— " + String(row.reason).split("\n")[0].slice(0, 150));
    if (row.error) bits.push("[" + String(row.error).split("\n")[0].slice(0, 150) + "]");
    say("  " + bits.join(" "));
  }
  const notRunning = features.filter((row) => !["active", "dormant"].includes(row.state));
  say("  " + notRunning.length + " of " + features.length + " are not active" +
      (notRunning.length ? ": " + notRunning.map((row) => row.id + "=" + row.state).join(", ") : ""));

  /* ---- 3. the mode and the holds ---------------------------------------------------------------------------- */
  say("\n== performance mode ==");
  const perf = read("perf", () => runtime?.performance?.snapshot?.() || null);
  say("  " + JSON.stringify(perf || "unavailable"));

  /* ---- 4. our nodes: present, unique, and where ------------------------------------------------------------- */
  say("\n== our nodes ==");
  const ids = ["zentral-sidebar-widgets", "zentral-boost-widget", "zentral-video-preview", "zentral-settings-modal"];
  for (const id of ids) {
    const found = read(id, () => document.querySelectorAll("#" + id));
    if (!found) continue;
    const node = found[0];
    say(
      "  #" + id + ": count=" + found.length +
        (node ? " parent=#" + (node.parentNode?.id || node.parentNode?.localName || "?") +
          " hidden=" + Boolean(node.hidden) + " owner=" + (node.__zwOwner || "-") : ""),
    );
  }
  const tray = read("tray", () => document.getElementById("zentral-sidebar-widgets"));
  if (tray) {
    const sibs = read("sibs", () => {
      const out = [];
      for (let node = tray.nextSibling; node; node = node.nextSibling)
        if (node.nodeType === 1) out.push("#" + (node.id || node.localName));
      return out.slice(0, 6);
    });
    say("  after the tray: " + (sibs ? sibs.join(" ") : "?"));
  }
  say("  stylesheets: " + read("sheets", () =>
    [...document.querySelectorAll("style[id^='zentral'], link[id^='zentral']")].map((n) => n.id).join(" ") || "(none)"));

  /* ---- 5. leftovers from an earlier load ---------------------------------------------------------------- */
  say("\n== leftovers ==");
  say("  style tags with our prefix: " + read("styles", () =>
    [...document.querySelectorAll("style")].filter((n) => /zentral|bgalazka/i.test(n.id)).length));
  say("  tray nodes: " + read("trays", () => document.querySelectorAll("#zentral-sidebar-widgets").length) +
      " (more than one is a bug)");

  /* ---- 6. the panel parts, when panels is not active ------------------------------------------------------ */
  if (notRunning.some((row) => /^(panels|panel-)/.test(row.id))) {
    say("\n== panels: why ==");
    say("  the runtime prints the reason on each row above; paste this report and that is enough to name it");
  }

  if (errors.length) {
    say("\n== errors while reading ==");
    for (const line of errors) say("  " + line);
  }
  const text = lines.join("\n");
  console.log(text);
  // The prelude's job here, called directly: the doctor may start no timer of its own (OW-141), and it must copy even
  // when the tool itself throws before reaching this line.
  __pasteLog.finish();
  return "Doctor done: nothing was written. The report is in the clipboard (" + text.length + " chars).";
})();
