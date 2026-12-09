'use strict';
// Fake-only exercise of the shipped actor's loop action, including pause and ad races.
const assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm');
const {balanced,delimited,functionBlock}=require('./helpers/source-blocks.cjs');
const src=fs.readFileSync('additional/video/content/ZentralVideoActor.sys.mjs','utf8');
const at=src.indexOf('  control({ id, action'); assert.ok(at>=0);
const start=src.indexOf('(',at), after=delimited(src,start,'(',')'), brace=src.indexOf('{',after);
const method=src.slice(at,balanced(src,brace));
const api=vm.runInNewContext(`(() => {
 ${functionBlock(src,'mediaIsLive').text}
 const validMediaRequest=()=>true, adShowingIn=doc=>!!doc.ad;
 const ZentralVideoBridgeChild={finished:media=>media.finished};
 class Actor { ${method} }
 return new Actor();
})()`);
let plays=0;
const media={currentTime:20,duration:30,paused:false,finished:false,ownerDocument:{ad:false},volume:1,playbackRate:1, muted:false,
 play(){plays++; return Promise.resolve();}};
api.elements=new Map([[1,media]]); api.selfActions=new Map();
let reply=api.control({id:1,action:'loopSeek',value:10,end:20});
assert.equal(reply.looped,true,'crossing B seeks'); assert.equal(media.currentTime,10); assert.equal(plays,0,'playing media is not restarted');
media.currentTime=20; media.paused=true; media.finished=false;
reply=api.control({id:1,action:'loopSeek',value:10,end:20}); assert.equal(reply.looped,false,'manual pause is not overridden'); assert.equal(media.currentTime,20); assert.equal(plays,0,'manual pause does not start playback');
media.finished=true; reply=api.control({id:1,action:'loopSeek',value:10,end:20});
assert.equal(reply.looped,true); assert.equal(media.currentTime,10); assert.equal(plays,1,'finished media resumes after rewinding');
media.currentTime=20; media.ownerDocument.ad=true; reply=api.control({id:1,action:'loopSeek',value:10,end:20});
assert.equal(reply.looped,false); assert.equal(media.currentTime,20,'an ad arriving after the poll is not rewound');
console.log('VQ-11.6b fake actor loop seek passed');
