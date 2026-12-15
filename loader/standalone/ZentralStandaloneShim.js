/* Zentral standalone shim - TEMPLATE. Never loaded by the full pack.
 * tools/build-standalone.cjs prepends this to a module to produce a bundle that
 * Sine can install on its own (…/additional/<module> folder URL).
 *
 * It provides ONLY what standalone modules use: register (with the same owned
 * lifecycle scope the full runtime hands to init), registerSettingsHook,
 * ensureSettingsSection, registerHostUnload, the native sidebar helpers and the
 * two status slots compact-hover writes. The sidebar helpers and the lifecycle
 * scope (createFeatureScope, including watchNative) are not written here: the
 * build copies them verbatim from loader/ZentralRuntime.js at the markers below,
 * so they cannot drift.
 *
 * Coexistence (full pack always wins, either load order):
 *   1. If window.ZentralRuntime exists, this bundle does nothing.
 *   2. Otherwise each feature is published in window.__zentralStandalone[id];
 *      the full runtime disposes it before activating the same feature id.
 * Placeholders replaced by the build: __FEATURE_VERSION__, the numeric-preference list and
 * service (copied from loader/ZentralRuntime.js like the sidebar and scope functions).
 */
const __ZENTRAL_STANDALONE_VERSION__ = "__FEATURE_VERSION__";
const __zentralShim = (function () {
  const Services =
    globalThis.Services ||
    ChromeUtils.importESModule("resource://gre/modules/Services.sys.mjs")
      .Services;
  const PREF_STRING = 32,
    PREF_INT = 64,
    PREF_BOOL = 128;
  // Same contract as the runtime's getPref: only a user-visible stored value,
  // otherwise the fallback.
  function getPref(key, fallback) {
    try {
      switch (Services.prefs.getPrefType(key)) {
        case PREF_BOOL:
          return Services.prefs.getBoolPref(key);
        case PREF_INT:
          return Services.prefs.getIntPref(key);
        case PREF_STRING:
          return Services.prefs.getStringPref(key);
      }
    } catch (_) {}
    return fallback;
  }
  // ---- which windows run this mod --------------------------------------------------------------------------------
  // The same block, word for word, as in loader/Zentral.uc.js (tests/window-gate.test.cjs fails when they differ): a
  // popup (login, OAuth, calendar invitation, a window a panel page opened) never starts a standalone mod either.
  function zentralWindowSkipReason(win, mode, windowsInCreationOrder) {
    const technical = (candidate) => {
      try {
        const root = candidate.document?.documentElement;
        if (!root) return "";
        if (candidate.toolbar && candidate.toolbar.visible === false) return "a popup window (no toolbar)";
        if (/\btoolbar\b/.test(root.getAttribute("chromehidden") || "")) return "a popup window (toolbar hidden)";
        const type = root.getAttribute("windowtype");
        if (type && type !== "navigator:browser") return "not a browser window (" + type + ")";
        // Little Zen (Zen 1.25b, `src/zen/little-window/`): a small, link-only window opened with
        // `BrowserWindowTracker.openWindow`, so it is the SAME browser.xhtml chrome and passes every check above.
        // Nothing in it is a sidebar: there is no toolbox column to draw the tray in, no panel anchor, and the window
        // is sized to a URL bar. Loading the whole mod there is memory and timers for a surface that cannot show it.
        // `ZenLittleWindowChrome.mjs` marks the document element with `zen-little-window-urlbar-only`; the class prefix
        // is checked as well because that attribute is set only in the URL-bar-only mode.
        //
        // OW-152: `zen-little-window="true"` is the marker to trust. `src/zen/common/ZenPreloadedScripts.js` copies it
        // from the window's creation arguments for BOTH Little Zen modes and never removes it, whereas
        // `ZenLittleWindowChrome.mjs`'s `#maybeLeaveUrlbarOnly()` REMOVES `zen-little-window-urlbar-only` the moment a
        // page loads. The owner opened a link in Little Zen, the mod loaded there and it lagged. A marker that
        // survives the expansion is the only one that can gate it, so it is checked first and both are kept.
        if (root.getAttribute?.("zen-little-window") === "true" ||
            root.hasAttribute?.("zen-little-window-urlbar-only") ||
            /(?:^|\s)zen-little-window-/.test(root.getAttribute("class") || ""))
          return "a Little Zen window (1.25b: URL-bar-sized, no sidebar)";
      } catch (_) {}
      return "";
    };
    const mine = technical(win);
    if (mine) return mine;
    if (mode === "main") {
      try {
        for (const other of windowsInCreationOrder || []) {
          if (other === win) return "";
          if (!technical(other)) return "not the first browser window (Settings > Modules: first window only)";
        }
      } catch (_) {}
    }
    return "";
  }
  let windowSkipReason = null;
  function windowSkipped() {
    if (windowSkipReason !== null) return windowSkipReason;
    windowSkipReason = "";
    try {
      let mode = "all";
      try {
        mode = Services.prefs.getStringPref("zen.workspace.zentral.windows", "all");
      } catch (_) {}
      windowSkipReason = zentralWindowSkipReason(window, mode, [...Services.wm.getEnumerator("navigator:browser")]);
    } catch (_) {}
    if (windowSkipReason) {
      window.ZentralSkippedWindow = windowSkipReason;
      try {
        console.info("[Zentral standalone] Not started in this window: " + windowSkipReason);
      } catch (_) {}
    }
    return windowSkipReason;
  }
  let stopped = false;
  /*__NUMERIC_FUNCTIONS__*/
  const numericItems = /*__NUMERIC_ITEMS__*/ [];
  /*__SIDEBAR_FUNCTIONS__*/
  /*__HOVER_CARD_FUNCTIONS__*/
  /*__SCOPE_FUNCTIONS__*/
  const unloadHandlers = new Set();
  const runUnload = () => {
    stopped = true;
    for (const handler of [...unloadHandlers]) {
      try {
        handler();
      } catch (error) {
        console.warn("[Zentral standalone] unload cleanup", error);
      }
    }
    unloadHandlers.clear();
  };
  window.addEventListener("unload", runUnload, { once: true });
  // Disabling the mod in Sine while the window stays open: the loader's own
  // unload hook (the one the full pack uses) must stop the feature too.
  try {
    if (typeof window.addUnloadListener === "function")
      window.addUnloadListener(runUnload);
    else if (
      typeof UC_API !== "undefined" &&
      typeof UC_API.addUnloadListener === "function"
    )
      UC_API.addUnloadListener(runUnload);
  } catch (error) {
    console.warn("[Zentral standalone] loader unload hook unavailable", error);
  }
  // Same barrier the full runtime uses: session restore, Zen workspaces and
  // Zen startup. Native promises are re-read after each await because Zen can
  // replace them during restoration. Bounded, never polls.
  let nativeNoticeShown = false;
  async function nativeReady() {
    const seen = new Set();
    // Never forced (a feature that starts while Zen still restores the session races it): one console line after a
    // minute, from the first caller only.
    const notice = nativeNoticeShown ? 0 : window.setTimeout(() => {
      nativeNoticeShown = true;
      console.warn("[Zentral standalone] Zen has not finished restoring the session yet; features start when it does.");
    }, 60000);
    try { await nativeReadyRounds(seen); } finally { window.clearTimeout(notice); }
  }
  async function nativeReadyRounds(seen) {
    for (let round = 0; round < 4 && !stopped; round++) {
      const pending = [];
      for (const read of [
        () => window.SessionStore?.promiseInitialized,
        () => window.SessionStore?.promiseAllWindowsRestored,
        () => window.delayedStartupPromise,
        () => window.gZenWorkspaces?.promiseInitialized,
        () => window.gZenStartup?.promiseInitialized,
        () => window.gZenPinnedTabManager?.promiseInitialized,
        () => window.gZenSessionStore?.promiseInitialized,
        () => window.gZenWindowSync?.promiseInitialized,
      ]) {
        try {
          const promise = read();
          if (promise?.then && !seen.has(promise)) {
            seen.add(promise);
            pending.push(promise);
          }
        } catch (_) {}
      }
      if (round && !pending.length) break;
      await Promise.allSettled(pending);
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    }
  }
  const features = (window.__zentralStandalone ||= {});
  // OW-94 (plan B7.1): the pause switch. The full pack publishes the same contract under `ZentralRuntime.performance`;
  // a standalone module asks for it here. With no full pack there is nothing else to pause, so the switch is honest
  // about being alone: `listenerCount()` is 0 and setting it simply notifies whoever subscribed.
  const performanceSwitch = (() => {
    let paused = false;
    const listeners = new Set();
    const snapshot = () => ({ paused, changes: 0, lastChangeAt: 0 });
    const setPaused = (next) => {
      const target = Boolean(next);
      if (target === paused) return snapshot();
      paused = target;
      for (const fn of [...listeners]) {
        try {
          fn(paused, snapshot());
        } catch (error) {
          try {
            console.warn("[Zentral standalone] pause listener failed", error);
          } catch (_) {}
        }
      }
      return snapshot();
    };
    const subscribe = (fn) => {
      if (typeof fn !== "function") return () => {};
      listeners.add(fn);
      return () => listeners.delete(fn);
    };
    return {
      isPaused: () => paused,
      setPaused,
      toggle: () => setPaused(!paused),
      subscribe,
      onChange: subscribe,
      snapshot,
      listenerCount: () => listeners.size,
      reset() {},
    };
  })();

  const shim = {
    standalone: true,
    performance: performanceSwitch,
    getPref,
    readStartupPanel() {
      try {
        const raw = getPref("zen.workspace.bgalazka.open_at_startup", "null");
        if (typeof raw !== "string") return null;
        const value = JSON.parse(raw);
        return value &&
          typeof value.id === "string" &&
          value.id.length > 0 &&
          ["single", "triple"].includes(value.mode)
          ? { id: value.id, mode: value.mode }
          : null;
      } catch (_) {
        return null;
      }
    },
    whenNativeReady(fn) {
      if (typeof fn !== "function") return () => {};
      let cancelled = false;
      const dispose = () => {
        cancelled = true;
      };
      unloadHandlers.add(dispose);
      Promise.resolve(nativeReady()).then(
        () => {
          unloadHandlers.delete(dispose);
          if (cancelled || stopped) return;
          try {
            fn();
          } catch (error) {
            console.warn("[Zentral standalone] native-ready callback failed", error);
          }
        },
        () => {
          unloadHandlers.delete(dispose);
        },
      );
      return () => {
        cancelled = true;
        unloadHandlers.delete(dispose);
      };
    },
    nativeSidebarElement,
    nativeSidebarRect,
    nativeSidebarSide,
    createSidebarHoverCard,
    sidebarLayoutRepair: null,
    compactHoverStatus: null,
    registerSettingsHook: () => () => {},
    ensureSettingsSection: () => null,
    // §5: the full runtime translates display text through extension/settings/i18n/<code>.json. A standalone module is
    // installed on its own and ships no settings window, so there is no table to read and no language to choose: it
    // answers the English text it was given. That is the documented contract (`settingsText` never blanks a label), and
    // it is why every call site keeps the English string as its key.
    settingsText: (text) => String(text ?? ""),
    registerHostUnload(fn) {
      unloadHandlers.add(fn);
      return () => unloadHandlers.delete(fn);
    },
    register(def) {
      if (!def?.id || typeof def.init !== "function")
        throw new Error("Standalone registration needs id and init");
      // 1. The full pack owns every feature it contains.
      if (window.ZentralRuntime) return;
      // 1b. Popups and other technical windows never start a mod.
      if (windowSkipped()) return;
      // Live re-run (Sine reloads scripts): replace the previous instance.
      try {
        features[def.id]?.dispose?.();
      } catch (_) {}
      const lifecycle = createFeatureScope(def.id);
      // Sine's free numeric fields (<key>_text) feed the real integer preferences.
      let numericSync = null;
      if (numericItems.length) {
        try {
          numericSync = createNumericPrefSync({
            Services,
            items: numericItems,
            warn: (error) => console.warn("[Zentral standalone] numeric preference sync", error),
          });
        } catch (error) {
          console.warn("[Zentral standalone] numeric preference sync unavailable", error);
        }
      }
      let cleanup = null,
        initialized = false,
        disposed = false;
      const handle = (features[def.id] = {
        version: __ZENTRAL_STANDALONE_VERSION__,
        dispose() {
          if (disposed) return;
          disposed = true;
          unloadHandlers.delete(handle.dispose);
          if (features[def.id] === handle) delete features[def.id];
          const fn = initialized ? (cleanup ?? def.dispose) : null;
          cleanup = null;
          try {
            if (typeof fn === "function") fn();
            else fn?.destroy?.();
          } catch (error) {
            console.warn("[Zentral standalone] cleanup", def.id, error);
          }
          lifecycle.destroy();
          numericSync?.destroy();
        },
      });
      unloadHandlers.add(handle.dispose);
      nativeReady().then(() => {
        // The full runtime may have appeared while we waited; it disposes us
        // (2) when activating, and if it already activated we must not start.
        if (disposed || stopped || window.ZentralRuntime) {
          handle.dispose();
          return;
        }
        try {
          initialized = true;
          const result = def.init({ lifecycle, runtime: shim });
          if (result && typeof result.then === "function")
            throw new Error("init must be synchronous");
          if (disposed) {
            // Disposed during init: release what init just created.
            const late = result ?? def.dispose;
            if (typeof late === "function") late();
            else late?.destroy?.();
            return;
          }
          cleanup = result;
        } catch (error) {
          console.error("[Zentral standalone] init failed:", def.id, error);
          handle.dispose();
        }
      });
    },
  };
  window.__zentralStandaloneRuntime = shim;
  return shim;
})();
