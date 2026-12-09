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
- Change: Try a safe import into individual Zentral queue rows first and retain native one-row playback as separate work. A video link containing a playlist must initially play only that video and offer an explicit button to add the full playlist; never silently add it. Reject mixes and keep native mode default off.
- Gate: Individual-row import now offers an explicit trusted-click button for a single video+ordinary playlist link. It requests a public playlist page without cookies or redirects, parses JSON only, checks the playlist ID, refuses ambiguous/unsupported/incomplete pages, and applies the existing 200-entry cap and deduplication without restarting playback. It does not support continuation or bare playlist links yet. Provider format and Zen behavior remain unverified; native mode still requires VQ-9.3.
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

Playlist import research: the YouTube page format is unofficial and may change; continuation requires more work and must not be silently treated as a full list. A September 2026 report describes a newer lockupViewModel response shape (https://github.com/jackwener/OpenCLI/issues/2497); the conservative parser currently rejects unrecognized shapes. The documented IFrame API provides playlist position but does not establish a safe privileged embedding surface or permission to relax the managed player URL gate. No native one-row mode was enabled.

Playlist import owner check (disposable Zen profile): start one public YouTube video link containing an ordinary `PL…` playlist ID. Confirm only that video is initially queued and no playlist request is made until clicking **Add whole playlist**. After the click, check that individual rows are appended without interrupting the active video; duplicates and unavailable rows are counted. Try a playlist with more than one page: it should report that it cannot import it completely rather than silently add only the first page. Provider pages, network access, and this UI have not yet been verified in Zen. Do not share links or video titles in a report.
