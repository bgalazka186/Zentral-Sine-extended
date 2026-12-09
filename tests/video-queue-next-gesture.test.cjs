'use strict';
// FAKE ONLY: verifies queue UI routing, not Gecko event authenticity or playback.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const src=fs.readFileSync(process.env.QUEUE_NEXT_SOURCE || 'additional/video/ZentralVideoPreview.uc.js','utf8');
const context={watchLease:{},grants:0,queueGrantSession(event){assert.equal(event.isTrusted,true);context.grants++}};
const run=vm.runInNewContext('('+functionBlock(src,'queueNavigateFromGesture').text+')',context);
const trusted={isTrusted:true},synthetic={isTrusted:false};
assert.equal(run(trusted,()=>{context.watchLease={};return true}),true);assert.equal(context.grants,1,'trusted navigation to a new lease grants one session');
assert.equal(run(synthetic,()=>{context.watchLease={};return true}),true);assert.equal(context.grants,1,'synthetic navigation cannot grant');
assert.equal(run(trusted,()=>false),false);assert.equal(context.grants,1,'failed navigation cannot grant');
assert.equal(run(trusted,()=>true),true);assert.equal(context.grants,1,'selection without a new lease cannot grant');
assert.match(src,/const next = button\('','⏭',event => queueNavigateFromGesture\(event, \(\) => playWatch\(watchIndex\+1\)\),'next'\)/,'queue Next button must forward its actual event');
assert.match(src,/const next = button\("", "⏭", event => queueNavigateFromGesture\(event, \(\) => queueView.next\(\)\), "next"\)/,'enlarged Next button must forward its actual event');
console.log('fake trusted Next navigation session safeguards passed');
