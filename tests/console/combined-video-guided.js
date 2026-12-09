/* Guided Video transition check — paste in the Zen Browser Console with a
 * disposable queue video ALREADY playing in the normal sidebar. Follow the
 * console instructions: open Big, open queue fullscreen, move the pointer over
 * the strip above the video then the picture, then return to the sidebar.
 * This script does not open, close, pause, seek or navigate any player. It only
 * samples the current queue, element boxes and bounded chrome pointer counts.
 * It never reads or reports titles, addresses, coordinates or picture pixels.
 * The automatic timeout is ten minutes. The small Cancel button stops the test;
 * closing the window also cleans up. If the Cancel panel is hidden by fullscreen,
 * run Services.wm.getMostRecentWindow('navigator:browser').__zentralGuidedVideoCheck?.stop()
 * in the Browser Console. The report cannot prove picture coverage,
 * event delivery inside a remote video, or audible sound: describe those yourself.
 */
(() => {
  const report = text => {
    const line = 'Zentral guided video check: ' + text;
    console.log(line);
    try { Cc['@mozilla.org/widget/clipboardhelper;1'].getService(Ci.nsIClipboardHelper).copyString(line); }
    catch (_) { console.log('Clipboard unavailable; copy the report line manually.'); }
  };
  const read = fn => { try { return fn(); } catch (_) { return null; } };
  const yn = b => typeof b === 'boolean' ? (b ? 'yes' : 'no') : 'unknown';
  const w = read(() => Services.wm.getMostRecentWindow('navigator:browser'));
  if (!w?.gBrowser || !w?.document || typeof w.performance?.now !== 'function') { report('SKIP=window-unavailable'); return; }
  if (w.__zentralGuidedVideoCheck) { report('SKIP=already-running'); return; }
  const queue = read(() => w.ZentralVideoPreview?.watchQueue);
  const lease = read(() => w.ZentralMediaPlayer?.current), browser = lease?.browser;
  const global = read(() => browser?.browsingContext?.currentWindowGlobal);
  const card = read(() => w.document.getElementById('zentral-video-watch-queue'));
  const initial = read(() => queue?.state?.());
  const mode = () => read(() => !card?.hasAttribute('data-enlarged') ? 'normal' :
    card.hasAttribute('data-enlarged-fullscreen') ? 'full' : 'big');
  if (lease?.owner !== 'queue' || !browser?.isConnected || !global || !card ||
      read(() => card.querySelector('.zvp-queue-browser')) !== browser || mode() !== 'normal' ||
      initial?.playing !== true || initial?.paused !== false || !Number.isFinite(initial.time) ||
      !Number.isFinite(initial.session) || !Number.isInteger(initial.index)) {
    report('SKIP=need-playing-queue-in-normal-sidebar'); return;
  }
  const head = read(() => card.querySelector('.zvp-card-head'));
  const stage = read(() => card.querySelector('.zvp-queue-stage'));
  const controls = read(() => card.querySelector('.zvp-queue-controls'));
  if (!head || !stage || !controls) { report('SKIP=queue-controls-unavailable'); return; }
  const same = s => read(() => w.ZentralMediaPlayer?.current === lease && browser.isConnected === true &&
    browser.browsingContext?.currentWindowGlobal === global &&
    w.document.getElementById('zentral-video-watch-queue') === card &&
    card.querySelector('.zvp-queue-browser') === browser &&
    s?.session === initial.session && s?.index === initial.index && s?.playing === true) === true;
  // The abort check is deliberately strict. Report only fixed category names so
  // a queue advance can be distinguished from player/document replacement.
  const changedChecks = s => {
    const checks = [
      ['lease', read(() => w.ZentralMediaPlayer?.current === lease)],
      ['connected', read(() => typeof browser.isConnected === 'boolean' ? browser.isConnected : null)],
      ['document', read(() => browser.browsingContext?.currentWindowGlobal === global)],
      ['card', read(() => w.document.getElementById('zentral-video-watch-queue') === card)],
      ['browser', read(() => card.querySelector('.zvp-queue-browser') === browser)],
    ];
    if (s) checks.push(['session', Number.isFinite(s.session) ? s.session === initial.session : null],
      ['index', Number.isInteger(s.index) ? s.index === initial.index : null],
      ['playing', typeof s.playing === 'boolean' ? s.playing : null]);
    else checks.push(['state-unavailable', false]);
    const failed = checks.filter(([,value]) => value === false).map(([name]) => name);
    if (checks.some(([,value]) => value !== true && value !== false)) failed.push('unavailable');
    return failed.length ? failed.join(',') : 'not-reproduced';
  };
  const dim = n => {
    const r = read(() => n?.getBoundingClientRect());
    return Number.isFinite(r?.width) && r.width >= 0 && Number.isFinite(r?.height) && r.height >= 0
      ? Math.round(r.width) + 'x' + Math.round(r.height) : 'unknown';
  };
  const token = {}, observations = {normal:null,big:null,fullscreen:null,returned:null};
  const pointer = [{all:0,head:0,stage:0,browser:0},{all:0,head:0,stage:0,browser:0}];
  const started = w.performance.now(); let timer = null, panel = null, done = false;
  let step = 'normal', phaseAt = started, lastProgress = started, phaseAnnounced = false;
  const onMove = event => {
    if (done || step !== 'fullscreen' || mode() !== 'full') return;
    const elapsed = w.performance.now() - phaseAt;
    if (elapsed < 0 || elapsed >= 16000) return;
    const c = pointer[elapsed < 8000 ? 0 : 1], inc = k => { c[k] = Math.min(9999,c[k]+1); };
    inc('all');
    const path = read(() => event.composedPath());
    if (!Array.isArray(path)) return;
    if (path.includes(head)) inc('head'); if (path.includes(stage)) inc('stage'); if (path.includes(browser)) inc('browser');
  };
  const cleanup = () => {
    if (timer !== null) { w.clearTimeout(timer); timer = null; }
    try { w.removeEventListener('pointermove', onMove, true); } catch (_) {}
    try { w.removeEventListener('unload', onUnload); } catch (_) {}
    try { panel?.remove(); } catch (_) {}
    if (w.__zentralGuidedVideoCheck === token) delete w.__zentralGuidedVideoCheck;
  };
  const fmtPointer = p => p.all + '/' + p.head + '/' + p.stage + '/' + p.browser;
  const finish = (reason, changed = null) => {
    if (done) return; done = true; cleanup();
    const current = read(() => queue?.state?.());
    const valid = same(current);
    const clock = valid && Number.isFinite(current?.time) && Number.isFinite(initial.time)
      ? (current.time > initial.time + 0.25 ? 'advancing' : 'not-advancing') : 'unknown';
    const word = key => observations[key] ? 'ok' : 'not-observed';
    const full = observations.fullscreen;
    const sequence = [observations.normal,observations.big,observations.fullscreen,observations.returned];
    let links = 0, advancing = 0;
    for (let i=1; i<sequence.length; i++) {
      const a = sequence[i-1], b = sequence[i];
      if (!a || !b || !Number.isFinite(a.time) || !Number.isFinite(b.time)) continue;
      links++; if (b.time > a.time + 0.25) advancing++;
    }
    report('result=' + reason + (changed ? ' changed-checks=' + changed : '') + ' normal=' + word('normal') + ' big=' + word('big') +
      ' fullscreen=' + word('fullscreen') + ' returned=' + word('returned') +
      ' document=' + (valid ? 'same' : 'changed-or-unavailable') + ' clock=' + clock +
      ' advancing-links=' + advancing + '/' + links +
      ' paused=' + (valid ? yn(current?.paused) : 'unknown') + ' muted=' + (valid ? yn(current?.muted) : 'unknown') +
      ' normal-card=' + (observations.normal?.card || 'unknown') + ' big-card=' + (observations.big?.card || 'unknown') +
      ' fullscreen-card=' + (full?.card || 'unknown') + ' fullscreen-stage=' + (full?.stage || 'unknown') +
      ' fullscreen-browser=' + (full?.browser || 'unknown') + ' fullscreen-head=' + (full?.head || 'unknown') +
      ' fullscreen-controls=' + (full?.controls || 'unknown') +
      ' header-events=' + fmtPointer(pointer[0]) + ' picture-events=' + fmtPointer(pointer[1]) +
      '; event-counts=all/head/stage/browser; clock-links-not-proof-of-uninterrupted-playback; boxes-not-picture; owner-confirm-pointer-movement-sound-picture-and-focus');
  };
  token.stop = () => finish('cancelled');
  const onUnload = () => finish('window-closed');
  const say = text => { console.log('Zentral guided video check: ' + text); };
  const capture = key => { const s = read(() => queue?.state?.()); observations[key] = {time:s?.time,card:dim(card),stage:dim(stage),browser:dim(browser),head:dim(head),controls:dim(controls)}; };
  const tick = () => {
    timer = null; if (done) return;
    const now = w.performance.now(), state = read(() => queue?.state?.());
    if (!same(state)) { finish('player-changed', changedChecks(state)); return; }
    if (!Number.isFinite(now) || now < started || now - started >= 600000) { finish('timeout'); return; }
    const currentMode = mode();
    if (step === 'normal') {
      if (currentMode !== 'normal') phaseAt = now;
      else if (now - phaseAt >= 4000) {
        capture('normal'); step = 'wait-big'; phaseAt = now;
        say('Normal sampled. Open the queue Big view; do not change the video.');
      }
    } else if (step === 'wait-big' && currentMode === 'big') {
      step = 'big'; phaseAt = now; say('Big detected; sampling for 4 seconds.');
    } else if (step === 'big') {
      if (currentMode !== 'big') { step = 'wait-big'; say('Big changed too soon; return to Big for 4 seconds.'); }
      else if (now - phaseAt >= 4000) {
        capture('big'); step = 'wait-fullscreen'; phaseAt = now;
        say('Big sampled. Open queue fullscreen.');
      }
    } else if (step === 'wait-fullscreen' && currentMode === 'full') {
      step = 'fullscreen'; phaseAt = now; phaseAnnounced = false;
      say('Fullscreen: move pointer over the strip above the video for 8 seconds.');
    } else if (step === 'fullscreen') {
      if (currentMode !== 'full') { step = 'wait-fullscreen'; pointer.forEach(p => { p.all=p.head=p.stage=p.browser=0; }); say('Fullscreen changed too soon; open it again.'); }
      else {
        if (!phaseAnnounced && now - phaseAt >= 8000) { phaseAnnounced = true; say('Now move pointer over the video picture for 8 seconds.'); }
        if (now - phaseAt >= 16000) {
          capture('fullscreen'); step = 'wait-returned'; phaseAt = now;
          say('Fullscreen sampled. Exit fullscreen and Big to return to the sidebar.');
        }
      }
    } else if (step === 'wait-returned' && currentMode === 'normal') {
      step = 'returned'; phaseAt = now; say('Sidebar detected; sampling for 4 seconds.');
    } else if (step === 'returned') {
      if (currentMode !== 'normal') { step = 'wait-returned'; say('Sidebar changed too soon; return again.'); }
      else if (now - phaseAt >= 4000) { capture('returned'); finish('complete'); return; }
    }
    if (now - lastProgress >= 15000) {
      lastProgress = now; say('stage=' + step + '; timeout-in-about-' + Math.max(0,Math.ceil((600000-(now-started))/1000)) + '-seconds');
    }
    try { timer = w.setTimeout(tick, 1000); } catch (_) { finish('timer-unavailable'); }
  };
  try {
    const doc = w.document, ns = 'http://www.w3.org/1999/xhtml';
    panel = doc.createElementNS(ns, 'div');
    Object.assign(panel.style, {position:'fixed',top:'16px',right:'16px',zIndex:'2147483647',background:'#222',color:'#fff',padding:'10px',border:'2px solid #fff',font:'14px sans-serif'});
    panel.textContent = 'Guided Video check: follow Browser Console instructions. ';
    const cancel = doc.createElementNS(ns, 'button'); cancel.textContent = 'Cancel'; panel.appendChild(cancel);
    cancel.addEventListener('click', () => finish('cancelled'));
    w.__zentralGuidedVideoCheck = token;
    w.addEventListener('pointermove', onMove, {capture:true,passive:true});
    w.addEventListener('unload', onUnload);
    doc.documentElement.appendChild(panel);
    timer = w.setTimeout(tick, 1000);
    say('Normal sidebar: keep this video playing for 4 seconds.');
  } catch (_) { cleanup(); report('SKIP=setup-unavailable'); }
})()
