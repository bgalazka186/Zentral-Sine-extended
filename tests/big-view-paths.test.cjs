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
  const body = card.slice(at, at + 1200);
  assert.match(body, /if \(!watchBrowser && enterBigPreview\(\)\)/,
    'the clone path is only for a queue with no embed: otherwise the embed is the big view');
  ok('clicking Big with an embed playing enlarges the embed, not a hidden preview card');
}

// ---- 3. the playlist panel cannot be stranded on the queue card -----------------------------
{
  // Closed on the way in, closed on teardown, and CSS cannot show it there at all.
  const at = card.indexOf('function setQueueBig(on)');
  const body = card.slice(at, at + 2200);
  assert.match(body, /playQueue\?\.close\(\)/, 'the panel is closed when the card enlarges');
  // Three places leave the big view, and all three matter: the playlist view's own destroy,
  // the card teardown, and the back button in the playlist panel.
  const leaves = [...card.matchAll(/setQueueBig\(false\)/g)].length;
  assert.ok(leaves >= 3, 'the big view is left from every exit, not only one: ' + leaves);
  // Escape leaves it too, and it is the one an owner reaches for first.
  assert.match(card, /event\.key === "Escape"[\s\S]{0,160}setQueueBig\(false\)/,
    'Escape leaves the big view');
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
  const at = card.indexOf('function queueBigBounds(next)');
  const body = card.slice(at, at + 700);
  assert.match(body, /margin - w \+ 48/, 'the card cannot be dragged entirely off the left');
  assert.match(body, /window\.innerWidth - 48/, 'nor the right');
  assert.match(body, /window\.innerHeight - 28/, 'nor the bottom');
  ok('a moved card always keeps a grabbable edge on screen');
}
console.log('big-view-paths (' + passed + ' passed)');
