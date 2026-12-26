// ==UserScript==
// @name Zentral Core and Settings
// @include chrome://browser/content/browser.xhtml
// @version 3.6.44
// ==/UserScript==
/*
 * ZENTRAL FILE GUIDE - loader/ZentralRuntime.js
 *
 * Purpose: Owns per-window feature records, preparation/activation, availability, hooks, CSS registration,
 *   settings routing and native sidebar geometry tracking.
 * Interaction / execution: Loads catalog and shared services, optionally constructs settings, waits for
 *   native delayed startup, loads feature declarations, applies owner-gated CSS, then activates
 *   dependency-ready features. Panel parts resume in the coordinator.
 * Ownership / failure: Owns disposers and sidebar observers/listeners; destroy unwinds cleanup in reverse,
 *   closes settings, removes registered sheets and destroys the loader. Features should register their
 *   cleanup here.
 * Loaded/created by: loader/Zentral.uc.js
 * Direct local resource paths: loader/Zentral.uc.js; loader/ZentralCatalog.js; loader/ZentralShared.js;
 *   extension/settings/controllers/ZentralDeveloperSettings.js; extension/settings/controllers/ZentralFeatureSettings.js;
 *   extension/settings/controllers/ZentralSettingsCatalog.js; extension/settings/controllers/ZentralSettingsShell.js;
 *   additional/video/controllers/ZentralVideoSettings.js
 * Constructed factory IDs: catalog; developer-settings; feature-settings; settings-catalog; settings-shell;
 *   shared
 * Injected deps state/callbacks used: some
 * Literal DOM event subscriptions: click; input; unload; zentral-runtime-change
 *
 * Settings dependency contract: successful descriptors publish availableOwners; record state controls rows.
 *   Mixed-owner categories stay reachable; section/row sorting follows layout.json and preserves conditional groups.
 *
 * Navigation: ARCHITECTURE.md and FILE_GUIDE.json map the whole tree. Symbols below are static
 * contracts from this source, not a promise that every collaborator is enabled at runtime.
 */
(function () {
  "use strict";
  if (window.ZentralRuntime) return;
  const moduleLoader = window.ZentralModuleLoader;
  const Services =
    globalThis.Services ||
    ChromeUtils.importESModule("resource://gre/modules/Services.sys.mjs")
      .Services;
  const VERSION = "3.6.44";
  // Sine installs this package under theme.json's id. Resolve from the
  // executing script so local folders and installed copies use their own files.
  // Keep this universal: never hard-code a mod id, folder name, or profile path.
  // Modules that need assets should resolve them against runtime.rootURI.
  const ROOT = Services.io.newURI(
    "../",
    null,
    Services.io.newURI(moduleLoader.rootURI + "loader/Zentral.uc.js"),
  ).spec;
  const PREF = "zen.workspace.zentral.modules.";
  const definitions = new Map(),
    parts = new Map(),
    records = new Map(),
    styles = new Map(),
    disposers = [],
    availability = new Map();
  let ready = false,
    stopped = false,
    activationReady = false,
    startupStage = "waiting-browser";
  let resolveStop;
  const stopSignal = new Promise((resolve) => {
    resolveStop = resolve;
  });
  const hookListeners = new Map(),
    hookLast = new Map();
  const hooks = {
    on(event, id, callback, priority = 0) {
      let entries = hookListeners.get(event);
      if (!entries) hookListeners.set(event, (entries = new Map()));
      if (entries.has(id)) throw new Error("Duplicate hook: " + id);
      entries.set(id, { callback, priority });
      if (hookLast.has(event)) {
        try {
          callback(hookLast.get(event));
        } catch (error) {
          console.error("[Zentral hook]", id, error);
        }
      }
      return () => entries.delete(id);
    },
    emit(event, payload) {
      hookLast.set(event, payload);
      for (const [id, entry] of [...(hookListeners.get(event) || [])].sort(
        (a, b) => a[1].priority - b[1].priority,
      )) {
        try {
          entry.callback(payload);
        } catch (error) {
          console.error("[Zentral hook]", id, error);
        }
      }
    },
  };
  const getPref = (key, fallback) => {
    try {
      switch (Services.prefs.getPrefType(key)) {
        case 128:
          return Services.prefs.getBoolPref(key);
        case 64:
          return Services.prefs.getIntPref(key);
        case 32:
          return Services.prefs.getStringPref(key);
      }
    } catch (_) {}
    return fallback;
  };
  const setPref = (key, value) => {
    if (typeof value === "boolean") Services.prefs.setBoolPref(key, value);
    else if (typeof value === "number")
      Services.prefs.setIntPref(key, Math.round(value));
    else Services.prefs.setStringPref(key, String(value));
  };
  // P4 — Hardcore Performance Mode. One core preference, read ONCE here. Level 3 means "this window starts with
  // every feature switched off"; that decision cannot be made or unmade in the middle of a session, because at
  // level 3 the features were never loaded. Levels 0, 1 and 2 are live and never reach this gate — level 0 in
  // particular has to stay reachable at startup with speed, because it is the level a slow window is switched to.
  // The mode's own feature reads the live value and tells the user when a restart is what applies it.
  const HARDCORE_PREF = "zen.workspace.zentral.hardcore_level";
  const hardcoreStartupLevel = (() => {
    // The preference is the string enumeration of extension/performance/settings.json ("off", "0", "1", "2", "3");
    // the fallback is its schema default. A boolean is not a level: `true` would otherwise read as level 1. Only 3
    // is read past this point, so every other value answers 0 here; the feature's own reader keeps 0 and off apart.
    const raw = getPref(HARDCORE_PREF, "off");
    const value = typeof raw === "boolean" ? NaN : Number(raw);
    return Number.isInteger(value) && value >= 1 && value <= 3 ? value : 0;
  })();
  const startupInert = hardcoreStartupLevel === 3;
  // Catalog entries that start whatever the level is: the mode itself, because it owns the way out.
  const alwaysOn = new Set();
  let hostUnloadWarning = false;
  function registerHostUnload(callback) {
    // Host hooks are optional. Native unload and Runtime.destroy already own
    // teardown; a faulty loader API must not abort feature initialization.
    try {
      if (typeof window.addUnloadListener === "function") {
        window.addUnloadListener(callback);
        return true;
      }
      if (
        typeof UC_API !== "undefined" &&
        typeof UC_API.addUnloadListener === "function"
      ) {
        UC_API.addUnloadListener(callback);
        return true;
      }
    } catch (error) {
      if (!hostUnloadWarning) {
        hostUnloadWarning = true;
        console.warn(
          "[Zentral] Optional loader unload hook failed; native cleanup remains active",
          error,
        );
      }
    }
    return false;
  }
  const arcSidebarPref = "zen.workspace.zentral.arc2.match_compact_sidebar";
  // The Library background (Arc 2.0 match and custom color) is owned by
  // additional/library/ZentralLibraryResize.uc.js so it also works when that
  // module is installed alone. The pref name stays here only for the settings UI.
  const arcLibraryPref = "zen.workspace.zentral.arc2.match_compact_library";
  const arcSidebarColorPref = "arc-compact-sidebar-bg";
  const arcSidebarAttribute = "zentral-arc2-regular-sidebar";
  const arcSidebarColorProperty = "--zentral-arc2-sidebar-background";
  // Arc stores its color and alpha together (for example rgba/8-digit hex).
  // Reuse that exact CSS value; opacity on the Library element would also fade
  // text/icons, and painting multiple matching surfaces would stack the alpha.
  const syncArcSidebar = () => {
    // Sine can load this runtime before browser.xhtml has a root element.
    // DOM styling must not abort registration of the entire framework.
    const ui = document.documentElement;
    if (stopped || !ui) return;
    const color = getPref(arcSidebarColorPref, "");
    const validColor = typeof color === "string" && color.trim() !== "";
    const sidebarActive = getPref(arcSidebarPref, false) === true && validColor;
    ui.toggleAttribute(arcSidebarAttribute, sidebarActive);
    if (sidebarActive) ui.style.setProperty(arcSidebarColorProperty, color);
    else ui.style.removeProperty(arcSidebarColorProperty);
  };
  // An inert window (hardcore level 3) keeps no observer and writes no root style: there is no Zentral surface
  // left for the Arc sidebar match to apply to.
  if (!startupInert) {
    const arcSidebarObserver = { observe: syncArcSidebar };
    syncArcSidebar();
    if (!document.documentElement)
      document.addEventListener("DOMContentLoaded", syncArcSidebar, {
        once: true,
      });
    Services.prefs.addObserver(arcSidebarPref, arcSidebarObserver);
    Services.prefs.addObserver(arcSidebarColorPref, arcSidebarObserver);
    disposers.push(() => {
      Services.prefs.removeObserver(arcSidebarPref, arcSidebarObserver);
      Services.prefs.removeObserver(arcSidebarColorPref, arcSidebarObserver);
      document.removeEventListener("DOMContentLoaded", syncArcSidebar);
      const ui = document.documentElement;
      ui?.removeAttribute(arcSidebarAttribute);
      ui?.style.removeProperty(arcSidebarColorProperty);
    });
  }
  const unsafeCorePref =
    "zen.workspace.zentral.modules.allow_unsafe_core_disable";
  const protectedModules = new Set([
    "apps",
    "panels",
    "geometry",
    "corner-panels",
    "panel-toolbar",
    "browser-integrations",
    "panel-styles",
    // P4: the mode that can switch everything else off must not be switchable off itself.
    "hardcore",
    // The performance harness: always on and inert, so a measurement is possible in any window.
    "perf-harness",
  ]);
  const protectedCSS = new Set([
    "Base",
    "Panels",
    "CornerPanels",
    "Controls",
    "PanelToolbar",
    "PanelGeometry",
    "BrowserIntegrations",
    "Appearance",
  ]);
  const unsafeCoreDisabled = () => getPref(unsafeCorePref, false) === true;
  const enabled = (id) =>
    alwaysOn.has(id)
      ? true
      : startupInert
        ? false
        : id === "extension-settings"
          ? settingsSupport
          : protectedModules.has(id) && !unsafeCoreDisabled()
            ? true
            : getPref(PREF + id + ".enabled", true) !== false;
  const emit = () =>
    window.dispatchEvent(new CustomEvent("zentral-runtime-change"));
  // Return every part of a coordinator to the state a fresh start expects: no half-run generator, and a record the
  // activation gate accepts. `disabled` is never undone — that switch belongs to the person, not to a resume.
  function resetPartsOf(coordinator) {
    const siblings = new Set(
      MANIFEST.filter(
        (m) => m.part && (m.contextDependencies || []).includes(coordinator),
      ).map((m) => m.id),
    );
    for (const part of MANIFEST.filter((m) => m.part)) {
      // A part belongs to the coordinator named in its `contextDependencies` — that is the field the catalog actually
      // fills in (`requires` is for whole features, and the panel parts do not use it). Suspending `notes` must not
      // restart the panel parts, and this is the test that says which parts are whose.
      if (!siblings.has(part.id)) continue;
      // Nothing else is waited for, and that is deliberate. A part's other contextDependencies are its SIBLINGS, and
      // they point at each other in a cycle (`corner-panels` names `panel-toolbar`, which names `corner-panels`); every
      // one of them was just torn down with the coordinator, so no sibling can be "active" here by construction.
      // Waiting on them would skip all seven parts and bring back the bug this fixes. The one whole-feature dependency
      // any part names is the coordinator itself, which `siblings` already answers.
      // (A first version of this checked `part.requires`, which no panel part sets — the reset then matched nothing and
      // silently did nothing in the browser while its own test, built on an invented manifest, passed. The test now
      // reads the real catalog.)
      const row = records.get(part.id);
      if (row && row.state !== "disabled") {
        row.state = "registered";
        row.reason = undefined;
      }
      const prepared = parts.get(part.id);
      if (prepared) prepared.iterator = null;
    }
  }
  const fail = (r, error) => {
    r.state = "failed";
    r.error = String(error?.stack || error);
    console.error(`[Zentral/${r.id}]`, error);
    emit();
  };
  // Free numeric entry for Sine. Sine can only show a fixed dropdown for an integer
  // preference, so each numeric setting gets a twin text preference (<key>_text) that
  // Sine renders as a free input. This service keeps the two in step and is the ONLY
  // writer between them: text is parsed ("120", "120px", "50%"), rounded, clamped to the
  // setting's safe range and written to the real integer preference every other part of
  // the mod already reads, so no reader ever sees a string or an out-of-range number.
  // Invalid text is ignored and never overwrites a good value. The text twin is only
  // created for settings the user has actually changed. Self-contained on purpose: the
  // standalone build copies this function verbatim into each bundle.
  function createNumericPrefSync(options) {
    const {
      Services,
      items,
      setTimer = (fn, ms) => setTimeout(fn, ms),
      clearTimer = (id) => clearTimeout(id),
      warn = () => {},
    } = options;
    const prefs = Services.prefs;
    const INT = prefs.PREF_INT ?? 64,
      STR = prefs.PREF_STRING ?? 32;
    const byKey = new Map(),
      byText = new Map(),
      timers = new Map();
    for (const item of items) {
      byKey.set(item.key, item);
      byText.set(item.text, item);
    }
    let writing = 0,
      stopped = false;
    const clamp = (item, n) => Math.min(item.max, Math.max(item.min, Math.round(n)));
    const parse = (raw) => {
      const m = /^(-?\d+(?:[.,]\d+)?)\s*(?:px|ms|pt|%|s)?$/i.exec(String(raw ?? "").trim());
      return m ? Number(m[1].replace(",", ".")) : null;
    };
    const readInt = (key) => {
      try {
        return prefs.getPrefType(key) === INT && prefs.prefHasUserValue(key)
          ? prefs.getIntPref(key)
          : null;
      } catch (_) {
        return null;
      }
    };
    const readText = (key) => {
      try {
        return prefs.getPrefType(key) === STR && prefs.prefHasUserValue(key)
          ? prefs.getStringPref(key)
          : null;
      } catch (_) {
        return null;
      }
    };
    const guarded = (fn) => {
      writing++;
      try {
        fn();
      } catch (error) {
        warn(error);
      } finally {
        writing--;
      }
    };
    const textToBase = (item) => {
      const n = parse(readText(item.text));
      if (n === null) return;
      const value = clamp(item, n);
      if (readInt(item.key) === value) return;
      guarded(() => {
        // A leftover value of the wrong type must go first; Firefox refuses a type change.
        if (prefs.prefHasUserValue(item.key) && prefs.getPrefType(item.key) !== INT)
          prefs.clearUserPref(item.key);
        prefs.setIntPref(item.key, value);
      });
    };
    const baseToText = (item) => {
      const value = readInt(item.key);
      if (value === null) return;
      const n = parse(readText(item.text));
      if (n !== null && clamp(item, n) === value && Math.round(n) === value) return;
      guarded(() => prefs.setStringPref(item.text, String(value)));
    };
    const observer = {
      observe(_subject, _topic, name) {
        if (stopped || writing) return;
        const text = byText.get(name);
        if (text) {
          // Typing in Sine can write on every keystroke: apply once it settles.
          if (timers.has(name)) clearTimer(timers.get(name));
          timers.set(
            name,
            setTimer(() => {
              timers.delete(name);
              if (!stopped) textToBase(text);
            }, 500),
          );
          return;
        }
        const base = byKey.get(name);
        if (base) baseToText(base);
      },
    };
    // Startup reconcile: the stored integer wins; text is only trusted when no integer
    // has ever been stored.
    for (const item of items) {
      if (readInt(item.key) !== null) baseToText(item);
      else if (readText(item.text) !== null) textToBase(item);
    }
    prefs.addObserver("zen.workspace.", observer);
    return {
      destroy() {
        if (stopped) return;
        stopped = true;
        try {
          prefs.removeObserver("zen.workspace.", observer);
        } catch (_) {}
        for (const id of timers.values()) clearTimer(id);
        timers.clear();
      },
      // Exposed for tests only.
      _observer: observer,
    };
  }

  // Shared top-layer sidebar hover card engine used by RSS, Notes, and Agenda
  // (full pack and standalone builds alike). Self-contained on purpose so
  // tools/build-standalone.cjs copies it verbatim into ZentralStandaloneShim.js.
  // Coordinates across every open card in the window (including standalone RSS
  // + standalone Notes installed together without the core mod) via
  // window.__zentralSidebarCardHost, re-enters the top layer on every show, and
  // observes ONLY the active target's direct parent while visible (AU-B2).
  function createSidebarHoverCard(options) {
    options = options || {};
    const win = options.window || window;
    const doc = options.document || win.document;
    const id = String(options.id || "bgalazka-sidebar-hover-card");
    const className = String(options.className || "");
    const role = options.role ?? "";
    const ariaLabel = String(options.ariaLabel || "");
    const describeTarget = options.describeTarget !== false;
    const defaultWidth = Number(options.defaultWidth) > 0 ? Number(options.defaultWidth) : 320;
    const defaultHeight = Number(options.defaultHeight) > 0 ? Number(options.defaultHeight) : 80;
    const isEnabled = typeof options.isEnabled === "function" ? options.isEnabled : () => true;
    const matchTarget = typeof options.matchTarget === "function" ? options.matchTarget : () => null;
    const isValid = typeof options.isValid === "function" ? options.isValid : (t) => !!t && t.isConnected !== false;
    const getShowDelay = typeof options.getShowDelay === "function" ? options.getShowDelay : () => 350;
    const getHideDelay = typeof options.getHideDelay === "function" ? options.getHideDelay : () => 150;
    const getSide = typeof options.getSide === "function" ? options.getSide : () => "auto";
    const getGap = typeof options.getGap === "function" ? options.getGap : () => 6;
    const getBounds = typeof options.getBounds === "function"
      ? options.getBounds
      : () => {
          const rt = win.ZentralRuntime || win.__zentralStandaloneRuntime;
          try { return rt?.sidebarSafeBounds?.() || null; } catch (_) { return null; }
        };
    const render = typeof options.render === "function" ? options.render : () => {};
    const onCreate = typeof options.onCreate === "function" ? options.onCreate : null;
    const onShow = typeof options.onShow === "function" ? options.onShow : null;
    const onHide = typeof options.onHide === "function" ? options.onHide : null;
    const suppressTooltipWhenClosed = !!options.suppressTooltipWhenClosed;
    const shouldSuppressTooltip = typeof options.shouldSuppressTooltip === "function" ? options.shouldSuppressTooltip : () => true;
    const setTimer = typeof options.setTimer === "function" ? options.setTimer : (fn, ms) => win.setTimeout(fn, ms);
    const clearTimer = typeof options.clearTimer === "function" ? options.clearTimer : (t) => win.clearTimeout(t);
    const raf = typeof options.raf === "function"
      ? options.raf
      : (fn) => (typeof win.requestAnimationFrame === "function" ? win.requestAnimationFrame(fn) : setTimer(fn, 16));
    const cancelRaf = typeof options.cancelRaf === "function"
      ? options.cancelRaf
      : (t) => (typeof win.cancelAnimationFrame === "function" ? win.cancelAnimationFrame(t) : clearTimer(t));

    let node = null;
    let target = null;
    let pending = null;
    let showTimer = null;
    let hideTimer = null;
    let retargetFrame = null;
    let observer = null;
    let observedParent = null;
    let lastXY = null;
    let destroyed = false;

    const getHost = () => {
      let host = win.__zentralSidebarCardHost;
      if (!host || typeof host.activate !== "function") {
        const members = new Set();
        host = {
          active: null,
          members,
          register(ctrl) { members.add(ctrl); },
          unregister(ctrl) {
            members.delete(ctrl);
            if (host.active === ctrl) host.active = null;
            if (!members.size && win.__zentralSidebarCardHost === host) {
              try { delete win.__zentralSidebarCardHost; } catch (_) { win.__zentralSidebarCardHost = undefined; }
            }
          },
          activate(ctrl) {
            if (host.active && host.active !== ctrl) {
              try { host.active.hide(); } catch (_) {}
            }
            host.active = ctrl;
          },
          deactivate(ctrl) {
            if (host.active === ctrl) host.active = null;
          },
        };
        win.__zentralSidebarCardHost = host;
      }
      return host;
    };

    const clearShow = () => {
      if (showTimer !== null) { clearTimer(showTimer); showTimer = null; }
      pending = null;
    };
    const clearHide = () => {
      if (hideTimer !== null) { clearTimer(hideTimer); hideTimer = null; }
    };
    const clearRetarget = () => {
      if (retargetFrame !== null) { cancelRaf(retargetFrame); retargetFrame = null; }
    };
    const cancelTimers = () => { clearShow(); clearHide(); clearRetarget(); };

    const disconnectObserver = () => {
      if (observer) {
        try { observer.disconnect(); } catch (_) {}
      }
      observedParent = null;
    };
    const connectObserver = (t) => {
      const parent = t?.parentNode || t?.parentElement || null;
      if (!parent) { disconnectObserver(); return; }
      if (observer && observedParent === parent) return;
      disconnectObserver();
      if (typeof MutationObserver !== "function") return;
      try {
        if (!observer) {
          observer = new MutationObserver(() => {
            if (target && !isValid(target)) hide();
          });
        }
        observer.observe(parent, { childList: true });
        observedParent = parent;
      } catch (_) {}
    };

    const detachDescription = () => {
      if (!describeTarget || !target) return;
      try {
        const words = (target.getAttribute("aria-describedby") || "").split(/\s+/).filter((w) => w && w !== id);
        if (words.length) target.setAttribute("aria-describedby", words.join(" "));
        else target.removeAttribute("aria-describedby");
      } catch (_) {}
    };
    const attachDescription = (t) => {
      if (!describeTarget || !t) return;
      try {
        const words = (t.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean);
        if (!words.includes(id)) {
          words.push(id);
          t.setAttribute("aria-describedby", words.join(" "));
        }
      } catch (_) {}
    };

    // Re-enter the browser top layer on every show so this card sits above
    // earlier popovers (Big Preview, Zentral panels). Without popover support
    // (or if showPopover throws), drop the attribute so fixed z-index applies.
    function raiseCard(c) {
      if (!c || typeof c.showPopover !== "function") return;
      try {
        let open = false;
        try { open = !!c.matches?.(":popover-open"); } catch (_) {}
        if (open) c.hidePopover?.();
        else { try { c.hidePopover?.(); } catch (_) {} }
        c.showPopover();
      } catch (_) {
        try { c.removeAttribute("popover"); } catch (_) {}
      }
    }
    function dropCard(c) {
      if (!c) return;
      try {
        let open = true;
        try { if (typeof c.matches === "function") open = !!c.matches(":popover-open"); } catch (_) {}
        if (open) c.hidePopover?.();
      } catch (_) {}
    }

    function ensureNode() {
      if (node) return node;
      node = typeof doc.createElementNS === "function"
        ? doc.createElementNS("http://www.w3.org/1999/xhtml", "div")
        : doc.createElement("div");
      node.id = id;
      if (className) node.setAttribute("class", className);
      if (role) node.setAttribute("role", role);
      if (ariaLabel) node.setAttribute("aria-label", ariaLabel);
      node.setAttribute("popover", "manual");
      node.hidden = true;
      node.addEventListener("mouseenter", clearHide);
      node.addEventListener("mouseleave", () => {
        if (!target || node?.contains?.(doc.activeElement) || target?.contains?.(doc.activeElement)) return;
        scheduleHide();
      });
      if (onCreate) onCreate(node, api);
      doc.documentElement.append(node);
      return node;
    }

    function position() {
      if (!node || node.hidden || !target || !isValid(target)) {
        if (target) hide();
        return;
      }
      const tr = target.getBoundingClientRect();
      const r = typeof node.getBoundingClientRect === "function" ? node.getBoundingClientRect() : null;
      const vw = Number(win.innerWidth) || 1200;
      const vh = Number(win.innerHeight) || 800;
      const width = Math.min(vw - 8, (r && r.width) || node.offsetWidth || defaultWidth);
      const height = Math.min(vh - 8, (r && r.height) || node.offsetHeight || defaultHeight);
      const rawGap = Number(getGap());
      const gap = Number.isFinite(rawGap) ? Math.max(0, Math.min(32, rawGap)) : 6;
      const sidePref = getSide();
      const sideEl = doc.getElementById?.("navigator-toolbox");
      const sr = sideEl?.getBoundingClientRect?.();
      const autoRight = sr && sr.width > 0
        ? sr.left > vw / 2
        : (tr.left + tr.right) / 2 > vw / 2;
      const placeLeft = sidePref === "left" ? true : sidePref === "right" ? false : autoRight;
      let left = placeLeft ? tr.left - width - gap : tr.right + gap;
      const bounds = getBounds();
      if (bounds && Number.isFinite(bounds.left) && Number.isFinite(bounds.right)) {
        left = placeLeft ? Math.min(left, bounds.right - width) : Math.max(left, bounds.left);
      }
      if (left < 4 && tr.right + gap + width <= vw - 4) left = tr.right + gap;
      if (left + width > vw - 4 && tr.left - gap - width >= 4) left = tr.left - gap - width;
      node.style.left = Math.max(4, Math.min(left, vw - width - 4)) + "px";
      node.style.top = Math.max(4, Math.min(tr.top, vh - height - 4)) + "px";
    }

    // VQ-1.34: A DRAG IS ONE PLACEMENT, NOT ONE PER EVENT.
    //
    // `position()` is what the modules hand to `window.addEventListener("resize", …)` -- Notes does it for both title
    // cards -- and one call is two forced layout reads, a `#navigator-toolbox` lookup, a `getBounds()` sidebar walk and
    // two style writes. A window drag emits one `resize` per frame, so that is dozens of full placements for one gesture,
    // and the browser is being asked where everything is while it is still moving.
    //
    // The frame is the correct unit: the card has to be in the right place before the frame is painted, and running once
    // per frame is the most a layout can change. So the resize path arms one frame and every later call in that frame is
    // a no-op -- the same one-frame guard VQ-1.33 put on the three listeners it found.
    let positionFrame = null;
    function positionSoon() {
      if (destroyed || positionFrame !== null) return false;
      positionFrame = raf(() => {
        positionFrame = null;
        if (destroyed) return;
        position();
      });
      return true;
    }
    function cancelPositionSoon() {
      if (positionFrame === null) return false;
      cancelRaf(positionFrame);
      positionFrame = null;
      return true;
    }

    function hide() {
      cancelTimers();
      // A pending placement belongs to a card that is about to stop being visible.
      cancelPositionSoon();
      disconnectObserver();
      detachDescription();
      const prevTarget = target;
      target = null;
      if (node) {
        dropCard(node);
        node.hidden = true;
      }
      host.deactivate(api);
      if (prevTarget && onHide) onHide(prevTarget, node);
    }

    function scheduleHide(delay) {
      clearShow();
      clearHide();
      const raw = delay === undefined ? Number(getHideDelay()) : Number(delay);
      const ms = Number.isFinite(raw) ? Math.max(0, Math.round(raw)) : 0;
      if (ms <= 0) {
        hide();
        return;
      }
      hideTimer = setTimer(() => {
        hideTimer = null;
        hide();
      }, ms);
    }

    function show(tab) {
      if (destroyed) return false;
      cancelTimers();
      if (!isEnabled() || !tab || !isValid(tab)) {
        hide();
        return false;
      }
      const c = ensureNode();
      host.activate(api);
      if (target !== tab) {
        detachDescription();
        target = tab;
      }
      attachDescription(tab);
      connectObserver(tab);
      render(c, tab, api);
      c.hidden = false;
      raiseCard(c);
      position();
      if (onShow) onShow(tab, c);
      return true;
    }

    function scheduleShow(tab) {
      if (destroyed || !isEnabled() || !tab || !isValid(tab)) return;
      const raw = Number(getShowDelay());
      const delay = Number.isFinite(raw) ? Math.max(0, Math.round(raw)) : 0;
      if (delay <= 0) {
        clearShow();
        show(tab);
        return;
      }
      if (showTimer !== null && pending === tab) return;
      clearShow();
      pending = tab;
      showTimer = setTimer(() => {
        const next = pending;
        showTimer = null;
        pending = null;
        if (!destroyed && isEnabled() && next && isValid(next)) show(next);
      }, delay);
    }

    function retarget(tab, { viaPointer = false, nextTarget = null, allowPointer = true } = {}) {
      if (destroyed) return;
      clearHide();
      clearShow();
      clearRetarget();
      const resolveNext = () => (typeof nextTarget === "function" ? nextTarget() : nextTarget);
      if (viaPointer && allowPointer && lastXY && typeof doc.elementFromPoint === "function") {
        const [x, y] = lastXY;
        retargetFrame = raf(() => {
          retargetFrame = null;
          if (destroyed || !isEnabled()) { hide(); return; }
          let under = null;
          try { under = matchTarget(doc.elementFromPoint(x, y)); } catch (_) {}
          if (under && isValid(under)) { show(under); return; }
          const next = resolveNext();
          if (next && isValid(next)) show(next);
          else hide();
        });
        return;
      }
      const next = resolveNext();
      if (next && isValid(next)) show(next);
      else hide();
    }

    const over = (event) => {
      if (destroyed || !isEnabled()) return;
      if (Number.isFinite(event?.clientX) && Number.isFinite(event?.clientY)) {
        lastXY = [event.clientX, event.clientY];
      }
      if (node?.contains?.(event?.target)) {
        clearHide();
        return;
      }
      const tab = matchTarget(event?.target);
      if (tab && isValid(tab)) {
        if (target === tab && node && !node.hidden) {
          clearHide();
          return;
        }
        clearHide();
        scheduleShow(tab);
        return;
      }
      if (node && !node.hidden && !node.contains?.(event?.target) && (!target || !target.contains?.(event?.target))) {
        scheduleHide();
      }
    };

    const out = (event) => {
      if (destroyed) return;
      const related = event?.relatedTarget;
      if (node?.contains?.(event?.target)) {
        if (related && (node.contains?.(related) || target?.contains?.(related))) return;
        if (node.contains?.(doc.activeElement) || target?.contains?.(doc.activeElement)) return;
        scheduleHide();
        return;
      }
      const tab = matchTarget(event?.target);
      if (!tab) return;
      if (related && (tab.contains?.(related) || node?.contains?.(related))) return;
      if (pending === tab) clearShow();
      if (target !== tab) return;
      if (tab.contains?.(doc.activeElement) || node?.contains?.(doc.activeElement)) return;
      scheduleHide();
    };

    const move = (event) => {
      if (Number.isFinite(event?.clientX) && Number.isFinite(event?.clientY)) {
        lastXY = [event.clientX, event.clientY];
      }
    };

    const focus = (event) => {
      if (destroyed || !isEnabled()) return;
      const tab = matchTarget(event?.target);
      if (tab && isValid(tab)) show(tab);
    };

    const blur = (event) => {
      if (destroyed || !target) return;
      const related = event?.relatedTarget;
      if (related && (target.contains?.(related) || node?.contains?.(related))) return;
      const fromTarget = matchTarget(event?.target) === target;
      const fromNode = !!node?.contains?.(event?.target);
      if (fromTarget || fromNode) hide();
    };

    const key = (event) => {
      if (destroyed || event?.key !== "Escape" || !isEnabled()) return;
      if (!node || node.hidden || !target) return;
      event.preventDefault?.();
      event.stopPropagation?.();
      hide();
    };

    const popup = (event) => {
      if (destroyed || !isEnabled() || event?.target?.id !== "tabbrowser-tab-tooltip") return;
      if (!shouldSuppressTooltip()) return;
      const tab = matchTarget(event?.target?.triggerNode);
      if (!tab || !isValid(tab)) return;
      if (suppressTooltipWhenClosed || (tab === target && node && !node.hidden)) {
        event.preventDefault();
      }
    };

    const api = {
      ensureNode,
      getNode: () => node,
      getTarget: () => target,
      isOpen: () => !!(node && !node.hidden && target),
      show,
      scheduleShow,
      hide,
      scheduleHide,
      cancelTimers,
      position,
      // VQ-1.34: the coalesced placement, for event listeners. `position` stays public and exact: `show()` needs the card
      // in place before it is painted, and a caller that wants one placement now is entitled to it.
      positionSoon,
      retarget,
      over,
      out,
      move,
      focus,
      blur,
      key,
      popup,
      removed(tab) {
        if (tab && (tab === target || tab === pending)) hide();
      },
      updated(tab) {
        if (tab && tab === target && node && !node.hidden) show(tab);
      },
      refresh() {
        if (target && node && !node.hidden) show(target);
      },
      destroy() {
        if (destroyed) return;
        destroyed = true;
        hide();
        host.unregister(api);
        observer = null;
        if (node) {
          try { node.remove(); } catch (_) {}
          node = null;
        }
        lastXY = null;
      },
    };
    const host = getHost();
    host.register(api);
    return api;
  }

  // CORE LIFECYCLE CONTRACT (for future contributors/AI): keep this generic.
  // Features declare dependencies in the catalog and register synchronously.
  // init receives one owned scope; register cleanup BEFORE fallible/async work.
  // Use watchNative for optional/lazy browser APIs, not another startup loop.
  // resolve must be read-only and return a stable identity or null. attach must
  // register rollback in its child scope and return {destroy,isCurrent} (or a
  // disposer with those properties). Never retry an unrolled-back initializer.
  // All callbacks must respect scope.active; a disposed generation cannot revive.
  // Feature prefs, DOM selectors, native patches and visual behavior stay outside
  // core. See loader/README.md for adding/removing modules and testing the contract.
  function createFeatureScope(owner) {
    let active = true;
    const cleanups = new Set(),
      timers = new Set(),
      frames = new Set();
    const bindings = new Map();
    const report = (error) => console.warn("[Zentral lifecycle]", owner, error);
    const scope = {
      get active() {
        return active && !stopped;
      },
      bindings,
      // What the scope holds right now. Read by ZentralRuntime.snapshot() and by the performance harness.
      counts: () => ({ cleanups: cleanups.size, timers: timers.size, frames: frames.size }),
      own(dispose) {
        if (typeof dispose !== "function")
          throw new TypeError("Cleanup must be a function");
        let owned = true;
        const release = () => {
          if (!owned) return;
          owned = false;
          cleanups.delete(release);
          try {
            dispose();
          } catch (error) {
            report(error);
          }
        };
        if (scope.active) cleanups.add(release);
        else release();
        return release;
      },
      listen(target, type, callback, options) {
        if (!scope.active) return () => {};
        const guarded = (...args) => {
          if (scope.active) callback.apply(target, args);
        };
        target.addEventListener(type, guarded, options);
        return scope.own(() =>
          target.removeEventListener(type, guarded, options),
        );
      },
      observe(topic, callback) {
        if (!scope.active) return () => {};
        const observer = {
          observe(...args) {
            if (scope.active) callback(...args);
          },
        };
        Services.obs.addObserver(observer, topic);
        return scope.own(() => Services.obs.removeObserver(observer, topic));
      },
      preference(prefix, callback) {
        if (!scope.active) return () => {};
        const observer = {
          observe(...args) {
            if (scope.active) callback(...args);
          },
        };
        Services.prefs.addObserver(prefix, observer);
        return scope.own(() => Services.prefs.removeObserver(prefix, observer));
      },
      setTimeout(callback, delay = 0) {
        if (!scope.active) return null;
        const id = window.setTimeout(() => {
          timers.delete(id);
          if (scope.active) callback();
        }, delay);
        timers.add(id);
        return id;
      },
      clearTimeout(id) {
        window.clearTimeout(id);
        timers.delete(id);
      },
      requestAnimationFrame(callback) {
        if (!scope.active) return null;
        const id = window.requestAnimationFrame((time) => {
          frames.delete(id);
          if (scope.active) callback(time);
        });
        frames.add(id);
        return id;
      },
      cancelAnimationFrame(id) {
        window.cancelAnimationFrame(id);
        frames.delete(id);
      },
      destroy() {
        if (!active) return;
        active = false;
        for (const id of timers) window.clearTimeout(id);
        for (const id of frames) window.cancelAnimationFrame(id);
        timers.clear();
        frames.clear();
        for (const release of [...cleanups].reverse()) release();
      },
      watchNative(spec) {
        const name = spec.name || "native";
        if (bindings.has(name))
          throw new Error("Duplicate native binding: " + name);
        const status = { state: "disabled", attempts: 0 };
        bindings.set(name, status);
        let listening = false,
          disposed = false,
          busy = false;
        let target = null,
          installed = null,
          attachment = null;
        let scheduled = null,
          retry = null,
          retryIndex = 0;
        let lastError = null;
        const listeners = [];
        const delays = [50, 150, 500, 1500, 4000];
        const allowed = () =>
          scope.active && !disposed && (!spec.enabled || spec.enabled());
        function cancelWork() {
          scope.clearTimeout(scheduled);
          scope.clearTimeout(retry);
          scheduled = retry = null;
        }
        function detach() {
          attachment?.destroy();
          attachment = installed = target = null;
        }
        function scheduleRetry() {
          if (!allowed() || retry !== null || retryIndex >= delays.length)
            return;
          retry = scope.setTimeout(() => {
            retry = null;
            check();
            scheduleRetry();
          }, delays[retryIndex++]);
        }
        function check(event) {
          if (!allowed() || busy) return;
          busy = true;
          try {
            const next = spec.resolve();
            if (
              attachment &&
              next === target &&
              installed?.isCurrent?.() !== false
            )
              return;
            detach();
            if (!next) {
              status.state = "waiting-native";
              return;
            }
            target = next;
            const attempt = (attachment = createFeatureScope(
              owner + "/" + name,
            ));
            status.attempts++;
            installed = spec.attach(next, attempt);
            const result = installed;
            if (result && typeof result.then === "function") {
              Promise.resolve(result).then((late) => {
                if (typeof late === "function") attempt.own(late);
                else if (late?.destroy) attempt.own(() => late.destroy());
              }, report);
              throw new Error("Native attachment must be synchronous");
            }
            if (typeof result === "function") attempt.own(result);
            else if (result?.destroy) attempt.own(() => result.destroy());
            if (!allowed()) {
              detach();
              return;
            }
            status.state = "active";
            delete status.error;
            lastError = null;
            installed?.onReadyEvent?.(event);
          } catch (error) {
            detach();
            status.state = "waiting-native";
            status.error = String(error);
            if (lastError !== status.error) {
              lastError = status.error;
              report(error);
            }
          } finally {
            busy = false;
          }
        }
        function queue(event) {
          if (!allowed() || scheduled !== null) return;
          scheduled = scope.setTimeout(() => {
            scheduled = null;
            check(event);
          });
        }
        function sync() {
          const on = allowed();
          if (on !== listening) {
            listening = on;
            cancelWork();
            retryIndex = 0;
            for (const release of listeners.splice(0)) release();
            if (on) {
              for (const item of spec.events || []) {
                const event = typeof item === "string" ? { type: item } : item;
                listeners.push(
                  scope.listen(
                    event.target || window,
                    event.type,
                    (value) => {
                      if (event.filter && !event.filter(value)) return;
                      if (event.synchronous) check(value);
                      else queue(value);
                    },
                    event.capture || false,
                  ),
                );
              }
              for (const topic of spec.topics || [])
                listeners.push(scope.observe(topic, () => queue()));
            }
          }
          if (!on) {
            detach();
            status.state = "disabled";
            delete status.error;
            return;
          }
          check();
          scheduleRetry();
        }
        const prefs = (spec.prefs || []).map((pref) =>
          scope.preference(pref, sync),
        );
        const destroy = scope.own(() => {
          disposed = true;
          cancelWork();
          for (const release of listeners.splice(0)) release();
          for (const release of prefs) release();
          detach();
          status.state = "stopped";
        });
        sync();
        return { check, refresh: queue, destroy, status };
      },
    };
    return scope;
  }
  // END CORE LIFECYCLE CONTRACT
  const featureScopes = new Map();
  // The switch module publishes `window.ZentralPerformanceSwitch` at load time (far above in this file); this factory
  // fails softly if an old copy of the module ever loads without it, because a window that refuses to boot over a
  // pause switch would be a worse bug than not having one.
  // The switch module publishes `window.ZentralPerformanceSwitch` when it loads. It is loaded here, before the runtime
  // object that publishes the result; if a stub loader or an old copy leaves it out, the tiny fallback below keeps the
  // same contract so a window never refuses to boot over a pause switch.
  function createPerformanceSwitch() {
    try {
      moduleLoader.load("loader/ZentralPerformanceSwitch.js");
    } catch (error) {
      console.warn("[Zentral] loader/ZentralPerformanceSwitch.js did not load", error);
    }
    const factory = window.ZentralPerformanceSwitch?.create;
    if (typeof factory === "function") return factory();
    let paused = false;
    const listeners = new Set();
    const snapshot = () => ({ paused });
    const setPaused = (next) => {
      const target = Boolean(next);
      if (target === paused) return snapshot();
      paused = target;
      for (const fn of [...listeners]) {
        try {
          fn(paused, snapshot());
        } catch (_) {}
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
  }

  // OW-94 (plan B7.1): the pause switch, created before the runtime object because that object publishes it eagerly.
  // The module is loaded further down (with the other shared components); this only keeps the binding in scope above
  // its first use, which is the runtime literal immediately below.
  const performanceSwitch = createPerformanceSwitch();

  // ---- Settings window language ---------------------------------------------------------------------------------------
  // Display text only: the English label stays the key everywhere (section names are matched by it, search matches it,
  // layout.json lists it). `settingsText(english)` returns the translation from extension/settings/i18n/<code>.json
  // (a flat object, English text -> translation) and the English text itself when there is none, so a missing
  // translation can never blank a label. The window follows the central Zentral language.
  const SETTINGS_I18N = Object.freeze({ pl: "extension/settings/i18n/pl.json" });
  const SETTINGS_LANGUAGE_PREF = "zen.workspace.zentral.language";
  // ---- language resolution: this module's own choice, else the central Zentral language, else the browser's ----
  // (The same block, word for word, is in ZentralNotes.uc.js and the other mods: tests/language-resolution.test.cjs.)
  function zentralResolveLanguage({ override = "inherit", central = "auto", browser = "", available = null } = {}) {
    const norm = (value) => String(value ?? "").trim().toLowerCase().replace(/_/g, "-");
    const usable = (code) => {
      if (!code) return "";
      if (!available) return code;
      if (available.includes(code)) return code;
      const base = code.split("-")[0];
      return available.includes(base) ? base : "";
    };
    const own = norm(override);
    if (own && own !== "inherit" && own !== "auto") {
      const hit = usable(own);
      if (hit) return hit;
    }
    const shared = norm(central);
    if (shared && shared !== "auto") {
      const hit = usable(shared);
      if (hit) return hit;
    }
    return usable(norm(browser)) || "en";
  }
  const settingsTables = new Map();
  let settingsLanguageCache = { at: 0, code: "en" };
  function settingsLanguage() {
    // A settings window builds hundreds of rows in well under a second; the answer is re-read after that.
    const now = Date.now();
    if (now - settingsLanguageCache.at < 1000) return settingsLanguageCache.code;
    let central = "auto", browser = "";
    try { central = Services.prefs.getStringPref(SETTINGS_LANGUAGE_PREF, "auto"); } catch (_) {}
    try { browser = Services.locale.appLocaleAsBCP47 || ""; } catch (_) {}
    const code = zentralResolveLanguage({ override: "inherit", central, browser, available: ["en", ...Object.keys(SETTINGS_I18N)] });
    settingsLanguageCache = { at: now, code };
    return code;
  }
  function settingsTable(code) {
    if (!Object.prototype.hasOwnProperty.call(SETTINGS_I18N, code)) return null;
    if (settingsTables.has(code)) return settingsTables.get(code);
    let table = null;
    try {
      const parsed = JSON.parse(moduleLoader.readText(SETTINGS_I18N[code], "settings"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) table = parsed;
    } catch (error) {
      console.warn("[Zentral] Settings translation unavailable:", code, error);
      runtime?.noteDiagnostic?.("Settings language", "translation table unavailable: " + code, String(error?.message || error));
    }
    settingsTables.set(code, table);
    return table;
  }
  // settingsText("English text", { name: value }) -> the text in the settings language (placeholders {name}).
  function settingsText(text, params = null) {
    let out = String(text ?? "");
    const code = settingsLanguage();
    if (code !== "en" && out) {
      const table = settingsTable(code);
      if (table && Object.prototype.hasOwnProperty.call(table, out) && typeof table[out] === "string") out = table[out];
    }
    if (params && typeof params === "object")
      out = out.replace(/\{(\w+)\}/g, (match, name) => (Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match));
    return out;
  }

  // ---- support report ("Copy diagnostics" in Settings > Logs & Diagnostics) ---------------------------------------
  // Always on and tiny (a ring of 100 short notes), unlike the console logger, which is off unless switched on:
  // a fault that already happened can still be reported. Features add a note when they recover from something or
  // give up (`runtime.noteDiagnostic`) and a reporter that prints their live state when the report is made.
  const DIAGNOSTIC_NOTE_LIMIT = 100;
  const diagnosticNotes = [];
  const diagnosticReporters = new Map();
  // A report is pasted into chats and issues: page addresses are cut back to their site, so it never carries a
  // path, a query or an id.
  const redactAddresses = (text) =>
    String(text).replace(/\b(https?|moz-extension|file):\/\/[^\s"'<>)\]}]+/gi, (match) => {
      try {
        const url = new URL(match);
        return url.protocol === "file:" ? "file://(path hidden)" : url.origin + "/…";
      } catch (_) {
        return "(address hidden)";
      }
    });
  const diagnosticData = (data) => {
    if (data === undefined || data === null) return "";
    try {
      return redactAddresses(typeof data === "string" ? data : JSON.stringify(data)).slice(0, 700);
    } catch (_) {
      return "(unprintable)";
    }
  };
  // Everything pasted out of the browser also loses local paths (they carry the profile and user name) and data: URLs.
  const redactReport = (text) =>
    redactAddresses(text)
      .replace(/\bdata:[a-z]+\/[^\s"']*/gi, "data:(hidden)")
      .replace(/(\b[A-Za-z]:[\\/]|\\\\[\w.-]+\\|\/(?:home|Users)\/)[^"'\n]*/g, "(path hidden)");
  // Zentral settings that differ from their declared default. Text the owner typed is never printed, only its length.
  function changedSettings() {
    const out = [];
    for (const item of JSON.parse(moduleLoader.readText("preferences.json", "core"))) {
      const name = item.property;
      if (!name || !Services.prefs.prefHasUserValue(name)) continue;
      const type = Services.prefs.getPrefType(name);
      const value = type === Services.prefs.PREF_BOOL ? Services.prefs.getBoolPref(name)
        : type === Services.prefs.PREF_INT ? Services.prefs.getIntPref(name)
        : Services.prefs.getStringPref(name, "");
      if (String(value) === String(item.defaultValue ?? (item.type === "checkbox" ? false : ""))) continue;
      const safe = typeof value !== "string" || /^-?\d+(\.\d+)?$/.test(value) ||
        (item.options || []).some((option) => String(option.value) === value);
      out.push(name + ": " + (safe ? value : "(set, " + value.length + " characters)"));
    }
    return out;
  }
  // A line that is not already a section title, blank or `key: value` gets a key.
  const reportLines = (text, key) =>
    String(text).split("\n").map((line) => (!line || /^== .+ ==$/.test(line) || /^[^:]+: /.test(line) ? line : key + ": " + line));
  // Console tools that only read, so "Copy diagnostics" can run them itself. A tool belongs here only if it changes
  // nothing, needs no waiting or user action, and prints no tab address, title or typed text.
  const REPORT_PROBES = Object.freeze(["doctor", "window-gate", "audio-only-probe", "strip-probe", "embed-geometry",
    "big-view-probe", "big-embed-visibility"]);
  async function runProbe(name) {
    const out = [];
    const say = (...args) => out.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" "));
    // The tool keeps its own code; only what it can reach changes: its console is collected, its clipboard writes go
    // nowhere and it can start no timer or listener.
    const scope = {
      console: { log: say, info: say, warn: say, error: say, table: say },
      Cc: { "@mozilla.org/widget/clipboardhelper;1": { getService: () => ({ copyString() {} }) } },
      Ci: { nsIClipboardHelper: {} },
      navigator: {},
      setTimeout: () => 0,
      clearTimeout() {},
      addEventListener() {},
      removeEventListener() {},
    };
    try {
      const value = await moduleLoader.runScoped("tools/console/" + name + ".js", scope);
      if (typeof value === "string") say(value);
      else if (!out.length && value !== undefined) say(value);
    } catch (error) {
      say("probe failed: " + String(error?.message || error));
    }
    return out.filter((line) => !line.startsWith("[clipboard]")).join("\n").split("\n").slice(0, 150);
  }
  function noteDiagnostic(tag, message, data) {
    diagnosticNotes.push({
      at: new Date().toISOString(),
      tag: String(tag || "Zentral").slice(0, 60),
      message: redactAddresses(message ?? "").slice(0, 300),
      data: diagnosticData(data),
    });
    if (diagnosticNotes.length > DIAGNOSTIC_NOTE_LIMIT)
      diagnosticNotes.splice(0, diagnosticNotes.length - DIAGNOSTIC_NOTE_LIMIT);
  }
  function registerDiagnosticReporter(name, fn) {
    if (!name || typeof fn !== "function") return () => {};
    diagnosticReporters.set(String(name), fn);
    return () => {
      if (diagnosticReporters.get(String(name)) === fn) diagnosticReporters.delete(String(name));
    };
  }

  // No sampler at startup. Only an explicit diagnostics request pays for these rAFs.
  let frameHealth = null, samplingFrames = null;
  function sampleFrameHealth() {
    if (samplingFrames) return samplingFrames;
    samplingFrames = new Promise(resolve => {
      const gaps = []; let frame = 0, first, last, finished = false;
      const finish = () => {
        if (finished) return;
        finished = true; window.clearTimeout(timeout); window.cancelAnimationFrame(frame);
        gaps.sort((a,b) => a-b);
        frameHealth = { at: new Date().toISOString(), frames: gaps.length,
          p95Ms: gaps.length ? Math.round(gaps[Math.ceil(gaps.length*.95)-1]*10)/10 : null,
          maxMs: gaps.length ? Math.round(gaps[gaps.length-1]*10)/10 : null,
          over50Ms: gaps.filter(x => x>50).length };
        resolve(frameHealth);
      };
      const tick = stamp => {
        if (finished) return;
        if (last != null) gaps.push(stamp-last); else first = stamp;
        last = stamp;
        if (stamp-first >= 2000) finish(); else frame = window.requestAnimationFrame(tick);
      };
      const timeout = window.setTimeout(finish,3000); frame = window.requestAnimationFrame(tick);
    }).finally(() => { samplingFrames = null; });
    return samplingFrames;
  }
  const runtime = (window.ZentralRuntime = {
    version: VERSION,
    rootURI: ROOT,
    hooks,
    registerHostUnload,
    createSidebarHoverCard,
    services: { platform: Services },
    // B7/OW-94 (plan B7.1): `{ isPaused, setPaused, toggle, subscribe, onChange, snapshot }`. A repeating feature calls
    // `subscribe` and skips its work while `isPaused()`; nothing here knows what a game is. P4 added the named holds
    // (`hold`, `release`, `isHeld`) so Hardcore Performance Mode and Game Mode can pause at the same time.
    performance: performanceSwitch,
    // P4: what this window started with. `startupLevel` never changes; the live preference is the mode's business.
    hardcore: Object.freeze({ pref: HARDCORE_PREF, startupLevel: hardcoreStartupLevel }),
    shared: null,
    panelContext: null,
    // P4: take a running feature out of the window and put it back. `setAvailable` only marks a feature as not
    // available (its own code decides what that means); `suspend` really ends it — its scope is destroyed, so every
    // timer, observer, listener and native patch it owns is released — and removes the stylesheets it owns.
    // `resume` puts the record back to "registered" and lets the normal activation pass initialize it again.
    // Only features that are active can be suspended, and only suspended ones can be resumed.
    suspend(id) {
      const row = records.get(id);
      // Panel parts are generators owned by their coordinator's cleanup list, not feature scopes: there is no
      // single scope to end, so a part is never suspended on its own.
      if (!row || row.part || !["active", "dormant"].includes(row.state)) return false;
      const scope = featureScopes.get(id);
      featureScopes.delete(id);
      try {
        scope?.destroy();
      } catch (error) {
        console.warn("[Zentral] Could not suspend", id, error);
      }
      availability.set(id, false);
      row.state = "suspended";
      row.reason = "Held by Hardcore Performance Mode";
      // A coordinator's parts are torn down by its cleanup list, but their records and iterators outlive it. `runPart`
      // returns early for a part that is still `active`, and `prepareParts` skips one whose iterator still exists, so a
      // resumed coordinator found every part "already running" and refused to restart any of them: the owner's probe
      // printed `switched: suspended -> resumed (retried after being failed)` on every pass, because the resume itself
      // threw and only the retry — which takes the failure path below and DOES reset them — brought panels back. Leave a
      // part re-runnable here, exactly as that failure path does, and a resume needs no rescue.
      if (!row.part) resetPartsOf(id);
      syncOwnerStyles(id);
      emit();
      return true;
    },
    resume(id) {
      const row = records.get(id);
      if (!row || row.state !== "suspended") return false;
      availability.set(id, true);
      if (!enabled(id)) {
        // The module switch was turned off while the feature was held: it stays off, as it would after a restart.
        row.state = "disabled";
        row.reason = "Module switch is off";
        syncOwnerStyles(id);
        emit();
        return true;
      }
      row.state = "registered";
      row.reason = undefined;
      syncOwnerStyles(id);
      if (activationReady) activateReady();
      emit();
      return true;
    },
    // A feature whose `init` threw is left `failed` for the rest of the window, which is honest but was not always the
    // whole story: the owner's probe found `panels` failing because a shared panel API was not published yet when the
    // coordinator was re-activated, not because panels is broken. `retry(id)` re-runs activation for a failed feature
    // once the caller has reason to believe the cause is gone (the probe does it after a failed resume; the Developer
    // settings call it a "retry"). It never touches a feature that is not failed, so a healthy row cannot be restarted
    // behind its own back.
    retry(id) {
      const row = records.get(id);
      // A panel part is owned by its coordinator's cleanup list, like in `suspend`: it is restarted by the coordinator,
      // never on its own.
      if (!row || row.part) return false;
      // `blocked` is recoverable too, and has to be: when a feature's `init` throws, the activation sweep blocks every
      // feature that requires it, so one failure parks a second feature (`panels` failing left `panel-enhancements`
      // blocked for the owner's whole run). Both rows come back through one retry.
      if (!["failed", "blocked"].includes(row.state)) return false;
      if (!enabled(id)) {
        // The module switch was turned off meanwhile: it stays off, as it would after a restart (same rule as resume).
        row.state = "disabled";
        row.reason = "Module switch is off";
        syncOwnerStyles(id);
        emit();
        return true;
      }
      row.state = "registered";
      row.error = undefined;
      row.reason = "Retried";
      syncOwnerStyles(id);
      // Same gate as `resume`: before the activation stage a retry only re-arms the record, it does not start it.
      if (activationReady) activateReady();
      emit();
      return ["active", "registered", "dormant"].includes(records.get(id)?.state);
    },
    setAvailable(id, value) {
      availability.set(id, !!value);
      const row = records.get(id);
      if (!row) return;
      if (!value && ["registered", "active"].includes(row.state)) {
        row.state = "dormant";
        row.reason = "Base preference is off; enabling it starts this feature";
      } else if (value && row.state === "dormant") {
        row.state = "active";
        row.reason = undefined;
        if (ready) activateReady();
      }
      syncOwnerStyles(id);
      emit();
    },
    failFeature(id, error) {
      const row = records.get(id);
      if (row) fail(row, error);
    },
    addSettings(id, entries) {
      for (const entry of entries) {
        if (
          !entry.property ||
          SETTINGS_SCHEMA.some((x) => x.property === entry.property)
        )
          continue;
        SETTINGS_SCHEMA.push({ ...entry, feature: id });
      }
    },
    register(def) {
      if (!def?.id || typeof def.init !== "function")
        throw new Error("Feature registration needs id and init");
      if (definitions.has(def.id) || parts.has(def.id))
        throw new Error("Duplicate feature: " + def.id);
      definitions.set(def.id, def);
      if (def.settings) this.addSettings(def.id, def.settings);
    },
    registerPart(id, factory) {
      if (parts.has(id) || definitions.has(id))
        throw new Error("Duplicate feature: " + id);
      parts.set(id, { factory, iterator: null });
    },
    prepareParts(
      ctx,
      preparationCleanups = Object.getOwnPropertyDescriptor(ctx, "cleanupFns")
        ?.value,
    ) {
      for (const m of MANIFEST.filter((m) => m.part && enabled(m.id))) {
        const p = parts.get(m.id);
        if (!p) {
          if (m.optional) continue;
          throw new Error("Missing panel source: " + m.id);
        }
        if (p.iterator) continue;
        // Preparation runs before many coordinator bindings exist. Inspecting
        // property DESCRIPTORS is safe; invoking a lazy ctx getter is not.
        // Coordinators pass their already-created cleanup array explicitly.
        const cleanups = preparationCleanups,
          before = cleanups?.length || 0;
        const descriptors = Object.getOwnPropertyDescriptors(ctx);
        try {
          p.iterator = p.factory(ctx);
          p.iterator.next();
        } catch (error) {
          const row = records.get(m.id);
          if (row) fail(row, error);
          try {
            p.iterator?.return();
          } catch (_) {}
          p.iterator = null;
          for (const dispose of cleanups?.splice(before).reverse() || []) {
            try {
              dispose();
            } catch (_) {}
          }
          if (!m.optional) throw error;
          // Optional preparation must only publish reversible ctx properties.
          for (const key of Reflect.ownKeys(ctx)) {
            if (
              !Object.hasOwn(descriptors, key) &&
              Object.getOwnPropertyDescriptor(ctx, key)?.configurable
            )
              delete ctx[key];
          }
          for (const key of Reflect.ownKeys(descriptors)) {
            try {
              Object.defineProperty(ctx, key, descriptors[key]);
            } catch (_) {}
          }
        }
      }
    },
    runPart(id) {
      const r = records.get(id),
        optional = MANIFEST.find((m) => m.id === id)?.optional;
      if (!enabled(id)) {
        if (r) r.state = "disabled";
        return;
      }
      if (r?.state === "active" || r?.state === "initializing") return;
      if (r?.state === "failed" && optional) return;
      const p = parts.get(id);
      // An optional part that never registered (its source is in the standalone-only list) has no iterator. It used
      // to reach the throw below with `optional` set, so `Blocked` was dead code and activation died instead.
      if (!p?.iterator) {
        if (optional) {
          if (r) {
            r.state = "blocked";
            r.reason = "Optional source unavailable";
          }
          return;
        }
        throw new Error("Panel phase was not prepared: " + id);
      }
      const cleanup = runtime.panelContext?.cleanupFns;
      const before = cleanup?.length ?? 0;
      try {
        if (r) r.state = "initializing";
        p.iterator.next();
        if (r) r.state = "active";
      } catch (e) {
        if (r) fail(r, e);
        if (!optional) throw e;
        for (const dispose of cleanup?.splice(before).reverse() || []) {
          try {
            dispose();
          } catch (error) {
            console.warn("[Zentral] Optional part cleanup", id, error);
          }
        }
      }
    },
    // Widened range of a numeric setting (from loader/numeric-prefs.json), or null. The settings
    // window uses it so its exact-number boxes accept what the Sine text fields accept.
    numericRange(key) {
      return numericRanges.get(key) || null;
    },
    // Shared panel start-up contract (OW-30): lives in the loader so restoring a saved
    // panel or Triple View pair at launch never depends on the optional ZentralStartup mod.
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
      disposers.push(dispose);
      Promise.resolve(runtime.nativeReady).then(
        () => {
          if (cancelled || stopped) return;
          try {
            fn();
          } catch (error) {
            console.warn("[Zentral] Native-ready callback failed", error);
          }
        },
        (error) => {
          if (!cancelled && !stopped)
            console.warn("[Zentral] Native readiness failed", error);
        },
      );
      return dispose;
    },
    sampleFrameHealth,
    settingsText,
    noteDiagnostic,
    registerDiagnosticReporter,
    // The text a person pastes when something looks wrong: versions, start-up stage, what each file did, the
    // recent notes and every feature's live state. Never throws: a broken reporter is itself reported.
    diagnosticsReport(probes = []) {
      const lines = [];
      const add = (...parts) => lines.push(parts.join(""));
      let app = "", video = null;
      try {
        app = Services.appinfo.name + " " + Services.appinfo.version + " (" + Services.appinfo.OS + ")";
      } catch (_) {}
      try {
        video = window.ZentralVideoPreview?.diagnostics?.() || null;
      } catch (_) {}
      add("Zentral diagnostic report v1");
      add("[zentral build] ", ["Zentral " + VERSION, video?.build && "video " + video.build, app].filter(Boolean).join(" · "));
      add("");
      add("== Versions ==");
      add("report: Zentral ", VERSION, " diagnostics · ", new Date().toISOString());
      if (app) add("browser: ", app);
      add("start-up stage: ", startupStage, activationReady ? " (ready)" : " (not ready)");
      const warnings = runtime.nativeReadinessWarnings || [];
      if (warnings.length) add("native start-up warnings: ", warnings.map(diagnosticData).join("; "));
      add("");
      add("== Changed settings ==");
      try {
        const changed = changedSettings();
        for (const line of changed.length ? changed : ["changed: none"]) add(line);
      } catch (_) {
        add("changed: (unavailable)");
      }
      add("");
      for (const [title, read] of [["Tab host", () => window.ZentralMediaPlayer?.hostStatus?.()], ["Queue state", () => video?.queue]]) {
        add("== ", title, " ==");
        let state = null;
        try { state = read(); } catch (_) {}
        if (!state) add("state: not available");
        else for (const [key, value] of Object.entries(state)) add(key, ": ", diagnosticData(String(value)) || "none");
        add("");
      }
      if (frameHealth) add("== Frame health ==\nrequested sample: ", JSON.stringify(frameHealth));
      add("== Files ==");
      for (const r of records.values())
        add(r.id, ": ", r.state || "?", enabled(r.id) ? "" : " (switched off)", r.error ? " · " + diagnosticData(String(r.error?.message || r.error)) : "");
      add("");
      if (typeof getPref === "function" && getPref("zen.workspace.zentral.debug", false)) {
        add("== Diagnostic mode: feature initialization and live state ==");
        for (const r of records.values()) add(r.id, ": ", r.state, " · init ms: ", r.initMs ?? "not sampled",
          " · scope: ", JSON.stringify(featureScopes.get(r.id)?.counts?.() || null));
        const panel = document.getElementById("zen-app-panel-root");
        add("panel: ", panel ? (panel.hasAttribute("open") ? "open" : "closed") : "not built");
      }
      add("== Slowest files to load (ms: whole / own code) ==");
      try {
        const timed = moduleLoader
          .sources()
          .filter((row) => row.phase === "load" && Number.isFinite(row.ms))
          .sort((a, b) => b.selfMs - a.selfMs)
          .slice(0, 12);
        if (!timed.length) add("timed: none");
        for (const row of timed) add(row.file, ": ", row.ms, " / ", row.selfMs, row.state === "loaded" ? "" : " (" + row.state + ")");
        const total = moduleLoader.sources().reduce((sum, row) => sum + (row.phase === "load" && Number.isFinite(row.selfMs) ? row.selfMs : 0), 0);
        add("All files, own code: ", Math.round(total), " ms");
      } catch (_) {
        add("timed: unavailable");
      }
      add("");
      add("== Recent notes (newest last, at most ", DIAGNOSTIC_NOTE_LIMIT, ") ==");
      if (!diagnosticNotes.length) add("notes: none");
      for (const n of diagnosticNotes) add("recent: ", n.at, " [", n.tag, "] ", n.message, n.data ? " " + n.data : "");
      for (const [name, fn] of diagnosticReporters) {
        add("");
        add("== ", name, " ==");
        try {
          const out = fn();
          add(reportLines(typeof out === "string" ? out : diagnosticData(out), "state").join("\n"));
        } catch (error) {
          add("reporter failed: ", diagnosticData(String(error?.message || error)));
          console.warn("[Zentral] Diagnostics reporter failed:", name, error);
        }
      }
      for (const [name, output] of probes) {
        add("");
        add("== Probe · ", name, " ==");
        for (const line of output) add("out: ", line);
      }
      const broken = [...records.values()].filter((r) => r.state === "failed" || r.error).length;
      add("");
      add("RESULT: ", broken ? broken + " file(s) failed" : "no failed files", ", ", diagnosticNotes.length, " recent note(s)");
      // Lines 1 and 2 are the format's header and build line, the last one its RESULT: they are not entries.
      return redactReport([...lines.slice(0, 2), ...reportLines(lines.slice(2, -1).join("\n"), "line"), lines.at(-1)].join("\n"));
    },
    async probeReports() {
      const reports = [];
      for (const name of REPORT_PROBES) reports.push([name, await runProbe(name)]);
      return reports;
    },
    copyDiagnostics(probes) {
      const text = runtime.diagnosticsReport(probes);
      Components.classes["@mozilla.org/widget/clipboardhelper;1"]
        .getService(Components.interfaces.nsIClipboardHelper)
        .copyString(text);
      return text;
    },
    snapshot() {
      return {
        version: VERSION,
        compactHover: runtime.compactHoverStatus || null,
        ready: activationReady,
        startupStage,
        nativeReadinessWarnings: runtime.nativeReadinessWarnings || [],
        settingsLayout: runtime.settingsLayoutStatus || {
          stage: "not opened",
          failures: [],
        },
        nativeSidebar: runtime.nativeSidebarDiagnostics?.() || null,
        sidebarLayoutRepair: runtime.sidebarLayoutRepair || {
          stage: "not started",
        },
        sources: moduleLoader.sources(),
        features: [...records.values()].map((r) => ({
          ...r,
          nextEnabled: enabled(r.id),
          available: availability.get(r.id) !== false,
          // Live timers, frames and cleanups of the feature's scope; null while it has none (suspended, disabled).
          live: featureScopes.get(r.id)?.counts?.() || null,
          nativeBindings: Object.fromEntries(
            featureScopes.get(r.id)?.bindings || [],
          ),
        })),
        css: [...styles.values()].map((r) => ({
          ...r,
          nextEnabled: getPref(
            PREF + "css." + (r.legacyControl || r.id) + ".enabled",
            true,
          ),
        })),
      };
    },
    openSettings: () => openManager(),
    destroy() {
      if (stopped) return;
      stopped = true;
      resolveStop();
      activationReady = false;
      startupStage = "stopped";
      for (const dispose of disposers.splice(0).reverse()) {
        try {
          dispose();
        } catch (e) {
          console.warn("[Zentral] Cleanup", e);
        }
      }
      for (const part of parts.values()) {
        try {
          part.iterator?.return();
        } catch (_) {}
      }
      hookLast.clear();
      hookListeners.clear();
      delete window.ZentralRuntime;
      if (runtime.shared && window.Zentral?.Core === runtime.shared.Core)
        delete window.Zentral;
      moduleLoader.destroy();
    },
  });

  // Native sidebar geometry is part of the runtime lifecycle.
  const { installSidebarLayoutTracking } = (function ({
    runtime,
    getPref,
    disposers,
  }) {
    // Measure native chrome, never the pushed web-content box.
    function nativeSidebarElement() {
      const tabs = window.gBrowser?.tabContainer;
      const candidates = [
        window.gNavToolbox,
        document.getElementById("navigator-toolbox"),
        document.getElementById("sidebar-container"),
        document.getElementById("vertical-tabs"),
        tabs,
      ];
      for (const node of new Set(candidates)) {
        if (!node?.isConnected) continue;
        const style = window.getComputedStyle(node);
        if (style.display === "none" || style.visibility === "collapse")
          continue;
        const r = node.getBoundingClientRect();
        // Wide sidebars are valid. Only reject absent or full-window hosts;
        // tab containment can be incomplete during native startup/reparenting.
        const verticalNative =
          (node === window.gNavToolbox || node.id === "navigator-toolbox") &&
          r.height > window.innerHeight / 2;
        if (
          [r.width, r.height, r.left, r.right, r.top, r.bottom].every(
            Number.isFinite,
          ) &&
          r.width > 0 &&
          (verticalNative || r.width < window.innerWidth - 1) &&
          r.height > 0
        )
          return node;
      }
      return null;
    }
    function nativeSidebarRect(native = nativeSidebarElement()) {
      const r = native?.getBoundingClientRect();
      if (!r)
        return { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 };
      const left = Math.max(0, Math.min(window.innerWidth, r.left));
      const right = Math.max(left, Math.min(window.innerWidth, r.right));
      const top = Math.max(0, Math.min(window.innerHeight, r.top));
      const bottom = Math.max(top, Math.min(window.innerHeight, r.bottom));
      return {
        left,
        right,
        top,
        bottom,
        width: right - left,
        height: bottom - top,
      };
    }
    function nativeSidebarSide(native = nativeSidebarElement()) {
      const ui = document.documentElement;
      for (const key of ["zen-right-side", "zen-sidebar-right"])
        if (ui.hasAttribute(key))
          return ui.getAttribute(key) === "false" ? "left" : "right";
      if (getPref("zen.tabs.vertical.right-side", false)) return "right";
      const r = nativeSidebarRect(native);
      return r.width && r.left + r.width / 2 > window.innerWidth / 2
        ? "right"
        : "left";
    }
    // The safe area between the native sidebar and whatever stands on the other side (the apps bar). A caller that
    // has already resolved the sidebar and its side passes them in, so one pass looks at the sidebar once.
    function sidebarSafeBounds(
      side = nativeSidebarSide(),
      native = nativeSidebarElement(),
    ) {
      let left = 0,
        right = window.innerWidth;
      const nodes = new Set([
        native,
        document.getElementById("sidebar-box"),
        document.getElementById("zen-sidebar-splitter"),
      ]);
      const ui = document.documentElement,
        onRight = side === "right";
      if (
        ui.getAttribute("zen-compact-mode") === "true" &&
        ui.getAttribute("zen-compact-sidebar-visible") === "true"
      ) {
        if (onRight) right -= 22;
        else left += 22;
      }
      for (const node of nodes) {
        if (!node?.isConnected) continue;
        const style = window.getComputedStyle(node),
          r = node.getBoundingClientRect();
        if (
          style.display === "none" ||
          style.visibility === "hidden" ||
          style.visibility === "collapse" ||
          (node.id !== "zen-sidebar-splitter" && style.opacity === "0") ||
          r.width <= 0 ||
          (node !== native && r.width >= window.innerWidth - 1) ||
          r.height <= 0 ||
          r.right <= 0 ||
          r.left >= window.innerWidth
        )
          continue;
        const belongsRight =
          node === native || node.id === "zen-sidebar-splitter"
            ? onRight
            : r.left + r.width / 2 >= window.innerWidth / 2;
        if (belongsRight) right = Math.min(right, r.left);
        else left = Math.max(left, r.right);
      }
      // Reserve space for the Zentral apps bar (second sidebar) so panels
      // never overlap it, no matter whether the bar is in autohide mode.
      // The bar sits on the side opposite the native sidebar.
      const barIsOnRight = side !== "right";
      const appsBar = document.getElementById("zentral-apps-vertical-bar");
      if (appsBar?.isConnected) {
        const barStyle = window.getComputedStyle(appsBar);
        const autohide =
          document.documentElement.getAttribute("zentral-apps-autohide") === "true";
        let barInset = 0;
        if (autohide) {
          const offsetWidth = appsBar.offsetWidth || 44;
          const inset = parseFloat(barStyle[barIsOnRight ? "right" : "left"]) || 8;
          barInset = offsetWidth + Math.max(0, inset);
        } else {
          const rect = appsBar.getBoundingClientRect();
          if (rect.width > 0)
            barInset = barIsOnRight
              ? window.innerWidth - rect.left
              : rect.right;
        }
        if (Number.isFinite(barInset) && barInset > 0) {
          if (barIsOnRight) right = Math.min(right, window.innerWidth - barInset);
          else left = Math.max(left, barInset);
        }
      }
      left = Math.max(0, Math.min(left, window.innerWidth));
      right = Math.max(left, Math.min(right, window.innerWidth));
      return { left, right, top: 0, bottom: window.innerHeight };
    }
    // Writes only when the value differs, and says whether it wrote.
    function setLayoutStyle(node, name, value) {
      if (node.style.getPropertyValue(name) === value) return false;
      node.style.setProperty(name, value);
      return true;
    }
    function constrainPanelToSidebar(panel) {
      if (!panel?.hasAttribute("open")) return;
      if (runtime.panelContext?.floating?.owns(panel)) {
        runtime.panelContext.floating.apply(panel);
        return;
      }
      const bounds = sidebarSafeBounds(),
        side = panel.getAttribute("data-panel-side");
      const width = panel.getBoundingClientRect().width;
      const style = window.getComputedStyle(panel);
      const ml = parseFloat(style.marginLeft) || 0,
        mr = parseFloat(style.marginRight) || 0;
      const requested =
        side === "right"
          ? window.innerWidth -
            (parseFloat(panel.style.right) || 0) -
            width -
            mr
          : (parseFloat(panel.style.left) || 0) + ml;
      // Keep panels flush with their docked edge in every mode. Panel geometry
      // already removes the native inset; adding 12px here cancels that offset
      // and leaves a gap. Only the pill on the opposite side needs clearance.
      const min = bounds.left + (side === "right" ? 44 : 0);
      const max = Math.max(
        min,
        bounds.right - width - (side === "left" ? 44 : 0),
      );
      // Edge-attached panels are flush with their docked safe edge. The inline
      // left/right still carries the normal 12px sidebar gap, which these
      // variables would otherwise re-apply as a visible seam.
      const edgeAttached =
        document.documentElement.getAttribute(
          "bgalazka-edge-attached-panels",
        ) === "true";
      const flush = side === "right" ? bounds.right - width : bounds.left;
      const left = Math.max(
        min,
        Math.min(max, edgeAttached ? flush : requested),
      );
      setLayoutStyle(
        panel,
        "--zentral-safe-panel-left",
        Math.round(left - ml) + "px",
      );
      setLayoutStyle(
        panel,
        "--zentral-safe-panel-right",
        Math.round(window.innerWidth - left - width - mr) + "px",
      );
    }
    runtime.nativeSidebarElement = nativeSidebarElement;
    runtime.nativeSidebarRect = nativeSidebarRect;
    runtime.nativeSidebarSide = nativeSidebarSide;
    runtime.nativeSidebarDiagnostics = () => {
      try {
        const divider = document.getElementById("zen-sidebar-splitter");
        const r = divider?.getBoundingClientRect(),
          style = divider && window.getComputedStyle(divider);
        const target =
          r && r.width > 0 && r.height > 0
            ? document.elementFromPoint(
                Math.max(
                  0,
                  Math.min(window.innerWidth - 1, r.left + r.width / 2),
                ),
                Math.max(
                  0,
                  Math.min(window.innerHeight - 1, r.top + r.height / 2),
                ),
              )
            : null;
        return {
          side: nativeSidebarSide(),
          rect: nativeSidebarRect(),
          bounds: sidebarSafeBounds(),
          divider: {
            present: !!divider?.isConnected,
            width: r?.width || 0,
            height: r?.height || 0,
            pointerEvents: style?.pointerEvents,
            display: style?.display,
            hit: target === divider || !!divider?.contains(target),
          },
        };
      } catch (error) {
        return { error: String(error) };
      }
    };
    runtime.sidebarSafeBounds = sidebarSafeBounds;
    runtime.registerDiagnosticReporter?.("Sidebar layout", () => ({
      ...sidebarLayoutStats,
      compactMode: document.documentElement.getAttribute("zen-compact-mode") === "true",
      gapMs: SIDEBAR_LAYOUT_GAP_MS,
      quietMs: SIDEBAR_LAYOUT_QUIET_MS,
      maxWaitMs: SIDEBAR_LAYOUT_MAX_WAIT_MS,
    }));
    runtime.constrainPanelToSidebar = constrainPanelToSidebar;
    // When a sidebar layout pass may run. A pass reads the sidebar's geometry and, when the panel has to follow,
    // places the panel; it also writes custom properties on the root, which restyles the whole window. Zen reveals
    // the compact sidebar on hover with a transition of `translate` on the sidebar itself (other builds rewrite its
    // inline style on every animation frame), so a pass that runs while the sidebar is moving forces a reflow in the
    // middle of that animation and restyles the window for a position that is not final. In compact mode a pass
    // therefore waits until the sidebar has been still for SIDEBAR_LAYOUT_QUIET_MS, or until the transition that
    // moves it has ended, and then runs once, with the final geometry. It never waits longer than
    // SIDEBAR_LAYOUT_MAX_WAIT_MS, and passes stay at least SIDEBAR_LAYOUT_GAP_MS apart. Outside compact mode nothing
    // waits, and a deliberate change (the window is being resized, a caller asks for a pass) is not held back by
    // the animation.
    const SIDEBAR_LAYOUT_GAP_MS = 60;
    const SIDEBAR_LAYOUT_QUIET_MS = 120;
    const SIDEBAR_LAYOUT_MAX_WAIT_MS = 1000;
    function sidebarLayoutPlan({
      compact = false,
      now = 0,
      lastRun = 0,
      lastMotion = 0,
      transitioning = false,
      pendingSince = 0,
      gap = SIDEBAR_LAYOUT_GAP_MS,
      quiet = SIDEBAR_LAYOUT_QUIET_MS,
      maxWait = SIDEBAR_LAYOUT_MAX_WAIT_MS,
    } = {}) {
      const gapWait = compact ? Math.max(0, lastRun + gap - now) : 0;
      const moving =
        compact &&
        (transitioning || (lastMotion > 0 && now - lastMotion < quiet));
      let motionWait = 0;
      if (moving) {
        // The next look is one quiet period after the last movement (or after a transition has ended, which the
        // transition events ask for themselves), and never later than the maximum wait.
        const since = pendingSince || now;
        const capLeft = since + maxWait - now;
        if (capLeft > 0)
          motionWait = Math.max(
            0,
            Math.min(transitioning ? quiet : lastMotion + quiet - now, capLeft),
          );
      }
      return {
        wait: Math.max(gapWait, motionWait),
        gapWait,
        motionWait,
        moving,
      };
    }
    function sidebarLayoutDelay(options) {
      return sidebarLayoutPlan(options).wait;
    }
    const sidebarLayoutStats = {
      passes: 0,
      throttled: 0,
      deferred: 0,
      rootWrites: 0,
      panelMoves: 0,
      panelKept: 0,
      reveals: 0,
      slowestMs: 0,
      lastMs: 0,
    };
    // Everything positionPanel() places the panel from that the pass can see. The same key as the last time the
    // panel was placed means the panel is already where this pass would put it.
    function panelLayoutKey(bounds, side, native) {
      if (!native) return null; // no sidebar to compare: the caller always places the panel
      const r = native.getBoundingClientRect();
      const ui = document.documentElement;
      return [
        side,
        Math.round(bounds.left),
        Math.round(bounds.right),
        Math.round(r.left),
        Math.round(r.right),
        Math.round(r.width),
        Math.round(r.height),
        window.innerWidth,
        window.innerHeight,
        ui.getAttribute("zen-compact-mode"),
        ui.getAttribute("zen-compact-sidebar-visible"),
        ui.getAttribute("zen-sidebar-collapsed"),
        ui.getAttribute("bgalazka-edge-attached-panels"),
        ui.getAttribute("bgalazka-opposite-docking"),
        ui.getAttribute("zentral-apps-autohide"),
        getPref("zen.view.use-single-toolbar", true),
        getPref("zen.view.sidebar-expanded", true),
        getPref("zen.workspace.apps.sidebar.placement", "sidebar"),
      ].join("|");
    }
    function installSidebarLayoutTracking() {
      let frame = null,
        disposed = false;
      const transitions = new Map(),
        watched = new Set();
      const geometry =
        /^(transform|translate|width|height|min-width|max-width|left|right|inset.*|margin.*|padding.*|flex-basis|opacity)$/;
      let lastRun = 0,
        lastMotion = 0,
        lastStyleMotion = 0,
        pendingSince = 0,
        waitTimer = null,
        forceNext = false,
        native = null,
        lastPanelKey;
      const compactMode = () =>
        document.documentElement.getAttribute("zen-compact-mode") === "true";
      const requestFrame = (force) => {
        forceNext = forceNext || force;
        if (frame != null) return;
        frame = window.requestAnimationFrame(update);
      };
      // The sidebar moved, or started to move: a pass now would read a position that is not final.
      const noteMotion = () => {
        lastMotion = Date.now();
      };
      // Is a transition that moves the sidebar still running? A transition whose end never arrives (a detached
      // anchor) is dropped after its deadline, so it cannot hold the layout back for ever.
      const sidebarTransitioning = () => {
        const now = Date.now();
        for (const [node, props] of transitions) {
          for (const [name, deadline] of props)
            if (!node.isConnected || now >= deadline) props.delete(name);
          if (!props.size) transitions.delete(node);
        }
        return transitions.size > 0;
      };
      // Is the compact sidebar being slid across the window right now (a reveal or a hide)? Only a translation of the
      // sidebar counts: a width or margin change is a real geometry change, and whatever is placed from it follows
      // that as before. The panel layer asks this so it does not chase a reveal frame by frame; the pass above
      // places everything once the reveal has ended.
      let revealWasMoving = false;
      const sidebarRevealMoving = () => {
        let moving = false;
        if (compactMode()) {
          const now = Date.now();
          if (lastStyleMotion > 0 && now - lastStyleMotion < SIDEBAR_LAYOUT_QUIET_MS)
            moving = true;
          else {
            const props = native ? transitions.get(native) : null;
            if (props && native.isConnected)
              for (const name of ["translate", "transform"]) {
                const deadline = props.get(name);
                if (deadline && deadline > now) moving = true;
              }
          }
        }
        // Counted for the diagnostics line, so a probe run shows how many reveals the panel layer sat out.
        if (moving && !revealWasMoving) sidebarLayoutStats.reveals++;
        revealWasMoving = moving;
        return moving;
      };
      runtime.sidebarRevealMoving = sidebarRevealMoving;
      // queue()                          a pass when the sidebar allows it: spaced out, and in compact mode only
      //                                  once the sidebar is still
      // queue(true)                      a pass on the next frame whatever is going on (requestSidebarLayout)
      // queue({ ignoreMotion: true })    a pass that does not wait for the sidebar to be still, because the change
      //                                  is deliberate (the window is being resized, a preference changed)
      const queue = (options) => {
        if (disposed) return;
        if (options === true || options?.force === true) {
          if (waitTimer != null) {
            window.clearTimeout(waitTimer);
            waitTimer = null;
          }
          pendingSince = 0;
          requestFrame(true);
          return;
        }
        if (frame != null) return;
        if (waitTimer != null) {
          window.clearTimeout(waitTimer);
          waitTimer = null;
        }
        const now = Date.now();
        const waitForStill = options?.ignoreMotion !== true;
        const plan = sidebarLayoutPlan({
          compact: compactMode(),
          now,
          lastRun,
          lastMotion: waitForStill ? lastMotion : 0,
          transitioning: waitForStill && sidebarTransitioning(),
          pendingSince,
        });
        if (plan.wait > 0) {
          // One count per wait: the first request that has to wait, as before.
          if (!pendingSince) {
            pendingSince = now;
            if (plan.motionWait > plan.gapWait) sidebarLayoutStats.deferred++;
            else sidebarLayoutStats.throttled++;
          }
          waitTimer = window.setTimeout(() => {
            waitTimer = null;
            queue();
          }, plan.wait);
          return;
        }
        requestFrame(false);
      };
      runtime.requestSidebarLayout = () => queue(true);
      const rebind = () => {
        bind();
        queue({ ignoreMotion: true });
      };
      const resize = new ResizeObserver(() => queue());
      const anchors = new MutationObserver((records) => {
        // A reveal driven from script rewrites the sidebar's inline style on every animation frame.
        for (const record of records)
          if (record.attributeName === "style" && record.target === native) {
            noteMotion();
            lastStyleMotion = Date.now();
          }
        queue();
      });
      const bind = () => {
        native = nativeSidebarElement();
        for (const start of [
          native,
          window.gBrowser?.tabContainer,
          document.getElementById("sidebar-box"),
        ]) {
          if (!start) continue;
          for (
            let node = start;
            node && node !== document.documentElement;
            node = node.parentElement
          ) {
            if (watched.has(node)) continue;
            watched.add(node);
            resize.observe(node);
            anchors.observe(node, {
              attributes: true,
              attributeFilter: [
                "style",
                "class",
                "hidden",
                "collapsed",
                "zen-sidebar-expanded",
                "zen-sidebar-hidden",
              ],
            });
          }
        }
      };
      const update = () => {
        frame = null;
        if (disposed) return;
        const forced = forceNext;
        forceNext = false;
        const startedAt = Date.now();
        lastRun = startedAt;
        pendingSince = 0;
        sidebarLayoutStats.passes++;
        try {
          runLayoutPass(forced);
        } finally {
          const took = Date.now() - startedAt;
          sidebarLayoutStats.lastMs = took;
          if (took > sidebarLayoutStats.slowestMs)
            sidebarLayoutStats.slowestMs = took;
        }
      };
      const runLayoutPass = (forced) => {
        const ui = document.documentElement;
        // One look at the sidebar per pass: its element, its side and the safe bounds come from the same read.
        native = nativeSidebarElement();
        const side = nativeSidebarSide(native);
        const bounds = sidebarSafeBounds(side, native);
        const panel = document.getElementById("zen-app-panel-root");
        const panelVisible =
          panel?.hasAttribute("open") &&
          !panel.hasAttribute("closing") &&
          !ui.hasAttribute("bgalazka-hover-panel-hidden");
        // Everything the pass itself reads is read before it writes anything.
        const key = panelVisible ? panelLayoutKey(bounds, side, native) : null;
        if (ui.getAttribute("zentral-native-sidebar-side") !== side)
          ui.setAttribute("zentral-native-sidebar-side", side);
        if (ui.getAttribute("zentral-safe-layout") !== "true")
          ui.setAttribute("zentral-safe-layout", "true");
        if (
          setLayoutStyle(
            ui,
            "--zentral-safe-left",
            Math.ceil(bounds.left) + "px",
          )
        )
          sidebarLayoutStats.rootWrites++;
        if (
          setLayoutStyle(
            ui,
            "--zentral-safe-right",
            Math.ceil(window.innerWidth - bounds.right) + "px",
          )
        )
          sidebarLayoutStats.rootWrites++;
        // The panel follows the sidebar. While nothing it is placed from has changed it is already where this pass
        // would put it, so the pass does not place it again: that would read the panel and rewrite it right after
        // the root writes above. The panel layer's own sync (reveal edge, push state, clamp) still runs.
        if (panelVisible) {
          if (forced || !key || key !== lastPanelKey) {
            window.Zentral?.Apps?.positionPanel?.();
            sidebarLayoutStats.panelMoves++;
          } else {
            sidebarLayoutStats.panelKept++;
          }
          runtime.panelContext?.syncSidebarLayout?.();
        }
        lastPanelKey = panelVisible ? key : undefined;
        const superPanel = document.getElementById("bgalazka-super-panel");
        const superPinned = ui.getAttribute("bgalazka-super-pin") === "true";
        if (superPinned && runtime.panelContext?.floating?.owns(superPanel)) {
          runtime.panelContext.floating.apply(superPanel);
        } else if (superPinned && superPanel) {
          const rect = superPanel.getBoundingClientRect();
          const width = Math.min(
            rect.width,
            Math.max(0, bounds.right - bounds.left - 24),
          );
          if (rect.width > width)
            setLayoutStyle(superPanel, "width", width + "px");
          setLayoutStyle(
            superPanel,
            "left",
            Math.round(
              Math.max(
                bounds.left + 12,
                Math.min(bounds.right - width - 12, rect.left),
              ),
            ) + "px",
          );
        }
        // Outside compact mode the panel keeps following the sidebar while it animates, as before. In compact mode
        // the pass waits for the end of the animation instead (see sidebarLayoutPlan).
        if (!compactMode() && sidebarTransitioning() && (panelVisible || superPinned))
          queue();
      };
      const launcherLayoutAttributes = new Set([
        "zen-right-side",
        "zen-sidebar-right",
        "zen-sidebar-collapsed",
        "zen-sidebar-expanded",
        "zen-sidebar-hidden",
        "zen-compact-mode",
        "inFullscreen",
      ]);
      const rootObserver = new MutationObserver((mutations) => {
        // Native reveal/hide changes geometry, not the launcher's DOM home.
        // Avoid moving/repainting toolbar children during Zen's animation.
        if (
          mutations.some((m) => launcherLayoutAttributes.has(m.attributeName))
        ) {
          bind();
          window.Zentral?.Apps?.scheduleRepositionGrid?.(0);
        }
        queue();
      });
      rootObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: [
          "zen-right-side",
          "zen-sidebar-right",
          "zen-sidebar-collapsed",
          "zen-sidebar-expanded",
          "zen-sidebar-hidden",
          "zen-compact-mode",
          "zen-compact-navbar-visible",
          "zen-compact-sidebar-visible",
          "inFullscreen",
        ],
      });
      const transition = (event) => {
        if (!watched.has(event.target) || !geometry.test(event.propertyName))
          return;
        let props = transitions.get(event.target);
        if (
          event.type === "transitionrun" ||
          event.type === "transitionstart"
        ) {
          if (!props) transitions.set(event.target, (props = new Map()));
          props.set(event.propertyName, Date.now() + 5000);
          noteMotion();
        } else {
          props?.delete(event.propertyName);
          if (!props?.size) transitions.delete(event.target);
        }
        queue();
      };
      const prefs = {
        observe: () => {
          window.Zentral?.Apps?.scheduleRepositionGrid?.(0);
          queue({ ignoreMotion: true });
        },
      };
      Services.prefs.addObserver("zen.view.", prefs);
      for (const type of [
        "transitionrun",
        "transitionstart",
        "transitionend",
        "transitioncancel",
      ])
        window.addEventListener(type, transition, true);
      for (const type of [
        "resize",
        "aftercustomization",
        "zen-workspace-switched",
      ])
        window.addEventListener(type, rebind);
      bind();
      update();
      disposers.push(() => {
        delete runtime.requestSidebarLayout;
        delete runtime.sidebarRevealMoving;
        disposed = true;
        if (frame != null) window.cancelAnimationFrame(frame);
        if (waitTimer != null) window.clearTimeout(waitTimer);
        resize.disconnect();
        anchors.disconnect();
        rootObserver.disconnect();
        Services.prefs.removeObserver("zen.view.", prefs);
        for (const type of [
          "transitionrun",
          "transitionstart",
          "transitionend",
          "transitioncancel",
        ])
          window.removeEventListener(type, transition, true);
        for (const type of [
          "resize",
          "aftercustomization",
          "zen-workspace-switched",
        ])
          window.removeEventListener(type, rebind);
        for (const name of ["--zentral-safe-left", "--zentral-safe-right"])
          document.documentElement.style.removeProperty(name);
        document.documentElement.removeAttribute("zentral-safe-layout");
        document.documentElement.removeAttribute("zentral-native-sidebar-side");
      });
    }
    return { installSidebarLayoutTracking };
  })({ runtime, getPref, disposers });
  moduleLoader.load("loader/ZentralCatalog.js");
  const {
    MANIFEST,
    CSS_MANIFEST,
    settingsSupport: catalogSettingsSupport = true,
  } = moduleLoader.create("catalog");
  // P4: an inert window loads no settings shell, no developer page and no owner stylesheet — only the mode itself.
  const settingsSupport = catalogSettingsSupport && !startupInert;
  for (const item of MANIFEST) if (item.alwaysOn) alwaysOn.add(item.id);
  moduleLoader.diagnosticsOnly = !settingsSupport;
  moduleLoader.settingsOwners = new Set([
    "core",
    ...MANIFEST.map((item) => item.id),
  ]);
  const catalogAvailable =
    settingsSupport &&
    moduleLoader.load(
      "extension/settings/controllers/ZentralSettingsCatalog.js",
      { optional: true, owner: "settings" },
    );
  const { SETTINGS_SCHEMA, SETTINGS_ORGANIZATION } = catalogAvailable
    ? moduleLoader.create("settings-catalog", undefined, {
        optional: true,
      }) || {
        SETTINGS_SCHEMA: [],
        SETTINGS_ORGANIZATION: {
          categories: [],
          settings: {},
          availableOwners: [],
        },
      }
    : {
        SETTINGS_SCHEMA: [],
        SETTINGS_ORGANIZATION: {
          categories: [],
          settings: {},
          availableOwners: [],
        },
      };
  const releaseLab = moduleLoader.load(
    "extension/settings/controllers/ZentralReleaseLab.js",
    { optional: true, owner: "settings" },
  )
    ? moduleLoader.create(
        "release-lab",
        {
          schema: SETTINGS_SCHEMA,
          metadata: settingsMetadata,
          createRow: createSchemaSetting,
          ensureCategory: ensureSettingsCategory,
          available: settingsItemAvailable,
          // "Memory Boost · Memory" instead of the raw "boost · Memory" the group headings used to show.
          originLabel: (meta) => {
            const definition = SETTINGS_ORGANIZATION.categories.find((category) => category.id === meta?.category);
            return settingsText(definition?.label || meta?.category || "") + " · " + settingsText(meta?.section || "");
          },
          runtime,
        },
        { optional: true },
      )
    : null;
  function validPanelBackingSteps(value) {
    const tokens = String(value)
      .trim()
      .split(/[,;\s]+/)
      .filter(Boolean);
    return (
      tokens.length > 0 &&
      tokens.every((token) => /^\d+$/.test(token) && Number(token) <= 100)
    );
  }
  function settingsOwnerAvailable(id) {
    // Local add-ons register their schema through addSettings rather than an
    // installed owner descriptor; only catalog-owned packages need one.
    if (moduleLoader.settingsOwners && !moduleLoader.settingsOwners.has(id))
      return true;
    return (
      !SETTINGS_ORGANIZATION.availableOwners ||
      SETTINGS_ORGANIZATION.availableOwners.includes(id)
    );
  }
  function settingsModuleLoaded(id) {
    if (!id) return true;
    if (
      (id === "core" || MANIFEST.some((item) => item.id === id)) &&
      !settingsOwnerAvailable(id)
    )
      return false;
    if (id === "core") return true;
    if (
      id === "video" &&
      typeof moduleLoader !== "undefined" &&
      moduleLoader
        .sources()
        .some(
          (row) =>
            row.file ===
              "additional/video/controllers/ZentralVideoSettings.js" &&
            row.state === "failed",
        )
    )
      return false;
    return ["active", "dormant"].includes(records.get(id)?.state);
  }
  function settingsMetadata(item) {
    return (
      SETTINGS_ORGANIZATION.settings[item.property] || {
        category: "addons",
        section: "Registered add-on settings",
        owner: item.feature || "core",
      }
    );
  }
  function settingsItemAvailable(item) {
    return settingsModuleLoaded(settingsMetadata(item).owner);
  }
  function selectSettingsCategory(modal, target) {
    // Feature shortcuts share their real preference; refresh only on navigation.
    for (const row of modal.querySelectorAll("[data-shortcut-key]")) {
      const item = SETTINGS_SCHEMA.find(
        (item) => item.property === row.dataset.shortcutKey,
      );
      if (item) {
        syncSchemaSetting(item, row);
        if (row.closest("#zs-panel-organized-release-lab")) {
          const control = row.querySelector("input,select");
          if (control) control.disabled = !settingsItemAvailable(item);
        }
      }
    }
    if (
      target === "theme-details" &&
      document.documentElement.getAttribute("bgalazka-palette-mode") !==
        "detailed"
    )
      modal
        .querySelector("#zs-panel-extension-look")
        ?._setPaletteMode?.("detailed");
    for (const button of modal.querySelectorAll(".zs-tab-btn"))
      button.setAttribute(
        "data-active",
        button.dataset.settingsCategory === target ? "true" : "false",
      );
    for (const panel of modal.querySelectorAll(".zs-tab-panel"))
      panel.setAttribute(
        "data-active",
        panel.dataset.settingsCategory === target ? "true" : "false",
      );
  }
  const settingsIcons = Object.freeze({
    home: "M3 10 12 3l9 7M5 9v12h14V9M9 21v-7h6v7",
    palette:
      "M12 3a9 9 0 1 0 0 18h2a2 2 0 0 0 0-4h-1a2 2 0 0 1 0-4h4a4 4 0 0 0 4-4c0-3-4-6-9-6M7 8h.01M12 6h.01M6 13h.01",
    sliders: "M4 6h16M4 12h16M4 18h16M8 3v6M16 9v6M10 15v6",
    layers: "m3 7 9-4 9 4-9 4-9-4Zm0 5 9 4 9-4M3 17l9 4 9-4",
    text: "M4 5h16M12 5v15M8 20h8",
    window: "M3 4h18v16H3zM3 9h18M6 6.5h.01M9 6.5h.01",
    navigation: "m8 6-6 6 6 6M2 12h20M16 6l6 6-6 6",
    video: "M3 5h18v14H3zM10 9l5 3-5 3z",
    tabs: "M3 7h14v14H3zM7 3h14v14",
    more: "M5 12h.01M12 12h.01M19 12h.01",
    menu: "M4 6h16M4 12h16M4 18h16",
    puzzle: "M3 3h6v3a3 3 0 1 0 6 0V3h6v6h-3a3 3 0 1 0 0 6h3v6H3z",
    move: "M12 2v20M2 12h20m-14-6 4-4 4 4M6 8l-4 4 4 4m12-8 4 4-4 4m-10 2 4 4 4-4",
    grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
    folder: "M3 6V4h7l2 3h9v13H3z",
    rss: "M4 4a16 16 0 0 1 16 16M4 11a9 9 0 0 1 9 9M4 20h.01",
    eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12ZM9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0",
    columns: "M3 4h18v16H3zM12 4v16",
    search: "M10 3a7 7 0 1 0 0 14 7 7 0 1 0 0-14m5 12 6 6",
    bell: "M5 17h14l-2-3V8a5 5 0 0 0-10 0v6zM10 21h4",
    power: "M12 2v10M6 5a9 9 0 1 0 12 0",
    // Same path as ICONS.note in additional/notes/ZentralNotes.uc.js (tests/notes-icon.test.cjs).
    note: "M15.5 3H5a2 2 0 0 0-2 2v14c0 1.1.9 2 2 2h14a2 2 0 0 0 2-2V8.5L15.5 3Z M15 3v6h6",
    keyboard:
      "M2 5h20v14H2zM5 9h.01M9 9h.01M13 9h.01M17 9h.01M5 13h.01M9 13h.01M13 13h.01M17 13h.01M8 16h8",
    list: "M8 5h13M8 12h13M8 19h13M3 5h.01M3 12h.01M3 19h.01",
    gauge: "M4 19a10 10 0 1 1 16 0M12 14l5-6M5 19h14",
    refresh: "M20 8a9 9 0 1 0 0 8M20 3v5h-5",
    flask: "M9 3h6M10 3v7L4 20h16l-6-10V3M7 15h10",
  });
  function settingsIcon(name) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.classList.add("zs-category-icon");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", settingsIcons[name] || settingsIcons.sliders);
    svg.appendChild(path);
    return svg;
  }
  function ensureSettingsSection(modal, category, label) {
    const content = ensureSettingsCategory(modal, category).content;
    let segment = [...content.children].find(
      (node) => node.dataset.settingsSection === label,
    );
    if (!segment) {
      const detailed = category === "theme-details";
      segment = document.createElement(detailed ? "details" : "section");
      segment.className = "zs-category-segment";
      segment.dataset.settingsSection = label;
      const definition = SETTINGS_ORGANIZATION.categories.find(
        (item) => item.id === category,
      );
      const section = definition?.sections.find((item) => item.label === label);
      const heading = document.createElement(detailed ? "summary" : "h4");
      heading.append(
        settingsIcon(section?.icon || definition?.icon),
        document.createTextNode(settingsText(label)),
      );
      segment.appendChild(heading);
      if (detailed && label === "Text & contrast") segment.open = true;
      content.appendChild(segment);
    }
    return segment;
  }
  runtime.ensureSettingsSection = ensureSettingsSection;
  // UI4.9: one formatter for every slider's "value unit" phrase, shared by the settings rows.
  runtime.formatSchemaValue = formatSchemaValue;
  function ensureSettingsCategory(modal, id) {
    const definition = SETTINGS_ORGANIZATION.categories.find(
      (category) => category.id === id,
    );
    if (!definition) throw new Error("Unknown settings category: " + id);
    let panel = modal.querySelector("#zs-panel-organized-" + id);
    if (!panel) {
      panel = document.createElement("div");
      panel.id = "zs-panel-organized-" + id;
      panel.className = "zs-tab-panel zs-organized-panel";
      panel.dataset.settingsCategory = id;
      panel.dataset.settingsOwner = definition.owner;
      const heading = document.createElement("h3");
      heading.className = "zs-section-title";
      heading.textContent = settingsText(definition.label);
      const content = document.createElement("div");
      content.className = "zs-section-content zs-organized-content";
      panel.append(heading);
      if (definition.description) {
        const description = document.createElement("p");
        description.className = "zs-category-description";
        description.textContent = settingsText(definition.description);
        panel.append(description);
      }
      panel.append(content);
      modal.querySelector(".zs-body").appendChild(panel);
      const button = document.createElement("button");
      button.id = "zs-tab-btn-organized-" + id;
      button.type = "button";
      button.className = "zs-tab-btn";
      button.dataset.settingsCategory = id;
      button.append(
        settingsIcon(definition.icon),
        document.createTextNode(settingsText(definition.label)),
      );
      button.addEventListener("click", () => selectSettingsCategory(modal, id));
      modal.querySelector(".zs-tab-bar").appendChild(button);
      if (id !== "modules" && id !== "addons" && !definition.external) {
        const all = document.createElement("button");
        all.type = "button";
        all.className = "zs-category-all-settings";
        all.textContent =
          id === "theme"
            ? settingsText("Customize in Detailed appearance…")
            : id === "theme-details"
              ? settingsText("Return to Simple controls")
              : settingsText("All {name} settings", { name: settingsText(definition.label).toLowerCase() });
        all.title = settingsText(
          "Open every setting in this category, including advanced values",
        );
        all.addEventListener("click", () => {
          if (id === "theme") {
            modal
              .querySelector("#zs-panel-extension-look")
              ?._setPaletteMode?.("detailed");
            selectSettingsCategory(modal, "theme-details");
          } else if (id === "theme-details") {
            modal
              .querySelector("#zs-panel-extension-look")
              ?._setPaletteMode?.("simple");
            selectSettingsCategory(modal, "theme");
          } else openManager(id);
        });
        panel.appendChild(all);
      }
    }
    return {
      panel,
      button: modal.querySelector("#zs-tab-btn-organized-" + id),
      content: panel.querySelector(".zs-organized-content"),
    };
  }
  runtime.ensureSettingsCategory = ensureSettingsCategory;
  runtime.selectSettingsCategory = selectSettingsCategory;
  runtime.settingsModuleLoaded = settingsModuleLoaded;
  runtime.settingsOwnerAvailable = settingsOwnerAvailable;
  runtime.settingsMetadata = settingsMetadata;
  function settingsCategoryAvailable(category) {
    if (!category) return false;
    if (category.id === "release-lab") return !!releaseLab;
    if (category.external)
      return runtime.externalSettingsCategories?.has(category.id) === true;
    return SETTINGS_SCHEMA.some(
      (item) =>
        settingsMetadata(item).category === category.id &&
        settingsItemAvailable(item),
    );
  }
  function setSettingsUnavailable(node, unavailable) {
    if (unavailable) {
      if (!Object.hasOwn(node.dataset, "settingsUnavailable"))
        node.dataset.settingsUnavailable = String(node.hidden);
      node.hidden = true;
    } else if (Object.hasOwn(node.dataset, "settingsUnavailable")) {
      node.hidden = node.dataset.settingsUnavailable === "true";
      delete node.dataset.settingsUnavailable;
    }
  }
  // Settings structure is stable between UI/feature changes. Reopening only
  // refreshes schema controls; it does not move hundreds of live DOM nodes.
  // Settings construction has one owner and a fixed order, independent of
  // feature activation order. No module replaces another module's open hook.
  const settingsOpenHooks = new Map();
  let assemblingSettings = false;
  runtime.registerSettingsHook = (id, order, build) => {
    if (typeof build !== "function")
      throw new TypeError("Settings hook must be callable");
    const hook = { order, build };
    settingsOpenHooks.set(id, hook);
    runtime.invalidateSettingsLayout?.();
    const modal = document.getElementById("zentral-settings-modal");
    if (!assemblingSettings && modal?.getAttribute("data-open") === "true")
      assembleSettings(modal);
    return () => {
      if (settingsOpenHooks.get(id) === hook) {
        settingsOpenHooks.delete(id);
        runtime.invalidateSettingsLayout?.();
      }
    };
  };
  function assembleSettings(modal) {
    if (!modal || assemblingSettings) return;
    const failures = [];
    runtime.settingsLayoutStatus = { stage: "building controls", failures };
    assemblingSettings = true;
    try {
      for (const [id, hook] of [...settingsOpenHooks].sort(
        (a, b) => a[1].order - b[1].order,
      )) {
        try {
          hook.build();
        } catch (error) {
          failures.push({ owner: id, error: String(error) });
          console.error("[Zentral] Settings controls failed:", id, error);
        }
      }
    } finally {
      assemblingSettings = false;
    }
    runtime.settingsLayoutStatus.stage = "arranging categories";
    try {
      organizeNativeSettings(modal);
      runtime.settingsLayoutStatus.stage = failures.length
        ? "ready with fallback controls"
        : "ready";
    } catch (error) {
      runtime.settingsLayoutStatus.stage = "failed";
      runtime.settingsLayoutStatus.error = String(error);
      throw error;
    }
    // The language this window's texts were built in (see "Settings window language" below).
    try { modal.dataset.settingsLang = settingsLanguage(); } catch (_) {}
  }
  disposers.push(() => settingsOpenHooks.clear());
  const settingsLayouts = new WeakMap();
  let settingsLayoutRevision = 0;
  runtime.invalidateSettingsLayout = () => {
    settingsLayoutRevision++;
  };
  // Schema items with "control": "slider" (integer with numeric {min,max,unit}) or "color" (#RRGGBB text)
  // get a slider / colour picker and a Reset button. The "off" value (numeric.min for a slider, "" for a
  // colour) means "no override", so the module keeps its own default there. Sine shows the same pref as
  // a plain text box; both write the same preference.
  // UI4.9: a value and its unit read as one phrase, and the phrase needs a space: "7 days", not "7days". The two
  // exceptions are the ones typography keeps tight — a percentage and a pixel count are read as one token.
  const TIGHT_UNITS = Object.freeze(["%", "px"]);
  function formatSchemaValue(value, unit) {
    const text = String(value ?? "").trim();
    if (!text) return "";
    const suffix = String(unit ?? "").trim();
    if (!suffix) return text;
    if (TIGHT_UNITS.includes(suffix)) return text + suffix;
    return text + " " + suffix;
  }

  function createSchemaControlRow(item, row) {
    const key = item.property;
    row.classList.add("zs-schema-control");
    const left = document.createElement("div");
    left.className = "zs-label-container";
    const label = document.createElement("span");
    label.className = "zs-label";
    // Translate the whole English label first (the table is keyed by it, units in brackets included), then drop the
    // trailing "(px, 8-40)"-style note, which the value readout shows instead.
    const fullLabel = settingsText(item.label);
    label.textContent = fullLabel.replace(/\s*\([^)]*\)\s*$/, "") || fullLabel;
    left.appendChild(label);
    const reset = document.createElement("button");
    reset.type = "button";
    reset.className = "zs-reset-btn";
    reset.textContent = settingsText("Default");
    reset.style.cssText = "padding:3px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.18);background:transparent;color:inherit;cursor:pointer;flex:none";
    const input = document.createElement("input");
    const box = document.createElement("div");
    box.style.cssText = "display:flex;align-items:center;gap:10px;flex:1 1 auto;justify-content:flex-end;min-width:0";
    let readout = null;
    const isSlider = item.control === "slider";
    const off = isSlider ? item.numeric.min : "";
    const unit = isSlider ? item.numeric.unit || "" : "";
    if (isSlider) {
      input.type = "range";
      input.min = String(item.numeric.min + 1);
      input.max = String(item.numeric.max);
      input.step = "1";
      input.style.cssText = "flex:1 1 140px;min-width:80px;max-width:320px";
      readout = document.createElement("span");
      readout.style.cssText = "min-width:5.5em;text-align:right;opacity:.85";
      box.append(input, readout);
    } else {
      input.type = "color";
      input.style.cssText = "width:36px;height:26px;padding:0;border:1px solid rgba(255,255,255,.15);border-radius:8px;background:transparent;cursor:pointer";
      box.append(input);
    }
    box.append(reset);
    const current = () => Core.getPref(key, item.defaultValue);
    const show = () => {
      const value = current();
      const isOff = isSlider ? !(Number(value) > off) : !/^#[0-9a-f]{6}$/i.test(String(value));
      if (isSlider) {
        if (!isOff) input.value = String(value);
        readout.textContent = isOff ? settingsText("Default") : formatSchemaValue(value, unit);
      } else if (!isOff) input.value = String(value).toLowerCase();
      row.dataset.schemaOff = isOff ? "true" : "false";
      reset.disabled = isOff;
    };
    input.addEventListener("input", () => {
      Core.setPref(key, isSlider ? Number(input.value) : input.value.toLowerCase());
      show();
    });
    reset.addEventListener("click", () => {
      Core.setPref(key, off);
      show();
    });
    row._sync = show;
    show();
    row.append(left, box);
    return row;
  }
  function syncSchemaSetting(item, row) {
    if (row._sync) return row._sync();
    const input = row.querySelector("input, select");
    if (!input || document.activeElement === input) return;
    const value = Core.getPref(item.property, item.defaultValue);
    if (input.type === "checkbox") {
      if (input.checked !== value) input.checked = value;
    } else {
      if (
        item.type === "dropdown" &&
        ![...input.options].some((option) => option.value === String(value))
      ) {
        const option = document.createElement("option");
        option.value = String(value);
        option.textContent = String(value) + " (current)";
        input.appendChild(option);
      }
      if (input.value !== String(value)) input.value = value;
    }
  }
  function createSchemaSetting(item, meta) {
    const key = item.property;
    const row = document.createElement("div");
    row.className = "zs-row zs-schema-row";
    row.dataset.settingKey = key;
    row.dataset.settingsOwner = meta.owner;
    row.dataset.schemaFallback = "true";
    if (item.control === "slider" || item.control === "color")
      return createSchemaControlRow(item, row);
    const label = document.createElement("label");
    label.className = "zs-label";
    label.textContent = settingsText(item.label);
    const input = document.createElement(
      item.type === "dropdown" ? "select" : "input",
    );
    input.id = "zs-schema-" + key.replace(/[^a-z0-9_-]/gi, "-");
    label.htmlFor = input.id;
    input.setAttribute("aria-label", settingsText(item.label));
    if (item.type === "dropdown") {
      input.className = "zs-select-input";
      for (const option of item.options || []) {
        const el = document.createElement("option");
        el.value = String(option.value);
        el.textContent = settingsText(option.label);
        input.appendChild(el);
      }
    } else {
      input.type =
        item.type === "checkbox"
          ? "checkbox"
          : typeof item.defaultValue === "number"
            ? "number"
            : "text";
      if (input.type !== "checkbox") input.className = "zs-text-input";
    }
    input.addEventListener("change", () => {
      let value = input.type === "checkbox" ? input.checked : input.value;
      if (typeof item.defaultValue === "number") value = Number(value);
      const valid =
        (typeof value !== "number" || Number.isInteger(value)) &&
        (!item.label.includes("#RRGGBB") || /^#[0-9a-fA-F]{6}$/.test(value));
      input.setCustomValidity(
        valid
          ? ""
          : settingsText("Enter a valid value; the previous setting is still saved."),
      );
      if (!valid) {
        input.reportValidity?.();
        return;
      }
      if (
        key === "zen.workspace.bgalazka.look.palette_mode" &&
        runtime.panelContext?.setLookPaletteMode
      )
        runtime.panelContext.setLookPaletteMode(value);
      else {
        Core.setPref(key, value);
        runtime.panelContext?.syncSettingsAfterImport?.(key);
      }
    });
    row.appendChild(label);
    if (item.type === "checkbox") {
      const control = document.createElement("label");
      control.className = "zs-switch";
      const slider = document.createElement("span");
      slider.className = "zs-slider";
      control.append(input, slider);
      row.appendChild(control);
    } else row.appendChild(input);
    return row;
  }
  function ensureSettingsCoverage(modal) {
    const present = new Map(
      [...modal.querySelectorAll("[data-setting-key]")].map((row) => [
        row.dataset.settingKey,
        row,
      ]),
    );
    const fallbacks = [];
    for (const item of SETTINGS_SCHEMA) {
      const key = item.property,
        meta = settingsMetadata(item);
      if (
        !key ||
        !settingsItemAvailable(item) ||
        ["modules", "addons"].includes(meta.category)
      )
        continue;
      const old = present.get(key);
      if (old && !old.dataset.schemaFallback) continue;
      const row = old || createSchemaSetting(item, meta);
      if (!old) {
        const content =
          meta.category === "logging"
            ? modal.querySelector("#zs-panel-diagnostics")
            : ensureSettingsSection(modal, meta.category, meta.section);
        content?.appendChild(row);
      }
      syncSchemaSetting(item, row);
      fallbacks.push({ item, row });
    }
    return fallbacks;
  }
  function ensureFeatureShortcuts(modal) {
    // Each entry maps a preference to the section that receives a copy of its
    // row. The row edits the same preference as the original, so no new key or
    // second owner exists. Start here receives copies of the main switches and
    // of "Hide Unattached App Controls" (hides the empty standalone apps box).
    const destinations = {
      "zen.workspace.zentral.notes.enabled": ["essentials", "Essential features"],
      "zen.workspace.zentral.widgets.enabled": ["essentials", "Essential features"],
      "zen.workspace.zentral.boost.enabled": ["essentials", "Essential features"],
      "zen.workspace.bgalazka.hide_unattached_app_controls": [
        "essentials",
        "Essential features",
      ],
      "zen.workspace.apps.sidebar.enabled": [
        "apps",
        "Launcher grid & placement",
      ],
      "zen.workspace.tabgroups.enabled": [
        "tab-groups",
        "Group behavior & indicators",
      ],
      "zen.workspace.zentral.video_preview.enabled": [
        "video-playback",
        "Playback & captions",
      ],
      "zen.workspace.zentral.startup.enabled": [
        "startup",
        "Panel background loading",
      ],
      "zen.workspace.bgalazka.corner_tiles": [
        "tab-panels",
        "Launchers, loaded state & badges",
      ],
      "zen.workspace.bgalazka.web_toolbar_enabled": [
        "theme-details",
        "Navigation toolbar",
      ],
      "zen.workspace.bgalazka.mmb_unload_normal_tabs": [
        "shortcuts",
        "Panel shortcuts & mouse actions",
      ],
    };
    const shortcuts = [];
    const existing = new Map(
      [...modal.querySelectorAll("[data-shortcut-key]")].map((row) => [
        row.dataset.shortcutKey,
        row,
      ]),
    );
    for (const item of SETTINGS_SCHEMA) {
      const destination = destinations[item.property];
      if (!destination || !settingsItemAvailable(item)) continue;
      // The catalog removes empty/failed owner sections. Optional shortcuts must
      // not abort the entire settings layout when their destination is absent.
      const category = SETTINGS_ORGANIZATION.categories.find(
        (category) => category.id === destination[0],
      );
      if (
        !category?.sections.some((section) => section.label === destination[1])
      )
        continue;
      const meta = settingsMetadata(item);
      let row = existing.get(item.property);
      if (!row) {
        row = createSchemaSetting(item, meta);
        delete row.dataset.settingKey;
        delete row.dataset.schemaFallback;
        row.dataset.shortcutKey = item.property;
        const input = row.querySelector("input");
        input.id += "-shortcut";
        row.querySelector("label").htmlFor = input.id;
        input.addEventListener("change", () => {
          for (const original of modal.querySelectorAll("[data-setting-key]"))
            if (original.dataset.settingKey === item.property)
              syncSchemaSetting(item, original);
        });
      }
      const section = ensureSettingsSection(modal, ...destination);
      if (row.parentElement !== section) {
        // Start here keeps its copy after the main switches; other sections
        // show their shortcut first, directly under the heading.
        if (destination[0] === "essentials") section.appendChild(row);
        else section.insertBefore(row, section.children[1] || null);
      }
      syncSchemaSetting(item, row);
      shortcuts.push({ item, row });
    }
    return shortcuts;
  }
  function orderSettingsNodes(parent, nodes) {
    const wanted = new Set(nodes);
    const existing = [...parent.children].filter((node) => wanted.has(node));
    if (
      existing.length === nodes.length &&
      existing.every((node, index) => node === nodes[index])
    )
      return;
    for (const node of nodes) parent.appendChild(node);
  }
  // The hand-written settings markup (Apps, Groups, Diagnostics, Backup...) is plain HTML with English text. After
  // every organize pass its text nodes and title/placeholder/aria-label attributes are translated by exact match
  // (surrounding spaces kept), once per node. Text that is not in the table is left alone; English does nothing.
  const settingsTranslated = new WeakSet();
  function translateSettingsDom(root) {
    try {
      const code = settingsLanguage();
      if (!root || code === "en") return;
      const table = settingsTable(code);
      if (!table) return;
      const has = (text) => Object.prototype.hasOwnProperty.call(table, text) && typeof table[text] === "string";
      const walker = document.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (settingsTranslated.has(node)) continue;
        const tag = node.parentElement?.localName;
        if (tag === "script" || tag === "style" || tag === "textarea") continue;
        const raw = node.nodeValue || "";
        const text = raw.replace(/\s+/g, " ").trim();
        if (text && has(text)) {
          const lead = raw.match(/^\s*/)[0], tail = raw.match(/\s*$/)[0];
          node.nodeValue = lead + table[text] + tail;
        }
        settingsTranslated.add(node);
      }
      for (const element of root.querySelectorAll("[title], [placeholder], [aria-label]"))
        for (const name of ["title", "placeholder", "aria-label"]) {
          const value = element.getAttribute(name);
          if (value && has(value.replace(/\s+/g, " ").trim())) element.setAttribute(name, table[value.replace(/\s+/g, " ").trim()]);
        }
    } catch (error) {
      console.warn("[Zentral] Settings translation pass failed", error);
    }
  }
  function organizeNativeSettings(modal) {
    organizeNativeSettingsCore(modal);
    translateSettingsDom(modal);
  }
  function organizeNativeSettingsCore(modal) {
    if (assemblingSettings) return;
    if (!modal?.querySelector(".zs-body")) return;
    const layout = settingsLayouts.get(modal);
    if (
      layout?.revision === settingsLayoutRevision &&
      layout.schemaLength === SETTINGS_SCHEMA.length &&
      layout.rowCount === modal.querySelectorAll("[data-setting-key]").length
    ) {
      for (const { item, row } of layout.fallbacks)
        syncSchemaSetting(item, row);
      syncAppearanceNavigation(modal);
      try {
        releaseLab?.render(modal);
      } catch (error) {
        console.warn("[Zentral] Release settings refresh", error);
      }
      return;
    }
    const bar = modal.querySelector(".zs-tab-bar");
    // Existing controls are moved, preserving their handlers, recorder state,
    // live saves, and parent visibility rules. No preference values are rewritten.
    for (const [id, category] of [
      ["zs-ag-col", "apps"],
      ["zs-tg-col", "tab-groups"],
    ]) {
      const column = modal.querySelector("#" + id);
      if (column) {
        if (
          !SETTINGS_ORGANIZATION.categories.some((item) => item.id === category)
        ) {
          column.hidden = true;
          continue;
        }
        const target = ensureSettingsCategory(modal, category).content;
        if (column.parentElement !== target) target.appendChild(column);
      }
    }
    const baseKeys = {
      "zs-ag-enabled": "apps.sidebar.enabled",
      "zs-ag-placement": "apps.sidebar.placement",
      "zs-apps-row": "apps.sidebar.apps_per_row",
      "zs-max-rows": "apps.sidebar.max_rows",
      "zs-max-apps": "apps.sidebar.max_apps",
      "zs-hide-utility-section": "apps.sidebar.hide_utility_section",
      "zs-ag-autohide": "apps.sidebar.autohide",
      "zs-panel-width": "apps.sidebar.width",
      "zs-anim-type": "apps.sidebar.animation_type",
      "zs-anim-speed": "apps.sidebar.animation_speed",
      "zs-insta-peek-shortcut": "apps.insta_peek.shortcut",
      "zs-tg-enabled": "tabgroups.enabled",
      "zs-tg-collapse": "tabgroups.collapse_on_launch",
      "zs-tg-thumbnails": "tabgroups.thumbnails",
      "zs-tg-chevron": "tabgroups.show_chevron",
      "zs-tg-indicator-type": "tabgroups.indicator_type",
      "zs-tg-opacity": "tabgroups.label_opacity",
    };
    for (const [id, suffix] of Object.entries(baseKeys)) {
      const input = modal.querySelector("#" + id);
      const row = input?.closest(".zs-row, .zs-stacked-slider");
      if (row) row.dataset.settingKey = "zen.workspace." + suffix;
    }
    // Ensure even advanced settings absent from legacy UI have a category route.
    for (const category of SETTINGS_ORGANIZATION.categories) {
      if (category.id === "logging" || !settingsCategoryAvailable(category))
        continue;
      const target = ensureSettingsCategory(modal, category.id);
      if (
        ["modules", "addons"].includes(category.id) &&
        !target.content.children.length
      ) {
        const route = document.createElement("button");
        route.type = "button";
        route.textContent =
          category.id === "modules"
            ? settingsText("Manage modules and CSS files")
            : settingsText("Manage local add-ons");
        route.addEventListener("click", () => openManager(category.id));
        target.content.appendChild(route);
      }
    }
    for (const [id, key] of Object.entries({
      enabled: "zen.workspace.zentral.debug",
      full: "zen.workspace.zentral.debug.full",
      core: "zen.workspace.zentral.debug.core",
      tabs: "zen.workspace.zentral.debug.tabs",
      apps: "zen.workspace.zentral.debug.apps",
      menus: "zen.workspace.zentral.debug.menus",
      layout: "zen.workspace.zentral.debug.layout",
      path: "zentral.logger.path",
    })) {
      const row = modal
        .querySelector("#zs-pref-logger-" + id)
        ?.closest(".zs-row");
      if (row) row.dataset.settingKey = key;
    }
    // A late feature UI replaces a temporary schema row without duplicate controls.
    const videoKeys = new Set(
      [
        ...modal.querySelectorAll(
          '[data-video-settings="row"][data-setting-key]',
        ),
      ].map((row) => row.dataset.settingKey),
    );
    for (const row of modal.querySelectorAll("[data-setting-key]"))
      if (
        videoKeys.has(row.dataset.settingKey) &&
        row.dataset.videoSettings !== "row"
      )
        row.remove();
    const realKeys = new Set(
      [...modal.querySelectorAll("[data-setting-key]")]
        .filter((row) => !row.dataset.schemaFallback)
        .map((row) => row.dataset.settingKey),
    );
    for (const row of modal.querySelectorAll("[data-schema-fallback]"))
      if (realKeys.has(row.dataset.settingKey)) row.remove();
    const seen = new Set();
    const units = new Set();
    for (const row of [...modal.querySelectorAll("[data-setting-key]")]) {
      const meta = SETTINGS_ORGANIZATION.settings[row.dataset.settingKey];
      if (!meta) {
        setSettingsUnavailable(row, true);
        continue;
      }
      const category = SETTINGS_ORGANIZATION.categories.find(
        (category) => category.id === meta.category,
      );
      if (
        !category?.sections.some((section) => section.label === meta.section)
      ) {
        setSettingsUnavailable(row, true);
        continue;
      }
      if (meta.category === "logging") continue;
      if (row.dataset.videoSettings === "row") {
        const segment = ensureSettingsSection(
          modal,
          meta.category,
          meta.section,
        );
        if (row.parentElement !== segment) segment.appendChild(row);
        continue;
      }
      // Video's complex controls are grouped by its own module. Its shared
      // appearance controls use the same category identity and lifecycle.
      if (seen.has(row.dataset.settingKey)) {
        row.remove();
        continue;
      }
      seen.add(row.dataset.settingKey);
      row.dataset.settingsOwner = meta.owner;
      let unit = row;
      for (
        let parent = row.parentElement;
        parent && !parent.classList.contains("zs-section-content");
        parent = parent.parentElement
      ) {
        if (
          !parent.classList.contains("zs-conditional-group") &&
          !parent.classList.contains("zs-look-group")
        )
          continue;
        const members = [...parent.querySelectorAll("[data-setting-key]")];
        if (
          members.every((member) => {
            const memberMeta =
              SETTINGS_ORGANIZATION.settings[member.dataset.settingKey];
            return (
              memberMeta?.category === meta.category &&
              memberMeta.section === meta.section
            );
          })
        )
          unit = parent;
      }
      if (units.has(unit)) continue;
      units.add(unit);
      const segment = ensureSettingsSection(modal, meta.category, meta.section);
      if (unit.parentElement !== segment) segment.appendChild(unit);
    }
    const fallbacks = ensureSettingsCoverage(modal);
    fallbacks.push(...ensureFeatureShortcuts(modal));
    // Non-setting actions and explanatory status remain next to their controls.
    for (const [selector, category] of [
      [".zs-look-themes, .zs-look-transfer", "theme"],
      [".zs-full-backup", "essentials"],
      [".zs-extension-presets", "recovery"],
      ["#zs-addon-host-inspection", "compatibility"],
    ]) {
      const target = modal.querySelector(
        "#zs-panel-organized-" + category + " .zs-organized-content",
      );
      if (target)
        for (const node of [...modal.querySelectorAll(selector)])
          if (
            node.classList.contains("zs-full-backup") ||
            (category === "theme" && node.classList.contains("zs-look-themes"))
          ) {
            if (target.firstChild !== node)
              target.insertBefore(node, target.firstChild);
          } else if (
            category === "theme" &&
            node.classList.contains("zs-look-transfer")
          ) {
            if (target.lastChild !== node) target.appendChild(node);
          } else if (node.parentElement !== target && !target.contains(node))
            target.appendChild(node);
    }
    // Only retire the old extension pages once their controls were built.
    for (const button of modal.querySelectorAll(
      '#zs-tab-btn-bgalazka, [id^="zs-tab-btn-extension-"]',
    )) {
      button.hidden = true;
      button.setAttribute("data-active", "false");
    }
    const original = modal.querySelector('.zs-tab-btn[data-tab="settings"]');
    if (original) {
      original.hidden = true;
      original.setAttribute("data-active", "false");
    }
    for (const panel of modal.querySelectorAll(
      "#zs-panel-settings, #zs-panel-bgalazka, .zs-extension-subpanel",
    ))
      panel.setAttribute("data-active", "false");
    const logs = modal.querySelector('.zs-tab-btn[data-tab="diagnostics"]');
    if (logs) {
      logs.replaceChildren(
        settingsIcon("list"),
        document.createTextNode("Logs & Diagnostics"),
      );
      logs.dataset.settingsCategory = "logging";
      logs.hidden = !settingsModuleLoaded("logger");
    }
    const logPanel = modal.querySelector("#zs-panel-diagnostics");
    if (logPanel) logPanel.dataset.settingsCategory = "logging";
    const ranks = new Map(
      SETTINGS_SCHEMA.map((item, index) => [item.property, index]),
    );
    const rankCache = new WeakMap();
    const rank = (node) => {
      if (!rankCache.has(node))
        rankCache.set(
          node,
          Math.min(
            ...[node, ...node.querySelectorAll("[data-setting-key]")].map(
              (row) => ranks.get(row.dataset.settingKey) ?? Infinity,
            ),
          ),
        );
      return rankCache.get(node);
    };
    for (const category of SETTINGS_ORGANIZATION.categories) {
      const target = modal.querySelector("#zs-panel-organized-" + category.id);
      const button = modal.querySelector(
        "#zs-tab-btn-organized-" + category.id,
      );
      if (!target || !button) continue;
      const available = settingsCategoryAvailable(category);
      button.hidden = !available;
      if (!available) target.setAttribute("data-active", "false");
      for (const row of target.querySelectorAll("[data-settings-owner]"))
        setSettingsUnavailable(
          row,
          !settingsModuleLoaded(row.dataset.settingsOwner),
        );
      const sectionOrder = new Map(
        category.sections.map((section, index) => [section.label, index]),
      );
      const content = target.querySelector(".zs-organized-content");
      for (const segment of content.querySelectorAll(".zs-category-segment")) {
        const definition = category.sections.find(
          (section) => section.label === segment.dataset.settingsSection,
        );
        segment.hidden =
          !category.external &&
          !category.virtual &&
          !definition?.virtual &&
          !definition?.properties.some((property) =>
            settingsItemAvailable({ property }),
          );
        // Move whole units so conditional groups and their event handlers remain intact.
        orderSettingsNodes(
          segment,
          [...segment.children]
            .filter((node) => !["h4", "summary"].includes(node.localName))
            .sort((a, b) => rank(a) - rank(b)),
        );
      }
      const sections = [...content.children].filter((node) =>
        node.classList.contains("zs-category-segment"),
      );
      orderSettingsNodes(
        content,
        sections.sort(
          (a, b) =>
            (sectionOrder.get(a.dataset.settingsSection) ?? Infinity) -
            (sectionOrder.get(b.dataset.settingsSection) ?? Infinity),
        ),
      );
      if (category.id === "theme") {
        const transfer = content.querySelector(".zs-look-transfer");
        if (transfer && content.lastChild !== transfer)
          content.appendChild(transfer);
      }
    }
    for (const heading of bar.querySelectorAll(".zs-category-heading"))
      heading.remove();
    let group = null;
    for (const definition of SETTINGS_ORGANIZATION.categories) {
      const button =
        definition.id === "logging"
          ? logs
          : modal.querySelector("#zs-tab-btn-organized-" + definition.id);
      if (!button || button.hidden) continue;
      if (group !== definition.group) {
        group = definition.group;
        const heading = document.createElement("span");
        heading.className = "zs-category-heading";
        heading.textContent = settingsText(group);
        bar.appendChild(heading);
      }
      bar.appendChild(button);
    }
    if (!bar.dataset.organizedGuard) {
      bar.dataset.organizedGuard = "true";
      bar.addEventListener(
        "click",
        (event) => {
          const clicked = event.target.closest?.(".zs-tab-btn");
          if (clicked?.dataset.settingsCategory)
            selectSettingsCategory(modal, clicked.dataset.settingsCategory);
        },
        true,
      );
    }
    if (!modal.dataset.settingsStarted) {
      modal.dataset.settingsStarted = "true";
      selectSettingsCategory(modal, "essentials");
    }
    if (!modal.querySelector('.zs-tab-btn[data-active="true"]:not([hidden])')) {
      const first = bar.querySelector(
        ".zs-tab-btn[data-settings-category]:not([hidden])",
      );
      if (first) selectSettingsCategory(modal, first.dataset.settingsCategory);
    }
    syncAppearanceNavigation(modal);
    if (!bar.querySelector("#zs-settings-search")) {
      const search = document.createElement("input");
      search.id = "zs-settings-search";
      search.type = "search";
      search.placeholder = settingsText("Find a setting");
      search.setAttribute("aria-label", settingsText("Search all available settings"));
      const results = document.createElement("div");
      results.id = "zs-settings-search-results";
      results.hidden = true;
      search.addEventListener("input", () => {
        results.replaceChildren();
        const query = search.value.trim().toLowerCase();
        results.hidden = !query;
        if (!query) return;
        const matches = SETTINGS_SCHEMA.filter(
          (item) =>
            item.property &&
            settingsItemAvailable(item) &&
            (
              item.label +
              " " +
              settingsText(item.label) +
              " " +
              item.property +
              " " +
              SETTINGS_ORGANIZATION.categories.find(
                (category) => category.id === settingsMetadata(item).category,
              )?.label +
              " " +
              settingsText(
                SETTINGS_ORGANIZATION.categories.find(
                  (category) => category.id === settingsMetadata(item).category,
                )?.label || "",
              )
            )
              .toLowerCase()
              .includes(query),
        );
        for (const item of matches) {
          const meta = settingsMetadata(item),
            definition = SETTINGS_ORGANIZATION.categories.find(
              (category) => category.id === meta.category,
            );
          const result = document.createElement("button");
          result.type = "button";
          result.textContent = settingsText(item.label) + " · " + settingsText(definition.label);
          result.addEventListener("click", () => {
            const row = [...modal.querySelectorAll("[data-setting-key]")].find(
              (row) => row.dataset.settingKey === item.property,
            );
            const category = modal.querySelector(
              "#zs-panel-organized-" + meta.category,
            );
            if (meta.category === "theme-details")
              modal
                .querySelector("#zs-panel-extension-look")
                ?._setPaletteMode?.("detailed");
            if (
              row &&
              category &&
              !row.closest('[data-hidden="true"], [hidden]')
            ) {
              selectSettingsCategory(modal, meta.category);
              for (
                let parent = row.parentElement;
                parent && parent !== modal;
                parent = parent.parentElement
              )
                if (parent.localName === "details") parent.open = true;
              row.scrollIntoView({ block: "center" });
              const control = row.querySelector("input, select, button");
              control?.focus();
            } else openManager(meta.category, item.property);
          });
          results.appendChild(result);
        }
        if (!matches.length)
          results.textContent = settingsText("No matching settings in loaded modules.");
      });
      bar.prepend(search, results);
    }
    try {
      releaseLab?.render(modal);
    } catch (error) {
      console.warn("[Zentral] Optional release settings view failed", error);
    }
    settingsLayouts.set(modal, {
      revision: settingsLayoutRevision,
      schemaLength: SETTINGS_SCHEMA.length,
      rowCount: modal.querySelectorAll("[data-setting-key]").length,
      fallbacks,
    });
    // Commit only after navigation, shortcuts and every category are ready.
    modal
      .querySelector(".zs-dialog")
      ?.setAttribute("data-settings-organized", "true");
  }
  function syncAppearanceNavigation(
    modal = document.getElementById("zentral-settings-modal"),
  ) {
    if (!modal) return;
    const detailed =
      document.documentElement.getAttribute("bgalazka-palette-mode") ===
      "detailed";
    const button = modal.querySelector("#zs-tab-btn-organized-theme-details");
    if (button) {
      const hidden =
        !detailed ||
        !settingsCategoryAvailable(
          SETTINGS_ORGANIZATION.categories.find(
            (c) => c.id === "theme-details",
          ),
        );
      if (button.hidden !== hidden) button.hidden = hidden;
    }
    if (
      !detailed &&
      modal.querySelector(
        '#zs-panel-organized-theme-details[data-active="true"]',
      )
    )
      selectSettingsCategory(modal, "theme");
  }
  runtime.syncAppearanceNavigation = syncAppearanceNavigation;
  runtime.organizeSettings = organizeNativeSettings;
  const refreshSettingsCategories = () => {
    settingsLayoutRevision++;
    const modal = document.getElementById("zentral-settings-modal");
    if (modal?.getAttribute("data-open") === "true")
      organizeNativeSettings(modal);
  };
  window.addEventListener("zentral-runtime-change", refreshSettingsCategories);
  disposers.push(() =>
    window.removeEventListener(
      "zentral-runtime-change",
      refreshSettingsCategories,
    ),
  );

  moduleLoader.load("loader/ZentralShared.js");
  // OW-91: one tab policy for every module that unloads a tab (TabUnload and Boost). It is a plain component, so a
  // feature that needs it reads `window.ZentralTabPolicy` (standalone builds embed the same file verbatim).
  moduleLoader.load("loader/ZentralTabPolicy.js");
  moduleLoader.load("loader/ZentralMediaPlayer.js");
  // OW-94: the pause switch every repeating feature subscribes to. Loaded here so the object exists before any feature
  // registers, and published on the runtime below under the plan's own name (`ZentralRuntime.performance`).

  const {
    Constants,
    Core,
    createSVGElement,
    SVG_STRINGS,
    WELL_KNOWN_SERVICES,
  } = moduleLoader.create("shared", { Services, runtime });
  const shellAvailable =
    settingsSupport &&
    moduleLoader.load(
      "extension/settings/controllers/ZentralSettingsShell.js",
      {
        optional: true,
        owner: "settings",
      },
    );
  const Settings = (shellAvailable
    ? moduleLoader.create(
        "settings-shell",
        {
          Services,
          Core,
          Constants,
          createSVGElement,
          SVG_STRINGS,
          WELL_KNOWN_SERVICES,
          runtime,
        },
        { optional: true },
      )
    : null) || {
    open: () => moduleLoader.showDiagnostics(),
    destroy() {},
    close() {},
  };
  // ---- Settings window language: a window follows the central language without being reopened -------------------
  // Every settings text is generated from its English key, so the only way to show a window in another language is
  // to build it again. The window therefore remembers the language it was built in (modal.dataset.settingsLang):
  // the language observer rebuilds an open window at once, and Settings.open rebuilds a closed one before it shows.
  const settingsWindowModal = () => document.getElementById("zentral-settings-modal");
  const settingsWindowStale = (modal) =>
    Boolean(modal?.dataset?.settingsLang) && modal.dataset.settingsLang !== settingsLanguage();
  // What the user was looking at, so the new window can show the same thing in the new language.
  function captureSettingsWindow(modal) {
    const state = { category: "", query: "", sections: [], scroll: [], focus: "" };
    try {
      state.category = modal.querySelector('.zs-tab-btn[data-active="true"]')?.dataset?.settingsCategory || "";
      state.query = modal.querySelector("#zs-settings-search")?.value || "";
      for (const panel of modal.querySelectorAll(".zs-tab-panel")) {
        const open = [];
        panel.querySelectorAll("details").forEach((node, index) => { if (node.open) open.push(index); });
        if (open.length) state.sections.push([panel.dataset.settingsCategory || panel.id || "", open]);
      }
      for (const node of modal.querySelectorAll(".zs-body, .zs-tab-panel"))
        if (node.scrollTop) state.scroll.push([node.classList.contains("zs-body") ? "" : node.dataset.settingsCategory || node.id || "", node.scrollTop]);
      const active = document.activeElement;
      if (active && modal.contains(active)) state.focus = active.closest?.("[data-setting-key]")?.dataset?.settingKey || active.id || "";
    } catch (error) {
      console.warn("[Zentral] Settings window state", error);
    }
    return state;
  }
  function restoreSettingsWindow(modal, state, select) {
    try {
      if (state.category) select(modal, state.category);
      for (const [key, open] of state.sections) {
        const panel = key ? modal.querySelector(`.zs-tab-panel[data-settings-category="${key}"]`) || modal.querySelector("#" + key) : null;
        if (!panel) continue;
        panel.querySelectorAll("details").forEach((node, index) => { if (open.includes(index)) node.open = true; });
      }
      const search = modal.querySelector("#zs-settings-search");
      if (search && state.query) {
        search.value = state.query;
        search.dispatchEvent(new Event("input"));
      }
      for (const [key, top] of state.scroll) {
        const node = key ? modal.querySelector(`.zs-tab-panel[data-settings-category="${key}"]`) || modal.querySelector("#" + key) : modal.querySelector(".zs-body");
        if (node) node.scrollTop = top;
      }
      if (state.focus) {
        const node = state.focus.includes(".")
          ? modal.querySelector(`[data-setting-key="${state.focus}"] input, [data-setting-key="${state.focus}"] select, [data-setting-key="${state.focus}"] button`)
          : modal.querySelector("#" + (globalThis.CSS?.escape?.(state.focus) ?? state.focus));
        node?.focus?.();
      }
    } catch (error) {
      console.warn("[Zentral] Settings window state", error);
    }
  }
  function rebuildSettingsWindow() {
    const old = settingsWindowModal();
    if (!old || typeof Settings.recreate !== "function") return false;
    const state = captureSettingsWindow(old);
    Settings.recreate(); // removes the old window and opens a new one (through the Settings.open wrapper)
    const modal = settingsWindowModal();
    if (!modal) return false;
    restoreSettingsWindow(modal, state, selectSettingsCategory);
    return true;
  }
  let settingsRetranslateTimer = null;
  function scheduleSettingsRetranslate() {
    if (settingsRetranslateTimer !== null) return;
    // After the change event that set the preference has finished (the language row is inside the window).
    settingsRetranslateTimer = setTimeout(() => {
      settingsRetranslateTimer = null;
      const modal = settingsWindowModal();
      if (modal?.getAttribute("data-open") === "true" && settingsWindowStale(modal)) rebuildSettingsWindow();
    }, 0);
  }
  const openNativeSettings = Settings.open.bind(Settings);
  Settings.open = function (...args) {
    const existing = settingsWindowModal();
    if (settingsWindowStale(existing) && rebuildSettingsWindow()) return;
    const result = openNativeSettings(...args);
    assembleSettings(settingsWindowModal());
    return result;
  };
  const settingsLanguageObserver = {
    observe() {
      settingsLanguageCache = { at: 0, code: "en" }; // the next read sees the new value
      scheduleSettingsRetranslate();
      window.dispatchEvent?.(new CustomEvent("zentral-language-change"));
    },
  };
  try {
    Services.prefs.addObserver(SETTINGS_LANGUAGE_PREF, settingsLanguageObserver);
  } catch (_) {}
  disposers.push(() => {
    if (settingsRetranslateTimer !== null) {
      clearTimeout(settingsRetranslateTimer);
      settingsRetranslateTimer = null;
    }
    try { Services.prefs.removeObserver(SETTINGS_LANGUAGE_PREF, settingsLanguageObserver); } catch (_) {}
  });
  disposers.push(() => Settings.destroy());
  window.Zentral = { Core, Settings };
  // B7/OW-94: the panel layer, for a module that is not a part whose context it is (Boost reads it to put panel
  // records to sleep and to set their background mode). It is populated when the `panels` feature activates, so a
  // getter is the only honest shape: a value copied here would be `null` forever, which is what a reader saw before.
  Object.defineProperty(window.Zentral, "Panels", {
    configurable: true,
    enumerable: true,
    get: () => runtime.panelContext || null,
  });
  window.ZentralSettingsInstance = Settings;
  runtime.shared = {
    Constants,
    Core,
    createSVGElement,
    SVG_STRINGS,
    WELL_KNOWN_SERVICES,
  };
  const extensionSettingsAvailable =
    settingsSupport &&
    moduleLoader.load(
      "extension/settings/controllers/ZentralFeatureSettings.js",
      { optional: true, owner: "extension-settings" },
    );
  if (extensionSettingsAvailable)
    moduleLoader.create(
      "feature-settings",
      {
        Services,
        ZentralRuntime,
        Core,
        Settings,
        Constants,
        organizeNativeSettings,
        validPanelBackingSteps,
        SETTINGS_SCHEMA,
        SETTINGS_ORGANIZATION,
        selectSettingsCategory,
        arcSidebarPref,
        arcLibraryPref,
      },
      { optional: true },
    );
  // UI-only native controls join the shared settings assembly before layout.
  // Their browser preferences are deliberately outside SETTINGS_SCHEMA/defaults.
  if (
    settingsSupport &&
    moduleLoader.load(
      "extension/settings/controllers/ZentralNativeBrowserSettings.js",
      { optional: true, owner: "settings" },
    )
  )
    moduleLoader.create(
      "native-browser-settings",
      { Services, runtime, disposers },
      { optional: true },
    );
  const developerAvailable =
    settingsSupport &&
    moduleLoader.load(
      "extension/settings/controllers/ZentralDeveloperSettings.js",
      { optional: true, owner: "settings" },
    );
  const developer = developerAvailable
    ? moduleLoader.create(
        "developer-settings",
        {
          Services,
          Core,
          Settings,
          runtime,
          records,
          styles,
          MANIFEST,
          CSS_MANIFEST,
          SETTINGS_SCHEMA,
          SETTINGS_ORGANIZATION,
          getPref,
          setPref,
          enabled,
          unsafeCoreDisabled,
          protectedModules,
          protectedCSS,
          PREF,
          ROOT,
          VERSION,
          disposers,
          settingsMetadata,
          settingsItemAvailable,
          selectSettingsCategory,
          organizeNativeSettings,
          validateAddons,
          unsafeCorePref,
        },
        { optional: true },
      )
    : null;
  function openManager(...args) {
    return developer
      ? developer.openManager(...args)
      : moduleLoader.showDiagnostics();
  }
  function validateAddons(list) {
    if (!Array.isArray(list)) throw new Error("Add-ons must be an array");
    const known = new Set(MANIFEST.map((m) => m.id));
    for (const x of list) {
      if (!x || !/^addon-[a-z0-9-]+$/.test(x.id) || known.has(x.id))
        throw new Error("Use a unique id starting with addon-");
      if (
        !/^(?:JS|CSS|settings|loader|zentral|extension|additional)\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+(?:\.uc)?\.js$/.test(
          x.file,
        )
      )
        throw new Error(
          "Add-on JS must use a local JS/, loader/, zentral/, extension/ or additional/ path",
        );
      if (x.requires && !Array.isArray(x.requires))
        throw new Error("requires must be an array");
      if (
        x.css &&
        (!Array.isArray(x.css) ||
          x.css.some(
            (p) =>
              !/^(?:CSS|loader|zentral|extension|additional)\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.css$/.test(
                p,
              ),
          ))
      )
        throw new Error(
          "CSS must use local CSS/, loader/, zentral/, extension/ or additional/ stylesheet paths",
        );
      known.add(x.id);
    }
    return list;
  }
  // Base-feature toggles own their sheets as well as their JavaScript hooks.
  // A sheet is in the window while one of its owners is available. No owner at all means "always" (the appearance
  // and tab-density sheets) — except in an inert window (P4), where only what an always-on feature owns is loaded.
  function ownerStylesAvailable(owners) {
    if (startupInert) return owners.some((id) => alwaysOn.has(id));
    if (!owners.length) return true;
    return owners.some((id) =>
      id === "settings"
        ? moduleLoader.has("settings-shell")
        : availability.get(id) !== false &&
          ["registered", "initializing", "active", "dormant"].includes(
            records.get(id)?.state,
          ),
    );
  }
  function syncOwnerStyles(id) {
    for (const row of styles.values()) {
      const owners = row.owners || (row.owner ? [row.owner] : []);
      if (!owners.includes(id)) continue;
      const available = ownerStylesAvailable(owners);
      if (!available && row.state === "loaded") {
        try {
          window.windowUtils.removeSheet(
            row.uri,
            window.windowUtils.USER_SHEET,
          );
          row.state = "blocked";
          row.reason = "Owner feature disabled";
        } catch (error) {
          console.warn(
            "[Zentral] Could not remove owner stylesheet",
            row.id,
            error,
          );
        }
      } else if (available && row.state === "blocked") {
        loadCSS(row);
      }
    }
  }
  async function loadCSS(spec) {
    if (stopped) return;
    const row = { ...spec, state: "loading" };
    styles.set(spec.id, row);
    const owners = spec.owners || (spec.owner ? [spec.owner] : []);
    if (!ownerStylesAvailable(owners)) {
      row.state = "blocked";
      row.reason = startupInert
        ? "Hardcore level 3: Zentral is switched off in this window"
        : "Owner source unavailable or disabled";
      return;
    }

    if (
      !(
        protectedCSS.has(spec.legacyControl || spec.id) && !unsafeCoreDisabled()
      ) &&
      !getPref(
        PREF + "css." + (spec.legacyControl || spec.id) + ".enabled",
        true,
      )
    ) {
      row.state = "disabled";
      return;
    }
    try {
      row.uri = Services.io.newURI(ROOT + spec.file);
      window.windowUtils.loadSheet(row.uri, window.windowUtils.USER_SHEET);
      row.state = "loaded";
      disposers.push(() => {
        try {
          window.windowUtils.removeSheet(
            row.uri,
            window.windowUtils.USER_SHEET,
          );
        } catch (_) {}
      });
    } catch (e) {
      row.state = "failed";
      row.error = String(e);
      console.error("[Zentral] Stylesheet failed:", spec.file, e);
    }
  }
  // Resume features when an initially disabled base engine becomes available.
  let activating = false,
    activationRequested = false;
  let numericSync = null;
  let numericRanges = new Map();
  function startNumericPrefSync() {
    if (numericSync || stopped) return;
    try {
      const items = JSON.parse(
        moduleLoader.readText("loader/numeric-prefs.json", "numeric-prefs"),
      );
      numericRanges = new Map(items.map((item) => [item.key, { min: item.min, max: item.max }]));
      numericSync = createNumericPrefSync({
        Services,
        items,
        warn: (error) => console.warn("[Zentral] numeric preference sync", error),
      });
      disposers.push(() => {
        numericSync?.destroy();
        numericSync = null;
      });
    } catch (error) {
      // Missing or unreadable list: Sine's free fields simply do not sync.
      console.warn("[Zentral] numeric preference sync unavailable", error);
    }
  }

  // The one rule for "may this row start", shared by the activation loop and the sweep that reports blocked rows.
  // These used to be two copies that disagreed: the activation loop accepted a source that was `registered`, `active`
  // or `blocked`, while the sweep demanded `active`, so a row was reported `blocked — geometry=stopped, ...` while the
  // loop below was perfectly willing to start it. A `source` is a part of the coordinator itself; a part that is not
  // running is exactly what the coordinator starts, so `stopped` is startable too (and unused parts start that way).
  const STARTABLE_SOURCE_STATES = ["registered", "active", "blocked", "stopped"];
  const unmetDependencies = (r) => {
    const partsById = new Map(MANIFEST.filter((m) => m.part).map((m) => [m.id, m]));
    return [...(r.requires || []), ...(r.sources || [])].filter((id) => {
      const state = records.get(id)?.state;
      const part = partsById.get(id);
      if (part) return !part.optional && !STARTABLE_SOURCE_STATES.includes(state);
      return state !== "active";
    });
  };

  function activateReady() {
    if (!activationReady || stopped) return;
    if (activating) {
      activationRequested = true;
      return;
    }
    activating = true;
    try {
      // Topological startup with no timed retries. Independent features still start
      // when another feature is disabled, missing, throws, or has a dependency cycle.
      let progress = true;
      while (progress) {
        progress = false;
        activationRequested = false;
        for (const m of MANIFEST) {
          const r = records.get(m.id);
          if (m.part || !["registered", "blocked"].includes(r.state)) continue;
          const deps = m.requires || [],
            sourceDeps = m.sources || [];
          if (deps.some((id) => records.get(id)?.state !== "active")) continue;
          if (sourceDeps.some((id) => unmetDependencies({ sources: [id] }).length)) continue;
          // The full pack owns every feature. A separately installed standalone
          // copy (additional/<module> via Sine) must release its hooks first so
          // native Library/tab code is never hooked twice.
          try {
            window.__zentralStandalone?.[m.id]?.dispose?.();
          } catch (error) {
            console.warn("[Zentral] standalone copy cleanup", m.id, error);
          }
          const initStart = getPref("zen.workspace.zentral.debug", false) ? performance.now() : null;
          r.state = "initializing";
          const lifecycle = createFeatureScope(m.id);
          featureScopes.set(m.id, lifecycle);
          disposers.push(() => lifecycle.destroy());
          try {
            const cleanup = definitions.get(m.id).init({
              lifecycle,
              shared: runtime.shared,
              services: runtime.services,
              runtime,
            });
            if (initStart !== null) r.initMs = Math.round((performance.now() - initStart)*10)/10;
            if (cleanup && typeof cleanup.then === "function") {
              Promise.resolve(cleanup).then(
                (late) => {
                  if (typeof late === "function") lifecycle.own(late);
                  else if (late?.destroy) lifecycle.own(() => late.destroy());
                },
                (error) =>
                  console.warn("[Zentral] Rejected async init", m.id, error),
              );
              throw new Error(
                "init must be synchronous; use lifecycle.watchNative within a feature",
              );
            }
            if (typeof cleanup === "function") lifecycle.own(cleanup);
            else if (cleanup) {
              runtime.services[m.id] = cleanup;
              lifecycle.own(() => {
                if (runtime.services[m.id] === cleanup)
                  delete runtime.services[m.id];
                cleanup.destroy?.();
              });
            }
            if (stopped) {
              lifecycle.destroy();
              r.state = "stopped";
              return;
            }
            if (r.state === "failed") {
              lifecycle.destroy();
              continue;
            }
            const verify = definitions.get(m.id).verify;
            if (
              verify &&
              verify({
                runtime,
                shared: runtime.shared,
                services: runtime.services,
              }) !== true
            )
              throw new Error("Initialization postcondition failed: " + m.id);
            r.initialized = true;
            r.verified = !!verify;
            r.state = availability.get(m.id) === false ? "dormant" : "active";
            r.reason = undefined;
          } catch (e) {
            lifecycle.destroy();
            fail(r, e);
            if (m.id === "panels") {
              try {
                runtime.panelContext?.cleanupFns
                  ?.splice(0)
                  .reverse()
                  .forEach((fn) => {
                    try {
                      fn();
                    } catch (_) {}
                  });
              } catch (_) {}
              window.BgalazkaExtensionInitialized = false;
              for (const p of MANIFEST.filter((x) => x.part)) {
                const pr = records.get(p.id);
                // Not `stopped`: that is terminal for a part — only the coordinator's `runPart` moves it on, and the
                // coordinator is the thing that just failed. Leaving them `stopped` made `panels` unstartable for the
                // rest of the session (the owner's run: blocked in all three passes, `retry: still blocked`), because
                // the activation gate only accepts registered/active/blocked for a source. Reset the iterator too, or
                // `prepareParts` skips the part as already prepared and `runPart` resumes a half-run generator.
                if (pr.state !== "disabled") pr.state = "registered";
                const prepared = parts.get(p.id);
                if (prepared) prepared.iterator = null;
              }
            }
          }
          progress = true;
          emit();
        }
        progress ||= activationRequested;
      }
      for (const r of records.values())
        if (r.state === "registered" || r.state === "blocked") {
          r.state = "blocked";
          const unmet = unmetDependencies(r);
          // The owner's run reported `panels  refused (blocked) — geometry, corner-panels, panel-toolbar,
          // extension-settings, browser-integrations, panel-styles`: every source at once, which names nothing. A
          // source is only "unmet" if it is not active; say which state each one is in, so the one that actually
          // failed is visible instead of a list of six.
          r.reason = r.part
            ? "Panel coordinator did not start"
            : unmet.map((id) => id + "=" + (records.get(id)?.state || "missing")).join(", ") ||
              "Dependency cycle";
          // Name the cause, not only the dependency: `panel-enhancements` blocked on `panels` says nothing about why
          // panels is gone (the owner's run reported `blocked` for three passes with no clue in it).
          const broken = unmet.find((id) => records.get(id)?.state === "failed");
          if (broken) {
            const first = String(records.get(broken)?.error || "").split("\n")[0].trim();
            r.reason += " — " + broken + " failed" + (first ? ": " + first : "");
          }
        }
    } finally {
      activating = false;
      if (!stopped) for (const id of records.keys()) syncOwnerStyles(id);
    }
  }
  async function waitForNativeStartup() {
    const seen = new Set();
    const warnings = (runtime.nativeReadinessWarnings = []);
    let session = window.SessionStore;
    if (!session) {
      try {
        session = ChromeUtils.importESModule(
          "resource:///modules/sessionstore/SessionStore.sys.mjs",
        ).SessionStore;
      } catch (_) {}
    }
    // Resolve live native services again AFTER each barrier: restoration can
    // create/replace the workspace/startup manager while we await its predecessor.
    // Never cache an absent promise as permanent readiness, nor await our own
    // startup from feature init. Feature-specific late APIs use watchNative.
    for (let round = 0; round < 4 && !stopped; round++) {
      const pending = [];
      for (const read of [
        () => (window.SessionStore || session)?.promiseInitialized,
        () => (window.SessionStore || session)?.promiseAllWindowsRestored,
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
        } catch (error) {
          warnings.push(String(error));
        }
      }
      if (round && !pending.length) break;
      const results = await Promise.race([
        Promise.allSettled(pending),
        stopSignal.then(() => []),
      ]);
      if (stopped) return;
      for (const result of results)
        if (result.status === "rejected") warnings.push(String(result.reason));
      await new Promise((resolve) => {
        const timer = window.setTimeout(resolve, 0);
        disposers.push(() => {
          window.clearTimeout(timer);
          resolve();
        });
      });
    }
    for (const warning of warnings)
      console.warn("[Zentral] Native startup readiness failed:", warning);
  }
  async function boot() {
    if (ready || stopped) return;
    ready = true;
    if (!startupInert) syncArcSidebar();
    window.clearTimeout(readinessNotice);
    let addons = [];
    try {
      addons = validateAddons(
        JSON.parse(getPref("zen.workspace.zentral.addons", "[]")),
      );
    } catch (e) {
      console.error("[Zentral] Invalid add-on list", e);
    }
    for (const a of addons)
      MANIFEST.push({
        ...a,
        name: a.name || a.id,
        description: "Local extension add-on",
      });
    for (const m of MANIFEST)
      records.set(m.id, {
        ...m,
        state: enabled(m.id) ? "pending" : "disabled",
        enabledAtStart: enabled(m.id),
      });
    const cssSpecs = [
      ...CSS_MANIFEST,
      ...addons.flatMap((a) =>
        (a.css || []).map((file, i) => ({
          id: a.id + "-" + i,
          file,
          owner: a.id,
        })),
      ),
    ];
    startupStage = "loading-sources";
    // First load declarations only. No feature initializes during this pass.
    for (const m of MANIFEST) {
      const r = records.get(m.id);
      if (!r.enabledAtStart) continue;
      try {
        for (const source of m.extraSources || [])
          moduleLoader.load(source, { owner: m.id });
        if (m.file) moduleLoader.load(m.file, { owner: m.id });
        r.state = "loaded";
      } catch (e) {
        fail(r, e);
      }
    }
    // Validate only after the declaration pass: a coordinator can register
    // built-in parts listed earlier in the catalog. No init runs during load.
    for (const m of MANIFEST) {
      const row = records.get(m.id);
      if (row.state !== "loaded") continue;
      if (definitions.has(m.id) || parts.has(m.id)) row.state = "registered";
      else fail(row, new Error("Source did not register " + m.id));
    }
    startupStage = "loading-styles";
    // Apply only available owners, retaining the original relative sheet order.
    for (const spec of cssSpecs) {
      if (stopped) return;
      await loadCSS(spec);
    }
    if (stopped) return;
    startupStage = "waiting-native-restoration";
    runtime.nativeReady = waitForNativeStartup();
    // Never forced: a feature that starts while Zen still restores the session races it. A minute of silence is worth
    // one line in the console, and nothing else (saved data is only ever written by a feature that has started).
    const nativeNotice = window.setTimeout(() => {
      console.warn("[Zentral] Zen has not finished restoring the session yet; features start when it does.");
    }, 60000);
    disposers.push(() => window.clearTimeout(nativeNotice));
    await runtime.nativeReady;
    window.clearTimeout(nativeNotice);
    if (stopped) return;
    // P4: an inert window keeps neither the numeric twin sync nor the sidebar layout tracker.
    if (!startupInert) startNumericPrefSync();
    activationReady = true;
    startupStage = "activating-features";
    activateReady();
    if (!startupInert) installSidebarLayoutTracking();
    startupStage = "ready";
    console.info("[Zentral] Framework startup complete", runtime.snapshot());
    emit();
  }
  function readyNow() {
    return (
      !!window.gBrowser &&
      (!window.gBrowserInit ||
        window.gBrowserInit.delayedStartupFinished === true)
    );
  }
  const readyObserver = {
    observe(subject, topic) {
      if (subject === window && topic === "browser-delayed-startup-finished") {
        Services.obs.removeObserver(readyObserver, topic);
        boot().catch((e) => {
          startupStage = "failed";
          console.error("[Zentral] Boot failed; settings remain available", e);
          emit();
        });
      }
    },
  };
  Services.obs.addObserver(readyObserver, "browser-delayed-startup-finished");
  disposers.push(() => {
    try {
      Services.obs.removeObserver(
        readyObserver,
        "browser-delayed-startup-finished",
      );
    } catch (_) {}
  });
  const readinessNotice = window.setTimeout(() => {
    if (!ready)
      console.warn(
        "[Zentral] Waiting for browser readiness. Ctrl+Alt+= opens settings.",
      );
  }, 15000);
  disposers.push(() => window.clearTimeout(readinessNotice));
  if (readyNow())
    readyObserver.observe(window, "browser-delayed-startup-finished");
  const onWindowUnload = () => runtime.destroy();
  window.addEventListener("unload", onWindowUnload, { once: true });
  disposers.push(() => window.removeEventListener("unload", onWindowUnload));
  registerHostUnload(() => runtime.destroy());
})();
