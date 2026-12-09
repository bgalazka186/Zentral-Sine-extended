'use strict';
// FAKE-SUBSET: actual close and remember functions with a fake preference store.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const root=process.env.VQ_REOPEN_ROOT||path.resolve(__dirname,'..');
const src=fs.readFileSync(path.join(root,'additional/video/ZentralVideoPreview.uc.js'),'utf8');
let stored='',writes=0;
const original=[{url:'https://youtu.be/aaaaaaaaaaa',title:'first'},{url:'https://youtu.be/bbbbbbbbbbb',title:'second'}];
const ctx={queueDurationRun:null,watchItems:original.map(x=>({...x})),watchIndex:1,queueRememberSeen:'',QUEUE_REMEMBER_PREF:'remember',QUEUE_REMEMBER_KEY:'saved',QUEUE_REMEMBER_MAX:200,
 Services:{prefs:{getBoolPref:()=>true,setStringPref:(k,v)=>{stored=v;writes++},clearUserPref:()=>{stored=''}}},
 watchCard:{hasAttribute:()=>false,remove(){}},watchPicture:null,watchNotice:null,watchState:{},sleepOffer:null,playQueue:null,
 queueAdvanceCancel(){},queueDropRemoveOffer(){},queueDropShuffleUndo(){},queueSleepCancel(){},clearClosingOffer(){},detachTransport(){},
 queueSettingsReset(){},refreshMenu(){},setQueueBig(){}};
const names=['queueDurationCancel','queueRememberOn','queueRememberSave','queueRememberClear','queueRememberSignature','queueRememberTouch','closeWatch'];
const api=vm.runInNewContext('let queuePlaylistOffer=null; function queuePlaylistCancel() {}\n'+names.map(n=>functionBlock(src,n).text).join('\n')+'\n({queueRememberTouch,closeWatch})',ctx);
ctx.unloadWatch=()=>api.queueRememberTouch(); // unloadWatch renders before closeWatch clears watchItems.
assert.equal(api.queueRememberTouch(),true);assert.equal(JSON.parse(stored).index,1);assert.equal(writes,1);
api.closeWatch();assert.equal(stored,'','closing does not resurrect the old remembered queue during unload');
ctx.watchItems=original.map(x=>({...x}));ctx.watchIndex=1;
assert.equal(api.queueRememberTouch(),true,'reopening the same queue after close must save it again');
assert.equal(JSON.parse(stored).index,1,'reopened queue remembers its active index');assert.equal(writes,2);
assert.equal(api.queueRememberTouch(),false,'unchanged reopened queue does not write every poll');
console.log('fake remembered queue close and identical reopen passed');
