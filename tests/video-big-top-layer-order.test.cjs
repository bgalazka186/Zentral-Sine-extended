'use strict';
/* AUD-02 (audit 2026-12-07): the Big card must be MOVED FIRST and promoted to the top layer SECOND.
 *
 * Evidence for the order is in the tree itself: the preview's own big picture (controllers/ZentralVideoEnlarge.js,
 * `open()`) calls root.moveBefore(box) and only then box.showPopover(). `setQueueBig()` does the opposite
 * (setQueueTopLayer(true) -> showPopover(), then queueBigAdopt()). Removing/moving an element that is showing a popover
 * closes it per the HTML popover rules, so on the non-atomic fallback the card ends up in the host with
 * popover="manual" but NOT open, and queueBigNormalize() (which reads the attribute) believes the top layer is on.
 *
 * Fake rule modelled (certain per spec): a plain removal/insertion of an open popover closes it.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const file = fs.readFileSync(path.join(__dirname, '..', 'additional/video/ZentralVideoPreview.uc.js'), 'utf8');
function slice(from, to) {
  const a = file.indexOf(from); assert.ok(a > 0, 'found ' + from);
  const b = file.indexOf(to, a); assert.ok(b > a, to + ' follows ' + from);
  return file.slice(a, b);
}
let moveLog = [];
function make(id) {
  const el = { id, children: [], parentNode: null, isConnected: true, style: { setProperty() {}, getPropertyValue: () => '' },
    get nextSibling() { const s = el.parentNode?.children || []; return s[s.indexOf(el) + 1] || null; },
    contains(n) { for (let x = n; x; x = x.parentNode) if (x === el) return true; return false; },
    querySelector: () => null, remove() { if (el.parentNode) el.parentNode.children = el.parentNode.children.filter((c) => c !== el); el.parentNode = null; },
  };
  const put = (c, b) => { c.remove(); const at = b ? el.children.indexOf(b) : -1; if (at < 0) el.children.push(c); else el.children.splice(at, 0, c); c.parentNode = el; };
  // Both plain insertions are logged by name, so "the move came first" is measurable on the fallback path too.
  el.appendChild = (c) => { moveLog.push('appendChild'); c.closePopoverIfOpen?.(); put(c, null); return c; };
  el.insertBefore = (c, b) => { moveLog.push('insertBefore'); c.closePopoverIfOpen?.(); put(c, b); return c; };
  el.append = el.appendChild;
  return el;
}
function world({ atomic }) {
  const html = make('html'), sidebar = make('navigator-toolbox'), card = make('card'), host = make('zentral-video-big-host');
  html.appendChild(sidebar); sidebar.appendChild(card); html.appendChild(host);
  const attrs = new Map(); const log = moveLog = [];
  Object.assign(card, {
    attrs, _pop: false,
    setAttribute(n, v) { attrs.set(n, String(v)); }, getAttribute(n) { return attrs.has(n) ? attrs.get(n) : null; },
    hasAttribute(n) { return attrs.has(n); }, toggleAttribute(n, on) { if (on) attrs.set(n, ''); else attrs.delete(n); },
    removeAttribute(n) { attrs.delete(n); }, focus() {},
    matches(s) { return s === ':popover-open' ? card._pop : false; },
    showPopover() { card._pop = true; log.push('show@' + (card.parentNode?.id)); },
    hidePopover() { card._pop = false; log.push('hide'); },
    closePopoverIfOpen() { card._pop = false; },
  });
  if (atomic) { host.moveBefore = (c, b) => { log.push('moveBefore'); const was = c._pop; host.children.push(c); c.remove?.call(c); c.parentNode = host; host.children = host.children.filter((x) => x !== c); host.children.push(c); c._pop = was; }; }
  const document = { documentElement: html, body: null, getElementById: (id) => (id === 'zentral-video-big-host' ? host : null), createElement: () => host };
  const warnings = [];
  const scope = { queueBigControlsAuto: false, watchCard: card, box: { parentNode: sidebar }, document, disposed: false,
    console: { warn() {}, log() {} }, t: (s) => s, watchFailed: (m) => warnings.push(m), watchLease: null, notifyQueue() {},
    watchBrowser: null, watchControls() {}, enterBigPreview: () => false, leaveBigPreview: () => false,
    queueBigRestore() {}, applyQueueBigRect() {}, applyQueueZoom() {}, syncBigAvailability() {}, playQueue: { close() {} },
    window: { ZentralMediaPlayer: { preserveAcrossMoves: () => true } }, setTimeout, clearTimeout, JSON, Math, String, Number, Object };
  const api = vm.runInNewContext(
    slice('        // VQ-3b.1', '        function setQueueBig(on) {') + '\n' +
    slice('        function setQueueBig(on) {', '        function pushHistory(stack, index) {') + '\n({ setQueueBig, queueBigNormalize })', scope);
  return { api, card, host, log, warnings };
}
for (const atomic of [false, true]) {
  const name = atomic ? 'moveBefore available' : 'moveBefore missing (fallback insertion)';
  const w = world({ atomic });
  w.api.setQueueBig(true);
  assert.equal(w.card.parentNode, w.host, name + ': the card is in the host');
  assert.equal(w.card.matches(':popover-open'), true,
    'AUD-02 (' + name + '): the card must be an OPEN popover once it is in the host; log=' + w.log.join(' > '));
  // The order, stated as positions and checked FIRST: the first placement comes before the first promotion. A test that
  // only asserts "both happened" passes on the old order too, because the old order also moved and also showed.
  const movedAt = Math.max(w.log.indexOf('moveBefore'), w.log.indexOf('insertBefore'), w.log.indexOf('appendChild'));
  const shownAt = w.log.findIndex((e) => /^show@/.test(e));
  assert.ok(movedAt >= 0 && shownAt > movedAt,
    'AUD-02 (' + name + '): the move must come FIRST and the promotion second; log=' + w.log.join(' > '));
  assert.ok(w.log.some((e) => e === 'show@zentral-video-big-host'),
    'AUD-02 (' + name + '): and showPopover() must run once the card is in the host (preview order); log='
    + w.log.join(' > '));
  assert.ok(movedAt >= 0 && shownAt > movedAt,
    'AUD-02 (' + name + '): the move must come FIRST and the promotion second; log=' + w.log.join(' > '));
  assert.deepEqual(w.warnings.filter((m) => /not in the top layer/.test(m)), [],
    'AUD-02 (' + name + '): a card that IS open must not be reported as missing its layer');
  console.log('ok -', name);
}

// AUD-02, second half: the NORMALIZER must ask `:popover-open`, not the attribute. A card whose popover was closed by a
// move (exactly what the old order did) reads as "asked" and "not open" -- a window with no top layer. The old code
// compared `getAttribute('popover') === 'manual'` and concluded the promotion was done.
{
  const w = world({ atomic: true });
  w.host.moveBefore(w.card, null);            // where the old order left it: in the host...
  w.card.setAttribute('popover', 'manual');   // asked for the top layer...
  w.card.setAttribute('data-enlarged', '');   // and it is a window
  assert.equal(w.card.matches(':popover-open'), false, 'the fixture starts with the popover CLOSED by a move');
  const changed = w.api.queueBigNormalize();
  assert.equal(changed, true, 'normalize repaired something');
  assert.equal(w.card.matches(':popover-open'), true,
    'AUD-02: an enlarged card that asked for the top layer but is not open must be put back in it; '
    + 'warnings=' + w.warnings.join(' | '));
  console.log('ok - AUD-02: the normalizer reads :popover-open, so a closed popover is restored');
}

// AUD-02, third part: the way OUT keeps the same order -- the card returns to the sidebar first, then the layer goes.
{
  const w = world({ atomic: true });
  w.api.setQueueBig(true);
  w.log.length = 0;
  w.api.setQueueBig(false);
  const returnedAt = Math.max(w.log.indexOf('moveBefore'), w.log.indexOf('insertBefore'), w.log.indexOf('appendChild'));
  const hiddenAt = w.log.indexOf('hide');
  assert.ok(returnedAt >= 0, 'the way out moved the card; log=' + w.log.join(' > '));
  assert.ok(hiddenAt === -1 || hiddenAt > returnedAt,
    'AUD-02: the card returns to the sidebar BEFORE its layer is dropped; log=' + w.log.join(' > '));
  assert.equal(w.card.matches(':popover-open'), false, 'and it is out of the top layer afterwards');
  console.log('ok - AUD-02: the exit order is move, then drop the layer');
}
