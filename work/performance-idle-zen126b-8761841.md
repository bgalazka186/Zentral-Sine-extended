# Idle feature probe — Zen 1.26b, build 8761841

## Setup and scope

Owner-provided run (date not supplied), from `87618410511283e15688632644b4fbc38a3c4f26`: no sites loaded, sidebar visible; owner reports “launch at startup disabled” and that the only visible change was sidebar items disappearing during their tests. The precise setting named by “launch at startup” was not supplied. Screen 2560×1440, scale 1, six reported logical cores; Zen 1.26b, Zentral 3.5.1. Three passes, 12 seconds per row, seven features, two baselines per pass: 27 rows. The browser console and probe were active. No URLs or page titles are needed to interpret this report.

Important: the probe reported Hardcore `on: true`, `level: 0`, `effects: true`, with `paused: false` and no pause holds. This is the effects-only level, not evidence that Hardcore was completely off. It did not report a change to that level. The owner reported no sites loaded, but the browser still had a web process, an extension process and browser UI activity; their presence does not prove a site was loaded or identify what was running.

The raw owner report is in the conversation. This document preserves the row measurements and conclusions, not the full raw process inventory of every row. Parent CPU values below are percentages of **one core** from the Windows process counter; the machine-percent column in the original divides by six. Parent and per-process snapshot counters are separate measurements with different sampling times.

## Results by row

`CPU` and `main` are percent of one core. `>50` is the count of frame intervals over 50 ms. `late` is maximum lateness of the 100 ms timer, in milliseconds. `mut/s` is chrome-document mutations per second. All rows reported visible→visible, 2560×1440×1 unchanged, approximately 12 seconds, and snapshot maximum latency 2.9–6.6 ms.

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

The probe reported every switched feature active after its row and `0 feature(s) not verified restored`. The owner observed sidebar elements reappearing; this is not a separate test of every feature's state or data.

## Analysis

- **Quiet baseline in this setup.** Across the six baselines the reported median is 4.0% of one core (0.7% of the six-core machine), 2.7% of one core on the main thread, and 1.5 mutations/s. All six had zero frames over 50 ms, with p95 5.6 ms. This is the instrumented, effects-only-level baseline, not an uninstrumented or normal-effects baseline and not proof of responsiveness in other workloads.
- **RSS-off rows merit investigation, not a claim that RSS causes idle load.** In all three, CPU was above baseline (18.2, 11.2, 11.5% of a core), mutations were 32.5–36.8/s, paints were 2.8–3.2/s, and each had process churn. Approximately 224–248 recorded mutations targeted `tab` nodes per row; most attribute names were privacy-grouped as `@other`. The RSS-off operation, prior Notes resume, delayed startup/cleanup, Zen, an extension, or another source could contribute. The fixed row order and 2.5-second settling do not distinguish these hypotheses. The counters do not identify the writer or a causal chain. Content-process CPU is incomplete on all three rows.
- **Video-off rows show intermittent stalls.** Passes 2 and 3 had three frames over 50 ms each, max frame intervals 205.6 and 228.1 ms, and timer maxima 188.0 and 203.3 ms; both also had three processes removed. Pass 1 had none of those stalls. These rows follow RSS off/resume each time, so a delayed effect of an earlier transition is an alternative to a Video-specific cause. Process churn prevents a complete content-CPU comparison for passes 2 and 3.
- **Notes-off CPU was inconsistent:** 13.3, 15.0 and 4.9% of one core. The report correctly flags high variation. It does not show that disabling Notes causes a regression or that Notes is expensive while enabled.
- **Panels comparison is unavailable.** All three rows were excluded because additional feature states differed from the original baseline. `panels` is a coordinator whose owned parts can change state with it; this is a plausible explanation but the report does not name the changing states, so it is not proven for this run. Do not turn those rows into a saving or a culprit.
- **Widgets, panel-enhancements and Boost:** the small median parent-CPU differences lie within this run's baseline spread. They do not establish a material saving or rule out costs under other conditions.
- **Probe limitations surfaced:** the `video` content summary shows `0` even though only one of its three process-coverage samples was complete; the summary does not disclose the number of valid content samples. Its value must not be read as three clean zeroes. Unknown mutation names and node identifiers are deliberately grouped for privacy, so they cannot attribute RSS-off tab writes. Long-task entries were unsupported, not zero. Snapshot state checks at row boundaries cannot rule out transient changes between samples. Sampling, console output, rAF, timer and mutation observer contribute their own overhead.

## Next safe investigation

Before a product change, reproduce in a disposable window/profile with the same effects level and no sites, and separate transition residue from steady-state cost. Use a diagnostic that records bounded, privacy-safe feature/part state changes and known tab-attribute categories, includes longer settling and/or counterbalanced ordering, and compares RSS-off both before and after other feature transitions. It must not expose tab titles, URLs, arbitrary DOM IDs or raw process origins. A Gecko profiler capture is needed to identify the hot functions; frame/timer counts and mutation correlation alone cannot identify the writer. Keep the original feature state and restore only probe-owned changes. No cause or fix is confirmed by this run.
