# Video acceptance: test boundaries, not just the happy path

Use `tools/console/live-check.js` for the state report and `tools/console/video-ab.js` for the separate cost comparison. The automated suite exercises transitions with fake browser objects. It does not run Sine, the real Tab Groups mod, a decoder, or uBlock Origin.

| Setup | Action | Failure to look for |
|---|---|---|
| Standalone Video only, Firefox and Zentral grouping off | Start with external Tab Groups absent, enable 1.6, switch spaces, fold/unfold a renamed YouTube section; disable and re-enable Video | Duplicate, missing or orphan play button; action on another section; collapse, clear or drag fired by clicking Play. No enumeration of unrelated tabs. |
| Video + standalone Notes (try both load orders) | Play a Notes VOD, change note, start the same item in Video, unload, then disable either module | Two audible players, lost progress, stale menu acting on an unloaded module, or stopping the other module's player. |
| An existing queue, including an unloaded queue | Temporarily hide the sidebar or switch windows; try another playlist | A rejected start must not destroy the existing list or leave an invisible queue blocking the next attempt. |
| Any queue, including the active item | Enter **Playlist → Reorder playlist**, select the active entry and another entry, then move them before and after; finish with **Done reordering** and let a VOD end | Active player reloads, source group/note tabs change, a watched mark follows the wrong item, the end callback advances to a stale successor, or the controls remain in edit mode after Done. |
| Game Mode, two normal windows | Start a VOD; enter then immediately leave Game Mode. Repeat while navigating the original tab or manually seeking it. | Wrong window or tab paused, paused original plus no player, original slept after a user seek. Keep-host and selected-tab protections must still win. |
| Playing VOD, then live channel | Drag the sidebar grip rapidly; cancel; animate the sidebar width; enlarge and drag; repeat using Tab | Geometry jumping after release, extra captures throughout the animation, controls clipped, seek controls on non-seekable media, or focus lost. Record a Gecko profile if it stutters. |
| uBlock Origin enabled in the test profile | Check its logger for the embedded player document; compare the same video at the same quality in a normal tab | A quiet playback session alone cannot establish filtering. Do not interpret ads, autoplay refusal, a hidden player, or different resolutions as a resource saving. |

For failures record which modules are installed, their versions, whether the original tab was selected, and which item still played afterwards. Do not include personal tab URLs or the contents of notes.
