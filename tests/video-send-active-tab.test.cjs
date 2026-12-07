'use strict';
/* VQ-4.5: "\"Send active tab\" works without discovery: it reads `gBrowser.selectedTab`, builds the entry with
 * `watchEntry`, reads the current time from that tab's browser through the actor, then `queueAdd` plus play. It must work
 * when the Video card is hidden or the discovery cache is stale."
 *
 * THE BUG THE ROW NAMES, in the code: every path that could put a tab into the queue started from `deps.current` -- a
 * source DISCOVERY had already found. So "send what I am looking at" silently required a scan to have happened, to have
 * happened on this page, and to still be fresh; with the card hidden there was no scan at all. The card's own ↪ button
 * had the same dependency, which is why the row pairs the two.
 *
 * The fix splits along the line this tree already uses:
 *   - `planActiveTabPlay` (pure, in ZentralVideoTabPlay.js) judges ONE tab plus the card's three facts and answers
 *     start / add / refuse. Pure so a test can drive every shape, and so the tab menu and the shortcut cannot disagree.
 *   - `sendActiveTab` (the chrome half) reads `gBrowser.selectedTab`, asks the plan, reads the position best-effort through
 *     the same actor `continueHere` uses, and then either starts a one-entry queue or appends to the playing one.
 *
 * The interesting case is the one the old code refused outright: A QUEUE IS ALREADY PLAYING. VQ-4.3 lifts that for the
 * card's button; this file pins that the tab path lifts it too, and that it appends (`where:'end'`) instead of restarting
 * the queue the owner is listening to.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const api = require(path.join(root, 'additional/video/ZentralVideoTabPlay.js'));
const preview = fs.readFileSync(path.join(root, 'additional/video/ZentralVideoPreview.uc.js'), 'utf8');

let passed = 0;
const test = (name, fn) => { fn(); passed += 1; console.log('ok -', name); };

const URL_OK = 'https://www.youtube.com/watch?v=aaaaaaaaaaa';
const eligible = (item) => /^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/.test(item.url);

function tab(overrides = {}) {
  const browser = { currentURI: { spec: URL_OK } };
  return { label: 'A video tab', linkedBrowser: browser, hasAttribute: () => false, ...overrides };
}
const free = { busy: false, queueItems: 0, playerHeld: false };
const plan = (t, facts = free, extra = {}) => api.planActiveTabPlay(t, { store: null, eligible, cardFacts: facts, ...extra });

// ---- 1. no discovery anywhere in the decision ------------------------------------------------
test('VQ-4.5: the decision reads ONE tab and never a scan result', () => {
  const source = fs.readFileSync(path.join(root, 'additional/video/ZentralVideoTabPlay.js'), 'utf8');
  const from = source.indexOf('function planActiveTabPlay(');
  assert.ok(from > 0, 'the plan is in the tab-play module');
  // The body brace, NOT the first `{`: this function destructures its options, so its first brace closes the parameter
  // list and a naive walk ends at 89 characters -- a slice that contains no statements at all and quietly passes.
  const open = source.indexOf('} = {}) {', from) + '} = {})'.length;
  assert.ok(open > from, 'the plan has the expected signature');
  let depth = 0, end = -1;
  for (let i = source.indexOf('{', open - 1); i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') { depth -= 1; if (depth === 0) { end = i + 1; break; } }
  }
  const body = source.slice(from, end);
  assert.ok(body.length > 600, 'the whole body was sliced, not just its signature (' + body.length + ')');
  // The words that would mean it had gone back to depending on the card's cache.
  for (const forbidden of ['sources', 'deps.', 'discover', 'Document', 'gBrowser']) {
    assert.ok(!body.includes(forbidden), 'the plan never reaches for ' + forbidden + ': it must work with the card closed');
  }
  assert.ok(body.includes('planTabPlay'), 'and it reuses the one address reader that does not wake a sleeping tab');
});

// ---- 2. the three answers --------------------------------------------------------------------
test('VQ-4.5: a free card starts, a playing queue appends, and a transfer in flight refuses', () => {
  const start = plan(tab());
  assert.equal(start.ok, true);
  assert.equal(start.mode, 'start', 'nothing is playing: this press starts a one-entry queue');
  assert.equal(start.items.length, 1);
  assert.equal(start.items[0].url, URL_OK);
  assert.equal(start.items[0].title, 'A video tab', 'the entry is built with the tab title, so the queue row reads');

  // A queue that is playing, or a player that owns the card. BOTH mean "do not restart what is playing".
  for (const facts of [{ ...free, queueItems: 3 }, { ...free, playerHeld: true }, { busy: false, queueItems: 3, playerHeld: true }]) {
    const add = plan(tab(), facts);
    assert.equal(add.ok, true, 'a running queue is not a refusal any more');
    assert.equal(add.mode, 'add');
  }

  // `busy` is the one card fact that still refuses: two transfers at once is the collision VQ-4.1 named.
  const busy = plan(tab(), { ...free, busy: true });
  assert.equal(busy.ok, false);
  assert.equal(busy.mode, 'refuse');
  assert.equal(busy.reason, 'Another transfer is already running');
});

// ---- 3. the tab-shaped refusals, each said out loud -------------------------------------------
test('VQ-4.5: a tab that cannot be sent says why, and never invents an address', () => {
  assert.equal(plan(null).reason, 'There is no active tab to send', 'no tab at all');
  const silent = tab();
  silent.linkedBrowser = {};
  assert.equal(plan(silent).reason, 'This tab has no address to play', 'an unreadable address');
  assert.equal(plan(tab({ linkedBrowser: { currentURI: { spec: 'https://example.com/article' } } })).reason,
    'This tab is not a video the queue can play', 'an address the queue cannot play');
  // A sleeping tab is sendable WITHOUT being woken: the address comes from session data, which is the point of the row.
  const asleep = tab({
    __SS_lazyData: { url: URL_OK },
    linkedBrowser: null,
    hasAttribute: (name) => name === 'discarded',
  });
  const sleeping = plan(asleep);
  assert.equal(sleeping.ok, true, 'a discarded tab is still sendable');
  assert.equal(sleeping.mode, 'start');
  assert.equal(sleeping.url, URL_OK);
});

// ---- 4. the chrome half: the tab the browser selected, not the card's -------------------------
test('VQ-4.5: the send reads gBrowser.selectedTab and touches no discovery state', () => {
  const from = preview.indexOf('async function sendActiveTab(');
  assert.ok(from > 0, 'the chrome half exists');
  let depth = 0, end = -1;
  for (let i = preview.indexOf('{', from); i < preview.length; i += 1) {
    if (preview[i] === '{') depth += 1;
    else if (preview[i] === '}') { depth -= 1; if (depth === 0) { end = i + 1; break; } }
  }
  const body = preview.slice(from, end);
  assert.match(body, /window\.gBrowser\?\.selectedTab/, 'it reads the selected tab');
  assert.match(body, /planActiveTabPlay/, 'and asks the pure plan');
  assert.match(body, /cardHandoffFacts\(\)/, 'with the same three card facts the card button uses');
  // Discovery state must not appear: `sources` is the cache, and the row exists because it can be stale or empty.
  assert.ok(!/\bsources\b/.test(body), 'the send never reads the discovery cache');
  assert.ok(!/discoverOnce|scan\(/.test(body), 'and never triggers a scan to find out what to send');
});

// ---- 5. append, never restart ----------------------------------------------------------------
test('VQ-4.5: with a queue playing it appends to the END, so the owner keeps listening', () => {
  const from = preview.indexOf('async function sendActiveTab(');
  const body = preview.slice(from, from + 2400);
  assert.match(body, /watchQueue\.add\?\.\(plan\.items, \{ where: 'end' \}\)/,
    'an add appends; `where: next` would jump the owner\'s own place');
  assert.match(body, /watchQueue\.start\(plan\.items, \{ source: \{ tab:/,
    'a start is a gesture, so the entry plays instead of opening a poster');
  assert.match(body, /mode === "add"/, 'and the two are chosen by the plan, not by a second condition in the caller');
});

// ---- 6. the position is best-effort and cannot hang the press ---------------------------------
test('VQ-4.5: the original\'s position is read through the actor, and a silent page cannot hang the press', () => {
  const from = preview.indexOf('async function sendActiveTab(');
  const body = preview.slice(from, from + 2400);
  assert.match(body, /probe\(browser, 'read'/, 'the same actor read the handoff uses');
  assert.match(body, /Promise\.race\(/, 'raced, so a page that never answers is not a dead button');
  assert.match(body, /setTimeout\(\(\) => resolve\(null\), 1500\)/, 'with a short ceiling');
  // A start time is a nicety: when the read fails the entry still goes in. The old behaviour refused instead.
  assert.match(body, /if \(live && Number\.isFinite\(live\.time\) && live\.time > 0 && !live\.live\) startSeconds = live\.time;/);
  assert.match(body, /startSeconds \}/, 'and it reaches the queue as an option');
});

// ---- 7. both doors, and the third -----------------------------------------------------------------
test('VQ-4.5: the tab menu carries the send row, and the pref\'d shortcut calls the same function', () => {
  assert.match(preview, /send\.id = "zentral-video-send-tab"/, 'the context menu has its own row');
  assert.match(preview, /send\.setAttribute\("label", t\("Add this tab to the queue"\)\)/,
    'and says "add" when a queue is already playing');
  assert.match(preview, /function sendShortcutMatches\(event, shortcut\)/, 'the shortcut matcher exists');
  assert.match(preview, /if \(!sendShortcutMatches\(event, shortcut\)\) return;/,
    'and an unmatched key falls straight through: the page keeps its presses');
  assert.match(preview, /Services\.prefs\.getStringPref\(PREF_QUEUE_SEND_SHORTCUT, ""\)/,
    'read live from the pref, so editing it needs no restart');
  assert.match(preview, /sendActiveTab\(\);/, 'the shortcut calls the same function as the two menu paths');
  // The default is empty, and an empty chord must match NOTHING: a global key nobody asked for steals a page's press.
  assert.match(preview, /const PREF_QUEUE_SEND_SHORTCUT = 'zen\.workspace\.zentral\.video_preview\.queue_send_shortcut'/);
  const pref = JSON.parse(fs.readFileSync(path.join(root, 'additional/video/preferences.json'), 'utf8'));
  const row = pref.find((entry) => entry.property === 'zen.workspace.zentral.video_preview.queue_send_shortcut');
  assert.ok(row, 'the pref is registered');
  assert.equal(row.defaultValue, '', 'and defaults to no shortcut');
});

console.log('\nvideo-send-active-tab (' + passed + ' passed)');
