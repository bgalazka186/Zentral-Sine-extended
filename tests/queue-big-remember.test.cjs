'use strict';
/* THE WINDOW REMEMBERS ITS PLACE (6j.4) AND FOLLOWS THE BROWSER WINDOW (6j.5).
 *
 * The enlarged clone has kept `enlarged_position` / `enlarged_width|height` behind
 * `enlarged_remember_position` for several rounds. The queue's big card used CSS variables and
 * forgot everything on close, so "move it into a corner" lasted exactly until the next video.
 * The owner's rule is no new settings, so the card reads and writes the SAME three preferences,
 * gated on the same existing flag -- and the scale travels inside the position object as an
 * extra field the clone's parser ignores.
 *
 * This runs the real geometry block with a fake `Services.prefs` and the shared fake DOM.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const card = fs.readFileSync(path.join(root, 'additional/video/ZentralVideoPreview.uc.js'), 'utf8');
const { document } = require('./helpers/fake-dom.cjs')();
const { functionBlock } = require('./helpers/source-blocks.cjs');
const chatGeometry = functionBlock(card, 'queueChatLayout').text + '\n' + functionBlock(card, 'queueBigVideoBox').text + '\n';

const PREF = 'zen.workspace.zentral.video_preview.';
// Anchored at the next function, so growing the block never silently truncates what is tested.
const start = card.indexOf('const QUEUE_BIG_Z = {');
const end = card.indexOf('function queueBigDragStart(', start);
assert.ok(start > 0 && end > start, 'the geometry block is where this test expects it');
const block = card.slice(start, end);
for (const fn of ['queueBigBounds', 'queueBigStored', 'queueBigRestore', 'queueBigSave',
  'queueBigForget', 'queueBigReset', 'queueBigZoomBy']) {
  assert.ok(block.includes('function ' + fn + '('), 'the block defines ' + fn);
}

const EXPORTS = `
({ queueBigBounds, applyQueueBigRect, queueBigStored, queueBigRestore, queueBigSave,
   queueBigForget, queueBigReset, queueBigZoomBy, queueBigClamp, queueBigClampNow,
   rect: () => queueBigRect, zoom: () => queueBigZoom, place: (r) => { queueBigRect = r; },
   KEEP_X: QUEUE_BIG_KEEP_X, KEEP_Y: QUEUE_BIG_KEEP_Y,
   // A block-scoped let is not visible through the sandbox object; a closure is.
   drag: (v) => { queueBigDrag = v; }, pending: () => queueBigPending })`;

function boot({ flag = false, store = {} } = {}) {
  const prefs = {
    getBoolPref: (k, d = false) => (k in store ? !!store[k] : d),
    getIntPref: (k, d = 0) => (k in store ? Number(store[k]) : d),
    getStringPref: (k, d = '') => (k in store ? String(store[k]) : d),
    setBoolPref: (k, v) => { store[k] = !!v; },
    setIntPref: (k, v) => { store[k] = Number(v); },
    setStringPref: (k, v) => { store[k] = String(v); },
  };
  store[PREF + 'enlarged_remember_position'] = flag;
  const el = document.createElement('div');
  el.setAttribute('data-enlarged', 'true');
  document.documentElement.append(el);
  const scope = {
    window: {
      innerWidth: 1000, innerHeight: 800,
      // A real rAF runs on the next frame, never inline: a clamp that ran inside its own
      // scheduling call would hide the "one pass per frame" bug this models.
      requestAnimationFrame: (fn) => { raf.push(fn); return raf.length; },
      cancelAnimationFrame: (id) => { raf[id - 1] = null; },
    },
    document, Math, Number, JSON, String, Services: { prefs },
    t: (text) => text,
    watchCard: el, watchBrowser: null, queueChatSurface: null, box: el,
    applyQueueZoom() {}, queueVideoSource: () => null, openEnlarged() {},
    watchAudioOnly: false, playQueue: null, disposed: false, QUEUE_ZOOM: { small: 0.5, big: 1 },
  };
  const raf = [];
  const api = vm.runInNewContext(chatGeometry + block + EXPORTS, scope);
  const flush = () => { const due = raf.splice(0); for (const fn of due) fn?.(); };
  const resize = (w, h) => { scope.window.innerWidth = w; scope.window.innerHeight = h; };
  return { api, store, flush, resize, scope };
}
let passed = 0;
const ok = (name) => { passed++; console.log('ok -', name); };

// ---- 1. the flag is the gate, in both directions --------------------------------------------
{
  const off = boot({ flag: false, store: {
    [PREF + 'enlarged_width']: 720, [PREF + 'enlarged_height']: 405,
    [PREF + 'enlarged_position']: '{"version":2,"x":120,"y":90}',
  } });
  assert.equal(off.api.queueBigStored(), null, 'with remembering off, a stored place is not read');
  assert.equal(off.api.queueBigRestore(), false);
  assert.equal(off.api.rect(), null, 'so the card opens centred, as it always did');

  off.api.place({ x: 10, y: 20, w: 500, h: 300 });
  assert.equal(off.api.queueBigSave(), false, 'and a moved card is not written back');
  assert.equal(off.store[PREF + 'enlarged_position'], '{"version":2,"x":120,"y":90}',
    'the clone\'s remembered place is untouched');
  assert.equal(off.store[PREF + 'enlarged_width'], 720);
  ok('remembering off means centred, and never writes');
}

// ---- 2. a remembered place comes back, including the scale ----------------------------------
{
  const on = boot({ flag: true, store: {
    [PREF + 'enlarged_width']: 720, [PREF + 'enlarged_height']: 405,
    [PREF + 'enlarged_position']: '{"version":2,"x":120,"y":90,"zoom":1.3}',
  } });
  assert.equal(on.api.queueBigRestore(), true, 'a stored place is restored on the way in');
  const rect = on.api.rect();
  assert.deepEqual({ x: rect.x, y: rect.y, w: rect.w, h: rect.h },
    { x: 120, y: 90, w: 720, h: 405 }, 'position and size are the stored ones');
  assert.equal(on.api.zoom(), 1.3, 'and the scale travelled with it, under the same flag');
  // A live move outranks a restore: re-entering the big view must not snap it back.
  assert.equal(on.api.queueBigRestore(), false, 'a card already placed is not re-placed');
  ok('the window comes back where it was left, at the size and scale it had');
}

// ---- 3. a place from a bigger screen is clamped, not trusted --------------------------------
{
  const on = boot({ flag: true, store: {
    [PREF + 'enlarged_width']: 4000, [PREF + 'enlarged_height']: 3000,
    [PREF + 'enlarged_position']: '{"version":2,"x":9000,"y":7000}',
  } });
  on.api.queueBigRestore();
  const rect = on.api.rect();
  assert.ok(rect.w <= 1000 - 8 && rect.h <= 800 - 8, 'the size is clamped to this window');
  // Round 9: it is the GRIP BAR that must stay, not merely a corner of the card.
  assert.ok(rect.x <= 1000 - 48 && rect.x > -20, 'the bar stays reachable on the right');
  assert.ok(rect.y + 21 <= 800, 'and the whole bar on the bottom: y=' + rect.y);
  ok('a place remembered on another screen cannot strand the card off screen');
}

// ---- 4. corrupt state is the normal state, not an exception ---------------------------------
{
  for (const stored of ['', 'not json', '[]', 'null', '{"x":"left","y":3}', '{"x":1}']) {
    const on = boot({ flag: true, store: {
      [PREF + 'enlarged_position']: stored,
      [PREF + 'enlarged_width']: 720, [PREF + 'enlarged_height']: 405,
    } });
    assert.equal(on.api.queueBigRestore(), false,
      'a stored value of ' + JSON.stringify(stored) + ' falls back to the default placement');
    assert.equal(on.api.rect(), null);
  }
  // A pref reader that throws is a fresh profile, not a crash on the way into the big view.
  const el = document.createElement('div');
  const throwing = vm.runInNewContext(chatGeometry + block + EXPORTS, {
    window: { innerWidth: 1000, innerHeight: 800 }, document, Math, Number, JSON, String,
    Services: { prefs: {
      getBoolPref() { throw new Error('no such pref'); },
      getIntPref() { throw new Error('no such pref'); },
      getStringPref() { throw new Error('no such pref'); },
    } },
    t: (text) => text, watchCard: el, watchBrowser: null, queueChatSurface: null, box: el,
    applyQueueZoom() {}, queueVideoSource: () => null, openEnlarged() {},
    watchAudioOnly: false, playQueue: null, disposed: false, QUEUE_ZOOM: { small: 0.5, big: 1 },
  });
  assert.equal(throwing.queueBigStored(), null);
  assert.equal(throwing.queueBigRestore(), false, 'a throwing pref reader falls back to the default');
  ok('a corrupt remembered place falls back instead of throwing');
}

// ---- 5. saving round-trips, and the reset really resets ------------------------------------
{
  const on = boot({ flag: true });
  assert.equal(on.api.queueBigSave(), false, 'a card that was never placed stores nothing');
  assert.equal(on.store[PREF + 'enlarged_position'], undefined);

  on.api.place({ x: 40, y: 30, w: 640, h: 360 });
  on.api.queueBigZoomBy(0.1);
  assert.equal(on.api.queueBigSave(), true);
  const saved = JSON.parse(on.store[PREF + 'enlarged_position']);
  assert.deepEqual({ x: saved.x, y: saved.y, zoom: saved.zoom }, { x: 40, y: 30, zoom: 1.1 },
    'the place is saved with the chosen scale');
  assert.equal(on.store[PREF + 'enlarged_width'], 640);
  assert.equal(on.store[PREF + 'enlarged_height'], 360);
  assert.equal(saved.version, 2, 'the same shape the clone writes');

  // A fresh card in a new session comes back to it.
  const again = boot({ flag: true, store: { ...on.store } });
  again.api.queueBigRestore();
  assert.deepEqual({ ...again.api.rect() }, { x: 40, y: 30, w: 640, h: 360 });
  assert.equal(again.api.zoom(), 1.1);

  // Reset means "default place", so the remembered place has to go with it -- otherwise the
  // next open puts the card straight back where it was reset from.
  assert.equal(again.api.queueBigReset(), true);
  assert.equal(again.api.rect(), null, 'the card is back to the default placement');
  assert.equal(again.store[PREF + 'enlarged_position'], '');
  assert.equal(again.store[PREF + 'enlarged_width'], 1280);
  assert.equal(again.store[PREF + 'enlarged_height'], 720);
  const third = boot({ flag: true, store: { ...again.store } });
  assert.equal(third.api.queueBigRestore(), false, 'and the next session opens centred again');
  ok('a placed window is saved, restored, and reset for real');
}

// ---- 6. one preference, two surfaces: the clone still reads what it always read -------------
{
  const enlarge = fs.readFileSync(path.join(root, 'additional/video/controllers/ZentralVideoEnlarge.js'), 'utf8');
  assert.match(enlarge, /P \+ "enlarged_remember_position"/, 'the clone is still gated on the same flag');
  assert.match(enlarge, /P \+ "enlarged_position"/, 'and still reads the same position');
  // The extra field is invisible to it: it reads x/y and ignores the rest.
  assert.match(enlarge, /Number\.isFinite\(p\.x\)[\s\S]{0,80}Number\.isFinite\(p\.y\)/,
    'the clone reads x and y and nothing else, so `zoom` costs it nothing');
  assert.ok(!/video_preview\.enlarged_queue/.test(card), 'no new preference was invented');
  assert.ok(!/video_preview\.enlarged_queue/.test(enlarge), 'no new preference was invented');
  ok('no new setting: the card reuses the clone\'s three preferences');
}

// ---- 7. the window follows the browser window, one pass per frame ---------------------------
{
  const w = boot({ flag: true });
  w.resize(1200, 900);
  w.api.queueBigRestore();
  w.api.place(w.api.queueBigBounds({ x: 600, y: 300, w: 560, h: 400 }));
  w.api.queueBigSave();
  w.api.queueBigClampNow();
  assert.deepEqual({ ...w.api.rect() }, { x: 600, y: 300, w: 560, h: 400 },
    'a card that already fits is not moved by a no-op pass');

  // Regression for the audit's confirmed soft-lock: a 960x540 card at (500,300) was only
  // leniently bounded, leaving 460 px outside a 1000px window and 62% outside at 800px.
  // A resize must fit the entire card whenever its bounded size can fit.
  const strict = boot({ flag: true });
  strict.resize(1600, 900);
  strict.api.place({ x: 500, y: 300, w: 960, h: 540 });
  strict.resize(1000, 700);
  assert.equal(strict.api.queueBigClampNow(), true, 'a shrink applies a strict placement');
  let fitted = strict.api.rect();
  assert.ok(fitted.x >= 4 && fitted.x + fitted.w <= 1000 - 4,
    'the whole card fits after 1600x900 -> 1000x700: ' + JSON.stringify(fitted));
  strict.resize(800, 500);
  assert.equal(strict.api.queueBigClampNow(), true, 'a further shrink applies strict placement');
  fitted = strict.api.rect();
  assert.ok(fitted.x >= 4 && fitted.x + fitted.w <= 800 - 4,
    'the whole card fits after 1000x700 -> 800x500: ' + JSON.stringify(fitted));
  assert.ok(fitted.y >= 4 && fitted.y + fitted.h <= 500 - 4,
    'the whole card fits vertically after the second shrink: ' + JSON.stringify(fitted));

  // The window shrinks to 700 px wide: the card must still be reachable.
  w.resize(700, 500);
  assert.equal(w.api.queueBigClamp(), true, 'a viewport change schedules a clamp');
  assert.equal(w.api.queueBigClamp(), false, 'and a second event in the same frame does not');
  w.flush();
  const small = w.api.rect();
  assert.ok(small.w <= 700 - 8 && small.h <= 500 - 8, 'the size shrinks with the window');
  assert.ok(small.x >= 4 - small.w + w.api.KEEP_X && small.x <= 700 - w.api.KEEP_X,
    'the card stays where it can be grabbed: ' + JSON.stringify(small));
  assert.ok(small.y <= 500 - w.api.KEEP_Y);
  // The clamped place is the stored one, so the next drag does not start off screen.
  assert.equal(JSON.parse(w.store[PREF + 'enlarged_position']).x, Math.round(small.x));

  // Growing the window does not grow the card back: the owner sized it.
  w.resize(1600, 1000);
  w.api.queueBigClampNow();
  assert.deepEqual({ ...w.api.rect() }, { ...small }, 'a bigger window leaves the size alone');

  // A card in each corner keeps a grabbable edge after a shrink to nothing.
  for (const corner of [{ x: 0, y: 0 }, { x: 1599, y: 0 }, { x: 0, y: 999 }, { x: 1599, y: 999 }]) {
    const c = boot({ flag: true });
    c.resize(1600, 1000);
    c.api.place({ x: corner.x, y: corner.y, w: 500, h: 300 });
    c.resize(600, 420);
    c.api.queueBigClampNow();
    const r = c.api.rect();
    const visibleW = Math.min(r.x + r.w, 600) - Math.max(r.x, 0);
    const visibleH = Math.min(r.y + r.h, 420) - Math.max(r.y, 0);
    // The guarantee is the one the source states: a grip's worth of the card AND its head,
    // i.e. something a person can actually grab and reach a control on.
    assert.ok(visibleW >= Math.min(c.api.KEEP_X, r.w) && visibleH >= Math.min(c.api.KEEP_Y, r.h),
      'a corner card keeps a grabbable, usable edge on screen after a shrink: ' + JSON.stringify(r));
    assert.ok(c.api.KEEP_Y >= 32, 'the kept height is a head with a button, not a sliver');
  }

  // Never mid-gesture: re-clamping while the pointer is moving the card fights the pointer.
  const g = boot({ flag: true });
  g.resize(1600, 1000);
  // Placed near the far corner, so a shrink to 600x420 genuinely needs the clamp.
  g.api.place({ x: 1400, y: 900, w: 500, h: 300 });
  g.api.drag({ id: 1, moved: true });
  g.resize(600, 420);
  assert.equal(g.api.queueBigClampNow(), false, 'a gesture in flight is left alone');
  assert.deepEqual({ ...g.api.rect() }, { x: 1400, y: 900, w: 500, h: 300 },
    'and the card keeps the place the drag intends');
  g.api.drag(null);
  assert.equal(g.api.queueBigClampNow(), true, 'once the gesture ends the clamp applies');
  assert.ok(g.api.rect().x <= 600 - g.api.KEEP_X, 'and the card is back on screen');
  ok('the window follows the browser window, without fighting a drag');
}

console.log('queue-big-remember (' + passed + ' passed)');
