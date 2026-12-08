# TODO — current work queue

## Working contract
- This is the only active work list. Read the **list** first, then the matching **details**; order is top to bottom.
- `[ ]` means not done; `[x]` means owner-confirmed done. The state after the flag says why it can or cannot be worked:
  `READY` = actionable now; `WAIT` = owner/Zen evidence; `BLOCKED` = a named dependency or safety contract;
  `HOLD` = explicit owner decision; `REVIEW` = not verified enough to schedule. Never treat these as done.
- Take the first READY item whose dependencies are met, one task per commit. If none is READY, do not guess:
  report the first useful owner check or work on an explicitly authorized independent item.
- Bugs: failing test first and `/tmp` regression proof where applicable. Test the neighboring surface too. Fakes are not Zen.
- DONE IN CODE moves to WAIT with a short owner check; only the owner confirms DONE. Keep IDs stable. On confirmation,
  change `[ ]` to `[x]`, append one line to `docs/LEGACY_done_rows.md`, then remove both row and details in a later cleanup.
- Keep each detail concise: problem/change, gate or dependencies, where, and a 30-second owner check. Split large work
  into independently shippable children before it is READY. No histories, pasted reports or duplicate task copies.
- Keep this file under 40,000 bytes. If more work will exceed the limit, move **details** into small linked `work/` files,
  retaining one authoritative index row per task, linked to its detail; never silently drop a task. If the list itself
  outgrows the limit, put consecutive rows in `work/` index pages linked in order as `- [index](work/name.md)`.
  Archived lists are frozen history, not a work queue. Migration may consult them only to complete MIG-1.
- Video is frozen except tasks that name it. Do not read the Notes monolith or generated bundles. No version bump.
- Run `node tools/check-todo.cjs` on every list edit and the AGENTS.md verify chain before each commit; preserve owner
  decisions, safety gates and real/fake distinctions.

## List — next first

No code task is currently verified READY. The first owner evidence request is **OWNER-VIDEO-PROBE**; MIG-1 is the first READY task: finish the
unfinished migration, not a license to repeat broad audits or feature work. Sort new READY bugs before new features;
retain this relative order unless the owner changes it. `VQ-12.2` was cancelled and its ID is not reused.

- [ ] **MIG-1** · READY · Finish checking the old work lists for anything missed
- [ ] **OWNER-GENERAL-PROBE** · WAIT · General read-only owner check
- [ ] **OWNER-VIDEO-PROBE** · WAIT · Combined fullscreen Video check
- [ ] **VQ-1.37** · WAIT · Fullscreen picture and controls
- [ ] **VQ-3b.4** · WAIT · Big-picture lag, edge glitches and fullscreen cost
- [ ] **OW-123** · WAIT · Duplicated Notes rows after restart
- [ ] **T3.3** · WAIT · Drag Notes rows to reorder
- [ ] **COMPACT-1** · WAIT · Compact sidebar reveal and hold
- [ ] **PANEL-ALT** · WAIT · Panel modified-click and duplicate window
- [ ] **POLISH-1** · WAIT · Polish labels and live language switch
- [ ] **SETTINGS-1** · REVIEW · Put developer-only settings behind Advanced
- [ ] **NOTES-P3** · BLOCKED · Split the Notes monolith into safe pieces
- [ ] **SEP-P3** · HOLD · Off-chrome technical-tab program
- [ ] **VIDEO-AB** · BLOCKED · Keep A–B marks across a replaced player document
- [ ] **VIDEO-RESTORE** · WAIT · Clarify what disappeared after restart
- [ ] **NOTES-FILES** · WAIT · Check existing Notes file actions
- [ ] **NOTES-FILE-IDEAS** · HOLD · Additional Notes file options
- [ ] **NOTES-IDEAS** · HOLD · Other parked Notes and Agenda proposals
- [ ] **LANG-2** · HOLD · Additional language
- [ ] **HW-Q2-Q4** · WAIT · Display and monitor context for performance
- [ ] **TRIPLE-1** · REVIEW · Triple View startup and Notes height
- [ ] **AGENDA-1** · WAIT · Agenda row icon color
- [ ] **OWNER-WINDOWS** · WAIT · Window, language, status and Triple View checks
- [ ] **VIDEO-PROCESSES** · WAIT · Compare Video receiver process counts
- [ ] **ICS-SYNC** · HOLD · Calendar external sync
- [ ] **OW-66** · WAIT · Live checks for earlier sidebar fixes
- [ ] **OW-125** · WAIT · Zen 1.24.3b compatibility
- [ ] **OW-126** · WAIT · Little Zen and Twilight compatibility
- [ ] **OW-137** · WAIT · Boost tray owner diagnostic
- [ ] **CSS-12** · WAIT · Zen Internet styles in web panels
- [ ] **PERF-14** · WAIT · Outstanding feature-cost measurements
- [ ] **AUD-01-02-16** · WAIT · Player move and top-layer survival
- [ ] **AUD-06-07** · WAIT · Observer and batch costs
- [ ] **AUD-08** · WAIT · Idle Video scheduler
- [ ] **AUD-11** · WAIT · Player liveness detection
- [ ] **AUD-12** · BLOCKED · Notes browser-reparent inventory
- [ ] **BOOST-TEARDOWN** · WAIT · Check Game Mode after Boost reinitialization · [details](work/boost-lifecycle.md#boost-teardown)
- [ ] **BOOST-LIVE** · WAIT · Boost widget, Game Mode and Restore owner checks
- [ ] **CLONING-DIAG** · WAIT · Native-cloning diagnostics and retry placement
- [ ] **OWNER-CHECKS** · WAIT · Check shipped UI and lifecycle changes in Zen
- [ ] **VQ-1.19** · WAIT · Twitch provider health
- [ ] **VQ-1.35** · WAIT · Distinguish similar Video icons
- [ ] **VQ-1.36** · WAIT · Readable embedded-player top bar
- [ ] **VQ-3.6-3.8** · WAIT · Check queue advance and countdown in Zen
- [ ] **VQ-3.4** · WAIT · Autoplay and audible start
- [ ] **VQ-3.5** · HOLD · Autoplay permission option
- [ ] **VQ-4.10** · WAIT · Missing seek strips
- [ ] **VQ-5.3** · BLOCKED · Live-stream waiting limit
- [ ] **VQ-7.1** · BLOCKED · Queue links from Notes · [details](work/video-notes.md#vq-7.1)
- [ ] **VQ-7.2** · BLOCKED · Notes play-embeds count · [details](work/video-notes.md#vq-7.2)
- [ ] **VQ-7.3** · BLOCKED · Use Notes link labels · [details](work/video-notes.md#vq-7.3)
- [ ] **VQ-7.4** · BLOCKED · Notes playlist round-trip · [details](work/video-notes.md#vq-7.4)
- [ ] **VQ-8.1** · WAIT · Video zoom persistence · [details](work/video-notes.md#vq-8.1)
- [ ] **VQ-8.3** · BLOCKED · Safe live Video checks · [details](work/video-notes.md#vq-8.3)
- [ ] **VQ-8.4** · BLOCKED · Complete queue documentation · [details](work/video-notes.md#vq-8.4)
- [ ] **VQ-9.1** · BLOCKED · Native YouTube playlist input · [details](work/video-notes.md#vq-9.1)
- [ ] **VQ-9.2** · BLOCKED · Native playlist queue behavior · [details](work/video-notes.md#vq-9.2)
- [ ] **VQ-9.3** · BLOCKED · Native playlist capability check · [details](work/video-notes.md#vq-9.3)
- [ ] **VQ-10.5** · BLOCKED · Stress report console coverage · [details](work/video-stress.md#vq-10.5)
- [ ] **VQ-10.6** · BLOCKED · Stress report ownership sensors · [details](work/video-stress.md#vq-10.6)
- [ ] **VQ-10.7** · BLOCKED · Queue idle matrix · [details](work/video-stress.md#vq-10.7)
- [ ] **VQ-10.9** · BLOCKED · Autoplay chain stress scenario · [details](work/video-stress.md#vq-10.9)
- [ ] **VQ-10.10** · BLOCKED · Failure-path stress scenario · [details](work/video-stress.md#vq-10.10)
- [ ] **VQ-10.11** · BLOCKED · Queue management stress scenario · [details](work/video-stress.md#vq-10.11)
- [ ] **VQ-10.12** · BLOCKED · Queue lifecycle stress scenario · [details](work/video-stress.md#vq-10.12)
- [ ] **VQ-10.13** · BLOCKED · Send-active-tab stress scenario · [details](work/video-stress.md#vq-10.13)
- [ ] **VQ-10.14** · BLOCKED · Window and focus stress scenario · [details](work/video-stress.md#vq-10.14)
- [ ] **VQ-10.15** · BLOCKED · Embed zoom stress scenario · [details](work/video-stress.md#vq-10.15)
- [ ] **VQ-10.20** · BLOCKED · Stress queue resume and failure scenarios · [details](work/video-stress.md#vq-10.20)
- [ ] **VQ-10.21** · BLOCKED · Stress queue input and live-item scenarios · [details](work/video-stress.md#vq-10.21)
- [ ] **VQ-11.2** · BLOCKED · Timestamp notes
- [ ] **VQ-11.3** · BLOCKED · Snapshot video to note
- [ ] **VQ-11.5** · BLOCKED · Watch later and named lists
- [ ] **VQ-11.7** · BLOCKED · Per-item start/end trim
- [ ] **VQ-11.8** · WAIT · Media keys and OS controls
- [ ] **VQ-11.9** · HOLD · Floating mini player
- [ ] **VQ-11.10** · BLOCKED · Pause other media
- [ ] **VQ-11.11** · BLOCKED · Export queue to external player
- [ ] **VQ-11.13** · BLOCKED · Clean duplicates across lists
- [ ] **VQ-11.14** · BLOCKED · Check unknown playlist durations
- [ ] **VQ-12.1** · BLOCKED · Add RSS items to queue
- [ ] **VQ-12.3** · BLOCKED · Start a playlist from an alert
- [ ] **VQ-12.4** · BLOCKED · Save watched marks to Notes
- [ ] **VQ-12.7** · BLOCKED · Follow a tab group
- [ ] **VQ-12.8** · BLOCKED · Park video in Watch later
- [ ] **VQ-12.9** · BLOCKED · Queue keyboard shortcuts
- [ ] **VQ-12.11** · BLOCKED · Queue diagnostics
- [ ] **VQ-12.12** · WAIT · Optional embedded-player chat

## Details

### MIG-1 · Finish checking the old work lists for anything missed
- Change: Compare the remaining non-VQ open/partial, owner-check and parked sections of all four frozen lists with this list. Merge duplicates only after confirming they are the same work; bring every unresolved item and its gate here. Do not treat historical DONE as live acceptance.
- Gate: Migration is incomplete; this row is administrative, not feature work.
- Where: docs/archive/todo-2026-12-08/MINING.md and frozen lists
- Owner check: Review the resulting inventory against the source lists; do not assert an exhaustive count before completion.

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

### VQ-1.37 · Fullscreen picture and controls
- Change: Redesign queue embed fullscreen so the picture fills the screen, with controls revealed at the left edge on a 60%-opaque dark background. Keep a safe, reachable exit, keyboard access and one player; leave clone/PiP fullscreen unchanged.
- Gate: Owner confirms the first pointer test and says the embed picture stayed Big in the middle with much UI visible. This is an existing design to improve, not a malfunction; clone fullscreen is separate. Card/browser dimensions do not prove provider picture size. A fake-tested sibling dock now reveals controls from a left strip, shrinking rather than covering the browser; exit stays visible. Real Zen sizing, hover, keyboard access and provider picture remain unverified.
- Where: additional/video/ZentralVideoPreview.uc.js; tests/console/owner-video-check.js
- Owner check: In queue Big fullscreen, move to the left strip, use controls, move away, try Tab and exit; confirm picture size and uninterrupted playback.

### VQ-3b.4 · Big-picture lag, edge glitches and fullscreen cost
- Change: Resolve the reported Big-picture lag, edge glitches and screen blinking; decide whether to fix or remove the unstable part only after isolating its cause.
- Gate: Three labelled fullscreen-cost phases and real playback observations are needed; do not infer a resize or decode cause.
- Where: tools/console/fullscreen-cost.js; additional/video/ZentralVideoEnlarge.js
- Owner check: Move Big near the right edge and play fullscreen; check smoothness, blinking and playback.

### OW-123 · Duplicated Notes rows after restart
- Change: Distinguish the unlabelled, favicon-only duplicate under the Notes folder from real tabs and labelled entries; do not delete owner tabs.
- Gate: Need the outer duplicate-tab attributes, parent folder id, label text and canonical pinned entry URL; never ask for a full dump.
- Where: Notes sidebar integration; restricted Notes monolith
- Owner check: Restart in Zen and check that the duplicate is gone without losing real tabs.

### T3.3 · Drag Notes rows to reorder
- Change: Connect Zen sidebar drag events to the existing note-order/folder planner; do not change real-tab drag.
- Gate: Needs real Zen drag DOM evidence and an allowed Notes integration contract.
- Where: additional/notes/zen/ZentralNotesZenSidebar.js; restricted Notes monolith
- Owner check: Drag a note within and between folders; check order and normal-tab dragging.

### COMPACT-1 · Compact sidebar reveal and hold
- Change: Fix or retire the experimental window-entry reveal after measuring lag and hide timing; prefer Zen native behavior.
- Gate: Needs a live compact-reveal measurement and owner choice: keep, shorten/extend hold, or retire.
- Where: additional/tabs/compact-hover/ZentralCompactHover.uc.js; tools/console/measure-compact-reveal.min.js
- Owner check: Move pointer into/out of the window in compact mode; check reveal and hold.

### PANEL-ALT · Panel modified-click and duplicate window
- Change: Investigate laggy Alt+click/Ctrl+Alt+click and the possibly invisible second WhatsApp copy.
- Gate: Needs a targeted window-open trace; do not assume which surface owns the duplicate.
- Where: extension/panels/interaction/
- Owner check: Open a panel with modified click and check the resulting window and responsiveness.

### POLISH-1 · Polish labels and live language switch
- Change: Correct any remaining untranslated Video tools/playlist, RSS or Library label and any broken live Settings language switch.
- Gate: Owner must report the exact remaining labels or behavior; the generic report does not establish which strings remain wrong.
- Where: additional/video/; additional/rss/; additional/library/; extension/settings/
- Owner check: Switch Polish to English with Settings open and inspect those labels.

### SETTINGS-1 · Put developer-only settings behind Advanced
- Change: Reduce Settings clutter by hiding, not deleting, a verified set of developer-only settings behind an Advanced control. Never remove a used preference without approval.
- Gate: First identify specific settings and current presentation; the settings read-audit alone does not establish which controls are safe to hide.
- Where: docs/settings-audit.md; extension/settings/
- Owner check: Open Settings with Advanced off/on; ordinary choices remain available and saved values survive.

### NOTES-P3 · Split the Notes monolith into safe pieces
- Change: Extract one genuinely self-contained section at a time, at most 600 lines, without behavior changes; include it in the build and run relevant Notes tests.
- Gate: Standing owner instruction forbids reading the Notes monolith; obtain an allowed public contract or revised scope before identifying a section.
- Where: additional/notes/; tools/build-standalone.cjs
- Owner check: Open the affected Notes surface and verify the same behavior before and after extraction.

### SEP-P3 · Off-chrome technical-tab program
- Change: Keep the separately specified staged plan, including stop/go and rollback gates. Do not start it early.
- Gate: After earlier visible work, owner agreement and prerequisites; see docs/PLAN_SEPARATION.md for lane order.
- Where: docs/PLAN_SEPARATION.md
- Owner check: Owner approves a disposable-profile trial before any user-facing move.

### VIDEO-AB · Keep A–B marks across a replaced player document
- Change: Preserve or clear A–B looping correctly when the actor document changes; do not reuse stale media identity.
- Gate: Gecko reachability and safe semantics remain unproven; a deliberately red fake is not a live repro.
- Where: additional/video/
- Owner check: In a disposable queue set A–B, change the video/document and check loop behavior.

### VIDEO-RESTORE · Clarify what disappeared after restart
- Change: Identify the reported item that disappeared after restart before changing persistence; queue and progress were observed to survive.
- Gate: The owner’s wording did not identify what disappeared.
- Where: additional/video/
- Owner check: Restart with a disposable queue and report exactly which visible state disappeared, without titles or URLs.

### NOTES-FILES · Check existing Notes file actions
- Change: Verify the existing Show in folder, Open in Obsidian, Windows system-Trash action and filename changes on real disk; do not infer live success from fake filesystems.
- Gate: The Windows Trash fix is not live-verified; macOS/Linux system Trash support is absent. Avoid touching real notes; test only a disposable note and its known location.
- Where: additional/notes/; tools/console/trash-probe.js
- Owner check: With a disposable note, verify each action and Windows Recycle Bin recovery. Do not share paths or note contents.

### NOTES-FILE-IDEAS · Additional Notes file options
- Change: Retain requested filename form choices and real-tab options as separate shippable work if not already covered.
- Gate: Verify current behavior first; integration work needs an allowed Notes contract and any required owner choice.
- Where: additional/notes/
- Owner check: For an approved option, use a disposable note and verify the file and undo behavior.

### NOTES-IDEAS · Other parked Notes and Agenda proposals
- Change: Retain the unapproved offline natural-language tasks, nested subtasks, overdue rollover, Agenda drag/reschedule and offline voice memo ideas.
- Gate: Owner approval required per idea; preserve recurrence, Google-shaped model and no-network constraints.
- Where: additional/notes/calendar/; additional/notes/zen/
- Owner check: For a promoted idea, specify a safe disposable-note check before implementation.

### LANG-2 · Additional language
- Change: Add a second language only if the owner wants it; keep Polish and English coverage intact.
- Gate: Owner decision required.
- Where: docs/ADDING_A_LANGUAGE.md
- Owner check: Switch languages in an open Settings window and check translated labels.

### HW-Q2-Q4 · Display and monitor context for performance
- Change: Record display refresh rate and whether another monitor borders the Zen window for interpreting performance and pointer observations.
- Gate: Hardware answers do not block unrelated work.
- Where: tools/console/measure-idle.js
- Owner check: Report refresh rate and whether a second monitor borders the window.

### OW-66 · Live checks for earlier sidebar fixes
- Change: Check the previously shipped OW-58–65, OW-73–76 and OW-80–86 behavior in a real Zen sidebar.
- Gate: Live owner validation, not a fresh implementation.
- Where: extension/panels/; additional/notes/zen/
- Owner check: Exercise the affected sidebar fixes and report exact failures.

### OW-125 · Zen 1.24.3b compatibility
- Change: Complete real Zen compatibility checks for the already-written static audit.
- Gate: Live browser evidence; static audit is not acceptance.
- Where: docs/zen-1243b-compat-audit.md
- Owner check: Check the listed panel, startup and window behavior in that Zen version.

### OW-126 · Little Zen and Twilight compatibility
- Change: Check Little Zen and Zen Settings window assumptions against the actual supported build; do not guess its DOM.
- Gate: Targeted build/window evidence needed.
- Where: docs/zen-125t-compat-audit.md
- Owner check: Open a Little Zen window and Settings and check Zentral surfaces.

### OW-137 · Boost tray owner diagnostic
- Change: Verify the tray owner diagnostic in Zen; instrumentation already exists.
- Gate: Owner live observation; the old initial diagnosis was corrected by OW-138.
- Where: additional/boost/
- Owner check: Observe the tray owner diagnostic while opening the sidebar.

### CSS-12 · Zen Internet styles in web panels
- Change: Resolve delivery of Zen Internet panel CSS using the measured capability path, retaining the documented rollback choices.
- Gate: Need live zen-css probe result; do not switch actor/message-manager path based only on a fake.
- Where: docs/zen-internet-panel-css.md; tools/console/zen-css-probe.js
- Owner check: Open a web panel with Zen Internet styles and verify appearance and idle behavior.

### PERF-14 · Outstanding feature-cost measurements
- Change: Revisit unexplained off-state stalls and mutations (14.1–14.5 and 14.8) using comparable runs; never interpret noisy overrun or suspended-state mismatches as savings.
- Gate: Fresh comparable Zen measurements and attribution; 14.6 and the 14.7 report label are already implemented fake-only.
- Where: tools/console/probe-feature-cost.js; tools/console/tile-sync-probe.js
- Owner check: Compare repeat runs with the same tabs and share bounded counts, not private content.

### AUD-01-02-16 · Player move and top-layer survival
- Change: Verify the already-implemented atomic player moves and top-layer transitions in Gecko; fix only a reproduced failure.
- Gate: Need live playback across both directions; fake DOM is not Gecko context survival.
- Where: additional/video/; tests/console/
- Owner check: Play a video, enter and exit Big, and confirm uninterrupted playback.

### AUD-06-07 · Observer and batch costs
- Change: Measure live observer cost and restore-time batching before changing observer ownership or claiming savings.
- Gate: Owner 60/30-second live cost results; fake batching alone is insufficient.
- Where: additional/video/controllers/
- Owner check: Repeat a session restore and report the bounded observer/batch measurements.

### AUD-08 · Idle Video scheduler
- Change: Unify discovery scheduling only if silent-media wakeup and existing discovery coverage remain intact.
- Gate: Need tests/console/video-idle-timer-probe.js result and a verified silent-media wake path.
- Where: additional/video/; tests/console/video-idle-timer-probe.js
- Owner check: With and without playing media, verify discovery and idle timer behavior.

### AUD-11 · Player liveness detection
- Change: Revisit document liveness checks only with real browser facts; never replace a live player based on a fake-only assumption.
- Gate: Need playing-queue tests/console/player-liveness-probe.js result.
- Where: additional/video/; tests/console/player-liveness-probe.js
- Owner check: Play, hide/reopen and change surface without losing the active video.

### AUD-12 · Notes browser-reparent inventory
- Change: Complete browser-containing reparent inventory while preserving contexts and guarding new insertions.
- Gate: Restricted Notes monolith remains excluded; obtain allowed scope before claiming complete coverage.
- Where: additional/notes/; shared browser move helper
- Owner check: With an active embedded browser, change surfaces and check that playback survives.

### BOOST-LIVE · Boost widget, Game Mode and Restore owner checks
- Change: Verify Boost tile placement, Settings/migration, actions and standalone installs; check Game Mode with audible media, Restore tab-versus-panel ownership, selection and rapid cancellation.
- Gate: Existing fake tests are not live acceptance. Do not put a real user's tabs at risk; use a disposable profile for sleep/Restore actions. The general paste reports snapshot counts only.
- Where: additional/boost/; docs/PLAN_CODING_AGENT_FOLLOWUP_RESTORE.md; tests/console/owner-general-check.js
- Owner check: In a disposable profile, test a tab-only app and a panel app; before Restore use the general paste, then verify the tab remains a tab, panel returns, original selection returns and no parking tab remains.

### CLONING-DIAG · Native-cloning diagnostics and retry placement
- Change: Retain the two requested diagnostic fields and Retry native cloning menu action as separate UI work.
- Gate: The original placement decision is unresolved; do not invent a menu location or retry behavior.
- Where: Video transport/diagnostic UI
- Owner check: After choosing the location, verify diagnostics and retry on a disposable test player.

### OWNER-CHECKS · Check shipped UI and lifecycle changes in Zen
- Change: Validate the delivered sidebar/Big More row, Video icon labels and top-bar readability, RSS and tab-unload lifecycle and other already-coded subsets; log distinct failures as new tasks.
- Gate: Fakes are not live layout, playback, memory or lifecycle evidence.
- Where: additional/video/; additional/rss/; additional/tabs/unloading/
- Owner check: Open both player sizes, test More and controls; enable/disable the related features without losing neighbors.

### VQ-1.19 · Twitch provider health
- Change: Separate a stale no-media failure from actual Twitch playback; recover the label when actor media arrives, without claiming offline detection.
- Gate: Repeat the Twitch check in Zen; parent/referrer and offline behavior are not proven.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-1.35 · Distinguish similar Video icons
- Change: Ensure different actions have distinct understandable icons and labels in sidebar and Big without removing an action.
- Gate: Code subset is fake-tested; owner must identify remaining confusing icons in Zen.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-1.36 · Readable embedded-player top bar
- Change: Keep the top bar legible in normal and fullscreen themes without damaging controls.
- Gate: Code subset is fake-tested; owner must check the affected themes in Zen.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-3.6-3.8 · Check queue advance and countdown in Zen
- Change: Verify the already-implemented end-of-item countdown, cancel, autoplay-next off/on behavior and background near-end advancement without a second player.
- Gate: Fake tests are green; no real Zen acceptance is established. Use a disposable queue and restore the setting after the check.
- Where: additional/video/; tests/video-autoplay-next.test.cjs; tests/video-background-end-poll.test.cjs
- Owner check: Let a short VOD end, cancel once with ⊘, then let another advance; separately check off shows a silent poster and a backgrounded window advances when enabled.

### VQ-3.4 · Autoplay and audible start
- Change: Make queue advance and the Zentral play control work with audible user-controlled playback; do not overwrite the user’s audio choice.
- Gate: Owner previously saw muted Zentral playback and a click needed for the next item. Both reports show advancing clock, paused=no, muted=no, autoplay=no-media, entry=ok and controller audible=yes. Owner clicked Embed and confirms hearing audio; provider was not confirmed. Source intentionally retains the opening autoplay result; it is not current playback state. Activation and audio cause remain unestablished.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-3.5 · Autoplay permission option
- Change: Consider a reversible autoplay permission only if the owner still needs it after playback investigation.
- Gate: Owner authorization required before changing permissions; observations do not prove permission is the cause.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-4.10 · Missing seek strips
- Change: Choose a safe policy for the missing ±10-second strips when mounting with an existing player.
- Gate: Owner must choose always-create-and-hide or tolerate missing strips; do not silently change remembered-queue clearing.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-5.3 · Live-stream waiting limit
- Change: Provide a live-item limit without repurposing saved values or stopping actively playing streams unexpectedly.
- Gate: Needs VQ-1.19 provider evidence and a safe preference/migration decision.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-11.2 · Timestamp notes
- Change: Insert a current-time link into a chosen note with correct escaping and undo.
- Gate: Requires an allowed Notes selection and insertion contract; do not invent a write event.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-11.3 · Snapshot video to note
- Change: Investigate capturing the current picture and attaching it to a note.
- Gate: One visible Zen snapshot was observed; cross-provider reliability and restricted Notes attachment contract remain unverified.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-11.5 · Watch later and named lists
- Change: Add a Watch later note and named playlist integration.
- Gate: Requires a verified permitted Notes persistence contract.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-11.7 · Per-item start/end trim
- Change: Support saved start/end times and round-trip them through playlist notes.
- Gate: Requires the restricted Notes reader/writer end-time contract.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-11.8 · Media keys and OS controls
- Change: Investigate OS media controls and queue next/previous without duplicated controls.
- Gate: Owner saw unsupported next/previous methods; hardware routing and OS overlay remain unobserved.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-11.9 · Floating mini player
- Change: Keep the requested mini-player idea without starting its design or implementation.
- Gate: Explicit owner hold; resume only if lifted.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-11.10 · Pause other media
- Change: On opt-in, pause eligible other media and offer to resume exactly what was paused; exclude private/container tabs and active calls.
- Gate: Previously ordered after VQ-11.5; preserve media and call safety.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-11.11 · Export queue to external player
- Change: Copy/save canonical M3U8 and optionally launch the owner-selected mpv/VLC path without a shell; default off.
- Gate: Previously ordered after VQ-11.5; confirm executable and URL safety before launch.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-11.13 · Clean duplicates across lists
- Change: Show a count and undoable removal of entries already watched, failed or in Watch later.
- Gate: Depends on VQ-11.5 and queue undo behavior.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-11.14 · Check unknown playlist durations
- Change: Add the requested button beside total/remaining time, checking unknown durations only through trustworthy, current non-ad metadata; retain unknown markers.
- Gate: No verified identity/freshness/ad-safe metadata path; no extra player, waking tabs, provider injection or chrome network fetch.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-12.1 · Add RSS items to queue
- Change: Offer add/play and queue unread eligible feed items via the shared queue event; no extra feed fetching.
- Gate: Keep RSS and Video independently optional; previous order placed this after native-playlist prerequisites.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-12.3 · Start a playlist from an alert
- Change: On a real click in a calendar alert, play its linked playlist note; never start sound automatically.
- Gate: Needs the playlist-note contract and native-playlist ordering.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-12.4 · Save watched marks to Notes
- Change: On explicit opt-in, update the originating note through its undoable edit path and ignore marks in title comparisons.
- Gate: Default off; restricted Notes writer/reader contract required.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-12.7 · Follow a tab group
- Change: Append newly joined tabs to a running group queue without removing departures; disconnect observer on close.
- Gate: Need stable group identity, teardown contract and live observer-cost evidence (AUD-06-07).
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-12.8 · Park video in Watch later
- Change: Add an eligible tab to Watch later, then close it with a five-second session-restore undo.
- Gate: Requires VQ-11.5 and verified safe persistence and undo.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-12.9 · Queue keyboard shortcuts
- Change: Provide configurable two-key-or-more shortcuts without intercepting typing in remote pages.
- Gate: Need remote focus/key-delivery evidence and single-owner conflict policy; tests/console/video-remote-key-probe.js is privacy-bounded.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-12.11 · Queue diagnostics
- Change: Report queue state, provider health, autoplay, owned timers and bounded failure codes without URLs or titles.
- Gate: Requires VQ-1.19 and verified timer/failure contracts; do not label arbitrary window data as queue data.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-12.12 · Optional embedded-player chat
- Change: Compare Twitch and YouTube chat in a separate window, another browser element or player-attached element; offer default-off opt-in without a second player.
- Gate: Verify channel/video identity, embedding domain, login/private-container isolation, provider availability and Zen lifetime first; docs/video-chat-surface-contract.md is design only.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### TRIPLE-1 · Triple View startup and Notes height
- Change: Check the owner-reported startup auto-open/autoload and remembered lower Notes height; make any required fix in loader so it works without the optional Startup mod.
- Gate: Secondary Views has a native-ready self-restore path and fake geometry tests, but startup and Notes-height persistence in real Zen remain unverified. Reproduce before changing code; do not read the restricted Notes monolith.
- Where: loader/; extension/panels/secondary-views/; tests/notes-triple-view-startup.test.cjs
- Owner check: Restart with Triple View enabled and check auto-open and the Notes height.

### AGENDA-1 · Agenda row icon color
- Change: Check whether Agenda sidebar favicons follow reminder/event colors; repair only a reproduced remaining mismatch.
- Gate: `agendaFaviconUri` and the live-colour projection exist; `notes-agenda-icons` and `ow-148-agenda-colour-sync` cover fake reconciliation. Actual Zen icons and the restricted Notes integration remain unverified.
- Where: additional/notes/calendar/; additional/notes/zen/; tests/notes-agenda-icons.test.cjs; tests/ow-148-agenda-colour-sync.test.cjs
- Owner check: Set a reminder color and check its sidebar icon.

### OWNER-WINDOWS · Window, language, status and Triple View checks
- Change: Validate popup exclusion, first-window-only behavior, central language updates, panel status-dot actions and fresh-launch Triple View/Notes split.
- Gate: Shipped code has not all been accepted in a real Zen session.
- Where: loader/; extension/panels/; extension/settings/
- Owner check: Open a second window, change language, use status dots, then restart and inspect the split.

### VIDEO-PROCESSES · Compare Video receiver process counts
- Change: Compare idle receiver process counts with the card closed and open before treating a second content process as a defect.
- Gate: Needs owner runs with tools/console/video-receiver-processes.js; count alone does not establish a leak.
- Where: tools/console/video-receiver-processes.js
- Owner check: Run the two phases in a disposable profile and share counts only.

### ICS-SYNC · Calendar external sync
- Change: Retain the future Google calendar sync/import idea separately from already delivered local ICS support.
- Gate: Do not add network or authentication until the owner approves the design.
- Where: additional/notes/calendar/
- Owner check: For a future approved integration, verify a disposable calendar and its explicit consent.
