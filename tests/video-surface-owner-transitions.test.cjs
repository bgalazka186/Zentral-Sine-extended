'use strict';
// AUD-03 reachability: fake-only control-flow evidence, not a Gecko rendering test.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../additional/video/ZentralVideoPreview.uc.js'), 'utf8');
function section(start, end) {
  const a = source.indexOf(start), b = source.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, 'found section ' + start);
  return source.slice(a, b);
}
for (const audioOnly of [false, true]) {
  for (const sidebarHidden of [false, true]) {
    for (const hasBrowser of [false, true]) {
      const attrs = new Set(), browser = hasBrowser ? {} : null, events = [];
      const card = {
        hasAttribute: n => attrs.has(n),
        setAttribute: n => attrs.add(n),
        removeAttribute: n => attrs.delete(n),
        toggleAttribute(n, on) { if (on) attrs.add(n); else attrs.delete(n); },
        focus() {},
      };
      const context = {
        queueBigControlsAuto: false, watchCard: card, watchBrowser: browser, watchAudioOnly: audioOnly, disposed: false,
        sources: browser ? [{ browser, data: { kind: 'video' } }] : [{ browser: {}, data: { kind: 'video' } }],
        current: null, box: { hidden: sidebarHidden, hasAttribute: () => false },
        openEnlarged() { events.push('open-clone'); }, closeEnlargedAction() {}, select() {},
        queueBigNormalize() {}, watchControls() {}, queueBigAdopt() { events.push('adopt-card'); return true; },
        setQueueTopLayer() {}, queueBigRestore() {}, applyQueueBigRect() {}, applyQueueZoom() {},
        syncBigAvailability() {}, playQueue: { close() {} }, watchFailed() {},
        t: s => s, notifyQueue() {},
      };
      const api = vm.runInNewContext([
        'let queueBigViaPreview = false, queueBigPreviousIndex = -1;',
        section('        function queueVideoSource() {', "        // ---- the big view's own geometry"),
        section('        function setQueueBig(on) {', '        function pushHistory(stack, index) {'),
        '({ setQueueBig, queueVideoSource })',
      ].join('\n'), context);
      assert.equal(api.setQueueBig(true), true, 'Big falls back to the card');
      assert.equal(events.includes('open-clone'), false, `clone cannot open: browser=${hasBrowser}, audio=${audioOnly}, hidden=${sidebarHidden}`);
      assert.equal(events.includes('adopt-card'), true, 'neighbouring card path still executes');
      assert.equal(attrs.has('data-superseded'), false, 'the card is not collapsed by the clone path');
      assert.equal(attrs.has('data-enlarged-via-preview'), false, 'no claim of an enlarged clone');
      assert.equal(!!api.queueVideoSource(), hasBrowser, 'the clone source needs the queue browser');
    }
  }
}
const codeLines = source.split('\n').filter(line => !line.trimStart().startsWith('//')).join('\n');
assert.equal((codeLines.match(/\benterBigPreview\s*\(/g) || []).length, 2,
  'one definition and one call: revisit reachability if another call is added');
console.log('AUD-03: 8 fake control-flow cases passed; clone reachability and Gecko rendering remain unproven');
