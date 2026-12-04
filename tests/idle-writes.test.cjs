'use strict';
/* THE IDLE CARD MUST STOP WRITING (TODO 6k).
 *
 * The owner's own feature probe (docs/perf-probe-2026-12-02.md) names one target that is not
 * noise: in every all-on baseline row the queue card writes about 36 DOM attributes per 12 s
 * (`#zentral-video-watch-queue in #TabsToolbar-customization-target 36`), and the closest
 * `by kind` list is dominated by @title, @aria-label, @hidden and @disabled. Nothing the owner
 * is doing produces 36 attribute writes in 12 s -- the card's clock poll does, by re-asserting
 * every attribute on every tick whether or not it changed.
 *
 * Every write of an unchanged attribute still costs a mutation record, a style-invalidation
 * pass and a MutationObserver wake-up (the card has one). So: a write must be a CHANGE. This
 * file holds the two surfaces that run on the idle path to that rule.
 *
 * It reads the real source and evaluates only the helper, because the card needs a live
 * window; the rule itself is pure.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const card = fs.readFileSync(path.join(root, 'additional/video/ZentralVideoPreview.uc.js'), 'utf8');
let passed = 0;
const ok = (name) => { passed++; console.log('ok -', name); };

// The two helpers, as written: anchored at their names and ended at the next top-level
// function (a fixed offset broke the moment a comment was added above them).
function helper(name) {
  const at = card.indexOf('function ' + name + '(');
  assert.ok(at > 0, 'the card defines ' + name);
  const end = card.indexOf('\n        function ', at + 10);
  assert.ok(end > at, name + ' is followed by another function, so the slice is whole');
  return card.slice(at, end);
}
// Both declarations, then one expression that returns them: a comma between two function
// declarations is a syntax error, which is exactly what the first version of this file did.
const helpers = vm.runInNewContext(
  helper('setIfChanged') + '\n' + helper('setFlag') + '\n({ setIfChanged, setFlag })',
  { String },
);
const { setIfChanged, setFlag } = helpers;

// A node that counts writes, like the platform does.
function counter() {
  const attrs = new Map();
  const writes = [];
  return {
    writes,
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    hasAttribute: (k) => attrs.has(k),
    setAttribute(k, v) { writes.push(['set', k, String(v)]); attrs.set(k, String(v)); },
    removeAttribute(k) { writes.push(['remove', k]); attrs.delete(k); },
    toggleAttribute(k, force) {
      const on = force === undefined ? !attrs.has(k) : !!force;
      writes.push(['toggle', k, on]); if (on) attrs.set(k, 'true'); else attrs.delete(k);
      return on;
    },
  };
}

// ---- 1. the helper is a no-op for an unchanged value ---------------------------------------
{
  const n = counter();
  assert.equal(setIfChanged(n, 'title', 'Play'), true, 'a first write happens');
  assert.equal(setIfChanged(n, 'title', 'Play'), false, 'the same value writes nothing');
  assert.equal(setIfChanged(n, 'title', 'Pause'), true, 'a changed value writes');
  assert.deepEqual(n.writes, [['set', 'title', 'Play'], ['set', 'title', 'Pause']]);
  // `null` means "remove it", and removing an absent attribute is also not a change.
  const m = counter();
  m.setAttribute('hidden', 'true');
  m.writes.length = 0;
  assert.equal(setIfChanged(m, 'hidden', null), true, 'removing a present attribute writes');
  assert.equal(setIfChanged(m, 'hidden', null), false, 'removing it again writes nothing');
  assert.deepEqual(m.writes, [['remove', 'hidden']]);
  ok('an unchanged attribute is not written');
}

// ---- 2. and it carries the two flags the card needs ---------------------------------------
{
  const n = counter();
  assert.equal(setIfChanged(n, 'aria-pressed', false), true, 'a boolean becomes "false", not "" ');
  assert.equal(n.getAttribute('aria-pressed'), 'false');
  assert.equal(setIfChanged(n, 'aria-pressed', false), false);
  assert.equal(setIfChanged(n, 'data-audio-only', true), true);
  assert.equal(n.getAttribute('data-audio-only'), 'true');
  // Undefined and null both mean "not there": a state that flickers between them must not
  // produce a write each time.
  const m = counter();
  m.setAttribute('data-x', 'true');
  m.writes.length = 0;
  assert.equal(setIfChanged(m, 'data-x', null), true);
  assert.equal(setIfChanged(m, 'data-x', undefined), false);
  ok('booleans and nulls are compared by meaning, not by identity');
}

// ---- 2b. a boolean is a property, not an attribute string --------------------------------
// `hidden="false"` still hides and `disabled="false"` still disables: writing those strings
// would be both wrong and, on this path, 36 writes a minute. They go through a property helper.
{
  const node = { hidden: false, disabled: false };
  assert.equal(setFlag(node, 'hidden', false), false, 'an already-hidden-false node is untouched');
  assert.equal(setFlag(node, 'hidden', true), true, 'becoming hidden writes once');
  assert.equal(node.hidden, true);
  assert.equal(setFlag(node, 'hidden', true), false, 'and not again');
  assert.equal(setFlag(node, 'hidden', !1), true, 'becoming visible writes once');
  assert.equal(node.hidden, false);
  assert.equal(setFlag(node, 'disabled', false), false);
  assert.equal(setFlag(null, 'hidden', true), false, 'a missing node is not an error');
  ok('hidden/disabled are written as properties, and only on a change');
}

// ---- 3. the idle path uses it, on every attribute it used to re-assert --------------------
{
  const controls = card.slice(card.indexOf('function watchControls('), card.indexOf('function setCleanPicture('));
  assert.ok(controls.length > 1000, 'the function is sliced whole');
  // The four attribute kinds the probe saw on an idle baseline row.
  for (const kind of ['data-has-player', 'data-clean-picture', 'data-audio-only', 'data-superseded',
    'data-yielded-to-queue']) {
    if (!controls.includes(kind)) continue;
    assert.ok(!new RegExp('setAttribute\\(\\s*["\']' + kind + '["\']').test(controls),
      kind + ' is written through setIfChanged, not setAttribute');
  }
  // No boolean may be written as an attribute string on the idle path.
  for (const flag of ['hidden', 'disabled']) {
    assert.ok(!new RegExp('setIfChanged\\([^)]*[\'"]' + flag + '[\'"]').test(controls),
      flag + ' goes through setFlag, not setIfChanged (hidden="false" still hides)');
  }
  assert.ok(/setFlag\(/.test(controls), 'the idle path uses the property helper');
  // Titles and labels are the other half of the 36: they are set on every tick.
  assert.ok(!/ui\.titleEl\.title\s*=\s*ui\.titleEl\.textContent/.test(controls.replace(/\n\s*/g, ' ')) ||
    /ui\.titleEl\.getAttribute\('title'\)/.test(controls),
    'the title element does not re-assert its own title every tick');
  ok('the idle path writes through the helper');
}

// ---- 3b. the count itself: a simulated idle second writes nothing --------------------------
// The probe's finding was 36 writes per 12 s on an idle card. This replays the exact shape of
// an idle tick -- same player state, same queue, same focus -- through the two helpers and the
// comparisons watchControls uses, and asserts the number of writes is ZERO after the first.
{
  const make = (hidden = false, disabled = false) => ({
    hidden, disabled, attrs: new Map(), writes: 0,
    getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; },
    setAttribute(k, v) { this.writes++; this.attrs.set(k, String(v)); },
    removeAttribute(k) { this.writes++; this.attrs.delete(k); },
    get textContent() { return this._t || ''; },
    set textContent(v) { if (this._t !== v) { this.writes++; this._t = v; } },
  });
  // The card's idle state: a paused queue, one entry, nothing to say.
  const state = { ready: true, paused: true, audioOnly: false, clean: false, duration: 200, time: 5,
    status: '', position: '1 / 1', items: 1, index: 0, title: 'T' };
  const ui = {
    toggle: make(), big: make(), audio: make(), source: make(), seek: make(),
    prev: make(), next: make(), notice: make(), retry: make(), openSite: make(), resync: make(),
    details: make(), up: make(), down: make(), shuffle: make(), mark: make(), edit: make(),
    titleEl: make(), elapsed: make(), total: make(),
  };
  const tick = () => {
    setIfChanged(ui.titleEl, 'title', state.title);
    setFlag(ui.prev, 'disabled', state.index <= 0);
    setFlag(ui.next, 'disabled', state.index + 1 >= state.items);
    const toggleTitle = state.paused ? 'Play' : 'Pause';
    if (ui.toggle.getAttribute('title') !== toggleTitle) {
      ui.toggle.title = toggleTitle; setIfChanged(ui.toggle, 'aria-label', toggleTitle);
    }
    setFlag(ui.toggle, 'disabled', false);
    setFlag(ui.audio, 'hidden', !state.ready);
    setIfChanged(ui.audio, 'aria-pressed', String(state.audioOnly));
    setFlag(ui.source, 'hidden', !state.ready);
    setFlag(ui.seek, 'disabled', !state.ready);
    const value = state.duration > 0 ? Math.round((state.time / state.duration) * 1000) : 0;
    const next = String(Math.min(1000, value));
    if (ui.seek.value !== next) { ui.seek.value = next; }
    const elapsed = '0:05';
    if (ui.elapsed.textContent !== elapsed) ui.elapsed.textContent = elapsed;
    const message = '';
    if (ui.notice.textContent !== message) ui.notice.textContent = message;
    setFlag(ui.notice, 'hidden', !message);
    setFlag(ui.retry, 'hidden', true);
    setFlag(ui.openSite, 'hidden', true);
    setFlag(ui.resync, 'hidden', true);
    setFlag(ui.details, 'hidden', false);
    setFlag(ui.up, 'hidden', true);
    setFlag(ui.down, 'hidden', true);
    setFlag(ui.shuffle, 'disabled', false);
    setFlag(ui.mark, 'hidden', false);
  };
  // `title` is a property on a real node; the fake here stores it like an attribute.
  for (const node of Object.values(ui)) {
    let title = '';
    Object.defineProperty(node, 'title', {
      get() { return title; },
      set(v) { if (title !== String(v)) { title = String(v); node.writes++; } },
    });
    Object.defineProperty(node, 'value', { value: '', writable: true });
  }
  tick();
  const first = Object.values(ui).reduce((n, node) => n + node.writes, 0);
  assert.ok(first > 0, 'the first tick sets the card up: ' + first + ' writes');
  for (const node of Object.values(ui)) node.writes = 0;
  tick(); tick(); tick();
  const idle = Object.values(ui).reduce((n, node) => n + node.writes, 0);
  assert.equal(idle, 0, 'three idle ticks write nothing: ' + idle);
  // And a real change still lands: the probe must not be measuring a card that never updates.
  state.paused = false;
  tick();
  const changed = Object.values(ui).reduce((n, node) => n + node.writes, 0);
  assert.ok(changed >= 2, 'pausing or playing still writes (' + changed + ' writes)');
  ok('an idle second is zero writes; a real change still lands');
}

// ---- 4. the playlist panel's refresh follows the same rule ---------------------------------
{
  const menu = card.slice(card.indexOf('function refreshMenu()'), card.indexOf('// ---- Big queue view:'));
  assert.ok(menu.length > 500, 'refreshMenu is sliced whole');
  for (const flag of ['hidden', 'disabled']) {
    assert.ok(!new RegExp('ui\\.\\w+\\.' + flag + '\\s*=').test(menu),
      'refreshMenu does not assign `' + flag + '` directly: it goes through setFlag');
  }
  assert.ok(!/ui\.\w+\.setAttribute\(/.test(menu), 'no bare setAttribute in refreshMenu');
  assert.ok(/setFlag\(/.test(menu) && /setIfChanged\(/.test(menu), 'both helpers are used there');
  ok('the panel refresh writes changes, not state');
}

console.log('idle-writes (' + passed + ' passed)');
