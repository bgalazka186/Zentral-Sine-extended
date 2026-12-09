'use strict';
// FAKE ONLY: explicit playlist import never starts playback, ignores stale replies and rejects incomplete pages.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const source=fs.readFileSync(process.env.VIDEO_PLAYLIST_SOURCE||'additional/video/ZentralVideoPreview.uc.js','utf8');
const names=['queuePlaylistCancel','queueImportPlaylist'];
const list='PL1234567890abcdef';
function world(fetch,parsed={reason:'ok',items:[{url:'https://www.youtube.com/watch?v=abcdefghijk'}],skipped:0}) {
 const entry={url:'https://youtu.be/ABCDEFGHIJK?list='+list},added=[],notes=[];
 const ctx={queuePlaylistOffer:{id:list,entry,session:3},queuePlaylistRun:null,watchItems:[entry],watchSession:3,listRevision:5,watchCard:{},disposed:false,
  t:x=>x,fetch,AbortController,TextDecoder,Number,Promise,setTimeout,clearTimeout,
  queuePlaylistItems:()=>parsed,notifyQueue:s=>notes.push(s),watchControls(){},
  watchQueue:{add:(items,opts)=>{added.push({items,opts});return {added:items.length,skipped:0}}}};
 const api=vm.runInNewContext(names.map(n=>(n==='queueImportPlaylist'?'async ':'')+functionBlock(source,n).text).join('\n')+'\n({queuePlaylistCancel,queueImportPlaylist})',ctx);
 return {ctx,api,entry,added,notes};
}
const ok=()=>({ok:true,body:{getReader(){let sent=false;return {async read(){if(sent)return {done:true};sent=true;return {done:false,value:new TextEncoder().encode('data')}},cancel(){}}}}});
(async()=>{
 let calls=[];let w=world(async(url,opts)=>{calls.push({url,opts});return ok()});
 assert.equal(calls.length,0,'offer does not send network requests');await w.api.queueImportPlaylist();
 assert.equal(calls.length,1);assert.equal(calls[0].url,'https://www.youtube.com/playlist?list='+list);assert.equal(calls[0].opts.credentials,'omit');
 assert.equal(calls[0].opts.redirect,'error');assert.equal(w.added.length,1);assert.equal(w.added[0].opts.playNow,false,'import appends without starting or replacing player');
 w=world(async()=>ok(),{reason:'incomplete',items:[],skipped:0});await w.api.queueImportPlaylist();assert.equal(w.added.length,0,'an incomplete page cannot be passed off as the full playlist');
 let release;w=world(()=>new Promise(resolve=>{release=resolve}));const p=w.api.queueImportPlaylist();w.ctx.listRevision++;release(ok());await p;assert.equal(w.added.length,0,'queue changes invalidate a late reply');
 w=world(()=>new Promise(resolve=>{release=resolve}));const pending=w.api.queueImportPlaylist();w.api.queuePlaylistCancel();release(ok());await pending;assert.equal(w.added.length,0,'closing or cancelling prevents late additions');
 console.log('fake explicit playlist import ownership passed');
})().catch(e=>{console.error(e);process.exitCode=1});
