# ZentralNotes — Master TODO & Roadmap

> **Read this first.** This file contains ONLY work that is still to do, in the order it should be done. Every finished (`DONE`) row lives in `docs/LEGACY_done_rows.md` and `docs/LEGACY_notes_roadmap.md`; never look there for work. Rebuilt 2026-11-14 from the old roadmap, two source-code audits (2026-11-13) and the owner's 2026-11-14 list.
>
> 1. **Do tasks in the order of the Master Order table**, top to bottom; a task's `Depends on` must be `DONE` (removed from this file) first. The blocks below follow the same order.
> 2. **Each task is a block** (`####`) with Problem, Plan (ordered sub-steps), Tests. Carried-over tasks keep their original wording under 'Current state' / 'Full specification'.
> 3. **When a task is finished: delete its block and its table row, renumber nothing (IDs are stable), append the finished row to `docs/LEGACY_done_rows.md`, and report it in the NEXT SESSION HANDOFF.** Partial work: keep the block, change `Status` to `PARTIAL` and write `DONE:` / `LEFT:`.
> 4. Owner decisions are binding (see 'Ground rules' and 'Track 2 design rules').

### ID prefixes

| Prefix                   | Meaning                                               |
| :----------------------- | :---------------------------------------------------- |
| `F0.x`                   | Test/measurement foundation                           |
| `H1.x`                   | Hardening: loops, data loss, alert storms             |
| `PF2.x`                  | Performance                                           |
| `TM3.x`                  | Time correctness (wake, DST, overdue, missed)         |
| `UI4.x`                  | Interaction safety (click, drag, keyboard, re-render) |
| `OW-xx`                  | Owner request or bug report (stable IDs)              |
| `SB6.x`                  | Zen sidebar polish                                    |
| `ST7.x`                  | Structural changes                                    |
| `T1.x`..`T4.x`, `B3.3.x` | Carried over from the previous roadmap                |
| `DOC-x`                  | Documentation that disagrees with the code            |

## Ground rules

Finished work and the long history live in `docs/LEGACY_notes_roadmap.md` and `docs/LEGACY_done_rows.md` (both frozen; the second holds every row that was DONE on 2026-11-14). Row references like "Cycle G #26" or "S6 W4" point into that file.

- Ordered by **impact on the daily user experience**, biggest first; inside a similar impact the cheaper item goes first. Re-order when the owner's priorities change.
- Everything that was listed as "verify in a real Zen" is **assumed to work** (owner decision, 2026-11-04). Do not re-add live-check items; only add one when a new Zen-only change cannot be reasoned about.
- Effort: S = under one session slice, M = one session, L = several sessions or a new subsystem.
- Never build: cloud sync inside the mod (owner: NO until the whole mod is finished); a sandboxed iframe with user JS (unsafe in chrome context); the Zen-native "Notes" folder as a Sync-excluded object (blocked, `docs/NOTES-ZEN-FOLDER-BLOCKER.md`).
- Never build (added 2026-11-07, security): raw HTML from a note reaching the chrome document (`<script>`, `<style>`, `<iframe>`, `<object>`, `<embed>`, `<video src>` or any attribute copied from the note: K12, B23); embeds from any host other than YouTube (and only through the player in row 22); code that runs inside a note (Templater-style `<% %>`, N10); text-expander words such as `;date` (N11); opening a dropped file from inside Notes (show it in the folder instead).
- Dropped on 2026-11-16, do not re-add: `T3.11` (live checks and low-value polish), `T4.4` (its premise was wrong: `stretched()` and `SLOT.quad` are live code), `AU-B2` (folded into `T3.4a`).
- Dropped on 2026-11-07, do not re-add without the owner: "panel-like options for standalone Notes: push page, reveal on hover over the top edge" (the card already has them since 3.1.28); "Open in new container on the Notes folder" (edge case, our tabs already hide the native items); "footer-counter debounce knob" (breaks the rule that a setting exists only where a person can notice a difference).
- Effort and impact columns: S = under one session slice, M = one session, L = several sessions or a new subsystem.

### Status legend (every row's Implementation Plan starts with one of these words)

| Word      | Meaning                                                     | What the AI does                                                         |
| :-------- | :---------------------------------------------------------- | :----------------------------------------------------------------------- |
| `DONE`    | Code, tests and handoff note exist in this repository.      | Nothing. Do not redo; only re-open if a test fails.                      |
| `PARTIAL` | A pure/tested part exists; the named `LEFT:` part does not. | Implement only the `LEFT:` part.                                         |
| `OPEN`    | Specified, approved by the owner, not started.              | Implement exactly as written; follow the dependency list.                |
| `PARKED`  | Idea, **not approved**.                                     | **Do not implement.** Only the owner can promote it (see _Parking lot_). |

### Rules for the AI that executes this plan (read before every task)

These apply to every row. They come from past regressions; each rule was checked against this code base (vanilla JS in a Firefox/Zen chrome window, no React, no Remark, no bundler).

1. **One row per chunk, dependencies first.** Do the lowest open row whose `Depends on` rows are `DONE`. If a row says `LEFT:`, do not touch what is `DONE`. Never start `T2.13` (ICS) before every other Track 2 row is `DONE`.
2. **Pure function first.** Write the logic as a pure function in `additional/notes/calendar/ZentralNotesCalendar.js` (or the existing pure parts), export it through the module `api` (and `__zentralNotesTestSeam.core` for `ZentralNotes.uc.js` code), write the failing test, then the code, then the UI wiring. Test file name pattern: `tests/notes-<topic>.test.cjs`; copy the style of `tests/notes-calendar-category.test.cjs`.
3. **Date keys are local and immutable.** The key of a day is the local `YYYY-MM-DD` made with `localDateKey(ms)` / `ymd(date)` from the calendar module. NEVER `toISOString().slice(0, 10)` for a day key (UTC shifts the day near midnight; a test fails if one appears). NEVER use a formatted display string (`14-11-2026`, `Reminders for 14-11-2026`) as an id, key, file name or lookup; format only when drawing (`formatDateKey`, `dateNoteTitle`). Existing date notes are found by their ISO title (`DATE_TITLE_RE`); changing how a title looks needs a migration plus a lookup that still finds old notes.
   3a. **Marker preservation.** Never strip or rewrite hidden markers when parsing or saving a note: `%%zn-item-id:...%%` (line identity), `%%not-date%%`-style ignore marks, `%%calendar%%` sections, front matter, and `<!-- r-id: UUID -->` comments if a note contains them. Removing one detaches the line from its stored item, calendar note, moved time or reminder.
4. **Never mutate stored objects in place.** `store.items`, `meta`, note objects: copy, change the copy, hand it to the store method. UI lists re-render from a fresh array.
5. **Context menus.** Every right-click handler calls `e.preventDefault()` and `e.stopPropagation()`; every menu closes on outside click, Escape, action, cancel, view switch and sheet destroy, and removes its listeners/timers (see `T2.12c1`). No MutationObservers, no global disabled-state normalizers, no document-wide polling.
6. **Listeners and timers** are created through the scope helpers (`listen`, `setTimeout`, `own`) or registered for cleanup before fallible work; after an `await`, check the scope is still active. This mod uses no `BroadcastChannel` or `WebSocket`; do not add one.
7. **Conflicts: last write wins.** Two edits of one record (calendar editor and note text, two windows) resolve with `lwwPick(local, remote)` (newer `updated`, then higher `rev`); do not invent vector clocks. Millisecond `updated` is the only clock.
8. **Do not add a setting** that nobody can notice a difference from. A new setting follows "How to add a feature (short)" below, including `tools/organize-layout-order.cjs`, `tools/build-preferences.cjs` and the drift checks.
9. **Security rules in "Never build" stay absolute** (no raw HTML from notes, no code execution in notes, no remote embeds except YouTube).
10. **Finish every chunk the same way:** run the release loop, run `node tests/run-all.cjs`, update this file (rows, handoff, version), commit the changes to Git (owner now uses Git-based AIs; do NOT create or present ZIPs unless the owner asks in chat).

11. **Tests before changes.** No change to the Zen sidebar projections without a harness test (`F0.1`), no change to a hot path (projection, scheduler, recurrence, history) without a budget test in the production call shape (`F0.2`). Record before/after numbers in the handoff.
12. **Performance rules.** Never scan all records or all items per occurrence (use indexes, see `PF2.1`); never run heavy work directly in a handler that fires on every store event (debounce, filter by event kind and id); never deep-copy with JSON round trips in loops.
13. **Sidebar safety.** Touch only tabs/folders that carry our attributes; ignore events caused by our own operations; reconcile must be idempotent (a second run on an unchanged store performs zero DOM operations); a foreign tab/folder inside a managed folder is moved out, never destroyed.
14. **Alerts.** One alert per stage per occurrence and schedule; never fire several stages in one pass (`H1.5`); alerts must survive sleep/clock changes (`TM3.1`).
15. **Owner rule reversal 2026-11-14.** In Month view a click selects the day; it does not open Day view (`OW-06`). Do not re-add the old behaviour from old rows or tests.
16. **Never hand a DOM element to `assert.equal` / `assert.deepEqual`.** When such an assertion fails, Node renders both fake DOM trees into the message and the test file never ends. Compare elements with `===` inside `assert.ok(...)` and assert on ids, labels or counts. `tests/run-all.cjs` stops a file after 5 minutes (`ZENTRAL_TEST_TIMEOUT_MS`) and reports it as failed; while writing a new test file, run it under `timeout 60 node …`.
17. **Sidebar projection & pseudo-tab regression guards (retained from `ST7.1`/`OW-18`).** Always materialize `querySelectorAll()` (`[...list]`) before calling Array methods (`NodeList` has no `.filter`/`.map`); bind NOTES/Agenda click and select handlers before fallible workspace projection sync; keep storage/data ownership separate from sidebar projection DOM movement (`syncSharedWorkspace`); exclude Notes/Agenda pseudo-tabs from normal-tab unload successors using live URI/SessionStore predicates (never cached labels/stale expandos); allow dragging ordinary web tabs out of managed folders; activate Agenda pseudo-tabs on stationary unmodified left `mouseup` with single-fire delayed-click suppression.
18. **Real Zen sidebar DOM guardrails (retained from `OW-40`).** Never short-circuit onto `document.getElementById("vertical-tabs") || ...` or `#sidebar-box` without filtering out `display: none` / `0×0` Firefox stubs — in Zen `1.24.1b+`, `#vertical-tabs` and `#sidebar-box` remain in the DOM as hidden `0×0` boxes while real tabs live under `#navigator-toolbox` → `#TabsToolbar-customization-target` → `#tabbrowser-tabs` → `zen-workspace[active]` (with off-screen inactive workspaces and `.zen-workspace-empty-space`). Any sidebar layout, anchoring, or hover change must be tested against `tests/helpers/real-zen-sidebar-dom.cjs` and keep `tests/zen-sidebar-dom-guardrails.test.cjs` green.

---

## Master Order (all remaining work)

Order = impact first (High to Low); inside the same impact the cheapest effort first (S to L); a row never comes before a row it depends on. Impact and effort: S = under one session slice, M = one session, L = several sessions.

| Order | ID          | Status    | Impact              | Effort | Depends on        | Task                                                                                                     |
| ----: | :---------- | :-------- | :------------------ | :----- | :---------------- | :------------------------------------------------------------------------------------------------------- |
|    36 | `T2.13`     | `DONE`    | Med                 | M      | all other Track 2 | ICS export/import and Google-sync groundwork (always last in Track 2)                                    |

|    88 | `OW-63`     | `DONE`    | High                | M      | 3.3.297           | Stopwatch face: clicking the running stopwatch does not go back to the clock, and on a narrow widget its text fields push the buttons out of view |
|    89 | `OW-64`     | `DONE`    | Med                 | M      | 3.3.299           | One language selector for every widget, following the Notes language until the person overrides it |
|    90 | `OW-62`     | `DONE`    | High                | S-M    | 3.3.298           | An imported .ics reminder still cannot be deleted: recreate the missing note instead of refusing |
|    91 | `OW-65`     | `DONE`    | High                | S      | 3.3.301           | Clock card: quick note under the clock by default, the stopwatch/countdown panel under it on a click, the clock no longer drawn above it, and "Wyzeruj" no longer clipped |
|    92 | `OW-66`     | `OPEN`    | Med                 | S      | —                 | The live Zen check the owner still owes `OW-58`–`OW-65`, `OW-73`–`OW-76` and `OW-80`–`OW-86`: each shipped fix confirmed in the real sidebar (no code work) |
|    93 | `OW-67`     | `DONE`    | High                | S      | —                 | Widgets stay blank after the sidebar is revealed when "pause when hidden" is off: nothing repaints an unpaused widget whose state changed while hidden |
|    94 | `OW-68`     | `DONE`    | High                | S      | —                 | Clock quick note must stay ONE line, and the Save button wins the space (the field gives ground, never the button) |
|    95 | `OW-69`     | `DONE`    | High                | S      | —                 | The quick note is optional again: one switch that hides it, remembering the choice |
|    96 | `OW-70`     | `DONE`    | High                | M      | —                 | Status widget: no battery on a desktop and no memory reading on this build — find out why, and make "this machine has no battery" quiet rather than a broken card |
|    97 | `OW-71`     | `DONE`    | Med                 | M      | —                 | Let the person order the widgets top to bottom (drag and keyboard), persisted, with the order surviving restarts |
|    98 | `OW-72`     | `DONE`    | Med                 | M      | —                 | Let the person pick the widgets' appearance (colours/contrast) so the cards stay readable in every theme |
|    99 | `OW-73`     | `DONE`    | High                | S      | —                 | All-notes toolbar: "Recent" and the Split view / Folder tree / Hide calendar buttons fit on one line but wrap to two |
|   100 | `OW-74`     | `DONE`    | High                | M      | —                 | With the calendar control strip hidden the basic controls must still be reachable, sitting right of the calendar name and left of the long month name, and outranking the name |
|   101 | `OW-75`     | `DONE`    | Med                 | M      | —                 | Re-see every calendar menu — they are unreadable: regroup by how often each option is used, move the "create … from calendar" extras under Notes "+" |
|   102 | `OW-76`     | `DONE`    | Med                 | M      | —                 | Calendar and notes must copy the style of Zentral's appearance themes by default, with extra customisation only if the person opts in |
|   103 | `OW-77`     | `DONE`    | Med                 | M      | —                 | A visual audit of every calendar/notes menu in real Chromium (the fit-audit harness) so "unreadable" is measured, not argued, and stays measured |
|   104 | `OW-78`     | `DONE`    | Med                 | S      | —                 | One theme-resolution path: the CSS `--zn-*` variables and the JS resolver must agree, so `zentral` cannot mean two different palettes |
|   105 | `OW-79`     | `DONE`    | Low-Med             | M      | —                 | More languages without code: a language file must be droppable in, and a missing translation must never show a raw key like `cal.todayBtn` |
|   106 | `OW-80`     | `DONE`    | High                | L      | —                 | Big Picture: the Notes tree must be there too, on the left edge, with all of its functions — including drag of a note into the calendar to create an item |
|   107 | `OW-81`     | `DONE`    | Med                 | S      | —                 | Quick settings: choose whether dragging a note into the calendar creates an event or a reminder by default |
|   108 | `OW-82`     | `DONE`    | High                | M      | —                 | Dragging a calendar item onto empty space asks before deleting it, with a "don't ask for 5 minutes" button — in All notes AND Big Picture |
|   109 | `OW-83`     | `DONE`    | Med                 | S      | —                 | The calendar's `‹` / `›` chevrons are small bare glyphs, not bordered pills the size of the buttons beside them |
|   110 | `OW-84`     | `DONE`    | Low                 | S      | —                 | The Notes `+` menu must not offer the same creation twice ("New reminder" and "Create timed reminder…" opened the same composer) |
|   111 | `OW-85`     | `DONE`    | High                | M      | —                 | Correction to OW-73: revert it (it targeted the Notes rows) and put the split-view / folder-tree / hide-calendar buttons in the bar under the title, above the search, where they cannot be cut by the window edge |
|   112 | `OW-86`     | `DONE`    | Med                 | M      | —                 | In the Big Picture tree a click selects (Shift/Ctrl as in the docked tree), a double click opens, and dropping several selected notes on one day asks what the drop should make |
|   113 | `OW-87`     | `DONE`    | Low                 | S      | —                 | The logger's core category must default to off in the repository, so a fresh install does not turn on a debug stream the owner already switched off locally |
|   114 | `OW-88`     | `DONE`    | High                | M      | —                 | Notes and Agenda sidebar placeholders each hold a whole content process (about 11 extra processes, half a gigabyte): keep them unloaded and every visible behaviour identical |
|   115 | `OW-89`     | `DONE`    | High                | M      | OW-88             | Boost, part one: read total browser RAM on demand, free memory losslessly, trim once after startup |
|   116 | `OW-90`     | `DONE`    | Med                 | M      | OW-89             | Boost, part two: the sidebar card and its menu (replaces the Status card) |
|   117 | `OW-91`     | `DONE`    | Med                 | L      | OW-89             | Boost, part three: unload what is not in use (normal tabs and opt-in panels), with one Restore |
|   118 | `OW-92`     | `DONE`    | Med                 | M      | OW-89             | Boost, part four: a RAM limiter with a soft and a hard mode, one-shot timers only |
|   119 | `OW-93`     | `DONE`    | Med                 | M      | OW-91             | Background mode per essential panel (live / throttled / allow sleep), so a hidden arena.ai is throttled instead of burning a core |
|   120 | `OW-94`     | `DONE`    | Med                 | L      | OW-91             | Game Mode: pause every feature's timers and keep only audible tabs and the video source active, with a stronger saver behind a second switch |
|   121 | `OW-95`     | `DONE`    | High                | M      | —                 | Weather card: more than three places, and a click that cycles Today / Tomorrow / Week instead of swapping two halves. Long press goes to the next place, a hold (or Escape) comes back to Today and the first place |
|   122 | `OW-96`     | `DONE`    | High                | L      | —                 | Calendar: a small weather symbol and temperature above the weekday name in Week view (Month view an option, off by default), a Week view that goes up to 48 days and stacks them in two rows of 24 when the pane allows, and a refresh trust that decays with how far a day is |
|   123 | `OW-97`     | `DONE`    | High                | S      | —                 | All notes: the calendar's "Go to today" and month/week buttons must be GLYPHS (calendar + dot, chevron), never words, and the header must give up its room in this order — the title first, then the long date range, then nothing — so settings and Big Picture can never be pushed out of the window. The notes tree is a pixel WIDTH the user sets and the calendar takes what is left, so stretching the window moves only the calendar |
|   124 | `OW-98`     | `DONE`    | High                | M      | —                 | Zen sidebar: a normal tab's right-click menu wins over ours on rows where a note or a reminder lives (a note inside a Zen folder is the reported case). Find out which path actually takes the event and make ours win only on our own rows, never on a plain tab |
|   125 | `OW-99`     | `DONE`    | Med                 | M      | OW-98             | "Scan all performance improvements for bugs and issues": one pass over every perf claim in the tree (the widget scheduler, the calendar fit loop, the Notes store writes, the Boost/RAM paths, the sidebar listeners) looking for the same class of bug the OW-96 `prefBool` mistake was — a guard that cannot be true, a listener that is never removed, a timer that is never cleared |
|   126 | `OW-100`    | `DONE`    | Med                 | S      | —                 | Widgets: dragging elements inside a card does nothing — either make it reorder something real or take the drag away, so the cursor and the affordance stop promising a move that never happens |
|   127 | `OW-101`    | `DONE`    | High                | S      | —                 | Notes: while writing, the note's most top bar is glued to the bottom of the space it has and is partly hidden behind the tool strip. It must sit in the middle of the space available to it |
|   128 | `OW-102`    | `DONE`    | High                | M      | —                 | Calendar: creating more than one event at once does not work — the second creation is lost, refused or overwrites the first. Find where the composer's state or the store write is shared between two creations |
|   129 | `OW-103`    | `DONE`    | High                | M      | —                 | Switching the Zentral web panel throws the person out of All notes / the calendar view: the view is reset on switch instead of being kept (or restored) where it was |
|   130 | `OW-104`    | `DONE`    | Med                 | S      | —                 | All notes / calendar: the three-dot menu on the top bar still acts on the last open note, which is confusing — it must either act on the calendar view that is showing, or say plainly which note it belongs to (and be disabled when none is open) |
|   131 | `OW-105`    | `DONE`    | High                | S      | —                 | Widgets: explicit colour values forced in settings must be applied to every widget card and its controls |
|   132 | `OW-106`    | `DONE`    | High                | S      | —                 | Notes / Calendar: opening the feature defaults to the All notes screen, not the last note opened |
|   133 | `OW-107`    | `DONE`    | High                | S-M    | —                 | Weather: audit what location data leaves the browser, where it is sent, and what permissions/consent are involved; document the actual behaviour and close any unnecessary exposure |
|   134 | `OW-123`    | `OPEN`    | High                | M      | OW-122            | After restart sometimes notes duplicate: duplicates have no title but do have a favicon and appear right under the Notes folder. Distinct from OW-122's inner-stack post-restart investigation; targeted outer-tab evidence required |
|   135 | `OW-124`    | `DONE`    | High                | M      | OW-116, OW-120    | Notes titles in the Zen sidebar can duplicate: a note named `Problemy` renders `ProblemyProblemy`. One-road label repair shipped statically; live EN/PL titles remain an OWNER GATE |
|   136 | `OW-125`    | `PARTIAL` | Med                 | S      | OW-122            | Zen `1.24.3b` compatibility audit: Firefox 160.0.1, security fixes, Boost/controls, Spaces Sync containers, copy URL of selected tabs, new-window performance, single-toolbar zoom toast. Audit report shipped; live gates remain |
|   137 | `OW-126`    | `OPEN`    | Med                 | M      | —                 | Twilight `1.25t` readiness: Little Zen window and Zen's own settings window. Audit settings/window assumptions and mods; no code change until a tagged build exposes the actual DOM |
|   138 | `OW-127`    | `DONE`    | Med                 | L      | —                 | Widget space priority: configurable order in which widgets give up space, and whether a widget may be reached by scroll or never. Needs settings, preferences, tests and readable responsive behavior. Implemented statically with two text prefs; live narrow sidebar OWNER GATE |
|   139 | `OW-128`    | `DONE`    | High                | L      | OW-107            | Weather Today view rain timing: fix “tomorrow” when rain is today; support `today`, `jutro`/`tomorrow`, `pojutrze`, `in ~45/30/15 min`, `9–15`, heavy rain and `all day`, readable at all widths/heights. Owner chose Option A; pure/static rain timing ships, live text/layout OWNER GATE |
|   140 | `OW-129`    | `DONE`    | Med                 | M      | OW-65, OW-69      | Clock quick note hidden by default; a small chevron at the clock widget's bottom-right corner opens it. Implemented statically; live click/labels OWNER GATE |
|   141 | `OW-130`    | `DONE`    | Med                 | M      | —                 | All pill menus' `toggle panel autohide`: short click hides once even with autohide off, 550 ms hold toggles the saved preference; the pin button's exact click/hold recognizer is copied and standalone Notes uses the same hold-action pattern. Live gesture OWNER GATE |
|   142 | `OW-131`    | `DONE`    | Med                 | M      | —                 | `create reminder...` view: color picker for reminder/event color, inherits category color but allows another color while keeping the category. Implemented statically as an item override; live composer OWNER GATE |
|   143 | `OW-132`    | `DONE`    | Low                 | S      | OW-131            | DEMO notes must demo per-note/reminder colors so each demo entry can be colored on its own. Implemented statically with stable distinct installer colors; live Help-folder colors OWNER GATE |
|   144 | `OW-133`    | `DONE`    | High                | M      | OW-131            | A platform picker (`input[type=color]`, `select`, date) opened in a Notes card must never outlive the card: the picked colour has to arrive and the window must keep taking clicks. Colour is chosen in one in-app well (HSL sliders + `#rrggbb` + quick colours); every involuntary teardown asks a bounded native-popup hold. Static/fake-DOM only; live colour pick and window-clicks OWNER GATE |
|   145 | `OW-134`    | `DONE`      | High                 | L       | —                  | The widgets tray was the whole idle cost: every pass rewrote `data-zw-*`, `hidden` and `--zw-card-bg` on the tray and each card even when nothing had changed, and `ensureTray()` read the tab strip's rect on every pass. Guarded writers plus a cheap-key early return; `tests/ow-134-widget-write-budget.test.cjs`. OWNER GATE: re-run the level and feature probes |
|   146 | `OW-135`    | `DONE`      | High                 | M       | OW-139             | A failed feature was dead until restart: one throw in `panels.init()` cost the row for the whole session. `retry()` (failed only, whole features only), a non-throwing fallback-poll check, and a probe that reports its own progress |
|   147 | `OW-136`    | `DONE`      | Med                  | M       | OW-137             | The tray and the Boost tile re-seated each other once per frame (two hard placement rules on one slot). Positional tray rule, strict tile rule, no re-aim. `boost-widget-coexistence` 1b/1c |
|   148 | `OW-137`    | `PARTIAL`   | Med                  | S       | OW-134             | Instrumentation only, by design: the tray carries an owner id and `ensureTray()` logs who created a tray it finds. Corrected OW-138's diagnosis; the log line is still OWNER GATE |
|   149 | `OW-138`    | `DONE`      | High                 | M       | OW-137             | The two real movers: a wrong bitmask and a self-anchor. Corrects OW-137 — the node name proved re-creation, not a move |
|   150 | `OW-139`    | `DONE`      | High                 | M       | OW-135             | `panels` was deadlocked by its own parts; the activation sweep now names which part blocked and why (`panel-styles=missing`), and the probe requests one retry per refused row |
|   151 | `OW-140`    | `DONE`      | High                 | L       | OW-134             | The idle loop is gone and off-level costs what off-level should. Corrects OW-138's second fix |
|   152 | `OW-141`    | `DONE`      | Med                  | S       | —                  | Nothing added for measuring runs in the background (owner rule made structural) |
|   153 | `OW-142`    | `DONE`      | Med                  | S       | —                  | The suite is green and `docs/TESTS_BASELINE.json` now says WHAT changed: NEW, fixed and regressed files by name, `--save` owns the record |
|   154 | `OW-143`    | `DONE`      | Med                  | M       | OW-141             | `tools/console/doctor.js`: a read-only state report for the live window (features, runtime, tray, skipped windows) |
|   155 | `OW-144`    | `DONE`      | High                 | M       | OW-134             | `panel-enhancements` wrote ~98 mutations/s on every animation frame; every write now compares first, and the Little Zen stylesheet leak is closed via `ZentralSkippedWindow`. `tests/ow-144-panel-enhancements-write-budget.test.cjs` |
|   156 | `OW-145`    | `DONE`      | High                 | M       | OW-139             | `panels` resumes on its own: `suspend()` now resets the parts it owns (keyed on the real catalog's `contextDependencies`). Corrected twice; `tests/hardcore-startup-gate`, `tests/ow-145` |
|   157 | `OW-146`    | `DONE`      | Med                  | S       | OW-144             | Notes' pseudo tabs and folder leave with Notes: unload runs `zenTeardown()` (`zenApi.removeAll()`), not just `bindZen(false)`. `tests/ow-146-notes-unload-retires-sidebar.test.cjs` |
|   158 | `OW-147`    | `DONE`      | Med                  | S       | OW-144             | The hover-reveal button is written only when it changes (nine unguarded writes per call, two of them named by the owner's probe). `tests/ow-147-hover-button-write-budget.test.cjs` |
|   159 | `OW-148`    | `DONE`      | High                 | M       | OW-144             | Sidebar reminders were painted from a frozen snapshot, and that snapshot's `x.color` was the fully resolved colour, which masked note and category forever. Colour is resolved live through a `colorOf` option threaded to the projector; the signature includes it. `tests/ow-148-agenda-colour-sync.test.cjs` |
|   160 | `OW-149`    | `DONE`      | Med                  | M       | —                  | Export a note together with its pictures (§3.1): the export zip wrote `.md` files only, so every picture link was broken. Referenced pictures are now packed under `assets/<note id>/<file>`, read through the store's allow-listed reader, skipped and reported when missing or too large. `tests/notes-export-zip-pictures.test.cjs` |
|   161 | `OW-150`    | `DONE`      | Med                  | M       | OW-149             | The single self-contained page the owner chose: one `.html` with its pictures inlined as `data:` URIs, per note or one page per note inside a zip. Pure base64/data-URI/inliner helpers, the HTML renderer able to draw asset pictures, 11 cases in `tests/notes-export-zip-pictures.test.cjs`. OWNER GATE: open a saved page in a browser |
|   162 | `OW-151`    | `DONE`      | Med                  | S       | OW-150             | Print / Save as PDF now prints the note's own pictures: the same oversight as the zip — `printNote` wrote the plain HTML export, which shows `[picture: …]`. Embedding is required, not optional (the page lives in the temp folder), so it reuses the single-file builder; originals are embedded, +33 % size; an unreadable picture prints as the labelled placeholder, never a dead `src` |


---

## Task blocks (same order as the Master Order)

### RAM plan (`OW-87`–`OW-94`) — source: `docs/PLAN_CODING_AGENT.md`

The owner measured his own browser (2026-11-18) and wrote the plan himself with an AI: the whole window including
every Zentral script and DOM is about 49 MB, so **the code is not the problem and nothing here refactors for size**.
What costs RAM is (a) about eleven Notes/Agenda placeholder tabs, each holding a content process of 43–51 MB, and
(b) real heavy pages (Messenger ≈0.9 GB, arena.ai ≈0.9 GB, WhatsApp ≈0.75 GB, an idle YouTube ≈1.1 GB) which the mod
can only unload or throttle on demand. The full task text, owner gates and the do-not list live in that file; these
blocks are the roadmap-sized version of it. Order is fixed: `OW-87` → `OW-88` → `OW-89` → `OW-90` → `OW-91` → `OW-92`
→ `OW-93` → `OW-94`. Every row keeps the plan's kill-switch rule (default ON = new behaviour, off = exactly today),
adds `tests/<id>.test.cjs`, and writes one line into `docs/perf-results.md` with effect "not measured".

#### `OW-87` — The core logger category is off in the repository too

**Status:** `DONE` (3.3.315) · **Impact:** Low · **Effort:** S · **Source:** `docs/PLAN_CODING_AGENT.md` task B0

**Problem:** the owner already switched `zen.workspace.zentral.debug.core` off on his machine, but the repository shipped
it as `true` in `additional/diagnostics/settings.json`, in the settings preset `extension/settings/recommended.json`
and in `ZentralShared`'s fallback table, so every fresh install turned a debug stream back on — and the settings dialog
hard-set it to `true` on save.

**Done at 3.3.315** — the default is `false` in the schema, the preset and Core's fallback table (so `preferences.json`
rebuilt to `false` as well); the logger's `isModuleEnabled` no longer short-circuits `core` to `true`, so the category
follows its own pref like every other one — without that, the owner's local `false` and the new switch would both have
been decorative; and the settings row is a real switch that loads from and saves to the pref instead of a checked,
`disabled` control that re-forced `true` on every save. `zen.workspace.zentral.modules.logger.enabled` is untouched, by
the plan's own instruction. `tests/ow-87-debug-core-default.test.cjs` (6 tests) pins all four places, and
`tests/diagnostics-logger.test.cjs` grew the two cases that prove core is now switch-governed.

#### `OW-88` — Notes/Agenda placeholders must not hold a content process

**Status:** `DONE` (3.3.317) · **Impact:** High · **Effort:** M · **Source:** `docs/PLAN_CODING_AGENT.md` task B1

**Done at 3.3.317** — implemented exactly as written below, plus the three defects the tests found on the way.

`parkPseudoTab(tab)` discards a placeholder and returns the reason it did not (`pref-off`, `disconnected`, `off`,
`already-pending`, `selected`, `busy`, `not-a-placeholder`, `no-discard`, `failed`), so the guard table is testable
rather than implied. It is called from a deferred task for every tab `zenNewTab`/`agendaNewTab` finished marking and
pinning, for every placeholder `onPseudoTabRestored` sees, and right after both deferred hand-backs in `onZenSelect`.
The discard opens the existing `zenEventsIgnored()` quiet window, so the `TabBrowserDiscarded` it causes cannot start a
projection repair run.

Three things the first draft got wrong, each now pinned by a test: (a) one coalesced timer parked only the LAST of the
tabs a projection run created — a queue drained by one task parks all of them (twenty placeholders → twenty discards);
(b) a click answers with an activation that is still running, so the first parking attempt legitimately says `busy` and
the row stayed loaded — there is now a bounded retry (three tries, 2.5 s apart, no polling); (c) parking at 0 ms/400 ms
collided with the existing 0 ms interaction tasks and turned six passing Notes tests red — the parking delays are
1200 ms and 2500 ms, deliberately away from every delay the sheet already uses (0/16/50/60/300/500/1000/6000/6500/
90000), because a test that fires one timer by its delay must not hit ours.

Pref `zen.workspace.zentral.notes.park_pseudo_tabs` (default on) is declared in `additional/notes/settings.json`, the
layout order, the standalone list and the in-app list (a **Memory** heading, translated in `en` and `pl`), and it is
read live. `tests/ow-88-park-pseudo-tabs.test.cjs` (8 tests) drives the guards, the kill switch, the click path, a
restored placeholder, the quiet window, the bounded retry and an Agenda row. Full suite 247/247.

**OWNER GATE (three checks, in the real sidebar):** (1) opening a note and an agenda item from the sidebar still works;
(2) labels and icons stay; (3) About:Memory or D1 shows the number of `web` processes down from about 11 to 1–2. If
anything breaks, the fix is to switch the kill-switch pref off (old behaviour exactly), not to patch around it.

**Problem:** `about:blank#zn-note:<id>` and `about:blank#zn-agenda-<key>` are created as live tabs, so each one loads a
content process (~50 MB) for a page that only exists to be a sidebar row.

**Plan (symbols in `additional/notes/ZentralNotes.uc.js`):** `parkPseudoTab(tab)` = `discardBrowser(tab, true)` in
`try/catch`, skipped when the tab is disconnected, selected, `zenBusy`, already `pending`, or not a placeholder; called
from a scope `setTimeout(…, 0)` after `addManagedPseudoTab`'s callers finish marking/pinning, after
`onPseudoTabRestored`, and right after the deferred hand-back in `onZenSelect`/`activateZenTab`; wrapped in the
existing `zenEventsIgnored()` quiet window. Pref `zen.workspace.zentral.notes.park_pseudo_tabs` (default `true`) in the
Notes settings Advanced section: "Keep sidebar note/agenda placeholders unloaded (saves memory)".
Never touch a real note tab or a non-placeholder tab; never re-select inside Zen's own `TabSelect` dispatch.

**Tests:** 20 placeholders → 20 discards after the creator returns; selected/busy/pending/disconnected skipped;
kill-switch off → zero calls; a click still opens the note, hands selection back, then parks again; the existing
Notes tests pass unchanged. **Owner gate:** a note and an agenda item still open from the sidebar, labels/icons stay,
`about:memory` / D1 shows `web` processes down from ~11 to 1–2.

#### `OW-89` — Boost core: memory meter, Level 1, post-startup trim — `DONE` (3.3.318)

**Shipped:** `additional/boost/` (`ZentralBoost.uc.js`, `settings.json`, `standalone.json`, `README.md`, generated
standalone set), catalog entry `boost` beside `tab-unload`, category `boost` · section `Memory` in the Sine settings
page (after `startup`). `memoryMB()` = parent + every child `memory`, MB, `null` when the build cannot answer, one
warning and the meter turns itself off while "free memory" keeps working; `runLevel1()` = reporter manager
`minimizeMemoryUsage({run})` → `forceGC()` → `forceCC()` (each in `try/catch`, `by` reports `minimize` or
`gc-cc-only`) → after reading 3 s later, `{beforeMB, afterMB, freedMB, by}`, one run at a time, nothing closed or
unloaded; the post-startup trim = one Level 1 per browser start, after session restore, 90 s without input, nothing
audible/playing, through `requestIdleCallback`, with a 6-minute hard ceiling and one one-shot timer that input
re-arms. Sampling only while someone holds it (`startSampling`/`stopSampling`, 2 s, two users max), no `setInterval`
anywhere. Prefs `zen.workspace.zentral.boost.enabled` and `...boost.startup_trim` (both `true`, read live).
`destroy()` cancels every timer, listener and idle callback and removes `window.ZentralBoost`.
**Tests:** `tests/ow-89-boost-core.test.cjs` (14) runs the real module in a fake chrome window. **Deviations:** the
startup barrier is the session-restore promise plus the runtime's own native-ready ordering, because the standalone
shim does not provide `whenNativeReady` (`build-standalone.cjs` rejects it by name). **Open for the owner:** one live
check — RAM number matches about:memory, one trim at startup, `state()` shows `trimDone` (kill switch = pref off).

**Plan:** new module `additional/boost/` (id `boost`), same file set as `additional/tabs/unloading/`, catalog entry
beside `tab-unload`. `memoryMB()` sums `memory` over the parent and all `children` of
`ChromeUtils.requestProcInfo()`, sampled only on demand (popup open: 2 s; limiter: per `OW-92`). Level 1 =
`minimizeMemoryUsage()` on the reporter manager, then `forceGC()`, `forceCC()` in `try/catch`, returning
`{beforeMB, afterMB, freedMB}` measured ~3 s later — nothing is closed, unloaded or reloaded. Post-startup trim runs
Level 1 once per browser start, after session restore and the Startup module, 90 s without user input and no audible
media, through one `setTimeout` chain plus `requestIdleCallback` — never polling. Pref
`zen.workspace.zentral.boost.startup_trim` (default `true`). Public API `window.ZentralBoost` with `runLevel1()`,
`memoryMB()`, `onChange(cb)`.

**Tests:** Level 1 calls the manager once and returns the measured numbers; the trim runs once, never while media
plays or input is recent; the kill-switch is respected; destroy cancels pending timers.

#### `OW-90` — The Boost widget replaces the Status widget — `DONE` (3.3.320)

**Shipped:** widget `boost` in `additional/widgets/ZentralWidgets.uc.js` beside the Clock and Date cards, and the
`status` card **removed** (registration, prefs `status.enabled`/`show_battery`/`show_memory`, its pure helpers, its CSS
and its settings section are all gone). The compact card shows the reading as `512 MB` / `1.4 GB` with a dash when the
build cannot measure; a click runs `runLevel1()` and toasts `Freed X MB` (4 s, `role="status"`, theme-aware, the
module's own `widgetToast` element), refusing a second run while one is in flight; the arrow opens a menu that expands
the card inline (no `z-index`, keeping the shell's normal-flow rule) with **Free memory (light)** working and **deep** /
**Restore** greyed with tooltips until OW-91. The card reads nothing from the platform itself — `additional/boost/` owns
the reading — and hears values through `onChange`, so it has no cadence of its own (`refreshMs: 0`). Pref
`zen.workspace.zentral.widgets.boost.enabled` (default `true`), section **Boost** (was **Status**), the tray's
`pause_when_hidden` applies as for every card, a missing module leaves a dash and an inert card, and a legacy
`status.enabled` owner is carried over to Boost once (`adoptLegacyStatusCard`, declared in `externalPrefs`).
Destroy unsubscribes from the module. The shared toast moved 5 s → 4 s (the plan's number for this card).
**Tests:** `tests/widgets-status.test.cjs` rewritten as the Boost card's rules (10), new
`tests/widgets-boost-card.test.cjs` (7, live: click → `runLevel1` once, toast, menu, greyed entries, Escape/outside
close, unsubscribe on destroy, missing module, no Status card), `tests/widgets-language.test.cjs` (Boost's words in
both languages), `tests/widgets-owner-reports.test.cjs` (OW-70/OW-71 follow the card that now exists).
**Owner gate:** the card is visible with a real number, a click frees memory and toasts it, and the old Status card is
gone (kill switch = the pref above).

**Plan:** register widget `boost` in `additional/widgets/ZentralWidgets.uc.js` and **remove the `status` widget**
(the owner's words: it replaces it) — the memory reading moves into Boost, the battery reading is dropped with the
card, since a desktop has none (`OW-70`). Compact tile "Boost" with the last RAM number (updates only while the
popup is open), left click runs Level 1 and toasts "Freed X MB", right click/arrow opens "Free memory (light)" plus
greyed entries for `OW-91`/`OW-92`. A self-contained toast (4 s, accessible, theme-aware, no cross-module
dependency). Pref `zen.workspace.zentral.widgets.boost.enabled` (default `true`); honours the tray's
`pause_when_hidden`; works with the tray absent (API + shortcut only, documented in the module README).

**Tests:** `registerWidget` called once and never for `status`; a click calls `runLevel1`; popup open/close
starts/stops the 2 s sampler; destruction stops it.

#### `OW-91` — Unload what is not in use, with Restore — `DONE` (3.3.322)

**Shipped:** the shared table is `loader/ZentralTabPolicy.js` (loaded by the runtime, embedded verbatim into the two
standalone builds through the new `sharedSources` manifest key). It answers `isUnloadable(tab, ctx)` with a **named
reason** for every never-rule — selected, addon host, Notes/Agenda placeholder, hidden panel host, audible, sharing,
picture-in-picture, video-preview source, already pending/discarded/dormant, pinned and Essential unless
`boost.keep_pinned` — plus `isSuccessorCandidate` and `byOldestFirst`. `TabUnload` now calls it (behaviour unchanged,
its own tests untouched). `runLevel2()` = Level 1's free-memory work plus eligible tabs oldest-first plus the panel
records whose own mode is `asleep-allowed`, through `explicitUnloadTabs` with the `discardBrowser` fallback, never
closing anything and never moving the selection. `undoState` (cap 50) + `restore()`: panels wake immediately, tabs
reload on click, the record dies with the session. Panel records carry `backgroundMode` (`live` default, `throttled`,
`asleep-allowed`) saved through `saveEssentialSettings` and restored with the record; the tile's own context menu
grows a **Background mode** submenu. The widget's deep and Restore entries are real now (Restore is greyed exactly
when nothing is asleep, deep exactly when the policy is missing). The shortcut (`boost.shortcut`, empty by default,
two keys minimum, read live) runs the light pass only. A standalone build declares `fullPackOnly: ["Zentral"]` for
the guarded panel layer (tabs only, no panels).
**Tests:** `tests/ow-91-boost-deep.test.cjs` (14): the policy table row by row, ordering, Level 2 against a fake
browser, pinned opt-in, panel modes + Restore, missing policy, undo cap, shortcut parsing and firing.
**Owner gate:** a deep run from the widget menu puts old tabs to sleep, Restore wakes the panels, the tile menu's
three modes stick across a restart, and nothing audible or selected is ever touched.

**Plan:** extract `isNormalTabAlreadyUnloaded` / `isSuccessorCandidate` / host-tab exclusion from
`additional/tabs/unloading/ZentralTabUnload.uc.js` into a shared `ZentralTabPolicy.isUnloadable(tab, ctx)` used by
both modules (TabUnload's behaviour unchanged). Never unload: the selected tab, a Zentral host tab, a playing tab
(`soundPlaying`), a sharing tab (`_sharingState`), a picture-in-picture tab, the video preview's source tab, an
already `pending` tab; pinned/essential only when `zen.workspace.zentral.boost.keep_pinned` (default `false`).
Essential-panel records get `backgroundMode` (`live` default | `throttled` | `asleep-allowed`) saved with the app
settings; Level 2 = Level 1 + eligible tabs oldest-`lastAccessed` first + sleeping only `asleep-allowed` records via
`explicitUnloadTabs`, waking through `loadEssentialInBackground(record, true)`. `undoState` (cap 50) feeds a
"Restore" entry and the toast after a deep run. Menu entries "Free memory (deep)" / "Restore"; shortcut pref
`zen.workspace.zentral.boost.shortcut` (default empty) following `extension/panels/interaction/ZentralAppShortcuts.js`.

**Tests:** the policy table for every never rule; Level 2 never touches selected/audible/PiP/video-source; the three
background modes; Restore wakes exactly what was slept; TabUnload tests unchanged.

#### `OW-92` — The RAM limiter — `DONE` (3.3.323)

**Shipped:** `decideLimiter()` is a pure function of the numbers (hysteresis: slow 60 s cadence, 10 s above 70 % of
the limit; cooldown; soft vs hard; no-reading; junk settings fall back to 4096 MB / soft / 60 s / 85 %). The live
chain is one one-shot timer re-armed per tick, started and stopped by its pref, gone on `destroy`; a hard run calls
the OW-91 deep pass in batches of three, re-samples after each, stops at `limit_mb × target_pct / 100` or when
nothing eligible is left, and is bounded to 12 rounds so a page that refuses to sleep cannot spin it. Still above the
limit with nothing eligible: at most one line per ten minutes. Prefs `limit_enabled` (false), `limit_mb` (4096),
`limit_mode` (soft), `limit_cooldown_s` (60), `limit_target_pct` (85) in a new **Limiter** section; the widget toasts
a soft notice, a finished hard run and the nag through `onLimiterEvent`. The README states plainly that a real
per-process memory cap is impossible from browser-window JS — the limiter works by putting tabs and panels to sleep.
**Tests:** `tests/ow-92-boost-limiter.test.cjs` (11: the state table, the live chain, soft vs hard, batching and the
bound, re-arm, destroy, every pref declared, the README's honesty) + the widget's limiter toast in
`tests/widgets-boost-card.test.cjs`.
**Owner gate:** switch the limiter on with a low limit and watch a soft notice, then a hard run in batches, then the
cooldown holding; nothing audible or selected is ever unloaded.

**Plan:** prefs `zen.workspace.zentral.boost.limit_enabled` (`false`), `limit_mb` (4096), `limit_mode` (`soft` |
`hard`), `limit_cooldown_s` (60), `limit_target_pct` (85). One-shot timers only: sample every 60 s, every 10 s above
70 % of the limit; above the limit `soft` toasts with "Free now", `hard` runs Level 2 in batches of three tabs,
re-samples, stops at `limit_mb * target_pct / 100` or when nothing is eligible, then one result toast; never inside
the cooldown; still above with nothing eligible = one toast per 10 minutes. The README says plainly that a real
per-process cap is impossible from JS.

**Tests:** the state machine — hysteresis, cooldown, no repeat, soft vs hard, nothing eligible.

#### `OW-93` — Background mode `throttled` for essential panels — `DONE` (3.3.323)

**Shipped:** the `throttled` mode finally has behaviour. In `syncAppPanelBrowserActivity`
(`extension/panels/browsers/ZentralBrowserIntegrations.uc.js`) a record whose `backgroundMode` is `throttled` is active
only while it is visible: hidden it gets `docShellIsActive = false` and `renderLayers = false`, so Gecko throttles its
timers and animations while the browser stays loaded (sockets, title/badge events still work). `live` records — and
every record written before this setting, and `asleep-allowed` records — keep exactly today's `visible || notifications`
rule. The preload path in `ZentralCornerPanels.uc.js` no longer forces such a record active, and the tile menu's mode
switch calls `syncAppPanelBrowserActivity()` so a change applies on the spot rather than at the next panel open.
**Tests:** `tests/ow-93-panel-throttle.test.cjs` (8): `syncAppPanelBrowserActivity` lifted from the shipped file and run
against fake browsers — live unchanged (including a hidden preload), throttled inactive/active by visibility, hidden
throttled preload throttled, `asleep-allowed` treated as live, records without a mode, the preload guard, immediate
apply, and save/restore of the value.
**OWNER GATE:** the owner sets arena.ai to `throttled` first; Messenger/WhatsApp stay `live` unless the owner tests and
agrees.

**Plan:** preloaded panel browsers are kept `docShellIsActive = true` in `syncAppPanelBrowserActivity`
(`extension/panels/browsers/ZentralBrowserIntegrations.uc.js`) and the corner-tile equivalent, which is why a hidden
arena.ai burns about 35 % of a core. For records with `backgroundMode === "throttled"`: while the panel is hidden,
`docShellIsActive = false` and `renderLayers = false`; restored when shown. The browser stays loaded, so sockets and
title/badge events keep working. `live` records keep exactly today's behaviour.

**Tests:** `live` unchanged; `throttled` inactive while hidden and active while shown; a runtime mode switch applies
immediately. **Owner gate:** the owner sets arena.ai to `throttled` first; Messenger and WhatsApp stay `live` until he
tests and agrees.

#### `OW-94` — Game Mode and the pause state — `DONE` (3.3.324)

**Shipped:** `loader/ZentralPerformanceSwitch.js` is the pause switch, published as `ZentralRuntime.performance`
(`isPaused`, `setPaused`, `toggle`, `subscribe`/`onChange`, `snapshot`), created before the runtime object that
publishes it and also provided by the standalone shim. Five repeating features subscribe and skip work while paused:
the video preview's discovery interval (`scanIntervalMs()` returns 0, which the file already read as "no interval"),
the widget scheduler (a second `held` flag, kept apart from the sidebar-fold setting so ending a game cannot un-pause a
folded sidebar), the RSS scan, Notes' minute wake (resumed with `check("wake")`, which fires what came due) and the
panel fallback poll. Game Mode (`zen.workspace.zentral.boost.game_mode`) is a toggle that runs Level 2, pauses every
subscriber, and sets `docShellIsActive = false` + `renderLayers = false` on every tab and panel browser except an
audible tab, the video preview's source tab and the selected tab. "Stronger saver"
(`zen.workspace.zentral.boost.stronger_saver`, OFF) runs the deep pass with every panel mode opened up, so `live`
records (WhatsApp, Messenger) are slept and land in `undoState` for Restore. Turning it off puts back what it changed,
reactivates the selected tab, and lets the rest reload lazily; destroying the window while on runs the same off-path.
**Also fixed here:** `window.Zentral.Panels` was **never published** by the runtime, so every panel step in Boost
(`runLevel2`'s panel half, `setBackgroundMode`, Restore's `loadEssentialInBackground`) had been silently doing
nothing — a getter on `window.Zentral` now returns the live `panelContext`. Also: the switch creation first landed
*after* the runtime literal that reads it, which is a temporal-dead-zone error at startup; the test that caught it is
the one asserting creation order.
**Tests:** `tests/ow-94-game-mode.test.cjs` (12) — the switch on its own, the runtime wiring, one row per subscribing
feature, the video pause path proving it touches no playback call, Notes' resume, the exemptions, Stronger saver's
single open-modes caller, restore-selected-only, and the two prefs; `tests/ow-94-game-mode-run.test.cjs` (7) — the
module booted against a fake `gBrowser`, proving an idle tab goes inactive while a podcast does not, off restores it,
the switch paused and resumed, the pref-at-start path, teardown, and the API.
**OWNER GATE:** play a video in the sidebar preview, switch Game Mode on, confirm the video keeps playing and the
podcast tab keeps playing; then switch it off and confirm the selected tab is active again.

**Plan:**

**Plan:** `ZentralRuntime.performance = { paused, setPaused(bool), onChange(cb) }`; paused features skip work and
re-arm on resume (video preview timers, widget refresh, RSS scan, Notes minute wake, panel fallback poll) through the
scope helpers. Level 3 "Game Mode" = Level 2 + pause + `docShellIsActive = false` / `renderLayers = false` on every
kept browser except audible tabs and the Big Picture video source. A separate "Stronger saver" toggle also sleeps
`live`/`throttled` records (WhatsApp, Messenger) and is **off** by default; when on it fills `undoState` so Restore
brings them back. Turning Game Mode off resumes and restores activity for the selected tab only; everything else
reloads lazily. Kill-switch pref `zen.workspace.zentral.boost.game_mode` is the toggle itself.

**Tests:** pause propagates to each subscribed feature; exempt tabs stay active; toggle off restores; Restore after
Stronger saver wakes records. **Owner gate:** a video played in the sidebar preview still plays with Game Mode on.

#### `T2.13a` — Holidays and the future Google Calendar sync/import

**Status:** `DONE` (3.3.310) · **Impact:** Med · **Effort:** S-M · **Depends on:** OW-44, T2.13 · **Source:** owner 2026-11-17

**Problem:** the owner's question — Google Calendar shows its own holiday calendars and today we do not know what would happen if a review of `T2.13` (ICS/Google groundwork) starts importing them.

**Plan (do this in order):**
1. Decide and write down (in the archived row, not in code first): **holiday sets stay local and are never imported**. A Google holiday calendar arrives as an ordinary read-only calendar of events; imported holiday events keep their own `uid`/`etag` and are never merged into a local set, because a local set is rule-computed and a set's year can be edited in `HOLIDAY_TABLE` (`OW-45`).
2. `toGoogle`/`fromGoogle` keep holiday entries out of the item store; no holiday data is written to a synced item's `extendedProperties` (`fromGoogle` already only reads `zentral_*` private fields).
3. When `T2.13` is implemented, imported all-day events whose source calendar is a known holiday feed are shown with a neutral "imported holiday" look instead of tinting the day as a work-free day, so a synced holiday week never silently changes work-free shading.
4. The settings dialog gets one line saying holidays are local and never synced.

**Tests / done when:** an imported holiday-like all-day event does not become a local holiday, `isWorkFree` is unchanged by it, and the local holiday sets still work with the import off.

**Done at 3.3.310** — the owner unblocked this row himself ("`T2.13a` is not blocked, go on work in loop"). All four
plan steps, in the order the plan asked for:

1. **Holiday sets stay local, and it is structural, not a promise.** `isWorkFree(day, prefs, lang)` takes prefs only —
   it has no parameter through which an item could arrive, so an imported event cannot reach the work-free answer even
   by accident. The test states this as the signature (`isWorkFree.length === 2`) so a future "just one more argument"
   fails loudly instead of quietly.
2. **A feed is recognised by the file, not by the event text.** `holidayFeedName` / `holidayFeedOf` read the file's
   `X-WR-CALNAME` (Google names its feeds "Holidays in Poland"; the URL form `…#holiday@group…` is matched too). The
   over-marking direction is deliberate: a calendar called "Holiday planning" is marked imported, which is quiet, while
   under-marking would be a silent day off.
3. **The look is imported, never work-free.** `markImportedHoliday` writes `x.icsHolidayFeed` + `x.icsHolidayName` on
   **all-day, non-reminder `.ics` items only**; `importedHolidayAttrs` turns that into the `is-imported-holiday` class
   and a `data-imported-holiday` naming the feed. The CSS paints it with a neutral `currentColor` edge and a dashed
   item border — it is asserted **not** to appear in the work-free or holiday tint rules, so a subscribed holiday week
   can never look like a day off this calendar decided on. Both the item button (Week/Day/Agenda) and the Month cell
   carry it.
4. **Two places say so in words.** The import card gains a line naming the feed and explaining that its days arrive as
   ordinary events; the holidays settings dialog gains `cal.holidays.importedNote` — "these holidays are local to Notes
   and are never synced". Both strings exist in en and pl, and the test fails if either key goes missing.

**No etag churn:** the two marks are kept by `cleanItem` only when present and only on `src: "ics"` items, so a file
that is not a holiday feed imports byte-identically to before, and a store that never saw one serialises and hashes
exactly as it did.

**Tests:** `tests/notes-calendar-imported-holidays.test.cjs` (14). The live one drives a real sheet (fake DOM, real
store, real module) through the actual `planIcsImport` → `store.items.upsert` → render path and asserts the mark lands
on `2026-11-01` and `2026-11-11` and on no other cell — verified by deliberately disabling the render call and watching
the test fail (1 negative check, not a claim). The harness the holiday tests share was extracted to
`tests/helpers/holiday-harness.cjs` so `notes-calendar-holidays.test.cjs` and this file cannot drift apart.

#### `T2.13` — ICS export/import and Google-sync groundwork (always last in Track 2)

**Status:** `DONE` (3.3.309) · **Impact:** Med · **Effort:** M · **Source:** carried over from the previous roadmap (unchanged requirement)

**Current state and what is LEFT:** **DO NOT BEGIN UNTIL EVERY OTHER TRACK 2 ROW IS `DONE`.** Local `.ics` export/import with stable `uid` / `etag` / `updated`, `syncState`, and RRULE serialization.

**Progress:** the **import** half shipped ahead of this row as the owner's `OW-53` (3.3.280): `parseIcs` / `icsToItem` /
`planIcsImport` in the calendar module, with stable `x.icsUid`, `EXDATE` and the `RRULE` subset, and a card in Calendar →
Tools. **Finished at 3.3.309** — the three things that were LEFT, each verified rather than assumed:

1. **The writer.** `icsFromItems(items, {now, name, uidFor, prodId})` in the calendar module emits a full `VCALENDAR`
   (`VERSION`, `PRODID`, `CALSCALE`, `METHOD`, `X-WR-CALNAME`), one `VEVENT` per item with `UID`, `DTSTAMP`, `CREATED`,
   `DTSTART`/`DTEND`, `SUMMARY`, `DESCRIPTION`, `LOCATION`, `STATUS`, `RRULE`/`EXDATE` verbatim from the reader's own
   subset, and a `VALARM` for a reminder. Lines are CRLF and folded at **75 UTF-8 octets** — folding counts octets, not
   characters, so a 4-octet emoji is never cut in half (pinned). `DTSTART;TZID=` is written in the item's own zone and
   the wall clock is derived through `Intl`, so the instant round-trips: 09:00Z in `Europe/Warsaw` goes out as
   `20261118T100000` and comes back as 09:00Z. All-day uses `DTEND;VALUE=DATE` one day **after** the last day, which is
   what the reader expects. A timed event with no end gets the default duration. **Identity is the point:** an item's
   own `x.icsUid` is reused, and an item that never came from a file gets `<id>@zentral-notes` — never the clock, so the
   same item exported twice has the same UID and a re-import updates instead of duplicating. A cancelled import
   (`x.icsCancelled`) is filtered out **in the writer**, not in the card, so no caller can resurrect a cancelled event.
2. **`syncState` per item.** `x.syncedEtag` (the etag the other side holds) plus `x.syncedDeleted` give
   `syncStateOf(item)` → `new` / `changed` / `clean` / `deleted`; `markSynced(item, remoteEtag)` and
   `markSyncedDeleted(item)` write that bookkeeping; `syncPlan(items)` groups a whole calendar and counts what a pass has
   to push. Both fields are kept by `cleanItem` **only when present**, by the same rule as item colour, so an item that
   never synced serialises and hashes exactly as before — no etag churn (pinned). Nothing in this layer touches a
   network: it is what a sync reads, not the sync.
3. **The round-trip fixture.** `tests/notes-ics-export.test.cjs` (12 assertions) takes the **OW-53 import fixture** —
   Google-shaped, folded, escaped, with a `TZID` event, an all-day event, a weekly `RRULE` + `EXDATE`, a `VALARM` and a
   cancelled event — imports it, exports it, imports that back, and asserts the two calendars agree on every field that
   carries meaning (start instant, end, summary, description, location, recurrence, reminder, calendar name). It also
   asserts the strong form of "a second import updates": feeding the exported file back against the items it came from
   yields **3 updates, 0 adds**. `tests/notes-ics-export-card.test.cjs` drives the card itself with the real sheet code
   and the real calendar module (fake DOM, not a re-implementation): the row opens from Calendar → Tools, the card names
   `Everything (3)` with a cancelled import left out of the count, opening it writes nothing, and pressing Export saves
   one file through the host whose text imports back to those same three events. Well-formedness is checked over the whole file: no bare `LF`, no line over 76 octets,
   `BEGIN:VEVENT`/`END:VEVENT` balanced.

**The card and the seam:** Calendar → Tools → *Export calendar (.ics)…* opens the `zn-dialog-card` pattern with an
"Everything (n) / This year (n)" chip pair, and only the Export button writes; the file goes through `env.saveIcs`, the
same save picker as every other export, so a host (and a test) answers without a dialog. `cal.ics.export*` strings exist
in **en and pl**, and the test fails if either key is missing — no raw key can reach a person.

**Honest limits:** there is no network sync and no OAuth — the "Google-sync groundwork" is exactly the shape and the
bookkeeping (`toGoogle`/`fromGoogle` already existed; `syncState` is new). `TZID` is resolved through `Intl`, so a zone
whose rules differ between the platform's tzdata and Google's may disagree on a historical instant. `VALARM` is written
for the first reminder only. `T2.13a` (holiday feeds, `OW-44`) follows this row and is DONE at 3.3.310.

**Full specification (original row):** **OPEN — DO NOT BEGIN UNTIL EVERY OTHER T2 TASK IS COMPLETE.** Depends on all Track 2 item model, recurrence, reminder and calendar UI work. Export/import `.ics` locally (no network); stable `uid` / `etag` / `updated`, `syncState` per item, RRULE serialization and fixture coverage.

#### `T3.3` — Drag-and-drop note tabs within Zen sidebar

**Status:** `PARTIAL` · **Impact:** Med · **Effort:** M · **Source:** carried over from the previous roadmap

**Current state and what is LEFT:** DONE (3.3.251): a note has its own place in its folder (`order` in the note's front
matter, `cleanNoteOrder` / `noteOrderBetween` / `compareNotes`, `store.setNoteOrder`), the tree draws hand-placed notes
first in that order and the rest by last change, `noteDropTarget` and `noteTabDropPlan` turn a drop onto a folder row,
a note row or the root into exactly one store change, and the existing Zen drag guard still keeps a managed tab from
being taken out of the tree. Verified in `tests/notes-note-tab-order.test.cjs` (198/198 suite).

LEFT (only this): the gesture. Zen starts the tab drag itself, so the sidebar hook must read the drop position from
the live tab elements (`dragstart` / `dragover` / `drop` on `zen-folder` and `tab`), map the DOM row to a tree key and
call `store.setNoteOrder` / `store.setFolder` through `noteTabDropPlan`. Not written here because the exact DOM Zen
uses while a tab is being dragged cannot be reproduced in the fake sidebar; it needs the real window.

#### `T4.3a`..`T4.3c` — Modularize `ZentralNotes.uc.js` (split of T4.3)

**Status:** `a`/`b`/`c` DONE · **Impact:** Med · **Effort:** M each · **Source:** previous roadmap

`a` DONE (T4.3a): `additional/notes/calendar/ZentralNotesCalendarUI.js` owns the calendar UI's pure geometry, label, colour, fit, week-span, holiday and drag decisions; `ZentralNotes.uc.js` loads it as `notes-calendar-ui`, delegates through `CALENDAR_UI`, keeps a compatibility shim for minimal hosts, and embeds it in the standalone bundle. The test seam is unchanged and gains `CALENDAR_UI_PART` / `CALENDAR_UI`. `tests/notes-calendar-ui-part.test.cjs` is red on the old tree and green on the new one.

`b` DONE (T4.3b): `additional/notes/parser/ZentralNotesParserGraph.js` owns 20 pure parser / wiki-graph / import-export decisions (note links, fences, titles, folders, backlinks, export names/text, backup paths and manifests). `ZentralNotes.uc.js` loads it as `notes-parser`, binds host helpers through `createParserGraph`, delegates through `PARSER_UI` and keeps the original inline bodies when the part is absent. The core seam gains `PARSER_PART` / `PARSER_UI`; `tests/notes-parser-graph-part.test.cjs` is red on the old tree and green on the new one.

`c` DONE (T4.3c): `additional/notes/zen/ZentralNotesZenSidebar.js` owns 21 pure Zen-sidebar UI decisions (tree projection/diff, folder ids, adoption, favicons, URL parsing, cleanup/drop plans, session payload filtering) behind `createZenSidebar(deps, config)`. `ZentralNotes.uc.js` remains the single build/loader entry, loads the part once, delegates through `ZEN_UI`, keeps the original inline bodies when absent and publishes `ZEN_SIDEBAR_PART` / `ZEN_UI` on the unchanged core seam. `tests/notes-zen-sidebar-part.test.cjs` is red on the old tree and green on the new one. After each step all tests and the standalone build passed unchanged.

#### `ST7.3` — Move calendar UI state out of notes metadata

**Status:** `DONE` (3.3.295) · **Impact:** Low-Med · **Effort:** S · **Depends on:** none · **Source:** Audit R2 P5

**Problem:** `setMeta` rewrites the whole meta file (folders, up to 5000 note agenda overrides) 600 ms after every view/cursor/size/filter change (one write 600 ms after the last change: a drag of the Size slider is one write).

**Plan (do in this order):**

1. Store `calendarView`, `calendarCursor`, scale/range, filters in a small separate file or prefs; migrate once.

**Tests / done when:** Migration test; no meta write on Prev/Next.

#### `OW-63` — Stopwatch face: click returns to the clock, and a narrow widget keeps its buttons

**Status:** `DONE` (3.3.297) · **Impact:** High · **Effort:** M · **Depends on:** OW-60 · **Source:** Owner report (2026-11-17)

**Problem (owner's words):** "clicking on stopwatch doesnt revert it to clock and text field elements of it do not adjust for buttons to be visible in lower width scenarios". OW-60 made the two faces replace each other and put the timer controls on the timer face, but the timer face only leaves by an explicit control, and its number inputs have fixed widths that overflow before the buttons wrap.

**Plan (in this order):**

1. A click on the timer face that is not on a button or a field goes back to the clock face (the same "click the face" gesture OW-60 gave the clock, in the other direction).
2. The timer face becomes a grid that wraps: the fields take what is left and the buttons move to a second row instead of being pushed out. No fixed pixel widths on the fields; `min-width: 0` so they can shrink.
3. Check the narrowest sidebar width and the text-size setting.

**Tests / done when:** A fake-DOM test clicks the timer face and asserts the clock is shown; a layout test asserts no control exceeds the card at 200 px; settings for text size do not overflow it.

#### `OW-64` — One language selector for every widget, following Notes until overridden

**Status:** `DONE` (3.3.299) · **Impact:** Med · **Effort:** M · **Depends on:** — · **Source:** Owner request (2026-11-17)

**Problem (owner's words):** "build language selector for all widgets, it should sync with notes language untill user decides that it should not". Only Notes has a language today (`notesLang`), and each other widget is English/Polish by its own rule.

**Plan (in this order):**

1. One pref, `widget_language` (`auto` = follow Notes, else `en`/`pl`), through the whole chain (schema, settings meta, layout, standalone) so it appears in the dialog.
2. Every widget's `t()` resolves through it: `auto` asks Notes, an explicit value wins and is remembered as the person's choice.
3. The selector shows "follow Notes" as its own state, and changing the Notes language changes every widget that is still on `auto`.

**Tests / done when:** `auto` follows a Notes language change; an explicit choice survives a Notes change; the pref is in the dialog.

#### `OW-62` — An imported .ics reminder that cannot be deleted: recreate its note

**Status:** `DONE` (3.3.298) · **Impact:** High · **Effort:** S-M · **Depends on:** OW-58 · **Source:** Owner report (2026-11-17)

**Problem (owner's words):** "i still can not delete reminder that was created by ics import, make safeguard for it that will at least try to create such note if it needs one and its not avalible". OW-58 made an item without a note deletable in principle; an imported item still refuses when its linked note is missing rather than making the note it says the person should edit.

**Plan (in this order):**

1. Find the refusal path (the item menu says "delete it in its linked note" when `noteId` is set but the note is not in the store).
2. When a note is needed and absent, create it (the same way the item's link would have) and then carry out the action — delete, unlink or edit — instead of stopping.
3. If the note cannot be created, the fallback is the OW-58 path: delete the item itself, saying so.

**Tests / done when:** An imported item whose note is missing can be deleted, and the note is created on the way; the menu never says "edit it in its note" about a note that does not exist.

#### `ST7.4` — Render Agenda rows without real tabs (research)

**Status:** `DONE` (research report) · **Impact:** Low-Med (long term) · **Effort:** L · **Depends on:** ST7.1 · **Source:** Audit R1 D6

**Problem:** Every item is a real pinned `about:blank` tab, which is the root of the session/sync/tab-cycling edge cases.

**Plan (do in this order):**

1. Investigate whether Zen's folder DOM can host non-tab rows with the same hover/drag behaviour; prototype behind a flag; abandon if Zen internals fight it.

**Tests / done when:** Prototype report. DONE: `docs/st7-4-agenda-rows-research.md` documents the current tab-based architecture, a flag-gated non-tab row prototype design (`zen.workspace.zentral.notes.agenda_dom_rows`, proposal only), the hover/drag/session contracts, the live-Zen owner gate and the static abandon decision. No runtime prototype, pref or code path was shipped; no live Zen/Sine runtime was available, so no visual, drag or session-restore effect is claimed. `tests/st7-4-agenda-rows-research.test.cjs` pins the report and its verification limits.

#### `OW-77` — Measure every calendar and notes menu, in a real browser, and keep the numbers

**Status:** `DONE` (3.3.314) · **Impact:** Med · **Effort:** M · **Depends on:** OW-75 · **Source:** Owner decision (2026-11-18), "go for it, going to be useful in the future, you can get all zentral elements there"

**Problem:** OW-75 was decided by measuring the menus by hand in the headless-Chromium harness of
`tools/audit-notes-calendar-fit.cjs` (the Tools menu was 18 rows, 568 px at 13 px text and 619 px with a scrollbar at
20 px). Those numbers are in this file's history, not in a check anyone can run tomorrow. The owner's complaint was
"unreadable", which is measurable: rows too tall or too short for the text size, labels clipped, a menu taller than the
window it opens into, a menu that covers its own trigger, or a submenu that loses the level you came from. None of that
is in the suite, because a fake DOM has no layout.

**Plan (in this order):**

1. Add `tools/audit-notes-menus.cjs`, modelled on the calendar-fit audit (same page, same real sheet, nothing mocked
   but the disk): open every Notes and calendar menu — View, Size, Snap, Days, Kind, Category, Tools and all of its
   groups, `+` and its calendar group, the item context menu, the note menu, the outline and find menus — at 2 text
   sizes, 2 sheet sizes and 2 scrollbar kinds.
2. Report, per menu: row height against the text size, label/row clipping, menu height against the window, whether a
   submenu keeps a Back row and keeps the trigger reachable, and focus order. Fail on a real defect; print the numbers.
3. Record the baseline in `docs/` so a regression is a diff, not a memory.
4. Keep it out of the suite (it needs a browser) but list it next to the other audits in the README/housekeeping notes,
   with the `NODE_PATH` recipe the other audits use.

**Tests / done when:** The tool runs at 0 findings on the current build, every calendar menu appears in its output with a
row height and a verdict, and the recipe is documented so the next session can re-run it.

**Done at 3.3.314.** `tools/audit-notes-menus.cjs` opens the real sheet in a headless Chromium (nothing mocked but the
disk) and opens **11 menus**: calendar View, Size, Snap, Days, Kind filter, Category filter, Tools, the month cell and the
calendar item context menus; the notes `+` menu and a note row. It also opens every group row inside each of them and
comes back through its Back row. Grid: 3 text sizes (13/20/28 px) × 2 sheet widths (1100/620) × 2 sheet heights
(560/720) × both scrollbar kinds = **264 measurements, 0 findings**, 16 cells "not applicable" (a 620 px sheet draws
Month as the date-only picker, so there are no cells or marks to right-click — counted apart, never as a defect).

**What it measures, per menu:** a row shorter than its own label (`row-tight`), a row over 2.6× the text size for one
line (`row-tall`), a label wider than its box with no ellipsis (`label-clipped`), a menu taller than the window and not
scrollable (`menu-too-tall`), a menu whose box leaves the window (`menu-off-window`), a group level with no Back row
(`group-no-back`), a group that loses its parent level (`group-loses`), an empty menu, and a page error.

**The numbers are kept.** `docs/MENU_BASELINE.md` is generated with `--baseline` (one row per measurement: rows, menu
height, verdict) and `--compare docs/MENU_BASELINE.md` fails when any menu height moves by more than `--tolerance` px.
At 13 px text the calendar Tools menu is 196 px (6 rows, 29.5 px each) and the `+` menu 196 px (6 rows); the largest is
the month cell menu at 10 rows, growing from 343.5 px at 13 px text to 591 px at 28 px.

**The tool was proved to catch defects, not just to pass.** Giving every menu row a 6 px height produced **67**
`row-tight` findings across all 11 menus; raising the rows' padding from 5 px to 18 px moved **226 of 264** baseline rows
and made `--compare` exit 1 with named menus (Tools 331 → 448 px, `+` 331 → 487 px). Both were reverted; the 0-finding
run above is on the real stylesheet.

**A real bug the tool found in itself, and one in the report:** the first version removed the open menu node by hand
between measurements, which left the sheet's own menu variable pointing at a detached element, so the next `fill` threw
"the node to be removed is no longer a child of this node" — it now closes menus the way a person does, with a
pointerdown outside. And skipped cells were still averaged into their menu's height range with an uninitialised value,
which made a 300 px menu look like it ran to 720 px; they are now excluded.

**Not in the suite**, deliberately: it needs a browser. The recipe is in the tool's header and in
`additional/notes/README.md` beside the other audits (`mkdir /tmp/ch && npm i @sparticuz/chromium puppeteer-core`, then
`AWS_EXECUTION_ENV=AWS_Lambda_nodejs22.x NODE_PATH=/tmp/ch/node_modules node tools/audit-notes-menus.cjs`).

**Honest limits:** measured in Blink; Zen draws with Gecko, which differs by a line's height and a glyph's width — the
verdicts are written for that ("tight" only when a label is actually cut, not when it is near the edge). Quick settings
opens a card, not a menu (`openCard` + `fitCard`), so it is measured by the settings-layout audit, not here.

#### `OW-78` — One palette: the CSS variables and the JS resolver must agree

**Status:** `DONE` (3.3.311) · **Impact:** Med · **Effort:** S · **Depends on:** OW-76 · **Source:** Owner decision (2026-11-18), "okey, plan it as to do after those few adjustments"

**Problem:** After OW-76 the sheet has two ways to arrive at a surface. The JS resolver (`resolveThemeSurface`) reads
`--zen-colors-base` / `--zen-colors-text` / `--zen-colors-border` / `--zen-primary-color`, applies contrast guarantees
and writes `--zn-surface-resolved` / `--zn-text-resolved` / `--zn-accent-safe`. The stylesheet separately defines
`--zn-surface: var(--bgalazka-look-toolbar-surface, var(--bgalazka-look-surface, #1e1e24))` and
`--zn-text: var(--bgalazka-look-text, #e9e9f0)`. So a rule that reads `--zn-surface` can still show the RSS card's
colour while a rule that reads `--zn-surface-resolved` shows Zen's — the same sheet in two palettes, which is exactly
the "how do the themes interact" complaint. It works today only because the resolved tokens are set inline and win.

**Plan (in this order):**

1. Make the stylesheet's own defaults read the resolved tokens first (`var(--zn-surface-resolved, ...zen tokens...)`)
   and keep the RSS variables as the last fallback only.
2. Delete any remaining hardcoded `#1e1e24` / `#e9e9f0` defaults that a theme should be able to move, or move them into
   the resolver's documented fallback so there is one source.
3. Add a check that the two paths cannot disagree again: a test that sets host tokens and asserts both the computed
   `--zn-surface` and the JS `surface` are the same colour.
4. Document the chain in one place (the CSS header comment) so the next person does not re-add an RSS token first.

**Tests / done when:** With `--zen-colors-base` set, the computed `--zn-surface`, `--zn-panel` and `--zn-surface-resolved`
are all that colour; with the tokens removed the documented fallback appears in all three; a test fails if the stylesheet
starts reading a non-resolved source first.

**Done at 3.3.311** — and the row earned its keep by finding a real bug, not just a reordering.

**The chain, now read from one end in every rule that sets it:** `--zn-surface: var(--zn-surface-resolved, var(--zen-colors-base, var(--bgalazka-look-…, #1e1e24)))`
and the same shape for `--zn-text`. All four theme rules (`recommended`, `light`, `dark`, `paper`) gained the resolved
token as their first rung; the fixed themes' own hexes stay as the second rung, so a sheet whose JS never ran still
paints exactly as before. The RSS card's `--bgalazka-look-*` set is now the **last** rung and is documented as such —
in the CSS header comment beside the tokens, which names this row and points at `resolveThemeSurface`.

**The bug it found:** `resolveThemeSurface` ended its text chain with `isLight ? "#1c1c22" : "#e9e9f0"` — a hardcoded
pair that only matched two of the four themes. `paper`'s stylesheet text is `#3b3226` and `light`'s is `#1d1d22`, so the
moment the resolved token started winning (step 1 of this plan), **the paper theme's text would have jumped from warm
brown to near-black and the light theme's by one step**, silently. The resolver now reads `base.text` — the theme's own
entry, already resolved for the scheme. Every theme now agrees with its stylesheet hex: light `#fbfbfd`/`#1d1d22`,
dark `#17171c`/`#e9e9f0`, paper `#f4ecd8`/`#3b3226`, zentral `#1e1e24`/`#e9e9f0`, recommended `#1f1f24`/`#eeeeee`.

**The one deliberate exception, written down:** an explicit override the person chose (`--zentral-notes-ov-bg` /
`-ov-text`) still opens its chain directly. A colour the owner picked is the last word and must not be mediated by the
resolver; the test allows exactly those two names and asserts there is no third.

**Tests:** `tests/notes-one-palette.test.cjs` (10). Static: the order of every `--zn-surface`/`--zn-text` chain in the
whole file, and that no rule opens with a foreign palette. Agreement: the resolver's per-theme fallback equals the
stylesheet's hex for every theme. Live: a real sheet, read back from its inline custom properties, with the theme it
says it is on resolved by the same function. Verified by negative check — restoring the hardcoded pair fails 1 of 10.

#### `OW-79` — More languages, and never a raw key on screen

**Status:** `DONE` (3.3.313) · **Impact:** Low-Med · **Effort:** M · **Depends on:** — · **Source:** Owner decision (2026-11-18), "you can prepare us for more languages"

**Problem:** Adding a language is meant to be a data file (`additional/notes/i18n/en.js`, `pl.js`), but a real browser
run of the harness showed the sheet drawing literal keys — `cal.todayBtn` appeared as the Today button's text — when no
language table was registered for the active language. In production that means any build or host that misses a table,
or a new language file that is not complete yet, shows a person `cal.todayBtn` instead of "Go to today". The i18n test
suite passes because it always registers both tables.

**Plan (in this order):**

1. Make `t()` fall back per key, not per table: a missing key in the chosen language falls through to English, and a key
   missing everywhere shows the English default (never the raw dotted key). Log the gap once so a developer sees it.
2. A test that builds the sheet with only one language registered, and with a deliberately incomplete table, asserting
   no rendered text matches `/^[a-z]+(\.[a-zA-Z]+)+$/` (a dotted key) anywhere in the sheet.
3. A test that a fully-formed language file discovered in `i18n/` is picked up by the language menu without touching JS.
4. Document "how to add a language" in `docs/`: the file shape, the plural categories, the date words, and how to check
   it with the audit tool.

**Tests / done when:** An incomplete language shows English for the missing keys and never a key name; a new file needs
only to exist to appear in the menu; the suite covers both.

**Done at 3.3.313** — and the third item on the list turned out to be the real work; the first two were half-done already.

1. **Per-key fallback was already there; the raw key was the hole.** `translate` fell through to English per key, but its
   last resort was `k` — the dotted key itself, which is exactly what a person saw. It now: falls through per key to
   English (an **empty string** in a table counts as missing too, so a blank line in a translation file cannot blank a
   label), and when no table has the key at all it draws **readable words** from the key's last segment
   (`cal.todayBtn` → `Today btn`), never the dotted form. The gap is reported **once per key and language** through
   `reportTranslationGap` — a `console.warn`, a `translationGaps()` list and an `onTranslationGap` subscription — because
   the sheet draws constantly and a warning per draw would be noise nobody reads.
   **Found and fixed while doing this:** two places in the sheet asked "is there a translation?" by comparing
   `t(key) === key`. Once `t()` stopped returning keys, that test became always-true and every settings option would have
   shown the readable form of its own key. Both now ask `hasTranslation(key)`, which is the question they meant.
2. **A new language is now genuinely a data file.** Before, it took three edits in two JS files: one `loadOptional` line
   per language, `NOTES_LANGUAGES = ["en","pl"]` in the core, and a hardcoded `[["en","English"],["pl","Polski"]]` in the
   settings menu — and the menu was the one nobody remembered. `tools/build-languages.cjs` now generates
   `i18n/registry.js` from the **directory**; the sheet loads the registry then each language it names; the menu is
   built by `notesLanguageChoices()` from `notesLanguages()`, i.e. from what actually registered. The core's
   `NOTES_LANGUAGES` survives as a floor, not a gate. `build-languages.cjs --check` runs in the suite (beside the z-map
   check), so a forgotten step fails in CI rather than in a user's browser.
   **Proven, not asserted:** `i18n/de.js` was added — a real German table (weekdays, months, relative words, counted
   offsets, ordinals) with only a handful of interface strings translated. It appeared in the registry, in the menu
   (`Deutsch (German) — 879 missing`), and its date words parse (`heute`, `übermorgen`, `25. dezember`, `in 3 tagen`,
   `vor 2 wochen`). The menu is honest about an incomplete language instead of pretending.
   **A shape change fell out of it:** three options make `choiceIsDropdown` true, so the language row is now a dropdown
   rather than a chip pair. `notes-i18n-ui` accepts either shape.
3. **The docs.** `docs/ADDING_A_LANGUAGE.md` — the file shape, the tables a language needs beyond `strings` (with the
   German example for each), the plural categories, the registry tool, how to check it, and what to do about keys no
   table has. `i18n/en.js`'s own header points at it, because that is the file a translator actually opens.

**Tests:** `tests/notes-more-languages.test.cjs` (11): per-key fallback, readable words for an unknown key, a blank
counting as missing, the gap listener, registry currency, "nothing in the JS names `de`", the menu's honesty, German
date parsing, and two live-sheet runs — one with the incomplete table registered, one with **no** table at all —
asserting no rendered text matches `/^[a-z][A-Za-z0-9]*(\.[A-Za-z0-9_]+)+$/`. Verified by negative check: restoring
`template = k` fails 2 of 11.

---

## Owner requests added 2026-11-18 (Extended 3.4.0)


#### `OW-105` — Respect explicit widget colour settings

**Problem:** The widgets ignore colour values when a specific colour is forced through Settings. A saved explicit choice must take precedence over theme-derived fallback values.

**Plan (in this order):**

1. Trace the setting-to-render path for all widget cards and distinguish an unset value from an explicit valid colour.
2. Fix the smallest shared resolver/paint path so explicit values are applied consistently without changing automatic theme behaviour or unrelated app colours.
3. Add regression tests for explicit colours, unset colours, invalid values and live setting changes; cover all widget types that share the path.

**Tests / done when:** Explicit settings are visible on every supported widget after opening, repainting and changing theme; automatic colours still work when no override is set.

#### `OW-106` — Open Notes and Calendar on All notes

**Problem:** Opening Notes/Calendar resumes the last opened note, but the requested default landing place is the All notes screen.

**Plan (in this order):**

1. Trace startup/open routing and the persisted last-note state. Keep explicit navigation to a note working.
2. Make a fresh feature open and the default Notes/Calendar entry route land on All notes rather than replaying the last note.
3. Add tests covering a previously opened note, repeated open/close, a direct note link/reminder open, and switching between Notes and Calendar.

**Tests / done when:** The default open shows All notes every time; intentional navigation to a particular note still opens that note and does not get redirected.

#### `OW-107` — Weather location privacy and security audit

**Problem:** The owner needs a precise account of what weather location data is shared, with which service, on what trigger, and whether it is retained or reused.

**Plan (in this order):**

1. Trace place entry, geocoding, request construction, refresh, cache, diagnostics and error logging; identify every field sent and every network destination.
2. Verify that coordinates are resolved only from the user's explicit place choice, not silently read from browser/device geolocation; check request headers, credentials, referrer, redirects and third-party exposure.
3. Fix any unnecessary data exposure or unsafe handling. Keep the feature functional and explain any unavoidable provider-visible data in the README/settings copy.
4. Add tests that pin the request host, payload, headers, geocoding and refresh behaviour, including that no device location permission/API is invoked unexpectedly.

**Tests / done when:** A code-backed security report states exactly what data is sent, to whom and when; tests prevent silent geolocation or unintended extra disclosure.

---

## Boost audit findings added 2026-11-18 (owner's F1–F5)

The owner ran a second agent over an **older** Boost patch and asked that none of these be trusted (or dismissed as
"already tweaked") without a test against the code that is in this repository now. Each row below keeps the finding's
own wording; the tests are written first, run against the current code, and the fix lands only where the current code
still has the defect. Version stays `3.4.0`, build chain uses `--keep-version`, `docs/perf-results.md` gets one
line per shipped row. All five are `OW-*` code tasks, so rule 1 puts them ahead of `T4.3a`.


## Track 2 design rules (owner decisions, still binding)

_Re-planned 2026-11-11 from the owner's wishes. The All notes view becomes an adjustable split: folder tree and calendar side-by-side in a wide window, stacked in a tall/narrow window. Dependency flow: calendar core and persistent item store (`T2.1`, `T2.3a`)_ $\rightarrow$ _date parser and shared date controls (`T2.12a–c`, `T2.2a`)_ $\rightarrow$ _date chips and Notes by date (`T2.2b–c`)_ $\rightarrow$ _item editors and safety prompts (`T2.3b–h`), duplicate-line identity follow-up (`T2.3a1`)_ $\rightarrow$ _calendar layout and views (`T2.4a–b`)_ $\rightarrow$ _calendar correctness audit (`T2.4b-audit`)_ $\rightarrow$ _week/day views (`T2.4c`)_ $\rightarrow$ _drag/resize/create (`T2.5`)_ $\rightarrow$ _Big Picture (`T2.6`)_ $\rightarrow$ _alerts (`T2.7a–c`)_ $\rightarrow$ _Agenda/Daily unification (`T2.8–9`)_ $\rightarrow$ _holidays and folder exclusion (`T2.10–11`)_ $\rightarrow$ _ICS groundwork (`T2.13`, always last)._

**Rules for the whole track (owner, 2026-11-11):**

- No Google sync now, but every stored item uses Google Calendar's field names and meanings (`id`, `summary`, `description`, `start` / `end` as `date` or `dateTime`, `status`, `updated`, `etag`, `recurrence`, `reminders.overrides`), plus our own `x` fields (`noteId`, `heading`, `category`, `kind`), so a later sync only has to map ids. Times are stored as UTC milliseconds plus an `allDay` flag; all-day items use an exclusive end date as Google does.
- An item has a **kind**: `event` (start and end; many may overlap and every one must stay visible and readable, details on hover) or `reminder` (a start and NO end; shown as a marker on its day and in the days-forward list, readable on hover).
- One note may hold **any number of items and any number of independent reminders**. Multiple reminders on the same note are a core requirement, not a one-reminder-per-note limitation: each reminder has its own date/time and, when implemented in `T2.7`, its own recurrence, alert settings, snooze, Done and Dismissed state. The calendar and Agenda folder show every item/reminder separately. The legacy single `remind` field is surfaced as one additional read-only compatibility reminder during the transition; it must never cap the number of new reminders.
- **Accepted by the owner (2026-11-11): reminder history.** Done and Dismissed are different outcomes. Provide one central, chronological **Reminder history** list exposed as a single virtual history note/list (not one generated note per reminder); every state change appends an entry containing reminder identity, linked source note, action and an exact timestamp. Clicking **Done** adds a visible entry such as _Marked done at 14:32_; **Dismiss** is recorded separately and must not imply completion. Clicking a history entry opens its source note at the relevant heading/item. Reopening, rescheduling and snoozing append further entries rather than overwriting old history. Recurring reminders record state/history per occurrence so completing one occurrence does not complete the series. Keep this state separate from Google event `status` (`confirmed`/`tentative`/`cancelled`).
- **Accepted by the owner (2026-11-11): configurable sound and quiet hours.** Quiet hours are **OFF by default** and must not change existing alert behavior until the user enables them. When enabled, the user can define a time window and days, including windows that cross midnight. Sound intensity is configurable for each alert stage, with defaults and overrides at global, category, note and individual-reminder level (precedence: reminder > note > category > global). Support at least _silent_, _quiet_, _normal_ and _loud_ sound levels. During quiet hours, the allowed sound levels/stages can also be configured globally or overridden for a particular note/reminder/category; examples: one note allows only _loud_, another allows _quiet_ and _normal_. Visual alerts and due times remain accurate; blocked sounds are suppressed rather than shifting reminder times or playing a catch-up burst when quiet hours end.
- Every item may have its own **calendar note** (free text). Calendar notes are never listed in the sidebar folder tree and never in the Zen NOTES folder.
- The calendar can be tiny in a narrow panel: it must stay usable at small sizes (list fallback), with a setting for "how many days forward" and a month view.
- Calendar interactions must be complete from both the calendar and Agenda: left-clicking a day in Month SELECTS the day and shows its list (changed 2026-11-14, `OW-06`); Day view opens from the date badge, double-click, context menu or keyboard; right-clicking a day or item opens a context menu with actions relevant to that target. Clicking a reminder/event in Calendar or Agenda opens its linked source note at the saved heading; Agenda items also have the same contextual actions.
- A linked reminder inherits the source note color and updates when that note color changes; use category color only as the fallback for unlinked/manual items. An explicit per-item color override may be offered, but must be intentional and visible in the editor.
- Calendar creation must support timed events, all-day events, timed reminders and all-day reminders. Do not model a full-day reminder as a timed reminder at midnight. The default reminder composer opens with its date/calendar preview, shared Clock controls and the full settings form (title, kind/all-day, color, category, linked note, description/calendar note, timezone, recurrence, and per-reminder alert settings); creation must not require writing a marker line manually.
- Calendar UI must offer denser sizing than the current default: a fit-to-pane default with a size slider (`OW-03`, built in 3.3.176; it replaced the old Comfortable / Compact / Extra compact steps, which remain as the three looks and as the spacing of the two lists), with responsive reductions to cell padding, row heights, labels and markers while keeping keyboard/context actions accessible; very narrow panes still use the existing list fallback.
- Calendar-only notes (e.g. a Birthday note) must be creatable or markable so they never appear as ordinary tabs in the Zen NOTES folder, while remaining available in All notes, search, links and Calendar. This is a per-note option in addition to inherited per-folder exclusion.
- Agenda tab visibility is per item/reminder: an entry appears in the Zen tabbar Agenda only inside its configured display window, then disappears outside it; support every reminder, not only events. The Agenda container itself hides when no entries are currently eligible. Display-window timing is separate from alert/snooze timing and has global/category/note defaults with per-item overrides.
- Mimic the hover card of `additional/rss` for item details (both inside the Notes sheet and on Zen sidebar Notes/Agenda tabs, see `T3.4a`); mimic the Big Picture mode of `additional/video` for the popup. Read both before building.
- Destructive actions must respect linked reminders: a note with one or more reminders must not be silently trashed or permanently deleted. The reminder-aware confirmation task below applies to every entry point, including Zen sidebar tabs and bulk Trash actions.

Accepted by the owner (2026-11-11), now part of the plan: working-hours shading (`workRange`, `cleanWork` core; UI in `T2.4c`), recurring items (`expandItem` / `expandRange`, DAILY/WEEKLY+BYDAY/MONTHLY/YEARLY, INTERVAL, COUNT, UNTIL; editor in `T2.3d`), all-day strip (`allDayOf` core; UI in `T2.4b`), free-slot finder (`freeSlots` core; UI in `T2.4c`), per-item time zone (`x.tz`, `clockIn`; editor in `T2.3c`), print/export of a week (`weekText` core; menu/print in `T2.4c`), custom category colours (`T3.6` / `T2.3b`).
**Approved owner requirements (2026-11-11):** reminder lifecycle/history (`T2.7a`) and configurable sound profiles/quiet hours (`T2.7c`) are committed scope, not optional ideas.

---

## Parking lot — PARKED ideas (not approved; do NOT implement)

_From the owner's second roadmap (2026-11-12). Only the owner can promote a row; promoting means moving it into a Track with an `OPEN` plan. Notes for the future implementer are kept so nothing is researched twice._

| Ref  | Proposal                                                                                                  | Utility | Effort | Notes (checked against this code base)                                                                                                                                                                                               |
| :--- | :-------------------------------------------------------------------------------------------------------- | :------ | :----- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `P1` | Natural-language task creation (`- [ ] Call Sarah tomorrow at 4pm` becomes a reminder for tomorrow 16:00) | High    | High   | `parseDateText` / `parseLine` already understand relative words and times in calendar lists; the missing part is doing it outside a `%%calendar%%` section. Must stay offline and must not become a text expander (see Never build). |
| `P2` | Sub-task nesting in Agenda items                                                                          | Med     | High   | Needs parent/child fields in the item model and in the `zn-item-id` line identity; conflicts with the Google-shaped item rule unless kept in `x`.                                                                                    |
| `P3` | Auto-rollover of overdue tasks into Today                                                                 | High    | Med    | Needs `T2.7a` states first. Must never move a Done/Dismissed item; must never silently change the stored start time (show it, do not rewrite it).                                                                                    |
| `P4` | Drag-and-drop reordering of Agenda items in the Zen sidebar / dragging between day nodes to reschedule    | High    | High   | Overlaps `T3.3` (tab drag) and `T2.5e` (occurrence semantics). Do after both.                                                                                                                                                        |
| `P5` | Voice memos in date notes with transcription                                                              | Med     | High   | Needs microphone permission handling in the chrome window and an offline transcriber; no network calls allowed. Probably never.                                                                                                      |

---

## Housekeeping notes (not counted)

- S6 W5 is closed. Owner decision 2026-11-06: the seamless hand-over of the Notes card with a Zentral panel is NOT wanted; sharing more old panel keys stays optional polish.
- B1 (middle-click unload) is fixed in code since 3.1.19; W3 (table cell checkboxes) and W9 (`default_view`) are done. If B1 ever returns, log which tab is selected after the click (suspect Zen's `explicitUnloadTabs`).
- A table cell only knows `[ ]` / `[x]`; `<br>` in a cell is a line break everywhere (was literal text).
- With the sidebar order mirrored, every autosave of a note moves its tab to the top of its folder (sorted by last change like the tree); add a pref for a stable order if that annoys.
- The sheet's public `newNote(folderId)` fix is covered only by controller tests, not by a sheet test.
- Extended task states (`[-]` `[/]` `[?]` `[!]`) are plain text in other Markdown apps (by design).

## How to add a feature (short)

1. Add the pref: schema in `additional/notes/settings.json` (+ `layout` entry), list in `additional/notes/standalone.json`, constant in `PREF` and a row in the in-app settings list of `ZentralNotes.uc.js`; run `node tools/organize-layout-order.cjs`, `node tools/build-preferences.cjs`, `node tools/check-default-drift.cjs`. Copy the pattern of `default_view` or `tree_order` (grep it).
2. Pure function first, exported through `__zentralNotesTestSeam`, fixture test red, then implement. Parser changes go in `parseBlocks` / the inline parser; keep `exportHtml` and `exportText` in step.
3. Release loop: `node tools/build-standalone.cjs --bump`, `node tools/sync-version.cjs`, `node tools/build-standalone.cjs`, `node tools/build-preferences.cjs`, `node tools/build-z-map.cjs`, `node tools/build-standalone.cjs --check`, then `node tests/run-all.cjs`. The second and third commands keep the main mod and every standalone module on one version.

---

## Owner backlog 2026-11-18 (`OW-123`–`OW-132`)

These ten rows are owner-reported work. `OW-123` remains evidence-gated until
the outer duplicate-tab attributes are supplied; `OW-124` has a static one-road
label repair. Owner chose Option A for `OW-128`, and `OW-127` / `OW-129`–`OW-132`
are statically implemented with pure helpers and RED→GREEN suites. Live behavior
remains an OWNER GATE; the compatibility rows are static audits only.

#### `OW-123` — Restart duplicates under the Notes folder

**Status:** `OPEN` · **Impact:** High · **Effort:** M · **Depends on:** `OW-122`

**Problem:** after restart sometimes notes duplicate; the duplicates have no
title but do have a favicon and appear right under the Notes folder. This is
distinct from OW-122's two stray inner-stack pseudo-tabs.

**Plan:** request only the outer attributes of the duplicate `<tab>` elements
(`id`, `label`, `image`, `pending`, `pinned`, `bgalazka-notes-*`), their parent
folder id, `.tab-label` value/text and the canonical
`_zenPinnedInitialState.entry.url`. Do not ask for a full JSON dump. Then write
a RED harness test for the observed duplicate key and add a narrow dedupe that
never deletes a real owner tab or a labelled projection entry.

**Tests:** `tests/ow-123-ow-132-backlog.test.cjs` pins the specification and the
targeted-evidence rule; the product regression must be added after the owner's
short paste. OWNER GATE: live restart and duplicate disappearance.

#### `OW-124` — Duplicated sidebar titles

**Status:** `DONE` (static) · **Impact:** High · **Effort:** M · **Depends on:** `OW-116`, `OW-120`

**Problem:** a note named `Problemy` can render `ProblemyProblemy` in the Zen
sidebar.

**Plan:** inspect the three label roads (`label` attribute,
`bgalazka-notes-label`, native `.tab-label` value/text) for one affected row.
Do not guess which road duplicates. Add a pure label-healing test that proves
idempotence for `Problemy` before changing projection / discard healing.

**Implemented statically:** supplied two-label XUL shape is pinned by
`tests/ow-124-duplicated-sidebar-title.test.cjs`; `cleanSidebarLabelRoads()` keeps
Zen's native `text=label` road, removes the legacy XUL `value` road, and heals
pending rewrites idempotently. No outer duplicate-tab road was guessed; `OW-123`
remains evidence-gated. OWNER GATE: live EN/PL titles.

**Tests:** specification pinned in `tests/ow-123-ow-132-backlog.test.cjs`;
product RED/GREEN test after targeted evidence. OWNER GATE: live EN/PL titles.

#### `OW-125` — Zen 1.24.3b compatibility audit

**Status:** `OPEN` · **Impact:** Med · **Effort:** S · **Depends on:** `OW-122`

**Problem:** Zen updated `1.24.2b` → `1.24.3b`; check whether mods need changes.

**Done statically:** `docs/zen-1243b-compat-audit.md` maps the release notes to
Zentral source. The Spaces Sync gap is fixed by `OW-122`; no other static mod
change is required. No `--bump` / `sync-version`.

**Tests:** `tests/zen-1243b-compat.test.cjs` pins the release facts, upstream
paths, source greps and no-preferences-window assumption. OWNER GATE: live
cold start, second window, selected-tab copy, single-toolbar zoom toast,
Boost/split-view/glance behavior.

#### `OW-126` — Twilight 1.25t readiness

**Status:** `DONE` (static) · **Impact:** Med · **Effort:** M

**Problem:** Twilight adds Little Zen and Zen's own settings window; check
settings/window assumptions and mods.

**Done statically:** `docs/zen-125t-compat-audit.md` records that Zentral
already owns its settings shell and does not open Firefox's preferences page,
and identifies the `navigator:browser` / `Services.focus.activeWindow` window
assumptions. No `1.25t` tag exists yet, so no code guard is guessed.

**Tests:** `tests/zen-125t-compat.test.cjs` pins the audit and targeted live
facts to request. OWNER GATE: actual Little Zen window type/hosts and settings
entry points.

#### `OW-127` — Widget space priority and scroll access

**Status:** `DONE` (static) · **Impact:** Med · **Effort:** L

**Problem:** configurable order in which widgets give up space, and whether a
given widget can be accessible with scroll or never.

**Plan:** add a pure priority resolver and settings/preferences rows first;
preserve current widget order as the default. Scroll access must be readable
and must not add height to the collapsed sidebar. No guess about which widget
the owner wants pinned.

**Implemented statically:** `cleanWidgetSpacePolicy`, `planWidgetSpace`,
`space_priority` / `space_scroll` schema rows and tray `data-zw-space-*`
markers are covered by `tests/ow-127-widget-space-priority.test.cjs` (6 passed).
No widget is chosen as pinned by default and no collapsed height is added.

**Tests:** `tests/ow-123-ow-132-backlog.test.cjs` pins the settings/tests/responsive
contract; product tests after the preference schema is added. OWNER GATE: live
narrow sidebar and scroll behavior.

#### `OW-128` — Weather rain timing

**Status:** `DONE` (static) · **Impact:** High · **Effort:** L · **Depends on:** `OW-107`

**Problem:** Today view says “tomorrow” even when rain is due today. Desired:
`today`, `jutro`/`tomorrow`, `pojutrze`, `in ~45/30/15 min`, `9–15`, heavy
rain, `all day`, readable at all widths/heights.

**Plan:** Owner chose **Option A** — hourly plus optional 15-minute near-term
with hourly fallback — in `docs/weather-rain-options.md`. Implement a pure
next-rain helper, RED test, localized short/long strings, responsive CSS and
the exact `--keep-version` chain/full suite. The one-request refresh policy and
seven-day daily fallback stay intact; missing 15-minute data falls back to
hourly, then daily.

**Implemented statically:** `readWeatherRainSeries`, `weatherRainPlan`,
`weatherRainText`, EN/PL phrase tables, `rainLines` with short/long spans and
bounded outlook scrolling now live in the widgets source/CSS.

**Tests:** `tests/weather-rain-options.test.cjs` pins the API facts, all four
options and the owner's choice; `tests/ow-128-weather-rain-timing.test.cjs`
is RED on the old daily-only contract and GREEN here (8 passed).
OWNER GATE: live text, timing, localization and layout.

#### `OW-129` — Clock quick note chevron

**Status:** `DONE` (static) · **Impact:** Med · **Effort:** M · **Depends on:** `OW-65`, `OW-69`

**Problem:** quick note is shown by default; owner wants it hidden until a small
bottom-right chevron on the clock widget is clicked.

**Plan:** change the default to hidden, add an accessible chevron button with a
bounded scope listener, preserve the existing quick-note opener and OW-69
one-line/Save-button rules, and keep the card height unchanged.

**Implemented statically:** `clockQuickNoteVisibility` and the accessible
absolute chevron are covered by `tests/ow-129-clock-quick-note-chevron.test.cjs`
(5 passed). OW-69's switch and OW-68's one-line row remain intact.

**Tests:** specification pinned; product RED/GREEN with the fake widgets harness
before implementation. OWNER GATE: live click, EN/PL label and narrow card.

#### `OW-130` — Pill menu autohide: click vs hold

**Status:** `DONE` (static) · **Impact:** Med · **Effort:** M

**Problem:** all pill menus' `toggle panel autohide` button: a short
pointer-up or click applies hide once, even when autohide is off; hold toggles
the saved preference. The old mouse-only press cancelled on any move event and
the one-shot path was gated by the saved preference.

**Plan:** copy the pill pin button's proven click/hold recognizer exactly: a
short click always reaches its own action, a 550 ms hold fires its own action
and suppresses only the hold-ending click, pointer movement over 8 px cancels
the pending hold, and pointerup/cancel/blur clear it. Keep one-shot hiding
independent of the saved preference; apply the same `createHoldAction()` pattern
used by the pin / keep buttons to the standalone Notes card pill; do not block
the existing Triple/Super-pin long-press gesture.

**Implemented statically:** the marker-bounded `// <<OW-130 PIN-STYLE
GESTURE>>` block mirrors `ZentralSecondaryViews.uc.js`, with a
`bgalazka-hover-panel-hidden-once` marker for the reveal edge and parent-panel
consumers. The standalone Notes core reuses `createHoldAction()` with a local
one-shot collapse. Coverage: `tests/ow-130-pill-autohide-gesture.test.cjs`,
`tests/ow-130-standalone-pill-autohide.test.cjs`, the updated cross-feature
regression sweep and a real fake-DOM Notes pill test. The existing
Triple/Super-pin gesture is untouched.

**Tests:** specification pinned; product RED/GREEN before implementation.
OWNER GATE: live click, hold and Escape/cancel.

#### `OW-131` — Reminder/event color picker

**Status:** `OPEN` · **Impact:** Med · **Effort:** M

**Problem:** `create reminder...` view needs a color picker that inherits the
category color but allows another color while keeping the category.

**Plan:** add a pure color-resolution helper (`custom ?? category ?? default`),
expose it through the composer seam, store the override without mutating the
category, and keep linked-note recoloring behavior from OW-120 tests intact.

**Implemented statically:** `resolveCalendarItemColor`, composer color input /
Inherit control, EN/PL keys and CSS are covered by
`tests/ow-131-ow-132-note-colors.test.cjs` (5 passed). The override is stored on
the item only; the category is preserved.

**Tests:** specification pinned; product RED/GREEN before implementation.
OWNER GATE: live composer, category persistence and calendar colors.

#### `OW-132` — Colored DEMO notes

**Status:** `DONE` (static) · **Impact:** Low · **Effort:** S · **Depends on:** `OW-131`

**Problem:** DEMO notes should demo each note/reminder being colored on its own.

**Plan:** assign a stable per-demo color to each `DEMO_NOTES` entry and have the
installer pass it through `ensureNote`; do not change existing installed demo
notes on reinstall. Add a fixture test for distinct colors and idempotence.

**Implemented statically:** `DEMO_NOTE_COLORS` and `demoNoteColorPlan` are
covered by `tests/ow-131-ow-132-note-colors.test.cjs` (5 passed). The installer
skips existing ids and never recolours an edited demo note.

**Tests:** specification pinned; product RED/GREEN before implementation.
OWNER GATE: live Help folder colors.

#### `OW-133` — No platform popup may outlive its card (colour well)

**Status:** `DONE` (static) · **Impact:** High · **Effort:** M · **Depends on:** `OW-131`

**Problem (owner report, 2026-11-22):** two symptoms, one cause. Pressing the autohide edge
while Notes held a native `<input type="color">` / `<select>` hid the sheet underneath a platform popup
that is anchored to that control: the popup's grab stayed behind and the whole window stopped taking
clicks. Independently, the composer's colour picker never delivered its value — a colour was picked and
the item did not change.

**Plan:**
1. One in-app colour control, used everywhere a colour is chosen: a swatch that opens hue/saturation/
   lightness sliders, a `#rrggbb` field and the saved quick colours in place. Nothing depends on a
   platform dialog for a value any more.
2. One bounded hold for the controls that still raise platform popups (`select`, date/time/file inputs,
   datalist). While it is engaged every involuntary teardown (panel autohide, hover grace, outside press,
   popover drop, suspended layout) is deferred, and `bgalazka-native-popup-open` is published so the
   panel's own hover guard will not hide underneath the popup.
3. Deferred work goes through one coalescing drain; each teardown step is isolated so a step that throws
   cannot leave a collapsed sheet with a top-layer card over a hidden panel.

**Implemented statically:**
- `// <<OW-133 NATIVE POPUP HOLD>>` … `END` in `additional/notes/ZentralNotes.uc.js`:
  `NATIVE_POPUP_CONTROL` selector, `nativePopupControl()`, `createNativePopupHold()` (bounded by
  `NATIVE_POPUP_HOLD_MS`, refreshed by interaction, released by `change`/`popuphidden`/window focus/
  an outside press, idempotent, one attribute write per state change) and `// <<OW-133 DEFERRED
  TEARDOWN>>` `createDeferredTeardown()` (one timer, one drain, `alive()` gate, isolated steps).
- The sheet instantiates one hold and one drain, and every teardown entry point asks the hold first:
  `collapse()`, `foldWithParentPanel()`, `closeTopLayerForParentPanel()`, `close()` (exempt while the
  module is being destroyed), `drop()`, and `layout()`'s suspended branch. `syncParentPanelHidden()`
  now closes the top layer for **every** non-`leave` trigger, not only for the ones that used to be
  listed. `closeMenu`/`closeDialog` run through one `try/catch` loop in each of them.
- `extension/panels/interaction/ZentralPanelHover.js`: `hoverMenuVisible()` returns `true` while
  `bgalazka-native-popup-open` is on `<html>`, so the panel does not slide away under an open popup.
- `colorWell()` (in-app: swatch, HSL sliders, `#rrggbb`, quick colours, right-click removes a quick
  colour) replaces every native `input[type=color]`: the calendar composer's item override, the shared
  `colorPicker()` (folder style, note colour, category colour) and the folder editor's outline/part
  colours. `zn-color-input` and `zn-cal-compose-color-input` are gone; `.zn-color-well*` styles are in
  `ZentralNotes.css`.
- The calendar card still promotes into its own top layer (it has to beat Big Picture); the risk is
  answered below the card by the hold, not by constraining the card.

**Tests (new, RED on the pre-fix tree):** `tests/ow-133-no-native-popups.test.cjs` (6 checks: source
scan for every platform-popup control in every Notes file, the generated bundle, the hold-coverage rule
for files that keep a picker, and the publisher/reader attribute agreement),
`tests/ow-133-native-popup-hold.test.cjs` (13: the hold on its own, with a fake clock),
`tests/ow-133-deferred-teardown.test.cjs` (18: the drain on its own, plus the guard ordering and the
universal "anything that hides the sheet asks the hold" rule),
`tests/ow-133-color-well.test.cjs` (16: the well's behaviour, the CSS/JS class pairing and the three
surfaces that used the platform dialog). All four fail with `exit 1` against `e993fad` (the scan names
the composer's native colour input; the other three cannot even extract the blocks). `tests/helpers/
source-blocks.cjs` is the shared, string/template-aware extractor.

**Chain (re-run at the end of the export-pictures chunk):** `build-standalone --keep-version` (versions stay **3.4.3**,
no authorized bump), `sync-version --check` → `All versions are 3.4.3`, then the full suite. **Live figures now:
`node tests/run-all.cjs` → `364/364`, `tests-baseline --check` → `no regressions`, record re-saved.** Earlier runs in
this chunk are history and not the current gate.

**OWNER GATE:** pick a colour in the composer and confirm it lands on the item; with a native picker or
dropdown open in Notes, press the panel's autohide edge and confirm the window keeps taking clicks
afterwards; confirm the folder-style and note-colour pickers still look right in light/dark.

---

## NEXT SESSION HANDOFF (version 3.4.3, edit in place, keep it short)

**Rule for every AI session: update State, Completed this session, Known debts, Next action and version here in place. Keep the project version at 3.5.1 unless the owner explicitly authorizes another change.**

**Latest chunk (2026-12-03, export pictures): `OW-149` + `OW-150` + `OW-151`.** `TODO_OPEN_ITEMS.md` §3.1's first question — does the export zip contain the pictures? — answered **no**, and fixed: the zip wrote Markdown only, so every picture link in it was broken. Pictures are now packed at `assets/<note id>/<file>` through the store's allow-listed reader, and the single self-contained `.html` page the owner then chose is in as an extra option. `OW-148` (sidebar reminder colour desync) was finished just before it: the sidebar froze a fully resolved colour into `x.color`, which masked the note and category, and the projector now resolves live through a `colorOf` option. `OW-150` adds the single self-contained page (pure base64/data-URI/inliner helpers, 13 cases, no duplicate assets in the page-mode zip), and `OW-151` closes the same gap in print / Save as PDF: the note's own pictures are embedded at full quality, and an unreadable one prints as a labelled placeholder instead of a broken image. All three are in the table and in their blocks; each is static/fake-DOM work with no live claim, and each carries an OWNER GATE for the file that actually leaves the machine. **§4 item 1 is done too (`OW-125`): `docs/zen-125b-compat-audit.md`**, written against the downloaded `1.25b` tree, and it found a real bug — `relayoutCollapsedFolder` never existed in Zen, so the collapse repair had always been a silent no-op. It also leaves one honest gap: the addon-folder path has no `zen-glance-tab` guard (the tab-drag code does), proposed in the document but not applied because nothing shows a glance tab reaching it. **Next: the owner's remaining §4 items 2–4 and the OWNER GATEs above, or `TODO_OPEN_ITEMS.md` §1.6 P2 (sidebar layout pass), P3, P4–P6, §5 text/localisation** — all static work, none of it guessed.

State: **3.4.3**. FOLLOW-UP 5 (C1) authorized **3.4.2** so Sine could deliver the Boost/Widgets split; OW-121's initial readability release advanced the shared version to **3.4.3**. The owner then reported the card was too white and roughly three times too tall: this correction uses the normal Widgets tertiary surface and neutral buttons, mirrors its existing background/text overrides, and places all four 24 px actions on one row at a 170 px sidebar (2×2 below 150 px of card content). Headless Chromium confirms that a 146 px host provides 130 px of card content, and an exact 146 px content width also uses the readable 2×2 fallback. The Boost standalone manifest borrows the two existing Widgets appearance settings. The prescribed build was inadvertently run with `--bump`, briefly advancing to 3.4.3 without owner authorization; that bump was corrected to 3.4.3 using `sync-version.cjs --set 3.4.3` and the standalone build with `--keep-version`. Generated bundles/locks, preferences and z-map are current, and all version markers are 3.4.3. The translated title, action IDs, Restore details, Game Mode state, toast, seating and no-Widgets-API ownership remain unchanged. `docs/boost-widget-preview.html` covers six widths/four themes and a custom override sample; the 146 px boundary has a headless Chromium layout check, not real-sidebar evidence. The broader 170 px preview and real-sidebar checks remain OWNER GATES, as do earlier W1–W7 and Notes/Restore checks. No live Zen/Sine visual or performance result is claimed. The pill pin button's click/hold behavior and standalone Notes card gesture remain unchanged.
**`OW-134` — the widgets tray is the idle cost (owner's per-feature probe, 2026-12-03, this chunk).** The owner ran `tools/console/probe-feature-cost.js` (Zen 1.25b, 6 cores, 3 passes, 12 s/row). Baseline 263.9 % of a core; **widgets off = 4.4 %** (98 % of the baseline, all three passes); notes 252.5 % (4 %), rss 263.8 % (0 %), video 259.4 % (2 %); `boost` also read 3.5 %, so Boost's own timers behave like the tray's. The same row carried the mechanism: 169 `data-zw-space` writes per 12 s — one per card per pass, ~14 passes/s — with `data-zw-position`/`data-can-move`/`data-zw-look`/`data-zw-space-mode`/`data-zw-space-pressure`/`hidden` beside it. `syncWidgetsAndLayout()` rewrote every one of those attributes on the tray and on every card on every pass, whether or not the value had changed, and `--zw-card-bg` was removed and re-added each time. A layout pass is not a change: three guarded writers (`setAttr`, `removeAttr`, `setVar`) now compare first and touch the DOM only on a difference, so a still window produces no writes at all. `tests/ow-134-widget-write-budget.test.cjs` (5) drives the real pass through `api.remeasure()` with the harness's new opt-in write ledger; twenty identical passes write nothing, a real change writes once, and the old module fails it with exactly the probe's writes. `tests/ow-127` was moved onto the guarded writer. The probe itself had two bugs the owner's run exposed and both are fixed: `ChromeUtils.requestProcInfo()` returns a **Promise**, so every per-process column was empty (`processes: (none)`, `0 MB`); and the "feature was active again" warning read the state *after* the resume, so every honest row carried it. `panels` (`failed`) and `panel-enhancements` (`blocked`) cannot be suspended and are reported as skipped rows. Playback of the fixed probe has 13 cases. The owner then reported that **the tray was not visible** during that run, so the cost was the pass, not the painting: `ensureTray()` chose a mount target on every pass, which reads `getBoundingClientRect()` of the tab strip (a forced layout) and lets the observers arm the next pass. A pass now returns before any layout when its cheap key (enabled ids, space/order/appearance prefs, tray presence, last area identity) is unchanged; observers, resizes, reveals and `api.remeasure()` force the full pass, and `api.measureIfIdle()` is the guarded door the timers use. `tests/ow-134` (6) fails on a forced `getBoundingClientRect()` count of 20 idle passes: zero. OWNER GATE: re-run the level probe and the feature probe on this build — the widgets row should stay cheap, the baseline should fall (widgets fix alone removes most of the idle cost, i.e. level 3 of the tray problem), and the per-process columns and warnings should now be populated and quiet.
**`OW-147` — the hover-reveal button is written only when it changes (2026-12-03, this chunk).** Same rule as OW-144, smaller blast radius. `syncHoverPanelAvailability()` is not on a timer, but five paths call it — a preference change, a click on the reveal ledge, a held press, a pointer exit, and the rebuild of the reveal edge — and each pass wrote **nine** properties on `#zen-app-hover-reveal-btn` whether or not anything had changed: `title =` with the same string, `setAttribute("aria-label", btn.title)` right after, `removeAttribute("data-hold-active")` on a button that never had it, `aria-pressed` derived from `btn.dataset.active`, and `data-active` / `data-once-hidden`. `#zen-app-hover-reveal-btn` with `@data-active` are two of the targets the owner's feature probe named by number. Every write now compares first, and a stale duplicate `aria-pressed` write was removed: it read `btn.dataset.active`, a copy of the value the sync had just written, so it was a second unguarded write that could also report a stale state. `tests/ow-147-hover-button-write-budget.test.cjs` (4) reads the real source and fails all four cases against `9e0e129` before the change.
Also audited in this chunk and found already correct, so nothing was changed: `ZentralAppearance`'s artwork-scale pass (one rAF, writes compared, measurement completed before any write), the app badge loop and its preference observer (both correctly registered, removed and guard-first), `updateAppBadge` (every write compared), the video preview's three intervals (all pause-aware), and `updateWebToolbarState` on the 10 s fallback poll (early-returns unless a panel is open, and every write compared). The audit that found OW-147 ranked every function reachable from an interval, rAF or observer by how many unguarded writes it contains; the remaining high counts are constructors (`makeShell`, `ensureVerticalResizeHandles`, `button`, `setIcon`) that run once per element, not per pass.

**`OW-145` — CLOSED: `panels` resumes on its own, without the probe's rescue (2026-12-03, this chunk).** Every pass of the owner's feature probe printed `switched: suspended -> resumed (retried after being failed)`. That is not a probe artefact and not a cosmetic log line: `suspend()` destroys the feature scope, which runs the coordinator's cleanup list and therefore takes every part's listeners and nodes away, but the **parts' own bookkeeping survived**. `runPart()` returns early for a record that is still `active`, and `prepareParts()` skips a part that still holds an iterator, so a resumed coordinator asked to start parts that were, as far as it could tell, already running. The throw that followed is what `failed` the row. The failure path for `panels` had already learned this — it resets each part to `registered` and clears its iterator, with a comment saying exactly why — and `suspend` never did. It does now, through `resetPartsOf(coordinator)`: only parts that require **this** coordinator, only when their other dependencies are active, and never a part the person switched off (`disabled` is theirs, not a resume's). `tests/hardcore-startup-gate.test.cjs` was taught to pass the new helper into its own cut of `suspend` (still 20 cases).

**OW-145, corrected twice (2026-12-03, later the same day).** The first version of the reset matched on `part.requires`, and **no panel part sets `requires`**: the catalog links a part to its coordinator through `contextDependencies` (`geometry` names `["panels"]`, `corner-panels` names its siblings plus `"panels"`). So the helper matched nothing, and the browser would have kept the exact bug the entry above says it closed. Its test passed anyway, because the test had invented its own manifest whose parts carried `requires: ["panels"]` — a test with a manifest of its own only proves that the test agrees with itself. Both are fixed: the reset keys on `contextDependencies`, and `tests/ow-145` now **evaluates the real `loader/ZentralCatalog.js`** through the module loader and asserts all seven real parts go back to `registered` with no iterator. Checked by reverting the membership test alone: two cases go red, and they name the cascade. The process rule that came out of it, worth keeping: a manifest constant in a test must come from the catalog, never from the test's imagination. A second version of the guard also waited on "whole features the part names" — every part names only `panels`, so that branch was dead code and is gone rather than left looking like a safeguard. The one thing that could not be waited on is a sibling: `corner-panels` names `panel-toolbar`, which names `corner-panels`, and all of them are torn down together, so requiring an active sibling would skip all seven and restore the bug. `tests/ow-145` (7) asserts that cycle as a property of the real catalog rather than trusting the comment.

**`OW-146` — the pseudo tabs and folder of Notes now leave with Notes (2026-12-03, this chunk).** The owner saw it in the sidebar: after Notes unloaded, its pseudo tabs and its pseudo folder stayed, the folder centred and title-less. There are two teardowns in `additional/notes/ZentralNotes.uc.js`, and unload ran the weaker one. `bindZen(false)` removes the window listeners, hides the hover card and closes the row menus; only `zenTeardown()` calls `zenApi.removeAll()`, which sweeps the marked tabs wherever they ended up and retires the NOTES root and its sub-folders. `zenTeardown()` was reachable from exactly one place — the preference observer for `zenMode() === "off"`, i.e. the person switching the *sidebar* off — so switching the Notes *feature* off, or unloading the mod, left the DOM behind. Cleanup now runs `zenTeardown()` (with `bindZen(false)` still inside it). `removeAll` can only ever touch our own marks: every sweep is filtered, and a folder that holds a tab the person put there is released as an ordinary folder rather than deleted. `tests/ow-146-notes-unload-retires-sidebar.test.cjs` (4) pins the one-teardown rule and that ownership.

**`OW-144` — `panel-enhancements` was writing on every animation frame, and Notes was painting Little Zen (2026-12-03, this chunk).** The owner's feature probe measured `panel-enhancements` from inside its own suspension window: **186.6 % of a core, 84.9 % main thread, 98.5 mutations/s, timer max late 2680.9 ms**, and the browser process at **3579 → 3911 → 4402 MB across the three passes**. The mutation targets named the writer (`@bgalazka-tab-panel-launcher` 147–196 writes, `@data-active` 163–215, `@class` 150–199). The writer is `syncControls()` in `extension/panels/floating/ZentralPanelEnhancements.js`: it runs from the coalesced `requestAnimationFrame`, and on **every frame** it ran four `getElementById` calls and up to four `remove()` calls for legacy controls that are retired once and never return, `classList.add` on the move button, a `title =` and a `setAttribute("aria-label")` with the same string, and `classList.toggle` / `aria-disabled` / `hidden` / `title` / `aria-label` / `pin.title` on the pill and dual-view buttons. A write that assigns the value already present is still a DOM mutation — it wakes every observer in the window and invalidates style for that node, which is exactly the 98 mutations/s and the retained memory. The retirement is now a one-time act behind `retiredLegacyControls`, and **every** write compares first, the way the widgets tray and the Boost card already do. `tests/ow-144-panel-enhancements-write-budget.test.cjs` (3) reads the real source, requires a comparison for every write in that function, and was verified to fail against `6ccaddb` on all five write kinds before the fix.
Same chunk, the Little Zen leak the owner's doctor found: `additional/notes/ZentralNotes.uc.js` enumerated **every** `navigator:browser` window to place the Notes toolbar button and injected the toolbar stylesheet into each, so the URL-bar-sized Little Zen window received `zentral-notes-toolbar-style` even though the loader had skipped it. `notesWindows()` now filters on the loader's own published decision, `window.ZentralSkippedWindow`. Owner evidence for the closed rows: doctor in a normal window healthy (26/27 features, `panels` active, tray 1), doctor in Little Zen `ZentralSkippedWindow` correct with no runtime and no tray, idle probe `off` = **1.2 % of the machine** with 0.6 % at level 1 and 0.7 % at level 2. The `panels` resume that only worked because the probe retried is OW-145 below, now closed in code.
Still OPEN from the same run: the Notes calendar subtree mutating at level `off`. What is known, and what is not: level `off` is **level 0**, i.e. Hardcore disabled — nothing is suspended there and no pause hold is taken, so "the Notes calendar runs at level 0" is the **correct** contract, not a violation of it (the Notes time tick reads `performanceSwitch.isPaused()`, and the agenda controller re-checks `getEnabled()`). What remains unexplained is *how much* it repaints while idle and whether it repaints at all when the card is **closed** — the old report could not say, because `targets` keys on `#id` else a bare nodeName, so every `.zn-cal-*` div collapsed into one anonymous `<div>` bucket. `tools/console/measure-idle.js` now reports mutations **by component** (`notes` / `widgets` / `boost-widget`), the **busiest node names** (`.zn-cal-time-view`, `.zn-cal-time-grid-row`, …), and whether the Notes card was **open, closed or absent** during each row. Running the probe once more answers it without another round of source reading: `closed` + a non-zero `notes` count is a repaint-with-nobody-looking bug (the `store.on(...)` subscription or the `ResizeObserver` fit loop feeding itself); `open` + a steady count is the visible calendar doing its 60 s minute work, which level 1 already removes by suspending the module.

**`OW-142` — the suite is green, and a saved expectation now says WHAT changed (2026-12-03, this chunk).** The three
files the automatic run called red were all ours, not pre-existing, and each had a different cause: `colorful-folders`
and `colorful-folders-tree` asserted CSS out of `ZentralColorfulFolders.uc.js` after `5a2e346` moved the rules into
`ZentralColorfulFolders.css` (the assertions now read the sheet and resolve its `__FC_*__` tokens the way the module
does); and `ow-119` pinned a sha256 of `ZentralCompactHover.uc.js` that `0b7dd94` had deliberately changed. The same
work found a real defect those tests were accidentally hiding: `ZentralColorfulFolders.uc.js` chained
`window.ZentralModuleLoader.readText(...)`, so a window without that loader threw a `TypeError` out of the module. The
sheet install is now a guarded local function, a missing sheet degrades to "no accent line" and never gates the rest of
`init`, and a test pins it. **New tool: `tools/tests-baseline.cjs`** — `--save` records every test file's pass/fail,
its own assertion count and the sha256 of the test file; a plain run then classifies each red as `BROKEN` (test
unchanged, so the CODE moved under it) or `EDITED` (the test itself changed), and reports `FIXED`/`COUNT`/`REMOVED`.
Record saved at `docs/TESTS_BASELINE.json`; the full suite is **358/358**. Its first real use caught the two regressions
this chunk itself caused (`z-heights` stale map line numbers, `ow-119` bundle hash) — exactly the "you will know the
change" the owner asked for.

**`OW-143` — `tools/console/doctor.js`: a read-only state report for the live window (2026-12-03, this chunk).** The two
probes answer "what does this cost" and must change state to do it; there was nothing to paste when the question is
"what is the state". The doctor reports the window type and whether the gate skipped this window, every feature with
its state and reason, the performance-mode snapshot, our nodes (count, parent, hidden, owner) and what follows the tray,
our stylesheets, leftovers from an earlier load, and — when `panels` is not active — points at the reason the runtime now
prints. It is **strictly read-only**: no preference, attribute, node or file write, no timer, interval, observer or rAF,
and no global it leaves behind; `tests/ow-141` fails if any of that is added. The only side effect is its own clipboard
report.

**`OW-141` — nothing added for measuring runs in the background (2026-12-03, this chunk).** The owner asked for this
directly. `tests/ow-141-nothing-runs-in-the-background.test.cjs` (6) proves: the measurement harness installs all three
of its timers/rAF inside `measureRow` only and releases each in a `finally`; both console probes disconnect their
observers and stop their timers on every exit; no shipped runtime file references a probe or the baseline tool; and the
widgets module still installs no interval of its own. Writing it found two real leaks: `measure-idle.js` and
`probe-feature-cost.js` both released their rAF loop, 100 ms timer and two document observers only on the happy path, so
an error mid-row left the probe costing the window it was measuring. Both now release in `finally`.

**`OW-125` — Little Zen: the deferred question, answered from the tagged 1.25b tree (2026-12-03, this chunk).** The 1.25t
readiness audit explicitly deferred this ("the exact Little Zen window type … not available in a tagged build"). It is
tagged now, and the answer is the branch the audit worried about: `ZenLittleWindow.sys.mjs` opens the window through
`BrowserWindowTracker.openWindow`, so it is the **same `browser.xhtml` chrome**, sized to a URL bar — the technical gate
was satisfied and the whole mod would have loaded into a window with no sidebar. The gate now skips
`zen-little-window-urlbar-only` (the marker `ZenLittleWindowChrome.mjs` sets on the document element) and the
`zen-little-window-` class prefix, in `loader/Zentral.uc.js` **and** in the standalone shim every bundle carries.
`tests/window-gate.test.cjs` (11) covers the attribute, the class, a normal window, and the bundle's own copy.
OWNER GATE: open Little Zen on 1.25b and confirm `window.ZentralSkippedWindow === "a Little Zen window (1.25b:
URL-bar-sized, no sidebar)"` and no tray/panel appears in it — or paste `tools/console/doctor.js` while it is focused.

**`OW-140` — CLOSED: the idle loop is gone, and off-level now costs what off-level should (2026-12-03, this chunk).** The
owner's probe after `860cbc7` at level `off`: 6.9 % of a core (was 232.9 %), main thread 4.6 % (was 96.6 %), frames over
50 ms **0 of 2155** (was 158 of 168), mean frame 5.6 ms (was 71.1), and `zw-tray` / `zbw-card` gone from
`added`/`removed` entirely. Level `off` is now indistinguishable from `2`, which is the point: suspension is no longer
what buys a quiet window. Remaining at `off` is bounded once-a-second work: `paintValue` wrote `textContent` and four
attributes unconditionally, and `textContent = x` replaces the text node even when `x` is unchanged. It now compares
first (look test 12). Open follow-up, unscheduled: the ~24 `@zentral-boost-widget` attribute records per 12 s and
`@data-zbw-level 12` come from the same metric repaint; they are cheap now but could be folded into a single
`onChange`-driven paint if the owner wants zero.

**`OW-138` — the two real movers found and fixed: a wrong bitmask and a self-anchor (2026-12-03, this chunk).** Corrects
`OW-137`, which was mistaken. The probe's `div#…zw-tray` name does **not** prove re-creation: `nameOf` in
`measure-idle.js` reads `className` when the record is *reported*, so a moved node prints its class too. The tray was
moved. Two independent causes, both in `trayPlacementOk`: (1) it asked `anchor.compareDocumentPosition(tray)` and
accepted only `FOLLOWING (4)`, the side the tray does *not* belong on — a correctly placed tray answers `PRECEDING (2)`,
so every pass judged it misplaced and re-inserted it; (2) the tabs branch of `chooseBottomMount` returns
`before: tabs.nextSibling`, so once seated the tray is its own anchor and the rule answered `false`, moving again.
Every existing test passed because no fake implemented `compareDocumentPosition` or produced `before === tray`, so they
took the sibling-walk fallback and never exercised the real branch. New cases 1a (spec-accurate bitmask) and 1a2
(self-anchor) both failed before the fix. Each tray move un-seated the Boost tile and vice versa: 161–162 moves each in
12 s, once per frame, `#TabsToolbar-customization-target 644` childList records = 161 passes × 2 nodes × add+remove.

**`OW-139` — `panels` was deadlocked by its own parts, and the runtime now says so (2026-12-03, this chunk).** The probe's
new line `retry: still blocked — geometry=stopped, …` named it: a `panels` *source* is a part of the coordinator, armed
by `runPart` from inside it, yet the activation gate demanded those sources be `active` first — a circle. Every start
has them `stopped`, so `panels` never started and `panel-enhancements` was parked behind it. The failure path also
marked parts `stopped` (terminal) and kept half-run iterators, so even a retry resumed a dead generator. Fixed:
one `unmetDependencies` predicate shared by the activation loop and the reporting sweep (they previously disagreed),
parts in `registered/active/blocked/stopped` are startable by their coordinator, `failed`/absent parts still block and
are named with their error, and recovery returns parts to `registered` with cleared iterators. `hardcore-startup-gate`
20/20, including the deadlock case at the gate and the report.

**`OW-137` — the tray is re-created, not moved: instrumentation before another patch (2026-12-03, this chunk).** The owner's second idle run did not move (58 ms frames, 145 over 50 ms) and its node names corrected the previous diagnosis: `added: div#zentral-sidebar-widgets.zw-tray 145` is the node *with its class*, which only `ensureTray()`'s create branch produces. The tray is therefore rebuilt and the old one removed ~145 times in 12 s; `OW-136`'s sibling-order fix was a real defect but not this loop (166 before, 145 after). Rather than guess again, the tray now carries `__zwOwner = instance:<n>` from a module-level counter shared on `window.__zwInstanceSeq` (two ids in one window = the module was evaluated twice, e.g. a standalone copy beside the full pack), and `ensureTray()` logs one line naming the owner of any tray it finds already in the document. `tests/ow-134` case 8 pins **node identity** across 20 idle passes. Also fixed: the activation sweep's blocked reason listed all six panel sources without state (`geometry, corner-panels, …`) — it now prints `panel-toolbar=blocked, panel-styles=missing` so the one that failed is visible; and the feature probe now requests one `retry()` for a row it *refused to switch*, which is why `panels` reported `refused (blocked)` in all three passes without a single recovery attempt. Version stays 3.4.3. OWNER GATE: paste `probe-idle-*.js` again and send the `[ZentralWidgets] tray re-created` lines and the new `panels  refused (blocked) — …=…` line from the feature probe — those two strings name the cause directly.

**`OW-136` — the tray and the Boost tile were moving each other once per frame (2026-12-03, this chunk).** The owner's idle probe (sidebar visible, tray on screen, video playing) printed `added: #zentral-boost-widget 166, #zentral-sidebar-widgets 166` and the same for `removed`, with `frames: mean=68 ms`. 166/12 s = 13.8 Hz, 1/68 ms = 14.7 Hz: the two sidebar cards were being detached and re-inserted once per frame, and each insert is a `childList` mutation that wakes the other owner's observer, so the loop sustained itself with no input at all. Cause: two hard placement rules on one slot. The widgets tray required `tray.nextSibling === anchor`; the Boost card required `flowTile.nextSibling === before` after re-aiming itself at `tray.nextSibling`. The tray inserting before the bottom chrome displaced the tile, the tile re-seating displaced the tray, forever. Fix: the tray's rule is positional (`trayPlacementOk` — right side of the anchor, with another Zentral card allowed in the gap, but not the sidebar's own chrome, so a tray that really moved is still put back), the Boost tile keeps its strict rule against its own anchor, and its `tray.nextSibling` re-aim is removed. The widgets module still never names another package (`boost-widget-coexistence` case 3 enforces it). Also: `applyContrastSafety` in the Boost card stripped and re-set its two contrast attributes on every call; now written only on a difference. Tests: `boost-widget-coexistence` grew cases 1b/1c, which cut both predicates out of the shipped sources and prove they accept the same settled sibling order in both directions (the DOM fake cannot see the loop because a fake `MutationObserver` does not re-fire on a childList change — that is stated in the test). Version stays 3.4.3. OWNER GATE: re-run the idle probe on this build; `#central-…` frame time should drop to ~5 ms and the `added:`/`removed:` lines for the two nodes should disappear.

**`OW-135` — a failed feature is no longer dead, and a long run says where it is (2026-12-03, this chunk).** The owner's console log from the three-pass feature run carried one line that explained the two skipped rows: `ZentralPanels.uc.js:2423 TypeError: ctx.periodicFallbackPollingEnabled is not a function`. `panels.init()` runs again on resume, and on that path it can run before the `panel-toolbar` part published its lazy getters; the missing function threw, the row went `failed`, and `resume` refuses a row that is not `suspended` — so one throw cost the owner `panels` **and** its fallback poll until a restart, and the probe reported `panels skipped: refused (failed)` in every later pass. Three changes: (1) `fallbackPollingAllowed()` in `ZentralPanels.uc.js` — an absent getter means "no poll", a throwing one is one `console.warn`, never an exception out of `init`; `tests/g6-automatic-wake-guards` (12) now runs the real `syncPanelFallbackPolling` body against four `ctx` shapes (absent / throwing / `false` / `true`); (2) `ZentralRuntime.retry(id)` — failed-only, whole features only (a panel part belongs to its coordinator, as in `suspend`), clears the error, re-arms the row and goes through the normal activation pass behind the same `activationReady` gate as `resume`; `tests/hardcore-startup-gate` (16) covers the recovery, the refusals and the gate; (3) the feature probe retries a row whose resume left it `failed` once and reports `resumed (retried after a failed init)` instead of silently dropping that feature for the rest of the run. Two probe defects the same report exposed are also fixed: `requestProcInfo().cpuTime` is **nanoseconds**, so the per-process columns printed 237,546,827 % of a core (now a share of a core, `tests/feature-probe-snippet` pins it at hundreds of percent for a 250 ms reading in a 0.1 s row); and the probe was silent for its whole 15-minute run — it now prints `[feature probe] x/y  pass p/3  <row>  (left ~N min)` before each row, a heartbeat every 3 s from inside a row, the row's own `% of a core / mutations / paints / resumed` line, and the total; `tests/run-all.cjs` prints `[run-all] x/y  elapsed  ok|FAIL <file>` per finished file, the failing line and location immediately, and a dot every 5 s from the file still running. Version stays 3.4.3, no setting changed. OWNER GATE: re-run the feature probe on this build — `panels` and `panel-enhancements` should now produce real rows instead of skipped ones, and the run should be readable while it happens.

**`G12` — Game Mode takes Hardcore level 2 (2026-12-03, this chunk).** The owner measured level 2 live and reported a large CPU drop, about **a tenth of the main process's previous CPU use** (docs/perf-audit-p4.md now records it as an owner reading, an order of magnitude, not a benchmark), and asked that Boost's Game Mode apply that same level automatically with no restart. `ZentralHardcore` grew one contract: `setMinimum(name, level)` / `releaseMinimum(name)` with `window.ZentralHardcore.{level, saved, status, setMinimum, releaseMinimum}`. A held minimum is ephemeral — it never writes `zen.workspace.zentral.hardcore_level`, each name is one Map entry, the effective level is `Math.max(saved, ...minimum)`, and releasing it applies the saved level again in the same window. Boost holds the name `game-mode` at level 2 on entry and releases it on exit, on teardown and on the window's `unload`, and reports `gameModeState().hardcore` (`held`/`released`/`unavailable`) plus `.hardcoreLevel`. A saved level 3 is never lowered, a window that started inert takes no minimum, and a pack without the mode keeps running Game Mode and says `unavailable`. New suite `tests/g12-game-mode-hardcore.test.cjs` (10) boots both real files in one fake window; it is RED on the previous tree (both modules separately, exit 1) and green now. Copy/wording, the Boost README guide, the settings description + its Polish text, generated preferences (612) and the bundles were rebuilt with `--keep-version`; `hardcore-mode` (17), `ow-121-boost-ux` (6), `boost-standalone-widget` (16) and `ow-110-boost-audit` (8) were updated for the new strings and the one extra `unload` listener. Pre-existing failures not caused here: `colorful-folders` (26/28 failing on base), `colorful-folders-tree` and `ow-119-compact-tabs-look-regression` (both fail on base `b7ebc8c`). Version stays 3.4.3. OWNER GATE: switch Game Mode on in Zen and confirm the level-2 CPU drop is the one measured by hand, then off and confirm the saved level returns.

**Note file actions (2026-12-02, this chunk).** The note right-click menu (live notes and the Notes Trash) gained three rows. **Show in folder** uses `nsIFile.reveal()` and falls back to opening the parent folder. **Open in Obsidian** hands `obsidian://open?path=<absolute path>` to the external protocol service and stays disabled, with the reason shown, until a `.obsidian` folder is found above the notes folder; that lookup starts when the menu opens, never at start-up (an eager start-up open made every window read the notes folder and broke the calendar conflict test). **Delete to the system Trash** is Windows only: js-ctypes `shell32!SHFileOperationW` with FO_DELETE | FOF_ALLOWUNDO, refused unless `SHQueryRecycleBinW` answers for every drive involved, hidden on other systems. Gecko has no OS-Trash API (`nsIFile` has `reveal`/`launch`; `IOUtils` only `remove`), so `moveToTrash` is not called. Pure parts are in `__zentralNotesTestSeam.core` (`parentPath`, `obsidianOpenUri`, `windowsDriveOf`, `windowsTrashFrom`, `windowsTrashOutcome`, `runSystemTrash`); the store has `notePath(id)` and `trashToSystem(id, trashFn)`; 22 `tree.note.*` strings in `en.js`/`pl.js`; `tests/notes-menu-actions.test.cjs` (15). Version stays 3.4.3.

**Trash probe report (2026-12-03).** The owner's first `tools/console/trash-probe.js` report (Zen 1.25b, Windows) showed the real environment: `IOUtils` has `remove` only, `nsIFile` has `reveal` and `launch` and no `moveToTrash`, and js-ctypes is a module, not a global. It also showed a bug in the shipped action: `ctypes/shell32: can't access property "ptr", K.wchar_t is undefined`. js-ctypes has no `wchar_t` type (Gecko `js/src/ctypes/typedefs.h`), so the shell was never built and the row stayed unavailable on Windows. The probe and `windowsShell()` now use `char16_t` (Windows `wchar_t` is 16 bits). `tests/trash-probe-snippet.test.cjs` (10) replays the probe and the shipped `windowsShell()` against a fake ctypes that offers only the real js-ctypes names, and a guard checks every ctypes name both use against the Gecko type list; it was RED on the old code and is green now. The Recycle Bin move itself is still unproven: it needs a second probe run.

**Settings window language (2026-12-03, this chunk).** An open Settings window now follows the central language at once, and a closed one is rebuilt in the new language when it is opened next. Every settings text is generated from its English key, so the window is built again: `ZentralSettings.recreate()` replaces the modal (stopping key recordings and removing the old window listener), the runtime assembles the new one, and the category, the search text, the open sections, the scroll position and the focus are put back. The window remembers its language in `modal.dataset.settingsLang`; a pref observer on `zen.workspace.zentral.language` rebuilds an open window after the change event has finished, and `Settings.open` rebuilds a stale one. FeatureSettings and the Colorful folders hook drop the window listeners of the window they replace. New suite `tests/settings-retranslate.test.cjs` (10) runs the shipped pieces against the fake DOM; it was RED before the change. Standalone rebuilt with `--keep-version`; version stays 3.4.3. No real Zen run: the rebuild of a real window is not verified here.

**Sidebar layout pass (2026-12-03, this chunk, performance P2).** The sidebar layout pass no longer runs while Zen is moving the compact sidebar. In compact mode a pass now waits until the sidebar has been still for 120 ms or until the transition that moves it has ended (never longer than 1 s) and then runs once, with the final geometry. A deliberate change is never held back: the window is resized, customization ends, a workspace is switched, a `zen.view.*` preference changes, or a caller asks through `requestSidebarLayout`. Outside compact mode nothing waits, as before. The loop that re-ran the pass on every frame of a transition while a panel was open is gone in compact mode; the panel is placed again only when something it is placed from has changed; the sidebar is looked up once per pass, and everything the pass reads is read before it writes anything. The diagnostics line `Sidebar layout` gained `deferred`, `rootWrites`, `panelMoves`, `panelKept`, `quietMs` and `maxWaitMs`; `tools/console/measure-compact-reveal.js` prints them without a change. In the test harness one reveal went from 5 passes, 9 root writes, 5 panel placements and 40 reads to 1 pass, 2 root writes, 1 placement and 9 reads; a hover cycle from 10/18/10/80 to 2/4/2/18. New suite `tests/sidebar-layout-budget.test.cjs` (18) runs the real tracking on a fake window and holds that budget; it is RED on the previous runtime. `tests/sidebar-layout-throttle.test.cjs` (13) holds the wait rules. The visible change: with a panel open, the panel now moves when the reveal has ended instead of in steps during it. The sidebar's position cannot come from the ResizeObserver (a translated sidebar does not change size), so the pass still reads it, once. Standalone rebuilt with `--keep-version`; version stays 3.4.3. Not measured in real Zen: the owner re-runs the probe to see the new counters.

**Note file names (2026-12-02, this chunk).** Every note file is now `Title.ID.md`: the note's first heading without the characters a file name cannot hold, then its id (a note without a title keeps `<id>.md`). When the title changes, the file and its `.bak` are renamed and the links to it in the other notes are rewritten and saved without touching their `updated` time. Files from earlier versions (`<id>.md`) are renamed once, at start-up, inside the coordinated load step; the step is idempotent. A link is resolved by exact file name, then by id, then by the old rule, so old and stale links keep opening the note. A file renamed outside Notes gets one id written into its front matter before the rename, and a file whose front matter is gone is recognised by the id after the last dot. Other windows are told the new name (`kind: "renamed"`; `saved` carries `file`) and follow it. Backups: restore finds the existing file by id and renames it back; ZIP archives keep `notes/<id>.md` with their internal links rewritten; Obsidian import links use the imported note's future file name. The pure rules are in `additional/notes/parser/ZentralNotesParserGraph.js` with inline fallbacks in the monolith. New suite `tests/notes-file-names.test.cjs` (14), 17 existing suites and two test helpers updated; full suite `332/333 test files; 1 failed` — the one failure is `tests/notes-p2-ui.test.cjs`, which fails identically on the base commit `b7ebc8c` and is not caused by this work. Standalone rebuilt with `--keep-version`; languages, settings and version checks green; version stays 3.4.3.

**`OW-151` — print / Save as PDF prints the pictures (2026-12-03, this chunk).** The owner asked how hard it would be; the answer was "about fifteen lines", because both hard pieces already existed, and the current behaviour was an oversight rather than a limit: `printNote` wrote the plain `exportHtml`, whose "[picture: …]" placeholder is correct for a page that may sit beside its assets and wrong for one that cannot.
It cannot, and that is the whole argument for embedding rather than linking: the page is written to `PathUtils.tempDir/zentral-notes-print`, so `assets/<note id>/<file>` can never resolve there. The print page is therefore built like the single-file export, and `printPageHtml` (pure, in the core) is what `printNote` calls; `printNote` itself is a thin caller that writes the page and opens the tab.
Originals are embedded byte for byte — no canvas pass, no resize: Firefox writes the JPEG/PNG data into the PDF at the file's own quality, and re-encoding is exactly what a PDF must not do to a photo. The cost is size and it was measured, not guessed: base64 is **+33 %**, so a 300 KB screenshot becomes 0.4 MB, a 2 MB photo 2.7 MB, and the 5 MB per-picture cap becomes a 6.7 MB temp page. A note with several photos opens its print preview more slowly; that is the trade the owner chose (quality first).
The failure case needed one new idea rather than reusing the export's: a refused picture keeps its plain reference in the single-file export (the page may be moved next to the assets), but in a temp page that reference prints as a broken-image icon. `inlinePagePictures` gained `missingAs`, and print passes `pagePlaceholder`, which replaces the **whole `<img>` tag** with the same `<span class="zn-picture">` element the HTML export uses — so the PDF shows `[picture: holiday.png]` and no dangling attributes, and the console gets one line naming what was dropped.
The PDF notice in the export dialog said "images load from the web" and left local pictures unmentioned; it now says the note's own pictures are printed at full quality, that several photos make the preview slower, and that an unreadable picture prints as a placeholder. `tests/notes-media-embeds.test.cjs` pins both halves of that notice.
Tests: `tests/notes-export-zip-pictures.test.cjs` is now 13 cases — the print page embeds the picture and leaves **no** relative asset path, the print script appears exactly once inside the document, a refused picture becomes the placeholder with no dead `src` and no `alt="…">` tail while still printing, a missing reader falls back to the old behaviour, and a note without pictures gains no markup. Checked against a mutant that restores the old `printNote` call: it fails on "the picture is embedded in the print page". Suite 365/365, baseline re-saved, version 3.4.3.
OWNER GATE: print one note with a photo and look at the preview — the picture must be there at full quality, and a page break must move it rather than split it (`break-inside: avoid` is already in `EXPORT_CSS`). A picture-heavy note is also the case to time: the preview's own delay cannot be measured from here.

**`OW-125` — done against the real 1.25b tree, and it found a live bug (2026-12-03, this chunk).** The row asked for the audit "as in" the 1.24.3b and 1.25t documents. Tag `1.25b` resolves (no `v` prefix — `releases/tags/v1.25b` is a 404), commit `046d15f`, published 2026-11-29, Firefox 161.0, and the ~30 MB source tree was downloaded so every statement is read from the tree rather than from release-notes prose. Zen ships as patches over vanilla Firefox, so the window structure lives in `src/browser/base/content/*.patch` — that is why an earlier reading found no `browser.xhtml`.
Everything Zentral keys on survives: `#navigator-toolbox` (now `persist="width style"`), `#zen-essentials`, `#zen-tabs-wrapper`, `#tabbrowser-tabs`, `#tabbrowser-tabbox`, `#tabbrowser-tabpanels`, `#zen-appcontent-wrapper`, `#browser`; `zen-compact-mode` still written to the root; `zen-right-side` still written to **both** the root and the toolbox, which is what `nativeSidebarSide()` reads; `gBrowser.pinTab`/`unpinTab`; `createFolder` honouring `id`/`label`/`renameFolder`/`collapsed`/`workspaceId`; the three `--zen-folder-*` variables still painted by Zen's own `ZenFolder.mjs`; `zen-workspace-switched`/`zen-pinned-changed`. Little Zen is the case the window gate exists for: 1.25b keeps `windowtype="navigator:browser"` and marks the URL-bar-only mode with `zen-little-window-urlbar-only`, exactly the marker the gate reads. The new Alt+click/Ctrl+Alt+click cannot be swallowed: Zentral's `click`/`mouseup` listeners are capture-phase but never call `preventDefault`/`stopPropagation`.
Two things the audit deliberately does **not** do. It does not patch the addon-folder path for glance tabs: `ZentralTabDrag` already refuses `zen-glance-tab`, `putAddonHostTabInFolder` has no such guard, and nothing shows a glance tab reaching it, so the one-line guard is written in the document as a proposal with the test it would need. And it does not repeat the settings-window finding; that remains `OW-126`'s and is re-checked as unchanged.
What it *did* find is finding 11: the collapse repair called `window.gZenFolders?.relayoutCollapsedFolder?.(folder)`. Zen has only ever had **`relayoutCollapsedFolders()`** — plural, no argument — in 1.24.3b and 1.25b alike, so the optional-chained call was a silent no-op from the first commit, not a 1.25b regression. It now calls the real name. (`renameFolder: false` was checked too and *is* honoured at `ZenFolders.mjs:802` — good that it was checked rather than assumed, since the first glance at the slice suggested otherwise.)
`tests/zen-125b-compat.test.cjs` (8) pins the fix, the sidebar-side read, the Little Zen marker, the glance guard's location and the shields' targets, and fails against the old line. Suite 365/365, baseline re-saved (`zen-125b-compat` NEW). OWNER GATE (in the document): right-side switch with a panel open, Little Zen from another app, the two new click modifiers inside a panel, glance + `Cmd/Ctrl+1-9`, compact mode with many tabs.

**`OW-149` — the export zip now carries the pictures (2026-12-03, this chunk).** `TODO_OPEN_ITEMS.md` §3.1 opens with one question — "does the export zip include the pictures?" — and the answer was **no**. `exportZip` built `entries` from `markdownBody(...)` and nothing else: one `.md` per note, no asset under any name. So every `![alt](assets/<note id>/<file>)` in the archive pointed at a file the archive did not contain, and the archive only looked complete because the pictures were still on the sender's disk. The pieces were already present: the *backup* zip has carried `assets/` for a long time, the zip writer already skips compression for image formats, and `store.readAsset` already applies the format allow-list, the size caps and the magic-byte checks. What was missing was the join between them.
The work is `exportZipEntries` in the pure core, and `exportZip` is a thin caller of it. That shape is deliberate: the previous chunk's lesson was that a test of a pure function proves nothing if the real controller drops the argument, so the menu action and the test now run the same planner, and the test fails if the planner stops packing pictures. The planner scans the **exported** body with `assetRefs` — the same scanner the integrity report and cleanup use — because the references worth packing are the ones the exported text actually points at; fenced and inline code are examples, not references. Each picture is stored at `assets/<note id>/<file>`, byte for byte the string the Markdown links to, so unzipping anywhere makes every picture render and no rewriting of links is needed.
The four edge cases are the ones the item names. **A missing picture** leaves the note in the archive, is reported in `plan.missing`, and does not fail the export. **A huge picture** is refused by `readAsset` (5 MB cap) and treated exactly like a missing one — the planner never falls back to reading the file itself, so the caps cannot be bypassed by the export path. **A note without pictures** produces no extra entries and never calls the reader; a remote `https://` image is not an asset and is left alone. **Name collisions** are covered twice: `uniqueFileNames` already separates two notes with the same title (`A.md`, `A-2.md`), and pictures live under their own note id, so two notes holding a file called `pic.png` both survive. A picture referenced by two notes is stored once. Trashed notes and their pictures are excluded, and `withPictures: false` keeps a text-only export available.
`tests/notes-export-zip-pictures.test.cjs` (7 cases) covers all of it and was checked against a mutant that skips packing: it goes red on the exact paths. Suite 364/364, baseline re-saved (`notes-export-zip-pictures` NEW).
**Then the owner chose the single self-contained file too**, so `OW-150` adds it on top (§3.1's format comparison is in `TODO_OPEN_ITEMS.md`).

**`OW-150` — one page, pictures inside it (2026-12-03, this chunk).** The owner picked "offer it as a choice in the menu" out of §3.1, so the zip stays the default and the single file is one more entry: **"Export as single HTML file…"** for a note, **"Export … as HTML pages (ZIP)"** for all notes and for the current folder (one self-contained page per note inside a zip, no asset side files).
The format is `.html`, not one `.md` with `data:` images, and that is a fact about other tools rather than a preference: Obsidian and GitHub do not render `data:` images in Markdown, so that file would be both huge and blank where the pictures are. A browser needs nothing installed.
The work is four small pure pieces: `bytesToBase64` (RFC 4648, written out because the core is also evaluated without a DOM where `btoa` is not guaranteed), `dataUri` (refuses anything but PNG/JPEG/GIF/WebP, so an SVG payload cannot ride in as a picture), `inlinePagePictures` and `selfContainedHtml`, with `exportNote` and `exportZip` as thin callers.
The first version of this was wrong in an instructive way, and the test caught both halves. `exportHtml` printed `[picture: alt]` for every asset picture and never named the file, so there was nothing to inline: the HTML renderer now has an opt-in that draws a real `<img src="assets/<id>/<file>">` with the note's width and alignment, and the plain HTML export keeps its placeholder — its documented meaning ("local asset files are not bundled") is still true for it. Then `inlinePagePictures` scanned with `assetRefs`, which reads **Markdown**, so on an HTML page it found nothing; it now scans the page's own `src`, and still puts every candidate through the asset parsers first, so a hand-written `src` outside a note's asset folder is never read. It also has to `await` the store's reader — a synchronous call there silently produced "missing" for every picture.
A picture that cannot be read keeps its plain reference and is reported in `missing`; a picture used twice is read once and replaced everywhere; code fences are untouched. `tests/notes-export-zip-pictures.test.cjs` grew to 11 cases (RFC base64 vectors, inlining, twice-referenced, refused/too-large, fences, and the page-mode zip storing no duplicate assets) and was checked against a mutant that skips inlining. Suite 364/364, baseline re-saved, version 3.4.3.
OWNER GATE: save one note with a picture as a single HTML file and open it in a browser with the notes folder unavailable; then export all notes as HTML pages and confirm every page carries its pictures. The real-app check of the file picker is not measurable here.

**`OW-133` (2026-11-22, owner report).** Two symptoms, one cause: with a native picker (`input[type=color]`, `select`, date) open inside Notes, the panel's autohide hid the sheet underneath a platform popup anchored to that control, so the popup's grab outlived it and the window ignored every click; and the composer's colour picker never returned its value. Colour is now chosen in one in-app well (`colorWell`: swatch, HSL sliders, `#rrggbb`, quick colours) in the composer, the shared `colorPicker()` and the folder editor — no `input[type=color]` is created anywhere in the Notes sources (a repo-wide scan proves it, including the generated standalone bundle). The controls that can still raise a platform popup are covered by a bounded hold (`<<OW-133 NATIVE POPUP HOLD>>`) that every involuntary teardown asks first (`collapse`, `foldWithParentPanel`, `closeTopLayerForParentPanel`, `close` — exempt only while the module is destroyed — `drop`, and `layout`'s suspended branch) and that publishes `bgalazka-native-popup-open`, which `ZentralPanelHover.hoverMenuVisible()` now honours. Deferred work drains once, in order, with each step isolated. `syncParentPanelHidden()` closes the top layer for every non-`leave` trigger. The calendar card still promotes into its own top layer (it must beat Big Picture); the hold, not a constrained card, answers the risk. Four new suites (`ow-133-no-native-popups` 6, `ow-133-native-popup-hold` 13, `ow-133-deferred-teardown` 18, `ow-133-color-well` 16) are RED (exit 1) on `e993fad` and green here; the full suite is `317/317 passed; 0 failed`, the CSS audit and z-map are regenerated, and every version marker stays **3.4.3** (`--keep-version`; no bump was authorized). OWNER GATE: pick a colour in the composer and confirm it lands on the item, and press the autohide edge with a native picker open to confirm the window keeps taking clicks.

**Pasted-picture right-click menu (2026-11-22, this chunk).** RMB on a pasted picture in the read pane (read mode and split mode) now opens a menu with two entries: **Open in default app** (the saved PNG/JPEG/GIF/WebP file launches in the OS default app via `nsIFile.launch()`) and **Open in new card** (the same file opens in a new browser card via `gBrowser.addTab(PathUtils.toFileURI(path))`). It is wired as a `store.assetPath()` resolver (same path maths as `readAsset`, null for traversal/SVG/video links), an `openAssetPictureMenu` env hook added in the sheet's re-wrapped env, a `contextmenu` listener on the read pane's `.zn-pic`, and a `context-menu` cursor on the picture. Nothing is ever fetched from a network address; every action re-checks that the file exists and flashes "Picture not found: <name>" otherwise. One new test in `tests/notes-p2.test.cjs` proves `assetPath` resolves exactly like the read path. The standalone bundle is regenerated with `--keep-version` (no bump authorized); full suite `317/317 passed; 0 failed`; settings consistency green. OWNER GATE: right-click a pasted picture in read/split mode and confirm both entries open the file (the Windows default-app behaviour cannot be verified in this session).

Completed this session: matched Boost's default colors to normal Widgets cards, added scoped live color-override mirroring, reduced the 170 px action layout to one row, updated the preview/tests/docs, restored the owner-pinned 3.4.3 version through repository tooling and passed the docs-inclusive full suite `313/313 test files; 0 failed; 0 TODO failures`. The preview and real-sidebar visual checks remain open for owner evidence.

Merged onto this 3.4.1 base, the branch also carries the completed Game Mode follow-up plan: `docs/PLAN_CODING_AGENT_FOLLOWUP_GAME_MODE.md` is the ACTIVE TODO list (G0..G11), section 7 is the status tracker, and all G0..G11 plan tasks are DONE. Historical order was preserved: `G10` must be done before `G7`, and it was DONE first. `G7` now gives BOTH the full-pack Widgets card and the standalone Boost card the same Game Mode feedback: an on-demand `previewGameMode()` hint before ON, an event-driven G8 final freed/unloaded/kept toast, an OFF toast with a working Restore action and a snapshot Restore label in EN/PL. `G10` still guarantees one Boost card in every install; the full pack or a standalone Widgets tray remains the sole card owner. `G5` shipped the staggered `restoreSession()` engine; G10 added one owned `widget_enabled` kill switch (608 root preferences, G11 checker green). `G6` guards every audited automatic wake path; `G8` replaces the old Game Mode Level 2 path with ONE plan-driven pass through `sleepPanelRecord`, a second `lightClean()` after the 3 s settle, ONE 30 s one-shot late clean, a final freed/report state and no limiter/startup-trim/manual-Level-2 interference. `stronger_saver` remains the OUTSIDE-Game-Mode Level 2 all-modes switch. `docs/PLAN_DIAGNOSTICS.md` is supplied with the D1 procedure and a normal-session baseline `TOTAL_MB=5933`; `G1`’s after-sleep D1 comparison remains an OWNER GATE. `OW-121` (Boost UX) and the earlier `OW-108`..`OW-132` work stay DONE as recorded below; those tasks were validated on 3.4.1, and FOLLOW-UP 5 (C1) now updates the shared release version to 3.4.2. Do not bump again without owner authorization; no ZIP.

The Restore follow-up (`docs/PLAN_CODING_AGENT_FOLLOWUP_RESTORE.md`) is DONE on top of that: R1 makes `sleepPanelRecord()` report `panelWas`/`tabWas` and both callers write a panel entry and/or a real tab entry through one `recordPanelSleepHolders()` recorder, R2 gates every restore task on `holders` (legacy `wasLoaded` data is normalized, never hard-coded false) and refuses to create a second holder, R3 rewrote `boost.levelRestore` and the Boost README holders table, R4 pins the ten plan scenarios, and R5 records the three owner gates below. Restore now reloads a page that lived in an ordinary loaded tab as a TAB and only wakes a panel that really existed; counts follow the same rule. This R1–R5 validation was recorded on 3.4.1 (608 root preferences; docs-inclusive full suite `312/312 passed; 0 failed`); current release version is 3.4.3 after the Boost palette/density correction. Do not bump again without owner authorization.

**Merge markers (`S1`, 2026-11-20).** The branch tip `0ecd5b8` was a merge commit that committed its unresolved conflicts — 18 files, 42 marker pairs — including `additional/boost/ZentralBoost.uc.js` and its generated bundle. That is what the owner saw as `Memory Boost — FAILED`: `loadSubScript()` cannot parse a file that starts with `<<<<<<< HEAD`, so the module never evaluated and the loader recorded it as failed while every other feature loaded. All 18 files are now resolved to the verified `3e6d7d3` content (markers only; no behaviour changed) and `tests/source-integrity.test.cjs` (3 passed) guards it: no conflict marker in any tracked file, every one of the 103 shipped scripts parses, and all 53 catalog references exist. It is strict RED (exit 1) on `0ecd5b8` through `ZENTRAL_SOURCE_ROOT`.

Completed this session: replaced the custom autohide gesture with the exact pin-button recognizer, switched standalone Notes to the existing pin/keep hold action, rewrote the OW-130 and regression-sweep runtime harnesses, refreshed generated bundles with `--keep-version` and kept every version marker at 3.4.1. The docs-inclusive full suite and settings consistency were rerun. Merged onto the 3.4.1 base, the same work finished the whole Game Mode follow-up: `G1` made panel sleep/wake symmetric with one `sleepPanelRecord` door; `G2` added the pure `planGameMode` planner, `previewGameMode()` dry run and two owned Game Mode prefs; `G3` replaced the `tab: null` undo entry with real tab elements and added the capped `gameSession` snapshot; `G4` implemented one deferred parking tab and its hand-back; `G5` added `restoreSession()` with ordered/staggered restores, four new settings, cancel/teardown safety and the panels-only immediate `restore()` profile; `G6` added the shared automatic-wake guards, `noteUserWake()` / `isRestoreWake()` and an owned capture `TabSelect` listener; `G8` added the one plan-driven Game Mode unload pass, second settle clean, ONE 30 s one-shot late clean, final `gameModeState()` report, the limiter/startup-trim/manual-Level-2 gates and kept `refused` handling without force-closes; `G9` (docs + settings strings) added the Boost README Game Mode guide, accurate Settings descriptions, the Boost settings-category warning, rebuilt generated preferences, this handoff, `docs/perf-results.md` and the plan tracker; `G10` added the Boost-owned standalone card source/CSS, the `widget_enabled` kill switch, the marker hand-off that prevents a second tray card, and a dated OW-123 follow-up note; `G7` added the shared `onGameModeEvent()` door, Boost-owned EN/PL feedback strings/pure helpers, matching Widgets fallback helpers, the `previewGameMode()` switch hint, the G8 final report toast, the OFF Restore toast and the snapshot Restore label to both card owners without a new pref or polling loop. New suites `g1-panel-sleep` (10), `g2-game-mode-planner` (8), `g3-session-snapshot` (7), `g4-selected-tab-parking` (9), `g5-restore-engine` (10), `g6-automatic-wake-guards` (11), `g8-game-mode-cleanup` (9), `g9-game-mode-docs` (6), `boost-standalone-widget` (10) and `g7-game-mode-feedback` (10) are GREEN here; `G6, G8, G9, G10 and G7` have strict RED proof (exit 1) against detached `d16728b` / `56fbeaa` / `5d8ea82` / `f6ec969` / `2fa3fd8` worktrees, while strict old-tree execution for G2–G5 is still unrecorded. Earlier: `G0` cleaned the six merge-marker files and `G11` made every `preferences.json` setting reachable in the Zentral main settings window. Boost README, `docs/perf-results.md`, the plan status tracker and this handoff are updated in place. Owner-supplied `PLAN_DIAGNOSTICS.md` is persisted under `docs/` with the 2026-11-19 normal-session D1 process table (`TOTAL_MB=5933`); it is a baseline, not an after-sleep result. The exact no-bump chain is green (`608 Sine preferences (144 with free numeric entry)`, `catalog checks passed`, `defaults agree`, `All versions are 3.4.1`, `Standalone packages are up to date`, `diff clean`) and the docs-inclusive full suite is `306/306 passed; 0 failed`, `0 TODO failing: none`. Also finished the Restore follow-up R1..R5: holder recording, holder-gated restore tasks, honest counts/wording, the ten acceptance tests and these owner gates; `tests/r1-sleep-holders` (7), `r2-restore-holders` (11), `r3-restore-counts` (5) and `r4-restore-holder-spec` (10) are GREEN, and R4 is 0/10 on the pre-fix tree. Also fixed `S1`: the branch tip was a merge commit whose 18 conflicted files were committed WITH their markers, which is why Boost stopped loading; the tree is resolved to the verified `3e6d7d3` content and `tests/source-integrity.test.cjs` (3 passed) now fails on conflict markers, on a shipped script that does not parse, and on a catalog entry with no file — full suite `312/312 passed; 0 failed`.

**G6 audited automatic wake paths (handoff list):** `extension/panels/corner-tiles/ZentralCornerPanels.uc.js` `scheduleEssentialPreload()` / `loadEssentialInBackground(record, true)`; `zentral/apps/ZentralApps.uc.js` `init()` and re-enable callers of `scheduleAutomaticPreloads()`; `zentral/apps/controllers/ZentralPanelLifecycle.js` `cancelAutomaticPreloads()` / `preloadAppsSequence()` / `scheduleAutomaticPreloads()` and its deferred callback; `extension/panels/browsers/ZentralBrowserIntegrations.uc.js` `syncAppPanelBrowserActivity()`; `zentral/apps/controllers/ZentralAppNotifications.js` `syncAllAppBadges()` / `ensureBadgeSyncLoop()` and the existing interval callback; `additional/tabs/startup/ZentralStartup.uc.js` `wake(tab)` / `pump()` / `scan()`; `extension/panels/ZentralPanels.uc.js` `syncPanelFallbackPolling()` / `runPanelFallbackMaintenance()`, the `ctx.syncAppPanelBrowserActivity()` wrappers at the panel-open/close/preference/view boundaries, and the explicit `apps.refreshApp()` wrapper; `additional/boost/ZentralBoost.uc.js` `noteUserWake()` / `isRestoreWake()` / G5's Restore panel-wake marker. Explicit clicks, tile actions, `apps.refreshApp()` and Restore still load their item; a user-woken item is removed from the G3 snapshot and pending G5 Restore queue. Owned pause subscriptions in Apps Grid, Corner Tiles, ZentralPanels and Startup re-arm the same one-shot work on resume. There is no new pref, `setInterval` or polling loop; the one capture `TabSelect` listener is removed by `destroy()`. Kill switches: Game Mode off / runtime performance unpause / Boost disabled, with `game_restore_on_exit=never` still controlling automatic Restore on exit.

**Seven owner gates (in order):** (1) `G1` D1: WhatsApp/Messenger content process disappears after sleeping and returns on Restore — procedure and normal-session baseline `TOTAL_MB=5933` are in `docs/PLAN_DIAGNOSTICS.md`; after-sleep comparison still pending; (2) Game Mode on, no media: D1 drops by the expected 3–5 GB and the G8 `gameModeState()` final freed/process/unloaded/kept readings agree with the live process table; (3) audible Twitch tab or video in the sidebar preview keeps playing while everything else sleeps; (4) Restore re-selects the original tab first, returns WhatsApp/Messenger within about 15 s, reloads newer tabs first and leaves no parking/blank tab; (5) switch ON then OFF within 5 s with no leftover parking tab or half-restored state; (6) `G10` standalone Boost widget: only `additional/boost/` gives one RAM card with Light / Deep / Game / Restore, adding `additional/widgets/` leaves exactly one card and no leftover DOM/polling; (7) `G11` settings reachability: find every current root `preferences.json` field (608 now, including G10’s `widget_enabled`) in the Zentral main settings window and confirm standalone Sine prefs have controls/labels. None of these live gates is claimed as measured.

**Approved backlog implementation (this session):** owner chose weather Option A, `paste_rows`, and all five non-gated fixes. `OW-124` pins the supplied two-label XUL row and removes the legacy XUL `value` road; `OW-127` adds two space-policy prefs and pure planning; `OW-128` adds one-request hourly + bounded 15-minute rain timing with hourly/daily fallback and EN/PL phrases; `OW-129` hides the quick note behind an accessible chevron; `OW-130` splits short hide-once from the 550 ms hold toggle; `OW-131` adds a composer item-color override/inherit control; `OW-132` colors only newly installed DEMO notes. Six new/updated RED→GREEN suites, the new six-test cross-feature regression sweep and the revised weather/options/backlog/compat/quick-note/composer specs are green. The sweep fixed four batched regressions: daily `precipitation_hours` was misread as mm/h heavy rain, an orphaned quick-note Save left the chevron row open with stale text, cancelled pill gestures could swallow the next click, and the composer showed a nested `Inherit` sentence inside its concise colour preview. Exact `--keep-version` chain is `CHAIN_GREEN` (12 packages, `601 Sine preferences`, z-map `42/72/3`), generated standalone/locks and the CSS audit are rebuilt by their tools, and the docs-inclusive full suite is `294/294 passed; 0 failed`. No live click, restart, visual, timing, gesture, composer or Help-folder color result is claimed.

**Owner four-bug set (2026-11-18) + `OW-120` diagnostic follow-up:** `OW-117` resize performance and `OW-118` Boost RAM reporting are owner-accepted as fixed. `OW-119` corrected the rejected `04be3bae` compact-tabs/panels regression. `OW-116` heals both label roads and favicons but its visible result was not accepted; the owner Browser Console JSON showed that its CSS and the OW-114 compact overrides only matched `zen-folder[bgalazka-notes-folder]`, while Agenda rows live under `bgalazka-notes-agenda-folder` / `-day`. `OW-120` therefore adds narrow Notes/Agenda-folder-scoped `filter`/`opacity` and geometry rules without changing Zen's collapsed/expanded sidebar behavior, ordinary compact tabs or the compact-tabs stylesheet. Details: `docs/bugfix-2026-11-18.md` and `docs/ow-120-owner-diagnosis.md`. `tests/ow-116-pending-placeholder-visuals.test.cjs`, `tests/ow-117-notes-resize-coalescing.test.cjs`, `tests/ow-118-boost-procinfo-bytes.test.cjs`, `tests/ow-119-compact-tabs-look-regression.test.cjs` and `tests/ow-120-agenda-folder-scope.test.cjs` cover the source; exact `--keep-version` chain is `CHAIN_GREEN`; the earlier docs-inclusive full suite was `293/293 passed; 0 failed` and the current regression-sweep-inclusive suite is `294/294 passed; 0 failed`, `0 TODO failing: none` (details in `docs/bugfix-2026-11-18.md`, `docs/ow-121-boost-ux.md` and `docs/ow-122-restart-pseudo-tabs.md`). Live Notes/Agenda visuals, compact-tabs appearance, real resize/frame-rate performance and live RAM measurement are OWNER GATEs, not claimed.

**OW-114 CSS audit report (screenshot-free; full table in `docs/ow-114-pending-css-audit.md`):** after `OW-120`, 87 candidate rules in `additional` + `extension` CSS mention `[pending]` / `[pending="true"]` (17 original candidates, 10 Notes-owned OW-116 visual selector rows and 42 OW-120 `placeholder-layout` selector rows). Four OUR compact-density rules MATCH a pinned parked placeholder and hide/collapse it or its folder: `additional/tabs/ZentralTabDensity.css:357` (collapsed child tab: height/opacity/pointer-events/overflow), `additional/tabs/ZentralTabDensity.css:371` (its `.tab-content`), `additional/tabs/ZentralTabDensity.css:388` (nested folder with no "loaded" pinned tab), `additional/tabs/ZentralTabDensity.css:488` (folder whose header Zen zeroed and no "loaded" pinned tab). Five `extension/appearance/ZentralAppearance.css` candidates at `:300`, `:307`, `:316`, `:323`, `:323` do NOT match: they require a LOADED Essential-panel tile/launcher inside the pending tab, which a Notes/Agenda placeholder never has. Eight original narrow override selectors at `additional/tabs/ZentralTabDensity.css:937` restore the row/folder look; the stylesheet ends at `:983` and is byte-for-byte the pre-regression compact-tabs file. Ten `OW-116` visual selector rows in `additional/notes/ZentralNotes.css` reset only opacity/filter and are reported as `visual`, never as compact overrides. The generated audit lists 8 overrides, 10 visual rules and 42 OW-120 `placeholder-layout` rules; the OW-120 rules are never counted as compact-density matches. `zentral/groups/styles/ZentralGroupsInjected.css` already resets `filter: none` for a pending folder tab, but it is outside the audited trees and covers only the filter.

**Third-party / OWNER GATE:** `arc-grayscale-unloaded-tabs = true` and `browser.tabs.fadeOutUnloadedTabs = true` are Arc 2.0 / Zen mod styles, not rules in this repository. `OW-120` now overrides their computed `filter` / `opacity` on owned Notes/Agenda placeholders, but the exact third-party selectors were truncated by the first diagnostic's 120-rule cap. The owner deleted the temporary diagnostic file after running it; no custom-sheet follow-up is shipped or re-added. No live Zen/Sine runtime or screenshot is available here. OWNER GATE: compare Notes folder alignment, Notes/Agenda titles, Agenda favicon colour, grayscale/opacity and spacing with compact mode, a collapsed folder and the space indicator; also verify ordinary compact tabs keep their clipping, icon visibility and row sizing after `OW-119`. `docs/ow-114-pending-css-audit.md` and `docs/ow-120-owner-diagnosis.md` carry the same caveat; do not present the visual result as verified until the owner checks it.

**Restore follow-up owner gates (R5, none measured here):** (A) before pressing Restore, open the Browser Console and read `Services.wm.getMostRecentWindow("navigator:browser").ZentralBoost.gameModeState()` — send the `snapshot` counts (`panels`/`tabs`) and confirm a page freed only as a tab is counted as a tab; (B) with arena.ai loaded as a pinned TAB and WhatsApp loaded in its PANEL, switch Game Mode on and press Restore: arena.ai must return as a TAB (its tile shows no loaded panel), WhatsApp must return in its panel, the original tab must be selected again and no other panel may appear; (C) switch Game Mode on and press Restore within 5 seconds: no panel may appear for any tab-only page. These need a live Zen/Sine session; no live runtime, toast or visual result is claimed.

Round 5 (actor contract T1–T9, issue OW-154): the queue's clock now comes from the real content actor (`State`), resume positions are reported by the owning host (`ZentralMediaPlayer.checkpoint`) because the old frame-script listener does not exist on current Gecko, the poll is one self-rescheduling timer (1 s playing / 2.5 s paused / 5 s hidden), and a dead embed gains ↻ retry and ↗ open-the-full-site beside its message. Evidence is fake-DOM plus a contract test that reads the real actor; **no live Zen run**: whether the embed shows Error 153, whether resume lands on the expected keyframe, and whether the two new buttons appear in a real failing embed are OWNER GATEs. The Notes embed still does not report its clock (see `TODO_OPEN_ITEMS.md` §6e.4).

Known debts: the three note file actions are not verified in a real Zen: the first `tools/console/trash-probe.js` report (2026-12-03) proved that js-ctypes is reachable as a module and that Gecko has no Trash API, but the shell call failed on a type name js-ctypes does not have (`wchar_t`); that is fixed, and the system-Trash row now needs a second probe report with a real Recycle Bin move. macOS/Linux have no system-Trash helper yet (the row is hidden there). The Settings window rebuild on a language change is verified only in the fake DOM of `tests/settings-retranslate.test.cjs`; no real Zen run has shown it. The cheap sidebar layout pass (performance P2) is verified only in the fake window of `tests/sidebar-layout-budget.test.cjs`; the probe has not been re-run in real Zen, so the new pass counts and the owner-visible timing of the panel move are unmeasured. The note file names are verified in the fake file systems of the tests only: no real Zen run has confirmed the start-up rename on a real disk or with Obsidian/Syncthing watching the folder, and a window that is told about a rename adopts the new file name but does not rewrite link text in notes it has not reloaded (such a link still opens the note, because the id is the end of the name). `tests/notes-p2-ui.test.cjs` fails at its line 255 (`Cannot read properties of undefined (reading 'click')`) on the base commit `b7ebc8c` as well; it is a pre-existing failure, not from the file-name work. live Zen/Sine click, hold, reveal-edge, parent-panel and standalone-card behavior remains an OWNER GATE. The old OW-121 popup gate is superseded by the new 170 px preview and live-sidebar readability gates; both remain open. All earlier W1–W7, Game Mode, Restore, Notes/Agenda, weather, chevron, composer, Help-folder, restart and compact-tabs OWNER GATEs remain open; `OW-123` still needs outer duplicate-tab evidence, and `OW-125` / `OW-126` are static audits only. `OW-117` resize performance and `OW-118` Boost RAM reporting remain owner-accepted as fixed without live measurements here. The `OW-114` audit handoff still names `additional/tabs/ZentralTabDensity.css:357` through `additional/tabs/ZentralTabDensity.css:488`, with `arc-grayscale-unloaded-tabs` and `browser.tabs.fadeOutUnloadedTabs` as third-party OWNER GATE caveats. No live Zen/Sine runtime is available in this session; repository tests and CI must be used where possible, and live-only claims must not be presented as verified. `PLAN_DIAGNOSTICS.md` is supplied as `docs/PLAN_DIAGNOSTICS.md`, but no after-sleep D1, live Game Mode RAM/process measurement, late-Gecko free reading, live standalone-card install/uninstall matrix or G7 toast/visual check was run; ask the owner for those comparisons. Strict old-tree RED execution is recorded for G6, G8, G9, G10 and G7 only; G2–G5 test headers/docs say RED but no detached worktree run was recorded. OW-123 finding 1 is addressed in code by G10, but the live standalone install matrix remains owner gate 6; the other frozen audit findings were not rewritten. G6's live "no automatic wake" check is also an OWNER GATE. The Restore follow-up is proven only in fake windows: gate A/B/C above (live `snapshot` counts, a mixed tab+panel Restore, and a Restore within 5 s) are not measured. All seven owner gates above and all earlier OWNER GATEs remain open.

Next action: owner re-runs `tools/console/probe-feature-cost.js` on this chunk's build and sends the clipboard report — `panel-enhancements` should be far below 84.9 % main thread with no per-pass memory growth, `panels` should print `resumed` with **no** `(retried after being failed)`, and `tools/console/measure-idle.js` now answers the level-`off` Notes question by itself (`by component`, `busiest node names`, `Notes card while measuring: open|closed|absent`); then owner pastes the updated `tools/console/trash-probe.js` into the Zen Browser Console once more and sends the clipboard report (the first run failed on a type name that is now fixed); then the Zen 1.25b audit doc with the Little Zen capture snippet. The rest of the performance program is done on this branch: P3 (stricter audit: every `:has()`, every `will-change`, every always-on observer, now `tools/audit-idle.cjs` with `tests/idle-cost-audit.test.cjs`), P4 (Hardcore levels), and the round that followed it — a gesture budget (`tests/gesture-budget.test.cjs`), one clock for the Notes sheet (`tests/notes-sheet-clock.test.cjs`), and the audit's own findings closed: Colourful Folders' 122-line injected sheet, the Library guard's root `:has()` (it was redundant: the guard attribute already means "a library is open"), and five sheets still injected from strings and now reported. The audit is back to 24 findings, and none of them is a stylesheet: every injected sheet in the tree is now a file the scanners read — Colourful Folders, the Library guard, the Library module's two sheets, the Compact Hover repair rule, the Notes toolbar icon and the Tab Groups shadow sheet. What remains is the twelve self-rearming loops, eight `will-change` hints, two infinite animations and one large blur that P3 read and classified. Adding `library-resize` and `compact-hover` as standalone loader packages (so their sheets ship as texts) is the only packaging change; the loader globals stayed private, because `loader/Zentral.uc.js` refuses to start if `window.ZentralModuleLoader` is set on the desktop binary. P2 (the cheap sidebar layout pass with its budget test) is done in this chunk; the owner re-runs `tools/console/measure-compact-reveal.js` to see its effect. the 146 px static preview has been checked in headless Chromium; owner-inspect `docs/boost-widget-preview.html` at 170 px in light, dark, owner-like and deliberately low-contrast themes, confirming the matching normal Widgets surface, compact four-action row, value, translated title, Restore badge, Game Mode ON marker and full multiline toast; also inspect the custom Widgets override sample. Then verify the real 170 px sidebar in light/dark and change/reset the two Widgets appearance overrides while Boost is mounted. The real-sidebar and broader owner preview gates remain OPEN; no live Zen/Sine visual result is claimed. Also keep all earlier live gates open: after pulling `S1`, refresh the theme and confirm `Memory Boost — LOADED`; verify the short click, 550 ms hold, pointer move/cancel and reveal edge on a real Zentral panel pill and a docked standalone Notes card; ask for the seven live comparisons below (after-sleep D1, Game Mode RAM/process reading, media exemptions, Restore, cancel path, standalone install/teardown and the settings menu check) plus G7 toast wording/visual parity. Version 3.5.1 is the current release update (big-video Playlist controls, queue big view, `zent`-visible queue failures, one live-test paste). Round 5 adds the actor contract and the embed failure actions; bump only on owner authorization. Do not run `--bump` or change it again without owner authorization. `tools/sync-version.cjs --check` should report 3.5.1 across the current version markers; no ZIP or `.git` archive. There are no open G0..G11 plan tasks; the owner gates above are the next work. `G10` before `G7` remains historical order, and both are DONE. Update this handoff and `docs/perf-results.md` in place only if later evidence or code changes.
