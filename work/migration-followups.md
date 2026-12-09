# Reconciled follow-ups

### BOOT-COVERAGE · Complete per-feature boot coverage
- Change: Inventory boot/lifecycle coverage by catalog feature, then add appropriately scoped boot tests where missing, including dependency-coordinator startup. Do not count a partial fake as a universal boot proof.
- Gate: Archived `TODO_OPEN_ITEMS.md` §7 asks for one boot test per feature. Existing sampled fakes cover Widgets, Tab Unload, RSS, Video, Boost, Library, Compact Hover and Logger with differing guarantees. `ow-145-panels-resume-restarts-parts.test.cjs` checks real catalog relationships and lifted suspend/reset behavior; `hardcore-startup-gate.test.cjs` checks lifted runtime decisions including a narrow inert-window startup path. Neither proves full dependency-coordinator startup, catalog-wide boot coverage or real Zen behavior. The Notes monolith remains off limits.
- Where: loader/ZentralCatalog.js; loader/ZentralRuntime.js; tests/; archived `docs/archive/todo-2026-12-08/TODO_OPEN_ITEMS.md` §7.
- Owner check: After independently tested changes, check actual startup and teardown in a disposable Zen profile; fakes do not establish browser lifecycle behavior.

### RUNTIME-STARTUP-COST · Compare runtime startup cost
- Change: Compare the measured own-load timing of `loader/ZentralRuntime.js` with the historical 49 ms baseline and identify call costs before proposing optimization.
- Gate: Archived §7 requires a comparable Gecko startup profile; diagnostic timing alone is not a call breakdown, and hardware/startup configuration can make comparisons misleading. Do not claim a regression or saving without comparable evidence.
- Where: loader/ZentralRuntime.js; archived `docs/archive/todo-2026-12-08/TODO_OPEN_ITEMS.md` §7.
- Owner check: Collect a privacy-safe Gecko startup profile on a comparable setup if practical; report timing and setup, not page titles, URLs or profile contents.
