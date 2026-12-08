'use strict';
// Deliberately red fake counterexample. It does not decide whether a real provider navigation denotes a new video.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {functionBlock}=require('../helpers/source-blocks.cjs');
const src=fs.readFileSync(path.join(__dirname,'../../additional/video/ZentralVideoPreview.uc.js'),'utf8');
const entry={},lease={},firstGlobal={},secondGlobal={},browser={};let requests=0;
const scope={watchItems:[entry],watchIndex:0,watchLease:lease,watchBrowser:browser,
 watchState:{time:10,live:false,adShowing:false},watchMedia:{id:1},queueLoopState:null,
 queueMedia:()=>scope.hit,hit:{id:1,browser,pageMediaKey:'key',currentSrc:'source',global:firstGlobal},
 watchDiverged:()=>false,watchControls(){},notifyQueue(){},t:x=>x,
 actorQuery:()=>{requests++;return Promise.resolve({currentTime:10,looped:true});}};
const api=vm.runInNewContext(['queueLoopMark','queueLoopTick'].map(n=>functionBlock(src,n).text).join('\n')+'\n({queueLoopMark,queueLoopTick})',scope);
assert.equal(api.queueLoopMark(),true);scope.watchState.time=20;assert.equal(api.queueLoopMark(),true);
scope.hit={...scope.hit,global:secondGlobal};
assert.equal(api.queueLoopTick({currentTime:20,paused:false}),false,'old-document loop marks must not automatically seek an unverified replacement document');
assert.equal(requests,0,'no seek is sent for a different actor document');
