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

## Autoplay investigation and implementation plan
- Owner result (YouTube, disposable queue): baseline and delayed media did not advance; gesture and gesture-delayed were unsupported or refused; Zentral's existing control advanced and the owner heard sound. This is a trusted-click sequence; it does not establish that an unattended fresh queue entry or automatic next item will start.
- Decision tree: First build a play-only actor command with a bounded result and no automatic mute fallback, guarded by document/media identity. A toggle is unsafe for automatic use because the provider may start between observation and command, turning a start into a pause. Investigate how to distinguish an intentional provider-side pause from a blocked initial start, and stop retrying after any user action. Respect poster/restore, autoplay-next off, ad identity, current audio settings and stale replies. Test unattended initial open and next-item advance in Zen, including deliberate pause and mute; fake tests cannot prove Gecko policy or audible output.
- If a bounded play-only attempt starts audibly in Zen, expose a reversible opt-in UI toggle for it. If refused, inspect provider API and effective autoplay policy as separate branches; do not change site/browser permissions without explicit authorization. A muted fallback is a separate user choice, not proof of audible autoplay. Do not claim an exhaustive list of all platform/provider mechanisms.
