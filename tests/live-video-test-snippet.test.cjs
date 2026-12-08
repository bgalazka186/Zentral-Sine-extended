'use strict';
/* tests/console/live-video-test.js is the single paste the owner runs before a release: the big-video
 * playlist, the one-player invariant, the `zent`-visible failure log and a bounded CPU/memory row.
 *
 * Real Zen cannot run here, so the snippet is replayed against a fake window in three states:
 *   - a busy window (a player already live): it must SKIP the queue work and touch nothing;
 *   - a healthy window: it must reach its summary with no failure, close only its own queue, and
 *     produce the performance row;
 *   - a broken window (a second player in the DOM, a queue that refuses to start): red, not silent.
 * The fake process info is a real tick counter, so the CPU column is exercised rather than stubbed.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(process.env.VQ83_SNIPPET || path.join(__dirname, 'console', 'live-video-test.js'), 'utf8');
let passed = 0;
const test = async (name, fn) => { await fn(); passed += 1; console.log('ok -', name); };

const el = (tag) => {
  const node = {
    tag, children: [], attrs: new Map(), hidden: false, disabled: false, dataset: {}, _classes: new Set(), listeners: [],
    setAttribute(k, v) { this.attrs.set(k, String(v)); }, getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; },
    hasAttribute(k) { return this.attrs.has(k); }, removeAttribute(k) { this.attrs.delete(k); },
    addEventListener(type, fn) { this.listeners.push({ type, fn }); }, removeEventListener() {},
    append(...kids) { for (const k of kids) { k.parentNode = this; this.children.push(k); } },
    remove() {}, click() { for (const l of this.listeners) if (l.type === 'click') l.fn({ target: this }); },
    querySelector() { return null; }, querySelectorAll() { return []; },
    getBoundingClientRect: () => ({ width: 100, height: 100, left: 0, top: 0 }),
    classList: { contains: (name) => node._classes.has(name), add: (n) => node._classes.add(n) },
  };
  return node;
};

function world({ busy = false, refuse = false, doomed = false, playing = false, restart = false, startAt = 0, poster = false, posterDuringWait = false, unknownState = false } = {}) {
  const logs = [], tabs = [], prefs = new Map([['zen.workspace.zentral.video_preview.enabled', true]]);
  let session = poster ? 42 : 0, starts = 0, samples = 0, live = busy ? { owner: 'notes', browser: el('browser') } : null;
  // Set once the fake big view has destroyed the picture: the clock then runs from 0, like a fresh element.
  let restarted = false;
  const removals = [];
  const queueCard = el('section'); queueCard.attrs.set('id', 'zentral-video-watch-queue');
  const toggle = el('button'); toggle._classes.add('zentral-video-large-only');
  const panel = el('div');
  const bigAction = el('button'); bigAction.attrs.set('data-zvp-action', 'edit');
  const moveAction = el('button'); moveAction.attrs.set('data-zvp-action', 'earlier');
  panel.querySelector = (sel) => (sel.includes('playlist-panel') ? panel : sel.includes('[data-zvp-action="edit"]') ? bigAction : sel.includes('"earlier"') ? moveAction : null);
  const card = el('div');
  card.attrs.set('id', 'zentral-video-preview');
  card.querySelector = (sel) => (sel.includes('playlist-toggle') ? toggle : sel.includes('playlist-panel') ? panel : null);
  queueCard.querySelector = (sel) => (sel.includes('browser') ? live?.browser || null : null);
  let bigOpen = false, playlistOpen = false;
  // AUD-01's live row needs a CLOCK: `playing` gives the fake queue a real, advancing time (the fake setTimeout below
  // advances `tick` by the requested milliseconds), and `restart` makes the big view reset it -- which is exactly the
  // owner's "the video starts over when it comes back" report. `startAt` is the position the media element is already
  // at when the row reads it, so a restart is a drop of many seconds and not a rounding accident.
  const q = {
    state: () => unknownState ? null : ({ session, length: session ? 3 : 0, index: 0, playing: !!live,
      time: playing ? (restarted ? tick / 1000 : startAt + tick / 1000) : NaN }),
    start(list) {
      starts++;
      if (refuse || !Array.isArray(list) || !list.length) return false;
      session += 1; live = { owner: 'queue', browser: el('browser') }; doomed && (live.owner = 'notes');
      return true;
    },
    close() { live = null; session = 0; },
    playlist: { toggle: () => (playlistOpen = !playlistOpen), isOpen: () => playlistOpen, close: () => (playlistOpen = false) },
    big: (on) => {
      bigOpen = on === undefined ? !bigOpen : !!on;
      // The defect under measurement: the move destroyed the picture, so the rebuilt media element starts at 0:00.
      if (restart && playing) { tick = 0; restarted = true; }
      bigOpen ? queueCard.attrs.set('data-enlarged', 'true') : queueCard.attrs.delete('data-enlarged');
      return bigOpen;
    },
    enlarged: () => bigOpen,
    probeFailure: (text) => logs.push('[Zentral video] watch queue · ' + text + ' Error: live check probe'),
  };
  const owner = {
    get current() { return live; },
    release() { live = null; },
  };
  const doc = {
    documentElement: el('html'),
    getElementById: (id) => (id === 'zentral-video-preview' ? card : id === 'zentral-video-watch-queue' ? queueCard : null),
    querySelector: () => null,
    querySelectorAll: (sel) => (sel.includes('browser') ? (live ? [live.browser] : []) : []),
    createElement: el,
    styleSheets: [{ cssRules: [{ cssText: '#zentral-video-watch-queue[data-enlarged] { position: fixed }' }] }],
  };
  doc.documentElement.append = () => {};
  const win = {
    document: doc, gBrowser: null,
    ZentralRuntime: { version: '3.5.0', settingsText: (text) => text },
    ZentralVideoPreview: { watchQueue: q },
    ZentralMediaPlayer: owner,
  };
  win.gBrowser = {
    tabs: [],
    removeTab(tab) { removals.push(tab); tab.isConnected = false; },
  };
  win.window = win;
  // `tick` is referenced by the fake queue's clock, so it must be declared before `q` is built.
  var tick = 0;
  const sandbox = {
    window: win, globalThis: win, document: doc, console: { log: (...a) => logs.push(a.join(' ')) },
    setTimeout: (fn, ms) => { tick += ms; if (ms === 3000) samples++; if (posterDuringWait && ms === 3000) session = 42; fn(); return 0; }, clearTimeout() {},
    performance: { now: () => tick },
    Services: { wm: { getMostRecentWindow: () => win }, appinfo: { version: '161.0' }, prefs: { getBoolPref: (k, f) => (prefs.has(k) ? prefs.get(k) : f) } },
    ChromeUtils: { async requestProcInfo() { return { pid: 1, memory: 400 * 1048576, cpuTime: tick * 2, children: [] }; } },
    Cc: { '@mozilla.org/widget/clipboardhelper;1': { getService: () => ({ copyString() {} }) } },
    Ci: {},
    getComputedStyle: () => ({ display: 'none' }),
    Date, JSON, Math, Number, String, Object, Array, Promise, Map, Set, RegExp, Boolean, Error, encodeURIComponent,
  };
  vm.createContext(sandbox);
  return { run: () => vm.runInContext(src, sandbox, { filename: 'live-video-test.js' }), logs, removals, win, q, get starts() { return starts; }, get samples() { return samples; } };
}

(async () => {
  await test('a healthy window reaches its summary with no failure and one performance row', async () => {
    const w = world();
    const answer = await w.run();
    const report = w.logs.join('\n');
    assert.match(report, /RESULT: \d+ pass, 0 fail, \d+ skip/);
    assert.match(answer, /RESULT: \d+ pass, 0 fail, \d+ skip/);
    assert.match(report, /ZENTRAL LIVE TEST/);
    assert.match(report, /PASS  console/);
    assert.match(report, /PASS  performance/);
    assert.match(report, /\[Zentral video\] watch queue · filter probe \(expected, harmless\)/, 'the filter probe really goes through the module logger');
    assert.equal(w.win.ZentralVideoPreview.watchQueue.state().length, 0, 'its own queue is closed again');
    assert.equal(w.win.ZentralMediaPlayer.current, null, 'its own player is released again');
  });

  await test('a window already playing is skipped, not disturbed', async () => {
    const w = world({ busy: true });
    const answer = await w.run();
    assert.match(answer, /RESULT: \d+ pass, 0 fail, \d+ skip/);
    const report = w.logs.join('\n');
    assert.match(report, /SKIP  queue +test queue — another player is playing/);
    assert.equal(w.win.ZentralMediaPlayer.current.owner, 'notes', 'the playing lease is untouched');
  });

  await test('a poster queue is never replaced, including one opened during sampling', async () => {
    for (const options of [{ poster: true }, { posterDuringWait: true }]) {
      const w = world(options);
      await w.run();
      assert.equal(w.starts, 0, 'an existing or newly opened poster queue must never be replaced');
      if (options.poster) assert.equal(w.samples, 0, 'an existing poster queue must skip active sampling');
      assert.equal(w.q.state().session, 42, 'the existing poster session stays intact');
      assert.match(w.logs.join('\n'), /SKIP +queue +test queue/);
      assert.doesNotMatch(w.logs.join('\n'), /PASS +cleanup +the window is back to how it started/, 'a preexisting queue must not be claimed restored');
    }
  });

  await test('unknown queue state fails closed before any start', async () => {
    const w = world({ unknownState: true });
    await w.run();
    assert.equal(w.starts, 0, 'an unknown queue state must not authorize starting a queue');
  });

  await test('a second player or a queue that refuses to start is red, not silent', async () => {
    const doomed = world({ doomed: true });
    await doomed.run();
    assert.match(doomed.logs.join('\n'), /FAIL  player +one browser, one lease, one owner/);
    const refuse = world({ refuse: true });
    await refuse.run();
    assert.match(refuse.logs.join('\n'), /FAIL  queue +the queue starts through its public API/);
    assert.match(refuse.logs.join('\n'), /RESULT: \d+ pass, [1-9]\d* fail/);
  });

  await test('it writes no preference, closes no tab it did not open, and prints no URL', async () => {
    assert.doesNotMatch(src, /setBoolPref|setStringPref|setIntPref/);
    assert.doesNotMatch(src, /removeTab|addTab|selectedTab\s*=/, 'it opens, selects and closes no tab at all');
    assert.doesNotMatch(src, /currentURI|\.label\b|tab\.linkedBrowser/, 'no page URL or tab title is read');
    assert.match(src, /__zentralLiveTestRunning/, 'a second paste in the same window is refused');
  });

  await test('the move-survival row can fail: a clock that drops through ⛶ then ⇤ is RED, and says so', async () => {
    const w = world({ playing: true, restart: true, startAt: 12 });
    await w.run();
    const report = w.logs.join('\n');
    assert.match(report, /FAIL  surface\s+the player survives ⛶ and ⇤ \(move survival\)/,
      'AUD-01 needs a paste that turns red when the picture restarts; without it the fix is only "proven by fake"');
    assert.match(report, /RESTARTED on the way through the big view/);
  });

  await test('the same row is GREEN and prints the top-layer truth when the clock holds', async () => {
    const w = world({ playing: true, startAt: 12 });
    await w.run();
    const report = w.logs.join('\n');
    assert.match(report, /PASS  surface\s+the player survives ⛶ and ⇤ \(move survival\)/);
    assert.match(report, /no restart: [\d.]+ → [\d.]+ → [\d.]+ s/, 'the three readings are printed, not just a verdict');
    assert.match(report, /topLayer=(true|false) parent=\S+ visibility=\S+/, 'AUD-02 needs the top-layer truth in the same paste');
  });

  await test('it reports the VQ-3.2 autoplay answer as a row, not as a pass/fail', async () => {
    // A blocked embed is a finding, not a probe defect: the row must show all three answers and never turn red for one.
    assert.match(src, /check\("autoplay", "what the embed did when it was opened"/);
    assert.match(src, /q\.state\(\)\?\.autoplay/);
    assert.doesNotMatch(src, /throw[^\n]*autoplay/, 'no autoplay answer may throw');
  });

// The summary waits for every awaited test, otherwise it prints before the last one has counted itself.
  console.log(`\nlive-video-test-snippet (${passed} passed)`);
})().catch((error) => { console.error(error); process.exitCode = 1; });
