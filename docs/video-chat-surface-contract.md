# Opt-in live chat design (VQ-12.12)

Status: **embedded chat candidate; live Zen verification pending**. The owner replaced the earlier selected-item tab and modal with a one-click, independently owned chat panel. The request does not authorize changing the managed player URL gate or browser permissions, silently opening another tab, embedding a second video player, or inspecting chat contents. See `work/stream-chat-implementation-plan.md` for layout, tests, safety gates and live acceptance.

## Admission and identity

A genuine queue-owned user action opens or switches chat; there is no request before it. A hover/accessible description explains that the provider receives the selected item and normal network identifiers, and that the provider's player may differ. A second click closes chat. The selected queue item, session, video browser and lease, current actor document and private/container attributes are captured and rechecked before navigation. Public API calls, synthetic input, changed ownership and unknown isolation do not authorize a request. The chat is the explicitly selected queue item, which can differ from the provider's actual current video. YouTube in-page Next can leave the original embed URL unchanged: do not treat `watchDiverged() === false` as proof of actual current identity or chat availability.

The existing canonical parser provides a candidate YouTube video ID or Twitch channel. Twitch VOD and clip IDs do not provide a reliably inferred channel and are refused; malformed, reserved and unsupported entries are refused. A provider can disable chat, require login, reject a surface or change behavior. No network availability check runs before a click. Never log chat messages, titles, URLs, account names or page contents.

## Surface, placement and lifetime

The proposed implementation uses a separate content browser owned by a window-local chat surface, not the `ZentralMediaPlayer` lease. A reserved slot lays it out below the video in the sidebar, in a size-selected arrangement in Big, and in a right-edge push-aside column in fullscreen. Its stable host is outside the moved queue card; no second video player or video reparenting is needed. The fullscreen toggle is always available at the right edge. Browser, login, visual stacking, geometry and focus in actual Zen are not established by fake tests.

Opening chat does not automatically follow the queue. The panel marks a changed or closed queue and offers an explicit switch to the current item. The owner's newer choice is to keep the independently owned chat open on queue close; the chat can be closed independently, and feature disable/window teardown removes it. No stale callback may reopen it. A switch validates the current selected item and context again; unsupported or changed contexts leave the old chat intact. Do not infer ownership of unrelated windows by URL or title.

Preserve private context and the originating container; unknown attributes, nonempty partition/first-party isolation, a different privacy mode, or unavailable isolation evidence are refused rather than flattened to a default container. The chat surface restricts top-level navigation to the selected chat endpoint and provider login/consent endpoints, not arbitrary player URLs. Provider links and login flows can fail under this restriction; do not relax it without a reviewed policy. Provider page scripts are never injected. The provider can still execute its own scripts and make its normal subresource requests. Popup and redirect behavior must be checked in Zen, not assumed safe from fakes.

## Provider evidence and unresolved gates

| Provider | Candidate, not proof | Known limitation / live gate |
| --- | --- | --- |
| YouTube | Current selected-video `live_chat` popout address in a separately owned content browser. | The documented public video player API does not establish this chrome-hosted chat surface or login behavior. Exact live/Premiere/replay availability is unknown. |
| Twitch | Current channel popout-chat address in a separately owned content browser. | Official iframe chat embedding requires a matching `parent` domain ([Twitch documentation](https://dev.twitch.tv/docs/embed/chat/)); it does not establish that a chrome-hosted popout works. No channel can be inferred for a VOD or clip. |

Both candidates remain **unknown**, not supported or blocked by evidence, until tested in the owner's exact Zen build. If the provider refuses the surface, do not bypass it; report an unavailable/unknown state and do not silently fall back to a tab. Login, typing, private/container isolation, provider-origin redirects, popup behavior and moving/closing the queue need separate disposable-profile checks. Preserve focus, mute/pause/seek, player lifetime, user navigation and no unrelated playback. Real owner confirmation is required before closing VQ-12.12.

## Security and test limitations before live use

**Do not treat the progress listener as a security boundary.** It attempts to cancel disallowed top-level network/document starts; fake tests do not establish that cancellation happens before a request, catches every redirect or non-network navigation, or prevents provider-created windows/popups. The destination check allows provider login/consent hosts, whose subsequent behavior has not been audited. Likewise, setting `usercontextid`/`privatebrowsing` and using a null triggering principal is not proof of the resulting browser's actual storage context. There is no Zen runtime in the test environment to verify that context before provider requests. Until these gaps are resolved, use only a disposable profile with non-sensitive accounts, and do not assume navigation or privacy containment. Do not click provider links or attempt sensitive login as part of an initial layout check.

The optional read-only `tests/console/video-chat-layout-probe.js` reports sanitized mode, placement and principal-attribute comparisons when those values are available; it is a diagnostic, not proof of isolation or provider behavior. Its result can be `unknown`, especially after the queue is closed. It does not access chat text, URLs, or provider documents. Manually check rendering, focus and player continuity. Stop and report if anything navigates unexpectedly, opens a new window, overlaps the player or shows a context mismatch.
