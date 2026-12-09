/* Read-only Browser Console sampler for an already-open disposable queue.
 * Paste after the action being observed. It waits three seconds for the normal
 * queue clock, then copies one short line. It does not click, poll, activate,
 * play, pause, seek, unmute or change permissions. A moving clock is not proof
 * of sound; no observed advance may mean the normal queue poll was stale.
 * Share only the copied line and whether you heard sound.
 * If a detected ad appears, stop the test; the ad detector is best-effort.
 */
(async () => {
  const emit = text => {
    const line = 'Zentral queue sample: ' + text;
    console.log(line);
    try { Cc['@mozilla.org/widget/clipboardhelper;1'].getService(Ci.nsIClipboardHelper).copyString(line); }
    catch (_) { console.log('Clipboard unavailable; copy the report line manually.'); }
  };
  try {
    const w = Services.wm.getMostRecentWindow('navigator:browser');
    const lease = w?.ZentralMediaPlayer?.current, browser = lease?.browser;
    const queue = w?.ZentralVideoPreview?.watchQueue;
    const global = browser?.browsingContext?.currentWindowGlobal;
    if (lease?.owner !== 'queue' || !browser?.isConnected || !global || typeof queue?.state !== 'function') {
      emit('SKIP=queue-unavailable'); return;
    }
    const before = queue.state();
    if (!Number.isInteger(before?.session) || !Number.isInteger(before?.index)) { emit('SKIP=state-unavailable'); return; }
    if (before.entryState?.kind === 'ad') { emit('SKIP=ad'); return; }
    await new Promise(resolve => w.setTimeout(resolve, 3000));
    if (w.ZentralMediaPlayer?.current !== lease || !browser.isConnected ||
        browser.browsingContext?.currentWindowGlobal !== global) { emit('SKIP=player-changed'); return; }
    const after = queue.state();
    if (after?.session !== before.session || after?.index !== before.index) { emit('SKIP=player-changed'); return; }
    if (after.entryState?.kind === 'ad') { emit('SKIP=ad'); return; }
    let clock = 'unknown';
    if (Number.isFinite(before.time) && Number.isFinite(after.time))
      clock = after.time > before.time + 0.25 ? 'advancing' : after.time < before.time - 0.25 ? 'backward-or-seek' : 'not-advancing';
    const word = value => typeof value === 'boolean' ? (value ? 'yes' : 'no') : 'unknown';
    const allowed = (value, list) => list.includes(value) ? value : 'none-or-unknown';
    emit('slot=' + (after.playing === true ? 'open' : after.playing === false ? 'closed' : 'unknown') +
      ' clock=' + clock + ' paused=' + word(after.paused) + ' muted=' + word(after.muted) +
      ' activation=' + allowed(after.playActivation, ['requested','not-requested','not-authorized','stale','not-paused','ad','ad-unknown','unsupported','refused']) +
      ' rejection=' + allowed(after.playRejection, ['policy','unsupported','interrupted','security','other']) +
      ' auto-identity=' + allowed(after.autoIdentity, ['match','mismatch','unknown','not-requested']) +
      ' auto-activation=' + allowed(after.autoActivation, ['requested','not-requested','not-authorized','stale','not-paused','not-ready','ad','ad-unknown','unsupported','refused']) +
      ' auto-play=' + allowed(after.autoPlay, ['resolved','refused','not-requested']) +
      ' auto-rejection=' + allowed(after.autoRejection, ['policy','unsupported','interrupted','security','other']) +
      '; detected-ads-only; owner-confirm-sound');
  } catch (_) { emit('SKIP=sample-unavailable'); }
})();
