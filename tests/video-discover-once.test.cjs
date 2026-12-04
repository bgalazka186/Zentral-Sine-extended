'use strict';
// Drive the actual scheduler and scan loop; replace only browser IPC with a delayed reply.
const fs=require('node:fs'), vm=require('node:vm'), assert=require('node:assert/strict');
const src=fs.readFileSync(require.resolve('../additional/video/controllers/ZentralVideoDiscovery.js'),'utf8');
const body=src.slice(src.indexOf('      let running = null'),src.indexOf('      return {\n        sameSource',src.indexOf('let running = null')));
const tabs=Array.from({length:26},(_,i)=>({isConnected:true,linkedPanel:true,closest:()=>false,
  hasAttribute(k){return k==='pending' && this.sleeping;}, linkedBrowser:{id:i,isConnected:true,browsingContext:{currentWindowGlobal:{}}}}));
tabs[25].sleeping=true;
const deps={enabled:()=>true,mount(){},refreshCard(){},resetRendering(){},rendererChoice(){},autoShowVideo:()=>false,
  discoveryChoice:()=> 'auto',powerOn:()=>false,sources:[],dirtyBrowsers:new Set(),metrics:{scans:0},diagnostics:{},
  activeScanToken:0,scanGeneration:0,scanCursor:0,EMPTY_DISCOVERY_CACHE_MS:60000,recordError(e){throw e;}};
for(const k of ['discoveryCache','browserReports','discoveryLocks','unavailableBySource','rendererRetryCounts','cropStates','bridges']) deps[k]=new Map();
let visits=[],active=0,peak=0;
const inspectBrowser=async ({browser})=>{active++;peak=Math.max(peak,active);visits.push(browser.id);await new Promise(r=>setImmediate(r));active--;
  if(visits.length<=8) tabs[24].sleeping=true;
  return browser.id===23?[{browser,data:{id:'movie',kind:'video',score:1}}]:[];};
const api=vm.runInNewContext(body+'\n({scan,discoverOnce})',{deps,gBrowser:{tabs},window:{},document:{querySelectorAll:()=>[]},
  inspectBrowser,discoveryRequestCurrent:g=>g===deps.scanGeneration,filterMutedDuplicates:x=>x,sourceKey:s=>s.data.id,sameSource:()=>false});
(async()=>{
  for(const t of tabs) deps.discoveryCache.set(t.linkedBrowser,{global:t.linkedBrowser.browsingContext.currentWindowGlobal,at:Date.now(),sources:[]});
  const partial=api.scan();const full=api.discoverOnce();assert.equal(full,api.discoverOnce());await partial;
  assert.equal(await full,1);assert.equal(deps.metrics.scans,2);assert.equal(peak,8);
  assert.deepEqual(visits.slice().sort((a,b)=>a-b),Array.from({length:24},(_,i)=>i));
  deps.compactPaused=true;assert.equal(await api.discoverOnce(),null);assert.equal(deps.metrics.scans,2);
  console.log('PASS coalesced manual scan ignores negative cache, skips sleeping tabs, limits IPC and respects suspension');
})().catch(e=>{console.error(e);process.exitCode=1;});
