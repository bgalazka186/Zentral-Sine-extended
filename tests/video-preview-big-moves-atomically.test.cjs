'use strict';
/* AUD-16: the preview's own Big picture (controllers/ZentralVideoEnlarge.js open()) only takes the atomic move when EVERY
 * <browser> in the box already has connectedMoveCallback. The queue's browsers get it from ZentralMediaPlayer.preserveAcrossMoves();
 * the preview's receiver browser (created in controllers/ZentralVideoRendering.js) never does. So `atomic` is false and the box
 * stays inside the sidebar's subtree -- the original "big picture is invisible when the sidebar hides" path.
 * Rule held here: something must give the receiver the callback BEFORE `atomic` is computed.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const enlarge = fs.readFileSync(path.join(root, 'additional/video/controllers/ZentralVideoEnlarge.js'), 'utf8');
const rendering = fs.readFileSync(path.join(root, 'additional/video/controllers/ZentralVideoRendering.js'), 'utf8');
const at = enlarge.indexOf('const atomic =');
assert.ok(at > 0, 'the atomic gate is still in Enlarge.open()');
const before = enlarge.slice(Math.max(0, at - 1500), at);
const givesCallback = /preserveAcrossMoves|connectedMoveCallback\s*=/.test(before) || /preserveAcrossMoves|connectedMoveCallback\s*=/.test(rendering);
assert.ok(givesCallback,
  'AUD-16: nothing gives the preview receiver <browser> a connectedMoveCallback, so Enlarge.open() never moves it atomically');
console.log('ok - receiver is made movable');
