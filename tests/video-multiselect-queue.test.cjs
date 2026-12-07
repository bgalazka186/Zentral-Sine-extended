'use strict';
// FAKE-SUBSET: tab ordering, no wake, context-menu plumbing and queue preservation; not Zen UI behavior.
const fs=require('node:fs'), assert=require('node:assert/strict'), vm=require('node:vm');
const api=require('../additional/video/ZentralVideoTabPlay.js');
const {constBlock}=require('./helpers/source-blocks.cjs');
const src=fs.readFileSync('additional/video/ZentralVideoPreview.uc.js','utf8');
const tab=(label,url,extra={})=>({label,linkedBrowser:{currentURI:{spec:url}},...extra});
const a=tab('A','https://youtu.be/aaaaaaaaaaa'), b=tab('B','', {discarded:true,__SS_lazyData:{url:'https://youtu.be/bbbbbbbbbbb'},linkedBrowser:{get currentURI(){throw Error('must not wake')}}}), c=tab('C','https://example.com');
const gb={tabs:[a,b,c],selectedTabs:[c,b,a],selectedTab:a};
const eligible=entry=>entry.url.startsWith('https://youtu.be/');
let plan=api.planSelectedTabs(gb,a,{eligible});
assert.deepEqual(plan.items.map(x=>x.title),['A','B'],'selected tabs keep browser order without waking sleeping tabs');
assert.equal(plan.selected,3); assert.equal(plan.skipped,1);
assert.equal(api.planSelectedTabs(gb,tab('D',''),{eligible}).selected,0,'unselected context does not use another selection');
function node(){return {hidden:false,listeners:{},attrs:{},setAttribute(k,v){this.attrs[k]=v},removeAttribute(k){delete this.attrs[k]},addEventListener(k,f){this.listeners[k]=f},removeEventListener(k){delete this.listeners[k]},remove(){this.removed=true}}}
const menu=node(); menu.children=[]; menu.append=(...x)=>menu.children.push(...x);
let calls=[],saved='',items=[],card=null;
const scope={document:{getElementById:id=>id==='tabContextMenu'?menu:null,createElement:()=>node()},window:{TabContextMenu:{contextTab:a}},gBrowser:gb,
 tabPlayApi:api,sessionStore:()=>null,watchEntry:eligible,cardHandoffFacts:()=>({}),t:x=>x,
 watchQueue:{add:(list,opts)=>{calls.push({list,opts});return {added:list.length,skipped:0}}},
 get watchItems(){return items},get watchCard(){return card},Services:{prefs:{getStringPref:()=>saved}}, notifyQueue:()=>{},sendActiveTab:()=>{}};
const block=constBlock(src,'tabPlay').text;
const mount=vm.runInNewContext(`(function(){${block};return tabPlay;})`,scope);
const instance=mount(), multi=menu.children.find(x=>x.id==='zentral-video-send-selected-tabs');
assert.ok(multi,'multi-select row exists'); menu.listeners.popupshowing({target:menu});
assert.equal(multi.hidden,false); assert.match(multi.attrs.label,/3/); multi.listeners.command();
assert.equal(calls.length,1); assert.equal(calls[0].opts.where,'end'); assert.equal(calls[0].list.map(x=>x.title).join(','),'A,B');
saved='remembered'; menu.listeners.popupshowing({target:menu}); assert.equal(multi.disabled,true,'saved queue disables implicit replacement'); multi.listeners.command(); assert.equal(calls.length,1);
items=[{}];card={}; menu.listeners.popupshowing({target:menu}); multi.listeners.command(); assert.equal(calls.length,2,'running queue may be extended');
menu.listeners.popupshowing({target:menu}); gb.selectedTabs=[a]; multi.listeners.command(); assert.equal(calls.length,2,'changed selection cannot send stale tabs');
instance.destroy(); assert.equal(multi.removed,true); assert.equal(menu.listeners.popupshowing,undefined);
console.log('VQ-4.8 fake-only multi-selection queue passed');
