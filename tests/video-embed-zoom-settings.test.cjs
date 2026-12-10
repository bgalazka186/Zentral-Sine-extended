'use strict';
// Fake-only: numeric preference plumbing and context ownership; not Gecko zoom behavior.
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const src=fs.readFileSync(process.env.VIDEO_ZOOM_SOURCE||'additional/video/ZentralVideoPreview.uc.js','utf8');
const settings=JSON.parse(fs.readFileSync('additional/video/settings.json','utf8'));
const numeric=JSON.parse(fs.readFileSync('loader/numeric-prefs.json','utf8'));
const layout=JSON.parse(fs.readFileSync('extension/settings/layout.json','utf8'));
const full=JSON.parse(fs.readFileSync('preferences.json','utf8')), standalone=JSON.parse(fs.readFileSync('additional/video/preferences.json','utf8')); 
const base='zen.workspace.zentral.video_preview.';
for(const [suffix,def] of [['embed_sidebar_zoom',62],['embed_big_zoom',75],['chat_full_zoom',70],['chat_big_full_zoom',80],['chat_fullscreen_full_zoom',90]]){
 const key=base+suffix,item=settings.schema.find(x=>x.property===key);assert.ok(item,`${key} exposed`);assert.equal(item.defaultValue,def);assert.deepEqual(item.numeric,{min:30,max:150,unit:'%'});assert.ok(settings.settings[key]);assert.ok(layout.order.includes(key));assert.ok(numeric.some(x=>x.key===key&&x.def===def));for(const out of [full,standalone]){const pref=out.find(x=>x.property===key+"_text");assert.ok(pref,`${key} in generated Sine prefs`);assert.equal(pref.defaultValue,String(def));}
}
const values={};let big=false, applied=[],cleared=0;
const ctx={Services:{prefs:{getIntPref:(key,def)=>key in values?values[key]:def}},Math,Number,watchCard:{hasAttribute:()=>big},watchBrowser:null,queueBigZoom:1,QUEUE_ZOOM:{small:.62,big:.75},ZoomManager:{setZoomForBrowser:(b,z)=>applied.push([b,z])},clearQueueBoxSize:()=>cleared++,watchFailed(){}};
const code=['queueZoomPreference','applyQueueZoom','queueApplyChatFullZoom'].map(n=>functionBlock(src,n).text).join('\n');
ctx.queueChatContextMatches=()=>true;
const api=vm.runInNewContext(code+'\n({queueZoomPreference,applyQueueZoom,queueApplyChatFullZoom})',ctx);
const browser={parentNode:{getBoundingClientRect:()=>({width:200})}};
api.applyQueueZoom(browser);assert.equal(applied.at(-1)[1],.62);values[base+'embed_sidebar_zoom']=85;api.applyQueueZoom(browser);assert.equal(applied.at(-1)[1],.85);
values[base+'embed_big_zoom']=110;big=true;ctx.queueBigZoom=1.2;api.applyQueueZoom(browser);assert.ok(Math.abs(applied.at(-1)[1]-1.32)<1e-9);
values[base+'embed_sidebar_zoom']=-100;big=false;api.applyQueueZoom(browser);assert.equal(applied.at(-1)[1],.3,'out of range is clamped');assert.equal(cleared,4);browser.parentNode.getBoundingClientRect=()=>({width:400});api.applyQueueZoom(browser);assert.equal(applied.at(-1)[1],1.1,'wide sidebar uses Big zoom default');
let chat={browser:{browsingContext:{fullZoom:1,textZoom:1}},origin:{}};values[base+'chat_full_zoom']=90;assert.equal(api.queueApplyChatFullZoom(chat),true);assert.equal(chat.browser.browsingContext.fullZoom,.9);assert.equal(chat.browser.browsingContext.textZoom,1,'unverified textZoom is untouched');
let writes=0,z=.9;Object.defineProperty(chat.browser.browsingContext,'fullZoom',{get:()=>z,set:v=>{writes++;z=v}});api.queueApplyChatFullZoom(chat);assert.equal(writes,0,'unchanged zoom does not write again');values[base+'chat_big_full_zoom']=80;api.queueApplyChatFullZoom(chat,'big');assert.equal(chat.browser.browsingContext.fullZoom,.8,'Big chat uses its own full zoom');values[base+'chat_fullscreen_full_zoom']=90;api.queueApplyChatFullZoom(chat,'fullscreen');assert.equal(chat.browser.browsingContext.fullZoom,.9,'fullscreen uses its own full zoom');values[base+'chat_full_zoom']=75;api.queueApplyChatFullZoom(chat,'detached');assert.equal(chat.browser.browsingContext.fullZoom,.75,'detached uses sidebar zoom');ctx.queueChatContextMatches=()=>false;values[base+'chat_full_zoom']=80;assert.equal(api.queueApplyChatFullZoom(chat),false);assert.equal(chat.browser.browsingContext.fullZoom,.75,'context mismatch refuses writes');
assert.match(src,/changes\.has\([^\n]*embed_sidebar_zoom/,'settings observer applies changes to active embed');assert.match(src,/changes\.has\([^\n]*chat_full_zoom/,'settings observer updates active chat');
console.log('fake configurable embedded video and chat full zoom passed');
