# Video follow-ups found during reconciliation

### VIDEO-SETTINGS-RACE · Queue settings reply order
- Change: Preserve the user's latest volume and speed when actor writes or replies overlap; avoid applying an obsolete document's state to the current item.
- Gate: A fake counterexample exists, but actual Gecko ordering and safe bounded settlement remain unresolved. Do not invent timing guarantees or issue extra player actions to reproduce it.
- Where: additional/video/ZentralVideoPreview.uc.js; tests/video-settings-per-item.test.cjs
- Owner check: After a safe implementation, adjust volume and speed rapidly on a disposable queue, switch items and check the last choices survive.

### VIDEO-CLOSE-SOURCE · Transfer video and close its source
- Change: Retain the proposal for a single action that transfers a playing video and closes its original tab; the current separate transfer/sleep flow is not the same thing.
- Gate: Closing a tab is destructive; explicit owner approval and a safe failure/undo policy are required. The existing tab context menu already offers Play and Send and should not be duplicated.
- Where: additional/video/ZentralVideoPreview.uc.js; tests/video-tab-play.test.cjs
- Owner check: Only after approval, try a disposable source tab and confirm transfer succeeds before any closure.

## Autoplay investigation and live validation
- Owner result (YouTube, disposable queue): baseline and delayed media did not advance; gesture and gesture-delayed were unsupported or refused; Zentral's existing control advanced and the owner heard sound. That trusted-click result does not prove unattended startup.
- Implemented an enabled-by-default, reversible retry setting. A newly opened queue player gets at most one play-only actor attempt on its first suitable paused-at-start observation; no permission change, forced mute or automatic unmute. It skips ads, uncertain state, progress beyond the start, and mismatched remembered volume/mute. Actor rechecks state and media identity. Poster/restore and auto-next-off remain unchanged. Fake tests do not establish Gecko behavior or audible output.
- Owner requested closure and will report failures after update. Test initial open and end-of-item advance without per-video clicks; check deliberate pause and mute. A provider click or resume point at time zero before the first observation is not reliably distinguishable from an autoplay block. A first ad still consumes the one attempt. A not-yet-ready media element or mismatch with carried mute/volume now waits for at most three media reads or five seconds for metadata and the existing setting write to settle; a user toggle, ad, identity change, timeout, or loss of the paused-at-start state retires it. Explicitly muted source entries are never started by this retry before their mute is applied. It sends at most one play-only action, without changing permissions or forcing mute. These are fake-tested eligibility fixes, not proof that Gecko will allow audible playback; a policy refusal may still require a provider click. Provider API and permission approaches remain separate decisions; authorization is required for permissions.

- Owner clarification on c9bf72f: neither initial embed nor next embed started on its own; the provider’s own Play played with sound, the separate Zentral playlist Play started muted. The earlier successful diagnostic required clicking the test’s Start button and took time. That gesture-affected result does not prove that the same control will start unmuted without a click. At that historical point the actor’s existing toggle could mute after a refused play. A later queue-specific audible toggle removed that fallback for queue transport; actual Zen playback remains unverified.

### VIDEO-LIVE-DURATION · Embedded live streams display incorrect durations
- Change: Owner reports a very large duration on embedded Twitch livestreams and an incorrect length on YouTube livestreams; the queue UI does not react as live. Investigate provider-specific finite live clocks and show honest live/unknown state without saving them as VOD lengths or checkpoints. Do not guess live status from a long duration or `/live/` URL alone.
- Gate: The actor now also recognizes the documented Twitch channel-player URL mode with a finite timeline, without treating Twitch VODs or an ambiguous source as a channel. This is a fake-tested channel-mode fix, not proof the exact Zen embed document matches or that it distinguishes every Twitch rerun. Finite YouTube live detection uses the live-state class in the media element’s own player main controls, not a hidden badge or duration heuristic; provider DOM is not a stable API and this has only fake evidence. A missing marker remains unverified. Provider identity, ended replay, ads and navigation remain important; no live Zen result yet.
- Where: additional/video/content/ZentralVideoActor.sys.mjs; additional/video/ZentralVideoPreview.uc.js; tests/video-live-stream.test.cjs
- Owner check: After a fix, compare a playing Twitch channel, active YouTube live, and a recorded/replayed video, including playlist totals and seek behavior.

## Requested work: duration, chat and native playlists
- Owner authorized explicit on-demand provider metadata requests but declined personal Google Cloud/API-key setup. YouTube's official `videos.list` can return duration and live status for public IDs (up to 50) but requires an API key: https://developers.google.com/youtube/v3/docs/videos/list. Its player API's `getDuration` reports only the currently loaded item and for live events returns elapsed streaming time, not a fixed VOD length: https://developers.google.com/youtube/iframe_api_reference. No keyless, provider-supported bulk duration API was established; owner then authorized a least-disruptive non-API approach including brief loads if necessary. A button now tries public YouTube watch-page metadata sequentially, with explicit disclosure, cookie-free requests, no player and strict identity/live checks. This is an unofficial page format with fake-only validation; unavailable, other-provider, ambiguous and live entries stay unknown. No third-party credential is embedded.
- Owner replaced the tab/confirmation design with a one-click independent chat panel: sidebar below, adaptive Big, fullscreen right push-aside; chat stays on its selected item and survives queue closure. Provider popout and Zen isolation remain unverified. Official Twitch iframe chat embed requires a matching parent domain: https://dev.twitch.tv/docs/embed/chat/; YouTube iframe live chat requires a matching embed domain: https://support.google.com/youtube/answer/2524549?hl=en. Neither establishes that a top-level chrome-hosted browser works. See work/stream-chat-implementation-plan.md.
- Official YouTube iframe API exposes `getPlaylist()` and `getPlaylistIndex()`: https://developers.google.com/youtube/iframe_api_reference. This establishes an API capability, not that the current managed embed exposes it or that isolated Zen origin/security constraints are solved. Do not weaken the managed URL gate or infer final playlist completion.

### VIDEO-QUEUE-RESTART · Playlist queue should survive browser restart
- Change: Preserve the active playlist and selected item across a normal browser restart, while retaining deliberate queue-close semantics and restoring without unexpectedly starting playback.
- Gate: Module teardown now preserves the saved preference and suppresses its final paint write, while explicit queue close still clears it. Fake tests cover selected row and idle/stale other-window teardown; real Zen restart, shutdown ordering and multi-window ownership remain unverified. The preference remains shared across windows, so concurrent active queues can still compete; this change does not solve general multi-window arbitration. Restoration remains a poster, not automatic playback; resume time is separate.
- Where: additional/video/ZentralVideoPreview.uc.js; tests/video-queue-remember-reopen.test.cjs
- Owner check: In a disposable Zen profile, restart with a queue open; verify entries and selected item, then separately check explicit close and playback behavior.

### VQ-11.14 · Check unknown playlist durations
- Change: Remove the confirmation popup; explain requests on hover, then check lengths on one click. Keep current safety limits and unknowns.
- Gate: Owner explicitly approved one-click network requests. Unofficial page format; fake-tested only. No cookies, extra player or script execution.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VIDEO-DURATION-COUNT · Duration check count may be misleading
- Change: The owner saw “found 1/2” even though two videos had lengths. Investigate whether this is a count of newly found results versus already-known queue durations or another defect; make the status clear and accurate without guessing what happened in that run.
- Gate: The old fraction was newly assigned durations divided by requests attempted, not known durations divided by queue size. That can explain the report but does not prove the exact run. The status now labels both counts separately; already-known entries are excluded, and changes during even the final request are reported. Mixed known/found, failed, cancelled and changed-queue cases are fake-tested; Zen verification remains pending.
- Where: additional/video/ZentralVideoPreview.uc.js (queueCheckDurations); tests/video-duration-check-run.test.cjs.
- Owner check: With a disposable queue containing known and unknown lengths, run the check and compare the displayed counts with the queue; share counts only, not video names or URLs.

### VQ-1.37 · Fullscreen picture and controls
- Change: Redesign queue embed fullscreen so the picture fills the screen, with controls revealed at the left edge on a 60%-opaque dark background. Keep a safe, reachable exit, keyboard access and one player; leave clone/PiP fullscreen unchanged.
- Gate: Owner confirms the first pointer test and says the embed picture stayed Big in the middle with much UI visible. This is an existing design to improve, not a malfunction; clone fullscreen is separate. Card/browser dimensions do not prove provider picture size. Owner says the left push panel works; requested a smaller head, quieter edge and an expanded playlist that does not prevent auto-hide. Adjustments are fake-tested; the new version still needs Zen validation, including keyboard access.
- Where: additional/video/ZentralVideoPreview.uc.js; tests/console/owner-video-check.js
- Owner check: In queue Big fullscreen, check the smaller head and edge; reveal the expanded playlist, move away, try Tab and exit; confirm playback.
