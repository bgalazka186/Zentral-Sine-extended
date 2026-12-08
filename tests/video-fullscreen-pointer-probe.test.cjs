'use strict';
// FAKE-SUBSET: event counting/cleanup/privacy; not Gecko remote-event delivery or a performance measurement.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync(process.env.VQ_FULL_POINTER_PROBE||'tests/console/video-fullscreen-pointer-probe.js','utf8');
function world({full=true,timerFailure=false}={}){
 let now=0,next=0;const listeners=new Map(),timers=new Map(),reports=[],logs=[];
 const browser={isConnected:true,browsingContext:{currentWindowGlobal:{}}},stage={},head={};
 const card={hasAttribute:n=>n==='data-enlarged-fullscreen'&&full,querySelector:s=>({'.zvp-queue-stage':stage,'.zvp-queue-browser':browser,'.zvp-card-head':head}[s]||null)};
 const lease={owner:'queue',browser},w={gBrowser:{},ZentralMediaPlayer:{current:lease},document:{getElementById:()=>card},
  performance:{now:()=>now},setTimeout(fn,ms){if(timerFailure && ms===16000)throw Error('private');const id=++next;timers.set(id,{fn,ms});return id},clearTimeout(id){timers.delete(id)},
  addEventListener(type,fn){listeners.set(type,fn)},removeEventListener(type,fn){if(listeners.get(type)===fn)listeners.delete(type)}};
 const ctx={Services:{wm:{getMostRecentWindow:()=>w}},Cc:{'@mozilla.org/widget/clipboardhelper;1':{getService:()=>({copyString:s=>reports.push(s)})}},Ci:{nsIClipboardHelper:{}},console:{log:s=>logs.push(s)}};
 return {w,browser,stage,head,listeners,timers,reports,logs,run:()=>vm.runInNewContext(src,ctx),
  at(ms){now=ms},move(path){listeners.get('pointermove')?.({composedPath:()=>path})},fire(ms){const [id,t]=[...timers].find(([,t])=>t.ms===ms)||[];assert.ok(t,'expected timer '+ms);timers.delete(id);t.fn();}};
}
let a=world();a.run();assert.equal(a.listeners.size,2,'one pointer listener and one window-unload cleanup listener installed');assert.ok(a.listeners.has('pointermove'));
a.at(1000);a.move([a.head]);a.at(9000);a.move([a.browser,a.stage]);a.fire(16000);
assert.equal(a.listeners.size,0,'completion removes listener');assert.equal(a.timers.size,0,'completion clears timers');
assert.equal(a.w.__zvpFullscreenPointerProbe,undefined,'completion releases probe guard');
assert.match(a.reports.at(-1),/header-phase=.*1/);assert.match(a.reports.at(-1),/picture-phase=.*1/);
assert.doesNotMatch(a.reports.at(-1),/https?:|title|clientX|clientY|secret/i,'report contains no path, title, event data or coordinates');
a=world();a.run();a.w.__zvpFullscreenPointerProbe.stop();assert.equal(a.listeners.size,0,'abort removes listener');assert.equal(a.timers.size,0,'abort clears timers');assert.match(a.reports.at(-1),/cancelled/i);
a=world();a.run();a.browser.browsingContext.currentWindowGlobal={};a.fire(16000);assert.equal(a.listeners.size,0);assert.match(a.reports.at(-1),/SKIP.*changed/i,'document replacement cannot be attributed to old player');
a=world({full:false});a.run();assert.equal(a.listeners.size,0);assert.equal(a.timers.size,0);assert.match(a.reports.at(-1),/SKIP.*fullscreen/i);
a=world({timerFailure:true});a.run();assert.equal(a.listeners.size,0,'partial installation failure removes listeners');assert.equal(a.timers.size,0,'partial installation failure clears prior timer');assert.match(a.reports.at(-1),/SKIP/);assert.doesNotMatch(a.reports.at(-1),/private/);
a=world();a.run();a.listeners.get('unload')();assert.equal(a.listeners.size,0,'window unload removes listeners');assert.equal(a.timers.size,0,'window unload clears timers');
a=world();a.run();a.run();assert.equal(a.listeners.size,2,'duplicate paste does not install additional listeners');assert.match(a.reports.at(-1),/already running/i);a.w.__zvpFullscreenPointerProbe.stop();
console.log('VQ-1.37 fake pointer probe privacy and cleanup passed');
