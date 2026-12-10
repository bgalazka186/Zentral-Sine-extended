'use strict';
// VQ-1.37: fake CSS/state contract, not actual Gecko fullscreen coverage.
const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const {functionBlock} = require('./helpers/source-blocks.cjs');
const src=fs.readFileSync('additional/video/ZentralVideoPreview.uc.js','utf8');
const attrs=new Set(['data-enlarged','data-enlarged-fullscreen']), writes=[];
const card={hasAttribute:key=>attrs.has(key),getAttribute:key=>attrs.has(key)?'true':null,
 setAttribute:(key)=>attrs.add(key),style:{getPropertyValue:()=>'',setProperty:(key,value)=>writes.push([key,value])}};
const context={watchCard:card,queueChatSurface:null,queueBigRect:{x:0,y:0,w:900,h:600},
 queueBigBounds:r=>r,queueBigDefaultRect:()=>{throw Error('unexpected fallback');}};
const api=vm.runInNewContext(functionBlock(src,'setBigVar').text+'\n'+functionBlock(src,'queueChatLayout').text+'\n'+functionBlock(src,'queueBigVideoBox').text+'\n'+functionBlock(src,'applyQueueBigRect').text+'\n({applyQueueBigRect})',context);
assert.equal(api.applyQueueBigRect(),false,'placement writes refuse fullscreen');
assert.equal(attrs.has('data-big-moved'),false,'fullscreen cannot regain the stronger placed-window selector');
assert.equal(writes.length,0,'fullscreen has no placement writes');
attrs.delete('data-enlarged-fullscreen');
assert.equal(api.applyQueueBigRect(),true,'normal Big placement still works');
assert.equal(attrs.has('data-big-moved'),true,'normal Big retains its placement selector');
assert.ok(writes.length>=4,'normal Big keeps its geometry variables');
console.log('VQ-1.37 fake-only fullscreen placement guard passed');
