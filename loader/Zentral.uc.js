// ==UserScript==
// @name Zentral modular entrypoint
// @include chrome://browser/content/browser.xhtml
// @version 3.6.48
// ==/UserScript==
/*
 * ZENTRAL FILE GUIDE - loader/Zentral.uc.js
 *
 * Purpose: Canonical bootstrap. Resolves the install root from the executing script, creates the
 *   privileged source/resource loader, caches registrations and reads, and opens bootstrap diagnostics.
 * Interaction / execution: Loads loader/ZentralRuntime.js immediately; all other installed scripts are loaded
 *   by that runtime or their feature controller. Never register every .uc.js file with Sine.
 * Ownership / failure: Loader owns per-window caches and bootstrap event handlers; runtime destruction
 *   delegates to loader.destroy(). No folder name is hard-coded.
 * Loaded/created by: theme.json (canonical Sine entry); JS/Zentral.uc.js forwards stale registrations
 * Direct local resource paths: loader/ZentralRuntime.js
 * Literal DOM event subscriptions: click; keydown; unload
 *
 * Navigation: ARCHITECTURE.md and FILE_GUIDE.json map the whole tree. Symbols below are static
 * contracts from this source, not a promise that every collaborator is enabled at runtime.
 */
(function () {
  "use strict";
  // Single per-window entrypoint. Sine must load THIS script only, never each
  // feature. This loader reads declarations; Runtime owns readiness, dependency
  // activation and disposal. Do not add feature timers or native API probes here.
  // Add modules through the catalog and init({ lifecycle }) contract documented
  // in loader/README.md; keeping one owner prevents duplicate hooks on reload.
  if (window.ZentralModuleLoader || window.ZentralRuntime) return;
  const Services =
    globalThis.Services ||
    ChromeUtils.importESModule("resource://gre/modules/Services.sys.mjs")
      .Services;
  // ---- which windows run Zentral --------------------------------------------------------------------------------------
  // Sine runs this script in every browser.xhtml window, but a browser.xhtml window is not always a browser: web pages
  // open popups in the same document type (login and OAuth windows, calendar invitations, payment pages, the popups a
  // panel page asks for), with no toolbar. Loading the whole mod there only costs memory and timers. A popup, or a
  // window that is not a navigator:browser window, never loads Zentral. The optional "first window only" mode
  // (zen.workspace.zentral.windows = "main") also skips every normal window but the first one that was opened.
  // The answer is "" (load) or a one-line reason. It fails open: anything unexpected means "load".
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
  {
    let reason = "";
    try {
      let mode = "all";
      try {
        mode = Services.prefs.getStringPref("zen.workspace.zentral.windows", "all");
      } catch (_) {}
      reason = zentralWindowSkipReason(window, mode, [...Services.wm.getEnumerator("navigator:browser")]);
    } catch (_) {}
    if (reason) {
      window.ZentralSkippedWindow = reason;
      console.info("[Zentral] Not loaded in this window: " + reason);
      return;
    }
  }
  const rootURI = Services.io.newURI(
    "../",
    null,
    Services.io.newURI(Components.stack.filename),
  ).spec;
  const definitions = new Map(),
    files = new Map(),
    textCache = new Map(),
    sourceById = new Map(),
    components = new Map();
  let loadingSource = null,
    childMs = 0,
    destroyed = false,
    netUtil = null;
  const safePath = (path) =>
    /^(?:JS|CSS|settings|loader|zentral|extension|additional)\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*(?:\.uc|\.sys)?\.(?:js|mjs|css|json)$/.test(
      path,
    );
  const loader = (window.ZentralModuleLoader = {
    rootURI,
    define(id, factory) {
      if (definitions.has(id)) throw new Error("Duplicate component: " + id);
      definitions.set(id, factory);
      sourceById.set(id, loadingSource);
    },
    load(path, { optional = false, owner = "core" } = {}) {
      if (
        path.startsWith("zentral/upstream/") ||
        !safePath(path) ||
        !/^(?:JS|CSS|settings|loader|zentral|extension|additional)\//.test(
          path,
        ) ||
        !/\.(?:js|mjs)$/.test(path)
      )
        throw new Error("Unsafe module path: " + path);
      const existing = files.get(path);
      if (existing?.state === "loaded") return true;
      if (existing?.state === "failed") {
        if (optional) return false;
        throw new Error(
          "Required source unavailable: " + path + ": " + existing.error,
        );
      }
      const row = { file: path, owner, phase: "load", state: "loading" };
      files.set(path, row);
      const previousSource = loadingSource;
      loadingSource = path;
      const priorDefinitions = new Set(definitions.keys());
      // Time spent evaluating this file's own top-level code: `ms` includes the files it loads in turn, `selfMs` does
      // not. "Copy diagnostics" lists the slowest, which is how the cost of a big file (Notes) is measured.
      const startedAt = performance.now();
      const outerChildMs = childMs;
      childMs = 0;
      try {
        Services.scriptloader.loadSubScript(rootURI + path, window, "UTF-8");
        row.state = "loaded";
        return true;
      } catch (error) {
        for (const id of definitions.keys())
          if (!priorDefinitions.has(id) && sourceById.get(id) === path) {
            definitions.delete(id);
            sourceById.delete(id);
          }
        row.state = "failed";
        row.error = String(error) + (error?.stack ? "\n" + error.stack : "");
        console.error("[Zentral source]", path, error);
        window.dispatchEvent(new CustomEvent("zentral-runtime-change"));
        if (!optional) throw error;
        return false;
      } finally {
        const total = performance.now() - startedAt;
        row.ms = Math.round(total * 10) / 10;
        row.selfMs = Math.round(Math.max(0, total - childMs) * 10) / 10;
        childMs = outerChildMs + total;
        loadingSource = previousSource;
      }
    },
    // Runs an installed script with `scope` in front of the window globals; returns its last value.
    runScoped(path, scope) {
      if (!/^tools\/console\/[a-z0-9-]+\.js$/.test(path)) throw new Error("Unsafe script path: " + path);
      return Services.scriptloader.loadSubScript(rootURI + path, scope, "UTF-8");
    },
    readText(path, owner = "core") {
      if (!safePath(path)) throw new Error("Unsafe resource path: " + path);
      if (textCache.has(path)) return textCache.get(path);
      const existing = files.get(path);
      if (existing?.state === "failed")
        throw new Error(
          "Resource unavailable: " + path + ": " + existing.error,
        );
      const row = { file: path, owner, phase: "resource", state: "loading" };
      files.set(path, row);
      try {
        // Read installed chrome resources with a privileged channel. Window XHR
        // can reject synchronous chrome:// requests even when loadSubScript works.
        netUtil ||= ChromeUtils.importESModule(
          "resource://gre/modules/NetUtil.sys.mjs",
        ).NetUtil;
        const channel = netUtil.newChannel({
          uri: Services.io.newURI(rootURI + path),
          loadUsingSystemPrincipal: true,
        });
        let input = null,
          converter = null;
        const chunks = [];
        try {
          input = channel.open();
          converter = Components.classes[
            "@mozilla.org/intl/converter-input-stream;1"
          ].createInstance(Components.interfaces.nsIConverterInputStream);
          converter.init(input, "UTF-8", 4096, 0);
          const chunk = {};
          while (converter.readString(4096, chunk)) chunks.push(chunk.value);
        } finally {
          try {
            converter?.close();
          } catch (_) {}
          try {
            input?.close();
          } catch (_) {}
        }
        const text = chunks.join("");
        if (!text) throw new Error("Empty resource: " + path);
        textCache.set(path, text);
        row.state = "loaded";
        return text;
      } catch (error) {
        row.state = "failed";
        row.error = String(error) + (error?.stack ? "\n" + error.stack : "");
        console.error("[Zentral source]", path, error);
        throw error;
      }
    },
    fail(path, error, phase = "resource") {
      const row = files.get(path);
      if (row)
        Object.assign(row, {
          state: "failed",
          phase,
          error: String(error) + (error?.stack ? "\n" + error.stack : ""),
        });
    },
    create(id, args, { optional = false } = {}) {
      const file = sourceById.get(id);
      try {
        const factory = this.require(id);
        if (typeof factory !== "function")
          throw new Error("Invalid factory: " + id);
        const value = factory(args);
        const component = components.get(id) || { id, file, constructions: 0 };
        component.state = "initialized";
        component.constructions++;
        delete component.error;
        components.set(id, component);
        return value;
      } catch (error) {
        components.set(id, { id, file, state: "failed", error: String(error) });
        const row = file && files.get(file);
        if (row) {
          row.state = "failed";
          row.phase = "factory";
          row.component = id;
          row.error = String(error) + (error?.stack ? "\n" + error.stack : "");
        }
        console.error("[Zentral component]", file || id, error);
        if (!optional) throw error;
        return null;
      }
    },
    require(id) {
      if (
        !definitions.has(id) ||
        files.get(sourceById.get(id))?.state === "failed"
      )
        throw new Error("Component did not register: " + id);
      return definitions.get(id);
    },
    has: (id) =>
      definitions.has(id) && files.get(sourceById.get(id))?.state !== "failed",
    sources: () => [...files.values()].map((row) => ({ ...row })),
    report() {
      return {
        sources: this.sources(),
        components: [...components.values()].map((row) => ({ ...row })),
        runtime: window.ZentralRuntime?.snapshot?.() || null,
      };
    },
    showDiagnostics() {
      let box = document.getElementById("zentral-bootstrap-diagnostics");
      if (box) {
        box.remove();
        return;
      }
      box = document.createElement("pre");
      box.id = "zentral-bootstrap-diagnostics";
      box.style.cssText =
        "position:fixed;inset:8%;overflow:auto;z-index:2147483647;padding:20px;background:#171923;color:#f3f4f6;white-space:pre-wrap;border:1px solid #64748b";
      box.textContent =
        "Zentral source diagnostics (click to close)\n\n" +
        JSON.stringify(this.report(), null, 2);
      box.addEventListener("click", () => box.remove(), { once: true });
      document.documentElement.append(box);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("unload", onUnload);
      document.getElementById("zentral-bootstrap-diagnostics")?.remove();
      definitions.clear();
      components.clear();
      files.clear();
      textCache.clear();
      sourceById.clear();
      netUtil = null;
      if (window.ZentralModuleLoader === this)
        delete window.ZentralModuleLoader;
    },
  });
  const onKey = (event) => {
    if (
      event.ctrlKey &&
      event.altKey &&
      event.code === "Equal" &&
      (!window.ZentralRuntime || loader.runtimeFailed || loader.diagnosticsOnly)
    ) {
      event.preventDefault();
      loader.showDiagnostics();
    }
  };
  window.addEventListener("keydown", onKey, true);
  const onUnload = () => loader.destroy();
  window.addEventListener("unload", onUnload, { once: true });
  try {
    loader.load("loader/ZentralRuntime.js");
  } catch (error) {
    loader.runtimeFailed = true;
    console.error(
      "[Zentral] Runtime unavailable; Ctrl+Alt+= opens source diagnostics",
      error,
    );
  }
})();
