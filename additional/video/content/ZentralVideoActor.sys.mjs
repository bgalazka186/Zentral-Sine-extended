/*
 * ZENTRAL FILE GUIDE - additional/video/content/ZentralVideoActor.sys.mjs
 *
 * Purpose: Versioned Gecko window actor classes and content-side media/renderer implementation with
 *   document leases, identity checks and receiver teardown.
 * Interaction / execution: Transport registers this installed module through a versioned resource
 *   alias and sends queries. Actor child works in the source/receiver document, parent is the privileged
 *   IPC endpoint.
 * Ownership / failure: Execution environment is JSWindowActor, not a window.ZentralModuleLoader factory.
 *   Shared renderer code is duplicated with Frame in this supplied runtime-only tree; its historical
 *   templates/build tool are absent. Edit/check both implementations when changing shared behavior.
 * Loaded/created by: additional/video/ZentralVideoPreview.uc.js
 *
 * Navigation: ARCHITECTURE.md and FILE_GUIDE.json map the whole tree. Symbols below are static
 * contracts from this source, not a promise that every collaborator is enabled at runtime.
 */
// CONTENT HELPER: shared by frame and actor transports; generated into readable content helper files.
// Normal leases allow sidebar renderers. Full experimental leases additionally
// permit source-document controls and explicit legacy capture. The experiments
// directory and older function names are compatibility history, not a gate for
// promoted playback. Browser UI/preferences and receiver creation stay parent-side.
//
// Maintainer sections: authorization -> source probe -> renderer attachment ->
// ongoing presentation/track handling -> health -> owned-resource teardown.
// Historical templates/build tool are absent here; coordinate shared edits in Frame and Actor.
const EXPERIMENT_HELPER_ID = "4a4f1a02e13063aa";
const EXPERIMENT_BUILD = "video-preview-2026-12-20-59-n03-n07";
// User preferences are owned by chrome; content may not see the same value.
// Only privileged parent IPC can grant this document a short-lived lease.
const experimentLeases = new WeakMap();
const nativeOnlyLeases = new WeakSet();
const normalOnlyLeases = new WeakSet();
function authorizeExperiments(doc, data = {}) {
  if (
    data.experimentalEnabled === true ||
    data.nativeEnabled === true ||
    data.previewEnabled === true
  ) {
    // Normal about:blank sidebar receivers renew through parent Health IPC.
    // A 15 s health interval must not race a 15 s expiry. Keep a bounded
    // 60 s lease without adding heartbeat work; source experiments retain 15 s.
    const sidebarLease =
      doc.documentURI === "about:blank" &&
      (data.previewEnabled === true || data.nativeEnabled === true);
    experimentLeases.set(doc, Date.now() + (sidebarLease ? 60000 : 15000));
    if (data.experimentalEnabled === true) {
      nativeOnlyLeases.delete(doc);
      normalOnlyLeases.delete(doc);
    } else {
      normalOnlyLeases.add(doc);
      if (data.previewEnabled === true) nativeOnlyLeases.delete(doc);
      else nativeOnlyLeases.add(doc);
    }
  } else if (data.experimentalEnabled === false) {
    experimentLeases.delete(doc);
    nativeOnlyLeases.delete(doc);
    normalOnlyLeases.delete(doc);
  }
}
function experimentsEnabled(doc) {
  return !!doc && (experimentLeases.get(doc) || 0) > Date.now();
}
function previewError(stage, message) {
  const error = new Error(stage + ": " + message);
  error.stage = stage;
  return error;
}
function previewIdentity(doc) {
  const win = doc?.defaultView;
  const principal = doc?.nodePrincipal;
  const attrs = principal?.originAttributes || {};
  return {
    documentId: win?.windowGlobalChild?.innerWindowId || 0,
    contextId: win?.browsingContext?.id || 0,
    // No full URLs, media addresses, titles or tokens in experiment telemetry.
    principalKind: principal?.isSystemPrincipal
      ? "system"
      : principal?.isNullPrincipal
        ? "null"
        : "content",
    originAttributes: {
      userContextId: attrs.userContextId || 0,
      privateBrowsingId: attrs.privateBrowsingId || 0,
    },
  };
}
// Conservative viewport check; a partially visible video stays on its page.
function sourceVideoVisible(media, ignoreDocumentVisibility = false) {
  try {
    let doc = media.ownerDocument;
    if (!ignoreDocumentVisibility && doc.visibilityState === "hidden")
      return false;
    let node = media;
    for (;;) {
      const win = doc.defaultView,
        rect = node.getBoundingClientRect();
      for (let ancestor = node; ancestor; ancestor = ancestor.parentElement) {
        const style = win.getComputedStyle(ancestor);
        if (
          ancestor.hidden ||
          style.display === "none" ||
          style.visibility === "hidden" ||
          style.visibility === "collapse" ||
          style.opacity === "0"
        )
          return false;
      }
      if (
        rect.width < 1 ||
        rect.height < 1 ||
        rect.right <= 0 ||
        rect.bottom <= 0 ||
        rect.left >= win.innerWidth ||
        rect.top >= win.innerHeight
      )
        return false;
      if (!win.frameElement) return true;
      node = win.frameElement;
      doc = node.ownerDocument;
    }
  } catch (_) {
    return true;
  }
}
async function probeSourceVideo(doc, args) {
  if (!experimentsEnabled(doc))
    throw previewError("disabled", "Parent authorization missing");
  const { ContentDOMReference } = ChromeUtils.importESModule(
    "resource://gre/modules/ContentDOMReference.sys.mjs",
  );
  const media = await ContentDOMReference.resolve(args.videoRef);
  if (
    !media?.isConnected ||
    media.ownerDocument !== doc ||
    media.localName !== "video"
  )
    throw previewError("reference", "Selected video is not in this document");
  return {
    build: EXPERIMENT_BUILD,
    helperId: EXPERIMENT_HELPER_ID,
    visible: sourceVideoVisible(media, args.ignoreDocumentVisibility),
    identity: previewIdentity(doc),
    permission: "parent-lease",
    clone: typeof media.cloneElementVisually === "function",
    cloneBusy: !!media.isCloningElementVisually,
    encrypted: !!media.mediaKeys,
    stream: typeof media.captureStream === "function",
    legacyStream: typeof media.mozCaptureStream === "function",
    canvasStream:
      typeof doc.createElement("canvas").captureStream === "function",
    srcObject: !!media.srcObject,
    paused: media.paused,
    ended: media.ended,
    time: media.currentTime,
    muted: media.muted,
    volume: media.volume,
    readyState: media.readyState,
    dimensions: [media.videoWidth, media.videoHeight],
  };
}
// ATTACHMENT: native shares decoded output; streams share/clone video tracks;
// canvas stream draws in the SOURCE document to preserve its origin context.
// Every awaited attachment is fenced by session identity to handle late results.
class ZentralVideoRenderer {
  constructor(doc) {
    this.doc = doc;
    this.serial = 0;
    this.session = null;
  }
  async start({
    videoRef,
    mode,
    fit = "contain",
    sourceDocumentId = 0,
    sourcePageMediaKey = null,
    sourceCurrentSrc = null,
    canvasStreamWidth = 640,
    canvasStreamFps = 30,
    sameDocument = false,
    allowLegacyCapture = false,
    requireHiddenSource = false,
    durationMs = 60000,
    lightMonitoring = false,
  } = {}) {
    if (!experimentsEnabled(this.doc))
      throw previewError(
        "disabled",
        "Experimental Video Bridge disabled in settings",
      );
    if (!sameDocument && this.doc?.documentURI !== "about:blank")
      throw previewError("receiver-document", "Expected about:blank");
    if (nativeOnlyLeases.has(this.doc) && (mode !== "native" || sameDocument))
      throw previewError(
        "disabled",
        "Only normal sidebar native cloning is authorized",
      );
    if (normalOnlyLeases.has(this.doc) && (sameDocument || allowLegacyCapture))
      throw previewError(
        "disabled",
        "Source tests and legacy capture require Video experiments",
      );
    this.stop();
    this.lastStopReason = null;
    const serial = this.serial;
    const { ContentDOMReference } = ChromeUtils.importESModule(
      "resource://gre/modules/ContentDOMReference.sys.mjs",
    );
    const media = await ContentDOMReference.resolve(videoRef);
    if (serial !== this.serial || !experimentsEnabled(this.doc))
      throw previewError("cancelled", "Preview cancelled");
    if (!media?.isConnected || media.localName !== "video")
      throw previewError(
        "reference",
        "Video reference unavailable in receiver process",
      );
    if (
      !validMediaRequest(media, {
        pageMediaKey: sourcePageMediaKey,
        currentSrc: sourceCurrentSrc,
      })
    )
      throw previewError(
        "expired-reference",
        "Source video changed; refresh sources",
      );
    const sourceDoc = media.ownerDocument;
    const identity = previewIdentity(sourceDoc);
    if (sourceDocumentId && identity.documentId !== sourceDocumentId)
      throw previewError(
        "expired-reference",
        "Source document changed; refresh sources",
      );
    if (sameDocument && sourceDoc !== this.doc)
      throw previewError(
        "receiver-document",
        "Control must run in the source document",
      );
    if (requireHiddenSource && sourceVideoVisible(media))
      throw previewError(
        "source-visible",
        "Keep video on its page while visible",
      );
    const doc = this.doc,
      win = doc.defaultView;
    const s = (this.session = {
      serial,
      media,
      doc,
      win,
      mode,
      stage: "receiver",
      stopped: false,
      cleanups: [],
      ownedTracks: new Set(),
      trackClones: new Map(),
      tracked: new Set(),
      waiters: new Set(),
      presentedCallbacks: 0,
      lastPresentedAt: 0,
      attached: false,
      startedAt: Date.now(),
      sourceSrc: media.currentSrc,
      sourceObject: media.srcObject,
      sourcePageMediaKey: pageMediaKey(media),
      sameDocument,
      requireHiddenSource,
      identity,
      targetIdentity: previewIdentity(doc),
      allowLegacyCapture,
    });
    // Retain the public helper properties used by older diagnostics.
    this.source = media;
    this.mode = mode;
    try {
      this.listen(s, sourceDoc.defaultView, "pagehide", () =>
        this.stopSession(s),
      );
      this.listen(s, win, "pagehide", () => this.stopSession(s));
      if (!doc.body)
        throw previewError("receiver-document", "Receiver body is not ready");
      const target = (s.target = doc.createElement("video"));
      this.video = target;
      target.setAttribute("data-zentral-preview-owned", "true");
      target.muted = true;
      target.defaultMuted = true;
      target.autoplay = true;
      target.playsInline = true;
      target.style.cssText =
        "display:block;width:100%;height:100%;object-fit:" +
        (fit === "cover" ? "cover" : "contain") +
        ";background:#000;pointer-events:none";
      const host = (s.host = doc.createElement("div"));
      host.setAttribute("data-zentral-preview-owned", "true");
      host.style.cssText = sameDocument
        ? "position:fixed;right:12px;bottom:12px;width:320px;height:180px;z-index:2147483647;background:#000;pointer-events:none"
        : "position:fixed;inset:0;background:#000;overflow:hidden";
      host.appendChild(target);
      doc.body.appendChild(host);
      if (sameDocument) {
        const label = doc.createElement("div");
        label.textContent =
          "Zentral experiment \u00b7 " + mode + " \u00b7 closes automatically";
        label.style.cssText =
          "position:absolute;top:0;left:0;padding:4px;background:#000b;color:white;font:11px sans-serif";
        host.appendChild(label);
      }
      if (typeof target.requestVideoFrameCallback === "function") {
        const tick = () => {
          if (!this.active(s)) return;
          s.presentedCallbacks++;
          s.lastPresentedAt = Date.now();
          this.presentedCallbacks = s.presentedCallbacks;
          // Sample presentation without a per-frame JS wakeup in normal playback.
          // Keep the first callback immediate: startup MUST still prove presentation.
          if (lightMonitoring && !sameDocument) {
            s.frameSampleTimer = win.setTimeout(() => {
              s.frameSampleTimer = null;
              if (this.active(s))
                s.frameCallback = target.requestVideoFrameCallback(tick);
            }, 2000);
          } else s.frameCallback = target.requestVideoFrameCallback(tick);
        };
        s.frameCallback = target.requestVideoFrameCallback(tick);
      }
      if (mode === "native") {
        s.stage = "clone-attachment";
        if (media.isCloningElementVisually)
          throw previewError(
            "clone-busy",
            "Source already has a visual clone; leave existing PiP untouched",
          );
        if (typeof media.cloneElementVisually !== "function")
          throw previewError("capability", "Native cloning unavailable");
        // Bounded even when Gecko's attachment promise never settles. Detaching
        // OUR target cancels cloning; never stop an unrelated/newer source clone.
        const attachment = media.cloneElementVisually(target);
        s.cloneRequested = true;
        // Gecko may register the clone without settling its attachment promise.
        // Registration is not presentation; the parent still checks the target.
        await this.waitClone(s, attachment, 2500);
        this.assertActive(s);
        s.attached = true;
      } else if (mode === "stream") {
        s.stage = "capture";
        if (media.mediaKeys)
          throw previewError(
            "protected-media",
            "Encrypted media cannot be stream-captured",
          );
        await this.waitFor(
          s,
          () => media.readyState >= 2 && media.videoWidth > 0,
          2000,
          "source-readiness",
        );
        if (media.srcObject?.getVideoTracks) {
          s.capture = media.srcObject;
          s.borrowedCapture = true;
          s.captureKind = "srcObject video-track clones";
        } else {
          const capture =
            media.captureStream ||
            (allowLegacyCapture && media.mozCaptureStream);
          if (typeof capture !== "function")
            throw previewError(
              "capability",
              media.mozCaptureStream
                ? "Only legacy mozCaptureStream available; enable its separate audio-risk opt-in to test"
                : "Stream capture unavailable",
            );
          s.captureKind = media.captureStream
            ? "captureStream"
            : "mozCaptureStream (legacy opt-in)";
          try {
            s.capture = capture.call(media);
          } catch (error) {
            throw previewError("capture", error.name || String(error));
          }
          for (const track of s.capture.getTracks()) s.ownedTracks.add(track);
        }
        this.stream = s.capture;
        const output = (s.output = new win.MediaStream());
        target.srcObject = output;
        const sync = () => this.syncTracks(s);
        this.listen(s, s.capture, "addtrack", sync);
        this.listen(s, s.capture, "removetrack", sync);
        sync();
        await this.waitFor(
          s,
          () =>
            output
              .getVideoTracks()
              .some((t) => t.readyState === "live" && !t.muted),
          2000,
          "video-track",
        );
        s.stage = "target-play";
        await this.waitPromise(s, target.play(), 1500, "target-play");
        s.attached = true;
        await this.firstFrame(target);
      } else if (mode === "canvas-stream") {
        s.stage = "canvas-readback";
        if (media.mediaKeys)
          throw previewError(
            "protected-media",
            "Encrypted media cannot be canvas-captured",
          );
        await this.waitFor(
          s,
          () => media.readyState >= 2 && media.videoWidth > 0,
          2000,
          "source-readiness",
        );
        const surface = (s.surface = sourceDoc.createElement("canvas"));
        const ctx = surface.getContext("2d", {
          alpha: false,
          willReadFrequently: true,
        });
        if (!ctx || typeof surface.captureStream !== "function")
          throw previewError("capability", "Canvas stream unavailable");
        const streamWidth = [160, 240, 320, 480, 640].includes(
          canvasStreamWidth,
        )
          ? canvasStreamWidth
          : 640;
        const streamFps = [5, 10, 15, 24, 30].includes(canvasStreamFps)
          ? canvasStreamFps
          : 30;
        const draw = () => {
          if (!this.active(s) || media.readyState < 2) return;
          const width = Math.max(1, Math.min(streamWidth, media.videoWidth));
          const height = Math.max(
            1,
            Math.round(
              (width * media.videoHeight) / Math.max(1, media.videoWidth),
            ),
          );
          const resized = surface.width !== width || surface.height !== height;
          if (resized) {
            surface.width = width;
            surface.height = height;
          }
          ctx.drawImage(media, 0, 0, width, height);
          // Prove origin cleanliness before capture and after resizing, then
          // recheck periodically instead of synchronously reading every frame.
          if (resized || Date.now() >= (s.nextReadabilityCheck || 0)) {
            ctx.getImageData(0, 0, 1, 1);
            s.nextReadabilityCheck = Date.now() + 1000;
          }
        };
        try {
          draw();
        } catch (error) {
          throw previewError("origin-clean", error.name || String(error));
        }
        s.capture = surface.captureStream(streamFps);
        this.stream = s.capture;
        for (const track of s.capture.getTracks()) s.ownedTracks.add(track);
        s.output = s.capture;
        target.srcObject = s.output;
        let lastTime = NaN;
        s.drawTimer = win.setInterval(() => {
          if (!this.active(s) || s.failure) return;
          if (media.currentTime === lastTime) return;
          try {
            draw();
            lastTime = media.currentTime;
          } catch (error) {
            s.failure = "origin-clean: " + (error.name || String(error));
          }
        }, 1000 / streamFps);
        s.stage = "target-play";
        await this.waitPromise(s, target.play(), 1500, "target-play");
        s.attached = true;
        await this.firstFrame(target);
      } else throw previewError("capability", "Unknown preview mode");
      this.assertActive(s);
      s.stage = "presentation";
      // Native clones need not update media-element readyState. Parent checks
      // target frame telemetry / bounded snapshot evidence separately.
      s.monitor = win.setInterval(
        () => {
          if (s.requireHiddenSource && sourceVideoVisible(media)) {
            this.lastStopReason = "source-visible: Source returned to view";
            this.stopSession(s);
            return;
          }
          if (!experimentsEnabled(this.doc)) {
            this.lastStopReason =
              "authorization-expired: Parent preview authorization expired";
            this.stopSession(s);
            return;
          }
          if (!media.isConnected || !target.isConnected) {
            this.stopSession(s);
            return;
          }
          if (
            media.currentSrc !== s.sourceSrc ||
            media.srcObject !== s.sourceObject ||
            pageMediaKey(media) !== s.sourcePageMediaKey
          )
            s.failure =
              "source-replaced: Refresh the preview for the new media resource";
          if (s.mode === "stream") this.syncTracks(s);
        },
        lightMonitoring && !sameDocument ? 1000 : 250,
      );
      if (sameDocument)
        s.deadline = win.setTimeout(
          () => this.stopSession(s),
          Math.max(1000, Math.min(65000, durationMs)),
        );
      return {
        ok: true,
        mode,
        build: EXPERIMENT_BUILD,
        helperId: EXPERIMENT_HELPER_ID,
        attached: true,
        source: s.identity,
        target: s.targetIdentity,
        sameOrigin: this.sameOrigin(s),
        capture: s.captureKind || mode,
      };
    } catch (error) {
      this.stopSession(s);
      throw error?.stage
        ? error
        : previewError(s.stage, error?.name || String(error));
    }
  }
  sameOrigin(s) {
    try {
      return s.media.ownerDocument.nodePrincipal.equals(s.doc.nodePrincipal);
    } catch (_) {
      return null;
    }
  }
  active(s) {
    return this.session === s && !s.stopped && s.serial === this.serial;
  }
  assertActive(s) {
    if (!this.active(s) || !experimentsEnabled(this.doc))
      throw previewError("cancelled", "Preview cancelled");
  }
  listen(s, object, name, callback) {
    object.addEventListener(name, callback);
    s.cleanups.push(() => object.removeEventListener(name, callback));
  }
  waitPromise(s, promise, ms, stage) {
    return new Promise((resolve, reject) => {
      let done = false;
      const finish = (error, value) => {
        if (done) return;
        done = true;
        s.win.clearTimeout(timer);
        s.waiters.delete(cancel);
        error ? reject(error) : resolve(value);
      };
      const cancel = () =>
        finish(previewError("cancelled", "Preview cancelled"));
      const timer = s.win.setTimeout(
        () => finish(previewError(stage, "Timed out")),
        ms,
      );
      s.waiters.add(cancel);
      Promise.resolve(promise).then(
        (value) => finish(null, value),
        (error) => finish(error),
      );
      if (!this.active(s)) cancel();
    });
  }
  waitClone(s, attachment, milliseconds) {
    return new Promise((resolve, reject) => {
      let done = false,
        timer;
      const started = Date.now();
      const finish = (error) => {
        if (done) return;
        done = true;
        s.win.clearTimeout(timer);
        s.waiters.delete(cancel);
        error ? reject(error) : resolve();
      };
      const cancel = () =>
        finish(previewError("cancelled", "Preview cancelled"));
      const tick = () => {
        if (!this.active(s) || !experimentsEnabled(this.doc)) {
          cancel();
          return;
        }
        if (s.media.isCloningElementVisually) {
          finish();
          return;
        }
        if (Date.now() - started >= milliseconds) {
          finish(previewError("clone-attachment", "Timed out"));
          return;
        }
        timer = s.win.setTimeout(tick, 40);
      };
      s.waiters.add(cancel);
      Promise.resolve(attachment).then(
        () => {
          if (this.active(s)) {
            s.cloneSettled = true;
            finish();
          }
        },
        (error) => {
          if (this.active(s)) {
            s.failure = "clone-attachment: " + String(error);
            finish(error);
          }
        },
      );
      tick();
    });
  }
  waitFor(s, predicate, ms, stage) {
    return new Promise((resolve, reject) => {
      let done = false,
        timer;
      const started = Date.now();
      const finish = (error) => {
        if (done) return;
        done = true;
        s.win.clearTimeout(timer);
        s.waiters.delete(cancel);
        error ? reject(error) : resolve();
      };
      const cancel = () =>
        finish(previewError("cancelled", "Preview cancelled"));
      const tick = () => {
        if (!this.active(s) || !experimentsEnabled(this.doc)) {
          cancel();
          return;
        }
        try {
          if (predicate()) {
            finish();
            return;
          }
          if (s.failure) {
            finish(previewError(stage, s.failure));
            return;
          }
        } catch (error) {
          finish(error);
          return;
        }
        if (Date.now() - started >= ms) {
          finish(previewError(stage, "Timed out"));
          return;
        }
        timer = s.win.setTimeout(tick, 40);
      };
      s.waiters.add(cancel);
      tick();
    });
  }
  firstFrame(target) {
    const s = this.session;
    if (!s || s.target !== target)
      return Promise.reject(previewError("cancelled", "Preview cancelled"));
    return this.waitFor(
      s,
      () => target.readyState >= 2 && target.videoWidth > 0,
      1800,
      "first-frame",
    );
  }
  syncTracks(s) {
    if (!this.active(s) || !s.capture || !s.output) return;
    try {
      const tracks = s.capture
        .getVideoTracks()
        .filter((t) => t.readyState !== "ended");
      for (const [original, clone] of s.trackClones) {
        if (tracks.includes(original)) continue;
        s.output.removeTrack(clone);
        clone.stop();
        s.ownedTracks.delete(clone);
        s.trackClones.delete(original);
      }
      for (const original of tracks) {
        if (!s.tracked.has(original)) {
          s.tracked.add(original);
          if (!s.borrowedCapture) s.ownedTracks.add(original);
          for (const event of ["mute", "unmute", "ended"])
            this.listen(s, original, event, () => {
              s.trackEvent = event;
              this.syncTracks(s);
            });
        }
        if (!s.trackClones.has(original)) {
          const clone = original.clone();
          s.ownedTracks.add(clone);
          s.trackClones.set(original, clone);
          s.output.addTrack(clone);
        }
      }
      // Captured audio is never connected to the target. Dispose only tracks
      // from a stream we created, never the source's srcObject audio/video.
      if (!s.borrowedCapture)
        for (const track of s.capture.getAudioTracks()) {
          if (!s.ownedTracks.has(track)) s.ownedTracks.add(track);
          if (track.readyState !== "ended") track.stop();
        }
    } catch (error) {
      s.failure = "track-replacement: " + (error.name || String(error));
    }
  }
  // HEALTH: native clones need not advance normal HTML video playback fields.
  // Target presentation counters are separate from source decoding counters.
  health() {
    const s = this.session;
    if (!s || !this.active(s))
      return {
        ok: false,
        error: this.lastStopReason || "Preview stopped",
        stage: "stopped",
        build: EXPERIMENT_BUILD,
      };
    if (!experimentsEnabled(this.doc)) {
      this.lastStopReason =
        "authorization-expired: Parent preview authorization expired";
      this.stop();
      return {
        ok: false,
        error: this.lastStopReason,
        stage: "disabled",
        build: EXPERIMENT_BUILD,
      };
    }
    const target = s.target,
      media = s.media;
    const tracks = s.output?.getVideoTracks() || [];
    const rect = target.getBoundingClientRect();
    const frames = target.getVideoPlaybackQuality?.().totalVideoFrames || 0;
    const paintedFrames = target.mozPaintedFrames || 0;
    const attached =
      s.attached && (s.mode !== "native" || !!media.isCloningElementVisually);
    const connected = !!target.isConnected && !!media.isConnected;
    const presented = s.presentedCallbacks > 0 || paintedFrames > 0;
    const recovering =
      s.mode !== "native" &&
      (!tracks.some((t) => t.readyState === "live" && !t.muted) ||
        target.readyState < 2);
    if (recovering && !s.recoveringSince) s.recoveringSince = Date.now();
    if (!recovering) s.recoveringSince = 0;
    const ok =
      connected &&
      attached &&
      !s.failure &&
      (!recovering || Date.now() - s.recoveringSince < 5000);
    return {
      ok,
      attached,
      presented,
      recovering,
      stage: s.failure ? "failed" : s.stage,
      error: ok
        ? null
        : s.failure || "Preview disconnected or video tracks unavailable",
      build: EXPERIMENT_BUILD,
      paused: media.paused,
      ended: media.ended,
      time: media.currentTime,
      frames,
      paintedFrames,
      sourceFrames: media.getVideoPlaybackQuality?.().totalVideoFrames || 0,
      presentedCallbacks: s.presentedCallbacks,
      lastPresentedAt: s.lastPresentedAt,
      readyState: target.readyState,
      targetPaused: target.paused,
      targetTime: target.currentTime,
      visibility: this.doc.visibilityState,
      dimensions: [target.videoWidth, target.videoHeight],
      targetRect: [Math.round(rect.width), Math.round(rect.height)],
      targetBox: [
        Math.round(rect.x || 0),
        Math.round(rect.y || 0),
        Math.round(rect.width),
        Math.round(rect.height),
      ],
      viewport: [s.win.innerWidth, s.win.innerHeight],
      source: s.identity,
      target: s.targetIdentity,
      sameOrigin: this.sameOrigin(s),
      capture: s.captureKind || s.mode,
      trackEvent: s.trackEvent || null,
      tracks: tracks.map((t) => ({ readyState: t.readyState, muted: t.muted })),
    };
  }
  stopSession(s) {
    if (!s || s.stopped) return;
    s.stopped = true;
    for (const cancel of [...s.waiters]) cancel();
    if (s.frameSampleTimer != null) s.win.clearTimeout(s.frameSampleTimer);
    s.frameSampleTimer = null;
    for (const key of ["drawTimer", "monitor"])
      if (s[key] != null) s.win.clearInterval(s[key]);
    if (s.deadline != null) s.win.clearTimeout(s.deadline);
    try {
      s.target?.cancelVideoFrameCallback?.(s.frameCallback);
    } catch (_) {}
    for (const cleanup of s.cleanups.splice(0).reverse()) {
      try {
        cleanup();
      } catch (_) {}
    }
    // Gecko ends cloning when the target is detached. Calling the source-wide
    // stopCloningElementVisually here could stop a user's newer PiP session.
    try {
      s.target?.remove();
      s.host?.remove();
    } catch (_) {}
    try {
      if (s.target) {
        s.target.pause();
        s.target.srcObject = null;
      }
    } catch (_) {}
    for (const track of s.ownedTracks) {
      try {
        track.stop();
      } catch (_) {}
    }
    s.ownedTracks.clear();
    s.trackClones.clear();
    s.tracked.clear();
    if (this.session === s) {
      this.session = null;
      this.source = this.video = this.stream = null;
      this.failure = null;
      this.presentedCallbacks = 0;
    }
  }
  // TEARDOWN: never stop borrowed source tracks or pause/mute the page video.
  stop() {
    ++this.serial;
    this.stopSession(this.session);
  }
}

function discoveryVideos(doc) {
  const videos = Array.from(doc.querySelectorAll("video"));
  const host = doc.location?.hostname || "";
  if (!/(^|\.)youtube\.com$/.test(host)) return videos;
  const url = new URL(doc.location.href);
  if (url.pathname !== "/watch" || !url.searchParams.get("v")) return videos;
  const id = url.searchParams.get("v");
  const watches = Array.from(doc.querySelectorAll("ytd-watch-flexy[video-id]"));
  // A watch root left behind by SPA navigation must not control the new page.
  // If roots exist but none matches the URL, wait for the new player metadata.
  const matching = watches.filter(
    (root) => root.getAttribute("video-id") === id,
  );
  if (watches.length && !matching.length) return [];
  const players = matching.flatMap((root) =>
    Array.from(root.querySelectorAll("#movie_player")),
  );
  if (players.length) {
    const candidates = videos.filter((media) =>
      players.some((player) => player.contains(media)),
    );
    const visible = candidates.filter((media) => {
      for (
        let node = media;
        node && node !== doc.documentElement;
        node = node.parentElement
      ) {
        if (node.hidden) return false;
        const style = doc.defaultView.getComputedStyle(node);
        if (style.display === "none" || style.visibility === "hidden")
          return false;
      }
      return true;
    });
    const main = visible.filter((media) =>
      media.classList?.contains("html5-main-video"),
    );
    return main.length ? main : visible;
  }
  // Embedded/alternate YouTube layouts without watch roots keep generic discovery.
  return watches.length ? [] : videos;
}
// Twitch's channel embed is the provider's live-channel player, even when the HTML
// media element exposes a finite sliding/event timeline. Do not infer this from a
// large number, a YouTube URL, a VOD, a clip, or an ambiguous channel+video URL.
function mediaIsLive(media) {
  if (media?.duration === Infinity) return true;
  try {
    const url = new URL(media?.ownerDocument?.location?.href);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
    if (["youtube.com", "www.youtube.com", "m.youtube.com", "youtube-nocookie.com",
         "www.youtube-nocookie.com"].includes(url.hostname)) {
      // Scope the state marker to this media's player and its main controls: YouTube
      // also keeps hidden live badges in normal VODs and stale miniplayer controls.
      // This is provider DOM, not a stable API; absent/changed markup remains unknown.
      return !!media.closest?.(".html5-video-player")?.querySelector?.(
        ".ytp-chrome-bottom .ytp-time-display.ytp-live");
    }
    return url.hostname === "player.twitch.tv" &&
      url.pathname === "/" && !url.username && !url.password && !url.port &&
      url.searchParams.getAll("channel").length === 1 &&
      /^[A-Za-z0-9_]{1,25}$/.test(url.searchParams.get("channel") || "") &&
      !url.searchParams.has("video") && !url.searchParams.has("collection");
  } catch (_) { return false; }
}
function pageMediaKey(media) {
  const doc = media.ownerDocument;
  if (!/(^|\.)youtube\.com$/.test(doc.location?.hostname || "")) return "";
  const url = new URL(doc.location.href);
  return url.pathname === "/watch"
    ? "youtube:" + (url.searchParams.get("v") || "")
    : "";
}
function validMediaRequest(media, args = {}) {
  if (!media?.isConnected) return false;
  if (args.pageMediaKey != null && pageMediaKey(media) !== args.pageMediaKey)
    return false;
  if (args.currentSrc != null && (media.currentSrc || "") !== args.currentSrc)
    return false;
  if (args.pageMediaKey) {
    // Capture/control validation must stay local to the selected element. Do not
    // run discovery or computed-style walks once per captured frame.
    const root = media.closest?.("ytd-watch-flexy[video-id]");
    if (root)
      return (
        !root.hidden &&
        "youtube:" + root.getAttribute("video-id") === args.pageMediaKey
      );
    // Legacy/embedded layouts without watch roots retain generic discovery.
    // A video outside an existing watch root is not its selected watch player.
    if (media.ownerDocument.querySelector?.("ytd-watch-flexy[video-id]"))
      return false;
  }
  return true;
}

// Read-only capability check. Never invokes activation, changes permissions, or
// exposes provider data. Ownership and source identity are checked first.
function documentActivationSupport(doc, media, identity) {
  if (!doc || media?.ownerDocument !== doc || !validMediaRequest(media, identity)) return null;
  try {
    const available = typeof doc.notifyUserGestureActivation === "function";
    const value = doc.hasBeenUserGestureActivated;
    return { available, activated: typeof value === "boolean" ? value : null };
  } catch (_) { return null; }
}

// Never surface raw exception text or provider data in queue diagnostics.
function queuePlayRejection(error) {
  try {
    switch (error?.name) {
      case "NotAllowedError": return "policy";
      case "NotSupportedError": return "unsupported";
      case "AbortError": return "interrupted";
      case "SecurityError": return "security";
      default: return "other";
    }
  } catch (_) { return "other"; }
}

// One play-only attempt, with sanitized outcome. Never mutates mute or retries.
function queueAutoPlayAttempt(media) {
  try {
    return Promise.resolve(media.play()).then(
      () => ({result:"resolved", rejection:"none"}),
      error => ({result:"refused", rejection:queuePlayRejection(error)}));
  } catch (error) { return Promise.resolve({result:"refused", rejection:queuePlayRejection(error)}); }
}

// Compare the expected managed YouTube entry with the player-reported current
// video. This is deliberately fail-closed: embed DOM API availability is not
// guaranteed by the documented IFrame API, and URL alone is not identity.
function queueYouTubeIdentity(doc, media, expected) {
  if (typeof expected !== "string" || !/^[A-Za-z0-9_-]{11}$/.test(expected)) return "unknown";
  try {
    // Either embed host (the owner chooses one in Settings → Video); the path rule below still pins one exact video.
    if (!["www.youtube-nocookie.com", "www.youtube.com"].includes(doc?.location?.hostname)) return "unknown";
    if (doc.location.pathname !== "/embed/" + expected) return "mismatch";
    const player = doc.getElementById("movie_player");
    if (!player || typeof player.contains !== "function" || !player.contains(media)) return "unknown";
    // This method is content-owned and may not exist on an embed DOM element.
    // Never pass it privileged objects or retain or report its returned URL.
    const api = player.wrappedJSObject || player;
    if (typeof api.getVideoUrl !== "function") return "unknown";
    const raw = api.getVideoUrl();
    if (!["www.youtube-nocookie.com", "www.youtube.com"].includes(doc.location.hostname) || doc.location.pathname !== "/embed/" + expected)
      return "mismatch";
    if (typeof raw !== "string" || raw.length > 2048) return "unknown";
    const url = new URL(raw);
    if (url.protocol !== "https:" || !["youtube.com", "www.youtube.com"].includes(url.hostname) ||
        url.username || url.password || url.port || url.pathname !== "/watch" || url.searchParams.getAll("v").length !== 1)
      return "unknown";
    const actual = url.searchParams.get("v");
    return /^[A-Za-z0-9_-]{11}$/.test(actual || "") ? (actual === expected ? "match" : "mismatch") : "unknown";
  } catch (_) { return "unknown"; }
}

// N24: ask the YouTube embed for one resolution ("auto" gives the choice back). This is the page's own, undocumented
// player method, so every step is checked and a miss only returns false. Only fixed strings are passed to it.
function queueSetQuality(doc, level) {
  if (!["tiny", "small", "medium", "large", "auto"].includes(level)) return false;
  try {
    if (!["www.youtube-nocookie.com", "www.youtube.com"].includes(doc?.location?.hostname)) return false;
    const player = doc.getElementById("movie_player");
    const api = player?.wrappedJSObject || player;
    if (typeof api?.setPlaybackQualityRange !== "function") return false;
    api.setPlaybackQualityRange(level, level);
    return true;
  } catch (_) { return false; }
}

// Which video the YouTube embed is on now: after an in-place change the address still names the first one.
function queuePlayingId(doc) {
  try {
    if (!["www.youtube-nocookie.com", "www.youtube.com"].includes(doc?.location?.hostname)) return "";
    const player = doc.getElementById("movie_player");
    return String((player?.wrappedJSObject || player)?.getVideoData?.()?.video_id || "");
  } catch (_) { return ""; }
}

// Change the video inside the same page, so the video element (and its Picture-in-Picture window) stays.
function queueLoadVideo(doc, value) {
  try {
    if (!["www.youtube-nocookie.com", "www.youtube.com"].includes(doc?.location?.hostname)) return false;
    const id = String(value?.id || ""), start = Number(value?.start) || 0;
    if (!/^[A-Za-z0-9_-]{11}$/.test(id) || !(start >= 0)) return false;
    const player = doc.getElementById("movie_player");
    const api = player?.wrappedJSObject || player;
    if (typeof api?.loadVideoById !== "function") return false;
    api.loadVideoById(id, start);
    return true;
  } catch (_) { return false; }
}

// Strict check for privileged or guarded queue starts. The general clock's
// best-effort ad flag intentionally has different failure semantics.
function queueAdStatus(doc) {
  try {
    if (typeof doc?.querySelector !== "function") return "ad-unknown";
    for (const selector of AD_ROOT_SELECTORS) if (doc.querySelector(selector)) return "ad";
    return "clear";
  } catch (_) { return "ad-unknown"; }
}

// A completed current document and a decoded current frame are observable
// readiness, not proof that a stream is fully downloaded or will play.
function queueDocumentReady(doc) {
  try { return !!doc && doc.readyState === "complete" && !!doc.defaultView &&
    doc.defaultView.closed !== true && doc.defaultView.document === doc; }
  catch (_) { return false; }
}
function queueMediaReady(doc, media) {
  return queueDocumentReady(doc) && media?.ownerDocument === doc && media.isConnected === true &&
    typeof media.currentSrc === "string" && !!media.currentSrc &&
    Number.isFinite(media.readyState) && media.readyState >= 2;
}

function queueAudioReady(media, muted, volume) {
  return (typeof muted !== "boolean" || media.muted === muted) &&
    (!Number.isFinite(volume) || (Number.isFinite(media.volume) && Math.abs(media.volume - volume) <= 0.01));
}

// Latch a real non-ad end event for the selected media. Polling can miss the
// short native ended flag; a pause near the end alone must not authorize autoplay.
function queueTrackNaturalEnd(actor, media) {
  if (!actor || !media || queueAdStatus(media.ownerDocument) !== "clear") return false;
  actor._queueEnds ??= new Map();
  let record = actor._queueEnds.get(media);
  if (!record && typeof media.addEventListener === "function" && typeof media.removeEventListener === "function") {
    record = { ended:false, src:"", blocked:false, handlers:[] };
    const clear = () => { record.ended = false; record.src = ""; };
    const playing = event => { if (event?.isTrusted === true) { clear(); record.blocked = false; } };
    const interrupted = () => { clear(); record.blocked = true; };
    const ended = event => {
      if (record.blocked || event?.isTrusted !== true || !media.isConnected || queueAdStatus(media.ownerDocument) !== "clear" || !media.currentSrc) return;
      record.ended = true; record.src = media.currentSrc;
    };
    try {
      for (const [type, listener] of [["ended", ended], ["playing", playing], ["seeking", interrupted], ["loadstart", interrupted], ["emptied", interrupted]]) {
        media.addEventListener(type, listener);
        record.handlers.push([type, listener]);
      }
      actor._queueEnds.set(media, record);
    } catch (_) {
      for (const [type, listener] of record.handlers) { try { media.removeEventListener(type, listener); } catch (_) {} }
      return false;
    }
  }
  if (record?.ended && record.src !== media.currentSrc) { record.ended = false; record.src = ""; }
  if (record?.blocked) return false;
  return media.ended === true || !!(record?.ended && record.src && record.src === media.currentSrc);
}

// Invoked only for an explicit trusted queue Play forwarded by the parent.
// Gecko can activate ancestors and same-origin descendants as well as this document;
// it does not target a single media element. No other playback is requested here.
function queueTrustedActivation(media, doc, authorized) {
  if (!authorized) return "not-authorized";
  if (!doc || media?.ownerDocument !== doc) return "stale";
  if (media.paused !== true) return "not-paused";
  // Unlike the general clock's best-effort ad flag, this privileged path must
  // not activate or play when the document cannot be checked at all.
  const ad = queueAdStatus(doc);
  if (ad !== "clear") return ad;
  try {
    if (typeof doc.notifyUserGestureActivation !== "function") return "unsupported";
    doc.notifyUserGestureActivation();
    return "requested";
  } catch (_) { return "refused"; }
}

// Queue-specific Play: never turn an audible refusal into a silent start.
// Other actor clients retain their existing toggle semantics.
function queueAudibleToggle(media, onRejected) {
  if (!media.paused) { media.pause(); return Promise.resolve("paused"); }
  if (adShowingIn(media.ownerDocument)) return Promise.resolve("ad");
  const reject = error => { if (onRejected) onRejected(error); return "refused"; };
  try { return Promise.resolve(media.play()).then(() => "requested", reject); }
  catch (error) { return Promise.resolve(reject(error)); }
}

// VQ-1.26: IS THE PROVIDER SHOWING AN AD RIGHT NOW?
//
// An ad shares the player's own media element, so `currentTime` and `duration` describe the AD while one plays: the
// resume checkpoint stored for the real video is the ad's clock, the progress bar jumps when the ad ends, and a paused
// or slow ad looks exactly like a player that failed to start. The actor cannot ask the provider -- there is no API --
// so this is a best-effort read of the class markers both providers put on their player root, and it says `false` when
// it finds nothing. That direction is deliberate: a false negative costs a wrong checkpoint (today's behaviour), while a
// false positive would hide a real failure warning, so the selector set is narrow and every one of them is a class the
// provider itself uses for its ad overlay.
//
// Not an ad blocker, and not a step toward one: nothing here hides, skips or refuses anything. It only tells the card
// "that clock is not the video's".
const AD_ROOT_SELECTORS = [
  ".html5-video-player.ad-showing",        // YouTube: the root while a pre-roll/mid-roll plays
  ".html5-video-player.ad-interrupting",   // YouTube: the same state during an interrupting ad
  "[data-a-target=\"player-ad-overlay\"]", // Twitch: the ad overlay node itself
  ".video-ad-overlay",                     // Twitch: older markup for the same thing
];
function adShowingIn(doc) {
  if (!doc || typeof doc.querySelector !== "function") return false;
  for (const selector of AD_ROOT_SELECTORS) {
    try {
      if (doc.querySelector(selector)) return true;
    } catch (_) {
      // A selector this document cannot run is not evidence of an ad; try the next one.
    }
  }
  return false;
}

// VQ-1.20: WHY THE EMBED REFUSED, as one of six words.
//
// The row said the actor "already returns `providerError`". It did not: no such name existed anywhere in this file, the
// actor reported what the media ELEMENT was doing and never read the page's failure text, so a refused embed and a slow
// one both arrived as "no media". This is that answer, built once, here, where the document is.
//
// Two rules the row states and this obeys:
//   - ONLY THE CLASS IS SENT. The embed's sentences are YouTube's copy, rendered in whatever language the embed chose;
//     borrowing them would put their wording, in their language, into our own i18n. The classifier reads a few stable
//     anchors and the reply carries one of six words.
//   - BEST EFFORT. The selectors are YouTube's and will change. When nothing matches the answer is `unknown`, which the
//     card treats as "a player that did not start" -- exactly what happened before this existed.
//
// `null` (not `unknown`) means "there is no error on the page": a working player must never be labelled. The order of the
// table is the order of the checks, and the FIRST match wins -- a private video's page also says "unavailable", so the
// more specific class has to come first.
const PROVIDER_ERROR_CLASSES = ['unavailable', 'age', 'embedding-disabled', 'private', 'region', 'unknown'];
const PROVIDER_ERROR_SELECTORS = [
  '.ytp-error-content-wrap-subreason',   // YouTube: the specific reason, when there is one
  '.ytp-error-content-wrap',             // YouTube: the error box
  '.ytp-error',                          // YouTube: the box's outer node
  '.html5-error-overlay',                // YouTube: older markup for the same box
  '[data-a-target="player-error"]',      // Twitch
];
// Matched lowercase, as substrings. `Error 150`/`Error 101` are the stable anchors for the two embedding classes: the
// player renders them in every language, while its sentences are translated.
const PROVIDER_ERROR_RULES = [
  ['embedding-disabled', ['playback on other websites has been disabled', 'embedding disabled',
    'error 150', 'error 101', 'not authorized to play it in an embedded player']],
  ['private', ['this video is private', 'private video', 'video has been removed by the uploader',
    'this video has been removed', 'account associated with this video has been terminated']],
  ['age', ['sign in to confirm your age', 'age-restricted', 'inappropriate for some users', 'age restricted']],
  ['region', ['not available in your country', 'not made this video available in your country',
    'blocked it in your country', 'in your country']],
  ['unavailable', ['this video is unavailable', 'video unavailable', 'this video is no longer available',
    'this video does not exist', 'video not found']],
];
function providerErrorClass(doc) {
  if (!doc || typeof doc.querySelector !== 'function') return null;
  const lines = [];
  for (const selector of PROVIDER_ERROR_SELECTORS) {
    try {
      for (const node of doc.querySelectorAll(selector)) {
        const text = String(node?.textContent || '').replace(/\s+/g, ' ').trim();
        if (text) lines.push(text);
      }
    } catch (_) {
      // A selector this document cannot run is not evidence of anything; try the next one.
    }
  }
  if (!lines.length) return null;
  const haystack = lines.join(' ').toLowerCase();
  for (const [name, needles] of PROVIDER_ERROR_RULES) {
    if (needles.some((needle) => haystack.includes(needle))) return name;
  }
  // There IS an error box and none of its anchors was recognised: report the uncertainty rather than the text.
  return 'unknown';
}

// One false claim is worse than a retry: only these classes are the provider's FINAL answer for this address, so only
// these may be treated as permanent (the queue's skip may act on them without waiting out a slow embed). A region lock
// depends on where the owner is and an age lock is solved by the full site, so neither belongs here.
const PROVIDER_ERROR_PERMANENT = new Set(['embedding-disabled', 'private', 'unavailable']);
function providerErrorIsPermanent(name) {
  return PROVIDER_ERROR_PERMANENT.has(String(name || ''));
}

// VQ-1.28: how long after this actor's own pause/seek a paused-at-the-end element stops counting as
// finished. Three seconds is the row's number, and it is short on purpose: the owner pauses, looks at
// the credits, and hits Next themselves -- the queue's job is only to not decide for them in that gap.
const FINISHED_QUIET_MS = 3000;

const audioCache = new WeakMap();
function hasVideoAudioTrack(media, cacheAudio = true) {
  // Track presence is independent of the viewer's mute and volume choices.
  try {
    if (media.srcObject?.getAudioTracks)
      return media.srcObject.getAudioTracks().length > 0;
    if (media.audioTracks) return media.audioTracks.length > 0;
    const key = media.currentSrc || media.src || "";
    const cached = audioCache.get(media);
    if (cacheAudio && cached?.key === key && Date.now() - cached.at < 30000)
      return cached.hasAudio;
    const hasAudio =
      typeof media.mozHasAudio === "boolean" ? media.mozHasAudio : true;
    if (cacheAudio) audioCache.set(media, { key, at: Date.now(), hasAudio });
    return hasAudio;
  } catch (_) {
    return false;
  }
}

function visibleCaptionText(node, doc) {
  if (node.nodeType === 3) return node.nodeValue || node.textContent || "";
  if (node.nodeType !== 1) return "";
  const style = doc.defaultView.getComputedStyle(node);
  if (
    node.hidden ||
    node.getAttribute("aria-hidden") === "true" ||
    style.display === "none" ||
    style.visibility === "hidden" ||
    style.visibility === "collapse" ||
    Number.parseFloat(style.opacity) === 0
  )
    return "";
  return Array.from(node.childNodes || [])
    .map((child) => visibleCaptionText(child, doc))
    .join("");
}

function captionText(doc, media = null) {
  try {
    media ??= doc?.querySelector("video");
    for (const track of media?.textTracks || []) {
      if (
        track.mode !== "showing" ||
        !["captions", "subtitles"].includes(track.kind)
      )
        continue;
      const cues = Array.from(track.activeCues || []);
      if (cues.length)
        return cues
          .map((cue) => cue.text || "")
          .join(" ")
          .replace(/\s+/g, " ")
          .slice(0, 1000);
    }
    const host = doc?.location?.hostname || "";
    if (
      host !== "youtube.com" &&
      !host.endsWith(".youtube.com") &&
      host !== "youtube-nocookie.com" &&
      !host.endsWith(".youtube-nocookie.com")
    )
      return "";
    const button = doc.querySelector(".ytp-subtitles-button");
    if (
      button &&
      button.getAttribute("aria-pressed") !== "true" &&
      !button.classList.contains("ytp-button-active")
    )
      return "";
    return Array.from(doc.querySelectorAll(".ytp-caption-segment"))
      .filter((el) => {
        for (let node = el; node; node = node.parentElement) {
          const style = doc.defaultView.getComputedStyle(node);
          if (
            node.hidden ||
            style.display === "none" ||
            style.visibility === "hidden" ||
            style.opacity === "0"
          )
            return false;
        }
        return true;
      })
      .map((el) => visibleCaptionText(el, doc).trim())
      .filter(Boolean)
      .join(" ")
      .replace(/\s+/g, " ")
      .slice(0, 1000);
  } catch (_) {
    return "";
  }
}

const frameStates = new WeakMap();
function stopFrameTracking(media) {
  const state = frameStates.get(media);
  if (!state) return;
  state.active = false;
  try {
    media.cancelVideoFrameCallback?.(state.callbackId);
  } catch (_) {}
  frameStates.delete(media);
}
function unchangedFrame(media, frameAware) {
  if (!frameAware || typeof media.requestVideoFrameCallback !== "function")
    return false;
  let state = frameStates.get(media);
  if (!state) {
    state = {
      presented: 0,
      seen: -1,
      callbackAt: 0,
      capturedAt: 0,
      active: true,
      callbackId: null,
    };
    frameStates.set(media, state);
    const tick = (_, metadata) => {
      if (!state.active || !media.isConnected) return;
      state.presented = metadata.presentedFrames;
      state.callbackAt = media.ownerDocument.defaultView.performance.now();
      state.callbackId = media.requestVideoFrameCallback(tick);
    };
    state.callbackId = media.requestVideoFrameCallback(tick);
  }
  const now = media.ownerDocument.defaultView.performance.now();
  if (
    state.seen === state.presented &&
    now - state.callbackAt < 250 &&
    now - state.capturedAt < 1000
  )
    return true;
  state.seen = state.presented;
  state.capturedAt = now;
  return false;
}

// Content-process source discovery for Zentral's sidebar video preview.
// It never changes playback unless the user presses a preview control.
/* @pure:queueTag */
// N12: this actor lives as long as its document. It keeps the FIRST load number it is told and echoes it with the
// document id, so a page from an older load can never claim to be the new one.
function queueReplyTag(actor, told, documentId, pathname) {
  if (told) actor._queueLoad ??= { generation: told.generation, videoId: told.videoId };
  if (!actor._queueLoad) return null;
  const own = /^\/embed\/(?!videoseries|live_stream)([A-Za-z0-9_-]{11})$/.exec(pathname || "");
  return { documentId, generation: actor._queueLoad.generation, videoId: own ? own[1] : actor._queueLoad.videoId };
}
/* @pure:end */
function queueTagged(actor, data, result) {
  if (!data?.queueLoad) return result;
  const attach = (reply) => (reply ? { ...reply, queueTag: queueReplyTag(actor, data.queueLoad,
    actor.manager?.innerWindowId || 0, actor.document?.location?.pathname) } : reply);
  return typeof result?.then === "function" ? result.then(attach) : attach(result);
}

export class ZentralVideoBridgeChild extends JSWindowActorChild {
  async receiveMessage(message) {
    authorizeExperiments(this.document, message.data);
    if (
      [
        "Ready",
        "Probe",
        "Preview",
        "Health",
        "ControlPreview",
        "ControlHealth",
      ].includes(message.name) &&
      !experimentsEnabled(this.document)
    )
      throw previewError(
        "disabled",
        "Experimental Video Bridge disabled in settings",
      );
    if (message.name === "Ready")
      return {
        build: EXPERIMENT_BUILD,
        helperId: EXPERIMENT_HELPER_ID,
        ready: !!this.document.body && this.document.readyState !== "loading",
        documentURI: this.document.documentURI,
        identity: previewIdentity(this.document),
      };
    if (message.name === "Probe")
      return probeSourceVideo(this.document, message.data);
    if (message.name === "ControlPreview") {
      this.controlRenderer ??= new ZentralVideoRenderer(this.document);
      return this.controlRenderer.start({
        ...message.data,
        sameDocument: true,
      });
    }
    if (message.name === "ControlHealth")
      return this.controlRenderer?.health() || { ok: false };
    if (message.name === "StopControl") {
      this.controlRenderer?.stop();
      return true;
    }
    if (message.name === "List") return this.list(message.data);
    // The queue's clock. Deliberately NOT `List`: Discovery depends on its size/readyState/
    // ended filters, and a finished or audio-only player must still report its state.
    if (message.name === "State") return queueTagged(this, message.data, this.state());
    if (message.name === "Control") return queueTagged(this, message.data, this.control(message.data));
    if (message.name === "ActivationSupport") {
      const data = message.data || {};
      if (typeof data.pageMediaKey !== "string" || typeof data.currentSrc !== "string") return null;
      return documentActivationSupport(this.document, this.elements?.get(data.id), data);
    }
    if (message.name === "Capture") return this.capture(message.data);
    if (message.name === "Caption")
      return captionText(this.document, this.elements?.get(message.data?.id));
    if (message.name === "Health")
      return this.renderer?.health() || { ok: false };
    if (message.name === "Preview") return this.preview(message.data);
    if (message.name === "StopPreview") {
      this.stopPreview();
      return true;
    }
    return null;
  }

  // One video, whatever its size or state. This is what the sidebar polls: it must keep
  // reporting after `ended` (so the queue can advance) and for a hidden/audio-only player
  // (so the bar keeps moving). It registers the element with the same id scheme as list(),
  // which is what lets `Control` act on the id we return.
  // VQ-1.28: when this actor last paused or seeked, per element. WeakMap, so a detached video
  // takes its stamp with it and nothing has to be swept.
  get selfActions() {
    return (this._selfActions ??= new WeakMap());
  }

  state() {
    const doc = this.document;
    if (!doc) return null;
    this.ids ??= new WeakMap();
    this.elements ??= new Map();
    this.nextId ??= 1;
    for (const [oldMedia, record] of this._queueEnds || []) {
      if (oldMedia.isConnected && oldMedia.ownerDocument === doc) continue;
      for (const [type, listener] of record.handlers) { try { oldMedia.removeEventListener(type, listener); } catch (_) {} }
      this._queueEnds.delete(oldMedia);
    }
    const videos = [];
    try {
      for (const media of doc.querySelectorAll("video")) {
        if (media.localName !== "video") continue;
        if (media.hasAttribute("data-zentral-preview-owned")) continue;
        videos.push(media);
      }
    } catch (_) {
      return null;
    }
    if (!videos.length) return null;
    // Prefer the one that is actually the player: playing first, then longest, then largest.
    const score = (media) => {
      const duration = Number.isFinite(media.duration) ? media.duration : 0;
      return (media.paused ? 0 : 1e9) + duration * 1000 + (media.videoWidth || 0) * (media.videoHeight || 0) / 1000;
    };
    const media = videos.reduce((best, entry) => (score(entry) > score(best) ? entry : best), videos[0]);
    let id = this.ids.get(media);
    if (!id) {
      id = this.nextId++;
      this.ids.set(media, id);
    }
    this.elements.set(id, media);
    // Keep a trusted, non-ad native end visible to the queue even if the
    // provider clears its ended flag and clock before the next state read.
    const naturalEnd = queueTrackNaturalEnd(this, media);
    return {
      // The id is what `Control` uses; it is the same id list() would hand out.
      id,
      // VQ-6.7: what this video is called. The same three places `list()` reads, in the same order, so a title learned
      // from the clock is the title discovery would have offered -- one source for both. A bare site name is the page
      // shell, so it is not returned as a title at all (the queue then keeps its placeholder).
      title: (() => {
        const label =
          media.getAttribute("aria-label") ||
          media.getAttribute("title") ||
          media.closest("[aria-label]")?.getAttribute("aria-label") ||
          doc.title ||
          "";
        const clean = String(label).replace(/\s+/g, " ").trim();
        return /^(YouTube|Twitch)$/i.test(clean) ? "" : clean.slice(0, 160);
      })(),
      videoId: "",
      pageMediaKey: pageMediaKey(media),
      currentSrc: media.currentSrc || "",
      currentTime: Number.isFinite(media.currentTime) ? media.currentTime : 0,
      duration: Number.isFinite(media.duration) ? media.duration : 0,
      live: media.duration === Infinity || mediaIsLive(media),
      paused: !!media.paused,
      ended: ZentralVideoBridgeChild.finished(media, this.selfActions.get(media) || 0) || naturalEnd,
      naturalEnd,
      // VQ-1.26: best effort, and the card is told so: when this is true the clock belongs to an ad, not to the entry.
      adShowing: adShowingIn(doc),
      playingId: queuePlayingId(doc),
      pictureInPicture: !!media.isCloningElementVisually,
      // VQ-1.20: why the embed refused, as one word, or `null` when it does not refuse. Cached for the same reason the
      // element is: a `State` read happens once a second and the error box does not change between two of them.
      providerError: (this._providerError ??= { id: 0, value: null }).id === id
        ? this._providerError.value
        : (this._providerError = { id, value: providerErrorClass(doc) }).value,
      muted: !!media.muted,
      volume: Number.isFinite(media.volume) ? media.volume : 1,
      playbackRate: Number.isFinite(media.playbackRate) ? media.playbackRate : 1,
      readyState: media.readyState || 0,
      queueDocumentReady: queueDocumentReady(doc),
      // VQ-1.29: when this actor last changed this element itself (a pause, a seek, or a settings write). The card uses it
      // to tell an answer that predates its own write from one that already reflects it -- the same clock `finished()` uses.
      selfActionAt: this.selfActions.get(media) || 0,
    };
  }

  list({ requireAudio = false, cacheAudio = true } = {}) {
    const doc = this.document;
    const win = this.contentWindow;
    if (!doc || !win) return [];
    this.ids ??= new WeakMap();
    this.elements ??= new Map();
    this.nextId ??= 1;
    const found = [];
    const live = new Set();

    for (const media of discoveryVideos(doc)) {
      if (
        media.hasAttribute("data-zentral-preview-owned") ||
        media.localName !== "video" ||
        media.ended ||
        media.readyState < 1
      )
        continue;
      const box = media.getBoundingClientRect();
      const x = Math.max(0, box.left);
      const y = Math.max(0, box.top);
      const width = Math.min(win.innerWidth, box.right) - x;
      const height = Math.min(win.innerHeight, box.bottom) - y;
      // Require decoded video frames; skip tiny decorative clips.
      if (
        media.videoWidth < 240 ||
        media.videoHeight < 135 ||
        (Number.isFinite(media.duration) &&
          media.duration > 0 &&
          media.duration < 8) ||
        (requireAudio && !hasVideoAudioTrack(media, cacheAudio))
      )
        continue;

      let id = this.ids.get(media);
      if (!id) {
        id = this.nextId++;
        this.ids.set(media, id);
      }
      this.elements.set(id, media);
      live.add(id);
      const label =
        media.getAttribute("aria-label") ||
        media.getAttribute("title") ||
        media.closest("[aria-label]")?.getAttribute("aria-label") ||
        doc.title ||
        "Video";
      let videoRef = null;
      try {
        const { ContentDOMReference } = ChromeUtils.importESModule(
          "resource://gre/modules/ContentDOMReference.sys.mjs",
        );
        videoRef = ContentDOMReference.get(media);
      } catch (_) {
        /* Snapshot / canvas capture can still work. */
      }
      found.push({
        id,
        videoRef,
        documentId: this.manager?.innerWindowId || 0,
        label: String(label).slice(0, 100),
        kind: "video",
        canClone: typeof media.cloneElementVisually === "function",
        canStream:
          typeof (media.captureStream || media.mozCaptureStream) === "function",
        canCanvasStream:
          typeof doc.createElement("canvas").captureStream === "function",
        rect: width > 0 && height > 0 ? { x, y, width, height } : null,
        score:
          (media.paused ? 0 : 10000000) +
          Math.max(0, width) * Math.max(0, height),
        paused: media.paused,
        muted: media.muted,
        currentTime: media.currentTime,
        live: media.duration === Infinity || mediaIsLive(media),
        duration: Number.isFinite(media.duration) ? media.duration : 0,
        currentSrc: media.currentSrc || "",
        pageMediaKey: pageMediaKey(media),
        width: media.videoWidth || 0,
        height: media.videoHeight || 0,
      });
    }
    for (const id of this.elements.keys())
      if (!live.has(id)) this.elements.delete(id);
    return found;
  }

  capture({
    id,
    captureWidth = 480,
    binary = false,
    frameAware = true,
    pageMediaKey: pageKey,
    currentSrc,
  } = {}) {
    const media = this.elements?.get(id);
    if (
      !validMediaRequest(media, { pageMediaKey: pageKey, currentSrc }) ||
      media.localName !== "video" ||
      media.readyState < 2
    )
      throw new Error("No decoded video frame available");
    if (unchangedFrame(media, frameAware)) return { unchanged: true };
    const maxDimension = Math.max(
      160,
      Math.min(640, Math.round(captureWidth) || 480),
    );
    const width = Math.max(
      1,
      Math.min(
        media.videoWidth,
        Math.round(
          (maxDimension * media.videoWidth) /
            Math.max(media.videoWidth, media.videoHeight),
        ),
      ),
    );
    const height = Math.max(
      1,
      Math.round((width * media.videoHeight) / media.videoWidth),
    );
    this.captureCanvas ??= this.document.createElement("canvas");
    if (
      this.captureCanvas.width !== width ||
      this.captureCanvas.height !== height
    ) {
      this.captureCanvas.width = width;
      this.captureCanvas.height = height;
    }
    this.captureContext ??= this.captureCanvas.getContext("2d", {
      alpha: false,
      willReadFrequently: true,
    });
    this.captureContext.drawImage(media, 0, 0, width, height);
    if (binary)
      return {
        pixels: this.captureContext.getImageData(0, 0, width, height).data
          .buffer,
        width,
        height,
      };
    return {
      url: this.captureCanvas.toDataURL("image/jpeg", 0.75),
      width,
      height,
    };
  }

  // "Finished" is not only the element's `ended` flag. A provider embed often ends by
  // returning to a paused element at the very end (YouTube's own overlay), and the flag is
  // gone before the next read; a video paused within the last second of its duration has
  // finished just as surely, and the queue must advance on it.
  //
  // VQ-1.28: that rule cannot stand alone. A deliberate pause at the credits -- or a seek to
  // the end followed by a pause -- is a paused element inside the same 0.75 s window, and it
  // was stored as watched and advanced the queue. The difference is not in the element's state
  // but in WHO stopped it, and the actor knows: every pause/seek it performs comes through
  // `control()`, so it can stamp the moment. A pause the owner made in the page never gets a
  // stamp. Hence the second argument: `selfActionAt` is the timestamp of the last pause/seek
  // THIS actor performed, and the paused-near-the-end rule is not allowed to fire within
  // FINISHED_QUIET_MS of it. The real `ended` flag is untouched -- a video that truly ends is
  // finished however it got there.
  static finished(media, selfActionAt = 0) {
    if (!media) return false;
    if (media.ended) return true;
    const duration = Number(media.duration);
    const now = Number(media.currentTime);
    if (!media.paused || !Number.isFinite(duration) || duration <= 0 ||
        !Number.isFinite(now) || now < duration - 0.75)
      return false;
    // Our own pause or seek put it there: the owner may be reading the credits.
    if (Number(selfActionAt) > 0 && Date.now() - Number(selfActionAt) < FINISHED_QUIET_MS)
      return false;
    return true;
  }

  async preview(data) {
    this.renderer ??= new ZentralVideoRenderer(this.document);
    return this.renderer.start(data);
  }

  stopPreview() {
    this.renderer?.stop();
  }

  didDestroy() {
    this.stopPreview();
    this.controlRenderer?.stop();
    for (const media of this.elements?.values() || []) stopFrameTracking(media);
    for (const [media, record] of this._queueEnds || [])
      for (const [type, listener] of record.handlers) { try { media.removeEventListener(type, listener); } catch (_) {} }
    this._queueEnds?.clear();
    this.elements?.clear();
    this.captureCanvas = this.captureContext = null;
  }

  control({ id, action, value, end, pageMediaKey: pageKey, currentSrc, queueAudible, queueActivate, queueExpectedPaused, queueAutoGuard, queueAutoActivate, queueAutoPermitted, queueExpectedVideoId, queueExpectedMuted, queueExpectedVolume } = {}) {
    const media = this.elements?.get(id);
    if (!validMediaRequest(media, { pageMediaKey: pageKey, currentSrc }))
      return null;
    if (queueAudible === true && media.ownerDocument !== this.document) return null;
    // VQ-1.28: stamp the two verbs that can create "paused at the very end" -- a pause (ours or
    // the owner's, both arrive here) and any seek. `finished()` then declines to call that a
    // finished video for FINISHED_QUIET_MS, so a stop at the credits is a stop.
    if (action === "toggle" || action === "pause" || action === "seek" ||
        action === "seekRelative" || action === "seekFraction" ||
        action === "seekTime")
      this.selfActions.set(media, Date.now());
    // VQ-1.29: a settings write is stamped too, and reported as `selfActionAt`. The card has just written a level into
    // this element; a `State` read that was already in flight when the write went out still describes the element as it
    // was, and learning that number would put the provider default back over the level the entry was given. The stamp is
    // what lets the card tell those two answers apart -- it is the same clock `finished()` already uses for the same
    // reason, "was this read before or after our own action?".
    const before = { volume: media.volume, rate: media.playbackRate };
    let looped = false;
    let queueRejection = "none", queueActivation = "not-requested";
    let queueAutoIdentity = "not-requested", queueAutoActivation = "not-requested";
    if (action === "playIfPausedAtStart" && queueAutoGuard === true) {
      if (!queueMediaReady(this.document, media) || !queueAudioReady(media, queueExpectedMuted, queueExpectedVolume)) return { queueAutoIdentity: "not-requested",
        queueAutoActivation: "not-ready", queueAutoPlayResult: "not-requested", queueAutoRejection: "none" };
      const ad = queueAdStatus(this.document);
      if (ad !== "clear") return { queueAutoIdentity: "not-requested", queueAutoActivation: ad };
      // Queue retries fail closed on unknown or changed provider identity; the
      // embed URL alone may still describe a previous in-page video.
      if (media.ownerDocument === this.document && typeof pageKey === "string" &&
          typeof currentSrc === "string" && !!currentSrc && media.paused === true &&
          media.ended === false && Number.isFinite(media.currentTime) && media.currentTime >= 0 && media.currentTime <= 0.25)
        queueAutoIdentity = queueYouTubeIdentity(this.document, media, queueExpectedVideoId);
      else queueAutoIdentity = "unknown";
      // The provider-owned identity getter is untrusted code; it may change the
      // document or media while it runs. Revalidate before any side effect.
      if (queueAutoIdentity === "match" &&
          (!queueMediaReady(this.document, media) || !queueAudioReady(media, queueExpectedMuted, queueExpectedVolume) || !validMediaRequest(media, { pageMediaKey: pageKey, currentSrc }) ||
           media.paused !== true || media.ended !== false || !Number.isFinite(media.currentTime) ||
           media.currentTime < 0 || media.currentTime > 0.25)) queueAutoIdentity = "unknown";
      // The provider getter may also change ad state before returning.
      const adAfterIdentity = queueAdStatus(this.document);
      if (adAfterIdentity !== "clear") return { queueAutoIdentity: queueAutoIdentity, queueAutoActivation: adAfterIdentity };
      if (queueAutoIdentity === "match" && queueAutoActivate === true)
        queueAutoActivation = queueTrustedActivation(media, this.document, true);
      // With the owner's site autoplay permission a plain play() needs no activation, so an identity the
      // embed cannot report ("unknown") no longer blocks it. A reported MISMATCH still does.
      const identityOk = queueAutoIdentity === "match" || (queueAutoPermitted === true && queueAutoIdentity === "unknown");
      if (!identityOk || queueAutoActivation === "ad" || queueAutoActivation === "ad-unknown")
        return { queueAutoIdentity: queueAutoIdentity, queueAutoActivation: queueAutoActivation,
          queueAutoPlayResult: "not-requested", queueAutoRejection: "none" };
      return queueAutoPlayAttempt(media).then(outcome => ({
        queueAutoIdentity: queueAutoIdentity, queueAutoActivation: queueAutoActivation,
        queueAutoPlayResult: outcome.result, queueAutoRejection: outcome.rejection,
      }));
    }
    if (action === "toggle" && queueAudible === true && typeof queueExpectedPaused === "boolean" &&
        queueExpectedPaused !== media.paused)
      return { queuePlayResult: "state-changed", queuePlayRejection: "none", queueActivationResult: "not-requested",
        paused: media.paused, muted: media.muted, currentTime: media.currentTime,
        duration: Number.isFinite(media.duration) ? media.duration : 0,
        volume: media.volume, playbackRate: media.playbackRate, selfActionAt: this.selfActions.get(media) || 0 };
    if (action === "toggle" && queueAudible === true && queueActivate === true &&
        media.ownerDocument === this.document && typeof pageKey === "string" &&
        typeof currentSrc === "string" && !!currentSrc)
      queueActivation = queueTrustedActivation(media, this.document, true);
    if (queueActivation === "ad-unknown")
      return { queuePlayResult: "ad", queuePlayRejection: "none", queueActivationResult: queueActivation,
        paused: media.paused, muted: media.muted, currentTime: media.currentTime,
        duration: Number.isFinite(media.duration) ? media.duration : 0,
        volume: media.volume, playbackRate: media.playbackRate, selfActionAt: this.selfActions.get(media) || 0 };
    let qualityApplied = false;
    let videoLoaded = false;
    switch (action) {
      case "playIfPausedAtStart":
        // Recheck at execution time: the provider or owner may have started the video since State.
        // Never pause, unmute or fall back to a muted start if Gecko refuses the request.
        if (media.paused === true && media.ended === false && Number.isFinite(media.currentTime) &&
            media.currentTime >= 0 && media.currentTime <= 0.25 && !adShowingIn(media.ownerDocument))
          media.play().catch(() => {});
        break;
      case "toggle":
        if (queueAudible === true) return queueAudibleToggle(media, error => { queueRejection = queuePlayRejection(error); }).then(queuePlayResult => { return {
          queuePlayResult: queuePlayResult, queuePlayRejection: queueRejection, queueActivationResult: queueActivation, paused: media.paused, muted: media.muted,
          currentTime: media.currentTime,
          duration: Number.isFinite(media.duration) ? media.duration : 0,
          volume: media.volume, playbackRate: media.playbackRate,
          selfActionAt: this.selfActions.get(media) || 0,
        }; });
        if (!media.paused) { media.pause(); break; }
        // A message carries no user activation into this document, so an AUDIBLE play() is
        // refused by the autoplay policy and the button looks dead (the owner's "our play
        // button doesn't work", with the provider's own button then over the picture).
        // A muted play() is allowed; the reply reports `muted` so the card can say so.
        media.play().catch(() => { media.muted = true; media.play().catch(() => {}); });
        break;
      case "playMuted":
        media.muted = true;
        media.play().catch(() => {});
        break;
      case "unmute":
        media.muted = false;
        break;
      case "mute":
        // A source-mute handoff is an absolute request; an ordinary button remains a toggle.
        media.muted = typeof value === "boolean" ? value : !media.muted;
        break;
      case "volumeRelative":
        if (Number.isFinite(value)) {
          media.volume = Math.max(
            0,
            Math.min(1, media.volume + Math.max(-1, Math.min(1, value))),
          );
          if (value > 0) media.muted = false;
        }
        break;
      // VQ-1.29: the absolute setters. A queue is one listening session, and the level the owner set on item 1 has to be
      // item 2's opening level. The two relative actions above cannot express that: they step from whatever the NEW
      // element happens to hold, and the element rounds each step, so replaying one "set 0.7" as a stream of small steps
      // lands somewhere near 0.7 and drifts a little further every entry. One write of the number itself does not.
      case "setVolume":
        if (Number.isFinite(value)) {
          media.volume = Math.max(0, Math.min(1, value));
          // A positive level is an audible choice, so it clears a mute left by the previous entry -- the same rule
          // `volumeRelative` follows. A `0` is silent either way and does not get to unmute anything.
          if (value > 0) media.muted = false;
        }
        break;
      case "loadVideo":
        videoLoaded = queueLoadVideo(media.ownerDocument, value);
        break;
      case "setQuality":
        qualityApplied = queueSetQuality(media.ownerDocument, value);
        break;
      case "setRate":
        if (Number.isFinite(value))
          media.playbackRate = Math.max(0.25, Math.min(4, value));
        break;
      case "rateRelative":
        if (Number.isFinite(value))
          media.playbackRate = Math.max(
            0.25,
            Math.min(4, media.playbackRate + Math.max(-1, Math.min(1, value))),
          );
        break;
      case "seekFraction":
        if (
          Number.isFinite(value) &&
          Number.isFinite(media.duration) &&
          media.duration > 0
        )
          media.currentTime = Math.max(
            0,
            Math.min(
              media.duration - 0.01,
              media.duration * Math.max(0, Math.min(1, value)),
            ),
          );
        break;
      case "seekRelative":
        if (Number.isFinite(value) && Number.isFinite(media.duration))
          media.currentTime = Math.max(
            0,
            Math.min(media.duration, media.currentTime + value),
          );
        break;
      // Re-check the live element at command time: a pause, ad or seek after the
      // chrome poll must not turn into an unsolicited restart or rewind.
      case "loopSeek": {
        const finished = ZentralVideoBridgeChild.finished(media, this.selfActions.get(media) || 0);
        if (!Number.isFinite(value) || !Number.isFinite(end) || !Number.isFinite(media.duration) ||
            value < 0 || end <= value || media.currentTime < end || adShowingIn(media.ownerDocument) ||
            (media.paused && !finished)) break;
        const restart = media.paused;
        media.currentTime = Math.max(0, Math.min(media.duration, value));
        this.selfActions.set(media, Date.now());
        looped = true;
        if (restart) media.play().catch(() => { media.muted = true; media.play().catch(() => {}); });
        break;
      }
      case "seek":
        if (Number.isFinite(value) && Number.isFinite(media.duration))
          media.currentTime = Math.max(0, Math.min(media.duration, value));
        break;
      // The player's bar reads through us: one reply carries the whole clock, so the
      // sidebar does not need a separate polling round-trip per tick.
      case "state":
      case "seekTime":
        break;
    }
    // VQ-1.29: ONE stamp for either kind of self-action -- a transport pause/seek (stamped above, where the action is
    // known) or a settings write that actually moved the element. Reported in ms on the same clock `selfActions` holds,
    // so a later `State` answer can be compared against it.
    if (media.volume !== before.volume || media.playbackRate !== before.rate)
      this.selfActions.set(media, Date.now());
    return {
      paused: media.paused,
      muted: media.muted,
      currentTime: media.currentTime,
      live: media.duration === Infinity || mediaIsLive(media),
      duration: Number.isFinite(media.duration) ? media.duration : 0,
      volume: media.volume,
      playbackRate: media.playbackRate,
      selfActionAt: this.selfActions.get(media) || 0,
      looped: looped,
      queueAutoIdentity: queueAutoIdentity,
      queueAutoActivation: queueAutoActivation,
      qualityApplied: qualityApplied,
      videoLoaded: videoLoaded,
    };
  }
}

export { ZentralVideoBridgeChild as ZentralVideoBridgeV12_4a4f1a02e13063aaChild };
export { providerErrorClass as providerErrorClassV12_4a4f1a02e13063aa };

// Fresh actor identity for the resolved resource mapping; retain the old export
// for windows still running the previous copy during a hot reload.
export { ZentralVideoBridgeChild as ZentralVideoBridgeV12Resolved_4a4f1a02e13063aaChild };
