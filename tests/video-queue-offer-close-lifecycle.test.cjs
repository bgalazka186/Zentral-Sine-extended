'use strict';
// FAKE-SUBSET: real queue offer and close functions driven against fake timers and queue state.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const root=process.env.VQ_OFFER_ROOT||path.resolve(__dirname,'..');
const src=fs.readFileSync(path.join(root,'additional/video/ZentralVideoPreview.uc.js'),'utf8');
let next=0;const timers=new Map();
const ctx={queueDurationRun:null,watchItems:[{title:'a'},{title:'b'},{title:'c'}],watchIndex:0,watchCard:{hasAttribute:()=>false,remove(){}},
 queueRemoveOffer:null,queueShuffleUndo:null,queueShuffleUndoTimer:null,QUEUE_SHUFFLE_UNDO_MS:30000,
 watchState:{},watchPicture:null,watchNotice:null,sleepOffer:null,listRevision:0,queueOrderTouched:false,queueUndo:null,
 queueAdvanceCancel(){},queueRememberClear(){},queueSleepCancel(){},clearClosingOffer(){},unloadWatch(){},detachTransport(){},
 queueSettingsReset(){},refreshMenu(){},setQueueBig(){},watchControls(){},notifyQueue(){},t:x=>x,queueEntryTitle:e=>e.title,
 playQueue:null,setTimeout(fn,delay){const id=++next;timers.set(id,{fn,delay});return id;},clearTimeout(id){timers.delete(id)},Math};
const names=['queueDurationCancel','queueRemovePending','queueDropRemoveOffer','queueRemoveEntry','queueUndoRemove','queueDropShuffleUndo','queueArmShuffleUndo','queueOrderSnapshot','queueUndoShuffle','queueShuffleTail','shuffleUpcoming','closeWatch'];
const api=vm.runInNewContext('let queuePlaylistOffer=null; function queuePlaylistCancel() {}\n'+names.map(n=>functionBlock(src,n).text).join('\n')+'\n({'+names.join(',')+'})',ctx);
assert.equal(api.queueRemoveEntry(1),true);assert.equal(api.queueRemovePending(),true);assert.equal(api.queueUndoRemove(),true,'remove undo works before close');
assert.deepEqual(ctx.watchItems.map(x=>x.title),['a','b','c']);
api.shuffleUpcoming();assert.equal(api.queueUndoShuffle(),true,'shuffle undo works before close');assert.deepEqual(ctx.watchItems.map(x=>x.title),['a','b','c']);
assert.equal(api.queueRemoveEntry(1),true);api.shuffleUpcoming();assert.equal(timers.size,2,'both queue offer timers exist');
api.closeWatch();assert.equal(timers.size,0,'closing queue clears removal and shuffle offer timers');
ctx.watchItems=[{title:'new'}];ctx.watchIndex=0;
assert.equal(api.queueUndoRemove(),false,'old removal cannot restore an entry into a new queue');
assert.equal(api.queueUndoShuffle(),false,'old shuffle cannot replace a new queue');
assert.deepEqual(ctx.watchItems.map(x=>x.title),['new'],'the new queue stays intact');
console.log('fake queue offer close lifecycle passed');
