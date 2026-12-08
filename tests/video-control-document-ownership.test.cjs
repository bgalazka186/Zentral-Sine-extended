'use strict';
// FAKE-SUBSET: remote control targets belong to an actor document, not just a browser-local numeric ID.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const root=process.env.VQ_CONTROL_ROOT||path.resolve(__dirname,'..');
const src=fs.readFileSync(path.join(root,'additional/video/ZentralVideoPreview.uc.js'),'utf8');
const browser={browsingContext:{currentWindowGlobal:{}}}, lease={browser}, entry={};
const pending=[], notices=[], learned=[];
const ctx={watchBrowser:browser,watchLease:lease,watchMedia:{browser,id:1,pageMediaKey:'key',currentSrc:'source',global:browser.browsingContext.currentWindowGlobal},
 watchState:{time:5,paused:true,muted:false,rate:1,volume:.5}, watchItems:[entry],watchIndex:0,
 queueRatePending:null,queueVolumePending:null,queueVolumeUntil:0,settingsSettle:null,queueLoopState:{entry,lease,a:1,b:10,seeking:false},
 actorQuery:(name,data)=>new Promise((resolve,reject)=>pending.push({resolve,reject,data})),
 watchControls(){},queueSettingsLearnReply(data){learned.push(data)},notifyQueue(msg){notices.push(msg)},watchDiverged:()=>false,t:x=>x,Date};
const names=['queueGlobal','queueMedia','sendTransport','queueRateStep','queueVolumeStep','queueLoopTick'];
const api=vm.runInNewContext(names.map(n=>functionBlock(src,n).text).join('\n')+'\n({queueMedia,sendTransport,queueRateStep,queueVolumeStep,queueLoopTick})',ctx);
const drain=async()=>{for(let i=0;i<8;i++)await Promise.resolve()};
function navigate(){browser.browsingContext.currentWindowGlobal={};}
function newRead(){ctx.watchMedia={...ctx.watchMedia,global:browser.browsingContext.currentWindowGlobal};}
(async()=>{
 assert.equal(api.sendTransport({action:'toggle'}),true); assert.equal(pending.length,1);
 navigate(); assert.equal(api.queueMedia(),null,'old media descriptor is not a target after document navigation');
 assert.equal(api.sendTransport({action:'toggle'}),false,'stale descriptor cannot send a command into a new document');
 newRead(); ctx.watchState.time=5; pending[0].resolve({currentTime:90,volume:.1}); await drain();
 assert.equal(ctx.watchState.time,5,'old document transport reply cannot overwrite the new clock');
 assert.equal(learned.length,0,'old transport reply cannot change current session');
 assert.equal(api.sendTransport({action:'toggle'}),true); pending[1].resolve({currentTime:6,volume:.6}); await drain();
 assert.equal(ctx.watchState.time,6,'current document transport reply is accepted');
 assert.equal(learned.length,1);
 assert.equal(api.queueRateStep(1),true); navigate();newRead();pending[2].resolve({playbackRate:1.25,selfActionAt:5});await drain();
 assert.equal(ctx.watchState.rate,1,'old document speed reply is ignored');
 assert.equal(api.queueRateStep(1),true);pending[3].resolve({playbackRate:1.25,selfActionAt:6});await drain();
 assert.equal(ctx.watchState.rate,1.25,'current document speed reply is accepted');
 ctx.watchState.volume=.5; // The new document's latest clock read reports its current volume.
 assert.equal(api.queueVolumeStep(1),true);navigate();newRead();pending[4].resolve({volume:.55,muted:false,selfActionAt:7});await drain();
 assert.equal(ctx.watchState.volume,.5,'old document volume reply is ignored');
 assert.equal(api.queueVolumeStep(1),true);pending[5].resolve({volume:.55,muted:false,selfActionAt:8});await drain();
 assert.equal(ctx.watchState.volume,.55,'current document volume reply is accepted');
 assert.equal(api.queueLoopTick({currentTime:10,paused:false}),true);navigate();newRead();pending[6].resolve({currentTime:1,looped:true});await drain();
 assert.equal(ctx.watchState.time,6,'old document loop reply cannot overwrite the new clock');
 assert.equal(api.sendTransport({action:'toggle'}),true); navigate();newRead();pending[7].reject(Error('old document'));await drain();
 assert.equal(notices.length,1,'old document rejection is not shown on the new player');
 assert.equal(api.sendTransport({action:'toggle'}),true);pending[8].reject(Error('current document'));await drain();
 assert.equal(notices.length,2,'current document rejection still reports refusal');
 assert.equal(notices.length,2,'only the stale-target command and current refusal notify');
 console.log('fake document-scoped transport, speed, volume and loop replies passed');
})().catch(error=>{console.error(error);process.exitCode=1;});
