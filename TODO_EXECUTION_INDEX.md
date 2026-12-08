# Execution order — every open item, in the order it should be done

**Owner's instruction, 2026-12-02:** *"reorder it, first do bugs and issues, then logically check what tasks need to be
done before others, so they don't interfere with each other, split big tasks into a bunch of smaller ones so they are more
easily done by smaller AI, then plan to do things that unlock most tasks, and then after those tasks that are going to
make biggest effect on future code work, then on user experience."*

**This file is an index, not a replacement.** `TODO_OPEN_ITEMS.md` keeps every row verbatim and keeps its ids — the owner
chose "keep every row verbatim, add an execution-order index on top", so nothing here renumbers, rewords or deletes a row.
Read a row's full text in `TODO_OPEN_ITEMS.md`; read the order here.

**How to use it:** work top to bottom. A row marked `[WAITING FOR TEST RESULT]` is not work — it is a paste the owner has
to send back. Counts come from the file, not from memory: `grep -c "^- \*\*VQ-"` for the total, the same with `[done` for
finished.

---

## Reconciled work queue — current order (2026-12-02)

**Use this section ahead of the historical tier narratives below.** Those narratives retain original dependency
reasoning and completed work; an old bare heading is not an instruction to repeat it. Before taking any item, read
its full row and recent commits. Do not relabel a fake result as live verification. If new evidence reveals a distinct
regression, record it and its failing test rather than re-running a broad audit merely because its parent row is open.

### Ready or in progress, ordered

§14 verification neighbor: the fake idle-probe rate test now uses a controlled clock under a deliberately delayed callback;
the old suite-only failure lacked details, so the reproduced delayed-callback failure is a plausible cause, not proven identity.

§14.7 neighbor completed, fake-only: `baseline: false` no longer crashes the feature-cost report or fabricates savings.
The separate first-baseline warm-up reporting subset is also done fake-only.

§14.7 is now implemented fake-only: the first measured baseline is flagged as possible warm-up, remains in the summary,
and the header states this; no-baseline mode does not invent a flag. Real Zen measurements remain unverified.

1. **§7 deferred boot coverage — continue inventory:** the initial sampled inventory and a fake `tab-unload` registration,
   boot and gesture-listener disposal contract now exist. A separate fake-only fix removes its window-unload listener and
   prevents stale disposers erasing a new owner; Zen startup/teardown remains unverified. Widgets, tab-unload, RSS, Video and Boost have
   different boot/init fake subsets, not complete feature coverage. RSS now removes its own unload listener on disposal
   (fake-only; repeat init/dispose and active-unload neighbors checked). Inspect remaining catalog entries and existing real-init
   tests without reading the restricted Notes monolith, then identify a specific untested contract and test it; do not
   count "one per feature" as a known number of missing tests or assume a missing filename means no coverage.

**Count:** 1 independent ready task above; these are work units, not a promise that an entire
VQ feature is ready. §14.7 and §7 are non-VQ rows. Do not add broad repeat audits to pad this list.

### Open VQ reconciliation (exclusive primary category)

The 144 VQ rows are counted using the same row-block marker rule as `tests/todo-execution-index.test.cjs`: 95 have a
`[done]` marker, 49 do not. One of the 49, VQ-12.2, was cancelled; **48 uncancelled rows remain open**. A done marker
means the row records delivered work, not that every related live check is complete. Partially delivered rows remain
open if they lack the marker. Categories below are a prioritization aid, not claims that each row has only one blocker;
the full row and halted notes retain all blockers and prerequisites. Counts do not include non-VQ tasks or probes.

<!-- VQ-RECONCILIATION-BEGIN -->
- **Owner / Zen observation (10):** `VQ-1.19`, `VQ-1.35`, `VQ-1.36`, `VQ-1.37`, `VQ-3.4`, `VQ-3.5`, `VQ-8.1`, `VQ-11.3`, `VQ-11.8`, `VQ-12.12`.
- **Decision or explicit hold (3):** `VQ-4.10`, `VQ-5.3`, `VQ-11.9`.
- **Restricted Notes contract (8):** `VQ-7.1`, `VQ-7.2`, `VQ-7.3`, `VQ-7.4`, `VQ-11.2`, `VQ-11.5`, `VQ-11.7`, `VQ-12.4`.
- **Unverified safety or attribution (6):** `VQ-9.3`, `VQ-10.5`, `VQ-10.6`, `VQ-11.14`, `VQ-12.7`, `VQ-12.9`.
- **Prerequisites / dependent work (21):** `VQ-8.3`, `VQ-8.4`, `VQ-9.1`, `VQ-9.2`, `VQ-10.7`, `VQ-10.9`, `VQ-10.10`, `VQ-10.11`, `VQ-10.12`, `VQ-10.13`, `VQ-10.14`, `VQ-10.15`, `VQ-10.20`, `VQ-10.21`, `VQ-11.10`, `VQ-11.11`, `VQ-11.13`, `VQ-12.1`, `VQ-12.3`, `VQ-12.8`, `VQ-12.11`.
<!-- VQ-RECONCILIATION-END -->

- **Owner / Zen observation:** delivered subsets wait for real input or observations; VQ-3.5 also requires explicit
  authorization before any permission change. VQ-11.3 additionally needs an allowed Notes attachment contract.
- **Decision or explicit hold:** VQ-4.10 needs a strip-layout choice; VQ-5.3 also needs provider evidence and a safe
  preference decision; VQ-11.9 is explicitly held by the owner.
- **Restricted Notes contract:** do not read the restricted monolith or invent its interfaces. VQ-11.5 unlocks several
  dependent rows, but is not an instruction to start them without the contract.
- **Unverified safety or attribution:** do not substitute a generic re-audit for a missing provenance, identity, event,
  ownership or isolated-provider contract. See the halted section for the concrete evidence required for each row.
- **Prerequisites / dependent work:** VQ-8.3, VQ-10.7 and VQ-10.9–10.15, VQ-10.20–10.21 need safe isolated queue
  scenarios or their earlier sensors/observations; VQ-8.4 follows the bug rows. VQ-9.1/9.2 follow 9.3; VQ-12.1/12.3
  follow the native-playlist ordering in this index (12.3 also needs a Notes contract). VQ-11.10/11.11/11.13 and
  VQ-12.8 follow 11.5; VQ-12.11 needs provider/timer/failure contracts. A dependency is not evidence the later feature
  is already designed or safe.

### Non-VQ scope and stop gates

AUD rows and §16 fixes have shipped or been rejected in scoped subsets; live move, timer, observer, drag and fullscreen
cost claims remain evidence-gated as listed below. §14.1–14.6/14.8 have partial fixes or need fresh measurements; §14.7's reporting subset is done fake-only. §15's 30-task separation plan retains its explicit prerequisites and owner go/stop
gates; its T0.1 is not moved ahead of those gates. §7's wider boot-coverage sentence remains one inventory task until actual
feature gaps are established. Proposals, parked decisions, owner checks, cancelled items and unrestricted historical
narratives are not counted as ready tasks. No repository-wide numeric total is asserted for those differently structured
sections; do not add the 48 VQ rows to the one work unit above as though they use the same unit of counting.

---

## The rules this order follows

1. **Bugs before features.** A broken thing in the owner's hands outranks a new thing he has not asked for twice.
2. **A row another row depends on comes first, even if it is smaller.** The `needs:` line on each row below is the whole
   reason for this file.
3. **A `[WAITING FOR TEST RESULT]` paste comes before the work it blocks** — never after, and never "meanwhile, guess".
4. **Rows were split where one row was really two or three tasks.** A split is written `VQ-x.y → a/b/c`, never as a new id
   in `TODO_OPEN_ITEMS.md`: this file owns the split, the other file owns the requirement.
5. **Nothing that needs a live Zen run is planned as work.** Those are pastes, listed in the waiting section.

---

## Owner task 0 — optional second toolbar row

Implemented for sidebar and Big by the shared queue card; primary transport remains visible, secondary tools open with
⋯ on an explicit scrollable second row, including the clipboard-add action. Layout and ownership checks are fake-only. **Waiting for Zen:** verify both
views, narrow-width scrolling, keyboard focus, aria state and uninterrupted playback before claiming real layout success.
The embed-geometry diagnostic distinguishes the intentional More row from accidental wrapping (fake-only). Primary grid tracks are proportioned to keep both groups shrinkable; narrow Gecko layout remains unverified.
The reconciled queue above supersedes the historical ten-attempt list below; blocked items remain halted.

## Halted: owner data or restricted scope required

Per the owner's autonomous-loop instruction, skip blocked work without guessing and return when evidence arrives.
- **VQ-11.14 metadata:** tab/clipboard plans do not supply durations; discovery numbers alone do not prove current
  item identity, freshness or absence of an ad. Halt metadata import until a verified provenance contract exists; do
  not wake tabs, fetch from chrome or invent durations. Known-only labels and their owner Zen check remain available.
- **VQ-1.37 fullscreen:** owner reports a 2560×1440 fullscreen card with a 2552×1269 stage/browser and visibly reduced
  picture due to UI; exact provider-picture geometry and remote pointer delivery remain unknown. Fake-tested bounded
  pointer-delivery probe: `tests/console/video-fullscreen-pointer-probe.js` (HEADER then PICTURE, 8 s each); owner must
  report whether movements were actually performed. Counts alone are not a reveal or performance proof. Do not hide the accessible exit or intercept the player
  without a verified reveal/focus/touch mechanism. Owner: in queue Big fullscreen paste
  `tests/console/video-fullscreen-geometry-probe.js`, share its numbers and picture/reveal observations; compare the
  existing fullscreen-cost phases. Probe report/skip safety is fake-only, not a Gecko or performance result.
  A fake-tested placement guard prevents late Big geometry writes from reinstating the selector that overrides fullscreen;
  owner should check entry, exit and reachable Reset on a disposable queue. Coverage and auto-hide remain halted.
- **VQ-1.19 provider health:** owner reports advancing Twitch clock while the latched autoplay result says no-media and
  the entry says failed:no-media. This unlocks investigation of recovery from a stale failure label, not a refusal claim;
  offline behavior and parent mismatch remain unverified. Do not mark a playing provider suspect from the stale label.
  [recovery subset; fake only] Entry state clears an opening no-media error when actor media later arrives, without
  rewriting the historical autoplay result; a pending failed skip is cancelled. Repeat the Twitch probe in Zen to verify
  current label recovery. Provider health and offline behavior remain open.
- **VQ-8.1 zoom persistence:** a read-only phased probe is ready, but the owner must operate a disposable queue and
  fresh same-origin/container tab. Closing the queue may clear its remembered copy; the probe does not close, open or
  change anything itself. Fake tests prove phase/privacy guards, not whether Gecko persists zoom.
- **VQ-12.7 follow group:** a queue records only a group label, not its original section/header identity; labels alone
  cannot safely identify a group after workspace or header changes. Existing group observers have independent lifetime;
  a new subtree observer also needs the measured-cost record required by AGENTS.md. Resume with a verified stable group
  identity/teardown contract and live observer cost evidence (AUD-07); do not follow an arbitrary matching label.
- **VQ-7.1 Notes link menu:** the Notes-specific link menu, block boundaries and selected-link semantics are in the
  restricted Notes monolith. Video exposes queue add but cannot establish the menu's inputs or lifecycle. Resume with an
  allowed public Notes integration contract or revised scope; do not invent an event or scan unrelated document content.
- **VQ-5.3 live limit:** the existing preference promises to stop waiting for a stream that never starts, whereas this
  row also limits actively playing streams; silently repurposing saved nonzero values can interrupt playback. The actor's
  `live: true`/zero-duration shape is not recognized by `entryState`, and no-media polls do not reach failed-skip logic.
  `tests/audit-prototypes/vq53-live-limit.cjs` is deliberately red on the actor-flag mismatch; it is not a completed fix
  or proof of offline Twitch detection. Resume after a safe preference/migration decision and VQ-1.19 provider evidence.
- **VQ-9.3 native playlist probe:** no paste exists yet despite the old waiting label. The actor's current `State`
  exposes one media element's clock, not a playlist index or length; the managed-player gate refuses `videoseries` and
  the `list` parameter. A probe cannot test that unsupported queue embed without bypassing the gate or replacing a queue.
  Resume with a safe isolated playlist test surface and a reviewed read-only provider interface; do not infer impossibility
  from the missing fields or drop VQ-9.1/9.2, and do not bypass the URL gate or inject provider scripts.
- **VQ-11.9 floating mini player:** the owner's explicit §2.1 hold says not to start or design the mini player or
  add a preference. That includes this proposed PiP spike. Do not infer feasibility or drop the row; resume only if the
  owner lifts the hold.
- **VQ-11.8 media controls:** owner probe reports active/audible controller with next/previous methods but neither key
  supported. Hardware routing, OS overlay and duplicate controls were not observed; method presence does not prove routing.
- **VQ-11.3 snapshot attachment:** owner observed visible picture in one Zen capture, unlocking further feasibility work;
  do not drop as blank. Cross-provider/hardware reliability and attachment integration remain unverified; the Notes
  monolith restriction still blocks confirming the Notes writer contract.
- **VQ-7.3 Notes embed labels:** `noteWatchEntries` and its parsed-node label handling are in the restricted Notes
  monolith. Existing tests demonstrate some line labels and placeholder titles, not the embed-label contract. Resume
  with an allowed implementation contract or revised scope; don't alter a Video-side fallback in place of the Notes reader.
- **VQ-7.2 Notes menu count and disabled reason:** the existing Notes test describes a shared `noteQueueEntries` read
  for both menu rows, but the menu construction and eligibility/disabled-state contract live in the restricted Notes
  monolith. Resume with an allowed public menu contract or revised scope; do not guess its behavior from tests alone.
- **VQ-12.9 window-wide queue shortcuts:** the existing `queueIsTyping` reads the chrome key event's composed path;
  whether that path exposes a focused text field inside a remote page in Zen is not established. Existing send shortcut
  also has a separate capture listener and does not call that rule. Adding competing listeners or claiming remote-page
  typing protection from a chrome-only fake would not meet the requirement. Resume after a privacy-safe owner probe or
  documented Gecko contract establishes remote focus/key delivery and a single-owner conflict policy is verified.
  Owner: paste `tests/console/video-remote-key-probe.js`, follow its page/field phases, and share only the resulting counts
  and focus confirmation. Fake-only privacy/cleanup checks do not establish real remote delivery or resolve key conflicts.
- **VQ-11.7 per-item trim:** the required saved playlist-note `end=` round-trip depends on Notes' restricted writer and
  reader, whose treatment of that hint is not available under the no-read instruction. A queue-only trim would not meet
  the saved-note requirement. Resume with an allowed writer/reader contract or revised scope; do not invent one.
- **VQ-12.11 queue diagnostics:** depends on provider health from VQ-1.19, which is waiting for an owner Twitch
  embed result. The public queue state does not expose provider health, a complete queue-timer inventory, or five
  failure reason codes; `watchFailed` logs rather than keeping a reviewed code history. Do not manufacture these
  diagnostics from window-wide timer counts or arbitrary log messages; resume after those contracts are established.
- **VQ-8.4 comprehensive Watch queue documentation:** scheduled after the Tier 1/2 bug rows; several are still
  halted or awaiting live evidence. Existing README updates describe shipped subsets only. Do not mark the comprehensive
  section complete or describe blocked behavior as established; revisit after those rows resolve.
- **VQ-11.2 timestamp notes:** Video's existing save action dispatches a playlist-specific event; it exposes neither
  a chosen-note menu nor a verified insert-line contract. The required Notes writer/reader and note-selection behavior
  cannot be inspected under the Notes monolith restriction. Resume with an allowed public contract or revised scope;
  do not dispatch an invented write event or guess parsing/escaping.
- **VQ-8.3 live-check extension:** explicitly follows Tier 2, which still has halted bug and queue-state work. The
  existing live check has fake-tested poster protection, but `start()` clears the remembered queue pref;
  its safety comments do not establish restoration. Do not run it on an owner window until a non-destructive isolated
  queue/restoration contract is proven; the requested extension remains open.
- **VQ-7.4 generated Notes playlist round-trip:** its writer/reader implementation is in the restricted Notes monolith.
  The standing instruction forbids reading it, so the actual title/escaping contract cannot be verified or changed here.
  Resume only with an allowed public contract or a revised scope; do not guess the writer's semantics.
- **VQ-10.7 idle matrix:** queue-specific timer ownership is still unverified (VQ-10.6). In addition, `watchQueue.start`
  calls `closeWatch()`, which clears the remembered queue pref, while `watchQueue.state()` does not expose the full queue
  for restoration. Do not run destructive matrix states against an owner's queue until a safe ownership and restoration
  strategy is established; raw whole-window timer counts are not evidence of queue timers.
  Queue-dependent VQ-10.9–VQ-10.14 also wait where they require replacing, starting, closing or otherwise restoring an
  owner's queue; resume independently when a safe isolated queue and restoration contract are proven.
- **VQ-10.6 timer verdicts:** window-wide timer wrappers see only timers created after installation and include other
  browser features. They cannot establish which pending timers belong to the queue or count pre-existing timers; do not
  label those raw counts as queue leaks. Need a verified ownership/attribution method and real Zen measurements. Card
  observers also need refresh when a scenario creates or replaces a card; observations before refresh are unavailable. Missing or rejected timer-wrapper installation is labeled unavailable rather than zero, with partial cleanup (fake only). Structural child-list records now have a separate fake-tested count and rate; it can overlap direct text-node counts and does not establish nested text changes or Gecko cost. Never-observed cards are explicitly unavailable, not zero; an observed label does not prove continuous coverage.
- **VQ-10.5 remaining coverage:** the partial listener can attribute script errors under the full runtime's `rootURI`
  and observe rejection events on browser windows present at installation; it cannot establish standalone source
  attribution or all content-process/new-window unhandled rejections. Need verified Zen event/source shapes and a
  cross-process observation method before claiming full coverage; no message text or private paths should be shared.
  A separate optional current-process console-API warning count is fake-tested and cleanup-guarded; overlap with script
  warnings, Zen delivery and process coverage are not established. An unavailable console API has no zero count; no warning arguments enter reports.
  Unavailable script/root or all-window-rejection sensors likewise do not manufacture zero observations; this does not
  turn partially observed windows or processes into complete coverage.
- **Fullscreen CPU report / VQ-3b.4:** await the three labelled `tools/console/fullscreen-cost.js` phases with audio-only
  on and off; no cause or fix is inferred from the incomplete runs.
- **VQ-4.10:** owner must choose always-create-and-hide strips or tolerate missing strips before changing layout;
  the unrelated `closeWatch()` remembered-queue deletion is also unresolved and must not be silently changed.
- **VQ-11.5:** named lists and Watch later require Notes persistence integration; the standing ban on reading the Notes
  monolith prevents confirming that integration. Do not invent the Notes contract.
- **AUD-11:** waiting for a playing-queue `tests/console/player-liveness-probe.js` paste before any liveness change.
- **AUD-08:** waiting for `tests/console/video-idle-timer-probe.js`; the single scheduler remains open and discovery must
  not be removed without a proven silent-media wake path.
- **AUD-12:** Notes monolith is excluded by standing instruction; its reparent inventory remains incomplete.
- **AUD-06 / AUD-07:** live observer and batch costs await their respective 60/30-second probe results.
- **AUD-01 / AUD-02 / AUD-16:** Gecko move and top-layer survival remain unproven pending live playback observations.

---

## Tier −1 — audit 2026-12-07 (done before everything else; owner's instruction: bugs and performance first)

Written by an external audit (`PLAN_AUDIT_2026-12-07.md`, kept out of the tree on purpose: the findings live here in the
form the next assistant works from). Order: **13 → 01 → 02 → 04 → 03 → 16 → 12 → 05 → 06 → 07 → 08 → 09 → 10 → 11 → 14 →
15** — AUD-13 first because AUD-01, 02, 04 and 12 need the fake it builds; the numbers are ids, not order. Each row's
requirement text lives in `TODO_OPEN_ITEMS.md` under the same id. **A test that is green before the fix means the finding
is wrong: mark it `[REJECTED: why]` and do not implement it.**

**AUD-13 — a fake that can destroy a browser.** [VERIFIED GAP] MEDIUM (process). No test models "a plain insertion destroys
a remote `<browser>`", so every green run says nothing about the owner's core complaint; the three tests that lift
`queueBigAdopt`/`setQueueBig` build nodes with no `moveBefore` at all, so the atomic branch is never executed by any test.
*Needs:* nothing. *Split:* `a)` `tests/helpers/fake-browser-subtree.cjs` with `moveBefore`/`insertBefore`/`appendChild`/
`append`/`after`, a `destroyed` flag set by every non-atomic move of a subtree holding a fake `<browser>`, and a popover
model that closes on removal; `b)` register it in `tests/fake-vs-real.test.cjs`. *Acceptance:* a non-atomic move sets
`destroyed`; `moveBefore` never does; the popover closes on removal; `fake-vs-real` passes with the new helper registered.
**[done 2026-12-07]** `tests/helpers/fake-browser-subtree.cjs` (two modelled facts, `FAKE-SUBSET:` header, self-check under
`require.main`) + `fake-vs-real` §6 runs the helper and fails if a plain insertion stops destroying the browser. Proven by
re-introducing the defect (the kill branch replaced by `void`): §6 fails with "a plain insertion of a subtree holding a
<browser> must be modelled as destroying it"; restored, 6/6. *Unproven:* that Gecko really destroys the browsing context
on a non-atomic move -- that is live-probe row "move survival" in section 5, not a unit test.

**AUD-01 — leaving Big re-inserts the card with `insertBefore` and destroys the playing `<browser>`.** [VERIFIED IN CODE]
HIGH. Original finding: `queueBigReturn()` ended in `parent.insertBefore(card, next)` and never called `moveBefore`, so the video
survived ⛶ and died on ⇤;
`ZentralMediaPlayer.open()` then rebuilds the entry, which the owner sees as a restart. The preview already does it right
(`ZentralVideoEnlarge.js` `close()` uses `moveBefore` only, with **no** insertion fallback) and is the model. *Needs:*
AUD-13. *Split:* `a)` one `moveCardKeepingPlayer(card, parent, before)`; `b)` both directions call it; `c)` while a lease is
live and `moveBefore` is missing, do **not** insert destructively — keep the card where it is and refuse Big with one
notice (a plain insertion is allowed only with no live lease); `d)` the stored-home fallback goes through the same function.
*Acceptance:* `tests/video-big-exit-keeps-player.test.cjs` — enter then leave never sets `destroyed` when `moveBefore`
exists; without it, `watchFailed` fires once and nothing is destroyed.
**[done 2026-12-07]** One `moveCardKeepingPlayer(card, parent, before)` now serves BOTH directions: `preserveAcrossMoves`,
then `parent.moveBefore`; while a lease is live and no atomic move is possible the card is NOT inserted -- the move is refused,
`watchFailed` names it and the notice slot says "The big view needs an atomic move…". A poster card may still take the plain
insertion. No `force` flag exists on purpose. `watchNotice` was hoisted to the other watch state (it was declared ~3 000 lines
below its first new reader). Tests: `video-big-exit-keeps-player` 8 checks (round trip keeps ONE context, refusal on both
directions, the poster path still cheap, a throwing `moveBefore` = refusal). Red-first: the old `insertBefore` return path ->
"AUD-01: the way back used a plain insertion -> the remote `<browser>` was destroyed; calls on the sidebar were: insertBefore";
`if (live)` -> `if (false)` -> "the press must answer false when nothing was done". Neighbours updated: `fake-dom.cjs` grew
`moveBefore` (placement only), `video-big-adopt-popover`/`video-big-view-top-layer` lift the helper, `fake-browser-subtree`
counts a move on the whole subtree. Live-probe row added to `tests/console/live-video-test.js` ("the player survives ⛶ and ⇤")
and proven able to go red. *Unproven:* Gecko's own behaviour -- **[WAITING FOR TEST RESULT]** the owner's paste of that row.

**AUD-02 — the card is promoted to the top layer before it is moved.** [VERIFIED IN CODE for the order; consequence NEEDS
MEASUREMENT] HIGH. `setQueueBig` calls `setQueueTopLayer(true)` (which `showPopover()`s) and only then `queueBigAdopt()`;
moving a showing popover closes it, and `queueBigNormalize()` trusts the **attribute**, so it believes the top layer is on.
The preview does it in the right order (`moveBefore` first, `showPopover` after). *Needs:* AUD-13. *Split:* `a)` adopt, then
top layer on (the way out keeps: top layer off, then return); `b)` `queueBigNormalize` asks `matches(':popover-open')`;
`c)` after adopting, assert `card.parentNode === host`, and if `showPopover` exists and `:popover-open` is false, fail once.
*Acceptance:* `tests/video-big-top-layer-order.test.cjs` — after `setQueueBig(true)` the card is in the host **and**
`:popover-open`, on both the atomic and the fallback path.
**[done 2026-12-07]** `setQueueBig` now ADOPTS THEN PROMOTES (`queueBigAdopt()` -> `setQueueTopLayer(true)`), and on the way
out RETURNS THEN DROPS the layer. `queueBigNormalize` asks `card.matches(':popover-open')` (`opened`) instead of trusting
`popover="manual"` (`asked`), and restores an enlarged, adopted card whose popover a move closed. After promoting, if
`showPopover` exists and `:popover-open` is false, `watchFailed('big card is in the host but not in the top layer')` fires
once. A failed adoption no longer wears `data-enlarged` (AUD-04 owns the user-facing refusal and return value).
Tests: `video-big-top-layer-order` 4 checks (both paths in the host AND open, the move positionally before the promotion,
the normalizer repair, the exit order). Red-first: the old order re-inserted -> "AUD-02 (moveBefore missing): the move must
come FIRST and the promotion second; log=show@navigator-toolbox > insertBefore > show@zentral-video-big-host"; the normalizer
repair disabled -> "normalize repaired something / false !== true". Neighbour changed: `big-view-paths` measured
`setQueueBig` through a fixed 3 600-character slice, which the split outgrew -- it is now bounded by the next top-level
function (measurement fixed, rule untouched: "the panel is closed when the card enlarges" still passes).
*Unproven:* whether `moveBefore` alone closes a showing popover on this Gecko -- **[WAITING FOR TEST RESULT]** the
"top layer truth" row of the live paste (`topLayer=… parent=… visibility=…`).

**AUD-04 — pressing Big can "succeed" while nothing happened.** [VERIFIED IN CODE] MEDIUM. `catch (_) {}` around
`queueBigAdopt()` discards its answer, so a failed adoption still closes the playlist and returns `true`. *Needs:* AUD-13.
*Split:* `a)` a failed adopt undoes `data-enlarged`/top layer, leaves the playlist open, reports through `watchFailed`, shows
one notice, returns `false`; `b)` delete the unreachable `card.moveBefore && card.parentNode === host` branch in
`queueBigAdopt`. *Acceptance:* `tests/video-big-adopt-failure.test.cjs` — `setQueueBig(true)` returns false, the playlist is
still open, the attributes are unchanged, one notice.
**[done 2026-12-07]** A failed adoption now undoes `data-enlarged`/`data-big-moved`, drops the layer and fullscreen, reports
`watchFailed('big view could not take the card out of the sidebar')`, shows one notice, refreshes the controls and RETURNS
`false` -- before the geometry and before `playQueue.close()`. `queueBigAdopt()`'s answer was also given an honest meaning:
"the card is in the host", not "this call moved it" (it used to return `false` when the card was already there, which the new
`return false` would have turned into a refusal of a window that was already open). The dead `card.moveBefore && card.parentNode
=== host` branch is gone (verified by the test, not only by reading). Tests: `video-big-adopt-failure` 4 checks. Red-first:
removing the refusal -> "the press must answer false when the card could not be adopted / true !== false"; restoring the old
`return false` on an adopted card -> "the second press is a no-op that still succeeds". Neighbour: `video-big-adopt-popover`'s
"adopting twice is not a second move" now measures the rule (nothing moved, no second home recorded) instead of the old
false answer. *Unproven:* nothing needing Gecko -- the defect and the fix are pure control flow.

**AUD-03 — two surfaces, no owner.** [REJECTED: the claimed Big clone path is unreachable in the current code] HIGH.
`setQueueBig(true)` calls `enterBigPreview()` only when `!watchBrowser`, while `queueVideoSource()` immediately returns null
when `watchBrowser` is absent. These calls are synchronous and `enterBigPreview` has no other call site; it therefore cannot
set `data-superseded` or `queueBigViaPreview` through the claimed path. The asserted clone→card failure can be reproduced by
seeding the otherwise unreachable flags (see the intentionally red diagnostic `tests/audit-prototypes/aud03-seeded-handover.cjs`),
but that is not evidence that a user can reach it. Eight fake control-flow cases cover browser present/absent, audio-only and
sidebar-hidden, and check the neighbouring card path (`tests/video-surface-owner-transitions.test.cjs`). In a `/tmp` copy,
removing the no-browser source guard makes that test fail with `clone cannot open`. No owner refactor was implemented.
*Unproven:* Gecko rendering and other ways a preview clone might be opened; the fake does not prove a visible player or clock.

Original audit proposal (not implemented): Which surface plays is decided in three
functions by three flags (`data-superseded`, `data-enlarged-via-preview`, `queueBigViaPreview`), and `playWatch` stops the
clone that **is** the Big view without clearing any of them — the "only the border is visible" state (OW-159) treated with a
normalizer instead of an owner. *Needs:* AUD-01/02 (the move and the order), AUD-13. *Split:* `a)` one `surfaceOwner ∈
{none, card, preview-clone}` and one `setSurfaceOwner(next, reason)` that is the only writer of the stop/attribute/enlarge
calls; `b)` a transition whose target cannot start keeps the old owner and reports once; `c)` `playWatch` hands over
(open the embed, then move the owner, then stop the clone) instead of stopping it. *Acceptance:*
`tests/video-surface-owner-transitions.test.cjs` — the pair table (none→card, none→clone, clone→card, card→clone, card→none,
clone→none, plus sidebar-hidden and audio-only), each asserting exactly one visible player, the survivor's clock advanced,
and no `data-*` describing a surface that is gone. Write the table first and record which rows were already failing.

**[done 2026-12-02] AUD-16 — proven by fake only; [WAITING FOR TEST RESULT] for Gecko.** Receiver creation and
`Enlarge.open()` now call the shared `preserveAcrossMoves` helper; unsupported/failed moves warn and do not use destructive
insertion. The queue card is the neighbouring surface; the unchanged queue move tests ran in the full suite. The fake
checks receiver preparation, entry, failure handling and the atomic-only exit source path; the prior source guard is green.
`/tmp` defect proofs fail on missing receiver preparation and missing pre-move preparation, respectively. *Unproven:*
actual Gecko context survival, sidebar-hidden visibility and playback. With a live preview enlarged, paste
`tests/console/preview-atomic-move.js` once with the sidebar open and again hidden; include both outputs and say whether
the picture was visibly playing in each state (the read-only probe does not measure playback).

Original finding:
**AUD-16 — the preview's own Big picture never takes the atomic move.** [VERIFIED STATICALLY; consequence NEEDS
MEASUREMENT] HIGH. `Enlarge.open()`'s `atomic` test needs `connectedMoveCallback` on every `<browser>` in the box, and the
preview's receiver browser (`ZentralVideoRendering.js`) is never given one — so the enlarged box is a popover still parented
to the sidebar and survives only because one CSS rule forces `visibility: visible !important`. *Needs:* AUD-13.
*Split:* `a)` the Rendering controller calls `window.ZentralMediaPlayer.preserveAcrossMoves(browser)` right after creating
the receiver (through `deps`, never a second copy); `b)` `Enlarge.open()` calls the same helper on every browser in the box
before computing `atomic`; `c)` keep the version gate, warn once when it refuses; `d)` a test that the exit path never
inserts non-atomically. *Acceptance:* `tests/video-preview-big-moves-atomically.test.cjs` turns green; a probe paste for
the Gecko half.

**AUD-12 partial sweep — [WAITING: Notes monolith excluded by standing instruction].** The permitted source trees were
inventoried by `tests/fixtures/browser-reparent-inventory.json`; the conservative text guard detects additions, but does
not inspect dynamic property calls or `additional/notes/ZentralNotes.uc.js`. Do not claim the full Notes sweep is complete.
The following sites were reviewed (Gecko lifetime remains unproven; all runtime checks are fake-only):

- `ZentralVideoSidebar.mount`: the preview box can contain a live receiver; remount now asks the shared
  `moveCardKeepingPlayer` and refuses a destructive move. Queue remains a separate neighbouring surface.
- `ZentralVideoPreview.moveCardKeepingPlayer`: both `parent.insertBefore(card, ...)` calls are poster/new-node-only;
  a queue lease or preview receiver blocks the destructive fallback.
- `ZentralVideoPreview.playWatch`: `box.after(watchCard)` inserts a freshly created empty card before `openWatch`.
- `ZentralVideoPreview.queueBigHost`: `append(host)` inserts the newly created empty host; `box.append(panel)` appends
  playlist controls, not the card or stage containing a browser.
- `ZentralVideoSidebar`: `deps.box.append(...)` constructs the new box, including a freshly created picture; picture
  insertions of canvas, captions, notice, feedback and buttons add or move those nodes, not the receiver.
- `ZentralVideoRendering.startLivePreview`: `deps.picture.appendChild(browser)` inserts a newly created receiver before
  `loadURI`; the canvas/anchor insertions move only a canvas or comment, not the receiver.
- `ZentralVideoEnlarge.open/close`: the box moves by `moveBefore` in both directions; `box.append(controls)` and
  `picture.append(controls)` move a controls wrapper, not the browser. Other box additions are buttons, bars or handles.
- `ZentralMediaPlayer.open`: `host.append(browser)` inserts a newly created browser before `loadURI`; existing live leases
  transfer by `moveBefore`, or are released before a new browser is created.
- Video content actor/frame insertions create a `<video>` and wrapper in the receiver document, not a chrome `<browser>`;
  video settings and loader settings insert or reorder settings controls. Other permitted Notes module hits are calendar
  history `append` operations, not DOM browser moves. The excluded Notes monolith is not classified.

`tests/video-sidebar-remount-preserves-browser.test.cjs` uses the destructive-subtree fake and checks both directions,
refusal, the neighbouring queue and fake clocks. The original `controls.after(deps.box)` was red; restoring it in `/tmp`
reproduces that failure. The inventory test also fails for a newly added insertion call in `/tmp`. To check actual Gecko
behaviour, paste `tests/console/preview-atomic-move.js` with the live preview enlarged, sidebar open and then hidden,
and report whether playback remains visible and advancing; this does not prove sidebar remount until an anchor rebuild
is also observed.

**AUD-12 — every other place that reparents something holding a `<browser>`.** [NEEDS MEASUREMENT] MEDIUM. Sweep
`additional/video`, `additional/notes` and `loader` for `appendChild|insertBefore|append(|after(|before(|replaceChildren`,
list every receiver that can hold a `<browser>`, and either route it through AUD-01's move function or write one line per
hit saying why it never moves a live browser. *Needs:* AUD-01. *Acceptance:* a test that fails when a new such call appears
in those files without a line in the list.

**AUD-05 — `observeHost` watches every ancestor to the document root, forever.** [REJECTED: direct-parent-only
observation cannot detect ancestor removal] MEDIUM (performance). The cost concern is not rejected, but the proposed fix is:
a `childList` observer on the browser's direct parent does not receive a removal of its ancestor from the ancestor's parent,
so no callback runs to check `browser.isConnected` and the forgotten-lease safety net is lost. The existing implementation
already avoids re-registering on unrelated sibling changes when the ancestor chain is unchanged. `tests/managed-player-ancestor-removal.test.cjs`
models that delivery and proves the safety net; changing the observer to the proposed direct-parent-only version in `/tmp`
makes it fail with `the ancestor parent must be observed`. No runtime refactor was made. *Unproven:* real Gecko callback
frequency/cost and whether a different design can safely reduce it; a performance-profile measurement is still needed.

Original audit proposal (not implemented):
For the life of a lease it observes each ancestor with `childList: true` and re-registers the whole chain on every Zen
sidebar mutation. *Needs:* nothing. *Split:* `a)` observe the direct parent (and the opening host) only; `b)` detect "an
ancestor was removed" with one `isConnected` check inside the callback; `c)` re-observe only when the parent changed, keeping
the release safety net the existing test relies on. *Acceptance:* a test counting `observe()` calls — one per lease, one more
per parent change, zero per unrelated sibling mutation — plus a live paste for the callback count per minute.

**AUD-06 — a subtree `MutationObserver` on `#navigator-toolbox` lives as long as the feature.** [WAITING FOR TEST RESULT]
MEDIUM (performance). The observer does receive subtree mutations, but the claim that each one schedules a timer is false:
its callback filters irrelevant, tab and preview-internal records first. `tests/video-mount-observer-filter.test.cjs` also
checks that preview removal and anchor rebuild schedule remount. A `/tmp` unconditional-scheduling mutation fails that test;
simply suppressing observation while the box is connected fails the remount safety check. No runtime change has been made:
a safe disconnection design still needs reliable rebuild/reveal signals and measurement. *Fake-only proof; Gecko cost is
unproven.* Paste `tests/console/video-mount-observer-probe.js` while idle, wait 60 seconds and share its report. It observes
the same subtree independently and reports a **proxy** delivery count, not module CPU time or proof of observer activity.

Original audit proposal (not yet implemented): `ZentralVideoScheduling.js` re-mounts the preview box after a compact reveal by watching the whole toolbox,
which fires on every sidebar change and schedules a 100 ms timer each time. *Needs:* nothing. *Split:* `a)` disconnect while
`deps.box?.isConnected`; `b)` reconnect on the events that actually unmount it. A measured "cheap" is an acceptable outcome
— record the number in `docs/perf-feature-cost-*.md` — an unmeasured one is not.

**[done 2026-12-02] AUD-07 — proven by fake only; [WAITING FOR TEST RESULT] for live batching.** Mutation records are
collapsed into affected owners and headers before one header query and one decoration per header; unchanged button state
no longer produces repeated dataset/ARIA writes. `video-site-header-batch` tests 40 records, duplicate additions,
unrelated owners and idempotence; `/tmp` restoration fails separately on 40 queries and on repeated writes. Neighbour:
existing YouTube/Twitch site-group and queue handoff tests pass. Real wake-up frequency and cost are unproven: paste
`tests/console/video-site-header-batch.js`, wake or restore grouped tabs during the 30-second sample, and share the output.
It is a separate observer measuring proxy batch sizes, not module call counts or CPU.

Original finding:
**AUD-07 — the per-section tab observer does quadratic work on session restore.** [VERIFIED IN CODE] MEDIUM (performance).
Every attribute record runs `section.querySelectorAll(":scope > " + siteHeader)` and loops all headers, so dozens of tabs
flipping at once costs records × headers `decorateSiteHeader` calls. *Needs:* nothing. *Split:* `a)` collapse the records into
a `Set` of affected headers; `b)` decorate each header once per batch; `c)` make `decorateSiteHeader` idempotent on repeat.
*Acceptance:* `tests/video-site-header-batch.test.cjs` — 40 records for 40 tabs ⇒ at most one call per header.

**AUD-08 partial — [WAITING FOR TEST RESULT; single-scheduler work remains open].** With no current source,
visibility and caption intervals are disarmed; controller source setters re-arm/clear them on source presence transitions.
`tests/video-preview-idle-timers.test.cjs` and `tests/video-queue-timers.test.cjs` prove those decisions and VQ-8.2 using
fake timers only. `/tmp` restoration of the old gates gives `2 !== 0`; removing sleep cancellation leaves one timeout.
The discovery interval is deliberately unchanged: without a proven event for silent media starting in an existing tab,
removing it could hide a new source. The three callbacks have not yet been combined into one scheduler, and no claim of
zero idle wake-ups is made. Counter-based probe `tests/console/video-idle-timer-probe.js` reads discovery, visibility,
caption and paint wake-ups for 60 seconds; health is not separately counted. Paste it with no video selected and share the
result. Actual Gecko timing, silent-media discovery and one-scheduler design remain unproven.

**AUD-08 — four permanent timers while the module is enabled.** [VERIFIED IN CODE] MEDIUM (performance). `restartDiscoveryTimer`
(5 s), `restartVisibilityTimer` (750 ms), `restartCaptionTimer` (750 ms) and the health timer (5–15 s) all run with no video
anywhere, against the repository's own "no permanent polling" rule; VQ-8.2 already exists as the contract test. *Needs:*
VQ-8.2 as a test first. *Split:* `a)` `guardLiveSourceVisibility` and `refreshCaption` run only while a current source exists;
`b)` re-arm them from the selection event, not a global start; `c)` one scheduler or one timer after reading
`restartVisibilityTimer`'s callers. *Acceptance:* VQ-8.2's contract test plus a paste of callbacks per function per 60 s.

**[done 2026-12-02] AUD-09 — single clock read per poll, proven by fake only.** The opening call goes through
`schedulePoll` once; each tick reads once and undecided autoplay schedules its next tick at `min(delay, 400)`.
`video-poll-single-read` checks open plus three ticks = four reads, decided/paused/hidden cadence and no rearm after
lease loss. The `/tmp` old implementation fails the named opening assertion (three reads, expected one).
`video-autoplay-diagnostics` explicitly drives later reads and retains the three-read no-media and settled-answer
assertions; `video-advance-failure-chain`, `video-finished-pause`, `video-autoplay-audio`, `video-actor-contract`,
`video-watch-queue`, and the queue timer contract pass as neighboring surfaces. Gecko message timing and end-of-item
behavior remain unproven. The legacy live test has poster protection proven by fake only but can clear the remembered queue preference;
do not run it in an owner profile. Its active check is suitable only for a disposable Zen profile with no queue data to
keep. Autoplay and next-item behavior still need an owner-approved live observation.

**AUD-09 — `schedulePoll` reads the clock twice per tick.** [VERIFIED IN CODE] LOW–MEDIUM (performance). Opening a player
does three round trips (`attachTransport` reads once, then `schedulePoll` reads twice while `watchAutoplay` is null). *Needs:*
VQ-1.23, VQ-1.28, VQ-3.8 own the end-of-item rule in the same function — all three are done, so this is unblocked. *Split:*
`a)` one read per tick; `b)` a shorter re-arm (`min(delay, 400)`) while the autoplay answer is open. *Acceptance:*
`tests/video-poll-single-read.test.cjs` — open + 3 ticks ⇒ 4 reads, not 7.
  **Follow-up, fake-only:** request-token and lease guards prevent old actor replies from unlocking newer polls or
  attributing failures to the next player. `video-poll-stale-reply` covers resolve/reject, same-lease reattachment and
  a replaced document global within the same lease; real actor/navigation timing remains unverified.
  poll cadence, queue timers, autoplay and one-slot are neighbors. Real Gecko timing is unproven. Do not run the legacy
  live check on an owner's queue: VQ-8.3 documents its destructive replacement/remembered-queue risk.

**[done 2026-12-02] AUD-10 — critical catch diagnostics, proven by fake only.** Named queue Big, top-layer, open/unload,
move-card, preview enlarge open/close, sidebar mount and managed-player open/release paths now report empty catches;
`preserveAcrossMoves` reports thrown callback preparation too. Independent loader and controller closures use local
`watchFailed` loggers with Zentral prefixes, rather than an inaccessible queue closure. Existing fallback/cleanup remains:
`managed-player-move-error-reporting` forces a failed transfer, checks one live browser, preserved VOD checkpoint and
release; `video-critical-catch-reporting` checks show/hide errors and cleanup. `video-silent-critical-catches` counts
empty/comment-only catches in the named bodies (including dynamically enumerated `queueBig*` declarations); it is a
conservative source guard, not a complete JS parser or a sweep of the forbidden Notes monolith. `/tmp` restoration shows
both named reporting failures, and reintroducing an empty popover catch fails the guard. Neighbor preview/queue Big,
fullscreen, sidebar remount and managed-player tests pass. Gecko transfer/popover behavior is unproven: paste
`tests/console/preview-atomic-move.js` with the preview enlarged (sidebar open then hidden), share output and whether
playback advances.

**AUD-10 — empty `catch (_) {}` on the move, lease and top-layer paths.** [VERIFIED IN CODE] MEDIUM (quality). ~170 empty
catches hide exactly the failures that become "it crashed" (a refused `moveBefore`, a failed `showPopover`), which is what
lets AUD-01…04 survive. *Needs:* AGENTS rule B5. *Split:* `a)` the rule and its list of functions; `b)` replace the empty
catches **only** in that list with `watchFailed('<function>: <step>', error)`; `c)` the counting test. Do not touch the other
~150 in this item.

**AUD-11 [WAITING FOR TEST RESULT] — read-only browser-facts probe added; implementation unchanged.** With a queue video
playing, paste `tests/console/player-liveness-probe.js` in the Browser Console and share the six field values and whether
playback is advancing (omit private page details). The standalone probe is intentionally separate from the existing live
suite because that suite can start/close a queue and this observation must not disturb an existing player. Its shape and
missing-lease behavior are proven by fake only; `/tmp` falsifying the `currentWindowGlobal` presence field fails its
assertion. Until the paste, no Gecko property claim is verified and no liveness fallback has been changed. The proposed
clock-based recovery also needs its own safety and neighboring queue tests; `player-dead-document` and `managed-player`
continue to pass under the unchanged rules.

**AUD-11 — `hasLiveDocument` contains checks that cannot work on Gecko.** [VERIFIED IN CODE] LOW–MEDIUM. `__zvpLoaded` is
never set by anything, `'isDestroyed' in browser` is not a Gecko property, and the `contentDocument === null` fallback would
call every remote player dead on a build without `currentWindowGlobal` (and `open()` would rebuild on every call). *Needs:*
the probe paste. *Split:* `a)` the read-only probe (six properties); `b)` after the paste, reduce to checks that exist and make
"unknown platform" answer **live**, with a dead lease caught later by the clock, never declared up front.

**[done 2026-12-02] AUD-14 — checklist and Watch queue Big paragraph updated in place.** Step B1 already corrected the
AGENTS handoff reference. The checklist now asks for the exit-direction same-time/advancing-clock check and distinguishes
fake from Gecko proof. The README describes atomic-or-refuse and the browser-free poster fallback. `surfaceOwner` is
explicitly absent: AUD-03 was rejected, so documenting it as an implemented field would invent behavior. Document guards
fail in `/tmp` when the exit row is removed; neighboring Big transition tests pass. Live Gecko checks remain halted.

**AUD-14 — documentation drift.** [VERIFIED IN CODE] LOW. AGENTS pointed at a missing file and maintained a handoff the owner
declared finished (Step B1 fixes it), and `docs/video-audit-checklist.md` lacks the Big exit-direction row after AUD-01…03.
*Needs:* Step B, AUD-01. *Acceptance:* the checklist gains "play → ⛶ → ⇤ → same time", updated in place.

**[done 2026-12-02] AUD-15 — extraction plan only, no refactor.** The actual monolith still holds interleaved queue,
transport, Big, UI and site-group functions, all sharing mutable state; no `surfaceOwner` exists because AUD-03 was
rejected. The rows below are candidates, not claims of independent modules. Before each future move, inventory the exact
closure reads/writes and dependency cycles, prove the neighbor in both directions, and halt if an unchanged body cannot
retain its original binding semantics. Keep mutable state single-owned; adapters may expose existing bindings but must
not duplicate state, timer ownership or business logic. Each row is one future controller and one separate commit. Do not
execute a row while its required live result is halted; extraction itself cannot manufacture that result.

**AUD-15a — `controllers/ZentralVideoQueueBig.js`.** Candidate scope: `queueBigBarSpan`, `queueBigBounds`,
`queueBigSidebarRight`, `queueBigSidebarWidth`, `queueBigDefaultRect`, `setBigVar`, `applyQueueBigRect`,
`queueBigZoomBy`, `queueBigReset`, `queueBigRemembering/Stored/Restore/Save/ClampNow/Clamp/Forget`,
`queueBigDragStart/Move/End`, `mountQueueBigGrips`, `bindQueueDoubleClick`, `queueFullscreenFrom/Label/Switch`,
`queueFullscreen`, `queueExitFullscreen`, `syncQueueFullscreenState/Button`, `queueBigHost/Adopt/Return/Normalize`,
`moveCardKeepingPlayer`, `queueTopLayer`, `setQueueTopLayer`, `setQueueBig`, and their Big geometry/home/gesture state.
Acceptance: move without changing function bodies, tests green; neighbor preview remount and queue↔sidebar round trip
must preserve one player and the clock. Keep the move helper shared with sidebar, not a copied implementation.

**AUD-15b — `controllers/ZentralVideoQueueTransport.js`.** Candidate scope: `queueControl`, `sendTransport`, `queueMedia`,
`queueGlobal`, `ensureQueueActor`, `queueActor`, `actorQuery`, `pollTransport`, `carryUserActivation`, `recordAutoplay`,
`refreshQueueClock`, `attachTransport`, `pollDelay`, `schedulePoll`, `seekFromBar`, `detachTransport`, and the actor,
autoplay and poll state. Acceptance: move without changing function bodies, tests green; neighbor end-of-item/failed-skip,
sleep cancellation and lease handoff remain intact, including the single poll and current-owner protections.

**AUD-15c — `controllers/ZentralVideoQueueList.js`.** Candidate scope: `capQueueEntries`, `planQueueAdd`,
`acceptQueueItems`, `insertQueueEntries`, `queueRemoveEntry`, `queueUndoRemove`, `queueReorder`, `queueJump`,
`queueMove`, `pushHistory`, `popHistory`, `shuffleUpcoming`, `queueUndoShuffle`, and their list/undo state; inventory all
called helpers before moving. Acceptance: move without changing function bodies, tests green; neighbor active-player
identity, end advancement and persistence must survive reorder/shuffle/undo. No new persistence policy.

**AUD-15d — `controllers/ZentralVideoQueueCard.js`.** Candidate scope: `fillQueueList`, `clock`, `buildWatchCard`,
`setText`, `setIfChanged`, `setFlag`, `watchControls`, `setCleanPicture`, `setYouTubeControls`, `setAudioOnly`,
`playWatch`, `openWatch`, `unloadWatch`, `closeWatch`, and card/lease state only after mapping lifecycle callbacks.
Acceptance: move without changing function bodies, tests green; neighbor preview, Notes lease and playlist panel keep the
same one-player, close and audio-only behavior. The remembered-queue close policy remains a separate open decision.

**AUD-15e — `controllers/ZentralVideoSiteGroups.js`.** Candidate scope: `siteGroupHost`, `siteGroupTabUrl`,
`siteGroupProvider`, `youtubeHeader`, `queueIncludePinned`, `siteGroupMemberDecision`, `siteGroupSkipNotice`,
`siteGroupHasVideos`, `playSiteGroup`, `siteGroupPlayTitle`, `siteGroupEmptyTitle`, `decorateSiteHeader`,
`forgetSiteSection`, `clearSiteGroups`, `syncSiteGroups` and their observer/decoration state. Acceptance: move without changing function bodies, tests green;
neighbor unrelated owners' headers, provider URL filtering and queue handoff remain
unchanged. Preserve one decoration per affected header per batch and teardown listener ownership.

**AUD-15 — the monolith.** [VERIFIED IN CODE] LOW now, HIGH later. `ZentralVideoPreview.uc.js` is 10,040 lines in one
closure with ~100 shared `let`s, which is why one fix reaches another surface. **No refactor in this task:** after AUD-01…04
land, write the extraction plan as `AUD-15a…` rows (one controller per row, "move the functions without changing a line").

---

## Tier 0 — one paste outstanding (do not plan around it, do not guess it)

- **[WAITING FOR TEST RESULT] big-embed-visibility probe** — OW-155's second paste. The first paste found the cause and the
  fix has landed (`e4783f8`: the top layer escapes clipping, not inheritance; the card now has its own `visibility` rule).
  What is still unproven is whether a *reparent* interrupts a playing embed. The paste: with a video playing, press ⛶, hide
  the sidebar, and say whether the picture keeps playing or restarts. **If it restarts, the row below is the work:**
- **OW-155b** *(new, split out of OW-155 on 2026-12-02)* — **the reparent must not interrupt a playing embed.** The card is
  adopted with `appendChild`, which destroys a `<browser>`'s browsing context; the atomic `moveBefore` path needs
  `connectedMoveCallback` on the moved element, which the card's own `<browser>` does not provide.
  *Needs:* the paste. *Split:* `a)` measure whether the picture restarts on ⛶ while playing (the paste); `b)` if it does,
  test whether `moveBefore` on the card's **stage** (whose `<browser>` is the descendant that actually needs preserving)
  keeps playback alive; `c)` only if (b) fails, hide/reveal instead of reparent, keeping the adoption for `display:none`.

---

## Tier 1 — the bugs and the issues (do these first)

### Owner observations on bc0d83d (follow-up)

- Duration totals grow correctly as videos are loaded; a user-initiated unknown-duration check remains open.
- Our play starts muted, and our speaker button restores audio; no autoplay-policy cause is established.
- Fullscreen viewport/card 2560×1440, stage/browser 2552×1269, header 34, controls 30. Owner sees full-screen window
  but a reduced video due to UI; pointer/reveal, touch and cost are still unknown.
- Queue persisted after a PC restart and progress appeared saved; the persistence source is unknown. The owner requests
  a 50,000-video storage assessment. `dc47691`'s later reopen fix was not in this tested build. Synthetic fake test:
  queue/save cap 200, per-window session resume map cap 256, separate Notes helper output cap 200; browser/provider
  history, actual disk/RAM and restricted Notes storage integration are not measured. See OW-157 for caveats.

### Historical owner-requested attempts (completed subsets and remaining gates)

1. Icon audit — clear-watched ✗ versus close ✕ now uses ✓−, fake-tested; Zen legibility still pending.
2. Queue-owned header CSS audit: no additional static defect established; rendered queue/provider observations remain needed.
3. Muted handoff: rejection and idempotent source-mute writes fake-tested; session-volume ordering and Zen audio remain open.
4. Settings-write response ordering: fake counterexample recorded; Gecko interleaving and bounded settlement unresolved (halted).
5. A–B marks across document replacement: fake counterexample recorded; same-video reload versus changed-video policy remains halted.
6. Inspection/seek diagnostic stale-document reply audit: fake-tested ownership and refusal guard; real Zen remains unverified.
7. Isolation contract designed; legacy poster/unknown-state/race guards fake-tested, but remembered-pref and cross-window isolation remain halted. Independent saved-index defect fixed fake-only under OW-157.
   Follow-up: the remember write gate also resets after queue close, so an identical reopened queue is saved again (fake-only; Zen restart pending).
   Re-enabling remembering now saves an unchanged poster queue through the settings observer (fake-only; Zen restart pending).
   Fake-only saved-reader and post-filter fixes preserve current video through invalid/duplicate saved rows; restored watched/skipped marks survive the entry builder. Zen restart still needs verification.
8. Queue timer inventory: fake-tested close clears remove/shuffle offers alongside poll, sleep and advance; live queue-only attribution remains halted.
9. Snapshot feasibility: one owner-observed visible preview, fake-tested stale-document guard; full PNG/Notes integration and broader Gecko coverage remain open.
10. Chat identity/privacy/lifetime design documented and parser evidence fake-tested; provider identity, owner surface choice and Zen container behavior remain halted; no second player.

Historical note: an item may be partially executable even when its complete feature remains halted. Do not treat this
list as a current work queue; use the reconciled order above and require a specific unaddressed acceptance condition.

### Historical ten autonomous attempts (do not repeat without new evidence)

1. **VQ-1.35** — inventory duplicated-looking Video icons, then distinguish different actions without removing controls. Fake subset: speed vs seek, Big return vs fullscreen and cancel-next vs close and clear-watched vs close glyphs clarified; Zen collision/legibility check pending.
2. **VQ-1.36** — investigate and fix top-bar readability in normal, Big and fullscreen views. Queue-owned header readability subset implemented; provider appearance and real Zen layout remain unverified.
3. **VQ-1.37** — fullscreen coverage and low-cost auto-hide/reveal; preserve focus, input and the single player. Halted for geometry and pointer delivery; passive probe ready.
4. **VQ-3.4 / VQ-3.5** — investigate audible start after the opt-in VQ-3.3 owner probe; skip implementation until evidence
   supports a safe gesture-scoped design, and do not change site permissions without the explicit authorization in the row.
5. **VQ-11.14** — investigate reliable already-available playlist duration metadata; never invent unknown durations.
6. **VQ-1.19** — investigate provider health and recovery using owner Twitch evidence; offline/refusal cause remains unproven.
7. **VQ-10.5** — investigate safe console/rejection coverage; keep unsupported process/source claims halted.
8. **VQ-10.6** — investigate queue-timer attribution and accounting without treating whole-window timers as queue leaks.
9. **VQ-9.3** — investigate a safe isolated native-playlist probe without weakening the managed-player gate.
10. **VQ-12.12** — investigate opt-in chat surfaces and provider identity/ownership constraints without adding a second player.

If any attempt needs owner data, restricted Notes access or an unverified Gecko behavior, keep it halted and proceed to
another independent row in the established order. Each implementation is test-first, one item per commit, with fake and
live results distinguished; the list is an attempt order, not a promise that blocked features can be completed unattended.

**VQ-1.23 — a failed auto-advance leaves the queue stuck.** Closest neighbour to the work just finished (OW-156/157 touched
the same clock path). *Split:* `a)` reproduce in a test: `ended` → `playWatch(next)` returns false → what state is the queue
left in (playing? poster? notice?); `b)` one notice and one state, never a spinner; `c)` the retry must not double-advance.

**VQ-1.28 — a pause near the end counts as "finished".** `finished()` returns true for a pause within 0.75 s of the
duration, so a deliberate stop at the credits is stored as watched and auto-advances. *Needs:* VQ-1.23 — both are the
end-of-item rule, and doing them apart means touching it twice.

**VQ-1.24 — a saved or restored queue silently loses entries that fail the allow-list.** This got **worse** with OW-157:
the queue is remembered by default now, so a restore is a path the owner hits without asking. *Needs:* nothing. **High
priority for that reason alone.**

**VQ-1.26 — ads share the player's media element, so the clock reports the ad.** *Split:* `a)` can the actor detect the ad
state at all (if not, this becomes a paste); `b)` suspend the clock and the advance rule while it is an ad; `c)` one test per
branch, no heuristic guessed from `duration`.

**VQ-1.27 → VQ-5.3 — live streams.** 1.27 is "the card does not handle live at all"; 5.3 is the pref that caps how long a
live item may play. **1.27 first**, or 5.3 has nothing to cap.

**VQ-1.25 — keyboard ownership never works from the pointer.** `queueOwnsKeys` decides by `event.target`, which a pointer
press on a remote `<browser>` cannot satisfy. *Split:* `a)` the decision becomes pure and testable alone; `b)` a pointer
press on the card's own frame takes ownership; `c)` losing focus gives it back.

**VQ-1.33 → VQ-1.34 — the cost of a window resize.** Both done 2026-12-03. 1.33 coalesced the three listeners it found;
1.34's spike then showed Boost's `scheduleMount` was already coalesced and the real cost was the sidebar hover card's
`position()` in `loader/ZentralRuntime.js` — one rAF now, and three callers moved to it. **Phase 1's only open row is
VQ-1.31, which is blocked on VQ-4.7.**

**VQ-1.32 — unflushed position on release.** Done 2026-12-03: `stop.flush()` on the stopper the caller already holds,
called by `onRelease` before it stops — one read, no new timer. **VQ-1.29** and **VQ-1.20** are what the phase has left.

**VQ-1.31 — `playSiteGroup` silently skips pinned and essential tabs.** Done 2026-12-03: `queue_include_pinned` (off),
one decision function, and a sentence with the count — an empty queue now says "N pinned tabs skipped" instead of "No
videos in this group". **Phase 1 has one row left, and it is a measurement, not code:** the `[OWNER-PASTE]` counts for
VQ-1.31 are still requested in its row.

**VQ-1.29 follow-up — actor-local settings identity; fake-only.** Each actor starts its own media IDs at 1, so queue
settings previously confused fresh documents with the same number. The queue poll now scopes settings marks to the
WindowGlobal via a weak map, preserves same-document reattachment/return, and accepts a settings reply only for the
settle object it created. `video-settings-actor-document` drives the real poll and settings functions across fake actor
collisions, reattach/return, session reset, and delayed replies. The older deliberately red audit prototype is a
historical unscoped lift and does not exercise this integration. Actor/window lifetime in Zen and the owner's audio cause
remain unproven: in a disposable queue, set volume and speed, advance, and report whether they carry without sharing
URLs or titles. Separately, asynchronous settings refusals are consumed rather than escaping as unhandled rejections;
writes remain one-shot. This is not an autoplay fix.

**VQ-1.29 — the owner's settings reset per item.** Done 2026-12-03: `setVolume`/`setRate` in the actor, one queue-level
session in the card, applied once per player. **VQ-12.6** (wheel and volume icon) is the UI on top and is still open.
A fake-tested follow-up rejects transport replies and refusals from a replaced lease/browser before they can alter the
next item's clock, pause/mute or settings; Zen cross-process timing remains unverified. This is not an autoplay fix.
The same guard also checks media identity within a lease, matching the existing speed/volume control contract (fake-only).
A follow-up scopes the current descriptor to its actor document and rejects old-document transport, rate, volume and
A–B seek replies even when a new document reports identical media IDs and keys; fake-only. This does not prove Gecko
navigation, and does not decide whether existing A–B marks should survive a provider navigation.

**VQ-1.20 — provider error class.** Done 2026-12-03. The row said "the actor already returns `providerError`"; it did
not — the classifier was built from scratch (pure, over a fake document) and now gives `unavailable`/`private`/
`embedding-disabled` entries a straight skip instead of the slow-start delay. **Phase 1's open rows are down to VQ-1.31
(blocked on VQ-4.7) and VQ-1.33's leftover VQ-1.34.**

---

## Tier 2 — the unlockers (rows several others are waiting on)

**VQ-4.7 — sleeping or unloaded tabs can be sent without waking them.** Done 2026-12-03: `siteGroupTabUrl` now reads
`SessionStore.getTabState` + `entries[index].url` (the shape Notes already used) instead of guessing from four marker
attributes and throwing on an unloaded browser. **VQ-1.31 is now unblocked** — it owns the pinned policy and the count —
and VQ-4.8 (multi-select) and VQ-12.7 (follow group) have the read they were waiting for.

**VQ-4.1 — pure `whyNoHandoff(source)`.** Done 2026-12-03: fifteen codes in one pure function, `handoffEntry` reduced to
a single guard plus its unchanged build, and `canContinue` passing the three card facts in as `options`. VQ-4.5 and
VQ-10.13 read the same table.

**VQ-4.2 — ↪ shown disabled with its reason.** Done 2026-12-03: the button hides only when there is no source; a refused
one stays in the row as `aria-disabled` with the reason as its tooltip, and a press shows the same sentence instead of
doing nothing. The sentences live in the module (`NO_HANDOFF_TEXT`, fifteen codes) and the sidebar asks for them, so the
dimmed state and its explanation cannot drift; `canContinue` and the tooltip share one `cardHandoffFacts()`. VQ-4.3,
VQ-4.4 and VQ-4.6 can now assume the button is always reachable when a source exists.

**[done 2026-12-02] VQ-4.9 — proven by fake only.** The queue-append path already landed with VQ-4b.3; the outdated
README refusal sentence now distinguishes an active queue from a foreign player. The existing group-button test covers
append and labeling; `video-site-group-docs` guards the prose. Gecko playback remains pending an owner check.

**[done 2026-12-02] VQ-4.8 — proven by fake only.** Selected-tab context row replans on command, preserves browser
order, skips unsupported/unreadable tabs without waking sleepers, and appends through the existing queue. It refuses to
replace an unrestored remembered queue. The existing single-tab and card-drop paths are neighboring tests. Owner Zen
multi-selection, sleeping-tab and playback observations remain pending; do not include URLs or titles.

**VQ-4.10 — the ±10 s strips when a video was already current at build time.** A `TypeError` in `refreshCard`, found by
VQ-4.2's test, with the real startup order hiding it. Independent of everything else, and needs a decision before a
patch: create both strips always and hide them, or treat "no strips" as a normal state. Ask first.

**VQ-4.5 — send the active tab without discovery.** Done 2026-12-03: `planActiveTabPlay` (pure) + `sendActiveTab`
(chrome), a tab-menu row that says "add" when a queue plays, and an optional shortcut pref that defaults to none. The
tab path no longer needs a scan result, which is what **VQ-12.9** was waiting on, and `watchQueue.start` now carries a
caller's `startSeconds` -- the hook **VQ-4.4** (paused originals continue at their saved position) needs.

**VQ-4.3 — a running queue no longer blocks ↪.** Done 2026-12-03: `planHandoffAdd` answers start / insert-next / refuse,
and `handoffAdd` is the queue's own `add` with the chosen `where`; a second icon appends, and the card's reason table
stops calling a running queue a refusal. **VQ-4.9 is now unblocked** (the group button's "add to queue" has the same
function to call) and so is **VQ-7.1** (the Notes link menu's two entries), with the group button's own rule the only
thing left in each.

**VQ-11.5 — named lists and Watch later.** The biggest unlocker in Phase 11: VQ-12.8 (park video), VQ-11.13 (duplicate
cleanup) and VQ-12.4 (watched marks that survive) all assume it exists.

**[done 2026-12-02] VQ-3.6 — proven by fake only; live playback result pending.** End-of-item schedules one cancellable
one-shot (default 3 s, clamped 0–10), while the existing poll updates the notice and ⊘ cancels it. Close, unload and
new playback cancel; source/entry identity guards reject stale callbacks, and a failed-item skip cannot bypass a pending
countdown. VQ-8.2 checks poll, sleep and countdown cleanup together; `video-one-slot` exercises the real cancel icon,
countdown and advancing single player; `video-advance-countdown` tests expiry, cancellation, replacement and 0/10 bounds.
Restoring direct end-to-chain in `/tmp` fails the named scheduling assertion. A new notice-button append contains only
new UI controls, never a browser; the AUD-12 inventory was updated. VQ-3.7 (autoplay-next switch) remains open.
**[WAITING FOR TEST RESULT]** In Zen play a queue VOD to its end, observe the three-second notice and ⊘, cancel once,
then repeat without cancel; report whether exactly one next item starts and playback remains audible.

**[done 2026-12-02] VQ-3.7 — fake-only proof, live result pending.** `queue_autoplay_next` defaults on. With it off,
end-of-item selects the next entry as a poster without opening a browser or scheduling a countdown; changing it off during
an already pending countdown also yields a poster. With it on, the existing countdown and failure chain remain. The
`video-autoplay-next` fake and `video-one-slot` card test cover both behaviors; removing the off branch in `/tmp` fails
"disabled autoplay presents the next item as a poster". Neighbor sleep, countdown, single poll and failed-entry behavior
remain tested. **[WAITING FOR TEST RESULT]** In Zen turn the setting off, let a queue VOD end and report whether the next
poster appears silently; turn it on again and check the countdown and audible advance.

**VQ-3.6 → VQ-3.7 — the auto-advance countdown and its pref.** Both are implemented fake-only. The owner now reports
blocked/silent playback (VQ-3.4 / VQ-3.5): investigate carefully before any automatic mute or permission change; see rows
and waiting section. The permission implementation remains explicitly owner-gated.

**VQ-4.4 — paused and muted originals are allowed.** Done 2026-12-03: two codes left the reason table, three conditions
left `continueHere`'s verification, the entry carries `paused`/`muted`, a paused source gets no sleep offer, and the mute
reaches the embed once per entry. **VQ-4.6 is the only half left** -- and it now has exactly the verification this row
rewrote, which is what it was waiting for.

**VQ-4.6 — pause the original once the embed is verified advancing.** Done 2026-12-03: the pause was already inside the
drift check, and the row's other half -- the reason in the notice -- is now a pure classifier over the destination's last
answer, with seven named causes and a generic fallback. **Phase 4's handoff is complete**; what remains in the phase is
the redirect rows (VQ-4.8 multi-select, VQ-4.9 the group button, VQ-4.10 the strip crash decision).

**[done 2026-12-02] VQ-3.8 — fake-only proof; live result pending.** With a hidden document, a finite non-live VOD
clock less than eight seconds from its end uses a 1 s poll rather than 5 s; unknown/live clocks retain the slow cadence.
Visible paused/playing and absent-lease delays remain unchanged. `video-background-end-poll` checks the boundary and
neighbor cadence; restoring the old branch in `/tmp` fails the named 5000-vs-1000 assertion. Single-read, countdown,
queue lifetime, autoplay, finished-pause and one-slot tests pass. **[WAITING FOR TEST RESULT]** With a queue VOD near
its end, background the window and report whether the next item advances on time without creating a second player.

**VQ-3.8 — the background poll delay.** `pollDelay()` returns 5000 ms when the document is hidden; it must return 1000 ms
when the item is within 8 s of its end, or a hidden window advances late. *Needs:* VQ-1.23/VQ-1.28 (the same end-of-item
path). Small and independent once those are right.

**[done 2026-12-02] VQ-10.1 — fake-only skeleton, not a live stress suite.** `tools/console/video-stress.js` has the
inlined clipboard prelude, guard, abort-aware waits, 15-minute watchdog, isolated scenarios and bounded LIFO cleanup.
`video-stress-skeleton` exercises exceptions, abort, hanging scenario and cleanup; `/tmp` FIFO mutation fails the LIFO
assertion. Untrusted exception messages are withheld for privacy. A scenario must cooperate after asynchronous work;
the watchdog cannot cancel arbitrary promises. Existing clipboard-prelude test is the named neighbor. Parser scenarios were added in VQ-10.8, but no live
measurements exist yet; VQ-10.2 onward remain open.

**[done 2026-12-02] VQ-10.2 — fake-only report builder.** The stress skeleton reads metadata via public runtime and
video diagnostics, ranks failures, preserves every section under truncation, copies its bounded report directly and
prints bounded chunks. It accepts only authored codes and numbers; the clipboard prelude is passive to avoid copying
unrelated console text. `video-stress-report` exercises rank, fallback, size, metadata, summaries and overlapping
pastes; reversing severity in `/tmp` fails the named ranking assertion. `video-stress-skeleton` and clipboard-prelude
are neighboring checks. No real Zen report or live scenario measurement is claimed.

**[done 2026-12-02] VQ-10.4 — process sensor, fake proof only.** Baseline, per-scenario overlap and after samples
collect recursive per-type and total process counts, RSS, CPU time and actual-elapsed CPU percentages. Four snapshots
produce three deltas; unstable identities, missing counters and short scenarios do not fabricate numbers. After reads
attempt GC each time and report when unavailable. The fake sensor test covers elapsed deltas, medians, missing API,
missing counters, churn and GC; disabling GC in `/tmp` fails the named assertion. Runner and report fake tests are the
neighbor checks. **[WAITING FOR TEST RESULT]** Actual Zen field compatibility and measurements require a later live
stress run, when scenarios exist.

**VQ-10.5 — partial, halted on coverage evidence.** The read-only listener counts warnings and full-runtime-root script
errors, adds a high-severity problem for each attributed error, and counts rejection events from already-open browser
windows. It unregisters in cleanup and records only counts, never messages or source paths. Fake-only
`video-stress-console-sensor` covers filtering, counts, priority and cleanup; disabling script-error attribution in
`/tmp` fails its named assertion. Stress runner, report, process and clipboard tests are neighbors. This is NOT proof of
standalone or cross-process coverage: the report explicitly labels both limits and the row remains open.

**VQ-10.6 — partial, halted on timer ownership.** In the selected browser window the snippet counts timers created,
cleared and pending since installation, observes card attribute/text mutations and counts DOM nodes and queue browsers.
It restores wrappers without clearing anyone's timers, does not overwrite a later replacement, and disconnects observers;
`api.refreshAccounting()` attaches after a scenario creates a card. The fake accounting test covers callbacks, DOM,
mutations, restoration and conflict; keeping a fired timeout pending in `/tmp` fails the named assertion. Runner,
process, report, console-sensor and clipboard tests are neighboring checks. These window-wide counts include other
features and miss pre-existing handles; no queue leak verdict or real Zen performance claim is made. Row remains open.
The accounting test previously relied on millisecond wall-clock progression and could fail correctly when elapsed was
zero. It now advances a controlled fake clock, checks the exact 60/minute rate for two records in two seconds, and checks
that zero-duration rates are omitted. This is a test-measurement correction, not a claim about real Zen delivery.

**[done 2026-12-02] VQ-10.3 — fake-only human preamble.** Before sensors/scenarios, the snippet gives a countdown,
checks the selected tab's sound flag or a matching unpaused Video scan entry, records a code without URL/title, and
skips scenarios requiring a missing playing tab. `video-stress-preamble` tests both signals, wrong-tab skip, abort and
hands-off ordering; removing selected-tab identity in `/tmp` breaks the wrong-tab assertion. Runner and sensor tests are
neighbors. The scan is not a live playback proof. **[WAITING FOR TEST RESULT]** Verify the interaction and selected-tab
detection in Zen once stress scenarios exist.

**[done 2026-12-02] VQ-10.8 — feature-detected parser scenarios, fake-only proof.** The no-network fixture table covers
reserved YouTube modes, playlists, music, shorts, live, clips, Twitch reserved paths, credentials, ports, HTTP and
Unicode. `parser-explain`, `parser-key`, `parser-entry`, and Notes title round-trip each SKIP by name if their function
is not exposed. The actual Video seam exposes the first two only when preinstalled; `watchEntry` is not exported. The
parser test runs shipped Video functions in a fake and a fake Notes contract; changing an expected reason in `/tmp`
fails the named parser assertion. Runner, report, preamble, sensor and clipboard tests are neighbors. **[WAITING FOR TEST
RESULT]** A future Zen report may SKIP unavailable seams; it cannot establish Notes behavior without them.

**[done 2026-12-02] VQ-10.16 — fake-only verdict engine.** Explicit configured thresholds and `api.verdict` compare
finite measurements with strict boundaries; timer verdicts require verified queue ownership. The report lists the five
highest-severity problems and a full bounded problems table. `video-stress-verdict` covers every threshold, invalid data,
rank and timer attribution; changing the idle CPU limit in `/tmp` fails its boundary assertion. Parser, report, runner and
sensor tests are neighbors. Future scenarios must supply the measured values; no live Zen verdict has been established.

**[done 2026-12-02] VQ-10.17 — fake-only repeatability.** The report prints a fixed seed and every configured limit;
`api.random()` supplies a repeatable sequence for future scenarios. Aborts, watchdog stops and runner errors label the
first line INCOMPLETE and list uncompleted scenarios within the existing size cap. `video-stress-repeatability` covers
both stop paths and deterministic output; removing the incomplete label in `/tmp` fails the named assertion. Verdict,
report, runner and sensor tests are neighbors. No live Zen report is claimed.

**VQ-10.7 — halted, no matrix run.** The current timer sensor cannot attribute window-wide or pre-existing handles to
the queue, and starting a queue calls `closeWatch()` which clears the saved queue pref. The public state lacks the full
queue for safe restoration. Establish queue ownership and a tested safe restoration strategy before exercising the six
states or issuing queue-timer verdicts; no owner data or playback has been touched.

**[done 2026-12-02] VQ-10.18 — fake-only snippet contract test.** `video-stress-snippet` checks parsing, size, no chrome
network/pref writes in the current snippet, LIFO cleanup after throw/abort/watchdog, re-entry refusal, report bounds,
private fake queue canaries, named feature SKIPs and progress lines. It exercises the current feature set; future
scenarios must extend this contract. FIFO cleanup in `/tmp` fails the named LIFO assertion. Existing runner, parser,
report, sensors and clipboard tests are neighbors. No live Zen behavior is proved.

**[done 2026-12-02] VQ-10.19 — truthful partial-tool handoff.** The Video README links `docs/video-audit-checklist.md`, which
explains the current interaction, abort, timing, counts, limits, privacy and existing quick/A-B pastes without claiming
the unfinished queue stress suite. `video-stress-docs` guards both documents; removing the abort command in `/tmp` fails
its named assertion. Existing audit-documentation and snippet tests are neighbors. Update the handoff as scenarios land;
no live Zen result is claimed.

**VQ-10.1 → VQ-10.2 → VQ-10.4 / VQ-10.5 / VQ-10.6** — the stress snippet's skeleton, its report builder, then its three sensors. One
big row split into its real parts: nothing else in Phase 10 can be written before the report builder exists, and the sensors
are independent of each other once it does. Then the scenarios, in this order because each exercises the previous one's
sensor: **VQ-10.3** (the human preamble, so the owner knows what to do), **VQ-10.8** (the parser table — no network, so it cannot
fail for network reasons), **VQ-10.16** (the verdict and its thresholds — before the scenarios, or nobody knows what a pass
is), **VQ-10.17** (repeatability: seed and thresholds printed), then **VQ-10.7** (the idle matrix), **VQ-10.9** (the autoplay chain),
**VQ-10.10** (the failure paths), **VQ-10.11** (the management storm), **VQ-10.12** (the lifecycle leak loop), **VQ-10.14** (window and
focus changes), **VQ-10.13** (send-active-tab), then **VQ-10.18** (tests for the snippet itself) and **VQ-10.19** (its docs), and the
two rows that exist *because* the others measured something: **VQ-10.20** (VQ-1.8–1.24 scenarios) and **VQ-10.21**
(VQ-1.25–1.32 scenarios). **All of Phase 10 is measurement, so it also unlocks the rows that are unprovable from the tree
today** — OW-155b, VQ-1.26's ad detection, VQ-8.1's zoom question.

---

## Tier 3 — biggest effect on future code work

**[done 2026-12-02] VQ-8.2 — fake-only queue timer contract.** `video-queue-timers` tests one recurring poll while
playing, a separate one-shot sleep deadline, and cancellation of both on close; removing sleep cancellation in `/tmp` fails.
No independent countdown timer was found in the inspected queue sleep code. Real Gecko wake-ups remain unmeasured.

**VQ-8.2 — one recurring timer, none after close.** A contract test, not a feature: it is the rule every later timer row
(3.6, 5.3, 12.10, 10.12) has to obey, and it is cheap now and expensive later.

**VQ-7.4 — halted on the Notes monolith restriction.** The specified test lifts the writer and reader from the restricted
Notes monolith; without reading that source there is no verified contract for generated title/escaping assertions. An
allowed public contract or revised scope is needed; no Notes behavior is inferred.

**VQ-7.4 — a generated round-trip for titles with brackets, backslashes, pipes, emoji, newlines.** Same shape as VQ-1.2
(done) and it protects the writer/reader pair that has already broken twice.

**VQ-8.3 — extend the live check.** The console tool that notices what unit tests cannot. *After Tier 2*, or it grows twice.

**VQ-8.4 — the README's "Watch queue" section.** Written after the bug rows, because every one of them changes it; written
before the feature rows, because those are all in Tier 4 and can be documented as they land.

**VQ-12.11 — a "Video queue" section in `doctor.js`.** Once Tier 2's pure functions exist, the doctor prints their answers
instead of the owner describing a symptom.

---

## Tier 4 — user experience (small, independent, any order inside the tier)

1. **VQ-11.12** — [done 2026-12-02; proven by fake only] Clock-learned per-entry durations, known total/remaining
   estimates and partial unknown count in the Playlist header; no new timer or network. Actor ad/divergence limitations
   remain; owner Zen header checks after play, seek and reorder are pending (no titles or URLs in the report).
2. **VQ-11.4** — [done 2026-12-02; proven by fake only] ◷ copies the last observed VOD clock as a canonical
   YouTube or Twitch link; the default-on preference selects short YouTube form. Ads, live, unknown and detected
   divergence refuse. Real Zen clipboard and provider attribution remain unproven; owner clock comparison pending.
3. **VQ-11.2** — timestamp notes into a note.
4. **VQ-11.6 → a/b** — [done 2026-12-02; proven by fake only] `a)` bounded queue speed controls and header label;
   `b)` A–B marks and one in-flight seek on the existing clock. Owner Zen rate/carry and loop/cleanup checks are pending.
5. **VQ-12.10** — [done 2026-12-02; proven by fake only] Default-off hidden/minimized title-only named platform
   alert on successful item changes, including poster advances; no new timer. Zen replacement/visibility await owner check.
6. **VQ-11.7** — per-item trim.
7. **VQ-12.5** — [done 2026-12-02; proven by fake only] Default-off YouTube caption modes and exactly two validated
   managed-player keys; English/Polish follow Zentral. Provider/Zen behavior awaits an owner check.
8. **VQ-11.1** — [done 2026-12-02; proven by fake only] Default-off context menu routes eligible links/pages through
   queue add; a remembered queue blocks implicit replacement. Existing card-drop neighbor retained. Owner Zen check of
   targeting, appending and drag behavior pending.
9. **VQ-12.9** — [halted; see above] the owner's own keyboard shortcuts. It duplicates the card's keys on purpose
   (VQ-8.2's rule applies: no second timer, and one owner of a key), so it comes after **VQ-1.25** (keyboard ownership)
   or it will fight it.
10. **VQ-7.2 / VQ-7.3** — [halted; see above] the note menu's count and its label preference.
11. **VQ-12.6** — [done 2026-12-02; proven by fake only] Default-off bounded card wheel, mute icon and temporary
    level display share the existing actor, queue-settings learner and poll. Rate writes cannot race volume writes;
    playlist/control scrolling stays native. Zen wheel delivery and cross-item carry await owner verification.

---

**VQ-11.10 / VQ-11.11** — the two medium rows that belong in neither list above: pausing other media while the queue plays
(a pref, default off, one call into the media controller) and exporting the queue as `.m3u8`. Both want **VQ-11.5**'s list
shape first, because neither can export or reconcile a list that has no named form.

**VQ-11.14 owner follow-up — check unknown durations:** add a small button to the right of the playlist total/remaining
text; an explicit press should check all unknown queue-video lengths and update totals as trustworthy results arrive.
Plan source, privacy, bounded work, cancellation, queue ownership and stale replies before implementation; existing no
chrome-network, no extra player and no sleeping-tab wake rules remain. Detailed acceptance is in the open-items row.

**VQ-11.14 — full playlist duration:** owner reports the partial subtotal looks like only the first video. [label subset;
proven by fake only] Partial amounts now say known-only, all-unknown says no durations known; complete labels are unchanged.
This does not discover additional lengths. Investigate validated, already available source metadata without new network,
waking tabs or extra players; unknown items stay partial. Owner Zen label/count verification pending.

**VQ-12.12 — optional Twitch/YouTube live chat:** investigate separate popout versus another browser attached to the
queue, with the separate user-opened window as a lower-risk candidate, not an approved implementation. Validate provider
identity, login/container/privacy, costs, ownership and live Zen behavior; VQ-1.19 evidence and AUD-01 move constraints
matter. See the Phase 12 row for provider sources and acceptance checks. This does not lift the mini-player hold.

## Tier 5 — features that need an investigation before they are even rows

Each is a question with a paste or a spike attached, and worthless until the answer exists: **VQ-9.3** (can the actor
report a list index?), **VQ-11.3** (can a snapshot be drawn?), **VQ-11.8** (media keys), **VQ-11.9** (floating mini player).
**VQ-8.1** is the same shape and is in the waiting section below.

**VQ-9.1 → VQ-9.2 → VQ-12.1 / VQ-12.3** — native playlists come last in this tier on purpose: the plan calls them the
riskiest row in the file, and 9.2's "do not auto-advance inside YouTube's own list" has to be right before anything builds
on it.

---

## Waiting for test result (nothing to code; each needs the owner)

| what | why it is waiting |
| --- | --- |
| **[WAITING FOR TEST RESULT] big-embed-visibility** | does the sidebar-hide fix hold, and does the reparent interrupt playback |
| **VQ-1.19 Twitch parent** | owner probe reports advancing clock with stale no-media/failed label; investigate recovery, do not infer refusal. Offline behavior and parent cause remain unverified |
| **[WAITING FOR TEST RESULT] VQ-3.3 delayed-media action** | optional active `tests/console/video-delayed-autoplay-probe.js`: paste on a paused disposable YouTube queue in normal view, then choose Start (may play sound) or Cancel. Share copied report and whether sound played. No permission write; see row for safeguards |
| **VQ-3.4 / VQ-3.5 blocked autoplay** | owner report received: our silent play muted=yes, provider click muted=no. Big-mode probe says gesture-method=no delayed-method=yes; availability is not proof that invoking it fixes playback. Investigate scoped user-gesture play without permission mutation |
| **[WAITING FOR TEST RESULT] VQ-8.1 zoom persistence** | paste `tests/console/video-zoom-persistence-probe.js` and follow its three phases with a disposable queue; share only copied values, no URLs or titles |
| **VQ-9.3 list index** | halted: no safe supported playlist test surface or paste yet; see halted section |
| **[WAITING FOR TEST RESULT] VQ-10.15 zoom check** | a step inside the stress snippet, so it waits for Tier 2's snippet |
| **VQ-11.3 snapshot** | owner reports picture visible in one Zen capture; Notes attachment contract remains restricted and untested |
| **[WAITING FOR TEST RESULT] VQ-11.8 media controls** | owner probe received; hardware Next/Previous, OS overlay and duplicate Zen controls still need separate observations, without titles or URLs |
| **VQ-11.9** | halted by the owner's explicit mini-player hold; no spike until lifted |

---

## The counts this plan is built on

- **VQ: 95 of 144 done, 49 open — 48 uncancelled.** VQ-12.2 is cancelled by the owner but has no `[done]` marker, so every count
  that greps the markers includes it; it is not work.
- **HOW TO COUNT (learned the hard way today, twice).** `grep -c '^- \*\*VQ-'` gives the total, but
  `grep '\[done'` gives **26** where the truth is **54**: most rows carry `[done yyyy-mm-dd]` at the start of their own
  completion paragraph, not on the headline. The honest count is a block walk — a row owns every line until the next
  `- **` or heading — and `tests/todo-execution-index.test.cjs` now performs it and compares the result against these
  numbers, so a wrong count fails a test instead of being repeated in prose. (A line-based parser I wrote first also merged
  nine rows, because `- **VQ-3**` matched the `VQ-3.6` heading's split remainder.)
- Open by phase: 1 → 1, 3 → 5, 4 → 4, 5 → 1, 6 → 0, 7 → 4, 8 → 4, 9 → 3, 10 → 21, 11 → 10, 12 → 9.
- **§16: 8 whole + 3 partly** — 16.12's probe half, 16.14's items 2–3, 16.9's `L*`/`B1–B6`. 16.6 refused by the owner.
- **OW-155 / OW-156 / OW-157: all three delivered**, with OW-155's second half being the Tier 0 paste.
