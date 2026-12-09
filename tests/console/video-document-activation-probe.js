/* Read-only Browser Console probe; requires the current Video module.
 * 1. Open a disposable queue and wait until the video is loaded, without pressing Play.
 * 2. Open Browser Console, filter for "Zentral document activation", paste this whole
 *    script and press Enter. It copies one short line; share only that line.
 * 3. If it is paused, press the embed's own Play and confirm whether you hear sound.
 *    After the clock updates, paste again and share that line and your sound observation.
 * It also reports the latest bounded explicit queue Play activation result and rejection category.
 * It checks method presence and a sticky-activation flag only; it never calls the
 * method, changes permissions, starts playback or reports URLs, titles or media IDs.
 * Method presence is not proof that calling it is safe or that playback will work.
 */
(async () => {
  const emit = text => {
    const line = 'Zentral document activation: ' + text;
    console.log(line);
    try { Cc['@mozilla.org/widget/clipboardhelper;1'].getService(Ci.nsIClipboardHelper).copyString(line); }
    catch (_) { console.log('Clipboard unavailable; copy the report line manually.'); }
  };
  try {
    const w = Services.wm.getMostRecentWindow('navigator:browser');
    const lease = w?.ZentralMediaPlayer?.current, queue = w?.ZentralVideoPreview?.watchQueue;
    if (!w?.gBrowser || lease?.owner !== 'queue' || !lease.browser?.isConnected ||
        typeof queue?.activationSupport !== 'function' || typeof queue?.state !== 'function') {
      emit('SKIP: queue or updated diagnostic unavailable'); return;
    }
    const before = queue.state(), support = await queue.activationSupport();
    if (w.ZentralMediaPlayer?.current !== lease || !lease.browser?.isConnected) {
      emit('SKIP: player changed'); return;
    }
    const state = queue.state();
    if (!support || before?.session !== state?.session || before?.index !== state?.index) {
      emit('SKIP: media unavailable or queue changed'); return;
    }
    const word = v => typeof v === 'boolean' ? (v ? 'yes' : 'no') : 'unknown';
    const time = Number.isFinite(state?.time) ? (state.time > 0 ? 'positive' : 'zero') : 'unknown';
    emit('document-method=' + word(support.available) + ' sticky=' + word(support.activated) +
      ' paused=' + word(state.paused) + ' clock=' + time + ' muted=' + word(state.muted) +
      ' play-activation=' + (['requested','not-requested','not-authorized','stale','not-paused','ad','ad-unknown','unsupported','refused'].includes(state.playActivation) ? state.playActivation : 'none-or-unknown') +
      ' play-rejection=' + (['policy','unsupported','interrupted','security','other'].includes(state.playRejection) ? state.playRejection : 'none-or-unknown') +
      '; read-only snapshot, not proof of audible playback or method callability');
  } catch (_) { emit('SKIP: sample unavailable'); }
})();
