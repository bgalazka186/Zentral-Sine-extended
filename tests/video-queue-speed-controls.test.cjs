'use strict';
// VQ-11.6a, fake-only: bounded steps and asynchronous player ownership.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {functionBlock} = require('./helpers/source-blocks.cjs');
const src = fs.readFileSync(process.env.AUTOPLAY_CONTROL_SOURCE || 'additional/video/ZentralVideoPreview.uc.js','utf8');
const lift = name => functionBlock(src,name).text;
let resolve, requests=[], learned=[], notices=[];
const lease = {}, hit={id:1,browser:{},pageMediaKey:'k',currentSrc:'s'};
const autoBrowser={}, autoFlight={};
const ctx={watchBrowser:autoBrowser,watchAutoStartFor:null,watchAutoStartFlight:autoFlight,watchLease:lease, watchState:{rate:1}, queueMedia:()=>hit,
 actorQuery: (kind, body) => { requests.push({kind,body}); return new Promise(r => resolve=r); },
 queueSettingsLearnReply: data => learned.push(data.playbackRate), watchControls:()=>{}, notifyQueue:x=>notices.push(x), t:x=>x};
const api=vm.runInNewContext(`(() => { let queueRatePending = null, queueVolumePending = null, settingsSettle = null; ${lift('queueRateStep')}; return {step:queueRateStep, get pending(){return !!queueRatePending}}; })()`,ctx);
(async()=>{
 assert.equal(api.step(1),true); assert.equal(ctx.watchAutoStartFor,autoBrowser,'manual speed choice retires autoplay'); assert.equal(ctx.watchAutoStartFlight,null,'manual speed cancels in-flight readiness reply'); assert.equal(requests[0].body.action,'setRate'); assert.equal(requests[0].body.value,1.25);
 assert.equal(api.step(1),false,'rapid second press cannot race the first');
 resolve({playbackRate:1.25,selfActionAt:1}); await new Promise(setImmediate);
 assert.equal(ctx.watchState.rate,1.25); assert.deepEqual(learned,[1.25]);
 ctx.watchState.rate=1.9; assert.equal(api.step(1),true); assert.equal(requests[1].body.value,2,'upper bound');
 resolve({playbackRate:2,selfActionAt:2}); await new Promise(setImmediate);
 assert.equal(api.step(1),false,'cannot exceed upper bound');
 ctx.watchState.rate=.5; assert.equal(api.step(-1),false,'cannot fall below lower bound');
 assert.equal(api.step(0),false,'invalid direction');
 ctx.watchState.rate=1; assert.equal(api.step(-1),true); ctx.watchLease={};
 resolve({playbackRate:.75,selfActionAt:3}); await new Promise(setImmediate);
 assert.equal(ctx.watchState.rate,1,'old player reply cannot change the new queue');
 ctx.watchLease=lease; assert.equal(api.step(1),true); resolve(null); await new Promise(setImmediate);
 assert.equal(api.pending,false,'refusal releases the in-flight guard'); assert.equal(notices.at(-1),'The player refused that control');
 const card=lift('buildWatchCard'), controls=lift('watchControls');
 assert.match(card,/queueRateStep\(-1\)/); assert.match(card,/queueRateStep\(1\)/);
 assert.match(card,/const rateLabel = el\('span','zvp-queue-rate'\); rateLabel.hidden = true;[\s\S]*?head\.append\(rateLabel\)/, 'only the new leaf is inserted into the head');
 assert.equal((card.match(/rateLabel\.append|rateLabel\.appendChild|rateLabel\.replaceChildren/g) || []).length,0,'the new leaf never receives a browser subtree');
 assert.match(controls,/rateLabel/); assert.match(src,/queueRatePending = null/);
 console.log('VQ-11.6a fake-only speed control passed');
})().catch(e=>{console.error(e);process.exitCode=1});
