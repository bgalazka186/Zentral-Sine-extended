/*
 * ZENTRAL FILE GUIDE - additional/video/ZentralVideoPreview.uc.js
 *
 * Purpose: Owns per-window video preferences/state, live controller contracts, content helper
 *   strings/identity, event binding, preference transitions and final preview cleanup.
 * Interaction / execution: Runtime starts video independently; standalone mode can initialize its own
 *   loader. Loads required Transport/Discovery/Rendering/Sidebar/Scheduling and optional
 *   Captions/Settings/Diagnostics. Content helpers run through actor/frame IPC.
 * Ownership / failure: All controllers share getter/setter-backed deps; do not replace mutable fields with
 *   copied values. stop/cleanup cancel owned timers/requests/renderers; page media playback belongs to the
 *   source page.
 * Registration: video
 * Loaded/created by: loader/ZentralCatalog.js
 * Direct local resource paths: additional/video/controllers/ZentralVideoCaptions.js; additional/video/controllers/ZentralVideoDiagnostics.js;
 *   additional/video/controllers/ZentralVideoDiscovery.js; additional/video/controllers/ZentralVideoRendering.js;
 *   additional/video/controllers/ZentralVideoScheduling.js; additional/video/controllers/ZentralVideoSettings.js; additional/video/controllers/ZentralVideoSidebar.js;
 *   additional/video/controllers/ZentralVideoTransport.js; additional/video/content/ZentralVideoActor.sys.mjs;
 *   additional/video/content/ZentralVideoBasicFrame.js; additional/video/content/ZentralVideoFrame.js
 * Constructed factory IDs: video/ZentralVideoCaptions; video/ZentralVideoDiagnostics;
 *   video/ZentralVideoDiscovery; video/ZentralVideoRendering; video/ZentralVideoScheduling;
 *   video/ZentralVideoSettings; video/ZentralVideoSidebar; video/ZentralVideoTransport
 * Literal DOM event subscriptions: click; pointerenter; pointerleave; resize; scroll; sizemodechange;
 *   unload; visibilitychange
 *
 * Resize cleanup contract: Sidebar.cancelResize releases active grip capture before owner destruction.
 *
 * Navigation: ARCHITECTURE.md and FILE_GUIDE.json map the whole tree. Symbols below are static
 * contracts from this source, not a promise that every collaborator is enabled at runtime.
 */
(function () {
  "use strict";
  /*
   * ZENTRAL SIDEBAR VIDEO PREVIEW - maintainer map (Zen 1.23b / Gecko 157)
   *
   * 1. Bootstrap, preferences and per-window state.
   * 2. Generated content helpers and frame/actor transport.
   * 3. Video settings; diagnostic controls require the experiments toggle.
   * 4. Sidebar UI, source identity, visibility and discovery.
   * 5. Receiver construction, live presentation and still-image capture.
   * 6. Paint scheduling, preference transitions and resource teardown.
   * Search the numbered SECTION comments below to navigate this file.
   *
   * Controllers: additional/video/controllers/*.js. Content helpers: additional/video/content/*.
   * This supplied tree contains installed helpers only; shared renderer/templates
   * and their historical build tool are not included. Coordinate shared edits in
   * both Frame and Actor helpers until that source/build workflow is restored.
   * This entrypoint owns window state and passes explicit controller contracts.
   * See ARCHITECTURE.md and FILE_GUIDE.json for current contracts.
   * Historic experiment names and preference keys are retained for compatibility.
   * Normal sidebar methods now work without experiments; source-page tests and
   * legacy capture still require the toggle (and legacy's separate opt-in).
   *
   * Reconstruction / browser-update checklist:
   * - Check exact source reference, document lifetime, process, container and
   *   private context. Matching remoteType alone does not prove same process.
   * - Content authorization comes from privileged parent IPC, not a content
   *   read of browser preferences. Never broaden grants to arbitrary pages.
   * - Lay out a visible about:blank receiver before attaching decoded output.
   * - Native target currentTime/readyState/quality counters can stay zero;
   *   inspect painted frames, callbacks and bounded receiver snapshots too.
   * - CRITICAL display fix: detach the fallback canvas after verified live
   *   presentation. In earlier builds it covered moving video; display:none
   *   was unreliable against user-origin !important CSS. Restore the same
   *   canvas on failure/teardown. Never delete the original fallback methods.
   * - Cancel stale async work by generation/session identity. Stop only owned
   *   receivers/clones/tracks; source playback and audio belong to the page.
   *
   * Acceptance evidence, 2026-10-03: build 19 on Windows / YouTube recorded
   * motion for all five sidebar live modes, with fallbackInPicture=false.
   * Native sustained 59 advancing intervals / 60 samples in the background.
   * Hidden source-page canvas control still timed out; sidebar canvas passed.
   * This is a tested configuration, not certification of every future Gecko
   * build, site, encrypted video or panel. Recheck the failing stage only.
   */
  // SECTION 1: Bootstrap, preferences and state.
  const Services =
    globalThis.Services ||
    ChromeUtils.importESModule("resource://gre/modules/Services.sys.mjs")
      .Services;
  if (!window.ZentralModuleLoader) {
    const Services =
      globalThis.Services ||
      ChromeUtils.importESModule("resource://gre/modules/Services.sys.mjs")
        .Services;
    const rootURI = Services.io.newURI(
      "../../",
      null,
      Services.io.newURI(Components.stack.filename),
    ).spec;
    const definitions = new Map(),
      files = new Map(),
      textCache = new Map(),
      sourceById = new Map(),
      components = new Map();
    let loadingSource = null,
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
          loadingSource = previousSource;
        }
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
      create(id, args, { optional = false } = {}) {
        const file = sourceById.get(id);
        try {
          const factory = this.require(id);
          if (typeof factory !== "function")
            throw new Error("Invalid factory: " + id);
          const value = factory(args);
          const component = components.get(id) || {
            id,
            file,
            constructions: 0,
          };
          component.state = "initialized";
          component.constructions++;
          delete component.error;
          components.set(id, component);
          return value;
        } catch (error) {
          components.set(id, {
            id,
            file,
            state: "failed",
            error: String(error),
          });
          const row = file && files.get(file);
          if (row) {
            row.state = "failed";
            row.phase = "factory";
            row.component = id;
            row.error =
              String(error) + (error?.stack ? "\n" + error.stack : "");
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
        definitions.has(id) &&
        files.get(sourceById.get(id))?.state !== "failed",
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
        definitions.clear();
        components.clear();
        files.clear();
        textCache.clear();
        sourceById.clear();
        netUtil = null;
        delete window.ZentralModuleLoader;
      },
    });
  }
  const ZentralRuntime =
    window.ZentralRuntime || window.__zentralStandaloneRuntime;
  if (!ZentralRuntime)
    window.addEventListener(
      "unload",
      () => window.ZentralModuleLoader?.destroy(),
      { once: true },
    );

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
  (function () {
    const start = () => {
      try {
      (function initZentralVideoPreview() {
        window.ZentralModuleLoader.load(
          "additional/video/controllers/ZentralVideoTransport.js",
          { owner: "video" },
        );
        const {
          ensureActor,
          bridge,
          releaseBridge,
          query,
          limited,
          playerQuery,
        } = window.ZentralModuleLoader.create("video/ZentralVideoTransport", {
          get ACTOR() {
            return ACTOR;
          },
          get CAPTIONS_PREF() {
            return CAPTIONS_PREF;
          },
          get CAPTION_EVENTS_PREF() {
            return CAPTION_EVENTS_PREF;
          },
          get CHANNEL() {
            return CHANNEL;
          },
          get EXPERIMENTAL_FRAME_URI() {
            return EXPERIMENTAL_FRAME_URI;
          },
          get EXPERIMENT_HELPER_ID() {
            return EXPERIMENT_HELPER_ID;
          },
          get FRAME_URI() {
            return FRAME_URI;
          },
          get MEDIA_EVENTS_PREF() {
            return MEDIA_EVENTS_PREF;
          },
          get Services() {
            return Services;
          },
          get actorAttempted() {
            return actorAttempted;
          },
          set actorAttempted(value) {
            actorAttempted = value;
          },
          get actorModuleURI() {
            return actorModuleURI;
          },
          set actorModuleURI(value) {
            actorModuleURI = value;
          },
          get actorReady() {
            return actorReady;
          },
          set actorReady(value) {
            actorReady = value;
          },
          get bridges() {
            return bridges;
          },
          get captionWatch() {
            return captionWatch;
          },
          set captionWatch(value) {
            captionWatch = value;
          },
          get current() {
            return current;
          },
          set current(value) {
            setCurrentVideoSource(value);
          },
          get diagnostics() {
            return diagnostics;
          },
          get enabled() {
            return enabled;
          },
          get experimentalBridgeDisabled() {
            return experimentalBridgeDisabled;
          },
          get featureOn() {
            return featureOn;
          },
          get liveBridgeEnabled() {
            return liveBridgeEnabled;
          },
          get liveModeEnabled() {
            return liveModeEnabled;
          },
          get methodError() {
            return methodError;
          },
          get methodState() {
            return methodState;
          },
          get nextRequest() {
            return nextRequest;
          },
          set nextRequest(value) {
            nextRequest = value;
          },
          get normalLivePreviewEnabled() {
            return normalLivePreviewEnabled;
          },
          get queueDiscovery() {
            return queueDiscovery;
          },
          get setCaption() {
            return setCaption;
          },
          get videoHidden() {
            return videoHidden;
          },
          set videoHidden(value) {
            videoHidden = value;
          },
        });
        const video_ZentralVideoDiagnosticsAvailable =
          window.ZentralModuleLoader.load(
            "additional/video/controllers/ZentralVideoDiagnostics.js",
            { optional: true, owner: "video/ZentralVideoDiagnostics" },
          );
        const {
          ensureVideoTestControls,
          ensureVideoDevCategory,
          cancelExperimentTests,
          runSourceExperiment,
          sameVideoSource,
          targetAdvanced,
          pictureChanged,
          sharedReceiverFailure,
          sampleSourceControl,
          runCombinedVideoTests,
          testEverything,
          samplePlayerPicture,
        } = video_ZentralVideoDiagnosticsAvailable
          ? window.ZentralModuleLoader.create(
              "video/ZentralVideoDiagnostics",
              {
                get ACTOR() {
                  return ACTOR;
                },
                get BUILD() {
                  return BUILD;
                },
                get CHANNEL() {
                  return CHANNEL;
                },
                get EXPERIMENT_HELPER_ID() {
                  return EXPERIMENT_HELPER_ID;
                },
                get LEGACY_CAPTURE_PREF() {
                  return LEGACY_CAPTURE_PREF;
                },
                get LIVE_MODES() {
                  return LIVE_MODES;
                },
                get RENDER_MODES() {
                  return RENDER_MODES;
                },
                get Services() {
                  return Services;
                },
                get bridges() {
                  return bridges;
                },
                get canvas() {
                  return canvas;
                },
                set canvas(value) {
                  canvas = value;
                },
                get captureSnapshot() {
                  return captureSnapshot;
                },
                get captureVideo() {
                  return captureVideo;
                },
                get combinedReportText() {
                  return combinedReportText;
                },
                set combinedReportText(value) {
                  combinedReportText = value;
                },
                get current() {
                  return current;
                },
                set current(value) {
                  setCurrentVideoSource(value);
                },
                get disposePlayer() {
                  return disposePlayer;
                },
                get disposed() {
                  return disposed;
                },
                set disposed(value) {
                  disposed = value;
                },
                get experimentSources() {
                  return experimentSources;
                },
                get experimentTestToken() {
                  return experimentTestToken;
                },
                set experimentTestToken(value) {
                  experimentTestToken = value;
                },
                get experimentWindowIdentity() {
                  return experimentWindowIdentity;
                },
                get experimentalBridgeDisabled() {
                  return experimentalBridgeDisabled;
                },
                get inspectActor() {
                  return inspectActor;
                },
                get inspectDirect() {
                  return inspectDirect;
                },
                get inspectFrame() {
                  return inspectFrame;
                },
                get lastExperiment() {
                  return lastExperiment;
                },
                set lastExperiment(value) {
                  lastExperiment = value;
                },
                get limited() {
                  return limited;
                },
                get methodState() {
                  return methodState;
                },
                get nextRequest() {
                  return nextRequest;
                },
                set nextRequest(value) {
                  nextRequest = value;
                },
                get playerQuery() {
                  return playerQuery;
                },
                get previewBrowser() {
                  return previewBrowser;
                },
                set previewBrowser(value) {
                  previewBrowser = value;
                },
                get previewGeneration() {
                  return previewGeneration;
                },
                set previewGeneration(value) {
                  previewGeneration = value;
                },
                get query() {
                  return query;
                },
                get recordError() {
                  return recordError;
                },
                get resetRendering() {
                  return resetRendering;
                },
                get scanning() {
                  return scanning;
                },
                set scanning(value) {
                  scanning = value;
                },
                get sources() {
                  return sources;
                },
                set sources(value) {
                  sources = value;
                },
                get startLivePreview() {
                  return startLivePreview;
                },
                get testingAll() {
                  return testingAll;
                },
                set testingAll(value) {
                  testingAll = value;
                },
                get wakePaint() {
                  return wakePaint;
                },
              },
              { optional: true },
            ) ||
            Object.fromEntries(
              [
                "ensureVideoTestControls",
                "ensureVideoDevCategory",
                "cancelExperimentTests",
                "runSourceExperiment",
                "sameVideoSource",
                "targetAdvanced",
                "pictureChanged",
                "sharedReceiverFailure",
                "sampleSourceControl",
                "runCombinedVideoTests",
                "testEverything",
                "samplePlayerPicture",
              ].map((name) => [name, () => undefined]),
            )
          : Object.fromEntries(
              [
                "ensureVideoTestControls",
                "ensureVideoDevCategory",
                "cancelExperimentTests",
                "runSourceExperiment",
                "sameVideoSource",
                "targetAdvanced",
                "pictureChanged",
                "sharedReceiverFailure",
                "sampleSourceControl",
                "runCombinedVideoTests",
                "testEverything",
                "samplePlayerPicture",
              ].map((name) => [name, () => undefined]),
            );
        const video_ZentralVideoSettingsAvailable =
          window.ZentralModuleLoader.load(
            "additional/video/controllers/ZentralVideoSettings.js",
            { optional: true, owner: "video/ZentralVideoSettings" },
          );
        const { organizeVideoSettings, injectSetting, hookSettings } =
          video_ZentralVideoSettingsAvailable
            ? window.ZentralModuleLoader.create(
                "video/ZentralVideoSettings",
                {
                  get ADAPTIVE_DETAIL_PREF() {
                    return ADAPTIVE_DETAIL_PREF;
                  },
                  get AUDIO_CACHE_PREF() {
                    return AUDIO_CACHE_PREF;
                  },
                  get AUTO_HEIGHT_BUTTON_PREF() {
                    return AUTO_HEIGHT_BUTTON_PREF;
                  },
                  get AUTO_SHOW_PREF() {
                    return AUTO_SHOW_PREF;
                  },
                  get BINARY_FRAMES_PREF() {
                    return BINARY_FRAMES_PREF;
                  },
                  get CANVAS_STREAM_FPS_PREF() {
                    return CANVAS_STREAM_FPS_PREF;
                  },
                  get CANVAS_STREAM_WIDTH_PREF() {
                    return CANVAS_STREAM_WIDTH_PREF;
                  },
                  get CAPTIONS_PREF() {
                    return CAPTIONS_PREF;
                  },
                  get CAPTION_EVENTS_PREF() {
                    return CAPTION_EVENTS_PREF;
                  },
                  get CAPTION_INTERVALS() {
                    return CAPTION_INTERVALS;
                  },
                  get CAPTION_POLL_PREF() {
                    return CAPTION_POLL_PREF;
                  },
                  get CAPTION_RECOVERY_PREF() {
                    return CAPTION_RECOVERY_PREF;
                  },
                  get CAPTURE_RATES() {
                    return CAPTURE_RATES;
                  },
                  get CAPTURE_RATE_PREF() {
                    return CAPTURE_RATE_PREF;
                  },
                  get CAPTURE_WIDTH_PREF() {
                    return CAPTURE_WIDTH_PREF;
                  },
                  get COMPACT_BUTTON_PREF() {
                    return COMPACT_BUTTON_PREF;
                  },
                  get DIRECT_DISCOVERY_NOTICE() {
                    return DIRECT_DISCOVERY_NOTICE;
                  },
                  get DISCOVERY_PREF() {
                    return DISCOVERY_PREF;
                  },
                  get DISPLAY_CAP_PREF() {
                    return DISPLAY_CAP_PREF;
                  },
                  get EXPERIMENTAL_DISABLED_PREF() {
                    return EXPERIMENTAL_DISABLED_PREF;
                  },
                  get FIT_WIDTH_PREF() {
                    return FIT_WIDTH_PREF;
                  },
                  get FRAMING_BUTTON_PREF() {
                    return FRAMING_BUTTON_PREF;
                  },
                  get FRAME_AWARE_PREF() {
                    return FRAME_AWARE_PREF;
                  },
                  get FRAMING_PREF() {
                    return FRAMING_PREF;
                  },
                  get HEIGHT_PREF() {
                    return HEIGHT_PREF;
                  },
                  get HIDE_BUTTON_PREF() {
                    return HIDE_BUTTON_PREF;
                  },
                  get HIDE_DUPLICATES_PREF() {
                    return HIDE_DUPLICATES_PREF;
                  },
                  get IDLE_TIMER_PREF() {
                    return IDLE_TIMER_PREF;
                  },
                  get KEEP_VISIBLE_PREF() {
                    return KEEP_VISIBLE_PREF;
                  },
                  get LEGACY_CAPTURE_PREF() {
                    return LEGACY_CAPTURE_PREF;
                  },
                  get LIGHT_MONITOR_PREF() {
                    return LIGHT_MONITOR_PREF;
                  },
                  get LIVE_MODES() {
                    return LIVE_MODES;
                  },
                  get MEDIA_EVENTS_PREF() {
                    return MEDIA_EVENTS_PREF;
                  },
                  get MUTE_BUTTON_PREF() {
                    return MUTE_BUTTON_PREF;
                  },
                  get NEXT_SOURCE_BUTTON_PREF() {
                    return NEXT_SOURCE_BUTTON_PREF;
                  },
                  get OPEN_TAB_BUTTON_PREF() {
                    return OPEN_TAB_BUTTON_PREF;
                  },
                  get PAUSE_COMPACT_PREF() {
                    return PAUSE_COMPACT_PREF;
                  },
                  get PERF_DIAG_PREF() {
                    return PERF_DIAG_PREF;
                  },
                  get PINNED_DISCOVERY_PREF() {
                    return PINNED_DISCOVERY_PREF;
                  },
                  get PIN_BUTTON_PREF() {
                    return PIN_BUTTON_PREF;
                  },
                  get PLAY_BUTTON_PREF() {
                    return PLAY_BUTTON_PREF;
                  },
                  get PREF() {
                    return PREF;
                  },
                  get RADIUS_PREF() {
                    return RADIUS_PREF;
                  },
                  get RENDER_PREF() {
                    return RENDER_PREF;
                  },
                  get REQUIRE_AUDIO_PREF() {
                    return REQUIRE_AUDIO_PREF;
                  },
                  get RETRY_BACKOFF_PREF() {
                    return RETRY_BACKOFF_PREF;
                  },
                  get SCAN_INTERVAL_PREF() {
                    return SCAN_INTERVAL_PREF;
                  },
                  get SLOW_HEALTH_PREF() {
                    return SLOW_HEALTH_PREF;
                  },
                  get STRICT_MODE_PREF() {
                    return STRICT_MODE_PREF;
                  },
                  get SUBTITLES_BUTTON_PREF() {
                    return SUBTITLES_BUTTON_PREF;
                  },
                  get SKIP_BACK_BUTTON_PREF() {
                    return SKIP_BACK_BUTTON_PREF;
                  },
                  get SKIP_FORWARD_BUTTON_PREF() {
                    return SKIP_FORWARD_BUTTON_PREF;
                  },
                  get SUSPEND_HIDDEN_PREF() {
                    return SUSPEND_HIDDEN_PREF;
                  },
                  get SUSPEND_VISIBLE_PREF() {
                    return SUSPEND_VISIBLE_PREF;
                  },
                  get Services() {
                    return Services;
                  },
                  get WIDTH_PREF() {
                    return WIDTH_PREF;
                  },
                  get ZentralRuntime() {
                    return ZentralRuntime;
                  },
                  get adaptiveWidth() {
                    return adaptiveWidth;
                  },
                  set adaptiveWidth(value) {
                    adaptiveWidth = value;
                  },
                  get applyPowerSettings() {
                    return applyPowerSettings;
                  },
                  get autoShowVideo() {
                    return autoShowVideo;
                  },
                  get cancelExperimentTests() {
                    return cancelExperimentTests;
                  },
                  get canvasStreamFps() {
                    return canvasStreamFps;
                  },
                  get canvasStreamWidth() {
                    return canvasStreamWidth;
                  },
                  get captionIntervalMs() {
                    return captionIntervalMs;
                  },
                  get captureRateDescription() {
                    return captureRateDescription;
                  },
                  get captureRateTenths() {
                    return captureRateTenths;
                  },
                  get captureWidth() {
                    return captureWidth;
                  },
                  get clearCaptionWatch() {
                    return clearCaptionWatch;
                  },
                  get compactPaused() {
                    return compactPaused;
                  },
                  set compactPaused(value) {
                    compactPaused = value;
                  },
                  get cropStates() {
                    return cropStates;
                  },
                  get current() {
                    return current;
                  },
                  set current(value) {
                    setCurrentVideoSource(value);
                  },
                  get diagnostics() {
                    return diagnostics;
                  },
                  get discoveryChoice() {
                    return discoveryChoice;
                  },
                  get discoveryLocks() {
                    return discoveryLocks;
                  },
                  get discoveryWinner() {
                    return discoveryWinner;
                  },
                  set discoveryWinner(value) {
                    discoveryWinner = value;
                  },
                  get enabled() {
                    return enabled;
                  },
                  get ensureVideoDevCategory() {
                    return ensureVideoDevCategory;
                  },
                  get ensureVideoTestControls() {
                    return ensureVideoTestControls;
                  },
                  get experimentalBridgeDisabled() {
                    return experimentalBridgeDisabled;
                  },
                  get fastCaptures() {
                    return fastCaptures;
                  },
                  set fastCaptures(value) {
                    fastCaptures = value;
                  },
                  get featureOn() {
                    return featureOn;
                  },
                  get fillWidth() {
                    return fillWidth;
                  },
                  get fitPicture() {
                    return fitPicture;
                  },
                  get framingChoice() {
                    return framingChoice;
                  },
                  get heightPx() {
                    return heightPx;
                  },
                  set heightPx(value) {
                    heightPx = value;
                  },
                  get hideMutedDuplicates() {
                    return hideMutedDuplicates;
                  },
                  get nextStillCapture() {
                    return nextStillCapture;
                  },
                  set nextStillCapture(value) {
                    nextStillCapture = value;
                  },
                  get settingsHookCleanup() {
                    return settingsHookCleanup;
                  },
                  set settingsHookCleanup(value) {
                    settingsHookCleanup = value;
                  },
                  get paint() {
                    return paint;
                  },
                  get pauseWhenCompactHidden() {
                    return pauseWhenCompactHidden;
                  },
                  get pinnedSource() {
                    return pinnedSource;
                  },
                  set pinnedSource(value) {
                    pinnedSource = value;
                  },
                  get powerOn() {
                    return powerOn;
                  },
                  get previewAutoSelected() {
                    return previewAutoSelected;
                  },
                  set previewAutoSelected(value) {
                    previewAutoSelected = value;
                  },
                  get previewMode() {
                    return previewMode;
                  },
                  set previewMode(value) {
                    previewMode = value;
                  },
                  get previewVisible() {
                    return previewVisible;
                  },
                  get radiusPx() {
                    return radiusPx;
                  },
                  set radiusPx(value) {
                    radiusPx = value;
                  },
                  get refreshCaption() {
                    return refreshCaption;
                  },
                  get refreshCard() {
                    return refreshCard;
                  },
                  get refreshMethodStatus() {
                    return refreshMethodStatus;
                  },
                  get refreshPlaybackStatus() {
                    return refreshPlaybackStatus;
                  },
                  get refreshSettingList() {
                    return refreshSettingList;
                  },
                  get rendererChoice() {
                    return rendererChoice;
                  },
                  get rendererRetryCounts() {
                    return rendererRetryCounts;
                  },
                  get requireAudio() {
                    return requireAudio;
                  },
                  get resetRendering() {
                    return resetRendering;
                  },
                  get runSourceExperiment() {
                    return runSourceExperiment;
                  },
                  get scan() {
                    return scan;
                  },
                  get scanIntervalMs() {
                    return scanIntervalMs;
                  },
                  get select() {
                    return select;
                  },
                  get setAutoHeight() {
                    return setAutoHeight;
                  },
                  get setCaption() {
                    return setCaption;
                  },
                  get settingsCategoryGuard() {
                    return settingsCategoryGuard;
                  },
                  set settingsCategoryGuard(value) {
                    settingsCategoryGuard = value;
                  },
                  get settingsInstance() {
                    return settingsInstance;
                  },
                  set settingsInstance(value) {
                    settingsInstance = value;
                  },
                  get slowCaptures() {
                    return slowCaptures;
                  },
                  set slowCaptures(value) {
                    slowCaptures = value;
                  },
                  get sources() {
                    return sources;
                  },
                  set sources(value) {
                    sources = value;
                  },
                  get unavailableBySource() {
                    return unavailableBySource;
                  },
                  get updatePaintTimer() {
                    return updatePaintTimer;
                  },
                  get videoSettingFromMenu() {
                    return videoSettingFromMenu;
                  },
                  set videoSettingFromMenu(value) {
                    videoSettingFromMenu = value;
                  },
                  get visibilityCheckAt() {
                    return visibilityCheckAt;
                  },
                  set visibilityCheckAt(value) {
                    visibilityCheckAt = value;
                  },
                  get widthPercent() {
                    return widthPercent;
                  },
                  set widthPercent(value) {
                    widthPercent = value;
                  },
                },
                { optional: true },
              ) ||
              Object.fromEntries(
                ["organizeVideoSettings", "injectSetting", "hookSettings"].map(
                  (name) => [name, () => undefined],
                ),
              )
            : Object.fromEntries(
                ["organizeVideoSettings", "injectSetting", "hookSettings"].map(
                  (name) => [name, () => undefined],
                ),
              );
        window.ZentralModuleLoader.load(
          "additional/video/controllers/ZentralVideoDiscovery.js",
          { owner: "video" },
        );
        const {
          sameSource,
          canOpenSourceTab,
          rememberedSource,
          sourceLabel,
          sourceKey,
          hiddenByLayout,
          sourceCertainlyHidden,
          liveSourceVisible,
          guardLiveSourceVisibility,
          filterMutedDuplicates,
          contexts,
          hasVideoAudioTrack,
          discoveryVideos,
          pageMediaKey,
          validMediaRequest,
          inspectDirect,
          inspectActor,
          inspectFrame,
          inspectBrowser,
          queueDiscovery,
          discoverOnce, scan,
        } = window.ZentralModuleLoader.create("video/ZentralVideoDiscovery", {
          get ACTOR() {
            return ACTOR;
          },
          get AUDIO_CACHE_PREF() {
            return AUDIO_CACHE_PREF;
          },
          get DISCOVERY_CACHE_MS() {
            return DISCOVERY_CACHE_MS;
          },
          get EMPTY_DISCOVERY_CACHE_MS() {
            return EMPTY_DISCOVERY_CACHE_MS;
          },
          get KEEP_VISIBLE_PREF() {
            return KEEP_VISIBLE_PREF;
          },
          get PINNED_DISCOVERY_PREF() {
            return PINNED_DISCOVERY_PREF;
          },
          get SUSPEND_VISIBLE_PREF() {
            return SUSPEND_VISIBLE_PREF;
          },
          get Services() {
            return Services;
          },
          get activeScanToken() {
            return activeScanToken;
          },
          set activeScanToken(value) {
            activeScanToken = value;
          },
          get audioProbeCache() {
            return audioProbeCache;
          },
          get autoPreviewChoice() {
            return autoPreviewChoice;
          },
          get autoShowVideo() {
            return autoShowVideo;
          },
          get bridges() {
            return bridges;
          },
          get browserReports() {
            return browserReports;
          },
          get compactPaused() {
            return compactPaused;
          },
          set compactPaused(value) {
            compactPaused = value;
          },
          get compactResumeSource() {
            return compactResumeSource;
          },
          set compactResumeSource(value) {
            compactResumeSource = value;
          },
          get cropStates() {
            return cropStates;
          },
          get current() {
            return current;
          },
          set current(value) {
            setCurrentVideoSource(value);
          },
          get diagnostics() {
            return diagnostics;
          },
          get directIds() {
            return directIds;
          },
          get dirtyBrowsers() {
            return dirtyBrowsers;
          },
          get discoveryCache() {
            return discoveryCache;
          },
          get discoveryChoice() {
            return discoveryChoice;
          },
          get discoveryLocks() {
            return discoveryLocks;
          },
          get discoveryWakeTimer() {
            return discoveryWakeTimer;
          },
          set discoveryWakeTimer(value) {
            discoveryWakeTimer = value;
          },
          get discoveryWinner() {
            return discoveryWinner;
          },
          set discoveryWinner(value) {
            discoveryWinner = value;
          },
          get disposed() {
            return disposed;
          },
          set disposed(value) {
            disposed = value;
          },
          get enabled() {
            return enabled;
          },
          get ensureActor() {
            return ensureActor;
          },
          get experimentalBridgeDisabled() {
            return experimentalBridgeDisabled;
          },
          get featureOn() {
            return featureOn;
          },
          get hideMutedDuplicates() {
            return hideMutedDuplicates;
          },
          get limited() {
            return limited;
          },
          get liveBridgeEnabled() {
            return liveBridgeEnabled;
          },
          get methodError() {
            return methodError;
          },
          get methodState() {
            return methodState;
          },
          get metrics() {
            return metrics;
          },
          get mount() {
            return mount;
          },
          get nextDirectId() {
            return nextDirectId;
          },
          set nextDirectId(value) {
            nextDirectId = value;
          },
          get normalLivePreviewEnabled() {
            return normalLivePreviewEnabled;
          },
          get nativePreviewDeferred() {
            return nativePreviewDeferred;
          },
          get pinnedSource() {
            return pinnedSource;
          },
          set pinnedSource(value) {
            pinnedSource = value;
          },
          get powerOn() {
            return powerOn;
          },
          get previewAutoSelected() {
            return previewAutoSelected;
          },
          set previewAutoSelected(value) {
            previewAutoSelected = value;
          },
          get previewBrowser() {
            return previewBrowser;
          },
          set previewBrowser(value) {
            previewBrowser = value;
          },
          get previewGeneration() {
            return previewGeneration;
          },
          set previewGeneration(value) {
            previewGeneration = value;
          },
          get previewMode() {
            return previewMode;
          },
          set previewMode(value) {
            previewMode = value;
          },
          get query() {
            return query;
          },
          get queuedDiscovery() {
            return queuedDiscovery;
          },
          set queuedDiscovery(value) {
            queuedDiscovery = value;
          },
          get queuedFullScan() {
            return queuedFullScan;
          },
          set queuedFullScan(value) {
            queuedFullScan = value;
          },
          get recordError() {
            return recordError;
          },
          get refreshCard() {
            return refreshCard;
          },
          get releaseBridge() {
            return releaseBridge;
          },
          get rendererChoice() {
            return rendererChoice;
          },
          get rendererRetryCounts() {
            return rendererRetryCounts;
          },
          get requireAudio() {
            return requireAudio;
          },
          get resetRendering() {
            return resetRendering;
          },
          get scanCursor() {
            return scanCursor;
          },
          set scanCursor(value) {
            scanCursor = value;
          },
          get scanGeneration() {
            return scanGeneration;
          },
          set scanGeneration(value) {
            scanGeneration = value;
          },
          get scanning() {
            return scanning;
          },
          set scanning(value) {
            scanning = value;
          },
          get select() {
            return select;
          },
          get sourceVisibilityBlocked() {
            return sourceVisibilityBlocked;
          },
          set sourceVisibilityBlocked(value) {
            sourceVisibilityBlocked = value;
          },
          get sourceVisibilityBusy() {
            return sourceVisibilityBusy;
          },
          set sourceVisibilityBusy(value) {
            sourceVisibilityBusy = value;
          },
          get sources() {
            return sources;
          },
          set sources(value) {
            sources = value;
          },
          get testingAll() {
            return testingAll;
          },
          set testingAll(value) {
            testingAll = value;
          },
          get unavailableBySource() {
            return unavailableBySource;
          },
          get visibilityCheckAt() {
            return visibilityCheckAt;
          },
          set visibilityCheckAt(value) {
            visibilityCheckAt = value;
          },
          get visibilityIntervalMs() {
            return visibilityIntervalMs;
          },
          get visibilitySourceKey() {
            return visibilitySourceKey;
          },
          set visibilitySourceKey(value) {
            visibilitySourceKey = value;
          },
          get wakePaint() {
            return wakePaint;
          },
        });
        window.ZentralModuleLoader.load(
          "additional/video/controllers/ZentralVideoRendering.js",
          { owner: "video" },
        );
        const {
          unavailableReason,
          markUnavailable,
          refreshRendererOptions,
          disposePlayer,
          resetRendering,
          startLivePreview,
          hideExperimentFallback,
          restoreExperimentFallback,
          seedExperimentFallback,
          experimentWindowIdentity,
          captureVideo,
          captureSnapshot,
          previewVisible,
          detectContentRect,
          paint,
          refreshRendererSource,
        } = window.ZentralModuleLoader.create("video/ZentralVideoRendering", {
          get ACTOR() {
            return ACTOR;
          },
          get BINARY_FRAMES_PREF() {
            return BINARY_FRAMES_PREF;
          },
          get BUILD() {
            return BUILD;
          },
          get CROP_DELAY_MS() {
            return CROP_DELAY_MS;
          },
          get EXPERIMENTAL_FRAME_URI() {
            return EXPERIMENTAL_FRAME_URI;
          },
          get EXPERIMENT_HELPER_ID() {
            return EXPERIMENT_HELPER_ID;
          },
          get FRAME_AWARE_PREF() {
            return FRAME_AWARE_PREF;
          },
          get FRAME_URI() {
            return FRAME_URI;
          },
          get KEEP_VISIBLE_PREF() {
            return KEEP_VISIBLE_PREF;
          },
          get LEGACY_CAPTURE_PREF() {
            return LEGACY_CAPTURE_PREF;
          },
          get LIGHT_MONITOR_PREF() {
            return LIGHT_MONITOR_PREF;
          },
          get LIVE_MODES() {
            return LIVE_MODES;
          },
          get POLL_MS() {
            return POLL_MS;
          },
          get RENDER_MODES() {
            return RENDER_MODES;
          },
          get RETRY_BACKOFF_PREF() {
            return RETRY_BACKOFF_PREF;
          },
          get SUSPEND_VISIBLE_PREF() {
            return SUSPEND_VISIBLE_PREF;
          },
          get Services() {
            return Services;
          },
          get WORKING_MODES() {
            return WORKING_MODES;
          },
          get box() {
            return box;
          },
          set box(value) {
            box = value;
          },
          get bridges() {
            return bridges;
          },
          get canvas() {
            return canvas;
          },
          set canvas(value) {
            canvas = value;
          },
          get canvasStreamFps() {
            return canvasStreamFps;
          },
          get canvasStreamWidth() {
            return canvasStreamWidth;
          },
          get captureDimension() {
            return captureDimension;
          },
          get captureIntervalMs() {
            return captureIntervalMs;
          },
          get captureWorkMs() {
            return captureWorkMs;
          },
          set captureWorkMs(value) {
            captureWorkMs = value;
          },
          get clearCaptionWatch() {
            return clearCaptionWatch;
          },
          get compactPaused() {
            return compactPaused;
          },
          set compactPaused(value) {
            compactPaused = value;
          },
          get cropStates() {
            return cropStates;
          },
          get current() {
            return current;
          },
          set current(value) {
            setCurrentVideoSource(value);
          },
          get decodedCanvas() {
            return decodedCanvas;
          },
          set decodedCanvas(value) {
            decodedCanvas = value;
          },
          get discoveryCache() {
            return discoveryCache;
          },
          get discoveryChoice() {
            return discoveryChoice;
          },
          get disposed() {
            return disposed;
          },
          set disposed(value) {
            disposed = value;
          },
          get enabled() {
            return enabled;
          },
          get experimentCanvasAnchor() {
            return experimentCanvasAnchor;
          },
          set experimentCanvasAnchor(value) {
            experimentCanvasAnchor = value;
          },
          get experimentFallbackGeneration() {
            return experimentFallbackGeneration;
          },
          set experimentFallbackGeneration(value) {
            experimentFallbackGeneration = value;
          },
          get experimentalBridgeDisabled() {
            return experimentalBridgeDisabled;
          },
          get failedRenderers() {
            return failedRenderers;
          },
          get featureOn() {
            return featureOn;
          },
          get fitPicture() {
            return fitPicture;
          },
          get framingChoice() {
            return framingChoice;
          },
          get healthIntervalMs() {
            return healthIntervalMs;
          },
          get inspectFrame() {
            return inspectFrame;
          },
          get lastExperiment() {
            return lastExperiment;
          },
          set lastExperiment(value) {
            lastExperiment = value;
          },
          get lastHealth() {
            return lastHealth;
          },
          set lastHealth(value) {
            lastHealth = value;
          },
          get lastPaintStatusAt() {
            return lastPaintStatusAt;
          },
          set lastPaintStatusAt(value) {
            lastPaintStatusAt = value;
          },
          get limited() {
            return limited;
          },
          get liveBridgeEnabled() {
            return liveBridgeEnabled;
          },
          get liveModeEnabled() {
            return liveModeEnabled;
          },
          get liveSourceVisible() {
            return liveSourceVisible;
          },
          get methodError() {
            return methodError;
          },
          get methodName() {
            return methodName;
          },
          get methodState() {
            return methodState;
          },
          get metrics() {
            return metrics;
          },
          get nextHealthCheck() {
            return nextHealthCheck;
          },
          set nextHealthCheck(value) {
            nextHealthCheck = value;
          },
          get nextRenderProbe() {
            return nextRenderProbe;
          },
          set nextRenderProbe(value) {
            nextRenderProbe = value;
          },
          get nextStillCapture() {
            return nextStillCapture;
          },
          set nextStillCapture(value) {
            nextStillCapture = value;
          },
          get noPictureChecks() {
            return noPictureChecks;
          },
          set noPictureChecks(value) {
            noPictureChecks = value;
          },
          get picture() {
            return picture;
          },
          set picture(value) {
            picture = value;
          },
          get pinnedSource() {
            return pinnedSource;
          },
          set pinnedSource(value) {
            pinnedSource = value;
          },
          get playerQuery() {
            return playerQuery;
          },
          get powerOn() {
            return powerOn;
          },
          get previewBrowser() {
            return previewBrowser;
          },
          set previewBrowser(value) {
            previewBrowser = value;
          },
          get previewGeneration() {
            return previewGeneration;
          },
          set previewGeneration(value) {
            previewGeneration = value;
          },
          get previewMode() {
            return previewMode;
          },
          set previewMode(value) {
            previewMode = value;
          },
          get previewTransitionReason() {
            return previewTransitionReason;
          },
          set previewTransitionReason(value) {
            previewTransitionReason = value;
          },
          get query() {
            return query;
          },
          get queueDiscovery() {
            return queueDiscovery;
          },
          get recentFrames() {
            return recentFrames;
          },
          get recordCaptureDuration() {
            return recordCaptureDuration;
          },
          get refreshMethodStatus() {
            return refreshMethodStatus;
          },
          get refreshPlaybackStatus() {
            return refreshPlaybackStatus;
          },
          get releaseBridge() {
            return releaseBridge;
          },
          get renderBusy() {
            return renderBusy;
          },
          set renderBusy(value) {
            renderBusy = value;
          },
          get renderCandidates() {
            return renderCandidates;
          },
          get rendererChoice() {
            return rendererChoice;
          },
          get rendererRetryCounts() {
            return rendererRetryCounts;
          },
          get samplePlayerPicture() {
            return samplePlayerPicture;
          },
          get selectedModeOnly() {
            return selectedModeOnly;
          },
          get setCaption() {
            return setCaption;
          },
          get sourceCapabilities() {
            return sourceCapabilities;
          },
          set sourceCapabilities(value) {
            sourceCapabilities = value;
          },
          get sourceCertainlyHidden() {
            return sourceCertainlyHidden;
          },
          get sourceKey() {
            return sourceKey;
          },
          get sourceVisibilityBlocked() {
            return sourceVisibilityBlocked;
          },
          set sourceVisibilityBlocked(value) {
            sourceVisibilityBlocked = value;
          },
          get sources() {
            return sources;
          },
          set sources(value) {
            sources = value;
          },
          get suspendHiddenReceiver() {
            return suspendHiddenReceiver;
          },
          get testingAll() {
            return testingAll;
          },
          set testingAll(value) {
            testingAll = value;
          },
          get unavailableBySource() {
            return unavailableBySource;
          },
          get updatePaintTimer() {
            return updatePaintTimer;
          },
          get updateProgressFromHealth() {
            return updateProgressFromHealth;
          },
          get videoHidden() {
            return videoHidden;
          },
          set videoHidden(value) {
            videoHidden = value;
          },
          get visibilityCheckAt() {
            return visibilityCheckAt;
          },
          set visibilityCheckAt(value) {
            visibilityCheckAt = value;
          },
          get visibilityIntervalMs() {
            return visibilityIntervalMs;
          },
          get visibilityPolicyApplies() {
            return visibilityPolicyApplies;
          },
          get visibilitySourceKey() {
            return visibilitySourceKey;
          },
          set visibilitySourceKey(value) {
            visibilitySourceKey = value;
          },
        });
        window.ZentralModuleLoader.load(
          "additional/video/controllers/ZentralVideoSidebar.js",
          { owner: "video" },
        );
        const t = (text) => (typeof ZentralRuntime?.settingsText === "function" ? ZentralRuntime.settingsText(text) : text);

        const {
          cancelResize,
          closeEnlarged,
          mount,
          setButtonIcon,
          fitPicture,
          setAutoHeight,
          togglePin,
          toggleCompactCard,
          setVideoHidden,
          suspendHiddenReceiver,
          wakePaint,
          renderOptions,
          renderSidebarSources,
          refreshCard,
          control,
          directControl,
          progressVisible,
          resetProgressSync,
          updateSeekProgress,
          syncProgressState,
          updateProgressFromHealth,
          refreshProgress,
          showState,
          select,
          refreshMethodStatus,
          refreshPlaybackStatus,
          refreshSettingList,
        } = window.ZentralModuleLoader.create("video/ZentralVideoSidebar", {
          text: label => t(label),
          moveCardKeepingPlayer: (card, parent, before, receiver) => moveCardKeepingPlayer(card, parent, before, receiver),
          // The card's own idle state, with no queue open: what can be resumed, and the actions that need no queue.
          queueIdle: {
            hasQueue: () => !!watchCard,
            info: () => queueIdleInfo(),
            resume: () => queueIdleResume(),
            history: anchor => queueHistoryPopup?.open(anchor),
            clipboard: say => queueAddFromClipboard(say),
            notify: message => notifyQueue(message),
          },
          // The card has just been placed in the sidebar: a restore that found nowhere to go can try again.
          queueRememberResume: () => queueRememberResume(),
          applyCompactStyle: () => applyCompactStyle(),
          discoverOnce: () => discoverOnce(),
          // VQ-6.17: the card's own drop target. Both are the queue's functions, not copies: the sidebar only wires
          // listeners and paints the strip.
          queueCardDropState: (event) => queueCardDropState(event),
          queueDropOnCard: (event) => queueDropOnCard(event),
          canContinue: s => canContinue(s), continueHere: () => continueHere(),
          // VQ-4.2: the reason for a refused source, in words. `""` means the button works.
          handoffReason: s => handoffReason(s),
          // VQ-4.3: the same decision the card's own handler makes, so a tooltip can say "add to the end" or "plays
          // next" instead of a sentence that would be true for one button and wrong for the other.
          handoffAddMode: () => planHandoffAdd().mode,
          // The second icon's action: append without touching what plays.
          addToEnd: () => handoffAdd('end'),
          // The tab-closed offer (6l.1a): the sidebar's one button serves both, and only the
          // offer knows which source to take, so the controller asks instead of deciding.
          hasClosingOffer: () => !!closingOffer,
          continueClosing: () => continueClosing(),
          get ACTOR() {
            return ACTOR;
          },
          get AUTO_HEIGHT_BUTTON_PREF() {
            return AUTO_HEIGHT_BUTTON_PREF;
          },
          get BUILD() {
            return BUILD;
          },
          get CAPTIONS_PREF() {
            return CAPTIONS_PREF;
          },
          get COMPACT_BUTTON_PREF() {
            return COMPACT_BUTTON_PREF;
          },
          get COMPACT_STATE_PREF() {
            return COMPACT_STATE_PREF;
          },
          get DIRECT_DISCOVERY_NOTICE() {
            return DIRECT_DISCOVERY_NOTICE;
          },
          get DISPLAY_CAP_PREF() {
            return DISPLAY_CAP_PREF;
          },
          get FRAMING_BUTTON_PREF() {
            return FRAMING_BUTTON_PREF;
          },
          get FRAMING_PREF() {
            return FRAMING_PREF;
          },
          get HEIGHT_PREF() {
            return HEIGHT_PREF;
          },
          get HIDE_BUTTON_PREF() {
            return HIDE_BUTTON_PREF;
          },
          get IDLE_TIMER_PREF() {
            return IDLE_TIMER_PREF;
          },
          get LIVE_MODES() {
            return LIVE_MODES;
          },
          get MUTE_BUTTON_PREF() {
            return MUTE_BUTTON_PREF;
          },
          get NEXT_SOURCE_BUTTON_PREF() {
            return NEXT_SOURCE_BUTTON_PREF;
          },
          get OPEN_TAB_BUTTON_PREF() {
            return OPEN_TAB_BUTTON_PREF;
          },
          get PERF_DIAG_PREF() {
            return PERF_DIAG_PREF;
          },
          get PIN_BUTTON_PREF() {
            return PIN_BUTTON_PREF;
          },
          get PLAY_BUTTON_PREF() {
            return PLAY_BUTTON_PREF;
          },
          get PROGRESS_REFRESH_MS() {
            return PROGRESS_REFRESH_MS;
          },
          get RENDER_MODES() {
            return RENDER_MODES;
          },
          get STRICT_MODE_PREF() {
            return STRICT_MODE_PREF;
          },
          get SUBTITLES_BUTTON_PREF() {
            return SUBTITLES_BUTTON_PREF;
          },
          get SKIP_BACK_BUTTON_PREF() {
            return SKIP_BACK_BUTTON_PREF;
          },
          get SKIP_FORWARD_BUTTON_PREF() {
            return SKIP_FORWARD_BUTTON_PREF;
          },
          get SUSPEND_HIDDEN_PREF() {
            return SUSPEND_HIDDEN_PREF;
          },
          get Services() {
            return Services;
          },
          get VIDEO_HIDDEN_PREF() {
            return VIDEO_HIDDEN_PREF;
          },
          get adaptiveWidth() {
            return adaptiveWidth;
          },
          set adaptiveWidth(value) {
            adaptiveWidth = value;
          },
          get autoShowVideo() {
            return autoShowVideo;
          },
          get box() {
            return box;
          },
          set box(value) {
            box = value;
          },
          get browserReports() {
            return browserReports;
          },
          get canOpenSourceTab() {
            return canOpenSourceTab;
          },
          get canvas() {
            return canvas;
          },
          set canvas(value) {
            canvas = value;
          },
          get caption() {
            return caption;
          },
          set caption(value) {
            caption = value;
          },
          get captionNode() {
            return captionNode;
          },
          set captionNode(value) {
            captionNode = value;
          },
          get captionText() {
            return captionText;
          },
          set captionText(value) {
            captionText = value;
          },
          get captureRateTenths() {
            return captureRateTenths;
          },
          get captureWorkMs() {
            return captureWorkMs;
          },
          set captureWorkMs(value) {
            captureWorkMs = value;
          },
          get cardCompact() {
            return cardCompact;
          },
          set cardCompact(value) {
            cardCompact = value;
          },
          get clearCaptionWatch() {
            return clearCaptionWatch;
          },
          get compactPaused() {
            return compactPaused;
          },
          set compactPaused(value) {
            compactPaused = value;
          },
          get compactResumeSource() {
            return compactResumeSource;
          },
          set compactResumeSource(value) {
            compactResumeSource = value;
          },
          get controlBar() {
            return controlBar;
          },
          set controlBar(value) {
            controlBar = value;
          },
          get cropStates() {
            return cropStates;
          },
          get current() {
            return current;
          },
          set current(value) {
            setCurrentVideoSource(value);
          },
          get diagnostics() {
            return diagnostics;
          },
          get discoveryChoice() {
            return discoveryChoice;
          },
          get discoveryLocks() {
            return discoveryLocks;
          },
          get discoveryWinner() {
            return discoveryWinner;
          },
          set discoveryWinner(value) {
            discoveryWinner = value;
          },
          get disposed() {
            return disposed;
          },
          set disposed(value) {
            disposed = value;
          },
          get enabled() {
            return enabled;
          },
          get experimentalBridgeDisabled() {
            return experimentalBridgeDisabled;
          },
          get fastCaptures() {
            return fastCaptures;
          },
          set fastCaptures(value) {
            fastCaptures = value;
          },
          get featureOn() {
            return featureOn;
          },
          get fillWidth() {
            return fillWidth;
          },
          get framingChoice() {
            return framingChoice;
          },
          get healthIntervalMs() {
            return healthIntervalMs;
          },
          get heightPx() {
            return heightPx;
          },
          set heightPx(value) {
            heightPx = value;
          },
          get hiddenByLayout() {
            return hiddenByLayout;
          },
          get hideMutedDuplicates() {
            return hideMutedDuplicates;
          },
          get injectSetting() {
            return injectSetting;
          },
          get lastExperiment() {
            return lastExperiment;
          },
          set lastExperiment(value) {
            lastExperiment = value;
          },
          get limited() {
            return limited;
          },
          get methodDescription() {
            return methodDescription;
          },
          get methodName() {
            return methodName;
          },
          get methodState() {
            return methodState;
          },
          get metrics() {
            return metrics;
          },
          get muteButton() {
            return muteButton;
          },
          set muteButton(value) {
            muteButton = value;
          },
          get nextStillCapture() {
            return nextStillCapture;
          },
          set nextStillCapture(value) {
            nextStillCapture = value;
          },
          get paint() {
            return paint;
          },
          get pauseWhenCompactHidden() {
            return pauseWhenCompactHidden;
          },
          get picture() {
            return picture;
          },
          set picture(value) {
            picture = value;
          },
          get pictureObserver() {
            return pictureObserver;
          },
          set pictureObserver(value) {
            pictureObserver = value;
          },
          get pinnedSource() {
            return pinnedSource;
          },
          set pinnedSource(value) {
            pinnedSource = value;
          },
          get playButton() {
            return playButton;
          },
          set playButton(value) {
            playButton = value;
          },
          get powerOn() {
            return powerOn;
          },
          get previewAutoSelected() {
            return previewAutoSelected;
          },
          set previewAutoSelected(value) {
            previewAutoSelected = value;
          },
          get previewBrowser() {
            return previewBrowser;
          },
          set previewBrowser(value) {
            previewBrowser = value;
          },
          get previewMode() {
            return previewMode;
          },
          set previewMode(value) {
            previewMode = value;
          },
          get previewModeNotice() {
            return previewModeNotice;
          },
          get nativePreviewDeferred() {
            return nativePreviewDeferred;
          },
          set previewModeNotice(value) {
            previewModeNotice = value;
          },
          get previewTransitionReason() {
            return previewTransitionReason;
          },
          set previewTransitionReason(value) {
            previewTransitionReason = value;
          },
          get previewVisible() {
            return previewVisible;
          },
          get progressBusy() {
            return progressBusy;
          },
          set progressBusy(value) {
            progressBusy = value;
          },
          get progressEpoch() {
            return progressEpoch;
          },
          set progressEpoch(value) {
            progressEpoch = value;
          },
          get progressNextAt() {
            return progressNextAt;
          },
          set progressNextAt(value) {
            progressNextAt = value;
          },
          get progressSourceKey() {
            return progressSourceKey;
          },
          set progressSourceKey(value) {
            progressSourceKey = value;
          },
          get query() {
            return query;
          },
          get radiusPx() {
            return radiusPx;
          },
          set radiusPx(value) {
            radiusPx = value;
          },
          get refreshCaption() {
            return refreshCaption;
          },
          get refreshRendererOptions() {
            return refreshRendererOptions;
          },
          get renderBusy() {
            return renderBusy;
          },
          set renderBusy(value) {
            renderBusy = value;
          },
          get rendererChoice() {
            return rendererChoice;
          },
          get resetRendering() {
            return resetRendering;
          },
          get sameSource() {
            return sameSource;
          },
          get scan() {
            return scan;
          },
          get scanIntervalMs() {
            return scanIntervalMs;
          },
          get scanTimer() {
            return scanTimer;
          },
          set scanTimer(value) {
            scanTimer = value;
          },
          get seekBar() {
            return seekBar;
          },
          set seekBar(value) {
            seekBar = value;
          },
          get selectedModeOnly() {
            return selectedModeOnly;
          },
          get setCaption() {
            return setCaption;
          },
          get slowCaptures() {
            return slowCaptures;
          },
          set slowCaptures(value) {
            slowCaptures = value;
          },
          get sourceCapabilities() {
            return sourceCapabilities;
          },
          set sourceCapabilities(value) {
            sourceCapabilities = value;
          },
          get sourceCertainlyHidden() {
            return sourceCertainlyHidden;
          },
          get sourceKey() {
            return sourceKey;
          },
          get sourceLabel() {
            return sourceLabel;
          },
          get sourceList() {
            return sourceList;
          },
          set sourceList(value) {
            sourceList = value;
          },
          get sourceVisibilityBlocked() {
            return sourceVisibilityBlocked;
          },
          set sourceVisibilityBlocked(value) {
            sourceVisibilityBlocked = value;
          },
          get sources() {
            return sources;
          },
          set sources(value) {
            sources = value;
          },
          get testingAll() {
            return testingAll;
          },
          set testingAll(value) {
            testingAll = value;
          },
          get updatePaintTimer() {
            return updatePaintTimer;
          },
          get validMediaRequest() {
            return validMediaRequest;
          },
          get videoHidden() {
            return videoHidden;
          },
          set videoHidden(value) {
            videoHidden = value;
          },
          get visibilityObserver() {
            return visibilityObserver;
          },
          set visibilityObserver(value) {
            visibilityObserver = value;
          },
          get wakeTimer() {
            return wakeTimer;
          },
          set wakeTimer(value) {
            wakeTimer = value;
          },
          get widthPercent() {
            return widthPercent;
          },
          set widthPercent(value) {
            widthPercent = value;
          },
          // Lazy: the queue block (SECTION 6) is created after this controller.
          get watchQueueView() {
            return queueView;
          },
          get openEnlarged() {
            return openEnlarged;
          },
          set openEnlarged(value) {
            openEnlarged = value;
          },
          get closeEnlargedAction() {
            return closeEnlargedAction;
          },
          set closeEnlargedAction(value) {
            closeEnlargedAction = value;
          },
          get enlargedController() {
            return enlargeController;
          },
          set enlargedController(value) {
            enlargeController = value;
          },
        });
        const video_ZentralVideoCaptionsAvailable =
          window.ZentralModuleLoader.load(
            "additional/video/controllers/ZentralVideoCaptions.js",
            { optional: true, owner: "video/ZentralVideoCaptions" },
          );
        const { setCaption, clearCaptionWatch, refreshCaption } =
          video_ZentralVideoCaptionsAvailable
            ? window.ZentralModuleLoader.create(
                "video/ZentralVideoCaptions",
                {
                  get ACTOR() {
                    return ACTOR;
                  },
                  get CAPTIONS_PREF() {
                    return CAPTIONS_PREF;
                  },
                  get CAPTION_EVENTS_PREF() {
                    return CAPTION_EVENTS_PREF;
                  },
                  get CAPTION_RECOVERY_PREF() {
                    return CAPTION_RECOVERY_PREF;
                  },
                  get box() {
                    return box;
                  },
                  get Services() {
                    return Services;
                  },
                  get SUSPEND_HIDDEN_PREF() {
                    return SUSPEND_HIDDEN_PREF;
                  },
                  get SUSPEND_VISIBLE_PREF() {
                    return SUSPEND_VISIBLE_PREF;
                  },
                  get bridges() {
                    return bridges;
                  },
                  get captionBusy() {
                    return captionBusy;
                  },
                  set captionBusy(value) {
                    captionBusy = value;
                  },
                  get captionIntervalMs() {
                    return captionIntervalMs;
                  },
                  get captionNode() {
                    return captionNode;
                  },
                  set captionNode(value) {
                    captionNode = value;
                  },
                  get captionText() {
                    return captionText;
                  },
                  set captionText(value) {
                    captionText = value;
                  },
                  get captionWatch() {
                    return captionWatch;
                  },
                  set captionWatch(value) {
                    captionWatch = value;
                  },
                  get compactPaused() {
                    return compactPaused;
                  },
                  set compactPaused(value) {
                    compactPaused = value;
                  },
                  get current() {
                    return current;
                  },
                  set current(value) {
                    setCurrentVideoSource(value);
                  },
                  get disposed() {
                    return disposed;
                  },
                  set disposed(value) {
                    disposed = value;
                  },
                  get enabled() {
                    return enabled;
                  },
                  get featureOn() {
                    return featureOn;
                  },
                  get lastCaptionPollAt() {
                    return lastCaptionPollAt;
                  },
                  set lastCaptionPollAt(value) {
                    lastCaptionPollAt = value;
                  },
                  get lastCaptionRecoveryAt() {
                    return lastCaptionRecoveryAt;
                  },
                  set lastCaptionRecoveryAt(value) {
                    lastCaptionRecoveryAt = value;
                  },
                  get limited() {
                    return limited;
                  },
                  get picture() {
                    return picture;
                  },
                  set picture(value) {
                    picture = value;
                  },
                  get powerOn() {
                    return powerOn;
                  },
                  get previewVisible() {
                    return previewVisible;
                  },
                  get query() {
                    return query;
                  },
                  get restartCaptionTimer() {
                    return restartCaptionTimer;
                  },
                  get sameSource() {
                    return sameSource;
                  },
                  get sourceVisibilityBlocked() {
                    return sourceVisibilityBlocked;
                  },
                  set sourceVisibilityBlocked(value) {
                    sourceVisibilityBlocked = value;
                  },
                  get videoHidden() {
                    return videoHidden;
                  },
                  set videoHidden(value) {
                    videoHidden = value;
                  },
                },
                { optional: true },
              ) ||
              Object.fromEntries(
                ["setCaption", "clearCaptionWatch", "refreshCaption"].map(
                  (name) => [name, () => undefined],
                ),
              )
            : Object.fromEntries(
                ["setCaption", "clearCaptionWatch", "refreshCaption"].map(
                  (name) => [name, () => undefined],
                ),
              );
        window.ZentralModuleLoader.load(
          "additional/video/controllers/ZentralVideoScheduling.js",
          { owner: "video" },
        );
        const {
          updatePaintTimer,
          compactTabbarHidden,
          pauseCompactPreview,
          syncCompactVisibility,
          stop,
          start,
        } = window.ZentralModuleLoader.create("video/ZentralVideoScheduling", {
          get closeEnlarged() {
            return closeEnlarged;
          },
          get ACTOR() {
            return ACTOR;
          },
          get FRAME_MS() {
            return FRAME_MS;
          },
          get IDLE_TIMER_PREF() {
            return IDLE_TIMER_PREF;
          },
          get LIVE_MODES() {
            return LIVE_MODES;
          },
          get Services() {
            return Services;
          },
          get WORKING_MODES() {
            return WORKING_MODES;
          },
          get activeScanToken() {
            return activeScanToken;
          },
          set activeScanToken(value) {
            activeScanToken = value;
          },
          get actorAttempted() {
            return actorAttempted;
          },
          set actorAttempted(value) {
            actorAttempted = value;
          },
          get actorReady() {
            return actorReady;
          },
          set actorReady(value) {
            actorReady = value;
          },
          get box() {
            return box;
          },
          set box(value) {
            box = value;
          },
          get bridges() {
            return bridges;
          },
          get browserReports() {
            return browserReports;
          },
          get cancelExperimentTests() {
            return cancelExperimentTests;
          },
          get captionTimer() {
            return captionTimer;
          },
          set captionTimer(value) {
            captionTimer = value;
          },
          get clearCaptionWatch() {
            return clearCaptionWatch;
          },
          get compactCheckTimer() {
            return compactCheckTimer;
          },
          set compactCheckTimer(value) {
            compactCheckTimer = value;
          },
          get compactHiddenSince() {
            return compactHiddenSince;
          },
          set compactHiddenSince(value) {
            compactHiddenSince = value;
          },
          get compactHovering() {
            return compactHovering;
          },
          set compactHovering(value) {
            compactHovering = value;
          },
          get compactMountTimer() {
            return compactMountTimer;
          },
          set compactMountTimer(value) {
            compactMountTimer = value;
          },
          get compactPaused() {
            return compactPaused;
          },
          set compactPaused(value) {
            compactPaused = value;
          },
          get compactResumeSource() {
            return compactResumeSource;
          },
          set compactResumeSource(value) {
            compactResumeSource = value;
          },
          get current() {
            return current;
          },
          set current(value) {
            setCurrentVideoSource(value);
          },
          get decodedCanvas() {
            return decodedCanvas;
          },
          set decodedCanvas(value) {
            decodedCanvas = value;
          },
          get diagnostics() {
            return diagnostics;
          },
          get dirtyBrowsers() {
            return dirtyBrowsers;
          },
          get discoveryCache() {
            return discoveryCache;
          },
          get discoveryLocks() {
            return discoveryLocks;
          },
          get discoveryWakeTimer() {
            return discoveryWakeTimer;
          },
          set discoveryWakeTimer(value) {
            discoveryWakeTimer = value;
          },
          get discoveryWinner() {
            return discoveryWinner;
          },
          set discoveryWinner(value) {
            discoveryWinner = value;
          },
          get disposed() {
            return disposed;
          },
          set disposed(value) {
            disposed = value;
          },
          get enabled() {
            return enabled;
          },
          get ensureActor() {
            return ensureActor;
          },
          get featureOn() {
            return featureOn;
          },
          get frameTimer() {
            return frameTimer;
          },
          set frameTimer(value) {
            frameTimer = value;
          },
          get liveBridgeEnabled() {
            return liveBridgeEnabled;
          },
          get metrics() {
            return metrics;
          },
          get queueRememberResume() {
            return queueRememberResume;
          },
          get mount() {
            return mount;
          },
          get mountObserver() {
            return mountObserver;
          },
          set mountObserver(value) {
            mountObserver = value;
          },
          get nextHealthCheck() {
            return nextHealthCheck;
          },
          set nextHealthCheck(value) {
            nextHealthCheck = value;
          },
          get nextRenderProbe() {
            return nextRenderProbe;
          },
          set nextRenderProbe(value) {
            nextRenderProbe = value;
          },
          get nextStillCapture() {
            return nextStillCapture;
          },
          set nextStillCapture(value) {
            nextStillCapture = value;
          },
          get paint() {
            return paint;
          },
          get paintTimerMs() {
            return paintTimerMs;
          },
          set paintTimerMs(value) {
            paintTimerMs = value;
          },
          get pauseWhenCompactHidden() {
            return pauseWhenCompactHidden;
          },
          get previewAutoSelected() {
            return previewAutoSelected;
          },
          set previewAutoSelected(value) {
            previewAutoSelected = value;
          },
          get previewMode() {
            return previewMode;
          },
          set previewMode(value) {
            previewMode = value;
          },
          get previewVisible() {
            return previewVisible;
          },
          get queuedDiscovery() {
            return queuedDiscovery;
          },
          set queuedDiscovery(value) {
            queuedDiscovery = value;
          },
          get queuedFullScan() {
            return queuedFullScan;
          },
          set queuedFullScan(value) {
            queuedFullScan = value;
          },
          get refreshSettingList() {
            return refreshSettingList;
          },
          get releaseBridge() {
            return releaseBridge;
          },
          get renderBusy() {
            return renderBusy;
          },
          set renderBusy(value) {
            renderBusy = value;
          },
          get rendererChoice() {
            return rendererChoice;
          },
          get rendererRetryCounts() {
            return rendererRetryCounts;
          },
          get resetProgressSync() {
            return resetProgressSync;
          },
          get resetRendering() {
            return resetRendering;
          },
          get restartCaptionTimer() {
            return restartCaptionTimer;
          },
          get restartDiscoveryTimer() {
            return restartDiscoveryTimer;
          },
          get restartVisibilityTimer() {
            return restartVisibilityTimer;
          },
          get scan() {
            return scan;
          },
          get scanGeneration() {
            return scanGeneration;
          },
          set scanGeneration(value) {
            scanGeneration = value;
          },
          get scanTimer() {
            return scanTimer;
          },
          set scanTimer(value) {
            scanTimer = value;
          },
          get scanning() {
            return scanning;
          },
          set scanning(value) {
            scanning = value;
          },
          get select() {
            return select;
          },
          get setCaption() {
            return setCaption;
          },
          get sourceVisibilityTimer() {
            return sourceVisibilityTimer;
          },
          set sourceVisibilityTimer(value) {
            sourceVisibilityTimer = value;
          },
          get sources() {
            return sources;
          },
          set sources(value) {
            sources = value;
          },
          get syncProgressState() {
            return syncProgressState;
          },
          get unavailableBySource() {
            return unavailableBySource;
          },
          get videoHidden() {
            return videoHidden;
          },
          set videoHidden(value) {
            videoHidden = value;
          },
          get visibilityCheckAt() {
            return visibilityCheckAt;
          },
          set visibilityCheckAt(value) {
            visibilityCheckAt = value;
          },
          get visibilityPolicyApplies() {
            return visibilityPolicyApplies;
          },
          get wakeTimer() {
            return wakeTimer;
          },
          set wakeTimer(value) {
            wakeTimer = value;
          },
        });
        if (typeof gBrowser === "undefined") return;
        // Sine can execute an updated .uc.js while an older instance still runs.
        // Shut that instance down so its actor errors cannot mask the new bridge.
        try {
          window.ZentralVideoPreview?.destroy?.();
        } catch (error) {
          console.warn(
            "[ZentralVideoPreview] Could not stop previous build",
            error,
          );
        }
        const PREF = "zen.workspace.zentral.video_preview.enabled";
        // Opt-in "alternative compact version" of the preview card and the watch-queue card: one attribute on each.
        const COMPACT_STYLE_PREF = "zen.workspace.zentral.video_preview.alt_compact";
        // "Compact only when space is tight": the shared arbiter (loader/ZentralSpaceBudget.js) decides; this card offers
        // two sizes and applies the answer.
        const COMPACT_AUTO_PREF = "zen.workspace.zentral.video_preview.alt_compact_auto";
        const EXPERIMENTAL_DISABLED_PREF =
          "zen.workspace.zentral.video_preview.disable_experimental_bridge";
        const STRICT_MODE_PREF =
          "zen.workspace.zentral.video_preview.selected_mode_only";
        let previewTransitionReason = "";
        let previewModeNotice = null;
        const KEEP_VISIBLE_PREF =
          "zen.workspace.zentral.video_preview.keep_source_visible";
        let visibilityCheckAt = 0,
          visibilitySourceKey = "",
          sourceVisibilityBlocked = false;
        let sourceVisibilityTimer = null,
          sourceVisibilityBusy = false;
        const PAUSE_COMPACT_PREF =
          "zen.workspace.zentral.video_preview.pause_when_compact_hidden";
        const RENDER_PREF = "zen.workspace.zentral.video_preview.renderer";
        const DISCOVERY_PREF = "zen.workspace.zentral.video_preview.discovery";
        const DIRECT_DISCOVERY_NOTICE =
          "Direct reads only tab documents exposed locally to the browser UI. Remote tabs are unsupported, including local files opened in a remote process. File type (.mp4, etc.) does not determine availability. Direct does not fall back to Frame or Actor.";
        const WIDTH_PREF = "zen.workspace.zentral.video_preview.width_percent";
        const FIT_WIDTH_PREF = "zen.workspace.zentral.video_preview.fit_width";
        const HEIGHT_PREF = "zen.workspace.zentral.video_preview.height_px";
        const RADIUS_PREF = "zen.workspace.zentral.video_preview.radius_px";
        const FRAMING_PREF = "zen.workspace.zentral.video_preview.framing";
        const HIDE_DUPLICATES_PREF =
          "zen.workspace.zentral.video_preview.hide_muted_duplicates";
        const REQUIRE_AUDIO_PREF =
          "zen.workspace.zentral.video_preview.require_audio";
        const AUTO_SHOW_PREF =
          "zen.workspace.zentral.video_preview.auto_show_video";
        const CAPTURE_WIDTH_PREF =
          "zen.workspace.zentral.video_preview.capture_width_px";
        const PLAY_BUTTON_PREF =
          "zen.workspace.zentral.video_preview.play_button";
        const MUTE_BUTTON_PREF =
          "zen.workspace.zentral.video_preview.mute_button";
        const NEXT_SOURCE_BUTTON_PREF =
          "zen.workspace.zentral.video_preview.next_source_button";
        const OPEN_TAB_BUTTON_PREF =
          "zen.workspace.zentral.video_preview.open_tab_button";
        const HIDE_BUTTON_PREF =
          "zen.workspace.zentral.video_preview.hide_button";
        const AUTO_HEIGHT_BUTTON_PREF =
          "zen.workspace.zentral.video_preview.auto_height_button";
        const FRAMING_BUTTON_PREF =
          "zen.workspace.zentral.video_preview.framing_button";
        const SUBTITLES_BUTTON_PREF =
          "zen.workspace.zentral.video_preview.subtitles_button";
        const SKIP_BACK_BUTTON_PREF =
          "zen.workspace.zentral.video_preview.skip_back_button";
        const SKIP_FORWARD_BUTTON_PREF =
          "zen.workspace.zentral.video_preview.skip_forward_button";
        const VIDEO_HIDDEN_PREF =
          "zen.workspace.zentral.video_preview.video_hidden";
        const BINARY_FRAMES_PREF =
          "zen.workspace.zentral.video_preview.binary_frames";
        const DISPLAY_CAP_PREF =
          "zen.workspace.zentral.video_preview.display_capture_cap";
        const ADAPTIVE_DETAIL_PREF =
          "zen.workspace.zentral.video_preview.adaptive_detail";
        const MEDIA_EVENTS_PREF =
          "zen.workspace.zentral.video_preview.media_event_hints";
        const CAPTIONS_PREF =
          "zen.workspace.zentral.video_preview.youtube_captions";
        const IDLE_TIMER_PREF =
          "zen.workspace.zentral.video_preview.stop_idle_timer";
        const AUDIO_CACHE_PREF =
          "zen.workspace.zentral.video_preview.audio_probe_cache";
        const FRAME_AWARE_PREF =
          "zen.workspace.zentral.video_preview.frame_aware_capture";
        const CAPTION_EVENTS_PREF =
          "zen.workspace.zentral.video_preview.caption_events";
        const PIN_BUTTON_PREF =
          "zen.workspace.zentral.video_preview.pin_source_button";
        const COMPACT_BUTTON_PREF =
          "zen.workspace.zentral.video_preview.compact_card_button";
        const COMPACT_STATE_PREF =
          "zen.workspace.zentral.video_preview.compact_card";
        const PERF_DIAG_PREF =
          "zen.workspace.zentral.video_preview.performance_diagnostics";
        const SUSPEND_HIDDEN_PREF =
          "zen.workspace.zentral.video_preview.suspend_hidden_preview";
        const LIGHT_MONITOR_PREF =
          "zen.workspace.zentral.video_preview.light_frame_monitoring";
        const SLOW_HEALTH_PREF =
          "zen.workspace.zentral.video_preview.slow_health_checks";
        const PINNED_DISCOVERY_PREF =
          "zen.workspace.zentral.video_preview.pinned_discovery_only";
        const CAPTION_RECOVERY_PREF =
          "zen.workspace.zentral.video_preview.slow_caption_recovery";
        const RETRY_BACKOFF_PREF =
          "zen.workspace.zentral.video_preview.renderer_retry_backoff";
        const SUSPEND_VISIBLE_PREF =
          "zen.workspace.zentral.video_preview.suspend_when_source_visible";
        const POWER_PREFS = [
          SUSPEND_HIDDEN_PREF,
          LIGHT_MONITOR_PREF,
          SLOW_HEALTH_PREF,
          PINNED_DISCOVERY_PREF,
          CAPTION_RECOVERY_PREF,
          RETRY_BACKOFF_PREF,
          SUSPEND_VISIBLE_PREF,
        ];
        const featureOn = (pref) => Services.prefs.getBoolPref(pref, true);
        function readInt(pref, fallback) {
          try {
            return Services.prefs.getIntPref(pref, fallback);
          } catch (_) {
            return fallback;
          }
        }
        // Store tenths of an fps as an integer so the slowest choice is exactly 0.1 fps.
        const CAPTURE_RATE_PREF =
          "zen.workspace.zentral.video_preview.capture_rate_tenths";
        // Normal performance controls: timing preferences are milliseconds.
        const SCAN_INTERVAL_PREF =
          "zen.workspace.zentral.video_preview.scan_interval_ms";
        const CAPTION_POLL_PREF =
          "zen.workspace.zentral.video_preview.caption_poll_ms";
        const CANVAS_STREAM_WIDTH_PREF =
          "zen.workspace.zentral.video_preview.canvas_stream_width_px";
        const CANVAS_STREAM_FPS_PREF =
          "zen.workspace.zentral.video_preview.canvas_stream_fps";
        const SCAN_INTERVALS = [0, 5000, 15000, 30000, 60000, 120000];
        const CAPTION_INTERVALS = [250, 500, 750, 1500, 3000];
        // OW-94 (plan B7.1): while Game Mode holds the timers, discovery has no interval. `restartDiscoveryTimer`
        // already reads 0 as "no interval" and -1 as "event/manual-only session", so the whole session lifecycle keeps
        // working: the preview still paints its current frame, it just stops scanning for new ones.
        // This must NOT stop the video playing: nothing here pauses media, tears down a receiver, or detaches a
        // rendering surface (plan B7's owner gate is exactly that a podcast keeps playing).
        function scanIntervalMs() {
          if (videoPerformancePaused()) return 0;
          const value = readInt(SCAN_INTERVAL_PREF, 5000);
          return SCAN_INTERVALS.includes(value) ? value : 5000;
        }
        function captionIntervalMs() {
          const value = readInt(CAPTION_POLL_PREF, 750);
          return CAPTION_INTERVALS.includes(value) ? value : 750;
        }
        function canvasStreamWidth() {
          const value = readInt(CANVAS_STREAM_WIDTH_PREF, 640);
          return [160, 240, 320, 480, 640].includes(value) ? value : 640;
        }
        function canvasStreamFps() {
          const value = readInt(CANVAS_STREAM_FPS_PREF, 30);
          return [5, 10, 15, 24, 30].includes(value) ? value : 30;
        }
        // POWER SAVING (build 22): normal playback samples presentation at 2 s;
        // diagnostics retain every callback. First-frame proof is never skipped.
        // Receiver teardown preserves source audio and pin/selection. Resume
        // creates a fresh, generation-fenced receiver and detaches the fallback
        // only after presentation is confirmed again. Never pause source media.
        // Low-impact power defaults apply independently of the experiments switch.
        // The switch exposes controls; it does not disable normal optimizations.
        function powerOn(pref) {
          return Services.prefs.getBoolPref(
            pref,
            pref !== SUSPEND_VISIBLE_PREF,
          );
        }
        function applyPowerSettings() {
          lastCaptionRecoveryAt = 0;
          visibilityCheckAt = 0;
          resetRendering();
          restartVisibilityTimer();
          restartCaptionTimer();
          suspendHiddenReceiver();
          wakePaint();
          injectSetting();
        }
        function healthIntervalMs(mode = previewMode) {
          return powerOn(SLOW_HEALTH_PREF) && !testingAll
            ? ["native", "frame-native"].includes(mode)
              ? 15000
              : 10000
            : POLL_MS;
        }
        function visibilityIntervalMs() {
          return powerOn(SLOW_HEALTH_PREF) ? 1500 : 750;
        }
        function discoveryTimerTick() { metrics.discoveryTimerTicks++; scan(); }
        function restartDiscoveryTimer() {
          clearInterval(scanTimer);
          // -1 is an active-session marker for event/manual-only discovery.
          // Other lifecycle code uses scanTimer to distinguish stopped sessions.
          scanTimer = scanIntervalMs()
            ? setInterval(discoveryTimerTick, scanIntervalMs())
            : -1;
        }
        function visibilityTimerTick() { metrics.visibilityTimerTicks++; guardLiveSourceVisibility(); }
        function captionTimerTick() { metrics.captionTimerTicks++; refreshCaption(); }
        function restartVisibilityTimer() {
          clearInterval(sourceVisibilityTimer);
          sourceVisibilityTimer =
            scanTimer && current && visibilityPolicyApplies()
              ? setInterval(visibilityTimerTick, visibilityIntervalMs())
              : null;
        }
        function restartCaptionTimer() {
          clearInterval(captionTimer);
          captionTimer =
            enabled() &&
            scanTimer &&
            current &&
            featureOn(CAPTIONS_PREF) &&
            Services.prefs.getBoolPref(
              "zen.workspace.zentral.video_preview.captions_visible",
              true,
            ) &&
            !videoHidden &&
            !compactPaused &&
            window.ZentralModuleLoader?.has("video/ZentralVideoCaptions") &&
            window.ZentralModuleLoader?.has("video/caption-layout")
              ? setInterval(captionTimerTick, captionIntervalMs())
              : null;
        }
        const CAPTURE_RATES = [1, 2, 5, 10, 20, 50, 100, 150, 240, 300, 600];
        function captureRateTenths() {
          try {
            const value = Services.prefs.getIntPref(CAPTURE_RATE_PREF, 100);
            return CAPTURE_RATES.includes(value) ? value : 100;
          } catch (_) {
            return 100;
          }
        }
        function captureIntervalMs() {
          return Math.ceil(10000 / captureRateTenths());
        }
        function captureRateDescription(tenths) {
          return (
            `Up to ${tenths / 10} still captures per second` +
            (tenths === 1 ? " (one every 10 seconds)" : "") +
            ", " +
            `${Number((tenths / 100).toFixed(2))}× the capture requests of the default 10 fps. ` +
            "Higher rates can use more CPU; actual cost depends on the video, " +
            "capture detail and your system. Native and stream methods follow the " +
            "source video and are not capped by this setting."
          );
        }
        // Only frame capture and page snapshots use this longest-edge cap.
        // Live cloning and streams use their own rendering paths.
        function captureWidth() {
          try {
            const value = Services.prefs.getIntPref(CAPTURE_WIDTH_PREF, 480);
            return [160, 240, 320, 480, 640].includes(value) ? value : 480;
          } catch (_) {
            return 480;
          }
        }
        // BEGIN GENERATED EXPERIMENTAL HELPERS
        const CAPTION_FRAME_SOURCE = window.ZentralModuleLoader.readText(
          "additional/video/content/ZentralVideoBasicFrame.js",
          "video",
        );
        const EXPERIMENT_HELPER_ID = "4a4f1a02e13063aa";
        const EXPERIMENTAL_FRAME_SOURCE = window.ZentralModuleLoader.readText(
          "additional/video/content/ZentralVideoFrame.js",
          "video",
        );
        // END GENERATED EXPERIMENTAL HELPERS
        const BUILD = "video-preview-2026-12-20-59-n03-n07";

        const ACTOR = "ZentralVideoBridgeV12Resolved_" + EXPERIMENT_HELPER_ID;
        const CHANNEL =
          "ZentralVideoPreview:" + Math.random().toString(36).slice(2);
        const FRAME_URI =
          "data:application/javascript;charset=utf-8," +
          encodeURIComponent(
            CAPTION_FRAME_SOURCE.replaceAll("__CHANNEL__", CHANNEL),
          );
        const EXPERIMENTAL_FRAME_URI =
          "data:application/javascript;charset=utf-8," +
          encodeURIComponent(
            EXPERIMENTAL_FRAME_SOURCE.replaceAll("__CHANNEL__", CHANNEL),
          );
        const LEGACY_CAPTURE_PREF =
          "zen.workspace.zentral.video_preview.experimental_legacy_capture";
        const experimentSources = new Set();
        let experimentTestToken = 0;
        let lastExperiment = null;
        let experimentFallbackGeneration = -1;
        const bridges = new Map();
        const browserReports = new Map();
        let nextRequest = 0;
        let actorModuleURI = "";
        const discoveryLocks = new Map();
        let discoveryWinner = null;
        const failedRenderers = new Set();
        const metrics = {
          scans: 0,
          discoveryTimerTicks: 0,
          visibilityTimerTicks: 0,
          captionTimerTicks: 0,
          discoveryCalls: 0,
          discoveryCacheHits: 0,
          dirtyInspections: 0,
          paintWakeups: 0,
          lastScanMs: 0,
          frames: 0,
          captureMs: 0,
          bytes: 0,
          paintMs: 0,
          paintPasses: 0,
          skippedFrames: 0,
          failures: 0,
          lastFrameAt: 0,
          effectiveFps: 0,
          transport: {
            raw: { frames: 0, ms: 0, bytes: 0 },
            jpeg: { frames: 0, ms: 0, bytes: 0 },
          },
        };
        let actorReady = false;
        let actorAttempted = false;
        const methodState = {
          frame: "waiting",
          actor: "waiting",
          direct: "waiting",
          "frame-native": "choose a video",
          "frame-stream": "choose a video",
          "canvas-stream": "choose a video",
          native: "choose a video",
          stream: "choose a video",
          canvas: "choose a video",
          snapshot: "choose a video",
        };
        const directIds = new WeakMap();
        let nextDirectId = 0;
        let previewBrowser = null;
        let decodedCanvas = null;
        let previewGeneration = 0;
        let previewMode = null;
        let noPictureChecks = 0;
        let previewAutoSelected = false;
        let videoHidden = Services.prefs.getBoolPref(VIDEO_HIDDEN_PREF, false);
        let cardCompact = Services.prefs.getBoolPref(COMPACT_STATE_PREF, false);
        let pinnedSource = null;
        let captionBusy = false;
        let captionWatch = null;
        let lastCaptionPollAt = 0;
        let lastCaptionRecoveryAt = 0;
        let adaptiveWidth = 0;
        let slowCaptures = 0;
        let fastCaptures = 0;
        let captionText = "";
        let captionNode = null;
        let captionTimer = null;
        let pictureObserver = null;
        let cardObserver = null;
        let wakeTimer = null;
        let visibilityObserver = null;
        const recentFrames = [];
        const audioProbeCache = new WeakMap();
        const unavailableBySource = new Map();
        const rendererRetryCounts = new Map();
        const POLL_MS = 5000;
        const FRAME_MS = 100; // Probe for sources and check live preview health.
        const LIVE_MODES = [
          "frame-native",
          "native",
          "frame-stream",
          "stream",
          "canvas-stream",
        ];
        const RENDER_MODES = [...LIVE_MODES, "canvas", "snapshot"];
        const WORKING_MODES = ["canvas", "snapshot"];
        let renderBusy = false;
        let testingAll = false;
        let experimentCanvasAnchor = null;
        let nextRenderProbe = 0;
        let nextHealthCheck = 0;
        let lastHealth = null;
        let heightPx = 0,
          radiusPx = 0;
        // A crop belongs to the video, not to one discovery result or frame.
        const cropStates = new Map();
        const CROP_DELAY_MS = 3000;
        try {
          heightPx = Math.max(
            0,
            Math.min(800, Services.prefs.getIntPref(HEIGHT_PREF, 0)),
          );
        } catch (_) {}
        try {
          radiusPx = Math.max(0, Math.min(24, readInt(RADIUS_PREF, 0)));
        } catch (_) {}
        let widthPercent = 100;
        try {
          widthPercent = Math.max(35, Math.min(100, readInt(WIDTH_PREF, 100)));
        } catch (_) {}
        let disposed = false;
        let scanning = false;
        let activeScanToken = 0;
        let scanCursor = 0;
        // Events mark individual browsers dirty; the bounded sweep is a safety net.
        const dirtyBrowsers = new Set();
        const discoveryCache = new Map();
        const DISCOVERY_CACHE_MS = 20000;
        const EMPTY_DISCOVERY_CACHE_MS = 5000;
        let discoveryWakeTimer = null;
        let queuedDiscovery = false;
        let queuedFullScan = false;
        let sources = [];
        let current = null, sourceTimersReady = false;
        function setCurrentVideoSource(value) {
          const changed = !!current !== !!value;
          current = value;
          // The controllers all publish source transitions through this setter.
          if (changed && sourceTimersReady) {
            restartVisibilityTimer();
            restartCaptionTimer();
          }
        }
        // OW-113: Boost asks for the tab behind the sidebar's selected video source before it unloads anything.
        // `current` is the module state every controller already writes (`deps.current = source`), so a getter over
        // it needs no second writer, no listener and no polling. A panel-only source has no ordinary tab, and a
        // disconnected/closing tab is not a live source. Destroy removes the getter (see below).
        const sourceTabGetter = () => {
          const sourceTab = current?.tab;
          return sourceTab && sourceTab.isConnected !== false && !sourceTab.closing
            ? sourceTab
            : null;
        };
        let sourceTabGetterInstalled = false;
        try {
          Object.defineProperty(window, "__zentralVideoSourceTab", {
            configurable: true,
            get: sourceTabGetter,
          });
          sourceTabGetterInstalled = true;
        } catch (_) {}
        let box = null;
        // Set by the sidebar controller so the queue can open/close the same enlarged card
        // without a second copy of the enlarge controller.
        let openEnlarged = null, closeEnlargedAction = null;
        // VQ-6.16: the enlarge controller itself, published by the sidebar block (`publishEnlargeHandles`) so the queue's
        // fullscreen goes through the one state machine instead of a second copy of the ownership rule.
        let enlargeController = null;
        let canvas = null;
        let caption = null;
        let playButton = null;
        let muteButton = null;
        let seekBar = null;
        const PROGRESS_REFRESH_MS = 1000;
        let progressBusy = false;
        let progressEpoch = 0,
          progressSourceKey = "",
          progressNextAt = 0;
        let picture = null;
        let sourceList = null;
        let sourceCapabilities = null;
        let controlBar = null;
        const videoPerformance = window.ZentralRuntime?.performance || null;
        const videoPerformancePaused = () => Boolean(videoPerformance?.isPaused?.());
        let scanTimer = null;
        let frameTimer = null;
        let paintTimerMs = 0;
        let nextStillCapture = 0;
        let captureWorkMs = 0;
        let lastPaintStatusAt = 0;
        let mountObserver = null;
        let compactCheckTimer = null;
        let compactPaused = false;
        sourceTimersReady = true;
        let compactResumeSource = null;
        let compactHovering = false;
        let compactHiddenSince = 0;
        let compactMountTimer = null;
        let scanGeneration = 0;
        let settingsInstance = null;
        let settingsHookCleanup = null;
        let settingsCategoryGuard = null;
        const diagnostics = {
          phase: "waiting for startup",
          module: "",
          anchor: "",
          inspected: 0,
          found: 0,
          lastError: "",
          snapshotErrors: 0,
        };

        function methodError(method, error) {
          const message = String(error);
          methodState[method] = message.slice(0, 160);
          // A failed optional bridge should not obscure a successful one.
          if (
            Object.values(methodState).every(
              (state) => !state.startsWith("working"),
            )
          )
            recordError(error);
        }

        function recordError(error) {
          const message = String(error);
          if (diagnostics.lastError !== message) {
            diagnostics.lastError = message;
            console.warn("[ZentralVideoPreview]", error);
          }
        }

        function enabled() {
          try {
            return Services.prefs.getBoolPref(PREF, true);
          } catch (_) {
            return true;
          }
        }

        function hideMutedDuplicates() {
          try {
            return Services.prefs.getBoolPref(HIDE_DUPLICATES_PREF, true);
          } catch (_) {
            return true;
          }
        }
        function requireAudio() {
          try {
            return Services.prefs.getBoolPref(REQUIRE_AUDIO_PREF, true);
          } catch (_) {
            return true;
          }
        }
        function autoShowVideo() {
          try {
            return Services.prefs.getBoolPref(AUTO_SHOW_PREF, true);
          } catch (_) {
            return true;
          }
        }

        function fillWidth() {
          try {
            return Services.prefs.getBoolPref(FIT_WIDTH_PREF, true);
          } catch (_) {
            return true;
          }
        }
        function framingChoice() {
          try {
            const pref = Services.prefs.getStringPref(FRAMING_PREF, "auto");
            return ["auto", "contain", "cover"].includes(pref) ? pref : "auto";
          } catch (_) {
            return "auto";
          }
        }

        function pauseWhenCompactHidden() {
          try {
            return Services.prefs.getBoolPref(PAUSE_COMPACT_PREF, true);
          } catch (_) {
            return true;
          }
        }

        // Sidebar live renderers are normal features; diagnostic/source controls
        // and the separate legacy capture opt-in still require experiments.
        function nativePreviewEnabled() {
          return rendererChoice() === "frame-native";
        }
        function normalLivePreviewEnabled() {
          const choice = rendererChoice();
          return choice === "auto" || LIVE_MODES.includes(choice);
        }
        function liveBridgeEnabled() {
          return normalLivePreviewEnabled() || !experimentalBridgeDisabled();
        }
        function liveModeEnabled(mode) {
          return LIVE_MODES.includes(mode);
        }

        function autoPreviewChoice(choice) {
          return (
            ["auto", "canvas", "snapshot"].includes(choice) ||
            (liveBridgeEnabled() &&
              LIVE_MODES.includes(choice) &&
              liveModeEnabled(choice))
          );
        }

        function experimentalBridgeDisabled() {
          try {
            return Services.prefs.getBoolPref(EXPERIMENTAL_DISABLED_PREF, true);
          } catch (_) {
            return true;
          }
        }

        // SECTION 2: Content transport, helper loading and bounded IPC.

        // SECTION 3: Video settings and opt-in diagnostic controls.

        // Compatibility adapter: keep the historic method name, but use Video.
        // Move existing controls before removing an old Video-dev shell so a
        // re-injection does not discard listeners, report text or preferences.

        // BEGIN GENERATED EXPERIMENTAL DIAGNOSTICS
        // Embedded in the chrome runtime. No page script can invoke these helpers.
        let combinedReportText = "";

        // END GENERATED EXPERIMENTAL DIAGNOSTICS

        function rendererChoice() {
          try {
            const value = Services.prefs.getStringPref(RENDER_PREF, "auto");
            return RENDER_MODES.includes(value) ? value : "auto";
          } catch (_) {
            return "canvas";
          }
        }

        function selectedModeOnly() {
          return (
            rendererChoice() !== "auto" &&
            Services.prefs.getBoolPref(STRICT_MODE_PREF, false)
          );
        }
        function nativePreviewDeferred() {
          // Deferring native cloning must not hide the receiver before stream
          // or frame fallbacks can run. Only the explicit suspension preference
          // or strict native-only choice may stop rendering for source visibility.
          return (
            current?.data.kind === "video" &&
            sourceVisibilityBlocked &&
            !previewMode &&
            (powerOn(SUSPEND_VISIBLE_PREF) || selectedModeOnly()) &&
            ["auto", "frame-native", "native"].includes(rendererChoice())
          );
        }
        function visibilityPolicyApplies() {
          const choice = rendererChoice();
          return (
            powerOn(SUSPEND_VISIBLE_PREF) ||
            (liveBridgeEnabled() &&
              Services.prefs.getBoolPref(KEEP_VISIBLE_PREF, true) &&
              (choice === "auto" ||
                ["frame-native", "native"].includes(choice) ||
                ["frame-native", "native"].includes(previewMode)))
          );
        }
        function renderCandidates(choice, active, blocked, source) {
          if (active) return [active];
          if (selectedModeOnly()) return [choice];
          const ordered =
            choice === "auto"
              ? RENDER_MODES
              : RENDER_MODES.slice(Math.max(0, RENDER_MODES.indexOf(choice)));
          return ordered.filter(
            (mode) =>
              (!blocked || !["frame-native", "native"].includes(mode)) &&
              !unavailableReason(mode, source) &&
              !failedRenderers.has(mode),
          );
        }
        // §5: the diagnostics panel is on screen, so its words follow the central language through the runtime's
        // table. The English string stays the key (a missing translation shows it), and `t` is a no-op without a table.
        function methodName(mode) {
          return t(
            {
              auto: "Automatic",
              "frame-native": "Native cloning · frame",
              native: "Native cloning · actor",
              "frame-stream": "Video stream · frame",
              stream: "Video stream · actor",
              "canvas-stream": "Canvas stream",
              canvas: "Video frames",
              snapshot: "Page snapshots",
            }[mode] ||
            mode ||
            "None"
          );
        }
        function methodDescription(mode) {
          return t(
            {
              auto: "Tries native cloning, captured streams, canvas stream, video frames, then page snapshots. This is an engineering order, not a measured CPU ranking; low-FPS still capture can use less power than continuous video.",
              "frame-native":
                "Preferred continuous preview: reuses decoded video frames and keeps audio at the source. Can replace the page image with a PiP placeholder and cannot share a source with another PiP clone. Frame transport is the confirmed first choice.",
              native:
                "Same native image path and PiP tradeoffs, through a Firefox actor. Useful if the frame transport fails; actor registration adds setup work, with no measured steady-state advantage.",
              "frame-stream":
                "Continuous captured video without a native PiP clone. Keeps source audio at the source. Adds a media-stream pipeline; requires capture support and cannot capture encrypted media. Legacy capture stays off unless enabled in Video experiments.",
              stream:
                "Same captured-stream benefits and limits through an actor. Alternate transport for frame-bridge failures; no measured image-quality or steady-state resource advantage.",
              "canvas-stream":
                "Continuous canvas-backed video at your chosen stream FPS and width (up to 30 FPS / 640 px). Adds repeated canvas drawing and readback; cross-origin or encrypted media may block it. Heavier than native or direct stream capture.",
              canvas:
                "Captures video pixels at your chosen FPS and resolution. Predictable low-FPS power saving, but repeated readback and transfer cost more at high FPS; excludes page overlays and may fail on protected or cross-origin media.",
              snapshot:
                "Captures the visible page video region, including page overlays. Broad fallback when pixel capture fails; needs an on-screen source rectangle and may include controls. Repeated page snapshots are generally the last choice. FPS and resolution apply.",
            }[mode] || ""
          );
        }

        function discoveryChoice() {
          try {
            const value = Services.prefs.getStringPref(DISCOVERY_PREF, "auto");
            return ["frame", "actor", "direct"].includes(value)
              ? value
              : "auto";
          } catch (_) {
            return "auto";
          }
        }

        function captureDimension() {
          let width = adaptiveWidth || captureWidth();
          if (
            featureOn(DISPLAY_CAP_PREF) &&
            picture?.isConnected &&
            !picture.hidden
          ) {
            const rect = picture.getBoundingClientRect();
            const scale = Math.max(1, window.devicePixelRatio || 1);
            if (rect.width > 0 && rect.height > 0)
              width = Math.min(
                width,
                Math.max(
                  160,
                  Math.ceil(Math.max(rect.width, rect.height) * scale),
                ),
              );
          }
          return Math.max(160, Math.min(captureWidth(), width));
        }

        function recordCaptureDuration(ms) {
          if (!featureOn(ADAPTIVE_DETAIL_PREF)) return;
          const budget = captureIntervalMs();
          if (ms > budget * 1.5) {
            slowCaptures++;
            fastCaptures = 0;
            if (slowCaptures >= 3) {
              adaptiveWidth = Math.max(
                160,
                Math.min(
                  captureWidth(),
                  Math.round((adaptiveWidth || captureWidth()) * 0.75),
                ),
              );
              slowCaptures = 0;
            }
          } else if (ms < budget * 0.5) {
            fastCaptures++;
            slowCaptures = 0;
            if (fastCaptures >= 30) {
              adaptiveWidth = Math.min(
                captureWidth(),
                Math.round((adaptiveWidth || captureWidth()) / 0.75),
              );
              fastCaptures = 0;
            }
          } else slowCaptures = fastCaptures = 0;
        }

        // SECTION 4: Sidebar UI, source identity, visibility and discovery.

        // SECTION 5: Live receiver lifecycle, presentation and still captures.

        // DISPLAY INVARIANT: the canvas is above the receiver in the CSS stack.
        // User-origin important CSS can override inline display:none. Detach the
        // still surface only after verified live output. Retain the object and
        // anchor so error/stop restores baseline capture and caption ordering.
        // This was the build-15 breakthrough; do not replace it with CSS hiding.

        // SECTION 6: Scheduling, preference transitions and teardown.

        // The queue is window state, not tab state. Game Mode can suspend discovery
        // intervals without destroying the player, its end listener or this snapshot.
        let sleepOffer = null, watchSession = 0, listRevision = 0;
        let queueDurationRun = null;
        let watchItems = [], watchIndex = 0, watchCard = null, watchBrowser = null, watchLease = null, watchOff = null;
        // The queue's one-line notice slot. Declared HERE, with the other watch state, because `moveCardKeepingPlayer`
        // (AUD-01) reports a refused move through it; its old declaration sat ~3 000 lines further down, which is a
        // temporal-dead-zone bug waiting for the first caller that runs early.
        let watchNotice = null;
        // Slot modes. The browser layer is only ever hidden by style (removing the node
        // makes ZentralMediaPlayer drop the lease), so every mode is a class on the card.
        // U02: the embed starts WITH YouTube's own controls (`controls=1`). `controls=0` also removes the player's title link,
        // which is the element SponsorBlock waits for on an /embed/ page before it asks for any segments (measured: no title link
        // in the controls=0 embed, no lookup for it, while a normal tab asks at once). The ⚙ / ▣ button stays as an opt-out to the
        // bare picture for the owner who wants it; that mode cannot run SponsorBlock.
        let watchClean = false, watchAudioOnly = false, watchYouTubeControls = true;
        try {
          watchYouTubeControls = Services.prefs.getBoolPref('zen.workspace.zentral.video_preview.queue_youtube_controls', true) !== false;
          watchClean = !watchYouTubeControls;
        } catch (_) {}
        // The actor transport: the embed's media id and a one-second clock read.
        let watchMedia = null, watchPoll = null, watchPollBusy = false, watchPollCount = 0, watchPosterWarned = false, watchEnded = false;
        // N12: EVERY PLAYER LOAD HAS A NUMBER. The queue's browser is reused, so right after a new load it can still show,
        // and answer for, an older one (skip with delay 0 ran to the last video; autoplay was never attempted; black screen
        // after remove). The number rides on the queries the queue already sends; a document keeps the FIRST one it was told
        // and echoes it, so an older page cannot pass for the new one. A document that was left without ever being asked
        // is remembered here by its id. A reply that is not for the current load is dropped as "no answer".
        /* @pure:queueLoadGuard */
        let queueLoadNumber = 0, queueLoadVideo = '';
        const queueRetiredDocs = new Map();             // document -> the load it was showing when it was left
        const queueDocKey = (global) => global?.innerWindowId || global;
        function queueBeginLoad(lease, videoId) {
          queueLoadNumber = Number(lease?.load) || queueLoadNumber + 1;
          queueLoadVideo = /^(?:videoseries|live_stream)$/.test(videoId) ? '' : videoId || '';
        }
        function queueRetireDoc(global) {
          if (!global) return;
          queueRetiredDocs.set(queueDocKey(global), queueLoadNumber);
          if (queueRetiredDocs.size > 32) queueRetiredDocs.delete(queueRetiredDocs.keys().next().value);
        }
        function queueDocRetired(global) {
          const key = queueDocKey(global);
          return queueRetiredDocs.has(key) && queueRetiredDocs.get(key) !== queueLoadNumber;
        }
        const queueLoadTag = () => ({ generation: queueLoadNumber, videoId: queueLoadVideo });
        // `sent` and `global` are the load number and document at the moment the query went out.
        function queueReplyIsCurrent(reply, sent, global) {
          if (sent !== queueLoadNumber || queueDocRetired(global)) return false;
          const tag = reply?.queueTag;                  // absent from an actor module cached before this build
          if (!tag) return true;
          return tag.generation === sent && (!tag.videoId || !queueLoadVideo || tag.videoId === queueLoadVideo);
        }
        /* @pure:end */
        // Declared before any Big geometry callback can consult chat state.
        let queueChatSurface = null, queueChatFrame = null;
        let watchObservedAudio = null; // Last State reply only; null before any media.
        let watchPlayRejection = null; // Bounded category from this player's queue Play only.
        let watchPlayActivation = null; // Last explicit trusted queue Play only.
        let watchAutoIdentity = null, watchAutoActivation = null, watchAutoPlay = null, watchAutoRejection = null;
        // VQ-3.2: what the embed did in the first reads after it was opened. `null` means no player was opened (a poster
        // queue, or nothing yet), so "no answer" is never confused with "no media". Set once per entry, within 3 reads.
        let watchAutoplay = null, watchAutoplayReads = 0, watchAutoplayWarned = false;
        let watchAutoStartFor = null; // one attempt or retired startup per opened browser
        let watchAutoStartPending = null; // bounded wait for carried settings
        let watchAutoStartFlight = null; // invalidated by user choices, replacement or teardown
        // Private authority: only actual queue-owned UI listeners can grant it.
        // A session is tied to its exact managed browser and lease; merely calling
        // public queue APIs or providing a source label never creates authority.
        let queueGestureSession = null;
        function queueGrantSession(event) {
          if (event?.isTrusted !== true || !watchBrowser || !watchLease ||
              window.ZentralMediaPlayer?.current !== watchLease || watchLease.browser !== watchBrowser) return false;
          queueGestureSession = {session:watchSession, browser:watchBrowser, lease:watchLease};
          return true;
        }
        // Only queue-owned UI listeners pass their actual event here. A new
        // lease opened by trusted navigation gets fresh authority; public API
        // calls, edit-only selections, failures and synthetic events do not.
        function queueNavigateFromGesture(event, action) {
          const previous = watchLease;
          const ok = action();
          if (ok && event?.isTrusted === true && watchLease && watchLease !== previous)
            queueGrantSession(event);
          return ok;
        }
        function queueSessionOwns(browser, lease) {
          return !!queueGestureSession && queueGestureSession.session === watchSession &&
            queueGestureSession.browser === browser && queueGestureSession.lease === lease &&
            watchBrowser === browser && watchLease === lease &&
            window.ZentralMediaPlayer?.current === lease && lease?.browser === browser;
        }
        function queueRevokeSession() { queueGestureSession = null; }
        // Bind only to the actor's current document and selected media. A changed
        // document or source invalidates the authority instead of transferring it.
        function queueBindSessionDocument(browser, lease, global, media) {
          if (!queueSessionOwns(browser, lease)) return false;
          if (!global || queueGlobal() !== global) { queueRevokeSession(); return false; }
          const token = queueGestureSession;
          if (token.global && (token.global !== global || token.id !== media?.id ||
              token.pageMediaKey !== media?.pageMediaKey || token.currentSrc !== media?.currentSrc)) {
            queueRevokeSession(); return false;
          }
          if (!token.global) {
            if (media?.adShowing !== false || !Number.isInteger(media.id) ||
                typeof media.pageMediaKey !== 'string' || typeof media.currentSrc !== 'string' || !media.currentSrc) return false;
            token.global = global; token.id = media.id;
            token.pageMediaKey = media.pageMediaKey; token.currentSrc = media.currentSrc;
          }
          return true;
        }
        function queueSessionMatchesDocument() {
          const token = queueGestureSession, media = watchMedia;
          return !!token?.global && queueSessionOwns(watchBrowser, watchLease) && queueGlobal() === token.global &&
            media?.id === token.id && media?.pageMediaKey === token.pageMediaKey && media?.currentSrc === token.currentSrc;
        }

        // VQ-5.1/VQ-5.3: when this entry's player opened, for the live limit (a stream has no clock to be late against).
        let watchOpenedAt = 0;
        // VQ-5.2: the first read that saw THIS entry fail, and when. Reset by playWatch (a new entry is a new decision).
        let watchFailedSkipFor = null, watchFailedSkipAt = 0;
        const QUEUE_COMMAND = 'Zentral:QueueCommand';
        // Every queue/playlist failure is reported once, under the same [Zentral video] label
        // the enlarged preview uses, so the `zent` console filter shows both surfaces.
        function watchFailed(where, error) {
          console.warn('[Zentral video] watch queue · ' + where, error);
        }
        // VQ-1.29: THE QUEUE IS ONE LISTENING SESSION.
        //
        // Every entry is a fresh <browser>, so the embed that plays item 2 starts at the provider's default volume and
        // rate no matter what the owner did on item 1 -- `watchState` is rebuilt by `playWatch` and `detachTransport`
        // runs on every release, so nothing the card kept per-entry could survive the boundary. This object is
        // queue-level on purpose: `start()` is a new session and `closeWatch()` ends one, and nothing else clears it.
        //
        //   learned     whether the session has been seeded. A queue that opens onto a picture already at 40 % must carry
        //               40 % forward, not 100 % -- but a FRESH player always reports the provider default, so the seed is
        //               taken once and never overwritten by a later entry's opening default.
        //   seededFrom  the player that taught it. That player already holds these numbers, so they are never written
        //               back to it.
        //   volume/muted/rate  the level to carry. `null` means "no opinion": never write one.
        let queueSettings = { learned: false, volume: null, muted: null, rate: null, seededFrom: null };
        // Two different questions, two sets -- they were one set at first, and it made the applier refuse item 2 because
        // the LEARNER had already marked it as answered.
        //   settingsAnswered  entries whose opening answer has been seen, so that answer is not mistaken for a choice.
        //   settingsApplied   entries the session has been written into. A poll runs every second, so without this the
        //                     same two writes would be re-sent until the entry changed, and on the rate a re-send
        //                     restarts the picture's smooth path.
        let settingsAnswered = new Set();
        let settingsApplied = new Set();
        // Actor media IDs are document-local; the queue session itself survives documents.
        let settingsGlobal = null, settingsDocuments = new WeakMap();
        // VQ-4.4: the entries whose source was muted and whose mute has already been written to the embed. Per ENTRY,
        // because an entry can be played twice and must not be re-muted after the owner unmutes it.
        const queueMuteApplied = new WeakSet();
        // The player whose answer is the one to DISCARD. After a write, a read that was already in flight still describes
        // the element as it was before the write; learning it puts the provider default straight back over the level this
        // entry was just given. `notBefore` is the moment to believe again: the actor stamps its own last control, so an
        // answer that arrives after it already reflects the write.
        let settingsSettle = null;
        let queueRatePending = null, queueVolumePending = null, queueVolumeUntil = 0;
        let queueLoopState = null;
        function queueSettingsReset() {
          queueSettings = { learned: false, volume: null, muted: null, rate: null, seededFrom: null };
          settingsAnswered = new Set();
          settingsApplied = new Set();
          settingsSettle = null;
          settingsGlobal = null;
          settingsDocuments = new WeakMap();
        }
        // A WindowGlobal owns an actor whose numeric IDs can collide with other documents.
        // Keep its marks weakly keyed so a reattached or restored document is not rewritten.
        function queueSettingsDocument(global) {
          if (!global || global === settingsGlobal) return;
          if (settingsGlobal) {
            const previous = settingsDocuments.get(settingsGlobal);
            if (previous) previous.seededFrom = queueSettings.seededFrom;
          }
          let local = settingsDocuments.get(global);
          if (!local) {
            local = { answered: new Set(), applied: new Set(), seededFrom: null };
            settingsDocuments.set(global, local);
          }
          settingsGlobal = global;
          settingsAnswered = local.answered;
          settingsApplied = local.applied;
          settingsSettle = null;
          queueSettings.seededFrom = local.seededFrom;
        }
        // Is there a player talking to this card right now? An answer read during a hand-off, or for a player whose lease
        // has already gone, describes something that is not this queue and must never seed or overwrite the session.
        function queuePlayerLive() {
          return !!(watchBrowser && watchLease && watchMedia);
        }
        // `State` answers (a clock read). The FIRST live answer of a queue seeds the session; every entry after that was
        // opened by US, so its first answer is the provider default and only the answers after that -- the owner turning
        // the volume up, the applier's write landing -- are evidence.
        function queueSettingsLearn(media) {
          if (!media || !queuePlayerLive()) return false;
          if (settingsSettle && media.id === settingsSettle.id) {
            // A read before all write acknowledgements cannot settle them. Only a
            // subsequent actor-stamped read may confirm the applied settings.
            if (settingsSettle.pending > 0) return false;
            if (settingsSettle.failed) {
              // Do not play after an unconfirmed settings write, but allow
              // later ordinary reads to learn deliberate user adjustments.
              if (typeof watchAutoStartFor !== 'undefined') watchAutoStartFor = watchBrowser;
              if (typeof watchAutoStartFlight !== 'undefined') watchAutoStartFlight = null;
              settingsSettle = null;
              return false;
            }
            if (!settingsSettle.notBefore) return false;
            if (Number(media.selfActionAt) >= settingsSettle.notBefore) settingsSettle = null;
            else return false;
          }
          const volume = Number.isFinite(media.volume) ? Math.max(0, Math.min(1, media.volume)) : null;
          const rate = Number.isFinite(media.playbackRate) ? media.playbackRate : null;
          const muted = typeof media.muted === 'boolean' ? media.muted : null;
          if (!queueSettings.learned) {
            if (volume === null && rate === null) return false;
            queueSettings = { learned: true, volume, muted, rate, seededFrom: media.id ?? null };
            settingsAnswered.add(media.id);
            return true;
          }
          const firstOfThisEntry = !settingsAnswered.has(media.id);
          if (firstOfThisEntry) {
            // The entry's opening default. It is not the owner's choice, so it is not learned -- but it IS the entry's
            // first answer, and the applier runs right after this, in the same read.
            settingsAnswered.add(media.id);
            return false;
          }
          // A muted element still has a volume, and a provider writes 0 into it when its own mute button is used. The
          // level the owner chose is the level to carry, so a mute updates `muted` and never overwrites `volume` with the
          // zero the element is holding -- otherwise one muted item would open every later item silent.
          if (volume !== null && !muted) queueSettings.volume = volume;
          if (muted !== null) queueSettings.muted = muted;
          if (rate !== null) queueSettings.rate = rate;
          // `true` means "this answer was learned": the seed, or an ordinary answer after the entry's opening default.
          return true;
        }
        // A `Control` reply (the owner pressed something). It is a post-action answer by definition, so it is learned
        // immediately -- that is how a volume change on item 2 becomes item 3's opening level.
        function queueSettingsLearnReply(reply) {
          if (!reply) return false;
          const volume = Number.isFinite(reply.volume) ? Math.max(0, Math.min(1, reply.volume)) : null;
          const rate = Number.isFinite(reply.playbackRate) ? reply.playbackRate : null;
          if (volume === null && rate === null) return false;
          if (volume !== null && reply.muted !== true) queueSettings.volume = volume;
          if (typeof reply.muted === 'boolean') queueSettings.muted = reply.muted;
          if (rate !== null) queueSettings.rate = rate;
          return true;
        }
        function queueSettingsWanted() {
          return queueSettings.learned && (Number.isFinite(queueSettings.volume) || Number.isFinite(queueSettings.rate));
        }
        // Best effort, and deliberately silent: an embed that is not ready, or a provider that refuses, must not make the
        // clock poll throw. `muted` is NOT written here -- the card owns a muted start (16.10), and `setVolume` above 0
        // clears a mute on its own only when the owner asked for an audible level.
        function queueSettingsApply(media) {
          if (!queueSettingsWanted() || !media?.id || !queuePlayerLive()) return false;
          // One apply per player, and never to the player the numbers came from.
          if (settingsApplied.has(media.id) || queueSettings.seededFrom === media.id) return false;
          const hit = queueMedia();
          if (!hit) return false;
          settingsApplied.add(media.id);
          const settling = { id: media.id, notBefore: 0, pending: 0, failed: false };
          let wrote = false;
          const send = (action, value) => {
            try {
              settling.pending++;
              actorQuery('Control', {
                id: hit.id, action, value,
                pageMediaKey: hit.pageMediaKey, currentSrc: hit.currentSrc,
              }).then(reply => {
                if (reply && Number.isFinite(reply.selfActionAt) && reply.selfActionAt > 0)
                  settling.notBefore = Math.max(settling.notBefore, reply.selfActionAt);
                else settling.failed = true;
                settling.pending--;
              }).catch(() => { settling.failed = true; settling.pending--; });
              wrote = true;
            } catch (_) { settling.failed = true; settling.pending--; }
          };
          if (Number.isFinite(queueSettings.volume)) send('setVolume', queueSettings.volume);
          if (Number.isFinite(queueSettings.rate)) send('setRate', queueSettings.rate);
          if (!wrote) { settingsApplied.delete(media.id); return false; }
          // Armed HERE, synchronously, and not in the reply's `.then`: the read this guards may be the very next poll, and
          // a guard that waits for a promise is a guard that can arrive too late.
          settingsSettle = settling;
          return true;
        }
        // VQ-4.4: THE EMBED OPENS MUTED WHEN THE ORIGINAL WAS.
        //
        // The owner's report behind the row: a muted tab was refused by ↪, so "watch this here, silently, the way I had
        // it" was impossible. The entry now carries `muted` (`handoffEntry`), and this writes it once per entry, on the
        // entry's first answer, exactly like `queueSettingsApply` writes the session level -- one apply per media id, and
        // never over a mute the owner sets afterwards (the set is cleared with the entry, not re-applied).
        //
        // It is a SEPARATE write from `queueSettingsApply` on purpose: that one carries the listening session's level and
        // deliberately does not touch `muted` (16.10 owns the muted-start policy). This one carries the SOURCE's state,
        // which is a different fact with a different owner.
        function queueStartMuteApply(media) {
          const entry = watchItems[watchIndex];
          if (!entry?.muted || !media?.id || !queuePlayerLive()) return false;
          if (queueMuteApplied.has(entry)) return false;
          queueMuteApplied.add(entry);
          try {
            const hit = queueMedia();
            if (!hit) { queueMuteApplied.delete(entry); return false; }
            actorQuery('Control', {
              id: hit.id, action: 'mute', value: true,
              pageMediaKey: hit.pageMediaKey, currentSrc: hit.currentSrc,
            }).catch(() => {}); // Refusal is best-effort, including asynchronous actor rejection.
            // The card shows the state it just asked for, so the mute button does not read "unmuted" over a silent embed.
            watchState.muted = true;
            return true;
          } catch (_) { queueMuteApplied.delete(entry); return false; }
        }
        // VQ-1.1: YouTube's own player *modes* are 11 characters long, so every `[\w-]{11}` id check
        // in this file passes them and builds a player that loads an error page. They are paths in
        // YouTube's player, not videos. The second gate is `playerURLAllowed` in the loader.
        /* @pure:youtubePlayerModes */
        const YOUTUBE_PLAYER_MODES = new Set(['videoseries', 'live_stream']);
        // VQ-1.31: whether a site group's pinned/essential members may join the queue it opens. Off by default: pinning is
        // a deliberate act, and a group press is not an instruction to unpin it.
        const PREF_QUEUE_INCLUDE_PINNED = 'zen.workspace.zentral.video_preview.queue_include_pinned';
        // VQ-4.5: an optional keyboard shortcut for "send the active tab to the queue". Empty means no shortcut, which is
        // the default: a global key nobody asked for is a key that steals a press from a page.
        const PREF_QUEUE_SEND_SHORTCUT = 'zen.workspace.zentral.video_preview.queue_send_shortcut';
        const isYouTubePlayerMode = id => YOUTUBE_PLAYER_MODES.has(String(id || '').toLowerCase());
        /* @pure:end */
        // VQ-1.6: a queue has a ceiling. "Queue unread videos" on a long feed, or a stored note with a thousand lines,
        // would otherwise build a thousand rows and a thousand ticks. Pure, so the number and the notice are testable
        // without a window; VQ-2.9's `queueAdd` uses the same constant and the same function.
        const MAX_QUEUE_ENTRIES = 200;
        function capQueueEntries(entries) {
          const list = Array.isArray(entries) ? entries : [];
          if (list.length <= MAX_QUEUE_ENTRIES) return { entries: list, dropped: 0 };
          return { entries: list.slice(0, MAX_QUEUE_ENTRIES), dropped: list.length - MAX_QUEUE_ENTRIES };
        }
        // VQ-2.9 (and VQ-2.2): what an add actually keeps. Pure, so the notice, the deduplication and the cap are
        // testable without a window; `queueAdd` below is the part that touches the card.
        // De-duplication is by canonical key (VQ-2.1), so `youtu.be/X` and `watch?v=X` are ONE video — the raw-URL
        // check this replaces treated them as two and queued the same video twice.
        function planQueueAdd(current, incoming, opts = {}) {
          const base = Array.isArray(current) ? current : [];
          const list = Array.isArray(incoming) ? incoming.filter(Boolean) : [];
          const allowDuplicates = opts.allowDuplicates === true;
          const seen = new Set(base.map(entry => canonicalMediaKey(entry.url) || entry.src));
          const kept = [];
          let duplicates = 0;
          for (const entry of list) {
            const key = canonicalMediaKey(entry.url) || entry.src;
            if (!allowDuplicates && seen.has(key)) { duplicates++; continue; }
            seen.add(key);
            kept.push(entry);
          }
          // The ceiling is `capQueueEntries`' decision, not a second copy of the number: the plan asks it what a queue
          // of `base + kept` would become, and takes the difference.
          const { entries: whole } = capQueueEntries(base.concat(kept));
          const take = whole.slice(base.length);
          const capped = kept.length - take.length;
          return { kept: take, duplicates, capped, skipped: duplicates + capped };
        }
        // VQ-1.7: the one sentence for a batch with refusals in it. `skips` are reason codes from `explainEntry`
        // (VQ-2.7), most common first, and an unknown code is shown as itself rather than hidden — a vocabulary that
        // silently swallows what it does not know is how "the queue is shorter and nobody said why" happened.
        const SKIP_WORDS = {
          'unreadable': 'unreadable link',
          'not-https': 'not an https link',
          'playlist-url': 'playlist page',
          'channel-page': 'channel page',
          'reserved-path': 'Twitch page',
          'unsupported-host': 'unsupported site',
          'clip': 'clip',
          'bad-id': 'no video id',
          // VQ-1.24: the note reader refuses the same address twice; the card's own word for that is "already queued",
          // and one vocabulary is the point -- a line refused in a note and a line refused in a paste read alike.
          'duplicate': 'already queued',
        };
        function summariseSkips(skips, offered) {
          const codes = Array.isArray(skips) ? skips.filter(code => typeof code === 'string' && code) : [];
          if (!codes.length) return '';
          const counts = new Map();
          for (const code of codes) counts.set(code, (counts.get(code) || 0) + 1);
          const words = [...counts.entries()].sort((a, b) => b[1] - a[1])
            .map(([code, n]) => SKIP_WORDS[code] || code).filter((word, i, all) => all.indexOf(word) === i);
          return codes.length + ' of ' + offered + ' cannot be played: ' + words.join(', ');
        }
        // VQ-1.7 / VQ-2.2 / VQ-2.9: one notice for a batch, and it says WHICH reason. "A duplicate", "not playable"
        // and "the queue is full" are three different problems with three different fixes, so they are never counted
        // into one sentence. `reasons` are the codes `explainEntry` refused (VQ-2.7).
        function queueAddNotice(plan, offered, reasons = []) {
          const parts = [];
          if (Array.isArray(reasons) && reasons.length) parts.push(summariseSkips(reasons, offered));
          if (plan.capped > 0) parts.push('Only the first ' + MAX_QUEUE_ENTRIES + ' were queued');
          const duplicate = plan.duplicates || 0;
          if (!parts.length && duplicate) {
            parts.push(duplicate === 1 ? 'Already queued' : duplicate + ' are already queued');
          }
          return parts.join(' · ');
        }
        // VQ-1.24: A NOTE'S QUEUE IS THE ONE PLACE THE OWNER CANNOT SEE THE FILTER WORK.
        //
        // `playlistNoteEntries` drops what the note's allow-list refuses, then `start()` runs what is left through the
        // card's allow-list and its ceiling. Either step can shorten the list, and until now both were silent: the note
        // menu said "Play this playlist in Video" and a 3-line note played 1 video with nothing said. The note now
        // reports what IT refused (`skippedLines`) and which addresses it DID offer (`offeredKeys`), so the sentence can
        // tell the two losses apart:
        //
        //   the note refused 2 lines        -> those are the 2, and their reasons are the note's, not ours
        //   the note offered 3, we kept 1   -> the 2 loss is ours: the card then says so with its own words below
        //
        // Counted by address, never by length: the card's accepted keys are the note's own keys (`canonicalMediaKey`),
        // because VQ-2.2 made one video one row in both readers.
        function noteQueueNotice(plan, items) {
          const offered = Array.isArray(items?.offeredKeys) ? items.offeredKeys.filter(Boolean) : null;
          if (!offered) return '';
          const refused = Array.isArray(items?.skippedLines) ? items.skippedLines : [];
          // BOTH sides go through the one key function. The note hands over keys and the card holds entries, and the two
          // forms are not interchangeable: comparing a full address with a `host+path` key made every entry look lost, and
          // the first version of this helper said "3 of 5 cannot be played" about a queue that lost nothing. Normalised on
          // both sides, it does not matter which form either caller passes.
          const keyOf = (value) => canonicalMediaKey(value) || '';
          const keptKeys = new Set((plan?.kept || []).map(entry => keyOf(entry.url)).filter(Boolean));
          // Lines the note itself refused, plus lines it offered that this card would not take (the allow-list it shares
          // with a paste, or the ceiling). One number, one sentence, and the reasons for the note's half.
          const ours = offered.filter(value => !keptKeys.has(keyOf(value))).length;
          const lost = refused.length + ours;
          if (!lost) return '';
          const total = lost + keptKeys.size;
          if (!refused.length) return lost + ' of ' + total + ' cannot be played';
          const counts = new Map();
          for (const row of refused) {
            const code = String(row?.reason || 'unreadable');
            counts.set(code, (counts.get(code) || 0) + 1);
          }
          const words = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([code]) => SKIP_WORDS[code] || code);
          return lost + ' of ' + total + ' cannot be played: ' + words.join(', ');
        }
        // The allow-list and the reasons in one pass: `watchEntry` is what builds a player URL, and asking it twice
        // (once for the entry, once for the reason) would run the same checks twice and could disagree.
        function acceptQueueItems(items) {
          const entries = [], reasons = [];
          for (const item of Array.isArray(items) ? items : []) {
            const why = explainEntry(item);
            // The console keeps one line per refusal (VQ-1.7): the notice is a summary of these lines, never their
            // replacement, so a developer reading the console sees every item.
            if (!why.ok) { watchFailed(why.reason, why.detail); reasons.push(why.reason); continue; }
            const entry = watchEntry(item);
            if (entry) entries.push(entry);
            else { reasons.push(why.reason || 'unsupported-host'); }
          }
          return { entries, reasons, offered: Array.isArray(items) ? items.length : 0 };
        }
        // A remembered queue alone carries saved marks; the planner keeps the first entry of each canonical key.
        function queueRestoreMarks(items, kept) {
          const marks = new Map();
          for (const item of items) {
            const key = canonicalMediaKey(item?.url);
            if (key && !marks.has(key)) marks.set(key, item);
          }
          for (const entry of kept) {
            const item = marks.get(canonicalMediaKey(entry?.url));
            if (item?.watched === true) entry.watched = true;
            if (item?.skipped === true) entry.skipped = true;
            const length = item?.queueDuration ?? item?.duration;
            if (length > 0) entry.queueDuration = length;
          }
        }
        // VQ-2.9: where an insert goes, and what it does to the queue's own index.
        //
        // Insertion never restarts the player. `'end'` appends; `'next'` puts the entries after the playing one. When
        // the insert lands at or before the playing index, the queue's index moves by the number inserted — the lease,
        // the browser and the video are untouched, because the entry under the cursor is the same entry.
        function insertQueueEntries(items, entries, where, index) {
          const list = Array.isArray(items) ? items.slice() : [];
          const incoming = Array.isArray(entries) ? entries.slice() : [];
          if (!incoming.length) return { items: list, added: 0, moved: 0 };
          // Clamped on both sides: `splice(-4, 0)` counts from the end, which would silently insert in the wrong place.
          const before = where === 'next' ? Math.max(0, Math.min(Number(index) + 1 || 0, list.length)) : list.length;
          list.splice(before, 0, ...incoming);
          const moved = before <= index ? incoming.length : 0;
          return { items: list, added: incoming.length, moved };
        }

        // VQ-2.1: the identity of a playable thing, independent of the address shape that named it, so
        // `youtu.be/X` and `youtube.com/watch?v=X` are ONE entry in a queue and one resume point.
        // Standalone Notes and Video cannot import each other, so this function exists twice, verbatim, and
        // `tests/media-canonical-key-contract.test.cjs` runs one URL table through both copies.
        // It answers a key or null; saying WHY something is not playable is VQ-2.7's job.
        const MEDIA_KEY_YOUTUBE_MODES = new Set(['videoseries', 'live_stream']);
        // A one-word Twitch path is a channel unless it is one of Twitch's own pages; `/directory` is not a streamer.
        const MEDIA_KEY_TWITCH_RESERVED = new Set(['about','bits','broadcast','clips','collections','creatorcamp',
          'dashboard','directory','downloads','drops','embed','following','friends','gift','inventory','jobs','legal',
          'login','messages','moderator','p','popout','prime','privacy','product','purchases','redeem','search',
          'security','settings','signup','store','subscriptions','team','turbo','u','videos','wallet']);
        function canonicalMediaKey(raw) {
          let url;
          try { url = new URL(String(raw ?? "").trim()); } catch (_) { return null; }
          if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
          const host = url.hostname.toLowerCase();
          const ID = /^[A-Za-z0-9_-]{11}$/;
          // `videoseries` and `live_stream` are each 11 characters, so they pass every id test (VQ-1.1): they name a
          // list player, not a video, and must not become a key either.
          const mode = (id) => MEDIA_KEY_YOUTUBE_MODES.has(String(id || "").toLowerCase());
          if (host === "youtu.be" || host === "www.youtu.be") {
            const parts = url.pathname.split("/").filter(Boolean);
            return parts.length === 1 && ID.test(parts[0]) && !mode(parts[0]) ? "yt:" + parts[0] : null;
          }
          if (["youtube.com","www.youtube.com","m.youtube.com","music.youtube.com","youtube-nocookie.com","www.youtube-nocookie.com"].includes(host)) {
            // VQ-1.12: `/watch/` is the same page as `/watch`, so the path is compared without its trailing slash.
            // Query parameters (`si`, `feature`, `pp`, `t`, `list`) are not identity and are not read here except `v`.
            const path = url.pathname.replace(/\/$/, "") || "/";
            const id = path === "/watch"
              ? (url.searchParams.get("v") || "")
              : (/^\/(?:embed|shorts|live|v)\/([A-Za-z0-9_-]{11})\/?$/.exec(url.pathname)?.[1] || "");
            return ID.test(id) && !mode(id) ? "yt:" + id : null;
          }
          // VQ-2.6: a clip has one identity whichever of Twitch's two address shapes named it, so `clips.twitch.tv/<slug>`
          // and `twitch.tv/<channel>/clip/<slug>` must never queue the same clip twice.
          if (host === "clips.twitch.tv" || host === "www.clips.twitch.tv") {
            const slug = url.pathname.split("/").filter(Boolean);
            return slug.length === 1 && /^[A-Za-z0-9_-]{1,100}$/.test(slug[0]) ? "tw:clip:" + slug[0] : null;
          }
          if (["twitch.tv","www.twitch.tv","m.twitch.tv"].includes(host)) {
            const segs = url.pathname.split("/").filter(Boolean);
            if (segs.length === 3 && segs[1] === "clip" && /^[A-Za-z0-9_-]{1,100}$/.test(segs[2])) return "tw:clip:" + segs[2];
            if (segs.length === 2 && /^videos?$/.test(segs[0]) && /^\d{1,20}$/.test(segs[1])) return "tw:v:" + segs[1];
            if (segs.length === 1 && /^[A-Za-z0-9_]{1,25}$/.test(segs[0]) && !MEDIA_KEY_TWITCH_RESERVED.has(segs[0].toLowerCase()))
              return "tw:c:" + segs[0].toLowerCase();
          }
          return null;
        }
        // VQ-2.7: one vocabulary for "why not", so a notice can count reasons instead of saying nothing. `watchEntry`
        // below is built on this function, which is what keeps the refusal and the reason from drifting apart.
        const ENTRY_REASONS = ['unreadable','not-https','playlist-url','channel-page','reserved-path',
          'unsupported-host','clip','bad-id'];
        // A short, safe detail for the console: a host and the first path segment, never a full URL with a query.
        function entryDetail(u) {
          if (!u) return '';
          return (u.hostname + u.pathname).slice(0, 80);
        }
        function explainEntry(item) {
          const raw = typeof item === 'string' ? item : item?.url;
          let u; try { u = new URL(String(raw ?? '').trim()); } catch (_) {
            return { ok: false, reason: 'unreadable', detail: '' };
          }
          if (u.protocol !== 'https:' || u.port || u.username || u.password)
            return { ok: false, reason: 'not-https', detail: entryDetail(u) };
          const host = u.hostname.toLowerCase();
          const youtube = ['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com','www.youtube-nocookie.com','youtube-nocookie.com'];
          if (host === 'youtu.be' || host === 'www.youtu.be' || youtube.includes(host)) {
            if (youtube.includes(host) && u.pathname === '/playlist')
              return { ok: false, reason: 'playlist-url', detail: entryDetail(u) };
            if (youtube.includes(host) && /^\/(?:@|c\/|user\/|channel\/)/.test(u.pathname))
              return { ok: false, reason: 'channel-page', detail: entryDetail(u) };
          }
          // VQ-2.3: a YouTube clip (`youtube.com/clip/Ug…`) is a different kind of thing from a video, and the reason
          // says so rather than "no video id". YouTube clips have no embed the queue is allowed to build, so they stay
          // refused; VQ-2.6's Twitch clips are playable (below) and are a different case entirely.
          if (youtube.includes(host) && /^\/clip\//.test(u.pathname))
            return { ok: false, reason: 'clip', detail: entryDetail(u) };
          const twitch = ['www.twitch.tv','twitch.tv','m.twitch.tv'];
          // The key is the verdict on "is this a playable video". Everything left is a host or a path that cannot be
          // played, and the only question is which sentence to show.
          const key = canonicalMediaKey(u.href);
          if (key) return { ok: true, reason: null, detail: '', key };
          if (!youtube.includes(host) && !twitch.includes(host) && host !== 'youtu.be' && host !== 'www.youtu.be')
            return { ok: false, reason: 'unsupported-host', detail: entryDetail(u) };
          const oneWord = /^\/([A-Za-z0-9_]{1,25})\/?$/.exec(u.pathname);
          if (twitch.includes(host) && oneWord && MEDIA_KEY_TWITCH_RESERVED.has(oneWord[1].toLowerCase()))
            return { ok: false, reason: 'reserved-path', detail: entryDetail(u) };
          return { ok: false, reason: 'bad-id', detail: entryDetail(u) };
        }
        // VQ-2.8: an unlabelled entry gets a NAME, numbered by position: "YouTube video 3" tells the owner which row
        // he is looking at, and two rows are never identical. It is never the URL path.
        function placeholderTitle(provider, position) {
          const name = String(provider || '').startsWith('tw:c') ? 'Twitch channel'
            : String(provider || '').startsWith('tw') ? 'Twitch video' : 'YouTube video';
          const n = Number(position);
          return Number.isInteger(n) && n > 0 ? name + ' ' + n : name;
        }
        function entryTitle(item, provider, position) {
          const given = String(item?.title ?? '').replace(/\s+/g, ' ').trim();
          return given ? given.slice(0, 160) : placeholderTitle(provider, position);
        }
        // VQ-2.3: "start here" links. `t=` / `start=` take seconds or the 1h2m3s form; anything else is 0, and a time
        // is never part of a video's identity (the key ignores it).
        function startSecondsFrom(raw) {
          let url; try { url = new URL(String(raw ?? '').trim()); } catch (_) { return 0; }
          const text = (url.searchParams.get('t') || url.searchParams.get('start') || '').trim().toLowerCase();
          if (!text) return 0;
          let seconds = 0;
          if (/^\d{1,6}$/.test(text)) seconds = Number(text);
          else {
            const m = /^(?:(\d{1,3})h)?(?:(\d{1,3})m)?(?:(\d{1,3})s)?$/.exec(text);
            if (!m || !(m[1] || m[2] || m[3])) return 0;
            seconds = Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
          }
          // A day of video is not a timestamp; treat it as noise rather than seeking past the end.
          return seconds > 86400 ? 0 : seconds;
        }
        // VQ-2.4: a `watch?v=X&list=PL…` link names one video AND a playlist; the queue plays the video (a playlist
        // player is VQ-9). Saying so once is the difference between "it obeyed" and "it lost 49 videos".
        function playlistLinkNote(raw) {
          let url; try { url = new URL(String(raw ?? '').trim()); } catch (_) { return false; }
          const host = url.hostname.toLowerCase();
          if (host !== 'youtube.com' && host !== 'www.youtube.com' && host !== 'm.youtube.com' && host !== 'music.youtube.com') return false;
          return url.pathname === '/playlist' || !!url.searchParams.get('list');
        }
        // A video+playlist link still plays only that video. This extracts only
        // ordinary playlist IDs for a later explicit import, never YouTube mixes.
        function queuePlaylistId(raw) {
          try {
            const u = new URL(String(raw || ''));
            const host = u.hostname.toLowerCase();
            if (u.protocol !== 'https:' || u.username || u.password || u.port ||
                !['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com','youtu.be','www.youtu.be'].includes(host) ||
                u.searchParams.getAll('list').length !== 1) return null;
            if ((host === 'youtu.be' || host === 'www.youtu.be') ? !/^\/[A-Za-z0-9_-]{11}\/?$/.test(u.pathname)
                : !['/watch','/watch/','/playlist','/playlist/'].includes(u.pathname)) return null;
            const id = u.searchParams.get('list');
            return /^(?:PL|UU|OL|FL)[A-Za-z0-9_-]{10,120}$/.test(id || '') ? id : null;
          } catch (_) { return null; }
        }
        // A playlist page's JSON is parsed as data; its script is never run.
        function queueReadPlaylistPage(html) {
          if (typeof html !== 'string' || html.length > 3000000) return null;
          const anchor = /(?:var\s+)?ytInitialData\s*=\s*/g;
          const hit = anchor.exec(html);
          if (!hit || anchor.exec(html)) return null;
          const start = hit.index + hit[0].length;
          if (html[start] !== '{') return null;
          let depth = 0, quoted = false, escaped = false;
          for (let i = start; i < html.length; i++) {
            const c = html[i];
            if (quoted) {
              if (escaped) escaped = false;
              else if (c === '\\') escaped = true;
              else if (c === '"') quoted = false;
              continue;
            }
            if (c === '"') { quoted = true; continue; }
            if (c === '{') depth++;
            else if (c === '}' && --depth === 0) {
              try { return JSON.parse(html.slice(start, i + 1)); } catch (_) { return null; }
            }
          }
          return null;
        }
        function queuePlaylistItems(html, expectedId) {
          const fail = reason => ({reason, items:[], skipped:0});
          if (typeof expectedId !== 'string' || !/^(?:PL|UU|OL|FL)[A-Za-z0-9_-]{10,120}$/.test(expectedId)) return fail('unavailable');
          const data = queueReadPlaylistPage(html);
          const tabs = data?.contents?.twoColumnBrowseResultsRenderer?.tabs;
          if (!Array.isArray(tabs) || tabs.length > 20) return fail('unavailable');
          const found = [];
          for (const tab of tabs) {
            const sections = tab?.tabRenderer?.content?.sectionListRenderer?.contents;
            if (!Array.isArray(sections) || sections.length > 50) continue;
            for (const section of sections) {
              if (section?.continuationItemRenderer || section?.continuationItemViewModel) return fail('incomplete');
              const items = section?.itemSectionRenderer?.contents;
              if (!Array.isArray(items) || items.length > 50) continue;
              for (const item of items) {
                if (item?.continuationItemRenderer || item?.continuationItemViewModel) return fail('incomplete');
                if (item?.playlistVideoListRenderer) found.push(item.playlistVideoListRenderer);
              }
            }
          }
          if (found.length !== 1 || found[0]?.playlistId !== expectedId || !Array.isArray(found[0]?.contents)) return fail('unavailable');
          const rows = found[0].contents;
          if (rows.length > 200 || found[0].continuations?.length) return fail('incomplete');
          const output = [], seen = new Set();
          let skipped = 0;
          for (const row of rows) {
            if (row?.continuationItemRenderer || row?.continuationItemViewModel) return fail('incomplete');
            const video = row?.playlistVideoRenderer;
            if (!video) return fail('unavailable');
            if (video.isPlayable === false) { skipped++; continue; }
            const id = video.videoId;
            if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{11}$/.test(id) || /^(?:videoseries|live_stream)$/i.test(id)) return fail('unavailable');
            if (seen.has(id)) { skipped++; continue; }
            seen.add(id);
            const title = typeof video.title?.simpleText === 'string' ? video.title.simpleText :
              Array.isArray(video.title?.runs) ? video.title.runs.map(run => typeof run?.text === 'string' ? run.text : '').join('') : '';
            output.push({url:'https://www.youtube.com/watch?v=' + id, title:title.replace(/\s+/g,' ').trim().slice(0,160)});
          }
          return output.length ? {reason:'ok',items:output,skipped} : fail('unavailable');
        }
        function watchEntry(item) {
          // VQ-2.7: the decision is `explainEntry`'s, and this function only builds the player URL for a verdict that
          // says yes. One list of hosts, one list of reserved paths, one reason vocabulary.
          const why = explainEntry(item);
          if (!why.ok) {
            watchFailed(why.reason, why.detail);
            return null;
          }
          const u = new URL(String(item.url).trim());
          let src;
          if (why.key.startsWith('yt:'))
            src = 'https://www.youtube-nocookie.com/embed/' + why.key.slice(3) + '?autoplay=1';
          else if (why.key.startsWith('tw:clip:'))
            src = 'https://clips.twitch.tv/?clip=' + why.key.slice(8) + '&parent=player.twitch.tv&autoplay=true';
          else
            src = 'https://player.twitch.tv/?' + (why.key.startsWith('tw:v:') ? 'video=v' + why.key.slice(5) : 'channel=' + why.key.slice(5))
              + '&parent=player.twitch.tv&autoplay=true';
          if (!src) { watchFailed('bad-id', entryDetail(u)); return null; }
          // The original page, kept for "open the full site" when an embed refuses to play.
          return { src, url: u.href, title: entryTitle(item, why.key, item?.position),
            // VQ-2.3: a link that says where to start keeps saying it.
            startSeconds: Number(item?.startSeconds) || startSecondsFrom(u.href) };
        }
        function unloadWatch() {
          if (typeof watchInPlace !== 'undefined') watchInPlace = null;
          queueAdvanceCancel();
          // N12: the document this lease leaves behind must not answer for the next load.
          try { if (watchBrowser && typeof queueRetireDoc === 'function') queueRetireDoc(queueGlobal()); } catch (error) { watchFailed('unloadWatch: retire document', error); }
          // 16.10: the gesture pair belongs to the entry that armed it, not to the module.
          try { queueDropUnmuteGesture(); } catch (error) { watchFailed('unloadWatch: remove unmute gesture', error); }
          detachTransport();
          watchState = { time:0, duration:0, paused:true, muted:false, quality:'', videoId:'', title:'', adShowing:false, live:false };
          window.ZentralMediaPlayer?.release(watchLease);
          watchControls();
        }
        function closeWatch() {
          if (typeof queueRevokeSession === 'function') queueRevokeSession();
          const preserveRemembered = arguments[0]?.preserveRemembered === true || (typeof queueKeeps === 'function' && queueKeeps());
          if (preserveRemembered) queueRememberSeen = queueRememberSignature();
          else if (typeof queueRememberOwned !== 'function' || queueRememberOwned()) { try { queueRememberClear(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.queue-clear', error); } }
          // Teardown does not clear the saved queue, and suppresses the final
          // unloadWatch paint's save so stale windows cannot overwrite it.
          queuePlaylistCancel(); queuePlaylistOffer = null;
          queueDurationCancel();
          queueAdvanceCancel();
          // Offers belong to this queue, not the next queue opened in this window.
          queueDropRemoveOffer();
          queueDropShuffleUndo();
          // VQ-6.10/VQ-8.2: a closed queue has no timers, so the sleep timer dies with it.
          try { queueSleepCancel(); } catch (_) {}
          // Order matters: the panel is closed while its host still exists, so nothing is left
          // holding a detached surface.
          try { playQueue?.close(); } catch (_) {}
          sleepOffer=null; clearClosingOffer(); unloadWatch();
          const wasBig = !!watchCard?.hasAttribute('data-enlarged');
          detachTransport(); watchPicture = null; watchNotice = null;
          // VQ-1.29: a closed queue ends the listening session. The level the owner set belongs to THAT queue -- the next
          // one seeds itself from its own first answer, so opening a fresh queue does not silently inherit a volume that
          // was set for a different playlist hours ago.
          queueSettingsReset();
          watchCard?.remove(); watchCard = null; watchItems = []; watchIndex = 0;
          if (typeof queueChatSync === 'function') queueChatSync();
          // Reset after unload renders the old queue, so reopening an identical queue is saved again without resurrecting it on close.
          queueRememberSeen = '';
          watchState = { time:0, duration:0, paused:true, muted:false, quality:'', videoId:'', title:'', adShowing:false, live:false };
          // The playlist panel and the big queue card belong to this queue only.
          playQueue?.close();
          if (wasBig) setQueueBig(false);
          refreshMenu();
        }
        function queuePosition() {
          return watchItems.length ? `${watchIndex+1} / ${watchItems.length}` : '';
        }
        // VQ-6.5: ADD FROM CLIPBOARD. The owner copies a list of links somewhere and presses ＋. Two decisions matter:
        //   - the verdict on "is this playable" is `explainEntry`, the same function the queue itself uses. A second regex
        //     here would be a second allow-list, and it would drift from the one that decides what can actually play;
        //   - the parse is separate from the read and from the insert, so what a paste will do is testable without a
        //     clipboard, and a refused read gets its own sentence instead of pretending the clipboard was empty.
        // Everything goes through `watchQueue.add`, so the ceiling, the duplicate rule and the notice are the queue's.
        const QUEUE_CLIPBOARD_LINK = /https?:\/\/[^\s<>"'`]+/gi;
        function queueReadClipboard() {
          try {
            // The system clipboard, through the service the tree already uses for reading. No network, no file.
            const transferable = Components.classes["@mozilla.org/widget/transferable;1"]
              .createInstance(Components.interfaces.nsITransferable);
            try { transferable.init(null); } catch (_) { transferable.init(window.docShell); }
            transferable.addDataFlavor("text/plain");
            Components.classes["@mozilla.org/widget/clipboard;1"].getService(Components.interfaces.nsIClipboard)
              .getData(transferable, Components.interfaces.nsIClipboard.kGlobalClipboard);
            const data = {};
            transferable.getTransferData("text/plain", data);
            const text = data.value?.QueryInterface?.(Components.interfaces.nsISupportsString)?.data
              ?? data.value?.data ?? "";
            return String(text || "");
          } catch (_) { return null; }   // null, not "": a refused read is not an empty clipboard
        }
        function queueUrlsFromText(text) {
          const raw = String(text ?? "").match(QUEUE_CLIPBOARD_LINK) || [];
          const urls = [], seen = new Set();
          let skipped = 0, why = "";
          for (const candidate of raw) {
            // Trailing punctuation belongs to the sentence, not the address: "…?v=abc)." and "…?v=abc," both arrive.
            const url = candidate.replace(/[.,;:!?)\]}]+$/, "");
            let key;
            try { key = new URL(url).href; } catch (_) { skipped++; why ||= t("Unreadable link"); continue; }
            if (seen.has(key)) continue;                    // a paste often names the same video twice
            seen.add(key);
            const verdict = explainEntry({ url });
            if (!verdict?.ok) {
              skipped++;
              // Name the host: "unsupported-host" is our word, not the owner's, and a paste made of the wrong thing must
              // be obvious from the notice alone.
              let host = "";
              try { host = new URL(url).hostname; } catch (_) {}
              why ||= host ? `${host}: ${t("not a video page")}` : t("Not a playable video");
              continue;
            }
            urls.push(url);
          }
          return { urls, skipped, why };
        }
        // VQ-6.3b: DROP A TAB OR A LINK ON A ROW. Dragging used to mean one thing here -- moving a row -- and the owner
        // asked for the other half: a tab from the tab bar, or a link from a page, dropped on the list, becomes an entry
        // AT THAT ROW. Dragging a row and dragging a link are told apart by where the drag started, not by sniffing
        // addresses: a row drag is ours (`queueDrag` is set on pointerdown) and a foreign drag is everything else.
        //
        // The payload is read from whichever flavour yields an address. A drag from the tab bar carries
        // `text/x-moz-url` (address, TITLE, address, TITLE -- alternating, which is why a naive split on newlines doubles
        // the list), a link carries `text/uri-list` or plain text or html, and a drop from a page can carry all of them
        // at once. No type decides the answer by itself; the first one that parses wins.
        const QUEUE_DROP_ADDRESS = /https?:\/\/[^\s"'<>`]+/gi;
        function queueDropAddresses(text) {
          // A uri-list is one address per line and `#` starts a comment. A plain paragraph of prose is not an address.
          const out = [];
          for (const line of String(text ?? '').split(/\r?\n/)) {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith('#')) continue;
            const found = trimmed.match(QUEUE_DROP_ADDRESS);
            if (found) out.push(...found.map(url => url.replace(/[.,;:!?)\]]+$/, '')));
          }
          return out;
        }
        function queueDropPayload(dataTransfer) {
          if (!dataTransfer) return [];
          const types = Array.from(dataTransfer.types || []);
          const read = (type) => { try { return String(dataTransfer.getData(type) || ''); } catch (_) { return ''; } };
          // Tab drags first: `text/x-moz-url` is the only flavour that carries a TITLE, and its shape is unique.
          if (types.includes('text/x-moz-url')) {
            const lines = read('text/x-moz-url').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
            const urls = [];
            for (let i = 0; i < lines.length; i += 2) {
              if (!QUEUE_DROP_ADDRESS.test(lines[i])) continue;      // a trailing odd line is a title without an address
              QUEUE_DROP_ADDRESS.lastIndex = 0;
              urls.push(lines[i]);
            }
            QUEUE_DROP_ADDRESS.lastIndex = 0;
            if (urls.length) return urls;
          }
          if (types.includes('text/uri-list')) {
            const urls = queueDropAddresses(read('text/uri-list'));
            if (urls.length) return urls;
          }
          for (const type of ['text/html', 'text/plain', 'text/unicode']) {
            if (!types.includes(type) && type !== 'text/unicode') continue;
            const text = read(type);
            if (!text) continue;
            // An HTML link carries the href with its entities escaped; a page's own text carries the address as written.
            const urls = queueDropAddresses(text.replace(/&#38;|&amp;/g, '&'));
            if (urls.length) return urls;
          }
          return [];
        }
        // VQ-6.17: DROP ON THE CARD. Drop-to-add only existed on a row of the playlist panel, which exists only while a
        // queue is open AND its panel is expanded -- so before the first queue there was no drop target anywhere, and the
        // only way in was "Find videos now". The card the owner always has (the controls) now accepts a tab or a link.
        //
        // Two functions, both cheap: the state reader is what `dragover` asks to know whether to claim the event, and the
        // drop does the add. `queueDropPayload` is the same reader the playlist rows use -- one parser, so a drag that the
        // rows accept cannot be refused here and vice versa.
        function queueCardDropState(event) {
          return queueDropPayload(event?.dataTransfer).length ? 'ready' : 'quiet';
        }
        // The add goes through `watchQueue.add`, never `start`: with a queue running, a drop must append to it, not
        // replace the list the owner is watching. With nothing running there is nothing to replace and `add` starts one
        // -- `playNow` is what makes that the owner's gesture rather than a silent poster.
        function queueDropOnCard(event) {
          const urls = queueDropPayload(event?.dataTransfer);
          if (!urls.length) return false;   // prose is not a queue: the browser keeps the drag
          event.preventDefault?.();
          event.stopPropagation?.();
          let result = null;
          try { result = watchQueue.add?.(urls.map(url => ({ url })), { playNow: true }); } catch (_) {}
          const added = Number(result?.added) || 0;
          if (!added) {
            // `add` says why in its own words (duplicate, ceiling, unsupported); say nothing twice.
            try { notifyQueue(t("Nothing in that drop can be played here")); } catch (_) {}
            return true;
          }
          try {
            const skipped = Number(result?.skipped) || 0;
            notifyQueue(skipped ? `${t("Added")}: ${added} · ${t("skipped")}: ${skipped}` : `${t("Added")}: ${added}`);
          } catch (_) {}
          return true;
        }
        // The insert. Everything goes through the queue's own allow-list (`explainEntry`/`watchEntry`), the same key set
        // the paste uses, so a drop has no second gate and a duplicate cannot arrive by a different road. The count is
        // what a notice should be able to say out loud: how many landed and how many were refused.
        function queueDropInsert(urls, at) {
          const list = Array.isArray(urls) ? urls : [];
          if (!list.length || !watchItems.length) return 0;
          const accepted = [];
          const reasons = [];
          for (const url of list) {
            const why = explainEntry({ url });
            if (!why?.ok) { reasons.push(why?.reason || 'unsupported-host'); continue; }
            const entry = watchEntry({ url });
            if (!entry) { reasons.push(why?.reason || 'unsupported-host'); continue; }
            accepted.push(entry);
          }
          if (!accepted.length) {
            try { notifyQueue(t("Nothing in that drop can be played here")); } catch (_) {}
            return 0;
          }
          // The drop point is a POSITION IN THE LIST AS SHOWN (a filtered list shows a subset, but a dropped entry is the
          // owner's answer to "here"), clamped so the end of the list is a valid target.
          const place = Math.max(0, Math.min(Number(at) || 0, watchItems.length));
          const plan = planQueueAdd(watchItems, accepted, {});
          if (!plan.kept.length) {
            try { notifyQueue(t("Already queued")); } catch (_) {}
            return 0;
          }
          const before = place;
          const playing = watchItems[watchIndex];
          // Inserted a position at a time so the dropped order is kept: one splice of the whole batch would put them in
          // backwards relative to the row the owner pointed at.
          watchItems.splice(before, 0, ...plan.kept);
          // The playing entry keeps its player: only its slot moves, exactly as a reorder does.
          watchIndex = Math.max(0, watchItems.indexOf(playing));
          if (queueView?.editing && queueView.pick) queueView.pick = watchItems[watchItems.indexOf(queueView.pick)] || queueView.pick;
          // The order is the owner's now, so a pending undo no longer describes this queue.
          queueOrderTouched = true; queueUndo = null; queueDropShuffleUndo();
          listRevision++;
          try { watchControls(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.paint', error); }
          try { playQueue?.refresh(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.playlist-refresh', error); }
          try {
            const said = plan.skipped ? `${t("Added")}: ${plan.kept.length} · ${t("skipped")}: ${plan.skipped}`
              : `${t("Added")}: ${plan.kept.length}`;
            notifyQueue(said);
          } catch (_) {}
          return plan.kept.length;
        }
        function queueAddFromClipboard(say) {
          // With no queue open there is no card to carry the answer: the idle card passes its own `say`.
          const tell = typeof say === 'function' ? say : (message) => { try { notifyQueue(message); } catch (_) {} };
          const text = queueReadClipboard();
          if (text === null) { tell(t("The clipboard could not be read")); return 0; }
          const { urls, skipped, why } = queueUrlsFromText(text);
          if (!urls.length) {
            const said = skipped ? `${t("No playable links in the clipboard")} (${skipped}: ${why})` : t("No playable links in the clipboard");
            tell(said);
            return 0;
          }
          // `where:'next'` is the queue's own insert; `add` reports its own skipped count (its ceiling and duplicates).
          const result = watchQueue.add?.(urls.map(url => ({ url })), { where: 'next' });
          const added = Number(result?.added ?? result ?? 0) || 0;
          const total = skipped + (Number(result?.skipped) || 0);
          const said = total ? `${t("Added from the clipboard")}: ${added} · ${t("skipped")}: ${total}`
            : `${t("Added from the clipboard")}: ${added}`;
          tell(said);
          return added;
        }
        // VQ-6.4: PLAY NEXT. One press on a row puts that entry immediately after the one playing, which is the only
        // queue edit that is about the NEXT few minutes rather than the order of the whole list. It never starts
        // playback: the owner asked to move a title, not to skip the current one.
        //
        // The playing entry is tracked by IDENTITY, not by number. An entry dragged up from above the player has to cross
        // it, and a bare "insert at watchIndex + 1" would silently move the player onto a different video.
        function queuePlayNext(index) {
          if (!watchItems.length || !(index >= 0) || index >= watchItems.length) return false;
          if (index === watchIndex) return false;              // the playing entry is already playing
          const target = watchIndex + 1;
          if (index === target) return false;                  // already next: nothing to do, and no false notice
          const playing = watchItems[watchIndex];
          const [entry] = watchItems.splice(index, 1);
          // Where the player ended up after the removal (it shifts by one when the entry came from above it).
          const playingAt = watchItems.indexOf(playing);
          watchIndex = playingAt >= 0 ? playingAt : 0;
          watchItems.splice(Math.min(watchIndex + 1, watchItems.length), 0, entry);
          // A hand edit makes the order the owner's, and a pending undo no longer describes this queue.
          queueOrderTouched = true; queueUndo = null; queueDropShuffleUndo();
          listRevision++;
          try { watchControls(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.paint', error); }
          try { playQueue?.refresh(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.playlist-refresh', error); }
          try { notifyQueue(`${t("Play next")}: ${queueEntryTitle(entry)}`); } catch (_) {}
          return true;
        }
        // VQ-6.1: REMOVE ONE ENTRY, with five seconds to change your mind. The remove is immediate (a list that only
        // shrinks after a timeout feels broken), and the undo is a single slot: a second remove replaces the offer rather
        // than stacking two, because two undos fighting over one array is how entries reappear in the wrong place.
        // The active entry is the only interesting case. Removing it STOPS its player and lets the next entry appear as a
        // poster -- it never starts playing, because a delete is not a play.
        let queueRemoveOffer = null;   // { entry, index, timer }
        // N22: watched once the playback position passes the chosen share. A mark the owner took off by hand stays off.
        function queueMarkByProgress(entry, media, diverged) {
          if (!entry || entry.watched || entry.watchedByHand || !media || diverged) return false;
          if (media.adShowing === true || media.live === true) return false;
          if (!Number.isFinite(media.duration) || media.duration <= 0 || !Number.isFinite(media.currentTime)) return false;
          let percent = 80;
          try { percent = Services.prefs.getIntPref('zen.workspace.zentral.video_preview.watched_percent', 80); } catch (_) {}
          if (media.currentTime < media.duration * Math.max(10, Math.min(100, percent)) / 100) return false;
          entry.watched = true;
          listRevision++;
          return true;
        }
        // N22: remove every watched entry except the one in the player. One Undo brings them all back.
        function queueRemoveWatched() { return queueRemoveChosen(watchItems.filter(entry => entry.watched)); }
        // Removes several entries except the one in the player. One Undo brings them all back.
        function queueRemoveChosen(chosen) {
          const batch = watchItems.map((entry, index) => ({ entry, index })).filter(x => chosen.includes(x.entry) && x.index !== watchIndex);
          if (!batch.length) return 0;
          if (typeof queueUndoArm === 'function') queueUndoArm(t("Undo the removal"));
          queueDropRemoveOffer();
          queueUndo = null; queueDropShuffleUndo();
          const playing = watchItems[watchIndex];
          for (let i = batch.length - 1; i >= 0; i--) watchItems.splice(batch[i].index, 1);
          watchIndex = Math.max(0, watchItems.indexOf(playing));
          queueRemoveOffer = { batch,
            timer: typeof setTimeout === 'function' ? setTimeout(() => { queueRemoveOffer = null; watchControls(); }, 5000) : null };
          listRevision++;
          try { notifyQueue(`${t("Removed")}: ${batch.length}`); } catch (_) {}
          try { watchControls(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.paint', error); }
          try { playQueue?.refresh(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.playlist-refresh', error); }
          return batch.length;
        }
        function queueRemovePending() {
          return !!queueRemoveOffer;
        }
        function queueDropRemoveOffer() {
          if (queueRemoveOffer?.timer != null) { try { clearTimeout(queueRemoveOffer.timer); } catch (_) {} }
          queueRemoveOffer = null;
        }
        function queueRemoveEntry(index) {
          if (!(index >= 0) || index >= watchItems.length) return false;
          const entry = watchItems[index];
          queueDropRemoveOffer();
          if (typeof queueUndoArm === 'function') queueUndoArm(t("Undo the removal"));
          watchItems.splice(index, 1);
          const wasActive = index === watchIndex;
          if (index < watchIndex) watchIndex--;
          else if (wasActive) {
            // The next entry takes the same index; at the end the last remaining one does, so the queue is never left
            // pointing past its own end.
            watchIndex = Math.min(watchIndex, Math.max(0, watchItems.length - 1));
            try { unloadWatch(); } catch (_) {}
          }
          if (!watchItems.length && typeof queueEmptied === 'function') queueEmptied();
          // The offer is armed only AFTER the splice, so its closure carries the index the entry must return to.
          queueRemoveOffer = { entry: { ...entry }, index,
            timer: typeof setTimeout === 'function' ? setTimeout(() => { queueRemoveOffer = null; watchControls(); }, 5000) : null };
          listRevision++;
          try { notifyQueue(`${t("Removed")}: ${queueEntryTitle(entry)}`); } catch (_) {}
          try { watchControls(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.paint', error); }
          return true;
        }
        function queueUndoRemove() {
          const offer = queueRemoveOffer;
          if (!offer) return false;
          queueDropRemoveOffer();
          if (offer.batch) {
            // Ascending order puts every entry back at its old place.
            const playing = watchItems[watchIndex];
            for (const { entry, index } of offer.batch) watchItems.splice(Math.min(index, watchItems.length), 0, entry);
            watchIndex = Math.max(0, watchItems.indexOf(playing));
            listRevision++;
            try { notifyQueue(`${t("Restored")}: ${offer.batch.length}`); } catch (_) {}
            try { watchControls(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.paint', error); }
            return true;
          }
          const at = Math.max(0, Math.min(offer.index, watchItems.length));
          watchItems.splice(at, 0, offer.entry);
          // Putting an entry back BEFORE the active one moves the active one with it; the same entry stays active.
          if (at <= watchIndex) watchIndex++;
          listRevision++;
          try { notifyQueue(`${t("Restored")}: ${queueEntryTitle(offer.entry)}`); } catch (_) {}
          try { watchControls(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.paint', error); }
          return true;
        }
        // VQ-6.2: BULK MARKS. Two things the owner does after a long queue: clear every ✓, and hide the rows that have one.
        // The filter is a VIEW: it never renumbers, never moves, never drops an entry, and never hides the entry that is
        // playing. Everything downstream (ordinals, move up/down, the copy formatters) keeps using real indices.
        let queueHideWatched = false;
        try { queueHideWatched = Services.prefs.getBoolPref('zen.workspace.zentral.video_preview.queue_hide_watched', false) === true; } catch (_) {}
        function queueSetHideWatched(on) {
          queueHideWatched = !!on;
          try { Services.prefs.setBoolPref('zen.workspace.zentral.video_preview.queue_hide_watched', queueHideWatched); } catch (_) {}
          listRevision++;
          try { watchControls(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.paint', error); }
          return queueHideWatched;
        }
        function queueWatchedGlyph() {
          return queueHideWatched ? '◉' : '◎';
        }
        function queueVisibleIndices() {
          const all = [];
          for (let i = 0; i < watchItems.length; i++) all.push(i);
          // Both filters compose rather than replace: hide-watched is about MARKS, the text filter is about TITLES, and
          // turning one on must not silently drop what the other was hiding.
          return all.filter((i) => {
            const entry = watchItems[i];
            if (queueHideWatched && !(i === watchIndex || !entry?.watched)) return false;
            return queueFilterMatches(entry?.title, queueFilterText);
          });
        }
        function queueHiddenCount() {
          return queueHideWatched ? watchItems.length - queueVisibleIndices().length : 0;
        }
        function clearWatchedEntries() {
          let cleared = 0;
          for (const entry of watchItems) {
            if (entry && entry.watched) { entry.watched = false; entry.watchedByHand = true; cleared++; }
          }
          if (cleared) {
            listRevision++;
            try { notifyQueue(`${t("Cleared watched marks")}: ${cleared}`); } catch (_) {}
            try { watchControls(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.paint', error); }
          } else {
            try { notifyQueue(t("Nothing to clear")); } catch (_) {}
          }
          return cleared;
        }
        // VQ-6.14: UPDATING A NOTE. A queue started from a note can be written back to that note -- but only the block
        // that was READ. A note is not a database: the owner keeps prose, another list, an example in a fence around
        // this queue, and an update that rewrote the whole body would destroy all of it. So the edit is a splice of
        // exactly the numbered lines `playlistNoteEntries` would return, and nothing else in the file moves.
        //
        // The block is found by the SAME shapes the notes' reader accepts (`1. [t](url)`, `1)`, `-`, `*`, `+`, a bare
        // address, `![](url)`), because a note that was hand-edited and still plays must still be updatable. And it is
        // refused rather than guessed in the two cases where a splice would be a lie: no block at all, and more than
        // one block -- which of them was read is not knowledge this side has.
        const QUEUE_NOTE_BLOCK_LINE = /^\s*(?:(?:\d+[.)]|[-*+])\s+)?(?:!?\[(?:(?:\\.|[^\]\\])*)\]\s*\(\s*<?\s*[^\s)<>]+\s*>?(?:\s+"[^"]*")?\s*\)|<[^\s>]+>|[^\s<>()\[\]]+)\s*$/;
        // A line that is a URL is a queue line; a line that is PROSE with a link inside it is not, and treating it as
        // one would splice a sentence out of someone's paragraph.
        const QUEUE_NOTE_HAS_URL = /(?:https?:\/\/|<https?:\/\/|\]\()/;
        function playlistBlockRange(body) {
          const text = String(body ?? '');
          if (!text) return null;
          const lines = text.split('\n');
          const blocks = [];
          let run = null;
          let offset = 0;
          let inFence = false;
          for (const line of lines) {
            // The reader skips fenced code (a fenced example is not a queue), so this does too: an example in a fence
            // must not turn a note with one queue into a note with two.
            if (/^\s*(?:```|~~~)/.test(line)) { inFence = !inFence; if (run) { blocks.push(run); run = null; } }
            const isEntry = !inFence && QUEUE_NOTE_BLOCK_LINE.test(line) && QUEUE_NOTE_HAS_URL.test(line);
            if (isEntry) {
              if (!run) run = { start: offset, end: offset + line.length, count: 0 };
              run.end = offset + line.length;
              run.count++;
            } else if (run) { blocks.push(run); run = null; }
            offset += line.length + 1;         // the '\n' that was split away
          }
          if (run) blocks.push(run);
          // ONE block, or nothing. Two runs is two lists, and only the owner knows which one the queue came from.
          return blocks.length === 1 && blocks[0].count ? blocks[0] : null;
        }
        // The block in the writer's own shape, renumbered from one. `escapeNoteLabel` is the writer's own escaping:
        // a title with `[` or `]` has to survive being read back by the very reader that will read it.
        function queueNoteBlockLines(items) {
          const escapeNoteLabel = (label) => String(label).replace(/([\\\[\]])/g, '\\$1');
          const lines = [];
          let n = 0;
          for (const item of Array.isArray(items) ? items : []) {
            const url = String(item?.url || '').trim();
            if (!url) continue;
            n += 1;
            const label = String(item?.title || 'Video').replace(/\s+/g, ' ').trim().slice(0, 160) || 'Video';
            lines.push(n + '. [' + escapeNoteLabel(label) + '](' + url + ')');
          }
          return lines;
        }
        function queueNoteUpdateBody(body, items) {
          // An empty queue would REMOVE the block, and "I removed everything from the queue" is not "delete the
          // playlist from my note": the update that says nothing is not an update.
          const replacement = queueNoteBlockLines(items);
          if (!replacement.length) return null;
          const range = playlistBlockRange(body);
          if (!range) return null;
          const text = String(body);
          return text.slice(0, range.start) + replacement.join('\n') + text.slice(range.end);
        }
        // VQ-6.13: A REMEMBERED QUEUE (opt-in, off by default). What may be written is decided HERE, once, and it is
        // the whole privacy story of the feature: URL, title, and the two marks. No watch position (the tree never writes
        // one to disk), no resume time, no start-seconds, no per-entry src, no index. Restoring therefore produces a
        // queue of POSTERS -- what was there, not where anyone was in it.
        const QUEUE_REMEMBER_PREF = 'zen.workspace.zentral.video_preview.queue_remember';
        const QUEUE_REMEMBER_KEY = 'zen.workspace.zentral.video_preview.queue_saved';
        const QUEUE_REMEMBER_MAX = 200;
        function queueRememberOn() {
          // OW-157: the fallback is the schema default, same as every other reader in the tree (`check-default-drift` holds
          // the two together). The owner asked for a remembered playlist, so `true` -- and a missing pref must behave like
          // the settings window, never differently.
          try { return !!Services.prefs.getBoolPref(QUEUE_REMEMBER_PREF, true); } catch (_) { return true; }
        }
        // OW-157: "make so active playlist is remembered after restart". The list was remembered and the POSITION was
        // not, so a queue left on look 14 came back on look 1 -- which for a playlist is the same as not being
        // remembered. The index is saved beside the rows, and it is an index into the SAVED rows (not into `watchItems`),
        // because the save drops unreadable addresses and those rows are gone by the time anything reads it back.
        function queueRememberSave() {
          if (!queueRememberOn()) return false;
          const items = [];
          let index = 0;
          // A plain index loop, because the position has to be mapped from `watchItems[i]` to the row it became: a
          // dropped row shifts every later one, and `for…of` cannot say which entry it is looking at.
          for (let i = 0; i < watchItems.length; i += 1) {
            const entry = watchItems[i];
            const url = String(entry?.url || '').trim();
            // A remembered entry has to be replayable: no URL, no row.
            if (!/^https?:\/\//i.test(url)) continue;
            // Recorded as the row is pushed, so the two can never disagree about which entry "the current one" was.
            if (i === watchIndex) index = items.length;
            const row = { url, title: String(entry.title || '') };
            if (entry.watched === true) row.watched = true;
            if (entry.skipped === true) row.skipped = true;
            if (entry.queueDuration > 0) row.duration = Math.round(entry.queueDuration);
            items.push(row);
            if (items.length >= QUEUE_REMEMBER_MAX) break;
          }
          if (!items.length) { queueRememberClear(); return 0; }
          try {
            const raw = JSON.stringify({ index, items });
            // Whatever this write drops is archived first.
            if (typeof queueHistoryBeforeWrite === 'function') queueHistoryBeforeWrite(items);
            Services.prefs.setStringPref(QUEUE_REMEMBER_KEY, raw);
            queueRememberWritten = raw;
            return items.length;
          } catch (_) { return 0; }
        }
        function queueRememberLoad() {
          if (!queueRememberOn()) return { items: [], index: 0 };
          let raw = '';
          const nothing = { items: [], index: 0 };
          try { raw = Services.prefs.getStringPref(QUEUE_REMEMBER_KEY, ''); } catch (_) { return nothing; }
          if (!raw) return nothing;
          let parsed = null;
          // A corrupt value restores nothing, not nonsense.
          try { parsed = JSON.parse(raw); } catch (_) { return nothing; }
          const items = Array.isArray(parsed?.items) ? parsed.items : [];
          // OW-157: where the owner was. Read before the rows are filtered, then re-clamped against what survived, so a
          // saved index can never point past the end of the list or at a hole a refusal left behind.
          const wanted = Number(parsed?.index);
          const wantedIndex = Number.isFinite(wanted) && wanted > 0 ? Math.floor(wanted) : 0;
          const clean = [];
          let mappedIndex = null;
          for (let i = 0; i < items.length; i += 1) {
            const row = items[i];
            const url = String(row?.url || '').trim();
            if (!/^https?:\/\//i.test(url)) continue;
            // Map the saved row before inserting it: invalid earlier rows must not select a different surviving item.
            if (i === wantedIndex) mappedIndex = clean.length;
            // Restored in the same shape it was stored: a missing mark is absent, not false, so save and load agree on
            // one representation instead of two that have to be kept in step.
            const entry = { url, title: String(row.title || '') };
            if (row.watched === true) entry.watched = true;
            if (row.skipped === true) entry.skipped = true;
            if (row.duration > 0) entry.queueDuration = row.duration;
            clean.push(entry);
            if (clean.length >= QUEUE_REMEMBER_MAX) break;
          }
          const index = mappedIndex ?? Math.min(wantedIndex, Math.max(0, clean.length - 1));
          return { items: clean, index: clean.length ? index : 0 };
        }
        function queueRememberClear() {
          if (typeof queueHistoryBeforeWrite === 'function') queueHistoryBeforeWrite([]);
          queueRememberWritten = null;
          try { Services.prefs.clearUserPref(QUEUE_REMEMBER_KEY); } catch (_) {}
          return true;
        }
        // QUEUE HISTORY. `queue_saved` is one slot shared by every window, so any write can drop a list the owner still
        // wants. Before a write or a clear that loses an address, the old list is kept here, newest first.
        const QUEUE_HISTORY_KEY = 'zen.workspace.zentral.video_preview.queue_history';
        const QUEUE_HISTORY_MAX = 8;
        const QUEUE_HISTORY_CHARS = 200000;
        // The exact value THIS window wrote last: closing a queue may only clear its own saved copy.
        let queueRememberWritten = null;
        function queueRememberOwned() {
          if (queueRememberWritten === null) return false;
          try { return Services.prefs.getStringPref(QUEUE_REMEMBER_KEY, '') === queueRememberWritten; } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.queue-owned', error); return false; }
        }
        function queueSnapshotValid(value) {
          if (!Array.isArray(value?.items)) return null;
          const items = value.items.filter(row => /^https?:\/\//i.test(String(row?.url || ''))).slice(0, QUEUE_REMEMBER_MAX);
          if (!items.length) return null;
          const index = Math.max(0, Math.min(Math.floor(Number(value.index)) || 0, items.length - 1));
          return { at: Number(value.at) || 0, index, items, ...(typeof value.list === 'string' ? { list: value.list } : {}) };
        }
        function queueSavedSnapshot() {
          try { return queueSnapshotValid(JSON.parse(Services.prefs.getStringPref(QUEUE_REMEMBER_KEY, ''))); }
          catch (_) { return null; }
        }
        function queueHistoryRead() {
          try {
            const list = JSON.parse(Services.prefs.getStringPref(QUEUE_HISTORY_KEY, '[]'));
            return Array.isArray(list) ? list.map(queueSnapshotValid).filter(Boolean) : [];
          } catch (_) { return []; }
        }
        // A single video is not a playlist: keeping those would push real lists out of a small history.
        function queueHistoryAdd(snapshot) {
          if (!queueRememberOn() || !(snapshot?.items?.length > 1)) return false;
          const holds = (entry) => {
            const urls = new Set(entry.items.map(row => row.url));
            return snapshot.items.every(row => urls.has(row.url));
          };
          const list = queueHistoryRead();
          // Deleting rows one after another must not fill the history with shrinking copies of one list.
          if (list.length && holds(list[0])) return false;
          let listName = null;
          if (typeof queueListsNamed === 'function' && queueListsNamed()) {
            const state = queueListsState();
            listName = state.lists.find(list => list.id === state.active)?.name;
          }
          const next = [{ at: Date.now(), index: snapshot.index, items: snapshot.items, ...(listName ? { list: listName } : {}) },
            ...list.filter(entry => !(entry.items.length === snapshot.items.length && holds(entry)))]
            .slice(0, QUEUE_HISTORY_MAX);
          while (next.length > 1 && JSON.stringify(next).length > QUEUE_HISTORY_CHARS) next.pop();
          try {
            // A damaged value reads as empty; keep a copy before this write replaces it.
            const stored = Services.prefs.getStringPref(QUEUE_HISTORY_KEY, '');
            if (stored) {
              let readable = false;
              try { const value = JSON.parse(stored); readable = Array.isArray(value); } catch (_) {}
              if (!readable) Services.prefs.setStringPref(QUEUE_HISTORY_KEY + '.unreadable', stored);
            }
            Services.prefs.setStringPref(QUEUE_HISTORY_KEY, JSON.stringify(next)); return true;
          } catch (_) { return false; }
        }
        function queueHistoryBeforeWrite(nextItems) {
          const previous = queueSavedSnapshot();
          if (!previous) return false;
          const staying = new Set(nextItems.map(row => row.url));
          if (previous.items.every(row => staying.has(row.url))) return false;
          return queueHistoryAdd(previous);
        }
        // What can be brought back. With no queue open, the saved one is offered too: it may never have been restored.
        function queueHistoryChoices() {
          const list = queueHistoryRead();
          const saved = watchCard && watchItems.length ? null : queueSavedSnapshot();
          if (!saved) return list;
          const same = entry => entry.items.length === saved.items.length &&
            entry.items.every((row, i) => row.url === saved.items[i].url);
          return [saved, ...list.filter(entry => !same(entry))];
        }
        function queueHistoryLabel(snapshot) {
          const pad = n => String(n).padStart(2, '0');
          const at = snapshot.at ? new Date(snapshot.at) : null;
          const when = at ? `${pad(at.getDate())}.${pad(at.getMonth() + 1)} ${pad(at.getHours())}:${pad(at.getMinutes())}`
            : t("Last saved queue");
          const title = String(snapshot.items[0].title || snapshot.items[0].url);
          return `${snapshot.list ? snapshot.list + ' · ' : ''}${when} · ${snapshot.items.length} · ${title.length > 48 ? title.slice(0, 47) + '…' : title}`;
        }
        // Posters only, like a restore after restart. `start` archives the queue it replaces, so this is reversible too.
        function queueHistoryRestore(snapshot) {
          if (!snapshot?.items?.length) return false;
          const ok = !!watchQueue.start(snapshot.items.map(row => ({ ...row })), {
            autoplay: false, restored: true, startIndex: snapshot.index, source: { noteTitle: t("Restored queue") },
          });
          if (ok) queueRememberPending = false;
          else notifyQueue(t("Player unavailable"));
          return ok;
        }
        // ONE restore attempt after the window has settled (the video part itself only starts once Zen reports the
        // session and workspaces restored). If it cannot place the card, the second chance is an EVENT, never a clock:
        // the card appearing in the sidebar, the compact sidebar coming back, or the person's own add / resume.
        // N26: named lists. The ACTIVE list stays in `queue_saved`, exactly as before; only the others are kept here, so an
        // upgrade changes nothing. Lists need queue remembering, and only one window may switch them.
        const QUEUE_LISTS_KEY = 'zen.workspace.zentral.video_preview.queue_lists';
        const QUEUE_LISTS_MAX = 8;
        let queueListsCache = null;
        function queueListsState() {
          if (queueListsCache) return queueListsCache;
          let raw = '';
          try { raw = Services.prefs.getStringPref(QUEUE_LISTS_KEY, ''); } catch (_) {}
          if (raw) {
            try {
              const value = JSON.parse(raw);
              const lists = value.lists.filter(list => typeof list?.id === 'string' && typeof list.name === 'string' && Array.isArray(list.items));
              if (lists.some(list => list.id === value.active)) return (queueListsCache = { active: value.active, lists });
            } catch (_) {}
            try { Services.prefs.setStringPref(QUEUE_LISTS_KEY + '.unreadable', raw); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.lists-backup', error); }
          }
          return (queueListsCache = { active: 'main', lists: [{ id: 'main', name: t("Main"), items: [], index: 0 }] });
        }
        function onListsPref() { queueListsCache = null; queueIdleCache = null; }
        function queueListsWrite(state) {
          Services.prefs.setStringPref(QUEUE_LISTS_KEY, JSON.stringify(state));
          queueListsCache = state;
        }
        function queueListsNamed() { return queueRememberOn() && queueListsState().lists.length > 1; }
        // With named lists, closing the player must not throw the chosen list away: the next add brings it back.
        function queueKeeps() {
          if (!watchItems.length || !queueListsNamed()) return false;
          queueRememberPending = true;
          return true;
        }
        // The last video was removed by hand. The periodic save skips an empty queue, so without this the removed video
        // would be back after a restart or a list switch.
        function queueEmptied() {
          if (!queueRememberOn() || queueRememberElsewhere()) return false;
          try { Services.prefs.setStringPref(QUEUE_REMEMBER_KEY, ''); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.queue-empty', error); return false; }
          queueRememberPending = false; queueIdleCache = null;
          return true;
        }
        // A list to go back to when the active one is empty: the previous one, else any with videos.
        function queueListBack() {
          const state = queueListsState();
          const filled = state.lists.filter(list => list.id !== state.active && list.items.length);
          return filled.find(list => list.id === state.previous) || filled[0] || null;
        }
        function queueListRows(entries) {
          return entries.filter(entry => /^https?:\/\//i.test(String(entry?.url || ''))).map(entry => ({
            url: entry.url, title: String(entry.title || ''),
            ...(entry.watched === true ? { watched: true } : {}), ...(entry.skipped === true ? { skipped: true } : {}),
            ...(entry.queueDuration > 0 ? { duration: Math.round(entry.queueDuration) } : {}),
          }));
        }
        // The active list as it is now, on screen or only saved.
        function queueListCurrent() {
          if (watchCard && !watchItems.length) return { items: [], index: 0 };
          if (watchCard) {
            queueRememberSave();
            queueRememberSeen = queueRememberSignature();
          }
          const saved = queueSavedSnapshot();
          return saved ? { items: saved.items, index: saved.index } : { items: [], index: 0 };
        }
        function queueListsAllowed() {
          if (!queueRememberOn()) return false;
          if (!queueRememberElsewhere()) return true;
          notifyQueue(t("Another window has a queue open"));
          return false;
        }
        function queueListSwitch(id, opts = {}) {
          if (!queueListsAllowed()) return false;
          const before = queueListsState();
          const state = JSON.parse(JSON.stringify(before));
          const target = state.lists.find(list => list.id === id);
          if (!target || id === state.active) return false;
          if (opts.keepCurrent !== false) Object.assign(state.lists.find(list => list.id === state.active), queueListCurrent());
          if (typeof queueUndoForget === 'function' && !queueActionHold) queueUndoForget();
          // What belongs to the list being left must not act on the next one: an Undo, a filter, a shuffle order.
          if (typeof queueDropRemoveOffer === 'function') queueDropRemoveOffer();
          if (typeof queueDropShuffleUndo === 'function') queueDropShuffleUndo();
          queueFilterText = '';
          if (!target.items.length) {
            // The card stays, with the list button on it: an empty list is never a dead end.
            state.previous = state.active; state.active = id;
            queueListsWrite(state);
            if (watchCard) { unloadWatch(); watchItems.length = 0; watchIndex = 0; listRevision++; }
            Services.prefs.setStringPref(QUEUE_REMEMBER_KEY, '');
            queueRememberPending = false; queueIdleCache = null;
            notifyQueue(t("Empty list: add videos to it"));
            watchControls();
            return true;
          }
          const oldRaw = Services.prefs.getStringPref(QUEUE_REMEMBER_KEY, '');
          // Written first and directly: a switch drops nothing, so it must not go to history.
          Services.prefs.setStringPref(QUEUE_REMEMBER_KEY, JSON.stringify({ index: target.index, items: target.items }));
          state.active = id;
          queueListsWrite(state);
          // A new list builds a new card: put it back in the Big view if that is where the old one was.
          const wasBig = !!watchCard?.hasAttribute?.('data-enlarged');
          // start() below only builds the card. If a player was loaded (or the Big view is open), load the new one too.
          const hadPlayer = !!(typeof watchBrowser !== 'undefined' && watchBrowser);
          const ok = !!watchQueue.start(target.items.map(row => ({ ...row })), {
            autoplay: false, restored: true, startIndex: target.index, source: { noteTitle: target.name },
          });
          if (!ok) {
            Services.prefs.setStringPref(QUEUE_REMEMBER_KEY, oldRaw);
            queueListsWrite(before);
            notifyQueue(t("Player unavailable"));
            return false;
          }
          if ((hadPlayer || wasBig) && typeof playWatch === 'function') { try { playWatch(watchIndex); } catch (error) { watchFailed('list switch: player', error); } }
          if (wasBig && typeof setQueueBig === 'function') { try { setQueueBig(true); } catch (error) { watchFailed('list switch: big view', error); } }
          queueUndo = null;   // the other list is in the dropdown, not an Undo
          queueRememberPending = false;
          notifyQueue(target.name);
          watchControls();
          return true;
        }
        // A new EMPTY list. Nothing is switched and the player is not touched.
        function queueListNew(name) {
          const label = String(name || '').trim().slice(0, 40);
          if (!label || !queueListsAllowed()) return null;
          const state = JSON.parse(JSON.stringify(queueListsState()));
          if (state.lists.length >= QUEUE_LISTS_MAX) { notifyQueue(t("List limit reached")); return null; }
          let n = 1; while (state.lists.some(list => list.id === 'list' + n)) n++;
          state.lists.push({ id: 'list' + n, name: label, items: [], index: 0 });
          queueListsWrite(state);
          watchControls();
          return 'list' + n;
        }
        function queueListRename(name) {
          const label = String(name || '').trim().slice(0, 40);
          if (!label || !queueListsAllowed()) return false;
          const state = JSON.parse(JSON.stringify(queueListsState()));
          state.lists.find(list => list.id === state.active).name = label;
          queueListsWrite(state);
          watchControls();
          return true;
        }
        // Moves entries to the end of another list. The player keeps going unless its own entry is moved.
        function queueListMove(entries, id) {
          if (!queueListsAllowed()) return false;
          const state = JSON.parse(JSON.stringify(queueListsState()));
          const target = state.lists.find(list => list.id === id);
          const chosen = watchItems.filter(entry => entries.includes(entry));
          if (!target || id === state.active || !chosen.length) return false;
          const have = new Set(target.items.map(row => row.url));
          const added = queueListRows(chosen).filter(row => !have.has(row.url));
          if (target.items.length + added.length > 300) { notifyQueue(t("List limit reached")); return false; }
          queueUndoArm(t("Undo the move"));
          queueActionHold = true;
          const rest = watchItems.filter(entry => !chosen.includes(entry));
          const current = state.lists.find(list => list.id === state.active);
          target.items.push(...added);
          Object.assign(current, { items: queueListRows(rest), index: Math.max(0, rest.indexOf(watchItems[watchIndex])) });
          queueListsWrite(state);
          if (!rest.length) { const switched = queueListSwitch(id, { keepCurrent: false }); queueActionHold = false; return switched; }
          // Saved first and directly: moved entries are not "dropped", so they do not go to history.
          Services.prefs.setStringPref(QUEUE_REMEMBER_KEY, JSON.stringify({ index: current.index, items: current.items }));
          const playing = watchItems[watchIndex];
          for (let i = watchItems.length - 1; i >= 0; i--) if (chosen.includes(watchItems[i]) && watchItems[i] !== playing) watchItems.splice(i, 1);
          watchIndex = Math.max(0, watchItems.indexOf(playing));
          queueUndo = null;
          if (chosen.includes(playing)) { queueRemoveEntry(watchIndex); queueDropRemoveOffer(); }
          listRevision++;
          queueActionHold = false;
          notifyQueue(`→ ${target.name} (${chosen.length})`);
          watchControls();
          try { playQueue?.refresh(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.playlist-refresh', error); }
          return true;
        }
        function queueListRemove() {
          if (!queueListsAllowed()) return false;
          const state = queueListsState(), gone = state.active;
          const next = state.lists.find(list => list.id !== gone && list.items.length) || state.lists.find(list => list.id !== gone);
          if (!next) return false;
          const old = queueListCurrent();
          queueHistoryAdd({ items: old.items, index: old.index });   // and history keeps it after the Undo expires
          queueUndoArm(t("Undo removing the list"));
          queueActionHold = true;
          const switched = queueListSwitch(next.id, { keepCurrent: false });
          queueActionHold = false;
          if (!switched) { queueUndoForget(); return false; }
          const now = queueListsState();
          queueListsWrite({ active: now.active, lists: now.lists.filter(list => list.id !== gone) });
          watchControls();
          return true;
        }
        // N29: one Undo for removing, moving and deleting a list: the queue and the lists as they were before the action.
        let queueActionUndo = null, queueActionTimer = null, queueActionHold = false;
        function queueUndoForget() {
          if (queueActionTimer !== null) clearTimeout(queueActionTimer);
          queueActionTimer = null; queueActionUndo = null;
        }
        function queueUndoArm(label) {
          if (queueActionHold) return;   // a move or a list removal is one action, whatever it does inside
          queueUndoForget();
          queueActionUndo = { label, items: watchItems.slice(), index: watchIndex,
            lists: queueRememberOn() ? JSON.stringify(queueListsState()) : null };
          queueActionTimer = setTimeout(() => { queueActionTimer = null; queueActionUndo = null; watchControls(); }, 8000);
        }
        function queueActionUndoRun() {
          const undo = queueActionUndo;
          if (!undo) return false;
          if (undo.lists && !queueListsAllowed()) return false;
          queueUndoForget();
          const before = undo.lists ? JSON.parse(undo.lists) : null;
          if (before && queueListsState().active !== before.active) {
            // The action left the list: put the saved copies back and open that list again.
            const items = queueListRows(undo.items);
            Services.prefs.setStringPref(QUEUE_REMEMBER_KEY, JSON.stringify({ index: undo.index, items }));
            queueListsWrite(before);
            if (items.length) watchQueue.start(items.map(row => ({ ...row })), { autoplay: false, restored: true, startIndex: undo.index });
            watchControls();
            return true;
          }
          if (before) queueListsWrite(before);
          const playing = watchItems[watchIndex];
          watchItems.splice(0, watchItems.length, ...undo.items);
          watchIndex = undo.items.includes(playing) ? undo.items.indexOf(playing) : Math.max(0, Math.min(undo.index, undo.items.length - 1));
          listRevision++;
          if (queueRememberOn() && watchCard) { queueRememberSave(); queueRememberSeen = queueRememberSignature(); }
          watchControls();
          try { playQueue?.refresh(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.playlist-refresh', error); }
          return true;
        }
        // N30: lists as text ("## name", then links), to a note or the clipboard, and back from the clipboard.
        function queueAllLists() {
          const state = queueListsState();
          return state.lists.map(list => ({ name: list.name, items: list.id === state.active ? queueListRows(watchItems) : list.items }))
            .filter(list => list.items.length);
        }
        function queueListsText() {
          return queueAllLists().map(list => `## ${list.name}\n` +
            list.items.map(row => `- [${String(row.title || row.url).replace(/[\[\]]/g, ' ')}](${row.url})`).join('\n')).join('\n\n');
        }
        function queueParseLists(text) {
          const lists = [];
          let current = null;
          for (const line of String(text || '').slice(0, 500000).split('\n')) {
            const heading = /^#{1,3}\s+(.+?)\s*$/.exec(line);
            if (heading) { current = { name: heading[1].slice(0, 40), items: [] }; lists.push(current); continue; }
            const link = /\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/.exec(line) || /()(https?:\/\/[^\s<>)\]]+)/.exec(line);
            if (!link) continue;
            if (!current) { current = { name: '', items: [] }; lists.push(current); }
            if (current.items.length < 300 && !current.items.some(row => row.url === link[2])) current.items.push({ url: link[2], title: link[1] || '' });
          }
          return lists.filter(list => list.items.length);
        }
        // Only ever ADDS lists: nothing that exists is replaced or removed.
        function queueImportLists(text, askName) {
          if (!queueListsAllowed()) return 0;
          const found = queueParseLists(text);
          const state = JSON.parse(JSON.stringify(queueListsState()));
          let added = 0, left = 0;
          for (const list of found) {
            if (state.lists.length >= QUEUE_LISTS_MAX) { left++; continue; }
            let name = list.name || askName?.() || '';
            if (!name) continue;
            while (state.lists.some(other => other.name === name)) name += ' (2)';
            let n = 1; while (state.lists.some(other => other.id === 'list' + n)) n++;
            state.lists.push({ id: 'list' + n, name, items: list.items, index: 0 });
            added++;
          }
          if (added) queueListsWrite(state);
          notifyQueue(found.length ? `${t("Lists imported")}: ${added}${left ? ' · ' + t("List limit reached") : ''}` : t("No video links in the clipboard"));
          watchControls();
          return added;
        }
        function queueExportToNotes() {
          let saved = 0, lists = queueAllLists();
          for (const list of lists) {
            const detail = { items: list.items.map(row => ({ url: row.url, title: row.title })), title: list.name, at: Date.now() };
            try { window.dispatchEvent(new CustomEvent('zentral-notes-save-playlist', { detail })); } catch (_) {}
            if (detail.ok) saved++;
          }
          notifyQueue(saved === lists.length && saved ? t("Playlist saved to a note") : t("Open Notes, then save the playlist"));
          return saved;
        }
        function queueAskName(title, value = '') {
          const box = { value };
          return Services.prompt.prompt(window, title, t("Name"), box, null, { value: false }) ? box.value : null;
        }
        // The two menus, as data: { label, run, checked, items } or null for a separator.
        function queueListMenu(ui) {
          const menu = [];
          if (queueRememberOn()) {
            const state = queueListsState();
            for (const list of state.lists) menu.push({ label: `${list.name} (${list.id === state.active ? watchItems.length : list.items.length})`,
              checked: list.id === state.active, run: () => queueListSwitch(list.id) });
            menu.push(null,
              { label: t("New empty list…"), run: () => queueListNew(queueAskName(t("New list"))) },
              { label: t("Rename list…"), run: () => queueListRename(queueAskName(t("Rename list…"), state.lists.find(l => l.id === state.active).name)) });
            if (state.lists.length > 1) menu.push({ label: t("Remove this list"), run: () => {
              if (Services.prompt.confirm(window, t("Remove this list"), state.lists.find(l => l.id === state.active).name)) queueListRemove();
            } });
            menu.push(null);
          }
          if (queueRememberOn()) menu.push({ label: t("Export and import"), items: [
            { label: t("Save each list to a note"), run: () => queueExportToNotes() },
            { label: t("Copy all lists"), run: () => {
              Components.classes['@mozilla.org/widget/clipboardhelper;1'].getService(Components.interfaces.nsIClipboardHelper)
                .copyString(queueListsText());
              notifyQueue(t("Copied"));
            } },
            { label: t("Import lists from the clipboard"), run: () => queueImportLists(queueReadClipboard(), () => queueAskName(t("New list"))) },
          ] });
          menu.push({ label: t("Select by dragging"), checked: ui.selectMode?.() === true, run: () => { ui.selectMode?.(!ui.selectMode()); watchControls(); } });
          const watched = watchItems.filter((entry, i) => entry?.watched && i !== watchIndex).length;
          if (watched) menu.push({ label: `${t("Remove watched")} (${watched})`, run: () => queueRemoveWatched() });
          return menu;
        }
        function queueRowMenu(ui, entry) {
          const picked = ui.selection?.() || [];
          const chosen = picked.includes(entry) ? picked : [entry];
          const indices = () => chosen.map(item => watchItems.indexOf(item)).filter(i => i >= 0);
          const count = chosen.length > 1 ? ` (${chosen.length})` : '';
          const menu = [];
          if (chosen.length === 1) menu.push({ label: t("Play"), run: () => queueJump(watchItems.indexOf(entry)) });
          if (queueRememberOn()) {
            const state = queueListsState();
            const move = state.lists.filter(list => list.id !== state.active)
              .map(list => ({ label: list.name, run: () => queueListMove(chosen, list.id) }));
            if (move.length) move.push(null);
            move.push({ label: t("New list…"), run: () => { const id = queueListNew(queueAskName(t("New list"))); if (id) queueListMove(chosen, id); } });
            menu.push({ label: t("Move to") + count, items: move });
          }
          menu.push({ label: t("Move to top") + count, run: () => queueMoveMany(indices(), 0) },
            { label: t("Move to end") + count, run: () => queueMoveMany(indices(), watchItems.length) }, null,
            { label: t("Remove") + count, run: () => chosen.length === 1 ? queueRemoveEntry(watchItems.indexOf(entry)) : queueRemoveChosen(chosen) });
          return menu;
        }
        // A native menu: it takes no room in the card.
        function queueOpenMenu(model, anchor, event) {
          const host = document.getElementById('mainPopupSet') || document.documentElement;
          const popup = document.createXULElement('menupopup');
          const fill = (parent, rows) => {
            for (const row of rows) {
              if (!row) { parent.appendChild(document.createXULElement('menuseparator')); continue; }
              const node = document.createXULElement(row.items ? 'menu' : 'menuitem');
              node.setAttribute('label', row.label);
              if (row.checked !== undefined) { node.setAttribute('type', 'checkbox'); if (row.checked) node.setAttribute('checked', 'true'); }
              if (row.items) { const sub = document.createXULElement('menupopup'); node.appendChild(sub); fill(sub, row.items); }
              else node.addEventListener('command', () => { try { row.run(); } catch (error) { watchFailed('playlist menu', error); } });
              parent.appendChild(node);
            }
          };
          fill(popup, model);
          popup.addEventListener('popuphidden', e => { if (e.target === popup) popup.remove(); });
          // The Big view's side panel shows on hover, and a menu takes the pointer away from it: hold it open.
          const dock = anchor?.closest?.('.zvp-queue-fullscreen-dock');
          dock?.setAttribute('data-zvp-hold', 'true');
          popup.addEventListener('popuphidden', e => { if (e.target === popup) dock?.removeAttribute('data-zvp-hold'); });
          host.appendChild(popup);
          if (event?.type === 'contextmenu') popup.openPopupAtScreen(event.screenX, event.screenY, true);
          else popup.openPopup(anchor, 'after_start');
        }
        // Writes only on change: an idle repaint touches nothing.
        function queuePaintLists(ui) {
          if (!ui.listButton) return;
          let label = t("Playlist");
          if (queueRememberOn()) {
            const state = queueListsState();
            label = `${state.lists.find(list => list.id === state.active).name} (${watchItems.length})`;
          }
          const picked = ui.selection?.().length || 0;
          label += `${picked ? ` · ☑${picked}` : ui.selectMode?.() ? ' · ☑' : ''} ▾`;
          if (ui.listButton.textContent !== label) ui.listButton.textContent = label;
        }
        // Playlist OFF: the player closes, the sidebar mirrors pages again, and the list waits. Remembered, or the next
        // restart (or the sidebar placing its card) would bring the playlist straight back.
        const QUEUE_PAUSED_KEY = 'zen.workspace.zentral.video_preview.queue_paused';
        let queueParked = null;   // the copy in memory, for when queues are not remembered
        function queuePaused() {
          try { return Services.prefs.getBoolPref(QUEUE_PAUSED_KEY, false) === true; } catch (_) { return false; }
        }
        function queuePausedSet(on) {
          queueIdleCache = null;
          if (!on) queueParked = null;
          try { if (queuePaused() !== on) Services.prefs.setBoolPref(QUEUE_PAUSED_KEY, on); } catch (_) {}
        }
        function queueParkPlaylist() {
          if (!watchCard || !watchItems.length) return false;
          if (queueRememberOn()) queueRememberSave();
          const parked = { items: queueListRows(watchItems), index: watchIndex };
          queuePausedSet(true);
          closeWatch({ preserveRemembered: true });
          queueParked = parked;
          queueIdleCache = null;
          queueRememberPending = false;
          try { refreshCard(); } catch (_) {}
          return true;
        }
        let queueRememberPending = false, queueRememberBusy = false;
        // Another window already shows a queue: this one must not open a second copy of the same list.
        function queueRememberElsewhere() {
          try {
            for (const win of Services.wm.getEnumerator('navigator:browser'))
              if (win !== window && win.ZentralVideoPreview?.hasQueue?.()) return true;
          } catch (_) {}
          return false;
        }
        function queueRememberResume() {
          if (!queueRememberPending || queueRememberBusy || disposed) return false;
          if (typeof queuePaused === 'function' && queuePaused()) return false;
          if (watchCard || queueRememberElsewhere()) { queueRememberPending = false; return false; }
          queueRememberBusy = true;   // `start` mounts the card, which asks again: one run at a time
          let ok = false;
          try { ok = queueRememberRestore(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.queue-restore', error); }
          queueRememberBusy = false;
          if (ok) queueRememberPending = false;
          return ok;
        }
        function queueRememberSchedule() {
          queueRememberPending = queueRememberOn() && !queueRememberElsewhere() && !!queueSavedSnapshot();
          if (!queueRememberPending) return;
          if (queueRememberTimer !== null) clearTimeout(queueRememberTimer);
          queueRememberTimer = setTimeout(() => { queueRememberTimer = null; queueRememberResume(); }, 1200);
        }
        // What the idle card needs to know, parsed once and dropped only when a preference changes (the observers fire
        // on a change and cost nothing otherwise), because the card refreshes far more often than the queue changes.
        let queueIdleCache = null;
        const queueIdleObserver = { observe() { queueIdleCache = null; } };
        function queueIdleInfo() {
          if (queueIdleCache) return queueIdleCache;
          const on = queueRememberOn();
          const saved = on ? queueSavedSnapshot() : null;
          let back = null;
          if (!saved && typeof queueListsNamed === 'function' && queueListsNamed()) back = queueListBack();
          const waiting = saved || back || (typeof queueParked !== 'undefined' ? queueParked : null);
          queueIdleCache = {
            saved: waiting ? { count: waiting.items.length } : null,
            paused: typeof queuePaused === 'function' && queuePaused(),
            history: on ? queueHistoryRead().length : 0,
          };
          return queueIdleCache;
        }
        // The same restore the startup makes, for a press: an explicit ask never waits for the pending flag.
        function queueIdleResume() {
          if (watchCard) return '';
          if (typeof queueListsNamed === 'function' && queueListsNamed() && !queueSavedSnapshot()) {
            const back = queueListBack();
            if (back) return queueListSwitch(back.id) ? '' : t("Player unavailable");
          }
          const parked = typeof queueParked !== 'undefined' ? queueParked : null;
          if (typeof queuePausedSet === 'function') queuePausedSet(false);
          if (parked && !queueRememberOn()) return queueHistoryRestore(parked) ? '' : t("Player unavailable");
          queueRememberPending = true;
          if (queueRememberResume()) return '';
          queueRememberPending = false;
          const saved = queueSavedSnapshot();
          if (!saved) return t("No saved queues yet");
          return queueHistoryRestore(saved) ? '' : t("Player unavailable");
        }
        // The saved copy follows the list, and it is written from ONE place -- the render that every list change already
        // goes through. Doing it at each of the thirteen edits that touch the queue is how one of them ends up missing,
        // and a remember that some edits write and others do not silently restores a queue that never existed.
        //
        // The cost of that choke point would be a preference write per second (the clock poll renders too), so it is
        // gated on the list or active index being DIFFERENT: one small string per render, no write unless something changed. The same
        // "nothing unchanged is written" rule the attributes on this card follow.
        let queueRememberSeen = '';
        function queueRememberSignature() {
          let text = String(watchIndex) + '\u0004';
          for (const entry of watchItems) {
            text += (entry?.url || '') + '\u0000' + String(entry?.title || '') +
              (entry?.watched ? '\u0001' : '') + (entry?.skipped ? '\u0002' : '') +
              (entry?.queueDuration > 0 ? Math.round(entry.queueDuration) : '') + '\u0003';
          }
          return text;
        }
        function queueRememberTouch() {
          const signature = queueRememberSignature();
          if (signature === queueRememberSeen) return false;
          queueRememberSeen = signature;
          if (!watchItems.length) return false;
          try { return queueRememberSave() !== false; } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.queue-save', error); return false; }
        }
        // Restoring produces POSTERS: the same entries, in the same order, with the marks they had, and nothing playing.
        // `{ autoplay: false }` is the whole of that promise -- and `start` still runs everything through the allow-list,
        // so a remembered address that stopped being playable is refused here exactly as it would be from a paste.
        function queueRememberRestore() {
          const saved = queueRememberLoad();
          const items = saved.items;
          if (!items.length || watchCard) return false;   // never replace a queue someone is already watching
          try {
            return !!watchQueue.start(items, {
              autoplay: false, restored: true, startIndex: saved.index,
              source: { noteTitle: t("Remembered queue") },
            });
          } catch (_) { return false; }
        }
        // VQ-6.8: THE KEYBOARD. Space and the left/right arrows were already the card's (play, seek). These are the keys
        // a list needs: ↑ ↓ move a SELECTION that is separate from playback, Enter plays what is selected, Delete removes
        // it, N and P step the queue. The separation is the point -- ↑ ↓ must never start a video just because they moved
        // a highlight, and the selection must not be the playing entry, or reordering would be impossible by keyboard.
        //
        // `queueKeyboardAction` is pure on purpose: the handler that owns the window listener is untestable (it needs the
        // whole document), and this is the one place the mapping lives, so the mapping is what gets tested.
        let queueKeyboardPick = -1;
        // VQ-1.25: the last pointer position seen anywhere in the window, in client coordinates. Null until the owner
        // has moved the pointer once; the rule treats null as "not over the card", which is the safe answer for a window
        // opened with the keyboard.
        let queuePointer = null;
        // VQ-1.17: ONE WINDOW PLAYS. Every window has its own managed player, so two windows could run two queues at
        // once: the same audio twice from two pictures, and no way for the owner to tell which one is "the video".
        //
        // The arbitration is an observer notification, and the payload is deliberately ONE number -- a window id. No
        // address, no title, nothing about what is playing crosses the boundary: the other windows only need to know
        // that SOMETHING started, because their job is to go quiet, not to describe it.
        //
        // A window that receives another window's start releases its player and KEEPS its list. Clearing the queue
        // would answer "another window is playing" by throwing away the queue this one was in the middle of, which is
        // the opposite of what the message means.
        const QUEUE_SINGLE_WINDOW_PREF = 'zen.workspace.zentral.video_preview.single_window_playback';
        const QUEUE_PLAYBACK_TOPIC = 'zentral-media-player-start';
        let queueWindowId = 0;
        function zentralWindowId() {
          // A window id only has to be unique per session, and `Date.now()` alone collides between two windows opened
          // in the same millisecond. The counter is what makes the second one different.
          if (!queueWindowId) {
            queueWindowId = Date.now() % 100000000 + (zentralWindowId.counter = (zentralWindowId.counter || 0) + 1);
          }
          return queueWindowId;
        }
        function singleWindowPlayback(readPref) {
          const read = typeof readPref === 'function' ? readPref : (key, fallback) => {
            try { return Services.prefs.getBoolPref(key, fallback); } catch (_) { return fallback; }
          };
          return read(QUEUE_SINGLE_WINDOW_PREF, true) !== false;
        }
        // Pure: "is this notification another window starting to play?" -- ours comes back to us through the same
        // observer service, and a payload that is not an id is not evidence of anything, so both are refused.
        function queueOtherWindowStarted(subject) {
          const raw = subject?.data;
          if (typeof raw !== 'string' || !raw) return false;
          let payload = null;
          try { payload = JSON.parse(raw); } catch (_) { return false; }
          const id = Number(payload?.window);
          if (!Number.isFinite(id) || id <= 0) return false;
          return id !== zentralWindowId();
        }
        function queuePublishPlayback() {
          try {
            Services.obs.notifyObservers(null, QUEUE_PLAYBACK_TOPIC, JSON.stringify({ window: zentralWindowId() }));
            return true;
          } catch (_) { return false; }
        }
        // The behaviour, with its three effects passed in so this is testable without a window: releasing the player,
        // keeping the list, and saying why. `isLive` is asked FIRST: "Paused: another window started playing" over a
        // player that was never playing is a sentence about nothing.
        function queuePauseForOtherWindow(ctx) {
          if (!ctx?.isLive?.()) return false;
          try { ctx.unload?.(); } catch (_) {}
          try { ctx.notice?.(t("Paused: another window started playing")); } catch (_) {}
          return true;
        }
        const queueOtherWindowObserver = {
          observe: (subject, topic) => {
            if (topic !== QUEUE_PLAYBACK_TOPIC) return;
            if (!singleWindowPlayback()) return;          // off means the old behaviour, silently
            if (!queueOtherWindowStarted(subject)) return;
            queuePauseForOtherWindow({
              isLive: () => !!(watchCard && watchBrowser),
              unload: () => unloadWatch(),
              notice: (text) => { try { watchControls(text); } catch (_) {} },
            });
          },
        };
        // VQ-6.8b: TYPING WINS, EVERYWHERE. The card has a capture-phase key listener on the window, so it sees every
        // key in the browser before anything else does. That is only safe if it can answer "is this keystroke someone
        // typing?" correctly, and the older answer could not:
        //
        //   - `event.target` is the HOST of a shadow tree, not the field inside it. Zen's own editors and several panel
        //     controls are shadow-mounted, so their inputs looked like a plain div and the arrows were eaten;
        //   - an IME composition (any language that offers candidate windows) must keep its keys, or the candidate
        //     window closes on the first arrow.
        //
        // The real target is the first node on `composedPath()` that is an element, because that list crosses shadow
        // boundaries by definition. Everything else -- the field types, the range exception, contentEditable -- is the
        // same rule as before, kept in one place so the two cannot disagree.
        function queueKeyTarget(event) {
          try {
            const path = event?.composedPath?.();
            if (Array.isArray(path)) {
              for (const node of path) {
                if (!node || node === window || node === document) continue;
                if (node.nodeType === 1) return node;
              }
            }
          } catch (_) {}
          return event?.target || null;
        }
        function queueIsTyping(event) {
          if (!event) return false;
          // An IME composition is typing whatever the target is.
          if (event.isComposing === true || event.keyCode === 229) return true;
          const node = queueKeyTarget(event);
          if (!node) return false;
          try {
            if (node.isContentEditable) return true;
            const tag = node.localName;
            if (tag === 'textarea' || tag === 'select') return true;
            if (tag === 'input') {
              // A range keeps its own arrow keys by design; it is a control, not a text field.
              return (node.type || 'text') !== 'range';
            }
            return !!node.closest?.('textarea,select,input,[contenteditable],[role="textbox"],[role="combobox"]');
          } catch (_) { return false; }
        }
        function queueKeyboardSelection() {
          if (!watchItems.length) return -1;
          // The reorder pick is an ENTRY (that is what `queueView.setEditing` stores), so it is found, not trusted as a
          // number. A pick that is no longer in the queue has no selection -- guessing its position would act on a
          // different video than the one the owner can see.
          if (queueView?.editing) return watchItems.indexOf(queueView.pick);
          if (queueKeyboardPick >= 0) return Math.min(queueKeyboardPick, watchItems.length - 1);
          return Math.max(0, watchIndex);
        }
        function queueKeyboardAction(key) {
          const at = queueKeyboardSelection();
          if (key === 'ArrowUp' || key === 'ArrowDown') {
            if (at < 0) return null;
            const to = Math.max(0, Math.min(at + (key === 'ArrowUp' ? -1 : 1), watchItems.length - 1));
            if (to === at) return null;         // nothing moved: do not claim the key
            // Reordering already has a selection, and it is an ENTRY, not a number -- the list shows it, the arrows
            // move it, and a change to the queue cannot leave it pointing at a neighbour. The keyboard drives that one.
            if (queueView?.editing) queueView.pick = watchItems[to];
            else queueKeyboardPick = to;
            return `select:${to}`;
          }
          if (at < 0) return null;
          if (key === 'Enter') return `play:${at}`;
          if (key === 'Delete') return `remove:${at}`;
          if (key === 'n' || key === 'N') return 'next';
          if (key === 'p' || key === 'P') return 'previous';
          return null;
        }
        // The handler's half. One switch, so a key that is claimed here is also performed here -- a mapping whose caller
        // re-implements the cases is how "the key does nothing" bugs happen.
        function queueRunKeyboardAction(action) {
          if (!action) return false;
          const [verb, raw] = action.split(':');
          const at = raw == null ? -1 : Number(raw);
          if (verb === 'select') {
            // Selecting is a VIEW change: the list is re-rendered to show where the selection is. It never plays.
            listRevision++;
            watchControls();
            playQueue?.refresh?.();
            return true;
          }
          if (verb === 'play') return queueJump(at);
          if (verb === 'remove') return queueRemoveEntry(at);
          if (verb === 'next') return queueView.next();
          if (verb === 'previous') return queueView.previous();
          return false;
        }
        // VQ-6.7: TITLES LEARNED WHILE PLAYING. A queue built from bare links has no titles: `entryTitle` gives each one
        // a placeholder ("YouTube video 3"). The actor's clock already knows what is playing, and the embed's own state
        // carries the label the media element has, so the placeholder can be replaced by the real title while the video
        // runs -- once, on the entry that is playing, and only if what is there is a placeholder.
        //
        // Three refusals matter as much as the replacement:
        //   - a real title is never overwritten (the owner may have typed it, or it came from the note);
        //   - the same title again is not a change, because this runs on a clock-driven poll and a repaint per read would
        //     be a repaint four times a minute for nothing;
        //   - a bare site name is refused: "YouTube" is the document title of a page shell, not the name of a video.
        const QUEUE_PLACEHOLDER_TITLE = /^(YouTube video|YouTube|Twitch channel|Twitch video)\b/;
        function queueIsPlaceholderTitle(title) {
          const text = String(title ?? '').trim();
          return !!text && QUEUE_PLACEHOLDER_TITLE.test(text);
        }
        function queueLearnTitle(index, title) {
          const entry = watchItems[index];
          if (!entry) return false;
          const clean = String(title ?? '').replace(/\s+/g, ' ').trim().slice(0, 160);
          // "YouTube video 3" is a placeholder; "YouTube" alone is a page shell. Never learn the second.
          if (!clean || clean.length < 3 || !queueIsPlaceholderTitle(entry.title)) return false;
          if (/^(YouTube|Twitch)$/i.test(clean)) return false;
          if (clean === entry.title) return false;
          entry.title = clean;
          entry.placeholder = false;
          listRevision++;
          try { watchControls(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.paint', error); }
          return true;
        }
        // VQ-6.6: THE TITLE FILTER. A queue longer than a dozen entries is a list you scroll, not one you read, so above
        // twelve the list offers a text box. It is a VIEW, like VQ-6.2's hide-watched toggle: it never reorders, never
        // renumbers, never touches what is playing, and every option keeps its real queue index.
        //
        // Matching is folded, not lowered: `toLowerCase()` does not make "Zażółć" match "zazolc", and a phone or a
        // borrowed keyboard types the second one. The fold maps the Latin accent set this tree actually sees (the
        // Slavic and Western European diacritics) to its base letters.
        const QUEUE_FILTER_MIN = 12;
        const QUEUE_FILTER_FOLD = {
          'ą':'a','ć':'c','ę':'e','ł':'l','ń':'n','ó':'o','ś':'s','ź':'z','ż':'z',
          'á':'a','à':'a','â':'a','ä':'a','ã':'a','å':'a','é':'e','è':'e','ê':'e','ë':'e',
          'í':'i','ì':'i','î':'i','ï':'i','ó':'o','ò':'o','ô':'o','ö':'o','õ':'o','ø':'o',
          'ú':'u','ù':'u','û':'u','ü':'u','ý':'y','ÿ':'y','ç':'c','ñ':'n','š':'s','č':'c',
          'ř':'r','ě':'e','ů':'u','ž':'z','ý':'y','ß':'ss','æ':'ae','œ':'oe',
        };
        let queueFilterText = '';
        function queueFold(value) {
          return String(value ?? '').toLowerCase().replace(/[^\u0000-\u007f]/g, (ch) => QUEUE_FILTER_FOLD[ch] ?? ch);
        }
        function queueFilterMatches(title, query) {
          const needle = queueFold(query).trim();
          if (!needle) return true;
          return queueFold(title).includes(needle);
        }
        function queueFilterValue() {
          return queueFilterText;
        }
        function queueFilterShown() {
          // The box exists when the list is long enough to need it. A filter that is already narrowing a shrinking list
          // stays on screen until it is cleared, or the list would visibly "forget" what the owner typed.
          return watchItems.length > QUEUE_FILTER_MIN || !!queueFilterText;
        }
        function queueSetFilter(text) {
          const next = String(text ?? '');
          if (next === queueFilterText) return queueFilterText;
          queueFilterText = next;
          listRevision++;
          try { watchControls(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.paint', error); }
          return queueFilterText;
        }
        // VQ-6.11: COPY THE QUEUE. Two formats, one pure pair of formatters and one write: Markdown for a chat or a
        // note, bare URLs for whatever only accepts links. Nothing here reaches the network, keeps a copy of the queue
        // anywhere, or touches playback -- a copy that paused the video would be a worse feature than no copy.
        function queueEntryUrl(entry) {
          const url = entry && (entry.url || entry.src);
          return typeof url === 'string' && /^https?:\/\//i.test(url) ? url : '';
        }
        // N28: DeArrow's community titles, off by default. Only the DISPLAY changes: the stored title stays, so switching it
        // off brings YouTube's titles back. The request carries 4 characters of a hash, so the server cannot tell which
        // video is meant.
        const DEARROW_KEY = 'zen.workspace.zentral.video_preview.dearrow';
        const DEARROW_CACHE_KEY = 'zen.workspace.zentral.video_preview.dearrow_titles';
        let deArrowOn = null, deArrowMap = null, deArrowBusy = false;
        function queueDeArrowOn() {
          if (deArrowOn === null) {
            try { deArrowOn = Services.prefs.getBoolPref(DEARROW_KEY, false) === true; } catch (_) { deArrowOn = false; }
          }
          return deArrowOn;
        }
        function queueDeArrowMap() {
          if (deArrowMap) return deArrowMap;
          deArrowMap = new Map();
          try {
            for (const [id, title] of JSON.parse(Services.prefs.getStringPref(DEARROW_CACHE_KEY, '') || '[]')) {
              if (typeof id === 'string' && typeof title === 'string') deArrowMap.set(id, title);
            }
          } catch (_) {}   // a cache: fetched again
          return deArrowMap;
        }
        function queueDeArrowTitle(entry) {
          if (!queueDeArrowOn()) return '';
          const key = canonicalMediaKey(entry?.url);
          return key?.startsWith('yt:') ? queueDeArrowMap().get(key.slice(3)) || '' : '';
        }
        // The extension's own rule: locked beats votes, downvoted ones are out, and a winning "original" changes nothing.
        function queueDeArrowPick(titles) {
          const best = (Array.isArray(titles) ? titles : []).filter(x => x && (x.locked || x.votes >= 0) && typeof x.title === 'string')
            .sort((a, b) => (b.locked === true) - (a.locked === true) || b.votes - a.votes)[0];
          // ">" only marks a word whose capitals are to be kept.
          return !best || best.original ? '' : best.title.replace(/(^|\s)>(?=\S)/g, '$1').trim().slice(0, 200);
        }
        async function queueFetchDeArrow() {
          if (!queueDeArrowOn() || deArrowBusy) return 0;
          deArrowBusy = true;
          let found = 0;
          try {
            const map = queueDeArrowMap();
            const ids = [...new Set(watchItems.map(entry => canonicalMediaKey(entry?.url)).filter(key => key?.startsWith('yt:')).map(key => key.slice(3)))]
              .filter(id => !map.has(id)).slice(0, 100);
            for (const id of ids) {
              if (disposed || !queueDeArrowOn()) break;
              const digest = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(id));
              const prefix = [...new Uint8Array(digest)].slice(0, 2).map(b => b.toString(16).padStart(2, '0')).join('');
              const response = await window.fetch(`https://sponsor.ajay.app/api/branding/${prefix}?fetchAll=true`,
                { credentials: 'omit', referrerPolicy: 'no-referrer', signal: window.AbortSignal.timeout(8000) });
              if (!response.ok && response.status !== 404) break;   // the service is unwell: stop asking
              const title = response.ok ? queueDeArrowPick((await response.json())?.[id]?.titles) : '';
              map.set(id, title);
              if (title) found++;
            }
            try {
              Services.prefs.setStringPref(DEARROW_CACHE_KEY, JSON.stringify([...map].filter(row => row[1]).slice(-300)));
            } catch (_) {}
          } catch (error) { watchFailed('DeArrow', error); }
          finally { deArrowBusy = false; }
          if (found) { listRevision++; watchControls(); }
          return found;
        }
        function onDeArrowPref() {
          deArrowOn = null; listRevision++;
          watchControls();
          if (queueDeArrowOn()) queueFetchDeArrow();
        }
        function queueEntryTitle(entry) {
          if (typeof queueDeArrowTitle === 'function') {
            const better = queueDeArrowTitle(entry);
            if (better) return better;
          }
          const title = String(entry && entry.title || '').replace(/\s+/g, ' ').trim();
          return title || t("Untitled");
        }
        function queueCopyText(format) {
          const lines = [];
          for (let i = 0; i < watchItems.length; i++) {
            const entry = watchItems[i];
            if (!entry) continue;
            const url = queueEntryUrl(entry);
            const title = queueEntryTitle(entry);
            if (format === 'urls') { if (url) lines.push(url); continue; }
            // Markdown: brackets and backslashes in the title are escaped, or "[live]" closes the link text early.
            const label = title.replace(/([\\\[\]])/g, '\\$1');
            lines.push(url ? `${lines.length + 1}. [${label}](${url})` : `${lines.length + 1}. ${label}`);
          }
          return lines.join('\n');
        }
        function queueCopyToClipboard(text) {
          if (!text) return false;
          try {
            Components.classes["@mozilla.org/widget/clipboardhelper;1"]
              .getService(Components.interfaces.nsIClipboardHelper).copyString(text);
            return true;
          } catch (_) { return false; }
        }
        function queueCopy(format) {
          const text = queueCopyText(format);
          const count = text ? text.split('\n').length : 0;
          const ok = queueCopyToClipboard(text);
          // The notice is the whole feedback: a small icon cannot change shape to say "copied" without lying about it.
          try {
            notifyQueue(ok ? t("Copied to the clipboard") : t("Could not copy the queue"));
          } catch (_) {}
          return ok ? count : 0;
        }
        // VQ-11.4: construct only canonical VOD links; channel/clip and unknown clocks have no safe timestamp.
        function queueCurrentTimeURL(raw, time, short) {
          if (!Number.isFinite(time) || time < 0 || !Number.isSafeInteger(Math.floor(time))) return '';
          const key = canonicalMediaKey(raw), seconds = Math.floor(time);
          if (key?.startsWith('yt:')) {
            const id = key.slice(3);
            return short ? `https://youtu.be/${id}?t=${seconds}` :
              `https://www.youtube.com/watch?v=${id}&t=${seconds}`;
          }
          if (key?.startsWith('tw:v:')) {
            const hours = Math.floor(seconds / 3600), minutes = Math.floor(seconds % 3600 / 60);
            return `https://www.twitch.tv/videos/${key.slice(5)}?t=${hours}h${minutes}m${seconds % 60}s`;
          }
          return '';
        }
        function queueCopyCurrentTime() {
          let short = true;
          try { short = Services.prefs.getBoolPref('zen.workspace.zentral.video_preview.queue_copy_short_link', true); } catch (_) {}
          const safeClock = watchBrowser && watchMedia && !watchState.live && !watchState.adShowing && !watchDiverged();
          const url = safeClock ? queueCurrentTimeURL(watchItems[watchIndex]?.url, watchState.time, short) : '';
          const ok = !!url && queueCopyToClipboard(url);
          try { notifyQueue(ok ? t("Copied to the clipboard") : t("Could not copy the current time")); } catch (_) {}
          return ok;
        }
        // OWNER (2026-12-12): "open the current moment of the video in a new tab; when it opened successfully, delete the item
        // from the queue". A real click only (a tab is something the owner asked for). Live streams, ads and a diverged
        // player have no safe clock, so those open the entry's own link. The entry leaves the queue ONLY after the tab
        // exists, and through queueRemoveEntry, so the player is stopped and the usual 5 s undo still applies.
        function queueOpenCurrentInTab(event) {
          if (event?.isTrusted !== true) return false;
          const index = watchIndex, entry = watchItems[index];
          if (!entry?.url) return false;
          const safeClock = watchBrowser && watchMedia && !watchState.live && !watchState.adShowing && !watchDiverged();
          const target = (safeClock ? queueCurrentTimeURL(entry.url, watchState.time, false) : '') || entry.url;
          let href = '';
          try {
            const parsed = new URL(target);
            if (parsed.protocol === 'https:' || parsed.protocol === 'http:') href = parsed.href;
          } catch (_) {}
          let tab = null;
          if (href) {
            try {
              let principal = null;
              try { principal = Services?.scriptSecurityManager?.getSystemPrincipal?.() || null; } catch (_) {}
              // loadOneTab opens AND selects the tab (inBackground:false); nothing else is woken or reloaded.
              tab = window.gBrowser.loadOneTab(href, principal ? { triggeringPrincipal: principal, inBackground: false } : { inBackground: false });
            } catch (error) { tab = null; watchFailed('could not open the video in a new tab', error); }
          }
          if (!tab) {
            try { notifyQueue(t("Could not open the video in a new tab")); } catch (_) {}
            return false;
          }
          // E03: the owner may keep the entry. The player is then let go (its position is saved), or both would play.
          let keep = false;
          try { keep = Services.prefs.getBoolPref('zen.workspace.zentral.video_preview.queue_keep_after_open', false) === true; } catch (_) {}
          if (keep) {
            if (watchBrowser && watchItems[watchIndex] === entry) unloadWatch();
            return true;
          }
          // The queue can change while the tab opens: take out the SAME entry wherever it is now.
          const at = watchItems[index] === entry ? index : watchItems.indexOf(entry);
          if (at >= 0) queueRemoveEntry(at);
          return true;
        }
        // VQ-6.10: THE SLEEP TIMER. One one-shot timeout, never an interval, and never two at once: each change arms the
        // new deadline and cancels the old id first. `off -> item -> 15 -> 30 -> 60 -> off` is the whole control, because
        // five buttons on a 175 px sidebar would cost more room than the feature is worth. "item" means "stop when the
        // current entry ends", which the end-of-video path checks before it advances (see queueSleepAllowsAdvance).
        const QUEUE_SLEEP_ORDER = ['off', 'item', 15, 30, 60];
        let queueSleepMode = 'off', queueSleepTimer = null;
        // VQ-6.13: the one-shot that restores a remembered queue; cleared by destroy so a closing window leaves nothing.
        let queueRememberTimer = null;
        function queueSleepState() {
          return queueSleepMode;
        }
        function queueSleepCancel(silent = true) {
          if (queueSleepTimer != null) { try { clearTimeout(queueSleepTimer); } catch (_) {} }
          queueSleepTimer = null;
          const was = queueSleepMode;
          queueSleepMode = 'off';
          if (!silent && was !== 'off') { try { notifyQueue(t("Sleep timer cancelled")); } catch (_) {} }
          try { watchControls(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.paint', error); }
          return was;
        }
        function queueSleepFire() {
          queueSleepTimer = null;
          queueSleepMode = 'off';
          try { unloadWatch(); } catch (_) {}
          try { notifyQueue(t("Sleep timer: player stopped")); } catch (_) {}
          try { watchControls(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.paint', error); }
          return true;
        }
        function queueSleepArm(minutes) {
          if (queueSleepTimer != null) { try { clearTimeout(queueSleepTimer); } catch (_) {} }
          queueSleepTimer = null;
          if (!Number.isFinite(minutes) || minutes <= 0) return false;
          queueSleepTimer = setTimeout(queueSleepFire, minutes * 60 * 1000);
          return true;
        }
        function queueSleepCycle() {
          const at = QUEUE_SLEEP_ORDER.indexOf(queueSleepMode);
          // The cycle is cyclic, so "off -> item" must ARRIVE at 'item' -- assigning 'off' to 'off' would make the button
          // do nothing visible and arm no clock.
          queueSleepMode = QUEUE_SLEEP_ORDER[(at < 0 ? 0 : at + 1) % QUEUE_SLEEP_ORDER.length];
          // `item` and the minute values are both "a deadline"; only the minute values need a clock. `item` is checked
          // by the end-of-video path, which is already running.
          if (queueSleepMode === 'off') queueSleepCancel();
          else if (queueSleepMode === 'item') { if (queueSleepTimer != null) { try { clearTimeout(queueSleepTimer); } catch (_) {} } queueSleepTimer = null; }
          else queueSleepArm(queueSleepMode);
          try { watchControls(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.paint', error); }
          listRevision++;
          return queueSleepMode;
        }
        function queueSleepLabel() {
          const mode = queueSleepMode;
          if (mode === 'item') return t("Sleep timer: stop after this item");
          if (Number.isFinite(mode)) return `${t("Sleep timer")}: ${mode} min`;
          return t("Sleep timer off");
        }
        function queueSleepGlyph() {
          return queueSleepMode === 'off' ? '☾' : '☾·';
        }
        // The end-of-video path asks this BEFORE it advances: "stop after this item" is a stop, not a pause between two.
        function queueSleepAllowsAdvance() {
          if (queueSleepMode !== 'item') return true;
          queueSleepMode = 'off';
          try { unloadWatch(); } catch (_) {}
          try { notifyQueue(t("Sleep timer: player stopped")); } catch (_) {}
          try { watchControls(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.paint', error); }
          return false;
        }
        // VQ-6.9: REPEAT. One state, one icon, three values -- off -> all -> one -> off -- because a separate checkbox per
        // mode is how "repeat one" ends up meaning "repeat all" after a queue edit. The end-of-video path asks this
        // function what to open next, so the mode cannot disagree with what actually played.
        let watchRepeat = 'off';
        try {
          const kept = Services.prefs.getStringPref('zen.workspace.zentral.video_preview.queue_repeat', 'off');
          if (kept === 'all' || kept === 'one') watchRepeat = kept;
        } catch (_) {}
        const QUEUE_REPEAT_ORDER = ['off', 'all', 'one'];
        function queueRepeatNext() {
          if (watchItems[watchIndex + 1]) return watchIndex + 1;
          // At the end: `all` wraps, `one` replays the same entry, `off` has nothing (the caller ends the queue).
          if (watchRepeat === 'all' && watchItems.length) return 0;
          if (watchRepeat === 'one') return watchIndex;
          return null;
        }
        function queueRepeatCycle() {
          const at = QUEUE_REPEAT_ORDER.indexOf(watchRepeat);
          watchRepeat = QUEUE_REPEAT_ORDER[(at < 0 ? 0 : at + 1) % QUEUE_REPEAT_ORDER.length];
          try { Services.prefs.setStringPref('zen.workspace.zentral.video_preview.queue_repeat', watchRepeat); } catch (_) {}
          // `one` must replay without pretending to be a different entry: the counter only moves when it is not 'one'.
          try { watchControls(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.paint', error); }
          listRevision++;
          return watchRepeat;
        }
        function queueRepeatGlyph() {
          return watchRepeat === 'one' ? '⟲¹' : watchRepeat === 'all' ? '⟲∞' : '⟲';
        }
        function queueRepeatLabel() {
          return watchRepeat === 'one' ? t("Repeat this item")
            : watchRepeat === 'all' ? t("Repeat the queue") : t("Repeat off");
        }
        // VQ-6.12: WHAT FOLLOWS, on the line the card already uses for where you are. The collapsed list is not a place
        // the owner sees while a video plays, and "1 / 7" alone does not say what "next" will open. One line, truncated
        // by CSS (a title is 160 characters at most), and nothing at all on the last item or in an empty queue.
        function queueNextLine() {
          const next = watchItems[watchIndex + 1];
          return next ? `⏭ ${next.title}` : '';
        }
        // VQ-1.15: the places this queue has been, newest last. Reset with the queue, never with the entry.
        let watchHistory = [];
        // Opening an entry FROM HISTORY must not push that entry back on the stack, or Previous would bounce between
        // two videos for ever (5 → 1 → 5 → 1). `queuePrevious` pops first; this is the "come back here" half.
        function playWatchHistory(index) {
          const here = watchIndex;
          const ok = playWatch(index);
          if (ok) watchIndex = index;
          // The entry we came FROM becomes the next history step, so Previous walks the path back and forth sensibly:
          // from 1 back to 5 is a forward step the owner asked for, and it is remembered like any other jump.
          watchHistory = pushHistory(watchHistory, here);
          return ok;
        }
        // VQ-1.16: the ends of the queue are stated, not silent. Next on the last item used to return false and do
        // nothing that the owner could see.
        function queueNext() {
          if (watchItems[watchIndex + 1]) return playWatch(watchIndex + 1);
          notifyQueue(t("last item"));
          return false;
        }
        function queuePrevious() {
          // VQ-1.15: the place you were, if you jumped; the array neighbour when you did not.
          const back = popHistory(watchHistory);
          if (!back.fallback) {
            watchHistory = back.stack;
            if (watchItems[back.entry]) {
              const to = back.entry;
              // `playWatch` would push the current entry on the way out; this IS the way out, so it is direct.
              return playWatchHistory(to);
            }
          }
          if (watchIndex > 0) return playWatch(watchIndex - 1);
          notifyQueue(t("first item"));
          return false;
        }
        // VQ-6.3: DRAG TO REORDER. ↑ ↓ stay: a drag is the shortcut for what they already do, and a list you can only
        // drag is a list you cannot use with a keyboard.
        //
        // The arithmetic is the part that goes wrong, so it is one pure function. A drop computes the slot the entry
        // should occupy in the list WITHOUT it, which is the only form with no off-by-one: after removing the entry,
        // every index past `from` has moved down one, so "below row 1" while dragging upward is slot 2, and "below row
        // 2" while dragging downward is slot 2 as well -- the same number for the same intention.
        //
        // A drop never starts playback, and the playing entry keeps its player: `queueReorder` tracks it by IDENTITY,
        // exactly like `queueMove` and `queuePlayNext`, because a bare index would move the player onto another video.
        function queueDropIndex({ from, over, after } = {}) {
          const count = watchItems.length;
          if (!(from >= 0 && from < count) || !(over >= 0 && over < count)) return null;
          if (from === over) return null;                 // onto itself, top or bottom half, is not a move
          // In the list WITHOUT the dragged entry, `over`'s own slot shifts by one when it sat after `from`.
          const slot = over - (over > from ? 1 : 0) + (after ? 1 : 0);
          return slot === from ? null : slot;
        }
        function queueReorder(from, slot) {
          if (!(from >= 0 && from < watchItems.length)) return false;
          if (!(slot >= 0 && slot < watchItems.length)) return false;
          if (slot === from) return false;                // the drop changed nothing: no render, no undo invalidation
          // VQ-2.9b: a hand move makes the order the owner's, and a pending undo no longer describes this queue.
          queueOrderTouched = true; queueUndo = null; queueDropShuffleUndo();
          const entry = watchItems[from];
          const playing = watchItems[watchIndex];
          watchItems.splice(from, 1);
          watchItems.splice(slot, 0, entry);
          watchIndex = Math.max(0, watchItems.indexOf(playing));
          // In reorder mode the pick IS the selection the list and the keyboard share, so it follows the entry it was
          // pointing at rather than staying on a slot that now holds a different video.
          if (queueView?.editing) queueView.pick = entry;
          listRevision++;
          try { watchControls(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.paint', error); }
          try { playQueue?.refresh(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.playlist-refresh', error); }
          return true;
        }
        function queueJump(index) {
          if (!watchItems[index]) return false;
          queueUndo = null;
          // Same rule as the sidebar list: in reorder mode a pick only selects.
          if (queueView.editing) {
            queueView.pick = index;
            playQueue?.refresh();
            return true;
          }
          // VQ-1.15: a jump records where the owner was, so Previous comes back here rather than to the array neighbour.
          if (index === watchIndex) return playWatch(index);
          const here = watchIndex;
          if (watchCard && watchItems.length) watchHistory = pushHistory(watchHistory, here);
          return playWatch(index);
        }
        // Several rows at once: `gap` is the insertion point in the CURRENT queue (0 = before the first entry, length =
        // after the last). The moved entries keep their order, and the playing one keeps playing.
        function queueMoveMany(indices, gap) {
          const count = watchItems.length;
          const chosen = [...new Set(indices)].filter(i => Number.isInteger(i) && i >= 0 && i < count).sort((a, b) => a - b);
          if (!chosen.length || !(gap >= 0 && gap <= count)) return false;
          const moving = chosen.map(i => watchItems[i]);
          const rest = watchItems.filter(entry => !moving.includes(entry));
          const at = gap - chosen.filter(i => i < gap).length;
          const next = [...rest.slice(0, at), ...moving, ...rest.slice(at)];
          if (next.every((entry, i) => entry === watchItems[i])) return false;
          queueOrderTouched = true; queueUndo = null; queueDropShuffleUndo();
          const playing = watchItems[watchIndex];
          watchItems.splice(0, count, ...next);
          watchIndex = Math.max(0, watchItems.indexOf(playing));
          listRevision++;
          try { watchControls(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.paint', error); }
          try { playQueue?.refresh(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.playlist-refresh', error); }
          return true;
        }
        // Picking and dragging rows. Plain drag moves (the whole selection, if the row is part of it); Shift selects a
        // range, Ctrl toggles one, and a drag with either, or in Select mode, sweeps over rows. Entries are remembered,
        // never indices: the queue can advance or be edited while the pointer is down.
        function mountQueuePicking(ui, { rowAt, rows, play }) {
          const box = ui.removeRows;
          const picked = new Set();
          let drag = null, anchor = null, selectMode = false;
          const entryAt = node => watchItems[Number(node?.dataset?.zvpIndex)];
          const range = (a, b) => {
            const from = watchItems.indexOf(a), to = watchItems.indexOf(b);
            if (from < 0 || to < 0) return [];
            return queueVisibleIndices().filter(i => i >= Math.min(from, to) && i <= Math.max(from, to)).map(i => watchItems[i]);
          };
          const paint = () => {
            for (const entry of picked) if (!watchItems.includes(entry)) picked.delete(entry);
            for (const node of rows()) {
              const entry = entryAt(node), moving = drag?.kind === 'move' && drag.active;
              setFlag(node, 'data-zvp-selected', picked.has(entry) ? 'true' : null);
              setFlag(node, 'data-zvp-drag-source', moving && drag.moving.includes(entry) ? 'true' : null);
              setFlag(node, 'data-zvp-drop-before', moving && entry === drag.over && !drag.after ? 'true' : null);
              setFlag(node, 'data-zvp-drop-after', moving && entry === drag.over && drag.after ? 'true' : null);
            }
            // Written only when different: an idle repaint must not touch the DOM.
            setIfChanged(ui.selectToggle, 'aria-pressed', String(selectMode));
            const count = picked.size ? String(picked.size) : '';
            if (ui.pickCount && ui.pickCount.textContent !== count) ui.pickCount.textContent = count;
            ui.onPick?.();
          };
          const clear = () => { picked.clear(); selectMode = false; drag = null; paint(); };
          ui.selectToggle?.addEventListener('click', () => {
            selectMode = !selectMode;
            if (!selectMode) picked.clear();
            paint();
          });
          box.addEventListener('pointerdown', (event) => {
            // Left button, on the row itself: the ✕ and ⤒ are presses, not the start of a drag.
            if (event.button !== 0 || event.pointerType === 'touch') return;
            const line = event.target?.closest?.('.zvp-queue-remove-line');
            if (!line || event.target.closest('button')) return;
            const entry = entryAt(line);
            if (!entry) return;
            const ctrl = !!(event.ctrlKey || event.metaKey), shift = !!event.shiftKey;
            const sweep = shift || ctrl || (selectMode && !picked.has(entry));
            if (sweep) {
              drag = { kind: 'sweep', entry, start: shift && watchItems.includes(anchor) ? anchor : entry, shift,
                base: new Set(ctrl || selectMode ? picked : []), active: false, y0: event.clientY };
            } else {
              const moving = picked.has(entry) ? watchItems.filter(item => picked.has(item)) : [entry];
              drag = { kind: 'move', entry, moving, over: null, after: false, active: false, y0: event.clientY };
            }
            event.preventDefault?.();
            try { box.setPointerCapture?.(event.pointerId); box.focus?.({ preventScroll: true }); } catch (_) {}
          });
          box.addEventListener('pointermove', (event) => {
            if (!drag) return;
            // A few pixels of travel before this becomes a drag, or a sloppy click reorders the queue.
            if (!drag.active && Math.abs(event.clientY - drag.y0) < 4) return;
            drag.active = true;
            queueScrollToward(box, event.clientY);
            const hit = rowAt(event.clientX, event.clientY);
            const over = hit ? entryAt(hit.line) : null;
            if (drag.kind === 'sweep') {
              if (over) {
                picked.clear();
                for (const item of [...drag.base, ...range(drag.start, over)]) picked.add(item);
              }
            } else {
              drag.over = over;
              drag.after = hit ? event.clientY > hit.rect.top + hit.rect.height / 2 : false;
            }
            paint();
          });
          const end = (event, commit) => {
            if (!drag) return;
            const done = drag;
            drag = null;
            try { box.releasePointerCapture?.(event.pointerId); } catch (_) {}
            if (commit && done.kind === 'sweep') {
              if (!done.active) {
                if (done.shift) {
                  picked.clear();
                  for (const item of [...done.base, ...range(done.start, done.entry)]) picked.add(item);
                } else if (picked.has(done.entry)) picked.delete(done.entry);
                else picked.add(done.entry);
              }
              if (!done.shift) anchor = done.entry;
            } else if (commit && !done.active) {
              // In Select mode a click on a selected row deselects just that one; otherwise it drops the selection.
              if (selectMode) picked.delete(done.entry);
              else picked.clear();
              anchor = done.entry;
            } else if (commit && done.over) {
              const indices = done.moving.map(item => watchItems.indexOf(item)).filter(i => i >= 0);
              const over = watchItems.indexOf(done.over);
              let moved = false;
              if (indices.length === 1) {
                const slot = queueDropIndex({ from: indices[0], over, after: done.after });
                if (slot !== null) moved = queueReorder(indices[0], slot);
              } else if (over >= 0) moved = queueMoveMany(indices, over + (done.after ? 1 : 0));
              // Select mode is one-shot: one group move, then dragging means moving again.
              if (moved && selectMode) { selectMode = false; picked.clear(); }
            }
            paint();
          };
          box.addEventListener('pointerup', (event) => end(event, true));
          box.addEventListener('pointercancel', (event) => end(event, false));
          // The pointer is captured by the list, so the event target is not the row: ask which row is under the pointer.
          box.addEventListener('dblclick', (event) => {
            if (selectMode || event.shiftKey || event.ctrlKey || event.metaKey || event.target?.closest?.('button')) return;
            const entry = entryAt(rowAt(event.clientX, event.clientY)?.line);
            if (!entry) return;
            event.stopPropagation?.();
            play?.(watchItems.indexOf(entry));
          });
          box.addEventListener('keydown', (event) => {
            if (event.key !== 'Escape') return;
            if (drag) { end(event, false); return; }
            if (picked.size || selectMode) { event.stopPropagation?.(); clear(); }
          });
          box.tabIndex = -1;
          const mode = on => {
            if (on === undefined) return selectMode;
            selectMode = !!on;
            if (!selectMode) picked.clear();
            paint();
            return selectMode;
          };
          return { paint, clear, mode, selection: () => watchItems.filter(item => picked.has(item)) };
        }
        // Scroll the list while dragging near its edge. Driven by pointer movement only: no timer.
        function queueScrollToward(box, y) {
          for (let node = box, depth = 0; node && depth < 4; node = node.parentNode, depth++) {
            if (!(node.scrollHeight > node.clientHeight)) continue;
            const rect = node.getBoundingClientRect?.();
            if (!rect) return;
            if (y < rect.top + 24) node.scrollTop -= 14;
            else if (y > rect.bottom - 24) node.scrollTop += 14;
            return;
          }
        }
        function queueMove(delta) {
          if (!watchItems.length) return false;
          // VQ-2.9b: a hand move makes the order the owner's, which is what an undo would preserve — and it also
          // means the pending undo no longer matches what is on screen.
          queueOrderTouched = true; queueUndo = null; queueDropShuffleUndo();
          const from = queueView.editing ? queueView.pick : watchIndex;
          const to = from + delta;
          if (!watchItems[from] || to < 0 || to >= watchItems.length) return false;
          const currentEntry = watchItems[watchIndex];
          [watchItems[from], watchItems[to]] = [watchItems[to], watchItems[from]];
          // The active entry keeps its player and position; only its array slot moves.
          watchIndex = watchItems.indexOf(currentEntry);
          queueView.pick = to;
          listRevision++;
          watchControls();
          playQueue?.refresh();
          return true;
        }
        // The big preview reads the queue; it never owns playback. Every snapshot is a copy,
        // so a later queue change cannot leave a detached list behind in the enlarged card.
        function queueSnapshot() {
          return { session: watchSession, length: watchItems.length, index: watchIndex,
            playing: !!watchBrowser, reorderOffered: watchItems.length > 1,
            editing: !!queueView.editing, pick: queueView.editing ? queueView.pick : watchIndex,
            items: watchItems.map(entry => ({ title: entry.title, watched: !!entry.watched, skipped: !!entry.skipped })) };
        }
        const queueView = {
          // The enlarged card is a view of this queue; these two say which view is on screen.
          get big() { return !!playQueue?.isOpen?.(); },
          get bigQueue() { return !!watchCard?.hasAttribute('data-enlarged'); },
          snapshot: queueSnapshot,
          position: queuePosition,
          jump: queueJump,
          play: index => playWatch(index),
          // VQ-1.15 / VQ-1.16: the list's own arrows are the same functions as the card's, so Previous means "where I
          // was" in both views and the ends are stated in both views.
          previous: () => queuePrevious(),
          next: () => queueNext(),
          toggle: () => (watchBrowser ? unloadWatch() : playWatch(watchIndex)),
          move: queueMove,
          pick: 0,
          setEditing(on) {
            if (!watchItems.length) return false;
            queueView.editing = !!on;
            queueView.pick = watchIndex;
            watchControls();
            playQueue?.refresh();
            return true;
          },
          mark: () => {
            const item = watchItems[watchIndex];
            if (!item) return false;
            item.watched = !item.watched; item.watchedByHand = true; listRevision++; watchControls(); playQueue?.refresh();
            return true;
          },
          shuffle: () => { if (watchItems.length - watchIndex > 2) shuffleUpcoming(); },
          unload: () => { unloadWatch(); watchControls(); playQueue?.refresh(); },
          close: closeWatch,
          editing: false,
        };

        // VQ-1.30: a tab label carries the browser's decorations — a notification counter ("(3) ") and the site's own
        // suffix (" - YouTube", " - Twitch"). The queue row should read like the video's name. Narrow rules on purpose:
        // "(2024) A year in review" is a real title, so only a 1-3 digit counter is stripped, and only the exact
        // " - <site>" suffix forms.
        const TAB_TITLE_SUFFIX = /^(.*?)\s+[-\u2013\u2014]\s+(?:YouTube(?:\s+Music)?|Twitch)$/;
        function cleanTabTitle(label) {
          let text = String(label ?? "").replace(/\s+/g, " ").trim();
          let previous = "";
          // The suffix and the counter can appear in either order, so the loop runs until neither applies.
          while (text && text !== previous) {
            previous = text;
            text = text.replace(TAB_TITLE_SUFFIX, "$1").trim();
            text = text.replace(/^\(\d{1,3}\)\s*/, "").trim();
          }
          return text || "Video";
        }
        // VQ-2.9b: one level of "the queue before this start".
        //
        // Starting a new queue replaces the list, and if the owner had marked videos watched or arranged them by hand,
        // that work vanishes without a word. A snapshot is kept ONLY when there was something to lose, offered as an
        // undo, and dropped by any later change to the new queue — an undo that lands on top of new work is worse than
        // none.
        let queueUndo = null;
        // "A custom order" has to be a fact, not a guess: a shuffle or a move sets it, and a new queue clears it.
        let queueOrderTouched = false;
        function queueWorthKeeping(items, customOrder) {
          if (!Array.isArray(items) || !items.length) return false;
          return customOrder === true || items.some(entry => entry?.watched === true);
        }
        function keepQueueForUndo(items, index) {
          return { items: (Array.isArray(items) ? items : []).map(entry => ({ ...entry })), index: Number(index) || 0 };
        }
        function undoQueueStart() {
          const saved = queueUndo;
          queueUndo = null;
          if (!saved || !saved.items.length) { notifyQueue(t("Nothing to undo")); return false; }
          if (!watchItems.length && !watchCard) return false;
          watchItems = saved.items;
          watchIndex = Math.min(saved.index, watchItems.length - 1);
          watchHistory = [];
          listRevision++; refreshCard?.(); watchControls();
          notifyQueue(t("Queue restored"));
          return true;
        }
        // VQ-1.14: where the queue came from, so its saved note can be named after it. Reset on every new queue; an
        // "add to the running queue" does not change it.
        let queueSource = { group: '', noteTitle: '' };
        // VQ-6.14: the note this queue was READ from, if it was. Not the title (that is how the saved note is named):
        // this is the id the write goes back to, and a queue built from a site group has none, which is why the update
        // is only offered when it does.
        let originNoteId = '';
        // VQ-1.14: a saved queue is a note, and the note's first line is its name in every list, so ten queues all
        // called "Watch queue" are indistinguishable. The title comes from where the queue came from; only when there
        // is nothing better does it fall back to the moment it was saved, in a sortable form.
        function queueNoteTitle(opts = {}) {
          const tidy = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();
          const group = tidy(opts.group), note = tidy(opts.noteTitle);
          let title = '';
          if (group && note && group !== note) title = group + ' — ' + note;
          else title = group || note;
          if (!title) {
            const at = new Date(Number.isFinite(opts.at) ? opts.at : Date.now());
            const pad = (n) => String(n).padStart(2, '0');
            title = 'Watch queue ' + at.getFullYear() + '-' + pad(at.getMonth() + 1) + '-' + pad(at.getDate())
              + ' ' + pad(at.getHours()) + ':' + pad(at.getMinutes());
          }
          return title.slice(0, 120) || 'Watch queue';
        }
        // 2.3b: the queue writes itself into a note. The notes sheet owns the store, so this is one
        // custom event with a reply written back into `detail` -- no direct call into another mod,
        // and a missing or refusing sheet is a sentence the owner reads, not a silent no-op.
        function saveQueueToNote() {
          if (!watchItems.length) return false;
          const at = Date.now();
          const detail = {
            items: watchItems.map(entry => ({ url: entry.url || entry.src, title: entry.title })),
            // VQ-1.14: the group it was built from, else the note it was read from, else the moment.
            title: queueNoteTitle({ group: queueSource.group, noteTitle: queueSource.noteTitle, at }),
            // The note can be renamed in place right after it is written; a note titled by a long group name is the
            // one the owner usually wants to shorten, and a separate rename dialog would be a second place to type.
            allowRename: true,
            at,
          };
          try { window.dispatchEvent(new CustomEvent("zentral-notes-save-playlist", { detail })); }
          catch (error) { watchFailed('could not hand the queue to Notes', error); return false; }
          if (detail.ok) { notifyQueue(t("Playlist saved to a note")); return true; }
          // Undefined means nobody was listening at all -- the Notes sheet exists only once it is
          // open, and that is a different thing from a refusal, so it gets different words.
          notifyQueue(detail.ok === false ? t("Notes did not take the playlist") : t("Open Notes, then save the playlist"));
          return false;
        }
        // VQ-6.14: write the queue back to the note it was read from. The note is spliced, not rewritten (the video side
        // sends its list, the notes side owns the document), and it goes through the notes' own `store.update`, so the
        // edit lands in the normal save/history path and can be undone the way any other edit can. The reply is read
        // back from `detail` exactly like the save path's, so a refusal is a sentence and not a silence.
        function updateQueueNote() {
          if (!watchItems.length) return false;
          if (!originNoteId) { notifyQueue(t("This queue did not come from a note")); return false; }
          const detail = {
            noteId: originNoteId,
            items: watchItems.map(entry => ({ url: entry.url || entry.src, title: entry.title })),
          };
          try { window.dispatchEvent(new CustomEvent("zentral-notes-update-playlist", { detail })); }
          catch (error) { watchFailed('could not hand the update to Notes', error); return false; }
          if (detail.ok) { notifyQueue(t("Note updated")); return true; }
          // Three different problems, three sentences: the note is gone, the note has no single block (or two), or
          // Notes is not open. "Nothing happened" for any of them would leave the owner pressing it again.
          if (detail.reason === 'no-block') notifyQueue(t("The note has no single playlist to replace"));
          else if (detail.reason === 'missing-note') notifyQueue(t("That note is no longer in Notes"));
          else if (detail.reason === 'nothing') notifyQueue(t("The queue is empty"));
          else notifyQueue(t("Open Notes, then update the queue"));
          return false;
        }
        // Only offered where it can work: a queue with an origin note. A button that always says "this did not come
        // from a note" is a button that only reports its own uselessness.
        function updateQueueNoteVisible() {
          return !!originNoteId && watchItems.length > 0;
        }
        // The Queue owns playback; this is a second view of the same window-local list,
        // mounted only on the enlarged card. Nothing here creates a player or a lease.
        let playQueue = null, playQueueOff = null;
        function mountPlayQueue() {
          if (playQueue) return playQueue;
          if (disposed || !box || !picture) return null;
          const bar = box.querySelector(".zentral-video-preview-bar");
          if (!bar) return null;
          const el = (tag, cls) => { const node = document.createElement(tag); if (cls) node.className = cls; return node; };
          const button = (cls, text, action, name) => {
            const node = el("button", cls); node.type = "button"; node.textContent = text;
            if (name) node.dataset.zvpAction = name;
            node.addEventListener("click", action); return node;
          };
          const toggle = button("zentral-video-large-only zentral-video-playlist-toggle", "≡", () => toggleMenu(), "playlist-toggle");
          toggle.setAttribute("aria-haspopup", "true");
          toggle.setAttribute("aria-expanded", "false");
          const panel = el("div", "zentral-video-playlist-panel");
          panel.hidden = true; panel.setAttribute("role", "dialog"); panel.setAttribute("aria-label", t("Playlist"));
          // Icons, not words. Only the position stays as text: it is data, not an action,
          // and the same name would otherwise appear three times in one panel.
          const head = el("div", "zentral-video-playlist-head");
          const position = el("span", "zentral-video-playlist-position");
          head.append(position);
          const list = el("select", ""); list.setAttribute("aria-label", t("Play a playlist item"));
          const row = () => el("div", "zentral-video-playlist-row");
          const transport = row(), reorder = row(), queue = row();
          const prev = button("", "⏮", event => queueNavigateFromGesture(event, () => queueView.previous()), "previous");
          const play = button("", "▶", () => queueView.toggle(), "play");
          const next = button("", "⏭", event => queueNavigateFromGesture(event, () => queueView.next()), "next");
          const edit = button("", "↕", () => queueView.setEditing(!queueView.editing), "edit");
          const earlier = button("", "↑", () => queueView.move(-1), "earlier");
          const later = button("", "↓", () => queueView.move(1), "later");
          const mark = button("", "✓", () => queueView.mark(), "mark");
          const shuffle = button("", "⇄", () => queueView.shuffle(), "shuffle");
          const big = button("", "⛶", () => setQueueBig(true), "big");
          const toNote = button("", "✎", () => saveQueueToNote(), "to-note");
          // VQ-6.14: the write-back. Hidden unless the queue knows the note it was read from -- a queue built from a
          // site group has nothing to update, and a button that can only report its own uselessness is noise.
          const updateNote = button("", "⤾", () => updateQueueNote(), "update-note");
          updateNote.hidden = true;
          const closeQueue = button("", "✕", () => queueView.close(), "close");
          const iconTitles = { prev:t("Previous"), play:t("Play"), next:t("Next"), edit:t("Reorder playlist"),
            earlier:t("Move earlier"), later:t("Move later"), mark:t("Mark watched"),
            shuffle:t("Shuffle upcoming"), big:t("Big queue view"), toNote:t("Save playlist to a note"),
            updateNote:t("Update the note this queue came from"),
            close:t("Close queue") };
          for (const [key, title] of Object.entries(iconTitles))
            { const node = { prev, play, next, edit, earlier, later, mark, shuffle, big, toNote, updateNote, close: closeQueue }[key];
              node.title = title; node.setAttribute("aria-label", title); }
          transport.append(prev, play, next);
          reorder.append(edit, earlier, later, mark, shuffle);
          queue.append(big, toNote, updateNote, closeQueue);
          panel.append(head, list, transport, reorder, queue);
          bar.append(toggle);
          box.append(panel);
          list.addEventListener("change", event => {
            const index = Number(list.value);
            if (!Number.isInteger(index) || !queueView.snapshot().items[index]) return;
            queueNavigateFromGesture(event, () => queueView.jump(index));
          });
          // Escape ordering: this card answers the enlarged preview's own question
          // ("does an inner surface want Escape?") so the panel closes first and only
          // then the big preview. Every listener here is removed with the view.
          const onEscapeProbe = (event) => {
            if (!closeMenu()) return;
            event.preventDefault();
          };
          box.addEventListener("zentral-video-escape", onEscapeProbe);
          // While the queue itself is big, Escape returns it to the sidebar.
          // Space and the arrows belong to this card: the same key is stopped here so the
          // embed can never toggle a second time behind our back. Focus is irrelevant,
          // which is what makes the card behave like one player.
          // A text-entry target, wherever it lives in the window.
          const isTyping = (node) => {
            if (!node) return false;
            try {
              if (node.isContentEditable) return true;
              const tag = node.localName;
              if (tag === "textarea" || tag === "select") return true;
              if (tag === "input") return (node.type || "text") !== "range";
              return !!node.closest?.("textarea,select,input,[contenteditable],[role=\"textbox\"]");
            } catch (_) { return false; }
          };
          // VQ-1.25: THE CARD IS IN PLAY WHEN THE OWNER IS FOCUSED IN IT, POINTING AT IT, OR IN THE BIG VIEW.
          //
          // The middle one never worked. This rule used to read `event.clientX`, and a real `keydown` carries no
          // coordinates -- `undefined` fell into the "synthetic press" branch, so the stage rectangle was only ever
          // consulted for events that do not exist outside a test. The comment promised "the pointer on its picture";
          // what was delivered was "focus inside the card, or the enlarged view".
          //
          // `:hover` is not the answer either, and this is the detail that decides the implementation: the picture is a
          // `<browser>`, so the moment the pointer is over it, the outer document's hover chain stops at the element
          // boundary and `stage.matches(':hover')` is false while the owner is looking straight at the video. So the
          // pointer is REMEMBERED -- one capture-phase `pointermove` while the card exists -- and this rule reads the
          // last position. Coordinates, pointer-events and the rectangle do the work; the key event only asks.
          const queueOwnsKeys = (event) => {
            try {
              const active = document.activeElement;
              if (watchCard.contains(active) || watchCard === active) return true;
              // The big view is the whole interaction: it does not need a pointer or a focus to own its keys.
              if (box?.hasAttribute?.("data-enlarged") && watchCard.hasAttribute("data-enlarged")) return true;
              const stage = watchCard.querySelector?.(".zvp-queue-stage");
              if (!stage) return false;
              const rect = stage.getBoundingClientRect?.();
              if (!rect) return false;
              const at = queuePointer;
              if (!at) return false;
              return at.x >= rect.left && at.x <= rect.right && at.y >= rect.top && at.y <= rect.bottom;
            } catch (_) { return false; }
          };
          // The remembered pointer, and the one listener that maintains it. Client coordinates are what the stage
          // rectangle is in, so this is the same space the old (unreachable) branch measured.
          const queueTrackPointer = (event) => {
            const x = Number(event?.clientX), y = Number(event?.clientY);
            if (Number.isFinite(x) && Number.isFinite(y)) queuePointer = { x, y };
          };
          window.addEventListener("pointermove", queueTrackPointer, true);
          // SECOND HALF OF THE SAME RULE: a control inside the card that has its own use for ← → keeps them. A range
          // input seeks itself, a select walks its options, a listbox is navigated with the arrows and a text field is
          // being typed in. Claiming those keys from the card is how "the slider jumps to 10 s" bugs happen.
          const queueKeyboardTargetBusy = (target) => {
            try {
              if (!target) return false;
              if (target.isContentEditable) return true;
              const tag = String(target.localName || "").toLowerCase();
              if (tag === "textarea" || tag === "select") return true;
              if (tag === "input") return true;      // range, text, number: every input has its own arrow/Space meaning
              return !!target.closest?.(
                "textarea,select,input,[contenteditable],[contenteditable=\"true\"],[role=\"textbox\"],[role=\"slider\"],[role=\"listbox\"],[role=\"spinbutton\"]",
              );
            } catch (_) { return false; }
          };
          const onKey = (event) => {
            if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
            if (event.key === "Escape") {
              // VQ-3b.3: Escape leaves fullscreen first and the big view second -- backing out one step at a time is
              // what the key means, and jumping straight to the sidebar from fullscreen would lose the owner's place.
              if (watchCard?.hasAttribute("data-enlarged-fullscreen")) {
                event.preventDefault();
                queueExitFullscreen();
                const control = watchCard.querySelector?.('.zvp-queue-fullscreen');
                if (control) syncQueueFullscreenButton(control);
                return;
              }
              if (watchCard?.hasAttribute("data-enlarged")) {
                event.preventDefault();
                setQueueBig(false); watchControls();
              }
              return;
            }
            // VQ-3b.3: `f` is the same toggle as the ⛶, one code path (the owner asked for fullscreen; a keyboard route
            // to it costs nothing and cannot drift from the button because both call queueFullscreen()).
            if ((event.key === "f" || event.key === "F")
              && watchCard?.hasAttribute("data-enlarged") && !isTyping(event.target) && queueOwnsKeys(event)) {
              event.preventDefault(); event.stopPropagation?.();
              queueFullscreen(!queueFullscreenFrom());
              const control = watchCard.querySelector?.('.zvp-queue-fullscreen');
              if (control) syncQueueFullscreenButton(control);
              return;
            }
            if (!watchBrowser || !watchCard?.isConnected) return;
            // Typing anywhere wins over playback: a panel, a note or a URL field must keep
            // every key. This listener is in the capture phase, so it has to be this strict.
            if (queueIsTyping(event)) return;
            // Owning a key means the card is what the owner is working with: focus inside
            // it, or the pointer on its picture. Otherwise the key belongs to the window.
            if (!queueOwnsKeys(event)) return;
            // VQ-1.25: a control with its own arrow/Space meaning keeps it, even inside the card and even with the pointer
            // on the picture. Checked AFTER ownership (an unrelated key elsewhere is not ours to study) and BEFORE the
            // branches below (which is the whole point).
            if (queueKeyboardTargetBusy(event.target)) return;
            if (event.key === " " || event.code === "Space") {
              event.preventDefault(); event.stopPropagation?.();
              // One press, one toggle: the embed never sees this key (it is not focused).
              if (event.repeat) return;
              queueControl("toggle"); return;
            }
            if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
              event.preventDefault(); event.stopPropagation?.();
              queueControl("seekRelative", event.key === "ArrowLeft" ? -10 : 10);
              return;
            }
            // VQ-6.8: the list keys. Up/Down/Enter/Delete/N/P, one mapping (`queueKeyboardAction`) and one performer
            // (`queueRunKeyboardAction`), so the key that is claimed is the key that is performed. A key this rule does
            // not claim falls through untouched -- swallowing keys the card does not use is how a window stops typing.
            const action = queueKeyboardAction(event.key);
            if (!action) return;
            event.preventDefault(); event.stopPropagation?.();
            // An arrow held down walks the list; a held Enter must not restart the video four times a second.
            if (event.repeat && action.startsWith("play:")) return;
            queueRunKeyboardAction(action);
          };
          window.addEventListener("keydown", onKey, true);
          // The enlarged card can also be closed by Return, double-click or fullscreen exit;
          // its own onReturn hook is the one signal all of those share.
          const onReturn = () => { closeMenu(); };
          window.addEventListener("zentral-video-enlarge-return", onReturn);
          playQueueOff = () => {
            window.removeEventListener("pointermove", queueTrackPointer, true);
            queuePointer = null;
            window.removeEventListener("keydown", onKey, true);
            window.removeEventListener("zentral-video-enlarge-return", onReturn);
            box.removeEventListener("zentral-video-escape", onEscapeProbe);
          };
          playQueue = {
            ui: { toggle, panel, position, list, prev, play, next, edit, earlier, later, mark, shuffle, big, toNote, updateNote, closeQueue, revision: -1, session: -1 },
            isOpen: () => !panel.hidden,
            refresh: () => refreshMenu(),
            toggle: () => toggleMenu(),
            close: () => closeMenu(),
            destroy() {
              playQueueOff?.(); playQueueOff = null;
              closeMenu();
              setQueueBig(false);
              const opened = box?.hasAttribute("data-playlist-menu");
              box?.removeAttribute("data-playlist-menu");
              panel.remove(); toggle.remove();
              if (opened) closeEnlargedAction?.();
              playQueue = null;
            },
          };
          return playQueue;
        }
        function menuOpen() {
          return !!playQueue?.ui && !playQueue.ui.panel.hidden && !!box?.hasAttribute("data-enlarged");
        }
        function closeMenu() {
          const ui = playQueue?.ui;
          if (!ui || ui.panel.hidden) return false;
          ui.panel.hidden = true;
          ui.toggle.setAttribute("aria-expanded", "false");
          box?.removeAttribute("data-playlist-menu");
          return true;
        }
        function toggleMenu() {
          const ui = playQueue?.ui;
          if (!ui) return false;
          if (!ui.panel.hidden) return closeMenu() || true;
          if (!queueView.snapshot().length) return false;
          // The playlist is a large-preview surface: open the card it belongs to.
          openEnlarged?.();
          if (!box?.hasAttribute("data-enlarged"))
            // No preview source to enlarge (the queue plays without one): the big queue
            // view carries the same Playlist controls, so the action still lands somewhere.
            return setQueueBig(true);
          ui.panel.hidden = false;
          ui.toggle.setAttribute("aria-expanded", "true");
          box.setAttribute("data-playlist-menu", "true");
          refreshMenu();
          return true;
        }
        // Same rule as watchControls: this runs on every card refresh, and every attribute it
        // re-asserted was a mutation record for a value that had not changed.
        function refreshMenu() {
          const ui = playQueue?.ui;
          if (!ui) return;
          const snapshot = queueView.snapshot();
          const toggleHidden = !snapshot.length;
          setFlag(ui.toggle, 'hidden', toggleHidden);
          if (!snapshot.length && !ui.panel.hidden) closeMenu();
          setIfChanged(ui.toggle, 'aria-label', t("Playlist"));
          const position = queuePosition();
          setIfChanged(ui.toggle, 'title',
            snapshot.length ? `${t("Playlist")} · ${position}` : t("Playlist"));
          if (ui.position.textContent !== position) ui.position.textContent = position;
          if (ui.panel.hidden) return;
          if (ui.revision !== listRevision || ui.session !== snapshot.session) {
            const options = document.createDocumentFragment();
            snapshot.items.forEach((item, index) => {
              const option = document.createElement("option");
              option.value = String(index);
              // VQ-5.2: a skipped entry says so in its own row (⚠), so the mark that moved the queue on is visible
              // where the owner looks for it — and it never also shows ✓, because it did not play.
              option.textContent = `${item.skipped ? "⚠ " : item.watched ? "✓ " : ""}${index+1}. ${item.title}`;
              options.append(option);
            });
            ui.list.replaceChildren(options);
            ui.revision = listRevision; ui.session = snapshot.session;
          }
          setIfChanged(ui.list, 'value', String(snapshot.pick));
          setIfChanged(ui.list, "aria-label", snapshot.editing ? t("Choose an item to move") : t("Play a playlist item"));
          setFlag(ui.prev, "disabled", snapshot.index <= 0);
          setFlag(ui.next, "disabled", snapshot.index + 1 >= snapshot.length);
          const playGlyph = snapshot.playing ? "❙❙" : "▶";
          if (ui.play.textContent !== playGlyph) ui.play.textContent = playGlyph;
          const playTitle = snapshot.playing ? t("Unload video") : t("Play");
          if (ui.play.getAttribute("title") !== playTitle) {
            ui.play.title = playTitle;
            setIfChanged(ui.play, "aria-label", playTitle);
          }
          const editGlyph = snapshot.editing ? "✓" : "↕";
          if (ui.edit.textContent !== editGlyph) ui.edit.textContent = editGlyph;
          const editTitle = snapshot.editing ? t("Done reordering") : t("Reorder playlist");
          if (ui.edit.getAttribute("title") !== editTitle) {
            ui.edit.title = editTitle;
            setIfChanged(ui.edit, "aria-label", editTitle);
          }
          setIfChanged(ui.edit, "aria-pressed", String(snapshot.editing));
          setFlag(ui.edit, "disabled", !snapshot.reorderOffered);
          setFlag(ui.earlier, "hidden", !snapshot.editing);
          setFlag(ui.later, "hidden", !snapshot.editing);
          setFlag(ui.earlier, "disabled", !snapshot.editing || snapshot.pick <= 0);
          setFlag(ui.later, "disabled", !snapshot.editing || snapshot.pick + 1 >= snapshot.length);
          setFlag(ui.mark, "hidden", snapshot.editing);
          setFlag(ui.shuffle, "hidden", snapshot.editing);
          const watched = !!snapshot.items[snapshot.index]?.watched;
          const markTitle = watched ? t("Mark unwatched") : t("Mark watched");
          if (ui.mark.getAttribute("title") !== markTitle) {
            ui.mark.title = markTitle;
            setIfChanged(ui.mark, "aria-label", markTitle);
          }
          setIfChanged(ui.mark, "aria-pressed", String(watched));
          setFlag(ui.shuffle, "disabled", snapshot.length - snapshot.index < 3);
          setFlag(ui.big, "hidden", !snapshot.length);
          // VQ-6.14: offered only where it can work, and disabled while the queue is empty (an update with nothing to
          // write is refused outright, so the press must not look available).
          setFlag(ui.updateNote, "hidden", !updateQueueNoteVisible());
          setFlag(ui.updateNote, "disabled", !snapshot.length);
          const bigTitle = watchCard?.hasAttribute("data-enlarged") ? t("Back to sidebar") : t("Big queue view");
          if (ui.big.getAttribute("title") !== bigTitle) {
            ui.big.title = bigTitle;
            setIfChanged(ui.big, "aria-label", bigTitle);
          }
          const bigGlyph = watchCard?.hasAttribute("data-enlarged") ? "⇤" : "⛶";
          if (ui.big.textContent !== bigGlyph) ui.big.textContent = bigGlyph;
        }
        // ---- Big queue view: reuse the whole enlarged-preview pipeline (native clone,
        // resize handles, framing, captions, ±10 s, fullscreen, Escape) on the queue's own
        // video, so nothing about it is limited compared with a normal video. If the clone
        // cannot attach, the fixed-position big card below is still the fallback.
        let queueBigViaPreview = false, queueBigPreviousIndex = -1;
        function queueVideoSource() {
          // The queue's browser is in this window; discovery reports it as a panel source.
          const browser = watchBrowser;
          if (!browser) return null;
          const list = typeof sources !== 'undefined' && Array.isArray(sources) ? sources : [];
          return list.find(s => s.browser === browser && s.data?.kind === 'video') || null;
        }
        function enterBigPreview() {
          const source = queueVideoSource();
          if (!source || typeof openEnlarged !== 'function') return false;
          try {
            const list = typeof sources !== 'undefined' && Array.isArray(sources) ? sources : [];
            queueBigPreviousIndex = list.indexOf(typeof current !== 'undefined' ? current : null);
            select(source, false, false);
            // The enlarged preview IS the big view. The queue card collapses to its head
            // first, so the same video is never on screen twice (two players, two chromes).
            if (watchCard) watchCard.setAttribute('data-superseded','true');
            openEnlarged();
            queueBigViaPreview = !!box?.hasAttribute('data-enlarged');
            if (!queueBigViaPreview && watchCard) watchCard.removeAttribute('data-superseded');
          } catch (error) {
            watchFailed('big view could not reuse the enlarged preview', error);
            queueBigViaPreview = false;
          }
          return queueBigViaPreview;
        }
        function leaveBigPreview() {
          if (!queueBigViaPreview) return false;
          queueBigViaPreview = false;
          if (watchCard) watchCard.removeAttribute('data-superseded');
          try { closeEnlargedAction?.(); } catch (_) {}
          const list = typeof sources !== 'undefined' && Array.isArray(sources) ? sources : [];
          const previous = list[queueBigPreviousIndex];
          queueBigPreviousIndex = -1;
          try { if (previous) select(previous, false, false); } catch (_) {}
          watchControls();
          return true;
        }
        // ---- the big view's own geometry: move, resize, scale ---------------------------
        // WHY A GRIP AND NOT THE PICTURE. The middle of this card is a remote <browser>: it
        // composites above every HTML sibling and eats pointer events, so a drag started there
        // never reaches us -- the enlarged CLONE can be grabbed by its picture, an embed cannot.
        // So the embed big view is moved and resized from a small grip bar and thin edges,
        // which is also what the owner asked for: "make its borders and unnecessary elements
        // small so I can grab it, move it into a corner, change its size, and do something else
        // in my browser".
        const QUEUE_BIG_Z = { min: 0.6, max: 1.6, step: 0.1 };
        let queueBigRect = null;          // { x, y, w, h } in viewport px, null = default placement
        // OWNER (2026-12-12): the Big view's controls are hidden by default (the left strip reveals them on hover). The
        // header toggle still turns it off, and the choice is remembered in this pref.
        let queueBigControlsAuto = true;
        try { queueBigControlsAuto = Services.prefs.getBoolPref('zen.workspace.zentral.video_preview.queue_big_controls_auto', true); } catch (_) {}
        let queueBigZoom = 1;             // one value for the provider's own UI and the stage
        let queueBigDrag = null;
        let queueBigTick = null;
        let queueBigDragEndInstalled = false;
        const queueBigCleanups = [];
        let queueBigPending = null;
        let queueBigLock = null;   // U04: {s0, edge} while Shift is held on a resize; resolved once per frame, never per pointer event
        // BEING GRABBABLE IS NOT THE SAME AS BEING USABLE. The old bound kept 48x40 px of the
        // card on screen, and then the whole card *body* could sit outside: the grip bar lives in
        // the head's top-left, and when the card was dragged past the top or left edge the head
        // went with it and only a strip of picture remained -- the owner's "drag area on embedded
        // big pic can get stuck outside of window". 40 px of picture with no grip bar, no head
        // and no controls is a window you can see and cannot move, which is the same dead end.
        // Now the bound keeps the WHOLE GRIP BAR inside on every side: `queueBigBarSpan()` below
        // says where it is, so the head, the drag handle and the small scale trio are always
        // reachable, and a card can never be parked in a corner where nothing can be pressed.
        const QUEUE_BIG_KEEP_X = 48, QUEUE_BIG_KEEP_Y = 40;
        function queueBigBarSpan() {
          // Where the grip bar sits inside the card, from the stylesheet:
          //   #zentral-video-watch-queue[data-enlarged] .zvp-queue-mover { top:0; left:12px; right:96px; height:18px }
          // plus a couple of pixels of frame/outline, and grown rather than shrunk: a bound
          // derived from a box slightly LARGER than the bar keeps the bar inside even if the
          // outline or a hairline border is drawn outside it. tests/big-view-placement.test.cjs
          // reads the rule above and fails if these three numbers drift apart from it, so this
          // is a checked copy of the stylesheet, not a guess. The bar is the ONLY way to move
          // the window, so the bound below is written in terms of it.
          return { left: 13, right: 97, height: 21 };
        }
        function queueBigBounds(next) {
          const margin = 4;
          const maxW = Math.max(160, window.innerWidth - margin * 2);
          const maxH = Math.max(120, window.innerHeight - margin * 2);
          const w = Math.min(Math.max(160, next.w), maxW);
          const h = Math.min(Math.max(120, next.h), maxH);
          const bar = queueBigBarSpan();
          // THE WHOLE GRIP BAR STAYS INSIDE, AND ITS NUMBER IS WHAT DECIDES -- not "a corner of
          // the card". A window dragged past an edge used to keep 48x40 px of itself visible and
          // could still lose the bar: 40 px of picture at the bottom, or a card whose head had
          // gone off the top, is a window you can see and cannot move. The owner's words:
          // "drag area on embedded big pic can get stuck outside of window".
          // A grabbable run of the bar, never more than the bar is long: a 160 px card's bar is
          // 50 px, and demanding 60 of it would make the bound unsatisfiable.
          const barRun = Math.max(0, w - bar.left - bar.right);
          const minVisibleBar = Math.min(barRun, 60);
          // 16.8 (audit G1): keeping the BAR is not keeping the WINDOW. The bar bound alone allowed x = 1207 for a
          // 960 px card at 1280 px -- 887 px of card, the whole picture and toolbar, outside the viewport with 73 px
          // and the bar showing. So the CARD's body is bounded too, and the two are combined: each edge takes the
          // tightest bound, and the bar rule survives as the extra invariant it was always meant to be.
          //   - at least 240 x 180 of the card is on screen (or its whole width/height, for a card smaller than that);
          //   - plus the bar's own run, so a grabbable piece can never be the thing traded away.
          const keepW = Math.min(w, Math.max(240, minVisibleBar));
          const keepH = Math.min(h, Math.max(180, bar.height + margin));
          // The tightest of the two, on both edges: the bar's left end at the margin, and the card itself inside the
          // margin (which is the stricter one for any card that fits -- a 160 px card at x = -9 kept 151 px of itself
          // and lost 9, and this test counts that too).
          const xMin = Math.max(margin - bar.left, margin);      // bar's left end at the margin, card inside it
          const xMax = Math.min(
            window.innerWidth - bar.left - minVisibleBar,         // the bar covers the layout
            window.innerWidth - keepW,                           // the card keeps its visible minimum
          );
          const yMin = margin;                                   // the head never leaves the top
          // The bar (21 px) plus, when the card is taller, a head's worth of card under it, so a
          // card parked at the bottom still shows the row the bar and the scale trio live in.
          const yMax = Math.min(
            window.innerHeight - Math.min(h, Math.max(QUEUE_BIG_KEEP_Y, bar.height + margin)),
            window.innerHeight - keepH,
          );
          return {
            w, h,
            // Written as a clamp, not as a clamp of a clamp: whatever comes in, what comes out
            // always has the bar and the head inside the window.
            x: Math.round(Math.min(Math.max(xMin, next.x), Math.max(xMin, xMax))),
            y: Math.round(Math.min(Math.max(yMin, next.y), Math.max(yMin, yMax))),
          };
        }
        // WHERE IT OPENS (6j.8, owner: "i rather have it in corner where it was opened ... OR open
        // it above sidebar like we do it in bigpicture in video preview"). The big view is the
        // same window as the enlarged preview, so it opens in the same place: at the bottom of
        // the sidebar's side, one 1280x720 clip scaled down to fit, above the sidebar's own
        // buttons -- not centred over the middle of the page where it covers what you were
        // doing. This is a PLACEMENT, not a state: it is recomputed from the viewport on every
        // apply, so it always fits and never needs storing.
        // A NARROWER CLIP THAN 1280 (owner: "by default it is very wide"). The clone opens a
        // video-sized window; the queue card carries a head and a toolbar under the same picture,
        // so at 1280 it reads as a wall and covers the page. It opens at the sidebar's own width
        // plus a margin -- wide enough for the picture, narrow enough to leave the page usable --
        // and the owner can still size it to anything with the edges.
        const QUEUE_BIG_NOMINAL = { w: 960, h: 540 };
        const QUEUE_BIG_TRIM_H = 74;   // head + toolbar, the same trim the stage height uses
        const QUEUE_BIG_MAX_H = 0.72;  // never taller than 72 % of the viewport
        function queueBigSidebarRight() {
          try {
            const root = document.documentElement;
            if (root.hasAttribute('zen-right-side') && root.getAttribute('zen-right-side') !== 'false') return true;
            if (root.hasAttribute('zen-sidebar-right') && root.getAttribute('zen-sidebar-right') !== 'false') return true;
            return !!Services.prefs.getBoolPref('zen.tabs.vertical.right-side', false);
          } catch (_) { return false; }
        }
        // How wide the sidebar itself is, so "narrower" is relative to the window the owner is in
        // rather than a number picked here. Falls back to a third of the viewport.
        function queueBigSidebarWidth() {
          try {
            for (const id of ['#tabbrowser-tabs', '#vertical-tabs', '#zen-tabbox-wrapper']) {
              const node = document.querySelector?.(id);
              const w = node?.getBoundingClientRect?.().width || 0;
              if (w > 40) return w;
            }
          } catch (error) { watchFailed('queueBigSidebarWidth: read sidebar width', error); }
          return 0;
        }
        function queueBigDefaultRect() {
          const gap = Math.min(12, window.innerWidth / 4, window.innerHeight / 4);
          let bottomGap = 64;
          try {
            bottomGap = Math.min(240, Math.max(12,
              Services.prefs.getIntPref('zen.workspace.zentral.video_preview.enlarged_bottom_gap_px', 64)));
          } catch (error) { watchFailed('queueBigDefaultRect: read bottom gap pref', error); }
          // Keep clear of the sidebar's bottom buttons, the way the clone does.
          try {
            for (const node of document.querySelectorAll(
              '#zen-workspaces-button,#zen-workspaces-button-toolbar,#zen-workspaces-button-container,#zen-sidebar-bottom-buttons')) {
              const r = node.getBoundingClientRect();
              if (r.width > 0 && r.height > 0 && r.top > window.innerHeight * 0.65)
                bottomGap = Math.max(bottomGap, window.innerHeight - r.top + 8);
            }
          } catch (error) { watchFailed('queueBigDefaultRect: measure bottom controls', error); }
          bottomGap = Math.min(bottomGap, window.innerHeight / 3);
          // The target width: the clip, softly capped by the viewport and never more than
          // "the sidebar's width + the picture" -- a window that leaves the page readable.
          const sideW = queueBigSidebarWidth();
          const targetW = sideW > 40
            ? Math.min(QUEUE_BIG_NOMINAL.w + 220, Math.max(620, sideW + 320))
            : Math.min(QUEUE_BIG_NOMINAL.w, Math.round(window.innerWidth * 0.55));
          const scale = Math.min(1,
            (window.innerWidth - gap * 2) / targetW,
            (window.innerHeight - gap - bottomGap - QUEUE_BIG_TRIM_H) / (targetW * QUEUE_BIG_NOMINAL.h / QUEUE_BIG_NOMINAL.w));
          const w = Math.max(320, Math.round(targetW * scale));
          // 16:9 for the picture, exactly the ratio the sidebar stage uses, plus the trim.
          const h = Math.max(220, Math.min(
            Math.round(window.innerHeight * QUEUE_BIG_MAX_H),
            Math.round((w * QUEUE_BIG_NOMINAL.h) / QUEUE_BIG_NOMINAL.w + QUEUE_BIG_TRIM_H)));
          const right = queueBigSidebarRight();
          return queueBigBounds({
            x: right ? window.innerWidth - w - gap : gap,
            y: window.innerHeight - h - bottomGap,
            w, h,
          });
        }
        // OW-156 (owner: the big view "is really laggy when dragged around and it causes visual glitches on the tab that
        // is below it, it blinks"). This runs once per animation frame during a drag, and it used to write all five
        // properties every time -- including the three that size the stage and the remote <browser>. A pure MOVE therefore
        // asked Gecko to resize an out-of-process browser on every frame, which is the re-composite the owner sees. With
        // rounding, an unchanged or sub-pixel rect produced byte-identical writes too.
        //
        // So the write is guarded, the same rule the card already follows for text and attributes: a custom property is
        // written only when its VALUE differs. Custom properties are stored verbatim by the CSSOM (no normalisation, the
        // lesson 16.5 wrote down), so comparing the string we are about to write is exact. The comparison reads our own
        // style declaration, never computed style: reading layout here would be the reflow this fix removes.
        function setBigVar(card, name, value) {
          try {
            if (card.style.getPropertyValue(name) === value) return false;
            card.style.setProperty(name, value);
            return true;
          } catch (_) { return false; }
        }
        function applyQueueBigRect() {
          const card = watchCard;
          // Fullscreen temporarily removes data-big-moved so its full-viewport
          // rule can win; a delayed drag or Reset must not restore it early.
          if (!card || !card.hasAttribute('data-enlarged') || card.hasAttribute('data-enlarged-fullscreen')) return false;
          // No stored rect means "open where the video lives": the sidebar corner. Either way the
          // window is placed by its own variables, so the CSS centre-of-screen rule is only a
          // fallback for a build where this code never ran.
          const rect = queueBigRect ? queueBigBounds(queueBigRect) : queueBigDefaultRect();
          setBigVar(card, '--zvp-big-x', Math.round(rect.x) + 'px');
          setBigVar(card, '--zvp-big-y', Math.round(rect.y) + 'px');
          setBigVar(card, '--zvp-big-w', Math.round(rect.w) + 'px');
          setBigVar(card, '--zvp-big-h', Math.round(rect.h) + 'px');
          if (card.getAttribute('data-big-moved') !== 'true') card.setAttribute('data-big-moved', 'true');
          const box = queueBigVideoBox(rect.w, rect.h, !!queueChatSurface, card.getAttribute('data-big-aux'), card.hasAttribute('data-big-wide'), card.hasAttribute('data-big-controls-auto'));
          if (card.getAttribute('data-big-aux') !== box.aux) card.setAttribute('data-big-aux', box.aux);
          if (box.wide && !card.hasAttribute('data-big-wide')) card.setAttribute('data-big-wide', 'true');
          else if (!box.wide && card.hasAttribute('data-big-wide')) card.removeAttribute('data-big-wide');
          setBigVar(card, '--zvp-big-video-w', Math.round(box.width) + 'px');
          setBigVar(card, '--zvp-big-video-h', Math.round(box.height) + 'px');
          // Move-only drags do not trigger ResizeObserver. Schedule after the
          // geometry write, including the final pointer-up/reset rectangle.
          if (typeof queueChatSync === 'function') queueChatSync(true);
          return true;
        }
        function queueBigZoomBy(delta) {
          queueBigZoom = Math.min(QUEUE_BIG_Z.max, Math.max(QUEUE_BIG_Z.min,
            Math.round((queueBigZoom + delta) * 100) / 100));
          if (watchBrowser) applyQueueZoom(watchBrowser);
          if (watchCard) watchCard.setAttribute('data-big-zoom', String(Math.round(queueBigZoom * 100)));
          queueBigSave();
          return queueBigZoom;
        }
        function queueBigReset() {
          queueBigRect = null; queueBigZoom = 1;
          queueBigForget();
          if (watchCard) watchCard.removeAttribute('data-big-zoom');
          if (watchBrowser) applyQueueZoom(watchBrowser);
          applyQueueBigRect();
          return true;
        }
        // The Big button must never promise a picture it cannot show. In audio only the queue
        // card has no picture; there is something to enlarge only if the preview can draw the
        // clone, which is exactly what `enterBigPreview()` requires.
        // VQ-5.1: ONE ENTRY STATE, ONE WORD, THREE ANSWERS.
        //
        // The card used to explain itself from two independent poll counters (`watchPollCount > 3` = "no element",
        // `> 6` = "element but no clock"), so "Player did not start" meant two different failures and a video that was
        // merely PAUSED AT 0 waiting for a click reported the same sentence as one that cannot play here at all. The
        // decision is now a function of what the player reported, and everything that has to say something reads it:
        //
        //   poster          no player open (a queue sitting on its poster) — not a state, the absence of one
        //   ok              playing, or a player whose own report is not in yet
        //   paused-at-start AUTOPLAY BLOCKED: loaded, waiting for a click. NOT a failure; press play.
        //   live            no finite duration (a stream). Distinct from "ok at 0 s" on purpose.
        //   failed:<why>    no-media | live-expired | unreachable — each with a sentence and, where it can help, Retry.
        //
        // `live-expired` is VQ-5.3's trigger (an offline channel, or a stream that never starts) folded in here: the
        // limit is read live, so a pref change needs no restart, and 0 means "wait forever".
        function queueLiveLimitSeconds() {
          try {
            const minutes = Number(Services.prefs.getIntPref('zen.workspace.zentral.video_preview.live_max_minutes', 0));
            return Number.isFinite(minutes) && minutes > 0 ? minutes * 60 : 0;
          } catch (_) { return 0; }
        }
        // VQ-1.21: A PLAYER THAT STOPPED ANSWERING. The clock read swallowed its rejections, so a player that had gone
        // silent showed the LAST time it had answered -- a stale position with nothing on the card to say so. The clock
        // looked live. A count of consecutive failures is the missing fact, and it is one number with one reader
        // (`watchClockGaveUp`), so the sentence and the ↻ beside it cannot disagree about whether there is a problem.
        //
        // Five reads: one flaky read is not news, but five in a row is about ten seconds of silence at the poll's own
        // cadence. An answer clears the count, which is also what makes the notice go away -- recovery needs no timer.
        const WATCH_CLOCK_FAILURES = 5;
        let watchClockFailures = 0;
        // The last time this side knows, kept as the reopen point. It is the entry's own last checkpoint, never a guess:
        // the card cannot invent a position for a player it cannot read.
        let watchResync = { at: 0, seconds: 0 };
        function watchClockFailed(count) {
          return Number(count) >= WATCH_CLOCK_FAILURES;
        }
        function watchClockGaveUp(count) {
          return Number(count) >= WATCH_CLOCK_FAILURES;
        }
        function watchClockAnswer(count) {
          return Number(count) >= WATCH_CLOCK_FAILURES;
        }
        // Reopen THIS entry at the last second the card had. `playWatch(index, seconds)` is the same path the card's own
        // poster press uses, so a reopen cannot invent a second way to start a video.
        function watchResyncReopen() {
          if (!watchItems[watchIndex]) return null;
          const seconds = Math.max(0, Math.floor(Number(watchState?.time) || Number(watchResync.seconds) || 0));
          watchResync = { at: Date.now(), seconds };
          try { notifyQueue(null); } catch (_) {}
          try { playWatch(watchIndex, seconds); } catch (_) {}
          return seconds;
        }
        // VQ-1.20: THE PROVIDER'S OWN REASONS, as six words.
        //
        // A refused embed and a slow one used to be the same fact here -- `failed:no-media`, "This video cannot play
        // here" -- so the card could not say whether trying again could possibly help. The actor now places the page's
        // error in one class (see `providerErrorClass` there) and this is the card's half: which class means what, and
        // which two are the provider's FINAL answer for this address.
        //
        // The card owns every sentence the owner reads, in its own language (`pl.json`), which is why the actor sends a
        // word and never the page text.
        const PROVIDER_ERROR_CLASSES = ['unavailable', 'age', 'embedding-disabled', 'private', 'region', 'unknown'];
        // The classes that are permanent for the ENTRY: nothing the owner can do inside this picture will change them.
        // A region lock depends on where the owner is, not on the entry, and an age lock is exactly the case the full site
        // solves -- both keep their own sentence and are not treated as dead.
        const PROVIDER_ERROR_PERMANENT = new Set(['embedding-disabled', 'private', 'unavailable']);
        function providerErrorPermanent(name) {
          return PROVIDER_ERROR_PERMANENT.has(String(name || ''));
        }
        // The `failed:` kind for a class. `unknown` deliberately has none: an error box we could not place is reported as
        // the ordinary "player did not start" it has always been, never as a claim about WHY.
        function providerErrorKind(name) {
          const className = String(name || '');
          if (!PROVIDER_ERROR_CLASSES.includes(className) || className === 'unknown') return null;
          return 'failed:' + className;
        }
        function entryState() {
          if (!watchBrowser && !watchLease) return { kind: 'poster', reason: null };
          // VQ-1.26: an ad is not the entry, and every rule below would read it wrong. It is decided first, because a
          // pre-roll is exactly the shape of "paused at the start" (a clock at 0 that is the AD's) and a mid-roll looks
          // like a stalled or unreachable player. While it is true the card says "Ad" and nothing else: no warning, no
          // skip timer, no checkpoint, no advance.
          if (watchState.adShowing === true) return { kind: 'ad', reason: null };
          // VQ-1.21: the player stopped answering. Its own kind, because the fix is different from every other failure:
          // "did not start" means reopen from the beginning, this means reopen at the last time it told us.
          if (watchClockGaveUp(watchClockFailures)) return { kind: 'stalled', reason: 'no-answer' };
          const autoplay = watchAutoplay?.result || null;
          // VQ-1.20: a class the provider gave us is a better answer than "no media", and it arrives on the same read --
          // so it is asked first. `unknown` has no kind and falls through to the ordinary reading below, which is what
          // this card did before the classes existed.
          const providerKind = providerErrorKind(watchState.providerError);
          if (providerKind) return { kind: providerKind, reason: String(watchState.providerError) };
          // Autoplay is a historical opening diagnosis, not the present player state. A slow
          // provider can produce media after the three-read budget; a click can also start a
          // player that was initially paused. Never turn either into a permanent notice or
          // failed-skip merely because its first answer is retained for diagnostics.
          if (autoplay === 'no-media' && !watchMedia) return { kind: 'failed:no-media', reason: 'no-media' };
          if ((autoplay === 'paused-at-start' || (autoplay === 'no-media' && watchMedia)) &&
              watchState.paused === true && !(Number(watchState.time) > 0))
            return { kind: 'paused-at-start', reason: null };
          const duration = Number(watchState.duration);
          // A provider-confirmed live item can legitimately report a zero or finite DVR clock. Do not let the
          // VOD unreachable heuristic turn that clock into a failed item or an automatic failed-skip.
          if (watchState.live === true) return { kind: 'live', reason: null };
          // An element that says it is playing while its clock never moves is the old `> 6 polls` case, and it is a
          // failure — but the count is a settling signal HERE, inside the one function that decides, not a message
          // source in two places.
          if (autoplay === 'playing' && !(Number(watchState.time) > 0) && !(duration > 0) && watchPollCount > 6)
            return { kind: 'failed:unreachable', reason: 'unreachable' };
          const live = autoplay === 'playing' && !Number.isFinite(duration);
          if (live) {
            const limit = queueLiveLimitSeconds();
            // A stream has no clock to be "late" against, so the limit is measured from when this entry opened.
            const elapsed = Math.max(0, Number(watchOpenedAt) ? (Date.now() - watchOpenedAt) / 1000 : 0);
            if (limit > 0 && elapsed > limit) return { kind: 'failed:live-expired', reason: 'live-expired' };
            return { kind: 'live', reason: null };
          }
          return { kind: 'ok', reason: null };
        }
        // One console line per entry, for a failure the state reports -- the sentence itself is the card's, so the
        // owner's console and the card can never disagree. `watchFailed` is already the single log call.
        function announceEntryState() {
          const state = entryState();
          if (!entryStateFailed(state) || watchPosterWarned) return false;
          watchPosterWarned = true;
          if (state.kind === 'failed:unreachable')
            watchFailed('embed did not start', { host: 'embed', referrerSet: true, polls: watchPollCount, element: true });
          else if (state.kind === 'failed:live-expired')
            watchFailed('live did not start', { host: 'embed', polls: watchPollCount, limitSeconds: queueLiveLimitSeconds() });
          else
            watchFailed('embed did not start', { host: 'embed', referrerSet: true, polls: watchPollCount });
          return true;
        }
        function entryStateFailed(state) {
          const name = state?.kind || entryState().kind;
          return typeof name === 'string' && name.startsWith('failed:');
        }
        // ▶ is offered for a player that exists and can be started by pressing play — and NOT for one that is not there:
        // a play button on a video that refused to load is a button that lies.
        function entryStatePlaysOnPress(state) {
          const name = state?.kind || entryState().kind;
          return name === 'paused-at-start';
        }
        function entryStateNotice(state) {
          const name = state?.kind || entryState().kind;
          switch (name) {
            case 'paused-at-start': return t("Press play to start this video");
            case 'failed:no-media': return t("This video cannot play here");
            case 'failed:live-expired': return t("This stream did not start in time");
            case 'failed:unreachable': return t("Player did not start");
            // VQ-1.20: one sentence per class, because the owner's next move is different for each of them. An
            // embedding lock is the uploader's choice and no retry changes it; a region lock is the one where opening
            // the full site is worth trying; an age lock says so and nothing here can satisfy it.
            case 'failed:embedding-disabled': return t("The owner does not allow this video to be embedded");
            case 'failed:private': return t("This video is private or has been removed");
            case 'failed:region': return t("This video is not available in your country");
            case 'failed:age': return t("This video needs an age check, which this player cannot do");
            case 'stalled': return t("The player is not answering");
            case 'live': return t("Live");
            // VQ-1.26: what the card says while the provider plays an ad over the same element. It is the whole
            // message: no warning, no retry, no claim about the video's clock.
            case 'ad': return t("Ad");
            default: return '';
          }
        }
        function syncBigAvailability() {
          const card = watchCard;
          if (!card) return false;
          const button = card.querySelector('button[data-zvp-action="big"]');
          const empty = watchAudioOnly && !!watchBrowser;
          const canFallBack = !!(queueVideoSource() && typeof openEnlarged === 'function');
          const allowed = !empty || canFallBack || card.hasAttribute('data-enlarged');
          if (button) {
            button.disabled = !allowed;
            button.title = allowed ? t("Big queue view") : t("Audio only: show the picture first");
            button.setAttribute('aria-label', button.title);
          }
          card.toggleAttribute('data-big-unavailable', !allowed);
          return allowed;
        }
        // THE PLAYLIST LIVES ON THE ENLARGED PREVIEW CARD. It may only be open while that card
        // is connected, enlarged, and not collapsed by the queue. This runs on every change of
        // those three facts, so no path -- a console call, a mode switch, a teardown -- can
        // leave the panel attached to a surface that is not showing. That was the owner's
        // "playlist element crashes or is unavailable".
        function playlistHostVisible() {
          if (!box?.isConnected) return false;
          if (!box.hasAttribute('data-enlarged')) return false;
          // The queue collapses this card to its header while it owns the picture -- except in
          // audio only, where the clone is the picture (see audio-only-one-picture).
          if (box.hasAttribute('data-yielded-to-queue')) return false;
          return true;
        }
        function syncPlaylistSurface() {
          const ui = playQueue?.ui;
          if (!ui || ui.panel.hidden) return false;
          if (playlistHostVisible()) return false;
          ui.panel.hidden = true;
          ui.toggle.setAttribute('aria-expanded', 'false');
          box?.removeAttribute('data-playlist-menu');
          return true;
        }
        // ---- remembering the window's place (6j.4) ---------------------------------------
        // NO NEW SETTING. `enlarged_remember_position` already means "put the enlarged video
        // back where I left it", and `enlarged_width|height|position` already hold that place,
        // so the queue card -- the other enlarged window -- reads and writes the same three.
        // Reading is gated on the flag (default off: centred every time, exactly as before) and
        // writing happens only while the flag is on, so a card that is never remembered can
        // never overwrite the clone's own place. The zoom travels INSIDE the position object as
        // an extra field: the clone's parser reads x/y and ignores what it does not know, so a
        // remembered scale costs nobody a new preference.
        const QUEUE_BIG_PREF = 'zen.workspace.zentral.video_preview.';
        function queueBigRemembering() {
          try {
            return !!Services.prefs.getBoolPref(QUEUE_BIG_PREF + 'enlarged_remember_position', false);
          } catch (_) { return false; }
        }
        function queueBigStored() {
          if (!queueBigRemembering()) return null;
          try {
            const prefs = Services.prefs;
            const w = Number(prefs.getIntPref(QUEUE_BIG_PREF + 'enlarged_width', 1280));
            const h = Number(prefs.getIntPref(QUEUE_BIG_PREF + 'enlarged_height', 720));
            if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
            // An empty or corrupt value is the normal state of a fresh profile, not an error:
            // it falls back to the default placement instead of throwing on the way in.
            const pos = JSON.parse(prefs.getStringPref(QUEUE_BIG_PREF + 'enlarged_position', '') || 'null');
            if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y)) return null;
            const zoom = Number.isFinite(pos.zoom)
              ? Math.min(QUEUE_BIG_Z.max, Math.max(QUEUE_BIG_Z.min, pos.zoom))
              : 1;
            // A place remembered on a bigger screen is CLAMPED, not trusted -- the same reason
            // a dragged card keeps a grab-able edge on screen.
            return { rect: queueBigBounds({ x: pos.x, y: pos.y, w, h }), zoom };
          } catch (_) { return null; }
        }
        function queueBigRestore() {
          if (queueBigRect) return false;   // moved in this session: never snap it back
          const stored = queueBigStored();
          if (!stored) return false;
          queueBigRect = stored.rect;
          queueBigZoom = stored.zoom;
          if (watchCard && queueBigZoom !== 1)
            watchCard.setAttribute('data-big-zoom', String(Math.round(queueBigZoom * 100)));
          return true;
        }
        function queueBigSave() {
          if (!queueBigRect || !queueBigRemembering()) return false;
          try {
            const prefs = Services.prefs;
            const rect = queueBigBounds(queueBigRect);
            prefs.setIntPref(QUEUE_BIG_PREF + 'enlarged_width', Math.max(1, Math.round(rect.w)));
            prefs.setIntPref(QUEUE_BIG_PREF + 'enlarged_height', Math.max(1, Math.round(rect.h)));
            prefs.setStringPref(QUEUE_BIG_PREF + 'enlarged_position', JSON.stringify({
              version: 2, x: Math.round(rect.x), y: Math.round(rect.y), zoom: queueBigZoom,
            }));
            return true;
          } catch (_) { return false; }
        }
        // ---- the window follows the browser window (6j.5) --------------------------------
        // A card placed at 1200x700 near the right edge used to stay there when the window
        // shrank: half the picture and every right-hand grip ended up off screen. One
        // coalesced pass re-runs the same `queueBigBounds` the drag uses, so the window never
        // ends up somewhere its own clamp would not allow -- and it SKIPS while a gesture is in
        // flight, because re-clamping mid-drag fights the pointer that is moving the card.
        let queueBigClampTick = null;
        function queueBigStrictBounds(next) {
          const margin = 4;
          const bounded = queueBigBounds(next);
          // If the whole card fits, keep the whole card inside the viewport. The drag bounds
          // intentionally allow a partial card off-screen so its mover stays reachable; that
          // is not appropriate after the viewport itself shrinks, because the right-hand grips
          // and controls can otherwise disappear beyond the window.
          if (bounded.w <= window.innerWidth - margin * 2 && bounded.h <= window.innerHeight - margin * 2) {
            return {
              ...bounded,
              x: Math.round(Math.min(Math.max(margin, bounded.x), window.innerWidth - bounded.w - margin)),
              y: Math.round(Math.min(Math.max(margin, bounded.y), window.innerHeight - bounded.h - margin)),
            };
          }
          // On viewports too small to fit even the minimum card, retain the lenient reachable
          // grip/head guarantee from queueBigBounds rather than forcing an impossible fit.
          return bounded;
        }
        function queueBigClampNow() {
          queueBigClampTick = null;
          const card = watchCard;
          if (!card || !card.hasAttribute('data-enlarged')) return false;
          // 16.12 (owner: "big video embeded in fullscreen is verry verry laggy"). Entering fullscreen IS a native
          // resize, so this pass used to run on it -- re-reading the card's layout and writing the four custom properties
          // that size the <browser>, for a card whose fullscreen CSS is `100vw/100vh` with `!important` and which has
          // already dropped `data-big-moved`. The placement is not lost while fullscreen lasts (the enter path keeps it
          // in `_zvpFsPlacement`), so there is nothing here to correct and every write is a reflow of the picture in the
          // middle of its own transition. The pass resumes on the way out, when the placement is back.
          if (card.hasAttribute('data-enlarged-fullscreen')) return false;
          // The default placement is a function of the viewport, so a resize re-derives it; a
          // placed one is clamped. Both go through the same pass.
          if (!queueBigRect) { applyQueueBigRect(); return true; }
          if (queueBigDrag || queueBigPending) return false;
          const next = queueBigStrictBounds(queueBigRect);
          const same = ['x', 'y', 'w', 'h'].every((k) => Math.round(next[k]) === Math.round(queueBigRect[k]));
          // Write the clamped value back too: otherwise the stored geometry stays off screen and
          // the very next drag starts from a rect the pointer cannot reach.
          if (!same) {
            queueBigRect = next;
            applyQueueBigRect();
            queueBigSave();
          }
          return !same;
        }
        function queueBigClamp() {
          if (queueBigClampTick !== null) return false;
          if (typeof window.requestAnimationFrame !== 'function') return queueBigClampNow();
          // One pass per frame, not one per resize event: a window drag emits dozens.
          queueBigClampTick = window.requestAnimationFrame(queueBigClampNow);
          return true;
        }
        function queueBigForget() {
          // Reset is "back to the default place", so the remembered place has to go with it --
          // otherwise the next open would put the card straight back where it was reset from.
          if (!queueBigRemembering()) return false;
          try {
            const prefs = Services.prefs;
            prefs.setIntPref(QUEUE_BIG_PREF + 'enlarged_width', 1280);
            prefs.setIntPref(QUEUE_BIG_PREF + 'enlarged_height', 720);
            prefs.setStringPref(QUEUE_BIG_PREF + 'enlarged_position', '');
            return true;
          } catch (_) { return false; }
        }
        function queueBigDragStart(event, mode, edge) {
          const card = watchCard;
          if (!card || !card.hasAttribute('data-enlarged') || event.button !== 0) return;
          if (event.target.closest?.('button,input,select')) return;
          const start = queueBigRect || (() => {
            const r = card.getBoundingClientRect();
            return { x: r.left, y: r.top, w: r.width, h: r.height };
          })();
          queueBigDrag = { id: event.pointerId, target: event.currentTarget, mode, edge,
            x: event.clientX, y: event.clientY, start, moved: false };
          // NOT preventDefault here. The owner's second way out is "click twice again at the same
          // place": cancelling the pointerdown also cancels the compatibility mouse events, and a
          // dblclick on the head or the grip bar would never arrive. The move handler cancels
          // once the gesture is real.
          return;
        }
        // U04: HOLD SHIFT WHILE RESIZING and the window keeps the picture exactly 16:9, plus only the UI the window really
        // needs (the frame, and the controls row while it is not auto-hiding). The shape is not the window's own ratio:
        // `queueBigVideoBox` already says how big the picture is for a given window, so the height that has NO letterbox is
        // "the smallest height at which the picture is as wide as this width allows". That is searched, not derived, so the
        // lock follows whatever arrangement (below / side, chat open or not) the box picks, and can never drift from it.
        // Pure on purpose: `ctx` carries the arrangement and the viewport limits, nothing here reads the window.
        function queueBigLockedHeight(width, ctx) {
          const box = (h) => queueBigVideoBox(width, h, ctx.chat, ctx.aux, ctx.wide, ctx.auto);
          const top = Math.max(120, ctx.maxH);
          const cap = box(top).width;                 // the widest picture this width can have
          if (!(cap > 0)) return top;
          // The common arrangement (picture with the controls row under it, no chat) has a closed form: the frame, the
          // reserved controls and a 16:9 picture. Try it first; two evaluations confirm it is exactly the least height.
          // Any other arrangement (side chat, a tiny window) falls through to the search, which needs no formula.
          const guess = Math.ceil((width - (ctx.auto ? 24 : 18)) * 9 / 16 + 34 + (ctx.auto ? 0 : 190));
          if (guess > 120 && guess <= top && box(guess).width >= cap - 0.5 && box(guess - 1).width < cap - 0.5) return guess;
          let lo = 120, hi = top;
          if (box(lo).width >= cap - 0.5) return lo;
          for (let i = 0; i < 14 && hi - lo > 0.5; i++) {
            const mid = (lo + hi) / 2;
            if (box(mid).width >= cap - 0.5) hi = mid; else lo = mid;
          }
          return Math.ceil(hi);
        }
        // The same lock driven by the height (a top or bottom edge): the widest window whose locked height still fits. The
        // locked height grows with width at almost exactly 9/16, so secant steps land on it in two or three evaluations;
        // a bracket that always holds ("fits at lo, does not fit at hi") makes the answer exact even where the arrangement
        // switches and the height jumps. Each evaluation is itself a search, which is why this is not a plain bisection.
        function queueBigLockedWidth(height, ctx) {
          const at = (w) => queueBigLockedHeight(w, ctx);
          const min = 160, max = Math.max(160, ctx.maxW);
          // Virtual ends instead of two probes: 159 "fits" and max + 1 "does not", so the window range costs nothing to
          // test and the clamp below turns "nothing fits" / "everything fits" into the smallest / largest window.
          let lo = min - 1, hi = max + 1;
          let w = Math.min(hi - 1, Math.max(lo + 1, Math.round((height - 34) * 16 / 9 + 24)));
          for (let i = 0; i < 6 && hi - lo > 1; i++) {
            const err = height - at(w);
            if (err >= 0) lo = w; else hi = w;
            w = Math.min(hi - 1, Math.max(lo + 1, Math.round(w + err * 16 / 9)));
          }
          while (hi - lo > 1) {                     // finishing: always terminates, and only runs if the secant did not
            const mid = Math.floor((lo + hi) / 2);
            if (at(mid) <= height) lo = mid; else hi = mid;
          }
          return Math.min(max, Math.max(min, lo));
        }
        // A side edge drives the width, a top/bottom edge drives the height, a corner follows the width. The edge that is
        // not being dragged stays where it was (`x`/`y` move only for a west/north edge, by the size actually reached).
        function queueBigShiftRect(s0, edge, raw, ctx) {
          const side = edge.includes('e') || edge.includes('w'), end = edge.includes('n') || edge.includes('s');
          let w = Math.min(Math.max(160, raw.w), ctx.maxW), h = raw.h;
          if (side || !end) {
            h = queueBigLockedHeight(w, ctx);
            if (h > ctx.maxH) { h = ctx.maxH; w = queueBigLockedWidth(h, ctx); }
          } else {
            h = Math.min(Math.max(120, h), ctx.maxH);
            w = queueBigLockedWidth(h, ctx);
            h = queueBigLockedHeight(w, ctx);
          }
          return { x: edge.includes('w') ? s0.x + s0.w - w : s0.x, y: edge.includes('n') ? s0.y + s0.h - h : s0.y, w, h };
        }
        function queueBigDragMove(event, then) {
          if (!queueBigDrag || event.pointerId !== queueBigDrag.id) return;
          const dx = event.clientX - queueBigDrag.x;
          const dy = event.clientY - queueBigDrag.y;
          if (!queueBigDrag.moved) {
            if (Math.hypot(dx, dy) < 3) return;
            queueBigDrag.moved = true;
            try { queueBigDrag.target.setPointerCapture(queueBigDrag.id); } catch (error) { watchFailed('queueBigDragMove: capture pointer', error); }
            if (queueBigDrag.edge) watchCard?.setAttribute('data-big-resizing', 'true');
            else watchCard?.setAttribute('data-big-moving', 'true');
          }
          event.preventDefault();
          const s0 = queueBigDrag.start;
          queueBigPending = queueBigDrag.edge
            ? (() => {
                // `right` and `bottom` stay put while the top/left edge moves: the same maths
                // the enlarged clone uses, so the two surfaces feel the same.
                let { x, y, w, h } = s0;
                if (queueBigDrag.edge.includes('e')) w = s0.w + dx;
                if (queueBigDrag.edge.includes('s')) h = s0.h + dy;
                if (queueBigDrag.edge.includes('w')) { w = s0.w - dx; x = s0.x + dx; }
                if (queueBigDrag.edge.includes('n')) { h = s0.h - dy; y = s0.y + dy; }
                const b = queueBigBounds({ x, y, w, h });
                return b;
              })()
            : queueBigBounds({ ...s0, x: s0.x + dx, y: s0.y + dy });
          // U04: this handler runs per POINTER event (up to the mouse's report rate), the lock's search does not belong
          // here. It only records that Shift is held; `queueBigTakePending` resolves it once, in the frame callback.
          queueBigLock = queueBigDrag.edge && event.shiftKey === true ? { s0, edge: queueBigDrag.edge } : null;
          if (queueBigTick === null && typeof window.requestAnimationFrame === 'function')
            queueBigTick = window.requestAnimationFrame(() => {
              queueBigTick = null;
              if (!queueBigPending) return;
              queueBigRect = queueBigTakePending();
              applyQueueBigRect();
            });
          else if (queueBigTick === null) { queueBigRect = queueBigTakePending(); applyQueueBigRect(); }
        }
        // The pending rect, with the Shift lock applied when one was asked for. Called from the frame callback, the
        // no-rAF fallback and the end of the gesture, so the final rect is locked the same way as every frame before it.
        function queueBigTakePending() {
          const rect = queueBigPending, lock = queueBigLock, card = watchCard;
          queueBigPending = null; queueBigLock = null;
          if (!rect || !lock || !card) return rect;
          // The limits come from the same clamp the plain resize uses, so a locked window can never be larger than a free
          // one could be.
          const limit = queueBigBounds({ x: 0, y: 0, w: 1e6, h: 1e6 });
          return queueBigBounds(queueBigShiftRect(lock.s0, lock.edge, { w: rect.w, h: rect.h }, {
            chat: !!queueChatSurface, aux: card.getAttribute('data-big-aux'), wide: card.hasAttribute('data-big-wide'),
            auto: card.hasAttribute('data-big-controls-auto'), maxW: limit.w, maxH: limit.h }));
        }
        function queueBigDragEnd() {
          if (!queueBigDrag) return;
          const drag = queueBigDrag;
          queueBigDrag = null;
          if (queueBigPending) queueBigRect = queueBigTakePending();
          queueBigLock = null;
          watchCard?.removeAttribute('data-big-moving');
          watchCard?.removeAttribute('data-big-resizing');
          if (!drag.moved) {
            // Even a click/no-op gesture can overlap a viewport resize that was deferred above.
            queueBigClampNow();
            return;
          }
          try { drag.target.releasePointerCapture(drag.id); } catch (error) { watchFailed('queueBigDragEnd: release pointer', error); }
          // A viewport resize can arrive during a drag, when the scheduled clamp deliberately
          // stands down. Apply the strict post-gesture clamp now so the card cannot remain
          // stranded beyond the resized window.
          if (queueBigRect) queueBigRect = queueBigStrictBounds(queueBigRect);
          applyQueueBigRect();
          queueBigSave();
        }
        function mountQueueBigGrips() {
          const card = watchCard;
          if (!card || card.hasAttribute('data-grips')) return false;
          card.setAttribute('data-grips', 'true');
          // One delegated set of listeners on the card: eight edges plus the grip bar, no
          // per-handle wiring and nothing added to the stage.
          for (const edge of ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se']) {
            const grip = document.createElement('div');
            grip.className = 'zvp-queue-grip';
            grip.dataset.edge = edge;
            grip.setAttribute('aria-hidden', 'true');
            card.append(grip);
          }
          const mover = document.createElement('div');
          mover.className = 'zvp-queue-mover';
          mover.setAttribute('aria-hidden', 'true');
          mover.title = t("Drag to move");
          card.append(mover);
          const zoom = document.createElement('div');
          zoom.className = 'zvp-queue-bigscale';
          const minus = document.createElement('button');
          const label = document.createElement('button');
          const plus = document.createElement('button');
          minus.type = label.type = plus.type = 'button';
          minus.textContent = '−'; plus.textContent = '+';
          label.textContent = t("Fit");
          minus.title = t("Smaller"); plus.title = t("Bigger");
          label.title = t("Reset size and position");
          minus.setAttribute('aria-label', minus.title);
          plus.setAttribute('aria-label', plus.title);
          label.setAttribute('aria-label', label.title);
          minus.addEventListener('click', () => queueBigZoomBy(-QUEUE_BIG_Z.step));
          plus.addEventListener('click', () => queueBigZoomBy(QUEUE_BIG_Z.step));
          label.addEventListener('click', queueBigReset);
          // VQ-3b.3: fullscreen lives beside the scale controls, because they are the same "how big is this window"
          // question. One icon, one title that names the action (small icon buttons with a hover title, the module's
          // own rule), and `aria-pressed` so the state is readable without the title.
          const fullscreen = document.createElement('button');
          fullscreen.type = 'button';
          fullscreen.className = 'zvp-queue-fullscreen';
          fullscreen.textContent = '⛶';
          fullscreen.setAttribute('data-zvp-action', 'fullscreen');
          syncQueueFullscreenButton(fullscreen);
          fullscreen.addEventListener('click', () => {
            queueFullscreen(!queueFullscreenFrom());
            syncQueueFullscreenButton(fullscreen);
          });
          zoom.append(minus, label, plus, fullscreen);
          card.append(zoom);
          const pick = (event) => {
            const grip = event.target.closest?.('.zvp-queue-grip');
            if (grip) { queueBigDragStart(event, 'resize', grip.dataset.edge); return; }
            if (event.target.closest?.('.zvp-queue-mover')) { queueBigDragStart(event, 'move', ''); }
          };
          card.addEventListener('pointerdown', pick, true);
          card.addEventListener('pointermove', queueBigDragMove, true);
          // The card can be replaced and mountQueueBigGrips called again. Keep one window-level
          // end-listener set per feature instance, not one set per card generation.
          if (!queueBigDragEndInstalled) {
            const onWindowBlur = (event) => {
              // Capture sees blur from every descendant too; only losing focus from the browser
              // window itself ends a drag.
              if (event.target !== window) return;
              queueBigDragEnd(event);
            };
            window.addEventListener('pointerup', queueBigDragEnd, true);
            window.addEventListener('pointercancel', queueBigDragEnd, true);
            window.addEventListener('blur', onWindowBlur, true);
            queueBigCleanups.push(
              () => window.removeEventListener('pointerup', queueBigDragEnd, true),
              () => window.removeEventListener('pointercancel', queueBigDragEnd, true),
              () => window.removeEventListener('blur', onWindowBlur, true),
            );
            queueBigDragEndInstalled = true;
          }
          return true;
        }
        // Double-click on the picture asks for the big view -- except where the embed lives,
        // because that surface never delivers the event to us (it belongs to the provider).
        function bindQueueDoubleClick() {
          const card = watchCard;
          if (!card || card.hasAttribute('data-dbl')) return false;
          card.setAttribute('data-dbl', 'true');
          card.addEventListener('dblclick', (event) => {
            if (event.target.closest?.('button,input,select')) return;
            const big = card.hasAttribute('data-enlarged');
            // ON THE WAY IN: the picture (or the head) asks for the window. On the way OUT: the
            // same double-click anywhere that is not a control does it too -- the owner's "if I
            // open it by mistake, clicking twice again at the same relevant space should turn it
            // off". The grip bar and the resize edges count as that space, not as controls: they
            // have no action of their own beyond the drag, which is already cancelled by then.
            if (!big) {
              // Inside the stage the target is the poster or a strip; the <browser> itself cannot
              // be reached from here, and that is the one place a double-click is unavailable.
              if (!event.target.closest?.('.zvp-queue-stage, .zvp-card-head')) return;
              setQueueBig(true);
              return;
            }
            if (event.target.closest?.('.zvp-queue-bigscale')) return; // smaller/fit/bigger
            // Leaving must work from the head (always reachable), the frame, or the picture area
            // the poster still owns. A double-click on the toolbar row is the owner asking for a
            // button, not for the window to vanish.
            const leaving = event.target.closest?.('.zvp-card-head, .zvp-queue-stage, .zvp-queue-mover, .zvp-queue-grip');
            if (!leaving) return;
            setQueueBig(false);
          }, true);
          return true;
        }
        // VQ-3b.3 (owner request): FULLSCREEN FOR THE BIG PICTURE.
        //
        // There is one fullscreen path in this module already -- `video/enlarge`'s `toggleFullscreen()`, which owns
        // `window.fullScreen` and remembers whether it was the one who set it (`ownedFullscreen`). The card cannot call
        // that function (it is private to the preview's controller and acts on `#zentral-video-preview`), so it goes
        // through the SAME controller by the one door that controller exports: `enlarged.toggleFullscreen()`. That is
        // the whole anti-drift measure: one state machine for the window's fullscreen, two surfaces asking it.
        //
        // The fallback below is not a second design; it is the same rule -- set the attribute, set `window.fullScreen`
        // only if it was ours to set, and undo only what was ours -- for the case where the controller is absent. It
        // exists because a surface that offers a button must do something on a build without that module, and it is
        // tested in both directions (we owned it / someone else did).
        //
        // PERFORMANCE (the owner's "watch out for performance of it"): nothing here runs on a clock. Entering writes four
        // properties and asks for one native window state; leaving restores them. No interval, no frame loop, no zoom
        // change, no ResizeObserver -- the only re-layout is the one the browser performs natively when the window leaves
        // fullscreen, which has to happen anyway. The measured comparison is VQ-3b.4's probe run, not a claim here.
        function queueFullscreenFrom() {
          return !!(watchCard && watchCard.hasAttribute("data-enlarged-fullscreen"));
        }
        function queueFullscreenLabel() {
          return queueFullscreenFrom() ? t("Exit fullscreen") : t("Fullscreen");
        }
        // 16.13: ONE PLACE owns the head control. Every door into fullscreen -- the ⛶, `f`, Escape, the head's own
        // button, and leaving the big view -- ends up here, so the sync is done once, on the way out of the state
        // machine, instead of at each call site (where the next door added would forget it). It writes nothing when
        // nothing changed, so this is not a new writer on a hot path: `queueFullscreen` already returns early for a
        // request that matches the current state.
        function queueFullscreen(on) {
          const changed = queueFullscreenSwitch(on);
          if (changed) { try { syncQueueFullscreenState(); } catch (_) {} }
          return changed;
        }
        function queueFullscreenSwitch(on) {
          const card = watchCard;
          if (!card || disposed) return false;
          const want = !!on;
          if (want === queueFullscreenFrom()) return true;
          if (want && watchAudioOnly && watchBrowser) {
            // The stage is height 0 in that state: a fullscreen window would be a black screen with a toolbar.
            try { notifyQueue(t("Show the picture first: this item is audio only")); } catch (_) {}
            return false;
          }
          if (want) {
            // Remember the geometry we are leaving, so the way back is exact even if the native switch reflows.
            try {
              const r = card.getBoundingClientRect();
              card._zvpFsRect = { left: r.left, top: r.top, width: r.width, height: r.height };
            } catch (_) { card._zvpFsRect = null; }
            let delegated = false;
            try {
              const controller = window.ZentralVideoPreview?.enlarged;
              if (controller && typeof controller.toggleFullscreen === "function") {
                controller.toggleFullscreen();
                delegated = true;
              }
            } catch (_) {}
            // Which path entered, so the exit knows which one to undo. Without this the two are guessed from
            // `_zvpFsOwned`, which cannot tell "the controller entered" from "someone else was already fullscreen".
            card._zvpFsDelegated = delegated;
            // VQ-6.16: the placed-window rule (`[data-enlarged][data-big-moved]`: left/top/width/height with `!important`)
            // is the one that sizes an enlarged card, and `applyQueueBigRect()` sets `data-big-moved` on EVERY enlarged
            // card. The fullscreen rule carries fewer attributes, so it could never win -- the card stayed a placed
            // window of its old size inside a fullscreen browser. Remember the placement, drop it while fullscreen
            // lasts, and put it back on the way out.
            card._zvpFsPlacement = {
              moved: card.hasAttribute('data-big-moved'),
              x: card.style?.getPropertyValue?.('--zvp-big-x') || '',
              y: card.style?.getPropertyValue?.('--zvp-big-y') || '',
              w: card.style?.getPropertyValue?.('--zvp-big-w') || '',
              h: card.style?.getPropertyValue?.('--zvp-big-h') || '',
            };
            card.removeAttribute('data-big-moved');
            // Fullscreen starts with the playlist expanded, but must not change the normal view's preference.
            const playlist = card.querySelector?.('.zvp-queue-details');
            if (playlist) { card._zvpFsPlaylistWasOpen = !!playlist.open; playlist.open = true; }
            card.setAttribute("data-enlarged-fullscreen", "true");
            if (!delegated) {
              card._zvpFsOwned = !window.fullScreen;
              if (card._zvpFsOwned) { try { window.fullScreen = true; } catch (_) {} }
            }
            return true;
          }
          let delegated = false;
          try {
            // VQ-6.16: this condition is NOT symmetrical with the enter path, and must not be. `_zvpFsOwned` is only
            // set by the fallback, so it says "the fallback switched the window". If that is what happened, asking the
            // controller to TOGGLE would switch it INTO fullscreen (its own state is still false) and leave the window
            // state on. So: delegate only when the delegation was what entered, and undo the fallback's own switch
            // otherwise. The symmetric case -- controller present at both ends -- is covered by the test file.
            // VQ-6.16: undo with the path that entered. `_zvpFsDelegated` is written by the enter path in this session;
            // for a fullscreen that predates it, the old rule still holds (`_zvpFsOwned` means the fallback switched it).
            const controller = window.ZentralVideoPreview?.enlarged;
            const enteredByController = card._zvpFsDelegated === true
              || (card._zvpFsDelegated === undefined && card._zvpFsOwned === undefined);
            if (enteredByController && controller && typeof controller.toggleFullscreen === "function") {
              controller.toggleFullscreen();
              delegated = true;
            }
          } catch (_) {}
          card.removeAttribute("data-enlarged-fullscreen");
          const playlist = card.querySelector?.('.zvp-queue-details');
          if (playlist && typeof card._zvpFsPlaylistWasOpen === 'boolean') playlist.open = card._zvpFsPlaylistWasOpen;
          delete card._zvpFsPlaylistWasOpen;
          // VQ-6.16: the placement comes back exactly as it was, attribute included -- fullscreen borrows the geometry,
          // it does not consume it, so the next drag starts from the rect the owner left.
          const placement = card._zvpFsPlacement;
          card._zvpFsPlacement = null;
          if (placement && placement.moved) {
            card.setAttribute('data-big-moved', 'true');
            try {
              for (const key of ['x', 'y', 'w', 'h']) {
                const value = placement[key];
                if (value) card.style?.setProperty?.('--zvp-big-' + key, value);
              }
            } catch (_) {}
          }
          // Undo ONLY what this card set. A fullscreen the owner had for another reason survives.
          if (!delegated && card._zvpFsOwned) { try { window.fullScreen = false; } catch (_) {} }
          card._zvpFsOwned = undefined;
          card._zvpFsDelegated = undefined;
          const saved = card._zvpFsRect;
          card._zvpFsRect = null;
          if (saved) {
            // The rect is CSS-owned; the restored values are the ones it had before, so the next `applyQueueBigRect()`
            // (drag, resize, a stored position) lands where the owner left it, not where fullscreen pushed it.
            try {
              card.style.setProperty("--zvp-big-w", Math.round(saved.width) + "px");
              card.style.setProperty("--zvp-big-h", Math.round(saved.height) + "px");
            } catch (_) {}
          }
          try { applyQueueBigRect(); } catch (error) { watchFailed('fullscreen exit: restore big geometry', error); }
          try { watchControls(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.paint', error); }
          return true;
        }
        function queueExitFullscreen() {
          if (!queueFullscreenFrom()) return false;
          return queueFullscreen(false);
        }
        // 16.13: the exit control lives in the head (see where it is built). One function keeps its three states
        // honest, and it is called from every place the state can change: the toggle, the Escape key, the `f` key and
        // leaving the big view. The head itself must stay on screen in fullscreen, so it is the one piece of furniture
        // the fullscreen rule keeps; this control is why. It writes nothing when nothing changed.
        function syncQueueFullscreenState() {
          const card = watchCard;
          if (!card) return false;
          const control = card.querySelector?.('.zvp-queue-exit-fullscreen');
          if (!control) return false;
          const inside = queueFullscreenFrom();
          if (control.hidden !== !inside) control.hidden = !inside;
          const label = t("Exit fullscreen");
          if (inside && control.title !== label) {
            control.title = label;
            control.setAttribute("aria-label", label);
          }
          const pressed = inside ? "true" : "false";
          if (control.getAttribute?.("aria-pressed") !== pressed) control.setAttribute("aria-pressed", pressed);
          return true;
        }
        function syncQueueFullscreenButton(button) {
          if (!button) return false;
          const label = queueFullscreenLabel();
          if (button.title !== label) {
            button.title = label;
            button.setAttribute("aria-label", label);
          }
          button.setAttribute("aria-pressed", queueFullscreenFrom() ? "true" : "false");
          return true;
        }
        // VQ-3b.1 (owner report): THE BIG CARD MUST NOT WEAR THE CHROME'S STATE.
        //
        // `playWatch()` mounts the card with `box.after(watchCard)` -- inside the Zen sidebar, in the browser window's
        // own document. The `<browser>` therefore paints in that document's stacking and painting contexts, so a
        // translucency rule for an unfocused window, a `filter`, an `opacity` transition while a panel slides, or a
        // `transform` on any ancestor reaches the video. Zentral's own panels are styled that way on purpose
        // (`ZentralPanels.css:324-327`, `ZentralBrowserIntegrations.css:680`), so this is a real path, not a worry.
        //
        // The card is NOT moved: it keeps its parent, its lease, its observers and its geometry maths. Instead its own
        // surface goes into the browser's TOP LAYER while it is enlarged -- the one place in this document that no
        // ancestor's `opacity`, `filter` or `transform` and no `overflow:hidden` can reach. The top layer's stacking
        // context is the card's now, which is exactly "big view is its own surface". The CSS then pins the three
        // properties per-property (`revert`, never `inherit`) so an ancestor that does reach it still cannot dim it.
        //
        // `popover` is set even when `showPopover` is missing or throws: in this window the attribute is what places an
        // element in the top layer, and a browser without the method simply keeps today's fixed-element behaviour --
        // which is why neither branch is treated as a failure.
        // 16.11 (owner: "big video embeded is only visible when zen sidebar is visible").
        //
        // THE TOP LAYER WAS NOT ENOUGH, and this is why. `playWatch()` builds the card with `box.after(watchCard)`,
        // where `box` is `#zentral-video-preview` inside the Zen sidebar. When the sidebar is collapsed that whole
        // subtree is `display:none`, and the top layer does not fix that: an element promoted to the top layer whose
        // ANCESTOR is not rendered is still not rendered. `revert` on opacity/filter/transform answers a dimmed
        // ancestor, not an unrendered one.
        //
        // So the enlarged card is ADOPTED by a host that is a direct child of `<html>` -- the one element in this
        // document no sidebar rule can reach. The move is deliberate about the two things that make it safe:
        //   - `adoptNode()` moves the node itself (no clone), so the embedded <browser>, its own document, the lease,
        //     the MutationObserver and every listener stay on the same nodes. This module deliberately never reparents
        //     the browser (`watchControls()`'s own comment), and nothing here does: the CARD travels, the browser stays
        //     inside it.
        //   - the place it came from is remembered, and leaving the big view puts it back exactly where it was, so the
        //     small card is still the sidebar's card.
        // A popover already lives in the top layer, so when the card is one the adoption is skipped entirely: a
        // top-layer element is not clipped, and moving it would be a DOM write for nothing.
        let watchCardHome = null;
        function queueBigHost() {
          let host = document.getElementById('zentral-video-big-host');
          if (host) return host;
          host = document.createElement('div');
          host.id = 'zentral-video-big-host';
          // No layout of its own: the card is `position:fixed` with its own z-index, so this element must not be a
          // containing block, a clip, or a flex parent.
          host.style.cssText = 'display:contents';
          (document.documentElement || document.body)?.append(host);
          return host;
        }
        // A note that survives the OW-155 rewrite, because the same distinction decides the EXIT path: `queueTopLayer()`
        // sets `popover="manual"` even when `showPopover` is missing or refused (deliberate -- the attribute alone places
        // an element in Zen), so the attribute says "asked", not "rendered". `:popover-open` is the only honest question
        // about whether the card is really in the top layer, and `queueTopLayer` asks it before `hidePopover()`.
        //
        // It is NOT a question about whether the card may stay inside the sidebar. That was the OW-155 bug: see below.
        function queueBigAdopt() {
          const card = watchCard;
          if (!card || !card.parentNode) return false;
          // OW-155: ADOPTION IS ABOUT INHERITANCE, NOT PAINTING.
          //
          // This used to skip when the card was already a popover ("the top layer is enough there"). The owner's paste
          // of 2026-12-06 proved that premise false: the card was `popover=true` and STILL `visibility:hidden`, because
          // every ancestor up to `#navigator-toolbox` was hidden and `visibility` is INHERITED. The top layer changes how
          // an element paints; it does not change who it inherits from. So the one case that needed adoption most -- a
          // card that really is in the top layer while still living inside Zen's compact sidebar -- was the one skipped.
          //
          // The only question is therefore the PARENT. If Big is on, the card leaves the sidebar's subtree, popover or
          // not; the top layer is a second, independent reason for it to be above everything else.
          // AUD-04: the answer means "THE CARD IS IN THE HOST", not "this call moved it". A card that is already there is
          // a success -- otherwise a second press reported a failure it did not have, and `setQueueBig` (which now stops
          // on false) would have refused a window that was already open.
          if (card.parentNode.id === 'zentral-video-big-host') return true;
          const host = queueBigHost();
          if (!host) return false;
          if (host.contains?.(card)) return true;
          watchCardHome = { parent: card.parentNode, next: card.nextSibling || null };
          // OW-158: ATOMIC FIRST, and AUD-01 makes it atomic ONLY. `moveBefore()` keeps every stateful descendant alive --
          // which is the whole point, because the stage holds a remote <browser> whose browsing context an ordinary
          // insertion destroys. The preview has always done exactly this (`controllers/ZentralVideoEnlarge.js`, "Atomic
          // preview move unavailable"); the card did not, and the owner's report is the difference ("the video preview
          // behaves as it should"). The old fallback ("a dead picture is better than no window at all") is gone: while a
          // player is live the move is refused and reported, because a window showing a corpse is not a window.
          if (!moveCardKeepingPlayer(card, host, null)) { watchCardHome = null; return false; }
          return true;
        }
        // AUD-01: ONE MOVE FUNCTION, BOTH DIRECTIONS.
        //
        // `queueBigAdopt()` was atomic and `queueBigReturn()` was a plain `insertBefore` -- so the video survived ⛶ and
        // died on ⇤, and `ZentralMediaPlayer.open()` then "rebuilt the entry", which the owner saw as the picture
        // restarting or going white when it came back to the sidebar.
        //
        // The preview has always done this right (`controllers/ZentralVideoEnlarge.js`, `close()`): `moveBefore` and
        // NOTHING ELSE. Its comment -- "Atomic preview move unavailable" -- is the decision this function now follows
        // for a LIVE player: when the platform cannot move the element atomically, the honest answer is to leave the
        // card where it is and report it, not to insert it and silently destroy the picture. A poster card (no lease)
        // has no browsing context to lose, so it may still travel the cheap way.
        //
        // There is deliberately NO flag to force the destructive path: a caller that wants one is a caller that has
        // decided a dead picture is acceptable, and that decision belongs to the user, not to a parameter.
        function moveCardKeepingPlayer(card, parent, before, receiver = undefined) {
          if (!card || !parent) return false;
          const stageBrowser = card.querySelector?.('.zvp-queue-browser') || null;
          // A receiver may outlive its recorded reference: inspect the subtree as well.
          const previewBrowserInCard = receiver !== undefined ? (receiver || card.querySelector?.('browser') || null) : null;
          const live = receiver !== undefined ? !!previewBrowserInCard : !!(watchLease && (stageBrowser || watchBrowser));
          let previewPreparationError = null;
          try {
            for (const browser of [stageBrowser, previewBrowserInCard])
              if (browser) window.ZentralMediaPlayer?.preserveAcrossMoves?.(browser);
          } catch (error) {
            if (receiver !== undefined) previewPreparationError = error;
            else watchFailed('could not prepare player for an atomic move', error);
          }
          if (previewBrowserInCard && typeof previewBrowserInCard.connectedMoveCallback !== 'function') {
            watchFailed('preview stayed put: its receiver cannot be moved atomically', previewPreparationError);
            return false;
          }
          if (previewPreparationError) watchFailed('could not prepare preview receiver for an atomic move', previewPreparationError);
          // A newly created, browser-free node is not connected, so moveBefore cannot accept it.
          if (card.isConnected === false && !live) {
            try { parent.insertBefore(card, before || null); return true; }
            catch (error) { watchFailed('new card could not be placed', error); return false; }
          }
          let previewMoveError = null;
          if (typeof parent.moveBefore === 'function') {
            try { parent.moveBefore(card, before || null); return true; } catch (error) {
              if (receiver !== undefined) previewMoveError = error;
              else watchFailed('big card could not be moved atomically', error);
            }
          }
          if (live) {
            // A preview remount must not alter the neighbouring queue's notice.
            if (receiver !== undefined) {
              watchFailed('preview stayed put: atomic move unavailable', previewMoveError);
              return false;
            }
            // AUD-01: the destructive fallback is a defect for a playing picture -- refuse and say so, once.
            watchFailed('big card stayed put: this build cannot move a playing embed atomically');
            try { notifyQueue(t("The big view needs an atomic move, which this build does not have; the player stayed put")); }
            catch (error) { watchFailed('moveCardKeepingPlayer: notify atomic move refusal', error); }
            return false;
          }
          try { parent.insertBefore(card, before || null); return true; } catch (error) {
            watchFailed('big card could not be placed at all', error);
            return false;
          }
        }
        function queueBigReturn() {
          const card = watchCard, home = watchCardHome;
          if (!card || !home) return false;
          watchCardHome = null;
          // The sidebar may have rebuilt itself while the card was away: a stale parent means "put it back where the
          // small card belongs", not "drop it". `box` is the anchor the sidebar mount uses.
          const parent = home.parent?.isConnected ? home.parent : (box?.parentNode || null);
          if (!parent) return false;
          const next = home.next?.isConnected && home.next.parentNode === parent ? home.next : null;
          if (!moveCardKeepingPlayer(card, parent, next)) {
            // The card could not be moved without killing the picture, so it stays where it is and the caller learns
            // that leaving Big did not happen. `watchCardHome` is restored so the next press can try again.
            watchCardHome = home;
            return false;
          }
          return true;
        }
        // OW-159 (owner: "＋ does nothing, like it got bugged in limbo… only the border of one player is visible, and when
        // it is closed it makes this bugged state"). ADOPTION IS DECIDED BY THE PARENT (OW-155), so the attributes can
        // describe a window that does not exist: `data-enlarged` while the card is still in the sidebar, or a
        // `popover="manual"` with no enlargement at all. In that state the card is positioned by the big-view variables,
        // its stage and grips belong to a window nobody placed, and the first press that lands on the bare frame does
        // nothing -- which reads as "the button is broken".
        //
        // One rule, stated once: THE ATTRIBUTES MAY ONLY DESCRIBE THE DOM THAT EXISTS.
        //   - enlarged but not a popover          -> the window exists, so give it its top layer back
        //   - enlarged/popped but not in the host -> it never left the sidebar, so it is not a window: undo both
        //   - a popover with no enlargement       -> a stray layer over the page: close it
        // Returns true when it changed anything, so a caller can tell "was already consistent" from "I repaired it".
        function queueBigNormalize() {
          const card = watchCard;
          if (!card) return false;
          const host = (() => { try { return queueBigHost(); } catch (error) { watchFailed('queueBigNormalize: find host', error); return null; } })();
          const adopted = !!host && card.parentNode === host;
          const enlarged = card.hasAttribute('data-enlarged');
          // AUD-02: `popover="manual"` says the card ASKED for the top layer; `:popover-open` says it is IN it. The
          // normalizer asked the attribute, so a card whose popover had been closed by a move read as "promoted" and
          // the missing half was never restored -- the "paints under something" family. Ask the honest question.
          const asked = card.getAttribute('popover') === 'manual';
          const opened = asked && (() => { try { return typeof card.matches === 'function' ? card.matches(':popover-open') : true; } catch (error) { watchFailed('queueBigNormalize: inspect popover', error); return true; } })();
          const popped = asked;
          let changed = false;
          if (enlarged && adopted && asked && !opened) {
            // It is a window and it is meant to be in the top layer, but the move closed the popover: put it back.
            try { if (typeof card.showPopover === 'function') card.showPopover(); changed = true; } catch (error) { watchFailed('queueBigNormalize: show popover', error); }
          }
          if (enlarged && !popped) {
            // The window is real (it is either in the host or about to be), so the missing half is its top layer.
            try { queueTopLayer(true); changed = true; } catch (error) { watchFailed('queueBigNormalize: restore top layer', error); }
          }
          if ((enlarged || popped) && !adopted && card.parentNode) {
            // Not a window at all: it never left the sidebar. Leaving the attributes on is what the owner sees as a frame
            // that cannot be used, so they go, and the card returns to being the sidebar's card.
            if (card.hasAttribute('data-enlarged')) { card.removeAttribute('data-enlarged'); changed = true; }
            if (card.hasAttribute('data-big-moved')) { card.removeAttribute('data-big-moved'); changed = true; }
            try { queueExitFullscreen(); } catch (error) { watchFailed('queueBigNormalize: exit fullscreen', error); }
            if (popped) { try { queueTopLayer(false); changed = true; } catch (error) { watchFailed('queueBigNormalize: remove top layer', error); } }
          } else if (popped && !enlarged && !adopted) {
            try { queueTopLayer(false); changed = true; } catch (error) { watchFailed('queueBigNormalize: remove stray top layer', error); }
          }
          if (!card.hasAttribute('data-enlarged')) {
            for (const name of ['data-big-aux', 'data-big-wide']) {
              if (card.hasAttribute(name)) { card.removeAttribute(name); changed = true; }
            }
          }
          return changed;
        }
        function queueTopLayer(on) {
          const card = watchCard;
          if (!card) return false;
          if (on) {
            if (card.getAttribute("popover") === "manual") return false;
            try { card.setAttribute("popover", "manual"); } catch (error) { watchFailed('queueTopLayer: set popover attribute', error); return false; }
            try { if (typeof card.showPopover === "function" && !card.matches(":popover-open")) card.showPopover(); } catch (error) { watchFailed('queueTopLayer: show popover', error); }
            return true;
          }
          const was = card.hasAttribute("popover");
          try { if (typeof card.hidePopover === "function" && card.matches(":popover-open")) card.hidePopover(); } catch (error) { watchFailed('queueTopLayer: hide popover', error); }
          try { card.removeAttribute("popover"); } catch (error) { watchFailed('queueTopLayer: remove popover attribute', error); }
          return was;
        }
        function setQueueTopLayer(on) { return queueTopLayer(!!on); }
        function setQueueBig(on) {
          const card = watchCard;
          if (!card || disposed) return false;
          // OW-159: BEFORE the decision. A stale `data-enlarged` would make every check below answer for a window that is
          // not there, and the press would do nothing at all.
          try { queueBigNormalize(); } catch (error) { watchFailed('setQueueBig: normalize before transition', error); }
          const big = !!on;
          if (!big) {
            card.removeAttribute('data-big-controls-auto');
            const control = card.querySelector?.('.zvp-queue-big-controls');
            if (control) {
              control.setAttribute('aria-pressed', 'false');
              control.title = t("Auto-hide video controls");
              control.setAttribute('aria-label', control.title);
            }
          }
          if (big) {
            // EMBEDDED FIRST. The big view used to be the enlarged clone and nothing else --
            // `enterBigPreview()` switches the preview to the queue's source and enlarges it --
            // so asking for it with the embed playing either replaced the player or, when the
            // clone was unavailable, did nothing at all while the button claimed otherwise.
            // The owner wants the embed itself in the big view, movable and resizable, so the
            // card enlarges first; the clone path is only for a queue that has no element yet.
            if (!watchBrowser && enterBigPreview()) {
              card.setAttribute('data-enlarged-via-preview','true');
              // The preview enlarged ITS box; this card is not a window, so it must not keep the attributes of one.
              try { queueBigNormalize(); } catch (error) { watchFailed('setQueueBig: normalize preview transition', error); }
              watchControls();
              return true;
            }
          } else if (leaveBigPreview() || card.hasAttribute('data-enlarged-via-preview')) {
            // VQ-3b.3: fullscreen belongs to the big view; it cannot outlive it.
            try { queueExitFullscreen(); } catch (error) { watchFailed('setQueueBig: exit fullscreen for preview', error); }
            card.removeAttribute('data-enlarged-via-preview');
            card.removeAttribute('data-enlarged');
            watchControls();
            return true;
          }
          // VQ-3b.3: leaving the big view leaves fullscreen FIRST, so the card is never "back in the sidebar" and
          // fullscreen at the same time. Entering leaves it alone.
          if (!big) { try { queueExitFullscreen(); } catch (error) { watchFailed('setQueueBig: exit fullscreen', error); } }
          card.toggleAttribute("data-enlarged", big);
          card.toggleAttribute('data-big-controls-auto', big && queueBigControlsAuto);
          card.querySelector?.('.zvp-queue-big-controls')?.syncPressed?.();
          // AUD-02: MOVE FIRST, PROMOTE SECOND.
          //
          // It used to be the other way round (`setQueueTopLayer(big)` and then adoption), and that is wrong in both
          // directions of the same rule: removing a showing popover from its parent CLOSES it (the HTML popover rule),
          // so the fallback insertion left the card in the host with `popover="manual"` and no top layer at all --
          // and `queueBigNormalize()` believed the attribute instead of `:popover-open`. The preview has always done it
          // in this order (`controllers/ZentralVideoEnlarge.js`: `root.moveBefore(box, null)` and only then
          // `box.showPopover()`), which is where the order comes from.
          //
          // On the way out the order follows the same rule: the card returns to the sidebar while it still wears its
          // popover, then the layer is dropped -- a `hidePopover()` on a card that has already left the top layer by
          // being moved would be a second, ignorable instruction.
          if (big) {
            // 16.11: it leaves the sidebar's subtree, which the top layer cannot do for it -- OW-155: not even for a
            // card that IS a popover, because `visibility` is inherited (see `queueBigAdopt`).
            let adopted = false;
            try { adopted = queueBigAdopt(); } catch (error) { watchFailed('big view could not adopt the card', error); }
            // VQ-3b.1: the surface enters the top layer WITH the big view, after the move. Before the geometry code,
            // so the window is measured and placed in the context it will be drawn in.
            if (adopted) {
              try { setQueueTopLayer(true); } catch (error) { watchFailed('big view could not enter the top layer', error); }
              // AUD-02: the attribute says "asked"; `:popover-open` says "rendered". Report the difference once, so a
              // card that is in the host but not in the top layer is a visible failure instead of a mystery z-index.
              const rendered = (() => { try { return !card.showPopover || card.matches(':popover-open'); } catch (error) { watchFailed('setQueueBig: inspect popover', error); return true; } })();
              if (!rendered) watchFailed('big card is in the host but not in the top layer');
            } else {
              // AUD-04: A FAILED ADOPTION IS A FAILED PRESS. The answer used to be thrown away, so the function carried on
              // -- it opened the geometry of a window that does not exist, closed the playlist panel, and returned
              // `true` while the final normalizer removed `data-enlarged`. The owner's experience was a button that
              // does nothing plus a panel that had been closed for nothing. Undo, say so once, and stop BEFORE the
              // geometry and before the panel.
              card.removeAttribute('data-enlarged');
              card.removeAttribute('data-big-moved');
              try { setQueueTopLayer(false); } catch (error) { watchFailed('setQueueBig: undo top layer', error); }
              try { queueExitFullscreen(); } catch (error) { watchFailed('setQueueBig: exit fullscreen after refusal', error); }
              watchFailed('big view could not take the card out of the sidebar');
              try { notifyQueue(t("The big view could not open: the player stayed in the sidebar")); } catch (error) { watchFailed('setQueueBig: notify refusal', error); }
              try { watchControls(); } catch (error) { watchFailed('setQueueBig: refresh controls after refusal', error); }
              return false;
            }
          } else {
            try { queueBigReturn(); } catch (error) { watchFailed('big view could not return the card', error); }
            try { setQueueTopLayer(false); } catch (error) { watchFailed('big view could not leave the top layer', error); }
          }
          // The row's own big-view icon becomes "back to sidebar": one control, one path,
          // no second wording of the same action on the card.
          if (big) {
            try { card.focus?.({ preventScroll: true }); } catch (error) { watchFailed('setQueueBig: focus card', error); }
            // A second, different meaning for the big view: it is a window now, so it takes the
            // stored geometry (or the default placement) and the provider's UI is scaled by the
            // one zoom value instead of being pinned at 100 %.
            try { queueBigRestore(); } catch (error) { watchFailed('setQueueBig: restore geometry', error); }
            try { applyQueueBigRect(); } catch (error) { watchFailed('setQueueBig: apply geometry', error); }
            if (watchBrowser) { try { applyQueueZoom(watchBrowser); } catch (error) { watchFailed('setQueueBig: zoom embed', error); } }
            // The playlist is a preview surface; with the embed enlarged it would open behind
            // the card, so it is closed here rather than left to look "broken".
            playQueue?.close();
          } else {
            try { applyQueueBigRect(); } catch (error) { watchFailed('setQueueBig: apply returned geometry', error); }
            if (watchBrowser) { try { applyQueueZoom(watchBrowser); } catch (error) { watchFailed('setQueueBig: zoom returned embed', error); } }
          }
          // AUDIO ONLY DRAWS NO PICTURE (its stage is height 0), so enlarging the CARD would
          // open a window with a header, a toolbar and nothing else -- and every playlist
          // control on it would look broken. `syncBigAvailability` says so on the button
          // instead, and 6j.3 keeps the panel off a surface that cannot show it.
          syncBigAvailability();
          // OW-159: AND AFTER. The half-built state between `setQueueTopLayer` and `queueBigReturn` is exactly the window in
          // which a stray attribute could survive; this pass makes whatever came out of it consistent before the next
          // press, so no press can walk into it.
          try { queueBigNormalize(); } catch (error) { watchFailed('setQueueBig: normalize after transition', error); }
          try { watchControls(); } catch (error) { watchFailed('setQueueBig: refresh controls', error); }
          return true;
        }

        // VQ-1.15: Previous is not "the array neighbour". A jump (the list, a note, a shuffle) records where you were,
        // and Previous walks back through those places; when the stack is empty it falls back to array order, which is
        // what the old code always did. Bounded, because a long session should not grow a list of everything.
        const MAX_QUEUE_HISTORY = 50;
        function pushHistory(stack, index) {
          const list = Array.isArray(stack) ? stack.slice() : [];
          if (!Number.isInteger(index) || index < 0) return list;
          // Opening the same entry twice in a row (a reload of the surface, a seek) is not two places to go back to.
          if (list.length && list[list.length - 1] === index) return list;
          list.push(index);
          return list.length > MAX_QUEUE_HISTORY ? list.slice(list.length - MAX_QUEUE_HISTORY) : list;
        }
        function popHistory(stack) {
          const list = Array.isArray(stack) ? stack : [];
          if (!list.length) return { entry: null, stack: [], fallback: true };
          return { entry: list[list.length - 1], stack: list.slice(0, -1), fallback: false };
        }

        // VQ-1.22: "Shuffle cannot be undone." The row's fix is one level of the order a shuffle replaced, and its own
        // acceptance line is "undo restores the exact order and a manual move clears it".
        //
        // It is deliberately NOT `queueUndo`: that slot means "the queue I replaced", is offered by the card's ↶ while a
        // queue is running, and is consumed by a different sentence and a different restore (marks, index, history). Two
        // meanings in one slot is how the button ends up undoing the wrong thing, so a shuffle keeps its own snapshot and
        // its own door, and both are dropped by the same events (a manual move, a new queue) -- which is what keeps the
        // one-level rule honest.
        let queueShuffleUndo = null;
        // The row says "shows for 30 s or until the next order change". 30 s is the offer's whole life: past it the owner
        // has moved on, and an undo that appears after the queue has played two more items would restore an order they no
        // longer recognise. The timer is dropped by every clear (`queueShuffleUndo = null` sites above and a manual move).
        const QUEUE_SHUFFLE_UNDO_MS = 30000;
        let queueShuffleUndoTimer = null;
        // U01: the shuffle MODE (the toggle behind ⋯). `queueShuffleBase` is null while it is off; while on it holds the
        // entries in the default order they had when it was switched on, so switching off can put every one of them
        // back. It is a different thing from the one-shot undo above and has its own life: only a hand edit, a closed
        // queue or a new queue end it (the callers of `queueDropShuffleUndo()` below), never the 30 s timer.
        let queueShuffleBase = null;
        function queueShuffleOn() { return queueShuffleBase !== null; }
        function queueDropShuffleUndo(keepMode) {
          if (queueShuffleUndoTimer != null) { try { clearTimeout(queueShuffleUndoTimer); } catch (_) {} }
          queueShuffleUndoTimer = null;
          queueShuffleUndo = null;
          // A hand edit, an undo, a closed or a replaced queue all make the order someone's decision: the mode is over.
          if (keepMode !== true) queueShuffleBase = null;
        }
        function queueArmShuffleUndo() {
          if (queueShuffleUndoTimer != null) { try { clearTimeout(queueShuffleUndoTimer); } catch (_) {} }
          // The module runs inside a browser window, where a timer is unref'd only to keep a headless harness awake; the
          // guard is here so the offer still appears in an environment that has no `setTimeout` at all (a test slice, a
          // stripped chrome window) instead of throwing inside the click that asked for the shuffle.
          try {
            queueShuffleUndoTimer = setTimeout(() => { queueShuffleUndoTimer = null; queueShuffleUndo = null; try { watchControls(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.paint', error); } }, QUEUE_SHUFFLE_UNDO_MS);
            queueShuffleUndoTimer?.unref?.();
          } catch (_) { queueShuffleUndoTimer = null; }
        }
        function queueOrderSnapshot() {
          // Copies the entries (a shuffle swaps array slots, and the objects are shared with the notes/history), and
          // records the index so a restore puts the owner back on the entry they were watching.
          return { items: watchItems.map((entry) => ({ ...entry })), index: watchIndex };
        }
        function queueUndoShuffle() {
          const saved = queueShuffleUndo;
          queueDropShuffleUndo();
          if (!saved || !saved.items.length) return false;
          watchItems = saved.items;
          watchIndex = Math.min(saved.index, watchItems.length - 1);
          queueOrderTouched = true;          // the order is still the owner's: they arranged it, then asked for it back
          listRevision++; watchControls();
          notifyQueue(t("Queue order restored"));
          return true;
        }
        function shuffleUpcoming() {
          // Fisher–Yates on the unplayed tail only. Neither the current lease nor the source group/note is touched.
          // VQ-1.15: Previous follows HISTORY now (`queuePrevious`), so a shuffle no longer changes where "back" is.
          // `true`: pressing the one-shot button while the U01 mode is on re-rolls the order and keeps the mode (and its
          // default order) instead of silently ending it.
          queueOrderTouched = true; queueUndo = null; queueDropShuffleUndo(true);
          // VQ-1.22: the tail about to be scrambled, kept so ↶-order can put it back. Taken AFTER the null above, so a
          // shuffle never borrows the "queue replaced" slot.
          queueShuffleUndo = queueOrderSnapshot();
          queueArmShuffleUndo();
          queueShuffleTail();
          listRevision++; watchControls();
        }
        function queueShuffleTail() {
          for (let i = watchItems.length - 1; i > watchIndex + 1; i--) {
            const j = watchIndex + 1 + Math.floor(Math.random() * (i - watchIndex));
            [watchItems[i], watchItems[j]] = [watchItems[j], watchItems[i]];
          }
        }
        // History holds POSITIONS. A reorder that moves entries has to carry them, or Previous walks back to a different
        // video than the one the owner was on.
        function queueRemapHistory(before) {
          const places = new Map();
          watchItems.forEach((entry, index) => places.set(entry, index));
          if (Array.isArray(watchHistory) && watchHistory.length) {
            watchHistory = watchHistory.map(index => places.get(before[index])).filter(index => index !== undefined);
          }
          // The sidebar list's edit cursor is an index in some paths: it follows its entry too (an entry cursor already does).
          if (queueView?.editing && typeof queueView.pick === 'number') {
            const moved = places.get(before[queueView.pick]);
            if (moved !== undefined) queueView.pick = moved;
          }
        }
        // U01: ON shuffles the upcoming part and remembers the default order; OFF puts the whole list back in that order,
        // keeping the playing entry playing. Entries added while it was on go after the default order, entries removed
        // while it was on stay removed, and the marks travel with the entries (they are the same objects).
        function queueShuffleSet(on) {
          if (!watchItems.length) return false;
          on = on === true;
          if (on === queueShuffleOn()) return true;
          const before = watchItems.slice();
          if (on) {
            queueDropShuffleUndo(true);               // the toggle is its own undo: no second "Undo order" offer beside it
            queueShuffleBase = { items: before, touched: queueOrderTouched };
            queueShuffleTail();
            queueOrderTouched = true; queueUndo = null;
          } else {
            const base = queueShuffleBase;
            queueShuffleBase = null;
            const present = new Set(watchItems);
            const restored = base.items.filter(entry => present.has(entry));
            if (!restored.length) return false;       // a list the mode never saw: nothing honest to restore
            const known = new Set(restored);
            const extra = watchItems.filter(entry => !known.has(entry));
            const playing = watchItems[watchIndex];
            watchItems.splice(0, watchItems.length, ...restored, ...extra);
            watchIndex = Math.max(0, watchItems.indexOf(playing));
            queueOrderTouched = base.touched === true; queueUndo = null;
            queueDropShuffleUndo(true);
          }
          queueRemapHistory(before);
          listRevision++;
          try { watchControls(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.paint', error); }
          try { playQueue?.refresh(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.playlist-refresh', error); }
          return true;
        }
        function queueShuffleToggle() { return queueShuffleSet(!queueShuffleOn()); }
        // ONE SLOT, TWO RENDERERS. A remote <browser> composites above every HTML
        // sibling, so our poster, skip arrows and transport row can never be painted
        // over it. They therefore have their own slot: the browser sits in a clipped
        // stage, the controls sit in a sibling row. Exactly one of poster / browser /
        // owned picture is visible at a time, which is what makes it read as one player.
        let watchPicture = null;
        let watchState = { time:0, duration:0, paused:true, muted:false, quality:'', videoId:'', title:'', adShowing:false, live:false };
        // The provider can navigate itself (YouTube's own Next button, a redirect). The
        // queue never guesses: it reports the divergence and offers one click back.
        function queueVideoId(src) {
          const match = /\/embed\/([\w-]{11})/.exec(String(src || ''));
          if (match) return match[1];
          const chan = /[?&]channel=(\w{1,25})/.exec(String(src || ''));
          return chan ? 'twitch:' + chan[1] : '';
        }
        // Keep Picture-in-Picture across videos: while its window is open, the next YouTube video is loaded into the same
        // page instead of a new one. Anything unexpected falls back to the normal reload.
        let watchInPlace = null;
        function queueSwitchInPlace(index, startSeconds) {
          try { if (!Services.prefs.getBoolPref('zen.workspace.zentral.video_preview.queue_pip_keep', true)) return false; } catch (_) { return false; }
          const player = window.ZentralMediaPlayer, entry = watchItems[index];
          // Opening the SAME entry again is a reload on purpose (a changed player setting, a retry). Only the queue's own
          // advance may repeat it in place.
          if (index === watchIndex && !queueAdvancePending) return false;
          if (startSeconds === false || !watchMedia?.pictureInPicture || !watchBrowser || !watchLease ||
              player?.current !== watchLease || typeof player.retarget !== 'function') return false;
          const id = queueVideoId(entry?.src), document = queueVideoId(watchBrowser.currentURI?.spec || '');
          const hit = queueMedia();
          if (!hit || !/^[A-Za-z0-9_-]{11}$/.test(id || '') || !document) return false;
          const start = Number(startSeconds) || player.resumeSeconds?.(entry.src) || Number(entry.startSeconds) || 0;
          if (!player.retarget(watchLease, entry.src)) return false;
          const browser = watchBrowser;
          queueDropUnmuteGesture();
          watchIndex = index;
          queueMarkStarted(queueAdvancePending ? entry : null);
          queueAdvancePending = false;
          watchEnded = false; watchFailedSkipFor = null; watchFailedSkipAt = 0;
          watchState = { time:0, duration:0, paused:false, muted:watchState.muted, quality:'', videoId:id, title:entry.title, adShowing:false, live:false };
          watchMedia = null;
          watchInPlace = { browser, documentId: watchInPlace?.browser === browser ? watchInPlace.documentId : document, misses: 0, settled: false };
          listRevision++;
          actorQuery('Control', { id: hit.id, action: 'loadVideo', value: { id, start },
            pageMediaKey: hit.pageMediaKey, currentSrc: hit.currentSrc }).then(data => {
            if (!data?.videoLoaded && watchInPlace?.browser === browser && watchState.videoId === id) queueReloadEntry();
          }).catch(() => {});
          watchControls();
          return true;
        }
        function queueReloadEntry() {
          watchInPlace = null; watchMedia = null;
          playWatch(watchIndex);
        }
        // True while a sample still describes the video that was left (its end must not skip the new one).
        function queueSampleIsStale(media, browser) {
          if (!watchInPlace || watchInPlace.browser !== browser || media.adShowing) return false;
          const stale = media.playingId !== watchState.videoId || (!watchInPlace.settled && (media.ended || media.naturalEnd));
          if (!stale) { watchInPlace.settled = true; watchInPlace.misses = 0; return false; }
          if (++watchInPlace.misses >= 10) queueReloadEntry();
          return true;
        }
        // Firefox's own Picture-in-Picture, on the player's video: the same command as its keyboard shortcut.
        // The main row is already full on a narrow sidebar: ⧉ goes there only while it fits, else under ⋯.
        function queueFitPip(rowMain, rowMore) {
          if (typeof window.ResizeObserver !== 'function') return null;
          let width = -1;
          const observer = new window.ResizeObserver(() => {
            const pip = rowMain.querySelector('[data-zvp-action="pip"]') || rowMore.querySelector('[data-zvp-action="pip"]');
            const now = rowMain.clientWidth;
            if (!pip || !now || now === width) return;   // hidden, or only the height changed
            width = now;
            const before = rowMain.querySelector('[data-zvp-action="playlist-off"]');
            if (before) rowMain.insertBefore(pip, before); else rowMain.append(pip);
            const shown = [...rowMain.children].filter(node => !node.hidden && node.offsetParent !== null);
            const wrapped = shown.length > 1 && shown[shown.length - 1].offsetTop > shown[0].offsetTop + 4;
            if (wrapped || rowMain.scrollWidth > now + 1) rowMore.append(pip);
          });
          observer.observe(rowMain);
          return observer;
        }
        function queueTogglePiP() {
          try {
            const actor = watchBrowser?.browsingContext?.currentWindowGlobal?.getActor?.('PictureInPictureLauncher');
            if (actor) { actor.sendAsyncMessage('PictureInPicture:KeyToggle'); return true; }
          } catch (error) { watchFailed('picture in picture', error); }
          notifyQueue(t("Picture-in-Picture is not available"));
          return false;
        }
        function watchDiverged() {
          // Compare the entry we asked for against where the browser is NOW. The lease's own
          // `src` is frozen at open, so comparing to it could never report anything.
          if (!watchState.videoId || !watchBrowser || !watchLease) return false;
          let now = '';
          try { now = watchBrowser.currentURI?.spec || ''; } catch (_) { now = ''; }
          const idNow = queueVideoId(now);
          // After an in-place change the address still names the first video; the samples carry the real one.
          if (typeof watchInPlace !== 'undefined' && watchInPlace?.browser === watchBrowser && idNow === watchInPlace.documentId) return false;
          return !!idNow && idNow !== watchState.videoId;
        }
        // This is explicitly chat for the QUEUED item, not a claim that the
        // provider has not navigated inside its embed. It never follows the queue.
        function queueChatAddress(key) {
          if (typeof key !== 'string') return null;
          const youtube = /^yt:([A-Za-z0-9_-]{11})$/.exec(key);
          if (youtube && !MEDIA_KEY_YOUTUBE_MODES.has(youtube[1].toLowerCase()))
            return 'https://www.youtube.com/live_chat?is_popout=1&v=' + youtube[1];
          const channel = /^tw:c:([a-z0-9_]{1,25})$/.exec(key);
          if (channel && !MEDIA_KEY_TWITCH_RESERVED.has(channel[1]))
            return 'https://www.twitch.tv/popout/' + channel[1] + '/chat?popout=';
          return null;
        }
        // Strictly preserve the existing queue browser's private/container context.
        function queueChatIsolation(browser, gb) {
          try {
            const attrs = browser.contentPrincipal?.originAttributes;
            const winAttrs = gb?.selectedBrowser?.contentPrincipal?.originAttributes;
            if (!attrs || !winAttrs || !Number.isInteger(attrs.userContextId) || attrs.userContextId < 0 ||
                !Number.isInteger(attrs.privateBrowsingId) || ![0,1].includes(attrs.privateBrowsingId) ||
                attrs.privateBrowsingId !== winAttrs.privateBrowsingId || attrs.firstPartyDomain || attrs.partitionKey ||
                attrs.geckoViewSessionContextId) return null;
            // Never silently discard an origin attribute this surface cannot
            // reproduce. Only the two explicitly copied non-defaults are safe.
            for (const [key, value] of Object.entries(attrs)) {
              if (key === 'userContextId' || key === 'privateBrowsingId') continue;
              if (value !== '' && value !== 0 && value !== false && value != null) return null;
            }
            return {userContextId:attrs.userContextId, privateBrowsingId:attrs.privateBrowsingId};
          } catch (_) { return null; }
        }
        // Verify the created browser's own load context before any provider
        // request. An attribute on the element or triggering principal alone
        // does not establish where the browser will store its data.
        // Percent values are shared by Zentral Settings and Sine numeric twins.
        // Clamp again at the consumer for about:config/imported values.
        function queueZoomPreference(name, fallback) {
          try {
            const value = Services.prefs.getIntPref('zen.workspace.zentral.video_preview.' + name, fallback);
            return Number.isFinite(value) ? Math.max(30, Math.min(150, value)) / 100 : fallback / 100;
          } catch (_) { return fallback / 100; }
        }
        function queueApplyChatFullZoom(chat, mode = 'sidebar') {
          if (!chat?.browser || !queueChatContextMatches(chat.browser, chat.origin)) return false;
          try {
            const context = chat.browser.browsingContext;
            if (!context) return false;
            const next = mode === 'fullscreen' ? queueZoomPreference('chat_fullscreen_full_zoom', 90) :
              mode === 'big' ? queueZoomPreference('chat_big_full_zoom', 80) : queueZoomPreference('chat_full_zoom', 70);
            const current = context.fullZoom;
            if (!queueChatContextMatches(chat.browser, chat.origin)) return false;
            if (!Number.isFinite(current) || Math.abs(current - next) > 0.000001) context.fullZoom = next;
            return queueChatContextMatches(chat.browser, chat.origin);
          } catch (error) { watchFailed('could not scale chat', error); return false; }
        }
        function queueChatTextZoomPercent() {
          try {
            const value = Services.prefs.getIntPref('zen.workspace.zentral.video_preview.chat_text_zoom', 145);
            return Number.isFinite(value) ? Math.max(100, Math.min(250, value)) : 145;
          } catch (_) { return 145; }
        }
        function queueApplyChatTextZoom(chat) {
          if (!chat?.browser || !queueChatContextMatches(chat.browser, chat.origin)) return false;
          try {
            const context = chat.browser.browsingContext;
            if (!context || !('textZoom' in context)) return false;
            const next = queueChatTextZoomPercent() / 100;
            const current = context.textZoom;
            if (!queueChatContextMatches(chat.browser, chat.origin)) return false;
            if (!Number.isFinite(current) || Math.abs(current - next) > 0.000001) context.textZoom = next;
            return queueChatContextMatches(chat.browser, chat.origin);
          } catch (error) { watchFailed('could not scale chat text', error); return false; }
        }
        function queueAdjustChatTextZoom(event, delta) {
          const chat = queueChatSurface;
          if (event?.isTrusted !== true || !chat || !queueChatContextMatches(chat.browser, chat.origin) || (delta !== 10 && delta !== -10)) return false;
          try {
            const current = queueChatTextZoomPercent(), next = Math.max(100, Math.min(250, current + delta));
            if (next !== current) Services.prefs.setIntPref('zen.workspace.zentral.video_preview.chat_text_zoom', next);
            return queueApplyChatTextZoom(chat);
          } catch (error) { watchFailed('could not change chat text size', error); return false; }
        }
        function queueChatContextMatches(browser, expected) {
          try {
            const attrs = browser?.browsingContext?.originAttributes;
            if (!attrs || !expected || attrs.userContextId !== expected.userContextId ||
                attrs.privateBrowsingId !== expected.privateBrowsingId) return false;
            for (const [key, value] of Object.entries(attrs)) {
              if (key === 'userContextId' || key === 'privateBrowsingId') continue;
              if (value !== '' && value !== 0 && value !== false && value != null) return false;
            }
            return true;
          } catch (_) { return false; }
        }
        // Chat needs readable width and height, not just maximum video area.
        // Prefer the side except in a genuinely narrow, very tall window;
        // use hysteresis so a grip hovering near the boundary cannot oscillate.
        // OWNER (2026-12-12): "chat should be readable and the goal is to make the video player as big as possible".
        // So the arrangement is not a preference for the side: it is whichever of side / below leaves the larger FITTED
        // picture while the chat keeps a readable minimum (side: >= 320 px wide, below: >= 220 px tall). Whatever room the
        // picture cannot use (it is limited by the other dimension) goes to the chat. `auto` is the default Big mode,
        // whose controls are hidden and reserve nothing; without it the controls dock reserves 200 / 190 px as before.
        // Previous arrangement gets a 6 % hysteresis so a grip crossing the boundary cannot flip it back and forth.
        function queueChatLayout(width, height, previous, auto = true) {
          if (!Number.isFinite(width) || !Number.isFinite(height) || width < 440 || height < 360) return 'compact';
          const innerW = Math.max(0, width - (auto ? 24 : 18)), innerH = Math.max(0, height - 34);
          const fit = (fw, fh) => { const vw = Math.max(0, Math.min(fw, fh * 16 / 9)); return vw * vw * 9 / 16; };
          const sideChat = Math.min(innerW, Math.min(420, Math.max(320, width * 0.24)));
          const belowChat = Math.min(innerH, Math.min(340, Math.max(220, height * 0.28)));
          const sideArea = fit(innerW - sideChat, innerH - (auto ? 0 : 200));
          const belowArea = fit(innerW, innerH - belowChat - (auto ? 0 : 190));
          const bias = previous === 'side' ? 0.94 : previous === 'below' ? 1.06 : 1;
          return sideArea >= belowArea * bias ? 'side' : 'below';
        }
        // Work from the requested rectangle, never read layout on a drag frame.
        // Reserve room for controls (only when they are shown) and, when open, a readable
        // chat. Tiny rectangles degrade to zero rather than asking CSS for negative tracks.
        function queueBigVideoBox(width, height, chatOpen, previous, previousWide = false, auto = false) {
          const w = Number.isFinite(width) ? Math.max(0, width) : 0;
          const h = Number.isFinite(height) ? Math.max(0, height) : 0;
          // Frame chrome: (1 px border + 8 px ring) per side = 18, plus the 6 px reveal strip in auto mode; vertically the
          // ring and the single 16 px header line = 34. These were 10 / 24 / 52 before the PIP frame and overflowed.
          const innerW = Math.max(0, w - (auto ? 24 : 18));
          const innerH = Math.max(0, h - 34);
          const fit = (fw, fh) => { const vw = Math.max(0, Math.min(fw, fh * 16 / 9)); return vw * vw * 9 / 16; };
          const sideChat = Math.min(innerW, Math.min(420, Math.max(320, w * 0.24)));
          const belowChat = Math.min(innerH, Math.min(340, Math.max(220, h * 0.28)));
          // [reserved width, reserved height] per arrangement.
          const side = chatOpen ? [sideChat, auto ? 0 : 200] : [auto ? 0 : Math.min(320, innerW), 0];
          const below = chatOpen ? [0, (auto ? 0 : 190) + belowChat] : [0, auto ? 0 : 190];
          const sideArea = fit(innerW - side[0], innerH - side[1]);
          const belowArea = fit(innerW - below[0], innerH - below[1]);
          const bias = previous === 'side' ? 0.94 : previous === 'below' ? 1.06 : 1;
          const tiny = w < 440 || h < 360;
          const aux = !tiny && (chatOpen || !auto) && sideArea >= belowArea * bias ? 'side' : 'below';
          const reserve = aux === 'side' ? side : below;
          const videoW = Math.max(0, Math.min(innerW - reserve[0], Math.max(0, innerH - reserve[1]) * 16 / 9));
          return {aux, wide:false, width:videoW, height:videoW * 9 / 16};
        }
        // The chat browser stays in its own window-level host, never inside the
        // moving video card. A geometry slot reserves its space without moving
        // either live browsing context.
        function queueChatCapture() {
          const entry = watchItems[watchIndex], browser = watchBrowser, lease = watchLease, global = queueGlobal();
          const destination = queueChatAddress(canonicalMediaKey(entry?.url));
          const origin = queueChatIsolation(browser, window.gBrowser);
          if (!entry || !browser || !lease || lease.browser !== browser || !global || !destination || !origin ||
              window.ZentralMediaPlayer?.current !== lease) return null;
          return { entry, session:watchSession, browser, lease, global, url:entry.url, destination, origin };
        }
        function queueChatCaptureCurrent(c) {
          const origin = queueChatIsolation(c?.browser, window.gBrowser);
          return !!c && !disposed && c.session === watchSession && watchItems[watchIndex] === c.entry &&
            c.url === c.entry.url && watchBrowser === c.browser && watchLease === c.lease &&
            window.ZentralMediaPlayer?.current === c.lease && queueGlobal() === c.global && !!origin &&
            origin.userContextId === c.origin.userContextId && origin.privateBrowsingId === c.origin.privateBrowsingId;
        }
        // Permit only the selected chat endpoint and provider login/consent
        // endpoints. Clicking a link must not turn this into a second player.
        function queueChatTopLevelAllowed(spec, expected) {
          try {
            const u = new URL(spec), target = new URL(expected);
            if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
            if (target.hostname === 'www.youtube.com') {
              if (['accounts.google.com','consent.youtube.com'].includes(u.hostname)) return true;
              return u.hostname === 'www.youtube.com' && u.pathname === '/live_chat' &&
                u.searchParams.getAll('v').length === 1 && u.searchParams.get('v') === target.searchParams.get('v');
            }
            if (target.hostname === 'www.twitch.tv') {
              if (u.hostname === 'id.twitch.tv') return true;
              return u.hostname === 'www.twitch.tv' && u.pathname === target.pathname;
            }
            return false;
          } catch (_) { return false; }
        }
        function queueChatClose() {
          const chat = queueChatSurface;
          if (!chat) return false;
          queueChatSurface = null;
          if (queueChatFrame !== null) { try { window.cancelAnimationFrame(queueChatFrame.id); } catch (_) {} queueChatFrame = null; }
          try { chat.observer?.disconnect(); } catch (_) {}
          try { window.removeEventListener('resize', chat.reposition); window.removeEventListener('scroll', chat.scrollReposition, true); } catch (_) {}
          try { chat.browser.webProgress?.removeProgressListener(chat.progress); } catch (_) {}
          try { chat.host.hidePopover?.(); } catch (_) {}
          try { chat.host.remove(); } catch (_) {}
          try { watchCard?.removeAttribute('data-chat-layout'); } catch (_) {}
          try { applyQueueBigRect(); } catch (error) { watchFailed('chat close: big geometry', error); }
          try { watchControls(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.paint', error); }
          return true;
        }
        // The chat is an independent top-layer popover, so it cannot inherit the sidebar's compact-mode hiding the way the
        // queue card does. True only when Zen's compact mode is on and has NOT revealed the sidebar (no hover/flash/user-show
        // marker, pointer not on the tabs). Unknown layout (no toolbox) never hides the chat.
        function queueChatCompactHidden() {
          try {
            const root = document.documentElement;
            if (root?.getAttribute('zen-compact-mode') !== 'true') return false;
            if (compactHovering || root.hasAttribute('zen-compact-sidebar-visible')) return false;
            const toolbox = document.getElementById('navigator-toolbox');
            if (!toolbox?.isConnected) return false;
            for (const name of ['zen-has-hover', 'zen-user-show', 'flash-popup', 'has-popup-menu'])
              if (toolbox.hasAttribute(name)) return false;
            if (toolbox.matches(':hover') || toolbox.matches(':focus-within')) return false;
            return true;
          } catch (_) { return false; }
        }
        function queueChatSync(forceLayout = false) {
          const chat = queueChatSurface;
          if (!chat) return;
          const current = watchItems[watchIndex];
          const stale = !current || chat.session !== watchSession || chat.entry !== current;
          const message = chat.failure ? t("Chat navigation was blocked") :
            stale ? t("Chat is for a previous queue item") : t("Chat is for the selected queue item; the player may differ");
          const disabled = !current || !watchBrowser;
          const title = !disabled ? t("Switch chat to the current queue item") : t("Open a queue item to switch chat");
          if (chat.status.textContent !== message) chat.status.textContent = message;
          if (chat.status.title !== message) chat.status.title = message;
          if (chat.switchButton.hidden !== !stale) chat.switchButton.hidden = !stale;
          if (chat.switchButton.disabled !== disabled) chat.switchButton.disabled = disabled;
          if (chat.switchButton.title !== title) chat.switchButton.title = title;
          const cardNow = watchCard;
          const modeKey = cardNow?.hasAttribute('data-enlarged-fullscreen') ? 'fullscreen' :
            cardNow?.hasAttribute('data-enlarged') ? 'big' : cardNow ? 'sidebar' : 'detached';
          if (!forceLayout && chat.checkedCard === cardNow && chat.modeKey === modeKey) return;
          if (queueChatFrame !== null) return;
          const request = {id:null};
          queueChatFrame = request;
          request.id = window.requestAnimationFrame(() => {
            if (queueChatFrame !== request) return;
            queueChatFrame = null;
            if (queueChatSurface !== chat) return;
            const card = watchCard, slot = card?._controls?.chatSlot;
            chat.checkedCard = card;
            const previousModeKey = chat.modeKey;
            chat.modeKey = card?.hasAttribute('data-enlarged-fullscreen') ? 'fullscreen' :
              card?.hasAttribute('data-enlarged') ? 'big' : card ? 'sidebar' : 'detached';
            if (previousModeKey !== chat.modeKey) queueApplyChatFullZoom(chat, chat.modeKey);
            if (queueChatSurface !== chat || watchCard !== card) return;
            if (card && slot) {
              const rect = card.getBoundingClientRect();
              // Fullscreen follows the same rule as Big (largest picture with a readable chat): beside the picture on
              // wide screens, under it when that leaves the larger picture.
              const fullscreenArrangement = () => queueChatLayout(rect.width, rect.height,
                chat.layout === 'fullscreen' ? 'side' : chat.layout === 'fullscreen-below' ? 'below' : undefined, true) === 'below' ? 'fullscreen-below' : 'fullscreen';
              const mode = card.hasAttribute('data-enlarged-fullscreen') ? fullscreenArrangement() :
                card.hasAttribute('data-enlarged') ? (card.getAttribute('data-big-aux') || queueChatLayout(rect.width, rect.height, chat.layout)) : 'sidebar';
              chat.layout = mode;
              if (card.getAttribute('data-chat-layout') !== mode) {
                card.setAttribute('data-chat-layout', mode);
                // Only a change of top-layer owner needs reordering. A Big
                // side/below resize must not hide the focused chat browser.
                if (previousModeKey !== chat.modeKey) {
                  try { chat.host.hidePopover(); chat.host.showPopover(); } catch (_) {}
                }
              }
              if (chat.observed !== card) {
                try {
                  chat.observer?.disconnect();
                  // Position can change while card and slot sizes stay fixed,
                  // e.g. the playlist expanding in a capped sidebar. Observe
                  // only the controls that can move the slot, not a subtree.
                  for (const node of [card, slot, card._controls?.details, card._controls?.row, card._controls?.seekRow, card._controls?.chapterRow, card._controls?.nextLine, card._controls?.notice])
                    if (node) chat.observer?.observe(node);
                } catch (_) {}
                chat.observed = card;
              }
              const r = slot.getBoundingClientRect();
              let visibleStyle = true;
              try { const style = window.getComputedStyle?.(slot); visibleStyle = !style || (style.visibility !== 'hidden' && style.display !== 'none'); } catch (_) { visibleStyle = false; }
              // The browser is independently hosted, so it does not inherit
              // the queue card's overflow clip. Reproduce that clip explicitly.
              const bounded = [rect.left, rect.top, rect.right, rect.bottom].every(Number.isFinite);
              let leftEdge = bounded ? Math.max(r.left, rect.left) : r.left;
              let topEdge = bounded ? Math.max(r.top, rect.top) : r.top;
              let rightEdge = bounded ? Math.min(r.right, rect.right) : r.right;
              let bottomEdge = bounded ? Math.min(r.bottom, rect.bottom) : r.bottom;
              // The independent host must inherit the slot's inner scrollport
              // as well as the card and (only in sidebar) outside ancestors.
              // Cache the bounded chain, not computed styles or rectangles:
              // clipping can change without a parent changing.
              if (typeof window.getComputedStyle === 'function') {
                try {
                  const slotParent = slot.parentElement || card;
                  const enlarged = card.hasAttribute('data-enlarged');
                  if (!chat.clipChain || chat.clipCard !== card || chat.clipSlot !== slot ||
                      chat.clipParent !== slotParent || chat.clipCardParent !== card.parentElement || chat.clipBig !== enlarged) {
                    const chain = []; let ancestor = slot.parentElement || card, depth = 0;
                    while (ancestor && depth++ < 64) {
                      chain.push(ancestor);
                      if (ancestor === card && card.hasAttribute('data-enlarged')) break;
                      ancestor = ancestor.parentElement;
                    }
                    chat.clipChain = chain; chat.clipCard = card; chat.clipSlot = slot;
                    chat.clipParent = slotParent; chat.clipCardParent = card.parentElement; chat.clipBig = enlarged;
                  }
                  for (const ancestor of chat.clipChain) {
                    const style = window.getComputedStyle(ancestor);
                    if (style.display === 'none' || style.visibility === 'hidden') { visibleStyle = false; break; }
                    // Compact mode can fade the sidebar out without moving or resizing anything.
                    if (!enlarged && Number(style.opacity) < 0.05) { visibleStyle = false; break; }
                    const clipX = /^(auto|scroll|hidden|clip)$/.test(style.overflowX);
                    const clipY = /^(auto|scroll|hidden|clip)$/.test(style.overflowY);
                    if ((clipX || clipY) && typeof ancestor.getBoundingClientRect === 'function') {
                      const bounds = ancestor.getBoundingClientRect();
                      if (clipX && Number.isFinite(bounds.left) && Number.isFinite(bounds.right)) {
                        leftEdge = Math.max(leftEdge, bounds.left); rightEdge = Math.min(rightEdge, bounds.right);
                      }
                      if (clipY && Number.isFinite(bounds.top) && Number.isFinite(bounds.bottom)) {
                        topEdge = Math.max(topEdge, bounds.top); bottomEdge = Math.min(bottomEdge, bounds.bottom);
                      }
                    }
                  }
                } catch (_) { visibleStyle = false; }
              }
              if (visibleStyle && !card.hasAttribute('data-enlarged') && queueChatCompactHidden()) visibleStyle = false;
              const visible = visibleStyle && r.width >= 1 && r.height >= 1 && rightEdge > leftEdge && bottomEdge > topEdge &&
                bottomEdge > 0 && rightEdge > 0 && leftEdge < window.innerWidth && topEdge < window.innerHeight;
              const visibility = visible ? 'visible' : 'hidden';
              if (chat.host.style.visibility !== visibility) chat.host.style.visibility = visibility;
              if (visible) {
                chat.rect = {left:r.left,top:r.top,width:r.width,height:r.height};
                const clip = `inset(${topEdge-r.top}px ${r.right-rightEdge}px ${r.bottom-bottomEdge}px ${leftEdge-r.left}px)`;
                if (chat.host.style.clipPath !== clip) chat.host.style.clipPath = clip;
              }
            } else {
              if (chat.host.style.visibility !== 'visible') chat.host.style.visibility = 'visible';
              if (chat.host.style.clipPath !== 'none') chat.host.style.clipPath = 'none';
              try { chat.observer?.disconnect(); } catch (_) {} chat.observed = null; chat.clipChain = null;
            }
            const r = chat.rect || {left:Math.max(0,window.innerWidth-340),top:Math.max(0,window.innerHeight-420),width:320,height:400};
            // The attached host must stay on its actual slot. Clamping its
            // position to the viewport moves partly scrolled chat over video.
            const width = card && slot ? r.width : Math.max(1, Math.min(r.width, window.innerWidth));
            const height = card && slot ? r.height : Math.max(1, Math.min(r.height, window.innerHeight));
            const left = card && slot ? r.left : Math.max(0, Math.min(r.left, window.innerWidth-width));
            const top = card && slot ? r.top : Math.max(0, Math.min(r.top, window.innerHeight-height));
            const next = {left:left+'px',top:top+'px',width:width+'px',height:height+'px'};
            for (const [key, value] of Object.entries(next))
              if (chat.host.style[key] !== value) chat.host.style[key] = value;
          });
        }
        function queueChatSwitch(event) {
          const chat = queueChatSurface;
          if (!chat || event?.isTrusted !== true) return false;
          const c = queueChatCapture();
          if (!c || c.origin.userContextId !== chat.origin.userContextId || c.origin.privateBrowsingId !== chat.origin.privateBrowsingId ||
              !queueChatCaptureCurrent(c) || !queueChatContextMatches(chat.browser, c.origin)) { chat.status.textContent = t("Chat cannot switch safely to this item"); return false; }
          try {
            const principal = Services.scriptSecurityManager.createNullPrincipal(c.origin);
            if (!principal || !queueChatCaptureCurrent(c) || !queueChatContextMatches(chat.browser, c.origin)) return false;
            const oldDestination = chat.destination, oldFailure = chat.failure;
            chat.destination = c.destination; chat.failure = false;
            try { chat.browser.loadURI(Services.io.newURI(c.destination), {triggeringPrincipal:principal}); }
            catch (error) { chat.destination = oldDestination; chat.failure = oldFailure; throw error; }
            chat.entry = c.entry; chat.session = c.session;
            queueChatSync();
            return true;
          } catch (_) { chat.status.textContent = t("Chat could not be opened"); return false; }
        }
        function queueOpenChat(event) {
          if (event?.isTrusted !== true) return false;
          if (queueChatSurface) return queueChatClose();
          const c = queueChatCapture();
          if (!c) { notifyQueue(t("Chat is unavailable or cannot preserve this browsing context")); return false; }
          let host = null, browser = null, progress = null;
          try {
            host = document.createElement('section'); host.className = 'zvp-chat-surface';
            host.setAttribute('popover','manual'); host.setAttribute('aria-label',t("Stream chat"));
            const head = document.createElement('div'); head.className = 'zvp-chat-head';
            const status = document.createElement('span'); status.className = 'zvp-chat-status';
            const switchButton = document.createElement('button'); switchButton.type = 'button'; switchButton.textContent = t("Switch to current item");
            switchButton.addEventListener('click', queueChatSwitch);
            const close = document.createElement('button'); close.type = 'button'; close.textContent = '×'; close.title = t("Close chat"); close.setAttribute('aria-label',close.title);
            close.addEventListener('click', e => { if (e.isTrusted === true) queueChatClose(); });
            const textSmaller = document.createElement('button'); textSmaller.type = 'button'; textSmaller.textContent = 'A−';
            textSmaller.title = t("Decrease chat text size"); textSmaller.setAttribute('aria-label', textSmaller.title);
            textSmaller.addEventListener('click', e => queueAdjustChatTextZoom(e, -10));
            const textLarger = document.createElement('button'); textLarger.type = 'button'; textLarger.textContent = 'A+';
            textLarger.title = t("Increase chat text size"); textLarger.setAttribute('aria-label', textLarger.title);
            textLarger.addEventListener('click', e => queueAdjustChatTextZoom(e, 10));
            head.append(status, switchButton, textSmaller, textLarger, close);
            browser = document.createXULElement('browser'); browser.className = 'zvp-chat-browser';
            browser.setAttribute('type','content'); browser.setAttribute('remote','true'); browser.setAttribute('nodefaultsrc','true');
            browser.setAttribute('usercontextid', String(c.origin.userContextId));
            if (c.origin.privateBrowsingId) browser.setAttribute('privatebrowsing','true');
            browser.setAttribute('aria-label',t("Provider chat"));
            host.append(head, browser); (document.documentElement || document.body).append(host);
            if (typeof host.showPopover !== 'function') throw Error('Chat surface unavailable');
            host.showPopover();
            if (!browser.webProgress || typeof browser.webProgress.addProgressListener !== 'function') throw Error('Chat navigation guard unavailable');
            progress = {
              onStateChange(wp, request, flags) {
                if (queueChatSurface?.host !== host) return;
                if (!wp?.isTopLevel || !(flags & Ci.nsIWebProgressListener.STATE_START)) return;
                let spec = ''; try { spec = request?.QueryInterface(Ci.nsIChannel)?.URI?.spec || ''; } catch (_) {}
                if (spec !== 'about:blank' && !queueChatTopLevelAllowed(spec, queueChatSurface?.destination || c.destination)) {
                  try { request.cancel(Cr.NS_BINDING_ABORTED); } catch (_) {}
                  if (queueChatSurface?.host === host) { queueChatSurface.failure = true; queueChatSync(); }
                  else status.textContent = t("Chat navigation was blocked");
                }
              },
              QueryInterface:ChromeUtils.generateQI(['nsIWebProgressListener','nsISupportsWeakReference']),
            };
            browser.webProgress.addProgressListener(progress, Ci.nsIWebProgress.NOTIFY_STATE_NETWORK | Ci.nsIWebProgress.NOTIFY_STATE_DOCUMENT);
            const principal = Services.scriptSecurityManager.createNullPrincipal(c.origin);
            if (!principal || !queueChatCaptureCurrent(c) || !queueChatContextMatches(browser, c.origin)) throw Error('Chat context changed');
            // Scope zoom to this dedicated browsing context; never modify the
            // managed video browser or site-wide zoom preferences.
            const initialChatMode = watchCard?.hasAttribute('data-enlarged-fullscreen') ? 'fullscreen' :
              watchCard?.hasAttribute('data-enlarged') ? 'big' : watchCard ? 'sidebar' : 'detached';
            queueApplyChatFullZoom({browser, origin:c.origin}, initialChatMode);
            if (!queueChatCaptureCurrent(c) || !queueChatContextMatches(browser, c.origin)) throw Error('Chat context changed during scaling');
            queueApplyChatTextZoom({browser, origin:c.origin});
            if (!queueChatCaptureCurrent(c) || !queueChatContextMatches(browser, c.origin)) throw Error('Chat context changed during scaling');
            const chat = {host,browser,progress,status,switchButton,origin:c.origin,entry:c.entry,session:c.session,destination:c.destination,rect:null,layout:'below',observed:null,observer:null,reposition:null,checkedCard:null,modeKey:null};
            chat.reposition = () => { if (queueChatSurface === chat) queueChatSync(true); };
            // Capturing chrome scroll sees events from unrelated widgets too.
            // Only a scroll that can move the slot needs geometry work.
            chat.scrollReposition = event => {
              if (queueChatSurface !== chat) return;
              const target = event?.target, slot = watchCard?._controls?.chatSlot;
              if (target === window || target === document || (slot && target?.contains?.(slot))) chat.reposition();
            };
            if (typeof ResizeObserver === 'function') chat.observer = new ResizeObserver(chat.reposition);
            queueChatSurface = chat;
            applyQueueBigRect();
            window.addEventListener('resize', chat.reposition); window.addEventListener('scroll', chat.scrollReposition, true);
            browser.loadURI(Services.io.newURI(c.destination), {triggeringPrincipal:principal});
            queueChatSync();
            watchControls();
            return true;
          } catch (_) {
            if (queueChatSurface?.host === host) queueChatClose();
            else { try { browser?.webProgress?.removeProgressListener(progress); } catch (_) {} try { host?.remove(); } catch (_) {} }
            notifyQueue(t("Chat could not be opened safely")); return false;
          }
        }
        function notifyQueue(message) {
          watchNotice = message || null;
          watchControls();
        }
        // Listen in the queue player's own document. Reports position and provider
        // navigation, accepts seeks and play/pause. Never inspects other tabs.
        // Every transport action goes through the registered content actor. The frame-script
        // message manager that used to carry these calls no longer exists on current Gecko,
        // which is why the strip buttons and the bar were painted but inert.
        function queueControl(kind, value) {
          // `seek` takes `value` in the actor; sending `time` made every seek a no-op and
          // left the clock to natural playback (the owner's "+2 s in 1.2 s").
          if (kind === 'seek') return sendTransport({ action: 'seek', value: Number(value) });
          if (kind === 'seekRelative') {
            // VQ-1.27: ±10 s in a live stream would ask for a position in a buffer that may not exist. The edge arrows
            // are disabled on the card too; this is the same second lock as `seekFromBar`.
            if (watchState.live === true) return false;
            const target = watchState.time + Number(value);
            const bounded = watchState.duration > 0
              ? Math.max(0, Math.min(target, watchState.duration - 0.25))
              : Math.max(0, target);
            return sendTransport({ action: 'seek', value: bounded });
          }
          if (kind === 'toggle') return sendTransport({ action: 'toggle' });
          // The speaker control: an explicit unmute is a real gesture, so it is allowed
          // even when the first start had to be muted.
          if (kind === 'unmute') return sendTransport({ action: 'unmute' });
          if (kind === 'playMuted') return sendTransport({ action: 'playMuted' });
          if (kind === 'rate') return sendTransport({ action: 'rateRelative', value: Number(value) });
          return false;
        }
        // VQ-11.6a: one in-flight rate change. An absolute bounded target avoids
        // rateRelative racing a provider-side rate change. The next item keeps the reply
        // through the existing queue-settings learner, not a second per-item preference.
        function queueRateStep(direction) {
          if (direction !== -1 && direction !== 1 || queueRatePending || queueVolumePending) return false;
          const hit = queueMedia(), lease = watchLease, rate = watchState.rate;
          if (!hit || !lease || !Number.isFinite(rate)) return false;
          const target = Math.max(0.5, Math.min(2, rate + direction * 0.25));
          if (target === rate) return false;
          // An explicit adjustment must not be followed by a delayed autoplay retry.
          if (typeof watchAutoStartFor !== 'undefined') watchAutoStartFor = watchBrowser;
          if (typeof watchAutoStartFlight !== 'undefined') watchAutoStartFlight = null;
          const pending = queueRatePending = { lease, hit };
          const stillCurrent = () => {
            const current = queueMedia();
            return queueRatePending === pending && watchLease === lease && current?.id === hit.id && current?.global === hit.global &&
              current?.browser === hit.browser && current?.pageMediaKey === hit.pageMediaKey && current?.currentSrc === hit.currentSrc;
          };
          let request;
          try {
            request = actorQuery('Control', { id: hit.id, action: 'setRate', value: target,
              pageMediaKey: hit.pageMediaKey, currentSrc: hit.currentSrc });
          } catch (_) { queueRatePending = null; return false; }
          watchControls();
          Promise.resolve(request).then(reply => {
            if (!stillCurrent()) return;
            if (!reply || !Number.isFinite(reply.playbackRate)) { notifyQueue(t("The player refused that control")); return; }
            watchState.rate = reply.playbackRate;
            queueSettingsLearnReply(reply);
            if (Number.isFinite(reply.selfActionAt)) settingsSettle = { id: hit.id, notBefore: reply.selfActionAt };
          }).catch(() => { if (stillCurrent()) notifyQueue(t("The player refused that control")); })
            .finally(() => {
              if (queueRatePending !== pending) return;
              queueRatePending = null;
              if (watchLease === lease) watchControls();
            });
          return true;
        }
        // VQ-12.6: the actor supplies the authoritative volume; a single bounded
        // write is learned by the existing queue-session state, never a second store.
        function queueVolumeStep(direction) {
          if ((direction !== -1 && direction !== 1) || queueVolumePending || queueRatePending) return false;
          const hit = queueMedia(), lease = watchLease, volume = watchState.volume;
          if (!hit || !lease || !Number.isFinite(volume)) return false;
          const target = Math.max(0, Math.min(1, Math.round((volume + direction * 0.05) * 100) / 100));
          if (target === volume) return false;
          if (typeof watchAutoStartFor !== 'undefined') watchAutoStartFor = watchBrowser;
          if (typeof watchAutoStartFlight !== 'undefined') watchAutoStartFlight = null;
          const pending = queueVolumePending = { lease, hit };
          const stillCurrent = () => {
            const current = queueMedia();
            return queueVolumePending === pending && watchLease === lease && current?.id === hit.id && current?.global === hit.global &&
              current?.browser === hit.browser && current?.pageMediaKey === hit.pageMediaKey && current?.currentSrc === hit.currentSrc;
          };
          let request;
          try {
            request = actorQuery('Control', { id: hit.id, action: 'setVolume', value: target,
              pageMediaKey: hit.pageMediaKey, currentSrc: hit.currentSrc });
          } catch (_) { queueVolumePending = null; return false; }
          Promise.resolve(request).then(reply => {
            if (!stillCurrent()) return;
            if (!reply || !Number.isFinite(reply.volume)) { notifyQueue(t("The player refused that control")); return; }
            watchState.volume = reply.volume;
            if (typeof reply.muted === 'boolean') watchState.muted = reply.muted;
            queueSettingsLearnReply(reply);
            if (Number.isFinite(reply.selfActionAt)) settingsSettle = { id: hit.id, notBefore: reply.selfActionAt };
            queueVolumeUntil = Date.now() + 1500;
          }).catch(() => { if (stillCurrent()) notifyQueue(t("The player refused that control")); })
            .finally(() => {
              if (queueVolumePending !== pending) return;
              queueVolumePending = null;
              if (watchLease === lease) watchControls();
            });
          return true;
        }
        function queueVolumeWheel(event) {
          if (!event || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
              !Number.isFinite(event.deltaY) || !event.deltaY ||
              (Number.isFinite(event.deltaX) && Math.abs(event.deltaX) > Math.abs(event.deltaY))) return;
          try {
            if (!Services.prefs.getBoolPref('zen.workspace.zentral.video_preview.queue_volume_wheel', false)) return;
            // Do not steal scrolling, zooming, or keyboard-oriented controls in the playlist.
            if (event.target?.closest?.('button,input,select,textarea,[contenteditable],[role="textbox"],details')) return;
          } catch (_) { return; }
          if (!queueVolumeStep(event.deltaY < 0 ? 1 : -1)) return;
          event.preventDefault(); event.stopPropagation?.();
        }
        // VQ-11.6b: A and B belong to this entry and this lease. The existing clock
        // performs the rewind; no loop timer or background player is created.
        function queueLoopMark() {
          const entry = watchItems[watchIndex], state = queueLoopState;
          if (state && state.entry === entry && state.b !== null) {
            queueLoopState = null; watchControls(); return true;
          }
          const time = watchState.time;
          if (!entry || !watchLease || !watchBrowser || !watchMedia || watchState.live || watchState.adShowing ||
              watchDiverged() || !Number.isFinite(time) || time < 0) return false;
          if (!state || state.entry !== entry || state.lease !== watchLease) {
            queueLoopState = { entry, lease: watchLease, a: time, b: null, seeking: false };
          } else {
            if (time <= state.a) { notifyQueue(t("Loop end must be after its start")); return false; }
            state.b = time;
          }
          watchControls(); return true;
        }
        function queueLoopTick(media) {
          const state = queueLoopState;
          if (!state) return false;
          if (state.entry !== watchItems[watchIndex] || state.lease !== watchLease) { queueLoopState = null; return false; }
          if (media?.live === true) { queueLoopState = null; return false; }
          if (!media || media.adShowing === true || state.b === null ||
              !Number.isFinite(media.currentTime) || media.currentTime < state.b ||
              (media.paused === true && media.ended !== true)) return false;
          if (state.seeking) return true;
          const hit = queueMedia();
          if (!hit || watchDiverged()) return false;
          state.seeking = true;
          const current = () => {
            const now = queueMedia();
            return queueLoopState === state && state.lease === watchLease && state.entry === watchItems[watchIndex] &&
              now?.id === hit.id && now?.global === hit.global && now?.browser === hit.browser && now?.pageMediaKey === hit.pageMediaKey && now?.currentSrc === hit.currentSrc;
          };
          let request;
          try { request = actorQuery('Control', { id: hit.id, action: 'loopSeek', value: state.a, end: state.b,
            pageMediaKey: hit.pageMediaKey, currentSrc: hit.currentSrc }); }
          catch (_) { state.seeking = false; queueLoopState = null; notifyQueue(t("The player refused that control")); return false; }
          Promise.resolve(request).then(reply => {
            if (!current()) return;
            if (!reply || !Number.isFinite(reply.currentTime)) {
              queueLoopState = null; notifyQueue(t("The player refused that control")); return;
            }
            if (reply.looped === true) watchState.time = reply.currentTime;
          }).catch(() => {
            if (current()) { queueLoopState = null; notifyQueue(t("The player refused that control")); }
          }).finally(() => {
            state.seeking = false;
            if (current()) watchControls();
          });
          return true;
        }
        // A control is optimistic: the embed accepts it and the next read reflects it, so the
        // bar moves on the press instead of on the following poll.
        function queueTransportRefused() {
          notifyQueue(t("The player refused that control"));
        }
        function sendTransport(command) {
          // A pause/toggle revokes the old session; only a fresh trusted Play
          // can grant it again. Volume, mute and seek still cancel a pending
          // retry below, but do not disable a running queue's natural advance.
          if (typeof queueRevokeSession === 'function' &&
              ['toggle', 'playMuted'].includes(command.action)) queueRevokeSession();
          // A deliberate transport/audio choice wins over deferred startup, even
          // when the element has not answered yet. Carried settings use a separate path.
          if (['toggle', 'seek', 'mute', 'unmute', 'playMuted', 'volumeRelative'].includes(command.action)) {
            watchAutoStartFor = watchBrowser;
            watchAutoStartFlight = null;
          }
          const hit = queueMedia();
          if (!hit) {
            // Silence here was the bug: with no actor, `queueMedia()` stayed null and every
            // press did nothing at all, with no message. Say which part is missing.
            notifyQueue(watchBrowser
              ? t("The player is not answering")
              : t("No player yet: press play first"));
            return false;
          }
          // A reply belongs to the player that received the command, not whichever
          // entry happens to be current when the remote promise settles.
          const lease = watchLease, browser = watchBrowser;
          const current = () => {
            const now = queueMedia();
            return !!lease && !!browser && watchLease === lease && watchBrowser === browser &&
              now?.id === hit.id && now?.global === hit.global && now?.browser === hit.browser && now?.pageMediaKey === hit.pageMediaKey && now?.currentSrc === hit.currentSrc;
          };
          const expectedQueuePaused = watchState.paused;
          if (command.action === 'seek' && Number.isFinite(command.value)) {
            watchState.time = command.value;
          } else if (command.action === 'toggle') {
            watchState.paused = !watchState.paused;
          } else if (command.action === 'unmute') {
            watchState.muted = false;
          } else if (command.action === 'playMuted') {
            watchState.muted = true;
            watchState.paused = false;
          }
          watchControls();
          actorQuery('Control', {
            id: hit.id, action: command.action, value: command.value, queueAudible: command.action === 'toggle', queueExpectedPaused: expectedQueuePaused, queueActivate: arguments[1] === true && command.action === 'toggle' && window.ZentralMediaPlayer?.current === lease && current(),
            pageMediaKey: hit.pageMediaKey, currentSrc: hit.currentSrc,
          }).then(data => {
            if (!current()) return;
            if (!data) {
              if (arguments[1] === true && typeof queueRevokeSession === 'function') queueRevokeSession();
              notifyQueue(t("The player refused that control")); return;
            }
            if (command.action === 'toggle' && arguments[1] === true && data.queuePlayResult !== 'requested' &&
                typeof queueRevokeSession === 'function') queueRevokeSession();
            if (data.queuePlayResult === 'refused' || data.queuePlayResult === 'ad' || data.queuePlayResult === 'state-changed') queueTransportRefused();
            if (command.action === 'toggle') {
              watchPlayRejection = ['policy', 'unsupported', 'interrupted', 'security', 'other'].includes(data.queuePlayRejection)
                ? data.queuePlayRejection : null;
              watchPlayActivation = ['requested', 'not-requested', 'not-authorized', 'stale', 'not-paused', 'ad', 'ad-unknown', 'unsupported', 'refused'].includes(data.queueActivationResult)
                ? data.queueActivationResult : null;
            }
            if (Number.isFinite(data.currentTime)) watchState.time = data.currentTime;
            if (Number.isFinite(data.duration)) watchState.duration = data.duration;
            if (typeof data.paused === 'boolean') watchState.paused = data.paused;
            if (typeof data.muted === 'boolean') watchState.muted = data.muted;
            if (Number.isFinite(data.volume)) watchState.volume = data.volume;
            if (Number.isFinite(data.playbackRate)) watchState.rate = data.playbackRate;
            // VQ-1.29: a control reply is the freshest statement of the session there is, so it is learned here too --
            // this is how "the owner turned it up on item 2" becomes "item 3 opens louder". Only the reply's own numbers,
            // and only when it has them: a `toggle` reply that omits volume must not erase a known level.
            try { queueSettingsLearnReply(data); } catch (_) {}
            watchControls();
          }).catch(() => { if (current()) {
            if (arguments[1] === true && typeof queueRevokeSession === 'function') queueRevokeSession();
            notifyQueue(t("The player refused that control"));
          } });
          return true;
        }
        // The embed's own media element, as the actor last described it. Its id is stable for
        // the document, which is what makes `Control` safe (and what replaces frame scripts).
        function queueMedia() {
          const browser = watchBrowser;
          if (!browser?.browsingContext) return null;
          const hit = watchMedia;
          if (!hit || hit.browser !== browser || !hit.global || hit.global !== queueGlobal()) return null;
          if (typeof queueDocRetired === 'function' && queueDocRetired(hit.global)) return null;   // the document of the video we left
          return hit;
        }
        // The one top document of the queue browser; never a scan and never a URL disclosure.
        // N24: low resolution while Game Mode is on, and "auto" again afterwards. Sent once per loaded video; a player
        // that is not ready gets a few more tries from the clock read, then is left alone.
        let watchQuality = null, watchQualityOwed = false;
        function queueApplyGameQuality() {
          if (!watchBrowser || watchState.adShowing) return false;
          let want = null;
          try {
            const level = Services.prefs.getStringPref('zen.workspace.zentral.video_preview.game_quality', 'tiny');
            if (level !== 'off' && Services.prefs.getBoolPref('zen.workspace.zentral.boost.game_mode', false)) want = level;
          } catch (_) {}
          // "auto" is owed until it lands, also to a later video: the player may remember the low choice.
          const level = want || (watchQualityOwed ? 'auto' : null);
          const hit = level && queueMedia();
          if (!hit) return false;
          const key = `${hit.pageMediaKey}|${hit.currentSrc}`;
          if (watchQuality?.browser !== watchBrowser || watchQuality.key !== key || watchQuality.level !== level)
            watchQuality = { browser: watchBrowser, key, level, tries: 0, done: false };
          const attempt = watchQuality;
          if (attempt.done || attempt.tries >= 5) return false;
          attempt.tries++;
          if (want) watchQualityOwed = true;
          actorQuery('Control', { id: hit.id, action: 'setQuality', value: level,
            pageMediaKey: hit.pageMediaKey, currentSrc: hit.currentSrc }).then(data => {
            if (!data?.qualityApplied) return;
            attempt.done = true;
            if (level === 'auto' && watchQuality === attempt) watchQualityOwed = false;
          }).catch(() => {});
          return true;
        }
        // Game Mode pauses repeating work, so the quality change must not wait for the next clock read.
        function onGameQuality() { try { queueApplyGameQuality(); } catch (error) { watchFailed('game quality', error); } }
        function queueGlobal() {
          try {
            const context = watchBrowser?.browsingContext;
            const last = context?.currentWindowGlobal;
            if (last && !last.isClosed) return last;
          } catch (_) {}
          return null;
        }
        // THE QUEUE'S CLOCK DOES NOT DEPEND ON THE CAPTURE BRIDGE. `ensureActor()` was only
        // ever called by the scan, and only when `liveBridgeEnabled() && rendererChoice() ∈
        // {auto,native,stream}` — so with the experimental bridge disabled (the default, and
        // what `Experimental Video Bridge disabled in settings` in the card's own status line
        // said) the window actor was NEVER registered, `getActor()` returned nothing, and
        // every `State`/`Control` the queue sent became `null`: the bar never moved, ±10 s and
        // seeks did nothing, and the only transport left was YouTube's own UI in the embed.
        let queueActorTried = false;
        function ensureQueueActor() {
          if (queueActorTried) return true;
          queueActorTried = true;
          try {
            // This is the card's own public path to registration (it is what the scan calls).
            window.ZentralVideoPreview?.ensureActor?.();
          } catch (error) { watchFailed('queue actor could not be registered', error); }
          return true;
        }
        function queueActor() {
          ensureQueueActor();
          const global = queueGlobal();
          if (!global) return null;
          try { return global.getActor(ACTOR) || null; } catch (_) { return null; }
        }
        function actorQuery(name, data) {
          const actor = queueActor();
          if (!actor) return Promise.resolve(null);
          // The actor renews its document lease from the message payload. The queue used to
          // send nothing, so the lease was never taken and a preview-only path could refuse
          // the request after 15 s. The queue's clock is not an experiment preview.
          const payload = Object.assign({}, data, { experimentalEnabled: true });
          const tagged = typeof queueLoadTag === 'function';
          if (tagged) payload.queueLoad = queueLoadTag();
          const global = queueGlobal();
          try {
            const answer = actor.sendQuery(name, payload);
            // N12: the one place a reply can enter, so the one place a reply for another load is dropped.
            if (!tagged || typeof answer?.then !== 'function') return answer;
            return answer.then(reply => queueReplyIsCurrent(reply, payload.queueLoad.generation, global) ? reply : null);
          } catch (_) { return Promise.resolve(null); }
        }
        // Owner diagnostic only: feature detection in the current media document,
        // without calling activation, changing playback or exposing identity.
        async function queueActivationSupport() {
          const hit = queueMedia(), browser = watchBrowser, lease = watchLease, global = queueGlobal();
          if (!hit || !browser || !lease || !global || hit.global !== global) return null;
          try {
            const result = await actorQuery('ActivationSupport', {id:hit.id, pageMediaKey:hit.pageMediaKey, currentSrc:hit.currentSrc});
            const now = queueMedia();
            if (watchBrowser !== browser || watchLease !== lease || queueGlobal() !== global ||
                now?.id !== hit.id || now?.global !== global || now?.browser !== browser ||
                now?.pageMediaKey !== hit.pageMediaKey || now?.currentSrc !== hit.currentSrc ||
                typeof result?.available !== 'boolean') return null;
            return {available:result.available, activated:typeof result.activated === 'boolean' ? result.activated : null};
          } catch (_) { return null; }
        }
        // Poll the embed's clock. This replaces the frame-script reporter: it also notices a
        // provider-side "next video", a pause made in the frame and the end of the video.
        function pollTransport() {
          refreshQueueClock();
        }
        // VQ-3.2: autoplay diagnostics. Three answers, each with a different fix, recorded once per opened entry:
        //   playing        — the embed plays by itself; nothing to do
        //   paused-at-start — it loaded and is waiting for a click (autoplay blocked): warn once per session
        //   no-media       — there is no video element at all (unavailable, region, age, embedding refused): not autoplay
        // `reads` counts the clock reads that have seen this entry, so the report can say how quickly it decided.
        // One play-only request per player. If this entry first reports the provider's
        // default level or has not loaded a current frame, allow at most ten media
        // reads / twenty seconds for readiness and the carry write to settle. No timer, no muted fallback, no late
        // restart after playback, an ad, an explicit transport action or replacement.
        function maybeStartQueuePlayback(media, browser, global) {
          if (!browser || browser !== watchBrowser || !watchLease || !global || global !== queueGlobal() || watchAutoStartFor === browser) return;
          const retire = () => { watchAutoStartFor = browser; watchAutoStartPending = null; };
          try {
            if (!Services.prefs.getBoolPref('zen.workspace.zentral.video_preview.queue_retry_autoplay', true) ||
                watchItems[watchIndex]?.muted === true || media?.paused !== true || media.adShowing !== false ||
                media.ended !== false || !Number.isFinite(media.currentTime) || media.currentTime > 0.25 || media.currentTime < 0) {
              retire(); return;
            }
            let pending = watchAutoStartPending;
            if (pending) {
              if (pending.browser !== browser || pending.global !== global || pending.id !== media.id ||
                  pending.pageMediaKey !== media.pageMediaKey ||
                  (pending.currentSrc && pending.currentSrc !== media.currentSrc) ||
                  Date.now() > pending.deadline) { retire(); return; }
              if (!pending.currentSrc && media.currentSrc) pending.currentSrc = media.currentSrc;
              pending.reads++;
            }
            const notReady = media.queueDocumentReady !== true || typeof media.currentSrc !== 'string' || !media.currentSrc ||
              !Number.isFinite(media.readyState) || media.readyState < 2;
            const mismatch = (typeof settingsSettle !== 'undefined' && !!settingsSettle) || (queueSettings.learned &&
              ((typeof queueSettings.muted === 'boolean' && media.muted !== queueSettings.muted) ||
               (Number.isFinite(queueSettings.volume) && (!Number.isFinite(media.volume) || Math.abs(media.volume - queueSettings.volume) > 0.01))));
            if (notReady || mismatch) {
              if (!pending) watchAutoStartPending = { browser, global, id:media.id, pageMediaKey:media.pageMediaKey,
                currentSrc:media.currentSrc, reads:1, deadline:Date.now() + 20000 };
              else if (pending.reads >= 10) retire();
              return;
            }
            // Keep the original readiness budget across IPC preflight races. A
            // not-ready actor response is safe to sample again only because it
            // occurs before activation or play and only while this token lives.
            if (!pending) pending = { browser, global, id:media.id, pageMediaKey:media.pageMediaKey,
              currentSrc:media.currentSrc, reads:1, deadline:Date.now() + 20000 };
            retire();
            const flight = watchAutoStartFlight = {};
            const lease = watchLease;
            // A later trusted Play may grant a new session while this promise is
            // pending. This reply may retire only the authority it observed.
            const attemptSession = typeof queueGestureSession !== 'undefined' ? queueGestureSession : null;
            const authorized = typeof queueSessionMatchesDocument === 'function' && queueSessionMatchesDocument();
            const expected = typeof queueVideoId === 'function' ? queueVideoId(lease?.src) : '';
            actorQuery('Control', { id: media.id, pageMediaKey: media.pageMediaKey,
              currentSrc: media.currentSrc, action: 'playIfPausedAtStart',
              queueAutoGuard: /^[A-Za-z0-9_-]{11}$/.test(expected), queueAutoActivate: authorized === true && /^[A-Za-z0-9_-]{11}$/.test(expected), queueExpectedVideoId: expected,
              queueAutoPermitted: typeof queueAutoplayPermitted === 'function' && queueAutoplayPermitted() === true,
              queueExpectedMuted: queueSettings.learned ? queueSettings.muted : null,
              queueExpectedVolume: queueSettings.learned ? queueSettings.volume : null }).then(data => {
                const now = queueMedia();
                if (watchBrowser !== browser || watchLease !== lease || queueGlobal() !== global ||
                    now?.id !== media.id || now?.pageMediaKey !== media.pageMediaKey || now?.currentSrc !== media.currentSrc) return;
                watchAutoIdentity = ['match','mismatch','unknown','not-requested'].includes(data?.queueAutoIdentity) ? data.queueAutoIdentity : null;
                watchAutoActivation = ['requested','not-requested','not-authorized','stale','not-paused','not-ready','ad','ad-unknown','unsupported','refused'].includes(data?.queueAutoActivation) ? data.queueAutoActivation : null;
                watchAutoPlay = ['resolved','refused','not-requested'].includes(data?.queueAutoPlayResult) ? data.queueAutoPlayResult : null;
                watchAutoRejection = ['policy','unsupported','interrupted','security','other'].includes(data?.queueAutoRejection) ? data.queueAutoRejection : null;
                const activeFlight = watchAutoStartFlight === flight;
                const retryReady = activeFlight &&
                  (typeof queueGestureSession === 'undefined' || queueGestureSession === attemptSession) &&
                  data?.queueAutoIdentity === 'not-requested' && data?.queueAutoActivation === 'not-ready' &&
                  data?.queueAutoPlayResult === 'not-requested' && pending.reads < 10 && Date.now() <= pending.deadline;
                if (activeFlight) watchAutoStartFlight = null;
                if (retryReady) { watchAutoStartFor = null; watchAutoStartPending = pending; }
                if ((watchAutoIdentity === 'mismatch' || watchAutoIdentity === 'unknown' ||
                     ['ad','ad-unknown','refused','unsupported','stale','not-paused'].includes(watchAutoActivation) ||
                     (watchAutoActivation === 'not-ready' && !retryReady && activeFlight) || watchAutoPlay === 'refused') &&
                    typeof queueRevokeSession === 'function' &&
                    (typeof queueGestureSession === 'undefined' || queueGestureSession === attemptSession)) queueRevokeSession();
              }).catch(() => {});
          } catch (_) { retire(); /* optional retry must not disrupt playback or clock */ }
        }
        function recordAutoplay(result, blocked) {
          if (watchAutoplay) return;
          const reads = ++watchAutoplayReads;
          if (reads > 3) return;                              // three reads is the budget; a slow embed does not reopen it
          // A missing element in the first read is the page still loading, not an answer: `no-media` is only final when
          // the budget is spent and there is still nothing. `playing` and `paused-at-start` are decided at once.
          if (result === 'no-media' && reads < 3) return;
          watchAutoplay = { result, reads };
          if (blocked && !watchAutoplayWarned) {
            watchAutoplayWarned = true;
            // `watchFailed` IS the one console line (`[Zentral video] watch queue · autoplay blocked`), so it is not
            // logged twice — a second warning here would make "once per session" false in the console the owner reads.
            try { watchFailed('autoplay blocked', { host: 'embed', reads }); } catch (_) {}
          }
        }
        function refreshQueueClock() {
          if (!watchBrowser || !watchLease) return;
          if (watchPollBusy) return;
          // A released player may still have an actor query in flight. Its reply
          // must not release the guard for a newer read, even on the same lease.
          // A navigation can also replace the actor document without changing that lease.
          const request = {}, browser = watchBrowser, lease = watchLease, global = queueGlobal();
          let accepted = false;
          watchPollBusy = request;
          // `State` answers for a finished player and for a hidden/audio-only one; `List`
          // deliberately does neither (it feeds Discovery and applies its filters).
          actorQuery('State').then(media => {
            if (watchPollBusy !== request) return;
            watchPollBusy = false; accepted = true;
            if (browser !== watchBrowser || lease !== watchLease || global !== queueGlobal()) return;
            if (!media) {
              // VQ-3.2: a missing element is one of the three answers, and it is NOT "autoplay blocked" — no line for it.
              recordAutoplay('no-media', false);
              // VQ-5.1: the sentence and the buttons are the card's job (watchControls reads the state). What happens
              // here is one console line per entry, for the owner's paste.
              watchPollCount++;
              announceEntryState();
              watchControls();
              return;
            }
            // VQ-3.2: the first reads after opening say whether it plays. A paused element at the start is the autoplay
            // block the owner has reported; a ticking clock is fine; both are recorded, only one warns.
            recordAutoplay(media.paused === true && !(Number(media.currentTime) > 0) ? 'paused-at-start' : 'playing',
              media.paused === true && !(Number(media.currentTime) > 0));
            // VQ-1.21: an answer is an answer, whatever it says about the video. Clearing the count here is also what
            // takes the notice away -- recovery needs no timer of its own.
            watchClockFailures = 0;
            if (typeof queueSampleIsStale === 'function' && queueSampleIsStale(media, browser)) return;
            watchMedia = { browser, global, id: media.id, pageMediaKey: media.pageMediaKey, currentSrc: media.currentSrc,
              naturalEnd: media.naturalEnd === true, pictureInPicture: media.pictureInPicture === true };
            if (typeof queueBindSessionDocument === 'function') queueBindSessionDocument(browser, lease, global, media);
            queueApplyGameQuality();
            watchObservedAudio = {
              muted: typeof media.muted === 'boolean' ? media.muted : null,
              volume: Number.isFinite(media.volume) ? media.volume : null,
            };
            // VQ-1.29: THE OWNER'S SETTINGS FOLLOW THE LISTENING, NOT THE ENTRY.
            //
            // This is the first read of this entry (a new player, a new id), which is the moment the row asks for: the
            // session is applied once the entry has reported, so a fresh <browser> that opened at the provider default
            // gets the level the owner set on item 1 before anyone hears it drift back. `queueSettingsLearn` comes first:
            // on the FIRST answer of a queue it is the seed (the owner's own state), and afterwards it is what keeps a
            // change made on THIS entry available to the next one. Both live before the ad/live early returns below --
            // an ad-playing or live entry has a volume and a rate like any other, and returning early would quietly
            // exclude exactly the entries the row was written about.
            queueSettingsDocument(global);
            try { queueSettingsLearn(media); queueSettingsApply(media); queueStartMuteApply(media); } catch (_) {}
            maybeStartQueuePlayback(media, browser, global);
            // VQ-1.26: WHOSE CLOCK IS THIS?
            //
            // While the provider shows an ad, the element's `currentTime` and `duration` are the AD's. Everything below
            // would otherwise act on them: store the ad's clock as the real video's resume point, move the progress bar,
            // call a paused ad a failed start, let VQ-5.2's skip timer count it, and -- worst -- take the ad's `ended` as
            // the end of the entry and advance the queue. So the ad is handled here, before all of it, and the card is
            // told the clock is not the video's (`watchState.adShowing`): it shows "Ad" and an indeterminate bar.
            watchState.adShowing = media.adShowing === true;
            // VQ-1.20: the provider's reason, kept on the state the same way the ad flag is: one field, read by the one
            // function that decides. `null` means "no error on the page", which is not "unknown".
            watchState.providerError = typeof media.providerError === 'string' ? media.providerError : null;
            if (watchState.adShowing) {
              watchPollCount += 1;
              watchEnded = false;          // the ad's end is not the item's end; the next real end still advances
              watchClockFailures = 0;      // the element answered, whatever it answered
              announceEntryState();        // one console line, and `entryState` says 'ad'
              watchControls();
              return;
            }
            // Divergence is read from where the browser is now (see watchDiverged). The
            // actor never reports a videoId, and YouTube's in-page Next does not change the
            // embed URL — so that case can still be missed rather than guessed at.
            queueLearnDuration(watchItems[watchIndex], media, watchDiverged());
            if (queueMarkByProgress(watchItems[watchIndex], media, watchDiverged())) watchControls();
            if (queueLoopTick(media)) return;
            // Provider-side end: advance exactly like the old frame script did, once.
            // `ended` is the actor's rule (flag OR paused at the very end), not the raw
            // element flag: a provider embed ends by pausing and the flag is gone by the
            // next read, which is why the queue never advanced to the next item.
            if (media.ended === true && !watchEnded) {
              // Reset with the NEXT player, not with the next poll: a new entry starts a new
              // video, and its own end must advance the queue again.
              watchEnded = true;
              const entry = watchItems[watchIndex];
              // VQ-6.9: `one` replays the same entry, so it is NOT "watched" again and NOT finished. The mode decides
              // before anything is marked.
              const next = queueRepeatNext();
              // VQ-6.10: "stop after this item" wins over advancing — the owner asked for a stop, not a roll-over.
              if (!queueSleepAllowsAdvance()) { listRevision++; return; }
              if (entry && next !== watchIndex) entry.watched = true;
              listRevision++;
              if (next != null) {
                // `one` re-opens the same entry from its start; a wrap to 0 is the owner's `all`. 16.10: through the
                // advance chain, because nothing here was asked for by the owner -- VQ-1.23: and because its ANSWER is
                // what decides whether the queue is still able to move.
                queueAdvanceSchedule(next);
              }
              // The notice IS the message the owner sees: `watchControls(text)` only sets the
              // poster line, which is hidden while a player is up.
              else { unloadWatch(); notifyQueue(t("Finished")); }
              return;
            }
            // VQ-1.27: IS THIS ITEM LIVE? The actor already answered (`duration === Infinity`) and the card dropped it.
            // A live item is not a video with a very long duration: it has no end, no position worth remembering and no
            // honest seek target, so the flag decides three things below rather than being displayed and forgotten.
            watchState.live = media.live === true;
            try { window.ZentralMediaPlayer?.markLive?.(watchLease, watchState.live); } catch (_) {}
            // Resume position: the queue owns the embed's clock, so it reports it. A finished
            // video clears its own checkpoint instead of leaving a stale one. A LIVE one is never checkpointed: its
            // clock is a position in a stream that will not be there next time (`markLive` above is what makes the
            // loader agree, and it also retires a point an early read may have stored before this flag arrived).
            try {
              if (!watchState.live && watchLease && Number.isFinite(media.currentTime))
                // VQ-1.10: the duration goes with it, so the player can recognise "stopped in its last seconds" as
                // finished instead of storing a resume point three seconds before the end.
                window.ZentralMediaPlayer?.checkpoint?.(watchLease, media.currentTime, media.ended === true, media.duration);
            } catch (_) {}
            if (Number.isFinite(media.currentTime)) watchState.time = Math.max(0, media.currentTime);
            if (Number.isFinite(media.duration)) watchState.duration = Math.max(0, media.duration);
            // A started-muted picture says so, so the speaker control can unmute on purpose.
            if (typeof media.muted === 'boolean') watchState.muted = media.muted;
            // VQ-1.29: the two numbers the row is about. The actor has always answered them; the card dropped them here,
            // which is why the session had nothing to carry.
            if (Number.isFinite(media.volume)) watchState.volume = media.volume;
            if (Number.isFinite(media.playbackRate)) watchState.rate = media.playbackRate;
            // 16.10: a QUEUE-OWNED start that had to be muted (the platform refused an audible play because nothing
            // was asked for) is undone by the owner's first real gesture in the card -- and by nothing else. A
            // deliberate press never reaches here with the entry marked, so a mute the owner chose stays chosen.
            // Read from THIS poll's `media`, not from `watchState`: the assignment above is one line old and the paused
            // one has not run yet, so the state object would still describe the previous read.
            if (media.muted === true && media.paused === false) {
              try {
                if (queueNoteMutedStart(watchItems[watchIndex])) queueArmUnmuteGesture(watchItems[watchIndex]);
              } catch (_) {}
            }
            if (typeof media.paused === 'boolean' && media.paused !== watchState.paused) {
              watchState.paused = media.paused;
              schedulePoll();      // a paused player is read less often
            }
            watchPollCount++;
            announceEntryState();
            // VQ-6.7: the clock reply is also the only place a real title can come from. Learned BEFORE watchControls()
            // below, so the row, the head and the poster all show it on the same repaint.
            try {
              const learned = watchState?.title;
              if (learned) queueLearnTitle(watchIndex, learned);
            } catch (_) {}
            // VQ-5.2: the entry is still failing? then the one-shot skip may have come due. After the state is known and
            // before the card is repainted, so a skip repaints the NEW entry's row rather than the dead one's.
            try { if (maybeSkipFailed()) return; } catch (_) {}
            watchControls();
          }).catch(() => {
            if (!accepted && watchPollBusy !== request) return;
            if (!accepted) watchPollBusy = false;
            // VQ-1.21: count only a failure belonging to the current player.
            if (browser === watchBrowser) {
              if (lease !== watchLease || global !== queueGlobal()) return;
              watchClockFailures += 1;
              try { watchControls(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.paint', error); }
            }
          });
        }
        function attachTransport(lease) {
          detachTransport();
          // VQ-5.3: the live limit counts from here, so "this stream never started" has a start to measure from.
          watchOpenedAt = Date.now();
          if (!lease?.browser) return;
          // schedulePoll performs the first read and owns its next deadline.
          schedulePoll();
        }
        // The whole point of this mode is being light: one self-rescheduling read, slower when
        // it cannot help (paused) or cannot be seen (background window), never two at once.
        // schedulePoll is both the timeout body and the re-arm, so the read and the next
        // deadline are one function; it returns without arming when there is no player.
        function pollDelay() {
          if (!watchBrowser || !watchLease) return 0;
          if (document.hidden) {
            if (queueLoopState && queueLoopState.b !== null && !watchState.paused && !watchState.live && !watchState.adShowing) return 1000;
            const { time, duration, live } = watchState;
            if (!live && Number.isFinite(time) && time >= 0 && Number.isFinite(duration) && duration > 0 && duration - time < 8)
              return 1000;
            return 5000;
          }
          if (watchState.paused) return 2500;
          return 1000;
        }
        function schedulePoll() {
          if (watchPoll != null) clearTimeout(watchPoll);
          watchPoll = null;
          const delay = pollDelay();
          if (!delay) return;
          // One read per tick; while autoplay is undecided, shorten the next
          // deadline instead of issuing another concurrent content-process query.
          if (watchLease) refreshQueueClock();
          watchPoll = setTimeout(schedulePoll, !watchAutoplay ? Math.min(delay, 400) : delay);
        }
        // The provider's header is gone in the clean surface; the bar's progress is the clock.
        function seekFromBar(fraction) {
          // VQ-1.27: a live item's duration is Infinity, so the fraction would be 0 of Infinity -- a seek to nowhere
          // dressed as a percentage. The bar is disabled on the card; this is the second lock, for a press that got
          // through before the flag arrived.
          if (watchState.live === true) return false;
          if (!Number.isFinite(fraction) || !(watchState.duration > 0)) return false;
          const time = Math.max(0, Math.min(watchState.duration - 0.25, watchState.duration * Math.max(0, Math.min(1, fraction))));
          return queueControl('seek', time);
        }
        function detachTransport() {
          if (watchPoll != null) clearTimeout(watchPoll);
          watchPoll = null; watchMedia = null; watchObservedAudio = null; watchPlayRejection = null; watchPlayActivation = null; watchAutoIdentity = null; watchAutoActivation = null; watchAutoPlay = null; watchAutoRejection = null; watchPollBusy = false; watchPollCount = 0;
          queueRatePending = null; queueVolumePending = null; queueVolumeUntil = 0; queueLoopState = null;
          watchOpenedAt = 0;
          watchAutoplay = null; watchAutoplayReads = 0;
          watchAutoStartFor = null; watchAutoStartPending = null; watchAutoStartFlight = null;
          watchPosterWarned = false; watchEnded = false;
        }
        function fillQueueList(ui) {
          if (!ui.details.open) return;
          if (ui.revision !== listRevision) {
            const items = document.createDocumentFragment();
            // VQ-6.2: built from the VISIBLE indices -- a hidden row is absent, not disabled -- and every option keeps the
            // real queue index as its value, so choosing one still means the same entry it always did.
            for (const i of queueVisibleIndices()) {
              const entry = watchItems[i];
              if (!entry) continue;
              const option = document.createElement('option'); option.value = String(i);
              option.textContent = `${entry.skipped ? '⚠ ' : entry.watched ? '✓ ' : ''}${i+1}. ${entry.title}`;
              items.append(option);
            }
            ui.list.replaceChildren(items);
            ui.revision = listRevision;
            // VQ-6.1: one ✕ per visible row, with the row's real index on the button -- after a VQ-6.2 filter the list
            // is shorter than the queue, so position-in-list is not an index.
            try {
              const rows = document.createDocumentFragment();
              for (const i of queueVisibleIndices()) {
                const entry = watchItems[i];
                if (!entry) continue;
                const line = document.createElement('div');
                line.className = 'zvp-queue-remove-line';
                // VQ-6.3: the row carries its own queue index, so a drop knows which entry was dragged without
                // consulting the list's selection (which the drag has not changed yet).
                line.dataset.zvpIndex = String(i);
                if (watchItems[i]?.watched) line.dataset.zvpWatched = 'true';
                if (i === watchIndex) { line.dataset.zvpCurrent = 'true'; ui.currentLine = line; }
                // Where this one was left, as a thin bar under its name.
                const left = window.ZentralMediaPlayer?.resumeSeconds?.(entry.src) || 0;
                if (left > 0 && entry.queueDuration > 0) line.style?.setProperty?.('--zvp-progress', Math.min(100, Math.round(left / entry.queueDuration * 100)) + '%');
                const name = document.createElement('span');
                name.className = 'zvp-queue-remove-title';
                name.textContent = `${i + 1}. ${entry.title}`;
                const remove = document.createElement('button');
                remove.type = 'button';
                remove.textContent = '✕';
                remove.dataset.zvpAction = 'remove';
                remove.dataset.zvpIndex = String(i);
                remove.title = t("Remove from the queue");
                remove.setAttribute('aria-label', remove.title);
                // VQ-6.4: ⤒ on every row except the one already playing or already next — a button that would change
                // nothing is a button that lies.
                if (i !== watchIndex && i !== watchIndex + 1) {
                  const playNext = document.createElement('button');
                  playNext.type = 'button';
                  playNext.textContent = '⤒';
                  playNext.dataset.zvpAction = 'play-next';
                  playNext.dataset.zvpIndex = String(i);
                  playNext.title = t("Play next");
                  playNext.setAttribute('aria-label', playNext.title);
                  line.append(playNext);
                }
                line.append(name, remove);
                rows.append(line);
              }
              // N34: an empty list says what to do and offers the way back.
              if (!watchItems.length && typeof queueListBack === 'function' && queueListsNamed()) {
                const hint = document.createElement('div');
                hint.className = 'zvp-queue-empty';
                const text = document.createElement('p');
                text.textContent = t("This list is empty. Add a video with Alt + middle-click or ＋.");
                hint.append(text);
                const back = queueListBack();
                if (back) {
                  const button = document.createElement('button');
                  button.type = 'button';
                  button.textContent = `← ${back.name}`;
                  button.addEventListener('click', () => queueListSwitch(back.id));
                  hint.append(button);
                }
                rows.append(hint);
              }
              ui.removeRows?.replaceChildren(rows);
            } catch (_) {}
          }
          ui.paintPicks?.();
          if (typeof queuePaintLists === 'function') queuePaintLists(ui);
          const selected = ui.editing ? watchItems.indexOf(ui.picked) : watchIndex;
          if (ui.list.value !== String(selected)) ui.list.value = String(selected);
          setFlag(ui.up, 'disabled', selected <= 0); setFlag(ui.down, 'disabled', selected < 0 || selected >= watchItems.length-1);
        }
        // VQ-11.12: only clock observations teach durations; never use an ad, live stream,
        // invalid duration or known divergent player as evidence about the requested entry.
        function queueLearnDuration(entry, media, diverged) {
          if (!entry || !media || diverged || media.adShowing === true) return false;
          // A previously learned clock is no longer a valid playlist length once
          // this entry is known to be live (including a finite Twitch timeline).
          if (media.live === true) { delete entry.queueDuration; return false; }
          if (!Number.isFinite(media.duration) || media.duration <= 0) return false;
          entry.queueDuration = media.duration;
          return true;
        }
        // Read a single JSON object from YouTube's returned page as data only: never
        // evaluate page scripts. The provider format is unofficial and may disappear.
        function queueReadPlayerResponse(html) {
          if (typeof html !== 'string' || html.length > 3000000) return null;
          const anchor = /(?:var\s+)?ytInitialPlayerResponse\s*=\s*/g;
          const hit = anchor.exec(html);
          if (!hit || anchor.exec(html)) return null;
          const start = hit.index + hit[0].length;
          if (html[start] !== '{') return null;
          let depth = 0, quoted = false, escaped = false;
          for (let i = start; i < html.length; i++) {
            const c = html[i];
            if (quoted) {
              if (escaped) escaped = false;
              else if (c === '\\') escaped = true;
              else if (c === '"') quoted = false;
              continue;
            }
            if (c === '"') { quoted = true; continue; }
            if (c === '{') depth++;
            else if (c === '}' && --depth === 0) {
              try { return JSON.parse(html.slice(start, i + 1)); } catch (_) { return null; }
            }
          }
          return null;
        }
        function queueDurationFromWatchPage(html, id) {
          if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{11}$/.test(id)) return null;
          const data = queueReadPlayerResponse(html), info = data?.videoDetails;
          if (data?.playabilityStatus?.status !== 'OK' || info?.videoId !== id ||
              info?.isLiveContent !== false || info?.isLive === true || info?.isUpcoming === true ||
              data?.microformat?.playerMicroformatRenderer?.liveBroadcastDetails?.isLiveNow === true ||
              typeof info?.lengthSeconds !== 'string' || !/^\d{1,8}$/.test(info.lengthSeconds)) return null;
          const duration = Number(info.lengthSeconds);
          return Number.isSafeInteger(duration) && duration > 0 && duration <= 31536000 ? duration : null;
        }
        // The video's own name from the same page data, for live videos too (they have no length).
        function queueTitleFromWatchPage(html, id) {
          const info = queueReadPlayerResponse(html)?.videoDetails;
          return info?.videoId === id && typeof info.title === 'string' ? info.title : '';
        }
        // N25: chapters are the timestamps of a video's description, by YouTube's own rules: the first is 0:00, at least
        // three, in order, ten seconds apart.
        function queueParseChapters(description) {
          const found = [];
          for (const line of String(description || '').slice(0, 20000).split('\n')) {
            const hit = /^\s*[([]?((?:\d{1,2}:)?\d{1,2}:\d{2})[)\]]?\s*[-–—|:]?\s*(.+)$/.exec(line);
            if (!hit) continue;
            const seconds = hit[1].split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
            const title = hit[2].trim().slice(0, 60);
            if (!title || (!found.length && seconds !== 0) || (found.length && seconds < found[found.length - 1][0] + 10)) continue;
            found.push([seconds, title]);
            if (found.length >= 50) break;
          }
          return found.length >= 3 ? found : [];
        }
        // Kept by video id, so they survive restarts and history restores. Only videos WITH chapters are saved.
        const QUEUE_CHAPTERS_KEY = 'zen.workspace.zentral.video_preview.chapters';
        let queueChapterMap = null;
        function queueChapters() {
          if (queueChapterMap) return queueChapterMap;
          queueChapterMap = new Map();
          try {
            for (const [id, list] of JSON.parse(Services.prefs.getStringPref(QUEUE_CHAPTERS_KEY, '') || '[]')) {
              if (typeof id === 'string' && Array.isArray(list)) queueChapterMap.set(id, list);
            }
          } catch (_) {}   // a cache: ↻ fetches it again
          return queueChapterMap;
        }
        function queueChaptersSet(id, list) {
          const map = queueChapters();
          map.delete(id);
          map.set(id, list);
          if (!queueRememberOn()) return;
          try {
            Services.prefs.setStringPref(QUEUE_CHAPTERS_KEY, JSON.stringify([...map].filter(row => row[1].length).slice(-100)));
          } catch (_) {}
        }
        function queueReadChapters(html, id) {
          const info = queueReadPlayerResponse(html)?.videoDetails;
          if (info?.videoId === id) queueChaptersSet(id, queueParseChapters(info.shortDescription));
        }
        // Marks under the seek bar and a jump list. Writes only on change: an idle repaint touches nothing.
        function queuePaintChapters(ui) {
          if (!ui.chapterRow) return;
          const key = canonicalMediaKey(watchItems[watchIndex]?.url);
          const duration = watchState.duration;
          const usable = key?.startsWith('yt:') && duration > 0 && !watchState.live && !watchState.adShowing && !watchDiverged();
          const list = usable ? (queueChapters().get(key.slice(3)) || []).filter(row => row[0] < duration) : [];
          setFlag(ui.chapterRow, 'hidden', !list.length);
          if (!list.length) return;
          const signature = `${key}|${Math.round(duration)}|${list.length}`;
          if (ui.chapterSignature !== signature) {
            ui.chapterSignature = signature;
            ui.chapterList.textContent = '';
            list.forEach(([seconds, title]) => {
              const option = document.createElement('option');
              option.textContent = `${clock(seconds)}  ${title}`;
              option.value = String(seconds);
              ui.chapterList.append(option);
            });
            const marks = list.slice(1).map(([seconds]) => {
              const at = (seconds / duration * 100).toFixed(2);
              return `transparent calc(${at}% - 1px), currentColor calc(${at}% - 1px), currentColor calc(${at}% + 1px), transparent calc(${at}% + 1px)`;
            });
            ui.chapterMarks.style.backgroundImage = `linear-gradient(to right, ${marks.join(', ')})`;
          }
          let current = list[0][0];
          for (const [seconds] of list) if (seconds <= watchState.time) current = seconds;
          if (ui.chapterList.value !== String(current)) ui.chapterList.value = String(current);
        }
        // One opt-in request at a time; no media player, cookies, page scripts, or
        // third-party service. Results are attached only to the unchanged queue run.
        function queueDurationCancel() {
          const run = queueDurationRun;
          if (!run) return false;
          queueDurationRun = null;
          try { run.controller?.abort(); } catch (_) {}
          if (run.ui?.durationButton) {
            run.ui.durationButton.textContent = '↻';
            run.ui.durationButton.title = t("Fetch public YouTube pages for videos with an unknown length, name or chapters. YouTube receives their video IDs and your network address. No video will be played. Inaccessible or live videos stay without a length.");
            run.ui.durationButton.setAttribute('aria-label', run.ui.durationButton.title);
          }
          if (run.ui?.durationStatus) run.ui.durationStatus.textContent = t("Duration check cancelled");
          return true;
        }
        async function queueCheckDurations(ui, automatic = false) {
          if (queueDurationRun) { queueDurationCancel(); return; }
          const entries = watchItems.slice(), session = watchSession, card = watchCard;
          let revision = listRevision;
          const tasks = [];
          for (const entry of entries) {
            const key = canonicalMediaKey(entry.url);
            const chaptersDue = key?.startsWith('yt:') && typeof queueChapters === 'function' && !queueChapters().has(key.slice(3));
            if (!chaptersDue && Number.isFinite(entry.queueDuration) && entry.queueDuration > 0 && !queueIsPlaceholderTitle(entry.title)) continue;
            if (automatic && queueAutoTried.has(entry)) continue;
            if (key?.startsWith('yt:')) tasks.push({entry, url:entry.url, id:key.slice(3)});
          }
          if (!tasks.length) { ui.durationStatus.textContent = t("No unknown YouTube durations to check"); return; }
          const run = queueDurationRun = {ui, controller:null};
          const current = () => queueDurationRun === run && !disposed && watchCard === card &&
            watchSession === session && listRevision === revision && watchItems.length === entries.length &&
            entries.every((entry, index) => watchItems[index] === entry);
          ui.durationButton.textContent = '✕';
          ui.durationButton.title = t("Cancel duration check");
          ui.durationButton.setAttribute('aria-label', ui.durationButton.title);
          let checked = 0, found = 0;
          try {
            for (const task of tasks) {
              if (!current()) break;
              if (typeof queueAutoTried !== 'undefined') queueAutoTried.add(task.entry);
              ui.durationStatus.textContent = t("Checking durations") + ' ' + checked + '/' + tasks.length;
              const controller = run.controller = new AbortController();
              const timer = setTimeout(() => controller.abort(), 12000);
              let reader = null;
              try {
                const response = await fetch('https://www.youtube.com/watch?v=' + task.id, {
                  method:'GET', credentials:'omit', redirect:'error', referrerPolicy:'no-referrer',
                  cache:'no-store', signal:controller.signal,
                });
                if (!response.ok || !response.body?.getReader) continue;
                reader = response.body.getReader();
                const decoder = new TextDecoder(), parts = [];
                let bytes = 0, complete = false;
                for (;;) {
                  const chunk = await reader.read();
                  if (chunk.done) { complete = true; break; }
                  bytes += chunk.value.byteLength;
                  if (bytes > 3000000 || !current() || controller.signal.aborted) break;
                  parts.push(decoder.decode(chunk.value, {stream:true}));
                }
                if (!complete || !current() || controller.signal.aborted) continue;
                parts.push(decoder.decode());
                const page = parts.join('');
                // Only a placeholder name is replaced. Our own rename must not read as "queue changed".
                if (task.entry.url === task.url && queueLearnTitle(watchItems.indexOf(task.entry), queueTitleFromWatchPage(page, task.id))) {
                  revision = listRevision;
                }
                if (typeof queueReadChapters === 'function') { queueReadChapters(page, task.id); watchControls(); }
                const duration = queueDurationFromWatchPage(page, task.id);
                if (duration !== null && task.entry.url === task.url &&
                    !(Number.isFinite(task.entry.queueDuration) && task.entry.queueDuration > 0)) {
                  task.entry.queueDuration = duration; found++; watchControls();
                }
              } catch (_) {
                // Private URLs, response contents and network errors are never logged.
              } finally {
                clearTimeout(timer);
                try { await reader?.cancel(); } catch (_) {}
                if (run.controller === controller) run.controller = null;
                checked++;
              }
            }
          } finally {
            if (queueDurationRun === run) {
              const stopped = !current();
              queueDurationRun = null;
              ui.durationButton.textContent = '↻';
              ui.durationButton.title = t("Fetch public YouTube pages for videos with an unknown length, name or chapters. YouTube receives their video IDs and your network address. No video will be played. Inaccessible or live videos stay without a length.");
              ui.durationButton.setAttribute('aria-label', ui.durationButton.title);
              ui.durationStatus.textContent = t("New durations found") + ': ' + found + ' · ' + t("Checked") + ': ' + checked +
                (stopped ? ' · ' + t("Queue changed; check stopped") : '');
            }
          }
          if (typeof queueAutoPending !== 'undefined' && queueAutoPending) { queueAutoPending = false; queueAutoDetails(); }
        }
        function queueDurationTotals(items, index, time) {
          let total = 0, remaining = 0, unknown = 0;
          for (let i = 0; i < items.length; i++) {
            const duration = items[i]?.queueDuration;
            if (!Number.isFinite(duration) || duration <= 0) { unknown++; continue; }
            total += duration;
            if (i >= index) remaining += i === index
              ? Math.max(0, duration - (Number.isFinite(time) ? Math.max(0, time) : 0)) : duration;
          }
          return { total, remaining, unknown };
        }
        // N35: the line under the list button: "Main · 12 videos · 1 h 40 min left". The long form is its tooltip.
        function queueHeaderText(result) {
          const parts = [];
          if (typeof queueListsNamed === 'function' && queueListsNamed()) {
            const state = queueListsState();
            parts.push(state.lists.find(list => list.id === state.active)?.name || '');
          }
          parts.push(`${watchItems.length} ${t("videos")}`);
          if (result.remaining > 0) {
            const minutes = Math.ceil(result.remaining / 60), hours = Math.floor(minutes / 60);
            // "≈" while some lengths are unknown: they are not zero.
            parts.push(`${result.unknown ? '≈ ' : ''}${hours ? hours + ' h ' + (minutes % 60) + ' min' : minutes + ' min'} ${t("left")}`);
          }
          return parts.join(' · ');
        }
        // N32: the playing row's progress bar. Written only when the whole percent or the row changes.
        function queuePaintProgress(ui) {
          const line = ui.currentLine;
          if (!line?.style?.setProperty || !(watchState.duration > 0) || !watchBrowser) return;
          const percent = Math.max(0, Math.min(100, Math.round((watchState.time || 0) / watchState.duration * 100)));
          if (ui.progressLine === line && ui.progressShown === percent) return;
          ui.progressLine = line; ui.progressShown = percent;
          line.style.setProperty('--zvp-progress', percent + '%');
        }
        // N31: opt-in lookup of names and lengths after adding. One debounced pass; each video is asked for once.
        let queueAutoTimer = null, queueAutoPending = false;
        const queueAutoTried = new WeakSet();
        function queueAutoDetails() {
          try { if (!Services.prefs.getBoolPref('zen.workspace.zentral.video_preview.queue_auto_details', false)) return; } catch (_) { return; }
          if (queueAutoTimer !== null) clearTimeout(queueAutoTimer);
          queueAutoTimer = setTimeout(() => {
            queueAutoTimer = null;
            const ui = watchCard?._controls;
            if (!ui || disposed) return;
            queueFetchDeArrow();
            // A running pass is never cancelled by this; it starts the next one when it ends.
            if (queueDurationRun) { queueAutoPending = true; return; }
            queueCheckDurations(ui, true);
          }, 1500);
        }
        function queueDurationLabel(result) {
          const format = seconds => {
            const minutes = Math.ceil(seconds / 60), hours = Math.floor(minutes / 60);
            return hours ? hours + ' h ' + (minutes % 60) + ' m' : minutes + ' m';
          };
          if (result.unknown) {
            // Unknown durations are not zero: label any subtotal as known-only and
            // do not present an all-unknown queue as a zero-minute playlist.
            const subtotal = result.total > 0
              ? '≈ ' + format(result.total) + ' ' + t("known total") + ' · ≈ ' + format(result.remaining) + ' ' + t("known left")
              : t("No durations known");
            return t("Playlist") + ' · ' + subtotal + ' · ' + t("partial") + ' (? ' + result.unknown + ')';
          }
          return t("Playlist") + ' · ≈ ' + format(result.total) + ' ' + t("total") + ' · ≈ ' + format(result.remaining) + ' ' + t("left");
        }
        function clock(seconds) {
          const s = Math.max(0, Math.floor(seconds || 0)), m = Math.floor(s / 60);
          return Math.floor(m / 60) + ':' + String(m % 60).padStart(2,'0') + ':' + String(s % 60).padStart(2,'0');
        }
        function buildWatchCard(card) {
          const el = (tag, cls, text) => {
            const n = document.createElement(tag);
            if (cls) n.className = cls;
            if (text !== undefined) n.textContent = text;
            return n;
          };
          card.setAttribute('aria-label', t("Watch queue"));
          // One copy of each fact: the title here only while a player is up (the poster
          // names the entry before that), and the position once.
          const head = el('div','zvp-card-head');
          const titleEl = el('strong','zvp-queue-title'); titleEl.hidden = true;
          const position = el('span','zvp-card-meta');
          // 16.13 (owner: "cant exit the embeded full screen big picture with a button have to click esc key").
          // In fullscreen the picture takes the whole window, so the ⛶ in the toolbar row is the first thing that
          // becomes unreachable -- the one control that would leave is the one fullscreen swallows. This is the same
          // action in the one place fullscreen cannot take away: the head, which sits above the picture (order 0) and
          // is kept visible by the fullscreen rule. It is built here, hidden until fullscreen, and it calls
          // `queueExitFullscreen()` -- the very door Escape uses -- so there is still one path out, not two.
          const exitFullscreen = el('button','zvp-queue-exit-fullscreen','⤡');
          exitFullscreen.type = 'button';
          exitFullscreen.hidden = true;
          exitFullscreen.setAttribute('data-zvp-action','exit-fullscreen');
          exitFullscreen.addEventListener('click', () => { queueExitFullscreen(); });
          const chatFullscreen = el('button','zvp-chat-fullscreen-toggle','☏');
          chatFullscreen.type = 'button'; chatFullscreen.title = t("Open chat for selected queue item; the provider receives the item and your network address. The player may differ");
          chatFullscreen.setAttribute('aria-label', chatFullscreen.title);
          chatFullscreen.addEventListener('click', event => queueOpenChat(event));
          // Opt-in Big chrome auto-hide; it never changes the provider or player lease.
          const bigControls = el('button','zvp-queue-big-controls','◧');
          bigControls.type = 'button'; bigControls.dataset.zvpAction = 'big-controls';
          const syncBigControls = () => {
            const on = card.hasAttribute('data-big-controls-auto');
            bigControls.setAttribute('aria-pressed', String(on));
            bigControls.title = on ? t("Keep video controls visible") : t("Auto-hide video controls");
            bigControls.setAttribute('aria-label', bigControls.title);
          };
          bigControls.addEventListener('click', () => {
            if (!card.hasAttribute('data-enlarged') || card.hasAttribute('data-enlarged-fullscreen')) return;
            card.toggleAttribute('data-big-controls-auto');
            queueBigControlsAuto = card.hasAttribute('data-big-controls-auto');
            try { Services.prefs.setBoolPref('zen.workspace.zentral.video_preview.queue_big_controls_auto', queueBigControlsAuto); } catch (_) {}
            syncBigControls();
            try { applyQueueBigRect(); } catch (_) {}
            if (typeof queueChatSync === 'function') queueChatSync(true);
          });
          bigControls.syncPressed = syncBigControls;
          syncBigControls();
          head.append(chatFullscreen, titleEl, position, exitFullscreen);
          head.append(bigControls);
          // The slot: one stage per renderer, only one of them visible ever.
          const stage = el('div','zvp-queue-stage');
          // The stage must exist in the card before anything mounts into it: the player
          // host has to be connected, and the strips are the picture's own controls.
          card.append(head, stage);
          const poster = el('button','zvp-queue-poster');
          poster.type = 'button';
          const posterTitle = el('strong','zvp-queue-poster-title');
          const posterMeta = el('span','zvp-queue-poster-meta');
          const posterPlay = el('span','zvp-queue-poster-play','▶');
          poster.append(posterPlay, posterTitle, posterMeta);
          poster.addEventListener('click', event => {
            // Poster click is the owner's first gesture: it starts the very same lease
            // the queue uses. It never creates a second player.
            if (watchBrowser) { const starting = watchState.paused === true; if (sendTransport({ action:'toggle' }, event.isTrusted === true) && starting) queueGrantSession(event); return; }
            if (playWatch(watchIndex)) queueGrantSession(event);
          });
          stage.append(poster);
          // Edge skip targets live in their own thin strips. They are transparent and
          // invisible until hover, so they never obstruct the picture.
          const edgeBack = el('button','zvp-queue-edge zvp-queue-edge-back','‹');
          const edgeForward = el('button','zvp-queue-edge zvp-queue-edge-forward','›');
          edgeBack.type = edgeForward.type = 'button';
          edgeBack.title = t("Back 10 seconds"); edgeForward.title = t("Forward 10 seconds");
          edgeBack.setAttribute('aria-label', edgeBack.title);
          edgeForward.setAttribute('aria-label', edgeForward.title);
          edgeBack.addEventListener('click', () => queueControl('seekRelative', -10));
          edgeForward.addEventListener('click', () => queueControl('seekRelative', 10));
          stage.append(edgeBack, edgeForward);
          // One toolbar block with a primary row and a separate, initially hidden More row.
          // No browser subtree moves when More opens: only this group's hidden property changes.
          // Both compact and Big queue views use these same focusable controls.
          const row = el('div','zvp-queue-controls');
          const rowMain = el('div','zvp-queue-row-main');
          const rowMore = el('div','zvp-queue-row-more');
          // Task 0: the owner requests a genuinely separate More row in both views.
          // Less frequent tools live here; transport, audio, Big, close and More stay visible.
          const rowExtra = el('div','zvp-queue-row-extra');
          rowExtra.hidden = true;
          row.append(rowMain, rowMore, rowExtra);
          if (typeof document.createXULElement === 'function') row.setAttribute('data-zvp-menu-more', 'true');
          if (typeof queueFitPip === 'function') queueFitPip(rowMain, rowMore);
          const button = (cls, text, action, name) => {
            const node = el('button', cls, text);
            node.type = 'button';
            if (name) node.dataset.zvpAction = name;
            node.addEventListener('click', action);
            (name === 'more' || name === 'pip' || name === 'playlist-off' || name === 'previous' || name === 'play' || name === 'next' || name === 'queue-chat' ||
              name === 'big' || name === 'close' ? rowMain :
              name === 'sleep' || name === 'clear-watched' || name === 'hide-watched' || name === 'add-clipboard' || name === 'queue-history' ||
              name === 'ab-loop' || name === 'open-in-tab' || name === 'shuffle-toggle' || name === 'repeat' || name === 'copy-markdown' || name === 'copy-urls' || name === 'copy-current-time' ||
              name === 'rate-down' || name === 'rate-up'
                ? rowExtra : rowMore).append(node);
            return node;
          };
          const prev = button('','⏮',event => queueNavigateFromGesture(event, () => playWatch(watchIndex-1)),'previous');
          // `action`, never `type`: the actor switches on `action`, and a command with no
          // action falls through to its reply untouched -- a press that looks accepted and
          // changes nothing (the owner's "Pause button stopped working").
          const toggle = button('','▶',event => {
            if (watchBrowser) {
              const starting = watchState.paused === true;
              const sent = sendTransport({action:'toggle'}, event.isTrusted === true);
              if (sent && starting) queueGrantSession(event);
              return sent;
            }
            if (playWatch(watchIndex)) return queueGrantSession(event);
            return false;
          },'play');
          const next = button('','⏭',event => queueNavigateFromGesture(event, () => playWatch(watchIndex+1)),'next');
          const close = button('','✕',() => closeWatch(),'close');
          const pip = button('','⧉',() => queueTogglePiP(),'pip');
          pip.title = t("Picture-in-Picture"); pip.setAttribute('aria-label', pip.title);
          const off = button('','⏏',() => queueParkPlaylist(),'playlist-off');
          off.title = t("Turn the playlist off and keep it");
          off.setAttribute('aria-label', off.title);
          // VQ-6.10: the sleep timer was a ☾ button wired to an empty function. One press, one state, one timeout.
          const sleep = button('','☾',() => queueSleepCycle(),'sleep');
          // VQ-6.2: clear every ✓, and a filter that hides the marked rows (never the playing one). The glyph is the
          // filter's state and its title names the press, so neither button needs a label.
          const clearWatched = button('','✓−',() => clearWatchedEntries(),'clear-watched');
          clearWatched.dataset.zvpAction = 'clear-watched';
          clearWatched.title = t("Clear watched marks");
          clearWatched.setAttribute('aria-label', clearWatched.title);
          const hideWatched = button('','◎',() => queueSetHideWatched(!queueHideWatched),'hide-watched');
          hideWatched.dataset.zvpAction = 'hide-watched';
          hideWatched.title = t("Hide watched");
          hideWatched.setAttribute('aria-label', hideWatched.title);
          // VQ-6.11: two small icons, Markdown and bare URLs. Their whole explanation is the hover title.
          const copyMd = button('','⧉',() => queueCopy('markdown'),'copy-markdown');
          copyMd.dataset.zvpAction = 'copy-markdown';
          copyMd.title = t("Copy queue as Markdown");
          copyMd.setAttribute('aria-label', copyMd.title);
          const copyUrls = button('','⛓',() => queueCopy('urls'),'copy-urls');
          copyUrls.dataset.zvpAction = 'copy-urls';
          copyUrls.title = t("Copy queue as URLs");
          copyUrls.setAttribute('aria-label', copyUrls.title);
          const copyTime = button('','◷',() => queueCopyCurrentTime(),'copy-current-time');
          copyTime.title = t("Copy link at current time");
          copyTime.setAttribute('aria-label', copyTime.title);
          const history = button('','🕘',event => queueHistoryPopup?.open(event.currentTarget),'queue-history');
          history.title = t("Restore a saved queue"); history.setAttribute('aria-label', history.title);
          const openTab = button('','⇗',event => queueOpenCurrentInTab(event),'open-in-tab');
          let keepsEntry = false;
          try { keepsEntry = Services.prefs.getBoolPref('zen.workspace.zentral.video_preview.queue_keep_after_open', false) === true; } catch (_) {}
          openTab.title = keepsEntry ? t("Open the current moment in a new tab and keep it in the queue")
            : t("Open the current moment in a new tab and remove it from the queue");
          openTab.setAttribute('aria-label', openTab.title);
          const chat = button('','☏',event => queueOpenChat(event),'queue-chat');
          chat.title = t("Open chat for selected queue item; the provider receives the item and your network address. The player may differ"); chat.setAttribute('aria-label', t("Show or hide stream chat"));
          const loopButton = button('','A–B',() => queueLoopMark(),'ab-loop');
          loopButton.title = t("Mark loop start"); loopButton.setAttribute('aria-label', loopButton.title);
          const rateDown = button('','−×',() => queueRateStep(-1),'rate-down');
          const rateUp = button('','+×',() => queueRateStep(1),'rate-up');
          rateDown.title = t("Decrease playback speed"); rateDown.setAttribute('aria-label', rateDown.title);
          rateUp.title = t("Increase playback speed"); rateUp.setAttribute('aria-label', rateUp.title);
          const volumeButton = button('','🔊',() => { if (!queueVolumePending) sendTransport({ action:'mute' }); },'volume');
          volumeButton.title = t("Toggle mute"); volumeButton.setAttribute('aria-label', volumeButton.title);
          const volumeLabel = el('span','zvp-queue-volume'); volumeLabel.hidden = true;
          // AUD-12: a fresh empty label, never a browser-containing subtree.
          head.append(volumeLabel);
          card.addEventListener('wheel', queueVolumeWheel, { passive: false });
          const rateLabel = el('span','zvp-queue-rate'); rateLabel.hidden = true;
          // AUD-12: a newly created empty span, not a moved subtree or a browser owner.
          head.append(rateLabel);
          // VQ-6.9: one icon, three states (off / all / one). The glyph and the title are repainted in watchControls from
          // queueRepeatGlyph/Label, so the button is the state and not a second place to keep it.
          const repeat = button('','⟲',() => queueRepeatCycle(),'repeat');
          // U01: the shuffle MODE, behind ⋯ with the other rare tools. The button is the state (`aria-pressed`), like ⟲.
          const shuffleToggle = button('','⇄',() => queueShuffleToggle(),'shuffle-toggle');
          shuffleToggle.title = t("Shuffle the playlist"); shuffleToggle.setAttribute('aria-label', shuffleToggle.title);
          shuffleToggle.setAttribute('aria-pressed', 'false');
          // YouTube's own UI is opt-in: its chrome covers the play area at sidebar width.
          const audio = button('','♪',() => {
            // Two different needs, one control when the title changes: a muted embed is
            // unmuted (an explicit press, which the autoplay policy allows); otherwise the
            // picture is collapsed to audio only, exactly as before.
            if (watchBrowser && watchState.muted) { queueControl('unmute'); return; }
            setAudioOnly(!watchAudioOnly);
          },'audio-only');
          const big = button('','⛶',() => setQueueBig(!watchCard?.hasAttribute('data-enlarged')),'big');
          // VQ-6.15: ⋯ opens the rare group. It lives on the bar (last), because the button that reveals a control has to
          // be reachable while collapsed. State is the group's own `hidden`; `aria-expanded` only mirrors it.
          const moreBtn = button('','⋯',() => {
            // N33: the other actions as a menu with words. The buttons stay the one implementation, only out of sight.
            if (typeof document.createXULElement === 'function') {
              const hidden = [...rowMain.querySelectorAll('[data-zvp-action="playlist-off"]'), ...rowExtra.children, ...rowMore.children]
                .filter(node => node !== moreBtn && String(node.tagName).toUpperCase().endsWith('BUTTON') && !node.hidden && !node.disabled);
              queueOpenMenu(hidden.map(node => ({ label: node.title || node.textContent, run: () => node.click(),
                checked: node.getAttribute('aria-pressed') === 'true' ? true : undefined })), moreBtn);
              return;
            }
            rowExtra.hidden = !rowExtra.hidden;
            watchControls();
          },'more');
          const iconTitles = { prev:t("Previous"), toggle:t("Play"), next:t("Next"), close:t("Close queue"),
            more:t("More controls"),
            sleep:t("Sleep original tab"),
            audio:t("Audio only"), big:t("Big queue view") };
          for (const [node, title] of Object.entries(iconTitles)) {
            const target = { prev, toggle, next, close, sleep, audio, big, more: moreBtn }[node];
            target.title = title; target.setAttribute('aria-label', title);
          }
          // Scrubber reads the embed's own clock. No second player, no guess.
          const seekRow = el('div','zvp-queue-seek-row');
          const seek = el('input','zvp-queue-seek');
          seek.type = 'range'; seek.min = '0'; seek.max = '1000'; seek.value = '0';
          seek.title = t("Seek video");
          seek.setAttribute('aria-label', seek.title);
          let scrubbing = false;
          seek.addEventListener('pointerdown', () => { scrubbing = true; });
          for (const type of ['pointerup','pointercancel','blur'])
            seek.addEventListener(type, () => { scrubbing = false; });
          seek.addEventListener('input', () => {
            if (!scrubbing || !(watchState.duration > 0)) return;
            seekFromBar(Number(seek.value) / 1000);
          });
          seek.addEventListener('change', () => {
            scrubbing = false;
            seekFromBar(Number(seek.value) / 1000);
          });
          const elapsed = el('span','zvp-queue-time','0:00');
          const total = el('span','zvp-queue-time');
          seekRow.append(elapsed, seek, total);
          const chapterRow = el('div','zvp-queue-chapters');
          chapterRow.hidden = true;
          const chapterMarks = el('div','zvp-queue-chapter-marks');
          const chapterList = el('select','zvp-queue-chapter-list');
          chapterList.title = t("Chapters");
          chapterList.setAttribute('aria-label', chapterList.title);
          chapterList.addEventListener('change', () => {
            if (watchState.duration > 0) seekFromBar(Number(chapterList.value) / watchState.duration);
            chapterList.blur?.();
          });
          chapterRow.append(chapterMarks, chapterList);
          // Notices are one line in normal flow: they never cover the player.
          const notice = el('div','zvp-queue-notice');
          notice.hidden = true;
          notice.setAttribute('role','status');
          const resync = el('button','zvp-queue-resync','↺');
          resync.title = t("Back to queue item");
          resync.setAttribute('aria-label', resync.title);
          resync.type = 'button';
          resync.hidden = true;
          resync.addEventListener('click', () => {
            // VQ-1.21: two problems share the button because both are answered by "put the right video back". A diverged
            // player starts the entry again; a stalled one starts it again AT THE LAST TIME it reported, which is the
            // whole reason its reopen is a separate function.
            if (watchClockGaveUp(watchClockFailures)) { watchResyncReopen(); return; }
            notifyQueue(null); playWatch(watchIndex);
          });
          // Keep the node: a querySelector without the class dot silently returns null and
          // every notice would be set on a detached element (it was).
          const noticeText = el('span','zvp-queue-notice-text','');
          // A dead embed needs a way out: retry the same entry, or open the page it came from.
          const retry = el('button','zvp-queue-retry','↻');
          retry.type = 'button'; retry.hidden = true;
          retry.title = t("Try again"); retry.setAttribute('aria-label', retry.title);
          retry.dataset.zvpAction = 'retry';
          // VQ-5.4: ↻ goes through retryEntry, which clears THIS entry's failure mark and its clock before re-opening —
          // so a transient refusal (an ad wall, a region hiccup) can be retried and the ⚠ does not outlive the retry.
          retry.addEventListener('click', () => { notifyQueue(null); retryEntry(watchIndex); });
          const openSite = el('button','zvp-queue-open-site','↗');
          openSite.type = 'button'; openSite.hidden = true;
          openSite.title = t("Open the full site"); openSite.setAttribute('aria-label', openSite.title);
          openSite.dataset.zvpAction = 'open-site';
          openSite.addEventListener('click', () => {
            const url = watchItems[watchIndex]?.url;
            if (!url) return;
            // The same principal Notes uses for its links; one tab, nothing else changes.
            // The principal is optional: a build without it must still open the page.
            let principal = null;
            try { principal = Services?.scriptSecurityManager?.getSystemPrincipal?.() || null; } catch (_) {}
            try {
              window.gBrowser.addTab(url, principal ? { triggeringPrincipal: principal } : {});
            } catch (error) { watchFailed('could not open the full site', error); }
          });
          // VQ-2.9b: the same one-action shape as `resync`, shown only while an undo is pending.
          const undo = el('button','zvp-queue-undo',t("Undo"));
          undo.title = t("Undo");
          undo.setAttribute('aria-label', undo.title);
          undo.type = 'button';
          undo.hidden = true;
          // VQ-6.1: the same button is the remove's undo while one is pending. One control per question ("undo what?")
          // beats two buttons that look identical and do different things.
          undo.addEventListener('click', () => {
            // VQ-1.22: the order undo can be pending at the same time as the other two, so it goes first — it is the most
            // local change. The replaced-queue snapshot is the widest, and is never reached while a narrower one waits.
            if (typeof queueActionUndo !== 'undefined' && queueActionUndo) queueActionUndoRun();
            else if (queueShuffleUndo) queueUndoShuffle();
            else if (queueRemovePending()) queueUndoRemove();
            else undoQueueStart();
          });
          const cancelAdvance = el('button','zvp-queue-cancel-advance','⊘');
          cancelAdvance.type = 'button'; cancelAdvance.hidden = true;
          cancelAdvance.title = t("Cancel next video");
          cancelAdvance.setAttribute('aria-label', cancelAdvance.title);
          cancelAdvance.addEventListener('click', () => queueAdvanceCancel());
          const importPlaylist = el('button','zvp-queue-import-playlist',t("Add whole playlist"));
          importPlaylist.type = 'button'; importPlaylist.hidden = true;
          importPlaylist.title = t("This video link also contains a playlist. Add it to the queue?");
          importPlaylist.addEventListener('click', event => { if (event.isTrusted === true) queueImportPlaylist(); });
          notice.append(noticeText, retry, openSite, resync, undo, cancelAdvance);
          notice.append(importPlaylist);
          const label = el('div','zvp-queue-item');
          label.hidden = true;   // the stage/notice already name the entry
          label.setAttribute('role','status');
          // VQ-6.12: the next title's own line, directly under the transport row, hidden while there is no next.
          const nextLine = el('div','zvp-queue-next');
          nextLine.hidden = true;
          nextLine.setAttribute('role','status');
          const details = el('details','zvp-queue-details', undefined);
          const summary = el('summary','');
          const summaryText = el('span','',t("Playlist"));
          const durationButton = el('button','zvp-queue-duration-check','↻');
          durationButton.type = 'button';
          durationButton.title = t("Fetch public YouTube pages for videos with an unknown length, name or chapters. YouTube receives their video IDs and your network address. No video will be played. Inaccessible or live videos stay without a length.");
          durationButton.setAttribute('aria-label', durationButton.title);
          durationButton.addEventListener('click', event => {
            event.preventDefault(); event.stopPropagation();
            if (event.isTrusted) { queueCheckDurations(ui); queueFetchDeArrow(); }
          });
          const durationStatus = el('span','zvp-queue-duration-status','');
          durationStatus.setAttribute('role','status');
          summary.append(summaryText, durationButton, durationStatus);
          // VQ-6.6: the title filter. It appears above twelve entries, and it is a text input, not a search widget: one
          // field, no submit, no timer. Typing only repaints the list -- it never touches what is playing.
          const filterBox = el('input','zvp-queue-filter');
          filterBox.type = 'search';
          filterBox.autocomplete = 'off';
          filterBox.spellcheck = false;
          filterBox.placeholder = t("Filter titles");
          filterBox.hidden = true;
          filterBox.setAttribute('aria-label', t("Filter titles"));
          filterBox.addEventListener('input', () => { queueSetFilter(filterBox.value); });
          // Escape clears rather than closing the queue: the field is a filter, and the key means "undo what I typed".
          filterBox.addEventListener('keydown', (event) => {
            if (event.key !== 'Escape' || !filterBox.value) return;
            event.preventDefault();
            event.stopPropagation();
            filterBox.value = '';
            queueSetFilter('');
          });
          // VQ-6.5: ＋ reads the clipboard on the press (it never watches it) and adds what it can play.
          const addClipboard = button('','＋',() => queueAddFromClipboard(),'add-clipboard');
          addClipboard.dataset.zvpAction = 'add-clipboard';
          addClipboard.title = t("Add from the clipboard");
          addClipboard.setAttribute('aria-label', addClipboard.title);
          // VQ-6.1: the per-row ✕ strips. A <select> cannot hold a button, so the rows live beside it and scroll with it.
          const removeRows = el('div','zvp-queue-remove-rows');
          const list = el('select','');
          list.setAttribute('aria-label',t("Play a playlist item"));
          const rowEdit = el('div','zvp-queue-edit');
          const edit = el('button','','↕'); edit.type='button'; edit.dataset.zvpAction='edit';
          const up = el('button','','↑'); up.type='button'; up.dataset.zvpAction='earlier';
          const down = el('button','','↓'); down.type='button'; down.dataset.zvpAction='later';
          const mark = el('button','','✓'); mark.type='button'; mark.dataset.zvpAction='mark';
          const shuffle = el('button','','⇄'); shuffle.type='button'; shuffle.dataset.zvpAction='shuffle';
          // VQ-5.4: one bulk action for the marks the skip rule leaves behind. It appears only when there is something to
          // clear, and it is the same `clearSkippedEntries()` the rule tests -- never a second sweep of the same flags.
          const unskip = el('button','','⚠'); unskip.type='button'; unskip.dataset.zvpAction='clear-skipped';
          unskip.hidden = true;
          for (const [node, title] of [[edit,t("Reorder playlist")],[up,t("Move earlier")],
            [down,t("Move later")],[mark,t("Mark watched")],[shuffle,t("Shuffle upcoming")],
            [unskip,t("Clear skipped marks")]]) {
            node.title = title; node.setAttribute('aria-label', title);
          }
          rowEdit.append(edit, up, down, mark, shuffle, unskip);
          const listsRow = el('div','zvp-queue-lists');
          const listButton = el('button','zvp-queue-list-button'); listButton.type = 'button';
          listButton.title = t("Lists and playlist actions; right-click a video to move it");
          listButton.addEventListener('click', () => queueOpenMenu(queueListMenu(ui), listButton));
          listsRow.append(listButton);
          unskip.addEventListener('click', () => { clearSkippedEntries(); });
          details.append(summary, listsRow, filterBox, removeRows, list, rowEdit);
          // The fullscreen dock is a separate strip beside the remote browser, never an overlay on it.
          // In normal/Big layout its wrappers use display:contents, preserving the existing flex order.
          const dock = el('div','zvp-queue-fullscreen-dock');
          const dockPanel = el('div','zvp-queue-fullscreen-panel');
          const dockContent = el('div','zvp-queue-fullscreen-content');
          const dockHandle = el('button','zvp-queue-fullscreen-handle','›');
          dockHandle.type = 'button';
          dockHandle.title = t("Show video controls");
          dockHandle.setAttribute('aria-label', dockHandle.title);
          dockContent.append(seekRow, chapterRow, row, notice, label, nextLine, details);
          dockPanel.append(dockContent);
          dock.append(dockPanel, dockHandle);
          const chatSlot = el('div','zvp-chat-slot'); chatSlot.hidden = true; chatSlot.setAttribute('aria-hidden','true');
          const body = el('div','zvp-queue-body');
          body.append(dock, chatSlot);
          card.append(body);
          // The big view's geometry controls: thin edges, a grip bar, and a small scale trio.
          try { mountQueueBigGrips(); } catch (error) { watchFailed('big-view handles unavailable', error); }
          try { bindQueueDoubleClick(); } catch (error) { watchFailed('double-click unavailable', error); }
          const ui = { listsRow, listButton, chapterRow, chapterMarks, chapterList, card, stage, poster, posterTitle, posterMeta, position, titleEl, label, prev, toggle, next,
            chat, chatFullscreen, chatSlot, row, seekRow, close, sleep, audio, big, seek, elapsed, total, notice, resync, undo, cancelAdvance, list, details,
            summary: summaryText, durationButton, durationStatus, edit, up, down, mark, shuffle, unskip, repeat, rowExtra, moreBtn, addClipboard, filterBox, removeRows, clearWatched, hideWatched, copyMd, copyUrls, shuffleToggle, noticeText, retry, openSite, nextLine, importPlaylist,
            rateDown, rateUp, rateLabel, loopButton, volumeButton, volumeLabel,
            edges: [edgeBack, edgeForward],
            scrubbing: () => scrubbing,
            editing:false, picked:null, revision:undefined };
          edit.addEventListener('click', () => { ui.editing = !ui.editing; ui.picked = watchItems[watchIndex]; watchControls(); });
          list.addEventListener('change', event => {
            const index = Number(list.value);
            if (!watchItems[index]) return;
            if (!ui.editing) { if (index !== watchIndex || !watchBrowser) queueNavigateFromGesture(event, () => playWatch(index)); return; }
            ui.picked = watchItems[index]; watchControls();
          });
          const move = delta => {
            if (!ui.editing || watchCard?._controls !== ui) return;
            const from = watchItems.indexOf(ui.picked), to = from+delta;
            if (from < 0 || to < 0 || to >= watchItems.length) return;
            const currentEntry = watchItems[watchIndex];
            // Same rule as every other hand move (queueMove, queueReorder): the order is the owner's now, so a pending
            // undo no longer describes this queue and the U01 shuffle mode is over. This path used to skip all three.
            queueOrderTouched = true; queueUndo = null; queueDropShuffleUndo();
            [watchItems[from],watchItems[to]] = [watchItems[to],watchItems[from]];
            watchIndex = watchItems.indexOf(currentEntry);
            queueView.pick = watchItems.indexOf(ui.picked);
            listRevision++; watchControls();
          };
          up.addEventListener('click',()=>move(-1)); down.addEventListener('click',()=>move(1));
          // VQ-6.1: ONE listener on the container, not one per rebuilt row -- the rows are recreated whenever the list
          // changes, and a listener per row would accumulate a closure for every entry ever shown.
          // VQ-6.3: drag to reorder. Pointer events, attached to the CONTAINER like the click above, so the rows are
          // rebuilt as often as the list changes and no closure accumulates per entry.
          //
          // `setPointerCapture` on the container is what makes a drag survive the pointer leaving the row (the pointer
          // is captured, not the row), and the drop target is found by POINT rather than by event target: the row under
          // the pointer is the question, and after a capture `event.target` is the container.
          (() => {
            // VQ-6.3b: our own row drag and a foreign one (a tab, a link) never overlap -- a row drag is pointer events
            // with no payload, a foreign drag is a native drag with data.
            const rowAt = (x, y) => {
              const lines = [...(ui.removeRows.querySelectorAll?.('.zvp-queue-remove-line') || [])];
              for (const line of lines) {
                const rect = line.getBoundingClientRect?.();
                if (!rect || y < rect.top || y > rect.bottom) continue;
                return { line, index: Number(line.dataset.zvpIndex), rect };
              }
              return null;
            };
            const picking = mountQueuePicking(ui, { rowAt, play: queueJump, rows: () => [...ui.removeRows.querySelectorAll('.zvp-queue-remove-line')] });
            ui.paintPicks = picking.paint;
            ui.selection = picking.selection;
            ui.selectMode = picking.mode;
            ui.onPick = () => queuePaintLists(ui);
            ui.removeRows.addEventListener('contextmenu', (event) => {
              const line = event.target?.closest?.('.zvp-queue-remove-line');
              const entry = line && watchItems[Number(line.dataset.zvpIndex)];
              if (!entry) return;
              event.preventDefault(); event.stopPropagation();
              queueOpenMenu(queueRowMenu(ui, entry), line, event);
            });
            // The native drag pair. `dragover` must preventDefault or the drop never fires at all -- that is the whole of
            // "the list refuses drops": the browser's default for an unhandled dragover is to refuse.
            ui.removeRows.addEventListener('dragover', (event) => {
              const urls = queueDropPayload(event.dataTransfer);
              if (!urls.length) return;
              event.preventDefault();
              try { event.dataTransfer.dropEffect = 'copy'; } catch (_) {}
              const hit = rowAt(event.clientX, event.clientY);
              for (const node of ui.removeRows.querySelectorAll('.zvp-queue-remove-line')) {
                setFlag(node, 'data-zvp-drop-into', hit && node === hit.line ? 'true' : null);
              }
            });
            ui.removeRows.addEventListener('dragleave', (event) => {
              // Only when the pointer has actually left the container: `dragleave` also fires moving between rows.
              if (ui.removeRows.contains?.(event.relatedTarget)) return;
              for (const node of ui.removeRows.querySelectorAll('.zvp-queue-remove-line')) setFlag(node, 'data-zvp-drop-into', null);
            });
            ui.removeRows.addEventListener('drop', (event) => {
              const urls = queueDropPayload(event.dataTransfer);
              for (const node of ui.removeRows.querySelectorAll('.zvp-queue-remove-line')) setFlag(node, 'data-zvp-drop-into', null);
              if (!urls.length) return;
              // Claimed only when there is something to insert: a drop of prose or of an unsupported page must fall
              // through to the browser rather than vanish into a handler that will refuse it anyway.
              event.preventDefault();
              event.stopPropagation?.();
              const hit = rowAt(event.clientX, event.clientY);
              const at = hit ? hit.index : watchItems.length;
              queueDropInsert(urls, at);
            });
          })();
          ui.removeRows.addEventListener('click', (event) => {
            // One listener for both per-row actions: the container is rebuilt whenever the list changes.
            const button = event.target?.closest?.('button[data-zvp-action]');
            if (!button) return;
            const index = Number(button.dataset.zvpIndex);
            if (!Number.isInteger(index)) return;
            if (button.dataset.zvpAction === 'remove') queueRemoveEntry(index);
            else if (button.dataset.zvpAction === 'play-next') queuePlayNext(index);
          });
          mark.addEventListener('click', () => queueView.mark());
          shuffle.addEventListener('click', shuffleUpcoming);
          // The playlist list scrolls inside the card; it never grows it.
          details.addEventListener('toggle', () => { if (details.open) fillQueueList(ui); else { list.replaceChildren(); ui.revision = undefined; } });
          ui.sleep.addEventListener('click', async () => {
            const offer = sleepOffer; ui.sleep.disabled = true;
            try { if (!await sleepOriginal() && offer && offer === sleepOffer) watchControls(t("Switch away from the original tab first")); }
            catch (_) { if (offer && offer === sleepOffer) watchControls(t("Original tab could not be unloaded")); }
            finally { ui.sleep.disabled = false; }
          });
          return ui;
        }
        // ---- NOTHING UNCHANGED IS WRITTEN (6k) --------------------------------------------
        // The owner's feature probe (docs/perf-probe-2026-12-02.md) shows ~36 attribute writes
        // per 12 s on the queue card in an all-on baseline, dominated by @title / @aria-label /
        // @hidden / @disabled -- on an idle card. Each one costs a mutation record, a style
        // invalidation and a wake-up of the card's own MutationObserver. The clock poll runs
        // once a second, so the card is re-asserting the same attributes 36 times a minute.
        // Every attribute write on this path now goes through one helper that writes only a
        // CHANGE. A boolean becomes "true"/"false"; null/undefined means "remove it".
        // 16.14 (owner: "poor performence when embeded big picture is on screen"): the card's paint function runs on
        // EVERY poll of the embed's clock, and six of its writes replaced a text node with the same string on every one
        // of those ticks. `setText` writes only when the string differs; a textContent write is not free even when the
        // value is identical, because it destroys and recreates the text node.
        function setText(node, value) {
          if (!node) return false;
          const wanted = value === null || value === undefined ? '' : String(value);
          if (node.textContent === wanted) return false;
          node.textContent = wanted;
          return true;
        }
        function setIfChanged(node, name, value) {
          if (!node) return false;
          const wanted = value === null || value === undefined
            ? null
            : typeof value === 'boolean' ? String(value) : String(value);
          const current = node.getAttribute(name);
          if (wanted === null) {
            if (current === null) return false;
            node.removeAttribute(name);
            return true;
          }
          if (current === wanted) return false;
          node.setAttribute(name, wanted);
          return true;
        }
        // Boolean state (`hidden`, `disabled`, `open`) is a PROPERTY, not an attribute string:
        // `hidden="false"` still hides, and `disabled="false"` still disables. Comparing and
        // writing the property is both correct and still a no-op when it did not change -- the
        // DOM only reflects to an attribute on an actual change.
        function setFlag(node, name, on) {
          if (!node) return false;
          // A data- flag is read by CSS selectors, so it must be an ATTRIBUTE; a JS property of that name styles nothing.
          if (name.startsWith('data-')) return setIfChanged(node, name, on ? 'true' : null);
          const wanted = !!on;
          if (node[name] === wanted) return false;
          node[name] = wanted;
          return true;
        }
        function watchControls(status = '') {
          // VQ-6.13: before the early return, so a queue change is remembered even when the card is not on screen yet.
          try { queueRememberTouch(); } catch (_) {}
          if (!watchCard) return;
          // Mount once. Every later update mutates the same focusable nodes, so a
          // provider report or a queue move never reparents the remote browser.
          let ui = watchCard._controls;
          if (!ui) ui = watchCard._controls = buildWatchCard(watchCard);
          const entry = watchItems[watchIndex];
          const ready = !!watchBrowser;
          // Only a known live Twitch channel gets the 16:9 fitted browser.
          // This changes layout, not the managed player's URL or lifetime.
          const liveTwitch = watchState.live === true && canonicalMediaKey(entry?.url)?.startsWith('tw:c:');
          setIfChanged(watchCard, 'data-chat-fit-live', String(!!liveTwitch));
          const chatOpen = typeof queueChatSurface !== 'undefined' && !!queueChatSurface;
          if (ui.chatSlot) setFlag(ui.chatSlot, 'hidden', !chatOpen);
          if (ui.chat) setIfChanged(ui.chat, 'aria-expanded', String(chatOpen));
          if (ui.chatFullscreen) setIfChanged(ui.chatFullscreen, 'aria-expanded', String(chatOpen));
          if (typeof queueChatSync === 'function' && chatOpen) queueChatSync();
          const diverged = watchDiverged();
          const totals = queueDurationTotals(watchItems, watchIndex, watchState.time);
          setText(ui.summary, typeof queueHeaderText === 'function' ? queueHeaderText(totals) : queueDurationLabel(totals));
          if (typeof queueHeaderText === 'function') setIfChanged(ui.summary, 'title', queueDurationLabel(totals));
          if (typeof queuePaintProgress === 'function') queuePaintProgress(ui);
          // Exactly one renderer is visible: poster, the remote browser, or our own picture.
          setIfChanged(watchCard, 'data-has-player', String(ready));
          setIfChanged(watchCard, 'data-clean-picture', watchClean && ready ? 'true' : null);
          setIfChanged(watchCard, 'data-audio-only', watchAudioOnly && ready ? 'true' : null);
          setFlag(ui.poster, 'hidden', ready && !watchAudioOnly);
          // With no player (poster, a mode verdict) the strips have nothing to seek: they are
          // present in the DOM, reachable, but not pretending to work.
          try {
            for (const edge of ui.edges || []) setIfChanged(edge, 'aria-disabled', String(!ready));
          } catch (_) {}
          // 16.14: the poster's tabindex is `-1` exactly while the poster is hidden, so it only changes with `ready` --
          // writing it (and removing it) on every tick was two attribute mutations for a value that did not move.
          if (ui.poster.hidden) setIfChanged(ui.poster, 'tabindex', '-1');
          else {
            setIfChanged(ui.poster, 'tabindex', null);
            setText(ui.posterTitle, entry ? entry.title : '');
            setText(ui.posterMeta, status || queuePosition());
          }
          setText(ui.position, queuePosition());
          // VQ-6.12: the next title sits beside the position, in the same line, and says nothing when there is no next.
          try {
            const nextLine = queueNextLine();
            const nextNode = ui.nextLine;
            if (nextNode) {
              if (nextNode.textContent !== nextLine) nextNode.textContent = nextLine;
              setFlag(nextNode, 'hidden', !nextLine);
            }
          } catch (_) {}
          // The title is shown once per state, never twice at the same time.
          setFlag(ui.titleEl, 'hidden', !ready || watchAudioOnly);
          setText(ui.titleEl, entry ? entry.title : '');
          // Re-asserting an identical title every tick is a mutation record for nothing.
          setIfChanged(ui.titleEl, 'title', ui.titleEl.textContent);
          setText(ui.label, status || '');
          setFlag(ui.prev, 'disabled', watchIndex <= 0);
          setFlag(ui.next, 'disabled', watchIndex + 1 >= watchItems.length);
          setFlag(ui.sleep, 'hidden', !sleepOffer || sleepOffer.lease !== watchLease);
          setIfChanged(ui.close, 'title', t("Close queue"));
          const loop = queueLoopState;
          setFlag(ui.loopButton, 'disabled', !ready || !watchMedia || watchState.live === true || watchState.adShowing === true);
          setIfChanged(ui.loopButton, 'aria-pressed', String(!!loop && loop.b !== null));
          const loopTitle = !loop ? t("Mark loop start") : loop.b === null ? t("Mark loop end") : t("Clear loop");
          setIfChanged(ui.loopButton, 'title', loopTitle);
          setIfChanged(ui.loopButton, 'aria-label', loopTitle);
          const rate = watchState.rate;
          const canRate = ready && !!watchMedia && Number.isFinite(rate) && !queueRatePending;
          setFlag(ui.rateDown, 'disabled', !canRate || rate <= 0.5);
          setFlag(ui.rateUp, 'disabled', !canRate || rate >= 2);
          setText(ui.rateLabel, Number.isFinite(rate) ? rate + '×' : '');
          setFlag(ui.rateLabel, 'hidden', !ready || !Number.isFinite(rate) || rate === 1);
          let volumeEnabled = false;
          try { volumeEnabled = Services.prefs.getBoolPref('zen.workspace.zentral.video_preview.queue_volume_wheel', false); } catch (_) {}
          setFlag(ui.volumeButton, 'hidden', !volumeEnabled);
          setFlag(ui.volumeButton, 'disabled', !ready || !watchMedia || !!queueVolumePending);
          setText(ui.volumeButton, watchState.muted ? '🔇' : '🔊');
          setIfChanged(ui.volumeButton, 'aria-pressed', String(!!watchState.muted));
          setText(ui.volumeLabel, Number.isFinite(watchState.volume) ? Math.round(watchState.volume * 100) + '%' : '');
          setFlag(ui.volumeLabel, 'hidden', !volumeEnabled || !ready || !Number.isFinite(watchState.volume) || Date.now() >= queueVolumeUntil);
          // Transport state comes from the embed's own clock.
          setText(ui.toggle, watchState.paused ? '▶' : '❙❙');
          // The two titles change once per state, not once per tick: `title` is read back by
          // the aria-label write, so setting it unconditionally doubled the cost.
          const playing = !watchState.paused;
          const toggleTitle = playing ? t("Pause") : t("Play");
          if (ui.toggle.getAttribute('title') !== toggleTitle) {
            ui.toggle.title = toggleTitle;
            setIfChanged(ui.toggle, 'aria-label', toggleTitle);
          }
          setFlag(ui.toggle, 'disabled', !entry);
          const bigTitle = watchCard.hasAttribute('data-enlarged') ? t("Back to sidebar") : t("Big queue view");
          if (ui.big.getAttribute('title') !== bigTitle) {
            ui.big.title = bigTitle;
            setIfChanged(ui.big, 'aria-label', bigTitle);
          }
          const bigGlyph = watchCard.hasAttribute('data-enlarged') ? '⇤' : '⛶';
          if (ui.big.textContent !== bigGlyph) ui.big.textContent = bigGlyph;
          setFlag(ui.audio, 'hidden', !ready);
          setIfChanged(ui.audio, 'aria-pressed', String(watchAudioOnly || watchState.muted));
          const audioTitle = watchState.muted ? t("Unmute")
            : watchAudioOnly ? t("Show picture") : t("Audio only");
          if (ui.audio.getAttribute('title') !== audioTitle) {
            ui.audio.title = audioTitle;
            setIfChanged(ui.audio, 'aria-label', audioTitle);
          }
          // VQ-5.1: a video that is waiting for a click shows a ▶, prominently -- pressing it is the fix. The poster's
          // own play button keeps its own path; this is the transport row's, so the owner never has to find the poster.
          try {
            if (ui.play) {
              const plays = entryStatePlaysOnPress(entryState());
              setIfChanged(ui.play, 'data-entry-plays-on-press', plays ? 'true' : null);
              const playTitle = plays ? t("Press play to start this video") : t("Play");
              if (ui.play.getAttribute('title') !== playTitle) {
                ui.play.title = playTitle;
                setIfChanged(ui.play, 'aria-label', playTitle);
              }
            }
          } catch (_) {}
          // The ⚙ exists only where it can change something (see hasSurfaceSwitch).
          // VQ-1.27: never re-enabled for a live item -- `ready` says the player is up, not that it has a length.
          setFlag(ui.seek, 'disabled', !ready || watchState.live === true);
          const duration = watchState.duration;
          // VQ-1.26: an ad's duration is the ad's, so a thumb placed by it is a lie about this video. The bar is
          // indeterminate (a class the stylesheet gives the marching state to) and the clock below shows the ad's time.
          setFlag(ui.seek, 'data-ad', watchState.adShowing === true);
          // VQ-1.27: a stream has no scrub target, so the bar is disabled (not hidden: the row keeps its shape) and the
          // elapsed clock stops claiming a position in something with no length.
          setFlag(ui.seek, 'data-live', watchState.live === true);
          if (watchState.live === true) setFlag(ui.seek, 'disabled', true);
          if (!ui.scrubbing() && watchState.adShowing !== true) {
            const value = duration > 0 ? Math.round((watchState.time / duration) * 1000) : 0;
            // The seek bar moves once a second while playing, so this one really does change --
            // but not while paused or before a duration is known, and the value is compared.
            const next = String(Math.max(0, Math.min(1000, value)));
            if (ui.seek.value !== next) ui.seek.value = next;
          }
          const elapsedText = watchState.live === true && !watchState.adShowing ? '' : clock(watchState.time);
          if (ui.elapsed.textContent !== elapsedText) ui.elapsed.textContent = elapsedText;
          const totalText = watchState.live === true && !watchState.adShowing ? t("Live") : duration > 0 ? clock(duration) : '';
          if (ui.total.textContent !== totalText) ui.total.textContent = totalText;
          const seekTitle = watchState.quality ? `${t("Seek video")} · ${watchState.quality}` : t("Seek video");
          if (ui.seek.getAttribute('title') !== seekTitle) ui.seek.title = seekTitle;
          if (typeof queuePaintChapters === 'function') queuePaintChapters(ui);
          // A notice is one line in normal flow, with the one action that fixes it.
          const text = ui.noticeText || ui.notice.querySelector('.zvp-queue-notice-text');
          const resync = ui.resync;
          // VQ-5.1: the sentence and the buttons come from the entry STATE, never from a poll counter and never from
          // matching on the sentence itself. A notice the caller passed still wins (it is a live answer to what the
          // owner just did), but a stalled player no longer manufactures "did not start" on its own.
          const state = entryState();
          const stateText = entryStateNotice(state);
          // A provider navigation is a notice with one fix, not a silent queue edit.
          const advanceRemaining = queueAdvanceRemaining();
          const playlistOffered = !!queuePlaylistOffer && queuePlaylistOffer.session === watchSession && watchItems.includes(queuePlaylistOffer.entry);
          const message = diverged ? t("Playing a different video") :
            (advanceRemaining ? `${t("Next video in")} ${advanceRemaining} ${t("seconds")}` : (watchNotice || stateText || (playlistOffered ? t("This video link also contains a playlist.") : '')));
          setFlag(ui.cancelAdvance, 'hidden', !advanceRemaining);
          if (text.textContent !== message) text.textContent = message;
          if (ui.importPlaylist) {
            setFlag(ui.importPlaylist, 'hidden', !playlistOffered);
            setFlag(ui.importPlaylist, 'disabled', !!queuePlaylistRun);
          }
          setFlag(ui.notice, 'hidden', !message && !playlistOffered);
          // Retry / open-site belong to a failure, not to a provider navigation and not to a video that is merely paused.
          const failing = !diverged && entryStateFailed(state);
          setFlag(ui.retry, 'hidden', !failing);
          setFlag(ui.openSite, 'hidden', !failing);
          // The state is visible on the card itself, so a screenshot says which of the three answers it is.
          setIfChanged(watchCard, 'data-entry-state', state.kind);
          // VQ-1.21: the same ↻ fixes a stalled player -- and it is the ONLY control that does, because "did not start"
          // and "stopped answering" need different reopens (from the beginning vs at the last time).
          setFlag(resync, 'hidden', !diverged && !watchClockGaveUp(watchClockFailures));
          // The undo is offered with its own sentence, and only while one is pending — a replaced queue OR a removed
          // entry (VQ-6.1). The title says which, because the press does different things.
          const removePending = queueRemovePending();
          const orderPending = !!queueShuffleUndo;
          const actionPending = typeof queueActionUndo !== 'undefined' ? queueActionUndo : null;
          setFlag(ui.undo, 'hidden', !queueUndo && !removePending && !orderPending && !actionPending);
          if (removePending && !diverged && !message) {
            if (text.textContent !== t("Removed · Undo")) text.textContent = t("Removed · Undo");
            setFlag(ui.notice, 'hidden', false);
          } else if (queueUndo && !diverged && !message) {
            if (text.textContent !== t("Queue replaced · Undo")) text.textContent = t("Queue replaced · Undo");
            setFlag(ui.notice, 'hidden', false);
          } else if (orderPending && !diverged && !message) {
            // Its own sentence: "Undo" after a shuffle would be read as "stop the shuffle", which is not what it does —
            // it puts the previous order back.
            if (text.textContent !== t("Queue shuffled · Undo order")) text.textContent = t("Queue shuffled · Undo order");
            setFlag(ui.notice, 'hidden', false);
          }
          if (actionPending) setIfChanged(ui.undo, 'title', actionPending.label);
          else if (orderPending && !diverged) setIfChanged(ui.undo, 'title', t("Restore the order before the shuffle"));
          else if (removePending && !diverged) setIfChanged(ui.undo, 'title', t("Undo the removal"));
          else if (queueUndo && !diverged) setIfChanged(ui.undo, 'title', t("Undo"));
          if (diverged) setIfChanged(resync, 'title', t("Back to queue item"));
          else if (watchClockGaveUp(watchClockFailures)) setIfChanged(resync, 'title', t("Reopen at the last time"));
          setFlag(ui.details, 'hidden', !watchItems.length && !(typeof queueListsNamed === 'function' && queueListsNamed()));
          const editGlyph = ui.editing ? '✓' : '↕';
          if (ui.edit.textContent !== editGlyph) ui.edit.textContent = editGlyph;
          const editTitle = ui.editing ? t("Done reordering") : t("Reorder playlist");
          if (ui.edit.getAttribute('title') !== editTitle) {
            ui.edit.title = editTitle;
            setIfChanged(ui.edit, 'aria-label', editTitle);
          }
          setIfChanged(ui.edit, 'aria-pressed', String(ui.editing));
          // VQ-6.15: ⋯ mirrors the group it opens. `aria-expanded` is the promise; the group's `hidden` is the truth.
          try {
            if (ui.moreBtn && ui.rowExtra) {
              setIfChanged(ui.moreBtn, 'aria-expanded', ui.rowExtra.hidden ? 'false' : 'true');
              setIfChanged(ui.moreBtn, 'aria-pressed', ui.rowExtra.hidden ? 'false' : 'true');
            }
          } catch (_) {}
          // VQ-6.6: the box is shown by the list length, and its text is the state -- never the other way round, so a
          // repaint cannot swallow a half-typed query.
          try {
            if (ui.filterBox) {
              setFlag(ui.filterBox, 'hidden', !queueFilterShown());
              if (ui.filterBox.value !== queueFilterText) ui.filterBox.value = queueFilterText;
            }
          } catch (_) {}
          // VQ-6.2: the filter icon IS the filter state; the clear button disappears when there is nothing to clear.
          try {
            if (ui.hideWatched) {
              const glyph = queueWatchedGlyph();
              if (ui.hideWatched.textContent !== glyph) ui.hideWatched.textContent = glyph;
              setIfChanged(ui.hideWatched, 'aria-pressed', queueHideWatched ? 'true' : 'false');
              const hidden = queueHiddenCount();
              const label = hidden ? `${t("Hide watched")} (${hidden})` : t("Hide watched");
              if (ui.hideWatched.getAttribute('title') !== label) { ui.hideWatched.title = label; setIfChanged(ui.hideWatched, 'aria-label', label); }
            }
            if (ui.clearWatched) setFlag(ui.clearWatched, 'hidden', !watchItems.some(entry => entry?.watched === true));
          } catch (_) {}
          // VQ-6.10: ☾ IS the sleep state, exactly as ⟲ is the repeat state.
          try {
            if (ui.sleep) {
              const glyph = queueSleepGlyph();
              if (ui.sleep.textContent !== glyph) ui.sleep.textContent = glyph;
              const label = queueSleepLabel();
              if (ui.sleep.getAttribute('title') !== label) { ui.sleep.title = label; setIfChanged(ui.sleep, 'aria-label', label); }
              setIfChanged(ui.sleep, 'aria-pressed', queueSleepMode === 'off' ? 'false' : 'true');
            }
          } catch (_) {}
          // VQ-6.9: the repeat icon IS the state; `aria-pressed` reads true for anything but off.
          try {
            if (ui.repeat) {
              const glyph = queueRepeatGlyph();
              if (ui.repeat.textContent !== glyph) ui.repeat.textContent = glyph;
              const label = queueRepeatLabel();
              if (ui.repeat.getAttribute('title') !== label) {
                ui.repeat.title = label;
                setIfChanged(ui.repeat, 'aria-label', label);
              }
              setIfChanged(ui.repeat, 'aria-pressed', watchRepeat === 'off' ? 'false' : 'true');
            }
          } catch (_) {}
          // U01: the icon IS the mode. While it is off it needs something to shuffle; while it is on it must stay usable,
          // because it is also the way back to the default order.
          try {
            if (ui.shuffleToggle) {
              // Cheap on the common path: one attribute read, and the two translated labels are looked up only when the
              // state really changed (this block runs on every control repaint).
              const want = queueShuffleOn() ? 'true' : 'false';
              if (ui.shuffleToggle.getAttribute('aria-pressed') !== want) {
                ui.shuffleToggle.setAttribute('aria-pressed', want);
                const label = want === 'true' ? t("Shuffle is on. Press to restore the original order") : t("Shuffle the playlist");
                setIfChanged(ui.shuffleToggle, 'title', label); setIfChanged(ui.shuffleToggle, 'aria-label', label);
              }
              setFlag(ui.shuffleToggle, 'disabled', want === 'false' && watchItems.length - watchIndex < 3);
            }
          } catch (_) {}
          // VQ-5.4: the bulk clear exists exactly while a skipped row exists.
          try { setFlag(ui.unskip, 'hidden', !watchItems.some(entry => entry?.skipped === true)); } catch (_) {}
          setIfChanged(ui.list, 'aria-label', ui.editing ? t("Choose an item to move") : t("Play a playlist item"));
          setFlag(ui.up, 'hidden', !ui.editing);
          setFlag(ui.down, 'hidden', !ui.editing);
          setFlag(ui.shuffle, 'hidden', ui.editing);
          setFlag(ui.mark, 'hidden', ui.editing);
          const markTitle = entry?.watched ? t("Mark unwatched") : t("Mark watched");
          if (ui.mark.getAttribute('title') !== markTitle) {
            ui.mark.title = markTitle;
            setIfChanged(ui.mark, 'aria-label', markTitle);
          }
          setIfChanged(ui.mark, 'aria-pressed', String(!!entry?.watched));
          setFlag(ui.shuffle, 'disabled', watchItems.length - watchIndex < 3);
          const selected = ui.editing ? watchItems.indexOf(ui.picked) : watchIndex;
          setFlag(ui.up, 'disabled', selected <= 0);
          setFlag(ui.down, 'disabled', selected < 0 || selected >= watchItems.length - 1);
          fillQueueList(ui);
          refreshMenu();
        }
        // Clean picture is the `controls=0` surface; YouTube's own controls are `controls=1`.
        // The same browser, the same lease, no second player -- the URL is what changes, and
        // `cleanPlayerSrc(src, providerUI)` is the one place that writes it. Audio-only hides
        // the picture and keeps the sound.
        function setCleanPicture(on) {
          // Kept as one entry point for the console and the live test: clean picture and
          // "YouTube's own controls" are the two ends of the same switch.
          return setYouTubeControls(!on);
        }
        // YouTube's `controls=` flag is the only chrome switch in this card. Twitch has no
        // twin (its player draws its own chrome and takes no such parameter), so a Twitch
        // channel has nothing to switch: offering ⚙ there would be the round-10 report in
        // miniature -- a button that reloads and looks the same.
        function hasSurfaceSwitch(entry) {
          try { return new URL(entry?.src || '').hostname === 'www.youtube-nocookie.com'; }
          catch (_) { return false; }
        }
        function setYouTubeControls(on) {
          watchYouTubeControls = !!on;
          watchClean = !watchYouTubeControls;
          try { Services.prefs.setBoolPref('zen.workspace.zentral.video_preview.queue_youtube_controls', watchYouTubeControls); } catch (_) {}
          if (!watchBrowser) { watchControls(); return false; }
          // No reload for a provider that cannot honour it: `open()` with an unchanged src is
          // an atomic move, so the press would restart playback and change nothing.
          if (!hasSurfaceSwitch(watchItems[watchIndex])) { watchControls(); return false; }
          // At 175 px the provider's own header and share overlays cover the play button.
          // That mode therefore lives in the big view, where the gear menu is usable.
          if (watchYouTubeControls && !watchCard?.hasAttribute('data-enlarged')) {
            try { setQueueBig(true); } catch (_) {}
          }
          playWatch(watchIndex, watchState.time || undefined);
          return true;
        }
        // Changed in Settings: apply to the playing video, without opening the Big view as the card's button does.
        function onControlsPref() {
          let on = true;
          try { on = Services.prefs.getBoolPref('zen.workspace.zentral.video_preview.queue_youtube_controls', true) !== false; } catch (_) {}
          if (on === watchYouTubeControls) return;
          watchYouTubeControls = on;
          watchClean = !on;
          if (watchBrowser && hasSurfaceSwitch(watchItems[watchIndex])) playWatch(watchIndex, watchState.time || undefined);
          else watchControls();
        }
        function setAudioOnly(on) {
          watchAudioOnly = !!on;
          // The one-picture rule depends on this flag in both directions: entering audio only
          // hands the picture back to the clone (so the card must stop yielding), and leaving
          // it takes the picture back for the embed (so the clone must stop drawing).
          try { syncWatchSurface(window.ZentralMediaPlayer?.current || null); } catch (_) {}
          // And the Big button now has to say whether it can show anything.
          try { syncBigAvailability(); } catch (_) {}
          if (watchAudioOnly && watchLease) {
            // Entering: the preview draws again, so it must be alive again.
            try { window.ZentralVideoPreview?.previewAgain?.(); } catch (_) {}
          }
          watchControls();
          return watchAudioOnly;
        }
        // VQ-5.2 / VQ-5.3's advance: A DEAD ENTRY MUST NOT HOLD THE QUEUE.
        //
        // Two failures the owner cannot wait out: a video that cannot play here at all (`failed:no-media`) and a stream
        // that never starts (`failed:live-expired`). The queue used to sit on them until ⏭ was pressed by hand.
        //
        // One function decides, so the delay, the ⚠ mark and the "not watched" rule cannot drift apart:
        //   - `video_preview.skip_failed_after` seconds, read live; 0 (the shipped default) means NOTHING happens --
        //     a queue that moves on its own without being asked is worse than a queue that waits;
        //   - once per entry, re-armed by the next entry (playWatch resets `watchFailedSkipFor`);
        //   - the entry gets `skipped = true` (the row shows ⚠) and is deliberately NOT marked watched: it never played,
        //     and a watched flag would be a lie the notes and the history would carry;
        //   - the move is the same `playWatch(index + 1)` the end-of-video path uses, and at the end of the list the
        //     owner gets the state's own sentence instead of a queue that closes itself quietly.
        function queueSkipFailedSeconds() {
          try {
            const seconds = Number(Services.prefs.getIntPref('zen.workspace.zentral.video_preview.skip_failed_after', 0));
            return Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
          } catch (_) { return 0; }
        }
        // The ⚠ mark is one property, and it is the only thing a skipped entry is allowed to claim.
        function markEntrySkipped(entry) {
          if (!entry) return false;
          if (entry.skipped === true) return false;
          entry.skipped = true;
          // A skipped entry was never watched -- clear a stale flag rather than leave both on one row.
          entry.watched = false;
          listRevision++;
          return true;
        }
        function maybeSkipFailed() {
          if (queueAdvanceTarget) return false; // The owner's countdown/cancel owns the next move.
          const state = entryState();
          // VQ-1.20: a PERMANENT class is not a slow embed. Waiting out `skip_failed_after` was written for "no media
          // YET"; the provider has already answered, and the answer will not change while this picture is open. So the
          // delay is bypassed for those classes and only those -- but the pref still has to be on, because a queue that
          // moves on its own without being asked is worse than a queue that waits (VQ-5.2's rule).
          const permanent = providerErrorPermanent(state.reason);
          const seconds = queueSkipFailedSeconds();
          if (!seconds || disposed) return false;
          if (!entryStateFailed(state)) { watchFailedSkipFor = null; return false; }
          const entry = watchItems[watchIndex];
          if (!entry || entry.skipped === true) return false;
          const now = Date.now();
          // The clock starts at the FIRST read that saw this entry fail, not when it opened: a slow embed must not be
          // counted against the delay. Keyed by the entry object, so a re-open of the same item is a new decision.
          if (watchFailedSkipFor !== entry) { watchFailedSkipFor = entry; watchFailedSkipAt = now; if (!permanent) return false; }
          if (!permanent && now - watchFailedSkipAt < seconds * 1000) return false;
          markEntrySkipped(entry);
          const message = entryStateNotice(state) || t("This video cannot play here");
          if (watchItems[watchIndex + 1]) {
            notifyQueue(message);
            return queueAdvanceChain(watchIndex + 1);
          }
          // Nothing follows: the row keeps its ⚠ and the owner is told why, once. The queue is not closed behind them.
          notifyQueue(message);
          try { watchControls(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.paint', error); }
          return false;
        }
        // VQ-5.2's bulk action: retrying a skipped entry is one property, so it lives with the same rule.
        function clearSkippedEntries() {
          let removed = 0;
          for (const entry of watchItems) if (entry?.skipped === true) { entry.skipped = false; entry.watched = false; removed++; }
          if (removed) { listRevision++; try { watchControls(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.paint', error); } }
          return removed;
        }
        // VQ-5.4: ↻ retries THIS row in place (a new open of the same entry re-arms its own failure clock), and the
        // bulk action forgets the ⚠ marks. Both are the same two properties as above, never a second code path.
        function retryEntry(index = watchIndex) {
          const entry = watchItems[index];
          if (!entry) return false;
          entry.skipped = false;
          entry.watched = false;
          watchFailedSkipFor = null; watchFailedSkipAt = 0;
          if (watchPosterWarned) watchPosterWarned = false;
          listRevision++;
          return playWatch(index);
        }
        // VQ-3.1: WHO asked for the video decides whether the first entry starts by itself.
        // A person pressed a button (a site group, "Play embeds in Video", "Play this tab in Video", a menu item,
        // a pasted address) — that is a gesture, and a gesture must start playing. A restored queue, Game Mode and
        // an explicit `{poster:true}` must NOT: the first of those would play at startup, and Game Mode's whole point
        // is a poster. The marker is the `source` descriptor each gesture entry point already passes, so this is a
        // rule about callers that exist, not a new flag invented here.
        const GESTURE_SOURCES = ['group', 'noteTitle', 'tab'];
        function startWantsPlayback(opts) {
          if (!opts || typeof opts !== 'object') return false;
          if (opts.poster === true) return false;
          if (opts.autoplay === true) return true;          // console tools and the live check
          if (opts.restored === true) return false;         // VQ-6.13's restore says so itself
          // Game Mode is Boost's preference, read live and guarded: a missing pref (or Boost not loaded) is "off".
          try { if (Services.prefs.getBoolPref('zen.workspace.zentral.boost.game_mode', false)) return false; } catch (_) {}
          return GESTURE_SOURCES.some(key => typeof opts.source?.[key] === 'string');
        }
        // 16.10 (owner: "autoplay kinda works on playlist videos but, it turns video in muted state").
        //
        // THE POLICY IS FINE; THE ANSWER TO IT WAS NOT. An automatic advance (the end of a video, a failed entry, a
        // repeat) opens the next player from a timer, so the platform refuses an audible `play()`. The actor's reply to
        // a refusal is `media.muted = true; play()` -- correct for a button press (the video must start, and ⛔ is right
        // there), wrong for an advance nothing asked for: the picture starts silent and the owner has no reason to go
        // looking for a speaker button they never pressed.
        //
        // The queue knows which is which, because every advance goes through `playWatch()`. So the entries the QUEUE
        // started are named, and when such a start had to be muted, the first real gesture inside the card unmutes it --
        // option (b) of the row: the picture still starts (never a refusal, never a stall), and the sound comes back the
        // moment the owner touches the thing. The reverse case is explicitly not touched: a DELIBERATE press on a muted
        // entry leaves the mute alone, because the owner may have muted it on purpose.
        //
        // One pair of capture listeners, installed only while such a mark exists, so an ordinary audible advance costs
        // nothing at all.
        let queueStartedEntry = null;            // the entry the QUEUE opened (an advance), not the owner
        let queueAdvancePending = false;         // set by queueAdvanceTo(), read once by playWatch()
        const queueMutedStarts = new WeakSet();  // the entries whose own start had to be muted
        let queueUnmuteGesture = null;
        function queueMarkStarted(entry) { queueStartedEntry = entry || null; }
        // One one-shot deadline; the existing clock paint supplies the countdown text.
        let queueAdvanceTimer = null, queueAdvanceDeadline = 0, queueAdvanceTarget = null;
        function queueAdvanceDelaySeconds() {
          try { return Math.max(0, Math.min(10, Services.prefs.getIntPref('zen.workspace.zentral.video_preview.queue_advance_delay', 3))); }
          catch (_) { return 3; }
        }
        function queueAdvanceRemaining() {
          return queueAdvanceTarget ? Math.max(1, Math.ceil((queueAdvanceDeadline - Date.now()) / 1000)) : 0;
        }
        function queueAdvanceCancel() {
          const pending = !!queueAdvanceTarget;
          if (queueAdvanceTimer != null) clearTimeout(queueAdvanceTimer);
          queueAdvanceTimer = null; queueAdvanceDeadline = 0; queueAdvanceTarget = null;
          if (pending) watchControls();
          return pending;
        }
        function queueAutoplayNext() {
          try { return Services.prefs.getBoolPref('zen.workspace.zentral.video_preview.queue_autoplay_next', true); }
          catch (_) { return true; }
        }
        // Embedded players load a NEW document for every queue item, and a new document has no user
        // activation, so Firefox's autoplay policy refuses an audible play() there. Gesture tricks cannot
        // reach a natural "next video". The supported switch is the per-site "autoplay-media" permission
        // (the same one as the padlock menu > Permissions > Autoplay). It is opt-out here, limited to the
        // embed hosts below, never overrides a block the owner set, and only permissions this module
        // added are removed again when the setting is turned off.
        const QUEUE_AUTOPLAY_PERMISSION_PREF = 'zen.workspace.zentral.video_preview.queue_autoplay_permission';
        const QUEUE_AUTOPLAY_OWNED_PREF = 'zen.workspace.zentral.video_preview.queue_autoplay_permission_owned';
        const QUEUE_AUTOPLAY_ORIGINS = ['https://www.youtube-nocookie.com', 'https://player.twitch.tv', 'https://clips.twitch.tv'];
        function queueAutoplayPermitted() {
          try { return Services.prefs.getBoolPref(QUEUE_AUTOPLAY_PERMISSION_PREF, true); }
          catch (_) { return true; }
        }
        function queueSyncAutoplayPermission() {
          try {
            const perms = Services.perms;
            if (!perms || typeof perms.addFromPrincipal !== 'function') return;
            const priv = window.browsingContext?.usePrivateBrowsing === true;
            const principalFor = origin => Services.scriptSecurityManager.createContentPrincipal(
              Services.io.newURI(origin), priv ? { privateBrowsingId: 1 } : {});
            // N05: www.youtube.com is OPT-IN (setting `queue_autoplay_youtube`, default off). The permission is stored per origin and
            // kept, so for that origin it applies to every normal YouTube page, not just the queue's player; it is therefore never
            // granted unless the owner asked for exactly that. Everything it grants goes through the same record of what THIS module
            // added, so switching the opt-in off removes exactly that and nothing the owner set themselves.
            let optIn = false;
            try { optIn = Services.prefs.getBoolPref('zen.workspace.zentral.video_preview.queue_autoplay_youtube', false) === true; } catch (_) { optIn = false; }
            const optional = ['https://www.youtube.com'];
            const known = QUEUE_AUTOPLAY_ORIGINS.concat(optional);          // everything this module could ever have granted
            const wanted = optIn ? known : QUEUE_AUTOPLAY_ORIGINS;           // what it grants right now
            let owned = [];
            try {
              const raw = JSON.parse(Services.prefs.getStringPref(QUEUE_AUTOPLAY_OWNED_PREF, '[]'));
              if (Array.isArray(raw)) owned = raw.filter(origin => known.includes(origin));
            } catch (_) { owned = []; }
            const before = owned.join('|');
            if (queueAutoplayPermitted()) {
              // An origin that is recorded as ours but is no longer wanted (the opt-in was switched off) is taken back.
              for (const origin of owned.filter(o => !wanted.includes(o))) {
                if (priv) continue;
                const principal = principalFor(origin);
                if (perms.testExactPermissionFromPrincipal(principal, 'autoplay-media') === perms.ALLOW_ACTION)
                  perms.removeFromPrincipal(principal, 'autoplay-media');
                owned = owned.filter(o => o !== origin);
              }
              for (const origin of wanted) {
                const principal = principalFor(origin);
                const now = perms.testExactPermissionFromPrincipal(principal, 'autoplay-media');
                // Only an unset permission is filled in. Allowed already: leave it. Anything else is the
                // owner's explicit choice (block audible / block all) and stays untouched.
                if (now !== perms.UNKNOWN_ACTION) continue;
                perms.addFromPrincipal(principal, 'autoplay-media', perms.ALLOW_ACTION, perms.EXPIRE_NEVER);
                if (!priv && !owned.includes(origin)) owned.push(origin);
              }
            } else if (!priv) {
              for (const origin of owned) {
                const principal = principalFor(origin);
                if (perms.testExactPermissionFromPrincipal(principal, 'autoplay-media') === perms.ALLOW_ACTION)
                  perms.removeFromPrincipal(principal, 'autoplay-media');
              }
              owned = [];
            }
            if (owned.join('|') !== before) Services.prefs.setStringPref(QUEUE_AUTOPLAY_OWNED_PREF, JSON.stringify(owned));
          } catch (error) { try { console.warn('[Zentral video] autoplay permission unavailable', error); } catch (_) {} }
        }
        // VQ-12.10: a single named platform alert is replaced on the next change. Only the
        // new title is supplied; no URL, image, or timer is involved. Off unless opted in.
        function queueTrackChangeNotice(before, after) {
          if (!before || !after || before === after) return false;
          try {
            if (!Services.prefs.getBoolPref('zen.workspace.zentral.video_preview.queue_notify_hidden', false)) return false;
            const minimized = Number.isFinite(window.STATE_MINIMIZED) && window.windowState === window.STATE_MINIMIZED;
            if (!document.hidden && !minimized) return false;
            if (typeof Services.alerts?.showAlertNotification !== 'function') return false;
            const title = String(after.title || '').replace(/\s+/g, ' ').trim();
            if (!title) return false;
            Services.alerts.showAlertNotification(null, title, '', false, '', null, 'zentral-video-queue-track-change');
            return true;
          } catch (_) { return false; }
        }
        function queueAdvanceSchedule(index) {
          queueAdvanceCancel();
          const target = watchItems[index], origin = watchItems[watchIndex], browser = watchBrowser;
          if (!target || !origin || !browser || !watchCard || disposed) return false;
          if (!queueAutoplayNext()) return playWatch(index, false);
          const seconds = queueAdvanceDelaySeconds();
          if (!seconds) { queueAdvanceChain(index); return true; }
          const pending = queueAdvanceTarget = { target, origin, browser };
          queueAdvanceDeadline = Date.now() + seconds * 1000;
          queueAdvanceTimer = setTimeout(() => {
            if (queueAdvanceTarget !== pending) return;
            queueAdvanceTimer = null; queueAdvanceDeadline = 0; queueAdvanceTarget = null;
            if (disposed || !watchCard || watchBrowser !== pending.browser || watchItems[watchIndex] !== pending.origin) return;
            const next = watchItems.indexOf(pending.target);
            if (next >= 0) {
              if (queueAutoplayNext()) queueAdvanceChain(next);
              else playWatch(next, false);
            } else watchControls();
          }, seconds * 1000);
          watchControls();
          return true;
        }
        // An automatic advance: the end of a video, a failed entry, a repeat. One wrapper, so "this was not asked for"
        // is stated where it is true instead of being inferred inside `playWatch()`.
        function queueAdvanceTo(index) {
          queueAdvancePending = true;
          try { return playWatch(index); } finally { queueAdvancePending = false; }
        }
        // VQ-1.23: ONE FAILED OPEN MUST NOT END THE QUEUE.
        //
        // `queueAdvanceTo` returns `playWatch`'s answer, and every caller used to drop it. `playWatch` answers false for an
        // entry whose player cannot open, so an automatic advance onto a dead entry left: "Player unavailable" on screen,
        // `watchEnded` already set to true (it is set BEFORE the attempt and only cleared by a new `playWatch`, which never
        // came), and nothing else. The end-of-video branch was then dead for the rest of the queue's life -- a queue that
        // looks alive and silently stops advancing.
        //
        // The rule, in three parts: mark the entry that could not open (so the list says why), try the one after it, and
        // stop after MAX_QUEUE_ADVANCE_CHAIN attempts with ONE sentence. A chain that keeps trying is a loop; a chain that
        // stops silently is the bug this replaces. `queueAdvanceDepth` is reset in a `finally` so a throwing embed cannot
        // poison the next advance.
        const MAX_QUEUE_ADVANCE_CHAIN = 3;
        let queueAdvanceDepth = 0;
        function queueAdvanceChain(index) {
          if (disposed) return false;
          let at = Number(index);
          let tries = 0;
          queueAdvanceDepth += 1;
          try {
            while (Number.isInteger(at) && at >= 0 && at < watchItems.length && tries < MAX_QUEUE_ADVANCE_CHAIN) {
              tries += 1;
              if (queueAdvanceTo(at)) return true;
              // The entry could not open. Mark it so the row stops looking playable, and so the next attempt is not the
              // same entry again.
              const entry = watchItems[at];
              try { markEntrySkipped(entry); } catch (_) {}
              at += 1;
            }
          } finally {
            queueAdvanceDepth = Math.max(0, queueAdvanceDepth - 1);
          }
          // Nothing in the next three could open. Say it once, in the queue's own words, and stay where we are: the
          // player that could not open has already explained itself, and moving the index onto a dead entry helps nobody.
          try {
            notifyQueue(t("The next entries could not be played"));
            watchControls();
          } catch (_) {}
          return false;
        }
        function queueNoteMutedStart(entry) {
          if (!entry || entry !== queueStartedEntry) return false;
          queueMutedStarts.add(entry);
          return true;
        }
        function queueStartWasMuted(entry) { return !!entry && queueMutedStarts.has(entry); }
        function queueDropUnmuteGesture() {
          const armed = queueUnmuteGesture;
          if (!armed) return false;
          queueUnmuteGesture = null;
          for (const type of armed.types) {
            try { armed.node.removeEventListener(type, armed.run, true); } catch (_) {}
          }
          return true;
        }
        // The first real gesture in the card unmutes through the SAME door the speaker button uses (`unmute`), so there
        // is one unmute path. A gesture is exactly what the autoplay policy was waiting for, which is why this can be
        // audible at all. Nothing is scheduled and nothing polls: two listeners, and they come off on the first event.
        function queueArmUnmuteGesture(entry) {
          const card = watchCard;
          if (!card || queueUnmuteGesture) return false;
          if (!queueStartWasMuted(entry)) return false;
          const run = () => {
            queueDropUnmuteGesture();
            if (!watchBrowser || disposed) return;
            // Still the same entry, still muted: an advance, or a deliberate mute, in the meantime wins.
            if (watchItems[watchIndex] !== entry || watchState.muted !== true) return;
            try { queueControl('unmute'); } catch (_) {}
          };
          const types = ['pointerdown', 'keydown'];
          for (const type of types) {
            try { card.addEventListener(type, run, { capture: true, once: true }); } catch (_) { return false; }
          }
          queueUnmuteGesture = { node: card, run, types };
          return true;
        }
        function playWatch(index, startSeconds) {
          if (disposed || !enabled() || !watchItems[index]) return false;
          queueAdvanceCancel();
          if (typeof queueSyncAutoplayPermission === 'function') queueSyncAutoplayPermission();
          mount();
          if (!box?.parentNode) return false;
          const priorEntry = watchCard ? watchItems[watchIndex] : null;
          if (!watchCard) {
            watchCard = document.createElement('section');
            watchCard.id = 'zentral-video-watch-queue';
            applyCompactStyle();
            watchCard.setAttribute('aria-label', t("Watch queue"));
            box.after(watchCard);
            // The controls (and the stage they live in) exist before anything can be
            // mounted into them: openWatch refuses a host that is not connected.
            try { mountPlayQueue(); } catch (error) { watchFailed('playlist view unavailable', error); }
            watchCard._controls = buildWatchCard(watchCard);
          }
          // Only a natural queue advance can carry an existing authorization;
          // a public jump/replacement cannot inherit it.
          const carrySession = queueAdvancePending && typeof watchMedia !== 'undefined' && watchMedia?.naturalEnd === true &&
            typeof queueSessionMatchesDocument === 'function' && queueSessionMatchesDocument();
          if (typeof queueRevokeSession === 'function') queueRevokeSession();
          if (typeof queueSwitchInPlace === 'function' && queueSwitchInPlace(index, startSeconds)) return true;
          unloadWatch();
          queueDropUnmuteGesture();
          watchIndex = index;
          // 16.10: WHO opened this entry decides whether a muted start may be undone by the next gesture. That answer
          // lives at the call site, not in a guess here: the two automatic advances go through `queueAdvanceTo()`,
          // which sets the marker immediately before this call. A press calls `playWatch()` directly and therefore
          // marks nothing -- which is the point, since a deliberate press on a muted entry must stay as the owner left it.
          queueMarkStarted(queueAdvancePending ? watchItems[index] : null);
          queueAdvancePending = false;
          watchEnded = false;          // a new entry is a new video: its end must count
          watchFailedSkipFor = null; watchFailedSkipAt = 0;   // VQ-5.2: and so does its failure
          const entry = watchItems[index];
          watchCard.hidden = false;
          if (!watchCard._controls) watchCard._controls = buildWatchCard(watchCard);
          // Poster first, always. The browser appears only when the owner presses play,
          // so the slot is never a blank embedded page that eats the first click.
          watchState = { time:0, duration:0, paused:true, muted:false, quality:'', videoId:'', title:entry.title, adShowing:false, live:false };
          watchControls();
          // VQ-2.3: an entry can carry its own "start here" time from the link it came from. The loader gives a stored
          // resume point priority over it, so returning to a video still resumes where the owner stopped.
          const ok = startSeconds === false || openWatch(entry, startSeconds === undefined ? entry.startSeconds : startSeconds);
          if (ok && carrySession && watchBrowser && watchLease &&
              window.ZentralMediaPlayer?.current === watchLease && watchLease.browser === watchBrowser)
            queueGestureSession = {session:watchSession, browser:watchBrowser, lease:watchLease};
          if (ok) { try { queueTrackChangeNotice(priorEntry, entry); } catch (error) { watchFailed('track notification failed', error); } }
          return ok;
        }
        // N04: when the queue's YouTube player had to fall back to a bare browser, SponsorBlock and the ad blocker do not run for it, and
        // nothing used to say so. ONE sentence in the card's notice slot, once per queue session (not per video), and never when the
        // owner turned the host-tab setting off themselves. The reason itself is in `diagnostics().tabHost`. The Notice is the same one-line
        // slot every other notice uses, so it disappears with the next video or the next notice.
        let watchHostHintSession = -1;
        function queueHostHint() {
          try {
            if (watchHostHintSession === watchSession) return;
            if (!/^https:\/\/www\.youtube(?:-nocookie)?\.com\/embed\//.test(String(watchLease?.src || ''))) return;      // only a YouTube player can have add-ons
            const status = window.ZentralMediaPlayer?.hostStatus?.();
            if (!status || watchLease?.hosted || status.state !== 'bare' || status.reason === 'setting-off') return;
            watchHostHintSession = watchSession;
            notifyQueue(t("Add-ons such as SponsorBlock and the ad blocker are not active for this video"));
          } catch (_) {}
        }
        function openWatch(entry, startSeconds) {
          // VQ-1.17: the one place a queue player is created, so the one place to say so. Before the lease exists there is
          // nothing playing to announce.

          if (!entry) return false;
          // One builder for both surfaces: `cleanPlayerSrc` writes `controls=0` or
          // `controls=1` (round 10; before that the provider-UI branch handed back the
          // entry URL unchanged, so the press could never reload anything).
          // `null` means "this is not a player URL I may rebuild" (VQ-1.1: a player mode, or a host this
          // builder does not own). Fall back to the entry's own src, which the allow-list then judges —
          // never to a half-built URL, and never to silence.
          const src = cleanPlayerSrc(entry.src, !!watchYouTubeControls, queueCaptionOptions()) || entry.src;
          // One surface: never leave a clone attached behind the queue's embed -- EXCEPT in
          // audio only, where the queue's picture is not drawn at all. There, tearing the
          // clone down left the owner with no picture anywhere ("the clone player disappears
          // completely when I turn on embedded video"). Audio only means no second PICTURE,
          // not no second surface: the clone is the picture, the embed is only the clock and
          // the sound. The rule that keeps two pictures apart has nothing to keep apart here.
          try {
            // The preview publishes this public hook; the queue never reaches into a module.
            if (!watchAudioOnly && window.ZentralMediaPlayer?.current?.owner !== 'queue')
              window.ZentralVideoPreview?.stopPreviewSurface?.();
          } catch (error) { watchFailed('could not stop the preview surface', error); }
          try {
            watchLease = window.ZentralMediaPlayer.open({
              host: watchCard.querySelector('.zvp-queue-stage') || watchCard,
              owner: 'queue', title: entry.title, src, startSeconds,
              onRelease() { queueAdvanceCancel(); detachTransport(); sleepOffer=null; watchOff?.(); watchOff=null; watchLease=null; watchBrowser=null; watchControls(); }
            }, Services);
            const b = watchBrowser = watchLease.browser;
            if (typeof queueBeginLoad === 'function') queueBeginLoad(watchLease, queueVideoId(watchLease.src));
            // OW-158: tell the player its browser may be MOVED. The card is adopted into `#zentral-video-big-host` when Big
            // is on, and adopting a subtree that holds a live <browser> destroys its browsing context unless the move is
            // atomic -- which `moveBefore()` refuses without this callback. Without this line every Big press replaced the
            // picture with a dead node, and the queue then reopened the same entry because it had no way to know.
            try { window.ZentralMediaPlayer?.preserveAcrossMoves?.(b); } catch (error) { watchFailed('openWatch: prepare browser', error); }
            // Announced AFTER the lease exists: "this window started playing" must not reach another window before this
            // one actually has a player to pause if the message comes back.
            queuePublishPlayback();
            watchState.videoId = queueVideoId(watchLease.src) || watchState.videoId;
            b.classList.add('zvp-queue-browser');
            clearQueueBoxSize(b);
            // YouTube's own UI is drawn at the child document's zoom, so the picture is fitted
            // by zooming the browser OUT rather than by cropping the stage: its buttons get
            // smaller too, which is the whole point (the owner could not hit them at 320 px).
            applyQueueZoom(b);
            // The embed is a picture, not a form: it must never take focus. Otherwise it
            // swallows every keystroke in the window — Space stops toggling playback, and
            // typing in a panel never reaches the field (owner report).
            try { b.setAttribute('noactivate','true'); } catch (error) { watchFailed('openWatch: set noactivate', error); }
            try { b.setAttribute('tabindex','-1'); } catch (error) { watchFailed('openWatch: set tabindex', error); }
            // The end-of-video handover is our own poll, not a frame script: the poll
            // notices `ended` the same second the embed does and never installs anything
            // into the provider's document.
            try { attachTransport(watchLease); } catch (error) { watchFailed('progress channel unavailable', error); }
            if (typeof queueHostHint === 'function') queueHostHint();
            watchControls();
            return true;
          } catch (error) {
            unloadWatch();
            notifyQueue(t("Player unavailable"));
            watchControls(t("Player unavailable"));
            watchFailed('player could not open the entry', error);
            return false;
          }
        }
        // Fit the embed by zoom, not by growing the stage: at 46vh/320 px the provider's own
        // chrome is drawn as if the surface were full-screen, so its play button sits outside
        // the visible box. Zooming the browser down shrinks the chrome with the picture, which
        // is what makes it clickable. `ZoomManager` is the browser-window global the panel and
        // the app surfaces already use for exactly this; the queue never invents a pref.
        // 62 % at sidebar width, 75 % in the big view: YouTube's own buttons are then small
        // enough to hit inside a 320 px stage (the owner's "too large to click"), while the
        // picture still fills the stage because the box grows by the same factor.
        const QUEUE_ZOOM = { small: 0.62, big: 0.75 };
        function applyQueueZoom(browser) {
          const target = browser || watchBrowser;
          if (!target) return false;
          // In the big view the owner controls the scale; in the sidebar it is the fixed pair
          // that made the provider's buttons clickable.
          const big = !!watchCard?.hasAttribute('data-enlarged');
          const smallZoom = queueZoomPreference('embed_sidebar_zoom', 62);
          const bigZoom = queueZoomPreference('embed_big_zoom', 75);
          let zoom = big ? bigZoom * queueBigZoom : smallZoom;
          try {
            const host = target.parentNode?.getBoundingClientRect?.();
            if (!big && host && host.width >= 340) zoom = bigZoom;
            if (typeof ZoomManager !== 'undefined' && ZoomManager?.setZoomForBrowser) {
              ZoomManager.setZoomForBrowser(target, zoom);
            } else {
              // Fallback for a build without the global: `fullZoom` on the browsing context is
              // the same number and is honoured by the same code path.
              const context = target.browsingContext;
              if (context) context.fullZoom = zoom;
            }
          } catch (error) { watchFailed('could not zoom the embed', error); return false; }
          // THE BOX STAYS THE SIZE OF THE STAGE. An earlier version grew it by 1/zoom to
          // "keep a full frame" — but zoom already keeps the picture at the same on-screen
          // size, so the box was a second, redundant enlargement: 1.6x the stage, clipped by
          // it, and the owner saw a bigger picture cut off by the card.
          // A live window that has been through several hot reloads measured the browser at
          // 161.29% with no code in this tree writing it, so this does not assume it knows who
          // set it: any inline size on a queue browser is wrong, whatever produced it.
          clearQueueBoxSize(target);
          return true;
        }
        // One place that says "CSS owns this box", fed by both the zoom and the open path.
        function clearQueueBoxSize(browser) {
          const target = browser || watchBrowser;
          const style = target?.style;
          if (!style) return false;
          try {
            for (const prop of ['width', 'height', 'min-width', 'min-height', 'max-width', 'max-height']) {
              if (style.getPropertyValue(prop)) style.removeProperty(prop);
            }
          } catch (_) { return false; }
          return true;
        }

        // THE SURFACE IS THE URL. `controls=0` is a bare video (YouTube keeps its own keyboard
        // and quality menu out of the picture, our icons drive the result); `controls=1` is the
        // provider's own chrome, which the owner asks for with the ⚙ button. The round-10
        // report — "the Clean picture / YouTube controls button only reloads the video" — was
        // literal: the flag was flipped, this builder ignored it, and the player re-opened the
        // SAME URL, which `ZentralMediaPlayer.open()` turns into an atomic move with no reload.
        // So the one parameter that decides the surface has to be written here, and it is the
        // only thing that differs between the two URLs.
        // VQ-12.5: follow the same en/pl selection as Zentral settings. Unsupported and
        // malformed values fail closed, and no inherited URL parameters are propagated.
        function queueCaptionOptions() {
          let mode = 'off', central = 'auto', browser = '';
          try { mode = Services.prefs.getStringPref('zen.workspace.zentral.video_preview.queue_captions', 'off'); } catch (_) {}
          if (mode !== 'on' && mode !== 'follow') return { enabled: false, language: '' };
          if (mode === 'on') return { enabled: true, language: '' };
          try { central = Services.prefs.getStringPref('zen.workspace.zentral.language', 'auto'); } catch (_) {}
          try { browser = Services.locale.appLocaleAsBCP47 || ''; } catch (_) {}
          const usable = value => {
            const code = String(value || '').trim().toLowerCase().replace(/_/g, '-').split('-')[0];
            return code === 'en' || code === 'pl' ? code : '';
          };
          return { enabled: true, language: usable(central) || usable(browser) || 'en' };
        }
        /* @pure:cleanPlayerSrc */
        function cleanPlayerSrc(src, providerUI, captions = null) {
          let url; try { url = new URL(src); } catch (_) { return src; }
          if (url.hostname !== 'www.youtube-nocookie.com' && !(url.hostname === 'www.youtube.com' && url.pathname.startsWith('/embed/'))) return src;
          const id = /^\/embed\/([\w-]{11})$/.exec(url.pathname)?.[1];
          // VQ-1.1: `videoseries` and `live_stream` match the id shape and are player modes. Building
          // `…/embed/videoseries?autoplay=1&controls=0…` makes a dead player, so the surface asks for a
          // normal video instead and the caller falls back to the entry's own URL.
          if (!id || isYouTubePlayerMode(id)) return null;
          // Rebuilt from scratch, never edited in place. The managed player's allow-list is an
          // exact key set, so inherited provider parameters (for example `mute`) can fail the
          // whole URL with "Invalid player URL" — which is how the queue broke
          // every embed once. Only the flags this card controls are ever sent. Resume adds
          // `start=` at load time (ZentralMediaPlayer.resumeURL), not here.
          // `controls=1` keeps the provider's buttons, so `disablekb` is not sent with it: the
          // keyboard belongs to a surface that has something to focus.
          const controls = providerUI === true ? '1' : '0';
          // Which YouTube host the player loads from is a setting read HERE, at the moment a video's player URL is built, so a
          // change applies to the next video loaded and nothing is reloaded. Anything but the exact word `youtube` is the default,
          // and a pref that cannot be read (a bare test sandbox) is too. The queue's own entries stay on the nocookie form:
          // only the player URL changes, so ids, resume positions and the saved queue do not depend on the choice.
          let host = 'www.youtube-nocookie.com';
          try { if (Services.prefs.getStringPref('zen.workspace.zentral.video_preview.queue_embed_host', 'nocookie') === 'youtube') host = 'www.youtube.com'; } catch (_) {}
          return 'https://' + host + '/embed/' + id + '?autoplay=1' +
            '&controls=' + controls + '&modestbranding=1&rel=0&playsinline=1&iv_load_policy=3' +
            (providerUI === true ? '' : '&disablekb=1') +
            (captions?.enabled === true ? '&cc_load_policy=1' +
              (/^[a-z]{2}(?:-[A-Z]{2})?$/.test(captions.language || '') ? '&hl=' + captions.language : '') : '');
        }
        /* @pure:end */
        // Import is an explicit gesture. No ambient credentials, redirects, scripts,
        // second player or partial first-page result; a changed queue cancels the result.
        let queuePlaylistOffer = null, queuePlaylistRun = null;
        function queuePlaylistCancel() {
          const run = queuePlaylistRun;
          queuePlaylistRun = null;
          if (run) { try { run.controller.abort(); } catch (_) {} }
        }
        async function queueImportPlaylist() {
          const offer = queuePlaylistOffer;
          if (!offer || queuePlaylistRun || disposed || !watchCard || offer.session !== watchSession || !watchItems.includes(offer.entry)) return;
          const controller = new AbortController();
          const run = {controller, session:watchSession, revision:listRevision, offer};
          queuePlaylistRun = run;
          const current = () => queuePlaylistRun === run && !controller.signal.aborted && !disposed && !!watchCard &&
            watchSession === run.session && listRevision === run.revision && queuePlaylistOffer === offer && watchItems.includes(offer.entry);
          const timeout = setTimeout(() => controller.abort(), 15000);
          try {
            notifyQueue(t("Reading playlist…"));
            const response = await fetch('https://www.youtube.com/playlist?list=' + encodeURIComponent(offer.id),
              {method:'GET', credentials:'omit', redirect:'error', referrerPolicy:'no-referrer', signal:controller.signal});
            if (!response.ok || !response.body?.getReader) throw new Error('unavailable');
            const reader = response.body.getReader();
            const decoder = new TextDecoder(); let size = 0, html = '';
            try {
              while (true) {
                const chunk = await reader.read();
                if (!current()) return;
                if (chunk.done) break;
                size += chunk.value.byteLength;
                if (size > 3000000) throw new Error('oversize');
                html += decoder.decode(chunk.value, {stream:true});
              }
              html += decoder.decode();
            } finally { try { await reader.cancel(); } catch (_) {} }
            if (!current()) return;
            const parsed = queuePlaylistItems(html, offer.id);
            if (parsed.reason !== 'ok') {
              notifyQueue(parsed.reason === 'incomplete' ? t("Playlist is too long to import completely") : t("Playlist could not be read safely"));
              return;
            }
            queuePlaylistOffer = null;
            const result = watchQueue.add(parsed.items, {where:'end', playNow:false});
            if (parsed.skipped || result.skipped) notifyQueue(`${t("Added")}: ${result.added} · ${t("skipped")}: ${parsed.skipped + result.skipped}`);
          } catch (_) {
            if (queuePlaylistRun === run && !disposed && watchSession === run.session && listRevision === run.revision && watchCard && queuePlaylistOffer === offer && watchItems.includes(offer.entry))
              notifyQueue(t("Playlist could not be read safely"));
          } finally {
            clearTimeout(timeout);
            if (queuePlaylistRun === run) queuePlaylistRun = null;
            try { watchControls(); } catch (error) { typeof window !== 'undefined' && window.ZentralSwallow?.('video.paint', error); }
          }
        }
        const watchQueue = {
          eligible: item => !!watchEntry(item),
          // VQ-2.9: `start` is the whole-queue path and `queueAdd` is the growing path; both filter through the same
          // allow-list, the same key and the same ceiling, so "why did that line not appear" has one answer.
          start(items, opts = {}) {
            if (disposed || !Array.isArray(items) || !window.ZentralMediaPlayer) return false;
            // VQ-2.9b: BEFORE the list is replaced, so there is still something to keep.
            const replacing = !!watchCard && watchItems.length > 0;
            if (replacing && queueWorthKeeping(watchItems, queueOrderTouched))
              queueUndo = keepQueueForUndo(watchItems, watchIndex);
            else queueUndo = null;
            const { entries: accepted, reasons, offered } = acceptQueueItems(items);
            // The cap is applied AFTER the allow-list, so the notice counts entries that were playable and cut by the
            // ceiling, not items that were never playable in the first place.
            const plan = planQueueAdd([], accepted, arguments[1]);
            if (!plan.kept.length || !enabled()) return false;
            if (opts.restored === true) queueRestoreMarks(items, plan.kept);
            mount();
            if (!box?.parentNode || box.isConnected === false) return false;
            queuePlaylistCancel(); queuePlaylistOffer = null;
            closeWatch(); clearClosingOffer(); watchSession++; watchItems = plan.kept;
            // A new queue has no past, and its order is its own. `playWatch` below applies the poster rule for entry 0.
            watchHistory = []; queueOrderTouched = false;
            // A start over a used queue may have left an undo; the notice is shown once the card exists.
            if (queueUndo && watchCard) notifyQueue(t("Queue replaced · Undo"));
            else if (queueUndo) queueUndo = null;
            // VQ-4.5: a `startSeconds` carried by the caller (the active-tab send reads the original's position) reaches
            // `playWatch` as entry 0's start. It used to be dropped here: `start` never looked at its options beyond the
            // poster rule, so a position read by the caller had nowhere to go.
            if (plan.kept.length === 1 && Number.isFinite(arguments[1]?.startSeconds) && arguments[1].startSeconds > 0)
              plan.kept[0] = { ...plan.kept[0], startSeconds: arguments[1].startSeconds };
            queueSource = { group: String(arguments[1]?.source?.group || ''), noteTitle: String(arguments[1]?.source?.noteTitle || '') };
            originNoteId = String(arguments[1]?.source?.noteId || '');
            const said = [queueAddNotice(plan, offered, reasons), noteQueueNotice(plan, arguments[1])].filter(Boolean).join(' · ');
            if (said) notifyQueue(said);
            // VQ-3.1: the owner's gesture starts playing; only a restore, Game Mode or an explicit `{poster:true}`
            // keeps the poster. Before this, every entry point except the console's `{autoplay:true}` opened on a
            // poster, so a button the owner pressed looked like it had done nothing until a second click.
            // OW-157: a restored queue opens where the owner left it, not on the first entry. Clamped to the list that
            // actually survived the allow-list above, so a start can never be pointed off the end by its own caller.
            const wantedStart = Math.floor(Number(arguments[1]?.startIndex));
            let startAt = Number.isFinite(wantedStart) && wantedStart > 0
              ? Math.min(wantedStart, watchItems.length - 1) : 0;
            // On restore, startIndex addresses the saved rows, before allow-list filtering and deduplication.
            // If that row has a surviving canonical entry, keep the same video; otherwise keep the clamped fallback.
            if (opts.restored === true && Number.isInteger(wantedStart) && wantedStart >= 0 && wantedStart < items.length) {
              const key = canonicalMediaKey(items[wantedStart]?.url);
              const mapped = key ? watchItems.findIndex(entry => canonicalMediaKey(entry.url) === key) : -1;
              if (mapped >= 0) startAt = mapped;
            }
            const offeredPlaylist = items.length === 1 && opts.restored !== true ? queuePlaylistId(items[0]?.url) : null;
            if (offeredPlaylist && playlistLinkNote(items[0]?.url)) queuePlaylistOffer = {id:offeredPlaylist, entry:watchItems[startAt], session:watchSession};
            const ok = playWatch(startAt, startWantsPlayback(arguments[1]) ? undefined : false);
            // VQ-2.4: one sentence, once, and only when a playlist link was actually part of what was queued. A batch
            // from a site group is not a playlist link, so only the first entry's own address is asked.
            if (ok && playlistLinkNote(items[0]?.url) && !items.some(item => item?.url && !playlistLinkNote(item.url)))
              notifyQueue(t("Playlist link: playing this video only"));
            if (ok && typeof queuePausedSet === 'function') queuePausedSet(false);
            if (!ok && !watchCard) closeWatch(); // never strand an invisible queue that blocks the next request
            return ok;
          },
          // VQ-2.9: add to the queue you are watching. `where:'next'` inserts after the playing entry, `playNow`
          // starts a new queue when none is running. A running queue is never restarted, and its marks and order stay.
          add(items, opts = {}) {
            if (disposed || !Array.isArray(items)) return { added: 0, skipped: 0 };
            // Adding while the playlist is off turns it on again, so the video joins the list instead of replacing it.
            if (!watchCard && typeof queuePaused === 'function' && queuePaused()) queueIdleResume();
            const restored = !watchCard && typeof queueRememberResume === 'function' && queueRememberResume();
            queueUndo = null;
            const { entries: accepted, reasons, offered } = acceptQueueItems(items);
            const plan = planQueueAdd(watchItems, accepted, opts);
            const said = queueAddNotice(plan, offered, reasons);
            if (!plan.kept.length) { if (said) notifyQueue(said); return { added: 0, skipped: plan.skipped }; }
            if (!watchCard || !watchItems.length) {
              if (opts.playNow === false) return { added: 0, skipped: plan.skipped };
              const ok = watchQueue.start(plan.kept, opts);
              if (typeof queueAutoDetails === 'function') queueAutoDetails();
              return { added: ok ? plan.kept.length : 0, skipped: plan.skipped };
            }
            // A running queue: the list changes, the lease does not. The index follows the playing entry.
            const placed = insertQueueEntries(watchItems, plan.kept, opts.where, watchIndex);
            watchItems = placed.items;
            if (placed.moved) watchIndex += placed.moved;
            listRevision++; watchControls();
            if (said) notifyQueue(said);
            // The add that brought the queue back still plays what was asked for.
            if (restored && opts.playNow !== false && startWantsPlayback(opts)) queueJump(watchItems.indexOf(plan.kept[0]));
            if (typeof queueAutoDetails === 'function') queueAutoDetails();
              return { added: plan.kept.length, skipped: plan.skipped };
          },
          next: () => queueNext(), previous: () => queuePrevious(),
          unload() { queueRevokeSession(); unloadWatch(); watchControls(); }, close: closeWatch,
          startPlaying: (index = watchIndex) => playWatch(index),
          seek: (seconds) => queueControl('seek', seconds),
          seekRelative: (seconds) => queueControl('seekRelative', seconds),
          togglePlay: () => sendTransport({ action:'toggle' }),
          cleanPicture: (on) => setCleanPicture(on === undefined ? !watchClean : on),
          audioOnly: (on) => setAudioOnly(on === undefined ? !watchAudioOnly : on),
          state: () => ({ session: watchSession, length: watchItems.length, index: watchIndex,
            playing: !!watchBrowser, poster: !watchBrowser,
            time: watchState.time, duration: watchState.duration, paused: watchState.paused,
            // Last actor-observed values, not proof that sound reached the speakers. Before media
            // exists the initial UI mute value is only a placeholder and must not be reported.
            muted: watchObservedAudio?.muted ?? null,
            volume: watchObservedAudio?.volume ?? null,
            playRejection: watchPlayRejection,
            playActivation: watchPlayActivation,
            autoIdentity: watchAutoIdentity, autoActivation: watchAutoActivation,
            autoPlay: watchAutoPlay, autoRejection: watchAutoRejection,
            quality: watchState.quality, clean: watchClean, audioOnly: watchAudioOnly,
            // Which of the two surfaces was ASKED for. The live paste compares this with the
            // URL the player actually loaded: the round-10 bug was a button that changed this
            // flag while the loaded URL stayed the same, so a state that disagrees with the
            // lease is the report, in one line.
            providerUI: !!watchYouTubeControls,
            // VQ-3.2: `{result, reads}` for the entry that is open, `null` when nothing was opened (a poster queue).
            autoplay: watchAutoplay,
            // VQ-5.1: the one word the card draws — `poster | ok | paused-at-start | live | failed:<why>` — so a paste
            // reports what was shown instead of re-deriving it from three counters.
            entryState: entryState(),
            diverged: watchDiverged() }),
          poll: () => refreshQueueClock(),
          activationSupport: () => queueActivationSupport(),
          playlist: {
            toggle: () => toggleMenu(),
            isOpen: () => menuOpen(),
            close: () => closeMenu(),
          },
          big: (on) => setQueueBig(on === undefined ? !watchCard?.hasAttribute('data-enlarged') : on),
          enlarged: () => !!box?.hasAttribute('data-enlarged'),
          // Console only: writes one failure through the real helper, so the live check
          // can prove the `zent` filter catches this module. No state, player or list.
          probeFailure: (text) => watchFailed(String(text || 'probe'), new Error('live check probe')),
        };

        // A handoff only touches two known, already-loaded top-level documents. Never scan tabs or
        // toggle playback on a cached discovery result: a navigation, ad, seek or user pause wins.
        let handoffBusy = false, handoffMessage = 0;
        // VQ-4.1: WHY ↪ MAY BE REFUSED, as a code.
        //
        // `handoffEntry` answered these eleven branches as one `null`, so a caller could only ever say "no" -- which is
        // why the button is HIDDEN rather than shown disabled with its reason (VQ-4.2), why "send the active tab" cannot
        // be offered without a discovery result (VQ-4.5), and why a stress run has to re-derive the rules (VQ-10.13). One
        // pure table answers all three: the reason is a stable code the callers compare, and the SENTENCE is theirs.
        //
        // Pure on purpose -- it reads its argument and nothing else, so the card, the active-tab path and a test can all
        // ask it. `options` carries the two facts about the CARD that `canContinue` used to read as globals; omitting it
        // asks only the source question, which is what a per-source check needs.
        //
        // Branch order is the order the old chain tested, and it matters for one pair: a refused SOURCE reports its own
        // reason even when the card is also busy ("paused" is something the owner can act on; "busy" passes on its own).
        function whyNoHandoff(s, options = null) {
          if (!s?.tab?.isConnected) return 'tab-gone';
          if (s.tab.linkedBrowser !== s.browser) return 'browser-changed';
          if (s.panel) return 'panel';
          if (s.tab.closing) return 'tab-closing';
          if (s.data?.kind !== 'video') return 'not-video';
          // VQ-4.4: A PAUSED OR MUTED ORIGINAL IS NOT A REASON TO REFUSE ANY MORE.
          //
          // These two codes exist because the handoff used to rely on the original PLAYING: `continueHere` waits for the
          // destination to advance, compares it against the original's own clock, and pauses the original when it agrees.
          // None of that needs the original to be playing -- the clock reads at any time, and a muted element simply has
          // to be copied rather than assumed. So the refusal moves to where the requirement really is: the ENTRY carries
          // `paused` and `muted`, and `continueHere` starts the embed at the saved position and restores the mute instead
          // of demanding a silent-but-playing source. Returning the codes here is now impossible, which is why the table
          // below keeps their sentences: `whyNoHandoffText` must still be able to name them if a caller asks with the
          // old shape, and the test pins that the vocabulary did not lose a word.
          if (s.tab.hasAttribute?.('pending')) return 'sleeping';
          if (s.tab.hasAttribute?.('discarded')) return 'discarded';
          if (Number(s.tab.userContextId) > 0
            || (s.tab.hasAttribute?.('usercontextid') && Number(s.tab.getAttribute('usercontextid')))) return 'container';
          let url;
          try { url = s.browser.currentURI?.spec; } catch (_) { return 'no-url'; }
          if (!url) return 'no-url';
          if (!watchEntry({ url, title: cleanTabTitle(s.tab.label) })) return 'not-playable';
          if (!options) return null;
          // The card's half (`canContinue`'s own conditions, in its own order).
          if (options.busy) return 'busy';
          if (options.queueItems) return 'queue-running';
          if (options.playerHeld) return 'player-held';
          return null;
        }
        function handoffEntry(s) {
          if (whyNoHandoff(s)) return null;
          const url = s.browser.currentURI?.spec;
          const entry = watchEntry({url,title:cleanTabTitle(s.tab.label)});
          if (!entry) return null;
          // VQ-4.4: the two facts the refusal used to stand in for. `paused` says "start at the saved position and do
          // not expect it to be advancing"; `muted` says "the embed opens muted". They travel on the ENTRY, so they
          // survive `handoffAdd` and the tab-menu paths without every caller remembering to pass them.
          entry.paused = !!s.data?.paused;
          entry.muted = !!s.tab?.muted;
          return {entry,url,tab:s.tab,b:s.browser};
        }
        // VQ-4.2: WHAT THE OWNER READS when ↪ is present but refused.
        //
        // `whyNoHandoff` answers in codes because a caller compares them; nobody can compare a sentence. This table is
        // the other half -- one short line per code, in the words a person uses, so the button can stay in the row and
        // explain itself on hover instead of vanishing. The sidebar owns the DOM; it asks for the sentence here so the
        // codes and their wording cannot drift apart in two files.
        //
        // Order matters only where `whyNoHandoff` can report two things at once (it cannot -- it returns at the first
        // match), so this is a plain lookup. `null` means "no reason", which the caller reads as a usable button.
        const NO_HANDOFF_TEXT = {
          'tab-gone': "The source tab is already closed",
          'browser-changed': "The source tab has navigated to another page",
          'panel': "A panel cannot be continued in the card",
          'tab-closing': "The source tab is closing",
          'not-video': "This source is not a video",
          'paused': "The original is paused; play it first",
          'sleeping': "The source tab is asleep; wake it first",
          'discarded': "The source tab was unloaded; reload it first",
          'tab-muted': "The source tab is muted",
          'container': "A container tab cannot be continued here",
          'no-url': "The source tab has no address to read",
          'not-playable': "This address is not a video page the queue can play",
          'busy': "Another transfer is already running",
          'queue-running': "The playlist is already playing",
          'player-held': "Another player is using the card",
        };
        // One call, one sentence: the code when it is known, the code itself when it is not (a new branch that forgets
        // this table still produces something the owner can search for, and the test below catches it).
        function whyNoHandoffText(s, options = null) {
          const code = whyNoHandoff(s, options);
          // Translated at lookup time, not when the table is built: the settings language can change while the card
          // is open, and a table of pre-translated strings would keep the old language until a restart.
          return code ? t(NO_HANDOFF_TEXT[code] || code) : "";
        }
        // The card's three facts, in one place: `canContinue` asks "may I?" and the sidebar asks "why not?", and the
        // answer to both must include the same three globals or the two questions disagree about the same button.
        const cardHandoffFacts = () => ({
          busy: handoffBusy,
          queueItems: watchItems.length,
          playerHeld: !!window.ZentralMediaPlayer?.current,
        });
        // VQ-4.2: the sentence for a refused source, or "" when ↪ is usable. The sidebar draws it as the disabled
        // button's tooltip. `offered` (a tab just closed, 6l.1a) is NOT part of this: that offer owns its own label.
        // VQ-4.3: the card's half no longer refuses for a running queue or a held player -- those two are handled by
        // `planHandoffAdd` (insert next, or add to the end), so the only card reason left is a transfer in flight. The
        // SOURCE half is unchanged, which is what keeps "the tab is muted" a real answer.
        const handoffReason = (s) => (s ? whyNoHandoffText(s, { ...cardHandoffFacts(), queueItems: 0, playerHeld: false }) : "");
        function canContinue(s) {
          return !whyNoHandoff(s, cardHandoffFacts());
        }
        // VQ-4.3: A PLAYING QUEUE IS NOT A REASON TO IGNORE A SOURCE.
        //
        // VQ-4.1's `queue-running` was an honest refusal while ↪ meant "replace what plays with this". It does not mean
        // that any more: with a queue running, ↪ INSERTS the entry right after the playing one (`where:'next'`, the
        // queue's own insert) and leaves the current video playing; the second icon adds to the END instead. Nothing
        // about the running queue is restarted, so its marks and its order stay.
        //
        // One pure function, because the two buttons and the notice all have to agree on it: `busy` is still a refusal
        // (two transfers at once), a free card still starts a queue, and only the WHERE differs otherwise.
        function planHandoffAdd(cardFacts = cardHandoffFacts()) {
          if (cardFacts.busy) return { mode: 'refuse', reason: 'busy' };
          if (cardFacts.queueItems || cardFacts.playerHeld) return { mode: 'queue', where: 'next' };
          return { mode: 'start' };
        }
        // The handoff reads and changes the TARGET TAB through the same registered actor the
        // queue uses. The frame-script probe that used to do this is gone from current Gecko,
        // so "Continue here" would have silently done nothing (and kept the tab unpaused).
        function targetGlobal(b) {
          try {
            const global = b?.browsingContext?.currentWindowGlobal;
            if (global && !global.isClosed) return global;
          } catch (_) {}
          return null;
        }
        async function probe(b, op = 'read', expected = null) {
          const global = targetGlobal(b);
          if (!global) return null;
          let actor;
          try { actor = global.getActor(ACTOR); } catch (_) { return null; }
          try {
            if (op === 'read' || op === 'settings' || op === 'align' || op === 'pause' || op === 'undoPause') {
              const list = await actor.sendQuery('List', { requireAudio: false, cacheAudio: false });
              const media = (list || []).find(entry => entry.kind === 'video');
              if (!media) return null;
              const href = b.currentURI?.spec || '';
              if (expected?.href && href !== expected.href) return null;
              if (expected?.epoch && media.documentId && expected.documentId && media.documentId !== expected.documentId) return null;
              if (op === 'pause' || op === 'undoPause' || op === 'align' || op === 'settings') {
                const action = op === 'settings' ? null : (op === 'align' ? 'seek' : 'toggle');
                if (action) {
                  const value = op === 'align' && Number.isFinite(expected?.align) ? expected.align : undefined;
                  // The actor reads `value` for both `seek` and `toggle`.
                  const reply = await actor.sendQuery('Control', {
                    id: media.id, action, value,
                    pageMediaKey: media.pageMediaKey, currentSrc: media.currentSrc,
                  });
                  const paused = op === 'pause' ? !!reply?.paused : (op === 'undoPause' ? !!reply?.paused : false);
                  return { href, documentId: media.documentId, pausedByUs: op === 'pause' && paused,
                    src: media.currentSrc, time: reply?.currentTime ?? media.currentTime,
                    paused: !!reply?.paused, live: media.duration === Infinity,
                    duration: Number.isFinite(media.duration) ? media.duration : 0,
                    muted: !!reply?.muted, volume: reply?.volume ?? 1, rate: reply?.playbackRate ?? media.playbackRate ?? 1 };
                }
              }
              return { href, documentId: media.documentId, pausedByUs: false, src: media.currentSrc,
                time: media.currentTime, paused: !!media.paused, live: media.duration === Infinity,
                duration: Number.isFinite(media.duration) ? media.duration : 0,
                muted: !!media.muted, volume: 1, rate: 1 };
            }
          } catch (_) {}
          return null;
        }
        // VQ-4.6: WHY A VERIFIED HANDOFF DID NOT HAPPEN, in words the owner can act on.
        //
        // The row asks for two things: pause the original only after the embed is OBSERVED advancing at the expected
        // position, and when that verification fails, keep the original playing and SAY WHY (ad, autoplay blocked,
        // unsupported page). The first half was already the rule -- `continueHere` pauses inside the drift check, and a
        // failure returns before any pause -- but the second half was silence: the card went back to the poster and the
        // original kept playing, with nothing said, which reads as "the button did nothing".
        //
        // So the failure is classified. Pure: it takes what the last read answered, and answers one of a small set of
        // sentences, in the same order the card's own entry states are named (VQ-1.20's `providerError` words, the ad
        // flag, the poster state). `null` means "the handoff was not verified for a reason this cannot name", and the
        // caller then says the generic sentence rather than inventing a cause.
        const HANDOFF_FAILURE_TEXT = {
          'ad': "The embed is showing an ad; the transfer did not start",
          'blocked': "The embed did not start on its own; press play in it",
          'unreachable': "The embed could not load the video",
          'no-media': "The embed found no video to play",
          'live-expired': "This live stream has ended",
          'wrong-page': "The embed opened a different page",
          'silent': "The embed did not answer; the original keeps playing",
        };
        function whyHandoffFailed(seen) {
          if (!seen) return 'silent';
          // A destination that loaded a page other than the entry's is its own cause, checked before the provider words:
          // the page it reached is not the one that could refuse the video.
          if (seen.wrongPage === true) return 'wrong-page';
          if (seen.adShowing === true) return 'ad';
          // The provider's own class, from VQ-1.20's vocabulary. Anything it can say that means "this page will not play"
          // maps onto one of the three sentences above; an unknown word is not guessed at.
          const provider = String(seen.providerError || '');
          if (provider === 'unreachable') return 'unreachable';
          if (provider === 'no-media') return 'no-media';
          if (provider === 'live-expired') return 'live-expired';
          if (provider === 'paused-at-start') return 'blocked';
          return null;
        }
        // VQ-4.6: the sentence, translated at lookup for the same reason the refusal table is.
        const handoffFailureText = (code) => (code ? t(HANDOFF_FAILURE_TEXT[code] || HANDOFF_FAILURE_TEXT.silent) : "");
        // VQ-4.3: put the CURRENT source into the playing queue without restarting it. `where` is the queue's own insert
        // ('next' after the playing entry, 'end' at the tail), and the current video keeps playing in both cases. A
        // source that `whyNoHandoff` refuses still refuses here, in words -- the queue being busy is not one of them.
        function handoffAdd(where = 'next', s = current) {
          // `s` is a parameter only so a test can drive a fake source; every real caller means "the current one".
          const reason = handoffReason(s);
          if (reason) { notifyQueue(reason); return false; }
          const made = handoffEntry(s);
          if (!made) return false;
          const result = watchQueue.add?.([made.entry], { where });
          if (!result?.added) { notifyQueue(t("Player unavailable")); return false; }
          // The one sentence, and it says WHERE the entry went: the two buttons differ only by this word, and a notice
          // that said "added" for both would leave the owner guessing which icon worked.
          notifyQueue(where === 'end' ? t("Added to the end of the queue") : t("Plays next"));
          return true;
        }
        async function continueHere(s=current, stillWanted=()=>true) {
          if(disposed || !enabled()) return false;
          // VQ-4.3: a source the reason function still refuses is refused; a source it would have refused ONLY because a
          // queue is running is now an insert, and goes through `handoffAdd` instead of replacing the whole list.
          const mode = planHandoffAdd();
          if (mode.mode === 'refuse') return false;
          if (mode.mode === 'queue') return handoffAdd(mode.where);
          if (whyNoHandoff(s)) return false;
          const {entry,url,tab,b}=handoffEntry(s), priorSession=watchSession;
          const valid=()=>!disposed && enabled() && stillWanted() && tab.isConnected && tab.linkedBrowser===b && b.currentURI?.spec===url;
          // `seen` at function scope, not inside the `try`: the failure report runs after the `finally`, and the last
          // answer the destination gave is what it names (a `let` inside the block is out of scope there -- which is how
          // this was found: `video-continue-here` died with `seen is not defined` on the failure path).
          let lease=null,session,success=false,seen=null;
          handoffBusy=true;
          try {
            const orig=await probe(b,'read',{href:url});
            // VQ-4.4: `orig.paused` used to be a refusal here, and that single condition is why a paused original was
            // unreachable even after VQ-4.1 gave it a code. It is not a defect: the position is just as readable from a
            // paused element, and the destination is told to start there. What IS required is a readable clock and a
            // destination that is not a live stream with no position to carry.
            if(!orig || !Number.isFinite(orig.time) || !valid() ||
              (!orig.live && !orig.duration) || watchSession!==priorSession || watchItems.length || window.ZentralMediaPlayer.current) return false;
            // The mute travels with the entry (`handoffEntry` put it there); the verification below compares the
            // destination against it instead of against "whatever the original happened to be set to".
            entry.muted = !!orig.muted;
            watchItems=[entry]; session=++watchSession;
            if(!playWatch(0,orig.live?null:orig.time)) return false;
            lease=watchLease; const own=()=>valid() && watchLease===lease && watchSession===session && window.ZentralMediaPlayer.current===lease;
            let prev=null, aligned=false, configured=false; const start=Date.now();
            while(own() && Date.now()-start<12000) {
              const frame=await probe(lease.browser);
              if(frame) seen=frame;   // VQ-4.6: the last answer the destination gave, for the reason a failure is reported
              if(!own()) return false;
              const expectedURL=new URL(entry.src), actual=frame && new URL(frame.href);
              const matches = frame && actual.origin===expectedURL.origin && actual.pathname===expectedURL.pathname &&
                ['channel','video'].every(k=>actual.searchParams.get(k)===expectedURL.searchParams.get(k));
              // VQ-4.6: a destination that loaded a DIFFERENT page is a cause, not just "no match". Recorded as a
              // provider-independent fact so the notice can say it instead of the generic sentence.
              if(frame && !matches) seen={...frame, wrongPage:true};
              if(matches && !configured && (frame.volume!==orig.volume || frame.muted!==orig.muted || frame.rate!==orig.rate)) {
                configured=true; await probe(lease.browser,'settings',{...frame,volume:orig.volume,muted:orig.muted,rate:orig.rate});
              }
              if(matches && !frame.paused && frame.muted===orig.muted && frame.volume===orig.volume && frame.rate===orig.rate &&
                 prev && prev.epoch===frame.epoch && frame.time>prev.time) {
                const now=await probe(b,'read',orig);
                // A paused original is expected to STILL be paused: its clock cannot advance, so the drift check is
                // skipped for it and kept for a playing one, where a seek or a provider jump is what it catches.
                if(!own() || !now || now.muted!==orig.muted || now.volume!==orig.volume || now.rate!==orig.rate ||
                  (!orig.paused && now.paused) ||
                  (!now.paused && Math.abs(now.time-orig.time-orig.rate*(Date.now()-start)/1000)>3)) return false;
                if(!orig.live && Math.abs(frame.time-now.time)>=3 && !aligned) {
                  aligned=true; await probe(lease.browser,'align',{...frame,align:now.time}); prev=null; continue;
                }
                if(orig.live || Math.abs(frame.time-now.time)<3) {
                  // Nothing to pause when the original never started: `pause` on an already-paused element replies
                  // `pausedByUs: false` (it did not stop it), and "failed to pause" is not a failure here.
                  const paused=orig.paused
                    ? { ...now, pausedByUs: false }
                    : await probe(b,'pause',now);
                  if(!orig.paused && !paused?.pausedByUs) return false;
                  // Game Mode can exit, or the candidate lease can disappear while the pause IPC is in flight.
                  // Undo only our own pause, on the same document, media URL and unchanged position.
                  if(!own()) { if(tab.isConnected && tab.linkedBrowser===b) await probe(b,'undoPause',paused); return false; }
                  // VQ-4.4: the sleep offer exists to put a PLAYING original to sleep ("the video you left behind keeps
                  // making noise"). A paused original is already asleep: nothing plays, nothing is left running, and
                  // `sleepOriginal` would refuse it anyway (`paused.time` is its baseline and the clock has not moved).
                  // Offering it would be a button that cannot work.
                  success=true;
                  if(!orig.paused) sleepOffer={tab,b,url,paused,lease};
                  watchControls(t("Continued here")); return true;
                }
              }
              prev=frame; await new Promise(resolve=>setTimeout(resolve,350));
            }
          } catch (_) {} finally {
            if(!success && session!=null && watchSession===session && watchLease===lease && watchItems[0]===entry) closeWatch();
            handoffBusy=false; if(!disposed && box) refreshCard();
          }
          // VQ-4.6: THE FAILURE IS SAID OUT LOUD, and it names a cause when there is one. Nothing here paused the
          // original -- every return above happens before the `pause` -- so "keep it playing" is the absence of an
          // action, not another one. What was missing was the sentence.
          if(!disposed && !success) {
            const code = whyHandoffFailed(seen);
            notifyQueue(t(code === 'wrong-page'
              ? "The embed opened a different page; the original keeps playing"
              : handoffFailureText(code)));
          }
          return false;
        }
        // ---- THE TAB CLOSES, THE VIDEO STAYS (6l.1a, owner's "continue in video") ----------
        // The owner: "when I watch video on youtube and I want to close the site without stopping
        // listening to the video". `continueHere()` already does the hard part -- it proves the
        // target is playing, waits for the copy to really play, aligns the clock, pauses the
        // original and offers to unload it -- but it could only be started from the card's ↪
        // button while the tab was still there. `TabClose` arrives BEFORE the tab is detached, so
        // the handoff can reuse that exact path instead of a second implementation.
        //
        // What is deliberately NOT done here:
        //   - no scan: the closing tab's video is taken from the discovery cache, which is what the
        //     sidebar is already showing; a cache miss simply means no offer;
        //   - no prompt: closing a tab is not the owner asking for a queue entry, so the offer is
        //     ONE press on the card (the ↪ button, which becomes visible and titled for this), not
        //     a popup he has to dismiss;
        //   - nothing while the queue/preview already owns a player, while the card has a queue,
        //     in a private/container tab, or for a muted/paused tab: those are `canContinue`'s
        //     existing rules, reused rather than restated.
        let closingOffer = null, closingOfferTimer = null;
        function closingSource(tab) {
          if (!tab?.linkedBrowser) return null;
          const cached = (() => {
            try { return discoveryCache.get(tab.linkedBrowser) || null; } catch (_) { return null; }
          })();
          const entries = Array.isArray(cached?.sources) ? cached.sources : [];
          const hit = entries.find(s => s?.browser === tab.linkedBrowser && s?.data?.kind === 'video');
          if (hit) return hit;
          // The card's own live source is the same browser; reuse it so a close right after a
          // scan does not depend on the cache surviving.
          const live = sources.find(s => s?.browser === tab.linkedBrowser && s?.data?.kind === 'video');
          return live || null;
        }
        function offerClosingVideo(tab) {
          try {
            if (!enabled() || disposed) return false;
            const source = closingSource(tab);
            const entry = source && handoffEntry(source);
            if (!entry) return false;
            // The same gate the ↪ button uses, so this cannot offer what the button would refuse.
            if (!canContinue(source)) return false;
            closingOffer = { source, at: Date.now() };
            // The offer is the SIDEBAR's ↪ button, which `refreshCard()` shows while the offer
            // lives (it is the only surface with that control; the queue card has its own).
            // Writing a title onto `watchCard._controls.handoff` reached a node that does not
            // exist -- the offer appeared nowhere, which is how 6l.1a could ship unreadable.
            let cardVisible = false;
            try { if (box) { cardVisible = true; refreshCard(); } } catch (_) {}
            watchCard?.setAttribute('data-closing-offer', 'true');
            if (cardVisible) watchControls(t("Keep the video"));
            // An offer is a window, not a state: after 30 s the tab is long gone and a stale ↪
            // would promise a video nothing can retake.
            if (closingOfferTimer != null) clearTimeout(closingOfferTimer);
            closingOfferTimer = setTimeout(() => { closingOfferTimer = null; clearClosingOffer(); }, 30000);
            return true;
          } catch (error) { watchFailed('could not offer the closing video', error); return false; }
        }
        function clearClosingOffer() {
          if (closingOfferTimer != null) { clearTimeout(closingOfferTimer); closingOfferTimer = null; }
          const had = !!closingOffer;
          closingOffer = null;
          watchCard?.removeAttribute('data-closing-offer');
          // The ↪ it was shown on goes back to its normal rule in the same pass.
          if (had && !disposed) { try { if (box) refreshCard(); } catch (_) {} }
        }
        async function continueClosing() {
          const offer = closingOffer;
          if (!offer) return false;
          clearClosingOffer();
          // Same entry point, same proofs: the offer only decides WHICH source, never HOW.
          try { return !!(await continueHere(offer.source)); } catch (_) { return false; }
        }
        async function sleepOriginal(permitted=()=>true) {
          const offer=sleepOffer; if(!offer) return false;
          const {tab,b,url,paused,lease}=offer;
          const safe=()=>permitted(tab) && watchLease===lease && sleepOffer===offer && tab.isConnected && tab.linkedBrowser===b &&
            b.currentURI?.spec===url && tab!==gBrowser.selectedTab && !tab.soundPlaying && !tab.closing && !tab.sharingState?.sharing && !tab.hasAttribute('sharing');
          if(!safe()) return false;
          const now=await probe(b,'read',paused);
          if(!now?.paused || Math.abs(now.time-paused.time)>=0.1 || !safe()) return false;
          if(typeof gBrowser.explicitUnloadTabs!=='function' || (await gBrowser.explicitUnloadTabs([tab]))===false) return false;
          if(sleepOffer===offer) { sleepOffer=null; watchControls(); } return true;
        }
        // oom333/zen-tab-groups v1.6.0: makeHeader/updateHeader/groupTabs. The mod
        // marks a section header and its individual members; it does not use a Firefox
        // group as its card. No fallback to Zentral groups, folder labels or all tabs.
        const siteSection = ".zen-workspace-normal-tabs-section";
        const siteHeader = '.zsg-header[context="zsg-header-menu"][data-label]';
        const groupObservers = new Map();

        // WHICH GROUPS GET A ▶. One table, two providers, and `watchEntry` stays the only thing
        // that decides whether a tab can play: this list only decides whether the header is
        // offered a button and what the button says. A group whose site is not in this table
        // (or whose members do not all resolve through watchEntry) gets no button at all --
        // there is nothing to press and nothing to explain.
        // Twitch is the owner's ask: "twitch tabs have to get into the playlist too... a Tab-group
        // button shown on a group that is dedicated to twitch.tv just like it is for youtube now".
        // Matched against a HOST (no scheme, no path): the mod's `data-site` is a host, a user's
        // configured `sites` entry may be a full URL, so `siteGroupHost` strips one either way.
        // Anchored, so `twitch.tv.evil.example` is not Twitch.
        const SITE_GROUPS = [
          { key: "youtube", label: "YouTube", host: /^(?:www\.|m\.)?(?:youtube\.com|youtu\.be|youtube-nocookie\.com)$/i },
          { key: "twitch", label: "Twitch", host: /^(?:www\.|m\.)?twitch\.tv$/i },
        ];
        function siteGroupHost(value) {
          const raw=String(value||"").trim();
          const m=/^(?:[a-z][a-z0-9+.-]*:\/\/)?([^/?#]+)/i.exec(raw);
          return m ? m[1].replace(/^[^@]*@/,"").replace(/:\d+$/,"").toLowerCase() : "";
        }
        // A tab's page as the queue sees it -- live URI first, and the STORED one when there is no live URI.
        //
        // VQ-4.7: the old version tried SessionStore on ONE path, guarded by a marker test (`discarded`, `pending`, or
        // `zen-dormant`). A tab that is asleep without carrying one of those -- the pinned case the row is named after, and
        // a tab restored from a previous session -- fell through to `linkedBrowser.currentURI`, which for an unloaded tab
        // THROWS or answers nothing, so the entry was dropped with no reason. That is how a group full of videos answered
        // "No videos in this group".
        //
        // The read is `SessionStore.getTabState(tab)` + `entries[index].url`, the shape Notes already uses
        // (`pseudoUrlForTab`): it reads stored state and never touches the browser, so it cannot wake anything. `state.index`
        // is 1-based and points at the entry on screen; entries[0] would send a video the owner navigated away from.
        //
        // Live first, deliberately: an awake tab is authoritative about where it is, and a stored state can predate a
        // navigation. Both doors answer `undefined` rather than a made-up URL, so a caller can tell "nothing" from "a page".
        function siteGroupTabUrl(tab) {
          if (!tab) return undefined;
          let live;
          try { live = tab.linkedBrowser?.currentURI?.spec; } catch (_) { live = undefined; }
          if (live && live !== "about:blank") return live;
          // The lazy accessor, when this build has the value cached: the cheapest answer and the one the queue used.
          try {
            const lazy = tab.__SS_lazyData?.url;
            if (lazy) return lazy;
          } catch (_) {}
          try {
            const store = window.SessionStore
              || ChromeUtils.importESModule("resource:///modules/sessionstore/SessionStore.sys.mjs").SessionStore;
            if (typeof store?.getTabState === "function") {
              const state = JSON.parse(store.getTabState(tab) || "{}");
              const index = Math.max(0, (Number(state.index) || 1) - 1);
              const url = String(state.entries?.[index]?.url || "");
              if (url) return url;
            }
            // Older builds expose only the lazy accessor; it reads the same stored state.
            if (typeof store?.getLazyTabValue === "function") {
              const url = String(store.getLazyTabValue(tab, "url") || "");
              if (url) return url;
            }
          } catch (_) {}
          return undefined;
        }
        function siteGroupProvider(h) {
          if (!h.matches?.(siteHeader) || !h.parentElement?.matches(siteSection)) return null;
          const site=h.getAttribute("data-site"), label=h.getAttribute("data-label");
          const fromHost=(v)=>{ const host=siteGroupHost(v); return host ? SITE_GROUPS.find(p=>p.host.test(host))||null : null; };
          const direct=site?fromHost(site):null;
          if (direct) return direct;
          // Configured sections lack data-site. Support renamed site sections via the
          // provider's configuration; the shipped defaults are labelled YouTube and Twitch.
          try {
            const sections=JSON.parse(Services.prefs.getStringPref("zen.sitegroups.sections","null"));
            if(Array.isArray(sections)) {
              const match=sections.find(s=>s.name?.trim()===label);
              const found=match?.sites?.map(fromHost).find(Boolean);
              if(found) return found;
            }
          } catch (_) {}
          const named=SITE_GROUPS.find(p=>p.label.toLowerCase()===String(label||"").trim().toLowerCase());
          return named || null;
        }
        // Kept as the name the rest of the file reads: "is this header one we decorate".
        function youtubeHeader(h) { return !!siteGroupProvider(h); }
        // VQ-1.31: A PINNED TAB IS PINNED FOR A REASON, SO THE SKIP IS A PREF -- AND A SILENT SKIP IS A LIE.
        //
        // `playSiteGroup` skipped `tab.pinned` and `zen-essential` with no word to the owner, so a group whose videos were
        // all pinned answered "No videos in this group": true of the queue it built, false about the group. Three parts,
        // one place: the pref that decides (off by default, read live), one decision function the loop asks, and a
        // sentence that carries the count.
        function queueIncludePinned() {
          try { return Services.prefs.getBoolPref(PREF_QUEUE_INCLUDE_PINNED, false) === true; } catch (_) { return false; }
        }
        // The whole policy, as one answer: include it, or refuse it for a reason. A member that is both is PINNED -- one
        // reason, because the owner reads a count and not a taxonomy.
        function siteGroupMemberDecision(tab, includePinned) {
          const pinned = !!tab?.pinned;
          const essential = !!tab?.essential
            || (typeof tab?.hasAttribute === 'function' && tab.hasAttribute('zen-essential'));
          if (includePinned) return { include: true, skipped: null };
          if (pinned) return { include: false, skipped: 'pinned' };
          if (essential) return { include: false, skipped: 'essential' };
          return { include: true, skipped: null };
        }
        // The sentence. Built here, with the number, because this module's `t()` takes plain text (no `{count}`) -- the
        // same shape `noteQueueNotice` uses for "N of M cannot be played". Empty when nothing was skipped.
        function siteGroupSkipNotice(pinned, essential) {
          const p = Math.max(0, Math.floor(Number(pinned) || 0));
          const e = Math.max(0, Math.floor(Number(essential) || 0));
          const total = p + e;
          if (!total) return '';
          if (p && !e) return p + (p === 1 ? ' pinned tab skipped' : ' pinned tabs skipped');
          if (e && !p) return e + (e === 1 ? ' essential tab skipped' : ' essential tabs skipped');
          const parts = [];
          if (p) parts.push(p + (p === 1 ? ' pinned' : ' pinned'));
          if (e) parts.push(e + (e === 1 ? ' essential' : ' essential'));
          return total + (total === 1 ? ' tab skipped (' : ' tabs skipped (') + parts.join(', ') + ')';
        }
        // True when every member of this group resolves to a player. Decides the button's title
        // before it is pressed, and keeps "No videos in this group" from being a surprise.
        function siteGroupHasVideos(h) {
          const label=h.getAttribute("data-label");
          // VQ-1.31: the button's title must promise exactly what the press will do, so this asks the same decision.
          const includePinned=queueIncludePinned();
          for (const child of h.parentElement.children) {
            const members=child.getAttribute("zsg-split")===label ? child.querySelectorAll("tab[zsg-group]") : [child];
            for (const tab of members) {
              if(tab.localName!=="tab" || tab.getAttribute("zsg-group")!==label || tab.closing) continue;
              if(!siteGroupMemberDecision(tab, includePinned).include) continue;
              const url=siteGroupTabUrl(tab);
              if(url && watchEntry({url, title:cleanTabTitle(tab.label)})) return true;
            }
          }
          return false;
        }
        // Pressing the group header again replaces the queue, so a closed and reopened
        // playlist always lands back on a poster instead of on a silent refusal.
        function playSiteGroup(h, retried = false) {
          if (disposed || !enabled() || !h.isConnected || !youtubeHeader(h)) return "";
          // Only a *foreign* player blocks: the queue's own lease is ours to replace.
          const lease = window.ZentralMediaPlayer?.current;
          if (lease && lease.owner !== 'queue') {
            // The preview can hand the window's one surface over: stop it, then retry once.
            if (!retried && typeof resetRendering === 'function') {
              try { resetRendering(); } catch (_) {}
              const still = window.ZentralMediaPlayer?.current;
              // Freed: continue with this same press. Still held: say so, once, and say why.
              if (!still || still.owner === 'queue') return playSiteGroup(h, true);
            }
            return t("Close the current player or queue first");
          }
          if (handoffBusy) return t("Close the current player or queue first");
          const label=h.getAttribute("data-label"), items=[];
          // VQ-1.31: counted in the SAME pass that builds the queue. A second walk over the tabs could disagree with the
          // first -- a tab can close between them -- and the owner would be told a number the queue does not match.
          const includePinned=queueIncludePinned();
          let skippedPinned=0, skippedEssential=0;
          for (const child of h.parentElement.children) {
            // Only split wrappers explicitly stamped by the external mod can contribute children.
            const members=child.getAttribute("zsg-split")===label ? child.querySelectorAll("tab[zsg-group]") : [child];
            for (const tab of members) {
              if(tab.localName!=="tab" || tab.getAttribute("zsg-group")!==label || tab.closing) continue;
              const decision=siteGroupMemberDecision(tab, includePinned);
              if(!decision.include) {
                if(decision.skipped==='pinned') skippedPinned++; else skippedEssential++;
                continue;
              }
              const url=siteGroupTabUrl(tab);
              const item={url,title:cleanTabTitle(tab.label)};
              // The validator decides, not the host: whatever `watchEntry` can build a player
              // for (YouTube embed, Twitch channel/VOD) goes into the queue.
              if(url && watchEntry(item)) items.push(item);
            }
          }
          const skipNotice=siteGroupSkipNotice(skippedPinned, skippedEssential);
          // VQ-1.31: the row's bug in one line. An empty queue with a count is NOT "the group has no videos" -- it is a
          // group whose videos are all pinned, and saying so is the whole point of counting them.
          if(!items.length) {
            // One sentence, so the owner is told what was skipped AND where the switch is. The counted half is built
            // above; this half is a fixed `t()` string, which is what makes it translatable.
            // No quotation marks in the sentence, deliberately: this file's `t()` strings are double-quoted literals and
            // the settings-language guard reads them as such, so the setting is named plainly instead of quoted.
            if(skipNotice) return skipNotice + ' · ' + t("Pinned tabs are skipped: include them in Video settings");
            return t("No videos in this group");
          }
          // A press that queued some and left some behind says both, once.
          if(skipNotice) try { notifyQueue(skipNotice); } catch (_) {}
          // VQ-4.9 (folded into VQ-4b.3): a queue that is already running must not make this button refuse. The group
          // is APPENDED to it, so nothing that is playing is interrupted; `start` is only for the no-queue case, where
          // it replaces nothing. This is the same owner complaint as the disappearing button, one costume further on.
          if (watchQueue.state?.().length) {
            const result = watchQueue.add?.(items, { where: 'end' });
            if (result && result.added > 0) return "";
            if (result && result.added === 0) return t("No videos in this group");
          }
          // VQ-1.14: the group's own label is the queue's name when it is saved.
          return watchQueue.start(items, { source: { group: label || '' } }) ? "" : t("Player unavailable");
        }
        // "Play YouTube group" / "Play Twitch group": the header's own provider, named.
        function siteGroupPlayTitle(provider) {
          // VQ-4.9: with a queue running, the press adds to it rather than replacing it, and the title says so before
          // it is pressed — a button whose label promises something it will not do is the same fault as a missing one.
          const running = !!watchQueue.state?.().length;
          if (running) return t("Add this group to the queue");
          return provider?.key === "twitch" ? t("Play Twitch group") : t("Play YouTube group");
        }
        // VQ-4b.1: the button is PERMANENT while the group's provider is one we host.
        //
        // It used to be deleted whenever `siteGroupHasVideos()` was false at that instant — a tab mid-navigation, an
        // ad-only page, a sleeping tab whose lazy URL had not resolved — and nothing ever brought it back, because a
        // header that is already built was never decorated again (the section observer watched added nodes only). That
        // is the owner's "the play button can sometimes disappear … it should always be there". Removal is now only for
        // a group we cannot play at all (no provider), and an empty group gets a marked, explained button instead.
        function siteGroupEmptyTitle() { return t("No video in this group yet"); }
        function decorateSiteHeader(h) {
          if(disposed || !enabled() || !h.matches?.(siteHeader)) return;
          const old=h.querySelector(".zvp-site-play");
          const provider=siteGroupProvider(h);
          if(!provider) { old?.remove(); return; }
          const hasVideos=siteGroupHasVideos(h);
          if(old) {
            // One button per header, and it only ever changes what it SAYS: never removed while a provider is known.
            const want=hasVideos ? siteGroupPlayTitle(provider) : siteGroupEmptyTitle();
            if(old.title!==want) { old.title=want; old.setAttribute("aria-label",want); }
            if(hasVideos) { if ("empty" in old.dataset) delete old.dataset.empty; }
            else if (old.dataset.empty !== "true") old.dataset.empty="true";
            // VQ-4b.2: `aria-disabled`, never `disabled` — the button must stay focusable and pressable, because the
            // press is what explains itself (VQ-4.2) and `disabled` would also swallow the hover title.
            const disabled = hasVideos ? "false" : "true";
            if (old.getAttribute("aria-disabled") !== disabled) old.setAttribute("aria-disabled", disabled);
            if (old.disabled) old.disabled = false;
            return;
          }
          const button=document.createElement("button"); button.type="button"; button.className="zvp-site-play";
          button.dataset.provider=provider.key;
          button.textContent="▶";
          button.title = hasVideos ? siteGroupPlayTitle(provider) : siteGroupEmptyTitle();
          button.setAttribute("aria-label",button.title);
          if (!hasVideos) button.dataset.empty = "true";
          button.setAttribute("aria-disabled", hasVideos ? "false" : "true");
          for(const type of ["mousedown","pointerdown","dblclick","auxclick"]) button.addEventListener(type,e=>e.stopPropagation());
          button.addEventListener("click",e=>{
            e.stopPropagation();
            const previousSession = typeof watchSession === 'number' ? watchSession : null;
            const refusal = playSiteGroup(h);
            if (!refusal && previousSession !== null && watchSession !== previousSession && typeof queueGrantSession === 'function') queueGrantSession(e);
            // Never write the refusal over the label: the next press has to look pressable.
            // VQ-4b.2: and "normal" is the same function decoration used, so an empty group never ends up promising
            // "Play YouTube group" after showing why it cannot.
            const normal = siteGroupHasVideos(h) ? siteGroupPlayTitle(siteGroupProvider(h) || provider) : siteGroupEmptyTitle();
            button.title = refusal || normal;
            button.setAttribute("aria-label", button.title);
            if (refusal) {
              clearTimeout(button._zvpTitleTimer);
              button._zvpTitleTimer = setTimeout(() => {
                button.title = normal;
                button.setAttribute("aria-label", button.title);
              }, 2500);
            }
          });
          h.append(button);
        }
        function forgetSiteSection(section, observer) {
          observer.disconnect(); section.querySelectorAll(".zvp-site-play").forEach(b=>b.remove());
          groupObservers.delete(section);
        }
        function clearSiteGroups() {
          for(const [section,observer] of groupObservers) forgetSiteSection(section,observer);
        }
        function syncSiteGroups() {
          if(disposed || !enabled()) { clearSiteGroups(); return; }
          for(const [section,observer] of groupObservers) if(!section.isConnected) forgetSiteSection(section,observer);
          for(const section of document.querySelectorAll(siteSection)) {
            if(groupObservers.has(section)) continue;
            section.querySelectorAll(":scope > " + siteHeader).forEach(decorateSiteHeader);
            const observer=new MutationObserver(records=>{
              // Collapse a delivery before querying headers: a restore can flip many tabs at once.
              const affected = new Set(), owners = new Set();
              for(const rec of records) {
                for(const el of rec.addedNodes) affected.add(el);
                // VQ-4b.1: waking a tab is an attribute change, not a new node.
                if (rec.type === "attributes") owners.add(rec.target?.parentElement ?? rec.target);
              }
              if (owners.size) {
                for (const el of section.querySelectorAll(":scope > " + siteHeader)) {
                  if (owners.has(section) || owners.has(el.parentElement)) affected.add(el);
                }
              }
              for (const el of affected) decorateSiteHeader(el);
            });
            observer.observe(section,{childList:true,subtree:true,attributes:true,
              attributeFilter:["pending","discarded","zen-dormant"]});
            observer.observed = { childList:true, subtree:true, attributes:true,
              attributeFilter:["pending","discarded","zen-dormant"] };
            groupObservers.set(section,observer);
          }
        }
        // The look is one attribute; every size lives in the stylesheet. Written only when it differs, and only on the
        // two cards that exist (the queue card applies it again whenever it is built).
        let videoAutoCompact = false;
        function videoCompactMode() {
          try {
            if (Services.prefs.getBoolPref(COMPACT_STYLE_PREF, false)) return 'always';
            if (Services.prefs.getBoolPref(COMPACT_AUTO_PREF, false)) return 'auto';
          } catch (_) {}
          return 'off';
        }
        function applyCompactStyle() {
          const mode = videoCompactMode();
          const next = mode === 'always' || (mode === 'auto' && videoAutoCompact) ? 'true' : 'false';
          for (const card of [box, watchCard]) {
            if (card?.getAttribute && card.getAttribute('data-zvp-compact') !== next) card.setAttribute('data-zvp-compact', next);
          }
        }
        const onCompactStylePref = () => {
          if (disposed) return;
          applyCompactStyle();
          globalThis.__zentralSpace?.request();
        };
        // The card the sidebar shows now (the queue card once there is a queue), without its playlist block: the list
        // grows with its content, so the size the arbiter plans with leaves it out and does not depend on it.
        const VIDEO_SAVING_PREVIEW_PX = 30, VIDEO_SAVING_QUEUE_PX = 44;
        function videoSpaceCard() {
          const live = (node) => (node?.isConnected && !node.hidden ? node : null);
          return live(watchCard) || live(box);
        }
        const spaceOff = globalThis.__zentralSpace?.register({
          id: 'video',
          rank: 4,
          group: null,
          present: () => {
            const card = videoSpaceCard();
            return !disposed && !!card && !card.hasAttribute('data-enlarged') && !card.hasAttribute('data-enlarged-fullscreen');
          },
          mode: videoCompactMode,
          sizes: () => {
            const card = videoSpaceCard();
            const rect = card?.getBoundingClientRect?.();
            const list = card?.querySelector?.('.zvp-queue-details');
            const listPx = list && !list.hidden ? (list.getBoundingClientRect?.().height || 0) : 0;
            const occupied = Math.max(0, Math.round((rect?.height || 0) - listPx));
            const saving = card === watchCard ? VIDEO_SAVING_QUEUE_PX : VIDEO_SAVING_PREVIEW_PX;
            const compactNow = card?.getAttribute?.('data-zvp-compact') === 'true';
            return {
              normal: occupied + (compactNow ? saving : 0),
              compact: Math.max(24, occupied - (compactNow ? 0 : saving)),
              own: occupied,
            };
          },
          apply: (flag) => { videoAutoCompact = flag === true; applyCompactStyle(); },
        });
        const onPref = () => {
          syncSiteGroups();
          if (enabled()) { start(); if (!watchCard) queueRememberSchedule(); }
          else { closeWatch({preserveRemembered:true}); if (typeof queueChatClose === 'function') queueChatClose(); stop(); }
          syncCompactVisibility();
          injectSetting();
        };
        const onExperimentalPref = () => {
          stop();
          methodState.actor = "waiting";
          if (enabled()) start();
          injectSetting();
        };
        // Player documents create their media asynchronously (sometimes muted). Bypass
        // negative discovery cache during startup, without polling an idle Notes sheet.
        const playerRetries = new Set();
        let hadManagedPlayer = false;
        const syncPlayer = lease => {
          const wasManaged = hadManagedPlayer; hadManagedPlayer = !!lease;
          for (const timer of playerRetries) clearTimeout(timer);
          playerRetries.clear();
          if (!enabled()) return;
          if (!lease) { if (wasManaged) queueDiscovery(); return; }
          const browser = lease.browser;
          queueDiscovery(browser);
          for (const delay of [1500, 5000, 12000]) {
            const timer = setTimeout(() => {
              playerRetries.delete(timer);
              if (browser.isConnected && !sources.some(s => s.browser === browser && s.data.kind === "video"))
                queueDiscovery(browser);
            }, delay);
            playerRetries.add(timer);
          }
        };
        const onTab = (event) => {
          if (liveBridgeEnabled() && event.type === "TabSelect") {
            visibilityCheckAt = 0;
            if (
              current &&
              !sourceCertainlyHidden(current) &&
              ["frame-native", "native"].includes(previewMode) &&
              Services.prefs.getBoolPref(KEEP_VISIBLE_PREF, true)
            )
              resetRendering();
          }
          wakePaint();
          const tab = event.target;
          if (
            event.type === "TabAttrModified" &&
            tab !== gBrowser.selectedTab &&
            !tab?.soundPlaying
          )
            return;
          if (event.type === "TabClose") {
            // Before the cache entry goes: the closing tab may be the video the owner wants to
            // keep. This is the owner's "continue in video", the automatic half.
            try { offerClosingVideo(tab); } catch (_) {}
            discoveryCache.delete(tab?.linkedBrowser);
          }
          queueDiscovery(tab?.linkedBrowser);
        };

        const onRenderPref = async () => {
          unavailableBySource.clear();
          rendererRetryCounts.clear();
          resetRendering();
          visibilityCheckAt = 0;
          visibilitySourceKey = "";
          sourceVisibilityBlocked = false;
          clearInterval(sourceVisibilityTimer);
          sourceVisibilityTimer = null;
          restartVisibilityTimer();
          injectSetting();
          const generation = previewGeneration;
          try {
            await refreshRendererSource(current, generation);
          } catch (error) {
            if (generation === previewGeneration)
              previewTransitionReason = String(error).slice(0, 180);
          }
          if (disposed || generation !== previewGeneration) return;
          refreshCard();
          if (enabled()) {
            if (!scanTimer) start();
            else if (current) paint();
          }
        };
        const onPauseCompactPref = () => {
          syncCompactVisibility();
          injectSetting();
        };
        const onCaptureRatePref = () => {
          nextStillCapture = 0;
          updatePaintTimer();
          injectSetting();
          if (enabled() && WORKING_MODES.includes(previewMode)) paint();
        };
        const onDiscoveryPref = () => {
          discoveryLocks.clear();
          discoveryCache.clear();
          discoveryWinner = null;
          ++scanGeneration; // Ignore results of an old automatic probe.
          sources = [];
          setCurrentVideoSource(null);
          resetRendering();
          refreshCard();
          if (enabled()) scan(true);
        };
        // Changes from import and the independent settings manager must also
        // update cached dimensions/state and the original video settings menu.
        // Coalesce a bulk import into one refresh, without polling.
        let videoSettingFromMenu = false;
        const videoSettingsBranch = "zen.workspace.zentral.video_preview.";
        const directlyObservedVideoPrefs = new Set([
          QUEUE_AUTOPLAY_OWNED_PREF,
          PREF,
          EXPERIMENTAL_DISABLED_PREF,
          PAUSE_COMPACT_PREF,
          CAPTURE_RATE_PREF,
          RENDER_PREF,
          DISCOVERY_PREF,
        ]);
        const changedVideoPrefs = new Set();
        let videoSettingsQueued = false;
        const onVideoSetting = (_subject, _topic, key) => {
          if (
            disposed ||
            videoSettingFromMenu ||
            directlyObservedVideoPrefs.has(key)
          )
            return;
          changedVideoPrefs.add(key);
          if (videoSettingsQueued) return;
          videoSettingsQueued = true;
          queueMicrotask(() => {
            videoSettingsQueued = false;
            if (disposed) {
              changedVideoPrefs.clear();
              return;
            }
            const changes = new Set(changedVideoPrefs);
            changedVideoPrefs.clear();
            if ((changes.has("zen.workspace.zentral.video_preview.queue_autoplay_permission") || changes.has("zen.workspace.zentral.video_preview.queue_autoplay_youtube")) && typeof queueSyncAutoplayPermission === 'function') queueSyncAutoplayPermission();
            if (changes.has("zen.workspace.zentral.video_preview.embed_sidebar_zoom") || changes.has("zen.workspace.zentral.video_preview.embed_big_zoom")) {
              if (watchBrowser) applyQueueZoom(watchBrowser);
            }
            if ((changes.has("zen.workspace.zentral.video_preview.chat_full_zoom") ||
                 changes.has("zen.workspace.zentral.video_preview.chat_big_full_zoom") ||
                 changes.has("zen.workspace.zentral.video_preview.chat_fullscreen_full_zoom")) && queueChatSurface) {
              const mode = watchCard?.hasAttribute('data-enlarged-fullscreen') ? 'fullscreen' :
                watchCard?.hasAttribute('data-enlarged') ? 'big' : watchCard ? 'sidebar' : 'detached';
              queueApplyChatFullZoom(queueChatSurface, mode);
            }
            if (changes.has("zen.workspace.zentral.video_preview.chat_text_zoom") && queueChatSurface)
              queueApplyChatTextZoom(queueChatSurface);
            if (changes.has(QUEUE_REMEMBER_PREF)) {
              // A disabled save may already have marked this list seen. Save the current queue once on re-enable,
              // including a poster with no clock poll; disabling does not write or clear the existing preference.
              queueRememberSeen = '';
              if (queueRememberOn()) queueRememberTouch();
            }
            heightPx = Math.max(0, Math.min(800, readInt(HEIGHT_PREF, 0)));
            radiusPx = Math.max(0, Math.min(24, readInt(RADIUS_PREF, 0)));
            widthPercent = Math.max(
              35,
              Math.min(100, readInt(WIDTH_PREF, 100)),
            );
            videoHidden = Services.prefs.getBoolPref(VIDEO_HIDDEN_PREF, false);
            cardCompact = Services.prefs.getBoolPref(COMPACT_STATE_PREF, false);
            if (
              changes.has(STRICT_MODE_PREF) ||
              (changes.has(KEEP_VISIBLE_PREF) && liveBridgeEnabled())
            ) {
              visibilityCheckAt = 0;
              resetRendering();
            }
            if (POWER_PREFS.some((pref) => changes.has(pref)))
              applyPowerSettings();
            if (changes.has(KEEP_VISIBLE_PREF)) restartVisibilityTimer();
            if (scanTimer && changes.has(SCAN_INTERVAL_PREF))
              restartDiscoveryTimer();
            if (
              changes.has(CAPTION_POLL_PREF) ||
              changes.has(CAPTIONS_PREF) ||
              changes.has(
                "zen.workspace.zentral.video_preview.captions_visible",
              )
            )
              restartCaptionTimer();
            if (
              changes.has(CANVAS_STREAM_WIDTH_PREF) ||
              changes.has(CANVAS_STREAM_FPS_PREF)
            )
              resetRendering();
            if (changes.has(PIN_BUTTON_PREF) && !featureOn(PIN_BUTTON_PREF))
              pinnedSource = null;
            if (changes.has(ADAPTIVE_DETAIL_PREF))
              adaptiveWidth = slowCaptures = fastCaptures = 0;
            if (
              changes.has(CAPTURE_WIDTH_PREF) ||
              changes.has(DISPLAY_CAP_PREF) ||
              changes.has(FRAME_AWARE_PREF)
            )
              nextStillCapture = 0;
            if (
              changes.has(CAPTIONS_PREF) ||
              changes.has(CAPTION_EVENTS_PREF) ||
              changes.has(
                "zen.workspace.zentral.video_preview.captions_visible",
              )
            ) {
              clearCaptionWatch();
              if (featureOn(CAPTIONS_PREF)) refreshCaption();
              else setCaption("");
            }
            if (
              changes.has(AUTO_SHOW_PREF) &&
              !autoShowVideo() &&
              previewAutoSelected
            ) {
              setCurrentVideoSource(null);
              previewAutoSelected = false;
              resetRendering();
            }
            fitPicture();
            refreshCard();
            updatePaintTimer();
            injectSetting();
            if (
              enabled() &&
              [
                HIDE_DUPLICATES_PREF,
                REQUIRE_AUDIO_PREF,
                AUTO_SHOW_PREF,
                AUDIO_CACHE_PREF,
              ].some((pref) => changes.has(pref))
            )
              scan(true);
          });
        };
        const onLanguageChange = () => {
          box?._translateTools?.();
          for(const section of groupObservers.keys()) for(const b of section.querySelectorAll(".zvp-site-play")) {
            b.title=t("Play YouTube group"); b.setAttribute("aria-label",b.title);
          }
          const ui = watchCard?._controls;
          if (ui) {
            watchCard.setAttribute("aria-label", t("Watch queue"));
            ui.summary.textContent = t("Playlist");   // a native disclosure needs a word
            watchControls(); // updates edit labels and the select aria-label for the current mode
          }
          if (box) refreshCard();
        };
        window.addEventListener("zentral-language-change",onLanguageChange);
        Services.prefs.addObserver(videoSettingsBranch, onVideoSetting);
        Services.prefs.addObserver(
          EXPERIMENTAL_DISABLED_PREF,
          onExperimentalPref,
        );
        Services.prefs.addObserver(PAUSE_COMPACT_PREF, onPauseCompactPref);
        Services.prefs.addObserver(CAPTURE_RATE_PREF, onCaptureRatePref);
        Services.prefs.addObserver(RENDER_PREF, onRenderPref);
        Services.prefs.addObserver(DISCOVERY_PREF, onDiscoveryPref);
        Services.prefs.addObserver(PREF, onPref);
        Services.prefs.addObserver('zen.workspace.zentral.boost.game_mode', onGameQuality);
        Services.prefs.addObserver('zen.workspace.zentral.video_preview.queue_youtube_controls', onControlsPref);
        Services.prefs.addObserver('zen.workspace.zentral.video_preview.dearrow', onDeArrowPref);
        Services.prefs.addObserver('zen.workspace.zentral.video_preview.queue_lists', onListsPref);
        Services.prefs.addObserver(COMPACT_STYLE_PREF, onCompactStylePref);
        Services.prefs.addObserver(COMPACT_AUTO_PREF, onCompactStylePref);
        for (const type of [
          "TabOpen",
          "TabClose",
          "TabSelect",
          "TabAttrModified",
        ])
          gBrowser.tabContainer.addEventListener(type, onTab);
        // OWN SURFACE COORDINATION. The queue and the preview both draw into this card, so
        // exactly one may hold it: a live preview receiver is stopped when the queue takes the
        // lease (through the public hook above), and the queue's browser is clipped while the
        // preview keeps the lease.
        function syncWatchSurface(lease) {
          if (!watchCard) return;
          const previewOwns = !!lease && lease.owner !== 'queue';
          if (previewOwns) watchCard.setAttribute('data-foreign-player','true');
          else watchCard.removeAttribute('data-foreign-player');
          // The inverse case: the queue holds the lease while the preview's card is still
          // drawing a clone of its own. That was the second player on screen ("2 on one
          // screen"). One picture: whoever does not own the lease yields, and the lease
          // itself is never touched.
          try {
            if (box) {
              // `watchAudioOnly` is read here, not captured: audio only draws no queue picture,
              // so the preview card is the ONLY picture and must not collapse to its header.
              const ours = lease?.owner === 'queue' && !watchAudioOnly;
              const was = box.hasAttribute('data-yielded-to-queue');
              if (ours) box.setAttribute('data-yielded-to-queue','true');
              else box.removeAttribute('data-yielded-to-queue');
              // Read by the CSS rule above: while the queue is audio-only the preview card is
              // the only picture, so it must not be collapsed even if the flag is stale.
              if (lease?.owner === 'queue' && watchAudioOnly) box.setAttribute('data-queue-audio-only','true');
              else box.removeAttribute('data-queue-audio-only');
              // The panel's host has just changed visibility; keep the invariant.
              try { syncPlaylistSurface(); } catch (_) {}
              // The card's own ±10 s strips are 22%-wide invisible hit zones: while the queue
              // owns the picture they must be hidden, not merely covered by CSS. Re-arrange
              // the moment the slot changes hands, not on the next unrelated refresh.
              if (was !== ours) refreshCard();
            }
          } catch (_) {}
        }
        // VQ-1.17: tell the other windows when this one starts playing, and go quiet when they do. Registered only when
        // the pref allows it: off means no listener at all, which is the same "two windows, two players" behaviour this
        // had before, with nothing left running to pretend otherwise.
        try {
          if (singleWindowPlayback()) Services.obs.addObserver(queueOtherWindowObserver, QUEUE_PLAYBACK_TOPIC);
        } catch (_) {}
        const unsubscribePlayer = window.ZentralMediaPlayer?.subscribe(lease => {
          syncPlayer(lease);
          syncWatchSurface(lease);
        });
        // Also apply it to the lease that was already live when the card mounted.
        try { if (watchCard) syncWatchSurface(window.ZentralMediaPlayer?.current || null); } catch (_) {}
        // The chat popover is not inside the sidebar, so it must be told when compact mode shows or hides the sidebar.
        let chatCompactSettleTimer = null;
        const syncChatForCompact = () => {
          if (!queueChatSurface) return;
          try { queueChatSync(true); } catch (_) {}
          clearTimeout(chatCompactSettleTimer);
          // Once more after Zen's reveal/hide transition has settled.
          chatCompactSettleTimer = setTimeout(() => {
            chatCompactSettleTimer = null;
            if (queueChatSurface) { try { queueChatSync(true); } catch (_) {} }
          }, 400);
        };
        const compactObserver = new MutationObserver(() => {
          syncCompactVisibility();
          syncChatForCompact();
          // Compact mode narrows the sidebar, which makes the viewport narrower too.
          try { queueBigClamp(); } catch (_) {}
        });
        compactObserver.observe(document.documentElement, {
          attributes: true,
          attributeFilter: [
            "zen-compact-mode",
            "zen-sidebar-hidden",
            "zen-sidebar-expanded",
            "zen-compact-sidebar-visible",
          ],
        });
        const chatToolbox = document.getElementById("navigator-toolbox");
        const chatToolboxObserver = chatToolbox ? new MutationObserver(syncChatForCompact) : null;
        try {
          chatToolboxObserver?.observe(chatToolbox, {
            attributes: true,
            attributeFilter: ["zen-has-hover", "zen-user-show", "flash-popup", "has-popup-menu", "zen-sidebar-hidden"],
          });
        } catch (_) {}
        // Capture sees every transition inside the sidebar (tab hovers, buttons); only the toolbox's own reveal/hide
        // moves matter, so everything else returns before doing any work.
        const onChatToolboxTransition = (event) => {
          if (event.target === chatToolbox && /^(opacity|transform|margin|translate|visibility|width|left|right)/.test(event.propertyName || '')) syncChatForCompact();
        };
        chatToolbox?.addEventListener("transitionend", onChatToolboxTransition, true);
        const compactTabs = gBrowser.tabContainer;
        const onCompactEnter = () => {
          compactHovering = true;
          compactHiddenSince = 0;
          syncCompactVisibility();
          syncChatForCompact();
        };
        const onCompactLeave = () => {
          compactHovering = false;
          compactHiddenSince = Date.now();
          syncChatForCompact();
          clearTimeout(compactCheckTimer);
          compactCheckTimer = setTimeout(
            () => syncCompactVisibility(true),
            350,
          );
        };
        compactTabs.addEventListener("pointerenter", onCompactEnter);
        compactTabs.addEventListener("pointerleave", onCompactLeave);
        let visibilityWakeFrame = null;
        let visibilityWakeResizeFrame = null;
        let lastVisibilityWakeSize = null;
        const runVisibilityWake = () => {
          visibilityWakeFrame = null;
          if (disposed || !enabled() || compactPaused || !current) return;
          suspendHiddenReceiver();
          wakePaint();
        };
        const runResizeVisibilityWake = () => {
          visibilityWakeResizeFrame = null;
          if (disposed || !enabled() || compactPaused || !current) return;
          const target = box || watchCard;
          let size = null;
          try {
            const rect = target?.getBoundingClientRect?.();
            if (rect) size = { width: Math.round(rect.width), height: Math.round(rect.height) };
          } catch (_) {}
          if (size && lastVisibilityWakeSize &&
              size.width === lastVisibilityWakeSize.width &&
              size.height === lastVisibilityWakeSize.height)
            return;
          lastVisibilityWakeSize = size;
          mount();
          runVisibilityWake();
        };
        const onVisibilityWake = (event) => {
          // The enlarged controller coalesces window geometry and owns its final
          // refresh; avoid a second mount/visibility/capture pass per resize event.
          // THE QUEUE'S BIG WINDOW IS THE SAME CASE, and it was the one missing (owner, round
          // 10: "resizing window with it on is very laggy" -- resizing the embed itself was
          // fine). A resize while the embed's window is open ran `mount()` + a visibility check
          // + `wakePaint()` for every event of a window drag, i.e. the capture pipeline woke up
          // for a picture the viewer was in the middle of resizing. The window's own placement
          // is one coalesced frame (`queueBigClamp`), and that is all a resize needs there.
          if (event?.type === "resize" &&
              (box?.hasAttribute("data-enlarged") ||
                watchCard?.hasAttribute("data-enlarged")))
            return;
          // While the window manager itself is resizing that window, the geometry is not ours
          // to re-derive either: the settled pass at the end of the gesture is.
          if (event?.type === "resize" && watchCard?.hasAttribute("data-window-resizing"))
            return;
          if (event?.type === "resize") {
            if (visibilityWakeResizeFrame === null)
              visibilityWakeResizeFrame = window.requestAnimationFrame(runResizeVisibilityWake);
            return;
          }
          if (visibilityWakeResizeFrame !== null) {
            window.cancelAnimationFrame(visibilityWakeResizeFrame);
            visibilityWakeResizeFrame = null;
          }
          if (event?.type === "zentral-video-enlarge-return")
            syncCompactVisibility();
          if (event?.type === "scroll") {
            if (
              disposed ||
              !enabled() ||
              compactPaused ||
              !current ||
              videoHidden
            )
              return;
            if (visibilityWakeFrame === null)
              visibilityWakeFrame =
                window.requestAnimationFrame(runVisibilityWake);
            return;
          }
          if (visibilityWakeFrame !== null)
            window.cancelAnimationFrame(visibilityWakeFrame);
          visibilityWakeFrame = null;
          mount();
          runVisibilityWake();
        };
        // The big card is a window in the viewport, so it follows the viewport -- including a
        // compact-mode squeeze, which arrives as the same attribute change the observer above
        // already watches. Both are coalesced into one frame.
        const onBigViewportChange = () => { try { queueBigClamp(); } catch (_) {} };
        window.addEventListener("sizemodechange", onBigViewportChange);
        window.addEventListener("resize", onBigViewportChange);
        window.addEventListener("sizemodechange", onVisibilityWake);
        window.addEventListener("resize", onVisibilityWake);
        window.addEventListener(
          "zentral-video-enlarge-return",
          onVisibilityWake,
        );
        document.addEventListener("visibilitychange", onVisibilityWake);
        window.addEventListener("scroll", onVisibilityWake, true);
        function destroy() {
          if (disposed) return;
          // Finish an in-flight gesture before removing its one feature-owned window listener set.
          queueBigDragEnd();
          for (const off of queueBigCleanups.splice(0)) { try { off(); } catch (_) {} }
          queueBigDragEndInstalled = false;
          // VQ-4.5: the shortcut listener is window-level and reads a pref, so it must not outlive this instance.
          for (const off of shortcutCleanups.splice(0)) { try { off(); } catch (_) {} }
          clearSiteGroups(); window.removeEventListener("ZenWorkspacesUIUpdate",syncSiteGroups);
          // Module/window teardown is not the owner's explicit queue close.
          closeWatch({preserveRemembered:true});
          if (typeof queueChatClose === 'function') queueChatClose();
          tabPlay?.destroy();
          playQueue?.destroy();
          // OW-113: never leave a stale source tab published after this window's preview is gone. Only delete the
          // property if it is still OUR getter — a newer instance may have replaced it.
          if (sourceTabGetterInstalled) {
            try {
              const descriptor = Object.getOwnPropertyDescriptor(
                window,
                "__zentralVideoSourceTab",
              );
              if (descriptor?.get === sourceTabGetter)
                delete window.__zentralVideoSourceTab;
            } catch (_) {}
            sourceTabGetterInstalled = false;
          }
          try {
            unsubscribePerformance?.();
          } catch (_) {}
          cancelResize(true);
          disposed = true;
          if (visibilityWakeFrame !== null)
            window.cancelAnimationFrame(visibilityWakeFrame);
          visibilityWakeFrame = null;
          if (visibilityWakeResizeFrame !== null)
            window.cancelAnimationFrame(visibilityWakeResizeFrame);
          visibilityWakeResizeFrame = null;
          lastVisibilityWakeSize = null;
          changedVideoPrefs.clear();
          window.removeEventListener("zentral-language-change",onLanguageChange);
          try { Services.obs.removeObserver(queueOtherWindowObserver, QUEUE_PLAYBACK_TOPIC); } catch (_) {}
          Services.prefs.removeObserver(videoSettingsBranch, onVideoSetting);
          compactObserver.disconnect();
          chatToolboxObserver?.disconnect();
          chatToolbox?.removeEventListener("transitionend", onChatToolboxTransition, true);
          clearTimeout(chatCompactSettleTimer);
          chatCompactSettleTimer = null;
          pictureObserver?.disconnect();
          pictureObserver = null;
          visibilityObserver?.disconnect();
          visibilityObserver = null;
          window.removeEventListener("sizemodechange", onVisibilityWake);
          window.removeEventListener("resize", onVisibilityWake);
          window.removeEventListener("resize", onBigViewportChange);
          window.removeEventListener("sizemodechange", onBigViewportChange);
          if (queueBigClampTick !== null) { try { window.cancelAnimationFrame(queueBigClampTick); } catch (_) {} queueBigClampTick = null; }
          window.removeEventListener(
            "zentral-video-enlarge-return",
            onVisibilityWake,
          );
          document.removeEventListener("visibilitychange", onVisibilityWake);
          window.removeEventListener("scroll", onVisibilityWake, true);
          compactTabs.removeEventListener("pointerenter", onCompactEnter);
          compactTabs.removeEventListener("pointerleave", onCompactLeave);
          clearTimeout(compactCheckTimer);
          compactCheckTimer = null;
          if (queueRememberTimer !== null) { try { clearTimeout(queueRememberTimer); } catch (_) {} queueRememberTimer = null; }
          stop();
          Services.prefs.removeObserver(PREF, onPref);
          Services.prefs.removeObserver('zen.workspace.zentral.boost.game_mode', onGameQuality);
          Services.prefs.removeObserver('zen.workspace.zentral.video_preview.queue_youtube_controls', onControlsPref);
          Services.prefs.removeObserver('zen.workspace.zentral.video_preview.dearrow', onDeArrowPref);
          Services.prefs.removeObserver('zen.workspace.zentral.video_preview.queue_lists', onListsPref);
          if (queueAutoTimer !== null) { clearTimeout(queueAutoTimer); queueAutoTimer = null; }
          Services.prefs.removeObserver(COMPACT_STYLE_PREF, onCompactStylePref);
          Services.prefs.removeObserver(COMPACT_AUTO_PREF, onCompactStylePref);
          try { spaceOff?.(); } catch (_) {}
          Services.prefs.removeObserver(
            EXPERIMENTAL_DISABLED_PREF,
            onExperimentalPref,
          );
          Services.prefs.removeObserver(PAUSE_COMPACT_PREF, onPauseCompactPref);
          Services.prefs.removeObserver(CAPTURE_RATE_PREF, onCaptureRatePref);
          Services.prefs.removeObserver(RENDER_PREF, onRenderPref);
          Services.prefs.removeObserver(DISCOVERY_PREF, onDiscoveryPref);
          for (const type of [
            "TabOpen",
            "TabClose",
            "TabSelect",
            "TabAttrModified",
          ])
            gBrowser.tabContainer.removeEventListener(type, onTab);
          unsubscribePlayer?.();
          for (const timer of playerRetries) clearTimeout(timer);
          playerRetries.clear();
          window.removeEventListener("unload", destroy);
          settingsHookCleanup?.();
          settingsHookCleanup = null;
          const category = document.getElementById("zs-tab-btn-video-cloning");
          category?.parentElement?.removeEventListener(
            "click",
            settingsCategoryGuard,
            true,
          );
          category?.remove();
          document.getElementById("zs-panel-video-cloning")?.remove();
          // Video controls can live in shared Appearance/Layout sections now.
          // Remove only video-owned nodes, leaving those shared pages intact.
          for (const node of document.querySelectorAll(
            "#zentral-settings-modal [data-video-settings], #zentral-settings-modal [data-video-settings-owned]",
          ))
            node.remove();
          for (const id of [
            "video-playback",
            "video-sources",
            "video-appearance",
            "video-performance",
            "video-experiments",
          ]) {
            document.getElementById("zs-panel-organized-" + id)?.remove();
            document.getElementById("zs-tab-btn-organized-" + id)?.remove();
          }
          document.getElementById("zs-tab-btn-extension-video-dev")?.remove();
          document.getElementById("zs-panel-extension-video-dev")?.remove();
          delete window.ZentralVideoPreview;
        }
        // A seam for the suites: the capture-rate rules are the part a test can own without a real video element.
        if (window.__zentralVideoTestSeam) {
          Object.assign(window.__zentralVideoTestSeam, {
            CAPTURE_RATES: [...CAPTURE_RATES],
            canonicalMediaKey,
            explainEntry,
            ENTRY_REASONS,
            summariseSkips,
            insertQueueEntries,
            planQueueAdd,
            queueAddNotice,
            queueNoteTitle,
            keepQueueForUndo,
            undoQueueStart,
            startSecondsFrom,
            playlistLinkNote,
            pushHistory,
            popHistory,
            acceptQueueItems,
            captureRateTenths,
            captureIntervalMs,
            captureRateDescription,
            captureWidth,
            // OW-113: let a suite drive the very state the controllers write (`deps.current = source`).
            setVideoSource: (source) => {
              setCurrentVideoSource(source || null);
            },
            RENDER_MODES: [...RENDER_MODES],
            LIVE_MODES: [...LIVE_MODES],
            renderCandidates,
            methodName,
            healthIntervalMs,
            visibilityIntervalMs,
          });
        }
        // §10.5: the decision half of "Play this tab in Video". Loaded on demand and OPTIONAL: with the file missing the
        // menu row is shown greyed with a reason instead of the module failing to start.
        let tabPlayApi = window.ZentralVideoTabPlay || null;
        if (!tabPlayApi) {
          try {
            window.ZentralModuleLoader.load("additional/video/ZentralVideoTabPlay.js", { owner: "video", optional: true });
            tabPlayApi = window.ZentralModuleLoader.create("video/ZentralVideoTabPlay") || window.ZentralVideoTabPlay || null;
          } catch (error) { tabPlayApi = window.ZentralVideoTabPlay || null; }
        }
        // VQ-4.5: SEND THE ACTIVE TAB, WITHOUT DISCOVERY.
        //
        // The tab menu item and the card's ↪ both needed a source the card had already found, so "send what I am looking
        // at" worked only when discovery happened to have scanned it. This path reads `gBrowser.selectedTab` and nothing
        // else: the address comes from `tabPlayUrl` (session data for a sleeping tab, so nothing is woken), the entry from
        // `watchEntry`, and the play position from the same actor read `continueHere` uses -- tried and abandoned in
        // silence when the page does not answer, because a position is a nicety and the queue entry is the request.
        //
        // `whyNoHandoff` is deliberately NOT used here: it judges a DISCOVERED source, and a tab nobody probed has none of
        // that data. The tab-shaped rules live in `planActiveTabPlay` instead (address readable, address playable).
        async function sendActiveTab(tab = null) {
          const target = tab || window.gBrowser?.selectedTab || null;
          const plan = window.ZentralVideoTabPlay?.planActiveTabPlay?.(target, {
            store: sessionStore(),
            eligible: item => !!watchEntry(item),
            cardFacts: cardHandoffFacts(),
          });
          if (!plan) { notifyQueue(t("The tab-play helper is not available")); return false; }
          if (!plan.ok) { notifyQueue(t(plan.reason)); return false; }
          // A running queue must keep playing: `where:'end'` appends and never restarts. With the card free the entry
          // starts, and the source marker makes it a gesture (the press is the gesture, even when a shortcut stands in).
          if (plan.mode === "add") {
            const result = watchQueue.add?.(plan.items, { where: 'end' }) || { added: 0 };
            if (!result.added) { notifyQueue(t("Player unavailable")); return false; }
            return true;
          }
          // The entry's own start time, from the ORIGINAL tab, when the page will say. Never awaited before the queue
          // starts: a page that never answers would otherwise make the press look dead.
          let startSeconds;
          try {
            const browser = target?.linkedBrowser;
            const live = await Promise.race([
              probe(browser, 'read', { href: tabPlayUrlFor(browser) }),
              new Promise(resolve => setTimeout(() => resolve(null), 1500)),
            ]);
            if (live && Number.isFinite(live.time) && live.time > 0 && !live.live) startSeconds = live.time;
          } catch (_) {}
          const ok = watchQueue.start(plan.items, { source: { tab: String(target?.label || "tab") }, startSeconds });
          if (!ok) notifyQueue(t("Player unavailable"));
          return ok;
        }
        // VQ-4.5: the optional shortcut. Parsed the way the enlarge controller parses the Insta Peek chord, because two
        // matchers with different rules is how a chord works in one place and not another. Empty pref = no listener work
        // beyond one string read per keypress, and no `preventDefault` -- a page keeps its keys.
        function sendShortcutMatches(event, shortcut) {
          const parts = String(shortcut || "").split("+").map(part => part.trim().toUpperCase()).filter(Boolean);
          if (!parts.length) return false;
          const primary = parts.pop();
          if (!primary || primary === "NONE") return false;
          if (event.altKey !== parts.includes("ALT")) return false;
          if (event.ctrlKey !== parts.includes("CTRL")) return false;
          if (event.shiftKey !== parts.includes("SHIFT")) return false;
          if (event.metaKey !== parts.some(part => ["META", "CMD", "WIN"].includes(part))) return false;
          const key = String(event.key || "").toUpperCase();
          const code = String(event.code || "").toUpperCase();
          return key === primary || code === primary || code === "KEY" + primary
            || (primary === "SPACE" && [" ", "SPACEBAR"].includes(key));
        }
        // The listener is installed once, at startup, and reads the pref live: changing the chord in Settings must not need
        // a restart. It never claims a press it does not match, and a refused send says so in the queue's notice line.
        const shortcutCleanups = [];
        (() => {
          const onKey = (event) => {
            if (event.defaultPrevented || event.repeat || event.isComposing) return;
            let shortcut = "";
            try { shortcut = Services.prefs.getStringPref(PREF_QUEUE_SEND_SHORTCUT, ""); } catch (_) { return; }
            if (!sendShortcutMatches(event, shortcut)) return;
            event.preventDefault();
            event.stopPropagation();
            sendActiveTab();
          };
          window.addEventListener("keydown", onKey, true);
          shortcutCleanups.push(() => window.removeEventListener("keydown", onKey, true));
        })();
        // VQ-11.1: context-menu inputs are read only at popup time and go through the same
        // queue add/validation path as drops. A remembered queue is never replaced implicitly.
        function mountQueueContextMenu() {
          const menu = document.getElementById('contentAreaContextMenu');
          if (!menu || document.getElementById('zentral-video-context-add')) return null;
          const sep = document.createElement('menuseparator');
          const add = document.createElement('menuitem'); add.id = 'zentral-video-context-add';
          const next = document.createElement('menuitem'); next.id = 'zentral-video-context-next';
          add.setAttribute('label', t("Add to Zentral queue"));
          next.setAttribute('label', t("Play next in Zentral queue"));
          sep.hidden = add.hidden = next.hidden = true;
          // AUD-12: these are three freshly created empty menu leaves, not player subtrees.
          menu.append(sep, add, next);
          let planned = '';
          const enabledHere = () => {
            try { return Services.prefs.getBoolPref('zen.workspace.zentral.video_preview.queue_context_menu', false); }
            catch (_) { return false; }
          };
          const showing = event => {
            if (event.target !== menu) return;
            planned = '';
            try {
              const context = window.gContextMenu;
              const url = context?.onLink ? context.linkURL : context?.browser?.currentURI?.spec;
              if (enabledHere() && typeof url === 'string' && explainEntry({ url }).ok) planned = url;
            } catch (_) { planned = ''; }
            sep.hidden = add.hidden = next.hidden = !planned;
            add.disabled = next.disabled = false;
          };
          const run = where => {
            const url = planned; planned = '';
            if (!url || !enabledHere()) return;
            // A remembered queue that has not come back yet is restored by `add` itself, and whatever a new list
            // replaces goes into the history, so there is nothing left to refuse.
            watchQueue.add([{ url }], { where });
          };
          const addNow = () => run('end'), playNext = () => run('next');
          menu.addEventListener('popupshowing', showing);
          add.addEventListener('command', addNow); next.addEventListener('command', playNext);
          return { destroy() {
            menu.removeEventListener('popupshowing', showing);
            add.removeEventListener('command', addNow); next.removeEventListener('command', playNext);
            add.remove(); next.remove(); sep.remove();
          } };
        }
        // Alt + middle-click on a YouTube video link toggles it in the queue, without opening a tab. Gecko's own link
        // click handler in the PARENT is wrapped: nothing is added to the page, and nothing runs until a link click.
        // Anything this does not take goes to Gecko unchanged.
        function mountQueueAltMiddleClick() {
          let parent;
          try {
            parent = ChromeUtils.importESModule('resource:///actors/ClickHandlerParent.sys.mjs').ClickHandlerParent.prototype;
          } catch (_) { return null; }
          const original = parent?.contentAreaClick;
          if (typeof original !== 'function') return null;
          let live = true;
          function takes(actor, data) {
            if (data?.button !== 1 || !data.altKey || data.ctrlKey || data.shiftKey || data.metaKey) return false;
            if (!Services.prefs.getBoolPref('zen.workspace.zentral.video_preview.queue_alt_middle_click', false)) return false;
            // Newer Gecko calls a node's window `documentGlobal`; `ownerGlobal` is the older name.
            const top = actor.manager?.browsingContext?.top?.embedderElement;
            if ((top?.documentGlobal ?? top?.ownerGlobal) !== window) return false;
            // A private window's addresses must not end up in the saved queue.
            if (data.isContentWindowPrivate !== false) return false;
            // Only links on YouTube pages: a page can fake a click, so no other site gets to edit the queue.
            if (!/(^|\.)youtube\.com$/.test(String(actor.manager.documentURI?.host || ''))) return false;
            const verdict = explainEntry({ url: data.href });
            if (!verdict.ok) return false;
            // A remembered queue that is not back yet must be, or "already there" cannot be answered.
            if (!watchCard) queueRememberResume();
            const at = watchItems.findIndex(entry => canonicalMediaKey(entry.url) === verdict.key);
            // Nothing added (queue full, player unavailable): the click must still do what it normally does.
            if (at < 0) return watchQueue.add([{ url: data.href, title: data.title || undefined }], { where: 'end' })?.added > 0;
            else if (at === watchIndex && watchBrowser) notifyQueue(t("Not removed: this video is in the player"));
            else queueRemoveEntry(at);
            return true;
          }
          function wrapped(data) {
            let taken = false;
            try { taken = live && takes(this, data); }
            catch (error) { console.warn('[Zentral video] Alt+middle-click', error); }
            if (!taken) return wrapped.next.call(this, data);
          }
          // Each window adds one layer to a process-wide handler. `next` lets a closing window remove its own layer
          // from anywhere in the chain, so nothing of a closed window stays in the path of every link click.
          wrapped.next = original;
          parent.contentAreaClick = wrapped;
          const destroy = () => {
            live = false;
            window.removeEventListener('unload', destroy);
            if (parent.contentAreaClick === wrapped) { parent.contentAreaClick = wrapped.next; return; }
            for (let above = parent.contentAreaClick; above?.next; above = above.next) {
              if (above.next === wrapped) { above.next = wrapped.next; return; }
            }
          };
          window.addEventListener('unload', destroy, { once: true });
          return { destroy };
        }
        const queueAltClick = mountQueueAltMiddleClick();
        if (queueAltClick) shortcutCleanups.push(() => queueAltClick.destroy());
        const queueContextMenu = mountQueueContextMenu();
        if (queueContextMenu) shortcutCleanups.push(() => queueContextMenu.destroy());
        // AUD-12: every node inserted here is a fresh, empty menu element; none holds a browser.
        // One native popup for the card's button, and the same list as a tab context submenu -- which is the way back
        // when the queue is gone and there is no card to press anything on.
        function mountQueueHistoryMenu() {
          const tabMenu = document.getElementById('tabContextMenu');
          const popupSet = document.getElementById('mainPopupSet');
          if (document.getElementById('zentral-video-history')) return null;
          const xul = tag => document.createXULElement ? document.createXULElement(tag) : document.createElement(tag);
          const fill = popup => {
            while (popup.firstChild) popup.firstChild.remove();
            const choices = queueHistoryChoices();
            for (const snapshot of choices) {
              const row = xul('menuitem');
              row.setAttribute('label', queueHistoryLabel(snapshot));
              row.addEventListener('command', () => queueHistoryRestore(snapshot));
              popup.append(row);
            }
            if (!choices.length) {
              const none = xul('menuitem');
              none.setAttribute('label', t("No saved queues yet"));
              none.setAttribute('disabled', 'true');
              popup.append(none);
            }
          };
          const cleanups = [];
          const listen = (node, type, handler) => {
            node.addEventListener(type, handler);
            cleanups.push(() => node.removeEventListener(type, handler));
          };
          let cardPopup = null;
          if (popupSet) {
            cardPopup = xul('menupopup');
            cardPopup.id = 'zentral-video-history-popup';
            popupSet.append(cardPopup);
            listen(cardPopup, 'popupshowing', event => { if (event.target === cardPopup) fill(cardPopup); });
            cleanups.push(() => cardPopup.remove());
          }
          if (tabMenu) {
            const submenu = xul('menu');
            submenu.id = 'zentral-video-history';
            submenu.setAttribute('label', t("Restore a saved queue"));
            const popup = xul('menupopup');
            submenu.append(popup);
            tabMenu.append(submenu);
            listen(tabMenu, 'popupshowing', event => { if (event.target === tabMenu) submenu.hidden = !queueHistoryChoices().length; });
            listen(popup, 'popupshowing', event => { if (event.target === popup) fill(popup); });
            cleanups.push(() => submenu.remove());
          }
          return {
            open: anchor => {
              const dock = anchor?.closest?.('.zvp-queue-fullscreen-dock');
              dock?.setAttribute('data-zvp-hold', 'true');
              cardPopup?.addEventListener?.('popuphidden', () => dock?.removeAttribute('data-zvp-hold'), { once: true });
              cardPopup?.openPopup?.(anchor, 'after_start');
            },
            destroy() { for (const off of cleanups.splice(0)) { try { off(); } catch (_) {} } },
          };
        }
        const queueHistoryPopup = mountQueueHistoryMenu();
        for (const key of [QUEUE_REMEMBER_KEY, QUEUE_HISTORY_KEY]) {
          try {
            Services.prefs.addObserver(key, queueIdleObserver);
            shortcutCleanups.push(() => { try { Services.prefs.removeObserver(key, queueIdleObserver); } catch (_) {} });
          } catch (_) {}
        }
        if (queueHistoryPopup) shortcutCleanups.push(() => queueHistoryPopup.destroy());
        // The address a live tab reports, without waking a sleeping one: the same reader the plan used.
        function tabPlayUrlFor(browser) {
          try { return browser?.currentURI?.spec || ""; } catch (_) { return ""; }
        }

        // §10.5: "Play this tab in Video" in the TAB context menu. One item, one entry point, both for a live tab and
        // for a sleeping one — a sleeping tab's address is READ from session data, never navigated to, so the tab the
        // owner right-clicked stays exactly as it was. The decisions live in `context/ZentralVideoTabPlay.js`; this is
        // the chrome half: build the row once, refresh it as the menu opens, and queue on command.
        const tabPlay = (() => {
          const menu = document.getElementById("tabContextMenu");
          if (!menu || document.getElementById("zentral-video-play-tab")) return null;
          const sep = document.createElement("menuseparator");
          sep.id = "zentral-video-play-tab-sep";
          const item = document.createElement("menuitem");
          item.id = "zentral-video-play-tab";
          item.setAttribute("label", t("Play this tab in Video"));
          // VQ-4.5's second door: the same plan, but it ADDS to the playing queue instead of refusing when one exists
          // (VQ-4.3's rule, one level up: a queue is not a reason to ignore a tab the owner pointed at).
          const send = document.createElement("menuitem");
          send.id = "zentral-video-send-tab";
          send.setAttribute("label", t("Send this tab to the queue"));
          const multi = document.createElement("menuitem");
          multi.id = "zentral-video-send-selected-tabs";
          multi.hidden = true;
          // AUD-12: four freshly created, empty menu leaves; none contains a browser.
          menu.append(sep, item, send, multi);
          let planned = null, sendPlanned = null, multiPlanned = null;
          const rememberedBlocksMulti = () => {
            if (watchCard && watchItems.length) return false;
            try { return !!Services.prefs.getStringPref('zen.workspace.zentral.video_preview.queue_saved', ''); }
            catch (_) { return true; }
          };
          // The row is decided while the menu opens, for the tab the menu was opened on. A tab whose address cannot
          // be read (session data gone, or not a provider page) is grey with the reason as its tooltip.
          const onShowing = (event) => {
            if (event.target !== menu) return;
            const tab = window.TabContextMenu?.contextTab || gBrowser?.selectedTab || null;
            const plan = tabPlayApi
              ? tabPlayApi.tabPlayMenuItem(tab, { store: sessionStore(), eligible: item => !!watchEntry(item) })
              : { disabled: true, tooltip: "The tab-play helper is not available" };
            planned = plan.disabled ? null : tab;
            item.disabled = !!plan.disabled;
            item.setAttribute("label", t(tabPlayApi?.TAB_PLAY_LABEL || "Play this tab in Video"));
            if (plan.tooltip) item.setAttribute("tooltiptext", t(plan.tooltip));
            else item.removeAttribute("tooltiptext");
            // The send row is decided by the SAME plan with the card's facts added, so the two rows cannot disagree about
            // whether a tab is playable -- only about what a running queue means for it.
            const sendPlan = tabPlayApi?.planActiveTabPlay
              ? tabPlayApi.planActiveTabPlay(tab, { store: sessionStore(), eligible: entry => !!watchEntry(entry), cardFacts: cardHandoffFacts() })
              : { ok: false, reason: "The tab-play helper is not available" };
            sendPlanned = sendPlan.ok ? tab : null;
            send.disabled = !sendPlan.ok;
            if (sendPlan.ok && sendPlan.mode === "add") send.setAttribute("label", t("Add this tab to the queue"));
            else send.setAttribute("label", t("Send this tab to the queue"));
            if (sendPlan.ok) send.removeAttribute("tooltiptext");
            else send.setAttribute("tooltiptext", t(sendPlan.reason));
            const batch = tabPlayApi?.planSelectedTabs?.(gBrowser, tab, {
              store: sessionStore(), eligible: entry => !!watchEntry(entry),
            });
            multi.hidden = !batch?.selected;
            multiPlanned = batch?.selected ? { tab, tabs: batch.tabs } : null;
            if (!multi.hidden) {
              multi.setAttribute("label", t("Add %S selected tabs to queue").replace('%S', String(batch.selected)));
              const blocked = rememberedBlocksMulti();
              multi.disabled = blocked || !batch.items.length;
              if (blocked) multi.setAttribute("tooltiptext", t("Restore or clear the remembered queue first"));
              else if (!batch.items.length) multi.setAttribute("tooltiptext", t("None of the selected tabs can be played"));
              else multi.removeAttribute("tooltiptext");
            }
          };
          const onCommand = event => {
            const tab = planned;
            planned = null;
            if (!tab) return;
            const result = tabPlayApi.planTabPlay(tab, { store: sessionStore(), eligible: item => !!watchEntry(item) });
            // A refusal is said out loud in the card's own notice line, never silently dropped.
            if (!result.ok) { notifyQueue(t(result.reason)); return; }
            // VQ-3.1: a menu item pressed by the owner is a gesture, so it starts playing (not `autoplay`, which is
            // reserved for console tools); the marker names the tab so the poster rule can see a gesture.
            const previousSession = watchSession;
            if (!watchQueue.start(result.items, { source: { tab: String(tab?.label || "tab") } })) notifyQueue(t("Player unavailable"));
            else if (watchSession !== previousSession && typeof queueGrantSession === 'function') queueGrantSession(event);
          };
          const onSend = () => {
            const tab = sendPlanned || window.TabContextMenu?.contextTab || gBrowser?.selectedTab || null;
            sendPlanned = null;
            if (!tab) return;
            // `sendActiveTab` re-plans from scratch: the menu was read a moment ago, and the card may have changed since.
            sendActiveTab(tab);
          };
          const onMulti = () => {
            const plannedBatch = multiPlanned; multiPlanned = null;
            if (!plannedBatch || rememberedBlocksMulti()) return;
            const batch = tabPlayApi?.planSelectedTabs?.(gBrowser, plannedBatch.tab, {
              store: sessionStore(), eligible: entry => !!watchEntry(entry),
            });
            if (!batch || batch.tabs.length !== plannedBatch.tabs.length ||
                batch.tabs.some((tab, index) => tab !== plannedBatch.tabs[index])) return;
            if (batch.items.length) watchQueue.add(batch.items, { where: 'end' });
            if (batch.skipped) notifyQueue(t("Some selected tabs cannot be played"));
          };
          menu.addEventListener("popupshowing", onShowing);
          item.addEventListener("command", onCommand);
          send.addEventListener("command", onSend);
          multi.addEventListener("command", onMulti);
          return {
            destroy() {
              menu.removeEventListener("popupshowing", onShowing);
              item.removeEventListener("command", onCommand);
              send.removeEventListener("command", onSend);
              multi.removeEventListener("command", onMulti);
              try { item.remove(); send.remove(); multi.remove(); sep.remove(); } catch (_) {}
            },
          };
        })();
        // SessionStore, resolved once and only when a sleeping tab has to be named. Absent means "no lazy address",
        // and the item says so instead of waking the tab.
        function sessionStore() {
          try {
            return window.SessionStore
              || ChromeUtils.importESModule("resource:///modules/sessionstore/SessionStore.sys.mjs").SessionStore
              || null;
          } catch (_) { return null; }
        }
        window.ZentralVideoPreview = {
          watchQueue,
          // Other windows ask this before restoring the same saved list a second time.
          hasQueue: () => !!(watchCard && watchItems.length),
          // §10.5: the same one-entry path, reachable for a pasted address as well (the text the item queues).
          playAddress: (raw) => {
            const result = tabPlayApi?.planAddressPlay(raw, { eligible: item => !!watchEntry(item) });
            if (!result?.ok) return result?.reason || "No address to play";
            // VQ-3.1: a pasted address is the owner's gesture too.
            return watchQueue.start(result.items, { source: { tab: "address" } }) ? "" : t("Player unavailable");
          },
          // The queue registers the same window actor the capture bridge uses, because its
          // clock and every transport control read that actor. Published so the card that
          // owns the transport (and the triage paste) can ask for it explicitly.
          // The public path (what the queue's own actor call uses) passes the scan generation, so
          // a registration that failed earlier is retried once instead of staying dead (§10.6).
          ensureActor: () => {
            try { return ensureActor({ generation: scanGeneration }); }
            catch (_) { return false; }
          },
          // Console/live-check only: every video tab the last scan found, so one sleeping tab
          // can be played in the embed on its own: playUrl() with the url this returns.
          scannedItems: () => sources.map(source => ({
            url: source.browser?.currentURI?.spec || '',
            title: source.tab?.label || '',
            paused: !!source.data?.paused,
            tab: source.tab || null,
          })).filter(item => !!watchEntry(item)),
          // Console/live-check only: play exactly the URL given, through the same queue.
          playUrl: (url, title) => !!watchQueue.start([{ url, title: title || 'test' }], { autoplay: true }),
          // Console/live-check only. Reaches the embed through the registered content actor
          // (there is no separate console for a <browser> inside the chrome window) and
          // returns what the embed's own media element reports.
          inspectQueueMedia: async () => {
            const browser = watchBrowser, lease = watchLease, global = queueGlobal();
            const list = await actorQuery('List', { requireAudio: false, cacheAudio: false });
            if (browser !== watchBrowser || lease !== watchLease || global !== queueGlobal())
              return { found: false, reason: 'player changed during inspection' };
            const media = Array.isArray(list) ? list.find(entry => entry.kind === 'video') : null;
            if (!media) return { found: false, reason: 'the actor reported no video in the embed' };
            return {
              found: true,
              id: media.id,
              readyState: media.readyState ?? null,
              paused: !!media.paused,
              time: Number.isFinite(media.currentTime) ? Math.round(media.currentTime * 10) / 10 : null,
              duration: Number.isFinite(media.duration) ? Math.round(media.duration) : null,
              videoWidth: media.videoWidth || 0,
              canClone: media.canClone !== false,
              known: !!watchMedia,
            };
          },
          // Ask the actor to move to an absolute time, then read back where it really is.
          probeSeek: async (seconds) => {
            const hit = queueMedia();
            if (!hit) return { ok: false, reason: 'no media id yet (open the player first)' };
            const target = Math.max(0, Number(seconds) || 0);
            const started = Date.now(), lease = watchLease;
            const current = () => {
              const now = queueMedia();
              return watchLease === lease && now?.global === hit.global && now?.browser === hit.browser &&
                now?.id === hit.id && now?.pageMediaKey === hit.pageMediaKey && now?.currentSrc === hit.currentSrc;
            };
            const changed = () => ({ ok: false, target, landed: null, ms: Date.now() - started,
              reply: 'player changed during probe' });
            const reply = await actorQuery('Control', {
              id: hit.id, action: 'seek', value: target,
              pageMediaKey: hit.pageMediaKey, currentSrc: hit.currentSrc,
            });
            if (!current()) return changed();
            const after = await actorQuery('List', { requireAudio: false, cacheAudio: false });
            if (!current()) return changed();
            const media = (after || []).find(entry => entry.kind === 'video');
            const landed = Number.isFinite(media?.currentTime) ? Math.round(media.currentTime * 10) / 10 : null;
            return {
              ok: !!reply && landed != null && Math.abs(landed - target) < 3,
              target, landed, ms: Date.now() - started,
              reply: reply ? 'actor answered' : 'actor answered null (validation refused)',
            };
          },
          // What the preview is drawing right now: which renderer, and its geometry.
          surface: () => ({
            renderer: previewMode || null,
            requested: rendererChoice(),
            enlarged: !!box?.hasAttribute('data-enlarged'),
            enlargedViaPreview: !!watchCard?.hasAttribute('data-enlarged-via-preview'),
            cloneHosts: [...(box?.querySelectorAll?.('[data-zentral-preview-owned]') || [])]
              .filter(node => node.isConnected).length,
            queueBrowser: !!watchBrowser,
            queueCard: !!watchCard,
          }),
          // Return the big preview to its sidebar card without touching the queue.
          closeEnlarged: () => closeEnlargedAction?.(),
          // VQ-6.16 (owner: "Pełny ekran in the big picture does not work"). `queueFullscreen()` delegates to
          // `window.ZentralVideoPreview?.enlarged?.toggleFullscreen()` -- the ONE state machine that owns
          // `window.fullScreen` -- but nothing ever published that object here, so the call was always skipped and the
          // card fell back to setting the window state itself: on a build where that is refused without a user gesture
          // the card claimed fullscreen while the screen did not change. The controller is private to the sidebar
          // block, which is why this is a handle and not an import.
          get enlarged() {
            return enlargeController;
          },
          // Stop the preview's own receiver/clone. The queue calls this before it takes the
          // lease, so a clone and an embed can never be visible at the same time.
          stopPreviewSurface: () => { try { resetRendering(); return true; } catch (error) { watchFailed('could not stop the preview surface', error); return false; } },
          // The inverse, for the one state where a clone and an embed are allowed together:
          // audio only draws no queue picture, so when the owner enters that mode the preview
          // has to start drawing again. Without it the CLONE stayed torn down and the owner
          // had no picture at all. Rendering is already idempotent per generation.
          previewAgain: () => {
            try {
              if (!current) return false;
              resetRendering();
              return true;
            } catch (error) { watchFailed('could not restart the preview surface', error); return false; }
          },
          // Who owns the one managed player right now, and where the enlarged surfaces are.
          // Read-only: the live check uses this instead of guessing from the DOM.
          surfaceState: () => ({
            lease: window.ZentralMediaPlayer?.current?.owner || null,
            previewEnlarged: !!box?.hasAttribute("data-enlarged"),
            playlistPanel: menuOpen(),
            queueBig: !!watchCard?.hasAttribute("data-enlarged"),
            queue: { ...watchQueue.state() },
          }),
          // Read-only, side-effect free: everything the big window does, as numbers. This is
          // what tools/console/big-view-probe.js prints, so the owner's paste and this code
          // cannot disagree about what "the window" means. It reads; it writes nothing -- no
          // pref, no geometry, no class, no player.
          bigViewProbe() {
            try {
              const rectOf = (node) => {
                const r = node?.getBoundingClientRect?.();
                return r ? { x: Math.round(r.left), y: Math.round(r.top),
                  w: Math.round(r.width), h: Math.round(r.height) } : null;
              };
              const card = watchCard;
              const stored = queueBigStored();
              return {
                open: !!card?.hasAttribute('data-enlarged'),
                rect: rectOf(card),
                stage: rectOf(card?.querySelector?.('.zvp-queue-stage')),
                browser: rectOf(watchBrowser),
                // The scale the provider's own UI is drawn at, and the one the owner chose.
                zoom: queueBigZoom,
                // Where the window WOULD go next time (remembering on) and whether the two
                // agree -- a disagreement is a stale stored rect, not a display bug.
                remembered: stored ? stored.rect : null,
                // The placement it opens with when nothing is remembered (the sidebar corner).
                defaultRect: queueBigDefaultRect(),
                remembering: queueBigRemembering(),
                moved: !!queueBigRect,
                gesture: !!queueBigDrag || queueBigPending !== null || queueBigTick !== null,
                playlist: { host: playlistHostVisible(), open: menuOpen() },
                availability: {
                  big: !card?.hasAttribute('data-big-unavailable'),
                  audioOnly: watchAudioOnly,
                },
                viewport: { w: window.innerWidth, h: window.innerHeight },
                keep: { x: QUEUE_BIG_KEEP_X, y: QUEUE_BIG_KEEP_Y },
              };
            } catch (error) { return { error: String(error).slice(0, 120) }; }
          },
          async continueForGame(isWanted, permitted, afterTransfer) {
            const candidates=sources.filter(s=>!s.data?.muted && handoffEntry(s));
            if(candidates.length!==1 || !permitted(candidates[0].tab)) return false;
            const source=candidates[0];
            if(!await continueHere(source,isWanted)) return false;
            if(isWanted() && sleepOffer?.tab===source.tab && afterTransfer) {
              const offer=sleepOffer;
              await afterTransfer(source.tab,allow=>sleepOriginal(tab=>offer===sleepOffer && isWanted() && allow(tab)));
            }
            return true;
          },
          // Same source inventory used by the chooser. No scan, media query or URL disclosure.
          managedPlaybackState() {
            const lease = window.ZentralMediaPlayer?.current;
            const source = lease && sources.find(s => s.browser === lease.browser && s.data.kind === "video");
            return { owner: lease?.owner || null, detected: !!source, playing: !!source && !source.data.paused };
          },
          // Read-only, side-effect free: what the audio-only rule and the fallback decision are
          // looking at right now, so a live question is answered with numbers instead of a
          // guess. Touches nothing: no prefs, no tabs, no URLs, no player.
          audioOnlyProbe() {
            try {
              return {
                source: { kind: current?.data?.kind || null, paused: current?.data?.paused ?? null },
                preview: {
                  mode: previewMode || null,
                  requested: rendererChoice(),
                  fallbackReason: previewTransitionReason || "",
                  picture: !!previewBrowser,
                },
                queue: { ready: !!watchMedia, size: watchMedia ? 1 : 0 },
                enlarged: !!watchCard?.hasAttribute('data-enlarged'),
                yielded: !!box?.hasAttribute('data-yielded-to-queue'),
                cardSize: (() => {
                  const rect = box?.getBoundingClientRect?.();
                  return rect ? { w: Math.round(rect.width), h: Math.round(rect.height) } : null;
                })(),
              };
            } catch (error) { return { error: String(error).slice(0, 120) }; }
          },
          destroy,
          refresh: scan, discoverOnce,
          // OW-113: the same live getter Boost reads from the window, useful for diagnostics too.
          sourceTab: sourceTabGetter,
          diagnostics: () => ({
            ...diagnostics,
            build: BUILD,
            // N11: counts and flags only, never a title or an address.
            queue: { open: !!watchCard, items: watchItems.length, index: watchIndex, playerOpen: !!watchLease,
              ended: watchEnded, autoplay: watchAutoplay },
            // N03: whether the queue's player lives in a host tab, and why not when it does not.
            tabHost: (() => { try { return window.ZentralMediaPlayer?.hostStatus?.() || null; } catch (_) { return null; } })(),
            actorName: ACTOR,
            actorRegistered: actorReady,
            methods: { ...methodState },
            enabled: enabled(),
            nativePreviewEnabled: nativePreviewEnabled(),
            normalLivePreviewEnabled: normalLivePreviewEnabled(),
            liveBridgeEnabled: liveBridgeEnabled(),
            selectedModeOnly: selectedModeOnly(),
            requestedRenderer: rendererChoice(),
            fallbackReason: previewTransitionReason,
            experimentalBridgeDisabled: experimentalBridgeDisabled(),
            renderer: previewMode,
            ...(liveBridgeEnabled()
              ? {
                  experiment: lastExperiment,
                  helperId: EXPERIMENT_HELPER_ID,
                }
              : {}),
            captureRateFps: captureRateTenths() / 10,
            captureWorkMs: Math.round(captureWorkMs * 10) / 10,
            nextPaintDelayMs: paintTimerMs,
            pauseWhenCompactHidden: pauseWhenCompactHidden(),
            compactPaused,
            resumePending: !!compactResumeSource,
            autoSelected: previewAutoSelected,
            hideMutedDuplicates: hideMutedDuplicates(),
            performance: {
              ...metrics,
              transport: {
                raw: { ...metrics.transport.raw },
                jpeg: { ...metrics.transport.jpeg },
              },
            },
            pinned: !!pinnedSource,
            compactCard: cardCompact,
            videoHidden,
            running: !!scanTimer,
            sources: sources.length,
            active: !!current,
            nativeDeferred: nativePreviewDeferred(),
            visible:
              !!box?.isConnected && !box.hidden && !nativePreviewDeferred(),
          }),
        };
        window.addEventListener("ZenWorkspacesUIUpdate",syncSiteGroups); syncSiteGroups();
        window.gZenWorkspaces?.promiseInitialized?.then?.(() => { if (!disposed) syncSiteGroups(); }, () => {});
        hookSettings();
        syncCompactVisibility();
        // OW-94: the shared pause switch drives the discovery/caption/visibility intervals through `scanIntervalMs`.
        // Restarting all three on a change is the same path a pref change takes, so there is nothing new to get wrong.
        const unsubscribePerformance = videoPerformance?.subscribe?.(() => {
          try {
            restartVisibilityTimer();
            restartCaptionTimer();
            restartDiscoveryTimer();
          } catch (_) {}
        }) || null;
        // VQ-6.13: an opted-in queue comes back as a poster, once, after the window has settled -- `start` asks for the
        // very same overlay, actor and card a button press does, so doing it during startup would race the shell.
        queueRememberSchedule();
        window.addEventListener("unload", destroy, { once: true });
        if (typeof ZentralRuntime?.registerHostUnload === "function")
          ZentralRuntime.registerHostUnload(destroy);
        else {
          try {
            if (typeof window.addUnloadListener === "function")
              window.addUnloadListener(destroy);
            else if (
              typeof UC_API !== "undefined" &&
              typeof UC_API.addUnloadListener === "function"
            )
              UC_API.addUnloadListener(destroy);
          } catch (error) {
            console.warn(
              "[Zentral] Optional loader hook unavailable; native cleanup remains active",
              error,
            );
          }
        }
        if (
          typeof gBrowserInit !== "undefined" &&
          !gBrowserInit.delayedStartupFinished
        )
          Services.obs.addObserver(function ready(subject, topic) {
            if (subject !== window) return;
            Services.obs.removeObserver(ready, topic);
            start();
          }, "browser-delayed-startup-finished");
        else standaloneReady(start);
      })();
      } catch (error) {
        // A failed start must not leave the listeners and observers of a
        // half-built preview behind (destroy exists once the API is published).
        try {
          window.ZentralVideoPreview?.destroy?.();
        } catch (_) {}
        throw error;
      }
      return () => window.ZentralVideoPreview?.destroy?.();
    };
    if (ZentralRuntime)
      ZentralRuntime.register({
        id: "video",
        init: start,
        verify: () =>
          typeof window.ZentralVideoPreview?.destroy === "function" &&
          typeof window.ZentralVideoPreview?.diagnostics === "function",
      });
    else standaloneReady(start);
  })();
})();
