/* WHAT THE EMBED ACTUALLY MEASURES — one paste, read-only.
 *
 * The owner, twice now, has described the same thing in different words: "the video is larger
 * and cut off by our window". That is a measurement, not a matter of taste, so this prints the
 * four numbers that decide it:
 *
 *   stage   the box we gave the player (clips anything bigger)
 *   browser the <browser> element: bigger than the stage means the old size is still applied
 *   zoom    the child document's zoom: YouTube's own buttons are drawn at this scale
 *   video   the provider's <video> as drawn, versus the stage, so "cut off" is arithmetic
 *
 * HOW TO RUN IT: have the queue card on screen, embedded video selected, and paste this in the
 * Browser Console (Ctrl+Shift+J). Run it twice if you like: before and after pressing ⚙, so the
 * two surfaces are comparable. It changes nothing — no pref, no player, no URL.
 */
(() => {
  const out = [];
  const say = (ok, text) => out.push((ok ? '  ok ' : '  !! ') + text);
  const queue = document.getElementById('zentral-video-watch-queue');
  if (!queue) {
    console.log('RESULT: no #zentral-video-watch-queue on screen');
    return 'RESULT: no queue card';
  }
  const stage = queue.querySelector('.zvp-queue-stage');
  const browser = queue.querySelector('browser');
  const stageBox = stage?.getBoundingClientRect?.();
  const browserBox = browser?.getBoundingClientRect?.();
  const round = (n) => Math.round(n);
  const size = (b) => (b ? round(b.width) + '×' + round(b.height) : 'absent');

  say(!!stage && !!browser, 'stage ' + size(stageBox) + ', browser element ' + size(browserBox));

  // 1. the browser element must not exceed the stage: that is the enlargement, and the stage's
  //    `overflow: hidden` is what cuts it. A 1-2 px rounding difference is not a problem.
  const inside = !!(stageBox && browserBox) &&
    browserBox.width <= stageBox.width + 2 && browserBox.height <= stageBox.height + 2;
  say(inside, inside
    ? 'the browser fits inside the stage'
    : 'the browser is LARGER than the stage by ' + (browserBox && stageBox
        ? round(browserBox.width - stageBox.width) + '×' + round(browserBox.height - stageBox.height) + ' px'
        : '?') + ' — the stage clips it: that is the picture cut off');

  // 2. an inline size is the signature of the old 1/zoom enlargement; CSS should own this.
  const inline = browser?.style?.width || browser?.style?.height || '';
  say(!inline, inline ? 'the browser carries an inline size: "' + inline + '" (old enlargement)'
    : 'no inline size on the browser: geometry is CSS\'s');

  // 3. the zoom, and whether it is doing its job.
  let zoom = null;
  try { zoom = browser?.browsingContext?.fullZoom ?? null; } catch (_) {}
  say(zoom === null || zoom < 0.95, 'embed zoom ' +
    (zoom === null ? 'unreadable' : Math.round(zoom * 100) + '%') +
    ' (YouTube\'s own buttons are drawn at this size; 100% is why they were too big)');

  // 4. the provider\'s own <video>, as drawn. This is the number the owner actually sees.
  let video = null;
  try { video = browser?.contentDocument?.querySelector('video') || null; } catch (_) {}
  if (video) {
    const videoBox = video.getBoundingClientRect();
    const scale = zoom || 1;
    const drawn = { w: videoBox.width * scale, h: videoBox.height * scale };
    say(drawn.w <= (stageBox?.width || Infinity) + 2,
      'the provider video draws ' + round(drawn.w) + '×' + round(drawn.h) + ' px into a ' +
      round(stageBox?.width || 0) + '×' + round(stageBox?.height || 0) + ' stage' +
      (drawn.w > (stageBox?.width || Infinity) + 2 ? ' — wider than the stage: cut off' : ''));
  } else {
    say(true, 'the provider video is not reachable from here (cross-process); the element size is the check');
  }

  // 5. one row, per the owner\'s rule: the toolbar must never be two rows at any width.
  const controls = queue.querySelector('.zvp-queue-controls');
  if (controls) {
    // Hidden controls are not a row. They report top 0 and were counted as one, which is why
    // this said "2 rows" for a single row with one `hidden` button in it.
    const buttons = [...controls.querySelectorAll('button')]
      .filter((b) => !b.hidden && (b.getClientRects ? b.getClientRects().length > 0 : true));
    const rows = new Set(buttons.map((b) => round(b.getBoundingClientRect().top))).size;
    const tallest = round(Math.max(0, ...buttons.map((b) => b.getBoundingClientRect().height)));
    say(rows <= 1, buttons.length + ' controls in ' + rows + ' row(s), tallest ' + tallest + ' px');
  }

  const problems = out.filter((line) => line.startsWith('  !!')).length;
  console.log(out.join('\n'));
  return 'RESULT: ' + (out.length - problems) + ' ok, ' + problems + ' problems';
})()
