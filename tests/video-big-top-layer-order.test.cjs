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
function make(id) {
  const el = { id, children: [], parentNode: null, isConnected: true, style: { setProperty() {}, getPropertyValue: () => '' },
    get nextSibling() { const s = el.parentNode?.children || []; return s[s.indexOf(el) + 1] || null; },
    contains(n) { for (let x = n; x; x = x.parentNode) if (x === el) return true; return false; },
    querySelector: () => null, remove() { if (el.parentNode) el.parentNode.children = el.parentNode.children.filter((c) => c !== el); el.parentNode = null; },
  };
  const put = (c, b) => { c.remove(); const at = b ? el.children.indexOf(b) : -1; if (at < 0) el.children.push(c); else el.children.splice(at, 0, c); c.parentNode = el; };
  el.appendChild = (c) => { c.closePopoverIfOpen?.(); put(c, null); return c; };
  el.insertBefore = (c, b) => { c.closePopoverIfOpen?.(); put(c, b); return c; };
  el.append = el.appendChild;
  return el;
}
function world({ atomic }) {
  const html = make('html'), sidebar = make('navigator-toolbox'), card = make('card'), host = make('zentral-video-big-host');
  html.appendChild(sidebar); sidebar.appendChild(card); html.appendChild(host);
  const attrs = new Map(); const log = [];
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
  const scope = { watchCard: card, box: { parentNode: sidebar }, document, disposed: false, console: { warn() {}, log() {} }, t: (s) => s,
    watchBrowser: null, watchControls() {}, enterBigPreview: () => false, leaveBigPreview: () => false,
    queueBigRestore() {}, applyQueueBigRect() {}, applyQueueZoom() {}, syncBigAvailability() {}, playQueue: { close() {} },
    window: { ZentralMediaPlayer: { preserveAcrossMoves: () => true } }, setTimeout, clearTimeout, JSON, Math, String, Number, Object };
  const api = vm.runInNewContext(
    slice('        // VQ-3b.1', '        function setQueueBig(on) {') + '\n' +
    slice('        function setQueueBig(on) {', '        function pushHistory(stack, index) {') + '\n({ setQueueBig })', scope);
  return { api, card, host, log };
}
for (const atomic of [false, true]) {
  const name = atomic ? 'moveBefore available' : 'moveBefore missing (fallback insertion)';
  const w = world({ atomic });
  w.api.setQueueBig(true);
  assert.equal(w.card.parentNode, w.host, name + ': the card is in the host');
  assert.equal(w.card.matches(':popover-open'), true,
    'AUD-02 (' + name + '): the card must be an OPEN popover once it is in the host; log=' + w.log.join(' > '));
  assert.ok(w.log.some((e) => e === 'show@zentral-video-big-host'),
    'AUD-02 (' + name + '): showPopover() must run AFTER the move (preview order); log=' + w.log.join(' > '));
  console.log('ok -', name);
}
