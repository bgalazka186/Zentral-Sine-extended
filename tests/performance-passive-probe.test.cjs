'use strict';
// FAKE-SUBSET: verifies bounded read-only counters and cleanup, not Gecko CPU, paint or causal attribution.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync(process.env.PERF_PASSIVE_SOURCE||'tests/console/performance-passive-probe.js','utf8');
let ms=0, observer, timer, tick, raf, output=[],copies=[], disconnected=0, intervalCleared=0, rafCancelled=0;
let states={panels:'active','panel-enhancements':'active',rss:'active'};
const doc={visibilityState:'visible'}, events=new Map();
class Observer {constructor(cb){this.cb=cb;observer=this}observe(node,opts){assert.equal(node,doc);assert.equal(opts.attributes,true);assert.equal(opts.subtree,true);assert.equal(opts.attributeOldValue,undefined)}takeRecords(){return []}disconnect(){disconnected++}}
const w={document:doc,performance:{now:()=>ms},innerWidth:1000,innerHeight:800,devicePixelRatio:1,
 ZentralRuntime:{snapshot:()=>({features:Object.entries(states).map(([id,state])=>({id,state,reason:'PRIVATE_REASON'}))})},
 MutationObserver:Observer,requestAnimationFrame(f){raf=f;return 3},cancelAnimationFrame(){rafCancelled++},
 setInterval(f,n){assert.equal(n,1000);tick=f;return 4},clearInterval(){intervalCleared++},
 setTimeout(f,n){assert.equal(n,45000);timer=f;return 5},clearTimeout(){},
 addEventListener(k,f){events.set(k,f)},removeEventListener(k){events.delete(k)}};
const ctx={Services:{wm:{getMostRecentWindow:()=>w}},Cc:{'@mozilla.org/widget/clipboardhelper;1':{getService:()=>({copyString:s=>copies.push(s)})}},Ci:{nsIClipboardHelper:{}},console:{log:s=>output.push(s)},Number,Math,Set,Map};
assert.match(vm.runInNewContext(src,ctx),/45 seconds/);assert.ok(w.__zentralPerfObserve);
const target={localName:'tab',get id(){throw Error('must not read ID')},get textContent(){throw Error('must not read content')}};
observer.cb([{type:'attributes',attributeName:'data-active',target},{type:'attributes',attributeName:'secret-private-attribute',target},{type:'childList',target}]);
ms=1000;states.panels='suspended';tick();raf(1000);ms=1100;raf(1100);
assert.match(vm.runInNewContext(src,ctx),/already running/i,'duplicate runs are refused');
ms=45000;timer();assert.equal(disconnected,1);assert.equal(intervalCleared,1);assert.equal(rafCancelled,1);assert.equal(events.has('unload'),false);assert.equal(w.__zentralPerfObserve,undefined);
assert.equal(copies.length,1);assert.equal(copies[0],output[0]);assert.match(output[0],/panels:active>suspended/);assert.match(output[0],/tab-attributes=2/);assert.match(output[0],/data-active=1/);assert.match(output[0],/other=1/);assert.match(output[0],/frames-over-50=1/);assert.doesNotMatch(output[0],/secret-private|PRIVATE_REASON/);
observer.cb([{type:'attributes',attributeName:'data-active',target}]);timer();assert.equal(output.length,1,'stale callbacks cannot emit a second report');
console.log('passive performance probe bounds, privacy, states, frames and cleanup fake tests passed');
