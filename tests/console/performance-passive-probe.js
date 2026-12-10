/* PERF investigation: paste into Zen Browser Console. Read-only observation for 45 seconds.
 * It does NOT toggle or suspend features, read page content, inspect URLs/titles, or prove a writer/cause.
 * It adds one document MutationObserver, one rAF loop and a one-second runtime-state sample; that overhead is
 * part of the measurement. Copying the report replaces the clipboard. Run only one copy at a time.
 */
(() => {
  const w = Services.wm.getMostRecentWindow('navigator:browser');
  if (!w?.document || !w.ZentralRuntime?.snapshot) return 'PERF observer: Zentral browser window unavailable';
  if (w.__zentralPerfObserve) return "PERF observer: already running; wait or call Services.wm.getMostRecentWindow('navigator:browser').__zentralPerfObserve.stop()";
  const doc = w.document, runtime = w.ZentralRuntime;
  const ids = ['panels','panel-enhancements','geometry','corner-panels','panel-toolbar','extension-settings','browser-integrations','panel-styles','widgets','notes','rss','video','boost'];
  const validStates = new Set(['active','suspended','disabled','dormant','registered','pending','initializing','stopped','failed','blocked','missing']);
  const attributes = ['data-active','data-loaded','data-tab-loaded','bgalazka-tab-panel-launcher','hidden','aria-expanded','class','style'];
  const buckets = Object.fromEntries(attributes.map(name => [name, 0])); buckets.other = 0;
  const readState = () => {
    try {
      const rows = runtime.snapshot()?.features;
      if (!Array.isArray(rows)) return null;
      const found = new Map(rows.filter(row => ids.includes(row.id)).map(row => [row.id, validStates.has(row.state) ? row.state : 'other']));
      return Object.fromEntries(ids.map(id => [id, found.get(id) || 'missing']));
    } catch (_) { return null; }
  };
  const started = w.performance.now(), initialVisibility = doc.visibilityState || 'unknown';
  const size = () => [w.innerWidth, w.innerHeight, w.devicePixelRatio || null].join('x');
  const startSize = size(), transitions = [], first = readState();
  let last = first, stateFailures = first ? 0 : 1, overflow = 0, total = 0, tabAttributes = 0, frames = 0, over50 = 0, maxFrame = 0, previous = null;
  let observer = null, interval = null, timer = null, frame = null, closed = false, api = null;
  const count = (records) => {
    if (closed) return;
    for (const record of records) {
      total++;
      if (record.type !== 'attributes' || String(record.target?.localName || '').toLowerCase() !== 'tab') continue;
      tabAttributes++;
      const name = record.attributeName;
      if (attributes.includes(name)) buckets[name]++; else buckets.other++;
    }
  };
  const sample = () => {
    if (closed) return;
    const next = readState();
    if (!next) { stateFailures++; return; }
    if (last) for (const id of ids) if (last[id] !== next[id]) {
      if (transitions.length < 64) transitions.push(`${((w.performance.now()-started)/1000).toFixed(1)}s ${id}:${last[id]}>${next[id]}`);
      else overflow++;
    }
    last = next;
  };
  const onFrame = (at) => {
    if (closed) return;
    if (previous !== null) { const dt = at - previous; if (Number.isFinite(dt) && dt >= 0) { frames++; if (dt > 50) over50++; maxFrame = Math.max(maxFrame, dt); } }
    previous = at;
    frame = w.requestAnimationFrame(onFrame);
  };
  const finish = (reason, report = true) => {
    if (closed) return;
    try { if (observer?.takeRecords) count(observer.takeRecords()); } catch (_) {}
    sample();
    closed = true;
    try { observer?.disconnect(); } catch (_) {}
    try { if (interval !== null) w.clearInterval(interval); } catch (_) {}
    try { if (timer !== null) w.clearTimeout(timer); } catch (_) {}
    try { if (frame !== null) w.cancelAnimationFrame(frame); } catch (_) {}
    try { w.removeEventListener('unload', onUnload); } catch (_) {}
    if (w.__zentralPerfObserve === api) delete w.__zentralPerfObserve;
    if (!report) return;
    const secs = Math.max(0, (w.performance.now() - started) / 1000);
    const summary = [
      `PERF passive observer: reason=${reason} seconds=${secs.toFixed(1)} visibility=${initialVisibility}>${doc.visibilityState || 'unknown'} size=${startSize}>${size()}`,
      `mutations=${total} tab-attributes=${tabAttributes} tab-attribute-buckets=${Object.entries(buckets).map(([name,n]) => `${name}=${n}`).join(',')}`,
      `frames=${frames} frames-over-50=${over50} max-frame-ms=${maxFrame.toFixed(1)}`,
      `feature-start=${first ? ids.map(id => `${id}:${first[id]}`).join(',') : 'unavailable'}`,
      `feature-end=${last ? ids.map(id => `${id}:${last[id]}`).join(',') : 'unavailable'}`,
      `sampled-transitions=${transitions.length ? transitions.join(';') : 'none'} overflow=${overflow} unavailable-samples=${stateFailures}`,
      'Counts are proxy observations, not CPU, proof of a writer, or proof of uninterrupted state; one-second samples can miss transitions.'
    ].join('\n');
    try { Cc['@mozilla.org/widget/clipboardhelper;1'].getService(Ci.nsIClipboardHelper).copyString(summary); } catch (_) {}
    console.log(summary);
  };
  const onUnload = () => finish('window-unload', false);
  api = { stop: () => finish('stopped') };
  try {
    observer = new w.MutationObserver(count);
    observer.observe(doc, { attributes: true, childList: true, subtree: true });
    w.addEventListener('unload', onUnload);
    w.__zentralPerfObserve = api;
    interval = w.setInterval(sample, 1000);
    frame = w.requestAnimationFrame(onFrame);
    timer = w.setTimeout(() => finish('complete'), 45000);
  } catch (_) { finish('setup-failed', false); return 'PERF observer: setup failed; no report'; }
  return 'PERF observer: measuring for 45 seconds; report will be printed and copied.';
})()
