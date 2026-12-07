'use strict';
// VQ-10.16: test thresholds using explicit fake measurements, not real Zen.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');
const root = process.env.VQ1016_ROOT || path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'tools/console/video-stress.js'), 'utf8');
const code = source.slice(source.indexOf('(async () => {')).replace('const scenarios = parserScenarios();', `const scenarios = [{name:'verdicts',run:async api=>{
  __states.push(api.verdict('idle','idle-cpu-percent',0.5));
  __states.push(api.verdict('idle','idle-cpu-percent',0.6));
  __states.push(api.verdict('idle','idle-intervals',3));
  __states.push(api.verdict('idle','idle-intervals',3,{queueTimersVerified:true}));
  __states.push(api.verdict('state','leftover-browser-count',1));
  __states.push(api.verdict('state','leftover-lease-count',1));
  __states.push(api.verdict('hidden','hidden-advance-seconds',13));
  __states.push(api.verdict('load','first-media-seconds',16));
  __states.push(api.verdict('click','manual-clicks',1));
  __states.push(api.verdict('error','zentral-script-errors',1));
  __states.push(api.verdict('state','idle-cpu-percent',NaN));
  __states.push(api.verdict('state','not-a-threshold',1));
  return {state:'pass'};
}}];`);
(async()=>{
 const copies=[],states=[],ctx={window:{},console:{log(){}},Date,Promise,setTimeout,clearTimeout,__states:states,__pasteLog:{restore(){}},
  Cc:{'@mozilla.org/widget/clipboardhelper;1':{getService:()=>({copyString:x=>copies.push(x)})}}, Ci:{nsIClipboardHelper:{}}};
 await vm.runInNewContext(code,ctx);
 assert.deepEqual(states,['pass','problem','skip','problem','problem','problem','problem','problem','problem','problem','skip','skip']);
 const report=copies[0], top=report.split('TOP PROBLEMS\n')[1].split('\nSCENARIOS')[0];
 assert.match(report,/STRESS RESULT: 1 pass, 0 fail, 0 skip, 8 problems/);
 assert.equal(top.split('\n').filter(x=>x.startsWith('PROBLEM ')).length,5,'only five highest-severity problems are shown');
 assert.match(top,/PROBLEM \[high\] leftover-browser-count: 1 vs 0.*state/);
 assert.match(top,/PROBLEM \[high\] zentral-script-errors: 1 vs 0.*error/);
 const all=report.split('\nPROBLEMS\n')[1].split('\nMEASUREMENTS')[0]; assert.equal(all.split('\n').filter(x=>x.startsWith('PROBLEM ')).length,8,'all threshold breaches remain in the report');
 assert.doesNotMatch(report,/idle-intervals: 3 vs 0.*unverified/,'unattributed timer measurement is never a problem');
 const json=JSON.parse(report.trim().split('\n').at(-1).slice('ZSTRESS_JSON '.length));assert.equal(json.problems,8);
 const thresholds = [['idle-cpu-percent',0.5],['idle-attribute-mutations',0],['playing-intervals',1],['idle-intervals',0],['closed-queue-timers',0],['rss-growth-mb-per-cycle',2],['advance-seconds',8],['hidden-advance-seconds',12],['first-media-seconds',15],['manual-clicks',0],['zentral-script-errors',0],['leftover-browser-count',0],['leftover-lease-count',0]];
 const observed=[]; const second={...ctx,window:{},__states:observed};
 const other=source.slice(source.indexOf('(async () => {')).replace('const scenarios = parserScenarios();', `const scenarios = [{name:'boundaries',run:async api=>{for(const [key,limit] of ${JSON.stringify(thresholds)}) { __states.push(api.verdict('boundary',key,limit,{queueTimersVerified:true})); __states.push(api.verdict('boundary',key,limit+0.01,{queueTimersVerified:true})); } return {state:'pass'};}}];`);
 await vm.runInNewContext(other,second);
 assert.deepEqual(observed,thresholds.flatMap(()=>['pass','problem']),'every configured limit uses the documented strict boundary');
 console.log('VQ-10.16: threshold boundaries, ownership guard and ranked verdicts passed (fake only)');
})().catch(e=>{console.error(e);process.exitCode=1;});
