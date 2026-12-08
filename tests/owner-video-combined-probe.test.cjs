'use strict';
// FAKE-SUBSET: cleanup, report shape and privacy; not actual Gecko event delivery or audio.
const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const source = fs.readFileSync(process.env.OWNER_VIDEO_PROBE || 'tests/console/owner-video-check.js', 'utf8');
function world({full=true, timerFailure=false}={}) {
  let now=0, next=0, time=1, muted=true;
  const listeners=new Map(), timers=new Map(), copies=[], logs=[];
  const rect=(width,height)=>({getBoundingClientRect:()=>({width,height})});
  const head=rect(900,40), stage=rect(900,700), controls=rect(900,30);
  const browser={...rect(900,700),isConnected:true,isRemoteBrowser:true,browsingContext:{currentWindowGlobal:{},mediaController:{isActive:true,isAudible:false,isPlaying:true,supportedKeys:['playpause']}}};
  const card={...rect(920,800),hasAttribute:k=>k==='data-enlarged-fullscreen'&&full,querySelector:k=>({'.zvp-card-head':head,'.zvp-queue-stage':stage,'.zvp-queue-browser':browser,'.zvp-queue-controls':controls}[k]||null)};
  const lease={owner:'queue',browser};
  const w={gBrowser:{},innerWidth:1000,innerHeight:800,ZentralMediaPlayer:{current:lease},ZentralVideoPreview:{watchQueue:{state:()=>({session:1,index:0,time,muted,paused:false,playing:true,autoplay:{result:'no-media'},entryState:{kind:'failed:no-media'},title:'SECRET TITLE',url:'https://secret.invalid/'})}},document:{getElementById:()=>card},performance:{now:()=>now},
    addEventListener(t,f){listeners.set(t,f)},removeEventListener(t,f){if(listeners.get(t)===f)listeners.delete(t)},
    setTimeout(fn,ms){if(timerFailure && ms===16000) throw Error('secret timer failure');const id=++next;timers.set(id,{fn,ms});return id},clearTimeout(id){timers.delete(id)}};
  const context={Services:{wm:{getMostRecentWindow:()=>w}},Cc:{'@mozilla.org/widget/clipboardhelper;1':{getService:()=>({copyString:s=>copies.push(s)})}},Ci:{nsIClipboardHelper:{}},console:{log:(...x)=>logs.push(x.join(' '))}};
  return {w,browser,head,stage,listeners,timers,copies,logs,run:()=>vm.runInNewContext(source,context),at:n=>{now=n},change:()=>{time=9;muted=false},move:p=>listeners.get('pointermove')?.({composedPath:()=>p}),fire:ms=>{const hit=[...timers].find(([,t])=>t.ms===ms);assert.ok(hit);timers.delete(hit[0]);hit[1].fn();}};
}
let a=world(); a.run(); assert.equal(a.listeners.size,2); a.at(1000);a.move([a.head]);a.at(9000);a.move([a.stage,a.browser]);a.change();a.fire(16000);
assert.equal(a.listeners.size,0,'finished probe removes listeners'); assert.equal(a.timers.size,0,'finished probe clears timers'); assert.equal(a.w.__zentralOwnerVideoCheck,undefined);
assert.match(a.copies.at(-1),/header=1/);assert.match(a.copies.at(-1),/picture=1/);assert.match(a.copies.at(-1),/clock=advancing/);assert.match(a.copies.at(-1),/muted=no/);assert.match(a.copies.at(-1),/viewport=1000x800/);assert.doesNotMatch(a.copies.at(-1),/SECRET|https?:|clientX|clientY/i,'no sensitive source fields are copied');
a=world();a.run();a.w.__zentralOwnerVideoCheck.stop();assert.equal(a.listeners.size,0);assert.equal(a.timers.size,0);assert.match(a.copies.at(-1),/cancelled/i);
a=world();a.run();a.browser.browsingContext.currentWindowGlobal={};a.fire(16000);assert.equal(a.listeners.size,0);assert.match(a.copies.at(-1),/SKIP.*changed/i);
a=world({full:false});a.run();assert.equal(a.listeners.size,0);assert.equal(a.timers.size,0);assert.match(a.copies.at(-1),/SKIP.*fullscreen/i);
a=world({timerFailure:true});a.run();assert.equal(a.listeners.size,0);assert.equal(a.timers.size,0);assert.match(a.copies.at(-1),/SKIP/i);assert.doesNotMatch(a.copies.at(-1),/secret/i);
a=world();a.run();a.run();assert.match(a.copies.at(-1),/already running/i);assert.equal(a.listeners.size,2);a.listeners.get('unload')();assert.equal(a.listeners.size,0);assert.equal(a.timers.size,0);
console.log('combined owner-video probe fake cleanup, identity and privacy passed');
