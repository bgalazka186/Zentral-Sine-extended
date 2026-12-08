'use strict';
// Deliberately red fake timing counterexample: it does not establish Gecko message ordering.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {functionBlock}=require('../helpers/source-blocks.cjs');
const source=fs.readFileSync(path.join(__dirname,'../../additional/video/ZentralVideoPreview.uc.js'),'utf8');
const pending=[],scope={queueSettings:null,settingsAnswered:new Set(),settingsApplied:new Set(),settingsSettle:null,
 watchBrowser:{},watchLease:{},watchMedia:{id:1},
 queueMedia:()=>scope.watchMedia,actorQuery:()=>new Promise((resolve,reject)=>pending.push({resolve,reject})),Number,Math,Set,Promise};
const names=['queueSettingsReset','queuePlayerLive','queueSettingsLearn','queueSettingsWanted','queueSettingsApply'];
const api=vm.runInNewContext(names.map(n=>functionBlock(source,n).text).join('\n')+'\n({queueSettingsReset,queueSettingsLearn,queueSettingsApply})',scope);
(async()=>{
 api.queueSettingsReset(); api.queueSettingsLearn({id:1,volume:.5,playbackRate:1.25,muted:false});
 scope.watchMedia={id:2};api.queueSettingsLearn({id:2,volume:1,playbackRate:1,muted:false});
 assert.equal(api.queueSettingsApply({id:2}),true);assert.equal(pending.length,2,'volume and rate are separate writes');
 pending[0].resolve({selfActionAt:100});await Promise.resolve();
 const learned=api.queueSettingsLearn({id:2,volume:.5,playbackRate:1,muted:false,selfActionAt:100});
 assert.equal(learned,false,'a first write acknowledgement cannot make a pre-second-write read authoritative');
 assert.equal(scope.queueSettings.rate,1.25,'a partial read cannot overwrite the carried rate');
 console.log('fake independent settings acknowledgement ownership passed');
})().catch(error=>{console.error(error);process.exitCode=1;});
