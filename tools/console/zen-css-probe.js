#!/usr/bin/env node
"use strict";
/* One structured probe for the Zen Internet panel CSS question.
 *
 * Run it in the **Browser Console** (`Ctrl+Shift+J`) with a Zentral panel open (Messenger, WhatsApp, Gemini, YouTube)
 * and paste the whole report back. It answers the only two facts `docs/zen-internet-panel-css-forensics.md` cannot
 * measure from source:
 *
 *   1. does THIS Zen expose a message manager to a panel `<browser>`? (`hasMM`) — the bridge needs one and returns
 *      `null` without it, silently;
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
