/* Owner Video check — paste once in the Zen Browser Console.
 * With a disposable queue video ALREADY playing, open its Big fullscreen yourself.
 * Move the pointer over the header for 8 seconds, then over the picture for 8 seconds
 * when PICTURE is printed. Do not click during sampling. The report is copied once.
 * Share the report and separately say whether both movements were made, whether the
 * picture fills the screen, and whether video/audio were visible/audible. No titles,
 * URLs, coordinates or input values are reported. It does not start/stop media,
 * navigate, change settings or close the queue. Cancel in the Browser Console with:
 * Services.wm.getMostRecentWindow('navigator:browser').__zentralOwnerVideoCheck?.stop()
 * Element dimensions are not provider-picture pixels; counts do not prove movement
 * or remote event delivery. Playback/OS behavior remains an owner observation.
 */
(() => {
  const report = value => {
    const line = 'Zentral owner Video check: ' + value;
    console.log(line);
    try { Cc['@mozilla.org/widget/clipboardhelper;1'].getService(Ci.nsIClipboardHelper).copyString(line); }
    catch (_) { console.log('Clipboard unavailable; copy the report line manually.'); }
  };
  let w, card, stage, browser, head, controls, lease, global, queue, first;
  try {
    w = Services.wm.getMostRecentWindow('navigator:browser');
    card = w?.document?.getElementById('zentral-video-watch-queue');
    if (!w?.gBrowser || !card?.hasAttribute('data-enlarged-fullscreen')) {
      report('SKIP: queue Big fullscreen is not open'); return;
    }
    if (w.__zentralOwnerVideoCheck) { report('SKIP: check already running'); return; }
    head = card.querySelector('.zvp-card-head'); stage = card.querySelector('.zvp-queue-stage');
    browser = card.querySelector('.zvp-queue-browser'); controls = card.querySelector('.zvp-queue-controls');
    lease = w.ZentralMediaPlayer?.current; global = browser?.browsingContext?.currentWindowGlobal;
    queue = w.ZentralVideoPreview?.watchQueue;
    if (!head || !stage || !controls || !browser?.isConnected || lease?.owner !== 'queue' ||
        lease.browser !== browser || !global || typeof queue?.state !== 'function') {
      report('SKIP: connected queue player or controls unavailable'); return;
    }
    first = queue.state();
    if (!first || !Number.isFinite(first.session) || !Number.isInteger(first.index)) {
      report('SKIP: queue identity unavailable'); return;
    }
  } catch (_) { report('SKIP: queue facts unavailable'); return; }
  const valid = () => {
    try { return w.ZentralMediaPlayer?.current === lease && browser.isConnected &&
      browser.browsingContext?.currentWindowGlobal === global && card.hasAttribute('data-enlarged-fullscreen'); }
    catch (_) { return false; }
  };
  const dim = node => {
    try {
      const r = node.getBoundingClientRect();
      return [r.width,r.height].every(n => Number.isFinite(n) && n >= 0)
        ? Math.round(r.width) + 'x' + Math.round(r.height) : 'unknown';
    } catch (_) { return 'unknown'; }
  };
  const yn = x => typeof x === 'boolean' ? (x ? 'yes' : 'no') : 'unknown';
  const allowed = (value, values) => values.includes(value) ? value : 'unknown';
  const counts = [{all:0,head:0,stage:0,browser:0},{all:0,head:0,stage:0,browser:0}];
  const started = w.performance.now(); let phaseTimer, endTimer, done = false, pointerInstalled = false, unloadInstalled = false;
  const onMove = event => {
    if (done || !valid()) return;
    const elapsed = w.performance.now() - started;
    if (!(elapsed >= 0 && elapsed < 16000)) return;
    const c = counts[elapsed < 8000 ? 0 : 1], inc = key => { c[key] = Math.min(9999,c[key]+1); };
    inc('all');
    try { const p = event.composedPath(); if (p.includes(head)) inc('head'); if (p.includes(stage)) inc('stage'); if (p.includes(browser)) inc('browser'); } catch (_) {}
  };
  const cleanup = () => {
    if (phaseTimer != null) w.clearTimeout(phaseTimer);
    if (endTimer != null) w.clearTimeout(endTimer);
    if (pointerInstalled) w.removeEventListener('pointermove',onMove,true);
    if (unloadInstalled) w.removeEventListener('unload',onUnload);
    if (w.__zentralOwnerVideoCheck === handle) delete w.__zentralOwnerVideoCheck;
  };
  const finish = cancelled => {
    if (done) return;
    done = true; const same = valid(); cleanup();
    if (cancelled) { report('cancelled'); return; }
    if (!same) { report('SKIP: player or fullscreen changed'); return; }
    try {
      const last = queue.state();
      if (!last || first.session !== last.session || first.index !== last.index) { report('SKIP: queue entry changed'); return; }
      const clock = Number.isFinite(first.time) && Number.isFinite(last.time)
        ? (last.time > first.time + 0.25 ? 'advancing' : 'not-advancing') : 'unknown';
      let controller = null; try { controller = browser.browsingContext?.mediaController || null; } catch (_) {}
      let next = 'unknown', previous = 'unknown';
      try { const keys = Array.from(controller.supportedKeys); next = yn(keys.includes('nexttrack')); previous = yn(keys.includes('previoustrack')); } catch (_) {}
      const viewport = Number.isFinite(w.innerWidth) && Number.isFinite(w.innerHeight)
        ? Math.round(w.innerWidth)+'x'+Math.round(w.innerHeight) : 'unknown';
      const auto = allowed(last.autoplay?.result,['playing','paused-at-start','no-media']);
      const entry = allowed(last.entryState?.kind,['poster','ok','live','ad','paused-at-start','stalled','failed:no-media','failed:unreachable','failed:unavailable','failed:private','failed:embedding-disabled','failed:region','failed:age','failed:live-expired']);
      const fmt = c => `${c.all}(head:${c.head},stage:${c.stage},browser:${c.browser})`;
      report(`viewport=${viewport} card=${dim(card)} stage=${dim(stage)} browser=${dim(browser)} head=${dim(head)} controls=${dim(controls)}; `+
        `header=${fmt(counts[0])} picture=${fmt(counts[1])}; clock=${clock} playing=${yn(last.playing)} paused=${yn(last.paused)} muted=${yn(last.muted)} autoplay=${auto} entry=${entry}; `+
        `remote=${yn(browser.isRemoteBrowser)} controller=${controller?'present':'absent'} controller-active=${yn(controller?.isActive)} controller-audible=${yn(controller?.isAudible)} next-supported=${next} previous-supported=${previous}; `+
        'element boxes and chrome event counts only; movement, audio, provider picture and hardware routing require owner observation');
    } catch (_) { report('SKIP: sampling unavailable'); }
  };
  const onUnload = () => finish(true);
  const handle = {stop:()=>finish(true)};
  try {
    w.__zentralOwnerVideoCheck = handle;
    w.addEventListener('pointermove',onMove,{capture:true,passive:true}); pointerInstalled = true;
    w.addEventListener('unload',onUnload); unloadInstalled = true;
    phaseTimer = w.setTimeout(()=>{phaseTimer=null;if(!done) console.log('PICTURE: move over the picture for 8 seconds.');},8000);
    endTimer = w.setTimeout(()=>{endTimer=null;finish(false);},16000);
    console.log('HEADER: move over the queue header for 8 seconds; then wait for PICTURE.');
  } catch (_) { done=true;cleanup();report('SKIP: listener or timer unavailable'); }
})()
