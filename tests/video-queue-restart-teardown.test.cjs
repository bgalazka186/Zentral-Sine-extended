'use strict';
// FAKE-SUBSET: real close and save functions, fake shared prefs. No Zen shutdown is simulated.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const src=fs.readFileSync(process.env.VIDEO_RESTART_SOURCE||'additional/video/ZentralVideoPreview.uc.js','utf8');
let saved='',writes=0,clears=0;
const prefs={getBoolPref:()=>true,setStringPref:(_,v)=>{saved=v;writes++},clearUserPref:()=>{saved='';clears++}};
function windowState(items,index) {
 const ctx={queueDurationRun:null,watchItems:items.map(x=>({...x})),watchIndex:index,queueRememberSeen:'',QUEUE_REMEMBER_PREF:'remember',QUEUE_REMEMBER_KEY:'saved',QUEUE_REMEMBER_MAX:200,
 Services:{prefs},watchCard:{hasAttribute:()=>false,remove(){}},watchPicture:null,watchNotice:null,watchState:{},sleepOffer:null,playQueue:null,
 queueAdvanceCancel(){},queueDropRemoveOffer(){},queueDropShuffleUndo(){},queueSleepCancel(){},clearClosingOffer(){},detachTransport(){},queueSettingsReset(){},refreshMenu(){},setQueueBig(){}};
 const names=['queueDurationCancel','queueRememberOn','queueRememberSave','queueRememberClear','queueRememberSignature','queueRememberTouch','closeWatch'];
 const api=vm.runInNewContext('let queuePlaylistOffer=null; function queuePlaylistCancel() {}\n'+names.map(n=>functionBlock(src,n).text).join('\n')+'\n({queueRememberTouch,closeWatch})',ctx);
 ctx.unloadWatch=()=>api.queueRememberTouch();
 return {ctx,api};
}
const a=[{url:'https://youtu.be/aaaaaaaaaaa',title:'A'},{url:'https://youtu.be/bbbbbbbbbbb',title:'B'}];
const one=windowState(a,1);one.api.queueRememberTouch();const remembered=saved;assert.equal(JSON.parse(saved).index,1);
one.api.closeWatch({preserveRemembered:true});assert.equal(saved,remembered,'teardown keeps selected item and rows');assert.equal(clears,0);
const empty=windowState([],0);empty.api.closeWatch({preserveRemembered:true});assert.equal(saved,remembered,'empty window teardown does not erase another window queue');
const stale=windowState([{url:'https://youtu.be/ccccccccccc',title:'C'}],0);const beforeWrites=writes;stale.api.closeWatch({preserveRemembered:true});assert.equal(saved,remembered,'teardown does not overwrite another window queue');assert.equal(writes,beforeWrites);
const explicit=windowState(a,1);explicit.api.queueRememberTouch();explicit.api.closeWatch();assert.equal(saved,'','explicit close still clears saved queue');
assert.match(src,/function destroy\(\) \{\s*if \(disposed\) return;[\s\S]*?closeWatch\(\{\s*preserveRemembered:\s*true\s*\}\)/,'module teardown uses preserve mode');
console.log('fake teardown preserves saved queue without cross-window writes');
