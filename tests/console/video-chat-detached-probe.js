/* Read-only Browser Console probe. With chat open, close the Video queue and
 * paste before resizing the browser. No provider content or private text is read. */
(() => {
  const emit = text => {
    const line = 'Zentral detached chat: ' + text;
    console.log(line);
    try { Cc['@mozilla.org/widget/clipboardhelper;1'].getService(Ci.nsIClipboardHelper).copyString(line); } catch (_) {}
  };
  try {
    const win = Services.wm.getMostRecentWindow('navigator:browser'), doc = win?.document;
    if (!doc) return emit('SKIP=window-unavailable');
    const hosts = [...doc.querySelectorAll('.zvp-chat-surface')];
    const host = hosts[0] || null, card = doc.getElementById('zentral-video-watch-queue');
    const list = doc.getElementById('zen-library-download-list');
    const widgets = doc.getElementById('zentral-sidebar-widgets');
    const foot = doc.getElementById('zen-sidebar-foot-buttons');
    let box = 'unknown', visible = 'unknown', open = 'unknown', hit = 'unknown';
    if (host) {
      try { open = host.matches(':popover-open') ? 'yes' : 'no'; } catch (_) {}
      try {
        const style = win.getComputedStyle(host);
        visible = style.display !== 'none' && style.visibility !== 'hidden' ? 'yes' : 'no';
      } catch (_) {}
      try {
        const r = host.getBoundingClientRect();
        if ([r.left,r.top,r.width,r.height].every(Number.isFinite)) {
          box = '[' + [r.left,r.top,r.width,r.height].map(x=>Math.round(x * 10) / 10).join(',') + ']';
          // Header center is chrome UI, not provider content. No labels or text are read.
          const x = r.left + r.width / 2, y = r.top + Math.min(10, r.height / 2);
          if (x >= 0 && x < win.innerWidth && y >= 0 && y < win.innerHeight) {
            const node = doc.elementFromPoint(x,y);
            hit = host === node || host.contains(node) ? 'chat' : list && (list === node || list.contains(node)) ? 'library' :
              widgets && (widgets === node || widgets.contains(node)) ? 'widgets' : node ? 'other' : 'none';
          } else hit = 'offscreen';
        }
      } catch (_) {}
    }
    emit('queue=' + (card?.isConnected ? 'connected' : 'absent') + ' hosts=' + hosts.length +
      ' host-connected=' + (host?.isConnected ? 'yes' : 'no') + ' popover=' + open + ' visible=' + visible +
      ' rect=' + box + ' header-hit=' + hit + ' library-open=' + (foot?.hasAttribute('zen-library-stack-open') ? 'yes' : 'no') +
      '; owner-confirm-visible-remnant-and-buttons');
  } catch (_) { emit('SKIP=probe-unavailable'); }
})();
