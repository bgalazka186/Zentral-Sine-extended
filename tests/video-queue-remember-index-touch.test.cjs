'use strict';
// FAKE-SUBSET: actual remembered-queue write gate; no preference or Zen profile is touched.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const root=process.env.VQ_REMEMBER_ROOT||path.resolve(__dirname,'..');
const src=fs.readFileSync(path.join(root,'additional/video/ZentralVideoPreview.uc.js'),'utf8');
let stored='',writes=0;
const ctx={watchItems:[{url:'https://youtu.be/aaaaaaaaaaa',title:'first'},{url:'https://youtu.be/bbbbbbbbbbb',title:'second'}],
 watchIndex:0,queueRememberSeen:'',QUEUE_REMEMBER_PREF:'remember',QUEUE_REMEMBER_KEY:'saved',QUEUE_REMEMBER_MAX:200,
 Services:{prefs:{getBoolPref:()=>true,setStringPref:(k,v)=>{stored=v;writes++},clearUserPref:()=>{stored=''}}}};
const names=['queueRememberOn','queueRememberSave','queueRememberClear','queueRememberSignature','queueRememberTouch'];
const api=vm.runInNewContext(names.map(n=>functionBlock(src,n).text).join('\n')+'\n({queueRememberTouch})',ctx);
assert.equal(api.queueRememberTouch(),true);assert.equal(JSON.parse(stored).index,0);assert.equal(writes,1);
assert.equal(api.queueRememberTouch(),false,'an unchanged poll does not rewrite preferences');assert.equal(writes,1);
ctx.watchIndex=1;assert.equal(api.queueRememberTouch(),true,'changing only the active queue index saves the new position');
assert.equal(JSON.parse(stored).index,1,'remembered queue contains the new active index');assert.equal(writes,2);
assert.equal(api.queueRememberTouch(),false,'subsequent unchanged polls do not rewrite the new index');
ctx.watchItems[0].watched=true;assert.equal(api.queueRememberTouch(),true,'watched marks still trigger a save');assert.equal(writes,3);
console.log('fake remembered active-index write gate passed');
