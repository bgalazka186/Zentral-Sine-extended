/* VQ-3.3 — active, opt-in test. Use only with a disposable paused YouTube
 * queue player in normal (not Big/fullscreen) view; close other audio in its
 * embed. Pasting shows a temporary panel
 * and does NOT start anything. Pressing its Start button calls Gecko's
 * notifyStartDelayedAutoplayMedia on that queue browser: this may start delayed
 * media in that browsing context, including sound. It does not change site
 * permissions, mute settings, or the queue, but it DOES affect playback.
 * Cancel or wait 60 seconds to leave playback untouched. After Start the copied
 * report contains bounded states only; share it and whether audio was heard, not
 * titles, URLs, screenshots or other console text. One browser/one entry only.
 */
(() => {
  const report = text => {
    const line = 'VQ-3 delayed autoplay probe: ' + text;
    console.log(line);
    try { Cc['@mozilla.org/widget/clipboardhelper;1'].getService(Ci.nsIClipboardHelper).copyString(line); }
    catch (_) { console.log('Clipboard unavailable; copy this report line manually.'); }
  };
  let w, lease, queue, browser, context, global, before;
  try {
    w = Services.wm.getMostRecentWindow('navigator:browser');
    if (!w?.gBrowser) { report('SKIP: browser window unavailable'); return; }
    if (w.__zentralDelayedAutoplayProbe) { report('SKIP: probe already installed'); return; }
    lease = w.ZentralMediaPlayer?.current; browser = lease?.browser;
    queue = w.ZentralVideoPreview?.watchQueue;
    context = browser?.browsingContext; global = context?.currentWindowGlobal;
    if (lease?.owner !== 'queue' || !browser?.isConnected ||
        browser.currentURI?.host !== 'www.youtube-nocookie.com' ||
        !global || typeof context?.notifyStartDelayedAutoplayMedia !== 'function' || typeof queue?.state !== 'function') {
      report('SKIP: no suitable YouTube queue player'); return;
    }
    before = queue.state();
    if (!before || before.playing !== true || before.paused !== true ||
        typeof before.muted !== 'boolean' || !Number.isFinite(before.session) || !Number.isInteger(before.index)) {
      report('SKIP: player must be paused with observed audio state'); return;
    }
  } catch (_) { report('SKIP: player facts unavailable'); return; }
  const token = {}; w.__zentralDelayedAutoplayProbe = token;
  let panel = null, timer = null, started = false;
  const cleanup = () => {
    if (timer !== null) { w.clearTimeout(timer); timer = null; }
    try { panel?.remove(); } catch (_) { /* UI cleanup is best effort */ }
    if (w.__zentralDelayedAutoplayProbe === token) delete w.__zentralDelayedAutoplayProbe;
  };
  const same = state => w.ZentralMediaPlayer?.current === lease && browser.isConnected &&
    browser.browsingContext === context && context.currentWindowGlobal === global &&
    state?.session === before.session && state?.index === before.index;
  const yesno = value => typeof value === 'boolean' ? (value ? 'yes' : 'no') : 'unknown';
  const level = value => Number.isFinite(value) ? (value > 0 ? 'positive' : 'zero') : 'unknown';
  try {
    const doc = w.document, ns = 'http://www.w3.org/1999/xhtml';
    panel = doc.createElementNS(ns, 'div');
    Object.assign(panel.style, { position:'fixed', top:'16px', right:'16px', zIndex:'2147483647',
      background:'#222', color:'#fff', padding:'12px', border:'2px solid #fff', font:'14px sans-serif' });
    panel.textContent = 'Test delayed media: may start sound in the queue player. ';
    const start = doc.createElementNS(ns, 'button'), cancel = doc.createElementNS(ns, 'button');
    start.textContent = 'Start delayed media'; cancel.textContent = 'Cancel';
    panel.appendChild(start); panel.appendChild(cancel);
    cancel.addEventListener('click', () => { cleanup(); report('cancelled; no playback requested'); });
    start.addEventListener('click', event => {
      if (w.__zentralDelayedAutoplayProbe !== token || started) return;
      if (event?.isTrusted !== true) { report('SKIP: trusted click required'); return; }
      try {
        const now = queue.state();
        if (!same(now) || now.paused !== true || now.playing !== true || now.muted !== before.muted) {
          cleanup(); report('SKIP: player changed before start'); return;
        }
        w.clearTimeout(timer); timer = null; panel.remove(); panel = null;
        started = true; // Even if Gecko throws, the attempted call may have started media.
        context.notifyStartDelayedAutoplayMedia();
        timer = w.setTimeout(() => {
          try {
            const after = queue.state();
            if (!same(after)) { report('SKIP: player changed after start'); return; }
            report('before-paused=' + yesno(before.paused) + ' before-muted=' + yesno(before.muted) +
              ' after-paused=' + yesno(after.paused) + ' after-muted=' + yesno(after.muted) +
              ' after-volume=' + level(after.volume) + ' clock=' +
              (Number.isFinite(after.time) && Number.isFinite(before.time) ? (after.time > before.time + 0.25 ? 'advancing' : 'not-advancing') : 'unknown') +
              '; owner must confirm sound; method may start delayed media');
          } catch (_) { report('SKIP: state unavailable after start'); }
          finally { cleanup(); }
        }, 5000);
      } catch (_) {
        cleanup();
        report(started ? 'SKIP: delayed autoplay unavailable; activation attempted, check playback' : 'SKIP: player facts unavailable');
      }
    });
    doc.documentElement.appendChild(panel);
    timer = w.setTimeout(() => { cleanup(); report('expired; no playback requested'); }, 60000);
    report('ready; choose Start delayed media or Cancel');
  } catch (_) { cleanup(); report('SKIP: test panel unavailable'); }
})()
