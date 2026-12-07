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

## The rules this order follows

1. **Bugs before features.** A broken thing in the owner's hands outranks a new thing he has not asked for twice.
2. **A row another row depends on comes first, even if it is smaller.** The `needs:` line on each row below is the whole
   reason for this file.
3. **A `[WAITING FOR TEST RESULT]` paste comes before the work it blocks** — never after, and never "meanwhile, guess".
4. **Rows were split where one row was really two or three tasks.** A split is written `VQ-x.y → a/b/c`, never as a new id
   in `TODO_OPEN_ITEMS.md`: this file owns the split, the other file owns the requirement.
5. **Nothing that needs a live Zen run is planned as work.** Those are pastes, listed in the waiting section.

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

**VQ-1.29 — the owner's settings reset per item.** Done 2026-12-03: `setVolume`/`setRate` in the actor, one queue-level
session in the card, applied once per player. **VQ-12.6** (wheel and volume icon) is the UI on top and is still open.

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

**VQ-3.6 → VQ-3.7 — the auto-advance countdown and its pref.** 3.6 is the countdown; 3.7 is the switch that turns it off,
which by definition cannot be written first. (VQ-3.4 and VQ-3.5 are conditional on blocked autoplay still happening — **pastes
first**, in the waiting section.)

**VQ-4.4 — paused and muted originals are allowed.** Done 2026-12-03: two codes left the reason table, three conditions
left `continueHere`'s verification, the entry carries `paused`/`muted`, a paused source gets no sleep offer, and the mute
reaches the embed once per entry. **VQ-4.6 is the only half left** -- and it now has exactly the verification this row
rewrote, which is what it was waiting for.

**VQ-4.6 — pause the original once the embed is verified advancing.** Done 2026-12-03: the pause was already inside the
drift check, and the row's other half -- the reason in the notice -- is now a pure classifier over the destination's last
answer, with seven named causes and a generic fallback. **Phase 4's handoff is complete**; what remains in the phase is
the redirect rows (VQ-4.8 multi-select, VQ-4.9 the group button, VQ-4.10 the strip crash decision).

**VQ-3.8 — the background poll delay.** `pollDelay()` returns 5000 ms when the document is hidden; it must return 1000 ms
when the item is within 8 s of its end, or a hidden window advances late. *Needs:* VQ-1.23/VQ-1.28 (the same end-of-item
path). Small and independent once those are right.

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

**VQ-8.2 — one recurring timer, none after close.** A contract test, not a feature: it is the rule every later timer row
(3.6, 5.3, 12.10, 10.12) has to obey, and it is cheap now and expensive later.

**VQ-7.4 — a generated round-trip for titles with brackets, backslashes, pipes, emoji, newlines.** Same shape as VQ-1.2
(done) and it protects the writer/reader pair that has already broken twice.

**VQ-8.3 — extend the live check.** The console tool that notices what unit tests cannot. *After Tier 2*, or it grows twice.

**VQ-8.4 — the README's "Watch queue" section.** Written after the bug rows, because every one of them changes it; written
before the feature rows, because those are all in Tier 4 and can be documented as they land.

**VQ-12.11 — a "Video queue" section in `doctor.js`.** Once Tier 2's pure functions exist, the doctor prints their answers
instead of the owner describing a symptom.

---

## Tier 4 — user experience (small, independent, any order inside the tier)

1. **VQ-11.12** — total and remaining time in the list header. Reads durations the queue already learns.
2. **VQ-11.4** — copy link at the current time.
3. **VQ-11.2** — timestamp notes into a note.
4. **VQ-11.6** — speed control, remembered per queue.
5. **VQ-12.10** — the track-change toast when the window is hidden.
6. **VQ-11.7** — per-item trim.
7. **VQ-12.5** — captions. The one row here with a real dependency: it extends the managed player's allow-list.
8. **VQ-11.1** — add from anywhere, the context menus.
9. **VQ-12.9** — the owner's own keyboard shortcuts. It duplicates the card's keys on purpose (VQ-8.2's rule applies: no
   second timer, and one owner of a key), so it comes after **VQ-1.25** (keyboard ownership) or it will fight it.
10. **VQ-7.2 / VQ-7.3** — the note menu's count and its label preference. Small, and they finish Phase 7.

---

**VQ-11.10 / VQ-11.11** — the two medium rows that belong in neither list above: pausing other media while the queue plays
(a pref, default off, one call into the media controller) and exporting the queue as `.m3u8`. Both want **VQ-11.5**'s list
shape first, because neither can export or reconcile a list that has no named form.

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
| **[WAITING FOR TEST RESULT] VQ-1.19 Twitch parent** | does a Twitch link play in the embed at all |
| **[WAITING FOR TEST RESULT] VQ-3.4 / VQ-3.5 blocked autoplay** | only if blocked autoplay still happens after the existing chain |
| **[WAITING FOR TEST RESULT] VQ-8.1 zoom persistence** | whether `ZoomManager` on the embed is stored per site |
| **[WAITING FOR TEST RESULT] VQ-9.3 list index** | whether the actor can report where YouTube's own list is |
| **[WAITING FOR TEST RESULT] VQ-10.15 zoom check** | a step inside the stress snippet, so it waits for Tier 2's snippet |
| **VQ-11.3 / VQ-11.8 / VQ-11.9** | investigations, not pastes — each needs a spike in a live build before a row can be written |

---

## The counts this plan is built on

- **VQ: 73 of 139 done, 66 open — 65 real.** VQ-12.2 is cancelled by the owner but has no `[done]` marker, so every count
  that greps the markers includes it; it is not work.
- **HOW TO COUNT (learned the hard way today, twice).** `grep -c '^- \*\*VQ-'` gives the total, but
  `grep '\[done'` gives **26** where the truth is **54**: most rows carry `[done yyyy-mm-dd]` at the start of their own
  completion paragraph, not on the headline. The honest count is a block walk — a row owns every line until the next
  `- **` or heading — and `tests/todo-execution-index.test.cjs` now performs it and compares the result against these
  numbers, so a wrong count fails a test instead of being repeated in prose. (A line-based parser I wrote first also merged
  nine rows, because `- **VQ-3**` matched the `VQ-3.6` heading's split remainder.)
- Open by phase: 1 → 1, 3 → 5, 4 → 4, 5 → 1, 6 → 0, 7 → 4, 8 → 4, 9 → 3, 10 → 21, 11 → 13, 12 → 11.
- **§16: 8 whole + 3 partly** — 16.12's probe half, 16.14's items 2–3, 16.9's `L*`/`B1–B6`. 16.6 refused by the owner.
- **OW-155 / OW-156 / OW-157: all three delivered**, with OW-155's second half being the Tier 0 paste.
