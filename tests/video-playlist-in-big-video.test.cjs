'use strict';
/* The enlarged (big) Video card can open the watch queue's playlist, and the queue can be
 * enlarged to its own big view. Both surfaces drive the same window-local queue: no second
 * player, no second list, and every failure is logged under the same `[Zentral video]` label
 * so the `zent` console filter shows it.
 *
 * The real source is sliced and run, with a fake DOM, exactly like tests/video-watch-queue. */
const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const { document, Ev } = require('./helpers/fake-dom.cjs')();
const src = fs.readFileSync(require.resolve('../additional/video/ZentralVideoPreview.uc.js'), 'utf8');
const block = src.slice(src.indexOf('        let sleepOffer = null'), src.indexOf('        const onPref = () =>', src.indexOf('let sleepOffer = null')));

// ---- the sidebar card: a bar to hang the Playlist toggle on, and a picture ----
const root = document.documentElement;
const box = document.createElement('div'); box.id = 'zentral-video-preview';
const bar = document.createElement('div'); bar.className = 'zentral-video-preview-bar';
const picture = document.createElement('div'); picture.className = 'zentral-video-preview-picture';
box.append(picture, bar); root.append(box);
// The fake DOM links children through `.parent`; production code reads `.parentNode`
// (the sidebar card always has one) and calls `.after` to place the queue beneath it.
Object.defineProperty(box, 'parentNode', { get: () => root });
box.after = (node) => root.append(node);

let active, starts = 0, ended;
const owner = {
  open(opts) {
    assert.ok(!active, 'one managed player at a time');
    starts++;
    const browser = document.createElement('browser'); opts.host.append(browser);
    browser.messageManager = { addMessageListener(name, cb) { if (name === 'Zentral:QueueEnded') ended = cb; }, removeMessageListener() {}, loadFrameScript() {} };
    return active = { ...opts, browser };
  },
  release(lease) { if (!lease || active !== lease) return; active = null; lease.browser.remove(); lease.onRelease(); },
};

// ---- window: capture the queue's own key listener so Escape can be replayed ----
const keys = [];
const warns = [];
const fakeWindow = {
  ZentralMediaPlayer: owner,
  addEventListener(type, fn, capture) { if (type === 'keydown') keys.push({ fn, capture }); },
  removeEventListener(type, fn) { const i = keys.findIndex((k) => k.fn === fn); if (i >= 0) keys.splice(i, 1); },
};
let opened = 0, closed = 0;
// A real keydown carries both stoppers; the fake Ev only has stopPropagation.
const esc = () => {
  const ev = new Ev('keydown', { key: 'Escape' });
  ev.stopImmediatePropagation = () => { ev.immediateStopped = true; };
  for (const k of [...keys]) if (!ev.immediateStopped) k.fn(ev);
  return ev;
};

const scope = {
  disposed: false, t: (text) => text, window: fakeWindow, document, URL, enabled: () => true,
  mount() {}, Services: {}, box, picture,
  openEnlarged: () => { opened++; box.setAttribute('data-enlarged', 'true'); },
  closeEnlargedAction: () => { closed++; box.removeAttribute('data-enlarged'); },
  Math: Object.assign(Object.create(Math), { random: () => 0 }),
};
// The sandbox gets its own `console`: a failed path has to be visible where the
// `zent` filter looks, so the test reads exactly what the module would print.
const realWarn = console.warn;
console.warn = (...args) => warns.push(args.map((a) => String(a && a.message ? a.message : a)).join(' '));
scope.console = { ...console, warn: console.warn };
document.createDocumentFragment = () => document.createElement('fragment');
// Real elements have it; the shared fake only grew the accessors the Notes tests needed.
Object.getPrototypeOf(document.createElement('i')).toggleAttribute = function (name, force) {
  const on = force === undefined ? !this.hasAttribute(name) : !!force;
  if (on) this.setAttribute(name, 'true'); else this.removeAttribute(name);
  return on;
};
const q = vm.runInNewContext(block + '\n({ watchQueue, queueView, playQueue: () => playQueue, mountPlayQueue, setQueueBig })', scope);

// ---- an unreadable item is a logged failure, not a silent drop ----
const items = ['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc'].map((id, i) => ({ title: String(i), url: 'https://youtu.be/' + id }));
assert.equal(q.watchQueue.start([{ title: 'bad', url: 'javascript:alert(1)' }, { title: 'also bad', url: 'not a url' }, { title: 'wrong site', url: 'https://example.com/post/1' }, ...items]), true);
const st = q.watchQueue.state();
assert.deepEqual({ session: st.session, length: st.length, index: st.index, playing: st.playing },
  { session: 1, length: 3, index: 0, playing: false }, 'only valid entries reach the queue');
assert.equal(st.poster, true, 'the slot shows the poster first, not an embedded page');
// The poster's play is the owner gesture for every later state of this test.
document.documentElement.all().find((el) => el.dataset?.zvpAction === 'play').click();
assert.equal(q.watchQueue.state().playing, true);
// The slot reports the embed's own clock, so one progress bar can drive the same player.
assert.equal(st.duration, 0, 'no player time without a report');
assert.equal(typeof st.paused, 'boolean');
// Three dropped entries plus one transport warning from this sandbox's bare timers;
// every one of them is labelled, none is silent.
const failures = warns.filter((w) => w.includes('[Zentral video]'));
assert.ok(failures.length >= 3 && failures.length <= 4, 'every dropped entry is reported, none silently: ' + JSON.stringify(warns));
// VQ-2.7 replaced the free-text reasons with reason codes (and a short detail), so a console reader gets the same
// vocabulary the notice uses. The three refusals here are: an unreadable string, a non-https URL, an unsupported host.
assert.match(warns.join('\n'), /\[Zentral video\] watch queue · unreadable/);
assert.match(warns.join('\n'), /watch queue · not-https/);
assert.match(warns.join('\n'), /watch queue · unsupported-host/);

// ---- the enlarged Video card exposes the same queue ----
const toggle = bar.querySelector('.zentral-video-playlist-toggle');
assert.ok(toggle, 'the Playlist button is mounted on the card bar');
assert.equal(toggle.hidden, false);
assert.ok(toggle.classList.contains('zentral-video-large-only'), 'the button is an enlarged-only control');
const panel = box.querySelector('.zentral-video-playlist-panel');
assert.ok(panel && panel.hidden, 'the panel starts closed');

toggle.click();
assert.equal(opened, 1, 'opening the playlist opens the enlarged card first');
assert.equal(panel.hidden, false);
assert.equal(box.getAttribute('data-playlist-menu'), 'true');
const options = () => panel.querySelector('select').all().filter((e) => e.tag === 'option').map((e) => e.textContent);
assert.deepEqual(options(), ['1. 0', '2. 1', '3. 2']);

// Escape closes the playlist before it would close the card. The enlarged card asks the
// card first (a cancelable `zentral-video-escape` event), exactly as ZentralVideoEnlarge does.
const escapeInCard = () => {
  const ev = new Ev('keydown', { key: 'Escape' });
  ev.stopImmediatePropagation = () => { ev.immediateStopped = true; };
  const probe = new Ev('zentral-video-escape');
  box.dispatchEvent(probe);
  if (probe.defaultPrevented) return { panelClosed: panel.hidden };
  for (const k of [...keys]) if (!ev.immediateStopped) k.fn(ev);
  return { panelClosed: panel.hidden };
};
escapeInCard();
assert.equal(panel.hidden, true);
assert.equal(box.hasAttribute('data-playlist-menu'), false);
assert.equal(box.hasAttribute('data-enlarged'), true, 'the first Escape does not collapse the big card');

// ---- jumping from the big panel reuses the one player ----
toggle.click();
// Every refresh re-fills the same <select>, so read it again after a click.
const listNow = () => panel.querySelector('select');
listNow().value = '2'; listNow().dispatchEvent(new Ev('change'));
assert.equal(q.watchQueue.state().index, 2);
assert.equal(starts, 2, 'a jump replaces the player, it never adds one');
assert.equal(active, owner.open && active);

// ---- reorder mode in the big panel moves without playing ----
// The panel is icons only: a control is identified by its hover title, which follows state.
const button = (text) => panel.all().find((e) => e.tag === 'button' && e.title === text)
  || panel.all().find((e) => e.tag === 'button' && e.textContent === text);
button('Reorder playlist').click();
assert.equal(button('Move earlier').hidden, false);
assert.equal(button('Move earlier').disabled, false, 'the active entry can move up first');
assert.equal(button('Mark watched').hidden, true);
listNow().value = '2'; listNow().dispatchEvent(new Ev('change'));
assert.equal(q.watchQueue.state().index, 2, 'a pick in reorder mode does not play');
button('Move earlier').click();
assert.equal(starts, 2, 'moving never reloads the player');
assert.equal(q.watchQueue.state().index, 1, 'the active entry follows its slot');
assert.deepEqual(options(), ['1. 0', '2. 2', '3. 1']);
button('Done reordering').click();

// ---- the queue itself can be enlarged, and comes back ----
button('Big queue view').click();
const card = root.querySelector('#zentral-video-watch-queue');
assert.equal(card.getAttribute('data-enlarged'), 'true');
assert.equal(panel.hidden, true, 'the big card replaces the panel while it is open');
// One control, one path: the row's big-view icon becomes the way back, and no second
// Back button is added to the card's head.
assert.equal(card.querySelector('.zvp-queue-back'), null, 'no duplicate Back control on the card');
const onCard = (text) => card.all().find((e) => e.tag === 'button' && e.title === text);
onCard('Back to sidebar').click();
assert.equal(card.hasAttribute('data-enlarged'), false);
assert.equal(onCard('Big queue view').hidden, false, 'the same icon offers the big view again');

// ---- closing the queue removes both views ----
q.watchQueue.close();
assert.equal(root.querySelector('#zentral-video-watch-queue'), null);
assert.equal(toggle.hidden, true, 'the Playlist button hides with the queue');
assert.equal(panel.hidden, true);
assert.equal(keys.length, 1, 'one key listener while the view lives');

// ---- teardown ----
console.warn = realWarn;
console.log('PASS big-video playlist view, queue big mode, one player, Zentral-labelled failures');
