'use strict';
// Fake media; tests the real actor state method and event latch, not Gecko or audible playback.
const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const {functionBlock,balanced}=require('./helpers/source-blocks.cjs');
const source=fs.readFileSync(process.env.NATURAL_END_ACTOR || 'additional/video/content/ZentralVideoActor.sys.mjs','utf8');
const start=source.indexOf('  state() {'),brace=source.indexOf('{',start),method=source.slice(start,balanced(source,brace));
const script=`${functionBlock(source,'queueTrackNaturalEnd').text}
class Actor { ${method} get selfActions(){return (this._selfActions ??= new WeakMap());} }
({Actor})`;
const ctx={queueAdStatus:d=>d.ad?'ad':'clear',ZentralVideoBridgeChild:{finished:()=>false},pageMediaKey:()=>'',mediaIsLive:()=>false,adShowingIn:d=>d.ad,queuePlayingId:()=>'',providerErrorClass:()=>null,queueDocumentReady:()=>true,Number,Map,WeakMap};
const {Actor}=vm.runInNewContext(script,ctx),events={};
const doc={ad:false,title:'',querySelectorAll:()=>[media]},media={localName:'video',ownerDocument:doc,isConnected:true,currentSrc:'video',currentTime:0,duration:20,paused:true,ended:false,videoWidth:1,videoHeight:1,volume:1,playbackRate:1,readyState:2,
 addEventListener:(n,f)=>events[n]=f,removeEventListener:n=>delete events[n],hasAttribute:()=>false,getAttribute:()=>null,closest:()=>null};
const actor=new Actor();actor.document=doc;assert.equal(actor.state().ended,false);
events.ended({isTrusted:true});let state=actor.state();assert.equal(state.naturalEnd,true);assert.equal(state.ended,true,'latched native end must reach queue even if provider clears ended flag and position');
events.seeking({isTrusted:true});state=actor.state();assert.equal(state.naturalEnd,false);assert.equal(state.ended,false,'seek invalidates latched end');
events.playing({isTrusted:true});doc.ad=true;events.ended({isTrusted:true});doc.ad=false;assert.equal(actor.state().ended,false,'ad end cannot trigger latched content end');
console.log('fake actor carries a latched native end into the queue state');
