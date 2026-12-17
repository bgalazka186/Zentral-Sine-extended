'use strict';
// U04: holding Shift while resizing the Big window keeps the picture exactly 16:9, plus only the UI the window reserves.
// Arithmetic and source contract only (the real pointer drag needs Gecko); the real queueBigVideoBox is lifted, so the lock
// is measured against the box it must agree with, not against a copy of its formulas.
const fs = require('node:fs'), assert = require('node:assert/strict'), vm = require('node:vm');
const src = fs.readFileSync(process.env.VCL_BIG_SOURCE || 'additional/video/ZentralVideoPreview.uc.js', 'utf8');
function lift(name) {
  const start = src.indexOf('        function ' + name + '('); assert.ok(start >= 0, name + ' exists');
  let depth = 0;
  for (let i = src.indexOf('{', start); i < src.length; i++) {
    if (src[i] === '{') depth++; else if (src[i] === '}' && !--depth) return src.slice(start, i + 1);
  }
  throw new Error('unbalanced ' + name);
}
const api = vm.runInNewContext(['queueChatLayout', 'queueBigVideoBox', 'queueBigLockedHeight', 'queueBigLockedWidth', 'queueBigShiftRect'].map(lift).join('\n')
  + '\nconst __real = queueBigVideoBox; let __calls = 0; queueBigVideoBox = (...a) => { __calls++; return __real(...a); };'
  + '\n({ box: __real, height: queueBigLockedHeight, width: queueBigLockedWidth, rect: queueBigShiftRect, calls: () => __calls, reset: () => { __calls = 0; } })', { Math, Number });
const ctx = (over = {}) => ({ chat: false, aux: 'below', wide: false, auto: true, maxW: 2552, maxH: 1432, ...over });

// 1. No letterbox: at the locked height the picture is as wide as the width allows; one step shorter it is not.
for (const auto of [true, false]) for (const chat of [false, true]) for (const w of [320, 480, 640, 800, 1000, 1280, 1700]) {
  const c = ctx({ auto, chat });
  const cap = api.box(w, c.maxH, chat, 'below', false, auto).width;
  const h = api.height(w, c);
  const b = api.box(w, h, chat, 'below', false, auto);
  assert.ok(b.width >= cap - 0.5, `w=${w} auto=${auto} chat=${chat}: locked height ${h} gives picture ${b.width}, cap ${cap}`);
  assert.ok(Math.abs(b.width * 9 / 16 - b.height) < 0.01, 'the picture itself is 16:9');
  if (h > 121) assert.ok(api.box(w, h - 2, chat, 'below', false, auto).width < cap - 0.5, `w=${w}: ${h} is the least height, not a larger one`);
}

// 2. The exact numbers, by hand. Auto mode reserves nothing: 24 px side frame, 34 px top frame. Controls shown: 190 px more.
assert.equal(api.height(800, ctx({ auto: true })), 471, '(800-24) * 9/16 + 34 = 470.5');
assert.equal(api.height(800, ctx({ auto: false })), 664, '(800-18) * 9/16 + 34 + 190 = 663.9');

// 3. A wider window never asks for a shorter one.
let last = 0;
for (let w = 200; w <= 2400; w += 40) { const h = api.height(w, ctx()); assert.ok(h >= last, `monotonic at ${w}`); last = h; }

// 4. Driven by the height it is the inverse: the widest window whose locked height still fits.
for (const h of [200, 300, 500, 800, 1200]) {
  const c = ctx(), w = api.width(h, c);
  assert.ok(w >= 160);
  if (w > 160 && w < c.maxW) { assert.ok(api.height(w, c) <= h, `h=${h}: ${w} fits`); assert.ok(api.height(w + 1, c) > h, `h=${h}: ${w + 1} would not, so ${w} is exact`); }
}

// 4b. The faster search is still exact in every arrangement: the width it returns always fits, and one pixel wider does not
// (where the arrangement flips, the locked height jumps, so "a boundary" is the only promise that can be made there).
for (const auto of [true, false]) for (const chat of [false, true]) {
  const c = ctx({ auto, chat });
  for (let h = 130; h <= 1432; h += 31) {
    const w = api.width(h, c);
    assert.ok(w === 160 || api.height(w, c) <= h, `auto=${auto} chat=${chat} h=${h}: ${w} fits`);
    assert.ok(w === c.maxW || api.height(w + 1, c) > h, `auto=${auto} chat=${chat} h=${h}: ${w + 1} does not`);
  }
}

// 5. Anchoring: the edge that is not dragged stays; a west/north edge keeps its opposite side where it was.
const s0 = { x: 100, y: 200, w: 800, h: 471 };
{ const r = api.rect(s0, 'w', { w: 700, h: 471 }, ctx());
  assert.equal(r.x + r.w, s0.x + s0.w, 'west edge: the right side stays'); assert.equal(r.y, s0.y); assert.equal(r.w, 700); assert.equal(r.h, api.height(700, ctx())); }
{ const r = api.rect(s0, 'e', { w: 900, h: 471 }, ctx());
  assert.equal(r.x, s0.x); assert.equal(r.y, s0.y); assert.equal(r.w, 900); assert.equal(r.h, api.height(900, ctx())); }
{ const r = api.rect(s0, 'n', { w: 800, h: 300 }, ctx());
  assert.equal(r.y + r.h, s0.y + s0.h, 'north edge: the bottom stays'); assert.equal(r.x, s0.x); assert.ok(r.h <= 300 && api.height(r.w, ctx()) === r.h); }
{ const r = api.rect(s0, 'se', { w: 1000, h: 100 }, ctx());
  assert.equal(r.w, 1000, 'a corner follows the width'); assert.equal(r.h, api.height(1000, ctx())); }

// 6. Limits: never larger than the viewport allows, and the picture is still unletterboxed after the clamp.
{ const c = ctx({ maxW: 1000, maxH: 400 });
  for (const edge of ['e', 'se', 's', 'w']) {
    const r = api.rect(s0, edge, { w: 1900, h: 1100 }, c);
    assert.ok(r.h <= 400 && r.w <= 1000, `${edge}: ${r.w}x${r.h} inside the limits`);
    assert.ok(api.height(r.w, c) <= r.h + 1, `${edge}: no letterbox after the clamp`);
  } }

// 7. COST. The lock runs once per animation frame, so it has a budget in picture-size evaluations, measured here by
// counting the real calls (a timing assertion would be a coin flip on a loaded machine). A side edge is one search; a top or
// bottom edge is a search inside a search.
// The usual arrangement (no chat) has a closed form that two evaluations confirm; a side chat falls back to a search.
for (const [chat, auto, budgets] of [[false, true, { e: 10, w: 10, se: 10, s: 40, n: 40 }], [false, false, { e: 10, w: 10, se: 10, s: 40, n: 40 }],
                                      [true, false, { e: 20, w: 20, se: 20, s: 140, n: 140 }]]) {
  for (const [edge, budget] of Object.entries(budgets)) {
    api.reset(); api.rect(s0, edge, { w: 1234, h: 777 }, ctx({ auto, chat }));
    assert.ok(api.calls() <= budget, `${edge} chat=${chat} auto=${auto}: ${api.calls()} picture-size evaluations per frame (budget ${budget})`);
  }
}
api.reset(); for (let i = 0; i < 200; i++) api.rect(s0, 's', { w: 800 + i, h: 300 + i * 3 }, ctx({ auto: false }));
assert.ok(api.calls() <= 200 * 40, 'a long vertical drag stays inside the same per-frame budget');

// 8. WHERE it runs. The pointer handler fires per POINTER event, the frame callback once per frame: the search must not be in
// the first. The handler only records that Shift is held; `queueBigTakePending` resolves it for the frame, the no-rAF
// fallback and the end of the gesture.
const move = lift('queueBigDragMove'), take = lift('queueBigTakePending'), end = lift('queueBigDragEnd');
assert.doesNotMatch(move, /queueBigShiftRect|queueBigLocked|queueBigBounds\(\{ x: 0/, 'no search in the per-pointer-event handler');
assert.match(move, /queueBigLock = queueBigDrag\.edge && event\.shiftKey === true \? \{ s0, edge: queueBigDrag\.edge \} : null;/);
assert.match(move, /queueBigRect = queueBigTakePending\(\);\s*applyQueueBigRect\(\);\s*\}\);/, 'the frame callback resolves it');
assert.match(move, /else if \(queueBigTick === null\) \{ queueBigRect = queueBigTakePending\(\)/, 'so does the no-rAF fallback');
assert.match(end, /if \(queueBigPending\) queueBigRect = queueBigTakePending\(\);/, 'and the end of the gesture, so the final rect is locked too');
assert.match(take, /queueBigShiftRect\(lock\.s0, lock\.edge/);
assert.match(move, /if \(queueBigDrag\.edge\.includes\('e'\)\) w = s0\.w \+ dx;/, 'the free resize arithmetic is untouched');
// behaviour of the real take function, with the clamp stubbed to the viewport limits
{
  const run = (state) => vm.runInNewContext(['queueBigShiftRect', 'queueBigLockedHeight', 'queueBigLockedWidth', 'queueBigVideoBox', 'queueChatLayout', 'queueBigTakePending'].map(lift).join('\n')
    + '\n({ take: queueBigTakePending, state: () => ({ pending: queueBigPending, lock: queueBigLock }) })',
    { Math, Number, queueBigBounds: (r) => ({ ...r, w: Math.min(r.w, 2552), h: Math.min(r.h, 1432) }), queueChatSurface: null,
      watchCard: { getAttribute: () => 'below', hasAttribute: (n) => n === 'data-big-controls-auto' }, ...state });
  const free = { x: 100, y: 200, w: 900, h: 300 };
  const a = run({ queueBigPending: free, queueBigLock: null });
  assert.equal(JSON.stringify(a.take()), JSON.stringify(free), 'no lock: the free rect, untouched'); assert.equal(JSON.stringify(a.state()), JSON.stringify({ pending: null, lock: null }));
  const b = run({ queueBigPending: free, queueBigLock: { s0, edge: 'e' } });
  const r = b.take();
  assert.equal(r.w, 900); assert.equal(r.h, api.height(900, ctx()), 'lock: the height is the locked one'); assert.equal(JSON.stringify(b.state()), JSON.stringify({ pending: null, lock: null }), 'both are cleared');
}
console.log('video-big-shift-resize (8 groups passed)');
