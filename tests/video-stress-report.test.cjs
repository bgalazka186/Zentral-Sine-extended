'use strict';
// VQ-10.2: run the real IIFE in a fake console; no Gecko behavior claimed.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');
const root = process.env.VQ102_ROOT || path.resolve(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'tools/console/video-stress.js'), 'utf8');
const code = src.slice(src.indexOf('(async () => {'));
async function run(scenarios, clipboard = true) {
  const prints = [], copies = [];
  const w = { ZentralRuntime: { version: '1.2.3' }, ZentralVideoPreview: { diagnostics: () => ({ build: 'video-build-1' }) } };
  const services = { appinfo: { version: '42.1', OS: 'Linux' }, wm: { getMostRecentWindow: () => w, getEnumerator: () => { let n = 2; return { hasMoreElements: () => n > 0, getNext: () => { n--; return {}; } }; } } };
  const context = { window: {}, Services: services, console: { log: x => prints.push(String(x)) }, setTimeout, clearTimeout, Date, Promise,
    Cc: clipboard ? { '@mozilla.org/widget/clipboardhelper;1': { getService: () => ({ copyString: text => copies.push(text) }) } } : {}, Ci: { nsIClipboardHelper: {} }, __pasteLog: { restore() {} } };
  await vm.runInNewContext(code.replace('const scenarios = parserScenarios();', `const scenarios = ${scenarios};`), context);
  return { prints, copies };
}
(async () => {
  const simple = await run(`[{name:'one',run:async()=>({state:'pass'})},{name:'two',run:async()=>({state:'skip',reason:'missing-feature'})},{name:'three',run:async()=>({state:'fail',reason:'clock-stalled',severity:2})},{name:'four',run:async()=>({state:'fail',reason:'lease-lost',severity:5})}]`);
  assert.equal(simple.copies.length, 1, 'direct clipboard copies final report exactly once');
  const report = simple.copies[0];
  for (const part of ['1.2.3','video-build-1','42.1','Linux','windows: 2','TOP PROBLEMS','SCENARIOS','MEASUREMENTS','INTERACTIONS','STRESS RESULT: 1 pass, 2 fail, 1 skip, 2 problems','ZSTRESS_JSON ']) assert.ok(report.includes(part), part);
  assert.ok(report.indexOf('lease-lost') < report.indexOf('clock-stalled'), 'highest severity problem first');
  assert.ok(report.indexOf('TOP PROBLEMS') < report.indexOf('SCENARIOS'));
  assert.match(report, /SKIP.*missing-feature/);
  const lines = report.trimEnd().split('\n'); assert.match(lines.at(-2), /^STRESS RESULT:/); const json = JSON.parse(lines.at(-1).slice('ZSTRESS_JSON '.length)); assert.equal(json.fail, 2);
  const values = await run(`[{name:'measure',run:async api=>{api.measurement('rss-bytes',123);api.interaction('no-active-tab');return {state:'pass'};}}]`);
  assert.match(values.copies[0], /rss-bytes 123/); assert.match(values.copies[0], /no-active-tab/);
  const noClipboard = await run('[]', false); assert.ok(noClipboard.prints.some(x => x.includes('STRESS RESULT:')), 'console fallback includes report');
  const many = await run(`Array.from({length: 2500}, (_,i) => ({name:'scenario-'+i,run:async()=>({state:'fail',reason:'reason-code',severity:1})}))`);
  const big = many.copies[0]; assert.ok(Buffer.byteLength(big) <= 120*1024, 'clipboard report has a byte cap'); assert.match(big, /truncated/i); for (const h of ['TOP PROBLEMS', 'SCENARIOS', 'MEASUREMENTS', 'INTERACTIONS']) assert.ok(big.includes(h), 'section retained: ' + h); assert.match(big.trimEnd().split('\n').at(-1), /^ZSTRESS_JSON /);
  const reportChunks = many.prints.filter(x => x.includes('TOP PROBLEMS') || x.includes('scenario-') || x.includes('STRESS RESULT:'));
  assert.ok(reportChunks.every(x => Buffer.byteLength(x) <= 20*1024), 'console chunks are bounded');
  // Replay the actual inlined clipboard wrapper across overlapping pastes.
  const copies = [], base = { log() {}, warn() {}, error() {}, info() {} }, original = base.log;
  const ctx = vm.createContext({ window: {}, console: base, Date, Promise, setTimeout, clearTimeout,
    Cc: { '@mozilla.org/widget/clipboardhelper;1': { getService: () => ({ copyString: x => copies.push(x) }) } }, Ci: { nsIClipboardHelper: {} } });
  const full = src.replace('const scenarios = parserScenarios();', `const scenarios = [{ name: 'wait', run: async api => { await api.wait(30); return { state: 'pass' }; } }];`)
    ;
  const first = vm.runInContext(full, ctx); assert.match(await vm.runInContext(full, ctx), /already running/); await first;
  await new Promise(resolve => setTimeout(resolve, 15));
  assert.equal(base.log, original, 'overlapping paste restores the original console');
  assert.equal(copies.length, 1, 'passive clipboard prelude does not overwrite final report');
  assert.match(require('./helpers/diagnostic-report.cjs').reportOutput(copies[0]), /^ZENTRAL VIDEO STRESS/);
  console.log('VQ-10.2: report, ranking, clipboard, fallback and size limits passed (fake only)');
})().catch(e => { console.error(e); process.exitCode = 1; });
