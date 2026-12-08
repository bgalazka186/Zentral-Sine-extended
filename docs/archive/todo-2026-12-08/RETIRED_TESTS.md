# Classification before test changes

P = old work-list prose only; M = mixed, retain non-TODO checks; B = behavioural, incidental reference/fixture.

| Test | Class |
|---|---|
| `tests/todo-execution-index.test.cjs` | P |
| `tests/todo-reconciled-vq.test.cjs` | P |
| `tests/video-autoplay-owner-report.test.cjs` | P |
| `tests/video-duration-metadata-halt.test.cjs` | P |
| `tests/video-extraction-plan.test.cjs` | P |
| `tests/video-owner-probe-results.test.cjs` | P |
| `tests/video-ui-owner-plan.test.cjs` | P |
| `tests/g7-game-mode-feedback.test.cjs` | M |
| `tests/g9-game-mode-docs.test.cjs` | M |
| `tests/light-profile.test.cjs` | M |
| `tests/message-manager-measurement.test.cjs` | M |
| `tests/ow-114-pending-placeholder-css.test.cjs` | M |
| `tests/ow-120-agenda-folder-scope.test.cjs` | M |
| `tests/ow-121-boost-ux.test.cjs` | M |
| `tests/ow-123-ow-132-backlog.test.cjs` | M |
| `tests/owner-questions-answered.test.cjs` | M |
| `tests/p6-game-mode-heavy.test.cjs` | M |
| `tests/r5-restore-owner-gates.test.cjs` | M |
| `tests/video-chat-plan.test.cjs` | M |
| `tests/video-live-probe-safety-docs.test.cjs` | M |
| `tests/weather-rain-options.test.cjs` | M |
| `tests/zen-1243b-compat.test.cjs` | M |
| `tests/zen-125t-compat.test.cjs` | M |
| `tests/zen-css-bridge-steps.test.cjs` | M |
| `tests/zen-internet-panel-css.test.cjs` | M |
| `tests/actor-registration-retry.test.cjs` | B |
| `tests/fake-vs-real.test.cjs` | B |
| `tests/frame-script-audit.test.cjs` | B |
| `tests/notes-cycle-f.test.cjs` | B |
| `tests/notes-cycle-g.test.cjs` | B |
| `tests/notes-export-zip-pictures.test.cjs` | B |
| `tests/tab-unload-successor.test.cjs` | B |
| `tests/version-sync.test.cjs` | B |
| `tests/video-contract-pairs.test.cjs` | B |

`version-sync` uses the old name in a synthetic fixture, not a repository work-list read; its behavioural assertions are retained. `light-profile` also checks owner profile data independently of the old prose.
