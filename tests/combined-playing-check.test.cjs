'use strict';
// Fake harness validates safety and report shape, not Zen/Gecko behavior.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(process.env.COMBINED_PLAYING_SOURCE || 'tests/console/combined-playing-check.js','utf8');
function world(options={}) {
 let timerId=0,now=0;const timers=new Map(),copied=[],nodes=[];
 const global={},context={currentWindowGlobal:global},browser={isConnected:true,browsingContext:context,isRemoteBrowser:true};
 const lease={owner:'queue',browser},state={session:3,index:0,playing:true,paused:false,muted:false,volume:0.5,time:12};
 const counters={discoveryTimerTicks:10,visibilityTimerTicks:20,captionTimerTicks:30,paintWakeups:40};
 const node=()=>({style:{},children:[],listeners:{},appendChild(x){this.children.push(x)},addEventListener(k,f){this.listeners[k]=f},remove(){this.removed=true}});
 const doc={documentElement:{appendChild(x){nodes.push(x)},hasAttribute(){return false}},createElementNS:node,getElementById:()=>null};
 const w={gBrowser:{tabs:[{},{}]},document:doc,innerWidth:1920,innerHeight:1080,ZentralMediaPlayer:{current:lease},
  ZentralRuntime:{snapshot:()=>({features:[{state:'active'},{state:'failed',name:'SECRET_TITLE'}]})},
  ZentralVideoPreview:{watchQueue:{state:()=>({...state})},diagnostics:()=>({performance:{...counters},active:true,sources:1})},
  ZentralBoost:{gameModeState:()=>({on:false,snapshot:{tabs:0,panels:0}})},
  setTimeout(fn,delay){const id=++timerId;timers.set(id,{fn,at:now+delay});return id},clearTimeout(id){timers.delete(id)},addEventListener(){},removeEventListener(){}};
 if(options.noQueue)w.ZentralMediaPlayer.current=null;
 const realm={Services:{wm:{getMostRecentWindow:()=>w}},Cc:{'@mozilla.org/widget/clipboardhelper;1':{getService:()=>({copyString:s=>copied.push(s)})}},Ci:{nsIClipboardHelper:{}},console:{log(){}},Number,Math};
 const advance=ms=>{const end=now+ms;for(;;){const item=[...timers].filter(([,v])=>v.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!item)break;timers.delete(item[0]);now=item[1].at;item[1].fn();}now=end};
 return {w,lease,browser,context,state,counters,copied,nodes,timers,advance,run:()=>vm.runInNewContext(source,realm)};
}
let x=world();x.run();assert.match(x.copied.at(-1),/ready/);assert.equal(x.timers.size,1);x.state.time+=30;Object.keys(x.counters).forEach(k=>x.counters[k]+=2);x.advance(60000);let result=x.copied.at(-1);assert.match(result,/clock=advancing/);assert.match(result,/discovery=2/);assert.match(result,/liveness=same-document/);assert.match(result,/features-active=1/);assert.match(result,/features-failed=1/);assert.doesNotMatch(result,/SECRET|https?:|title/i);assert.equal(x.timers.size,0);assert.equal(x.w.__zentralCombinedPlayingCheck,undefined);assert.equal(x.nodes[0].removed,true);
x=world();x.run();x.context.currentWindowGlobal={};x.advance(60000);result=x.copied.at(-1);assert.match(result,/liveness=changed/);assert.match(result,/clock=unknown/);
x=world();x.run();x.counters.discoveryTimerTicks=0;x.advance(60000);assert.match(x.copied.at(-1),/discovery=unknown/,'counter reset is not a negative rate');
x=world({noQueue:true});x.run();x.advance(60000);assert.match(x.copied.at(-1),/liveness=unavailable/);assert.match(x.copied.at(-1),/clock=unknown/);
x=world();x.run();x.nodes[0].children[0].listeners.click();x.advance(60000);assert.match(x.copied.at(-1),/cancelled/);assert.equal(x.timers.size,0);assert.equal(x.w.__zentralCombinedPlayingCheck,undefined);
x=world();x.run();x.run();assert.match(x.copied.at(-1),/already-running/);assert.equal(x.timers.size,1);
assert.doesNotMatch(source,/set(?:Bool|Int|String)Pref|addFromPrincipal|removeFromPrincipal|\.togglePlay\(|\.start\(|\.close\(|sendQuery\(|currentURI|documentPrincipal/,'no active browser actions or URL reads');
console.log('combined playing check fake safety and lifecycle passed');
