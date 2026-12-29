# Diagnostics

## Report

Settings can copy a report ("Copy diagnostics"). Its format is "Zentral diagnostic report v1": a header, a build line,
then `== Title ==` sections of `key: value` lines. Paths, addresses with queries and data URLs are redacted.

## Ignored errors

With diagnostics on, a `[Swallowed]` line names an error the code carried on from: a tag, the error type and message, and
file:line. At most once a minute per tag; addresses and quoted text are removed. Covered: the queue's repaint, save,
restore and lists, and resume points. Other `catch` blocks are still silent.

## Console tools

Paste into the Browser Console (Ctrl+Shift+J). Read the comment at the top of a file first.

| File | Purpose |
|---|---|
| `audio-only-probe.js` | Audio only versus its fallback (read-only). |
| `big-embed-visibility.js` | What hides the Big window embed. |
| `big-view-probe.js` | The Big window as numbers. |
| `doctor.js` | General read-only health report. |
| `embed-geometry.js` | What the video embed actually measures. |
| `embed-in-tab-experiment.js` | Experiment: the queue embed in a real tab. |
| `fullscreen-cost.js` | Cost of fullscreen; prints its own instructions. |
| `fullscreen-cost.min.js` | Short form of fullscreen-cost.js. |
| `host-service-probe.js` | Hosted page check: process, hang and restart. |
| `pip-switch-probe.js` | Whether Picture-in-Picture survives a video change in the same player page. |
| `live-check.js` | One-paste live check with a copied report. |
| `measure-compact-reveal.js` | Compact sidebar reveal timing. |
| `measure-compact-reveal.min.js` | Short form of measure-compact-reveal.js. |
| `measure-idle.js` | Resting window cost per Hardcore level. |
| `probe-feature-cost.js` | Resting window cost per feature. |
| `queue-browser-lifetime.js` | Why the Big view video reloads. |
| `queue-triage.js` | What is wrong with the queue player. |
| `sponsorblock-live-probe.js` | SponsorBlock requests, live. |
| `sponsorblock-probe.js` | SponsorBlock against the queue embed (read-only). |
| `strip-probe.js` | What is drawn over the playing picture. |
| `tile-sync-probe.js` | Who calls syncCornerTiles while suspended. |
| `trash-probe.js` | Whether the Recycle Bin is reachable. |
| `video-ab.js` | Video A/B comparison (opt-in, contacts YouTube). |
| `video-check.js` | Video numbers from a pasted snippet. |
| `video-receiver-processes.js` | Processes used by video receivers. |
| `video-stress.js` | Video stress skeleton. |
| `watch-queue-cost.js` | Queue cost: idle, site, embed, unloaded. |
| `watch-queue-demo.js` | Installs demo notes (opt-in). |
| `window-gate.js` | Little Zen next to a normal window (read-only). |
| `zen-css-bridge-steps.js` | Steps for checking the Zen CSS bridge. |
| `zen-css-probe.js` | Zen CSS probe report. |
