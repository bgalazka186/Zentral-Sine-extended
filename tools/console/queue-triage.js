/* WHAT IS ACTUALLY WRONG WITH THE QUEUE PLAYER — one paste, browser console (Ctrl+Shift+J).
 *
 * Answers five owner reports with numbers:
 *   A. the progress bar   — does State answer, does its clock move, does a seek land?
 *   B. the ±10 strips     — is the press even reaching the card, and does it change the clock?
 *   C. "click the embed"  — what does the actor see when nothing has been pressed yet?
 *   D. audio-only/clone   — does the preview card know the queue holds the lease?
 *   E. the toolbar        — how many rows, and what is clipped at this width?
 *
 * HOW TO RUN IT (read this first):
 *   With an EMBEDDED video: queue it, let it play, wait 5 s, then paste.
 *   With a CLONED (native) video: open the same video from a tab, let the preview draw it,
 *   then paste. Paste the same snippet twice — once per mode — and send both reports.
 *   Nothing is paused, no preference is written, no tab is opened, no URL or title printed.
 *   One press is made: the queue's +10 s strip, so B is measured, not assumed.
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
  try {
    const preview = window.ZentralVideoPreview;
    const queue = document.getElementById('zentral-video-watch-queue');
    const card = document.getElementById('zentral-video-preview');
    const out = [];
    const say = (ok, text) => out.push((ok === null ? '  · ' : ok ? '  ok ' : '  !! ') + text);
    const ms = (n) => Math.round(n) + ' ms';
    // Declared before any section uses it: a `const` helper read further up its own scope is a
    // ReferenceError, not a hoisted function.
    const diagnosticActorName = () => {
      try { return window.ZentralVideoPreview?.diagnostics?.().actorName || ''; } catch (_) { return ''; }
    };

    if (!preview) { console.log('RESULT: the Video card is not loaded in this window'); return; }
    // `queue` and the embed are read from the DOM, so section S works even when the published
    // API is missing -- which is exactly the situation a broken build is in.

    // ---- A. the clock ---------------------------------------------------------------
    const state = (() => { try { return preview.watchQueue?.state?.() || null; } catch (e) { return 'threw: ' + e.message; } })();
    const lease = window.ZentralMediaPlayer?.current || null;
    console.log('lease owner: ' + (lease ? lease.owner : 'none') +
      ' · queue card: ' + (queue && !queue.hidden ? 'visible' : 'absent/hidden') +
      ' · preview card: ' + (card ? (card.hasAttribute('data-yielded-to-queue') ? 'yielded to queue' : 'has the slot') : 'absent'));
    if (typeof state === 'string') say(false, 'watchQueue.state() ' + state);
    else if (!state) say(false, 'watchQueue.state() answered nothing');
    else {
      say(!!state.playing, 'state(): playing=' + state.playing + ' paused=' + state.paused +
        ' time=' + Number(state.time).toFixed(1) + ' duration=' + Number(state.duration).toFixed(1) +
        ' audioOnly=' + state.audioOnly + ' diverged=' + state.diverged);
      say(Number(state.duration) > 0, Number(state.duration) > 0
        ? 'the bar has a duration to draw'
        : 'duration is 0: the actor is not reading the embed\'s video at all');
    }
    // The embed's zoom: YouTube's own chrome is drawn at this scale, so a value still at 1
    // means the provider's buttons are full-size inside a 320 px stage (too big to click).
    if (queue) {
      const embed = queue.querySelector('browser');
      let zoom = null;
      try { zoom = embed?.browsingContext?.fullZoom ?? null; } catch (_) {}
      say(zoom !== null && zoom < 0.95,
        'Z: embed zoom ' + (zoom === null ? 'unreadable' : Math.round(zoom * 100) + '%') +
        ' (YouTube\'s own buttons are drawn at this size)');
    }

    // ---- C. what the actor sees for the embed --------------------------------------
    const ping = async () => {
      const browser = lease?.browser || queue?.querySelector('browser');
      const global = browser?.browsingContext?.currentWindowGlobal;
      if (!global) return { where: 'no remote document (no <browser> or closed)', reply: null };
      const actor = global.getActor && (() => {
        // `diagnostics()` publishes the helper id only while the live bridge is on, so the
        // actor name is read from the card when it is there and from the actor list otherwise.
        let id = '';
        try { id = preview.diagnostics?.()?.helperId || ''; } catch (_) {}
        const names = id ? ['ZentralVideoBridgeV12Resolved_' + id] : [];
        const anyActor = (names.find((name) => { try { return !!global.getActor(name); } catch (_) { return false; } })) || '';
        try { return anyActor ? global.getActor(anyActor) : null; } catch (_) { return null; }
      })();
      if (!actor) return { where: 'the <browser> has no Zentral actor for that id', reply: null };
      try { return { where: 'actor answered', reply: await actor.sendQuery('State') }; }
      catch (e) { return { where: 'actor threw: ' + e.message, reply: null }; }
    };

    // ---- B + A: does the clock move on its own, and does a press move it? ---------
    const sample = async (label) => {
      const reply = await ping();
      if (!reply.reply) { say(false, label + ': ' + reply.where); return null; }
      const r = reply.reply;
      say(true, label + ': id=' + r.id + ' t=' + Number(r.currentTime).toFixed(1) +
        ' dur=' + Number(r.duration).toFixed(1) + ' paused=' + r.paused + ' muted=' + r.muted +
        ' ended=' + r.ended + ' readyState=' + r.readyState);
      return r;
    };
    const pressForward = () => {
      const strip = queue?.querySelector('.zvp-queue-edge-forward');
      if (!strip) return 'no .zvp-queue-edge-forward in the queue card';
      if (strip.hidden) return 'the +10 s strip is hidden (the card thinks the picture is not its own)';
      const box = strip.getBoundingClientRect();
      const covered = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      strip.click();
      return 'pressed; what sits at its centre: ' + (covered ? (covered.className || covered.localName) : 'nothing') +
        (covered !== strip && !strip.contains(covered) ? '  <-- the press may be going elsewhere' : '');
    };

    (async () => {
      const wait = (n) => new Promise((done) => setTimeout(done, n));
      const before = await sample('now');
      await wait(2200);
      const later = await sample('after 2.2 s');
      if (before && later) {
        const moved = Number(later.currentTime) - Number(before.currentTime);
        say(moved > 1, 'the clock moved ' + moved.toFixed(1) + ' s on its own in 2.2 s' +
          (moved > 1 ? '' : ' — the bar cannot move if the clock does not'));
      }

      const press = pressForward();
      say(/^pressed/.test(press), 'B: ' + press);
      await wait(1400);
      const after = await sample('after +10 s');
      if (after && before) {
        const delta = Number(after.currentTime) - Number(later ? later.currentTime : before.currentTime);
        say(delta > 6, 'A/B: the press moved the clock by ' + delta.toFixed(1) + ' s' +
          (delta > 6 ? '' : ' — the press never reached the video (that is B, and the bar follows)'));
      }

      // ---- S. the exact reply the notice comes from -------------------------------
      // "Odtwarzacz nie odpowiada" (the player is not answering) is printed for one reason
      // only: the queue's `State` came back as `null`, which the actor returns when its
      // document has no <video> element at all. So either no reply arrives, or there is
      // nothing to answer about. This tells the two apart, and it names the count.
      if (queue) {
        const embed = queue.querySelector('browser');
        let reply = 'no browser';
        let videos = 'n/a';
        const context = embed?.browsingContext;
        const global = context?.currentWindowGlobal;
        if (global && !global.isClosed) {
          const actor = global.getActor(diagnosticActorName());
          if (!actor) reply = 'no actor on this document (registration never ran for it)';
          else {
            try {
              const state = await actor.sendQuery('State', { experimentalEnabled: true });
              reply = state === null || state === undefined
                ? 'null (the actor sees no <video> in the embed document)'
                : 'object: id=' + state.id + ' duration=' + Math.round(state.duration) +
                  ' time=' + Math.round(state.currentTime) + ' paused=' + state.paused;
            } catch (error) { reply = 'threw: ' + String(error).slice(0, 120); }
          }
        } else if (embed) reply = 'the browser has no live document';
        try { videos = String(embed?.contentDocument?.querySelectorAll('video').length ?? 'cross-process'); }
        catch (_) { videos = 'cross-process'; }
        say(reply.startsWith('object') || /no <video>/.test(reply),
          'S: State answered "' + reply + '"; <video> in that document: ' + videos);
      }

      // ---- D. the two cards ------------------------------------------------------
      if (card) {
        const yielded = card.hasAttribute('data-yielded-to-queue');
        const stage = card.querySelector('.zentral-video-preview-picture');
        const stageBox = stage?.getBoundingClientRect();
        say(yielded || !lease || lease.owner !== 'queue',
          'D: preview card ' + (yielded ? 'yielded to the queue' : 'still has the slot') +
          ', its picture ' + (stageBox ? Math.round(stageBox.width) + '×' + Math.round(stageBox.height) : 'absent') +
          ' — a clone "detecting" the embed needs this card to yield, not to draw');
      }

      // ---- E. the toolbar -------------------------------------------------------
      if (queue) {
        const controls = queue.querySelector('.zvp-queue-controls');
        const box = controls?.getBoundingClientRect();
        // Hidden controls are not a row: they report top 0 and were counted as a second row.
        // They are collected BEFORE the filter, or the list of hidden ones is always empty —
        // it used to be read from the already-filtered set, which is why the report never said
        // which control was hidden.
        const allButtons = [...(controls?.querySelectorAll('button') || [])];
        const hidden = allButtons.filter((b) => b.hidden).map((b) => b.title || b.textContent);
        const buttons = allButtons
          .filter((b) => !b.hidden && (b.getClientRects ? b.getClientRects().length > 0 : true));
        const bottom = Math.max(0, ...buttons.map((b) => b.getBoundingClientRect().bottom));
        const rows = new Set(buttons.map((b) => Math.round(b.getBoundingClientRect().top))).size;
        // Shrinking is the owner's rule: when the width runs out the buttons get smaller, they
        // never move to a second row. So one row is the pass condition, and the tallest button
        // is the number to read (26 px ideal, smaller when the row is full).
        const tallest = Math.round(Math.max(0, ...buttons.map((b) => b.getBoundingClientRect().height)));
        say(rows <= 1, 'E: ' + buttons.length + ' controls in ' + rows + ' row(s), tallest ' +
          tallest + ' px, block ' + Math.round(box ? box.height : 0) + ' px tall, ' +
          Math.round(box ? box.width : 0) + ' px wide' +
          (hidden.length ? ' · hidden: ' + hidden.join(', ') : ''));
        const clipped = buttons.filter((b) => b.getBoundingClientRect().bottom > bottom + 1 ||
          b.getBoundingClientRect().right > (box ? box.right + 1 : Infinity));
        say(clipped.length === 0, 'E: ' + (clipped.length ? clipped.length + ' control(s) outside the block' : 'nothing clipped'));
      }

      const problems = out.filter((line) => line.startsWith('  !!')).length;
      console.log(out.join('\n'));
      console.log('RESULT: ' + (out.length - problems) + ' ok, ' + problems + ' problems');
    })();
  } catch (error) {
    console.log('RESULT: triage failed — ' + (error && error.message));
  }
})();
