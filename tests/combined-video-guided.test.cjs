'use strict';
// Fake-only guided phase coverage; no Gecko layout, audio or pointer claims.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync(process.env.GUIDED_VIDEO_SOURCE || 'tests/console/combined-video-guided.js','utf8');
function world(opts={}){
 let now=0,tid=0;const timers=new Map(),listeners={},copied=[],logs=[],nodes=[];
 const state={session:7,index:1,playing:true,paused:false,muted:false,time:0};
 const global={},ctx={currentWindowGlobal:global},browser={isConnected:true,browsingContext:ctx,getBoundingClientRect:()=>({width:500,height:300})};
 const lease={owner:'queue',browser};let mode='normal';
 const rect={getBoundingClientRect:()=>({width:500,height:300})};
 const card={hasAttribute(name){return name==='data-enlarged'?mode!=='normal':name==='data-enlarged-fullscreen'?mode==='full':false;},
 querySelector(sel){return sel==='.zvp-queue-browser'?browser:sel==='.zvp-card-head'?rect:sel==='.zvp-queue-stage'?rect:sel==='.zvp-queue-controls'?rect:null},getBoundingClientRect:()=>({width:520,height:340})};
 const doc={documentElement:{appendChild(n){nodes.push(n)}},getElementById:id=>id==='zentral-video-watch-queue'?card:null,
 createElementNS:()=>({style:{},children:[],listeners:{},appendChild(n){this.children.push(n)},addEventListener(t,f){this.listeners[t]=f},remove(){this.removed=true}})};
 const w={gBrowser:{},document:doc,innerWidth:1920,innerHeight:1080,performance:{now:()=>now},ZentralMediaPlayer:{current:lease},ZentralVideoPreview:{watchQueue:{state:()=>({...state})}},
 addEventListener(t,f){listeners[t]=f},removeEventListener(t,f){if(listeners[t]===f)delete listeners[t]},
 setTimeout(fn,delay){const id=++tid;timers.set(id,{at:now+delay,fn});return id},clearTimeout(id){timers.delete(id)}};
 if(opts.noQueue)w.ZentralMediaPlayer.current=null;
 const realm={Services:{wm:{getMostRecentWindow:()=>w}},Cc:{'@mozilla.org/widget/clipboardhelper;1':{getService:()=>({copyString:v=>copied.push(v)})}},Ci:{nsIClipboardHelper:{}},console:{log:(...a)=>logs.push(a.join(' '))},Number,Math};
 const advance=ms=>{const end=now+ms;for(;;){const a=[...timers].filter(([,v])=>v.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!a)break;timers.delete(a[0]);state.time+=(a[1].at-now)/1000;now=a[1].at;a[1].fn();}state.time+=(end-now)/1000;now=end};
 return {run:()=>vm.runInNewContext(src,realm),advance,w,state,ctx,browser,lease,card,rect,copied,logs,nodes,timers,listeners,setMode:m=>mode=m};
}
let x=world();x.run();assert.equal(x.timers.size,1);assert.match(x.logs.join(' '),/normal/i);x.advance(4000);assert.match(x.logs.join(' '),/big/i);x.setMode('big');x.advance(5000);assert.match(x.logs.join(' '),/fullscreen/i);x.setMode('full');x.advance(1000);x.listeners.pointermove?.({composedPath:()=>[x.rect]});x.advance(9000);x.listeners.pointermove?.({composedPath:()=>[x.rect]});x.advance(8000);x.setMode('normal');x.advance(5000);let result=x.copied.at(-1);assert.match(result,/normal=ok/);assert.match(result,/big=ok/);assert.match(result,/fullscreen=ok/);assert.match(result,/returned=ok/);assert.match(result,/clock=advancing/);assert.match(result,/advancing-links=3\/3/);assert.ok(result.length<=2500);assert.doesNotMatch(result,/https?:|PRIVATE|SECRET/i);assert.equal(x.timers.size,0);assert.equal(x.listeners.pointermove,undefined);assert.equal(x.w.__zentralGuidedVideoCheck,undefined);
x=world();x.run();x.advance(4000);x.ctx.currentWindowGlobal={};x.advance(1000);assert.match(x.copied.at(-1),/player-changed/);assert.equal(x.timers.size,0);assert.equal(x.listeners.pointermove,undefined);
x=world();x.run();x.state.index=2;x.advance(1000);assert.match(x.copied.at(-1),/changed-checks=index/, 'the report identifies a changed queue index without private data');
x=world();x.run();x.ctx.currentWindowGlobal={};x.advance(1000);assert.match(x.copied.at(-1),/changed-checks=document/, 'the report separates a changed document from index changes');
x=world();x.run();x.w.ZentralVideoPreview.watchQueue.state=()=>null;x.advance(1000);assert.match(x.copied.at(-1),/changed-checks=state-unavailable/, 'missing state is not mislabeled as a definite identity change');
x=world();x.run();x.nodes[0].children[0].listeners.click();assert.match(x.copied.at(-1),/cancelled/);assert.equal(x.timers.size,0);assert.equal(x.listeners.pointermove,undefined);
x=world();x.run();x.w.__zentralGuidedVideoCheck.stop();assert.match(x.copied.at(-1),/cancelled/);assert.equal(x.timers.size,0);assert.equal(x.listeners.pointermove,undefined);
x=world();x.run();x.advance(605000);assert.match(x.copied.at(-1),/timeout/);assert.equal(x.timers.size,0);assert.equal(x.listeners.pointermove,undefined);
x=world({noQueue:true});x.run();assert.match(x.copied.at(-1),/SKIP/);assert.equal(x.timers.size,0);
assert.doesNotMatch(src,/set(?:Bool|Int|String)Pref|addFromPrincipal|removeFromPrincipal|\.togglePlay\(|\.start\(|\.close\(|sendQuery\(/,'guided test does not control playback, permissions, or tabs');
console.log('guided video transitions fake safety and phases passed');
