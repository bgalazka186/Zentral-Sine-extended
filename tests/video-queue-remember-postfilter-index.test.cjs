'use strict';
// FAKE-SUBSET: real remembered reader, queue entry builder, planner and start with fake DOM/prefs/playback.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {functionBlock,balanced}=require('./helpers/source-blocks.cjs');
const root=process.env.VQ_RESTORE_INDEX_ROOT||path.resolve(__dirname,'..');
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
const a={url:'https://youtu.be/aaaaaaaaaaa',title:'A'};
const b={url:'https://youtu.be/bbbbbbbbbbb',title:'B'};
const c={url:'https://youtu.be/ccccccccccc',title:'C'};
const invalid={url:'https://example.com/no-video',title:'invalid'};
const dup={url:'https://www.youtube.com/watch?v=aaaaaaaaaaa',title:'duplicate'};
function restore(items,index){raw=JSON.stringify({items,index});assert.equal(api.queueRememberRestore(),true);}
restore([invalid,a,b,c],2);
assert.equal(ctx.watchItems[ctx.watchIndex].url,b.url,'current playable row survives earlier unsupported HTTPS row');
assert.equal(played.at(-1).play,false,'restoration stays a poster');
restore([a,dup,b,c],2);
assert.equal(ctx.watchItems[ctx.watchIndex].url,b.url,'current playable row survives earlier duplicate');
restore([a,b,dup,c],2);
assert.equal(ctx.watchItems[ctx.watchIndex].url,a.url,'a duplicate current row maps to the surviving matching video');
restore([a,invalid,b,c],1);
assert.equal(ctx.watchIndex,1,'invalid current row retains clamped positional fallback');
restore([a,invalid,b],99);
assert.equal(ctx.watchIndex,1,'out-of-range saved index retains clamped fallback');
api.watchQueue.start([invalid,a,b,c],{startIndex:2,autoplay:false});
assert.equal(ctx.watchItems[ctx.watchIndex].url,c.url,'ordinary starts keep their existing accepted-list index semantics');
console.log('fake saved queue post-filter current identity passed');
