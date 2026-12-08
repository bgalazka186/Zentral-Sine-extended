'use strict';
// FAKE-SUBSET: actual remembered-queue reader with a fake pref; not Gecko persistence.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const root=process.env.VQ_FILTERED_INDEX_ROOT||path.resolve(__dirname,'..');
const src=fs.readFileSync(path.join(root,'additional/video/ZentralVideoPreview.uc.js'),'utf8');
let stored='';
const ctx={QUEUE_REMEMBER_PREF:'remember',QUEUE_REMEMBER_KEY:'saved',QUEUE_REMEMBER_MAX:200,
 Services:{prefs:{getBoolPref:()=>true,getStringPref:()=>stored}}};
const api=vm.runInNewContext(['queueRememberOn','queueRememberLoad'].map(n=>functionBlock(src,n).text).join('\n')+'\n({queueRememberLoad})',ctx);
const a={url:'https://youtu.be/aaaaaaaaaaa',title:'A'},b={url:'https://youtu.be/bbbbbbbbbbb',title:'B'};
stored=JSON.stringify({index:1,items:[{url:'bad'},a,b]});let loaded=api.queueRememberLoad();
assert.equal(loaded.items[loaded.index].title,'A','valid saved current entry stays selected when an earlier invalid row is filtered');
assert.equal(loaded.index,0,'the current index maps to the surviving row, not its previous raw position');
stored=JSON.stringify({index:2,items:[a,{url:''},b]});loaded=api.queueRememberLoad();
assert.equal(loaded.items[loaded.index].title,'B','a later valid current entry stays selected after a missing address');
stored=JSON.stringify({index:1,items:[a,b]});loaded=api.queueRememberLoad();assert.equal(loaded.index,1,'unchanged valid rows preserve their index');
stored=JSON.stringify({index:100,items:[a,b]});loaded=api.queueRememberLoad();assert.equal(loaded.index,1,'an out-of-range saved index keeps the existing clamped fallback');
stored=JSON.stringify({index:1,items:[a,{url:'bad'},b]});loaded=api.queueRememberLoad();assert.equal(loaded.index,1,'a removed current row retains the existing clamped fallback');
console.log('fake remembered queue filtered index mapping passed');
