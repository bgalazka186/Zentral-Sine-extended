'use strict';
/* tools/console/embed-geometry.js measures the owner's report — "you made the embedded video
 * larger and cut off by our window" — because that report is arithmetic, not taste: the
 * <browser> element versus the stage that clips it.
 *
 * Replayed against the broken shape (the 1/zoom enlargement this tree shipped) and the fixed
 * one, so the probe provably tells them apart.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'tools', 'console', 'embed-geometry.js'), 'utf8');

function world({ stage = { width: 300, height: 170 }, browser = { width: 484, height: 274 }, inline = '', zoom = 0.62, rows = 1, hiddenButtons = 0, moreOpen = false, extraWrap = false } = {}) {
  const el = (box, extra = {}) => ({ getBoundingClientRect: () => ({ left: 0, top: 0, ...box }), style: {}, ...extra });
  // A `display: none` button reports top 0 and no client rects, while the visible row sits at
  // the container's real offset (40 here). That difference IS the phantom row: counting every
  // button mixes 0 (hidden) with 40 (row one) and reports two. Putting the hidden ones at the
  // same top as the visible row, as this fixture first did, cannot show the bug at all.
  const buttons = Array.from({ length: 8 }, (_, i) => {
    const hidden = i < hiddenButtons;
    const top = hidden ? 0 : i < hiddenButtons + 5 ? 40 : 66;
    return el({ width: 26, height: 26, top }, {
      hidden,
      getClientRects: () => (hidden ? [] : [{}]),
    });
  });
  const stageEl = el(stage, { querySelector: () => null });
  const browserEl = el(browser, {
    style: { width: inline },
    browsingContext: { fullZoom: zoom },
    contentDocument: null,
  });
  // `rows: 1` models a single row AFTER the hidden ones are dropped: five visible buttons plus
  // as many hidden ones as the case asks for. Passing only five buttons total made the
  // hidden-button assertion vacuous -- there was never a hidden button in the set.
  const extra = { hidden: !moreOpen };
  if (moreOpen) {
    for (const button of buttons.slice(5)) button.closest = (sel) => sel === '.zvp-queue-row-extra' ? extra : null;
    if (extraWrap) buttons[7].getBoundingClientRect = () => ({ left: 0, top: 92, width: 26, height: 26 });
  }
  const controls = el({ width: 300, height: 26 }, {
    querySelector: (sel) => sel === '.zvp-queue-row-extra' ? extra : null,
    querySelectorAll: () => (rows === 1 ? buttons.slice(0, hiddenButtons + 5) : buttons),
  });
  const queue = { querySelector: (sel) => (sel === '.zvp-queue-stage' ? stageEl : sel === 'browser' ? browserEl : sel === '.zvp-queue-controls' ? controls : null) };
  const lines = [];
  const document = { getElementById: (id) => (id === 'zentral-video-watch-queue' ? queue : null) };
  const console = { log: (...a) => lines.push(a.join(' ')) };
  const result = String(vm.runInNewContext(src, { document, console }));
  return { lines: lines.join('\n'), result };
}

// The bug as shipped: box grown by 1/zoom, so it is 1.6x the stage and the stage clips it.
{
  const { lines } = world();
  assert.match(lines, /the browser is LARGER than the stage by 184×104 px/, lines);
  assert.match(lines, /the stage clips it/, 'the verdict names what the owner sees');
  console.log('ok - an enlarged, clipped embed is reported as larger than its stage');
}
// The fix: same stage, same zoom, box owned by CSS.
{
  const { lines, result } = world({ browser: { width: 300, height: 170 } });
  assert.match(lines, /the browser fits inside the stage/);
  assert.doesNotMatch(lines, /LARGER than the stage/);
  assert.match(lines, /no inline size on the browser/);
  assert.match(lines, /embed zoom 62%/);
  assert.match(lines, /1 row\(s\), tallest 26 px/);
  assert.match(result, /^RESULT: \d+ ok, 0 problems$/, result);
  console.log('ok - a fitted embed passes, and names the zoom that made the buttons clickable');
}
// An inline size left over from the old build is called out by itself, even when it fits today.
{
  const { lines } = world({ browser: { width: 300, height: 170 }, inline: '161.29032%' });
  assert.match(lines, /carries an inline size: "161\.29032%"/, lines);
  console.log('ok - a leftover inline enlargement is named even when the box currently fits');
}
// Never wrapping is measured, not assumed.
{
  const { lines } = world({ browser: { width: 300, height: 170 }, rows: 2 });
  assert.match(lines, /controls in 2 row\(s\)/);
  console.log('ok - a second row is measured as a second row');
}
// The owner's task 0 explicitly allows the optional More row, but only that row.
{
  const { lines, result } = world({ browser: { width: 300, height: 170 }, rows: 2, moreOpen: true });
  assert.match(lines, /controls in 2 row\(s\)/, 'both rows are still measured');
  assert.match(result, /^RESULT: \d+ ok, 0 problems$/, 'an intentional More row is not a wrapping defect');
  console.log('ok - explicit More row is not reported as accidental wrapping');
  const broken = world({ browser: { width: 300, height: 170 }, rows: 2, moreOpen: true, extraWrap: true });
  assert.match(broken.result, /1 problems$/, 'a third row still fails the wrapping check');
}
// A hidden control is not a row. It reports top 0, so counting every button made a single row
// with one hidden button read as "2 rows" -- the owner was told the toolbar wrapped when it did
// not, and the earlier queue-triage paste even named the hidden one ("hidden: Uśpij oryginalną
// kartę"). Hidden buttons must be excluded from the count AND still be reported as hidden.
{
  const { lines } = world({ browser: { width: 300, height: 170 }, rows: 1, hiddenButtons: 1 });
  assert.match(lines, /\d+ controls in 1 row\(s\)/, lines);
  assert.doesNotMatch(lines, /controls in 2 row\(s\)/, lines);
  console.log('ok - a hidden control does not create a phantom second row');
}
// It must stay read-only: the owner runs this while a video plays.
assert.ok(!/\.pause\(|\.play\(|setZoomForBrowser|SetBoolPref|setBoolPref/.test(src.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')),
  'the probe measures; it never plays, pauses or writes anything');
console.log('embed-geometry-snippet (5 passed)');
