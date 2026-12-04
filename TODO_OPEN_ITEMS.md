# Open items: the working to-do list (rewritten 2026-11-30)

`TODO_notes_roadmap.md` is finished (owner, 2026-11-29). This file is the list the owner and the assistant work from.
Done items are deleted from here, not ticked. Tags: **[ME]** the assistant can do it alone, **[OWNER]** needs the owner in
real Zen, **[DECIDE]** a choice the owner must make first. Each block lists its steps in the order to do them.
Section 8 collects every question; section 9 has the assistant's own proposals.

## Next up: one lightweight watch queue (first in execution order)

Goal: watch a video without running its full site or waking the other tabs. “Group” here means **the YouTube group Zentral already creates**, not an arbitrary Zen folder. These slices bring §§2.1–2.3 together. Verify each before starting the next.

1. **Playback lifetime [ME].** One Zentral-managed player per window, independent of Notes redraws. Load a poster, leave the note, return: same playback, no second browser. Loading another releases the first. Pause keeps it loaded; **Unload video** releases it and leaves the Markdown alone. Keep Notes usable when Video is disabled.
2. **Video handoff [ME].** Register/unregister that source on player start/stop, without waiting for a tab change or waking other tabs. When the original is actually visible, avoid duplicate preview work; when clipped by the reader, hidden or playing in the background, Video can take over. Verify partial scroll, close/reopen and unload.
3. **Queue core [ME].** Snapshot ordered titles and allow-listed URLs from metadata only. Start with play/next/previous and an end-of-item signal; advance only in explicit playlist mode. No remote thumbnails, preload or full-site fallback. Keep watched tabs by default; shuffle and watched markers can follow after the basic queue works.
4. **Groups card [ME].** Add a compact, keyboard-accessible **Play group in Video** action *on the existing Zentral group card*, beside its other actions, only for eligible groups. Use this group's order, not every YouTube tab in the window. Building/advancing the queue must not select, wake or close source tabs. Test mixed URLs, sleeping tabs and an empty group.
5. **Notes as a second input [ME].** Offer **Play embeds in Video** in the note menu. Feed the same queue from explicit embeds in reading order; ordinary links stay links. A normal poster click plays only that item. Reuse an already playing item rather than starting another decoder.
**Game Mode invariant (steps 1–5):** keep the current player, queue order, position and controls through entry and exit. Next/previous and end-of-item advance must work while periodic discovery is suspended. Do not wake sleeping source tabs or start an idle queue.

**Owner regression (live retest pending):** Notes and the queue now acquire the same window-owned player; Video subscribes to its identity, including on late startup. Previously audio kept playing and consuming RAM with no visible embed or Video source. Verify background playback remains discoverable and explicitly unloadable even if source inspection fails. After unload verify silence and zero managed browser elements.

6. **DEMO and console regression [ME → OWNER].** Add an opt-in DEMO watchlist with two distinct YouTube VODs, a Twitch embed and a plain link as a negative control. Build a Browser Console scenario that opens only the fixture, starts the queue, switches notes, checks Video's source, advances, unloads and reopens. Assert zero players before click/after unload, one during playback, no tab wakeups, no queue entry for the plain link. Report structural failures separately from provider/network SKIPs. Restore prior view and clean up test-owned state even on failure; don't interrupt an existing session.
7. **Resource acceptance [ME → OWNER].** Provide a separate opt-in console A/B run: same VOD, resolution, playback period and player visibility, full watch tab vs embedded player, with other group tabs asleep in both runs. Sample an idle baseline, warm up, measure process memory and CPU-time deltas over equal windows, then measure after unload. Repeat in reversed order. Report medians, loaded-tab/player counts and unavailable counters. Compare *playing* runs, not a blocked player vs a playing site. This tests the savings hypothesis; it needn't wait for §1.11's Task Manager investigation.

**Other related work:** Keep §4.2–4.4 together as one Little Zen validation pass (capture → JS gate → CSS check). Combine §1.5 experiments with the §1.6 performance probe so a change is judged against the same baseline. Keep unrelated Notes export and translation work separate. After the queue, resume the remaining performance, compatibility, Notes and translation items.

---------------------------------------------------------------------------------------------------------------------------
## 1. PERFORMANCE PROGRAM (top priority)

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
- **P2 [ME] make the sidebar layout pass cheap** (F4, F5): measure what each read costs with the probe's counters; cut the pass to what the current state needs
  (skip entirely in compact mode while the sidebar is only revealing; no `positionPanel()` unless the sidebar width really changed; read once, write once,
  never read after a write in the same frame; replace polled reads with ResizeObserver data; write `--zentral-safe-*` only when the value changed by 1 px or more
  and never during Zen's reveal animation). Add a **budget test** (maximum passes and root writes per reveal) and a diagnostics line with the pass cost.
- **P3 [ME] stricter audit**: every `:has()`, every `will-change`, every always-on observer in Zentral; remove or scope what has no visible job.
- **P4 [ME] Hardcore Performance Mode** (1.7): the experiment switch from the owner's request.
- **P5 [ME] Boost "mod tuner"** (1.8): a Light profile that sets the other mods' own prefs, with undo.
- **P6 [ME] Game Mode strengthening** (1.9).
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

Goal: watch YouTube or Twitch with far less memory and CPU than a full site tab, while gaming.
Options to compare (research first, **[DECIDE]** before building):
- (a) **External mpv** (plus yt-dlp): lowest cost, a real player; needs both installed, and Zentral starting a process from chrome code. Cannot be the only option.
- (b) **Embedded minimal player page**: `youtube-nocookie.com/embed/<id>` and Twitch `player.twitch.tv`, in a small Zentral panel or the Video sidebar
  card, with the rest of the site never loaded. Risk to check: Twitch requires a `parent` that matches the embedding site, which a chrome page does not have.
- (c) **Audio-only mode** (stream audio, no video) for gaming; (d) Firefox's own Picture-in-Picture from a light tab.
Design points: a play queue; "mini" and "audio" modes; preserve playback and the queue when Game Mode starts; no account sign-in inside the player; allow-list of hosts.

### 2.2 Tab-group hook: a YouTube folder becomes a playlist (owner request)

Use the existing Zentral YouTube group card as the entry point. See **Next up**, steps 3–4, for delivery order and sleeping-tab guarantees. No folder naming or colour convention is required.

### 2.3 Video pasted into a note (owner request)

A pasted YouTube or Twitch link gets, in its link options, **"Embed video"**; nothing loads until the owner clicks it (privacy and cost), then a
sandboxed iframe is created. Allow-list only: `youtube.com`, `youtu.be`, `youtube-nocookie.com`, `twitch.tv`; anything else is never embedded. The embed is a
view feature: the note's Markdown keeps the plain link, so exports and other apps are unaffected. Tests: allow-list, no load before the click, sandbox flags, export keeps the link.

---------------------------------------------------------------------------------------------------------------------------
## 3. NOTES

### 3.1 Export a note together with its pictures (research and propose; owner request)

Wanted: one file if possible; otherwise HTML plus its assets as one zip that works when sent. Facts: Notes stores notes as `.md` files and pasted pictures
under `assets/<note-id>/`, and already has an "Export all (zip)" action; whether that zip includes the pictures is the first thing to check.
Steps: **[ME]** read the export code and test what it does with pictures; compare formats (single self-contained `.html` with pictures inlined as `data:` URIs,
about a third larger; Markdown plus `images/` folder in a zip, which works in Obsidian and needs a zip writer, Gecko has `nsIZipWriter`; one Markdown file with
`data:` images, huge and unreadable; PDF, not editable) on: works offline, one file or one zip, opens without Zentral, size, re-import into Notes; then propose
and wait for the owner's choice. Build with tests: round trip, a missing picture, a huge picture, a note without pictures, name collisions.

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

1. **[ME]** Run the compatibility audit as in `docs/zen-1243b-compat-audit.md` and `docs/zen-125t-compat-audit.md`; write `docs/zen-125b-compat-audit.md`
   (compact sidebar attributes, toolbox and sidebar ids, tab and folder APIs, essentials, prefs). This replaces the old "1.24.3b audit" row.
   **DONE 2026-12-03 — `docs/zen-125b-compat-audit.md`.** Done against the **real `1.25b` tree** (tag → commit `046d15f`, published 2026-11-29,
   Firefox 161.0, source downloaded, not audit by release-notes prose). Every host Zentral uses is still there under the same id
   (`#navigator-toolbox`, `#zen-essentials`, `#tabbrowser-tabs`, `#tabbrowser-tabpanels`, `#zen-appcontent-wrapper`, `#browser`); `zen-compact-mode` and
   `zen-right-side` are still written where Zentral reads them; the Little Zen gate is still keyed on the attribute 1.25b actually ships
   (`zen-little-window-urlbar-only`, on a window that keeps `windowtype="navigator:browser"`); `gBrowser.pinTab`, `createFolder`, the `zen-folder` CSS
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
2. **[OWNER]** A capture with a Little Zen window open (the assistant writes the snippet): `location.href`, `windowtype`, `chromehidden`, `window.toolbar.visible`, the root
   attributes, `window.opener`. The old plan already found that Little Zen exists on the Twilight channel and that its window type was still unconfirmed.
3. **[ME]** Check the popup gate (`zentralWindowSkipReason`, loader and standalone shim) against the capture; add its signature if it is not skipped; test; keep failing open.
4. **[ME]** Sine CSS reaches every window; check that nothing in Zentral's CSS breaks or costs anything in a window where the JS is skipped.

---------------------------------------------------------------------------------------------------------------------------
## 5. TRANSLATION LEFTOVERS (Polish is the template; the Settings window and the status dots are done)
- On-screen text of Video, RSS and Library outside their settings. **[ME]**
- Settings window: switching back to English while the window stays open keeps the Polish until it is rebuilt. **[ME]**
- A second language only if wanted (`docs/ADDING_A_LANGUAGE.md`, section 7). **[DECIDE]**

---------------------------------------------------------------------------------------------------------------------------
## 6. NEEDS THE OWNER IN REAL ZEN (none verified yet)
- A login or other popup: console shows `[Zentral] Not loaded in this window: ...`; try Settings > Modules & CSS Files > "Windows that run Zentral" = first window only with a second window.
- Switch the central language: Settings window, Notes, widgets, Boost, folders; a Notes row with units (text size).
- The status dot on both panels (force a blank page; click reloads, right-click copies diagnostics); the Polish dot tooltip.
- A fresh launch: the lower Triple View panel and the Notes 30/40/30 split.
- The old roadmap's "live Zen check owed" (OW-66): the Notes and panel flows it listed.

## 7. PARKED OR LATER
- Lazy-loading Notes: the saving (about 40-60 ms once per start) does not justify the risk; the test-reader groundwork stays (`tests/helpers/read-notes-source.cjs`).
- Profile `loader/ZentralRuntime.js` (49 ms own code at load).
- One "diagnostic mode" switch (logger buffer, start-up summary per feature, init timings, panel-state sampling).
- One boot test per feature (like `tests/widgets-boot-no-create-failures.test.cjs`).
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
- Q1. Which of the last two pastes was which? I assumed the one with 5.8 ms frames is **no mods** and the one with 6.4 ms is **your mods without Zentral** (more mods, slightly heavier). Tell me if it is the other way round.
- Q2. Is the 2560x1440 monitor 180 Hz? (a clean profile gives 5.6 ms frames, which looks like it.)
- Q3. Did you change `sidebar-keep-hover.duration` to 450 and the edge offset to 250 (the fresh profile has 150 and 200), or did a mod do it?
- Q4. Is there a second monitor beside the Zen window? (The pointer "leaves the window" at x=2556-2559, so it either goes to another screen or off the edge.)
- Q5. Is the idle slowness there right after a restart, or only after a while, with the Messenger and WhatsApp panels loaded?
- Q6. Roughly how many tabs and loaded panels are open during the tests, and is a video playing in any of them?
- Q7. Is hardware acceleration on, and which GPU and Windows version?
- Q8. Which Transparent Zen features are on (blur, animations, compact sidebar type)? Which Arc blur values do you use?
- Q9. Mini player: may it need an external program (mpv + yt-dlp), or must everything live inside the browser?
- Q10. Playlist entry point settled: the existing Zentral YouTube group card. Proposed default: keep watched tabs; any destructive cleanup is a separate explicit action.
- Q11. Priority: performance, mini player, video in notes, export with pictures, translation: which order? (The proposed order is at the top.)
- Q12. Hardcore mode: for "core functionality" I propose to keep reminders scheduling, panels open/close, Triple View recovery, the cheap layout pass, the Settings window and Notes editing, and switch off the rest. Agree?
- Q13. Light profile: may Boost change the other mods' preferences (with a visible list and one-click undo)?
- Q14. Game profile: may it disable window transparency (needs a restart for Transparent Zen) or should we only disable the blurs and animations?
- Q15. Which of the zen-notes ideas in 3.2 do you want (tabs, live reload, Obsidian/Show in folder, rename = rename file, selection toolbar, Library view)?

## 9. THE ASSISTANT'S PROPOSALS
- A **performance budget test** in the repo (maximum passes and root writes per reveal, no `setInterval` without a registry entry), so a regression fails a test.
- A **baseline runner**: one console snippet that runs the standard routine, labels the run, and prints a one-table comparison with the previous runs stored in the profile.
- Build the probe's frame sampler into Copy diagnostics as an optional, off-by-default "Frame health" section.
- A short **"how to report a lag" card** in Settings > Logs & Diagnostics (probe + Copy diagnostics + the profiler link).
- Ask the mod authors the requests in 1.4 (M1-M9) with the numbers, so the fix is upstream and the owner stops carrying patches.
- After P2, re-measure the combination (runs A-C) before touching anything else.
