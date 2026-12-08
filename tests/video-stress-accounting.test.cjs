'use strict';
// VQ-10.6 partial accounting: fake window-wide timers and fake DOM only.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');
const root = process.env.VQ106_ROOT || path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'tools/console/video-stress.js'), 'utf8');
const code = source.slice(source.indexOf('(async () => {')).replace('const scenarios = parserScenarios();', `const scenarios = [{name:'exercise',run:async()=>{
  const timer = __browser.setTimeout(() => {}, 100); __browser.clearTimeout(timer);
  __browser.setInterval(() => {}, 100); const fired = __browser.setTimeout(function(v) { __seen(this.marker, v); }, 1, 7); __fire(fired); __mutate(); __advance(2000); return {state:'pass'}; }}];`);
(async () => {
  const handles = new Map(), listeners = [], copies = [], seen = []; let next = 0, removed = 0;
  // The rate denominator must be controlled, not the wall clock's millisecond resolution.
  let clock = 1_700_000_000_000;
  class FakeDate extends Date { static now() { return clock; } }
  const nativeTimeout = (fn, ms, ...args) => { const id = ++next; handles.set(id, {fn, args}); return id; };
  const nativeInterval = nativeTimeout, nativeClear = id => { handles.delete(id); removed++; };
  const card = { name:'video', nodes:2 }, queue = { name:'queue', nodes:3 }, document = {
    documentElement: {nodes:6}, getElementById: id => id === 'zentral-video-preview' ? card : id === 'zentral-video-watch-queue' ? queue : null,
    createTreeWalker: node => { let n = node.nodes - 1; return {nextNode: () => n-- > 0 ? {} : null}; },
    querySelectorAll: q => q === '.zvp-queue-browser' ? [{}] : [] };
  class Observer { constructor(fn) {this.fn = fn; listeners.push(this);} observe(target) {this.target=target;} takeRecords(){return [];} disconnect(){this.disconnected=true;} }
  const browser = { document, MutationObserver:Observer, setTimeout:nativeTimeout, setInterval:nativeInterval, clearTimeout:nativeClear, clearInterval:nativeClear, addEventListener(){}, removeEventListener(){} };
  const context = {window:{}, Services:{wm:{getMostRecentWindow:()=>browser,getEnumerator:()=>({hasMoreElements:()=>false})}},
    console:{log(){}}, Date:FakeDate, Promise, setTimeout, clearTimeout, __browser:browser, __advance:ms=>{clock += ms;},
    __mutate:()=>{for (const obs of listeners) obs.fn([{type:'attributes'}, {type:'characterData'}, {type:'childList', addedNodes:[{nodeType:1}], removedNodes:[]}, {type:'childList', addedNodes:[{nodeType:3}], removedNodes:[]}]);}, __fire:id=>{const h=handles.get(id); handles.delete(id); h.fn.apply({marker:'context'},h.args);}, __seen:(a,b)=>seen.push([a,b]),
    Cc:{'@mozilla.org/widget/clipboardhelper;1':{getService:()=>({copyString:x=>copies.push(x)})}}, Ci:{nsIClipboardHelper:{}}, __pasteLog:{restore(){}}};
  await vm.runInNewContext(code, context); const report=copies[0];
  for (const token of ['window-timers-created 3','window-timers-cleared 1','window-timeouts-pending 0','window-intervals-pending 1','dom-baseline-window-nodes 6','dom-baseline-video-nodes 2','dom-baseline-queue-nodes 3','dom-baseline-queue-browsers 1','video-attribute-mutations 1','queue-text-mutations 2','video-child-list-mutations 2','queue-child-list-mutations 2']) assert.ok(report.includes(token), token);
  assert.match(report, /video-child-list-mutations-per-minute \d+/, 'child-list mutation rate is reported');
  assert.ok(report.includes('video-child-list-mutations-per-minute 60'), 'two child-list records over two seconds give 60 per minute');
  assert.deepEqual(seen, [['context',7]], 'wrapped timeout preserves callback context and arguments');
  assert.equal(browser.setTimeout,nativeTimeout,'original timeout restored'); assert.equal(browser.setInterval,nativeInterval,'original interval restored');
  assert.equal(handles.size,1,'cleanup does not clear owner timers'); assert.equal(removed,1,'only caller cleared a timer');
  assert.ok(listeners.every(x=>x.disconnected), 'observers disconnect');
  assert.match(report, /window-timer-coverage-since-install/);
  assert.match(report, /queue-mutation-coverage-observed/, 'observed card coverage is labeled');
  const originalGet = document.getElementById;
  document.getElementById = id => id === 'zentral-video-watch-queue' ? null : originalGet(id);
  const absent = source.slice(source.indexOf('(async () => {')).replace('const scenarios = parserScenarios();',
    `const scenarios = [{name:'empty',run:async()=>({state:'pass'})}];`);
  await vm.runInNewContext(absent, context);
  const absentReport = copies[1];
  assert.match(absentReport, /queue-mutations-unavailable/, 'missing queue is explicitly unobserved');
  assert.doesNotMatch(absentReport, /video-child-list-mutations-per-minute/, 'zero elapsed time does not invent a rate');
  assert.doesNotMatch(absentReport, /queue-attribute-mutations 0/, 'unobserved queue is not reported as zero mutations');
  document.getElementById = originalGet;
  browser.MutationObserver = class { constructor() { throw Error('observer unavailable'); } };
  await vm.runInNewContext(absent, context);
  assert.match(copies[2], /video-mutations-unavailable/, 'failed observer cannot claim no mutations');
  assert.doesNotMatch(copies[2], /video-attribute-mutations 0/);
  browser.MutationObserver = Observer;
  browser.setInterval = null;
  await vm.runInNewContext(absent, context);
  const noTimers = copies[3].split('MEASUREMENTS\n')[1].split('UNRUN SCENARIOS\n')[0];
  assert.match(noTimers, /window-timer-accounting-unavailable/);
  assert.doesNotMatch(noTimers, /window-timers-created 0/, 'missing timer sensor cannot claim zero creations');
  assert.doesNotMatch(noTimers, /window-intervals-pending 0/, 'missing timer sensor cannot claim zero pending intervals');
  browser.setInterval = nativeInterval;
  Object.defineProperty(browser, 'setInterval', {value:nativeInterval, writable:false, configurable:true});
  await vm.runInNewContext(absent, context);
  const rejectedTimers = copies[4].split('MEASUREMENTS\n')[1].split('UNRUN SCENARIOS\n')[0];
  assert.match(rejectedTimers, /window-timer-accounting-unavailable/, 'silent assignment rejection invalidates the sensor');
  assert.doesNotMatch(rejectedTimers, /window-timers-created 0/, 'partial installation cannot claim zero creations');
  assert.equal(browser.setTimeout, nativeTimeout, 'partial timer installation is restored');
  Object.defineProperty(browser, 'setInterval', {value:nativeInterval, writable:true, configurable:true});
  const external = () => 88; context.__external = external;
  const conflict = source.slice(source.indexOf('(async () => {')).replace('const scenarios = parserScenarios();', `const scenarios = [{name:'replace',run:async()=>{__browser.setTimeout=__external;return {state:'pass'};}}];`);
  await vm.runInNewContext(conflict, context);
  assert.equal(browser.setTimeout, external, 'cleanup does not overwrite a later timer wrapper');
  assert.match(copies[5], /window-timer-restore-conflict/);
  console.log('VQ-10.6: partial window accounting and DOM observations passed (fake only)');
})().catch(e=>{console.error(e);process.exitCode=1;});
