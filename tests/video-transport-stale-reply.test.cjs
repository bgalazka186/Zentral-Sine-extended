'use strict';
// FAKE-SUBSET: async control reply ownership; actual provider/Gecko delivery remains unverified.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const src=fs.readFileSync('additional/video/ZentralVideoPreview.uc.js','utf8');
(async()=>{
  const pending=[], notices=[], learned=[], states=[];
  const firstBrowser={}, secondBrowser={}, firstLease={browser:firstBrowser}, secondLease={browser:secondBrowser};
  let hit={browser:firstBrowser,id:1,pageMediaKey:'first',currentSrc:'first'};
  const ctx={watchBrowser:firstBrowser,watchLease:firstLease,watchState:{time:0,duration:100,paused:true,muted:false},
    queueMedia:()=>hit,watchControls:()=>states.push('paint'),notifyQueue:value=>notices.push(value),t:value=>value,
    queueSettingsLearnReply:value=>learned.push(value),
    actorQuery:()=>new Promise((resolve,reject)=>pending.push({resolve,reject}))};
  const api=vm.runInNewContext(functionBlock(src,'sendTransport').text+'\n({sendTransport})',ctx);
  assert.equal(api.sendTransport({action:'toggle'}),true); assert.equal(ctx.watchState.paused,false,'current action stays optimistic');
  ctx.watchBrowser=secondBrowser; ctx.watchLease=secondLease; hit={browser:secondBrowser,id:2,pageMediaKey:'second',currentSrc:'second'};
  ctx.watchState={time:5,duration:50,paused:true,muted:false}; states.length=0;
  pending[0].resolve({currentTime:99,duration:100,paused:false,muted:true,volume:0});
  await Promise.resolve(); await Promise.resolve();
  assert.equal(ctx.watchState.time,5,'old reply cannot overwrite the next player clock');
  assert.equal(ctx.watchState.paused,true,'old reply cannot overwrite next player pause state');
  assert.equal(ctx.watchState.muted,false,'old reply cannot mute the next player');
  assert.equal(learned.length,0,'old reply cannot poison session settings'); assert.equal(states.length,0,'old reply does not repaint');
  assert.equal(api.sendTransport({action:'toggle'}),true);
  pending[1].resolve({currentTime:8,paused:false,volume:0.7}); await Promise.resolve(); await Promise.resolve();
  assert.equal(ctx.watchState.time,8,'current reply still updates the clock');
  assert.equal(learned.length,1,'current reply still feeds session settings');
  api.sendTransport({action:'toggle'}); ctx.watchLease={browser:secondBrowser};
  pending[2].resolve(null); await Promise.resolve(); await Promise.resolve();
  assert.equal(notices.length,0,'stale refusal cannot show on a later lease');
  api.sendTransport({action:'toggle'}); ctx.watchBrowser={}; ctx.watchLease={};
  pending[3].reject(Error('old failure')); await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  assert.equal(notices.length,0,'stale rejection cannot show on a later player');
  ctx.watchBrowser=secondBrowser; ctx.watchLease=secondLease;
  api.sendTransport({action:'toggle'}); pending[4].resolve(null); await Promise.resolve(); await Promise.resolve();
  assert.equal(notices.length,1,'current refusal still notifies');
  api.sendTransport({action:'toggle'}); pending[5].reject(Error('current failure'));
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  assert.equal(notices.length,2,'current rejection still notifies');
  api.sendTransport({action:'toggle'});
  hit={browser:secondBrowser,id:3,pageMediaKey:'third',currentSrc:'third'}; ctx.watchState.time=11;
  pending[6].resolve({currentTime:99,volume:0.1}); await Promise.resolve(); await Promise.resolve();
  assert.equal(ctx.watchState.time,11,'old media reply cannot overwrite a new media element on the same lease');
  assert.equal(learned.length,1,'old media reply cannot change session settings');
  api.sendTransport({action:'toggle'});
  hit={...hit}; pending[7].resolve({currentTime:12}); await Promise.resolve(); await Promise.resolve();
  assert.equal(ctx.watchState.time,12,'same media can be redescribed without losing its reply');
  console.log('fake-only stale transport reply guard passed');
})().catch(error=>{console.error(error);process.exitCode=1;});
