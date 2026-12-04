// Browser Console: paste once, then run await watchQueueCost('idle'), ('site'), ('embed'), ('unloaded').
// Use the same clip, resolution and visibility; keep unrelated tabs asleep. Reverse site/embed on run two.
// This sampler never opens, unloads or selects a tab. CPU is total browser-process-tree CPU (one core = 100%).
globalThis.watchQueueCost = async function (phase) {
  if (!['idle','site','embed','unloaded'].includes(phase)) throw Error('Expected idle, site, embed, or unloaded');
  const w = Services.wm.getMostRecentWindow('navigator:browser');
  const initial = w.ZentralMediaPlayer?.current;
  if (phase === 'embed' ? !initial : !!initial) return { phase, skipped: 'Managed player does not match phase' };
  const counter = n => n == null || !Number.isFinite(Number(n)) || Number(n)<0 ? NaN : Number(n);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const read = async () => {
    const p = await ChromeUtils.requestProcInfo();
    const rows = [p, ...(p.children || [])];
    return { at: performance.now(), memory: rows.reduce((a,r) => a + counter(r.memory), 0),
      cpu: new Map(rows.map(r => [r.pid, counter(r.cpuTime)])) };
  };
  await sleep(5000); // allow navigation and decoder startup to settle
  let prev = await read(); const samples = [];
  for (let i=0; i<9; i++) {
    await sleep(3000); const now = await read(); let ns = 0, valid = true;
    for (const [pid,cpu] of now.cpu) {
      if (!prev.cpu.has(pid)) { valid = false; continue; }
      const d = cpu-prev.cpu.get(pid); if (!Number.isFinite(d) || d<0) valid = false; else ns += d;
    }
    if (w.ZentralMediaPlayer?.current !== initial) return { phase, skipped: 'Player changed during measurement' };
    samples.push({ detectedPlaying: phase === 'embed' ? !!w.ZentralVideoPreview?.managedPlaybackState?.().playing : null,
      MiB: Number.isFinite(now.memory) ? now.memory/1048576 : null, cpu: valid && prev.cpu.size === now.cpu.size ? ns/(now.at-prev.at)/10000 : null }); prev = now;
  }
  const median = values => {
    const a = values.filter(Number.isFinite).sort((x,y)=>x-y);
    return a.length ? (a[(a.length-1)>>1] + a[a.length>>1])/2 : null;
  };
  return { phase, medianMiB: median(samples.map(s=>s.MiB)), medianCPUPercent: median(samples.map(s=>s.cpu)),
    note: phase === 'embed' && samples.some(s => !s.detectedPlaying)
      ? 'Playback not verified throughout; do not count this as savings.'
      : 'Compare only matching resolution, playback and visibility; CPU is for the whole process tree.',
    loadedTabs: [...w.gBrowser.tabs].filter(t=>!t.hasAttribute('pending')&&!t.hasAttribute('discarded')).length,
    players: w.document.querySelectorAll('browser.zn-video-frame,#zentral-video-watch-queue browser').length, samples };
};
