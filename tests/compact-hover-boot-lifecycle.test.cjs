'use strict';
// FAKE-SUBSET: real registration, missing-native-manager startup and cleanup; no claim about live Zen hover.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync(process.env.COMPACT_LIFECYCLE_SOURCE || 'additional/tabs/compact-hover/ZentralCompactHover.uc.js','utf8');
const MAIN='zen.workspace.zentral.experimental.compact_sidebar_hover';
const ENTRY=MAIN+'.window_entry_reveal',REPAIR='zen.workspace.zentral.experimental.sidebar_startup_recalculate';
function world(){
 const regs=[],listeners=[],observers=[],mutations=[],timers=new Map(),prefs=new Map();let id=0;
 const capture=o=>o===true||o?.capture===true;
 const win={ZentralRuntime:{register:d=>regs.push(d)},addEventListener(type,fn,options){listeners.push({type,fn,capture:capture(options)})},
 removeEventListener(type,fn,options){const n=listeners.findIndex(x=>x.type===type&&x.fn===fn&&x.capture===capture(options));if(n>=0)listeners.splice(n,1)},
 setTimeout(fn,delay){const key=++id;timers.set(key,{fn,delay});return key},clearTimeout:key=>timers.delete(key),cancelAnimationFrame(){}};
 const services={prefs:{getBoolPref:(k,f)=>prefs.has(k)?prefs.get(k):f,getIntPref:(_k,f)=>f,
 addObserver:(key,observer)=>observers.push({key,observer}),removeObserver:(key,observer)=>{const n=observers.findIndex(x=>x.key===key&&x.observer===observer);if(n>=0)observers.splice(n,1)}}};
 class MO{constructor(cb){this.cb=cb;this.live=false;mutations.push(this)}observe(){this.live=true}disconnect(){this.live=false}}
 const document={documentElement:{},getElementById:()=>null};
 vm.runInNewContext(src,{window:win,document,globalThis:{Services:services},MutationObserver:MO,console,Number,Math,Date});
 function fire(key,value){prefs.set(key,value);for(const x of [...observers])if(x.key===key)x.observer.observe(null,'nsPref:changed',key)}
 return {win,regs,listeners,observers,mutations,timers,fire};
}
let w=world();assert.equal(w.regs.length,1);assert.equal(w.regs[0].id,'compact-hover');assert.equal(w.listeners.length,0,'registration is passive');assert.equal(w.timers.size,0);assert.equal(w.observers.length,0);
const old=w.regs[0].init();assert.equal(typeof old,'function');assert.equal(w.observers.length,3);assert.equal(w.listeners.filter(x=>x.type==='unload').length,1);assert.equal(w.timers.size,0,'disabled boot schedules no probe');
w.fire(MAIN,true);assert.equal(w.win.ZentralRuntime.compactHoverStatus.stage,'waiting for native compact sidebar');assert.equal(w.mutations.filter(x=>x.live).length,1);assert.equal(w.timers.size,1,'missing manager uses a bounded startup probe');assert.ok(w.listeners.some(x=>x.type==='MozAfterPaint'),'native readiness has a recovery path');
const oldObserver=w.observers.find(x=>x.key===MAIN).observer;old();assert.equal(w.observers.length,0);assert.equal(w.listeners.length,0);assert.equal(w.timers.size,0);assert.equal(w.mutations.filter(x=>x.live).length,0);
const next=w.regs[0].init();assert.equal(w.observers.length,3);assert.equal(w.mutations.filter(x=>x.live).length,1);const timerCount=w.timers.size, repairStatus=w.win.ZentralRuntime.sidebarLayoutRepair.stage;old();assert.equal(w.win.ZentralRuntime.sidebarLayoutRepair.stage,repairStatus,'old destroy cannot overwrite the new diagnostic');oldObserver.observe(null,'nsPref:changed',MAIN);assert.equal(w.observers.length,3,'stale old cleanup preserves current observers');assert.equal(w.mutations.filter(x=>x.live).length,1);assert.equal(w.timers.size,timerCount,'stale callbacks do not add or cancel new timers');
next();next();assert.equal(w.observers.length,0);assert.equal(w.listeners.length,0);assert.equal(w.timers.size,0);assert.equal(w.mutations.filter(x=>x.live).length,0);
console.log('compact hover fake registration and waiting-manager lifecycle passed');
