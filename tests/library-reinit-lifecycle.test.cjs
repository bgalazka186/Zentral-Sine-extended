'use strict';
// FAKE-SUBSET: real Library init/teardown and preference observers; not a Zen layout test.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(process.env.LIBRARY_LIFECYCLE_SOURCE || 'additional/library/ZentralLibraryResize.uc.js','utf8');
const regs=[],obs=[],attrs=new Map(),vars=new Map(),styles=[],hooks=[];
const store=new Map([
 ['zen.workspace.zentral.library.custom_background',true],
 ['zen.workspace.zentral.library.custom_background.color','#123456'],
 ['zen.workspace.zentral.library.custom_background.opacity',100],
]);
const root={getAttribute:k=>attrs.has(k)?attrs.get(k):null,setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k),
 style:{getPropertyValue:k=>vars.get(k)||'',setProperty:(k,v)=>vars.set(k,v),removeProperty:k=>vars.delete(k)},
 appendChild:n=>{styles.push(n);n.isConnected=true}};
const prefs={getPrefType(k){const v=store.get(k);return typeof v==='boolean'?128:typeof v==='number'?64:typeof v==='string'?32:0},
 getBoolPref:(k,f=false)=>store.has(k)?store.get(k):f,getIntPref:(k,f=0)=>store.has(k)?store.get(k):f,getStringPref:(k,f='')=>store.has(k)?store.get(k):f,
 addObserver:(k,o)=>obs.push({k,o}),removeObserver:(k,o)=>{const i=obs.findIndex(x=>x.k===k&&x.o===o);if(i>=0)obs.splice(i,1)}};
const doc={documentElement:root,getElementById:()=>null,createElement:()=>({remove(){this.isConnected=false}}),addEventListener(){},removeEventListener(){}};
const runtime={register:def=>regs.push(def),registerSettingsHook(){let live=true;const hook={active:()=>live};hooks.push(hook);return()=>{live=false}}};
const win={ZentralRuntime:runtime,ZentralModuleLoader:{readText:(file)=>fs.readFileSync(path.join(process.cwd(),file),'utf8')},CSS:{supports:()=>true},removeEventListener(){},addEventListener(){},cancelAnimationFrame(){}};
vm.runInNewContext(source,{window:win,document:doc,globalThis:{Services:{prefs}},console,Number,Math,Set});
assert.equal(regs.length,1);assert.equal(regs[0].id,'library-resize');assert.equal(obs.length,0,'registration must not start observers');
const old=regs[0].init();assert.equal(obs.length,7);assert.equal(attrs.get('zentral-library-background'),'custom');assert.equal(vars.get('--zentral-library-background'),'#123456');
const staleBackground=obs.find(x=>x.k==='zen.workspace.zentral.library.custom_background').o;
old();assert.equal(obs.length,0);assert.equal(attrs.has('zentral-library-background'),false);assert.equal(hooks[0].active(),false);
const current=regs[0].init();assert.equal(obs.length,7);assert.equal(attrs.get('zentral-library-background'),'custom');assert.equal(hooks[1].active(),true);
old();staleBackground.observe();assert.equal(obs.length,7,'old disposer cannot remove new observers');assert.equal(hooks[1].active(),true,'new hook remains registered');assert.equal(attrs.get('zentral-library-background'),'custom','old disposer cannot erase the new background');assert.equal(vars.get('--zentral-library-background'),'#123456');assert.equal(styles.filter(s=>s.isConnected).length,1);
current();current();assert.equal(obs.length,0);assert.equal(hooks[1].active(),false);assert.equal(attrs.has('zentral-library-background'),false);assert.equal(styles.filter(s=>s.isConnected).length,0);
console.log('Library reinitialization fake lifecycle and stale cleanup passed');
