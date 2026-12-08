'use strict';
// FAKE-SUBSET: tests explicit action and teardown, not Gecko activation or playback.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('tests/console/video-delayed-autoplay-probe.js','utf8');
function world({paused=true,owner='queue',fail=false}={}) {
 const copies=[],nodes=[],timers=new Map(); let next=0,calls=0;
 const root={appendChild:n=>nodes.push(n)};
 const doc={documentElement:root, createElementNS:(_ns,tag)=>({tag,style:{},children:[],listeners:{},appendChild(n){this.children.push(n)},addEventListener(k,fn){this.listeners[k]=fn},remove(){this.removed=true}})};
 const bc={currentWindowGlobal:{},notifyStartDelayedAutoplayMedia(){calls++;if(fail)throw Error('PRIVATE error')}};
 const lease={owner,browser:{isConnected:true,currentURI:{host:'www.youtube-nocookie.com'},browsingContext:bc}};
 let state={session:1,index:0,playing:true,paused,time:0,muted:false,volume:1,autoplay:{result:'paused-at-start'}};
 const w={gBrowser:{},document:doc,ZentralMediaPlayer:{current:lease},ZentralVideoPreview:{watchQueue:{state:()=>state}},setTimeout(fn,ms){let id=++next;timers.set(id,{fn,ms});return id},clearTimeout(id){timers.delete(id)}};
 const context={Services:{wm:{getMostRecentWindow:()=>w}},Cc:{'@mozilla.org/widget/clipboardhelper;1':{getService:()=>({copyString:s=>copies.push(s)})}},Ci:{nsIClipboardHelper:{}},console:{log(){}},Number};
 const run=()=>vm.runInNewContext(src,context);
 const button=i=>nodes[0].children[i].listeners.click;
 const fireTimer=ms=>{const match=[...timers].find(([,t])=>t.ms===ms);assert.ok(match,'timer exists '+ms);timers.delete(match[0]);match[1].fn()};
 return {run,w,nodes,timers,copies,lease,button,fireTimer,bc,get calls(){return calls},setState:s=>state={...state,...s}};
}
let a=world();a.run();assert.equal(a.calls,0,'pasting alone never starts media');assert.equal(a.nodes.length,1);a.run();assert.match(a.copies.at(-1),/already installed/);
a.button(0)({isTrusted:false});assert.equal(a.calls,0,'untrusted click cannot activate playback');
a.button(0)({isTrusted:true});assert.equal(a.calls,1,'explicit trusted start calls method once');assert.equal(a.nodes[0].removed,true,'controls removed after start');
a.button(0)({isTrusted:true});assert.equal(a.calls,1,'stale click cannot trigger activation twice');assert.ok([...a.timers.values()].some(t=>t.ms===5000),'stale click cannot cancel active sample');
a.setState({paused:false,time:4,muted:false});a.fireTimer(5000);assert.match(a.copies.at(-1),/before-paused=yes/);assert.match(a.copies.at(-1),/after-paused=no/);assert.doesNotMatch(a.copies.at(-1),/https?:|PRIVATE|youtube-nocookie/i,'no sensitive output');assert.equal(a.timers.size,0);assert.equal(a.w.__zentralDelayedAutoplayProbe,undefined,'all resources released');
a=world();a.run();a.button(1)({isTrusted:true});assert.equal(a.calls,0,'cancel never starts media');assert.equal(a.timers.size,0);assert.equal(a.w.__zentralDelayedAutoplayProbe,undefined);
a=world();a.run();a.fireTimer(60000);assert.equal(a.calls,0);assert.equal(a.nodes[0].removed,true,'unanswered probe times out');
a=world({paused:false});a.run();assert.equal(a.nodes.length,0);assert.match(a.copies.at(-1),/SKIP/,'playing media is not resumed');
a=world();a.run();a.w.ZentralMediaPlayer.current={};a.button(0)({isTrusted:true});assert.equal(a.calls,0);assert.match(a.copies.at(-1),/changed/,'stale lease never starts');
a=world();a.run();a.bc.currentWindowGlobal={};a.button(0)({isTrusted:true});assert.equal(a.calls,0);assert.match(a.copies.at(-1),/changed/,'navigated document never starts');
a=world({fail:true});a.run();a.button(0)({isTrusted:true});assert.equal(a.calls,1);assert.match(a.copies.at(-1),/unavailable/);assert.match(a.copies.at(-1),/activation attempted/,'a throw may still have started playback');assert.doesNotMatch(a.copies.at(-1),/PRIVATE/);assert.equal(a.timers.size,0);
assert.doesNotMatch(src,/addFromPrincipal|set(?:Bool|Int|String)Pref|sendQuery\(|\.start\(|\.close\(/,'no permissions, actor actions or queue replacement');
console.log('VQ-3.3 delayed-autoplay probe fake-only action and cleanup passed');
