'use strict';
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const file=fs.readFileSync(require.resolve('../additional/video/ZentralVideoPreview.uc.js'),'utf8');
const tabTitle=(()=>{const at=file.indexOf('function cleanTabTitle(');let d=0;for(let i=file.indexOf('{',at);i<file.length;i++){if(file[i]==='{')d++;else if(file[i]==='}'){d--;if(d===0)return file.slice(file.indexOf('const TAB_TITLE_SUFFIX'),i+1);}}throw Error('cleanTabTitle has no end');})();
// VQ-1.30: `handoffEntry` cleans the tab label, so the slice carries the cleaner.
const code=tabTitle+'\n'+file.slice(file.indexOf('        let handoffBusy'),file.indexOf('        const onPref = () =>',file.indexOf('        let handoffBusy')));
async function run(mode) {
  const url='https://www.youtube.com/watch?v=aaaaaaaaaaa', src='https://www.youtube-nocookie.com/embed/aaaaaaaaaaa?autoplay=1';
  let ticks=0, start, pauses=0,undos=0,closed=0,ok=true;
  const b={currentURI:{spec:url}},tab={isConnected:true,linkedBrowser:b,hasAttribute:()=>false};
  const source={tab,browser:b,data:{kind:'video'}},owner={current:null};
  const ctx={current:source,URL,Date:{now:()=>ticks*350},window:{ZentralMediaPlayer:owner},disposed:false,enabled:()=>true,
    watchItems:[],watchSession:0,watchLease:null,watchEntry:()=>({src}),box:{},refreshCard(){},t:s=>s,watchControls(){},
    // VQ-4.3: the insert path lives beside this one and reads the queue name, so the fake has to know it even though this
    // suite never takes that branch (an empty `watchItems` keeps `planHandoffAdd` on 'start').
    notifyQueue(){}, watchQueue:{add:()=>({added:0})}, handoffReason:()=>"",
    playWatch(_,at){start=at;ctx.watchLease=owner.current={browser:{}};return true;},closeWatch(){closed++;ctx.watchLease=owner.current=null;},
    setTimeout:f=>{ticks++;if(mode==='cancel')ok=false;queueMicrotask(f);},async mock(browser,op,expected){
      const orig=browser===b; if(op==='pause'){assert.equal(orig,true);pauses++;if(mode==='lateCancel')ok=false;} if(op==='undoPause'){assert.equal(expected.pausedByUs,true);undos++;}
      const m={href:orig?url:src,epoch:orig?1:2,src:'blob:x',duration:600,rate:1,volume:1,muted:false,time:120+ticks*.35,paused:op==='pause',pausedByUs:op==='pause'};
      if(!orig && mode==='blocked')m.paused=true;if(!orig && mode==='wrong')m.href='https://other.example';return m;}};
  if(mode==='playlist')ctx.watchItems=[{}];
  const result=await vm.runInNewContext(code+'\nprobe=mock;continueHere(current,wanted)',Object.assign(ctx,{wanted:()=>ok,sleepOffer:null}));
  return {result,start,pauses,closed,undos};
}
(async()=>{assert.deepEqual(await run('ok'),{result:true,start:120,pauses:1,closed:0,undos:0});
assert.deepEqual(await run('lateCancel'),{result:false,start:120,pauses:1,closed:1,undos:1});
for(const m of ['blocked','wrong','cancel','playlist']){const r=await run(m);assert.equal(r.result,false,m);assert.equal(r.pauses,0,m);assert.equal(r.closed,m==='playlist'?0:1,m);}
console.log('PASS verified continuation, cancellation, autoplay failure, wrong destination and existing playlist');})().catch(e=>{console.error(e);process.exitCode=1;});
