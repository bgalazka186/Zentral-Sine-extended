'use strict';
/* THE TAB CLOSES, THE VIDEO STAYS (6l.1a -- the owner's "continue in video").
 *
 * The owner: "when I watch video on youtube and I want to close the site without stopping
 * listening to the video." The hard part already existed -- `continueHere()` proves the target is
 * playing, waits for the copy to play, aligns the clock, pauses the original and offers to unload
 * it -- but it could only be started from the card's ↪ button while the tab was still open. This
 * file pins the automatic half: `TabClose` arrives BEFORE the tab is detached, the offer uses the
 * existing gate, and the same button serves it.
 *
 * What is checked, in order:
 *   1. the offer is made from the TabClose branch, before the cache entry is dropped;
 *   2. it refuses everything `canContinue` refuses (one gate, not a second copy of the rules);
 *   3. it is ONE press on the card, not a popup;
 *   4. it is cleared by every path that starts a queue or tears the card down, so it can never fire
 *      later against a source that has moved on;
 *   5. the button the owner presses is the existing ↪, so there is no second action to learn.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// A window of N characters is a clock: it "covers the code" only until a comment is added above it, and then it fails
// for a reason that has nothing to do with the rule it checks. These two read a function's BODY, brace-matched.
function bodyOf(source, name) {
  const start = source.indexOf('function ' + name + '(');
  assert.ok(start >= 0, 'the card still defines ' + name);
  let depth = 0;
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error('unbalanced body for ' + name);
}

const root = path.join(__dirname, '..');
const card = fs.readFileSync(path.join(root, 'additional/video/ZentralVideoPreview.uc.js'), 'utf8');
const sidebar = fs.readFileSync(path.join(root, 'additional/video/controllers/ZentralVideoSidebar.js'), 'utf8');
let passed = 0;
const ok = (name) => { passed++; console.log('ok -', name); };

function slice(from, to) {
  const a = card.indexOf(from);
  assert.ok(a > 0, 'found ' + from);
  const b = card.indexOf(to, a);
  assert.ok(b > a, to + ' follows ' + from);
  return card.slice(a, b);
}

// ---- 1. the offer is made while the tab still exists ---------------------------------------
{
  const onTab = slice('const tab = event.target;', 'const onRenderPref');
  assert.match(onTab, /event\.type === "TabClose"[\s\S]{0,200}offerClosingVideo\(tab\)/,
    'the closing tab is offered before anything forgets it');
  assert.match(onTab, /offerClosingVideo\(tab\);[\s\S]{0,120}discoveryCache\.delete/,
    'and before the discovery cache entry is dropped, which is where the video is read from');
  // The offer is only in the TabClose branch: a TabSelect must not offer anything.
  const before = onTab.slice(0, onTab.indexOf('TabClose'));
  assert.ok(!/offerClosingVideo/.test(before), 'nothing offers a video on open/select/attr change');
  ok('a closing tab is offered from the TabClose branch, before the cache forgets it');
}

// ---- 2. one gate: it cannot offer what the ↪ button would refuse ----------------------------
{
  const offer = slice('function offerClosingVideo(', 'function clearClosingOffer(');
  assert.match(offer, /if \(!canContinue\(source\)\) return false;/,
    'the offer reuses canContinue, so the rules live in one place');
  const canContinue = slice('function canContinue(s) {', '// The handoff reads and changes');
  // VQ-4.1: the three card-side facts are still the gate, and are still the only place they are tested -- but they now
  // travel as `options` into the ONE pure reason function instead of being `!`-chains here. So the assertion is that each
  // fact still reaches it, by the name the reason function gives it.
  // VQ-4.2 moved the three facts into `cardHandoffFacts()`, because the sidebar now asks the SAME question
  // ("why is ↪ refused?") and the two answers must not disagree about the same button. So: the facts are still all
  // three, they are still the only place they are read, and both callers go through the one supplier.
  // An arrow, not a `function`, so it is sliced by its own markers rather than `bodyOf`.
  const facts = slice('const cardHandoffFacts = () => ({', 'function canContinue(s) {');
  assert.match(facts, /busy: handoffBusy/, 'no second handoff while one is running');
  assert.match(facts, /queueItems: watchItems\.length/, 'never over a queue that is already playing');
  assert.match(facts, /playerHeld: !!window\.ZentralMediaPlayer\?\.current/, 'never over a live player');
  assert.match(canContinue, /whyNoHandoff\(s,\s*cardHandoffFacts\(\)\)/,
    'and only for a source the reason function accepts');
  assert.equal((card.match(/queueItems: watchItems\.length/g) || []).length, 1,
    'the card facts are written once, so the button and its tooltip cannot disagree');
  // handoffEntry owns the tab conditions; the offer must not restate them. They live in `whyNoHandoff` now, and
  // `handoffEntry` is its first caller -- so the conditions are read where they are written.
  // `bodyOf`, not `slice`: the first attempt sliced to `function handoffEntry(`, which is a marker that can now appear
  // BEFORE the function (this file's own header text mentions it), and the slice then contained the wrong text.
  const entry = bodyOf(card, 'whyNoHandoff');
  // The rule names follow the function that now owns them: `whyNoHandoff` reads its argument as `s`, so the conditions are
  // `s.tab.isConnected`, `s.data.paused`, and so on. The list is the same six; only the receiver changed.
  // VQ-4.4 removed `paused` and `tab-muted` from the reason function: a paused or muted original may be sent now. The
  // four that remain are the ones that make a source impossible to continue, and they are still only written once.
  for (const [rule, inOffer] of [['tab?.isConnected', 'tab.isConnected'],
    ["('pending')", 'pending'], ["('discarded')", 'discarded'], ['userContextId', 'userContextId']]) {
    assert.ok(entry.includes(rule), 'the reason function still refuses ' + rule);
    assert.ok(!offer.includes(inOffer), 'the offer does not restate ' + inOffer);
  }
  ok('the offer shares the handoff gate instead of copying its rules');
}

// ---- 3. one press, not a popup --------------------------------------------------------------
{
  const offer = slice('function offerClosingVideo(', 'function clearClosingOffer(');
  // The offer is the SIDEBAR's ↪ (the only card that has one). Round 9 fixed this: the offer
  // used to write a title onto `watchCard._controls.handoff`, a node that does not exist, so the
  // button the owner was told to press stayed invisible.
  assert.match(offer, /refreshCard\(\)/, 'the offer makes the card show its button');
  const offerCode = offer.replace(/\/\/[^\n]*/g, "");
  assert.ok(!/_controls\.handoff/.test(offerCode), 'and stops decorating a node that does not exist');
  // The words live where the button lives (the sidebar), and the card line says the short form.
  assert.match(sidebar, /Keep the video after the tab closes/, 'the button names what the press will do');
  assert.match(offer, /Keep the video/, 'and the card says the short form');
  assert.ok(!/confirm\(|prompt\(|alert\(|openPopup/.test(offer), 'nothing modal is opened');
  // It does not start playback by itself: closing a tab is not asking to play something.
  assert.ok(!/playWatch\(|continueHere\(|continueClosing\(/.test(offer),
    'the offer never starts the handoff on its own');
  ok('the offer is one press on the card, and it never plays anything by itself');
}

// ---- 4. every path that moves on clears it --------------------------------------------------
{
  assert.match(bodyOf(card, 'closeWatch'), /clearClosingOffer\(\)/, 'closing the card clears the offer');
  // The whole `start` method, found by balanced braces: a fixed 900-character window stopped covering it once the
  // method grew (VQ-2.9/2.9b), and a window that silently misses the code it checks is worse than no test.
  const startAt = card.indexOf('start(items, opts = {}) {');
  assert.ok(startAt > 0, 'start() is in the card');
  let depth = 0, startBody = '';
  for (let i = card.indexOf('{', card.indexOf(')', startAt)); i < card.length; i += 1) {
    if (card[i] === '{') depth += 1;
    else if (card[i] === '}') { depth -= 1; if (depth === 0) { startBody = card.slice(startAt, i + 1); break; } }
  }
  assert.match(startBody, /clearClosingOffer\(\)/, 'starting a queue clears the offer');
  const clear = slice('function clearClosingOffer(', 'async function continueClosing(');
  assert.match(clear, /data-closing-offer/, 'the card attribute goes with it');
  assert.match(clear, /clearTimeout/, 'and the timer, so nothing fires later');
  assert.match(clear, /closingOffer = null/);
  ok('an offer cannot outlive the source it was made for');
}

// ---- 5. the button the owner presses is the existing one -----------------------------------
{
  assert.match(sidebar, /deps\.hasClosingOffer\?\.\(\)[\s\S]{0,160}continueClosing/,
    'the ↪ button tries the closing offer first, because that tab is already gone');
  assert.match(sidebar, /if \(await deps\.continueClosing\?\.\(\)\) return;/,
    'and a success ends there instead of trying the second path');
  // VQ-4.2 changed what "visible" means: the button is now shown whenever there IS a source, refused or not, and the
  // closing offer keeps it when the source's tab is already gone. Hiding is reserved for "nothing to talk about".
  assert.match(sidebar, /deps\.box\._handoff\.hidden = !offered && !deps\.current/,
    'the button is visible when there is a source, or when the closing offer applies');
  assert.match(sidebar, /Keep the video after the tab closes/,
    'with the words for this case, not the generic transfer label');
  assert.ok((sidebar.match(/createElement\("button"\)/g) || []).length > 5,
    'no new button was added, the existing one was taught');
  ok('one button, two reasons: nothing new for the owner to learn');
}

console.log('tab-close-continue (' + passed + ' passed)');
