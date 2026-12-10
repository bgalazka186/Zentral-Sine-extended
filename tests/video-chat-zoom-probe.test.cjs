'use strict';
// Fake-only: the opt-in probe changes only the selected chat context.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync(process.env.VCL_ZOOM_PROBE||'tests/console/video-chat-zoom-probe.js','utf8');
function run(code, browser) { const lines=[];const d={querySelector:s=>s==='.zvp-chat-surface .zvp-chat-browser'?browser:null};const scope={Services:{wm:{getMostRecentWindow:()=>({document:d})}},console:{log:s=>lines.push(s)},Cc:{},Ci:{},Number};vm.runInNewContext(code,scope);assert.equal(lines.length,1);return lines[0]; }
let bc={fullZoom:.7,textZoom:1};assert.match(run(src,{browsingContext:bc}),/before-full=0\.7 before-text=1 .*write=not-requested/);assert.equal(bc.textZoom,1,'default probe does not write');
const opted=src.replace('const SET_TEXT_ZOOM = false;', 'const SET_TEXT_ZOOM = true;');assert.notEqual(opted,src,'explicit opt-in is present');
assert.match(run(opted,{browsingContext:bc}),/write=ok .*after-text=1\.3/);assert.equal(bc.textZoom,1.3);assert.equal(bc.fullZoom,.7,'video/full zoom unchanged');
assert.match(run(opted,{browsingContext:{fullZoom:.7}}),/write=unsupported/);
let rounded=1; const float32={fullZoom:.7,get textZoom(){return rounded},set textZoom(v){rounded=Math.fround(v)}};
assert.match(run(opted,{browsingContext:float32}),/write=ok .*after-text=1\.2999999523162842/,'float32 zoom readback is accepted');
const refused={fullZoom:.7,get textZoom(){return 1},set textZoom(v){}};
assert.match(run(opted,{browsingContext:refused}),/write=not-applied .*after-text=1(?:;| )/,'unchanged readback is not mistaken for success');
const denied={fullZoom:.7,get textZoom(){return 1},set textZoom(v){throw Error('denied')}};assert.match(run(opted,{browsingContext:denied}),/write=failed/);
assert.match(run(src,null),/SKIP=chat-unavailable/);assert.doesNotMatch(src,/\.currentURI|\.contentDocument|\.textContent|\.loadURI|fetch\(/,'no provider content access');
console.log('fake explicit opt-in chat text zoom probe passed');
