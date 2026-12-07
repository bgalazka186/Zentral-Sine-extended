'use strict';
// AUD-10: force the real owner through its failed-atomic-move fallback.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = process.env.AUD10_ROOT || path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'loader/ZentralMediaPlayer.js'), 'utf8');
const logs = [], win = {}; let live = 0, high = 0, loaded;
const host = { isConnected: true, append(b) { b.isConnected = true; b.parentNode = this; high = Math.max(high, ++live); } };
const target = { ...host, moveBefore() { throw Error('move denied'); } };
const ctx = { window: win, console: { warn: (...a) => logs.push(a) },
  document: { createXULElement() { return { setAttribute() {}, loadURI(uri) { loaded = uri; },
    addEventListener() {}, removeEventListener() {}, remove() { live--; this.isConnected = false; } }; } } };
vm.runInNewContext(source, ctx);
const owner = win.ZentralMediaPlayer, services = { io: { newURI: s => s }, scriptSecurityManager: { createNullPrincipal: () => ({}) } };
const opts = { host, owner: 'queue', title: 'VOD', src: 'https://player.twitch.tv/?video=v123&parent=player.twitch.tv&autoplay=true' };
const old = owner.open(opts, services); owner.preserveAcrossMoves(old.browser); owner.checkpoint(old, 37, false);
const next = owner.open({ ...opts, host: target, owner: 'notes' }, services);
assert.notEqual(next.browser, old.browser, 'failed atomic move rebuilds the browser');
assert.equal(live, 1, 'old lease is released before rebuilding');
assert.equal(high, 1, 'fallback never has two live players');
assert.match(loaded, /time=0h0m37s/, 'checkpoint survives fallback');
assert.equal(logs.length, 1, 'atomic move failure is reported once');
assert.match(logs[0][0], /ZentralMediaPlayer.*open: atomic move failed/);
assert.match(logs[0][1].message, /move denied/);
owner.release(next); assert.equal(live, 0, 'new lease still releases');
const blocked = Object.defineProperty({}, 'connectedMoveCallback', { get() { return null; }, set() { throw Error('callback denied'); } });
assert.equal(owner.preserveAcrossMoves(blocked), false, 'failed preparation is refused');
assert.equal(logs.length, 2, 'failed move preparation is reported once');
assert.match(logs[1][0], /preserveAcrossMoves/);
assert.match(logs[1][1].message, /callback denied/);
console.log('AUD-10: failed player transfer reports and rebuilds at checkpoint (fake only)');
