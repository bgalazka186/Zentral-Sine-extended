/*
 * ZENTRAL FILE GUIDE - additional/video/controllers/ZentralVideoSitePlayer.js
 *
 * Purpose: N27. The normal youtube.com watch page in a host tab (window.ZentralAddonHosts), showing only its player,
 *   for queued videos the embed refuses. It is the owner's own signed-in session: an age check or a private video is
 *   answered by YouTube, not bypassed.
 * Interaction / execution: the queue calls open(stage, id, fromSeconds) and close(); deps.onTime and deps.onEnded
 *   report back. A frame script in the content process dresses the page and reports its video; no timers.
 * Ownership / failure: one page at a time. close() releases the host tab, which puts the browser back before the card's
 *   slot is removed. open() returns false when no host tab is available.
 * Registration: video/ZentralVideoSitePlayer
 * Loaded/created by: additional/video/ZentralVideoPreview.uc.js (created on first use)
 */
(function () {
  "use strict";
  window.ZentralModuleLoader.define("video/ZentralVideoSitePlayer", function (deps) {
    const Services = window.Services || globalThis.Services;
    const HOST_ID = "zentral-video-site";
    let site = null;

    // Runs in the content process, stringified: it may use nothing from outside.
    function frame(config) {
      let last = 0, finished = false;
      const post = (data) => sendAsyncMessage(config.channel, data);
      const here = () => content.location.hostname === "www.youtube.com" &&
        new content.URLSearchParams(content.location.search).get("v") === config.id;
      const dress = () => {
        const doc = content.document;
        if (!doc?.documentElement || !here() || doc.getElementById("zentral-site-style")) return;
        const style = doc.createElement("style");
        style.id = "zentral-site-style";
        style.textContent = "html,body{overflow:hidden!important;background:#000!important}" +
          "#movie_player{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;z-index:2147483647!important}" +
          "#movie_player video{width:100%!important;height:100%!important;left:0!important;top:0!important;object-fit:contain!important}";
        doc.documentElement.appendChild(style);
        content.dispatchEvent(new content.Event("resize"));
      };
      const onMedia = (event) => {
        const video = event.target;
        if (video?.tagName !== "VIDEO") return;
        // YouTube's own "next video" must not take over the queue.
        if (!here()) { video.pause(); if (!finished) { finished = true; post({ type: "ended" }); } return; }
        dress();
        // An ad's clock and end are not the video's.
        if (content.document.querySelector("#movie_player.ad-showing")) return;
        if (event.type === "ended") { if (!finished) { finished = true; post({ type: "ended" }); } return; }
        if (event.type === "timeupdate" && Math.abs(video.currentTime - last) >= 2) {
          last = video.currentTime; finished = false;
          post({ type: "time", time: video.currentTime, duration: video.duration });
        }
      };
      for (const type of ["timeupdate", "ended", "loadedmetadata"]) addEventListener(type, onMedia, true);
      addEventListener("DOMContentLoaded", dress, true);
      dress();
    }

    function close() {
      const old = site;
      if (!old) return false;
      site = null;
      try { old.browser.removeEventListener("XULFrameLoaderCreated", old.wire); } catch (_) {}
      try { old.browser.removeEventListener("oop-browser-crashed", old.onGone); } catch (_) {}
      window.removeEventListener?.("TabClose", old.onGone, true);
      try { old.manager?.removeMessageListener?.(old.channel, old.onMessage); } catch (_) {}
      try { window.ZentralAddonHosts?.release?.(HOST_ID); } catch (error) { deps.failed("site player: release", error); }
      old.slot.remove();
      return true;
    }

    function open(stage, id, from) {
      close();
      const lease = stage && window.ZentralAddonHosts?.acquire?.(HOST_ID, "Video");
      if (!lease) return false;
      const browser = lease.browser;
      const slot = document.createElement("div");
      slot.className = "zvp-queue-site";
      stage.append(slot);
      const self = site = { slot, browser, tab: lease.tab, manager: null, channel: "ZentralSite:" + id };
      self.onMessage = ({ data }) => {
        if (site !== self) return;
        if (data?.type === "ended") deps.onEnded();
        else if (data?.type === "time" && Number.isFinite(data.time)) deps.onTime(data.time, data.duration);
      };
      self.wire = () => {
        const manager = browser.messageManager;
        if (!manager || manager === self.manager) return;
        self.manager?.removeMessageListener?.(self.channel, self.onMessage);
        self.manager = manager;
        manager.addMessageListener(self.channel, self.onMessage);
        const source = `(${frame})(${JSON.stringify({ id, channel: self.channel })});`;
        manager.loadFrameScript("data:application/javascript;charset=utf-8," + encodeURIComponent(source), true);
      };
      self.onGone = (event) => {
        if (site === self && (event.type !== "TabClose" || event.target === self.tab)) { close(); deps.onGone(); }
      };
      browser.addEventListener("XULFrameLoaderCreated", self.wire);
      browser.addEventListener("oop-browser-crashed", self.onGone);
      window.addEventListener?.("TabClose", self.onGone, true);
      window.ZentralMediaPlayer?.preserveAcrossMoves?.(browser);
      if (typeof browser._zentralMoveTo === "function") browser._zentralMoveTo(slot);
      else slot.appendChild(browser);
      for (const [name, value] of [["zenModeActive", true], ["docShellIsActive", true], ["renderLayers", true]]) {
        try { browser[name] = value; } catch (_) {}
      }
      const start = Math.floor(from || 0);
      browser.loadURI(Services.io.newURI("https://www.youtube.com/watch?v=" + id + (start > 10 ? `&t=${start}s` : "")),
        { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
      self.wire();
      return true;
    }

    return { open, close, frame };
  });
})();
