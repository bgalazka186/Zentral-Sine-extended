# P3 — stricter performance audit (2026-12-03)

The owner's report after P2 (`3966a37`): the sidebar animation is slightly less laggy, but the cursor still lags
after the sidebar opens. P3 is the audit that looks for the remaining cost, not only the one that was reported.

**Question asked of every site:** what does it cost when the browser is idle, when the compact sidebar is revealed,
and when a panel opens or closes?

## Method

Counts over the source tree (chrome scripts and content scripts, standalone bundles excluded), then every site that
is always on or that can run per frame was read and classified.

| Construct | Sites |
| :--- | :--- |
| `MutationObserver` | 37 |
| `ResizeObserver` | 12 |
| `IntersectionObserver` | 1 |
| `setInterval` | 9 (6 in chrome scripts, 3 in the video content scripts) |
| `requestAnimationFrame` | about 54 |
| writers of the document element's inline style | 25 call sites |
| `will-change` declarations | 9 |
| rules containing `:has()` | 92 |

Three facts from Zen's own source (`zen-browser/desktop`, branch `dev`) were used to judge the sidebar reveal:

- the compact reveal is a CSS transition of `translate` on `#navigator-toolbox`
  (`src/zen/compact-mode/sidebar.inc.css`, 0.15 s, or 0.25 s with a spring when the toolbox has `zen-has-hover`);
- `ZenCompactMode:LayoutUpdate` is dispatched at mode switches only (`ZenCompactMode.mjs`), not per frame;
- `zen-library` is toggled with its `open` attribute (`ZenLibrary.mjs`), not by inserting the element.

## Fixed

| # | What | Where | Why it cost | What it does now | Test |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | The panel position burst chased the sidebar reveal | `zentral/apps/controllers/ZentralPanelPosition.js` | `positionPanel()` (five box reads, a computed style, three custom properties) and `updateVerticalBarBounds()` ran on every frame of the reveal and for 200 ms after it. This is the "cursor lags after the sidebar opens" path | while `ZentralRuntime.sidebarRevealMoving()` is true the burst does no layout work; the first frame after the reveal gives the apps bar one settle and the burst ends. A width or margin change, a resize and a root attribute change are followed frame by frame as before | `tests/panel-position-reveal.test.cjs` (11) |
| 2 | `positionPanel()` rewrote values that had not changed | same | three custom properties and `data-panel-side` on every call, whatever the geometry | written only when the value changes | `tests/panel-position-root-writes.test.cjs` (5) |
| 3 | The Notes sheet re-rendered on every root style write | `additional/notes/ZentralNotes.uc.js` | the sheet's look variables live in the root's inline style, so it watched that attribute; every `--zentral-safe-*`, panel or apps-bar write re-rendered the open sheet (state, read pane, list, calendar, open colour dialogs) | a style change is looked at once per frame and only a surface that really changed is refreshed. Theme attributes and the three theme events refresh at once, as before | `tests/notes-theme-style-writes.test.cjs` (6) |
| 4 | The Library/panel guard watched the whole document for added nodes | `zentral/apps/controllers/ZentralLibraryCompatibility.js` | `childList` with `subtree` on the document element: a record for every node the chrome inserts or removes (tabs, tooltips, menus, the URL bar's results) | attributes (four names) at any depth; child lists only on the document element, the body and the parent of a library that is there or is first seen through its `open` attribute | `tests/library-guard-observer.test.cjs` (13) |
| 5 | The logger's observers and tracers were attached with the logger off | `additional/diagnostics/ZentralLogger.uc.js` | a root observer without an attribute filter, the apps grid, the whole tab strip (subtree), the menu and tab-drag tracers, and patches on the split-view engine and the tab drag prototype — every callback returning on its first line | attached while `zen.workspace.zentral.debug` is true and detached when it is false; the root observer carries the four names it reads | `tests/logger-tracers-gating.test.cjs` (7) |
| 6 | The density-icons artwork watcher | `extension/appearance/ZentralAppearance.js` | a document-wide child-list observer while `DENSITY_ICONS` is on | the tab strip, the toolbox and the sidebar box (the document element only as a fallback); looked up again when a layout attribute changes | `tests/appearance-artwork-observer.test.cjs` (6) |
| 7 | Dragging the panel pill wrote a root custom property per mouse move | `extension/panels/geometry/ZentralPanelGeometry.uc.js` | a custom property that changes on the root restyles everything that inherits it | written on the pill and the hover zone during the gesture; the saved value goes back on the root when the gesture ends | `tests/pill-position-drag-scope.test.cjs` (7) |
| 8 | `will-change` named layout properties | `zentral/apps/styles/ZentralAppsInjected.css` | `max-height, padding, background-color` and `max-height` in the hint: layout cannot be composited, so the hint only costs a layer | the first is removed, the second is `opacity, transform` | — |
| 9 | Three pointer-move handlers read layout on every event | `extension/panels/geometry/ZentralPanelGeometry.uc.js` (pill drag), `extension/panels/secondary-views/ZentralSecondaryViews.uc.js` (Triple View divider), `additional/folders/ZentralColorfulFolders.uc.js` (editor drag) | `getBoundingClientRect()` / `offsetWidth` / `offsetHeight` per `mousemove` / `pointermove`, i.e. one forced reflow per event; the divider additionally re-ran `fitSecondaryBrowsers()` (which measures five boxes and writes two custom properties) per event | the geometry each gesture needs is measured once when it starts (`panelHeight`, the editor's box, the panel stack's top and client top), the pointer position is applied once per frame with the last position, and the final position is applied on release rather than dropped with its frame | `tests/pill-position-drag-scope.test.cjs` (7), `tests/resize-perf.test.cjs` (7) |
| 10 | `transition: all` on the Logger's module group | `extension/settings/styles/ZentralSettingsInjected.css` | the group is only ever shown or hidden, and `display` cannot transition: the whole-property form animated padding, border and background as well, a layout pass per reveal | `transition: opacity` | `tests/idle-cost-audit.test.cjs` (10) |
| 11 | No tool watched for a new idle cost | — | P3 was a hand audit: the next poll, the next self-rearming loop or the next document-wide observer would have arrived unnoticed | `tools/audit-idle.cjs` ranks twelve kinds of finding across `loader/`, `extension/`, `additional/` and `zentral/` (fast intervals, self-rearming timer and frame loops, observers that write the tree they watch, layout reads in pointer handlers, `innerHTML` in a timer, root `:has()`, `transition: all`, `will-change`, large blurs, infinite animations, stylesheets hidden in scripts), with exact line numbers; `--strict` fails on a finding that must never return | `tests/idle-cost-audit.test.cjs` (10) |
| 12 | `transition: all` on the Tab Groups toolbar | `zentral/groups/styles/ZentralGroupsInjected.css` (`.zentral-tg-btn`, `.zentral-tg-input`) | the whole-property form re-ran style for every property the hover, focus and pressed rules touched, including the layout ones | the button transitions `background-color`, `border-color` and `transform`; the input transitions `border-color` and `box-shadow` — the properties their `:hover`, `:focus` and `:active` rules actually change. The sheet generated for Hardcore level 1 no longer carries an override for either rule, because there is nothing left to switch off | `tests/idle-cost-audit.test.cjs` (10), `tests/hardcore-effects-sheet.test.cjs` (11) |
| 13 | Ten self-rearming timer chains were invisible to the audit | `additional/folders/ZentralColorfulFolders.uc.js` (`poll`, `waitUntilClosed`), `additional/tabs/startup/ZentralStartup.uc.js` (`pump`), three in `additional/video/controllers/`, two in the page actor `additional/video/content/ZentralVideoActor.sys.mjs`, `extension/panels/styling/ZentralPanelStyles.uc.js` (`deliver`), `extension/panels/ZentralPanels.uc.js` (`hideWhenReady`), `loader/ZentralRuntime.js` (`scheduleRetry`, `queue`) | the detector only knew `function name() {}`, every one of these is written as an arrow or a function expression, and `.mjs` was not scanned at all, which hid the page actor's two frame timers — including one called `poll`, the exact shape a 50 % idle load suggests | all three declaration forms are read. Every chain was then read by hand: each one stops on a deadline, a fixed delay list, a counter, an emptied queue or a geometry plan, so none of them runs unattended in a resting window. That is now a recorded result rather than an assumption | `tests/idle-cost-audit.test.cjs` (10) |
| 14 | The audit ranked everything the same and misread what it saw | `tools/audit-idle.cjs` | a flat list in scan order, and a chain whose stop condition it did not recognise was described as one that nothing stops; a `will-change` on a drag handle ranked with one on a container that never moves | worst-first, the stop condition named only when the tool can see it, and a layer hint on a gesture element ranked below one that is permanent | `tests/idle-cost-audit.test.cjs` (10) |
| 15 | An infinite animation inside a closed sheet was reported as idle work | `additional/notes/ZentralNotes.css` | `.zn-btn.is-armed` pulses for ever, but the only armed button lives in a sheet that is `display: none` when closed, and a `display: none` ancestor stops every animation below it. The report also had no way to tell that case from an element hidden only by `visibility` or `opacity`, which keeps painting | an animation under a `display: none` ancestor is not reported; one under `visibility: hidden` or `opacity: 0` is, and says why. The two that remain are the reminder accents, which exist only while a reminder is on screen | `tests/idle-cost-audit.test.cjs` (10) |
| 16 | The accent-line hover read a computed style on every pointer move over any folder | `additional/folders/ZentralColorfulFolders.uc.js` | `isInsetAccentHit()` asked `getComputedStyle(container).direction` on every `mousemove`/`pointermove` over a folder's tab rows — a style recalc per event per folder crossed, for a value (the document's writing direction) that cannot change while the pointer is over the sidebar. Measured by the gesture budget: 20 moves over the rows cost 20 style reads before, 1 after | asked once per container and remembered; the path is checked before the box is read, so a move that is not over the 8 px stripe costs neither a style nor a second box read | `tests/gesture-budget.test.cjs` (17) |
| 17 | 122 lines of CSS were injected from a template literal, invisible to every scanner | `additional/folders/ZentralColorfulFolders.uc.js` → `additional/folders/ZentralColorfulFolders.css` | the audit reads `.css` files. A stylesheet assigned to `style.textContent` from a string was never read, so its selectors, transitions and hover layers could grow a cost nobody could report. The rules were verified byte-identical after the move (114 rule lines, trimmed), and the four run-time values are `__FC_*__` tokens filled in at load | the sheet is a file, the audit reads it, and the module is a standalone "loader" package so the file is embedded in the bundle (`texts`) | `tests/idle-cost-audit.test.cjs` (10) |
| 18 | The audit had no way to say "this CSS is invisible to me" | `tools/audit-idle.cjs` | six more sheets are still injected from strings — `ZentralLibraryResize.uc.js` (two), `ZentralNotes.uc.js`, `ZentralCompactHover.uc.js`, `ZentralLibraryCompatibility.js`, `ZentralGroupsDom.js` (a per-folder shadow-root sheet). They are reported now, worst-first, instead of passing as clean | new kind `injected-stylesheet`: a `textContent = "..."` with a rule block in it, line-numbered, with the fix in the `why` | `tests/idle-cost-audit.test.cjs` (10) |
| 19 | The Library panel guard was a root `:has()` hidden in a script, and it did not need to be either | `zentral/apps/controllers/ZentralLibraryCompatibility.js` → `zentral/apps/styles/ZentralLibraryGuard.css` | the rule hides the app panel while a library closes: `:root[...]:has(zen-library[open]) #zen-app-panel-root`. As a string it was invisible to the audit — and the audit ranks a root `:has()` as the most expensive selector shape in the tree, because it is re-evaluated for the whole document on every change below it. The `:has()` was also redundant: the guard attribute it is combined with is only set while a library is open, so it asked the same question a second time, for every node | the rule is a stylesheet, and the redundant `:has()` is gone: `:root[zentral-library-panel-conflict] #zen-app-panel-root`. The sheet is installed before the block that can throw, so a failed bridge hook cannot leave a hidden panel with no guard to remove it | `tests/library-guard-observer.test.cjs` (14), `tests/idle-cost-audit.test.cjs` (10) |
| 20 | The Library module's two sheets were template literals | `additional/library/ZentralLibraryResize.uc.js` → `ZentralLibraryResizeBackground.css`, `ZentralLibraryResizeLayout.css` | the paint rules and the six-value geometry rules were strings, so the audit and the level-1 generator read neither. Both were verified identical to the literal they replace (normalised whitespace), and the layout sheet is 17 declarations of geometry that never had a large shadow or blur — which is why level 1 gains no rule from it | read through `librarySheet()`, which asks whichever loader the install has (the module loader in the full pack, the private embedded one in a bundle — the build renames the call). The package became a standalone loader package so both files ship as texts. The test's fake loader answers `readText` from disk, so the assertions run the real rules | `tests/library-resize.test.cjs` (7), `tests/standalone.test.cjs` (98) |
| 21 | The Compact Hover startup repair wrote its rule as a literal | `additional/tabs/compact-hover/ZentralCompactHover.uc.js` → `ZentralCompactHoverRepair.css` | the rule pins the sidebar width while the repair runs, and the width is computed per run — so it looked like it could not be a file. Only the *value* varies: the selectors, the marker and the three declarations are fixed. Verified identical after token substitution | the selectors are a file with `__MARKER__` and `__VALUE__`; the module keeps a fallback that renders the same tokens, so a missing resource cannot leave the sidebar at a width Zen already rejected | `tests/compact-hover.test.cjs` (8) |
| 22 | The Notes toolbar icon rule was a literal in the largest file in the tree | `additional/notes/ZentralNotes.uc.js` → `zen/ZentralNotesToolbar.css` | one rule, two run-time values (the widget id and a data-URL icon), written per window — invisible to the audit like the rest. The file renders it as four declarations instead of one long line, which is what the audit reads | `zen/ZentralNotesToolbar.css`, read through the module loader with the same fallback shape as the repair sheet; the standalone Notes package carries it as a text | `tests/notes-*` (unchanged), `tests/standalone.test.cjs` (98) |
| 23 | Each Tab Group's shadow root got a sheet from a literal | `zentral/groups/controllers/ZentralGroupsDom.js` → `zentral/groups/styles/ZentralGroupsShadow.css` | Zen draws its marker, icon and pseudo-elements inside the group; Zentral hides them with a sheet in every shadow root. The literal was static but re-created per group, and no scanner read it | the sheet is a file, read once per module load and cached (not once per group), with every collapsed-state override kept. This controller had no test at all; `tests/groups-shadow-sheet.test.cjs` now drives `processGroup()` through the real factory | `tests/groups-shadow-sheet.test.cjs` (5) |

The runtime change behind #1: `sidebarRevealMoving()` (`loader/ZentralRuntime.js`) answers "is the compact sidebar
being slid right now" from the transition it already tracks (`translate` or `transform` on the sidebar element) or
from inline-style writes on that element, and counts the reveals in `sidebarLayoutStats.reveals`.

## Looked at and left

- **Notes floating card `watch()`** — exists only while the floating sheet exists. It coalesces to one layout per
  frame plus a 450 ms settle, and it follows the sidebar on purpose; narrowing it would make the card jump.
- **Notes panel sync observer** — child lists of the body and the document element, the panel slider, and the panel
  root's `open`; one 60 ms debounce.
- **`:has()`** — 92 rules, none anchored on the root; 60 are Notes pending-placeholder selectors on `zen-folder`.
  A `:has()` rule is re-evaluated when the subtree of its anchor changes; a root-anchored one would be re-evaluated
  on every DOM change in the window, and there is none.
- **The other seven `will-change` declarations** — `transform` / `opacity` on elements that are translated or faded.
- **Timers** — video discovery (5 s, off while performance is paused), the live-source visibility guard (0.75–1.5 s,
  only with a session), caption refresh (0.75 s, only with captions visible), panel fallback maintenance (10 s, only
  while a panel is visible), the app notification badge loop, and three in the video content scripts. Each is gated
  by a preference or by state; the testing harness will measure them instead of guessing.
- **`ZentralApps.repositionGrid()`** — runs on `ZenCompactMode:LayoutUpdate`, on the sidebar width crossing the
  collapsed threshold and on preference changes; debounced, and not per frame.
- **Effects that belong to P4, not P3** — one live `backdrop-filter` blur (the per-app shortcut recorder prompt,
  which exists only while it is open), 32 large shadows, four conditional infinite animations. The three
  `transition: all` this list used to carry are gone: two in P4's row and one in row 10 above.

## What the owner can check

- `tools/console/measure-compact-reveal.js`: the "Zentral sidebar layout counters" line now carries `reveals`, the
  number of reveals the panel layer sat out. With ten hover-reveals it should read about ten.
- With a panel open, the panel no longer moves while the sidebar slides in; it is placed once, when the slide ends.
- With the Notes sheet open, revealing the sidebar no longer repaints the sheet unless its colours changed.
- `node tools/audit-idle.cjs` reads the whole tree in about a second and prints what it found, worst first, with a
  file and a line for each. Nothing in the list runs unattended in a resting window: every timer chain it names was
  read and either stops by itself or is switched off by Hardcore level 1 / the pause switch.

Suite after P3: 341/342 test files pass (`node tests/run-all.cjs`); the one failure is
`tests/notes-p2-ui.test.cjs:255`, which fails the same way at the base commit `b7ebc8c`.

## Round two: the tests, not the fixes

A fix that no test would miss is a fix that can quietly come back. Three test categories were added for costs that
only a live window showed before:

| File | Cases | What it pins | Would it have caught the bug? |
| :--- | :--- | :--- | :--- |
| `tests/gesture-budget.test.cjs` | 17 | what a drag costs *while the pointer is moving*: layout reads, style reads, style writes, frames requested, listeners left. Cut out of the real handlers (the panel pill, the Triple View divider, the accent-line hover) and run against a fake window that counts every one of them | yes — with the per-move measurement put back, the file fails with "the pointer stream read layout again", and with the per-move computed style put back, "the computed style was asked for on every move instead of once" |
| `tests/notes-sheet-clock.test.cjs` | 5 | every date surface of the Notes sheet reads the sheet's clock, including the backup file name, which is written in the window host where that clock is a different scope | yes — and it found one: `exportBackupZip` had been left reading a clock it could not see |
| `tests/idle-cost-audit.test.cjs` | 10 | the audit's own detectors, one synthetic file per kind, at the right line; and that a stylesheet hidden in a script is reported instead of skipped | yes — six injected sheets had been invisible, and the file is what made that a number: the audit went from 24 findings to 30, and the six new ones are sheets nothing could read; one of them, once visible, turned out to carry a root `:has()` that was redundant as well as expensive, so closing it took the count to 29, moving the Library module's two sheets, the Compact Hover repair rule, the Notes toolbar icon and the Tab Groups shadow sheet took it to 24 — every stylesheet in the tree is a file the scanners read |

The rule both files follow: the budget is a number (one box read per move, one computed style per gesture, one
frame per frame), the cut is the real code, and the file is run against the pre-fix version once to prove it fails.
