/* VQ-3.4 / 3.5 — Browser Console: sample the already-open queue player.
 * Paste once before clicking the paused player and once after clicking our play
 * button. Report the two copied lines, and whether picture/audio were present;
 * omit titles, URLs, channel names, screenshots and console output around them.
 * Does not change permissions or playback or send an actor command. The numeric
 * permission is the top-level principal lookup, not proof of effective media
 * policy for nested frames; mute/volume are last observed values, not proof of
 * audible output or rejection cause. Use a disposable queue; it won't start one.
 */
(() => {
  const report = text => {
    const line = 'VQ-3 autoplay probe: ' + text;
    console.log(line);
    try { Cc['@mozilla.org/widget/clipboardhelper;1'].getService(Ci.nsIClipboardHelper).copyString(line); }
    catch (_) { console.log('Clipboard unavailable; copy the report line manually.'); }
  };
  try {
    const w = Services.wm.getMostRecentWindow('navigator:browser');
    const lease = w?.ZentralMediaPlayer?.current;
    const queue = w?.ZentralVideoPreview?.watchQueue;
    const browser = lease?.browser;
    const principal = browser?.browsingContext?.currentWindowGlobal?.documentPrincipal;
    if (!w?.gBrowser || lease?.owner !== 'queue' || !browser?.isConnected ||
        typeof queue?.state !== 'function' || principal?.URI?.scheme !== 'https') {
      report('SKIP: queue principal unavailable'); return;
    }
    const host = principal.URI.host;
    const provider = host === 'www.youtube-nocookie.com' ? 'youtube' :
      host === 'player.twitch.tv' || host === 'clips.twitch.tv' ? 'twitch' : null;
    if (!provider) { report('SKIP: unsupported queue principal'); return; }
    const state = queue.state();
    let pref = 'unknown', permission = 'unknown';
    try { const n = Services.prefs.getIntPref('media.autoplay.default'); if ([0,1,5].includes(n)) pref = String(n); }
    catch (_) { /* no preference answer */ }
    try { const n = Services.perms.testPermissionFromPrincipal(principal, 'autoplay-media');
      if (Number.isInteger(n) && n >= 0 && n <= 5) permission = String(n); }
    catch (_) { /* no permission answer */ }
    if (w.ZentralMediaPlayer?.current !== lease || !browser.isConnected ||
        browser.browsingContext?.currentWindowGlobal?.documentPrincipal !== principal) {
      report('SKIP: player changed'); return;
    }
    // Method presence only. Calling either here would change activation/playback.
    const context = browser.browsingContext;
    const gestureMethod = typeof context?.notifyUserGestureActivation === 'function' ? 'yes' : 'no';
    const delayedMethod = typeof context?.notifyStartDelayedAutoplayMedia === 'function' ? 'yes' : 'no';
    const result = ['playing','paused-at-start','no-media'].includes(state?.autoplay?.result)
      ? state.autoplay.result : 'unknown';
    const paused = typeof state?.paused === 'boolean' ? (state.paused ? 'yes' : 'no') : 'unknown';
    const clock = Number.isFinite(state?.time) ? (state.time > 0 ? 'positive' : 'zero') : 'unknown';
    const muted = typeof state?.muted === 'boolean' ? (state.muted ? 'yes' : 'no') : 'unknown';
    const volume = Number.isFinite(state?.volume) ? (state.volume > 0 ? 'positive' : 'zero') : 'unknown';
    report('provider=' + provider + ' default=' + pref + ' permission=' + permission +
      ' autoplay=' + result + ' paused=' + paused + ' clock=' + clock + ' muted=' + muted + ' volume=' + volume +
      ' gesture-method=' + gestureMethod + ' delayed-method=' + delayedMethod +
      '; last observed audio state, top-principal lookup only, cause unknown');
  } catch (_) { report('SKIP: sample unavailable'); }
})()
