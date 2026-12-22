/* What is drawn over the playing picture right now?
 *
 * Paste into the BROWSER console (Ctrl+Shift+J) while a video plays in the sidebar card.
 * It answers the owner's report — "stop and the back/forward buttons are still visible" —
 * with numbers instead of a screenshot: every ±10 s strip of the sidebar card and every
 * queue edge strip, whether it is hidden, its real box, the computed display/opacity of the
 * button and of its ::before glyph, and whether a pointer landing on the picture's left or
 * right edge would actually hit it. Copy the report with copy(RESULT).
 *
 * Read-only. Nothing is clicked, nothing is paused, no preference is changed.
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
  try {
  const side = document.getElementById('zentral-video-preview');
  const queue = document.getElementById('zentral-video-watch-queue');
  const lines = [];
  const say = (ok, text) => lines.push((ok === null ? '  · ' : ok ? '  ok ' : '  !! ') + text);

  if (!side) {
    console.log('RESULT: the sidebar video card is not mounted');
    return;
  }
  const yielded = side.hasAttribute('data-yielded-to-queue');
  const foreign = side.hasAttribute('data-foreign-player');
  const queueVisible = !!queue && !queue.hidden && queue.getBoundingClientRect().height > 8;
  console.log('sidebar card: yielded-to-queue = ' + yielded + ', foreign-player = ' + foreign +
    ', queue card on screen = ' + queueVisible);

  const describe = (button) => {
    const box = button.getBoundingClientRect();
    const own = getComputedStyle(button);
    const glyph = getComputedStyle(button, '::before');
    return {
      hidden: button.hidden,
      display: own.display,
      opacity: own.opacity,
      pointerEvents: own.pointerEvents,
      glyph: glyph.content,
      // The button's own text: « / » used to live here and painted over the picture.
      text: (button.textContent || '').trim(),
      opacityOk: own.opacity,
      box: [Math.round(box.left), Math.round(box.top), Math.round(box.width), Math.round(box.height)],
    };
  };
  // Is something painted over this strip? A strip that cannot be hit is the owner's
  // "not clickable": the play/pause layer used to sit above it.
  const covered = (button) => {
    const box = button.getBoundingClientRect();
    if (!box.width || !box.height) return 'no box';
    const hit = document.elementFromPoint(box.left + box.width - 6, box.top + box.height / 2);
    if (!hit) return 'nothing at that point';
    if (hit === button || button.contains?.(hit)) return '';
    return 'covered by ' + (hit.className || hit.localName || hit.id);
  };

  const sideStrips = [...side.querySelectorAll('.zentral-video-preview-picture > .zentral-video-preview-skip')];
  const edges = [...(queue?.querySelectorAll('.zvp-queue-edge') || [])];
  const live = (list) => list.filter((b) => {
    const d = describe(b);
    return !d.hidden && d.display !== 'none' && d.box[2] > 4 && d.box[3] > 4;
  });

  const line = (b) => '  ' + b.className + ' ' + JSON.stringify(describe(b));
  console.log('sidebar strips:');
  if (!sideStrips.length) console.log('  none in the picture');
  for (const b of sideStrips) console.log(line(b));
  console.log('queue edge strips:');
  if (!edges.length) console.log('  none');
  for (const b of edges) console.log(line(b));
  // A painted text arrow is a bug on its own: it is not hover-gated.
  for (const b of [...sideStrips, ...edges]) {
    const text = (b.textContent || '').trim();
    if (text) say(false, b.className + ' paints its own text ' + JSON.stringify(text) + ' (not hover-gated)');
  }

  // Who would a click on the picture's own left/right edge hit?
  const picture = side.querySelector('.zentral-video-preview-picture');
  const probe = (button, name) => {
    if (!button) { say(null, name + ' is not in this picture'); return; }
    const box = button.getBoundingClientRect();
    if (!box.width || !box.height) { say(true, name + ' has no box to hit'); return; }
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    const isStrip = !!hit && (hit.classList.contains('zentral-video-preview-skip') || hit.classList.contains('zvp-queue-edge'));
    say(!isStrip, name + ' centre hits ' + (hit ? (hit.id || hit.className || hit.localName) : 'nothing'));
  };

  // Ownership, not presence: the queue card may be on screen while the card still owns the
  // picture (an unloaded queue, a poster, a yielded-then-released slot).
  if (yielded) {
    const visible = live(sideStrips);
    say(visible.length === 0, visible.length + ' sidebar strip(s) are still drawn while the queue owns the picture');
    for (const b of visible) {
      const cls = b.className.replace('zentral-video-preview-skip ', '');
      say(false, cls + ' is drawn' + (covered(b) ? ' and ' + covered(b) : ' and hittable'));
    }
    if (picture) {
      for (const b of sideStrips.filter((x) => !x.hidden)) probe(b, b.className);
    }
  } else {
    say(null, 'the card owns the slot, so its strips belong on its own picture');
    const visible = live(sideStrips);
    say(visible.length <= 2, visible.length + ' sidebar strip(s) drawn (at most 2 expected)');
    say(edges.length === 0, edges.length + ' queue strip(s) while the queue is not on screen');
  }

  // Is the thing the owner calls "stop" still over the picture too?
  const hit = document.querySelector('.zentral-video-enlarge-hit');
  if (hit) {
    const box = hit.getBoundingClientRect();
    say(!(yielded && box.width > 4), 'the play/pause hit layer covers ' + Math.round(box.width) + '×' + Math.round(box.height));
  }

  const problems = lines.filter((l) => l.startsWith('  !!')).length;
  console.log(lines.join('\n'));
  console.log('RESULT: ' + (lines.length - problems) + ' ok, ' + problems + ' problems');
  } catch (error) {
    console.log('RESULT: probe failed — ' + (error && error.message));
  }
})();
