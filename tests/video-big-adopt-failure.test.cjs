'use strict';
/* AUD-04 (audit 2026-12-07): PRESSING BIG MUST NOT SUCCEED WHEN NOTHING HAPPENED.
 *
 * `setQueueBig(true)` called `try { queueBigAdopt(); } catch (_) {}` -- the answer was DISCARDED. When adoption failed (no
 * host, a host that cannot move the card) the function carried on: it opened the geometry, closed the playlist panel and
 * ended with `return true`, while the final `queueBigNormalize()` removed `data-enlarged` because the card was not in the
 * host. The owner saw a button that does nothing, plus a panel that had already been closed for a window that never
 * opened. That is the OW-159 symptom reached by a different road; the fix is to STOP, not to normalize afterwards.
 *
 * The contract this file holds:
 *   §1 a failed adoption returns false, leaves no `data-enlarged` behind, and does NOT close the playlist;
 *   §2 the failure is reported (watchFailed) and said once (the card's notice slot), so "nothing happened" is visible;
 *   §3 a card that WAS in the host and never moved is not "reported" as a failure -- an idempotent press stays quiet;
 *   §4 the dead branch in `queueBigAdopt` (moveBefore on a card whose parent is already the host) is gone.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { world } = require('./helpers/fake-browser-subtree.cjs');

const file = fs.readFileSync(path.join(__dirname, '..', 'additional/video/ZentralVideoPreview.uc.js'), 'utf8');
function slice(from, to) {
  const a = file.indexOf(from);
  assert.ok(a > 0, 'found ' + from);
  const b = file.indexOf(to, a);
  assert.ok(b > a, to + ' follows ' + from);
  return file.slice(a, b);
}

/**
 * A window whose big-view host cannot take the card: `moveBefore` throws and the plain insertion throws too, which is the
 * one case where adoption really fails (a card that cannot be placed anywhere). `poster:false` would make it a live
 * player, and then AUD-01's refusal fires first -- this item is about the poster card.
 */
function model({ poster = true, moveThrows = true, insertThrows = true } = {}) {
  const w = world({ atomic: true });
  if (moveThrows) w.host.moveBefore = () => { throw new Error('no atomic move target'); };
  if (insertThrows) w.host.insertBefore = () => { throw new Error('no placement at all'); };
  const failures = [], notices = [], closed = [];
  const scope = {
    watchCard: w.card, queueBigControlsAuto: false,
    watchCardHome: null,
    watchLease: poster ? null : { browser: w.browser, src: 'https://example.test/v' },
    watchBrowser: null,
    disposed: false,
    box: { parentNode: w.sidebar },
    document: {
      documentElement: w.html, body: null,
      getElementById: (id) => (id === 'zentral-video-big-host' ? w.host : null),
      createElement: () => w.host,
    },
    queueBigHost: () => w.host,
    window: { ZentralMediaPlayer: { preserveAcrossMoves: () => true, hasLiveDocument: () => true } },
    watchFailed: (m, e) => failures.push(m + (e ? ' (' + (e.message || e) + ')' : '')),
    notifyQueue: (m) => notices.push(m),
    t: (s) => s,
    watchControls() {},
    queueExitFullscreen() {},
    enterBigPreview: () => false,
    leaveBigPreview: () => false,
    queueBigRestore() { failures.push('queueBigRestore ran'); },
    applyQueueBigRect() { failures.push('applyQueueBigRect ran'); },
    applyQueueZoom() { failures.push('applyQueueZoom ran'); },
    syncBigAvailability() {},
    playQueue: { close: () => closed.push('playlist closed') },
    setTimeout, clearTimeout, JSON, Math, String, Number, Object,
  };
  const api = vm.runInNewContext(
    slice('        // VQ-3b.1', '        function setQueueBig(on) {') + '\n' +
    slice('        function setQueueBig(on) {', '        function pushHistory(stack, index) {') + '\n' +
    '({ setQueueBig, queueBigAdopt, queueBigReturn, queueBigNormalize })',
    scope,
  );
  return { api, w, failures, notices, closed };
}

const test = (name, fn) => { fn(); console.log('ok -', name); };

test('AUD-04 §1: a failed adoption returns false and does not close the playlist', () => {
  const m = model();
  assert.equal(m.api.setQueueBig(true), false, 'the press must answer false when the card could not be adopted');
  assert.equal(m.w.card.hasAttribute('data-enlarged'), false, 'and it must not wear the window attribute');
  assert.equal(m.w.card.getAttribute('popover'), null, 'nor the top-layer attribute');
  assert.deepEqual(m.closed, [], 'the playlist panel is a surface the user had open: a failed press must not close it');
  assert.deepEqual(m.failures.filter((f) => /ran$/.test(f)), [],
    'and none of the geometry of a window that does not exist is applied: ' + m.failures.join(' | '));
});

test('AUD-04 §2: the failure is reported and said once', () => {
  const m = model();
  m.api.setQueueBig(true);
  assert.equal(m.failures.filter((f) => /could not take the card out of the sidebar/.test(f)).length, 1,
    'exactly one report naming the reason: ' + m.failures.join(' | '));
  assert.equal(m.notices.length, 1, 'exactly one notice: ' + m.notices.join(' | '));
  assert.match(m.notices[0], /Big view|big view/, 'and the notice says which view failed: ' + m.notices[0]);
});

test('AUD-04 §3: pressing Big on a card that is already in the host is not a failure', () => {
  const w = world({ atomic: true });
  const failures = [], notices = [], closed = [];
  const scope = {
    watchCard: w.card, queueBigControlsAuto: false, watchCardHome: null, watchLease: null, watchBrowser: null, disposed: false,
    box: { parentNode: w.sidebar },
    document: { documentElement: w.html, body: null, getElementById: () => w.host, createElement: () => w.host },
    queueBigHost: () => w.host,
    window: { ZentralMediaPlayer: { preserveAcrossMoves: () => true } },
    watchFailed: (m, e) => failures.push(m + (e ? ' ' + e.message : '')), notifyQueue: (m) => notices.push(m), t: (s) => s,
    watchControls() {}, queueExitFullscreen() {}, enterBigPreview: () => false, leaveBigPreview: () => false,
    queueBigRestore() {}, applyQueueBigRect() {}, applyQueueZoom() {}, syncBigAvailability() {},
    playQueue: { close: () => closed.push('closed') },
  };
  const api = vm.runInNewContext(
    slice('        // VQ-3b.1', '        function setQueueBig(on) {') + '\n' +
    slice('        function setQueueBig(on) {', '        function pushHistory(stack, index) {') + '\n' +
    '({ setQueueBig })', scope);
  w.host.moveBefore(w.card, null);           // the card is already the window
  assert.equal(api.setQueueBig(true), true, 'the second press is a no-op that still succeeds');
  assert.deepEqual(failures.filter((f) => /could not take the card/.test(f)), [],
    'and it must not report a failure it did not have: ' + failures.join(' | '));
  assert.deepEqual(closed, ['closed'], 'while a real window may still close the playlist behind itself');
});

test('AUD-04 §4: the dead branch in queueBigAdopt is gone, and the reason is written down', () => {
  const body = slice('        function queueBigAdopt() {', '        // AUD-01: ONE MOVE FUNCTION');
  assert.doesNotMatch(body, /card\.moveBefore\s*&&\s*card\.parentNode\s*===\s*host/,
    'that branch could never run: the function returns early when the parent is already the host');
  assert.match(body, /moveCardKeepingPlayer\(card, host, null\)/, 'adoption goes through the one move function');
});

console.log('\nvideo-big-adopt-failure passed');
