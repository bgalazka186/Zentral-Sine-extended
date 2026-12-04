'use strict';
/* tools/console/big-view-probe.js — one paste that turns "the big window still feels wrong" into
 * numbers the owner can send back (TODO 6j.9).
 *
 * A probe that prints a line is not a test; a probe that cannot tell a working window from a
 * broken one is a liability. This replays healthy and broken shapes and checks the verdict and
 * the `!!` lines move. The probe reads `ZentralVideoPreview.bigViewProbe()`, so the fake here is
 * that one object -- the same shape the module publishes.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'tools', 'console', 'big-view-probe.js'), 'utf8');

const healthy = {
  open: true,
  rect: { x: 100, y: 80, w: 900, h: 560 },
  stage: { x: 104, y: 108, w: 892, h: 486 },
  browser: { x: 104, y: 108, w: 892, h: 486 },
  zoom: 1,
  remembered: { x: 120, y: 90, w: 900, h: 560 },
  defaultRect: { x: 12, y: 300, w: 900, h: 560 },
  remembering: true, moved: true, gesture: false,
  playlist: { host: true, open: false },
  availability: { big: true, audioOnly: false },
  viewport: { w: 1600, h: 1000 },
  keep: { x: 48, y: 40 },
};

// A card with the handles the probe checks for. Sizes are real; the fake doc supplies the rest.
function world(probe, { edges = ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'], moverHeight = 18 } = {}) {
  // REAL geometry: a north/south grip is wide and 8 px tall, a west/east grip is 8 px wide and
  // runs the full height of the frame. Round 9's pastes proved the old fixture (6×6 for all
  // eight) hid the bug that made the probe call a 1368 px side grip "chrome".
  const grips = edges.map((edge) => ({
    dataset: { edge },
    getBoundingClientRect: () => (edge === 'w' || edge === 'e'
      ? { width: 8, height: 592 } : { width: 892, height: 8 }),
  }));
  const card = {
    querySelectorAll: () => grips,
    querySelector: (sel) => (sel === '.zvp-queue-mover'
      ? { getBoundingClientRect: () => ({ width: 700, height: moverHeight }) } : null),
  };
  const printed = [];
  const scope = {
    window: { ZentralVideoPreview: { bigViewProbe: () => probe } },
    document: { getElementById: () => card },
    console: { log: (...args) => printed.push(args.join(' ')) },
  };
  const result = String(vm.runInNewContext(src, scope));
  // The RESULT line summarises; the findings are what it logged. Assertions read both, because
  // a probe whose detail is unassertable is the thing this file exists to prevent.
  return result + '\n' + printed.join('\n');
}

{
  const line = world(healthy);
  assert.match(line, /^RESULT: /, line);
  assert.match(line, /0 problems/, 'the healthy shape has no problems: ' + line);
  assert.match(line, /100,80 900×560/, 'the rect is printed so two pastes can be diffed');
  console.log('ok - a working window reports ok, with its rect and scale');
}

{
  // The round-8 shape: the panel open on a host that is not showing.
  const broken = { ...healthy, playlist: { host: false, open: true } };
  const line = world(broken);
  assert.match(line, /1 problems/);
  assert.match(line, /that is the round-8 crash/, 'the probe names the bug it is looking for');
  console.log('ok - a panel open on a hidden host is a problem, and is named');
}

{
  // Pushed off screen: the window shows a card the owner cannot grab.
  const off = { ...healthy, rect: { x: 1560, y: 980, w: 900, h: 560 } };
  const line = world(off);
  assert.match(line, /1 problems/);
  assert.match(line, /kept on screen: 40×20 px \(needs 48×40\)/);
  console.log('ok - a card pushed into a corner is reported with the numbers, not a shrug');
}

{
  // Missing grips: "the borders are too small to grab" becomes which ones.
  const line = world(healthy, { edges: ['n', 's', 'e'] });
  assert.match(line, /missing 5 edge\(s\): w,nw,ne,sw,se/);
  assert.match(line, /1 problems/);
  console.log('ok - missing edges are listed by name');
}

{
  // Thick chrome: the owner asked for small borders, so a fat one is a finding.
  const thick = {
    ...healthy,
    // a 20 px edge is chrome; the probe reads real rects, so fake a thick one
  };
  const grips = ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'].map((edge) => ({
    dataset: { edge },
    // 20 px across on the two vertical edges; the horizontal ones stay thin and long.
    getBoundingClientRect: () => (edge === 'w' || edge === 'e'
      ? { width: 20, height: 592 } : { width: 892, height: 8 }),
  }));
  const card = {
    querySelectorAll: () => grips,
    querySelector: () => ({ getBoundingClientRect: () => ({ width: 700, height: 18 }) }),
  };
  const printed = [];
  const line = String(vm.runInNewContext(src, {
    window: { ZentralVideoPreview: { bigViewProbe: () => thick } },
    document: { getElementById: () => card },
    console: { log: (...args) => printed.push(args.join(' ')) },
  })) + '\n' + printed.join('\n');
  assert.match(line, /edge\(s\) too thick or too short: e 20 px width · 592 px long ; w 20 px width/);
  console.log('ok - a fat edge is caught, because "small borders" was the ask');
}

{
  // ROUND 9's FALSE POSITIVE, exactly: a 1394×592 window whose two side grips run the full 592 px.
  // Both owner pastes reported `!! edge(s) wider than 14 px: 1368,1368` on a healthy window. A
  // vertical grip's thickness is its WIDTH (8 px), never its length down the frame.
  const line = world({ ...healthy, rect: { x: 441, y: 237, w: 1394, h: 592 },
    stage: { x: 445, y: 265, w: 1386, h: 518 }, browser: { x: 445, y: 265, w: 1386, h: 518 },
    remembered: { x: 441, y: 237, w: 1394, h: 592 }, defaultRect: { x: 100, y: 300, w: 900, h: 560 },
    viewport: { w: 1920, h: 1080 } });
  assert.match(line, /all eight edges present/);
  assert.match(line, /no edge is chrome/, 'a full-height 8 px side grip is normal: ' + line);
  assert.match(line, /0 problems/, 'the owner\'s two pastes were 9 ok, 1 problems: ' + line);
  console.log('ok - a full-height side grip is a grip, not 1368 px of chrome (round 9 paste)');
}

{
  // Corners are 10×10 squares; measuring a corner "across" must not turn it into a finding.
  const card = { querySelectorAll: () => ([
    { dataset: { edge: 'n' }, getBoundingClientRect: () => ({ width: 892, height: 8 }) },
    { dataset: { edge: 's' }, getBoundingClientRect: () => ({ width: 892, height: 8 }) },
    { dataset: { edge: 'e' }, getBoundingClientRect: () => ({ width: 8, height: 592 }) },
    { dataset: { edge: 'w' }, getBoundingClientRect: () => ({ width: 8, height: 592 }) },
    { dataset: { edge: 'nw' }, getBoundingClientRect: () => ({ width: 10, height: 10 }) },
    { dataset: { edge: 'ne' }, getBoundingClientRect: () => ({ width: 10, height: 10 }) },
    { dataset: { edge: 'sw' }, getBoundingClientRect: () => ({ width: 10, height: 10 }) },
    { dataset: { edge: 'se' }, getBoundingClientRect: () => ({ width: 10, height: 10 }) },
  ]), querySelector: () => ({ getBoundingClientRect: () => ({ width: 700, height: 18 }) }) };
  const printed = [];
  const line = String(vm.runInNewContext(src, {
    window: { ZentralVideoPreview: { bigViewProbe: () => healthy } },
    document: { getElementById: () => card },
    console: { log: (...args) => printed.push(args.join(' ')) },
  })) + '\n' + printed.join('\n');
  assert.match(line, /no edge is chrome/, line);
  console.log('ok - a 10×10 corner grip is a corner, not 10 px of chrome');
}

{
  // Audio only: a zero-height stage is by design, not a problem.
  const audio = { ...healthy, stage: { x: 104, y: 108, w: 892, h: 0 }, browser: null,
    availability: { big: false, audioOnly: true } };
  const line = world(audio);
  assert.match(line, /audio only: no picture by design/);
  assert.match(line, /0 problems/);
  console.log('ok - audio only is not reported as a broken window');
}

{
  // Closed is a valid answer: it says what the next open would do instead of failing.
  const closed = { ...healthy, open: false, remembered: null, remembering: false };
  const line = world(closed);
  assert.match(line, /^RESULT: closed/);
  assert.match(line, /next place=12,300 900×560 \(sidebar corner\)/,
    'a closed window says exactly where the next one would open');
  console.log('ok - a closed window says where it would open');
}

// The probe and the module must agree on the SAME shape: the console script is only as honest
// as the object it reads, so the fields it uses are checked against the published one.
{
  const card = fs.readFileSync(path.join(__dirname, '..', 'additional', 'video', 'ZentralVideoPreview.uc.js'), 'utf8');
  const at = card.indexOf('bigViewProbe() {');
  assert.ok(at > 0, 'the module publishes bigViewProbe');
  const body = card.slice(at, card.indexOf('async continueForGame(', at));
  for (const field of ['open', 'rect', 'stage', 'browser', 'zoom', 'remembered', 'defaultRect',
    'remembering', 'moved', 'gesture', 'playlist', 'availability', 'viewport', 'keep']) {
    assert.match(body, new RegExp('\\b' + field + ':'), 'the published probe carries `' + field + '`');
  }
  // Read-only: a probe that writes is a button with extra steps.
  for (const writer of ['setAttribute', 'removeAttribute', 'style.setProperty', 'setIntPref',
    'setStringPref', 'setBoolPref', 'close()', 'openEnlarged']) {
    assert.ok(!body.includes(writer), 'bigViewProbe writes nothing (' + writer + ')');
  }
  console.log('ok - the module publishes every field the paste reads, and writes nothing');
}

{
  const line = world({ error: 'boom' });
  assert.match(line, /probe failed: boom/);
  console.log('ok - a throwing probe is one line, not a stack trace');
}

console.log('big-view-probe-snippet (9 passed)');
