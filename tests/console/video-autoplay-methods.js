/* Autoplay methods: paste once in Zen's Browser Console with a disposable,
 * already-loaded paused YouTube queue embed. Pasting does not play anything.
 * Start tests one queue player in order: natural start, delayed media, gesture,
 * gesture plus delayed media, then Zentral's existing Play action. That last
 * action can start MUTED if audible play is refused. The test stops on the first
 * advancing clock, even if muted. It never unmutes, changes a permission or
 * preference, navigates, or starts a new queue. Use Cancel to stop further tests;
 * it does not pause audio already started. No titles, URLs or error text are
 * reported. Activation from one attempt may affect later attempts; a working
 * result here is not proof that automatic playback will work without the click.
 */
(() => {
  const report = text => {
    const line = 'Zentral autoplay methods: ' + text;
    console.log(line);
    try { Cc['@mozilla.org/widget/clipboardhelper;1'].getService(Ci.nsIClipboardHelper).copyString(line); }
    catch (_) { console.log('Clipboard unavailable; copy the report line manually.'); }
  };
  let w, lease, queue, browser, context, global, initial;
  try {
    w = Services.wm.getMostRecentWindow('navigator:browser');
    if (!w?.gBrowser) { report('SKIP=window-unavailable'); return; }
    if (w.__zentralAutoplayMethods) { report('SKIP=already-running'); return; }
    lease = w.ZentralMediaPlayer?.current; browser = lease?.browser;
    queue = w.ZentralVideoPreview?.watchQueue; context = browser?.browsingContext;
    global = context?.currentWindowGlobal;
    if (lease?.owner !== 'queue' || !browser?.isConnected || browser.currentURI?.host !== 'www.youtube-nocookie.com' ||
        !global || typeof queue?.state !== 'function' || typeof queue?.poll !== 'function' ||
        typeof queue?.togglePlay !== 'function') { report('SKIP=youtube-queue-unavailable'); return; }
    initial = queue.state();
    if (!initial || initial.playing !== true || initial.paused !== true || initial.muted !== false ||
        !Number.isFinite(initial.time) || !Number.isFinite(initial.volume) || initial.volume <= 0 ||
        !Number.isFinite(initial.session) || !Number.isInteger(initial.index)) {
      report('SKIP=need-paused-unmuted-observed-player'); return;
    }
  } catch (_) { report('SKIP=player-unavailable'); return; }
  const token = {}, results = []; let panel = null, timer = null, started = false, done = false;
  const same = s => w.ZentralMediaPlayer?.current === lease && browser.isConnected &&
    browser.browsingContext === context && context.currentWindowGlobal === global &&
    s?.session === initial.session && s?.index === initial.index && s?.playing === true;
  const cleanup = () => {
    if (timer !== null) { w.clearTimeout(timer); timer = null; }
    try { panel?.remove(); } catch (_) {}
    try { w.removeEventListener('unload', onUnload); } catch (_) {}
    if (w.__zentralAutoplayMethods === token) delete w.__zentralAutoplayMethods;
  };
  const finish = reason => {
    if (done) return; done = true; cleanup();
    report([...results, 'result=' + reason].join(' ') + '; owner-confirm-audio; click-test-not-proof-of-automatic-start');
  };
  const onUnload = () => finish('window-closed');
  const phases = [
    ['baseline', null],
    ['delayed', () => { if (typeof context.notifyStartDelayedAutoplayMedia !== 'function') return false; context.notifyStartDelayedAutoplayMedia(); return true; }],
    ['gesture', () => { if (typeof context.notifyUserGestureActivation !== 'function') return false; context.notifyUserGestureActivation(); return true; }],
    ['gesture-delayed', () => { if (typeof context.notifyUserGestureActivation !== 'function' || typeof context.notifyStartDelayedAutoplayMedia !== 'function') return false; context.notifyStartDelayedAutoplayMedia(); return true; }],
    ['control', () => queue.togglePlay() !== false],
  ];
  const runPhase = index => {
    if (done) return;
    if (index >= phases.length) { finish('no-method-started'); return; }
    let before;
    try { before = queue.state(); } catch (_) { finish('state-unavailable'); return; }
    if (!same(before)) { finish('player-changed'); return; }
    if (before.paused !== true || before.muted !== false || !Number.isFinite(before.time)) {
      finish('state-changed'); return;
    }
    const [name, action] = phases[index];
    console.log('Zentral autoplay methods: step ' + (index + 1) + '/' + phases.length + ' · ' + name + '; checking.');
    if (action) {
      try {
        if (!action()) { results.push(name + '=unsupported-or-refused'); runPhase(index + 1); return; }
      } catch (_) { results.push(name + '=attempt-error'); finish('attempt-may-have-acted'); return; }
    }
    try { queue.poll(); } catch (_) {}
    timer = w.setTimeout(() => {
      timer = null;
      try { queue.poll(); } catch (_) {}
      timer = w.setTimeout(() => {
        timer = null;
        let after;
        try { after = queue.state(); } catch (_) { finish('state-unavailable'); return; }
        if (!same(after)) { finish('player-changed'); return; }
        const advancing = Number.isFinite(after.time) && after.time > before.time + 0.25 && after.paused === false;
        if (advancing) {
          results.push(name + (after.muted === true ? '=advancing-muted' : after.muted === false ? '=advancing' : '=advancing-mute-unknown'));
          finish('stopped-on-playback'); return;
        }
        results.push(name + '=not-advancing');
        // A toggle can report optimistically; never issue another command if it may be playing or muted.
        if (after.paused !== true || after.muted !== false) { finish('state-changed'); return; }
        runPhase(index + 1);
      }, 1000);
    }, 4000);
  };
  try {
    const doc = w.document, ns = 'http://www.w3.org/1999/xhtml';
    panel = doc.createElementNS(ns, 'div');
    Object.assign(panel.style, { position:'fixed', top:'16px', right:'16px', zIndex:'2147483647',
      background:'#222', color:'#fff', padding:'12px', border:'2px solid #fff', font:'14px sans-serif' });
    panel.textContent = 'Autoplay test: may start sound; final method may start muted. ';
    const start = doc.createElementNS(ns, 'button'), cancel = doc.createElementNS(ns, 'button');
    start.textContent = 'Start test'; cancel.textContent = 'Cancel';
    panel.appendChild(start); panel.appendChild(cancel);
    cancel.addEventListener('click', () => finish('cancelled'));
    start.addEventListener('click', event => {
      if (done || started || w.__zentralAutoplayMethods !== token) return;
      if (event?.isTrusted !== true) { report('SKIP=trusted-click-required'); return; }
      started = true;
      if (timer !== null) { w.clearTimeout(timer); timer = null; }
      runPhase(0);
    });
    w.__zentralAutoplayMethods = token;
    w.addEventListener('unload', onUnload);
    doc.documentElement.appendChild(panel);
    timer = w.setTimeout(() => finish('expired'), 60000);
    report('ready; choose Start test or Cancel');
  } catch (_) { cleanup(); report('SKIP=panel-unavailable'); }
})()
