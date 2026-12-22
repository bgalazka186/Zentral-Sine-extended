/* WHAT ACTUALLY HIDES THE BIG-PICTURE EMBED -- one paste, read-only (OW-155 / B1).
 *
 * The owner's report, 2026-12-02: the queue's big-picture embed disappears when the sidebar gets
 * hidden, and the video PREVIEW behaves correctly in the same situation. The inspector said the
 * queue card sits in the same place as the sidebar card and is therefore hidden by something
 * above it rather than moving itself.
 *
 * That is a claim about the tree, and the tree can be printed. This walks from the card outward
 * and answers, for the card and for each ancestor:
 *
 *   where      which parent holds it (the sidebar, `#zentral-video-big-host`, the document root…)
 *   shown      `display`, `visibility`, `opacity`, `content-visibility` -- the four properties that
 *              can remove a subtree from the screen without touching the card
 *   clipped    whether an ancestor is `overflow:hidden` and whether the card is outside its box
 *   collapsed  when an ancestor's box has zero width or height (a closed sidebar)
 *   above      every open popover / `position:fixed` layer that paints over the card
 *   preview    the same four answers for the video preview's enlarged box, for comparison
 *
 * HOW TO RUN IT: open the queue, press ⛶ (Big) so the embed is in big-picture mode, then hide the
 * sidebar the way you normally do (compact mode's auto-hide, or the sidebar toggle). With the
 * embed already invisible, paste this in the Browser Console (Ctrl+Shift+J). Paste it a second
 * time AFTER revealing the sidebar; the pair is the diff that names what changes.
 *
 * It changes nothing: no pref, no player, no URL, no geometry, no attribute.
 */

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
  const out = [];
  const say = (ok, text) => out.push((ok ? '  ok ' : '  !! ') + text);
  const note = (text) => out.push('     ' + text);
  const root = document.documentElement;
  const card = document.getElementById('zentral-video-watch-queue');
  if (!card) return 'RESULT: no queue card in the document (is the queue open?)';

  // One document, one view: reading through `el.ownerDocument` returns null for a detached node and for a node the
  // fixture never attached, and a probe must still answer for those instead of printing "no style".
  const view = document.defaultView || window;
  const styleOf = (el) => {
    try { return view.getComputedStyle(el); } catch (_) { return null; }
  };
  const short = (el) => {
    if (!el) return 'null';
    if (el === document) return '#document';
    if (el === root) return 'html';
    if (el === document.body) return 'body';
    const id = el.id ? '#' + el.id : '';
    const cls = (el.classList && el.classList.length) ? '.' + [...el.classList].slice(0, 2).join('.') : '';
    return (el.localName || el.nodeName || '?') + id + cls;
  };
  const rectOf = (el) => {
    const r = el.getBoundingClientRect?.();
    return r ? { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) } : null;
  };
  const box = (r) => r ? r.x + ',' + r.y + ' ' + r.w + '×' + r.h : 'no box';
  // The four properties that can remove a subtree from the screen without the element itself
  // knowing. `content-visibility` is the one that hides children of a collapsed container.
  const hiding = (st) => {
    if (!st) return [];
    const why = [];
    if (st.display === 'none') why.push('display:none');
    if (st.visibility === 'hidden' || st.visibility === 'collapse') why.push('visibility:' + st.visibility);
    if (Number(st.opacity) === 0) why.push('opacity:0');
    if (st.contentVisibility === 'hidden') why.push('content-visibility:hidden');
    return why;
  };

  const cardRect = rectOf(card);
  say(!!cardRect && cardRect.w > 0 && cardRect.h > 0, 'card ' + box(cardRect) +
    ' · parent ' + short(card.parentNode));

  // 1. THE CHAIN, card first. The FIRST ancestor with a hiding property is the answer to "what
  //    hides it" -- everything above that is irrelevant.
  const chain = [];
  for (let el = card; el && el !== document; el = el.parentElement) chain.push(el);
  let firstHider = null, firstClipper = null, firstCollapsed = null;
  for (const el of chain) {
    const st = styleOf(el);
    const why = hiding(st);
    const r = rectOf(el);
    // `display:contents` HAS no box: it contributes its children to the parent's layout, so a 0×0 rect is correct and
    // means nothing. The first version of this probe reported `#zentral-video-big-host` as a "collapsed ancestor" on a
    // perfectly healthy card (owner's paste, 2026-12-06) and would have sent the next reader hunting a bug that is a CSS
    // keyword. Only a box that has layout can be collapsed.
    const contents = !!st && st.display === 'contents';
    const collapsed = !contents && !!r && (r.w === 0 || r.h === 0);
    const clips = !!st && /hidden|clip/.test(st.overflow + ' ' + (st.overflowX || '') + ' ' + (st.overflowY || ''));
    note(short(el) + ' · ' + box(r) +
      ' · ' + (st ? st.display + '/' + st.visibility + '/op' + st.opacity + '/' + (st.contentVisibility || 'visible') : 'no style') +
      (why.length ? '  << ' + why.join(', ') : '') +
      (contents ? '  (display:contents — no box by design)' : '') +
      (collapsed ? '  << collapsed to zero' : '') +
      (clips ? '  (clips)' : ''));
    if (!firstHider && why.length) firstHider = { el, why };
    if (!firstCollapsed && collapsed) firstCollapsed = el;
    if (!firstClipper && clips) firstClipper = el;
  }
  // 2. THE VERDICT. A `display:none`/`content-visibility` ancestor hides the card outright; a
  //    clipping one only hides it if the card sits outside the clip box.
  if (firstHider) say(false, 'HIDDEN BY ' + short(firstHider.el) + ' — ' + firstHider.why.join(', '));
  else say(true, 'no ancestor hides it by display/visibility/opacity/content-visibility');
  if (firstClipper) {
    const cr = rectOf(firstClipper);
    const outside = !!cr && !!cardRect && (cardRect.x + cardRect.w <= cr.x || cardRect.x >= cr.x + cr.w ||
      cardRect.y + cardRect.h <= cr.y || cardRect.y >= cr.y + cr.h);
    say(!outside, 'clipped by ' + short(firstClipper) + ' at ' + box(cr) + (outside ? ' — the card is OUTSIDE that box' : ' — card inside'));
  } else say(true, 'nothing on the chain clips it');
  if (firstCollapsed && !firstHider) say(false, 'COLLAPSED ANCESTOR ' + short(firstCollapsed) + ' has a zero-size box');

  // 3. THE SIDEBAR'S OWN STATE, in Zen's words, so the pair of pastes can be diffed.
  const attrs = ['zen-compact-mode', 'zen-sidebar-hidden', 'zen-sidebar-expanded', 'zen-compact-sidebar-visible'];
  note('html attributes: ' + attrs.map((a) => a + '=' + (root.getAttribute(a) ?? 'absent')).join(' · '));
  const sidebarEl = document.getElementById('sidebar-box') || document.querySelector('#navigator-toolbox, #sidebar-main');
  if (sidebarEl) {
    const st = styleOf(sidebarEl), r = rectOf(sidebarEl);
    note('sidebar ' + short(sidebarEl) + ' · ' + box(r) + ' · ' + (st ? st.display + '/' + st.visibility + '/op' + st.opacity : 'no style'));
  }
  // 4. THE PREVIEW, for the comparison the owner asked for: the surface that behaves correctly.
  const previewBox = document.querySelector('[data-enlarged="true"]:not(#zentral-video-watch-queue)');
  if (previewBox) {
    const st = styleOf(previewBox), r = rectOf(previewBox);
    let parentHider = null;
    for (let el = previewBox.parentElement; el && el !== document; el = el.parentElement) {
      const s = styleOf(el);
      if (s && (s.display === 'none' || s.contentVisibility === 'hidden')) { parentHider = el; break; }
    }
    say(!parentHider, 'preview enlarged box ' + box(r) + ' · parent ' + short(previewBox.parentNode) +
      ' · popover=' + previewBox.matches(':popover-open') +
      (parentHider ? ' — but an ancestor hides it: ' + short(parentHider) : ''));
    note('preview style: ' + (st ? st.display + '/' + st.visibility + '/op' + st.opacity + ' · position:' + st.position : 'no style'));
  } else note('preview enlarged box: not open (open the preview and enlarge it to compare)');

  // 5. WHAT PAINTS ABOVE IT. In the top layer a card can be fully on screen and still invisible
  //    because something with a higher z-index is over it.
  const layers = [];
  for (const el of document.querySelectorAll('[popover], dialog[open], [data-enlarged]')) {
    if (el === card) continue;
    let open = false;
    try { open = el.matches(':popover-open'); } catch (_) { open = true; }
    if (!open) continue;
    const st = styleOf(el), r = rectOf(el);
    if (!st || st.display === 'none' || !r || r.w === 0) continue;
    layers.push(short(el) + ' ' + box(r) + ' z=' + st.zIndex + ' paint=' + (st.position || '?'));
  }
  say(layers.length === 0, layers.length ? 'other layers open: ' + layers.join(' ; ') : 'no other top-layer surface is open');

  const problems = out.filter((line) => line.startsWith('  !!')).length;
  console.log(out.join('\n'));
  return 'RESULT: ' + (out.length - problems) + ' ok, ' + problems + ' problems · parent=' +
    short(card.parentNode) + ' · hider=' + (firstHider ? short(firstHider.el) : 'none') +
    ' · popover=' + card.matches(':popover-open');
})()
