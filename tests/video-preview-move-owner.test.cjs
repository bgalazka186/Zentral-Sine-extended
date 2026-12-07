'use strict';
// AUD-16: fake-only control flow. Real Gecko browsing-context survival needs the live probe.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const rootPath = path.join(__dirname, '..');
const rendering = fs.readFileSync(path.join(rootPath, 'additional/video/controllers/ZentralVideoRendering.js'), 'utf8');
const enlarge = fs.readFileSync(path.join(rootPath, 'additional/video/controllers/ZentralVideoEnlarge.js'), 'utf8');
const created = rendering.indexOf('const browser = document.createXULElement("browser");');
const appended = rendering.indexOf('deps.picture.appendChild(browser);', created);
assert.ok(created >= 0 && appended > created, 'receiver creation and insertion found');
assert.match(rendering.slice(created, appended), /ZentralMediaPlayer\?\.preserveAcrossMoves\?\.\(browser\)/,
  'receiver is prepared using the shared helper before insertion');
const start = enlarge.indexOf('        const root = document.documentElement;');
const end = enlarge.indexOf('        // Controls contain no browser', start);
assert.ok(start >= 0 && end > start, 'atomic open section found');
const section = enlarge.slice(start, end);
function fake({ version = 149, throws = false, helper = true, helperThrows = false } = {}) {
  const events = [], receiver = { destroyed: false }, sibling = {};
  const sidebar = { isConnected: true, moveBefore(box) { events.push('return'); box.parentNode = sidebar; } };
  const box = { parentNode: sidebar, nextSibling: sibling, querySelectorAll: () => [receiver] };
  sibling.parentNode = sidebar;
  const root = { moveBefore(node) {
    events.push('move');
    if (throws) throw Error('cannot move');
    if (!receiver.connectedMoveCallback) receiver.destroyed = true;
    node.parentNode = root;
  } };
  const context = { box, document: { documentElement: root }, Services: { appinfo: { platformVersion: String(version) } },
    window: { ZentralMediaPlayer: helper ? { preserveAcrossMoves(b) { events.push('prepare'); if (helperThrows) throw Error('prepare failed'); b.connectedMoveCallback = () => {}; return true; } } : null },
    console: { warn() { events.push('warn'); } } };
  const run = vm.runInNewContext('(function(){ let home = null;\n' + section + '\nreturn home; })', context);
  return { box, sidebar, root, receiver, events, home: run() };
}
{
  const t = fake();
  assert.deepEqual(t.events, ['prepare', 'move'], 'callback is installed before atomic move');
  assert.equal(t.box.parentNode, t.root, 'preview leaves sidebar');
  assert.equal(t.receiver.destroyed, false, 'fake receiver survives the move');
  assert.equal(t.home.parent, t.sidebar, 'the original anchor is saved for return');
}
for (const options of [{ version: 148 }, { throws: true }, { helper: false }, { helperThrows: true }]) {
  const t = fake(options);
  assert.equal(t.box.parentNode, t.sidebar, 'failure retains the preview in the sidebar');
  assert.equal(t.receiver.destroyed, false, 'failure never falls back to destructive insertion');
  assert.equal(t.events.filter(e => e === 'warn').length, 1, 'unavailable atomic move is reported once');
}
const closeStart = enlarge.indexOf('      function close() {');
const closeEnd = enlarge.indexOf('      function open() {', closeStart);
const close = enlarge.slice(closeStart, closeEnd);
assert.match(close, /place\.parent\.moveBefore\(\s*box/, 'return uses moveBefore');
assert.doesNotMatch(close, /(?:appendChild|insertBefore|append)\(\s*box\b/, 'return never inserts the live preview non-atomically');
console.log('AUD-16: fake receiver ownership and both move directions checked');
