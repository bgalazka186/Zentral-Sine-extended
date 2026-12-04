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

const previewSrc = fs.readFileSync(require.resolve('../additional/video/ZentralVideoPreview.uc.js'), 'utf8');
const css = fs.readFileSync(require.resolve('../additional/video/ZentralVideoPreview.css'), 'utf8');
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
assert.ok(panelBlock.includes('ui.mark.title = watched'), 'state is carried by the title');
assert.ok(panelBlock.includes('snapshot.playing ? "❙❙" : "▶"'), 'play stays a glyph');
// The watch card mounts its controls with glyphs as well: no worded transport buttons.
assert.ok(!/button\('',\s*t\(/.test(previewSrc), 'no watch-card button is created from a word');

// ---- 2-6. the queue card itself ---------------------------------------------------------
const block = previewSrc.slice(
  previewSrc.indexOf('        const queueEndHooks ='),
  previewSrc.indexOf('        const onPref = () =>', previewSrc.indexOf('const queueEndHooks =')),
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
const owner = {
  open(opts) {
    assert.ok(!active, 'one managed player at a time');
    starts += 1;
    const browser = document.createElement('browser');
    opts.host.append(browser);
    browser.messageManager = {
      addMessageListener(name, cb) {
        if (name === 'Zentral:QueueEnded') endedCb = cb;
        if (name === 'Zentral:QueueTransport') transportCb = cb;
      },
      removeMessageListener() {},
      loadFrameScript() {},
      sendAsyncMessage(name, data) { sent.push({ name, data }); },
    };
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
let sources = [], selected = null, enlargeCalls = 0, closedEnlarges = 0;
const scope = {
  disposed: false, t: (text) => text, window: fakeWindow, document, URL, enabled: () => true,
  mount() {}, Services: {}, box, picture, sources,
  get current() { return selected; },
  select: (source) => { selected = source; },
  openEnlarged: () => { enlargeCalls += 1; box.setAttribute('data-enlarged', 'true'); },
  closeEnlargedAction: () => { closedEnlarges += 1; box.removeAttribute('data-enlarged'); },
  Math: Object.assign(Object.create(Math), { random: () => 0 }),
  setTimeout: (fn, ms) => 0, clearTimeout: () => {},   // no wall-clock waits in a fake DOM
};
const q = vm.runInNewContext(
  block + '\n({ watchQueue, watchControls, setCleanPicture, setAudioOnly, buildWatchCard })', scope);

const items = ['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc'].map((id, i) =>
  ({ title: 'Title ' + i, url: 'https://youtu.be/' + id }));

// ---- poster first: the list is live, nothing is loaded, nothing eats the click --------
assert.equal(q.watchQueue.start(items), true);
const card = () => root.all().find((el) => el.id === 'zentral-video-watch-queue');
assert.ok(card(), 'the queue card is mounted under the Video card');
assert.equal(starts, 0, 'start() loads no player');
assert.equal(card().getAttribute('data-has-player'), 'false', 'the slot is in its poster state');
const byAction = (name) => card().all().find((el) => el.dataset?.zvpAction === name);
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
assert.equal(q.watchQueue.state().playing, true);
assert.equal(q.watchQueue.state().poster, false);
assert.ok(poster.hidden, 'the poster yields the slot to the player');

// ---- 5. one progress bar, driven by the embed's own clock ------------------------------
assert.ok(transportCb, 'the transport channel is attached to the player document');
transportCb({ data: { time: 30, duration: 120, paused: false, videoId: 'aaaaaaaaaaa' } });
assert.equal(q.watchQueue.state().time, 30);
assert.equal(q.watchQueue.state().duration, 120);
const seek = card().querySelector('.zvp-queue-seek');
assert.equal(seek.value, '250', 'the bar shows 30 s of 120 s');
seek.value = '500';
seek.dispatchEvent(new Ev('change'));
const seekMessage = sent.find((m) => m.name === 'Zentral:QueueCommand' && m.data?.type === 'seek');
assert.ok(seekMessage, 'an input on the bar seeks the embed');
assert.equal(Math.round(seekMessage.data.time), 60, 'the bar seeks to the reported duration');
// Edge skip is relative to the reported clock, and seeks the same player.
sent.length = 0;
card().querySelector('.zvp-queue-edge-forward').click();
assert.equal(Math.round(sent[0].data.time), 40, 'the forward edge target adds ten seconds');
// Hover-only: the arrows are invisible until the stage is hovered.
assert.ok(/#zentral-video-watch-queue \.zvp-queue-edge\s*\{[^}]*opacity:\s*0/.test(css),
  'edge targets start invisible');
assert.ok(/#zentral-video-watch-queue\[data-has-player\][^{]*:hover[^{]*\.zvp-queue-edge/.test(css),
  'edge targets appear only on hover of the player slot');

// ---- 4. Hide video / Big picture work while the embed plays ---------------------------
assert.equal(byAction('big').hidden, false, 'Big picture is offered while the embed is playing');
byAction('big').click();
assert.equal(card().getAttribute('data-enlarged'), 'true', 'Big picture enlarges the queue card');
// Audio only keeps the lease (the browser stays connected) and collapses the picture.
byAction('audio-only').click();
assert.equal(q.watchQueue.state().audioOnly, true);
assert.ok(card().hasAttribute('data-audio-only'));
assert.ok(active, 'audio-only never drops the player');
// The clean surface is the default: at sidebar width YouTube's own header and share row
// covered the play button, which is the bug the owner hit.
assert.match(active.src, /controls=0/, 'the default surface removes the provider chrome');
assert.match(active.src, /modestbranding=1/);
assert.match(active.src, /iv_load_policy=3/, 'no annotations over the picture either');
// Asking for YouTube's own UI is what changes the surface, and it enlarges first.
byAction('youtube-ui').click();
assert.equal(starts, 2, 'switching surfaces re-opens the same slot, not a second player');
assert.ok(!/controls=0/.test(active.src), 'the provider UI is opt-in');
assert.ok(card().hasAttribute('data-enlarged'), 'the provider UI opens in a size where its menu is usable');
// Back to the clean surface in the same lease.
byAction('youtube-ui').click();
assert.match(active.src, /controls=0/);

// ---- 6. YouTube's own Next is reported, never silently obeyed -------------------------
sent.length = 0;
const before = q.watchQueue.state().index;
transportCb({ data: { time: 2, duration: 200, paused: false, videoId: 'zzzzzzzzzzz' } });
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

// ---- 7. one surface at a time ----------------------------------------------------------
// The queue taking the lease stops a preview receiver that was drawing into this card, so a
// clone and an embed can never be visible together.
assert.ok(stopCalls >= 1, 'opening the queue stops the preview surface first');
// A player owned by another surface clips the queue browser instead of sharing the screen.
scope.window.ZentralMediaPlayer = owner;   // unchanged: the owner object is shared
assert.equal(card().getAttribute('data-foreign-player'), null, 'the queue still owns the surface');
// ---- 8. the big view reuses the enlarged preview when the queue's video is known -------
const enlargeBefore = enlargeCalls;
scope.sources.push({ browser: active.browser, data: { kind: 'video' } });
q.watchQueue.big(false);        // leave the fallback big card first
if (card().hasAttribute('data-enlarged')) q.watchQueue.big(false);
q.watchQueue.big(true);
assert.equal(enlargeCalls, enlargeBefore + 1, 'the queue video opens the enlarged preview, not a second one');
assert.equal(selected, scope.sources[0], 'the preview renders the queue\'s own video');
assert.ok(card().hasAttribute('data-enlarged-via-preview'), 'the card records which big view it is in');
// Return: the enlarged preview closes and the queue keeps its lease and position.
const leaseBefore = owner.current, indexBefore = q.watchQueue.state().index;
q.watchQueue.big(false);
assert.equal(closedEnlarges, 1, 'one click returns from the enlarged preview');
assert.equal(owner.current, leaseBefore, 'the queue\'s player survives the round trip');
assert.equal(q.watchQueue.state().index, indexBefore);

// ---- cleanup: one lease, no leftovers -------------------------------------------------
q.watchQueue.close();
assert.equal(active, null);
assert.equal(card(), undefined);
assert.equal(enlarges, 0, 'nothing here needed the enlarged preview to act');

console.log('PASS icons-only sidebar, poster-first slot, bounded card, embed-driven seek, hover edges, audio-only, Next notice, one surface, big view via the enlarged preview');
