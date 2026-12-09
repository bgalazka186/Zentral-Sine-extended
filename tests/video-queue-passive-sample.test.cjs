'use strict';
// Fake-only diagnostic: no Gecko playback or audio claims.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync('tests/console/video-queue-passive-sample.js','utf8');
async function world({change=false,ad=false,move=true}={}){
 const lines=[],g={},browser={isConnected:true,browsingContext:{currentWindowGlobal:g}},lease={owner:'queue',browser};
 const s={session:2,index:0,time:0,paused:true,muted:false,playing:true,entryState:{kind:'ok'},title:'PRIVATE'};
 const w={ZentralMediaPlayer:{current:lease},ZentralVideoPreview:{watchQueue:{state:()=>({...s})}},setTimeout(fn){if(move){s.time=2;s.paused=false}if(ad)s.entryState={kind:'ad'};if(change)browser.browsingContext.currentWindowGlobal={};fn()}};
 const ctx={Services:{wm:{getMostRecentWindow:()=>w}},Cc:{'@mozilla.org/widget/clipboardhelper;1':{getService:()=>({copyString:x=>lines.push(x)})}},Ci:{nsIClipboardHelper:{}},console:{log(){}},Number};
 await vm.runInNewContext(src,ctx);return lines[0];
}
(async()=>{const line=await world();assert.match(line,/clock=advancing/);assert.match(line,/paused=no/);assert.match(line,/auto-identity=none-or-unknown/);assert.match(line,/auto-activation=none-or-unknown/);assert.match(line,/auto-play=none-or-unknown/);assert.match(line,/auto-rejection=none-or-unknown/);assert.doesNotMatch(line,/PRIVATE|https?:/);
assert.match(await world({move:false}),/clock=not-advancing/);assert.match(await world({ad:true}),/SKIP=ad/);assert.match(await world({change:true}),/SKIP=player-changed/);
assert.doesNotMatch(src,/\.poll\(|\.play\(|togglePlay|notifyUserGestureActivation\(|set(?:Bool|Int|String)Pref|sendQuery\(/);
console.log('fake passive queue sampler: bounded identity, ad and clock checks');})().catch(e=>{console.error(e);process.exitCode=1});
