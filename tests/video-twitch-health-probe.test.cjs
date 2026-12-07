'use strict';
// FAKE-SUBSET: read-only samples and privacy; no claim about Twitch or Gecko.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('tests/console/video-twitch-health-probe.js','utf8');
function world({host='player.twitch.tv', missing=false}={}) {
 const reports=[],copies=[],timers=[];
 const lease={owner:'queue',browser:{isConnected:true,currentURI:{host}}};
 let state={session:1,index:0,playing:true,time:12,paused:false,autoplay:{result:'playing'},entryState:{kind:'ok'},private:'SECRET'};
 const w={gBrowser:{},ZentralMediaPlayer:{current:lease},ZentralVideoPreview:{watchQueue:{state:()=>state}},setTimeout:(fn,ms)=>{timers.push({fn,ms});return timers.length}};
 if(missing)w.ZentralVideoPreview=null;
 const scope={Services:{wm:{getMostRecentWindow:()=>w}}, console:{log:x=>reports.push(x)}, Cc:{'@mozilla.org/widget/clipboardhelper;1':{getService:()=>({copyString:s=>copies.push(s)})}}, Ci:{nsIClipboardHelper:{}}, Number};
 return {run:()=>vm.runInNewContext(src,scope),w,timers,copies,lease,setState:s=>state={...state,...s}};
}
let a=world();a.run();assert.equal(a.timers.length,1);assert.equal(a.timers[0].ms,5000);a.run();assert.match(a.copies.at(-1),/already running/,'re-entry is refused');
a.setState({time:16});a.timers[0].fn();assert.match(a.copies.at(-1),/clock=advancing/);assert.doesNotMatch(a.copies.at(-1),/SECRET|player\.twitch\.tv|https?:/,'report excludes host and state data');assert.equal(a.w.__zentralTwitchProbeRunning,undefined,'guard released');
a=world({host:'youtube.com'});a.run();assert.equal(a.timers.length,0);assert.match(a.copies.at(-1),/SKIP/,'non-Twitch players are not inspected');
a=world();a.run();a.w.ZentralMediaPlayer.current={owner:'queue',browser:{}};a.timers[0].fn();assert.match(a.copies.at(-1),/changed/,'a replaced lease cannot be compared');
a=world({missing:true});a.run();assert.match(a.copies.at(-1),/SKIP/);
assert.doesNotMatch(src,/\.start\(|\.close\(|loadURI|set(?:Bool|Int|String)Pref/,'no queue, navigation or preference writes');
console.log('VQ-1.19 Twitch probe fake-only privacy and identity passed');
