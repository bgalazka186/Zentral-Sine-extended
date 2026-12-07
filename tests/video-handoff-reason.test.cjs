'use strict';
/* VQ-4.2: "when a source exists but is refused, show ↪ DISABLED with `title` = the reason, instead of `hidden`.
 * Hide only when there is no source at all."
 *
 * WHY THE BUTTON VANISHED, in the owner's words and in the code's: `canContinue()` returned `false` for ten different
 * reasons -- the tab closed, the tab navigated, a panel, a closing tab, a non-video, a paused original, a sleeping tab, a
 * discarded tab, a muted tab, a container tab, an unreadable URL, an unplayable address -- plus the card's three. The
 * sidebar answered every one of them with `hidden = true`, so "the source is paused" and "there is no source" looked
 * exactly alike: the row had one fewer icon and no explanation anywhere. The owner reported it as the button missing.
 *
 * The split this file pins:
 *   - NO SOURCE          -> hidden (there is nothing to talk about)
 *   - A REFUSED SOURCE   -> in the row, `aria-disabled="true"`, `title` = WHY
 *   - A USABLE SOURCE    -> in the row, `aria-disabled="false"`, `title` = what the button does
 *   - A CLOSING OFFER    -> its own words win (6l.1a), because that tab is already gone
 *
 * It is `aria-disabled`, never `disabled`: a native disabled button swallows the click AND is skipped by hover in some
 * platforms, and the tooltip is the entire fix. A press on the dimmed button shows the same sentence in the card's
 * feedback line, so a click never does nothing silently.
 *
 * Driven for real: the sidebar factory is created with a fake DOM and the REAL `refreshCard`, and the reason strings are
 * read out of the preview's own `NO_HANDOFF_TEXT` table -- both halves, not one file asserted against its own text.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { document } = require('./helpers/fake-dom.cjs')();

const root = path.join(__dirname, '..');
const sidebarFile = fs.readFileSync(path.join(root, 'additional/video/controllers/ZentralVideoSidebar.js'), 'utf8');
const previewFile = fs.readFileSync(path.join(root, 'additional/video/ZentralVideoPreview.uc.js'), 'utf8');

let passed = 0;
const test = (name, fn) => { fn(); passed += 1; console.log('ok -', name); };
const el = (tag) => document.createElement(tag);

// The one sentence per code, read from the module that owns it.
const REASONS = (() => {
  const from = previewFile.indexOf('const NO_HANDOFF_TEXT = {');
  assert.ok(from > 0, 'the refusal table is in the preview module');
  const block = previewFile.slice(from, previewFile.indexOf('\n        };', from));
  const table = {};
  for (const m of block.matchAll(/'([a-z-]+)':\s*"((?:[^"\\]|\\.)*)"/g)) table[m[1]] = m[2];
  return table;
})();

// A mounted-enough card: every node `refreshCard` touches, because a missing one turns "this rule is wrong" into
// "the test could not run" (which is how the fake DOM's missing `toggleAttribute` was found).
function card(overrides = {}) {
  const box = el('div');
  const buttons = ['_autoButton', '_compactButton', '_enlargeAction', '_framingButton', '_grip', '_handoff', '_hideButton',
    '_nextButton', '_openButton', '_pinButton', '_skipBackButton', '_skipForwardButton', '_subsButton'];
  for (const name of buttons) box[name] = el('button');
  box._sourceCount = el('span');
  box._feedback = el('span');
  box._dropHint = el('div');
  const deps = {
    box, picture: el('div'), controlBar: el('div'), sourceList: el('div'), caption: el('div'),
    sources: [], current: null, enabled: () => true, videoHidden: false, featureOn: () => false,
    canContinue: () => true, handoffReason: () => '', hasClosingOffer: () => false,
    renderSidebarSources() {}, refreshRendererOptions() {}, sourceKey: () => '', sameSource: () => false,
    captionNode: el('div'), captionText: '', seekBar: el('input'), previewModeNotice: el('div'),
    // The rest of `refreshCard`'s reads. They are stubs, not subjects: this file is about the ↪ line, and a missing
    // stub would only prove that a fake cannot reach the code.
    framingChoice: () => 'auto', cropStates: new Map(), diagnostics: { anchor: null },
    previewMode: '', previewBrowser: null, heightPx: 0, pinnedSource: null, compactPaused: false,
    nextStillCapture: 0, progressBusy: false, sourceCapabilities: el('div'),
    muteButton: el('button'), playButton: el('button'), visibilityObserver: null, dragState: null,
    Services: { prefs: { getStringPref: (_, d) => d, getIntPref: (_, d) => d, getBoolPref: (_, d) => d } },
    // The real module injects `t: label => t(label)`; here the English passes through untouched, which is what the
    // toolbox shows before a Polish profile is active.
    text: (label) => label,
    canOpenSourceTab: () => true, autoShowVideo: false, cardCompact: false, compactResumeSource: null,
    paint: () => {}, updatePaintTimer: () => {}, setButtonIcon: () => {}, showState: () => {},
    ...overrides,
  };
  return deps;
}

// A deps object whose UNKNOWN reads are no-ops. `refreshCard` touches the whole card, not just the ↪ line, and every
// missing stub so far failed as "the test cannot reach the code" rather than as a defect -- so the ones this file cares
// about are declared above and everything else answers "nothing", which is what a card with no state should say.
const FALSE_FLAGS = new Set(['disposed', 'compactPaused', 'videoHidden', 'hiddenByLayout', 'previewVisible',
  'progressBusy', 'fillWidth', 'testingAll', 'experimentalBridgeDisabled']);

function permissive(deps) {
  return new Proxy(deps, {
    get(target, key) {
      if (key in target) return target[key];
      if (typeof key === 'symbol') return undefined;
      // A missing FLAG must read false. `mount()` starts with `if (deps.disposed || ...) return`, so a stub function here
      // is truthy and the card silently refuses to build -- which looks exactly like a broken feature in the assertions.
      if (FALSE_FLAGS.has(key)) return false;
      // Everything else is a callback: `refreshCard` reads the whole card, and a missing stub should be "nothing to do",
      // not "the test cannot reach the code".
      return key.startsWith('_') ? undefined : () => undefined;
    },
  });
}

function ui(rawDeps) {
  const deps = permissive(rawDeps);
  let made;
  const loader = { load() {}, create() {}, define(_, make) { made = make(deps); } };
  const context = {
    Services: { prefs: { getStringPref: (_, d) => d, getIntPref: (_, d) => d, getBoolPref: (_, d) => d } },
    window: { ZentralModuleLoader: loader }, document,
    getComputedStyle: () => ({ display: 'block' }),
    // The card schedules its own repaints; this file is not a clock test.
    setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
    ResizeObserver: class { observe() {} disconnect() {} },
    MutationObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame: () => 0, cancelAnimationFrame: () => {},
    queueMicrotask: (fn) => fn(),
  };
  vm.runInNewContext(sidebarFile, context);
  assert.ok(made, 'the sidebar factory was created');
  return made;
}

const source = () => ({ data: { kind: 'video' }, tab: { label: 'A video' }, browser: {} });

// ---- 1. no source: nothing to explain, so nothing is shown ----------------------------------
test('VQ-4.2: with no source the button is hidden — the one case where hiding is honest', () => {
  const deps = card({ current: null });
  ui(deps).refreshCard();
  assert.equal(deps.box._handoff.hidden, true, 'no source, no button');
  assert.equal(deps.box._handoff.getAttribute('aria-disabled'), 'false', 'and it is not left looking refused');
});

// ---- 2. a refused source: shown, dimmed, with the reason -------------------------------------
test('VQ-4.2: a refused source keeps the button in the row, dimmed, with its reason as the tooltip', () => {
  for (const [code, sentence] of Object.entries(REASONS)) {
    const deps = card({ current: source(), handoffReason: () => sentence, canContinue: () => false });
    ui(deps).refreshCard();
    const button = deps.box._handoff;
    assert.equal(button.hidden, false, code + ': the button stays in the row');
    assert.equal(button.getAttribute('aria-disabled'), 'true', code + ': and looks unavailable');
    assert.equal(button.title, sentence, code + ': the reason is the tooltip');
    assert.equal(button.getAttribute('aria-label'), sentence, code + ': and the accessible name');
    assert.notEqual(button.disabled, true, code + ': never a native `disabled`, which would eat the tooltip and the press');
  }
});

// ---- 3. a usable source: the label it always had ---------------------------------------------
test('VQ-4.2: a usable source is not dimmed, and says what pressing it does', () => {
  const deps = card({ current: source(), handoffReason: () => '', canContinue: () => true });
  ui(deps).refreshCard();
  assert.equal(deps.box._handoff.hidden, false);
  assert.equal(deps.box._handoff.getAttribute('aria-disabled'), 'false');
  assert.equal(deps.box._handoff.title, 'Continue here', 'the generic transfer label');
  // A live source says so, which is the label the row already had.
  const live = card({ current: { data: { kind: 'video', live: true } }, handoffReason: () => '' });
  ui(live).refreshCard();
  assert.equal(live.box._handoff.title, 'Continue live');
});

// ---- 4. the closing offer outranks both ------------------------------------------------------
test('VQ-4.2: a closing tab keeps its own words, even though its own reason would refuse', () => {
  // 6l.1a: the tab is gone, so `whyNoHandoff` says `tab-gone` -- and the button is still the right thing to press.
  const deps = card({ current: source(), hasClosingOffer: () => true, handoffReason: () => REASONS['tab-gone'] });
  ui(deps).refreshCard();
  assert.equal(deps.box._handoff.hidden, false);
  assert.equal(deps.box._handoff.getAttribute('aria-disabled'), 'false', 'the offer is usable, not a refusal');
  assert.equal(deps.box._handoff.title, 'Keep the video after the tab closes');
});

// ---- 5. a press on the dimmed button explains itself -----------------------------------------
test('VQ-4.2: pressing the dimmed button shows the same sentence, and does no work', () => {
  let worked = 0;
  // A real anchor, so `mount()` builds the real row: the previous version of this section called `click()` on a button
  // that had never been created, which "passed" while testing nothing.
  const host = el('div');
  host.id = 'zen-media-controls-toolbar';
  document.body.append(host);
  // The REAL order: the card is built at startup with no source, and a source arrives later. (Building it with a video
  // already current throws in `refreshCard`'s skip-strip block -- a latent crash, recorded as its own TODO row rather than
  // papered over here, because it is not this row's subject and fixing it without an owner-visible symptom would be a
  // guess about which ordering is real.)
  const deps = card({ current: null, canContinue: () => false, handoffReason: () => REASONS['paused'] });
  deps.box = null;   // `mount()` only builds when there is none; a stub function here is truthy and skips the build.
  deps.continueHere = async () => { worked += 1; return true; };
  const cardUi = ui(deps);
  cardUi.mount();
  deps.current = source();
  cardUi.refreshCard();
  const button = deps.box && deps.box._handoff;
  assert.ok(button, 'the row was built');
  assert.equal(button.getAttribute('aria-disabled'), 'true', 'the press happens on a refused button');
  button.click();
  assert.equal(worked, 0, 'a refused press does not start a handoff');
  assert.equal(deps.box._feedback.textContent, REASONS['paused'],
    'and the card says why -- a click that did nothing would be the same silence, just louder');
  host.remove();
});

// ---- 6. one table, two files, no drift -------------------------------------------------------
test('VQ-4.2: the codes and their sentences are the preview table, and the sidebar has no copy of them', () => {
  // Every code `whyNoHandoff` can return has a sentence: the tooltip cannot fall back to a code word.
  const body = (() => {
    const at = previewFile.indexOf('function whyNoHandoff(');
    let depth = 0;
    for (let i = previewFile.indexOf('{', at); i < previewFile.length; i += 1) {
      if (previewFile[i] === '{') depth += 1;
      else if (previewFile[i] === '}') { depth -= 1; if (depth === 0) return previewFile.slice(at, i + 1); }
    }
    throw new Error('whyNoHandoff has no end');
  })();
  const codes = [...new Set([...body.matchAll(/return\s+'([a-z-]+)'/g)].map((m) => m[1]))];
  assert.deepEqual(codes.filter((c) => !(c in REASONS)), [], 'every reason code has a sentence');
  // VQ-4.3 / VQ-4.4 removed three codes from the RETURNING set on purpose (a queue decides where, and a paused or muted
  // original is allowed). Their sentences stay, and that is the point of a table: a stale word is harmless, a returned
  // code with no sentence is a hyphenated word in a tooltip. Only codes the function can still answer must be here.
  // `queue-running` still has its branch (VQ-4.3 narrowed the TOOLTIP's facts, it did not delete the code), so only the
  // two VQ-4.4 made reachable are retired.
  const RETIRED = ['paused', 'tab-muted'];
  assert.deepEqual(Object.keys(REASONS).filter((c) => !codes.includes(c)).sort(), RETIRED.slice().sort(),
    'the only sentences without a returning branch are the three the owner made reachable');
  // The sidebar asks; it does not decide. A second copy of the words here would be the same defect this row fixes.
  for (const sentence of Object.values(REASONS)) {
    assert.ok(!sidebarFile.includes(sentence), 'the sidebar does not restate the reason: ' + sentence);
  }
  assert.match(sidebarFile, /deps\.handoffReason\?\.\(deps\.current\)/, 'it asks the module');
  assert.match(previewFile, /handoffReason: s => handoffReason\(s\)/, 'and the module publishes that answer');
});

// ---- 7. the reason travels through the card's own facts --------------------------------------
test('VQ-4.2: the tooltip and the button agree, because both are the same question', () => {
  // `canContinue` would say no for `busy`; the sidebar must say why. If the two ever read different facts, the button
  // could be dimmed with the label of an available one -- so one supplier, `cardHandoffFacts`, feeds both.
  assert.equal((previewFile.match(/queueItems: watchItems\.length/g) || []).length, 1,
    'the card facts are written once');
  // VQ-4.3 narrowed the CARD half here (a running queue is an insert now, not a refusal) while keeping the source half
  // whole, so the assertion is that the reason still comes from the source question -- with the two queue facts zeroed.
  assert.match(previewFile, /const handoffReason = \(s\) => \(s \? whyNoHandoffText\(s, \{ \.\.\.cardHandoffFacts\(\), queueItems: 0, playerHeld: false \}\) : ""\)/,
    'the tooltip still asks the reason function, with the card facts that are not a refusal');
  assert.match(previewFile, /function canContinue\(s\) \{\s*\n\s*return !whyNoHandoff\(s, cardHandoffFacts\(\)\);/);
});

console.log('\nvideo-handoff-reason (' + passed + ' passed)');
