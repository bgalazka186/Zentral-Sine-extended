/*
 * ZENTRAL FILE GUIDE - additional/tabs/unloading/ZentralTabUnload.uc.js
 *
 * Purpose: Independent middle-click unloading of loaded ordinary native tabs while keeping native close
 *   behavior for already-unloaded tabs.
 * Interaction / execution: Runtime registers tab-unload; standalone mode can start after browser readiness.
 *   Uses native gBrowser and its preferences, excluding corner/panel tiles with their own unload behavior.
 * Ownership / failure: Owns capture listeners and native integration cleanup. Missing this feature does not
 *   affect Apps/Video/Groups or panel notification policy.
 * Registration: tab-unload
 * Loaded/created by: loader/ZentralCatalog.js
 * Literal DOM event subscriptions: unload
 *
 * Navigation: ARCHITECTURE.md and FILE_GUIDE.json map the whole tree. Symbols below are static
 * contracts from this source, not a promise that every collaborator is enabled at runtime.
 */
(function () {
  "use strict";
  const Services =
    globalThis.Services ||
    ChromeUtils.importESModule("resource://gre/modules/Services.sys.mjs")
      .Services;
  const ZentralRuntime = window.ZentralRuntime || window.__zentralStandaloneRuntime;

  function standaloneReady(start) {
    let started = false;
    const run = () => {
      if (started || !window.gBrowser) return;
      started = true;
      try {
        Services.obs.removeObserver(
          observer,
          "browser-delayed-startup-finished",
        );
      } catch (_) {}
      start();
    };
    const observer = {
      observe(subject, topic) {
        if (subject === window && topic === "browser-delayed-startup-finished")
          run();
      },
    };
    if (
      window.gBrowser &&
      (!window.gBrowserInit || window.gBrowserInit.delayedStartupFinished)
    )
      run();
    else {
      Services.obs.addObserver(observer, "browser-delayed-startup-finished");
      window.addEventListener(
        "unload",
        () => {
          try {
            Services.obs.removeObserver(
              observer,
              "browser-delayed-startup-finished",
            );
          } catch (_) {}
        },
        { once: true },
      );
      if (window.gBrowserInit?.delayedStartupFinished) run();
    }
  }
  // Standalone: set zen.workspace.bgalazka.mmb_unload_normal_tabs=true.
  // Middle-click loaded ordinary tabs to unload; already-unloaded tabs keep native close.
  (function () {
    function start() {
      if (window.ZentralTabUnload) return window.ZentralTabUnload.destroy;
      if (!window.gBrowser)
        throw new Error("Tab unloading requires a browser window");
      const cleanups = [];
      const registerCleanup = (fn) => cleanups.push(fn);
      const EXT_PREFS = {
        MMB_UNLOAD_NORMAL_TABS: "zen.workspace.bgalazka.mmb_unload_normal_tabs",
      };
      const getPref = (key, fallback) =>
        Services.prefs.getBoolPref(key, fallback);
      const normalTabMmbEvents = [
        "pointerdown",
        "mousedown",
        "pointerup",
        "mouseup",
        "click",
        "auxclick",
      ];
      let normalTabMmbGesture = null;
      let normalTabMmbFallbackTimer = null;

      // Notes and Agenda entries are inert about:blank placeholders. Selecting
      // one as the successor of an ordinary tab being unloaded is unsafe:
      // their TabSelect guards immediately bounce back to the tab being unloaded.
      // Match explicit markers first, then only the live/current pseudo URL (not
      // a tab's historical SessionStore entries or display label).
      function isNotesAgendaEntryTab(tab) {
        if (!tab) return false;
        let url = "";
        try { url = tab.linkedBrowser?.currentURI?.spec || ""; } catch (_) {}
        // A live ordinary URL is authoritative: old pseudo markers/expandos
        // must not make a reused web tab permanently ineligible for unloading.
        if (url && url !== "about:blank") {
          if (/^about:blank#zn-(?:note:|new:|agenda-)/.test(url)) return true;
          try {
            tab.removeAttribute("bgalazka-notes-item");
            tab.removeAttribute("bgalazka-notes-agenda-item");
            if (/^about:blank#zn-(?:note:|new:|agenda-)/.test(tab._zentralNotesUrl || "")) delete tab._zentralNotesUrl;
          } catch (_) {}
          return false;
        }
        if (!url || url === "about:blank") {
          let sessionUrl = "";
          try {
            const state = JSON.parse(window.SessionStore?.getTabState?.(tab) || "{}");
            const entries = Array.isArray(state.entries) ? state.entries : [];
            const index = entries.length
              ? Math.max(0, Math.min(entries.length - 1, (Number(state.index) || 1) - 1))
              : -1;
            sessionUrl = index >= 0 ? String(entries[index]?.url || "") : "";
          } catch (_) {}
          if (sessionUrl) {
            if (sessionUrl !== "about:blank" && /^about:blank#zn-(?:note:|new:|agenda-)/.test(sessionUrl)) return true;
            try {
              tab.removeAttribute("bgalazka-notes-item");
              tab.removeAttribute("bgalazka-notes-agenda-item");
              if (/^about:blank#zn-(?:note:|new:|agenda-)/.test(tab._zentralNotesUrl || "")) delete tab._zentralNotesUrl;
            } catch (_) {}
            return false;
          }
        }
        if (tab.hasAttribute("bgalazka-notes-item") ||
            tab.hasAttribute("bgalazka-notes-agenda-item")) return true;
        if (!url || url === "about:blank") {
          try { url = tab._zentralNotesUrl || url; } catch (_) {}
        }
        return /^about:blank#zn-(?:note:|new:|agenda-)/.test(url);
      }

      function getNormalTabFromMiddleClickEvent(event) {
        const target = event?.target;
        if (!target?.closest) return null;
        if (target.closest(".zen-app-tile")) return null;
        const tab = target.closest(".tabbrowser-tab");
        if (
          !tab?.isConnected ||
          tab.closing ||
          tab.hidden ||
          tab.pinned ||
          tab.hasAttribute("zen-essential") ||
          tab.hasAttribute("zen-empty-tab") ||
          tab.hasAttribute("bgalazka-addon-host") ||
          tab.hasAttribute("bgalazka-addon-host-fallback") ||
          isNotesAgendaEntryTab(tab) ||
          tab.closest(
            "#bgalazka-zentral-addon-hosts, [bgalazka-addon-host-folder='true']",
          )
        ) {
          return null;
        }
        return tab;
      }

      // OW-91 (plan B4.1): the predicates live in one place now — `loader/ZentralTabPolicy.js`, which this module's
      // standalone build embeds verbatim. The local names stay, because the handlers below read like the behaviour
      // they implement, and a caller of the policy is what this module is.
      const tabPolicy = () => window.ZentralTabPolicy || null;
      function isNormalTabAlreadyUnloaded(tab) {
        const policy = tabPolicy();
        if (policy) return policy.isUnloadable_AlreadyUnloaded(tab);
        return !!(
          !tab?.linkedPanel ||
          tab.hasAttribute("pending") ||
          tab.hasAttribute("discarded") ||
          (tab.hasAttribute("zen-dormant") &&
            tab.getAttribute("zen-dormant") !== "false")
        );
      }

      function isAddonHostTab(tab) {
        return !!tab?.matches?.(
          "[bgalazka-addon-host], [bgalazka-addon-host-fallback]",
        );
      }
      // Zentral Notes sidebar entries are placeholder tabs: selecting one hands the selection straight back to the
      // previously selected tab (the one being unloaded), which would reload it. Never pick one as the successor.
      function isNotesEntryTab(tab) {
        return !!tab?.hasAttribute?.("bgalazka-notes-item");
      }
      function isSuccessorCandidate(tab, current) {
        const policy = tabPolicy();
        if (policy) return policy.isSuccessorCandidate(tab, current);
        return !!(
          tab !== current &&
          tab?.isConnected &&
          !tab.closing &&
          !tab.hidden &&
          !isAddonHostTab(tab) &&
          !isNotesAgendaEntryTab(tab) &&
          tab.linkedPanel
        );
      }
      function ensureSafeSuccessorBeforeNormalTabUnload(tab) {
        if (gBrowser.selectedTab !== tab) return true;
        // Choose a visible ordinary tab ourselves: a hidden panel host must never
        // become selected while its browser is reparented into a panel.
        const next = Array.from(gBrowser.tabs || []).find((t) =>
          isSuccessorCandidate(t, tab),
        );
        if (next) gBrowser.selectedTab = next;
        else if (gBrowser.addTrustedTab)
          gBrowser.selectedTab = gBrowser.addTrustedTab("about:newtab", {
            skipAnimation: true,
          });
        return (
          gBrowser.selectedTab !== tab &&
          !isAddonHostTab(gBrowser.selectedTab) &&
          !isNotesAgendaEntryTab(gBrowser.selectedTab)
        );
      }

      async function unloadNormalTabFromMiddleClick(tab) {
        if (
          !tab?.isConnected ||
          tab.closing ||
          isNormalTabAlreadyUnloaded(tab)
        ) {
          return;
        }

        try {
          if (!ensureSafeSuccessorBeforeNormalTabUnload(tab)) return;

          // Match Zen's Essential behavior: selected tabs have already been moved
          // to a verified non-host successor above, so explicitUnloadTabs() never
          // has to choose between ordinary tabs and Zentral's hidden host tabs.
          if (typeof gBrowser.explicitUnloadTabs === "function") {
            await gBrowser.explicitUnloadTabs([tab]);
            return;
          }

          // Compatibility fallback for builds that predate explicitUnloadTabs().
          // discardBrowser() cannot discard the selected tab, so move selection
          // first when necessary.
          if (gBrowser.selectedTab === tab) {
            const replacement = Array.from(gBrowser.tabs || []).find(
              (candidate) => isSuccessorCandidate(candidate, tab),
            );
            if (replacement) {
              gBrowser.selectedTab = replacement;
            } else if (typeof gBrowser.addTrustedTab === "function") {
              gBrowser.selectedTab = gBrowser.addTrustedTab("about:newtab", {
                skipAnimation: true,
              });
            }
          }

          if (gBrowser.selectedTab === tab) return;
          if (typeof gBrowser.prepareDiscardBrowser === "function") {
            await gBrowser.prepareDiscardBrowser(tab);
          }
          gBrowser.discardBrowser?.(tab, true);
        } catch (_) {}
      }

      function clearNormalTabMmbGesture(tab = null) {
        if (tab && normalTabMmbGesture?.tab !== tab) return;
        if (normalTabMmbFallbackTimer) {
          window.clearTimeout(normalTabMmbFallbackTimer);
          normalTabMmbFallbackTimer = null;
        }
        normalTabMmbGesture = null;
      }

      function onNormalTabMMBCapture(event) {
        if (event.button !== 1) return;
        if (!getPref(EXT_PREFS.MMB_UNLOAD_NORMAL_TABS, false)) {
          clearNormalTabMmbGesture();
          return;
        }

        const tab = getNormalTabFromMiddleClickEvent(event);
        if (!tab) return;

        // A fresh MMB gesture only gets captured for a loaded normal tab. If the
        // tab is already unloaded, do nothing here and let Zen's native MMB close
        // behavior run exactly as before.
        if (normalTabMmbGesture?.tab !== tab) {
          if (isNormalTabAlreadyUnloaded(tab)) return;
          if (
            tab.linkedBrowser &&
            tab.linkedBrowser.isRemoteBrowser === false
          ) {
            return;
          }
          clearNormalTabMmbGesture();
          normalTabMmbGesture = { tab, unloadTriggered: false };
        }

        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();

        const gesture = normalTabMmbGesture;
        if (!gesture || gesture.tab !== tab) return;

        if (event.type === "auxclick") {
          if (!gesture.unloadTriggered) {
            gesture.unloadTriggered = true;
            void unloadNormalTabFromMiddleClick(tab);
          }
          clearNormalTabMmbGesture(tab);
          return;
        }

        if (event.type === "mouseup" && !gesture.unloadTriggered) {
          // Some Zen builds perform their MMB tab action on mouseup. Keep the
          // gesture captured through the following auxclick so a tab that becomes
          // unloaded here cannot immediately receive the native close action.
          gesture.unloadTriggered = true;
          void unloadNormalTabFromMiddleClick(tab);
          normalTabMmbFallbackTimer = window.setTimeout(
            () => clearNormalTabMmbGesture(tab),
            500,
          );
        }
      }

      normalTabMmbEvents.forEach((type) =>
        window.addEventListener(type, onNormalTabMMBCapture, true),
      );
      registerCleanup(() => {
        normalTabMmbEvents.forEach((type) =>
          window.removeEventListener(type, onNormalTabMMBCapture, true),
        );
        clearNormalTabMmbGesture();
      });

      let destroyed = false;
      const destroy = () => {
        if (destroyed) return;
        destroyed = true;
        window.removeEventListener("unload", destroy);
        cleanups
          .splice(0)
          .reverse()
          .forEach((fn) => fn());
        if (window.ZentralTabUnload?.destroy === destroy) delete window.ZentralTabUnload;
      };
      window.ZentralTabUnload = { destroy };
      window.addEventListener("unload", destroy, { once: true });
      return destroy;
    }
    if (ZentralRuntime)
      ZentralRuntime.register({ id: "tab-unload", init: start });
    else standaloneReady(start);
  })();
})();
