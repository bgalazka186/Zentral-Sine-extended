'use strict';
/* VQ-4.1: "Pure `whyNoHandoff(source)` returns a reason code for every branch of `handoffEntry` and `canContinue`.
 * Test table, one row per branch."
 *
 * WHY THIS ROW EXISTS, read from what it unlocks rather than from the row's own wording: ↪ is currently HIDDEN whenever it
 * would refuse (VQ-4.2 is "show it disabled with the reason instead"), and "send the active tab" has to work without
 * discovery (VQ-4.5), which means it needs the same judgement applied to a tab nobody probed. Three rows all need one
 * answer to "may this source be handed over, and if not, why?" -- and a reason is only useful to all three if it is a CODE
 * the callers can compare, not a sentence they each have to write.
 *
 * The branches are taken from the two functions as they stand, one test row each, because the failure mode of a
 * refactor like this is a branch that quietly disappears: `handoffEntry` returns `null` eleven ways and three of them are
 * easy to lose in a merge. A table that names every branch is the only thing that notices.
 *
 * THE RULE THE TABLE ENCODES: `whyNoHandoff` is PURE -- it reads its argument and nothing else (no globals, no DOM, no
 * clock), so the table can be driven with plain objects and the card, the active-tab path and a stress run can all call it.
 * `handoffEntry` then becomes its only consumer of the "may" half, and `canContinue` its only consumer of the "now" half,
 * so a new branch added to either without a code fails this file.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const preview = fs.readFileSync(path.join(root, 'additional', 'video', 'ZentralVideoPreview.uc.js'), 'utf8');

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

// A source shaped like `deps.current`: a tab, its browser, the discovery data and an optional panel.
function source(overrides = {}) {
  const tab = {
    isConnected: true,
    closing: false,
    muted: false,
    attributes: {},
    hasAttribute(name) { return name in this.attributes; },
    getAttribute(name) { return name in this.attributes ? this.attributes[name] : null; },
  };
  const browser = { currentURI: { spec: 'https://www.youtube.com/watch?v=aaaaaaaaaaa' } };
  tab.linkedBrowser = browser;
  const base = { tab, browser, panel: null, data: { kind: 'video', paused: false } };
  const merged = { ...base, ...overrides };
  return merged;
}

const api = () => vm.runInNewContext(
  functionBody(preview, 'whyNoHandoff') + '\n({ whyNoHandoff })',
  { String, Number, Object,
    // The URL judgement is the card's own, faked here to "a youtube watch URL is a player" so this file tests the
    // DECISION and not VQ-1.x's parser (which has its own table). The label cleaner is needed because the decision asks
    // `watchEntry` for a real entry -- the title is stripped exactly as the handoff would strip it.
    watchEntry: (item) => (/youtube\.com\/watch\?v=/.test(item.url) ? { src: item.url } : null),
    cleanTabTitle: (label) => String(label || 'Video'),
  });

test('VQ-4.1: a source that may be handed over answers null, not a reason', () => {
  assert.equal(api().whyNoHandoff(source()), null, 'the happy path is silent');
});

test('VQ-4.1: one row per branch of handoffEntry', () => {
  const w = api();
  // Built through `source()` each time and THEN mutated: a spread of the tab would be a different object from its own
  // `linkedBrowser` target, and `browser-changed` (correctly) fires first for every row -- which is how the first run of
  // this table failed on "tab-closing".
  const rows = [
    ['tab-gone', { isConnected: false }],
    ['browser-changed', { browser: { currentURI: { spec: 'https://www.youtube.com/watch?v=bbbbbbbbbbb' } } }],
    ['panel', { panel: { id: 'some-panel' } }],
    ['tab-closing', { closing: true }],
    ['not-video', { data: { kind: 'audio', paused: false } }],
    // VQ-4.4: `paused` and `tab-muted` are NOT rows here any more. They stopped being refusals; the next test drives
    // them as the ALLOWED shapes they are, and the vocabulary test below still proves their sentences survive.
    ['sleeping', { attributes: { pending: 'true' } }],
    ['discarded', { attributes: { discarded: 'true' } }],
    ['container', { userContextId: 3 }],
  ];
  for (const [code, overrides] of rows) {
    const s = source();
    // `browser` and `panel` and `data` live on the source; the rest are facts about the TAB, which is the object that owns
    // `linkedBrowser`. Mutating the real tab (rather than replacing it) is what keeps the browser comparison intact.
    if ('browser' in overrides) s.browser = overrides.browser;
    if ('panel' in overrides) s.panel = overrides.panel;
    if ('data' in overrides) s.data = overrides.data;
    for (const key of Object.keys(overrides)) {
      if (key === 'browser' || key === 'panel' || key === 'data') continue;
      if (key === 'attributes') Object.assign(s.tab.attributes, overrides.attributes);
      else s.tab[key] = overrides[key];
    }
    assert.equal(w.whyNoHandoff(s), code, code + ' is its own reason code');
  }
});

test('VQ-4.4: a paused or muted original is ALLOWED, and both facts travel on the entry', () => {
  const w = api();
  // The two shapes the row is about. Neither is a refusal any more -- the handoff reads the clock from a paused element
  // just as well, and a muted one only has to be copied.
  const paused = source();
  paused.data = { kind: 'video', paused: true };
  assert.equal(w.whyNoHandoff(paused), null, 'a paused original may be sent');
  const muted = source({ muted: true });
  assert.equal(w.whyNoHandoff(muted), null, 'a muted original may be sent');
  // And the entry carries what the handoff needs to honour them: `continueHere` reads `s.data.paused` / `s.tab.muted`
  // through `handoffEntry`, so a future branch cannot quietly drop the state between the decision and the embed.
  const entry = functionBody(preview, 'handoffEntry');
  assert.match(entry, /entry\.paused = !!s\.data\?\.paused/, 'the paused state is recorded on the entry');
  assert.match(entry, /entry\.muted = !!s\.tab\?\.muted/, 'and so is the mute');
  // A silent-but-playing source and a paused one differ; the two fields are not the same field.
  assert.ok(!/entry\.paused = .*muted/.test(entry), 'pause and mute are not one bit');
});

test('VQ-4.1: a URL that is not a player is its own reason, and says so', () => {
  const w = api();
  // The URL is changed ON the tab's own browser: replacing `s.browser` with a different object is `browser-changed`, which
  // is the earlier truth about that source (and the first version of this test learned that the hard way).
  const other = source();
  other.tab.linkedBrowser.currentURI = { spec: 'https://example.com/article' };
  assert.equal(w.whyNoHandoff(other), 'not-playable');
  // A tab whose URL cannot be read at all (an unloaded browser) is not the same as "not a player": one may start
  // working, the other never will for this address.
  const unloaded = source();
  Object.defineProperty(unloaded.tab.linkedBrowser, 'currentURI', { get() { throw new Error('no context'); } });
  assert.equal(w.whyNoHandoff(unloaded), 'no-url');
});

test('VQ-4.1: one row per branch of canContinue, and the codes are distinct from handoffEntry\'s', () => {
  const w = api();
  // The "now" half: the source is fine, the CARD is not free.
  assert.equal(w.whyNoHandoff(source(), { busy: true }), 'busy');
  assert.equal(w.whyNoHandoff(source(), { queueItems: 2 }), 'queue-running');
  assert.equal(w.whyNoHandoff(source(), { playerHeld: {} }), 'player-held');
  // A refused source reports its own reason even when the card is also busy: the source is what the owner is looking at,
  // and a source reason is actionable while "busy" is a state that passes. VQ-4.4 replaced `paused` in this example (it
  // is allowed now) with `sleeping`, which is still a source problem.
  const asleep = source();
  asleep.tab.attributes.pending = 'true';   // a fact about the TAB, not the source: the loop above does the same
  assert.equal(w.whyNoHandoff(asleep, { busy: true }), 'sleeping');
});

test('VQ-4.1: the table is the whole vocabulary — every code the module can answer is in it, and no code is invented', () => {
  // Read the codes out of the function and compare to the table this file drives. A branch added without a test row fails
  // here rather than shipping an unreachable reason.
  const body = functionBody(preview, 'whyNoHandoff');
  // Quoted returns only. `return null` is the "no reason" answer and is not a code; a looser pattern matched it as `ull`
  // and reported the table as incomplete, which is how this line got its `'` requirement.
  const codes = [...body.matchAll(/return\s+'([a-z-]+)'/g)].map((m) => m[1]);
  const unique = [...new Set(codes)].sort();
  // Sorted on both sides, because `unique` is sorted: the point of the assertion is the SET, not the source order.
  // VQ-4.3 and VQ-4.4 each removed a code from the RETURNING set (a queue decides where, and a paused/muted original is
  // allowed), so this list is what the function can still answer. The other three words stay in NO_HANDOFF_TEXT -- and
  // the translator test asserts all fifteen are there -- because a sentence that exists but is unreachable is harmless,
  // while a code returned with no sentence would reach a tooltip as a bare hyphenated word.
  assert.deepEqual(unique, ['browser-changed', 'busy', 'container', 'discarded', 'no-url', 'not-playable', 'not-video',
    'panel', 'player-held', 'queue-running', 'sleeping', 'tab-closing', 'tab-gone'],
    'the codes are the ones the table drives');
  // Reasons a caller can act on differently, so they must not be folded into one "no": the three the row's unlocks need.
  for (const needed of ['queue-running', 'player-held', 'not-playable']) {
    assert.ok(unique.includes(needed), needed + ' stays its own code: VQ-4.3 and VQ-4.5 branch on it');
  }
});

test('VQ-4.1: it is pure — no globals, no DOM, no clock', () => {
  const body = functionBody(preview, 'whyNoHandoff');
  for (const forbidden of ['document', 'window', 'Services', 'Date.now', 'gBrowser', 'watchItems', 'watchBrowser',
    'disposed', 'handoffBusy']) {
    assert.ok(!body.includes(forbidden), 'whyNoHandoff must not read ' + forbidden + ': it is a pure question');
  }
  // And the two functions that own the decision are its only consumers of the answer, so a branch cannot drift.
  assert.match(functionBody(preview, 'handoffEntry'), /whyNoHandoff\(/, 'handoffEntry asks it');
  assert.match(functionBody(preview, 'canContinue'), /whyNoHandoff\(/, 'canContinue asks it');
});

test('VQ-4.1: handoffEntry keeps its exact answer — a reason where it said null, and the same entry where it did not', () => {
  // The refactor may not change behaviour: the old function returned null for every reason and an object when fine.
  const entry = functionBody(preview, 'handoffEntry');
  assert.match(entry, /if \(whyNoHandoff\(/, 'the old chain of conditions is the reason function\'s job now');
  assert.match(entry, /return null/, 'and it still answers null when there is a reason');
  // VQ-4.4 added two facts to the ENTRY (paused, muted) and one early return; the object the handoff receives is the
  // same four fields it always was, which is what a caller depends on.
  assert.match(entry, /return \{entry,url,tab:s\.tab,b:s\.browser\}/, 'the success shape is unchanged');
  assert.match(entry, /if \(!entry\) return null;/, 'and a refused entry is still a null, not a partial object');
});

console.log(`\n${passed} why-no-handoff checks passed`);
