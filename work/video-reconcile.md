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
