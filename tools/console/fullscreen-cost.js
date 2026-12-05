// Browser Console: paste once, then follow the instructions it prints. It measures the owner's report:
// "audio only + cloned picture is fine in big picture, then `f`/fullscreen doubles the CPU".
//
// It reads, for each phase: the managed player's lease owner, how many <browser> nodes exist, which of them is
// visible, whether the cloned preview is drawing, and total browser-process-tree CPU (one core = 100%). No tab is
// opened, unloaded or selected; nothing is written anywhere; the report copies itself to the clipboard.
//
// Phases, in this order:  big (before fullscreen) -> fullscreen -> after (back in the window).
// It arms ONE measurement at a time and prints when to press Enter in the panel, because a console paste cannot press
// a button or send F11 for you.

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
  let quiet = null;
  let copied = false;
  let dirty = false;
  const copy = (exact) => {
    // A header, because the owner pastes this into a chat next to other reports: it says which run and how big it is.
    // `exact` is for the tools whose copy is consumed by their own tests (a JSON report, a one-line RESULT): those get
    // the recording when it carries nothing but their own output, and the clipboard text they wrote themselves
    // otherwise — so an improvement for a person never changes what a test reads.
    const recorded = lines.join("\n");
    const text = exact === true ? recorded : "[zentral console report] " + lines.length + " line(s) · " + new Date().toISOString() + "\n\n" + recorded;
    if (!text.trim()) return false;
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
  const arm = () => {
    dirty = true;
    if (opts.quiet === false) return; // a tool that finishes by hand (read-only, no timer of its own)
    // A host without timers (a replay in a sandbox, an older console) must not turn the prelude into the crash it is
    // supposed to report: without a timer there is simply no automatic copy, and `finish()` still works.
    if (typeof setTimeout !== "function") return;
    if (quiet !== null && typeof clearTimeout === "function") clearTimeout(quiet);
    quiet = setTimeout(function () {
      quiet = null;
      if (!dirty || !lines.length) return;
      dirty = false;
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
      addEventListener("error", () => { finish(); });
      addEventListener("unhandledrejection", () => { finish(); });
    }
  } catch (_) {}
  arm();
  return { finish, copy, restore, lines, get copied() { return copied; } };
};
/* zentral-clipboard-prelude:end */
var __pasteLog = __zentralAutoClipboard();
globalThis.fullscreenCost = function (phase) {
  if (!['big', 'fullscreen', 'after'].includes(phase)) throw Error("Expected big, fullscreen, or after");
  const w = Services.wm.getMostRecentBrowserWindow?.() || Services.wm.getMostRecentWindow('navigator:browser');
  const counter = n => n == null || !Number.isFinite(Number(n)) || Number(n) < 0 ? NaN : Number(n);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const read = async () => {
    const p = await ChromeUtils.requestProcInfo();
    const rows = [p, ...(p.children || [])];
    return { at: performance.now(), memory: rows.reduce((a, r) => a + counter(r.memory), 0),
      cpu: new Map(rows.map(r => [r.pid, counter(r.cpuTime)])) };
  };
  // Every surface this card can have, named rather than counted: a number alone cannot say WHICH one is drawing.
  const surfaces = () => {
    const q = sel => [...w.document.querySelectorAll(sel)];
    const visible = node => {
      try {
        if (!node || node.isConnected === false || node.hidden) return false;
        const r = node.getBoundingClientRect();
        return r.width > 1 && r.height > 1;
      } catch (_) { return false; }
    };
    const card = w.document.getElementById('zentral-video-watch-queue');
    const preview = w.document.getElementById('zentral-video-preview');
    const all = q('#zentral-video-watch-queue browser, browser.zn-video-frame, #zentral-video-preview browser');
    return {
      lease: w.ZentralMediaPlayer?.current?.owner || null,
      browsers: all.length,
      visibleBrowsers: all.filter(visible).map(b => b.className || b.localName),
      cardBig: !!card?.hasAttribute('data-enlarged'),
      cardFullscreen: !!card?.hasAttribute('data-enlarged-fullscreen'),
      queueAudioOnly: !!card?.hasAttribute('data-audio-only'),
      previewExpanded: !!preview?.hasAttribute('data-expanded'),
      documentFullScreen: !!w.fullScreen || !!w.document.fullscreenElement,
      // The clone is the preview's own <video>; if it has a frame size while fullscreen is on, it is still decoding.
      cloneSize: (() => {
        const v = preview?.querySelector('video');
        if (!v) return null;
        return { w: v.videoWidth || 0, h: v.videoHeight || 0, paused: v.paused !== false };
      })(),
      // The one self-rescheduling clock read; a second poll loop is what a doubling usually is.
      pollMs: w.ZentralVideoPreview?.queuePollIntervalMs?.() ?? null,
    };
  };
  const settle = 4000;      // let a transition finish before the first sample
  const samples = 9, every = 3000;
  return (async () => {
    await sleep(settle);
    let prev = await read();
    const rows = [], before = surfaces();
    for (let i = 0; i < samples; i++) {
      await sleep(every);
      const now = await read();
      let ns = 0, valid = prev.cpu.size === now.cpu.size;
      for (const [pid, cpu] of now.cpu) {
        if (!prev.cpu.has(pid)) { valid = false; continue; }
        const d = cpu - prev.cpu.get(pid);
        if (!Number.isFinite(d) || d < 0) valid = false; else ns += d;
      }
      rows.push({ MiB: Number.isFinite(now.memory) ? now.memory / 1048576 : null,
        cpu: valid ? ns / (now.at - prev.at) / 10000 : null, ...surfaces() });
      prev = now;
    }
    const median = values => {
      const a = values.filter(Number.isFinite).sort((x, y) => x - y);
      return a.length ? (a[(a.length - 1) >> 1] + a[a.length >> 1]) / 2 : null;
    };
    return {
      phase, before, medianMiB: median(rows.map(r => r.MiB)), medianCPUPercent: median(rows.map(r => r.cpu)),
      // The middle sample, so the report shows the state DURING the phase and not only its edges.
      during: rows[(rows.length - 1) >> 1],
      variations: {
        browsers: [...new Set(rows.map(r => r.browsers))],
        visible: [...new Set(rows.map(r => (r.visibleBrowsers || []).join('+') || 'none'))],
        clone: [...new Set(rows.map(r => r.cloneSize ? (r.cloneSize.w + 'x' + r.cloneSize.h + (r.cloneSize.paused ? ' paused' : ' running')) : 'none'))],
        lease: [...new Set(rows.map(r => String(r.lease)))],
      },
      samples: rows,
      note: 'CPU is the whole browser process tree; one core = 100 %. Compare the three phases, not two runs. ' +
        'If `browsers` is 2 or `visible` changes to two names, this is OW-154 again, not a fullscreen cost.',
    };
  })();
};
console.log('[fullscreen cost] Run:  await fullscreenCost("big")  — with the big card open, audio only on, playing.');
console.log('[fullscreen cost] Then press `f`/fullscreen, wait ~36 s, run:  await fullscreenCost("fullscreen")');
console.log('[fullscreen cost] Then leave fullscreen, wait, run:  await fullscreenCost("after")');
console.log('[fullscreen cost] The last run copies its report to the clipboard automatically.');
