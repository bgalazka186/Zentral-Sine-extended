'use strict';
// Tests the read-only live probe with fake mutation delivery, not real callback cost.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const src = fs.readFileSync(path.join(__dirname, 'console/video-mount-observer-probe.js'), 'utf8');
let observer, finish; const logs = [], sidebar = {};
class Observer {
  constructor(callback) { this.callback = callback; observer = this; }
  observe(target, options) { this.target = target; this.options = options; }
  disconnect() { this.disconnected = true; }
}
let elapsed = 0;
const context = { document: { getElementById: () => sidebar }, MutationObserver: Observer,
  performance: { now: () => elapsed }, console: { log: line => logs.push(line) },
  setTimeout(fn, ms) { assert.equal(ms, 60000); finish = fn; } };
const message = vm.runInNewContext(src, context);
assert.match(message, /60 seconds/);
assert.equal(observer.target, sidebar);
assert.equal(observer.options.childList, true);
assert.equal(observer.options.subtree, true);
observer.callback([{}, {}]); observer.callback([{}]);
elapsed = 60000; finish();
assert.equal(observer.disconnected, true);
assert.match(logs.join('\n'), /callbacks=2/);
assert.match(logs.join('\n'), /records=3/);
assert.match(logs.join('\n'), /proxy/);
console.log('AUD-06: live-probe proxy counts callbacks and disconnects (fake only)');
