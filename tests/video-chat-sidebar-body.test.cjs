'use strict';
// Source/VM only, not Gecko layout or widget scheduling proof.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const src=fs.readFileSync(process.env.VCL_SIDEBAR_SOURCE||'additional/video/ZentralVideoPreview.uc.js','utf8');
const css=fs.readFileSync(process.env.VCL_SIDEBAR_CSS||'additional/video/ZentralVideoPreview.css','utf8');
const widgets=fs.readFileSync(process.env.VCL_WIDGET_SOURCE||'additional/widgets/ZentralWidgets.uc.js','utf8');
assert.match(css,/data-chat-layout="sidebar"[^{}]*\{[^}]*max-height:\s*min\(100vh,\s*clamp\(560px,\s*58vh,\s*900px\)\)[^}]*overflow:\s*hidden/s,'viewport bounds whole card without widgets feedback');
assert.match(css,/data-chat-layout="sidebar"[^{}]*\.zvp-queue-body\s*\{[^}]*overflow-y:\s*auto/s,'body alone scrolls while video remains pinned');
assert.match(css,/data-chat-layout="sidebar"[^{}]*\.zvp-chat-slot\s*\{[^}]*min-height:\s*clamp\(260px,\s*38vh,\s*480px\)/s,'body reserves readable chat');
assert.match(src,/let ancestor = slot\.parentElement \|\| card/,'clip walk starts at slot, not outside card');
assert.match(src,/if \(ancestor === card && card\.hasAttribute\('data-enlarged'\)\) break/,'Big does not inherit sidebar clips');
assert.match(widgets,/observedQueue/,'widget observer tracks queue independently');
const observations=[],unobservations=[];const host={};let nodes={v:{},q:{parentNode:host}};
const ctx={resizeObserver:{observe:x=>observations.push(x),unobserve:x=>unobservations.push(x)},document:{getElementById:id=>id==='preview'?nodes.v:nodes.q},VIDEO_PLAYER_ID:'preview',observedHost:host,observedVideo:null,observedQueue:null};
const sync=vm.runInNewContext('('+functionBlock(widgets,'syncVideoResizeTarget').text+')',ctx);
sync();assert.equal(observations.length,2);sync();assert.equal(observations.length,2,'unchanged targets not repeatedly observed');
const old=nodes.q;nodes.q={parentNode:host};sync();assert.ok(unobservations.includes(old));assert.equal(observations.at(-1),nodes.q,'replacement observed');nodes.q=null;sync();assert.ok(unobservations.includes(nodes.q)===false);assert.equal(ctx.observedQueue,null,'removal unobserved');
console.log('fake sidebar scrolling and widget observer contracts passed');
// The observer uses the existing rAF scheduler, so a burst coalesces.
let frames=[],measures=0;
const scheduled={disposed:false,forceMeasure:false,rafMeasure:null,window:{requestAnimationFrame:f=>{frames.push(f);return frames.length}},syncWidgetsAndLayout:({force})=>{assert.equal(force,true);measures++}};
const schedule=vm.runInNewContext('('+functionBlock(widgets,'scheduleMeasure').text+')',scheduled);
for(let i=0;i<100;i++)schedule({force:true});assert.equal(frames.length,1,'100 observer notifications schedule one frame');frames.shift()();assert.equal(measures,1,'one measurement per frame');
