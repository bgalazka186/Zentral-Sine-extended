/*
 * ZENTRAL FILE GUIDE - extension/panels/browsers/ZentralBrowserIntegrations.uc.js
 *
 * Purpose: Owns containers/mobile user agent, add-on real-tab host records/folder, browser adoption/removal
 *   and docshell/render activity policy.
 * Interaction / execution: Required panel part resumed by ZentralPanels; wraps Apps browser
 *   creation/unload, collaborates with CornerPanels, PanelStyles and SecondaryViews. Container-service
 *   fallback is intentional.
 * Ownership / failure: Tracks host records until native tab removal succeeds; failed removal must retain
 *   ownership and restore the browser. Native tabbrowser guards (getBrowserContainer, getPanel, discardBrowser,
 *   _endRemoveTab, capture TabClose) prevent native teardown from walking 3 parentNode hops into #zen-app-panel-root.
 *   Visible rendering is separate from loaded-page notification/audio activity. Cleanup registers with ctx.
 * Registration: browser-integrations
 * Loaded/created by: loader/ZentralCatalog.js
 * Published lazy ctx API: ADDON_HOST_FOLDER_LABEL; MOBILE_UA_STRING; addonHostByAppId; addonHostByTab;
 *   addonHostFolder; applyPanelContainerLoadContext; callGetOrCreateWithAddonHostBrowser;
 *   ensureMobileUaMenuItem; ensurePanelPrivacyMenuItems; findAddonHostFolder; getMobileUaAppIds;
 *   getPanelContainerAssignments; getPanelUserContextId; isAddonTabIdBridgeEnabled; isMobileUaApp;
 *   keepAddonHostFolderCollapsed; removeAddonHostRecord; removeEmptyAddonHostFolder; saveMobileUaAppIds;
 *   savePanelContainerAssignments; setAddonTabIdBridgeEnabled; syncAddonHostBrowserActivity;
 *   syncAppPanelBrowserActivity; unloadPanelBrowsersForAddonBridge; updateAddonHostInspection
 * Shared ctx symbols used: BGALAZKA_EXT_PREFS; clearTimeout; essentialPanels; getAllAppBrowsers; getPref;
 *   reconcileFeaturePreferences; recreateLoadedPanels; registerCleanup; retryPanelTask; safeCall;
 *   saveEssentialSettings; setTimeout
 * Cross-file calls / ctx suppliers: extension/panels/corner-tiles/ZentralCornerPanels.uc.js -> ctx.essentialPanels,
 *   ctx.saveEssentialSettings; extension/panels/styling/ZentralPanelStyles.uc.js -> ctx.getAllAppBrowsers; extension/panels/ZentralPanels.uc.js
 *   -> ctx.BGALAZKA_EXT_PREFS, ctx.clearTimeout, ctx.getPref, ctx.registerCleanup, ctx.safeCall,
 *   ctx.setTimeout
 * Literal DOM event subscriptions: TabBrowserDiscarded; TabClose; TabSelect; command; dragover;
 *   popupshowing
 *
 * Activity boundary: only browsers currently inside the main slider or Super panel are mutated.
 *   Computed visibility/rectangles exclude hidden shells; notifications may stay active with painting off.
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
  // G6: the notification/preload branch must not reactivate a hidden panel while Game Mode is paused.
  const automaticWakeBlocked = () => Boolean(
    (ZentralRuntime || window.__zentralStandaloneRuntime)?.performance?.isPaused?.() ||
    window.ZentralBoost?.gameModeState?.().on,
  );
  // Feature: browser-integrations. Imports and exports are listed in ARCHITECTURE.md.
  // Preparation publishes functions; activation preserves the baseline initialization order.
  ZentralRuntime.registerPart("browser-integrations", function* (ctx) {
    Object.defineProperties(ctx, {
      ADDON_HOST_FOLDER_LABEL: {
        configurable: true,
        get: () => ADDON_HOST_FOLDER_LABEL,
      },
      MOBILE_UA_STRING: { configurable: true, get: () => MOBILE_UA_STRING },
      toggleMobileUaApp: { configurable: true, get: () => toggleMobileUaApp },
      addonHostByAppId: { configurable: true, get: () => addonHostByAppId },
      addonHostByTab: { configurable: true, get: () => addonHostByTab },
      addonHostFolder: {
        configurable: true,
        get: () => addonHostFolder,
        set: (value) => {
          addonHostFolder = value;
        },
      },
      applyPanelContainerLoadContext: {
        configurable: true,
        get: () => applyPanelContainerLoadContext,
      },
      callGetOrCreateWithAddonHostBrowser: {
        configurable: true,
        get: () => callGetOrCreateWithAddonHostBrowser,
      },
      ensureMobileUaMenuItem: {
        configurable: true,
        get: () => ensureMobileUaMenuItem,
      },
      ensurePanelPrivacyMenuItems: {
        configurable: true,
        get: () => ensurePanelPrivacyMenuItems,
      },
      findAddonHostFolder: {
        configurable: true,
        get: () => findAddonHostFolder,
      },
      getMobileUaAppIds: { configurable: true, get: () => getMobileUaAppIds },
      getPanelContainerAssignments: {
        configurable: true,
        get: () => getPanelContainerAssignments,
      },
      getPanelUserContextId: {
        configurable: true,
        get: () => getPanelUserContextId,
      },
      isAddonTabIdBridgeEnabled: {
        configurable: true,
        get: () => isAddonTabIdBridgeEnabled,
      },
      isMobileUaApp: { configurable: true, get: () => isMobileUaApp },
      keepAddonHostFolderCollapsed: {
        configurable: true,
        get: () => keepAddonHostFolderCollapsed,
      },
      removeAddonHostRecord: {
        configurable: true,
        get: () => removeAddonHostRecord,
      },
      removeEmptyAddonHostFolder: {
        configurable: true,
        get: () => removeEmptyAddonHostFolder,
      },
      saveMobileUaAppIds: { configurable: true, get: () => saveMobileUaAppIds },
      savePanelContainerAssignments: {
        configurable: true,
        get: () => savePanelContainerAssignments,
      },
      setAddonTabIdBridgeEnabled: {
        configurable: true,
        get: () => setAddonTabIdBridgeEnabled,
      },
      syncAddonHostBrowserActivity: {
        configurable: true,
        get: () => syncAddonHostBrowserActivity,
      },
      syncAppPanelBrowserActivity: {
        configurable: true,
        get: () => syncAppPanelBrowserActivity,
      },
      unloadPanelBrowsersForAddonBridge: {
        configurable: true,
        get: () => unloadPanelBrowsersForAddonBridge,
      },
      updateAddonHostInspection: {
        configurable: true,
        get: () => updateAddonHostInspection,
      },
    });
    yield;
    const PANEL_CONTAINERS_PREF =
      "zen.workspace.bgalazka.panel_container_assignments";
    const BASE_ZENTRAL_APPS_PREF = "zen.workspace.apps.sidebar.apps";
    const FIREFOX_CONTAINERS_ENABLED_PREF = "privacy.userContext.enabled";

    let ContextualIdentityService = null;
    let contextualIdentityImportAttempted = false;
    let panelContainerIdentityCache = [];
    let panelContainerIdentityRefreshPromise = null;

    // Zen currently ships Gecko's ContextualIdentityService, but userChrome
    // scripts can run early enough that a direct eager import/clone path is not
    // always dependable. Resolve it lazily and keep profile-file enumeration as
    // an independent fallback. This also avoids making the menu depend on
    // getUserContextLabel(), which can throw when a stale l10n id is present.
    function resolveContextualIdentityService() {
      if (ContextualIdentityService) return ContextualIdentityService;
      if (contextualIdentityImportAttempted) return null;
      contextualIdentityImportAttempted = true;

      // Firefox moved this service to the source-module namespace. Keep the
      // legacy path for older Zen releases before using the profile fallback.
      for (const uri of [
        "moz-src:///toolkit/components/contextualidentity/ContextualIdentityService.sys.mjs",
        "resource://gre/modules/ContextualIdentityService.sys.mjs",
      ]) {
        try {
          ContextualIdentityService = ChromeUtils.importESModule(uri)?.ContextualIdentityService || null;
        } catch (_) {}
        if (!ContextualIdentityService) {
          try {
            const lazy = {};
            ChromeUtils.defineESModuleGetters(lazy, { ContextualIdentityService: uri });
            ContextualIdentityService = lazy.ContextualIdentityService || null;
          } catch (_) {}
        }
        if (ContextualIdentityService) break;
      }

      if (!ContextualIdentityService)
        console.info(
          "[BgalazkaExtension] ContextualIdentityService unavailable; using profile container identities.",
        );

      return ContextualIdentityService;
    }

    // Try once at extension startup, but all callers resolve lazily again.
    resolveContextualIdentityService();

    function normalizeUserContextId(value) {
      const id = Number(value);
      return Number.isInteger(id) && id > 0 ? id : 0;
    }

    function normalizeContainerIdentity(identity) {
      const userContextId = normalizeUserContextId(identity?.userContextId);
      if (!userContextId) return null;
      return {
        userContextId,
        public: identity?.public !== false,
        name: typeof identity?.name === "string" ? identity.name.trim() : "",
        l10nId:
          typeof identity?.l10nId === "string"
            ? identity.l10nId
            : typeof identity?.l10nID === "string"
              ? identity.l10nID
              : "",
        icon: typeof identity?.icon === "string" ? identity.icon : "",
        color: typeof identity?.color === "string" ? identity.color : "",
      };
    }

    function mergeContainerIdentities(...lists) {
      const byId = new Map();
      for (const list of lists) {
        for (const raw of list || []) {
          const identity = normalizeContainerIdentity(raw);
          if (!identity || identity.public === false) continue;
          const old = byId.get(identity.userContextId);
          // Prefer whichever source has more useful human-readable metadata.
          if (
            !old ||
            (!old.name && identity.name) ||
            (!old.l10nId && identity.l10nId)
          ) {
            byId.set(identity.userContextId, { ...old, ...identity });
          }
        }
      }
      return Array.from(byId.values()).sort(
        (a, b) => a.userContextId - b.userContextId,
      );
    }

    function getPanelContainerAssignments() {
      try {
        const raw = Services.prefs.getStringPref(PANEL_CONTAINERS_PREF, "{}");
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          return {};
        }
        const clean = {};
        for (const [appId, rawId] of Object.entries(parsed)) {
          const userContextId = normalizeUserContextId(rawId);
          if (appId && userContextId > 0) clean[appId] = userContextId;
        }
        return clean;
      } catch (_) {
        return {};
      }
    }

    function savePanelContainerAssignments(assignments) {
      try {
        // A damaged value reads as empty; keep a copy before this write replaces it.
        const stored = Services.prefs.getStringPref(PANEL_CONTAINERS_PREF, '');
        if (stored) {
          let readable = false;
          try { const value = JSON.parse(stored); readable = !!value && typeof value === 'object' && !Array.isArray(value); } catch (_) {}
          if (!readable) Services.prefs.setStringPref(PANEL_CONTAINERS_PREF + '.unreadable', stored);
        }
        Services.prefs.setStringPref(
          PANEL_CONTAINERS_PREF,
          JSON.stringify(assignments || {}),
        );
      } catch (e) {
        console.warn(
          "[BgalazkaExtension] Failed to save panel container assignments:",
          e,
        );
      }
    }

    function getPanelUserContextId(appId) {
      if (!appId) return 0;
      const essential = ctx.essentialPanels.get(appId);
      if (essential) return essential.userContextId;
      return normalizeUserContextId(getPanelContainerAssignments()[appId]);
    }

    function setPanelUserContextId(appId, userContextId) {
      if (!appId) return;
      const essential = ctx.essentialPanels.get(appId);
      if (essential) {
        essential.userContextId = normalizeUserContextId(userContextId);
        ctx.saveEssentialSettings(essential);
        ctx.setTimeout(() => ctx.recreateLoadedPanels?.([appId]), 0);
        return;
      }
      const assignments = getPanelContainerAssignments();
      const normalized = normalizeUserContextId(userContextId);
      if (normalized > 0) assignments[appId] = normalized;
      else delete assignments[appId];
      savePanelContainerAssignments(assignments);
    }

    function getStoredZentralApp(appId) {
      if (!appId) return null;
      if (ctx.essentialPanels.has(appId))
        return ctx.essentialPanels.get(appId).app;
      try {
        const raw = Services.prefs.getStringPref(BASE_ZENTRAL_APPS_PREF, "[]");
        const apps = JSON.parse(raw);
        if (!Array.isArray(apps)) return null;
        return apps.find((app) => app?.id === appId) || null;
      } catch (_) {
        return null;
      }
    }

    function areFirefoxContainersEnabled() {
      try {
        return Services.prefs.getBoolPref(
          FIREFOX_CONTAINERS_ENABLED_PREF,
          false,
        );
      } catch (_) {
        return false;
      }
    }

    function readContainerIdentitiesFromService() {
      const service = resolveContextualIdentityService();
      if (!service) return [];

      // First use the supported service API. In current Firefox/Zen this calls
      // ensureDataReady() internally and returns all public identities.
      try {
        const identities = service.getPublicIdentities?.();
        const normalized = mergeContainerIdentities(identities);
        if (normalized.length) return normalized;
      } catch (e) {
        console.warn(
          "[BgalazkaExtension] ContextualIdentityService public enumeration failed; using Zen-safe fallback:",
          e,
        );
      }

      // Zen-safe fallback: force the service's synchronous profile load, then
      // read the already-parsed identity records. This avoids Cu.cloneInto()
      // and localization paths entirely while still using Gecko's own data.
      try {
        service.ensureDataReady?.();
        if (Array.isArray(service._identities)) {
          return mergeContainerIdentities(
            service._identities.filter((identity) => identity?.public === true),
          );
        }
      } catch (e) {
        console.warn(
          "[BgalazkaExtension] ContextualIdentityService internal enumeration failed:",
          e,
        );
      }

      return [];
    }

    async function readContainerIdentitiesFromProfile() {
      try {
        if (typeof IOUtils === "undefined") return [];
        const file = Services.dirsvc.get("ProfD", Ci.nsIFile).clone();
        file.append("containers.json");
        if (!file.exists()) return [];

        const bytes = await IOUtils.read(file.path);
        const data = JSON.parse(new TextDecoder().decode(bytes));
        if (!Array.isArray(data?.identities)) return [];
        return mergeContainerIdentities(
          data.identities.filter((identity) => identity?.public === true),
        );
      } catch (e) {
        console.warn(
          "[BgalazkaExtension] Failed to read Zen/Firefox containers.json:",
          e,
        );
        return [];
      }
    }

    function getObservedZenContainerIds() {
      // Last-resort discovery for a partially broken containers.json/service:
      // Zen stores the effective context directly on tabs. Include IDs already
      // in use so a working Zen container never disappears from the menu just
      // because ContextualIdentityService's metadata layer is unhealthy.
      const ids = new Set();
      try {
        for (const tab of window.gZenWorkspaces?.allStoredTabs ?? window.gBrowser?.tabs ?? []) {
          const id = normalizeUserContextId(
            tab?.getAttribute?.("usercontextid"),
          );
          if (id) ids.add(id);
        }
      } catch (_) {}
      return Array.from(ids, (userContextId) => ({
        userContextId,
        public: true,
        name: "",
        l10nId: "",
        icon: "",
        color: "",
      }));
    }

    function getFirefoxContainerState() {
      const serviceIdentities = readContainerIdentitiesFromService();
      panelContainerIdentityCache = mergeContainerIdentities(
        panelContainerIdentityCache,
        serviceIdentities,
        getObservedZenContainerIds(),
      );
      return {
        enabled: areFirefoxContainersEnabled(),
        // Profile-file fallback means an import failure is not fatal in Zen.
        available:
          !!resolveContextualIdentityService() ||
          typeof IOUtils !== "undefined",
        identities: panelContainerIdentityCache,
      };
    }

    async function refreshFirefoxContainerState() {
      if (!panelContainerIdentityRefreshPromise) {
        panelContainerIdentityRefreshPromise = (async () => {
          const serviceIdentities = readContainerIdentitiesFromService();
          const profileIdentities = await readContainerIdentitiesFromProfile();
          panelContainerIdentityCache = mergeContainerIdentities(
            panelContainerIdentityCache,
            serviceIdentities,
            profileIdentities,
            getObservedZenContainerIds(),
          );
          return panelContainerIdentityCache;
        })().finally(() => {
          panelContainerIdentityRefreshPromise = null;
        });
      }

      await panelContainerIdentityRefreshPromise;
      return getFirefoxContainerState();
    }

    // Warm the cache as soon as the extension starts so Zen users normally see
    // their containers immediately on the very first context-menu open.
    refreshFirefoxContainerState().catch((e) =>
      console.warn(
        "[BgalazkaExtension] Initial Firefox/Zen container discovery failed:",
        e,
      ),
    );

    const BUILTIN_CONTAINER_LABELS = Object.freeze({
      "user-context-personal": "Personal",
      "user-context-personal2": "Personal",
      "userContextPersonal.label": "Personal",
      "user-context-work": "Work",
      "user-context-work2": "Work",
      "userContextWork.label": "Work",
      "user-context-banking": "Banking",
      "user-context-banking2": "Banking",
      "userContextBanking.label": "Banking",
      "user-context-shopping": "Shopping",
      "user-context-shopping2": "Shopping",
      "userContextShopping.label": "Shopping",
    });

    function getFirefoxContainerLabel(identity) {
      const userContextId = normalizeUserContextId(identity?.userContextId);
      if (!userContextId) return "Default";

      if (typeof identity?.name === "string" && identity.name.trim()) {
        return identity.name.trim();
      }

      const l10nId =
        typeof identity?.l10nId === "string"
          ? identity.l10nId
          : typeof identity?.l10nID === "string"
            ? identity.l10nID
            : "";
      if (BUILTIN_CONTAINER_LABELS[l10nId]) {
        return BUILTIN_CONTAINER_LABELS[l10nId];
      }

      // Use Gecko localization only as a best-effort enhancement. Zen builds
      // affected by stale contextual-identity Fluent IDs can throw here, so a
      // label failure must never hide an otherwise valid container.
      try {
        const service = resolveContextualIdentityService();
        const localized = service?.getUserContextLabel?.(userContextId);
        if (typeof localized === "string" && localized.trim()) {
          return localized.trim();
        }
      } catch (_) {}

      return `Container ${userContextId}`;
    }

    function getFirefoxContainerById(userContextId, identities = null) {
      const id = normalizeUserContextId(userContextId);
      if (!id) return null;
      const list = identities || getFirefoxContainerState().identities;
      return (
        list.find(
          (identity) => normalizeUserContextId(identity?.userContextId) === id,
        ) || null
      );
    }

    function getPanelContainerMenuLabel(appId, identities = null) {
      const id = getPanelUserContextId(appId);
      if (!id) return "Container: Default";
      const identity = getFirefoxContainerById(id, identities);
      return identity
        ? `Container: ${getFirefoxContainerLabel(identity)}`
        : `Container: Unavailable (#${id})`;
    }

    function getContainerIconUrl(identity) {
      const icon =
        typeof identity?.icon === "string" ? identity.icon.trim() : "";
      return icon ? `resource://usercontext-content/${icon}.svg` : "";
    }

    async function clearPanelCacheAndCookies(appId) {
      const app = getStoredZentralApp(appId);
      if (!app?.url) {
        throw new Error("Unable to resolve this panel's configured URL.");
      }

      const uri = Services.io.newURI(app.url);
      const schemelessSite = Services.eTLD.getSchemelessSite(uri);
      if (!schemelessSite) {
        throw new Error("This panel URL does not have clearable site data.");
      }

      const userContextId = getPanelUserContextId(appId);
      const flags =
        Ci.nsIClearDataService.CLEAR_COOKIES |
        Ci.nsIClearDataService.CLEAR_ALL_CACHES;

      // Stop the live page before clearing so it cannot race the operation and
      // immediately recreate cookies/cache entries while the callback is pending.
      try {
        window.Zentral?.Apps?.closeApp?.(appId);
      } catch (_) {}

      await new Promise((resolve, reject) => {
        Services.clearData.deleteDataFromSite(
          schemelessSite,
          { userContextId },
          true,
          flags,
          {
            onDataDeleted(failedFlags) {
              if (failedFlags) {
                reject(
                  new Error(
                    `Firefox failed to clear data flags 0x${Number(
                      failedFlags,
                    ).toString(16)}.`,
                  ),
                );
              } else {
                resolve();
              }
            },
          },
        );
      });
    }

    async function rebuildPanelContainerSubmenu(
      popup,
      containerMenu,
      containerPopup,
    ) {
      const appId = popup.dataset.activeAppId || "";
      if (!appId) return;

      const selectedId = getPanelUserContextId(appId);

      const renderState = (state) => {
        // The user may have opened the context menu for another app while the
        // async containers.json fallback was running. Never paint stale data.
        if ((popup.dataset.activeAppId || "") !== appId) return;

        containerMenu.setAttribute(
          "label",
          getPanelContainerMenuLabel(appId, state.identities),
        );
        containerPopup.replaceChildren();

        const appendChoice = (label, userContextId, identity = null) => {
          const item = document.createXULElement("menuitem");
          item.classList.add("bgalazka-container-choice");
          item.setAttribute("label", label);
          item.setAttribute("type", "checkbox");
          item.dataset.userContextId = String(userContextId);
          if (selectedId === userContextId)
            item.setAttribute("checked", "true");

          const iconUrl = getContainerIconUrl(identity);
          if (iconUrl) {
            item.classList.add("menuitem-iconic");
            item.setAttribute("image", iconUrl);
          }
          if (identity?.color) {
            item.dataset.identityColor = String(identity.color);
          }

          // If Firefox/Zen has globally disabled contextual identities, leave
          // Default usable but don't pretend a non-default container can work.
          if (userContextId > 0 && !state.enabled) {
            item.setAttribute("disabled", "true");
            item.disabled = true;
          }

          item.addEventListener("command", () => {
            if (item.disabled) return;
            const nextId = normalizeUserContextId(userContextId);
            if (getPanelUserContextId(appId) === nextId) return;
            setPanelUserContextId(appId, nextId);
            containerMenu.setAttribute(
              "label",
              nextId
                ? `Container: ${getFirefoxContainerLabel(identity)}`
                : "Container: Default",
            );

            // Container identity is part of the remote browser's OriginAttributes
            // and cannot be safely hot-swapped. Recreate on next open/preload.
            try {
              // The identity preference observer schedules recreation after this popup closes.
            } catch (_) {}
          });
          containerPopup.appendChild(item);
        };

        appendChoice("Default (no container)", 0, null);

        if (state.identities.length) {
          containerPopup.appendChild(
            document.createXULElement("menuseparator"),
          );
          for (const identity of state.identities) {
            appendChoice(
              getFirefoxContainerLabel(identity),
              normalizeUserContextId(identity.userContextId),
              identity,
            );
          }
        }

        if (!state.enabled) {
          containerPopup.appendChild(
            document.createXULElement("menuseparator"),
          );
          const status = document.createXULElement("menuitem");
          status.classList.add("bgalazka-container-status");
          status.setAttribute(
            "label",
            "Container Tabs are disabled in browser settings",
          );
          status.setAttribute("disabled", "true");
          containerPopup.appendChild(status);
        } else if (!state.identities.length) {
          const status = document.createXULElement("menuitem");
          status.classList.add("bgalazka-container-status");
          status.setAttribute(
            "label",
            state.available
              ? "No Firefox/Zen containers found"
              : "Container service is unavailable",
          );
          status.setAttribute("disabled", "true");
          containerPopup.appendChild(status);
        }

        // Preserve an assignment even if its container was deleted. Showing it
        // explicitly prevents an accidental silent privacy downgrade to Default.
        if (
          selectedId > 0 &&
          !getFirefoxContainerById(selectedId, state.identities)
        ) {
          const stale = document.createXULElement("menuitem");
          stale.classList.add("bgalazka-container-status");
          stale.setAttribute("label", `Unavailable container (#${selectedId})`);
          stale.setAttribute("type", "checkbox");
          stale.setAttribute("checked", "true");
          stale.setAttribute("disabled", "true");
          containerPopup.appendChild(stale);
        }
      };

      // Paint immediately from Gecko's service/cache. If that path is empty,
      // show a transient loading row instead of incorrectly claiming that Zen
      // has no containers while containers.json is still being read.
      const initialState = getFirefoxContainerState();
      if (initialState.identities.length || !initialState.available) {
        renderState(initialState);
      } else {
        containerMenu.setAttribute(
          "label",
          getPanelContainerMenuLabel(appId, initialState.identities),
        );
        containerPopup.replaceChildren();
        const loading = document.createXULElement("menuitem");
        loading.classList.add("bgalazka-container-status");
        loading.setAttribute("label", "Loading Firefox/Zen containers…");
        loading.setAttribute("disabled", "true");
        containerPopup.appendChild(loading);
      }

      // Merge in Zen's profile containers.json asynchronously. This fixes Zen
      // builds where the service's public clone/localization path is broken.
      try {
        const refreshed = await refreshFirefoxContainerState();
        renderState(refreshed);
      } catch (e) {
        console.warn(
          "[BgalazkaExtension] Failed to refresh Firefox/Zen containers:",
          e,
        );
      }
    }

    function ensurePanelPrivacyMenuItems() {
      const popup = document.getElementById("zen-apps-sidebar-tile-context");
      if (!popup) return false;
      const preloadItem = popup.querySelector("#zen-apps-sidebar-preload-item");
      if (!preloadItem) return false;

      let containerMenu = popup.querySelector(
        "#zen-apps-sidebar-container-menu",
      );
      let containerPopup = popup.querySelector(
        "#zen-apps-sidebar-container-popup",
      );
      let clearItem = popup.querySelector(
        "#zen-apps-sidebar-clear-panel-data-item",
      );

      if (!containerMenu) {
        containerMenu = document.createXULElement("menu");
        containerMenu.id = "zen-apps-sidebar-container-menu";
        containerMenu.setAttribute("label", "Container: Default");
        containerMenu.setAttribute(
          "tooltiptext",
          "Choose the Firefox Container used by this app panel",
        );

        containerPopup = document.createXULElement("menupopup");
        containerPopup.id = "zen-apps-sidebar-container-popup";
        containerMenu.appendChild(containerPopup);
        preloadItem.insertAdjacentElement("afterend", containerMenu);
      }

      if (!clearItem) {
        clearItem = document.createXULElement("menuitem");
        clearItem.id = "zen-apps-sidebar-clear-panel-data-item";
        clearItem.setAttribute("label", "Clear Panel Cache & Cookies");
        clearItem.setAttribute(
          "tooltiptext",
          "Clear cookies and caches for this app's site in its selected Firefox Container",
        );
        containerMenu.insertAdjacentElement("afterend", clearItem);
      }

      if (!popup._bgalazkaPanelPrivacyMenuHooked) {
        popup._bgalazkaPanelPrivacyMenuHooked = true;

        const onPopupShowing = (event) => {
          // popupshowing bubbles from the Container submenu too. Rebuilding the
          // submenu while it is itself opening can make XUL close/reopen it, so
          // only handle the top-level app context popup here.
          if (event.target !== popup) return;
          const appId = popup.dataset.activeAppId || "";
          const menu = popup.querySelector("#zen-apps-sidebar-container-menu");
          const sub = popup.querySelector("#zen-apps-sidebar-container-popup");
          const clear = popup.querySelector(
            "#zen-apps-sidebar-clear-panel-data-item",
          );
          if (!menu || !sub || !clear) return;

          menu.hidden = !appId;
          clear.hidden = !appId;
          clear.removeAttribute("disabled");
          clear.disabled = false;
          clear.setAttribute("label", "Clear Panel Cache & Cookies");
          if (!appId) return;

          rebuildPanelContainerSubmenu(popup, menu, sub);
          if (!getStoredZentralApp(appId)?.url) {
            clear.setAttribute("disabled", "true");
            clear.disabled = true;
          }
        };

        const onClearCommand = async (event) => {
          const target = event.target;
          if (target?.id !== "zen-apps-sidebar-clear-panel-data-item") return;
          const appId = popup.dataset.activeAppId || "";
          if (!appId || target.disabled) return;

          target.disabled = true;
          target.setAttribute("disabled", "true");
          target.setAttribute("label", "Clearing Cache & Cookies…");
          try {
            await clearPanelCacheAndCookies(appId);
            target.setAttribute("label", "Cache & Cookies Cleared");
          } catch (e) {
            console.error(
              "[BgalazkaExtension] Failed to clear panel cache/cookies:",
              appId,
              e,
            );
            target.setAttribute("label", "Clear Failed — See Browser Console");
          } finally {
            target.disabled = false;
            target.removeAttribute("disabled");
          }
        };

        popup.addEventListener("popupshowing", onPopupShowing);
        popup.addEventListener("command", onClearCommand);
        ctx.registerCleanup(() => {
          try {
            popup.removeEventListener("popupshowing", onPopupShowing);
            popup.removeEventListener("command", onClearCommand);
            delete popup._bgalazkaPanelPrivacyMenuHooked;
            popup.querySelector("#zen-apps-sidebar-container-menu")?.remove();
            popup
              .querySelector("#zen-apps-sidebar-clear-panel-data-item")
              ?.remove();
          } catch (_) {}
        });
      }

      return true;
    }

    ctx.retryPanelTask("privacy-menu", () =>
      ctx.safeCall(ensurePanelPrivacyMenuItems, "ensurePanelPrivacyMenuItems"),
    );

    /* ==========================================================================
     * FIREFOX ADD-ON TAB-ID BRIDGE (architecture note 27)
     * --------------------------------------------------------------------------
     * A standalone chrome <browser> is not a gBrowser tab. Firefox WebExtension
     * tab tracking therefore cannot give it the normal tab identity expected by
     * add-ons that use sender.tab.id / browser.tabs.*.
     *
     * The important part is that we do NOT create a dummy tab beside the panel.
     * We create the real tab first, then lend its actual linkedBrowser to the
     * base Zentral getOrCreateAppBrowser() factory. Because the interception is
     * synchronous and scoped to one exact createXULElement("browser") call, the
     * base implementation's PRIVATE appBrowsers Map ends up containing the real
     * tab browser naturally. No Zentral loader/private-field edit is required.
     * ========================================================================== */
    /* @shared:addon-hosts */
    // Also built into the standalone video package (additional/video/standalone/ZentralVideoAddonHosts.js). Anything this
    // block needs from outside it must be provided there too.
    const ADDON_HOST_FOLDER_ID = "bgalazka-zentral-addon-hosts";
    const ADDON_HOST_FOLDER_LABEL = "Zentral Add-on Hosts";
    const addonHostByAppId = new Map();
    const addonHostByTab = new WeakMap();
    // Remember each host browser's original native tab stack even after TabClose
    // drops the live bridge record, so gBrowser.getPanel/getBrowserContainer can
    // never walk 3 parentNode hops from #zen-app-panel-slider to #zen-app-panel-root.
    const addonHostOriginalStackByBrowser = new WeakMap();
    let addonHostFolder = null;
    let addonFolderRepairTimer = null;
    let repairingAddonFolder = false;
    let addonFolderDisposed = false;
    let lastNonAddonHostTab = window.gBrowser?.selectedTab || null;
    let addonBridgeResetting = false;
    let addonHostSelectionGuardsInstalled = false;
    let redirectingAddonHostSelection = false;
    let removeAddonHostSelectionGuards = null;

    function isAddonTabIdBridgeEnabled() {
      return ctx.getPref(ctx.BGALAZKA_EXT_PREFS.ADDON_TAB_ID_BRIDGE, true);
    }

    function isAddonHostFolderVisible() {
      return ctx.getPref(ctx.BGALAZKA_EXT_PREFS.SHOW_ADDON_HOST_FOLDER, false);
    }

    function isHideAddonHostsCtrlTabEnabled() {
      const pref =
        ctx.BGALAZKA_EXT_PREFS?.HIDE_ADDON_HOSTS_CTRL_TAB ||
        "zen.workspace.bgalazka.hide_addon_hosts_ctrl_tab";
      return ctx.getPref(pref, true);
    }

    // Shared, reference-counted Ctrl+Tab filter registry coordinated with Notes
    // (and standalone installs) via Symbol.for("zentral/ctrl-tab-filter/v1").
    // Never mutates gBrowser.tabs or host tab linkedBrowsers, keeping real
    // Firefox WebExtension tabIds 100% intact.
    const CTRL_TAB_FILTER_KEY = Symbol.for("zentral/ctrl-tab-filter/v1");
    function registerCtrlTabFilter(win, id, predicate) {
      if (!win || !id || typeof predicate !== "function") {
        return { prune: () => 0, refresh: () => {}, dispose: () => {} };
      }
      let state = win[CTRL_TAB_FILTER_KEY];
      if (!state) {
        const filters = new Map();
        const undos = [];
        let ctrlTabInstalled = false;
        let advanceInstalled = false;

        const shouldHide = (tab) => {
          if (!tab) return false;
          for (const fn of filters.values()) {
            try {
              if (fn(tab)) return true;
            } catch (_) {}
          }
          return false;
        };

        const readBoolPref = (name, fallback) => {
          try {
            const prefs =
              win.Services?.prefs ||
              (typeof Services !== "undefined" ? Services.prefs : null);
            return prefs?.getBoolPref
              ? prefs.getBoolPref(name, fallback)
              : fallback;
          } catch (_) {
            return fallback;
          }
        };

        const wrapDescriptor = (obj, prop, makeDescriptor) => {
          if (!obj) return false;
          const own = Object.getOwnPropertyDescriptor(obj, prop);
          if (own?.configurable === false) return false;
          let owner = obj;
          let desc = null;
          while (
            owner &&
            !(desc = Object.getOwnPropertyDescriptor(owner, prop))
          ) {
            owner = Object.getPrototypeOf(owner);
          }
          if (!desc) return false;
          const next = makeDescriptor(desc);
          if (!next) return false;
          try {
            Object.defineProperty(obj, prop, next);
          } catch (_) {
            return false;
          }
          undos.push(() => {
            try {
              const cur = Object.getOwnPropertyDescriptor(obj, prop);
              if (next.get && cur?.get !== next.get) return;
              if (next.value && cur?.value !== next.value) return;
              if (own) Object.defineProperty(obj, prop, own);
              else delete obj[prop];
            } catch (_) {}
          });
          return true;
        };

        const ensureInstalled = () => {
          const ct = win.ctrlTab;
          if (ct && !ctrlTabInstalled) {
            ctrlTabInstalled = true;
            wrapDescriptor(ct, "tabList", (desc) => {
              if (typeof desc.get !== "function") return null;
              return {
                configurable: true,
                enumerable: desc.enumerable,
                get() {
                  const raw = desc.get.call(this);
                  return Array.isArray(raw)
                    ? raw.filter((tab) => !shouldHide(tab))
                    : raw;
                },
                set: desc.set,
              };
            });
            for (const methodName of [
              "start",
              "open",
              "setupGUI",
              "updatePreviews",
            ]) {
              wrapDescriptor(ct, methodName, (desc) => {
                if (typeof desc.value !== "function") return null;
                const orig = desc.value;
                return {
                  configurable: true,
                  enumerable: desc.enumerable,
                  writable: true,
                  value: function (...args) {
                    if (Array.isArray(this._tabList)) {
                      this._tabList = this._tabList.filter(
                        (tab) => !shouldHide(tab),
                      );
                    }
                    if (methodName === "open" || methodName === "start") {
                      const rawList = Array.isArray(this.recentlyUsedTabs)
                        ? this.recentlyUsedTabs.filter(
                            (tab) => tab && !tab.hidden && !tab.closing,
                          )
                        : null;
                      const filtered = Array.isArray(this.tabList)
                        ? this.tabList
                        : null;
                      if (
                        filtered &&
                        filtered.length < 2 &&
                        rawList &&
                        rawList.some((tab) => shouldHide(tab))
                      ) {
                        return;
                      }
                    }
                    const out = orig.apply(this, args);
                    if (Array.isArray(this._tabList)) {
                      this._tabList = this._tabList.filter(
                        (tab) => !shouldHide(tab),
                      );
                    }
                    return out;
                  },
                };
              });
            }
            wrapDescriptor(ct, "pick", (desc) => {
              if (typeof desc.value !== "function") return null;
              const orig = desc.value;
              return {
                configurable: true,
                enumerable: desc.enumerable,
                writable: true,
                value: function (aPreview, ...rest) {
                  const targetTab = aPreview?._tab || null;
                  if (targetTab && shouldHide(targetTab)) {
                    if (typeof this.close === "function") this.close();
                    return;
                  }
                  return orig.call(this, aPreview, ...rest);
                },
              };
            });
          }

          const tc = win.gBrowser?.tabContainer;
          if (tc && !advanceInstalled) {
            advanceInstalled = true;
            wrapDescriptor(tc, "advanceSelectedTab", (desc) => {
              if (typeof desc.value !== "function") return null;
              const orig = desc.value;
              return {
                configurable: true,
                enumerable: desc.enumerable,
                writable: true,
                value: function (aDir, aWrap, ...rest) {
                  const dir = Number(aDir);
                  if (!dir || !Number.isFinite(dir) || !filters.size) {
                    return orig.call(this, aDir, aWrap, ...rest);
                  }
                  const rawTabs = Array.from(
                    win.gBrowser?.visibleTabs || win.gBrowser?.tabs || [],
                  );
                  if (!rawTabs.length || !rawTabs.some((tab) => shouldHide(tab))) {
                    return orig.call(this, aDir, aWrap, ...rest);
                  }
                  const current =
                    win.gBrowser?.selectedTab || this.selectedItem || null;
                  const curIdx = rawTabs.indexOf(current);
                  if (curIdx < 0) return orig.call(this, aDir, aWrap, ...rest);
                  const step = dir > 0 ? 1 : -1;
                  const steps = Math.max(1, Math.abs(Math.trunc(dir)));
                  const ignoreEssentials = readBoolPref(
                    "zen.tabs.ctrl-tab.ignore-essential-tabs",
                    false,
                  );
                  const ignorePending = readBoolPref(
                    "zen.tabs.ctrl-tab.ignore-pending-tabs",
                    false,
                  );
                  const isBaseNavigable = (t) =>
                    !!(
                      t &&
                      t.isConnected !== false &&
                      !t.hidden &&
                      !t.closing &&
                      !t.hasAttribute?.("zen-empty-tab") &&
                      !(ignoreEssentials && t.hasAttribute?.("zen-essential")) &&
                      !(
                        ignorePending &&
                        (t.hasAttribute?.("pending") || t.discarded)
                      )
                    );
                  const findNext = (fromIdx, skipHidden) => {
                    let idx = fromIdx;
                    for (let visited = 0; visited < rawTabs.length; visited++) {
                      idx += step;
                      if (idx < 0 || idx >= rawTabs.length) {
                        if (!aWrap) return null;
                        idx = (idx + rawTabs.length) % rawTabs.length;
                      }
                      if (idx === curIdx) return null;
                      const cand = rawTabs[idx];
                      if (!isBaseNavigable(cand)) continue;
                      if (skipHidden && shouldHide(cand)) continue;
                      return { tab: cand, index: idx };
                    }
                    return null;
                  };
                  if (steps === 1) {
                    const immediate = findNext(curIdx, false);
                    if (!immediate) return;
                    if (!shouldHide(immediate.tab)) {
                      return orig.call(this, aDir, aWrap, ...rest);
                    }
                  }
                  let cursor = curIdx;
                  let target = null;
                  for (let s = 0; s < steps; s++) {
                    const next = findNext(cursor, true);
                    if (!next) break;
                    target = next.tab;
                    cursor = next.index;
                  }
                  if (target && target !== current && win.gBrowser) {
                    win.gBrowser.selectedTab = target;
                  }
                },
              };
            });
          }
        };

        const pruneRecentlyUsed = (predicateFn) => {
          const list = win.ctrlTab?.recentlyUsedTabs;
          if (!Array.isArray(list)) return 0;
          let removed = 0;
          for (let i = list.length - 1; i >= 0; i--) {
            let match = false;
            try {
              match = !!predicateFn(list[i]);
            } catch (_) {}
            if (match) {
              list.splice(i, 1);
              removed++;
            }
          }
          return removed;
        };

        state = {
          version: 1,
          filters,
          shouldHide,
          ensureInstalled,
          pruneRecentlyUsed,
          teardownIfEmpty() {
            if (filters.size > 0) return;
            while (undos.length) {
              try {
                undos.pop()();
              } catch (_) {}
            }
            ctrlTabInstalled = false;
            advanceInstalled = false;
            if (win[CTRL_TAB_FILTER_KEY] === state) {
              try {
                delete win[CTRL_TAB_FILTER_KEY];
              } catch (_) {
                win[CTRL_TAB_FILTER_KEY] = undefined;
              }
            }
          },
        };
        win[CTRL_TAB_FILTER_KEY] = state;
      }

      state.filters.set(id, predicate);
      state.ensureInstalled();
      let disposed = false;
      return {
        prune(fn = predicate) {
          return state.pruneRecentlyUsed(fn);
        },
        refresh() {
          state.ensureInstalled();
        },
        dispose() {
          if (disposed) return;
          disposed = true;
          if (state.filters.get(id) === predicate) state.filters.delete(id);
          state.teardownIfEmpty();
        },
      };
    }

    const addonHostCtrlTabFilter = registerCtrlTabFilter(
      window,
      "zentral-addon-hosts",
      (tab) => isHideAddonHostsCtrlTabEnabled() && isAddonHostTab(tab),
    );
    ctx.registerCleanup(() => {
      addonHostCtrlTabFilter.dispose();
    });

    function updateAddonHostInspection() {
      const status = document.getElementById("zs-addon-host-inspection");
      if (!status) return;
      status.hidden = !isAddonHostFolderVisible();
      if (status.hidden) return;
      if (!isAddonTabIdBridgeEnabled()) {
        status.textContent =
          "Real Tab IDs is off. Enable it and open a web panel to create a host tab.";
        return;
      }
      const folder = findAddonHostFolder();
      const hosts = [...addonHostByAppId.values()].filter(
        (record) => record.tab?.isConnected,
      );
      const fallback = document.querySelectorAll(
        'tab[bgalazka-addon-host-fallback="true"]',
      ).length;
      const names = hosts
        .map((record) => getAddonHostAppLabel(record.app))
        .join(", ");
      const folderVisible =
        folder &&
        getComputedStyle(folder).display !== "none" &&
        folder.getBoundingClientRect().height > 0;
      status.textContent =
        !hosts.length && !folder && !fallback
          ? "No host tabs yet. Open a web panel to create one."
          : `${folder ? (folderVisible ? "Folder visible" : "Folder exists but is hidden by the sidebar layout") : fallback ? "Pinned tab fallback (no Zen folder)" : "Folder missing"} · ${hosts.length} active host tab${hosts.length === 1 ? "" : "s"}${names ? `: ${names}` : ""}`;
    }

    function getAddonHostAppLabel(app) {
      return String(
        app?.name || app?.title || app?.label || app?.url || app?.id || "App",
      ).slice(0, 80);
    }

    function findAddonHostFolder() {
      if (
        addonHostFolder?.isConnected &&
        (addonHostFolder.isZenFolder ||
          addonHostFolder.localName === "zen-folder")
      ) {
        return addonHostFolder;
      }
      const existing =
        document.getElementById(ADDON_HOST_FOLDER_ID) ||
        document.querySelector('zen-folder[bgalazka-addon-host-folder="true"]');
      if (
        existing &&
        (existing.isZenFolder || existing.localName === "zen-folder")
      ) {
        addonHostFolder = existing;
        existing.setAttribute("bgalazka-addon-host-folder", "true");
        return existing;
      }
      addonHostFolder = null;
      return null;
    }

    function keepAddonHostFolderCollapsed(folder) {
      if (!folder) return;
      folder.setAttribute("bgalazka-addon-host-folder", "true");
      // Zen applies the initial collapsed state on a zero-delay timer. Reveal
      // the folder's tab list when inspection is enabled, including at startup.
      ctx.setTimeout(() => {
        try {
          if (!folder.isConnected) return;
          folder.collapsed = !isAddonHostFolderVisible();
          if (folder.collapsed) {
            folder.removeAttribute("has-active");
            // Zen's name is relayoutCollapsedFolders (plural) and takes no argument: it re-measures every collapsed
            // folder, deepest first. The singular was never in Zen (1.24.3b and 1.25b both define only the plural),
            // so this call has always been a silent no-op and the folder's margins were left at whatever the
            // previous layout produced. Optional chaining keeps a host without gZenFolders working.
            window.gZenFolders?.relayoutCollapsedFolders?.();
          }
        } catch (_) {}
      }, 0);
    }

    // Coalesce real lifecycle triggers. A failed placement remains hidden and
    // can recover on the next readiness/action event; there is no timed retry loop.
    function scheduleAddonFolderRepair() {
      if (!isAddonTabIdBridgeEnabled() || addonFolderDisposed || repairingAddonFolder ||
          addonFolderRepairTimer !== null || !addonHostByAppId.size) return;
      addonFolderRepairTimer = ctx.setTimeout(() => {
        addonFolderRepairTimer = null;
        if (addonFolderDisposed || !isAddonTabIdBridgeEnabled() || !addonHostByAppId.size) return;
        repairingAddonFolder = true;
        try {
          for (const record of addonHostByAppId.values()) {
            if (!record.tab?.isConnected || record.removing ||
                !record.tab.hasAttribute("bgalazka-addon-host-fallback")) continue;
            if (!putAddonHostTabInFolder(record.tab)) break;
          }
          ensureSafeSelectedTabForAddonHosts();
        } finally { repairingAddonFolder = false; }
      }, 0);
    }
    function repairAddonFolderOnEvent() {
      if (addonFolderDisposed || !isAddonTabIdBridgeEnabled() || !addonHostByAppId.size) return;
      if ([...addonHostByAppId.values()].some(record => record.tab?.isConnected &&
          record.tab.hasAttribute("bgalazka-addon-host-fallback"))) scheduleAddonFolderRepair();
    }
    const addonFolderEvents = ["TabOpen", "TabPinned", "TabGroupCreate", "zen-workspace-switched", "activate"];
    for (const type of addonFolderEvents) window.addEventListener(type, repairAddonFolderOnEvent);
    Promise.resolve(ZentralRuntime.nativeReady).then(repairAddonFolderOnEvent);
    ctx.registerCleanup(() => {
      addonFolderDisposed = true;
      if (addonFolderRepairTimer !== null) ctx.clearTimeout(addonFolderRepairTimer);
      addonFolderRepairTimer = null;
      for (const type of addonFolderEvents) window.removeEventListener(type, repairAddonFolderOnEvent);
    });

    // A host tab for something that is NOT a web panel (the queue's video player, see loader/ZentralMediaPlayer.js). It rides the
    // same machinery as a panel host -- the same collapsed `Zentral Add-on Hosts` folder, the same Ctrl+Tab and selection
    // guards, the same teardown that puts the browser back into its tab before the tab is removed -- so an add-on sees a REAL
    // tab id for the page. What differs is only that nothing opens a panel for it: the record carries `hostOnly`, and the two
    // places that would open or close a panel for a host record skip it. The facade hands out the browser and the tab, never
    // the record. Callers must treat `null` as "no host tab" and carry on with a bare browser.
    const zentralAddonHostsApi = Object.freeze({
      acquire(appId, label) {
        if (addonFolderDisposed || !isAddonTabIdBridgeEnabled()) return null;
        const record = createAddonHostRecord({ id: String(appId), name: String(label || appId), hostOnly: true }, 0);
        if (!record?.browser || !record.tab?.isConnected) return null;
        // Video discovery already skips host TABS; marking the browser too keeps a lent one out of its source list on its own.
        if (!record.browser.hasAttribute("bgalazka-addon-host-browser")) record.browser.setAttribute("bgalazka-addon-host-browser", "true");
        return { browser: record.browser, tab: record.tab };
      },
      // Put the browser back into its tab (where native code expects it) without closing the tab: the player is parked.
      restore(appId) {
        const record = addonHostByAppId.get(String(appId));
        if (!record || record.removing) return false;
        try { restoreAddonHostBrowserToTab(record); return true; } catch (error) {
          console.warn("[Zentral] Could not park the host browser", error);
          return false;
        }
      },
      release(appId) {
        const record = removeAddonHostRecord(String(appId));
        if (!addonHostByAppId.size) removeEmptyAddonHostFolder();
        return !!record && !record.removalFailed;
      },
    });
    window.ZentralAddonHosts = zentralAddonHostsApi;
    ctx.registerCleanup(() => {
      for (const [appId, record] of [...addonHostByAppId]) if (record.app?.hostOnly) removeAddonHostRecord(appId);
      if (window.ZentralAddonHosts === zentralAddonHostsApi) delete window.ZentralAddonHosts;
    });

    function putAddonHostTabInFolder(tab) {
      // 1.25b: a glance tab (Shift+click) is a temporary preview of another tab. Making it a member of a pinned folder
      // would turn a preview into a permanent tab, and pinning one is not a supported operation. The tab-drag code
      // refuses a glance the same way; this path had no guard at all (owner approved adding it).
      if (!tab || !window.gBrowser || tab.hasAttribute?.("zen-glance-tab")) return null;
      // Apply fallback ownership before invoking native code, so failed or late
      // folder creation cannot expose this backing tab as an ordinary pin.
      tab.setAttribute("bgalazka-addon-host-fallback", "true");
      let folder = findAddonHostFolder();

      try {
        if (folder) {
          if (!tab.pinned) gBrowser.pinTab(tab);
          if (tab.group !== folder) folder.addTabs([tab]);
          tab.removeAttribute("bgalazka-addon-host-fallback");
          keepAddonHostFolderCollapsed(folder);
          return folder;
        }

        if (window.gZenFolders?.createFolder) {
          const workspaceId =
            tab.getAttribute?.("zen-workspace-id") ||
            window.gZenWorkspaces?.activeWorkspace ||
            undefined;
          if (!tab.pinned) gBrowser.pinTab(tab);
          folder = window.gZenFolders.createFolder([tab], {
            id: ADDON_HOST_FOLDER_ID,
            label: ADDON_HOST_FOLDER_LABEL,
            renameFolder: false,
            collapsed: true,
            workspaceId,
          });
          if (
            !folder?.isConnected ||
            !(folder.isZenFolder || folder.localName === "zen-folder")
          )
            throw new Error(
              "Zen folder creation did not return a connected folder",
            );
          addonHostFolder = folder;
          tab.removeAttribute("bgalazka-addon-host-fallback");
          keepAddonHostFolderCollapsed(folder);
          return folder;
        }
      } catch (e) {
        console.warn(
          "[BgalazkaExtension] Could not place add-on host tab in Zen folder; falling back to a pinned tab:",
          e,
        );
      }

      // Compatibility fallback for Zen builds where the internal folder API is
      // unavailable/changed. A normal pinned tab still provides the real tabId;
      // CSS compacts the marked tab as much as possible.
      try {
        if (!tab.pinned) gBrowser.pinTab(tab);
        tab.setAttribute("bgalazka-addon-host-fallback", "true");
      } catch (_) {}
      scheduleAddonFolderRepair();
      return null;
    }

    function createAddonHostRecord(app, userContextId) {
      if (!window.gBrowser?.addTab || !installAddonHostSelectionGuards())
        return null;
      const appId = app?.id;
      if (!appId) return null;

      const existing = addonHostByAppId.get(appId);
      if (existing?.tab?.isConnected && existing?.browser) return existing;

      const id = normalizeUserContextId(userContextId);
      const options = {
        skipAnimation: true,
        triggeringPrincipal:
          Services.scriptSecurityManager.getSystemPrincipal(),
      };
      if (id) options.userContextId = id;

      let tab = null;
      try {
        tab = gBrowser.addTab("about:blank", options);
        if (!tab?.linkedBrowser)
          throw new Error("gBrowser.addTab returned no linkedBrowser");

        tab.setAttribute("bgalazka-addon-host", "true");
        tab.setAttribute("data-bgalazka-app-id", String(appId));
        tab.setAttribute(
          "label",
          `Zentral Host · ${getAddonHostAppLabel(app)}`,
        );
        tab._bgalazkaAddonAppId = appId;

        const browser = tab.linkedBrowser;
        browser._bgalazkaAddonHostBrowser = true;
        browser._bgalazkaAddonHostTab = tab;
        browser._bgalazkaAppId = appId;

        // Remember where Firefox originally mounted this linkedBrowser. Zentral
        // will reparent the SAME element into its floating panel. Before a host
        // tab is removed we put it back so gBrowser.removeTab() sees the normal
        // tabbrowser DOM shape and can tear it down safely.
        const originalParent = browser.parentNode;
        const originalNextSibling = browser.nextSibling;
        const record = {
          appId,
          app,
          tab,
          browser,
          originalParent,
          originalNextSibling,
          adoptedByZentral: false,
        };
        addonHostByAppId.set(appId, record);
        addonHostByTab.set(tab, record);
        addonHostOriginalStackByBrowser.set(browser, {
          tab,
          originalParent,
          originalNextSibling,
        });
        record.onProgressReady=()=>{
          if(record.progressRepairTimer)ctx.clearTimeout(record.progressRepairTimer);
          record.progressRepairTimer=ctx.setTimeout(()=>{
            record.progressRepairTimer=null;
            if(addonHostByAppId.get(appId)!==record || record.removing || !browser.isConnected)return;
            try{ensureAddonHostProgress(record);}catch(error){console.warn("[Zentral] Native host progress binding is not ready",error);}
          },0);
        };
        browser.addEventListener("XULFrameLoaderCreated",record.onProgressReady);
        browser._zentralMoveTo = (parent) =>
          moveAddonHostBrowser(record, parent);

        putAddonHostTabInFolder(tab);
        // Folder creation can select its internal placeholder. Do not lend a
        // browser to Zentral until native selection has a safe owner.
        if (!ensureSafeSelectedTabForAddonHosts(tab)) {
          removeAddonHostRecord(appId);
          return null;
        }
        return record;
      } catch (e) {
        console.error(
          "[BgalazkaExtension] Failed to create add-on host tab:",
          e,
        );
        try {
          if (tab?.isConnected) {
            gBrowser.removeTab(tab, {
              animate: false,
              skipPermitUnload: true,
              skipSessionStore: true,
            });
          }
        } catch (_) {}
        return null;
      }
    }

    function isZentralPanelShellNode(node) {
      const id = node?.id;
      return (
        id === "zen-app-panel-root" ||
        id === "zen-app-panel-clip" ||
        id === "zen-app-panel-slider" ||
        id === "bgalazka-super-panel"
      );
    }

    function getHostStackForBrowser(browser) {
      if (!browser) return null;
      const tab = browser._bgalazkaAddonHostTab;
      const live = tab && addonHostByTab.get(tab);
      if (live) return live;
      return addonHostOriginalStackByBrowser.get(browser) || null;
    }

    function resolveSafeBrowserContainer(browser, host) {
      const container = host?.originalParent?.parentNode;
      if (container && !isZentralPanelShellNode(container)) return container;
      const tab = host?.tab || browser?._bgalazkaAddonHostTab;
      const panel = tab?.linkedPanel && document.getElementById(tab.linkedPanel);
      const inner = panel?.querySelector?.(".browserContainer");
      if (inner && !isZentralPanelShellNode(inner)) return inner;
      return null;
    }

    function resolveSafeTabPanel(browser, host) {
      const fromStack = host?.originalParent?.parentNode?.parentNode;
      if (fromStack && !isZentralPanelShellNode(fromStack)) return fromStack;
      const tab = host?.tab || browser?._bgalazkaAddonHostTab;
      const fromLinkedPanel =
        tab?.linkedPanel && document.getElementById(tab.linkedPanel);
      if (fromLinkedPanel && !isZentralPanelShellNode(fromLinkedPanel))
        return fromLinkedPanel;
      return null;
    }

    function evacuateBrowserFromZentralPanel(browser, host = null) {
      if (!browser || !browser.closest?.("#zen-app-panel-root")) return;
      const originalParent = host?.originalParent;
      if (
        originalParent &&
        !isZentralPanelShellNode(originalParent) &&
        !originalParent.closest?.("#zen-app-panel-root")
      ) {
        try {
          originalParent.appendChild(browser);
          return;
        } catch (_) {}
      }
      try {
        browser.remove();
      } catch (_) {}
    }

    function moveAddonHostBrowser(record, parent, before = null) {
      const browser = record.browser;
      if (browser.parentNode === parent) return;
      // State-preserving moves avoid destroying the browser's native progress
      // owner. Older Gecko reconstructs it on insertion; reattach the existing
      // tabbrowser filter to that new owner once, without a polling/retry loop.
      const oldProgress = browser.webProgress;
      const filter = gBrowser._tabFilters?.get(record.tab);
      const sameRoot =
        typeof parent.getRootNode === "function" &&
        typeof browser.getRootNode === "function"
          ? parent.getRootNode() === browser.getRootNode()
          : true;
      if (
        sameRoot &&
        typeof parent.moveBefore === "function" &&
        typeof browser.connectedMoveCallback === "function"
      ) {
        parent.moveBefore(browser, before);
      } else {
        parent.insertBefore(browser, before);
        const progress = browser.webProgress;
        if (filter && progress && progress !== oldProgress)
          progress.addProgressListener(filter, Ci.nsIWebProgress.NOTIFY_ALL);
      }
    }

    function ensureAddonHostProgress(record) {
      const filter=gBrowser._tabFilters?.get(record.tab),progress=record.browser?.webProgress;
      if(filter && progress){
        try{progress.removeProgressListener(filter);}catch(_){}
        progress.addProgressListener(filter,Ci.nsIWebProgress.NOTIFY_ALL);
      }
    }

    function restoreAddonHostBrowserToTab(record) {
      const parent = record?.originalParent;
      if (!record?.browser || !parent?.isConnected)
        throw new Error("Add-on host tab browser stack is unavailable");
      const before =
        record.originalNextSibling?.parentNode === parent
          ? record.originalNextSibling
          : null;
      moveAddonHostBrowser(record, parent, before);
      // A reconnect may retain the element but replace its nsIWebProgress.
      // Native removeTab unconditionally removes its filter from the CURRENT
      // progress owner; restore that exact pair before native teardown.
      ensureAddonHostProgress(record);
    }

    function removeAddonHostRecord(appId, { removeTab = true } = {}) {
      const record = addonHostByAppId.get(appId);
      if (!record) return null;
      record.removalFailed = false;
      const panelParent = record.browser?.parentNode;
      const wasZenActive = record.browser?.zenModeActive;
      record.removing = true;
      try {
        if (removeTab && record.tab?.isConnected) {
          restoreAddonHostBrowserToTab(record);
          record.browser.zenModeActive = false;
          gBrowser.removeTab(record.tab, {
            animate: false,
            skipPermitUnload: true,
            skipSessionStore: true,
          });
          if (record.tab.isConnected)
            throw new Error(
              "Native tab removal left the add-on host connected",
            );
        }
      } catch (error) {
        if (record.tab?.isConnected) {
          record.removalFailed = true;
          try {
            if (
              panelParent?.isConnected &&
              panelParent !== record.originalParent
            )
              moveAddonHostBrowser(record, panelParent);
            record.browser.zenModeActive = wasZenActive;
          } catch (restoreError) {
            console.warn(
              "[Zentral] Could not restore panel after failed host close:",
              restoreError,
            );
          }
          // Keep both lookups and ownership flags. Base closeApp must not remove
          // a browser still owned by a live native tab. A later explicit unload
          // can try again; no automatic retry is scheduled.
          console.warn(
            "[BgalazkaExtension] Failed to remove add-on host tab:",
            error,
          );
          return record;
        }
      } finally {
        record.removing = false;
      }
      if(record.progressRepairTimer)ctx.clearTimeout(record.progressRepairTimer);
      record.browser?.removeEventListener("XULFrameLoaderCreated",record.onProgressReady);
      addonHostByAppId.delete(appId);
      addonHostByTab.delete(record.tab);
      if (record.browser) {
        record.browser.zenModeActive = false;
        record.browser._bgalazkaAddonHostBrowser = false;
        record.browser._bgalazkaAddonHostTab = null;
        delete record.browser._zentralMoveTo;
      }
      return record;
    }

    function removeEmptyAddonHostFolder() {
      const folder = findAddonHostFolder();
      if (!folder || !folder.isConnected || addonHostByAppId.size) return;
      const realTabs = Array.from(
        folder.tabs || folder.querySelectorAll?.("tab") || [],
      ).filter(
        (tab) =>
          tab &&
          tab.isConnected &&
          !tab.closing &&
          !tab.hasAttribute?.("zen-empty-tab"),
      );
      if (realTabs.length) return;
      addonHostFolder = null;
      const hasEmptyPlaceholder = !!(
        folder._emptyTab?.isConnected ||
        folder.emptyTab?.isConnected ||
        folder.querySelector?.("tab[zen-empty-tab]")
      );
      if (!hasEmptyPlaceholder) {
        // ZenFolder.delete() expects an internal empty placeholder tab and can
        // throw in ZenWindowSync when it is already absent.
        try {
          folder.remove?.();
        } catch (_) {}
        return;
      }
      try {
        // Zen's folder owns an internal about:blank placeholder. delete() is the
        // correct API because it cleans that placeholder and folder state too.
        Promise.resolve(folder.delete?.()).catch(() => {});
      } catch (_) {}
    }

    function unloadPanelBrowsersForAddonBridge() {
      const apps = window.Zentral?.Apps;
      if (!apps || addonBridgeResetting) return;
      addonBridgeResetting = true;
      try {
        // Toggling cannot safely retrofit an already-created standalone
        // <browser> into a real tab. Unload each loaded app so its next open goes
        // through the real-tab factory from the beginning.
        const ids = new Set();
        // A host-only record (the video player) is not a panel: close its tab here and let the player fall back to a bare
        // browser on its next open; it must never be handed to the panel recreate list below.
        for (const [appId, record] of [...addonHostByAppId]) if (record.app?.hostOnly) removeAddonHostRecord(appId);
        for (const browser of ctx.getAllAppBrowsers()) {
          if (browser?._bgalazkaAppId && !String(browser._bgalazkaAppId).startsWith("zentral-video-")) ids.add(browser._bgalazkaAppId);
        }
        for (const [appId, record] of addonHostByAppId) if (!record.app?.hostOnly) ids.add(appId);

        if (ctx.recreateLoadedPanels) {
          ctx.recreateLoadedPanels([...ids]);
          return;
        }
        try {
          apps.closePanel?.();
        } catch (_) {}
        for (const appId of ids) {
          try {
            apps.closeApp?.(appId);
          } catch (e) {
            console.warn(
              "[BgalazkaExtension] Failed to unload panel while changing add-on bridge mode:",
              appId,
              e,
            );
          }
        }
      } finally {
        addonBridgeResetting = false;
        if (!isAddonTabIdBridgeEnabled()) removeEmptyAddonHostFolder();
      }
    }

    function syncAddonHostBrowserActivity() {
      syncAppPanelBrowserActivity();
    }

    function panelBrowserVisible(browser) {
      const independent=browser.closest?.("#bgalazka-super-panel") && document.documentElement.getAttribute("bgalazka-super-pin")==="true";
      const root = document.getElementById("zen-app-panel-root");
      if (
        (!independent && (!root?.hasAttribute("open") ||
        root.hasAttribute("closing") ||
        document.documentElement.hasAttribute("bgalazka-hover-panel-hidden") ||
        root.getAttribute("data-insta-peek") === "true")) ||
        browser.style.display === "none" ||
        browser.hasAttribute("hidden")
      )
        return false;
      // An inline-visible browser may still live inside a hidden Triple/Super
      // shell. Do not reactivate that remote document just because another panel is open.
      const style = window.getComputedStyle(browser);
      return (
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        style.visibility !== "collapse" &&
        browser.getClientRects().length > 0
      );
    }

    function syncAppPanelBrowserActivity(browsers = ctx.getAllAppBrowsers()) {
      if (!browsers || typeof browsers[Symbol.iterator] !== "function")
        browsers = ctx.getAllAppBrowsers();
      const panel = document.getElementById("zen-app-panel-slider");
      const secondary = document.getElementById("bgalazka-super-panel");
      for (const browser of browsers) {
        if (!browser?.isConnected) continue;
        // Ownership is the boundary even for explicit/retry caller lists. A
        // restored native tab must never inherit our inactive/layers-off policy.
        if (!panel?.contains(browser) && !secondary?.contains(browser))
          continue;
        try {
          const visible = panelBrowserVisible(browser);
          const essential = ctx.essentialPanels.get(browser._bgalazkaAppId);
          const notifications = !!(
            (essential?.app.preload && essential.tab.isConnected) ||
            window.Zentral?.Apps?.isAppPreloadEnabled?.(browser._bgalazkaAppId)
          );
          const gameModeOn = automaticWakeBlocked();
          const audible = Boolean(
            essential?.tab?.soundPlaying || browser.audioPlaying,
          );
          const host = addonHostByAppId.get(browser._bgalazkaAppId);
          if (host?.adoptedByZentral && host.browser === browser) {
            // The native tab switcher must not override Zentral's policy for
            // a reparented browser. This protection does not require painting.
            browser.zenModeActive =
              visible || (gameModeOn ? audible : notifications);
          }
          // OW-93 (plan B6): a record whose background mode is `throttled` keeps its document ACTIVE only while it is
          // visible. Hidden, it goes inactive and stops painting, so Gecko throttles its timers and animations (that is
          // the 35 % of a core a non-notification page can burn while invisible) while the browser stays loaded — its
          // sockets, title events and badge callbacks keep working. `live` records are exactly as they were, and
          // `asleep-allowed` is about unloading, not about activity, so it takes the same path as `live` here.
          // While Game Mode is active, hidden non-audible panels stay inactive even if `notifications` is true.
          const throttled = essential?.backgroundMode === "throttled";
          const active = gameModeOn
            ? visible || audible
            : throttled
              ? visible
              : visible || notifications;
          if (browser.docShellIsActive !== active)
            browser.docShellIsActive = active;
          // docShellIsActive=true also enables layers. Turn them back off for
          // notification documents: keep sockets/scripts/badge events alive,
          // without compositing an invisible browser. Do not unload or freeze.
          if (browser.isRemoteBrowser && browser.renderLayers !== visible)
            browser.renderLayers = visible;
        } catch (error) {
          console.warn("[Zentral] Panel activity update failed", error);
        }
      }
    }

    function setAddonTabIdBridgeEnabled(enabled) {
      document.documentElement.setAttribute(
        "bgalazka-addon-tab-id-bridge",
        enabled ? "true" : "false",
      );
      ctx.reconcileFeaturePreferences?.();
    }

    function callGetOrCreateWithAddonHostBrowser(
      origGetOrCreateBrowser,
      app,
      userContextId,
    ) {
      if (!isAddonTabIdBridgeEnabled()) {
        return callGetOrCreateWithPanelUserContext(
          origGetOrCreateBrowser,
          app,
          userContextId,
        );
      }

      // If this app already has a bridge record, the base private Map should
      // return that same connected browser without creating anything new.
      const existing = addonHostByAppId.get(app?.id);
      if (existing?.browser?.isConnected && existing.adoptedByZentral) {
        return callGetOrCreateWithPanelUserContext(
          origGetOrCreateBrowser,
          app,
          userContextId,
        );
      }

      const record = createAddonHostRecord(app, userContextId);
      if (!record) {
        // Fail open: Zentral still works even if Zen's tab/folder internals have
        // changed. Only add-on tab-ID compatibility is lost for this instance.
        return callGetOrCreateWithPanelUserContext(
          origGetOrCreateBrowser,
          app,
          userContextId,
        );
      }

      const nativeCreateXULElement = document.createXULElement;
      let intercepted = false;
      try {
        document.createXULElement = function (name, options) {
          if (!intercepted && String(name).toLowerCase() === "browser") {
            intercepted = true;
            return record.browser;
          }
          return nativeCreateXULElement.call(this, name, options);
        };
        if (document.createXULElement === nativeCreateXULElement) {
          throw new Error(
            "document.createXULElement could not be temporarily wrapped",
          );
        }

        const result = callGetOrCreateWithPanelUserContext(
          origGetOrCreateBrowser,
          app,
          userContextId,
        );

        if (
          !intercepted ||
          !result?.isNew ||
          result.browser !== record.browser
        ) {
          // A pre-existing standalone panel browser beat us to the base Map.
          // Remove the unused host and keep the working base result rather than
          // trying to mutate private state after the fact.
          removeAddonHostRecord(record.appId);
          removeEmptyAddonHostFolder();
          return result;
        }

        record.adoptedByZentral = true;
        // Keep the host's tab identity without letting Zen deactivate its
        // reparented browser when the ordinary selected tab changes.
        result.browser.zenModeActive = true;
        result.browser.setAttribute("bgalazka-addon-host-browser", "true");
        return result;
      } catch (e) {
        removeAddonHostRecord(record.appId);
        removeEmptyAddonHostFolder();
        console.error(
          "[BgalazkaExtension] Real-tab browser adoption failed; using normal Zentral browser:",
          e,
        );
        return callGetOrCreateWithPanelUserContext(
          origGetOrCreateBrowser,
          app,
          userContextId,
        );
      } finally {
        try {
          document.createXULElement = nativeCreateXULElement;
        } catch (_) {}
      }
    }

    // The host's linkedBrowser belongs to a real tab, but that tab is never a
    // valid destination for the selected browser. Keep this test centralized so
    // unload, close, discard, and TabSelect recovery all enforce the same rule.
    function isAddonHostTab(tab) {
      return !!(
        tab &&
        (tab.hasAttribute?.("bgalazka-addon-host") ||
          tab.hasAttribute?.("bgalazka-addon-host-fallback") ||
          tab.closest?.(
            "#bgalazka-zentral-addon-hosts, [bgalazka-addon-host-folder='true']",
          ))
      );
    }

    function isUsableNormalTab(tab) {
      return !!(
        tab?.isConnected &&
        !tab.closing &&
        !tab.hidden &&
        !isAddonHostTab(tab)
      );
    }

    function isOrdinaryTab(tab) {
      // Zen's pinned tabs, Essentials, and empty-tab placeholder are all real
      // tabs, but none counts as an ordinary successor when the last one closes.
      // A discarded ordinary tab still counts: selecting it restores its page.
      return !!(
        isUsableNormalTab(tab) &&
        !tab.pinned &&
        !tab.hasAttribute("zen-essential") &&
        !tab.hasAttribute("zen-empty-tab")
      );
    }

    function findVisibleOrdinaryTab(except) {
      return [...(gBrowser.visibleTabs || gBrowser.tabs)].find(
        (tab) => tab !== except && isOrdinaryTab(tab),
      );
    }

    function createNormalTabForAddonHost(exceptTab = null) {
      try {
        // Use Zen's own empty-tab selection so URL-bar-only new tabs keep their
        // native invisible placeholder. Its tab is a safe selected browser even
        // while the panel's real host tabs remain open in the background.
        if (typeof window.gZenWorkspaces?.selectEmptyTab === "function") {
          try {
            window.gZenWorkspaces.selectEmptyTab("about:blank");
            const tab = gBrowser.selectedTab;
            if (tab !== exceptTab && isUsableNormalTab(tab)) {
              lastNonAddonHostTab = tab;
              return tab;
            }
          } catch (error) {
            console.warn(
              "[BgalazkaExtension] Zen empty-tab selection failed:",
              error,
            );
          }
        }
        // Older Zen builds may lack selectEmptyTab. Keep a real blank tab in
        // that case rather than allow the adopted panel browser to be selected.
        const tab = gBrowser.addTab("about:blank", {
          inBackground: true,
          skipAnimation: true,
          triggeringPrincipal:
            Services.scriptSecurityManager.getSystemPrincipal(),
        });
        if (tab) {
          lastNonAddonHostTab = tab;
          gBrowser.selectedTab = tab;
        }
        return tab;
      } catch (error) {
        console.warn(
          "[BgalazkaExtension] Could not select an empty tab after the last ordinary tab closed:",
          error,
        );
        return null;
      }
    }

    // Central invariant for the real-tab bridge: a Zentral panel host may exist
    // in gBrowser for WebExtension tabId compatibility, but it must never remain
    // the selected tab. Prefer an already-safe tab, then the last safe tab, then
    // another ordinary tab, and finally Zen's own invisible empty tab.
    function ensureSafeSelectedTabForAddonHosts(exceptTab = null) {
      if (
        addonHostByAppId.size === 0 &&
        !isAddonHostTab(gBrowser.selectedTab)
      ) {
        return gBrowser.selectedTab;
      }

      const selected = gBrowser.selectedTab;
      if (
        selected !== exceptTab &&
        isUsableNormalTab(selected) &&
        !isAddonHostTab(selected)
      ) {
        lastNonAddonHostTab = selected;
        return selected;
      }

      let candidate = null;
      if (
        lastNonAddonHostTab !== exceptTab &&
        isUsableNormalTab(lastNonAddonHostTab) &&
        !isAddonHostTab(lastNonAddonHostTab)
      ) {
        candidate = lastNonAddonHostTab;
      } else {
        candidate = findVisibleOrdinaryTab(exceptTab);
      }

      if (candidate) {
        try {
          gBrowser.selectedTab = candidate;
          if (
            gBrowser.selectedTab === candidate &&
            candidate !== exceptTab &&
            !isAddonHostTab(candidate)
          ) {
            lastNonAddonHostTab = candidate;
            return candidate;
          }
        } catch (_) {}
      }

      const emptyTab = createNormalTabForAddonHost(exceptTab);
      if (
        emptyTab?.isConnected &&
        gBrowser.selectedTab === emptyTab &&
        emptyTab !== exceptTab &&
        !isAddonHostTab(emptyTab)
      ) {
        return emptyTab;
      }
      return null;
    }

    // TabSelect is a notification, not a cancellable selection request. By
    // then Gecko has changed the selected browser and Zen's native call stack
    // still holds the host tab, even if a listener switches away again. Stop
    // hosts at the setters BEFORE tab attributes, panels or switchers change.
    // Keep hosts in gBrowser.tabs: WebExtensions still need their real IDs.
    function installAddonHostSelectionGuards() {
      if (addonHostSelectionGuardsInstalled) return true;
      const undo = [];
      let guardsActive = true;
      const guardSetter = (object, name, tabForValue) => {
        const own = Object.getOwnPropertyDescriptor(object, name);
        let owner = object;
        let descriptor;
        while (
          owner &&
          !(descriptor = Object.getOwnPropertyDescriptor(owner, name))
        ) {
          owner = Object.getPrototypeOf(owner);
        }
        if (
          !descriptor?.set ||
          !descriptor.get ||
          own?.configurable === false
        ) {
          throw new Error(`Cannot guard native ${name} selection`);
        }
        const guardedSet = function (value) {
          if (!guardsActive) return descriptor.set.call(this, value);
          const tab = tabForValue.call(this, value);
          if (!isAddonHostTab(tab)) return descriptor.set.call(this, value);
          // This also applies during bridge teardown, while marked tabs still
          // exist. Preference changes must not expose an adopted browser.
          if (redirectingAddonHostSelection) return;
          redirectingAddonHostSelection = true;
          try {
            ensureSafeSelectedTabForAddonHosts(tab);
            showAddonHostPanel(tab);
          } finally {
            redirectingAddonHostSelection = false;
          }
        };
        Object.defineProperty(object, name, {
          configurable: true,
          enumerable: descriptor.enumerable,
          get: descriptor.get,
          set: guardedSet,
        });
        undo.push(() => {
          // Do not overwrite another customization installed after ours.
          if (Object.getOwnPropertyDescriptor(object, name)?.set !== guardedSet)
            return;
          if (own) Object.defineProperty(object, name, own);
          else delete object[name];
        });
      };
      const guardMethod = (object, name, wrap) => {
        if (!object) return;
        const own = Object.getOwnPropertyDescriptor(object, name);
        let owner = object;
        let descriptor;
        while (
          owner &&
          !(descriptor = Object.getOwnPropertyDescriptor(owner, name))
        ) {
          owner = Object.getPrototypeOf(owner);
        }
        if (
          typeof descriptor?.value !== "function" ||
          own?.configurable === false
        ) {
          return;
        }
        const orig = descriptor.value;
        const wrapped = wrap(orig);
        Object.defineProperty(object, name, {
          configurable: true,
          enumerable: descriptor.enumerable,
          writable: true,
          value: wrapped,
        });
        undo.push(() => {
          if (Object.getOwnPropertyDescriptor(object, name)?.value !== wrapped)
            return;
          if (own) Object.defineProperty(object, name, own);
          else delete object[name];
        });
      };
      try {
        guardSetter(gBrowser, "selectedTab", (value) => value);
        guardSetter(gBrowser.tabContainer, "selectedItem", (value) => value);
        guardSetter(gBrowser.tabContainer, "selectedIndex", function (value) {
          return this.getItemAtIndex(value);
        });
        // Native tabbrowser teardown (discardBrowser / _endRemoveTab) walks
        // browser.parentNode.parentNode.parentNode via getBrowserContainer /
        // getPanel and calls .remove() on it. For a browser adopted into
        // #zen-app-panel-slider, 3 hops up is #zen-app-panel-root itself.
        // Guard these lookups and lifecycle transitions so native teardown
        // always resolves the host tab's real tabpanel and never detaches
        // Zentral's panel root.
        guardMethod(
          gBrowser,
          "getBrowserContainer",
          (orig) =>
            function (aBrowser) {
              if (!guardsActive) return orig.call(this, aBrowser);
              const browser = aBrowser || this.selectedBrowser;
              const host = getHostStackForBrowser(browser);
              if (host && browser?.parentNode !== host.originalParent) {
                const container = resolveSafeBrowserContainer(browser, host);
                if (container) return container;
              }
              const result = orig.call(this, aBrowser);
              if (isZentralPanelShellNode(result)) {
                const container = resolveSafeBrowserContainer(browser, host);
                if (container) return container;
              }
              return result;
            },
        );
        guardMethod(
          gBrowser,
          "getPanel",
          (orig) =>
            function (aBrowser) {
              if (!guardsActive) return orig.call(this, aBrowser);
              const browser = aBrowser || this.selectedBrowser;
              const host = getHostStackForBrowser(browser);
              if (host && browser?.parentNode !== host.originalParent) {
                const panel = resolveSafeTabPanel(browser, host);
                if (panel) return panel;
              }
              const result = orig.call(this, aBrowser);
              if (isZentralPanelShellNode(result)) {
                return resolveSafeTabPanel(browser, host);
              }
              return result;
            },
        );
        guardMethod(
          gBrowser,
          "discardBrowser",
          (orig) =>
            function (aTab, aForceDiscard, ...rest) {
              if (!guardsActive)
                return orig.call(this, aTab, aForceDiscard, ...rest);
              const record = aTab && addonHostByTab.get(aTab);
              if (record && !record.removing) {
                if (!aForceDiscard) return false;
                detachExternalHostTab(record);
              } else if (
                aTab?.linkedBrowser?.closest?.("#zen-app-panel-root")
              ) {
                evacuateBrowserFromZentralPanel(
                  aTab.linkedBrowser,
                  getHostStackForBrowser(aTab.linkedBrowser),
                );
              }
              return orig.call(this, aTab, aForceDiscard, ...rest);
            },
        );
        guardMethod(
          gBrowser,
          "_endRemoveTab",
          (orig) =>
            function (aTab, ...rest) {
              if (!guardsActive) return orig.call(this, aTab, ...rest);
              const record = aTab && addonHostByTab.get(aTab);
              if (record && !record.removing) {
                detachExternalHostTab(record);
              } else if (
                aTab?.linkedBrowser?.closest?.("#zen-app-panel-root")
              ) {
                evacuateBrowserFromZentralPanel(
                  aTab.linkedBrowser,
                  getHostStackForBrowser(aTab.linkedBrowser),
                );
              }
              return orig.call(this, aTab, ...rest);
            },
        );
      } catch (error) {
        guardsActive = false;
        undo.reverse().forEach((restore) => restore());
        console.warn(
          "[BgalazkaExtension] Real Tab IDs disabled for this panel: selection guard unavailable",
          error,
        );
        return false;
      }
      addonHostSelectionGuardsInstalled = true;
      removeAddonHostSelectionGuards = () => {
        guardsActive = false;
        undo.reverse().forEach((restore) => restore());
        addonHostSelectionGuardsInstalled = false;
        removeAddonHostSelectionGuards = null;
      };
      return true;
    }

    function showAddonHostPanel(tab) {
      const record = addonHostByTab.get(tab);
      if (!record || record.app?.hostOnly) return;     // a host-only record (the video player) has no panel to open
      keepAddonHostFolderCollapsed(record.tab?.group);
      ctx.setTimeout(() => {
        if (
          addonHostByAppId.get(record.appId) === record &&
          record.tab.isConnected
        ) {
          window.Zentral?.Apps?.openPanel?.(record.app);
        }
      }, 0);
    }

    // Zen retains a previous tab independently of gBrowser's current selection
    // and later uses its browser directly for split previews. Drop stale host
    // references before the native drag listener runs (including folder tabs).
    const addonHostSplitDragHandler = () => {
      const splitter = window.gZenViewSplitter;
      if (splitter && isAddonHostTab(splitter._lastOpenedTab)) {
        const selected = gBrowser.selectedTab;
        splitter._lastOpenedTab = isUsableNormalTab(selected) ? selected : null;
      }
    };
    window.addEventListener("dragover", addonHostSplitDragHandler, true);
    ctx.registerCleanup(() => {
      window.removeEventListener("dragover", addonHostSplitDragHandler, true);
    });

    // Selection can settle over more than one turn during close/discard. Repair
    // immediately, in a microtask, on the next task, and once on the next frame.
    // Every pass is conditional, so normal user selection is left untouched.
    function repairAddonHostSelectionAfterTransition(exceptTab = null) {
      if (!isAddonTabIdBridgeEnabled() || addonHostByAppId.size === 0) return;

      const repair = () => {
        if (!isAddonTabIdBridgeEnabled() || addonHostByAppId.size === 0) return;
        const selected = gBrowser.selectedTab;
        if (
          selected === exceptTab ||
          isAddonHostTab(selected) ||
          !isUsableNormalTab(selected)
        ) {
          ensureSafeSelectedTabForAddonHosts(exceptTab);
        }
      };

      repair();
      Promise.resolve().then(repair);
      window.setTimeout(repair, 0);
      window.requestAnimationFrame?.(repair);
    }

    // A click/keyboard selection of a host returns to a normal tab and opens
    // the corresponding panel. The saved tab can have closed in the meantime.
    // No MutationObserver is used -- see the tab crash guard above.
    const addonHostTabSelectHandler = (event) => {
      const tab = event.target;
      const record = addonHostByTab.get(tab);

      // Fallback for native/version-specific code bypassing the guarded
      // setters. Do not publish a stale host TabSelect to Zen's split history.
      if (isAddonHostTab(tab)) {
        event.stopImmediatePropagation();
        ensureSafeSelectedTabForAddonHosts(tab);
        showAddonHostPanel(tab);
        return;
      }

      if (!record) {
        if (isUsableNormalTab(tab)) lastNonAddonHostTab = tab;
        return;
      }
    };

    const addonHostTabCloseHandler = (event) => {
      const tab = event.target;
      const record = addonHostByTab.get(tab);
      if (!record) {
        const wasActiveNonHostTab =
          gBrowser.selectedTab === tab || lastNonAddonHostTab === tab;
        if (lastNonAddonHostTab === tab) lastNonAddonHostTab = null;
        if (
          isAddonTabIdBridgeEnabled() &&
          addonHostByAppId.size &&
          wasActiveNonHostTab &&
          !tab.hasAttribute("bgalazka-addon-host") &&
          !tab.hasAttribute("bgalazka-addon-host-fallback") &&
          !tab.closest(
            "#bgalazka-zentral-addon-hosts, [bgalazka-addon-host-folder='true']",
          ) &&
          !tab.hasAttribute("zen-empty-tab") &&
          !findVisibleOrdinaryTab(tab)
        ) {
          // TabClose fires while the closing tab is still in the tab strip.
          // The closing tab can be ordinary, pinned, or Essential. Supply Zen's
          // empty-tab successor now, before native close logic can pick a host.
          createNormalTabForAddonHost();
        }
        return;
      }
      if (record.removing || addonHostByAppId.get(record.appId) !== record)
        return;

      // This path means the user/Zen closed the backing tab directly. Restore
      // the linkedBrowser before native teardown can walk its parent chain,
      // then ask Zentral to unload the matching private Map entry/browser.
      detachExternalHostTab(record);
    };

    function detachExternalHostTab(record) {
      if (
        !record ||
        record.removing ||
        addonHostByAppId.get(record.appId) !== record
      )
        return;
      record.removing = true;
      try {
        restoreAddonHostBrowserToTab(record);
      } catch (error) {
        console.warn(
          "[Zentral] Could not restore closing host browser:",
          error,
        );
        evacuateBrowserFromZentralPanel(record.browser, record);
      } finally {
        record.removing = false;
      }
      if (record.progressRepairTimer)
        ctx.clearTimeout(record.progressRepairTimer);
      record.browser?.removeEventListener(
        "XULFrameLoaderCreated",
        record.onProgressReady,
      );
      addonHostByTab.delete(record.tab);
      addonHostByAppId.delete(record.appId);
      if (record.browser) {
        record.browser.zenModeActive = false;
        record.browser._bgalazkaAddonHostBrowser = false;
        record.browser._bgalazkaAddonHostTab = null;
        delete record.browser._zentralMoveTo;
      }
      ctx.setTimeout(() => {
        try {
          if (!record.app?.hostOnly) window.Zentral?.Apps?.closeApp?.(record.appId);
        } catch (_) {}
        removeEmptyAddonHostFolder();
      }, 0);
    }

    const addonHostTabDiscardedHandler = (event) => {
      const tab = event.target;
      if (!isAddonTabIdBridgeEnabled() || !addonHostByAppId.size) return;

      // A discard can trigger more than one native selection adjustment. Treat
      // every discard as a chance to reassert the bridge invariant; the repair
      // helper is a no-op while a normal/Essential/empty tab is safely selected.
      if (lastNonAddonHostTab === tab) lastNonAddonHostTab = null;
      repairAddonHostSelectionAfterTransition(tab);
    };

    // Capture TabSelect and TabClose so a real panel-host tab is redirected or
    // restored before native/bubbling teardown can touch its reparented browser.
    window.addEventListener("TabSelect", addonHostTabSelectHandler, true);
    window.addEventListener("TabClose", addonHostTabCloseHandler, true);
    window.addEventListener(
      "TabBrowserDiscarded",
      addonHostTabDiscardedHandler,
    );
    ctx.registerCleanup(() => {
      window.removeEventListener("TabSelect", addonHostTabSelectHandler, true);
      window.removeEventListener("TabClose", addonHostTabCloseHandler, true);
      window.removeEventListener(
        "TabBrowserDiscarded",
        addonHostTabDiscardedHandler,
      );
      const apps = window.Zentral?.Apps;
      const ids = [...addonHostByAppId.keys()];
      for (const appId of ids) {
        try {
          apps?.closeApp?.(appId);
        } catch (_) {
          removeAddonHostRecord(appId);
        }
      }
      removeEmptyAddonHostFolder();
      removeAddonHostSelectionGuards?.();
    });

    /* @shared:end */
    function callGetOrCreateWithPanelUserContext(
      origGetOrCreateBrowser,
      app,
      userContextId,
    ) {
      const id = normalizeUserContextId(userContextId);
      if (!id) return origGetOrCreateBrowser(app);

      // The base function writes usercontextid="0" before appendChild(). Patch
      // Element.prototype only for the synchronous duration of that one call and
      // only for the exact unattached content <browser> shape Zentral creates.
      // This gets the desired id onto the element before connectedCallback/frame
      // loader creation without editing a single line of the base implementation.
      const proto = window.Element?.prototype;
      const nativeSetAttribute = proto?.setAttribute;
      let patched = false;

      if (proto && typeof nativeSetAttribute === "function") {
        try {
          proto.setAttribute = function (name, value) {
            let nextValue = value;
            if (
              String(name).toLowerCase() === "usercontextid" &&
              this?.localName === "browser" &&
              (this._bgalazkaAddonHostBrowser ||
                (!this.isConnected &&
                  this.getAttribute?.("type") === "content" &&
                  this.getAttribute?.("messagemanagergroup") === "browsers"))
            ) {
              nextValue = String(id);
            }
            return nativeSetAttribute.call(this, name, nextValue);
          };
          patched = proto.setAttribute !== nativeSetAttribute;
        } catch (e) {
          console.warn(
            "[BgalazkaExtension] Could not pre-apply panel userContextId:",
            e,
          );
        }
      }

      try {
        return origGetOrCreateBrowser(app);
      } finally {
        if (patched) {
          try {
            proto.setAttribute = nativeSetAttribute;
          } catch (_) {}
        }
      }
    }

    function applyPanelContainerLoadContext(browser, userContextId) {
      const id = normalizeUserContextId(userContextId);
      if (!browser || !id) return;

      browser._bgalazkaUserContextId = id;
      try {
        // Normally already correct from callGetOrCreateWithPanelUserContext().
        // Keep this as a defensive postcondition for browser builds where the
        // temporary prototype interception is unavailable.
        if (
          normalizeUserContextId(browser.getAttribute("usercontextid")) !== id
        ) {
          browser.setAttribute("usercontextid", String(id));
        }
      } catch (_) {}

      if (browser._bgalazkaContainerLoadHooked) return;
      browser._bgalazkaContainerLoadHooked = true;

      const applyLoadOptions = (target, options) => {
        const next = { ...(options || {}), userContextId: id };
        try {
          const principal = next.triggeringPrincipal;
          if (principal?.isContentPrincipal) {
            const attrs = {
              ...(principal.originAttributes || {}),
              userContextId: id,
            };
            next.triggeringPrincipal =
              Services.scriptSecurityManager.principalWithOA(principal, attrs);
          } else if (!principal) {
            const uri =
              typeof target === "string" ? Services.io.newURI(target) : target;
            if (uri) {
              next.triggeringPrincipal =
                Services.scriptSecurityManager.createContentPrincipal(uri, {
                  userContextId: id,
                });
            }
          }
        } catch (e) {
          console.warn(
            "[BgalazkaExtension] Failed to apply container OriginAttributes to load:",
            e,
          );
        }
        return next;
      };

      const nativeFixupAndLoad = browser.fixupAndLoadURIString?.bind(browser);
      if (nativeFixupAndLoad) {
        try {
          browser.fixupAndLoadURIString = function (url, options = {}) {
            return nativeFixupAndLoad(url, applyLoadOptions(url, options));
          };
        } catch (e) {
          console.warn(
            "[BgalazkaExtension] Could not wrap fixupAndLoadURIString for container loads:",
            e,
          );
        }
      }

      const nativeLoadURI = browser.loadURI?.bind(browser);
      if (nativeLoadURI) {
        try {
          browser.loadURI = function (uri, options = {}) {
            return nativeLoadURI(uri, applyLoadOptions(uri, options));
          };
        } catch (e) {
          console.warn(
            "[BgalazkaExtension] Could not wrap loadURI for container loads:",
            e,
          );
        }
      }
    }

    /* ==========================================================================
     * MOBILE USER AGENT TOGGLE (per-app checkbox, mirrors native "Load at Startup")
     * -----------------------------------------------------------------------
     * Feature: a per-app "Mobile User Agent" checkbox living in the same tile
     * right-click menu as the native "Load at Startup" item, remembered per-app
     * across restarts exactly the same way.
     *
     * WHY THIS IS HOOKED RATHER THAN EDITED IN PLACE (see notes 1 & 5 above):
     * - setupContextMenu() and getOrCreateAppBrowser() belong to the
     *   ZentralApps class defined in the base mod's own IIFE, ABOVE the
     *   Bgalazka marker. We never edit that source directly; we reach the
     *   singleton instance (window.Zentral.Apps, see note 5) and either wrap
     *   its methods or attach DOM nodes to elements it already built.
     * - We deliberately do NOT add a "mobileUA" field to the base mod's own
     *   app objects / saveApps() whitelist, since that means editing
     *   ZentralApps.saveApps() itself. Instead the per-app flag lives in its
     *   own dedicated pref (a JSON array of app ids), entirely inside this
     *   extension, so the native save/load code never needs to change.
     * - Gecko does not re-apply a <browser>'s "useragent"/"customuseragent"
     *   attribute to an already-connected/loaded docShell. So flipping the
     *   checkbox unloads that app's browser via the singleton's own
     *   closeApp() (same public method "Unload App" already uses) instead of
     *   trying to hot-swap the UA live — it reloads with the correct UA next
     *   time the app is opened or preloaded.
     * ========================================================================== */
    const MOBILE_UA_PREF = "zen.workspace.bgalazka.mobile_ua_apps";
    const readIdentityAssignments = () => {
      let containers = {},
        mobile = [];
      try {
        containers = JSON.parse(ctx.getPref(PANEL_CONTAINERS_PREF, "{}")) || {};
      } catch (_) {}
      try {
        mobile = JSON.parse(ctx.getPref(MOBILE_UA_PREF, "[]")) || [];
      } catch (_) {}
      if (!Array.isArray(mobile)) mobile = [];
      return { containers, mobile: new Set(mobile) };
    };
    let lastIdentityAssignments = readIdentityAssignments(),
      identityTimer = null;
    const identityObserver = {
      observe: () => {
        if (identityTimer != null) return;
        identityTimer = ctx.setTimeout(() => {
          identityTimer = null;
          const next = readIdentityAssignments(),
            previous = lastIdentityAssignments;
          lastIdentityAssignments = next;
          const ids = new Set([
            ...Object.keys(previous.containers),
            ...Object.keys(next.containers),
            ...previous.mobile,
            ...next.mobile,
          ]);
          const changed = [...ids].filter(
            (id) =>
              (previous.containers[id] || 0) !== (next.containers[id] || 0) ||
              previous.mobile.has(id) !== next.mobile.has(id),
          );
          if (changed.length) ctx.recreateLoadedPanels?.(changed);
        }, 0);
      },
    };
    for (const pref of [PANEL_CONTAINERS_PREF, MOBILE_UA_PREF])
      Services.prefs.addObserver(pref, identityObserver);
    ctx.registerCleanup(() => {
      for (const pref of [PANEL_CONTAINERS_PREF, MOBILE_UA_PREF])
        Services.prefs.removeObserver(pref, identityObserver);
      if (identityTimer != null) ctx.clearTimeout(identityTimer);
    });
    const MOBILE_UA_STRING =
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36";

    function getMobileUaAppIds() {
      try {
        const raw = Services.prefs.getStringPref(MOBILE_UA_PREF, "[]");
        const arr = JSON.parse(raw);
        return new Set(Array.isArray(arr) ? arr : []);
      } catch (_) {
        return new Set();
      }
    }

    function saveMobileUaAppIds(set) {
      try {
        // A damaged value reads as empty; keep a copy before this write replaces it.
        const stored = Services.prefs.getStringPref(MOBILE_UA_PREF, '');
        if (stored) {
          let readable = false;
          try { const value = JSON.parse(stored); readable = Array.isArray(value); } catch (_) {}
          if (!readable) Services.prefs.setStringPref(MOBILE_UA_PREF + '.unreadable', stored);
        }
        Services.prefs.setStringPref(
          MOBILE_UA_PREF,
          JSON.stringify(Array.from(set)),
        );
      } catch (e) {
        console.warn("[BgalazkaExtension] Failed to save mobile UA list:", e);
      }
    }

    function isMobileUaApp(appId) {
      if (ctx.essentialPanels.has(appId))
        return !!ctx.essentialPanels.get(appId).mobileUa;
      return !!appId && getMobileUaAppIds().has(appId);
    }

    function toggleMobileUaApp(appId) {
      const essential = ctx.essentialPanels.get(appId);
      if (essential) {
        essential.mobileUa = !essential.mobileUa;
        ctx.saveEssentialSettings(essential);
        ctx.setTimeout(() => ctx.recreateLoadedPanels?.([appId]), 0);
        return essential.mobileUa;
      }
      const set = getMobileUaAppIds();
      const next = !set.has(appId);
      if (next) set.add(appId);
      else set.delete(appId);
      saveMobileUaAppIds(set);
      return next;
    }

    // Injects one extra <menuitem> into the native tile context menu, right
    // after "Load at Startup" — instead of editing ZentralApps.setupContextMenu().
    function ensureMobileUaMenuItem() {
      const popup = document.getElementById("zen-apps-sidebar-tile-context");
      if (!popup) return false;
      const preloadItem = popup.querySelector("#zen-apps-sidebar-preload-item");
      if (!preloadItem) return false;

      let item = popup.querySelector("#zen-apps-sidebar-mobile-ua-item");
      if (!item) {
        item = document.createXULElement("menuitem");
        item.id = "zen-apps-sidebar-mobile-ua-item";
        item.setAttribute("label", "Mobile User Agent");
        item.setAttribute("type", "checkbox");
        // Keep the privacy controls directly after the native preload row:
        // Load at Startup -> Container -> Clear Cache & Cookies -> Mobile UA.
        const insertionAnchor =
          popup.querySelector("#zen-apps-sidebar-clear-panel-data-item") ||
          popup.querySelector("#zen-apps-sidebar-container-menu") ||
          preloadItem;
        insertionAnchor.insertAdjacentElement("afterend", item);

        // Same hide/show + checked-state contract as the native items: driven
        // entirely by popup.dataset.activeAppId, which ZentralApps already
        // sets before showing the menu.
        popup.addEventListener("popupshowing", () => {
          const appId = popup.dataset.activeAppId || "";
          item.hidden = !appId;
          if (!appId) return;
          if (isMobileUaApp(appId)) item.setAttribute("checked", "true");
          else item.removeAttribute("checked");
        });

        item.addEventListener("command", () => {
          const appId = popup.dataset.activeAppId;
          if (!appId) return;
          const enabled = toggleMobileUaApp(appId);
          if (enabled) item.setAttribute("checked", "true");
          else item.removeAttribute("checked");

          // Force a clean reload with the new UA (see note above).
          const apps = window.Zentral?.Apps;
          // Let the XUL command/popup finish before destroying its live remote
          // browser. The next open creates a fresh context with the new UA.
          // The identity preference observer schedules recreation after this popup closes.
        });
      }
      return true;
    }

    ctx.retryPanelTask("mobile-menu", () =>
      ctx.safeCall(ensureMobileUaMenuItem, "ensureMobileUaMenuItem"),
    );

    // ---- OW-91 (plan B4.3): the background mode of an Essential panel ------------------------------------------
    // Three modes on the tile's own menu: Live (unchanged), Throttled (unchanged for now — it is a promise the person
    // makes, and nothing in this build throttles), and Allow sleep (Boost's deep pass may put this panel to rest). The
    // value rides the record itself and is saved by `saveEssentialSettings`, so it survives a restart with the rest of
    // the app's settings and Boost reads exactly what the person set here.
    const BG_MODES = [
      ["live", "Background mode: Live"],
      ["throttled", "Background mode: Throttled"],
      ["asleep-allowed", "Background mode: Allow sleep"],
    ];
    function ensureBackgroundModeMenu() {
      const popup = document.getElementById("zen-apps-sidebar-tile-context");
      if (!popup) return false;
      const anchor =
        popup.querySelector("#zen-apps-sidebar-mobile-ua-item") ||
        popup.querySelector("#zen-apps-sidebar-preload-item");
      if (!anchor) return false;
      if (popup.querySelector("#zentral-panel-background-mode-menu")) return true;
      const menu = document.createXULElement("menu");
      menu.id = "zentral-panel-background-mode-menu";
      menu.setAttribute("label", "Background mode");
      const sub = document.createXULElement("menupopup");
      sub.id = "zentral-panel-background-mode-popup";
      const items = new Map();
      for (const [mode, label] of BG_MODES) {
        const item = document.createXULElement("menuitem");
        item.id = "zentral-panel-background-mode-" + mode;
        item.setAttribute("label", label);
        item.setAttribute("type", "radio");
        item.setAttribute("name", "zentral-panel-background-mode");
        item.addEventListener("command", () => {
          const appId = popup.dataset.activeAppId;
          const record = appId ? ctx.essentialPanels.get(appId) : null;
          if (!record) return;
          record.backgroundMode = mode;
          ctx.saveEssentialSettings(record);
          // OW-93: the switch applies now, not on the next panel open. A record that just became `throttled` goes
          // inactive on the spot if it is hidden; one that went back to `live` is reactivated by the same pass.
          ctx.syncAppPanelBrowserActivity?.();
          for (const [value, el] of items) {
            if (value === mode) el.setAttribute("checked", "true");
            else el.removeAttribute("checked");
          }
        });
        items.set(mode, item);
        sub.appendChild(item);
      }
      menu.appendChild(sub);
      anchor.insertAdjacentElement("afterend", menu);
      // Same contract as the native rows: the active app decides visibility and the checked mode, read live so a
      // Boost deep pass that changed something is visible the next time the menu opens.
      popup.addEventListener("popupshowing", () => {
        const appId = popup.dataset.activeAppId || "";
        // Only Essential records have this mode; a plain app tile has no record to store it on.
        const record = appId ? ctx.essentialPanels.get(appId) : null;
        menu.hidden = !record;
        if (!record) return;
        const current = record.backgroundMode || "live";
        for (const [value, el] of items) {
          if (value === current) el.setAttribute("checked", "true");
          else el.removeAttribute("checked");
        }
      });
      return true;
    }
    ctx.retryPanelTask("background-mode-menu", () =>
      ctx.safeCall(ensureBackgroundModeMenu, "ensureBackgroundModeMenu"),
    );
  });
})();
