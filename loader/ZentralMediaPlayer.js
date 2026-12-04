// Window-scoped owner of the single managed remote player. Hosts own their posters/controls,
// never navigation or the browser lifetime. Loading both standalone bundles shares this slot.
(() => {
  if (window.ZentralMediaPlayer) return;
  let current = null, observer = null;
  const listeners = new Set();
  // Keep timestamps, not paused players. Session-only (including private windows), bounded LRU.
  const positions = new Map();
  let detachProgress = null;
  const progressMessage = 'Zentral:ManagedVideoProgress';
  function trackProgress({ browser, src }) {
    const mm = browser.messageManager;
    if (!mm?.loadFrameScript || !mm.addMessageListener || src.includes('?channel=')) return;
    const receive = ({ data }) => {
      if (current?.browser !== browser || !Number.isFinite(data?.seconds) || data.seconds < 0) return;
      positions.delete(src);
      if (!data.ended && data.seconds > 0) positions.set(src, Math.floor(data.seconds));
      if (positions.size > 256) positions.delete(positions.keys().next().value);
    };
    mm.addMessageListener(progressMessage, receive);
    detachProgress = () => mm.removeMessageListener(progressMessage, receive);
    // Listen in this player's document only. No timer, no tab inspection. One small IPC
    // checkpoint per second of playback; seeks, pause and completion flush immediately.
    function frame() {
      let last = -1, played = false;
      const report = event => {
        const v = event.target;
        if (!event.isTrusted || v?.localName !== 'video' || v.ownerDocument !== content.document ||
            v.closest('.ad-showing, .ad-interrupting') || !Number.isFinite(v.duration)) return;
        if (event.type === 'playing') { played = true; return; }
        if (!played && event.type !== 'seeked') return;
        const seconds = v.currentTime;
        if (!Number.isFinite(seconds) || (event.type === 'timeupdate' && Math.floor(seconds) === last)) return;
        last = Math.floor(seconds);
        sendAsyncMessage('Zentral:ManagedVideoProgress', { seconds, ended: v.ended });
      };
      for (const type of ['playing','timeupdate','pause','seeked','ended']) addEventListener(type, report, true);
    }
    mm.loadFrameScript('data:application/javascript,' + encodeURIComponent('(' + frame.toString() + ')()'), true);
  }
  function resumeURL(src, start) {
    if (src.includes("?channel=") || start === null) return src;
    const seconds = Number.isFinite(start) ? Math.max(0, Math.floor(start)) : positions.get(src);
    if (!seconds) return src;
    if (src.startsWith('https://www.youtube-nocookie.com/')) return src + '&start=' + seconds;
    return src + '&time=' + Math.floor(seconds / 3600) + 'h' + Math.floor(seconds / 60) % 60 + 'm' + seconds % 60 + 's';
  }
  function notify() {
    for (const fn of listeners) try { fn(current); } catch (e) { console.warn('[ZentralMediaPlayer]', e); }
  }
  function changed() { if (current) notify(); }
  let observedChain = [];
  function observeHost() {
    observer?.disconnect();
    if (!current || typeof MutationObserver !== 'function') return;
    // Watch just the attachment chain. Atomic moves stay connected; removing an ancestor
    // releases the lease even if the view that owned it forgot its cleanup callback.
    observer ||= new MutationObserver(() => {
      if (!current) return;
      if (!current.browser.isConnected) release(current);
      else if (observedChain.some(([node, parent]) => node.parentNode !== parent)) observeHost();
    });
    observedChain = [];
    for (let n = current.browser; n.parentNode; n = n.parentNode) {
      observedChain.push([n, n.parentNode]); observer.observe(n.parentNode, { childList: true });
    }
  }
  function release(lease) {
    if (!lease || current !== lease) return false;
    current = null;
    try { detachProgress?.(); } catch (_) {}
    detachProgress = null;
    observer?.disconnect(); observedChain = [];
    lease.browser.removeEventListener('DOMAudioPlaybackStarted', changed);
    lease.browser.remove();
    try { lease.onRelease?.(); } catch (error) { console.warn("[ZentralMediaPlayer] release callback failed", error); } finally { notify(); }
    return true;
  }
  function open({ host, owner, src, title, onRelease, startSeconds }, services) {
    if (!/^https:\/\/(?:www\.youtube-nocookie\.com\/embed\/[\w-]{11}\?autoplay=1|player\.twitch\.tv\/\?(?:channel=\w{1,25}|video=v\d{1,20})&parent=player\.twitch\.tv&autoplay=true)$/.test(src)) throw Error('Invalid player URL');
    if (!host || host.isConnected === false) throw Error('Player host disconnected');
    // Notes and the queue may request the very same provider item. Transfer the
    // live browsing context, not its URL, on Gecko versions supporting atomic moves.
    const old = current;
    if (old?.src === src && old.browser.isConnected && host.isConnected &&
        typeof host.moveBefore === 'function' && typeof old.browser.connectedMoveCallback === 'function') {
      let moved = false;
      try { host.moveBefore(old.browser, null); moved = true; } catch (_) { /* checkpoint fallback below */ }
      if (moved) {
        const browser = old.browser;
        const lease = Object.freeze({ browser, owner, src, onRelease });
        current = lease;
        try {
          old.onRelease?.();
          if (current !== lease) throw Error("Player request superseded");
          browser.setAttribute('class', owner === 'notes' ? 'zn-video-frame' : '');
          browser.setAttribute('aria-label', title);
          observeHost(); notify();
          if (current !== lease) throw Error("Player request superseded");
          return lease;
        } catch (e) { release(lease); throw e; }
      }
    }
    release(current);
    // onRelease and subscribers run synchronously. A newer owner may have opened a
    // player in either callback. Never replace its lease without releasing its browser.
    if (current) throw Error('Player request superseded');
    const browser = document.createXULElement('browser');
    const lease = Object.freeze({ browser, owner, src, onRelease });
    current = lease;
    try {
      browser.setAttribute('type','content'); browser.setAttribute('remote','true');
      browser.setAttribute('aria-label',title); browser.setAttribute('nodefaultsrc','true');
      if (owner === 'notes') browser.setAttribute('class','zn-video-frame');
      host.append(browser);
      const options = { triggeringPrincipal: services.scriptSecurityManager.createNullPrincipal({}) };
      if (src.startsWith('https://www.youtube-nocookie.com/')) {
        const info = Cc['@mozilla.org/referrer-info;1'].createInstance(Ci.nsIReferrerInfo);
        info.init(Ci.nsIReferrerInfo.ORIGIN,true,services.io.newURI('https://io.github.bgalazka186.zentral/'));
        options.referrerInfo = info;
      }
      browser.loadURI(services.io.newURI(resumeURL(src, startSeconds)), options);
      trackProgress(lease);
      browser.addEventListener('DOMAudioPlaybackStarted', changed);
      observeHost(); notify();
      if (current !== lease) throw Error("Player request superseded");
      return lease;
    } catch (e) { release(lease); throw e; }
  }
  window.ZentralMediaPlayer = Object.freeze({ open, release, get current() { return current; },
    subscribe(fn) { listeners.add(fn); fn(current); return () => listeners.delete(fn); } });
  window.addEventListener?.('unload', () => { listeners.clear(); release(current); }, { once: true });
})();
