/* VQ-12.9 — Browser Console; read-only, no input values or keys are retained.
 * In a normal page (not a private page with sensitive input), run
 * zentralKeyProbe('page'), focus non-editable page content and press a few keys
 * within 10 seconds. Then run zentralKeyProbe('field'), focus a harmless empty
 * text field in that page and type a few characters without submitting it.
 * The second phase copies counts only. The probe never consumes key events or
 * changes the page; cancel with zentralKeyProbe('clear'). Clear the harmless
 * text yourself afterwards. This is a proxy for the card's typing classifier,
 * not proof of any shortcut behavior or of a particular Gecko implementation.
 */
(() => {
  const report = text => {
    const line = 'VQ-12.9 remote key probe: ' + text;
    console.log(line);
    try { Cc['@mozilla.org/widget/clipboardhelper;1'].getService(Ci.nsIClipboardHelper).copyString(line); }
    catch (_) { console.log('Clipboard unavailable; copy the report line manually.'); }
  };
  let w;
  try { w = Services.wm.getMostRecentWindow('navigator:browser'); } catch (_) { w = null; }
  if (!w?.gBrowser) { report('SKIP: browser window unavailable'); return; }
  if (w.zentralKeyProbe) { report('SKIP: probe already installed'); return; }
  let page = null, active = null;
  const finishActive = () => {
    if (!active) return;
    w.clearTimeout(active.timer); w.removeEventListener('keydown', active.listener, true); active = null;
  };
  const clear = () => { finishActive(); page = null; if (w.zentralKeyProbe === run) delete w.zentralKeyProbe; };
  const run = phase => {
    if (phase === 'clear') { clear(); report('cleared'); return; }
    if (active || (phase === 'page' && page) || (phase === 'field' && !page) || !['page','field'].includes(phase)) {
      report('SKIP: use page then field, one phase at a time'); return;
    }
    const counts = { events: 0, browser: 0, typing: 0, composing: 0 };
    const listener = event => {
      counts.events++;
      if (event.isComposing === true || event.keyCode === 229) counts.composing++;
      let node = null;
      try {
        const path = event.composedPath?.();
        if (Array.isArray(path)) node = path.find(n => n && n !== w && n !== w.document && n.nodeType === 1) || null;
        if (!node) node = event.target || null;
        if (node?.localName === 'browser') counts.browser++;
        const tag = node?.localName;
        const typing = event.isComposing === true || event.keyCode === 229 || node?.isContentEditable === true ||
          tag === 'textarea' || tag === 'select' || (tag === 'input' && (node.type || 'text') !== 'range') ||
          (tag !== 'input' && !!node?.closest?.('textarea,select,input,[contenteditable],[role="textbox"],[role="combobox"]'));
        if (typing) counts.typing++;
      } catch (_) { /* Unknown target contributes no typing claim. */ }
    };
    try {
      active = { listener, timer: null };
      w.addEventListener('keydown', listener, true);
      active.timer = w.setTimeout(() => {
        finishActive();
        if (phase === 'page') { page = counts; report('page sampled; run field next'); return; }
        report('page-events=' + page.events + ' page-browser=' + page.browser + ' page-typing=' + page.typing +
          ' field-events=' + counts.events + ' field-browser=' + counts.browser + ' field-typing=' + counts.typing +
          ' field-composing=' + counts.composing + '; proxy only, owner confirms focus');
        clear();
      }, 10000);
      report(phase + ' sampling for 10 seconds');
    } catch (_) { finishActive(); report('SKIP: listener could not be installed'); }
  };
  w.zentralKeyProbe = run;
  report('ready; run page, then field');
})()
