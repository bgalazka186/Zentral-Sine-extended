'use strict';
// FAKE-SUBSET: the source-mute actor request is best-effort and must not leak promise rejections.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const root=process.env.VQ44_ROOT||path.resolve(__dirname,'..');
const src=fs.readFileSync(path.join(root,'additional/video/ZentralVideoPreview.uc.js'),'utf8');
const unhandled=[], requests=[];const handler=reason=>unhandled.push(reason);process.on('unhandledRejection',handler);
const entry={muted:true}, ctx={watchItems:[entry],watchIndex:0,watchBrowser:{},watchLease:{},watchMedia:{id:1},
 watchState:{muted:false},queueMuteApplied:new WeakSet(),queueMedia:()=>({id:1,pageMediaKey:'key',currentSrc:'source'}),
 actorQuery:(name,data)=>{requests.push(data);return Promise.reject(new Error('mute refused'));}};
const api=vm.runInNewContext(['queuePlayerLive','queueStartMuteApply'].map(n=>functionBlock(src,n).text).join('\n')+'\n({queueStartMuteApply})',ctx);
(async()=>{try {
 assert.equal(api.queueStartMuteApply({id:1}),true,'muted source makes one request');
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(unhandled.length,0,'asynchronous source-mute refusal does not escape as an unhandled rejection');
 assert.equal(requests.length,1); assert.equal(requests[0].action,'mute');
 assert.equal(api.queueStartMuteApply({id:1}),false,'a refused one-shot mute is not repeated on each poll');
 ctx.watchItems=[{muted:false}]; assert.equal(api.queueStartMuteApply({id:1}),false,'unmuted source does not request mute');
} finally {process.removeListener('unhandledRejection',handler)}
 console.log('fake source-mute asynchronous refusal handled');
})().catch(error=>{console.error(error);process.exitCode=1;});
