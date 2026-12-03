# Performance harness — design (2026-12-02)

The owner chose the form for the measurement harness: **a module in the mod**, **mixed unload**, **a manual trigger
plus an automatic series**. This is the design that form needs before any code, because unloading a running feature
is the part that can break a window.

## Form and trigger

`extension/performance/ZentralPerfHarness.uc.js`, a catalog feature (`perf-harness`). It is `alwaysOn` for the same
reason as Hardcore Performance Mode: it has to be there in a window where everything else is switched off, and it
must never be the missing piece when a measurement is asked for. It is **inert until it is called**: no timer, no
listener, no wrapper, nothing but `window.ZentralPerfHarness` and one diagnostics reporter. The cost of loading it
is the only cost.

Manual trigger, from the Browser Console:

| Call | What it does |
| :--- | :--- |
| `await ZentralPerfHarness.measure({ seconds: 10 })` | one measurement of the window as it is |
| `await ZentralPerfHarness.audit()` | suspends and resumes each candidate feature once and reports which ones came back |
| `await ZentralPerfHarness.run()` | the automatic series over the safe list |
| `await ZentralPerfHarness.run({ targets: "audited" })` | the series over the safe list plus the features the audit passed |
| `await ZentralPerfHarness.stop()` | ends the series; everything is put back |
| `ZentralPerfHarness.status()` | what is running, what is suspended, what was audited |

The report is copied to the clipboard and printed.

## Metrics (one row per measurement)

- CPU time of the parent process and of the main thread (`kernel32!GetProcessTimes` / `GetThreadTimes` through
  js-ctypes), per core and per machine; `n/a` on other systems.
- Frame intervals of one `requestAnimationFrame` loop; frames over 50 ms.
- Long tasks, when the window has a `PerformanceObserver` for them.
- Paints per second (`MozAfterPaint`).
- Timer drift: the lateness of a 100 ms heartbeat, and — with `window.setTimeout`, `setInterval` and
  `requestAnimationFrame` wrapped for the length of the measurement — how many timers were created and fired, how
  late they fired and how long their callbacks ran.
- DOM mutations in the chrome document, by kind and by target.
- What each feature holds at rest (live timers, frames and cleanups of its scope), from `ZentralRuntime.snapshot()`.

## Passes

| Pass | What is measured |
| :--- | :--- |
| 0 · wrappers | the window as it is, with the harness installed: the reference row |
| 1 · whole mod, live | Hardcore level 2: effects off, repeating timers held, the four background modules suspended. The true "Zentral off" row is a window started at level 3; the console probe (`tools/console/measure-idle.js`) measures that one |
| 2 · leave one out | each target suspended alone, against pass 0 |
| 3 · leave one in | all targets suspended, then one resumed at a time, against the all-out row |
| 4 · user action | the top suspects of passes 2 and 3, with a countdown, while the owner repeats one action for about 10 s |

## Unload policy (mixed)

Three ways to take a feature out of a live window, in the order of preference:

1. **`suspend` / `resume`** (hard). The runtime destroys the feature's scope — every timer, observer, listener and
   native patch it owns is released — and removes the stylesheets it owns; `resume` initializes it again and the
   runtime runs the feature's own `verify`. Only for features that are allowed to be suspended:
   - the **safe list**: `video`, `rss`, `widgets`, `notes`. These are the four modules Hardcore level 2 already
     suspends and resumes, so the path is the one P4 proved;
   - the **audited list**: features that `audit()` suspended and resumed in *this* window and that came back
     `active` with their own postcondition true. A feature that has not been audited in this window is never
     suspended by the series.
2. **The pause hold** (soft). A named hold on the shared pause switch stops the repeating work of every subscriber
   without unloading anything. Pass 1 uses it through the level.
3. **The level** (the mode itself). Effects sheet, hold and the four background modules, through
   `zen.workspace.zentral.hardcore_level`.

Never suspended by the harness: the panel suite (`apps`, `base-bridge`, `panels`, `panel-enhancements` and the
seven panel parts). Its parts are generators owned by the coordinator's cleanup list, not feature scopes, and a
re-initialized coordinator is not something this design is willing to do to a live window. The way to exclude the
panel suite is a window started at level 3.

Candidates for the audit are whole features that are not on the never list and that nothing else requires:
`colorful-folders`, `library-resize`, `compact-hover`, `logger`, `theme-service`, `tab-groups`, `startup`,
`tab-drag`, `tab-unload`, `boost`. "Audited" means *re-initialized and verified in this window*. It is not a visual
check; the first audit in real Zen is an owner gate.

## Safety rules

- The series starts from level `off` and puts the level back the way it found it (type included), on every exit:
  the end, `stop()`, the window closing, the feature being destroyed.
- Every feature the harness suspends is resumed on every exit. A feature that was unavailable (`dormant`) before is
  made unavailable again after it is resumed.
- A feature that does not come back is reported by name and is not touched again in this window.
- `run()` while a series is running is refused, not queued.
- Nothing is written except the Hardcore level, and only for pass 1.

## What is not in this version

- Unloading the panel suite in a live window (see above).
- A button in Settings → Developer; the trigger is the console.
- A per-feature attribution of timer callbacks: the wrappers count timers, they do not know which feature made them.

## As built (2026-12-03)

`extension/performance/ZentralPerfHarness.uc.js`, catalog feature `perf-harness`, replayed by
`tests/perf-harness.test.cjs` (16 cases). Two things differ from the table above, both in the direction of doing
less:

- `stop()` returns a promise. `await ZentralPerfHarness.stop()` settles when every suspended feature and the level
  are back, so whatever follows it in the console sees a restored window.
- The level is written only when it has to change: a series that finds the level already `off` writes nothing
  before pass 1, and the restore writes nothing when the level is already what it was.

Defaults: 10 s per row, 2 s to settle after a change, 400 ms per step of the audit, a 5 s countdown in pass 4, the
top three suspects. A row shorter than 0.5 s has no per-second figures. `stop()` cuts the row it is in, and the
report says so. A window that started at level 3 gets one row and no write at all: there is nothing to unload in
it, and its level is not the harness's to change.
