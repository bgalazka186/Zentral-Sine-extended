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

function world({ stage = { width: 300, height: 170 }, browser = { width: 484, height: 274 }, inline = '', zoom = 0.62, rows = 1 } = {}) {
  const el = (box, extra = {}) => ({ getBoundingClientRect: () => ({ left: 0, top: 0, ...box }), style: {}, ...extra });
  const buttons = Array.from({ length: 8 }, (_, i) => el({ width: 26, height: 26, top: i < 5 ? 0 : 26 }));
  const stageEl = el(stage, { querySelector: () => null });
  const browserEl = el(browser, {
    style: { width: inline },
    browsingContext: { fullZoom: zoom },
    contentDocument: null,
  });
  const controls = el({ width: 300, height: 26 }, { querySelectorAll: () => (rows === 1 ? buttons.slice(0, 5) : buttons) });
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
// It must stay read-only: the owner runs this while a video plays.
assert.ok(!/\.pause\(|\.play\(|setZoomForBrowser|SetBoolPref|setBoolPref/.test(src.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')),
  'the probe measures; it never plays, pauses or writes anything');
console.log('embed-geometry-snippet (4 passed)');
