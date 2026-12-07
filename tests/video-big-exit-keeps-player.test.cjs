'use strict';
/* AUD-01 (audit 2026-12-07): entering the Big view moves the card with moveBefore() (atomic, the player survives);
 * leaving it must use the SAME kind of move. A plain insertBefore()/appendChild() of a subtree that holds a remote
 * <browser> destroys its browsing context, so the video would survive the first press and die on the way back.
 *
 * The fake is `tests/helpers/fake-browser-subtree.cjs` (AUD-13): a non-atomic move of a subtree that contains a
 * <browser> marks every browser inside it `destroyed`; moveBefore() does not. Nothing here proves Gecko -- see the
 * live-probe rows in the plan ("move survival") -- but it proves the code never CHOOSES the destructive call while the
 * atomic one is available.
 *
 * Two rules this file defends, and each one is its own failure message:
 *   §1 both directions move atomically when the platform can: enter then leave never destroys the browser.
 *   §2 when the platform cannot (no moveBefore), a LIVE player is never inserted destructively: the move is refused,
 *      reported through watchFailed, and the press answers false. A poster card (no lease) may use the plain
 *      insertion, because it has no browsing context to lose.
 *   §3 a platform whose moveBefore THROWS is treated as "cannot move": the move is refused, reported once, and the
 *      notice slot says so -- never a silent fallback into a dead picture (the "white rectangle" symptom).
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { world } = require('./helpers/fake-browser-subtree.cjs');

const source = fs.readFileSync(path.join(__dirname, '..', 'additional/video/ZentralVideoPreview.uc.js'), 'utf8');

function functionBody(name) {
  const start = source.indexOf('        function ' + name + '(');
  assert.ok(start > 0, name + ' is still in the module');
  let depth = 0, end = -1;
  // NOT the first `{`: the signature may carry a destructured default (`{ force = false } = {}`), and brace-walking
  // from there ends the body at the end of the destructuring. Start at the body brace that follows the closing paren.
  const bodyAt = source.indexOf(') {', start);
  assert.ok(bodyAt > start, name + ' has a body');
  for (let i = source.indexOf('{', bodyAt); i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') { depth -= 1; if (depth === 0) { end = i + 1; break; } }
  }
  return source.slice(start, end);
}

/**
 * Runs the three real functions (`queueBigAdopt`, `moveCardKeepingPlayer`, `queueBigReturn`) with the fake world.
 * `live` is the state under test: a lease means a playing picture that must survive; `null` means a poster card.
 */
function model({ atomic = true, live = true, throws = false, time = 42 } = {}) {
  const w = world({ atomic });
  if (throws) {
    // A platform that has moveBefore but refuses this element (no connectedMoveCallback): the audit's
    // "moveBefore itself can throw" case.
    w.host.moveBefore = () => { throw new Error('not an atomic move target'); };
    w.sidebar.moveBefore = () => { throw new Error('not an atomic move target'); };
  }
  const failures = [], notices = [];
  const scope = {
    __card: w.card,
    document: {
      documentElement: w.html,
      body: null,
      getElementById: (id) => (id === 'zentral-video-big-host' ? w.host : null),
      createElement: () => w.host,
    },
    box: { parentNode: w.sidebar },
    watchLease: live ? { browser: w.browser, src: 'https://example.test/v' } : null,
    watchState: { time },
    window: {
      ZentralMediaPlayer: {
        preserveAcrossMoves: (b) => { b.connectedMoveCallback = () => {}; return true; },
        hasLiveDocument: () => true,
        release: (l) => { failures.push('released:' + (l && l.src)); },
      },
    },
    watchFailed: (m, e) => failures.push(m + (e ? ' (' + (e.message || e) + ')' : '')),
    notifyQueue: (m) => notices.push(m),
    t: (s) => s,
    queueBigHost: () => w.host,
    rebuildWatchEntry: ({ time: at } = {}) => { notices.push('rebuild@' + at); return true; },
  };
  const api = vm.runInNewContext([
    'let watchCard = __card, watchCardHome = null;',
    functionBody('moveCardKeepingPlayer'),
    functionBody('queueBigAdopt'),
    functionBody('queueBigReturn'),
    '({ adopt: queueBigAdopt, back: queueBigReturn, move: moveCardKeepingPlayer })',
  ].join('\n'), scope);
  return { api, w, failures, notices, scope };
}

const test = (name, fn) => { fn(); console.log('ok -', name); };

test('AUD-01 §1: entering Big keeps the browser (the atomic path that already worked)', () => {
  const m = model();
  assert.equal(m.api.adopt(), true);
  assert.equal(m.w.card.parentNode, m.w.host, 'the card is in the big host');
  assert.equal(m.w.browser.destroyed, false, 'enter must not destroy the browser');
});

test('AUD-01 §1: LEAVING Big must not destroy the browser when moveBefore exists', () => {
  const m = model();
  assert.equal(m.api.adopt(), true, 'entered');
  assert.equal(m.api.back(), true, 'left');
  assert.equal(m.w.card.parentNode, m.w.sidebar, 'the card is back where it came from');
  assert.equal(m.w.browser.destroyed, false,
    'AUD-01: the way back used a plain insertion -> the remote <browser> was destroyed; calls on the sidebar were: '
    + m.w.sidebar.calls.join(','));
  assert.ok(m.w.sidebar.calls.includes('moveBefore'), 'the way back must be an atomic move too');
  assert.ok(m.w.host.calls.includes('moveBefore'), 'and so must the way in');
});

test('AUD-01 §1: a round trip keeps ONE browsing context end to end', () => {
  const m = model();
  m.api.adopt(); m.api.back(); m.api.adopt(); m.api.back();
  assert.equal(m.w.browser.destroyed, false, 'four moves, the picture never dies');
  assert.equal(m.w.browser.movedAtomically, 4, 'every one of them was atomic');
});

test('AUD-01 §2: with no moveBefore and a live player, Big is REFUSED, not performed destructively', () => {
  const m = model({ atomic: false, live: true });
  assert.equal(m.api.adopt(), false, 'the press must answer false when nothing was done');
  assert.equal(m.w.card.parentNode, m.w.sidebar, 'the card stays where it is');
  assert.equal(m.w.browser.destroyed, false, 'and the playing picture is untouched');
  assert.equal(m.failures.length, 1, 'exactly one report: ' + m.failures.join(' | '));
  assert.match(m.w.sidebar.calls.join(','), /^$/, 'nothing was inserted: ' + m.w.sidebar.calls.join(','));
});

test('AUD-01 §2: with no moveBefore and a POSTER card, the plain insertion is still allowed', () => {
  const m = model({ atomic: false, live: false });
  assert.equal(m.api.adopt(), true, 'a card with nothing playing may travel the cheap way');
  assert.equal(m.w.card.parentNode, m.w.host);
  assert.equal(m.w.browser.destroyed, true, 'the fake still models the fact: a poster has no context to lose');
  assert.deepEqual(m.failures, [], 'and nothing is reported, because nothing was lost');
});

test('AUD-01 §2: leaving Big with no moveBefore and a live player is refused too', () => {
  const m = model({ atomic: false, live: true });
  // Put the card in the host by hand: entering is what a platform WITH moveBefore did earlier.
  m.w.host.appendChild(m.w.card);
  const before = m.w.browser.destroyed;
  assert.equal(m.api.back(), false, 'the way out cannot be done destructively either');
  assert.equal(m.w.card.parentNode, m.w.host, 'the card stays in the window it is in');
  assert.equal(m.w.browser.destroyed, before, 'and the picture is untouched by the refusal');
});

test('AUD-01 §3: a moveBefore that THROWS is a refusal, not a silent destructive fallback', () => {
  const m = model({ throws: true, live: true });
  assert.equal(m.api.adopt(), false, 'the press answers false');
  assert.equal(m.w.card.parentNode, m.w.sidebar, 'and the card did not move at all');
  assert.equal(m.w.browser.destroyed, false, 'the picture is untouched');
  assert.equal(m.failures.length, 2,
    'two reports: the thrown move, then the refusal: ' + m.failures.join(' | '));
  assert.match(m.failures[0], /could not be moved atomically/, 'the first names the attempt');
  assert.match(m.failures[1], /stayed put/, 'the second names the decision');
  assert.equal(m.notices.length, 1, 'and the user is told once: ' + m.notices.join(' | '));
});

test('AUD-01 §3: nothing is inserted while a player is live, on either path', () => {
  for (const options of [{ atomic: false }, { throws: true }]) {
    const m = model({ ...options, live: true });
    m.api.adopt(); m.api.back();
    const inserted = [...m.w.sidebar.calls, ...m.w.host.calls].filter((call) => call !== 'moveBefore');
    assert.deepEqual(inserted, [],
      'a live player was placed with ' + inserted.join(',') + ' on the ' + JSON.stringify(options) + ' path');
    assert.equal(m.w.browser.destroyed, false);
  }
});

console.log('\nvideo-big-exit-keeps-player passed');
