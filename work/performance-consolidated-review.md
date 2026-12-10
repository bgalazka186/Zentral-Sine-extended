# Zentral performance — consolidated evidence and review brief

## Purpose and provenance

This is a compact, privacy-safe briefing for an independent code reviewer. It combines two owner-provided feature-intervention reports and four later passive-observer reports. **Observed association is not proof of a cause or a bug.** Dates were not supplied; do not infer them from filenames or build IDs. The original intervention logs are in the conversation, not this file: the tables below preserve the principal measurements and recorded qualifications, not every original process/counter line. All four passive lines are transcribed below, with their common repeated fields consolidated losslessly.

Two intervention runs: Windows counters; Zen 1.26b, Zentral 3.5.1, source commit `87618410511283e15688632644b4fbc38a3c4f26`, reported 2560×1440, scale 1, six logical cores. Latest code branch at this briefing is `2a2b8b0` (performance runs' exact installed build after `8761841` is **not confirmed**). Browser and mod version/build for the later passive runs were not explicitly restated. No URLs, titles, personal content or private process origins are needed.

Intervention probe `tools/console/probe-feature-cost.js`: 3 passes; fixed order baseline before → widgets off → notes off → RSS off → video off → panels off → panel-enhancements off → Boost off → baseline after; target 12 s per row, 2.5 s settle after each transition. It suspends and reinitializes features; it is **not passive**, can affect playback/panels/sites, and adds console, snapshot, timer, rAF, paint and MutationObserver overhead. Do not run it on an important session. All switched features were reported active again and 0 were unverified restored; endpoint state is not proof of uninterrupted playback or full restoration of site state. Hardcore reported `on:true`, `level:0`, `effects:true`, `paused:false` and no pause holds: effects-only level, **not** proof Hardcore was entirely off. Long-task API unsupported means unknown, not zero.

Columns in the two tables: CPU and main thread are % of **one core** (not % of the six-core machine); `>50` is count of rAF intervals >50 ms, `timer max` is maximum 100 ms timer lateness in ms, `mut/s` is chrome-document MutationObserver records/s, not site DOM changes or proven writes by a particular feature. Process-level CPU samples have separate timing, churn and possible missing coverage. `panels off` rows are explicitly **excluded** for feature-state mismatch; do not use them as valid savings estimates. Feature checks are at row boundaries only. Parent snapshots, paints and rAF are not independent causality evidence.

## Run 1 — no sites loaded

Owner: no sites loaded, sidebar visible, “launch at startup disabled” (exact setting unclear); visible effect during tests was sidebar items disappearing/reappearing. All rows had visible→visible, 2560×1440×1 unchanged, ~12 s; maximum snapshot latency 2.9–6.6 ms. Browser still had web/extension processes; that does not prove a site was loaded.

| Pass | Row | CPU | main | paints/s | >50 | late ms | mut/s | Qualification |
|---:|---|---:|---:|---:|---:|---:|---:|---|
| 1 | baseline before | 4.8 | 3.1 | 0 | 0 | 0.9 | 1.3 | possible warm-up |
| 1 | widgets off | 4.8 | 3.4 | 0 | 0 | 0.9 | 0.2 | |
| 1 | notes off | 13.3 | 4.3 | 0 | 1 | 1.3 | 2.0 | |
| 1 | RSS off | 18.2 | 12.4 | 2.8 | 4 | 118.2 | 36.8 | two processes removed |
| 1 | video off | 5.3 | 3.8 | 0 | 0 | 1.1 | 0.2 | |
| 1 | panels off | 15.1 | 4.4 | 0.1 | 1 | 53.7 | 4.5 | excluded: feature-state mismatch |
| 1 | panel-enhancements off | 4.0 | 2.6 | 0 | 0 | 1.4 | 1.2 | |
| 1 | Boost off | 4.8 | 3.1 | 0 | 0 | 0.9 | 2.7 | |
| 1 | baseline after | 3.8 | 2.3 | 0 | 0 | 1.0 | 0.3 | |
| 2 | baseline before | 4.2 | 3.0 | 0.1 | 0 | 0.9 | 3.6 | |
| 2 | widgets off | 5.3 | 3.1 | 0 | 0 | 1.1 | 1.3 | |
| 2 | notes off | 15.0 | 4.2 | 0 | 1 | 55.8 | 3.5 | |
| 2 | RSS off | 11.2 | 6.8 | 3.2 | 1 | 48.1 | 32.5 | three processes added, two removed |
| 2 | video off | 10.3 | 7.4 | 0.2 | 3 | 188.0 | 0.8 | three processes removed |
| 2 | panels off | 5.1 | 3.1 | 0.2 | 0 | 18.7 | 7.4 | excluded: feature-state mismatch |
| 2 | panel-enhancements off | 3.4 | 2.1 | 0 | 0 | 0.9 | 0.4 | |
| 2 | Boost off | 4.7 | 3.8 | 0 | 0 | 1.3 | 1.0 | |
| 2 | baseline after | 3.4 | 2.0 | 0.2 | 0 | 1.0 | 1.7 | |
| 3 | baseline before | 5.2 | 3.4 | 0.3 | 0 | 1.0 | 8.7 | |
| 3 | widgets off | 3.9 | 2.6 | 0 | 0 | 1.5 | 0.2 | |
| 3 | notes off | 4.9 | 3.0 | 0.1 | 0 | 1.0 | 1.3 | |
| 3 | RSS off | 11.5 | 7.0 | 3.0 | 1 | 48.9 | 34.3 | three processes added, two removed |
| 3 | video off | 12.8 | 8.6 | 0.2 | 3 | 203.3 | 3.5 | three processes removed |
| 3 | panels off | 4.8 | 3.1 | 0.2 | 0 | 1.2 | 2.7 | excluded: feature-state mismatch |
| 3 | panel-enhancements off | 3.8 | 2.5 | 0 | 0 | 0.9 | 0.5 | |
| 3 | Boost off | 5.1 | 3.3 | 0.1 | 0 | 1.1 | 4.7 | |
| 3 | baseline after | 3.4 | 2.3 | 0 | 0 | 1.1 | 0.2 | |

Idle six baseline rows: median parent CPU 4.0% of a core, main 2.7%, mutations 1.5/s; all had zero intervals >50 ms. RSS-off: 224–248 tab-targeted mutations per row; content CPU incomplete in all three, and fixed order follows Notes. Video-off passes 2–3 had 3 long intervals each, max 205.6/228.1 ms and three processes removed each. Video content summary `0` represented only one clean process sample, not three confirmed zeroes. Notes-off CPU 13.3/15.0/4.9% of a core. Final reported sum of process memory 1664 MB, not a baseline for a leak claim.

## Run 2 — active usage

Owner: multiple sites loaded, panel autolaunch enabled, video playing, queue/playlist loaded, other normal activity; site/panel details and continuous player state not supplied. Boundary visibility and display reported unchanged. The setup changed several variables simultaneously versus Run 1, so it is not a controlled A/B comparison.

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

Six baseline rows: pooled median parent 49.8% of one core, main 35.5%, 90.1 paints/s; parent ranged 42.3–154.2%, so the pooled median hides serious late-row variability. RSS-off recorded 214–224 tab-targeted mutations per row, with names mostly `@other`; no writer is identified. Panel-enhancements-off followed panels suspend/resume in every fixed-order pass: parent 116.2–132.6%, 10–25 long frame intervals, 6.4–7.6 s max timer lateness; a process was added every row. Following Boost-off and some after-baseline rows also stalled. Boost pass 3 timer maximum 11116.8 ms and 31 long intervals. Slow process snapshots, overruns and process additions make some content CPU incomplete; Boost summary's 121.2% content CPU came from only one complete/fast sample, not three comparable samples. Browser-process memory was 1582 MB at first baseline versus 3214/3410/2950 MB in panel-enhancements-off rows; final sum of reported process memory 7248 MB. Different workloads/processes and snapshot timing do not establish a memory leak, a source of churn or causation.

## Later passive observations — four individual runs

Probe `tests/console/performance-passive-probe.js`: no feature toggles or pref writes; 45-second timer, one document-wide MutationObserver, one rAF loop, once-per-second full `ZentralRuntime.snapshot()`. Captures total **chrome document** mutation records and separately allowlisted attribute mutations whose target is a `tab`; no DOM values, URLs, tab IDs, page titles or writers. It does not measure CPU, process memory, paint rate, playback continuity or site content mutations. Its overhead can grow during mutation storms. Time is actual elapsed rather than the requested duration; rate calculations below use reported elapsed time. It records only start/end visibility and size, and samples state at one-second intervals. A single long rAF interval is not proof of a long task or of who caused it.

For all four runs: visibility `visible>visible`; `tab-attributes=0` and every reported tab-attribute bucket (`data-active`, `data-loaded`, `data-tab-loaded`, `bgalazka-tab-panel-launcher`, `hidden`, `aria-expanded`, `class`, `style`, `other`) was 0; at start and end all were `active`: `panels`, `panel-enhancements`, `geometry`, `corner-panels`, `panel-toolbar`, `extension-settings`, `browser-integrations`, `panel-styles`, `widgets`, `notes`, `rss`, `video`, `boost`. `sampled-transitions=none`, `overflow=0`, `unavailable-samples=0`. These are sampled endpoints, not proof there was no transient change.

| Run | Owner-reported action/setup | reason; seconds | start size → end size | mutations (approx/s) | rAF intervals | >50 ms | max interval ms |
|---|---|---|---|---:|---:|---:|---:|
| P1 | A few sites and calendar open; widgets/sidebar visible; YouTube playing in embedded Big Picture; no resizing reported | complete; 45.0 | 2560×1440×1 → 2560×1440×1 | 306 (6.8/s) | 8092 | 0 | 22.2 |
| P2 | Rapid, very aggressive window resizing | complete; 90.4 | 1869×1072×1 → 2030×1145×1 | 106798 (1181/s) | 1240 | 910 | 350.1 |
| P3 | More normal resize speed with slight stops; resizing throughout the test | complete; 46.0 | 2148×1240×1 → 1486×1116×1 | 55670 (1210/s) | 2496 | 432 | 150.1 |
| P4 | One resize using maximize button | complete; 45.0 | 1878×924×1 → 2560×1440×1 | 1271 (28.2/s) | 7970 | 5 | 100.0 |

P2–P4 were subsequent tests; exact workload, installed revision, and interaction rate were not separately confirmed for each. Owner describes ordinary resizing as **slightly laggy but usable**; P2 was deliberately extreme. P3 continued resizing throughout 46 s and is a sustained test, not necessarily representative of normal short bursts. The 45-second P2 timer yielded a 90.4-second report; callback scheduling may have been delayed, but the cause/timing is not established. P1 and P4 had approximately 180 rAF callbacks/s over their elapsed windows; this does not measure actual display refresh, paint rate, CPU or user-visible playback. No per-time buckets exist: neither P4's five long intervals nor its mutations can be attributed to the maximize event. P2 and P3 count rates are similar, but different lengths, sizes and manual actions prevent precise A/B conclusions. Big Picture-closed sustained-resize and no-probe subjective comparisons were suggested but **not yet supplied**.

## Code-derived leads — hypotheses to validate, not diagnoses

1. **Transitions and state mismatch.** `loader/ZentralRuntime.js` `suspend()` destroys a feature scope; for a coordinator it calls `resetPartsOf`, setting owned part records to `registered`, then `resume()` activates it again. `loader/ZentralCatalog.js` lists `panels` coordinator parts and `panel-enhancements` dependencies. The feature probe's `qualify()` expects only the selected feature state to differ from the full baseline. This provides a plausible code-level explanation for the excluded panels-off rows if initially active part records changed; original row report did not name the differing states. It also offers a plausible source of transition work, but does not establish the cause of subsequent stalls.
2. **RSS-off tab activity.** Both intervention runs associate RSS-off with ~214–248 tab-targeted records/row after Notes in a fixed order; passive normal and resize runs report zero tab-attribute records. `extension/panels/corner-tiles/ZentralCornerPanels.uc.js` can update a tab launcher attribute but guards unchanged values; the supplied counts lack attribute/writer attribution. RSS suspension, preceding Notes resume, browser/site work and other delayed transitions remain alternatives. Do not use observer delivery stacks as proof of the writer. `tools/console/tile-sync-probe.js` includes IDs/caller frames and speculative historical comments; do not publish raw output without privacy review.
3. **Video-off/Notes-off and process churn.** Intermittent idle Video-off long frames followed RSS-off; Notes-off CPU varied widely. Test isolated transitions and post-transition recovery rather than assuming either feature is intrinsically costly. Process removals/additions can make content counters incomplete.
4. **Resize and Big Picture.** `additional/video/ZentralVideoPreview.uc.js` contains coalesced Big geometry and independently hosted chat positioning; CSS in `additional/video/ZentralVideoPreview.css` uses an opt-in Big auto-hide dock that resizes/pushes the player when revealed. On narrow Big windows with side chat, dock plus chat can leave little width for video; this is a layout hypothesis, not an owner-confirmed symptom or attribution of the browser-window resize storm. Investigate actual resize handlers, observers, style writes, widget allocation, browser compositing, active sites and native Zen together. The reports alone cannot distinguish any of them.
5. **Passive probe caveat visible in code.** `feature-end` is the last successful sample: if the final snapshot fails it can show an earlier state instead of unavailable. All four owner reports here explicitly say zero unavailable samples, so that caveat does not invalidate their reported endpoint. The full snapshot builds feature, source, CSS and diagnostics state each second and may itself cost time. Aggregate counts lack timing and component attribution; compare instrumentation overhead using independent OS/profiler measurements before inferring regression.

## Suggested review questions and safe validation

- Identify concrete resize/observer feedback loops, unnecessary DOM/style writes, layout reads after writes, expensive resize reflows, repeated timers/IPC and lifecycle cleanup/reinitialization issues. Cite exact current code paths and distinguish static risks from demonstrated runtime causes. Do not treat historical comments or prior profiling labels as ground truth.
- Propose low-overhead, bounded diagnostics with privacy-safe allowlisted component/time-bucket counts and independently measured overhead; unknown state must remain unknown. No raw URLs, titles, arbitrary IDs, caller stacks or process origins. Collect Gecko Profiler traces around repeatable resize and panel transitions if feasible, after reviewing privacy. A MutationObserver callback stack does not identify the original writer.
- Repeat matched trials in a disposable Zen profile: same window size, settings, sites, scale, workload and duration; counterbalance order; baseline with no action; normal short bursts and sustained drag; Big Picture open vs closed; probe off vs on for subjective feel/independent counters. Change one factor at a time. For transitions, isolate panels-only, panel-enhancements-only, Boost-only, RSS-only and Notes-only across fresh matched sessions, verify state and restoration, and test longer settle. Never suspend features on an important session or infer playback continuity from restored feature flags.
- Recommend smallest evidence-backed fixes and tests. Fake DOM/source tests cannot establish actual Gecko layout, CPU, audio or provider behavior. Preserve autoplay, intentional mute/pause/seek, provider/ad and chat isolation, no extra player, no permissions changes, existing stacking and lifecycle contracts. Avoid speculative changes to working behavior; flag regressions separately from measurements.

References: `work/performance-idle-zen126b-8761841.md` and `work/performance-real-usage-zen126b-8761841.md` contain the original condensed analyses; `work/performance-investigation.md` contains safe owner procedures and tracked leads PERF-14–20; `tests/performance-passive-probe.test.cjs` is a fake test, not real Gecko profiling. Earlier autonomous checks passed 628/628 test files; they do not validate the live performance conclusions.
