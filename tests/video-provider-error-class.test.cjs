'use strict';
/* VQ-1.20: "Provider error class. The actor `State` query returns a best-effort `providerError` taken from the embed's own
 * error element: `unavailable | age | embedding-disabled | private | region | unknown`. Only the class is sent, never the
 * page text; if the selectors stop matching it returns `unknown`. Feeds VQ-5.1 and the notice text."
 *
 * THE ROW'S PREMISE IS WRONG, and that is the first thing this file records: `providerError` does not exist. `grep` over
 * `additional/video/content/ZentralVideoActor.sys.mjs` finds no such name, no error element selector, no class table. The
 * actor reports what the media element is doing; it has never read the page's failure text. So this is not "route an
 * existing answer to the notice" -- the answer has to be built, and the row's own acceptance ("test with fake documents
 * for each class") is what says how: the classifier must be a PURE function over a document, so every class is provable
 * without a browser.
 *
 * WHAT IT MUST NOT DO, from the row: send the page text. Borrowing YouTube's exact sentences would embed a copy of their
 * copy, in whatever language the embed happens to be rendered in, into our own i18n. The classifier reads a handful of
 * stable substrings per class and reports ONE of six words; the card owns every sentence the owner sees.
 *
 * AND IT MUST EARN ITS PLACE. `failed:no-media` already exists and says "This video cannot play here", which is true but
 * useless: it does not say whether trying again could help. Two of these classes are permanent for that entry (the owner
 * forbade embedding; the video is private or gone) and the rest are not, so the queue gets to treat them differently --
 * that is the `a)`/`b)` split of the index and the reason the row is worth doing at all.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const preview = fs.readFileSync(path.join(root, 'additional', 'video', 'ZentralVideoPreview.uc.js'), 'utf8');
const actor = fs.readFileSync(path.join(root, 'additional', 'video', 'content', 'ZentralVideoActor.sys.mjs'), 'utf8');

let passed = 0;
const test = (name, fn) => { fn(); passed += 1; console.log('ok -', name); };

function functionBody(source, name) {
  const at = source.indexOf('function ' + name + '(');
  assert.ok(at > 0, name + ' is still in the module');
  let depth = 0, end = -1;
  for (let i = source.indexOf('{', at); i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') { depth -= 1; if (depth === 0) { end = i + 1; break; } }
  }
  return source.slice(at, end);
}

// ---- the classifier, driven with fake documents ----------------------------------------------------------------------
// A fake document is all the function may need: `querySelectorAll` over the strings the embed puts on screen. The lift is
// the real function plus the table it reads, so a class cannot pass here and be missing in the module.
// The document-reading half lives in the ACTOR -- that is where the page is -- and the card has the table and the
// sentences. The card deliberately does not own a second copy of the classifier: one implementation, driven here.
const TABLE_START = actor.indexOf('const PROVIDER_ERROR_CLASSES');
assert.ok(TABLE_START > 0, 'the class table exists in the actor');
const table = actor.slice(TABLE_START, actor.indexOf('function providerErrorClass(doc)'));
const classifier = functionBody(actor, 'providerErrorClass');
const api = vm.runInNewContext(
  table + '\n' + classifier + '\n({ providerErrorClass, PROVIDER_ERROR_CLASSES })',
  { String, Array, Object, Number });

/** A document whose element texts are `lines`. Both query methods a real document has, because the classifier's guard is
 * `typeof doc.querySelector !== 'function'` -- a fake without it is rejected before a single selector runs, which is what
 * the first run of this file did (and it read as the classifier being broken). */
const doc = (lines) => {
  const nodes = lines.map((text) => ({ textContent: text, tagName: 'DIV' }));
  return {
    querySelector: (selector) => nodes.find(() => selector) || null,
    querySelectorAll: () => nodes,
    body: { textContent: lines.join('\n') },
  };
};

test('VQ-1.20: no error element at all is not a class — a working player must not be labelled', () => {
  assert.equal(api.providerErrorClass(doc([])), null, 'an empty document says nothing');
  assert.equal(api.providerErrorClass(null), null, 'and neither does a missing one');
});

test('VQ-1.20: each class is recognised from the text the embed actually shows', () => {
  // The strings are the ones YouTube's embed is known to render (errors 100/101/150/153 and their wording). They are read
  // as substrings in the page's own language-independent anchors where one exists (`Error 150`), and as the exact phrases
  // where the wording is stable. A class the table cannot place is `unknown`, never a guess.
  const cases = [
    ['This video is unavailable', 'unavailable'],
    ['Video unavailable', 'unavailable'],
    ['This video is private', 'private'],
    ['Private video', 'private'],
    ['Playback on other websites has been disabled by the video owner', 'embedding-disabled'],
    ['This video is not available in your country', 'region'],
    ['The uploader has not made this video available in your country', 'region'],
    ['Sign in to confirm your age', 'age'],
    ['This video may be inappropriate for some users', 'age'],
  ];
  for (const [text, expected] of cases) {
    assert.equal(api.providerErrorClass(doc([text])), expected, text + ' → ' + expected);
  }
});

test('VQ-1.20: an error we cannot place is `unknown`, not a guess', () => {
  assert.equal(api.providerErrorClass(doc(['Something went wrong', 'Try again later'])), 'unknown');
  // The six words are the whole vocabulary: a table that grew a seventh class silently would change what the card says.
  assert.deepEqual([...api.PROVIDER_ERROR_CLASSES].sort(),
    ['age', 'embedding-disabled', 'private', 'region', 'unavailable', 'unknown']);
  // The card's table must agree, or a class the actor sends has no sentence and no permanence rule.
  const cardTable = /const PROVIDER_ERROR_CLASSES = \[([^\]]*)\]/.exec(preview);
  assert.ok(cardTable, 'the card has the same six words');
  assert.deepEqual(cardTable[1].match(/'([a-z-]+)'/g).map((v) => v.slice(1, -1)).sort(),
    [...api.PROVIDER_ERROR_CLASSES].sort(), 'and they are the same six');
});

test('VQ-1.20: only the class leaves the embed, never the page text', () => {
  // The row says it in one line and it is a privacy rule, not a style one: the reply carries a word from the table.
  assert.match(actor, /providerError:[\s\S]{0,160}providerErrorClass\(doc\)/, 'the actor reports the class');
  const stateBody = actor.slice(actor.indexOf('  state() {'), actor.indexOf('  list({ requireAudio'));
  assert.match(stateBody, /providerError:[\s\S]{0,200}providerErrorClass\(doc\)/, 'from the classifier, in `State`');
  assert.doesNotMatch(stateBody, /providerError:\s*[^,]*innerText/, 'not from the element text');
  // The classifier in the actor reads the page; it must not RETURN any of it.
  const at = actor.indexOf('function providerErrorClass(');
  assert.ok(at > 0, 'the actor owns the same function');
  let depth = 0, end = -1;
  for (let i = actor.indexOf('{', at); i < actor.length; i += 1) {
    if (actor[i] === '{') depth += 1;
    else if (actor[i] === '}') { depth -= 1; if (depth === 0) { end = i + 1; break; } }
  }
  const body = actor.slice(at, end);
  assert.doesNotMatch(body, /return\s+(text|line|message|label|content)\b/i, 'it returns a class, not a string it read');
  assert.match(body, /return 'unknown'/, 'and says so when it cannot place one');
});

test('VQ-1.20: the card carries the class into the entry state', () => {
  const clock = functionBody(preview, 'refreshQueueClock');
  assert.match(clock, /media\.providerError/, 'the clock read takes the class from the reply');
  const state = functionBody(preview, 'entryState');
  // The class is stored on the state the same way `adShowing` is: one field, read by the one function that decides.
  assert.match(state, /watchState\.providerError|state\.providerError/, 'entryState reads it');
});

test('VQ-1.20: a class with no way forward is permanent — the queue may skip it without waiting', () => {
  // `failed:no-media` says "cannot play here" for every failure, including a slow embed that will work on the next read.
  // The two classes that are the owner's or the provider's permanent answer to THIS address are the ones worth acting on;
  // an age or region lock is also permanent for the entry, but it is the one case where the full site works, so it keeps
  // its own sentence instead of being folded into the skip.
  // The SET is the rule; the function is one line that reads it. Both are read, so neither can drift from the other.
  const gate = preview.slice(preview.indexOf('const PROVIDER_ERROR_PERMANENT'),
    preview.indexOf('function entryState() {'));
  assert.match(gate, /embedding-disabled/, 'a forbidden embed is permanent');
  assert.match(gate, /private/, 'so is a private or removed video');
  assert.match(gate, /unavailable/, 'and a video that no longer exists');
  assert.doesNotMatch(gate, /region/, 'a region lock is decided by where the owner is, not by the entry');
  assert.doesNotMatch(gate, /age/, 'and an age lock is the one case the full site solves');
});

test('VQ-1.20: each class has its own sentence, and the sentences are translatable', () => {
  const notice = functionBody(preview, 'entryStateNotice');
  for (const kind of ['failed:embedding-disabled', 'failed:private', 'failed:region', 'failed:age']) {
    assert.match(notice, new RegExp("'" + kind + "'"), kind + ' has a sentence of its own');
  }
  const pl = JSON.parse(fs.readFileSync(path.join(root, 'extension', 'settings', 'i18n', 'pl.json'), 'utf8'));
  const strings = [...notice.matchAll(/t\("([^"]+)"\)/g)].map((m) => m[1]);
  const missing = strings.filter((text) => !Object.prototype.hasOwnProperty.call(pl, text));
  assert.deepEqual(missing, [], 'every sentence the card can show has a Polish translation');
});

// ---- the skip rule, driven ------------------------------------------------------------------------------------------
test('VQ-1.20: a permanent class skips at once, a slow embed still waits, and both need the pref', () => {
  // The behavioural half: `maybeSkipFailed` bypasses `skip_failed_after` for a permanent class and only for it. The lift is
  // the real function with fakes for the three things it touches, so the delay rule is run, not read.
  const lifted = [functionBody(preview, 'providerErrorPermanent'), functionBody(preview, 'maybeSkipFailed')].join('\n');
  const run = ({ reason, skipAfter, elapsedMs, kind }) => {
    const advances = [];
    const notices = [];
    const entry = { title: 'x' };
    const scope = {
      PROVIDER_ERROR_PERMANENT: new Set(['embedding-disabled', 'private', 'unavailable']),
      String, Number, Set, Math, Date,
      disposed: false,
      queueSkipFailedSeconds: () => skipAfter,
      entryState: () => ({ kind, reason }),
      entryStateFailed: (state) => String(state.kind).startsWith('failed:'),
      watchItems: [entry, { title: 'y' }],
      watchIndex: 0,
      queueAdvanceTarget: null,           // no end countdown is pending in this provider-error scenario
      watchFailedSkipFor: entry,          // this entry's failure clock is already running
      watchFailedSkipAt: Date.now() - elapsedMs,
      markEntrySkipped: () => true,
      entryStateNotice: () => 'notice',
      notifyQueue: (text) => notices.push(text),
      queueAdvanceChain: (index) => { advances.push(index); return true; },
      watchControls: () => {},
      t: (text) => text,
    };
    const api = vm.runInNewContext(lifted + '\n({ providerErrorPermanent, maybeSkipFailed })', scope);
    const moved = api.maybeSkipFailed();
    return { moved, advances, notices };
  };
  // A permanent class, one millisecond in, pref on: it moves now.
  const permanent = run({ reason: 'embedding-disabled', skipAfter: 30, elapsedMs: 1, kind: 'failed:embedding-disabled' });
  assert.equal(permanent.moved, true, 'a forbidden embed does not wait out a delay written for a slow start');
  assert.deepEqual(permanent.advances, [1], 'and the queue advances');
  // A class that is NOT permanent (a region lock) waits, exactly like a slow embed: the owner may move, the entry may not.
  const region = run({ reason: 'region', skipAfter: 30, elapsedMs: 1, kind: 'failed:region' });
  assert.equal(region.moved, false, 'a region lock waits out the delay like any other failure');
  // …and it still moves once the delay is up, so the class does not disable the rule it is not exempt from.
  const regionLate = run({ reason: 'region', skipAfter: 30, elapsedMs: 31000, kind: 'failed:region' });
  assert.equal(regionLate.moved, true, 'a region lock is skipped after the delay, like before');
  // The pref is the owner's consent to the whole feature: 0 means nothing moves, permanent class or not.
  const off = run({ reason: 'private', skipAfter: 0, elapsedMs: 1, kind: 'failed:private' });
  assert.equal(off.moved, false, 'with the pref off, even a permanent class waits for the owner');
});

console.log(`\n${passed} provider-error-class checks passed`);
