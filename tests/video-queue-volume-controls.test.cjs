'use strict';
// FAKE-SUBSET: async actor requests and wheel routing; remote Gecko event delivery is not modelled.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const src=fs.readFileSync(process.env.AUTOPLAY_CONTROL_SOURCE || 'additional/video/ZentralVideoPreview.uc.js','utf8');
const lift=n=>functionBlock(src,n).text;
let resolve, requests=[],learned=[],notice=[], enabled=true, clock=10000;
const lease={},hit={id:7,browser:{},pageMediaKey:'k',currentSrc:'s'};
const autoBrowser={}, autoFlight={};
const ctx={watchBrowser:autoBrowser,watchAutoStartFor:null,watchAutoStartFlight:autoFlight,Date:{now:()=>clock},Services:{prefs:{getBoolPref:()=>enabled}},watchLease:lease,watchState:{volume:.5,muted:false},queueMedia:()=>hit,
 actorQuery:(kind,body)=>{requests.push(body);return new Promise(r=>resolve=r)},queueSettingsLearnReply:r=>learned.push(r.volume),
 watchControls:()=>{},notifyQueue:x=>notice.push(x),t:x=>x};
const api=vm.runInNewContext(`(()=>{let queueVolumePending=null,queueRatePending=null,queueVolumeUntil=0,settingsSettle=null; ${lift('queueVolumeStep')} ${lift('queueVolumeWheel')}; return {step:queueVolumeStep,wheel:queueVolumeWheel,get pending(){return queueVolumePending},get until(){return queueVolumeUntil},set ratePending(value){queueRatePending=value}}})()`,ctx);
const event=(opts={})=>Object.assign({deltaY:-20,altKey:false,ctrlKey:false,metaKey:false,shiftKey:false,defaultPrevented:false,target:{closest:()=>null},preventDefault(){this.claimed=true},stopPropagation(){}},opts);
(async()=>{
 let e=event();enabled=false;api.wheel(e);assert.equal(requests.length,0,'default-off preference does not steal scroll');assert.ok(!e.claimed);
 enabled=true; e=event({ctrlKey:true});api.wheel(e);assert.equal(requests.length,0,'browser zoom gestures stay native');
 e=event({deltaX:50});api.wheel(e);assert.equal(requests.length,0,'horizontal scrolling stays native');
 e=event({target:{closest:()=>({})}});api.wheel(e);assert.equal(requests.length,0,'interactive controls and playlist retain their wheel');
 api.ratePending={}; e=event(); api.wheel(e); assert.ok(!e.claimed,'a rate write prevents a concurrent volume write'); api.ratePending=null;
 e=event();api.wheel(e);assert.equal(ctx.watchAutoStartFor,autoBrowser,'manual volume choice retires autoplay');assert.equal(ctx.watchAutoStartFlight,null,'manual volume cancels an in-flight readiness reply');assert.equal(e.claimed,true);assert.equal(requests[0].action,'setVolume');assert.equal(requests[0].value,.55);
 assert.equal(api.step(1),false,'a pending write cannot race another');
 resolve({volume:.55,muted:false,selfActionAt:12});await new Promise(setImmediate);
 assert.equal(ctx.watchState.volume,.55);assert.deepEqual(learned,[.55]);assert.ok(api.until>clock,'level is shown temporarily');
 ctx.watchState.volume=.98;assert.equal(api.step(1),true);assert.equal(requests[1].value,1,'volume clamps to one');resolve({volume:1,muted:false});await new Promise(setImmediate);
 assert.equal(api.step(1),false,'the upper bound does not swallow scroll');
 ctx.watchState.volume=.5;assert.equal(api.step(-1),true);ctx.watchLease={};resolve({volume:.45,muted:false});await new Promise(setImmediate);assert.equal(ctx.watchState.volume,.5,'stale reply cannot change a new player');
 ctx.watchLease=lease;assert.equal(api.step(-1),true);resolve(null);await new Promise(setImmediate);assert.equal(api.pending,null);assert.equal(notice.at(-1),'The player refused that control');
 const card=lift('buildWatchCard'),controls=lift('watchControls'),detach=lift('detachTransport');
 assert.match(card,/addEventListener\('wheel', queueVolumeWheel, \{ passive: false \}\)/,'one wheel listener belongs to the card');
 assert.match(card,/sendTransport\(\{ action:'mute' \}\)/,'volume icon uses the existing mute actor action');
 assert.match(card,/head\.append\(volumeLabel\)/,'only a new label leaf is inserted');
 assert.match(controls,/queueVolumeUntil/);assert.match(detach,/queueVolumePending = null/);assert.match(detach,/queueVolumeUntil = 0/);
 const settings=JSON.parse(fs.readFileSync('additional/video/settings.json','utf8')); const setting=settings.schema.find(row=>row.property==='zen.workspace.zentral.video_preview.queue_volume_wheel'); assert.equal(setting.defaultValue,false,'volume wheel is opt-in');
 console.log('VQ-12.6 fake-only volume control passed');
})().catch(e=>{console.error(e);process.exitCode=1});
