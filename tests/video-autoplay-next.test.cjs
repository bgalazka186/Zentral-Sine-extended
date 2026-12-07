'use strict';
// VQ-3.7: real end-of-item scheduler, fake clock/player; no Gecko claims.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');
const { functionBlock } = require('./helpers/source-blocks.cjs');
const root = process.env.VQ37_ROOT || path.resolve(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'additional/video/ZentralVideoPreview.uc.js'), 'utf8');
const names = ['queueAdvanceDelaySeconds', 'queueAdvanceRemaining', 'queueAdvanceCancel', 'queueAutoplayNext', 'queueAdvanceSchedule'];
const timers = new Map(), calls = []; let on = false, seq = 0;
const ctx = { queueAdvanceTimer: null, queueAdvanceDeadline: 0, queueAdvanceTarget: null, watchItems: [{}, {}], watchIndex: 0,
  watchBrowser: {}, watchCard: {}, disposed: false, Date,
  Services: { prefs: { getIntPref: () => 3, getBoolPref: (_key, fallback) => on ?? fallback } },
  setTimeout(fn, delay) { let id = ++seq; timers.set(id, { fn, delay }); return id; }, clearTimeout(id) { timers.delete(id); },
  watchControls() {}, playWatch(...args) { calls.push(['poster', ...args]); return true; }, queueAdvanceChain(i) { calls.push(['play', i]); } };
const api = vm.runInNewContext(names.map(n => functionBlock(src, n).text).join('\n') + '\n({queueAdvanceSchedule,queueAdvanceCancel})', ctx);
assert.equal(api.queueAdvanceSchedule(1), true);
assert.deepEqual(calls, [['poster', 1, false]], 'disabled autoplay presents the next item as a poster');
assert.equal(timers.size, 0, 'poster does not schedule playback');
on = true;
assert.equal(api.queueAdvanceSchedule(1), true);
assert.equal(timers.size, 1, 'enabled autoplay retains one countdown');
const [id, timer] = [...timers][0]; timers.delete(id); timer.fn();
assert.deepEqual(calls, [['poster', 1, false], ['play', 1]], 'countdown uses the existing failure chain');
api.queueAdvanceSchedule(1); on = false;
const [lateId, late] = [...timers][0]; timers.delete(lateId); late.fn();
assert.deepEqual(calls, [['poster', 1, false], ['play', 1], ['poster', 1, false]], 'switching off during countdown cannot autoplay');
const pref = JSON.parse(fs.readFileSync(path.join(root, 'additional/video/settings.json'), 'utf8'));
assert.match(JSON.stringify(pref), /queue_autoplay_next/, 'the switch is exposed in settings');
console.log('VQ-3.7: disabled poster and enabled countdown passed (fake only)');
