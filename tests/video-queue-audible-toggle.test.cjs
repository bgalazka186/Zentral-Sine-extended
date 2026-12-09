'use strict';
// Fake media only: a rejected queue Play must not mutate mute or retry silently.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const actor=fs.readFileSync('additional/video/content/ZentralVideoActor.sys.mjs','utf8');
const parent=fs.readFileSync('additional/video/ZentralVideoPreview.uc.js','utf8');
const fn=functionBlock(actor,'queueAudibleToggle').text;
const run=vm.runInNewContext('('+fn+')',{adShowingIn:doc=>doc.ad});
(async()=>{
 let count=0;const media={paused:true,muted:false,ownerDocument:{ad:false},play(){count++;return Promise.reject({name:'NotAllowedError'})},pause(){this.paused=true}};
 assert.equal(await run(media),'refused');assert.equal(count,1);assert.equal(media.muted,false,'rejection must never silently mute');
 media.muted=true;assert.equal(await run(media),'refused');assert.equal(media.muted,true,'intentional mute retained');
 media.ownerDocument.ad=true;assert.equal(await run(media),'ad');assert.equal(count,2,'no ad start');
 media.ownerDocument.ad=false;media.paused=false;assert.equal(await run(media),'paused');assert.equal(media.paused,true);assert.equal(count,2);
 media.play=()=>{count++;media.paused=false;return Promise.resolve()};assert.equal(await run(media),'requested');assert.equal(count,3);assert.equal(media.muted,true);
 let settle;media.paused=true;media.play=()=>{count++;return new Promise(r=>settle=r)};const pending=run(media);media.pause();settle();await pending;assert.equal(media.paused,true,'late play completion never retries after pause');
 media.play=()=>{throw new Error('private')};assert.equal(await run(media),'refused','synchronous refusal is sanitized');
 assert.match(actor,/if \(queueAudible === true\) return queueAudibleToggle/);assert.match(parent,/queueAudible: command\.action === 'toggle'/);
 assert.match(parent,/data\.queuePlayResult === 'refused'/);
 console.log('queue Play fake: no silent mute, retry or ad start; pause preserved');
})().catch(e=>{console.error(e);process.exitCode=1});
