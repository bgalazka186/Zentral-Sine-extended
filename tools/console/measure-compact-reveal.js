// Zen compact-sidebar reveal probe. Paste into the Browser Console (Ctrl+Shift+J), press Enter, then for the next
// SECONDS seconds hover-reveal the sidebar ~10 times (move the cursor to the sidebar edge, in from outside the window,
// and away again, the way you normally use it). When time is up the report is copied to the clipboard and printed.
// Keeps the last eight numeric summaries in zen.workspace.zentral.diagnostics.reveal_history (reset to forget).
// It observes: attribute changes on a few elements, mouse positions at the window edge, and frame times. Run it
// again with a different LABEL after switching a Zentral part off, so the lag can be given an owner.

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
  const LABEL = "zentral-on"; // describe this run: "zentral-on", "no-widgets", "zentral-off"...
  const SECONDS = 45;
  const w = Services.wm.getMostRecentWindow("navigator:browser");
  if (!w) return "No browser window.";
  try { w.__compactRevealProbe?.stop(); } catch (_) {}
  const doc = w.document, root = doc.documentElement;
  const t0 = w.performance.now();
  const now = () => w.performance.now() - t0;
  const r1 = (n) => Math.round(n * 10) / 10;
  const timeline = [];
  let dropped = 0;
  const push = (kind, detail) => { if (timeline.length < 3000) timeline.push([r1(now()), kind, detail]); else dropped++; };
  const interesting = /zen|compact|sidebar|hover|expand|show|hid|reveal|open|visible|bgalazka|zentral/i;
  const labelOf = (el) => el.id || el.localName;

  // ---- what to watch: the root, the toolbox and a few sidebar-looking elements ----
  const targets = new Set([root]);
  const toolbox = doc.getElementById("navigator-toolbox");
  if (toolbox) targets.add(toolbox);
  for (const el of doc.querySelectorAll("[id*='sidebar' i], [id^='zen-']")) { if (targets.size >= 10) break; targets.add(el); }
  const vocabulary = (el) => (el.getAttributeNames ? el.getAttributeNames().filter((n) => interesting.test(n)).map((n) => n + "=" + String(el.getAttribute(n)).slice(0, 30)) : []);
  const vocabStart = [...targets].map((el) => labelOf(el) + ": " + vocabulary(el).join(" "));

  // ---- attribute transitions (on = present and not "false") ----
  const stat = new Map();     // key -> { sets, removes, shown: [], since }
  const styleWrites = new Map();
  const onTimes = [];
  let lastActivity = -1e9;
  const mo = new w.MutationObserver((records) => {
    for (const rec of records) {
      const name = rec.attributeName, el = rec.target, label = labelOf(el);
      lastActivity = now();
      if (name === "style") { styleWrites.set(label, (styleWrites.get(label) || 0) + 1); continue; }
      if (!interesting.test(name)) continue;
      const value = el.getAttribute(name);
      const on = value !== null && value !== "false";
      const key = label + "@" + name;
      const s = stat.get(key) || { sets: 0, removes: 0, shown: [], since: null };
      if (on && s.since === null) { s.sets++; s.since = now(); onTimes.push(now()); }
      else if (!on && s.since !== null) { s.removes++; s.shown.push(now() - s.since); s.since = null; }
      stat.set(key, s);
      push("attr", key + "=" + (value === null ? "(removed)" : String(value).slice(0, 40)));
    }
  });
  for (const el of targets) mo.observe(el, { attributes: true });

  // ---- mouse: window entry / exit and touching the left/right edge ----
  const edges = [];
  let lastEdge = -1e9;
  const onMove = (e) => {
    const side = e.clientX <= 3 ? "left" : e.clientX >= w.innerWidth - 4 ? "right" : "";
    if (side && now() - lastEdge > 150) { lastEdge = now(); edges.push(now()); push("edge", side + " x=" + e.clientX); }
  };
  const onOver = (e) => { if (!e.relatedTarget) push("window", "cursor entered the window"); };
  const onOut = (e) => { if (!e.relatedTarget) push("window", "cursor left the window"); };
  w.addEventListener("mousemove", onMove, true);
  w.addEventListener("mouseover", onOver, true);
  w.addEventListener("mouseout", onOut, true);

  // ---- frames (requestAnimationFrame deltas; "active" = within 400 ms of an attribute/style change) ----
  const all = [], active = [];
  let last = null, raf = 0, stopped = false;
  const tick = (ts) => {
    if (stopped) return;
    if (last !== null) { const d = ts - last; all.push(d); if (now() - lastActivity < 400) active.push(d); }
    last = ts;
    raf = w.requestAnimationFrame(tick);
  };
  raf = w.requestAnimationFrame(tick);

  const sidebarLayout = () => {
    try {
      const m = (w.ZentralRuntime?.diagnosticsReport?.() || "").match(/== Sidebar layout ==\n([^\n]*)/);
      return m ? JSON.parse(m[1]) : null;
    } catch (_) { return null; }
  };
  const layoutBefore = sidebarLayout();

  const frameLine = (name, arr) => {
    if (!arr.length) return name + ": no frames";
    const sorted = [...arr].sort((a, b) => a - b);
    const pct = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
    const over = (ms) => arr.filter((d) => d > ms).length;
    return name + ": n=" + arr.length + " mean=" + r1(arr.reduce((a, b) => a + b, 0) / arr.length) + "ms p95=" + r1(pct(0.95)) +
      "ms max=" + r1(sorted[sorted.length - 1]) + "ms over16.7=" + over(16.7) + " over33=" + over(33) + " over50=" + over(50);
  };
  const prefLines = () => {
    const out = [];
    try {
      for (const n of Services.prefs.getChildList("")) {
        if (n === "zen.workspace.zentral.diagnostics.reveal_history") continue;
        if (!/^zen\.view\.(compact|sidebar)|^zen\.workspace\.zentral\..*(compact|reveal|sidebar|window_entry|hover)/i.test(n)) continue;
        const t = Services.prefs.getPrefType(n);
        let v = "?";
        try { v = t === 32 ? Services.prefs.getStringPref(n) : t === 64 ? Services.prefs.getIntPref(n) : Services.prefs.getBoolPref(n); } catch (_) {}
        out.push(n + "=" + String(v).slice(0, 40));
      }
    } catch (_) {}
    return out.sort();
  };

  const stop = () => {
    if (stopped) return null;
    stopped = true;
    mo.disconnect();
    w.cancelAnimationFrame(raf);
    w.removeEventListener("mousemove", onMove, true);
    w.removeEventListener("mouseover", onOver, true);
    w.removeEventListener("mouseout", onOut, true);
    const layoutAfter = sidebarLayout();
    const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
    const lines = [];
    lines.push("COMPACT REVEAL PROBE  label=" + LABEL + "  seconds=" + r1(now() / 1000));
    lines.push("zen=" + Services.appinfo.version + "  zentral=" + (w.ZentralRuntime?.version || "none") + "  window=" + w.innerWidth + "x" + w.innerHeight);
    lines.push("", "-- prefs --", ...prefLines());
    lines.push("", "-- watched elements and their relevant attributes at start --", ...vocabStart);
    lines.push("", "-- watched elements and their relevant attributes at end --", ...[...targets].map((el) => labelOf(el) + ": " + vocabulary(el).join(" ")));
    lines.push("", "-- frames --", frameLine("all", all), frameLine("active", active));
    lines.push("", "-- attribute transitions (shown = how long the attribute stayed on) --");
    for (const [key, s] of [...stat].sort((a, b) => b[1].sets - a[1].sets)) {
      lines.push(key + "  sets=" + s.sets + " removes=" + s.removes + (s.shown.length ? " shown min/med/max=" + r1(Math.min(...s.shown)) + "/" + r1(med(s.shown)) + "/" + r1(Math.max(...s.shown)) + "ms under500ms=" + s.shown.filter((d) => d < 500).length : ""));
    }
    if (!stat.size) lines.push("(no relevant attribute changed)");
    lines.push("", "-- style writes per element --", ...([...styleWrites].map(([k, v]) => k + ": " + v)));
    lines.push("", "-- edge touches: time to the first attribute turning on --");
    for (const e of edges) { const hit = onTimes.find((t) => t >= e && t - e <= 1500); lines.push("edge at " + r1(e) + "ms -> " + (hit === undefined ? "nothing within 1.5 s" : r1(hit - e) + " ms")); }
    if (!edges.length) lines.push("(the cursor never touched the left or right edge)");
    lines.push("", "-- Zentral sidebar layout counters (before -> after) --", JSON.stringify(layoutBefore), JSON.stringify(layoutAfter));
    // Store summaries only: no attributes, URLs, pref snapshots or event timelines in profile history.
    const historyKey = "zen.workspace.zentral.diagnostics.reveal_history";
    if (all.length && now() >= SECONDS * 1000) {
      const sorted = [...all].sort((a,b) => a-b);
      const row = [LABEL.slice(0,40), Services.appinfo.version, w.innerWidth+"x"+w.innerHeight,
        edges.length, all.length, r1(sorted[Math.floor(sorted.length*.95)]), all.filter(x=>x>50).length,
        styleWrites.get(labelOf(root)) || 0];
      try {
        let previous;
        try { previous = JSON.parse(Services.prefs.getStringPref(historyKey,"[]")); } catch (_) {}
        const history = (Array.isArray(previous) ? previous.slice(-7).filter(r=>Array.isArray(r) && r.length===row.length) : []).concat([row]);
        Services.prefs.setStringPref(historyKey,JSON.stringify(history));
        lines.push("", "-- completed reveal runs (oldest first) --", "label | Zen | window | edges | frames | p95 ms | over 50 ms | root style writes",
          ...history.map(r=>r.join(" | ")));
      } catch (_) { lines.push("Reveal history unavailable; current measurement retained below."); }
    }
    lines.push("", "-- timeline (ms, kind, detail)" + (dropped ? " [" + dropped + " more dropped]" : "") + " --", ...timeline.map((t) => t.join("  ")));
    const text = lines.join("\n");
    try { Cc["@mozilla.org/widget/clipboardhelper;1"].getService(Ci.nsIClipboardHelper).copyString(typeof __pasteLog?.format === "function" ? __pasteLog.format(text) : text); } catch (e) { console.error("clipboard failed", e); }
    console.log(text);
    console.log("[compact reveal probe] done: report copied to the clipboard (" + text.length + " chars)");
    return text;
  };
  w.__compactRevealProbe = { stop };
  w.setTimeout(stop, SECONDS * 1000);
  return "Measuring for " + SECONDS + " s (label: " + LABEL + "). Hover-reveal the sidebar ~10 times now; the report is copied when time is up.";
})()
