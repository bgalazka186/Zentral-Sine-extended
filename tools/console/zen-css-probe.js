#!/usr/bin/env node
"use strict";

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
/* One structured probe for the Zen Internet panel CSS question.
 *
 * Run it in the **Browser Console** (`Ctrl+Shift+J`) with a Zentral panel open (Messenger, WhatsApp, Gemini, YouTube)
 * and paste the whole report back. It answers the only two facts `docs/zen-internet-panel-css-forensics.md` cannot
 * measure from source:
 *
 *   1. does THIS Zen expose a message manager to a panel `<browser>`? (`hasMM`) — the bridge needs one and returns
 *      `null` without it, silently. **Answered 2026-12-05: yes** — `hasMM: true`, `messageManager.loadFrameScript` is a
 *      function on all three panel browsers. The "no message manager on 1.25b" premise is false, so the bridge's
 *      `return null` has a different cause and the whole option-1 plan changed with it;
 *   2. which `<style>` is actually in the page — this mod's (`zentral-zen-internet-styles`) or the add-on's own
 *      (`zeninternet-styles`)? "It works for some sites some of the time" is answered by which id is present.
 *
 * Read-only: it queries the document and the panel browsers and changes nothing.
 */
(() => {
  const PANEL_SELECTOR = "#zen-app-panel-slider browser, #bgalazka-super-panel browser";
  const say = (line) => console.log("[zentral zen-css probe] " + line);
  const read = (label, fn) => {
    try {
      return fn();
    } catch (error) {
      return "threw: " + String(error?.message || error).slice(0, 120);
    }
  };

  const pref = read("pref", () =>
    Services.prefs.getBoolPref("zen.workspace.bgalazka.zen_internet_panel_css", false),
  );
  say("add-on id = {91aa3897-2634-4a8a-9092-279db23a7689}");
  say("pref zen_internet_panel_css = " + pref);
  say("appinfo = " + read("appinfo", () => Services.appinfo.version));

  /* Capabilities. The phase-0 question is not "is the bridge broken" (it is, silently) but "can the page be reached
   * from chrome at all on THIS build". `registerWindowActor` and the parent side's `getActor` are what the video module
   * already relies on; asking for a name that does not exist is the one test that needs no actor of ours to be
   * registered first: `null` means the content-side actor machinery answers in the page's process, an exception means it
   * does not, and in that case no actor rewrite can reach panel content — option 2 or 3, not option 1. */
  const capabilities = read("capabilities", () => ({
    registerWindowActor: typeof ChromeUtils.registerWindowActor,
    unregisterWindowActor: typeof ChromeUtils.unregisterWindowActor,
    // The 2026-12-05 run answered this for the WRONG SIDE OF THE PROCESS BOUNDARY and the mistake is worth keeping
    // legible: `browser.browsingContext.currentWindowGlobal` read from the Browser Console is a WindowGlobalPARENT,
    // living in the parent process, and a parent legitimately has no child actor. It threw "WindowGlobalParent.getActor:
    // No such JSWindowActor" for a name that exists nowhere, which says nothing about whether a panel's content process
    // can host an actor. Both globals are reported now so the next run cannot repeat the misreading, and the one that
    // decides the plan is asked in the same answer where the message manager already answered for this build.
    getActorParentProbe: (() => {
      const browser = [...document.querySelectorAll(PANEL_SELECTOR)][0] || gBrowser?.selectedBrowser;
      const global = browser?.browsingContext?.currentWindowGlobal;
      if (!global || typeof global.getActor !== "function") return "no currentWindowGlobal.getActor";
      return "parent global (" + (global.constructor?.name || "?") + "): " + (() => {
        try {
          return "answers " + typeof global.getActor("ZentralZenCssProbeMissingActor");
        } catch (error) {
          return "throws " + String(error?.message || error).slice(0, 80);
        }
      })();
    })(),
    childActorSupported: typeof globalThis.JSWindowActorChild === "function"
      ? "JSWindowActorChild global exists"
      : "JSWindowActorChild not visible from this console (expected: it is content-side)",
  }));
  say("capabilities = " + JSON.stringify(capabilities));

  const extension = read("extension", () => {
    const { ExtensionParent } = ChromeUtils.importESModule(
      "resource://gre/modules/ExtensionParent.sys.mjs",
    );
    const found = ExtensionParent.GlobalManager.getExtension(
      "{91aa3897-2634-4a8a-9092-279db23a7689}",
    );
    if (!found) return "not installed in this profile";
    return {
      version: found.version,
      active: !!found.policy?.active,
      hasStorage: read("permission", () => found.hasPermission("storage")),
    };
  });
  say("zen internet add-on = " + JSON.stringify(extension));

  const browsers = [...document.querySelectorAll(PANEL_SELECTOR)];
  say("panel browsers = " + browsers.length);
  for (const [index, browser] of browsers.entries()) {
    const hasMM = read("mm", () => !!browser.messageManager);
    say(
      `  [${index}] ` +
        JSON.stringify({
          url: read("url", () => String(browser.currentURI?.spec || "").slice(0, 80)),
          connected: !!browser.isConnected,
          hasMM,
          loadFrameScript: read("lfs", () => typeof browser.messageManager?.loadFrameScript),
          remote: read("remote", () => !!browser.isRemoteBrowser),
          innerWindowId: read("iw", () => browser.browsingContext?.currentWindowGlobal?.innerWindowId || 0),
          display: read("display", () => browser.style.display || "(empty)"),
        }),
    );
  }

  // Phase 0. This half cannot see inside the page, so the in-page half records the baseline; the probe prints the same
  // snippet for each panel. `localStorage` here is the browser chrome's own (the panel pages are separate documents),
  // so the value is kept under a key the report names and is overwritten by each run on purpose.
  const baselineKey = "zentral.zenCss.phase0";
  const previous = read("baseline", () => {
    try {
      return JSON.parse(localStorage.getItem(baselineKey) || "null");
    } catch (_) {
      return null;
    }
  });
  say("phase-0 baseline from an earlier run = " + (previous ? JSON.stringify(previous) : "(none yet)"));
  say("after pasting the in-page snippet below, paste it back here to store this run:");
  say(
    '  localStorage.setItem("zentral.zenCss.phase0", JSON.stringify({ at: new Date().toISOString(), panels: [ /* snippets */ ] }))',
  );

  // The content side needs the page's own console; this half reports what chrome can see.
  say(
    "now run this INSIDE the panel page (right-click the page -> Inspect -> Console):\n" +
      '  ({ ours: !!document.getElementById("zentral-zen-internet-styles"),' +
      ' oursLength: (document.getElementById("zentral-zen-internet-styles")?.textContent || "").length,' +
      ' addon: !!document.getElementById("zeninternet-styles"),' +
      ' addonLength: (document.getElementById("zeninternet-styles")?.textContent || "").length,' +
      " headChildren: document.head?.children.length || 0 })",
  );
})();
