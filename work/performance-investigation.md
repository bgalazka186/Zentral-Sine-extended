# Performance investigation plan

These are **leads, not diagnosed bugs**. The [idle](performance-idle-zen126b-8761841.md) and [real-use](performance-real-usage-zen126b-8761841.md) reports differ in many factors and neither establishes what wrote the mutations, caused the stalls, or leaked memory. No runtime behavior has been changed. Each item below remains WAIT until comparable live Zen evidence identifies a reproducible problem; fakes do not close these gates.

<a id="perf-14"></a>
### PERF-14 · Coverage and measurement
- Change: Improve coverage only if needed.
- Gate: Comparable measurements required.
- Where: Existing feature probe; protocol B.
- Owner check: Run a matched trial and report missing counters.

**Coverage and measurement.** CPU counters are Windows-specific; missing process CPU/memory, process churn, slow snapshots, unsupported long-task APIs and zero valid samples are unknowns, not zero cost. Feature-off rows with state mismatches are excluded; baseline and post-transition effects can persist. First perform the passive controls below, then targeted interventions only in a disposable profile. Record incomplete data and probe overhead; improve instrumentation only if comparable runs still cannot answer a specific question. Preserve the earlier 14.6/14.7 work as implemented but fake-only.

<a id="perf-15"></a>
### PERF-15 · Panels transition and subsequent stalls
- Change: Isolate transitions and subsequent stalls.
- Gate: Reproducible matched sessions.
- Where: Protocols A and B.
- Owner check: Compare panels, enhancements and Boost separately.

**Panels transition and subsequent stalls.** Real-use panel-enhancements-off windows after panel suspension had 10–25 long frames and timer delays of 6.4–7.6 s; later Boost and baseline windows also stalled. Compare panels-only, panel-enhancements-only and Boost-only runs in separately restarted, matched sessions using protocol B. Compare their pre/off/post windows and run order; observe whether stalls follow a transition or recur with no transition. No row establishes which feature caused a stall. Gate: repeated matched live evidence before attribution or a fix.

<a id="perf-16"></a>
### PERF-16 · RSS-off/tab mutation association
- Change: Investigate RSS-off tab mutations.
- Gate: No writer identified.
- Where: Protocols A and B.
- Owner check: Compare RSS and Notes in both orders.

**RSS-off/tab mutation association.** Both runs showed many tab-targeted mutations during RSS-off, after Notes in the original fixed order. Use A for a stable baseline, then B with RSS only and Notes only, in both orders across restarted trials. Compare tab attribute counts and CPU against both baselines; use the passive probe in separate non-intervention sessions for general background counts. A MutationObserver delivery stack is not a reliable writer stack. Do not use `tools/console/tile-sync-probe.js` for sharing: it collects IDs/caller frames and its historical writer-attribution comments are speculative. Gate: recurrence under matched conditions, then a separately designed privacy-reviewed attribution test.

<a id="perf-17"></a>
### PERF-17 · Video-off transitions
- Change: Investigate video-off stalls.
- Gate: Disposable profile and reproducibility.
- Where: Protocol B.
- Owner check: Compare video-only before/off/after.

**Video-off transitions.** Idle passes 2 and 3 had three >50 ms frames and process removals in each video-off row; the aggregate content zero represented just one clean sample. Use a disposable idle profile and B with video only, first without playback. Only if safe, separately repeat with a test video/queue; stopping or interrupting playback is expected. Compare transition and baselines, process coverage and repeatability. Gate: reproduce without assuming video is the cause.

<a id="perf-18"></a>
### PERF-18 · Notes-off variable CPU
- Change: Investigate Notes-off CPU variability.
- Gate: Repeated matched measurements.
- Where: Protocol B.
- Owner check: Compare Notes-only windows and process coverage.

**Notes-off variable CPU.** Idle parent CPU was 13.3/15.0/4.9% of one core for Notes-off, with differing main-thread values. Use B with Notes only and matched restarted controls; compare both CPU counters, process changes and coverage, not just the highest row. Gate: reproducible difference or bounded explanation; do not assume Notes is expensive or faulty.

<a id="perf-19"></a>
### PERF-19 · Panel state mismatch
- Change: Explain panel off-state mismatches.
- Gate: Do not use excluded rows.
- Where: Protocol B.
- Owner check: Share requested versus observed states.

**Panel state mismatch.** All original panels-off windows were excluded; the panels coordinator owns multiple components and panel-enhancements depends on it. Run B panels-only in a disposable idle profile. Record reported required and actual states, pre/post restoration and any exclusions; do not count mismatched rows as valid off results. If unclear, report the mismatch rather than forcing component states manually. Gate: explain and reproduce the mismatch before changing dependency logic or using the row as evidence.

<a id="perf-20"></a>
### PERF-20 · Real-use CPU, paint, process and memory
- Change: Investigate real-use CPU, paint and memory trends.
- Gate: Stable repeated workload required.
- Where: Protocols A and B; OS Task Manager.
- Owner check: Compare matched idle, pages and media captures.

**Real-use CPU, paint, process and memory.** The real workload had a 49.8%-of-one-core median baseline and 90.1 paints/s; summed process memory differed from idle under different workloads. This is not proof of excessive CPU or a memory leak. In a disposable test profile use a fixed set of non-sensitive test pages, then add a single media/queue workload separately. With identical duration and activity, do three A captures for each condition and record OS Task Manager browser-process CPU/memory at start and end, elapsed time, browser version and process counts if available. Repeat after a fresh restart; note which site/media actions occurred. CPU and paint require the feature probe or OS tools: the passive probe does not measure them. Sustained growth across repeated cycles under a stable workload, not one snapshot, is a lead for a further targeted test.

# Owner instructions

## Safety and preparation

1. Back up anything important and use a **separate disposable Zen profile**, with no sensitive accounts, tabs, private windows, downloads or ongoing playback. Do not run interventions on your everyday session. The feature probe suspends/reinitializes features and dependent surfaces and may close or interrupt panels, media, chat or queues. Its cleanup restores feature state where possible, not playback continuity. A crash, forced exit or destroyed window may prevent cleanup; discard/restart the disposable profile if needed. Stop if unexpected behavior or disruption occurs.
2. Use the same Zen/Zentral builds, window size, visible sidebar, OS power mode and settings for each matched pair. Record changes such as panel autolaunch, effects level, tab count, and whether test media plays; don't supply URLs, titles, identities, account details or personal data. Let startup settle for two minutes. Keep the browser visible and don't interact during each timed capture except for a deliberately specified panel action. Background activity and observer overhead remain possible confounders.
3. Open the **Browser Console** with Ctrl+Shift+J (not the page Web Console). Paste only scripts from this repository that you have reviewed. Firefox/Zen may require enabling paste as instructed in its console. A capture copies its output to the clipboard, replacing its previous contents. Review and redact before sharing. Disable unrelated console output and don't share unrelated lines.

## A — passive 45-second check

1. Open `tests/console/performance-passive-probe.js` as text, copy the entire file, paste it in the Browser Console and press Enter. Leave Zen visible and still for 45 seconds. Wait for the `PERF passive observer` report; it is printed and copied if clipboard access works. If not, select just that report from the console. Do not launch another copy until it finishes.
2. Label the report with a non-sensitive trial number, build, elapsed settling time and condition (idle, test pages, or test video), plus any intentional action. Repeat three times with the same state. For a controlled UI-action test, do the exact same panel open/close sequence at the same time in three additional captures; compare with no-action controls. The report gives only aggregate document mutations, allowlisted tab-attribute counts, rAF gaps and sampled allowlisted feature states. It captures no tab IDs, attribute values, titles or URLs. One-second state sampling can miss short transitions; rAF gaps are not a CPU measurement and visibility/size changes invalidate a matched comparison.
3. To stop early, paste `Services.wm.getMostRecentWindow('navigator:browser').__zentralPerfObserve?.stop()` into the Browser Console. It prints a partial report and disconnects. The observer also cleans up when the window unloads. Restart the disposable profile if interrupted abnormally.

## B — targeted intervention (only after preparation)

1. Open `tools/console/probe-feature-cost.js` as text and make a **temporary local copy** to edit; leave the repository original unchanged. In its `CONFIG`, keep `seconds: 12`, `settleMs: 2500`, `baseline: true`, `pauseWhile: false`, set `passes: 3`, and replace the `features` array with exactly one of `["panels"]`, `["panel-enhancements"]`, `["boost"]`, `["rss"]`, `["notes"]`, or `["video"]`. Run one configuration at a time. This gives three repetitions, each with before/off/after rows; allow at least two minutes plus any delays.
2. Copy and paste the **whole temporary file** into the Browser Console. Wait for the final report and restoration summary; keep the window visible and do not run A concurrently. If Game Mode is active, the probe refuses to start: use the disposable profile with it inactive. To stop early, paste `Services.wm.getMostRecentWindow('navigator:browser').__featureProbe?.stop()` and wait for cleanup/report; do not close the window while cleanup is running. Check the printed restore verification, but do not treat that as proof of playback continuity.
3. Restart the disposable profile and repeat the same configuration at least twice more. For order-sensitive leads, repeat separate runs with the relevant single-feature configurations in the opposite order across matched restarted sessions. A single-feature run intentionally removes the original multi-feature ordering; a difference can be a transition/order clue, not proof. Use the same test workload and timings each time, and record intentional changes. Do not edit the script to forcibly suspend dependencies or include private paths/URLs in labels.
4. Inspect the full report before sharing: remove any URLs, origins, paths, page titles, process identifiers or other personal information. Share non-sensitive row names, state mismatch/exclusion and restoration status, CPU units and availability, frame/timer/paint/mutation totals, process additions/removals, snapshot latency/coverage and memory totals only. Preserve missing/invalid labels. Share the workload and trial order, not raw browser console history. If uncertain about safe redaction, share only a summary.

## Developer checks

`node tests/performance-passive-probe.test.cjs` runs a bounded fake-window test of the observer, state transition summaries, allowlisted attribute buckets, rAF counting, duplicate refusal, timer cleanup and no IDs/content in the report. It does **not** run Zen, measure real overhead, verify real process counters or prove causal attribution. Run the full AGENTS.md verification chain for repository changes. Owner live captures remain necessary even when all fakes pass.

## Possible improvements to the passive test

These are proposals, not implemented measurements or proof of a fault:

1. **Make timing actionable.** Add bounded, fixed-interval time buckets for mutations and long-frame gaps, and record visibility/size *changes*, not only the start/end values. This would show whether spikes align with an intentional action and flag a window hidden and shown mid-run, without collecting URLs, titles, or page contents. Bucketing adds work and cannot establish causality.
2. **Describe gaps honestly.** Distinguish current/end snapshot failure from the last successful sample, and label transitions spanning a failed sample as uncertain. Include snapshot duration and counts of unavailable or delayed samples; one-second sampling can still miss brief states.
3. **Measure overhead separately.** Compare repeated matched runs with and without the observer using an independent OS counter, and test a lower sampling frequency. The probe itself calls a full runtime snapshot every second, so its observations are not an uninstrumented baseline.
4. **Strengthen fake coverage before changes.** Add stop, unload, failed setup, clipboard failure, pending observer records, missing/throwing snapshots, state-transition overflow, and private-data sentinel cases. Run mutation tests against cleanup and redaction. Fakes establish bounded behavior, not Gecko performance or actual privacy of other scripts.
5. **Use paired live trials.** Repeat idle/no-action and deliberate-action runs with the same duration and conditions, counterbalance workload order, and report per-run values and missing coverage rather than only averages. Avoid the intrusive writer-stack probe until a separately reviewed attribution method is available.
