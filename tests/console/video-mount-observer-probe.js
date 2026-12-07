/* AUD-06: paste into Zen's Browser Console in a normal browser window.
 * Watches #navigator-toolbox for 60 seconds, then disconnects automatically.
 * It is a second observer with the same target/options, so it is a proxy for
 * mutation deliveries, not a measurement of the module's own CPU time or
 * proof that its observer is active. Keep the sidebar idle during the sample.
 */
(() => {
  const sidebar = document.getElementById('navigator-toolbox');
  if (!sidebar) return 'AUD-06 proxy: no navigator-toolbox in this window';
  let callbacks = 0, records = 0;
  const started = performance.now();
  const observer = new MutationObserver(changes => { callbacks++; records += changes.length; });
  observer.observe(sidebar, { childList: true, subtree: true });
  setTimeout(() => {
    observer.disconnect();
    const seconds = (performance.now() - started) / 1000;
    const sameTarget = document.getElementById('navigator-toolbox') === sidebar;
    const report = 'AUD-06 proxy: seconds=' + seconds.toFixed(1) + ' callbacks=' + callbacks +
      ' records=' + records + ' targetUnchanged=' + sameTarget +
      ' (proxy only; not module CPU or proof of its observer state)';
    console.log(report);
  }, 60000);
  return 'AUD-06 proxy: measuring for 60 seconds; keep the sidebar idle, then copy the console result';
})()
