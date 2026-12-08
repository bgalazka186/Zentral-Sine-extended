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
- Owner requested closure and will report failures after update. Test initial open and end-of-item advance without per-video clicks; check deliberate pause and mute. A provider click or resume point at time zero before the first observation is not reliably distinguishable from an autoplay block. A first ad or audio-setting mismatch intentionally consumes the one attempt; no retry is made afterwards. A policy refusal may still require a provider click. Provider API and permission approaches remain separate decisions; authorization is required for permissions.
