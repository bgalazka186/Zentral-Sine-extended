/* Owner general check — paste once in the Zen Browser Console in a normal window.
 * Read-only snapshot: no timers, listeners, navigation, playback actions, setting
 * writes, tab modifications or file access. Copies counts and fixed-state words only.
 * It does not test visible layout, window switching, actual memory/CPU, restart,
 * restore, file actions, OS keys, performance or the correctness of a feature.
 * For Restore counts, run again immediately BEFORE Restore, with Game Mode's
 * snapshot present. Do not include page titles, URLs, note contents or screenshots.
 */
(() => {
  const report = value => {
    const line = 'Zentral owner general check: ' + value;
    console.log(line);
    try { Cc['@mozilla.org/widget/clipboardhelper;1'].getService(Ci.nsIClipboardHelper).copyString(line); }
    catch (_) { console.log('Clipboard unavailable; copy the report line manually.'); }
  };
  let w; try { w = Services.wm.getMostRecentWindow('navigator:browser'); } catch (_) {}
  if (!w?.gBrowser || !w?.document) { report('SKIP: normal browser window unavailable'); return; }
  const read = fn => { try { return fn(); } catch (_) { return null; } };
  const count = n => Number.isSafeInteger(n) && n >= 0 ? Math.min(n,100000) : 'unknown';
  const bool = v => typeof v === 'boolean' ? (v ? 'yes' : 'no') : 'unknown';
  const present = id => {
    const node = read(() => w.document.getElementById(id));
    return !node ? 'absent' : node.isConnected === false ? 'detached' : node.hidden === true ? 'hidden' : 'present';
  };
  const snap = read(() => (w.ZentralRuntime || w.__zentralStandaloneRuntime)?.snapshot?.());
  const features = Array.isArray(snap?.features) ? snap.features : null;
  const stateCount = state => features ? count(features.filter(row => row?.state === state).length) : 'unknown';
  const game = read(() => w.ZentralBoost?.gameModeState?.());
  const owner = read(() => w.ZentralMediaPlayer?.current?.owner);
  const mediaOwner = ['queue','preview','notes'].includes(owner) ? owner : owner == null ? 'none-or-unavailable' : 'other';
  const viewport = Number.isFinite(w.innerWidth) && Number.isFinite(w.innerHeight)
    ? Math.round(w.innerWidth)+'x'+Math.round(w.innerHeight) : 'unknown';
  const root = w.document.documentElement;
  const little = read(() => !!(root.hasAttribute('zen-little-window') || root.hasAttribute('zen-little-window-urlbar-only')));
  const tabs = read(() => w.gBrowser.tabs.length);
  report(`viewport=${viewport} tabs=${count(tabs)} little-zen=${bool(little)} `+
    `runtime=${w.ZentralRuntime || w.__zentralStandaloneRuntime ? 'present' : 'absent'} `+
    `features-active=${stateCount('active')} features-failed=${stateCount('failed')} `+
    `widgets=${present('zentral-sidebar-widgets')} boost-tile=${present('zentral-boost-widget')} video=${present('zentral-video-preview')} `+
    `game-mode=${bool(game?.on)} restore-panels=${count(game?.snapshot?.panels)} restore-tabs=${count(game?.snapshot?.tabs)} `+
    `media-owner=${mediaOwner}; snapshot only; owner must confirm real layout, behavior and performance`);
})()
