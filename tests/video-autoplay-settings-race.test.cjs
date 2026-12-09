'use strict';
// Fake actor ordering only: no claim about provider readiness or playback.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const src=fs.readFileSync(process.env.AUTO_SETTINGS_SOURCE || 'additional/video/ZentralVideoPreview.uc.js','utf8');
const names=['queuePlayerLive','queueSettingsLearn','queueSettingsWanted','queueSettingsApply','maybeStartQueuePlayback'];
const browser={},global={},lease={browser},resolvers=[];let auto=0;
const m={id:2,pageMediaKey:'key',currentSrc:'src',readyState:2,queueDocumentReady:true,paused:true,ended:false,currentTime:0,adShowing:false,muted:false,volume:0.4,playbackRate:1,selfActionAt:100};
const ctx={watchBrowser:browser,watchLease:lease,watchMedia:m,watchAutoStartFor:null,watchAutoStartPending:null,watchItems:[{}],watchIndex:0,
 settingsAnswered:new Set([2]),settingsApplied:new Set(),settingsSettle:null,queueSettings:{learned:true,seededFrom:1,volume:0.4,muted:false,rate:1},
 queueGlobal:()=>global,queueMedia:()=>m,Services:{prefs:{getBoolPref:()=>true}},actorQuery(name,payload){if(payload.action==='playIfPausedAtStart'){auto++;return Promise.resolve(null)}return new Promise((resolve,reject)=>resolvers.push({resolve,reject}));}};
const f=vm.runInNewContext(names.map(n=>functionBlock(src,n).text).join('\n')+';({queueSettingsApply,queueSettingsLearn,maybeStartQueuePlayback})',ctx);
(async()=>{
 assert.equal(f.queueSettingsApply(m),true);f.queueSettingsLearn(m);f.maybeStartQueuePlayback(m,browser,global);
 assert.equal(auto,0,'a pre-acknowledgement sample cannot permit automatic play');
 resolvers[1].resolve({selfActionAt:90});await Promise.resolve();await Promise.resolve();f.queueSettingsLearn(m);f.maybeStartQueuePlayback(m,browser,global);
 assert.equal(auto,0,'one of two setting acknowledgements cannot permit automatic play');
 resolvers[0].resolve({selfActionAt:100});await Promise.resolve();await Promise.resolve();f.queueSettingsLearn(m);f.maybeStartQueuePlayback(m,browser,global);
 assert.equal(auto,1,'all acknowledged writes and a fresh sample permit one attempt');
 // Rejection must retire autoplay but must not freeze later volume learning.
 ctx.watchAutoStartFor=null;ctx.watchAutoStartPending=null;ctx.settingsApplied.clear();resolvers.length=0;
 assert.equal(f.queueSettingsApply(m),true);resolvers[0].reject(new Error('refused'));resolvers[1].resolve({selfActionAt:101});
 await Promise.resolve();await Promise.resolve();await Promise.resolve();f.queueSettingsLearn({...m,selfActionAt:101});
 f.maybeStartQueuePlayback(m,browser,global);assert.equal(auto,1,'a refused settings write retires automatic start');
 assert.equal(ctx.settingsSettle,null,'failed settings write does not freeze future learning');
 console.log('fake out-of-order settings writes block automatic start until settled');
})().catch(e=>{console.error(e);process.exitCode=1});
