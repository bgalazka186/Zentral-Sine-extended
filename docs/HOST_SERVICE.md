# Hosted feature pages (N16)

`extension/panels/browsers/ZentralHostService.uc.js` runs a feature page in a hidden tab (through
`window.ZentralAddonHosts`) and shows it in a slot in the browser interface.

## Rules

- State stays with the feature. The page draws copies and sends actions, so a restart loses nothing.
- The page is a `file:` page written to `<profile>/zentral-hosts/`, so that it runs in a content process.
- `show(slot, visible, data)` returns `false` until the page is ready. The feature keeps its built-in UI for that case.
- Call `unmount(slot)` before the slot leaves the document.
- Watchdog: a reply is due in 4 s; two misses restart the page (8 s to start). Pings run only while the page is visible
  and active. An idle page is checked when the pointer reaches it or its state changes.
- At most 3 restarts in 5 minutes, then the built-in UI until the setting is toggled or the window reopened.

- A crashed content process, a closed or discarded host tab: the built-in UI returns at once and the page is restarted
  (counted in the 3).
- Code that moves a node holding a hosted browser must use `moveBefore`.

## What belongs here

A hosted page protects the browser interface from hangs and crashes of work done **in the page**. Code that drives tabs,
the sidebar, panels or preferences needs browser privileges and cannot move. An ordinary script error in such code
breaks that feature, not Zen; moving it would not change that. Web panels and video sources are already web pages in
content processes.

Decision (2026-12-23): move nothing else until a real hang or slowdown is measured. For
pure computation (for example backup processing) use a worker, not a page.

## Console

- `ZentralHostService.snapshot()` and `await ZentralHostService.resources()` (memory is per process).
- `ZentralHostService.debugHang("stopwatch")` hangs the page for 30 s.

## Live check

The owner reported the live tests as passing on 2026-12-23. Repeat them with `tools/console/host-service-probe.js`.
