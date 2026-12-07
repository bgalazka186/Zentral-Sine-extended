'use strict';
// FAKE-SUBSET: models the actor's live flag and zero duration; not real provider behavior.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {functionBlock}=require('../helpers/source-blocks.cjs');
const src=fs.readFileSync('additional/video/ZentralVideoPreview.uc.js','utf8');
const get=n=>functionBlock(src,n).text;
function world({limit=1,skip=0,live=true,ad=false,autoplay='playing',last=false}={}) {
 let now=10000; const item={watched:true}, other={};
 const scope={Date:{now:()=>now},Number,Math,disposed:false,watchBrowser:{},watchLease:{},watchState:{live,duration:0,time:40,adShowing:ad},
  watchClockFailures:0, WATCH_CLOCK_FAILURES:5, watchAutoplay:{result:autoplay},watchPollCount:9,watchOpenedAt:10000,
  PROVIDER_ERROR_CLASSES:['unavailable','age','embedding-disabled','private','region','unknown'],
  PROVIDER_ERROR_PERMANENT:new Set(['unavailable','private','embedding-disabled']),watchItems:last?[item]:[item,other],watchIndex:0,
  watchFailedSkipFor:null,watchFailedSkipAt:0,queueAdvanceTarget:null,listRevision:0,
  Services:{prefs:{getIntPref:(key)=>key.endsWith('live_max_minutes')?limit:skip}}, t:x=>x,
  queueAdvanceChain:i=>{scope.moved=i;return true},notifyQueue:m=>scope.notice=m,watchControls:()=>{},unloadWatch:()=>{scope.unloaded=true}};
 const names=['queueLiveLimitSeconds','watchClockGaveUp','providerErrorPermanent','providerErrorKind','entryState','entryStateFailed','entryStateNotice','queueSkipFailedSeconds','markEntrySkipped','maybeSkipFailed'];
 const api=vm.runInNewContext(names.map(get).join('\n')+'\n({entryState,maybeSkipFailed})',scope);
 return {scope,api,item, advance:n=>{now+=n}};
}
let a=world(); assert.equal(a.api.entryState().kind,'live','actor live flag is honored even when duration is zero');
a.advance(60000); assert.equal(a.api.entryState().kind,'failed:live-expired','live limit expires at its deadline');
assert.equal(a.api.maybeSkipFailed(),true,'live limit advances independently of failure skip preference');
assert.equal(a.scope.moved,1); assert.equal(a.item.skipped,true); assert.equal(a.item.watched,false);
assert.equal(a.api.maybeSkipFailed(),false,'entry advances only once');
a=world(); a.scope.watchState.time=0; assert.equal(a.api.entryState().kind,'live','live at zero is not an unreachable VOD');
a=world({limit:0}); a.advance(600000); assert.equal(a.api.entryState().kind,'live','zero keeps a live stream indefinitely'); assert.equal(a.api.maybeSkipFailed(),false);
a=world({ad:true}); a.advance(60000); assert.equal(a.api.entryState().kind,'ad'); assert.equal(a.api.maybeSkipFailed(),false,'ads do not trigger an advance');
a=world({live:false}); a.advance(60000); assert.notEqual(a.api.entryState().kind,'failed:live-expired','unknown VOD duration is not a live stream');
a=world({autoplay:'paused-at-start'}); a.advance(60000); assert.equal(a.api.entryState().kind,'paused-at-start','blocked autoplay remains actionable');
a=world({last:true}); a.advance(60000); a.api.maybeSkipFailed(); assert.equal(a.scope.unloaded,true,'last expired live player is unloaded without closing the queue'); assert.match(a.scope.notice,/limit/i);
a=world(); a.advance(60000); a.scope.queueAdvanceTarget={}; assert.equal(a.api.maybeSkipFailed(),false,'pending countdown retains control');
// Exercise the actual poll callback: it must copy the actor flag before asking the skip rule.
(async () => {
 const w=world(); const c=w.scope; w.advance(60000);
 Object.assign(c, {watchPollBusy:false,watchMedia:null,watchEnded:false,watchState:{time:0,duration:0,paused:false,live:false},
  actorQuery:()=>Promise.resolve({id:1,live:true,duration:0,currentTime:10,paused:false,ended:false}),
  carryUserActivation:()=>{},recordAutoplay:()=>{},queueSettingsLearn:()=>{},queueSettingsApply:()=>{},queueStartMuteApply:()=>{},
  queueLearnDuration:()=>{},watchDiverged:()=>false,queueLoopTick:()=>false,
  window:{ZentralMediaPlayer:{markLive:()=>{},checkpoint:()=>{throw Error('live checkpoint forbidden')}}},
  schedulePoll:()=>{},announceEntryState:()=>{},queueLearnTitle:()=>{}});
 c.maybeSkipFailed=w.api.maybeSkipFailed;
 vm.runInNewContext(get('refreshQueueClock')+'\nrefreshQueueClock()',c);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(c.moved,1,'the real poll advances after receiving an actor live flag');
 assert.equal(w.item.skipped,true,'poll marks the expired entry');
 console.log('VQ-5.3 fake-only live time limit passed');
})().catch(e=>{console.error(e);process.exitCode=1});
