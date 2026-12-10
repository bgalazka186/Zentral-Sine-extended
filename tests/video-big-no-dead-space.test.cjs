'use strict';
// Arithmetic and source contract only; actual Gecko geometry needs owner checks.
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
const src=fs.readFileSync(process.env.VCL_BIG_SOURCE||'additional/video/ZentralVideoPreview.uc.js','utf8');
const css=fs.readFileSync(process.env.VCL_BIG_CSS||'additional/video/ZentralVideoPreview.css','utf8');
function lift(name){const start=src.indexOf('        function '+name+'(');assert.ok(start>=0,`${name} exists`);let depth=0;for(let i=src.indexOf('{',start);i<src.length;i++){if(src[i]==='{')depth++;else if(src[i]==='}'&&!--depth)return src.slice(start,i+1)}throw Error(name)}
const geometry=vm.runInNewContext(lift('queueChatLayout')+'\n'+lift('queueBigVideoBox')+'\nqueueBigVideoBox',{Math,Number});
for(const [w,h] of [[316,1325],[1693,439],[440,360],[300,200],[2560,1440],[10,10]]) for(const open of [true,false]){
 const b=geometry(w,h,open,'below');assert.ok(['side','below'].includes(b.aux));assert.ok(Number.isFinite(b.width)&&Number.isFinite(b.height));assert.ok(b.width>=0&&b.width<=w&&b.height>=0&&b.height<=h);assert.ok(Math.abs(b.width*9/16-b.height)<.001);if(b.aux==='side')assert.ok(b.width+Math.min(300,w)<=w+.001,JSON.stringify({w,h,b}));
}
const narrow=geometry(316,1325,true,'below'),wide=geometry(1693,439,true,'side');assert.equal(narrow.aux,'below');assert.equal(wide.aux,'side');assert.ok(narrow.height<200);assert.ok(wide.width<500);
assert.match(src,/el\('div','zvp-queue-body'\)/);assert.match(src,/body\.append\(dock, chatSlot\)/);assert.match(src,/card\.append\(head, stage\)/,'stage remains a direct child');assert.match(src,/card\.append\(body\)/);
assert.match(src,/queueBigVideoBox\(/);assert.doesNotMatch(src,/--zvp-big-stage-h/,'unused stage property and its fullscreen restoration removed');
assert.match(css,/\.zvp-queue-body\s*\{[^}]*display:\s*contents/s);assert.match(css,/data-big-aux="side"[^{}]*\.zvp-chat-slot\s*\{[^}]*grid-row:\s*2\s*\/\s*4/s,'chat spans video and controls');
assert.match(css,/data-big-aux="side"[^{}]*:not\(\[data-chat-layout\]\)/s,'closed chat uses side controls');
console.log('fake Big geometry and ownership contract passed');
assert.match(css,/data-big-moved[^{}]*:is\(\[data-audio-only\],\[data-foreign-player\]\)[^{}]*\.zvp-queue-stage\s*\{[^}]*;\s*height:\s*0\s*;/s,'audio/foreign ownership still hides the Big stage');
assert.match(css,/data-big-aux="side"[^{}]*:is\(\[data-audio-only\],\[data-foreign-player\]\)[^{}]*\{[^}]*grid-template-rows:\s*auto\s+0/s,'no empty picture track when stage is suppressed');
