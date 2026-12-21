# TODO — ideas, easiest first

Replaces the old queue on 2026-12-12: every row of the previous list was checked by the owner and is done.

## Contract
- The **N** block at the top is in the order the owner chose on 2026-12-20 (N08 and N15 were skipped on purpose); below it, rows are ordered by difficulty: **E** easy (hours), **M** medium (a day or two), **H** hard (several days or a prototype first), **X** epic.
- Done in code = done. The owner reports problems when seen; a report creates a new bug row.
- States: READY (actionable), BLOCKED (named dependency), HOLD (owner decision), REVIEW (needs triage).
- One task per commit. Bugs need a failing regression test first. Fakes are not Zen.
- Do not make dead code live without checking what the live behaviour would be (2026-12-12: a "fixed" clock width check pinned the cut-down face).
- Maximum 40 rows. Remove completed rows promptly and record one line in docs/LEGACY_done_rows.md.
- Notes source remains out of scope until the owner approves named inspection or a public contract is established.
- Run `node tools/check-todo.cjs` on every list edit and the AGENTS.md verification chain before each commit.

## Already built (checked against the code and READMEs on 2026-12-12 — do not propose again)
- Queue length and total/remaining time: additional/video/README.md (Playlist header estimates known total and remaining time)
- Settings search and category navigation: extension/settings/README.md (ZentralSettingsShell: categories/search)
- Settings export and import with selected keys: extension/settings/README.md and controllers/ZentralBackup.js (full backup, validation, merge of selected keys)
- Calendar .ics import and export: additional/notes/calendar/ZentralNotesCalendar.js (OW-53 import, T2.13 export)
- Memory meter, Light/Deep/Game Mode, automatic RAM limiter: additional/boost/README.md (limit_enabled, Boost widget, limiter toasts)
- Media controls: Zen's own #zen-media-controls-toolbar; Widgets and Boost deliberately mount around it
- YouTube playlist import: additional/video/ZentralVideoPreview.uc.js (queueImportPlaylist)
- Agenda and Next days calendar views: additional/notes/README.md
- Sine updates standalone mods when the version rises: docs/perf-results.md (3.4.2 note)

## List — easiest first
- [ ] **N09** · READY · Parallel test runner and one verify command · [details](work/ideas-2026-12-20.md#n09)
- [ ] **N10** · READY · Loadable pure helpers instead of tests that slice source text · [details](work/ideas-2026-12-20.md#n10)
- [ ] **N11** · READY · One diagnostics format, one explained registry, one Copy button · [details](work/ideas-2026-12-20.md#n11)
- [ ] **N12** · READY · Generation-tagged player loads (replace the single stale-document guard) · [details](work/ideas-2026-12-20.md#n12)
- [ ] **N13** · READY · Cost-budget tests for the hot paths · [details](work/ideas-2026-12-20.md#n13)
- [ ] **N14** · READY · Host-tab support for the standalone video mod · [details](work/ideas-2026-12-20.md#n14)
- [ ] **N16** · READY · A general host-tab service for heavy Zentral features · [details](work/ideas-2026-12-20.md#n16)
- [ ] **N17** · READY · What Boost lacks for the 'keep the player, freeze the rest' idea · [details](work/ideas-2026-12-20.md#n17)
- [ ] **N18** · READY · Split the very large files into modules · [details](work/ideas-2026-12-20.md#n18)
- [ ] **N19** · READY · A real-Zen smoke test · [details](work/ideas-2026-12-20.md#n19)
- [ ] **U02** · BLOCKED · SponsorBlock and the ad blocker both work on YouTube (fix = U05, waiting for the owner's live check)
- [ ] **U05** · BLOCKED · Real-tab host for the queue's player (shipped, waiting for the owner's live check)
- [ ] **E01** · READY · Hide unfinished languages from the Notes language picker
- [ ] **E02** · READY · Run the undefined-name lint as a repo check
- [ ] **E03** · READY · Open-in-tab: setting to keep the item in the queue
- [ ] **E04** · READY · Key to show or hide the Big controls
- [ ] **E05** · READY · Big window: Shrink to picture
- [ ] **E06** · READY · Fake-honesty check for lifted-function tests
- [ ] **E07** · READY · Chat layout override: Auto / Side / Below
- [ ] **E08** · HOLD · Clock widget: decide the narrow face or delete it
- [ ] **M01** · READY · Report swallowed errors when diagnostics are on
- [ ] **M02** · READY · Real-browser layout audit for the video Big window and chat
- [ ] **M03** · READY · Playlist import: longer playlists and other providers
- [ ] **M04** · READY · Video: send the current moment to a note
- [ ] **M05** · READY · Big player: auto-mini when Zen loses focus
- [ ] **M06** · READY · Date widget: next calendar event line
- [ ] **M07** · HOLD · Finish the German Notes language
- [ ] **H01** · READY · Encrypted note sync through a user-chosen folder
- [ ] **H02** · HOLD · More chat providers
- [ ] **H03** · HOLD · Two-way Google Calendar sync
- [ ] **X01** · HOLD · Move heavy features out of browser chrome

## Details

### U02 · SponsorBlock and the ad blocker both work on YouTube
- Change: shipped in 3.6.14 (`additional/video/ZentralVideoPreview.uc.js`): the queue embed now starts with YouTube's own controls (`controls=1`) instead of `controls=0`. Measured on the owner's profile: SponsorBlock and uBlock Origin both match the embed URL, uBlock works there, and the `controls=0` embed has NO player title link (`titleSelectorMatches: 0`, no `.ytp-chrome-top`). SponsorBlock's source (maze-utils `video.ts`) starts an `/embed/` page only after that title link exists with text and href, and in the owner's run it asked its server about the video only after a NORMAL TAB loaded it, never after the embed. The ⚙/▣ button remains as an opt-out to the bare picture (which cannot run SponsorBlock). The same change delivers the full player options, so the old U03 row is gone.
- Blocked by: the owner re-running `tools/console/sponsorblock-live-probe.js` on the new build (queue embed playing, make it load another video within 30 s, do NOT open a normal tab this time). Expected: the page snapshot shows `titleSelectorMatches: 1` and the RESULT says SponsorBlock asked after the EMBED load. If the title link is there and it still never asks, the next suspect is the page snapshot's video/document visibility, then SponsorBlock's embed start-up (`waitingForEmbed`); do not guess, read the snapshot.
- Second owner run (after 3.6.14): a manual test with a real sponsor segment (seeked to 10 s before it, waited) did NOT skip, and the probe again showed no SponsorBlock lookup after the embed load and no title link in the page it snapshotted. That report did not say which `controls` value the embed URL had or which build was running, and only one snapshot came back (the frame script was loaded without the delayed-load flag and was lost when the next video switched process), so it cannot separate "the embed was still opened with controls=0" from "controls=1 is not enough". The probe now prints the mod build, `controls`/`disablekb` for every embed load, the player's class list, and takes a snapshot 6 s and 14 s after every embed load. Do not change the embed again until that report is in; if it shows `controls=1` AND no title link in a normal-size player, the remaining suspect is that YouTube omits the title link in the small sidebar player, so test in the big view too.
- Third owner run (build `…-56-embed-provider-controls`, big view 1385x779): the embed URL DOES have `controls=1` and still the player has the class `ytp-hide-controls`, no `ytp-embed` class, no `.ytp-chrome-top`, no `.ytp-chrome-bottom`, no title link; SponsorBlock again asked only after a normal tab loaded the video. So `controls=1` in the URL is necessary but NOT sufficient: YouTube is not drawing its chrome in this embed. That is also what the original U03 complaint (no resolution picker even with the ⚙ switch on) describes. Our code does not touch YouTube's chrome (grep: nothing writes `ytp-*`). Only one snapshot came back because `ZentralMediaPlayer.open` makes a NEW `<browser>` per video and the probe kept the first; fixed (it now follows `current`).
- Next (needs one more owner run of the probe, which now also prints the page's size, whether it is framed, the referrer host, the player's child classes and every page-config key that mentions controls/showinfo/embedded/limitedUi): the likely suspects are (a) YouTube builds the chrome from the player size at load and the card was small then, (b) the embedder context (no/odd referrer, top-level instead of framed) makes YouTube serve a chrome-less embed, (c) a config flag. Also ask the owner to open `https://www.youtube-nocookie.com/embed/<an id>?controls=1` in a NORMAL tab once: if the controls and title are there, the difference is our `<browser>`; if not, it is YouTube. Do not change the embed again before that. Fallback if YouTube will not give an embed the chrome SponsorBlock needs: a small segment-skipping client of our own in the video actor (SponsorBlock's public API is keyed by the first 4 hex digits of sha256(videoID)); it would need `sponsor.ajay.app` allowed as a new host, so it needs the owner's explicit yes.
- Fourth owner run (probe v3, same build): the page is top-level (`framed: false`), its config says `controlsType=1` and `controls="SHOW"` (YouTube WAS asked for controls), the player still has `ytp-hide-controls`, children are only `html5-video-container`, `ytp-unmute`, `ytp-player-content`, `ytp-caption-window-container` (no chrome top/bottom at 2 s, 16 s, 22 s or 60 s, also while paused), and the referrer host is `io.github.bgalazka186.zentral`. Snapshots now arrive for every load. So the URL flag and the page config are fine, and the odd input left is the embedder identity: the embed is loaded with a made-up referrer (`loader/ZentralMediaPlayer.js` `QUEUE_REFERRER_DEFAULT = 'https://io.github.bgalazka186.zentral/'`, a user setting). Hypothesis, NOT proven: YouTube serves a chrome-less player to an embedder it does not recognise, and SponsorBlock needs the title link that player never builds.
- EXPERIMENT (no code change, owner): Settings → Video → "Referrer sent to YouTube for an embed" (pref `zen.workspace.zentral.video_preview.queue_referrer`). Try, one at a time: `https://www.youtube.com/`, then `https://example.com/`. After each change click another video in the queue (a new embed loads with the new referrer) and look: does YouTube's own control bar and title appear on hover, and does the probe's snapshot show no `ytp-hide-controls` and `titleSelectorMatches: 1`? Then run the probe and check SponsorBlock asks after the EMBED load. If an embed shows the error-153 family, put the default back. If one value gives controls + SponsorBlock, the decision is which referrer to ship as the default (a neutral real origin is more honest than the YouTube one) and whether to say so in the README; that is a change to the embed contract and needs the owner's yes.
- Owner's referrer test (after the fourth run): with the referrer EMPTY the embed does not work at all (the error-153 family); with `google.com` ads DID play. Reading: the ad blocker was never the reason ads were absent. With the made-up referrer YouTube simply served no ads, and with a recognised one it served them and nothing blocked them. uBlock Origin ignores requests that have no tab (`tabId -1`, "behind the scene"), and SponsorBlock's content script depends on `tabs`/`sender.tab`, so the working theory is: extensions need the page to live in a real tab, and the queue's bare chrome `<browser>` is not one. The repo already solves this for web panels (extension/panels/browsers/ZentralBrowserIntegrations.uc.js: "Real Tab IDs for Web Panels" / `Zentral Add-on Hosts` folder; `createAddonHostRecord`, `moveAddonHostBrowser`). See U05.
- Shipped with the owner's request: the YouTube host for the player is now a setting (`queue_embed_host`: nocookie default / youtube), read when the player URL is built (next video, no reload). It does not fix SponsorBlock by itself; it makes the `youtube.com` origin, which add-ons and ad blockers know best, testable.
- RESOLVED BY MEASUREMENT (embed-in-tab experiment, owner): in a REAL TAB the same embed (same URL, same referrer) got SponsorBlock's injected nodes (`sponsorblock-document-script`, `SponsorBlockIcon`), a lookup 0.9 s after the embed load, and the segment was skipped. The player in that tab ALSO had `ytp-hide-controls` and no title link, so the title-link theory above was WRONG: it was the tab context all along. The `controls=1` default and the host setting stay (harmless, useful), but the cause and the fix are U05.
- Known limit, from SponsorBlock's own source: it hides its info/settings button on embeds (`document.URL.includes("/embed/")`), so the SponsorBlock settings icon inside the embed is not something we can bring back; skipping and the preview bar are what to expect.
- Gate: Reproduce with a failing check before changing code; both extensions active on a video from the queue embed and on a full-site tab; no new network host allowed beyond the existing embed contract.
- Where: additional/video/ZentralVideoPreview.uc.js (`watchYouTubeControls`, `cleanPlayerSrc`); loader/ZentralMediaPlayer.js (`open`); additional/video/README.md; tools/console/sponsorblock-live-probe.js and sponsorblock-probe.js (tests/sponsorblock-live-probe.test.cjs, tests/sponsorblock-probe.test.cjs)

### U05 · Real-tab host for the queue's player (shipped, waiting for the owner's live check)
- Change: shipped in 3.6.17. PROVEN first by the owner (embed-in-tab experiment: same URL and referrer, in a real tab: SponsorBlock's nodes injected, a lookup right after the embed load, the segment skipped; ads either blocked or not served). The queue's YouTube embed now takes a host tab from the bridge (`window.ZentralAddonHosts`, same collapsed `Zentral Add-on Hosts` folder, `hostOnly` records open no panel), reuses it for every later video, parks it (about:blank, browser back in its tab) on release, closes it after 60 s idle. Setting `queue_tab_host` (default on). Fallback to the bare browser on any failure or without the full pack. See `additional/video/README.md`.
- Gate: the owner's live check on 3.6.17: (1) play a queue video: it plays, with sound/autoplay as before, and the sidebar shows NO visible new tab (only the collapsed `Zentral Add-on Hosts` folder); (2) next video, Big view, close queue, reopen: nothing flickers and the selected tab never jumps to the host; (3) SponsorBlock skips and uBlock counts in the queue embed; (4) after a minute with the queue closed the host tab is gone; (5) with the setting off everything is as before. Watch for: Zen's tab unloader (`tab unload` feature) taking the host tab, the host tab in session restore, `Ctrl+Tab`, two windows. Anything odd: turn the setting off, tell the AI what happened.
- Owner-reported bugs on 3.6.18–3.6.20 and their fixes (3.6.21), to confirm live: (1) "play next after" 0 skipped to the last video and did not play it, and autoplay looked broken: the poll read the OLD finished document after the reused browser started the next navigation (fixed: stale-document guard, `queueDocIsStale`, tests/video-stale-document.test.cjs); (2) switching video in the playlist could black-screen, (3) removing watched/playing entries could leave the previous video / black screen: the most likely cause that could be reproduced in code is a process switch giving the lent browser a new frame loader with `renderLayers` off (fixed: activity re-applied on `XULFrameLoaderCreated`), plus the stale read above. NOT reproduced in Zen: if a black screen still happens, switch the setting `queue_tab_host` off, note exactly which action (playlist click / Next / remove / queue close) and tell the AI.
- Blocked by: the owner's live check.
- Where: loader/ZentralMediaPlayer.js (`tabHostFor`, `parkHostedBrowser`, idle teardown, `open`, `release`); extension/panels/browsers/ZentralBrowserIntegrations.uc.js (`zentralAddonHostsApi`, `hostOnly` guards); tests/video-tab-host.test.cjs.

### E01 · Hide unfinished languages from the Notes language picker
- Change: The registry offers de, en and pl, but the German table is missing 906 of the 1,066 keys English has, so picking it shows a half-English UI. Offer only complete languages; a table opts in with `complete: true` once finished (see M07).
- Gate: Polish and English stay selectable; the registry and language tests keep passing.
- Where: additional/notes/i18n/registry.js; additional/notes/i18n/de.js; tools/build-languages.cjs

### E02 · Run the undefined-name lint as a repo check
- Change: The 2026-12-12 audit found features that silently did nothing because a name did not exist (a try/catch swallowed the ReferenceError). tools/ has no lint step. Commit the ESLint config used for the audit (no-undef, use-before-define, no-dupe-keys, no-func-assign, plus the Zen chrome globals) as `tools/lint-names.cjs` and add it to the verify chain.
- Gate: Zero findings on the current tree; a known-bad snippet fails; listed in AGENTS.md next to the other chain steps.
- Where: tools/; AGENTS.md; tests/audit-2026-12-12-undefined-names.test.cjs

### E03 · Open-in-tab: setting to keep the item in the queue
- Change: The open-current-moment-in-a-tab button removes the item once the tab opened. Add a pref (default: remove, as asked) so the item can stay.
- Gate: Default unchanged; one pref registered in settings.json, layout.json, the generated preferences, the standalone preferenceOrder and the Polish table.
- Where: additional/video/ZentralVideoPreview.uc.js (queueOpenCurrentInTab); additional/video/settings.json

### E04 · Key to show or hide the Big controls
- Change: Controls are hidden by default in Big. A double-click on the picture already enters and leaves Big (bindQueueDoubleClick), so it cannot be reused; add a single key (for example C) and list it in the Big help text.
- Gate: Ignored while typing in chat or any input; no conflict with the existing Big keys.
- Where: additional/video/ZentralVideoPreview.uc.js (Big key handling, queueOwnsKeys)

### E05 · Big window: Shrink to picture
- Change: With the chat closed the window can be larger than the 16:9 picture, leaving see-through bands. Add a header action that sets the window to exactly the picture plus the frame, keeping its top-left corner.
- Gate: Never moves the window off screen; the existing Reset still undoes it; no effect while the chat is open.
- Where: additional/video/ZentralVideoPreview.uc.js (queueBigVideoBox, applyQueueBigRect)

### E06 · Fake-honesty check for lifted-function tests
- Change: tests/video-keyboard-ownership passed with a fake `queuePointerAt` that did not exist in the real code. Add one shared helper: every free name a lift-style test injects must be declared in the file it was lifted from, or be on a short list of Zen globals.
- Gate: Runs over all lift-style tests; today's tree reports only genuine Zen globals.
- Where: tests/helpers/; tests/video-*.test.cjs

### E07 · Chat layout override: Auto / Side / Below
- Change: Auto (largest picture with a readable chat) is the default for Big and fullscreen. Add an override for people who always want the chat on one side.
- Gate: Auto stays the default; the override survives restart; readable minimums (320 px side, 220 px below) still apply.
- Where: additional/video/ZentralVideoPreview.uc.js (queueChatLayout, queueChatSync); additional/video/settings.json

### E08 · Clock widget: decide the narrow face or delete it
- Change: clockPanelControls supports `wide: false`, but the sidebar column is about 179 px and the old width check was `>= 200`, so a working check would pin the cut-down face permanently. The owner confirmed the full face is better (2026-12-12), so the clock is now explicitly wide. Either design a narrow face worth having and a sensible threshold, or remove the dead branch.
- Gate: Owner decision; no behaviour change until then.
- Where: additional/widgets/ZentralWidgets.uc.js (clockPanelControls, clock create)

### M01 · Report swallowed errors when diagnostics are on
- Change: There are about 940 empty `catch (_) {}` blocks and the audit found bugs hiding in them. Add a tiny `swallow(tag, error)` helper that does nothing normally and, with the logger on, records tag, message and first stack line once per minute per tag.
- Gate: No cost with diagnostics off; the hottest ten call sites converted first; logger output never contains URLs or note text.
- Where: additional/diagnostics/ZentralLogger.uc.js; additional/video/ZentralVideoPreview.uc.js

### M02 · Real-browser layout audit for the video Big window and chat
- Change: Geometry bugs (1823x47 stage, 591x673 stage) only showed in the owner's live Zen because the video layout tests use fakes. tools/audit-notes-calendar-fit.cjs already loads the real Notes sheet in headless Chromium for many sizes; do the same for the Big window at ten window sizes, chat closed, side and below, and assert 16:9 and the readable chat minimums.
- Gate: One command; fails on a stage that is not 16:9 or a chat under the minimum; Chromium is a stand-in for Gecko layout and says so in its header.
- Where: tools/; additional/video/ZentralVideoPreview.css; tools/audit-notes-calendar-fit.cjs (pattern)

### M03 · Playlist import: longer playlists and other providers
- Change: Pasting a YouTube playlist already offers an import (queueImportPlaylist, VQ-2.4) that reads one page with a size cap, so a long playlist imports partly. Continue past the first page with a visible count and a cap, and decide whether Twitch collections are worth supporting.
- Gate: Cap stays; the import is cancellable; entries de-duplicate against the queue; nothing is fetched before the owner asks.
- Where: additional/video/ZentralVideoPreview.uc.js (queueImportPlaylist, playlistLinkNote)

### M04 · Video: send the current moment to a note
- Change: A button next to open-in-tab that appends `[title @ 12:34](link&t=754)` to a chosen note, so a place in a video can be revisited from Notes. Notes already launches embeds from a note's More menu; this is the reverse direction.
- Gate: Needs an owner-approved Notes entry point (Notes source is restricted); same time-safety rules as copy-link (no live, ads or diverged player).
- Where: additional/video/ZentralVideoPreview.uc.js; Notes integration surface

### M05 · Big player: auto-mini when Zen loses focus
- Change: When the window is not the active application or the selected tab changes, shrink Big to a corner PIP-sized window and restore it on return.
- Gate: Opt-in pref; never fights a manual resize from the last few seconds; audio is never interrupted.
- Where: additional/video/ZentralVideoPreview.uc.js (Big placement)

### M06 · Date widget: next calendar event line
- Change: The Widgets tray has Clock, Date and Weather only. Notes already has Agenda and Next days views, so the Date card can show the next event and a countdown without a new widget.
- Gate: Reads Notes calendar data through a public read-only contract (Notes source restricted); respects the 179 px width rules.
- Where: additional/widgets/ZentralWidgets.uc.js; additional/notes/calendar/ZentralNotesCalendar.js

### M07 · Finish the German Notes language
- Change: Translate the remaining 906 keys of additional/notes/i18n/de.js so German can be offered.
- Gate: Needs a native-speaker review; E01 hides it until then.
- Where: additional/notes/i18n/de.js

### H01 · Encrypted note sync through a user-chosen folder
- Change: Sync notes between machines through any folder the owner already syncs (Syncthing, Dropbox) with conflict copies, never a Zentral server.
- Gate: Needs a conflict model and an owner decision on encryption; Notes source restricted.
- Where: additional/notes/ZentralNotes.uc.js

### H02 · More chat providers
- Change: Chat exists for YouTube and Twitch, and both are recorded as unknown until tested in the owner's exact Zen build. Add providers only after those gates are closed.
- Gate: Each provider needs a security review of its embed URL; docs/video-chat-surface-contract.md stays the gate.
- Where: additional/video/; docs/video-chat-surface-contract.md

### H03 · Two-way Google Calendar sync
- Change: The calendar already imports (OW-53) and exports (T2.13) .ics; docs name a future sync. Build it on those readers, with the owner's account decision first.
- Gate: Needs an owner decision on accounts and tokens; never ships without a revoke path.
- Where: additional/notes/calendar/ZentralNotesCalendar.js

### X01 · Move heavy features out of browser chrome
- Change: The owner's Dec 5 idea: run heavy features in a separate technical tab process shown seamlessly in the sidebar, so a stuck widget cannot lag the UI. Prototype one feature first and measure before and after.
- Gate: Large cross-cutting change; owner approval per feature.
- Where: docs/PLAN_SEPARATION.md; loader/ZentralRuntime.js
