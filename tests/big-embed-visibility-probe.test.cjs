'use strict';
/* tools/console/big-embed-visibility.js — the B1 probe (OW-155).
 *
 * The owner's report is a claim about the tree: "it doesn't change itself, it gets hidden by something else above it".
 * A probe that prints the tree is not a test; this one has to be able to NAME the hider. So the fake tree here is built
 * four ways — healthy, an ancestor with `display:none`, an ancestor collapsed to a zero box, and an ancestor that clips
 * the card — and the verdict line must move for each.
 *
 * The probe reads only computed styles and rects, so the fake needs `getComputedStyle`, a parent chain and popovers.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'tools', 'console', 'big-embed-visibility.js'), 'utf8');

// A style bag with the four hiding properties and the two clipping ones.
const style = (over = {}) => ({
  display: 'block', visibility: 'visible', opacity: '1', contentVisibility: 'visible',
  overflow: 'visible', overflowX: 'visible', overflowY: 'visible', position: 'static', zIndex: 'auto', ...over,
});

function node({ id = '', cls = [], rect = { left: 100, top: 80, width: 900, height: 560 }, style: st = style(), children = [] } = {}) {
  const el = {
    id, localName: 'div', nodeName: 'DIV',
    classList: Object.assign(cls.slice(), { length: cls.length }),
    parentElement: null, parentNode: null,
    _style: st, _rect: rect,
    getBoundingClientRect: () => ({ ...el._rect }),
    getAttribute: (name) => (name === 'zen-sidebar-hidden' ? null : null),
    matches: () => false,
    ownerDocument: null,
    children,
  };
  for (const child of children) { child.parentElement = el; child.parentNode = el; }
  return el;
}

function world({ cardParent, sidebarHidden = false } = {}) {
  const card = node({ id: 'zentral-video-watch-queue', cls: ['zvp-big'] });
  const sidebar = node({ id: 'sidebar-box', cls: ['zen-sidebar'], children: [card], style: style({ overflow: 'hidden' }),
    rect: { left: 0, top: 0, width: 320, height: 900 } });
  const wrapper = node({ id: 'zen-main-app-wrapper', children: [sidebar] });
  // The card may have been adopted out of the sidebar, which is exactly the difference B1 is about.
  if (cardParent === 'host') {
    const host = node({ id: 'zentral-video-big-host' });
    host.children.push(card); card.parentNode = host; card.parentElement = host;
    wrapper.children.push(host); host.parentNode = wrapper; host.parentElement = wrapper;
  }
  const html = node({ id: '', children: [wrapper], rect: { left: 0, top: 0, width: 1600, height: 1000 } });
  html.localName = 'html';
  html.getAttribute = (name) => (name === 'zen-compact-mode' ? 'true' : null);
  const body = node({ id: '', children: [wrapper] });
  // `document` is a tiny stand-in: the probe only uses the four members below.
  const document = {
    documentElement: html, body,
    getElementById: (id) => (id === 'zentral-video-watch-queue' ? card : id === 'sidebar-box' ? sidebar : null),
    querySelector: (sel) => (sel === '#sidebar-box' ? sidebar : null),
    querySelectorAll: (sel) => (sel === '[popover], dialog[open], [data-enlarged]' ? [] : []),
  };
  html.ownerDocument = document;
  const win = {
    getComputedStyle: (el) => el._style || style(),
  };
  document.defaultView = win;
  const printed = [];
  const result = String(vm.runInNewContext(src, {
    document, window: win,
    console: { log: (...a) => printed.push(a.join(' ')) },
  }));
  return { result: result + '\n' + printed.join('\n'), card, sidebar, html };
}

test('a card adopted out of the sidebar reports no hider', () => {
  const { result } = world({ cardParent: 'host' });
  assert.match(result, /^RESULT: /, result);
  assert.match(result, /0 problems/, 'the healthy tree has no problems: ' + result);
  assert.match(result, /parent=div#zentral-video-big-host/, 'and prints where the card actually lives');
  assert.match(result, /hider=none/);
});

test('a sidebar with display:none is NAMED as the hider', () => {
  const w = world({ cardParent: 'sidebar' });
  w.sidebar._style = style({ display: 'none' });
  // Re-run with the broken style: the fixture is rebuilt because the style bag is read at probe time.
  const again = world({ cardParent: 'sidebar' });
  again.sidebar._style = style({ display: 'none' });
  const { result } = rerun(again);
  assert.match(result, /HIDDEN BY div#sidebar-box\.zen-sidebar — display:none/, result);
  assert.match(result, /hider=div#sidebar-box\.zen-sidebar/, 'the RESULT line names it too: ' + result);
});

test('an ancestor collapsed to a zero box is a finding even without display:none', () => {
  const w = world({ cardParent: 'sidebar' });
  w.sidebar._rect = { left: 0, top: 0, width: 0, height: 900 };
  const { result } = rerun(w);
  assert.match(result, /COLLAPSED ANCESTOR div#sidebar-box/, result);
});

test('a clipping ancestor only counts when the card is outside the clip box', () => {
  const w = world({ cardParent: 'sidebar' });
  // Card far to the right of a 320 px sidebar: clipped AND outside.
  w.card._rect = { left: 1200, top: 200, width: 600, height: 400 };
  const { result } = rerun(w);
  assert.match(result, /clipped by div#sidebar-box\.zen-sidebar at 0,0 320×900 — the card is OUTSIDE that box/, result);
});

test('a display:contents ancestor with no box is NOT reported as collapsed', () => {
  // The owner's paste of 2026-12-06: `div#zentral-video-big-host 0,0 0×0 · contents/visible/op1/visible << collapsed to
  // zero` -- a healthy card with the host marked as a problem, because `display:contents` has no box by design.
  const w = world({ cardParent: 'host' });
  const host = w.card.parentNode;
  host._style = style({ display: 'contents' });
  host._rect = { left: 0, top: 0, width: 0, height: 0 };
  const { result } = rerun(w);
  assert.match(result, /display:contents — no box by design/, result);
  assert.ok(!/COLLAPSED ANCESTOR/.test(result), 'and it is not called collapsed: ' + result);
  assert.match(result, /0 problems/, result);
});

test('the probe never claims a healthy tree is broken, and never writes anything', () => {
  const { result } = world({ cardParent: 'host' });
  assert.match(result, /no ancestor hides it by display\/visibility\/opacity\/content-visibility/, result);
  // Read-only: nothing in the probe may reach for a setter. The check is on the source, because a probe that mutates is
  // exactly the tool the owner cannot run safely on a live session.
  // Comments are stripped first: the header says "no pref" and "changes nothing", and matching prose is how a read-only
  // assertion ends up testing the documentation instead of the code (the same trap `video-stale-selectors` hit).
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!/\.style\.(setProperty|removeProperty)|setAttribute|removeAttribute|appendChild|Services\.prefs/.test(code),
    'the probe must not write to the page or to prefs');
});

// `rerun` exists so a fixture can be mutated after construction and before the probe reads it: `world` builds the tree
// and runs the probe, and these cases need a broken style in place first. Same source, same scope, one more run.
function rerun(w) {
  const printed = [];
  const result = String(vm.runInNewContext(src, {
    document: w.html.ownerDocument, window: w.html.ownerDocument.defaultView,
    console: { log: (...a) => printed.push(a.join(' ')) },
  }));
  return { result: result + '\n' + printed.join('\n') };
}
function test(name, fn) { fn(); console.log('ok -', name); }
