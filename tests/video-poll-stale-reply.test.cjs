'use strict';
// FAKE-SUBSET: deferred actor replies and poll ownership; no Gecko timing claim.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const root=process.env.VQ_POLL_ROOT || path.resolve(__dirname,'..');
const src=fs.readFileSync(path.join(root,'additional/video/ZentralVideoPreview.uc.js'),'utf8');
(async()=>{
 const requests=[], notices=[], paints=[];
 const a={},b={},la={browser:a},lb={browser:b}, ga={},gb={};
 const ctx={watchBrowser:a,watchLease:la,watchPollBusy:false,watchPollCount:0,watchClockFailures:0, global:ga, queueGlobal:()=>ctx.global,
  actorQuery:()=>new Promise((resolve,reject)=>requests.push({resolve,reject})),
  recordAutoplay:()=>{},announceEntryState:()=>{},watchControls:()=>paints.push(1)};
 const api=vm.runInNewContext(functionBlock(src,'refreshQueueClock').text+'\n({refreshQueueClock})',ctx);
 const drain=async()=>{for(let i=0;i<5;i++)await Promise.resolve()};
 api.refreshQueueClock(); assert.equal(requests.length,1);
 ctx.watchPollBusy=false;ctx.watchBrowser=b;ctx.watchLease=lb; api.refreshQueueClock(); assert.equal(requests.length,2);
 requests[0].resolve(null); await drain(); api.refreshQueueClock();
 assert.equal(requests.length,2,'old resolved read cannot unlock newer player poll');
 assert.equal(ctx.watchPollCount,0,'old read does not advance new player diagnostics');
 requests[1].resolve(null); await drain(); assert.equal(ctx.watchPollBusy,false,'current read releases poll guard');
 assert.equal(ctx.watchPollCount,1,'current missing read still records diagnostics');
 api.refreshQueueClock(); assert.equal(requests.length,3);
 ctx.watchPollBusy=false; api.refreshQueueClock(); assert.equal(requests.length,4);
 requests[2].reject(Error('stale')); await drain(); api.refreshQueueClock();
 assert.equal(requests.length,4,'old rejected read cannot unlock a newer read on the same lease');
 assert.equal(ctx.watchClockFailures,0,'old rejection cannot mark current player stalled');
 requests[3].reject(Error('current')); await drain();
 assert.equal(ctx.watchPollBusy,false,'current rejection releases poll guard');
 assert.equal(ctx.watchClockFailures,1,'current rejection still records a clock failure');
 assert.ok(paints.length>0,'current response updates the card'); assert.equal(notices.length,0);
 ctx.watchClockFailures=0; api.refreshQueueClock(); assert.equal(requests.length,5);
 ctx.global=gb; requests[4].resolve(null); await drain();
 assert.equal(ctx.watchPollCount,1,'old document response cannot update current document diagnostics');
 assert.equal(ctx.watchPollBusy,false,'old document response releases its own poll guard');
 api.refreshQueueClock(); assert.equal(requests.length,6);
 ctx.global=ga; requests[5].reject(Error('previous document')); await drain();
 assert.equal(ctx.watchClockFailures,0,'old document rejection cannot mark new document stalled');
 api.refreshQueueClock(); requests[6].resolve(null); await drain();
 assert.equal(ctx.watchPollCount,2,'current document response is still processed');
 console.log('fake-only stale poll ownership passed');
})().catch(error=>{console.error(error);process.exitCode=1});
