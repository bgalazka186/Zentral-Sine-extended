'use strict';
/* EVERY WAY INTO THE BIG VIEW MUST LEAVE THE PLAYLIST REACHABLE.
 *
 * The owner: "track all ways where I could for example click enlarge in audio only mode and it
 * causes the video preview to enlarge and most importantly it causes playlist element to crash
 * or be unavailable."
 *
 * The playlist panel lives on the enlarged PREVIEW card, not on the queue card. So every path
 * that can put the preview into its enlarged state -- the queue's Big button, the double-click
 * on the picture, the playlist's own toggle (which opens the enlarged card it belongs to), the
 * shortcut and the card's own enlarge button -- could previously enlarge a card that the queue
 * had collapsed to its header, leaving the panel attached to a hidden surface: "playlist
 * unavailable". This file enumerates the paths and pins the two rules that make them safe:
 *
 *   1. the queue's big view is the CARD (the embed), and the playlist panel is closed and
 *      hidden there -- it belongs to the sidebar preview);
 *   2. the playlist never opens onto a collapsed card: opening it while the queue owns the
 *      picture must not rely on a surface the queue has hidden.
 */
// A window of N characters is a clock: it "covers the code" only until a comment is added above it, and then it fails
// for a reason that has nothing to do with the rule it checks. These two read a function's BODY, brace-matched.
function bodyOf(source, name) {
  const start = source.indexOf('function ' + name + '(');
  assert.ok(start >= 0, 'the card still defines ' + name);
  let depth = 0;
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error('unbalanced body for ' + name);
}

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const card = fs.readFileSync(path.join(root, 'additional/video/ZentralVideoPreview.uc.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'additional/video/ZentralVideoPreview.css'), 'utf8');
const enlarge = fs.readFileSync(path.join(root, 'additional/video/controllers/ZentralVideoEnlarge.js'), 'utf8');
let passed = 0;
const ok = (name) => { passed++; console.log('ok -', name); };

// ---- 1. the inventory, from the source, not from memory --------------------------------------
{
  // Every writer of the enlarged state. If a new one appears, this list is what to update.
  const openers = [...card.matchAll(/\bopenEnlarged\(\)|openEnlarged\?\.\(\)/g)].length;
  assert.ok(openers >= 2, 'the enlarged preview is opened from more than one place: ' + openers);
  assert.match(card, /function enterBigPreview\(\)/, 'the queue has its own path (enterBigPreview)');
  // The fallback is a few lines below the call, across a comment: 400 characters, not 200.
  assert.match(card, /openEnlarged\?\.\(\);[\s\S]{0,400}setQueueBig\(true\)/,
    'the playlist falls back to the big queue view when there is no preview to enlarge');
  ok('every enlarge entry point is accounted for in the source');
}

// ---- 2. the queue's big view no longer hands the picture to the clone ------------------------
{
  const at = card.indexOf('function setQueueBig(on)');
  const body = card.slice(at, at + 3000);
  assert.match(body, /if \(!watchBrowser && enterBigPreview\(\)\)/,
    'the clone path is only for a queue with no embed: otherwise the embed is the big view');
  ok('clicking Big with an embed playing enlarges the embed, not a hidden preview card');
}

// ---- 3. the playlist panel cannot be stranded on the queue card -----------------------------
{
  // Closed on the way in, closed on teardown, and CSS cannot show it there at all.
  //
  // AUD-02: the window is bounded by the NEXT top-level function, not by a character count. `setQueueBig` grew past the
  // old 3 600-character slice when the move and the promotion were split per direction, and a fixed length made this
  // assertion read a truncated function -- a measurement defect, not a rule change. The rule (the panel is closed when
  // the card enlarges) is untouched.
  const at = card.indexOf('function setQueueBig(on)');
  const end = card.indexOf('function pushHistory(stack, index)', at);
  assert.ok(at > 0 && end > at, 'setQueueBig is bounded by the next top-level function');
  const body = card.slice(at, end);
  assert.match(body, /playQueue\?\.close\(\)/, 'the panel is closed when the card enlarges');
  // Three places leave the big view, and all three matter: the playlist view's own destroy,
  // the card teardown, and the back button in the playlist panel.
  const leaves = [...card.matchAll(/setQueueBig\(false\)/g)].length;
  assert.ok(leaves >= 3, 'the big view is left from every exit, not only one: ' + leaves);
  // Escape leaves it too, and it is the one an owner reaches for first.
  // VQ-3b.3 put a fullscreen step between the key and the card, so the hop is longer than 160 characters: Escape now
  // leaves fullscreen first and the big view second. What must stay true is that the key reaches setQueueBig(false)
  // without jumping anywhere else in between.
  assert.match(card, /event\.key === "Escape"[\s\S]{0,700}setQueueBig\(false\)/,
    'Escape leaves the big view');
  assert.match(card, /event\.key === "Escape"[\s\S]{0,700}queueExitFullscreen\(\)/,
    'and it leaves fullscreen before it leaves the big view');
  assert.match(css, /#zentral-video-watch-queue \.zentral-video-playlist-panel \{ display: none !important; \}/,
    'the panel has no place on the queue card, even from a stale attribute');
  ok('the playlist cannot be left open on a surface that will not show it');
}

// ---- 4. audio only: the big view must still be reachable and must not blank the clone -------
{
  // Audio only draws no queue picture, so the CARD big view would be an empty frame. The
  // playlist's fallback checks that, which is why it is allowed to enlarge at all.
  const at = card.indexOf('function toggleMenu()');
  const body = card.slice(at, at + 700);
  assert.match(body, /openEnlarged\?\.\(\)/, 'the playlist asks for the enlarged preview');
  assert.match(body, /if \(!box\?\.hasAttribute\(["']data-enlarged["']\)\)[\s\S]{0,400}setQueueBig\(true\)/,
    'and falls back when the preview could not enlarge');
  // The reason the fallback matters: audio only collapses the stage in the QUEUE card.
  assert.match(css, /\[data-audio-only\] \.zvp-queue-stage \{ aspect-ratio: auto; height: 0;/);
  ok('audio only cannot strand the playlist on a zero-height card');
}

// ---- 5. the enlarged preview refuses to open onto a hidden picture --------------------------
{
  // The controller's own guard: no picture, no enlarged card -- so no panel on one either.
  assert.match(enlarge, /picture\.hidden/, 'the enlarged card will not open for a hidden picture');
  assert.match(enlarge, /canOpen && !canOpen\(\)/, 'and not when the card says it cannot');
  ok('the enlarged preview refuses a card with nothing to show');
}

// ---- 6. the big view is a window: grip bar, eight edges, and a reset ------------------------
{
  const at = card.indexOf('function mountQueueBigGrips()');
  assert.ok(at > 0, 'the handles are mounted in one place');
  const body = card.slice(at, at + 2000);
  assert.match(body, /\['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'\]/, 'eight edges');
  assert.match(body, /zvp-queue-mover/, 'a grip bar over the head');
  assert.match(body, /queueBigZoomBy\(-QUEUE_BIG_Z\.step\)/, 'smaller');
  assert.match(body, /queueBigZoomBy\(QUEUE_BIG_Z\.step\)/, 'bigger');
  assert.match(body, /queueBigReset/, 'and one press back to the default');
  // The reason it is a grip bar: the picture is a remote browser and eats pointer events.
  assert.match(card, /eats pointer events/, 'the source says why dragging the picture cannot work');
  ok('the big view is movable, resizable and scalable from its frame');
}

// ---- 7. a dragged card can always be grabbed again -----------------------------------------
{
  // The constants sit just above the function, so the slice starts at them.
  const body = card.slice(card.indexOf('const QUEUE_BIG_KEEP_X = 48,'),
    card.indexOf('function applyQueueBigRect()', card.indexOf('function queueBigBounds(next)')));
  // A grip's worth of the card on every side. The height is a head with a button (40 px), not
  // a hairline: 28 px of picture and no toolbar is a card you can see and not use.
  assert.match(body, /const QUEUE_BIG_KEEP_X = 48, QUEUE_BIG_KEEP_Y = 40;/, 'two named constants');
  // The bound is written in terms of the GRIP BAR, not "a corner of the card": the owner could
  // still lose the bar with 48x40 px of card on screen, because the bar lives in the head's
  // top-left ("drag area ... can get stuck outside of window").
  assert.match(body, /const bar = queueBigBarSpan\(\)/, 'the bound reads where the bar is');
  // 16.8: the bar bound is no longer the only one -- the CARD's own body is bounded too, and the two are combined
  // (a 960 px card at 1280 px could keep the bar with 73 px of itself showing and 887 px outside). So the left edge is
  // now the tighter of "bar's left end at the margin" and "the card inside the margin", and the right/bottom edges are
  // a `Math.min` of the bar rule and the card's visible minimum. Both halves are asserted: the bar rule is still there,
  // and the card minimum is what the audit row asked for.
  assert.match(body, /const xMin = Math\.max\(margin - bar\.left, margin\)/, 'the bar cannot leave on the left');
  assert.match(body, /const yMin = margin;/, 'nor above the top');
  assert.match(body, /window\.innerWidth - bar\.left - minVisibleBar/, 'nor past the right with less than a grabbable run of it');
  assert.match(body, /window\.innerHeight - Math\.min\(h, Math\.max\(QUEUE_BIG_KEEP_Y, bar\.height \+ margin\)\)/,
    'nor below the bottom: the bar and a head under it stay inside');
  assert.match(body, /const keepW = Math\.min\(w, Math\.max\(240, minVisibleBar\)\)/,
    'the card body keeps a visible minimum, not just the bar (16.8)');
  assert.match(body, /const keepH = Math\.min\(h, Math\.max\(180, bar\.height \+ margin\)\)/, 'vertically too');
  assert.match(body, /window\.innerWidth - keepW/, 'and that minimum is combined with the bar rule on the right');
  assert.match(body, /window\.innerHeight - keepH/, 'and at the bottom');
  // And the bound is applied on the way in, not only while dragging (6j.5).
  assert.match(card, /function queueBigClampNow\(\)/, 'one function re-applies the bound');
  assert.match(card, /queueBigClampTick = window\.requestAnimationFrame\(queueBigClampNow\)/,
    'coalesced to one pass per frame, because a window drag emits dozens of resizes');
  assert.match(card, /if \(queueBigDrag \|\| queueBigPending\) return false;/,
    'the pass is skipped while a gesture is in flight');
  assert.match(card, /window\.addEventListener\("resize", onBigViewportChange\)/,
    'the window follows the browser window');
  assert.match(card, /compactObserver[\s\S]{0,220}queueBigClamp\(\)/,
    'and a compact-mode squeeze counts as a viewport change');
  ok('a moved card always keeps a grabbable edge on screen, and follows the window');
}
console.log('big-view-paths (' + passed + ' passed)');

// ---- 8. audio only: the Big button must not promise an empty window ------------------------
{
  const at = card.indexOf('function syncBigAvailability()');
  assert.ok(at > 0, 'there is one place that decides whether Big can show anything');
  const body = card.slice(at, at + 1200);
  assert.match(body, /const empty = watchAudioOnly && !!watchBrowser;/,
    'an audio-only queue has no picture to enlarge');
  assert.match(body, /canFallBack = !!\(queueVideoSource\(\)/,
    'unless the preview can draw the clone, which is a picture');
  assert.match(body, /button\.disabled = !allowed/,
    'the button is disabled rather than silently doing nothing');
  assert.match(body, /Audio only: show the picture first/,
    'and it says why, in words the owner can read');
  assert.match(body, /data-big-unavailable/,
    'the card records the state, so CSS and a probe can see it too');
  // And every route that changes the answer has to re-run it.
  assert.match(card, /function setAudioOnly\(on\)[\s\S]{0,700}syncBigAvailability\(\)/,
    'switching audio only re-decides it');
  // The call is at the end of the function, past the placement block: take the function body
  // rather than a fixed number of characters, which is what a growing function breaks.
  const bigAt = card.indexOf('function setQueueBig(on)');
  const bigBody = card.slice(bigAt, card.indexOf('function syncBigAvailability()', bigAt));
  assert.match(bigBody, /syncBigAvailability\(\)/,
    'and so does entering or leaving the big view');
  ok('Big cannot open an empty window in audio only');
}

// ---- 9. the playlist invariant: closed, never merely hidden behind a collapsed host -------
{
  const at = card.indexOf('function playlistHostVisible()');
  assert.ok(at > 0, 'the host rule has one definition');
  const host = card.slice(at, card.indexOf('function syncPlaylistSurface()'));
  assert.match(host, /!box\?\.isConnected/, 'a detached card cannot host the panel');
  assert.match(host, /hasAttribute\('data-enlarged'\)/, 'nor a card that is not enlarged');
  assert.match(host, /hasAttribute\('data-yielded-to-queue'\)/,
    'nor one the queue has collapsed to its header');
  const sync = card.slice(card.indexOf('function syncPlaylistSurface()'));
  const syncBody = sync.slice(0, 700);
  assert.match(syncBody, /ui\.panel\.hidden = true/, 'an orphaned panel is closed, not hidden');
  assert.match(syncBody, /aria-expanded/, 'and the toggle stops claiming it is open');
  assert.match(syncBody, /removeAttribute\('data-playlist-menu'\)/, 'and the host attribute goes with it');

  // Every writer of the yield flag re-checks the invariant.
  const yieldAt = card.indexOf("if (ours) box.setAttribute('data-yielded-to-queue','true')");
  const yieldBlock = card.slice(yieldAt, yieldAt + 900);
  assert.match(yieldBlock, /syncPlaylistSurface\(\)/,
    'the moment the card stops yielding, the panel is re-checked');
  // And the panel is closed before its card is torn down.
  assert.match(bodyOf(card, 'closeWatch'), /playQueue\?\.close\(\)/,
    'the panel is closed while its host still exists');
  ok('no path can leave the playlist open on a surface that is not showing');
}
console.log('big-view-paths (' + passed + ' passed)');
