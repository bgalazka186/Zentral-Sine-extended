# P4 — Hardcore Performance Mode (2026-12-03)

The owner's report after P3 (`bd7b073`): the CPU is still at about 50 % on any site, 35–40 % of it in the browser
main thread. P4 does two things: it adds a switch that removes the known costs in one step, and it makes the
remaining question — *which part is it?* — answerable without a profiler.

## The mode

One preference, `zen.workspace.zentral.hardcore_level`, a string enumeration: `"off"` (default), `"1"`, `"2"`, `"3"`.
It is persistent and it is never written by the mode itself, except when the level-3 button turns it off.

| Level | What it does | When it applies |
| :--- | :--- | :--- |
| 1 · Effects and timers | Loads `extension/performance/ZentralHardcoreEffects.css` (generated: 54 rules from 19 stylesheets — large shadows, animations, layer hints, `transition: all`, backdrop filters, large blurs) and takes a named hold on the shared pause switch, so the repeating timers of Panels, Widgets, Video, Notes and Startup stop | live, reversible |
| 2 · Also background modules | Also suspends the video preview, the RSS reader, the sidebar widgets and Notes. Boost is not suspended: it honours the pause hold instead | live, reversible |
| 3 · Also Zentral itself | The window starts with every other feature switched off; only the mode loads. A button in the corner turns the mode off and offers the restart | after a restart |

Module switches are never changed, the settings window and Sine keep working at levels 1 and 2, and the level-3
window still has the button that brings Zentral back. The row is in Settings → Performance → Hardcore performance.

### The owner's own measurement (2026-12-03)

Level 2 was run live in the owner's browser: **CPU use dropped a lot — the main process, the one that was the
problem since P3, ran at roughly a tenth of what it did before** (the order of magnitude the owner reported: "main
process 10x less usage"). That is the first number that ties the P4 work to real cost, and it says two things:

1. the cost P3 measured was not paint alone: suspending the four background modules (video, RSS, widgets, Notes) is
   what removes it, so their timers and their background work are a first-order contributor to main-process CPU;
2. levels 1 and 2 are worth reaching without a trip to Settings, which is why Game Mode now takes level 2 for the
   length of a game (below).

The reading is the owner's, taken in Task Manager by eye, not a benchmark: it is a direction and a factor of order
ten, not a percentage. `docs/perf-results.md` already carries the reproducible series; the harness
(`ZentralPerfHarness.run()`) is what makes a follow-up number comparable.

### Game Mode takes level 2 by itself

Boost's Game Mode (`zen.workspace.zentral.boost.game_mode`) now applies level 2 for as long as it lasts, live, with
no restart. It does that through a named MINIMUM on the mode, never by writing `hardcore_level`:

| Piece | Contract |
| :--- | :--- |
| `window.ZentralHardcore.setMinimum("game-mode", 2)` | Takes level 2 while the game is on. Ephemeral: no preference write, one entry per name, `Math.max` of every held name and the saved level |
| `window.ZentralHardcore.releaseMinimum("game-mode")` | Removes it and applies the saved level again in the same window: at saved `off`/`1` the sheet, the hold and the modules go back, at saved `2` they stay, at saved `3` nothing was lowered in the first place |
| `gameModeState().hardcore` / `.hardcoreLevel` | `"held"` / `"released"` / `"unavailable"`, and the level actually in force, so a live check can say who owns it |

A window that started inert (saved level 3) takes no minimum: there is no stylesheet to override and no module
loaded for level 2 to switch off. A pack without the mode installed reports `"unavailable"` and Game Mode still runs.
Boost's teardown and the window's `unload` release the name, so a window closed mid-game cannot leave level 2 latched
and the person's saved choice is never overwritten. `tests/g12-game-mode-hardcore.test.cjs` runs both features for
real and pins all of it.

### Running the tests (two commands)

From the repository root, with Node 18 or newer and nothing to install:

```bash
node tests/g12-game-mode-hardcore.test.cjs      # this feature, seconds
node tests/run-all.cjs                          # everything, a few minutes (ZENTRAL_TEST_TIMEOUT_MS=120000 for slow disks)
```

`tests/run-all.cjs` discovers every `tests/*.test.cjs`, runs four at a time, and prints a per-file line plus a
`N/N passed; 0 failed` total; a single `node tests/<name>.test.cjs` runs one file and prints one `ok - <name>` per
case. The three checks that keep generated files honest are separate one-shots:

```bash
node tools/build-standalone.cjs --check         # standalone bundles match their sources (add --keep-version to rebuild)
node tools/build-z-map.cjs --check              # the shipped source map is current
node tools/build-hardcore-css.cjs --check       # ZentralHardcoreEffects.css matches its policy table
```

## What a resting window still runs (read-only scan)

`tests/idle-timer-budget.test.cjs` is the budget; these are its numbers over `extension/`, `zentral/`, `additional/`
and `loader/` (standalone bundles excluded).

| Construct | Sites | At rest |
| :--- | :--- | :--- |
| `setInterval` | 11 | 8 belong to one video preview session (5 in the page, 3 in the parent) and stop with it; the panel fallback poll is off by default and stops while the pause switch is held; the app badge poll is off by default (0 ms) |
| Timers that re-arm themselves | 10 | all bounded: a deadline, a fixed retry list, a counter or a queue |
| Animation-frame loops that re-arm themselves | 1 | the panel position burst, which ends 200 ms after the last geometry change |
| Infinite CSS animations | 4 | the Notes armed-tool pulse, two Notes reminder accents and the collapsed group marquee; all four are switched off at level 1 |

No shipped script runs a timer forever in a resting window. What is left that can keep a resting window busy is
paint — the four infinite animations, blurs, large shadows — which level 1 removes, and whatever is not Zentral.

## The bisect (owner, about two minutes)

Paste `tools/console/measure-idle.js` into the Browser Console (Ctrl+Shift+J), press Enter and keep the window at
rest for about a minute. The probe measures the window at level off, level 1 and level 2, puts the level back the
way it found it and copies a report to the clipboard: CPU of the parent process and of the main thread (per core
and per machine, so they read next to Task Manager), paints per second, frame intervals, how late a 100 ms timer
fires, and which elements the chrome document mutates while nothing happens. Level 3 needs a restart: restart with
level 3 and run the probe again for that row. `tests/idle-probe-snippet.test.cjs` replays the probe against a fake
window, fake preferences and a fake `kernel32`.

By hand, with the same site open in the same window, watch the browser process in Task Manager while the window is
at rest:

1. **Level 3** (restart): Zentral is off in that window. If the load is gone, it is Zentral; if it is still there,
   it is not (Zen itself, the profile, the GPU process, an extension).
2. **Level 2**: video, RSS, widgets and Notes are suspended too. If the load drops here, it is one of those four.
3. **Level 1**: effects and timers only. A drop here is paint (animations, blurs, shadows) or a repeating timer.
4. **Off**: the baseline.

Three facts make the answer precise: whether the hot process is the one with the tabs (Task Manager → *Processes*),
whether WebRender is hardware or software (`about:support` → *Graphics*), and a 15-second profile of the resting
window (`about:profiling`, *Web Developer* preset, nothing but the page open). The profile names the function.

## Tests

| File | Cases | What it pins |
| :--- | :--- | :--- |
| `tests/hardcore-mode.test.cjs` | 17 | the feature against fake preferences, runtime and the real pause switch |
| `tests/g12-game-mode-hardcore.test.cjs` | 10 | Game Mode taking level 2 and giving it back: both real features in one window, the saved level untouched, level 3 never lowered, the inert window and the missing-mode pack |
| `tests/hardcore-startup-gate.test.cjs` | 14 | the startup level reader, `enabled`, the stylesheet rule, `suspend`/`resume` and the boot wiring, cut out of the real runtime |
| `tests/hardcore-effects-sheet.test.cjs` | 11 | the level-1 policy table, the scanner and the committed sheet |
| `tests/hardcore-settings.test.cjs` | 8 | the settings row, its category, the generated Sine preference, the Polish texts and both code fallbacks |
| `tests/hardcore-pause-holds.test.cjs` | 10 | named holds on the real switch |
| `tests/idle-timer-budget.test.cjs` | 6 | the interval list, the bounded self-rearming timers and the infinite animations |
| `tests/idle-probe-snippet.test.cjs` | 11 | the Browser Console idle probe: the level series, the restore, the CPU arithmetic and the counters |

`tools/build-hardcore-css.cjs` generates the effects sheet; `--check` fails when it is stale. The level is a string
enumeration and not a number, because every numeric setting of this project is a free text field with a range
(`tools/lib/sine-prefs.cjs`); the two code readers still accept an integer left by an older build.
