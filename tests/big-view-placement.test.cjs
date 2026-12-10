'use strict';
/* WHERE THE WINDOW OPENS, AND HOW IT CLOSES (TODO 6j.8 + the owner's round-8 answer).
 *
 * The owner, verbatim: "i rather have it in corner where it was opened, and clicking twice again
 * at same relevant space should turn it off so if i open it by mistake its easy to close, you
 * decide centred and clicking empty player space causes it to go back OR open it above sidebar
 * like we do it in bigpicture in video preview".
 *
 * So: the big view opens where the enlarged preview opens -- bottom of the sidebar's side, one
 * 1280x720 clip scaled to fit, above the sidebar's own buttons -- and the same double-click that
 * opened it closes it. This file pins the placement arithmetic (pure, so it can be evaluated) and
 * the dismissal rules, which are what "easy to close" actually means.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const card = fs.readFileSync(path.join(root, 'additional/video/ZentralVideoPreview.uc.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'additional/video/ZentralVideoPreview.css'), 'utf8');
let passed = 0;
const ok = (name) => { passed++; console.log('ok -', name); };

// Anchored at the next function: a fixed offset went stale the last time this block grew.
function slice(from, to) {
  const a = card.indexOf(from);
  assert.ok(a > 0, 'found ' + from);
  const b = card.indexOf(to, a);
  assert.ok(b > a, to + ' follows ' + from);
  return card.slice(a, b);
}
const placement = slice('const QUEUE_BIG_NOMINAL = {', 'function applyQueueBigRect()');
const body = placement;

function place({ rightSide = false, width = 1600, height = 1000, gapPx = 64, buttonsTop = 0,
  sidebarWidth = 0 } = {}) {
  const scope = {
    window: { innerWidth: width, innerHeight: height },
    Math, Number, String, JSON,
    document: { querySelectorAll: () => (buttonsTop
      ? [{ getBoundingClientRect: () => ({ width: 120, height: 32, top: buttonsTop }) }] : []),
      // The sidebar itself, when the test wants a real one.
      querySelector: (id) => (id === '#tabbrowser-tabs' && sidebarWidth
        ? { getBoundingClientRect: () => ({ width: sidebarWidth }) } : null) },
    Services: { prefs: {
      getBoolPref: (_k, d = false) => rightSide,
      getIntPref: (_k, d = 0) => (d === 64 ? gapPx : d),
    } },
    documentElement: { hasAttribute: () => false, getAttribute: () => null },
  };
  scope.document.documentElement = {
    hasAttribute: (n) => (n === 'zen-right-side' ? rightSide : false),
    getAttribute: () => String(rightSide),
  };
  // queueBigBounds is needed by the default placement; take it and its constants from the real
  // source, WITHOUT the placement block the caller adds afterwards (the constants would clash).
  const bounds = slice('const QUEUE_BIG_KEEP_X = 48', '// WHERE IT OPENS');
  const api = vm.runInNewContext(
    bounds + '\n' + placement + '\n({ queueBigDefaultRect, queueBigSidebarRight })', scope);
  return api;
}
let api = place();
let rect = api.queueBigDefaultRect();

// ---- 1. the window opens where the video lives ---------------------------------------------
{
  api = place({ width: 1600, height: 1000 });
  rect = api.queueBigDefaultRect();
  // Sidebar on the left: the window hugs the left edge, not the middle of the page.
  assert.ok(rect.x <= 16, 'opens against the sidebar side of the window: x=' + rect.x);
  assert.ok(rect.y + rect.h <= 1000 - 40, 'and above the sidebar bottom, not over the toolbar: ' + JSON.stringify(rect));
  assert.ok(rect.w >= 320 && rect.h >= 220, 'a usable size even on a small viewport');
  assert.ok(rect.w <= 1280 && rect.h <= 720 + 74, 'never bigger than the nominal clip: ' + rect.w + '×' + rect.h);

  // Sidebar on the right: mirrored. One preference, two sides, no second default.
  // "by default it is very wide" (owner): 1394 px on a 1920 screen was a wall. On a normal
  // 1920 window the window opens at roughly the sidebar + a picture, not much more.
  api = place({ width: 1920, height: 1080, sidebarWidth: 320 });
  rect = api.queueBigDefaultRect();
  assert.ok(rect.w <= 1000, 'a 1920-wide window opens the big view at <= 1000 px, not 1394: ' + rect.w);
  assert.ok(rect.w >= 620, 'and still wide enough for the picture: ' + rect.w);
  assert.ok(rect.h <= Math.round(1080 * 0.72), 'and at most 72 % of the viewport tall: ' + rect.h);

  const right = place({ width: 1600, height: 1000, rightSide: true }).queueBigDefaultRect();
  assert.ok(right.x + right.w >= 1600 - 16, 'mirrors to the sidebar side when it is on the right: ' + right.x);
  // Both sides get the same vertical rule (the difference can only be a 1 px rounding of the
  // height, because the two calls use different viewport widths in this test).
  const left = place({ width: 1600, height: 1000 }).queueBigDefaultRect();
  assert.ok(Math.abs(right.y - left.y) <= 1,
    'the vertical placement is the same on both sides: ' + right.y + ' vs ' + left.y);
  ok('opens in the sidebar corner, on whichever side the sidebar is');
}

// ---- 1b. THE GRIP BAR CAN NEVER BE THE THING THAT LEAVES THE WINDOW -------------------------
// Owner, round 10: "the drag area on the embedded big picture gets stuck outside of the
// window". The bound used to keep 48x40 px of the CARD on screen and said nothing about the
// bar, which lives in the head's top-left: dragged up or left, the head (and with it every way
// to move the window back) went off screen and only a strip of picture remained. The bound is
// now written in terms of the bar, so this evaluates the REAL `queueBigBounds` against every
// extreme a pointer can produce and asks where the bar ends up. It reads the bar's geometry
// FROM THE STYLESHEET, so the constants in the script cannot drift from the rule that draws it.
{
  const rule = css.slice(css.indexOf('#zentral-video-watch-queue[data-enlarged] .zvp-queue-mover {'));
  const ruleBody = rule.slice(0, rule.indexOf('}'));
  const num = (name) => {
    const m = new RegExp('(?:^|[;{\\s])' + name + ':\\s*(-?\\d+)px').exec(ruleBody);
    assert.ok(m, 'the mover rule declares ' + name + ': ' + ruleBody);
    return Number(m[1]);
  };
  const drawn = { left: num('left'), right: num('right'), height: num('height') };
  const boundsSrc = slice('const QUEUE_BIG_KEEP_X = 48', '// WHERE IT OPENS');
  const spanSrc = slice('function queueBigBarSpan()', 'function queueBigBounds(next)');
  for (const [width, height] of [[1920, 1080], [1280, 800], [800, 600], [600, 420]]) {
    const scope = { window: { innerWidth: width, innerHeight: height }, Math };
    const { queueBigBounds, queueBigBarSpan } = vm.runInNewContext(
      boundsSrc + '\n({ queueBigBounds, queueBigBarSpan })', scope);
    const bar = queueBigBarSpan();
    // The checked copy must COVER the rule: at least as far in on both sides, at least as tall.
    assert.ok(bar.left >= drawn.left, 'queueBigBarSpan.left covers the drawn left inset: ' + bar.left + ' vs ' + drawn.left);
    assert.ok(bar.right >= drawn.right, 'queueBigBarSpan.right covers the drawn right inset: ' + bar.right + ' vs ' + drawn.right);
    assert.ok(bar.height >= drawn.height, 'queueBigBarSpan.height covers the drawn height: ' + bar.height + ' vs ' + drawn.height);
    assert.ok(bar.left - drawn.left <= 4 && bar.right - drawn.right <= 4 && bar.height - drawn.height <= 4,
      'and does not inflate it into a different layout: ' + JSON.stringify({ bar, drawn }));

    const barBox = (r) => ({
      left: r.x + drawn.left, right: r.x + r.w - drawn.right,
      top: r.y, bottom: r.y + drawn.height,
    });
    const inputs = [
      { x: -5000, y: -5000, w: 900, h: 540 }, { x: 9999, y: 9999, w: 900, h: 540 },
      { x: 9999, y: -9999, w: 900, h: 540 }, { x: -9999, y: 9999, w: 900, h: 540 },
      { x: 0, y: 0, w: 160, h: 120 }, { x: 9999, y: 9999, w: 160, h: 120 },
      { x: -9999, y: -9999, w: 160, h: 120 }, { x: 300, y: 200, w: 5000, h: 5000 },
      { x: 40, y: 40, w: 960, h: 540 },
    ];
    for (const input of inputs) {
      const r = queueBigBounds(input);
      const box = barBox(r);
      // A GRABBABLE RUN OF IT, not merely one pixel: the clamp promises min(run, 60) px.
      const run = Math.max(0, r.w - drawn.left - drawn.right);
      const need = Math.min(run, 60);
      const tag = width + 'x' + height + ' ' + JSON.stringify(input) + ' -> ' + JSON.stringify(r);
      // VERTICALLY the bar is whole: its head row and the scale trio next to it never leave
      // the top or the bottom, which is what "the drag area is stuck outside the window" meant.
      assert.ok(box.top >= 0, 'the bar starts inside the top edge: ' + tag);
      assert.ok(box.bottom <= height, 'and ends inside the bottom edge: ' + tag);
      // HORIZONTALLY its left end (where the grip dots start) is always on screen, and so is
      // a grabbable run of it: the bar is long and the window may be narrower than the card,
      // so "the whole bar" is not a bound one can keep -- "a run of it you can press" is.
      assert.ok(box.left >= 0, 'the bar starts inside the left edge: ' + tag);
      assert.ok(box.left <= width, 'and the bar is not entirely off to the right: ' + tag);
      const overlap = Math.min(box.right, width) - Math.max(box.left, 0);
      assert.ok(overlap >= Math.min(need, run) - 1,
        'a grabbable run of the bar is inside the window (' + Math.round(overlap) + ' px, need ' +
        Math.min(need, run) + '): ' + tag);
      // And the card itself is not a sliver: at least the run of bar plus its own left margin.
      assert.ok(Math.min(r.x + r.w, width) - Math.max(r.x, 0) >= Math.min(need, run),
        'the card keeps at least the grabbable run on screen: ' + tag);
      // 16.8 (audit G1: "the queue card can sit mostly outside the window"). The bar rule above keeps a way to
      // MOVE the window; it says nothing about the window being visible. At 1280 px with a 960 px card the old
      // bound allowed x = 1207, so 887 px of the card -- the picture and the whole toolbar -- was outside, with
      // 73 px and the bar showing. The card's own body must keep a usable minimum inside the viewport.
      const visibleW = Math.min(r.x + r.w, width) - Math.max(r.x, 0);
      const visibleH = Math.min(r.y + r.h, height) - Math.max(r.y, 0);
      assert.ok(visibleW >= Math.min(r.w, 240) - 1,
        'at least min(card width, 240 px) of it is on screen horizontally (' + Math.round(visibleW) + '): ' + tag);
      assert.ok(visibleH >= Math.min(r.h, 180) - 1,
        'and at least min(card height, 180 px) vertically (' + Math.round(visibleH) + '): ' + tag);
    }
  }
  ok('the grip bar is inside the window at every extreme the drag can produce');
}

// ---- 2. it fits, and it never covers the sidebar's own buttons ------------------------------
{
  // A small window: the clip scales down instead of hanging off the edge.
  for (const [w, h] of [[1920, 1080], [1280, 800], [900, 600], [640, 480]]) {
    const r = place({ width: w, height: h }).queueBigDefaultRect();
    assert.ok(r.x >= 4 && r.x + r.w <= w - 4, 'fits horizontally at ' + w + '×' + h + ': ' + JSON.stringify(r));
    assert.ok(r.y >= 4 && r.y + r.h <= h - 4, 'fits vertically at ' + w + '×' + h + ': ' + JSON.stringify(r));
    assert.ok(r.w >= 320 && r.h >= 220, 'and stays usable at ' + w + '×' + h);
  }
  // The sidebar's bottom buttons move the window up rather than being covered.
  const lifted = place({ width: 1600, height: 1000, buttonsTop: 900 }).queueBigDefaultRect();
  const plain = place({ width: 1600, height: 1000 }).queueBigDefaultRect();
  assert.ok(lifted.y < plain.y, 'a button row near the bottom pushes the window up: ' +
    lifted.y + ' vs ' + plain.y);
  assert.ok(lifted.y + lifted.h <= 900, 'and the window ends above it');
  ok('the default placement always fits, and clears the sidebar buttons');
}

// ---- 2b. A WINDOW RESIZE MOVES THE WINDOW; IT NEVER RESTARTS THE PICTURE -------------------
// Owner, round 10: "resizing window with it on is very laggy" (resizing the embed itself is
// fine). Two different `resize` listeners sat on this card: the queue's own one-frame clamp,
// and the preview's wake, which mounts, re-checks visibility and wakes the capture pipeline on
// every event. With the big window open, each event was a capture pass for a picture the
// viewer was in the middle of resizing. The preview's wake now stands down while the queue's
// big window is open, exactly as it already did for the enlarged clone.
{
  const at = card.indexOf('const onVisibilityWake = (event) => {');
  assert.ok(at > 0, 'the preview wake is where this test expects it');
  const body = card.slice(at, card.indexOf('window.addEventListener("sizemodechange", onBigViewportChange)', at));
  assert.match(body, /if \(event\?\.type === "resize" &&\s*\n?\s*\(box\?\.hasAttribute\("data-enlarged"\) \|\|\s*\n?\s*watchCard\?\.hasAttribute\("data-enlarged"\)\)\)\s*\n?\s*return;/,
    'a resize while either enlarged surface is open does not wake the capture pipeline');
  assert.match(body, /if \(event\?\.type === "resize" && watchCard\?\.hasAttribute\("data-window-resizing"\)\)\s*\n?\s*return;/,
    'and neither does the window manager own resize of the big window');
  // The clamp itself stays one pass per frame: a window drag emits dozens of events.
  const clamp = card.slice(card.indexOf('function queueBigClamp()'), card.indexOf('function queueBigForget()'));
  assert.match(clamp, /if \(queueBigClampTick !== null\) return false;/, 'a burst is coalesced');
  assert.match(clamp, /requestAnimationFrame\(queueBigClampNow\)/, 'into one frame');
  // And nothing on the clamp path measures the layout before it writes: one rect read per pass.
  const now = card.slice(card.indexOf('function queueBigClampNow()'), card.indexOf('function queueBigClamp()'));
  assert.ok(!/getBoundingClientRect/.test(now), 'the clamp never re-measures the card it is placing');
  console.log('ok - a window resize is one frame of placement, and it does not restart the picture');
}

// ---- 2c. 16.12: entering the card's fullscreen is not a resize of a placed window -----------
// Owner: "big video embeded in fullscreen is verry verry laggy". Three things ran on the one native switch:
//   1. `queueBigClamp` -> `applyQueueBigRect()`, which re-reads the layout and writes four custom properties that
//      resize the `<browser>` -- while the card is 100vw/100vh and its own CSS `!important` already owns every one of
//      those values;
//   2. `ZentralVideoEnlarge`'s `sizemodechange` listener, whose `windowResize()` sets `data-window-resizing` and, 160 ms
//      later, calls `apply()` on the CLONE -- a surface that is not on screen when a queue card is what entered
//      fullscreen (the clone may not even exist);
//   3. the queue's own CSS-switch path, which is the one that is actually needed.
// Only (3) should remain. A fullscreen card has no placement to keep: entering remembers the rect and drops
// `data-big-moved`, and leaving restores it, so any write here is a reflow of the picture mid-transition.
{
  const now = card.slice(card.indexOf('function queueBigClampNow()'), card.indexOf('function queueBigClamp()'));
  assert.ok(now.indexOf('function queueBigClampNow()') >= 0, 'the clamp pass is where this test expects it');
  assert.match(now, /hasAttribute\('data-enlarged-fullscreen'\)/,
    'the clamp stands down while the card is fullscreen (16.12)');
  const standDown = now.slice(now.indexOf("hasAttribute('data-enlarged-fullscreen')"), now.indexOf("hasAttribute('data-enlarged-fullscreen')") + 260);
  assert.match(standDown, /return false/, 'and it returns without placing anything');

  // The clone's resize listener must know the queue owns the surface. It is mounted with no way to ask today, so the
  // requirement is that the controller asks: either through `deps` or through the card on screen.
  const enlarge = fs.readFileSync(path.join(root, 'additional/video/controllers/ZentralVideoEnlarge.js'), 'utf8');
  const resizeAt = enlarge.indexOf('listen(window, "sizemodechange"');
  assert.ok(resizeAt > 0, 'the clone listens to the native fullscreen switch');
  const resize = enlarge.slice(resizeAt, resizeAt + 900);
  assert.match(resize, /queueOwnsThisSwitch\(\)/,
    'and asks whether the QUEUE card is the surface that switched, not just whether the clone is open');
  assert.match(resize, /else if \(opened && !queueOwnsThisSwitch\(\)\) windowResize\(\)/,
    'skipping its own reflow (and its 160 ms apply()) in that case: ' + resize);
  const predicate = enlarge.slice(enlarge.indexOf('function queueOwnsThisSwitch()'),
    enlarge.indexOf('function close()', enlarge.indexOf('function queueOwnsThisSwitch()')));
  assert.match(predicate, /getElementById\("zentral-video-watch-queue"\)/,
    'it reads the queue card itself, not a new dependency that could drift from it');
  assert.match(predicate, /data-enlarged-fullscreen/);
  console.log('ok - 16.12: the native fullscreen switch is one CSS state, not three reflows');
}

// ---- 3. the placement is derived, so a resize re-derives it --------------------------------
{
  const at = card.slice(card.indexOf('function queueBigClampNow()'), card.indexOf('function queueBigClamp()'));
  assert.match(at, /if \(!queueBigRect\) \{ applyQueueBigRect\(\); return true; \}/,
    'a window still in its default place is re-placed on resize, not clamped in place');
  ok('a default-placed window follows the viewport');
}

// ---- 4. the second double-click closes it ---------------------------------------------------
{
  const dbl = slice('function bindQueueDoubleClick()', 'function setQueueBig(');
  assert.match(dbl, /const big = card\.hasAttribute\('data-enlarged'\)/, 'the handler knows the state');
  assert.match(dbl, /if \(!big\)[\s\S]{0,320}setQueueBig\(true\)/, 'closed -> double-click opens');
  assert.match(dbl, /setQueueBig\(false\)/, 'open -> double-click closes');
  // It must never fire from a real control, and it must work from the frame the owner grabs.
  assert.match(dbl, /closest\?\.\('button,input,select'\)/, 'never from a button or a field');
  assert.match(dbl, /\.zvp-queue-mover, \.zvp-queue-grip/, 'the grip bar and edges are dismissal space too');
  assert.match(dbl, /\.zvp-queue-bigscale/, 'except the scale trio, which has its own three actions');
  // A drag must not eat the double-click: preventDefault on pointerdown cancels dblclick.
  const start = slice('function queueBigDragStart(', 'function queueBigDragMove(');
  assert.ok(!/event\.preventDefault\(\)/.test(start),
    'starting a drag does not cancel the compatibility mouse events a dblclick needs');
  assert.match(start, /NOT preventDefault here|not preventDefault/, 'and the reason is written down');
  ok('the same double-click both opens and closes the window');
}

// ---- 5. and the handles look like something you can press ---------------------------------
{
  // After audit 2.2 the queue tint and corner knobs follow the actual ring grips, not card hover:
  // a pointer over the remote picture cannot reach those HTML siblings and must not advertise them.
  assert.match(css, /:has\(\.zvp-queue-grip:hover\)::before[\s\S]{0,200}opacity: 1/,
    'hovering an actual ring grip draws its frame');
  assert.match(css, /\.zvp-queue-grip:hover/, 'and reveals the corner knobs only when a grip is hovered');
  assert.match(css, /radial-gradient\(circle, color-mix\(in srgb, currentColor 55%/, 
    'the grip bar shows a row of dots, like the panel handle');
  assert.match(css, /data-big-moving\][^{]*::before|data-big-moving\] \.zvp-queue-grip/,
    'the handles stay visible while dragging');
  // Still hairline: the knobs are 2 px strokes on a 12 px hit area, not chrome.
  const knob = css.slice(css.indexOf('[data-edge="nw"] { border-top-width'));
  assert.match(knob.slice(0, 120), /border-top-width: 2px/, 'the knob is a 2 px stroke');
  ok('the handles are visible on hover and while grabbing, and stay thin');
}

console.log('big-view-placement (' + passed + ' passed)');
