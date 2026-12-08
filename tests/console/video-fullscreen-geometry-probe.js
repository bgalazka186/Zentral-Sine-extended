/* VQ-1.37: read-only Browser Console snapshot. Open an existing queue player,
 * enter its Big fullscreen yourself, then paste. This does not click, navigate,
 * change playback or install listeners. Share the copied line and whether the
 * picture fills the screen; do not share video titles, URLs or screenshots.
 * Numbers describe chrome element boxes, not the provider's actual video pixels.
 */
(() => {
  const report = text => {
    const line = 'VQ-1.37 fullscreen geometry: ' + text;
    console.log(line);
    try { Cc['@mozilla.org/widget/clipboardhelper;1'].getService(Ci.nsIClipboardHelper).copyString(line); }
    catch (_) { console.log('Clipboard unavailable; copy the report line manually.'); }
  };
  try {
    const w = Services.wm.getMostRecentWindow('navigator:browser');
    const card = w?.document?.getElementById('zentral-video-watch-queue');
    if (!w?.gBrowser || !card?.hasAttribute('data-enlarged-fullscreen')) {
      report('SKIP: queue fullscreen is not open'); return;
    }
    const stage = card.querySelector('.zvp-queue-stage');
    const browser = card.querySelector('.zvp-queue-browser');
    const head = card.querySelector('.zvp-card-head');
    const controls = card.querySelector('.zvp-queue-controls');
    if (!stage || !browser?.isConnected || !head || !controls) {
      report('SKIP: stage, connected browser or chrome unavailable'); return;
    }
    const dim = node => {
      const r = node.getBoundingClientRect();
      if (!Number.isFinite(r.width) || !Number.isFinite(r.height) || r.width < 0 || r.height < 0) throw Error('geometry');
      return [Math.round(r.width), Math.round(r.height)];
    };
    const viewport = [w.innerWidth, w.innerHeight];
    if (!viewport.every(n => Number.isFinite(n) && n > 0)) throw Error('viewport');
    const c = dim(card), s = dim(stage), b = dim(browser), h = dim(head), controlsSize = dim(controls);
    report('viewport=' + viewport.map(Math.round).join('x') + ' card=' + c.join('x') +
      ' stage=' + s.join('x') + ' browser=' + b.join('x') + ' head=' + h[1] + ' controls=' + controlsSize[1] +
      '; element boxes only; owner visual confirmation required');
  } catch (_) { report('SKIP: geometry unavailable'); }
})()
