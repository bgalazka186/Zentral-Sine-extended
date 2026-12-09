# Opt-in live chat design (VQ-12.12)

Status: **selected-item chat tab implemented; live Zen verification pending**. The owner explicitly approved
opening chat for the selected queue item with a warning that it can differ from the video playing inside the embed.
A user-confirmed background tab in the same window is the initial lower-risk surface. Provider behavior and Zen
privacy/container behavior are not established; uncertain browsing contexts are refused. No second video player, weakened
managed-player URL gate, provider-page script injection or chat polling is authorized by this design.

## Identity and admission

An owner gesture must initiate each open. Default off; changing queue items must not open or automatically
navigate chat. Capture the active queue entry, session, lease and actor document before admission; if any changes
before an open is committed, refuse instead of using a stale identity. Queue canonical keys are only evidence of
what the queue requested, not of what the provider is currently playing. In particular, the existing divergence
check can miss YouTube's in-page Next when the embed URL stays the same. Do not treat `watchDiverged() === false`
as proof of actual current identity or live-chat availability. The explicitly approved action opens chat for the queued identity, not an inferred current identity; the confirmation
explains this difference and that the tab will not follow the queue.

| Requested queue identity | Candidate only, not proof of current live chat |
| --- | --- |
| `yt:<video id>` | Exact video ID from canonical parser; live/Premiere/replay availability is unknown. |
| `tw:c:<channel>` | Exact channel from canonical parser; live status and chat availability are unknown. |
| `tw:v:<id>` / `tw:clip:<slug>` | No channel can be inferred from the key; refuse direct channel chat. |
| Invalid, reserved or uncertain | Refuse; never reconstruct a host or channel from unvalidated text. |

The table is exercised only against the existing parser in `tests/video-chat-identity-evidence.test.cjs`; it is
not a proposed authorization or implementation. Treat provider errors, ended/disabled chat and logged-out views
as unavailable, not as evidence that the video failed. Do not inspect or log messages, titles, URLs, account
names or page content. No chat network request is made for availability checks.

## Surface and lifetime

A provider chat tab is independently owned and movable; it may become stale after queue advance. The confirmation
says that it does **not** automatically follow the queue and leaves closing control with the user. Do not close or
navigate a pre-existing user window, or infer ownership from a title or URL. A future automated close requires an
unforgeable handle for the exact window created by the action and a defined user-facing lifecycle; absent that,
leave it alone. A second embedded `<browser>` brings authentication, focus, resource and atomic-move constraints;
it must not hold or replace the one managed video lease. Drawing chat inside the media element is not a supported
provider interface. Neither embedded alternative is approved by this document.

Preserve the originating browsing context's privacy and container isolation; do not open a private context in a
normal window or silently select a default container. If a window API cannot prove the requested context is
preserved, refuse. The provider can receive the selected channel/video identity and normal network identifiers;
make this disclosure before an optional action, without logging them. Whether authentication cookies, login and
popout window lifetime behave correctly in Zen remains unverified.

## Evidence required before implementation

Verify current provider popout behavior and actual identity mapping; prove private/container behavior, stale-entry and
same-document navigation handling, user ownership and cleanup, disabled chat and login/typing in Zen. A YouTube popout URL from a third party is not
a provider guarantee. Twitch iframe `parent` and YouTube iframe `embed_domain` requirements do not establish that
a chrome-hosted embed is accepted. Use fake tests for input rejection, explicit gesture, races and one-video lease,
and separately request disposable/live Zen checks without collecting messages or private identifiers.
