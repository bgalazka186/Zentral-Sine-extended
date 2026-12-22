'use strict';
/* N13: call-count budgets for the hot paths a fake DOM hides. The real queue code runs; queries, DOM writes and created
 * elements are counted. The budgets live in tests/helpers/cost-budgets.cjs and docs/perf-budgets.md. */
const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const { instrument, measure, BUDGETS, withinBudget } = require('./helpers/cost-budgets.cjs');
const { functionBlock } = require('./helpers/source-blocks.cjs');
const source = fs.readFileSync(require.resolve('../additional/video/ZentralVideoPreview.uc.js'), 'utf8');

/** A queue of 200 playing its first entry, with everything it does countable. */
function world(src) {
  const { document, Ev } = instrument(require('./helpers/fake-dom.cjs')());
  const root = document.documentElement, box = { parentNode: root, after: (el) => root.append(el) };
  const media = { id: 1, kind: 'video', currentTime: 10, duration: 100, paused: false, ended: false, pageMediaKey: 'k', currentSrc: 'https://blob' };
  const queries = [];
  const instant = (value) => ({ then(run) { const next = run(value); return next && typeof next.then === 'function' ? next : instant(next); }, catch() { return this; } });
  const actor = { sendQuery(name) {
    queries.push(name);
    if (name === 'State') return instant({ ...media });
    if (name === 'List') return instant([{ ...media }]);
    return instant(null);
  } };
  let active = null;
  const owner = {
    open(opts) {
      const browser = document.createElement('browser'); opts.host.append(browser);
      browser.browsingContext = { currentWindowGlobal: { isClosed: false, getActor: () => actor } };
      browser.currentURI = { spec: opts.src };
      return (active = { ...opts, browser });
    },
    release(lease) { if (lease && active === lease) { active = null; lease.browser.remove(); lease.onRelease(); } },
  };
  const timers = [];
  const body = src.slice(src.indexOf('        let sleepOffer = null'), src.indexOf('        const onPref = () =>', src.indexOf('let sleepOffer = null')));
  const api = vm.runInNewContext(body + '\n({ queue: watchQueue, paint: watchControls, tick: schedulePoll })',
    { disposed: false, t: (text) => text, window: { ZentralMediaPlayer: owner }, document, URL, enabled: () => true, mount() {}, Services: {}, box,
      ACTOR: 'ZentralVideoBridgeTest', setTimeout: (fn, ms) => { const timer = { fn, ms, unref() {} }; timers.push(timer); return timer; },
      clearTimeout: (timer) => { const i = timers.indexOf(timer); if (i >= 0) timers.splice(i, 1); } });
  document.createDocumentFragment = () => document.createElement('fragment');
  api.queue.start(Array.from({ length: 200 }, (_, i) => ({ title: 't' + i, url: 'https://youtu.be/' + String(i).padStart(11, 'a') })));
  const card = root.all().find((el) => el.id === 'zentral-video-watch-queue');
  card.all().find((el) => el.dataset?.zvpAction === 'play').click();
  const details = card.querySelector('details');
  const openList = () => { details.open = true; details.dispatchEvent(new Ev('toggle')); };
  const settle = () => { api.queue.poll(); api.queue.poll(); };
  // The deadline the last tick armed for the next one.
  const delay = () => timers.filter((timer) => timer.fn.name === 'schedulePoll').at(-1).ms;
  return { api, media, queries, openList, settle, delay };
}

function measureQueue(src) {
  const out = {};
  const w = world(src);
  w.settle();
  const from = w.queries.length;
  out['poll-idle-writes'] = measure(() => w.api.tick()).writes;
  out['poll-queries'] = w.queries.length - from;
  out['poll-reads-playing'] = 1000 / w.delay();
  const built = measure(w.openList);
  out['list-build-elements'] = built.created.length;
  w.settle();
  const again = measure(() => w.api.paint());
  out['repaint-idle-writes'] = again.writes;
  out['list-idle-elements'] = again.created.length;
  w.media.paused = true; w.settle(); w.api.tick();
  out['poll-reads-paused'] = 1000 / w.delay();
  return out;
}

/** The Big window's per-frame write, with the real geometry functions and a card that counts. */
function measureDrag(src) {
  const { document } = instrument(require('./helpers/fake-dom.cjs')());
  const card = document.createElement('div');
  card.setAttribute('data-enlarged', 'true');
  const code = ['setBigVar', 'queueChatLayout', 'queueBigVideoBox', 'applyQueueBigRect'].map((name) => functionBlock(src, name).text).join('\n');
  const api = vm.runInNewContext(code + '\n({ frame: (rect) => { queueBigRect = rect; applyQueueBigRect(); } })',
    { watchCard: card, queueBigRect: null, queueChatSurface: null, queueBigBounds: (rect) => rect, Math, Number });
  const rect = { x: 100, y: 100, w: 800, h: 600 };
  api.frame(rect);
  return {
    'drag-still-writes': measure(() => api.frame({ ...rect })).writes,
    'drag-move-writes': measure(() => api.frame({ ...rect, x: 140, y: 130 })).writes,
    // a north-west corner: all four window numbers change and the picture follows
    'drag-resize-writes': measure(() => api.frame({ x: 240, y: 230, w: 700, h: 500 })).writes,
  };
}

const count = (value) => (Array.isArray(value) ? value.length : value);
const measured = { ...measureQueue(source), ...measureDrag(source) };
assert.deepEqual(Object.keys(measured).sort(), Object.keys(BUDGETS).sort(), 'every budget is measured');
for (const [id, value] of Object.entries(measured)) {
  try { withinBudget(id, count(value)); }
  catch (error) { throw new Error(error.message + (Array.isArray(value) ? '\n  ' + value.slice(0, 20).join('\n  ') : '')); }
}

// The budgets are not vacuous: the paths measured really did their work.
assert.ok(measured['list-build-elements'] >= 600, 'the 200 rows were built');
assert.ok(measured['drag-move-writes'].length > 0 && measured['drag-resize-writes'].length > 0, 'frames were painted');

// A deliberate regression, one extra write per repaint, is caught.
const anchor = 'try { queueRememberTouch(); } catch (_) {}';
assert.equal(source.split(anchor).length, 2);
const slow = measureQueue(source.replace(anchor, anchor + " watchCard?.setAttribute('data-tick', '1');"));
assert.throws(() => withinBudget('poll-idle-writes', count(slow['poll-idle-writes'])), /poll-idle-writes.*measured 1, budget 0/);
assert.throws(() => withinBudget('repaint-idle-writes', count(slow['repaint-idle-writes'])), /repaint-idle-writes/);

// docs/perf-budgets.md says what is true.
const doc = fs.readFileSync('docs/perf-budgets.md', 'utf8').replace(/\r\n/g, '\n');
for (const [id, [budget, what]] of Object.entries(BUDGETS)) {
  const row = `| \`${id}\` | ${what} | ${count(measured[id])} | ${budget} |`;
  assert.ok(doc.includes(row), 'docs/perf-budgets.md needs the row: ' + row);
}
console.log('video-cost-budgets: ' + Object.keys(BUDGETS).length + ' budgets held');
