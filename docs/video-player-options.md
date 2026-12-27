# Video player options (research, 2026-12-23)

Read from public sources; none of it tested in Zen.

## Videos the embed refuses (18+, embedding disabled)

The embed cannot show some videos. Age-restricted ones need a signed-in, age-verified account.

| Option | What it is | Verdict |
|---|---|---|
| A. Watch page in the host tab | The normal youtube.com/watch page in the real tab the player already uses, with CSS hiding everything but the player | **Proposed.** Plays whatever your own account may play. Costs more memory than the embed; breaks when YouTube changes its page. |
| B. Open in a normal tab | One button on the error card | Small, reliable, least comfortable. Could ship first. |
| C. Third-party front end | Video through someone else's server | Not proposed: your viewing goes to a third party, and it exists to get around restrictions. |

Questions for the owner: A only as a fallback after an embed error (proposed), or for every video? Is B enough?

## Low quality during a game

The official embed API no longer lets a page choose the quality. The player page has an unofficial call,
`movie_player.setPlaybackQualityRange`, which the player's content script could use. It may stop working without notice.

## Decision (2026-12-23)

The full watch-page player was built and removed: it showed a whole page with a black player. A refused video is opened
in a normal tab (the embed's own "Watch on YouTube" link, or the card's open-in-tab button).
