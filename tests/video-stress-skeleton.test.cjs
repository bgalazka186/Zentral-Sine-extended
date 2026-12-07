'use strict';
// VQ-10.1: execute the real stress skeleton with fake window, clocks and scenarios.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');
const root = process.env.VQ101_ROOT || path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'tools/console/video-stress.js'), 'utf8');
assert.match(source, /zentral-clipboard-prelude:start/, 'clipboard prelude is inlined');
assert.match(source, /__zentralStressAbort/, 'abort instruction is present');
const start = source.indexOf('(async () => {');
assert.ok(start >= 0, 'one executable async IIFE');
const code = source.slice(start);
assert.match(code, /const scenarios = parserScenarios\(\);/, 'the only default scenarios are the parser checks');
function world(scenarios, hardStop = 50) {
  const printed = [], order = [];
  const sandbox = { window: {}, console: { log: (...a) => printed.push(a.join(' ')) },
    setTimeout, clearTimeout, Date, Error, Promise, __pasteLog: { finish() {}, restore() {} }, __order: order };
  const rewritten = code.replace('const scenarios = parserScenarios();', `const scenarios = ${scenarios};`)
    .replace('const HARD_STOP_MS = 15 * 60 * 1000;', `const HARD_STOP_MS = ${hardStop};`)
    .replace('const ABORT_CHECK_MS = 250;', 'const ABORT_CHECK_MS = 5;')
    .replace('const CLEANUP_LIMIT_MS = 2000;', 'const CLEANUP_LIMIT_MS = 10;');
  return { sandbox, printed, order, run: () => vm.runInNewContext(rewritten, sandbox) };
}
(async () => {
  const normal = world(`[{ name: 'fails', run: async api => { api.cleanup(() => __order.push('first')); api.cleanup(() => __order.push('second')); const error = new TypeError('private text'); error.stressReason = 'injected'; throw error; } }, { name: 'after', run: async () => ({ state: 'pass' }) }, { name: 'explicit', run: async () => ({ state: 'fail' }) }]`);
  await normal.run();
  assert.deepEqual(normal.order, ['second', 'first'], 'cleanup runs LIFO after a scenario throws');
  assert.ok(normal.printed.some(x => /FAIL.*TypeError.*injected/.test(x)), 'scenario failure reports class and message');
  assert.ok(normal.printed.some(x => /PASS.*after/.test(x)), 'a throwing scenario does not stop the next');
  assert.ok(normal.printed.some(x => /FAIL.*explicit/.test(x)), 'an explicit failure is not reported as a pass');
  assert.ok(normal.printed.every(x => !x.includes('private text')), 'arbitrary exception text is not leaked');
  assert.equal(normal.sandbox.window.__zentralStressRunning, false, 'normal completion releases guard');
  const hard = world(`[{ name: 'hung', run: async api => { api.cleanup(() => __order.push('clean')); await new Promise(() => {}); } }]`, 25);
  const running = hard.run();
  const second = await hard.run();
  assert.match(String(second), /already running/i, 'a second run is refused');
  await running;
  assert.deepEqual(hard.order, ['clean'], 'watchdog cleans up even a hung scenario');
  assert.equal(hard.sandbox.window.__zentralStressRunning, false, 'watchdog releases guard');
  const abort = world(`[{ name: 'waiting', run: async api => { api.cleanup(() => __order.push('aborted')); await api.wait(1000); } }]`, 500);
  const aborted = abort.run(); abort.sandbox.window.__zentralStressAbort = true; await aborted;
  assert.deepEqual(abort.order, ['aborted'], 'abort interrupts waits and cleans up');
  assert.equal(abort.sandbox.window.__zentralStressRunning, false, 'abort releases guard');
  const late = world(`[{ name: 'late', run: async api => { await new Promise(r => setTimeout(r, 40)); try { api.cleanup(() => __order.push('leaked')); } catch (_) { __order.push('rejected'); } } }]`, 20);
  await late.run(); await new Promise(r => setTimeout(r, 50));
  assert.deepEqual(late.order, ['rejected'], 'late scenarios cannot register cleanup after hard stop');
  const hungCleanup = world(`[{ name: 'cleanup', run: async api => { api.cleanup(() => __order.push('older')); api.cleanup(() => new Promise(() => {})); return { state: 'pass' }; } }]`, 100);
  const deadline = new Promise((_, reject) => setTimeout(() => reject(Error('hung cleanup blocked completion')), 100));
  await Promise.race([hungCleanup.run(), deadline]);
  assert.deepEqual(hungCleanup.order, ['older'], 'a hanging cleanup cannot stop earlier cleanups');
  assert.equal(hungCleanup.sandbox.window.__zentralStressRunning, false, 'a hanging cleanup cannot trap the guard');
  console.log('VQ-10.1: stress runner guard, failure isolation, abort and hard-stop cleanup passed (fake only)');
})().catch(e => { console.error(e); process.exitCode = 1; });
