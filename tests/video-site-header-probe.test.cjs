'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const src = fs.readFileSync(path.join(__dirname, 'console/video-site-header-batch.js'), 'utf8');
let observer, finish; const lines = [], sections = [{}, {}];
class FakeObserver {
  constructor(fn) { this.callback = fn; observer = this; this.targets = []; }
  observe(target, options) { this.targets.push({ target, options }); }
  disconnect() { this.closed = true; }
}
const result = vm.runInNewContext(src, { document: { querySelectorAll: () => sections }, MutationObserver: FakeObserver,
  console: { log: x => lines.push(x) }, setTimeout(fn, ms) { assert.equal(ms, 30000); finish = fn; } });
assert.match(result, /30 seconds/);
assert.equal(observer.targets.length, 2);
assert.equal(observer.targets[0].options.subtree, true);
observer.callback([{ type: 'attributes' }, { type: 'attributes' }, { type: 'childList' }]);
observer.callback([{ type: 'attributes' }]);
finish(); assert.equal(observer.closed, true);
assert.match(lines.join('\n'), /deliveries=2/);
assert.match(lines.join('\n'), /attributeRecords=3/);
assert.match(lines.join('\n'), /maxAttributesPerDelivery=2/);
assert.match(lines.join('\n'), /proxy/);
console.log('AUD-07 live probe counts batch sizes and cleans up (fake only)');
