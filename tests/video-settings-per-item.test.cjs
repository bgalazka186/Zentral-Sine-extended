'use strict';
/* VQ-1.29: "every item is a fresh browser, so owner settings reset per item. Volume, mute and rate set on item 1 are
 * gone on item 2."
 *
 * WHERE THE SETTINGS DIE, from the tree:
 *
 *   the actor    `State` ALREADY answers `volume` and `playbackRate` (and `muted`), so nothing has to be added to the
 *                content side to READ them -- the first half of the row is card-side only.
 *   the card     `refreshQueueClock` assigned `media.muted` and dropped volume and rate on the floor;
 *                `sendTransport`'s reply handler did the same with `data.volume`/`data.playbackRate`. So the card never
 *                even knew the numbers it was supposed to carry across.
 *   the boundary `detachTransport()` runs on every release, and every release is a new entry, so anything kept in the
 *                transport (`watchState` is rebuilt by `playWatch`) is gone before item 2 exists. The settings therefore
 *                have to live in a queue-level object that `playWatch` does not touch.
 *   the writer   the actor has `volumeRelative` and `rateRelative` (relative steps), and NO absolute setter. Carrying a
 *                level therefore needs either a target the relative step can reach (a loop, and each step is rounded by
 *                the element's own clamping) or one absolute action. Two relative steps to reach one volume is a drift
 *                engine; this test asks for the absolute action the row names (`setVolume`).
 *
 * THE RULE: the FIRST real answer of an entry seeds the queue's session, and every later entry has it re-applied after
 * its first media report. A queue is one listening session: the level the owner set on item 1 is the level item 2 opens
 * at, and an owner who changes volume on item 2 changes it for item 3.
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

/** A balanced-brace slice of a top-level `function name(` in the source. */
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

// ---- the actor: one absolute setter, so "the level it had" is not approached by steps -------------------------------
test('VQ-1.29: the actor can be told an absolute volume and rate, not only a relative step', () => {
  const control = actor.slice(actor.indexOf('  control({ id, action'), actor.indexOf('export { ZentralVideoBridgeChild'));
  assert.match(control, /case "setVolume":/, 'the actor has one absolute volume setter');
  const setVolume = control.slice(control.indexOf('case "setVolume":'), control.indexOf('case "rateRelative":'));
  assert.match(setVolume, /Number\.isFinite\(value\)/, 'it reads a number');
  assert.match(setVolume, /Math\.max\(\s*0,\s*Math\.min\(1,/, 'and clamps to the one range a media element allows');
  assert.match(setVolume, /media\.volume =/, 'it writes the element');
  // A positive absolute level is an audible choice, so it must also clear a mute the previous entry left behind --
  // otherwise "item 2 opens at 0.7" is true of `volume` and a lie in the owner's ears.
  assert.match(setVolume, /value > 0[\s\S]{0,40}media\.muted = false/, 'a positive level unmutes, like the relative step');

  assert.match(control, /case "setRate":/, 'and one absolute rate setter');
  const setRate = control.slice(control.indexOf('case "setRate":'));
  assert.match(setRate, /media\.playbackRate = Math\.max\(\s*0\.25,\s*Math\.min\(4,/, 'clamped to the same 0.25-4 window');

  // The two relative steps stay: a wheel or a keyboard step is still a step.
  assert.match(control, /case "volumeRelative":/);
  assert.match(control, /case "rateRelative":/);
});

// ---- the card: it reads both numbers the actor already sends ---------------------------------------------------------
test('VQ-1.29: the clock read keeps the volume and rate the actor answers with', () => {
  const clock = functionBody(preview, 'refreshQueueClock');
  assert.match(clock, /Number\.isFinite\(media\.volume\)/, 'the poll reads `volume`');
  assert.match(clock, /Number\.isFinite\(media\.playbackRate\)/, 'and `playbackRate`');
  // And through the session, not just into `watchState`: `watchState` is rebuilt by every `playWatch`, so a value kept
  // only there dies with the entry -- which is the whole bug.
  assert.match(clock, /queueSettingsFrom\(\s*media\s*\)|queueSettingsLearn\(/, 'the read feeds the queue-level session');
});

test('VQ-1.29: the transport reply keeps them too, so a change on THIS item is what item N+1 opens with', () => {
  const send = functionBody(preview, 'sendTransport');
  assert.match(send, /Number\.isFinite\(data\.volume\)/, 'a control reply reports volume');
  assert.match(send, /Number\.isFinite\(data\.playbackRate\)/, 'and rate');
});

// ---- the session: one object, one per queue, and it survives an entry change ----------------------------------------
test('VQ-1.29: the session is queue-level, not entry-level', () => {
  assert.match(preview, /let queueSettings = \{[^}]*\}/, 'one queue-level object holds the session');
  const sessionDecl = preview.slice(preview.indexOf('let queueSettings = {'), preview.indexOf('let queueSettings = {') + 220);
  assert.match(sessionDecl, /volume/, 'it carries volume');
  assert.match(sessionDecl, /muted/, 'mute');
  assert.match(sessionDecl, /rate/, 'and rate');
  // `detachTransport` is the release and it runs on EVERY entry change; `playWatch` rebuilds `watchState`. Either one
  // clearing the session would put the bug back, so both are pinned.
  assert.doesNotMatch(functionBody(preview, 'detachTransport'), /queueSettings\s*=\s*(?!\{)/,
    'a release does not forget the session: the next entry is the same listening session');
  assert.doesNotMatch(functionBody(preview, 'playWatch'), /queueSettings\s*=\s*(?!\{)/,
    'nor does opening an entry');
  // A new QUEUE is a new session: `start()` and `closeWatch()` are the two doors that mean "not the same listening".
  assert.match(preview, /function queueSettingsReset\(/, 'there is one way to start a fresh session');
});

test('VQ-1.29: the first answer of an entry seeds the session; later entries are the ones that get re-applied', () => {
  const learn = functionBody(preview, 'queueSettingsLearn');
  // The FIRST answer is the owner's own state for this queue (a fresh embed starts at the provider default, and a queue
  // that carried nothing must not invent 1.0 over a level the owner had set before the card existed).
  assert.match(learn, /if \(!queueSettings\.learned\) \{/, 'the unlearned case is the only one that seeds');
  assert.match(learn, /queueSettings = \{ learned: true, volume, muted, rate, seededFrom: media\.id \?\? null \}/,
    'and it writes the whole session at once, remembering which player taught it');
  assert.match(learn, /const firstOfThisEntry = !settingsAnswered\.has\(media\.id\)/,
    'a later entry s opening answer is its default, not the owner s choice');
  // Matched without a length window: the block's comment runs to four lines, and a `{0,200}` cap made this assertion
  // depend on how long the explanation is rather than on the rule.
  assert.match(learn, /if \(firstOfThisEntry\) \{[\s\S]*?settingsAnswered\.add\(media\.id\);\s*return false;/,
    'so it is not learned, and the entry still counts as answered');
  assert.match(learn, /if \(volume === null && rate === null\) return false/,
    'an answer with no numbers is not a seed: "no opinion" must stay "no opinion"');
  // Re-application happens for an entry that did NOT seed the session -- that is precisely item 2 and after.
  const apply = functionBody(preview, 'queueSettingsApply');
  assert.match(apply, /queueSettingsWanted\(\)/, 'the applier asks the one question "is there anything to carry?"');
  assert.match(apply, /setVolume/, 'and writes the level through the absolute action');
  // Best effort, like every other control on this card: an embed that cannot take it must not throw on a read.
  assert.match(apply, /catch/, 'a refused setting is not an exception in the poll');
});

test('VQ-1.29: the applier runs after the entry s first media report, and only once per entry', () => {
  const clock = functionBody(preview, 'refreshQueueClock');
  assert.match(clock, /queueSettingsApply\(/, 'the poll is where a new entry first reports, so it applies there');
  // Once per entry: every other read would write the same level again, and a rate write restarts the picture's smooth
  // path for no reason. `watchSettingsAppliedFor` keys it on the media id the actor hands out.
  // The guard lives in the applier (one question, one answer), and it is keyed on the media id the actor hands out, so a
  // re-entry into the SAME player is not re-applied and a new player always is.
  assert.match(functionBody(preview, 'queueSettingsApply'), /settingsApplied\.has\(media\.id\)/,
    'keyed on the entry, so one apply per entry');
  // And it must not fight the card's own deliberate mute handling: a muted start is a state the card manages, so the
  // applier leaves `muted` to it and only carries volume and rate.
  const apply = functionBody(preview, 'queueSettingsApply');
  assert.doesNotMatch(apply, /action: 'unmute'/, 'the applier does not unmute behind the muted-start logic');
});

test('VQ-1.29: a live item still gets the settings, and the apply costs nothing when there is nothing to apply', () => {
  const clock = functionBody(preview, 'refreshQueueClock');
  // The live branch returns early (VQ-1.27), so an apply placed after it would silently skip every live item -- and a
  // live stream has volume and a rate like any other.
  const liveReturn = clock.indexOf('if (watchState.adShowing)');
  const applyAt = clock.indexOf('queueSettingsApply(');
  assert.ok(applyAt > -1 && applyAt < liveReturn,
    'the apply happens before the ad/live early returns, so those entries carry the session too');
});

// ---- the row's own acceptance, driven: item 1 sets the level, item 2 receives it -----------------------------------
test('VQ-1.29: set the volume on item 1, advance, and item 2 is opened at that level', () => {
  // The real functions, lifted together and actually run through two entries, with a fake actor that keeps the actor's
  // own rules (a fresh player per entry, the same clamping, and the `selfActionAt` stamp a write produces). Source
  // assertions cannot prove this row -- the bug was a working reader whose value went nowhere -- so the session is
  // driven: the level is set on item 1, the queue advances, and item 2's element is read.
  const lifted = ['queueSettingsReset', 'queuePlayerLive', 'queueSettingsLearn', 'queueSettingsLearnReply',
    'queueSettingsWanted', 'queueSettingsApply'].map((name) => functionBody(preview, name)).join('\n');
  const players = new Map();
  const sent = [];
  let queueSettings, settingsAnswered = new Set(), settingsApplied = new Set(), settingsSettle = null;
  let watchBrowser = { id: 'browser' }, watchLease = { id: 'lease' }, watchMedia = null;
  let clock = 1000;
  const actorQuery = (name, data) => {
    sent.push({ name, ...data });
    // The actor's reply: the element as it is AFTER the action, plus its own stamp for having moved it.
    const player = players.get(data.id);
    if (data.action === 'setVolume' && player) {
      const before = player.volume;
      player.volume = Math.max(0, Math.min(1, data.value));
      if (data.value > 0) player.muted = false;
      if (player.volume !== before) player.selfActionAt = ++clock;
    }
    if (data.action === 'setRate' && player) {
      const before = player.rate;
      player.rate = Math.max(0.25, Math.min(4, data.value));
      if (player.rate !== before) player.selfActionAt = ++clock;
    }
    if (!player) return Promise.resolve(null);
    return Promise.resolve({ volume: player.volume, playbackRate: player.rate, muted: player.muted,
      selfActionAt: player.selfActionAt });
  };
  const scope = {
    get queueSettings() { return queueSettings; }, set queueSettings(v) { queueSettings = v; },
    get settingsAnswered() { return settingsAnswered; }, set settingsAnswered(v) { settingsAnswered = v; },
    get settingsApplied() { return settingsApplied; }, set settingsApplied(v) { settingsApplied = v; },
    get settingsSettle() { return settingsSettle; }, set settingsSettle(v) { settingsSettle = v; },
    get watchBrowser() { return watchBrowser; }, get watchLease() { return watchLease; },
    get watchMedia() { return watchMedia; },
    actorQuery, queueMedia: () => watchMedia, Number, Math, Map, Set, Promise, Object,
  };
  const api = vm.runInNewContext(
    lifted + '\n({ queueSettingsReset, queuePlayerLive, queueSettingsLearn, queueSettingsLearnReply,' +
    ' queueSettingsWanted, queueSettingsApply, get settings() { return queueSettings; } })', scope);
  // The module declares this at its own scope; the lift has only the functions, so it is seeded through the module's own
  // reset -- the same call `closeWatch()` makes for a fresh queue.
  api.queueSettingsReset();
  // A new entry: a new player element at the provider default, and the card looking at it.
  const openEntry = (id, volume = 1, rate = 1, muted = false) => {
    players.set(id, { id, volume, rate, muted, selfActionAt: 0 });
    watchMedia = { id, browser: watchBrowser, pageMediaKey: 'k', currentSrc: 's' };
    return players.get(id);
  };

  // Entry 1: the first answer of the queue seeds the session (0.35 -- the owner had already turned this one down).
  const item1 = openEntry(1, 0.35, 1.25);
  api.queueSettingsLearn({ id: 1, volume: 0.35, playbackRate: 1.25, muted: false });
  assert.equal(api.settings.volume, 0.35, 'the first answer of the queue is the seed');
  assert.equal(api.queueSettingsApply({ id: 1 }), false, 'and that player is never written back to');
  assert.deepEqual(sent, [], 'nothing was sent to the entry the numbers came from');

  // The owner turns it up to 0.7 through the card: a `Control` reply, which is a post-action answer.
  api.queueSettingsLearnReply({ volume: 0.7, playbackRate: 1.25, muted: false });
  assert.equal(api.settings.volume, 0.7, 'a change on item 1 is the session');

  // Entry 2: a NEW player at the provider default. Its first answer is that default, not the owner.
  const item2 = openEntry(2, 1, 1);
  api.queueSettingsLearn({ id: 2, volume: 1, playbackRate: 1, muted: false });
  assert.equal(api.settings.volume, 0.7, 'a fresh player s opening default does not overwrite the session');
  assert.equal(api.queueSettingsApply({ id: 2 }), true, 'and the session is pushed into it');
  // One apply per player: every poll would otherwise re-send the same two writes.
  assert.equal(api.queueSettingsApply({ id: 2 }), false, 'one apply per player, not one per read');
});

test('VQ-1.29: the write lands on item 2, and a stale answer cannot undo it', () => {
  // Same world, shorter: the point here is the ORDER the poll sees things in. A read already in flight when the write
  // goes out still says 1.0; learning it would put the provider default over the level item 2 was just given.
  const lifted = ['queueSettingsReset', 'queuePlayerLive', 'queueSettingsLearn', 'queueSettingsLearnReply',
    'queueSettingsWanted', 'queueSettingsApply'].map((name) => functionBody(preview, name)).join('\n');
  const players = new Map();
  const sent = [];
  let queueSettings, settingsAnswered = new Set(), settingsApplied = new Set(), settingsSettle = null;
  let watchBrowser = {}, watchLease = {}, watchMedia = null;
  const scope = () => ({
    get queueSettings() { return queueSettings; }, set queueSettings(v) { queueSettings = v; },
    get settingsAnswered() { return settingsAnswered; }, set settingsAnswered(v) { settingsAnswered = v; },
    get settingsApplied() { return settingsApplied; }, set settingsApplied(v) { settingsApplied = v; },
    get settingsSettle() { return settingsSettle; }, set settingsSettle(v) { settingsSettle = v; },
    get watchBrowser() { return watchBrowser; }, get watchLease() { return watchLease; },
    get watchMedia() { return watchMedia; },
    actorQuery: (name, data) => { sent.push({ name, ...data }); return Promise.resolve({ volume: data.value, playbackRate: 1, muted: false, selfActionAt: 33 }); },
    queueMedia: () => watchMedia, Number, Math, Map, Set, Promise, Object,
  });
  const api = vm.runInNewContext(
    lifted + '\n({ queueSettingsReset, queuePlayerLive, queueSettingsLearn, queueSettingsLearnReply,' +
    ' queueSettingsWanted, queueSettingsApply, get settings() { return queueSettings; },' +
    ' set settle(v) { settingsSettle = v; } })', scope());
  api.queueSettingsReset();
  watchMedia = { id: 1 };
  api.queueSettingsLearn({ id: 1, volume: 0.5, playbackRate: 1, muted: false });
  watchMedia = { id: 2 };
  api.queueSettingsLearn({ id: 2, volume: 1, playbackRate: 1, muted: false });
  assert.equal(api.queueSettingsApply({ id: 2 }), true, 'item 2 is written to');
  // Both numbers, because a rate of 1 is still a number the session has an opinion about -- the point is that the LEVEL
  // is what item 2 is given, not the provider default it opened with.
  assert.deepEqual(sent.map((c) => [c.action, c.value]), [['setVolume', 0.5], ['setRate', 1]],
    'the carried level is written once');
  // The stale answer: a read taken before the write, arriving after it. It is spent on arrival and cannot restore the
  // default -- this is the bug the first version of this file found, one entry later.
  assert.equal(api.queueSettingsLearn({ id: 2, volume: 1, playbackRate: 1, muted: false, selfActionAt: 0 }), false,
    'the first answer after a write is not evidence');
  assert.equal(api.settings.volume, 0.5, 'and cannot restore the default');
  // An answer stamped OLDER than the write it should describe is refused too: the reply landed and told the card when the
  // actor moved the element, so anything before that moment is the player as it was, not as it is.
  api.settle = { id: 2, notBefore: 50 };
  assert.equal(api.queueSettingsLearn({ id: 2, volume: 0.9, playbackRate: 1, muted: false, selfActionAt: 40 }), false,
    'an answer the actor has already acted past describes the past');
  assert.equal(api.settings.volume, 0.5, 'and is refused, not merely skipped');
  api.settle = null;
  // After the stamp, an answer is evidence again: the owner turns item 2 down to 0.4, and that is item 3's level.
  api.queueSettingsLearn({ id: 2, volume: 0.5, playbackRate: 1, muted: false, selfActionAt: 33 });
  api.queueSettingsLearn({ id: 2, volume: 0.4, playbackRate: 1, muted: false, selfActionAt: 33 });
  assert.equal(api.settings.volume, 0.4, 'a real change on item 2 is learned once the stale answer is spent');
});

test('VQ-1.29: a fresh queue seeds itself instead of inheriting the last one', () => {
  const lifted = ['queueSettingsReset', 'queuePlayerLive', 'queueSettingsLearn', 'queueSettingsLearnReply',
    'queueSettingsWanted', 'queueSettingsApply'].map((name) => functionBody(preview, name)).join('\n');
  const sent = [];
  let queueSettings, settingsAnswered = new Set(), settingsApplied = new Set(), settingsSettle = null;
  let watchBrowser = {}, watchLease = {}, watchMedia = { id: 1 };
  const api = vm.runInNewContext(
    lifted + '\n({ queueSettingsReset, queueSettingsLearn, queueSettingsWanted, queueSettingsApply,' +
    ' get settings() { return queueSettings; } })',
    { get queueSettings() { return queueSettings; }, set queueSettings(v) { queueSettings = v; },
      get settingsAnswered() { return settingsAnswered; }, set settingsAnswered(v) { settingsAnswered = v; },
    get settingsApplied() { return settingsApplied; }, set settingsApplied(v) { settingsApplied = v; },
      get settingsSettle() { return settingsSettle; }, set settingsSettle(v) { settingsSettle = v; },
      get watchBrowser() { return watchBrowser; }, get watchLease() { return watchLease; },
      get watchMedia() { return watchMedia; },
      actorQuery: (name, data) => { sent.push(data); return Promise.resolve({}); },
      queueMedia: () => watchMedia, Number, Math, Map, Set, Promise, Object });
  api.queueSettingsReset();
  api.queueSettingsLearn({ id: 1, volume: 0.2, playbackRate: 1, muted: false });
  assert.equal(api.queueSettingsWanted(), true);
  api.queueSettingsReset();
  assert.equal(api.queueSettingsWanted(), false, 'a closed queue keeps no level for the next one');
  assert.equal(api.settings.learned, false);
  // The next queue's own first answer seeds it -- even if that answer is the provider default, because for a NEW queue
  // the default IS the owner's starting state.
  api.queueSettingsLearn({ id: 9, volume: 1, playbackRate: 1, muted: false });
  assert.equal(api.settings.volume, 1);
  assert.equal(api.queueSettingsApply({ id: 9 }), false, 'and the seeding entry is not written back to');
  assert.deepEqual(sent, []);
});

// ---- the mute trap ----------------------------------------------------------------------------------------------------
test('VQ-1.29: one muted item must not open every later item silent', () => {
  const lifted = [functionBody(preview, 'queueSettingsReset'), functionBody(preview, 'queuePlayerLive'),
    functionBody(preview, 'queueSettingsLearn')].join('\n');
  let queueSettings, settingsAnswered = new Set(), settingsSettle = null;
  const api = vm.runInNewContext(
    lifted + '\n({ queueSettingsReset, queueSettingsLearn, get settings() { return queueSettings; } })',
    { get queueSettings() { return queueSettings; }, set queueSettings(v) { queueSettings = v; },
      get settingsAnswered() { return settingsAnswered; }, set settingsAnswered(v) { settingsAnswered = v; },
      get settingsApplied() { return new Set(); }, set settingsApplied(v) {},
      get settingsSettle() { return settingsSettle; }, set settingsSettle(v) { settingsSettle = v; },
      watchBrowser: {}, watchLease: {}, watchMedia: { id: 1 }, Number, Math, Set });
  // The module declares this at its own scope; seed it through the module's own reset, as `closeWatch()` does.
  api.queueSettingsReset();
  // A provider writes 0 into `volume` when its own mute button is used, so a mute arrives as volume 0 + muted true.
  api.queueSettingsLearn({ volume: 0.6, playbackRate: 1, muted: false });
  api.queueSettingsLearn({ volume: 0, playbackRate: 1, muted: true });
  assert.equal(api.settings.volume, 0.6, 'the level the owner chose survives the element being muted');
  assert.equal(api.settings.muted, true, 'and the mute itself is remembered');
  // Unmuting with the same level does not have to re-learn it: it is still there.
  api.queueSettingsLearn({ volume: 0.6, playbackRate: 1, muted: false });
  assert.equal(api.settings.volume, 0.6);
});

console.log(`\n${passed} settings-per-item checks passed`);
