'use strict';
// FAKE-SUBSET: real registration/start against a fake lifecycle; native attachment is tested separately.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(process.env.TAB_DRAG_BOOT_SOURCE||'additional/tabs/dragging/ZentralTabDrag.uc.js','utf8');
const defs=[];let enabled=true;const target={startTabDrag(){}};const strip={tabDragAndDrop:target,contains:x=>x==='tab'};
const win={ZentralRuntime:{register:d=>defs.push(d)},gBrowser:{isTab:()=>true,tabContainer:strip}};
const Services={prefs:{getBoolPref:()=>enabled}};
vm.runInNewContext(source,{window:win,globalThis:{Services},Services,console});
assert.equal(defs.length,1);assert.equal(defs[0].id,'tab-drag');assert.equal(win.ZentralTabDrag,undefined,'registration alone is inert');
function scope(){const cleanups=[],listeners=[];let active=true,config=null;
 return {own:fn=>cleanups.push(fn),listen:(target,type,fn,opts)=>{listeners.push({target,type,fn,opts});cleanups.push(()=>listeners.splice(listeners.findIndex(l=>l.fn===fn),1))},
 watchNative(spec){config=spec},get config(){return config},get listeners(){return listeners},destroy(){if(!active)return;active=false;for(const fn of cleanups.splice(0).reverse())fn()}}}
const one=scope(),old=defs[0].init({lifecycle:one});assert.equal(win.ZentralTabDrag.destroy,old);assert.equal(one.listeners.length,1);assert.equal(one.listeners[0].type,'unload');
const spec=one.config;assert.equal(spec.resolve(),target);assert.equal(spec.enabled(),true);enabled=false;assert.equal(spec.enabled(),false,'preference gates attachment');enabled=true;
const gate=spec.events.find(e=>e?.type==='mousedown');assert.equal(gate.filter({isTrusted:true,button:0,target:'tab'}),true);for(const e of [{isTrusted:false,button:0,target:'tab'},{isTrusted:true,button:1,target:'tab'},{isTrusted:true,button:0,target:'outside'}])assert.equal(gate.filter(e),false,'only a trusted primary tab press can trigger synchronous recovery');
const two=scope(),current=defs[0].init({lifecycle:two});old();assert.equal(win.ZentralTabDrag.destroy,current,'old scope cannot delete replacement');assert.equal(one.listeners.length,0,'old scope listener removed');
two.listeners[0].fn();assert.equal(win.ZentralTabDrag,undefined,'unload tears down current owner');assert.equal(two.listeners.length,0);current();
console.log('fake tab-drag registration, trusted recovery gate and lifecycle ownership passed');
