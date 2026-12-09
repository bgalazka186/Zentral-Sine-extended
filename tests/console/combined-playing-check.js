/* Combined playing-window check — paste in Zen Browser Console in a normal
 * window. For the playing sample, keep the sidebar visible and a disposable
 * queue video ALREADY playing. For the idle candidate sample, leave no selected
 * Video source or queue player. Run the same paste separately for each setup.
 * One 60-second sample; you may leave it unattended. It never starts/stops media,
 * changes settings or permissions, navigates, closes tabs, or reads titles, URLs
 * or Notes text in its report. The player principal is classified by host
 * without reporting the host or address. Cancel ends sampling without changing playback. A changed queue
 * document invalidates the clock result. Audio and visual output need your own
 * confirmation. Missing APIs and counter resets are reported as unknown. A
 * temporary child-list observer counts sidebar deliveries only, never contents;
 * it is a proxy, not a CPU measurement, and is disconnected on finish/cancel.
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
  const initialLease = !!browser && browser.isConnected === true && !!context && before?.playing === true &&
    Number.isFinite(before.session) && Number.isInteger(before.index);
  const initialQueue = initialLease && !!global;
  const fields = ['discoveryTimerTicks','visibilityTimerTicks','captionTimerTicks','paintWakeups'];
  const first = read(() => w.ZentralVideoPreview?.diagnostics?.());
  const initialCounters = fields.map(k => read(() => first?.performance?.[k]));
  const previousCounters = initialCounters.slice();
  const counterValid = initialCounters.map(n => Number.isSafeInteger(n) && n >= 0);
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
  const principal = read(() => global?.documentPrincipal);
  const host = read(() => principal?.URI?.scheme === 'https' ? principal.URI.host : null);
  const provider = host === 'www.youtube-nocookie.com' ? 'youtube' :
    host === 'player.twitch.tv' || host === 'clips.twitch.tv' ? 'twitch' : 'other-or-unavailable';
  const preference = read(() => Services.prefs.getIntPref('media.autoplay.default'));
  const autoDefault = [0,1,5].includes(preference) ? String(preference) : 'unknown';
  const perm = provider === 'youtube' || provider === 'twitch'
    ? read(() => Services.perms.testPermissionFromPrincipal(principal, 'autoplay-media')) : null;
  const permission = Number.isInteger(perm) && perm >= 0 && perm <= 5 ? String(perm) : 'unknown';
  const retrySetting = read(() => Services.prefs.getBoolPref('zen.workspace.zentral.video_preview.queue_retry_autoplay', true));
  const nextSetting = read(() => Services.prefs.getBoolPref('zen.workspace.zentral.video_preview.queue_autoplay_next', true));
  const token = {}; let panel = null, timer = null, done = false, observer = null;
  let observerTarget = null, observerCallbacks = 0, observerRecords = 0, observing = false;
  let sampleCount = 0, invalid = false, pausedSamples = 0, pausedValid = true, stalledIntervals = 0, clockIntervals = 0;
  let previousTime = Number.isFinite(before?.time) ? before.time : null;
  const idleAt = d => {
    if (!w.ZentralMediaPlayer || typeof d?.active !== 'boolean' || !Number.isSafeInteger(d?.sources) || d.sources < 0) return null;
    const media = read(() => w.ZentralMediaPlayer.current == null);
    return typeof media === 'boolean' ? media && d.active === false && d.sources === 0 : null;
  };
  let idleStable = idleAt(first);
  const mergeIdle = next => { idleStable = idleStable === false || next === false ? false :
    idleStable === true && next === true ? true : null; };
  const sameLease = state => initialLease && read(() => w.ZentralMediaPlayer?.current === lease && browser.isConnected === true &&
    browser.browsingContext === context && state?.session === before.session && state?.index === before.index && state?.playing === true) === true;
  const samePlayer = state => initialQueue && sameLease(state) && read(() => context.currentWindowGlobal === global) === true;
  const dim = node => {
    const r = read(() => node?.getBoundingClientRect());
    return Number.isFinite(r?.width) && r.width >= 0 && Number.isFinite(r?.height) && r.height >= 0
      ? Math.round(r.width) + 'x' + Math.round(r.height) : 'unknown';
  };
  const fixed = (value, values) => values.includes(value) ? value : 'unknown';
  const cleanup = () => {
    if (timer !== null) { w.clearTimeout(timer); timer = null; }
    try { observer?.disconnect(); } catch (_) {}
    observer = null;
    try { panel?.remove(); } catch (_) {}
    try { w.removeEventListener('unload', onUnload); } catch (_) {}
    if (w.__zentralCombinedPlayingCheck === token) delete w.__zentralCombinedPlayingCheck;
  };
  const finish = message => { if (done) return; done = true; cleanup(); report(message); };
  const onUnload = () => finish('cancelled=window-closed');
  const sample = () => {
    timer = null;
    const after = read(() => queue?.state?.());
    const same = !invalid && samePlayer(after);
    const liveness = !initialQueue ? 'unavailable' : same ? 'same-document' : 'changed';
    const clock = same && Number.isFinite(before?.time) && Number.isFinite(after?.time)
      ? (after.time > before.time + 0.25 ? 'advancing' : 'not-advancing') : 'unknown';
    const last = read(() => w.ZentralVideoPreview?.diagnostics?.());
    const deltas = fields.map((k,i) => {
      const a = initialCounters[i], b = read(() => last?.performance?.[k]);
      return counterValid[i] && Number.isSafeInteger(a) && Number.isSafeInteger(b) && a >= 0 && b >= a ? count(b-a) : 'unknown';
    });
    const card = same ? read(() => w.document.getElementById('zentral-video-watch-queue')) : null;
    const cardMatches = card && read(() => card.querySelector('.zvp-queue-browser')) === browser;
    const fullscreen = cardMatches ? yesno(read(() => card.hasAttribute('data-enlarged-fullscreen'))) : 'unknown';
    const stage = cardMatches ? read(() => card.querySelector('.zvp-queue-stage')) : null;
    const level = same && Number.isFinite(after?.volume) ? (after.volume > 0 ? 'positive' : 'zero') : 'unknown';
    // Different read-only liveness clues are kept separate. None alone proves playback.
    const sameLeaseNow = !invalid && sameLease(after);
    const leaseLive = sameLeaseNow && typeof w.ZentralMediaPlayer?.hasLiveDocument === 'function'
      ? read(() => w.ZentralMediaPlayer.hasLiveDocument(lease)) : null;
    const contextClosed = sameLeaseNow ? read(() => context.isClosed) : null;
    const globalClosed = same ? read(() => global.isClosed) : null;
    const frameLoader = sameLeaseNow ? read(() => 'frameLoader' in browser ? !!browser.frameLoader : null) : null;
    const contentDoc = sameLeaseNow ? read(() => 'contentDocument' in browser ? !!browser.contentDocument : null) : null;
    const observerSame = observing ? read(() => w.document.getElementById('navigator-toolbox') === observerTarget) : null;
    const controller = same ? read(() => context.mediaController) : null;
    const keys = read(() => controller?.supportedKeys ? Array.from(controller.supportedKeys) : null);
    const supported = name => Array.isArray(keys) ? yesno(keys.includes(name)) : 'unknown';
    const auto = same ? fixed(after?.autoplay?.result, ['playing','paused-at-start','no-media']) : 'unknown';
    const entry = same ? fixed(after?.entryState?.kind, ['poster','ok','live','ad','paused-at-start','stalled',
      'failed:no-media','failed:unreachable','failed:unavailable','failed:private','failed:embedding-disabled',
      'failed:region','failed:age','failed:live-expired']) : 'unknown';
    finish(initialText + ' provider=' + (same ? provider : 'unknown') +
      ' autoplay-default=' + autoDefault + ' permission=' + (same ? permission : 'unknown') +
      ' retry-setting=' + yesno(retrySetting) + ' next-setting=' + yesno(nextSetting) +
      ' autoplay=' + auto + ' entry=' + entry + ' browser-size=' + (same ? dim(browser) : 'unknown') +
      ' queue-fullscreen=' + fullscreen + ' queue-card=' + dim(cardMatches ? card : null) +
      ' queue-stage=' + dim(stage) + ' volume=' + level +
      ' controller=' + (same ? (controller ? 'present' : 'absent') : 'unknown') +
      ' lease-live=' + yesno(leaseLive) + ' context-closed=' + yesno(contextClosed) +
      ' global-closed=' + yesno(globalClosed) + ' frame-loader=' + yesno(frameLoader) + ' content-document=' + yesno(contentDoc) +
      ' delayed-method=' + (sameLeaseNow ? yesno(read(() => typeof context.notifyStartDelayedAutoplayMedia === 'function')) : 'unknown') +
      ' gesture-method=' + (sameLeaseNow ? yesno(read(() => typeof context.notifyUserGestureActivation === 'function')) : 'unknown') +
      ' snapshot-method=' + (same ? yesno(read(() => typeof global.drawSnapshot === 'function')) : 'unknown') +
      ' controller-active=' + yesno(read(() => controller?.isActive)) + ' controller-audible=' + yesno(read(() => controller?.isAudible)) +
      ' controller-playing=' + yesno(read(() => controller?.isPlaying)) +
      ' next-method=' + (controller ? yesno(read(() => typeof controller.nextTrack === 'function')) : 'unknown') +
      ' previous-method=' + (controller ? yesno(read(() => typeof controller.prevTrack === 'function')) : 'unknown') +
      ' next-supported=' + supported('nexttrack') + ' previous-supported=' + supported('previoustrack') +
      ' samples=' + sampleCount + ' paused-samples=' + (same && pausedValid ? pausedSamples : 'unknown') +
      ' stalled-intervals=' + (same && clockIntervals === sampleCount ? stalledIntervals : 'unknown') +
      ' liveness=' + liveness + ' remote=' + (same ? yesno(browser.isRemoteBrowser) : 'unknown') +
      ' clock=' + clock + ' paused=' + (same ? yesno(after?.paused) : 'unknown') +
      ' muted=' + (same ? yesno(after?.muted) : 'unknown') +
      ' idle-candidate=' + yesno(idleStable === false || idleAt(last) === false ? false :
        idleStable === true && idleAt(last) === true ? true : null) +
      ' active-before=' + yesno(read(() => first?.active)) + ' active-after=' + yesno(read(() => last?.active)) +
      ' sources-before=' + count(read(() => first?.sources)) +
      ' video-enabled=' + yesno(read(() => last?.enabled)) + ' discovery-running=' + yesno(read(() => last?.running)) +
      ' actor-registered=' + yesno(read(() => last?.actorRegistered)) + ' sources=' + count(read(() => last?.sources)) +
      ' observer-callbacks=' + (observing ? count(observerCallbacks) : 'unknown') +
      ' observer-records=' + (observing ? count(observerRecords) : 'unknown') +
      ' observer-same-target=' + yesno(observerSame) + ' discovery=' + deltas[0] + ' visibility=' + deltas[1] + ' caption=' + deltas[2] + ' paint=' + deltas[3] +
      '; sample=60s periodic-observations; methods=presence-only; idle-candidate-not-proof; observer=proxy-not-cpu; permission=top-principal-only; owner-confirm-picture-and-sound; not-a-performance-verdict');
  };
  const tick = () => {
    timer = null; if (done) return;
    const current = read(() => queue?.state?.());
    if (initialLease && (!sameLease(current) || (initialQueue && !samePlayer(current)))) invalid = true;
    if (!invalid && initialQueue && samePlayer(current)) {
      if (typeof current.paused !== 'boolean') pausedValid = false;
      else if (current.paused) pausedSamples++;
      if (previousTime !== null && Number.isFinite(current.time)) {
        clockIntervals++; if (current.time <= previousTime + 0.25) stalledIntervals++;
      }
      previousTime = Number.isFinite(current.time) ? current.time : null;
    }
    const diagnostics = read(() => w.ZentralVideoPreview?.diagnostics?.());
    mergeIdle(idleAt(diagnostics));
    fields.forEach((key, i) => {
      const value = read(() => diagnostics?.performance?.[key]);
      if (!Number.isSafeInteger(value) || value < 0 || !Number.isSafeInteger(previousCounters[i]) || value < previousCounters[i]) counterValid[i] = false;
      previousCounters[i] = value;
    });
    sampleCount++;
    if (sampleCount === 4) { sample(); return; }
    console.log('Zentral combined playing check: ' + ((4-sampleCount)*15) + ' seconds remaining');
    try { timer = w.setTimeout(tick, 15000); } catch (_) { finish('SKIP=timer-unavailable'); }
  };
  try {
    const doc = w.document, ns = 'http://www.w3.org/1999/xhtml';
    panel = doc.createElementNS(ns, 'div');
    Object.assign(panel.style, {position:'fixed',top:'16px',right:'16px',zIndex:'2147483647',
      background:'#222',color:'#fff',padding:'12px',border:'2px solid #fff',font:'14px sans-serif'});
    panel.textContent = initialQueue ? 'Sampling existing queue player for 60 seconds. No playback changes. ' :
      'Sampling current Video idle candidate for 60 seconds. No playback changes. ';
    const cancel = doc.createElementNS(ns, 'button'); cancel.textContent = 'Cancel';
    panel.appendChild(cancel);
    cancel.addEventListener('click', () => finish('cancelled=owner'));
    w.__zentralCombinedPlayingCheck = token;
    w.addEventListener('unload', onUnload);
    // Count deliveries and record lengths only; never inspect MutationRecord data.
    try {
      observerTarget = doc.getElementById('navigator-toolbox');
      if (observerTarget && typeof w.MutationObserver === 'function') {
        observer = new w.MutationObserver(records => {
          if (done) return;
          observerCallbacks = Math.min(100000, observerCallbacks + 1);
          const n = read(() => records.length);
          if (Number.isSafeInteger(n) && n >= 0) observerRecords = Math.min(100000, observerRecords + n);
        });
        observer.observe(observerTarget, {childList:true, subtree:true}); observing = true;
      }
    } catch (_) { try { observer?.disconnect(); } catch (_) {} observer = null; observing = false; }
    doc.documentElement.appendChild(panel);
    timer = w.setTimeout(tick, 15000);
    report(initialQueue ? 'ready=60-second-playing-sample; keep-the-same-video-playing' :
      'ready=60-second-idle-candidate-sample; leave-Video-state-unchanged');
  } catch (_) { cleanup(); report('SKIP=panel-unavailable'); }
})()
