// Window-scoped owner of the single managed remote player. Hosts own their posters/controls,
// never navigation or the browser lifetime. Loading both standalone bundles shares this slot.
(() => {
  if (window.ZentralMediaPlayer) return;
  let current = null, observer = null;
  const listeners = new Set();
  function notify() {
    for (const fn of listeners) try { fn(current); } catch (e) { console.warn('[ZentralMediaPlayer]', e); }
  }
  function changed() { if (current) notify(); }
  function observeHost() {
    observer?.disconnect();
    if (!current || typeof MutationObserver !== 'function') return;
    // Watch just the attachment chain. Atomic moves stay connected; removing an ancestor
    // releases the lease even if the view that owned it forgot its cleanup callback.
    observer ||= new MutationObserver(() => {
      if (!current) return;
      if (!current.browser.isConnected) release(current);
      else observeHost();
    });
    for (let p = current.browser.parentNode; p; p = p.parentNode) observer.observe(p, { childList: true });
  }
  function release(lease) {
    if (!lease || current !== lease) return false;
    current = null;
    observer?.disconnect();
    lease.browser.removeEventListener('DOMAudioPlaybackStarted', changed);
    lease.browser.remove();
    try { lease.onRelease?.(); } finally { notify(); }
    return true;
  }
  function open({ host, owner, src, title, onRelease }, services) {
    if (!/^https:\/\/(?:www\.youtube-nocookie\.com\/embed\/[\w-]{11}\?autoplay=1|player\.twitch\.tv\/\?(?:channel=\w{1,25}|video=v\d{1,20})&parent=player\.twitch\.tv&autoplay=true)$/.test(src)) throw Error('Invalid player URL');
    release(current);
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
      browser.loadURI(services.io.newURI(src),options);
      browser.addEventListener('DOMAudioPlaybackStarted', changed);
      observeHost(); notify(); return lease;
    } catch (e) { release(lease); throw e; }
  }
  window.ZentralMediaPlayer = Object.freeze({ open, release, get current() { return current; },
    subscribe(fn) { listeners.add(fn); fn(current); return () => listeners.delete(fn); } });
  window.addEventListener?.('unload', () => { listeners.clear(); release(current); }, { once: true });
})();
