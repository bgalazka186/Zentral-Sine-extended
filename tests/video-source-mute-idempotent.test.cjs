'use strict';
// FAKE-SUBSET: real source-mute applier and actor control, with a connected fake media element.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {functionBlock,balanced,delimited}=require('./helpers/source-blocks.cjs');
const root=process.env.VQ44_IDENTITY_ROOT||path.resolve(__dirname,'..');
const source=fs.readFileSync(path.join(root,'additional/video/ZentralVideoPreview.uc.js'),'utf8');
const actor=fs.readFileSync(path.join(root,'additional/video/content/ZentralVideoActor.sys.mjs'),'utf8');
const at=actor.indexOf('  control({ id, action'),paren=actor.indexOf('(',at),after=delimited(actor,paren,'(',')'),brace=actor.indexOf('{',after);
const method=actor.slice(at,balanced(actor,brace));
const validator=functionBlock(actor,'validMediaRequest').text;
const instance=vm.runInNewContext(`(()=>{${validator} ${functionBlock(actor,'mediaIsLive').text} const pageMediaKey=()=>null,adShowingIn=()=>false,ZentralVideoBridgeChild={finished:()=>false}; class Actor {${method}};return new Actor()})()`);
const media={isConnected:true,currentSrc:'src',muted:true,volume:.5,playbackRate:1,duration:10,currentTime:1,paused:true,ownerDocument:{querySelector:()=>null}};
instance.elements=new Map([[1,media]]);instance.selfActions=new Map();
const requests=[],entry={muted:true},ctx={watchItems:[entry],watchIndex:0,watchBrowser:{},watchLease:{},watchMedia:{id:1},
 watchState:{muted:false},queueMuteApplied:new WeakSet(),queueMedia:()=>({id:1,pageMediaKey:null,currentSrc:'src'}),
 actorQuery:(name,data)=>{requests.push(data);return Promise.resolve(instance.control(data));}};
const api=vm.runInNewContext(['queuePlayerLive','queueStartMuteApply'].map(n=>functionBlock(source,n).text).join('\n')+'\n({queueStartMuteApply})',ctx);
assert.equal(api.queueStartMuteApply({id:1}),true);
assert.equal(media.muted,true,'a muted source cannot unmute an already-muted destination');
assert.equal(requests.length,1); media.muted=false;
assert.equal(api.queueStartMuteApply({id:1}),false,'the same entry is not re-muted on later polls');
assert.equal(media.muted,false,'owner unmute after initial handoff remains respected');
ctx.watchItems=[{muted:true}];assert.equal(api.queueStartMuteApply({id:1}),true);
assert.equal(media.muted,true,'a muted source mutes an unmuted destination');
instance.control({id:1,action:'mute',currentSrc:'src'});assert.equal(media.muted,false,'ordinary mute control still toggles off');
instance.control({id:1,action:'mute',currentSrc:'src'});assert.equal(media.muted,true,'ordinary mute control still toggles on');
instance.control({id:1,action:'mute',value:false,currentSrc:'src'});assert.equal(media.muted,false,'explicit false sets unmuted');
instance.control({id:1,action:'mute',value:false,currentSrc:'src'});assert.equal(media.muted,false,'repeated explicit false remains unmuted');
console.log('fake source mute is idempotent and ordinary toggle remains intact');
