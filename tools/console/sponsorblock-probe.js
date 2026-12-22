/* SPONSORBLOCK vs THE QUEUE EMBED — one paste, read-only (TODO U02).
 *
 * The owner: "sponsor block doesnt work, adblock works". The queue's embed is a bare <browser> that loads
 * https://www.youtube-nocookie.com/embed/<id>, not a tab, and the two kinds of extension reach it differently: an
 * ad blocker works on the NETWORK (it needs no page script), SponsorBlock works through a CONTENT SCRIPT that has to be
 * injected into the page. So "adblock works, SponsorBlock does not" points at injection, and injection is a question
 * with measurable answers, which this prints instead of guessing:
 *
 *   embed       the URL (without its query), the <browser>'s own attributes, and the same facts for an ordinary tab
 *               so a missing attribute is a diff and not a theory
 *   sponsor     every active extension named like SponsorBlock: its content-script patterns, and whether ANY of them
 *               matches (a) the embed URL, (b) a normal youtube.com/watch URL, (c) a youtube.com/embed URL
 *   adblock     the same table for the ad blockers, so "both work" has a baseline
 *   private     whether the window is private and whether each extension is allowed there
 *
 * HOW TO RUN IT: open the queue, press play so the embed is loaded, then paste this in the Browser Console
 * (Ctrl+Shift+J). It changes nothing: no pref, no extension, no tab, no player, no URL, no attribute. Send the whole
 * copy (it lands on your clipboard by itself); the RESULT line at the end is the verdict.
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
  const safe = (fn, fallback = null) => { try { const v = fn(); return v === undefined ? fallback : v; } catch (_) { return fallback; } };
  const out = (text) => console.log('[sponsorblock probe] ' + text);
  const win = safe(() => Services.wm.getMostRecentBrowserWindow()) || (typeof window !== 'undefined' ? window : null);
  if (!win) return 'RESULT: no browser window found -- paste this in the Browser Console (Ctrl+Shift+J), not a page console';
  const bare = (spec) => String(spec || '').replace(/[?#].*$/, '');
  const lease = safe(() => win.ZentralMediaPlayer.current);
  const browser = lease?.browser || null;
  const embedSpec = safe(() => browser.currentURI.spec, '') || safe(() => lease.src, '') || '';
  const tab = safe(() => win.gBrowser.selectedBrowser);
  const attrs = (b) => !b ? null : {
    type: safe(() => b.getAttribute('type')), remote: safe(() => b.isRemoteBrowser),
    remoteType: safe(() => b.remoteType), userContext: safe(() => b.getAttribute('usercontextid')),
    messageManagerGroup: safe(() => b.getAttribute('messagemanagergroup')),
    privateAttr: safe(() => b.hasAttribute('privatebrowsing')),
    hasTabbrowser: safe(() => !!win.gBrowser.getTabForBrowser(b)),
  };
  out('embed url: ' + (bare(embedSpec) || '— (no queue embed is loaded)'));
  out('embed browser: ' + JSON.stringify(attrs(browser)));
  out('normal tab browser: ' + JSON.stringify(attrs(tab)));
  const windowPrivate = safe(() => PrivateBrowsingUtils.isWindowPrivate(win), null);
  out('window private: ' + windowPrivate);
  const uri = (spec) => safe(() => Services.io.newURI(spec));
  const probeUrls = {
    embed: embedSpec ? uri(embedSpec) : null,
    watch: uri('https://www.youtube.com/watch?v=aaaaaaaaaaa'),
    ytEmbed: uri('https://www.youtube.com/embed/aaaaaaaaaaa'),
    nocookieEmbed: uri('https://www.youtube-nocookie.com/embed/aaaaaaaaaaa'),
  };
  const policies = safe(() => Array.from(WebExtensionPolicy.getActiveExtensions()), []);
  const describe = (policy) => {
    const scripts = safe(() => Array.from(policy.contentScripts), []);
    const row = {
      name: safe(() => policy.name), id: safe(() => policy.id), privateAllowed: safe(() => policy.privateBrowsingAllowed),
      scripts: scripts.length,
      patterns: [...new Set(scripts.flatMap((s) => safe(() => Array.from(s.matches.patterns).map((p) => p.pattern), [])))].slice(0, 12),
      allFrames: scripts.some((s) => safe(() => s.allFrames) === true),
      matches: {},
    };
    for (const [key, target] of Object.entries(probeUrls)) {
      row.matches[key] = !target ? null : scripts.filter((s) => safe(() => s.matchesURI(target)) === true).length;
    }
    row.canAccess = {};
    for (const [key, target] of Object.entries(probeUrls)) row.canAccess[key] = !target ? null : safe(() => policy.canAccessURI(target));
    return row;
  };
  const SPONSOR = /sponsor/i, ADBLOCK = /ublock|adblock|adguard|ghostery|privacy badger|adnauseam|ad block/i;
  const rows = policies.map(describe);
  const sponsor = rows.filter((r) => SPONSOR.test(String(r.name)) || SPONSOR.test(String(r.id)));
  const adblock = rows.filter((r) => ADBLOCK.test(String(r.name)) || ADBLOCK.test(String(r.id)));
  out('active extensions: ' + rows.length);
  for (const r of sponsor) out('SPONSORBLOCK ' + JSON.stringify(r));
  for (const r of adblock) out('ADBLOCK ' + JSON.stringify(r));
  out('quarantined domains pref: ' + safe(() => Services.prefs.getBoolPref('extensions.quarantinedDomains.enabled'), 'unset')
    + ' · list: ' + safe(() => Services.prefs.getStringPref('extensions.quarantinedDomains.list'), 'unset'));
  if (!lease || !embedSpec) return 'RESULT: no queue embed is open -- open the queue, press play so the embed loads, and paste again';
  if (!sponsor.length) return 'RESULT: no active extension named like SponsorBlock (' + rows.length + ' active) -- it is not installed or not enabled in this profile';
  const blocked = sponsor.filter((r) => r.privateAllowed === false);
  if (windowPrivate === true && blocked.length === sponsor.length) return 'RESULT: this window is private and SponsorBlock is not allowed in private windows -- allow it in about:addons';
  const hit = sponsor.find((r) => r.matches.embed > 0);
  if (!hit) {
    const watchHit = sponsor.some((r) => r.matches.watch > 0);
    return 'RESULT: SponsorBlock is active but NO content script of it matches the embed URL (' + bare(embedSpec) + ')'
      + (watchHit ? ' while it does match a normal youtube.com/watch page' : '') + ' -- the URL host/path is what keeps it out; patterns: ' + sponsor.flatMap((r) => r.patterns).join(' ');
  }
  const same = attrs(browser) && attrs(tab) && attrs(browser).messageManagerGroup === attrs(tab).messageManagerGroup;
  return 'RESULT: SponsorBlock content script MATCHES the embed URL (' + hit.matches.embed + ' script(s)), so the URL is not what stops it'
    + (same ? '' : '; the embed <browser> differs from a tab in messageManagerGroup (' + attrs(browser).messageManagerGroup + ' vs ' + attrs(tab).messageManagerGroup + ')')
    + ' -- next question: does the script run in the page, or does it run and find nothing to skip';
})()
