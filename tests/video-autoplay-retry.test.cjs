'use strict';
// FAKE ONLY: bounded queue decision and actor command; not proof of Gecko autoplay.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const src=fs.readFileSync(process.env.AUTOPLAY_RETRY_SOURCE || 'additional/video/ZentralVideoPreview.uc.js','utf8');
const actor=fs.readFileSync(process.env.AUTOPLAY_RETRY_ACTOR || 'additional/video/content/ZentralVideoActor.sys.mjs','utf8');
const fn=functionBlock(src,'maybeStartQueuePlayback').text;
function world({enabled=true}={}) {
 let now=1000; const calls=[],browser={},global={},lease={browser},ctx={watchBrowser:browser,watchLease:lease,watchAutoStartFor:null, watchAutoStartPending:null, watchItems:[{}], watchIndex:0, queueSettings:{learned:false},
 Date:{now:()=>now}, Services:{prefs:{getBoolPref:()=>enabled}}, queueGlobal:()=>global,
 actorQuery:(name,data)=>{calls.push({name,data});return Promise.resolve(null)}};
 const api=vm.runInNewContext(fn+'\n({maybeStartQueuePlayback})',ctx);
 const m={id:1,pageMediaKey:'key',currentSrc:'src',readyState:2,queueDocumentReady:true,paused:true,currentTime:0,ended:false,adShowing:false};
 return {ctx,api,calls,browser,global,lease,m,advance:ms=>{now+=ms}};
}
// A source, decoded current frame, and completed current document must exist before one attempt.
for (const patch of [{currentSrc:''},{readyState:1},{queueDocumentReady:false}]) {
 const q=world();q.api.maybeStartQueuePlayback({...q.m,...patch},q.browser,q.global);assert.equal(q.calls.length,0,'must wait for media and document readiness: '+JSON.stringify(patch));
 q.api.maybeStartQueuePlayback(q.m,q.browser,q.global);assert.equal(q.calls.length,1,'ready current player gets one attempt');
}
let w=world();w.api.maybeStartQueuePlayback(w.m,w.browser,w.global);assert.equal(w.calls.length,1);assert.equal(w.calls[0].data.action,'playIfPausedAtStart');assert.equal(w.calls[0].data.currentSrc,'src');w.api.maybeStartQueuePlayback(w.m,w.browser,w.global);assert.equal(w.calls.length,1,'one attempt per browser');
for(const patch of [{paused:false},{currentTime:1},{ended:true},{adShowing:true},{paused:null},{adShowing:null}]) {w=world();w.api.maybeStartQueuePlayback({...w.m,...patch},w.browser,w.global);assert.equal(w.calls.length,0,JSON.stringify(patch));w.api.maybeStartQueuePlayback(w.m,w.browser,w.global);assert.equal(w.calls.length,0,'does not retry after initial observation');}
w=world();w.api.maybeStartQueuePlayback({...w.m,currentSrc:'',readyState:0},w.browser,w.global);assert.equal(w.calls.length,0,'an empty not-ready media source must not consume the only play attempt');
w.api.maybeStartQueuePlayback(w.m,w.browser,w.global);assert.equal(w.calls.length,1,'once the same media has a source and metadata, attempt startup');assert.equal(w.calls[0].data.currentSrc,'src');
w=world();w.api.maybeStartQueuePlayback({...w.m,readyState:0},w.browser,w.global);assert.equal(w.calls.length,0,'a current source alone does not prove media metadata is ready');w.api.maybeStartQueuePlayback(w.m,w.browser,w.global);assert.equal(w.calls.length,1);
w=world();w.api.maybeStartQueuePlayback({...w.m,currentSrc:'',readyState:0},w.browser,w.global);w.api.maybeStartQueuePlayback({...w.m,id:2},w.browser,w.global);assert.equal(w.calls.length,0,'a replacement media element cannot inherit the waiting attempt');
w=world();w.api.maybeStartQueuePlayback({...w.m,currentSrc:'',readyState:0},w.browser,w.global);w.ctx.watchAutoStartFor=w.browser;w.api.maybeStartQueuePlayback(w.m,w.browser,w.global);assert.equal(w.calls.length,0,'user choice cancels readiness wait');
// Rule changed in work/video-autoplay-test-plan.md: slow loads get a longer but still bounded wait.
w=world();for(let i=0;i<4;i++) {w.api.maybeStartQueuePlayback({...w.m,currentSrc:'',readyState:0},w.browser,w.global);w.advance(2000);}w.api.maybeStartQueuePlayback(w.m,w.browser,w.global);assert.equal(w.calls.length,1,'slow load ready after eight seconds gets one attempt');
w=world();for(let i=0;i<10;i++) w.api.maybeStartQueuePlayback({...w.m,currentSrc:'',readyState:0},w.browser,w.global);w.api.maybeStartQueuePlayback(w.m,w.browser,w.global);assert.equal(w.calls.length,0,'readiness wait is bounded to ten reads');
w=world();w.ctx.queueSettings={learned:true,muted:true,volume:0.3};w.api.maybeStartQueuePlayback({...w.m,muted:false,volume:1},w.browser,w.global);assert.equal(w.calls.length,0,'does not start before a chosen mute or volume is applied');
w=world();w.ctx.queueSettings={learned:true,muted:false,volume:0.4};
w.api.maybeStartQueuePlayback({...w.m,muted:false,volume:1},w.browser,w.global);assert.equal(w.calls.length,0,'wait for carried volume before audible start');
w.api.maybeStartQueuePlayback({...w.m,muted:false,volume:0.4},w.browser,w.global);assert.equal(w.calls.length,1,'when settings settle, make the previously skipped one-shot attempt');
w.api.maybeStartQueuePlayback({...w.m,muted:false,volume:0.4},w.browser,w.global);assert.equal(w.calls.length,1,'settled attempt remains one-shot');
w=world();w.ctx.queueSettings={learned:true,muted:false,volume:0.4};
for(let i=0;i<10;i++) w.api.maybeStartQueuePlayback({...w.m,muted:false,volume:1},w.browser,w.global);
w.api.maybeStartQueuePlayback({...w.m,muted:false,volume:0.4},w.browser,w.global);assert.equal(w.calls.length,0,'settings wait has a strict sample budget');
w=world();w.ctx.queueSettings={learned:true,muted:false,volume:0.4};w.api.maybeStartQueuePlayback({...w.m,muted:false,volume:1},w.browser,w.global);w.ctx.watchAutoStartFor=w.browser;w.api.maybeStartQueuePlayback({...w.m,muted:false,volume:0.4},w.browser,w.global);assert.equal(w.calls.length,0,'a user transport action cancels a pending retry');
w=world();w.ctx.queueSettings={learned:true,muted:false,volume:0.4};w.api.maybeStartQueuePlayback({...w.m,muted:false,volume:1},w.browser,w.global);w.advance(20001);w.api.maybeStartQueuePlayback({...w.m,muted:false,volume:0.4},w.browser,w.global);assert.equal(w.calls.length,0,'deferred start expires even if no clock poll arrived');
w=world();w.ctx.queueSettings={learned:true,muted:false,volume:0.4};w.api.maybeStartQueuePlayback({...w.m,muted:false,volume:1},w.browser,w.global);w.api.maybeStartQueuePlayback({...w.m,id:2,muted:false,volume:0.4},w.browser,w.global);assert.equal(w.calls.length,0,'changed media identity cannot inherit a pending retry');
w=world();w.ctx.queueSettings={learned:true,muted:false,volume:0.4};w.api.maybeStartQueuePlayback({...w.m,muted:false,volume:1},w.browser,w.global);w.api.maybeStartQueuePlayback({...w.m,adShowing:true,muted:false,volume:0.4},w.browser,w.global);w.api.maybeStartQueuePlayback({...w.m,muted:false,volume:0.4},w.browser,w.global);assert.equal(w.calls.length,0,'an ad retires the deferred attempt');
w=world();w.ctx.watchItems[0]={muted:true};w.api.maybeStartQueuePlayback({...w.m,muted:false,volume:1},w.browser,w.global);assert.equal(w.calls.length,0,'an explicitly muted source is not played before its mute is applied');
const send = vm.runInNewContext('('+functionBlock(src,'sendTransport').text+')',w.ctx);
w.ctx.watchAutoStartFor=null;w.ctx.queueMedia=()=>null;w.ctx.notifyQueue=()=>{};w.ctx.t=x=>x;
send({action:'toggle'});assert.equal(w.ctx.watchAutoStartFor,w.browser,'even an unanswered user toggle cancels deferred automatic startup');
w=world();w.api.maybeStartQueuePlayback(w.m,w.browser,w.global);const nextBrowser={},nextGlobal={};w.ctx.watchBrowser=nextBrowser;w.ctx.watchLease={browser:nextBrowser};w.ctx.queueGlobal=()=>nextGlobal;w.api.maybeStartQueuePlayback(w.m,nextBrowser,nextGlobal);assert.equal(w.calls.length,2,'new queue entry gets its own attempt');
w=world({enabled:false});w.api.maybeStartQueuePlayback(w.m,w.browser,w.global);assert.equal(w.calls.length,0);
w=world();w.api.maybeStartQueuePlayback(w.m,{},w.global);assert.equal(w.calls.length,0,'old browser ignored');w.api.maybeStartQueuePlayback(w.m,w.browser,{});assert.equal(w.calls.length,0,'old document ignored');
const match=actor.match(/case "playIfPausedAtStart":([\s\S]*?)\n\s*break;/);assert.ok(match,'actor implements play-only action');
const body=match[1];let plays=0,pauses=0;
const m={paused:true,currentTime:0,ended:false,ownerDocument:{},play(){plays++;return Promise.resolve()},pause(){pauses++},muted:false};
const run=vm.runInNewContext('(media, adShowingIn)=>{'+body+'}',{});
run(m,()=>false);assert.equal(plays,1);assert.equal(pauses,0);assert.equal(m.muted,false);
for(const patch of [{paused:false},{currentTime:2},{ended:true}]) {Object.assign(m,{paused:true,currentTime:0,ended:false},patch);run(m,()=>false);assert.equal(plays,1);}
Object.assign(m,{paused:true,currentTime:0,ended:false});run(m,()=>true);assert.equal(plays,1,'ads are not touched');
assert.doesNotMatch(body,/muted\s*=|\.pause\(/,'no mute or pause side effects');
assert.match(src,/maybeStartQueuePlayback\(media, browser, global\)/);
console.log('one-shot play-only autoplay fake safeguards passed');

// FAKE: actor can reject before activation/play because readiness changed between IPC reads.
// A bounded retry on a later clock sample must never override newer user input.
(async () => {
 let now = 1000, resolve, calls = 0, revokes = 0;
 const b={}, g={}, lease={browser:b}, session={};
 const m={browser:b,global:g,id:1,pageMediaKey:'key',currentSrc:'src',readyState:2,queueDocumentReady:true,paused:true,currentTime:0,ended:false,adShowing:false};
 const ctx={watchBrowser:b,watchLease:lease,watchAutoStartFor:null,watchAutoStartPending:null,watchAutoStartFlight:null,watchItems:[{}],watchIndex:0,
  queueGestureSession:session,queueSettings:{learned:false},Date:{now:()=>now},Services:{prefs:{getBoolPref:()=>true}},
  queueGlobal:()=>g,queueMedia:()=>m,queueSessionMatchesDocument:()=>true,queueVideoId:()=> 'aaaaaaaaaaa',queueRevokeSession(){revokes++},
  actorQuery(){calls++;return new Promise(r=>{resolve=r})}};
 const start=vm.runInNewContext('('+fn+')',ctx);
 const notReady={queueAutoIdentity:'not-requested',queueAutoActivation:'not-ready',queueAutoPlayResult:'not-requested',queueAutoRejection:'none'};
 start(m,b,g);assert.equal(calls,1);start(m,b,g);assert.equal(calls,1,'no duplicate request while actor reply is pending');
 resolve(notReady);await Promise.resolve();await Promise.resolve();start(m,b,g);
 assert.equal(calls,2,'actor not-ready before play should allow a bounded fresh-state retry');
 // Run the real transport's cancellation path while the second request is in flight.
 ctx.queueMedia=()=>null;ctx.notifyQueue=()=>{};ctx.t=x=>x;
 const send=vm.runInNewContext('('+functionBlock(src,'sendTransport').text+')',ctx);
 send({action:'seek',value:4});ctx.queueMedia=()=>m;
 resolve(notReady);await Promise.resolve();await Promise.resolve();start(m,b,g);
 assert.equal(calls,2,'an explicit seek while actor replies must win over a retry');
 assert.equal(revokes,0,'stale not-ready response after a seek must not revoke the running session');
 // Each actual transport path must invalidate a pending actor reply.
 for(const action of ['toggle','seek','mute','unmute','playMuted','volumeRelative']) {
  ctx.watchAutoStartFor=null;ctx.watchAutoStartPending=null;ctx.watchAutoStartFlight=null;calls=0;
  ctx.queueMedia=()=>m;start(m,b,g);ctx.queueMedia=()=>null;send({action,value:0});ctx.queueMedia=()=>m;
  resolve(notReady);await Promise.resolve();await Promise.resolve();start(m,b,g);
  assert.equal(calls,1,action+' must cancel in-flight readiness retry');
 }
 // Repeated preflight refusals are bounded across IPC, not ten attempts per reply.
 ctx.watchAutoStartFor=null;ctx.watchAutoStartPending=null;ctx.watchAutoStartFlight=null;calls=0;
 for(let i=0;i<10;i++){start(m,b,g);assert.equal(calls,i+1);resolve(notReady);await Promise.resolve();await Promise.resolve();}
 start(m,b,g);assert.equal(calls,10,'at most ten readiness samples across actor races');
 // Expired or replaced session cannot re-arm the retry.
 ctx.watchAutoStartFor=null;ctx.watchAutoStartPending=null;ctx.watchAutoStartFlight=null;calls=0;
 start(m,b,g);now+=20001;resolve(notReady);await Promise.resolve();await Promise.resolve();start(m,b,g);assert.equal(calls,1,'readiness deadline remains bounded');
 ctx.watchAutoStartFor=null;ctx.watchAutoStartPending=null;ctx.watchAutoStartFlight=null;calls=0;ctx.queueGestureSession=session;
 start(m,b,g);ctx.queueGestureSession={newer:true};resolve(notReady);await Promise.resolve();await Promise.resolve();start(m,b,g);assert.equal(calls,1,'a stale reply cannot retry under a newer session');
 console.log('fake actor readiness race retries without overriding user input');
})().catch(e=>{console.error(e);process.exitCode=1});
