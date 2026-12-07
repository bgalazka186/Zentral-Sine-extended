/* VQ-11.8 — Browser Console, with a queue VOD already playing.
 * Passive: no controls, listeners, preferences, tab navigation, metadata or
 * player state are changed. Only booleans/method presence are copied. After
 * reading the report, observe the OS overlay and hardware keys yourself; do
 * not share the displayed title, URL or other media metadata. This probe does
 * not establish that hardware keys can be routed to queue navigation.
 */
(() => {
  const report = text => {
    const line = 'VQ-11.8 media keys probe: ' + text;
    console.log(line);
    try { Cc['@mozilla.org/widget/clipboardhelper;1'].getService(Ci.nsIClipboardHelper).copyString(line); }
    catch (_) { console.log('Clipboard unavailable; copy the report line manually.'); }
  };
  let w, lease, browser;
  try { w = Services.wm.getMostRecentWindow('navigator:browser'); lease = w?.ZentralMediaPlayer?.current; browser = lease?.browser; }
  catch (_) { report('SKIP: browser window unavailable'); return; }
  if (!w?.gBrowser || lease?.owner !== 'queue' || !browser?.isConnected) { report('SKIP: no connected queue player'); return; }
  let controller;
  try { controller = browser.browsingContext?.mediaController || null; }
  catch (_) { report('SKIP: controller unavailable'); return; }
  let zenPref = 'unknown';
  try { zenPref = Services.prefs.getBoolPref('zen.mediacontrols.enabled') ? 'on' : 'off'; } catch (_) {}
  if (!controller) { report('controller=absent zen-sidebar-pref=' + zenPref); return; }
  const flag = name => {
    try { return typeof controller[name] === 'boolean' ? (controller[name] ? 'yes' : 'no') : 'unknown'; }
    catch (_) { return 'unknown'; }
  };
  const method = name => { try { return typeof controller[name] === 'function' ? 'yes' : 'no'; } catch (_) { return 'unknown'; } };
  let keys;
  try { keys = Array.from(controller.supportedKeys); } catch (_) { keys = null; }
  const supported = key => keys ? (keys.includes(key) ? 'yes' : 'no') : 'unknown';
  report('controller=present zen-sidebar-pref=' + zenPref + ' active=' + flag('isActive') +
    ' playing=' + flag('isPlaying') + ' audible=' + flag('isAudible') +
    ' next-method=' + method('nextTrack') + ' previous-method=' + method('prevTrack') +
    ' next-supported=' + supported('nexttrack') + ' previous-supported=' + supported('previoustrack') +
    '; OS overlay and hardware routing require owner observation');
})()
