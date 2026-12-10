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
    // Only fixed chrome IDs and tag names are emitted. Arbitrary DOM IDs or
    // attributes can contain user information and never leave the browser.
    const safeIDs = new Set(['zentral-video-watch-queue','zentral-sidebar-widgets','navigator-toolbox','zen-sidebar','vertical-tabs','tabbrowser-tabs','zen-tabbox-wrapper','zen-sidebar-bottom-buttons']);
    const safeTags = new Set(['html','body','window','toolbox','toolbar','vbox','hbox','box','div','section','main','browser']);
    const chain = start => {
      if (!start) return 'unknown';
      const names = []; let node = start;
      for (let n = 0; node && n < 8; n++, node = node.parentElement) {
        const tag = safeTags.has(node.localName) ? node.localName : 'element';
        names.push(tag + (safeIDs.has(node.id) ? '#' + node.id : ''));
        if (node.id === 'navigator-toolbox') break;
      }
      return names.join('>') || 'unknown';
    };
    const numeric = value => Number.isFinite(value) ? String(Math.round(value * 10) / 10) : 'unknown';
    const box = node => { const x = rect(node); return x && [x.left,x.top,x.width,x.height].every(Number.isFinite)
      ? '[' + [x.left,x.top,x.width,x.height].map(numeric).join(',') + ']' : 'unknown'; };
    const stage = card?.querySelector('.zvp-queue-stage');
    const dock = card?.querySelector('.zvp-queue-fullscreen-content');
    const seek = card?.querySelector('.zvp-queue-seek-row');
    const controls = card?.querySelector('.zvp-queue-controls');
    const details = card?.querySelector('.zvp-queue-details');
    const toolbox = d.getElementById('navigator-toolbox');
    const foot = d.getElementById('zen-sidebar-foot-buttons');
    const library = d.getElementById('zen-library-download-list');
    const tray = d.querySelector?.('[data-zw-video-avoiding]') || null;
    const stageRect = rect(stage), cardRect = rect(card), toolboxRect = rect(toolbox);
    const dead = mode === 'big' && stageRect && vr ? numeric(stageRect.height - vr.height) : 'unknown';
    const deadX = mode === 'big' && stageRect && vr ? numeric(stageRect.width - vr.width) : 'unknown';
    let maxHeight = 'unknown', overflow = 'unknown', display = 'unknown';
    try {
      const style = card && w.getComputedStyle(card);
      if (style && /^(?:none|[0-9]+(?:\.[0-9]+)?px)$/.test(style.maxHeight)) maxHeight = style.maxHeight;
      if (style && ['visible','hidden','clip','scroll','auto'].includes(style.overflowY)) overflow = style.overflowY;
      if (style && ['none','block','flex','grid','contents','inline','inline-flex','inline-grid'].includes(style.display)) display = style.display;
    } catch (_) {}
    let fullZoom = 'unsupported', textZoom = 'unsupported';
    try {
      const bc = cb?.browsingContext;
      if (bc && Number.isFinite(bc.fullZoom)) fullZoom = numeric(bc.fullZoom);
      if (bc && Number.isFinite(bc.textZoom)) textZoom = numeric(bc.textZoom);
    } catch (_) {}
    const fitLive = card?.getAttribute('data-chat-fit-live');
    const sameParent = card?.parentElement && tray?.parentElement ? (card.parentElement === tray.parentElement ? 'yes' : 'no') : 'unknown';
    const sample = ' card-chain=' + chain(card) + ' widget-chain=' + chain(tray) + ' same-parent=' + sameParent +
      ' card-rect=' + box(card) + ' stage-rect=' + box(stage) + ' video-rect=' + box(video) +
      ' slot-rect=' + box(slot) + ' chat-rect=' + box(chat) + ' dock-rect=' + box(dock) + ' seek-rect=' + box(seek) +
      ' controls-rect=' + box(controls) + ' details-rect=' + box(details) +
      ' max-height=' + maxHeight + ' overflow-y=' + overflow + ' display=' + display +
      ' dead-stage=' + dead + ' dead-stage-x=' + deadX + ' card-top=' + numeric(cardRect?.top) +
      ' card-bottom=' + numeric(cardRect?.bottom) + ' toolbox-bottom=' + numeric(toolboxRect?.bottom) +
      ' viewport-h=' + numeric(w.innerHeight) + ' dpr=' + numeric(w.devicePixelRatio) +
      ' library-open=' + (foot ? (foot.hasAttribute('zen-library-stack-open') ? 'yes' : 'no') : 'unknown') +
      ' library-rect=' + box(library) + ' zoom-full=' + fullZoom + ' zoom-text=' + textZoom + ' fit-live=' + (fitLive === 'true' ? 'yes' : fitLive === 'false' ? 'no' : 'unknown');
    emit('mode=' + mode + ' layout=' + (allowed.includes(layout) ? layout : 'unknown') + ' surfaces=' + Math.min(surfaces.length, 2) +
      ' chat-browser=' + (cb?.isConnected ? 'connected' : 'missing') + ' popover=' + popover + ' slot-aligned=' + aligned +
      ' video-overlap=' + overlap + ' context=' + context + sample + '; owner-confirm-chat-and-typing');
  } catch (_) { emit('SKIP=sample-unavailable'); }
})();
