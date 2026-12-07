'use strict';
// VQ-11.6b fake-only: the existing clock drives A-B, never another interval.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {functionBlock} = require('./helpers/source-blocks.cjs');
const src = fs.readFileSync('additional/video/ZentralVideoPreview.uc.js','utf8');
const lift = n => functionBlock(src,n).text;
let resolve, calls=[], notices=[];
const hit={id:1,browser:{},pageMediaKey:'k',currentSrc:'s'};
const scope={ queueMedia:()=>hit, actorQuery:(kind,data)=>{ calls.push(data); return new Promise(r=>resolve=r); },
 watchControls:()=>{}, notifyQueue:s=>notices.push(s), watchDiverged:()=>false, t:x=>x };
const api=vm.runInNewContext(`(() => {
 let watchItems=[{}], watchIndex=0, watchLease={}, watchBrowser=hit.browser, watchMedia=hit;
 let watchState={time:10,live:false,adShowing:false}, queueLoopState=null;
 ${lift('queueLoopMark')} ${lift('queueLoopTick')}
 return {mark:queueLoopMark,tick:queueLoopTick, get state(){return queueLoopState},
  time(t){watchState.time=t}, ad(v){watchState.adShowing=v}, swap(){watchItems=[{}]}, get entry(){return watchItems[0]} };
})()`,{...scope, hit});
(async()=>{
 assert.equal(api.mark(),true); assert.equal(api.state.a,10); api.time(9); assert.equal(api.mark(),false,'B must be after A');
 api.time(20); assert.equal(api.mark(),true); assert.equal(api.state.b,20);
 assert.equal(api.tick({currentTime:19,paused:false}),false); assert.equal(calls.length,0);
 assert.equal(api.tick({currentTime:20,paused:false}),true); assert.equal(calls[0].action,'loopSeek'); assert.equal(calls[0].end,20); assert.equal(calls[0].value,10);
 assert.equal(api.tick({currentTime:21,paused:false}),true); assert.equal(calls.length,1,'one seek in flight');
 resolve({currentTime:10,looped:true}); await new Promise(setImmediate); assert.equal(api.state.seeking,false);
 assert.equal(api.tick({currentTime:21,paused:true,ended:false}),false,'a manual pause does not seek');
 assert.equal(api.tick({currentTime:21,paused:true,ended:true}),true,'loop wins over end-of-item advance');
 resolve(null); await new Promise(setImmediate); assert.equal(api.state,null,'failed seek disables the loop');
 api.time(10); api.mark(); api.time(20); api.mark();
 assert.equal(api.tick({currentTime:21,paused:false,adShowing:true}),false,'ad clock never loops');
 assert.equal(api.tick({currentTime:21,paused:false,live:true}),false); assert.equal(api.state,null,'live stream clears the VOD loop');
 api.time(10); api.mark(); api.time(20); api.mark();
 api.swap(); assert.equal(api.tick({currentTime:21,paused:false}),false,'loop cannot follow another entry');
 api.time(5); assert.equal(api.mark(),true); api.time(8); assert.equal(api.mark(),true); assert.equal(api.tick({currentTime:8,paused:false}),true);
 assert.equal(api.mark(),true); assert.equal(api.state,null,'third press clears the loop');
 resolve({currentTime:5,looped:true}); await new Promise(setImmediate); assert.equal(api.state,null,'late seek reply cannot restore a cleared loop');
 assert.match(lift('refreshQueueClock'), /queueLoopTick\(media\)/, 'the existing poll drives the loop');
 assert.match(lift('pollDelay'), /queueLoopState/, 'hidden active loop uses the existing one-second poll');
 assert.match(lift('detachTransport'), /queueLoopState = null/, 'closing or changing the player clears it');
 assert.match(lift('buildWatchCard'), /queueLoopMark\(\)/, 'button drives marking');
 console.log('VQ-11.6b fake-only A-B loop passed');
})().catch(e=>{console.error(e);process.exitCode=1});
