# Mining in progress — not the new work list

The archive is frozen. These are preliminary candidate dispositions, not a complete count or a ready NOW queue.
The owner-provided prompt remains the authority for the remaining mining and TODO template.

| Candidate | Disposition so far | Evidence / next check |
|---|---|---|
| Tab Groups playlist button | ALREADY-DONE in code; live acceptance not established | `additional/video/ZentralVideoPreview.uc.js`: `SITE_GROUPS` and `Play YouTube group` / `Play Twitch group`; archive `TODO_OPEN_ITEMS.md` §2.2. |
| Per-app keybinds | ALREADY-DONE in code; live acceptance not established | `docs/LEGACY_done_rows.md` grep `T3.10`; `extension/panels/interaction/ZentralAppShortcuts.js`. |
| Big embedded fullscreen / on-screen lag | UNCLEAR | Owner reported it; archived §16.12 and §16.14 require measurement before attributing a cause. No safe code change yet established. |
| Sidebar reveal lag and hide-too-fast | UNCLEAR | Archived §1.10 requires a live measurement and owner choice; do not guess. |
| Playlist duration check button | UNCLEAR | Archived VQ-11.14: reliable identity, freshness and ad-safe metadata path not established. |
| Next video requires click / starts muted | UNCLEAR | Archived VQ-3.4 and VQ-3.5 preserve owner observations; provider activation and permission cause not established. |
| Polish Video/RSS/Library labels | UNCLEAR | Archived §5 asks for the exact remaining labels in Zen; no specific unfixed label verified. |
| Notes extraction and Notes integration ideas | BLOCKED | Standing owner instruction prohibits reading `additional/notes/ZentralNotes.uc.js`; isolated extraction regions and integrations cannot be verified under that restriction. |
| Settings diet | UNCLEAR | `docs/settings-audit.md` is a declaration/read audit, not proof that any particular visible control is developer-only or unused. Identify a safe set before proposing changes. |
| Notes discoverability | No verified new change yet | `docs/NOTES_DISCOVERABILITY.md` §7 lists fixes, accepted placement and a deferred product decision. |

Remaining: mine the requested owner reports and tagged rows; check each candidate against source and history without
reading the restricted Notes monolith; deduplicate, record dispositions and counts; draft `TODO.md` only from supported
candidates. Do not invent ten ready tasks or present fake-only evidence as a live fix.

## Reconciliation progress
- The 144 VQ blocks were parsed using their full row boundaries and done markers. All 48 uncancelled marker-open IDs
  now have unique queue entries; VQ-12.2 remains cancelled. Partially delivered VQ-11.6 navigation work is listed separately.
- The prior roadmap master table has five `OPEN`/`PARTIAL` rows; OW-66, OW-123, OW-125, OW-126 and OW-137 are carried.
  T3.3's partial drag gesture is also carried, along with the explicitly parked Notes proposals and gated separation plan.
- Several current owner checks and non-VQ performance gates are listed. This is not yet an exhaustive non-VQ count:
  historical prose, follow-up checks and stale done claims use inconsistent units. MIG-1 remains open to prevent this
  limitation from being mistaken for a complete migration.
- The structural validator checks list/detail links, unique IDs, state/flag agreement, required fields and file limits;
  it does not assess semantics, completeness, safety, ordering correctness or real Zen behavior.
- A further targeted pass over historical `OWNER GATE`, `LEFT` and `still open` hits found live Boost tile/Game Mode/Restore
  checks and the native-cloning retry-placement decision; these now have queue rows. The Notes file actions were already
  implemented, so their old HOLD label was corrected to a real-disk verification gate; additional file ideas remain held.
  Old reports may be superseded by later fixes, and this keyword pass does not prove every non-VQ item was found. MIG-1
  therefore remains READY rather than asserting an exhaustive inventory.
- Another bounded pass compared non-VQ handoff gates, the roadmap master and parking lot, the execution index's halted/live
  sections, owner answers, and the Notes discoverability findings against the active index. Added explicit gates for
  Notes slot geometry, placeholder parking, closed-calendar idle work, export-with-pictures, Boost/OS memory comparison,
  and Sine input/standalone behavior. Optional Notes privacy/layout and source-tab closure remain decisions, not bug fixes.
  Settings reply ordering retains its Gecko safety blocker. The older proposed tab-menu action is already present; do not
  duplicate it. The old floating-reserve claim is superseded in part by the floating panel's `notesReserve()` reader,
  not proof of complete/live behavior. Existing OW-88 tests do not prove Zen behavior.
- The historical 2560×1440/180 Hz display and second-monitor answers were already recorded in §7b; do not ask again
  unless the setup changed. The owner also explicitly declined another language for now; third-party extensibility is
  a separate requirement. `NOTES-DESIGN` preserves the Reminders-tab decision as design, not a missing-feature defect.
- Current-user screenshot uploads are unavailable; live gates can use descriptive observations and bounded reports.
  The non-VQ reconciliation is still not exhaustive: additional old owner-round prose, settings findings and §7 boot
  contracts remain to be checked. Do not close MIG-1 or imply all archived work has been reconciled.

- §7 boot/lifecycle inventory: `library-resize.test.cjs` already exercises the real initializer and background color,
  so lack of a file named boot was not treated as missing coverage. A distinct fake reinit counterexample showed an old
  disposer could clear a replacement Library background; `LIBRARY-REINIT` retains live validation separately. This is not
  proof of a Zen failure or exhaustive feature/dependency-coordinator coverage. The restricted Notes monolith stays excluded.
- Continued the §7 sampled inventory with `compact-hover`: the existing `compact-hover.test.cjs` covers pure boundary rules,
  and the standalone harness checks general package teardown, but neither establishes this specific full-pack waiting-for-
  native-manager lifecycle. `compact-hover-boot-lifecycle.test.cjs` now runs real registration/init in a fake: disabled boot,
  bounded startup probe and readiness listeners, teardown, reinit and stale callbacks. Timer-cancellation and observer-removal
  mutants fail; no source defect or Zen hover/performance acceptance is inferred. Catalog-wide and coordinator paths remain
  incomplete; this does not close MIG-1 or COMPACT-1.
- Reconciled Tier 4 delivered-but-fake-only Video checks into `OWNER-VIDEO-EXTRAS`: menu/drop, timestamp copy, rate and
  A–B, known-duration seek/reorder, captions, wheel/mute and hidden notifications; preserved the already-observed gradual
  duration accumulation and separate blocked unknown-duration/document-navigation work. Also retained VQ-1.31 group-skip
  validation without reusing its historical paste: that paste uses group labels as JSON keys, so its “counts only” description
  is not a privacy guarantee. Owner observations and distinct opt-in setups remain necessary. Boost W1–W7 gates map to
  BOOST-LIVE/SINE-INPUTS, with narrow-width appearance details to retain explicitly; screenshot uploads are unavailable.
- §7 logger lifecycle subset: real initializer replay found that cleanup overwrote a later console hook owned by another
  integration. Logger now restores only its own methods and makes a captured retired wrapper stop recording while still
  forwarding native output. Independent overwrite and stale-capture mutants fail; neighboring diagnostics/clipboard tests
  pass. This is a fake counterexample, not an observed Zen failure; `OWNER-CHECKS` retains live lifecycle verification.
- Logger follow-up: its host callback already checks instance identity. Replayed actual initializer twice in one fake,
  then invoked the retired cleanup and host callback; the replacement retains its own logger, capture and observers and
  the current host callback tears them down. Removing the host identity guard fails this test. This covers a sampled path,
  not real Sine host-unload dispatch or full catalog coverage.
- Settings diet investigation found an existing Advanced group (`experimental` and `video-experiments`) but this alone
  does not identify controls safe to hide or establish an Advanced visibility toggle. The `post_frame_script_paths`
  description falsely claimed all current Zen lacked message managers, despite the recorded 1.25b panel measurement.
  Corrected English/Polish metadata to describe only the reversible gate and browser-dependent availability; default and
  behavior remain unchanged. The schema test fails with the old claim; generated preferences, gate and translation
  neighbors are checked. CSS delivery and broader Settings grouping remain separate live/review gates.
