# Feature probe — real usage, Zen 1.26b, build 8761841

## Setup and scope

Owner-provided run (date not supplied): multiple sites loaded, Zentral panel autolaunch enabled, a video playing, a queue/playlist loaded, and other normal activity. The precise sites, panel contents, player state throughout the run, and whether activity was otherwise identical across rows are not known. No URLs, titles or private page information are needed here. The probe is an intervention: it suspends and reinitializes features and their dependent surfaces; it is not a passive view of uninterrupted normal usage.

Zen 1.26b, Zentral 3.5.1, 2560×1440, scale 1, six logical cores reported, build `87618410511283e15688632644b4fbc38a3c4f26`. Three passes, seven features and before/after baselines: 27 rows, 12-second target. Visibility and screen size/scale at row boundaries stayed the same. Hardcore reported `on: true`, level 0, effects enabled, not paused, no pause holds; this is not a completely off Hardcore mode. The probe reported all features active after their respective rows and zero features not verified restored. This does not by itself establish playback continuity or unchanged site state.

The full raw owner report is in the conversation. The following table preserves the principal per-row measurements; percentages for CPU and main thread are percentages of **one core**, not the whole six-core machine. `>50` is the count of frame intervals over 50 ms; timer maxima are in milliseconds, and mutations are chrome-document mutations per second. Process-category deltas in the raw report are separately sampled and can be incomplete.

## Measurements by row

| Pass | Row | CPU | main | paints/s | >50 | timer max ms | mut/s | Qualification |
|---:|---|---:|---:|---:|---:|---:|---:|---|
| 1 | baseline before | 42.4 | 32.0 | 91.1 | 0 | 4.0 | 5.7 | possible warm-up |
| 1 | widgets off | 43.6 | 32.7 | 90.7 | 0 | 18.9 | 7.4 | |
| 1 | notes off | 35.2 | 27.1 | 92.1 | 0 | 3.2 | 6.5 | |
| 1 | RSS off | 41.5 | 34.6 | 91.6 | 0 | 42.1 | 45.8 | |
| 1 | video off | 34.8 | 29.3 | 90.9 | 0 | 6.1 | 1.5 | |
| 1 | panels off | 31.0 | 24.6 | 90.9 | 0 | 3.9 | 4.8 | excluded: feature-state mismatch |
| 1 | panel-enhancements off | 116.2 | 80.2 | 56.8 | 10 | 6575.3 | 25.9 | process added; content incomplete |
| 1 | Boost off | 140.4 | 70.2 | 45.8 | 23 | 4894.2 | 5.5 | 15.8 s; snapshot max 4981.3 ms |
| 1 | baseline after | 154.2 | 82.2 | 57.3 | 13 | 4620.7 | 1.8 | 12.5 s |
| 2 | baseline before | 42.3 | 32.9 | 90.8 | 0 | 6.2 | 6.7 | |
| 2 | widgets off | 41.8 | 31.9 | 90.1 | 0 | 4.4 | 2.4 | |
| 2 | notes off | 32.9 | 24.7 | 91.1 | 0 | 3.4 | 2.5 | |
| 2 | RSS off | 42.8 | 34.8 | 90.9 | 0 | 40.8 | 37.9 | |
| 2 | video off | 35.0 | 28.6 | 90.4 | 0 | 6.4 | 4.9 | |
| 2 | panels off | 25.7 | 22.5 | 91.6 | 0 | 2.6 | 5.8 | excluded: feature-state mismatch |
| 2 | panel-enhancements off | 132.6 | 78.1 | 52.7 | 25 | 6435.0 | 10.3 | 15.5 s; process added; snapshot max 4893.0 ms |
| 2 | Boost off | 137.3 | 77.2 | 61.4 | 14 | 3944.8 | 7.4 | 13.2 s; snapshot max 1874.9 ms |
| 2 | baseline after | 49.0 | 37.1 | 90.1 | 0 | 10.6 | 1.8 | |
| 3 | baseline before | 50.5 | 33.9 | 90.1 | 1 | 84.8 | 4.2 | |
| 3 | widgets off | 39.1 | 31.4 | 90.2 | 0 | 4.1 | 3.8 | |
| 3 | notes off | 36.8 | 28.6 | 91.5 | 0 | 4.0 | 2.4 | |
| 3 | RSS off | 45.1 | 36.6 | 90.5 | 0 | 39.3 | 37.3 | |
| 3 | video off | 38.8 | 31.2 | 90.8 | 0 | 3.7 | 7.2 | |
| 3 | panels off | 28.3 | 23.7 | 90.3 | 0 | 4.2 | 4.7 | excluded: feature-state mismatch |
| 3 | panel-enhancements off | 126.6 | 86.1 | 50.6 | 14 | 7550.9 | 5.3 | 19.0 s; process added; snapshot max 799.9 ms |
| 3 | Boost off | 88.6 | 79.4 | 41.5 | 31 | 11116.8 | 13.0 | 12.3 s; 12.7 s instrument window |
| 3 | baseline after | 133.6 | 76.5 | 55.7 | 14 | 6689.0 | 2.9 | 12.2 s; snapshot max 1505.2 ms |

The report's pooled baseline median was 49.8% of one core (8.3% of the reported six-core machine), main-thread median 35.5% of a core, and 90.1 paints/s. Baseline CPU ranged from 42.3 to 154.2% of one core; the later heavy rows make one pooled median a poor description of a single stable state. Long-task API entries were unavailable, not zero.

## Analysis of this run

1. **Repeated serious transition-associated stalls.** All three `panel-enhancements off` windows had much higher browser-process CPU (116.2–132.6% of one core), frame delays (10–25 intervals above 50 ms) and maximum timer lateness of 6.4–7.6 seconds. Every such row followed `panels off` and its reactivation in the fixed sequence. They were also followed by expensive `Boost off` windows, and the first and third after-baselines remained expensive. This is a real pattern in the submitted probe samples; it does **not** establish that panel-enhancements itself caused it. A prior panel resume, automatic panel/site loading, other transitions, active media, browser work, and probe interactions are all possible contributors. The report cannot name the code or site responsible.
2. **The timer and frame stalls are not just a percentage issue.** The third Boost-off row recorded a maximum timer lateness of 11.1 seconds and 31 frame intervals over 50 ms; panel-enhancements-off pass 3 overran the requested window by 7 seconds. High snapshot latency and process additions make several process totals incomplete and weaken comparison with 12-second rows. A delayed timer/measurement is an observation, not a diagnosis.
3. **RSS-off tab mutations repeat in real usage too.** The three RSS-off rows had 37.3–45.8 mutations/s, including 214–224 `tab` mutations per 12-second row, versus baseline mutations of 1.8–6.7/s. The attribute names are grouped as `@other`, and no writer is recorded. This repeats the lower-load run's association, not a proof that RSS is the writer or that those tab mutations cause the severe later stalls.
4. **Video and Notes off have lower CPU medians than the pooled baseline**, but sites, playback, process counts and transition effects can change as features are suspended. The baseline is unstable and the probe is measuring removal/recreation, not a controlled isolation of steady-state feature cost. The apparent 29–30% baseline savings in the report must not be presented as causal or as expected savings in ordinary use.
5. **Panels rows remain excluded.** Suspending the `panels` coordinator can also change owned parts; the report does not identify which states changed, so the mismatch is not independently explained. Comparing their CPU as a normal one-feature off test would be misleading.
6. **Process and memory values are snapshots, not leak proof.** The original report's final sum was 7248 MB across reported processes. Browser-process memory was 1582 MB at the first baseline and 3214/3410/2950 MB in panel-enhancements-off rows; process composition, loaded panels and allocations changed across the run. The numbers justify profiling/repeated stable measurements, not a conclusion that a particular mod leaked memory. Process addition and slow snapshots also limit content CPU attribution. The Boost summary's content 121.2% comes from the only complete/fast Boost row, not three comparable measurements.

## Comparison with the no-sites run

See `work/performance-idle-zen126b-8761841.md`. Both runs used the same reported build, display size and effects-only level 0, but the owner changed **several factors at once**: loaded sites, panel autolaunch, playing video, queue and other usage. They are not a controlled A/B test.

| Observation | No sites loaded; autolaunch disabled | Real usage; panel autolaunch on, sites/video/queue active |
|---|---|---|
| Pooled baseline parent CPU | 4.0% of one core | 49.8% of one core; baselines varied 42.3–154.2 |
| Baseline main-thread CPU | 2.7% of one core | 35.5% of one core median |
| Baseline paints | 0/s median | 90.1/s median |
| RSS-off chrome mutations | 32.5–36.8/s in all passes | 37.3–45.8/s in all passes |
| RSS-off tab mutations | 224–248 per row | 214–224 per row |
| Panel-enhancements-off | 3.4–4.0% of a core, no frames >50 ms | 116.2–132.6%, 10–25 frames >50 ms; process added each row |
| Video-off | two rows with 205–228 ms max frame intervals and process removals | no frames >50 ms in its three rows |
| Final summed reported process memory | 1664 MB | 7248 MB |

The ~90 paints/s and much higher CPU are consistent with the active workload, including video, but the report cannot isolate its contribution from sites, panels, browser, GPU, extensions or the probe. The most actionable differential is the severe, repeated event **after the panels-off phase** in real usage, absent during the corresponding quiet rows; the combined change in environment prevents attributing it specifically to autolaunch or any feature. The recurring RSS-off/tab association appears in both environments and deserves a separately isolated investigation.

## Next safe step

Do not repeat destructive feature suspensions on an important playing session. First use a disposable profile/window and preserve the existing autolaunch state. Isolate one factor at a time: no sites vs a controlled site; panel autolaunch off vs on; playback/queue absent vs present. Use an explicitly opt-in diagnostic that labels panel suspend, resume, autolaunch and reactivation timings, captures bounded feature/part-state transitions and process-category/count changes without URLs, titles or arbitrary DOM IDs, and can compare a longer post-resume settle. Then collect a Gecko Profiler trace around a reproduced transition to identify the hot functions. Measure the quiet baseline separately. Do not claim the culprit or ship a speculative performance fix from these correlations alone.
