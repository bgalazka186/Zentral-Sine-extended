/* Read-only Browser Console check. Run only after a chat action. It does not
 * open, navigate, inspect chat text or contact a provider. Report the single
 * sanitized line; manually report whether chat and login/typing work. */
(() => {
  const emit = text => {
    const line = 'Zentral chat sample: ' + text;
    console.log(line);
    try { Cc['@mozilla.org/widget/clipboardhelper;1'].getService(Ci.nsIClipboardHelper).copyString(line); } catch (_) {}
  };
  try {
    const w = Services.wm.getMostRecentWindow('navigator:browser'), d = w?.document;
    if (!d) return emit('SKIP=window-unavailable');
    const surfaces = [...d.querySelectorAll('.zvp-chat-surface')];
    const chat = surfaces[0], cb = chat?.querySelector('.zvp-chat-browser');
    const card = d.getElementById('zentral-video-watch-queue');
    const video = card?.querySelector('.zvp-queue-browser'), slot = card?.querySelector('.zvp-chat-slot');
    const mode = !card ? 'detached' : card.hasAttribute('data-enlarged-fullscreen') ? 'fullscreen' :
      card.hasAttribute('data-enlarged') ? 'big' : 'sidebar';
    const layout = card?.getAttribute('data-chat-layout');
    const allowed = ['sidebar','side','below','compact','fullscreen'];
    let aligned = 'unknown', overlap = 'unknown', context = 'unknown', popover = 'unknown';
    const rect = n => { try { const r = n?.getBoundingClientRect(); return r && r.width > 0 && r.height > 0 ? r : null; } catch (_) { return null; } };
    const cr = rect(chat), sr = rect(slot), vr = rect(video);
    if (cr && sr) aligned = Math.abs(cr.left-sr.left) < 3 && Math.abs(cr.top-sr.top) < 3 && Math.abs(cr.width-sr.width) < 3 && Math.abs(cr.height-sr.height) < 3 ? 'yes' : 'no';
    if (cr && vr) overlap = cr.left < vr.right && cr.right > vr.left && cr.top < vr.bottom && cr.bottom > vr.top ? 'yes' : 'no';
    try { popover = chat?.matches(':popover-open') ? 'yes' : 'no'; } catch (_) {}
    try {
      const a = cb?.contentPrincipal?.originAttributes, b = video?.contentPrincipal?.originAttributes;
      if (a && b && Number.isInteger(a.userContextId) && Number.isInteger(b.userContextId) && Number.isInteger(a.privateBrowsingId) && Number.isInteger(b.privateBrowsingId))
        context = a.userContextId === b.userContextId && a.privateBrowsingId === b.privateBrowsingId ? 'match' : 'mismatch';
    } catch (_) {}
    emit('mode=' + mode + ' layout=' + (allowed.includes(layout) ? layout : 'unknown') + ' surfaces=' + Math.min(surfaces.length, 2) +
      ' chat-browser=' + (cb?.isConnected ? 'connected' : 'missing') + ' popover=' + popover + ' slot-aligned=' + aligned +
      ' video-overlap=' + overlap + ' context=' + context + '; owner-confirm-chat-and-typing');
  } catch (_) { emit('SKIP=sample-unavailable'); }
})();
