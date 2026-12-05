#!/usr/bin/env node
"use strict";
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
