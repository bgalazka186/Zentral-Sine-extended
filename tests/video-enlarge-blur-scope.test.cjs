'use strict';
/* BIG-1 / audit 2.2: captured blur bubbles through the window listener path, but only window
 * deactivation should cancel an in-progress preview resize. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../additional/video/controllers/ZentralVideoEnlarge.js'), 'utf8');

const listenersAt = source.indexOf('for (const type of [\n            "pointerup"');
const listenersEnd = source.indexOf('listen(\n            window,\n            "keydown"', listenersAt);
assert.ok(listenersAt >= 0 && listenersEnd > listenersAt, 'preview gesture listeners are located');
const listeners = source.slice(listenersAt, listenersEnd);
assert.match(listeners, /"pointerup",[\s\S]*"pointercancel",[\s\S]*"lostpointercapture"/,
  'normal pointer endings still finish the gesture');
assert.doesNotMatch(listeners.slice(0, listeners.indexOf('const onWindowBlur')), /"blur"/,
  'blur is not passed directly to the generic capture handler');
assert.match(listeners, /const onWindowBlur = \(event\) => \{\s*if \(event\.target !== window\) return;\s*finish\(event\);\s*\};/,
  'descendant blur cannot cancel a gesture');
assert.match(listeners, /listen\(window, "blur", onWindowBlur, true\)/,
  'window blur remains captured through a guarded cleanup-owned listener');
console.log('video-enlarge-blur-scope (1 passed)');
