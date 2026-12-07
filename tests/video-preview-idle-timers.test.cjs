'use strict';
// AUD-08: fake timer contract for the actual preview timer functions.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = process.env.AUD08_ROOT || path.join(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'additional/video/ZentralVideoPreview.uc.js'), 'utf8');
const a = src.indexOf('        function visibilityTimerTick() {');
const b = src.indexOf('        const CAPTURE_RATES =', a);
assert.ok(a >= 0 && b > a);
const timers = new Map(); let next = 0;
const ctx = { metrics: { visibilityTimerTicks: 0, captionTimerTicks: 0 }, current: null, sourceTimersReady: true, scanTimer: -1, sourceVisibilityTimer: null, captionTimer: null,
  visibilityPolicyApplies: () => true, enabled: () => true, featureOn: () => true,
  CAPTIONS_PREF: 'captions', Services: { prefs: { getBoolPref: () => true } },
  window: { ZentralModuleLoader: { has: () => true } }, videoHidden: false, compactPaused: false,
  visibilityIntervalMs: () => 1500, captionIntervalMs: () => 750,
  guardLiveSourceVisibility() {}, refreshCaption() {},
  setInterval(fn, delay) { const id = ++next; timers.set(id, { fn, delay }); return id; },
  clearInterval(id) { timers.delete(id); } };
const setAt = src.indexOf('        function setCurrentVideoSource(value) {');
const setEnd = src.indexOf('        // OW-113:', setAt);
assert.ok(setAt >= 0 && setEnd > setAt, 'source transitions own timer rearming');
const api = vm.runInNewContext(src.slice(a, b) + src.slice(setAt, setEnd) + '\n({ restartVisibilityTimer, restartCaptionTimer, setCurrentVideoSource })', ctx);
api.restartVisibilityTimer(); api.restartCaptionTimer();
assert.equal(timers.size, 0, 'no source: visibility and caption timers must not wake');
api.setCurrentVideoSource({ data: { kind: 'video' } });
assert.equal(timers.size, 2, 'a source re-arms visibility and captions under current policy');
for (const timer of timers.values()) timer.fn();
assert.equal(ctx.metrics.visibilityTimerTicks, 1, 'visibility wake-up is counted');
assert.equal(ctx.metrics.captionTimerTicks, 1, 'caption wake-up is counted');
const activeIds = [...timers.keys()];
api.setCurrentVideoSource({ data: { kind: 'video' } });
assert.deepEqual([...timers.keys()], activeIds, 'switching between sources does not churn timers');
api.setCurrentVideoSource(null);
assert.equal(timers.size, 0, 'losing the source disarms both');
ctx.scanTimer = null;
api.setCurrentVideoSource({ data: { kind: 'video' } });
assert.equal(timers.size, 0, 'source selection cannot restart a stopped preview');
const setters = [...src.matchAll(/set current\(value\)\s*\{([\s\S]*?)\}/g)];
assert.equal(setters.length, 8, 'all eight controller source setters are accounted for');
for (const setter of setters) assert.match(setter[1], /setCurrentVideoSource\(value\)/, 'controller source changes use the timer owner');
console.log('AUD-08: source-dependent timer lifetimes passed (fake only)');
