/* Natural queue advance observation. In a disposable queue, start a short
 * video with at least one later item. Leave it alone; do not press Next or seek.
 * Pasting never plays, pauses, seeks, navigates or changes preferences. The
 * existing autoplay-next setting determines whether the queue advances.
 * The test waits at most 15 minutes and then samples the next entry for 10 s;
 * it reports only fixed words and counts, not titles, addresses or media data.
 * A changed index is not proof of natural completion; the owner must confirm it.
 */
(() => {
  const report = text => {
    const line = 'Zentral next observation: ' + text;
    console.log(line);
    try { Cc['@mozilla.org/widget/clipboardhelper;1'].getService(Ci.nsIClipboardHelper).copyString(line); }
    catch (_) { console.log('Clipboard unavailable; copy the report line manually.'); }
  };
  const read = fn => { try { return fn(); } catch (_) { return null; } };
  const yn = x => typeof x === 'boolean' ? (x ? 'yes' : 'no') : 'unknown';
  const w = read(() => Services.wm.getMostRecentWindow('navigator:browser'));
  if (!w?.gBrowser || !w.document || typeof w.performance?.now !== 'function') { report('SKIP=window-unavailable'); return; }
  if (w.__zentralNextObserve) { report('SKIP=already-running'); return; }
  const queue = read(() => w.ZentralVideoPreview?.watchQueue), initial = read(() => queue?.state?.());
  const initialLease = read(() => w.ZentralMediaPlayer?.current);
  if (initialLease?.owner !== 'queue' || initialLease.browser?.isConnected !== true || initial?.playing !== true || initial?.paused !== false || !Number.isFinite(initial.session) ||
      !Number.isInteger(initial.index) || !Number.isInteger(initial.length) || initial.length <= initial.index + 1) {
    report('SKIP=need-playing-queue-with-next-item'); return;
  }
  const token = {}, started = w.performance.now();
  let timer = null, panel = null, done = false, changedAt = null, next = null, nextLease = null, nextGlobal = null, nextIdentityValid = true, lastProgress = started;
  const cleanup = () => {
    if (timer !== null) { w.clearTimeout(timer); timer = null; }
    try { panel?.remove(); } catch (_) {}
    try { w.removeEventListener('unload', onUnload); } catch (_) {}
    if (w.__zentralNextObserve === token) delete w.__zentralNextObserve;
  };
  const finish = (result, current) => {
    if (done) return; done = true; cleanup();
    const lease = read(() => w.ZentralMediaPlayer?.current);
    const stable = !!next && nextIdentityValid && current?.playing === true && current?.poster !== true && current?.session === initial.session && current?.index === next.index &&
      nextLease && lease === nextLease && nextLease.browser?.isConnected === true &&
      read(() => nextLease.browser.browsingContext?.currentWindowGlobal) === nextGlobal;
    const clock = stable && Number.isFinite(next.time) && Number.isFinite(current?.time)
      ? (current.time > next.time + 0.25 ? 'advancing' : 'not-advancing') : 'unknown';
    const kind = current?.poster === true ? 'poster' : stable && current?.playing === true ? 'playing' : 'unknown';
    report('result=' + result + ' next=' + kind + ' clock=' + clock + ' paused=' + (stable ? yn(current?.paused) : 'unknown') +
      ' muted=' + (stable ? yn(current?.muted) : 'unknown') + '; owner-confirm-natural-end-picture-and-sound; index-change-not-proof-of-cause');
  };
  const onUnload = () => finish('window-closed', null);
  const tick = () => {
    timer = null; if (done) return;
    const now = w.performance.now(), current = read(() => queue?.state?.());
    if (!current || current.session !== initial.session) { finish('queue-changed', null); return; }
    if (!Number.isFinite(now) || now < started || now - started >= 900000) { finish('timeout', current); return; }
    if (!next && current.index !== initial.index) {
      if (!Number.isInteger(current.index)) { finish('queue-changed', null); return; }
      next = { index:current.index, time:current.time }; changedAt = now;
      nextLease = read(() => w.ZentralMediaPlayer?.current);
      if (nextLease?.owner !== 'queue' || nextLease.browser?.isConnected !== true) nextLease = null;
      nextGlobal = read(() => nextLease?.browser?.browsingContext?.currentWindowGlobal);
      if (!nextGlobal) nextLease = null;
      console.log('Zentral next observation: index changed; observing next item for 10 seconds.');
    }
    if (next && current.index !== next.index) { finish('queue-changed-again', null); return; }
    if (next && (!nextLease || read(() => w.ZentralMediaPlayer?.current === nextLease && nextLease.browser?.isConnected === true && nextLease.browser.browsingContext?.currentWindowGlobal === nextGlobal) !== true)) nextIdentityValid = false;
    if (next && now - changedAt >= 10000) { finish('observed', current); return; }
    if (now - lastProgress >= 30000) {
      lastProgress = now;
      console.log('Zentral next observation: waiting; timeout-in-about-' + Math.max(0,Math.ceil((900000-(now-started))/1000)) + '-seconds-remaining.');
    }
    try { timer = w.setTimeout(tick, 2000); } catch (_) { finish('timer-unavailable', null); }
  };
  try {
    const doc = w.document, ns = 'http://www.w3.org/1999/xhtml';
    panel = doc.createElementNS(ns, 'div');
    Object.assign(panel.style, {position:'fixed',top:'16px',right:'16px',zIndex:'2147483647',background:'#222',color:'#fff',padding:'10px',border:'2px solid #fff',font:'14px sans-serif'});
    panel.textContent = 'Observing natural queue advance; no controls are pressed. ';
    const cancel = doc.createElementNS(ns, 'button'); cancel.textContent = 'Cancel'; panel.appendChild(cancel);
    cancel.addEventListener('click', () => finish('cancelled', null));
    w.__zentralNextObserve = token; w.addEventListener('unload', onUnload); doc.documentElement.appendChild(panel);
    timer = w.setTimeout(tick, 2000);
    console.log('Zentral next observation: waiting for the current video to end; do not press Next or seek.');
  } catch (_) { cleanup(); report('SKIP=setup-unavailable'); }
})()
