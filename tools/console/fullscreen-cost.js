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
const FULLSCREEN_COST_VERSION = "2026-12-06.5";
// The browser window, whichever of the several doorways exists on this Gecko. Returns null instead of throwing, so a
// wrong console gets one sentence rather than a stack.
function windowFor() {
  try {
    if (typeof Services === "undefined") return null;
    const s = Services;
    return (s.wm.getMostRecentBrowserWindow && s.wm.getMostRecentBrowserWindow())
      || (s.wm.getMostRecentWindow && s.wm.getMostRecentWindow("navigator:browser"))
      || null;
  } catch (_) { return null; }
}
globalThis.fullscreenCost = function (phase) {
  phase = String(phase || "").trim().toLowerCase();
  if (!['big', 'fullscreen', 'after'].includes(phase)) {
    // No throw: an unknown argument prints how to call it. A thrown error in a console paste reads as "the tool is
    // broken" and hides the fact that the tool is installed and fine.
    console.log("[fullscreen cost] Installed and running. Call it as fullscreenCost('big') / ('fullscreen') / ('after')");
    return { error: "unknown phase", expected: ["big", "fullscreen", "after"], version: FULLSCREEN_COST_VERSION };
  }
  const w = windowFor();
  if (!w) return { error: "no browser window", version: FULLSCREEN_COST_VERSION };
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
      // The enlarge/fullscreen attributes live on TWO different elements, which is why the first build of this probe
      // reported cardBig:false while the owner had the card open: `data-enlarged` is set on the *preview* box by
      // video/enlarge (ZentralVideoEnlarge.js:220, :410), and the queue card carries its own `data-enlarged` for the
      // big-picture view. Reading only the queue card made one perfectly normal state look like "nothing is big".
      // Both are read now, and the report says WHICH element is enlarged instead of leaving it to be inferred.
      enlargedOn: [
        preview?.hasAttribute('data-enlarged') ? "preview" : null,
        card?.hasAttribute('data-enlarged') ? "queue" : null,
      ].filter(Boolean).join("+") || "none",
      cardBig: !!card?.hasAttribute('data-enlarged'),
      cardFullscreen: !!card?.hasAttribute('data-enlarged-fullscreen') || !!preview?.hasAttribute('data-enlarged-fullscreen'),
      queueAudioOnly: !!card?.hasAttribute('data-audio-only'),
      previewExpanded: !!preview?.hasAttribute('data-expanded') || !!preview?.hasAttribute('data-enlarged'),
      // The hit-target the enlarge card binds its own fullscreen to, and the state it would flip. This is the card's
      // OWN fullscreen (video/enlarge: `window.fullScreen = true` + `data-enlarged-fullscreen`), which is a different
      // thing from YouTube's `f` inside the embed. Reporting it is the difference between "the owner used YouTube's
      // fullscreen" and "the card took the window fullscreen", and those two have different fixes.
      enlargeUi: (() => {
        const card = preview;
        if (!card) return null;
        const hit = card.querySelector('.zentral-video-enlarge-hit');
        const button = card.querySelector('.zentral-video-enlarge-fullscreen');
        const read = (node) => node ? {
          present: true,
          pressed: node.getAttribute('aria-pressed'),
          label: node.getAttribute('title') || node.getAttribute('aria-label') || null,
          display: (() => { try { return w.getComputedStyle?.(node)?.display ?? null; } catch (_) { return null; } })(),
        } : { present: false };
        // `present: false` means the card is not rendered at all (the CSS hides the hit target when not enlarged).
        return { hit: read(hit), fullscreenButton: read(button), windowFullScreen: !!w.fullScreen };
      })(),
      // The box of each element, so "open but 0x0" cannot be confused with "not open".
      previewBox: (() => {
        if (!preview) return null;
        try {
          const r = preview.getBoundingClientRect();
          return { w: Math.round(r.width), h: Math.round(r.height), hidden: !!preview.hidden };
        } catch (_) { return null; }
      })(),
      documentFullScreen: !!w.fullScreen || !!w.document.fullscreenElement,
      // VQ-3b.3/VQ-3b.4: the queue card's OWN fullscreen button and state. The preview's `enlargeUi` below is the
      // enlarged-preview card, a different surface: until this was read, a run of the big QUEUE card could pass the
      // `fullscreen` phase verdict (the document was fullscreen) while nothing was known about the card's button.
      queueFullscreen: (() => {
        if (!card) return { present: false };
        const button = card.querySelector('.zvp-queue-fullscreen');
        const read = (node) => node ? {
          present: true,
          pressed: node.getAttribute('aria-pressed'),
          label: node.getAttribute('title') || node.getAttribute('aria-label') || null,
        } : { present: false };
        return {
          ...read(button),
          attribute: card.hasAttribute('data-enlarged-fullscreen'),
          cardBig: card.hasAttribute('data-enlarged'),
        };
      })(),
      // The clone is the preview's own <video>; if it has a frame size while fullscreen is on, it is still decoding.
      cloneSize: (() => {
        const v = preview?.querySelector('video');
        if (!v) return null;
        return { w: v.videoWidth || 0, h: v.videoHeight || 0, paused: v.paused !== false };
      })(),
      // The one self-rescheduling clock read; a second poll loop is what a doubling usually is.
      pollMs: w.ZentralVideoPreview?.queuePollIntervalMs?.() ?? null,
      // WHICH picture is decoding, and how big. This is the evidence that tells the two candidates apart:
      //   V1 one renderer presenting a bigger surface (document genuinely fullscreen) -> every size here is real
      //   V2 a second, hidden decoder started by the transition -> a node with a frame size but no visible box, or the
      //      preview's own health() reporting a picture the owner cannot see.
      // Read-only: no pref, no DOM write, no actor request that changes state.
      documentVisible: (() => { try { return w.document.visibilityState || null; } catch (_) { return null; } })(),
      preview: (() => {
        const api = w.ZentralVideoPreview;
        if (!api || typeof api !== "object") return null;
        const out = { mode: null, requested: null, fallbackReason: null, picture: null, error: null };
        try { const s = api.surface?.(); if (s) { out.mode = s.renderer ?? null; out.requested = s.requested ?? null; out.picture = !!s.cloneHosts?.length; } } catch (e) { out.error = String(e).slice(0, 80); }
        try { const a = api.audioOnlyProbe?.(); if (a?.preview) { out.mode = a.preview.mode ?? out.mode; out.requested = a.preview.requested ?? out.requested; out.fallbackReason = a.preview.fallbackReason || out.fallbackReason; out.picture = a.preview.picture ?? out.picture; } } catch (e) { out.error = out.error || String(e).slice(0, 80); }
        // The runtime's own counters, so "the attach failed once" and "the attach is retrying every poll" are told
        // apart by the next paste. Read-only; the object it returns is already a copy (`{ ...diagnostics }`).
        try {
          const d = api.diagnostics?.();
          if (d) out.retries = { failures: d.metrics?.failures ?? null, methods: d.methods ?? null,
            actorReady: d.actorRegistered ?? null, build: d.build ?? null };
        } catch (e) { out.error = out.error || String(e).slice(0, 80); }
        return out;
      })(),
      // Every media element either surface owns, by size and paused state. A hidden one that is decoding is V2.
      media: (() => {
        const out = [];
        const seen = new Set();
        const add = (where, node) => {
          if (!node || seen.has(node)) return;
          seen.add(node);
          let box = null;
          try {
            const v = node.querySelector?.("video");
            box = v ? v.getBoundingClientRect() : null;
          } catch (_) {}
          out.push({
            where,
            w: node.videoWidth || 0,
            h: node.videoHeight || 0,
            paused: node.paused !== false,
            readyState: node.readyState ?? null,
            // The layout box tells "presented" from "decoded but not shown".
            box: box ? { w: Math.round(box.width), h: Math.round(box.height) } : null,
          });
        };
        for (const v of q("#zentral-video-watch-queue video, #zentral-video-preview video")) add("chrome", v);
        for (const b of all) {
          // A <browser> is a separate document; the only thing readable from here is its box.
          let box = null;
          try { box = b.getBoundingClientRect(); } catch (_) {}
          out.push({ where: "browser", w: 0, h: 0, paused: null, readyState: null,
            box: box ? { w: Math.round(box.width), h: Math.round(box.height) } : null });
        }
        return out;
      })(),
    };
  };
  const settle = 4000;      // let a transition finish before the first sample
  const samples = 9, every = 3000;
  const run = (async () => {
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
      // A verdict, so a phase that measured the wrong state says so instead of waiting to be noticed. The owner's three
      // runs all reported `cardBig: false` because the probe read the wrong element; the numbers were real, the label was
      // not. This line refuses to let that pass silently again.
      verdict: (() => {
        const enlarged = [...new Set(rows.map(r => r.enlargedOn))].join('/');
        const fs = rows.filter(r => r.documentFullScreen).length;
        if (phase === "big" && enlarged === "none")
          return "REFUSED (measured, not usable): no picture is enlarged in any sample (enlargedOn: none) — this is the " +
            "sidebar/queue baseline, not the big-card state. Re-run with the card open.";
        if ((phase === "big" || phase === "after") &&
            (rows.some(r => r.enlargedOn === "none") || new Set(rows.map(r => r.enlargedOn)).size !== 1))
          return "REFUSED (measured, not usable): enlarged surface changed or was absent during the phase; keep the same big card open throughout.";
        if (phase === "big" && fs > 0)
          return "REFUSED (measured, not usable): the pre-fullscreen big phase included fullscreen samples.";
        if (phase === "fullscreen" && fs !== rows.length)
          return "REFUSED (measured, not usable): the document was fullscreen in only " + fs + "/" + rows.length +
            " samples — the phase did not cover one state. Re-run and leave fullscreen on for the whole phase.";
        if (phase === "after" && fs > 0)
          return "REFUSED (measured, not usable): the document was still fullscreen in " + fs + " sample(s).";
        // VQ-3b.4: a phase is only "the card's fullscreen" if the CARD said so in every sample. The document being
        // fullscreen can come from YouTube's own `f` inside the embed, which is a different picture and a different fix.
        if (phase === "fullscreen") {
          const cardFs = rows.filter(r => r.queueFullscreen?.attribute).length;
          if (cardFs !== rows.length)
            return "REFUSED (measured, not usable): the queue card's own fullscreen (data-enlarged-fullscreen) was on in " +
              cardFs + "/" + rows.length + " samples — if the document was fullscreen instead, this run measured the " +
              "embed's own fullscreen or the preview card, not the big queue card's button.";
        }
        return "ok: one state for the whole phase (enlarged: " + enlarged + ", fullscreen samples: " + fs + "/" + rows.length + ")";
      })(),
      note: 'CPU is the whole browser process tree; one core = 100 %. Compare the three phases, not two runs. ' +
        'If `browsers` is 2 or `visible` changes to two names, this is OW-154 again, not a fullscreen cost. ' +
        'A verdict saying REFUSED means the numbers are real but describe a different state than the phase name claims.',
    };
  })();
  // Printing from inside the tool means `await` is a convenience, not a requirement: a console that does not support
  // top-level await still gets the report, and the clipboard prelude still copies it once the console goes quiet.
  run.then(report => {
    console.log("[fullscreen cost] " + phase + " done\n" + JSON.stringify(report, null, 1));
    // The copy is explicit and happens HERE: the automatic one cannot tell a report from a manual, and a phase takes
    // half a minute, so any timer-based rule copied the instructions instead. A held prelude also never fires by itself.
    __pasteLog.copyNow();
  });
  return run;
};
// Install-time self-check. Everything here is one line on purpose: if the paste is cut short, the missing line is the
// evidence, and the console is the first place it would show.
// The prelude stays HELD for this tool's whole life: it must never copy the instructions by itself (that is exactly
// what happened to the owner — "[zentral console report] 4 line(s)" and no numbers). Each phase copies its own report at
// the moment it finishes, and a thrown error still copies through the prelude's error listener.
__pasteLog.hold("still setting up");
console.log("[fullscreen cost] installed " + FULLSCREEN_COST_VERSION + " · console: " +
  (typeof Services === "undefined" ? "PAGE console (WRONG — use Browser Console, Ctrl+Shift+J)" : "browser") +
  " · window found: " + (windowFor() ? "yes" : "NO"));
console.log("[fullscreen cost] 1) OPEN the big card first (its ⛶ button), audio only, playing:  fullscreenCost('big')");
console.log("[fullscreen cost] 2) press f / the fullscreen button, wait ~36 s:                fullscreenCost('fullscreen')");
console.log("[fullscreen cost] 3) leave fullscreen, wait, then:                              fullscreenCost('after')");
console.log("[fullscreen cost] No await needed: each call prints its report when it finishes, and the last one is copied.");
console.log("[fullscreen cost] The card must be BIG in all three phases: that is the state the owner reported as fine.");
