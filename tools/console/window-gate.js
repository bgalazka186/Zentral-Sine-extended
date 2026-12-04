// Browser Console with Little Zen and a normal window open. Read-only: no tab URLs,
// titles, opener contents or user data. Enumerate windows rather than guessing focus.
(() => {
  const rows = [];
  const windows = Services.wm.getEnumerator(null);
  while (windows.hasMoreElements()) {
    const w = windows.getNext();
    try {
      const root = w.document.documentElement;
      const uri = String(w.location.href);
      const reason = w.ZentralSkippedWindow || '';
      rows.push({ skipReason: String(reason), loaderLoaded: !!w.ZentralModuleLoader, chromeDocument: /^(chrome|about):/.test(uri) ? uri.split(/[?#]/)[0] : '(non-chrome document)',
        windowtype: root.getAttribute('windowtype'), chromehidden: root.getAttribute('chromehidden'),
        little: root.getAttribute('zen-little-window'), urlbarOnly: root.getAttribute('zen-little-window-urlbar-only'),
        toolbarVisible: w.toolbar?.visible ?? null, hasOpener: !!w.opener,
        rootAttributes: root.getAttributeNames().sort().join(' '), runtimeLoaded: !!w.ZentralRuntime });
    } catch (_) { rows.push({ skipped: 'window closing or inaccessible' }); }
  }
  console.table(rows);
  return rows;
})();
