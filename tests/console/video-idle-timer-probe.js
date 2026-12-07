/* AUD-08: paste in Zen Browser Console with no video source selected.
 * Reads existing counters twice over 60 seconds. It never starts or stops a
 * player. Paint wakeups are reported separately: they are not health-only.
 */
(() => {
  const api = window.ZentralVideoPreview;
  if (!api?.diagnostics) return 'AUD-08: preview diagnostics unavailable';
  const first = api.diagnostics();
  const fields = ['discoveryTimerTicks', 'visibilityTimerTicks', 'captionTimerTicks', 'paintWakeups'];
  if (fields.some(k => !Number.isFinite(first.performance?.[k])))
    return 'AUD-08: this build does not publish timer counters';
  setTimeout(() => {
    const last = api.diagnostics();
    if (fields.some(k => !Number.isFinite(last.performance?.[k]) || last.performance[k] < first.performance[k])) {
      console.log('AUD-08: counters unavailable or reset during sample');
      return;
    }
    const delta = name => last.performance[name] - first.performance[name];
    console.log('AUD-08: discovery=' + delta('discoveryTimerTicks') +
      ' visibility=' + delta('visibilityTimerTicks') + ' caption=' + delta('captionTimerTicks') +
      ' paintWakeups=' + delta('paintWakeups') + ' activeBefore=' + !!first.active +
      ' activeAfter=' + !!last.active + ' sourcesBefore=' + first.sources + ' sourcesAfter=' + last.sources +
      ' health=not separately measured (paint includes non-health work)');
  }, 60000);
  return 'AUD-08: measuring timer counters for 60 seconds; leave the window idle, then copy the result';
})()
