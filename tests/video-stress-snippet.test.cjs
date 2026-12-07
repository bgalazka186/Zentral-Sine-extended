'use strict';
// VQ-10.18: whole-snippet contract in fake chrome; this does not establish Gecko behavior.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');
const root = process.env.VQ1018_ROOT || path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'tools/console/video-stress.js'), 'utf8');
new vm.Script(source, {filename:'video-stress.js'});
assert.ok(Buffer.byteLength(source) <= 60*1024, 'paste is at most 60 KiB');
assert.equal((source.match(/\(async \(\) => \{/g) || []).length, 1, 'one async IIFE');
assert.doesNotMatch(source, /\b(?:fetch|XMLHttpRequest)\s*\(/, 'no network requests from chrome');
assert.doesNotMatch(source, /Services\.prefs\.(?:set\w+Pref|clearUserPref)\s*\(/, 'current snippet writes no prefs');
const marker = 'const scenarios = parserScenarios();'; assert.ok(source.includes(marker), 'real scenario entry point is present');
const base = source.slice(source.indexOf('(async () => {'))
 .replace('const INTERACTION_COUNTDOWN_MS = 1000;', 'const INTERACTION_COUNTDOWN_MS = 1;')
 .replace('const INTERACTION_POLL_MS = 500;', 'const INTERACTION_POLL_MS = 1;')
 .replace('const INTERACTION_WINDOW_MS = 25000;', 'const INTERACTION_WINDOW_MS = 20;')
 .replace('const ABORT_CHECK_MS = 250;', 'const ABORT_CHECK_MS = 2;')
 .replace('const CLEANUP_LIMIT_MS = 2000;', 'const CLEANUP_LIMIT_MS = 10;');
const TITLE = 'CANARY_PRIVATE_TITLE', URL = 'https://private-canary.invalid/secret';
function world(scenarios, hard=200) {
 const log=[], copied=[], order=[], tab={hasAttribute:()=>false}, queue={items:[{title:TITLE,url:URL}], start(){throw Error('queue must not start');}};
 const browser={gBrowser:{selectedTab:tab},ZentralVideoPreview:{watchQueue:queue,scannedItems:()=>[{tab,paused:false,title:TITLE,url:URL}]}};
 const context={window:{},console:{log:x=>log.push(String(x))},Date,Promise,setTimeout,clearTimeout,__order:order,__pasteLog:{restore(){}},
  Services:{wm:{getMostRecentWindow:()=>browser,getEnumerator:()=>({hasMoreElements:()=>false})}},
  Cc:{'@mozilla.org/widget/clipboardhelper;1':{getService:()=>({copyString:x=>copied.push(x)})}},Ci:{nsIClipboardHelper:{}}};
 let code=base.replace('const HARD_STOP_MS = 15 * 60 * 1000;',`const HARD_STOP_MS = ${hard};`);
 if (scenarios !== null) code=code.replace(marker,`const scenarios = ${scenarios};`);
 return {log,copied,order,context,run:()=>vm.runInNewContext(code,context)};
}
(async()=>{
 const absent=world(null); await absent.run(); const report=absent.copied[0];
 assert.match(report,/STRESS RESULT: 0 pass, 0 fail, 4 skip/,'missing features skip rather than fail');
 for (const name of ['parser-explain','parser-key','parser-entry','notes-title-roundtrip']) assert.match(report,new RegExp('SKIP '+name+' .*missing-'));
 assert.doesNotMatch(report,/CANARY_PRIVATE_TITLE|private-canary\.invalid/, 'queue canaries never enter report');
 assert.ok(absent.log.every(line=>!line.includes(TITLE)&&!line.includes(URL)), 'queue canaries never enter progress output');
 assert.equal(absent.log.filter(line=>/^\[stress\] \d+\/\d+ /.test(line)).length,4,'one progress line per scenario');
 const throwing=world(`[{name:'first',run:async api=>{api.cleanup(()=>__order.push('old'));api.cleanup(()=>__order.push('new'));throw Error('CANARY_PRIVATE_TITLE');}},{name:'next',run:async()=>({state:'pass'})}]`);
 await throwing.run(); assert.deepEqual(throwing.order,['new','old'], 'failure cleanup is LIFO'); assert.match(throwing.copied[0],/PASS next/);
 assert.doesNotMatch(throwing.copied[0],/CANARY_PRIVATE_TITLE/,'exception content is withheld');
 const hanging=`[{name:'hang',run:async api=>{api.cleanup(()=>__order.push('cleanup'));await api.wait(5000);}},{name:'later',run:async()=>({state:'pass'})}]`;
 for(const abort of [false,true]) {
  const w=world(hanging,abort?200:25); const p=w.run(); assert.match(await w.run(),/already running/);
  if(abort) setTimeout(()=>{w.context.window.__zentralStressAbort=true},10);
  await p; assert.deepEqual(w.order,['cleanup'], 'abort and hard stop run cleanup');
  assert.match(w.copied[0].split('\n')[0],/INCOMPLETE/); assert.equal(w.context.window.__zentralStressRunning,false);
 }
 const big=world(`Array.from({length:2500},(_,i)=>({name:'item-'+i,run:async()=>({state:'fail',reason:'fixture-failure'})}))`,5000);
 await big.run(); assert.ok(Buffer.byteLength(big.copied[0])<=120*1024,'report is capped'); assert.match(big.copied[0],/truncated/i);
 assert.ok(big.log.every(line=>Buffer.byteLength(line)<=20*1024),'console chunks are capped');
 console.log('VQ-10.18: snippet contract, cleanup, privacy and limits passed (fake only)');
})().catch(e=>{console.error(e);process.exitCode=1;});
