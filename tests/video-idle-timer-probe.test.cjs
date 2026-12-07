'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, 'console/video-idle-timer-probe.js'), 'utf8');
let finish, stats = { discoveryTimerTicks: 3, visibilityTimerTicks: 0, captionTimerTicks: 0, paintWakeups: 4 };
const lines = [];
const context = { window: { ZentralVideoPreview: { diagnostics: () => ({ active: false, sources: 0, performance: { ...stats } }) } },
  setTimeout(fn, ms) { assert.equal(ms, 60000); finish = fn; }, console: { log: line => lines.push(line) } };
assert.match(vm.runInNewContext(source, context), /60 seconds/);
stats = { discoveryTimerTicks: 15, visibilityTimerTicks: 0, captionTimerTicks: 0, paintWakeups: 4 };
finish();
assert.match(lines[0], /discovery=12/);
assert.match(lines[0], /visibility=0/);
assert.match(lines[0], /caption=0/);
assert.match(lines[0], /paintWakeups=0/);
assert.match(lines[0], /health=not separately measured/);
console.log('AUD-08 live-probe counter reporting passed (fake only)');
