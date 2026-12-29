# Sidebar video preview

Start at `ZentralVideoPreview.uc.js`. The entrypoint owns state and passes live contracts. Controllers own distinct discovery, transport, rendering, UI, scheduling, captions, settings and diagnostic responsibilities. content/ runs in browser documents; chrome controllers run in the browser window.

## Sharing this area for a review

Send this folder for a change confined to its behavior. Include the specific outside collaborator below only if the issue crosses that interface. Each source header explains its callers, contracts and cleanup. Folder ownership does not make every internal controller optional or independently installable.

| File                                     | Responsibility                                                                                                                                                        |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ZentralVideoPreview.css`                | Video card/receiver/controls/captions/sidebar sizing and display states.                                                                                              |
| `ZentralVideoPreview.uc.js`              | Owns per-window video preferences/state, live controller contracts, content helper strings/identity, event binding, preference transitions and final preview cleanup. |
| `content/ZentralVideoActor.sys.mjs`      | Versioned Gecko window actor classes and content-side media/renderer implementation with document leases, identity checks and receiver teardown.                      |
| `content/ZentralVideoBasicFrame.js`      | Simpler frame-message fallback for source discovery, playback controls and caption watching without the full renderer helper.                                         |
| `content/ZentralVideoFrame.js`           | Content frame-message implementation for discovery/control/captions and authorized sidebar renderer operations with leases and resource cleanup.                      |
| `controllers/ZentralVideoCaptions.js`    | Optional subtitle watch/event refresh with recovery polling and direct/actor/frame caption extraction.                                                                |
| `controllers/ZentralVideoDiagnostics.js` | Optional developer experiment controls, source/receiver motion sampling and combined preview-method diagnostic tests.                                                 |
| `controllers/ZentralVideoDiscovery.js`   | Enumerates direct/frame/actor media sources, filters duplicates, preserves source identity and enforces source visibility policy.                                     |
| `controllers/ZentralVideoRendering.js`   | Owns receiver creation, live preview/still capture, fallback canvas ownership, render health/probing and source presentation refresh.                                 |
| `controllers/ZentralVideoScheduling.js`  | Coordinates scan/paint scheduling, native compact-tabbar visibility, compact pause/resume and start/stop of preview work.                                             |
| `controllers/ZentralVideoSettings.js`    | Optional video categories, preference controls and availability-aware settings hooks.                                                                                 |
| `controllers/ZentralVideoSidebar.js`     | Creates video card, source selector/buttons, seek/progress synchronization and compact/pinned/hidden UI state.                                                        |
| `controllers/ZentralVideoTransport.js`   | Registers the versioned actor, creates/releases frame bridges and bounds parent/content/player requests.                                                              |
| `settings.json`                          | Settings schema and category/section metadata owned by video.                                                                                                         |

## Outside collaborators

- `loader/Zentral.uc.js`
- `loader/ZentralCatalog.js`
- `loader/ZentralRuntime.js`
- `extension/settings/controllers/ZentralSettingsShell.js (optional settings UI)`

Full installation uses root `theme.json` and `preferences.json`, plus `loader/`; Sine loads `loader/Zentral.uc.js`; a stale main registration can forward through `JS/Zentral.uc.js`. Per-feature settings.json is metadata, not an activation script.

## Install as a standalone Sine feature

In Sine, add this folder as a mod using:

`https://github.com/bgalazka186/Zentral-Sine-extended/tree/main/additional/video`

Enable `sine.allow-unsafe-js` and restart Zen after the first install. Sine pulls later updates from this folder and exposes the feature's settings in Sine preferences. When the full pack is also installed, Zentral Extended owns the feature and the standalone copy stays inactive.

## Host tab in the standalone package
The queue's YouTube player lives in a hidden tab, so uBlock Origin and SponsorBlock work in it. The package carries the
full pack's Add-on Hosts bridge (pasted in by the builder from `extension/panels/browsers`). "Real Tab IDs" off, or the
queue's host-tab setting off, gives the plain player.

## Actor loading and failure recovery

The actor resource alias resolves the installed Sine chrome path to its file or JAR location before registration. A separate resolved actor identity avoids reusing an older failed module cache. Registration failures remain visible in video diagnostics.

**OW-113:** the preview publishes `window.__zentralVideoSourceTab` as a live, read-only getter over its own `current` source state (also available as `ZentralVideoPreview.sourceTab()`). It returns the ordinary tab behind the selected video source, or `null` for no source, a panel-only source or a stale tab, and is deleted on `destroy()`. Boost reads it before unloading anything, so a paused/muted source does not blank the sidebar preview.

Definite actor query failures stop automatic actor discovery for that document. Navigation creates a fresh document and allows another attempt; explicitly running video diagnostics also retries. Timeouts and document-destruction cancellations do not disable the actor. This recovery adds no polling or retry timers. Requests from an obsolete scan or navigated document cannot publish sources or overwrite discovery diagnostics.

Temporary enlarged preview is owned by `controllers/ZentralVideoEnlarge.js`; see that folder's README for UI actions, compact-sidebar behavior and capability fallback. No separate stream, Apps dependency or OS Picture-in-Picture window is created.

### Watch queue

The Playlist header estimates known total and remaining time. Durations are learned from the player as items play,
without a network lookup; `partial (? N)` means N entries have no known duration. Live or ad observations are not used.
Provider ad and navigation detection may miss changes, so these estimates are not guaranteed to identify every item.
The ◷ control under More copies a YouTube or Twitch VOD link at the last observed playback time. The short YouTube
link form is on by default and can be changed in Video settings. Live streams, ads, unread clocks and detected player
divergence are refused; provider detection is best-effort. Copying never changes playback.
An optional, default-off Video setting sends a system notification containing the new item title when a hidden or
minimized queue changes items. The platform receives a stable alert name to replace the previous notification; actual
replacement depends on the platform notification service.
YouTube queue captions are off by default. Video settings can request captions or request them in Zentral’s language
(English or Polish); the selection applies the next time the player opens. Caption availability and actual language
depend on YouTube. Twitch playback is unchanged.
The ‹ and › controls under More change playback speed in 0.25 steps between 0.5× and 2×. The chosen rate follows
the queue and a non-1× rate appears in the header. A–B under More marks the loop start, then the end, then clears
it; the existing queue clock performs the rewind with approximately one-second precision during normal playback. A
loop clears when the player changes or unloads. A seek already sent may still finish after the loop is cleared. Ads
and live streams are not looped; provider behavior can vary.

Use **▶ Play YouTube group** on the external Tab Groups YouTube section header, or **Play embeds in Video** in a note's More menu. Only the current entry gets a player. Previous/Next replace it; Unload keeps the queue; Close queue releases both. Entering Game Mode does not clear the queue or stop its player. A plain Notes poster is single-item playback, not autoplay through a note.

**Which group?** [Tab Groups 1.6.0 by oom333](https://github.com/oom333/zen-tab-groups/tree/v1.6.0) owns the header and collects the normal tabs. Standalone Video adds only the play button. On click it reads the marked tabs in that section, in displayed order, including folded members and saved URLs of sleeping tabs. It never moves or closes the originals. With a running queue the button appends the group without restarting the player; a foreign player that cannot be released may still block the action. Firefox native groups, Zentral Tab Groups and unrelated tabs are not sources for this action. If the external mod is absent, there is no group button; the rest of Video still works without Groups or Notes. Seek targets stay invisible until individually hovered or keyboard-focused. The managed player uses the provider embed in Zen; Zentral does not install an ad blocker or verify uBlock Origin’s filtering.

**If embeds stop working, the referrer is the first thing to try.** A YouTube embed is loaded with a referrer of
`https://io.github.bgalazka186.zentral/` — a name this project made up, because the embed needs *some* origin and that
one worked. Two consequences worth knowing: every load tells YouTube that this is a Zentral user, and if YouTube ever
validates that domain against the embedding page the embed is refused with the error-153 family instead of playing.
Settings → Video → **Referrer sent to YouTube for an embed** changes it (an empty value means none), and Twitch is
never given a referrer at all. Nothing else about the request changes.

**Drop a tab or a link on the Video card.** The card is always in the sidebar, so it is always a drop target — no queue
needed, no playlist panel to open. A tab dragged from the tab bar or a link dragged from a page is parsed by the same
reader the playlist rows use, so nothing the rows accept is refused here. With no queue it starts one and plays; with a
queue it appends and keeps what is playing. Nothing playable means the card does not claim the drop at all, and the
browser handles the drag as it normally would. The strip that says "Drop to add to the playlist" exists only while a
drag is over the card (one attribute, no timer, no observer, no animation).

**Missing a playing video?** Click **Find videos now** on the empty Video card, or open **Video controls → Find videos now** if another source is already listed. This checks loaded tabs and panel players once, bypassing cached “no video” results. It leaves sleeping tabs, your pinned source, playlist and automatic scan interval alone.

**Picture controls.** Click the centre to play or pause; the speaker button mutes without pausing. Double-click the centre, or choose **Video controls → Enlarge**, for the large preview. On a VOD the left and right edges skip ten seconds. Indefinite-duration streams show **LIVE** rather than a seek bar.

**The queue card (one slot, one player).** The card opens on a **poster** — the entry title, the position and one ▶ — and
nothing is loaded until that click. The click opens the window's single managed player in the same slot; no second
player, no second list. Under the slot is one row of small icon buttons whose whole explanation is the hover `title`:
previous, play/pause, next, close, sleep the original tab, switch the player surface, audio-only and the big view. The
seek bar is fed by one clock read from the embed's own content actor (a `State` query, not a frame script) and writes
back through it, so the bar, the hover-only ‹ › edge arrows, Space and the arrow keys all move that one clock. That
read is the only timer here: one read at a time, once a second while playing, every 2.5 s while paused and every 5 s
while the window is in the background, cancelled when the card closes. **Audio only** hides the picture and keeps the
sound and the lease.

**Volume and speed belong to the queue, not to the entry.** Every entry is a fresh embed that starts at the provider's
default, so the card keeps one queue-level session (`volume`, `muted`, `rate`) and carries it: the first answer of a queue
seeds it, a change made on any entry updates it through that entry's own reply, and every later entry has it written into
its player right after its first media report — once per player, through the actor's absolute `setVolume`/`setRate`, not
by replaying relative steps. Two details the tests forced: an entry's *opening* answer is the provider default and is never
learned, and an answer that was already in flight when the card wrote is spent rather than believed (the actor stamps its
own last action, `selfActionAt`, so the card can tell which read describes the player after the write). A muted element
keeps the volume the owner chose — the provider writes `0` into it — so one muted item cannot silently mute the rest of
the queue. Closing the queue ends the session; the next queue seeds itself.

**When the embed refuses to play.** If the player never reports a video, or reports one whose clock never moves, the
card says so under the slot and offers ↻ **Try again** on the same entry and ↗ **Open the full site** in a new tab. The
second opens the page the entry came from — the queue, its position and its lease are untouched, so the fallback never
costs the list.

The card also says **why**, when the embed tells it: the actor reads the player's own error box and reports one of
`unavailable · age · embedding-disabled · private · region` (or `unknown` when it cannot place the text, which reads as the
plain "Player did not start" it always was). Only that word crosses the boundary — the embed's sentences are the
provider's copy, in the provider's language, and every sentence the owner reads is ours and translated. The reason that
matters for the queue: `unavailable`, `private` and `embedding-disabled` are the provider's final answer for that address,
so an entry with one of those is skipped as soon as the skip pref is on instead of waiting out the delay written for a slow
start. A `region` or `age` lock keeps its own sentence and still waits — the first depends on where the owner is, and the
second is the one case ↗ **Open the full site** actually solves.
**YouTube's own controls are the default surface** (`controls=1&modestbranding=1&rel=0&iv_load_policy=3`; `disablekb` is not
sent, because the keyboard belongs to a surface that has something to focus). The reason is SponsorBlock: in an `/embed/`
page it only starts once it finds the player's title link, and `controls=0` removes that link, so the extension never asked
for the segments of an embed video (measured on the owner's profile: no title link, no lookup, while a normal tab asked at
once). The same switch gives the full player options (quality, speed, captions, the SponsorBlock settings icon). The
gear icon (▣ while on) is the opt-out: it re-opens the same slot with the bare picture (`controls=0&…&disablekb=1`), where
SponsorBlock cannot work, and switching back enlarges the card first so the gear menu and "next video" are usable. At
sidebar width YouTube's header and share overlays can cover part of the picture; the big view is where the full player is
comfortable. Clicking YouTube's own Next is never obeyed silently: a one-line notice appears with **Back to queue item** (↺).
The card is bounded — the playlist list scrolls inside it — and the playlist disclosure is the only place a word is
unavoidable.

**The queue's YouTube embed lives in a real, hidden tab** (Settings → Video → *Host the embedded YouTube player in a hidden tab*,
on by default, applies to the next video). Why: browser add-ons only work for a page that has a tab id. Measured on the owner's
profile, the very same embed (same URL, same referrer) got SponsorBlock's script, its segment lookup and its skip when it was loaded
in a tab, and none of that as a bare chrome `<browser>`; an ad blocker also ignores requests that belong to no tab. The tab is
taken from the Add-on Host bridge (`window.ZentralAddonHosts`, extension/panels/browsers) and sits in the same collapsed
`Zentral Add-on Hosts` folder web panels use, with the same Ctrl+Tab and selection guards; nothing opens a panel for it. There is
**at most one**: it is created for the first video, **reused by every later video** (a new video is a navigation of the same
browser, which is cheaper and steadier than a new tab each time), and when the player is released the page is replaced by
`about:blank` (so the media stops) and the browser goes back into its tab. If no player is opened again for a minute the tab is
closed, so an idle queue costs one timer for a minute and then nothing. It is fallback-first: with the setting off, without the
full Zentral pack (the standalone video mod has no bridge), if the bridge returns nothing or throws, or if the tab is closed
behind the player's back, the player is the bare browser it always was. What it costs: changing video is **one navigation and no DOM move** (a release only notes the browser as pending and parks it in a
microtask, so the open that follows in the same breath adopts it; parking is a blank page plus moving the browser back into its
tab, and happens only when no player follows), each navigation **replaces** the tab's history entry so the host tab never grows a
history, the tab is switched active/inactive only when it is lent/parked (every write compare-first), and the only timer is the
one-minute idle timer, which exists only while the tab is parked. Nothing polls. **What it is doing is visible:** `diagnostics().tabHost` reports `state` (none, hosted, releasing, parked, closed, bare), the
`reason` of the last fallback (setting-off, no-bridge, bridge-refused, acquire-failed, no-mover, dead-browser, park-failed, idle) and
whether the setting, the bridge and the idle timer are on; and when the player fell back to a bare browser for any reason that is not your
own setting, the card says so once per queue session in its notice line ("Add-ons such as SponsorBlock and the ad blocker are not active for
this video"). **Because one browser now serves the whole queue**, two things the fresh bare browser never needed are handled: (1) the page of the video
that was just left is remembered as *stale* and read as "no media yet" until the browser shows a different document, so the old
finished video can neither end the new entry (at "play next after" 0 the queue used to race to the last item) nor fill the new
entry's first autoplay read (autoplay looked broken); (2) a lent browser re-applies its activity whenever a process switch gives
it a new frame loader (an inactive one plays with sound and a black picture). Only the queue's YouTube embed is hosted (not Twitch, not
the Notes player). A page in a tab does not need `controls=1` for SponsorBlock to work; that default stays so the YouTube controls
are available.

**Which YouTube host the player loads from** is a setting (Settings → Video → *YouTube host for the embedded player*):
`youtube-nocookie.com` (default, the privacy-enhanced embed) or `youtube.com` (the normal YouTube embed). The host is read at
the moment a video's player URL is built, so a change applies to the **next video loaded** and nothing is reloaded or observed.
Only the player URL changes: the queue's entries, ids, saved queue and resume positions are the same on both hosts, and the
managed player's allow-list takes exactly the same keys and values on both (an exact `/embed/<11-character id>` and nothing
else: not a page URL, not the bare host, not a look-alike). One thing is deliberately **not** extended to the second host:
the autoplay permission the mod grants is stored per origin and kept, so for `www.youtube.com` it would apply to every normal
YouTube page. With the `youtube.com` host the first start can therefore land on YouTube's own play button (the queue's Play
button and the natural next video use the same click path as before); allow autoplay for youtube.com in Zen's site settings, or switch on *Also allow sound autoplay on youtube.com* (default off): it grants
the same permission the mod grants for the nocookie host, through the same record of what the mod added (so switching it off takes back
exactly that and never an allow or block you set yourself), and its label says plainly that it affects every normal YouTube page.

**Watch queue in the big video UI.** The large preview carries an **≡** button in its bottom bar. It opens one panel over
the video with the same queue: the position, the item list, and icon buttons with hover titles for Previous/Play/Next,
reorder (↕, ↑, ↓), mark watched (✓), Shuffle upcoming (⇄), the big queue view (⛶) and close (✕). Nothing there creates a
second player: the panel calls the same queue handlers the sidebar card uses, so moving the active entry keeps its player
and position, and picking an item in reorder mode never starts playback. The big view enlarges the queue card itself; the
same ⛶ icon then returns to the sidebar (⇤), so the action never appears twice. The queue's player and lease are untouched
by the resize. A live queue card moves in both directions only through an atomic `moveBefore`; if that move is unavailable
or fails, the move is refused and the card stays where it was rather than destructively reinserting its player. A
browser-free poster can use ordinary insertion. The proposed `surfaceOwner` state was not implemented: AUD-03's clone
path was found unreachable, so do not infer a new ownership flag from these controls. These move decisions are proven by
fake tests only; survival in Gecko still needs a live check. **Fullscreen for the big view:** the ⛶ beside − / Fit / + (or `f` while the card has focus or the pointer is
over its picture) fills the window with the same card; Escape leaves fullscreen first and the big view second, and leaving
the big view always leaves fullscreen. It goes through the preview's own fullscreen path rather than a second one, and it
sets `window.fullScreen` only when it was not already fullscreen for something else, so it never takes that away. Nothing
in the switch runs on a clock — no interval, no frame loop, no zoom change — because a per-frame transform on the card
would re-composite the embedded `<browser>`. With an audio-only item the button says so instead of opening a black window.
Escape closes the panel first and only then the enlarged card. When the preview has no source to enlarge,
the ≡ button opens the big queue view instead, so the controls are always reachable. Every queue failure (`unreadable
item URL`, `item is not a plain https video page`, `no supported player for this page`, `player could not open the entry`,
`playlist view unavailable`) is logged once as `[Zentral video] watch queue · …`, so the `zent` console filter shows it.

**What the card says about the current entry.** One state, three answers, and the sentence plus the buttons both come
from it: **playing** (or nothing decided yet); **waiting for a click** when the embed loaded but its autoplay was blocked
— that is not a failure, the ▶ is highlighted and the card says “Press play to start this video”; and **this video cannot
play here** when the embed has no video element at all (unavailable, region or age blocked, embedding refused), which
offers Retry and opening the original site. A stream with no duration is **live**; with
`video_preview.live_max_minutes` above 0 (default 0, wait forever) a stream that never starts becomes
**this stream did not start in time**, logged once, so one dead channel cannot hold the queue forever. `state()` reports
the same word (`entryState`), so a paste says what the card showed instead of re-deriving it.

**A dead entry does not hold the queue (only if you ask).** With `video_preview.skip_failed_after` set to 5, 10 or 20
seconds (default **Never**), an entry in either failure state is skipped **once**, after that delay, and the queue moves
to the next item through the same path the end of a video uses. The skipped row shows **⚠** and is explicitly *not* marked
watched — it never played, so recording it as seen would be a lie. At the end of the list the queue is not closed behind
you: the row keeps its ⚠ and the card states the reason. **↻** retries the current entry and clears both its ⚠ and its
failure clock, so a transient refusal can be retried without rebuilding the queue. While a queue runs, one truncated line
under the controls names what comes next (**⏭ title**), next to the `2 / 7` position; on the last item the line is
absent rather than empty.

**Partial stress paste.** `tools/console/video-stress.js` currently runs feature-detected parser checks and limited
sensors, not the planned full stress suite. Its steps, abort command, limits and privacy guidance are in
[`docs/video-audit-checklist.md`](../../docs/video-audit-checklist.md). The separate `tests/console/live-video-test.js` and
`tools/console/video-ab.js` remain available; a fake test is not a Zen playback result.

**Legacy live test safety (Ctrl+Shift+J).** The legacy live test `tests/console/live-video-test.js` previously could replace an open poster queue; poster and late-open checks are fake-tested only. It can still clear the remembered queue preference even when no queue is visible; cleanup cannot restore it. Do not run it in a profile containing queue data to keep. Use only a disposable Zen profile if testing it; it may start audio and network playback. Its checks and performance row are not a full Zen acceptance result. `tools/console/live-check.js` is the separate whole-pack state report, and `tools/console/video-ab.js` opens temporary tabs for a full-site versus embed comparison; keep inconclusive results inconclusive.

**Two Browser Console pastes (Ctrl+Shift+J).** Open Video, expand its tools, and paste `tools/console/live-check.js` for the control, window and runtime report. Save the copied report before the next paste. Then close any active queue and stop other playback. Open the DEMO note **Watch queue demo** in Read or Split for the optional handoff check. Paste `tools/console/video-ab.js` and leave Zen in the foreground for about three minutes. It opens temporary YouTube tabs, compares full-site and embedded playback in both orders, then unloads. Keep an inconclusive result: paused, blocked or different-quality samples are not evidence of savings. Neither report proves audible playback.

**The bar, and the ⋯ group.** The row under the picture keeps what is pressed *while watching* — ⏮ ▶ ⏭, the marks, big
view, audio — because hiding a control someone reaches for mid-video trades clutter for hunting. The rarely-pressed
ones live in a second group that is **collapsed until ⋯** is pressed: the YouTube chrome toggle (⚙), repeat (⟲), and
the two copy formats (⧉ / ⛓). It opens on its own line without moving the picture, and every new queue starts closed.

**Shift-resize keeps 16:9 (big queue window).** Hold **Shift** while dragging any edge or corner of the big window and the
size follows the picture instead of the pointer: the window is the 16:9 picture plus only the UI it really reserves — the
frame, and the controls row while it is not auto-hiding (nothing extra in the default auto-hiding mode). A side edge sets the
width, a top or bottom edge sets the height, a corner follows the width, and the edge you are not dragging stays where it was.
The height is found by asking the same picture-sizing function the window uses, so an open chat or a side arrangement is
honoured and the picture never has letterbox bars at the locked size. It never exceeds the room the free resize has, and
releasing Shift mid-drag returns to the free resize. Nothing runs on a clock and nothing runs per mouse event: the pointer
handler only notes that Shift is held, and the lock is worked out once per animation frame (about 6 picture-size evaluations
for a side edge and 20–35 for a top or bottom edge in the usual arrangement, measured at roughly 20 and 50–120 µs; an open
side chat costs more, up to about 100).

**Shuffle mode (⇄ under ⋯).** A toggle, and the icon is the state. **On** shuffles the upcoming entries and remembers the
order the list had; **off** puts the whole list back in that order, with the playing entry still playing and every ✓ mark
on its own entry. Entries added while it is on come last when it is switched off, and entries removed stay removed. A hand
move (↑ ↓, a drag, play next, a drop), closing the queue or starting a new one ends the mode and keeps the order as it is,
so a new queue always starts with it off. The one-shot **Shuffle upcoming** under the playlist is separate: it re-rolls the
order (and keeps the mode if it was on) and keeps its 30-second **Undo order**.

**Add from the clipboard.** **＋** reads the clipboard *on the press* (it never watches it), pulls every `http(s)` link out
of the text — trailing punctuation and surrounding prose left behind, duplicates collapsed — and asks the queue's own
`explainEntry` whether each one is playable, so there is no second allow-list to drift. What survives goes in through
`watchQueue.add`, which means the ceiling, the duplicate rule and its own notice still apply. The notice reports how many
were added and how many were skipped, and names the first refusal's host: pasting the wrong thing has to be obvious. A
refused clipboard read says so; it is never reported as "nothing to paste".

**Play next.** **⤒** on a row moves that entry to sit immediately after the one playing, without starting it — the one
queue edit that is about the next few minutes rather than the order of the whole list. The playing entry is tracked by
identity, not by number, so an entry that comes from *above* the player crosses it without dragging the player onto a
different video. The row that is already playing, or already next, has no ⤒: a button that would change nothing is a
button that lies.

**Remove one entry.** Every row in the open list carries its own **✕**, and the removal happens at once — a list that
only shrinks five seconds later feels broken. For five seconds the notice offers **↶**, which puts the entry back at the
exact place it came from, mark included. Only one removal is ever undoable: a second removal replaces the offer rather than
stacking two undos over one array. Removing an entry **above** the playing one moves the playing index with it, so the same
entry keeps playing. Removing the playing entry **stops its player** and the next entry appears as a poster — a delete is
never a play. Removing the last remaining entry leaves an empty queue with no phantom index.

**Remembering the queue (default on).** With `video_preview.queue_remember` on, the queue survives a restart as
POSTERS: the addresses, titles and ✓/⚠ marks in order, plus the current item index, with nothing playing. The saved list
is capped at 200 entries; it stores never a watch position or resume time. It writes only when the list or current item
changes, not on each idle poll. Closing the queue forgets it: this is the queue in progress, not a history of every video.

The managed player's separate resume positions are session-only and capped at 256 per window; older points are evicted.
The Notes resume helper separately bounds its cleaned table to 200 note/video entries, but its storage integration is not
established by this section. A provider or another feature may also keep its own history; these limits do not measure or
limit that data. Saved queue addresses and titles remain private profile data.

**The keyboard.** When the card has focus (or the pointer is on its picture): **Space** plays/pauses, **← →** seek ten
seconds, **↑ ↓** move a selection that is separate from playback, **Enter** plays what is selected, **Delete** removes it,
**N** / **P** step the queue. The arrows are the point: a key that only moves a highlight must never start a video, and the
selection is not the playing entry, so reorder-by-keyboard is possible. A clamped edge (first row, ↑) claims nothing and
lets the key through; a key the card does not use is never swallowed, and a focused text field keeps every key it gets.

**Finding a title.** Above twelve entries the list opens a filter field. It matches anywhere in the title, ignoring case,
and **folds the accents** — "zazolc" finds "Zażółć", because a Polish title typed without diacritics is what a phone
keyboard produces. It is a view like the hide-watched toggle, and the two compose: the queue itself is never reordered,
never renumbered, and nothing starts or stops playing because of what you typed. Escape clears the field rather than
closing the queue.

**Bulk marks.** **✗** clears every ✓ in one press (it hides itself when there is nothing marked, and it says how many it
cleared). **◎ / ◉** is a view filter: on, it hides the rows that carry a ✓ — but never the entry that is playing — and
its title says how many it is hiding. The filter never renumbers, reorders or drops entries: it hides rows, so `4.` stays
`4.` and every action still refers to the entry it names.

**Copy the queue.** Two small icons: **⧉** copies the queue as Markdown (`1. [title](url)`, brackets in a title escaped),
**⛓** copies bare URLs, one per line, for whatever only accepts links. Both copy the whole queue as it stands —
duplicates included, order as shown — and neither touches playback or the network. A title with no URL is a line without
a link in Markdown and is absent from the URL list, which says how many entries it copied.

**Sleep timer.** ☾ cycles **off → after this item → 15 → 30 → 60 min**, and it is a one-shot timeout, never an interval:
each value cancels the one before it, so two timers can never race, and closing the queue cancels whatever was armed.
"After this item" is checked by the end-of-video path before it advances — the queue stops there instead of rolling on.
Minutes are minutes; the deadline is not reset by a new entry.

**Repeat.** One icon cycles **⟲ off → ⟲∞ repeat the queue → ⟲¹ repeat this item**, and the mode is what the end of a
video does next: with the queue repeating, the end wraps to the first item; with one item repeating, the same entry
replays and is not counted as watched again; off, the queue ends where it ends. The mode belongs to the open queue and is
not written to disk.

**Queue history.** Before the saved queue loses an address (replaced, closed, rows removed, or written over by another
window), the old list is kept in `video_preview.queue_history`: up to 8 lists of two or more videos, newest first,
only while remembering is on. Bring one back with 🕘 under **⋯** on the queue card, from the idle card (below), or with
**Restore a saved queue** in the tab context menu. A restore opens posters, and the list it replaces goes into the
history too. Turning the video feature off keeps the saved queue.

**Restoring after a restart.** One attempt, after Zen reports the session and workspaces restored. If the card has
nowhere to go yet (a hidden compact sidebar), the second chance is an event, never a timer: the card appearing, the
sidebar coming back, or your own add. A window that sees a queue already open in another window does not open a copy.
If Zen never finishes restoring, nothing starts (a feature that starts early races the restore) and one console line
says so after a minute. Adding a video with a saved queue waiting restores it first and appends.

**The card without a queue.** With no video and no queue the card offers what needs none: a line
**▶ Resume last queue · N**, and behind **⋯**: add from the clipboard (📋, read on the press only), 🕘 history, find
videos, compact. With a video, the row keeps play, mute, ↪, ⇥, ⛶ and **⋯**; next source, open tab, auto height, framing,
picture, captions, pin and compact open as a second line. **⋯** looks pressed while a pin, a hidden picture or the
compact card is on. The enlarged view still shows every control in its one row.

**Writing the queue back to its note.** A queue started from a note (a note's More menu → Play) remembers which note
that was, and the Playlist panel then offers **Update the note this queue came from**. It replaces only the list block the
queue was read from — the numbered (or bulleted, or bare) lines it would read back — and leaves the note's title, prose,
other lists and fenced examples untouched. It refuses rather than guesses when the note has no such block or more than one,
and when the queue is empty. The edit goes through Notes' own save path, so its previous state is in the note's version
history like any other edit; there is no separate undo stack. A queue built from a site group has no origin note, so the
button does not appear at all.

**Drop a tab or a link into the list.** Drag a tab from the tab bar, or a link out of a page, onto a row in the Playlist
list: it becomes an entry **at that row** (past the last row appends). One drag can carry several links; they keep their
order. Addresses go through the same allow-list as a paste, so a duplicate is refused and named, and a page that cannot be
played here adds nothing and lets the drop fall through to the browser. This is separate from dragging a row: a row drag
has no payload and moves, a tab or link drag has a payload and inserts. Nothing starts playing.

**A player that stops answering says so.** The clock read used to swallow its failures, so a player that had gone silent
kept showing the last position it had told us — a stale time on a card that looked live. Five rejected reads in a row (one
flaky read is not news) and the card says "The player is not answering", with ↻ beside it. That ↻ reopens the same entry
**at the last second the card knows**, because "stopped answering" is not "did not start": the entry is fine, the
conversation is not. Any answer clears the count and the notice with it.

**One window plays.** Every window has its own player, so without arbitration two windows can run two queues at once —
the same audio twice, from two pictures. With `video_preview.single_window_playback` on (the default), starting a queue in
one window pauses the player in any other that is playing, **keeps its queue** and says so; the list is never cleared,
because "another window is playing" is not "forget what you were watching". The message that crosses windows carries one
number — the window's id — and nothing about what is playing. Turn the pref off for the old behaviour (two players, no
listener at all).

**Typing always wins.** The card listens for its keys in the capture phase, so it sees every keystroke in the browser
first. It gives every key back when the real target is a text field — including fields inside a shadow-rooted editor,
which are invisible to a check that only looks at `event.target` — and during an IME composition, so a Polish or Japanese
candidate window is never closed by an arrow key. A range slider is not typing: its arrows stay its own.

**Drag to reorder.** In the Playlist list, press a row's **name** and drag it up or down; the row under the pointer shows
where it will land. A drag moves one entry and never starts playback, and the playing entry keeps its player and its
position — moving it changes its slot, not what is playing. **↑ ↓** still work and do the same thing: a drag is their
shortcut, not a replacement, because a list you can only drag is a list you cannot use from the keyboard. A drop that
lands where the row already was is not a move. The **✕** and **⤒** buttons are presses, not the start of a drag.

**Queue volume.** The default-off **Enable queue volume icon and mouse wheel** setting enables the mute icon and wheel
volume changes on the card. Modified or horizontal gestures and scrolling over playlist/interactive controls stay with
the browser; the temporary percentage disappears on the next poll after a short delay. The existing queue session carries
accepted volume to later entries. These branches are proven by fake only: remote-picture wheel delivery, provider volume
and cross-item behavior still need a Zen check.

**Selected tabs.** When several tabs are selected, right-click a selected tab and choose **Add N selected tabs to queue**.
Playable entries are appended in tab order, without waking sleeping tabs; unsupported or unreadable entries are skipped.
An unrestored remembered queue disables the action rather than replacing it. This behavior is proven by fake tests only;
actual Zen multi-selection, sleeping-tab handling and playback still need an owner check.

**Page and link menus.** The default-off **Show queue actions in page and link context menus** setting adds actions for
supported page or link addresses. They append or insert next using the queue's existing rules; if a remembered queue has
not been restored, the actions are disabled to avoid replacing it. This menu integration is proven by fake only; real Zen
menu targeting and playback still need an owner check. The existing Video-card drop target also accepts supported links,
URL text and tabs.

**Playlist order.** Open **Playlist → Reorder playlist**, select any item, then choose **Move earlier** or **Move later**. Selecting in this mode does not play the item. Moving the active entry keeps the same player and playback position. Next and automatic advance follow its new position; if it is last, playback ends there. **Done reordering** restores click-to-play selection. This edits only the current queue, not the source tabs or note, and the order is discarded when the queue closes.

**Game Mode quality.** While Game Mode is on, the queue's YouTube video is asked for `video_preview.game_quality` (144p
by default, or off) and for automatic quality afterwards. It uses the player's undocumented
`setPlaybackQualityRange`: if YouTube changes it, nothing happens.

**Chapters.** **↻** also reads chapter timestamps from each video's description and keeps them by video id. The player
shows marks and a jump list under the seek bar. Videos added later need another **↻**.

**Named lists.** With queue remembering on, the dropdown in the playlist switches between up to eight lists. **+** moves the
selected videos (or the current one) into a new list; **−** removes the list, which stays available in history. Added videos
go to the list you are on. With more than one list, closing the player keeps it. One window at a time can switch lists.

**Playlist off.** **⏏** closes the player but keeps the queue, so the sidebar mirrors page videos again, also after a
restart. **≡▶** beside **⋯** (or **Resume last queue** on the empty card) brings it back; adding a video does too. Saved
with the queue: video lengths, the repeat mode and "hide watched".

**DeArrow titles.** Off by default (`video_preview.dearrow`). Community titles replace YouTube's in the playlist display
only. Lookups send 4 characters of a hash of the video ID to sponsor.ajay.app, without cookies; **↻** looks up new videos.
DeArrow data is licensed CC BY-NC-SA 4.0 (https://dearrow.ajay.app/).

**YouTube controls.** `video_preview.queue_youtube_controls` chooses the embed with YouTube's own
controls or with `controls=0`. The choice is remembered.

**List look.** The line above the rows reads "list · videos · time left". The playing row has an accent bar, and a row left
part-way shows a thin progress bar. An empty named list says how to add videos and offers the way back.
`video_preview.queue_auto_details` (off by default) looks up names and lengths when videos are added.

**Picture-in-Picture.** **⧉** opens Firefox's Picture-in-Picture for the playing video (under **⋯** when the row is full).
With `video_preview.queue_pip_keep` (on by default), the next YouTube video is loaded into the same player page while that
window is open, so it stays. Without Picture-in-Picture nothing changes. Checked by the owner with a probe; add-ons such as
SponsorBlock on the changed video are not checked yet.

**Undo, export, buttons.** For eight seconds after removing videos, moving them or removing a list, **Undo** restores the
queue and the lists. The list menu saves each list to a note, copies all lists as text, or imports lists from the clipboard
(a `## name` line starts a list; an import only adds). Previous, play, next, Picture-in-Picture, Big, **⋯** and close stay
on the card; the other actions are in the **⋯** menu with their names.

**Open in tab.** **⇗** removes the video from the queue once the tab is open. With `video_preview.queue_keep_after_open` it
stays, and the player is closed so the sound does not play twice.

**Watched.** An entry is marked watched once playback passes `video_preview.watched_percent` (80 by default). Watched rows
are tinted and ticked; **Remove watched** removes them, keeping the one in the player, with one Undo.

**Resume after restart.** Positions of YouTube videos and Twitch VODs are saved in `video_preview.resume_points`, by
video, so they also apply after a history restore or when a video is added again. The saved point is at most 15 seconds
behind. Nothing is saved in private windows or with queue remembering off. Finished and live videos start over.

**Selecting and dragging.** Rows of the playlist can also be dragged directly; a line shows where they will land.
Shift+click selects a range, Ctrl/Cmd+click toggles one, Shift+drag sweeps over rows, **Select** does the same with a plain
drag (it switches itself off after one group move), and Escape abandons. A double-click on a row plays it.

**Alt + middle-click.** The default-off `video_preview.queue_alt_middle_click` setting toggles a YouTube video link in the
queue without opening a tab. It wraps Gecko's `ClickHandlerParent` in the browser process, works only on youtube.com pages
in non-private windows, keeps the entry that is in the player, and hands every other click to Gecko. It depends on a
private Firefox API: check it after a browser update.

**Playback positions.** The queue reports its player's clock to the managed player (the only thing that can move a
position now: the frame-script listener the old code used does not exist on current Gecko, which is why resume never
worked). Switching between Notes embeds and queue items releases the old browser; seekable YouTube videos and Twitch VODs resume at their last reported whole second (the provider may seek to a nearby keyframe). Finishing clears that item's checkpoint. Live channels reopen at the live edge. A Notes embed reports its own position (5 s, 10 s, 20 s, then every 30 s until it gets an answer, then every 5 s), so it resumes where you stopped even after a slow start, a pre-roll or a minimised window. The last 256 positions belong to this window only: no disk writes, account sync, or history shared with regular tabs. Playing a normal tab does not take the managed player slot or seek either video; both may play until you pause one.

The Playlist duration summary learns durations when entries play. It makes no background requests: only a press of **↻**
fetches the public YouTube watch page (no cookies, no referrer) for entries with an unknown length or a placeholder name,
and fills in both. A name you already have is not replaced. While
some entries are unknown it labels totals as **known** subtotals and shows the unknown count, so it is not a full-playlist
estimate. With no known durations it says so rather than estimating zero; the summary fills in as entries are played.

Expand **Playlist** to jump to an item, mark it watched/unwatched, or shuffle only the upcoming entries. Reaching the end of a video marks it watched; skipping does not. Marks and order are local to this queue, never written into source tabs or the note. Closing the queue discards them.

**Continue here / Continue live.** While a supported YouTube or Twitch video is playing in an ordinary tab, open **Video controls** to transfer it. The original is paused only after the embed is observed advancing at the expected position and with matching audio settings. Live sources join at the live edge. An existing Notes player or even an unloaded playlist takes priority and is never replaced. Switch away from the paused original to use **Sleep original tab**. It is optional; the handoff never closes the tab.

Game Mode tries the same handoff once on entry in the most recent browser window, only for a single unambiguous, unmuted supported source that Boost's plan was already keeping. It skips panel, private and container candidates and never wakes tabs to look for one. After a successful automatic handoff, Boost rechecks its current sleep policy. Only an eligible background original can sleep automatically, and Boost records it for Restore. Selected or protected originals stay open. Turning Game Mode off during startup cancels the attempt; after success, turning it off leaves the player and queue alone. Ads, autoplay refusal, unsupported page layouts or missing media verification leave playback in the original tab.

## Alternative compact version

`video_preview.alt_compact` (off by default) puts `data-zvp-compact="true"` on the preview card and the watch-queue
card; the Big view (`data-enlarged`) is left alone. The picture keeps its shape, and what is around it shrinks: 1px of
padding, no border on the queue card, a one-line head in 8-9px, 18px buttons (`--zl-control-size`), 16px source rows and
smaller status text. `applyCompactStyle()` writes the attribute only when it differs and runs from one preference
observer, when the card is placed, and when the queue card is built. All sizes are in `ZentralVideoPreview.css`, at the
end, under the heading **ALTERNATIVE COMPACT VERSION**.

### Compact only when space is tight

Each widget also has a second switch, **compact only when space is tight** (`*.compact_auto`, `boost.widget_compact_auto`,
`video_preview.alt_compact_auto`, all off by default). The one above still means *always compact* and wins when both are on.
With the second one on, the widget is normal when there is room and the shared arbiter (`loader/ZentralSpaceBudget.js`)
compacts it when there is not. How it decides:

- **One measurement**: the height of Zen's flexible spacer under the tabs, plus what the participants occupy now. Every
  widget sits outside the tabs host, so a widget changing mode moves the spacer by exactly its own change and the sum does
  not move: nothing flips back and forth.
- **The smallest number of compact widgets that makes the stack fit** (the tabs stay visible, with 24px kept free for
  them to grow into). The widget that saves the most goes first; a fixed rank breaks a tie (Date, Weather, Boost, Clock,
  Video). The Widgets tray's own cap (its share of the free height) is applied next, so it compacts the tray's cards before
  the tray hides any of them. If even everything compact does not fit, every auto widget is compact and the tray hides
  cards by its own priority, as before.
- **Hysteresis**: a widget is compacted at the budget and expanded again only when it would not be needed even 12px lower.
- **Open states count**: a card's size is measured as it is now (an open timer, a longer weather outlook), and moved to the
  other mode by a fixed saving per widget.
- **Cost**: nothing is installed until some widget is on auto (and it is all removed when none is): one ResizeObserver on
  the spacer and the tabs host, one `zen-workspace-switched` listener, and one coalescing timer. A run reads one rect per
  widget and writes only what changed. A circuit breaker pauses a change that does not settle. It works on its own in a
  standalone Boost or Video install, since each ships the shared file.

### The playlist list

The list under the queue card's controls no longer stops at a fixed 190px. It takes as much as its rows need, up to what
the card allows: the card's own cap in the sidebar (`min(72vh, 560px)`), Big's `100vh - 24px`, or the fullscreen panel's
height. Those caps are viewport-based on purpose (nothing measured feeds back into the card), so it shrinks and scrolls only
when the card is full, and never below a few rows.
