'use strict';
// FAKE-SUBSET: exercises passive reporting only; hardware and Zen are not modelled.
const fs=require('node:fs'), vm=require('node:vm'), assert=require('node:assert/strict');
const source=fs.readFileSync('tests/console/video-media-keys-probe.js','utf8');
function run({owner='queue', controller=null, pref=true}={}){
 const lines=[],copies=[]; const browser={isConnected:true,browsingContext:{mediaController:controller}};
 const w={gBrowser:{},ZentralMediaPlayer:{current:{owner,browser}}};
 const scope={Services:{wm:{getMostRecentWindow:()=>w},prefs:{getBoolPref:()=>pref}},
  Cc:{'@mozilla.org/widget/clipboardhelper;1':{getService:()=>({copyString:s=>copies.push(s)})}},Ci:{nsIClipboardHelper:{}},
  console:{log:s=>lines.push(s)}};
 vm.runInNewContext(source,scope); return {lines,copies};
}
let calls=0;
const controller={isActive:true,isPlaying:true,isAudible:true,supportedKeys:['nexttrack','previoustrack','SECRET'],metadata:{title:'private title'},nextTrack(){calls++},prevTrack(){calls++}};
let a=run({controller}); assert.match(a.copies[0],/controller=present/); assert.match(a.copies[0],/next-supported=yes/); assert.match(a.copies[0],/previous-supported=yes/);
assert.equal(calls,0,'the probe never invokes a media control'); assert.doesNotMatch(a.copies[0],/SECRET|private title|https?:/,'metadata and arbitrary keys never leave the probe');
a=run({owner:'notes',controller}); assert.match(a.copies[0],/SKIP/,'only the queue lease is inspected');
a=run(); assert.match(a.copies[0],/controller=absent/);
a=run({controller:{get supportedKeys(){throw Error('private title')},get isPlaying(){throw Error('private title')}}}); assert.match(a.copies[0],/next-supported=unknown/); assert.doesNotMatch(a.copies[0],/private title/);
console.log('VQ-11.8 passive media controller probe fake-only passed');
