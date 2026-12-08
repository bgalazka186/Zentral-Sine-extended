'use strict';
// Fake harness validates safety and report shape, not Zen/Gecko behavior.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(process.env.COMBINED_PLAYING_SOURCE || 'tests/console/combined-playing-check.js','utf8');
function world(options={}) {
 let timerId=0,now=0;const timers=new Map(),copied=[],nodes=[],logs=[];
 const global={documentPrincipal:{URI:{scheme:'https',host:'www.youtube-nocookie.com'}}},context={currentWindowGlobal:global,mediaController:{isActive:true,isAudible:true,supportedKeys:['nexttrack']}},browser={isConnected:true,browsingContext:context,isRemoteBrowser:true,getBoundingClientRect:()=>({width:480,height:270})};
 const lease={owner:'queue',browser},state={session:3,index:0,playing:true,paused:false,muted:false,volume:0.5,time:12,autoplay:{result:'paused-at-start'},entryState:{kind:'ok'}};
 const counters={discoveryTimerTicks:10,visibilityTimerTicks:20,captionTimerTicks:30,paintWakeups:40};
 const node=()=>({style:{},children:[],listeners:{},appendChild(x){this.children.push(x)},addEventListener(k,f){this.listeners[k]=f},remove(){this.removed=true}});
 const card={hasAttribute:k=>k==='data-enlarged-fullscreen',querySelector:k=>k==='.zvp-queue-browser'?browser:k==='.zvp-queue-stage'?{getBoundingClientRect:()=>({width:500,height:300})}:null,getBoundingClientRect:()=>({width:800,height:600})};
 const doc={documentElement:{appendChild(x){nodes.push(x)},hasAttribute(){return false}},createElementNS:node,getElementById:id=>id==='zentral-video-watch-queue'?card:null};
 const w={gBrowser:{tabs:[{},{}]},document:doc,innerWidth:1920,innerHeight:1080,ZentralMediaPlayer:{current:lease},
  ZentralRuntime:{snapshot:()=>({features:[{state:'active'},{state:'failed',name:'SECRET_TITLE'}]})},
  ZentralVideoPreview:{watchQueue:{state:()=>({...state})},diagnostics:()=>({performance:{...counters},active:true,sources:1,enabled:true,running:true,actorRegistered:true})},
  ZentralBoost:{gameModeState:()=>({on:false,snapshot:{tabs:0,panels:0}})},
  setTimeout(fn,delay){const id=++timerId;timers.set(id,{fn,at:now+delay});return id},clearTimeout(id){timers.delete(id)},addEventListener(){},removeEventListener(){}};
 if(options.noQueue)w.ZentralMediaPlayer.current=null;
 if(options.idle){w.ZentralMediaPlayer.current=null;w.ZentralVideoPreview.diagnostics=()=>({performance:{...counters},active:false,sources:0,enabled:true,running:true,actorRegistered:true});}
 const realm={Services:{wm:{getMostRecentWindow:()=>w},prefs:{getBoolPref:()=>true,getIntPref:()=>1},perms:{testPermissionFromPrincipal:()=>2}},Cc:{'@mozilla.org/widget/clipboardhelper;1':{getService:()=>({copyString:s=>copied.push(s)})}},Ci:{nsIClipboardHelper:{}},console:{log:(...args)=>logs.push(args.join(' '))},Number,Math,Array};
 const advance=ms=>{const end=now+ms;for(;;){const item=[...timers].filter(([,v])=>v.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!item)break;timers.delete(item[0]);now=item[1].at;item[1].fn();}now=end};
 return {w,lease,browser,context,state,counters,copied,nodes,timers,logs,advance,run:()=>vm.runInNewContext(source,realm)};
}
let x=world();x.run();assert.match(x.copied.at(-1),/ready/);assert.equal(x.timers.size,1);x.state.time+=30;Object.keys(x.counters).forEach(k=>x.counters[k]+=2);x.advance(15000);assert.ok(x.logs.some(s=>/45 seconds remaining/.test(s)), 'progress appears while test runs');x.advance(45000);let result=x.copied.at(-1);assert.match(result,/clock=advancing/);assert.match(result,/discovery=2/);assert.match(result,/liveness=same-document/);assert.match(result,/features-active=1/);assert.match(result,/features-failed=1/);assert.match(result,/provider=youtube/);assert.match(result,/autoplay=paused-at-start/);assert.match(result,/permission=2/);assert.match(result,/controller-audible=yes/);assert.match(result,/next-supported=yes/);assert.match(result,/browser-size=480x270/);assert.match(result,/queue-fullscreen=yes/);assert.match(result,/queue-stage=500x300/);assert.match(result,/volume=positive/);assert.match(result,/video-enabled=yes/);assert.match(result,/discovery-running=yes/);assert.match(result,/sources=1/);assert.ok(x.logs.some(s=>/30 seconds remaining/.test(s)));assert.ok(x.logs.some(s=>/15 seconds remaining/.test(s)));assert.doesNotMatch(result,/SECRET|https?:|title/i);assert.equal(x.timers.size,0);assert.equal(x.w.__zentralCombinedPlayingCheck,undefined);assert.equal(x.nodes[0].removed,true);
x=world();x.run();const previous=x.context.currentWindowGlobal;x.context.currentWindowGlobal={};x.advance(15000);x.context.currentWindowGlobal=previous;x.advance(45000);result=x.copied.at(-1);assert.match(result,/liveness=changed/);assert.match(result,/clock=unknown/);
x=world();x.context.currentWindowGlobal.documentPrincipal.URI.host='secret.example';x.state.autoplay.result='SECRET_TITLE';x.state.entryState.kind='SECRET_TITLE';x.run();x.advance(60000);assert.match(x.copied.at(-1),/provider=other-or-unavailable/);assert.match(x.copied.at(-1),/autoplay=unknown/);assert.doesNotMatch(x.copied.at(-1),/SECRET|secret.example/);
x=world();x.run();x.counters.discoveryTimerTicks=0;x.advance(15000);x.counters.discoveryTimerTicks=99;x.advance(45000);assert.match(x.copied.at(-1),/discovery=unknown/,'counter reset mid-sample remains invalid even if it recovers');
x=world();x.run();x.counters.discoveryTimerTicks=0;x.advance(60000);assert.match(x.copied.at(-1),/discovery=unknown/,'counter reset is not a negative rate');
x=world();delete x.w.ZentralVideoPreview.diagnostics;x.run();x.advance(60000);assert.match(x.copied.at(-1),/idle-candidate=unknown/,'missing diagnostics is not evidence of active or idle state');
x=world({idle:true});x.run();x.advance(60000);assert.match(x.copied.at(-1),/idle-candidate=yes/);assert.match(x.copied.at(-1),/active-before=no/);assert.match(x.copied.at(-1),/active-after=no/);
x=world({noQueue:true});x.run();x.advance(60000);assert.match(x.copied.at(-1),/liveness=unavailable/);assert.match(x.copied.at(-1),/clock=unknown/);assert.match(x.copied.at(-1),/paused-samples=unknown/);
x=world();x.state.time=NaN;x.run();x.advance(60000);assert.match(x.copied.at(-1),/stalled-intervals=unknown/, 'missing clocks cannot appear as zero stalls');
x=world();x.run();x.nodes[0].children[0].listeners.click();x.advance(60000);assert.match(x.copied.at(-1),/cancelled/);assert.equal(x.timers.size,0);assert.equal(x.w.__zentralCombinedPlayingCheck,undefined);
x=world();x.run();x.run();assert.match(x.copied.at(-1),/already-running/);assert.equal(x.timers.size,1);
assert.doesNotMatch(source,/set(?:Bool|Int|String)Pref|addFromPrincipal|removeFromPrincipal|\.togglePlay\(|\.start\(|\.close\(|sendQuery\(/,'no active browser actions or URL reads');
console.log('combined playing check fake safety and lifecycle passed');
