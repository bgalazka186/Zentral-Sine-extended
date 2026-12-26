'use strict';
// Exercise the actual card handlers with an observable single-player owner, no provider I/O.
const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
// A thenable that answers on the spot and chains like a Promise (actorQuery filters the reply before the caller sees it).
const instant = (value) => ({ then(run) { const next = run(value); return next && typeof next.then === 'function' ? next : instant(next); }, catch() { return this; } });
const { document, Ev } = require('./helpers/fake-dom.cjs')();
const src = fs.readFileSync(require.resolve('../additional/video/ZentralVideoPreview.uc.js'), 'utf8');
const root = document.documentElement, box = { parentNode: root, after: el => root.append(el) };
let active, starts = 0;
// The queue's end-of-video signal is its own clock read, not a frame script.
const media = { id: 1, kind: 'video', currentTime: 0, duration: 100, paused: false, ended: false,
  pageMediaKey: 'k', currentSrc: 'https://blob' };
// A resolution that lands on the spot: the real query is async, but these assertions are
// written in order, so the fixture answers synchronously instead of adding microtasks.
const now = (value) => instant(value);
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
const items = ['aaaaaaaaaaa','bbbbbbbbbbb','ccccccccccc','ddddddddddd'].map((id,i) => ({ title: String(i), url: 'https://youtu.be/'+id }));
// Poster first (owner decision): the list is live, nothing loads until the click.
assert.equal(q.start(items), true);
assert.equal(starts, 0, 'start() shows the poster and loads no player');
assert.equal(q.start(null),false);
box.parentNode=null;
assert.equal(q.start(items.slice(1)),false,'missing sidebar anchor cannot replace the working queue');
assert.equal(q.state().length,4);
box.parentNode=root;
const card0 = root.querySelector('#zentral-video-watch-queue') || root.all().find(el => el.id === 'zentral-video-watch-queue');
// The poster's Play is the owner gesture: same lease, one player, no second surface.
const idButton = (name) => (card0.all ? card0.all() : []).find(el => el.dataset && el.dataset.zvpAction === name)
  || document.documentElement.all().find(el => el.dataset && el.dataset.zvpAction === name);
idButton('play').click(); assert.equal(starts, 1, 'poster click opens the only player');
// Controls are icons: they are found by their hover title, exactly as a user finds them.
const card = () => root.all().find((el) => el.id === 'zentral-video-watch-queue');
const titled = (text) => card().all().find((el) => el.tag === 'button' && el.title === text);
const details = card().querySelector('details'), list = card().querySelector('details').all().find(el => el.tag === 'select' && el.getAttribute('aria-label') === 'Play a playlist item');
assert.equal(list.children.length, 0, 'collapsed playlist creates no option nodes');
document.createDocumentFragment = () => document.createElement('fragment');
details.open = true; details.dispatchEvent(new Ev('toggle'));
const options = () => list.all().filter(el => el.tag === 'option').map(el => el.textContent);
titled('Mark watched').click(); titled('Shuffle upcoming').click();
assert.deepEqual(options(), ['✓ 1. 0','2. 2','3. 3','4. 1']); assert.equal(starts, 1);
q.next(); const playing = active; assert.match(playing.src, /ccccccccccc/);
end(); assert.equal(q.state().index, 2); assert.equal(options()[1], '✓ 2. 2');
list.value = '0'; list.dispatchEvent(new Ev('change')); assert.equal(q.state().index, 0);
// The title follows the state (it would be "Mark unwatched" here), so press it by action.
idButton('mark').click(); assert.equal(options()[0], '1. 0');
q.unload(); assert.equal(active, null); assert.equal(q.state().length, 4);
titled('Reorder playlist').click(); assert.equal(titled('Move earlier').hidden,false); assert.equal(titled('Move later').hidden,false); assert.equal(titled('Mark watched').hidden,true); assert.equal(titled('Shuffle upcoming').hidden,true);
titled('Move later').click(); assert.equal(active,null,'editing an unloaded queue cannot start playback');
assert.equal(q.state().index,1); titled('Done reordering').click(); assert.equal(titled('Move earlier').hidden,true); assert.equal(titled('Mark watched').hidden,false);
idButton('play').click(); const beforeMove=active, originalEnd=end, startCount=starts;
titled('Reorder playlist').click(); titled('Move later').click(); assert.equal(q.state().index,2);
list.value='3'; list.dispatchEvent(new Ev('change')); assert.equal(titled('Move later').disabled,true);
list.value='0'; list.dispatchEvent(new Ev('change')); assert.equal(titled('Move earlier').disabled,true); assert.equal(titled('Move later').disabled,false); titled('Move later').click();
assert.equal(active,beforeMove); assert.equal(starts,startCount,'moving active or other entries never reloads');
const nextTitle=options()[3]; end(); assert.equal(q.state().index,3);assert.ok(nextTitle.endsWith(active.title));
originalEnd();assert.equal(q.state().index,3,'stale ended event cannot skip its successor');
end();assert.equal(active,null,'last entry ends without wrapping');
q.close(); assert.equal(q.state().length, 0); assert.equal(root.querySelector('#zentral-video-watch-queue'), null);
console.log('PASS playlist jump, shuffle, watched state, no player churn and cleanup');
