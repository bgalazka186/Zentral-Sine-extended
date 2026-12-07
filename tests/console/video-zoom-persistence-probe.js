/* VQ-8.1 — Browser Console, read-only three-phase zoom observation.
 * Use ONLY a disposable queue: closing a queue can clear its remembered copy.
 * This paste does not open or close tabs or queues, change zoom, or write prefs.
 * Before: select a normal tab on the exact embed origin, then call
 *   zentralZoomProbe('before')
 * During: start the disposable queue, then call zentralZoomProbe('during').
 * After: close the disposable queue yourself, open a FRESH normal tab on the
 * same origin and in the same container, select it, then call
 *   zentralZoomProbe('after')
 * It copies only zoom values and a comparison; do not send URLs or titles.
 * A different zoom is an observation, not proof of its cause. For cancellation,
 * call zentralZoomProbe('clear'). Nothing here resets a user's site zoom.
 */
(() => {
  const report = text => {
    const line = 'VQ-8.1 zoom probe: ' + text;
    console.log(line);
    try { Cc['@mozilla.org/widget/clipboardhelper;1'].getService(Ci.nsIClipboardHelper).copyString(line); }
    catch (_) { console.log('Clipboard unavailable; copy the report line manually.'); }
  };
  let w;
  try { w = Services.wm.getMostRecentWindow('navigator:browser'); } catch (_) { w = null; }
  if (!w?.gBrowser || typeof w.ZoomManager?.getZoomForBrowser !== 'function') { report('SKIP: browser zoom reader unavailable'); return; }
  if (w.zentralZoomProbe) { report('SKIP: probe already installed; use its commands or clear'); return; }
  let state = null;
  // These values stay in memory; only numbers and predefined status words leave.
  const facts = browser => {
    try {
      const origin = browser?.currentURI?.prePath;
      const attrs = browser?.contentPrincipal?.originAttributes;
      const zoom = w.ZoomManager.getZoomForBrowser(browser);
      if (!browser?.isConnected || typeof origin !== 'string' || !origin.startsWith('https://') ||
          !attrs || !Number.isInteger(attrs.userContextId) || !Number.isInteger(attrs.privateBrowsingId) ||
          !Number.isFinite(zoom) || zoom <= 0) return null;
      return { origin, container: attrs.userContextId, private: attrs.privateBrowsingId, zoom };
    } catch (_) { return null; }
  };
  const matches = (a, b) => a && b && a.origin === b.origin && a.container === b.container && a.private === b.private;
  const clean = () => { state = null; if (w.zentralZoomProbe === run) delete w.zentralZoomProbe; };
  const run = phase => {
    if (phase === 'clear') { clean(); report('cleared'); return; }
    if (phase === 'before') {
      if (state) { report('SKIP: baseline already recorded; clear before restarting'); return; }
      if (w.ZentralMediaPlayer?.current?.owner === 'queue') { report('SKIP: queue already active'); return; }
      const browser = w.gBrowser.selectedBrowser, value = facts(browser);
      if (!value) { report('SKIP: normal tab facts unavailable'); return; }
      state = { before: value, beforeBrowser: browser, during: null };
      report('baseline=' + value.zoom + '; start disposable queue on same origin and run during'); return;
    }
    if (phase === 'during') {
      if (!state || state.during) { report('SKIP: baseline missing or during already recorded'); return; }
      const lease = w.ZentralMediaPlayer?.current;
      const value = lease?.owner === 'queue' ? facts(lease.browser) : null;
      if (!matches(state.before, value)) { report('SKIP: queue origin or container does not match baseline'); return; }
      state.during = value;
      report('baseline=' + state.before.zoom + ' embed=' + value.zoom + '; close disposable queue manually and use a fresh normal tab'); return;
    }
    if (phase === 'after') {
      if (!state?.during) { report('SKIP: before and during phases required'); return; }
      if (w.ZentralMediaPlayer?.current?.owner === 'queue') { report('SKIP: queue still active'); return; }
      const browser = w.gBrowser.selectedBrowser, value = facts(browser);
      if (browser === state.beforeBrowser || !matches(state.before, value)) { report('SKIP: select a different same-origin same-container normal tab'); return; }
      const relation = Math.abs(value.zoom - state.before.zoom) < 0.001 ? 'same' : 'different';
      report('baseline=' + state.before.zoom + ' embed=' + state.during.zoom + ' after=' + value.zoom +
        ' comparison=' + relation + '; owner must confirm the last tab was freshly opened');
      clean(); return;
    }
    report('SKIP: use before, during, after or clear');
  };
  w.zentralZoomProbe = run;
  report('ready; select a normal same-origin tab and run before');
})()
