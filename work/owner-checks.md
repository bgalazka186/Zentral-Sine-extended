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
- Owner check: With a disposable queue playing in normal view, choose playing + guided fullscreen, follow the console stages and share the report. Confirm pointer movements, picture coverage, focus and audio separately; no titles or URLs.

### LIBRARY-REINIT · Library cleanup after reinitialization
- Change: Make the Library layout/background feature disposer idempotent so a stale second cleanup cannot erase a replacement instance's background.
- Gate: Real initializer and observers are covered in a fake, including reinit, old observer and duplicate disposer; a live Zen failure is not established. Layout and background are separate neighboring surfaces.
- Where: additional/library/ZentralLibraryResize.uc.js; tests/library-reinit-lifecycle.test.cjs
- Owner check: After an update, use a disposable profile to toggle the feature off/on, checking the selected Library background and optional layout; do not change settings merely to reproduce stale cleanup.

### Fullscreen-cost phase-label safeguard
- The separate `tools/console/fullscreen-cost.js` now refuses a Big or after phase if the enlarged surface disappears or changes during its samples, and refuses a Big phase containing fullscreen samples. This corrects misleading “one state” verdicts in fake replay; it does not compare surface identity across separate phase runs, prove smooth playback, or replace the live VQ-3b.4 gate. Its legacy clipboard prelude is separate from the privacy-bounded combined paste; do not run both together.
