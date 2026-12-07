// Window-scoped owner of the single managed remote player. Hosts own their posters/controls,
// never navigation or the browser lifetime. Loading both standalone bundles shares this slot.
(() => {
  if (window.ZentralMediaPlayer) return;
  let current = null, observer = null;
  const listeners = new Set();
  // Keep timestamps, not paused players. Session-only (including private windows), bounded LRU.
  const positions = new Map();
  // Checkpoints come from the host that owns the clock (the queue's State poll). The
  // frame-script listener that used to fill this map does not exist on current Gecko, so
  // positions were never written and every resume started at 0.
  //
  // VQ-1.8: keyed by the VIDEO, not by the URL that happened to carry it. `src` contains the player surface
  // (`controls=0|1`, `disablekb=1`), so the clean picture and the provider UI were two keys for one video and
  // switching surface (⚙) started from 0. A live channel has no position at all.
  //
  // VQ-1.27: AND A LIVE STREAM HAS NO POSITION, WHICHEVER PROVIDER IT CAME FROM. A Twitch channel already managed that
  // (`?channel=` has no key). A YouTube live does not: `/live/<id>` embeds as `embed/<id>` with a perfectly good video
  // id, so it was remembered like any recording and the next open sought to a `start=` that is minutes behind the
  // stream — or, worse, past a shorter stream's end. A video id cannot say whether it is live, so the LEASE is marked
  // instead (`markLive`), from the one place that knows: the card's clock poll, reading the actor's `live` flag.
  function resumeKey(src, live) {
    if (typeof src !== 'string') return '';
    if (live === true) return '';
    const yt = /^https:\/\/www\.youtube-nocookie\.com\/embed\/([\w-]{11})(?:[?#]|$)/.exec(src);
    if (yt) return 'yt:' + yt[1];
    if (!src.startsWith('https://player.twitch.tv/')) return '';
    const vod = /[?&]video=v(\d{1,20})(?:&|$)/.exec(src);
    if (vod) return 'tw:v:' + vod[1];
    // A live channel's clock means nothing for the next visit, so it is not a resume key at all.
    return '';
  }
  // VQ-1.10: a video stopped in its last 10 s, or past 95 %, is FINISHED. Storing that as a resume point makes the next
  // open start a few seconds before the end, end at once and auto-advance — which reads as a broken queue.
  function looksFinished(seconds, duration) {
    const d = Number(duration);
    if (!Number.isFinite(d) || d <= 0) return false;
    return seconds >= d - 10 || seconds >= d * 0.95;
  }
  // VQ-1.9: `openedAt` is when a start position was REQUESTED. The first clock reads after that can still report 0
  // because the seek has not landed, and deleting the point in that window lost it for good.
  const START_GRACE_MS = 5000;
  const openedAt = new WeakMap();
  // VQ-1.27: leases the card has seen playing live. A WeakSet, so a released lease takes its mark with it, and a lease
  // that is opened again (a new video in the same player) starts unmarked -- the mark describes THIS playback.
  const liveLeases = new WeakSet();
  function markLive(lease, live = true) {
    if (!lease) return false;
    if (live) liveLeases.add(lease); else liveLeases.delete(lease);
    // The clock of a live item is not a resume point for the recording either: if an earlier read stored one before the
    // card had learned the item was live, the mark retires it now rather than leaving it to be resumed from.
    if (live) { try { positions.delete(resumeKey(lease.src)); } catch (_) {} }
    return true;
  }
  function checkpoint(lease, seconds, ended, duration) {
    if (!lease || current !== lease) return false;
    const key = resumeKey(lease.src, liveLeases.has(lease));
    if (!key) return false;
    if (!Number.isFinite(seconds) || seconds < 0) return false;
    // A 0 right after a resumed open is the clock lagging the seek, not the owner rewinding. Ignore it.
    if (seconds === 0 && !ended) {
      const requested = openedAt.get(lease);
      if (Number.isFinite(requested) && Date.now() - requested < START_GRACE_MS) return false;
    }
    positions.delete(key);
    if (!ended && seconds > 0 && !looksFinished(seconds, duration)) positions.set(key, Math.floor(seconds));
    if (positions.size > 256) positions.delete(positions.keys().next().value);
    return true;
  }
  function resumeSeconds(src) { return positions.get(resumeKey(src)) || 0; }
  function resumeURL(src, start) {
    const key = resumeKey(src);
    if (!key || start === null) return src;
    // VQ-2.3: a saved point wins over a link's `t=` — one is where the owner stopped, the other is a suggestion — and
    // `start` is the fallback only when nothing is stored.
    const stored = positions.get(key);
    const seconds = Number.isFinite(stored) && stored > 0 ? stored
      : Number.isFinite(start) ? Math.max(0, Math.floor(start)) : 0;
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
  function watchFailed(label, error) { console.warn("[ZentralMediaPlayer] " + label, error); }
  function release(lease) {
    if (!lease || current !== lease) return false;
    current = null;
    observer?.disconnect(); observedChain = [];
    lease.browser.removeEventListener('DOMAudioPlaybackStarted', changed);
    lease.browser.remove();
    try { lease.onRelease?.(); } catch (error) { console.warn("[ZentralMediaPlayer] release callback failed", error); } finally { notify(); }
    return true;
  }
  // Allow-list, not a pattern that has to be rewritten whenever our own surface changes:
  // exact origin + path, a known key set, no duplicate keys, exact values. No `URL` global is
  // involved, so the same check runs in the window and in a bare test sandbox.
  const PLAYER_KEYS = {
    'https://www.youtube-nocookie.com/embed/': {
      autoplay: /^1$/, controls: /^[01]$/, modestbranding: /^[01]$/, rel: /^[01]$/,
      disablekb: /^[01]$/, playsinline: /^[01]$/, iv_load_policy: /^[13]$/, start: /^\d{1,7}$/,
      cc_load_policy: /^1$/, hl: /^[a-z]{2}(?:-[A-Z]{2})?$/,
    },
    'https://player.twitch.tv/': {
      autoplay: /^true$/, parent: /^player\.twitch\.tv$/, channel: /^[\w-]{1,25}$/,
      video: /^v\d{1,20}$/, time: /^(?:\d+[hms]){1,3}$/,
    },
    // VQ-2.6: a Twitch CLIP is embedded from a different host than a channel or a VOD, so it gets its own prefix
    // rather than a relaxed rule on the other one. Exact host, empty path (the query is the whole request), and a slug
    // of 1-100 word characters — no dots, no slashes, so a traversal cannot be spelled.
    'https://clips.twitch.tv/': {
      autoplay: /^true$/, parent: /^player\.twitch\.tv$/, clip: /^[\w-]{1,100}$/,
    },
  };
  function playerURLAllowed(src) {
    if (typeof src !== 'string' || src.length > 512) return false;
    for (const [prefix, allowed] of Object.entries(PLAYER_KEYS)) {
      if (!src.startsWith(prefix)) continue;
      const rest = src.slice(prefix.length);
      const mark = rest.indexOf('?');
      if (mark < 0) return false;
      const path = rest.slice(0, mark), query = rest.slice(mark + 1);
      // VQ-1.1: the second gate. `videoseries` and `live_stream` are 11 characters and are YouTube player
      // modes, not videos: a player built from one loads an error page. (VQ-9 reopens `videoseries` behind a
      // pref, and must extend this line deliberately rather than by relaxing the id shape.)
      const YOUTUBE_PLAYER_MODES = /^(?:videoseries|live_stream)$/i;
      if (prefix === 'https://www.youtube-nocookie.com/embed/'
        ? !/^[\w-]{11}$/.test(path) || YOUTUBE_PLAYER_MODES.test(path)
        : path !== '') return false;
      const seen = new Set();
      for (const pair of query.split('&')) {
        const eq = pair.indexOf('=');
        if (eq < 1) return false;
        const key = pair.slice(0, eq), value = pair.slice(eq + 1);
        // An unknown key, a repeated key or a value outside the provider's own grammar fails.
        if (!Object.hasOwn(allowed, key) || seen.has(key) || !allowed[key].test(value)) return false;
        seen.add(key);
      }
      if (prefix === 'https://www.youtube-nocookie.com/embed/') return seen.has('autoplay');
      if (prefix === 'https://clips.twitch.tv/') return seen.has('autoplay') && seen.has('parent') && seen.has('clip');
      const channel = seen.has('channel'), vod = seen.has('video');
      return seen.has('autoplay') && seen.has('parent') && channel !== vod;
    }
    return false;
  }
  // VQ-1.18: the embed's referrer. It was a constant written into the path, which meant every load announced a made-up
  // origin to the provider and nothing could change it without editing code. It is a pref now (default = the value that
  // works today), read through the player's own `services`, so an embed refusal can be answered by changing one setting
  // instead of a file. The shape is checked because this string goes straight into `nsIReferrerInfo`: anything that is
  // not an https origin falls back to the default, and a provider that never got a referrer (Twitch) still gets none.
  const QUEUE_REFERRER_PREF = 'zen.workspace.zentral.video_preview.queue_referrer';
  const QUEUE_REFERRER_DEFAULT = 'https://io.github.bgalazka186.zentral/';
  function queueReferrer(services) {
    let value = QUEUE_REFERRER_DEFAULT;
    try {
      const read = services?.prefs?.getStringPref?.(QUEUE_REFERRER_PREF, QUEUE_REFERRER_DEFAULT);
      if (typeof read === 'string' && /^https:\/\/[^\s"'<>]+$/i.test(read.trim())) value = read.trim();
    } catch (_) {}
    return value;
  }
  // OW-158: THE BROWSER MAY BE MOVED, AND A DEAD ONE MAY NOT BE REUSED.
  //
  // Two separate facts, one function each, because the components that need them are different:
  //   * `preserveAcrossMoves(browser)` is called by a HOST (the queue's card does it before it reparents a subtree) and
  //     gives the <browser> the `connectedMoveCallback` the atomic branch below has always required. Without it that
  //     branch is dead code, and every reparent of a live player is an ordinary insertion -- which destroys the browsing
  //     context. That is the owner's "the big-picture embed cannot play": the card was adopted, the picture died.
  //   * `hasLiveDocument(lease)` answers "can this lease still show anything". `isConnected` only says the NODE is in the
  //     tree; a node whose content was destroyed keeps its place and shows white. Reusing such a lease is how a closed
  //     player comes back as a corpse.
  //
  // The callback itself does nothing: Gecko calls it to tell a stateful element it is about to be moved, so that it can
  // keep its state instead of being recreated. A <browser> with a no-op callback is moved atomically; a <browser> without
  // one is refused by `moveBefore()`.
  function preserveAcrossMoves(browser) {
    if (!browser || typeof browser !== 'object') return false;
    try {
      if (typeof browser.connectedMoveCallback !== 'function') browser.connectedMoveCallback = function () {};
      return typeof browser.connectedMoveCallback === 'function';
    } catch (error) { watchFailed('preserveAcrossMoves: prepare browser', error); return false; }
  }
  // A lease is live when its node is in the tree AND still has a browsing context with a document. Older Gecko versions
  // expose only the second half; either answer is trusted, because both are facts about the same thing.
  function hasLiveDocument(lease) {
    const browser = lease?.browser;
    if (!browser || browser.isConnected === false) return false;
    let context = null;
    try { context = browser.browsingContext || null; } catch (_) { context = null; }
    if (context && context.isClosed === true) return false;
    if (context && 'currentWindowGlobal' in context && !context.currentWindowGlobal) return false;
    // A node the harness created and never loaded is "connected but empty"; the player never creates a browser it does
    // not then load, so this can only be the destroyed case.
    if ('isDestroyed' in browser && browser.isDestroyed) return false;
    // THE ONE FACT THAT MATTERS, when the platform offers it: a remote <browser> whose content was destroyed still has a
    // browsingContext object, but its `currentWindowGlobal` is null until something loads. Absence of the property is not
    // evidence either way on older Gecko, so the verdict stays "live" there -- `open()` will find out the moment it opens.
    try {
      const context = browser.browsingContext;
      if (context && !('currentWindowGlobal' in context)) {
        // No inspector available: fall back to the document element the node reports, if any.
        const doc = browser.contentDocument;
        if (doc === null && 'contentDocument' in browser && !browser.__zvpLoaded) return false;
      }
    } catch (_) {}
    return true;
  }
  function open({ host, owner, src, title, onRelease, startSeconds }, services) {
    if (!playerURLAllowed(src)) throw Error('Invalid player URL');
    if (!host || host.isConnected === false) throw Error('Player host disconnected');
    // Notes and the queue may request the very same provider item. Transfer the
    // live browsing context, not its URL, on Gecko versions supporting atomic moves.
    // OW-158: the point of this branch is to keep a LIVE browsing context. A lease whose document is gone is not one, so
    // it is released and rebuilt instead of being handed back. (A different `src` already took the create path; this is
    // the same-entry case: close big picture, press play again.)
    const old = current;
    if (old && !hasLiveDocument(old)) release(old);
    if (old?.src === src && hasLiveDocument(old) && host.isConnected &&
        typeof host.moveBefore === 'function' && typeof old.browser.connectedMoveCallback === 'function') {
      let moved = false;
      try { host.moveBefore(old.browser, null); moved = true; } catch (error) { watchFailed('open: atomic move failed; rebuilding', error); }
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
        info.init(Ci.nsIReferrerInfo.ORIGIN,true,services.io.newURI(queueReferrer(services)));
        options.referrerInfo = info;
      }
      const url = resumeURL(src, startSeconds);
      // VQ-1.9: remember when a start position was ASKED for, so a 0 clock read in the next few seconds is not taken
      // as "the owner rewound to the beginning".
      if (Number.isFinite(startSeconds) || positions.has(resumeKey(src))) openedAt.set(lease, Date.now());
      browser.loadURI(services.io.newURI(url), options);
      browser.addEventListener('DOMAudioPlaybackStarted', changed);
      observeHost(); notify();
      if (current !== lease) throw Error("Player request superseded");
      return lease;
    } catch (e) { release(lease); throw e; }
  }
  window.ZentralMediaPlayer = Object.freeze({ open, release, get current() { return current; },
    // OW-158: the two questions a host has to ask before it moves or reuses a player.
    preserveAcrossMoves,
    hasLiveDocument,
    // The host that owns the embed's clock reports it here; resumeURL uses it on reopen.
    checkpoint,
    // VQ-1.27: the host says "this one is live". Nothing else needs to know: the key and the checkpoint both consult it.
    markLive,
    isLive: (lease) => !!lease && liveLeases.has(lease),
    resumeSeconds,
    resumeKey,
    subscribe(fn) { listeners.add(fn); fn(current); return () => listeners.delete(fn); } });
  window.addEventListener?.('unload', () => { listeners.clear(); release(current); }, { once: true });
})();
