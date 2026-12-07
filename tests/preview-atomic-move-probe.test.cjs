'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const script = fs.readFileSync(path.join(__dirname, 'console/preview-atomic-move.js'), 'utf8');
function run({ enlarged = true, hidden = false, receiver = true } = {}) {
  const browser = receiver ? { connectedMoveCallback() {} } : null;
  const sidebar = { id: 'sidebar', localName: 'div', parentElement: null, style: { display: hidden ? 'none' : 'block', visibility: 'visible' } };
  const card = { id: 'zentral-video-preview', localName: 'div', parentNode: sidebar, parentElement: sidebar,
    style: { display: 'block', visibility: 'visible' }, hasAttribute: name => name === 'data-enlarged' && enlarged,
    querySelector: selector => selector === 'browser' ? browser : null,
    getBoundingClientRect: () => ({ width: 800, height: 450 }) };
  const lines = [];
  const result = vm.runInNewContext(script, {
    document: { getElementById: () => card }, getComputedStyle: node => node.style,
    console: { log: (...args) => lines.push(args.join(' ')) },
  });
  return String(result) + '\n' + lines.join('\n');
}
const normal = run();
assert.match(normal, /callback=function/);
assert.match(normal, /parent=sidebar/);
assert.match(normal, /visible=true/);
assert.match(normal, /playback=not measured/);
assert.match(run({ hidden: true }), /visible=false/);
assert.match(run({ receiver: false }), /receiver=missing/);
assert.match(run({ enlarged: false }), /enlarged=false/);
console.log('AUD-16 live probe: callback, parent and ancestor visibility reporting passed (fake only)');
