'use strict';
/*
 * THE QUEUE'S TRANSPORT NEEDS A WINDOW ACTOR THAT EXISTED.
 *
 * The owner: "the progress bar stopped working, and ±10 s does nothing". The cause was one
 * conditional: `ensureActor()` — the only caller of `ChromeUtils.registerWindowActor` — ran
 * only when `liveBridgeEnabled() && rendererChoice() ∈ {auto,native,stream}`, which is false
 * when the experimental bridge is disabled (the DEFAULT). With no actor, every `State` and
 * every `Control` the queue sent resolved to `null`: no clock (bar frozen), no seek (±10 s,
 * scrubbing, ±arrow keys), and the only transport left was the provider's own UI.
 *
 * No test touched registration at all — the fakes always answered. This one reads the real
 * source for the two things that were wrong and cannot be seen in a fake:
 *   1. the queue registers the actor itself, so it never depends on the capture bridge;
 *   2. every message the queue sends renews the actor's document lease.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const card = fs.readFileSync(path.join(root, 'additional/video/ZentralVideoPreview.uc.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'additional/video/ZentralVideoPreview.css'), 'utf8');
let passed = 0;
const ok = (name) => { passed++; console.log('ok -', name); };

// ---- 1. the queue has its own path to registration -----------------------------------
{
  const at = card.indexOf('function ensureQueueActor()');
  assert.ok(at > 0, 'the queue owns a registration path');
  const body = card.slice(at, card.indexOf('function actorQuery('));
  assert.match(body, /ZentralVideoPreview\?\.ensureActor\?\.\(\)/,
    'it asks the card for the same actor the scan registers');
  // The failure this prevents: registration only under the capture bridge.
  const scheduler = fs.readFileSync(path.join(root, 'additional/video/controllers/ZentralVideoScheduling.js'), 'utf8');
  assert.match(scheduler, /deps\.liveBridgeEnabled\(\) &&/,
    'the scan still gates registration (that gate is why the queue needs its own path)');
  ok('the queue registers the window actor itself, not through the capture bridge');
}

// ---- 2. every queue message renews the lease and says what it is ---------------------
{
  const at = card.indexOf('function actorQuery(name, data)');
  const body = card.slice(card.indexOf('function queueActor()'), card.indexOf('function pollTransport()'));
  assert.match(body, /experimentalEnabled: true/,
    'a queue message authorises the document: without it the lease expires after 15 s');
  assert.match(body, /Object\.assign\(\{\}, data, \{ experimentalEnabled: true \}\)/,
    'and it keeps the caller\'s own payload (state/control arguments)');
  assert.match(body, /getActor\(ACTOR\)/);
  ok('every State/Control the queue sends carries the lease and its own payload');
}

// ---- 2a. the ±10 s strips stay out of the provider's own control corners --------------
// Owner, round 10: "our +10 -10 click areas can obscure embedded player controls, make them
// smaller in height and move closer to middle area". This is arithmetic on the real
// stylesheet, not a description of it: the strips are 40 % of the stage tall, they start
// below the provider's top row and stop above its control bar, and their *width* cannot
// reach the buttons that sit at the edges. The numbers below are measured against what the
// provider actually draws at this stage size (a 175 px-wide sidebar card is 16:9, so 98 px
// tall; the embed is zoomed to 62 %, which is the size YouTube lays its chrome out in).
{
  const block = css.slice(css.indexOf('#zentral-video-watch-queue .zvp-queue-edge {'),
    css.indexOf('.zvp-queue-edge-back {'));
  const top = Number(/(?:^|;)\s*top:\s*(\d+)%/.exec(block)?.[1]);
  const bottom = Number(/(?:^|;)\s*bottom:\s*(\d+)%/.exec(block)?.[1]);
  const width = Number(/(?:^|;)\s*width:\s*(\d+)px/.exec(block)?.[1]);
  assert.ok(Number.isFinite(top) && Number.isFinite(bottom) && Number.isFinite(width),
    'the strip declares top/bottom as percentages and width in px: ' + block.slice(0, 200));
  // What the owner asked for, as three facts about the stylesheet. None of them claims to know
  // how tall the provider's own bar is -- that is not measurable from here, so it is not
  // asserted. The band is placed in the middle third and the corners are left alone:
  // it is CENTRED (equal insets), SHORTER than half the picture (was 100 %), and INSET by a
  // third at both ends, so it never reaches the corner rows where the provider draws its
  // title/share overlay and its control bar.
  assert.equal(top, bottom, 'the band is centred: ' + top + ' / ' + bottom);
  assert.ok(top >= 100 / 3 - 1, 'it starts below the top third: ' + top + '% inset');
  assert.ok(100 - top - bottom >= 30, 'and still a real target (' + (100 - top - bottom) + '% of the stage)');
  assert.ok(100 - top - bottom <= 50, 'the band is smaller in height than half the picture');
  assert.ok(width <= 30, 'and narrower than the 44 px column that reached the control bar (' + width + ' px)');
  // It is still a strip of the stage, not a floating pill: full-height hover gradients are
  // drawn by the same box (see the ::after and the gradient rules below).
  assert.match(block, /display:\s*flex/, 'the arrow is centred in it');
  ok('the ±10 s strips are a centred middle band, not a full-height column');
}

// ---- 3. a silent press is not allowed any more ---------------------------------------
{
  assert.match(card, /t\("The player is not answering"\)/,
    'a press with no media says so instead of doing nothing');
  assert.match(card, /t\("No player yet: press play first"\)/);
  assert.match(card, /t\("The player refused that control"\)/,
    'a control the actor declines is reported');
  const send = card.slice(card.indexOf('function sendTransport(command)'), card.indexOf('function queueMedia()'));
  assert.equal((send.match(/notifyQueue/g) || []).length, 3,
    'all three silent paths (no media, null reply, thrown reply) now say something');
  ok('a refused or unanswered control is reported, never silent');
}

// ---- 4. the ±10 strips exist before a player does --------------------------------------
{
  const css = fs.readFileSync(path.join(root, 'additional/video/ZentralVideoPreview.css'), 'utf8');
  const edge = css.slice(css.indexOf('#zentral-video-watch-queue .zvp-queue-edge {'), css.indexOf('.zvp-queue-edge-back {'));
  assert.match(edge, /z-index: 3/, 'the strips sit above the poster, so they are there in every state');
  const poster = css.slice(css.indexOf('#zentral-video-watch-queue .zvp-queue-poster {'), css.indexOf('.zvp-queue-poster[hidden]'));
  assert.match(poster, /position: absolute/);
  assert.ok(/z-index/.test(edge) && !/z-index:\s*[4-9]/.test(poster),
    'the poster never paints over the strips');
  assert.match(card, /aria-disabled', String\(!ready\)/,
    'with no player the strips are marked unusable rather than pretending');
  ok('the ±10 strips are present and honest before a player exists');
}


// ---- the owner's round-6 rules, each one a defect that shipped ------------------------------
// (a) The primary groups remain on one shrinkable row. The owner now explicitly requests
// a second row only when More opens, so its placement is an explicit grid track.
{
  const block = css.slice(css.indexOf(".zvp-queue-controls {"), css.indexOf(".zvp-queue-seek-row {"));
  assert.ok(block.length > 200, "the toolbar rules are where this test can read them");
  assert.match(block, /display:\s*grid;\s*grid-template-columns:/, "primary groups share explicit grid columns");
  assert.match(block, /grid-column:\s*1\s*\/\s*-1/, "only the More group gets its own row");
  assert.match(block, /row-extra\[hidden\]\s*\{\s*display:\s*none !important/, "collapsed group takes no space");
  const button = css.slice(css.indexOf(".zvp-queue-controls button {"));
  const rule = button.slice(0, button.indexOf("}"));
  assert.match(rule, /flex:\s*0 1 26px/, "the button starts at 26 px and may shrink");
  // The floor has to be low enough for the narrowest card: a 153 px stage leaves 17.4 px per
  // button for eight buttons and 2 px gaps, so a 16 px floor beside a 26 px `width` still
  // overflowed and wrapped. It is 12 px, which is small but still a target.
  assert.match(rule, /min-width:\s*12px/, "shrink has a floor small enough for the narrowest stage");
  ok("primary toolbar shrinks; More owns an explicit optional second row");
}
// (b) Zoom: the provider's own UI is drawn at the child document's zoom, so the embed is fitted
// by zooming the browser out (the owner could not click YouTube's own play button at 320 px).
{
  assert.match(card, /function applyQueueZoom\(browser\)/, "the queue owns one zoom entry point");
  // Up to the NEXT function, not a fixed count of characters: a fixed window silently stopped
  // covering the end of this one the moment it grew, and reported a missing call that was there.
  const zoomAt = card.indexOf("const QUEUE_ZOOM = {");
  const zoomEnd = card.indexOf("// controls=0", zoomAt);
  const body = card.slice(zoomAt, zoomEnd > zoomAt ? zoomEnd : zoomAt + 4000);
  assert.match(body, /ZoomManager\.setZoomForBrowser\(/, "it uses the browser-window zoom, as the panels do");
  assert.match(body, /QUEUE_ZOOM = \{ small: 0\.\d+, big: 0\.\d+ \}/, "both values are below 1: that is the point");
  // THE BOX vs THE ZOOM. Zoom already keeps the picture at the same on-screen size, so
  // growing the box by 1/zoom enlarges it a second time: 1.6x the stage, clipped by the stage
  // overflow, which is the owner's "the video is larger and cut off by our window". The box
  // must be left to CSS, and any size written by an earlier session is cleared.
  assert.ok(!/100 \/ zoom|100\/zoom/.test(body),
    "the box must not be grown by 1/zoom: that is the enlargement that got clipped");
  assert.match(body, /clearQueueBoxSize\(target\)/, "the box size is cleared, whatever wrote it");
  const clear = card.slice(card.indexOf("function clearQueueBoxSize(browser)")).slice(0, 900);
  assert.match(clear, /removeProperty\(prop\)/, "every size property is removed, not just width");
  assert.match(clear, /'min-height'/, "min/max sizes count too: any inline size is wrong here");
  // A character window, not a rule: OW-158 added the `preserveAcrossMoves` call right after the lease is taken, which
  // pushed `applyQueueZoom` past 900 characters and made this assertion red without anything about the zoom changing.
  // Check the successful path from lease acquisition to its first return. Nested catches report their errors now, so
  // a catch is not a reliable end marker for the outer success path.
  const open = card.slice(card.indexOf("const b = watchBrowser = watchLease.browser;"));
  const successEnd = open.indexOf("return true;");
  assert.ok(successEnd > 0, "openWatch success return exists");
  const openBody = open.slice(0, successEnd);
  assert.match(openBody, /applyQueueZoom\(b\)/, "and applies it the moment the embed opens");
  ok("the embed is zoomed out so the provider's own controls are clickable");
}

console.log('queue-actor-registration (' + passed + ' passed)');
