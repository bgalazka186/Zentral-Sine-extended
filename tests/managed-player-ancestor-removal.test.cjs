'use strict';
// AUD-05: fake-only observer delivery semantics, not a performance measurement.
// Observing only the browser's parent misses removal of a more distant ancestor:
// no callback fires there, so checking browser.isConnected in that callback cannot help.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const rootPath = process.env.AUD05_ROOT || path.join(__dirname, '..');
const source = fs.readFileSync(path.join(rootPath, 'loader/ZentralMediaPlayer.js'), 'utf8');
const start = source.indexOf('  let observedChain = [];');
const end = source.indexOf('  function release(lease) {', start);
assert.ok(start >= 0 && end > start, 'real observer implementation found');
const watched = new Set(); let callback, registrations = 0, releases = 0;
class FakeObserver {
  constructor(fn) { callback = fn; }
  observe(node) { watched.add(node); registrations++; }
  disconnect() { watched.clear(); }
}
const root = { parentNode: null, connected: true };
const ancestor = { parentNode: root };
const host = { parentNode: ancestor };
const browser = { parentNode: host, get isConnected() {
  let node = this;
  while (node.parentNode) node = node.parentNode;
  return node === root;
} };
const lease = { browser };
const context = { current: lease, observer: null, MutationObserver: FakeObserver,
  release(value) { assert.equal(value, lease); releases++; context.current = null; } };
const api = vm.runInNewContext(source.slice(start, end) + '\n({ observeHost })', context);
api.observeHost();
assert.ok(watched.has(root), 'the ancestor parent must be observed to receive its removal');
const before = registrations;
if (watched.has(root)) callback([{ target: root, addedNodes: [{}], removedNodes: [] }]);
assert.equal(registrations, before, 'unrelated sibling changes do not re-register the chain');
assert.equal(releases, 0, 'an unrelated change does not release the player');
ancestor.parentNode = null;
// MutationObserver delivers childList on the parent of the removed ancestor, not on host.
if (watched.has(root)) callback([{ target: root, addedNodes: [], removedNodes: [ancestor] }]);
assert.equal(releases, 1, 'removing an ancestor releases the orphaned lease even without a mutation on the host');
console.log('AUD-05: ancestor-removal safety and sibling-change re-registration checked (fake only)');
