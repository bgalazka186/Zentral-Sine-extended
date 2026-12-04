// Browser Console, opt in: install DEMO notes first. Does not touch personal notes or switch Game Mode.
(async () => {
  const w = Services.wm.getMostRecentWindow('navigator:browser');
  const q = w?.ZentralVideoPreview?.watchQueue;
  const rows = w?.__zentralDemoWatchEntries?.();
  if (!q || rows?.length !== 3) return 'SKIP: enable Video and install an unmodified Watch queue demo';
  if (q.state().length || w.ZentralMediaPlayer?.current) return 'SKIP: existing playback session';
  const count = () => w.document.querySelectorAll('#zentral-video-watch-queue browser').length;
  const sleepers = [...w.gBrowser.tabs].filter(t => t.hasAttribute('pending') || t.hasAttribute('discarded'));
  const check = (value, msg) => { if (!value) throw Error(msg); console.log('PASS:', msg); };
  try {
    check(!count(), 'no player before start');
    check(q.start(rows) && q.state().length === 3 && count() === 1, 'three embeds, one player');
    await new Promise(r => setTimeout(r, 1500));
    check(q.next() && q.state().index === 1 && count() === 1, 'next replaces player');
    q.unload(); check(!count() && q.state().length === 3, 'unload keeps queue without a browser');
    check(sleepers.every(t => !t.isConnected || t.hasAttribute('pending') || t.hasAttribute('discarded')), 'sleeping source tabs not woken');
    return 'PASS: queue lifecycle (not a live stream or performance measurement)';
  } finally { q.close(); }
})();
