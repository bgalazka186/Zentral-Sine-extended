/* AUDIO ONLY vs THE FALLBACK — one paste, read-only.
 *
 * The owner: "when in audio only mode the feature does not find it automatically like it used
 * to". Which thing stops seeing the video depends on the renderer in use, and that is the one
 * thing this paste answers with numbers instead of a guess. It reads the published probe, so it
 * touches no pref, no tab, no player and prints no URL.
 *
 * HOW TO RUN IT (twice, the difference is the whole point):
 *   1. have the source tab playing, the preview card open, the picture showing -> paste, copy
 *      the RESULT A line;
 *   2. press the queue's ♪ (audio only) so the picture goes away -> paste again, copy RESULT B.
 * Then send both lines. A pass looks like: A and B report the same source.kind and B still has
 * preview.mode set (the picture merely hidden) — if B reports a different mode or a
 * fallbackReason, the mode switch is what loses the video, not discovery.
 */
(() => {
  const api = window.ZentralVideoPreview;
  if (!api?.audioOnlyProbe) return 'RESULT: no ZentralVideoPreview.audioOnlyProbe (old build)';
  const p = api.audioOnlyProbe();
  const fmt = (v) => (v === null || v === undefined ? '—' : String(v));
  const line = [
    'source=' + fmt(p.source?.kind) + (p.source?.paused ? '(paused)' : ''),
    'mode=' + fmt(p.preview?.mode),
    'requested=' + fmt(p.preview?.requested),
    'picture=' + (p.preview?.picture ? 'yes' : 'no'),
    'reason=' + (p.preview?.fallbackReason || '—'),
    'queue=' + (p.queue?.ready ? 'ready' : 'empty'),
    'enlarged=' + (p.enlarged ? 'yes' : 'no'),
    'yielded=' + (p.yielded ? 'yes' : 'no'),
    'card=' + (p.cardSize ? p.cardSize.w + '×' + p.cardSize.h : '—'),
  ].join(' ');
  return 'RESULT: ' + line;
})()
