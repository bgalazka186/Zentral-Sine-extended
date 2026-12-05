/*
 * ZENTRAL FILE GUIDE - extension/panels/styling/ZentralPanelStyles.uc.js
 *
 * Purpose: Enumerates owned panel browsers, repairs visible presentation and synchronizes opt-in Zen
 *   Internet styles into panel content.
 * Owned preference: zen.workspace.zentral.post_frame_script_paths (read-only here; docs/frame-script-audit.md §D).
 * Interaction / execution: Required panel part resumed by ZentralPanels; BrowserIntegrations and
 *   CornerPanels use its browser/style hooks, Audio uses enumeration and SecondaryViews adds browsers.
 * Ownership / failure: Cleanup removes owned style bridges/listeners and cancels first-load jobs via ctx.
 *   Never inject these styles into unrelated native tabs or add-on state.
 * Registration: panel-styles
 * Loaded/created by: loader/ZentralCatalog.js
 * Published lazy ctx API: attachZenInternetPanelBrowser; cancelZenCssFirstLoad; getAllAppBrowsers;
 *   repairVisiblePanelPresentation; repairZenInternetPanelCss; scheduleZenCssFirstLoad;
 *   setZenInternetPanelCssEnabled; updateZenCssBrowser; zenCssEnabled
 * Shared ctx symbols used: BGALAZKA_EXT_PREFS; cancelPanelRetry; clearTimeout; getPref; registerCleanup;
 *   retryPanelTask; setTimeout; syncAppPanelBrowserActivity
 * Cross-file calls / ctx suppliers: extension/panels/browsers/ZentralBrowserIntegrations.uc.js -> ctx.syncAppPanelBrowserActivity;
 *   extension/panels/ZentralPanels.uc.js -> ctx.BGALAZKA_EXT_PREFS, ctx.clearTimeout, ctx.getPref, ctx.registerCleanup,
 *   ctx.setTimeout
 * Literal DOM event subscriptions: DidChangeBrowserRemoteness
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
  const ZentralRuntime = window.ZentralRuntime;
  // Feature: panel-styles. Imports and exports are listed in ARCHITECTURE.md.
  // Preparation publishes functions; activation preserves the baseline initialization order.
  ZentralRuntime.registerPart("panel-styles", function* (ctx) {
    Object.defineProperties(ctx, {
      attachZenInternetPanelBrowser: {
        configurable: true,
        get: () => attachZenInternetPanelBrowser,
      },
      cancelZenCssFirstLoad: {
        configurable: true,
        get: () => cancelZenCssFirstLoad,
      },
      getAllAppBrowsers: { configurable: true, get: () => getAllAppBrowsers },
      repairVisiblePanelPresentation: {
        configurable: true,
        get: () => repairVisiblePanelPresentation,
      },
      repairZenInternetPanelCss: {
        configurable: true,
        get: () => repairZenInternetPanelCss,
      },
      scheduleZenCssFirstLoad: {
        configurable: true,
        get: () => scheduleZenCssFirstLoad,
      },
      setZenInternetPanelCssEnabled: {
        configurable: true,
        get: () => setZenInternetPanelCssEnabled,
      },
      updateZenCssBrowser: {
        configurable: true,
        get: () => updateZenCssBrowser,
      },
      zenCssBrowserHealthy: {
        configurable: true,
        get: () => zenCssBrowserHealthy,
      },
      // 12.1b: a console probe has to be able to see WHERE the bridge stops, and the only honest source for that is
      // the module's own record. Read-only: it copies fields and never mutates a record.
      zenCssDebugState: { configurable: true, get: () => zenCssDebugState },
      zenCssFrameURI: { configurable: true, get: () => zenCssFrameURI },
      // The channel is randomised per load so a stale frame script from another instance cannot answer this one. A
      // probe cannot guess it, so it is published next to the frame URI: same reason, one line.
      zenCssChannel: { configurable: true, get: () => zenCssChannel },
      zenCssEnabled: { configurable: true, get: () => zenCssEnabled },
    });
    yield;
    function getAllAppBrowsers() {
      const panel = document.getElementById("zen-app-panel-slider");
      const list = panel ? Array.from(panel.querySelectorAll("browser")) : [];
      // Cheap existence check first: Triple/Super-View is rare, so skip the
      // document-wide query entirely unless that panel actually exists.
      const superPanel = document.getElementById("bgalazka-super-panel");
      if (superPanel) list.push(...superPanel.querySelectorAll("browser"));
      return list;
    }

    // Zen Internet 3.2.0 stores its downloaded styles and all feature switches
    // in storage.local. Read its own data and render only into Zentral browsers.
    // This bridge never changes the add-on, native tabs, or their selected state.
    // Compatibility reference: Zen Internet and its my-internet styles are MIT
    // licensed by Transparent Zen; no upstream CSS is packaged with this mod.
    const ZEN_CSS_EXTENSION_ID = "{91aa3897-2634-4a8a-9092-279db23a7689}";
    const ZEN_CSS_CHANNEL =
      "ZentralZenCSS:" + Math.random().toString(36).slice(2);
    const ZEN_CSS_STYLE_ID = "zentral-zen-internet-styles";
    const ZEN_CSS_FRAME_SOURCE = `(() => {
    const bridgeGlobal = this;
    const channel = "${ZEN_CSS_CHANNEL}";
    const styleId = "${ZEN_CSS_STYLE_ID}";
    const normalizedUrl = value => String(value || "").split("#")[0];
    const currentInnerWindowId = () => {
      try {
        return Number(content?.windowGlobalChild?.innerWindowId) || 0;
      } catch (_) {
        return 0;
      }
    };

    // A userChrome mod can be reloaded while panel browsers/content processes
    // survive. Never return just because an older Zentral bridge exists: that
    // older bridge may listen on a different random channel, making every new
    // parent message a no-op until a full page reload. Tear down the previous
    // zentral/compatibility/state and install this instance instead.
    try { this.__zentralZenCSSBridge?.teardown?.(); } catch (_) {}
    // Clean legacy bridge hooks from builds that predate __zentralZenCSSBridge.
    // Their message channel was not recorded, so that old message listener can
    // only die with the frame-global; its DOM listeners *are* removable here.
    try {
      const oldApply = this.__zentralZenCSSApplyPending;
      if (typeof oldApply === "function") {
        removeEventListener("DOMContentLoaded", oldApply, true);
        removeEventListener("pageshow", oldApply, true);
      }
      this.__zentralZenCSSPending = null;
      this.__zentralZenCSSApplyPending = null;
      this.__zentralZenCSSListener = null;
    } catch (_) {}
    try {
      const oldState = this.__zentralZenCSSState;
      oldState?.headObserver?.disconnect();
      oldState?.rootObserver?.disconnect();
      oldState?.nativeObserver?.disconnect();
      oldState?.style?.remove?.();
    } catch (_) {}
    this.__zentralZenCSSState = null;

    let state = null;
    const clearState = () => {
      try {
        state?.headObserver?.disconnect();
        state?.rootObserver?.disconnect();
        state?.docObserver?.disconnect();
        state?.nativeObserver?.disconnect();
        state?.style?.remove?.();
      } catch (_) {}
      state = null;
      this.__zentralZenCSSState = null;
    };

    const ensureState = doc => {
      if (state?.doc === doc) return state;
      clearState();
      const current = { doc, css: "", native: null, style: null, head: null };
      state = current;
      this.__zentralZenCSSState = state;

      const updateNative = () => {
        const native = doc.getElementById("zeninternet-styles");
        if (native === current.native) return false;
        current.nativeObserver?.disconnect();
        current.native = native;
        if (native) {
          current.nativeObserver = new doc.defaultView.MutationObserver(sync);
          current.nativeObserver.observe(native, {
            childList: true,
            subtree: true,
            characterData: true,
          });
        }
        return true;
      };

      const watchHead = () => {
        const head = doc.head || doc.documentElement;
        if (head === current.head) return false;
        current.headObserver?.disconnect();
        current.head = head;
        if (!head) return true;
        current.headObserver = new doc.defaultView.MutationObserver(mutations => {
          if (state !== current) return;
          const nativeChanged = updateNative();
          if (nativeChanged || (current.css && current.style && (!current.style.isConnected || (current.style.textContent!==current.css && !(current.native?.textContent || "").includes(current.css.trim())))))
            sync();
          if (!current.style?.textContent) return;
          const addedCss = mutations.some(({ addedNodes }) =>
            Array.from(addedNodes).some(node => node !== current.style &&
              node !== current.native && node.nodeType === 1 &&
              (node.localName === "style" ||
               (node.localName === "link" && /stylesheet/i.test(node.rel)))));
          if (addedCss && current.head?.lastChild !== current.style)
            current.head?.appendChild(current.style);
        });
        current.headObserver.observe(head, { childList: true,subtree:true,characterData:true });
        return true;
      };

      const sync = () => {
        if (state !== current) return;
        watchHead();
        updateNative();
        let style = current.style || doc.getElementById(styleId);
        if (!style && current.css) {
          style = doc.createElement("style");
          style.id = styleId;
        }
        current.style = style;
        if (!style) return;
        const nativeCss = current.native?.textContent || "";
        const expected = String(current.css || "").trim();
        const desired = expected && !nativeCss.includes(expected) ? current.css : "";
        if (style.textContent !== desired) style.textContent = desired;
        if (desired && style.parentNode !== current.head)
          current.head?.appendChild(style);
      };
      current.sync = sync;
      watchHead();
      // A client-rendered site can replace <head> after our acknowledgement.
      // Observe only direct html children, never the application's subtree.
      current.rootObserver = new doc.defaultView.MutationObserver(() => {
        if (state === current && (doc.head || doc.documentElement) !== current.head)
          sync();
      });
      if (doc.documentElement)
        current.rootObserver.observe(doc.documentElement, { childList: true });
      current.docObserver=new doc.defaultView.MutationObserver(()=>{
        if(state!==current)return;
        current.rootObserver.disconnect();
        if(doc.documentElement)current.rootObserver.observe(doc.documentElement,{childList:true});
        sync();
      });
      current.docObserver.observe(doc,{childList:true});
      return current;
    };

    const announce = reason => {
      try {
        const doc = content.document;
        const url = doc?.URL || "";
        const windowId = currentInnerWindowId();
        if (!/^https?:/i.test(url) || !windowId) return;
        sendAsyncMessage(channel + ":ready", { url, windowId, reason, contextId:Number(content.browsingContext?.id)||0 });
      } catch (_) {}
    };

    const onApply = message => {
      try {
        const data = message.data || {};
        const doc = content.document;
        const windowId = currentInnerWindowId();
        if (!doc || !windowId || Number(data.windowId) !== windowId) return;
        if (normalizedUrl(doc.URL) !== normalizedUrl(data.url)) {
          // Rules are selected by hostname. A same-document Messenger route
          // change during the async storage read must not discard valid CSS.
          let sameOrigin = false;
          try { sameOrigin = new URL(doc.URL).origin === new URL(data.url).origin; } catch (_) {}
          if (!sameOrigin) {
            announce("location");
            return;
          }
        }
        if (data.reset) clearState();
        const current = ensureState(doc);
        current.css = typeof data.css === "string" ? data.css : "";
        current.sync();
        const expected = current.css.trim();
        const nativeCss = current.native?.textContent || "";
        const injectedCss = current.style?.textContent || "";
        const applied =
          !expected ||
          nativeCss.includes(expected) ||
          (!!current.style?.isConnected && injectedCss.includes(expected));
        sendAsyncMessage(channel + ":ack", {
          url: data.url,
          sequence: data.sequence,
          windowId,
          applied,
          expectedLength: expected.length,
          injectedLength: injectedCss.length,
          nativeLength: nativeCss.length,
          documentURL: doc.URL,
        });
      } catch (_) {}
    };

    const onProbe = message => {
      const data = message.data || {};
      if (data.clear) {
        clearState();
        return;
      }
      if (data.reset) clearState();
      announce(data.reset ? "repair" : "probe");
    };
    const onDocument = () => announce("document");

    addMessageListener(channel + ":apply", onApply);
    addMessageListener(channel + ":probe", onProbe);
    addEventListener("DOMContentLoaded", onDocument, true);
    addEventListener("pageshow", onDocument, true);

    const bridge = {
      channel,
      teardown() {
        try { removeMessageListener(channel + ":apply", onApply); } catch (_) {}
        try { removeMessageListener(channel + ":probe", onProbe); } catch (_) {}
        try { removeEventListener("DOMContentLoaded", onDocument, true); } catch (_) {}
        try { removeEventListener("pageshow", onDocument, true); } catch (_) {}
        clearState();
        if (bridgeGlobal.__zentralZenCSSBridge === bridge)
          bridgeGlobal.__zentralZenCSSBridge = null;
      },
    };
    this.__zentralZenCSSChannel = channel;
    this.__zentralZenCSSBridge = bridge;
    announce("install");
  })();`;
    const ZEN_CSS_FRAME_URI =
      "data:application/javascript;charset=utf-8," +
      encodeURIComponent(ZEN_CSS_FRAME_SOURCE);
    const zenCssBrowsers = new WeakMap();
    const zenCssUpdateVersions = new WeakMap();
    const zenCssFirstLoads = new WeakMap();
    let zenCssSource = null;
    let zenCssSourcePromise = null;
    let zenCssStoragePromise = null;
    let zenCssRevision = 0;
    let zenCssLifetime = 0;
    let zenCssDisposed = false;
    let zenCssManagement = null;
    let zenCssStorage = null;
    let zenCssExtension = null;
    let zenCssBackend = null;
    let zenCssChangeTimer = null;
    const ZEN_CSS_KEYS = [
      "styles",
      "transparentZenSettings",
      "skipThemingList",
      "skipForceThemingList",
      "fallbackBackgroundList",
      "stylesMapping",
      "userStylesMapping",
    ];

    // `zen.workspace.zentral.post_frame_script_paths` (docs/frame-script-audit.md §D). Default true keeps this bridge
    // exactly as it is on a build that still exposes a message manager; false refuses before a payload is built. It is a
    // second door, not a replacement for the capability check: both must say yes.
    const FRAME_SCRIPT_PATHS_PREF =
      "zen.workspace.zentral.post_frame_script_paths";
    function frameScriptPathsEnabled() {
      try {
        return (
          ctx.getPref(FRAME_SCRIPT_PATHS_PREF, true) !== false
        );
      } catch (_) {
        return true;
      }
    }

    function zenCssEnabled() {
      return (
        !zenCssDisposed &&
        ctx.getPref(ctx.BGALAZKA_EXT_PREFS.ZEN_INTERNET_PANEL_CSS, false)
      );
    }

    // Invalidating pending work must also invalidate its eventual cache write.
    function invalidateZenCssSource() {
      zenCssRevision++;
      zenCssSource = null;
      zenCssSourcePromise = null;
    }

    function resetZenCssStorage() {
      zenCssLifetime++;
      invalidateZenCssSource();
      zenCssStoragePromise = null;
      if (zenCssBackend)
        zenCssBackend.removeOnChangedListener(
          ZEN_CSS_EXTENSION_ID,
          zenCssStorageChanged,
        );
      zenCssBackend = null;
      zenCssExtension = null;
      zenCssStorage = null;
    }

    function onZenCssExtensionReady(_event, extension) {
      if (extension?.id !== ZEN_CSS_EXTENSION_ID || !zenCssEnabled()) return;
      resetZenCssStorage();
      refreshZenInternetPanelCss();
    }

    function watchZenCssExtension(enabled) {
      if (!enabled) {
        zenCssManagement?.off("ready", onZenCssExtensionReady);
        zenCssManagement = null;
        return;
      }
      if (zenCssManagement) return;
      try {
        // Subscribe before checking the active extension; late startup and
        // add-on reload use the same path, without timers or polling.
        const { Management } = ChromeUtils.importESModule(
          "resource://gre/modules/Extension.sys.mjs",
        );
        Management.on("ready", onZenCssExtensionReady);
        zenCssManagement = Management;
      } catch (error) {
        console.warn(
          "[Zentral] Zen Internet readiness listener unavailable",
          error,
        );
      }
    }

    function zenCssStorageChanged(changes) {
      if (
        !Object.keys(changes || {}).some(
          (key) =>
            ZEN_CSS_KEYS.includes(key) ||
            key.startsWith("transparentZenSettings."),
        )
      )
        return;
      if (!zenCssEnabled()) return;
      invalidateZenCssSource();
      if (zenCssChangeTimer) ctx.clearTimeout(zenCssChangeTimer);
      zenCssChangeTimer = ctx.setTimeout(() => {
        zenCssChangeTimer = null;
        refreshZenInternetPanelCss();
      }, 150);
    }

    async function getZenCssStorage() {
      if (!zenCssEnabled()) return null;
      const { ExtensionParent } = ChromeUtils.importESModule(
        "resource://gre/modules/ExtensionParent.sys.mjs",
      );
      const extension =
        ExtensionParent.GlobalManager.getExtension(ZEN_CSS_EXTENSION_ID);
      if (!extension?.policy?.active || !extension.hasPermission("storage"))
        return null;
      if (zenCssStorage && zenCssExtension === extension) return zenCssStorage;
      if (zenCssBackend) {
        zenCssBackend.removeOnChangedListener(
          ZEN_CSS_EXTENSION_ID,
          zenCssStorageChanged,
        );
        zenCssBackend = null;
      }
      if (zenCssStoragePromise) return zenCssStoragePromise;
      const lifetime = zenCssLifetime;
      const current = () => zenCssEnabled() && lifetime === zenCssLifetime;
      const pending = (async () => {
        const { ExtensionStorageIDB } = ChromeUtils.importESModule(
          "resource://gre/modules/ExtensionStorageIDB.sys.mjs",
        );
        const selected = await ExtensionStorageIDB.selectBackend({ extension });
        if (!current()) return null;
        let storage, backend;
        if (selected.backendEnabled) {
          const db = await ExtensionStorageIDB.open(
            ExtensionStorageIDB.getStoragePrincipal(extension),
            extension.hasPermission("unlimitedStorage"),
          );
          if (!current()) return null;
          storage = { get: (keys) => db.get(keys) };
          backend = ExtensionStorageIDB;
        } else {
          const { ExtensionStorage } = ChromeUtils.importESModule(
            "resource://gre/modules/ExtensionStorage.sys.mjs",
          );
          storage = {
            get: (keys) => ExtensionStorage.get(ZEN_CSS_EXTENSION_ID, keys),
          };
          backend = ExtensionStorage;
        }
        backend.addOnChangedListener(
          ZEN_CSS_EXTENSION_ID,
          zenCssStorageChanged,
        );
        zenCssBackend = backend;
        zenCssExtension = extension;
        zenCssStorage = storage;
        return storage;
      })();
      zenCssStoragePromise = pending;
      try {
        return await pending;
      } finally {
        if (zenCssStoragePromise === pending) zenCssStoragePromise = null;
      }
    }

    async function readZenCssSource() {
      if (!zenCssEnabled()) return null;
      if (
        zenCssSource &&
        Date.now() - zenCssSource.readAt <
          (zenCssSource.styles?.website ? 30000 : 1000)
      )
        return zenCssSource;
      if (zenCssSourcePromise) return zenCssSourcePromise;
      const revision = zenCssRevision;
      const pending = (async () => {
        const storage = await getZenCssStorage();
        if (!storage || revision !== zenCssRevision || !zenCssEnabled())
          return null;
        const values = await storage.get(ZEN_CSS_KEYS);
        if (revision !== zenCssRevision || !zenCssEnabled()) return null;
        zenCssSource = { ...values, readAt: Date.now() };
        return zenCssSource;
      })();
      zenCssSourcePromise = pending;
      try {
        return await pending;
      } finally {
        if (zenCssSourcePromise === pending) zenCssSourcePromise = null;
      }
    }

    function matchZenCssFeatures(host, source) {
      const website = source?.styles?.website;
      if (!website || typeof website !== "object") return null;
      let bestKey = null;
      let bestLength = -1;
      for (const key of Object.keys(website)) {
        const site = key.replace(/\.css$/, "");
        const base = site.replace(/^www\./, "");
        let length = -1;
        if (host === base) length = 100000 + base.length;
        else if (site.startsWith("+")) {
          const domain = site.slice(1);
          if (host === domain || host.endsWith(`.${domain}`))
            length = domain.length;
        } else if (site.startsWith("-")) {
          const domain = site.slice(1).split(".").slice(0, -1).join(".");
          if (domain && host.split(".").slice(0, -1).join(".") === domain)
            length = domain.length;
        } else if (host.endsWith(`.${base}`)) length = base.length;
        if (length > bestLength) {
          bestLength = length;
          bestKey = key;
        }
      }
      if (bestKey) return website[bestKey];
      const mapping = { ...(source.stylesMapping?.mapping || {}) };
      for (const [key, targets] of Object.entries(
        source.userStylesMapping?.mapping || {},
      ))
        mapping[key] = [
          ...(Array.isArray(mapping[key]) ? mapping[key] : []),
          ...(Array.isArray(targets) ? targets : []),
        ];
      for (const [key, targets] of Object.entries(mapping)) {
        if (Array.isArray(targets) && targets.includes(host))
          return website[key] || website[`${key}.css`] || null;
      }
      return null;
    }

    async function buildZenCss(host, source) {
      const settings = source?.transparentZenSettings || {};
      if (settings.enableStyling === false) return "";
      const fallback = (source.fallbackBackgroundList || []).includes(host);
      let features = matchZenCssFeatures(host, source);
      const hasStyle = !!features;
      const skipped = (source.skipThemingList || []).includes(host);
      if (hasStyle && !fallback && !!settings.whitelistStyleMode !== skipped)
        features = null;
      if (!hasStyle && !fallback && settings.forceStyling) {
        const forceListed = (source.skipForceThemingList || []).includes(host);
        if (!!settings.whitelistMode === forceListed)
          features = source.styles?.website?.["example.com.css"] || null;
      }
      if (!features && !fallback) return "";
      const storage = await getZenCssStorage();
      const siteKey = `transparentZenSettings.${host}`;
      const siteSettings = (await storage?.get(siteKey))?.[siteKey] || {};
      let css = "";
      for (const [feature, value] of Object.entries(features || {})) {
        if (typeof value !== "string" || siteSettings[feature] === false)
          continue;
        // A locally stored CSS rule can still request remote images or fonts.
        // Keep this bridge fully offline by omitting resource-bearing features.
        if (/@import\b|url\s*\(|(?:-webkit-)?image-set\s*\(/i.test(value))
          continue;
        const name = feature.toLowerCase();
        if (
          name.includes("transparency") &&
          (settings.disableTransparency || fallback)
        )
          continue;
        if (name.includes("hover") && settings.disableHover) continue;
        if (name.includes("footer") && settings.disableFooter) continue;
        if (
          (name.includes("darkreader") ||
            value.toLowerCase().includes("darkreader")) &&
          settings.disableDarkReader
        )
          continue;
        if (
          host === "youtube.com" &&
          name.includes("transparent overlay chat") &&
          siteSettings.movableLiveChat !== false
        )
          continue;
        css += value + "\n";
      }
      if (fallback) css += "html{background-color:light-dark(#fff,#111);}";
      return css;
    }

    function currentZenCssInnerWindowId(browser) {
      try {
        return (
          Number(
            browser?.browsingContext?.currentWindowGlobal?.innerWindowId,
          ) || 0
        );
      } catch (_) {
        return 0;
      }
    }

    function cleanZenCssUrl(value) {
      return String(value || "").split("#")[0];
    }

    function disposeZenCssRecord(browser, { clearContent = false } = {}) {
      const record = zenCssBrowsers.get(browser);
      if (!record) return;
      ctx.cancelPanelRetry(record);
      if (record.readyTimer) ctx.clearTimeout(record.readyTimer);
      if (clearContent) {
        try {
          record.manager.sendAsyncMessage(`${ZEN_CSS_CHANNEL}:probe`, {
            clear: true,
          });
        } catch (_) {}
      }
      try {
        record.manager.removeMessageListener(
          `${ZEN_CSS_CHANNEL}:ready`,
          record.onReady,
        );
      } catch (_) {}
      try {
        record.manager.removeMessageListener(
          `${ZEN_CSS_CHANNEL}:ack`,
          record.onAck,
        );
      } catch (_) {}
      try {
        record.manager.removeDelayedFrameScript(ZEN_CSS_FRAME_URI);
      } catch (_) {}
      zenCssBrowsers.delete(browser);
    }

    function ensureZenCssBridge(browser, { replace = false } = {}) {
      if (!browser?.isConnected) return null;
      if (!frameScriptPathsEnabled()) return null;
      let manager;
      try {
        manager = browser.messageManager;
      } catch (_) {
        return null;
      }
      if (!manager?.loadFrameScript || !manager?.sendAsyncMessage) return null;

      let record = zenCssBrowsers.get(browser);
      if (record && (replace || record.manager !== manager)) {
        disposeZenCssRecord(browser, { clearContent: replace });
        record = null;
      }
      if (record) return record;

      record = {
        manager,
        sequence: 0,
        acknowledged: false,
        ackWindowId: 0,
        expectedCssLength: 0,
        applied: false,
        url: "",
      };

      record.onReady = (message) => {
        if (zenCssBrowsers.get(browser) !== record || !browser.isConnected)
          return;
        const windowId = Number(message.data?.windowId) || 0,
          url = String(message.data?.url || "");
        if (!windowId || !/^https?:/i.test(url)) return;
        const contextId = Number(message.data?.contextId) || 0;
        if (contextId && contextId !== Number(browser.browsingContext?.id))
          return;
        record.lastReadyAt = Date.now();
        if (record.readyTimer) ctx.clearTimeout(record.readyTimer);
        let attempt = 0;
        const deliver = () => {
          record.readyTimer = null;
          if (zenCssBrowsers.get(browser) !== record || !browser.isConnected)
            return;
          if (currentZenCssInnerWindowId(browser) !== windowId) {
            const delays = [50, 150, 500, 1500, 4000];
            if (attempt < delays.length)
              record.readyTimer = ctx.setTimeout(deliver, delays[attempt++]);
            return;
          }
          updateZenCssBrowser(browser, {
            targetUrl: url,
            targetWindowId: windowId,
          });
        };
        deliver();
      };

      record.onAck = (message) => {
        // 12.1b: every one of these returns used to be silent, so "the panel is not styled" could mean six different
        // things. The reason is now kept on the record (one short string, overwritten) and published by
        // `zenCssDebugState()`. Nothing about the accept path changed.
        const reject = (reason) => {
          record.lastReject = reason;
          return undefined;
        };
        if (zenCssBrowsers.get(browser) !== record) return reject("stale-record");
        if (message.data?.sequence !== record.sequence) return reject("sequence");
        if (cleanZenCssUrl(message.data?.url) !== cleanZenCssUrl(record.url))
          return reject("url");
        const liveWindowId = currentZenCssInnerWindowId(browser);
        const ackWindowId = Number(message.data?.windowId) || 0;
        if (!liveWindowId || !ackWindowId) return reject("window-id-missing");
        if (liveWindowId !== ackWindowId) return reject("window-id-stale");
        if (message.data?.applied !== true) return reject("not-applied");
        const expectedLength = Number(message.data?.expectedLength) || 0;
        if (expectedLength !== record.expectedCssLength) return reject("length");
        record.ackWindowId = ackWindowId;
        record.applied = true;
        record.acknowledged = true;
        record.lastAckAt = Date.now();
        record.lastReject = "";
        ctx.cancelPanelRetry(record);
        if (record.readyTimer) ctx.clearTimeout(record.readyTimer);
      };

      manager.addMessageListener(`${ZEN_CSS_CHANNEL}:ready`, record.onReady);
      manager.addMessageListener(`${ZEN_CSS_CHANNEL}:ack`, record.onAck);
      zenCssBrowsers.set(browser, record);
      try {
        // The frame script replaces any older Zentral bridge living in this
        // content process, even one from a previous hot-reloaded mod instance.
        manager.loadFrameScript(ZEN_CSS_FRAME_URI, true, true);
      } catch (error) {
        // 12.1b: this is the step a console probe could not see. Keep the failure on the record before disposing it,
        // so `zenCssDebugState()` can say "loadFrameScript threw" instead of the module looking simply absent.
        lastZenCssBridgeError = {
          at: Date.now(),
          url: record.url || "",
          message: String(error?.message || error).slice(0, 240),
        };
        disposeZenCssRecord(browser);
        console.warn(
          "[BgalazkaExtension] Could not install Zen Internet CSS bridge:",
          error,
        );
        return null;
      }
      return record;
    }

    function sendZenCss(
      browser,
      css,
      url,
      { reset = false, targetWindowId = 0 } = {},
    ) {
      if (!browser?.isConnected || !/^https?:/i.test(url)) return;
      const windowId = targetWindowId || currentZenCssInnerWindowId(browser);
      if (!windowId) return;
      const record = ensureZenCssBridge(browser);
      if (!record) return;
      const sequence = ++record.sequence;
      record.url = url;
      record.acknowledged = false;
      record.ackWindowId = 0;
      record.applied = false;
      record.expectedCssLength = String(css || "").trim().length;
      ctx.cancelPanelRetry(record);
      if (record.readyTimer) ctx.clearTimeout(record.readyTimer);

      const payload = { css, url, sequence, reset, windowId };
      ctx.retryPanelTask(record, () => {
        if (
          !browser.isConnected ||
          zenCssBrowsers.get(browser) !== record ||
          record.sequence !== sequence ||
          record.acknowledged ||
          currentZenCssInnerWindowId(browser) !== windowId
        )
          return true;
        try {
          record.manager.sendAsyncMessage(`${ZEN_CSS_CHANNEL}:apply`, payload);
        } catch (_) {
          return true;
        }
        return false;
      });
    }

    async function updateZenCssBrowser(
      browser,
      { reset = false, targetUrl = null, targetWindowId = 0 } = {},
    ) {
      if (!browser?.isConnected) return;
      const windowId = targetWindowId || currentZenCssInnerWindowId(browser);
      if (!windowId) {
        ensureZenCssBridge(browser);
        return;
      }
      const url = targetUrl || browser.currentURI?.spec || "";
      if (!/^https?:/i.test(url)) return;
      const version = (zenCssUpdateVersions.get(browser) || 0) + 1;
      zenCssUpdateVersions.set(browser, version);
      if (!zenCssEnabled()) {
        sendZenCss(browser, "", url, { reset, targetWindowId: windowId });
        return;
      }
      const revision = zenCssRevision;
      try {
        const source = await readZenCssSource();
        // Not ready is not an empty theme. The extension-ready event retries.
        if (!source || revision !== zenCssRevision) return;
        const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
        const css = await buildZenCss(host, source);
        if (
          browser.isConnected &&
          currentZenCssInnerWindowId(browser) === windowId &&
          zenCssUpdateVersions.get(browser) === version &&
          zenCssRevision === revision &&
          zenCssEnabled()
        )
          sendZenCss(browser, css, url, {
            reset,
            targetWindowId: windowId,
          });
      } catch (error) {
        console.warn(
          "[BgalazkaExtension] Zen Internet CSS read failed:",
          error,
        );
      }
    }

    let lastZenCssBridgeError = null;

    function zenCssBrowserHealthy(browser) {
      if (!browser?.isConnected) return true;
      const windowId = currentZenCssInnerWindowId(browser);
      if (!windowId) return false;
      const record = zenCssBrowsers.get(browser);
      return !!(
        record &&
        record.manager === browser.messageManager &&
        record.acknowledged &&
        record.applied &&
        record.ackWindowId === windowId
      );
    }

    // The message channel this instance uses. Read-only, like the frame URI, and only for measurement.
    function zenCssChannel() {
      return ZEN_CSS_CHANNEL;
    }

    // The frame script URI the bridge would install. Published so a probe can ask the browser to install exactly what
    // the module installs, instead of a stand-in that might succeed where the real one fails.
    function zenCssFrameURI() {
      try {
        return ctx.ZEN_CSS_FRAME_URI || ZEN_CSS_FRAME_URI || null;
      } catch (_) {
        return null;
      }
    }

    // One plain object per panel browser: what the parent believes about its bridge. Every field is a copy, so a probe
    // cannot corrupt a live record by reading it, and a field that is absent is absent rather than guessed.
    function zenCssDebugState() {
      const rows = [];
      for (const browser of getAllAppBrowsers()) {
        let url = "";
        try {
          url = String(browser.currentURI?.spec || "").slice(0, 80);
        } catch (_) {}
        const record = zenCssBrowsers.get(browser) || null;
        rows.push({
          url,
          connected: !!browser.isConnected,
          hasManager: (() => {
            try {
              return !!browser.messageManager;
            } catch (_) {
              return false;
            }
          })(),
          hasRecord: !!record,
          managerMatches: !!record && record.manager === browser.messageManager,
          acknowledged: record ? !!record.acknowledged : false,
          applied: record ? !!record.applied : false,
          ackWindowId: record ? record.ackWindowId || 0 : 0,
          liveWindowId: currentZenCssInnerWindowId(browser),
          sequence: record ? record.sequence : 0,
          expectedCssLength: record ? record.expectedCssLength : 0,
          lastAckAt: record ? record.lastAckAt || 0 : 0,
          lastReadyAt: record ? record.lastReadyAt || 0 : 0,
          lastReject: record ? String(record.lastReject || "") : "",
        });
      }
      return {
        enabled: zenCssEnabled(),
        frameScriptPaths: frameScriptPathsEnabled(),
        lastInstallError: lastZenCssBridgeError,
        panels: rows,
      };
    }

    function requestZenCssDocument(browser, { reset = false } = {}) {
      if (!browser?.isConnected || !zenCssEnabled()) return;
      const record = ensureZenCssBridge(browser, { replace: reset });
      if (!record) return;
      const sendProbe = () => {
        if (!browser.isConnected || zenCssBrowsers.get(browser) !== record)
          return;
        try {
          record.manager.sendAsyncMessage(`${ZEN_CSS_CHANNEL}:probe`, {
            reset,
          });
        } catch (_) {}
      };
      // loadFrameScript announces on install. Probe once after it has had a
      // chance to register, covering content-process scheduling differences.
      if (!reset) sendProbe();
      else ctx.setTimeout(sendProbe, 40);
    }

    function repairZenInternetPanelCss(
      browsers = getAllAppBrowsers(),
      force = false,
    ) {
      if (!zenCssEnabled()) return;
      if (force) invalidateZenCssSource();
      for (const browser of browsers) {
        if (!browser?.isConnected) continue;
        attachZenInternetPanelBrowser(browser);
        if (force || !zenCssBrowserHealthy(browser))
          requestZenCssDocument(browser, { reset: force });
      }
    }

    function repairVisiblePanelPresentation(forceZenCss = false) {
      const visible = getAllAppBrowsers().filter(
        (browser) => browser?.isConnected && browser.style.display !== "none",
      );
      if (!visible.length) return;
      ctx.syncAppPanelBrowserActivity(visible);
      if (forceZenCss) {
        // Treat the button as an explicit FrameLoader/remoteness recovery, not
        // merely a CSS resend. Reinstall every visible browser's bridge on the
        // message manager that exists RIGHT NOW.
        invalidateZenCssSource();
        for (const browser of visible) {
          attachZenInternetPanelBrowser(browser);
          requestZenCssDocument(browser, { reset: true });
        }
      }
      requestAnimationFrame(() => ctx.syncAppPanelBrowserActivity(visible));
      ctx.setTimeout(() => {
        const stillVisible = visible.filter(
          (browser) => browser?.isConnected && browser.style.display !== "none",
        );
        ctx.syncAppPanelBrowserActivity(stillVisible);
        if (forceZenCss) {
          // If a remoteness swap landed just after the click, the event handler
          // above normally reinstalls the bridge. This one verification pass
          // only handles a transition that raced the button itself.
          for (const browser of stillVisible)
            if (!zenCssBrowserHealthy(browser))
              requestZenCssDocument(browser, { reset: true });
        }
      }, 180);
    }

    // Kept as compatibility wrappers because navigation hooks elsewhere in this
    // extension already call these names. They are now event-driven probes, not
    // multi-second retry schedulers.
    function cancelZenCssFirstLoad(browser) {
      const pending = zenCssFirstLoads.get(browser);
      if (!pending) return;
      for (const timer of pending.timers || []) ctx.clearTimeout(timer);
      zenCssFirstLoads.delete(browser);
    }

    function scheduleZenCssFirstLoad(browser) {
      if (!zenCssEnabled() || !browser?.isConnected) return;
      attachZenInternetPanelBrowser(browser);
      requestZenCssDocument(browser);
    }

    function detachZenInternetPanelBrowser(
      browser,
      { clearContent = false } = {},
    ) {
      if (!browser) return;
      zenCssUpdateVersions.set(
        browser,
        (zenCssUpdateVersions.get(browser) || 0) + 1,
      );
      cancelZenCssFirstLoad(browser);
      const onRemoteness = browser._bgalazkaZenCssRemotenessHandler;
      if (onRemoteness) {
        try {
          browser.removeEventListener(
            "DidChangeBrowserRemoteness",
            onRemoteness,
          );
        } catch (_) {}
        browser.removeEventListener("XULFrameLoaderCreated", onRemoteness);
        delete browser._bgalazkaZenCssRemotenessHandler;
      }
      disposeZenCssRecord(browser, { clearContent });
      delete browser._bgalazkaZenCssOnLoad;
    }

    function attachZenInternetPanelBrowser(browser) {
      if (!browser?.isConnected) return;
      if (!browser._bgalazkaZenCssRemotenessHandler) {
        // Firefox can keep the same <browser> element while replacing its
        // FrameLoader/message-manager endpoint. Delayed frame scripts are not a
        // reliable substitute for explicitly reinstalling our bridge after that
        // remoteness transition. Mozilla's own ContentPage helper does the same.
        const onRemoteness = () => {
          if (!browser.isConnected || !zenCssEnabled()) return;
          // Invalidate any async CSS build that targeted the old WindowGlobal.
          zenCssUpdateVersions.set(
            browser,
            (zenCssUpdateVersions.get(browser) || 0) + 1,
          );
          // Rebuild against the browser's NEW message manager/frame loader.
          // reset=true also clears any stale content-side observer/style state.
          requestZenCssDocument(browser, { reset: true });
        };
        browser._bgalazkaZenCssRemotenessHandler = onRemoteness;
        browser.addEventListener("DidChangeBrowserRemoteness", onRemoteness);
        browser.addEventListener("XULFrameLoaderCreated", onRemoteness);
      }
      browser._bgalazkaZenCssOnLoad = true;
      ensureZenCssBridge(browser);
    }

    function refreshZenInternetPanelCss() {
      for (const browser of getAllAppBrowsers()) {
        if (!browser?.isConnected) continue;
        if (!zenCssEnabled()) {
          const record = zenCssBrowsers.get(browser);
          if (record) {
            try {
              record.manager.sendAsyncMessage(`${ZEN_CSS_CHANNEL}:probe`, {
                clear: true,
              });
            } catch (_) {}
          }
          continue;
        }
        attachZenInternetPanelBrowser(browser);
        const windowId = currentZenCssInnerWindowId(browser);
        if (windowId)
          updateZenCssBrowser(browser, {
            targetUrl: browser.currentURI?.spec || "",
            targetWindowId: windowId,
          });
        else requestZenCssDocument(browser);
      }
    }

    function setZenInternetPanelCssEnabled(enabled) {
      if (zenCssDisposed) return;
      watchZenCssExtension(enabled);
      resetZenCssStorage();
      if (enabled) {
        refreshZenInternetPanelCss();
        return;
      }
      for (const browser of getAllAppBrowsers()) {
        cancelZenCssFirstLoad(browser);
        const record = zenCssBrowsers.get(browser);
        if (record) {
          try {
            record.manager.sendAsyncMessage(`${ZEN_CSS_CHANNEL}:probe`, {
              clear: true,
            });
          } catch (_) {}
        }
        detachZenInternetPanelBrowser(browser);
      }
      if (zenCssChangeTimer) {
        ctx.clearTimeout(zenCssChangeTimer);
        zenCssChangeTimer = null;
      }
    }

    ctx.registerCleanup(() => {
      zenCssDisposed = true;
      watchZenCssExtension(false);
      resetZenCssStorage();
      if (zenCssChangeTimer) ctx.clearTimeout(zenCssChangeTimer);
      for (const browser of getAllAppBrowsers()) {
        cancelZenCssFirstLoad(browser);
        detachZenInternetPanelBrowser(browser, { clearContent: true });
      }
    });
    if (zenCssEnabled()) {
      watchZenCssExtension(true);
      refreshZenInternetPanelCss();
    }
  });
})();
