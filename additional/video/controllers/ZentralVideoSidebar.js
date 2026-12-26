/*
 * ZENTRAL FILE GUIDE - additional/video/controllers/ZentralVideoSidebar.js
 *
 * Purpose: Creates video card, source selector/buttons, seek/progress synchronization and
 *   compact/pinned/hidden UI state.
 * Interaction / execution: VideoPreview injects Discovery source identity, Rendering and Transport
 *   operations plus scheduling/visibility callbacks. VideoSettings/Diagnostics refresh card status and
 *   method lists.
 * Ownership / failure: Sidebar DOM/state belongs to the VideoPreview instance. Suspend owned hidden
 *   receivers and pair progress synchronization with resetProgressSync; Scheduling/owner cleanup stops
 *   timers.
 * Registration: video/ZentralVideoSidebar
 * Loaded/created by: additional/video/ZentralVideoPreview.uc.js
 * Returned factory API: cancelResize; control; directControl; fitPicture; mount; progressVisible; refreshCard;
 *   refreshMethodStatus; refreshPlaybackStatus; refreshProgress; refreshSettingList; renderOptions;
 *   renderSidebarSources; resetProgressSync; select; setAutoHeight; setButtonIcon; setVideoHidden;
 *   showState; suspendHiddenReceiver; syncProgressState; toggleCompactCard; togglePin;
 *   updateProgressFromHealth; updateSeekProgress; wakePaint
 * Injected deps state/callbacks used: ACTOR; AUTO_HEIGHT_BUTTON_PREF; BUILD; CAPTIONS_PREF;
 *   COMPACT_BUTTON_PREF; COMPACT_STATE_PREF; DIRECT_DISCOVERY_NOTICE; DISPLAY_CAP_PREF; FRAMING_PREF;
 *   HEIGHT_PREF; HIDE_BUTTON_PREF; IDLE_TIMER_PREF; LIVE_MODES; PERF_DIAG_PREF; PIN_BUTTON_PREF;
 *   PROGRESS_REFRESH_MS; RENDER_MODES; STRICT_MODE_PREF; SUSPEND_HIDDEN_PREF; Services; VIDEO_HIDDEN_PREF;
 *   adaptiveWidth; autoShowVideo; box; browserReports; canOpenSourceTab; canvas; caption; captionNode;
 *   captionText; captureRateTenths; captureWorkMs; cardCompact; clearCaptionWatch; compactPaused;
 *   compactResumeSource; controlBar; cropStates; current; diagnostics; discoveryChoice; discoveryLocks;
 *   discoveryWinner; disposed; enabled; experimentalBridgeDisabled; fastCaptures; featureOn; fillWidth;
 *   framingChoice; healthIntervalMs; heightPx; hiddenByLayout; hideMutedDuplicates; injectSetting;
 *   lastExperiment; limited; methodDescription; methodName; methodState; metrics; muteButton;
 *   nativePreviewDeferred; nextStillCapture; paint; pauseWhenCompactHidden; picture; pictureObserver; pinnedSource; playButton;
 *   powerOn; previewAutoSelected; previewBrowser; previewMode; previewModeNotice; previewTransitionReason;
 *   previewVisible; progressBusy; progressEpoch; progressNextAt; progressSourceKey; query; radiusPx;
 *   refreshCaption; refreshRendererOptions; renderBusy; rendererChoice; resetRendering; sameSource; scan;
 *   scanIntervalMs; scanTimer; seekBar; selectedModeOnly; setCaption; slowCaptures; sourceCapabilities;
 *   sourceCertainlyHidden; sourceKey; sourceLabel; sourceList; sourceVisibilityBlocked; sources;
 *   testingAll; updatePaintTimer; validMediaRequest; videoHidden; visibilityObserver; wakeTimer;
 *   widthPercent
 * Contract fields assigned here: deps.adaptiveWidth; deps.box; deps.box._autoButton;
 *   deps.box._autoButton.hidden; deps.box._compactButton; deps.box._compactButton.hidden;
 *   deps.box._compactButton.title; deps.box._framingButton; deps.box._framingButton.hidden;
 *   deps.box._framingButton.title; deps.box._grip; deps.box._grip.hidden; deps.box._hideButton;
 *   deps.box._nextButton; deps.box._nextButton.hidden; deps.box._openButton; deps.box._openButton.hidden;
 *   deps.box._pinButton; deps.box._pinButton.hidden; deps.box._pinButton.title; deps.box.hidden;
 *   deps.box.id; deps.canvas; deps.canvas.height; deps.canvas.width; deps.caption; deps.caption.className;
 *   deps.caption.style.cssText; deps.caption.textContent; deps.caption.title; deps.captionNode;
 *   deps.captionNode.className; deps.captionNode.hidden; deps.captureWorkMs; deps.cardCompact;
 *   deps.compactResumeSource; deps.controlBar; deps.controlBar.hidden; deps.current;
 *   deps.current.data.currentTime; deps.current.data.duration; deps.diagnostics.anchor; deps.fastCaptures;
 *   deps.heightPx; deps.muteButton; deps.muteButton.hidden; deps.muteButton.textContent;
 *   deps.muteButton.title; deps.muteButton.type; deps.nextStillCapture; deps.picture;
 *   deps.picture.className; deps.picture.hidden; deps.pictureObserver; deps.pinnedSource; deps.playButton;
 *   deps.playButton.hidden; deps.playButton.textContent; deps.playButton.title; deps.playButton.type;
 *   deps.previewAutoSelected; deps.previewModeNotice; deps.previewModeNotice.hidden;
 *   deps.previewModeNotice.style.cssText; deps.previewModeNotice.textContent; deps.progressBusy;
 *   deps.progressEpoch; deps.progressNextAt; deps.progressSourceKey; deps.seekBar; deps.seekBar.className;
 *   deps.seekBar.hidden; deps.seekBar.max; deps.seekBar.min; deps.seekBar.title; deps.seekBar.type;
 *   deps.seekBar.value; deps.slowCaptures; deps.sourceCapabilities; deps.sourceCapabilities.className;
 *   deps.sourceCapabilities.textContent; deps.sourceCapabilities.title; deps.sourceList;
 *   deps.sourceList.className; deps.sourceList.hidden; deps.sourceList.scrollTop; deps.videoHidden;
 *   deps.visibilityObserver; deps.wakeTimer
 * Literal DOM event subscriptions: change; click; contextmenu; dblclick; lostpointercapture; pointerdown;
 *   pointermove
 *
 * Resize lifecycle: cancelResize releases the grip pointer and transient listeners without saving during teardown.
 *   Pointerup/cancel/lostcapture and window blur end an ordinary gesture; VideoPreview.destroy calls cancelResize.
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
  window.ZentralModuleLoader.load(
    "additional/video/controllers/ZentralVideoCaptionLayout.js",
    { owner: "video", optional: true },
  );
  window.ZentralModuleLoader.load(
    "additional/video/controllers/ZentralVideoEnlarge.js",
    { owner: "video", optional: true },
  );
  window.ZentralModuleLoader.define(
    "video/ZentralVideoSidebar",
    function (deps) {
      const t = deps.text || (label => label);
      const captionLayout = window.ZentralModuleLoader.create(
        "video/caption-layout",
        undefined,
        { optional: true },
      ) || {
        visiblePref: "zen.workspace.zentral.video_preview.captions_visible",
        apply() {},
        invalidate() {},
        isActive: () => false,
        sync({ captionNode }) {
          if (captionNode) captionNode.hidden = true;
        },
      };
      let lastEnlargedState = false;
      // VideoPreview functions only once its own file has evaluated, so the assignment is
      // deferred until then. The queue uses these to open/close the same enlarged card.
      const publishEnlargeHandles = () => {
        deps.openEnlarged = () => enlarged.open?.();
        deps.closeEnlargedAction = () => enlarged.close?.();
        // VQ-6.16: the controller ITSELF, not a wrapper. The queue card asks it for `toggleFullscreen()` so both enlarged
        // surfaces share one fullscreen state machine (`ownedFullscreen`, the Escape order, the button's own title) --
        // the reason the queue's delegation was dead code was that nobody published this.
        deps.enlargedController = enlarged;
      };
      const enlarged = window.ZentralModuleLoader.create(
        "video/enlarge",
        {
          getSourceKey: () =>
            deps.current ? deps.sourceKey(deps.current) : "",
          control: (action, value) => control(action, value),
          onControls: () => syncProgressState(),
          onWindowResize: (active) => {
            if (active) {
              deps.updatePaintTimer(false);
              resetProgressSync();
            } else {
              captionLayout.invalidate(deps.captionNode);
              captionLayout.sync({
                box: deps.box,
                captionNode: deps.captionNode,
                text: deps.captionText,
                active: captionLayout.isActive(deps),
              });
              if (deps.featureOn(deps.DISPLAY_CAP_PREF))
                deps.nextStillCapture = 0;
              wakePaint();
              syncProgressState();
            }
          },
          canOpen: () =>
            !!deps.previewMode &&
            !!deps.current?.browser?.isConnected &&
            !deps.nativePreviewDeferred() &&
            deps.previewVisible(),
          getRatio: () => {
            const d = deps.current?.data;
            return (
              (d?.displayWidth || d?.width || 16) /
              (d?.displayHeight || d?.height || 9)
            );
          },
          Services,
          onLayout: () => {
            const nowEnlarged = enlarged.isOpen();
            if (nowEnlarged !== lastEnlargedState) {
              lastEnlargedState = nowEnlarged;
              refreshCard();
            }
            captionLayout.invalidate(deps.captionNode);
            wakePaint();
            syncProgressState();
          },
          onReturn: () =>
            window.dispatchEvent(new Event("zentral-video-enlarge-return")),
        },
        { optional: true },
      ) || {
        isOpen: () => false,
        mount() {},
        sync() {},
        close() {},
        destroy() {},
      };
      let pictureSettle = null, feedbackTimer = null, idleNoticeTimer = null, idleNotice = "", finishResize = null,
        seeking = false,
        progressTimer = null;
      function cancelResize(destroy = false) {
        if (destroy) {
          clearTimeout(feedbackTimer); clearTimeout(pictureSettle); clearTimeout(idleNoticeTimer);
          enlarged.destroy();
          clearTimeout(progressTimer);
          progressTimer = null;
        }
        finishResize?.({ cancel: true });
      }
      function watchFailed(label, error) { console.warn("[Zentral video] " + label, error); }
      function mount() {
        if (deps.disposed || !deps.enabled() || deps.compactPaused) return;
        if (enlarged.isOpen()) return;
        const visibleParent = (element) => {
          for (
            let parent = element?.parentElement;
            parent;
            parent = parent.parentElement
          )
            if (getComputedStyle(parent).display === "none") return false;
          return true;
        };
        const controls = [
          "zen-media-controls-toolbar",
          "zen-sidebar-bottom-buttons",
          "tabbrowser-tabs",
          "vertical-tabs",
        ]
          .map((id) => document.getElementById(id))
          .find((node) => node?.parentNode && visibleParent(node));
        if (!controls?.parentNode) {
          deps.diagnostics.anchor = "No visible Zen sidebar anchor found";
          return;
        }
        deps.diagnostics.anchor = controls.id;
        if (!deps.box) {
          deps.box = document.createElement("div");
          deps.box.id = "zentral-video-preview";
          deps.box.hidden = true;
          // Restart cheap progress state queries only when controls are shown.
          deps.box.addEventListener("focusin", syncProgressState);
          deps.box.setAttribute("aria-label", "Playing video preview");
          // VQ-6.17: the drop strip. It exists from the first build (hidden) so a drag over the card has something to
          // paint, and it is the WHOLE drop target: no separate hit area, no overlay, nothing that has to be measured.
          // Hidden means `data-drop-target` is absent, so nothing about it costs a paint while idle.
          const dropHint = document.createElement("div");
          dropHint.className = "zentral-video-preview-drop-hint";
          dropHint.setAttribute("role", "status");
          dropHint.hidden = true;
          deps.box._dropHint = dropHint;
          deps.picture = document.createElement("div");
          deps.picture.className = "zentral-video-preview-picture";
          deps.canvas = document.createElement("canvas");
          deps.picture.appendChild(deps.canvas);
          deps.captionNode = document.createElement("div");
          deps.captionNode.className = "zentral-video-preview-subtitles";
          deps.captionNode.hidden = true;
          deps.picture.appendChild(deps.captionNode);
          deps.previewModeNotice = document.createElement("div");
          deps.previewModeNotice.setAttribute("role", "status");
          deps.previewModeNotice.style.cssText =
            "position:absolute;inset:0;z-index:5;background:var(--zl-video-canvas,#111);color:var(--zl-video-text,white);padding:12px;align-items:center;justify-content:center;text-align:center;font:12px sans-serif;pointer-events:none";
          deps.previewModeNotice.hidden = true;
          deps.picture.appendChild(deps.previewModeNotice);
          deps.pictureObserver = new ResizeObserver(() => {
            if (deps.box?.hasAttribute("data-window-resizing")) return;
            clearTimeout(pictureSettle);
            if (!deps.current || deps.disposed) return;
            // CSS scales the existing surface during a sidebar animation. Only request
            // a newly sized capture once the box settles, not once per observer delivery.
            pictureSettle = setTimeout(() => {
              pictureSettle = null;
              if (deps.disposed || !deps.current || deps.box?.hasAttribute("data-window-resizing")) return;
              captionLayout.invalidate(deps.captionNode);
              if (deps.featureOn(deps.DISPLAY_CAP_PREF)) deps.nextStillCapture = 0;
              wakePaint();
            }, 100);
          });
          deps.pictureObserver.observe(deps.picture);
          deps.sourceList = document.createElement("div");
          deps.sourceList.className = "zentral-video-preview-sources";
          deps.sourceList.setAttribute("role", "listbox");
          deps.sourceList.setAttribute(
            "aria-label",
            "Detected videos; click one to preview",
          );
          deps.sourceCapabilities = document.createElement("span");
          deps.sourceCapabilities.className =
            "zentral-video-preview-capabilities";
          deps.controlBar = document.createElement("div");
          const bar = deps.controlBar;
          bar.className = "zentral-video-preview-bar";
          deps.caption = document.createElement("span");
          deps.caption.className = "zentral-video-preview-caption";
          deps.playButton = document.createElement("button");
          deps.playButton.type = "button";
          deps.playButton.title = "Play or pause source";
          deps.playButton.addEventListener("click", () => control("toggle"));
          deps.muteButton = document.createElement("button");
          deps.muteButton.type = "button";
          deps.muteButton.title = "Mute or unmute source";
          deps.muteButton.addEventListener("click", () => control("mute"));
          deps.seekBar = document.createElement("input");
          deps.seekBar.type = "range";
          deps.seekBar.className = "zentral-video-preview-seek";
          deps.seekBar.min = "0";
          deps.seekBar.max = "1000";
          deps.seekBar.value = "0";
          deps.seekBar.title = "Seek video or audio";
          deps.seekBar.setAttribute("aria-label", "Seek video or audio");
          for (const type of ["pointerdown", "keydown"])
            deps.seekBar.addEventListener(type, () => {
              seeking = true;
            });
          for (const type of ["pointerup", "pointercancel", "keyup", "blur"])
            deps.seekBar.addEventListener(type, () => {
              seeking = false;
            });
          deps.seekBar.addEventListener("change", () => {
            seeking = false;
            const duration = deps.current?.data?.duration;
            if (Number.isFinite(duration) && duration > 0)
              control("seek", (Number(deps.seekBar.value) / 1000) * duration);
          });
          const next = document.createElement("button");
          next.type = "button";
          next.title = "Next detected source";
          next.textContent = "⇄";
          next.addEventListener("click", () => {
            if (deps.sources.length < 2) return;
            const index = deps.sources.findIndex((item) =>
              deps.sameSource(item, deps.current),
            );
            select(deps.sources[(index + 1) % deps.sources.length]);
          });
          const open = document.createElement("button");
          open.type = "button";
          open.title = "Open source tab";
          open.textContent = "↗";
          open.addEventListener("click", () => {
            if (deps.canOpenSourceTab(deps.current))
              gBrowser.selectedTab = deps.current.tab;
          });
          bar.append(
            deps.playButton,
            deps.caption,
            deps.muteButton,
            next,
            open,
          );
          const grip = document.createElement("div");
          grip.className = "zentral-video-preview-resize";
          grip.setAttribute("role", "separator");
          grip.title =
            "Drag up/down to change video height; double-click for Auto height";
          grip.addEventListener("pointerdown", (event) => {
            if (event.button !== 0) return;
            cancelResize();
            const pointerId = event.pointerId;
            const startY = event.clientY;
            const initial =
              deps.heightPx ||
              deps.picture.getBoundingClientRect().height ||
              180;
            try {
              grip.setPointerCapture(pointerId);
            } catch (_) {
              return;
            }
            let frame = null, nextHeight = null;
            const flush = () => {
              frame = null;
              if (nextHeight !== null && deps.heightPx !== nextHeight) { deps.heightPx = nextHeight; fitPicture(); }
            };
            const move = (e) => {
              if (e.pointerId !== pointerId) return;
              nextHeight = Math.round(Math.max(90, Math.min(800, initial + e.clientY - startY)));
              if (frame === null) frame = window.requestAnimationFrame(flush);
            };
            const end = (e) => {
              if (e?.pointerId != null && e.pointerId !== pointerId) return;
              if (finishResize !== end) return;
              finishResize = null;
              if (frame !== null) window.cancelAnimationFrame(frame);
              if (!e?.cancel) flush();
              grip.removeEventListener("pointermove", move);
              grip.removeEventListener("lostpointercapture", end);
              grip.removeEventListener("pointerup", end);
              grip.removeEventListener("pointercancel", end);
              window.removeEventListener("blur", end);
              try {
                if (grip.hasPointerCapture(pointerId))
                  grip.releasePointerCapture(pointerId);
              } catch (error) { watchFailed('mount: release resize pointer', error); }
              if (e?.cancel || nextHeight === null) return;
              deps.Services.prefs.setIntPref(deps.HEIGHT_PREF, deps.heightPx);
              deps.injectSetting();
            };
            finishResize = end;
            grip.addEventListener("pointermove", move);
            grip.addEventListener("lostpointercapture", end);
            grip.addEventListener("pointerup", end);
            grip.addEventListener("pointercancel", end);
            window.addEventListener("blur", end);
            event.preventDefault();
          });
          grip.addEventListener("dblclick", () => {
            setAutoHeight();
          });
          const hideButton = document.createElement("button");
          hideButton.type = "button";
          hideButton.className = "zentral-video-preview-hide";
          hideButton.addEventListener("click", () =>
            setVideoHidden(!deps.videoHidden),
          );
          const autoButton = document.createElement("button");
          autoButton.type = "button";
          autoButton.className = "zentral-video-preview-auto";
          setButtonIcon(autoButton, "auto");
          autoButton.title = "Restore automatic video height";
          autoButton.setAttribute("aria-label", autoButton.title);
          autoButton.addEventListener("click", setAutoHeight);
          const framingButton = document.createElement("button");
          framingButton.type = "button";
          framingButton.className = "zentral-video-preview-framing";
          framingButton.textContent = "▣";
          framingButton.style.touchAction = "none";
          framingButton.addEventListener("contextmenu", (event) =>
            event.preventDefault(),
          );
          let framingHold = null;
          let heldFraming = false;
          framingButton.addEventListener("pointerdown", (event) => {
            if (event.button !== 0) return;
            heldFraming = false;
            clearTimeout(framingHold);
            framingHold = setTimeout(() => {
              framingHold = null;
              heldFraming = true;
              deps.Services.prefs.setStringPref(deps.FRAMING_PREF, "contain");
              deps.cropStates.clear();
              if (deps.current?.data) {
                delete deps.current.data.displayWidth;
                delete deps.current.data.displayHeight;
              }
              fitPicture();
              deps.nextStillCapture = 0;
              if (deps.LIVE_MODES.includes(deps.previewMode))
                deps.resetRendering();
              deps.paint();
              refreshCard();
              deps.injectSetting();
            }, 650);
          });
          for (const type of ["pointerup", "pointercancel", "pointerleave"])
            framingButton.addEventListener(type, () => {
              clearTimeout(framingHold);
              framingHold = null;
            });
          framingButton.addEventListener("click", (event) => {
            if (heldFraming) {
              event.preventDefault();
              heldFraming = false;
              return;
            }
            deps.Services.prefs.setStringPref(deps.FRAMING_PREF, "auto");
            if (deps.current)
              deps.cropStates.set(deps.sourceKey(deps.current), {
                checkNow: true,
              });
            if (deps.current?.data) {
              delete deps.current.data.displayWidth;
              delete deps.current.data.displayHeight;
            }
            fitPicture();
            deps.nextStillCapture = 0;
            if (deps.LIVE_MODES.includes(deps.previewMode))
              deps.resetRendering();
            deps.paint();
            refreshCard();
            deps.injectSetting();
          });
          const pinButton = document.createElement("button");
          pinButton.type = "button";
          pinButton.className = "zentral-video-preview-pin";
          setButtonIcon(pinButton, "pin");
          pinButton.addEventListener("click", togglePin);
          const subsButton = document.createElement("button");
          subsButton.type = "button";
          subsButton.className = "zentral-video-preview-subs";
          setButtonIcon(subsButton, "subsOn");
          subsButton.addEventListener("click", () => {
            const prefs = deps.Services.prefs;
            prefs.setBoolPref(
              captionLayout.visiblePref,
              !prefs.getBoolPref(captionLayout.visiblePref, true),
            );
            refreshCard();
            deps.refreshCaption?.();
          });
          const compactButton = document.createElement("button");
          compactButton.type = "button";
          compactButton.className = "zentral-video-preview-compact";
          setButtonIcon(compactButton, "compact");
          compactButton.addEventListener("click", toggleCompactCard);
          bar.append(
            autoButton,
            framingButton,
            hideButton,
            subsButton,
            pinButton,
            compactButton,
          );
          // Enlarged controls reuse the existing source list and transport owner.
          const sourceMenuButton = document.createElement("button");
          sourceMenuButton.type = "button";
          sourceMenuButton.className = "zentral-video-large-only";
          sourceMenuButton.textContent = "▴";
          sourceMenuButton.title = "Select video source";
          sourceMenuButton.setAttribute("aria-label", "Select video source");
          sourceMenuButton.setAttribute("aria-haspopup", "listbox");
          sourceMenuButton.setAttribute("aria-expanded", "false");
          sourceMenuButton.addEventListener("click", () => {
            const open = deps.box.toggleAttribute("data-source-menu");
            sourceMenuButton.setAttribute("aria-expanded", String(open));
          });
          bar.append(sourceMenuButton);
          // -10 s / +10 s exist EXACTLY ONCE per picture. A video source already gets the
          // queue's own edge strips, so the sidebar creates none for it (the owner's
          // "two sets of them"); other sources keep the pair in the bar.
          const skipButtons = [];
          const wantsSkip = deps.current?.data.kind !== "video" || !!deps.videoHidden;
          for (const seconds of wantsSkip ? [-10, 10] : []) {
            const button = document.createElement("button");
            button.type = "button";
            button.className =
              "zentral-video-preview-skip " +
              (seconds < 0
                ? "zentral-video-preview-skip-back"
                : "zentral-video-preview-skip-forward");
            // No text on purpose: the arrow is CSS, drawn only while the strip is hovered.
            // As text it painted permanently and the generic 26 px button rule put it under
            // the enlarge corner buttons (the owner: arrows "visible all the time").
            button.textContent = "";
            button.title =
              seconds < 0 ? "Back 10 seconds" : "Forward 10 seconds";
            button.setAttribute("aria-label", button.title);
            button.addEventListener("click", () =>
              control("seekRelative", seconds),
            );
            skipButtons.push(button);
          }
          if (skipButtons.length) {
            deps.playButton.after(skipButtons[0], skipButtons[1]);
            deps.box._skipBackButton = skipButtons[0];
            deps.box._skipForwardButton = skipButtons[1];
          }
          const head = document.createElement("div");
          head.className = "zvp-card-head";
          const heading = document.createElement("strong"); heading.textContent = t("Video");
          const count = document.createElement("span"); count.className = "zvp-card-meta";
          head.append(heading, count); deps.box._sourceCount = count;
          // Icon-only row. The owner rejected text labels in the sidebar: every action
          // explains itself through `title` on hover, and the same nodes serve the big view.
          const enlarge = document.createElement("button"); enlarge.type = "button";
          enlarge.textContent = "⛶"; enlarge.title = t("Enlarge");
          enlarge.addEventListener("click", () => enlarged.toggle?.());
          publishEnlargeHandles();
          deps.box._enlargeAction = enlarge;
          const feedback = document.createElement("span"); feedback.className = "zvp-feedback";
          feedback.setAttribute("role", "status"); deps.picture.append(feedback); deps.box._feedback = feedback;
          const handoff=document.createElement("button"); handoff.type="button"; handoff.textContent="↪";
          handoff.addEventListener("click",async ()=>{
            // VQ-4.2: a dimmed ↪ is still pressable on purpose (so its tooltip is reachable), so the
            // press has to explain itself too -- a click that did nothing would be the same silence,
            // just louder. The reason is re-read here, not remembered: the tab can change between the
            // paint and the press.
            const refusal = !deps.hasClosingOffer?.() ? deps.handoffReason?.(deps.current) || "" : "";
            if (refusal) {
              if (deps.box?._feedback && !deps.disposed) {
                deps.box._feedback.textContent = refusal;
                clearTimeout(feedbackTimer);
                feedbackTimer = setTimeout(()=>{ if(deps.box?._feedback) deps.box._feedback.textContent=""; }, 3200);
              }
              return;
            }
            handoff.disabled=true;
            try {
              // A tab that was just closed is the same button: the module knows which source it
              // kept (6l.1a), and it is tried first because its tab is gone and cannot wait.
              if (deps.hasClosingOffer?.()) { if (await deps.continueClosing?.()) return; }
              if(!await deps.continueHere() && deps.box?._feedback && !deps.disposed) {
              deps.box._feedback.textContent=t("Transfer unavailable; check the original tab");
              clearTimeout(feedbackTimer); feedbackTimer=setTimeout(()=>{ if(deps.box?._feedback) deps.box._feedback.textContent=""; },1800);
            } } finally { handoff.disabled=false; }
          }); deps.box._handoff=handoff;
          // VQ-4.3: the second icon. ↪ means "I want this one now" (it inserts right after the playing entry), so the
          // owner also needs "keep it for later" without a second trip. Same source, same gate, one different word --
          // and pressed with no queue running it is a plain start, because there is no end to add to.
          const addEnd=document.createElement("button"); addEnd.type="button"; addEnd.textContent="⇥";
          addEnd.addEventListener("click", async () => {
            const refusal = deps.handoffReason?.(deps.current) || "";
            if (refusal) {
              if (deps.box?._feedback && !deps.disposed) {
                deps.box._feedback.textContent = refusal;
                clearTimeout(feedbackTimer);
                feedbackTimer = setTimeout(()=>{ if(deps.box?._feedback) deps.box._feedback.textContent=""; }, 3200);
              }
              return;
            }
            try {
              if (!deps.addToEnd?.() && deps.box?._feedback && !deps.disposed) {
                deps.box._feedback.textContent = t("Transfer unavailable; check the original tab");
                clearTimeout(feedbackTimer);
                feedbackTimer = setTimeout(()=>{ if(deps.box?._feedback) deps.box._feedback.textContent=""; }, 1800);
              }
            } finally { addEnd.disabled = false; }
          }); deps.box._handoffAddEnd=addEnd;
          bar.append(handoff, addEnd);
          const discover = document.createElement("button"); discover.type = "button";
          discover.textContent = "↻"; discover.className = "zvp-find-video";
          const scanResult = document.createElement("span"); scanResult.setAttribute("role", "status");
          discover.addEventListener("click", async () => {
            if (discover.disabled) return;
            discover.disabled = true; scanResult.textContent = t("Searching…");
            try {
              const n = await deps.discoverOnce();
              scanResult.textContent = n == null ? t("Scan unavailable") : n ? `${t("Sources found")}: ${n}` : t("No video found");
            } catch (_) { scanResult.textContent = t("Scan unavailable"); }
            finally { discover.disabled = false; }
          });
          // The two icon controls at the end of the row. Both are hidden by refreshCard until
          // they have something to do (a source to enable / something to enlarge), so they are
          // appended unconditionally -- an element that is never appended can never be pressed.
          // The row keeps the few daily controls; the rest sit behind ⋯ (the CSS moves them to a second line and the
          // enlarged view, which has the room, shows them all again). Two more belong to the idle card, where no queue
          // exists yet: they are hidden by refreshCard whenever a video or a queue is there.
          const historyButton = document.createElement("button"); historyButton.type = "button";
          historyButton.textContent = "🕘"; historyButton.title = t("Restore a saved queue");
          historyButton.addEventListener("click", () => deps.queueIdle?.history?.(historyButton));
          const clipboardButton = document.createElement("button"); clipboardButton.type = "button";
          clipboardButton.textContent = "📋"; clipboardButton.title = t("Add from the clipboard");
          clipboardButton.addEventListener("click", () => {
            deps.queueIdle?.clipboard?.(message => {
              // The add may have opened a queue; its own card then carries the answer.
              if (!deps.queueIdle.hasQueue()) showIdleNotice(message);
              else deps.queueIdle.notify?.(message);
            });
          });
          // Beside ⋯ while a page video is showing and a playlist is waiting (the empty card has its own big button).
          const playlistButton = document.createElement("button"); playlistButton.type = "button";
          playlistButton.textContent = "≡▶"; playlistButton.title = t("Bring the playlist back");
          playlistButton.setAttribute("aria-label", playlistButton.title); playlistButton.hidden = true;
          playlistButton.addEventListener("click", () => {
            const message = deps.queueIdle?.resume?.();
            if (message) showIdleNotice(message);
          });
          const moreButton = document.createElement("button"); moreButton.type = "button";
          moreButton.className = "zvp-more"; moreButton.textContent = "⋯";
          moreButton.title = t("More controls"); moreButton.setAttribute("aria-label", moreButton.title);
          moreButton.setAttribute("aria-expanded", "false");
          moreButton.addEventListener("click", () => {
            const opened = deps.box.toggleAttribute("data-more-open");
            moreButton.setAttribute("aria-expanded", String(opened));
          });
          const moreBreak = document.createElement("span"); moreBreak.className = "zvp-bar-break";
          const rare = [next, open, autoButton, framingButton, hideButton, subsButton, pinButton, compactButton, discover, historyButton, clipboardButton];
          for (const node of rare) node.classList.add("zvp-rare");
          deps.box._rareButtons = rare;
          deps.box._moreButton = moreButton;
          deps.box._idleHistory = historyButton;
          deps.box._idleClipboard = clipboardButton;
          deps.box._playlist = playlistButton;
          bar.append(discover, historyButton, clipboardButton, enlarge, playlistButton, moreButton, moreBreak);
          const resume = document.createElement("button"); resume.type = "button"; resume.className = "zvp-resume"; resume.hidden = true;
          resume.addEventListener("click", () => {
            const message = deps.queueIdle?.resume?.();
            if (message) showIdleNotice(message);
          });
          deps.box._resume = resume;
          const extra = [next, open, autoButton, framingButton, hideButton, subsButton, pinButton, compactButton, enlarge, handoff, addEnd, discover];
          deps.box._translateTools = () => {
            heading.textContent = t("Video");
            enlarge.title = t("Enlarge");
            const titles = [t("Next source"), t("Open tab"), t("Auto height"), t("Framing"), t("Picture"), t("Captions"), t("Pin source"), t("Compact"), t("Enlarge"), t("Continue here"), t("Add to the end of the queue"), t("Find videos now")];
            discover.title = t("Find videos now");
            historyButton.title = t("Restore a saved queue");
            clipboardButton.title = t("Add from the clipboard");
            moreButton.title = t("More controls");
            moreButton.setAttribute("aria-label", moreButton.title);
            if (deps.box?._dropHint && deps.box.hasAttribute("data-drop-target"))
              deps.box._dropHint.textContent = t("Drop to add to the playlist");
            // Hover text only. No visible label, no data attribute for CSS to print.
            extra.forEach((button, index) => {
              if (!button.title) button.title = titles[index];
              button.setAttribute("aria-label", button.title);
            });
          };
          deps.box._translateTools();
          deps.box.append(
            dropHint,
            head,
            deps.sourceList,
            deps.sourceCapabilities,
            deps.picture,
            grip,
            deps.seekBar,
            resume,
            bar, scanResult,
          );
          bar.style.cssText =
            "display:flex!important;flex:0 0 auto!important;flex-wrap:var(--zvp-bar-wrap,nowrap)!important;align-items:center!important;gap:0!important;width:100%!important;min-width:0!important;height:auto!important;max-height:none!important;box-sizing:border-box!important;overflow:hidden!important";
          deps.caption.style.cssText =
            "flex:1 999 0px!important;min-width:0!important;overflow:hidden!important;white-space:nowrap!important;text-overflow:ellipsis!important";
          for (const button of bar.querySelectorAll("button")) {
            if (skipButtons.includes(button)) continue;
            button.style.cssText =
              "position:static!important;inset:auto!important;transform:none!important;float:none!important;box-sizing:border-box!important;flex:0 1 var(--zl-video-button-size,26px)!important;width:var(--zl-video-button-size,26px)!important;min-width:0!important;max-width:var(--zl-video-button-size,26px)!important;height:var(--zl-video-button-size,26px)!important;min-height:var(--zl-video-button-size,26px)!important;max-height:var(--zl-video-button-size,26px)!important;margin:0!important;padding:0!important;overflow:hidden!important;align-items:center!important;justify-content:center!important;color:var(--zl-video-control-text,white)!important";
          }
          for (const icon of bar.querySelectorAll("button svg")) {
            icon.style.setProperty("max-width", "100%", "important");
            icon.style.setProperty("min-width", "0", "important");
            icon.style.setProperty("flex-shrink", "1", "important");
          }
          deps.box._nextButton = next;
          deps.box._openButton = open;
          deps.box._grip = grip;
          deps.box._hideButton = hideButton;
          deps.box._autoButton = autoButton;
          deps.box._framingButton = framingButton;
          deps.box._subsButton = subsButton;
          deps.box._pinButton = pinButton;
          deps.box._compactButton = compactButton;
        }
        // VQ-6.17: the card accepts a tab or a link, whatever else it is showing -- no queue, a poster, a playing
        // video. Listeners only: no timer, no observer, and the hint is an attribute change on the card, so a drag that
        // passes over costs one attribute write and nothing else.
        //
        // `dragover` MUST preventDefault or the drop never fires; "did we claim it" is the queue's own parser, so a
        // prose drag falls through to the browser instead of vanishing into a handler that would refuse it.
        const dropCard = deps.box;
        if (!dropCard._zvpDropWired) {
          dropCard._zvpDropWired = true;
          const hint = () => dropCard._dropHint;
          const show = (on) => {
            dropCard.toggleAttribute("data-drop-target", on);
            const node = hint();
            if (node) node.hidden = !on;
            if (node) node.textContent = on ? t("Drop to add to the playlist") : "";
          };
          const onCardDragOver = (event) => {
            if (deps.disposed) return;
            const state = deps.queueCardDropState?.(event) || "quiet";
            if (state !== "ready") return;
            event.preventDefault();
            try { event.dataTransfer.dropEffect = "copy"; } catch (error) { watchFailed('mount: set drop effect', error); }
            show(true);
          };
          const onCardDragLeave = (event) => {
            // Only when the pointer really left the card: `dragleave` also fires between the card's own children, and
            // the related target is the only way to tell. A null related target means "left the window".
            if (event.relatedTarget && dropCard.contains?.(event.relatedTarget)) return;
            show(false);
          };
          const onCardDrop = (event) => {
            if (deps.disposed) return;
            show(false);
            deps.queueDropOnCard?.(event);
          };
          dropCard.addEventListener("dragover", onCardDragOver);
          dropCard.addEventListener("dragleave", onCardDragLeave);
          dropCard.addEventListener("drop", onCardDrop);
        }
        const attached =
          deps.box.parentNode !== controls.parentNode ||
          deps.box.previousSibling !== controls;
        if (attached && !deps.moveCardKeepingPlayer(deps.box, controls.parentNode, controls.nextSibling, deps.previewBrowser)) {
          // Keep the old preview and its receiver intact if it cannot move safely.
          return;
        }
        enlarged.mount(deps.box, deps.picture);
        if (
          !deps.visibilityObserver &&
          typeof IntersectionObserver === "function"
        ) {
          try {
            deps.visibilityObserver = new IntersectionObserver((entries) => {
              if (entries[0]?.isIntersecting) wakePaint();
              else {
                suspendHiddenReceiver();
                if (deps.featureOn(deps.IDLE_TIMER_PREF))
                  deps.updatePaintTimer(false);
              }
            });
            deps.visibilityObserver.observe(deps.box);
          } catch (_) {
            deps.visibilityObserver?.disconnect();
            deps.visibilityObserver = null;
          }
        }
        // The first scan can finish before Zen creates a visible sidebar anchor.
        // A later mount must reveal and populate the card on its own.
        if (attached) {
          if (deps.current)
            select(deps.current, true, deps.previewAutoSelected);
          else refreshCard();
          deps.applyCompactStyle?.();
          Promise.resolve().then(() => { if (!deps.disposed) deps.queueRememberResume?.(); });
        }
      }
      // With no queue there is no card to carry an answer, so the status line says it for a few seconds.
      function showIdleNotice(message) {
        idleNotice = String(message || "");
        clearTimeout(idleNoticeTimer);
        if (idleNotice) idleNoticeTimer = setTimeout(() => { idleNotice = ""; refreshCard(); }, 3200);
        refreshCard();
      }
      function setButtonIcon(button, kind) {
        if (button._zvpIcon === kind) return;
        button._zvpIcon = kind;
        const ns = "http://www.w3.org/2000/svg";
        const svg = document.createElementNS(ns, "svg");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("aria-hidden", "true");
        svg.style.cssText =
          "display:block!important;width:var(--bgalazka-look-control-icon-size,16px)!important;height:var(--bgalazka-look-control-icon-size,16px)!important;flex:0 1 var(--bgalazka-look-control-icon-size,16px)!important;max-width:100%!important;min-width:0!important;position:static!important;pointer-events:none!important";
        const path = document.createElementNS(ns, "path");
        const paths = {
          play: "M8 5v14l11-7z",
          pause: "M8 5v14M16 5v14",
          volume:
            "M3 10v4h4l5 4V6l-5 4H3M16 8a6 6 0 0 1 0 8M19 5a10 10 0 0 1 0 14",
          muted: "M3 10v4h4l5 4V6l-5 4H3M16 9l6 6M22 9l-6 6",
          pin: "M16 9V4l1-1V2H7v1l1 1v5c0 1.66-1.34 3-3 3v2h6v7l1 1 1-1v-7h6v-2c-1.66 0-3-1.34-3-3z",
          compact: "M3 3l6 6m0-5v5H4M21 21l-6-6m0 5v-5h5",
          expand: "M9 9 3 3m0 5V3h5m7 12 6 6m-5 0h5v-5",
          auto: "M12 3v18m-5-5 5 5 5-5M7 8l5-5 5 5M4 12h16",
          subsOn:
            "M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM7 12h3M13 12h4M7 15.5h6M16 15.5h1",
          subsOff:
            "M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM4 20 20 4",
        };
        path.setAttribute("d", paths[kind]);
        path.style.cssText =
          kind === "pin" || kind === "play"
            ? "fill:currentColor!important;stroke:none!important"
            : "fill:none!important;stroke:currentColor!important;stroke-width:2!important;stroke-linecap:round!important;stroke-linejoin:round!important";
        svg.appendChild(path);
        button.replaceChildren(svg);
      }
      function fitPicture() {
        if (!deps.picture) return;
        const data = deps.current?.data;
        const width = data?.displayWidth || data?.width;
        const height = data?.displayHeight || data?.height;
        const put = (node, name, value) => {
          if (node && node.style.getPropertyValue(name) !== value) node.style.setProperty(name, value);
        };
        put(deps.picture,
          "--zvp-ratio",
          width && height ? `${width} / ${height}` : "16 / 9",
        );
        put(deps.picture,
          "--zvp-width",
          (deps.fillWidth() ? 100 : deps.widthPercent) + "%",
        );
        put(deps.picture,
          "--zvp-height",
          deps.heightPx ? deps.heightPx + "px" : "auto",
        );
        put(deps.picture,
          "--zvp-object-fit",
          deps.framingChoice() === "contain" ? "contain" : "cover",
        );
        put(deps.picture, "--zvp-radius", deps.radiusPx + "px");
        put(deps.box, "--zvp-radius", deps.radiusPx + "px");
      }
      function setAutoHeight() {
        deps.heightPx = 0;
        deps.Services.prefs.setIntPref(deps.HEIGHT_PREF, 0);
        fitPicture();
        refreshCard();
        deps.injectSetting();
      }
      function togglePin() {
        const isEnlarged =
          enlarged.isOpen() || deps.box?.hasAttribute("data-enlarged");
        if (!isEnlarged && !deps.featureOn(deps.PIN_BUTTON_PREF)) return;
        deps.pinnedSource = deps.pinnedSource
          ? null
          : deps.current && {
              browser: deps.current.browser,
              frameId: deps.current.data.frameId,
              id: deps.current.data.id,
            };
        refreshCard();
        if (!deps.pinnedSource && deps.enabled()) deps.scan(true);
      }
      function toggleCompactCard() {
        deps.cardCompact = !deps.cardCompact;
        deps.Services.prefs.setBoolPref(
          deps.COMPACT_STATE_PREF,
          deps.cardCompact,
        );
        refreshCard();
        wakePaint();
      }
      function setVideoHidden(hidden) {
        deps.videoHidden = !!hidden;
        deps.Services.prefs.setBoolPref(
          deps.VIDEO_HIDDEN_PREF,
          deps.videoHidden,
        );
        if (deps.videoHidden) {
          deps.clearCaptionWatch();
          deps.resetRendering();
          deps.setCaption("");
        } else deps.nextStillCapture = 0;
        refreshCard();
        if (!deps.videoHidden && deps.current) wakePaint();
      }
      function suspendHiddenReceiver() {
        syncProgressState();
        if (
          !deps.powerOn(deps.SUSPEND_HIDDEN_PREF) ||
          deps.testingAll ||
          deps.previewVisible()
        )
          return;
        if (deps.previewBrowser || deps.renderBusy) deps.resetRendering();
        deps.clearCaptionWatch();
        deps.updatePaintTimer(false);
      }
      function wakePaint() {
        if (
          deps.disposed ||
          !deps.enabled() ||
          deps.compactPaused ||
          deps.videoHidden ||
          !deps.current
        )
          return;
        if (!deps.previewVisible()) {
          suspendHiddenReceiver();
          return;
        }
        deps.updatePaintTimer(true);
        if (!deps.wakeTimer)
          deps.wakeTimer = setTimeout(() => {
            deps.wakeTimer = null;
            deps.paint();
          }, 0);
      }
      // 16.1: rebuilding the list is the expensive half of `refreshSettingList()`. This runs from the card's own
      // refresh, from every settings tab switch and from the scheduling controller's pause/resume, so the owner's
      // 2026-12-06 probe saw 432 `option` writes in 12 s with nothing playing. A fresh `DocumentFragment` plus
      // `replaceChildren` throws away and re-creates every option even when the list says exactly the same thing;
      // the signature below is what the list would show, so an unchanged scan (a scan returns fresh objects for the
      // same media) rebuilds nothing. The selection is still re-applied, because it can change without the list.
      let lastOptionsSignature = "";
      function renderOptions(list) {
        if (!list) return;
        const previous = list.value;
        const signature = deps.sources
          .map((source) => deps.sourceKey(source) + "\u0000" + deps.sourceLabel(source))
          .join("\u0001");
        if (signature === lastOptionsSignature && list.options?.length) {
          if (previous && [...list.options].some((option) => option.value === previous))
            list.value = previous;
          return;
        }
        lastOptionsSignature = signature;
        const fragment = document.createDocumentFragment();
        for (const source of deps.sources) {
          const option = document.createElement("option");
          option.value = deps.sourceKey(source);
          option.textContent = deps.sourceLabel(source);
          fragment.appendChild(option);
        }
        list.replaceChildren(fragment);
        if (
          previous &&
          [...list.options].some((option) => option.value === previous)
        )
          list.value = previous;
        else
          list.selectedIndex = deps.sources.findIndex((item) =>
            deps.sameSource(item, deps.current),
          );
      }
      function renderSidebarSources() {
        const list = deps.sourceList;
        if (!list) return;
        // A scan returns fresh source objects even if the media didn't change. Reuse
        // buttons by media identity; a status refresh must not discard keyboard focus.
        const rows = list._sourceRows || (list._sourceRows = new Map());
        const keep = new Set();
        let index = 0;
        for (const source of deps.sources) {
          const key = deps.sourceKey(source);
          if (keep.has(key)) continue;
          keep.add(key);
          let button = rows.get(key);
          if (!button) {
            button = document.createElement("button");
            button.type = "button"; button.className = "zentral-video-preview-source";
            button.setAttribute("role", "option");
            button.addEventListener("click", () => {
              deps.box.removeAttribute("data-source-menu");
              deps.box.querySelector('[aria-haspopup="listbox"]')?.setAttribute("aria-expanded", "false");
              select(button._videoSource);
            });
            rows.set(key, button);
          }
          button._videoSource = source;
          const label = deps.sourceLabel(source);
          if (button.textContent !== label) { button.textContent = label; button.title = label; }
          const selected = deps.sameSource(source, deps.current) ? "true" : "false";
          if (button.getAttribute("aria-selected") !== selected) button.setAttribute("aria-selected", selected);
          if (list.children[index] !== button) list.insertBefore(button, list.children[index] || null);
          index++;
        }
        for (const [key, button] of rows) if (!keep.has(key)) { button.remove(); rows.delete(key); }
      }
      function arrangeControls() {
        // One row of square icon buttons in every state. The owner rejected the text grid
        // this replaced: controls stay where the bar is, so nothing can sit under the
        // picture or grow the card. The two ±10 s buttons are the exception the owner
        // asked for: they become the picture's own edge strips (arrow + label on hover).
        if (!deps.box._hideButton) return;
        const skip = [deps.box._skipBackButton, deps.box._skipForwardButton].filter(Boolean);
        const onPicture = deps.current?.data.kind === "video" && !deps.videoHidden;
        // The card is not ours to decorate while the queue owns the lease: the whole card
        // yields to it, so these strips go back to the bar instead of staying 22%-wide
        // invisible hit zones over a picture this card no longer holds (the owner's "stop
        // and the back/forward buttons are still over the video").
        const yielded = deps.box.hasAttribute("data-yielded-to-queue");
        for (const button of skip) {
          if (!button) continue;
          if (onPicture && !yielded) {
            if (button.parentNode !== deps.picture) deps.picture.append(button);
          } else if (button.parentNode !== deps.controlBar) {
            deps.controlBar.append(button);
          }
        }
      }
      function refreshCard() {
        if (!deps.box) return;
        const isEnlarged =
          enlarged.isOpen() || deps.box.hasAttribute("data-enlarged");
        arrangeControls();
        captionLayout.apply({
          box: deps.box,
          picture: deps.picture,
          captionNode: deps.captionNode,
          placement: Services.prefs.getStringPref(
            "zen.workspace.zentral.video_preview.caption_placement",
            "below",
          ),
          fontSize: (() => {
            try {
              return Services.prefs.getIntPref(
                "zen.workspace.zentral.video_preview.caption_font_size",
                12,
              );
            } catch (_) {
              return 12;
            }
          })(),
          maxLines: (() => {
            try {
              return Services.prefs.getIntPref(
                "zen.workspace.zentral.video_preview.caption_max_lines",
                4,
              );
            } catch (_) {
              return 4;
            }
          })(),
        });
        deps.box.hidden = !deps.enabled();
        deps.box.toggleAttribute(
          "data-compact-card",
          !isEnlarged &&
            deps.cardCompact &&
            deps.featureOn(deps.COMPACT_BUTTON_PREF),
        );
        const count = deps.sources.length;
        if (deps.box._handoff) {
          // A closing tab has already failed `canContinue` (it needs an empty card), so the offer
          // is its own reason for the button to be visible -- and its own title, in words that
          // say what happened rather than what the button usually does.
          const offered = !!deps.hasClosingOffer?.();
          // VQ-4.2: ↪ IS NO LONGER HIDDEN WHEN IT IS REFUSED. Hiding was the bug the owner kept
          // reporting from the other side -- "the button is missing" -- because `canContinue` said
          // no for ten different reasons and every one of them looked like the button had never
          // existed. Now: no source at all means no button (there is nothing to talk about), a
          // refused source keeps the button in the row, dimmed, with the reason as its tooltip, and
          // a usable source gets the label it always had. The closing-tab offer (6l.1a) outranks
          // both, because its tab is gone and its own words say so.
          const reason = offered ? "" : deps.handoffReason?.(deps.current) || "";
          deps.box._handoff.hidden = !offered && !deps.current;
          deps.box._handoff.setAttribute("aria-disabled", reason ? "true" : "false");
          // `aria-disabled`, NOT `disabled`: a real `disabled` button does not dispatch a click,
          // and its tooltip is the only place the reason lives here -- so it must stay focusable
          // and hoverable. The click handler checks the flag and shows the reason instead of work.
          // VQ-4.3: with a queue playing, the same icon means something slightly different, and the tooltip is where a
          // person finds that out. "Plays next" is what the insert does; the label only changes when a queue is up.
          const queued = deps.handoffAddMode?.() === "queue";
          const label = offered
            ? t("Keep the video after the tab closes")
            : reason || (queued ? t("Plays next") : (deps.current?.data.live ? t("Continue live") : t("Continue here")));
          if (deps.box._handoff.title !== label) {
            deps.box._handoff.title = label;
            deps.box._handoff.setAttribute("aria-label", label);
          }
          // The second icon follows the same rules, one word different: visible exactly when ↪ is, dimmed with the same
          // reason. With no queue running `addToEnd` starts one (the queue's own `add` does that), which is a sensible
          // answer for "keep this for later" and never a dead button.
          if (deps.box._handoffAddEnd) {
            const addEnd = deps.box._handoffAddEnd;
            addEnd.hidden = !offered && !deps.current;
            addEnd.setAttribute("aria-disabled", reason ? "true" : "false");
            const addLabel = reason || t("Add to the end of the queue");
            if (addEnd.title !== addLabel) {
              addEnd.title = addLabel;
              addEnd.setAttribute("aria-label", addLabel);
            }
          }
        }
        if (deps.box._enlargeAction) deps.box._enlargeAction.hidden = isEnlarged || deps.current?.data.kind !== "video" || deps.videoHidden || !Services.prefs.getBoolPref("zen.workspace.zentral.video_preview.double_click_enlarge", true);
        const summary = deps.current?.data.live ? t("LIVE") : count === 1 ? "1 source" : `${count} sources`;
        if (deps.box._sourceCount && deps.box._sourceCount.textContent !== summary)
          deps.box._sourceCount.textContent = summary;
        renderSidebarSources();
        deps.refreshRendererOptions();
        deps.sourceList.hidden = !deps.sources.length;
        deps.picture.hidden =
          deps.current?.data.kind !== "video" || deps.videoHidden;
        const hasVideo = deps.current?.data.kind === "video";
        const hideButton = deps.box._hideButton;
        hideButton.hidden =
          !hasVideo || (!isEnlarged && !deps.featureOn(deps.HIDE_BUTTON_PREF));
        hideButton.textContent = deps.videoHidden ? "◉" : "◌";
        hideButton.title = deps.videoHidden
          ? "Show video preview"
          : "Hide video preview";
        hideButton.setAttribute("aria-label", hideButton.title);
        hideButton.setAttribute("aria-pressed", String(deps.videoHidden));
        deps.box._autoButton.hidden =
          !hasVideo ||
          (!isEnlarged &&
            (!deps.heightPx || !deps.featureOn(deps.AUTO_HEIGHT_BUTTON_PREF)));
        deps.box._autoButton.setAttribute(
          "aria-label",
          "Restore automatic video height",
        );
        deps.box._framingButton.hidden =
          !hasVideo ||
          (!isEnlarged && !deps.featureOn(deps.FRAMING_BUTTON_PREF));
        deps.box._framingButton.title =
          deps.framingChoice() === "contain"
            ? "Show complete image. Click to check for black borders; hold to keep complete image"
            : "Check black borders again; hold to show complete image";
        deps.box._framingButton.setAttribute(
          "aria-label",
          deps.box._framingButton.title,
        );
        deps.box._framingButton.setAttribute(
          "aria-pressed",
          String(deps.framingChoice() === "contain"),
        );
        deps.box._pinButton.hidden =
          (!isEnlarged && !deps.featureOn(deps.PIN_BUTTON_PREF)) ||
          (!hasVideo && !deps.pinnedSource);
        deps.box._pinButton.title = deps.pinnedSource
          ? "Unpin source"
          : "Pin this source";
        deps.box._pinButton.setAttribute(
          "aria-label",
          deps.box._pinButton.title,
        );
        deps.box._pinButton.setAttribute(
          "aria-pressed",
          String(!!deps.pinnedSource),
        );
        deps.box._compactButton.hidden =
          !isEnlarged && !deps.featureOn(deps.COMPACT_BUTTON_PREF);
        setButtonIcon(
          deps.box._compactButton,
          deps.cardCompact ? "expand" : "compact",
        );
        deps.box._compactButton.title = deps.cardCompact
          ? "Expand video card"
          : "Compact video card";
        deps.box._compactButton.setAttribute(
          "aria-label",
          deps.box._compactButton.title,
        );
        deps.box._compactButton.setAttribute(
          "aria-pressed",
          String(deps.cardCompact),
        );
        deps.box._grip.hidden = !hasVideo || deps.videoHidden;
        deps.box.setAttribute(
          "data-caption-overflow",
          Services.prefs.getStringPref(
            "zen.workspace.zentral.video_preview.caption_overflow",
            "fit",
          ),
        );
        if (deps.captionNode)
          captionLayout.sync({
            box: deps.box,
            captionNode: deps.captionNode,
            text: deps.captionText,
            active: captionLayout.isActive(deps),
          });
        {
          const subsButton = deps.box._subsButton;
          const captionsOn = captionLayout.isActive(deps);
          const userShown = deps.Services.prefs.getBoolPref(
            captionLayout.visiblePref,
            true,
          );
          subsButton.hidden =
            !hasVideo ||
            !deps.featureOn(deps.CAPTIONS_PREF) ||
            (!isEnlarged && !deps.featureOn(deps.SUBTITLES_BUTTON_PREF));
          setButtonIcon(subsButton, userShown ? "subsOn" : "subsOff");
          subsButton.title = userShown ? "Hide subtitles" : "Show subtitles";
          subsButton.setAttribute("aria-label", subsButton.title);
          subsButton.setAttribute("aria-pressed", String(userShown));
          subsButton.toggleAttribute("data-captions-active", captionsOn);
        }
        {
          const canSeek =
            Number.isFinite(deps.current?.data.duration) &&
            deps.current.data.duration > 0;
          // In the enlarged preview the ±10 s strips are always offered; the sidebar keeps
          // its own two preferences, which the owner already set.
          // Hidden means gone (CSS forces display:none). Leaving them un-hidden while the
          // queue owns the slot kept two empty 22% stripes on top of the playing picture.
          const yieldedHere = deps.box.hasAttribute("data-yielded-to-queue");
          deps.box._skipBackButton.hidden =
            yieldedHere || !deps.current || !canSeek || !deps.featureOn(deps.SKIP_BACK_BUTTON_PREF);
          deps.box._skipForwardButton.hidden =
            yieldedHere || !deps.current || !canSeek || !deps.featureOn(deps.SKIP_FORWARD_BUTTON_PREF);
        }
        deps.seekBar.hidden = !(
          Number.isFinite(deps.current?.data.duration) &&
          deps.current.data.duration > 0
        );
        deps.controlBar.hidden = false;
        deps.box._nextButton.hidden =
          !deps.current ||
          deps.sources.length < 2 ||
          (!isEnlarged && !deps.featureOn(deps.NEXT_SOURCE_BUTTON_PREF));
        deps.box._openButton.hidden =
          !deps.canOpenSourceTab(deps.current) ||
          (!isEnlarged && !deps.featureOn(deps.OPEN_TAB_BUTTON_PREF));
        if (!deps.current) {
          deps.caption.textContent = idleNotice
            ? idleNotice
            : deps.sources.length
            ? deps.pinnedSource
              ? "Pinned source unavailable · unpin to switch"
              : "Choose a source"
            : deps.diagnostics.lastError
              ? "Video scan error · open Video Cloning"
              : deps.discoveryChoice() === "direct"
                ? "Direct only · no locally accessible video"
                : deps.diagnostics.inspected
                  ? "No video sources found"
                  : "Scanning video sources…";
          deps.caption.title =
            deps.discoveryChoice() === "direct"
              ? deps.DIRECT_DISCOVERY_NOTICE
              : "";
          deps.playButton.hidden =
            deps.muteButton.hidden =
            deps.box._nextButton.hidden =
            deps.box._openButton.hidden =
              true;
        } else {
          deps.playButton.hidden =
            !isEnlarged && !deps.featureOn(deps.PLAY_BUTTON_PREF);
          deps.muteButton.hidden =
            !isEnlarged && !deps.featureOn(deps.MUTE_BUTTON_PREF);
        }
        {
          // The idle card: no video and no queue. Everything here reads cached state or sets an attribute only when it
          // changed, because this function runs on every scan.
          const idleApi = deps.queueIdle;
          const idle = !deps.current && typeof idleApi?.hasQueue === "function" && !idleApi.hasQueue();
          const closed = typeof idleApi?.hasQueue === "function" && !idleApi.hasQueue();
          const info = closed ? idleApi.info() : null;
          const resumeText = idle && info?.saved
            ? `▶ ${t("Resume last queue")} · ${info.saved.count}` : "";
          const resumeButton = deps.box._resume;
          if (resumeButton) {
            if (resumeButton.textContent !== resumeText) resumeButton.textContent = resumeText;
            const hide = !resumeText;
            if (resumeButton.hidden !== hide) resumeButton.hidden = hide;
          }
          const putHidden = (node, hide) => { if (node && node.hidden !== hide) node.hidden = hide; };
          putHidden(deps.box._idleClipboard, !idle);
          // Over a page video, history is offered only while the playlist is turned off.
          putHidden(deps.box._idleHistory, !(closed && info.history > 0 && (idle || info.paused)));
          putHidden(deps.box._playlist, !(closed && !idle && info.saved));
          // ⋯ is there while the second line has something to show, and the enlarged view needs none of it.
          const more = deps.box._moreButton;
          if (more) {
            const anyRare = deps.box._rareButtons.some(node => !node.hidden);
            putHidden(more, isEnlarged || !anyRare);
            const active = !!deps.pinnedSource || !!deps.videoHidden || !!deps.cardCompact;
            if (more.hasAttribute("data-active") !== active) more.toggleAttribute("data-active", active);
          }
        }
        enlarged.sync();
        refreshPlaybackStatus();
        refreshSettingList();
        syncProgressState();
      }
      async function control(action, value) {
        const source = deps.current;
        if (!source) return;
        try {
          const payload = {
            frameId: source.data.frameId,
            id: source.data.id,
            action,
            value,
            pageMediaKey: source.data.pageMediaKey,
            currentSrc: source.data.currentSrc,
          };
          const data =
            source.method === "frame"
              ? await deps.query(source.browser, "Control", payload)
              : source.method === "actor"
                ? await source.context.currentWindowGlobal
                    .getActor(deps.ACTOR)
                    .sendQuery("Control", payload)
                : directControl(source.element, action, value, payload);
          if (!deps.disposed && data && deps.sameSource(source, deps.current)) {
            Object.assign(source.data, data);
            showState();
            const feedback = deps.box?._feedback;
            if (feedback && (action === "toggle" || action === "seekRelative")) {
              feedback.textContent = action === "toggle" ? (data.paused ? t("Paused") : t("Playing")) : `${value > 0 ? "+" : ""}${value} s`;
              clearTimeout(feedbackTimer); feedbackTimer = setTimeout(() => { feedback.textContent = ""; }, 700);
            }
          }
        } catch (_) {
          /* The source navigated before the control arrived. */
        }
      }
      function directControl(media, action, value, expected = {}) {
        if (!deps.validMediaRequest(media, expected)) return null;
        if (action === "seekRelative" && Number.isFinite(value)) {
          value += media.currentTime;
          action = "seek";
        }
        if (action === "volumeRelative" && Number.isFinite(value)) {
          media.volume = Math.max(
            0,
            Math.min(1, media.volume + Math.max(-1, Math.min(1, value))),
          );
          if (value > 0) media.muted = false;
        } else if (action === "rateRelative" && Number.isFinite(value)) {
          media.playbackRate = Math.max(
            0.25,
            Math.min(4, media.playbackRate + Math.max(-1, Math.min(1, value))),
          );
        } else if (
          action === "seekFraction" &&
          Number.isFinite(value) &&
          Number.isFinite(media.duration) &&
          media.duration > 0
        ) {
          media.currentTime = Math.max(
            0,
            Math.min(
              media.duration - 0.01,
              media.duration * Math.max(0, Math.min(1, value)),
            ),
          );
        } else if (action === "toggle") {
          if (media.paused) media.play().catch(() => {});
          else media.pause();
        } else if (action === "mute") media.muted = !media.muted;
        else if (
          action === "seek" &&
          Number.isFinite(value) &&
          Number.isFinite(media.duration)
        )
          media.currentTime = Math.max(0, Math.min(media.duration, value));
        return {
          paused: media.paused,
          muted: media.muted,
          currentTime: media.currentTime,
          live: media.duration === Infinity,
          duration: Number.isFinite(media.duration) ? media.duration : 0,
          volume: media.volume,
          playbackRate: media.playbackRate,
        };
      }
      function progressVisible() {
        return (
          !deps.disposed &&
          !deps.box?.hasAttribute("data-temporary-hidden") &&
          !deps.box?.hasAttribute("data-window-resizing") &&
          deps.enabled() &&
          !deps.compactPaused &&
          !!deps.scanTimer &&
          !!deps.current &&
          Number.isFinite(deps.current.data.duration) &&
          deps.current.data.duration > 0 &&
          !!deps.seekBar?.isConnected &&
          !deps.seekBar.hidden &&
          deps.previewVisible() &&
          !deps.hiddenByLayout(deps.seekBar) &&
          (!deps.box?.hasAttribute("data-enlarged") ||
            !deps.box.hasAttribute("data-hover-controls") ||
            deps.box.hasAttribute("data-controls-visible") ||
            deps.controlBar?.matches(":focus-within") ||
            document.activeElement === deps.seekBar)
        );
      }
      function resetProgressSync() {
        clearTimeout(progressTimer);
        progressTimer = null;
        deps.progressSourceKey = "";
        deps.progressNextAt = 0;
        ++deps.progressEpoch;
      }
      function updateSeekProgress(data) {
        if (
          !progressVisible() ||
          seeking ||
          !Number.isFinite(data.currentTime) ||
          !Number.isFinite(data.duration) ||
          data.duration <= 0
        )
          return;
        deps.seekBar.value = String(
          Math.round(
            1000 * Math.max(0, Math.min(1, data.currentTime / data.duration)),
          ),
        );
      }
      function syncProgressState() {
        if (!progressVisible()) {
          if (deps.progressSourceKey) resetProgressSync();
          return;
        }
        const key = deps.sourceKey(deps.current);
        if (deps.progressSourceKey !== key) {
          resetProgressSync();
          deps.progressSourceKey = key;
        }
        // Poll only the cheap playback state while a seek control is visible.
        // Health results share the same deadline; no discovery or pixel capture.
        if (!progressTimer)
          progressTimer = setTimeout(() => {
            progressTimer = null;
            syncProgressState();
          }, deps.PROGRESS_REFRESH_MS);
        if (deps.progressBusy || Date.now() < deps.progressNextAt) return;
        refreshProgress();
      }
      function updateProgressFromHealth(source, state) {
        if (
          !deps.sameSource(source, deps.current) ||
          !progressVisible() ||
          !Number.isFinite(state?.time)
        )
          return;
        const key = deps.sourceKey(deps.current);
        if (deps.progressSourceKey !== key) {
          resetProgressSync();
          deps.progressSourceKey = key;
        }
        if (Date.now() < deps.progressNextAt || seeking) return;
        deps.current.data.currentTime = state.time;
        updateSeekProgress(deps.current.data);
        deps.progressNextAt =
          Date.now() +
          Math.max(
            1000,
            deps.PROGRESS_REFRESH_MS -
              deps.healthIntervalMs(deps.previewMode) / 2,
          );
      }
      async function refreshProgress() {
        if (!progressVisible() || deps.progressBusy) return;
        const source = deps.current,
          epoch = deps.progressEpoch;
        const documentId = source.context?.currentWindowGlobal?.innerWindowId;
        deps.progressNextAt = Date.now() + deps.PROGRESS_REFRESH_MS;
        deps.progressBusy = true;
        try {
          // Existing Control handlers return state for this read-only action.
          // No full discovery, pixel capture or source playback change is needed.
          if (seeking) return;
          const payload = {
            frameId: source.data.frameId,
            id: source.data.id,
            action: "state",
            pageMediaKey: source.data.pageMediaKey,
            currentSrc: source.data.currentSrc,
          };
          const data =
            source.method === "frame"
              ? await deps.query(source.browser, "Control", payload)
              : source.method === "actor"
                ? await deps.limited(
                    source.context.currentWindowGlobal
                      .getActor(deps.ACTOR)
                      .sendQuery("Control", payload),
                    1500,
                    "progress state",
                  )
                : directControl(source.element, "state", undefined, payload);
          if (
            epoch !== deps.progressEpoch ||
            !deps.sameSource(source, deps.current) ||
            source.context?.currentWindowGlobal?.innerWindowId !== documentId ||
            !progressVisible() ||
            !data
          )
            return;
          // Update only progress fields; renderers and discovery retain ownership
          // of their own state and scheduling.
          deps.current.data.currentTime = data.currentTime;
          deps.current.data.duration = data.duration;
          deps.seekBar.hidden =
            !Number.isFinite(data.duration) || data.duration <= 0;
          updateSeekProgress(data);
        } catch (_) {
          // Navigation or an unavailable transport should not change renderer.
        } finally {
          deps.progressBusy = false;
        }
      }
      function showState() {
        if (!deps.current || !deps.box) return;
        const data = deps.current.data;
        fitPicture();
        deps.picture.hidden = data.kind !== "video" || deps.videoHidden;
        setButtonIcon(deps.playButton, data.paused ? "play" : "pause");
        setButtonIcon(deps.muteButton, data.muted ? "muted" : "volume");
        deps.playButton.setAttribute(
          "aria-label",
          data.paused ? "Play" : "Pause",
        );
        const hint = data.paused ? t("Click to play") : t("Click to pause");
        if (deps.picture.title !== hint) deps.picture.title = hint;
        const hit = deps.picture.querySelector?.(".zentral-video-enlarge-hit");
        if (hit && hit.title !== hint) hit.title = hint;
        deps.playButton.title = data.paused ? "Play" : "Pause";
        deps.muteButton.setAttribute(
          "aria-label",
          data.muted ? "Unmute" : "Mute",
        );
        deps.muteButton.title = data.muted ? "Unmute" : "Mute";
        deps.muteButton.setAttribute("aria-pressed", String(!!data.muted));
        deps.seekBar.hidden = !(
          Number.isFinite(data.duration) && data.duration > 0
        );
        updateSeekProgress(data);
        syncProgressState();
      }
      function select(source, force = false, automatic = false) {
        if (!source?.browser?.isConnected) return;
        const changed = !deps.sameSource(deps.current, source) || force;
        if (changed && !automatic) deps.compactResumeSource = null;
        if (deps.pinnedSource && !automatic)
          deps.pinnedSource = {
            browser: source.browser,
            frameId: source.data.frameId,
            id: source.data.id,
          };
        if (changed) deps.previewAutoSelected = automatic;
        if (changed && deps.canvas) {
          deps.clearCaptionWatch();
          deps.setCaption("");
          deps.adaptiveWidth = deps.slowCaptures = deps.fastCaptures = 0;
          deps.captureWorkMs = 0;
          deps.nextStillCapture = 0;
          deps.canvas.width = 1;
          deps.canvas.height = 1;
        }
        if (deps.framingChoice() === "auto") {
          const saved = deps.cropStates.get(deps.sourceKey(source));
          if (saved?.checked) {
            source.data.displayWidth = saved.displayWidth;
            source.data.displayHeight = saved.displayHeight;
          }
        }
        if (!deps.sameSource(deps.current, source))
          deps.sourceVisibilityBlocked = false;
        deps.current = source;
        mount();
        if (!deps.box?.isConnected) return;
        deps.box.hidden = false;
        deps.caption.textContent = source.panel
          ? source.browser.contentTitle ||
            source.browser._bgalazkaAppId ||
            "Panel media"
          : source.tab?.label || "Playing video";
        deps.caption.title = deps.caption.textContent;
        const isEnlarged =
          enlarged.isOpen() || deps.box?.hasAttribute("data-enlarged");
        deps.box._nextButton.hidden =
          deps.sources.length < 2 ||
          (!isEnlarged && !deps.featureOn(deps.NEXT_SOURCE_BUTTON_PREF));
        deps.box._openButton.hidden =
          !deps.canOpenSourceTab(source) ||
          (!isEnlarged && !deps.featureOn(deps.OPEN_TAB_BUTTON_PREF));
        showState();
        refreshCard();
        if (changed) {
          deps.resetRendering();
          deps.refreshCaption();
          if (source.data.kind === "video") deps.paint();
        }
      }
      // 16.1/16.2: a write of the value a node already carries is still a mutation — a record, a style invalidation
      // and an observer wake-up. The paint loop calls these status functions about ten times a second while a
      // preview is live, and the probe counted 85 writes each of `-active-mode`, `-method-help` and
      // `-selected-mode-only` in one resting 12 s window. Every write below compares first.
      function setText(node, value) {
        const text = String(value ?? "");
        if (node && node.textContent !== text) node.textContent = text;
      }
      function setProp(node, name, value) {
        if (node && node[name] !== value) node[name] = value;
      }
      function refreshMethodStatus() {
        if (
          enlarged.isOpen() &&
          !deps.previewMode &&
          !deps.renderBusy &&
          deps.previewTransitionReason
        )
          enlarged.close();
        const node = document.getElementById("zs-video-preview-bridges");
        if (node)
          setText(
            node,
            `Build: ${deps.BUILD}\n` +
            Object.entries(deps.methodState)
              .map(([name, result]) => `${name}: ${result}`)
              .join("\n") +
            `\nExperimental bridge: ${deps.experimentalBridgeDisabled() ? "disabled" : "enabled (restart after bridge updates)"}` +
            `\nDiscovery: ${deps.discoveryChoice()} (using ${deps.discoveryWinner || "probing"}; ${deps.scanIntervalMs() > 0 ? deps.scanIntervalMs() / 1000 + " s checks" : "events/manual only"})` +
            `\nActive renderer: ${deps.previewMode || "searching"} (setting: ${deps.rendererChoice()})` +
            (!deps.experimentalBridgeDisabled() && deps.lastExperiment
              ? `\nExperiment: ${JSON.stringify(deps.lastExperiment)}`
              : "") +
            `\nAuto-show: ${deps.autoShowVideo() ? "on" : "off"}; hide muted copies: ${deps.hideMutedDuplicates() ? "on" : "off"}` +
            `\nSource tab hidden (informational): ${deps.current ? deps.sourceCertainlyHidden(deps.current) : "no source"}` +
            `\nDiscovery calls: ${deps.metrics.discoveryCalls}; last scan: ${Math.round(deps.metrics.lastScanMs)} ms elapsed` +
            `\nCompact tabbar pause: ${deps.compactPaused ? "paused" : deps.pauseWhenCompactHidden() ? "enabled" : "off"}` +
            `\nStill captures target: ${deps.captureRateTenths() / 10} fps` +
            `\nCaptured frames: ${deps.metrics.frames}; mean capture: ${Math.round(deps.metrics.captureMs / Math.max(1, deps.metrics.frames))} ms elapsed` +
            (deps.featureOn(deps.PERF_DIAG_PREF)
              ? `\nStill-frame effective rate: ${deps.metrics.effectiveFps} fps; skipped duplicate frames: ${deps.metrics.skippedFrames}` +
                `\nCanvas payload: ${(deps.metrics.bytes / 1048576).toFixed(1)} MiB total; mean active paint pass: ${Math.round(deps.metrics.paintMs / Math.max(1, deps.metrics.paintPasses))} ms; failures: ${deps.metrics.failures}` +
                ["raw", "jpeg"]
                  .map((mode) => {
                    const row = deps.metrics.transport[mode];
                    return `\n${mode}: ${row.frames} frames; mean ${Math.round(row.ms / Math.max(1, row.frames))} ms; ${(row.bytes / 1048576).toFixed(1)} MiB`;
                  })
                  .join("")
              : "") +
            "\n\nRecent browser probes (candidate counts):\n" +
            [...deps.browserReports.values()]
              .slice(-12)
              .map(
                (report) =>
                  `${report.label}: actor ${report.actor}, frame ${report.frame}, direct ${report.direct}; using ${deps.discoveryLocks.get(report.browser) || "probing"}`,
              )
              .join("\n"),
          );
      }
      function refreshPlaybackStatus() {
        if (
          enlarged.isOpen() &&
          (!deps.current?.browser?.isConnected || deps.nativePreviewDeferred())
        )
          enlarged.close();
        const choice = deps.rendererChoice(),
          strict = deps.selectedModeOnly();
        // Keep this distinct from [hidden], which mount/selection/scan also
        // write. Routine card refreshes must not restore the empty flex box.
        deps.box?.toggleAttribute(
          "data-native-deferred",
          deps.nativePreviewDeferred(),
        );
        const fallback =
          deps.previewMode &&
          (choice === "auto"
            ? deps.RENDER_MODES.indexOf(deps.previewMode) > 0
            : deps.previewMode !== choice);
        const reason = deps.sourceVisibilityBlocked
          ? "Source video is visible; native cloning deferred"
          : deps.previewTransitionReason;
        const status = deps.previewMode
          ? "Active: " +
            deps.methodName(deps.previewMode) +
            (fallback ? " · fallback" : "")
          : (strict ? "Selected mode only: " : "Waiting for ") +
            deps.methodName(choice);
        const text =
          status +
          (reason && (fallback || !deps.previewMode) ? " · " + reason : "");
        const node = document.getElementById("zs-video-preview-active-mode");
        setText(node, text);
        if (deps.sourceCapabilities) {
          setText(
            deps.sourceCapabilities,
            deps.current?.data.kind === "video" ? text : "",
          );
          setProp(deps.sourceCapabilities, "title", text);
        }
        const methodHelp = document.getElementById(
          "zs-video-preview-method-help",
        );
        setText(methodHelp, deps.methodDescription(choice));
        const force = document.getElementById(
          "zs-video-preview-selected-mode-only",
        );
        if (force) {
          setProp(
            force,
            "checked",
            deps.Services.prefs.getBoolPref(deps.STRICT_MODE_PREF, false),
          );
          setProp(force, "disabled", choice === "auto");
        }
        if (deps.previewModeNotice) {
          const waiting =
            strict &&
            !deps.nativePreviewDeferred() &&
            deps.current?.data.kind === "video" &&
            deps.previewMode !== choice;
          setProp(deps.previewModeNotice, "hidden", !waiting);
          const display = waiting ? "flex" : "none";
          if (
            deps.previewModeNotice.style.getPropertyValue("display") !== display
          )
            deps.previewModeNotice.style.setProperty(
              "display",
              display,
              "important",
            );
          setText(deps.previewModeNotice, text);
          if (waiting && deps.canvas) {
            deps.canvas.width = 1;
            deps.canvas.height = 1;
          }
        }
      }
      function refreshSettingList() {
        const modal = document.getElementById("zentral-settings-modal");
        renderOptions(modal?.querySelector("#zs-video-preview-sources"));
        const status = modal?.querySelector("#zs-video-preview-status");
        if (status && deps.enabled() && !deps.diagnostics.lastError)
          status.textContent = deps.sources.length
            ? `${deps.sources.length} source${deps.sources.length === 1 ? "" : "s"} found; choose one below`
            : deps.discoveryChoice() === "direct"
              ? "Direct only; no locally accessible video found. " +
                deps.DIRECT_DISCOVERY_NOTICE
              : "On; scanning open tabs and panels for video";
        deps.refreshRendererOptions();
        refreshMethodStatus();
      }
      return {
        cancelResize,
        closeEnlarged: enlarged.close,
        mount,
        openEnlarged: () => enlarged.open?.(),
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
        arrangeControls,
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
      };
    },
  );
})();
