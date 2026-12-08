'use strict';
// FAKE-SUBSET: proves output bounds and read-only behavior, not Gecko policy.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('tests/console/video-autoplay-policy-probe.js','utf8');
function world({owner='queue',host='www.youtube-nocookie.com',permission=2,changed=false}={}) {
 const copies=[];const principal={URI:{scheme:'https',host}};
 const lease={owner,browser:{isConnected:true,browsingContext:{notifyStartDelayedAutoplayMedia(){throw new Error("probe must not activate")},currentWindowGlobal:{documentPrincipal:principal}}}};
 const w={gBrowser:{},ZentralMediaPlayer:{current:lease},ZentralVideoPreview:{watchQueue:{state:()=>({session:1,index:0,playing:true,paused:true,muted:true,volume:0.5,time:0,autoplay:{result:'paused-at-start'},title:'SECRET'})}}};
 const ctx={Services:{wm:{getMostRecentWindow:()=>w},prefs:{getIntPref:()=>1},perms:{testPermissionFromPrincipal:(p,type)=>{assert.equal(p,principal);assert.equal(type,'autoplay-media');if(changed)w.ZentralMediaPlayer.current={};return permission}}},Cc:{'@mozilla.org/widget/clipboardhelper;1':{getService:()=>({copyString:s=>copies.push(s)})}},Ci:{nsIClipboardHelper:{}},console:{log:()=>{}},Number};
 return {run:()=>vm.runInNewContext(src,ctx),copies};
}
let a=world();a.run();assert.match(a.copies[0],/provider=youtube/);assert.match(a.copies[0],/default=1/);assert.match(a.copies[0],/permission=2/);assert.match(a.copies[0],/autoplay=paused-at-start/);assert.match(a.copies[0],/muted=yes volume=positive/,'probe reports bounded observed audio state');assert.match(a.copies[0],/gesture-method=no delayed-method=yes/,'probe checks activation method availability without calling it');assert.doesNotMatch(a.copies[0],/SECRET|https?:|youtube-nocookie/i,'never print address or title');
a=world({host:'elsewhere.invalid'});a.run();assert.match(a.copies[0],/SKIP/,'unsupported principal refused');
a=world({owner:'notes'});a.run();assert.match(a.copies[0],/SKIP/,'foreign lease refused');
a=world({permission:8675309});a.run();assert.match(a.copies[0],/permission=unknown/,'unexpected permissions are bounded');
a=world({changed:true});a.run();assert.match(a.copies[0],/SKIP.*changed/,'stale lease refused');
assert.doesNotMatch(src,/addFromPrincipal|removeFromPrincipal|set(?:Bool|Int|String)Pref|\.start\(|\.close\(|sendQuery\(/,'probe does not write permissions, issue actor controls or start queue');
console.log('VQ-3.5 policy probe fake-only guards passed');
