# PLAN — Video queue: Big dead space, sidebar chat scroll/limits, chat text scale

Audience: a smaller coding AI working in the Zentral repo (commit `955e5ec` or newer).
Written by the advanced model after reading the code AND looking at two owner screenshots (the coding AI cannot see them, so
their content is transcribed in section 1). Nothing here was run in Zen. Every statement is tagged:

- **[CODE]** read directly in the source at the cited place (line numbers are approximate, re-find by name).
- **[SHOT]** read from an owner screenshot.
- **[HYP]** hypothesis. Verify before building on it.

Read first: `AGENTS.md` (verify chain, "A fix may not stop a neighbour", "No silent catches on move paths", `moveBefore` rule),
`docs/video-chat-surface-contract.md` (chat ownership, privacy, no script injection, URL gate), `TODO.md` working contract.
The owner explicitly asks for this video work, so it overrides "Video is frozen" for the tasks named here only.

---

## 0. How to work through this plan

1. Save this file as `work/video-chat-layout-plan.md`. Add the rows from section 8 to `TODO.md` (READY, in the order below),
   run `node tools/check-todo.cjs`.
2. One task = one commit. Order: **T0 → T1 → T2 → T3 → T4**. T5 is optional proposals (separate rows, do not start unasked).
3. Per task: failing test first → fix → re-introduce the defect in a `/tmp` copy and show the test fails with a message that
   names the defect (AGENTS.md "Prove the fix, then prove the test") → full verify chain.
4. Source edits only in `additional/video/ZentralVideoPreview.uc.js` and `.css` (never `*.standalone.uc.js`, it is generated).
   Change the build id in `additional/video/build.json`, then `node tools/sync-video-build.cjs`. No version bump
   (`--keep-version`).
5. Finished tasks move to **WAIT** with a 30-second owner check (section 7). Only the owner marks DONE.
6. Do **not**: reparent a live `<browser>` without `moveBefore` + `preserveAcrossMoves`; loosen the chat URL gate; inject
   scripts or styles into provider pages; touch the managed video lease from chat code; silently unmute; add `catch (_) {}`
   inside `queueBig*`, `setQueueBig`, `queueTopLayer`, `playWatch`, `unloadWatch` (use `watchFailed(label, error)`).

---

## 1. What the owner sees (screenshots transcribed) and what the code says

### Screenshot 1 — Big window, not fullscreen, Twitch live, chat open [SHOT]
Firefox devtools picks `div.zvp-queue-stage`, size **297 × 479.5**, "Grid Container", "Flex Item".
The visible picture is only about 297 × 167 (16:9) at the top of that box. Below it is ~310 px of empty stage, then seek bar,
button row, "Na żywo", playlist line, filter box, and a small chat (about 190 px: "Stream Chat" header, one pinned message,
one chat line, input box). The owner's words: video leaves a massive area below that could be used by chat/playlist controls.

Cause [CODE]:
- `ZentralVideoPreview.css` ~1473: `[data-enlarged][data-big-moved] .zvp-queue-stage { flex: 1 1 auto; max-height: none; aspect-ratio: auto; min-height: 80px; }`
  → the stage takes **all** leftover height, but the picture inside is 16:9 (`[data-enlarged] browser { aspect-ratio: 16/9 !important }` ~1479,
  and the Twitch-live fit rule ~1708 sizes the browser to `min(100cqw, 100cqh*16/9)`). Height beyond `width*9/16` is dead.
- Chat in `below`/`compact` layout gets a fixed `height: min(220px, 36%)` (~1700), so the surplus never reaches the chat or playlist.
- `applyQueueBigRect()` (~6063) writes `--zvp-big-stage-h` (`rect.h - 74`) but **no CSS reads it** (grep: only the JS writes/restores it) [CODE]. Dead variable, and `74` is an unexplained constant.
- In `side` layout (~1693) the grid is `minmax(0,1fr) minmax(220px,300px)`: when the window is wide, the video is limited by height
  and the **horizontal** surplus is again dead (pillarbox), while the chat column is capped at 300 px.

### Screenshot 2 — sidebar, chat open [SHOT]
Sidebar content top→bottom: tab list, widgets (date, weather, clock, memory "Boost"), then the queue card
`section#zentral-video-watch-queue`, devtools size **167 × 560**, below it the sidebar bottom buttons (~1415 of 1439 px viewport).
Inside the card: title "AwizoTV 3/3", tiny video (~140×80), seek bar, controls, "Na żywo", chat. Chat is cut off at the bottom
(message input not visible, "Slow Mode" half visible). The owner reports the **whole card** gets a scrollbar, so the video scrolls away.

Cause [CODE]:
- `ZentralVideoPreview.css` ~1297: `#zentral-video-watch-queue { max-height: min(72vh, 560px); overflow: hidden; }`. At 1440p `72vh` is ~1000, so the **560 px cap** wins. The screenshot is exactly 560.
- ~1688: chat slot height `clamp(220px, 34vh, 420px)` → ~420 px at this viewport. Arithmetic (assumed: head ~30, stage ~94, controls+playlist ~170): 294 + 420 = ~714 > 560. The two numbers contradict each other on every monitor taller than ~900 px; the surplus is clipped.
- ~1691: `[data-chat-layout="sidebar"]:not([data-enlarged]) { overflow-y: auto }` makes the **entire card** the scroller. `tests/video-chat-layout.test.cjs` line ~11 pins this behaviour ("scrolls to the chat instead of clipping") — that rule is **changed by this plan** (owner request); update the assertion and quote this plan in the commit message.
- The chat browser is a window-level popover positioned over `.zvp-chat-slot` and clipped with `clip-path`. The clip walk in
  `queueChatSync()` (~7340) starts at `card.parentElement` and uses the **card's** rect [CODE]: a scroller *inside* the card (needed for T2) is not honoured today.

### Widgets mod coupling [CODE]
- `additional/widgets/ZentralWidgets.uc.js` `computeWidgetArea()` (~973) subtracts `otherChromeHeight` (every other child of the sidebar host, measured with `outerVerticalSize`) from the sidebar height. The tray's own height is **never an input** (comment at ~980: this is what prevents a loop).
- `videoPlayerHeight` only looks at `#zentral-video-preview` (`VIDEO_PLAYER_ID`). The queue card is `#zentral-video-watch-queue`, inserted with `box.after(watchCard)` (`playWatch`, ~9409), so it is counted as "other chrome" **if** it is a child of the same host [HYP — T0 verifies].
- `syncVideoResizeTarget()` (~3264) ResizeObserves the host and `#zentral-video-preview` only. When the queue card grows (chat opens, playlist expands) the host size may not change, so the widgets may not re-measure until something else fires [HYP].
- **Loop rule** (must hold after every change here): *the queue card's height may depend only on the viewport, the sidebar width and constants. Never on the widget tray, never on "free space measured below/above it", never `flex-grow` inside the sidebar column.* Then: card → widgets area → tray height, and the tray does not feed back into the card. No cycle.

### Chat scale [CODE]
- `queueOpenChat()` (~7430) sets `browser.browsingContext.fullZoom = 0.7` once, for every mode (sidebar, Big, fullscreen). It is never updated on a mode change, and `queueBigZoom` (the owner's −/Fit/+ for Big) does not touch the chat.
- At 0.7 a 13 px Twitch chat line renders at ~9 px. On a 27" 1440p monitor that is the owner's complaint.
- Fullscreen chat column is `min(30vw, 360px)` (~1703).

### Extra defects noticed (fix inside the tasks below, not as separate work)
- E1 Dead `--zvp-big-stage-h` (see above).
- E2 Clip walk ignores scrollers between slot and card (T2.3).
- E3 `window.addEventListener('scroll', chat.reposition, true)` (~7500) is unfiltered: **any** scroll in the chrome (tab list, notes, menus) triggers a forced layout sync with a 64-step `getComputedStyle` walk (T4).
- E4 Chat zoom is set once and ignores mode changes (T3).
- E5 Widgets do not observe the queue card (T2.5).

## 1b. MEASURED DATA (headless Chromium + the repo's real CSS) — supersedes guesses above

Method: `layout-harness/` (shipped with this plan) rebuilds the queue card DOM with the real class names, loads
`ZentralVideoPreview.css` unchanged, and measures boxes. Tag **[MEAS]**. It is Chromium, not Gecko, and the dummy control heights
are estimates; T0 replaces them with owner numbers. The baseline reproduces your screenshots, which is why I trust it:

| Case (baseline = today's CSS) | Screenshot | Harness |
|---|---|---|
| Big 1182×894, chat open (side) — chat slot | 300 × 585.7 | **300 × 583** |
| same — video picture | ~490 tall | **488** (stage 583: ~95 px dead under it) |
| Big 297×960 narrow — stage box / picture | 479 / ~167 | **425 / 161** (264 px dead) |
| Sidebar 167 wide, 1439 px viewport — card | 560 | **560**, stage 86, slot 420, scrollHeight 586 > 558 → card scrollbar |

New facts from the second owner screenshot (Big, wide, chat open): the chat slot is exactly the height of **grid row 2 only** (the stage row);
the seek bar, buttons and playlist sit in rows 3+ of column 1 and the chat never extends beside them. So "chat only as tall as the video" is
`grid-column:2; grid-row:2` in the `side` rule (~1698), not a sizing bug.

Other baseline numbers [MEAS]: Big 1600×700 side, chat open: stage 1286×389, picture 691 wide → **595 px dead sideways**, chat only 300 wide.
Big 1182×894, chat closed: stage 1172×603, nothing uses the area beside/below.

### What the candidate CSS achieved [MEAS] (prototype in `layout-harness/extra.css`)
| Case | Result |
|---|---|
| **A** side, chat open, 1182×894 | picture 868×488, playlist grows to 247 px under it, **chat 300×837 = full height** |
| A side, chat open, 1000×750 | picture 686×386, playlist 206, chat 300×693 full height |
| A side, chat open, 1600×700 / 1920×1000 | works, but with a 150 px controls reserve the seek row shrank to 13 px and the playlist to 83 → **reserve must be ≥ 200** (below) |
| **B** side, chat closed, 1600×700 | picture 1152×648, controls+playlist column 434×~700 on the right (was dead) |
| **below**, chat open, 297×960 | picture 287×161, controls, chat **483 tall** (was 220, with 264 dead) |
| below, chat open, 600×1000 | picture 590×332, chat 353 tall |
| below, chat closed, 1182×894 | picture 1172×652, playlist 108 |
| **Sidebar**, 1439 px viewport, new cap + body scroller | card **863 px**, no overflow, chat slot **480**, no scrollbar anywhere |
| Sidebar, 900 px viewport | card 560, body scrolls, picture pinned; chat 342 — but seek row squeezed to 10 px (see gotcha G2) |

### Gotchas found by measuring (put these in the code comments)
- **G1** A new wrapper element must carry `order: 2` in the Big/below flex column. Without it the wrapper (order 0) sorted **above the stage (order 1)** and the controls rendered above the picture.
- **G2** In a flex column that overflows, `seek row`, `buttons`, `label` shrink first (13 px, 10 px). Give them `flex: 0 0 auto` inside the scroller/aux column; only the playlist (`details`) and chat slot may shrink.
- **G3** Chat-closed `side` needs a different arrangement from chat-open `side` (B vs A above). Selectors: A = `[data-big-aux="side"][data-chat-layout]`, B = `[data-big-aux="side"]:not([data-chat-layout])`.
- **G4** Reserve for controls under the picture is ~200 px (seek 24 + buttons 40 + label 22 + playlist summary/min + gaps), not 74/150.

## 1c. LIVE ZEN MEASUREMENTS (owner's probe, 2560×1440, DPR 1) — these override the harness where they differ  **[LIVE]**

| Mode | Live numbers | What they prove |
|---|---|---|
| Sidebar | card `[2388,827.4,167,560]`, stage 141×79.3, slot `[…,1025.6,141,420]`, toolbox bottom 1440, card bottom 1387.4, `overflow-y:auto`, `max-height:560px` | cap 560 confirmed. Slot bottom = 1445.6 > card bottom 1387.4 → **58 px of chat is cut off**. Stage is 141 wide, not 153: the card scrollbar eats ~12 px, so removing it also enlarges the picture. 827 px of sidebar lie above the card. |
| Sidebar chain | card and `div#zentral-sidebar-widgets` have the same parent (`same-parent=yes`, both under `toolbar>hbox>toolbox#navigator-toolbox`) | the widgets mod counts the queue card as "other chrome" (hypothesis confirmed). Widgets re-measure only if the host or `#zentral-video-preview` resizes → T2.5 stands. |
| Big narrow | layout=**compact** (not `below`), card 316×1325, stage 306×908.5, video 306×172.1, **dead-stage 736 px**, chat slot 306×220, details 48.6 tall | issue 1 confirmed in numbers. **Correction to my earlier text: `compact` is the narrow case and must get the below-style arrangement** (the `w<440` branch of `queueChatLayout`). Only a really tiny window (`h<360`) should keep today's fallback. |
| Big wide | layout=side, card 1693×439, stage 1379×264, video 470×264, chat 300×264, **dead-stage-x 909 px**, details squeezed to 30.8 px | pillarbox confirmed; also shows the window is *short*, so variant A (controls under the picture) would shrink the picture to 332×187 [MEAS]. A third arrangement is needed (C below). |
| Fullscreen | card 2560×1440, stage 2192×1416, video 2192×1233, chat 360×1416, zoom 0.7/text 1 | 183 px letterbox is inherent (picture is width-limited by the 360 px chat column). Chat is only 14 % of the screen at this resolution. |
| All | `zoom-text=1` is **readable** | the `textZoom` property exists in this Zen build. That it can be **set** and that Twitch/YouTube react is still unproven (T3.0). |

`dock-rect=unknown`: the dock is `display: contents`, so it has no box. Probe fix for T0: report the rects of `.zvp-queue-seek-row`, `.zvp-queue-controls`, `.zvp-queue-details` instead.
`dead-stage` is `unknown` in sidebar/fullscreen because the stage is not grid-fitted there; fine.

Consequences already folded into the tasks below: compact → below-style (T1), new variant C for short wide windows (T1), sidebar text zoom must be modest because the chat is only 141–153 px = ~200–218 CSS px wide at 0.7 (T3), the cap must be an **owner trade-off** against the 827 px the tabs and widgets currently use (T2.1).

---

## 2. T0 — Read-only measurement first (no behaviour change)

Goal: replace [HYP] with numbers before changing layout. Extend `tests/console/video-chat-layout-probe.js` (sanitized, read-only,
copies the result to the clipboard; follow its existing style and `console-clipboard-prelude` test). Add only numbers/ids/modes, never URLs, titles or chat text.

Fields to add:
1. `parentChain`: ids/localNames of the queue card's ancestors up to `navigator-toolbox` (max 8), and the same for the widgets tray (find it with `[data-zw-video-avoiding]`). Answers: are card and tray siblings in one host?
2. Sizes `[x,y,w,h]` of: card, `.zvp-queue-stage`, the stage's `<browser>`, `.zvp-chat-slot`, `.zvp-chat-surface` (host), the dock content, the details list. Computed `max-height`, `overflow-y`, `display` of the card.
3. `deadStage = stage.height − browser.height` and `deadStageX = stage.width − browser.width` (Big only).
4. Sidebar: card top, card bottom, host bottom (`navigator-toolbox` rect), `window.innerHeight`, `devicePixelRatio`.
5. Chat browser `browsingContext.fullZoom` and `textZoom` (if the property exists; report `unsupported` otherwise).
6. A one-line "which rule produced the cap": `getComputedStyle(card).maxHeight` string.

Test: `tests/video-chat-layout-probe.test.cjs` extended (fake DOM) so a missing element yields `unknown`, never a throw.
Owner action: paste the snippet in the Browser Console in (a) sidebar with chat open, (b) Big narrow/tall with chat, (c) Big wide with chat, (d) fullscreen with chat; paste the four results back. **Do not proceed to T2.5 without (a).**

---

## 3. T1 — Issue 1: Big (not fullscreen) must not leave dead area

### Decision (one source of truth)
`queueChatLayout(w,h,previous)` (~7218) stays unchanged (its tests encode the owner's choices). In `applyQueueBigRect()` (~6063) compute
`aux = queueChatLayout(rect.w, rect.h, queueBigAux)` for Big **whether or not chat is open**, store `queueBigAux = aux`, write
`data-big-aux` with `setIfChanged`. `queueChatSync` reads `queueBigAux` for Big (delete its second hysteresis state). Pure math only; no DOM reads in `applyQueueBigRect`.
Also write `--zvp-big-video-w` / `--zvp-big-video-h` from a pure function and **either use or delete** the dead `--zvp-big-stage-h` (and its save/restore ~6641/6686 + test).

```js
const QUEUE_BIG_HEAD = 52;                 // [MEAS] head 24 grip band + title row + 2*4 padding; T0 confirms
const QUEUE_BIG_CTRL = 200;                // G4: seek+buttons+label+min playlist under a side picture
const QUEUE_BIG_WIDE_MIN = 680;            // C: needs dock col (300) + chat col (300) + gaps beside a height-limited picture
const QUEUE_BIG_AUX  = { chatCol: 300, dockCol: 320, belowControls: 190, belowChatMin: 140 };
function queueBigVideoBox(w, h, aux, chatOpen) {
  const u = Math.max(80, h - QUEUE_BIG_HEAD);
  let vw;
  if (aux === 'side' && chatOpen && (u * 16 / 9 + QUEUE_BIG_WIDE_MIN <= w)) vw = u * 16 / 9;                              // variant C (set data-big-wide)
  else if (aux === 'side' && chatOpen)  vw = Math.min(w - 8 - QUEUE_BIG_AUX.chatCol, (u - QUEUE_BIG_CTRL) * 16 / 9);   // variant A
  else if (aux === 'side')              vw = Math.min(w - 8 - QUEUE_BIG_AUX.dockCol, u * 16 / 9);                       // variant B
  else                                  vw = Math.min(w - 8, (u - QUEUE_BIG_AUX.belowControls - (chatOpen ? QUEUE_BIG_AUX.belowChatMin : 0)) * 16 / 9); // below
  vw = Math.max(160, vw);
  return { videoW: vw, videoH: vw * 9 / 16 };
}
```
`compact` is **not** left alone [LIVE]: it is the narrow tall window of the owner's first screenshot. Style `compact` exactly like `below` (selector `:is([data-big-aux="below"],[data-big-aux="compact"])`); only `h < 360` keeps today's rules. [MEAS] 316×1325 chat open: picture 306×172 on top, chat 306×837, no dead stage (was 618–736 dead).

### CSS — the three arrangements (all [MEAS]-tested prototypes are in `layout-harness/extra.css`; copy, then adapt selectors/`!important` to the real block)
- **Wrapper**: add `.zvp-queue-body` around `dock` + `chatSlot` in `buildWatchCard` (it contains no `<browser>`; the video browser stays in `stage`). Default `display: contents; order: 2` (**G1**). T2 reuses the same wrapper.
- **Below** (narrow/tall; screenshot 1): card flex column. Stage `flex: 0 0 auto; width:100%; aspect-ratio:16/9; height:auto; max-height: var(--zvp-big-video-h)`. Body `display:flex; flex-direction:column; flex:1 1 auto; min-height:0`. Seek/buttons/label `flex:0 0 auto` (**G2**); playlist `flex:1 1 auto; max-height:none; overflow:auto` (chat closed) or `flex:0 1 auto; max-height:35%` (chat open); chat slot `flex:1 1 0; height:auto; min-height:140px`. Replace `height: min(220px,36%)` (~1700).
- **Side + chat open (A)** — this answers the second screenshot: grid `minmax(0,var(--zvp-big-video-w)) minmax(300px,1fr)`, rows `auto auto minmax(0,1fr)`; stage col 1 row 2 (16:9, `align-self:start`); `dock` becomes a real flex column in col 1 row 3 (panel/content stay `display:contents`) with `details` `flex:1 1 auto; overflow:auto` filling the leftover; **chat slot `grid-column:2; grid-row:2 / span 2; height:100%`** = full window height. Surplus width goes to the chat column, not to pillarbox bars.
- **Side, wide and short (C)** [LIVE 1693×439]: variant A would give a 332×187 picture there. When `(h − head) × 16/9 + 680 ≤ w` (window wide enough for picture + a 300 px controls column + a 300 px chat), use `data-big-wide="true"` on top of `data-big-aux="side"`: grid `[video][body]`, picture height-limited (`videoW = (h − head) × 16/9`), body is a 2-column grid `minmax(300px,380px) | 1fr` = dock (controls + playlist, `details` flex-fills) | chat full height. [MEAS] 1693×439: picture **688×387** (was 470×264), dock column 380×~380, chat 607×382. Use ±40 px hysteresis on the 680 threshold. Chat closed + wide: B.
- **Side + chat closed (B)**: body is column 2 (`flex` column: seek, buttons, label, playlist `flex:1`), stage col 1. Fixes "massive area for playlist controls".
- Twitch-live fit rule (~1705, `container-type:size`): with a definite aspect-ratio stage it should be unnecessary in these layouts; keep it only for `compact`/fullscreen unless owner check 7.1c shows the picture off-centre. The first screenshot shows the picture at the **top** of its stage, not centred — unexplained [HYP]; the harness only reproduced top alignment without the live flag. T0 should record `data-chat-fit-live` and the browser rect to settle it.

### Tests (`tests/video-big-no-dead-space.test.cjs`)
- Pure `queueBigVideoBox`: for 297×960, 600×900, 1000×750, 1182×894, 1280×720, 1600×700, 1920×1080 and both chat states: 16:9 exact, `videoW + aux column ≤ w`, `videoH + head + reserves ≤ h` in below, never NaN, min 160.
- CSS guards: below stage has `aspect-ratio:16/9` and no `flex:1 1 auto`; `.zvp-queue-body` has `order:2` (G1); control rows have `flex:0 0 auto` (G2); the old `min(220px, 36%)` and the old `data-chat-layout="side"` single-row chat (`grid-row: 2;`) are gone; **every `--zvp-big-*` variable JS writes is read by CSS** (E1).
- Harness-derived numbers as documentation, not as test dependencies (the harness needs Chromium and stays outside the verify chain).
- Transition table (AGENTS): Big(below) → Big(side/A) → fullscreen → Big → sidebar, chat open and closed, both directions: one visible player, advancing clock, no stale `data-big-aux`, chat host rect = slot rect.
- Drag cost: extend `tests/video-big-drag-writes.test.cjs`: 60-step drag with chat open → ≤ 1 `data-big-aux` write, 0 style reads in `applyQueueBigRect`.

## 4. T2 — Issue 2: sidebar player with chat

Goal: video always visible; no scrollbar on the whole card; the lower part scrolls; card may use more room than 560 px but never at the expense of a loop with the widgets.

### T2.1 New height rule (viewport-bound, widget-independent)
```css
#zentral-video-watch-queue { max-height: min(72vh, 560px); overflow: hidden; }            /* chat closed: unchanged */
#zentral-video-watch-queue[data-chat-layout="sidebar"]:not([data-enlarged]) {
  /* keep room for the tab list; a constant, NOT a measurement of widget space */
  max-height: clamp(560px, 58vh, 900px);
  overflow: hidden;                               /* was overflow-y: auto — the whole-card scrollbar */
  display: flex; flex-direction: column;
}
```
[MEAS] at a 1439 px viewport this gives a card of 863 px with a 480 px chat slot and no scrollbar; at 900 px it stays 560 and only the body scrolls. **Owner trade-off [LIVE]:** 827 px of sidebar are above the card today (tabs + widgets); every px the card gains comes out of them, and the widgets tray hides itself below its minimum free height. 863 px leaves ~524 px above. Default proposal: `max-height: clamp(560px, 58vh, 900px)` (= 835 px at 1440) and ask the owner after the first live check; T5-3 makes it a setting. The reserve (380 px) is "how much sidebar the owner wants left for tabs/folders", so it is an owner knob: expose later as a pref only if the owner asks (T5).
Forbidden here: `flex-grow` on the card, `height: 100%`, `calc()` that reads widget variables.

### T2.2 Pinned video, scrolling body
Wrap the parts below the video in one element, **without** moving the `<browser>`:
- In `buildWatchCard()` (~8294/8628) change `card.append(head, stage, dock, chatSlot)` to `card.append(head, stage, body)` with `body = el('div','zvp-queue-body'); body.append(dock, chatSlot)`.
- The stage (which contains the remote video browser) stays a direct child of the card, so no live browser is reparented. The chat browser lives outside the card entirely. Say this in the commit message; the AGENTS `moveBefore` rule is not triggered, but the existing browser-reparent inventory test (`tests/browser-reparent-inventory.test.cjs`) must stay green.
- Inside the body keep `seek row / buttons / label` at `flex: 0 0 auto` (**G2**: measured 10 px seek row when they were allowed to shrink) and give the wrapper `order: 2` (**G1**; otherwise it renders above the video).
- CSS: `.zvp-queue-body { display: contents; }` by default (Big, fullscreen and every grid rule keep working because the old children stay layout participants of the card). Only in the sidebar-with-chat state:
```css
#zentral-video-watch-queue[data-chat-layout="sidebar"]:not([data-enlarged]) .zvp-queue-body {
  display: flex; flex-direction: column; gap: 4px; flex: 1 1 auto; min-height: 0;
  overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain;
  scrollbar-width: thin; scrollbar-gutter: stable;
}
#zentral-video-watch-queue[data-chat-layout="sidebar"]:not([data-enlarged]) .zvp-chat-slot {
  flex: 1 0 auto; height: auto; min-height: clamp(260px, 38vh, 480px);   /* chat never squashed below readable */
}
```
Effect: if everything fits (typical 1440p) there is no scrollbar and the chat slot grows to fill; if not, only the body scrolls and the picture stays.
- Update `tests/video-chat-layout.test.cjs` line ~11 (rule changed by the owner) and the `clamp(` assertion at ~20 to the new slot rule; quote section 1 of this plan.
- Check `tests/video-stale-selectors.test.cjs`: every new class must be built by JS (it is), and `.zvp-queue-body` must appear in CSS and JS.

### T2.3 Clip walk must honour the inner scroller (E2)
In `queueChatSync` replace the ancestor loop start `let ancestor = card.parentElement` by `slot.parentElement`, always, and in Big stop after the card:
- Sidebar: walk slot → body → card → sidebar ancestors (as today beyond the card), taking each scroller's rect on the axes where `overflow` clips. This is what makes the chat browser disappear behind the pinned video when scrolled, instead of painting over it.
- Big/fullscreen: walk slot → … → card and stop (Big is top layer; do not inherit the sidebar clips, existing comment).
- Keep depth ≤ 64 and the "only on layout events" property. Cache the scroller list per `(card, slot)` pair and invalidate when `chat.checkedCard` or mode changes, so the 64-step `getComputedStyle` walk is not repeated for every scroll tick (T4).
Test: fake DOM with body scroller rect `top=200,bottom=500` and slot rect `top=150..650` → host `clip-path` is `inset(50px 0 150px 0)`. Defect re-introduction: start the walk at the card again → test fails naming "inner scroller ignored".

### T2.4 Scroll UX details
- Wheel over the chat browser scrolls the chat (remote content eats it); wheel over the controls/playlist scrolls `.zvp-queue-body`. That is the desired split ("pick which part of the chat/controls you see"). Add a visible thin scrollbar (above) so the owner can also drag it. Do not add JS wheel forwarding.
- Add `scroll-padding` nothing else. No `position: sticky` (the chat host would paint over a sticky stage: it is clipped only by scrollers, not by siblings).

### T2.5 Widgets: observe the queue card (E5) — only after T0(a) confirms the parent chain
In `ZentralWidgets.uc.js` extend `syncVideoResizeTarget()` to also observe `#zentral-video-watch-queue` (read-only, same ResizeObserver, same rAF-coalesced `scheduleMeasure`). Update the header comment ("Never interacts with … #zentral-video-preview") to say it observes the queue card read-only. Constraints:
- no new timers, no MutationObserver on the card;
- the tray ignores its own size (unchanged), and the card ignores the tray (section 1 loop rule);
- tests: `tests/ow-127-widget-space-priority.test.cjs` and `tests/ow-134-widget-write-budget.test.cjs` must stay green; add a case "card resize → exactly one scheduled measure per frame, tray height writes ≤ 1".
Loop proof for the commit message: write down the dependency chain `viewport → card.max-height → card height → widgets otherChrome → tray height` and state that no edge goes back to the card.

---

## 5. T3 — Issue 3: chat letters bigger, buttons unchanged, fullscreen 90 %

### Approach
Two independent zoom channels on the **chat** browsing context only:
- `fullZoom` scales everything (today fixed 0.7).
- `textZoom` scales text only — this is the owner's "letters without buttons" request. [HYP] `browser.browsingContext.textZoom` is settable in this Zen build and Twitch/YouTube chat font sizes respond to it. T3.0 proves it.

No stylesheet or script is injected into provider pages (contract). If text zoom is not enough or breaks provider layout, stop and ask the owner about a user-stylesheet option (T5-6); do not do it on your own.

### T3.0 Probe (read-only snippet first)
Extend the T0 probe with a *separate*, explicit owner-run snippet `tests/console/video-chat-zoom-probe.js` that, for the open chat browser only, prints `fullZoom`, `textZoom`, and then (on request, behind a `confirm`-style constant at the top of the file) sets `textZoom = 1.3` and prints the resulting values so the owner can look. Result: "text got bigger / buttons same / layout broke" pasted back. Proceed only if text grows and layout survives.

### T3.1 Per-mode scale table (start values, to be tuned live)
```js
const QUEUE_CHAT_SCALE = {
  sidebar:    { full: 0.70, text: 1.25 },   // [LIVE] chat is only 141–153 px = ~200–218 CSS px wide: bigger text wraps every message
  big:        { full: 0.80, text: 1.35 },
  fullscreen: { full: 0.90, text: 1.10 },   // owner: fullscreen chat at 90 %; 360 px / 0.9 = 400 CSS px wide
  detached:   { full: 0.70, text: 1.30 },
};
```
Effective text size = `full × text`; buttons and spacing follow `full` only. The owner can tune text with T3.3.

### T3.2 One function, three call sites
`queueChatApplyScale(chat, modeKey)`:
- Guards identical to the existing zoom block: `queueChatContextMatches(chat.browser, chat.origin)` before **and** after; only the chat browser; never `ZoomManager` site-wide APIs, never the video browser.
- Writes only when the value changed (compare with `chat.scale`), `watchFailed('could not scale chat', error)` on failure (no empty catch).
- Call sites: (1) `queueOpenChat` replaces the fixed `fullZoom = 0.7` block; (2) `queueChatSync` rAF block when `previousModeKey !== chat.modeKey` (not on every sync); (3) the text-size preference observer (T3.3).
- Fullscreen column width [LIVE]: 360 px is 14 % of a 2560 px screen. At 0.9 zoom it is 400 CSS px, enough, but wasteful on a 27" monitor; propose `min(20vw, 480px)` (= 480 at 2560, picture 2072×1166 instead of 2192×1233) and let the owner choose after seeing it. The 183 px letterbox in fullscreen is inherent to a width-limited 16:9 picture, not a bug.

### T3.3 Owner control for text size
- Pref `zen.workspace.zentral.video_preview.chat_text_zoom` (int percent, 100–250, default 145). Wire it exactly like `live_max_minutes` in all four places: `additional/video/settings.json` (the field + category/section block ~3131 and ~2574), `loader/numeric-prefs.json`, `extension/settings/layout.json`, then `node tools/organize-layout-order.cjs` → `node tools/build-preferences.cjs` → `node tools/check-settings-consistency.cjs` (must print `catalog checks passed`).
- In the chat head (`.zvp-chat-head`, ~7450) add two small buttons `A−` / `A+` (title via `t()`, keyboard reachable), step 10 percent points, writing the same pref. Buttons are trusted-event only (`event.isTrusted === true`, like the existing close button).
- Pref change applies live to an open chat through the observer, no restart.

### T3.4 Tests
- `tests/video-queue-chat-open.test.cjs`: zoom applied once at open per the table; mode change sidebar→Big→fullscreen→sidebar writes exactly the table values; a refused context (`queueChatContextMatches` false) writes nothing; the video browser's zoom is never touched.
- Source guard: no occurrence of the literal `fullZoom = 0.7` remains.

---

## 6. T4 — Performance checks (do these as a task, with numbers in the commit message)

Rules from AGENTS: no new permanent timers/observers without an entry in `docs/perf-feature-cost-*.md`; no layout reads on the drag path.

| # | What | How | Pass |
|---|---|---|---|
| P1 | Sync cost while dragging/resizing Big with chat open | wrap `getComputedStyle`/`getBoundingClientRect` counters in a test over `queueChatSync`; reuse `tools/console/watch-queue-cost.js` for the live number | ≤ 1 `queueChatSync` layout pass per frame; 0 style reads in `applyQueueBigRect` |
| P2 | E3 unfiltered scroll listener | change the handler to `e => { if (e.target === document || e.target?.contains?.(chat.slot)) chat.reposition() }`; test: scroll an unrelated element 100× → 0 syncs; scroll the body scroller → ≤ 1 per frame | 0 / ≤1 |
| P3 | Observer fan-out | `chat.observer` observes ≤ 8 nodes, never a subtree; the widgets observer adds exactly 1 node | counts asserted in tests |
| P4 | Ancestor walk | cached per card/slot; recomputed only on mode change or card swap | ≤ 1 walk per mode change |
| P5 | Memory/CPU of the chat content process | owner: `about:processes` before/after opening chat, 2 min on a busy Twitch channel, sidebar vs Big vs fullscreen; record MB and CPU %. Expectation is unknown [HYP]; this is a measurement, not a target | numbers recorded in `docs/perf-feature-cost-*.md` |
| P6 | Widgets re-measure count | count `syncWidgetsAndLayout` calls across: open chat, close chat, expand playlist, resize window | ≤ 2 per state change, no oscillation over 10 s idle |
| P7 | Idle: sidebar hidden/compact | with the sidebar auto-hidden the chat host is `visibility:hidden` but the page may keep rendering. Experiment E1: set `chat.browser.docShellIsActive = false` while hidden and back to true on show; measure CPU in `about:processes`. Ship only if CPU drops and chat resumes without a blank frame (owner check) | else drop it |

Do not claim fake tests prove compositor behaviour (contract). Each live item ends as an owner check.

---

## 7. Owner 30-second checks (write these into the WAIT rows)

7.1 Big: (a) tall/narrow window with chat open: video, then controls, then a large chat, no empty band under the picture. (b) wide window: chat/playlist column widens, no black pillars left of the video larger than a few px. (c) Twitch live and a normal YouTube video both centred. (d) drag/resize feels as smooth as before.
7.2 Sidebar: open chat. The video stays on top while you scroll the part below it. No scrollbar on the whole card. On 1440p the card is taller than 560 px, tabs still have room, widgets shrink or hide but never flicker.
7.3 Chat letters are bigger, buttons and the chat header unchanged; `A−/A+` works; fullscreen chat is at 90 %.

---

## 8. TODO.md rows to add (all READY unless noted; keep IDs stable)

- `[ ] **VCL-0** · READY · Chat/Big layout probe numbers (read-only) · [details](work/video-chat-layout-plan.md#2-t0)`
- `[ ] **VCL-1** · READY · Big: no dead area under/beside the picture · [details](work/video-chat-layout-plan.md#3-t1)`
- `[ ] **VCL-2** · READY · Sidebar chat: pinned video, scrolling body, taller card, widgets contract · [details](work/video-chat-layout-plan.md#4-t2)`
- `[ ] **VCL-3** · READY · Chat text size, fullscreen 90 % · [details](work/video-chat-layout-plan.md#5-t3)`
- `[ ] **VCL-4** · READY · Chat layout performance checks · [details](work/video-chat-layout-plan.md#6-t4)`

Order dependencies: VCL-0 before VCL-2.5 (widgets edit). VCL-1 and VCL-3 are independent. VCL-4 last.
Final step of every commit: the verify chain in AGENTS.md, then `node tools/check-todo.cjs`.

---

## 9. T5 — Proposals (optional; each becomes its own TODO row only if the owner picks it)

1. **Draggable splitter** between video and the chat/playlist region in Big (ratio remembered per aux layout). Replaces constants such as `QUEUE_BIG_AUX_MIN`.
2. **Chat focus toggle** (button or double-click on chat head): video collapses to ~25 % height, chat takes the rest; second click restores. Useful in the sidebar where the picture is tiny anyway.
3. **Sidebar tab-space reserve as a setting** (`--zvp-sidebar-tab-reserve`) and a "chat height" slider; today both are constants.
4. **Remember "chat was open"** across queue items and restarts and show a one-click "Reopen chat" chip. It must **not** auto-open: the contract requires a user action before any provider request.
5. **Fullscreen chat width** draggable edge, remembered; optional left/right side.
6. **Provider chrome trimming** (hide the channel-points/subs header in Twitch chat to gain lines). Needs a user stylesheet = touching the provider page; the contract forbids script injection and says nothing about CSS. Owner decision required, do not implement without it.
7. **Playlist as rows, not a `<select>`**, in the Big side column (the current `select` + remove rows is tiny in a 260 px column).
8. **Keyboard shortcut** `C` (while Big/fullscreen is focused) to toggle chat; `[`/`]` for chat text size.
9. **Idle chat suspend** if P7 shows a real saving.

## 10. Questions the owner may be asked (only if numbers from T0 do not settle them)
- How much sidebar should tabs/folders keep when chat is open (default reserve 380 px)?
- Side layout when the window is ~4:3: keep "side chat" (current owner choice, tests) or favour the larger picture?
- Is text zoom enough, or is a provider stylesheet acceptable (T5-6)?

## 11. Definition of done for the AI
Per task: failing test shown, fix, defect re-introduced and caught, verify chain green (`build-standalone --keep-version`, `--check`, `build-z-map --check`, `tests-baseline`, `check-settings-consistency`), build id synced, TODO row moved to WAIT with the owner check from section 7. Say in the final report which statements stayed **[HYP]** after the work.
