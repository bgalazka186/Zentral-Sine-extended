/* VIDEO A/B — paste once into the Browser Console in a normal Zen window. Opt-in: contacts YouTube,
 * opens one temporary blank tab and two temporary full-site tabs, and runs two managed embeds.
 * Allow ~3 min. Close any playing video/queue first. Don't change tabs or Game Mode mid-run.
 * Uses Big Buck Bunny (same ID for both sides). Ads, blocked autoplay and mismatched quality
 * invalidate the comparison. Only test-owned tabs/queue are cleaned up. No preference changes.
 * For the functional Notes round trip too, leave the installed Watch queue demo open in Read/Split.
 */
(async () => {
  const w = Services.wm.getMostRecentWindow('navigator:browser'), gb = w?.gBrowser;
  const owner = w?.ZentralMediaPlayer, video = w?.ZentralVideoPreview, q = video?.watchQueue;
  if (!gb || !q || !owner || owner.current || q.state().length || [...gb.tabs].some(t => t.soundPlaying))
    return 'SKIP: use a normal window with Video enabled, no queue and no playing audio';
  if (w.__zentralVideoABRunning) return 'SKIP: a comparison is already running';
  const initial = gb.selectedTab, own = new Map(), phases = [], checks = [];
  const url = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', sleep = n => new Promise(r=>setTimeout(r,n));
  const game = () => !!w.ZentralBoost?.gameModeState?.()?.on, initialGame = game();
  let background, site, session, expected, lease, result, sequence = 0;
  const principal = Services.scriptSecurityManager.createNullPrincipal({});
  function add(uri) {
    const tab = gb.addTab(uri, { triggeringPrincipal: principal }); own.set(tab, uri); gb.selectedTab = expected = tab; return tab;
  }
  function stillOurs(tab) {
    if (!tab?.isConnected || !own.has(tab)) return false;
    const spec = tab.linkedBrowser.currentURI?.spec;
    return spec === 'about:blank' || (own.get(tab) === url && /^https:\/\/www\.youtube\.com\/watch\?/.test(spec) && new URL(spec).searchParams.get('v')==='aqz-KE-bpKQ');
  }
  function remove(tab) { if (stillOurs(tab)) gb.removeTab(tab,{animate:false}); own.delete(tab); }
  function guard() {
    if (gb.selectedTab !== expected || !stillOurs(expected) || !stillOurs(background) || game() !== initialGame ||
        (lease || null) !== owner.current || (q.state().length && q.state().session !== session))
      throw Error('Session, test tab or Game Mode changed; comparison aborted');
  }
  const number = x => x == null || !Number.isFinite(Number(x)) ? NaN : Number(x);
  async function proc() {
    const p = await ChromeUtils.requestProcInfo(), rows = [p,...p.children];
    return { t:performance.now(), mem:rows.reduce((v,r)=>v+number(r.memory),0)/1048576,
      cpu:new Map(rows.map(r=>[r.pid,number(r.cpuTime)])) };
  }
  // One read per sample, only in the test browser. No installed delayed frame script,
  // actor, page mutation or request to a personal tab. Never include page URLs/titles in the report.
  async function media(b) {
    // document.hidden alone misses a collapsed sidebar or a player behind a sheet.
    const rect=b.getBoundingClientRect(), doc=b.ownerDocument;
    const top=doc.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2);
    const exposed=rect.width>0 && rect.height>0 && (top===b || b.contains(top));
    const mm = b.messageManager; if (!mm) return null;
    const name = 'Zentral:AB:'+Date.now()+':'+(++sequence);
    return new Promise(resolve => {
      function done(value) { clearTimeout(timer); try { mm.removeMessageListener(name,receive); } catch (_) {} resolve(value); }
      const receive = m => done(m.data ? {...m.data, exposed} : null);
      const timer = setTimeout(()=>done(null),1500);
      try {
        mm.addMessageListener(name,receive);
        const code = `(() => {const d=content.document,v=d.querySelector('video.html5-main-video')||d.querySelector('video');
          const r=v?.getBoundingClientRect(), visible=r && r.width>0 && r.height>0 && r.right>0 && r.bottom>0 && r.x<content.innerWidth && r.y<content.innerHeight;
          sendAsyncMessage(${JSON.stringify(name)},v?{width:v.videoWidth,height:v.videoHeight,time:v.currentTime,paused:v.paused,
          rate:v.playbackRate,visible:!!visible,hidden:d.hidden,ad:!!v.closest('.ad-showing,.ad-interrupting'),dropped:v.getVideoPlaybackQuality?.().droppedVideoFrames}:null)})();`;
        mm.loadFrameScript('data:application/javascript,'+encodeURIComponent(code),false);
      } catch (_) { done(null); }
    });
  }
  const median = vals => { const a=vals.filter(Number.isFinite).sort((x,y)=>x-y);return a.length?(a[(a.length-1)>>1]+a[a.length>>1])/2:null; };
  async function measure(phase,b) {
    await sleep(b?6500:3500); guard();
    const before=video.diagnostics?.().performance || {};
    let prev = await proc(); const samples=[], frames=[];
    if (b) frames.push(await media(b));
    for(let i=0;i<6;i++) {
      await sleep(3000); guard(); const p=await proc(); let ns=0;
      if(prev.cpu.size===p.cpu.size) for(const [pid,x] of p.cpu) { const d=x-prev.cpu.get(pid);ns+=d>=0?d:NaN; } else ns=NaN;
      samples.push({MiB:p.mem,cpu:ns/(p.t-prev.t)/10000}); prev=p;
      if (b) frames.push(await media(b));
    }
    const first=frames[0], good=!b || frames.every((f,i)=>f && f.visible && f.exposed && !f.paused && !f.hidden && !f.ad && f.width>0 && f.height>0 && f.rate===1 &&
      f.width===first.width && f.height===first.height && (!i || f.time>frames[i-1].time));
    const after=video.diagnostics?.().performance || {};
    const previewWork=Object.fromEntries(['scans','dirtyInspections','paintWakeups','frames','captureMs','bytes','paintPasses','skippedFrames','failures']
      .filter(k=>Number.isFinite(before[k])&&Number.isFinite(after[k])).map(k=>[k,after[k]-before[k]]));
    const row={phase,previewWork, game:initialGame, quality:first?`${first.width}x${first.height}`:null, playbackVerified:!!b&&good,
      loadedTabs:[...gb.tabs].filter(t=>!t.hasAttribute('pending')&&!t.hasAttribute('discarded')).length,
      managedPlayers:owner.current?1:0, medianMiB:median(samples.map(s=>s.MiB)), cpuPercent:median(samples.map(s=>s.cpu)),
      validCpuSamples:samples.filter(s=>Number.isFinite(s.cpu)).length, droppedFrames: first ? frames.at(-1)?.dropped-first.dropped : null,
      samples, media:frames}; phases.push(row); console.log('VIDEO A/B',phase,row);
  }
  w.__zentralVideoABRunning = true;
  try {
    const parked=w.__zentralDemoPlayerRoundTrip?.();
    if(parked) { lease=parked; checks.push('Notes leave/return: PASS'); owner.release(lease); lease=null; }
    else checks.push('Notes leave/return: SKIP (open the Watch queue demo in Read/Split)');
    background=add('about:blank'); await measure('idle');
    for(const phase of ['site','embed','embed','site']) {
      guard();
      if(phase==='site') {
        site=add(url); await measure(phase,site.linkedBrowser); guard(); gb.selectedTab=expected=background; remove(site); site=null;
      } else {
        const ok=q.start([{url,title:'Big Buck Bunny · A/B'}],{autoplay:true}); session=q.state().session; lease=owner.current;
        if(!ok || !lease) throw Error('Could not start test embed');
        await measure(phase,lease.browser); guard(); q.close(); lease=null; session=null;
      }
    }
    await measure('unloaded');
    const trials=phases.filter(p=>p.phase==='site'||p.phase==='embed');
    if(trials.every(p=>p.playbackVerified && p.medianMiB!=null && p.validCpuSamples>=4 && p.quality===trials[0].quality)) {
      const diff = k => median(trials.filter(p=>p.phase==='site').map(p=>p[k]))-median(trials.filter(p=>p.phase==='embed').map(p=>p[k]));
      result={siteMinusEmbedMiB:diff('medianMiB'),siteMinusEmbedCpuPoints:diff('cpuPercent'),note:'Positive favours embed. Whole-browser process tree; not private working set or GPU utilization.'};
    } else result='INCONCLUSIVE: inspect per-phase playback, resolution and counters. Do not infer savings.';
  } catch(e) { result='INCOMPLETE: '+e.message; }
  finally {
    try {
      if(session!=null && q.state().session===session && owner.current===lease) q.close();
      else if(lease?.owner==='notes') owner.release(lease);
      if(initial.isConnected && gb.selectedTab===expected && stillOurs(expected)) gb.selectedTab=initial;
      for(const tab of [...own.keys()].reverse()) remove(tab);
    } finally { delete w.__zentralVideoABRunning; }
  }
  const report=JSON.stringify({checks,result,phases},null,2);
  console.log(report); try { Cc['@mozilla.org/widget/clipboardhelper;1'].getService(Ci.nsIClipboardHelper).copyString(report); } catch (_) {}
  return result;
})();
