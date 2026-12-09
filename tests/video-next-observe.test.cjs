'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync(process.env.NEXT_OBSERVE_SOURCE||'tests/console/video-next-observe.js','utf8');
function world(){let t=0,id=0;const timers=new Map(),logs=[],reports=[],nodes=[],listeners={};
 const state={session:1,index:0,length:2,playing:true,poster:false,paused:false,muted:false,time:0};
 const global={},browser={isConnected:true,browsingContext:{currentWindowGlobal:global}},lease={owner:'queue',browser};
 const doc={documentElement:{appendChild(n){nodes.push(n)}},createElementNS:()=>({style:{},children:[],listeners:{},appendChild(n){this.children.push(n)},addEventListener(k,f){this.listeners[k]=f},remove(){this.removed=true}})};
 const w={gBrowser:{},document:doc,performance:{now:()=>t},ZentralMediaPlayer:{current:lease},ZentralVideoPreview:{watchQueue:{state:()=>({...state})}},setTimeout(fn,ms){const k=++id;timers.set(k,{fn,at:t+ms});return k},clearTimeout(k){timers.delete(k)},addEventListener(k,f){listeners[k]=f},removeEventListener(k,f){if(listeners[k]===f)delete listeners[k]}};
 const env={Services:{wm:{getMostRecentWindow:()=>w}},Cc:{'@mozilla.org/widget/clipboardhelper;1':{getService:()=>({copyString:s=>reports.push(s)})}},Ci:{nsIClipboardHelper:{}},console:{log:s=>logs.push(s)},Number,Math};
 const advance=ms=>{let end=t+ms;while(1){const p=[...timers].filter(([,v])=>v.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!p)break;timers.delete(p[0]);state.time+=(p[1].at-t)/1000;t=p[1].at;p[1].fn()}state.time+=(end-t)/1000;t=end};
 return {run:()=>vm.runInNewContext(src,env),w,state,browser,reports,logs,nodes,timers,listeners,advance};}
let x=world();x.run();x.advance(32000);assert.ok(x.logs.some(s=>/remaining/.test(s)));x.state.index=1;x.state.time=0;x.advance(2000);x.advance(10000);assert.match(x.reports.at(-1),/next=playing/);assert.match(x.reports.at(-1),/clock=advancing/);assert.match(x.reports.at(-1),/owner-confirm-natural-end/);assert.ok(x.reports.at(-1).length<=1000);assert.equal(x.timers.size,0);assert.equal(x.w.__zentralNextObserve,undefined);
x=world();x.run();x.state.index=1;x.state.playing=false;x.state.poster=true;x.advance(12000);assert.match(x.reports.at(-1),/next=poster/);assert.match(x.reports.at(-1),/clock=unknown/);
x=world();x.run();x.state.session=2;x.advance(2000);assert.match(x.reports.at(-1),/queue-changed/);assert.equal(x.timers.size,0);
x=world();x.run();x.nodes[0].children[0].listeners.click();assert.match(x.reports.at(-1),/cancelled/);assert.equal(x.timers.size,0);assert.equal(x.w.__zentralNextObserve,undefined);
x=world();x.run();x.advance(902000);assert.match(x.reports.at(-1),/timeout/);assert.equal(x.timers.size,0);
x=world();x.state.length=1;x.run();assert.match(x.reports.at(-1),/SKIP/);assert.equal(x.timers.size,0);
assert.doesNotMatch(src,/set(?:Bool|Int|String)Pref|addFromPrincipal|removeFromPrincipal|\.togglePlay\(|\.start\(|\.next\(|sendQuery\(/,'no control or preference changes');
console.log('next-item observation fake safety and timing passed');
