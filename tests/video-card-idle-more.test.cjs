'use strict';
// The idle card (no video, no queue) and the ⋯ row, driven through the REAL refreshCard with a fake DOM, plus the
// restore rules that decide when a saved queue comes back: one attempt, then events, never a window with a queue.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { document } = require('./helpers/fake-dom.cjs')();
const { functionBlock } = require('./helpers/source-blocks.cjs');
const root = path.join(__dirname, '..');
const sidebarFile = fs.readFileSync(path.join(root, 'additional/video/controllers/ZentralVideoSidebar.js'), 'utf8');
const previewFile = fs.readFileSync(path.join(root, 'additional/video/ZentralVideoPreview.uc.js'), 'utf8');
let passed = 0;
const test = (name, fn) => { fn(); passed += 1; console.log('ok -', name); };
const el = (tag) => document.createElement(tag);

// ---- the card ---------------------------------------------------------------------------------
function card(overrides = {}) {
  const box = el('div');
  for (const name of ['_autoButton', '_compactButton', '_enlargeAction', '_framingButton', '_grip', '_handoff', '_hideButton',
    '_nextButton', '_openButton', '_pinButton', '_skipBackButton', '_skipForwardButton', '_subsButton',
    '_resume', '_idleClipboard', '_idleHistory', '_moreButton']) box[name] = el('button');
  box._rareButtons = [box._nextButton, box._openButton, box._autoButton, box._framingButton, box._hideButton,
    box._subsButton, box._pinButton, box._compactButton, box._idleClipboard, box._idleHistory];
  box._resume.hidden = true;
  box._sourceCount = el('span'); box._feedback = el('span'); box._dropHint = el('div');
  return {
    box, picture: el('div'), controlBar: el('div'), sourceList: el('div'), caption: el('div'),
    sources: [], current: null, enabled: () => true, videoHidden: false, featureOn: () => true,
    canContinue: () => true, handoffReason: () => '', hasClosingOffer: () => false,
    renderSidebarSources() {}, refreshRendererOptions() {}, sourceKey: () => '', sameSource: () => false,
    captionNode: el('div'), captionText: '', seekBar: el('input'), previewModeNotice: el('div'),
    framingChoice: () => 'auto', cropStates: new Map(), diagnostics: { anchor: null },
    previewMode: '', previewBrowser: null, heightPx: 0, pinnedSource: null, compactPaused: false,
    nextStillCapture: 0, progressBusy: false, sourceCapabilities: el('div'),
    muteButton: el('button'), playButton: el('button'), visibilityObserver: null, dragState: null,
    Services: { prefs: { getStringPref: (_, d) => d, getIntPref: (_, d) => d, getBoolPref: (_, d) => d } },
    text: (label) => label, canOpenSourceTab: () => true, autoShowVideo: false, cardCompact: false, compactResumeSource: null,
    paint: () => {}, updatePaintTimer: () => {}, setButtonIcon: () => {}, showState: () => {},
    queueIdle: { hasQueue: () => false, info: () => ({ saved: null, history: 0 }) },
    ...overrides,
  };
}
const FALSE_FLAGS = new Set(['disposed', 'compactPaused', 'videoHidden', 'hiddenByLayout', 'previewVisible',
  'progressBusy', 'fillWidth', 'testingAll', 'experimentalBridgeDisabled']);
function ui(rawDeps) {
  const deps = new Proxy(rawDeps, {
    get(target, key) {
      if (key in target) return target[key];
      if (typeof key === 'symbol') return undefined;
      if (FALSE_FLAGS.has(key)) return false;
      return key.startsWith('_') ? undefined : () => undefined;
    },
  });
  let made;
  const loader = { load() {}, create() {}, define(_, make) { made = make(deps); } };
  vm.runInNewContext(sidebarFile, {
    Services: deps.Services, window: { ZentralModuleLoader: loader }, document,
    getComputedStyle: () => ({ display: 'block' }),
    setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
    ResizeObserver: class { observe() {} disconnect() {} }, MutationObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame: () => 0, cancelAnimationFrame: () => {}, queueMicrotask: (fn) => fn(),
  });
  assert.ok(made, 'the sidebar factory was created');
  return made;
}
const source = () => ({ data: { kind: 'video' }, tab: { label: 'A video' }, browser: {} });

test('idle with a saved queue: a resume line with the count, and the clipboard add', () => {
  const deps = card({ queueIdle: { hasQueue: () => false, info: () => ({ saved: { count: 12 }, history: 0 }) } });
  ui(deps).refreshCard();
  assert.equal(deps.box._resume.hidden, false);
  assert.equal(deps.box._resume.textContent, '▶ Resume last queue · 12');
  assert.equal(deps.box._idleClipboard.hidden, false, 'adding from the clipboard needs no queue');
  assert.equal(deps.box._idleHistory.hidden, true, 'no history yet: nothing to open');
});

test('idle with a history: the 🕘 button appears; with nothing saved the resume line is gone', () => {
  const deps = card({ queueIdle: { hasQueue: () => false, info: () => ({ saved: null, history: 3 }) } });
  ui(deps).refreshCard();
  assert.equal(deps.box._idleHistory.hidden, false);
  assert.equal(deps.box._resume.hidden, true);
});

test('a video or a queue takes the idle controls away again', () => {
  const info = () => ({ saved: { count: 5 }, history: 2 });
  const withVideo = card({ current: source(), sources: [source()], queueIdle: { hasQueue: () => false, info } });
  ui(withVideo).refreshCard();
  assert.equal(withVideo.box._resume.hidden, true);
  assert.equal(withVideo.box._idleClipboard.hidden, true);
  assert.equal(withVideo.box._idleHistory.hidden, true);
  const withQueue = card({ queueIdle: { hasQueue: () => true, info } });
  ui(withQueue).refreshCard();
  assert.equal(withQueue.box._resume.hidden, true, 'the queue card has its own controls');
  assert.equal(withQueue.box._idleClipboard.hidden, true);
});

test('⋯ shows while something is behind it, never in the enlarged view, and looks pressed when a state is on', () => {
  const deps = card();
  const api = ui(deps);
  api.refreshCard();
  assert.equal(deps.box._moreButton.hidden, false);
  assert.equal(deps.box._moreButton.hasAttribute('data-active'), false);
  deps.pinnedSource = {};
  api.refreshCard();
  assert.equal(deps.box._moreButton.hasAttribute('data-active'), true, 'a pinned source is hidden behind ⋯, so ⋯ says so');
  deps.pinnedSource = null; deps.videoHidden = true;
  api.refreshCard();
  assert.equal(deps.box._moreButton.hasAttribute('data-active'), true, 'a hidden picture too');
  deps.videoHidden = false;
  deps.box.setAttribute('data-enlarged', '');
  api.refreshCard();
  assert.equal(deps.box._moreButton.hidden, true, 'the enlarged view shows every control in its one row');
});

test('the card is built with the rare group, the ⋯ toggle, and the resume line outside the bar', () => {
  const build = sidebarFile.slice(sidebarFile.indexOf('function mount()'), sidebarFile.indexOf('function showIdleNotice'));
  assert.match(build, /for \(const node of rare\) node\.classList\.add\("zvp-rare"\)/);
  assert.match(build, /bar\.append\(discover, historyButton, clipboardButton, enlarge, playlistButton, moreButton, moreBreak\)/);
  assert.match(build, /resume,\s*bar, scanResult/, 'the resume line sits above the bar');
  assert.match(build, /queueRememberResume\?\.\(\)/, 'placing the card gives a pending restore its second chance');
});

// ---- the restore rules --------------------------------------------------------------------------
function restoreWorld(options = {}) {
  const state = {
    disposed: false, watchCard: null, restored: 0, restoreResult: true, others: [], saved: { items: [{ url: 'https://youtu.be/a' }] },
    timers: [], pendingFlag: null,
  };
  const ctx = {
    get disposed() { return state.disposed; }, get watchCard() { return state.watchCard; },
    window: {}, queueRememberTimer: null,
    Services: { wm: { getEnumerator: () => state.others } },
    queueRememberOn: () => true, queueSavedSnapshot: () => state.saved,
    queueRememberRestore: () => { state.restored += 1; if (options.reenter) ctx.queueRememberResume(); return state.restoreResult; },
    setTimeout: (fn, ms) => { state.timers.push({ fn, ms }); return state.timers.length; }, clearTimeout() {},
  };
  const names = ['queueRememberElsewhere', 'queueRememberResume', 'queueRememberSchedule'];
  vm.runInNewContext('let queueRememberPending=false, queueRememberBusy=false, queueRememberTimer=null;\n' +
    names.map(n => functionBlock(previewFile, n).text).join('\n') +
    '\nObject.assign(globalThis,{queueRememberResume,queueRememberSchedule,queueRememberElsewhere,' +
    'pending:()=>queueRememberPending,setPending:v=>{queueRememberPending=v}});', ctx);
  ctx.window = ctx;
  return { state, ctx };
}
test('startup: one attempt on one timer, and a second window that already shows a queue is left alone', () => {
  const { state, ctx } = restoreWorld();
  ctx.queueRememberSchedule();
  assert.equal(state.timers.length, 1, 'one timer, not a chain');
  assert.equal(state.timers[0].ms, 1200);
  state.timers[0].fn();
  assert.equal(state.restored, 1);
  assert.equal(ctx.pending(), false);
  const other = restoreWorld();
  other.state.others = [{ ZentralVideoPreview: { hasQueue: () => true } }];
  other.ctx.queueRememberSchedule();
  assert.equal(other.state.timers.length, 0, 'another window shows the queue: no copy, no timer');
  assert.equal(other.ctx.pending(), false);
});
test('a failed attempt stays pending, schedules nothing, and an event (the card appearing) tries again', () => {
  const { state, ctx } = restoreWorld();
  state.restoreResult = false;
  ctx.queueRememberSchedule();
  state.timers[0].fn();
  assert.equal(state.restored, 1);
  assert.equal(ctx.pending(), true, 'still wanted');
  assert.equal(state.timers.length, 1, 'no retry timer was added');
  state.restoreResult = true;
  assert.equal(ctx.queueRememberResume(), true, 'the event path restores it');
  assert.equal(ctx.pending(), false);
  assert.equal(ctx.queueRememberResume(), false, 'and only once');
  assert.equal(state.restored, 2);
});
test('a queue someone started first wins, and a restore that triggers itself runs once', () => {
  const first = restoreWorld();
  first.ctx.setPending(true); first.state.watchCard = {};
  assert.equal(first.ctx.queueRememberResume(), false);
  assert.equal(first.state.restored, 0);
  assert.equal(first.ctx.pending(), false);
  const again = restoreWorld({ reenter: true });
  again.ctx.setPending(true);
  assert.equal(again.ctx.queueRememberResume(), true);
  assert.equal(again.state.restored, 1, '`start` mounts the card, which asks again: still one run');
});

// ---- cost ---------------------------------------------------------------------------------------
test('the idle card reads a cache that only a preference change drops', () => {
  const calls = { saved: 0, history: 0 };
  const ctx = {
    queueRememberOn: () => true,
    queueSavedSnapshot: () => { calls.saved += 1; return { items: [{}, {}] }; },
    queueHistoryRead: () => { calls.history += 1; return [{}, {}, {}]; },
  };
  const api = vm.runInNewContext('let queueIdleCache=null;\nconst queueIdleObserver={observe(){queueIdleCache=null;}};\n' +
    functionBlock(previewFile, 'queueIdleInfo').text + '\n({queueIdleInfo,queueIdleObserver})', ctx);
  for (let i = 0; i < 1000; i++) api.queueIdleInfo();
  assert.deepEqual([calls.saved, calls.history], [1, 1], 'a thousand refreshes parse the saved queue once');
  assert.equal(api.queueIdleInfo().saved.count, 2);
  assert.equal(api.queueIdleInfo().history, 3);
  api.queueIdleObserver.observe();
  api.queueIdleInfo();
  assert.deepEqual([calls.saved, calls.history], [2, 2], 'a change drops it');
  assert.match(previewFile, /for \(const key of \[QUEUE_REMEMBER_KEY, QUEUE_HISTORY_KEY\]\)[\s\S]{0,200}addObserver\(key, queueIdleObserver\)/);
});
console.log(`video-card-idle-more (${passed} passed)`);
