'use strict';
// The saved queue is one slot: nothing may drop a list without keeping it, or clear a copy it did not write.
// FAKE-SUBSET: actual remember/history functions over a fake preference store.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const src=fs.readFileSync(path.join(__dirname,'../additional/video/ZentralVideoPreview.uc.js'),'utf8');
const store={};
const list=(...ids)=>ids.map(id=>({url:'https://youtu.be/'+id,title:id}));
const ctx={watchItems:[],watchIndex:0,watchCard:{},
 QUEUE_REMEMBER_KEY:'saved',QUEUE_REMEMBER_MAX:200,QUEUE_HISTORY_KEY:'history',QUEUE_HISTORY_MAX:8,QUEUE_HISTORY_CHARS:200000,
 queueRememberOn:()=>true,
 Services:{prefs:{getStringPref:(k,d)=>store[k]??d,setStringPref:(k,v)=>{store[k]=v},clearUserPref:k=>{delete store[k]}}}};
const names=['queueRememberOwned','queueSnapshotValid','queueSavedSnapshot','queueHistoryRead','queueHistoryAdd',
 'queueHistoryBeforeWrite','queueHistoryChoices','queueRememberSave','queueRememberClear'];
const api=vm.runInNewContext('let queueRememberWritten=null;\n'+names.map(n=>functionBlock(src,n).text).join('\n')+
 '\n({queueRememberSave,queueRememberClear,queueRememberOwned,queueHistoryRead,queueHistoryChoices})',ctx);
const urls=snapshot=>snapshot.items.map(row=>row.title).join('');
const history=()=>Array.from(api.queueHistoryRead(),urls);

ctx.watchItems=list('a','b','c');api.queueRememberSave();
assert.deepEqual(history(),[],'a first save drops nothing');
ctx.watchItems=list('a','b','c','d');api.queueRememberSave();
assert.deepEqual(history(),[],'a growing list drops nothing');
ctx.watchItems=list('a','b','c');api.queueRememberSave();
ctx.watchItems=list('a','b');api.queueRememberSave();
assert.deepEqual(history(),['abcd'],'deleting rows one by one keeps the full list once');
ctx.watchItems=list('x');api.queueRememberSave();
assert.deepEqual(history(),['abcd'],'a list the newest entry already holds is not repeated');
ctx.watchItems=list('e','f');api.queueRememberSave();
assert.deepEqual(history(),['abcd'],'a single video is not kept');
api.queueRememberClear();
assert.deepEqual(history(),['ef','abcd'],'closing keeps the list');

ctx.watchItems=list('g','h');api.queueRememberSave();assert.equal(api.queueRememberOwned(),true);
store.saved=JSON.stringify({index:0,items:list('other','window')});
assert.equal(api.queueRememberOwned(),false,'another window wrote the slot, so this one must not clear it');

ctx.watchCard=null;
assert.equal(urls(api.queueHistoryChoices()[0]),'otherwindow','with no card the saved queue is offered first');

for(let i=0;i<20;i++){ctx.watchItems=list('p'+i,'q'+i);api.queueRememberSave();}
assert.equal(api.queueHistoryRead().length,8,'the history is capped');
store.history='{broken';
assert.deepEqual(history(),[],'a corrupt history reads as empty');

assert.match(src,/closeWatch\(\{preserveRemembered:true\}\); if \(typeof queueChatClose/,'disabling the feature keeps the saved queue');
assert.match(src,/!watchCard && typeof queueRememberResume === 'function' && queueRememberResume\(\)/,'an add restores a pending queue before planning');
console.log('queue loss safeguards and history passed');
