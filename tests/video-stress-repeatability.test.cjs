'use strict';
// VQ-10.17: repeatable fake runner and incomplete-report contracts.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');
const root = process.env.VQ1017_ROOT || path.resolve(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'tools/console/video-stress.js'), 'utf8');
function code(scenarios, hard = 100) { return src.slice(src.indexOf('(async () => {'))
 .replace('const scenarios = parserScenarios();', `const scenarios = ${scenarios};`)
 .replace('const HARD_STOP_MS = 15 * 60 * 1000;', `const HARD_STOP_MS = ${hard};`)
 .replace('const ABORT_CHECK_MS = 250;', 'const ABORT_CHECK_MS = 2;'); }
async function run(scenarios, hard=100, abort=false) {
 const copies=[], random=[], ctx={window:{},console:{log(){}},Date,Promise,setTimeout,clearTimeout,__random:random,__pasteLog:{restore(){}},
  Cc:{'@mozilla.org/widget/clipboardhelper;1':{getService:()=>({copyString:x=>copies.push(x)})}},Ci:{nsIClipboardHelper:{}}};
 const promise=vm.runInNewContext(code(scenarios,hard),ctx); if(abort) setTimeout(()=>{ctx.window.__zentralStressAbort=true},5);
 await promise; return {report:copies[0],random};
}
(async()=>{
 const scenarios=`[{name:'random',run:async api=>{__random.push(api.random(),api.random(),api.random());return {state:'pass'};}}]`;
 const first=await run(scenarios), second=await run(scenarios);
 assert.deepEqual(first.random,second.random,'seed produces the same sequence on each run'); assert.equal(first.random.length,3);
 assert.match(first.report,/seed: \d+/); assert.match(first.report,/THRESHOLDS/); assert.match(first.report,/idle-cpu-percent 0\.5/); assert.match(first.report,/hidden-advance-seconds 12/);
 assert.doesNotMatch(first.report.split('\n')[0],/INCOMPLETE/);
 const pending=`[{name:'done',run:async()=>({state:'pass'})},{name:'hanging',run:async()=>await new Promise(()=>{})},{name:'later',run:async()=>({state:'pass'})}]`;
 for(const result of [await run(pending,20),await run(pending,200,true)]) {
  assert.match(result.report.split('\n')[0],/INCOMPLETE/); const unrun=result.report.split('UNRUN SCENARIOS\n')[1].split('\nINTERACTIONS')[0];
  assert.match(unrun,/hanging/); assert.match(unrun,/later/); assert.doesNotMatch(unrun,/done/);
  assert.match(result.report.trimEnd().split('\n').at(-1),/^ZSTRESS_JSON /);
 }
 console.log('VQ-10.17: deterministic seed, thresholds and incomplete reports passed (fake only)');
})().catch(e=>{console.error(e);process.exitCode=1;});
