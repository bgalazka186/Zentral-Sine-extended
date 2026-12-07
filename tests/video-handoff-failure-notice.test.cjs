'use strict';
/* VQ-4.6: "After the embed is observed advancing at the expected position, PAUSE the original (never close it). Reuse the
 * verification in `continueHere`. If verification fails, keep the original playing and show the reason (ad, autoplay
 * blocked, unsupported page) in the notice."
 *
 * THE HALF THAT WAS ALREADY TRUE: the pause lives INSIDE the drift check, so it only happens after the destination has
 * been seen advancing at the original's position; every failure path returns before it. Nothing closed the tab either.
 * THE HALF THAT WAS MISSING: silence. A failed verification returned `false`, the card went back to its poster, and the
 * original kept playing with nothing said -- which from the owner's chair is indistinguishable from "the ↪ button does
 * nothing". The row's own words ask for the reason in the notice, so that is what this file checks, on top of the rule.
 *
 * The reason is classified by a PURE function (`whyHandoffFailed`) over the last answer the destination gave, because the
 * failure happens inside a 12-second poll loop and the caller has to say something specific without re-reading anything:
 *   ad            -> the embed is playing an ad (VQ-1.26's flag)
 *   blocked       -> the provider says it loaded but is waiting for a press (VQ-1.20's `paused-at-start`)
 *   unreachable   -> the embed could not load (VQ-1.20's word)
 *   no-media      -> the page has no video (VQ-1.20's word)
 *   live-expired  -> the stream ended (VQ-1.20's word)
 *   wrong-page    -> the destination loaded a page that is not the entry's
 *   silent        -> nothing came back at all
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const file = fs.readFileSync(path.join(root, 'additional/video/ZentralVideoPreview.uc.js'), 'utf8');

let passed = 0;
const test = (name, fn) => { fn(); passed += 1; console.log('ok -', name); };

function bodyOf(name) {
  const at = file.indexOf('function ' + name + '(');
  assert.ok(at > 0, name + ' is still in the module');
  let depth = 0;
  for (let i = file.indexOf('{', file.indexOf(')', at)); i < file.length; i += 1) {
    if (file[i] === '{') depth += 1;
    else if (file[i] === '}') { depth -= 1; if (depth === 0) return file.slice(at, i + 1); }
  }
  throw new Error(name + ' has no end');
}

// The real classifier, driven with plain objects.
const whyHandoffFailed = vm.runInNewContext(
  bodyOf('whyHandoffFailed') + '\n({ whyHandoffFailed })',
  { String },
).whyHandoffFailed;

// ---- 1. the pure classifier --------------------------------------------------------------------
test('VQ-4.6: every cause has its own word, and nothing is guessed', () => {
  assert.equal(whyHandoffFailed({ adShowing: true }), 'ad');
  // VQ-1.20's own vocabulary, one sentence each: the card already knows these words from the entry states.
  assert.equal(whyHandoffFailed({ providerError: 'paused-at-start' }), 'blocked');
  assert.equal(whyHandoffFailed({ providerError: 'unreachable' }), 'unreachable');
  assert.equal(whyHandoffFailed({ providerError: 'no-media' }), 'no-media');
  assert.equal(whyHandoffFailed({ providerError: 'live-expired' }), 'live-expired');
  assert.equal(whyHandoffFailed({ wrongPage: true }), 'wrong-page');
  assert.equal(whyHandoffFailed(null), 'silent', 'an embed that never answered');
  // An ad wins over the page's error text: it is what the owner is looking at.
  assert.equal(whyHandoffFailed({ adShowing: true, providerError: 'unreachable' }), 'ad');
  // A word this function does not know is NOT mapped onto one of the six -- `null` means "no cause to name", and the
  // caller then says the generic sentence rather than inventing one.
  assert.equal(whyHandoffFailed({ providerError: 'some-new-YT-error' }), null);
});

// ---- 2. the pause is still inside the check ----------------------------------------------------
test('VQ-4.6: the original is paused only after the embed is seen advancing at its position', () => {
  const body = bodyOf('continueHere');
  // The order inside the loop, as positions in the source: the drift test, then the pause, then the success flag.
  const advancing = body.indexOf('prev && prev.epoch===frame.epoch && frame.time>prev.time');
  const drift = body.indexOf('Math.abs(now.time-orig.time');
  const pause = body.indexOf("probe(b,'pause',now)");
  const success = body.indexOf('success=true');
  for (const [name, at] of [['the advancing test', advancing], ['the drift check', drift], ['the pause', pause], ['success', success]]) {
    assert.ok(at > 0, 'the function still contains ' + name);
  }
  assert.ok(advancing < drift && drift < pause && pause < success,
    'the pause happens after the destination advanced AND after the drift check, never before');
  // And it never closes the tab: closing is a different offer (6l.1a) with its own permission rules.
  assert.ok(!/tab\.close|removeTab\(/.test(body), 'the original is paused, never closed');
});

// ---- 3. a failure reports, and reports a cause --------------------------------------------------
test('VQ-4.6: a failed verification says why, and the original keeps playing', () => {
  const body = bodyOf('continueHere');
  assert.match(body, /const code = whyHandoffFailed\(seen\)/, 'the failure is classified');
  assert.match(body, /notifyQueue\(t\(/, 'and said in the queue\'s own notice line');
  // Every failure return happens before the pause, so "keeps playing" is the absence of an action rather than a second
  // one that could be forgotten.
  assert.ok(body.indexOf('if(!disposed && !success)') > body.indexOf('success=true'),
    'the report runs after the loop, on a failure the loop could not finish');
  // The last destination answer is kept for exactly this: a failure in the middle of the loop still has something to name.
  assert.match(body, /if\(frame\) seen=frame;/, 'the last answer the destination gave is remembered');
});

// ---- 4. every sentence is translated and exists ------------------------------------------------
test('VQ-4.6: each cause has one English sentence, all translated, and none is an orphan', () => {
  const pl = JSON.parse(fs.readFileSync(path.join(root, 'extension/settings/i18n/pl.json'), 'utf8'));
  const from = file.indexOf('const HANDOFF_FAILURE_TEXT = {');
  const block = file.slice(from, file.indexOf('\n        };', from));
  const table = Object.fromEntries([...block.matchAll(/'([a-z-]+)':\s*"([^"]*)"/g)].map((m) => [m[1], m[2]]));
  assert.deepEqual(Object.keys(table).sort(),
    ['ad', 'blocked', 'live-expired', 'no-media', 'silent', 'unreachable', 'wrong-page'],
    'one sentence per cause, and the unknown case has one too');
  for (const [code, sentence] of Object.entries(table)) {
    assert.ok(sentence in pl, code + ': the sentence is in the Polish table, so no English reaches a Polish profile');
  }
  assert.ok('The embed opened a different page; the original keeps playing' in pl,
    'and the wrong-page sentence, which is written inline at the call site');
  // The generic sentence is the fallback for "no cause named", so it must exist as a real sentence too.
  assert.match(file, /HANDOFF_FAILURE_TEXT\[code\] \|\| HANDOFF_FAILURE_TEXT\.silent/,
    'an unnamed cause falls back to the silent sentence, never to a code word');
});

// ---- 5. the report cannot fire on a success ---------------------------------------------------
test('VQ-4.6: a verified transfer says the success sentence and nothing else', () => {
  const body = bodyOf('continueHere');
  const successLine = /success=true;[\s\S]{0,400}?return true;/.exec(body);
  assert.ok(successLine, 'the success path returns true');
  // The report is guarded by `!success`, which is the only thing standing between a happy transfer and a "did not work"
  // notice. Pinning the guard is the point: an unguarded report would complain about every success.
  assert.match(body, /if\(!disposed && !success\) \{/);
  assert.match(body, /watchControls\(t\("Continued here"\)\)/,
    'and the success line is the card\'s own "Continued here"');
});

console.log('\nvideo-handoff-failure-notice (' + passed + ' passed)');
