'use strict';
// VQ-10.4 fake process-tree data; not a Gecko process measurement.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');
const root = process.env.VQ104_ROOT || path.resolve(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'tools/console/video-stress.js'), 'utf8');
const code = src.slice(src.indexOf('(async () => {')).replace('const PROCESS_SAMPLE_MS = 1000;', 'const PROCESS_SAMPLE_MS = 2;')
  .replace('const scenarios = parserScenarios();', "const scenarios = [{name:'example',run:async api=>{await api.wait(20);return {state:'pass'};}}];");
async function run(available = true, invalid = false) {
  let reads = 0, gc = 0; const output = [], copies = [];
  const context = { window: {}, console: { log: x => output.push(String(x)) }, Date, Promise, setTimeout, clearTimeout,
    performance: { now: () => reads * 100 }, Cu: { forceGC: () => gc++ },
    Cc: { '@mozilla.org/widget/clipboardhelper;1': { getService: () => ({ copyString: x => copies.push(x) }) } }, Ci: { nsIClipboardHelper: {} }, __pasteLog: {restore() {}} };
  if (available) context.ChromeUtils = { requestProcInfo: async () => { reads++; return { pid: 1, type: 'parent', memory: 100 + reads, cpuTime: reads * 100000000, children: [{ pid: invalid === 'churn' ? reads + 10 : 2, type: 'web', memory: invalid === true ? null : 200 + reads, cpuTime: invalid === true ? null : reads * 50000000 }] }; } };
  await vm.runInNewContext(code, context); return { reads, gc, report: copies[0], output };
}
(async () => {
  const x = await run();
  assert.equal(x.reads, 12, 'baseline, during and after use four reads each for three CPU deltas');
  assert.equal(x.gc, 4, 'GC is forced before every after sample');
  assert.match(x.report, /baseline-total-process-count 2/); assert.match(x.report, /during-example-web-process-count 1/);
  assert.match(x.report, /after-total-rss-bytes 322/); assert.match(x.report, /baseline-total-cpu-percent 150/);
  assert.match(x.report, /during-example-parent-cpu-time-ns/);
  const invalid = await run(true, true); assert.doesNotMatch(invalid.report, /baseline-total-rss-bytes/, 'missing memory is not zero');
  assert.doesNotMatch(invalid.report, /baseline-total-cpu-percent/, 'missing CPU is not zero');
  const churn = await run(true, 'churn'); assert.doesNotMatch(churn.report, /baseline-total-cpu-percent/, 'process churn cannot fabricate a CPU delta');
  const unavailable = await run(false); assert.match(unavailable.report, /process-sensor-unavailable/); assert.match(unavailable.report, /PASS example/, 'missing sensor does not fail scenario');
  console.log('VQ-10.4: process tree median, deltas, GC and missing-sensor behavior passed (fake only)');
})().catch(e => { console.error(e); process.exitCode = 1; });
