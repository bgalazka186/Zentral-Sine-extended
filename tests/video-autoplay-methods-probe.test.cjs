'use strict';
// FAKE-SUBSET: sequencing, safety and cleanup; this does not prove Gecko playback or audio.
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const src = fs.readFileSync(process.env.AUTOPLAY_PROBE || 'tests/console/video-autoplay-methods.js', 'utf8');
function world({ gesture = true, delayed = true, success = '' } = {}) {
  const reports=[], nodes=[], timers=new Map(), actions=[], logs=[]; let clock=0, next=0;
  const state={session:1,index:0,playing:true,paused:true,muted:false,volume:1,time:0};
  const doc={documentElement:{appendChild:n=>nodes.push(n)}, createElementNS:(_ns,tag)=>({tag,style:{},children:[],listeners:{},appendChild(n){this.children.push(n)},addEventListener(n,f){this.listeners[n]=f},remove(){this.removed=true}})};
  const context={currentWindowGlobal:{}};
  if(gesture) context.notifyUserGestureActivation=()=>{actions.push('gesture');if(success==='gesture'){state.paused=false;state.time=3;}};
  if(delayed) context.notifyStartDelayedAutoplayMedia=()=>{actions.push('delayed');if(success==='delayed'){state.paused=false;state.time=3;}};
  const browser={isConnected:true,currentURI:{host:'www.youtube-nocookie.com'},browsingContext:context};
  const lease={owner:'queue',browser};
  const queue={state:()=>({...state}),poll(){},togglePlay(){actions.push('control'); if(success==='control'){state.paused=false;state.time=3;} if(success==='muted'){state.paused=false;state.muted=true;state.time=3;}return true;}};
  const w={gBrowser:{},document:doc,ZentralMediaPlayer:{current:lease},ZentralVideoPreview:{watchQueue:queue},
    setTimeout(fn,ms){let id=++next;timers.set(id,{fn,at:clock+ms});return id},clearTimeout(id){timers.delete(id)},
    addEventListener(){},removeEventListener(){}};
  const ctx={Services:{wm:{getMostRecentWindow:()=>w}},Cc:{'@mozilla.org/widget/clipboardhelper;1':{getService:()=>({copyString:v=>reports.push(v)})}},Ci:{nsIClipboardHelper:{}},console:{log:s=>logs.push(s)},Number};
  function advance(ms){const end=clock+ms; for (;;) {const list=[...timers].filter(([,v])=>v.at<=end).sort((a,b)=>a[1].at-b[1].at);if(!list.length)break;const [id,t]=list[0];timers.delete(id);clock=t.at;t.fn();}clock=end;}
  return {run:()=>vm.runInNewContext(src,ctx),click:i=>nodes[0].children[i].listeners.click,advance,reports,nodes,timers,actions,logs,state,w,lease,context};
}
let a=world({success:'delayed'});a.run();assert.deepEqual(a.actions,[], 'paste does not start playback');
a.click(0)({isTrusted:false});assert.deepEqual(a.actions,[], 'untrusted click is refused');
a.click(0)({isTrusted:true});a.advance(15000);assert.ok(a.logs.some(s=>/step 1\/5/.test(s)), 'baseline progress is shown');assert.ok(a.logs.some(s=>/step 2\/5/.test(s)), 'the next method progress is shown');assert.deepEqual(a.actions,['delayed'], 'stops after the first working method');
assert.match(a.reports.at(-1),/delayed=advancing/);assert.match(a.reports.at(-1),/result=stopped-on-playback/, 'success is reported and testing stops');assert.doesNotMatch(a.reports.at(-1),/control=/,'no later attempt after success');assert.equal(a.timers.size,0);assert.equal(a.w.__zentralAutoplayMethods,undefined);
a=world({success:'muted'});a.run();a.click(0)({isTrusted:true});a.advance(30000);assert.deepEqual(a.actions,['delayed','gesture','delayed','control']);assert.match(a.reports.at(-1),/control=advancing-muted/);assert.equal(a.state.muted,true,'the test never silently unmutes');
a=world();a.run();a.click(1)({isTrusted:true});assert.equal(a.actions.length,0);assert.equal(a.timers.size,0);assert.equal(a.w.__zentralAutoplayMethods,undefined);
a=world();a.lease.browser.currentURI.host='example.org';a.run();assert.equal(a.nodes.length,0);assert.match(a.reports.at(-1),/youtube-queue-unavailable/, 'never runs on an unrelated site');
a=world();a.context.notifyStartDelayedAutoplayMedia=()=>{a.actions.push('delayed');throw Error('PRIVATE');};a.run();a.click(0)({isTrusted:true});a.advance(30000);assert.deepEqual(a.actions,['delayed']);assert.match(a.reports.at(-1),/attempt-may-have-acted/, 'a throwing action stops safely');assert.doesNotMatch(a.reports.at(-1),/PRIVATE/, 'exception details are not exposed');
a=world();a.run();a.click(0)({isTrusted:true});a.advance(1000);a.click(1)({isTrusted:true});a.advance(30000);assert.deepEqual(a.actions,[], 'cancel during sampling prevents later actions');assert.equal(a.timers.size,0);
a=world();a.run();a.click(0)({isTrusted:true});a.context.currentWindowGlobal={};a.advance(5000);assert.equal(a.actions.length,0,'navigation prevents an attempt');assert.match(a.reports.at(-1),/player-changed/);
a=world({gesture:false,delayed:false});a.run();a.click(0)({isTrusted:true});a.advance(30000);assert.deepEqual(a.actions,['control']);assert.match(a.reports.at(-1),/delayed=unsupported/);assert.match(a.reports.at(-1),/gesture=unsupported/);assert.match(a.reports.at(-1),/control=not-advancing/);
a=world();a.run();a.click(0)({isTrusted:true});a.state.paused=false;a.state.time=1;a.advance(5000);assert.deepEqual(a.actions,[],'already playing is not toggled');assert.match(a.reports.at(-1),/baseline=advancing/);
a=world();a.run();a.click(0)({isTrusted:true});a.click(0)({isTrusted:true});a.advance(30000);assert.equal(a.actions.filter(x=>x==='control').length,1,'stale click cannot start twice');
assert.doesNotMatch(src,/addFromPrincipal|removeFromPrincipal|set(?:Bool|Int|String)Pref|sendQuery\(/,'no permission or preference writes and no direct actor commands');
assert.doesNotMatch(a.reports.join(' '),/https?:|youtube-nocookie|private|title/i,'reports contain no titles or URLs');
console.log('autoplay methods probe: fake sequencing and safeguards passed');
