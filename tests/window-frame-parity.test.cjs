'use strict';
/* TWO SURFACES, ONE WINDOW (TODO 6j.7, the cheap first step of P1).
 *
 * The owner: "make embedded video big mode more in line with video preview one -- being able to
 * move it around smoothly across screen, and make its borders and unnecessary elements small".
 *
 * There are two enlarged surfaces and they were written by two different hands:
 *   - the enlarged PREVIEW card (the native clone), handles `.zentral-video-enlarge-*`, driven by
 *     controllers/ZentralVideoEnlarge.js;
 *   - the enlarged QUEUE card (the embed), handles `.zvp-queue-*`, driven by the preview module.
 * They are one thing to the owner, so they have to be one thing in the stylesheet too: the same
 * hairline frame, the same eight thin edges, the same "nothing over the picture" rule. This file
 * pins that, so a future change to either surface cannot silently give the owner two windows
 * that behave differently again. Contract update (audit 2.2): the queue's embedded player needs
 * a 12 px padding ring because its remote <browser> composites over HTML siblings; the clone is
 * a local preview and stays ring-free. Both surfaces must keep all eight resize handles active.
 * It deliberately does NOT require identical class names -- what must match is what the owner
 * sees and can grab.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const css = fs.readFileSync(path.join(root, 'additional/video/ZentralVideoPreview.css'), 'utf8');
const enlarge = fs.readFileSync(path.join(root, 'additional/video/controllers/ZentralVideoEnlarge.js'), 'utf8');
let passed = 0;
const ok = (name) => { passed++; console.log('ok -', name); };

// Every `#selector { ... }` rule body, by selector prefix, so a rule is read as a whole.
// Comments are stripped from the selector: a `/* ... */` above a rule belongs to the rule and
// must not be read as part of its name (it made an exact selector match fail once already).
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .map((m) => ({ selector: m[1].replace(/\/\*[\s\S]*?\*\//g, '').trim(), body: m[2] }))
  .filter((r) => /zentral-video/.test(r.selector));
const ruleFor = (needle) => rules.filter((r) => r.selector.includes(needle));

// ---- 1. both surfaces are framed the same way ----------------------------------------------
{
  // All the rules that style the ELEMENT itself (not a descendant), merged: a window can add
  // its frame in one rule and its placement in another and still be one window.
  const frameFor = (id) => rules
    .filter((r) => new RegExp('^#zentral-video-' + id + '(?:#zentral-video-' + id + ')?\\[data-enlarged\\](?:\\[[a-z-]+\\])*$').test(r.selector))
    .map((r) => r.body).join('\n');
  const preview = frameFor('preview');
  const queue = frameFor('watch-queue');
  assert.ok(preview.length > 100 && queue.length > 100, 'both enlarged surfaces have their own rules');

  assert.match(preview, /position:\s*fixed/, 'preview: the big view is a window, not a modal');
  assert.match(queue, /position:\s*fixed/, 'queue: the big view is a window, not a modal');
  for (const [name, body] of [['preview', preview], ['queue', queue]]) {
    assert.match(body, /border(?:-width)?:\s*(?:1px solid|1px)/, name + ': a hairline frame, not chrome');
    assert.match(body, /box-shadow:/, name + ': the same lifted-off-the-page language');
    assert.match(body, /z-index:\s*\d{4,}/, name + ': above the page, below nothing else');
    assert.match(body, /!important/, name + ': a user sheet, so appearance presets cannot win');
    // Nothing bigger than a hairline-plus-a-few-pixels: "borders and unnecessary elements small".
    assert.ok(!/border(?:-width)?:\s*(?:[2-9]|\d\d+)px/.test(body), name + ': never a thick bezel');
    // The queue alone needs a real ring so its HTML grips do not overlap the remote browser.
    if (name === 'preview') assert.ok(!/padding:\s*\d+px/.test(body), 'preview: remains ring-free');
  }
  assert.match(queue, /padding:\s*8px\s*!important/, 'queue: a grip-sized (8 px) hit-test ring, PIP-like');
  ok('both enlarged surfaces carry a hairline frame; the embedded queue has its required grip ring');
}

// ---- 2. eight edges on both, and they are thin ----------------------------------------------
{
  const sides = ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'];
  // A surface may split one edge rule into "where it is" and "what it looks like"; what must not
  // happen is an edge going missing. So the check reads the set of edges each surface covers,
  // not the number of rules.
  const cover = (found) => {
    const set = new Set();
    for (const r of found) for (const m of r.selector.matchAll(/data-edge="([a-z]+)"/g)) set.add(m[1]);
    return set;
  };
  const previewFound = ruleFor('.zentral-video-enlarge-resize[data-edge=');
  const queueFound = ruleFor('.zvp-queue-grip[data-edge=');
  const previewEdges = previewFound;
  const queueEdges = queueFound;
  for (const [name, found, covered] of [['preview', previewEdges, cover(previewEdges)],
    ['queue', queueEdges, cover(queueEdges)]]) {
    for (const s of sides) assert.ok(covered.has(s), name + ': the ' + s + ' edge exists');
    assert.equal(covered.size, sides.length, name + ': no edge is invented or missing');
    // "borders and unnecessary elements small": every edge rule that sizes one stays thin.
    for (const r of found) {
      const w = /(?:^|[\s;])width:\s*(\d+)px/.exec(r.body)?.[1];
      const h = /(?:^|[\s;])height:\s*(\d+)px/.exec(r.body)?.[1];
      const size = Math.max(Number(w || 0), Number(h || 0));
      if (!size) continue; // a rule that only tints a corner carries no size
      assert.ok(size > 0 && size <= 14,
        name + ': an edge is hittable but not chrome (' + r.selector + ' → ' + size + 'px)');
    }
  }
  ok('both windows are resized from eight thin edges');
}

// ---- 3. nothing handles the picture itself --------------------------------------------------
{
  // The queue card: the grip bar sits on the HEAD, never over the stage.
  const mover = rules.find((r) => /\.zvp-queue-mover$/.test(r.selector));
  assert.ok(mover, 'the queue card has its grip bar');
  assert.match(mover.body, /top:\s*0/, 'and it is on the top edge, over the head');
  assert.ok(!/bottom:|inset:\s*0/.test(mover.body), 'not stretched over the stage');
  assert.ok(!/height:\s*(?:1\d\d|[2-9]\d\d)px/.test(mover.body), 'not a full-height drag layer');
  // The clone: its drag zone is the picture, which the embed cannot use (a remote <browser>
  // composites above HTML). That asymmetry is real; hiding it would be worse than naming it.
  assert.match(enlarge, /zentral-video-enlarge-hit/, 'the clone drags from its hit zone');
  assert.match(css, /\.zentral-video-enlarge-hit\[hidden\]/, 'and can be hidden when it would lie');
  ok('no handle sits over the middle of the picture');
}

// ---- 4. and the handles are actually there when enlarged ------------------------------------
{
  // A later "hide it unless hovering" rule must not leave the owner with nothing to grab.
  for (const name of ['zvp-queue-grip', 'zvp-queue-mover', 'zvp-queue-bigscale']) {
    const shown = rules.filter((r) => r.selector.includes(name) && /display:\s*(block|flex)/.test(r.body));
    assert.ok(shown.some((r) => r.selector.includes('[data-enlarged]')),
      name + ' is shown on the enlarged card, not only on hover');
  }
  const resize = rules.filter((r) => r.selector.includes('.zentral-video-enlarge-resize') && /display:\s*block/.test(r.body));
  assert.ok(resize.length > 0, 'the clone\'s resize handles are display:block when enlarged');
  ok('every handle exists while the window is open');
}

// ---- 4b. remote-browser grips stay outside its surface; preview grips survive auto-hide -----
{
  const queueGrip = rules.find((r) => r.selector === '#zentral-video-watch-queue[data-enlarged] .zvp-queue-grip');
  assert.ok(queueGrip, 'the embedded player has a dedicated grip rule');
  assert.match(queueGrip.body, /pointer-events:\s*auto/, 'queue grips actively receive pointer events');
  const ring = rules.find((r) => r.selector === '#zentral-video-watch-queue[data-enlarged]');
  assert.match(ring.body, /padding:\s*8px\s*!important/, 'the ring exceeds the six-pixel edges and reaches the corners');
  assert.match(css, /:has\(\.zvp-queue-grip:hover\)::before/, 'queue tint appears only when a ring grip is actually hovered');
  assert.doesNotMatch(css, /data-enlarged\]:hover \.zvp-queue-grip/, 'picture hover does not advertise dead handles');

  // The clone's handles are appended directly to the card, not inside the auto-hidden controls
  // container. That keeps their hit targets live when hover controls set pointer-events:none.
  const appendControls = enlarge.indexOf('box.append(controls)');
  const appendHandle = enlarge.indexOf('box.append(handle)');
  assert.ok(appendControls >= 0 && appendHandle > appendControls,
    'clone resize handles are direct card children alongside controls');
  assert.doesNotMatch(enlarge.slice(appendHandle, appendHandle + 120), /controls\.append/,
    'resize handles are not children of the auto-hidden controls');
  ok('the remote player has a real grip ring and the clone grips stay active during auto-hide');
}

// ---- 5. the card keeps the parts the owner asked for ---------------------------------------
{
  // Smaller / Fit / Bigger: one press back to the default, without a menu.
  const scale = rules.find((r) => /\[data-enlarged\] \.zvp-queue-bigscale$/.test(r.selector));
  assert.ok(scale, 'the queue card has its scale trio');
  assert.match(scale.body, /top:/, 'in the corner of the head');
  assert.match(scale.body, /opacity:/, 'and quiet until the pointer is on the window');
  assert.match(css, /\[data-enlarged\]:hover[^{]*\.zvp-queue-bigscale[\s\S]{0,80}opacity:\s*1/,
    'it comes back on hover: small, not missing');
  const card = fs.readFileSync(path.join(root, 'additional/video/ZentralVideoPreview.uc.js'), 'utf8');
  assert.match(card, /queueBigZoomBy\(-QUEUE_BIG_Z\.step\)/, 'smaller');
  assert.match(card, /queueBigZoomBy\(QUEUE_BIG_Z\.step\)/, 'bigger');
  assert.match(card, /queueBigReset/, 'fit');
  ok('the card keeps grip bar, scale trio and reset');
}

console.log('window-frame-parity (' + passed + ' passed)');
