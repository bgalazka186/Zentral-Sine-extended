'use strict';
/* BIG-1 / audit 2.3: queue Big window listeners belong to the feature lifecycle, not to each
 * replaceable card. Capture-phase blur also observes descendant focus changes, which must not
 * terminate a resize. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../additional/video/ZentralVideoPreview.uc.js'), 'utf8');
const mountAt = source.indexOf('function mountQueueBigGrips()');
const mountEnd = source.indexOf('function bindQueueDoubleClick()', mountAt);
assert.ok(mountAt >= 0 && mountEnd > mountAt, 'the grip mount block is located');
const mount = source.slice(mountAt, mountEnd);
assert.match(mount, /if \(!queueBigDragEndInstalled\)/,
  'card replacement cannot install another window listener set');
for (const type of ['pointerup', 'pointercancel']) {
  assert.match(mount, new RegExp(`addEventListener\\('${type}', queueBigDragEnd, true\\)`),
    `${type} ends the drag`);
  assert.match(mount, new RegExp(`removeEventListener\\('${type}', queueBigDragEnd, true\\)`),
    `${type} is removed during teardown`);
}
assert.match(mount, /if \(event\.target !== window\) return;/,
  'descendant blur events do not cancel a drag');
assert.match(mount, /addEventListener\('blur', onWindowBlur, true\)/,
  'the guarded window blur listener is capture-phase');
assert.match(mount, /removeEventListener\('blur', onWindowBlur, true\)/,
  'the exact blur listener and capture mode are removed');
assert.match(mount, /queueBigCleanups\.push\([\s\S]*?\);\s*queueBigDragEndInstalled = true;/,
  'every installed listener disposer is owned by this feature');

const destroyAt = source.indexOf('function destroy()');
const destroyEnd = source.indexOf('// VQ-4.5:', destroyAt);
assert.ok(destroyAt >= 0 && destroyEnd > destroyAt, 'destroy is located');
const destroy = source.slice(destroyAt, destroyEnd);
assert.match(destroy, /queueBigDragEnd\(\);[\s\S]*queueBigCleanups\.splice\(0\)/,
  'destroy ends an active gesture and removes all owned window listeners');
assert.match(destroy, /queueBigDragEndInstalled = false;/,
  'the installation guard resets at teardown');

console.log('queue-big-grip-lifecycle (1 passed)');
