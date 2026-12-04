'use strict';
/* tools/console/video-check.js is the paste the owner runs when a video problem is reported.
 * It replaced four rounds of guesswork, so it must not lie: every check is replayed here
 * against a fake window that can be healthy or broken, and the reply must be honest in both.
 *
 * The fake is deliberately the real shapes: a queue card with a stage, a strip pair, a
 * watchQueue.state() clock that only moves when a press reaches it, and a Window that
 * dispatches keydown exactly like a keyboard does.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'tools', 'console', 'video-check.js'), 'utf8');

const node = (tag, cls = '', attrs = {}) => {
  const el = {
    tag, className: cls, classList: { contains: (name) => cls.split(' ').includes(name) }, attrs: new Map(Object.entries(attrs).map(([k, v]) => [k, String(v)])),
    children: [], listeners: [], parentNode: null, hidden: false, classes: new Set(cls.split(' ').filter(Boolean)),
    setAttribute(k, v) { this.attrs.set(k, String(v)); }, getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; },
    hasAttribute(k) { return this.attrs.has(k); }, removeAttribute(k) { this.attrs.delete(k); },
    toggleAttribute(k, on) { on ? this.attrs.set(k, 'true') : this.attrs.delete(k); return !!on; },
    getBoundingClientRect() { const height = this.height || 0; return { left: 0, top: 0, right: 300, bottom: height, width: 300, height }; },
    append(...kids) { for (const k of kids) { k.parentNode = this; this.children.push(k); } return kids[0]; },
    remove() { this.parentNode = null; },
    addEventListener(type, fn) { this.listeners.push({ type, fn }); }, removeEventListener() {},
    click() { for (const l of this.listeners) if (l.type === 'click') l.fn({ target: this }); },
    dispatchEvent(event) { for (const l of this.listeners) if (l.type === event.type) l.fn(event); return true; },
    querySelectorAll(sel) { return all(this).filter((n) => matches(n, sel)); },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    closest(sel) { let n = this; while (n) { if (matches(n, sel)) return n; n = n.parentNode; } return null; },
    focus() { globalThis.document.activeElement = this; },
    contains(other) { return this === other || all(this).includes(other); },
  };
  return el;
};
const all = (root) => (root?.children || []).flatMap((kid) => [kid, ...all(kid)]);
const matches = (n, selector) => selector.split(',').map((s) => s.trim()).some((part) => {
  // compound: ".zvp-queue-controls button" — the ancestor must match the first half.
  const compound = part.split(/\s+/);
  if (compound.length === 2) {
    const [outer, inner] = compound;
    // A descendant combinator needs a PROPER ancestor: `closest` starts at the node itself,
    // so it must be asked from the parent.
    return matches(n, inner) && !!n.parentNode?.closest?.(outer);
  }
  if (part.startsWith('.')) return part.slice(1).split('.').every((cls) => n.classes.has(cls));
  if (part.startsWith('#')) return n.attrs?.get('id') === part.slice(1);
  return n.tag === part;
});

async function world({ broken = false } = {}) {
  const document = node('document');
globalThis.document = document;
  document.documentElement = node('html');
  document.createElement = (tag) => node(tag);
  // `getElementById` searches the whole tree, as the real document does.
  document.getElementById = (id) => all(document.documentElement).find((n) => n.attrs?.get('id') === id) || null;
  document.querySelectorAll = (sel) => all(document.documentElement).filter((n) => matches(n, sel));
  document.querySelector = (sel) => document.querySelectorAll(sel)[0] || null;
  document.activeElement = null;

  const previewBox = node('div', '', {}); previewBox.attrs.set('id', 'zentral-video-preview');
  const picture = node('div', 'zentral-video-preview-picture');
  const backStrip = node('button', 'zentral-video-preview-skip zentral-video-preview-skip-back');
  const forwardStrip = node('button', 'zentral-video-preview-skip zentral-video-preview-skip-forward');
  picture.append(backStrip, forwardStrip);
  previewBox.append(picture);

  const card = node('section', '', {}); card.attrs.set('id', 'zentral-video-watch-queue'); card.height = 1000 + 46;
  const stage = node('div', 'zvp-queue-stage'); stage.height = 1000; // a big picture, as the owner wants
  const controls = node('div', 'zvp-queue-controls'); controls.height = broken ? 620 : 26; // the report: ~2x
  for (let i = 0; i < 11; i += 1) { const b = node('button'); b.height = broken ? 56 : 26; controls.append(b); }
  const seekRow = node('div', 'zvp-queue-seek-row'); seekRow.height = broken ? 260 : 20;
  if (broken) {
    // The exact old shape: each group carried the block class too, so every rule applied twice.
    const group = node('div', 'zvp-queue-controls'); group.height = 260;
    group.append(node('button'), node('button'));
    card.append(group);
  }
  const edgeBack = node('button', 'zvp-queue-edge zvp-queue-edge-back');
  const edgeForward = node('button', 'zvp-queue-edge zvp-queue-edge-forward');
  stage.append(edgeBack, edgeForward);
  card.append(stage, seekRow, controls);
  document.documentElement.append(previewBox, card);

  const queueState = { playing: true, paused: false, time: 100 };
  const clicks = [];
  const onForward = () => {
    clicks.push('strip');
    if (!broken) queueState.time += 10;
  };
  edgeForward.addEventListener('click', onForward);
  if (!broken) forwardStrip.addEventListener('click', onForward);

  const preview = {
    watchQueue: {
      state: () => ({ ...queueState }),
      seekRelative: (n) => { if (n === 0 && broken) throw new Error('no transport'); queueState.time += n; },
    },
    surface: () => ({ renderer: 'native', enlarged: false, cloneHosts: broken ? 1 : 0, queueBrowser: true, queueCard: true }),
    // Part 2: the actor's own view of the embed, and a seek that must actually land.
    inspectQueueMedia: async () => (broken
      ? { found: false, reason: 'the actor reported no video in the embed' }
      : { found: true, id: 7, readyState: 4, paused: false, time: 95.2, duration: 600, videoWidth: 1280, canClone: true, known: true }),
    probeSeek: async (seconds) => (broken
      ? { ok: false, target: seconds, landed: 97.2, ms: 601, reply: 'actor answered null (validation refused)' }
      : { ok: true, target: seconds, landed: seconds, ms: 120, reply: 'actor answered' }),
  };
  // Space reaches the player only when the card owns it and nothing is being typed.
  const keyTargets = [];
  const window = {
    ZentralVideoPreview: preview,
    addEventListener() {}, removeEventListener() {},
  };
  window.dispatchEvent = (event) => { keyTargets.push(event); if (!broken && !event.defaultPrevented) queueState.paused = !queueState.paused; return true; };

  const scope = { window, document, part: 'setup', console, setTimeout: (fn) => { fn(); return 0; }, Promise, KeyboardEvent: class {
    constructor(type, init = {}) { this.type = type; this.key = init.key; this.code = init.code; this.bubbles = !!init.bubbles; this.cancelable = !!init.cancelable; this.defaultPrevented = false; }
    preventDefault() { this.defaultPrevented = true; }
  }, queueMicrotask };
  scope.dispatchEvent = window.dispatchEvent;
  return { scope, card, queueState, clicks };
}

(async () => {
  // Healthy window: every number must be honest and no problem may be reported.
  {
    const { scope } = await world();
    const reply = await vm.runInNewContext('(async () => {\n' + src + '\n})()', scope);
    assert.match(reply, /RESULT: \d+ ok, 0 problems/, reply);
    assert.match(reply, /46 px of toolbar for a 1000 px picture \(5 %\)/, 'the chrome ratio is measured, not guessed');
    assert.match(reply, /clock 100\.0 s → 110\.0 s/, 'a working strip moves the clock');
    assert.match(reply, /field keeps the key/, 'typing keeps Space');
    console.log('ok - a healthy window reports working transport and a small toolbar');
  }
  // Broken window: double strips, a press that goes nowhere, a clone behind the embed, a
  // runaway toolbar. Every one of those must come back red.
  {
    const { scope, card } = await world({ broken: true });
    // The second pair the owner saw: the sidebar's strips on the picture as well.
    const reply = await vm.runInNewContext('(async () => {\n' + src + '\n})()', scope);
    assert.match(reply, /RESULT: \d+ ok, [1-9]\d* problems/, reply);
    assert.match(reply, /the press never reached the player/, 'a dead strip is called out');
    assert.match(reply, /the chrome is eating the card/, 'the toolbar ratio is called out');
    assert.match(reply, /clone hosts 1/, 'a clone behind the embed is called out');
    assert.ok(card);
    console.log('ok - a broken window reports the dead strip, the tall chrome and the stray clone');
  }
  // Part 2 reads the embed through the actor — the only channel a chrome window has.
  {
    const { scope } = await world();
    scope.part = 'click';
    const reply = await vm.runInNewContext('(async () => {\n' + src + '\n})()', scope);
    assert.match(reply, /embed media: readyState 4, 1280 px wide/, reply);
    assert.match(reply, /seek to 125\.2 s: landed at 125\.2 s in 120 ms \(actor answered\) — the embed moved/, reply);
    console.log('ok - part 2 reports the embed clock and proves a seek lands');
  }
  // A dead embed must be called out, never papered over.
  {
    const { scope } = await world({ broken: true });
    scope.part = 'click';
    const reply = await vm.runInNewContext('(async () => {\n' + src + '\n})()', scope);
    assert.match(reply, /embed not reporting/, reply);
    console.log('ok - part 2 refuses to invent numbers when the embed is not reporting');
  }
  assert.match(src, /part: "setup"[\s\S]*part: "click"/, 'both halves are documented in the snippet');
  assert.ok(!/zen\.workspace/.test(src.replace(/\/\/.*$/gm, '')), 'the snippet writes no preference');
  console.log('video-check-snippet (' + 4 + ' passed)');
})().catch((error) => { console.error(error); process.exit(1); });
