'use strict';
/* VQ-4.4: "Paused and muted originals are allowed. Paused: continue at the saved position. Muted: the embed starts
 * muted (carry the state). Tests with fake sources."
 *
 * WHY THIS WAS REFUSED, read from the code rather than from the report: `continueHere` verified the transfer by waiting for
 * the DESTINATION to advance and comparing it with the ORIGINAL's clock, then paused the original. Three of its conditions
 * called that verification "the original must be playing":
 *   - the first read was rejected if `orig.paused`,
 *   - the confirming read was rejected if the original was paused then (and its drift check assumes a moving clock),
 *   - the pause step required a `pausedByUs` reply, which an already-paused element cannot give.
 * And `whyNoHandoff` turned those three into two codes, so the button said "the original is paused; play it first" and
 * "the source tab is muted". Neither is a defect in the video: the position reads from a paused element, and a mute is a
 * value to copy. This file drives the REAL `continueHere` (lifted, as `video-continue-here` does) through both shapes and
 * pins the four things that make them work:
 *
 *   1. a paused original is accepted, starts at its saved position, and does not try to pause an already-paused element;
 *   2. a paused original gets NO sleep offer, because there is nothing left playing to put to sleep;
 *   3. a muted original's mute reaches the embed exactly once, on the entry's first answer, through the actor's own `mute`
 *      action, and never re-mutes an entry the owner has since unmuted;
 *   4. a still-playing original keeps the old behaviour exactly -- including the pause and the sleep offer -- so the fix
 *      cannot have widened into "we stopped pausing anything".
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const file = fs.readFileSync(path.join(root, 'additional/video/ZentralVideoPreview.uc.js'), 'utf8');

// Async-aware: `continueHere` is a promise, and a harness that does not await would count a FAILED transfer as a pass
// (which is exactly what the first run of this file did).
const queue = [];
const test = (name, fn) => { queue.push({ name, fn }); };
const done = async () => {
  let passed = 0;
  for (const { name, fn } of queue) { await fn(); passed += 1; console.log('ok -', name); }
  console.log('\nvideo-handoff-paused-muted (' + passed + ' passed)');
};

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

// The slice `video-continue-here` lifts: the handoff block, from its state declarations to the pref watcher.
const handoffCode = (() => {
  const from = file.indexOf('        let handoffBusy');
  const to = file.indexOf('        const onPref = () =>', from);
  assert.ok(from > 0 && to > from, 'the handoff block is where this test expects it');
  return file.slice(from, to);
})();

const URL_OK = 'https://www.youtube.com/watch?v=aaaaaaaaaaa';
const SRC = 'https://www.youtube-nocookie.com/embed/aaaaaaaaaaa?autoplay=1';

/**
 * Drive `continueHere` for one source shape.
 * `original` chooses what the FIRST read of the original tab answers: 'playing', 'paused' or 'muted'.
 * `ownerUnmutes` makes the confirming read report `muted: false`, which is the "do not re-mute what I unmuted" case.
 */
async function run(original, { ownerUnmutes = false } = {}) {
  let ticks = 0, startedAt, pauses = 0, undos = 0, muted = 0, closed = 0;
  // The DESTINATION's own mute. The card copies the source's mute into the embed (`probe(..., 'settings')`) and then
  // waits for the destination to report it -- so a fake that ignores the write would make every muted original look like
  // a failed transfer, which is precisely the check working, not a defect.
  let destinationMuted = false;
  const browser = { currentURI: { spec: URL_OK } };
  const tab = { isConnected: true, linkedBrowser: browser, hasAttribute: () => false, muted: original === 'muted' };
  const source = { tab, browser, data: { kind: 'video', paused: original === 'paused' } };
  const owner = { current: null };
  const sleepOffers = [];

  const ctx = {
    current: source, URL, Date: { now: () => ticks * 350 }, window: { ZentralMediaPlayer: owner },
    disposed: false, enabled: () => true,
    watchItems: [], watchSession: 0, watchLease: null,
    watchEntry: () => ({ src: SRC }), cleanTabTitle: (label) => String(label || 'Video'),
    box: { parentNode: {} }, refreshCard() {}, t: (text) => text, watchControls() {},
    notifyQueue() {}, watchQueue: { add: () => ({ added: 0 }) }, handoffReason: () => '',
    // VQ-4.3: `continueHere` asks this FIRST now. A free card (no queue, no player) is the 'start' path this file drives.
    planHandoffAdd: () => ({ mode: 'start' }),
    cardHandoffFacts: () => ({ busy: false, queueItems: 0, playerHeld: false }),
    playWatch(_index, at) { startedAt = at; ctx.watchLease = owner.current = { browser: {} }; return true; },
    closeWatch() { closed += 1; ctx.watchLease = owner.current = null; },
    setTimeout: (fn) => { ticks += 1; queueMicrotask(fn); },
    set sleepOffer(value) { sleepOffers.push(value); },
    get sleepOffer() { return sleepOffers[sleepOffers.length - 1] || null; },
    async mockProbe(b, op) {
      const isOriginal = b === browser;
      // The first read of the destination is an entry point, the second is what proves it advanced.
      const base = {
        href: isOriginal ? URL_OK : SRC, epoch: isOriginal ? 1 : 2, src: 'blob:x',
        duration: 600, rate: 1, volume: 1, muted: isOriginal ? false : destinationMuted,
        time: 120 + ticks * 0.35, paused: false, pausedByUs: false, live: false,
      };
      if (op === 'pause') { pauses += 1; return { ...base, paused: true, pausedByUs: true }; }
      if (op === 'undoPause') { undos += 1; return base; }
      if (op === 'settings') {
        // The actor's absolute setter: the embed takes the level the card writes, and every later read reports it.
        if (typeof arguments[2]?.muted === 'boolean') destinationMuted = arguments[2].muted;
        return { ...base, muted: destinationMuted };
      }
      if (op === 'mute') { muted += 1; return { ...base, muted: true }; }
      if (!isOriginal) return base;
      // The original's own answer.
      const wasPaused = original === 'paused';
      const isMuted = original === 'muted' && !(ownerUnmutes && ticks > 0);
      return { ...base, paused: wasPaused, muted: isMuted };
    },
  };
  // `sleepOffer` is a `let` in the module; the vm needs the same name to assign to, and a getter/setter pair keeps the
  // assignments observable without copying the source.
  delete ctx.sleepOffer;
  Object.defineProperty(ctx, 'sleepOffer', {
    configurable: true,
    get() { return sleepOffers[sleepOffers.length - 1] || null; },
    set(value) { sleepOffers.push(value); },
  });

  // `current` and `handoffBusy` are `let`s in the module; the lifted block declares its own, so `continueHere`'s default
  // argument is the block's `current`, which starts null. That is the real shape when the card has no source -- and this
  // file always passes one explicitly, so it is only the debug probe that would notice.
  // The lifted block DECLARES its own `probe`, so the fake has to replace that binding rather than sit beside it -- the
  // first run of this file silently used the real actor probe, which answers null without a browser, and every transfer
  // "failed" for a reason that had nothing to do with the row.
  const code = bodyOf('whyNoHandoff') + '\n' + bodyOf('handoffEntry') + '\n' + handoffCode
    + '\nprobe = mockProbe;\n({ continueHere, handoffEntry, probe })';
  // `cleanTabTitle` lives outside the lifted block in the real module; provide it before the code runs.
  ctx.cleanTabTitle = (label) => String(label || 'Video');
  const api = vm.runInNewContext('const TAB_TITLE_SUFFIX = [];\n' + code, ctx);
  const result = await api.continueHere(source, () => true);
  return { result, startedAt, pauses, undos, muted, closed, destinationMuted,
    sleepOffers: sleepOffers.filter(Boolean) };
}

// ---- 1. a paused original is accepted and starts where it stopped ------------------------------
test('VQ-4.4: a paused original is sent, and the embed starts at the paused position', async () => {
  const run1 = await run('paused');
  assert.equal(run1.result, true, 'the transfer succeeded, where it used to be refused before it began');
  assert.equal(run1.startedAt, 120, 'the destination starts at the original\'s saved position');
  assert.equal(run1.pauses, 0, 'nothing was paused: it was already paused, and `pause` would report pausedByUs false');
  assert.equal(run1.closed, 0, 'and no half-built queue was torn down');
});

test('VQ-4.4: a paused original gets no sleep offer, because nothing is left playing', () => {
  // The offer's job is "the video you left behind keeps making noise". A paused one cannot, and `sleepOriginal` would
  // refuse it anyway (the clock in its proof has not moved). Offering it would be a button that cannot work.
  const body = bodyOf('continueHere') || handoffCode;
  assert.match(body, /if\(!orig\.paused\) sleepOffer=\{tab,b,url,paused,lease\}/,
    'the sleep offer is made only for a source that was playing');
});

// ---- 2. a muted original carries the mute -----------------------------------------------------
test('VQ-4.4: a muted original is sent, and its mute is written to the embed rather than assumed away', async () => {
  const run2 = await run('muted');
  assert.equal(run2.result, true, 'the transfer succeeded');
  assert.equal(run2.startedAt, 120, 'and it still starts at the saved position');
  assert.equal(run2.destinationMuted, true, 'the embed ended up muted, because the verification requires it to match');
  assert.ok(run2.sleepOffers.length > 0, 'a playing original still gets its sleep offer');
});

test('VQ-4.4: the mute is one write per entry, through the actor, and never re-applied', () => {
  const apply = bodyOf('queueStartMuteApply');
  assert.match(apply, /if \(!entry\?\.muted/, 'only an entry whose source was muted');
  assert.match(apply, /queueMuteApplied\.has\(entry\)/, 'once per entry');
  assert.match(apply, /action: 'mute'/, "the actor's own action, not a level written as 0");
  assert.match(apply, /watchState\.muted = true/, 'and the card shows the state it asked for');
  // "Once" is a WeakSet, not a boolean on the entry: the same entry can be played twice.
  assert.match(file, /const queueMuteApplied = new WeakSet\(\);/, 'the memory is per entry object');
  // Applied on the entry's first answer, beside the session settings, and inside the same guard.
  assert.match(file, /try \{ queueSettingsLearn\(media\); queueSettingsApply\(media\); queueStartMuteApply\(media\); \} catch \(_\) \{\}/,
    'on the first read of the entry, exactly where the session level is applied');
});

// ---- 3. the old behaviour is untouched for a playing original ---------------------------------
test('VQ-4.4: a playing original is still paused by us, with its sleep offer', async () => {
  const run3 = await run('playing');
  assert.equal(run3.result, true);
  assert.equal(run3.pauses, 1, 'we still pause the original we took the video from');
  assert.equal(run3.destinationMuted, false, 'and a source that was not muted leaves the embed audible');
  assert.ok(run3.sleepOffers.length > 0, 'the offer is still made');
});

// ---- 4. the decision and the effect agree ------------------------------------------------------
test('VQ-4.4: the two refusal codes are gone from the decision, and the entry carries what replaced them', () => {
  const body = bodyOf('whyNoHandoff');
  assert.ok(!/return 'paused'/.test(body), 'a paused original is no longer a reason');
  assert.ok(!/return 'tab-muted'/.test(body), 'nor is a muted one');
  const entry = bodyOf('handoffEntry');
  assert.match(entry, /entry\.paused = !!s\.data\?\.paused/, 'the pause travels on the entry');
  assert.match(entry, /entry\.muted = !!s\.tab\?\.muted/, 'and so does the mute');
  // And `continueHere` re-reads the mute from the live element before it starts, so the entry cannot go stale between the
  // decision and the play.
  const cont = bodyOf('continueHere');
  assert.match(cont, /entry\.muted = !!orig\.muted/, 'the live value wins at the moment of the transfer');
  // The word for each still exists in the refusal TABLE, so a tooltip can name them if any caller ever asks again.
  assert.match(file, /'paused': "The original is paused; play it first"/);
  assert.match(file, /'tab-muted': "The source tab is muted"/);
});

done().catch((error) => { console.error(error); process.exitCode = 1; });
