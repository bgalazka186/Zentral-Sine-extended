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
    // Both embed hosts name the same video, so a video keeps its resume position whichever host the owner chose.
    const yt = /^https:\/\/www\.(?:youtube-nocookie|youtube)\.com\/embed\/([\w-]{11})(?:[?#]|$)/.exec(src);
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
    if (live) { try { positions.delete(resumeKey((typeof retargeted !== 'undefined' && retargeted.get(lease)) || lease.src)); } catch (_) {} }
    return true;
  }
  function checkpoint(lease, seconds, ended, duration) {
    if (!lease || current !== lease) return false;
    const key = resumeKey((typeof retargeted !== 'undefined' && retargeted.get(lease)) || lease.src, liveLeases.has(lease));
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
    if (/^https:\/\/www\.(?:youtube-nocookie|youtube)\.com\/embed\//.test(src)) return src + '&start=' + seconds;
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
  // THE HOST TAB (U02/U05). The queue's YouTube embed can live in a REAL, hidden tab instead of a bare chrome <browser>: add-ons
  // (uBlock Origin, SponsorBlock) only work for a page that has a tab id, and a bare <browser> has none. The tab comes from the
  // bridge in extension/panels/browsers (`window.ZentralAddonHosts`, the same collapsed "Zentral Add-on Hosts" folder web panels
  // use). Everything here is fallback-first: no bridge, the setting off, a bridge that returns nothing or throws -- the player
  // is the bare browser it always was. Measured with the owner's profile: the same embed with the same URL and referrer, in a
  // tab, got SponsorBlock's script, its lookup, and the skip; as a bare browser it got none of it.
  //
  // Lifetime: ONE host tab, created on the first open, REUSED by every later open (a new video is a navigation of the same
  // browser, not a new tab), and parked when the player is released: the page is replaced by about:blank (the media stops) and
  // the browser goes back into its tab. If nothing opens a player again within HOST_IDLE_MS the tab is closed, so an idle queue
  // costs one timer for a minute and then nothing.
  const VIDEO_HOST_ID = 'zentral-video-embed';
  const VIDEO_HOST_PREF = 'zen.workspace.zentral.video_preview.queue_tab_host';
  const HOST_IDLE_MS = 60000;
  let hostIdleTimer = null;
  // N03: WHAT THE HOST TAB IS DOING, and when the player is not hosted, WHY. SponsorBlock silently stops working when the player falls
  // back to a bare browser, and nothing said so. States: none (no queue YouTube player yet), hosted, releasing (released, park pending),
  // parked, closed, bare (the player used a bare browser). `reason` names the last decision that was not "hosted". Written only where
  // the decisions already happen: no timers, no reads, nothing per frame.
  const hostState = { state: 'none', reason: null, setting: null };
  function noteHost(state, reason = null) { hostState.state = state; hostState.reason = reason; }
  function hostStatus() {
    return { state: hostState.state, reason: hostState.reason, setting: hostState.setting, bridge: !!window.ZentralAddonHosts, idleTimer: hostIdleTimer !== null };
  }
  function cancelHostTeardown() { if (hostIdleTimer !== null) { try { window.clearTimeout(hostIdleTimer); } catch (_) {} hostIdleTimer = null; } }
  function scheduleHostTeardown() {
    cancelHostTeardown();
    try {
      hostIdleTimer = window.setTimeout(() => {
        hostIdleTimer = null;
        if (current?.hosted) return;                       // a hosted player is playing again: the tab is in use
        try { window.ZentralAddonHosts?.release?.(VIDEO_HOST_ID); noteHost('closed', 'idle'); } catch (error) { watchFailed('idle: closing the host tab', error); }
      }, HOST_IDLE_MS);
    } catch (_) { hostIdleTimer = null; }
  }
  // Which players get a host tab: the QUEUE's YouTube embed, when the setting allows (default on) and a bridge exists.
  function tabHostFor(owner, src, services) {
    if (owner !== 'queue' || typeof src !== 'string') return null;
    if (!(src.startsWith('https://www.youtube-nocookie.com/embed/') || src.startsWith('https://www.youtube.com/embed/'))) return null;
    let allowed = true;
    try { allowed = services?.prefs?.getBoolPref?.(VIDEO_HOST_PREF, true) !== false; } catch (_) { allowed = true; }
    hostState.setting = allowed;
    if (!allowed) { noteHost('bare', 'setting-off'); return null; }
    const api = window.ZentralAddonHosts;
    if (!(api && typeof api.acquire === 'function')) { noteHost('bare', 'no-bridge'); return null; }
    return api;
  }
  // A tab's browser is a BACKGROUND browser until something says otherwise: its tab is not selected, so Gecko keeps its document
  // inactive (nothing painted, `document.hidden`, throttled timers, a player that may pause itself), and Zen's tab switcher may
  // deactivate it again. The bare browser the queue used before had no tab and was simply always active. The bridge's panels set
  // these same three properties for the same reason (syncAppPanelBrowserActivity), so a lent video browser gets them too:
  // on while it plays in the card, off while it is parked. Each write is guarded and compare-first; a browser that lacks one of
  // them (an older Gecko) just skips it.
  // Switching on goes outside in (the switcher's protection, the document, then the layers); off goes the opposite way.
  // A host tab navigates once per video. Without a flag every navigation adds a session-history entry (serialised by session store
  // for as long as the tab lives, and a candidate for keeping the old page alive for back/forward). The flag REPLACES the entry, so
  // the host tab's history stays at one. A Gecko without the constant simply omits it.
  function hostLoadFlags() {
    const flag = typeof Ci !== 'undefined' ? Ci.nsIWebNavigation?.LOAD_FLAGS_REPLACE_HISTORY : undefined;
    return typeof flag === 'number' ? { loadFlags: flag } : {};
  }
  function setHostedActivity(browser, active) {
    const zen = () => { try { if (browser.zenModeActive !== active) browser.zenModeActive = active; } catch (_) {} };
    const shell = () => { try { if (browser.docShellIsActive !== active) browser.docShellIsActive = active; } catch (_) {} };
    const layers = () => { try { if (browser.isRemoteBrowser && browser.renderLayers !== active) browser.renderLayers = active; } catch (_) {} };
    for (const step of active ? [zen, shell, layers] : [layers, shell, zen]) step();
  }
  // A tab's browser gets a NEW frame loader whenever a navigation changes its process (about:blank -> youtube-nocookie.com is one:
  // the host tab's browser is allowed to change remoteness, which the bare browser never was). The activity set on the old one does
  // not carry over to the new remote tab: `renderLayers` in particular starts off for a browser whose tab is not selected, and the
  // page then plays with sound and a black picture. So while a browser is lent it re-applies its activity every time a frame loader
  // is created. One listener per lent browser, removed when it is parked or released; it does nothing for a bare browser.
  let hostedFrameWatch = null;                        // { browser, handler }
  function watchHostedFrameLoader(browser) {
    if (hostedFrameWatch?.browser === browser) return;
    unwatchHostedFrameLoader();
    const handler = () => { if (current?.browser === browser) setHostedActivity(browser, true); };
    try { browser.addEventListener('XULFrameLoaderCreated', handler); hostedFrameWatch = { browser, handler }; } catch (_) { hostedFrameWatch = null; }
  }
  function unwatchHostedFrameLoader() {
    if (!hostedFrameWatch) return;
    try { hostedFrameWatch.browser.removeEventListener('XULFrameLoaderCreated', hostedFrameWatch.handler); } catch (_) {}
    hostedFrameWatch = null;
  }
  // Stop the page, then put the browser back in its tab. If either step fails the host is closed instead, so a half-parked
  // browser is never left behind: nothing here ever calls `.remove()` on a tab's own browser.
  function parkHostedBrowser(lease) {
    const api = window.ZentralAddonHosts;
    let parked = false;
    unwatchHostedFrameLoader();                         // first: the blank navigation below may itself create a frame loader
    try {
      lease.browser.loadURI(Services.io.newURI('about:blank'), { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(), ...hostLoadFlags() });
      setHostedActivity(lease.browser, false);            // a parked about:blank in a background tab must not hold layers
      parked = api?.restore?.(VIDEO_HOST_ID) === true;
    } catch (error) { watchFailed('release: could not park the host browser', error); }
    if (parked) { noteHost('parked'); scheduleHostTeardown(); }
    else { cancelHostTeardown(); try { api?.release?.(VIDEO_HOST_ID); } catch (error) { watchFailed('release: closing the host tab', error); } noteHost('closed', 'park-failed'); }
  }
  // PARKING IS LAZY. Changing video releases the old player and opens the new one in the same breath, and parking in between
  // (a navigation to about:blank, the browser moved back into its tab, then pulled out again, with the progress listener rebound
  // on each move) would be pure waste. So a release only NOTES the browser as pending; the park runs in a microtask, i.e. as soon
  // as the synchronous release-then-open sequence is over. An open that follows in the same sequence ADOPTS the pending browser
  // (one navigation, zero moves); anything else finds it parked a moment later, exactly as if it had been parked at once.
  let pendingPark = null;
  function deferPark(lease) {
    pendingPark = lease; noteHost('releasing');
    Promise.resolve().then(() => { if (pendingPark === lease) { pendingPark = null; parkHostedBrowser(lease); } });
  }
  function release(lease) {
    flush();
    if (!lease || current !== lease) return false;
    current = null;
    observer?.disconnect(); observedChain = [];
    lease.browser.removeEventListener('DOMAudioPlaybackStarted', changed);
    if (lease.hosted) deferPark(lease); else lease.browser.remove();
    try { lease.onRelease?.(); } catch (error) { console.warn("[ZentralMediaPlayer] release callback failed", error); } finally { notify(); }
    return true;
  }
  // Allow-list, not a pattern that has to be rewritten whenever our own surface changes:
  // exact origin + path, a known key set, no duplicate keys, exact values. No `URL` global is
  // involved, so the same check runs in the window and in a bare test sandbox.
  /* @pure:playerURLAllowed */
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
  // The owner can choose which YouTube embed host the queue loads (Settings → Video → YouTube host for the embedded player).
  // A host is a different ORIGIN for the provider, not a different request grammar, so the second host shares the first's key
  // set: same exact keys, same exact values, same video-id path rule below.
  PLAYER_KEYS['https://www.youtube.com/embed/'] = PLAYER_KEYS['https://www.youtube-nocookie.com/embed/'];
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
      const youtubeEmbed = prefix === 'https://www.youtube-nocookie.com/embed/' || prefix === 'https://www.youtube.com/embed/';
      if (youtubeEmbed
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
      if (youtubeEmbed) return seen.has('autoplay');
      if (prefix === 'https://clips.twitch.tv/') return seen.has('autoplay') && seen.has('parent') && seen.has('clip');
      const channel = seen.has('channel'), vod = seen.has('video');
      return seen.has('autoplay') && seen.has('parent') && channel !== vod;
    }
    return false;
  }
  /* @pure:end */
  // N23: the saved copy. Written when a position moved SAVE_STEP seconds (so it is at most that far behind after a
  // crash), when a video is finished, and when the player is released. Only the keys this window changed are applied
  // to what is stored, so another window's points are kept.
  const RESUME_PREF = 'zen.workspace.zentral.video_preview.resume_points';
  const SAVE_STEP = 15, SAVE_MIN = 10, KEEP = 256;
  const saved = new Map(), dirty = new Set();
  let loaded = false;
  function mayPersist() {
    try {
      if (window.PrivateBrowsingUtils?.isWindowPrivate?.(window) !== false) return false;
      return window.Services.prefs.getBoolPref('zen.workspace.zentral.video_preview.queue_remember', true);
    } catch (_) { return false; }
  }
  function readSaved() {
    const raw = window.Services.prefs.getStringPref(RESUME_PREF, '');
    if (!raw) return new Map();
    try {
      const rows = JSON.parse(raw);
      if (Array.isArray(rows)) return new Map(rows.filter(row => typeof row?.[0] === 'string' && row[1] > 0 && Number.isFinite(row[1])));
    } catch (_) {}
    window.Services.prefs.setStringPref(RESUME_PREF + '.unreadable', raw);
    return new Map();
  }
  function load() {
    if (loaded || !mayPersist()) return;
    try {
      for (const [key, seconds] of readSaved()) {
        saved.set(key, seconds);
        if (!positions.has(key)) positions.set(key, seconds);
      }
      loaded = true;
    } catch (error) { window.ZentralSwallow?.('video.resume-load', error); }
  }
  function flush() {
    if (!dirty.size || !mayPersist()) return;
    try {
      const stored = readSaved();
      for (const key of dirty) {
        const seconds = positions.get(key);
        stored.delete(key);
        if (seconds >= SAVE_MIN) { stored.set(key, seconds); saved.set(key, seconds); }
        else saved.delete(key);
      }
      while (stored.size > KEEP) stored.delete(stored.keys().next().value);
      window.Services.prefs.setStringPref(RESUME_PREF, JSON.stringify([...stored]));
      dirty.clear();
    } catch (error) { window.ZentralSwallow?.('video.resume-save', error); }   // the keys stay dirty and go with the next write
  }
  function note(key) {
    const seconds = positions.get(key), before = saved.get(key);
    // A few seconds in is not a place worth keeping, and must not replace a saved one (a seek still landing).
    if (seconds !== undefined && seconds < SAVE_MIN) return;
    if (seconds === undefined && before === undefined) { dirty.delete(key); return; }
    dirty.add(key);
    if (seconds === undefined || before === undefined || Math.abs(seconds - before) >= SAVE_STEP) flush();
  }
  // A player that changed video inside its page: positions belong to the new address from here on.
  const retargeted = new WeakMap();
  function retarget(lease, src) {
    if (!lease || current !== lease || !src) return false;
    retargeted.set(lease, src);
    return true;
  }
  // The functions above stay memory-only; these add the saved copy around them.
  function keepPosition(lease, seconds, ended, duration) {
    load();
    if (!checkpoint(lease, seconds, ended, duration)) return false;
    note(resumeKey((typeof retargeted !== 'undefined' && retargeted.get(lease)) || lease.src));
    return true;
  }
  function keepLive(lease, live = true) {
    load();
    const done = markLive(lease, live);
    if (done && live) note(resumeKey((typeof retargeted !== 'undefined' && retargeted.get(lease)) || lease.src));
    return done;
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
  // N12: one number per loadURI. A lease that reuses a live document keeps its number, because nothing was loaded.
  let loads = 0;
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
      try {
        // A hosted browser is moved by the bridge's own mover (it keeps the tab's progress listener attached); a bare one
        // moves exactly as before.
        if (old.hosted && typeof old.browser._zentralMoveTo === 'function') old.browser._zentralMoveTo(host);
        else host.moveBefore(old.browser, null);
        moved = true;
      } catch (error) { watchFailed('open: atomic move failed; rebuilding', error); }
      if (moved) {
        const browser = old.browser;
        const lease = Object.freeze({ browser, owner, src, onRelease, hosted: old.hosted === true, load: old.load });
        current = lease;
        try {
          old.onRelease?.();
          if (current !== lease) throw Error("Player request superseded");
          // A tab's own browser keeps the classes the tabbrowser gave it.
          if (!lease.hosted) browser.setAttribute('class', owner === 'notes' ? 'zn-video-frame' : '');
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
    // A host tab when one is wanted and available, a bare browser otherwise (and whenever anything about the tab goes wrong).
    let hostTab = null;
    const hostApi = tabHostFor(owner, src, services);
    if (hostApi) {
      try { hostTab = hostApi.acquire(VIDEO_HOST_ID, 'Video player'); if (!hostTab) noteHost('bare', 'bridge-refused'); } catch (error) { noteHost('bare', 'acquire-failed'); watchFailed('open: host tab unavailable; using a bare browser', error); }
      // A tab's browser may only ever move through the bridge's own mover (it keeps the tab's progress listener attached), so a host
      // browser that arrives without one is not usable: the tab that was just made is parked for the idle timer and the bare browser is used.
      if (hostTab && !(hostTab.browser && hostTab.browser.isConnected !== false && typeof hostTab.browser._zentralMoveTo === 'function')) { noteHost('bare', hostTab.browser?.isConnected === false || !hostTab.browser ? 'dead-browser' : 'no-mover'); hostTab = null; scheduleHostTeardown(); }
    }
    if (hostTab) cancelHostTeardown();                     // only a host tab that is really being used cancels its own teardown
    // A browser waiting to be parked is adopted by a host open that gets the SAME browser back, and parked now otherwise.
    if (pendingPark) { const waiting = pendingPark; pendingPark = null; if (!hostTab || hostTab.browser !== waiting.browser) parkHostedBrowser(waiting); }
    const browser = hostTab ? hostTab.browser : document.createXULElement('browser');
    const hosted = !!hostTab;
    if (hosted) noteHost('hosted');
    const lease = Object.freeze({ browser, owner, src, onRelease, hosted, load: ++loads });
    current = lease;
    try {
      if (hosted) {
        // The tab created this browser with its own type, remoteness and classes; only the label is ours, and it is moved by
        // the bridge's mover so the tab's progress listener follows it.
        preserveAcrossMoves(browser);
        browser.setAttribute('aria-label',title);
        browser._zentralMoveTo(host);
        setHostedActivity(browser, true);                    // it plays in the card now: active, painting, not deactivated by the tab switcher
        watchHostedFrameLoader(browser);                     // and stays so across a process switch
      } else {
        browser.setAttribute('type','content'); browser.setAttribute('remote','true');
        browser.setAttribute('aria-label',title); browser.setAttribute('nodefaultsrc','true');
        if (owner === 'notes') browser.setAttribute('class','zn-video-frame');
        host.append(browser);
      }
      const options = { triggeringPrincipal: services.scriptSecurityManager.createNullPrincipal({}) };
      if (src.startsWith('https://www.youtube-nocookie.com/') || src.startsWith('https://www.youtube.com/embed/')) {
        const info = Cc['@mozilla.org/referrer-info;1'].createInstance(Ci.nsIReferrerInfo);
        info.init(Ci.nsIReferrerInfo.ORIGIN,true,services.io.newURI(queueReferrer(services)));
        options.referrerInfo = info;
      }
      load();
      const url = resumeURL(src, startSeconds);
      // VQ-1.9: remember when a start position was ASKED for, so a 0 clock read in the next few seconds is not taken
      // as "the owner rewound to the beginning".
      if (Number.isFinite(startSeconds) || positions.has(resumeKey(src))) openedAt.set(lease, Date.now());
      if (hosted) Object.assign(options, hostLoadFlags());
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
    // N03: the host tab's state and the reason for the last fallback, for diagnostics.
    hostStatus,
    hasLiveDocument,
    // The host that owns the embed's clock reports it here; resumeURL uses it on reopen.
    checkpoint: keepPosition,
    // VQ-1.27: the host says "this one is live". Nothing else needs to know: the key and the checkpoint both consult it.
    markLive: keepLive,
    retarget,
    isLive: (lease) => !!lease && liveLeases.has(lease),
    resumeSeconds: (src) => { load(); return resumeSeconds(src); },
    resumeKey,
    subscribe(fn) { listeners.add(fn); fn(current); return () => listeners.delete(fn); } });
  window.addEventListener?.('unload', () => { listeners.clear(); release(current); flush(); }, { once: true });
})();
