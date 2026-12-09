'use strict';
// FAKE ONLY: explicit user transport actions retire a pending auto-start.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const src=fs.readFileSync('additional/video/ZentralVideoPreview.uc.js','utf8');
const send=functionBlock(src,'sendTransport').text;
for(const action of ['toggle','seek','mute','unmute','playMuted','volumeRelative']){
 const browser={},ctx={watchBrowser:browser,watchAutoStartFor:null,queueMedia:()=>null,notifyQueue(){},t:x=>x};
 vm.runInNewContext('('+send+')',ctx)({action,value:0});
 assert.equal(ctx.watchAutoStartFor,browser,action+' must cancel a pending auto-start even when media is unavailable');
}
console.log('explicit queue user actions retire pending autoplay in fake transport');
