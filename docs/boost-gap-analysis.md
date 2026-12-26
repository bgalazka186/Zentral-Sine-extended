# Boost vs. "keep the player, freeze the rest" (N17, 2026-12-23)

Read from the code, not measured in Zen.

| Part of the idea | State | Where / what is missing |
|---|---|---|
| One button frees RAM during a game | exists | Boost widget, Game: `applyGameMode` (additional/boost) |
| Repeating features and background modules stop | exists | pause switch; Hardcore level 2 held while the game is on (video, rss, widgets, notes; a playing owner is kept) |
| Heavy looks of other mods off | exists | `borrowLightForGame` |
| Ordinary tabs unload | exists | `planGameMode` |
| WhatsApp/Messenger panels unload | exists | Game Mode consent covers every panel record mode; audible ones are kept |
| Restore as panels and tabs | exists | Restore button |
| Panels restore fast | unknown | never measured: N21 |
| The player's host tab is never unloaded | exists | `ZentralTabPolicy` and Tab Unload refuse `bgalazka-addon-host` |
| The podcast keeps playing | exists while audible | audible and video-source browsers are exempt |
| The player survives when silent at that moment | fixed (N20) | not yet checked in Zen |
| Less CPU/RAM while gaming, in numbers | unknown | N21 |

## N20: the finding

`gameModeTargets()` walks every tab, including the player's host tab, whose browser is the one shown in the card. A
paused, buffering or between-items player is not audible, so `deactivateForGameMode` sets `docShellIsActive` and
`renderLayers` to false. The player re-applies them only on `XULFrameLoaderCreated` (loader/ZentralMediaPlayer.js),
so the picture may stay black or frozen. Inferred from the code; not reproduced.

Small and dropped for now: the hosted stopwatch keeps its tab (one process) while widgets are suspended. It is off by
default; N21 will show whether it matters.
