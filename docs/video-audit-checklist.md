# Video acceptance: test boundaries, not just the happy path

The legacy live test `tests/console/live-video-test.js` previously could replace a poster queue; poster and late-open checks are fake-tested only. It can still clear the remembered queue preference, even when no queue is visible. Its cleanup cannot restore that data. Do not run it in a profile with queue data to keep; use only a disposable Zen profile if testing it. It can start audio and network playback. `tools/console/live-check.js` remains the whole-pack state report; `tools/console/video-ab.js` is a separate full-site versus embedded cost comparison and opens temporary tabs. The automated suite exercises transitions with fake browser objects, not Sine, Tab Groups, a decoder or uBlock Origin.

The failure label is part of the acceptance: type `zent` in the Browser Console's filter box and the run's deliberate `filter probe` line must still be visible. A failure that only appears with the filter cleared is a failure that a user filtering by `zent` would never see.

| Setup | Action | Failure to look for |
|---|---|---|
| Standalone Video only, Firefox and Zentral grouping off | Start with external Tab Groups absent, enable 1.6, switch spaces, fold/unfold a renamed YouTube section; disable and re-enable Video | Duplicate, missing or orphan play button; action on another section; collapse, clear or drag fired by clicking Play. No enumeration of unrelated tabs. |
| Video + standalone Notes (try both load orders) | Play a Notes VOD, change note, start the same item in Video, unload, then disable either module | Two audible players, lost progress, stale menu acting on an unloaded module, or stopping the other module's player. |
| An existing queue, including an unloaded queue | Temporarily hide the sidebar or switch windows; try another playlist | A rejected start must not destroy the existing list or leave an invisible queue blocking the next attempt. |
| Any queue, including the active item | Enter **Playlist → Reorder playlist**, select the active entry and another entry, then move them before and after; finish with **Done reordering** and let a VOD end | Active player reloads, source group/note tabs change, a watched mark follows the wrong item, the end callback advances to a stale successor, or the controls remain in edit mode after Done. |
| Game Mode, two normal windows | Start a VOD; enter then immediately leave Game Mode. Repeat while navigating the original tab or manually seeking it. | Wrong window or tab paused, paused original plus no player, original slept after a user seek. Keep-host and selected-tab protections must still win. |
| A live queue | Open the **≡** button on the enlarged Video card; jump, reorder, mark and shuffle from that panel (icon buttons, hover titles); press **⛶**, then the same icon (now ⇤) to return; press Escape with the panel open | A second player or a second list, a jump that reloads the untouched entry, the active entry losing its player or position on a move, the panel surviving the card's return, or the big queue card staying enlarged after the queue closes. |
| A playing queue VOD with the sidebar open, then hidden | Record the clock; play → ⛶ → ⇤ and check the same playback time continues advancing (allow elapsed time). Repeat with the sidebar hidden, if supported. | A restart, frozen/blank picture, second audible player, stale Big attributes, or a refusal presented as a successful move. A refusal must leave the playing card where it was. Fake move tests do not prove Gecko survival; record the live result. |
| Playing VOD, then live channel | Drag the sidebar grip rapidly; cancel; animate the sidebar width; enlarge and drag; repeat using Tab | Geometry jumping after release, extra captures throughout the animation, controls clipped, seek controls on non-seekable media, or focus lost. Record a Gecko profile if it stutters. |
| uBlock Origin enabled in the test profile | Check its logger for the embedded player document; compare the same video at the same quality in a normal tab | A quiet playback session alone cannot establish filtering. Do not interpret ads, autoplay refusal, a hidden player, or different resolutions as a resource saving. |

For failures record which modules are installed, their versions, whether the original tab was selected, and which item still played afterwards. Do not include personal tab URLs or the contents of notes.


---

# Video stress paste: current partial implementation

`tools/console/video-stress.js` is a **partial** Browser Console tool, not the full stress suite. Its only scenarios are
feature-detected, no-network parser checks. Many real installations do not expose the test seams, so named `SKIP` results
are expected. The planned queue, playback, lifecycle and idle-matrix scenarios are not implemented. There is no live Zen
result for this tool yet. The existing `tests/console/live-video-test.js` quick check and `tools/console/video-ab.js`
full-site versus embed comparison remain separate tools; neither is replaced by this paste.

## Run and abort

Open Zen's Browser Console with **Ctrl+Shift+J**, paste the whole `tools/console/video-stress.js` file, and press Enter.
The current `quick` mode is an early implementation, not yet the planned two-minute full-feature run. It gives a three-second
countdown and up to 25 seconds for the first interaction, then takes process samples and runs its available parser checks.
The watchdog requests a hard stop at **15 minutes**, with bounded cleanup afterward; a blocked JS thread or a
non-cooperative asynchronous task cannot be forcibly cancelled. Abort at any time by entering:

```js
window.__zentralStressAbort = true
```

1. When prompted, select a normal tab playing a video and leave it focused. Detection uses its sound flag or the Video
   module's latest matching unpaused scan, not a verified real-time playback clock. If not detected, dependent scenarios
   skip; the current parser checks do not need the tab.
2. When `HANDS OFF` appears, do not use the mouse or keyboard until `DONE, you can use Zen again`. Abort remains
   available using the flag above. A second paste during a run is refused.

The current snippet does not open or navigate tabs and does not write preferences. It temporarily wraps timers in the
selected browser window and observes the Video/queue cards when present; cleanup disconnects observers and restores its
own wrappers without clearing anyone else's timers. A later replacement wrapper is not overwritten. The tool does not
start or close the owner's queue. These are current implementation boundaries, not a promise about future scenarios.

## Read and share the result

The tool attempts to copy the report directly to the clipboard and always prints it in bounded chunks, including if copying fails. It starts with versions,
mode, seed and configured thresholds; `INCOMPLETE` on the first line means abort, watchdog or runner error. The scenario
table gives pass, fail or `SKIP` and a reason code. `TOP PROBLEMS` contains up to five ranked entries; the bounded
problems table contains the remaining entries when space permits. `STRESS RESULT` gives totals and `ZSTRESS_JSON` provides
a machine-readable summary. A `truncated` marker means details were omitted. The seed and limits do not imply that a
threshold was actually measured.

Process values are for the whole process tree, grouped by process type: RSS is in bytes, CPU time in nanoseconds and
CPU percent uses elapsed-time counter deltas. A changed process identity, missing counter or too-short scenario can leave
values unavailable. After-sample GC is attempted, not guaranteed. Card mutation figures count observed attribute or text
records, with rates per minute. Timer counts are **whole-window** counts created since the wrappers were installed: they
include unrelated features and omit pre-existing timers. There is **no queue-timer verdict** from those raw counts.
Console error attribution is limited to the full runtime root, and rejection events are observed only in browser windows
present when the listener is installed; standalone and cross-process coverage are not established.

The report is designed to contain counts, timings and reason codes, not page URLs, titles, profile names or paths.
Review the report before sharing it and omit any private information if present. Send the complete report, including its final
`ZSTRESS_JSON` line and any truncation or `INCOMPLETE` marker. Fake tests cover the tool's contracts, but no live Zen
playback, stress, or performance result is proved by them.
