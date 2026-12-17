# TODO — ideas, easiest first

Replaces the old queue on 2026-12-12: every row of the previous list was checked by the owner and is done.

## Contract
- Rows are ordered by difficulty: **E** easy (hours), **M** medium (a day or two), **H** hard (several days or a prototype first), **X** epic.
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
- [ ] **U02** · BLOCKED · SponsorBlock and the ad blocker both work on YouTube
- [ ] **U03** · BLOCKED · Full YouTube player controls in the embed (resolution picker, SponsorBlock settings icon)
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
- Change: Owner report: SponsorBlock does nothing, while the ad blocker works. An ad blocker works on the network and needs no page script; SponsorBlock needs a content script injected into the embed (the queue embed is a bare `<browser>` loading `https://www.youtube-nocookie.com/embed/<id>` from `loader/ZentralMediaPlayer.js`, not a tab). Nothing in the repo can be run against a real profile, so the cause is MEASURED first: `tools/console/sponsorblock-probe.js` (read-only, copies its report) says whether SponsorBlock's content-script patterns match the embed URL, how the embed `<browser>` differs from a tab, and tabulates the ad blockers as the baseline. Then act on its RESULT line:
  - NO content script matches the embed URL: the host or path is what keeps it out. Options, in order: a SponsorBlock option or pattern the owner can enable; otherwise decide whether the embed may use a host the extension does match (`youtube.com/embed`) — that is a change to the embed contract (`playerURLAllowed` in `loader/ZentralMediaPlayer.js`, `cleanPlayerSrc`, the README) and needs the owner's yes first.
  - It MATCHES and the `<browser>` differs from a tab (for example `messagemanagergroup`): try the attribute the tab has on the embed `<browser>` in `loader/ZentralMediaPlayer.js` `open()`, behind a pref, and re-run the probe.
  - It MATCHES and nothing differs: the script is probably injected and finds nothing to skip (controls=0, no progress bar, `disablekb`). Next measurement is content-side, not a code change; write it as a new probe before touching the embed.
  - Not installed, private-window or quarantined: a setting for the owner, not code.
- Blocked by: the owner pasting `tools/console/sponsorblock-probe.js` in the Browser Console with the queue embed playing and sending the copied report.
- Gate: Reproduce with a failing check before changing code; both extensions active on a video from the queue embed and on a full-site tab; no new network host allowed beyond the existing embed contract.
- Where: tools/console/sponsorblock-probe.js (done, tests/sponsorblock-probe.test.cjs); loader/ZentralMediaPlayer.js (`open`); additional/video/ZentralVideoPreview.uc.js (`cleanPlayerSrc`); additional/video/README.md (embed and ad-block statements, which must be updated if behaviour changes)

### U03 · Full YouTube player controls in the embed (resolution picker, SponsorBlock settings icon)
- Change: Owner wants the embedded player to show the full YouTube player controls (resolution picker and the other player features), and the SponsorBlock settings icon to appear. Depends on U02, since the SponsorBlock icon can only show once SponsorBlock runs in the embed.
- Gate: Starts only after U02 is done. Controls come from the provider's own embed; no scraping of YouTube page internals; the README states exactly which controls the embed exposes.
- Where: additional/video/ZentralVideoPreview.uc.js; additional/video/README.md; docs/video-chat-surface-contract.md (if the embed surface changes)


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
