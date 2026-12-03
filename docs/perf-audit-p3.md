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
- **Effects that belong to P4, not P3** — one live `backdrop-filter` blur, three `transition: all`, 32 large
  shadows, four conditional infinite animations.

## What the owner can check

- `tools/console/measure-compact-reveal.js`: the "Zentral sidebar layout counters" line now carries `reveals`, the
  number of reveals the panel layer sat out. With ten hover-reveals it should read about ten.
- With a panel open, the panel no longer moves while the sidebar slides in; it is placed once, when the slide ends.
- With the Notes sheet open, revealing the sidebar no longer repaints the sheet unless its colours changed.

Suite after P3: 341/342 test files pass (`node tests/run-all.cjs`); the one failure is
`tests/notes-p2-ui.test.cjs:255`, which fails the same way at the base commit `b7ebc8c`.
