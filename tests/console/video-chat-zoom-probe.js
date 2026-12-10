/* Browser Console probe for the independent chat only. First run unchanged.
 * To test text zoom, deliberately change false to true and paste again.
 * It does not read or inject anything into the provider document. Close and
 * reopen chat to restore the normal zoom. Report whether text grew, buttons
 * stayed similar, and chat/login/typing still work without layout breakage. */
(() => {
  const SET_TEXT_ZOOM = false;
  const emit = text => {
    const line = 'Zentral chat zoom: ' + text;
    console.log(line);
    try { Cc['@mozilla.org/widget/clipboardhelper;1'].getService(Ci.nsIClipboardHelper).copyString(line); } catch (_) {}
  };
  try {
    const doc = Services.wm.getMostRecentWindow('navigator:browser')?.document;
    const browser = doc?.querySelector('.zvp-chat-surface .zvp-chat-browser');
    const bc = browser?.browsingContext;
    if (!bc) return emit('SKIP=chat-unavailable');
    const read = name => { try { const value = bc[name]; return Number.isFinite(value) ? String(value) : 'unsupported'; } catch (_) { return 'unsupported'; } };
    const beforeFull = read('fullZoom'), beforeText = read('textZoom');
    let write = 'not-requested';
    if (SET_TEXT_ZOOM) {
      if (beforeText === 'unsupported') write = 'unsupported';
      else { try { bc.textZoom = 1.3; write = Math.abs(Number(read('textZoom')) - 1.3) < 0.000001 ? 'ok' : 'not-applied'; } catch (_) { write = 'failed'; } }
    }
    emit('before-full=' + beforeFull + ' before-text=' + beforeText + ' write=' + write +
      ' after-full=' + read('fullZoom') + ' after-text=' + read('textZoom') + '; owner-confirm-text-buttons-layout-and-typing');
  } catch (_) { emit('SKIP=probe-unavailable'); }
})();
