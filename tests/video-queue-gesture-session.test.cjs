'use strict';
// FAKE ONLY. These checks do not prove event authenticity or browser behavior in Gecko.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const src=fs.readFileSync(process.env.GESTURE_SESSION_SOURCE || 'additional/video/ZentralVideoPreview.uc.js','utf8');
const block=['queueGrantSession','queueSessionOwns','queueRevokeSession'].map(n=>functionBlock(src,n).text).join('\n');
const browser={},lease={browser},manager={current:lease};const ctx={watchBrowser:browser,watchLease:lease,watchSession:1,queueGestureSession:null,window:{ZentralMediaPlayer:manager}};
const api=vm.runInNewContext(block+';({queueGrantSession,queueSessionOwns,queueRevokeSession})',ctx);
assert.equal(api.queueGrantSession({isTrusted:false}),false);assert.equal(api.queueSessionOwns(browser,lease),false);
assert.equal(api.queueGrantSession({isTrusted:true}),true);assert.equal(api.queueSessionOwns(browser,lease),true);
assert.equal(api.queueSessionOwns({},lease),false);assert.equal(api.queueSessionOwns(browser,{}),false);
manager.current={};assert.equal(api.queueSessionOwns(browser,lease),false);manager.current=lease;
ctx.watchSession++;assert.equal(api.queueSessionOwns(browser,lease),false);ctx.watchSession--;
api.queueRevokeSession();assert.equal(api.queueSessionOwns(browser,lease),false);
assert.match(src,/queueGrantSession\(event\)/);assert.match(src,/queueRevokeSession\(\)/);
console.log('fake trusted queue session ownership and revocation passed');
// A refused trusted Play cannot leave an authorization behind for a future item.
(async()=>{
 let revokes=0;const media={browser,global:{},id:1,pageMediaKey:'',currentSrc:'src'};
 const s={watchBrowser:browser,watchLease:lease,watchAutoStartFor:null,watchState:{paused:true},watchPlayRejection:null,watchPlayActivation:null,
 window:{ZentralMediaPlayer:{current:lease}},queueMedia:()=>media,watchControls(){},notifyQueue(){},queueTransportRefused(){},queueSettingsLearnReply(){},t:x=>x,
 queueRevokeSession(){revokes++},actorQuery:()=>Promise.resolve({queuePlayResult:'refused',paused:true})};
 const send=vm.runInNewContext('('+functionBlock(src,'sendTransport').text+')',s);
 send({action:'toggle'},true);await Promise.resolve();await Promise.resolve();
 assert.equal(revokes,2,'input revokes old grant and refusal revokes the newly granted one');
 console.log('fake rejected Play revokes its queue session');
})().catch(e=>{console.error(e);process.exitCode=1});
// A same-lease navigation or media replacement must retire the carried authority.
{
 const bindBlock=['queueGrantSession','queueSessionOwns','queueRevokeSession','queueBindSessionDocument','queueSessionMatchesDocument'].map(n=>functionBlock(src,n).text).join('\n');
 const global={},nextGlobal={},m={id:1,pageMediaKey:'',currentSrc:'src',adShowing:false};let currentGlobal=global;
 const context={watchBrowser:browser,watchLease:lease,watchSession:3,queueGestureSession:null,window:{ZentralMediaPlayer:{current:lease}},queueGlobal:()=>currentGlobal,watchMedia:m};
 const f=vm.runInNewContext(bindBlock+';({queueGrantSession,queueBindSessionDocument,queueSessionMatchesDocument})',context);
 f.queueGrantSession({isTrusted:true});assert.equal(f.queueSessionMatchesDocument(),false,'unbound session cannot advance');
 assert.equal(f.queueBindSessionDocument(browser,lease,global,m),true);assert.equal(f.queueSessionMatchesDocument(),true);
 currentGlobal=nextGlobal;assert.equal(f.queueSessionMatchesDocument(),false,'navigation cannot inherit session');
 assert.equal(f.queueBindSessionDocument(browser,lease,nextGlobal,m),false);assert.equal(context.queueGestureSession,null,'navigation retires authority');
 currentGlobal=global;f.queueGrantSession({isTrusted:true});f.queueBindSessionDocument(browser,lease,global,m);
 assert.equal(f.queueBindSessionDocument(browser,lease,global,{...m,currentSrc:'new'}),false);assert.equal(context.queueGestureSession,null,'replacement media retires authority');
 console.log('fake session binds to document and source and revokes on replacement');
}
// Drive real playWatch with fake ownership: only the internal advance marker carries authority.
{
 const block=functionBlock(src,'playWatch').text;
 function make(advance,openOk=true){
  const oldBrowser={},oldLease={browser:oldBrowser},newBrowser={},newLease={browser:newBrowser};
  const manager={current:oldLease},ctx={disposed:false,enabled:()=>true,watchItems:[{title:'a'},{title:'b'}],watchIndex:0,
   queueAdvancePending:advance,queueGestureSession:{session:4,browser:oldBrowser,lease:oldLease},watchSession:4,
   watchBrowser:oldBrowser,watchLease:oldLease,watchMedia:{naturalEnd:true},watchCard:{hidden:false,_controls:{}},box:{parentNode:{}},window:{ZentralMediaPlayer:manager},
   queueAdvanceCancel(){},mount(){},queueSessionMatchesDocument:()=>true,queueRevokeSession(){ctx.queueGestureSession=null},
   unloadWatch(){ctx.watchBrowser=null;ctx.watchLease=null},queueDropUnmuteGesture(){},queueMarkStarted(){},
   watchControls(){},queueTrackChangeNotice(){},watchFailed(){},
   openWatch(){if(!openOk)return false;ctx.watchBrowser=newBrowser;ctx.watchLease=newLease;manager.current=newLease;return true}};
  const play=vm.runInNewContext('('+block+')',ctx);return {ctx,play,newBrowser,newLease};
 }
 let w=make(true);assert.equal(w.play(1),true);assert.equal(w.ctx.queueGestureSession.browser,w.newBrowser);assert.equal(w.ctx.queueGestureSession.lease,w.newLease);
 w=make(true);w.ctx.watchMedia.naturalEnd=false;assert.equal(w.play(1),true);assert.equal(w.ctx.queueGestureSession,null,'heuristic pause is not a natural end');
 w=make(false);assert.equal(w.play(1),true);assert.equal(w.ctx.queueGestureSession,null,'public jump cannot carry authority');
 w=make(true,false);assert.equal(w.play(1),false);assert.equal(w.ctx.queueGestureSession,null,'failed open cannot carry authority');
 console.log('fake real playWatch transfers session only on internal advance');
}
// A volume/mute/seek choice cancels the pending retry, but must not disable an
// already playing queue's eventual natural advance.
for(const action of ['seek','mute','unmute','volumeRelative']) {
 let revoked=0;const b={};const context={watchBrowser:b,watchAutoStartFor:null,watchState:{paused:false},
  queueMedia:()=>null,queueRevokeSession(){revoked++},notifyQueue(){},t:x=>x};
 vm.runInNewContext('('+functionBlock(src,'sendTransport').text+')',context)({action,value:0});
 assert.equal(context.watchAutoStartFor,b,action+' retires pending startup');assert.equal(revoked,0,action+' preserves the running queue session');
}
console.log('fake manual volume/mute/seek preserve running-session authority');
