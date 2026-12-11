# Ideas — not scheduled work

These were removed from the active queue by the 2026-12-11 audit disposition. They retain their original task wording/details, but are not commitments. Promote an idea only when the owner asks for it.

## VQ-7.1 · Queue links from Notes

- Change: Offer Add to queue, Play next and queue all eligible links in a block from the Notes link menu.
- Gate: Notes menu/selection contract is restricted; do not invent an event.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

## VQ-7.2 · Notes play-embeds count

- Change: Show playable count and a disabled reason in the Notes play-embeds menu.
- Gate: Needs the restricted Notes menu and eligibility contract.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

## VQ-7.3 · Use Notes link labels

- Change: Prefer a parsed link label to a generic video title for noteWatchEntries.
- Gate: Notes embed-label parsing contract is restricted.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

## VQ-7.4 · Notes playlist round-trip

- Change: Round-trip titles with brackets, slashes, pipes, emoji, newlines and long titles through the real playlist writer and reader.
- Gate: Writer and reader are in the restricted Notes monolith.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

## VQ-8.3 · Safe live Video checks

- Change: Extend the live Video check for autoplay, handoff and queue operations without destructive preference changes.
- Gate: Existing start can clear remembered data; use disposable Zen profiles only until isolation/restoration is proven.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

## VQ-8.4 · Complete queue documentation

- Change: Document completed queue behavior, retaining the one-slot and one-clock guarantees.
- Gate: Wait for the relevant bug rows and live evidence; do not document unverified behavior as complete.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

## VQ-9.1 · Playlist import and native YouTube playlist input

- Change: Try a safe import into individual Zentral queue rows first and retain native one-row playback as separate work. A video link containing a playlist must initially play only that video and offer an explicit button to add the full playlist; never silently add it. Reject mixes and keep native mode default off.
- Gate: Individual-row import now offers an explicit trusted-click button for a single video+ordinary playlist link. It requests a public playlist page without cookies or redirects, parses JSON only, checks the playlist ID, refuses ambiguous/unsupported/incomplete pages, and applies the existing 200-entry cap and deduplication without restarting playback. It does not support continuation or bare playlist links yet. Provider format and Zen behavior remain unverified; native mode still requires VQ-9.3.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

## VQ-9.2 · Native playlist queue behavior

- Change: Represent a native playlist as one row and avoid advancing on each internal video end.
- Gate: Depends on VQ-9.3 and VQ-9.1; no unsupported URL-gate bypass.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

## VQ-9.3 · Native playlist capability check

- Change: Find a safe way to check playlist position and length without bypassing player URL restrictions.
- Gate: Current actor exposes no list position and current player rejects videoseries/list; this does not prove impossibility.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

Playlist import research: the YouTube page format is unofficial and may change; continuation requires more work and must not be silently treated as a full list. A September 2026 report describes a newer lockupViewModel response shape (https://github.com/jackwener/OpenCLI/issues/2497); the conservative parser currently rejects unrecognized shapes. The documented IFrame API provides playlist position but does not establish a safe privileged embedding surface or permission to relax the managed player URL gate. No native one-row mode was enabled.

Playlist import owner check (disposable Zen profile): start one public YouTube video link containing an ordinary `PL…` playlist ID. Confirm only that video is initially queued and no playlist request is made until clicking **Add whole playlist**. After the click, check that individual rows are appended without interrupting the active video; duplicates and unavailable rows are counted. Try a playlist with more than one page: it should report that it cannot import it completely rather than silently add only the first page. Provider pages, network access, and this UI have not yet been verified in Zen. Do not share links or video titles in a report.

## VQ-11.2 · Timestamp notes

- Change: Insert a current-time link into a chosen note with correct escaping and undo.
- Gate: Requires an allowed Notes selection and insertion contract; do not invent a write event.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

## VQ-11.3 · Snapshot video to note

- Change: Investigate capturing the current picture and attaching it to a note.
- Gate: One visible Zen snapshot was observed; cross-provider reliability and restricted Notes attachment contract remain unverified.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

## VQ-11.5 · Watch later and named lists

- Change: Add a Watch later note and named playlist integration.
- Gate: Requires a verified permitted Notes persistence contract.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

## VQ-11.7 · Per-item start/end trim

- Change: Support saved start/end times and round-trip them through playlist notes.
- Gate: Requires the restricted Notes reader/writer end-time contract.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

## VQ-11.8 · Media keys and OS controls

- Change: Investigate OS media controls and queue next/previous without duplicated controls.
- Gate: Owner saw unsupported next/previous methods; hardware routing and OS overlay remain unobserved.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

## VQ-11.9 · Floating mini player

- Change: Keep the requested mini-player idea without starting its design or implementation.
- Gate: The explicit archived §2.1 hold forbids starting, designing or adding a preference for the separate mini player until the owner lifts it. Existing queue playback and VQ-11.11 export do not lift this hold.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

## VQ-11.10 · Pause other media

- Change: On opt-in, pause eligible other media and offer to resume exactly what was paused; exclude private/container tabs and active calls.
- Gate: Previously ordered after VQ-11.5; preserve media and call safety.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

## VQ-11.11 · Export queue to external player

- Change: Copy/save canonical M3U8 and optionally launch the owner-selected mpv/VLC path without a shell; default off.
- Gate: Previously ordered after VQ-11.5; confirm executable and URL safety before launch.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

## VQ-11.13 · Clean duplicates across lists

- Change: Show a count and undoable removal of entries already watched, failed or in Watch later.
- Gate: Depends on VQ-11.5 and queue undo behavior.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

## VQ-11.14 · One-click duration check and live verification

- Change: Remove the confirmation popup; explain requests on hover, then check lengths on one click. Keep current safety limits and unknowns.
- Gate: Owner explicitly approved one-click network requests. Unofficial page format; fake-tested only. No cookies, extra player or script execution.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

## VQ-12.1 · Add RSS items to queue

- Change: Offer add/play and queue unread eligible feed items via the shared queue event; no extra feed fetching.
- Gate: Keep RSS and Video independently optional; previous order placed this after native-playlist prerequisites.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

## VQ-12.3 · Start a playlist from an alert

- Change: On a real click in a calendar alert, play its linked playlist note; never start sound automatically.
- Gate: Needs the playlist-note contract and native-playlist ordering.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

## VQ-12.4 · Save watched marks to Notes

- Change: On explicit opt-in, update the originating note through its undoable edit path and ignore marks in title comparisons.
- Gate: Default off; restricted Notes writer/reader contract required.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

## VQ-12.7 · Follow a tab group

- Change: Append newly joined tabs to a running group queue without removing departures; disconnect observer on close.
- Gate: Need stable group identity, teardown contract and live observer-cost evidence (AUD-06-07).
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

## VQ-12.8 · Park video in Watch later

- Change: Add an eligible tab to Watch later, then close it with a five-second session-restore undo.
- Gate: Requires VQ-11.5 and verified safe persistence and undo.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

## VQ-12.9 · Queue keyboard shortcuts

- Change: Provide configurable two-key-or-more shortcuts without intercepting typing in remote pages.
- Gate: Need remote focus/key-delivery evidence and single-owner conflict policy; tests/console/video-remote-key-probe.js is privacy-bounded.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

## VQ-12.11 · Queue diagnostics

- Change: Report queue state, provider health, autoplay, owned timers and bounded failure codes without URLs or titles.
- Gate: Requires VQ-1.19 and verified timer/failure contracts; do not label arbitrary window data as queue data.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

## NOTES-FILE-IDEAS · Additional Notes file options

- Change: Retain filename forms, real-tab option, external-edit reload, selection toolbar, Library view and update-repair ideas as separate work if not already covered.
- Gate: Verify current behavior first; integration work needs an allowed Notes contract and any required owner choice.
- Where: additional/notes/
- Owner check: For an approved option, use a disposable note and verify the file and undo behavior.

## NOTES-IDEAS · Other parked Notes and Agenda proposals

- Change: Retain the unapproved offline natural-language tasks, nested subtasks, overdue rollover, Agenda drag/reschedule and offline voice memo ideas.
- Gate: Owner approval required per idea; preserve recurrence, Google-shaped model and no-network constraints.
- Where: additional/notes/calendar/; additional/notes/zen/
- Owner check: For a promoted idea, specify a safe disposable-note check before implementation.

## NOTES-DESIGN · Notes privacy and Settings layout choices

- Change: Preserve separately the optional encryption-at-rest idea, default floating sheet size, whether Reminders deserves its own Settings tab, and the separately raised Notes-over-Big layering choice.
- Gate: These are product choices, not established defects or approval to implement encryption; key loss could make notes unrecoverable. Existing Notes discoverability places Reminders in Links & history. The later z-height map describes a focused standalone Notes popover and an unfocused fallback; the old “not a popover” description is superseded, not proof of current Zen behavior or a new change request.
- Where: docs/NOTES_DISCOVERABILITY.md; docs/archive/todo-2026-12-08/TODO_handoff.md §7
- Owner check: If a choice is promoted, approve its behavior and a disposable-data check first.

## SINE-PRESET-HINTS · Consider old numeric presets as hints

- Change: Preserve the old open question of whether Sine numeric fields should show former preset values as hints, separate from whether text entry works.
- Gate: Archived handoff §7 presents this as an unresolved product choice, not permission to alter settings. Check current behavior and any newer owner decision before proposing a design.
- Where: docs/archive/todo-2026-12-08/TODO_handoff.md §7; tools/lib/sine-prefs.cjs.
- Owner check: If promoted, agree which hints should appear and verify in a disposable Sine profile.

## Handoff reconciliation note

The older Notes roadmap explicitly records the owner's 2026-11-04 decision to assume previously listed real-Zen checks work and not re-add them unless a later Zen-only change needs one. Handoff §§9–11 and P2 list older fake-only checks; do not automatically revive them as new tasks without identifying a later applicable change or owner request. That decision is not evidence of a new live result. The later R1 handoff removed the older companion-window implementation, and later export work supersedes the P2 statement that ZIPs cannot contain assets. Handoff §11 says focused standalone Notes uses a popover; the current z-height map records focused/unfocused behavior, superseding §7's earlier non-popover description. Preserve any still-open product choices separately.

## LANG-2 · Additional language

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

## LANG-DATA · Language files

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

## ICS-SYNC · Calendar external sync

- Change: Retain the future Google calendar sync/import idea separately from already delivered local ICS support.
- Gate: Do not add network or authentication until the owner approves the design.
- Where: additional/notes/calendar/
- Owner check: For a future approved integration, verify a disposable calendar and its explicit consent.

## SEP-P3 · Off-chrome technical-tab program

- Change: Keep the separately specified staged plan, including stop/go and rollback gates. Do not start it early.
- Gate: After earlier visible work, owner agreement and prerequisites; see docs/PLAN_SEPARATION.md for lane order.
- Where: docs/PLAN_SEPARATION.md
- Owner check: Owner approves a disposable-profile trial before any user-facing move.

## NOTES-P3 · Split the Notes monolith into safe pieces

- Change: Extract one genuinely self-contained section at a time, at most 600 lines, without behavior changes; include it in the build and run relevant Notes tests.
- Gate: Standing owner instruction forbids reading the Notes monolith; obtain an allowed public contract or revised scope before identifying a section.
- Where: additional/notes/; tools/build-standalone.cjs
- Owner check: Open the affected Notes surface and verify the same behavior before and after extraction.

## SETTINGS-1 · Put developer-only settings behind Advanced

- Change: Reduce Settings clutter by hiding, not deleting, a verified set of developer-only settings behind an Advanced control. Never remove a used preference without approval.
- Gate: First identify specific settings and current presentation; the settings read-audit alone does not establish which controls are safe to hide.
- Where: docs/settings-audit.md; extension/settings/
- Owner check: Open Settings with Advanced off/on; ordinary choices remain available and saved values survive.

## VIDEO-CLOSE-SOURCE · Transfer video and close its source

- Change: Retain the proposal for a single action that transfers a playing video and closes its original tab; the current separate transfer/sleep flow is not the same thing.
- Gate: Closing a tab is destructive; explicit owner approval and a safe failure/undo policy are required. The existing tab context menu already offers Play and Send and should not be duplicated.
- Where: additional/video/ZentralVideoPreview.uc.js; tests/video-tab-play.test.cjs
- Owner check: Only after approval, try a disposable source tab and confirm transfer succeeds before any closure.

## Autoplay investigation and live validation
- Owner result (YouTube, disposable queue): baseline and delayed media did not advance; gesture and gesture-delayed were unsupported or refused; Zentral's existing control advanced and the owner heard sound. That trusted-click result does not prove unattended startup.
- Implemented an enabled-by-default, reversible retry setting. A newly opened queue player gets at most one play-only actor attempt on its first suitable paused-at-start observation; no permission change, forced mute or automatic unmute. It skips ads, uncertain state, progress beyond the start, and mismatched remembered volume/mute. Actor rechecks state and media identity. Poster/restore and auto-next-off remain unchanged. Fake tests do not establish Gecko behavior or audible output.
- Owner requested closure and will report failures after update. Test initial open and end-of-item advance without per-video clicks; check deliberate pause and mute. A provider click or resume point at time zero before the first observation is not reliably distinguishable from an autoplay block. A first ad still consumes the one attempt. A not-yet-ready media element or mismatch with carried mute/volume now waits for at most three media reads or five seconds for metadata and the existing setting write to settle; a user toggle, ad, identity change, timeout, or loss of the paused-at-start state retires it. Explicitly muted source entries are never started by this retry before their mute is applied. It sends at most one play-only action, without changing permissions or forcing mute. These are fake-tested eligibility fixes, not proof that Gecko will allow audible playback; a policy refusal may still require a provider click. Provider API and permission approaches remain separate decisions; authorization is required for permissions.

- Owner clarification on c9bf72f: neither initial embed nor next embed started on its own; the provider’s own Play played with sound, the separate Zentral playlist Play started muted. The earlier successful diagnostic required clicking the test’s Start button and took time. That gesture-affected result does not prove that the same control will start unmuted without a click. At that historical point the actor’s existing toggle could mute after a refused play. A later queue-specific audible toggle removed that fallback for queue transport; actual Zen playback remains unverified.

