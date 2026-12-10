# Reconciled follow-ups

### BOOT-COVERAGE · Complete per-feature boot coverage
- Change: Inventory boot/lifecycle coverage by catalog feature, then add appropriately scoped boot tests where missing, including dependency-coordinator startup. Do not count a partial fake as a universal boot proof.
- Gate: Archived `TODO_OPEN_ITEMS.md` §7 asks for one boot test per feature. Existing sampled fakes cover Widgets, Tab Unload, RSS, Video, Boost, Library, Compact Hover, Logger, Startup, Tab Drag and Colorful Folders with differing guarantees. Colorful Folders now has fake coverage using its real initializer and the real runtime scope: passive registration, bounded startup timers, tree observer, owned stylesheet, preference/listener cleanup and stale callbacks after reinitialization; an observer-disconnect mutant fails. It is not live Zen or a catalog-wide proof. Tab Drag now has fake registration/start coverage for preference-gated native readiness, trusted primary-tab recovery, unload and stale lifecycle ownership; targeted trust and ownership mutants fail. Its existing drag behavior test exercises native wrappers separately. The actual Startup initializer now has fake coverage for inert registration, duplicate init, owned observer/listener/stylesheet cleanup, old-disposer safety and delayed session-restore completion after teardown; targeted observer and stop mutants fail. This is not real Zen or catalog-wide coverage. `ow-145-panels-resume-restarts-parts.test.cjs` checks real catalog relationships and lifted suspend/reset behavior; `hardcore-startup-gate.test.cjs` checks lifted runtime decisions including a narrow inert-window startup path. Neither proves full dependency-coordinator startup, catalog-wide boot coverage or real Zen behavior. The Notes monolith remains off limits.
- Where: loader/ZentralCatalog.js; loader/ZentralRuntime.js; tests/; archived `docs/archive/todo-2026-12-08/TODO_OPEN_ITEMS.md` §7.
- Owner check: After independently tested changes, check actual startup and teardown in a disposable Zen profile; fakes do not establish browser lifecycle behavior.

### RUNTIME-STARTUP-COST · Compare runtime startup cost
- Change: Compare the measured own-load timing of `loader/ZentralRuntime.js` with the historical 49 ms baseline and identify call costs before proposing optimization.
- Gate: Archived §7 requires a comparable Gecko startup profile; diagnostic timing alone is not a call breakdown, and hardware/startup configuration can make comparisons misleading. Do not claim a regression or saving without comparable evidence.
- Where: loader/ZentralRuntime.js; archived `docs/archive/todo-2026-12-08/TODO_OPEN_ITEMS.md` §7.
- Owner check: Collect a privacy-safe Gecko startup profile on a comparable setup if practical; report timing and setup, not page titles, URLs or profile contents.

### SINE-PRESET-HINTS · Consider old numeric presets as hints
- Change: Preserve the old open question of whether Sine numeric fields should show former preset values as hints, separate from whether text entry works.
- Gate: Archived handoff §7 presents this as an unresolved product choice, not permission to alter settings. Check current behavior and any newer owner decision before proposing a design.
- Where: docs/archive/todo-2026-12-08/TODO_handoff.md §7; tools/lib/sine-prefs.cjs.
- Owner check: If promoted, agree which hints should appear and verify in a disposable Sine profile.

## Handoff reconciliation note

The older Notes roadmap explicitly records the owner's 2026-11-04 decision to assume previously listed real-Zen checks work and not re-add them unless a later Zen-only change needs one. Handoff §§9–11 and P2 list older fake-only checks; do not automatically revive them as new tasks without identifying a later applicable change or owner request. That decision is not evidence of a new live result. The later R1 handoff removed the older companion-window implementation, and later export work supersedes the P2 statement that ZIPs cannot contain assets. Handoff §11 says focused standalone Notes uses a popover; the current z-height map records focused/unfocused behavior, superseding §7's earlier non-popover description. Preserve any still-open product choices separately.

### LANG-DATA · Third-party languages without code edits
- Change: Reconcile the owner's 2026-12-03 requirement that third parties can add a language without editing code; this is distinct from adding another bundled language, which remains on hold.
- Gate: REVIEW: Notes documents data-file registration plus a build step, but `loader/ZentralRuntime.js` maps Settings to only `pl`, and widget-specific wording still branches on `pl`. The cross-feature scope, safe language-file discovery, Sine packaging and dropdown contracts need a bounded design and tests; do not claim the Notes-only documentation proves the whole product is extensible.
- Where: `docs/ADDING_A_LANGUAGE.md`, `loader/ZentralRuntime.js`, feature language tables, `docs/archive/todo-2026-12-08/TODO_OPEN_ITEMS.md` §7b D2.
- Owner check: When a safe design exists, install a disposable third-party language file and check Settings and affected features; do not bundle or select an extra language without approval.

## MIG-1 bounded reconciliation: 2026-12-10

- Archived Notes roadmap master `OPEN`/`PARTIAL` rows OW-66, OW-123, OW-125, OW-126, OW-137 and the separate T3.3 partial drag row already have active entries. Parking-lot P1–P5 map to NOTES-IDEAS and remain unapproved; do not implement them based on historical status.
- Handoff §7's encryption/default-size/layer decisions map to NOTES-DESIGN and its numeric-preset question to SINE-PRESET-HINTS. The later focused-Notes popover contract supersedes the historical non-popover claim. Existing owner-accepted behavior is not reclassified as an unverified bug.
- Open-items §6 maps its second-window/language/status/Triple View checks to OWNER-WINDOWS; §7 startup profile and per-feature boot contracts map to RUNTIME-STARTUP-COST and BOOT-COVERAGE. The 2026-12-03 answer for §7b D2 explicitly requires third-party languages without code edits; the data-driven Notes language guide does not prove Settings and Widgets support it. LANG-DATA now records this separately from the owner's hold on adding another bundled language.
- Execution index's halted/waiting rows retain their corresponding active VQ, AUD and VQ-3b.4 gates; the index is historical, so a shipped fake-tested subset is not Zen acceptance, and owner-cancelled VQ-12.2 stays cancelled.

This is a targeted cross-check of the named sections, not a claim that all historical prose or every live gate was exhaustively migrated. MIG-1 remains open; the Notes monolith was not read.

- The later `TODO_OPEN_ITEMS.md` §6l.2 distinguishes an unverified live click-to-load Video-in-Notes check from the blocked queue-to-Notes integration; OWNER-VIDEO-EXTRAS now preserves that narrow owner check without touching the restricted reader. The older clone Picture-in-Picture line was only a tentative idea, not an authorization; it remains under the mini-player hold and is not implemented. Its process-count observation maps to VIDEO-PROCESSES. The A-list measurement gates map to CSS-12 and VIDEO-PROCESSES; the separate off-chrome program remains SEP-P3 HOLD.
- `TODO_OPEN_ITEMS.md` §14.1–14.5 and §14.8 retain the owner-specific feature-cost questions under PERF-14; §14.6 and the warm-up label are implemented fake-only, not live performance results. §16.12 fullscreen and §16.14 ordinary Big-on-screen describe different measurements: VQ-3b.4 and VCL-4 must not collapse them into one cause or treat fake resize-write checks as Zen compositor evidence.
- Roadmap task details can contradict their master table: OW-131 says OPEN but its implementation and legacy record say shipped with an outstanding live owner gate; OW-132 is likewise fake-tested with a live gate. OW-66 now points to both checks rather than creating duplicate implementation tasks or declaring them accepted.
- The roadmap master explicitly marks OW-124, OW-127–134 as shipped with live gates. OW-66 now points to specific safe checks for labels/placeholder neighbors, narrow widget behavior, rain text, quick note, pill gestures, native picker teardown and performance measurement; no already-shipped row is reimplemented. Existing BOOST-LIVE, NOTES-PARK-LIVE and PERF-14 remain the relevant detailed neighboring gates.
- Archived §6l.1 tab-context action is already present and destructive source closure remains VIDEO-CLOSE-SOURCE HOLD. The separate shipped one-press closing-tab offer and ordinary handoff still need the disposable live check retained in OWNER-VIDEO-EXTRAS.

### LANG-2 · Additional language
- Change: Consider adding another bundled language only if requested; third-party extensibility is tracked separately as LANG-DATA.
- Gate: Owner explicitly said no additional language now; preserve Polish and English coverage.
- Where: docs/ADDING_A_LANGUAGE.md
- Owner check: Switch languages in an open Settings window and check translated labels.

## Historical handoff observations, not active tasks

The old handoff left possible horizontal panel-edge handle clipping and repeated position work for later investigation. These were old observations, not current owner reports, and the user notes some TODO items are historical. Keep the static trail here rather than elevating it to new work without evidence of a present problem. Current `ZentralPanelGeometry.css` places 12 px horizontal strips at -6 px while `syncEdgeFlush` covers only top/bottom; actual Zen placement and hit-testing are unknown. `docs/perf-audit-p3.md` records a later reveal optimization and the current position tracker coalesces window resize events, but neither is a complete drag profile. Reopen only on a current symptom or relevant measurement; do not claim either verified fixed, and preserve transform tracking and pointer-return generation behavior.

## MIG-1 bounded performance and media reconciliation

- Open-items §§1.5–1.9 describe old profiling experiments, Hardcore, Light and Game Mode; `docs/perf-audit-p4.md` documents the later implemented level-based Hardcore approach and a possible Gecko profile for unresolved idle costs. Existing PERF-14 and BOOST-LIVE retain current comparable-measurement and Game Mode checks. The old experiments are not new evidence of a present defect or an instruction to alter third-party settings. Do not infer that fake tests or the historic CPU fix establish current performance.
- Open-items §2.1 explicitly blocks a *separate* mini player. That binding hold is retained under the existing VQ-11.9 row; neither the existing queue nor the separate optional playlist export (VQ-11.11) lifts it. §2.2 group playback and §2.3 click-to-load note embeds already have Video owner checks and blocked Notes integration rows; their old implementation notes do not establish current Zen acceptance.
- This pass covers only those sections; the consolidated reconciliation and its limits are in `work/migration-reconciliation.md`. The Notes monolith was not read.

## Feature-cost probe accuracy rule change (owner authorized)

The idle feature probe is a comparative diagnostic, not a causal cost meter. Rows whose feature or surrounding state changed, or whose measurement was interrupted, must remain visible but must not contribute to a comparison; baseline states must match. Summaries should include all identified content process types and disclose unavailable or changed process coverage and snapshot timing. A negative comparison is not impossible: interactions and noise can make the off state more expensive. Game Mode must not be toggled by the probe; refuse to start while active rather than mislabel a comparison or change the user's preferences. Cleanup on exceptions must restore probe-owned state without overwriting user-owned holds; a refused, already-failed feature must not be retried or activated by the probe. Do not copy arbitrary DOM IDs or unrelated console messages. These changes tighten reporting and lifecycle guarantees; they do not prove real Gecko behavior or identify the cause of a performance problem.
