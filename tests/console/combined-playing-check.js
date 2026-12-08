/* Combined playing-window check — paste in Zen Browser Console in a normal
 * window, with the sidebar visible and a disposable queue video ALREADY playing.
 * One 60-second sample; you may leave it unattended. It never starts/stops media,
 * changes settings or permissions, navigates, closes tabs, or reads titles, URLs
 * or Notes text. Cancel ends sampling without changing playback. A changed queue
 * document invalidates the clock result. Audio and visual output need your own
 * confirmation. Missing APIs and counter resets are reported as unknown.
 */
(() => {
  const report = text => {
    const line = 'Zentral combined playing check: ' + text;
    console.log(line);
    try { Cc['@mozilla.org/widget/clipboardhelper;1'].getService(Ci.nsIClipboardHelper).copyString(line); }
    catch (_) { console.log('Clipboard unavailable; copy the report line manually.'); }
  };
  const read = f => { try { return f(); } catch (_) { return null; } };
  const count = n => Number.isSafeInteger(n) && n >= 0 ? Math.min(n, 100000) : 'unknown';
  const yesno = b => typeof b === 'boolean' ? (b ? 'yes' : 'no') : 'unknown';
  const w = read(() => Services.wm.getMostRecentWindow('navigator:browser'));
  if (!w?.gBrowser || !w?.document) { report('SKIP=window-unavailable'); return; }
  if (w.__zentralCombinedPlayingCheck) { report('SKIP=already-running'); return; }
  const queue = read(() => w.ZentralVideoPreview?.watchQueue);
  const lease = read(() => w.ZentralMediaPlayer?.current);
  const browser = lease?.owner === 'queue' ? lease.browser : null;
  const context = read(() => browser?.browsingContext), global = read(() => context?.currentWindowGlobal);
  const before = read(() => queue?.state?.());
  const initialQueue = !!browser && browser.isConnected === true && !!global && before?.playing === true &&
    Number.isFinite(before.session) && Number.isInteger(before.index);
  const fields = ['discoveryTimerTicks','visibilityTimerTicks','captionTimerTicks','paintWakeups'];
  const first = read(() => w.ZentralVideoPreview?.diagnostics?.());
  const initialCounters = fields.map(k => read(() => first?.performance?.[k]));
  const snap = read(() => (w.ZentralRuntime || w.__zentralStandaloneRuntime)?.snapshot?.());
  const features = Array.isArray(snap?.features) ? snap.features : null;
  const stateCount = key => features ? count(features.filter(x => x?.state === key).length) : 'unknown';
  const game = read(() => w.ZentralBoost?.gameModeState?.());
  const owner = read(() => w.ZentralMediaPlayer?.current?.owner);
  const ownerWord = ['queue','preview','notes'].includes(owner) ? owner : owner == null ? 'none-or-unavailable' : 'other';
  const present = id => {
    const n = read(() => w.document.getElementById(id));
    return !n ? 'absent' : n.isConnected === false ? 'detached' : n.hidden === true ? 'hidden' : 'present';
  };
  const viewport = Number.isFinite(w.innerWidth) && Number.isFinite(w.innerHeight)
    ? Math.round(w.innerWidth) + 'x' + Math.round(w.innerHeight) : 'unknown';
  const initialText = 'viewport=' + viewport + ' tabs=' + count(read(() => w.gBrowser.tabs.length)) +
    ' features-active=' + stateCount('active') + ' features-failed=' + stateCount('failed') +
    ' widgets=' + present('zentral-sidebar-widgets') + ' boost=' + present('zentral-boost-widget') +
    ' video=' + present('zentral-video-preview') + ' game-mode=' + yesno(game?.on) +
    ' restore-panels=' + count(game?.snapshot?.panels) + ' restore-tabs=' + count(game?.snapshot?.tabs) +
    ' media-owner=' + ownerWord;
  const token = {}; let panel = null, timer = null, done = false;
  const cleanup = () => {
    if (timer !== null) { w.clearTimeout(timer); timer = null; }
    try { panel?.remove(); } catch (_) {}
    try { w.removeEventListener('unload', onUnload); } catch (_) {}
    if (w.__zentralCombinedPlayingCheck === token) delete w.__zentralCombinedPlayingCheck;
  };
  const finish = message => { if (done) return; done = true; cleanup(); report(message); };
  const onUnload = () => finish('cancelled=window-closed');
  const sample = () => {
    timer = null;
    const after = read(() => queue?.state?.());
    const same = initialQueue && read(() => w.ZentralMediaPlayer?.current === lease && browser.isConnected === true &&
      browser.browsingContext === context && context.currentWindowGlobal === global &&
      after?.session === before.session && after?.index === before.index && after?.playing === true) === true;
    const liveness = !initialQueue ? 'unavailable' : same ? 'same-document' : 'changed';
    const clock = same && Number.isFinite(before?.time) && Number.isFinite(after?.time)
      ? (after.time > before.time + 0.25 ? 'advancing' : 'not-advancing') : 'unknown';
    const last = read(() => w.ZentralVideoPreview?.diagnostics?.());
    const deltas = fields.map((k,i) => {
      const a = initialCounters[i], b = read(() => last?.performance?.[k]);
      return Number.isSafeInteger(a) && Number.isSafeInteger(b) && a >= 0 && b >= a ? count(b-a) : 'unknown';
    });
    finish(initialText + ' liveness=' + liveness + ' remote=' + (same ? yesno(browser.isRemoteBrowser) : 'unknown') +
      ' clock=' + clock + ' paused=' + (same ? yesno(after?.paused) : 'unknown') +
      ' muted=' + (same ? yesno(after?.muted) : 'unknown') +
      ' discovery=' + deltas[0] + ' visibility=' + deltas[1] + ' caption=' + deltas[2] + ' paint=' + deltas[3] +
      '; sample=60s endpoints-only; owner-confirm-picture-and-sound; not-a-performance-verdict');
  };
  try {
    const doc = w.document, ns = 'http://www.w3.org/1999/xhtml';
    panel = doc.createElementNS(ns, 'div');
    Object.assign(panel.style, {position:'fixed',top:'16px',right:'16px',zIndex:'2147483647',
      background:'#222',color:'#fff',padding:'12px',border:'2px solid #fff',font:'14px sans-serif'});
    panel.textContent = 'Sampling existing player for 60 seconds. No playback changes. ';
    const cancel = doc.createElementNS(ns, 'button'); cancel.textContent = 'Cancel';
    panel.appendChild(cancel);
    cancel.addEventListener('click', () => finish('cancelled=owner'));
    w.__zentralCombinedPlayingCheck = token;
    w.addEventListener('unload', onUnload);
    doc.documentElement.appendChild(panel);
    timer = w.setTimeout(sample, 60000);
    report('ready=60-second-sample; keep-the-same-video-playing');
  } catch (_) { cleanup(); report('SKIP=panel-unavailable'); }
})()
