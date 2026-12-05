# Feature probe, 2026-12-02 (commit `1576d1c`)

The owner's own paste, saved here because it is the first per-feature cost table taken on this
tree and a later session must not invent numbers. **Zen 1.25b / Zentral 3.5.1, 2560×1440, 6 cores,
Windows.** The probe suspends one feature at a time, 12 s per row, three passes.

## Reading it honestly

The probe measures *the browser with feature X suspended*, then subtracts the all-on baseline.
That makes every row a **difference of two noisy samples**, and suspending a feature is itself
work: a pause switch that has to tear a feature down and rebuild it costs CPU that then gets
attributed to "feature off". Three rows show this plainly:

- `panel-enhancements off` → **145.8 % of a core** (baseline 7.6 %) with 3.2 s timer lateness.
  A feature that costs nothing cannot cost 138 % of a core *less* by being switched off. This is
  the suspension storm (it also happens on the `boost off` pass 3 row, 169 %), not the feature.
- `video off` → main thread 11.1 % against a 4.3 % baseline, and the *content* process falls to
  14.8 %: the card is being torn down and the surface rebuilt while the row is measured.
- `widgets off` and `rss off` read *lower* than baseline for the same reason in reverse —
  a quieter pass happened to be sampled.

**Owner's verdict on this run: "I don't see slowdowns yet."** Nothing here justifies a
performance change, and none is planned on the strength of it.

## Medians (per row, three passes)

| Row | process % of a core | main thread % | content % | paints/s | frames > 50 ms | timer max late ms | mutations/s |
| :-- | --: | --: | --: | --: | --: | --: | --: |
| baseline (all on) | 7.6 | 4.3 | 4.1 | 0.1 | 0 | 7.4 | 4.8 |
| widgets | 12.4 | 4.8 | 7.8 | 0.2 | 0 | 24.5 | 3.2 |
| notes | 7.2 | 4.4 | 4.4 | 0 | 0 | 3.2 | 0.5 |
| rss | 10.9 | 6.9 | 2.1 | 2 | 0 | 44.7 | 43.1 |
| video | 17.3 | 11.1 | 14.8 | 0.2 | 3 | 282.3 | 0.9 |
| panels | 5.1 | 3.1 | 0.2 | 0.1 | 0 | 2.2 | 4.6 |
| panel-enhancements | 145.8 | 52.5 | 34.2 | 0.7 | 18 | 3249.9 | 76 |
| boost | 28.8 | 8.5 | 28.4 | 0 | 1 | 141 | 0 |

## What the baseline itself says (the useful part)

- The all-on baseline is **7.6 % of one core** on the parent process, **4.3 %** on its main
  thread, 0.1 paints/s and 4.8 DOM mutations/s while the owner does nothing. Frames are a flat
  5.6 ms (vsync) with **zero** over 50 ms.
- The only steady mutation source in an idle baseline is the **Boost widget** writing
  `data-zbw-value` (5–9 writes per 12 s row) plus the two Chrome extension badges.
  `#zentral-video-watch-queue` appears 36 times per baseline row — that is the queue card being
  rebuilt/refreshed, not the owner clicking anything, and it is worth a look when the video
  round is done.
- `video off` rows are the only ones with a lower content-process count (2 instead of 4): the
  video feature is holding two content processes while idle. Not a complaint — an observation
  for the next audit.

## What was done about it (commit `ff47c0e`, TODO 6k)

The one finding that is **not** noise is the queue card's own write rate. `watchControls()` runs
once a second from the clock poll and re-asserted every attribute on every tick; the card now
writes only a change (`setIfChanged`, `setFlag` for the boolean properties, titles/glyphs/seeks
compared first). `tests/idle-writes.test.cjs` pins a **simulated idle second at exactly zero
writes**, and a real state change still lands. The probe's `by kind` counts (`@title 121,
@aria-label 98, @hidden 85, @disabled 60` per row) are the numbers to compare the next run
against — that is the regression check, not a benchmark.

Nothing else here justifies a change: `video off`'s content-process count is the interesting
remaining observation (the video feature holds two content processes while idle), and it belongs
in a video audit with its own measurement, not in a guess.

**Where that observation stands now (A6, 2026-12-02).** Still an observation, and now a falsifiable
one. The code facts that decide what a measurement would show are pinned by
`tests/video-receiver-processes.test.cjs`: the module creates **one** receiver `<browser>`
(`ZentralVideoRendering.js:298`, class `zentral-video-preview-player`), disposes it with
`browser.remove()` (`:197-216`), and `suspendHiddenReceiver()` disposes it when the preference
`video_preview.suspend_hidden_preview` is on (default on). So a hidden card that still owns a
process is a **disposal-path bug**, not a second element nobody knew about — and a user who turns
that preference off is choosing the process.

`tools/console/video-receiver-processes.js` is the paste that settles it: it walks every `<browser>`
in the window, asks each frame loader for its process (`remoteTabId`), and names which of them is a
receiver, plus what the module thinks it holds. Read-only, no timer, no write. Run it once with the
card open and once with it hidden; if `receiversInTree` is 0 while hidden and the process count did
not fall, the two extra processes belong to something else and this observation closes.

## How to re-run

The probe is pasted into the Browser Console, not stored in the tree (it is the owner's tool).
Keep the shape: same 12 s rows, same three passes, same "one feature suspended at a time"
mode, so a later table is comparable with this one.
