/* VQ-11.3 — paste into Browser Console while a queue video is playing visibly.
 * A small local preview appears for at most 30 seconds. Choose whether it shows
 * the video; only the answer (not pixels, a URL or a title) is logged/copied.
 * Nothing is saved, navigated, paused or added to a note. A dark scene or
 * controls without video are inconclusive; choose Unsure. Do not share images.
 */
(async () => {
  const report = text => {
    const line = 'VQ-11.3 snapshot probe: ' + text;
    console.log(line);
    try { Cc['@mozilla.org/widget/clipboardhelper;1'].getService(Ci.nsIClipboardHelper).copyString(line); }
    catch (_) { console.log('Clipboard unavailable; copy the report line manually.'); }
  };
  let w;
  try { w = Services.wm.getMostRecentWindow('navigator:browser'); } catch (_) { w = null; }
  const lease = w?.ZentralMediaPlayer?.current;
  const browser = lease?.browser;
  if (!w?.gBrowser || lease?.owner !== 'queue' || !browser?.isConnected) {
    report('SKIP: no connected queue player'); return;
  }
  let rect, global;
  try { rect = browser.getBoundingClientRect(); global = browser.browsingContext?.currentWindowGlobal; }
  catch (_) { report('SKIP: player viewport unavailable'); return; }
  if (!global || typeof global.drawSnapshot !== 'function' || !Number.isFinite(rect.width) ||
      !Number.isFinite(rect.height) || rect.width < 2 || rect.height < 2) {
    report('SKIP: snapshot API or drawable viewport unavailable'); return;
  }
  if (w.__zentralSnapshotProbeRunning) { report('SKIP: snapshot probe already running'); return; }
  w.__zentralSnapshotProbeRunning = true;
  let timer, expired = false, bitmap, panel, expiry, visible = false;
  try {
    const capture = Promise.resolve(global.drawSnapshot(new w.DOMRect(0, 0, rect.width, rect.height),
      Math.min(1, 480 / Math.max(rect.width, rect.height)), 'rgb(0, 0, 0)'));
    // A late image is released even after the timeout; no unbounded wait.
    capture.then(image => { if (expired) image?.close?.(); }, () => {});
    bitmap = await Promise.race([capture, new Promise((_, reject) => {
      timer = w.setTimeout(() => { expired = true; reject(new Error('timeout')); }, 5000);
    })]);
    w.clearTimeout(timer); timer = null;
    if (w.ZentralMediaPlayer?.current !== lease || !browser.isConnected ||
        browser.browsingContext?.currentWindowGlobal !== global) {
      report('SKIP: player changed during capture'); return;
    }
    const doc = w.document, ns = 'http://www.w3.org/1999/xhtml';
    panel = doc.createElementNS(ns, 'div');
    panel.style.cssText = 'position:fixed;z-index:2147483647;top:10px;left:10px;background:#fff;color:#111;padding:12px;border:2px solid #111;max-width:500px;font:14px sans-serif';
    const caption = doc.createElementNS(ns, 'div');
    caption.textContent = 'Does this local snapshot show the video picture? Do not share the image. Dark scene or controls only: choose Unsure.';
    const canvas = doc.createElementNS(ns, 'canvas');
    canvas.width = bitmap.width; canvas.height = bitmap.height;
    canvas.style.cssText = 'display:block;max-width:100%;max-height:300px;margin:8px 0';
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas unavailable');
    ctx.drawImage(bitmap, 0, 0);
    const buttons = doc.createElementNS(ns, 'div');
    let finished = false;
    const finish = answer => {
      if (finished) return;
      finished = true; w.clearTimeout(expiry); panel.remove(); delete w.__zentralSnapshotProbeRunning; report(answer);
    };
    for (const [label, answer] of [
      ['Picture visible', 'picture visible (owner observation; attachment integration not tested)'],
      ['Blank video', 'video picture blank (owner observation; try another scene before deciding feasibility)'],
      ['Unsure', 'inconclusive (owner observation)'],
    ]) {
      const button = doc.createElementNS(ns, 'button'); button.textContent = label;
      button.addEventListener('click', () => finish(answer), { once: true }); buttons.append(button);
    }
    panel.append(caption, canvas, buttons);
    expiry = w.setTimeout(() => finish('unanswered (preview removed)'), 30000);
    doc.documentElement.append(panel); // Fresh HTML nodes only; never a player or browser subtree.
    visible = true;
  } catch (_) {
    report(expired ? 'SKIP: snapshot timed out' : 'SKIP: snapshot or local preview failed');
  } finally {
    if (timer != null) w.clearTimeout(timer);
    if (!visible) { if (expiry != null) w.clearTimeout(expiry); panel?.remove(); delete w.__zentralSnapshotProbeRunning; }
    bitmap?.close?.();
  }
})()
