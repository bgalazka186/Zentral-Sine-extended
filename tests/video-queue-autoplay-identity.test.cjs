'use strict';
// FAKE ONLY: provider DOM API availability, Gecko behavior and audible output are unverified.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const actor=fs.readFileSync(process.env.QUEUE_IDENTITY_ACTOR || 'additional/video/content/ZentralVideoActor.sys.mjs','utf8');
const src=fs.readFileSync('additional/video/ZentralVideoPreview.uc.js','utf8');
const identity=vm.runInNewContext('('+functionBlock(actor,'queueYouTubeIdentity').text+')',{URL});
const id='aaaaaaaaaaa';let videoUrl='https://www.youtube.com/watch?v='+id,contains=true,calls=0;
const media={},player={contains:()=>contains,getVideoUrl(){calls++;return videoUrl}},doc={location:{hostname:'www.youtube-nocookie.com',pathname:'/embed/'+id},getElementById:()=>player};
assert.equal(identity(doc,media,id),'match');assert.equal(calls,1);
videoUrl='https://www.youtube.com/watch?v=bbbbbbbbbbb';assert.equal(identity(doc,media,id),'mismatch');
videoUrl='https://untrusted.example/watch?v='+id;assert.equal(identity(doc,media,id),'unknown');
videoUrl='https://www.youtube.com/watch?v='+id;contains=false;assert.equal(identity(doc,media,id),'unknown');contains=true;
const old=calls;doc.location.pathname='/embed/bbbbbbbbbbb';assert.equal(identity(doc,media,id),'mismatch');assert.equal(calls,old,'wrong document must not query the page player');doc.location.pathname='/embed/'+id;
player.getVideoUrl=()=>{throw Error('private URL')};assert.equal(identity(doc,media,id),'unknown');
assert.equal(identity(doc,media,'invalid'),'unknown');
assert.match(src,/queueSessionMatchesDocument/);assert.match(src,/queueAutoActivate/);assert.match(actor,/queueYouTubeIdentity\(/);
console.log('fake auto-activation provider identity gates passed');
// Actual actor control: mismatch, ad, stale source, and unauthorized calls must never activate.
const script=actor.replace('export class ZentralVideoBridgeChild','class ZentralVideoBridgeChild').replace(/^export \{.*\};\s*$/gm,'');
const Actor=vm.runInNewContext(script+'\nZentralVideoBridgeChild',{JSWindowActorChild:class {},URL,console});
(async()=>{
 let activations=0,plays=0,current=id,ad=false,unsupported=false;
 const doc={location:{hostname:'www.youtube-nocookie.com',pathname:'/embed/'+id},querySelector:()=>ad?{}:null,
 notifyUserGestureActivation(){activations++},getElementById(){return {contains:()=>true,getVideoUrl(){if(unsupported)throw Error('secret');return 'https://www.youtube.com/watch?v='+current}}}};
 const media={ownerDocument:doc,isConnected:true,currentSrc:'blob:one',paused:true,ended:false,currentTime:0,duration:10,muted:false,volume:1,playbackRate:1,play(){plays++;return Promise.resolve()}};
 const a=new Actor();a.document=doc;a.elements=new Map([[1,media]]);
 const msg={id:1,action:'playIfPausedAtStart',pageMediaKey:'',currentSrc:'blob:one',queueAutoGuard:true,queueAutoActivate:true,queueExpectedVideoId:id};
 current='bbbbbbbbbbb';let reply=await a.control(msg);assert.equal(reply.queueAutoIdentity,'mismatch');assert.equal(activations,0);assert.equal(plays,0);
 current=id;unsupported=true;reply=await a.control(msg);assert.equal(reply.queueAutoIdentity,'unknown');assert.equal(activations,0);assert.equal(plays,0);unsupported=false;
 ad=true;reply=await a.control(msg);assert.equal(reply.queueAutoActivation,'ad');assert.equal(activations,0);assert.equal(plays,0);ad=false;
 doc.querySelector=()=>{throw Error('unavailable')};reply=await a.control({...msg,queueAutoActivate:false});assert.equal(reply.queueAutoActivation,'ad-unknown');assert.equal(plays,0,'a failed ad check cannot start even an unprivileged retry');doc.querySelector=()=>ad?{}:null;
 assert.equal(a.control({...msg,currentSrc:'blob:stale'}),null);assert.equal(activations,0);assert.equal(plays,0);
 const normalGet=doc.getElementById;doc.getElementById=()=>({contains:()=>true,getVideoUrl(){media.currentSrc='blob:changed';return 'https://www.youtube.com/watch?v='+id}});
 reply=await a.control(msg);assert.equal(reply.queueAutoIdentity,'unknown');assert.equal(activations,0);assert.equal(plays,0,'identity getter cannot race a source replacement');media.currentSrc='blob:one';doc.getElementById=()=>({contains:()=>true,getVideoUrl(){doc.location.pathname='/embed/bbbbbbbbbbb';return 'https://www.youtube.com/watch?v='+id}});
 reply=await a.control(msg);assert.notEqual(reply.queueAutoIdentity,'match');assert.equal(activations,0);assert.equal(plays,0,'identity getter cannot race document navigation');doc.location.pathname='/embed/'+id;doc.getElementById=normalGet;
 reply=await a.control({...msg,queueAutoActivate:false});assert.equal(reply.queueAutoIdentity,'match');assert.equal(activations,0);assert.equal(plays,1,'unprivileged play-only retry retains existing behavior');
 reply=await a.control(msg);assert.equal(reply.queueAutoIdentity,'match');assert.equal(reply.queueAutoActivation,'requested');assert.equal(activations,1);assert.equal(plays,2);
 media.paused=false;reply=await a.control(msg);assert.equal(activations,1);assert.equal(plays,2,'user-started or paused-state change blocks another attempt');
 console.log('fake actual actor checks identity, ad, staleness and authorization before auto activation');
})().catch(e=>{console.error(e);process.exitCode=1});
