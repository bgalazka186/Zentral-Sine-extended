# Current work queue details

### VIDEO-CHAT-LAYOUT · Big/sidebar chat layout: report remaining problems
- Change: Reopen the Big/sidebar chat layout only when a remaining user-visible problem is reported; current code already has auto-hide and layout attributes.
- Gate: No new layout change without a concrete report and a focused test.
- Where: additional/video/ZentralVideoPreview.uc.js and its stylesheet.

### VIDEO-AUTOPLAY · Verify the guarded playlist autoplay candidate
- Change: Verify the existing guarded candidate in Zen; no additional automatic-activation or same-document protocol change is authorized by this queue cleanup.
- Gate: REVIEW using the owner-provided plan in `work/video-autoplay-test-plan.md`. Exact installed candidate/build remains unconfirmed. Confirm first-item and natural-next audible playback, intentional mute/pause preservation and no unrelated activation effects. Per-site permission fallback remains HOLD and requires explicit owner approval; do not change permissions, force mute, or claim success from fakes or method-presence probes.
- Where: additional/video/ZentralVideoPreview.uc.js; additional/video/content/ZentralVideoActor.sys.mjs; work/advanced-model-review.md; work/video-autoplay-test-plan.md.

### PERF-TOGGLE · Feature suspend/resume performance
- Change: Determine whether toggling panels, Boost or Game Mode causes avoidable suspend/resume stalls or process growth.
- Gate: REVIEW; isolated fresh-profile trials only, one feature per run, 30-second settle, record process count and memory. Change lifecycle code only after a reproducible cause.
- Where: loader/ZentralRuntime.js; feature coordinators; privacy-safe probe notes.

### PERF-PAINT · Chrome paint source while video plays
- Change: Identify whether chrome-document paints near 90/s during video playback come from Zentral work or remote-browser compositing.
- Gate: REVIEW; compare the same video with Big closed, sidebar player visible and Big open; use a 10-second Gecko Profiler capture only after checking it for URLs.
- Where: additional/video/ZentralVideoPreview.uc.js; work/performance-consolidated-review.md.

### TRIPLE-1 · Triple View startup and Notes height
- Change: Check the owner-reported startup auto-open/autoload and remembered lower Notes height; make any required fix in loader so it works without the optional Startup mod.
- Gate: Secondary Views has a native-ready self-restore path and fake geometry tests, but startup and Notes-height persistence in real Zen remain unverified. Reproduce before changing code; do not read the restricted Notes monolith.
- Where: loader/; extension/panels/secondary-views/; tests/notes-triple-view-startup.test.cjs

### OW-123 · Duplicate favicon-only Notes row after restart
- Change: Distinguish the favicon-only duplicate Notes row after restart from real tabs and labelled entries; never delete owner tabs.
- Gate: BLOCKED until the owner authorizes Notes integration inspection or an approved Notes contract is available. If authorized, request only sanitized attributes, parent folder id and canonical entry identity.
- Where: Notes sidebar integration; Notes source remains out of scope pending that dependency.

### COMPACT-1 · Compact sidebar reveal and hold
- Change: Fix or retire the experimental window-entry reveal after measuring lag and hide timing; prefer Zen native behavior.
- Gate: Owner says the whole-browser performance issue appears fixed; do not equate that with a specific compact-reveal measurement. Verify whether any reveal/hold symptom remains before changing behavior.
- Where: additional/tabs/compact-hover/ZentralCompactHover.uc.js; tools/console/measure-compact-reveal.min.js

### PANEL-ALT · Panel modified-click and duplicate window
- Change: Investigate laggy Alt+click/Ctrl+Alt+click and the possibly invisible second WhatsApp copy.
- Gate: Needs a targeted window-open trace; do not assume which surface owns the duplicate.
- Where: extension/panels/interaction/

### POLISH-1 · Polish labels and live language switch
- Change: Correct any remaining untranslated Video tools/playlist, RSS or Library label and any broken live Settings language switch.
- Gate: Owner must report the exact remaining labels or behavior; the generic report does not establish which strings remain wrong.
- Where: additional/video/; additional/rss/; additional/library/; extension/settings/

### NOTES-FILES · Notes file actions
- Change: Check Trash and Show in folder only if the owner still observes a broken file action.
- Gate: REVIEW; no owner checklist or speculative code change. A report creates a focused bug row with a regression test.
- Where: Notes file actions.

### AGENDA-1 · Agenda row icon color
- Change: Check whether Agenda sidebar favicons follow reminder/event colors; repair only a reproduced remaining mismatch.
- Gate: `agendaFaviconUri` and the live-colour projection exist; `notes-agenda-icons` and `ow-148-agenda-colour-sync` cover fake reconciliation. Actual Zen icons and the restricted Notes integration remain unverified.
- Where: additional/notes/calendar/; additional/notes/zen/; tests/notes-agenda-icons.test.cjs; tests/ow-148-agenda-colour-sync.test.cjs

### CSS-12 · Zen Internet styles in web panels
- Change: Resolve delivery of Zen Internet panel CSS using the measured capability path, retaining the documented rollback choices.
- Gate: Need live zen-css probe result; do not switch actor/message-manager path based only on a fake.
- Where: docs/zen-internet-panel-css.md; tools/console/zen-css-probe.js

### VIDEO-QUEUE-RESTART · Playlist queue should survive browser restart
- Change: Preserve the active playlist and selected item across a normal browser restart, while retaining deliberate queue-close semantics and restoring without unexpectedly starting playback.
- Gate: Module teardown now preserves the saved preference and suppresses its final paint write, while explicit queue close still clears it. Fake tests cover selected row and idle/stale other-window teardown; real Zen restart, shutdown ordering and multi-window ownership remain unverified. The preference remains shared across windows, so concurrent active queues can still compete; this change does not solve general multi-window arbitration. Restoration remains a poster, not automatic playback; resume time is separate.
- Where: additional/video/ZentralVideoPreview.uc.js; tests/video-queue-remember-reopen.test.cjs

### VIDEO-RESTORE · Clarify what disappeared after restart
- Change: Identify the reported item that disappeared after restart before changing persistence; queue and progress were observed to survive.
- Gate: The owner’s wording did not identify what disappeared.
- Where: additional/video/

### T3.3 · Drag Notes rows to reorder
- Change: Connect Zen sidebar drag events to the existing note-order/folder planner without changing real-tab drag.
- Gate: BLOCKED until the owner authorizes Notes integration inspection or an approved Notes contract is available; then require real Zen drag evidence.
- Where: additional/notes/zen/ZentralNotesZenSidebar.js and the Notes integration boundary.

### VIDEO-AB · Keep A–B marks across a replaced player document
- Change: Preserve or clear A–B looping correctly when the actor document changes; do not reuse stale media identity.
- Gate: Gecko reachability and safe semantics remain unproven; a deliberately red fake is not a live repro.
- Where: additional/video/

### VIDEO-SETTINGS-RACE · Queue settings reply order
- Change: Preserve the user's latest volume and speed when actor writes or replies overlap; avoid applying an obsolete document's state to the current item.
- Gate: A fake counterexample exists, but actual Gecko ordering and safe bounded settlement remain unresolved. Do not invent timing guarantees or issue extra player actions to reproduce it.
- Where: additional/video/ZentralVideoPreview.uc.js; tests/video-settings-per-item.test.cjs

### VQ-5.3 · Live-stream waiting limit
- Change: Provide a live-item limit without repurposing saved values or stopping actively playing streams unexpectedly.
- Gate: Needs VQ-1.19 provider evidence and a safe preference/migration decision.
- Where: additional/video/ and the named integration surface

### VQ-4.10 · Missing seek strips
- Change: Decide whether missing seek strips are still a desired fix.
- Gate: HOLD for owner decision; no code change until the decision is made.
- Where: additional/video/ZentralVideoPreview.uc.js.

