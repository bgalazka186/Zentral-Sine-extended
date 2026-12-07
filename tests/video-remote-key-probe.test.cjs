'use strict';
// FAKE-SUBSET: does not model remote content or prove Gecko key delivery.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('tests/console/video-remote-key-probe.js','utf8');
const listeners=new Map(),timers=new Map(),copies=[];let n=0;
const w={gBrowser:{},document:{},addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:(name,fn)=>{if(listeners.get(name)===fn)listeners.delete(name)},setTimeout:(fn,ms)=>{timers.set(++n,{fn,ms});return n},clearTimeout:id=>timers.delete(id)};
const ctx={Services:{wm:{getMostRecentWindow:()=>w}},console:{log:()=>{}},Cc:{'@mozilla.org/widget/clipboardhelper;1':{getService:()=>({copyString:s=>copies.push(s)})}},Ci:{nsIClipboardHelper:{}},Number,Array};
const press=node=>listeners.get('keydown')({target:node,composedPath:()=>[node],key:'SECRET-KEY',isComposing:false,keyCode:0});
const expire=()=>{const [id,t]=timers.entries().next().value;timers.delete(id);t.fn()};
vm.runInNewContext(src,ctx); assert.equal(typeof w.zentralKeyProbe,'function');
w.zentralKeyProbe('field'); assert.match(copies.at(-1),/SKIP/,'phases stay ordered');
w.zentralKeyProbe('page'); assert.ok(listeners.has('keydown')); press({nodeType:1,localName:'browser',closest:()=>null}); expire();
w.zentralKeyProbe('field'); press({nodeType:1,localName:'input',type:'text',closest:()=>null}); expire();
assert.match(copies.at(-1),/page-events=1/);assert.match(copies.at(-1),/field-typing=1/);
assert.doesNotMatch(copies.at(-1),/SECRET-KEY|https?:/,'reports do not contain key values or addresses');
assert.equal(listeners.size,0,'completion removes key listener');assert.equal(timers.size,0,'completion releases timer');assert.equal(w.zentralKeyProbe,undefined,'completion cleans up');
vm.runInNewContext(src,ctx);w.zentralKeyProbe('page');w.zentralKeyProbe('clear');assert.equal(listeners.size,0);assert.equal(timers.size,0);assert.equal(w.zentralKeyProbe,undefined,'cancellation cleans up');
assert.doesNotMatch(src,/preventDefault\(|stopPropagation\(|sendQuery\(|loadURI\(/,'no key events or pages are modified');
console.log('VQ-12.9 remote key probe fake-only privacy and cleanup passed');
