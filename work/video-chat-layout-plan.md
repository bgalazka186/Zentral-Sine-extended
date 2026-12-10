# Video chat / Big layout plan

This is a working transcription of the owner-supplied advanced-model plan in chat (base `955e5ec`); The owner uploaded the revised full plan: [updated plan](video-chat-layout-updated.md). It supersedes this transcription on changed points. Its screenshot reports and Chromium measurements are third-party evidence, not Zen verification. `layout-harness/` was mentioned but is absent from this checkout.

## Working order and constraints

T0 → T1 → T2 → T3 → T4, one task per commit, red-first + `/tmp` mutation proof, then the full ordered AGENTS.md verification chain and `node tools/check-todo.cjs`. Keep Video build IDs synchronized via `additional/video/build.json` and `node tools/sync-video-build.cjs`; never edit generated standalone by hand. Each completed task stays WAIT until the owner's Zen check. The owner explicitly authorizes these named Video tasks despite the Video freeze. No new provider scripts/styles, weakened URL gate, unauthorized mute changes, or chat ownership of the managed video lease. Preserve atomic remote-browser movement; see AGENTS.md and `docs/video-chat-surface-contract.md`. T5 is optional and not authorized. The request expressly skips section 9.

## Owner observations and supplied evidence

The supplied screenshot transcript reports (1) a narrow Big Twitch stage about 297×479.5 with a 297×167 picture and a large empty band above a small chat, and (2) a 167×560 sidebar card whose whole-card scrollbar moves the video off-screen and whose chat input is clipped. A second wide Big screenshot shows chat limited to the stage row rather than extending beside controls. The plan reports a Chromium CSS harness (not present here) which approximates the symptoms and prototypes more efficient allocations; it is not evidence of Gecko rendering. The plan observes a 560 px card cap, `min(220px,36%)` below-chat height, a 300 px side-column cap, and a written-but-unread `--zvp-big-stage-h`. Other hypotheses: the queue may be a sibling counted as other chrome by Widgets; Widgets may not observe its height; `textZoom` may be writable/effective. Owner measurements must settle these.

Widget loop rule: card height may depend only on viewport, sidebar width and constants; never on widget tray/free-space measurements or sidebar flex growth. Widgets may measure card height, but tray output must not feed back into the card. The existing global capture scroll listener may perform needless geometry work; inner scrolling ancestors must be included in the clip calculation.

<a id="2-t0"></a>
### VCL-0 · Read-only measurement
- Change: Read-only measurement.
- Gate: Owner Zen data needed before T2.5.
- Where: additional/video and focused tests.
- Owner check: Run probe in sidebar, narrow Big, wide Big, fullscreen and share sanitized lines. first

Extend `tests/console/video-chat-layout-probe.js` and its fake test. Print/copy a sanitized one-line sample, no URLs, titles or chat text. Measure: bounded queue and widget ancestor chains up to navigator-toolbox; card, stage, stage browser, chat slot, chat surface, dock content and playlist details rectangles; card computed max-height/overflow/display; Big dead-stage height/width; sidebar card top/bottom, toolbox bottom, viewport height and devicePixelRatio; chat browsing context fullZoom/textZoom; card's computed max-height. Missing nodes and unavailable values must yield `unknown` or `unsupported`, never throw. Record actual data in sidebar, Big narrow, Big wide and fullscreen with chat. **Do not do T2.5 without the sidebar sample confirming the widget/card parent relationship.**

## T0 owner measurements (Zen, 1440 px viewport, DPR 1)

- Sidebar: card 167×560, `max-height:560px`, `overflow-y:auto`; stage/video 141×79.3, chat slot 141×420 and extends below the card. The queue and widget tray have the **same parent**, confirming the prerequisite for the one-way T2.5 observer design. This does not by itself prove no feedback loop.
- Narrow Big: card 316×1325, stage 306×908.5, video 306×172.1, unused stage height 736.4; compact chat 306×220.
- Wide Big: card 1693×439, stage 1379×264.3, video 469.9×264.3, unused stage width 909.1; side chat 300×264.3.
- Fullscreen: card 2560×1440, stage 2192×1416, video 2192×1233, chat 360×1416. All four samples report one connected surface, aligned slot, no video overlap and matching measured context. Those observations do not establish provider privacy or functional chat/typing.
- All four report chat full zoom 0.7 and text zoom 1. The samples did **not** test changing text zoom or establish that it affects only text; the T3 owner-confirmation gate remains. Dock-content rectangles were unavailable, so they must not be assumed from these samples. Owner did not explicitly report chat/login/typing behavior.

<a id="3-t1"></a>
### VCL-1 · Big no dead area
- Change: Big no dead area.
- Gate: WAIT: pure geometry now puts the owner’s 633×1383 sample below and permits the 1441×573 sample to use three columns for a larger picture; real Zen geometry, chat and playback remain unverified. Layout hysteresis and neighbor tests remain fake-only.
- Where: additional/video and focused tests.
- Owner check: Resize narrow and wide Big with chat open/closed; check player continuity.

Keep `queueChatLayout` policy. Make `applyQueueBigRect` choose and publish one `queueBigAux`/`data-big-aux` for both open and closed chat, and have chat placement use that same choice. Pure rectangle math only on drag, no DOM reads. Replace unused `--zvp-big-stage-h` (including any save/restore references). The proposed `queueBigVideoBox` uses 16:9 with `QUEUE_BIG_HEAD=52`, `QUEUE_BIG_CTRL=200`, chat column 300, dock column 320, below-controls 190, below-chat minimum 140. Validate the numbers and handle tiny windows before implementation: the plan's proposed minimum 160 cannot coexist with a 300px side column inside a 297px window.

Create `.zvp-queue-body` around dock and chat slot but never move the video browser: stage remains the card's direct child, chat remains independently hosted. Default wrapper `display:contents; order:2` (G1). Below: aspect-ratio stage, fixed-height essential controls (G2), scrollable playlist and flexible readable chat. Side/chat open: video + controls left, chat spans stage and control rows and may take surplus width. Side/chat closed: video left, controls/playlist right; distinguish with `[data-big-aux=side][data-chat-layout]` versus `:not([data-chat-layout])` (G3). Reserve at least 200px for controls (G4). Limit Twitch-live container fit rule to contexts where needed. Tests: `tests/video-big-no-dead-space.test.cjs`, min/max rectangle matrix and real transition ownership tests, no unused Big custom properties, `tests/video-big-drag-writes.test.cjs` drag budget. The supplied harness measurements are documentation, not test dependencies.

Owner 30-second check: narrow/tall and wide Big, chat open/closed; picture followed by controls/chat without dead bands, Twitch/YouTube centred, drag and resize smooth; fullscreen → Big → sidebar and back retain one playing browser and working chat.

<a id="4-t2"></a>
### VCL-2 · Sidebar pinned video and scrolling body
- Change: Sidebar chat and widgets.
- Gate: T2.5 requires T0 sidebar owner sample.
- Where: additional/video and focused tests.
- Owner check: Check pinned video, lower scrolling, tab space and widget stability.

Viewport-only sizing, no widget feedback: proposed open-chat card max-height `min(100vh, clamp(560px, 58vh, 900px))` (the 100vh bound protects very short viewports), overflow hidden; closed card unchanged. Stage/head stay pinned; body alone scrolls with thin visible scrollbar, and controls/seek/label are `flex:0 0 auto`. Suggested chat slot min-height `clamp(260px,38vh,480px)` inside the flexible body. Default body remains `display:contents` in other modes; avoid moving live video or chat browsers. The owner changed the prior `tests/video-chat-layout.test.cjs` whole-card scrollbar requirement; cite this section in the commit.

Clip walk must start from `slot.parentElement`, include body and card, and stop at card for Big/fullscreen (do not inherit former sidebar clips). Cache scroller list per card/slot and invalidate on card/mode change. Test inner-scroller clipping, scrolling and no unrelated overlap. No wheel forwarding or sticky stage.

T2.5, **parent-chain prerequisite met by the T0 sidebar sample**: Widgets `syncVideoResizeTarget()` can observe the queue card using its existing ResizeObserver/rAF-coalesced scheduling; no new timer/subtree observer. Preserve one-way dependency `viewport → card → widgets otherChrome → tray`, never tray → card. Extend widget tests for one scheduled measure/frame and no oscillation.

Owner check: video stays pinned while lower body scrolls, no whole-card scrollbar; 1440p card can exceed 560px, tabs retain space, widgets shrink/hide without flicker.

<a id="5-t3"></a>
### VCL-3 · Chat text and fullscreen scale
- Change: Chat text size.
- Gate: WAIT for real Zen checks. The owner confirmed the textZoom probe changed text without changing UI element size; the new preference and controls still need live layout, typing and persistence checks. Sidebar/detached, Big and fullscreen whole-chat zoom now have independent preferences (70/80/90% defaults). The single global text setting deliberately remains consistent across modes; the proposed per-mode text defaults and fullscreen width proposal are not implemented.
- Where: additional/video and focused tests.
- Owner check: Confirm text size and buttons, then fullscreen 90%.

First create a separate explicit owner-run `tests/console/video-chat-zoom-probe.js`; read fullZoom/textZoom and only set textZoom to 1.3 behind an explicit opt-in constant. **Do not proceed to text-zoom implementation until owner confirms text gets bigger while buttons stay similar and layout survives.** Never inject provider CSS/JS. Proposed mode table: sidebar full=.70/text=1.25, Big .80/1.35, fullscreen .90/1.10, detached .70/1.30. Scale only the independent chat browsing context; verify its context before/after, make writes idempotent, no site-wide ZoomManager. Re-evaluate fullscreen width with owner evidence.

If validated: text-size integer preference `zen.workspace.zentral.video_preview.chat_text_zoom`, 100–250 default 145, in video settings, numeric prefs and settings layout; organize layout, regenerate preferences and run settings checks. Add trusted A−/A+ controls in chat header, 10-point steps, live pref observer. Cover mode changes, refused contexts and unchanged video zoom. If text zoom fails or breaks layout, ask owner before any user-stylesheet proposal. Owner check: bigger text without bigger buttons, working A−/A+, fullscreen 90%.

<a id="6-t4"></a>
### VCL-4 · Performance
- Change: Performance.
- Gate: Live process and resize costs need owner measurement.
- Where: additional/video and focused tests.
- Owner check: Check resize smoothness, widget stability for 10 seconds, and about:processes CPU/memory before and after two minutes of busy chat in each mode.

No new permanent timers/subtree observers without documented measured costs. Test ≤1 coalesced chat layout pass/frame, no style reads in Big geometry writes; unrelated scroll 100× causes zero sync; ancestor/body scroll ≤1/frame; ≤8 chat observed nodes, widget observer +1; cached ancestor walk ≤1 per mode/card change; widget measurements ≤2 per state change, no 10-second idle oscillation. Owner measures `about:processes` before/after busy Twitch chat for two minutes in sidebar/Big/fullscreen; record MB and CPU, not assumptions. `docShellIsActive` experiment is not shipped: no owner CPU/resume evidence. Widget no-oscillation and process cost remain live checks; fake frame and observer counts are not measurements of Zen. Fakes do not establish compositor behavior.

## Owner gates and unresolved questions

T0 initial samples are recorded above; the owner has now confirmed text-only zoom behavior for T3. If measurements do not settle it, ask about sidebar tab reserve, side vs picture at 4:3, or permission for provider user stylesheet. These must not be silently assumed. Keep autoplay and provider/private isolation as separately unconfirmed.

## Revised plan and native library stacking

The owner-supplied [revised full plan](video-chat-layout-updated.md) changes T1: narrow compact uses below layout, and wide/short Big needs the three-column C arrangement, not the shipped two-column 332×187 calculation. Its fullscreen 480px chat width is a proposal for owner evaluation; the text-only zoom probe has now been owner-tested. T2 uses the proposed 58vh cap, pending owner trade-off. Probe dock rectangle is unavailable because `display:contents`; report seek and controls separately.

The owner also requests the video and chat above the sidebar but below Zen’s library download stack. Zen upstream identifies `#zen-sidebar-foot-buttons[zen-library-stack-open]` and `#zen-library-download-list`. A CSS z-index alone cannot place a normal-layer native stack above a top-layer popover. The owner now reports the z-height issue is solved after a browser update; no code change or mechanism attribution is claimed here.

### VCL-5 · Zen library stack ordering
- Change: Keep video and independent chat above the sidebar but below the native library download stack.
- Gate: DONE by owner report after the browser update: the library z-height issue is solved. The sample lines below had `library-open=no`, so they do not independently show the open stack or explain the change; no mechanism is inferred.
- Where: Video surface ownership and Zen native library stack.
- Owner check: Open the library stack over both player and chat; close it and confirm playback, focus and chat survive.

### VCL-6 · Embedded player and chat full zoom settings
- Change: Expose narrow-sidebar video, Big/wide-sidebar video and whole-chat zoom percentages in Zentral Settings and both generated Sine preferences. Existing defaults remain 62%, 75% and 70%. Big's existing plus/minus control multiplies the Big setting.
- Gate: WAIT for real Zen settings/persistence checks; chat text-only zoom is separately authorized under VCL-3. Embedded-video pref audit found only `queue_saved` absent from schema; it is persisted playlist state, not a user-facing setting.
- Where: Video settings and full/standalone numeric preference metadata, zoom consumers.
- Owner check: Change each zoom, confirm the appropriate provider UI scales live; restart to confirm persistence, then restore preferred values. Check controls remain reachable and playback continues.

### Native library investigation (VCL-5)

Zen upstream [`ZenLibraryWidget.sys.mjs`](https://github.com/zen-browser/desktop/blob/826dd8e0aacb5cc69a28ba73b2a1c9822471fc62/src/zen/library/ZenLibraryWidget.sys.mjs) builds `#zen-library-download-list` as a XUL `box` under `#zen-sidebar-foot-buttons`, toggles `zen-library-stack-open` on the footer and toolbar, and owns close timing and downloads interactions. Upstream [`zen-library-widget.css`](https://github.com/zen-browser/desktop/blob/826dd8e0aacb5cc69a28ba73b2a1c9822471fc62/src/zen/common/styles/zen-library-widget.css) uses an absolutely positioned normal-layer list and footer z-index 3 when open. This upstream source may not match the owner's Zen build; no live DOM or paint order was established here. A larger z-index cannot overtake the queue or chat top layer. Moving/replacing native controls, forcing the video popovers closed, or cutting a rectangular hole in them could break focus, playback, input or transparent areas, so none is shipped on speculation. The existing read-only layout probe reports `library-open` and `library-rect` for a later bounded live investigation.

## Latest owner session: Big geometry, text zoom and library

Owner reports the native library z-height issue is solved after the browser update. No mechanism, installed version or playback/focus result was provided; the two samples below have `library-open=no`.

- Tall Big: card `[1511,49,633,1383]`, side layout, video `[1516,100.6,323,181.7]`, chat `[1843,100.6,296,1326.4]`, details `[1516,357.9,323,1069.1]`. Owner reports unnecessary room below the player and excessive preference for side chat.
- Medium-wide Big: card `[717,451,1441,573]`, side layout, video `[722,502.6,570.7,321]`, chat `[1297,502.6,856,516.4]`, details `[722,898.9,571,120.1]`. Owner requests a larger picture. Both samples show one connected chat surface, matching measured context and no overlap; neither proves chat isolation, typing or player continuity.
- Text zoom: default `before-full=0.699999988079071 before-text=1`, opt-in `after-full=0.699999988079071 after-text=1.2999999523162842`. The probe incorrectly printed `write=not-applied` because it compared the float readback as the exact string `1.3`; the changed numerical value is real evidence of the property write. Owner confirms text can be adjusted without resizing UI elements. Typing, login and all layouts were not separately reported. Probe comparison now tolerates float representation; its default is still read-only and closing/reopening chat restores the prior context.

### VCL-7 · Detached chat overlaps widgets and library
- Change: Keep chat open after closing the queue while preventing it obscuring widgets and the Zen downloads stack. The owner reports overlap when chat remains active after closing the playlist; the overlapping chat appeared stale, its buttons did not respond, and it disappeared after a browser resize. It is not yet known whether this was an actual popover or a compositor artifact.
- Gate: WAIT for a before-resize read-only `tests/console/video-chat-detached-probe.js` sample plus the owner’s visible-remnant observation. The bounded fake-tested probe distinguishes an absent host from a connected host and records header hit testing, not compositor contents. `queueChatSync` uses the previous slot rectangle for detached chat and its independent popover remains in the top layer; this alone does not establish the cause of the unresponsive visual remnant. Do not close chat, move a live browser, suppress widgets/downloads, or claim the separate attached-player VCL-5 confirmation proves detached-chat ordering. Preserve context, login, stale-item controls and playback. A reservation or other safe placement must be checked for sidebar, viewport, widget and native-library behavior; avoid feedback loops and extra polling.
- Where: `additional/video/ZentralVideoPreview.uc.js`, `.css`; `additional/widgets/ZentralWidgets.uc.js`; `tests/video-queue-chat-open.test.cjs`; `tests/console/video-chat-detached-probe.js`.
- Owner check: If the unresponsive remnant recurs, before resizing paste the read-only detached-chat probe and report whether the visible remnant and working chat exist. After a fix, use widgets and recent downloads and check chat remains usable.

The owner says the other requested checks seem fine, without separate per-step results; retain detailed autoplay, fullscreen, typing, widget stability and zoom persistence gates until their specific observations are known.

VCL-3 implementation: `chat_full_zoom` preserves the existing sidebar/detached preference, and Big and fullscreen have separate whole-chat preferences. `chat_text_zoom` is independent of video and whole-chat zoom; `A−`/`A+` change the same saved global text preference. This differs from the proposed per-mode text table so that the owner’s explicit adjustment remains stable across mode changes.

<a id="vcl-8"></a>
### VCL-8 · Big controls auto-hide
- Change: Big header toggle enables a left-edge hover/focus dock without replacing the player; normal Big remains default.
- Gate: WAIT for real Zen playback, keyboard and chat geometry checks; source/fake tests do not render Gecko.
- Where: `additional/video/ZentralVideoPreview.uc.js`, `ZentralVideoPreview.css`, `tests/video-one-slot.test.cjs`.
- Owner check: With a test video playing in Big, press ◧ in the header. Move to the left strip or tab to it to reveal controls; move away to hide. Press ◧ again to keep them visible. Resize wide/narrow with chat closed/open, try fullscreen and return to sidebar, and confirm controls, chat and playback remain usable. Audio-only retains controls.
