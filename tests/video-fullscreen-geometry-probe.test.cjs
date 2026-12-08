'use strict';
// FAKE-SUBSET: report contents only; fake rectangles do not prove Gecko geometry.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync('tests/console/video-fullscreen-geometry-probe.js','utf8');
function sample({full=true, stageHeight=800, browser=true}={}) {
  const r=(w,h)=>({width:w,height:h});
  const stage={getBoundingClientRect:()=>r(1200,stageHeight)};
  const embed={isConnected:true,getBoundingClientRect:()=>r(1200,stageHeight)};
  const head={getBoundingClientRect:()=>r(1200,40)};
  const controls={getBoundingClientRect:()=>r(1200,40)};
  const card={hasAttribute:n=>n==='data-enlarged-fullscreen'&&full,
    getBoundingClientRect:()=>r(1200,900),querySelector:s=>({'.zvp-queue-stage':stage,'.zvp-queue-browser':browser?embed:null,'.zvp-card-head':head,'.zvp-queue-controls':controls}[s]||null)};
  const lines=[], w={gBrowser:{},innerWidth:1200,innerHeight:900,document:{getElementById:()=>card}};
  vm.runInNewContext(src,{Services:{wm:{getMostRecentWindow:()=>w}},console:{log:x=>lines.push(x)},Cc:{},Ci:{}});
  return lines.join('\n');
}
assert.match(sample(),/card=1200x900 stage=1200x800 browser=1200x800/,'measure card, stage and browser separately');
assert.match(sample(),/viewport=1200x900/,'viewport is reported for comparison');
assert.match(sample(),/head=40 controls=40/,'queue chrome consumes separate space');
assert.match(sample({full:false}),/SKIP.*fullscreen/i,'do not misreport Big as fullscreen');
assert.match(sample({browser:false}),/SKIP.*browser/i,'do not claim a player measurement without player');
assert.doesNotMatch(sample(),/https?:|title|profile/i,'report excludes sensitive strings');
console.log('VQ-1.37 fake-only passive geometry probe passed');
