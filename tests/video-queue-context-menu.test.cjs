'use strict';
// VQ-11.1 fake-only chrome menu: no tab navigation; a saved queue is restored by the queue's own add.
const assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const src=fs.readFileSync('additional/video/ZentralVideoPreview.uc.js','utf8');
const lift=n=>functionBlock(src,n).text;
function el(){return {hidden:false, listeners:{}, setAttribute(k,v){this[k]=v},removeAttribute(k){delete this[k]},addEventListener(k,f){this.listeners[k]=f},removeEventListener(k){delete this.listeners[k]},remove(){this.removed=true}}}
let on=false,saved='', queue=[], adds=[], notices=[];
const menu=el(); menu.children=[]; menu.append=(...nodes)=>menu.children.push(...nodes);
const ctx={ document:{getElementById:id=>id==='contentAreaContextMenu'?menu:null,createElement:()=>el()},
 window:{gContextMenu:{onLink:true,linkURL:'https://youtu.be/abcdefghijk',browser:{currentURI:{spec:'https://youtu.be/zyxwvutsrqp'}}}},
 Services:{prefs:{getBoolPref:()=>on,getStringPref:()=>saved}}, t:x=>x,
 explainEntry:item=>({ok:/^https:\/\/youtu\.be\/[a-z]{11}$/.test(item.url)}),
 watchQueue:{add:(items,opts)=>{adds.push({items,opts});return {added:1}}},
 get watchItems(){return queue}, get watchCard(){return queue.length ? {} : null}, notifyQueue:x=>notices.push(x)};
const mount=vm.runInNewContext(`(${lift('mountQueueContextMenu')})`,ctx);
const instance=mount(); assert.ok(instance); const [sep,add,next]=menu.children;
const body=lift('mountQueueContextMenu'); assert.match(body,/createElement\('menuseparator'\)/); assert.equal((body.match(/createElement\('menuitem'\)/g)||[]).length,2); assert.match(body,/menu\.append\(sep, add, next\)/, 'only fresh menu leaves are inserted');
menu.listeners.popupshowing({target:menu}); assert.equal(add.hidden,true,'default off');
on=true; menu.listeners.popupshowing({target:menu}); assert.equal(add.hidden,false); add.listeners.command();
assert.equal(adds[0].items[0].url,'https://youtu.be/abcdefghijk'); assert.equal(adds[0].opts.where,'end');
menu.listeners.popupshowing({target:menu}); next.listeners.command(); assert.equal(adds[1].opts.where,'next');
ctx.window.gContextMenu.onLink=false; menu.listeners.popupshowing({target:menu}); add.listeners.command();
assert.equal(adds[2].items[0].url,'https://youtu.be/zyxwvutsrqp','page uses the context browser');
// 2026-12-15: a saved queue no longer blocks the action. `watchQueue.add` restores a queue that has not come back yet
// before it appends, and whatever a new list replaces goes into the history, so refusing protects nothing.
saved='saved'; menu.listeners.popupshowing({target:menu}); assert.equal(add.disabled,false,'a saved queue does not disable the action'); assert.equal(add.tooltiptext,undefined); add.listeners.command(); assert.equal(adds.length,4,'the add goes to the queue, which restores first'); assert.equal(notices.length,0);
queue=[{}]; menu.listeners.popupshowing({target:menu}); add.listeners.command(); assert.equal(adds.length,5,'running queue can be extended');
on=false; menu.listeners.popupshowing({target:menu}); add.listeners.command(); assert.equal(adds.length,5,'turning the setting off disables the action'); on=true;
ctx.window.gContextMenu.onLink=true; ctx.window.gContextMenu.linkURL='https://evil.example/path'; menu.listeners.popupshowing({target:menu}); assert.equal(add.hidden,true,'unsupported link hidden');
instance.destroy(); assert.equal(menu.listeners.popupshowing,undefined); assert.equal(add.removed,true); assert.equal(next.removed,true); assert.equal(sep.removed,true);
console.log('VQ-11.1 fake-only context menu passed');
