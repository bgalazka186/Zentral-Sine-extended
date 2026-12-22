'use strict';
const assert = require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm');
const code=fs.readFileSync(require.resolve('../tools/console/video-ab.js'),'utf8');
async function run(mode) {
  let clock=0, cpu=0, copied='', phase='idle', current=null, len=0, id=0, reads=0, progressed=0;
  const tabs=[], timers=new Map(); let n=0;
  const mm=()=>{ let cb; return { addMessageListener(_,f){cb=f;},removeMessageListener(){},loadFrameScript(){cb({data:{width:mode==='quality' && phase==='embed'?640:1280,height:720,visible:true,paused:false,hidden:false,ad:false,time:++progressed,rate:1,dropped:0}});} }; };
  function browser(spec){ const b={currentURI:{spec},messageManager:mm(),getBoundingClientRect:()=>({x:0,y:0,width:100,height:100}),contains:()=>false};
    b.ownerDocument={elementFromPoint:()=>mode==='covered' && phase==='embed'?null:b};return b; }
  const gb={ tabs, addTab(spec){const t={isConnected:true,hasAttribute:()=>false,linkedBrowser:browser(spec)}; tabs.push(t); if (spec.startsWith('https:')) phase='site';return t;},
    removeTab(t){assert.notEqual(t,initial);t.isConnected=false; tabs.splice(tabs.indexOf(t),1);phase='idle';} };
  const initial=gb.selectedTab=gb.addTab('about:blank');
  const q={start(){phase='embed';current={owner:'queue',browser:browser()};len=1;id++;return true;},close(){phase='idle';len=0;current=null;},state:()=>({session:id,length:len})};
  const w={gBrowser:gb,ZentralVideoPreview:{watchQueue:q},ZentralMediaPlayer:{get current(){return current;}}};
  const ctx={ Services:{wm:{getMostRecentWindow:()=>w},scriptSecurityManager:{createNullPrincipal:()=>({})}},console:{log(){}},URL,
    ChromeUtils:{async requestProcInfo(){reads++;if(mode==='error' && phase==='embed')throw Error('probe unavailable');return {pid:1,memory:(phase==='site'?500:300)*1048576,cpuTime:cpu,children:[]};}},performance:{now:()=>clock},
    setTimeout(fn,t){const k=++n;timers.set(k,true);queueMicrotask(()=>{if(timers.delete(k)){clock+=t;cpu+=t*(phase==='site'?5:2)*10000;fn();}});return k;},clearTimeout(k){timers.delete(k);},
    Cc:{'@mozilla.org/widget/clipboardhelper;1':{getService:()=>({copyString(s){copied=s;}})}},Ci:{}};
  await vm.runInNewContext(code,ctx);assert.ok(reads);assert.deepEqual(tabs,[initial]);assert.equal(gb.selectedTab,initial);assert.equal(current,null);assert.equal(w.__zentralVideoABRunning,undefined);
  return JSON.parse(require('./helpers/diagnostic-report.cjs').reportOutput(copied));
}
(async()=>{const r=await run('good');assert.deepEqual(r.phases.map(p=>p.phase),['idle','site','embed','embed','site','unloaded']);assert.equal(r.result.siteMinusEmbedMiB,200);
 assert.match((await run('covered')).result,/INCONCLUSIVE/);assert.match((await run('quality')).result,/INCONCLUSIVE/);assert.match((await run('error')).result,/INCOMPLETE/);console.log('PASS matched A/B, incomparable quality, cleanup after error');})().catch(e=>{console.error(e);process.exitCode=1;});
