'use strict';
// U01: the shuffle MODE behind the queue's "..." row. ON shuffles the upcoming entries and remembers the default order;
// OFF puts the whole list back in that order. Same harness as video-watch-queue.test.cjs (real handlers, one fake player).
// Math.random is pinned to 0 there, so a shuffle is deterministic: from index 0 of 6 the order becomes 0,2,3,4,5,1.
const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const { document, Ev } = require('./helpers/fake-dom.cjs')();
const src = fs.readFileSync(require.resolve('../additional/video/ZentralVideoPreview.uc.js'), 'utf8');
const root = document.documentElement, box = { parentNode: root, after: el => root.append(el) };
let active, starts = 0;
// The queue's end-of-video signal is its own clock read, not a frame script.
const media = { id: 1, kind: 'video', currentTime: 0, duration: 100, paused: false, ended: false,
  pageMediaKey: 'k', currentSrc: 'https://blob' };
// A resolution that lands on the spot: the real query is async, but these assertions are
// written in order, so the fixture answers synchronously instead of adding microtasks.
const now = (value) => ({ then(run) { run(value); return { catch() {} }; } });
const actor = { sendQuery(name, data = {}) {
  if (name === 'State') {
    const snapshot = { ...media, ended: endedOnce };
    endedOnce = false;
    return now(snapshot);
  }
  if (name === 'List') {
    const snapshot = { ...media, ended: endedOnce };
    endedOnce = false;
    return now([snapshot]);
  }
  // FAKE-SUBSET: Control reads the action, like the real switch. A fake that answered every
  // action the same way let `{type:'toggle'}` pass a whole suite (round 11's Pause bug).
  if (name === 'Control') {
    if (data.action === 'seek' && Number.isFinite(data.value)) media.currentTime = data.value;
    if (data.action === 'toggle') media.paused = !media.paused;
    return now({ currentTime: media.currentTime, duration: media.duration, paused: media.paused });
  }
  return now(null);
} };
// One-shot: the embed reports "ended" for exactly one read, like a real document that then
// navigates to the next entry.
let endedOnce = false;
const end = () => { endedOnce = true; q.poll(); const i = timers.findIndex(timer => timer.ms === 3000); if (i >= 0) timers.splice(i, 1)[0].fn(); };
const owner = {
  open(opts) {
    assert.ok(!active); starts++;
    const browser = document.createElement('browser'); opts.host.append(browser);
    browser.browsingContext = { currentWindowGlobal: { isClosed: false, getActor: () => actor } };
    browser.currentURI = { spec: opts.src };
    return active = { ...opts, browser };
  },
  release(lease) { if (!lease || active !== lease) return; active = null; lease.browser.remove(); lease.onRelease(); },
};
const timers = [];
const q = vm.runInNewContext(src.slice(src.indexOf('        let sleepOffer = null'), src.indexOf('        const onPref = () =>', src.indexOf('let sleepOffer = null'))) + '\nwatchQueue',
  { disposed:false, t: text => text, window: { ZentralMediaPlayer: owner }, document, URL, enabled: () => true, mount() {}, Services: {}, box, ACTOR: 'ZentralVideoBridgeTest', Math: Object.assign(Object.create(Math), { random: () => 0 }),
    // VQ-1.22's shuffle offer arms a timer; the fake DOM has no clock, and the test only needs it to not throw. Timers are
    // collected so a future assertion can read them instead of waiting.
    setTimeout: (fn, ms) => { const timer = { fn, ms, unref() {} }; timers.push(timer); return timer; }, clearTimeout: timer => { const i = timers.indexOf(timer); if (i >= 0) timers.splice(i, 1); } });
const items = ['aaaaaaaaaaa','bbbbbbbbbbb','ccccccccccc','ddddddddddd','eeeeeeeeeee','fffffffffff'].map((id,i) => ({ title: String(i), url: 'https://youtu.be/'+id }));
assert.equal(q.start(items), true);
const root2 = document.documentElement;
const card = () => root2.all().find((el) => el.id === 'zentral-video-watch-queue');
const byAction = (name) => card().all().find((el) => el.dataset && el.dataset.zvpAction === name);
const titled = (text) => card().all().find((el) => el.tag === 'button' && el.title === text);
const toggle = () => byAction('shuffle-toggle');
const options = () => card().querySelector('details').all().find(el => el.tag === 'select' && el.getAttribute('aria-label') === 'Play a playlist item').all().filter(el => el.tag === 'option').map(el => el.textContent);
const openList = () => { const d = card().querySelector('details'); document.createDocumentFragment = () => document.createElement('fragment'); d.open = true; d.dispatchEvent(new Ev('toggle')); };
const DEFAULT = ['1. 0','2. 1','3. 2','4. 3','5. 4','6. 5'];
const pressed = () => toggle().getAttribute('aria-pressed');
byAction('play').click();
openList();
assert.deepEqual(options(), DEFAULT);

// 1. It lives behind the "..." row, not on the always-visible bar, and starts off.
assert.ok(toggle(), 'the shuffle toggle exists');
assert.ok(String(toggle().parentNode.className).includes('zvp-queue-row-extra'), 'it is in the row the "..." button opens');
assert.equal(pressed(), 'false'); assert.equal(toggle().title, 'Shuffle the playlist');

// 2. ON shuffles the upcoming entries; the button is the state.
toggle().click();
assert.deepEqual(options(), ['1. 0','2. 2','3. 3','4. 4','5. 5','6. 1'], 'on: the upcoming entries are shuffled');
assert.equal(pressed(), 'true'); assert.equal(toggle().title, 'Shuffle is on. Press to restore the original order');
assert.equal(q.state().index, 0); assert.equal(toggle().disabled, false);

// 3. OFF puts the default order back.
toggle().click();
assert.deepEqual(options(), DEFAULT, 'off: the default order is back');
assert.equal(pressed(), 'false'); assert.equal(toggle().title, 'Shuffle the playlist');

// 4. The playing entry keeps playing and keeps its place through both switches; the played head is never touched.
q.next(); const playingTitle = active.title;
assert.equal(q.state().index, 1);
toggle().click();
assert.deepEqual(options(), ['1. 0','2. 1','3. 3','4. 4','5. 5','6. 2'], 'only the unplayed tail is shuffled');
assert.equal(q.state().index, 1); assert.equal(active.title, playingTitle);
toggle().click();
assert.deepEqual(options(), DEFAULT); assert.equal(q.state().index, 1); assert.equal(active.title, playingTitle);

// 5. Marks travel with their entries.
byAction('mark').click(); assert.equal(options()[1], '✓ 2. 1');
toggle().click(); toggle().click();
assert.equal(options()[1], '✓ 2. 1', 'a watched mark is on the entry, not on the slot');
byAction('mark').click(); assert.equal(options()[1], '2. 1');

// 6. A hand edit ends the mode and keeps the owner's arrangement; switching on again remembers THAT order.
toggle().click(); assert.equal(pressed(), 'true');
titled('Reorder playlist').click(); titled('Move later').click(); titled('Done reordering').click();
assert.equal(pressed(), 'false', 'a manual move ends the shuffle mode');
const arranged = options();
assert.notDeepEqual(arranged, DEFAULT); assert.equal(arranged.length, 6);
toggle().click(); toggle().click();
assert.deepEqual(options(), arranged, 'off restores the order that was there when the mode was switched on');

// 7. Entries added while it is on land after the default order; nothing is lost or duplicated.
toggle().click();
q.add([{ title: 'new', url: 'https://youtu.be/zzzzzzzzzzz' }]);
toggle().click();
assert.equal(options().length, 7);
assert.deepEqual(options().slice(0, 6), arranged, 'the default order first');
assert.ok(options()[6].endsWith('new'), 'the entry added while shuffled comes last');

// 8. A closed queue and a new queue never inherit the mode.
toggle().click(); assert.equal(pressed(), 'true');
q.close();
assert.equal(q.start(items), true);
assert.equal(pressed(), 'false', 'a new queue starts with shuffle off');
openList(); assert.deepEqual(options(), DEFAULT);

// 9. History holds POSITIONS, so both switches carry them to wherever their entries went (Previous would otherwise
// land on a different video). The Big card's own list does not record history, so the carry is tested on the real
// function, lifted from the file, plus a check that both directions call it.
{
  const fn = src.match(/function queueRemapHistory\(before\) \{[\s\S]*?\n        \}/);
  assert.ok(fn, 'queueRemapHistory exists');
  const e = ['0','1','2','3','4','5'].map(title => ({ title }));
  const ctx = { watchHistory: [0, 4], watchItems: [e[0], e[1], e[3], e[4], e[5], e[2]], before: e.slice(), queueView: { editing: true, pick: 4 } };
  vm.runInNewContext(fn[0] + '\nqueueRemapHistory(before)', ctx);
  assert.deepEqual(ctx.watchHistory, [0, 3], 'entry 4 moved from slot 4 to slot 3 and the history followed it');
  assert.equal(ctx.queueView.pick, 3, 'an index edit cursor follows its entry too');
  const gone = { watchHistory: [0, 4], watchItems: [e[0], e[1], e[2], e[3], e[5]], before: e.slice(), queueView: null };
  vm.runInNewContext(fn[0] + '\nqueueRemapHistory(before)', gone);
  assert.deepEqual(gone.watchHistory, [0], 'a place whose entry is gone is dropped, not pointed at a stranger');
  const set = src.match(/function queueShuffleSet\(on\) \{[\s\S]*?\n        function queueShuffleToggle/)[0];
  assert.match(set, /queueRemapHistory\(before\)/, 'both on and off carry the history');
}

// 10. With nothing to shuffle the button is disabled while off, but a running mode can always be switched off.
q.close(); assert.equal(q.start(items.slice(0, 2)), true);
assert.equal(toggle().disabled, true, 'two entries: nothing to shuffle');
q.close(); assert.equal(q.start(items), true);
assert.equal(toggle().disabled, false);
toggle().click(); q.close();
// 11. COST. Switching is one click: O(n) with a Map, no scan per history entry. The repaint that runs with every control
// update reads one attribute and touches the translated labels only when the state changed.
{
  const set = src.match(/function queueShuffleSet\(on\) \{[\s\S]*?\n        function queueShuffleToggle/)[0];
  const remap = src.match(/function queueRemapHistory\(before\) \{[\s\S]*?\n        \}/)[0];
  assert.doesNotMatch(remap, /indexOf\(/, 'the remap builds one position map instead of scanning per entry');
  assert.equal((set.match(/indexOf\(/g) || []).length, 1, 'one indexOf in the switch itself (the playing entry)');
  assert.doesNotMatch(set, /setInterval|setTimeout|requestAnimationFrame|addEventListener/, 'no timers, frames or listeners');
  const paint = src.match(/const want = queueShuffleOn\(\) \? 'true' : 'false';[\s\S]*?setFlag\(ui\.shuffleToggle[^\n]*\n/)[0];
  assert.match(paint, /if \(ui\.shuffleToggle\.getAttribute\('aria-pressed'\) !== want\) \{[\s\S]*t\("Shuffle is on/, 'labels are looked up inside the changed-state branch only');
  const outside = paint.replace(/if \(ui\.shuffleToggle\.getAttribute[\s\S]*?\n              \}\n/, '');
  assert.doesNotMatch(outside, /\bt\(/, 'no translation lookup on an unchanged repaint');
}
console.log('PASS shuffle mode: on shuffles, off restores the default order, edits and new queues end it');
