'use strict';
// VQ-10.3 fake human interaction; no claim about real Zen selection or sound.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');
const root = process.env.VQ103_ROOT || path.resolve(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'tools/console/video-stress.js'), 'utf8');
const code = src.slice(src.indexOf('(async () => {'))
  .replace('const INTERACTION_COUNTDOWN_MS = 1000;', 'const INTERACTION_COUNTDOWN_MS = 2;')
  .replace('const INTERACTION_WINDOW_MS = 25000;', 'const INTERACTION_WINDOW_MS = 25;')
  .replace('const INTERACTION_POLL_MS = 500;', 'const INTERACTION_POLL_MS = 2;')
  .replace('const ABORT_CHECK_MS = 250;', 'const ABORT_CHECK_MS = 2;')
  .replace('const scenarios = parserScenarios();', `const scenarios = [{name:'needs-tab',requiresActiveTab:true,run:async api=>{__calls.push(api.activeTab() === __tab);return {state:'pass'};}}];`);
async function run(kind) {
  const log = [], copies = [], calls = [], tab = {hasAttribute: name => name === 'soundplaying' && kind === 'sound'};
  const other = {}, video = {scannedItems:()=>kind === 'video' ? [{tab,paused:false,url:'https://private.test/',title:'private-title'}] : [{tab:other,paused:false}]};
  const browser = {gBrowser:{selectedTab:tab},ZentralVideoPreview:video};
  const ctx = {window:{}, Services:{wm:{getMostRecentWindow:()=>browser,getEnumerator:()=>({hasMoreElements:()=>false})}},
    console:{log:x=>log.push(String(x))}, Date, Promise, setTimeout, clearTimeout, __tab:tab, __calls:calls,
    Cc:{'@mozilla.org/widget/clipboardhelper;1':{getService:()=>({copyString:x=>copies.push(x)})}}, Ci:{nsIClipboardHelper:{}}, __pasteLog:{restore(){}}};
  if (kind === 'abort') setTimeout(() => { ctx.window.__zentralStressAbort = true; }, 1);
  await vm.runInNewContext(code, ctx); return {log,report:copies[0],calls, running:ctx.window.__zentralStressRunning};
}
(async()=>{
  const sound=await run('sound'); assert.deepEqual(sound.calls,[true]); assert.match(sound.report,/active-playing-tab-detected/);
  const steps=sound.log.join('\n'); assert.ok(steps.indexOf('STEP 1') < steps.indexOf('STEP 2')); assert.ok(steps.indexOf('HANDS OFF') < steps.indexOf('needs-tab...'));
  assert.match(steps,/DONE, you can use Zen again/); assert.doesNotMatch(sound.report,/private-title|private\.test/);
  const video=await run('video'); assert.deepEqual(video.calls,[true]); assert.match(video.report,/active-playing-tab-detected/);
  const missing=await run('missing'); assert.deepEqual(missing.calls,[]); assert.match(missing.report,/SKIP needs-tab.*no-active-playing-tab/);
  const aborted=await run('abort'); assert.deepEqual(aborted.calls,[]); assert.equal(aborted.running,false); assert.ok(aborted.log.some(x=>x.includes('DONE, you can use Zen again')), 'abort still releases user');
  console.log('VQ-10.3: preamble, selected-tab detection and dependent skip passed (fake only)');
})().catch(e=>{console.error(e);process.exitCode=1;});
