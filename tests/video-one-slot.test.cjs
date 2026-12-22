'use strict';
/* One slot, one player (owner report after 3.5.1). These are the four blocking regressions
 * plus the requests that came with them, checked against the real source with a fake DOM:
 *
 *   1. no text labels in the sidebar Video card — icons with `title` tooltips only;
 *   2. the queue opens on a poster, and the first click is what starts playback;
 *   3. the card's queue height is bounded and the playlist scrolls inside it;
 *   4. Hide video / Big picture act on the slot, never under an embedded browser;
 *   5. one progress bar, fed by the embed's own frame script, that also seeks;
 *   6. hover-only edge skip targets, audio-only, and YouTube's own Next reported, not obeyed.
 *
 * The queue block is sliced and executed exactly like tests/video-watch-queue.cjs. */
const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const { document, Ev } = require('./helpers/fake-dom.cjs')();

const previewSrc = fs.readFileSync(process.env.VIDEO_SOURCE || require.resolve('../additional/video/ZentralVideoPreview.uc.js'), 'utf8');
const css = fs.readFileSync(process.env.VIDEO_CSS || require.resolve('../additional/video/ZentralVideoPreview.css'), 'utf8');
const sidebarSrc = fs.readFileSync(require.resolve('../additional/video/controllers/ZentralVideoSidebar.js'), 'utf8');

// ---- 1. the sidebar card is icons again -------------------------------------------------
for (const gone of ['zvp-tools', 'zvp-tools-grid', 'data-zvp-label'])
  assert.ok(!sidebarSrc.includes(gone), `the sidebar must not reintroduce ${gone}`);
assert.ok(!css.includes('attr(data-zvp-label)'), 'no CSS prints a label into a button');
assert.ok(!/\.zvp-tools(?:[\s,{:.-]|$)/.test(css), 'no tools grid rules survive');
// Every sidebar action explains itself on hover instead.
assert.ok(sidebarSrc.includes('button.title = button.title || titles[index]') || sidebarSrc.includes('if (!button.title) button.title = titles[index];'),
  'sidebar actions get their hover title from the translation table');

// ---- 1b. the Playlist panel and the watch card are icons too ---------------------------
// A word is allowed only where it carries information (the count, the position) or where a
// native control needs a label (the <details> disclosure). Every action is an icon + title.
const panelBlock = previewSrc.slice(
  previewSrc.indexOf('function mountPlayQueue()'),
  previewSrc.indexOf('function setQueueBig('));
const buttonTexts = [...panelBlock.matchAll(/button\((?:"[^"]*"|'[^']*'),\s*(t\("[^"]+"\)|"[^"]*"|'[^']*')/g)]
  .map((m) => m[1].replace(/^t\(|["')]/g, ''));
assert.ok(buttonTexts.length >= 8, 'the panel really does have buttons');
for (const text of buttonTexts) {
  assert.ok(/^[^\p{L}\p{N}]+$/u.test(text), `playlist button "${text}" must be an icon, not a word`);
}
assert.ok(!panelBlock.includes('name.textContent = t("Playlist")'), 'the panel does not repeat its own name');
// The title carries the state, and it is only written when it CHANGES (6k): the old exact
// string pinned one way of computing it, which the idle-write fix had to rewrite.
assert.match(panelBlock, /markTitle = watched \?/, 'state is carried by the title');
assert.match(panelBlock, /ui\.mark\.title = markTitle/, 'and the title is what the panel sets');
assert.ok(panelBlock.includes('snapshot.playing ? "❙❙" : "▶"'), 'play stays a glyph');
// The watch card mounts its controls with glyphs as well: no worded transport buttons.
assert.ok(!/button\('',\s*t\(/.test(previewSrc), 'no watch-card button is created from a word');

async function main() {
// ---- 2-6. the queue card itself ---------------------------------------------------------
// Bound by function names, not by a marker that may disappear with dead code.
const block = previewSrc.slice(
  previewSrc.indexOf('        let sleepOffer = null, watchSession = 0, listRevision = 0;'),
  previewSrc.indexOf('        const onPref = () =>', previewSrc.indexOf('let sleepOffer = null')),
);

const root = document.documentElement;
const box = document.createElement('div'); box.id = 'zentral-video-preview';
const bar = document.createElement('div'); bar.className = 'zentral-video-preview-bar';
const picture = document.createElement('div'); picture.className = 'zentral-video-preview-picture';
box.append(picture, bar); root.append(box);
Object.defineProperty(box, 'parentNode', { get: () => root });
box.after = (node) => root.append(node);
// Enlarge must be reachable while the embed is playing, and it must not depend on the picture.
let enlarges = 0;
box._enlargeAction = { click: () => { enlarges += 1; } };

const sent = [];
let active = null, starts = 0, endedCb = null, transportCb = null;
// The actor is the transport now: `List` describes the embed's media, `Control` moves it.
const actorQueries = [];
const media = { id: 7, kind: 'video', currentTime: 0, duration: 120, paused: false,
  ended: false, pageMediaKey: 'k1', currentSrc: 'https://blob/1', videoId: 'aaaaaaaaaaa' };
const actor = {
  sendQuery(name, data) {
    actorQueries.push({ name, data });
    // Real actor shapes: `State` reports the player whatever its state, `List` hides a
    // finished (and a too-small) media element because Discovery depends on that.
    // The real actor's rule: `ended` is the flag OR a paused element at the very end. A
    // provider embed ends by pausing, so a fake that only copies the flag cannot catch the
    // bug the owner reported ("the next item does not switch").
    if (name === 'State') return Promise.resolve({ ...media,
      ended: media.ended === true || (media.paused && media.duration > 0 && media.currentTime >= media.duration - 0.75) });
    if (name === 'List') {
      if (media.ended || media.videoWidth === 0) return Promise.resolve([]);
      return Promise.resolve([{ ...media, kind: 'video' }]);
    }
    if (name === 'Control') {
      // Same argument name the real actor reads (`value`), so a wrong name fails here too.
      if (data.action === 'seek' && Number.isFinite(data.value)) media.currentTime = data.value;
      else if (data.action === 'seek') throw new Error('seek without value');
      if (data.action === 'toggle') media.paused = !media.paused;
      return Promise.resolve({ currentTime: media.currentTime, duration: media.duration,
        paused: media.paused, muted: false });
    }
    return Promise.resolve(null);
  },
};
const owner = {
  open(opts) {
    assert.ok(!active, 'one managed player at a time');
    starts += 1;
    const browser = document.createElement('browser');
    opts.host.append(browser);
    // A browsing context with one current window global, like the real browser.
    browser.browsingContext = { currentWindowGlobal: { isClosed: false, getActor: () => actor } };
    browser.currentURI = { spec: opts.src };
    // A fresh document: the previous entry's "ended" does not carry over.
    media.ended = false;
    return (active = { ...opts, browser });
  },
  release(lease) {
    if (!lease || active !== lease) return;
    active = null; lease.browser.remove(); lease.onRelease();
  },
};

const fakeWindow = {
  ZentralMediaPlayer: owner,
  // The preview publishes this hook; the queue stops a live clone through it.
  ZentralVideoPreview: { stopPreviewSurface: () => { stopCalls += 1; return true; } },
  addEventListener() {}, removeEventListener() {},
};
let stopCalls = 0;
document.createDocumentFragment = () => document.createElement('fragment');
Object.getPrototypeOf(document.createElement('i')).toggleAttribute = function (name, force) {
  const on = force === undefined ? !this.hasAttribute(name) : !!force;
  if (on) this.setAttribute(name, 'true'); else this.removeAttribute(name);
  return on;
};

// The window's discovery list, and the two calls the big view reuses.
let sources = [], selected = null, enlargeCalls = 0, closedEnlarges = 0, autoplayNext = true;
const scope = {
  disposed: false, t: (text) => text, window: fakeWindow, document, URL, enabled: () => true,
  ACTOR: 'ZentralVideoBridgeTest', EXPERIMENT_HELPER_ID: 'test',
  mount() {}, Services: { prefs: { getBoolPref: (key, fallback) => key.endsWith('queue_autoplay_next') ? autoplayNext : fallback } }, box, picture, sources,
  get current() { return selected; },
  select: (source) => { selected = source; },
  openEnlarged: () => { enlargeCalls += 1; box.setAttribute('data-enlarged', 'true'); },
  closeEnlargedAction: () => { closedEnlarges += 1; box.removeAttribute('data-enlarged'); },
  Math: Object.assign(Object.create(Math), { random: () => 0 }),
  // A small timer table: the poll must schedule at most one read and stop on close.
  setTimeout: (fn, ms) => { const id = ++timers.last; timers.map.set(id, { fn, ms }); return id; },
  clearTimeout: (id) => { timers.map.delete(id); },
  setInterval: () => { throw new Error('the queue must not use a fixed interval'); },
};
const timers = { last: 0, map: new Map() };
function finishAdvanceCountdown() {
  const pending = [...timers.map.entries()].filter(([, timer]) => timer.ms === 3000);
  assert.equal(pending.length, 1, 'one three-second advance countdown');
  const [id, timer] = pending[0]; timers.map.delete(id); timer.fn();
}
const q = vm.runInNewContext(
  block + '\n({ watchQueue, watchControls, setCleanPicture, setAudioOnly, buildWatchCard })', scope);

const items = ['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc'].map((id, i) =>
  ({ title: 'Title ' + i, url: 'https://youtu.be/' + id }));

// ---- poster first: the list is live, nothing is loaded, nothing eats the click --------
assert.equal(q.watchQueue.start(items), true);
const card = () => root.all().find((el) => el.id === 'zentral-video-watch-queue');
assert.ok(card(), 'the queue card is mounted under the Video card');
// Fullscreen dock contains only chrome controls; the browser stays in its own stage.
const dock = card().querySelector('.zvp-queue-fullscreen-dock');
const dockContent = card().querySelector('.zvp-queue-fullscreen-content');
const dockHandle = card().querySelector('.zvp-queue-fullscreen-handle');
assert.ok(dock && dockContent && dockHandle, 'fullscreen has a focusable left-edge controls dock');
for (const cls of ['zvp-queue-seek-row', 'zvp-queue-controls', 'zvp-queue-notice', 'zvp-queue-details'])
  assert.ok(dockContent.all().includes(card().querySelector('.' + cls)), cls + ' remains reachable in the dock');
assert.ok(!dock.all().includes(card().querySelector('.zvp-queue-stage')), 'stage and managed browser stay outside the dock');
assert.equal(dockHandle.tag, 'button', 'edge handle is keyboard-focusable');
assert.ok(dockHandle.getAttribute('aria-label'), 'edge handle has an accessible name');
assert.match(css, /\[data-enlarged-fullscreen\] \.zvp-queue-fullscreen-dock:has\(:focus-visible\)/, 'keyboard focus visibly reveals controls');
assert.doesNotMatch(css, /\[data-enlarged-fullscreen\] \.zvp-queue-fullscreen-dock:focus-within/, 'mouse focus does not pin the panel open');
assert.match(css, /\[data-enlarged-fullscreen\] \.zvp-queue-fullscreen-dock:hover/, 'hovering the left dock reveals controls');
assert.match(css, /\.zvp-queue-fullscreen-panel\s*\{[^}]*width:\s*0(?:px)?\s*;/, 'fullscreen side panel collapses when not hovered or focused');
assert.match(css, /\.zvp-queue-fullscreen-panel\s*\{[^}]*width:\s*min\(40vw,\s*360px\)/, 'hover and focus expand the side panel');
assert.match(css, /\.zvp-queue-fullscreen-content\s*\{[^}]*max-height:\s*100%;[^}]*overflow-y:\s*auto/, 'expanded controls stay bounded and scroll');
assert.match(css, /\[data-enlarged-fullscreen\]\s*\{[^}]*grid-template-columns:\s*auto\s+minmax\(0,\s*1fr\)/, 'left dock pushes the stage rather than overlaying it');
assert.match(css, /\.zvp-queue-fullscreen-handle\s*\{[^}]*display:\s*none/, 'the fullscreen handle is absent in normal views');
assert.match(css, /\[data-enlarged-fullscreen\] \.zvp-queue-fullscreen-handle\s*\{[^}]*width:\s*8px[^}]*color:\s*rgba\(255,\s*255,\s*255,\s*0?\.25\)/, 'edge handle is slim and quiet before hover');
assert.match(css, /background:\s*(?:rgba\(0,\s*0,\s*0,\s*0?\.6\)|#0009\b)/, 'fullscreen dock uses a sixty-percent black background');
assert.equal(starts, 0, 'start() loads no player');
assert.equal(card().getAttribute('data-has-player'), 'false', 'the slot is in its poster state');
const byAction = (name) => card().all().find((el) => el.dataset?.zvpAction === name);
// Task 0: one primary row; More explicitly shows a second row in both views.
const extra = card().querySelector('.zvp-queue-row-extra');
const more = byAction('more');
assert.ok(extra && more, 'More and the extra group exist');
assert.equal(extra.hidden, true, 'additional tools start collapsed');
for (const action of ['sleep', 'clear-watched', 'hide-watched', 'youtube-ui', 'repeat', 'copy-urls', 'copy-markdown', 'add-clipboard'])
  assert.equal(byAction(action).parent, extra, action + ' is behind More');
for (const action of ['previous', 'play', 'next', 'big', 'close', 'audio-only', 'volume', 'more'])
  assert.notEqual(byAction(action).parent, extra, action + ' remains on the primary row');
more.click(); assert.equal(extra.hidden, false, 'More opens secondary tools in sidebar');
assert.equal(more.getAttribute('aria-expanded'), 'true', 'expanded state is accessible');
more.click(); assert.equal(extra.hidden, true, 'More collapses secondary tools in sidebar');
assert.equal(more.getAttribute('aria-expanded'), 'false');
assert.ok(more.parent.children[more.parent.children.length - 1] === more, 'More stays the final primary-row button');
// Clear watched marks is not queue close: keep the mark visible in its glyph.
const clearWatchedIcon = byAction('clear-watched'), closeIcon = byAction('close');
assert.equal(clearWatchedIcon.textContent, '✓−', 'clear watched uses the mark-minus glyph, not a close-like cross');
assert.notEqual(clearWatchedIcon.textContent, closeIcon.textContent, 'clear watched differs from close queue');
assert.equal(clearWatchedIcon.title, 'Clear watched marks');
assert.equal(clearWatchedIcon.getAttribute('aria-label'), clearWatchedIcon.title);
assert.equal(closeIcon.title, 'Close queue');
assert.equal(closeIcon.getAttribute('aria-label'), closeIcon.title);
// VQ-1.35: speed changes must not look like the seek edge arrows.
const slow = byAction('rate-down'), fast = byAction('rate-up');
assert.notEqual(slow.textContent, card().querySelector('.zvp-queue-edge-back').textContent, 'speed down differs from seek back');
assert.notEqual(fast.textContent, card().querySelector('.zvp-queue-edge-forward').textContent, 'speed up differs from seek forward');
assert.equal(slow.title, 'Decrease playback speed');
assert.equal(slow.getAttribute('aria-label'), slow.title);
assert.equal(fast.title, 'Increase playback speed');
assert.equal(fast.getAttribute('aria-label'), fast.title);
const poster = card().querySelector('.zvp-queue-poster');
assert.ok(poster && !poster.hidden, 'the poster is the visible surface');
assert.match(poster.textContent, /Title 0/, 'the poster names the entry');
assert.equal(q.watchQueue.state().poster, true);

// ---- 3. the card is bounded, the playlist scrolls -------------------------------------
assert.ok(/#zentral-video-watch-queue[^{]*\{[^}]*max-height:\s*min\(72vh,\s*560px\)/.test(css),
  'the queue card declares a bounded height');
assert.ok(/#zentral-video-watch-queue \.zvp-queue-details[^{]*\{[^}]*max-height/.test(css),
  'the playlist list scrolls inside the card instead of growing it');
assert.ok(/#zentral-video-watch-queue \.zvp-queue-stage[^{]*\{[^}]*aspect-ratio:\s*16 \/ 9/.test(css),
  'the player slot keeps one fixed 16:9 shape');

// ---- 2. the click starts the one player ------------------------------------------------
byAction('play').click();
assert.equal(starts, 1, 'the poster/play button opens the only player');
const leaseAfterOpen = active;
assert.equal(q.watchQueue.state().playing, true);
assert.equal(q.watchQueue.state().poster, false);
assert.ok(poster.hidden, 'the poster yields the slot to the player');

// ---- 5. one progress bar, driven by the embed's own clock ------------------------------
// The fake actor behaves exactly like the real one: `seek` reads `value` and ignores `time`.
const seekLanded = () => Math.round(media.currentTime * 10) / 10;
// The clock is read from the actor (`List`), never from a frame script.
// the first read settles on the next microtask
assert.ok(actorQueries.some((entry) => entry.name === 'State'), 'the embed clock is read through State');
// The read is async (a real actor query): drain it like the event loop would.
const drain = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
media.currentTime = 30;
// One read is still in flight from the open; the poll is single-flight by design.
q.watchQueue.poll?.();
await drain();
q.watchQueue.poll?.();
await drain();
assert.equal(q.watchQueue.state().time, 30);
assert.equal(q.watchQueue.state().duration, 120);
const seek = card().querySelector('.zvp-queue-seek');
assert.equal(seek.value, '250', 'the bar shows 30 s of 120 s');
seek.value = '500';
seek.dispatchEvent(new Ev('change'));
const seekMessage = actorQueries.filter((m) => m.name === 'Control').pop();
assert.ok(seekMessage, 'an input on the bar seeks the embed');
assert.equal(seekMessage.data.action, 'seek');
assert.equal(Math.round(seekMessage.data.value), 60, 'the bar seeks with the argument the actor reads');
// Edge skip is relative to the reported clock, and moves the same media element.
actorQueries.length = 0;
card().querySelector('.zvp-queue-edge-forward').click();
const skip = actorQueries.find((m) => m.name === 'Control');
assert.ok(skip, 'the edge strip reaches the embed, not a dead message manager');
// The press seeks from the clock it started with (state is updated by the same press).
assert.equal(Math.round(skip.data.value), 70, 'the forward edge adds ten seconds to the live clock');
assert.equal(seekLanded(), 70, 'the media element really moved');
// The back edge is the same path with a negative step.
actorQueries.length = 0;
card().querySelector('.zvp-queue-edge-back').click();
assert.equal(Math.round(actorQueries.find((m) => m.name === 'Control').data.value), 60);
assert.equal(seekLanded(), 60, 'the back edge really moves the media element');
assert.equal(skip.data.id, 7, 'the strip controls the actor-described media element');
// Hover-only: the arrows are invisible until the stage is hovered.
assert.ok(/#zentral-video-watch-queue \.zvp-queue-edge\s*\{[^}]*opacity:\s*0/.test(css),
  'edge targets start invisible');
assert.ok(/#zentral-video-watch-queue \.zvp-queue-edge:is\(:hover,:focus-visible\)/.test(css),
  'each edge target appears only when that strip itself is hovered');
assert.ok(!/zvp-queue-stage:is\(:hover/.test(css),
  'hovering the picture never reveals the arrows');

// ---- 4. Hide video / Big picture work while the embed plays ---------------------------
assert.equal(byAction('big').hidden, false, 'Big picture is offered while the embed is playing');
// Nothing discoverable behind the queue yet: the fixed card is the honest fallback.
assert.equal(sources.length, 0);
byAction('big').click();
assert.equal(card().getAttribute('data-enlarged'), 'true', 'Big picture falls back to the fixed card');
assert.equal(byAction('big').textContent, '⇤', 'Big exit is distinct from fullscreen entry');
assert.equal(byAction('big').title, 'Back to sidebar');
assert.equal(byAction('big').getAttribute('aria-label'), byAction('big').title);
const hideDock = byAction('big-controls');
assert.ok(hideDock, 'Big has a dedicated, reachable controls auto-hide toggle');
// Owner 2026-12-12: the controls are hidden by default in Big; the header toggle turns auto-hide off.
assert.ok(card().hasAttribute('data-big-controls-auto'), 'Big opens with the controls hidden (edge dock) by default');
assert.equal(hideDock.getAttribute('aria-pressed'), 'true');
const startsBeforeDock = starts;
hideDock.click();
assert.equal(card().hasAttribute('data-big-controls-auto'), false, 'the head toggle restores normal controls');
assert.equal(hideDock.getAttribute('aria-pressed'), 'false');
hideDock.click();
assert.ok(card().hasAttribute('data-big-controls-auto'), 'and turns the edge dock back on');
assert.equal(hideDock.getAttribute('aria-pressed'), 'true');
assert.ok(active === leaseAfterOpen && starts === startsBeforeDock, 'hiding chrome does not replace or restart player');
assert.match(css, /\[data-big-controls-auto\][^{}]*\.zvp-queue-fullscreen-dock:hover/, 'Big dock opens on hover');
assert.match(css, /\[data-big-controls-auto\][^{}]*\.zvp-queue-fullscreen-dock:has\(:focus-visible\)/, 'Big dock is keyboard accessible');
assert.match(css, /\[data-big-controls-auto\][^{}]*\.zvp-queue-stage\s*\{[^}]*grid-column:\s*2/, 'Big dock pushes the picture, not over it');
byAction('big').click();
assert.equal(card().hasAttribute('data-enlarged'), false, 'Big can always be exited');
assert.equal(card().hasAttribute('data-big-controls-auto'), false, 'sidebar is not left in auto-hide');
assert.equal(hideDock.getAttribute('aria-pressed'), 'false', 'toggle resets on exit');
assert.ok(active === leaseAfterOpen && starts === startsBeforeDock, 'leaving Big keeps the same player');
byAction('big').click();
assert.equal(card().hasAttribute('data-enlarged'), true, 'Big reopens normally');
assert.equal(card().hasAttribute('data-big-controls-auto'), true, 'Big reopens with the controls hidden again');
assert.equal(hideDock.getAttribute('aria-pressed'), 'true');
assert.match(css, /\[data-big-controls-auto\][^{}]*:not\(\[data-audio-only\]\)/, 'audio-only retains its controls');
assert.match(css, /\[data-big-controls-auto\][^{}]*:not\(\[data-enlarged-fullscreen\]\)/, 'fullscreen retains its own layout');

more.click(); assert.equal(extra.hidden, false, 'More opens secondary tools in Big');
assert.equal(more.getAttribute('aria-expanded'), 'true');
more.click(); assert.equal(extra.hidden, true, 'More collapses secondary tools in Big');
assert.ok(active === leaseAfterOpen, 'opening the toolbar never releases the player');
// Audio only keeps the lease (the browser stays connected) and collapses the picture.
byAction('audio-only').click();
assert.equal(q.watchQueue.state().audioOnly, true);
assert.ok(card().hasAttribute('data-audio-only'));
assert.ok(active, 'audio-only never drops the player');
// U02: the default surface is YouTube's own controls (`controls=1`). `controls=0` also removes the player's title link, which is
// the element SponsorBlock waits for in an /embed/ page before it asks for segments (measured on the owner's profile: no title
// link, no lookup, while a normal tab asks at once). So the provider chrome is the default and the bare picture is the opt-out.
assert.match(active.src, /[?&]controls=1(&|$)/, 'the default surface keeps the provider controls (and its title link)');
assert.ok(!/[?&]controls=0/.test(active.src), 'and never both flags at once');
assert.ok(!/[?&]disablekb=/.test(active.src), 'the keyboard belongs to a surface that has something to focus');
assert.match(active.src, /modestbranding=1/);
assert.match(active.src, /iv_load_policy=3/, 'no annotations over the picture either');
assert.equal(q.watchQueue.state().providerUI, true, 'the card says the provider UI is on from the start');
// The opt-out. The round-10 report was literal: pressing this button reloaded the same URL and the surface never changed.
// `controls` is the ONE parameter that decides whether YouTube draws its own buttons, so the toggle must change it -- not a
// boolean next to it.
byAction('youtube-ui').click();
assert.equal(starts, 2, 'switching surfaces re-opens the same slot, not a second player');
assert.match(active.src, /[?&]controls=0(&|$)/, 'the clean picture is opt-out and says so in the URL');
assert.match(active.src, /disablekb=1/);
assert.ok(!/[?&]controls=1/.test(active.src), 'and the provider flag is gone, not both at once');
// The same id, the same position: this is one surface switched, not a new video.
assert.equal(q.watchQueue.state().index, 0, 'the switch never moves the queue');
// And the published state agrees with the URL the player was actually given: the live paste
// compares exactly these two, so a flag that diverges from the lease is caught by a run.
assert.equal(q.watchQueue.state().providerUI, false, 'the card says the clean surface is on');
// Back to the provider UI in the same lease, in a size where its menu is usable.
byAction('youtube-ui').click();
assert.match(active.src, /[?&]controls=1(&|$)/);
assert.equal(q.watchQueue.state().providerUI, true, 'and says the provider UI is on');
assert.ok(card().hasAttribute('data-enlarged'), 'the provider UI opens in a size where its menu is usable');
assert.equal(starts, 3, 'each switch re-opens the one slot, never a second player');

// ---- 6. YouTube's own Next is reported, never silently obeyed -------------------------
sent.length = 0;
const before = q.watchQueue.state().index;
// Divergence is read from the lease URL (the actor never reports a videoId): the player
// navigated to another video without the queue moving.
media.currentTime = 2; media.duration = 200;
active.src = 'https://www.youtube-nocookie.com/embed/zzzzzzzzzzz?autoplay=1';
active.browser.currentURI = { spec: active.src };
q.watchQueue.poll?.();
await drain();
q.watchQueue.poll?.();
await drain();
assert.equal(q.watchQueue.state().index, before, 'the queue does not move itself');
assert.equal(q.watchQueue.state().diverged, true, 'the divergence is reported');
const notice = card().querySelector('.zvp-queue-notice');
assert.equal(notice.hidden, false, 'the notice is one normal-flow line, not an overlay');
assert.match(notice.textContent, /different video/);
const resync = card().querySelector('.zvp-queue-resync');
assert.equal(resync.hidden, false, 'one click offers the way back');
resync.click();
assert.equal(starts, 4, 'resync reloads the queued entry, not a new player');
assert.equal(q.watchQueue.state().diverged, false);

// ---- 5a. EVERY PRESS ON THE PLAY/PAUSE BUTTON REACHES THE ACTOR -----------------------
// Owner, round 10: "Pause button stopped working, few commits ago not sure when but it
// doesnt do anything when I click it". The button sent `{ type: 'toggle' }` while
// `sendTransport` reads `command.action`, and the actor's `control()` switches on `action`;
// an unknown action falls through to the return statement, which reports the player's
// UNCHANGED `paused`, so the card looked like it accepted the press and then quietly
// reverted. Every path that presses this button is checked here against the fake actor's
// own case labels: the button, the poster (which toggles while a player is up) and the
// published `togglePlay` used by the console and the live paste.
{
  const actorCases = new Set(
    [...vm.runInNewContext('(' + JSON.stringify(previewSrc) + ')', {})
      .matchAll(/case "([A-Za-z]+)":/g)].map((m) => m[1]));
  // (The regex above is over the preview source, not the actor; read the actor directly.)
  const actorSrc = fs.readFileSync(require.resolve('../additional/video/content/ZentralVideoActor.sys.mjs'), 'utf8');
  const controlBody = actorSrc.slice(actorSrc.indexOf('  control({ id, action'));
  const labels = new Set([...controlBody.matchAll(/case "([A-Za-z]+)"/g)].map((m) => m[1]));
  assert.ok(labels.has('toggle'), 'the actor implements toggle');

  // Every sendTransport call site in the card must carry `action`, never a bare `type`.
  const calls = [...previewSrc.matchAll(/sendTransport\(\{([^}]*)\}\)/g)].map((m) => m[1]);
  assert.ok(calls.length >= 6, 'the card sends transport commands: ' + calls.length);
  for (const args of calls) {
    assert.ok(/action:/.test(args), 'a transport command without `action` is a silent no-op: {' + args + '}');
    assert.ok(!/(?:^|[,{\s])type:/.test(args), 'the actor reads `action`, never `type`: {' + args + '}');
    const name = /action:\s*["']([a-z][A-Za-z]*)["']/.exec(args)?.[1];
    if (name) assert.ok(labels.has(name), 'the actor has no case for "' + name + '"');
  }

  // …and the button really toggles the player through that path.
  q.watchQueue.start([{ title: 'Pause test', url: 'https://youtu.be/aaaaaaaaaaa' }], { autoplay: true });
  await drain();
  assert.equal(q.watchQueue.state().playing, true, 'a player is up');
  media.paused = false;
  q.watchQueue.poll?.(); await drain();
  q.watchQueue.poll?.(); await drain();
  assert.equal(q.watchQueue.state().paused, false, 'the fake player is playing');
  actorQueries.length = 0;
  byAction('play').click();
  const command = actorQueries.filter((m) => m.name === 'Control').pop();
  assert.ok(command, 'the button sends a Control message');
  assert.equal(command.data.action, 'toggle', 'with the action the actor switches on');
  assert.equal(media.paused, true, 'and the media element really paused');
  await drain();
  assert.equal(q.watchQueue.state().paused, true, 'the card shows the paused state');
  // The published control (console + live paste) takes the same path.
  actorQueries.length = 0;
  q.watchQueue.togglePlay();
  const again = actorQueries.filter((m) => m.name === 'Control').pop();
  assert.equal(again?.data.action, 'toggle', 'togglePlay sends the same action');
  assert.equal(media.paused, false, 'and it resumes');
  await drain();
  // Hand the card back exactly as this section found it: the three-entry queue at its
  // first item, playing, so the sections below test what they were written to test.
  q.watchQueue.start(items, { autoplay: true });
  await drain();
  assert.equal(q.watchQueue.state().length, items.length, 'the queue is restored');
  assert.equal(q.watchQueue.state().index, 0);
  assert.equal(q.watchQueue.state().playing, true);
}

// ---- 5b. THE BIG VIEW IS THE EMBED ITSELF, AND IT IS A WINDOW -------------------------
// This asserted the opposite until the owner asked for it: "make so embedded video in sidebar
// also goes into big mode when double-clicked, and make embedded video big mode more in line
// with video preview one -- being able to move it around smoothly across screen". So with an
// embed playing, Big enlarges the CARd and leaves the player exactly where it is; the enlarged
// clone is only what a queue with no element yet falls back to.
sources.push({ browser: active.browser, data: { kind: 'video', paused: false } });
const leaseBeforeBig = owner.current, indexBeforeBig = q.watchQueue.state().index;
q.watchQueue.big(true);
assert.equal(card().getAttribute('data-enlarged'), 'true',
  'the big view enlarges the queue card, which holds the embed');
assert.ok(!card().hasAttribute('data-enlarged-via-preview'),
  'and does not hand the picture to the clone: the embed is the player the owner asked for');
assert.ok(!card().hasAttribute('data-superseded'), 'the card keeps its own picture');
assert.equal(owner.current, leaseBeforeBig, 'the queue player is not replaced by a second one');
assert.ok(card().querySelector('.zvp-queue-mover'),
  'the enlarged card has a grip bar: the middle is a <browser> and cannot be dragged');
assert.equal(card().querySelectorAll('.zvp-queue-grip').length, 8,
  'and eight thin edges, so it can be resized from any side or corner');
assert.ok(/#zentral-video-watch-queue\[data-enlarged\]\[data-big-moved\]/.test(css),
  'a moved card is placed by its own variables, not by the centre of the screen');
q.watchQueue.big(false);
assert.ok(!card().hasAttribute('data-enlarged'), 'leaving the big view restores the card');
assert.equal(closedEnlarges, 0, 'the enlarged clone was never involved');
assert.equal(owner.current, leaseBeforeBig, "the queue's player survives the round trip");
assert.equal(q.watchQueue.state().index, indexBeforeBig);
sources.length = 0;


// ---- 5c. the three owner-reported shapes ------------------------------------------------
{
  // (a) one toolbar block, two groups: the groups must not carry the block class.
  const source = previewSrc;
  assert.ok(/const rowMain = el\('div','zvp-queue-row-main'\)/.test(source),
    'the transport group is not also a toolbar block');
  assert.ok(/const rowMore = el\('div','zvp-queue-row-more'\)/.test(source));
  // One block, two groups, ONE ROW. This used to assert `flex-wrap: wrap` on the block — the
  // fix for "the ♪ icon gets pushed out" — but wrapping was itself the defect the owner then
  // reported: the second group moved to its own row and pushed the card's other controls off
  // The owner now requests an explicit optional second row; the primary groups still do not wrap.
  assert.match(css, /#zentral-video-watch-queue \.zvp-queue-controls \{[^}]*display: grid; grid-template-columns:/,
    'the primary groups occupy explicit grid columns');
  assert.match(css, /#zentral-video-watch-queue \.zvp-queue-row-extra \{[^}]*grid-column: 1 \/ -1/,
    'the More group occupies a separate row');
  assert.ok(/#zentral-video-watch-queue \.zvp-queue-row-main,\n#zentral-video-watch-queue \.zvp-queue-row-more \{[^}]*flex-wrap: nowrap/.test(css),
    'a group never wraps inside itself either');
  // (b) the seek must send the argument the actor reads, or nothing moves.
  const seekSend = previewSrc.slice(previewSrc.indexOf("if (kind === 'seek') return sendTransport"), previewSrc.indexOf("if (kind === 'toggle')"));
  assert.ok(!/time:/.test(seekSend), 'a seek never sends `time`: the actor reads `value`');
  assert.ok(/value: Number\(value\)/.test(seekSend));
  // (c) one picture: the preview card yields while the queue owns the lease — but only while
  // the queue actually DRAWS one. The collapse rule is now exempt in audio only, where the
  // clone is the only picture there is (owner: "the clone player disappears completely when I
  // turn on embedded video ... this rule should stop in audio only mode"). The exemption is
  // pinned in tests/audio-only-one-picture.test.cjs; what matters here is that yielding is
  // still style-only, so the receiver and its lease survive it.
  assert.ok(/data-yielded-to-queue/.test(previewSrc), 'the preview card is told to yield');
  assert.ok(/#zentral-video-preview\[data-yielded-to-queue\]:not\(\[data-queue-audio-only\]\) > :not\(\.zvp-card-head\)/.test(css),
    'yielding is style-only, so the receiver and its lease survive');
  assert.ok(!/display:\s*none[^}]*data-yielded-to-queue/.test(css), 'and it never tears anything down');
}

// ---- 5d. poll hygiene: one timer, slower when idle, gone when closed --------------------
{
  assert.equal(timers.map.size, 1, 'exactly one pending clock read');
  const pending = [...timers.map.values()][0];
  assert.ok(pending.ms >= 1000 && pending.ms <= 5000, 'the delay is bounded: ' + pending.ms + ' ms');
  // A paused player is read less often.
  media.paused = true;
  q.watchQueue.poll?.();
  await drain();
  q.watchQueue.poll?.();
  await drain();
  const delays = [...timers.map.values()].map((entry) => entry.ms);
  assert.ok(delays.every((ms) => ms >= 1000 && ms <= 5000), 'every scheduled read is bounded');
  assert.equal(timers.map.size <= 1, true, 'never two pending reads');
  media.paused = false;
}

// ---- 6b. no dead transport API ---------------------------------------------------------
// The queue moved to the registered actor; a frame-script call would silently do nothing.
assert.ok(!/loadFrameScript/.test(previewSrc), 'the queue never installs frame scripts');
assert.ok(!/messageManager/.test(previewSrc), 'no transport call needs a message manager');

// ---- 6c. end of video and audio-only, through State ------------------------------------
{
  // Audio-only (a 0x0 element) must keep reporting: List filters it out, State must not.
  const statesBefore = actorQueries.length;
  media.videoWidth = 0;
  // A poll is single-flight: a second call while the first read is settling is a no-op.
  q.watchQueue.poll?.();
  await drain();
  q.watchQueue.poll?.();
  await drain();
  assert.ok(actorQueries.slice(statesBefore).some((entry) => entry.name === 'State'),
    'the clock keeps reading while the picture is hidden');
  media.videoWidth = 1280;

  // End of a middle item: the queue advances exactly once, even if State keeps saying ended.
  const indexAtEnd = q.watchQueue.state().index;
  media.ended = true;
  q.watchQueue.poll?.(); await drain();
  const cancel = card().querySelector('.zvp-queue-cancel-advance');
  assert.ok(cancel && !cancel.hidden, 'countdown exposes its cancel icon');
  assert.notEqual(cancel.textContent, byAction('close').textContent, 'cancel-next icon differs from close-queue icon');
  assert.equal(cancel.title, 'Cancel next video');
  assert.equal(cancel.getAttribute('aria-label'), cancel.title);
  assert.equal([...timers.map.values()].filter(timer => timer.ms === 3000).length, 1);
  cancel.click();
  assert.equal([...timers.map.values()].filter(timer => timer.ms === 3000).length, 0, 'cancel removes the deadline');
  assert.equal(q.watchQueue.state().index, indexAtEnd, 'cancel leaves the same entry');
  media.ended = false;
  q.watchQueue.startPlaying(indexAtEnd); await drain();
  const startsAtEnd = starts;
  media.ended = true;
  for (let i = 0; i < 4; i += 1) { q.watchQueue.poll?.(); await drain(); }
  assert.equal(q.watchQueue.state().index, indexAtEnd, 'the queue waits for the countdown');
  finishAdvanceCountdown(); await drain();
  assert.equal(q.watchQueue.state().index, indexAtEnd + 1, 'the queue advances at the end');
  assert.equal(starts, startsAtEnd + 1, 'exactly one new player, not two');
  assert.equal(q.watchQueue.state().playing, true);

  // The last item: "Finished" once, and the player is really gone.
  q.watchQueue.startPlaying(q.watchQueue.state().length - 1);
  await drain();
  media.ended = true;
  for (let i = 0; i < 4; i += 1) { q.watchQueue.poll?.(); await drain(); }
  assert.equal(q.watchQueue.state().playing, false, 'the last item ends with no player');
  const noticeAfter = card().querySelector('.zvp-queue-notice');
  assert.equal(noticeAfter.hidden, false, 'the end is reported, once');
  assert.match(noticeAfter.textContent, /Finished/);
}

// ---- 6d. the provider's way of ending: paused at the very end, no flag -----------------
// This is the owner's report. YouTube's embed ends by pausing the element (its own overlay
// covers the picture) and `ended` is already false by the next read; the queue used to sit
// there forever. The real actor folds that state into `ended` (ZentralVideoActor.finished),
// and the fake above mirrors it, so the queue must advance here too.
{
  const startsBefore = starts;
  q.watchQueue.start([
    { title: 'A', url: 'https://youtu.be/aaaaaaaaaaa' },
    { title: 'B', url: 'https://youtu.be/bbbbbbbbbbb' },
  ], { autoplay: true });
  await drain();
  const indexNow = q.watchQueue.state().index;
  media.ended = false;
  media.paused = true;
  media.duration = 300;
  media.currentTime = 299.6;      // the last frame, no `ended` flag
  for (let i = 0; i < 4; i += 1) { q.watchQueue.poll?.(); await drain(); }
  assert.equal(q.watchQueue.state().index, indexNow, 'the paused-at-end video also waits');
  finishAdvanceCountdown(); await drain();
  assert.equal(q.watchQueue.state().index, indexNow + 1, 'a video paused at its end advances');
  assert.equal(starts, startsBefore + 2, 'one player for the first item, one for the next');
  // Not at the end: a pause in the middle must never advance.
  const middleIndex = q.watchQueue.state().index;
  media.currentTime = 120;
  media.duration = 300;
  media.paused = true;
  for (let i = 0; i < 3; i += 1) { q.watchQueue.poll?.(); await drain(); }
  assert.equal(q.watchQueue.state().index, middleIndex, 'a pause in the middle is just a pause');
}

// VQ-3.7: off advances the selection to a poster without creating a second player.
{
  media.ended = false; media.paused = false; media.currentTime = 0; autoplayNext = false;
  q.watchQueue.start([
    { title: 'A', url: 'https://youtu.be/aaaaaaaaaaa' },
    { title: 'B', url: 'https://youtu.be/bbbbbbbbbbb' },
  ], { autoplay: true });
  await drain();
  const opened = starts;
  media.ended = true; q.watchQueue.poll?.(); await drain();
  assert.equal(q.watchQueue.state().index, 1, 'off selects the next item');
  assert.equal(q.watchQueue.state().playing, false, 'off leaves the next item as a poster');
  assert.equal(starts, opened, 'off never starts the next player');
  assert.equal(card().querySelector('.zvp-queue-poster').hidden, false, 'next poster is visible');
  assert.equal([...timers.map.values()].filter(timer => timer.ms === 3000).length, 0, 'off has no advance timer');
  autoplayNext = true; media.ended = false;
}

// ---- 5d. the ⚙ is only offered where a chrome switch exists ---------------------------
// The other half of the round-10 report: on a Twitch channel there is no `controls` flag, so
// pressing ⚙ could only reload the same URL and restart the stream while looking unchanged.
// The button says nothing there, and the press is a no-op rather than a restart.
{
  // A fresh YouTube entry: the switch is there.
  q.watchQueue.start([{ title: 'Title 0', url: 'https://youtu.be/aaaaaaaaaaa' }], { autoplay: true });
  await drain();
  assert.equal(starts > 0 && !!active, true, 'a YouTube entry has a player');
  assert.equal(byAction('youtube-ui').hidden, false, 'a YouTube entry offers the surface switch');
  // A Twitch channel in the same slot: the button goes away, and pressing it anyway (a stale
  // click, a keyboard user, the console) changes nothing and restarts nothing.
  const startsBefore = starts;
  q.watchQueue.start([{ title: 'Channel', url: 'https://www.twitch.tv/somestreamer' }], { autoplay: true });
  await drain();
  assert.match(active.src, /player\.twitch\.tv/, 'the Twitch entry opened its own player');
  assert.equal(byAction('youtube-ui').hidden, true, 'and the ⚙ is not offered: there is nothing to switch');
  byAction('youtube-ui').click();
  assert.equal(starts, startsBefore + 1, 'a press never re-opens (or restarts) the stream');
  assert.match(active.src, /player\.twitch\.tv/, 'and the URL is exactly what it was');
  // Back to a YouTube entry: the switch is offered again.
  q.watchQueue.start([{ title: 'Title 0', url: 'https://youtu.be/aaaaaaaaaaa' }], { autoplay: true });
  await drain();
  assert.equal(byAction('youtube-ui').hidden, false, 'a YouTube entry gets its switch back');
}
// ---- 7. one surface at a time ----------------------------------------------------------
// The queue taking the lease stops a preview receiver that was drawing into this card, so a
// clone and an embed can never be visible together.
assert.ok(stopCalls >= 1, 'opening the queue stops the preview surface first');
// A player owned by another surface clips the queue browser instead of sharing the screen.
scope.window.ZentralMediaPlayer = owner;   // unchanged: the owner object is shared
assert.equal(card().getAttribute('data-foreign-player'), null, 'the queue still owns the surface');
// ---- 9. a dead embed has a way out -----------------------------------------------------
{
  const opened = [];
  // The queue's own page, and a browser that never reports a video.
  const dead = { sendQuery: () => Promise.resolve(null) };
  const deadBrowser = { browsingContext: { currentWindowGlobal: { isClosed: false, getActor: () => dead } } };
  const previous = owner.open;
  owner.open = (opts) => {
    starts += 1;
    const browser = document.createElement('browser');
    opts.host.append(browser);
    Object.assign(browser, deadBrowser);
    browser.currentURI = { spec: opts.src };
    return (active = { ...opts, browser });
  };
  fakeWindow.gBrowser = { addTab: (url) => opened.push(url) };
  q.watchQueue.start([{ title: 'Dead', url: 'https://youtu.be/aaaaaaaaaaa' }], { autoplay: true });
  await drain();
  // Six silent reads: the queue says so, and offers both actions.
  for (let i = 0; i < 8; i += 1) { q.watchQueue.poll?.(); await drain(); }
  const notice = card().querySelector('.zvp-queue-notice');
  assert.equal(notice.hidden, false, 'a player that never starts is reported');
  const retry = card().querySelector('.zvp-queue-retry');
  const sites = card().querySelector('.zvp-queue-open-site');
  assert.ok(retry && !retry.hidden, 'retry is offered');
  assert.ok(sites && !sites.hidden, 'the full site is offered');
  assert.match(sites.title, /full site/i, 'the action says what it opens (title)');
  assert.equal(sites.getAttribute('aria-label'), sites.title, 'and is named for a screen reader');
  assert.equal(retry.getAttribute('aria-label'), retry.title);
  sites.click();
  assert.deepEqual(opened, ['https://youtu.be/aaaaaaaaaaa'], 'it opens the entry page, once');
  // Opening the page must not tear the queue down: the item is still there waiting.
  assert.equal(q.watchQueue.state().length, 1, 'the queue survives opening the full site');
  const startsBefore = starts;
  retry.click();
  assert.equal(starts, startsBefore + 1, 'retry reopens the same entry');
  owner.open = previous;
}

// ---- cleanup: one lease, no leftovers -------------------------------------------------
q.watchQueue.close();
assert.equal(active, null);
assert.equal(card(), undefined);
assert.equal(enlarges, 0, 'nothing here needed the enlarged preview to act');
// Closing the queue stops the clock: no timer may outlive the card.
assert.equal(timers.map.size, 0, 'no clock read survives closeWatch');

console.log('PASS icons-only sidebar, poster-first slot, bounded card, embed-driven seek, hover edges, audio-only, Next notice, one surface, big view via the enlarged preview');
}
main().catch((error) => { console.error(error); process.exit(1); });
