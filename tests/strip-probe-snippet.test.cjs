'use strict';
/* tools/console/strip-probe.js answers the owner's report — "stop and the back/forward
 * buttons are still visible over the picture" — from the live window, because that report
 * arrived as DOM and no test in this tree can see the real one.
 *
 * A probe that cannot tell a correct window from a broken one is worse than no probe, so it
 * is replayed here against both. The fake computes styles the way a browser does for the
 * two cases that matter: a strip the card hid, and one left un-hidden under the queue.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'tools', 'console', 'strip-probe.js'), 'utf8');

function world({ yielded = true, stripsHidden = true } = {}) {
  const style = (display, opacity, content) => ({ display, opacity, content, pointerEvents: 'auto' });
  const make = (cls, { hidden, box, own, glyph }) => ({
    className: cls, hidden,
    classList: { contains: (name) => cls.split(' ').includes(name) },
    getBoundingClientRect: () => box,
    _style: own, _before: glyph,
  });
  const wide = { left: 0, top: 0, width: 60, height: 200 };
  const none = { left: 0, top: 0, width: 0, height: 0 };
  const back = make('zentral-video-preview-skip zentral-video-preview-skip-back', {
    hidden: stripsHidden,
    box: stripsHidden ? none : wide,
    // Hidden is display:none and no glyph; un-hidden is the 22 % zone the owner saw.
    own: stripsHidden ? style('none', '0', 'none') : style('flex', '1', 'none'),
    glyph: stripsHidden ? style('none', '0', 'none') : style('inline', '1', '"‹"'),
  });
  const forward = make('zentral-video-preview-skip zentral-video-preview-skip-forward', {
    hidden: stripsHidden,
    box: stripsHidden ? none : wide,
    own: stripsHidden ? style('none', '0', 'none') : style('flex', '1', 'none'),
    glyph: stripsHidden ? style('none', '0', 'none') : style('inline', '1', '"›"'),
  });
  const html = { attrs: new Map(), hasAttribute(k) { return this.attrs.has(k); }, setAttribute(k, v) { this.attrs.set(k, String(v)); } };
  const preview = {
    attrs: new Map([['data-yielded-to-queue', 'true']].filter(() => yielded)),
    hasAttribute(k) { return this.attrs.has(k); },
    querySelector: (sel) => (sel.includes('.zentral-video-preview-picture') ? picture : null),
    querySelectorAll: (sel) => (sel.startsWith('.zentral-video-preview-picture') ? [back, forward] : []),
  };
  const picture = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 300, height: 200 }) };
  const queue = { hidden: false, getBoundingClientRect: () => ({ left: 0, top: 0, width: 300, height: 240 }),
    querySelectorAll: () => [] };
  const document = {
    getElementById: (id) => (id === 'zentral-video-preview' ? preview : id === 'zentral-video-watch-queue' ? queue : null),
    querySelector: () => null,
    elementFromPoint: () => null,
  };
  const lines = [];
  const console = { log: (...args) => lines.push(args.join(' ')) };
  const getComputedStyle = (node) => node._style;
  getComputedStyle.withPseudo = true;
  const pseudo = (node) => node._before;
  // `getComputedStyle(node, '::before')` must answer the glyph, not the button.
  const styleFn = (node, sel) => (sel === '::before' ? pseudo(node) : node._style);
  return { scope: { document, console, getComputedStyle: styleFn }, lines, html };
}

const run = (scope) => vm.runInNewContext(src, scope);

{
  const { scope, lines } = world();
  run(scope);
  const report = lines.join('\n');
  assert.match(report, /RESULT: \d+ ok, 0 problems/, report);
  assert.match(report, /yielded-to-queue = true/);
  assert.match(report, /0 sidebar strip\(s\) are still drawn while the queue owns the picture/);
  console.log('ok - a card that yielded reports no strip over the queue picture');
}
{
  // The exact shape the owner pasted: strips present, not hidden, 22 % wide, glyph painted.
  const { scope, lines } = world({ yielded: true, stripsHidden: false });
  run(scope);
  const report = lines.join('\n');
  assert.match(report, /RESULT: \d+ ok, [1-9]\d* problems/, report);
  assert.match(report, /2 sidebar strip\(s\) are still drawn while the queue owns the picture/);
  assert.match(report, /zentral-video-preview-skip-back is drawn/, 'it names which strip is on the picture');
  console.log('ok - the owner\'s shape is reported as a problem, with the strip names');
}
{
  // A card that owns the slot may show its own two strips; that is not a problem.
  const { scope, lines } = world({ yielded: false, stripsHidden: false });
  run(scope);
  const report = lines.join('\n');
  assert.match(report, /the card owns the slot/);
  assert.match(report, /RESULT: \d+ ok, 0 problems/, report);
  console.log('ok - the card\'s own strips are not reported while it owns the slot');
}
// The big-picture report, exactly: the arrows were the button's TEXT (« and »), and the
// play/pause layer sat above the strips so a click never reached them.
{
  const textWorld = world({ yielded: false, stripsHidden: false });
  const document = textWorld.scope.document;
  const items = document.getElementById('zentral-video-preview').querySelectorAll('.zentral-video-preview-picture');
  for (const strip of items) strip.textContent = strip.className.includes('back') ? '«' : '»';
  // Every point of the picture answers with the hit layer, as the real z-order did.
  document.elementFromPoint = () => ({ className: 'zentral-video-enlarge-hit', localName: 'div' });
  run(textWorld.scope);
  const report = textWorld.lines.join('\n');
  assert.match(report, /paints its own text "«"/, 'a non-hover-gated arrow is called out');
  assert.match(report, /paints its own text "»"/);
  assert.match(report, /RESULT: \d+ ok, [1-9]\d* problems/, report);
  console.log('ok - painted arrows and a covering hit layer are both reported');
}
assert.match(src, /document\.elementFromPoint/, 'the probe asks what is really on top, not what the CSS says');
assert.ok(!/\.pause\(|\.play\(|prefs|setBoolPref/.test(src.replace(/\/\/.*$/gm, '')),
  'the probe only reads: it never pauses, seeks or writes a preference');
console.log('strip-probe-snippet (5 passed)');
