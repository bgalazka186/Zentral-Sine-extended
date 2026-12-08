# Combined owner checks

### OWNER-GENERAL-PROBE · General read-only owner check
- Change: Use a second single paste for bounded window/tab and feature-state counts, widget presence, current media owner and Game Mode snapshot counts. It never controls the browser or reads page titles, URLs or note text.
- Gate: Owner snapshot: 55 tabs, 25 active / 0 failed features, widgets/Boost/Video present, Game Mode off, zero Restore counts and queue media owner. This does not prove layout, performance, independent installs or Restore; sample again before Restore for that scenario.
- Where: tests/console/owner-general-check.js; tests/owner-general-probe.test.cjs
- Owner check: Paste in the normal Zen Browser Console and share the copied line. When relevant, paste again immediately before Restore; describe separately what you saw.

### OWNER-VIDEO-PROBE · Combined fullscreen Video check
- Change: Use one privacy-bounded paste to collect fullscreen boxes, two pointer phases, sampled queue clock/audio state and media-controller capability while an existing queue video plays. It does not start, stop, navigate or close media.
- Gate: First report: 3134/3966 events, including head and stage paths; owner moved over the strip above the video. Second report (1920×1080): 1053/5103 events, all on stage/browser and none on head; owner moved across the embedded video title. Both clocks advanced, muted=no, controller audible=yes; owner confirms hearing audio. Hardware routing remains unconfirmed.
- Where: tests/console/owner-video-check.js; tests/owner-video-combined-probe.test.cjs
- Owner check: In disposable queue Big fullscreen paste it; move over the header 8 seconds, then the picture 8 seconds. Share its report and confirm both movements, picture coverage and audible/visible playback. No titles or URLs.
