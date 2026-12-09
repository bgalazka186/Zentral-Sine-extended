'use strict';
// FAKE-SUBSET: real remembered reader, queue entry builder, planner and start with fake DOM/prefs/playback.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {functionBlock,balanced}=require('./helpers/source-blocks.cjs');
const root=process.env.VQ_RESTORE_MARKS_ROOT||path.resolve(__dirname,'..');
const src=fs.readFileSync(path.join(root,'additional/video/ZentralVideoPreview.uc.js'),'utf8');
const constant=name=>{const start=src.indexOf('const '+name+' =');assert.ok(start>=0,name);const end=src.indexOf(';',start);return src.slice(start,end+1);};
const at=src.indexOf('          start(items, opts = {}) {');assert.ok(at>=0);const brace=src.indexOf(') {',at)+2;
const method=src.slice(at,balanced(src,brace));let raw='',played=[];
const ctx={QUEUE_REMEMBER_PREF:'remember',QUEUE_REMEMBER_KEY:'saved',QUEUE_REMEMBER_MAX:200,
 Services:{prefs:{getBoolPref:()=>true,getStringPref:()=>raw}},disposed:false,window:{ZentralMediaPlayer:{}},
 watchCard:null,watchItems:[],watchIndex:0,queueOrderTouched:false,queueUndo:null,watchSession:0,watchHistory:[],
 queueSource:null,originNoteId:'',box:{parentNode:{},isConnected:true},watchFailed(){},enabled:()=>true,mount(){},
 clearClosingOffer(){},queueWorthKeeping:()=>false,keepQueueForUndo:()=>null,notifyQueue(){},queueAddNotice:()=>'',
 queuePlaylistCancel(){},queuePlaylistOffer:null,queuePlaylistId:()=>null,noteQueueNotice:()=>'',playlistLinkNote:()=>false,startWantsPlayback:opts=>opts.restored!==true,t:x=>x,URL};
ctx.closeWatch=()=>{ctx.watchCard=null;ctx.watchItems=[];ctx.watchIndex=0};
ctx.playWatch=(index,play)=>{ctx.watchIndex=index;played.push({index,play});return true};
const funcs=['queueRememberOn','queueRememberLoad','queueRememberRestore','canonicalMediaKey','entryDetail','explainEntry',
 'placeholderTitle','entryTitle','startSecondsFrom','watchEntry','acceptQueueItems','queueRestoreMarks','capQueueEntries','planQueueAdd'];
const code=[constant('MEDIA_KEY_YOUTUBE_MODES'),constant('MEDIA_KEY_TWITCH_RESERVED'),constant('MAX_QUEUE_ENTRIES'),
 ...funcs.map(n=>functionBlock(src,n).text),`const watchQueue={${method}};`,`({queueRememberRestore,watchQueue})`].join('\n');
const api=vm.runInNewContext(code,ctx);
const a={url:'https://youtu.be/aaaaaaaaaaa',title:'A',watched:true};
const b={url:'https://youtu.be/bbbbbbbbbbb',title:'B',skipped:true};
const c={url:'https://youtu.be/ccccccccccc',title:'C',watched:'true',skipped:1};
raw=JSON.stringify({index:1,items:[a,b,c]});assert.equal(api.queueRememberRestore(),true);
assert.equal(ctx.watchItems[0].watched,true,'restored queue retains a watched mark');
assert.equal(ctx.watchItems[1].skipped,true,'restored queue retains a skipped mark');
assert.equal(ctx.watchItems[2].watched,undefined,'non-boolean watched input is not accepted');
assert.equal(ctx.watchItems[2].skipped,undefined,'non-boolean skipped input is not accepted');
assert.equal(ctx.watchIndex,1,'the same current item remains selected');assert.equal(played.at(-1).play,false,'restored queue remains a poster');
api.watchQueue.start([a,b],{autoplay:false});
assert.equal(ctx.watchItems[0].watched,undefined,'ordinary new queues do not inherit supplied watched marks');
assert.equal(ctx.watchItems[1].skipped,undefined,'ordinary new queues do not inherit supplied skipped marks');
raw=JSON.stringify({index:0,items:[a,{url:'https://www.youtube.com/watch?v=aaaaaaaaaaa',title:'duplicate',skipped:true},b]});
assert.equal(api.queueRememberRestore(),true);assert.equal(ctx.watchItems.length,2,'restoration still deduplicates canonical URLs');
assert.equal(ctx.watchItems[0].watched,true,'the surviving first occurrence keeps its watched mark');
assert.equal(ctx.watchItems[0].skipped,undefined,'a discarded duplicate cannot overwrite the surviving mark');
assert.equal(ctx.watchItems[1].skipped,true,'a distinct skipped entry stays marked after deduplication');
console.log('fake remembered queue mark restoration passed');
