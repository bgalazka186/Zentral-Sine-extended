'use strict';
// FAKE ONLY: actual queue job against simulated responses, cancellation and queue mutations.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const source=fs.readFileSync(process.env.VIDEO_DURATION_SOURCE || 'additional/video/ZentralVideoPreview.uc.js','utf8');
const names=['queueReadPlayerResponse','queueDurationFromWatchPage','queueTitleFromWatchPage','queueIsPlaceholderTitle','queueLearnTitle','queueDurationCancel','queueCheckDurations'];
const placeholderRule=/const QUEUE_PLACEHOLDER_TITLE = [^\n]+;/.exec(source)[0];
assert.match(functionBlock(source,'buildWatchCard').text,/durationButton\.addEventListener\('click'[\s\S]*?event\.isTrusted[\s\S]*?queueCheckDurations\(ui\)/,'only a trusted button press starts the job');
assert.match(functionBlock(source,'closeWatch').text,/queueDurationCancel\(\)/,'closing the queue cancels requests');
const ids=['abcdefghijk','ABCDEFGHIJK'];
const payload=id=>`var ytInitialPlayerResponse = ${JSON.stringify({playabilityStatus:{status:'OK'},videoDetails:{videoId:id,lengthSeconds:'123',isLiveContent:false}})};`;
function setup(fetch){
 const card={isConnected:true},entries=ids.map(id=>({url:'https://www.youtube.com/watch?v='+id}));
 const ui={durationButton:{textContent:'',title:'',setAttribute(){}},durationStatus:{textContent:''}};
 const context={queueDurationRun:null,watchItems:entries,watchSession:1,listRevision:1,watchCard:card,disposed:false,
   t:s=>s,canonicalMediaKey:url=>'yt:'+new URL(url).searchParams.get('v'), Services:{prompt:{confirm:()=>true}},window:{},
   fetch,AbortController,TextDecoder,URL,Number,Math,JSON,Set,Promise,setTimeout,clearTimeout,watchControls(){}};
 const api=vm.runInNewContext(placeholderRule+'\n'+names.map(n=>(n==='queueCheckDurations'?'async ':'')+functionBlock(source,n).text).join('\n')+'\n({queueCheckDurations,queueDurationCancel})',context);
 return {context,entries,api,ui};
}
const response=id=>({ok:true,body:{getReader(){let sent=false;return {async read(){if(sent)return {done:true};sent=true;return {done:false,value:new TextEncoder().encode(payload(id))}},cancel(){}}}}});
(async()=>{
 let calls=[];let w=setup(async(url,opts)=>{calls.push({url,opts});return response(new URL(url).searchParams.get('v'));});
 await w.api.queueCheckDurations(w.ui);
 assert.deepEqual(w.entries.map(x=>x.queueDuration),[123,123],'each exact VOD result is applied');
 assert.equal(calls.length,2);assert.equal(calls[0].opts.credentials,'omit');assert.equal(calls[0].opts.redirect,'error');
 assert.equal(calls[0].opts.referrerPolicy,'no-referrer');assert.match(w.ui.durationStatus.textContent,/2/,'progress/final count shown');
 w=setup(async(url)=>response(new URL(url).searchParams.get('v')));w.entries[0].queueDuration=55;await w.api.queueCheckDurations(w.ui);
 assert.equal(w.ui.durationStatus.textContent,'New durations found: 1 · Checked: 1','already-known lengths are not counted as newly found or checked');
 w=setup(async(url)=>new URL(url).searchParams.get('v')===ids[0]?response(ids[0]):({ok:false}));await w.api.queueCheckDurations(w.ui);
 assert.equal(w.ui.durationStatus.textContent,'New durations found: 1 · Checked: 2','failed requests are checked but not found');
 let release, pendingCalls=0;w=setup(()=>++pendingCalls===1 ? new Promise(resolve=>{release=resolve}) : Promise.resolve(response(ids[1])));let p=w.api.queueCheckDurations(w.ui);
 w.api.queueDurationCancel();release(response(ids[0]));await p;assert.equal(w.entries[0].queueDuration,undefined,'cancelled late reply cannot write');assert.equal(w.ui.durationStatus.textContent,'Duration check cancelled');
 pendingCalls=0;w=setup(()=>++pendingCalls===1 ? new Promise(resolve=>{release=resolve}) : Promise.resolve(response(ids[1])));p=w.api.queueCheckDurations(w.ui);w.context.listRevision++;release(response(ids[0]));await p;
 assert.equal(w.entries[0].queueDuration,undefined,'changed queue cannot receive stale results');assert.match(w.ui.durationStatus.textContent,/Queue changed; check stopped/);
 w=setup(()=>new Promise(resolve=>{release=resolve}));w.entries[0].queueDuration=55;p=w.api.queueCheckDurations(w.ui);w.context.listRevision++;release(response(ids[1]));await p;
 assert.match(w.ui.durationStatus.textContent,/Queue changed; check stopped/,'change during final attempted request is reported');
 let oneClickCalls=0;w=setup(async()=>{oneClickCalls++;return response(ids[0])});w.context.Services.prompt.confirm=()=>{throw Error('no popup')};await w.api.queueCheckDurations(w.ui);assert.equal(oneClickCalls,2,'one click checks without a confirmation popup');
 assert.match(source,/durationButton\.title = t\("Fetch public YouTube pages/, 'hover explains the network request');
 w=setup(async()=>{throw Error('network error with private data')});await w.api.queueCheckDurations(w.ui);assert.equal(w.entries[0].queueDuration,undefined,'failed request stays unknown');assert.equal(w.ui.durationStatus.textContent,'New durations found: 0 · Checked: 2');
 w=setup(async()=>({ok:true,body:{getReader(){return {async read(){return {done:false,value:new Uint8Array(3000001)}},cancel(){}}}}}));await w.api.queueCheckDurations(w.ui);assert.equal(w.entries[0].queueDuration,undefined,'oversized response is not accepted');
 // Placeholder names are filled in by the same pass, also for entries whose length is already known.
 const named=id=>payload(id).replace('"videoId"',`"title":"Real name ${id}","videoId"`);
 w=setup(async(url)=>{const id=new URL(url).searchParams.get('v');let sent=false;return {ok:true,body:{getReader(){return {async read(){if(sent)return {done:true};sent=true;return {done:false,value:new TextEncoder().encode(named(id))}},cancel(){}}}}}});
 w.entries[0].title='YouTube video 1';w.entries[0].queueDuration=55;w.entries[1].title='Typed by the owner';
 await w.api.queueCheckDurations(w.ui);
 assert.deepEqual(w.entries.map(x=>x.title),['Real name '+ids[0],'Typed by the owner']);
 assert.equal(w.entries[1].queueDuration,123,'renaming the first entry did not stop the run');
 console.log('fake duration job bounded ownership and cancellation passed');
})().catch(e=>{console.error(e);process.exitCode=1});
