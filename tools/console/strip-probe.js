/* What is drawn over the playing picture right now?
 *
 * Paste into the BROWSER console (Ctrl+Shift+J) while a video plays in the sidebar card.
 * It answers the owner's report — "stop and the back/forward buttons are still visible" —
 * with numbers instead of a screenshot: every ±10 s strip of the sidebar card and every
 * queue edge strip, whether it is hidden, its real box, the computed display/opacity of the
 * button and of its ::before glyph, and whether a pointer landing on the picture's left or
 * right edge would actually hit it. Copy the report with copy(RESULT).
 *
 * Read-only. Nothing is clicked, nothing is paused, no preference is changed.
 */
(() => {
  try {
  const side = document.getElementById('zentral-video-preview');
  const queue = document.getElementById('zentral-video-watch-queue');
  const lines = [];
  const say = (ok, text) => lines.push((ok === null ? '  · ' : ok ? '  ok ' : '  !! ') + text);

  if (!side) {
    console.log('RESULT: the sidebar video card is not mounted');
    return;
  }
  const yielded = side.hasAttribute('data-yielded-to-queue');
  const foreign = side.hasAttribute('data-foreign-player');
  const queueVisible = !!queue && !queue.hidden && queue.getBoundingClientRect().height > 8;
  console.log('sidebar card: yielded-to-queue = ' + yielded + ', foreign-player = ' + foreign +
    ', queue card on screen = ' + queueVisible);

  const describe = (button) => {
    const box = button.getBoundingClientRect();
    const own = getComputedStyle(button);
    const glyph = getComputedStyle(button, '::before');
    return {
      hidden: button.hidden,
      display: own.display,
      opacity: own.opacity,
      pointerEvents: own.pointerEvents,
      glyph: glyph.content,
      // The button's own text: « / » used to live here and painted over the picture.
      text: (button.textContent || '').trim(),
      opacityOk: own.opacity,
      box: [Math.round(box.left), Math.round(box.top), Math.round(box.width), Math.round(box.height)],
    };
  };
  // Is something painted over this strip? A strip that cannot be hit is the owner's
  // "not clickable": the play/pause layer used to sit above it.
  const covered = (button) => {
    const box = button.getBoundingClientRect();
    if (!box.width || !box.height) return 'no box';
    const hit = document.elementFromPoint(box.left + box.width - 6, box.top + box.height / 2);
    if (!hit) return 'nothing at that point';
    if (hit === button || button.contains?.(hit)) return '';
    return 'covered by ' + (hit.className || hit.localName || hit.id);
  };

  const sideStrips = [...side.querySelectorAll('.zentral-video-preview-picture > .zentral-video-preview-skip')];
  const edges = [...(queue?.querySelectorAll('.zvp-queue-edge') || [])];
  const live = (list) => list.filter((b) => {
    const d = describe(b);
    return !d.hidden && d.display !== 'none' && d.box[2] > 4 && d.box[3] > 4;
  });

  const line = (b) => '  ' + b.className + ' ' + JSON.stringify(describe(b));
  console.log('sidebar strips:');
  if (!sideStrips.length) console.log('  none in the picture');
  for (const b of sideStrips) console.log(line(b));
  console.log('queue edge strips:');
  if (!edges.length) console.log('  none');
  for (const b of edges) console.log(line(b));
  // A painted text arrow is a bug on its own: it is not hover-gated.
  for (const b of [...sideStrips, ...edges]) {
    const text = (b.textContent || '').trim();
    if (text) say(false, b.className + ' paints its own text ' + JSON.stringify(text) + ' (not hover-gated)');
  }

  // Who would a click on the picture's own left/right edge hit?
  const picture = side.querySelector('.zentral-video-preview-picture');
  const probe = (button, name) => {
    if (!button) { say(null, name + ' is not in this picture'); return; }
    const box = button.getBoundingClientRect();
    if (!box.width || !box.height) { say(true, name + ' has no box to hit'); return; }
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    const isStrip = !!hit && (hit.classList.contains('zentral-video-preview-skip') || hit.classList.contains('zvp-queue-edge'));
    say(!isStrip, name + ' centre hits ' + (hit ? (hit.id || hit.className || hit.localName) : 'nothing'));
  };

  // Ownership, not presence: the queue card may be on screen while the card still owns the
  // picture (an unloaded queue, a poster, a yielded-then-released slot).
  if (yielded) {
    const visible = live(sideStrips);
    say(visible.length === 0, visible.length + ' sidebar strip(s) are still drawn while the queue owns the picture');
    for (const b of visible) {
      const cls = b.className.replace('zentral-video-preview-skip ', '');
      say(false, cls + ' is drawn' + (covered(b) ? ' and ' + covered(b) : ' and hittable'));
    }
    if (picture) {
      for (const b of sideStrips.filter((x) => !x.hidden)) probe(b, b.className);
    }
  } else {
    say(null, 'the card owns the slot, so its strips belong on its own picture');
    const visible = live(sideStrips);
    say(visible.length <= 2, visible.length + ' sidebar strip(s) drawn (at most 2 expected)');
    say(edges.length === 0, edges.length + ' queue strip(s) while the queue is not on screen');
  }

  // Is the thing the owner calls "stop" still over the picture too?
  const hit = document.querySelector('.zentral-video-enlarge-hit');
  if (hit) {
    const box = hit.getBoundingClientRect();
    say(!(yielded && box.width > 4), 'the play/pause hit layer covers ' + Math.round(box.width) + '×' + Math.round(box.height));
  }

  const problems = lines.filter((l) => l.startsWith('  !!')).length;
  console.log(lines.join('\n'));
  console.log('RESULT: ' + (lines.length - problems) + ' ok, ' + problems + ' problems');
  } catch (error) {
    console.log('RESULT: probe failed — ' + (error && error.message));
  }
})();
