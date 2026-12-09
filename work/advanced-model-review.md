# Things i need some more advanced model to check

### ADVANCED-MODEL · Things i need some more advanced model to check
- Change: Add items here that need specialized decision-worthy model review, for example when an implemented feature still fails after an attempted fix. Keep each entry linked to its existing authoritative TODO item, with the observed symptoms, attempted fixes, evidence, constraints and unanswered questions; do not duplicate the task or declare a fix.
- Gate: `VIDEO-AUTOPLAY-OBS` is escalated after the next live test failed; its authoritative TODO row is BLOCKED pending advanced-model inspection. Escalation is a request for review, not proof that another model has been invoked or is available.
- Where: This section and the linked authoritative TODO details.
- Owner check: Review the resulting plan and any requested privacy-safe live checks; only owner-confirmed behavior closes a task.

## Instructions for the advanced model

Read the escalated items here, research why each fails, and create a detailed PLAN for a smaller AI to follow to solve it. You may include code snippets and step-by-step instructions. Distinguish evidence from hypotheses, name the relevant files and safety constraints, and include regression tests and any necessary real-environment verification. Do not claim a fix or live result without evidence. Respect the existing no-read, privacy, and player safety boundaries.

## Escalated items

### Autoplay and Zentral Play audio — VIDEO-AUTOPLAY-OBS

- Authoritative task and prior evidence: [VIDEO-AUTOPLAY-OBS](owner-checks.md#video-autoplay-obs). The owner tested after the requested `2f9eb85` candidate; the exact installed revision was not separately stated.
- Latest owner observations: the first queue video loads but does not start automatically. The Zentral UI Play button starts it without sound. Clicking the video starts it with sound. At natural end, the next video loads but does not start automatically. Loading/advancement is not proof of playback; distinguish the two Play controls.
- Latest owner probe output: `Zentral autoplay methods: baseline=not-advancing delayed=not-advancing gesture=unsupported-or-refused gesture-delayed=unsupported-or-refused control=advancing result=stopped-on-playback; owner-confirm-audio; click-test-not-proof-of-automatic-start`. The diagnostic involves a click and stops when playback advances; it does not prove unattended startup or that audio was heard. The gesture result combines unsupported and refused, so do not choose between them without evidence.
- Earlier fix attempts: `c08723f` bounded a play-only retry until carried settings settle; it was already present in the failed `f58df1e` live test. `2f9eb85` additionally waits for media metadata before spending that retry; fake tests pass but the owner still reports failure. Earlier Zen evidence reported no `notifyUserGestureActivation` method and a present `notifyStartDelayedAutoplayMedia` method; mere availability does not prove safety or success. See `work/owner-checks.md` and `work/video-reconcile.md` for the detailed chronology.
- Known candidate, not proven cause: `additional/video/content/ZentralVideoActor.sys.mjs` actor `toggle` retries a rejected play muted, matching the separate UI button symptom. The automatic `playIfPausedAtStart` path has no muted fallback and its rejection is swallowed, so the current report does not establish why it failed. Inspect `maybeStartQueuePlayback`, `refreshQueueClock`, actor media identity/clock/controls, settings carry and provider autoplay policy. The probe's `control=advancing` is not proof of audible or automatic playback.
- Constraints: preserve deliberate mute and pause; do not silently change browser/site permissions, force muted playback, bypass managed-player gates, start unrelated media, add a second player or infer provider identity from stale URL alone. The Gecko delayed-autoplay method may affect other delayed media in a context tree and may race a toggle; review its exact scope rather than calling it blindly. Keep private data out of diagnostics. Fakes cannot prove Zen/provider behavior.
- Requested output: research the failure and propose a detailed, implementable plan for a smaller AI, including evidence versus hypotheses, exact files, guarded approach, regression tests, privacy-safe live verification and any explicit owner decision needed. Do not claim that the advanced model has already run or that the fix is known.
