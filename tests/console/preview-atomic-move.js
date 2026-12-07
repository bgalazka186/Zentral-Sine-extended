/* AUD-16: paste in Zen's Browser Console with the live preview enlarged.
 * Paste once with the sidebar open and again after hiding it. This reads only;
 * it does not open, move, close or start any player. Report whether playback
 * is visibly advancing yourself: computed style cannot prove video playback.
 */
(() => {
  const card = document.getElementById('zentral-video-preview');
  if (!card) {
    const text = 'AUD-16 preview: card=missing playback=not measured';
    console.log(text);
    return text;
  }
  const browser = card.querySelector('browser');
  const blockers = [];
  for (let node = card; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse')
      blockers.push((node.id || node.localName || '?') + ':' + style.display + '/' + style.visibility);
  }
  const rect = card.getBoundingClientRect();
  const visible = blockers.length === 0 && rect.width > 0 && rect.height > 0;
  const text = 'AUD-16 preview: enlarged=' + card.hasAttribute('data-enlarged') +
    ' receiver=' + (browser ? 'present' : 'missing') +
    ' callback=' + (browser ? typeof browser.connectedMoveCallback : 'missing') +
    ' parent=' + (card.parentNode?.id || card.parentNode?.localName || '(none)') +
    ' visible=' + visible + ' blockers=' + (blockers.join(',') || 'none') +
    ' playback=not measured (please report whether the picture plays)';
  console.log(text);
  return text;
})()
