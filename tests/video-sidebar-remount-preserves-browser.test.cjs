'use strict';
// AUD-12: fake-only regression for reattaching the preview, not a Gecko proof.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { makeElement } = require('./helpers/fake-browser-subtree.cjs');
const source = fs.readFileSync(path.join(__dirname, '../additional/video/controllers/ZentralVideoSidebar.js'), 'utf8');
const from = source.indexOf('        const attached =\n');
const to = source.indexOf('        enlarged.mount(deps.box, deps.picture);', from);
assert.ok(from >= 0 && to > from, 'sidebar reattachment section exists');
const run = new vm.Script('(function(deps, controls) {\n' + source.slice(from, to) + '\n})');
function scenario({ atomic = true } = {}) {
  const old = makeElement('div', 'old'), target = makeElement('div', 'target');
  const box = makeElement('div', 'preview'), browser = makeElement('browser', 'receiver');
  const controls = makeElement('div', 'controls');
  old.appendChild(box); box.appendChild(browser); target.appendChild(controls);
  browser.destroyed = false;
  if (!atomic) delete target.moveBefore;
  const failures = [];
  const deps = { box, previewBrowser: browser, moveCardKeepingPlayer(card, parent, before, receiver) {
    assert.equal(receiver, browser, 'the live preview receiver is passed to the shared helper');
    if (typeof parent.moveBefore !== 'function') { failures.push('refused'); return false; }
    parent.moveBefore(card, before); return true;
  } };
  run.runInNewContext()(deps, controls);
  return { old, target, box, browser, failures };
}
{
  const w = scenario();
  assert.equal(w.browser.destroyed, false, 'sidebar remount must not destroy its live preview browser');
  assert.equal(w.box.parentNode, w.target, 'preview moves to the new anchor');
  assert.equal(w.target.movedAtomically, 1, 'the shared atomic helper was used');
}
{
  const w = scenario({ atomic: false });
  assert.equal(w.browser.destroyed, false, 'when atomic movement is unavailable, the preview stays alive');
  assert.equal(w.box.parentNode, w.old, 'a failed move leaves the old owner in place');
  assert.equal(w.failures.length, 1, 'the refusal is reported once');
}
console.log('AUD-12: sidebar remount keeps its receiver (fake only)');

// Exercise the actual shared helper too; the controller-only fake above does not prove its policy.
{
  const preview = fs.readFileSync(path.join(__dirname, '../additional/video/ZentralVideoPreview.uc.js'), 'utf8');
  const start = preview.indexOf('        function moveCardKeepingPlayer(');
  const end = preview.indexOf('        function queueBigReturn()', start);
  assert.ok(start >= 0 && end > start);
  const host = makeElement('div', 'host'), old = makeElement('div', 'old');
  const card = makeElement('div', 'preview'), browser = makeElement('browser', 'receiver');
  old.appendChild(card); card.appendChild(browser); browser.destroyed = false;
  const originalQuery = card.querySelector;
  card.querySelector = selector => selector === 'browser' ? browser : originalQuery(selector);
  const warnings = [], preserved = [], notices = [];
  const queue = makeElement('div', 'queue'), queueBrowser = makeElement('browser', 'queue-browser');
  queue.appendChild(queueBrowser); queueBrowser.destroyed = false;
  browser.clock = queueBrowser.clock = 10;
  const context = {
    watchLease: null, watchBrowser: null, watchFailed: message => warnings.push(message),
    notifyQueue(message) { notices.push(message); }, t: s => s,
    window: { ZentralMediaPlayer: { preserveAcrossMoves(b) { preserved.push(b); b.connectedMoveCallback = () => {}; } } },
  };
  const move = vm.runInNewContext(preview.slice(start, end) + '\nmoveCardKeepingPlayer', context);
  assert.equal(move(card, host, null, browser), true, 'preview receiver uses the shared atomic helper');
  assert.equal(browser.destroyed, false);
  assert.equal(preserved[0], browser, 'the preview receiver is prepared');
  assert.equal(Number(old.contains(browser)) + Number(host.contains(browser)), 1, 'one fake preview surface owns the receiver');
  if (!browser.destroyed) browser.clock++;
  if (!queueBrowser.destroyed) queueBrowser.clock++;
  assert.equal(browser.clock, 11, 'the fake preview clock advances after the outward move');
  assert.equal(queueBrowser.clock, 11, 'the neighbouring queue clock advances too');
  assert.equal(move(card, old, null, browser), true, 'the return direction is also atomic');
  assert.equal(browser.destroyed, false);
  assert.equal(Number(old.contains(browser)) + Number(host.contains(browser)), 1);
  if (!browser.destroyed) browser.clock++;
  assert.equal(browser.clock, 12, 'the fake preview clock advances after the return');
  assert.equal(move(card, host, null, browser), true, 'move out again for the refusal case');
  delete old.moveBefore;
  assert.equal(move(card, old, null, browser), false, 'refuses a destructive return');
  assert.equal(card.parentNode, host);
  assert.equal(browser.destroyed, false);
  assert.equal(warnings.length, 1);
  assert.equal(move(card, old, null, null), false, 'a missing receiver reference does not bypass the subtree check');
  assert.equal(browser.destroyed, false);
  assert.equal(queueBrowser.destroyed, false, 'preview refusal never stops the neighbouring queue');
  assert.deepEqual(notices, [], 'preview refusal never writes a queue notice');
  assert.equal(card.hasAttribute('data-superseded'), false);
  assert.equal(card.hasAttribute('data-enlarged-via-preview'), false);
  // A separate live queue must not make a newly created, browser-free preview look live.
  const fresh = makeElement('div', 'fresh');
  context.watchLease = { browser: {} }; context.watchBrowser = context.watchLease.browser;
  assert.equal(move(fresh, old, null, null), true, 'queue lease does not prevent mounting a fresh preview');
  const unprepared = makeElement('browser', 'unprepared'), unpreparedCard = makeElement('div', 'unprepared-card');
  host.appendChild(unpreparedCard); unpreparedCard.appendChild(unprepared); unprepared.destroyed = false;
  context.window.ZentralMediaPlayer = null;
  const warnBefore = warnings.length;
  assert.equal(move(unpreparedCard, old, null, unprepared), false, 'missing shared helper refuses a live move');
  assert.equal(unprepared.destroyed, false);
  assert.equal(unpreparedCard.parentNode, host);
  assert.equal(warnings.length, warnBefore + 1, 'missing preparation is reported once');
}
