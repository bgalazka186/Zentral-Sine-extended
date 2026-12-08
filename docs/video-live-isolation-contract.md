# Video live-test isolation contract (VQ-8.3)

Status: **design only; not established in Zen**. The legacy `tests/console/live-video-test.js` is not a
non-destructive owner-profile test. It may start audio and network playback, and calling `watchQueue.start()`
clears the remembered queue preference even if no queue is visible. Use that test only in a separate disposable
Zen profile containing no queue data to keep. Never run it in an owner's profile as an isolation test.

## Required boundary

A future automated mutation test must either use a physically separate disposable profile and all its windows,
with no retained user data, or have an independently reviewed isolation mechanism that protects *all* the
following without relying on restoration after destructive writes:

- The queue list, ordering, marks, index, current source and pending user operations, including a poster with no
  current media lease; public `watchQueue.state()` does not export enough of that state to reconstruct it.
- The remembered queue preference, including presence versus absence and its exact value, and concurrent changes
  from other windows. A saved value must never be copied into a report or console log.
- The shared player lease, live playback, network/audio activity, timers, and a queue opened while a test waits.
- Test-owned resources on normal completion, cancellation, exception, window close, and partial startup; cleanup
  must use an ownership token and must not close a user's replacement queue. A restoration attempt that could
  overwrite newer owner changes must fail closed instead of writing the old snapshot back.

The boundary must be established **before** an active operation and remain valid through the last cleanup.
A same-window `state().length === 0` check is not a profile isolation proof; nor are a successful `close()` or a
matching session alone. Manual confirmation is not a technical isolation boundary. Any uncertainty is SKIP,
not permission to run. The diagnostic report must not contain URLs, titles, saved preferences, profile paths,
or identities.

## Current evidence and admission

The legacy test has a fake-tested, fail-closed check for a current poster queue, unreadable state and a queue
opened during its initial sampling delay. It rechecks immediately before starting, and avoids claiming an existing
queue was restored. This is defense in depth, **not** isolation: remembered data can still be cleared and other
profile windows are not isolated. The fake replay does not establish Gecko timing, multi-window behavior, or
resource cleanup. Do not expand its mutating scenarios under VQ-8.3 until the boundary and cleanup are implemented
and tested against collision, interruption, late replacement and concurrent writes, and validated separately in a
disposable Zen profile. No such validation has been run here.
