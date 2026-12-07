'use strict';
// AUD-03 diagnostic, intentionally red: it seeds a clone state that the current
// Big button cannot reach. Run explicitly with node --test. Not a regression
// test: see video-surface-owner-transitions.test.cjs and the rejected index row.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../../additional/video/ZentralVideoPreview.uc.js'), 'utf8');

function section(start, end) {
  const a = source.indexOf(start);
  const b = source.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, 'source section exists: ' + start);
  return source.slice(a, b);
}

test('clone → card: opening the embed must not leave attributes for a vanished clone', () => {
  const attrs = new Set(['data-superseded', 'data-enlarged-via-preview']);
  const events = [];
  const card = {
    querySelector() { return this; },
    hasAttribute(name) { return attrs.has(name); },
    setAttribute(name) { attrs.add(name); },
    removeAttribute(name) { attrs.delete(name); },
  };
  let cloneVisible = true;
  let cardClock = 10;
  const browser = { classList: { add() {} }, setAttribute() {} };
  const context = {
    watchCard: card, watchAudioOnly: false, watchYouTubeControls: false,
    watchLease: null, watchBrowser: null, watchState: {}, Services: {},
    cleanPlayerSrc: x => x, queuePublishPlayback() {}, queueVideoId: () => 'id',
    clearQueueBoxSize() {}, applyQueueZoom() {}, attachTransport() {}, watchControls() {},
    watchFailed(message, error) { events.push(['failure', message, error]); },
    unloadWatch() {}, notifyQueue() {}, t: x => x,
    window: {
      ZentralMediaPlayer: {
        current: null,
        open() { events.push('open'); return { browser, src: 'video' }; },
        preserveAcrossMoves() {},
      },
      ZentralVideoPreview: {
        stopPreviewSurface() { events.push('stop-clone'); cloneVisible = false; },
      },
    },
  };
  const openWatch = section('        function openWatch(entry, startSeconds) {', '        // Fit the embed by zoom');
  const run = vm.runInNewContext(openWatch + '\nopenWatch', context);
  assert.equal(run({ src: 'video', title: 'Video' }, 0), true, JSON.stringify(events));
  const visible = Number(cloneVisible) + Number(!attrs.has('data-superseded'));
  assert.equal(visible, 1, 'exactly one picture survives the handover');
  assert.equal(attrs.has('data-enlarged-via-preview'), cloneVisible, 'the preview attribute describes a real clone');
  const before = cardClock;
  if (!attrs.has('data-superseded')) cardClock++;
  assert.equal(cardClock, before + 1, 'the surviving card clock advances by one tick');
  assert.ok(events.indexOf('open') < events.indexOf('stop-clone'), 'open the lease before releasing the clone');
});

test('the documented no-browser clone entry has no source in the current implementation', () => {
  const queueVideoSource = section('        function queueVideoSource() {', '        function enterBigPreview() {');
  const lookup = vm.runInNewContext(queueVideoSource + '\nqueueVideoSource', { watchBrowser: null, sources: [{ data: { kind: 'video' } }] });
  assert.equal(lookup(), null, 'queueVideoSource needs watchBrowser');
  const big = section('        function setQueueBig(on) {', '        function pushHistory(stack, index)');
  assert.match(big, /if \(!watchBrowser && enterBigPreview\(\)\)/, 'the current clone path requires no watchBrowser');
});
