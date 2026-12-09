'use strict';
// Fake DOM event wiring only; does not prove provider event ordering.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const src=fs.readFileSync(process.env.NATURAL_END_ACTOR || 'additional/video/content/ZentralVideoActor.sys.mjs','utf8');
const track=vm.runInNewContext('('+functionBlock(src,'queueTrackNaturalEnd').text+')',{queueAdStatus:doc=>doc.ad?'ad':'clear'});
const listeners=new Map(),doc={ad:false},media={ownerDocument:doc,isConnected:true,currentSrc:'src',ended:false,
 addEventListener(type,fn){listeners.set(type,fn)},removeEventListener(type){listeners.delete(type)}};
const a={};assert.equal(track(a,media),false);listeners.get('ended')({isTrusted:false});assert.equal(track(a,media),false,'synthetic end cannot authorize a transition');
listeners.get('ended')({isTrusted:true});assert.equal(track(a,media),true);listeners.get('seeking')({isTrusted:true});assert.equal(track(a,media),false,'seek clears old end');media.ended=true;assert.equal(track(a,media),false,'ended after seek is not trusted until playback resumes');media.ended=false;listeners.get('playing')({isTrusted:false});media.ended=true;assert.equal(track(a,media),false,'synthetic playing cannot authorize an end after seeking');media.ended=false;listeners.get('playing')({isTrusted:true});
doc.ad=true;listeners.get('ended')({isTrusted:true});assert.equal(track(a,media),false,'ad end is not a video end');doc.ad=false;
listeners.get('ended')({isTrusted:true});media.currentSrc='new';assert.equal(track(a,media),false,'replacement source cannot reuse end');media.currentSrc='src';assert.equal(track(a,media),false,'old source returning cannot resurrect an end');
listeners.get('ended')({isTrusted:true});listeners.get('playing')({isTrusted:true});assert.equal(track(a,media),false,'restart clears old end');
console.log('fake native end latch rejects synthetic, ad and stale events');
{
 const active=new Set(),broken={ownerDocument:{ad:false},isConnected:true,currentSrc:'x',ended:false,
 addEventListener(type,fn){if(type==='seeking')throw Error('closed');active.add(type)},removeEventListener(type){active.delete(type)}};
 assert.equal(track({},broken),false);assert.equal(active.size,0,'partial listener installation is rolled back');
 console.log('fake partial listener installation cleans up');
}
