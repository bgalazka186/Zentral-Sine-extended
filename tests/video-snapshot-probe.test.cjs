'use strict';
// FAKE-SUBSET: no Gecko rendering is modelled; this tests privacy, ownership and cleanup only.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const probe = fs.readFileSync(process.env.VQ_SNAPSHOT_PROBE || 'tests/console/video-snapshot-probe.js', 'utf8');
function world({owner='queue', fail=false, changed=false, navigated=false}={}) {
  const logs=[], copies=[], timers=new Map(), nodes=[]; let next=0, closed=0;
  const make = tag => ({tag,style:{},children:[], listeners:{}, append(...children){this.children.push(...children)},
    addEventListener(type,fn){this.listeners[type]=fn}, remove(){this.removed=true},
    getContext(){return {drawImage(){}}}});
  const root=make('root'); root.append=(node)=>nodes.push(node);
  const browser={isConnected:true, getBoundingClientRect:()=>({width:640,height:360}), browsingContext:{currentWindowGlobal:{
    drawSnapshot(){ if(fail) return Promise.reject(new Error('secret url')); return Promise.resolve({width:480,height:270,close(){closed++}}); }
  }}};
  const lease={owner,browser}, w={gBrowser:{}, ZentralMediaPlayer:{current:lease}, DOMRect:class {constructor(x,y,width,height){Object.assign(this,{x,y,width,height})}},
    document:{documentElement:root,createElementNS:(_ns,tag)=>make(tag)},
    setTimeout(fn,ms){const id=++next;timers.set(id,{fn,ms});return id},clearTimeout(id){timers.delete(id)}};
  if(changed) browser.browsingContext.currentWindowGlobal.drawSnapshot=()=>{ w.ZentralMediaPlayer.current={}; return Promise.resolve({width:480,height:270,close(){closed++}}); };
  if(navigated) browser.browsingContext.currentWindowGlobal.drawSnapshot=()=>{ browser.browsingContext.currentWindowGlobal={}; return Promise.resolve({width:480,height:270,close(){closed++}}); };
  const context={Services:{wm:{getMostRecentWindow:()=>w}}, Cc:{'@mozilla.org/widget/clipboardhelper;1':{getService:()=>({copyString:s=>copies.push(s)})}}, Ci:{nsIClipboardHelper:{}},
    console:{log:s=>logs.push(s)}, Promise, Number, Math};
  return {run:()=>vm.runInNewContext(probe,context),w,nodes,timers,logs,copies,get closed(){return closed}};
}
(async()=>{
 let a=world(); await a.run(); await a.run(); assert.equal(a.nodes.length,1,'a second probe cannot stack previews'); assert.match(a.copies.at(-1),/already running/); assert.equal(a.closed,1,'snapshot resource closes after drawing');
 assert.equal(a.nodes.length,1,'only a local preview is shown');
 const [caption,canvas,buttons]=a.nodes[0].children;
 assert.equal(canvas.tag,'canvas'); assert.equal(buttons.children.length,3);
 buttons.children[0].listeners.click(); assert.equal(a.nodes[0].removed,true,'answer removes preview');
 assert.equal(a.timers.size,0,'answer cancels cleanup timer'); assert.equal(a.w.__zentralSnapshotProbeRunning,undefined,'answer releases the run guard'); assert.match(a.copies.at(-1),/picture visible/);
 assert.doesNotMatch(a.copies.at(-1),/https?:|secret|data:image/i,'report contains no frame or address');
 a=world({owner:'notes'}); await a.run(); assert.equal(a.nodes.length,0,'other player owners are untouched'); assert.match(a.copies.at(-1),/SKIP/);
 a=world({fail:true}); await a.run(); assert.equal(a.nodes.length,0); assert.doesNotMatch(a.copies.at(-1),/secret/,'errors do not leak content');
 a=world({changed:true}); await a.run(); assert.equal(a.closed,1); assert.equal(a.nodes.length,0,'a stale lease cannot show a picture');
 a=world({navigated:true}); await a.run(); assert.equal(a.closed,1,'navigated bitmap is released'); assert.equal(a.nodes.length,0,'a stale document cannot show a picture after navigation within the same lease'); assert.match(a.copies.at(-1),/SKIP/);
 a=world(); await a.run(); const cleanup=[...a.timers.values()].find(t=>t.ms===30000); assert.ok(cleanup,'preview has a bounded lifetime'); cleanup.fn(); assert.equal(a.nodes[0].removed,true); assert.match(a.copies.at(-1),/unanswered/);
 console.log('VQ-11.3 snapshot probe fake-only privacy and cleanup passed');
})().catch(e=>{console.error(e);process.exitCode=1});
