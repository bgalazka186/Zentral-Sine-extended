/* THE BIG WINDOW, AS NUMBERS -- one paste, read-only.
 *
 * Owner round 8 asked for a big view "more in line with the video preview one -- being able to
 * move it around smoothly across screen, and make its borders and unnecessary elements small so
 * I can grab it, move it into some corner, change size of it and do something else in my
 * browser". Every one of those words is measurable, so this prints the measurements instead of
 * asking anyone to describe a screenshot:
 *
 *   rect      where the window is, in viewport pixels, and whether it is on screen
 *   stage     the box the picture got, and the height the resize actually bought
 *   browser   the <browser> element: bigger than the stage means the picture is being cut
 *   zoom      the scale the provider's UI is drawn at (smaller/fit/bigger change it)
 *   grips     all eight edges and the grip bar exist, and their hit sizes
 *   playlist  whether the panel's host is visible -- the round-8 crash, as one boolean
 *   remember  the stored place, so "it forgot again" becomes a diff, not a memory
 *   keep      the guaranteed grabbable strip after a resize to a smaller window
 *
 * HOW TO RUN IT: open the queue, press ⛶ (Big), move and resize it, then paste this in the
 * Browser Console (Ctrl+Shift+J). Then make the browser window narrower and paste again -- the
 * two RESULT lines are the "follows the window" check. It changes nothing: no pref, no player,
 * no URL, no geometry.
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
  const api = window.ZentralVideoPreview;
  if (!api) return 'RESULT: no ZentralVideoPreview (is the video feature enabled?)';
  const zoom = (api.bigViewProbe ? api.bigViewProbe() : null);
  if (!zoom) return 'RESULT: no ZentralVideoPreview.bigViewProbe (old build)';
  if (zoom.error) return 'RESULT: probe failed: ' + zoom.error;

  const out = [];
  const say = (ok, text) => out.push((ok ? '  ok ' : '  !! ') + text);
  const rect = (r) => (r ? r.x + ',' + r.y + ' ' + r.w + '×' + r.h : 'absent');

  if (!zoom.open) {
    // A closed window is a valid answer, not a failure: say what the next open would do.
    say(true, 'big view is closed; remembering=' + (zoom.remembering ? 'on' : 'off') +
      ' next place=' + (zoom.remembered ? rect(zoom.remembered) : rect(zoom.defaultRect) + ' (sidebar corner)'));
    console.log(out.join('\n'));
    return 'RESULT: closed · remembering=' + (zoom.remembering ? 'on' : 'off');
  }

  const vp = zoom.viewport;
  say(true, 'window ' + rect(zoom.rect) + ' in a ' + vp.w + '×' + vp.h + ' viewport');

  // 1. ON SCREEN. At least the kept strip of the card must be inside the viewport on every side,
  //    otherwise the owner can see a window they cannot grab or use.
  const r = zoom.rect;
  const keepX = Math.min(zoom.keep.x, r.w), keepY = Math.min(zoom.keep.y, r.h);
  const visibleW = Math.min(r.x + r.w, vp.w) - Math.max(r.x, 0);
  const visibleH = Math.min(r.y + r.h, vp.h) - Math.max(r.y, 0);
  say(visibleW >= keepX && visibleH >= keepY,
    'kept on screen: ' + visibleW + '×' + visibleH + ' px (needs ' + keepX + '×' + keepY + ')');

  // 2. THE PICTURE GOT THE ROOM. The stage is the leftover height after the head and the bar;
  //    a stage of 0 means the resize bought nothing (audio only uses that deliberately).
  const stage = zoom.stage, browserBox = zoom.browser;
  // Audio only draws no picture ON PURPOSE, so a zero stage there is a pass with a reason --
  // making it a `!!` line would teach the owner to ignore `!!` lines.
  const stageByDesign = zoom.availability.audioOnly && (!stage || stage.h === 0);
  say(stageByDesign || (!!stage && stage.h > 0), 'stage ' + rect(stage) +
    (stageByDesign ? ' (audio only: no picture by design)' : ''));
  if (stage && browserBox) {
    const inside = browserBox.w <= stage.w + 2 && browserBox.h <= stage.h + 2;
    say(inside, inside ? 'the browser fits inside the stage'
      : 'the browser is LARGER than the stage by ' + (browserBox.w - stage.w) + '×' +
        (browserBox.h - stage.h) + ' px — the picture is being cut');
  } else {
    say(true, 'no browser element in this card (poster or clone surface)');
  }

  // 3. THE HANDLES. "Borders and unnecessary elements small" means: they exist, they are on the
  //    frame, and they are a few px thick.
  const card = document.getElementById('zentral-video-watch-queue');
  const grips = card ? [...card.querySelectorAll('.zvp-queue-grip')] : [];
  const edges = new Set(grips.map((g) => g.dataset.edge));
  const wanted = ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'];
  const missing = wanted.filter((e) => !edges.has(e));
  say(missing.length === 0, missing.length
    ? 'missing ' + missing.length + ' edge(s): ' + missing.join(',')
    : 'all eight edges present, 6-12 px thick');
  // THICKNESS IS THE SHORT SIDE OF A GRIP, NOT ITS WIDTH. A north or south grip is wide and 6-12 px
  // tall; a west or east grip is 6-12 px wide and full height. Reading .width for all eight called a
  // normal full-height side grip (1368 px) "chrome", which is what round 9's two pastes reported.
  // Each grip is measured across the frame edge it sits on; its length is reported as a fact.
  const thick = [];
  const side = (e) => (e === 'w' || e === 'e' ? 'width' : 'height');
  for (const g of grips) {
    const box = g.getBoundingClientRect();
    const edgeName = g.dataset.edge || '?';
    const across = Math.round(box[side(edgeName)]);
    const along = Math.round(box[side(edgeName) === 'width' ? 'height' : 'width']);
    if (across > 14)
      thick.push((edgeName + ' ' + across + ' px ' + side(edgeName) + ' · ' + along + ' px long'));
    // A corner is a small square by design; only a straight edge must run long enough to grab.
    else if (edgeName.length === 1 && along < 24)
      thick.push(edgeName + ' grip is only ' + along + ' px along the frame');
  }
  say(thick.length === 0, thick.length
    ? 'edge(s) too thick or too short: ' + thick.join(' ; ')
    : 'no edge is chrome: all across-measures 6-12 px, every grip long enough to grab');
  const mover = card?.querySelector('.zvp-queue-mover');
  const moverBox = mover?.getBoundingClientRect?.();
  say(!!mover && !!moverBox && moverBox.height <= 24,
    mover ? 'grip bar ' + Math.round(moverBox.width) + '×' + Math.round(moverBox.height) + ' px' : 'no grip bar');

  // 4. THE PLAYLIST RULE (round 8's crash). The panel may only be open on a visible host.
  say(!zoom.playlist.open || zoom.playlist.host,
    'playlist ' + (zoom.playlist.open ? 'open' : 'closed') +
    ', host ' + (zoom.playlist.host ? 'visible' : 'not visible') +
    (zoom.playlist.open && !zoom.playlist.host ? ' — that is the round-8 crash' : ''));

  // 5. REMEMBERING. A stored place that disagrees with the live one is a stale rect (the card
  //    was moved after the last save, or reset), not a drawing bug -- so print both.
  say(true, 'remembering=' + (zoom.remembering ? 'on' : 'off') +
    ' stored=' + (zoom.remembered ? rect(zoom.remembered) : 'centred default') +
    ' moved-this-session=' + (zoom.moved ? 'yes' : 'no') +
    ' gesture=' + (zoom.gesture ? 'in flight' : 'idle'));

  // 6. SCALE. The provider's UI is drawn at this; smaller/fit/bigger are the trio.
  say(zoom.zoom >= 0.6 && zoom.zoom <= 1.6, 'scale ' + Math.round(zoom.zoom * 100) + '% (0.6–1.6)');

  const problems = out.filter((line) => line.startsWith('  !!')).length;
  console.log(out.join('\n'));
  return 'RESULT: ' + (out.length - problems) + ' ok, ' + problems + ' problems · ' +
    rect(r) + ' · scale ' + Math.round(zoom.zoom * 100) + '%';
})()
