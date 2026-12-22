/* WHAT THE EMBED ACTUALLY MEASURES — one paste, read-only.
 *
 * The owner, twice now, has described the same thing in different words: "the video is larger
 * and cut off by our window". That is a measurement, not a matter of taste, so this prints the
 * four numbers that decide it:
 *
 *   stage   the box we gave the player (clips anything bigger)
 *   browser the <browser> element: bigger than the stage means the old size is still applied
 *   zoom    the child document's zoom: YouTube's own buttons are drawn at this scale
 *   video   the provider's <video> as drawn, versus the stage, so "cut off" is arithmetic
 *
 * HOW TO RUN IT: have the queue card on screen, embedded video selected, and paste this in the
 * Browser Console (Ctrl+Shift+J). Run it twice if you like: before and after pressing ⚙, so the
 * two surfaces are comparable. It changes nothing — no pref, no player, no URL.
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
  const out = [];
  const say = (ok, text) => out.push((ok ? '  ok ' : '  !! ') + text);
  const queue = document.getElementById('zentral-video-watch-queue');
  if (!queue) {
    console.log('RESULT: no #zentral-video-watch-queue on screen');
    return 'RESULT: no queue card';
  }
  const stage = queue.querySelector('.zvp-queue-stage');
  const browser = queue.querySelector('browser');
  const stageBox = stage?.getBoundingClientRect?.();
  const browserBox = browser?.getBoundingClientRect?.();
  const round = (n) => Math.round(n);
  const size = (b) => (b ? round(b.width) + '×' + round(b.height) : 'absent');

  say(!!stage && !!browser, 'stage ' + size(stageBox) + ', browser element ' + size(browserBox));

  // 1. the browser element must not exceed the stage: that is the enlargement, and the stage's
  //    `overflow: hidden` is what cuts it. A 1-2 px rounding difference is not a problem.
  const inside = !!(stageBox && browserBox) &&
    browserBox.width <= stageBox.width + 2 && browserBox.height <= stageBox.height + 2;
  say(inside, inside
    ? 'the browser fits inside the stage'
    : 'the browser is LARGER than the stage by ' + (browserBox && stageBox
        ? round(browserBox.width - stageBox.width) + '×' + round(browserBox.height - stageBox.height) + ' px'
        : '?') + ' — the stage clips it: that is the picture cut off');

  // 2. an inline size is the signature of the old 1/zoom enlargement; CSS should own this.
  const inline = browser?.style?.width || browser?.style?.height || '';
  say(!inline, inline ? 'the browser carries an inline size: "' + inline + '" (old enlargement)'
    : 'no inline size on the browser: geometry is CSS\'s');

  // 3. the zoom, and whether it is doing its job.
  let zoom = null;
  try { zoom = browser?.browsingContext?.fullZoom ?? null; } catch (_) {}
  say(zoom === null || zoom < 0.95, 'embed zoom ' +
    (zoom === null ? 'unreadable' : Math.round(zoom * 100) + '%') +
    ' (YouTube\'s own buttons are drawn at this size; 100% is why they were too big)');

  // 4. the provider\'s own <video>, as drawn. This is the number the owner actually sees.
  let video = null;
  try { video = browser?.contentDocument?.querySelector('video') || null; } catch (_) {}
  if (video) {
    const videoBox = video.getBoundingClientRect();
    const scale = zoom || 1;
    const drawn = { w: videoBox.width * scale, h: videoBox.height * scale };
    say(drawn.w <= (stageBox?.width || Infinity) + 2,
      'the provider video draws ' + round(drawn.w) + '×' + round(drawn.h) + ' px into a ' +
      round(stageBox?.width || 0) + '×' + round(stageBox?.height || 0) + ' stage' +
      (drawn.w > (stageBox?.width || Infinity) + 2 ? ' — wider than the stage: cut off' : ''));
  } else {
    say(true, 'the provider video is not reachable from here (cross-process); the element size is the check');
  }

  // 5. Primary stays on one row; More may explicitly open one separate row.
  const controls = queue.querySelector('.zvp-queue-controls');
  if (controls) {
    // Hidden controls are not a row. They report top 0 and were counted as one, which is why
    // this said "2 rows" for a single row with one `hidden` button in it.
    const buttons = [...controls.querySelectorAll('button')]
      .filter((b) => !b.hidden && (b.getClientRects ? b.getClientRects().length > 0 : true));
    const tops = list => new Set(list.map((b) => round(b.getBoundingClientRect().top)));
    const primary = buttons.filter(b => !b.closest?.('.zvp-queue-row-extra'));
    const extra = buttons.filter(b => !!b.closest?.('.zvp-queue-row-extra'));
    const primaryTops = tops(primary), extraTops = tops(extra), rows = tops(buttons).size;
    const extraTop = [...extraTops][0], primaryTop = [...primaryTops][0];
    const separated = !extra.length || (primary.length && extraTop > primaryTop);
    const valid = primaryTops.size <= 1 && extraTops.size <= 1 && separated;
    const tallest = round(Math.max(0, ...buttons.map((b) => b.getBoundingClientRect().height)));
    say(valid, buttons.length + ' controls in ' + rows + ' row(s), tallest ' + tallest + ' px' +
      (extra.length ? ' (More row ' + (separated ? 'separate' : 'not separate') + ')' : ''));
  }

  const problems = out.filter((line) => line.startsWith('  !!')).length;
  console.log(out.join('\n'));
  return 'RESULT: ' + (out.length - problems) + ' ok, ' + problems + ' problems';
})()
