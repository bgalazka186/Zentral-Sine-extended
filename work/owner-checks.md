# Combined owner checks

### OWNER-GENERAL-PROBE · General read-only owner check
- Change: Use a second single paste for bounded window/tab and feature-state counts, widget presence, current media owner and Game Mode snapshot counts. It never controls the browser or reads page titles, URLs or note text.
- Gate: Owner snapshot: 55 tabs, 25 active / 0 failed features, widgets/Boost/Video present, Game Mode off, zero Restore counts and queue media owner. This does not prove layout, performance, independent installs or Restore; sample again before Restore for that scenario.
- Where: tests/console/zentral-combined-owner-check.js (passive mode); tests/combined-owner-check-launcher.test.cjs
- Owner check: Paste in the normal Zen Browser Console and share the copied line. When relevant, paste again immediately before Restore; describe separately what you saw.

### OWNER-VIDEO-PROBE · Combined fullscreen Video check
- Change: Use one privacy-bounded paste to collect fullscreen boxes, two pointer phases, sampled queue clock/audio state and media-controller capability while an existing queue video plays. It does not start, stop, navigate or close media.
- Gate: First report: 3134/3966 events, including head and stage paths; owner moved over the strip above the video. Second report (1920×1080): 1053/5103 events, all on stage/browser and none on head; owner moved across the embedded video title. Both clocks advanced, muted=no, controller audible=yes; owner confirms hearing audio. Hardware routing remains unconfirmed.
- Where: tests/console/zentral-combined-owner-check.js (playing + guided fullscreen mode); tests/combined-video-guided.test.cjs
- Additional report on c9bf72f: guided stopped `player-changed` before its normal sample; all phases were not observed. The report does not distinguish a queue advance, replacement, lost player or other identity prerequisite, and does not establish a fullscreen failure.
- Owner check: With a long disposable queue video playing in normal view, choose playing + guided fullscreen, follow the console stages and share the report. Confirm pointer movements, picture coverage, focus and audio separately; no titles or URLs.

### LIBRARY-REINIT · Library cleanup after reinitialization
- Change: Make the Library layout/background feature disposer idempotent so a stale second cleanup cannot erase a replacement instance's background.
- Gate: Real initializer and observers are covered in a fake, including reinit, old observer and duplicate disposer; a live Zen failure is not established. Layout and background are separate neighboring surfaces.
- Where: additional/library/ZentralLibraryResize.uc.js; tests/library-reinit-lifecycle.test.cjs
- Owner check: After an update, use a disposable profile to toggle the feature off/on, checking the selected Library background and optional layout; do not change settings merely to reproduce stale cleanup.

### Fullscreen-cost phase-label safeguard
- The separate `tools/console/fullscreen-cost.js` now refuses a Big or after phase if the enlarged surface disappears or changes during its samples, and refuses a Big phase containing fullscreen samples. This corrects misleading “one state” verdicts in fake replay; it does not compare surface identity across separate phase runs, prove smooth playback, or replace the live VQ-3b.4 gate. Its legacy clipboard prelude is separate from the privacy-bounded combined paste; do not run both together.

### OWNER-VIDEO-EXTRAS · Check delivered queue controls and integrations
- Change: Preserve the individual live checks for fake-tested queue subsets, rather than treating their historical done markers as Zen acceptance.
- Gate: Separate opt-in settings, providers and visibility states require deliberate owner actions; use a disposable queue/profile, restore changed settings, and never send links, titles or group names. These checks do not resolve the blocked unknown-duration button or A–B across document navigation.
- Where: additional/video/; tests/video-pinned-skip.test.cjs; tests/video-queue-ab-loop.test.cjs; archived `TODO_OPEN_ITEMS.md` VQ-1.31, VQ-11.1/4/6/12 and VQ-12.5/6/10.
- Owner check: (1) With known VODs, compare the copied timestamp privately after seeking; test rate bounds/label and next-item carry, A–B rewind and clearing on item change; check known/unknown totals after seek/reorder. Gradual accumulation has already been observed, not full unknown-duration discovery. (2) If desired, enable the default-off page/link menu and check append and card-drop without replacement; separately try caption modes on a captioned YouTube VOD and wheel/mute/playlist scrolling/carry. (3) If desired, enable hidden-track notifications, minimize and advance twice; report replacement without title. (4) For pinned/essential group skips, compare the displayed counts using disposable tabs; do not paste the historical group-name report. Report observations, not links or private data.

### VIDEO-AUTOPLAY-OBS · Queue startup still requires a click
- Change: Investigate the observed first-load and natural-next audible autoplay failure; preserve intentional mute, never change permissions silently, and distinguish queue advancement from playback. Inspect the one-shot retry eligibility and actor results before choosing an implementation.
- Gate: On f58df1e the owner again observed that the initial embed loaded without playing; Zentral Play started muted, while the embed’s own Play worked with sound. Natural end loaded the next embed but it did not play automatically. On c9bf72f the owner observed a natural transition to the next item, which required clicking inside the embed; initial queue loading also did not play automatically; the YouTube embed’s own Play button played with sound, whereas the separate Zentral playlist Play button played muted. The owner says playback worked after clicking Start in a diagnostic test and waiting; this was not unattended autoplay. The actor's explicit toggle has a muted fallback after a rejected play promise; this is consistent with the symptom but does not establish why audible playback was rejected or why the separate play-only retry did not succeed. A fake-tested bounded retry-after-settings-settle fix was made, but no live automatic-play fix is confirmed.
- Where: additional/video/ZentralVideoPreview.uc.js (`maybeStartQueuePlayback`); additional/video/content/ZentralVideoActor.sys.mjs; tests/video-autoplay-retry.test.cjs.
- Owner check: After a separately verified change, try a disposable queue with a known unmuted video, observe initial load and natural next, and report picture/sound without titles or addresses.

### c9bf72f passive and console observations
- The 60-second passive report sampled a connected, same-document YouTube queue with advancing clock, no paused samples and unmuted state; controller reported audible and playing. Retry and autoplay-next settings were enabled. It did not observe the startup attempt itself and cannot prove uninterrupted playback, actual sound, or the cause of a failure. The `autoplay=paused-at-start` field is the earlier recorded startup classification, not a contradiction of the later advancing state. The 40 visibility ticks are a count, not attributed CPU or proof of a regression; observer counts are a separate observer's proxy.
- The submitted Browser Console excerpt contains successful media requests, browser referrer warnings, report-only CSP notices, explicitly uBlock-blocked requests and unrelated page/extension traffic. These categories do not prove a Zentral error or the cause of autoplay failure. Raw network lines include private identifiers and request/session material; do not copy them into repository evidence or future reports.
