# Video and Notes integration details

### VQ-7.1 · Queue links from Notes
- Change: Offer Add to queue, Play next and queue all eligible links in a block from the Notes link menu.
- Gate: Notes menu/selection contract is restricted; do not invent an event.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-7.2 · Notes play-embeds count
- Change: Show playable count and a disabled reason in the Notes play-embeds menu.
- Gate: Needs the restricted Notes menu and eligibility contract.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-7.3 · Use Notes link labels
- Change: Prefer a parsed link label to a generic video title for noteWatchEntries.
- Gate: Notes embed-label parsing contract is restricted.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-7.4 · Notes playlist round-trip
- Change: Round-trip titles with brackets, slashes, pipes, emoji, newlines and long titles through the real playlist writer and reader.
- Gate: Writer and reader are in the restricted Notes monolith.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-8.1 · Video zoom persistence
- Change: Check whether queue embed zoom leaks to ordinary same-origin tabs and correct only if confirmed.
- Gate: Use tests/console/video-zoom-persistence-probe.js in a disposable queue and same-origin/container tabs; queue close may clear remembered data.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-8.3 · Safe live Video checks
- Change: Extend the live Video check for autoplay, handoff and queue operations without destructive preference changes.
- Gate: Existing start can clear remembered data; use disposable Zen profiles only until isolation/restoration is proven.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-8.4 · Complete queue documentation
- Change: Document completed queue behavior, retaining the one-slot and one-clock guarantees.
- Gate: Wait for the relevant bug rows and live evidence; do not document unverified behavior as complete.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-9.1 · Native YouTube playlist input
- Change: If safe, support opt-in native playlist IDs with a tightly gated allow-list; reject mixes and keep default off.
- Gate: Requires VQ-9.3 safe isolated surface and reviewed provider interface.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-9.2 · Native playlist queue behavior
- Change: Represent a native playlist as one row and avoid advancing on each internal video end.
- Gate: Depends on VQ-9.3 and VQ-9.1; no unsupported URL-gate bypass.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-9.3 · Native playlist capability check
- Change: Find a safe way to check playlist position and length without bypassing player URL restrictions.
- Gate: Current actor exposes no list position and current player rejects videoseries/list; this does not prove impossibility.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.
