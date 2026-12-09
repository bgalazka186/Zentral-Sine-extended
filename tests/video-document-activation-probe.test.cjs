'use strict';
// Fake-only: read-only, current-document capability check, not proof Gecko exposes or accepts the method.
const assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const preview=fs.readFileSync(process.env.VIDEO_PROBE_PREVIEW||'additional/video/ZentralVideoPreview.uc.js','utf8');
const actor=fs.readFileSync(process.env.VIDEO_PROBE_ACTOR||'additional/video/content/ZentralVideoActor.sys.mjs','utf8');
const actorFn=functionBlock(actor,'documentActivationSupport').text;
const support=vm.runInNewContext('('+actorFn+')', {validMediaRequest:(m,p)=>m.isConnected && p.currentSrc===m.currentSrc && p.pageMediaKey==='key'});
let invoked=0;const doc={notifyUserGestureActivation(){invoked++},hasBeenUserGestureActivated:false};
const media={ownerDocument:doc,isConnected:true,currentSrc:'source'};
assert.deepEqual(JSON.parse(JSON.stringify(support(doc,media,{pageMediaKey:'key',currentSrc:'source'}))),{available:true,activated:false});assert.equal(invoked,0,'checking availability never grants activation');
assert.equal(support(doc,media,{pageMediaKey:'key',currentSrc:'other'}),null,'stale identity refused');
assert.equal(support({},media,{pageMediaKey:'key',currentSrc:'source'}),null,'foreign document refused');
const absent={};assert.deepEqual(JSON.parse(JSON.stringify(support(absent,{...media,ownerDocument:absent},{pageMediaKey:'key',currentSrc:'source'}))),{available:false,activated:null});
assert.match(actor,/message\.name === "ActivationSupport"/,'read-only actor request exists');
const queueFn=functionBlock(preview,'queueActivationSupport').text;
async function run(){
 const browser={},global={},lease={},hit={id:1,browser,global,pageMediaKey:'key',currentSrc:'source'};let resolve;
 const ctx={watchBrowser:browser,watchLease:lease,queueGlobal:()=>global,queueMedia:()=>hit,actorQuery:(name,data)=>{assert.equal(name,'ActivationSupport');assert.equal(data.id,1);return new Promise(r=>{resolve=r})}};
 const api=vm.runInNewContext('('+ 'async '+queueFn+')',ctx);
 let p=api();resolve({available:true,activated:false});assert.deepEqual(JSON.parse(JSON.stringify(await p)),{available:true,activated:false});
 p=api();ctx.watchLease={};resolve({available:true,activated:true});assert.equal(await p,null,'player replacement invalidates late answer');
 p=api();ctx.queueMedia=()=>({...hit,currentSrc:'new'});resolve({available:true,activated:true});assert.equal(await p,null,'identity changes invalidate late answer');
 console.log('fake actor activation support is read-only and ownership-guarded');
}
run().catch(e=>{console.error(e);process.exitCode=1});
