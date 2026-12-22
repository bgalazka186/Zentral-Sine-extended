/* SPONSORBLOCK, LIVE — does it even ask for the segments, and what does the embed page look like? (TODO U02, step 2)
 *
 * Step 1 (sponsorblock-probe.js) showed the content script MATCHES the embed URL, and that uBlock Origin (which also needs
 * a content script for its YouTube filtering) works there. So injection is probably fine, and the question moves into
 * SponsorBlock's own start-up, which for an /embed/ page is documented in its source: it waits for the player's title link
 * (a.ytp-title-link), then asks its server for the segments, then needs a VISIBLE <video> to skip. This probe measures
 * each of those on the real embed instead of guessing which one fails:
 *
 *   lookup     did SponsorBlock ask its server about THIS video (the request carries the first 4 hex digits of
 *              sha256(videoID), which are computed here and compared)? "no lookup" means the script never got as far as
 *              knowing the video; "lookup" means it knows the video and the failure is later (no segments, or no skip).
 *   page       what the embed page looks like to a script: is the title link there (and with text and href), how big and
 *              how visible each <video> is, is the document hidden, are there elements SponsorBlock added.
 *
 * HOW TO RUN IT: open the queue, press play so an embed is playing, paste this in the Browser Console (Ctrl+Shift+J).
 * It listens for 75 s. WITHIN THE FIRST 30 s make the embed load a video again: click another video in the queue (or the
 * same one again). When it is done the report is on your clipboard; send it. Optional: open the same video in a normal
 * tab at the start, to see what a lookup looks like when SponsorBlock works.
 *
 * It changes nothing you can see: no pref, no tab, no player, no URL. It adds a network observer and a message listener
 * for 75 s and removes both; it loads ONE tiny read-only frame script into the embed browser (it answers one message with
 * a snapshot of the page and stays inert until that browser closes).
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
  try { __pasteLog.hold('listening'); } catch (_) {}   // the report is copied when the listening ends, not after the setup lines
  const DURATION_MS = 75000, SNAP_AT_MS = [2000, 60000];
  const safe = (fn, fallback = null) => { try { const v = fn(); return v === undefined ? fallback : v; } catch (_) { return fallback; } };
  const out = (text) => console.log('[sponsorblock live] ' + text);
  const win = safe(() => Services.wm.getMostRecentBrowserWindow());
  if (!win) return 'RESULT: no browser window found -- paste this in the Browser Console (Ctrl+Shift+J), not a page console';
  const t0 = Date.now();
  // Which build is running and which surface each embed was asked for: without these a report cannot say whether it measured
  // the change under test or an older embed that was already playing.
  const build = safe(() => win.ZentralVideoPreview.diagnostics().build, null) || safe(() => win.ZentralVideoPreview.build, null) || 'unknown';
  const flagsOf = (spec) => ['controls', 'disablekb'].map((k) => k + '=' + ((new RegExp('[?&]' + k + '=(\\d)').exec(spec) || [])[1] ?? '-')).join(' ');
  const at = () => ((Date.now() - t0) / 1000).toFixed(1) + 's';
  const browser = safe(() => win.ZentralMediaPlayer.current?.browser, null);
  const lookups = [];          // { t, seq, prefix, from }
  const loads = [];            // { t, seq, id, prefix, kind }
  const pending = [];
  let seq = 0;                 // arrival order: a lookup belongs to the LATEST earlier load of the same video, whoever loaded it
  const hexPrefix = async (id) => {
    const bytes = new TextEncoder().encode(id);
    const digest = await win.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest)).slice(0, 2).map((b) => b.toString(16).padStart(2, '0')).join('');
  };
  let ended = false;
  let ask = () => {};
  const observer = {
    observe(subject) {
      try {
        const channel = subject.QueryInterface(Ci.nsIHttpChannel);
        const uri = channel.URI;
        const host = uri.host || '', path = uri.filePath || '', spec = uri.spec;
        let m;
        if (host === 'www.youtube-nocookie.com' && (m = /^\/embed\/([\w-]{11})$/.exec(path))) {
          const id = m[1], mine = ++seq, when = at(), flags = flagsOf(spec);
          // Where the page loads: in a real tab (add-ons get a tab id) or in a bare <browser> like the queue's player.
          const holder = safe(() => channel.loadInfo.browsingContext.top.embedderElement, null);
          const where = holder ? (safe(() => win.gBrowser.getTabForBrowser(holder)) ? 'in a tab' : 'in a bare browser') : 'host unknown';
          pending.push(hexPrefix(id).then((prefix) => loads.push({ t: when, seq: mine, id, prefix, kind: 'embed', flags, where })));
          if (!ended) for (const ms of [6000, 14000]) setTimeout(() => { if (!ended) ask(); }, ms);   // a snapshot of the page THIS load produced
        } else if (/(^|\.)youtube\.com$/.test(host) && path === '/watch' && (m = /[?&]v=([\w-]{11})/.exec(spec))) {
          const id = m[1], mine = ++seq, when = at();
          pending.push(hexPrefix(id).then((prefix) => loads.push({ t: when, seq: mine, id, prefix, kind: 'watch tab', flags: '' })));
        }
        if (/skipSegments/i.test(path)) {
          const prefix = (/\/skipSegments\/([0-9a-f]{4})/i.exec(path) || [])[1] || (/[?&]videoID=([\w-]{11})/.exec(spec) || [])[1] || '?';
          const origin = safe(() => channel.loadInfo.loadingPrincipal.originNoSuffix, '') || safe(() => channel.loadInfo.triggeringPrincipal.originNoSuffix, '');
          lookups.push({ t: at(), seq: ++seq, host, prefix, from: /^moz-extension:/.test(origin) ? 'an extension (its background)' : (origin || 'unknown') });
        }
      } catch (_) {}
    },
  };
  try { Services.obs.addObserver(observer, 'http-on-modify-request'); } catch (e) { out('could not observe requests: ' + e); }

  // One snapshot of the embed page, taken by a frame script that only answers a message. Read-only.
  const snaps = [];
  const frameCode = '(' + function () {
    /* global addMessageListener, sendAsyncMessage, content */
    addMessageListener('zsb:snap', function () {
      try {
        const d = content.document, q = (s) => Array.from(d.querySelectorAll(s));
        const box = (el) => { const r = el.getBoundingClientRect(); return Math.round(r.width) + 'x' + Math.round(r.height); };
        const css = (el) => { const c = content.getComputedStyle(el); return c.display + '/' + c.visibility + '/' + c.opacity; };
        sendAsyncMessage('zsb:snap', {
          url: String(d.URL).replace(/[?#].*$/, ''), query: ['controls', 'disablekb'].map(function (k) { var m = new RegExp('[?&]' + k + '=(\\d)').exec(String(d.URL)); return k + '=' + (m ? m[1] : '-'); }).join(' '),
          player: (function () { var p = d.querySelector('.html5-video-player'); return p ? String(p.className).slice(0, 160) : null; })(), titleBox: q('.ytp-title').length, chromeBottom: q('.ytp-chrome-bottom').length,
          size: content.innerWidth + 'x' + content.innerHeight, framed: content.top !== content,
          referrer: (function () { try { return new content.URL(d.referrer).host; } catch (e) { return d.referrer ? '?' : ''; } })(),
          playerChildren: (function () { var p = d.querySelector('.html5-video-player'); return p ? Array.from(p.children).slice(0, 16).map(function (c) { return String(c.className).split(' ')[0] || c.localName; }) : null; })(),
          configHints: (function () { try {
            var html = d.documentElement.innerHTML, seen = {}, out = [], re = /"([A-Za-z_]*(?:[Cc]ontrols|hideInfo|showinfo|[Ee]mbedded|[Ll]imitedUi)[A-Za-z_]*)"\s*:\s*("[^"]{0,24}"|-?\d+|true|false)/g, m;
            while ((m = re.exec(html)) && out.length < 14) { var k = m[1] + '=' + m[2]; if (!seen[k]) { seen[k] = 1; out.push(k); } }
            return out; } catch (e) { return String(e); } })(),
          ready: d.readyState, hidden: d.hidden, visibility: d.visibilityState,
          videos: q('video').map((v) => ({ cls: String(v.className).slice(0, 40), size: box(v), css: css(v), offsetParent: !!v.offsetParent,
            paused: v.paused, t: Math.round(v.currentTime * 10) / 10, dur: Math.round(v.duration || 0) })),
          titleLinks: q('a.ytp-title-link').map((a) => ({ href: (a.getAttribute('href') || '').slice(0, 40), text: (a.textContent || '').trim().slice(0, 30),
            session: a.getAttribute('data-sessionlink'), css: css(a) })),
          titleSelectorMatches: q("a.ytp-title-link[data-sessionlink='feature=player-title']:not(.cbCustomTitle)").length,
          chromeTop: q('.ytp-chrome-top').length,
          sponsorNodes: q('[id*="sponsor" i],[class*="sponsor" i]').slice(0, 6).map((e) => e.localName + '#' + e.id + '.' + String(e.className).slice(0, 30)),
        });
      } catch (e) { sendAsyncMessage('zsb:snap', { error: String(e) }); }
    });
  }.toString() + ')()';
  // `ZentralMediaPlayer.open` creates a NEW <browser> for every video and removes the old one (the first version of this probe
  // kept talking to the first browser and never got a second snapshot). So the probe follows `current`: each browser it has not
  // seen yet gets the listener and the frame script, then the message is sent once the script has had time to load.
  const listener = { receiveMessage: (message) => {
    const where = safe(() => win.gBrowser.getTabForBrowser(message.target)) ? 'tab' : (message.target ? 'bare browser' : '?');
    snaps.push({ t: at(), where, data: message.data });
  } };
  const attached = new Set();
  const current = () => safe(() => win.ZentralMediaPlayer.current?.browser, null);
  // The selected tab too, while it is showing a YouTube embed: that is where the "embed in a real tab" experiment lives.
  const embedTab = () => { const b = safe(() => win.gBrowser.selectedBrowser, null); return b && /^https:\/\/www\.youtube-nocookie\.com\/embed\//.test(safe(() => b.currentURI.spec, '')) ? b : null; };
  const attach = (b) => {
    if (!b || attached.has(b)) return false;
    try {
      b.messageManager.addMessageListener('zsb:snap', listener);
      b.messageManager.loadFrameScript('data:application/javascript;charset=utf-8,' + encodeURIComponent(frameCode), true);
      attached.add(b);
      return true;
    } catch (e) { out('could not inspect the embed page: ' + e); return false; }
  };
  ask = () => {
    for (const b of new Set([current(), embedTab()])) {
      if (!b) continue;
      if (attach(b)) setTimeout(() => { if (!ended) safe(() => b.messageManager.sendAsyncMessage('zsb:snap')); }, 1500);
      else safe(() => b.messageManager.sendAsyncMessage('zsb:snap'));
    }
  };
  const frameOk = attach(browser);
  if (browser) for (const ms of SNAP_AT_MS) setTimeout(() => { if (!ended) ask(); }, ms);
  else out('no queue embed is loaded right now: only the request log will say something (start one and paste again for the page snapshot)');
  out('mod build: ' + build);
  out('listening for ' + DURATION_MS / 1000 + ' s -- make the embed load a video within the first 30 s (click another video in the queue). Embed attached: ' + (browser ? 'yes' : 'no'));

  setTimeout(async () => {
    ended = true;
    try { Services.obs.removeObserver(observer, 'http-on-modify-request'); } catch (_) {}
    for (const b of attached) { try { b.messageManager.removeMessageListener('zsb:snap', listener); } catch (_) {} }
    await Promise.all(pending).catch(() => {});
    for (const s of snaps) out('page @' + s.t + ' (' + s.where + '): ' + JSON.stringify(s.data));
    if (frameOk && !snaps.length) out('the embed page never answered the snapshot request');
    loads.sort((a, b) => a.seq - b.seq);
    // A lookup is the answer to the most recent load of that video before it. Counting any lookup for the prefix let a normal
    // tab's lookup stand in for the embed's (the first real run did exactly that).
    const owner = (l) => loads.filter((x) => x.prefix === l.prefix && x.seq < l.seq).pop() || null;
    for (const l of loads) out('load @' + l.t + ': ' + l.kind + ' ' + l.id + ' (hash prefix ' + l.prefix + ')' + (l.flags ? ' [' + l.flags + ']' : '') + (l.where ? ' ' + l.where : ''));
    for (const l of lookups) out('SponsorBlock lookup @' + l.t + ': ' + l.host + ' prefix ' + l.prefix + ' from ' + l.from + ' -- follows the ' + (owner(l)?.kind || 'unknown') + ' load');
    const embeds = loads.filter((l) => l.kind === 'embed'), tabs = loads.filter((l) => l.kind === 'watch tab');
    // The comparison the tab-id theory needs, in one line per place the embed was loaded: did SponsorBlock ask after it?
    for (const where of [...new Set(loads.filter((l) => l.kind === 'embed').map((l) => l.where))]) {
      const group = loads.filter((l) => l.kind === 'embed' && l.where === where);
      out('by host: embed ' + where + ': ' + group.length + ' load(s), SponsorBlock asked after ' + group.filter((l) => lookups.some((x) => owner(x) === l)).length);
    }
    const asked = (l) => lookups.filter((x) => owner(x) === l).length;
    const first = snaps[snaps.length - 1]?.data || null;   // the newest: it describes the latest load, not the video that was already playing
    let verdict;
    if (!embeds.length) verdict = 'the embed did not load a video during the window -- click another video in the queue within the first 30 s and run again';
    else if (embeds.every((l) => asked(l) === 0)) {
      verdict = 'SponsorBlock NEVER asked its server about the embed video (' + embeds.length + ' load(s))'
        + (tabs.some((l) => asked(l) > 0) ? ', while it DID ask after the normal tab load (so SponsorBlock works in this profile)' : (tabs.length ? ', and not for the normal tab either' : ''))
        + ' -- it never learned which video this is'
        + (embeds.some((l) => /controls=0/.test(l.flags)) ? '; the embed was loaded with controls=0, which removes the title link SponsorBlock waits for (is this the build with the controls=1 default?)' : '')
        + (first && first.titleSelectorMatches === 0 ? '; the newest page snapshot has NO player title link' + (first.query ? ' (' + first.query + ')' : '') : '; the newest page snapshot HAS the title link, so the missing step is elsewhere');
    } else {
      verdict = 'SponsorBlock asked about ' + embeds.filter((l) => asked(l) > 0).length + '/' + embeds.length + ' embed load(s) -- it knows the video; the failure is after the lookup (no segments for this video, or the video is not "visible" to it)';
    }
    out('RESULT: ' + verdict);
    try { __pasteLog.copyNow(); } catch (_) {}
  }, DURATION_MS);
  return 'RESULT: listening for ' + DURATION_MS / 1000 + ' s -- load another video in the queue now; the report is copied when this ends';
})()
