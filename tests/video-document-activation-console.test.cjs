'use strict';
// Fake-only: sanitized console report and stale queue handling; no Gecko assertion.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync('tests/console/video-document-activation-probe.js','utf8');
async function world(change=false){
 const output=[],lease={owner:'queue',browser:{isConnected:true}},state={session:1,index:0,paused:true,time:0,muted:false,title:'PRIVATE'};
 const w={gBrowser:{},ZentralMediaPlayer:{current:lease},ZentralVideoPreview:{watchQueue:{state:()=>state,async activationSupport(){if(change)w.ZentralMediaPlayer.current={};return {available:true,activated:false}}}}};
 const ctx={Services:{wm:{getMostRecentWindow:()=>w}},Cc:{'@mozilla.org/widget/clipboardhelper;1':{getService:()=>({copyString:s=>output.push(s)})}},Ci:{nsIClipboardHelper:{}},console:{log(){}},Number};
 await vm.runInNewContext(src,ctx);return output[0];
}
(async()=>{const line=await world();assert.match(line,/document-method=yes sticky=no paused=yes clock=zero muted=no/);assert.doesNotMatch(line,/PRIVATE|https?:/);assert.match(await world(true),/SKIP: player changed/);assert.doesNotMatch(src,/\.notifyUserGestureActivation\(|set(?:Bool|Int|String)Pref|sendQuery\(/);console.log('fake activation console probe is bounded and read-only')})().catch(e=>{console.error(e);process.exitCode=1});
