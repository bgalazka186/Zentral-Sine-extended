'use strict';
// Fake play promises only: categories are not proof of Gecko autoplay or sound.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const src=fs.readFileSync('additional/video/content/ZentralVideoActor.sys.mjs','utf8');
const fn=vm.runInNewContext(functionBlock(src,'queuePlayRejection').text+';('+functionBlock(src,'queueAutoPlayAttempt').text+')');
(async()=>{let plays=0;const m={muted:false,play(){plays++;return Promise.reject({name:'NotAllowedError',message:'private URL'})}};
let result=await fn(m);assert.equal(result.result,'refused');assert.equal(result.rejection,'policy');assert.equal(plays,1);assert.equal(m.muted,false);
m.play=()=>{plays++;return Promise.resolve()};result=await fn(m);assert.equal(result.result,'resolved');assert.equal(result.rejection,'none');assert.equal(plays,2);
m.play=()=>{plays++;throw new Error('private')};result=await fn(m);assert.equal(result.result,'refused');assert.equal(result.rejection,'other');assert.equal(plays,3);
console.log('fake automatic play promise is categorized without a muted retry');})().catch(e=>{console.error(e);process.exitCode=1});
// Parent must not retain authority after refusal or let an old reply mutate a new lease.
const preview=fs.readFileSync(process.env.AUTO_RESULT_PREVIEW || 'additional/video/ZentralVideoPreview.uc.js','utf8');
(async()=>{
 let resolve,revoked=0;const b={},g={},lease={src:'embed'},hit={browser:b,global:g,id:1,pageMediaKey:'',currentSrc:'src',readyState:2,queueDocumentReady:true,paused:true,ended:false,currentTime:0,adShowing:false};
 const s={queueGestureSession:{},watchBrowser:b,watchLease:lease,watchAutoStartFor:null,watchAutoStartPending:null,watchItems:[{}],watchIndex:0,queueSettings:{learned:false},
  watchAutoIdentity:null,watchAutoActivation:null,watchAutoPlay:null,watchAutoRejection:null,Services:{prefs:{getBoolPref:()=>true}},
  queueGlobal:()=>g,queueMedia:()=>hit,queueSessionMatchesDocument:()=>true,queueVideoId:()=> 'aaaaaaaaaaa',queueRevokeSession(){revoked++},
  actorQuery:(name,data)=>{assert.equal(data.queueAutoActivate,true);return new Promise(r=>{resolve=r})}};
 const start=vm.runInNewContext('('+functionBlock(preview,'maybeStartQueuePlayback').text+')',s);
 start(hit,b,g);resolve({queueAutoIdentity:'match',queueAutoActivation:'requested',queueAutoPlayResult:'refused',queueAutoRejection:'policy'});
 await Promise.resolve();await Promise.resolve();assert.equal(s.watchAutoRejection,'policy');assert.equal(revoked,1);
 s.watchAutoStartFor=null;s.watchAutoRejection=null;start(hit,b,g);s.watchLease={};resolve({queueAutoIdentity:'unknown',queueAutoPlayResult:'refused'});
 await Promise.resolve();await Promise.resolve();assert.equal(revoked,1,'stale reply cannot revoke a newer session');assert.equal(s.watchAutoRejection,null);
 s.watchLease=lease;s.watchAutoStartFor=null;start(hit,b,g);s.queueGestureSession={fresh:true};
 resolve({queueAutoIdentity:'match',queueAutoActivation:'not-requested',queueAutoPlayResult:'refused',queueAutoRejection:'policy'});
 await Promise.resolve();await Promise.resolve();assert.equal(revoked,1,'old autoplay refusal cannot revoke a fresh trusted Play session');
 console.log('fake parent retires failed autoplay and ignores stale replies');
})().catch(e=>{console.error(e);process.exitCode=1});
