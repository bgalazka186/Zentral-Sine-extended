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
/* 12.1b — WHERE does the Zen Internet bridge actually stop?
 *
 * The 2026-12-05 probe answered the question this plan was built on, and the answer was the opposite of the premise:
 * `browser.messageManager` **exists** on Zen 1.25b and `messageManager.loadFrameScript` is a **function** on all three
 * panel browsers. So `ensureZenCssBridge()` does not fail for the reason every document in this tree says it does. It
 * fails somewhere else, and somewhere else is findable without guessing: the function has five steps and each one
 * either leaves a trace or throws.
 *
 *   1. `zenCssEnabled()`                     — is the feature switched on?
 *   2. `frameScriptPathsEnabled()`           — is D1's flag on (default true)?
 *   3. `manager.loadFrameScript(uri, …)`     — does the install throw? (caught, logged as a warn, then `return null`)
 *   4. the `:ready` message from the page    — did the frame script run at all?
 *   5. the `:ack` message                    — did it apply, and did the parent accept the ack?
 *
 * This file runs ONE step in the owner's window: the real `loadFrameScript` on the real panel browser, with the real
 * URI, wrapped so a failure is reported instead of swallowed. It is deliberately **not** a re-implementation: it asks
 * the module for its own record first, and reports the module's own answer rather than a stand-in's.
 *
 * Two rounds, because the three outcomes need different evidence:
 *   A. the quiet run (default) — ask, install, listen, report. Changes nothing about the feature.
 *   B. `DRIVE = true` — after A, call the module's own `updateZenCssBrowser(browser, {reset: true})` once per panel (the
 *      call the toolbar's "repair styles" makes) and report `zenCssDebugState()` 1.5 s later. Use it when A shows a record
 *      but `acknowledged: false`: that is "installed but silent", and one nudge tells whether the module or the page is
 *      the reason.
 *
 * Interaction / execution: paste into the **Browser Console** (`Ctrl+Shift+J`) with a Messenger or WhatsApp panel open
 * and paste the report back. Read-only in the sense that it changes no preference and no file. It does install the mod's
 * own frame script (that is the thing being measured) and it **does not remove it**, by design: a frame script cannot be
 * unloaded from a running content process, and the module reinstalls it on the next panel update anyway. When the module
 * publishes no frame URI the probe installs a one-line `data:` script instead, which announces once and then does
 * nothing — so a probe run leaves no behaviour behind either way.
 *
 * Ownership / failure: a measurement. Every failure is printed with the step that produced it. A step this build does
 * not expose is reported as such, never guessed.
 * Registration: none (a tool, not a mod)
 * Loaded/created by: the owner, by hand; pinned by tests/zen-css-bridge-steps.test.cjs
 * Direct local resource paths: none (it reads the live module through the runtime's panel context)
 * Returned factory API: none
 *
 * Navigation: ARCHITECTURE.md and FILE_GUIDE.json map the whole tree.
 */
(() => {
  // Opt-in second half: after the quiet report, ask the module to do its normal work once per panel (the same call the
  // toolbar's style repair makes), then report what the module believes 1.5 s later. Set to `true` only if the quiet
  // report shows a record with `acknowledged: false` — that is the case where "installed but silent" needs one nudge to
  // become visible. It writes no preference and no file; it does apply CSS to the panel, which is the feature working.
  const DRIVE = false;
  const w = Services.wm.getMostRecentWindow("navigator:browser");
  if (!w) return "No browser window.";
  const doc = w.document;
  const out = [];
  const say = (step, value) => {
    const line = { step, value };
    out.push(line);
    console.log("[zentral bridge steps]", step, "=", typeof value === "string" ? value : JSON.stringify(value));
    return line;
  };

  const part = (() => {
    try {
      return w.ZentralRuntime?.panelContext || null;
    } catch (_) {
      return null;
    }
  })();
  say("module present", !!part);
  say("zenCssEnabled()", (() => {
    try {
      return typeof part?.zenCssEnabled === "function" ? part.zenCssEnabled() : "unavailable";
    } catch (error) {
      return "threw: " + String(error?.message || error);
    }
  })());
  say("zenCssBrowserHealthy()", (() => {
    if (typeof part?.zenCssBrowserHealthy !== "function") return "not published";
    const rows = [];
    for (const browser of doc.querySelectorAll("#zen-app-panel-slider browser")) {
      let url = "";
      try {
        url = String(browser.currentURI?.spec || "").split(/[?#]/)[0].slice(0, 60);
      } catch (_) {}
      let healthy = "threw";
      try {
        healthy = part.zenCssBrowserHealthy(browser);
      } catch (error) {
        healthy = "threw: " + String(error?.message || error).slice(0, 80);
      }
      rows.push({ url, healthy });
    }
    return rows;
  })());

  // The three panel browsers, named the same way the first probe named them so the two reports line up.
  const panels = [...doc.querySelectorAll("#zen-app-panel-slider browser")].filter((browser) => {
    try {
      return /^https?:/.test(String(browser.currentURI?.spec || ""));
    } catch (_) {
      return false;
    }
  });
  say("panel browsers", panels.length);

  // Step 3, for each panel: can this browser install a frame script at all? The mod's own URI is used when the module
  // publishes one; otherwise a trivial `data:` script is used, because the question is the API, not the payload.
  const frameURI = (() => {
    try {
      return part?.zenCssFrameURI?.() || null;
    } catch (_) {
      return null;
    }
  })();
  say("module's frame URI published", frameURI ? String(frameURI).slice(0, 80) : "no (a probe script is used instead)");
  // The real channel, when the module publishes it: a `:ready` arriving on it is step 4 passing for the real bridge.
  const channel = (() => {
    try {
      return part?.zenCssChannel?.() || null;
    } catch (_) {
      return null;
    }
  })();
  say("module's channel published", channel ? channel + ":ready" : "no (a listener on the real channel is skipped)");
  const probeScript =
    "data:text/javascript;charset=utf-8," +
    encodeURIComponent(
      'try { sendAsyncMessage("ZentralZenCssStepProbe:alive", { at: Date.now() }); } catch (e) {}',
    );

  for (const [index, browser] of panels.entries()) {
    const label = (() => {
      try {
        return String(browser.currentURI?.spec || "").replace(/^https?:\/\//, "").split(/[/?#]/)[0];
      } catch (_) {
        return "panel " + index;
      }
    })();
    const manager = (() => {
      try {
        return browser.messageManager || null;
      } catch (_) {
        return null;
      }
    })();
    const row = {
      panel: label,
      hasManager: !!manager,
      loadFrameScript: typeof manager?.loadFrameScript,
      sendAsyncMessage: typeof manager?.sendAsyncMessage,
      addMessageListener: typeof manager?.addMessageListener,
    };
    // A listener proves the script ran AND that messages cross the boundary: it is the step-4 measurement. The probe
    // script announces on its own name; the mod's frame script announces `:ready` on the real channel, so both are
    // listened for and the report says which one arrived.
    let alive = 0;
    let ready = 0;
    const onAlive = () => {
      alive += 1;
    };
    const onReady = () => {
      ready += 1;
    };
    try {
      manager?.addMessageListener?.(`ZentralZenCssStepProbe:${index}:alive`, onAlive);
    } catch (error) {
      row.listenerError = String(error?.message || error).slice(0, 100);
    }
    // The real channel, when published. A `:ready` here is step 4 passing for the real bridge, not for the probe.
    try {
      if (channel) {
        manager?.addMessageListener?.(channel + ":ready", onReady);
        manager?.addMessageListener?.(channel + ":ack", onReady);
      }
    } catch (error) {
      row.channelListenerError = String(error?.message || error).slice(0, 100);
    }
    try {
      manager.loadFrameScript(frameURI || probeScript, true, true);
      row.install = "no throw";
    } catch (error) {
      row.install = "THREW: " + String(error?.message || error).slice(0, 160);
    }
    row.aliveMessages = alive;
    row.channelMessages = ready;
    try {
      manager?.removeMessageListener?.(`ZentralZenCssStepProbe:${index}:alive`, onAlive);
      if (channel) {
        manager?.removeMessageListener?.(channel + ":ready", onReady);
        manager?.removeMessageListener?.(channel + ":ack", onReady);
      }
    } catch (_) {}
    say(`panel[${index}] ${label}`, row);
  }

  // Step 5: if the module has a record for a panel, its acks are in it — `acknowledged`, `applied`, `lastAckAt`,
  // `lastReadyAt`, `expectedCssLength`, `lastInstallError`. That distinguishes "never installed" from "installed but
  // silent" from "installed and applying", which are the three cases the old documents collapsed into one.
  say(
    "what the module last believed",
    (() => {
      try {
        const state = part?.zenCssDebugState?.();
        return state || "no zenCssDebugState() (see TODO 12.1b: publish it)";
      } catch (error) {
        return "threw: " + String(error?.message || error).slice(0, 120);
      }
    })(),
  );

  if (DRIVE && typeof part?.updateZenCssBrowser === "function") {
    for (const browser of panels) {
      try {
        part.updateZenCssBrowser(browser, { reset: true });
      } catch (error) {
        say("drive threw", String(error?.message || error).slice(0, 120));
      }
    }
    w.setTimeout(() => {
      say("after driving the module once", (() => {
        try {
          return part.zenCssDebugState?.() || "no zenCssDebugState()";
        } catch (error) {
          return "threw: " + String(error?.message || error).slice(0, 120);
        }
      })());
      console.log("[zentral bridge steps] after 1.5 s:", JSON.stringify(out[out.length - 1]));
    }, 1500);
  } else if (DRIVE) {
    say("drive requested but updateZenCssBrowser is not published", "skipped");
  }

  console.log(
    "[zentral bridge steps] verdict: the first step whose value is not a pass tells you which half of the bridge is missing\n" +
      "  no throw + aliveMessages>0   → the API and the crossing work; the failure is in the module's own payload\n" +
      "  no throw + aliveMessages 0   → the install accepted but the script never ran (step 4: the ready path)\n" +
      "  THREW                        → the install is the failure (step 3), and its message names it",
  );
  return out;
})()
