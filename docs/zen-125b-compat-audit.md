# Zen 1.25b compatibility audit (OW-125)

Static audit of the owner's documented gates against the real 1.25b tree, plus the owner's live results from
2026-12-03. No further live Zen runtime is available here, so no visual, performance or memory result is claimed
beyond what the owner reported and what is written down below.

## What this audits

`TODO_OPEN_ITEMS.md` §4 item 1 asks for the compatibility audit "as in `docs/zen-1243b-compat-audit.md` and
`docs/zen-125t-compat-audit.md`": compact sidebar attributes, toolbox and sidebar ids, tab and folder APIs,
essentials, prefs.

`OW-125` was written for **1.24.3b** and is two releases behind; its conclusions live in
`docs/zen-1243b-compat-audit.md`. This document supersedes that row for **1.25b**.

## The build this was checked against

- Tag `1.25b` → commit `046d15f257de5cd1863173fe2b353692238efbe4`, published **2026-11-29** (the tag has no `v`
  prefix; `releases/tags/v1.25b` is a 404, `releases/tags/1.25b` resolves).
- The full source tree was downloaded (~30 MB) and the statements below were read from it, not from release-notes
  prose. Zen ships as patches over vanilla Firefox, so the window structure lives in
  `src/browser/base/content/*.patch` rather than a checked-in `browser.xhtml`.
- Firefox base: **161.0**.

Release contents that could touch Zentral: Firefox 161.0; Little Zen; Zen's own settings window; Alt+click split
view and Ctrl+Alt+click into Little Zen; `Cmd/Ctrl+1-9` skipping glance tabs; glance opening with Shift+click by
default on new installs; smoother space switching and tab open/close/move; the playing-media animation pausing
when hidden or unfocused; session-backup recovery; memory leaks after closing windows/the Boosts editor.

## Findings

1. **Window hosts still exist under the same ids (checked, no change).**
   `#navigator-toolbox` (`toolbox`, now `persist="width style"`), `#zen-toolbar-background`, `#zen-essentials`,
   `#zen-tabs-wrapper`, `#tabbrowser-tabs`, `#tabbrowser-tabbox`, `#tabbrowser-tabpanels`,
   `#zen-appcontent-wrapper` and `#browser` are all present. Zentral's re-parenting and geometry code keys on
   these ids and on `gBrowser.tabContainer`, which is unchanged.

2. **Compact-mode and sidebar-side attributes are unchanged (checked, no change).**
   `zen-compact-mode` is still set on the root by `src/zen/compact-mode/ZenCompactMode.mjs`, and `zen-right-side`
   is still written **to both the root and `#navigator-toolbox`** (`ZenVerticalTabsManager.mjs`). This matters
   because Zentral reads the root (`nativeSidebarSide()` in `loader/ZentralRuntime.js`, which also consults
   `zen-sidebar-right` and `zen.tabs.vertical.right-side`, then falls back to measuring the sidebar).
   `zen-sidebar-expanded`, `zen-sidebar-collapsed`, `zen-sidebar-hidden`, `zen-has-hover` and `zen-workspace-id`
   are all still present. **Owner result: the right-side switch with a panel open behaves correctly.**

3. **Little Zen is the case the window gate exists for — and the gate was reading the wrong marker.**
   `src/zen/little-window/ZenLittleWindow.sys.mjs` opens the window with `BrowserWindowTracker.openWindow`, so it
   is the same `browser.xhtml` chrome as a normal window and keeps `windowtype="navigator:browser"`; the technical
   checks (toolbar, `chromehidden`, windowtype) see nothing wrong with it.

   Two different files mark it, and the audit's first version trusted only one of them:

   - `src/zen/common/ZenPreloadedScripts.js` copies the window's creation arguments onto the document element —
     `zen-little-window="true"` for **both** Little Zen modes — inside the `hasKey("zen-little-window")` branch,
     and **never removes it**.
   - `src/zen/little-window/ZenLittleWindowChrome.mjs` also sets `zen-little-window-urlbar-only="true"`, but its
     `#maybeLeaveUrlbarOnly()` **removes** that attribute (`root.removeAttribute(URLBAR_ONLY_ATTRIBUTE)`) as soon
     as a page loads, replacing it with `zen-little-window-expanding`.

   So `zen-little-window-urlbar-only` exists only while the window is still nothing but its URL bar — exactly the
   moment the mod is least likely to be starting up. The owner hit the other case: a link opened in Little Zen,
   the marker was already gone, the whole mod loaded there and it lagged. The gate now reads the **persistent**
   `zen-little-window="true"` first, and keeps both older checks. Both copies of the gate (loader and the
   standalone shim every bundle carries) are changed, and `tests/window-gate.test.cjs` covers the expanded state.

4. **The new click modifiers do not collide with Zentral (checked, no change).**
   1.25b adds Alt+click (split view) and Ctrl+Alt+click (Little Zen). Zentral's window-level click handlers are
   capture-phase (`requestPanelPushSync` on `click`/`mouseup`) but never call `preventDefault` or
   `stopPropagation`, so they observe the event without consuming it. Zentral's own modifier matching (Boost
   shortcut specs, Notes shortcuts) is bound to its own UI, not to browser content. **Owner result: it works, but
   feels laggier than expected, and WhatsApp reported a second copy of itself in the main window — it opens but
   may not be visible.** That is recorded as an open question, not closed: it needs the same window-open trace as
   finding 3 before anything is changed.

5. **Glance tabs matter less to this owner than the release notes imply.** `ZentralTabDrag` refuses to start a
   drag on a tab carrying `zen-glance-tab`; `putAddonHostTabInFolder` had no such guard. Owner: he does not use
   glances and does not care what the shortcuts do there, so the guard was added anyway for safety (`OW-153`) but
   no behaviour beyond that is promised. Glance + `Cmd/Ctrl+1-9` jumped only between Essentials tabs in the owner's
   run; nothing in Zentral depends on that.

6. **Tab and folder APIs are intact (checked, no change).**
   `gBrowser.pinTab`/`unpinTab` are still used by Zen itself (`zen-sets.js`, `ZenFolders.mjs`,
   `ZenPGOTraining.sys.mjs`). `window.gZenFolders.createFolder(tabs, options)` still honours `id`, `label`,
   `collapsed` and `workspaceId` (`_createFolderNode`), and `renameFolder` (`ZenFolders.mjs:802` — it calls
   `folder.rename()`), which is what Zentral's addon-host folder passes. The three `--zen-folder-*` custom
   properties Zentral paints are still the ones Zen's own `ZenFolder.mjs` SVG uses.

7. **Essentials and the workspace events are still there (checked, no change).**
   `#zen-essentials` is created in the toolbox patch; `zen-workspace-switched` and `zen-pinned-changed` are still
   emitted by `ZenFolders.mjs`. Zentral listens for both.

8. **Spaces Sync: the OW-122 shields still have their targets; the older shield does not.**
   All five files `OW-122` shields exist in 1.25b (`ZenWindowSync`, `ZenSessionManager`, `ZenSpacesSync`,
   `ZenSpacesSyncApplier`, `ZenSpacesSyncModel`). The older `ZenPinnedTabsStorage.sys.mjs` is **absent**, which
   confirms that an earlier shield targeting it is dead code kept only for safety.

9. **Zen-internal changes need no Zentral change.** Smoother space switching and tab movement, the media-animation
   pause and the window/Boost leak fixes are internal; Zentral reads the resulting DOM and events (findings 1, 2,
   7). The media-animation pause interacts with Zentral only through the existing rule that its timers pause when
   the window is unfocused, which 1.25b does not change.

10. **Zen's own settings window was already audited and is unchanged here.** See
    `docs/zen-125t-compat-audit.md`; this audit re-checked that no new preferences-window dependency appeared.

11. **One Zen method name Zentral called has never existed — found by this audit, fixed.**
    `ZentralBrowserIntegrations.uc.js` repaired a collapsed addon-host folder with
    `window.gZenFolders?.relayoutCollapsedFolder?.(folder)`. Zen defines **`relayoutCollapsedFolders()`** — plural, no
    argument — and nothing else; that is true in 1.24.3b (`ZenFolders.mjs:515`, fetched from the tag) and in 1.25b
    (`ZenFolders.mjs:515`). The singular has never existed, so the optional-chained call was a silent no-op from the
    first commit, not a 1.25b regression. Fixed to the real name.

12. **Compact mode with many tabs (the 1.25b freeze fix): owner result is fine "since we fixed the CPU usage".**
    No Zentral change.

## Static checks

- `node --check` on `additional/notes/ZentralNotes.uc.js`, `additional/widgets/ZentralWidgets.uc.js`,
  `extension/panels/ZentralPanels.uc.js`, `extension/panels/browsers/ZentralBrowserIntegrations.uc.js` and
  `loader/ZentralRuntime.js`: all parse.
- Every id, attribute and Zen API name in findings 1–2 and 6–8 was grepped in the downloaded 1.25b tree.
- `grep -rn "relayoutCollapsedFolder"` over that tree: one definition, plural, no argument (finding 11).
- Version stays **3.4.3**; no release bump is authorised by this audit.

## Owner gates — status

| Gate | Result |
| :--- | :--- |
| Right-side sidebar switch with a panel open | **passes** (owner) |
| Little Zen from another app | **failed**, now fixed: the gate trusted a marker Zen removes (finding 3) |
| Alt+click / Ctrl+Alt+click inside a panel | works, but laggier than expected; WhatsApp warned about a second copy — **open** |
| Glance + `Cmd/Ctrl+1-9` | not used by the owner; nothing depends on it |
| Compact mode with many tabs | **passes** (owner) |

Still open and worth one more look when convenient: **the "second copy of WhatsApp" warning**. It is a window-open
path question, not a selector question; the next step is a trace of which window opens when a WhatsApp link is
followed with Alt+click, not a guess.

### Skipped-window CSS follow-up

The full pack's `theme.json` specifies no global chrome stylesheet. Its catalog sheets are installed with `window.windowUtils.loadSheet` by the runtime in an accepted window, not registered globally by that window for its neighbours. The standalone manifests differ: Boost, Notes, RSS, Startup, Video and Widgets declare a Sine chrome sheet. Skipping their JS does **not** prevent Sine from parsing those sheets.

`node tools/audit-window-css.cjs` checks the selector arms in the declared chrome sheets, including nested manifests and conditional blocks. All six currently require a feature-specific element, attribute or registered highlight name. This includes the native Video scrollbox rule: its container must actually contain `#zentral-video-preview`. No CSS override or new window marker was needed. This static check is not a startup timing measurement, nor does it prove native tabs never carry a restored custom attribute.

For the remaining real-window check, run `tools/console/window-gate.js` with both a normal and a Little Zen window open after navigation. Compare the persistent and URL-bar-only markers, skip reason, and loaded loader/runtime columns. It does not collect tab URLs or titles.
