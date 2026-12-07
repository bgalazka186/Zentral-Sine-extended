'use strict';
/* AUD-13 (audit 2026-12-07): A FAKE THAT CAN DESTROY THE PLAYER.
 *
 * Every green run until now said nothing about the owner's core complaint ("the video dies when I leave the Big
 * view"), because the fakes in the suite had no `moveBefore` at all: the atomic branch was never executed, and the
 * fallback insertion looked correct. `tests/fake-vs-real.test.cjs` only stops a fake from being LOOSER than the real
 * element; it never asked whether the fake modelled the one fact that matters here.
 *
 * This helper is the opposite direction: it models exactly two Gecko facts, and nothing else.
 *
 *   1. A non-atomic move (`appendChild`, `insertBefore`, `append`, `replaceChildren`, `after`) of a subtree that
 *      CONTAINS a `<browser>` destroys that browser's browsing context -- the fake sets `destroyed = true` on every
 *      such descendant. `moveBefore()` (atomic, same document) preserves it.
 *   2. Removing/moving an element that is showing a popover closes it (the HTML popover rule). A fake popover model
 *      tracks `:popover-open` and closes on ANY removal, atomic or not -- `moveBefore` does not keep a popover open
 *      either, which is why the audit's AUD-02 order fix (adopt first, promote second) is right on both paths.
 *
 * FAKE-SUBSET: this fake models the `<browser>` browsing-context lifetime and the popover close-on-remove rule only.
 * It does not model the parent `browser` element: no frames, no `messageManager`, no `contentWindow`, no document
 * loading, no CSS, no `visibility` inheritance, no layout. A test that needs any of those must not use this helper --
 * it would be green about a program that does not exist. The real surfaces it stands in for:
 * `additional/video/ZentralVideoPreview.uc.js` (`#zentral-video-big-host`, the card, the `.zvp-queue-browser` stage)
 * and `additional/video/controllers/ZentralVideoEnlarge.js` (`#zentral-video-preview-root`, the preview box).
 *
 * The real `<browser>` element has no JS surface of its own that these tests touch beyond the lifetime rule above, so
 * "subset" here means "fewer facts, each one certain": the two rules are documented at
 * https://html.spec.whatwg.org/multipage/popover.html (close on removal) and the XUL `moveBefore` contract
 * (`connectedMoveCallback` on the moved element, see `ZentralMediaPlayer.preserveAcrossMoves`).
 */
const assert = require('node:assert/strict');

let uid = 0;

/**
 * A minimal element. `tag` decides the two facts: `browser` is destructible, everything else is a plain container.
 * Every element exposes `destroyedBrowsers` (true once a non-atomic move destroyed a browser inside it) and
 * `movedAtomically` (how many moves went through `moveBefore`), plus `calls` -- the names of the insertion methods
 * used on it, in order, which is what a failure message should print.
 */
function makeElement(tag = 'div', id = '') {
  const el = {
    id: id || tag + '-' + (++uid),
    tag,
    children: [],
    parentNode: null,
    isConnected: true,
    calls: [],
    movedAtomically: 0,
    destroyedBrowsers: false,
    destroyed: false, // only meaningful for tag === 'browser'
    attrs: new Map(),
    popoverOpen: false,
    style: { cssText: '', setProperty() {}, getPropertyValue: () => '' },

    get nextSibling() {
      const siblings = el.parentNode ? el.parentNode.children : null;
      return siblings ? siblings[siblings.indexOf(el) + 1] || null : null;
    },
    contains(node) {
      for (let x = node; x; x = x.parentNode) if (x === el) return true;
      return false;
    },
    querySelector(selector) {
      const want = selector === '.zvp-queue-browser' ? 'browser' : null;
      if (!want) return null;
      const walk = (n) => {
        for (const child of n.children) {
          if (child.tag === want) return child;
          const found = walk(child);
          if (found) return found;
        }
        return null;
      };
      return walk(el);
    },
    setAttribute(name, value) { el.attrs.set(name, String(value)); },
    getAttribute(name) { return el.attrs.has(name) ? el.attrs.get(name) : null; },
    hasAttribute(name) { return el.attrs.has(name); },
    removeAttribute(name) { el.attrs.delete(name); },
    toggleAttribute(name, on) {
      if (on) el.attrs.set(name, '');
      else el.attrs.delete(name);
      return !!on;
    },
    matches(selector) {
      if (selector === ':popover-open') return el.popoverOpen;
      return false;
    },
    showPopover() {
      if (el.attrs.get('popover') !== 'manual' && el.attrs.get('popover') !== 'auto') {
        throw new Error('showPopover() on an element that is not a popover: ' + el.id);
      }
      el.popoverOpen = true;
      el.calls.push('showPopover');
    },
    hidePopover() {
      el.popoverOpen = false;
      el.calls.push('hidePopover');
    },
    remove() {
      if (el.parentNode) {
        el.parentNode.detach(el);
        el.parentNode.changed(el);
      }
      el.parentNode = null;
      return el;
    },
    focus() {},
  };

  const holdsBrowser = (node) => node.tag === 'browser' || node.children.some(holdsBrowser);
  const killBrowsers = (node) => {
    if (node.tag === 'browser') { node.destroyed = true; return; }
    for (const child of node.children) killBrowsers(child);
  };

  // Rule 2: any removal closes an open popover -- on the moved element and on every popover inside it, because the
  // whole subtree is disconnected. `moveBefore` does not keep a popover open either (the AUD-02 order rule).
  const closePopovers = (node) => {
    if (node.popoverOpen) { node.popoverOpen = false; node.calls.push('closed-by-removal'); }
    for (const child of node.children) closePopovers(child);
  };
  el.changed = (moved) => closePopovers(moved);

  el.detach = (child) => {
    if (child.parentNode) child.parentNode.children = child.parentNode.children.filter((c) => c !== child);
    child.parentNode = null;
  };

  const place = (child, before, name) => {
    el.calls.push(name);
    if (child.parentNode) child.parentNode.detach(child);
    const at = before ? el.children.indexOf(before) : -1;
    if (at < 0) el.children.push(child);
    else el.children.splice(at, 0, child);
    child.parentNode = el;
  };

  const destructive = (name) => (child, before = null) => {
    place(child, before, name);
    if (holdsBrowser(child)) { killBrowsers(child); el.destroyedBrowsers = true; child.destroyedBrowsers = true; }
    el.changed(child);
    return child;
  };
  el.appendChild = destructive('appendChild');
  el.append = destructive('append');
  el.insertBefore = destructive('insertBefore');
  el.replaceChildren = function replaceChildren(...nodes) {
    for (const child of el.children.slice()) el.detach(child);
    for (const node of nodes) destructive('replaceChildren')(node, null);
  };
  el.after = (...nodes) => {
    const parent = el.parentNode;
    if (!parent) throw new Error('after() on a detached element');
    for (const node of nodes) parent.insertBefore(node, el.nextSibling);
  };
  el.moveBefore = (child, before = null) => {
    // The atomic move: no destruction, and the moved element's own callback runs (Gecko calls
    // connectedMoveCallback; our code registers it through preserveAcrossMoves).
    place(child, before, 'moveBefore');
    el.movedAtomically += 1;
    // The whole subtree travels, so every node in it counts as moved atomically and every element that registered a
    // callback gets it (Gecko calls it on the moved element and on the stateful descendants that opt in).
    const travelled = (node) => {
      node.movedAtomically = (node.movedAtomically || 0) + 1;
      if (typeof node.connectedMoveCallback === 'function') node.connectedMoveCallback();
      for (const descendant of node.children) travelled(descendant);
    };
    travelled(child);
    el.changed(child);
    return child;
  };
  return el;
}

/**
 * The model a test starts from: `#navigator-toolbox > card > stage > browser`, plus the big-view host next to it.
 * `atomic:false` removes `moveBefore` from the two containers the code moves into, which is the fallback path.
 * `destroyOnPlainMove:false` gives a fake where only the popover rule exists (for a test about the top layer alone).
 */
function world({ atomic = true, destroyOnPlainMove = true } = {}) {
  const html = makeElement('html', 'html');
  const sidebar = makeElement('div', 'navigator-toolbox');
  const card = makeElement('div', 'zvp-queue-card');
  const stage = makeElement('div', 'zvp-queue-stage');
  const browser = makeElement('browser', 'zvp-queue-browser');
  const host = makeElement('div', 'zentral-video-big-host');

  html.appendChild(sidebar);
  sidebar.appendChild(card);
  card.appendChild(stage);
  stage.appendChild(browser);
  html.appendChild(host);
  // Setup moves must not count as proofs.
  for (const node of [html, sidebar, card, stage, browser, host]) {
    node.calls.length = 0;
    node.destroyedBrowsers = false;
    if (node.tag === 'browser') node.destroyed = false;
  }

  if (!destroyOnPlainMove) {
    const noop = (child) => child;
    for (const node of [html, sidebar, card, stage, host]) {
      node.appendChild = (c) => { node.calls.push('appendChild'); node.detach(c); node.children.push(c); c.parentNode = node; return c; };
      node.insertBefore = (c, b) => { node.calls.push('insertBefore'); node.detach(c); const at = b ? node.children.indexOf(b) : -1; if (at < 0) node.children.push(c); else node.children.splice(at, 0, c); c.parentNode = node; return c; };
      void noop;
    }
  }
  if (!atomic) {
    for (const node of [html, sidebar, card, stage, host]) delete node.moveBefore;
  }
  return { html, sidebar, card, stage, browser, host };
}

module.exports = { makeElement, world };

// ---- self-check: the helper itself must be honest about its two rules ------------------------------------------
if (require.main === module) {
  const w = world();
  w.host.insertBefore(w.card, null);
  assert.equal(w.browser.destroyed, true, 'a plain insertion into another parent destroys the browser inside the card');
  assert.equal(w.host.destroyedBrowsers, true);

  const a = world();
  a.host.moveBefore(a.card, null);
  assert.equal(a.browser.destroyed, false, 'moveBefore preserves the browsing context');

  const p = world();
  p.card.setAttribute('popover', 'manual');
  p.card.showPopover();
  assert.equal(p.card.matches(':popover-open'), true);
  p.host.appendChild(p.card);
  assert.equal(p.card.matches(':popover-open'), false, 'an open popover is closed by any removal -- the AUD-02 rule');

  const q = world({ atomic: false });
  assert.equal(typeof q.host.moveBefore, 'undefined', 'atomic:false really removes moveBefore');
  console.log('ok - fake-browser-subtree models both rules (destroy on plain move, popover closes on removal)');
}
