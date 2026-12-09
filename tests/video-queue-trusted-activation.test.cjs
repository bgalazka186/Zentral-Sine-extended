'use strict';
// FAKE ONLY: real Gecko callability, scope and audio still require the owner.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const actor=fs.readFileSync(process.env.TRUSTED_PLAY_ACTOR || 'additional/video/content/ZentralVideoActor.sys.mjs','utf8');
const src=fs.readFileSync('additional/video/ZentralVideoPreview.uc.js','utf8');
const activate=vm.runInNewContext(functionBlock(actor,'queueAdStatus').text+';('+functionBlock(actor,'queueTrustedActivation').text+')',{AD_ROOT_SELECTORS:['test-selector']});
let calls=0;const doc={querySelector(){return this.ad ? {} : null},notifyUserGestureActivation(){calls++}},media={ownerDocument:doc,paused:true};
assert.equal(activate(media,doc,false),'not-authorized');assert.equal(calls,0);
assert.equal(activate(media,{},true),'stale');assert.equal(calls,0);
media.paused=false;assert.equal(activate(media,doc,true),'not-paused');assert.equal(calls,0);
media.paused=true;doc.ad=true;assert.equal(activate(media,doc,true),'ad');assert.equal(calls,0);
doc.ad=false;assert.equal(activate(media,doc,true),'requested');assert.equal(calls,1);
doc.notifyUserGestureActivation=()=>{throw Error('private URL')};assert.equal(activate(media,doc,true),'refused');
delete doc.notifyUserGestureActivation;assert.equal(activate(media,doc,true),'unsupported');
assert.match(src,/queueActivate: arguments\[1\] === true/);assert.match(src,/event\.isTrusted === true/);
assert.match(actor,/media\.ownerDocument === this\.document/);assert.match(actor,/typeof currentSrc === "string"/);
console.log('fake trusted queue Play activation guards passed');
// Exercise the real actor control method: identity failures must precede activation/play.
const script=actor.replace('export class ZentralVideoBridgeChild','class ZentralVideoBridgeChild').replace(/^export \{.*\};\s*$/gm,'');
const Actor=vm.runInNewContext(script+'\nZentralVideoBridgeChild',{JSWindowActorChild:class {},URL,console});
(async()=>{
 let acts=0,plays=0;const d={location:{hostname:'www.youtube-nocookie.com'},querySelector:()=>null,notifyUserGestureActivation(){acts++}};
 const m={ownerDocument:d,isConnected:true,currentSrc:'blob:expected',paused:true,muted:false,currentTime:0,duration:10,volume:1,playbackRate:1,play(){plays++;return Promise.resolve()},pause(){this.paused=true}};
 const a=new Actor();a.document=d;a.elements=new Map([[1,m]]);
 const msg={id:1,action:'toggle',pageMediaKey:'',currentSrc:'blob:expected',queueAudible:true,queueActivate:true};
 assert.equal(a.control({...msg,currentSrc:'blob:other'}),null);assert.equal(acts,0);assert.equal(plays,0);
 a.document={};const wrong=await a.control(msg);assert.equal(wrong,null);assert.equal(acts,0);assert.equal(plays,0);
 a.document=d;d.querySelector=()=>({});const ad=await a.control(msg);assert.equal(ad.queueActivationResult,'ad');assert.equal(ad.queuePlayResult,'ad');assert.equal(acts,0);assert.equal(plays,0);d.querySelector=()=>{throw Error('unavailable')};const unknown=await a.control(msg);assert.equal(unknown.queueActivationResult,'ad-unknown');assert.equal(unknown.queuePlayResult,'ad');assert.equal(acts,0);assert.equal(plays,0);d.querySelector=()=>null;const changed=await a.control({...msg,queueExpectedPaused:false});assert.equal(changed.queuePlayResult,'state-changed');assert.equal(acts,0);assert.equal(plays,0);
 const good=await a.control({...msg,queueExpectedPaused:true});assert.equal(good.queueActivationResult,'requested');assert.equal(acts,1);assert.equal(plays,1);
 m.paused=false;const pause=await a.control(msg);assert.equal(pause.queueActivationResult,'not-paused');assert.equal(acts,1);assert.equal(plays,1);
 console.log('fake actual actor control fences activation and preserves pause');
})().catch(e=>{console.error(e);process.exitCode=1});
// Exercise the real parent sender; public calls cannot request activation and stale leases cannot authorize it.
(async()=>{
 const browser={},lease={},global={},hit={browser,global,id:4,pageMediaKey:'',currentSrc:'source'};
 const sent=[],ctx={watchBrowser:browser,watchLease:lease,watchAutoStartFor:null,watchState:{paused:true},
  watchPlayRejection:null,watchPlayActivation:null,window:{ZentralMediaPlayer:{current:lease}},
  queueMedia:()=>hit,watchControls(){},notifyQueue(){},queueTransportRefused(){},t:x=>x,
  queueSettingsLearnReply(){},actorQuery:(name,data)=>{sent.push(data);return Promise.resolve(null)}};
 const send=vm.runInNewContext('('+functionBlock(src,'sendTransport').text+')',ctx);
 send({action:'toggle'});assert.equal(sent.pop().queueActivate,false,'public sender gets no authority');
 ctx.watchState.paused=true;send({action:'toggle'},true);let data=sent.pop();assert.equal(data.queueActivate,true);assert.equal(data.queueExpectedPaused,true);
 ctx.window.ZentralMediaPlayer.current={};ctx.watchState.paused=true;send({action:'toggle'},true);assert.equal(sent.pop().queueActivate,false,'replaced lease cannot activate');
 console.log('fake actual parent sender fences trusted activation to its current lease');
})().catch(e=>{console.error(e);process.exitCode=1});
