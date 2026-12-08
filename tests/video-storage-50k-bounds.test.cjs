'use strict';
// FAKE-SUBSET: synthetic 50,000-item inputs exercise bounded data functions, not Zen RAM, files, provider history or performance.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const root=process.env.VQ_STORAGE_ROOT||path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const video=read('additional/video/ZentralVideoPreview.uc.js'),player=read('loader/ZentralMediaPlayer.js'),notes=read('additional/notes/ZentralNotesResume.js');
const constant=(text,name)=>{const re=new RegExp('const '+name+' = [^;]+;');const match=text.match(re);assert.ok(match,name+' exists');return match[0];};
const id=n=>n.toString(36).padStart(11,'0');
const list=Array.from({length:50000},(_,i)=>({url:'https://youtu.be/'+id(i),title:'synthetic'}));
let saved='';
const scope={watchItems:list,watchIndex:0,Services:{prefs:{getBoolPref:()=>true,setStringPref:(_,s)=>{saved=s},clearUserPref(){}}},
 QUEUE_REMEMBER_PREF:'r',QUEUE_REMEMBER_KEY:'s'};
const queue=vm.runInNewContext([constant(video,'MAX_QUEUE_ENTRIES'),constant(video,'QUEUE_REMEMBER_MAX'),
 ...['capQueueEntries','queueRememberOn','queueRememberSave','queueRememberClear'].map(n=>functionBlock(video,n).text),
 '({capQueueEntries,queueRememberSave})'].join('\n'),scope);
const capped=queue.capQueueEntries(list);assert.equal(capped.entries.length,200,'50,000 proposed entries retain only 200 queue items');
assert.equal(capped.dropped,49800,'queue reports 49,800 entries over the cap');
assert.equal(queue.queueRememberSave(),200,'remembered queue writes only 200 entries');
assert.equal(JSON.parse(saved).items.length,200,'remembered queue contains 200 items, not 50,000');
const state={positions:new Map(),current:null,openedAt:new WeakMap(),liveLeases:new WeakSet(),START_GRACE_MS:5000};
const clock=vm.runInNewContext(['resumeKey','looksFinished','checkpoint','resumeSeconds'].map(n=>functionBlock(player,n).text).join('\n')+'\n({checkpoint,resumeSeconds})',state);
const source=n=>'https://www.youtube-nocookie.com/embed/'+id(n)+'?autoplay=1';
for(let i=0;i<50000;i++){const lease={src:source(i)};state.current=lease;assert.equal(clock.checkpoint(lease,30,false,600),true);}
assert.equal(state.positions.size,256,'50,000 distinct session checkpoints retain at most 256 positions');
assert.equal(clock.resumeSeconds(source(0)),0,'the oldest session position is evicted');
assert.equal(clock.resumeSeconds(source(49999)),30,'the latest session position remains');
const win={};vm.runInNewContext(notes,{window:win,URL,console});const R=win.ZentralNotesResume;
const videos={};for(let i=0;i<50000;i++)videos['youtube:'+id(i)]=30;
const cleaned=R.cleanResumeTable({'nabc-1234':videos});
assert.equal(Object.keys(cleaned['nabc-1234']).length,200,'50,000 Notes resume inputs clean down to 200 entries');
assert.equal(R.resumeSeconds(cleaned,'nabc-1234','youtube:'+id(49999)),30,'newest Notes entry in this one-note input is retained');
const readme=read('additional/video/README.md');
const section=readme.slice(readme.indexOf('**Remembering the queue'),readme.indexOf('**The keyboard.'));
assert.match(section,/default on/i,'remembered queue documentation must say the preference defaults on');
assert.match(section,/current (?:item|index)/i,'remembered queue documentation must include the saved current item');
assert.match(section,/never a watch position/i,'remembered queue documentation must not claim to store video clock positions');
console.log('fake synthetic 50,000-video queue and position bounds passed; no real storage or performance measured');
