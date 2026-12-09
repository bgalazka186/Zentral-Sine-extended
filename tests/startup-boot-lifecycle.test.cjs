'use strict';
// FAKE-SUBSET: actual Startup registration/init, delayed restore and owned teardown; not Zen startup.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {document}=require('./helpers/fake-dom.cjs')();
const source=fs.readFileSync(process.env.STARTUP_LIFECYCLE_SOURCE||'additional/tabs/startup/ZentralStartup.uc.js','utf8');
let resolveRestore;const restoring=new Promise(resolve=>{resolveRestore=resolve});
const registrations=[],listeners=new Map(),prefs=new Set(),observers=new Set(),timers=new Map(),sheets=new Set();let next=0,wakes=0;
document.documentElement.toggleAttribute=function(k,on){if(on)this.setAttribute(k,'');else this.removeAttribute(k)};
const tab=document.createElement('tab');tab.pinned=true;tab.linkedPanel='';tab.linkedBrowser={reload(){wakes++}};document.documentElement.appendChild(tab);
const Services={prefs:{getBoolPref:(_,fallback)=>fallback,addObserver:(_,o)=>prefs.add(o),removeObserver:(_,o)=>prefs.delete(o)},
 obs:{addObserver:o=>observers.add(o),removeObserver:o=>observers.delete(o)},io:{newURI:spec=>({spec})}};
const win={ZentralRuntime:{rootURI:'resource://zentral/',register:def=>registrations.push(def)},gBrowser:{tabs:[tab]},gBrowserInit:{delayedStartupFinished:true},
 SessionStore:{promiseAllWindowsRestored:restoring,getCustomTabValue:()=> 'true'},windowUtils:{USER_SHEET:1,loadSheet:s=>sheets.add(s),removeSheet:s=>sheets.delete(s)},
 setTimeout(fn){const id=++next;timers.set(id,fn);return id},clearTimeout(id){timers.delete(id)},
 addEventListener(type,fn){const list=listeners.get(type)||new Set();list.add(fn);listeners.set(type,list)},
 removeEventListener(type,fn){listeners.get(type)?.delete(fn)}};
vm.runInNewContext(source,{window:win,document,globalThis:{Services},Services,Components:{stack:{filename:'resource://zentral/startup'}},console,Promise,Set,WeakSet});
assert.equal(registrations.length,1);assert.equal(registrations[0].id,'startup');assert.equal(listeners.size,0,'registration is inert');
const first=registrations[0].init();assert.equal(registrations[0].init(),first,'repeated init retains same owner');
assert.equal(prefs.size,1);assert.equal(observers.size,1);assert.equal(sheets.size,1);for(const type of ['unload','popupshowing','TabClose']) assert.equal(listeners.get(type).size,1,type);
first();first();assert.equal(prefs.size,0,'preference observer removed');assert.equal(observers.size,0,'startup observer removed');assert.equal(sheets.size,0,'owned stylesheet removed');for(const type of ['unload','popupshowing','TabClose']) assert.equal(listeners.get(type).size,0,type+' removed');assert.equal(win.ZentralStartup,undefined);
const second=registrations[0].init();assert.notEqual(second,first);first();assert.equal(win.ZentralStartup.destroy,second,'retired disposer does not unpublish replacement');assert.equal(prefs.size,1);second();
resolveRestore();setImmediate(()=>{try {assert.equal(timers.size,0,'late restore cannot schedule a wake after teardown');assert.equal(wakes,0,'no tab is woken by stale restore');console.log('fake startup registration and delayed teardown passed')}catch(e){console.error(e);process.exitCode=1}});
