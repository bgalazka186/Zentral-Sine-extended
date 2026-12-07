/* AUD-11: paste in Zen Browser Console with a queue video currently playing.
 * Read-only: no navigation, no player action, no preference writes. Expand the
 * logged object if needed; do not share URLs or other page-private details.
 */
(() => {
  const lease = window.ZentralMediaPlayer?.current;
  if (!lease?.browser || lease.owner !== 'queue') return 'AUD-11: no live queue lease; start a queue video and retry';
  const browser = lease.browser;
  try {
    const context = browser.browsingContext;
    const report = {
      owner: lease.owner,
      connected: browser.isConnected,
      browsingContext: context,
      hasCurrentWindowGlobal: !!context && 'currentWindowGlobal' in context,
      currentWindowGlobal: context?.currentWindowGlobal,
      contentDocument: browser.contentDocument,
      isRemoteBrowser: browser.isRemoteBrowser,
      frameLoader: browser.frameLoader,
    };
    console.log('AUD-11: live queue browser properties', report);
    return 'AUD-11: share the logged fields and whether playback is advancing; omit private page details';
  } catch (error) {
    console.log('AUD-11: could not inspect queue browser', String(error));
    return 'AUD-11: inspection failed; share the error without private page details';
  }
})()
