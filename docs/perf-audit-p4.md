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
case. It is not silent while it works: a full run prints one `[run-all] x/y` line per finished file with the elapsed
time (and the failing line and its location for a red one), and a `.` every five seconds from the file that is still
running, so a slow run never looks like a hung one. The three checks that keep generated files honest are separate
one-shots:

#### The steps, if this is new (Windows, by hand)

The tests are Node scripts: they need **Node 18 or newer** and nothing else (`npm install` is not part of this).
The prebuilt archive ships without `tests/` and `tools/`, so use a **git clone** of the repository.

1. Install Node (LTS) once: `winget install OpenJS.NodeJS.LTS`, then close and reopen PowerShell.
2. Check it: `node --version` must print `v18` or higher.
3. Get the code and the branch with this work on it:
   ```powershell
   git clone https://github.com/bgalazka186/Zentral-Sine-extended.git
   cd Zentral-Sine-extended
   git checkout arena/8126c9e7-zentral-sine-extended   # if git says it is unknown, run: git fetch origin
   ```
4. Run one file first, to see the shape:
   ```powershell
   node tests/g12-game-mode-hardcore.test.cjs
   node tests/hardcore-mode.test.cjs
   ```
   Each case prints `ok - <what it pins>`; the last line is `N/N ... passed`. A failure prints `AssertionError`
   and exits with code 1.
5. Run everything: `node tests/run-all.cjs` (a few minutes). Progress is live — `[run-all] 42/357 ok tests/...`
   after each file, dots every few seconds while one is still running — and the end line is the verdict:
   `Test files: 352/355 passed; 3 failed`. On this branch the three failures are `colorful-folders`,
   `colorful-folders-tree` and `ow-119-compact-tabs-look-regression`, and they fail the same way on the base
   commit, so they are not caused by Game Mode or Hardcore.
6. Optional: `node tools/build-standalone.cjs --check` must say the standalone packages are up to date.

#### Testing the Game Mode change in the live browser

1. Close Zen. Back up your profile once: the whole folder that contains `prefs.js` (address bar →
   `about:support` → **Profile Folder** → **Open Folder**; copy that folder, `prefs.js` and the rest, where you
   can find it again).
2. Install the branch. This repository has no ZIP builder — the whole cloned folder **is** the package, laid out
   exactly like the release ZIP (its root holds `theme.json`, `loader/`, `additional/`, ...). So:
   - rename your installed `chrome/sine-mods/zentral` to `zentral-backup` (that is the backup from step 1);
   - **copy the cloned folder's contents** (not the folder itself) into `chrome/sine-mods/zentral`, so
     `chrome/sine-mods/zentral/theme.json` and `chrome/sine-mods/zentral/loader/Zentral.uc.js` exist;
   - start Zen. If Sine still shows the old build, use its mod refresh / reload (or restart Zen) so it re-reads the
     script paths.
   `tests/` and `tools/` are only for the Node tests above and are ignored by the browser; copying them along is
   harmless.
3. Open the Browser Console: **Ctrl+Shift+J**. (If it is disabled, set `devtools.chrome.enabled` and
   `devtools.debugger.remote-enabled` to `true` in `about:config` first.)
4. Confirm the two features are loaded, by pasting these one at a time and pressing Enter:
   ```js
   window.ZentralBoost.gameModeState().hardcore      // "released" → ready, nothing held yet
   window.ZentralHardcore.status()                   // { level: 0, saved: 0, minimum: 0, ... }
   ```
   If either says `undefined`, the mod is not loaded (wrong folder, or Sine cached an old script path — refresh the
   mod metadata).
5. Note what you have now, so the exit can be checked: read your saved level in Settings → Performance → *Hardcore
   performance mode* (or `Services.prefs.getStringPref("zen.workspace.zentral.hardcore_level","off")`). Leave it
   **off** for the test.
6. Turn Game Mode on — Boost card → **Game** (or
   `window.ZentralBoost.setGameMode(true)`), then check the four things:
   ```js
   window.ZentralBoost.gameModeState().hardcore        // "held"
   window.ZentralBoost.gameModeState().hardcoreLevel   // 2
   window.ZentralHardcore.status().suspended           // ["video","rss","widgets","notes"]
   Services.prefs.getStringPref("zen.workspace.zentral.hardcore_level","off")  // still "off": untouched
   ```
   Visually: the Notes, RSS and sidebar-widget buttons are gone until the game ends, and the Zentral look changed
   (level 2 effects).
7. Watch the CPU while it is on: Task Manager → *Processes* → `firefox.exe` and the one labelled with Zen/the
   profile. That is the comparison you already made by hand for level 2.
8. Turn it off — Boost card → **Game** again (or `setGameMode(false)`) — and check it came back:
   ```js
   window.ZentralBoost.gameModeState().hardcore        // "released"
   window.ZentralHardcore.status().level               // 0 (your saved level)
   window.ZentralHardcore.status().suspended           // []
   ```
   Notes, RSS and the widgets are back, and the look is restored. **No restart was needed at any point.**
9. Optionally run the probe for comparable numbers instead of eyes: paste all of
   `tools/console/measure-idle.js` into that same console, press Enter, keep the window at rest for about a minute;
   it measures off / 1 / 2 and puts your level back, then copies a report to the clipboard.
10. Write down what you saw (steps 6–8 outputs plus the CPU numbers) and paste it back here, including anything that
    looked wrong. That is the evidence this still needs.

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
| Infinite CSS animations | 4 | the Notes armed-tool pulse, two Notes reminder accents and the collapsed group marquee; all four are switched off at level 0 and above |

No shipped script runs a timer forever in a resting window. What is left that can keep a resting window busy is
paint — the four infinite animations, blurs, large shadows — which level 0 removes, and whatever is not Zentral.

## Which feature, exactly (owner's level series, 2026-12-03)

The first owner run of `tools/console/measure-idle.js` (Zen 1.25b, 6 cores, 12 s per level) separates the three
levels cleanly:

| level | process % of the machine | main thread % | paints/s | frames over 50 ms | mutations/s |
| :--- | :--- | :--- | :--- | :--- | :--- |
| off | 38 | 15.8 | 14.1 | 165 | 287.6 |
| 1 | 38.1 | 16.2 | 14.1 | 168 | 292.6 |
| 2 | 2.6 | 0.9 | 0.9 | 1 | 8.6 |

Two conclusions, and one open question:

1. **Level 1 is worth nothing on this machine.** Effects, the pause hold and the paused timers changed no number that
   is outside its noise: the stylesheet and the `hold` are not where the CPU is. A level-1-only setting is therefore
   not a saving, and the docs should not present it as one.
2. **Level 2 removes all of it** — 38 % → 2.6 % of the machine, 287 → 8.6 mutations/s, 165 → 1 slow frame. So the cost
   is inside what level 2 suspends: the video preview, RSS, the sidebar widgets and Notes.
3. **Which of the four, and by which mechanism?** The level series cannot say. At level `off` the mutation table names
   the suspects rather than the cause: `#zentral-sidebar-widgets` (1183 mutations, `@data-zw-space` / `@data-position` /
   `@data-can-move`, 169 each per level of a repeating pass) and `button` (1014) inside the tab toolbar. That is a
   repeating per-frame/widget cycle, not a stylesheet.

### `tools/console/probe-feature-cost.js` — one feature at a time

**Current probe safety and interpretation:** This is an intervention, not a passive idle recorder: it suspends and reinitializes features and can disrupt transient state or playback. Use a disposable profile/window. It refuses to run while Game Mode is active and never toggles Game Mode. The current report compares only rows whose measured start/end feature, pause, mode, visibility and geometry states match their expected conditions; those checks cannot detect every transient change. It identifies differences, not causal feature costs. Process churn, failed snapshots and high snapshot latency make content totals incomplete; the report flags them rather than treating partial content CPU as a total. Mutation targets and attribute names are allowlisted, and unrelated console output is not copied. A Gecko profile and real Zen runs are still needed for attribution and validation. The older descriptions and numerical observations below document the historical probe, not the revised report or proof of current results.

The follow-up probe answers question 3 by suspending ONE feature per row through the same door level 2 uses
(`runtime.suspend(id)`), measuring, and resuming it: `widgets`, `notes`, `rss`, `video`, then `panels`,
`panel-enhancements` and `boost` as the always-on controls. It runs three passes over the list with a full-feature
baseline before and after each one (about six minutes at 12 s per row), never writes a preference, and gives back
probe-owned suspended features and a probe-owned pause hold. The current probe refuses to start with Game Mode active and does not change it.

What each row reports, beyond the level probe's numbers:

| Column | Where it comes from | Why it is there |
| :--- | :--- | :--- |
| process / main thread % of a core | `kernel32!GetProcessTimes` / `GetThreadTimes` | the number Task Manager shows |
| content % of a core | `ChromeUtils.requestProcInfo()` → every child's own `cpuTime` | a content process that keeps working shows here and NOT in the parent |
| memory per process type | same call, `memory` in bytes | tells whether a row got cheaper by unloading anything |
| mutations by kind and by target | one `MutationObserver` on the chrome document | names the attribute and the container, not just the count |
| what the row really switched | `runtime.snapshot()` before/after | a refused switch becomes a note instead of a fake result |
| median per row over passes | the three passes | a single 12 s spike cannot decide the answer |

The report ends with an observational **COMPARISON** of baseline median minus the off-state median, in % of a core and as a share of the baseline. This is a starting point for investigation, not proof of what a feature independently costs or what switching it off would save.

Reading rules, so the numbers are not over-read: the parent process is the UI process (web content is counted
separately, in `content %`); the probe's own cost — one rAF loop, a 100 ms timer, one document observer — is inside
every row; a feature that is idle by design (Notes closed) costs nothing to suspend, so a zero there is expected;
and a row is only believable when its baseline neighbours agree.

`tests/feature-probe-snippet.test.cjs` (12) replays the probe against a fake window: one feature per row and every
one resumed, a refused switch becoming a note without retrying a feature the probe did not own, a failed `resume` remaining counted as not verified restored, `stop()` and an injected setup throw exercising cleanup, Game Mode left untouched, existing pause holds preserved, and the level preference never written. These are fake tests, not proof of every Gecko failure path.

### The owner's per-feature run (2026-12-03) — the answer, and the fix

Three passes of `probe-feature-cost.js`, 12 s per row, Zen 1.25b on 6 cores. Median of each row's passes:

| row | process % of a core | % of the baseline | what it means |
| :--- | ---: | ---: | :--- |
| baseline (all on) | 263.9 | 100 % | 44 % of the machine, as in the level series |
| **widgets off** | **4.4** | **2 %** | the whole idle cost is the sidebar widgets tray |
| notes off | 252.5 | 96 % | no measurable cost when closed |
| rss off | 263.8 | 100 % | none |
| video off | 259.4 | 98 % | none while the preview is idle |
| boost off | 3.5 | 1 % | Boost's timers are cheap; the row also reports 0 paints |
| panels / panel-enhancements | — | — | cannot be suspended (`failed` / `blocked`); reported as skipped rows |

And the row carried the mechanism, which the CPU number alone would not have:

```
mutations: 4384 (365/s)   attributes 3508  childList 876
  by kind:   @data-zw-space 651, @data-position 651, @data-can-move 651,
             @data-zw-space-mode 217, @data-zw-space-pressure 217, @data-zw-look 217, @hidden 217
  by target: #zentral-sidebar-widgets 1519, button 1302, section in #zentral-sidebar-widgets 651
```

651 writes in 12 s with two cards is **169 per card**, and 217 per tray-level attribute is exactly `651 / 3`: the
layout pass ran ~14 times a second and rewrote eight attributes per card every time, whether or not the value had
changed. Each write is a style invalidation, a MutationRecord and — because the pass re-arms itself from the sidebar
observers — the next frame.

**Fix (OW-134).** `syncWidgetsAndLayout()` now writes through three guarded helpers (`setAttr`, `removeAttr`,
`setVar`): compare the current value, touch the DOM only on a difference. A still window produces no writes at all, so
the pass costs a read instead of a write-amplification loop. Nothing about the geometry, the space plan, the look or
the ordering changed — only whether an unchanged value is written again. `tests/ow-134-widget-write-budget.test.cjs`
proves it on the real pass: 20 identical `api.remeasure()` calls write nothing; a changed share, look, order or
visibility writes once; and the previous module fails the same test with exactly the writes the owner's probe recorded.

Two bugs in the probe itself came out of the same report, both fixed: `ChromeUtils.requestProcInfo()` returns a
**Promise** (so every per-process column was empty — `processes: (none)`, `0 MB at the end`), and the "active again
while it was measured" warning read the feature's state *after* the resume, which is why all seven honest rows carried
it. The state is now read before the resume and printed as `state while measured:`.

The owner then reported the decisive detail: **the tray was not even visible** during that run. So the cost was not
painting cards — it was the pass. `ensureTray()` ran before the early-out, and it calls `chooseWidgetMountTarget()`,
which reads `getBoundingClientRect()` of the tab strip: one forced layout per pass, on a window where the pass could
not have changed anything. Each read also lets the sidebar observers arm the next pass, which is the ~18 Hz loop.

**Second half of the fix.** A pass now starts with a cheap key — the enabled widget ids, the space-policy, order and
appearance prefs, whether the tray is in the document, and the identity of the area the last pass produced — and
returns `lastArea` before choosing a mount target or measuring anything when the key is unchanged. Real events (a
resize, a sidebar reveal, a workspace switch, the sidebar and root observers, and `api.remeasure()` when a person acts)
force the full pass, so the geometry can never be missed because the cheap key could not see it; the observer path uses
`api.measureIfIdle()`, which is the guarded one. `tests/ow-134` now also fails on a forced `getBoundingClientRect()`
call count of 20 idle passes: zero.

What is left to measure, in this order: the same two probes on this build (the baseline should drop on its own, with
no level set); then, if anything is left, the same treatment for the other always-on features the probe can suspend
(`panels` reports `failed` in the owner's window, `panel-enhancements` is `blocked` — both need a look before they can
even be measured).

### A `failed` feature is no longer dead for the whole session (the console log, 2026-12-03)

The owner's console log from the same run carried one line that explained the two skipped rows:

```
ZentralPanels.uc.js:2423 TypeError: ctx.periodicFallbackPollingEnabled is not a function
```

`panels.init()` runs again when the feature is resumed, and on that path it can run before the `panel-toolbar` part
has published its lazy getters. `syncPanelFallbackPolling()` read the missing getter as a function, threw, and the
runtime did the honest thing with a throwing `init`: the row went `failed`, and `resume` refuses a row that is not
`suspended`. One throw cost the owner `panels` **and** its fallback poll until the next restart, and it is why the
probe reported `panels skipped: refused (failed)` in every later pass. This is not a widgets problem and it is not
panels being broken; it is a shared API read that was assumed to exist.

**Fix 1 — the read is optional, as every other binding in that file already is.** `fallbackPollingAllowed()` returns
`false` for a getter that is absent or throws (one `console.warn` for the throw, none for "not published yet"), so a
coordinator activated out of order arms no poll instead of taking the feature down. `tests/g6-automatic-wake-guards`
runs the real `syncPanelFallbackPolling` body against four `ctx` shapes: absent, throwing, `false`, `true`.

**Fix 2 — a failed row can be re-armed.** `ZentralRuntime.retry(id)` acts only on `state === "failed"`, and only on a
whole feature (a panel part belongs to its coordinator, exactly as in `suspend`): it clears the error, puts the row
back to `registered`, re-syncs its sheets and lets the normal activation pass try again — behind the same activation
gate as `resume`, so a retry before the activation stage only re-arms the record. A healthy row cannot be restarted
behind its own back. `tests/hardcore-startup-gate` covers the recovery, the refusals (active / suspended / part /
unknown) and the activation stage.

**Fix 3 — the probe uses it.** A row whose resume leaves the feature `failed` is retried once and reported as
`resumed (retried after a failed init)` instead of being dropped silently for the remaining passes, so one defect in
one feature no longer shortens the series for all the others.

### Why `panels` did not come back (owner's run with the sidebar visible, 2026-12-03)

The probe's progress lines showed this run was on the new build, so the retry had every chance to fire and did not.
Three separate defects, all in the switch-back path:

1. **`resume()` returns `true` before the feature is running.** It hands the row to the activation pass and returns
   success; when `init` then throws, the row is `failed` and the return value still says `true`. The probe read only
   that value, so it never asked `retry()` and never noticed. The state is what decides now, never the return value.
2. **`blocked` was not recoverable.** When a feature's `init` throws, the activation sweep blocks every feature that
   requires it, so `panels` failing also parked `panel-enhancements` (`blocked` in all three passes). `retry()` now
   re-arms a `blocked` row as well, refuses parts as before, and honours the module switch the way `resume` does.
3. **Nothing said why.** `state now: failed` and a bare `blocked` are not actionable. The sweep's reason now names the
   unmet dependency *and* the first line of the error behind it
   (`panels — panels failed: TypeError: ctx.periodicFallbackPollingEnabled is not a function`), the probe prints it on
   the row and in a `NOT MEASURED` section of the report, and `retry()` logs the reason when it refuses.

Two neighbouring bugs found on the way: `runPart()` checked `optional` *after* the throw it guards, so "Blocked" was
dead code for an optional part whose source is not in the pack; and a row measured in only 1 of 3 passes was shown in
the summary as if it were a median — it now says `[1/3 passes — not a median, read with care]`.

### The loop is gone: the owner's idle probe after `860cbc7` (2026-12-03)

| level | process % of a core | main thread % | paints/s | frames over 50 ms | mean frame | mutations/s |
| --- | --- | --- | --- | --- | --- | --- |
| `off` before | 232.9 (38.8 % of machine) | 96.6 | 13.5 | **158 / 168** | 71.1 ms | 62.9 |
| `off` after | **6.9 (1.2 %)** | **4.6** | 1.1 | **0 / 2155** | **5.6 ms** | 8.9 |
| `1` before | 234.5 (39.1 %) | 97.5 | 13.4 | 161 / 172 | 69.6 ms | 61.6 |
| `1` after | **9.1 (1.5 %)** | **3.3** | 1.0 | **0 / 2158** | 5.6 ms | 9.1 |
| `2` before | 15.5 (2.6 %) | 3.9 | 1.0 | 1 / 2145 | 5.6 ms | 5.8 |
| `2` after | 4.8 (0.8 %) | 3.6 | 1.0 | 0 / 2160 | 5.6 ms | 4.9 |

`zw-tray` and `zbw-card` no longer appear in `added`/`removed` at all, and level `off` is now indistinguishable from
level 2 — which is the goal: **the off level should cost what the off level costs**, and suspension should never be
needed to reach it. Frame time at `off` is 5.6 ms, the 60 Hz budget, with zero frames over 50 ms.

What is left at `off` is bounded work, not a loop: `#text 27 added / 27 removed`, `@data-zbw-level 12`,
`@data-zbw-value 12`, `@aria-label 12`, `span.zw-weather-outlook-line 2` in **12 s** — the Boost card's once-a-second
metric repaint plus the weather line, both writing *identical* values. `paintValue` wrote `textContent` and four
attributes unconditionally on every tick; `textContent = x` replaces the text node even when `x` is the same string, so
each repaint was two DOM records for every observer in the window. It now compares first
(`tests/boost-widget-look.test.cjs`, case 12). That is the difference between ~27 records per 12 s and zero.

### CORRECTION (twice over): the tray was moved, every frame, by a wrong bitmask — and by its own anchor

**The previous section is wrong and is kept only to show the reasoning that failed.** It claimed the tray was
re-created rather than moved, because the probe printed `div#zentral-sidebar-widgets.zw-tray`. It does not mean that:
`measure-idle.js`'s `nameOf` reads `el.className` **when the record is reported**, not when the node was added, so a
*moved* tray prints its class too. `added 161 / removed 161` of the same name is a move. `ensureTray()` cannot build a
second tray in an idle window — its `tray` variable is only cleared in `destroy()` — and the fake harness confirms one
node survives twenty passes. The `__zwOwner` instrumentation stays (it is the cheap proof), but the cause was never
re-creation.

**The actual cause: `trayPlacementOk` asked the wrong side, then rejected its own anchor.**

```js
const position = target.before.compareDocumentPosition?.(tray);
if (typeof position === "number" && position > 0) return (position & 4) === 4;   // was
if (typeof position === "number" && position > 0) { ... if ((position & 2) !== 2) return false; }  // now
```

`a.compareDocumentPosition(b)` says where **b** sits relative to **a**. Asking the *anchor* about the *tray* returns
`PRECEDING (2)` for a tray correctly placed **before** it — the side the tray belongs on — and `FOLLOWING (4)` for a
tray below its anchor. The rule accepted only `4`, i.e. "the tray is on the wrong side". So in a real browser every
pass judged the tray misplaced and re-inserted it, one insertion per frame.

Second, independent mover: the tabs branch of `chooseBottomMount` states its target as `before: tabs.nextSibling`, so
once the tray is seated there the next pass computes `before === tray` — the tray is its own anchor. The rule answered
`false` to that and moved again, forever.

Each tray move un-seated the Boost tile, which re-seated itself and un-settled the tray. Both were moved
**161–162 times in 12 s** (13.4/s, exactly the frame rate), `#TabsToolbar-customization-target` taking 644 childList
records = 161 passes × 2 nodes × an add and a remove. That is the 65 ms mean frame and the 96 % main thread.

**Why every existing test passed:** none of the fakes implemented `compareDocumentPosition` or produced
`before === tray`. The tests took the sibling-walk fallback, which was correct, and never exercised the branch a real
browser takes. `tests/boost-widget-coexistence.test.cjs` cases 1a and 1a2 now run a spec-accurate bitmask and the
self-anchor case; both failed before the fix.

### Why `panels` was `blocked` — a dependency deadlock, in the runtime

The probe's `retry: still blocked — geometry=stopped, corner-panels=stopped, …` names it. A *source* of `panels` is a
**part of the coordinator itself**: `ZentralPanels.uc.js:168` calls `prepareParts`, and parts become active only when
`runPart` is called from inside the coordinator. The activation gate demanded `active` for a source, so the only thing
that could make the parts active was the feature that the parts were holding back. Every real start has those parts
`stopped`, so `panels` could never start, and `panel-enhancements` (which requires `panels`) was parked behind it.

Compounding it: on a failed `panels.init` the loader marked the parts `stopped` — a terminal state — and left their
half-run iterators in `parts`, so a retry would have skipped them in `prepareParts` and resumed a dead generator.

Fixes: `unmetDependencies` is now **one** predicate shared by the activation loop and the reporting sweep (they
previously disagreed — the loop accepted `registered/active/blocked`, the sweep demanded `active`, which is why a row
was reported blocked while the loop was willing to start it). A part in any of `registered/active/blocked/stopped` is
startable by its coordinator; a part that is `failed` or absent still blocks it and is named with its error. Recovery
now returns the parts to `registered` and clears their iterators.

### Correction: the tray is re-created, not moved (owner's second idle run, 2026-12-03)

The idle probe did not move: `frames n=206 mean=58.1ms over50=145`, and this time the node names were specific:

```
added:   div#zentral-sidebar-widgets.zw-tray 145, div#zentral-boost-widget.zbw-card 143, #text 87
removed: div#zentral-sidebar-widgets.zw-tray 145, div#zentral-boost-widget.zbw-card 143, #text 87
```

`div#…zw-tray` is the node **with its class**, which is only ever produced by `ensureTray()`'s create branch. A moved
tray would be `#zentral-sidebar-widgets` with no class shown, because the name is taken from a live node. So the tray
is not being re-ordered — a **new one is being built and the old one removed**, ~145 times in 12 s, and the sibling
order fix above was aimed at the wrong mechanism (the numbers are unchanged: 166 before it, 145 after). That
correction is the honest state of this: the placement rules were a real defect in their own right and are fixed, but
they were not this loop.

What can build a second tray: `ensureTray()` only constructs one when its own `tray` variable is null, and that
variable is only set to null in `destroy()`. So either a second module instance is mounting in the same window, or the
tray is being taken out of the document under it. Both are now observable instead of inferred:

- the tray carries `__zwOwner = instance:<n>`, from a module-level counter shared on `window.__zwInstanceSeq`: two
  different numbers in one window mean the module was evaluated twice (a standalone copy beside the full pack, or a
  double userscript load), not one instance re-mounting;
- `ensureTray()` logs one line when it finds a tray already in the document, and says whether that node was ours and
  from which instance. A normal start has no existing tray and stays silent.
- `tests/ow-134` case 8 asserts **node identity** across 20 idle passes: the same object, not just the same child index.

### Why `panels` is `blocked` in that same run

The probe's skip line is the whole diagnosis, and it is unusable as written:

```
panels  refused (blocked) — geometry, corner-panels, panel-toolbar, extension-settings, browser-integrations,
                            panel-styles
```

That is the activation sweep listing every source that is not `active`, which is every source whenever the coordinator
itself has stopped. It names six things and identifies none. The sweep now prints each unmet source **with its state**
(`panel-toolbar=blocked, panel-styles=missing`), so the one that actually failed is visible. The probe also now
requests one `retry()` for a row it refused to switch: it previously only retried on the switch-back path, and a row
that was never switched has no switch-back — which is why `panels` reported `refused (blocked)` in all three passes
with no recovery attempt at all.

### The answer: the tray and the Boost tile moved each other 166 times in 12 s (2026-12-03)

The idle probe on a window with the sidebar visible, the tray on screen and video playing produced the line that ends
the search:

```
== level off ==
  frames: n=176 mean=68ms p95=83.4ms over50=165
  added:   #zentral-boost-widget 166, #zentral-sidebar-widgets 166, #text 36
  removed: #zentral-boost-widget 166, #zentral-sidebar-widgets 166, #text 36
```

**166 detach/re-attach pairs in 12 s is 13.8 Hz, and 1 / 68 ms is 14.7 Hz.** The two nodes were not being written to,
they were being removed and re-inserted, once per frame, and every one of those insertions is a `childList` mutation
that wakes the other owner's observer. That is the whole idle cost: a forced layout on each of those inserts, which is
why the frame time is 68 ms, why the 100 ms timer is 60+ ms late, and why suspending *either* feature fixes everything
(28.1 % and 25.8 % of a core, 0 frames over 50 ms, 90 paints/s).

The mechanism is a pair of hard rules on one slot. The widgets tray asked

```js
tray.nextSibling === (target.before || null)      // "I am exactly the node before the bottom chrome"
```

and the Boost card asked for its own place as `flowTile.nextSibling === before` (in `positionFlowTile`), having first
re-aimed itself at `tray.nextSibling` in `safeFlowMountTarget`. With the bottom chrome as the anchor both cannot be
true: the tray inserts before the chrome, which leaves the tile no longer exactly before the chrome, so the tile
re-seats before the chrome, which puts it between the tray and the chrome, so the tray is no longer exactly before the
chrome — forever. Reading the code does not show it; the pair of predicates, evaluated in both sibling orders, does.

**The fix states the same invariant on one side only.** The tray's rule is now positional (`trayPlacementOk`): it must
be on the correct side of its anchor, and another Zentral card between the tray and the anchor is not a reason to move.
The gap is checked against the sidebar's known chrome (media toolbar, bottom buttons, tabs, essentials, the video
player) so a tray that really was moved is still put back, and the module still never names another package — it is a
standalone build and `tests/boost-widget-coexistence` case 3 enforces that. The Boost tile keeps its strict rule and
its own anchor, and its `tray.nextSibling` re-aim is gone.

Also fixed on the same hunt: `applyContrastSafety` in the Boost card removed both contrast attributes and re-set them
on every call, which is two style invalidations and two records per paint for a value that does not change; it now
writes only on a difference, the same rule the widgets pass follows.

### Two things in that run that need saying plainly

The run proves the per-feature method works, and it also shows two rows that must not be read as savings:

- **`boost` off: 25.8 % of a core, 0 frames over 50 ms, 1.3 mutations/s** (against a 222.4 % baseline). Boost's own
  timers are not the cost — the *absence of its three metric writes* is. In every other row the toolbar paints at
  ~14/s with 161 frames over 50 ms, so the whole window is fighting ~56 forced layouts per second
  (64.8–69.6 ms late on a 100 ms timer) while the sidebar is visible; with Boost suspended, paints go to 90/s, the
  timer is 0.5 ms late and there is nothing to do. Same shape for `widgets` (28.1 %, 90.5 paints/s, 0 over 50).
  **Read both rows as "this feature is why the window is busy", not as "this feature burns a core".** What burns the
  core is whatever paints on the toolbar in response.
- **`#TabsToolbar-customization-target` at 648 childList / 12 s, identical in all six baseline rows (648, 648, 648,
  648, 676, 680) and ~664 in the `panels off` row.** That constancy across passes, including rows where the feature
  under test was suspended, is the signature of a resize-driven loop, not of a feature's own pass — the same node
  count on all three baselines to the record. The probe now prints `moved:` (what was added/removed, by node name) so
  the next run identifies the nodes; `#ublock0_raymondhill_net-BAP`, `#checkerplusforgmail_…-BAP` and `label`/`span`
  targets in the same rows are extensions and chrome, not Zentral.

### Three-pass feature series, read as a whole (2026-12-03)

Baseline in that run: **266.2 % of a core, 44.4 % of the machine, 96.5 % main thread, 36.2 paints/s, 76.7 mutations/s**.
Every row is the median of its passes, one feature suspended at a time:

| row | % of a core | % of baseline | paints/s | mutations/s | reading |
| :--- | ---: | ---: | ---: | ---: | :--- |
| baseline | 266.2 | 100 % | 36.2 | 76.7 | the resting window |
| **widgets off** | **5.6** | **2 %** | 3.8 | — | the tray pass is the cost, at 98 % |
| **boost off** | **4.9** | **2 %** | **0** | **0** | its three metric writes per change drive every paint |
| notes off | 249 | 94 % | — | — | nothing measurable when closed |
| rss off | 256 | 96 % | — | **119.2** | suspending it *raises* mutations (see below) |
| video off | 262 | 98 % | — | — | nothing while the preview is idle |
| panels / panel-enhancements | — | — | — | — | `failed` / `blocked` before the fixes above |

Two of those need saying plainly, because both look like a win and neither is one:

- **`boost off` reports 0 paints and 0 mutations**, so its 98 % "share" is mostly the absence of the metric writes
  (`@data-zbw-level`, `@data-zbw-value`, `@aria-label`, 12 each per row) that repaint the whole toolbar. Boost's own
  timers are cheap. Do not read the number as "Boost costs a core".
- **`rss off` *raises* mutations to 119/s, with `@bgalazka-fc-layers`, `@bgalazka-folder-colors`, `@aria-posinset`
  and `@aria-setsize`.** None of those attributes is written by Zentral: `@bgalazka-fc-*` is **colourful-folders**
  (another extension) doing its own tree work, and when the RSS pass is not there to re-read the tree it runs more,
  not less. Same for the `@badge` / `@badgeStyle` / `@style` writes seen under `#checkerplusforgmail` — that is
  **Checker Plus for Gmail**, not Zentral. Neither is ours to "fix".

And one number that is only partly ours: `#TabsToolbar-customization-target` reports **704–972 `childList` records per
12 s in every row, including the `widgets off` rows (660–860)**. The pass fix removed what Zentral re-inserted there,
but a floor of roughly 650 survives with widgets suspended, so some of that churn was never ours. This is exactly why
`tools/console/measure-idle.js` now prints `added:` / `removed:` for each `childList` record: the next run names the
node, and only then can it be attributed.

### The owner's level probe after the write fix (pre-patch run, 2026-12-03)

Same machine, same site, one build before the pass fix:

| level | process % of machine | paints/s | mutations/s | attributes | childList |
| :--- | ---: | ---: | ---: | ---: | ---: |
| off | 39.4 | 13.1 | 59.6 | **72** | 644 |
| 1 | 39.9 | 12.9 | 60.3 | 84 | 640 |
| 2 | 4.0 | 1.0 | 6.3 | 60 | 16 |

Two things to read here. First, the attribute half of OW-134 landed: the previous run wrote **3508** attributes in the
`off` row and this one writes **72**, and neither `data-zw-space` nor `data-zbw-*`-free of the tray's eight appears in
the list any more. The twelve `@data-zbw-level` / `@data-zbw-value` / `@aria-label` records are the Boost card's own
metric paints, three per change, unchanged by design.

Second, the remaining cost is now unambiguously `childList`: **644 records in 12 s on `#TabsToolbar-customization-target`**
(about 54 a second, i.e. three nodes re-inserted per pass, at the ~18 passes a second that the tray was running).
Attributes were the write amplification; childList is DOM movement, which is why it survived that fix and why the pass
fix matters more than the write fix did.

`tools/console/measure-idle.js` now names the node: every `childList` record reports the `added:` and `removed:` child
(`.zw-card`, `section`, `spacer`, …) beside the target. Without that line, "644 childList on the toolbar" cannot be
acted on; with it, the next run says whose node is moving.

## The bisect (owner, about two minutes)

Paste `tools/console/measure-idle.js` into the Browser Console (Ctrl+Shift+J), press Enter and keep the window at
rest for about a minute. The probe measures the window at level off, level 0, level 1 and level 2, puts the level back the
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
3. **Level 0 / 1**: level 0 is the effects sheet alone, level 1 adds the pause hold. A drop at 0 is paint
   (animations, blurs, shadows); a further drop at 1 is a repeating timer.
4. **Off**: the baseline.

Three facts make the answer precise: whether the hot process is the one with the tabs (Task Manager → *Processes*),
whether WebRender is hardware or software (`about:support` → *Graphics*), and a 15-second profile of the resting
window (`about:profiling`, *Web Developer* preset, nothing but the page open). The profile names the function.

## Tests

| File | Cases | What it pins |
| :--- | :--- | :--- |
| `tests/hardcore-mode.test.cjs` | 17 | the feature against fake preferences, runtime and the real pause switch |
| `tests/g12-game-mode-hardcore.test.cjs` | 10 | Game Mode taking level 2 and giving it back: both real features in one window, the saved level untouched, level 3 never lowered, the inert window and the missing-mode pack |
| `tests/hardcore-startup-gate.test.cjs` | 20 | the startup level reader, `enabled`, the stylesheet rule, `suspend`/`resume`, `retry` (a failed **or blocked** row is re-armed, nothing else is touched, the module switch and the activation gate hold), `runPart` on an optional part with no source, the blocked reason naming its dependency and the error behind it, and the boot wiring, cut out of the real runtime |
| `tests/hardcore-effects-sheet.test.cjs` | 11 | the level-1 policy table, the scanner and the committed sheet |
| `tests/hardcore-settings.test.cjs` | 8 | the settings row, its category, the generated Sine preference, the Polish texts and both code fallbacks |
| `tests/hardcore-pause-holds.test.cjs` | 10 | named holds on the real switch |
| `tests/idle-timer-budget.test.cjs` | 6 | the interval list, the bounded self-rearming timers and the infinite animations |
| `tests/idle-probe-snippet.test.cjs` | 11 | the Browser Console idle probe: the level series, the restore, the CPU arithmetic and the counters |
| `tests/ow-134-widget-write-budget.test.cjs` | 5 | the widgets layout pass writes only what changed: 20 identical passes write nothing, a real change writes once, and the module's writers go through the guarded helpers |
| `tests/feature-probe-snippet.test.cjs` | 17 | the per-feature probe: one feature per row, every one resumed, refused switches, a failed resume, the `cpuTime` unit (nanoseconds, so a share of a core and not millions of percent), stop/throw safety, Game Mode and pause hold handed back, no preference written |
| `tests/g6-automatic-wake-guards.test.cjs` | 12 | the automatic-wake predicate, and the real `syncPanelFallbackPolling` body against a `ctx` whose shared getter is absent, throwing, `false` or `true` (the `panels` crash that left the feature `failed`) |
| `tests/ow-134-widget-write-budget.test.cjs` | 7 | a tray removed by someone else is restored by an idle pass, on top of the write budget above |

`tools/build-hardcore-css.cjs` generates the effects sheet; `--check` fails when it is stale. The level is a string
enumeration and not a number, because every numeric setting of this project is a free text field with a range
(`tools/lib/sine-prefs.cjs`); the two code readers still accept an integer left by an older build.
