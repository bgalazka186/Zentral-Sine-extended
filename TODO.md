# TODO — ideas, easiest first

Replaces the old queue on 2026-12-12: every row of the previous list was checked by the owner and is done.

## Contract
- Rows are ordered by difficulty: **E** easy (hours), **M** medium (a day or two), **H** hard (several days or a prototype first), **X** epic.
- Done in code = done. The owner reports problems when seen; a report creates a new bug row.
- States: READY (actionable), BLOCKED (named dependency), HOLD (owner decision), REVIEW (needs triage).
- One task per commit. Bugs need a failing regression test first. Fakes are not Zen.
- Maximum 40 rows. Remove completed rows promptly and record one line in docs/LEGACY_done_rows.md.
- Notes source remains out of scope until the owner approves named inspection or a public contract is established.
- Run `node tools/check-todo.cjs` on every list edit and the AGENTS.md verification chain before each commit.

## List — easiest first
- [ ] **E01** · READY · Hide unfinished languages from the Notes language picker
- [ ] **E02** · READY · Run the undefined-name lint as a repo check
- [ ] **E03** · READY · Open-in-tab: setting to keep the item in the queue
- [ ] **E04** · READY · Queue length and time left
- [ ] **E05** · READY · Double-click the picture to show or hide the Big controls
- [ ] **E06** · READY · Big window: Shrink to picture
- [ ] **E07** · READY · Fake-honesty test for lifted-function tests
- [ ] **E08** · READY · Chat layout override: Auto / Side / Below
- [ ] **M01** · READY · Report swallowed errors when diagnostics are on
- [ ] **M02** · READY · Settings search across all 600+ options
- [ ] **M03** · READY · Export and import Zentral settings
- [ ] **M04** · READY · Presets: Work, Gaming, Battery
- [ ] **M05** · READY · Calendar: ICS import and export
- [ ] **M06** · READY · Video: send the current moment to a note
- [ ] **M07** · READY · Video: queue from a pasted playlist or channel page
- [ ] **M08** · READY · Big player: auto-mini when Zen loses focus
- [ ] **M09** · READY · Widgets: today's agenda and next event
- [ ] **M10** · READY · Widgets: media controls and memory meter
- [ ] **M11** · READY · Standalone update check and changelog
- [ ] **M12** · HOLD · Finish the German Notes language
- [ ] **H01** · READY · Real-Gecko layout probes in the test chain
- [ ] **H02** · READY · Automatic RAM limiter (Opera-style)
- [ ] **H03** · READY · Per-site chat for more providers
- [ ] **H04** · READY · Encrypted note sync through a user-chosen folder
- [ ] **X01** · HOLD · Move heavy features out of browser chrome

## Details

### E01 · Hide unfinished languages from the Notes language picker
- Change: The German table is missing about 900 of the 1,066 keys English has, so picking it shows a half-English UI. Offer only complete languages, and let a table opt in with a `complete: true` flag once it is finished.
- Gate: Polish and English stay selectable; the picker and the registry test keep passing.
- Where: additional/notes/i18n/registry.js; additional/notes/i18n/de.js

### E02 · Run the undefined-name lint as a repo check
- Change: The 2026-12-12 audit found five features that silently did nothing because a name did not exist (try/catch swallowed the ReferenceError). Commit the ESLint config used for the audit (no-undef, use-before-define, no-dupe-keys, no-func-assign, with the Zen chrome globals listed) as a dev tool and add `tools/lint-names.cjs` to the verify chain.
- Gate: Zero findings on the current tree; a known-bad snippet makes it fail; documented in AGENTS.md next to the other chain steps.
- Where: tools/; AGENTS.md; tests/audit-2026-12-12-undefined-names.test.cjs

### E03 · Open-in-tab: setting to keep the item in the queue
- Change: The new open-current-moment-in-a-tab button removes the item after the tab opened. Add a pref (default: remove, as asked) so the item can stay, and show the 5 s Undo toast either way.
- Gate: Default behaviour unchanged; one pref, registered in settings.json, layout.json, preferences, the standalone preferenceOrder and the Polish table.
- Where: additional/video/ZentralVideoPreview.uc.js (queueOpenCurrentInTab); additional/video/settings.json

### E04 · Queue length and time left
- Change: Show the number of items and the total remaining time under the position counter (`3 left · 1:42:10`), skipping live streams and items with no known duration.
- Gate: Counts only items whose duration is known; the line stays on one row at sidebar width.
- Where: additional/video/ZentralVideoPreview.uc.js (watchControls); additional/video/ZentralVideoPreview.css

### E05 · Double-click the picture to show or hide the Big controls
- Change: The controls are hidden by default now. A double-click on the Big picture (and the `C` key) should toggle them without reaching for the small header button.
- Gate: Does not fire while dragging or inside the chat; keyboard shortcut listed in the help overlay.
- Where: additional/video/ZentralVideoPreview.uc.js (Big keys and header toggle)

### E06 · Big window: Shrink to picture
- Change: With the chat closed the window can be wider or taller than a 16:9 picture, leaving see-through bands. Add a header action that sets the window to exactly the picture plus the frame, keeping its top-left corner.
- Gate: Never moves the window off screen; undoable by the existing Reset; no effect while the chat is open.
- Where: additional/video/ZentralVideoPreview.uc.js (queueBigVideoBox, applyQueueBigRect)

### E07 · Fake-honesty test for lifted-function tests
- Change: tests/video-keyboard-ownership passed for months with a fake `queuePointerAt` that never existed in the real code. Add one shared helper: every free name a test injects into a lifted function must exist as a declaration in the source file it was lifted from.
- Gate: Runs over all tests that use `lift(...)` helpers; the current tree reports only the names that are genuinely supplied by Zen.
- Where: tests/helpers/; tests/video-*.test.cjs

### E08 · Chat layout override: Auto / Side / Below
- Change: Auto (largest picture with a readable chat) is the default now. Add a per-window override for people who always want the chat on one side, for Big and for fullscreen.
- Gate: Auto stays the default; the override survives restart; sizes still respect the readable minimums (320 px side, 220 px below).
- Where: additional/video/ZentralVideoPreview.uc.js (queueChatLayout, queueChatSync); additional/video/settings.json

### M01 · Report swallowed errors when diagnostics are on
- Change: About 940 empty `catch (_) {}` blocks hide failures; two of the audit's bugs lived inside them. Add a tiny `swallow(tag, error)` helper that does nothing in normal use and, with the logger enabled, records tag, message and first stack line once per minute per tag.
- Gate: No cost when diagnostics are off; the first ten hottest call sites (video, widgets, panels) converted; logger output never contains URLs or note text.
- Where: additional/diagnostics/ZentralLogger.uc.js; additional/video/ZentralVideoPreview.uc.js

### M02 · Settings search across all 600+ options
- Change: The Zentral settings window has no search. Add a search box that filters rows by label, section and the Polish text, jumps to the row and highlights it.
- Gate: Works in English and Polish; keyboard accessible; no layout shift when the box is empty.
- Where: extension/settings/controllers/ZentralSettingsShell.js; extension/settings/layout.json

### M03 · Export and import Zentral settings
- Change: One JSON file with every Zentral pref that differs from its default, selectable per mod, with a preview of what an import will change before it is applied.
- Gate: Round-trips on a clean profile; never exports secrets, URLs of private feeds or note content.
- Where: extension/settings/controllers/; additional/*/preferences.json

### M04 · Presets: Work, Gaming, Battery
- Change: Named bundles of existing prefs (Boost, Hardcore, widgets refresh, video scan intervals) applied from one menu, with an undo that restores the previous values.
- Gate: Only touches prefs the mods already own; undo restores exact previous values, including unset ones.
- Where: additional/boost/; extension/performance/ZentralHardcore.uc.js

### M05 · Calendar: ICS import and export
- Change: Import an .ics file into the calendar store and export a range or a single calendar. This keeps the Google-sync door open without any account code.
- Gate: Recurrence rules, all-day items and time zones survive a round trip; unknown properties are preserved or reported, never dropped silently.
- Where: additional/notes/calendar/ZentralNotesCalendar.js

### M06 · Video: send the current moment to a note
- Change: A button next to open-in-tab that appends `[title @ 12:34](link&t=754)` to a chosen note, so a place in a video can be revisited later from Notes.
- Gate: Needs an owner-approved Notes entry point (Notes source is restricted); uses the same time-safety rules as copy-link (no live, ads or diverged player).
- Where: additional/video/ZentralVideoPreview.uc.js; Notes integration surface

### M07 · Video: queue from a pasted playlist or channel page
- Change: Paste a YouTube playlist, Twitch collection or channel URL and add every eligible item, with a cap and a progress line.
- Gate: Caps at a safe count; entries de-duplicate against the queue; nothing is fetched until the owner pastes.
- Where: additional/video/ZentralVideoPreview.uc.js (queue add path); additional/video/controllers/

### M08 · Big player: auto-mini when Zen loses focus
- Change: When the window is not the active application, or the selected tab changes, shrink Big to a corner PIP-sized window and restore it on return.
- Gate: Opt-in pref; never fights a manual resize made within the last few seconds; audio is never interrupted.
- Where: additional/video/ZentralVideoPreview.uc.js (Big placement)

### M09 · Widgets: today's agenda and next event
- Change: A sidebar widget showing the next three calendar items with a countdown, using the Agenda data already in the Notes calendar.
- Gate: Honours the widget area rules (179x301 / 179x426); no timers faster than the existing scheduler.
- Where: additional/widgets/ZentralWidgets.uc.js; additional/notes/calendar/

### M10 · Widgets: media controls and memory meter
- Change: A now-playing widget (play/pause/next for the tab that is playing) and a small RAM/CPU meter that links to Boost.
- Gate: Reads only data Zen/Boost already exposes; refresh interval is a pref with a slow default.
- Where: additional/widgets/ZentralWidgets.uc.js; additional/boost/ZentralBoost.uc.js

### M11 · Standalone update check and changelog
- Change: Each standalone mod shows its version, and a quiet once-a-day check against the repository's version file offers a changelog line when a newer one exists.
- Gate: One request per day, user can switch it off; no automatic installs.
- Where: additional/*/standalone.json; extension/settings/

### M12 · Finish the German Notes language
- Change: Translate the remaining about 900 keys of additional/notes/i18n/de.js so German can be offered in the picker.
- Gate: Needs a native-speaker review before it ships; E01 hides it until then.
- Where: additional/notes/i18n/de.js

### H01 · Real-Gecko layout probes in the test chain
- Change: Most video and panel layout tests run against fakes, so geometry bugs (the 1823x47 stage, 591x673 stage) only show in the owner's live Zen. Drive a real Firefox/Zen with Marionette to load the stylesheet, open Big at ten window sizes and assert the probe output the tools/console probes already print.
- Gate: Runs headless on one command; failing geometry blocks the chain; fakes stay for logic tests.
- Where: tools/console/; tests/; new tools/real-gecko/

### H02 · Automatic RAM limiter (Opera-style)
- Change: Optional background limit: when the browser exceeds a configured amount, unload least-recently-used tabs and isolated panels, never the playing Big video, with a one-click restore list.
- Gate: Measured first with PLAN_DIAGNOSTICS numbers; every unload is reversible; off by default.
- Where: additional/boost/ZentralBoost.uc.js; additional/tabs/unloading/

### H03 · Per-site chat for more providers
- Change: Embed live chat for providers beyond Twitch and YouTube where a safe embed URL exists, behind the same chat surface contract.
- Gate: Each provider needs a security review of its embed URL; contract in docs/video-chat-surface-contract.md stays the gate.
- Where: additional/video/; work/stream-chat-implementation-plan.md

### H04 · Encrypted note sync through a user-chosen folder
- Change: Sync notes between machines through any folder the owner already syncs (Syncthing, Dropbox) with conflict copies, never a Zentral server.
- Gate: Needs a conflict model and an owner decision on encryption; Notes source restricted.
- Where: additional/notes/ZentralNotes.uc.js

### X01 · Move heavy features out of browser chrome
- Change: The owner's Dec 5 idea: run heavy Zentral features in a separate technical tab process shown seamlessly in the sidebar, so a stuck widget cannot lag the UI and debugging gets easier.
- Gate: Needs a prototype with one feature first (stopwatch) and a measured before/after; large cross-cutting change.
- Where: docs/PLAN_SEPARATION.md; loader/ZentralRuntime.js
