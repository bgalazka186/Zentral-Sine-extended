/* VQ-1.37 fullscreen pointer delivery probe — Browser Console, existing queue only.
 * In Big fullscreen, paste once. For 8 seconds move the pointer over the queue header;
 * then, when the console says PICTURE, move it over the video for 8 seconds. Do not click.
 * The bounded report contains counts only, not coordinates, titles, URLs or pointer paths.
 * It does not play, pause, navigate, resize or hide anything. To cancel in the Browser Console:
 * Services.wm.getMostRecentWindow('navigator:browser').__zvpFullscreenPointerProbe?.stop()
 * Remote event delivery and whether the requested pointer movements occurred are not guaranteed.
 */
(() => {
  const report = text => {
    const line = 'VQ-1.37 fullscreen pointer: ' + text;
    console.log(line);
    try { Cc['@mozilla.org/widget/clipboardhelper;1'].getService(Ci.nsIClipboardHelper).copyString(line); }
    catch (_) { console.log('Clipboard unavailable; copy the report line manually.'); }
  };
  let w, card, stage, browser, head, lease, global;
  try {
    w = Services.wm.getMostRecentWindow('navigator:browser');
    card = w?.document?.getElementById('zentral-video-watch-queue');
    if (!w?.gBrowser || !card?.hasAttribute('data-enlarged-fullscreen')) {
      report('SKIP: queue fullscreen is not open'); return;
    }
    if (w.__zvpFullscreenPointerProbe) { report('SKIP: probe already running'); return; }
    stage = card.querySelector('.zvp-queue-stage'); browser = card.querySelector('.zvp-queue-browser');
    head = card.querySelector('.zvp-card-head'); lease = w.ZentralMediaPlayer?.current;
    global = browser?.browsingContext?.currentWindowGlobal;
    if (!stage || !head || !browser?.isConnected || lease?.owner !== 'queue' || lease.browser !== browser || !global) {
      report('SKIP: connected queue player or chrome unavailable'); return;
    }
  } catch (_) { report('SKIP: fullscreen player unavailable'); return; }
  const valid = () => {
    try { return w.ZentralMediaPlayer?.current === lease && browser.isConnected &&
      browser.browsingContext?.currentWindowGlobal === global && card.hasAttribute('data-enlarged-fullscreen'); }
    catch (_) { return false; }
  };
  const counts = [{ all: 0, head: 0, stage: 0, browser: 0 }, { all: 0, head: 0, stage: 0, browser: 0 }];
  const started = w.performance.now(); let phaseTimer, endTimer, done = false, installed = false, unloadInstalled = false;
  const inc = (obj, key) => { obj[key] = Math.min(9999, obj[key] + 1); };
  const onMove = event => {
    if (done || !valid()) return;
    const elapsed = w.performance.now() - started;
    if (!(elapsed >= 0 && elapsed < 16000)) return;
    const c = counts[elapsed < 8000 ? 0 : 1]; inc(c, 'all');
    let path; try { path = event.composedPath(); } catch (_) { return; }
    if (path.includes(head)) inc(c, 'head');
    if (path.includes(stage)) inc(c, 'stage');
    if (path.includes(browser)) inc(c, 'browser');
  };
  const cleanup = () => {
    if (phaseTimer != null) w.clearTimeout(phaseTimer);
    if (endTimer != null) w.clearTimeout(endTimer);
    if (installed) w.removeEventListener('pointermove', onMove, true);
    if (unloadInstalled) w.removeEventListener('unload', onUnload);
    if (w.__zvpFullscreenPointerProbe === handle) delete w.__zvpFullscreenPointerProbe;
  };
  const describe = c => c.all + ' events (head=' + c.head + ',stage=' + c.stage + ',browser=' + c.browser + ')';
  const finish = cancelled => {
    if (done) return;
    done = true; const stillValid = valid(); cleanup();
    if (cancelled) report('cancelled');
    else if (!stillValid) report('SKIP: player or fullscreen changed');
    else report('header-phase=' + describe(counts[0]) + '; picture-phase=' + describe(counts[1]) +
      '; counts only; movement and remote delivery unverified');
  };
  const onUnload = () => finish(true);
  const handle = { stop: () => finish(true) };
  try {
    w.__zvpFullscreenPointerProbe = handle;
    w.addEventListener('pointermove', onMove, { capture: true, passive: true }); installed = true;
    w.addEventListener('unload', onUnload); unloadInstalled = true;
    phaseTimer = w.setTimeout(() => { phaseTimer = null; if (!done) console.log('VQ-1.37: PICTURE phase — move over the video for 8 seconds.'); }, 8000);
    endTimer = w.setTimeout(() => { endTimer = null; finish(false); }, 16000);
    console.log('VQ-1.37: HEADER phase — move over the queue header for 8 seconds; then wait for PICTURE.');
  } catch (_) {
    done = true; cleanup(); report('SKIP: listener or timer unavailable');
  }
})()
