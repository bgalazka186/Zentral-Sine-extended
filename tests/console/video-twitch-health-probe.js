/* VQ-1.19 — Browser Console, with a known live Twitch stream already open in
 * the queue. Passive five-second observation: never starts/stops a player,
 * navigates, changes a preference or sends an actor command. Share only the
 * copied report, plus whether picture/audio were visible/audible. Do not share
 * the stream name, title, URL or screenshot. A failure does not prove why.
 */
(() => {
  const report = text => {
    const line = 'VQ-1.19 Twitch probe: ' + text;
    console.log(line);
    try { Cc['@mozilla.org/widget/clipboardhelper;1'].getService(Ci.nsIClipboardHelper).copyString(line); }
    catch (_) { console.log('Clipboard unavailable; copy the report line manually.'); }
  };
  let w, lease, queue;
  try {
    w = Services.wm.getMostRecentWindow('navigator:browser');
    lease = w?.ZentralMediaPlayer?.current; queue = w?.ZentralVideoPreview?.watchQueue;
    if (!w?.gBrowser || lease?.owner !== 'queue' || !lease.browser?.isConnected ||
        lease.browser.currentURI?.host !== 'player.twitch.tv' || typeof queue?.state !== 'function') {
      report('SKIP: no connected Twitch queue player'); return;
    }
  } catch (_) { report('SKIP: queue facts unavailable'); return; }
  if (w.__zentralTwitchProbeRunning) { report('SKIP: probe already running'); return; }
  let first;
  try { first = queue.state(); } catch (_) { report('SKIP: queue state unavailable'); return; }
  if (!first || !Number.isFinite(first.session) || !Number.isInteger(first.index)) {
    report('SKIP: queue identity unavailable'); return;
  }
  const token = {}; w.__zentralTwitchProbeRunning = token;
  try {
    w.setTimeout(() => {
      try {
        const last = queue.state();
        if (w.ZentralMediaPlayer?.current !== lease || !lease.browser.isConnected ||
            !last || last.session !== first.session || last.index !== first.index) {
          report('SKIP: queue or player changed during sample'); return;
        }
        const clock = Number.isFinite(first.time) && Number.isFinite(last.time)
          ? (last.time > first.time + 0.25 ? 'advancing' : 'not-advancing') : 'unknown';
        const autoplay = ['playing', 'paused-at-start', 'no-media'].includes(last.autoplay?.result)
          ? last.autoplay.result : 'unknown';
        const kind = ['poster', 'ok', 'live', 'ad', 'paused-at-start', 'stalled', 'failed:no-media',
          'failed:unreachable', 'failed:unavailable', 'failed:private', 'failed:embedding-disabled',
          'failed:region', 'failed:age', 'failed:live-expired'].includes(last.entryState?.kind)
          ? last.entryState.kind : 'unknown';
        report('clock=' + clock + ' playing=' + (last.playing === true ? 'yes' : 'no') +
          ' paused=' + (typeof last.paused === 'boolean' ? (last.paused ? 'yes' : 'no') : 'unknown') +
          ' autoplay=' + autoplay + ' entry=' + kind + '; owner observation required');
      } catch (_) { report('SKIP: queue state unavailable during sample'); }
      finally { if (w.__zentralTwitchProbeRunning === token) delete w.__zentralTwitchProbeRunning; }
    }, 5000);
    console.log('VQ-1.19 Twitch probe: sampling for five seconds');
  } catch (_) {
    if (w.__zentralTwitchProbeRunning === token) delete w.__zentralTwitchProbeRunning;
    report('SKIP: sample could not be scheduled');
  }
})()
