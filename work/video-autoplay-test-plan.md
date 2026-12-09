# Queue autoplay: candidate test and decision tree

Status: **NOT READY TO RUN**. There is no candidate activation fix yet. This plan is a gate for a future candidate, not a claim of completion. Do not ask the owner to repeat the already-failed probe just to fill out this checklist.

## Before an owner test

- Establish in code and fake tests that only a genuine, private queue-session gesture can authorize activation, that the authority is bounded to its owner/session and revoked on replacement/close, and that restore, public API calls, synthetic events and stale asynchronous replies cannot acquire it. Test intentional pause/mute/seek, ad state, navigation and settings-settlement races. Confirm the method's exact target-build availability and invocation with a safe scoped test before claiming it works.
- Check the exact installed build and restart with the candidate; use a disposable Zen profile/window with a queue of two known unmuted, embeddable non-live videos. No private URLs, titles or network requests should be shared. Do not intentionally start or skip ads: if an ad appears, stop and report that condition instead.
- The candidate's diagnostics must distinguish item loaded, sampled playing state, clock movement, mute and owner-heard sound; promise results and activation results are not proof of clock movement or audio. If any observation is unknown, say unknown. No changes to browser permissions, no second player and no automatic unmuting.

## Owner observation sequence (only once candidate is ready)

1. Start the queue using the candidate's specified genuine UI action, with no provider Play. Record whether item 1 loaded, whether the clock moves, and whether sound is heard. Record any visible mute state.
2. If it plays, let item 1 finish naturally without seeking, pausing or clicking. Record whether item 2 loads, whether its clock moves and whether sound is heard. If it cannot be practical to wait, report an end-seek separately; it is not a natural-finish test.
3. In a fresh candidate session with an unmuted item paused, press Zentral Play (not provider Play). Record clock movement, mute and sound. If it fails, provider Play may be used **after recording** as a separate control.
4. Separately verify that a deliberate mute stays muted and an explicit pause stays paused. Do not use an ad as a test subject. Report only bounded diagnostic lines and these observations; never paste network logs or URLs.

## Decision tree

- **Build, queue, identity or diagnostic unavailable / unknown / replaced / navigation / timeout:** stop; do not infer success or failure of activation. Inspect sanitized diagnostics and installation/version, reproduce with one fresh candidate. Do not trigger activation again blindly.
- **Ad present or ad status uncertain:** stop; no play/activation attempt. Verify ad guard and wait for a safe non-ad session; never force an ad to play or skip it.
- **Method absent or invocation explicitly unsupported/refused:** stop this approach. Recheck target Gecko/actor exposure and exception category; design another safe approach. Do not invoke broad delayed-autoplay, change permissions or force mute.
- **Method invoked but sticky activation does not change:** verify same document, actor lifetime and exact Gecko semantics; inspect sanitized result. Do not assume permission or retry indefinitely.
- **Activation changes but play promise rejects:** use sanitized rejection category to investigate policy, authorization and settings in the same document. A rejection is not a media identity or network diagnosis. Preserve mute and pause; no muted retry.
- **Promise resolves but clock does not advance:** investigate stalled provider/media, ad detection, identity and stale state separately from autoplay policy. Do not assume sound; no repeated automatic attempts.
- **Clock advances but silent or muted unexpectedly:** verify deliberate mute, carried volume and actual audible output independently; inspect the Zentral Play path and settings ordering. Do not unmute an intentional mute or claim success from a moving clock.
- **First item plays audibly, next does not load:** investigate queue completion/advance and identity; not an autoplay-only result.
- **Next loads but does not play audibly:** investigate bounded session inheritance, new document/lease, readiness and rejection; preserve cancellation. Initial success is not next-item success.
- **Zentral Play fails but provider Play works:** inspect trusted toolbar gesture propagation, actor result and play refusal. Provider success is a control, not proof that unattended autoplay works.
- **Pause/mute/seek/navigation/replacement or ad protection fails:** stop; treat as regression regardless of audible playback success. Fix and repeat the relevant safety tests before another live attempt.
- **All requested behaviors pass:** record owner confirmation, exact candidate build and any unknowns. Only close VIDEO-AUTOPLAY-OBS after first and natural-next audible playback, Zentral Play, intentional mute/pause, ad protection and no unrelated effects are confirmed. A fake, method-presence report or seek-to-end alone is insufficient.
