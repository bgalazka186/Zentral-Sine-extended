'use strict';
// AUD-10: exercise real top-layer handling with a throwing popover; cleanup
// still happens. This is a fake DOM decision test, not a Gecko paint proof.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { functionBlock } = require('./helpers/source-blocks.cjs');
const root = process.env.AUD10_ROOT || path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'additional/video/ZentralVideoPreview.uc.js'), 'utf8');
const errors = [], attrs = new Map(); let removed = 0, opened = false;
const card = { getAttribute: n => attrs.get(n), setAttribute: (n,v) => attrs.set(n,v),
  hasAttribute: n => attrs.has(n), removeAttribute(n) { removed++; attrs.delete(n); },
  matches: () => opened, showPopover() { throw Error('show failed'); }, hidePopover() { throw Error('hide failed'); } };
const api = vm.runInNewContext(functionBlock(source, 'queueTopLayer').text + '\nqueueTopLayer', {
  watchCard: card, watchFailed(label, error) { errors.push([label, error.message]); },
});
api(true);
assert.deepEqual(errors.map(e => e[1]), ['show failed'], 'show failure is reported');
opened = true;
api(false);
assert.deepEqual(errors.map(e => e[1]), ['show failed', 'hide failed'], 'hide failure is reported');
assert.equal(removed, 1, 'failed hide does not skip attribute cleanup');
assert.equal(attrs.has('popover'), false, 'cleanup leaves no stale popover attribute');
console.log('AUD-10: popover errors reported and cleanup continues (fake only)');
