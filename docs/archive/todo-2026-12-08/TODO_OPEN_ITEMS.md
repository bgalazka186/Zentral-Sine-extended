# Open items: the working to-do list (rewritten 2026-11-30)

`TODO_notes_roadmap.md` is finished (owner, 2026-11-29). This file is the list the owner and the assistant work from.
Done items are deleted from here, not ticked. Tags: **[ME]** the assistant can do it alone, **[OWNER]** needs the owner in
real Zen, **[DECIDE]** a choice the owner must make first. Each block lists its steps in the order to do them.
Section 8 collects every question; section 9 has the assistant's own proposals.

## At the top: the fullscreen CPU report (owner, 2026-12-05, newest)

**Owner's report, verbatim in substance:** opened a video in the embedded player, turned **audio only** on, got the
cloned video preview; in big picture the performance was **fine**. Then pressed `f` (or the fullscreen button) and Task
Manager reported **2x CPU**. It went back down when fullscreen was left. The big picture before fullscreen was already
at its maximum size.

**Why this is at the top:** it is a fresh measurement from a build the owner is testing, it is a doubling of a measured
number rather than an impression, and it may be the same "two pictures at once" fault OW-154 was about — fullscreen is a
fourth surface (sidebar, big card, fullscreen, and the cloned preview) and the audio-only mode deliberately keeps TWO
surfaces alive (the embed for the clock and sound, the clone for the picture). A fullscreen transition can resize the
one picture that is supposed to stay hidden.

**What to do, in order (no guessing: the first step is a measurement, not a patch):**
1. Reproduce and identify WHICH surface the CPU is in. `tools/console/` has a probe harness; the report must name the
   live `<browser>` count, which one is attached, whether the clone is rendering while the embed is fullscreen, and the
   CPU figure before / during / after fullscreen. One paste, generated report copied to the clipboard automatically.
2. Only then choose the fix from what the probe shows: (a) the clone keeps capturing at full size behind fullscreen →
   stop the capture while fullscreen is active; (b) the embed is resized to fullscreen while the clone also renders the
   same frames → hide the clone in fullscreen, as audio-only already hides the embed; (c) a second lease was created →
   that is OW-154's rule again, one slot.
3. `f` and the card's own fullscreen button must take the SAME path. If they do not, that is the bug even before the CPU
   question: two entry points into fullscreen is how a transition escapes the "one picture" rule.

Do not claim a fix here without the probe's number. This entry is not "done" until the owner re-measures.

**Reading done (2026-12-05), and the one fact that matters:** the card has **no fullscreen of its own** — `ZentralVideoPreview.uc.js`
has no `requestFullscreen`, no `setFullScreen`, no `mozRequestFullScreen`; `data-enlarged-fullscreen` exists only in the
standalone build. **CORRECTION 2026-12-06:** the second half was right, the first half was wrong and is corrected here so
no fix is built on it — `additional/video/controllers/ZentralVideoEnlarge.js:196-227` has had its **own** fullscreen all
along (`window.fullScreen = true/false` + `data-enlarged-fullscreen` on the preview box, `ownedFullscreen` remembering
who set it, `ZentralVideoPreview.css:628` for its geometry), and VQ-3b.3 has now given the big queue card a door into that
same path. So the owner's `f` may well have been the card's own button, and the "two fullscreen entry points" risk was
real and is now closed: one state machine, two surfaces asking it. The report is still not "done" — the measurement is
VQ-3b.4's paste (probe `2026-12-06.5`). So `f` and "the fullscreen button" are **YouTube's own**, inside the embed. In audio only the queue hides
its own picture and hands the picture to the cloned preview, while the embed keeps playing (it owns the clock and the
sound). That means **two decode paths are alive at once by design**, and `f` makes YouTube switch to its largest video
variant inside the embed — so the small hidden embed that was decoding a cheap stream starts decoding a 1080p one, on
top of the clone. That is a plausible doubling, and it is verifiable rather than assumed: the probe reports the clone's
own `videoWidth`/`videoHeight` and whether it is paused, next to the process-tree CPU.

**The probe is ready: `tools/console/fullscreen-cost.js`** (tested: `tests/console-fullscreen-cost.test.cjs`, 8 passes;
it opens no tab, writes no pref, copies its report). Copy the whole file into the Browser Console once, then:
`await fullscreenCost("big")` → press `f` → `await fullscreenCost("fullscreen")` → leave fullscreen →
`await fullscreenCost("after")`. The last report is on the clipboard.
What decides the fix:
- `browsers: 2` or `visible: two names` at any phase → this is OW-154 again (two pictures), not a fullscreen cost.
- `cloneSize` keeps growing between `big` and `fullscreen` → the clone follows the window; it must not.
- CPU up in `fullscreen` and `cloneSize` unchanged → the cost is the embed's own resolution switch, and the answer is to
  cap or freeze the hidden embed while audio only is on, not to touch the clone.

### 15G. Third run (2026-12-06, `2026-12-06.1`): three phases, all labelled `big`, and the probe was reading the wrong element

The owner ran `fullscreenCost('big')` three times and got three clean reports. What they say:

| run | median CPU | median MiB | `cardBig` | everything else |
| :-- | --: | --: | :-- | :-- |
| 1 | **25.69 %** | 2568.9 | false, every sample | `browsers: 2`, one visible name, audio-only on, `cloneSize: null`, no document fullscreen, `enlargedOn` did not exist yet |
| 2 | **25.69 %** | 2568.9 | false, every sample | identical |
| 3 | **25.69 %** | 2568.9 | false, every sample | identical |

**What is real:** CPU is stable at 25.7 % (samples 23.3–37.5) and memory at 2.5 GB in this window state, and the two
runs are the same to the third decimal, so the measurement is repeatable. **What is not usable:** all three describe
the *same* state, and it is not the one the phase name claims.

**Why `cardBig` was false, from source and not from a guess:** `data-enlarged` is set on TWO different elements.
`ZentralVideoEnlarge.js:410` sets it on the **preview box** (`window.__zentralVideoLoader.create("video/enlarge")`,
created by `ZentralVideoSidebar.js:108`); the **queue card** carries its own `data-enlarged` for the big-picture view.
The probe read only the queue card (`document.getElementById('zentral-video-watch-queue')`), so a perfectly open
enlarged preview reported `cardBig: false` — which is also what the previous build reported. **That label, not the
owner's clicking, is the reason the run cannot be compared.** The probe now reads both, reports `enlargedOn:
preview|queue|preview+queue|none` and the preview's own box, and every report carries a **verdict** that refuses itself:
`REFUSED (measured, not usable): no picture is enlarged…` for a `big` phase with nothing enlarged, `REFUSED` for a
`fullscreen` phase that was fullscreen in fewer than all samples, `REFUSED` for an `after` phase that was still
fullscreen. Version `2026-12-06.3`; three new tests replay the one-line paste against a fake window
(`tests/helpers/console-probe-harness.cjs`), and the element-choice bug fails that test when it is re-introduced.

**A second finding, from the same paste, that is NOT explained yet:** `preview.fallbackReason` reads
`Klonowanie natywne · ramka: Error: presentation: Receiver disconnected`. That string is produced by
`ZentralVideoRendering.js:447` when the `Health` answer never arrives during the 3 s presentation window — a **failed
attach**, not a slow one. The same report says `mode: "native"` and `picture: true`, and
`previewTransitionReason` is cleared by `resetRendering()` on every re-attach, so the text survives only until the next
retry. Either the preview is in a retry loop (which would be a cost of its own) or the attach succeeded once and the
health query failed once (harmless but must not be counted as a success). The next probe records, per sample,
`preview.fallbackReason` plus the retry counters that already exist in `ZentralVideoPreview.diagnostics()`
(`metrics.failures`, the per-method states) — two fields, no new machinery. Until that run, nothing here claims the
fullscreen cost is caused by the native clone.

**Not claimed:** that the 2× is the clone, the embed, or fullscreen at all. The two usable comparisons are still open,
and both need the same one paste: (a) big card open, audio only — `big` vs `fullscreen` vs `after`, now with
`enlargedOn: preview` in all three phases so the state is provable; (b) the same three phases with **audio-only off**,
which separates "the clone is alive" from "fullscreen happened".

### 15F. THE ANSWER, from the owner's own numbers (2026-12-05, `tools/console/fullscreen-cost.min.js`, cleaned-up build)

The owner ran all three phases; the third run's `{big, fullscreen, after}` object is the measurement this entry was
waiting for. **Fullscreen doubles the CPU. Fullscreen does not touch one Zentral attribute.**

| phase | median CPU | median MiB | median FPS | max frame gap | the four surfaces |
| :-- | --: | --: | --: | --: | :-- |
| `big` | **38.97 %** | 3781.9 | 179.8 | 27.9 ms | lease `queue`, audio-only **on**, `browsers: 2`, visible `zentral-video-preview-player`, `cardBig: false`, `cardFullscreen: false`, `previewExpanded: false`, document fullscreen **false**, `cloneSize: null` |
| `fullscreen` | **153.45 %** | 3859.6 | 162.3 | 23.8 ms | identical, except `documentFullScreen: true` |
| `after` | **42.34 %** | 3826.1 | 179.3 | 19.8 ms | identical to `big` again |

**What that proves, and only that:**

1. The jump is **+114.5 points, ×3.94**, and it is in **every one of the six samples** (149.3–158.1 %), not an outlier.
2. It is **not** OW-154 and not a second surface: `browsers` stays 2, `visibleBrowsers` stays one name, and no Zentral
   attribute changes on any sample of any phase. The probe watched exactly what the owner described (audio-only card)
   and the card is **idle** in both states — because it is collapsed to the sidebar, where `data-enlarged` is false.
3. RSS **+78 MB** and FPS **−17.5** with the same 2 processes, so the extra work is one existing renderer doing more,
   not a new process or a new surface.
4. `cardBig: false` in the `big` phase is a **fact about the run, not a bug**: the probe reports surface state, and the
   owner's card was not in big-picture mode during it. So the `big` number is the **sidebar/queue** baseline, *not* the
   "big picture is fine" state the owner described. The comparison that answers his report directly (big-card vs
   big-card-fullscreen, clone present) is the run below.

**What is left, and it is one paste:** the same three phases, called **without `await`** (the four install lines in the
owner's paste are from the previous build), with the **big card opened first** and `cloneSize` expected non-null. The
probe now also records, per sample, whether the document is visible, the preview's own reported mode/health, and the
media element's decoded frame size and paused state — so the run says *which* picture is decoding large.

**The two candidates, both still on the table and both fixable in this repo:**

- **V1 — the document is genuinely fullscreen, i.e. one renderer is now presenting 1920×1080 every frame.** Fix:
  never let fullscreen outlive the moment it is needed, and never give it a picture that is meant to stay hidden.
- **V2 — fullscreen enables a second, hidden decoder.** This is the shape AGENTS.md already records for
  the video actor: the same picker ran in both panes, and the fix was "frame is the authority" (only the visible frame
  hosts a decoder). Under fullscreen the card and the preview may again both satisfy the "is this visible" test.

**Next task (one, then measure):** `tools/console/fullscreen-cost.js` → `2026-12-06.1`, recording the preview's own
`health()`/mode and the media element's `videoWidth×videoHeight`/`paused` per sample (so V1 and V2 are told apart from
the paste alone), plus the instruction line telling the owner to open the big card first. Then the owner's rerun
decides; no code that claims a fix until then. This entry stays at the top until its numbers land.

## Audit 2026-12-07 — the AUD rows (order in `TODO_EXECUTION_INDEX.md` Tier −1)

The full findings were written by an external audit and are kept in the index's Tier −1 section in the form the next
assistant works from; these rows are the pointers the index promises, one per id. **A test that is green before the fix
means the finding is wrong: mark it `[REJECTED: why]` here and do not implement it** (the audit's own rule 8).

- **[done 2026-12-07] AUD-13** [ME] A fake that can destroy a browser: `tests/helpers/fake-browser-subtree.cjs` models "a
  non-atomic move of a subtree holding a `<browser>` kills it" and "an open popover closes on removal", registered in
  `fake-vs-real.test.cjs` §6 (the helper is run, not just grepped). It went first because AUD-01, 02, 04 and 12 cannot prove
  anything without it. *Unproven:* Gecko's own behaviour -- live-probe row "move survival".
- **[done 2026-12-07] AUD-01** [BUG, ME] One `moveCardKeepingPlayer()` for both directions; a live player is never inserted
  destructively (the press is refused and reported), a poster card still travels cheaply; notice + `watchFailed`. 8 checks in
  `tests/video-big-exit-keeps-player.test.cjs`; live row "the player survives ⛶ and ⇤" in the console paste.
  *[WAITING FOR TEST RESULT]* on Gecko. Original finding: leaving Big re-inserted the card with `insertBefore`, destroying the playing `<browser>`; entering Big
  is atomic. One `moveCardKeepingPlayer` for both directions, and no destructive fallback while a lease is live.
- **[done 2026-12-07] AUD-02** [BUG, ME] Adopt first, then top layer (and return, then drop the layer on the way out);
  `queueBigNormalize` asks `:popover-open` and restores a popover closed by a move; a card in the host but not in the top
  layer is reported once. 4 checks in `video-big-top-layer-order.test.cjs`. *[WAITING FOR TEST RESULT]* on Gecko (the
  "top layer truth" row of the live paste).
- **[done 2026-12-07] AUD-04** [BUG, ME] A failed adoption returns `false`, undoes the attributes, keeps the playlist open
  and says why once; `queueBigAdopt()` answers "the card is in the host", so a second press is not a failure. 4 checks in
  `video-big-adopt-failure.test.cjs`.
- **AUD-03** [REJECTED: the claimed Big clone path is unreachable] `setQueueBig` calls `enterBigPreview` only without
  `watchBrowser`, but `queueVideoSource` requires it. Fake control-flow proof and the seeded, intentionally red diagnostic
  are documented in the execution index. Gecko rendering and other preview paths remain unproven.
- **[done 2026-12-02] AUD-16** Preview receiver and enlarge path use the shared atomic-move helper; fake-only proof.
  **[WAITING FOR TEST RESULT]** Paste `tests/console/preview-atomic-move.js` with the live preview enlarged, once with
  the sidebar open and once hidden, and report whether the picture plays in both states. Gecko survival is unproven.
- **AUD-12** [WAITING: Notes monolith excluded by standing instruction] Permitted trees inventoried and sidebar preview
  remount routed through the shared helper; see the index for call-by-call classification, fake-only proof and Gecko paste.
  The Notes monolith remains unswept, and the conservative inventory guard cannot inspect dynamic property calls.
- **AUD-05** [REJECTED: direct-parent-only observation misses ancestor removal] The performance concern is still unmeasured;
  the proposed replacement cannot preserve the forgotten-lease safety net. See the index and the fake delivery test.
- **AUD-06** [WAITING FOR TEST RESULT] Existing subtree observer filters irrelevant records before scheduling; safe
  removal/rebuild coverage and actual cost remain unresolved. Paste `tests/console/video-mount-observer-probe.js` while
  idle, wait 60 seconds and share its proxy delivery count; see the index for its limitations.
- **[done 2026-12-02] AUD-07** Site header mutation batches are deduplicated and repeat decoration avoids unchanged writes;
  proven by fake only. **[WAITING FOR TEST RESULT]** Paste `tests/console/video-site-header-batch.js`, wake or restore
  grouped tabs during its 30-second sample, and share the proxy batch report.
- **AUD-08** [WAITING FOR TEST RESULT; single scheduler remains open] Source-less visibility and caption timers are gated;
  discovery still runs to avoid silently missing media. Paste `tests/console/video-idle-timer-probe.js` for 60 seconds
  with no video selected and share its counter output. See index for the fake-only proof and remaining work.
- **[done 2026-12-02] AUD-09** One queue clock read per tick; undecided autoplay re-arms within 400 ms. Proven by fake
  only; **[WAITING FOR TEST RESULT]** autoplay and next-item behavior in Zen remain unverified. Neighbor end-of-item,
  autoplay and queue timer tests pass; see index. The legacy live test can clear the remembered queue; poster protection
  is fake-tested only. Do not run it in an owner profile. Restrict it to a disposable Zen profile with no queue data to keep.
  Follow-up: a previous actor reply could clear the single-flight flag for a newer read after player replacement or
  transport reattachment. `refreshQueueClock` now ties completion to its request token and player lease; stale resolves
  and rejects cannot unlock a newer query or report a failure against it. `video-poll-stale-reply` proves the branches
  with fake deferred promises; a follow-up checks the document global as well as lease and browser, so navigation within
  the same browser cannot apply an old document's reply or refusal. Gecko timing remains unverified. The old `live-video-test.js` can still
  clear the remembered copy (VQ-8.3); poster protection is fake-tested only, so use a disposable Zen profile instead of an owner profile.
- **[done 2026-12-02] AUD-10** Scoped move, lease and top-layer catch reporting; fake-only cleanup, fallback and
  counting proofs. **[WAITING FOR TEST RESULT]** Paste `tests/console/preview-atomic-move.js` with enlarged preview,
  sidebar open then hidden, and report output and whether playback advances. Notes monolith remains excluded; see index.
- **AUD-11** [WAITING FOR TEST RESULT] With a queue video playing, paste `tests/console/player-liveness-probe.js` in the
  Browser Console and share its six field values and whether playback advances; omit private page details. No liveness
  implementation has been changed before that result. Fake-only probe test and neighboring tests are in the index.
- **[done 2026-12-02] AUD-14** Existing checklist has the Big exit and advancing clock check; Watch queue describes
  atomic-or-refuse, poster fallback and the rejected `surfaceOwner` proposal. Fake tests do not establish Gecko survival.
- **[done 2026-12-02] AUD-15** No refactor: five one-controller extraction rows with single-owned state, unchanged
  function bodies, green tests and named neighboring surfaces are in the index. Live-data blockers stay halted.

## Next up: OW-154, one video slot (first in execution order)

Owner report after 3.5.1, four blocking regressions plus four new requests. All of it is one problem: **two players are on
screen at once** — the remote embed `<browser>` and the cloned/captured picture — and every control, overlay and poster is
painted *below* the browser, so nothing of ours can win a click or a pixel. Fix by giving the queue **one slot with two
renderers, never both visible**. Nothing HTML can be drawn over a remote `<browser>`; controls live in their own row.

### Owner decisions taken (2026-12-02, binding; do not re-ask)
- **Surface:** one slot, two renderers. Embed is the interactive player; "clean picture" is the same slot with
  `controls=0&modestbranding=1&rel=0&disablekb=1&iv_load_policy=3` (no cloning needed for it). Cloning stays the
  existing preview path.
- **The embed was clickable all along.** The real fault at 175 px width was YouTube's *own* header, title and share
  overlays covering the play button, so the clean surface is now the **default** and YouTube's full UI is the opt-in
  mode (icon `⚙`), which enlarges the card first so its gear menu is usable. Re-opening the surface reuses the one
  lease, at the current position.
- **Controls:** one compact icon row **below** the slot, `title` tooltips only; never text labels, never over the picture.
- **Skip:** hover-only edge arrows (‹ ›), invisible when there is no hover; they must not obstruct the video.
- **Space:** Zentral owns Space for the whole card and stops it before the embed, so it can never double-toggle.
- **YouTube's own Next:** allow it, then show a "not the current queue item" notice with one-click resync.
- **Quality:** use YouTube's own gear menu, but size the player slot so the menu is usable; read the level for a status line.
- **Audio only:** a mode that hides the picture too, so the queue can play sound with nothing rendered.

### 1. Sidebar controls back to small icons (fixes "too much text, huge buttons")
- Delete `details.zvp-tools`, `.zvp-tools-grid`, `data-zvp-label`, `_toolLayout` and `arrangeControls()`'s grid branch
  (`ZentralVideoSidebar.js` ~490–556, ~813–834). One bar, icon buttons, `title` hover text.
- Stop moving ±10 s onto `deps.picture`; keep them in the bar next to play/pause.
- CSS: remove `.zvp-tools*` and `::after{content:attr(data-zvp-label)}` (~`ZentralVideoPreview.css` 1070–1099),
  keep `--zl-video-button-size` square icons.
- Test: assert no `data-zvp-label`/`zvp-tools` survives and every sidebar button carries a non-empty `title`.

### 2. One bounded height (fixes "stack far too tall")
- The queue card keeps a fixed picture slot (16:9, clamped to the sidebar width/height budget), and everything else
  (icon row, title, playlist) is one line each; the playlist list scrolls, it does not grow the card.
- Any state with a revealed playlist must keep the same outer height as the playing state (assert on computed style in the
  fake-DOM test and live via `getBoundingClientRect`).

### 3. Poster before play, click starts the video (fixes "clicking it does not start")
- `playWatch` shows the poster + one big Play target in the slot **before** any navigation; the browser is created on that
  click (or on an explicit autoplay after the owner's first gesture in the session).
- Poster: title, position (`2 / 7`), and the reason if the last attempt failed. Click → `ZentralMediaPlayer.open`.
- Clicking the poster while a player is loaded = play/pause, not a second player.

### 4. Hide video / Big picture actually work (fixes "they do nothing")
- `setVideoHidden` and big-picture act on the **slot**, not siblings: hide/clip the browser layer with a style on the
  wrapper (never remove the node — the media player releases its lease when `isConnected` goes false).
- Hide video = collapse the slot to a thin bar (audio still plays). Big picture = the enlarged/popover surface with the
  same slot; both must be reachable while the embed is playing.

### 4b. No word where an icon fits (owner, 2026-12-02)
- Playlist panel: `≡` toggle, icon transport/reorder row (`⏮ ▶ ⏭ ↕ ↑ ↓ ✓ ⇄ ⛶ ✕`), all with hover titles;
  the panel's own name is gone (it repeated itself) and the position is the only text left.
- Watch card: head is title + position, each shown once; the row keeps `⏮ ▶ ⏭ ✕ ☾ ⚙ ♪ ⛶`, the reorder row
  `↕ ↑ ↓ ✓ ⇄`, the resync `↺`. No second **Back to sidebar** button: the row's `⛶` becomes `⇤` in the big view.
- Words survive only where they carry information (the count, the position) or where a native control demands
  one (the `<details>` "Playlist" disclosure). `tests/video-one-slot.test.cjs` now fails if a playlist button is
  created from a word.

### 5. One progress bar for the embed
- The frame script already loaded in the embed (`Zentral:QueueVideoEnded`) becomes the transport channel:
  `{time,duration,paused,rate,quality,title}` every second and on seek/pause; parent renders the seek bar from it.
- Seek writes `currentTime` back through the same channel. No second player, no polling of tabs.

### 6. Hover edge arrows, audio-only mode, notices
- Edge arrows: `opacity:0` unless `:hover`/`:focus-visible` on the slot, ±10 s, they never cover the middle.
- Audio-only: slot collapses, sound continues, one icon to bring the picture back.
- YouTube Next detection: compare the frame's current video id with the queue entry; if they differ show
  "Playing a different video" + **Back to queue item** (reload) — no silent queue mutation.

### 6b. Owner round 2 (2026-12-02): five more defects, all reproduced in the source
1. **No ±10 s on a cloned video.** My own regression: `arrangeControls()` stopped moving the two skip
   buttons onto the picture, but the CSS that makes them visible only styles `picture > button`, and the
   global rule sets every `.zentral-video-preview-skip` to `opacity:0`. Owner decision: thin **edge strips**
   on the clone picture, arrow + `−10 s`/`+10 s` on hover only, always visible in the big view.
2. **A clone and an embed visible at once.** `syncPlayer()` reacts only to the managed lease, so a preview
   clone that was live when the queue started is never stopped. Rule: one surface at a time — the queue
   holding the lease stops the preview receiver; the preview holding it hides the queue browser.
3. **"Create playlist, close, click again" does nothing.** `playSiteGroup()` returns a refusal and
   **writes it into the button's own title**, so the button never shows its real label again; it also
   refuses when *its own* queue exists. Fix: refuse only for a foreign lease, restore the title, and a
   second press on the group header replaces the list and shows the poster.
4. **Button positions cramped.** 26 px squares in a 175 px column. Fix: two icon rows with 30 px targets
   (primary transport + big/close on the first, the rest on the second) and wrap only as a last resort.
5. **Big queue view limited vs. the normal one.** Owner decision (*try the clone, fall back to the embed*):
   the big view attaches the queue's own video as the preview source and opens the **enlarged preview**
   (`openEnlarged`), which already carries seek, ±10 s, framing, captions, resize handles, fullscreen and
   Escape. If the clone cannot attach, it falls back to today's fixed-position big card.

### 7. Verification (nothing is claimed without this)
- Fake-DOM tests for 1–6 (no text labels, bounded height, poster→open on click, hide/big reachable, seek round-trip,
  Next notice + resync, audio-only keeps the lease).
- `tests/console/live-video-test.js` gains sections for: poster-then-play, hide/big while playing, seek round-trip,
  audio-only, Next notice, and keeps the performance row.
- Rebuild `build-standalone`, `build-hardcore-css`, `build-z-map`; then `tests-baseline` must stay 382/382.
- Owner live run is the only proof of audibility, fullscreen and the real YouTube menu.

---------------------------------------------------------------------------------------------------------------------------
## Next up after that: one lightweight watch queue

Goal: watch a video without running its full site or waking the other tabs. “Group” here means **the YouTube normal-tabs section created by oom333’s external Tab Groups 1.6**, not an arbitrary Zen folder. These slices bring §§2.1–2.3 together. Verify each before starting the next.

### Combined owner run (implementation and console tools are on the branch)

1. **Playback and visibility [OWNER].** Open **Watch queue demo** in Read/Split (the optional handoff check runs in paste 2 below). Confirm opening, leaving and returning keeps one player. Scroll it partially and fully out of view, then close/reopen Notes. When you can hear it, confirm Video still lists it. After **Unload video**, confirm silence. Automated DOM checks cannot establish audibility.
2. **Groups [OWNER].** Use **Play YouTube group** on a group containing sleeping YouTube tabs and a non-video URL. Confirm order, no wakeups, Next/Previous, and automatic advance at the end of a VOD. Expand **Playlist** to jump, reorder the current queue, shuffle the upcoming items or mark watched. Reordering must not reload the active player; nothing should remove or reorder tabs in the source group.
3. **Game Mode [OWNER].** Enter and exit with a playing video; repeat with an unloaded queue. The playing source stays available in Video, the idle queue stays idle, and controls keep working while periodic discovery is suspended.
4. **Resource acceptance [OWNER, after functional checks].** The legacy live test is unsafe for an owner profile: poster protection is fake-tested only, and it can clear the remembered queue preference. Its performance row is available only in a disposable Zen profile with no queue data to keep. The two-paste runbook in `additional/video/README.md` describes `live-check.js` for UI and window state, then `video-ab.js` for the automated idle, site/embed, embed/site and unloaded sequence. Exclude blocked, paused or different-quality runs. Keep §1.11 (Task Manager discrepancy) separate. Do not claim savings from DOM counts.

   The same run covers the big-video UI: **Playlist** in the enlarged Video card, **Big queue view** with its own **Back to sidebar**, and the `zent` console filter showing this feature's failures.

**Other related work:** Keep §4.2–4.4 together as one Little Zen validation pass (capture → JS gate → CSS check). Combine §1.5 experiments with the §1.6 performance probe so a change is judged against the same baseline. Keep unrelated Notes export and translation work separate. After the queue, resume the remaining performance, compatibility, Notes and translation items.

---------------------------------------------------------------------------------------------------------------------------
## Read this first: the order the open work is done in

`TODO_EXECUTION_INDEX.md` holds the execution order for everything still open in this file — bugs first, then the rows
others depend on, then the rows that protect future work, then user experience, with every blocked row naming what
unblocks it and every `[WAITING FOR TEST RESULT]` paste kept out of the plan. **The rows below are unchanged and keep their
ids**; that file is an index over them, not a replacement. Its counts are checked against this file by
`tests/todo-execution-index.test.cjs`.

## Next up: VQ, video queue: embedded video and playlist hardening (owner request 2026-12-05)

**Current status note:** the following status sentence is historical. Many rows now have completion markers or partial
results; consult the reconciled execution index and each row rather than treating the whole section as unimplemented.

**Status: nothing in this section is implemented.** It is a plan, written by the owner, kept verbatim in order and with
his ids. Each task is one commit; each logic-bearing function gets a red unit test first. Nothing here replaces an
existing item: where this tree already covers a task, the task says "see also".

**Binding rules for whoever implements these later (copied from the owner's plan; they override habits, not the tree):**
- Read `AGENTS.md` first. When BUILD changes, edit `additional/video/build.json` and run
  `node tools/sync-video-build.cjs`. Version bumps and standalone rebuilds follow `AGENTS.md`. End every chunk with
  `node tools/check-settings-consistency.cjs` ("catalog checks passed").
- One slot, one player. Never two pictures. Never remove the browser node while a lease is live.
- Controls are small icon buttons with a hover `title`. No text labels where an icon fits.
- No new interval timers. The one self-rescheduling clock read stays the only recurring timer. One-shot `setTimeout`s
  (sleep timer, advance countdown) must be cancelled when the queue closes.
- No network request from browser chrome. Only the allow-listed embed hosts load, and only on a click or an explicit
  queue start. Allow-list only: `youtube.com`, `youtu.be`, `youtube-nocookie.com`, `twitch.tv`.
- Watch positions are never written to disk. A queue is written to disk only by an opt-in pref (VQ-6.13).
- Every new pref: add to `settings.json`, preference defaults (off unless stated), `pl.json` (Polish), README.
- Every new function with logic gets a unit test first (red, then green). Standalone Notes and Video cannot import each
  other. Shared logic is duplicated and a contract test asserts both copies give the same answers.
- Work one task at a time, strictly in order. Read the code around a change before editing it.

Tags: **[ME]** = doable from the tree alone; **[OWNER-PASTE]** = needs one Browser Console paste, and the report is
copied to the clipboard automatically (every paste in `tools/console/` now does that: `tools/console/_auto-clipboard.js`,
inlined, `tests/console-clipboard-prelude.test.cjs`). There are **no** "check in real Zen" items here: the owner tests
finished work and reports bugs himself.

### OW-155/156/157 — the three the owner reported on 2026-12-02 (top of the queue)

Owner report, verbatim: the queue's embedded video in big-picture mode **still disappears when the sidebar gets hidden**
(and the preview behaves correctly in that respect); the big-picture window is **laggy when dragged and glitches the tab
underneath, it blinks**; and **the active playlist should be remembered after a restart**. These three come before every
VQ task below and before any restructure work.

- **OW-155** [OWNER 2026-12-02] [BUG, ME] **Big-picture embed vanishes when the sidebar hides.**
  **[done 2026-12-02, from the owner's paste]** The paste settled it, and it was not what the inspector suggested. The
  card was in the top layer and still hidden:
  `card 755,333 1162×795 · visibility:hidden`, the same `visibility:hidden` on **every ancestor** down from
  `#navigator-toolbox`, with `RESULT: parent=hbox#TabsToolbar-customization-target · popover=true`. That is the whole
  diagnosis: **`visibility` is an inherited property, and entering the top layer changes how an element PAINTS, never
  what it INHERITS.** A popover that is a DOM child of a hidden subtree computes hidden itself and paints nothing,
  however high it sits. Two defects, one cause each:
  1. **Adoption was skipped for exactly the case that needed it.** `queueBigAdopt()` returned early when the card was
     already a popover — "the top layer is enough there" — so a card that really did enter the top layer while still
     living inside Zen's compact sidebar stayed inside it. The preview never hit this because it does an atomic
     `moveBefore` **before** `showPopover()`, and `controllers/README.md` already says why: *"`display:none` ancestors
     require atomic whole-card placement at the document root."* The only question adoption may ask is the card's
     **parent**; `queueBigCarriesPopover()` is deleted (it had no other caller).
  2. **The card had no `visibility` rule of its own.** The preview has carried
     `#zentral-video-preview#zentral-video-preview[data-enlarged] { … visibility: visible !important; … }` all along; the
     queue card had no equivalent, so it inherited whatever its ancestors said. It now has the same declaration for
     `[data-enlarged]` and `[data-enlarged-fullscreen]`, with the doubled id for the same reason the preview uses it — it
     must outrank Zen's own sidebar rules. A descendant CAN override an inherited `visibility`; that is precisely the
     difference between the two surfaces the owner kept reporting.
  Both halves are red-tested: `tests/video-big-adopt-popover.test.cjs` (5 passes — popover-and-inside is still adopted,
  the way back restores the exact place, a refusable `showPopover` is covered, and the source assertion keeps
  `queueBigCarriesPopover` from coming back) and `tests/video-big-visible-when-sidebar-hides.test.cjs` (4 passes, on the
  CSS, because the fix IS the CSS). One older test encoded the false premise verbatim — *"a card already in the top layer
  is not moved: the top layer is not clipped by a parent"* — and was corrected rather than loosened:
  `tests/video-big-view-top-layer.test.cjs` now asserts the card leaves the sidebar subtree. **Still open, honestly:**
  whether the *reparent* interrupts a playing embed in a real session is not provable from the tree (plain `appendChild`
  destroys a `<browser>`'s browsing context unless the atomic path is taken; the card's own `<browser>` has no
  `connectedMoveCallback`, so the atomic path cannot be used for it). Nothing here claims otherwise — if the picture
  blinks on entering Big while playing, that is the next row, not this one.
- **OW-158** [OWNER 2026-12-02] [BUG, ME] **The big-picture embed cannot play the entry it should, and stops working after
  it is closed.** Owner's words: "it can not play videos, let alone continue watching embedded video from sidebar… it can
  play but only when I change video to another one… if in embedded big view I watch #2 and close it then in the sidebar the
  embed has the same problem… it worked when it was first implemented". **Cause, from the tree, not a guess:** the card is
  adopted out of the sidebar into `#zentral-video-big-host` (an `<html>` child, `display:contents`) whenever Big is on, and
  adopting a subtree that contains a live `<browser>` DESTROYS that browser's browsing context. `ZentralMediaPlayer.open()`
  has no reload-on-reconnect: its atomic-move path needs `connectedMoveCallback` on the element being moved, and a plain
  `<browser>` never has one — the queue card does not create its own and nothing sets it. So the lease's `browser` is dead
  from the moment of adoption, while `current` still points at it: the video shows nothing, and nothing replaces it because
  the player does not know it lost its document. Changing to a DIFFERENT entry calls `open()` with a different src, which
  releases and creates a real browser in the host — which is exactly the owner's "only works if I switch to #2". Closing the
  card (`watchCard.remove()`) destroys the browser again, and the next `open()` can reuse the dead lease through
  `open()`'s same-`src` fast path (`old.browser.isConnected` is true: the node is still in the DOM, only its document is
  gone). *Split:* `a)` the card's own `<browser>` must be marked `connectedMoveCallback` so the atomic path can preserve the
  live document across adoption (a probe to confirm the first assertion; the fix is written either way because the
  vulnerable path is real today); `b)` `open()` must never reuse a lease whose document is gone (a dead-document check
  before the fast path); `c)` the player's observer must report "the document went away" and the queue reopen the SAME
  entry instead of leaving a blank stage. **Red tests on both halves before either is written.**
  **[done 2026-12-02, with one honest retraction]** What was built, in the order the evidence arrived:
  `ZentralMediaPlayer.preserveAcrossMoves(browser)` gives a `<browser>` the `connectedMoveCallback` the atomic branch has
  always required — the branch was **dead code** for every real browser in the tree, so each reparent was an ordinary
  insertion and destroyed the content. The queue marks its own browser at the moment the lease exists and again immediately
  before adoption, and adoption now tries `moveBefore` **first** (the preview's own order) with plain insertion only as the
  fallback for a build without it. `ZentralMediaPlayer.hasLiveDocument(lease)` answers "can this lease still show anything"
  (`isConnected` only says the NODE is present), and `open()` releases a lease whose document is gone instead of handing it
  back — which is the owner's "after I close big picture the sidebar embed has the same problem", caused by the same-`src`
  reuse path.
  **Retracted:** an earlier draft of this row claimed `open()` had no same-`src` fast path and that the atomic branch could
  never run. Both were artefacts of the test harness (`Object.freeze` crossing a vm realm made two leases look different).
  The branch runs; the reason it never helped is the missing callback, above. Recorded because the wrong version was written
  down first.
  `tests/player-dead-document.test.cjs` (4 passes, red first).
  **[done 2026-12-02, with one honest retraction]** What was built, in the order the evidence arrived:
  `ZentralMediaPlayer.preserveAcrossMoves(browser)` gives a `<browser>` the `connectedMoveCallback` the atomic branch has
  always required — the branch was **dead code** for every real browser in the tree, so each reparent was an ordinary
  insertion and destroyed the content. The queue marks its own browser at the moment the lease exists and again immediately
  before adoption, and adoption now tries `moveBefore` **first** (the preview's own order) with plain insertion only as the
  fallback for a build without it. `ZentralMediaPlayer.hasLiveDocument(lease)` answers "can this lease still show anything"
  (`isConnected` only says the NODE is present), and `open()` releases a lease whose document is gone instead of handing it
  back — which is the owner's "after I close big picture the sidebar embed has the same problem", caused by the same-`src`
  reuse path.
  **Retracted:** an earlier draft of this row claimed `open()` had no same-`src` fast path and that the atomic branch could
  never run. Both were artefacts of the test harness (`Object.freeze` crossing a vm realm made two leases look different).
  The branch runs; the reason it never helped is the missing callback, above. Recorded because the wrong version was written
  down first.
  `tests/player-dead-document.test.cjs` (4 passes, red first).
- **OW-159** [OWNER 2026-12-02] [BUG, ME] **＋ does nothing, and two big-picture players interact weirdly.** "sometimes I
  want to click add youtube to playlist but the button doesn't do anything, like it got bugged in limbo… the two big picture
  players can interact in a weird way, and it can cause only the border of one player to be visible… that when closed can
  make this bugged state." *The tree agrees the state can exist:* `queueBigAdopt()` decides by **parent** only (OW-155's
  fix), so if `data-enlarged` or `popover` is left behind on the card while it is NOT in the host, the next Big press
  treats it as already adopted, and nothing ever puts it back — `queueBigReturn()` refuses without `watchCardHome`. A card in
  that state is `popover="manual"` with `data-enlarged` and no host: it paints as a bare frame and swallows presses, which is
  the owner's "only the border… and the button does not react". *Split:* `a)` `setQueueBig` gains a normalisation pass — the
  attributes may only describe a state the DOM actually has; `b)` a red test that sets every stale combination and asserts
  the repair; `c)` the two `open()`-reuse defects from OW-158 are what let one surface "hold" the other, so the two rows
  are fixed together.
  **[done 2026-12-02]** `queueBigNormalize()` in the card, with one rule: **the attributes may only describe the DOM that
  exists.** Enlarged but not a popover → give the window its top layer back. Enlarged or popped but never adopted → undo
  both, because it is the sidebar's card and not a window (that is the bare frame the owner saw, and the press that landed
  on it was ＋). A popover with no enlargement → close the stray layer. `setQueueBig` runs it **before** the decision (so a
  stale `data-enlarged` cannot make every check answer for a window that is not there) and **after** the toggle, including
  the early `enterBigPreview` return. `tests/video-big-stale-state.test.cjs` (5 passes, red first).
  **Also fixed, because the owner's paste proved it was lying:** the visibility probe reported `#zentral-video-big-host` as
  a "collapsed ancestor" on a healthy card — `display:contents` has no box by design. It now says so instead, with a test
  (`tests/big-embed-visibility-probe.test.cjs`, 6 passes).
  **[done 2026-12-02]** `queueBigNormalize()` in the card, with one rule: **the attributes may only describe the DOM that
  exists.** Enlarged but not a popover → give the window its top layer back. Enlarged or popped but never adopted → undo
  both, because it is the sidebar's card and not a window (that is the bare frame the owner saw, and the press that landed
  on it was ＋). A popover with no enlargement → close the stray layer. `setQueueBig` runs it **before** the decision (so a
  stale `data-enlarged` cannot make every check answer for a window that is not there) and **after** the toggle, including
  the early `enterBigPreview` return. `tests/video-big-stale-state.test.cjs` (5 passes, red first).
  **Also fixed, because the owner's paste proved it was lying:** the visibility probe reported `#zentral-video-big-host` as
  a "collapsed ancestor" on a healthy card — `display:contents` has no box by design. It now says so instead, with a test
  (`tests/big-embed-visibility-probe.test.cjs`, 6 passes).
- **OW-156** [OWNER 2026-12-02] [BUG, ME] **Big-picture drag is laggy and blinks the tab underneath.**
  **[done 2026-12-02]** The tree agreed. `applyQueueBigRect()` runs once per animation frame during a drag (that part was
  already right) and wrote **five** things every time: `--zvp-big-x/y/w/h` and `--zvp-big-stage-h`. Only x/y change during
  a move, so every frame of a pure move also rewrote the height of the stage and of the remote `<browser>` — a resize of
  an out-of-process browser, which is the re-composite the owner sees as the tab below blinking. Rounding made stationary
  and sub-pixel frames write byte-identical values too. Fixed with `setBigVar(card, name, value)`: the same guarded write
  the card already uses for text (`setText`) and attributes (`setIfChanged`), applied to custom properties, comparing our
  own style declaration (never computed style — reading layout here would be the reflow the fix removes). The
  `data-big-moved` attribute is compared too. `tests/video-big-drag-writes.test.cjs` (4 passes, red first): a pure move
  writes no size property, a resize writes no position, an unchanged frame writes **nothing**, and the rounding is what
  makes a sub-pixel wobble a no-op while a whole-pixel move still lands. **One half is still open:** whether the visible
  lag is *only* these writes cannot be proved from the tree; if it survives, the next suspect is the picture's own paint
  timer while the queue owns the slot (the same item 16.14 named). That is a measurement, not a guess, so it is not
  claimed here.
- **OW-157** [OWNER 2026-12-02] [FEATURE, ME] **Remember the active playlist after a restart.** Owner's chosen scope:
  **list + current item + position, paused, reopen on demand** — nothing autoplays at startup.
  **[done 2026-12-02]** The module already remembered the list (VQ-6.13, URLs and titles only) and restored it as a
  poster; it never remembered **where** the owner was, so a queue left on item 14 came back on item 1. Now `index` is
  saved beside the rows (an index into the **saved** rows, because unreadable addresses are dropped on the way out), loaded
  with the same clamping (`{ items, index }`, and a corrupt value is `{ items: [], index: 0 }`), passed to `start` as
  `startIndex` and clamped there against the list the allow-list actually kept, then opened by `playWatch(startAt, false)`
  — paused, on the poster, as `restored: true` already promised. `queueRememberLoad()` now answers a pair instead of an
  array, and the three older tests that pinned the array shape were updated to the new contract rather than loosened.
  The pref default moved to **on** (schema, generated prefs, code fallback together — `check-default-drift` is green) with
  the label saying exactly what it stores and what it does not (`never the video's own position`), plus the Polish text.
  `tests/video-queue-remember-index.test.cjs` (8 passes, red first). Follow-up fake-only: the render/write signature now
  includes the active index, so changing items without changing the list writes the new saved index; unchanged polls
  still cause no preference writes (`video-queue-remember-index-touch`). This does not save the video's clock position.
  A Zen restart with a disposable queue is still needed to verify the persisted active item.
  [owner result on bc0d83d] Queue was remembered after a PC restart, and video progress appeared saved. The report does
  not identify whether progress came from the queue, Notes or the provider; avoid inferring persistence ownership.
  The later same-queue reopen fix was not part of that build. Owner also asks about space after 50,000 watched videos;
  investigate each accessible store's caps and lifetime without reading the restricted Notes monolith or owner data.
  **[50,000-video storage assessment; fake-only]** The actual queue cap and remembered-list save each retain at most
  200 entries; the saved list contains its current index, not video clock positions. The shared player keeps at most
  256 resume points in a window-scoped in-memory map, evicting older points; it does not itself persist them across a
  restart. The separately readable `ZentralNotesResume.js` helper cleans its per-note position table to 200 entries;
  Notes store integration and total `meta.json` contents are not verified under the monolith restriction. A synthetic
  50,000-item fake exercises all three bounds (`video-storage-50k-bounds`); it is not a Zen disk/RAM benchmark and does
  not cover provider or browser history/cache. An oversized raw Notes table is traversed before it is truncated, so the
  output bound does not imply bounded transient work for corrupted or externally enlarged inputs. No owner data read.
  The source of the observed post-restart progress remains unknown; ask which surface retained it before attributing it.
  Another fake-only follow-up resets the write signature after close has unloaded the old queue: reopening an identical
  queue now saves it again, without an extra write on unchanged polls. `video-queue-remember-reopen` exercises the real
  close/remember functions with a fake preference store, including the unload-time render. On a disposable Zen profile,
  reopen the same queue after closing it and check it is remembered after restart; do not share URLs or titles.
  Additional fake-only fix: turning remembering on now saves the current queue once even if it is a poster and no clock
  poll occurs. The coalesced settings observer invalidates the previous write signature; turning the setting off does not
  write or delete a stored queue, and unrelated settings do not cause a queue render. `video-queue-remember-preference-change`
  drives the real observer and save functions with fake preferences. In a disposable Zen profile, turn remembering off,
  create a poster queue, turn it on, restart and check whether it returns; do not share URLs or titles.
  Filtered-index follow-up, fake-only: when a damaged saved queue has a non-HTTP row before a valid current row, the
  reader now maps the current row to its surviving index instead of selecting the next video. Existing fallback when the
  current row itself is invalid is unchanged. A fake-only follow-up maps the saved current video's canonical identity
  after `start()` applies its allow-list and deduplication, retaining the clamped fallback if no matching video survives;
  ordinary new-queue index semantics are unchanged. `video-queue-remember-postfilter-index` exercises the real reader,
  entry builder and planner with fake prefs/DOM, including unsupported HTTPS and duplicate rows. In a disposable profile,
  check the restored current item without sharing addresses/titles; fake tests do not prove real restart behavior.
  **Watched/skipped restoration follow-up; fake-only:** the reader kept these marks but the queue entry builder dropped
  them. Restored queues now apply only true marks from the first matching canonical entry after filtering/deduplication;
  ordinary new queues still start without incoming marks. `video-queue-remember-marks-restore` drives the real reader,
  parser, planner and start with fake prefs/DOM. Owner: in a disposable Zen profile mark one item watched and another
  skipped, restart, and check both marks and that the queue remains a poster; share no URLs or titles.
  **Still open, honestly:** the owner's "reopen on
  demand" means the card is still closed after a restart; the list is remembered and restored as a poster only when the
  video card is opened by the owner. A row that reopens the card by itself was considered and refused: nothing should open
  a panel at startup.

### Phase 1. Confirmed bugs (found by reading the code; do first, red test first)

- **VQ-1.1** [ME] `embed/videoseries` and `embed/live_stream` pass the 11-character id check in `watchEntry` and
  `cleanPlayerSrc` and produce a dead player. Reject both literals. Test: both URLs return null with a reason.
  **[done 2026-12-05]** One `YOUTUBE_PLAYER_MODES` set and `isYouTubePlayerMode` next to `watchEntry`, used by
  `watchEntry` (refused with the reason "this is a YouTube playlist/live-stream mode, not a video") and by
  `cleanPlayerSrc` (returns `null`, and `openWatch` falls back to the entry's own src, which the allow-list then
  judges). Second gate in `loader/ZentralMediaPlayer.js` `playerURLAllowed`, with the note that VQ-9 must extend it
  deliberately. `tests/video-embed-id-guard.test.cjs` (7 passes, red before the change).
- **VQ-1.2** [ME] Saved playlist loses entries whose title has `[` or `]`. `playlistNoteBody` escapes them but
  `playlistNoteEntries` reads titles with `\[[^\]]*\]`, so the line is skipped silently. Read the title with an
  escape-aware pattern and unescape it. Test: write then read titles `Foo [live] set`, `a\b`, `x](y`, `]`.
  **[done 2026-12-05]** Two real defects, both in the same contract: the *writer* never escaped `\` (so a title
  `a\b` came back as `ab`), and the reader's `[^\]]*` closed on the first `]` (so `Foo \[live\] set` vanished).
  Writer now escapes `\\ [ ]`; reader reverses exactly those three and leaves an unknown escape as written.
  `tests/video-playlist-roundtrip.test.cjs` (6 passes, red first). The one shape that stays refused is an *unescaped*
  `]` inside a label (`[x](y](url)`) — Markdown needs the escape and guessing which `](` is the boundary could put a
  wrong address in a queue, so that line is skipped rather than invented.
- **VQ-1.3** [done 2026-12-06] [ME] `playlistNoteEntries` accepts only `N. [title](url)`. Also accept `N)`, `- * +` bullets,
  `[t](url "title")`, `[t](<url>)`, a bare `<url>` and `![](url)` lines. Output order = written order. The writer stays
  unchanged. Test per shape.
  **Already satisfied by VQ-1.2/1.3 (`921fe5a`)**: `PLAYLIST_LINE_RE` accepts `N.`/`N)`/`- * +`, `[t](url "title")`,
  `[t](<url>)`, `<url>`, a bare address and `![](url)`, and the reader walks lines in order. Proven here rather than
  assumed: `tests/video-playlist-note.test.cjs` now runs ONE note containing all eleven shapes and asserts ten entries in
  written order with the right titles (the eleventh is an `![]()` pointing at a thumbnail host, which is correctly not a
  video), that a sentence mentioning a link is still prose, and that the writer's own body still round-trips. Green
  without a product change — the value of this task was the proof, and the file said so before the proof existed.
- **VQ-1.4** [ME] "Play embeds in Video" (`noteWatchEntries`) and "Play this note in Video" (`playlistNoteEntries`) must
  give the same queue for the same note. One function `noteQueueEntries(body)` returns list lines plus embeds in document
  order, deduplicated. Both menu entries call it. Test: one note, both paths, equal result.
  **[done 2026-12-05]** `noteQueueEntries(body, opts)` merges the line reader and the tree reader by document
  position (a list entry by its line, an embed by its top-level block index), de-duplicated by address, and the note
  menu now reads the body ONCE and both rows start that one queue. The tree walk records `blockIndex`, which is also
  what VQ-1.5's guard will use. Published on the module's own test seam. `tests/notes-one-queue.test.cjs` (7 passes,
  red first — the function did not exist). Two honest notes: de-duplication is by address, so `youtu.be/X` and
  `watch?v=X` stay two entries until VQ-2.2's canonical key; and an unlabelled embed keeps the existing "Video"
  fallback until VQ-2.8/VQ-7.3.
- **VQ-1.5** [ME] `noteWatchEntries` walks the parsed note with `Object.values()` and no guard. Add a visited Set and a
  depth cap of 64. Test with a synthetic cyclic node.
  **[done 2026-12-05]** The walk is now `collectNoteEmbeds(blocks)` — its own function, so a test can hand it a cycle
  directly (a fake parser cannot reach a closure, which is why the first attempt at this test proved nothing). One
  `WeakSet` keyed on the node, one `MAX_NOTE_WALK_DEPTH = 64`. `tests/notes-walk-guard.test.cjs` (6 passes): a self-
  containing node returns; a video inside a cycle is found **once**; a 200-deep chain of distinct objects stops at the
  cap; 20 levels still plays. `noteWatchEntries(body)` is now one line over it, so both menu paths get the guard.
- **VQ-1.6** [ME] Cap a queue at 200 entries (named constant). Notice "Only the first 200 were queued".
  **[done 2026-12-05]** `MAX_QUEUE_ENTRIES = 200` and a pure `capQueueEntries(entries)` next to `watchEntry`;
  `watchQueue.start` caps the entries the **allow-list accepted** (so the notice counts playable entries that were cut,
  not items that were never playable) and shows one notice with the number from the constant.
  `tests/video-queue-cap.test.cjs` (6 passes) lifts the pure function, drills the call site, and checks the literal is
  not repeated. VQ-2.9's `queueAdd` reuses both.
- **VQ-1.7** [ME] When `start()` drops items, show ONE notice "N of M cannot be played" instead of only a console line.
  Keep the console line. Needs the reason codes from VQ-2.7, so implement after it.
  **[done 2026-12-05]** `summariseSkips(codes, offered)` gives one sentence with the reasons in it, most common first,
  in plain words ("4 of 12 cannot be played: clip, no video id"); an unknown code is shown as itself rather than
  dropped. `queueAddNotice` composes up to three different sentences — refusals, "the queue is full" (from
  `MAX_QUEUE_ENTRIES`, not the word "unplayable"), and "Already queued" — each about a different problem, so a full
  queue no longer reads as a broken video. `acceptQueueItems` does the allow-list and the reason collection in ONE pass.
  `tests/video-skip-notice.test.cjs` (6 passes).
  **Caught by the suite, worth remembering:** the first `acceptQueueItems` collected the reasons and forgot to call
  `watchFailed`, so the batch notice would have replaced the per-refusal console lines that VQ-1.7 says to keep —
  `video-playlist-in-big-video` failed with a console holding exactly one unrelated line. The console lines are back,
  and the last test in the new file asserts both call sites keep them.
- **VQ-1.8** [ME] Resume position is lost when the surface changes. `positions` in `loader/ZentralMediaPlayer.js` is keyed
  by the whole `src`, which contains `controls=0|1&disablekb=1`. Watching in the clean picture and then switching to the
  provider UI (⚙) starts from 0. Key by canonical key (VQ-2.1: `yt:<id>`, `tw:v:<id>`) instead of `src`; keep the
  `?channel=` exclusion. Test: checkpoint under the clean URL, resume under the provider-UI URL.
  **[done 2026-12-05]** `resumeKey(src)` (`yt:<id>`, `tw:v:<id>`, and an empty key for a live channel, which is the
  `?channel=` exclusion expressed as one rule instead of a string test). `resumeSeconds(src)` is published for tests
  and for later callers. The loader cannot import the Video module's key, so the id is read from the player URL it
  already validates — the allow-list is the boundary, and a URL that reached the loader is one it built.
- **VQ-1.9** [ME] `checkpoint(lease, 0)` deletes the saved position. Right after a reopen with `start=300`, the first
  clock reads can report 0 before the seek lands; if the owner closes in that window, the resume point is gone. Ignore a 0
  reading for 5 s after an open that requested a start. Test with a fake clock. See also §6k.
  **[done 2026-12-05]** `START_GRACE_MS = 5000` and a `WeakMap` of lease → open time, set when a start position was
  requested or a stored position was used. A `0` inside that window is ignored; a `0` after it is honoured as "watched
  from the beginning", which is a real state and must still clear the point.
- **VQ-1.10** [ME] Resume near the end. A video stopped in its last 10 s (or past 95 %) is stored as a resume point, so
  the next open starts a few seconds before the end, ends at once and auto-advances. Treat that as finished: store
  nothing, start from 0. Test boundaries: 94 %, 95 %, last 10 s, unknown duration.
  **[done 2026-12-05]** `looksFinished(seconds, duration)` and a fourth `checkpoint` argument. **The caller had to change
  too:** the queue's transport in `ZentralVideoPreview.uc.js` now passes `media.duration`, or the new rule would never
  have fired outside a test. Unknown duration keeps the old behaviour (the point is kept). The Notes embed reporter is
  NOT changed here — it reports through its own `resume.report` and is VQ-1.13/VQ-1.32's contract.
- **VQ-1.11** [ME] `playerURLAllowed` in `loader/ZentralMediaPlayer.js` accepts `embed/videoseries` and
  `embed/live_stream` (11 characters each). This is the second line of defence behind VQ-1.1: reject both literals there
  too. Test.
  **[done 2026-12-05]** Satisfied by VQ-1.1's second gate, whose own test (`video-embed-id-guard`, "the managed player's
  allow-list refuses a mode path — the second gate") already drove it. Verified here directly against the loader with
  `?autoplay=1` appended, which is the shape the queue actually builds: `videoseries` and `live_stream` are refused,
  a real 11-character id passes. No code change; the item is closed with the check rather than left to look unstarted.
- **VQ-1.12** [ME] `watchEntry` URL robustness: `youtu.be/<id>/` (trailing slash) is rejected because `pathname.slice(1)`
  keeps the slash. Accept an optional trailing slash for `youtu.be`, `watch/`, and `www.youtu.be`; ignore tracking
  params (`si=`, `feature=`, `pp=`). Twitch `/<channel>/videos/<id>` and `/<channel>/clip/<slug>` get a reason code
  (VQ-2.7), not a silent null. Test table. See also VQ-2.6.
  **[done 2026-12-05]** Three parsers had the same hole and all three are fixed: `canonicalMediaKey` in Video, the copy
  in Notes, and Notes' `parseYouTubeUrl` (used for embeds inside a note), which compared `pathname === "/watch"`
  exactly. `youtu.be/X/`, `www.youtu.be/X/`, `youtube.com/watch/?v=X`, `embed/X/` and `shorts/X/` now all name the same
  video. Tracking parameters were already ignored by the key, and a test now pins that (`si`, `feature`, `pp`, plus a
  `list` that is not read). `tests/video-entry-url-shapes.test.cjs` (4 passes), and the new shapes were added to the
  shared 39-address contract table so the two copies cannot drift again. Twitch `/<channel>/videos/<id>` answers
  `bad-id` and a clip answers `clip` (VQ-2.7's vocabulary). `youtu.be/X/` was already accepted by the key — the failing
  shape was `watch/`, which the old parser read as a path it did not recognise.
- **VQ-1.13** [done 2026-12-06] [ME] The Notes embed's resume reporter (`startResumeReporting`, `ZentralNotes.uc.js`, about line 17745)
  stops for good after 3 failed reads (about 15 s). A slow start, a pre-roll ad or a minimised window means that embed
  never saves its position. Retry with backoff (5 s, 10 s, 20 s, then every 30 s) until the lease is released; at most
  one pending read. Also correct the README sentence "A Notes embed does not report its clock yet", which is no longer
  true. Test. See also VQ-1.32.
  **Done:** `NOTES_CLOCK_BACKOFF = [5s, 10s, 20s, 30s]` and `notesClockDelay(attempts)` — one ladder, a value a test can
  read instead of a number buried in three branches, clamped at 30 s so there is no attempt count that ends the loop.
  Only the lease release stops it. `attempts` resets on any answer, so a player that recovers returns to the fast delay
  rather than crawling for the rest of the session. At most one read in flight (`pending`), because a slow player would
  otherwise accumulate promises and then report the same second several times. The README sentence is replaced with what
  actually happens. `tests/video-skip-failed.test.cjs` 28 passes; red three ways: no ladder (always 5 s), a pending read
  doubled, and giving up after three misses again.
- **VQ-1.14** [ME] Every saved playlist note is titled "Watch queue", so many saved queues look identical. Title it from
  the source: group label, source note title, or "Watch queue 2026-12-05 14:30". Offer to rename right after saving.
  Test the title builder.
  **[done 2026-12-05]** `queueNoteTitle({group, noteTitle, at})`: group alone, note title alone, "Group — Note" when
  both, else "Watch queue 2026-12-05 14:30" (sortable, local). Collapsed and capped at the writer's 120. The queue now
  remembers where it came from (`queueSource`, reset on every new queue, set by `playSiteGroup` from the group's own
  label and by `watchQueue.start(items, {source})`), and `saveQueueToNote` sends it with `allowRename: true`. The Notes
  side offers one `prompt` 600 ms after the note exists, and rewrites **only the first line** with the pure
  `renameNoteTitle(body, title)` — the queue below it is never touched.
  `tests/video-queue-title.test.cjs` (8 passes).
  **Two bugs caught while writing it:** the queue's origin was referenced before I had defined it (the test's
  "the save path uses it" assertion would have passed on a broken path), and the rename first called
  `store.update(created.id, (body) => …)` — the store's signature is `update(id, body, source)`, so the callback would
  have been written as the note's text. Both are now asserted.
- **VQ-1.15** [ME] Previous is not history. `previous` is `playWatch(watchIndex-1)`, so after a jump or a shuffle it goes
  to the array neighbour. The code comment claims "Previous still follows history". Add a queue-local history stack
  (max 50); Previous pops it and falls back to array order when it is empty. Test: jump 1 to 5, Previous returns to 1.
  **[done 2026-12-05]** `pushHistory`/`popHistory` (`MAX_QUEUE_HISTORY = 50`, newest last, the same entry twice in a row
  is not history, pure), `watchHistory` reset with the queue, `queueJump` records where the owner was, and
  `playWatchHistory` records the way back so Previous can cross the path in both directions instead of bouncing
  between two videos. The lying comment in `shuffleUpcoming` is corrected. **Both surfaces** were using the bare
  neighbour call — the enlarged card's arrows and the sidebar list's `queueView.previous/next` — and both now use the
  same functions. `tests/video-queue-history.test.cjs` (11 passes).
- **VQ-1.16** [ME] Next on the last item and Previous on the first return false silently. Show a one-line notice
  ("last item" / "first item"), or wrap when repeat-all (VQ-6.9) is on.
  **[done 2026-12-05]** `queueNext()` and `queuePrevious()` state the ends ("last item" / "first item") instead of
  returning false in silence, wired into both surfaces. Wrapping on repeat-all is VQ-6.9's, and is noted there: this
  commit has no repeat mode to check, so it must not pretend to wrap. `tests/settings-language` caught the two new
  strings before I did — they are in `pl.json` ("pierwsza pozycja" / "ostatnia pozycja"), which is the rule for every
  user-visible string in this tree.
- **VQ-1.17** [done 2026-12-06] [ME] Two windows can play two queues at once, because every window has its own `ZentralMediaPlayer` slot.
  Add cross-window arbitration through `Services.obs` (topic `zentral-media-player-start`, payload = window id). Other
  windows' queues unload their player, KEEP their list, and show "Paused: another window started playing". Pref
  `video.queue.single_window_playback`, default on. Test with a fake observer service. See also §7 (multi-window).
  **Done** as `zen.workspace.zentral.video_preview.single_window_playback` (default true). The payload is ONE number, the
  window's id (`Date.now() % 1e8 + counter`, because two windows opened in the same millisecond would collide): nothing
  about the address or the title crosses the boundary — the other windows only need to know that something started, since
  their job is to go quiet, not to describe it. Our own announcement comes back through the same observer service and is
  refused by id. On receipt, `unloadWatch()` releases the player and the queue is KEPT — `closeWatch()` would clear
  `watchItems`, which would answer "another window is playing" by throwing away this one's queue. The notice is only shown
  when a player was actually live. Pref off means no listener at all. Announced right after the lease exists in
  `openWatch`, the one place a queue player is created. `tests/video-skip-failed.test.cjs` 29 passes; red three ways: our
  own id pausing us, "paused" shown over a player that never played, and pausing by closing the queue instead of
  unloading it.
- **VQ-6.18** [done 2026-12-06] [ME] Opening and hiding the panel dropped the fps. `#tabbrowser-tabbox` carried
  `transition: margin-left/right 0.22s`; that margin IS the content area's width, so every frame of the animation
  re-laid-out and re-painted every page in the window, twice per gesture (the wrapper and the panel slide together).
  A video playing behind the panel made it obvious. The transition is gone: the page takes its new width in one step and
  the panel keeps sliding by `transform` (compositor only), so the motion is the same and the per-frame reflow is not.
  Notes' push sheet and Library's layout sheet already worked this way. `tests/resize-perf.test.cjs` (7 guards,
  red with the transition restored).
- **VQ-6.17** [done 2026-12-06] [ME, owner request] A tab or a link could only be dropped on a playlist row -- which
  exists only while a queue is open AND its panel is expanded, so before the first queue there was no drop target at
  all. The Video card (the controls that are always there, "Find videos now" among them) now accepts the drop itself:
  `queueCardDropState`/`queueDropOnCard` in the module, listeners and a hint strip in the card, both adding through
  `watchQueue.add` so a running queue is appended to rather than replaced, and nothing playable means the card does not
  claim the drag at all. `tests/video-skip-failed.test.cjs` (31 passes, red before the source existed).
- **VQ-1.18** [done 2026-12-06] [ME] The embed is opened with a made-up referrer, `https://io.github.bgalazka186.zentral/`. Risks: every
  load tells YouTube that this is a Zentral user, and an embed refusal (error 153 class) would follow if the provider
  ever validates the referrer domain. Move the value to a pref `video.queue.referrer` (default = today's value). Add to
  the README a short "if embeds stop working" paragraph. Test: the pref value is the one passed to `nsIReferrerInfo`.
  **Done** as `zen.workspace.zentral.video_preview.queue_referrer` (default = the old constant, so nothing changes on
  upgrade). `queueReferrer(services)` reads it through the player's own `services` (`getStringPref`) on every open,
  because the loader has no other pref channel and inventing one would be a second source of truth; a value that is
  not an https URL falls back to the default, since the string goes straight into `nsIReferrerInfo`. Twitch is still
  given no referrer, and a test now asserts that (an earlier red check proved the Twitch assertion was being shadowed
  by another one). `tests/managed-player.test.cjs` (10 PASS lines); red three ways: the pref ignored, the referrer on
  every provider, and the referrer branch removed.
- **VQ-1.19** [ME] Twitch is opened with `parent=player.twitch.tv` and no referrer. Twitch may enforce the parent against
  the embedding site. Add a provider health flag per session: the first Twitch open that never reports media sets
  `state().providerHealth.twitch = "suspect"`, shows "Twitch refused the embed" with the existing "Open the full site",
  and is listed in the Phase 10 report. Same flag for YouTube. Test with a fake poll that never returns media.
  [WAITING FOR TEST RESULT] With a known live Twitch stream already playing in the queue, paste
  `tests/console/video-twitch-health-probe.js` and share its copied five-second report plus whether picture/audio worked;
  omit the stream name, URL, title and screenshot. The probe never starts or closes the queue. Its privacy/identity guards
  are fake-only; no Twitch embed, refusal cause or provider-health implementation is claimed from this observation.
  [owner result received] `clock=advancing playing=yes paused=no autoplay=no-media entry=failed:no-media`.
  Live clock advancement contradicts the stale no-media/failure label; do not infer refusal or parent mismatch. Investigate
  recovery from an initially empty actor read before using this label for provider health or failed-item decisions. This
  report does not independently state whether picture or audio worked, or how offline/unavailable Twitch behaves.
  [recovery subset 2026-12-02; proven by fake only] Historical autoplay remains `no-media`, but `entryState` no longer
  treats it as current failure once this player's actor has reported media; a late paused element offers play. A pending
  failed skip clears on recovery. This is not the provider-health flag and does not diagnose offline Twitch. Owner: repeat
  the passive Twitch health probe on a playing disposable queue; report whether entry now reads `ok` (or `live`) instead of
  failed:no-media, without URLs/titles. The actual Gecko result is not yet established.
- **VQ-1.20** [ME] Provider error class. The actor `State` query returns a best-effort `providerError` taken from the
  embed's own error element: `unavailable | age | embedding-disabled | private | region | unknown`. Only the class is
  sent, never the page text; if the selectors stop matching it returns `unknown`. Feeds VQ-5.1 and the notice text. Test
  with fake documents for each class and for no error element.
  [done 2026-12-03] **The row's premise was false and worth recording:** `providerError` did not exist. No such name, no
  error-element selector and no class table existed anywhere in `ZentralVideoActor.sys.mjs`; the actor reported what the
  media element was doing and had never read the page's failure text, so a refused embed and a slow one both arrived as
  "no media". The answer had to be built, and the row's own "test with fake documents" is what made it a pure function.
  Actor: `providerErrorClass(doc)` over a fixed selector list and a six-class table, FIRST match wins (a private page also
  says "unavailable"), lowercased substrings, with `Error 150`/`Error 101` as the language-independent anchors for the two
  embedding classes. `null` means "no error box" and is deliberately NOT `unknown`: a working player must never be
  labelled. `State` caches it per media id, like the element itself. Card: the same six words, one sentence each in
  `pl.json`, and the class outranks the generic `no-media` reading in `entryState`.
  **What the class buys** (the part that keeps it from being a cosmetic label): `unavailable`, `private` and
  `embedding-disabled` are the provider's FINAL answer for this address, so `maybeSkipFailed` bypasses
  `skip_failed_after` for them — the delay exists for "no media YET", and waiting it out for an answer that will not
  change wastes the owner's time. `region` and `age` are deliberately NOT permanent: the first depends on where the owner
  is, the second is the one case ↗ Open the full site solves. The pref still gates everything, because VQ-5.2's rule (a
  queue that moves without being asked is worse than one that waits) outranks this row.
  `tests/video-provider-error-class.test.cjs` (8 checks): the classifier driven with fake documents for every class, a
  working page, and unplaceable text; the card's table and the actor's held equal; every sentence translated; and the skip
  rule run for a permanent class, a region lock, and the pref off. **0 of 8 without the change**, and with the bypass
  removed 7 of 8 — the mutation proof that the permanent-class check is not vacuous.
- **VQ-1.21** [done 2026-12-06] [ME] A failing clock read is silent forever. `refreshQueueClock` swallows a rejected `State` query, so the
  card shows a stale time with no sign. Count consecutive failures; after 5 show "The player is not answering" with ↻
  (reopen at the last time). Reset the counter on success. Test.
  **Done.** `WATCH_CLOCK_FAILURES = 5`; the count is incremented in the poll's `catch` (only while that browser is still
  the one on screen) and reset at the top of every answered read, *before* the repaint that reads it — a reset after the
  repaint leaves the notice up until the next poll. The sentence is its own `entryState()` kind, `stalled`
  ("The player is not answering"), not `failed:unreachable` ("Player did not start"): the fixes differ. ↻ shares the
  existing button with a diverged player and the title says which it is; for a stalled one it calls
  `watchResyncReopen()`, which reopens the same entry at the last whole second the card had — the card cannot invent a
  position for a player it cannot read. `tests/video-skip-failed.test.cjs` 30 passes; red four ways: threshold of 1, a
  reopen that forgets the seconds, no increment, and a reset placed after the repaint.
- **VQ-1.22** [ME] Shuffle cannot be undone. `shuffleUpcoming` overwrites the order of the upcoming items. Keep one level
  of "order before shuffle" and add an undo icon that shows for 30 s or until the next order change. Test that undo
  restores the exact order and that a manual move clears it.
  **[done 2026-12-02]** The tree agreed with the row and the bug was one word: `shuffleUpcoming` set `queueUndo = null`
  on its way past — shuffling destroyed the undo it had just made possible — and nothing snapshotted the pre-shuffle order.
  The fix is NOT to reuse `queueUndo`: that slot means "the queue I replaced", is offered by the same ↶ while a queue
  runs, and is consumed by a different restore (marks, index, history). So a shuffle got its own one-level snapshot
  (`queueShuffleUndo`), its own restore (`queueUndoShuffle`, which answers "Queue order restored"), and its own 30 s life
  (`QUEUE_SHUFFLE_UNDO_MS`; expiry drops the offer and does **not** silently un-shuffle). The card's single ↶ now answers
  three pending facts in order of locality — shuffle order, then a removed entry, then the replaced queue — and its
  sentence and title say which, because "Undo" after a shuffle reads as "stop the shuffle". Every existing
  `queueOrderTouched = true; queueUndo = null` order change now calls `queueDropShuffleUndo()` instead, so a manual move,
  a drop or an insert clears the offer exactly as the row asked. `tests/video-shuffle-undo.test.cjs` (7 passes, red
  first): exact order restored, one level only (two shuffles undo one step), a move clears it, expiry drops the offer
  without touching the queue, and the click order. Three older slice tests had to learn about the new helper —
  `video-start-undo` asserted the old one-line listener (rewritten to assert the *rule*, which VQ-6.1 already did once);
  `video-skip-failed` and `video-watch-queue` needed `queueDropShuffleUndo`/`setTimeout` in their preludes, the same
  pattern those files already use for hoisted neighbours. Three translated strings added to `pl.json`. One honest note:
  the icon is the card's existing ↶, not a second button — VQ-1.22 asks for "an undo icon" and a second identical arrow
  beside the first would be the clutter VQ-6.15 is already about.
- **VQ-1.23** [ME] A failed auto-advance leaves the queue stuck. When `ended` fires and `playWatch(next)` fails to open,
  the queue stops and `watchEnded` stays true. After the "Player unavailable" notice, mark that entry failed (VQ-5.1)
  and try the one after it, at most 3 entries in a row. Test with a fake open that throws.
  [done 2026-12-02] Fixed. `queueAdvanceTo()` returned `playWatch`'s answer and every caller dropped it, so an automatic
  advance onto an entry that could not open ended the queue: "Player unavailable" on screen, `watchEnded` already true
  (set before the attempt, cleared only by a new `playWatch` — which never came), and the `ended` branch dead from then on.
  Added `queueAdvanceChain(index)`, which keeps `queueAdvanceTo()` as the one-attempt primitive, marks the entry that
  could not open with `markEntrySkipped()`, tries the next, and stops after `MAX_QUEUE_ADVANCE_CHAIN = 3` with one notice
  ("The next entries could not be played", +pl) instead of three or none. `queueAdvanceDepth` is decremented in a `finally`,
  so a throwing embed cannot poison the next advance. The `ended` branch and `maybeSkipFailed()`'s next-entry retry both go
  through the chain now. Tests: `tests/video-advance-failure-chain.test.cjs` (6) — red before, green after; two
  `video-autoplay-audio` assertions that pinned the old literal call were updated to the rule they were protecting.
- **VQ-1.24** [ME] A saved or restored queue silently loses entries that fail the allow-list. When `playlistNoteEntries`
  or the restore (VQ-6.13) drops a line, the owner must see "N lines skipped" with reason codes, not an unexplained
  shorter queue. Test with a note containing one bad line.
  [done 2026-12-02] Fixed end to end, with the loss counted in both places it can happen. `playlistNoteEntries` now takes
  `opts.diagnostics` and pushes `{url, reason}` for every queue-shaped line it refuses (`playlistLineVerdict`), using the
  card's own reason vocabulary — `unsupported-host`, `not-https`, `unreadable`, `duplicate` ("already queued"). Never a side
  effect: a caller that does not ask still gets exactly the entries it did. `noteQueueEntries` carries `diagnostics` and
  `survivors` (the keys that did survive), the note header menu passes both as `skippedLines` / `offeredKeys`, and
  `watchQueue.start()` prints ONE sentence joined with the batch notice: `"1 of 3 cannot be played: unsupported site"`.
  The card's own refusals are counted too, so a note cannot lose a line to the ceiling or the card's allow-list invisibly.
  Tests: `tests/video-note-skip-notice.test.cjs` (10) — red before; it also caught two of my own mistakes (keys compared
  with raw URLs, which claimed everything was lost; and the duplicate `PLAYLIST_LINE_RE` the lifted reader slice showed).
  The restore half of the row currently refuses nothing in `queueRememberLoad` (it filters only non-http rows, which its
  own writer never produces), so there is nothing there to report.
- **VQ-1.25** [ME] Keyboard ownership never works from the pointer. `queueOwnsKeys` (`ZentralVideoPreview.uc.js`,
  `mountPlayQueue`) decides by `event.clientX/clientY`, but a KeyboardEvent has no coordinates, so that branch always
  falls into the "synthetic press" case and returns true only in the enlarged view. In the sidebar, Space and arrows work
  only while focus is inside the card, not when the pointer is over the picture as the comment promises. Fix: decide by
  `stage.matches(':hover')` (or the last pointer position tracked by one capture-phase `pointermove`, removed on close).
  Also: ← → must not seek when the focused control is a slider, list or text field inside the card; let those controls
  keep their own arrows. Test with fake events (no coordinates) for: hover, focus inside, focus on the seek slider,
  typing in a note.
  [done 2026-12-03] The row's diagnosis was exactly right. `queueOwnsKeys` read `event.clientX`, and a real `keydown`
  carries none, so the stage-rectangle branch could only ever run for synthetic events; the working routes were focus
  inside the card and the enlarged view. Fixed with the row's SECOND suggestion, for a reason the first one cannot meet:
  `stage.matches(':hover')` is false while the pointer is over the picture, because the picture is a `<browser>` and the
  outer document's hover chain stops at its boundary. So one capture-phase `pointermove` remembers the last client
  position (`queuePointerAt()`), the rule reads it and compares against the stage rect, and focus and the big view stay as
  they were. The listener is removed in `playQueueOff` and the position cleared with it. Second half: a new
  `queueKeyboardTargetBusy(target)` keeps ← → / Space for any control that has its own use for them — every `input`
  (range, text and number alike), `select`, `textarea`, `contenteditable`, `role=textbox|slider|listbox|spinbutton` — and
  the handler consults it after ownership and before the key branches. Tests: `tests/video-keyboard-ownership.test.cjs`
  (9), fake coordinate-less events for hover / focus / big view / outside the stage / every edge / missing stage, plus the
  gate table; red before the change.
- **VQ-1.26** [ME] Ads share the player's media element, so the clock reports the ad. While a pre-roll or mid-roll plays,
  `currentTime` and `duration` are the ad's. Effects: a wrong resume checkpoint is stored for the real video, the
  progress bar jumps, and "Player did not start" or the auto-skip timers (VQ-5.2) can fire during an ad. Add a
  best-effort `adShowing` flag to the actor `State` reply (class presence on the provider's player root; false when the
  selector is not found). While `adShowing`: store no checkpoint, show an indeterminate bar, suppress failure warnings
  and timers, never treat `ended` as the item's end. Zentral still does not install an ad blocker (README statement
  unchanged). Test with fake documents: ad on, ad off, selector missing. See also VQ-1.9, VQ-1.10.
  [done 2026-12-02] Done in the actor and the card, not in a guess. `adShowingIn(doc)` reads four provider markers
  (`.html5-video-player.ad-showing`, `.html5-video-player.ad-interrupting`, Twitch's `[data-a-target="player-ad-overlay"]`
  and `.video-ad-overlay`) and answers `false` for a missing document, a document without `querySelector`, or a selector
  that throws — false NEGATIVE, never false positive, because a false positive would hide a real failure warning. The
  `State` reply carries `adShowing`. The card's poll sets `watchState.adShowing` and, while it is true, takes an ad branch
  that returns before the `ended` rule and before the checkpoint: no resume point from the ad's clock, `watchEnded`
  cleared so the real end still advances, `watchClockFailures` reset (the element did answer), one console line, "Ad"
  ("Reklama") on the card, and `entryState()` reports `kind: 'ad'` before the stall/paused-at-start/failed rules — a
  pre-roll is exactly the shape of "paused at the start". The bar is left alone and dimmed via `[data-ad="true"]` instead
  of placing a thumb by the ad's duration. No ad blocker, no page mutation. Tests: `tests/video-ad-state.test.cjs` (10),
  fake documents for ad on / ad off / selector missing plus the ordering of the branch; red before the change.
- **VQ-1.27** [ME] Live streams are not handled in the queue card. The actor already returns `live: true`
  (`duration === Infinity`), but `refreshQueueClock` drops it. Result: a live stream shows a dead seek bar, ±10 s does
  nothing sensible, and a YouTube live (`/live/<id>`) is stored as a resume point (only Twitch `?channel=` is excluded in
  `checkpoint`), so reopening seeks to a meaningless `start=`. Add `watchState.live`; show a LIVE icon; disable the seek
  bar and edge arrows (or limit them to the DVR window if the actor reports one); never checkpoint a live item. Test.
  See also VQ-5.3.
  [done 2026-12-03] Both halves, and the loader half was the one the row under-stated. The card now keeps the flag
  (`watchState.live`, in all four places the state is rebuilt), marks the lease for the loader, skips the checkpoint for a
  live item, refuses a live `seekFromBar` and a live `seekRelative` (second locks, for a press that beats the flag), and
  disables the bar with `data-live="true"` so the row keeps its shape. The loader is where the "meaningless `start=`" lived:
  `resumeKey()` maps a YouTube embed by its id, and `/live/<id>` embeds as `embed/<id>` — a REAL key — while Twitch's
  `?channel=` deliberately had none. `resumeKey(src, live)` now returns nothing for a live lease, `markLive(lease)` marks
  it (a WeakSet, so a released lease forgets and a reused one starts unmarked) AND retires a point an early read may have
  stored, and `checkpoint()` consults the mark. The actor needed nothing: it already answered `live: duration === Infinity`.
  Tests: `tests/video-live-stream.test.cjs` (6) — red before; `managed-player` had a slice anchored on `function notify()`
  that my insert moved and it is now anchored on `resumeURL`'s own block (the second time that anchor moved).
- **VQ-1.28** [ME] A pause near the end counts as "finished". The actor's `finished()` returns true when the element is
  paused within 0.75 s of the duration. A user pause or a seek to the end followed by a pause advances the queue and
  marks the item watched. Ignore the "paused near the end" rule when the queue itself toggled pause or seeked within the
  last 3 s (track `lastUserActionAt`); keep the real `ended` flag untouched. Test.
  [done 2026-12-02] Fixed in `content/ZentralVideoActor.sys.mjs`, which is where the rule actually lives — the card only
  reads the reply's `ended` field, so nothing moved into the sidebar. The distinction cannot come from the element (a pause
  at 0:59.6 and the provider's own end-of-video pause are the same `paused`/`currentTime`/`duration`); it comes from who
  stopped it, and the actor knows, because every pause and seek it performs goes through its own `control()`. That call now
  stamps the moment in a `WeakMap` (`selfActions`), `state()` passes it to `finished(media, selfActionAt)`, and the
  paused-near-the-end rule declines to fire within `FINISHED_QUIET_MS = 3000` of it. The real `ended` flag is untouched.
  Tests: `tests/video-finished-pause.test.cjs` (8) runs the shipped rule, lifted out of the actor, against fake elements —
  red on the old code. `video-actor-contract`'s two assertions on the old bare signature were widened to the rule they
  guard. (The row's `lastUserActionAt` is the actor's `selfActions` stamp; the card never sees it.)
- **VQ-1.29** [ME] Every item is a fresh browser, so owner settings reset per item. Volume, mute and rate set on item 1
  are gone on item 2. Keep a queue-level `session = {volume, muted, rate}` captured from the first reads and re-applied
  through the actor after each entry's first media report (a new actor action `setVolume`; `rateRelative` exists). Test
  with a fake actor: set volume on item 1, advance, the next item receives it. See also VQ-12.6.
  [done 2026-12-03] The diagnosis was right and the tree was worse than the row said: `State` has always answered `volume`
  and `playbackRate`, and the card dropped BOTH on the floor, so it never even knew the numbers it was meant to carry
  across the boundary. Actor: `setVolume` and `setRate` (absolute, clamped), because the two relative steps cannot express
  "the level it had" — they step from whatever the NEW element holds and the element rounds each step, so a level replayed
  as steps drifts a little further every entry. Card: one queue-level `queueSettings` (volume/muted/rate) plus the applier,
  both outside `watchState`/`detachTransport` since every entry rebuilds those. Three rules, each one found by a failing
  check rather than by reading the code:
  (a) **An entry's opening answer is the provider default, not the owner.** The first version learned it and overwrote the
  carried level, so item 2 was "given" 1.0 — `settingsAnswered` marks the entries whose opening answer has been seen.
  (b) **An answer in flight when we write is not evidence.** A stale 1.0 arrived after `setVolume 0.7` and became item 3's
  level. The actor now reports `selfActionAt` (one stamp for a transport action or a settings write) and the card spends
  that answer instead (`settingsSettle`), armed synchronously at write time — arming it in the reply's `.then` was itself a
  race the test caught.
  (c) **The player that taught the session is never written back to** (`seededFrom`), and `settingsAnswered` and
  `settingsApplied` are two sets: folding them into one made the applier refuse item 2 because the learner had marked it.
  A muted element keeps the owner's volume (the provider writes 0 into it), so one muted item cannot mute the rest.
  `tests/video-settings-per-item.test.cjs` (11 checks) lifts the real functions and drives two entries; without the applier
  5 of 11 pass. VQ-12.6 (the wheel and the volume icon) is the UI on top of this and is still open.
  [stale transport reply subset; proven by fake only] `sendTransport` used to apply a delayed control reply to whatever
  player was current, including clock, pause/mute and session settings, or display an old refusal on the new entry.
  Replies and rejections now check the captured lease and browser before updating state or notices; synchronous
  optimistic control and valid current replies are unchanged. `video-transport-stale-reply.test.cjs` covers replacement,
  current success/refusal and stale failure; autoplay, single-player and volume/rate settings tests are neighbors.
  This is not an audible-autoplay fix. Owner Zen check: on a disposable queue issue a transport command and promptly
  change items, then check the new item's state and volume; do not share URLs or titles. Cross-process timing is unproven.
  A same-lease media change is also checked by the existing media id/browser/key/source identity contract used by rate
  and volume controls; a refreshed descriptor for the same media still accepts its reply. This remains fake-only.
  The media descriptor now also belongs to its actor document: after navigation it cannot target the replacement until
  a fresh poll, and transport, speed, volume and A–B seek replies from the former document cannot update current state.
  Colliding media IDs and identical URL keys are covered by deferred fake replies; actual Gecko navigation remains unverified.
  The separate `inspectQueueMedia` and `probeSeek` diagnostic seams now reject old-document answers; seek readback does
  not query a replacement player, and a null actor refusal cannot pass merely because the observed clock already equals
  the target. `video-diagnostic-document-ownership` tests deferred replacement and honest refusal with fake actors;
  a real Zen check is still needed, and the active seek probe must be used only on an owner-approved disposable queue.
  **[actor-local ID collision: fake-only fix; WAITING FOR TEST RESULT]** Each actor starts media IDs at 1; comparing
  only those numbers across players could learn a new player's default over the session and skip its settings write.
  Polling now scopes the answered/applied marks and seed identity to the actor's WindowGlobal, weakly retaining marks for
  a restored document; a per-write settle token prevents late replies stamping another document or session. The real
  poll and settings functions are driven with colliding IDs, same-document reattach/return, a new queue and deferred
  replies by `video-settings-actor-document.test.cjs`. The earlier `tests/audit-prototypes/video-settings-actor-id-collision.cjs`
  remains a deliberately red historical unscoped lift, not a test of the new poll integration. This is not proof of the
  owner's Zen audio cause. Owner check: in a disposable queue, set volume and speed on one item, advance and observe
  whether the next item retains them; report the states without URLs or titles. Gecko actor lifetime, muted starts and
  audible autoplay remain unverified.

  Separate fake-only hardening: the best-effort settings applier now consumes asynchronous actor rejections as well as
  synchronous exceptions, without retrying on every poll. This does not prove audible playback.
  **[HALTED: settings-write ordering]** A deliberately red fake timing prototype
  `tests/audit-prototypes/video-settings-ack-order.cjs` shows that a first write acknowledgement can admit a read
  taken before the second write and overwrite the carried rate. This is a counterexample under the fake's chosen
  interleaving, not evidence that Gecko can deliver that interleaving. The actor processes each control synchronously,
  but the available JSActor implementation inspected sends distinct queries and resolves individual promises; no
  conclusion about Zen's message ordering follows. A fix must also avoid permanently suppressing owner changes if a
  write never settles; do not guess a timeout or add a polling retry. The source-mute/session-volume ordering remains
  separately unverified.

- **VQ-1.30** [ME] Titles taken from tab labels carry noise. `playSiteGroup` and `handoffEntry` use `tab.label`, which can
  have a notification counter prefix like "(3) " and a " - YouTube" or " - Twitch" suffix. Strip those in one pure
  `cleanTabTitle(label)`. Test table including a title that legitimately starts with "(" and ends with "YouTube".
  **[done 2026-12-05]** `cleanTabTitle(label)` in the card: strips a 1-3 digit counter in parentheses and the exact
  " - YouTube" / " - YouTube Music" / " - Twitch" suffixes, in either order, in a loop; collapses whitespace; falls
  back to "Video" when nothing is left. Deliberately narrow: "(2024) A year in review" and "(live) A concert" keep
  their brackets, and "How YouTube works" / "A talk about YouTube - YouTube" keep their words. Used by all three paths
  that read `tab.label` (`siteGroupHasVideos`, `playSiteGroup`, `handoffEntry`), and `tests/video-tab-title.test.cjs`
  (6 passes) asserts no path keeps the raw label. Three existing harnesses slice those functions in isolation and had
  to carry the new helper — `video-continue-here`, `video-external-site-group`, `video-site-group-providers`.
- **VQ-1.33** [ME] [done 2026-12-03] Window resize cost, measured per event. Owner: "check for performance on all window
  resizes in different resizes". A window drag emits one `resize` per frame, so the question is work per event, not the
  cost of one handler. Surveyed all twelve `window` resize listeners in the tree and held each to "one pass per drag"
  with `tests/helpers/resize-harness.cjs` (a fake window with a counted rAF and a counted setTimeout, so a 40-event drag
  can be replayed). **Three were not coalesced:** the floating-panel `apply()` loop (**80 layout passes** for a two-host
  40-event drag — each pass reads the panel context, `sidebarSafeBounds()`, the notes reserve and the root rect, writes
  five attributes and up to three custom properties, with a `scrollHeight` forced layout in the middle), Settings'
  `updatePosition()` (the full sidebar-candidate walk plus five inline writes per event), and PanelPosition's window
  listener (`reposition()` beside the burst that already runs). All three now arm ONE frame per drag; the resize listener
  in PanelPosition is deliberately NOT routed through `triggerBurst()`, because that path defers work until a compact
  reveal ends and a window resize changes the space the panel is placed in — `panel-position-reveal` holds both halves.
  The other nine already coalesced and are now held by the same file: Video's `queueBigClamp`, the enlarged clone's
  160 ms settle, Notes' sheet `kick` (one frame + one trailing timer), Notes' `scheduleAllLayout`, the calendar big
  picture's settle, the menu-close-on-resize, Library's `schedule`, the hover reveal edge, PanelGeometry's edge flush,
  ZentralPanels' push sync and the widgets' measure. Tests: `tests/resize-per-drag.test.cjs` (8); reverting any one of the
  three fixes turns it red.
- **VQ-1.34** [ME] [done 2026-12-03] Window resize still does uncoalesced work in two places the harness cannot lift: the Boost
  widget's `scheduleMount` and the Notes calendar/agenda title cards (`window[act]("resize", …)`, one call per event).
  Both need the same one-frame guard, and both need a way to be driven without a live window — a spike, not a guess.
  **Done, and the two halves settled very differently** — which is exactly why the row asked for a spike rather than a
  patch. `tests/resize-leftovers.test.cjs` (5 checks) drives both through the VQ-1.33 drag harness.
  (a) **Boost `scheduleMount` was already coalesced.** Not a guess: the guard is `if (disposed || seatTimer !== null)
  return;` and the work is one 0 ms timer, so forty `resize` + forty `sizemodechange` events arm ONE seat, which a test
  now proves. The row's "uncoalesced" was an assumption; nothing was changed there.
  (b) **The cards' `position()` was the real cost, and it is in the ENGINE, not in Notes.** `createSidebarHoverCard`
  (`loader/ZentralRuntime.js`) hands `position()` to every consumer, and one call is two forced layout reads
  (`target` and `node` `getBoundingClientRect`), a `#navigator-toolbox` lookup, a `getBounds()` sidebar walk — the walk
  VQ-1.33 already measured as expensive — and two style writes. Forty events meant forty of those, during a drag, i.e.
  asking the browser where everything is while it is still moving. The engine now exposes `positionSoon()` (one rAF,
  later calls in that frame are a no-ops) and `hide()` cancels a pending placement. Measured in the harness: 40 calls →
  **1 frame**, and that frame does **2 rect reads + 1 bounds walk + 2 style writes** instead of 80/40/80.
  Three callers moved to it: Notes' agenda title card, Notes' hover card, and the Boost widget's own hover card
  (`ownListenSelf(window, "resize", …)` in `ZentralBoostWidget.js`, a third instance the row did not know about).
  `position()` stays public and exact because `show()` must place the card before it is painted; the test pins both doors.
  Two tree rules bit this work and are recorded: the rebuild changed `ZentralCompactHover.standalone.uc.js` (it embeds the
  engine), so its byte snapshot was updated **with a dated note**, the file's own precedent for "the module is unchanged,
  the embedded engine moved"; and reading `ZentralNotes.uc.js` directly broke `read-notes-source`, so the test goes through
  `readNotesSource()` like every other.
- **VQ-1.31** [ME] `playSiteGroup` silently skips pinned and essential tabs (`tab.pinned`, `zen-essential`). If a group's
  tabs are pinned, the button answers "No videos in this group" with no hint why. Count what was skipped and say it:
  "N pinned tabs skipped". Pref `video.queue.include_pinned`, default off. [OWNER-PASTE] first: a Browser Console
  snippet that copies how many tabs of each YouTube group are pinned, essential, sleeping and unsupported (counts only,
  no URLs).
  [done 2026-12-03] All three parts, and the pref took **seven** registrations, not the row's one: `preferences.json`
  (shipped default), `additional/video/preferences.json` (the form), `additional/video/settings.json` twice (the `schema`
  row the generator ships AND the `settings` category/section/owner row the consistency check demands),
  `extension/settings/layout.json` (the order — the build refuses a pref missing from it), `additional/video/standalone.json`
  (`preferenceOrder` — a second order list, caught by the build), and `pl.json`. Default off, read live, and a build
  without it reads as off.
  The code is three small pieces rather than a patch: `queueIncludePinned()` (the pref), `siteGroupMemberDecision(tab,
  includePinned)` (the whole policy in one answer — a tab that is both pinned and essential reports PINNED, because the
  owner reads a count and not a taxonomy) and `siteGroupSkipNotice(pinned, essential)` (the sentence, built with the
  number because this module's `t()` takes plain text and does no `{count}` substitution — the same shape
  `noteQueueNotice` already uses). The count is taken in the SAME loop that builds the queue: a second walk could
  disagree with the first if a tab closed between them, and the owner would be told a number the queue does not match.
  The row's own bug is now one line: an empty queue WITH a count says "N pinned tabs skipped · Pinned tabs are skipped:
  include them in Video settings" instead of "No videos in this group", and a press that queued some and left some behind
  says both. `siteGroupHasVideos` asks the same decision, so the button's title promises exactly what the press will do.
  `tests/video-pinned-skip.test.cjs` (6 checks): the pref's registrations, the decision table driven, the single loop, the
  empty case, and the sentence for 0/1/N and for pinned+essential together. **1 of 6 without the change.**
  Two notes for whoever reads this later: the hint sentence carries no quotation marks on purpose (this file's `t()`
  strings are double-quoted literals and `settings-language` reads them as such, so a quoted setting name reported as an
  unused Polish entry), and the VQ-4.7 test that recorded "VQ-1.31 will change this line" was updated to record what VQ-4.7
  still owns (the read is used for every member that passes the decision).
  **Still open, [OWNER-PASTE]:** the counts. Paste in the Browser Console:
  `(()=>{const g={};for(const h of document.querySelectorAll("[data-site]")){if(!h.matches("zen-folder, .zen-folder"))continue;let p=0,e=0,s=0,u=0,n=0;for(const t of h.parentElement.querySelectorAll("tab")){if(t.getAttribute("zsg-group")!==h.getAttribute("data-label"))continue;n++;if(t.pinned)p++;else if(t.hasAttribute("zen-essential"))e++;else if(t.hasAttribute("pending")||t.hasAttribute("discarded")||t.hasAttribute("zen-dormant"))s++;else u++;}g[h.getAttribute("data-label")||"(unnamed)"]={tabs:n,pinned:p,essential:e,sleeping:s,awake:u};}copy(JSON.stringify(g,null,1));return "copied"})()`
  — counts only, no URLs. What it answers: whether the pinned case is common enough on this machine to matter, which is
  the one thing in this row that a test cannot tell me.
- **VQ-1.32** [ME] Unflushed position on release. The Notes embed reporter writes a position every 5 s, and a release
  (queue start, close, navigation) drops the last interval. Flush one final read in `onRelease` through the same
  reporter, best effort, no new timer. Test with a fake lease. See also VQ-1.13.
  [done 2026-12-03] The loss was the whole interval, not a rounding error: switch note or close 4 s after a write and
  those seconds were gone, and a watch shorter than the first 5 s delay stored nothing at all. `startResumeReporting`
  now returns a named `stop` carrying `stop.flush()`, and `onRelease` calls `stopReporting?.flush?.()` **before**
  `stopReporting()` — a stopped reporter cannot read, and release is the last moment the position is knowable.
  Three things the test forced, each found by a failing check rather than by reading the code:
  (a) **`arm()` is the guard, not `tick`'s tail.** "No new timer" cannot be checked where I first put it: the sync
  `miss()` path arms *before* `tick(true)` returns, so a final read on a player that answers nothing scheduled a 5 s
  retry on the way out. The guard went to the one place a timer is created (`if (stopped || final) return;`).
  (b) **A final read does not miss.** A retry with no timer would be a dangling counter, so `final` also skips `miss()`;
  a final read that answers nothing stores nothing and says nothing, which is what "best effort" means.
  (c) **`flush()` reports "did I try", not "did the player answer".** The read is a promise, so a synchronous `true`
  cannot mean the player answered. It returns `false` only for a stopped reporter or a read already in flight — in
  which case it does nothing, because that read will report its own answer and a second would store the same second
  twice. No logging: a release is not a place to shout.
  `tests/notes-resume-flush.test.cjs` (6 checks) lifts the reporter into a fake clock; **0 of 6 pass without the
  change**, 6 of 6 with it. The `video-skip-failed` check that asserted the old `return () => { stopped = true;` shape
  was updated to the named-stopper rule it was really stating, and gained a check that the flush cannot stop the
  reporter.

**All three in `tests/media-resume-contract.test.cjs` (6 passes)**, which boots the real loader with a fake clock:
surface switch resumes at 300; two videos keep two positions; a Twitch VOD resumes with `time=0h8m20s`; a live channel
stores nothing; the 0-in-the-window read is ignored while a real 0 after it clears the point; and six duration
boundaries (last 10 s, past the end, 95 %, 80 %, exactly 10 s, 11 s before the end).

- **VQ-1.35** [BUG, ME] Video UI uses duplicated-looking icons for different actions (owner report): inventory the
  actual queue/card controls in normal, Big and fullscreen states, including tooltips and accessible names. Do not assume
  which icons or remove an action from the report alone; distinguish intentional same-action affordances from different
  functions sharing a glyph. Give distinct actions distinguishable icons and accurate, translated accessible names and
  tooltips, preserving actions, keyboard access, enabled/disabled states and layout. Test the affected controls and a
  neighboring same-action path; fake-only checks do not prove visual legibility. Owner Zen verification should identify
  remaining collisions by control function, without video titles or URLs.

  **VQ-1.35 investigation/fake subset:** the shared queue card uses ‹/› for both ten-second edge seek and speed
  stepping, different actions. Speed now uses −×/+×; their existing translated speed titles and aria labels remain.
  In Big, the card's return-to-sidebar icon was ⤢, visually similar to fullscreen ⛶; it now matches the separate
  queue view's ⇤ for the same return action. The sidebar Big entry still uses ⛶; Big's fullscreen entry uses ⛶,
  but they are not the same state/action. Poster and toolbar ▶ both play; the fullscreen head exit and fullscreen
  switch exit share one state machine. Queue close and per-item remove use ✕ in different regions with distinct labels;
  cancel-next now uses ⊘ instead of the same ✕ as close, keeping its existing translated tooltip and accessible name.
  Clear-watched used ✗, visually close to the ✕ queue-close action despite doing something different; it now uses ✓−,
  retaining its existing translated title and accessible name and its More-row placement. Fake card and mark-clearing
  neighbors pass; check the new glyph's legibility at narrow and Big sizes in Zen before claiming it resolves the report.
  Owner identification and real legibility remain open rather than assuming every collision is resolved. `tests/video-one-slot.test.cjs` checks glyphs, accessible names, seek and lease in a fake; speed and
  fullscreen neighboring tests cover their actions. **Proven by fake only.** Owner: in Zen report remaining confusing
  icons by function and mode (no titles, URLs or screenshots with private content).

- **VQ-1.36** [BUG, ME] Embedded video player's top bar is unreadable, even more so in fullscreen (owner report).
  Investigate actual top bar, styles, zoom, clipping, contrast and layout in normal, Big and fullscreen; distinguish our
  header from provider-drawn controls rather than assuming the cause. Improve readable text and controls at narrow and
  fullscreen sizes without hiding needed status, losing title/accessibility semantics, intercepting the provider player,
  or adding a second playback surface. Test layout/style logic and neighboring Big/fullscreen controls; fake tests do not
  establish rendered readability. Owner Zen visual check is required, without sharing titles or screenshots containing
  private content.

  **VQ-1.36 source/fake subset:** the queue-owned header used 10px text, 11px in fullscreen, and Big's absolute
  drag strip and size controls were positioned over that same top band; provider chrome is a separate remote document
  with independent `applyQueueZoom` (0.62 sidebar / 0.75 Big, subject to size/zoom), and its actual appearance is not
  established. The queue header now uses 12px text, reserves a 24px Big drag/size band, and uses 14px white on opaque
  #111 in fullscreen; title truncation/full title and unbroken position remain. No browser or provider controls moved.
  CSS/source tests and neighboring Big placement/fullscreen/one-slot tests are **proven by fake only**. Owner: check the
  queue header and provider's own header separately in normal, narrow, Big and fullscreen, including drag/exit and long
  titles; report which surface is unreadable without sharing titles, URLs or private screenshots. Remains open for Zen.
  Follow-up static audit: the queue title ellipsizes with its full text in a tooltip; position does not shrink; Big
  reserves its drag band; fullscreen sets explicit white text on opaque #111. The existing tests check declarations, not
  rendered contrast, clipping or provider pixels. No further safe CSS change is established from source alone; wait for
  the separate queue-header and provider-header observations above rather than changing zoom or overlay behavior blindly.

- **VQ-1.37** [BUG, ME] Embedded video player in fullscreen should take the whole screen; current UI is too visible
  (owner report). Hide fullscreen chrome/controls when not needed and reveal them on hover, while preserving playback and
  one managed video player. Investigate actual fullscreen geometry and the existing fullscreen owner first; do not guess
  that browser toolbar, provider UI or queue chrome is the cause or forcibly move a live browser. Provide discoverable
  keyboard/focus and touch access, Escape/exit fullscreen, and keep controls visible while focused or interacted with.
  Preserve normal/Big layout, audio-only, captions, pointer delivery over the remote browser, and owner-selected state.
  Performance is an acceptance criterion: no continuous polling, animation or per-frame JavaScript; reuse existing
  mechanisms where safe, measure idle and hover costs against the existing fullscreen baseline (VQ-3b.4), and clean up any
  bounded listener/timer on exit, unload and close. Fake tests cover layout/state/cleanup and neighboring fullscreen,
  keyboard, audio-only and player ownership; they are not Gecko or performance proof. Verify full-screen coverage,
  reveal/hide, focus/touch and idle/hover cost in Zen with privacy-safe observations.

  **[owner result on bc0d83d]** Viewport/card 2560×1440; stage/browser 2552×1269; header 34 px, controls 30 px.
  The owner confirms the window fills the screen but the video does not because UI remains visible. These are element
  boxes, not provider-picture pixels. This establishes the chrome-space issue on that run; pointer delivery, touch/focus
  reveal, autohide safety and idle/hover cost are still unmeasured. Do not hide the only reliable exit by guessing.
  **[WAITING FOR TEST RESULT: pointer delivery]** In a disposable queue's Big fullscreen, paste
  `tests/console/video-fullscreen-pointer-probe.js` in Browser Console. Move over the queue header during HEADER, then
  over the picture after PICTURE is printed (8 seconds each); do not click. Share the copied count-only line and whether
  you could perform both phases. The probe installs one passive window listener and unload cleanup for at most 16 s,
  does not log coordinates or titles, and can be cancelled with the command in its header. Fake tests cover counts,
  cleanup, replacement, abort and privacy, not Gecko event delivery or performance. Zero counts alone cannot prove that
  a movement occurred or that a reveal control would work. Separately observe keyboard/touch access and fullscreen cost.

  **VQ-1.37 placement subset; proven by fake only:** entering fullscreen removes `data-big-moved` because its
  more-specific placed-window CSS would override the fullscreen rectangle. `applyQueueBigRect` could set it again from
  Reset or a delayed geometry callback while fullscreen was active. It now refuses all placement writes in that state;
  normal Big placement still works. `video-fullscreen-placement-guard` and the existing fullscreen/placement/one-slot
  neighbors test the branch, exit and single-player logic only. On a disposable queue in Zen, check entering/exiting
  fullscreen and (if reachable) Reset without losing full-window placement; don't share titles or URLs. This does not
  prove fullscreen picture coverage, hover reveal or real Gecko performance.

  **VQ-1.37 halted pending live evidence:** `queueFullscreenSwitch` delegates to the existing enlarged controller or
  uses its ownership-aware fallback; it restores placement on exit. CSS gives the card 100vw × 100vh, but the header,
  stage, seek and toolbar remain flex siblings, so a full-window card does not prove a full-window *picture*. A remote
  browser may consume pointer movement; hiding the existing always-visible exit or overlaying the browser would risk
  making exit/reveal inaccessible, especially for keyboard/touch. Do not implement a guessed hover mechanism before
  actual delivery, geometry and cost evidence. `tests/console/video-fullscreen-geometry-probe.js` is a passive one-shot
  measurement of viewport/card/stage/browser and chrome boxes; test is **proven by fake only**. Owner: with an existing
  queue in Big fullscreen, paste it and share the copied numbers plus whether the picture fills the screen; no titles,
  URLs or private screenshots. Also report whether moving over the player reaches queue controls and whether touch/focus
  can reveal them. Compare with the pending `tools/console/fullscreen-cost.js` phases; no performance claim yet.

### Phase 2. One parser, one add model

- **VQ-2.1** [ME] Pure function `canonicalMediaKey(url)` in Video and in Notes (two copies) plus a contract test that runs
  the same URL table through both. Keys: `yt:<id>`, `tw:c:<channel lowercase>`, `tw:v:<id>`.
  **[done 2026-12-05]** Two verbatim copies (Video sits at the top of its queue code, Notes just above
  `parseYouTubeUrl`) and `tests/media-canonical-key-contract.test.cjs` (7 passes) runs one 36-address table through
  both: they must agree with each other *and* with the table. Three findings while writing it:
  (a) `videoseries` and `live_stream` are 11 characters, so the new function also accepted them until the mode set
  was added — the same trap VQ-1.1 fixed, one layer down; (b) Notes' `parseTwitchUrl` accepted a one-word path as a
  channel without consulting Twitch's reserved list, so a note embedding `twitch.tv/directory` built a player for a
  channel that does not exist while the Video card refused the same link — it now asks `canonicalMediaKey`;
  (c) a sixth test asserts the *verdict* rather than the text: whatever Notes can embed, the key must name.
  `tests/helpers/boot-video.cjs` and `tests/helpers/read-video-source.cjs` are new (the seam is filled at the end of
  the module's setup, so a suite has to call the registered `init()`), modelled on `ow-113-video-source-tab`.
- **VQ-2.2** [ME] Dedupe by canonical key everywhere (start, add, `playlistNoteBody`, `noteQueueEntries`). The old
  raw-URL check treated `youtu.be/X` and `youtube.com/watch?v=X` as different videos. Pref
  `video.queue.allow_duplicates`, default off. A skipped duplicate shows the notice "Already queued".
  **[done 2026-12-05]** Key-based de-duplication in all four places: the Video add model (`planQueueAdd`), the Notes
  merge (`noteQueueEntries`), the saved-playlist writer (`playlistNoteBody`), and `watchQueue.start` (which now shares
  the planner). `tests/media-queue-dedupe.test.cjs` (5 passes). Two things found on the way: `noteQueueEntries` had an
  early `return list` for a note with no embeds, so a note made only of list lines never reached the de-duplication at
  all — the shortcut is gone; and the notices were counting duplicates and unplayable items into one sentence, which
  is useless at the moment it is read, so `queueAddNotice` now says "Already queued" (or "N are already queued") for
  duplicates and keeps "N of M cannot be played" for the rest. `video.queue.allow_duplicates` (default off) is plumbed
  to the planner; the pref itself is declared in the next chunk, with VQ-2.9's other prefs.
- **VQ-2.3** [ME] YouTube parsing: accept `music.youtube.com/watch?v=`. Read `t=` and `start=` (seconds or `1h2m3s`)
  into `entry.startSeconds` and pass it to `openWatch`. A saved resume checkpoint wins over it. `/clip/` gets a reason
  code, not a silent null.
  **[done 2026-12-05]** `music.youtube.com` was already in the host list (VQ-2.1's key and the entry gate agree on it);
  the time was the missing half. `startSecondsFrom(url)` reads `t=`/`start=` as seconds (`≤ 86400`) or `1h2m3s`, and the
  entry carries `startSeconds`. `playWatch` passes `entry.startSeconds` when the caller asked for nothing specific, and
  `resumeURL` in the loader now gives a STORED point priority over it — the owner's own place beats the author's "start
  here" — which is a behaviour change in the loader and has its own assertion in `media-resume-contract`.
  `youtube.com/clip/…` answers `clip`. `tests/video-start-time.test.cjs` (7 passes).
- **VQ-2.4** [ME] `watch?v=X&list=PL...`: play X only and show the one-line notice "Playlist link: playing this video
  only" until VQ-9 exists. `/playlist?list=` gets a reason code. See also §8 Q16.
  **[done 2026-12-05]** `playlistLinkNote(url)` (pure, YouTube hosts only) and one notice from `start()`, shown only
  when the batch is genuinely a playlist link rather than a site group. The sentence is in `pl.json`. `/playlist?list=`
  already answers `playlist-url` from VQ-2.7. `tests/video-playlist-link-notice.test.cjs` (4 passes).
- **VQ-2.5** [ME] Twitch: read `?t=1h2m3s` on VODs. Extend the reserved top-level paths with `dashboard moderator u team
  login signup embed clips bits gift redeem broadcast`, and remove the duplicate `jobs`. Test: no duplicates, every
  reserved name is rejected as a channel.
  **[done 2026-12-05]** No code change was needed beyond what VQ-2.1 already did: the shared `MEDIA_KEY_TWITCH_RESERVED`
  Set contains all twelve names the task lists, has no duplicate `jobs`, and `startSecondsFrom` reads `?t=1h2m3s` on
  VODs (VQ-2.3 shipped the reader for both providers). A task that turns out to be already true still gets its test
  (`tests/video-twitch-reserved.test.cjs`, 5 passes) and its TODO note, so "done" is backed by an assertion rather than
  by a reading. The test walks all 38 reserved names, checks for duplicates in the source, and checks that a channel
  page (`/<chan>/videos`, `/about`, `/schedule`) is still refused.
- **VQ-2.6** [ME] Twitch clips (`clips.twitch.tv/<slug>`, `twitch.tv/<chan>/clip/<slug>`): add only if the managed player
  allow-list can take a clip embed host with a test. Otherwise give a "clip not supported" reason code. Do not weaken the
  allow-list. See also VQ-1.12.
  **[done 2026-12-05] Supported, deliberately.** The allow-list gained ONE prefix, `https://clips.twitch.tv/`, with its
  own parameter set (`clip` 1-100 word characters, anchored — no dots or slashes, so a traversal cannot be spelled,
  plus the `parent`/`autoplay` the queue already sends). Nothing on the `player.twitch.tv` or YouTube rules was
  relaxed. Both address shapes give ONE key `tw:clip:<slug>`, so a clip cannot be queued twice; the entry builds
  `clips.twitch.tv/?clip=…&parent=player.twitch.tv&autoplay=true`; and Notes can embed a clip in the same two shapes.
  `tests/video-twitch-clip.test.cjs` (7 passes) asserts the allow-list accepts the player URL and rejects seven near
  misses (traversal, duplicated key, wrong parent, missing autoplay, the old `/embed` path, an extra parameter, http).
  YouTube clips stay refused with reason `clip`: there is no embed for one the queue may build. **The shared contract
  test earned its keep here** — I changed the Video copy of `canonicalMediaKey` and not the Notes copy, and
  `media-canonical-key-contract` failed with the two concrete rows before any other suite noticed. Three tables that
  had asserted "clips are refused" were updated to the new policy on purpose, not to make them pass.
- **VQ-2.7** [ME] `explainEntry(item)` returns a reason code: unreadable, not-https, playlist-url, channel-page,
  reserved-path, unsupported-host, clip, bad-id. `watchEntry` uses it. Test table.
  **[done 2026-12-05]** `explainEntry(item)` returns `{ok, reason, detail, key}`; `ENTRY_REASONS` is the declared
  vocabulary; `watchEntry` now *delegates* to it and only builds the player URL, so the refusal and the reason cannot
  drift (the test asserts `watchEntry` does not repeat the host tests). `detail` is host + path, capped at 80
  characters, never a full URL with a query. `tests/video-entry-reasons.test.cjs` (5 passes) with a 23-address table.
  The old free-text console messages are gone: the console now reads `watch queue · bad-id https://…`, which is the
  same word the notice uses. `tests/video-embed-id-guard` and `video-playlist-in-big-video` were updated to the codes
  (both had asserted the sentences).
- **VQ-2.8** [ME] Unlabelled entries get numbered placeholder titles ("YouTube video 3"), never the URL path. Applies to
  Notes (`noteWatchEntries`) and the Video card. See also VQ-7.3.
  **[done 2026-12-05]** Video: `placeholderTitle(provider, position)` + `entryTitle(item, key, position)`, and
  `watchEntry` no longer falls back to `u.pathname` (a queue row literally read `/embed/…`). Notes: `cleanEmbedLabel` +
  `embedPlaceholder`, used by the tree walk AND by the line reader, so twelve bare `![](…)` lines are twelve different
  rows instead of twelve called "Video". The number counts only the UNNAMED entries, so a labelled one does not leave a
  gap ("A talk", then "YouTube video 1"). `tests/media-placeholder-titles.test.cjs` (6 passes).
  Four existing suites had to carry the new helpers into their slices (`video-embed-id-guard`, `video-playlist-note`,
  `video-playlist-roundtrip`, `notes-one-queue`), and two of them asserted the old shared `"Video"` fallback — both
  now assert the numbered names, which is the point of the task.
- **VQ-2.9** [ME] FOUNDATION: `queueAdd(entries, {where: 'end'|'next', playNow:false})`. It appends or inserts after the
  current entry into a running queue, creates the queue when none exists, never restarts the player, applies dedupe, the
  200 cap and the skipped notice, and returns `{added, skipped}`. `watchQueue.start` becomes close-old-queue plus
  `queueAdd`. All later add entry points use it. `start()` on a running queue must not destroy it silently: if watched
  marks or a custom order exist, show an undo notice that restores the previous queue.
  **[done 2026-12-05]** `watchQueue.add(items, {where, playNow})` and a pure `planQueueAdd(current, incoming, opts)`
  (de-duplication, the 200 ceiling via `capQueueEntries` — the number lives there, not in a second copy — and one
  notice), plus `insertQueueEntries(items, entries, where, index)` which decides placement and how far the queue's own
  index moves. `start()` is now the same planner from an empty list, so "why is that line missing" has one answer for
  both paths. `tests/video-queue-add.test.cjs` (16 passes), `tests/video-queue-cap.test.cjs` updated to follow the cap
  into the planner. Two details worth knowing: inserting `'next'` never restarts the player — only `watchIndex` moves,
  the lease and the browser are untouched — and a negative index is clamped to 0 because `splice(-4, 0, …)` counts from
  the end and would have inserted in the wrong place (the first test run caught exactly that).
  **Not yet done in this item:** the undo notice for `start()` over a running queue with watched marks or a custom
  order. It needs the marks themselves, which are VQ-2.9's companion item in Phase 6 (watched state); starting a queue
  today still replaces the old one silently, as before this commit. Split off as **VQ-2.9b** below rather than left
  implied.

- **VQ-2.9b** [ME] Split out of VQ-2.9 (written 2026-12-05): `start()` over a running queue with watched marks or a
  custom order replaces it silently. Keep one level of "queue before the start" and show an undo notice that restores
  it; a manual add to the new queue clears the undo. Depends on the watched marks from Phase 6, so it lands with them.
  **[done 2026-12-05]** The marks already exist (`entry.watched`, the ✓ in the list), so the dependency was smaller than
  this note assumed. `queueWorthKeeping(items, customOrder)` decides whether there is anything to lose (a mark, or an
  order the owner made); `keepQueueForUndo(items, index)` copies the entries and the position; `undoQueueStart()`
  restores both, clamped, one level only. `queueOrderTouched` is a real flag set by a shuffle and by a hand move, not a
  guess from `listRevision` (my first draft did exactly that, which would have offered an undo after every add). `start()`
  snapshots BEFORE it replaces the list, and the notice row's new `undo` button (same shape as the existing `resync`)
  appears with "Queue replaced · Undo". Any later change — jump, move, shuffle, add — drops it.
  `tests/video-start-undo.test.cjs` (7 passes). `tests/tab-close-continue` had a 900-character window around `start()`
  that stopped covering the method once it grew; it now finds the whole method by braces. Both sentences and the two
  outcome notices are in `pl.json`.

### Phase 3. The embed must autoplay, no manual click

- **VQ-3.1** [ME] A queue started by a user gesture (the group button, "Play embeds in Video", the ↪ button, a menu
  entry) opens the player immediately. The poster state only for: a restored queue, Game Mode, or an explicit
  `{poster:true}`. Test: gesture start opens a lease; `{poster:true}` does not.
  **[done 2026-12-06]** One rule, `startWantsPlayback(opts)`, and the marker is the `source` descriptor every gesture
  entry point already passed: `{source:{group}}` (site-group button), `{source:{noteTitle}}` (both Notes rows),
  `{source:{tab}}` (the tab menu item and a pasted address). `{poster:true}`, `{restored:true}` and Game Mode
  (`zen.workspace.zentral.boost.game_mode`, read live in try/catch) keep the poster; the console's `{autoplay:true}` is
  unchanged. Notes changed from `{autoplay:true}` to the gesture marker, which is the owner-visible part of this fix:
  "Play embeds in Video" used to open a poster. `tests/video-gesture-autoplay.test.cjs` (5 passes, red against the old
  `arguments[1]?.autoplay` line with `{"group":"Watch later"} must open the player, not a poster`).
- **VQ-3.2** [ME] Autoplay diagnostics: after each `openWatch`, within 3 clock reads, record
  `playing | paused-at-start | no-media` in `watchQueue.state().autoplay`. Log
  `[Zentral video] watch queue · autoplay blocked` once per session. Add it to `tests/console/live-video-test.js`.
  **[done 2026-12-06]** `state().autoplay` is `{result, reads}` for the open entry and `null` for a poster queue, so
  "no answer yet" and "no media" cannot be confused. The three answers have three fixes, which is the whole point:
  `playing` (nothing to do), `paused-at-start` (autoplay blocked: one `watchFailed` line per session, which is the line
  the owner already filters for), `no-media` (unavailable/region/age: **not** an autoplay problem and never warns).
  A missing element in the **first** read is the page still loading, so `no-media` only settles on the third read while
  the other two are decided at once — found by the test, not assumed. The catch-up reads come from `schedulePoll`'s
  existing self-rescheduling read (it continues while the answer is open, so it is one read at a time and stops on its
  own); no new timer. `tests/video-autoplay-diagnostics.test.cjs` (7 passes, registered in `fake-vs-real`; red when the
  three-read rule is removed).
  [current-state recovery 2026-12-02; proven by fake only] The initial autoplay answer is deliberately retained, while
  current entry state uses observed late media and current pause/clock instead of showing a stale no-media or paused-at-start
  notice. `video-autoplay-diagnostics` and `video-skip-failed` cover late media, user-started playback and cancelled skip;
  real Zen needs confirmation. This does not fix audible playback or change autoplay policy.
- **VQ-3.3** [ME] Carry user activation to the embed's browsing context: when the embed first reports media, call
  `browser.browsingContext?.notifyUserGestureActivation?.()` inside try/catch. Test with a fake context that records the
  call. The result shows in VQ-3.2's field.
  **[done 2026-12-06]** `carryUserActivation(browser)` runs on the read that first reports media for that browser, once
  per player (keyed by the browser, reset with the entry), never on a poster, never twice per player, and swallows a
  refusal or a missing door so the clock cannot be broken by an autoplay convenience. It is deliberately fire-and-forget:
  whether it worked is read from `state().autoplay` (VQ-3.2), not claimed here.
  `tests/video-user-activation.test.cjs` (6 passes, registered in `fake-vs-real`; red when the call is removed).
  [owner test prepared; fake-only guard, not a playback fix] `tests/console/video-delayed-autoplay-probe.js` is an opt-in
  active probe: open a disposable YouTube queue entry that is paused with observed media in normal (not Big/fullscreen)
  view; close other audio in that embed, then paste the script. Pasting does not start playback. The temporary panel's **Start delayed media** button invokes
  `notifyStartDelayedAutoplayMedia()` on that queue browsing context and may start its delayed media, including sound;
  **Cancel** or waiting 60 seconds invokes nothing. Only press Start if willing to allow that playback. Share the copied
  report and whether audio played; no URLs, titles or screenshots. After five seconds it removes itself and reports only
  bounded queue facts; it changes no permission, mute setting or queue. Lease/document/session guards and cleanup are
  fake-tested, not proof of Gecko behavior. It deliberately does not test automatic next-item playback.
  [probe hardening; fake only] A stale second click cannot cancel the active sample or issue another activation; if the
  native call throws or sampling cannot be scheduled, the report says activation was attempted and playback must be checked.
- **VQ-3.4** [ME] If autoplay is still blocked: start muted through the actor and show the existing speaker button as
  "unmute". Pref `video.queue.autoplay_fallback_muted`, default on. Never raise volume automatically.
  [owner observation 2026-12-02] YouTube needs a click to start; our play button starts without audio, whereas a provider video click can correctly initialize and work. At end the queue selects the next video, but that next video again needs a
  click; our play button again starts it silently. Twitch seems somewhat better, but the audio rule still applies. This is
  observational, not a diagnostic paste: the provider's actual mute state and autoplay rejection were not measured. The
  actor's existing `toggle` already retries a rejected audible `play()` muted; that is a plausible mechanism, not proven
  to be the cause of this run. A default-on automatic muted fallback could make the reported silent experience worse;
  investigate activation, observed mute and policy first, keep user mute/volume choices intact, and do not claim a fix.
  [owner result on bc0d83d] Our play button starts the video muted; the owner can then press our speaker button to
  restore audio. This confirms a manual recovery path for that run, not that automatic audible autoplay works or why the
  browser/provider muted it. Keep automatic unmute and permission changes unimplemented without further evidence.
- **VQ-3.5** [ME] Only if the owner still reports blocked autoplay after 3.3 and 3.4: an `autoplay-media` allow
  permission for `youtube-nocookie.com` and `player.twitch.tv` through `Services.perms`, behind a pref, default off,
  removed again when the pref turns off or the mod is uninstalled. **Write it as a TODO item only; do not build it before
  the owner asks.**
  [owner observation 2026-12-02] The owner suspects an autoplay permission that permits video but blocks sound; the
  permission cause is not proven. Firefox documents Block Audio, Block Audio and Video, and Allow Audio and Video
  (https://support.mozilla.org/en-US/kb/block-autoplay); Zen's effective setting, relevant embedded principal and outcome
  remain unverified. Investigate read-only first; do not alter global defaults or site permissions as a diagnostic, and
  preserve any pre-existing user permission if a future explicitly authorized implementation is designed.
  A passive owner probe is ready: paste `tests/console/video-autoplay-policy-probe.js` with the queue player open before
  clicking, then again after our play button; share both copied lines and picture/audio observations, not titles or URLs.
  It reads only the autoplay default, the active queue's top-principal lookup and bounded queue state; it does not change
  permissions or playback. Its updated report includes last actor-observed mute and zero/positive volume, not a guarantee
  of audible output. It cannot establish the effective nested-frame policy, rejection cause, or whether an exception would
  fix playback. Fake-only tests cover privacy/ownership; real Zen output of the updated probe is still needed.
  [owner result received] YouTube before click: `provider=youtube default=1 permission=0 autoplay=paused-at-start paused=yes clock=zero`.
  After provider click: `provider=youtube default=1 permission=0 autoplay=paused-at-start paused=no clock=positive`;
  owner reports audio plays. After our play button: the same bounded output; owner reports no audio. The autoplay result
  is the first-read classification, not a current playing/mute status. The lookup alone does not prove the cause, the
  media mute state, or nested-frame policy; investigate the contrasting click paths without changing permissions.
  [diagnostic subset 2026-12-02; proven by fake only] Public queue state now exposes last observed muted/volume values
  only after media is observed, otherwise null; the updated probe emits only mute and zero/positive/unknown level. For
  comparison, paste the updated probe after a provider click with sound and separately after our play button without sound,
  waiting for the clock poll first; share copied lines and sound observations, not URLs or titles. It adds no control,
  permission write or timer and does not change playback. Zen audio behavior and cause still need verification.
  [owner follow-up] The owner pasted the updated probe against the older installed mod, without updating the mod. Before
  clicking it reported `paused=yes clock=positive muted=unknown volume=unknown`; after our silent play button and after
  the provider click with sound both reported `paused=no clock=positive muted=unknown volume=unknown`. The unknown values
  are expected when the older mod does not expose those fields, not evidence that the media is unmuted or volume is zero.
  To compare observed audio state, update the Video mod to the new source/standalone build and restart Zen, then repeat
  both click paths after the queue clock has polled. Probe-only updates cannot provide the new state fields.
  [owner updated-mod result] Before clicking: `paused=yes clock=zero muted=no volume=positive`. Our play button produces
  `paused=no clock=positive muted=yes volume=positive` and no sound; a click on the provider player produces
  `paused=no clock=positive muted=no volume=positive` and normal sound. This establishes a mute-state difference in these
  observations, not the exact cause. The actor's `toggle` retries a rejected `play()` muted, a matching code path, but the
  rejection itself was not observed. The opening autoplay result remains `paused-at-start` by design.
  Research: current upstream Gecko's chrome BrowsingContext WebIDL exposes `notifyStartDelayedAutoplayMedia`, not the
  existing `notifyUserGestureActivation` method; its implementation activates a WindowContext and starts delayed media:
  https://github.com/mozilla/gecko-dev/blob/master/dom/chrome-webidl/BrowsingContext.webidl and
  https://github.com/mozilla/gecko-dev/blob/master/docshell/base/CanonicalBrowsingContext.cpp. This is upstream source,
  not proof of the owner's Zen API or behavior; starting delayed media or granting activation is not a read-only action.
  Updated passive probe reports only whether those two methods exist, without calling either. Verify Zen and evaluate
  user-gesture scope, other delayed media, explicit mute, queue advance, policy and teardown before a playback change.
  [owner Zen result] With a YouTube video playing audibly in Big mode, the passive probe reports
  `gesture-method=no delayed-method=yes` (also `default=1 permission=0 autoplay=paused-at-start paused=no clock=positive
  muted=no volume=positive`). This confirms availability in that observed context, not what invoking the delayed-media
  method would start or whether it would make a fresh entry audible. The old activation method is absent in this run, so
  the existing optional call cannot carry activation there. The replacement is not interchangeable with a no-op: Gecko's
  implementation starts delayed media, and calling it before a toggle can race playback and turn a play into pause.
  Investigate a user-gesture-only, identity-guarded play path with explicit mute preservation, no global permission writes,
  no unsolicited resume, and no extra player. Keep queued next/advance behavior and intentional pause/mute tests adjacent;
  verify in Zen before claiming the audio issue fixed. The owner cautions to make playback changes carefully.
- **VQ-3.6** [ME] Auto-advance countdown: after `ended`, the next item starts after `video.queue.advance_delay` seconds
  (default 3, range 0 to 10) with a ✕ icon notice that cancels. One one-shot timer, cancelled on close.
  [done 2026-12-02] Implemented as `zen.workspace.zentral.video_preview.queue_advance_delay`, default 3, range 0–10;
  one one-shot plus the existing poll, cancelled on close/unload/new playback or ✕. Proven by fake only; real Gecko
  playback and cancel need owner verification. See the execution index for stale callback and neighbor coverage.
  VQ-1.35 later changed the cancel icon from ✕ to ⊘ to distinguish it from close; its label and cancellation behavior
  remain the same. Use ⊘ in the current Zen check rather than the historical glyph in the original requirement.
- **VQ-3.7** [ME] Pref `video.queue.autoplay_next`, default on. Off means the next item shows as a poster.
  [done 2026-12-02] The exposed `zen.workspace.zentral.video_preview.queue_autoplay_next` defaults on; off selects a
  poster rather than opening the next item. Fake-only proof; owner check of real playback remains outstanding.
- **VQ-3.8** [ME] Background window delay: `pollDelay()` returns 5000 ms when `document.hidden`. Return 1000 ms when
  `duration - time < 8` even if hidden, so the next item is not late. Still one read at a time. Test `pollDelay`.
  [done 2026-12-02] Finite non-live VOD near-end clocks use 1 s while hidden; normal hidden clocks keep 5 s. Fake-only
  boundary and neighboring cadence proof; actual background timing still awaits a live check.

### Phase 4. Send the playing video to the queue (also fixes the missing ↪ "Continue here" button)

Cause found in the code: `canContinue()` returns false, and the sidebar hides ↪, when ANY of these is true: a queue
exists, a managed player exists, the source is paused, the tab is muted, the tab is a container tab, the source is a
panel, the tab is discarded, the URL is not a plain watch/live/channel URL, or a handoff is busy. The button then
vanishes with no explanation.

- **VQ-4.1** [ME] Pure `whyNoHandoff(source)` returns a reason code for every branch of `handoffEntry` and `canContinue`.
  Test table, one row per branch.
  [done 2026-12-03] One function, fifteen codes, and no DOM in it: `whyNoHandoff(s, options = null)` sits immediately
  before `handoffEntry` and returns `null` or one of `tab-gone`, `browser-changed`, `panel`, `tab-closing`, `not-video`,
  `paused`, `sleeping`, `discarded`, `tab-muted`, `container`, `no-url`, `not-playable` (the source half, in that order),
  then `busy`, `queue-running`, `player-held` (the card half, read from `options`). `handoffEntry` is now one line --
  `if (whyNoHandoff(s)) return null;` -- followed by its unchanged entry build, and `canContinue` is the same call with
  the card facts passed in: `{busy: handoffBusy, queueItems: watchItems.length, playerHeld:
  !!window.ZentralMediaPlayer?.current}`. The split matters: without `options` the function is pure and safe to call from
  a render path, which is exactly what VQ-4.2 needs to put the reason in a `title`. `tests/video-why-no-handoff.test.cjs`
  is 7 checks -- the happy path, one row per `handoffEntry` branch, `not-playable` told apart from `no-url`, the three card
  codes, an assert that the vocabulary is exactly these fifteen words, a purity assert (no `document`, `window`,
  `Services`, `Date.now`, `watchItems`, `handoffBusy`), and a shape assert that `handoffEntry` still returns
  `{entry, url, tab, b}`, because a refusal table is worthless if the success path changed under it. Lifting the code
  back out turns **0 of 7** green. Two side effects worth knowing: the existing `tests/tab-close-continue.test.cjs`
  pinned `canContinue`'s literal text, so it was the failure that proved the refactor reached it -- it now asserts the
  `options` object and reads the tab rules out of `whyNoHandoff` instead of `handoffEntry`, and its `slice()` marker
  (`function handoffEntry(`) is no longer a safe end boundary, so that block uses the file's own brace-matched `bodyOf`.
- **VQ-4.2** [ME] `ZentralVideoSidebar.js` (about lines 893 to 901): when a source exists but is refused, show ↪
  DISABLED with `title` = the reason, instead of `hidden`. Hide only when there is no source at all.
  [done 2026-12-03] The button now has four states instead of two, and only one of them hides it. **No source:** hidden
  (nothing to talk about). **A refused source:** in the row, `aria-disabled="true"`, `title` and `aria-label` = the
  reason. **A usable source:** `aria-disabled="false"` and the label it always had (`Continue here` / `Continue live`).
  **A closing offer** (6l.1a): its own words win, because that tab is already gone and "tab closed" is the reason the
  offer exists. It is `aria-disabled`, never native `disabled`: the tooltip is the whole fix, and a native disabled button
  swallows the press and is skipped by hover in some platform shims. A press on the dimmed button therefore still fires,
  and it shows the SAME sentence in the card's feedback line for 3.2 s (a longer dwell than the 1.8 s failure notice: this
  text is the explanation, not an error), re-read at press time rather than remembered, because the tab can change between
  the paint and the click. The sentences come from the module, not the sidebar: `NO_HANDOFF_TEXT` maps all fifteen codes to
  one English line each, `whyNoHandoffText` translates at lookup (the settings language can change while the card is open,
  so pre-translated strings would keep the old language until a restart), and `handoffReason(s)` is the published one-liner
  -- which is also why `canContinue` and the tooltip now read the SAME `cardHandoffFacts()`, so the dimmed state and its
  reason cannot disagree. **The one thing this row needed that VQ-4.1 did not provide:** `tests/settings-language.test.cjs`
  only sees `t("...")` literals, so a table of sentences was invisible to both directions of its rule; the test now reads
  `NO_HANDOFF_TEXT` directly (15 sentences, asserted), and the dead-entry direction passes because `whyNoHandoffText` calls
  `t()` at runtime. **Regression it pinned in place:** `tests/tab-close-continue.test.cjs` asserted the old `hidden`
  expression; it now asserts the new one and the single-supplier rule.
  `tests/video-handoff-reason.test.cjs` (7 checks, **0 of 7** with the sidebar's refusal path reverted): all fifteen
  sentences driven through the real `refreshCard`, the no-source and closing-offer states, the live label, a real press on
  the real button (a fake `deps` Proxy now answers missing flags as `false`, because a stub FUNCTION is truthy and made
  `mount()` silently refuse to build — the first version of that section clicked a button that did not exist and "passed"),
  and a scan proving the sidebar restates none of the words.
  **Two fakes were repaired rather than worked around:** `tests/helpers/fake-dom.cjs` had no `toggleAttribute`,
  `parentNode`, `after` or `before`, which turned "this test cannot reach the code" into "the code is broken".
- **VQ-4.3** [ME] A running queue no longer blocks ↪. It calls `queueAdd(..., {where:'next'})`. Add a second small icon
  "add to end". Existing player and queue keep playing.
  [done 2026-12-03] The rule is now WHERE, never WHETHER. `planHandoffAdd(cardFacts)` answers `start` (free card), `queue`
  with `where:'next'` (a queue or a player holds the card) or `refuse` with `busy` -- the one card fact that survives,
  because two transfers at once is the collision VQ-4.1 named and not a queue. `continueHere` asks it FIRST and routes a
  running queue to `handoffAdd('next')`, which is `watchQueue.add([entry], {where})` -- the queue's own insert -- so the
  playing video keeps playing, the marks stay, and the order does not move; the replacing path is now only reachable with
  a free card. The second icon (⇥, `deps.box._handoffAddEnd`) appends with `handoffAdd('end')`, shows and hides with ↪,
  carries `aria-disabled` with the same reason sentence, and says `Added to the end of the queue` where ↪ says
  `Plays next` -- the notice names the destination, because the two presses differ only by that word. The tooltip of ↪
  changes to `Plays next` while a queue is up (`deps.handoffAddMode()`), so the icon explains what it will do before it is
  pressed. **The card half of `handoffReason` had to be narrowed with it:** it now passes
  `{...cardHandoffFacts(), queueItems: 0, playerHeld: false}`, so `queue-running` and `player-held` stop being refusal
  sentences while the source half (`paused`, `tab-muted`, …) is untouched -- a table that still returns a code for them, a
  button that no longer repeats it as a reason. Polish: *Odtwarza jako następne*, *Dodaj na koniec kolejki*, *Dodano na
  koniec kolejki*. `tests/video-queue-add-next.test.cjs` (6 checks; **0 of 6** with the rule reverted to refusing, **4 of 6**
  with the second icon removed): the three answers and the one refusal, the narrowed card half, the insert being the
  queue's own call, the routing order inside `continueHere`, the second icon's press and gate, and "one node, not one per
  render". `tests/video-continue-here.test.cjs` gained three fakes (`watchQueue`, `notifyQueue`, `handoffReason`) because
  the lifted function now names them -- the real dependency, not a loosened assertion.
- **VQ-4.4** [ME] Paused and muted originals are allowed. Paused: continue at the saved position. Muted: the embed starts
  muted (carry the state). Tests with fake sources.
  [done 2026-12-03] Two codes out of the decision, three conditions out of `continueHere`, one new write, and one offer that
  must NOT be made. `whyNoHandoff` no longer returns `paused` or `tab-muted`: the clock of a paused element reads exactly
  as well as a playing one's, and a mute is a value to copy, so the refusal was standing in for two requirements that had
  never been written down. Those moved to where they belong -- the ENTRY carries `paused` and `muted` (`handoffEntry`),
  and `continueHere` re-reads the mute from the live element at the moment of the transfer so the entry cannot go stale.
  The three conditions: (1) `orig.paused` no longer rejects the first read; (2) the confirming read accepts a paused
  original (the ±3 s drift check is skipped for it, because a paused clock cannot drift, and is KEPT for a playing one,
  where it catches a seek or a provider jump); (3) the pause step is skipped for it -- `pause` on an already-paused
  element correctly replies `pausedByUs: false`, and that is not a failure. **The one consequence that would have shipped
  as a broken button:** a paused original must get NO sleep offer (`sleepOffer` is only made `if(!orig.paused)`), because
  there is nothing left playing to put to sleep and `sleepOriginal`'s own proof would refuse it forever. The mute is the
  one new write: `queueStartMuteApply(media)` sends the actor's own `mute` action once per ENTRY (`queueMuteApplied` is a
  WeakSet, because an entry can be played twice and must not be re-muted after the owner unmutes it), on the entry's first
  answer beside the session-level apply -- a separate function on purpose, since `queueSettingsApply` deliberately does not
  touch `muted` (16.10 owns the muted-start policy) and this carries the SOURCE's state instead.
  `tests/video-handoff-paused-muted.test.cjs` (6 checks, **0 of 6** with the two codes put back, **1 of 6** with the sleep
  offer made unconditionally): real `continueHere` driven through a paused source (accepted, starts at 120 s, nothing
  paused), a muted one (accepted, and the DESTINATION ends up muted, because the verification compares against it), a
  playing one (unchanged: paused by us, sleep offer made), plus the two code removals and the entry fields. Three existing
  tests were corrected where the row changed their subject: `video-why-no-handoff` (two rows became the allowed shapes,
  and the vocabulary list is now what the function can still answer), `video-handoff-reason` (two sentences are
  deliberately unreachable now, and the test names them), `tab-close-continue` (four rules in the gate, not six).
  Follow-up fake-only: asynchronous rejection of the one-shot source-mute request is consumed, without retrying on each
  poll; this does not prove the embed was muted. The actor's `mute` action previously toggled an already-muted
  destination to unmuted; it now accepts an explicit boolean for idempotent source-mute writes, while value-less user
  presses still toggle. `video-source-mute-idempotent` drives real actor and applier functions on fake elements, including
  a later owner unmute. Ordering versus the separate session-volume write and real Zen audio are still unverified; this
  is not proof of uninterrupted silence during handoff. On a disposable queue with volume low, check whether a muted
  source remains muted after handoff and share only the observed mute state, not URLs or titles.
- **VQ-4.5** [ME] "Send active tab" works without discovery: it reads `gBrowser.selectedTab`, builds the entry with
  `watchEntry`, reads the current time from that tab's browser through the actor, then `queueAdd` plus play. It must work
  when the Video card is hidden or the discovery cache is stale. Entry points: the ↪ button, the tab context menu item
  "Play in Zentral queue" (existing `TabContextMenu` hook), and a pref'd shortcut `video.queue.send_shortcut` (default
  empty). See also VQ-12.9.
  [done 2026-12-03] The dependency is gone, and it was never about the tab: everything that could queue a tab started from
  `deps.current`, a source DISCOVERY had already found, so "send what I am looking at" needed a scan to have happened, on
  this page, and to still be fresh. The decision now reads one tab. `planActiveTabPlay(tab, {store, eligible, cardFacts})`
  in `ZentralVideoTabPlay.js` answers **start** (nothing playing, card free), **add** (a queue or player holds the card --
  it is not a refusal any more, which is VQ-4.3's rule reaching the tab path) or **refuse** with a sentence; only `busy`
  refuses on the card's side, because two transfers at once is the collision VQ-4.1 names. The chrome half
  `sendActiveTab()` reads `window.gBrowser.selectedTab`, asks that plan with `cardHandoffFacts()` (the SAME three facts the
  card's button uses), reads the position through the same actor `continueHere` uses -- `Promise.race`d against 1500 ms,
  because a page that never answers must not make the press look dead, and a failure drops the start time instead of
  rejecting the entry. `add` uses `where:'end'` deliberately: appending must not move the owner's own place, which is what
  `where:'next'` would do. `watchQueue.start` now actually reads `opts` (it never did beyond the poster rule), so a
  `startSeconds` from the original reaches entry 0 -- that gap was why the read had nowhere to go. Doors: the tab context
  menu gains **"Send this tab to the queue"** (which retitles itself **"Add this tab to the queue"** when a queue is
  playing -- the same plan decides both rows, so they cannot disagree about playability), and the optional shortcut
  `zen.workspace.zentral.video_preview.queue_send_shortcut`, default **empty**, parsed by a matcher copied from the enlarge
  controller's Insta Peek chord so two chords in one module cannot follow different rules; an unmatched key is not
  claimed at all. Seven pref registrations (module `preferences.json`, `settings.json` schema **and** meta row,
  `extension/settings/layout.json`, `additional/video/standalone.json`, the generated root list, the Polish text:
  *Skrót do wysłania aktywnej karty do kolejki*). `tests/video-send-active-tab.test.cjs` (7 checks, **6 of 7** with the
  menu row reverted, **1 of 7** with the plan unpublished): a sleeping tab is sendable without waking, a playing queue
  appends, `busy` refuses, the chrome half reads no discovery state, and the pref defaults to no shortcut. Four existing
  tests that sliced `start(items) {` by literal were updated to the new signature -- two of them had a latent brace-walk
  bug (they started at the `{` of the default parameter, which used to be absent) and now start at the parameter list's
  close instead.
- **VQ-4.6** [ME] After the embed is observed advancing at the expected position, PAUSE the original (never close it).
  Reuse the verification in `continueHere`. If verification fails, keep the original playing and show the reason (ad,
  autoplay blocked, unsupported page) in the notice.
  [done 2026-12-03] Half of this row was already the code and half of it was missing, and the split matters. **The pause
  was already inside the check:** `continueHere` pauses after the destination has been seen advancing at the original's
  position AND after the drift comparison, and every failure path returns before it -- so "only after it is observed" was
  true, and the tab is paused, never closed (closing is 6l.1a's separate offer with its own permission rules). **The
  missing half was the sentence.** A failed verification returned `false` into a silent card: the poster came back, the
  original kept playing, and nothing said so -- which from the owner's chair is "the ↪ button does nothing", the same
  complaint this phase started from. Now the failure is classified by a pure `whyHandoffFailed(seen)` over the LAST answer
  the destination gave (kept in `seen`, declared at function scope because the report runs after the `finally`; a `let`
  inside the `try` is out of scope there, and `video-continue-here` caught exactly that with `seen is not defined`), and
  the notice names one of seven causes: `ad` (VQ-1.26's flag, and it wins over the page's error text because it is what
  the owner is looking at), `blocked` (VQ-1.20's `paused-at-start`), `unreachable`, `no-media`, `live-expired` (all three
  VQ-1.20 words, so the card uses the vocabulary it already has), `wrong-page` (the destination loaded a page that is not
  the entry's -- recorded where the URL comparison happens, because otherwise that case is just "no match"), and `silent`
  for an embed that never answered. An UNKNOWN provider word maps to nothing (`null`), and the caller then shows the
  generic sentence rather than inventing a cause -- a classifier that guesses is how a wrong diagnosis reaches a person.
  Eight sentences, all in `pl.json`, all reached through `t()` at lookup like VQ-4.2's table; `settings-language` learned
  the `HANDOFF_FAILURE_TEXT` shape (its `t("...")` scan cannot see a lookup, in either direction).
  `tests/video-handoff-failure-notice.test.cjs` (5 checks, **2 of 5** with the report removed, **0 of 5** with `wrong-page`
  dropped from the classifier): the classifier's whole table plus the ad-wins and unknown-word cases, the ORDER inside the
  loop (advancing test → drift → pause → success), the report being guarded by `!success`, and every sentence being
  translated. The report sits at `notifyQueue`, so the card's own status line says it -- not a transient toast that the
  next poll replaces.
- **VQ-4.7** [ME] Sleeping or unloaded tabs can be sent without waking them (URL from SessionStore, reuse
  `siteGroupTabUrl`).
  [done 2026-12-03] The function existed and was the problem: it tried SessionStore behind a MARKER test (`discarded`,
  `pending`, `discarded` again, `zen-dormant`), and a tab asleep without one of those four -- the pinned case the row is
  named after, and a tab restored from a previous session -- fell through to `linkedBrowser.currentURI`, which for an
  unloaded tab throws. So the entry was dropped with no reason, which is exactly how a group full of videos answered "No
  videos in this group". The read is now the shape Notes had already proved in `pseudoUrlForTab`:
  `SessionStore.getTabState(tab)` → `JSON.parse` → `entries[state.index - 1].url`, with `__SS_lazyData` and
  `getLazyTabValue` kept as the cheap/first doors. Live URI still wins when there is one (an awake tab is authoritative;
  a stored state can predate a navigation), and `about:blank` counts as no live page.
  What makes it safe rather than merely working: a thrown `currentURI` wakes nothing, and the function uses no `loadURI`,
  `reload`, `contentWindow` or `messageManager` -- asserted over the whole read path, not just the one function, because
  "does not wake" is a property of the set. Three fallbacks answer `undefined` rather than a made-up URL: no store, a
  corrupt state string, and no entry at the index.
  `tests/video-sleeping-tab-url.test.cjs` (6 checks) drives the real function through fake tabs: a sleeping tab with no
  markers, a live tab with a stale state, `index: 2` in a two-entry state, every unreadable shape, and a scan of the read
  path for anything that wakes. **0 of 6 pass without the change.** The pinned POLICY (a pref, and saying how many were
  skipped) is deliberately left where it is: that is VQ-1.31, and this row removes its excuse, not its decision.
- **VQ-4.8** [ME] Multi-select: with several tabs selected, the tab menu offers "Add N tabs to queue" in tab order.
  [done 2026-12-02; proven by fake only] The tab context menu offers the selected count, rechecks the selection on
  command, reads sleeping addresses without waking them, skips unsupported tabs and appends in tab order. An unrestored
  remembered queue disables implicit replacement. Owner: select mixed playable and unsupported tabs in Zen, right-click
  a selected tab and check ordering, skips and unchanged playback, including a sleeping tab; report no titles or URLs.
- **VQ-4.9** [ME] The "Play YouTube group" button no longer refuses when a queue exists. It offers "add to queue" using
  `queueAdd`. Update the README sentence "Close an existing player or queue first".
  [done 2026-12-02; proven by fake only] The append and label were already implemented under VQ-4b.3; the README now
  distinguishes a running queue from a foreign player that cannot be released. Owner: in Zen press the group button
  while a queue plays and report whether the group appends without interrupting playback, omitting titles and URLs.
- **VQ-4.10** [BUG, ME] **`mount()` builds the card without the ±10 s strips when a video is already current, and the next
  `refreshCard()` throws on them.** Found while writing VQ-4.2's test, not guessed: the builder creates the two strips only
  when `deps.current?.data.kind !== "video" || deps.videoHidden` (so a video source deliberately gets none — its edges are
  the queue player's), and `deps.box._skipBackButton`/`_skipForwardButton` are therefore left **undefined**; the block at
  the end of `refreshCard()` then writes `deps.box._skipBackButton.hidden` unconditionally, which is a `TypeError` inside a
  render path. The real startup order hides it (the card is built with no source), so the damage is an interrupted
  `refreshCard` — everything after that block in the same call is skipped — in the one state where the strip pair is
  absent. **Not fixed here on purpose:** the honest fix depends on which of the two shapes is intended (create both
  strips always and hide them, or treat "no strips" as a normal state in `refreshCard`), and the difference is visible to
  the owner as either two reserved 26 px slots or none. Ask, then patch; the test is a `mount()` with a video current
  followed by `refreshCard()`, asserting no throw.

### Phase 3b. Free the big-view embed from the page it lives in (owner report, 2026-12-05)

**Owner, verbatim in substance:** *"the embedded video, especially big view of it, is connected in many places to the
primary Zentral web panel: it can react to things like semi transparency when unfocused, reloads etc."* And, separately:
*"add fullscreen mode to big picture embedded video, watch out for performance of it."*

Both are one subject: the big card is a `<browser>` **inside the browser window's own document**, so everything the
chrome does to that document happens to the video too. The two items are ordered so the second (fullscreen) is built on
a card that is no longer inheriting chrome effects.

- **VQ-3b.1** [done 2026-12-06] [ME] **The big card must not inherit the chrome document's effects.** `#zentral-video-watch-queue` is
  appended by `box.after(watchCard)` (`ZentralVideoPreview.uc.js` ~5702) into the same parent as the sidebar card, so a
  rule written for that ancestor for another reason reaches the embed: an `opacity` or `filter` on an ancestor makes the
  `<browser>` render through an offscreen surface (the "semi transparent when unfocused" report), a `transform` or
  `contain` on an ancestor re-parents its compositing, and any rule with `transition` on opacity re-paints the whole
  subtree every frame. In big view the card is `position:fixed` + `popover` (`ZentralVideoPreview.css` ~506-540), which
  is exactly the element that follows the window's focus/blur styling. **The test is a stylesheet audit, not a browser:**
  parse `additional/video/ZentralVideoPreview.css` (and the hardcore layer, which already overrides two of these) and
  assert that every rule that can reach `#zentral-video-watch-queue[data-enlarged]` sets `opacity:1`, `filter:none`,
  `transform:none`, `contain:style` (never `paint`/`layout`/`strict`), `will-change:auto`, and that no ancestor selector
  (`:root`, `.zen-*`, `#navigator-toolbox`, `#tabbrowser-tabbox`) styles the card at all. Then one live check in
  `tools/console/embed-geometry.js` (already reads the card's box) records `getComputedStyle` for those five properties
  on the card and on its ancestors, so the owner's paste can show the one that is not neutral.

  **Done 2026-12-06, and the placement claim was half wrong — corrected here so the next reader does not inherit it.**
  The card's parent is `#zentral-video-preview`'s parent, i.e. the Zen sidebar element (`box.after(watchCard)`,
  `:5702`), not `documentElement` — and that is precisely why an ancestor's `opacity`/`filter`/`transform` reaches the
  `<browser>`: `ZentralPanels.css:324-327` and `ZentralBrowserIntegrations.css:680` style Zentral's own panels that way
  for translucency. The card is **not moved** (lease, observers, geometry all stay); `setQueueTopLayer()` puts the card's
  own surface into the browser's top layer while enlarged (`popover="manual"` + `showPopover`, attribute set even when
  the method is missing or throws, so a build without it keeps the fixed-element behaviour instead of failing), and the
  CSS pins `opacity`/`filter`/`transform` to `revert` — never `inherit`, which is the mechanism of the bug — plus
  `inset:auto; margin:0` so the UA's popover rule cannot re-centre a dragged window.
  `tests/video-big-view-top-layer.test.cjs` (5 passes, red when `setQueueTopLayer(big)` is removed).
  `tests/big-view-paths.test.cjs` read `setQueueBig` by a fixed 2200-character window and went red purely because the
  comment grew; widened to 3600 and noted. z-map regenerated (top-layer user count 3 → 4).
- **VQ-3b.2** [ME] **"Reloads" must be counted before they are claimed.** **STEP 1 DONE 2026-12-06:**
  `tools/console/queue-browser-lifetime.js` (45 s, read-only, `tests/queue-browser-lifetime.test.cjs` 5 passes, prelude
  carried). It observes only the queue card for `.zvp-queue-browser` added/removed, groups the writers by JS stack,
  separates "the same node moved and came back" from "a second node was created" (different fixes), and prints the
  identity answer plus one of three verdicts; no URL, no title, no note text. **It changes no product code, so nothing
  in this tree claims the reload is fixed or caused.** The fix is chosen from the paste, exactly as 14.1 was. A `<browser>` reloads when something calls
  `loadURI` on it, when its remoteness changes, or when the element is re-created; the card itself never rebuilds the
  browser while the queue is alive (`openWatch` is the only creator). The suspects are the chrome's own re-layout paths
  that move the card's ancestor: `repositionGrid()` (`ZentralAppsLauncher.js` ~1363) does `sidebarContainer.insertBefore(grid,
  gBrowser.tabContainer)` and logs "Expanded sidebar mode → grid placed in sidebar" — moving nodes next to the tab
  container, which is the family of changes that can re-attach a `<browser>`. **Probe first:** `tools/console/` gains a
  `queue-browser-lifetime.js` that observes the card's own subtree for `removedNodes`/`addedNodes` of `browser`, records
  `currentURI` changes and `remoteness` changes per sample, and prints the stack (first non-wrapper line) of the
  `appendChild`/`insertBefore` that moved it. One paste, and the reload gets an owner instead of a theory. No fix in this
  step; the fix is chosen from what the probe names, exactly as with 14.1.
- **VQ-3b.3** [done 2026-12-06] [ME] **Fullscreen for the big card** (owner request), with the performance rule built in rather than added
  later: the card already has its OWN fullscreen in the preview controller (`video/enlarge`: `window.fullScreen = true` +
  `data-enlarged-fullscreen`, `ZentralVideoEnlarge.js` ~196-227) and CSS for it (`ZentralVideoPreview.css` ~628), so the
  queue card must use the **same** path, not a second one — "two entry points into fullscreen is how a transition escapes
  the one-picture rule" (this file's own §At-the-top entry). Requirements: `f` and the card's ⛶ take one code path;
  Escape and leaving fullscreen both restore the exact previous rect and the previous `window.fullScreen` state (the
  controller already owns `ownedFullscreen`); **audio only + fullscreen** must not put a second picture anywhere (the
  owner's own 2× report lives here); and the idle CPU of the card must not change while it is fullscreen and paused —
  measured by `tools/console/fullscreen-cost.js`, whose three phases are exactly this comparison, run against the big
  card now that the probe reads the right element. **No new timer, no new observer, no per-frame work:** the fullscreen
  path is the existing attribute + `apply()`; anything that needs a `requestAnimationFrame` loop is refused by this item.

  **Done 2026-12-06.** The card does not re-implement the controller: `queueFullscreen()` asks the exported door
  `window.ZentralVideoPreview.enlarged.toggleFullscreen()` (the SAME state machine that owns `window.fullScreen`), and
  only falls back to the attribute + `ownedFullscreen` rule — identical rule, not a second design — when that module is
  absent. Entering remembers the card's rect; leaving restores the width/height custom properties, clears only a
  fullscreen it set, and is a no-op the second time. `f` and the ⛶ call the same function; Escape leaves fullscreen
  first, then the big view; `setQueueBig(false)` exits fullscreen before the card stops being a big view, in both exit
  branches. Audio only is refused with a sentence because its stage is height 0. CSS adds geometry only
  (`inset:0`, `100vw/100vh`, no radius, and explicitly `transform:none`, `transition:none` — a transform there would
  re-composite the `<browser>` on every step of a window change). No timer, no frame loop, no zoom call inside the
  switch; the probe comparison stays VQ-3b.4's job. `tests/video-queue-fullscreen.test.cjs` (7 passes; red when the exit
  before the leave is removed and when the ownership rule is dropped). `tests/big-view-paths.test.cjs`'s Escape hop was
  160 characters and is now one keypress longer — widened to 700 with a second assertion that the escape order is
  fullscreen-then-card, not loosened. pl.json: three strings. README: the big-view paragraph.
- **VQ-3b.4** [ME] After 3b.3: the honest measurement, once, in one commit — `fullscreenCost('big')` / `('fullscreen')`
  / `('after')` on the big card with audio only **and** with the embed's own picture, both at rest and playing, reported
  in this file with the numbers. Nothing in 3b.3 may be called a performance fix before that paste exists.
  **Tool ready 2026-12-06, measurement still owed:** `fullscreen-cost.js` is `2026-12-06.5` and now reads the QUEUE
  CARD's own fullscreen (`data-enlarged-fullscreen` + its `.zvp-queue-fullscreen` button) per sample, and its
  `fullscreen` phase **refuses** itself unless the card carried that attribute in every sample — before this a document
  fullscreen from YouTube's own `f`, or the preview card, would have been reported under the queue card's name (the same
  mislabelling the probe already suffered once). Replay harness gained `cardFullscreen`; `tests/console-fullscreen-cost`
  14 passes, red when the new refusal is removed. **No number is claimed until the owner's paste arrives** (they cannot
  test right now), and nothing above 3b.3 is described as a performance fix.

### Phase 4b. The group's ▶ play button must always be there (owner report, 2026-12-05)

**Owner, verbatim in substance:** *"annoying bug where play button can sometimes disappear from Youtube group and I cannot
create yt playlist because of it, it should always be there."* The button is `zvp-site-play` on the group header
(`ZentralVideoPreview.uc.js` `decorateSiteHeader`, ~6225). "Create yt playlist" is what that button does: it turns the
group's tabs into a queue.

- **VQ-4b.1** [done 2026-12-06] [ME] **The button is removed whenever a scan finds nothing playable, and it is never asked again.**
  `decorateSiteHeader` does `if(!provider || !siteGroupHasVideos(h)) { old?.remove(); return; }` — so a press while a tab
  is mid-navigation, an ad-only page, a sleeping tab whose lazy URL has not resolved, or a group whose first tab is
  still loading deletes the button. `syncSiteGroups()` runs only on `ZenWorkspacesUIUpdate`, on startup and on the
  pref; a header whose child list is already built is never re-decorated, and the section observer only looks at
  `addedNodes`, not at a tab's attributes changing (discarded → live). So the button stays gone until a workspace
  switch or a restart. This is the bug: **removal is permanent, and the test that proves it is a header that loses its
  button and must get it back after the group becomes playable again.**
- **VQ-4b.2** [done 2026-12-06] [ME] With the button fixed, the empty-group answer must still be *visibly disabled with the reason*, not
  silently absent and not a disabled-looking control that does nothing. `playSiteGroup` already returns reason
  sentences; the button should carry them in `title`/`aria-label` and stay pressable, exactly like VQ-4.2 does for the
  sidebar's ↪.
- **VQ-4b.3** [done 2026-12-06] [ME] VQ-4.9 and this item are the same button: a running queue must not make it refuse. Fix them in one
  change (queue → "add to queue"), because a button that is present but always refuses is the same owner complaint in
  a different costume. **Done in the same commit as 4b.2:** with a queue running the press appends through
  `queueAdd(items, {where:'end'})` instead of refusing, and the title says "Add this group to the queue" before it is
  pressed (`siteGroupPlayTitle` reads the live queue length, so it is right at decoration time and after a press).

**Why it is here and not in Phase 4's order:** it is an owner report about a button that can vanish. VQ-4.1–4.9 build
the *why* of a refusal (reason codes, disabled-vs-hidden); this item is about the box the refusal is written on. Do
VQ-4b.1 first — it is small, testable, and every later Phase 4 item assumes the button exists.

### Phase 5. Failed, live and dead items

- **VQ-5.1** [done 2026-12-06] [ME] Entry state `ok | failed:<reason> | live`. Distinguish `no-media` (unavailable, region, age or
  embedding blocked) from `paused-at-start` (autoplay blocked: show ▶ prominently, not a failure). Fixes the false
  "Player did not start" for a video that is merely paused at 0. See also VQ-1.19, VQ-1.20.

  **Done:** `entryState()` in `ZentralVideoPreview.uc.js` answers `poster | ok | paused-at-start | live |
  failed:no-media | failed:live-expired | failed:unreachable`; `entryStateNotice`, `entryStateFailed` and
  `entryStatePlaysOnPress` are the only readers, so the sentence, the Retry/open-site buttons, the ▶ highlight and the
  console line cannot disagree. The card carries the word as `data-entry-state`, and `state().entryState` reports it, so a
  paste says what was shown. The two poll-count notice sites (`> 3` no element, `> 6` element without a clock) are gone;
  the counter survives only inside `entryState()` as the settling signal for `failed:unreachable`, and one
  `announceEntryState()` does the single `watchFailed` line per entry. `paused-at-start` is NOT a failure: it shows
  "Press play to start this video" and a highlighted ▶. `tests/video-entry-state.test.cjs` (7 passes; red when
  paused-at-start is treated as a failure and red when the notice-text regex comes back).
- **VQ-5.2** [done 2026-12-06] [ME] Pref `video.queue.skip_failed_after` seconds (0 = off, default off; options 5, 10, 20). Skipped entries
  show ⚠ and are not marked watched. **Done as `zen.workspace.zentral.video_preview.skip_failed_after`** (the module's own
  prefix; a `video.queue.*` namespace exists nowhere in the tree). One function, `maybeSkipFailed()`: read live, so a pref
  change needs no restart; once per entry, re-armed by `playWatch` for the next one; the entry gets `skipped` (the row
  shows ⚠ and the stale ✓ is cleared, because it never played) and moves on through the same `playWatch(index+1)` the
  end-of-video path uses; at the end of the list the queue is not closed behind the owner and the card states the reason.
  Shipped as a real pref (schema + dropdown, `preferences.json`, `standalone.json` preferenceOrder, `layout.json`,
  pl.json). `tests/video-skip-failed.test.cjs` (7 passes; red when 0 stops meaning off, and red when the stale watched
  mark is not cleared — both of which first passed vacuously and were rewritten until they bit).
- **VQ-5.3** [ME] Live items (duration not finite): pref `video.queue.live_max_minutes` (0 = wait forever, default 0).
  When the limit passes, advance. This also covers an offline Twitch channel. See also VQ-1.27.
  **Half done with VQ-5.1 (2026-12-06):** the *state* half exists — `queueLiveLimitSeconds()` reads
  `zen.workspace.zentral.video_preview.live_max_minutes` live (0 = forever, no restart needed), `watchOpenedAt` is set
  when the transport attaches, and the entry becomes `failed:live-expired` ("This stream did not start in time", one
  `live did not start` console line) once the limit passes. Shipped as a real pref: schema row + `preferences.json`
  text twin + `standalone.json` `preferenceOrder` + `layout.json` order + pl.json. **Still owed here: the ADVANCE** —
  when the state is `failed:live-expired` the queue should move to the next item once, with the skipped entry marked ⚠ and
  NOT watched. That needs the same one-shot rule as VQ-5.2 and will land with it.
  [halted] The existing setting is labelled "Stop waiting for a stream that never starts", while this row also asks
  it to stop an actively playing live stream; reusing an already-set value could unexpectedly interrupt an owner's stream.
  The actor reports live as `live: true` with `duration: 0`, but `entryState` checks non-finite duration; the no-media
  poll returns before the skip rule, and VQ-1.19's Twitch/offline behavior remains unverified. The deliberately red
  `tests/audit-prototypes/vq53-live-limit.cjs` preserves an observed-live fake regression case, not an offline proof.
  Resume after a safe preference/migration decision and Twitch evidence; do not silently change existing opt-in meaning.
- **VQ-5.4** [done 2026-12-06] [ME] Per-item ↻ retry, plus a "remove failed" bulk icon. See also VQ-6.2.
  **Partly done with VQ-5.2:** the card's existing ↻ now goes through `retryEntry()`, which clears that entry's ⚠, its
  `watched` flag and its failure clock before re-opening it — one open path, so the retry cannot disagree with the row.
  **Finished 2026-12-06:** the bulk icon is in the list row (`⚠`, `data-zvp-action="clear-skipped"`), created hidden,
  shown only while an entry carries a skip mark, and its click calls `clearSkippedEntries()` — the same function the rule
  uses — which clears both `skipped` and `watched` on the affected rows (a cleared mark must not read as "seen").
  `tests/video-skip-failed.test.cjs` is 8 passes; the two visibility assertions were made to fail red against a button
  that is created visible and against a handler that re-implements the sweep. pl.json: "Clear skipped marks".

### Phase 6. Easier playlist management

- **VQ-6.1** [done 2026-12-06] [ME] Per-row ✕ remove with a 5 s undo notice. Removing the active entry stops its player and selects the
  next entry as a poster. Test queue invariants. See also §8 Q18, Q19.
  **Done:** `queueRemoveEntry(index)` (immediate) + `queueUndoRemove()` with a single 5 s `setTimeout` slot; the undo
  button the notice already had is reused and its title/line say which offer it is ("Removed · Undo" vs "Queue
  replaced · Undo"). Rows are ✕ strips beside the `<select>` (a select cannot hold a button), each carrying the REAL
  index, with one delegated listener on the container. Invariants tested: removing above the active entry moves the
  index with the entry; removing the active entry stops the player and shows the next as a poster (never auto-plays);
  the last entry leaves index 0, not -1; undo restores the entry at its own place with its ✓, and shifts the active
  index back. Q19 answered this way: **stop, show the next as a poster.** `tests/video-skip-failed.test.cjs` is 14
  passes; red when the player is left running, red when the undo does not shift the active index.
- **VQ-6.2** [done 2026-12-06] [ME] Bulk icons: clear watched, and a hide-watched toggle.
  **Done:** **✗** → `clearWatchedEntries()` (clears every ✓, reports the count, hides itself when there is nothing to
  clear, and leaves titles/order alone); **◎/◉** → `queueSetHideWatched()`, a VIEW filter that rebuilds the list from
  `queueVisibleIndices()`. It never hides the playing entry, never renumbers, and every `<option>` keeps the real queue
  index as its value, so a press after filtering still means the entry it names. The glyph is the state and its title
  carries the hidden count. The list now also paints ⚠ for skipped entries (it had been dropped from the row text).
  `tests/video-skip-failed.test.cjs` is 13 passes; red when the playing row is hidden too, red when only the playing
  entry is cleared, red when the toggle cannot turn the filter back on.
- **VQ-6.3** [done 2026-12-06] [ME] Drag and drop reorder with pointer events. ↑ ↓ stay. A drag never starts playback. The active entry
  keeps its player and position (the same invariant as `queueMove`).
  **Done:** `queueDropIndex({from, over, after})` and `queueReorder(from, slot)` — the drop is expressed as the slot the
  entry occupies in the list WITHOUT it, which is the only form with no off-by-one (in that list the row above and the
  row below a drop point can be adjacent, and then both halves mean one place). `queueReorder` tracks the playing entry
  by IDENTITY and splices it, exactly like `queueMove`/`queuePlayNext`, so a dragged playing entry keeps its player and
  position; a slot that equals where the row already was is refused before anything is invalidated. Pointer events live
  on the row CONTAINER (the rows are rebuilt on every list change), `setPointerCapture` keeps a drag alive when the
  pointer leaves the row, the drop target is found by POINT, buttons are excluded from starting a drag, a 4px threshold
  keeps a sloppy click from reordering, and `pointercancel` moves nothing. `tests/video-skip-failed.test.cjs` 25 passes,
  red three ways: a drop that lands where it already was still moving, the player index no longer following its entry,
  and every ✕ press starting as a drag.
- **VQ-6.3b** [OWNER 2026-12-06] [done 2026-12-06] Drag a tab or a link onto a row to ADD it to the queue at that row;
  and the keyboard must leave the rest of the browser usable (typing never reorders or plays anything).
  **Done:** `queueDropPayload(dataTransfer)` reads whichever flavour yields an address (`text/x-moz-url` first, because it
  is the only one that carries a title and its lines alternate address/title; then `text/uri-list` with `#` comments;
  then html with entities decoded; then plain text), and never decides from one type alone. `queueDropInsert(urls, at)`
  inserts at the dropped row through `explainEntry`/`watchEntry` and `planQueueAdd`, so the drop has no second allow-list,
  no second duplicate rule and no second ceiling; the playing entry keeps its player by identity, the dropped order is
  kept, a drop past the last row appends, and `dragover` only claims the event when the payload has something to insert.
  Typing: `queueIsTyping(event)` walks `composedPath()` to the FIRST ELEMENT — the old `isTyping(event.target)` saw the
  shadow HOST of a shadow-mounted editor and treated a text field as a plain div — and refuses during an IME composition
  (`isComposing`/`keyCode 229`), which the old gate also missed. `[role="combobox"]` added. `tests/video-skip-failed.test.cjs`
  27 passes; red for: shadow target ignored, IME composition losing keys, a drop reading one flavour only, and a drop that
  inserts at the playing row instead of the pointed one.
- **VQ-6.4** [done 2026-12-06] [ME] Per-row "play next" (⤒). Uses `queueAdd`/move. Test.
  **Done:** `queuePlayNext(index)` removes the entry and re-inserts it at `watchIndex + 1`, tracking the playing entry by
  IDENTITY (`watchItems.indexOf(playing)`) rather than by number — the case that matters is an entry from ABOVE the
  player, which makes the index shift, and a bare insert would move the player onto a different video. It never calls
  `playWatch` (the press moves a title, not skips the current one), marks `queueOrderTouched`, clears a stale
  `queueUndo` and says where the entry went. The row already playing or already next gets no ⤒. Rows share VQ-6.1's
  delegated listener. `tests/video-skip-failed.test.cjs` is 15 passes; red when the playing entry is tracked by number
  and red when the press is wired to `playWatch` instead of the move.
- **VQ-6.5** [done 2026-12-06] [ME] "Add from clipboard" ＋ icon: reads the clipboard on click, accepts many URLs, one per line, reports
  skipped ones. Resolves the playlist-add question in §8 (Q16, Q17).
  **Done:** `queueUrlsFromText(text)` (pure: links pulled out of prose, trailing `.,;:!?)]}` stripped, duplicates
  collapsed by href, verdicts from the queue's OWN `explainEntry` — never a second allow-list), `queueReadClipboard()`
  (nsITransferable/nsIClipboard, `null` on refusal, not `""`), `queueAddFromClipboard()` (inserts through
  `watchQueue.add` with `where:'next'`, so the ceiling/duplicate rules and its own notice still apply). The notice
  reports added + skipped and names the first refusal's HOST ("example.com: not a video page") — "unsupported-host" is
  our word, not the owner's. **Q16/Q17 answered:** any number of links per paste, added after the playing entry, with
  the count reported. `tests/video-skip-failed.test.cjs` is 16 passes; red when trailing punctuation is kept, red when
  the refusal sentence is replaced. Finding worth keeping: a function DECLARATION overwrites any same-named value in a
  `vm` context at instantiation, so the fake reader must be installed AFTER the script runs.
- **VQ-6.6** [done 2026-12-06] [ME] A filter box appears when the list has more than 12 items. It filters by title and does not change play
  order.
  **Done:** `queueSetFilter/queueFilterValue/queueFilterShown/queueFilterMatches`, composed INTO `queueVisibleIndices()`
  beside VQ-6.2's hide-watched rule (both filters apply; turning one on no longer drops what the other hid). The box is a
  plain `<input type=search>` in the list block, shown above twelve entries (and while it still holds text, so a narrowing
  list does not make the owner's query vanish). Matching is substring, case-insensitive, and **folded**: "zazolc" finds
  "Zażółć" through a diacritic map, because that is what a phone keyboard produces. Escape clears the field, not the
  queue. `tests/video-skip-failed.test.cjs` is 18 passes; red without the fold, red when the text filter is not applied,
  red when the box ignores the twelve-item rule. pl.json: "Filter titles". NOTE: this file must not contain the word the
  guard test rejects for inline translation — the fold's comment names the diacritics, not the language.
- **VQ-6.7** [done 2026-12-06] [ME] Titles learned while playing: the actor `State` title fills placeholder titles; refresh the list.
  **Done:** the actor's `state()` now REPLIES with a `title` (media `aria-label` / `title` / nearest labelled ancestor /
  document title, same order `list()` uses, a bare site name refused, 160 chars). `queueLearnTitle(index, title)` replaces
  only a placeholder (`/^(YouTube video|YouTube|Twitch channel|Twitch video)\b/`), trims and collapses whitespace, never
  overwrites a real title, refuses a bare site name and short junk, and returns false without a repaint when nothing
  changed — the unchanged case that actually reaches it is an embed repeating its own placeholder text on every poll.
  Wired into the queue poll BEFORE `watchControls()`, so the row, head and poster all show it on one repaint.
  `tests/video-skip-failed.test.cjs` is 19 passes; red when a real title is overwritten and red when the unchanged guard
  is removed. `video-actor-contract` still 6 (the field is produced by the actor, which is what that guard checks).
- **VQ-6.8** [done 2026-12-06] [ME] Keyboard when the card is focused: ↑ ↓ select, Enter plays, Delete removes, N and P next and previous.
  **Done:** `queueKeyboardAction(key)` (pure mapping) + `queueRunKeyboardAction(action)` (one performer), wired into the
  card's existing `onKey` capture listener after Space and ← →, so one place decides and one place acts. The selection is
  `queueKeyboardPick`, seeded from the playing entry and owned by the reorder pick while editing — which is why ↑ ↓
  cannot play anything. A clamped edge returns null and the key falls through; a key the rule does not claim is never
  swallowed (`if (!action) return;` before preventDefault); a held Enter does not restart the video; `event.repeat` only
  suppresses the play verb. Backspace is deliberately not Delete. `tests/video-skip-failed.test.cjs` is 20 passes; red
  when the selection starts one past the player, when a clamped edge claims the key, and when unclaimed keys are
  swallowed.
  Document in the README. Space stays owned by the card. See also VQ-1.25.
- **VQ-6.9** [done 2026-12-06] [ME] Repeat modes off / all / one with a single ⟲ icon that cycles. See also VQ-1.16.
  **Done:** `watchRepeat` + `QUEUE_REPEAT_ORDER = ['off','all','one']`, `queueRepeatCycle()`/`queueRepeatNext()`/
  `Glyph()`/`Label()`; one icon in the controls row (⟲ / ⟲∞ / ⟲¹, `aria-pressed` for anything but off, hover title names
  the state). The END-OF-VIDEO path now asks `queueRepeatNext()`: wrap to the first on `all`, replay the same entry on
  `one` **without marking it watched again**, end the queue on `off`. The mode is per open queue and never written to disk.
  `tests/video-skip-failed.test.cjs` is 10 passes; two of its assertions first proved only the function's arithmetic while
  the real caller still used the array neighbour — the test now reads the end-of-video path itself and fails red when that
  call is replaced.
- **VQ-6.10** [done 2026-12-06] [ME] Sleep timer ⏲: "stop after this item", or in 15, 30 or 60 min. One one-shot timer, notice when it
  fires. See also VQ-8.2.
  **Done:** ☾ was a button wired to an EMPTY function — it now cycles `off → item → 15 → 30 → 60 → off`. One `setTimeout`
  at a time: each change clears the previous id before arming, `item` arms no clock at all (the end-of-video path already
  runs there), `closeWatch()` cancels whatever was pending, and firing stops the player and says so. "Stop after this
  item" is consulted by the end-of-video path via `queueSleepAllowsAdvance()` and spends itself — the queue stops
  instead of rolling into the next title. `tests/video-skip-failed.test.cjs` is 11 passes; red when the stop is ignored
  and red when minutes are read as seconds. The timer lives in memory only.
- **VQ-6.11** [done 2026-12-06] [ME] Copy queue as Markdown and as plain URLs (icon, hover title).
  **Done:** one pure pair of formatters (`queueCopyText('markdown'|'urls')`) and one write
  (`queueCopyToClipboard`, the tree's own `nsIClipboardHelper` helper); two small icons **⧉** / **⛓** in the second row,
  each with its hover title. Markdown is `1. [title](url)` with `[ ] \` escaped (a `[live]` title would otherwise close
  the link text); a title with no URL is a line without a link. URL mode is bare links, one per line, duplicates kept,
  order as shown, and it reports how many it copied. Nothing here pauses playback, reaches the network or keeps a copy.
  `tests/video-skip-failed.test.cjs` is 12 passes; red when the escape is dropped and red when URL mode falls back to
  titles. pl.json: five titles.
- **VQ-6.12** [done 2026-12-06] [ME] The card shows "⏭ <title of next item>" on one line (truncated), plus the `2 / 7` position.
  **Done:** `queueNextLine()` beside `queuePosition()`; a `.zvp-queue-next` line under the transport row, created hidden and
  shown only while a next entry exists (the last item shows no line at all, not an empty one); CSS truncates it with
  ellipsis so a 160-character title cannot grow the card. `tests/video-skip-failed.test.cjs` covers the three cases
  (next / last / empty) and the CSS, red when the glyph is dropped.
- **VQ-6.15** [done 2026-12-06] [OWNER 2026-12-06] [ME] **The controls row is cluttered.** After VQ-6.1/6.2/6.4/6.5/6.9/6.10/6.11 the second
  row holds too many 26 px targets for a 175 px sidebar. The rare ones move behind one **⋯ "more"** button that expands
  them in place (no new card, no popup window): the YouTube-chrome toggle (⚙ "elementy sterujące YouTube"), repeat
  (⟲, "powtarzanie włączone"), copy as URLs (⛓), copy as Markdown (⧉). Everything used while watching stays on the
  bar: ⏮ ▶ ⏭, the transport, plus ✕ close. The visible row keeps at most eight targets; the expanded block is one row
  of the same icon buttons. Hover titles stay on every button and **⋯** carries `aria-expanded`. Two rules: no moved
  button loses its function, and the block is collapsed again on every new queue.
  **Done:** a third group `rowExtra` (`flex-basis: 100%`, so it takes its own line without moving the picture), hidden
  from the start; `button()` routes exactly four actions into it (`youtube-ui`, `repeat`, `copy-markdown`, `copy-urls`);
  **⋯** is the last button on the bar, toggles the group and mirrors it in `aria-expanded`/`aria-pressed`. Everything
  pressed while watching stayed on the bar on purpose (transport, marks, big view, audio, ＋). The bar still never wraps;
  opening the group does, on purpose, one line. `tests/video-skip-failed.test.cjs` is 17 passes; red when the group
  starts open, red when the routing sends the four to the ordinary row.
  **Owner task 0 update:** the former flex `nowrap` prevented the claimed separate line. The toolbar now uses
  explicit grid columns for the primary groups and a full-width optional More row, with horizontally scrollable
  fixed-size extra buttons on narrow cards. Sleep, clear/hide watched, A–B, YouTube UI, repeat, both copy actions,
  copy-at-time, speed and add-from-clipboard join More; transport, Big, close, audio and volume stay visible. Sidebar and Big share this UI.
  `tests/video-queue-more-layout.test.cjs` checks CSS contracts and `tests/video-one-slot.test.cjs` checks toggle,
  aria state and player lease: **proven by fake only**. Owner: in Zen check collapsed/expanded rows, narrow sidebar
  horizontal access and Big view, including keyboard focus and the continuing player. No real Gecko geometry claimed.
  Narrow-width follow-up: the first grid gave the second primary group its max-content width, potentially starving
  the five-button transport group. Both grid tracks now have shrinkable widths proportional to their current maximum 5/3
  buttons, and More itself can shrink with its peers. This is a CSS contract check, **proven by fake only**; actual
  minimum-size usability, clipping and icon legibility still need the narrow-sidebar Zen check above.
  Add-from-clipboard now also lives behind More: it is less frequent than transport and previously followed ⋯ in the
  primary group, contradicting the intended final-position rule. More remains the last primary button and add retains its
  existing click handler; one-slot fake and clipboard neighbor tests cover routing and function, not Gecko layout.
  Follow-up: the read-only embed-geometry diagnostic previously treated every second row as a defect; it now accepts
  only the explicitly separated More row and still flags wrapped primary/extra groups. `tests/embed-geometry-snippet.test.cjs`
  proves report classification in a fake, not the real geometry; neighboring video-check behavior remains unchanged.
- **VQ-6.16** [done 2026-12-06] [OWNER 2026-12-06] [BUG, ME] **"Pełny ekran" in the big-picture embed does not work.** It must behave exactly
  like the video-preview big picture's fullscreen (VQ-3b.3/3b.4: the same element, the same exit, the same
  `data-enlarged`/top-layer path). Diagnose from the source before changing anything: which element is enlarged, which
  press reaches which handler, and whether the big card's own fullscreen control is wired at all. Any fix needs a test
  that fails on the current code.
  **Done (two real defects, both in the source, both red-tested):**
  1. **The delegation was dead code.** `queueFullscreen()` delegates to `window.ZentralVideoPreview?.enlarged`, but the
     public surface built in `ZentralVideoPreview.uc.js` never had an `enlarged` key — the enlarge controller lives in
     `ZentralVideoSidebar.js` and was never published. So every press took the fallback, which sets
     `window.fullScreen` without a user gesture (refusable) while the card claimed `data-enlarged-fullscreen`: the button
     said "fullscreen", the screen did not change. Fixed by publishing the controller (`deps.enlargedController` from
     `publishEnlargeHandles()`, exposed as `get enlarged()`), so both enlarged surfaces use the one state machine.
  2. **The geometry could never win.** `applyQueueBigRect()` sets `data-big-moved` on every enlarged card, and
     `[data-enlarged][data-big-moved]` sets `left/top/width/height` with `!important`. The fullscreen rule carries fewer
     attributes, so `100vw/100vh` never applied where the window was placed. Fixed by remembering the placement and
     dropping `data-big-moved` while fullscreen lasts, restoring it (values included) on exit.
  Also corrected: the exit path now undoes with the path that ENTERED (`_zvpFsDelegated`), so a fallback that entered is
  not "undone" by toggling the controller INTO fullscreen. `tests/video-queue-fullscreen.test.cjs` is 8 passes; red when
  `enlarged` is renamed, when the placement is not dropped, and when the exit ignores which path entered.

- **VQ-6.13** [done 2026-12-06] [ME] Pref `video.queue.remember`, default OFF. When on: store only URL, title and watched flags (max 200,
  no positions) and restore them as a poster-state queue at startup. Cleared when the queue closes.
  **Done** as `zen.workspace.zentral.video_preview.queue_remember` (checkbox, false, translated, in the standalone copy and
  its order). `queueRememberSave/Load/Clear` decide the whole privacy story in one place: URL, title, `watched`,
  `skipped` — no position, no resume, no `src`, no index, 200-entry cap. Restore goes through the queue's own `start` with
  `autoplay:false`, so a remembered address is re-checked by the allow-list; it never replaces a queue already on screen.
  Saving rides the one render every list change goes through but only when the list is actually different (no write per
  clock tick); `closeWatch` clears it. `tests/video-skip-failed.test.cjs` 21 passes, red three ways: a `startSeconds`
  sneaking into the pref, a write on an unchanged render, and a restore that starts playing.
- **VQ-6.14** [done 2026-12-06] [ME] Queue remembers `originNoteId`. "Update note" replaces ONLY the numbered playlist block that was read,
  through a Notes event, and must be undoable through the notes' normal history. If Notes has no safe hook for that,
  write "WON'T DO, no safe hook" in the TODO and keep "Save as new note". See also VQ-12.4.
  **Done — Notes HAS a safe hook**, so this is not "WON'T DO". The hook is `store.update(id, body, "playlist-update")`:
  the same call the history restore and every other body edit use, which marks the note dirty, and the normal flush calls
  `snapHistory` before writing. Undo is therefore the notes' own version history — a second undo stack for one feature
  would be a second definition of "previous version". The seam is a custom event
  (`zentral-notes-update-playlist`, reply read back from `detail`) exactly like the save path's.
  `playlistBlockRange`/`queueNoteUpdateBody` splice ONLY the block `playlistNoteEntries` would return — fenced code
  skipped, prose that merely contains a link not treated as an entry — and refuse no-block, two-blocks and an empty queue
  instead of guessing. The copies live on both sides (`ZentralVideoPreview.uc.js` and `ZentralNotes.uc.js`), like
  `canonicalMediaKey`, because a standalone package cannot import the full pack; one test runs a table of notes through
  both. Also fixed: the notes menu passed only `noteTitle`, so the origin could never travel — it now passes `noteId`.
  `tests/video-skip-failed.test.cjs` 24 passes, red four ways: splicing the first of two blocks, rewriting the whole
  note, the Notes copy drifting on fences, and the button offered with no origin note (plus the missing `noteId`, red on
  its own).

### Phase 7. Notes side

- **VQ-7.1** [ME] Link menu in Notes: next to "Embed video" (`ZentralNotes.uc.js:20464`) add "Add to queue" and "Play
  next". A block with several links gets "Queue all links in this block".
  [halted] The link menu, its selected-link semantics and block boundaries are in the restricted Notes monolith. Video's
  queue-add API alone does not supply that integration contract. Resume with an allowed public contract or revised scope;
  do not invent an event or scan unrelated note content.
- **VQ-7.2** [ME] The note menu "Play embeds in Video" shows the count, and shows a disabled state with the reason when no
  entry can be played.
  [halted] The menu implementation and its disabled-state contract are in the restricted Notes monolith. Existing tests
  describe a shared note queue reader, not the complete menu behavior. Resume with an allowed public contract or revised
  scope; do not invent the menu or claim the existing test proves this row.
- **VQ-7.3** [ME] `noteWatchEntries` prefers the link label as title over the generic "YouTube video".
  [halted] `noteWatchEntries` and parsed embed-label handling are in the restricted Notes monolith. Existing tests cover
  some playlist-line labels and placeholders, not the requested embed-label behavior; resume with an allowed contract or
  revised scope rather than guessing or changing a Video-side fallback.
- **VQ-7.4** [ME] Extend `tests/video-playlist-note.test.cjs` with a generated round-trip: random titles with brackets,
  backslashes, pipes, emoji, newlines, 160+ characters. Write, read, compare. See also VQ-1.2, VQ-1.3.
  [halted] The specified test obtains writer and reader from the restricted Notes monolith. Its title/escaping contract
  cannot be verified under the standing no-read instruction; an allowed public contract or revised scope is needed.

### Phase 8. Robustness

- **VQ-8.1** [OWNER-PASTE] Does `ZoomManager.setZoomForBrowser(..., 0.62)` on the embed persist as site zoom for
  youtube-nocookie.com or player.twitch.tv (affecting normal tabs)? Write a Browser Console snippet that copies the
  result to the clipboard. If yes, reset the zoom on release or use a non-persisted zoom. See also VQ-10.15.
  [WAITING FOR TEST RESULT] `tests/console/video-zoom-persistence-probe.js` is a read-only three-phase paste: it
  compares the selected normal tab's baseline, a same-origin/container queue embed, and a different freshly opened normal
  tab after the queue closes. Use a disposable queue only: closing it can clear the remembered queue. The owner opens and
  closes everything manually; share only the copied numbers and comparison, never URLs or titles. A changed value needs
  interpretation, not an automatic fix. The phase/privacy/cleanup guards are proven by fake only, not Gecko persistence.
- **VQ-8.2** [done 2026-12-02] Fake queue timer contract: one recurring poll while playing, sleep deadline and poll
  cancelled on close. No separate countdown timer was found in the inspected sleep code; Gecko wake-ups remain unproven.
  Follow-up fake-only: close now also cancels and discards both removal and shuffle undo offers. Previously their
  timers and saved entries survived close, so a new queue could inherit an old undo. `video-queue-offer-close-lifecycle`
  drives real offer/close functions, including ordinary undo before close and protection of the next queue. In Zen,
  with a disposable queue, remove and shuffle, close, then open a different disposable queue and check its undo does
  not bring back the old entries; do not share URLs or titles. Real timers and UI remain unverified.
- **VQ-8.3 status:** HALTED: Tier 2 is incomplete. Poster protection is fake-tested only, and the existing live check's
  `watchQueue.start()` clears the remembered queue preference; public state cannot restore the full queue. Do not run it
  against an owner window or extend queue-mutating checks until a safe isolated queue/restoration contract is proven.
  Follow-up: `docs/video-live-isolation-contract.md` defines the required profile/queue/pref/concurrency and cleanup
  boundaries. The legacy check now fake-tests refusing a present poster, an unreadable queue state, and a poster opened
  during sampling; these are partial defenses only, not an implementation or proof of profile isolation. Its start still
  clears the remembered preference, so run it only in a disposable Zen profile with no queue data to keep. The requested
  non-destructive isolation and expanded active scenarios remain halted; no owner profile or live probe was touched.
- **VQ-8.3** [ME] Extend `tests/console/live-video-test.js` with: autoplay result (VQ-3.2), send-active-tab, add and
  remove with undo, repeat, failed-item skip. Keep it opening no tab, writing no pref, stopping after 90 s.
- **VQ-8.4** [ME] `README.md` of `additional/video`: update the "Watch queue" section for all of the above. Keep the
  one-slot and one-clock statements.
  [halted] The ordered comprehensive update follows the bug rows, several of which remain halted or need live evidence.
  Existing README additions describe shipped subsets only; revisit after those rows resolve rather than documenting
  unverified behavior as complete. The one-slot and one-clock statements remain in place.

### Phase 9. Native YouTube playlists (risky, last, behind a pref)

- **VQ-9.1** [ME] Pref `video.queue.native_playlists`, default off. Item type `ytlist` with src
  `https://www.youtube-nocookie.com/embed/videoseries?list=<id>&autoplay=1&...`. Accept `list` ids that match `PL`, `UU`,
  `OL`, `FL` plus a length check. Reject `RD` mixes. Extend the managed player's exact-key allow-list with `list` and
  test it. Contradicts VQ-1.1 for `videoseries` only in this gated mode; note that in the test.
- **VQ-9.2** [ME] Behaviour: one queue row "YouTube playlist (in YouTube's order)". The embed's `ended` fires per video
  inside the list, so do NOT auto-advance the queue on it. Manual next only, until VQ-9.3 proves the final position can
  be read.
- **VQ-9.3** [OWNER-PASTE] Investigate whether the actor or the embed can report the list index and length. Write the
  Browser Console snippet. If not possible, mark VQ-9.1 and 9.2 "dropped: insecure or not worth it" so that no future AI
  builds them.
  [halted] No paste exists yet. The current actor `State` reports one media clock but no playlist index/length, and the
  managed player rejects both `videoseries` and `list`; therefore it cannot currently exercise a native-list queue embed.
  Resume after establishing an isolated safe test surface and reviewed read-only provider interface. Do not bypass the
  URL gate or inject provider scripts; missing fields alone do not prove impossibility or justify dropping VQ-9.1/9.2.

### Phase 10. Live stress test snippet (one paste, report copied to the clipboard)

Goal: one file, `tools/console/video-stress.js`, that the owner pastes into the Browser Console (Ctrl+Shift+J) in real
Zen. It runs by itself, needs as little interaction as possible, takes careful measurements, finds problems in the whole
video queue feature (everything in Phases 1 to 9), and copies one report to the clipboard. The existing
`tests/console/live-video-test.js` is the legacy check and is unsafe for a profile containing a remembered queue; this one is the long, heavy one.

Rules for the whole phase:
- Feature-detect everything from Phases 1 to 9. A scenario whose feature does not exist yet is a SKIP that names the
  missing feature (for example "skip: queueAdd not present"). It is never a failure. That way the snippet is useful
  today and gets stronger as the phases land.
- One self-contained file, no imports, no network requests, 60 KB at most, a single async IIFE. It starts with the
  clipboard prelude (`tools/console/_auto-clipboard.js`, inlined by `tools/apply-console-clipboard.cjs`), so every line
  is copied even if a scenario throws.
- The report contains counts, timings and reason codes only. NEVER a page URL, tab title, queue item title, file path or
  profile name. Test items are identified as "item 1..n".
- It opens at most 3 temporary tabs, tracks each one it opens, and closes exactly those. It never touches, closes or
  navigates the owner's own tabs, except that the owner's focused playing tab is READ in VQ-10.13.
- It writes no pref where an API option exists. Where a pref is unavoidable it snapshots the value and restores it in a
  `finally` block (and also on abort and on the hard stop). The header comment lists every pref it may touch.
- Time budget: full mode at most 10 minutes, hard stop at 15, and a `MODE = "quick"` constant at the top for a run of
  about 2 minutes. Print one progress line per scenario ("[stress] 4/14 autoplay chain...") so the owner knows it is
  alive. Abort at any time with `window.__zentralStressAbort = true`; the header prints this line.

- **VQ-10.1** [ME] Skeleton: header comment (what it does, safety rules, prefs it may touch, how to abort), re-entrancy
  guard (refuse to start twice), LIFO cleanup registry run in `finally` / on abort / on hard stop, watchdog timer, abort
  flag checked by every wait, scenario runner with per-scenario try/catch and timing. A scenario that throws is a FAIL
  with the error's class and message, and the run continues.
  [done 2026-12-02] `tools/console/video-stress.js` supplies the skeleton; parser scenarios were added later in VQ-10.8. Its fake test covers the
  guard, scenario isolation, wait abort, watchdog and bounded LIFO cleanup (including a hung cleanup). For privacy,
  arbitrary exception messages are withheld; only reviewed `stressReason` text is printed. A scenario must cooperate
  with `api.active()` and `api.wait()` after asynchronous work; JavaScript cannot forcibly cancel an arbitrary promise.
  This is a fake-only proof, not a real Zen stress run.
- **VQ-10.2** [ME] Report builder: header (Zentral version, video BUILD, Zen version, OS, number of windows, date, mode,
  run length), "TOP PROBLEMS" first (ranked by severity), then the scenario table (pass / fail / skip, time, reason),
  then the measurements table, then the interaction log. Copy to the clipboard with `Cc["@mozilla.org/widget/clipboardhelper;1"]`
  directly at the end (not only through a button). Also print the report to the console in chunks of at most 20 KB, in
  case the clipboard fails. Cap the report at 120 KB with a visible "truncated" line. Last lines:
  `STRESS RESULT: n pass, m fail, k skip, p problems` and one machine-readable `ZSTRESS_JSON {...}` line, so two runs can
  be compared later.
  [done 2026-12-02] The skeleton builds a bounded ASCII report, with severity-ranked problems, scenario results,
  measurement and interaction sections, final summary and JSON. It reads the video build through the public diagnostics
  getter, copies directly and prints bounded chunks; unavailable metadata is `unknown`. The inlined prelude is passive
  so unrelated Browser Console text cannot overwrite the report. Scenario labels and reason codes must be authored
  constants, not page data. `video-stress-report` proves formatting, size, clipboard failure and overlapping pastes
  in fakes only. No live stress scenarios or Zen measurements exist yet.
- **VQ-10.3** [ME] Interaction preamble, ALL human steps up front, then "HANDS OFF". Print the numbered steps with a
  countdown, for example:
  `[stress] STEP 1 of 2 in 3... 2... 1... NOW: click a normal tab that is playing a YouTube video and leave it focused.
  You have 25 s.` Detect what the owner actually did (selected tab has sound or a video source) instead of trusting the
  countdown. If it is not detected in time, record "no active playing tab" and SKIP the scenarios that need it
  (VQ-10.13). STEP 2: "do not touch the mouse or keyboard until the line `DONE, you can use Zen again`". Print that line
  at the end. Everything after the interaction section is automatic.
  [done 2026-12-02] The preamble uses the selected tab's sound flag or matching unpaused Video scan entry, records only
  reason codes, skips `requiresActiveTab` scenarios when none is detected, and completes on abort. Fake-only tests cover
  both signals, wrong-tab rejection and privacy. The scan is the latest available scan, not proof of real-time playback;
  a real Zen interaction remains to be checked when stress scenarios are available.
- **VQ-10.4** [ME] Process sensor with `ChromeUtils.requestProcInfo()`: per process type RSS and CPU time, process count,
  Zen's whole tree total. Take samples at baseline, during each scenario and after. Use the median of 3 samples. Force a
  GC before every "after" memory sample (`Cu.forceGC()` or `windowUtils.garbageCollect()` if available). CPU % is
  computed from `cpuTime` deltas over the actual elapsed time.
  [done 2026-12-02] The stress skeleton samples a recursive process tree at baseline, while each scenario runs, and
  after; four reads provide three RSS/count/CPU-time samples and three elapsed-time CPU deltas. CPU is omitted if
  process identities change or counters are missing; short scenarios report an incomplete sample rather than claiming
  one. After samples attempt GC before each read and name unavailable GC. Tests prove the math and control flow with
  fake process data only; actual Zen process fields and measurements await a live stress run.
- **VQ-10.5** [ME] Console sensor: `Services.console.registerListener`. Count and classify (by message class, with no
  content text beyond the error type and file name inside the Zentral tree): every script error from a Zentral file,
  every `[Zentral video]` warning, and every unhandled promise rejection. Unregister in cleanup. Any script error from
  the Zentral tree during the run is a PROBLEM of high severity.
  [partial; halted] Fake-tested listener records counts and high-severity full-runtime-root script errors and unregisters
  during cleanup. It observes rejection events only in already-open browser windows; standalone source attribution and
  cross-process/new-window rejections are not established. Report labels those limits. Need verified Zen event/source
  shapes and a cross-process method before claiming the requested coverage; do not share messages or private paths.
  [additional fake-only console API subset] Gecko's upstream `nsIConsoleAPIStorage.addLogEventListener` supports a
  current-process listener distinct from `Services.console`: when available, the stress tool counts `warn` events
  whose first primitive string starts `[Zentral video]`, without serializing arguments or copying content. It removes
  the listener in cleanup and reports this count separately from script warnings because event overlap is unknown.
  An unavailable interface is explicitly reported without an invented zero warning count. Zen interface availability, event delivery, overhead, new windows and
  content-process coverage remain unverified; this is not a complete warning/rejection sensor.
  If the script listener, source root or every rejection listener is unavailable, their corresponding error/rejection
  counts are omitted rather than reported as zero; source-independent script warnings remain counted if their listener
  exists. A partial window enumeration still cannot prove complete coverage. These checks are fake-only.
- **VQ-10.6** [ME] Accounting sensors, installed for the run and restored in cleanup: (a) wrapper around
  `window.setTimeout/clearTimeout/setInterval/clearInterval` that counts created, cleared and still-pending handles (any
  pending interval at idle is a PROBLEM; more than 1 pending recurring timer while playing is a PROBLEM; timers left
  after queue close is a PROBLEM); (b) MutationObserver on the queue card and the Video card counting attribute and text
  mutations per minute, by kind (the §6k probe metric); (c) DOM node count of the window and under the cards, and the
  number of `.zvp-queue-browser` elements.
  [partial; halted] Fake-tested selected-window accounting records post-install timers, card mutations and DOM counts;
  it restores wrappers without clearing existing timers and avoids overwriting a subsequent wrapper. Scenarios must call
  `api.refreshAccounting()` when creating/replacing cards. Window-wide timers include unrelated features and omit
  pre-existing handles, so no queue-specific leak threshold is asserted without a verified ownership method. Real Zen
  accounting and attribution remain unproven.
  [additional fake-only accounting] Every child-list record is now counted and reported separately (including per-minute
  rate), so element replacement is not invisible just because its direct nodes are not text. Text mutations still count
  `characterData` and direct text-node child-list records; structural and text totals can overlap and do not claim to
  identify nested text changes. Rates use the whole sensor lifetime, not only time when a particular card existed.
  Observer delivery, CPU cost and queue-owned timer attribution remain unverified in Zen.
  Cards that were never observed (absent or observer installation failed) now report mutations unavailable instead of
  zero. `mutation-coverage-observed` only means at least one observer was installed, not complete coverage throughout
  the run. Replacement still requires explicit refresh. Fake tests cover absent/failing observers and cleanup only.
  Timer wrappers are verified after assignment, including silent rejection; a missing or partially installed sensor
  reports accounting unavailable rather than zero timer counts, and restores any wrappers it installed. This is
  fake-only and does not establish ownership of window timers or detect handles that predate installation.
  The accounting test now controls its fake wall clock: two records over two seconds must yield 60 per minute, and a
  zero-duration observation must omit rates. This corrects its timing-dependent measurement without weakening the
  existing assertions; actual Zen observer delivery and costs remain unverified.
  Static timer inventory: the queue clock is the rearming `watchPoll` timeout; sleep, advance, remove-undo and
  shuffle-undo are separate one-shot deadlines. Closing clears those five; fake lifecycle tests cover them, not a complete
  live census. Discovery, source-visibility and caption intervals belong to the wider Video feature, while startup
  remember, source handoff waits, section-label resets, player retries, compact checks and probe timeouts have distinct
  lifetimes. An already-installed window wrapper sees only later handles and has no reliable origin/owner metadata;
  callback names, stack strings or timer delay are not an ownership contract. Queue-only thresholds remain halted until
  explicit ownership and pre-install handle coverage exist, and no unrelated timers may be counted as queue leaks.
- **VQ-10.7** [ME] Idle matrix, 20 s each (full mode): no queue; queue with a poster; player playing; player paused;
  player in audio-only; queue big view open. Report CPU %, mutations per minute and pending timers per state.
  Thresholds in VQ-10.16. A poster-state or paused card that writes attributes while idle is a PROBLEM. See also §6k,
  §14.1.
  [halted] VQ-10.6 does not yet identify queue-owned or pre-existing timers. `watchQueue.start()` also calls
  `closeWatch()`, which clears the remembered queue pref, and `state()` does not expose the entire queue to restore it.
  Establish a tested safe ownership/restoration strategy before running the matrix; no owner queue was touched.
- **VQ-10.8** [ME] Parser table scenario (no network): feed `watchEntry` / `explainEntry` / `canonicalMediaKey` a table of
  valid and invalid URLs (videoseries, live_stream, list-only, music.youtube, shorts, live, clips, reserved Twitch names,
  ports, credentials, http, long titles, unicode) and compare to expected reason codes. If the Notes pure functions are
  reachable (the test export object), also run the title round-trip with brackets and backslashes. Otherwise SKIP with
  the reason. See also VQ-1.1 to VQ-2.7.
  [done 2026-12-02] Four feature-detected pure scenarios exercise the Video parser table and, when exposed, `watchEntry`
  and Notes title round-trip. Missing functions produce named SKIPs; no test seam is installed or Notes monolith read by
  the snippet. The shipped Video seam currently exposes the first two parser functions only when a seam existed before
  module initialization; `watchEntry` is not exported. Tests use the real Video functions in a fake environment and a
  fake Notes contract. No real Zen parser results or Notes behavior are claimed.
- **VQ-10.9** [ME] Autoplay chain: start a 3-item queue through the public API with autoplay on. For each item record
  time to first media, whether a manual click was needed (the `autoplay` state from VQ-3.2), time from `ended` to the
  next item's first media, and the number of automatic advances. To avoid waiting for whole videos, seek to
  `duration - 3 s` once playing. Run it once with the window in front and once after `window.minimize()` followed by
  `window.restore()` (VQ-3.8). A needed click, or an advance slower than the threshold, is a PROBLEM.
- **VQ-10.10** [ME] Failure paths: an item with an invalid video id, a Twitch channel that is probably offline, and a
  live channel. Verify within the configured time: the failed state is set (VQ-5.1), no hang, "skip failed" advances when
  enabled through the API option, and the live limit advances (VQ-5.3). The queue must never stay stuck on a failed item
  for more than the threshold.
- **VQ-10.11** [ME] Management storm: a seeded pseudo-random sequence (seed printed in the report) of 500 operations: add
  to end, add next, remove with undo, move up/down, drag-style move, jump, next, previous, shuffle, mark watched, repeat
  toggle, clear watched. After EVERY operation check the invariants: at most 1 lease, the active entry exists in the
  list, all indices valid, length at most the cap, no duplicate canonical keys unless allowed, no thrown error, the card
  height does not change while an entry is active. On the first violation stop the scenario and put the last 20
  operations (names only) into the report.
- **VQ-10.12** [ME] Lifecycle leak loop: 30 cycles of open queue, play, big view on, big view off, close. After cycles
  10, 20 and 30 force GC and sample RSS, window node count, pending timers, listener count if available,
  `ZentralMediaPlayer.current`, and the number of `.zvp-queue-browser` nodes. Fit a growth slope. Any leftover browser
  node or lease, or an RSS slope above the threshold, is a PROBLEM. Cleanup must leave the state it found.
- **VQ-10.13** [ME] Send-active-tab (uses the tab from VQ-10.3, read only): call `whyNoHandoff` on it and report the
  code; if allowed, run the real "send active tab" path, verify the embed advances, verify the original gets paused and
  NOT closed, and then close the queue and restore the original's play state. Also open one temporary tab with a
  supported URL, discard it (`gBrowser.discardBrowser`), send it, and verify it was not woken. Also, with 3 temporary
  tabs selected, run "Add N tabs to queue" and verify the order. Close all temporary tabs in cleanup.
- **VQ-10.14** [ME] Window and focus changes while playing: switch the selected tab back and forth 10 times, minimize and
  restore, resize the window, toggle fullscreen once if the API allows it. Verify the queue neither loses its player nor
  throws, and that the clock keeps updating after each change.
- **VQ-10.15** [ME] Zoom check (resolves VQ-8.1 live): read the embed's zoom through `ZoomManager.getZoomForBrowser`
  (expect the 0.62 / 0.75 values), then after closing the queue verify that a temporary normal tab on the same host
  family keeps zoom 1. A persisted zoom is a PROBLEM.
- **VQ-10.16** [ME] Verdict. A config object at the top holds every threshold, with defaults: idle CPU above 0.5 % per
  state, any attribute mutation at idle in poster or paused state, more than 1 recurring timer while playing, any
  recurring timer at idle, RSS growth per lifecycle cycle above 2 MB after GC, advance latency above 8 s (hidden window
  above 12 s), time to first media above 15 s, a needed manual click, any Zentral script error, any leftover browser
  node or lease. Each breach becomes `PROBLEM [high|medium|low] <name>: <value> vs <limit>`; "TOP PROBLEMS" lists the
  worst 5 with the scenario that produced each.
  [done 2026-12-02] Thresholds and `api.verdict` compare explicit finite measurements, record ranked problems, and list
  the top five plus the complete bounded problems table. Fake tests cover every boundary and missing/unattributed data;
  timer verdicts require explicitly verified queue ownership. The later scenarios must supply their measurements;
  existing window-wide timer counts are not queue evidence. No live Zen thresholds have been evaluated.
- **VQ-10.17** [ME] Repeatability: print the seed and the thresholds in the report. A run that was aborted or hit the
  hard stop is labelled "INCOMPLETE" in the first line of the report, with the list of scenarios that did not run.
  [done 2026-12-02] Reports print the fixed seed and all configured limits; `api.random()` yields a deterministic sequence
  for future scenarios. Abort, watchdog and runner errors mark the first line incomplete and list uncompleted scenarios,
  subject to the existing report cap. Fake tests cover repeatability and both stop paths; no Zen run has been observed.
- **VQ-10.18** [ME] Tests for the snippet itself in `tests/video-stress-snippet.test.cjs`, run in a fake chrome environment
  (mock Services, ChromeUtils, Cc/Ci, gBrowser, window): the file parses; the cleanup registry runs when a scenario
  throws, on abort and on the hard stop; a second paste is refused; the abort flag stops a wait; the report stays under
  120 KB; a canary item title and a canary URL given to the fake queue never appear in the report; no unguarded pref
  write exists (static check); a missing feature gives SKIP with a name and never FAIL; the progress line is printed once
  per scenario.
  [done 2026-12-02] The dedicated test exercises the current snippet in fake chrome, including a private fake queue
  canary, missing features, abort/watchdog cleanup, re-entry, bounds and one progress line per scenario. The current
  snippet writes no prefs. Future scenarios must extend the contract; fake results do not prove Gecko behavior.
- **VQ-10.19** [ME] Docs: add the snippet to the "Console pastes" part of `additional/video/README.md` (what it does, the
  two interaction steps, how long it takes, what the numbers mean, how to abort, what to send back), and to `docs/` for
  the owner. State that the older `live-video-test.js` and `video-ab.js` remain.
  [done 2026-12-02] The Video README links `docs/video-audit-checklist.md`, which describes the current partial implementation,
  steps, abort, privacy, sensor limits and existing pastes. The planned queue scenarios and full run are explicitly not
  claimed; update the handoff when they land. Documentation and fake tests do not prove Zen behavior.
- **VQ-10.20** [ME] Stress scenarios for VQ-1.8 to VQ-1.24 where measurable: resume across surface change, near-end
  resume, a deliberately failing clock read, a second temporary window for the arbitration check (open one, close it in
  cleanup), provider health flags in the report. Each feature-detected; absent = SKIP with the name.
- **VQ-10.21** [ME] Stress scenarios for VQ-1.25 to VQ-1.32 where measurable: key events with no coordinates, a live item
  (no checkpoint written), ad flag on and off with a fake document, volume carried across 3 advances, pinned-skip count
  in the report. Feature-detected; absent = SKIP with the name.

### Phase 11. Nice-to-have features (independent; the owner deletes what he does not want)

Rules for this phase: no network request from browser chrome; no remote title or thumbnail lookups; every feature gets a
pref (default off unless it only adds an icon); icons with hover titles, no text labels.

- **VQ-11.1** [ME] Add from anywhere: the link context menu ("Add to Zentral queue", "Play next") and the page context
  menu for the current page, using the already-available context-menu link URL (no content script on other sites). Drag a
  link, URL text or tab onto the Video card = add to end. Uses `queueAdd` (VQ-2.9).
  [done 2026-12-02; proven by fake only] Default-off page/link menu uses the context browser or link and `watchQueue.add`;
  an un-restored remembered queue disables the actions rather than being overwritten. Existing card-drop path is covered
  by `video-skip-failed`. Gecko menu targeting, provider playback and drag behavior require an owner Zen check; please
  enable the setting and report whether valid page/link actions and card drops append without replacing the queue.
- **VQ-11.2** [ME] Timestamp notes (unique to Zentral): a ★ icon inserts a line `[mm:ss](https://youtu.be/<id>?t=<s>)`
  into a chosen or last-used note, with an optional label prompt. Pick the note with the same menu as "Save playlist to a
  note". A note's timestamp link opens through the queue at that time (VQ-2.3). Test the line builder and the parser.
  [halted] The allowed Video-side save action dispatches a playlist-specific event, not a verified chosen-note line
  insertion contract. The required Notes menu, writer and parser cannot be inspected under the no-read restriction;
  resume with an allowed public contract or revised scope, without inventing an event or escaping rule.
- **VQ-11.3** [ME] Snapshot to note (investigate first): can `browser.drawSnapshot` or the actor capture the embed's
  picture? If yes, an icon saves a PNG as a note attachment next to the timestamp line. If hardware video renders blank,
  mark the task "dropped: not feasible" so nobody retries it. [OWNER-PASTE] diagnostic snippet that copies the result.
  [WAITING FOR TEST RESULT] Paste `tests/console/video-snapshot-probe.js` in Zen with a visible queue VOD playing.
  Inspect the temporary local image, choose Picture visible, Blank video, or Unsure, and share only the copied report;
  do not share the image, URL or title. A dark scene or player controls without a visible video are inconclusive. The
  probe's lifecycle/privacy are proven by fake only. Note attachment integration remains blocked by the restricted Notes
  monolith; a successful snapshot alone does not establish it.
  [owner result received] `VQ-11.3 snapshot probe: picture visible (owner observation; attachment integration not tested)`.
  This confirms visible pixels for that observed Zen run, so do not drop the snapshot as infeasible based on blank video.
  Capture reliability across providers/hardware and writing an attachment to the restricted Notes implementation remain open.
  Video-side feasibility is limited to that observed 480-pixel-max local drawSnapshot preview: it is evidence of a
  visible picture in one run, not proof of full-resolution PNG export, DRM support, all providers, timestamp identity,
  or a safe attachment API. The probe now checks the actor document global as well as the player lease before displaying
  an asynchronously returned bitmap; a fake same-lease navigation verifies stale frames are closed and not displayed.
  Repeat the existing snapshot probe on a visible disposable VOD after a same-lease navigation if possible; share only
  the copied bounded result, never the image or address. Attachment work remains halted by the Notes no-read restriction.
- **VQ-11.4** [ME] Copy link at the current time: icon copies `https://youtu.be/<id>?t=<s>` or the Twitch VOD `?t=`
  form. Short or long form is a pref.
  **[done 2026-12-02; proven by fake only]** ◷ in More copies a canonical YouTube or Twitch VOD link using the
  last observed clock, without changing playback. A default-on setting chooses short YouTube URLs; Twitch uses its
  VOD form. Unknown/unread clocks, live streams, ads and detected divergence refuse without overwriting clipboard.
  Provider ad/divergence detection is best-effort. Owner: in Zen test the copy button on a known VOD after seeking,
  then compare the copied timestamp with the displayed clock; do not share the link or title.
- **VQ-11.5** [ME] Named lists and Watch later: "Watch later" is a special note whose list is the queue source; ＋ on the
  card or in the menu adds the current entry to it. "Play Watch later" starts it. Recently played (last 50, URL and title
  only, no positions) is opt-in, default off, with a clear button. Reuses the existing playlist-note format; no new
  syntax. See also VQ-12.8.
- **VQ-11.6** [ME] Speed control: ‹ › icons change playback rate in 0.25 steps (0.5 to 2), the rate is remembered per
  queue (not per video), and a small label shows only when the rate is not 1. The actor already has `rateRelative`; check
  the UI and tests before adding anything. Add an A-B loop (two icon presses mark A and B; the existing 1 s clock seeks
  back; precision is about 1 s and the README says so). See also VQ-1.29.
  [speed controls 2026-12-02; proven by fake only] Controls under More use a bounded absolute actor write, one in-flight
  request and the existing queue-level settings learner; a non-1× rate is shown in the header. Owner: in Zen test rate
  bounds, next-item carry and the non-1× label on a VOD; fake tests do not establish provider behavior. Do not share a
  title or URL.
  **[done 2026-12-02; proven by fake only]** A–B under More marks start, then end, then clears; the existing poll
  seeks once per in-flight rewind, wins over end-of-item advance and clears on unload or item change. Live/ad clocks,
  invalid end points and failed seeks are refused; hidden playing loops reuse a 1-second poll, not another timer.
  Owner: in Zen mark A and B on a VOD and check repeated rewind and cleanup after changing item, without sharing URLs
  or titles. Timing and provider seek behavior remain unproven; poll-based precision is approximately one second.
  **[HALTED: A–B across document navigation]** A fake counterexample in
  `tests/audit-prototypes/video-loop-document-scope.cjs` keeps the same queue entry and lease, changes the actor document,
  and has the divergence check return false; the existing loop then sends a seek using the old marks. The fake does not
  establish whether this is a same-video reload, a different provider video, or reachable in Zen. Determine whether
  marks should clear or survive same-video reloads, and how to verify video identity without trusting unverified keys,
  before changing the loop. Do not infer real seek or playback behavior from the prototype.
- **VQ-11.7** [ME] Per-item trim: optional start and end seconds per entry (skip an intro, stop before an outro). Stored
  in the queue and, when saved, as `?t=` plus an `end=` hint in the playlist note line. The end uses the same single
  clock, so it is accurate to about 1 s. Test the parser and the end-of-trim advance.
  [halted] The required saved-note `end=` round-trip depends on the restricted Notes writer/reader. Video's existing
  start-time parser does not establish how Notes writes and reads an end hint. Resume with an allowed Notes contract or
  revised scope; queue-only trimming would not satisfy the saved-note requirement.
- **VQ-11.8** [ME] Media keys and OS media controls (investigate first): can the queue's
  `browser.browsingContext.mediaController` be wired so hardware Next/Previous keys move the queue, and does the OS media
  overlay show a sane title? Check how it coexists with Zen's own sidebar media controller
  (`zen.mediacontrols.enabled`) so there are not two controllers for one video. [OWNER-PASTE] diagnostic snippet. If it
  is not workable without injecting scripts into the provider page, mark it "dropped" (the existing rule: nothing is
  installed into the provider document).
  [WAITING FOR TEST RESULT] With a queue VOD playing, paste `tests/console/video-media-keys-probe.js` and share its
  copied boolean report. Separately, with a disposable queue, observe whether hardware Next/Previous advance the queue,
  whether the OS overlay title is sensible, and whether Zen shows duplicate controls; report observations only, not titles
  or URLs. The paste itself invokes no controls and fake tests prove only report filtering and lease ownership. Method
  presence or supported keys alone do not establish a way to intercept or route hardware keys.
  [owner result received] `controller=present zen-sidebar-pref=on active=yes playing=yes audible=yes next-method=yes previous-method=yes next-supported=no previous-supported=no`.
  The owner supplied the probe result only; hardware key routing, OS overlay quality and duplicate controls were not observed
  in this report. The unavailable supported keys do not by themselves prove that implementing queue routing is impossible.
- **VQ-11.9** [ME] Floating mini player (investigate first): a pop-out of the queue's picture using Firefox's own
  picture-in-picture, with "closing the window keeps the sound" like the other Zen PiP mods. Must not create a second
  player or lease. If the embed cannot be put into PiP, mark "dropped". see also §2.1 (the owner's hold on the mini
  player) and §6l.2 row 9.
  [halted] The owner's explicit §2.1 hold says not to start or design the mini player or add its preference. No PiP
  spike or feasibility conclusion until the hold is lifted; do not mark it dropped without evidence.
- **VQ-11.10** [ME] Pause other media while the queue plays: pref `video.queue.pause_others`, default off. When the queue
  starts or advances, pause other tabs that are currently playing sound (not private or container tabs, not the owner's
  active call tab), through the browser's own pause call, and offer a one-click "resume what was paused". Never closes or
  navigates anything. Test with fake tabs; list in the TODO that it must skip tabs with `sharingState` or camera use.
- **VQ-11.11** [ME] Export and external player: copy or save the queue as an `.m3u8` of canonical URLs, and an optional
  "Open in external player" (mpv or VLC) with the program path set by the owner in a pref. Launch without a shell, pass
  only canonical allow-listed URLs, never anything else. Default off and hidden until a path is set. (Matches the
  owner's earlier answer that the mini player may use an external program — §8 Q9.)
- **VQ-11.12** [ME] Total and remaining time: show the sum of known durations in the list header ("≈ 1 h 12 m left").
  Durations are learned only while items play (no network), so unknown items count as "?" and the label says it is
  partial. Test.
  **[done 2026-12-02; proven by fake only]** Queue clock observations attach finite positive non-live, non-ad
  durations to the entry; the Playlist header shows known total and remaining estimates with a partial/? count.
  Reordering keeps entry durations; no network or new timer. Provider ad and divergence detection have existing
  limitations, so live accuracy is not established. Owner: in Zen play two known VODs, open Playlist and paste/report
  the header before and after each is learned, after seeking and reordering; do not include titles or URLs.
  [owner observation] In Zen the header showed `19 m` total, `9 m` remaining and `częściowo (? 5)`; the numbers appeared
  to describe just the first/current video, rather than the full playlist as expected. This is consistent with the present
  implementation summing known durations only while other entries are unknown; it is not a full-playlist estimate. The
  result does not establish what happens after later durations are learned. Track the requested improvement in VQ-11.14.
  [owner result on bc0d83d] The duration total collects correctly as each video loads; currently every video must be
  loaded to learn all lengths. This confirms the observed gradual accumulation, not a safe way to fetch unknown durations
  in advance; the requested one-button check remains VQ-11.14.
- **VQ-11.13** [ME] Duplicate cleanup across lists: one icon removes items that also exist in Watch later, are already
  watched, or are failed. Shows a count and a 5 s undo (VQ-6.1).

- **VQ-11.14** [ME] Full playlist duration expectation (owner report): investigate whether trustworthy durations already
  available from queue source items, existing discovery, or explicit user-provided metadata can be retained without waking
  sleeping tabs, opening extra players, injecting provider scripts, or adding chrome network requests. `watchEntry` currently
  constructs entries without copying duration; never trust arbitrary or stale duration without identity/live/ad validation.
  Explore safe sources and explain limitations before implementing; unknown lengths cannot honestly be calculated from a URL
  alone. Keep the partial count for unknowns and avoid presenting the known-only subtotal as the full playlist. Test mixed,
  all-unknown, stale, ad/live, reordered and duplicate entries and the existing clock-learnt-duration neighbor; any new metadata
  path needs fake tests plus a privacy-safe live Zen check. Respect the restricted Notes monolith and one-managed-player rule.
  **[OWNER REQUEST: playlist duration check button]** Add a small button to the right of the Playlist header's total and
  remaining-time text (for example, `Playlista · ≈ 6 h 57 m łącznie · ≈ 6 h 52 m pozostało`). On explicit press it should
  check the lengths of all queue videos whose duration is unknown, update the totals as trustworthy results arrive, and
  leave inaccessible/live/unknown results clearly marked as unknown. It must not unexpectedly change the playing item,
  open another player, wake sleeping tabs or misidentify ad durations. Provide bounded work, cancellation/cleanup, clear
  progress and failure feedback, accessible name, and tests for mixed results, queue changes and stale replies. The source
  of reliable durations and any external requests must be designed and reviewed: the existing no-network-from-browser-
  chrome rule still applies, and a button press is not permission to bypass it. No implementation or working provider
  duration API is established yet; keep this request open alongside the metadata investigation below.
  [label subset 2026-12-02; proven by fake only] Partial summaries identify both amounts as known-only; when every entry
  is unknown the header says no durations are known instead of implying zero. Complete summaries retain total/remaining
  labels. This does not discover any new lengths or satisfy the full-playlist request. Owner: after updating Video, inspect
  Playlist with all unknown entries, one learned duration and all learned durations; report the wording/counts only, not
  URLs or titles. Gecko/provider behavior remains unverified.

  [metadata investigation; halted pending verifiable evidence] `planTabPlay` supplies only URL and title, including
  the non-waking selected-tabs route; pasted addresses likewise have no duration. `watchEntry` reconstructs entries from
  the validated URL/title/start time, and `acceptQueueItems` invokes it on both start and add. Discovery can contain a
  duration but a directly inspected source does not establish that it is not an ad or that the media identity still
  matches the requested queue entry after navigation. Do not copy this number merely because the tab URL matches.
  An explicit metadata shape, its provenance and freshness/identity/ad/live contract would need to be verified before
  reuse. The owner can still check known-only labels in Zen; no extra network, waking or second player was added.

### Phase 12. Integrations and light nice-to-have (independent; the owner deletes what he does not want)

Rules: no network request from browser chrome; communication between mods is by window custom events with a reply
written into `detail` (the pattern `zentral-notes-save-playlist` already uses), never by importing another mod; standalone
installs must keep working when the other mod is absent; every feature has a pref.

- **VQ-12.1** [ME] RSS to queue: in the RSS display, an item whose link passes the queue's allow-list gets ＋ (add to end)
  and ▶ (play now) icons; a feed header gets "Queue unread videos". The RSS mod announces `zentral-queue-add-request` with
  `{items}` for eligible links only (links the queue can actually embed); Video answers in `detail` (`{added, skipped}`).
  YouTube channel feeds are the main use. Nothing is fetched beyond what RSS already fetches. Tests for both sides with a
  fake event.
- **VQ-12.2** [ME] — **cancelled** by the owner (2026-12-05). No number reuse; see VQ-12.3.
- **VQ-12.3** [ME] Calendar item that starts a playlist: a calendar item (reminder or event) may point to a playlist note.
  When it fires, its alert has a ▶ button; the click (a real gesture) starts the queue. Never autoplays audio with no
  click. Needs the playlist-note format only, no new syntax. Test the item field and the handler.
- **VQ-12.4** [ME] Watched marks that survive: opt-in `video.queue.write_watched_to_note`. When a queue was started from a
  note, a watched item is marked in that note's list line (a leading ✓ in the link label), edited in place with the same
  undoable-edit path as "Update note" (VQ-6.14). The reader (VQ-1.3) must ignore the mark when comparing titles. Off by
  default.
- **VQ-12.5** [ME] Captions: pref `video.queue.captions` (off / on / follow Zentral language). Extends the managed player's
  exact-key allow-list with `cc_load_policy` (value 1) and `hl` (two-letter code, optional region) and nothing else; the
  clean surface otherwise hides the caption button. English and Polish first. Allow-list test must reject every other
  key.
  **[done 2026-12-02; proven by fake only]** Default-off queue setting applies on the next YouTube player open;
  follow mode resolves Zentral's English/Polish language and browser fallback. The managed player allows only the two
  specified extra keys and validates values; Twitch and other keys are unchanged. Provider caption availability and
  actual language behavior remain unproven: owner may try all three modes on a captioned VOD in Zen and report whether
  captions appear and which language is selected, without sharing the title or URL.
- **VQ-12.6** [ME] Volume: wheel over the card and a volume icon, remembered per queue and re-applied per item (builds on
  VQ-1.29). A mute icon already exists; the volume level shows only while changing.
  [done 2026-12-02; proven by fake only] A default-off setting enables the mute icon and bounded wheel volume; controls,
  playlist scrolling and modified/horizontal gestures keep their wheel. Successful actor replies feed the existing queue
  settings learner; a short-lived level label is cleared by the existing poll, with no new timer. Owner: enable it in Zen,
  test wheel over the card and picture, mute, playlist scrolling and carry to the next item; do not share titles or URLs.
  Remote-browser wheel delivery, provider behavior and label timing are unproven in Gecko.
- **VQ-12.7** [ME] Follow group: a toggle on a running group queue. New tabs that join that group are appended with
  `queueAdd`; tabs that leave are never removed from the running queue. One MutationObserver on the group section while
  the toggle is on, disconnected on close. Test with a fake section.
  [halted] The queue currently records a group label rather than its originating section/header identity, so matching a
  label after workspace or header changes could follow the wrong group. Existing section observers have independent
  lifetime, and any new subtree observer needs the AGENTS.md measured-cost record. Resume with a stable identity and
  teardown contract plus live observer-cost evidence (AUD-07); do not guess from labels.
- **VQ-12.8** [ME] Park video: tab menu "Add to Watch later and close tab" (needs VQ-11.5). Adds the canonical URL and
  title to the Watch later note, then closes the tab, with a 5 s "Undo" that reopens it through session restore. Helps cut
  the number of open tabs.
- **VQ-12.9** [ME] Queue shortcuts: play/pause, next, previous and "send active tab" as user-defined key combinations of at
  least 2 keys, using the same keybind mechanism as the panel shortcuts. Default empty. They work while focus is in any
  page of this window, never while typing in a text field (same `isTyping` rule as the card). See also VQ-4.5.
  [halted] The card's typing rule examines the chrome key event's composed path; remote-page text-field exposure and
  delivery in Zen are not established. The existing send shortcut is a separate capture listener without that guard.
  Resume with a privacy-safe live probe or documented Gecko contract and a verified single-owner conflict policy; do not
  claim window-wide typing protection from a chrome-only fake or add a competing listener by guesswork.
  Owner probe `tests/console/video-remote-key-probe.js`: paste, run `zentralKeyProbe('page')`, focus ordinary non-editable
  content and press a few keys within 10 seconds; then run `zentralKeyProbe('field')`, focus a harmless empty page text
  field and type a few characters without submitting. Share only its copied counts and confirm the intended focus; clear
  the harmless field afterwards. `zentralKeyProbe('clear')` cancels. The probe records no keys or field values, and fake
  cleanup/privacy checks do not establish remote Gecko delivery or the separate single-owner policy.
- **VQ-12.10** [ME] Track-change toast: pref `video.queue.notify_hidden`, default off. When the window is hidden or
  minimized and the queue advances, show one system notification with the item title only, no picture, through the
  platform alert service. Useful while another program is in front. One notification per advance, replaced not stacked.
  **[done 2026-12-02; proven by fake only]** Default-off Video setting, with title-only named platform alerts for
  successful track changes in hidden/minimized windows, including poster advances; no timer or network. Repeat of the
  same entry and failures do not notify. Alert replacement and window visibility are unproven in Zen: owner may enable
  the setting, hide/minimize Zen and advance twice, then report whether only one alert appears (do not share titles).
- **VQ-12.11** [ME] Doctor/diagnostics integration: add a "Video queue" section to `tools/console/doctor.js` and to the
  diagnostics module report: queue state, `providerHealth`, the autoplay result (VQ-3.2), pending timers, last 5 failure
  reason codes. Counts and codes only, no URLs or titles.
  [halted] VQ-1.19 provider health waits for the owner Twitch embed result. The public queue state does not expose
  provider health, complete queue-timer ownership, or a reviewed five-code failure history; `watchFailed` only logs.
  Resume after those contracts are established; do not report unrelated window timers or arbitrary log messages as
  queue counts/codes.


- **VQ-12.12** [ME] Optional live chat for the embedded video player, requested 2026-12-02: investigate Twitch and
  YouTube, then offer an explicitly opt-in, default off chat surface without changing playback. Twitch's normal popout
  uses `https://www.twitch.tv/popout/<channel>/chat?popout=` (channel name, not a clip/VOD id); its documented iframe
  instead uses `https://www.twitch.tv/embed/<channel>/chat?parent=<embedding-domain>`
  (https://dev.twitch.tv/docs/embed/chat/). YouTube documents live-stream/Premiere chat iframe
  `https://www.youtube.com/live_chat?v=<video-id>&embed_domain=<embedding-domain>` and says the domain must match
  (https://support.google.com/youtube/answer/2524549?hl=en). A YouTube popout form
  `https://www.youtube.com/live_chat?is_popout=1&v=<video-id>` is reported by third parties
  (https://streamrsc.com/streaming-resource/youtube-live-chat-overlay); verify current behavior, not an official embed
  promise. Chat availability, replay and login behavior must be checked per provider; not every queue item has live chat.

  Compare: (1) a separate window/popout uses the provider's own UI, is independently movable and avoids attaching another
  remote browser to the card, but consumes window space and may not track queue changes; (2) another <browser> beside
  the player integrates layout and can follow the current item, but costs a second remote document, needs lifetime,
  teardown, authentication, privacy, focus and reload/atomic-move review, and must never compete for the one managed
  video lease; (3) provider chat inside the video element itself is not an assumption: video embeds and chat endpoints
  are separate surfaces and overlaying a player may break provider rules or interaction. Do not weaken the managed-player
  URL allow-list or create a second video player to load chat. A separate opt-in window is the initial lower-risk
  candidate, not a final decision: verify Zen behavior and owner preference before implementing an attached alternative.

  Plan safe channel/video-ID derivation from validated current item only (Twitch clip/VOD cannot be guessed as channel),
  unavailable/disabled chat, login/container/private isolation, queue advance and stale chat, resize/fullscreen, cleanup,
  provider refusal and resource costs. Do not fetch chat from browser chrome, log messages, URLs or titles, or
  automatically open/navigate chat; obtain explicit user action. If identity is uncertain, offer the provider's full site
  rather than guessing. Test URL construction/rejection, opt-in, lifecycle and single-video ownership with fakes; label
  them fake-only. Obtain live Zen checks for both providers, login/typing, disabled or ended chat and layout/teardown;
  never claim embed_domain/parent works in chrome without evidence. Depends on VQ-1.19 provider evidence and the AUD-01
  live browser-move constraints for an attached surface; keep the owner's separate mini-player hold intact.
  Design follow-up: `docs/video-chat-surface-contract.md` records an admission and lifetime boundary, privacy/container
  requirements and an identity table. `video-chat-identity-evidence` tests the existing Video canonical parser: Twitch
  clips/VODs do not yield a channel, and YouTube IDs do not establish live chat. Provider in-page navigation can leave
  the original embed URL unchanged, so even a false `watchDiverged()` result is not proof of current identity. The
  separate window is still only a candidate; do not auto-open/navigate it or claim the feature implemented. Owner
  surface choice, identity verification and Zen private/container behavior remain required before implementation.

---------------------------------------------------------------------------------------------------------------------------
## 1. PERFORMANCE PROGRAM (top priority)

**Newest feature-cost run (2026-12-05) is stored and read: `docs/perf-feature-cost-2026-12-05.md`.** Three of its rows
cannot be a healthy reading — a feature that costs 20× the baseline while it is *suspended*, a 5× outlier averaged away
by a median of three, and a row that overran its own 12 s window by 4.6 s. They are §14, run in order after the current
task, and the probe now marks overruns, impossible savings and noisy medians instead of printing them as facts.

### 1.1 What we measured (owner, 2026-11-29/30; Zen 1.25b, 2560x1440; each run 45 s of the same hover routine unless noted)

Frames are `requestAnimationFrame` deltas. The monitor looks like a 180 Hz one (a clean profile gives 5.6 ms frames).

| # | Setup | Frames | Mean | p95 | Max | Frames > 50 ms | Notes |
|---|---|---|---|---|---|---|---|
| A | Everything on (Zentral + all mods), Zentral hover experiments ON, hovering | 1368 | 32.9 ms | 83.3 | 266.8 | 413 | 38 root `style` writes |
| B | Everything on, **idle, cursor never moved** | 744 | 60.5 ms | 72.2 | 133.3 | **658 of 744** | no attribute or style change at all; Zentral layout passes 59 -> 59 |
| C | Everything on, Zentral experiments OFF, hovering in the first half | 805 | 55.9 ms | 116.7 | 300 | 499 | owner felt it lag in the first half |
| D | **Zentral only** (all other mods off), hovering | 1778 | 25.3 ms | 72.2 | 238.9 | 306 | layout passes 117 -> 255 (+138), 32 throttled, slowest 38 ms, last pass 19-27 ms; 79 root `style` writes |
| E | Wanted mods, **no Zentral** (assumed, see Q1) | 7044 | 6.4 ms | 11.1 | 44.5 | 0 | 116 frames > 16.7 ms |
| F | **No mods at all** (assumed, see Q1) | 7700 | 5.8 ms | 5.6 | 38.9 | 0 | 43 frames > 16.7 ms |
| G | Fresh Zen, 1200x720, no mods (earlier) | 8016 | 5.6 ms | 5.6 | 27.8 | 0 | a smaller window; Zen's default keep-hover is 150 ms |

Zen prefs in the owner's profile: `sidebar-keep-hover.duration` = 450 (fresh profile: 150), `outside-window-edge-offset.horizontal` = 250
(fresh: 200), `toolbar-hide-after-hover.duration` = 1000. The sidebar is on the right side.

### 1.2 What the data says (with confidence)

- **F1 (high): Zentral is the dominant cost.** Zentral alone (D) gives 25 ms frames against 5.8 ms with no mods and 6.4 ms with the other mods
  (D vs F vs E); 306 frames over 50 ms against none. The other mods together add very little in this test.
- **F2 (medium): the combination is much worse than either alone.** Everything together (A, B, C) runs at 33-60 ms per frame, Zentral alone at
  25 ms, the other mods alone at 6 ms. That points to an interaction, not a sum. Hypothesis H1: Zentral writes root custom properties and
  attributes (79 root `style` writes and 138 layout passes in 45 s in run D); Arc 2.0 and Transparent Zen have 19 and 17 `:has()` rules that start at
  the root, and Arc has 9 + 9 + 3 always-on `backdrop-filter` blurs on the sidebar, the URL bar and tab folders; each write can invalidate the
  whole style tree and force the blurs to be recomputed. Unproven.
- **F3 (high that it exists, cause unknown): a large idle cost.** Run B had no cursor movement, no attribute change and no Zentral layout pass,
  yet 658 of 744 frames took over 50 ms (about 16 fps). Idle was worse than hovering (A: 32.9 ms). Something keeps the window busy every frame.
  Candidates: a continuously repainting layer behind a blur (H2), a periodic job in one of the mods, a heavy page in the active tab, or
  GPU cost of the transparent window at 2560x1440. **Only a profile can settle this** (step P1).
- **F4 (high): Zentral's sidebar layout pass is expensive at this size.** In run D the last pass took 19-27 ms and the slowest 38 ms; at a 5.6 ms
  frame that drops 4-7 frames per pass. Reading the code (`loader/ZentralRuntime.js`, `runLayoutPass`): every pass reads the sidebar and its
  neighbours (rects and computed styles), writes `--zentral-safe-left/right` on the root, and when a panel is visible also runs
  `Apps.positionPanel()` and `syncSidebarLayout()`. The owner's panels are open (`zentral-app-panel-open=true`, Triple View), so each pass does
  all of that. The 60 ms throttle added on 2026-11-27 limits how often it runs, not what one run costs.
- **F5 (high): each hover change causes two root `style` writes**, about 200-250 ms and 350-540 ms later (run A and D), then the page restyles.
- **F6 (high): Zen reveals the sidebar natively** when the pointer reaches or leaves the window edge. Without Zentral (runs E, F) the attributes
  `zen-has-hover` and `zen-has-implicit-hover` turn on within 0-10 ms of the edge on exit, or 100-500 ms after re-entry, and stay on about
  450 ms (the keep-hover pref), e.g. 1337.7 -> 1787.6 and 1219.4 -> 1669.5 (one in each of the two no-Zentral runs).
- **F7 (medium-high): Zentral's window-entry reveal creates a 4-28 ms flicker.** In run D the attributes turn on 0.2-1 ms after "pointer entered
  browser window" and are removed again 4-28 ms later (mostly about 13 ms; each pair is set time -> removed time): 864.0 -> 891.8,
  13004.2 -> 13017.8, 15715.4 -> 15728.3, 34530.5 -> 34543.9, 37750.1 -> 37763.3, 39696.9 -> 39700.7, 43701.5 -> 43713.1, 44453.4 -> 44467.3.
  In the two runs without Zentral an attribute set at entry survived 450-750 ms (38514.1 -> 38999.5, 10549.8 -> 11299.7).
  Zen's own state machine cancels what Zentral sets. Natively there are also short hides (23-135 ms) when the pointer stays outside the window.
- **F8 (high): the hover experiments are not the lag.** Run C (experiments off) is as slow as run A. They are a reliability problem (F7), not the cost.
- **F9 (medium): late reactions are a symptom.** With the main thread saturated (B: 60 ms per frame) Zen's hover events and timers run late, so
  reveals arrive late and "hide too fast" races happen (the sidebar can be removed 1.7 ms after a re-entry).

### 1.3 Static audit of Zentral (done 2026-11-30, 34 CSS files, JS timers)

- `backdrop-filter`: **1 live blur** (`extension/panels/ZentralPanels.css:651`, `blur(6px)`). The 5 others are `backdrop-filter: none !important`,
  which Zentral uses on purpose to switch OFF other mods' blurs on its own surfaces (ZentralAdaptiveTheme.css:54, ZentralVerticalBarLayout.css:64
  and :126, ZentralAppsInjected.css:1331, ZentralControls.css:218). Keep those.
- `filter: blur`: 0. `mix-blend-mode`: 0.
- `will-change`: **9**, permanent layer hints: ZentralAppsInjected.css:81 (`max-height, padding, background-color`, a layout-property hint, the worst one),
  :433, :1084, :1407; ZentralVerticalBarLayout.css:132 and :322; ZentralLauncherAutohide.css:43; ZentralUtilityControls.css:102;
  ZentralGroupPresentation.css:872. Candidates to remove or to apply only while an animation runs.
- Infinite animations: **4**, all conditional: 3 in ZentralNotes.css (armed or due reminders), 1 in ZentralGroupPresentation.css (collapsed-group
  marquee, only on hover). Not an idle cost.
- Large shadows (blur 20 px or more): **32**, 13 of them in ZentralNotes.css. `transition: all`: **3** (ZentralGroupsInjected.css x2, ZentralSettingsInjected.css x1).
- `:has()` selectors: **95** (64 in ZentralNotes.css, 14 in ZentralAppearance.css, 9 in ZentralTabDensity.css). None starts directly at the root, but my
  check only matched `:root:has(` and similar; a stricter check is part of P3.
- JS timers: only a few `setInterval`: the panel retry timer (runs only while a job waits), the panel fallback maintenance (off by default), the
  app badge sync loop (off by default, interval 0) and Video's scan, guard and caption timers (only with a video preview). Notes has no
  `setInterval` and 61 `setTimeout`s. The panel position `requestAnimationFrame` loop is bounded (about 200 ms after a transition).
  **Conclusion: Zentral's constant cost is not its timers or its CSS effects; the layout pass (F4) and the root writes (F5) are the hot path.**

### 1.4 Issues found in the other mods (written so you can file requests; checked statically in your `sine-mods` folder, 2026-11-30)

- **M1. Arc 2.0 (v3.4), always-on blurs on large surfaces.** `modules/chrome/sidebar.css` has 9 `backdrop-filter` rules, `urlbar.css` 9, `tab-folders.css` 3,
  `pip.css` 4, `screenshots.css` 3; `filter: blur` appears 7x in `animations.css`, 9x in `pip.css`, 5x in `deta.css`, 3x each in `urlbar.css` and
  `tab-styles.css`. A blur behind a full-height compact sidebar has to be recomputed whenever the content behind it changes (video, scrolling, a
  hover reveal), which is expensive at 2560x1440. **Request:** blur only small elements; make each blur optional through one "performance"
  preference; skip blur in compact mode; use a solid colour fallback.
- **M2. Arc 2.0, `transition: all`.** 12 in `modules/chrome/animations.css`, 2 in `urlbar.css`, 2 in `icons.css`, 1 each in `tab-styles.css`,
  `media-player.css` and `content/transparent-settings.css`. `all` animates layout-affecting properties and starts transitions for properties nobody
  intended. **Request:** list the properties (`opacity`, `transform`, `background-color`).
- **M3. Arc 2.0, window-wide `:has()`.** 89 `:has()` rules, 19 start at the root (for example `deta.css:121`,
  `#main-window:has(.tabbrowser-tab[selected="true"][busy="true"]) .browserStack:has(#statuspanel:not([hidden]))::before`). A root-level `:has()` makes Firefox
  re-check the rule on every relevant DOM change anywhere. **Request:** put state on one element with an attribute (set by the mod's JS) and select on that.
- **M4. Arc 2.0, `will-change`.** 6 (3 in `animations.css`, 1 each in `sidebar.css`, `general.css` and `deta.css`): permanent compositor layers. **Request:** only while animating.
- **M5. Transparent Zen (v1.17.16):** 30 `:has()` rules, **17 start at the root**, all in `chrome.css`; 3 `filter: blur`, 1 `backdrop-filter`, 2 `transition: all`,
  3 large shadows. **Request:** same as M3, and a switch for the blur and the shadows. It already has prefs for animations (`mod.sameerasw.zen_tab_switch_anim`,
  `zen_urlbar_zoom_anim`, `zen_trackpad_anim`, `mod.sameerasw_zen_animations`) and for the blur (`zen_bg_blur`), which is good; the CSS above is the part without a switch.
- **M6. ZenLibraryTweaks (v1.5.1, built "for Zen 1.23.3b"):** light (1 `:has()`, `will-change` on the welcome page only), but it is two versions behind the
  Zen you run (1.25b). **Request:** a compatibility check or update for 1.25b.
- **M7. Tab Groups (v1.6.0):** installs a capture `mousemove` listener on the window (`tab-groups.uc.js:1654`). **Request:** confirm it is added at drag start and
  removed at drag end. Zentral's own tab-groups feature is dormant in your diagnostics ("tab-groups: dormant"), so there is no double handling; keep it that way.
- **M8. Arc 2.0 JS (`arc.uc.js`):** two `setInterval`s (a start-up hook timer and a heartbeat while media plays) and a `MutationObserver` with
  `subtree: true` on the media toolbar. Small; mention only.
- **M9. better-ctrl-tab (your patched copy):** the update added a background element and you patched one layer transparent. **Request upstream:**
  make that layer transparent by default or select it with a stable attribute, so the patch is not needed after updates.
- **M10. Customize Font Size, Zen Folder Tree Connectors (disabled):** nothing found.
- **Arc prefs that already exist and can lighten it (candidates for the Boost tuner, 1.8):** `arc-compact-sidebar-blur`, `arc-urlbar-blur`,
  `arc-findbar-blur`, `arc.urlbar.background` (zoom blur), `arc-menu-animations`, `arc-disable-tab-hover-animations`, `arc-disable-player-glow-effect`,
  `arc-tab-switch-animation`, `arc-tab-loading-animation`, `arc-urlbar-animation`, `arc.detaloadingbar.blur.enabled`, `arc-mediaplayer-blur`,
  `arc-mediaplayer-cover-blur`. Transparent Zen: the four animation prefs above, `mod.sameerasw.zen_bg_blur`, `zen_no_shadow`. ZenLibraryTweaks:
  `librarytweaks-content-animate`.

### 1.5 Cheap experiments for the owner (no code, each is one setting; the probe from `tools/console/` measures the result) **[OWNER]**

- E1: set `arc-compact-sidebar-blur` and `arc-urlbar-blur` to 0 (or empty), hover again. Tests M1 for the sidebar reveal.
- E2: Zentral only, idle and hovering (run D was hovering only). Gives the Zentral idle number.
- E3: wanted mods without Zentral, idle (to see whether the idle cost in B comes from the mods).
- E4: the Gecko Profiler, 15 s while idle with everything on (about:profiling, preset "Graphics" or "Web Developer"), then share the profile link or file. This is the only way to find the idle cost (F3).
- E5: set `zen.view.compact.sidebar-keep-hover.duration` to 1000 and see whether "hides too fast" is gone with no code.

### 1.6 Work plan, in order

- **P1 [OWNER] profile** (E4) and the idle runs (E2, E3). Until then F3 stays open.
- **P2–P4 implemented.** Sidebar layout budgets and idle timer contracts run in the suite (`tests/sidebar-layout-budget.test.cjs`, `tests/idle-timer-budget.test.cjs`). The audit findings and exceptions are in `docs/perf-audit-p3.md` and `docs/perf-audit-p4.md`. Compare real reveal costs after P1 rather than treating those budgets as frame measurements.
- **P5 retired; P6 implemented.** No Mods button on the Boost card. Game Mode behaviour has regression coverage in `tests/p6-game-mode-heavy.test.cjs`; real playback through entry/exit remains in the owner run above.
- **P7 [DECIDE] compact reveal hardening** (1.10) after P2 and E5.

### 1.7 Hardcore Performance Mode (owner's specification, kept; implement after P1-P3 or as the way to run the A/B)

A switch **Hardcore Performance Mode**, OFF by default, persistent, reversible without a restart where technically possible.
Purpose: a clean baseline that answers whether visual effects and background work are the cost.
1. When ON, switch off every audited effect that is not needed for function, however small its estimated cost: `backdrop-filter`, blur filters, infinite
   decorative animations, `will-change`, `mix-blend-mode`, large shadows; and non-essential recurring timers (`setInterval`, background polling,
   maintenance loops). Be aggressive; keep only what features need. Do not break essential features.
2. Audit every match in the whole repo (not only the files in the first scan) and **document what was disabled and what had to stay, with the reason**
   (`docs/PERFORMANCE_MODE.md`, one row per item).
3. Design notes (assistant): implement as one root attribute (`zentral-hardcore-perf="true"`) plus one CSS file of overrides loaded after all others, so it is
   reversible live and leaves the original CSS untouched; timers behind one `perfMode.allowsTimer(name)` check with a registry, so a test can list every
   timer and its state; the 1 live blur and the 9 `will-change` hints are the first overrides; Notes reminder animations are replaced by a static
   marker; the registry also records what stays on and why (reminder scheduling, the layout pass in its cheap form, Triple View recovery).
4. Tests: a runnable console script (the owner pastes it, it copies its results to the clipboard on its own) that runs both modes: counts live
   effects and active timers before and after switching, checks core functions still work (panel open and close, Triple View, Notes open and edit,
   reminders scheduling, settings), compares frame statistics and reports regressions. Plus repo tests: both modes, the registry, the switch is
   persistent and reversible, disabled effects are inactive in computed style.
5. A/B procedure (brief): same window size, same tabs; run the probe 3x with the mode OFF and 3x ON (45 s hover routine, then 45 s idle); compare
   mean, p95 and the count over 50 ms; a difference below the run-to-run spread means the effects are not the cost and we slim the layout pass and
   the rest of Zentral next. Then, **element by element, bring back what the owner actually notices is missing** and re-test.

### 1.8 Boost as a "mod tuner" (owner proposal)

**Card experiment retired:** the fifth **Mods** button had no visible effect in owner testing. Keep the four existing actions; the Light profile remains available in Boost settings and to Game Mode.

Boost reads the installed mods and applies a **Light profile** to them by setting their own prefs (listed in the last bullet of 1.4): blurs to 0, animations off, shadows off,
with a list of exactly what changed and a one-click undo, never by editing their files. Profiles: Normal (nothing changed), Light, Game. Questions in
section 8 (Q13-Q14). Also tune Zentral itself (P2-P4) so the profile mostly concerns the other mods.

### 1.9 Game Mode: disable everything heavy (owner proposal)

Extend Boost Game Mode so it also turns OFF, for the duration of the game: the Light profile, window transparency (Transparent Zen:
`browser.tabs.allow_transparent_browser` needs a restart, so offer a "game profile" that does not rely on it, or warn), Zentral's hardcore mode, widgets
and RSS timers, and anything else the audit marks "decorative"; restore everything on exit. The owner wants to keep the transparent look in normal use, so
this is the way to have both.

### 1.11 The Boost memory reading is lower than Task Manager says — **low priority, diagnosis first**

The owner's report (2026-12-03): Windows showed about **9 GB** for the browser at a moment when the Browser Console was
open, while Boost's card reported far less. He named it low priority; it is recorded here so it is not lost.

What is already known, from `docs/PLAN_DIAGNOSTICS.md` §2: the console itself is a `DevTools global` realm of roughly
**213 MB inside the browser process** (finding 3), the heavy pages dominate RAM (finding 1: YouTube alone 1.1 GB), and
Task Manager's number is the **private working set** of one `zen.exe`, read by eye (finding 4). So the gap is expected
in part and is not evidence of a leak.

Why the two numbers cannot be equal, in the code as it stands (`additional/boost/ZentralBoost.uc.js`, `memoryMBFrom`):

- it sums `ChromeUtils.requestProcInfo()`'s `memory` for the parent and its children — an *estimate of the resident
  size of each process*, per Firefox's own definition, not the private working set Windows charges for the same
  process (shared pages, mapped files and the allocator's untouched arenas count differently on each side);
- it sums only what the tree lists at that instant, so a process that starts between two readings is missing;
- it cannot see the console's realm as a separate line, because the console lives in the browser process, and it does
  not read the OS at all;
- and the card shows the value it last sampled, so a spike between two samples is invisible by design.

**Order of work when this is picked up:** (1) one live run that reads both numbers at the same moment (the big live test
does this, §10) and prints the per-process lines beside the total, so the difference is attributed rather than argued;
(2) only then decide whether the card should say "estimated" in its tooltip, or whether a second, OS-side reading is
worth the plumbing (it is not, in chrome JS: there is no supported API for another process's working set).
**Not** a leak investigation until (1) shows a number that stays high after the pages that own it are closed.

### 1.10 Compact sidebar reveal hardening (kept from the earlier list, updated)

Known: F5-F9. Zen's own reveal works (F6); Zentral's window-entry reveal fights it (F7); "hides too fast" is mostly Zen's 450 ms keep-hover plus a
saturated main thread (F9).
Steps: after P2, re-run the probe (`tools/console/measure-compact-reveal.min.js`; `LABEL` first). Prefer Zen's own prefs over reimplementing its logic
(E5); keep our code passive during the reveal; detect each Zen hook before relying on it and do nothing if it is missing; a "compact reveal" section in
Copy diagnostics so a changed Zen shows up as a note; record the observed Zen attribute sequence (`zen-has-hover` and `zen-has-implicit-hover`, set and removed
together, on `navigator-toolbox`) in a test fixture; decide whether to retire the experimental window-entry reveal. **[DECIDE]** keep, reduce to "extend the hold", or retire.

---------------------------------------------------------------------------------------------------------------------------
## 2. MEDIA

### 2.1 Lightweight player for YouTube and Twitch ("mpv-like"), so you can game and watch without loading the full site (owner request)

**BLOCKED (owner, round 9, 2026-12-02): "block the mini player for now." Do not start it, do not design
it, do not add a pref for it.** The research below is kept because it is the record of what would be
built; nothing in it is scheduled. The embed the card already uses (2.2/2.3 and the queue) is the
player in the meantime.

Goal: watch YouTube or Twitch with far less memory and CPU than a full site tab, while gaming.
Options to compare (research first, **[DECIDE]** before building):
- (a) **External mpv** (plus yt-dlp): lowest cost, a real player; needs both installed, and Zentral starting a process from chrome code. Cannot be the only option.
- (b) **Embedded minimal player page**: `youtube-nocookie.com/embed/<id>` and Twitch `player.twitch.tv`, in a small Zentral panel or the Video sidebar
  card, with the rest of the site never loaded. Risk to check: Twitch requires a `parent` that matches the embedding site, which a chrome page does not have.
- (c) **Audio-only mode** (stream audio, no video) for gaming; (d) Firefox's own Picture-in-Picture from a light tab.
Design points: a play queue; "mini" and "audio" modes; preserve playback and the queue when Game Mode starts; no account sign-in inside the player; allow-list of hosts.

### 2.2 Tab-group hook: a YouTube folder becomes a playlist (owner request)

Use the external Tab Groups 1.6 YouTube header as the entry point. See **Next up**, steps 3–4, for delivery order and sleeping-tab guarantees. No folder naming or colour convention is required.

**Round 9:** the header button is no longer YouTube-only. `SITE_GROUPS` in `ZentralVideoPreview.uc.js` lists the
providers this build can play (`youtube.com`/`youtu.be`/`youtube-nocookie.com`, `twitch.tv`), the header gate
accepts a group whose `data-site` (or configured `sites` entry) is one of them, and the member filter no longer
asks for a `youtube-nocookie` src: **`watchEntry` is the only validator**, so a Twitch channel or VOD tab joins
the same queue in the same press. The button says "Play Twitch group"/"Play YouTube group", a group with nothing
playable gets no button at all, and the refusal reads "No videos in this group". Twitch's own reserved paths
(`/directory`, `/videos`, …) are refused by `watchEntry`, so a directory tab can never autoplay a 404 channel.
Proof: `tests/video-site-group-providers.test.cjs` (6 passed, red before the change).

### 2.3 Video pasted into a note (owner request)

A pasted YouTube or Twitch link gets, in its link options, **"Embed video"**; nothing loads until the owner clicks it (privacy and cost), then a
sandboxed iframe is created. Allow-list only: `youtube.com`, `youtu.be`, `youtube-nocookie.com`, `twitch.tv`; anything else is never embedded. The embed is a
view feature: the note's Markdown keeps the plain link, so exports and other apps are unaffected. Tests: allow-list, no load before the click, sandbox flags, export keeps the link.

**Round 9 — a whole playlist, not just one link.** The owner: *"also make the playlist into a note"*. Two
directions, both through the same allow-list and **no new syntax**:
- **queue → note:** the Video card's playlist panel has a ✎ row, **"Save playlist to a note"**. It announces
  `zentral-notes-save-playlist` on the window with `{items,title}` and reads the reply written back into
  `detail`. Notes builds the body with the pure `playlistNoteBody()`: the title line (so `titleOf()` names the
  note), an optional italic date, then `1. [title](address)` per entry — de-duplicated, in queue order,
  allow-listed, and nothing at all if no entry is playable. The card cannot write a note (no store) and Notes
  cannot read a queue (no player), so one event with a reply is the seam.
- **note → queue:** a note whose numbered list holds two or more playable entries offers **"Play this
  playlist in Video"** (`playlistNoteEntries()`), in the written order.

Tests: `tests/video-playlist-note.test.cjs` (5 passed: the exact Markdown, the round trip, a hand-written list,
an unplayable-only list writing nothing, and both ends of the seam) — red before the change. The `-o`/`-1`
syntaxes, a checklist form and front-matter keys are deliberately **not** supported: a note is a note.

---------------------------------------------------------------------------------------------------------------------------
## 3. NOTES

### 3.1 Export a note together with its pictures (research and propose; owner request)

Wanted: one file if possible; otherwise HTML plus its assets as one zip that works when sent. Facts: Notes stores notes as `.md` files and pasted pictures
under `assets/<note-id>/`, and already has an "Export all (zip)" action; whether that zip includes the pictures is the first thing to check.
**ANSWER to the first question (checked 2026-12-02):** the export zip did **not** include the pictures. `exportZip` wrote one `.md` per note and nothing else, so every
`![alt](assets/<id>/<file>)` in the archive pointed at a file the archive did not have. The pictures were already being carried by the *backup* zip, and the zip
writer already skips compression for image formats, so the fix was small.

**Landed (no format decision needed — it is the existing zip, now complete):** the export zip packs each referenced picture under `assets/<note id>/<file>`, the exact
path the Markdown points at, so unzipping anywhere makes every picture render, and the bytes are copied as-is rather than inlined. Every picture goes through the
same reader the editor uses, so the format allow-list, size caps and magic-byte checks apply; a picture that is missing, too large or unreadable is skipped and
reported instead of failing the export. Pictures referenced twice are stored once. Text-only export stays available as a switch (default on).
Tests: `tests/notes-export-zip-pictures.test.cjs` (round trip, missing picture, huge picture, note without pictures, name collisions, pictures in code fences,
trashed notes). Verified to fail if the picture packing is removed.

**Also landed: the single self-contained file (your choice, 2026-12-03).** A note can now be saved as **one `.html` with its pictures built in** as `data:` URIs, which
opens in any browser with no folder beside it. It is an extra option, not a replacement: "Export as single HTML file…" in a note's menu, and "Export … as HTML pages
(ZIP)" for all notes / the current folder (one page per note inside a zip). The ordinary "Export as HTML" is unchanged — it still prints `[picture: …]`, because that
page really does not carry the picture.

Why `.html` and not one `.md` with `data:` images: Obsidian and GitHub do not render `data:` images in Markdown, so that file would be huge and still show nothing.
The page keeps the note's own width and alignment on each picture, refuses any type other than PNG/JPEG/GIF/WebP (never SVG — it can carry script), and a picture that
cannot be read stays as its plain reference and is reported rather than becoming a silent hole. Videos and attached files stay labelled placeholders, as before.
Tests: the same file, 13 cases (base64 against the RFC vectors, inlining, twice-referenced picture read once, refused/too-large picture, code fences, the page-mode zip
storing no duplicate assets, and print).

**Print / Save as PDF now prints the pictures too (2026-12-03).** It was the same oversight as the zip: `printNote` wrote the plain HTML export, which shows
`[picture: …]`, so a note's own pictures disappeared from the PDF. Here the pictures *must* be embedded rather than linked — the print page is written to the temp
folder, where `assets/<note id>/<file>` can never resolve — so the page is built the same way as the single-file export. Originals are embedded byte for byte (no
re-encoding, no resize): Firefox puts the JPEG/PNG data into the PDF at the file's own quality. The cost is size, measured: base64 is +33 %, so a 5 MB picture (the
per-picture cap) makes a ~6.7 MB temp page and a note with several photos opens its print preview more slowly. A picture that cannot be read prints as the labelled
placeholder - never a dead `src`, which in a temp page would print as a broken-image icon - and is reported in the console. The PDF notice in the export dialog was
corrected to say this.

### 3.2 What zen-notes does (github.com/rudrachavda/zen-notes, read 2026-11-30) and what we could learn

zen-notes: a Zen mod for Mac that stores each note as a plain `.md` file in a folder you choose (Obsidian-compatible), opens **each note as its own Zen tab**
(pinnable, Essentials-capable), edits it WYSIWYG with a floating **selection toolbar** (H1/H2/H3, lists, bold/italic/underline, image, link) and Markdown typing shortcuts,
saves pasted or dropped images next to the note in an `attachments/` folder, picks up **external edits live** while a note is open, **renames the file when the title
changes** (a stable id lives in the frontmatter), has a share menu (copy as Markdown, **open in Obsidian**, **show in Finder**, delete to Trash), a
"**new note about this page**" action that saves the page URL, global shortcuts including from the address bar, a Notes view in the Zen Library, and an update-repair
job that re-installs its loader after Zen updates. It is Mac-only and needs a Python native-messaging helper.
Where it does better than Zentral Notes, as ideas (each **[DECIDE]**):
- Notes as real tabs (pin, Essentials, tab search) as an option next to the sheet.
- Live reload of external edits while a note is open (Notes reads files again only on open). Needs a file watcher or a cheap mtime poll while open.
- "Open in Obsidian" and "Show in folder" in the note menu; "Delete to the system Trash".
- Renaming a note renames its file (check what Notes does now), with a stable id.
- A floating selection toolbar (check whether our editor has one; ours has a toolbar plus an editor/read split).
- A Notes view inside the Zen Library.
- Update-repair: a self-check after a Zen update that says what broke and how to repair (relates to section 4).
Where Zentral Notes is already ahead: calendar and reminders, Agenda folder, version history, Trash, Windows support, no helper program.

### 3.3 Other Notes items carried over
- The duplicate-notes-after-restart investigation (old OW-123): evidence-gated, needs a repro from the owner.

---------------------------------------------------------------------------------------------------------------------------
## 4. ZEN 1.25b / FIREFOX 161 and "Little Zen" (owner request)

1. **Source compatibility audit complete:** `docs/zen-125b-compat-audit.md`. Done against the **real `1.25b` tree** (tag → commit `046d15f`, published 2026-11-29,
   Firefox 161.0, source downloaded, not audit by release-notes prose). Every host Zentral uses is still there under the same id
   (`#navigator-toolbox`, `#zen-essentials`, `#tabbrowser-tabs`, `#tabbrowser-tabpanels`, `#zen-appcontent-wrapper`, `#browser`); `zen-compact-mode` and
   `zen-right-side` are still written where Zentral reads them; the Little Zen gate is still keyed on the attribute 1.25b actually ships
   (`zen-little-window` (persistent; see OW-152 below), on a window that keeps `windowtype="navigator:browser"`); `gBrowser.pinTab`, `createFolder`, the `zen-folder` CSS
   variables and `zen-workspace-switched` are unchanged; all five Spaces-sync files OW-122 shields still exist, while the older `ZenPinnedTabsStorage`
   no longer does (the old shield is genuinely dead). The new Alt+click / Ctrl+Alt+click do not collide: Zentral's window-level click handlers are
   capture-phase but never `preventDefault`/`stopPropagation`.
   **It also found a real bug** (finding 11): Zentral repaired a collapsed addon-host folder with `gZenFolders.relayoutCollapsedFolder(folder)` — a name
   that has **never existed** in Zen (1.24.3b and 1.25b both define only `relayoutCollapsedFolders()`, no argument), so the optional-chained call was a
   silent no-op since the first commit and the folder's margins were left from the previous layout. Fixed. `tests/zen-125b-compat.test.cjs` (8) pins the
   fix and every name the audit leans on; it fails against the old line. Suite 365/365, baseline re-saved.
   **Left for you (OWNER GATE, in the doc):** the right-side sidebar switch with a panel open, Little Zen from another app, Alt+click/Ctrl+Alt+click
   inside a panel, glance + `Cmd/Ctrl+1-9`, and compact mode with many tabs. One item is deliberately **not** patched: the addon-folder path has no
   `zen-glance-tab` guard (the tab-drag code does); a one-line guard is proposed in the doc but not applied, because nothing shows a glance tab
   reaching it today and a change without a failing test behind it is a guess.
2. **[OWNER]** A capture with a Little Zen window open (include Little Zen in the `live-check.js` inventory): `location.href`, `windowtype`, `chromehidden`, `window.toolbar.visible`, the root
   attributes, `window.opener`. The old plan already found that Little Zen exists on the Twilight channel and that its window type was still unconfirmed.
3. **[AFTER CAPTURE]** Check the popup gate (`zentralWindowSkipReason`, loader and standalone shim) against the capture; add its signature if it is not skipped; test; keep failing open.
4. **CSS audit complete (static).** Six standalone chrome sheets checked; full-pack runtime sheets are window-local. See `docs/zen-125b-compat-audit.md` and `tools/audit-window-css.cjs`. Actual startup cost still requires the live run.

---------------------------------------------------------------------------------------------------------------------------
## 5. TRANSLATION LEFTOVERS (Polish is the template; the Settings window and the status dots are done)
- **[OWNER]** Check the Video tools and playlist, RSS and Library labels in Polish. Check Polish → English with Settings open: the language observer rebuilds the open shell from English keys. Report the exact remaining untranslated label, if any.
- A second language only if wanted (`docs/ADDING_A_LANGUAGE.md`, section 7). **[DECIDE]**

---------------------------------------------------------------------------------------------------------------------------
## 6. NEEDS THE OWNER IN REAL ZEN (none verified yet)
- A login or other popup: console shows `[Zentral] Not loaded in this window: ...`; try Settings > Modules & CSS Files > "Windows that run Zentral" = first window only with a second window.
- Switch the central language: Settings window, Notes, widgets, Boost, folders; a Notes row with units (text size).
- The status dot on both panels (force a blank page; click reloads, right-click copies diagnostics); the Polish dot tooltip.
- A fresh launch: the lower Triple View panel and the Notes 30/40/30 split.
- The old roadmap's "live Zen check owed" (OW-66): the Notes and panel flows it listed.

## 7. Parked items revisited for 3.5.0

The existing diagnostic logging switch now captures synchronous feature initialization times when enabled **before startup**. Copy diagnostics samples scope counts and panel state on demand; no sampler runs in the background. The first console paste reports individual boot states, core script load time when available, visible health-dot tooltips, Video language, and active scope timers by window. A reported boot state is not a substitute for an isolated boot test or proof that a feature renders correctly.

For the remaining machine-specific work, use the same first paste with two normal windows and a Little Zen window open. An eligible local timer in both windows is not automatically redundant: UI, previews, and per-window cleanup must remain independent. Compare the memory estimate with Task Manager at the same instant and record which Windows memory column is used. Do not infer a leak from two unlike counters.

### Deferred implementation or real-browser validation
- Lazy-loading Notes: the saving (about 40-60 ms once per start) does not justify the risk; the test-reader groundwork stays (`tests/helpers/read-notes-source.cjs`).
- Compare the reported `loader/ZentralRuntime.js` own-load timing with the historical 49 ms; a Gecko startup profile is needed for a call breakdown.
- One boot test per feature (like `tests/widgets-boot-no-create-failures.test.cjs`).
  **Inventory started, fake-only:** widgets have a create-failure boot test; `tab-unload-successor` already called the real
  initializer for successor behavior, but did not check registration and gesture-listener teardown. The new
  `tab-unload-boot-lifecycle` checks registration-only loading, six capture listeners, duplicate init and disposal of those
  listeners. A subsequent fake-only regression showed disposal left a window-unload listener, and invoking an old disposer
  after reinitialization could erase the new published owner. Disposal now unregisters its own listener, is idempotent and
  only removes its own published owner; `tab-unload-reinit-lifecycle` tests both. Real Zen startup/teardown remains
  unverified. RSS `rss-reader-lifecycle`, Video `boot-video` and Boost
  `w5-widget-pref-migration` also initialize real module subsets in fakes, with different guarantees; do not count them
  as universal boot proofs. The RSS boot/teardown audit found that each disposed instance left a window-unload listener;
  a named listener is now removed on dispose, with repeated fake start/dispose, observer cleanup and active unload covered
  by `rss-unload-listener-lifecycle`. This is not a live Zen leak or performance measurement. Catalog-wide coverage,
  dependency-coordinator startup, and restricted Notes remain unaudited.
- Multiple windows: only the popup gate and the optional "first window only" mode exist; de-duplicating timers across normal windows needs real multi-window testing.

---------------------------------------------------------------------------------------------------------------------------
## 7b. OWNER ANSWERS, 2026-12-03 (binding; do not re-ask)
- **Live results of the 1.25b gates.** 2a right-side sidebar: fine. 2b Little Zen: fine. 2c Alt+click / Ctrl+Alt+click: "a
  bit more laggy than I would expect", and WhatsApp in the main window reported a second copy — it opens but may not be
  visible (**open**: needs a window-open trace, not a guess). 2d glance + Cmd/Ctrl+1-9: it only jumped between Essentials
  tabs; **he does not use glances and does not care**. 2e compact mode: fine since the CPU fix.
- **3a print:** quality good, big pictures move to the next page, it is fast. **It did not switch to the tab it opened —
  he wants it to.** Done: `printNote` and the calendar print now select the tab they open.
- **3b single-file export:** works. **But clicking it opened in Little Zen, the mod loaded there too and lagged.** Real bug,
  fixed as OW-152: the gate trusted `zen-little-window-urlbar-only`, which Zen removes when a link loads; the persistent
  `zen-little-window="true"` is now the marker.
- **D1 = A**: the settings window rebuilds in place on a language change.
- **D2**: no second language now; the requirement is that **a third party can add one without editing code**. Verifying a
  new language is not possible here and must never be claimed.
- **D3**: add a **level 0** that stops no timers but removes every shadow and blur, built so more can be added later (other
  mods' preferences too). Then Game Mode and Hardcore in whichever order the code makes cheapest — "they mostly exist".
  **Done (level 0).** The rungs are now cumulative from the bottom: 0 = the effects sheet alone (shadows, blurs,
  animations, layer hints; no timer is stopped, no module suspended, no corner button), 1 = 0 + the pause hold,
  2 = 1 + the four background modules, 3 = 2 + a window that starts with Zentral off. "Off" is a separate value, not
  level 0: the feature reads it as `OFF` (-1) internally and still reports 0 to every outside reader, because Boost's
  Game Mode, the probes and the doctor have always read off as 0; `ZentralHardcore.on()` is what tells them apart. The
  effects sheet was already the cheap rung, so 0 costs the window nothing at startup — the generator
  (`tools/build-hardcore-css.cjs`) is untouched and level 0 reuses its output verbatim, which is also the hook for
  "more can be added later": a new shadow or blur is one more rule in one more source stylesheet.
- **D4 = yes**: `zen-glance-tab` guard in `putAddonHostTabInFolder`, with a test. Done (OW-153).
- **D5**: Little Zen **still sometimes fires and turns the mod on**, which is the lag; Little Zen must stay as light as
  possible, especially at startup. Addressed by OW-152.
- **Q1** older data; **the faster paste was no mods**. **Q2** 2560x1440 is 180 Hz. **Q3** he did not change
  `sidebar-keep-hover.duration` or the edge offset. **Q4** yes, a second monitor. **Q5** the idle cost was `widgets`.
  **Q6** it varies per test — read the on/off difference and test several scenarios. **Q7** hardware acceleration on,
  GTX 1660 Ti, Windows 11 24H2 (build 26100.9711).
- **Standing working rules:** no chit-chat in chat, only interventions and data-collection requests. Tool calls are the
  limiting factor, so batch aggressively. When the open items are done: audit every red test, check every change for
  regressions/bugs/performance drops, and hand him **one big live-browser test** that copies its whole report to the
  clipboard in a single pass.

## 8. QUESTIONS FOR THE OWNER
**Seven of the fifteen are answered from the tree: `docs/owner-questions-answered.md` (A8).** Q1, Q3, Q5, Q6, Q7, Q8 and
Q10 no longer need him — the answer was a fact about this repository or was already on the record (§7b). Q2 and Q4 stay
open but block nothing: they are hardware facts, not work. The six that are genuinely decisions stay his: Q9, Q11, Q12,
Q13, Q14, Q15 — and Q16–Q19 (§11 playlist) are new and his too.
- **Q1 [answered from the tree]** Which of the last two pastes was which? I assumed the one with 5.8 ms frames is **no mods** and the one with 6.4 ms is **your mods without Zentral** (more mods, slightly heavier). Tell me if it is the other way round.
- **Q2 [open, hardware — blocks nothing]** Is the 2560x1440 monitor 180 Hz? (a clean profile gives 5.6 ms frames, which looks like it.)
- **Q3 [answered: no mod of this tree writes it]** Did you change `sidebar-keep-hover.duration` to 450 and the edge offset to 250 (the fresh profile has 150 and 200), or did a mod do it?
- **Q4 [open, hardware — blocks nothing]** Is there a second monitor beside the Zen window? (The pointer "leaves the window" at x=2556-2559, so it either goes to another screen or off the edge.)
- **Q5 [answered: it was `widgets`]** Is the idle slowness there right after a restart, or only after a while, with the Messenger and WhatsApp panels loaded?
- **Q6 [answered: every probe records its own load]** Roughly how many tabs and loaded panels are open during the tests, and is a video playing in any of them?
- **Q7 [answered, §7b]** Is hardware acceleration on, and which GPU and Windows version?
- **Q8 [answered: the list is `LIGHT_TARGETS`]** Which Transparent Zen features are on (blur, animations, compact sidebar type)? Which Arc blur values do you use?
- Q9. Mini player: may it need an external program (mpv + yt-dlp), or must everything live inside the browser?
- **Q10 [answered, §7b/§2.2]** Playlist entry point settled: the external Tab Groups 1.6 YouTube header. Proposed default: keep watched tabs; any destructive cleanup is a separate explicit action.
- Q11. Priority: performance, mini player, video in notes, export with pictures, translation: which order? (The proposed order is at the top.)
- Q12. Hardcore mode: for "core functionality" I propose to keep reminders scheduling, panels open/close, Triple View recovery, the cheap layout pass, the Settings window and Notes editing, and switch off the rest. Agree?
- Q13. Light profile: may Boost change the other mods' preferences (with a visible list and one-click undo)?
- Q14. Game profile: may it disable window transparency (needs a restart for Transparent Zen) or should we only disable the blurs and animations?
- Q15. Which of the zen-notes ideas in 3.2 do you want (tabs, live reload, Obsidian/Show in folder, rename = rename file, selection toolbar, Library view)?
- **Q16 (playlist add).** The one add button: does it open a small menu of the three sources (**Active / Clipboard /
  Paste list**), or is there one button per source? (§11.1)
- **Q17 (what "active" means).** For "add the active video": the entry the Video card is playing right now, or a video
  found playing in a tab? (§11.1)
- **Q18 (delete scope).** Delete one item at a time only, or also **clear watched** / **clear all**? (§11.2)
- **Q19 (deleting the playing item).** Stop the queue, advance to the next entry, or refuse the delete? (§11.2)

## 9. THE ASSISTANT'S PROPOSALS
- For the separate reveal investigation, `tools/console/measure-compact-reveal.js` now compares the last eight completed labelled runs. Reset `zen.workspace.zentral.diagnostics.reveal_history` to forget them. This probe is not required for Video acceptance.
- Ask the mod authors the requests in 1.4 (M1-M9) with the numbers, so the fix is upstream and the owner stops carrying patches.
- After P2, re-measure the combination (runs A-C) before touching anything else.

## 6c. Owner round 3 — "player unavailable", dead strips, huge controls

Cause first, in the order the reports arrive:

1. **`Invalid player URL` / "Player unavailable".** `loader/ZentralMediaPlayer.js` validated `src`
   with an exact regex ending in `?autoplay=1`. The clean surface adds `controls=0&…`, so *every*
   queue open threw. Nothing tested the allow-list, so it shipped. Fix: a real allow-list
   (`playerURLAllowed`) — exact origin + path, a known key set, no repeated keys, exact values —
   and a test that accepts the clean surface and rejects everything else.
2. **Dead ±10 s on the clone.** Every queue transport call went through
   `browser.messageManager` + `loadFrameScript`, which do not exist on Zen 1.25. The buttons were
   painted and bound; each click returned `false` silently. Fix: drive the player through the
   registered `ZentralVideoBridge…Child` actor (`List` for ids/keys/clock, `Control` for
   seek/toggle/rate), exactly like discovery already does.
3. **Two sets of ±10 s and always visible.** One pair was created in the sidebar bar and moved
   onto the picture, a second pair by the queue. Fix: for a video source the sidebar creates *no*
   skip buttons at all (the picture already has a pair), and the strips reveal only while the
   strip itself is hovered or focused — not when the pointer is anywhere on the picture.
4. **Huge embed controls.** YouTube's UI was the fallback because the clean surface failed (1).
   With (1) fixed the default is `controls=0`; the card chrome also shrinks to a single 26 px row.
5. **Two players at once in the big view.** The queue card stayed visible under the enlarged
   preview. Fix: while the enlarged preview owns the picture the queue collapses to its head, and
   leaving it restores the card (never a second renderer).

Gate: `383/383` + the new allow-list contract, plus the existing one-slot/queue/big-view suites.

## 6d. Owner round 4 — focus, dead controls in the clone, doubled chrome

Two of these were the same bug as 6c, in a second place I had not looked:

1. **The clone's buttons did nothing.** `deps.query(browser, "Control", …)` — what the
   enlarged preview's pause/seek/mute and the sidebar's transport call — still went through
   the removed frame-script manager. `ZentralVideoTransport.query` now sends `List`,
   `Control`, `Caption` and `Health` to the registered actor first, with the frame bridge
   only as a fallback for a document the actor has not seen.
2. **The embed swallowed every key** (Space no longer played; typing in a panel went to the
   video). A remote `<browser>` shares the window's focus scope. The queue browser is now
   `noactivate` + `tabindex="-1"` and never takes focus; the window key handler ignores any
   text-entry target and acts only when the card has focus or the pointer is on its picture.
3. **Toolbar twice as tall as needed.** The seek row and the icon row were two blocks; the
   11-button row wrapped. They are one nowrap block, 26 px targets, one row.
4. **Verification loop.** `tools/console/video-check.js` (two pastes: browser console and the
   player pane's own console) measures the chrome-to-picture ratio, counts the ±10 s pairs,
   presses one and reports whether the clock moved, tests Space with a field focused, and
   looks for a clone left visible behind the embed. `tests/video-check-snippet.test.cjs`
   replays it against a healthy and a broken window, so it cannot report green falsely.

## 6e. Owner round 5 — the actor contract (T1–T9 of the pasted plan)

Root cause, stated once: the tests' fake actors did not behave like the real
`ZentralVideoActor.sys.mjs`, so every green run hid dead controls. The fixes below are
measured against the real actor, and `tests/video-actor-contract.test.cjs` reads that file as
text so the fakes cannot drift back.

1. **Back-strip seek sent nothing** (T1) — `Time: forward` vs `value`, and a landed-time
   assertion on the return strip. *CONFIRMED (settled by T2/T3: the strip sent `value`, the
   actor read `time` only where it had a handler at all).*
2. **The actor contract is now a test** (T2) — actions, `value` payloads, reply fields, no
   `videoId` branch, no frame scripts.
3. **One clock for the card** (T3) — the actor answers a `State` query (`List` filters by
   provider size; `State` describes the one video that is playing). The card polls that, not
   a frame script. Divergence compares the live `currentURI` against that id.
4. **Resume positions were dead** (T4) — `trackProgress()` returned immediately because
   `browser.messageManager` is not a thing here, so `positions` never filled and every
   reopen started at 0. Positions now come from the host that owns the clock:
   `ZentralMediaPlayer.checkpoint(lease, seconds, ended)`, called from the queue's `State`
   read. A stale lease and a live `?channel=` are refused; `ended` clears the item; the map
   stays a 256-entry session LRU. **Known gap, on purpose:** the Notes embed
   (`additional/notes/ZentralNotes.uc.js`, owner `"notes"`, ~line 17625) still does not
   report its clock, so it resumes only from what the queue last saw. Giving Notes the same
   report is a separate task, not a silent second system.
5. **Poll hygiene** (T5) — one self-rescheduling timer, not a fixed 1 s interval: 1000 ms
   playing and visible, 2500 ms paused, 5000 ms `document.hidden`; cancelled by
   `detachTransport()`; never a read without a browser. A paused player is read less often
   *because* the pause arrived from a read, so the cadence follows the player, not a guess.
6. **A dead embed had no way out** (T6) — when the card says **Player did not start** /
   **Player unavailable** it now also offers ↻ **Try again** (`playWatch`, same entry) and
   ↗ **Open the full site** (the entry's own page, one tab, `triggeringPrincipal` when the
   window has one). Both are hidden otherwise; opening the page never closes the queue.
   The `Player did not start` notice also fires when the embed answers with no video element
   at all, which used to leave a blank slot and no message. *SUSPECTED:* whether Error 153
   appears before or instead of that state is the owner's live check (T7/T8 below).
7. **Diagnostic, no fix** (T7) — one `watchFailed('embed did not start', { host, referrerSet,
   polls })` on both failure paths. The referrer is unchanged until the owner reports what
   the embed itself shows.
8. **YouTube's own Next** (T8) — untouched. It may not change `currentURI` in-page, so no
   behaviour is changed on a guess.
9. **One item on its own** (the approved extra) — `ZentralVideoPreview.scannedItems()` lists
   the video tabs the last scan found (url, title, paused) and `playUrl(url, title)` starts
   the existing queue with that one entry, so a sleeping tab can be played in the embed
   without loading it. It is a console door, not a new panel: the Video panel is a settings
   modal mounted outside the card's closure, and adding a list inside it without a live check
   is how dead UI gets built.

### 6f. Owner: "two forward/back buttons, visible all the time, not clickable"

The pasted big-picture DOM showed literal `«` / `»` text inside the strips, and the owner
reported clicks landing on something else. Two independent defects, both in the enlarged card:

1. **The arrow was the button's text.** The sidebar set `textContent = "«"`, and the generic
   rule that squares every bar button painted it in the picture, permanently — not
   hover-gated. In the big view it also sat under the corner buttons (return / fullscreen)
   with the same generic styling, which is the "two sets" the owner saw. The text is gone;
   the arrow is a pseudo element that exists only on `:hover` / `:focus-visible`.
2. **The strips were under the play/pause layer.** They are `z-index: 7`; the full-inset
   `.zentral-video-enlarge-hit` is `z-index: 10` (6 in the sidebar). Every click on the left
   or right edge of the picture therefore hit play/pause — the owner's "not clickable".
   The strips are `z-index: 11` now, inset from the corners, 18 % wide (max 120 px).

`tools/console/strip-probe.js` (with `tests/strip-probe-snippet.test.cjs`) reports, from the
live window: which strips exist, whether each is hidden, its computed display/opacity, its
painted glyph, its own text, and what `elementFromPoint` answers at its edge. It names a
painted arrow and a covering layer separately.

## 6g. Owner: "next item does not switch", "our play does not work", "♪ gets pushed out"

Read from the source, three separate causes. Two are fixed in this round; the last one is a
decision, not a bug.

1. **Auto-advance depends on catching `ended === true`.** The poll reads `State` once a
   second, and the actor forwards the element's `ended` flag. A YouTube embed does its own
   end handling (the "more videos" overlay) and often returns to `paused` with the flag
   already gone by the next read, so the queue sees a paused video and never advances. The
   old frame script had the same weakness; nothing ever tested it because the fakes answered
   `ended` exactly when the test wanted. Fix: "reached the end" is now
   `ended` **or** `duration > 0 && currentTime >= duration - 0.75 && paused`, latched so an
   item advances once. A video paused at the very end counts, which is what the owner means
   by "it finished".
2. **Our ▶ really cannot start the embed.** `control("toggle")` calls `media.play()` from a
   message with no user activation in that document, so an audible start is refused by the
   autoplay policy — `.catch(() => {})` swallows it and the button looks dead. The embed then
   shows YouTube's own big play button over our clean picture (the owner's "YouTube UI
   obscures it"). Fix, in the actor: a refused `play()` retries muted, and the reply carries
   `muted` so the card can say what happened; the queue also asks for `mute=1` on the first
   open so the picture starts at all, then unmutes with an explicit press. No preference,
   no second player.
3. **♪ is unreachable at sidebar width.** `.zvp-queue-controls` is `flex-wrap: nowrap` with a
   5-button main group and a 7-button "more" group (`margin-left: auto`): at 175 px the
   second group has nowhere to go and is clipped, which is exactly "the icon gets pushed
   out". Fix: the block wraps between the two groups (each group stays one line), so every
   control is inside the card at any width. Enlarged width keeps one line, unchanged.

**Not fixed here — a decision the owner has to make.** He prefers the **clone** (native
renderer) for the queue. Today `openWatch()` always opens the embed with `owner: 'queue'`
and a clean-surface URL; the native clone only exists for the sidebar preview. Making the
queue render through the clone means: the queue's transport reads the clone's `<video>`
through the actor instead of an embed's, `watchDiverged` compares a tab, not an embed URL,
and resume positions come from a tab that may be closed. That reverses the locked "embed is
the player" decision, so it is written here rather than done silently. What the owner asked
for — press once, the video plays, no enlargement, no audio-only dance — is what (1) and (2)
deliver with the embed; the clone would remove the provider's own UI entirely.

### 6h. Owner: "Invalid player URL" on every embed (regression, fixed)

My own change. To get past the autoplay policy I added `mute=1` to the clean-surface URL;
`loader/ZentralMediaPlayer.js` validates player URLs against an exact key set
(`PLAYER_KEYS`) and refuses an unknown key, so **every** embed failed with
`Invalid player URL`. Two more things were wrong in the same place:

- `cleanPlayerSrc()` edited the entry URL in place, so any provider parameter it had
  inherited (`cc_load_policy`, `mute`, …) was forwarded and rejected the same way. It now
  rebuilds the query from scratch: `autoplay=1&controls=0&modestbranding=1&rel=0&disablekb=1&playsinline=1&iv_load_policy=3`,
  and resume adds `start=` at load time in the player, not here.
- The muted start never needed a URL flag: the actor's `toggle` already retries muted, and
  `playMuted` exists for an explicit ask. The URL keeps no `mute` parameter.

Both tests were green while this was broken, because each half was tested alone. The queue's
test never asked the allow-list and the allow-list test never asked the queue;
`managed-player` now runs the REAL `cleanPlayerSrc` against the REAL `PLAYER_KEYS` for every
shape the queue can build, including one carrying an inherited parameter.

### 6i. Searching for the next "each half tested alone" (probe, not guesswork)

The `mute=1` bug was not a one-off: it happened because two halves of one loop were tested
separately. I probed for the same shape by breaking things on purpose and reading which
suite noticed.

| Deliberate break | Caught by |
|---|---|
| actor drops a `Control` case | `video-actor-contract` |
| card sends an action the actor lacks | `video-actor-contract` |
| card class typo (`.zvp-queue-etry`) | `video-one-slot` |
| CSS class renamed in the card | `video-one-slot` |
| **a `t("…")` string with no Polish text** | **nothing — 10 were missing** |
| **a class renamed that only the console snippets select** | **nothing — all three snippet tests passed** |

Two real gaps, both closed:

1. **Translations had one direction only.** `settings-language` proves no Polish entry is
   dead; nothing proved every `t()` string HAS one. Ten were missing:
   `Player did not start`, `Back 10 seconds`, `Forward 10 seconds`, `YouTube controls`,
   `Audio only`, `Seek video`, `Pause`, `Show picture`, `Clean picture`,
   `Playing a different video` — six of them added by this round, so the owner would have
   read English in a Polish window. All ten translated; the test now asserts both directions.
2. **The console snippets and the card were never compared.** `video-check.js`,
   `strip-probe.js` and `tests/console/live-video-test.js` reach into the card by class name
   and by published handle. Renaming `.zvp-queue-edge` in the card broke the shipped check
   while all three snippet tests stayed green (they each read only the snippet). New
   `tests/snippet-seams.test.cjs` reads the card's own JS (not its CSS — a rule can outlive
   its node) and the two published literals, and fails when a snippet selects a class the
   card no longer creates or calls a handle the card no longer publishes.

Also added, straight from the `resumeURL` half of the URL loop: `managed-player` now proves
that what the player APPENDS (`start=`, `time=`) is still allowed by its own allow-list, and
that exactly two places in the card construct a YouTube embed URL.

**Known limit, written down rather than hidden:** these are static seams. A prompt that
works in a fake DOM and fails in the live window (an embed parameter that YouTube ignores, a
provider overlay that eats a click) still needs the owner's paste. That is what
`tools/console/*.js` are for, and what the OWNER GATE lines in `TODO_notes_roadmap.md` say.

---

## 6j. Owner round 7 — "the big view is a window", and the playlist must survive it

The owner asked for four things in one message, and then asked for them to be split:
*"track all ways where I could for example click enlarge in audio only mode and it causes the
video preview to enlarge and most importantly it causes playlist element to crash or be
unavailable … make so embedded video in sidebar also goes into big mode when doubleclicked and
make embedded video big mode more in line with video preview one, things like being able to
move it around smoothly across screen, and make its borders and unnecessary elements small …
you can also give few your own proposals."*

Status key: **[done]** committed, **[next]** the very next thing, **[todo]** split and scoped,
**[ask]** needs an owner answer or a live paste before code is written.

### 6j.0 What is already in (`21fbaec`)
| Change | Proof |
| --- | --- |
| Big view with an embed playing enlarges the **card**, not the clone | `big-view-paths` (red on the commit before it), `video-one-slot` rewritten |
| The enlarged card is placed by `--zvp-big-x/y/w/h`, stage takes the leftover height | `video-one-slot` |
| Grip bar + eight 6–12 px edges + smaller/fit/bigger, because the `<browser>` eats pointer events | `big-view-paths` |
| Playlist panel closed on enlarge, and CSS refuses it on the queue card | `big-view-paths` |
| Double-click on stage/head toggles big (not on the `<browser>` — documented) | `big-view-paths` |

### 6j.1 Enlarge paths — the inventory (asked for; this is the list)
Every way into the enlarged state, and what each one does to the playlist:

| # | Path | Guard today |
| --- | --- | --- |
| 1 | Queue row **⛶ Big** | card enlarges; playlist closed **[done]** |
| 2 | Double-click the queue stage / head | same path as 1 **[done]** |
| 3 | Playlist **≡** on the enlarged preview | falls back to the big queue view when the preview cannot enlarge **[done]** |
| 4 | Playlist **≡** while audio only | the Big button disables itself with a reason («Audio only: show the picture first»), and no empty window opens — 6j.2 **[done]** |
| 5 | The preview card's own enlarge button | `canOpen()` refuses when `previewMode` is empty, so an audio-only card cannot enlarge **[done]** |
| 6 | Double-click the sidebar preview picture | same `canOpen()` guard **[done]** |
| 7 | `Escape` / back from the big view | restores the card, `data-superseded` cleared **[done]** |
| 8 | Enlarging while the queue holds the lease and the preview is collapsed | `syncPlaylistSurface()` runs on every yield-flag write and on `closeWatch()`, so the panel closes instead of hanging off a collapsed card — 6j.3 **[done]** |
| 9 | Window resize / compact mode while enlarged | one rAF-coalesced `queueBigClamp()` on `resize` / `sizemodechange` / the compact observer re-runs `queueBigBounds` and writes the clamped place back, skipping a gesture in flight — 6j.5 **[done]** |
| 10 | `watchQueue.big(true)` from the console, any state | `setQueueBig` ends with `syncBigAvailability()` + `syncPlaylistSurface()` via the yield write, and entering restores the remembered place through the same clamp, so a console call lands in the same guarded state as a click — 6j.2/6j.3/6j.5 **[done]** |

**The playlist rule, written down:** the panel lives on the *enlarged preview card*. It may only
be open while that card is (a) connected, (b) `data-enlarged`, (c) not collapsed by
`data-yielded-to-queue`. Any state that breaks those three must CLOSE the panel, not hide the
card under it. Since 6j.3 the three facts are re-checked on every change, not at open time.

### 6j.2 [done] Audio only must not enlarge an empty frame
Audio only sets `.zvp-queue-stage { height: 0 }`. Enlarging the card then shows a header, a
toolbar and no picture, and every playlist button on it looks broken. Fix: in audio only,
**⛶ Big enlarges the preview/clone** (the picture the owner actually has) and, when there is
no clone to enlarge, the button disables itself with a title saying why, instead of opening an
empty window. Tests: `big-view-paths` grows two cases (audio + clone available, audio + none).

### 6j.3 [done] The playlist invariant, as a check rather than a hope
One function `syncPlaylistSurface()` that runs whenever the card's `data-enlarged`,
`data-yielded-to-queue` or the queue's `data-enlarged` changes, and closes the panel when the
surface it belongs to is no longer visible. Tests: a table of attribute combinations, each
asserting `panel.hidden === true` or "open and its host is visible" — no combination may leave
the panel attached to a collapsed card. This is the direct fix for *"playlist element crashes or
is unavailable"*.

Shipped in `SyncBigAvailability`/`syncPlaylistSurface` form: `syncBigAvailability()` disables
`button[data-zvp-action="big"]` with the title «Audio only: show the picture first» when the card
has no picture and the preview cannot draw the clone, and sets `data-big-unavailable` on the
card. `syncPlaylistSurface()` closes the panel (and clears `aria-expanded` /
`data-playlist-menu`) whenever the host is disconnected, not `data-enlarged`, or
`data-yielded-to-queue`; it is called from the yield-flag write and `playQueue?.close()` moved to
the top of `closeWatch()`. Proof: `tests/big-view-paths.test.cjs` cases 8 and 9 (9 passed; case 8
verified red on `21fbaec`, where the parse had read the new call sites).
A test-only defect surfaced with this round: `tests/video-actor-contract.test.cjs` scanned for
`action\s*=\s*"…"` and matched the `data-zvp-action="big"` selector inside
`syncBigAvailability`, inventing a Control action the actor does not implement. Fixed with a
lookbehind so only a real assignment counts — the guard still catches a genuinely dead action.

### 6j.4 [done] Remember the window's place, like the enlarged clone does
The clone already persists `enlarged_position` / `enlarged_width|height` through preferences.
The queue card uses CSS variables only, so it forgets on every close. Reuse the same two
preferences (the owner's rule: no new settings) behind the existing `enlarged_remember_position`
flag, and add a "reset" path (the Fit button already exists). Tests: the value round-trips
through a fake `Services.prefs`, and a corrupt stored value falls back to the default placement
instead of throwing.

Shipped: `queueBigRemembering()` reads the existing `enlarged_remember_position` flag (default
off, so nothing changes for anyone who never turned it on), `queueBigStored()` reads
`enlarged_width|height|position` and clamps them, `queueBigRestore()` runs on entering the big
view but never over a card already placed this session, and `queueBigSave()` (drag end, zoom
change) writes back only while the flag is on — so a card that is never remembered can never
overwrite the clone's own place. The scale rides inside the position JSON as a `zoom` field the
clone's parser ignores, which is how P3 shipped without a new preference. `queueBigReset()` also
`queueBigForget()`s, otherwise the next open returns to the place you just reset from.
Proof: `tests/queue-big-remember.test.cjs` (7 passed) — the flag gates both directions, the
round-trip, the corrupt-value table (including a throwing pref reader) and "no new setting".

### 6j.5 [done] Clamp on resize, compact mode and multiple windows
A card placed at 1200×700 near the right edge stays there when the window shrinks to 700 px
wide, so it hangs off screen. Shipped as `queueBigClamp()` → one `requestAnimationFrame` → `queueBigClampNow()`, wired to
`resize`, `sizemodechange` and the existing compact observer (a compact squeeze narrows the
viewport too); it returns early while `queueBigDrag` or `queueBigPending` is live, skips a
same-rect pass, and **writes the clamped rect back** so the stored geometry is never off screen.
Two changes came out of writing the test:
- the bottom bound was 28 px, which after a shrink is a sliver of picture with **no toolbar** —
  visible and unusable. The bounds are now named constants, 48×40, applied on all four sides
  (`QUEUE_BIG_KEEP_X` / `_Y`), so the kept part is a grip *and* a head with a button.
- the corners now bound `x`/`y` symmetric to the existing `margin`, so a card cannot be pushed
  above the viewport either.
Proof: `tests/queue-big-remember.test.cjs` case 7 (shrink, no-op, grow, four corners, gesture in
flight) and `big-view-paths` case 7 (the source contract).

### 6j.6 [done, as the owner chose] The picture stays the picture; the handles are now visible

**The owner's answer (2026-12-02):** *"is it about dragging big picture embedded? if yes you could
copy some inspiration from how dragging zentral panel is made, just place some hold here to
drag/resize areas"*. So: no Alt overlay, no re-architecture — the **grip bar and the eight edges
become a handle you can see**, like the panel's `zen-app-all-sides-resize-btn`. The panel's own
lesson was copied (`extension/panels/geometry/ZentralPanelGeometry.uc.js`: a visible strip with a
title, corners you can press, resize state carried by `data-window-resizing`), not its code.

- hovering the window draws its hairline frame (`::before`, no layout, no new node);
- the four corners get a 2 px L-shaped knob on hover and stay visible while
  `data-big-moving` / `data-big-resizing` is set — the same attributes the panel uses;
- the grip bar shows a row of dots at the head's left, where the panel puts its handle;
- everything is still hairline-thin and nothing is over the picture.

### 6j.7 [done] The enlarged preview and the enlarged queue card should look the same
Same hairline frame, same grip affordance, same 6 px edges. Today the clone's handles are its
own controller's and the card's are mine; two visual languages for one action. One shared CSS
class set (`zvp-window-frame`) used by both, and a test that asserts both surfaces carry it.

Shipped, with one deliberate difference from the plan: **no shared class names.** The clone's
handles belong to its controller and the card's to the queue module; renaming one to match the
other buys nothing and breaks a controller for a cosmetic reason. What shipped instead is the
thing the owner actually sees:
- one documented **window block** in `ZentralVideoPreview.css` that states the five shared
  properties (frame, edges, "no handle over the picture", scale trio, place-by-variable) once,
  with the reason each exists;
- `tests/window-frame-parity.test.cjs` (5 passed), which holds both surfaces to those properties
  by merging the rules that style each element — so a window can add its frame in one rule and
  its placement in another and still pass, but cannot grow a bezel, a padding ring, a missing
  edge, or a handle over the middle without failing.
Writing the test found two real things about the stylesheet worth knowing: the preview's frame
rule is doubled (`#id#id`, to outrank appearance presets) and the queue card splits frame from
placement across two rules — both are now stated in the test rather than assumed.

### 6j.8 [done] Where the big view opens, and how it closes

**The owner's answer (2026-12-02):** *"i rather have it in corner where it was opened, and clicking
twice again at same relevant space should turn it off so if i open it by mistake its easy to close
… OR open it above sidebar like we do it in bigpicture in video preview"*. Taken as: **open above the
sidebar, like the enlarged preview**, and **the second double-click closes it**.

- `queueBigDefaultRect()` is the same arithmetic the clone uses: a 1280×720 clip scaled down to
  fit, placed at the bottom of the sidebar's side (`zen-right-side` / `zen-sidebar-right` /
  `zen.tabs.vertical.right-side`, the same three checks the clone makes), lifted above
  `#zen-sidebar-bottom-buttons` / `#zen-workspaces-button*`, using the existing
  `enlarged_bottom_gap_px` pref. **It is derived, not stored**, so it always fits and always
  follows the viewport; a placed window still wins, and the sidebar's remembered place is unread
  unless you moved it.
- `applyQueueBigRect()` now writes the variables for the default too (`data-big-moved`), so the CSS
  centre-of-screen rule is only a fallback for a build where this code never ran.
- The double-click that opens also closes: from the head, the stage, the grip bar and the edge
  grips — never from a button, a field or the scale trio.
- `queueBigDragStart` no longer calls `preventDefault()`: cancelling `pointerdown` cancels the
  compatibility mouse events, so a double-click on the head or the grip bar could never arrive.
  The move handler still cancels once the gesture is real.

Proof: `tests/big-view-placement.test.cjs` (5 passed) — both sidebar sides, four viewport sizes,
the bottom-button lift, "a default-placed window is re-placed on resize", the dismissal rules, and
the reason the drag does not swallow the double-click. Red before the change: no
`QUEUE_BIG_NOMINAL`.

### 6j.9 [done] One paste that proves the window behaves live
`tools/console/big-view-probe.js`: after moving and resizing the card, print the resolved rect,
the stage height, the embed zoom, whether the playlist host is visible, and whether any grip is
under a pointer. Same shape as `embed-geometry.js`, so the numbers are comparable.

Shipped as a pair, because a paste that reads a private variable is a paste that goes stale:
- `ZentralVideoPreview.bigViewProbe()` — read-only, side-effect free, the single definition of
  "what the window is doing": `open, rect, stage, browser, zoom, remembered, remembering, moved,
  gesture, playlist{host,open}, availability{big,audioOnly}, viewport, keep`;
- `tools/console/big-view-probe.js` — prints those numbers as `ok` / `!!` lines and one
  `RESULT:` line that is diffable between two pastes. It answers the round-8 words directly:
  "move it around" (rect + kept-on-screen strip), "small borders" (eight edges present, none
  wider than 14 px, grip bar height), "do something else in my browser" (stage height, browser
  inside the stage), plus the playlist rule as one boolean and the stored place next to the live
  one.
Writing the test changed the probe: audio-only's zero-height stage was printed as a `!!` line,
which teaches the owner to ignore `!!` lines. It is a pass **with a reason** now.
Proof: `tests/big-view-probe-snippet.test.cjs` (9 passed) — healthy, panel-on-hidden-host,
off-screen corner, missing edges, fat edge, audio only, closed, throwing probe, and a check that
the module actually publishes every field the paste reads (and writes nothing).

### Proposals (mine, cheapest first)
- **P1. [next] One "window" abstraction.** The clone's controller already has drag/resize/
  remember/fullscreen; the card has a subset. Extracting them would remove a whole class of
  "the two surfaces disagree" bugs. Cheap first step: share the CSS classes (6j.7) before
  sharing code.
- **P2. The player's own bar should shrink, not disappear, when the card is small.** The owner
  has asked for "shrink, never a second row" twice; the seek row is still 10 px type and a
  separate line. Folding elapsed/duration into the seek row's ends on a narrow card would give
  the picture ~20 px back.
- **P3. Remember the zoom too**, next to the position (6j.4), so a resized card keeps the scale
  the owner chose for the provider's UI.
- **P4. A visible "pinned" affordance.** The card is `position: fixed` in the big view; a
  double-click on the head could pin it above other windows. Proposed, not started — say the
  word and it becomes a task.
- **P5. Retire the queue's own big view** once the enlarged preview can host the embed
  directly (it cannot today: a popover never carries a remote `<browser>`). Written down so the
  duplication is a decision, not an accident.

---

## 6k. The queue card writes ~36 attributes a minute while it is idle (from the owner's probe)

**How it was found.** Not by a report — by the owner's own feature probe
(`docs/perf-probe-2026-12-02.md`). Every all-on baseline row shows
`#zentral-video-watch-queue in #TabsToolbar-customization-target 36` mutations, and the `by kind`
list is dominated by `@title 121, @aria-label 98, @hidden 85, @disabled 60` across the row. The
owner is not clicking anything: the card's own clock poll (`schedulePoll`, once a second while
playing, once per 2.5 s paused) calls `watchControls()`, which re-asserted **every** attribute on
every tick whether or not the value had changed.

**Why it matters even though the owner sees no slowdown.** Each unchanged write still costs a
mutation record, a style-invalidation pass and a wake-up of the card's own MutationObserver —
and this is a `!important`-heavy user sheet with `contain` on the card. The probe is the first
time this behaviour was visible as a number, so it is worth removing while it is cheap.

**What shipped**
| Fix | Why |
| --- | --- |
| `setIfChanged(node, name, value)` | writes only a CHANGE; a boolean becomes `"true"/"false"`, `null`/`undefined` means "remove it" |
| `setFlag(node, name, on)` | `hidden`/`disabled`/`open` are properties. `hidden="false"` still hides and `disabled="false"` still disables, so the attribute form was both wrong *and* expensive (`video-one-slot` caught this within the hour) |
| titles are compared before they are set | `ui.x.title = …` then `setIfChanged(x,'aria-label',x.title)` wrote the title twice a tick |
| glyphs and text are compared | `textContent` was reassigned every tick, which replaces the text node |
| `refreshMenu()` gets the same treatment | it runs on every card refresh, not only when the panel is open |
| the seek value is compared | it genuinely changes once a second while playing, but never while paused |

**Proof.** `tests/idle-writes.test.cjs` (6 passed): the two helpers against a write-counting
node, the boolean trap (`hidden="false"`), a guard that the idle path contains no bare
`setAttribute` for the five attributes the probe named and no `setIfChanged` for a boolean, a
**simulated idle second that must produce exactly zero writes** and a real state change that must
still land, and the same rule for `refreshMenu`. Red before the change: the card defines no
`setIfChanged`.

**What is left, and why it is not in this commit.** The measured residual will now be the seek
value once a second while playing (correct — it is the clock) plus `profile`/`title` on an actual
state change. If the owner's next probe still shows a big `@title` count on an idle card, the next
suspect is `decorateSiteHeader`/`syncSiteGroups`, not this path — that is a separate audit with
its own test.

---

## 6l. Feature audit for an open-items list, found by reading the tree (owner asked, 2026-12-02)

The owner's fourth point: *"search for more still open items that should be in todo like 'continue
in video' button for when I watch video on youtube and I want to close the site without stopping
listening to the video"*. Every row below was checked against the source **today**, not remembered.
Status: **[have]** exists and works, **[half]** exists but does not do the owner's version,
**[missing]** nothing in the tree, **[blocked]** needs a decision or a locked rule first.

### 6l.1 "Continue in video" (the owner's own example)

| # | Capability | State | Where / why |
| :-- | :--- | :--- | :--- |
| 1 | Pull a playing tab into the sidebar card (`↪`), pausing the original so it is not heard twice, then optionally unload it | **[have]** | `continueHere()` + `sleepOriginal()`; button title "Continue here" / "Continue live" |
| 2 | Same, but **as the card opens**, not only from a button | **[missing]** | `canContinue()` requires `!watchItems.length && !window.ZentralMediaPlayer?.current`, i.e. the card must be empty. There is no "the tab I just closed was playing → take it" path |
| 3 | Survive **closing the YouTube tab** without losing the video | **[half]** | the queue holds a *copy* in the embed once it owns the lease, so closing the source tab after `↪` is fine — but closing it **before** `↪` loses it, and nothing offers to take it over |
| 4 | Automatic offer (a notice + one press) when a video tab is closed while playing | **[missing]** | `canContinue` is only ever read on refresh, so the offer appears only if the card is empty *and* the tab is still alive; a closing tab is gone before any refresh |
| 5 | "Continue in video" from the tab's **context menu** (right-click a YouTube tab → play it in the sidebar) | **[missing]** | no tab-menu entry anywhere in `additional/video` |

Proposed split (cheap → expensive):
- **6l.1a [done]** A `TabClose`/`TabCloseRequested` observer that, when the closing tab is the
  current source (or is a playing video and the card is empty), calls the existing `continueHere`
  with the tab captured **before** it is removed. Reuses the whole proven handoff; no new setting,
  no new allow-list entry. Test: a fake tab close mid-playback offers the video, a paused one does
  not, and a second close does not double-take.

  **Shipped:** `offerClosingVideo(tab)` runs in the existing `TabClose` branch **before**
  `discoveryCache.delete`, reads the closing tab's video from the discovery cache (or from the
  card's live `sources`), and refuses unless `canContinue(source)` agrees — so the offer cannot
  out-promise the ↪ button. It is **one press**, not a popup: the existing ↪ becomes visible and
  its title says *"Keep the video after the tab closes"*; the press runs `continueClosing()`, which
  hands the captured source straight to the same `continueHere()`. `closeWatch()` and
  `watchQueue.start()` both `clearClosingOffer()`, so an offer cannot outlive its source, and
  `closeWatch` cancels the timer. Proof: `tests/tab-close-continue.test.cjs` (5 passed: where the
  offer is made, that it shares the gate instead of copying its rules, that it is one press and
  never plays anything by itself, that every path clears it, and that no new button appeared).
  Red before the change: nothing offers a closing tab. 401/401.
- **6l.1a2 [done]** Round 9's owner report — *"the continue in video button does not seem to work"* — was
  literal: the ↪ **was never inserted into the card**. `ZentralVideoSidebar.js` created it, gave it a click
  listener and a title, stored it on `deps.box._handoff`, and `refreshCard()` then set `.hidden`/`title` on a
  node with no parent. The same was true of the enlarge (⛶) and find (↻) controls. Fixed: `bar.append(handoff)`
  and `bar.append(discover, enlarge)`. A second fault in the same feature: `offerClosingVideo()` wrote the
  offer's title onto `watchCard._controls.handoff`, a node that does not exist, so the tab-closed offer could
  never appear either; it now calls `refreshCard()` (the sidebar's ↪ is the button that shows the offer), marks
  the queue card with `data-closing-offer`, and the offer **expires after 30 s** so a stale ↪ cannot promise a
  video that is gone. Proof: `tests/video-card-controls.test.cjs` (every created button must be appended to the
  bar; red on the pre-fix file with "created but never appended, so unpressable: enlarge, handoff, discover")
  and the updated `tests/tab-close-continue.test.cjs` (5 passed). 404/404.
- **6l.1b** The tab context menu item, which is the discoverable version of the same action.
  **[DECIDE]** one entry ("Play in sidebar") or two ("Play" / "Play audio only")?
- **6l.1c** "Take the video out of a tab and close it" as one press, i.e. `↪` then
  `sleepOriginal()` with the tab actually closed. Today the owner can do it in two presses and it
  remembers the original tab; closing it is a separate decision because it is destructive.

### 6l.2 Other open items found in the same pass

| # | Item | State | Note |
| :-- | :--- | :--- | :--- |
| 6 | Video into a note ("Embed video", allow-listed, click to load) — `TODO 2.3` | **[have]** | the row, the allow-list and the click-to-load edit are all in `additional/notes/ZentralNotes.uc.js:20429-20451` (menu row at `:20464`), offered only from a parsed embeddable link at `:18042-18048`; `tests/notes-embed-video.test.cjs` (8) and `tests/notes-media-embeds.test.cjs` (9) pass. What is **not** verified is the click in a real note (no console paste exists for it yet) — code present, live click unproven |
| 7 | Mini/lightweight player — `TODO 2.1` | **[blocked]** | **owner's hold, round 9: \"block the mini player for now\"** — the Q9 choice is not asked for until he lifts it |
| 8 | A group becomes a playlist — `TODO 2.2` | **[have]** | the external Tab Groups 1.6 header entry point is wired (`syncSiteGroups`/`decorateSiteHeader`), and round 9 made it provider-agnostic: a **Twitch** group gets the same ▶ |
| 9 | Picture-in-Picture of the *clone* | **[missing]** | the clone has its own enlarged window; Firefox's PiP is not used. Probably **not** wanted now that the big view exists — listed so it is a decision, not an omission |
| 10 | The big window's resize knob is drawn but the picture stops drag on `Alt` | **[have, deliberate]** | 6j.6 closed this as the owner chose; listed so nobody re-opens it as a bug |
| 11 | The idle `@title`/`@aria-label` writes the probe showed | **[have]** | fixed in 6k; the *next* probe is the check, and `decorateSiteHeader`/`syncSiteGroups` is the next suspect if a count survives |
| 12 | `docs/perf-probe-2026-12-02.md` "video holds two content processes while idle" | **[open observation]** | not a defect yet: needs one measurement with the card closed vs open before it becomes a task |

Rule for this section: a row only becomes a numbered task when it has a test that fails today.

### 6l.3 Round 9: the big window's own defects (owner-reported, fixed)

| # | Report (owner) | Cause | Fix and proof |
| :-- | :--- | :--- | :--- |
| 13 | **"z-height of big picture embedded player is too low, it is easily obscured"** | the queue card's enlarged rule was `z-index: 10000` — under the panel root, the Notes sheet, the RSS card and every hover card. (The clone's big view is a `popover` top-layer element and never had this problem.) | `2147483644`: above every panel and helper, one step under the Notes card (2147483645) and the RSS card (2147483646), so a focused card can still be put over it. A later popover still wins over a plain fixed element **by design**: that is the top layer, not a z-index. Guard: `tests/z-heights.test.cjs` asserts the exact chain and that the card is exactly one step above the clone's fallback; `z-heights_map.md` regenerated. |
| 14 | **"by default it is very wide"** | `QUEUE_BIG_NOMINAL` was 1280×720 and ignored the window: 1394 px on a 1920 screen | nominal 960×540, then the width is chosen from the **sidebar it opens next to** (`min(960+220, max(620, sidebar+320))`) or 55 % of the viewport when there is no sidebar, with a 72 %-viewport height cap and the existing bottom-gap rule. Never wider than it needs to be, and the edges still resize it to anything. Guards: `tests/big-view-placement.test.cjs` (≤ 1000 px on a 1920×1080 window, ≥ 620, ≤ 72 % tall). |
| 15 | Two pastes of `tools/console/big-view-probe.js` said **`!! edge(s) wider than 14 px: 1368,1368` / `9 ok, 1 problems`** on a healthy window | the probe measured every grip's **width**. A west/east grip is 6 px wide and full height, so its *length* was reported as chrome. The probe asked the wrong question, and the window frame was fine. | thickness is now measured **across the edge the grip sits on** (height for n/s, width for w/e, and a corner's own side), the length is printed as a fact, and only a straight edge can be "too short". Guards: `tests/big-view-probe-snippet.test.cjs` — the owner's exact 1394×592 shape must report `0 problems`, a 20 px side grip is still caught, a 10×10 corner is not. Red before the change. |

**Not changed, on purpose:** nothing was widened or added to a pref allow-list for any of the three; the big
window still opens where its trigger is, still moves by its grip bar and still resizes by its eight edges.

### 6l.4 The enlarged width/height preferences were `"type": "string"`

Found while closing round 9: `enlarged_width` and `enlarged_height` were declared as **string**
preferences in `additional/video/settings.json` and `preferences.json`, while every reader
(`queueBigStored()`) calls `getIntPref` — the shape that makes a settings field and the code
disagree about a preference's type. Both are now `"type": "input"` with
`"numeric": {min: 320, max: 3840, unit: "px"}`, which is the supported way to get a free number:
`sine-prefs.cjs` writes the `<key>_text` twin for Sine, and `loader/numeric-prefs.json` (the file
`createNumericPrefSync` reads) now carries both ranges, so the twin and the integer stay in step and
are clamped. The generated files are rebuilt (`build-preferences`, `build-standalone`); **no new
preference was added** — the two that already existed changed type in the metadata only.

Note for anyone in a hurry: run `sync-version.cjs --check`, never `--bump`; the project version is
pinned at 3.5.1 by the backlog spec and `tests/ow-123-ow-132-backlog.test.cjs` enforces the pin.


### 6l.6 Round 11 of the one live paste — the video acceptance line, measured (owner run)

The owner named this test in his own words: a YouTube video playing and **actively watched** must show
`Active: … · fallback · Source video is visible; native cloning deferred`. That sentence is built at
`additional/video/controllers/ZentralVideoSidebar.js:1443` from `deps.sourceVisibilityBlocked`, so the paste can check it
from outside without a new mechanism. Two rows are added to `tools/console/live-check.js`:

| Row | Fails when |
| :-- | :--- |
| the status line says what the owner asked it to say | the line exists but any of its three parts is missing — and it prints `active=… fallback=… deferred=…` so a near-match is visible as a near-match |
| the source's own visibility is what produced that line | the card's sentence and the module's own boolean disagree (`blocked=false` while the card says "Source video is visible") |

`tests/live-check-round11.test.cjs` (5 passed) replays the real file against a fake DOM: the full sentence passes, a
missing `· fallback` parts fails and names the missing part, a card/module disagreement fails, and the four honest skips
(no status line, empty status, no current source, no published flag) each report what was missing instead of a pass.

**How to run it:** a YouTube video playing and watched in a Zen tab with Video enabled, then paste
`tools/console/live-check.js` once. The two round-11 rows are in the same clipboard report as everything else; send it
whole.

### 6l.5 The one live paste, for round 9 (owner run)

`tools/console/live-check.js` — **one paste, one clipboard report**, unchanged in how it runs. Round 9 added
four live questions so the owner's own reports are answered by a run rather than by trust:

| Row | Fails when |
| :-- | :--- |
| every control the card builds is actually in it (`↪` is pressable) | the bar has no `↪` (**the round-9 bug**), or a control that refreshes `hidden`/`title` has no parent |
| the big queue window sits under the cards it must defer to | its `z-index` is not between the panel root and the Notes card (10000 was the old, too-low layer) |
| the big window opens narrower than the viewport | the open window is wider than 72 % of the viewport |
| a Twitch site group is offered the same play button | every Twitch group in the window is bare (it says why: "check the group has at least one channel or VOD tab") |

`tests/live-check-round9.test.cjs` (5 passed, red before the paste changed) replays the file against a fake
DOM: the four rows exist, a detached `↪` **fails**, the old `z-index: 10000` and an old-style 1600 px window
both **fail**, and an empty Twitch group is reported rather than claimed as a pass. A check that cannot fail
is not a check.

**How to run it:** open the Watch queue (**Play queue demo**), open the big view (`⛶`), open Notes and Video if
they are not open, then paste `tools/console/live-check.js` into the Browser Console (Ctrl+Shift+J) once. The
report is already in the clipboard; send it whole, including the SKIP lines.

## 10. NEXT ROUND (owner, 2026-12-02): ten tasks, one at a time

Working rules for every task in this section, restated because they are the whole point:
**do not guess anything.** Diagnose from source, tests or the owner's own paste. If a task needs
information that is not in the tree and not in an owner report, the task is **STOPPED** with the
exact question — it is not attempted on a plausible assumption. One task = one red-first test =
one commit. After each commit the chat gets exactly `[x/y] Tasks Done z halted`, where `x` is the
number committed, `y` is 10, and `z` is the number of halted/blocked tasks (tasks waiting on the
owner count as halted: the run is paused on them, not silently skipped).

Order is the owner's order. Each block states the approach and what stops it.

### 10.1 One source of truth for `BUILD` and `EXPERIMENT_HELPER_ID` — [done, `82b7440`]
- **Approach:** one script (`tools/sync-video-build.cjs`) holds the two values in one place and
  writes them into the three files: the parent's generated block
  (`BEGIN GENERATED EXPERIMENTAL HELPERS` in `additional/video/ZentralVideoPreview.uc.js`), the
  actor (`additional/video/content/ZentralVideoActor.sys.mjs:25-26`) and the frame
  (`additional/video/content/ZentralVideoFrame.js:29-30`). The parent block is generated, so the
  script edits the generator's output or is called from it — decided after reading
  `tools/build-standalone.cjs`, not before.
- **Test:** `tests/video-build-contract.test.cjs` already fails on drift (4 passed); it stays the
  check. The script must be the only writer, proved by a test that runs it with `--check` on a
  clean tree (exit 0) and on a deliberately drifted copy (exit 1, naming all three files).
- **First step:** establish whether the parent's three constants are generated by
  `build-standalone.cjs` or hand-written between the BEGIN/END markers. If generated, the script
  goes into the generator; if hand-written, the markers are replaced by generated output.
- **Done:** `additional/video/build.json` is the record; `tools/sync-video-build.cjs`
  (`--check` / plain run / `--set` / `--root`) writes the three files; `tests/video-build-sync.test.cjs`
  6 passed. The first version used the parent as the reference and the test caught it: a drifted
  parent would have rewritten both helpers to match the mistake, so the record is the authority and
  a drifted parent is repaired, not obeyed.

### 10.2 Pairwise contract tests for every two files that talk — [done, `f7d7e82`]
- **Approach:** one test per pair, each reading both sides: parent ⇄ actor (message names, reply
  fields `build`/`helperId`/`ok`/`error`, lease flags, `Preview` payload `mode`/`videoRef`/
  `requireHiddenSource`/`fit`), parent ⇄ frame (same kinds through `sendAsyncMessage`),
  actor ⇄ frame (the renderer must stay the same shape in both: `start`/`health`/`stop`), and
  `settings.json` ⇄ code (every pref read has a schema row, every row is read somewhere).
- **Existing coverage to extend, not duplicate:** `tests/capture-channel.test.cjs` (kind lists),
  `tests/transport-lease-payload.test.cjs` (lease list + payload), `tests/video-actor-contract.test.cjs`
  (actor action names), `tests/settings-catalog-coverage.test.cjs` (catalog rows).
- **Done:** `tests/video-contract-pairs.test.cjs` (6 passed) covers the six pairs below and found
  no new source defect; two reader bugs in the test itself were fixed (a multiline value hid its
  key, a nested `tracks` array read as a field). Red-first proved on §1 and §2.
- The pref half (every read has an owner) shipped here as §6; 10.7 still owns the *declared but
  never read* direction and the default-drift half.

### 10.3 Fake-vs-real checks for every fake in the suite — [done, `f6a7156`]
- **Approach:** one registry test that walks `tests/` for fake actors/fake Services/fake browsers,
  and for each fake asserts its surface is a subset of the real file's surface: message kinds a
  fake actor answers ⊆ the actor's `receiveMessage` switch; fields a fake Services answers ⊆ the
  real `Services.prefs` members the code uses; a fake browser exposes exactly the members the
  transport touches (`messageManager`, `browsingContext`, `isConnected`, `docShellIsActive`).
- **Rule from `AGENTS.md`:** fakes are tightened, never loosened. A fake that invents a kind is a
  failure, not a convenience.
- **Unknown:** the current fakes are inline literals in ~20 files rather than shared helpers
  (`tests/helpers/fake-zen-browser.cjs`, `fake-dom.cjs` exist). The first step is an inventory of
  which fakes are duplicated; consolidation is a separate decision. If the inventory cannot be
  done for one file without changing it, that file is listed and left alone.
- **Done:** `tests/fake-vs-real.test.cjs` (5 passed) is the registry. It found two fakes that
  invented behaviour and both were tightened, not loosened: `queue-triage-notice` answered every
  kind with the same object; `video-watch-queue` ignored the Control action. The registry reports
  any unregistered test that defines a fake `sendQuery`, so it cannot silently go stale. No
  consolidation of the duplicated inline fakes was attempted -- that is a separate decision.

### 10.4 Notes embed resume positions — [done, `9668d22`]
- **Approach:** a Notes video remembers where it stopped, keyed by the same identity the video module uses for a
  source (`documentURI` + media key), stored per note; reopening resumes at the saved position; the queue's existing
  resume path is reused, not a second one.
- **Existing:** nothing. `additional/notes` has no video resume today (checked: the only `resume` hits are an
  AudioContext and a wake comment), and `TODO_OPEN_ITEMS.md` §2.3 "video pasted into a note" is still a research note.
- **Owner's answer (asked, not guessed):** persist per note, survive a folder move, **survive the Trash**, and be
  dropped when the note leaves the Trash for good (empty / auto-empty / delete-forever).
- **Done:** `additional/notes/ZentralNotesResume.js` (module `notes-resume`, pure), store `videoPositions` in
  `meta.json` (`META_PER_NOTE_KEYS`, so windows merge per note), `removeNoteFiles()` forgets it, `trash(id)` does not.
  The sheet passes the stored second through `ZentralMediaPlayer.open({ startSeconds })` — the existing resume
  parameter, not a second path — and learns the clock through the video module's published actor (`State`), stopping
  after three unanswered attempts or when the lease is released. `tests/notes-video-resume.test.cjs` 8 passes;
  red-first proved by making the table not-per-note.
- **Fact this settled for §10.5:** a Notes embed is a REMOTE `<browser>` (`browser.setAttribute('remote','true')` in
  `loader/ZentralMediaPlayer.js:127`), which is why its clock is read through a window actor and not from chrome.

### 10.5 "Play this one tab embedded" for a single sleeping tab or pasted link — [done, `6e5ada9`]
- **Approach:** a menu command that takes exactly one tab (or a pasted URL), creates a one-entry queue and calls the
  existing `watchQueue.start()` path — no new player, no second code path. The entry point and its label are the open part.
- **Existing:** `watchQueue` has `add`/`start`/`startPlaying` and the round-10 surface switch; the tab context menu work
  lives in `extension/panels/...` (`ZentralAppShortcuts.js`).
- **Owner's answer (asked, with the research):** the item lives in the **tab context menu**, works on **any tab loaded
  or unloaded**, and a sleeping tab **must not be woken**. The research that made "wake it first" unnecessary: the
  address of a dormant/discarded tab is already readable (`__SS_lazyData.url`, `SessionStore.getLazyTabValue`,
  `getTabState`) — the module's own `siteGroupTabUrl()` has done exactly that since the site groups shipped.
- **Done:** `additional/video/ZentralVideoTabPlay.js` (pure: `tabIsSleeping`, `tabPlayUrl`, `planTabPlay`,
  `planAddressPlay`, `TAB_PLAY_TEXTS`) + the chrome half in `ZentralVideoPreview.uc.js` (one row in `#tabContextMenu`,
  `watchQueue.start(items, { autoplay: true })`, refusal in the card's notice line, row removed on destroy, part loaded
  `optional: true`). `window.ZentralVideoPreview.playAddress(url)` for a pasted address. 7 Polish rows added, and
  `tests/settings-language.test.cjs` now reads `TAB_PLAY_TEXTS`. `tests/video-tab-play.test.cjs` 6 passes; red-first
  proved by making a sleeping tab report its empty live URI.

### 10.6 Retryable actor registration — [done, `c0b8a5d`]
- **Approach:** `ensureActor()` latches `deps.actorAttempted = true` before it tries and never
  clears it, so one early failure (resource alias not ready, `registerWindowActor` throwing for a
  reason other than "already registered") disables every actor route for the session. Change: the
  latch records a failure with its reason and time, and a later call may retry **once per
  generation** — a bounded retry (the repo's rule: no new unbounded timers), surfaced in
  `deps.methodState.actor` and the diagnostics line so the reason is readable.
- **This is R4's first half** (the owner's plan): implement only after R1–R3 are confirmed live,
  together with the two extra diagnostics fields. The "Retry native cloning" menu item is the
  second half and is not part of this task.
- **Test:** boot the transport with a `registerWindowActor` that throws once and succeeds on the
  second call; assert the second call is attempted, that a permanent failure still latches, and
  that `actorAttempted` never grows without bound.
- **Done:** one retry per generation, permanent refusals latched with a reason in
  `methodState.actor`; `tests/actor-registration-retry.test.cjs` 6 passed. The 10.2 pair tests and
  `capture-channel` still pass over the changed transport.
- **Still open from R4:** the two extra diagnostics fields and the "Retry native cloning" menu
  item. Those are a UI decision (where the item lives), so they wait for the owner.

### 10.7 Settings cleanup pass — [done, `93da0a8` + `fd8c511`] diagnosis; decisions wait on the owner
- **Approach:** read-only audit first, in two halves: (a) every pref **read** by code that no
  `settings.json`/`preferences.json` owns and is not in `externalPrefs`; (b) every pref **declared**
  that nothing reads. The build already refuses (a) inside a module (`build-standalone.cjs:295-303`),
  so the audit widens it to the whole tree and to (b), which nothing checks.
- **Output:** a table (pref, where declared, where read or *nowhere*, confidence) for approval.
  **Nothing is deleted or renamed before that approval.** Each row must be provable by a grep, so
  "100% sure" in the owner's words means the row shows the file and line.
- **Also:** `TODO_handoff.md` mentions preferences whose defaults drifted; `tools/check-default-drift.cjs`
  already exists and is run in the loop, so a third half (declared default ≠ code default) reuses it.
- **Done:** `tools/audit-settings.cjs` + generated `docs/settings-audit.md` + `tests/settings-audit.test.cjs`
  (6 passes). Numbers on this tree: owner schema rows 613, read via a pref call 276, named anywhere 572;
  **A** 27 (11 of them the `ZentralNativeBrowserSettings.js` panel, which edits native Zen/Firefox prefs
  by design), **B** 2, **B\*** 97, **C** 0.
  - B is now short enough to open by hand, both rows in `additional/library/settings.json`:
    `library_resize.minimum_content_width_px` (read by prefix: `number(".minimum_content_width_px", …)`,
    `ZentralLibraryResize.uc.js:487`) and `library_resize.animate_content` (`:376`, `:526`).
  - The tool's first draft had a real defect, now fixed and pinned by its test: it used ONE key set for
    both questions, so it called 224 live settings unread while `ZentralAppearance.js:27` names
    `tabgroups.show_chevron`. Reads and mentions are now counted separately; a `NAME: "pref"` constant,
    a `+`-assembled key, a `tools/` scanner, a file name (`ui.json`) and a prefix (`….hide_`, `addObserver`)
    are mentions, not reads. Red-first proved by restoring that one line (B jumps to 226).
  - The `how` column is the classification a human needs and none of it is a guess: `getBoolPref` is a
    toggle, `other` is data (JSON blobs such as `tabgroups.state`, `hybrid.placements`, the backup key list).
- **Waiting on the owner (nothing deleted, renamed or edited):** for each **A** row, whether it gets an
  owner schema row or an `externalPrefs` line; and for the two **B** rows, whether they should read the
  full key. The rows are listed in `docs/settings-audit.md`.

### 10.8 "Red test triage" guide in `AGENTS.md` — [done, `e707cb7`]
- **Approach:** a short section: what a red test means here (the test or the source, never the assertion), the three
  supported ways to make it green (fix the source; fix the test only when a doc/TODO says the rule changed; tighten a
  fake), and the forbidden ones (delete an assertion, widen a regex, `|| true`, skip). Written from the rules already in
  `AGENTS.md`, not invented.
- **Owner's answer:** there is no separate recovery plan — "it was not a plan but prompt i pasted you". So the section
  is written from `AGENTS.md` plus the chain this repository really runs.
- **Done:** `AGENTS.md` → "When a test goes red (triage)": the two meanings, the three supported fixes, the forbidden
  list, the verify chain in run order with its expected output, `--keep-version` (never `--bump` while pinned), "prove
  the fix, then prove the test" (re-introduce the defect from a `/tmp` copy, watch it fail, restore, record both), and
  the reader rule (`tests/helpers/read-notes-source.cjs`). `tests/red-test-triage.test.cjs` 6 passes checks the section
  against the tree — every command exists and is listed in run order, the FAKE-SUBSET notes and the helper are real, no
  shipped source hides a failure with `|| true`. Red-first proved by naming a tool that does not exist.

### 10.9 Dead code audit for frame-script paths — [done, `dbf5506`] audit only; deletion waits on the owner
- **Approach:** list every frame-script entry point that cannot run on this Zen
  (`loadFrameScript`/`sendAsyncMessage`/`addMessageListener` on a browser's message manager, `ZentralVideoFrame.js`,
  `ZentralVideoBasicFrame.js`, the `frame-*` live modes), mark each with its caller and what still depends on it, and
  propose **one flag** that gates the whole group. Nothing is deleted, per the owner.
- **Done:** `docs/frame-script-audit.md` + `tests/frame-script-audit.test.cjs` (6 passes, checks the audit against the
  code). **A** video: `bridge()`/`legacyQuery()`/`hasFrameChannel()`, the two frame helpers (~2 300 lines) and the two
  data: URIs — reachable in code, unreachable on a current build because `query()` picks the actor first and both
  fallbacks need `messageManager.loadFrameScript`, which is `undefined` there. **B** extension panels: the Zen Internet
  CSS bridge returns `null` at `ZentralPanelStyles.uc.js:672` on a current build, so the feature is inert with no line
  saying so and no second mechanism — that is the row that needs a decision.
  > **Correction (2026-12-05):** the `undefined` claim above is **measured false**. `tools/console/zen-css-probe.js` on
  > Zen 1.25b reports `hasMM: true` and `loadFrameScript: "function"` on all three panel browsers, so the capability this
  > row says is missing is present. What is still true: the frame-script group is redundant where the actor answers first,
  > the CSS bridge still does not deliver, and the flag is still the right gate. What is no longer true: "unreachable on a
  > current build" as a *platform* fact. The measurement, and the other conclusions that inherited the wrong sentence, are
  > in `docs/message-manager-measurement.md`; the step that finds the real failure is §12's 12.1b. **C** excluded after checking: the
  JSWindowActor (the live channel; `sendQuery` is not the message manager), `ZentralMediaPlayer`, upstream, console
  snippets. **D** one flag proposed and **now wired (D1, `9eb823f`)**: `zen.workspace.zentral.post_frame_script_paths`.
- **Owner's answer (2026-12-02):** gate now — "D seems like decisions that unlock awesome features". **Done (D1,
  `9eb823f`):** the flag is wired in exactly two readers and nothing is deleted. The deletion half is still the owner's
  to ask for after the flag has run `false` cleanly in a real Zen.
- **Still waiting on the owner:** whether the Zen Internet panel CSS is meant to work at all (retire / re-implement on a
  window actor / gate). That is §12's own stop/go, not this row's.

### 10.9.D1 The frame-script flag, wired — [done, `9eb823f`]
- **What it is:** `zen.workspace.zentral.post_frame_script_paths` — checkbox, **default `true`**, category
  `video-experiments` / section "Experimental methods & tests" (`additional/video/settings.json`, generated
  `preferences.json` row, `layout.json` order after `video_preview.stop_idle_timer`, standalone `preferences.json` +
  `preferenceOrder`, Polish text). Default `true` is what makes this a gate and not a behaviour change.
- **Where it is read — exactly two places:** `additional/video/controllers/ZentralVideoTransport.js`
  `frameScriptPathsEnabled()` (lazy `deps.Services?.prefs?.getBoolPref(…, true) !== false`, so the existing fakes that
  pass `deps.Services` keep working), consulted at the top of `hasFrameChannel()`; and
  `extension/panels/styling/ZentralPanelStyles.uc.js` `frameScriptPathsEnabled()` (`ctx.getPref`), consulted before
  `ensureZenCssBridge()` builds the payload, so `false` costs no CSS build and no console line.
- **What `false` means:** the shells are **unavailable** — `hasFrameChannel()` is `false` and `ensureZenCssBridge()`
  returns `null` before touching a browser. Nothing is deleted, renamed or rewritten; turning it back on restores
  today's behaviour exactly.
- **Rule change recorded (required by the standing rule):** `tests/frame-script-audit.test.cjs` §D used to assert "no
  shipped source reads the flag yet". It now asserts the flag is wired in those two files and only there, and that no
  frame-script shell was deleted. The audit test greps `settings.json`, so the new row had to satisfy it, not the other
  way round.
- **Tests:** `tests/frame-script-gate.test.cjs` (5 passes — schema row + generated default `true`, the transport asks
  before touching a browser, the CSS bridge refuses before building a payload with no new console line, the flag is read
  in exactly the two audited files, the shells still exist); `tests/frame-script-audit.test.cjs` 6 passes;
  `tests/settings-language.test.cjs` 24 passes (Polish row added, appended — not re-serialised).

### 10.10 Polish coverage for the new queue buttons — [done, `7afcbf9`]
- **Existing mechanism:** `extension/settings/i18n/pl.json` is a flat English→Polish table used by the Settings window;
  `tests/settings-language.test.cjs` already asserts every category/section/nav group and every Start-here row has a
  Polish text, and reports the rest. The video queue labels were already in that table (pl.json ~1398-1441).
- **Owner's answer:** scope (a) — extend the existing table test to the card's `title` tooltips. No runtime translator.
- **Done:** the dead-entry rule already covered the card in one direction; the new test covers the other — every string
  the card can DRAW (every `t("…")` literal in `ZentralVideoPreview.uc.js`, 57 today) must have a Polish text, and the
  playlist buttons must take their `title`/`aria-label` from that table (`iconTitles`). 0 missing: the Polish was
  already there, nothing was silently English. Red-first proved by deleting the "Shuffle upcoming" row.

### 10.11 Zen Internet panel CSS — the forensic report the owner asked for (owner's words) — [done; the decision was made and continues in §12]
- **Owner's words:** the integration "should do few things 1. take styles from zen internet addon and apply them to
  sites in zentral web panels, for example messenger whatsapp, gemini youtube"; "it works for some sites some part of
  the time"; "we should gather data about this unused code so we can guess what it was supouse to do and what happened
  to this function, like was it bad approach? was feature abbardoned? or maybe it was marked as unused by mistake since
  other part of mod is not in repo".
- **Done:** `docs/zen-internet-panel-css-forensics.md` + `tests/zen-internet-panel-css-forensics.test.cjs` (10 passes,
  checks every citation and every claim against the tree) + `tools/console/zen-css-probe.js` (read-only report the owner
  can paste). No source line changed.
- **What the evidence says.** The **working half is not broken**: `matchZenCssFeatures` + `buildZenCss` were run against
  the add-on's live `styles.json`/`css-mapping.json` (667 site entries, 2070 features) and produce CSS for all four
  sites the owner named — youtube 14388 chars, whatsapp 5949, messenger 467, gemini 1800. The **delivery half cannot
  start** on 1.25b: `ensureZenCssBridge` returns `null` at `:672` and all four callers return early, silently
  (§2.2 of the report). Two consequences added by this chunk: the panel maintenance poll pays that cost on every tick
  while a panel is open, and `sendZenCss`'s retry task returns `false` after a *successful* send, so on a build that has
  a channel each apply is armed once more than it needs to be (latent, unreachable here, **not fixed**).
  > **Correction (2026-12-05):** "the delivery half cannot start on 1.25b" was read off `:672`, which bails when there is
  > no message manager. The measurement says there **is** one (`hasMM: true`, `loadFrameScript` a function, three panels),
  > so that line is not reached and the report's §2.2 is wrong about the mechanism — right that nothing is delivered,
  > wrong about why. The report keeps its sections and carries an annotation; the corrected account is
  > `docs/message-manager-measurement.md`, and finding the real failure is 12.1b (`tools/console/zen-css-bridge-steps.js`).
- **The three hypotheses:** (a) bad approach — partly (a private, unversioned `storage.local` read, a silent-failure
  design, no second mechanism), but not the reason it stopped; (b) abandoned — possible, unprovable here; (c) marked
  unused because the rest of the mod is elsewhere — **no**: every part is in this tree, and the only missing thing is a
  runtime capability the tree records in two other places. The git history cannot date it: the file arrives with the
  initial import `79a22e8`, so "was it ever seen working" is **unknown**, not guessed.
- **"Some sites, some of the time" — the leading candidate:** the Zen Internet add-on's own content script
  (`<all_urls>`, `document_start`) styles panel pages by hostname with no notion of a panel, so what the owner saw may
  have been the add-on rather than this bridge. Falsifiable in one step: turn the Zentral preference off and see whether
  the panel stays styled. `tools/console/zen-css-probe.js` prints `hasMM`, the add-on's `active`/`hasStorage`, the
  preference, and the snippet that tells `zentral-zen-internet-styles` apart from `zeninternet-styles`.
- **Answered (2026-12-02): option 1 — make it deliver.** The owner chose the deep dive with retire/delete kept
  reachable; the four options in the report's §6 are now a plan with stop/go lines and a measured budget in
  **`docs/zen-internet-panel-css.md` (TODO §12)**, and the flag in §10.9 D is wired. **This row therefore stops here and
  continues in §12** — read that, not this report, for what happened next. Still open, and only the owner can answer it:
  the §12.1 probe paste. The sentence "the probe output is what would narrow §6 to one option" is history; §6 was
  narrowed by the owner's decision, not by the probe.

### 12. Zen Internet styles in web panels — make the adapter deliver (option 1 of the owner's three)
- **Owner's account (new evidence, 2026-12-02):** "zen internet addon could apply styles to our panels because panels
  have tab ID hosted in hidden folder — but the addon to apply the style wanted the tab to be active, and if we wanted to
  make tab active it hid main tab that was really active — then we decided to build zen internet adapter just for zentral
  webpanels so it will apply styles on his own. since then some styles were applied pretty reliably." That is why §10.11's
  "it can never have run" could not be right: the adapter's own reason for existing is that the add-on path needed an
  active tab. The failure to explain is therefore **delivery on the current build**, not the feature's purpose.
- **Owner's decision:** option **1** — deep dive and make it work reliably, with 2 (leave as is) and 3 (delete) kept
  open. "at any moment we can notice poor performance or it having no chances in working better so then we will do 2 or
  3 and we have to be ready for it (track changes)". Every phase below therefore ends with a stop/go line.
- **The one candidate this tree cannot rule out, and it is testable:** if `ChromeUtils.registerWindowActor` is undefined
  on the owner's build, the video module is also dead and this WebIDL is not Zen's — in that case the page cannot be
  reached from chrome at all and option 2 or 3 is the honest answer. The probe answers it in one paste.
- **Performance budget (hard limits, so option 2 is a measurement and not a feeling):** one actor registration; no
  per-page timer; per page at most one `<style>` and 3 `MutationObserver`s while CSS is present; CSS built once per
  hostname+source revision and reused; no storage read on the bridge path (the CSS is always sent), and no observer
  writes to its own watched tree (§P3 finding `observer-writes-its-own-tree` is the shape to avoid).
- **Phases:** 12.1 probe + phase-0 evidence (this item) → 12.2 the actor (a self-contained module whose browser-side
  side is testable in node) → 12.3 the parent switches to it, the frame script stays until the owner's live check →
  12.4 owner live check on the four sites → 12.5 fold the frame script away (only after a clean live run).

#### 12.1 Probe and phase-0 record — [done, `cb00d97`]
- `tools/console/zen-css-probe.js` grew a `capabilities` block: `registerWindowActor` present?, `WindowGlobal.getActor`
  present?, and — the one that decides 12.2 — `typeof browsingContext.currentWindowGlobal.getActor("<a name that does
  not exist>")`: if asking for a missing actor returns `null` in the page's own process, a child actor can be attached
  to page documents on this build; if it throws, it cannot.
- The same probe writes the **phase-0 baseline** (`localStorage["zentral.zenCss"]`): per panel, whether the page has this
  mod's `<style>`, the add-on's `<style>`, their lengths, `<head>` children and the timestamp. Run once now; the table in
  `docs/zen-internet-panel-css.md` starts from it, and every later phase is compared against it instead of against memory.
- **The paste came back (2026-12-05, Zen 1.25b) and it contradicts the plan's premise.** `hasMM: true` and
  `loadFrameScript: "function"` on all three panel browsers; the add-on is `3.2.0`, active, has storage; the preference is
  `true`. The `getActor` line threw **`WindowGlobalParent.getActor`** — the parent global, which cannot host a child actor,
  so it answered a different question than the one asked. Stop/go 1 is re-answered as **not a stop**, `docs/zen-internet-panel-css.md`
  §0.1 records the paste verbatim, and **12.1b** (`tools/console/zen-css-bridge-steps.js`) is the next step: find the
  step where `ensureZenCssBridge()` actually stops. `docs/message-manager-measurement.md` is the correction record.

#### 12.2 The actor module, with its browser-side half testable in node — [done; the parent does not call it yet (12.3)]
- **Owner's stop/go 1 is still open** (the probe paste). So 12.2 is written to the branch-safe shape: the module exists,
  is registered by nobody, and the parent keeps exactly the frame-script path it had. A parent calling an unregistered
  actor would be a query into nothing, and `tests/zen-css-actor-contract.test.cjs` fails if one appears.
- **The contract came first (A1).** `docs/zen-internet-panel-css.md` §12.2 now states the three names the parent may
  send (`apply`, `clear`, `probe`), the `data` each carries, and the one ack every kind answers with — the six fields
  `record.onAck` validates today plus `sequence` and `url`, which is how a stale reply gets dropped. The test reads both
  sides and can fail: it is run against a synthetic good actor (passes) and five single-defect variants (each caught).
- **The module:** `extension/panels/styling/ZentralZenCssActor.sys.mjs`. Everything above the `JSWindowActorChild`
  subclass is plain functions over a document — `applyCss`, `clearCss`, `readState`, `ack`, `handle` — so node can run
  the real applying logic. It takes the style id the parent already looks for (`zentral-zen-internet-styles`), appends
  once after the add-on's sheet, leaves the page alone when the add-on already carries the same rules (`applied: true`,
  `skipped: "native"`, no second sheet), reports a detached sheet honestly, and answers an unknown kind rather than
  throwing. No timer, no storage, no frame-script API, no observer of its own — the three-observer ceiling is a
  *parent*-side budget and the module spends none of it.
- **Tests:** `tests/zen-css-actor.test.cjs` (11 passes — one sheet in `<head>` and an ack that describes it, a second
  apply is not a second sheet, ordering after the add-on's, native-dedup, clear leaves the add-on alone, probe never
  writes, unknown kind answered, empty payload clears, a page that replaced `<head>` is detected and re-applied, clear of
  nothing is a no-op); `tests/zen-css-actor-contract.test.cjs` (4 passes).
- **Rule change recorded:** `tests/zen-internet-panel-css.test.cjs` pinned `Status: phase 12.1 only` and "exactly one
  phase is done". Both are now the exact done/not-started list (12.1, 12.2 done; 12.3–12.5 not) — stricter, and written
  into the plan so the change is on the record rather than implied.
- **What is NOT done here:** 12.3 (the parent registers the actor and asks it first, frame script still there).
- **Stop/go 1 answered 2026-12-05: GO.** The owner's quiet run of `tools/console/zen-css-bridge-steps.js`, with
  Messenger, WhatsApp and one Arena panel open, reported for every one of the three panel browsers:
  `messageManager` present, `loadFrameScript` **a function**, `install` **no throw**, and — in the module's own record —
  `acknowledged: true`, `applied: true`, a matching window id, `lastReject: ""`, and a real expected CSS length per page
  (**466 / 5948 / 1782** characters). So the crossing works end to end on Zen 1.25b: install, the page's `:ready`, the
  `:ack` back to the parent, and CSS applied.
  - `aliveMessages: 0` in that run is **not** a failure: the pages were already loaded, and a frame script announces
    `:ready` on load, so a probe that installs it now has nothing to hear in 1.5 s. The module's `lastReadyAt` (recent,
    and 110 s before the last ack) is the evidence the announcement happens at all.
  - **The premise that started this plan is dead for 1.25b** (as the owner ruled): `messageManager` exists, so 12.3 is
    adoption work, not a workaround. The frame script path still gets the CSS applied today; the actor is what removes
    its cost, not what fixes a broken feature.

#### A3 The idle baseline, as a gate — [done]
- **Why it was needed:** §3 of the plan states hard limits ("1 actor registration, 0 page timers, ≤3 observers, 0
  storage reads on the bridge path, 1 CSS build per hostname+revision") and none of them was measured anywhere. A
  budget nobody can fail is a sentence, not a limit.
- **`tools/bench/zen-css-idle.cjs`** counts, per file in the delivery path: timers, observers, subtree watches, storage
  reads, and observers that write into the tree they watch (the P3 finding `observer-writes-its-own-tree`, matched on
  the same node, not on "a write happened nearby"). It slices the dead frame script out of its template literal and
  measures it separately, so the comparison "the actor spends none of what the frame script spends" has both numbers.
  `--check` exits 1 when the actor spends a timer, an observer, a storage read or a subtree watch, or when the module
  disappears — a missing module is a failure, not a zero.
- **Today's numbers:** parent `ZentralPanelStyles.uc.js` 5 timers (source reads, not per tick), 0 observers of its own
  (its observers live in the CSS string it builds); the frame script it embeds: **4 observers, 2 subtree watches, 1
  written-into tree** (slice :98 = file :186); actor: **0 / 0 / 0 / 0**. The parent's one "self-writing" hit is that
  same loop arriving through the string, which the bench says in its own words so the number is not read as a defect
  of the parent.
- **The live half is a paste, not a fabricated number:** `--emit` prints a read-only probe (no timer, no write) that
  asks the panel part the mod already publishes (`zenCssBrowserHealthy`, `zenCssEnabled`) for each panel browser and
  returns `manager: typeof browser.messageManager` next to it. That is the same question stop/go 1 asks, measured
  where the owner can see it.
- **Tests:** `tests/zen-css-idle-bench.test.cjs` (7 passes): counts are counts of code and not of prose, a planted
  writing observer is reported while a plain one is not, each budget breach fails the gate on a fixture tree, a missing
  actor fails it, the frame-script slice's line arithmetic is exact, the real tree still holds, and the emitted probe
  parses as JavaScript and contains no timer and no write.

#### A4 The two "dead" `library_resize` rows: the audit was wrong, not the prefs — [done]
- **What it looked like:** `docs/settings-audit.md` group B (schema row with no evidence of a read) held
  `…library_resize.minimum_content_width_px` and `…library_resize.animate_content`. Both are read today:
  `number(".minimum_content_width_px", 200, 0, 1000)` where `number(key)` does `getIntPref(PREF + key, …)`, and
  `getBoolPref(PREF + ".animate_content", false)`. `PREF` is each file's own literal.
- **The rule added (in `tools/audit-settings.cjs`), two shapes and no guessing:** a helper in the same file whose body
  reads `PREF + <its own parameter>`, called with a literal suffix; and a single statement that reads
  `get*Pref(PREFIX + "literal")`. A helper that does not concatenate its file's prefix is not evidence, and
  `PREFIX + "." + suffix` is not the key `PREFIX.` (that mistake put `…sidebar_startup_recalculate.` into the orphan
  list on the first run, which is why the rule checks what follows the literal).
- **Every number is accounted for, by diffing the tool against its previous commit:** read 277→280 (+`animate_content`,
  +`minimum_content_width_px`, +`library_resize.mode`, which the same literal rule now proves); B 2→0; B* 97→100 (the
  three proven rows are listed there with their file:line); orphans unchanged at 27; drift unchanged at 0. **No
  preference was removed, renamed or re-defaulted** — the fix is the reader.
- **Tests:** `tests/settings-audit-helper-reads.test.cjs` (4 passes) pins both real shapes on a fixture tree, pins the
  shape that must NOT match, and asserts the real tree has no B row and still declares both prefs.

#### A6 "Video holds two content processes while idle" — made falsifiable, not declared a bug — [done as a measurement]
- **The sentence, as it was written:** `docs/perf-probe-2026-12-02.md:49` — 4 content processes with Video on, 2 with it
  off, "not a complaint — an observation for the next audit". It never had an owner for the two extra processes, which
  is why it could not become a task: a task would have had to guess which element was theirs.
- **What the code says, now pinned by a test** (`tests/video-receiver-processes.test.cjs`, 5 passes): one creation site
  (`ZentralVideoRendering.js:298`), one marker class (`zentral-video-preview-player`), one removal
  (`disposePlayer` → `browser.remove()`), and `suspendHiddenReceiver()` (in `ZentralVideoSidebar.js`, re-exported
  through the preview) disposes the receiver whenever `video_preview.suspend_hidden_preview` is on — default **on**.
  The standalone bundle is a copy of the same code and does not have a second creation site.
- **So the question is sharp and the answer is binary:** with the card hidden and that preference on, is a receiver
  `<browser>` still in the tree? If yes → a disposal-path bug with a real failing test in `disposePlayer`. If no → the two
  extra processes belong to something else and this row closes. **The owner's paste decides, not a guess.**
- **The paste:** `tools/console/video-receiver-processes.js` — walks every `<browser>` in the window, asks each frame
  loader for the process it is in (`remoteTabId`), reports `distinctProcesses`, `receiversInTree`, the receiver rows and
  what the module thinks it holds. Read-only: no element created, no attribute written, no timer, no preference; a
  missing API is reported as unavailable rather than guessed. Run once with the card open, once hidden — the same
  two-row shape as the original probe, so the tables are comparable.
- **`docs/perf-probe-2026-12-02.md`** now says exactly this in place of "belongs in a video audit", so the next reader
  does not have to re-derive it.

#### A7 Docs hygiene: the audit stopped being true in two places — [done]
- **`docs/frame-script-audit.md` §B** described the bridge as "inert, with no second mechanism, and no line saying
  so". Two of those three clauses are now false and the third is false for the tree: the flag in §D gates the path
  before `:672`, and `ZentralZenCssActor.sys.mjs` is a second mechanism (written, tested in node, **not wired**). §B now
  says exactly that, names the file, and says nothing about a panel being styled — because none is.
- **§D's prediction corrected on the record, not quietly:** it named three places the flag "would be read"
  (`ZentralVideoTransport.js`, `ZentralPanelStyles.uc.js`, and the video module's data: URI construction). It is read in
  **two**; the third builds two startup strings and touches no browser, so gating it would remove nothing. The two-reader
  shape is what `tests/frame-script-gate.test.cjs` asserts, so the section now says which prediction was wrong instead
  of editing it away.
- **§E** was three questions with "nothing changes before you answer". Both decisions are now in it (option 1; flag now,
  deletion later), and the one genuinely open item is the §12.1 probe paste.
- **§10.11's pointer** stopped at "waiting on the owner". It now says the owner answered (option 1), points at §12 and
  the plan document, and keeps the probe paste as the only open item.

#### A8 The owner's list, reduced by the questions that were never his — [done]
- **`docs/owner-questions-answered.md`** answers seven from the tree: **Q1** (which paste was which — neither is stored, so
  the assignment stays as assumed and nothing depends on it), **Q3** (nothing in this tree writes
  `sidebar-keep-hover.duration` or the edge offset — only reads them — so 450/250 is his profile or Zen's default, and no
  fix should "restore" it), **Q5** (the idle cost was `widgets`, so "after a while" is not needed to explain it), **Q6**
  (every probe records its own tab/panel/video load, so the number is in that run's report), **Q7** (on the record in
  §7b), **Q8** (the `LIGHT_TARGETS` list names every Arc/Transparent-Zen pref the Light profile may touch, with the type
  each mod stores it as), **Q10** (settled in §7b/§2.2).
- **Two stay open and block nothing** — **Q2** (is the monitor 180 Hz) and **Q4** (a second monitor): hardware facts
  nothing in this tree can observe. They are listed as open on purpose; calling them answered would be the small
  overstatement this project keeps removing.
- **Six stay his, untouched:** Q9 (mini player/mpv), Q11 (priority), Q12 (what core functionality keeps), Q13 (may Boost
  write other mods' prefs), Q14 (game profile transparency), Q15 (zen-notes ideas) — plus the new Q16–Q19.
- **§8 in the TODO** now carries the same labels inline, so a reader who starts there does not have to consult two files.

### Sequence and halt count
§10 is complete. All ten are done: 10.1 `82b7440`, 10.2 `f7d7e82`, 10.3 `f6a7156`, 10.4 `9668d22`, 10.5 `6e5ada9`,
10.6 `c0b8a5d`, 10.7 `93da0a8`+`fd8c511`, 10.8 `e707cb7`, 10.9 `dbf5506` (audit only), 10.10 `7afcbf9`.

§11 was added on 2026-12-02 and is run after §10.

## 13. The A-list, in the owner's order (after §10, §11 and §12)

Owner's instruction (2026-12-02): *"D seems like decisions that unlock awesome features / Give me those questions then
complete D items then do A items in order until you finish them in 9+h."* D1 is done (`9eb823f`); D2 is the four
questions above (Q16–Q19); D3 was already answered on the record (§7b, Q9/Q11/Q12–Q15). The rest is this list, in order.

**Status: A1–A8 are done.** Two of them end in a measurement only the owner can take, and both are one paste: the §12.1
probe (`tools/console/zen-css-probe.js`, decides whether phase 12.3 can start) and the receiver-process probe
(`tools/console/video-receiver-processes.js`, closes the two-content-process observation). Nothing in A1–A8 changes a
shipped behaviour except the two preferences that are new and default to today's behaviour (`post_frame_script_paths`)
or to the safe side (`suspend_hidden_preview` was already default-on).

| # | what | why it is here | stop/go |
| :-- | :-- | :-- | :-- |
| A1 | the **actor contract test**, written first, against the shape §12.2 must produce | §12.2's actor is a browser-side module; the contract is what the parent and the tests both read. Writing it first is what makes A2 a fix and not a rewrite | **done** — `tests/zen-css-actor-contract.test.cjs` (4 passes), contract in the plan §12.2 |
| A2 | the actor module itself, with its browser-side half testable in node | this is §12.2; it is the only mechanism that can reach a panel page on a build with no message manager | **done as a module** — `tests/zen-css-actor.test.cjs` (11 passes); the parent does not call it (12.3 waits on the probe) |
| A3 | `tools/bench/zen-css-idle.cjs` — the idle-cost baseline | §12's budget can only be enforced against a number; "no per-page timer, ≤3 observers" is a claim until it is measured | **done** — `tests/zen-css-idle-bench.test.cjs` (7 passes); the live half is `--emit` |
| A4 | the two dead `library_resize` rows | §P3/settings-audit `unknownDead`: `…minimum_content_width_px` and `…animate_content` are read through a runtime-built key, so the audit's leaf scan cannot see the read. The fix is the **audit tool's recognition rule**, not a pref removal | **done** — B is 0, `tests/settings-audit-helper-reads.test.cjs` (4 passes); no preference removed |
| A5 | `docs/settings-audit.md` refresh | the counts in it are a contract for `tests/settings-audit.test.cjs`; it must be regenerated after A4 changes the rule | **done** — regenerated (B 2→0, B* 97→100) |
| A6 | "Video holds two content processes while idle" | an observation with no owner run behind it. Either it becomes a task with a failing test, or it is closed with the reason written down | **done** — one-receiver/marker/disposal facts pinned (`tests/video-receiver-processes.test.cjs`, 5 passes) + the read-only paste `tools/console/video-receiver-processes.js`; the observation itself closes on the owner's two runs |
| A7 | docs hygiene — `docs/frame-script-audit.md` §B, the §10.11 pointer | §B still describes the bridge as inert with no flag; D1 changed that. §10.11's pointer must lead to §12, not stop at the report | **done** — §B and §E corrected, §D's "three places" prediction recorded as corrected (it is two); §10.11 now points at §12 |
| A8 | pre-answer the owner-independent §8 questions | every §8 question whose answer does not need the owner gets answered from the tree, so his list shrinks to the ones only he can answer | **done** — `docs/owner-questions-answered.md`: seven answered (Q1, Q3, Q5, Q6, Q7, Q8, Q10), Q2/Q4 open as hardware that blocks nothing, Q9/Q11/Q12–Q15 left alone |

## 14. INVESTIGATIONS the 2026-12-05 feature-cost run demands (next, in this order)

Owner's rule (2026-12-05): *"if anything ever in any performance report like that looks weird add investigation into the
TODO list as next item after completing current task."* The run is stored verbatim in
`docs/perf-feature-cost-2026-12-05.md`; each row below names its number and the test that will settle it. Nothing here
changes a preference: every item is diagnosis first.

| # | what the report says | the question | how it is answered |
| :-- | :-- | :-- | :-- |
| **14.1** | `panel-enhancements` **off**: 152 / 174 / 172 % of a core, main thread 43–86 %, a 4388 ms late timer, 863–1226 mutations per 12 s, `browser` at 190–203 % | suspend is supposed to *remove* work. The per-kind list is identical in all three passes (`@data-active` 128–172, `@data-loaded` 126–168, `@data-tab-loaded` 126–168, `@class` 114–158, `@bgalazka-tab-panel-launcher` 114–152), which is a **repeating write loop** with names. | red-first test: with the row suspended, count writes of those five attributes on a 100 ms grid and name the writer. Prime suspect: `ZentralCornerPanels.uc.js:976-978` writes `data-loaded`/`data-tabLoaded`/`data-active` **without comparing first**, and `syncCornerTiles` is re-requested from many places (`ZentralPanels.uc.js:1073, 2458, 3303-3305, 3351, 3492, 3828`). Second: `panel-enhancements` has no suspend hook, so its rAF `syncControls` keeps running while "off" |
| **14.2** | `boost` **off**, pass 2: **109.9 %** of a core and a **3128 ms** late timer, with **0 mutations**; the other two `boost` rows are 21.4 and 13.8 % with ≤594 ms | a core spent with no DOM work, in only one of three passes — either a real periodic job that a median hides, or a transient that must not be averaged | the probe now marks rows whose passes disagree (§14.6). Then: same row, three more passes, with the per-process list kept — if `browser` is the spender with no mutations, it is main-thread JS, and the same 100 ms-grid writer test as 14.1 applies |
| **14.3** | `video` **off**: 305–328 ms max frame and 3 frames over 50 ms in passes 2 and 3, **5.6 ms and 0** in pass 1 | three rows of one configuration split 3/0 by a ~300 ms stall. Is it the suspend/resume transition itself, or a job `video` leaves behind? | separate the transition from the window: a row that starts its clock *after* one settle interval on each side, compared with today's. If the stall survives, `ZentralVideoPreview`'s idle timers are the candidates |
| **14.4** | `panels` row: 6.5 / 4.9 / 5.1 % against an 8.5 % baseline, i.e. the cheapest row in the report | `panels` is always-on and runs the panel maintenance poll; it cannot be *cheaper than the baseline* unless the switch did something the report does not show — or the row is a second baseline | decide once, from one source, whether the row was measured with `panels` suspended (the `applied.suspended: []` block alone does not answer it — see 14.5) |
| **14.5** | `applied.suspended` is `[]` on the `panels`, `panel-enhancements` and `boost` rows, while `state while measured: suspended` says otherwise | two blocks, two answers. A reader believes the cheaper one | the probe now prints which block means what. If they ever disagree about the same row, the row is **refused**, not reported |
| **14.6** | `panel-enhancements` rows overran their 12 s window (12.1 s and 16.1 s) | the wait is a `setTimeout`, so a saturated row stretches its own measurement window and changes what is averaged | **done** — `probe-feature-cost.js` flags `[OVERRAN …]`, and `[IMPOSSIBLE …]` / `[its own passes disagree …]` on the cost list; `tests/feature-probe-snippet.test.cjs` (20 passes) replays it |
| **14.7** | baseline row 1: 21 % of a core, 155 mutations/s; the same row later: 6.2 %, 7.7/s | the first row after a paste measures page load and probe start-up. `settleMs` covers the switch, not the paste | drop or mark the first row as warm-up, and say so in the header |
| **14.8** | `rss` row: 45 mutations/s against 4.7 baseline (`@value` 72, `@bgalazka-fc-layers` 60, `@bgalazka-folder-colors` 54, `@zsg-group` 48, agenda days 18 each), for ~0 CPU | why is a *suspended* feature writing 45 attributes a second, and is it writing the same values? | same writer test as 14.1; if the values are unchanged, the fix is the comparison, not the feature |

**§14 verification neighbor (fake-only):** the idle-probe rate test assumed wall-clock callbacks always finished within
one second. A `/tmp` delayed-callback replay reproduced its `0 !== 3` rate assertion; that is a plausible cause of the
suite-only failure, but the old suite output did not retain enough detail to prove it was the same occurrence. The test
now drives a controlled 0.6-second clock despite a deliberately late callback and asserts exactly 3.3/s for both event
rates and summary rows. Restoring wall-clock measurement under that delay reproduces the named failure. Other idle probe
checks remain. This is test reliability, not evidence about live Zen performance.

**§14.7 first-baseline label, fake-only:** the first measured baseline is flagged `POSSIBLE WARM-UP`, and the report
header says it remains in the summary and should be compared with later baselines. No measurement is discarded; no
feature-only run claims a nonexistent baseline. The fake probe replay checks the warning, exactly one flagged row, both
baseline rows in the summary and the no-baseline neighbor. This is not evidence of an actual Zen startup effect.

**§14.7 neighboring probe defect, fake-only:** setting `baseline: false` made the report's missing-baseline median
throw after the features were restored. The real probe now treats the absent baseline as an empty sample and omits the
cost comparison instead of inventing savings; `feature-probe-no-baseline` also checks restoration and report generation.
No real Zen result is claimed. The separate first-baseline warm-up label remains open.

**What is already fixed from this run (14.6, `dcde743`+):** a row that cannot serve its own wait is flagged with its
overrun; a "saving" larger than the whole baseline is printed as `IMPOSSIBLE` instead of as good news; a row whose own
passes disagree by more than the baseline spread is marked as noise; and the report says which of its two "suspended"
blocks is authoritative.

**14.1/14.8 step 1 is written: `tools/console/tile-sync-probe.js`** (one paste, 10 s, read-only, `tests/tile-sync-probe.test.cjs`
replays it, 7 passes). It wraps `requestTileSync`/`syncCornerTiles` on the panel context, attributes every call to its JS
stack, counts writes of the five attributes the run named — including writes of the value the attribute already had —
restores both doors, and ends with one of three verdicts: the writes followed the calls (fix is the comparison at
`ZentralCornerPanels.uc.js:976-978`), the door was called but not rewritten (cost is inside the sync body), or no door was
called at all (the writes come from a path that does not go through them, and the next step is a stack from inside the
sync). Run it in the same window state as the feature probe, with `panel-enhancements` suspended the way the probe does it.

**14.1 step 2 is done, from the tree rather than a guess: the code at `:976-978` did write without comparing, and the
comparison is now in place** (`tests/corner-tiles-noop-writes.test.cjs`, 4 passes — it lifts the real `syncCornerTiles`
with balanced braces, calls it twice over one unchanged fixture, and counts `dataset` writes: before the fix the second
pass wrote all three attributes again, 3 per tile per pass; after it, a no-op pass writes none). One `summary` object
holds the three values and a three-name loop writes only what differs, so the write itself is unchanged in meaning. This
does **not** close 14.1: the run counted ~114–172 writes per 12 s of `@data-active`/`@data-loaded`/`@data-tab-loaded`,
and only the panel's own paste can say whether those writes go through this function (verdict 1) or through something else
(verdict 3). If they do, this fix removes nearly all of them; if they do not, the fix is still correct and the 152/174/172 %
has another owner. 14.8 (`@value`, `@bgalazka-fc-layers`, `@bgalazka-folder-colors`, `@zsg-group`) is a different writer
and is untouched by this.

**14.1 step 3 — the owner's probe answered, and the answer was not the tile path.** The paste
(`tools/console/tile-sync-probe.js`, `panel-enhancements` suspended, 10 s) reported **0 door calls** — `requestTileSync`
and `syncCornerTiles` were never entered, so `ZentralCornerPanels.uc.js` was not the writer in that window — and **21
writes of `data-active`, every one of them the value the attribute already had, all on one target:
`21× zen-app-dual-view-btn @data-active`**. `@data-loaded`, `@data-tab-loaded`, `@class` and
`@bgalazka-tab-panel-launcher` were **0** in that state, so this run's cost was one button and nothing else.

The writer was `ensurePillDualViewButton()` (`ZentralPanels.uc.js:1633-1634`): it reads the pref and calls
`setAttribute("data-active", …)` on every call, and it is called from the top of `syncPanelPushState()`, which drags,
resizes, opens, pref changes and the panel's own hooks all call. Its sibling eleven lines below, `syncPanelPushState`,
already compares with `setAttrIfChanged` — so the unguarded copy was the anomaly, not the design.
**Fixed** (`:1633-1640` now compares first; `tests/zen-pill-dual-view-write.test.cjs`, 4 passes: 21 calls write once, a
real change still writes, the pref is still read on every call, and it fails red against the old line with
"21 syncs wrote data-active 21 times").

**What this means for the earlier step-2 fix:** the tile comparison (`ZentralCornerPanels.uc.js:969-986`) is still correct
— it removes 3 writes per tile per pass that the probe *would* have counted had a tile sync been called — but it was not
the source of this run's 21 writes, and saying so is the difference between a fix and a story. 14.1 stays open on one
thing only: **who calls this 2.1 times a second in a resting window.** The writes are now free, so the next measurement
that matters is 14.2/14.4 (if those numbers stay high, the caller's stack is the next probe, not another attribute).

**14.8 is the same shape, one attribute set over.** The owner's tile-sync paste also reported `@data-loaded`,
`@data-tab-loaded`, `@class` and `@bgalazka-tab-panel-launcher` at **0** in that window, so the 45 writes/s of `@value`,
`@bgalazka-fc-layers`, `@bgalazka-folder-colors` and `@zsg-group` were **not** reproduced with panels closed. Those four
names belong to the sidebar/folder/group CSS, and the `rss` row is a *different* window state. Step 1 for 14.8 is
therefore not another guess: the same probe, run once more **with the sidebar expanded and a folder and an RSS card
visible** (the state the `rss` row was measured in), which is one paste and no code. Until then nothing in the tree
claims to have fixed 14.8, and this entry says so rather than counting the 14.1 fix twice.

**Order note:** 14.1 and 14.8 share one writer test (attributes written without a comparison); 14.2–14.3 need more
passes of the same probe; 14.4–14.5 is a single decision about one source of truth; 14.7 is a line in the header.

**2026-12-06, superseded in part by §16:** the next run of the same probe confirmed this section's central suspicion and
then made it precise. The suspended `panel-enhancements` and `boost` rows are still **IMPOSSIBLE** (138.5 % and 134.5 % of
a core under a switch that only destroys a scope, with `applied.suspended: []`), and `video` off is still *more* expensive
than the baseline, so 14.5's rule stands: those rows are refused, not averaged. What the new run adds is **names**: the
work that survives suspension is `option` (432/12 s), `@title` (769), `@class` and `@bgalazka-tab-panel-launcher` (456
each), `@bgalazka-fc-layers` (252) and `@bgalazka-folder-colors` (228). 14.1's own probe answered "not the tile path" for
that window, but 16.4 shows the tile path *is* unguarded for class and attribute writes and dispatches its wake-up event
every pass, so 14.1 reopens on the event, not on `dataset`. See §16.1–§16.6 for the writers, in fix order.

---

## 15. OFf-chrome plan: the spike first, then small safe steps (owner asked it here, 2026-12-05)

**Full plan: `docs/PLAN_SEPARATION.md`** (saved verbatim from the owner's paste, 497 lines, 30 tasks). This section is
the queue entry: what runs, in which order, and what it must not overtake.

**Why here and not at the end** (owner's instruction: *"somewhere in the middle after we fix bugs and do things that it
will not affect and before items it will break 100%"*):

| it goes after | because |
| :-- | :-- |
| the console-paste fix and the fullscreen CPU report (both above this line) | those are bugs in a shipped path; this plan measures, it does not repair |
| §14.1–14.8's writer probes | the plan's T-W3 would re-run the same feature-cost probe, on code §14 is about to change; running T-W3 first would measure a tree that is about to move |
| VQ (§VQ, done to VQ-2.9b) | the plan's T0.2 re-verifies symbols in the video module, so it wants VQ settled, not half-moved |

| it goes before | because it would break it |
| :-- | :-- |
| **T-Q3** (lazy pseudo-tabs) | rewrites `addManagedPseudoTab`'s tab creation: any Notes work that assumes `discardBrowser` parking has to come after it |
| **T-K5–K9** (worker facade + one function each) | edits the calendar's call sites, which §C1 (dead language route) and the ICS/agenda work sit in |
| **T-W4/W5** (stopwatch, weather, date writers) | rewrites every write in `paintFace` and the two neighbours; any widget appearance task queued behind this plan would conflict |
| **T-H1/H2** (hosted page) | the only lane here that changes how a panel gets its content — nothing else may be in flight when it lands |

**Order inside the plan** (its own order, unchanged): Lane 0 (T0.1–T0.3, orientation, no code) → Lane S (T-S1…S11,
snippets and one report, **stop and ask the owner after S11**) → Lane W (T-W1, W2 audits, then W3 measure; W4/W5 code
only when the owner picks gaps) → Lane Q (Q0–Q2 read-only now, Q3/Q4 need the owner's "go") → Lane K and Lane H only
after their gates pass and the owner says "go".

**Rules that bind every task in it** (from the plan's own Task protocol, not negotiable): never edit
`ZentralNotes.uc.js`, `ZentralNotes.css`, `*.standalone.uc.js`, `loader/standalone/*`, `zentral/upstream/*` or any
`standalone.lock.json` except where a task names it; a new test must be shown failing first; the verify chain
(`build-standalone --keep-version`, `--check`, `build-z-map --check`, `tests-baseline`, `check-settings-consistency`)
after any change outside `docs/` and `tools/console/`; no polling, no `setInterval`; probes print counts and ids,
never URLs, titles or note text.

**Status: not started.** First task when this section becomes current: **T0.1** (baseline into
`docs/hosted-spike-report.md`), then T0.2/T0.3, then T-S1. Nothing in `docs/PLAN_SEPARATION.md` has been executed yet —
this entry exists so the plan is in the queue, not so it can be skipped.

---

## 16. The 2026-12-06 audit + feature probe: what the tree confirms, and the order it is fixed in

Owner pasted two things on 2026-12-06 and asked for both to become investigations: an external **bug audit** (claims
`L1–L6`, `G1/G3`, `B1–B8`, `S1`) and a **27-row × 3-pass feature probe**. His own rule for the batch: the audit *"might be
misleading"*. So every row below was checked against the tree first. A claim the tree does not support is marked
**refused**, with the reason, so it cannot come back as a task; a claim the tree does support names the exact line that
writes, and the test that will count the writes.

**The probe's own shape, before any row:** ~30 % of one core at rest, 13.6 % main thread, **~126 mutations/s**, and every
single row — including rows whose feature was *suspended* — reports `@class`, `@bgalazka-tab-panel-launcher`,
`@bgalazka-fc-layers` and `@bgalazka-folder-colors`. A mutation count that does not move when a feature is taken away is
not that feature's cost. It is a **repeat-write loop** that outlives suspension, which is why this section is ordered by
*write count*, not by the probe's percentage columns.

| # | the number | what the tree says (verified, not guessed) | fix / next step | red-first test |
| :-- | :-- | :-- | :-- | :-- |
| **16.1** | `option` **432** writes / 12 s in `#zs-video-preview-renderer` (36/s, the largest single count) | real. Two writers, both unconditional: `ZentralVideoSidebar.js:1548` `refreshSettingList()` → `renderOptions()` (`:828`) builds a fresh `DocumentFragment` and `replaceChildren`s the list on **every** call, and `ZentralVideoRendering.js:145` `refreshRendererOptions()` assigns `hidden`/`disabled`/`title` on each of the 8 options plus `picker.value`/`picker.title`, `discoveryPicker.value`, `discoveryHelp.hidden`, `-availability` textContent, `sourceCapabilities.title` — with no comparison anywhere | a list is only rebuilt when what it shows changes (key+label signature), and every property write compares first | `tests/video-settings-noop-writes.test.cjs` — the real `refreshRendererOptions()` and the real `renderOptions()` loaded from source, twice, unchanged: the second pass must write **0** and rebuild **0** |
| **16.2** | `-active-mode`, `-method-help`, `-selected-mode-only` **85 each** | real. The paint `finally` block (`ZentralVideoRendering.js:1172-1181`) calls `deps.refreshPlaybackStatus()` on every pass, and `refreshMethodStatus()` at most every 500 ms; both assign `textContent`/`title`/`checked`/`disabled` and `previewModeNotice.style` unconditionally. A 500 ms gate over a ~10 Hz loop still admits ~10 full rewrites of a multi-line status string per second | same before-write comparison; the gate is a second line of defence, not the fix | extend 16.1's test file with a `refreshPlaybackStatus` pass (it lives in `ZentralVideoSidebar.js:1477`) |
| **16.3** | `@title` **769** (the largest attribute count) | real, and it is 16.1/16.2 again: `option.title` per option per pass, `picker.title`, `methodHelp`/`active-mode` text, `tile.title` (already guarded at `ZentralCornerPanels.uc.js:956`). No separate writer found | closes with 16.1 + 16.2; if the next probe still shows a large `@title` count, the remaining candidate is `sourceCapabilities.title` in `refreshRendererOptions` (now compared) and the settings shell | 16.1's test asserts **every** property it touches |
| **16.4** | `@class` **456** and `@bgalazka-tab-panel-launcher` **456**, in every row | **partly refuted, and the probe's own floor explains it.** `syncCornerTiles()` does write both unguarded — `iconHost?.classList.add("bgalazka-panel-icon-host")` (`ZentralCornerPanels.uc.js:909`) and `tab.setAttribute("bgalazka-tab-panel-launcher","true")` / `removeAttribute` (`:910-912`) — and it dispatches `zentral-essential-tiles-changed` on every pass (`:990-992`), which `ZentralPanels.uc.js:3807` answers with `retryPanelTask`. But it cannot be *the* 456: that number is identical in every row including the suspended ones, and it is 456/3 passes = 152 per row = **126/s**, which is the probe's own reported mutation rate — i.e. 456 is the total of *all* writes in a 12 s row, and `@class`/`@bgalazka-tab-panel-launcher` are simply the two busiest names in it. Second correction: `@class` is not a classList write at all — `El.prototype.setAttribute` (`tests/helpers/fake-dom.cjs:124`) has `if (k === "class") this.className = v`, so the probe's `@class` bucket is every `className =` assignment in the window, and `classList.add` on an unchanged token does not mutate at all | guard the two writes anyway (they are wrong on their own terms), and make the event conditional on an actual change so a no-op sync stops waking the panel task; **do not** expect this to move the 456 by itself | `tests/corner-tiles-noop-writes.test.cjs` extended: a second pass over one unchanged fixture writes **no** class token and **no** attribute, and dispatches **no** event; plus a false assertion on `classList` write counts, which the harness shows is the wrong unit |
| **16.5** | `@bgalazka-fc-layers` **252**, `@bgalazka-folder-colors` **228**, `@zsg-group`/`@value` (the same family as 14.8) | **localised from the tree, and fixed** (see the paragraph after the table): `paintFolder()` in `ZentralColorfulFolders.uc.js` wrote `folder.setAttribute(MARK, "true")`, `setAttribute(LAYERS_ATTR, layers)` and every `style.setProperty(...)` without comparing, and it runs on **every** `paintAll()` pass — which a `MutationObserver` over the whole chrome subtree (`childList, subtree, attributes`) schedules, i.e. by the very writes it makes. `@zsg-group`/`@value` are the groups/z-order family and stay with 14.8 until a probe names them | compare before every write: the two attributes and each custom property (these are `--bgalazka-fc-*`, stored as a raw token stream, so the string that went in is the string that comes back) | `tests/folder-paint-noop-writes.test.cjs` — the real `paintFolder` + `rememberAndSet`, twice over one unchanged folder: the second pass must write **0** |
| **16.6** | `panel-enhancements` off = **138.5 %** of a core / 9 frames > 50 ms / 3464 ms late timer; `boost` off = **134.5 %** / 10 frames / 4403 ms; `video` off = **44.9 %** vs 30 % | **refused as performance data.** Suspending a feature cannot spend 1.35 cores *more* than baseline. `runtime.suspend()` (`loader/ZentralRuntime.js:1309`) only destroys a feature's scope; `panel-enhancements` and `boost` have **no suspend hook** — the row's `state while measured: suspended` is a label on work that never stopped (the same contradiction as §14.5) | not a perf task: the row needs a suspend hook (or must be reported as impossible). Kept open under §14.1/§14.5; the probe already prints `[IMPOSSIBLE …]` for these rows | `tests/feature-probe-snippet.test.cjs` already replays the flagging |
| **16.7** | Notes pseudo-tab → panel reveal (**the owner's one real adjustment**: *"if notes is in panel and panel is active and open but hidden, clicking on note/reminder pseudo-tab should reveal it"*) | real, and the reason is one early return: `routePseudoTab()` closes the transient tab and calls `openReminderNote(...)` → `showNotes("")`; `showNotes` (`ZentralNotes.uc.js:39045`) returns the existing host **immediately** when `host.isOpen()`, so `openFromNow`'s `panelsHidden()` → `ensurePanelShown()` (the code that already exists for the shortcut path) is never reached. A sheet folded inside an autohidden panel is still `isOpen()` | reveal first, then route: when the panel is hidden and a sheet is already open in it, ask for the reveal (`zentral-notes-request-reveal`, already listened for) before returning the host | `tests/notes-hidden-panel-reveal.test.cjs`: with `bgalazka-hover-panel-hidden` set and a sheet open in the panel bar, a pseudo-tab activation must dispatch exactly one reveal request and end with the panel visible |
| **16.8** | audit `G1`: the queue card can sit mostly outside the window (only a 60 px bar sliver is guaranteed) | **done — see the paragraph after the table**; it was **confirmed by arithmetic on the real code**, and it is the right-hand and bottom edges. `queueBigBounds` (`ZentralVideoPreview.uc.js:5397`) clamps `x` to `xMax = innerWidth - bar.left - minVisibleBar` (`:5414`), i.e. it keeps a **60 px run of the grip bar** on screen, not the card: at `innerWidth 1280`, `w 960`, `x = 1207` — the card spans 1207…2167, so 887 px of it (the whole picture and toolbar) is outside, with 73 px and the bar visible. Vertically `yMax = innerHeight - min(h, max(QUEUE_BIG_KEEP_Y, bar.height + margin))` (`:5418`) keeps 40 px, so the head and card top are what survive. The left and top edges are safe (`xMin` puts the bar's left end at the margin). The owner's original complaint — *"drag area on embedded big pic can get stuck outside of window"* — was fixed for the bar and not for the card | clamp the **card body** to a usable minimum (`min(w, 240) × min(h, 180)`), not the bar run; the bar rule stays as an extra invariant, checked after | `tests/big-view-placement.test.cjs` gains a case: `queueBigBounds` must return a rect whose intersection with the viewport is at least 240×180 for every corner drag, and the existing bar-run assertions must still pass |
| **16.9** | audit `L1/L2/L3/L5/L6` (layout-driven drag, shadow repaint, per-frame queue resize, timers during drag, unfiltered capture `scroll`) and `B1/B2/B3/B5/B6/B8` | **`B8` is done; the rest stay refused as unverified.** `B4` is false in the tree, `B8` was the one true item: a stylesheet rule for `.zvp-queue-back` (a control VQ-3b.3 replaced with the single `⛶`, whose title becomes "Back to sidebar") and `tools/console/live-check.js` querying `.zvp-tools > summary` / `.zvp-tools-grid`, markup VQ-6.15 removed by owner request — a probe on a dead selector answers "skip" forever, which reads as "nothing to check" | a `zvp-*` class in the video stylesheet or the probe that nothing in the module builds must be either deleted or listed with a reason; the rule is mechanical so the next one is caught the same way | `tests/video-stale-selectors.test.cjs` — every `.zvp-*` selector in the stylesheet and in `live-check.js` must be reachable from the video module (comments ignored, an explicit "built elsewhere" list) | the `L*`/`B1-B6` measurements only, after a profile (an unmeasured drag rewrite is how a working drag breaks) | | none for the `L*` rows until a probe names a line |

**16.4 is done (this run), and it is the one row where the probe was partly wrong.** Two things were measured before
anything was changed. First, `@class` is not a class-list write: a `MutationObserver` in the chrome document reports
`className = …` and `classList.add(token)` **not at all**, while its shadow roots (`shadowRoot.attachShadow` panes such as
the groups sheet) do report both as `@class`. So `@class` in the probe's table is the shadow-root panes plus any real
`setAttribute("class", …)` — never a `classList` call in the chrome path. `tests/class-attribute-vs-classlist.test.cjs`
(3 passes) pins that mechanism so nobody has to re-derive it. Second, 456 over 12 s at three passes is 126 a second,
which is the probe's own reported mutation rate: `@class` and `@bgalazka-tab-panel-launcher` were the two busiest names
in a bucket that counts *everything*, not two writers with 456 writes each.

The real defect is still real and is now fixed: `syncCornerTiles()` called `classList.add("bgalazka-panel-icon-host")`,
`setAttribute("bgalazka-tab-panel-launcher", "true")` (and its `removeAttribute`), `classList.toggle("bgalazka-tab-icon-panel")`
and `dispatchEvent(new CustomEvent("zentral-essential-tiles-changed"))` on **every pass**, whether or not the value or the
state differed — and that event is what makes `ZentralPanels.uc.js:3807` schedule `retryPanelTask("startup-panel")`. All
five now compare first, and the event fires only when the pass actually wrote something. `tests/corner-tiles-noop-writes.test.cjs`
is 7 passes: the two new assertions are red against the old module ("the attribute is read before it is written"), the
event test counts one announcement across two identical passes, and the pre-existing three stay green.

**16.1 + 16.2 are done (this run).** `refreshRendererOptions()` (`ZentralVideoRendering.js:145`) and the two status
functions (`ZentralVideoSidebar.js` `refreshMethodStatus` / `refreshPlaybackStatus`) now compare before every write
(`setText`/`setProp`), and `renderOptions()` (`:828`) only rebuilds the source list when the key+label signature it would
show has changed — a scan returns fresh objects for the same media, which is why the list was rebuilt 36 times a second.
`tests/video-settings-noop-writes.test.cjs` (5 passes) drives both real modules through the module loader over a
fixture that counts every property assignment and every `replaceChildren`; red against the old code with the exact 47
writes the probe was measuring, green now, and a genuine change (one mode becoming unavailable) still lands as two
writes plus one summary. **One extra writer fell out of it (16.3):** `refreshRendererOptions()` wrote
`sourceCapabilities.title = "Available: …"` and then called `refreshPlaybackStatus()`, which wrote the status text into
the *same* property on the same pass. Two different values for one attribute per pass is the single largest `@title`
source the probe could see, and the probe's own `@title` count could never have settled. The available-mode list is
already the `-availability` block in full, so the dead write is gone and the status is the only writer.

**16.7 is done (this run).** `showNotes()` (`ZentralNotes.uc.js:39057`) returned an already-open host immediately, so a
pseudo-tab click that landed on a sheet folded inside an autohidden panel never reached `openFromNow()`'s
`ensurePanelShown()` — the reveal the shortcut has used since S6 W5 simply was not on that path. The reveal is now asked
for before the early return, and only when a host is hidden; a closed sheet still takes the normal path (which reveals on
its way in), and a panel that does not answer leaves the sheet where it is instead of building a second one.
`tests/notes-bars.test.cjs` gained the case and is 33 passes — red against the old source with *"exactly one reveal
request for one request: []"* — with three sub-cases: a visible panel is not asked to reveal itself, a hidden one is
revealed by exactly one request, and an unanswering panel changes nothing (no second sheet).

**16.8 is done (this run).** The table's arithmetic was exact: `tests/big-view-placement.test.cjs` gained the card's
own visible minimum and reported **73 px on screen horizontally** for a 900 px card at a viewport edge — the audit's
number, from the real `queueBigBounds`. The bound is now the *tightest of two* rules on every edge: the bar run
(unchanged, still the extra invariant it was written as) and a card minimum of `min(w, 240) x min(h, 180)`. One extra
edge fell out of running the real function over every extreme rather than only the audit's example: `xMin` was
`margin - bar.left`, which let a card NARROWER than the bar's left inset sit 9 px off the left edge (151 px of a 160 px
card, the left frame outside). `xMin` is now `max(margin - bar.left, margin)`, which is the stricter of the two for any
card that fits. `tests/big-view-paths.test.cjs` asserts both halves of the bound by source shape, so the bar rule cannot
be quietly dropped when someone rewrites the card minimum — it went red mid-change exactly that way.

**16.9's `B8` is done (this run); the `L*` rows stay refused.** The audit row bundled eight claims; seven of them need a
live profile and the numbers they would explain are the ones 16.1–16.5 already explain, so they stay unverified rather
than guessed at. `B8` ("dead `.zvp-queue-back`/`.zvp-tools`") was true, and the two halves are worth separating because
only one of them was harmless:

- `#zentral-video-watch-queue .zvp-queue-back` styled a control the card stopped building when VQ-3b.3 made the `⛶` the
  one way in and out (its title becomes "Back to sidebar"). Harmless, but it is a rule nobody can see fail.
- `tools/console/live-check.js` asked for `#zentral-video-preview .zvp-tools > summary` and skipped on `.zvp-tools-grid`
  — markup VQ-6.15 removed by the owner's own request. That is the worse half: the probe's answer was permanently
  `{skip:"Video tools not mounted"}`, and a skip reads like "nothing to check" instead of "this check is dead". It now
  checks the card's real summary (`details > summary`, translated) and the sources/details exception uses a real class.

`tests/video-stale-selectors.test.cjs` (3 passes) makes the rule mechanical for the whole module: every `.zvp-*` class
named in the video stylesheet must be built by the card, a controller, or the tab-play bridge (an explicit three-entry
"built elsewhere" list), and every `.zvp-*` query in `live-check.js` must resolve to something that exists. Comments are
ignored, because several deliberately name removed classes to record why they went — the first run of the test flagged
its own documentation, which is the correct behaviour for a test and the wrong way to read a comment.

**16.5 is done (this run), and it needed no profile after all.** The row asked for "one probe run with the sidebar
expanded, naming the writer". The writer is visible without one, because the loop is written down in the same file:
`paintFolder(folder)` runs on every `paintAll()`, and `paintAll()` is scheduled by a `MutationObserver` on the chrome
root (`childList, subtree, attributes`, filtered to five attributes), by `TabOpen`/`TabClose`/`TabAttrModified`/
`aftercustomization`, by three preference branches and four more times after startup. Nothing in that pass compared:
`folder.setAttribute(MARK, "true")`, `folder.setAttribute(LAYERS_ATTR, layers)` and each `style.setProperty` landed
unconditionally, so every scheduled pass re-wrote the same attributes and re-entered the observer that scheduled it —
which is exactly the "~126 mutations/s, unchanged when a feature is suspended" the section opens with.

The measurement: **4 writes per folder per no-op pass** (two custom properties, `@bgalazka-folder-colors`, and
`@bgalazka-fc-layers`), now **0**. Two details are worth keeping: the comparison must be against the live DOM value,
never a cached "painted" flag (a theme change must still repaint — asserted), and it must be the *value*, because a
plain `getPropertyPriority()` lookup that answers `""` makes every pass look like a change. These are **custom**
properties, which the CSSOM stores as a raw token stream and returns verbatim; an ordinary property such as `color`
would come back normalised, and comparing that string would rewrite it forever — the comment in `rememberAndSet` says so
where the next person will read it. `tests/folder-paint-noop-writes.test.cjs` is **5 passes**, red against the old
module with the four writes named in the failure.

**Rows refused outright:**

- **`S1`** (blank `about:blank#zn-…` tab selected, content blanked, whole-screen blink). The owner's own correction: clicking a
  Notes pseudo-tab switches **immediately**, and the blink *"appears randomly, not after clicking a tab"*. The routing code
  already hands the selection straight back (`leavePlaceholder`, `ZentralNotes.uc.js:37499`), and there is a test for the
  press/selection/release order (`tests/notes-agenda-click.test.cjs`). Building a click interception for this would be a
  fix for a symptom the owner does not have. The random blink is an **event-driven** candidate (Boost/Game-Mode parking,
  a fullscreen toggle, a top-layer entry) and is tracked in §16.9, not here.
- **`panel-enhancements` / `boost` / `video` percentages** — see 16.6. They are arithmetic on a switch that did not switch.

**Order inside this section:** 16.1 (largest count, two files, one test) → 16.4 (same shape, second writer) → 16.2/16.3
(the paint loop) → 16.7 (the owner's functional ask) → 16.8 → 16.5/16.9 (probe first). Nothing here changes a preference.

### 16.10 Autoplay on a queue turns the video MUTED (owner report, 2026-12-06) — DONE

**The owner's words:** *"autoplay kinda works on playlist videos but, it turns video in muted state, that is an issue."*

**The mechanism is in the tree, and it is one branch, not a mystery.** When the queue moves to the next entry by itself
— the end-of-video path (`ZentralVideoPreview.uc.js:~6406`), the failed-entry advance (`maybeSkipFailed`, `:7285`), or
any `playWatch(index + 1)` — the new player is opened by `openWatch()`. Its `play()` carries **no user activation**
(a timer fired it), so the platform refuses an audible play. The actor answers that refusal in
`additional/video/content/ZentralVideoActor.sys.mjs:1369-1373`:

```js
case "toggle":
  if (!media.paused) { media.pause(); break; }
  media.play().catch(() => { media.muted = true; media.play().catch(() => {}); });
```

The muted retry is the *right* answer to a policy refusal for a button press — the video must start, and the card then
offers ⛔/speaker to unmute, which is the flow `:6240` and `:6686` were built around. It is the **wrong** answer for an
automatic advance: nothing was asked for, the picture starts silently, and the owner has no reason to look for a speaker
button — they never pressed anything. The queue also knows the difference, because `playWatch` is the one place an
advance goes through: a deliberate click and an automatic advance share it, and only the latter needs to carry the
previous item's mute state forward (or to be refused rather than played silently).

**What must be decided before code** (no guessing, and no new preference unless the owner asks): whether an automatic
advance should (a) start audible and, if the platform refuses, **stop and say so** instead of playing a silent picture,
(b) start muted but **unmute itself as soon as a real gesture arrives** (the first click/keypress anywhere in the card),
or (c) keep today's behaviour and make the mute state loud on screen (the card already says it; the owner did not see
it). The `muted` flag is already reported back to the card (`ZentralVideoPreview.uc.js:6440-6442`), so (b) and (c) need
no actor change at all.

**Test that will settle it:** `tests/video-autoplay-audio.test.cjs` — drive the real `sendTransport`/`queueControl`
seam with `paused:true, muted:true` arriving right after an automatic advance, and assert which of the three outcomes
the chosen branch produces; plus a guard that a *deliberate* press on a muted entry is never silently unmuted (the
reverse bug, and the one the actor comment warns about).

**Why it goes here and not into VQ-1.20:** VQ-1.20 is provider *error* classification; this is a policy interaction
with the queue's own advance. It is a video bug in a shipped path, so it runs before 16.8/16.5/16.9.

**16.10 is done (this run), with option (b)** — the owner's second run of this row left no decision to ask for, and (b)
is the only branch that neither refuses to play nor leaves a silent picture unannounced: (a) stops a queue the owner was
watching, and (c) is a message the owner already reported not seeing. **The actor is untouched** — the muted retry is
correct for a press — and so is the preference list. What changed is that the queue now states *which* starts were its
own: both automatic advances (end of video at `:6539`, failed entry at `:7456`) go through a one-line
`queueAdvanceTo()`, and `playWatch()` marks the entry only when that advance opened it. A queue-owned start that arrives
`muted && playing` arms **one** capture pair (`pointerdown`, `keydown`) on the card; the first of either sends
`queueControl('unmute')` — the same door the speaker button uses — and both listeners come off. A deliberate press
marks nothing, so a mute the owner chose stays chosen (the row's reverse bug), and `unloadWatch()` drops the pair so no
listener outlives its entry. Nothing polls and nothing is scheduled: the gesture *is* the trigger.

Two things this row's own wording got wrong, both found by writing the test first: the mute state is not what the poll
assigns to `watchState` (that assignment is one line old when the arm would run, and `paused` has not been written yet —
the arm reads this poll's `media`), and `tests/video-skip-failed.test.cjs` had to lift the real `queueAdvanceTo()`
because a skip that does not reach `playWatch` is a skip that does nothing. `tests/video-autoplay-audio.test.cjs` is
**6 passes**, red against the old source (`found "// 16.10 (owner:"`), and the baseline is **469/469**.

### 16.11 The big embedded video is only visible while the Zen sidebar is visible (owner report, 2026-12-06) — DONE

**The owner's words:** *"big video embeded is only visible when zen sidebar is visible"*.

**The mechanism is a mount rule, not a CSS accident.** The card the queue grows into is created by
`ZentralVideoSidebar.js:182` `mount()`: it looks for the first **visible** anchor among
`zen-media-controls-toolbar`, `zen-sidebar-bottom-buttons`, `tabbrowser-tabs`, `vertical-tabs` — where "visible"
means no ancestor with `display:none` (`:185-201`) — and if none is found it sets
`diagnostics.anchor = "No visible Zen sidebar anchor found"` and returns **without mounting** (`:202-205`). The card
itself is placed with `controls.after(deps.box)` (`:663`), i.e. *inside the sidebar's own subtree*, and
`playWatch()` puts the queue section right after it (`ZentralVideoPreview.uc.js:7380` `box.after(watchCard)`).

So the big view is a child of the sidebar: when the sidebar is collapsed, it is not just unmounted — the enlarged card
(`data-enlarged`, the queue's `data-big-unplaced`/`[data-enlarged]` geometry, the top-layer promotion in
`queueTopLayer` at `:6095`) still lives under that parent and inherits its clipping and its `display:none`.
VQ-3b.1 already learned half of this ("the big card must not wear the chrome's state") and answered it with the
**top layer**; the top layer fixes `opacity`/`filter`/`transform`/`overflow`, but it does not fix a parent that is
itself `display:none` — a top-layer element whose ancestor is not rendered is still not rendered.

**What must be decided before code:** either (a) the enlarged card is re-parented to `document.documentElement` while
it is big and moved back on the way down (it already has a top-layer promotion, so this is the same idea done
completely), or (b) `mount()` keeps a fallback anchor that exists when the sidebar is collapsed (the tabbox wrapper)
— which changes where the *small* card lives too, so it is the bigger of the two. (a) is the smaller change and matches
VQ-3b.1's own conclusion.

**Test that will settle it:** extend `tests/big-view-paths.test.cjs` (or `video-big-view-top-layer.test.cjs`) with a
fixture whose anchor has `display:none` on an ancestor: the enlarged card must be reachable (parent is the document
root, or a visible anchor), and the small card must still be refused when there is genuinely no sidebar. Red today:
`mount()` returns early and `deps.box.parentNode` stays null.

**16.11 is done (this run), and the decision was (a).** The card is adopted by a host that is a direct child of `<html>`
while it is big, and put back where it came from on the way down. Three things made it safe rather than a rewrite:
`adoptNode()`/`appendChild` moves the **node** (no clone), so the embedded `<browser>`, its own document, the lease, the
`MutationObserver` and every listener stay on the same objects — the module's own rule that it never reparents the
*browser* still holds, the CARD travels and the browser travels inside it; the host is `display:contents`, so it adds no
containing block, clip or flex parent for the fixed card to inherit; and the return remembers the parent and the next
sibling and falls back to the sidebar anchor if the sidebar was rebuilt while the card was away, so the small card is
never stranded.

**The trap worth writing down:** the first version skipped adoption when the card "was a popover", testing the
`popover` ATTRIBUTE. `queueTopLayer()` deliberately sets that attribute even when `showPopover` is missing or throws
(the attribute alone places an element in Zen), so the attribute means *asked*, not *rendered* — and the guard
therefore skipped the adoption in exactly the build that needs it. The test caught the card still parented to
`zentral-video-preview`; the guard now reads `:popover-open`, and the file asserts both directions (an actually-open
popover is not moved; a bare attribute still is). `tests/video-big-view-top-layer.test.cjs` is **7 passes** with a real
parent/child DOM whose `visible()` walks the ancestor chain (`display:none` on `#navigator-toolbox` — the owner's state),
and it is red against the old source with `queueBigAdopt is not defined`.

---

### 16.12 The big embedded video in fullscreen is very laggy (owner report, 2026-12-06)

**The owner's words:** *"big video embeded in fullscreen is verry verry laggy"*.

**Related, and not the same as the report at the top of this file.** That one measured a **doubling of CPU** in the
*single preview's* fullscreen (the `f` key inside the embed, two decode paths alive in audio-only). This one is the
**queue's big card** going fullscreen — `ZentralVideoEnlarge.js:196-227` sets `window.fullScreen = true` and
`data-enlarged-fullscreen` on the card, and the queue's own `queueFullscreenFrom()`/Escape order share that state
machine (VQ-6.16). A laggy *picture* at fullscreen size, rather than a CPU number, points at the resize path instead:
the queue stage re-sizes the `<browser>` and the picture is fitted by **zooming the child document**
(`clearQueueBoxSize`/the zoom comment at `:7440`), which re-lays-out the provider's player at every size change; and
the paint/settle observers (`pictureObserver`, the `data-window-resizing` guard) fire on every transition frame.

**This must be measured, not guessed** — VQ-3b.4's probe (`2026-06-06.5`, `tools/console/fullscreen-cost.js`) is
exactly the instrument, and its report names the live `<browser>` count, the clone size and the CPU in three phases.
The queue's big card needs the same three phases with the **queue** fullscreen, and the frames-over-50 ms column the
feature probe already collects.

**Test that will settle it:** no code until the probe names the phase. If the CPU is in the parent document, the
candidate is per-frame resize work in the stage; if it is in the content process, it is the provider's own player
being zoomed (and the answer is to stop re-fitting during the transition rather than to change the picture).

**16.12 is partly done (this run): the honest half, with the probe half still open.** Two reflows on the way into
fullscreen were provable from the tree without a profile, and both are gone:

1. `queueBigClampNow()` ran on every native resize, including the one that entering fullscreen causes — re-reading the
   card's layout and writing the four `--zvp-big-*` custom properties that size the `<browser>`, for a card whose
   fullscreen rule is `100vw/100vh ... !important` and which has already dropped `data-big-moved`. There is nothing to
   correct there (the placement is kept in `_zvpFsPlacement` and restored on exit), so every one of those writes was a
   reflow of the picture mid-transition. The pass now stands down while `data-enlarged-fullscreen` is set and resumes on
   the way out.
2. `ZentralVideoEnlarge`'s `sizemodechange` listener answered the *queue card's* fullscreen as if it were the clone's:
   it set `data-window-resizing` and, 160 ms later, called `apply()` — which sizes the clone's own box and asks
   `onLayout()` for a capture pass — for a surface that was not on screen (and may not exist). It now asks
   `queueOwnsThisSwitch()`, read from the two cards' own attributes rather than a new dependency that could drift.

**Still open, and it needs the instrument, not another guess:** whether the remaining lag is the parent document or the
provider's player being re-fitted at fullscreen size. `tools/console/fullscreen-cost.js` is the probe; its three phases
must be run with the QUEUE card (not the clone) entering fullscreen, and the answer decides between "stop re-fitting
during the transition" (content process) and "the stage's per-frame resize work" (parent). The row is not marked done
on the strength of two removals.

---

### 16.13 There is no button to leave the embedded big picture's fullscreen (owner report, 2026-12-06) — DONE

**The owner's words:** *"cant exit the embeded full screen big picture with a button have to click esc key"*.

**And the tree says why, in two lines that do not meet.** The queue's fullscreen control is created once, by
`mountQueueBigGrips()` (`ZentralVideoPreview.uc.js:5885-5898`): a `⛶` button inside `.zvp-queue-bigscale`, whose click
calls `queueFullscreen(!queueFullscreenFrom())`. The fullscreen rule then hides the furniture:

```css
#zentral-video-watch-queue[data-enlarged-fullscreen] :is(.zvp-queue-grip, .zvp-queue-mover) { display: none !important; }
```

That selector names the grips and the mover, not `.zvp-queue-bigscale` — so the ⛶ is not hidden by the rule. It **is**
covered: in fullscreen the card is `inset:0; width:100vw; height:100vh` and the stage takes `flex: 1 1 auto`, so the
picture occupies the whole window and the small toolbar row the ⛶ lives in is either pushed out of the flex column or
sits under the picture. The button that would leave fullscreen is the first thing fullscreen makes unreachable — the
exact complaint.

**The fix is small and does not need a decision:** a fullscreen surface must keep one visible, always-on-top exit
control that is not part of the flex flow that the picture consumes. The card already has the pattern (`queueTopLayer`
puts it above everything); this is the same idea for a single button. It also has to survive the pointer-capture/drag
machinery (`queueBigDrag`) and must not re-enter fullscreen when pressed twice.

**Test that will settle it:** `tests/video-queue-fullscreen.test.cjs` already exists — extend it to assert that in the
fullscreen state the exit control is (a) present, (b) not inside a subtree the fullscreen rule hides, and (c) its click
calls the same `queueFullscreen(false)` door the Escape key uses (one path, not two).

**16.13 is done (this run).** The diagnosis held with one correction worth writing down: the ⛶ is not *hidden* in
fullscreen — the rule hides only `.zvp-queue-grip`/`.zvp-queue-mover` — it is **covered**, because the stage is
`flex: 1 1 auto` inside a `100vh` card and `.zvp-queue-bigscale` is positioned over the picture's top-right corner. So
the fix is not "unhide a button", it is "put the exit control somewhere fullscreen cannot reach": the card head, a
sibling of the stage (`order: 0`, so the picture's flex growth cannot cover it), and the fullscreen rule now keeps that
head on screen as a quiet 6 px overlay line with one 22 px `⤡` at full strength — not hover-only, which would restate
the complaint. `queueExitFullscreen()` is the click, i.e. the identical door Escape uses, so there is still one exit
path; a new `syncQueueFullscreenState()` reads `queueFullscreenFrom()` (no local flag), writes only on change (§16.1's
rule), and is driven from **one** place — `queueFullscreen()`, the function every door (⛶, `f`, Escape, the head
button, leaving the big view) ends up in, refreshed only when the call actually changed the state. The first cut wired
it at each call site instead, and `tests/big-view-paths.test.cjs` caught it as a 766-character gap between
`event.key === "Escape"` and `setQueueBig(false)` against a 700-character bound (the untouched file measures 722, so 44
extra characters was all it took to hide a working Escape behind a red test). Wiring it once inside the state machine
means that bound did not have to move at all.
`tests/video-queue-fullscreen.test.cjs` is **9 passes** (the 8 that were there plus the new case) and red against the
old source with *"the exit control is built into the head"*. One existing assertion did its job mid-change: the
"leaving the big view leaves fullscreen first" order check failed when the new sync call was first inlined onto the same
line as `queueExitFullscreen()`, because it anchors on the literal one-line `if (!big) { … }` — the call moved to its
own line, so the order is unchanged and the assertion passes again without being loosened.

---

### 16.14 Poor performance with the embedded big picture on screen (owner report, 2026-12-06)

**The owner's words:** *"poor performence when embeded big picture is on screen"*, and then, separately,
*"other sloppy ai performence issues"*.

**Not merged with 16.12 or with the CPU report at the top of this file, because they measure different states.** 16.12
is the big picture **in fullscreen**; the report at the top is the single preview's `f` in **audio only**; this is the
big picture just **being on screen**, at its normal size.

**What the tree already says about that state, and what is still unmeasured.** The big card is an embedded `<browser>`
inside the chrome document, so every frame it paints is composited under whatever the panel/sidebar/pill CSS does to
its ancestors (VQ-3b.1's whole reason for the top-layer promotion). Three concrete per-frame candidates are visible
without a probe: the stage re-sizes the `<browser>` and fits the picture by **zooming the child document** rather than
by cropping; `pictureObserver` (a `ResizeObserver`, `ZentralVideoSidebar.js:243-250`) re-arms a 100 ms settle timer on
every delivery; and the preview's paint loop keeps its own `updatePaintTimer` running while the queue owns the slot
unless it is explicitly suspended. Which of those pays is a measurement, not a reading.

**"Sloppy AI performance issues" is recorded as a report, not as a task with an invented cause.** The honest reading is
that several of the entries above share one shape — a writer that does not compare, a timer that keeps running while
its surface is hidden, a fullscreen state with two owners — and each of 16.1, 16.2, 16.4, 16.11, 16.12, 16.13 and 16.14
is one instance of that shape. The deliverable for this row is a **checklist applied to the video module**: every
`setAttribute`/`className`/`textContent` in the big-card path compared before write; every `setInterval`/`setTimeout`
chain either tied to a surface that is on screen or explicitly suspended; every fullscreen/elevated state with exactly
one owner. Runs after 16.13, and its own probe is the feature-cost one already in `tools/console/`.

**16.14, checklist item 1 is applied (this run); the row stays open on the measurement.** The row's own words are that
"several of the entries above share one shape — a writer that does not compare, a timer that keeps running while its
surface is hidden, a fullscreen state with two owners". The first item of the checklist is now *applied* to the card's
one paint function rather than listed: `watchControls()` runs on **every poll of the embed's clock**, i.e. continuously
while the big picture is on screen, and six of its writes replaced a text node with the same string on every one of
those ticks (`posterTitle`, `posterMeta`, `position`, `titleEl`, `label`, `toggle`), plus the poster's `tabindex` set and
removed as a pair each time for a value that only changes with `ready`. `textContent =` is not free even when the string
is identical: the node is destroyed and recreated. All seven now go through a comparing helper (`setText`, new, beside
the existing `setIfChanged`/`setFlag`) — the rest of the function already compared, which is what made these an
oversight rather than a design.

`tests/video-card-noop-writes.test.cjs` is **4 passes** and is the checklist made mechanical: it fails if any
`textContent =` or direct `setAttribute` in `watchControls` is not compared on its line or the one above it (with an
explicit allow-list for the helpers that *are* the comparison), so the next writer added in that function has to compare
too. Red against the old source with the six unguarded writes named.

**Still open for this row:** items 2 and 3 of the checklist (timers tied to an on-screen surface; elevated state with one
owner) and the measurement. Item 2's two known candidates are `pictureObserver`'s 100 ms settle re-arm on every
delivery (`ZentralVideoSidebar.js:236-250`) and the preview's paint timer while the queue owns the slot; item 3's known
case was closed by 16.13/16.12, and the audit is what is left. Neither is guessed at here — the row asked for the probe,
and `tools/console/probe-feature-cost.js` is the one that answers it.
