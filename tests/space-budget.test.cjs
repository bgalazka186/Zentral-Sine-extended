'use strict';
// The planner behind "compact only when space is tight": smallest number of compact widgets that fits, deterministic,
// hysteresis that cannot flip at a threshold, and an arbiter that installs nothing until a widget is on "auto".
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const src = fs.readFileSync(path.join(__dirname, '../loader/ZentralSpaceBudget.js'), 'utf8');
let passed = 0;
const test = (name, fn) => { fn(); passed += 1; console.log('ok -', name); };

function load(extra = {}) {
  const timers = [];
  const listeners = {};
  const observers = [];
  const win = {
    document: null, setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout: () => {},
    addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); }, removeEventListener: (type, fn) => { listeners[type] = (listeners[type] || []).filter(f => f !== fn); },
    ResizeObserver: class { constructor(cb) { this.cb = cb; this.nodes = new Set(); observers.push(this); } observe(n) { this.nodes.add(n); } unobserve(n) { this.nodes.delete(n); } disconnect() { this.nodes.clear(); this.gone = true; } },
    ...extra,
  };
  win.window = win;
  vm.runInNewContext(src, win);
  return { win, space: win.__zentralSpace, timers, listeners, observers };
}
const { space } = load();
const item = (id, normal, compact, mode = 'auto', rank = 0, group = null) => ({ id, normal, compact, mode, rank, group });
const ids = (set) => [...set].sort().join(',');

test('plenty of room: nothing is compact', () => {
  const plan = space.solve({ items: [item('a', 50, 20), item('b', 50, 20)], poolPx: 400 });
  assert.equal(ids(plan.compact), '');
  assert.equal(plan.fits, true);
});
test('the widget that saves the most goes first, and only as many as the room needs', () => {
  const items = [item('small', 40, 30), item('big', 60, 20), item('mid', 50, 25)];   // savings 10, 40, 25
  assert.equal(ids(space.solve({ items, poolPx: 150 + 24 - 30 }).compact), 'big', 'one is enough');   // total 150, budget 120
  assert.equal(ids(space.solve({ items, poolPx: 150 + 24 - 60 }).compact), 'big,mid');
  assert.equal(ids(space.solve({ items, poolPx: 24 }).compact), 'big,mid,small', 'everything, when nothing is enough');
  assert.equal(space.solve({ items, poolPx: 24 }).fits, false);
});
test('a tie is broken by the fixed rank, then the id: the same space always gives the same answer', () => {
  const items = [item('z', 50, 20, 'auto', 2), item('y', 50, 20, 'auto', 1), item('x', 50, 20, 'auto', 1)];
  assert.equal(ids(space.solve({ items, poolPx: 24 + 130 }).compact), 'x');   // 150 -> 120 needs one
  assert.equal(ids(space.solve({ items: [...items].reverse(), poolPx: 24 + 130 }).compact), 'x', 'input order does not matter');
});
test('"always" is compact whatever the room, "off" is normal whatever the room', () => {
  const plan = space.solve({ items: [item('a', 50, 20, 'always'), item('b', 50, 20, 'off'), item('c', 50, 20, 'auto')], poolPx: 24 + 100 });
  assert.equal(ids(plan.compact), 'c', 'only the auto one can change; always/off are the owner\'s');
  assert.equal(plan.total, 20 + 50 + 20);
});
test('it compacts the smallest number: checked against every subset', () => {
  let seed = 7;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  for (let round = 0; round < 300; round++) {
    const n = 2 + rnd(4);
    const items = Array.from({ length: n }, (_, i) => item('i' + i, 30 + rnd(40), 10 + rnd(20), 'auto', rnd(5)));
    const total = items.reduce((s, x) => s + x.normal, 0);
    const pool = 24 + rnd(total + 20);
    const got = space.solve({ items, poolPx: pool });
    let best = Infinity;
    for (let mask = 0; mask < (1 << n); mask++) {
      let sum = 0, count = 0;
      items.forEach((x, i) => { const c = (mask >> i) & 1; sum += c ? x.compact : x.normal; count += c; });
      if (sum <= pool - 24) best = Math.min(best, count);
    }
    if (best === Infinity) assert.equal(got.compact.size, n, 'infeasible: all compact');
    else assert.equal(got.compact.size, best, `round ${round}: minimal number`);
  }
});
test('a group cap compacts the group before anything is hidden, and leaves the others alone', () => {
  const items = [item('boost', 50, 31, 'auto', 2), item('clock', 52, 20, 'auto', 3, 'tray'), item('date', 48, 16, 'auto', 0, 'tray')];
  const groups = { tray: { overheadPx: () => 10, limit: (raw) => Math.floor(raw * 0.45) } };
  // 250px: everything fits the pool (160 <= 226), but the tray may only use 45% of the 200px left after Boost (90 < 110)
  const plan = space.solve({ items, poolPx: 250, groups });
  assert.equal(plan.compact.has('boost'), false, 'the pool did not need Boost');
  assert.equal(ids(plan.compact), 'date', 'the tray cap compacted one tray card (the rank breaks the tie), no more');
  assert.equal(space.solve({ items, poolPx: 400, groups }).compact.size, 0, 'with room the cap does not bite');
});
test('hysteresis: compact at the budget, expand only when it is not needed even 12px lower', () => {
  const items = [item('a', 60, 20), item('b', 60, 20)];   // total 120 -> budget needed 120
  const at = (pool, before) => ids(space.plan({ items, poolPx: pool }, before).compact);
  assert.equal(at(24 + 119, []), 'a', 'one short of normal: compact one');
  assert.equal(at(24 + 120, ['a']), 'a', 'exactly enough, but inside the band: it stays compact');
  assert.equal(at(24 + 131, ['a']), 'a', 'still inside the band');
  assert.equal(at(24 + 132, ['a']), '', 'out of the band: it expands');
  assert.equal(at(24 + 125, []), '', 'a widget that is normal never compacts inside the band');
});
test('hysteresis: a one-pixel jitter around any threshold never adds and then removes (no flip-flop)', () => {
  const items = [item('a', 60, 20), item('b', 50, 25), item('c', 45, 30)];
  for (let pool = 24; pool < 24 + 175; pool++) {
    let state = new Set();
    for (let i = 0; i < 3; i++) state = space.plan({ items, poolPx: pool }, state).compact;   // settle first
    const settled = state;
    let added = false, removed = false;
    for (const jitter of [0, 1, 0, -1, 0, 1, -1, 0, -1, 1]) {
      const next = space.plan({ items, poolPx: pool + jitter }, state).compact;
      if ([...next].some(id => !state.has(id))) added = true;
      if ([...state].some(id => !next.has(id))) removed = true;
      state = next;
    }
    assert.ok(!(added && removed), `pool ${pool}: added and removed under jitter (${ids(settled)} -> ${ids(state)})`);
    assert.ok(!removed, `pool ${pool}: a settled state never expands on a 1px change`);
  }
});

// ---- the arbiter ----------------------------------------------------------------------------------------------------
function dom({ spacer = 100, overflow = false } = {}) {
  const rect = (h) => ({ height: h, left: 0, right: 150, top: 0, bottom: h });
  const spacerNode = { getBoundingClientRect: () => rect(spacer), isConnected: true };
  const host = { hidden: false, getBoundingClientRect: () => rect(500), querySelectorAll: () => [], scrollHeight: overflow ? 600 : 500, clientHeight: 500, isConnected: true };
  return {
    host, spacerNode,
    document: {
      getElementById: (id) => (id === 'tabbrowser-tabs' ? host : null),
      querySelectorAll: (sel) => (spacer > 0 && sel === '.zen-workspace-empty-space' ? [spacerNode] : []),
    },
  };
}
function part(id, overrides = {}) {
  const log = [];
  return Object.assign({ id, rank: 0, group: null, present: () => true, mode: () => 'auto', sizes: () => ({ normal: 60, compact: 20, own: 60 }), apply: (flag) => log.push(flag), log }, overrides);
}
test('nothing is installed while no widget is on "auto", and a mode change installs and removes it', () => {
  const env = load({ document: dom().document });
  let mode = 'off';
  const p = part('boost', { mode: () => mode });
  env.space.register(p);
  env.timers.shift().fn();
  assert.equal(env.observers.length, 0, 'no observer');
  assert.equal((env.listeners['zen-workspace-switched'] || []).length, 0, 'no workspace listener');
  mode = 'auto';
  env.space.request();
  env.timers.shift().fn();
  assert.equal(env.observers.length, 1, 'one ResizeObserver');
  assert.equal(env.observers[0].nodes.size, 2, 'on the spacer and the tabs host');
  assert.equal(env.listeners['zen-workspace-switched'].length, 1);
  mode = 'off';
  env.space.request();
  env.timers.shift().fn();
  assert.equal(env.observers[0].gone, true, 'removed again');
  assert.equal(env.listeners['zen-workspace-switched'].length, 0);
});
test('a run measures once, compacts what the room needs, writes only what changed, and is idempotent', () => {
  const env = load({ document: dom({ spacer: 10 }).document });
  const a = part('a', { rank: 0 }), b = part('b', { rank: 1 });
  env.space.register(a); env.space.register(b);
  env.timers.shift().fn();
  // pool = 10 + 60 + 60 = 130, budget 106, total 120 -> one must be compact
  assert.deepEqual([a.log, b.log], [[true], []], 'the first by rank, because the savings tie');
  env.space.request(); env.timers.shift().fn();
  assert.deepEqual([a.log, b.log], [[true], []], 'running again changes nothing');
});
test('the number is invariant to the mode it just chose: no flip-flop when the widgets change height', () => {
  const heights = { a: 60, b: 60 };
  let spacer = 10;
  const mk = (id) => part(id, { rank: id === 'a' ? 0 : 1, sizes: () => ({ normal: 60, compact: 20, own: heights[id] }), apply(flag) { heights[id] = flag ? 20 : 60; spacer += flag ? 40 : -40; } });
  const env = load();
  const a = mk('a'), b = mk('b');
  env.win.document = { getElementById: () => ({ hidden: false, getBoundingClientRect: () => ({ height: 500, left: 0, right: 150 }) }), querySelectorAll: () => [{ getBoundingClientRect: () => ({ height: spacer, left: 0, right: 150 }), isConnected: true }] };
  env.space.register(a); env.space.register(b);
  const states = [];
  for (let i = 0; i < 6; i++) { env.space.request(); env.timers.shift().fn(); states.push(`${heights.a}/${heights.b}`); }
  assert.equal(new Set(states.slice(1)).size, 1, `settled: ${states.join(' ')}`);
});
test('an unmeasurable layout changes nothing, and unregistering releases what it compacted', () => {
  const env = load({ document: { getElementById: () => null, querySelectorAll: () => [] } });
  const p = part('a');
  env.space.register(p); env.timers.shift().fn();
  assert.deepEqual(p.log, []);
  const env2 = load({ document: dom({ spacer: 0, overflow: true }).document });
  const q = part('q');
  env2.space.register(q); env2.timers.shift().fn();
  assert.deepEqual(q.log, [true], 'tabs overflowing means nothing is free: compact');
  env2.space.unregister('q');
  assert.deepEqual(q.log, [true, false], 'released');
});
test('a change that never settles is paused by the breaker, not looped at full speed', () => {
  const env = load({ document: dom({ spacer: 0, overflow: true }).document });
  let call = 0;
  const p = part('a', { sizes: () => (call++ % 2 === 0 ? { normal: 60, compact: 20, own: 60 } : { normal: 10, compact: 9, own: 200 }) });
  env.space.register(p);
  const waits = [];
  const realNow = Date.now;
  Date.now = () => 1000;
  try {
    for (let i = 0; i < 14; i++) {
      const t = env.timers.shift();
      waits.push(t.ms);
      t.fn();
      env.space.request();
    }
  } finally { Date.now = realNow; }
  assert.ok(p.log.length > 8, 'it did flip every run, so the breaker had something to catch');
  assert.ok(waits.slice(0, 5).every(ms => ms === 80), 'at first runs are the normal 80ms apart');
  assert.ok(waits.slice(-3).every(ms => ms >= 2000), `later runs wait out the breaker window: ${waits.join(',')}`);
});
console.log(`space-budget (${passed} passed)`);
