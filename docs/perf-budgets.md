# Cost budgets

Call counts of the hot paths, measured by tests/video-cost-budgets.test.cjs with a fake DOM (not timings). The test
fails when a value here is out of date or over budget.

| Id | What is counted | Measured | Budget |
|---|---|---|---|
| `poll-queries` | content-process queries per queue poll | 1 | 1 |
| `poll-reads-playing` | media reads per second while playing | 1 | 1 |
| `poll-reads-paused` | media reads per second while paused | 0.4 | 0.4 |
| `poll-idle-writes` | DOM writes per poll when nothing changed | 0 | 0 |
| `repaint-idle-writes` | DOM writes per control repaint when nothing changed (playlist open) | 0 | 0 |
| `drag-move-writes` | writes per Big-window frame while moving | 2 | 2 |
| `drag-resize-writes` | writes per Big-window frame while resizing | 6 | 6 |
| `drag-still-writes` | writes per Big-window frame with an unchanged rectangle | 0 | 0 |
| `list-build-elements` | elements created to build a 200-entry playlist | 1000 | 1000 |
| `list-idle-elements` | elements created by a repaint of an unchanged 200-entry playlist | 0 | 0 |
