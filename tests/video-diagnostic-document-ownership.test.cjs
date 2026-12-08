'use strict';
// FAKE-SUBSET: asynchronous diagnostic answers should not describe a replacement player.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {functionBlock,balanced}=require('./helpers/source-blocks.cjs');
const root=process.env.VQ_DIAG_ROOT||path.resolve(__dirname,'..');
const source=fs.readFileSync(path.join(root,'additional/video/ZentralVideoPreview.uc.js'),'utf8');
const property=name=>{const at=source.indexOf(name+': async (');assert.ok(at>=0);const brace=source.indexOf('=> {',at)+3;return source.slice(at,balanced(source,brace));};
const browser={browsingContext:{currentWindowGlobal:{}}},lease={browser},pending=[];
const ctx={watchBrowser:browser,watchLease:lease,watchMedia:{browser,global:browser.browsingContext.currentWindowGlobal,id:1,pageMediaKey:'key',currentSrc:'src'},
 actorQuery:(name,data)=>new Promise((resolve,reject)=>pending.push({name,data,resolve,reject})),Date,Number,Math};
const api=vm.runInNewContext(functionBlock(source,'queueGlobal').text+'\n'+functionBlock(source,'queueMedia').text+
 '\n({'+property('inspectQueueMedia')+','+property('probeSeek')+'})',ctx);
const media=time=>({kind:'video',id:1,currentTime:time,duration:100,readyState:4,paused:false,videoWidth:100});
const drain=async()=>{for(let i=0;i<5;i++)await Promise.resolve()};
const navigate=()=>{browser.browsingContext.currentWindowGlobal={};};
const newRead=()=>{ctx.watchMedia={...ctx.watchMedia,global:browser.browsingContext.currentWindowGlobal};};
(async()=>{
 let p=api.inspectQueueMedia();navigate();newRead();pending[0].resolve([media(9)]);let result=await p;
 assert.equal(result.found,false,'inspection from an old document must not be reported as the current player');
 p=api.inspectQueueMedia();pending[1].resolve([media(10)]);result=await p;
 assert.equal(result.found,true,'current inspection remains available');assert.equal(result.time,10);
 p=api.probeSeek(20);navigate();newRead();pending[2].resolve({currentTime:20});await drain();
 assert.equal(pending.length,3,'old seek must not query the replacement document');result=await p;
 assert.equal(result.ok,false,'a seek interrupted by document replacement is not a pass');
 p=api.probeSeek(20);pending[3].resolve({currentTime:20});await drain();assert.equal(pending[4].name,'List');
 navigate();newRead();pending[4].resolve([media(20)]);result=await p;
 assert.equal(result.ok,false,'old readback cannot be attributed to the replacement document');
 p=api.probeSeek(20);pending[5].resolve(null);await drain();pending[6].resolve([media(20)]);result=await p;
 assert.equal(result.ok,false,'a refused seek cannot pass merely because the clock already matches');
 p=api.probeSeek(20);pending[7].resolve({currentTime:20});await drain();pending[8].resolve([media(20)]);result=await p;
 assert.equal(result.ok,true,'a current answered seek with matching readback passes');
 console.log('fake diagnostic actor-document ownership passed');
})().catch(error=>{console.error(error);process.exitCode=1});
