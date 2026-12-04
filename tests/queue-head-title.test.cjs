'use strict';
/* THE QUEUE HEADER: a long title must never break "1/1" into one character per line.
 *
 * The owner: "if title is too long 1/1 can get vertical like 1 / 1 — just make 1/1 always be
 * visible and take all the place it wants and the title should adjust".
 *
 * The header is a flex row of two items. With `flex-shrink: 1` and no `white-space` the
 * position span is a legal target for the squeeze, and once it is narrower than one glyph it
 * wraps character by character. This test performs that arithmetic on the real declarations
 * instead of trusting the stylesheet's comment: the position must be `flex: 0 0 auto` AND
 * `nowrap`, and the title must be the shrinkable one.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const css = fs.readFileSync(path.join(__dirname, '..', 'additional', 'video', 'ZentralVideoPreview.css'), 'utf8');

/**
 * Declarations of the rule whose selector list contains `needle`, as a map.
 * `exact` opts into the plain rule: a later `[hidden] { display: none }` override is real CSS
 * and must not be mistaken for the layout rule this file is about.
 */
function rule(needle, { exact = false, first = false } = {}) {
  const out = {};
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  let last = null;
  while ((m = re.exec(css))) {
    if (!m[1].includes(needle)) continue;
    // Skip empty blocks (`selector[hidden] { }` above): they declare no layout, and taking
    // the last match blindly made every lookup in this file silently empty.
    if (!m[2].trim()) continue;
    if (exact && /\[/.test(m[1].slice(m[1].indexOf(needle) + needle.length))) continue;
    if (first && last) break;
    last = {};
    for (const decl of m[2].split(';')) {
      const i = decl.indexOf(':');
      if (i < 0) continue;
      last[decl.slice(0, i).trim()] = decl.slice(i + 1).trim();
    }
  }
  return last || out;
}

const meta = rule('.zvp-card-head .zvp-card-meta');
const title = rule('.zvp-queue-title', { exact: true });

// ---- the position: it takes the room it needs and nothing may squeeze it --------------------
assert.ok(meta['flex'], 'the header position states its flex behaviour');
{
  /**
   * The squeeze, as a browser does it: every item that may shrink (flex-shrink > 0) gives up
   * width in proportion to its basis, and an item whose content cannot wrap just overflows;
   * an item that CAN wrap (white-space not nowrap) wraps at the width it is left with, and
   * below one glyph that is one character per line -- the owner's "1 / 1".
   */
  function render(decl, available, natural) {
    const [grow = '0', shrink = '1', basis = 'auto'] = String(decl).split(/\s+/);
    const wants = basis === 'auto' ? natural : basis;
    const canShrink = Number(shrink) > 0;
    const width = canShrink ? Math.max(0, Math.min(wants, available)) : wants;
    const wraps = decl.__nowrap !== true;
    return { width, lines: wraps ? Math.max(1, Math.ceil(natural / Math.max(1, width))) : 1 };
  }
  const natural = 24; // "1/10" at 10 px system-ui, generous
  const available = 8; // what a 300 px card leaves after a long title claims its share
  // Old CSS: the meta had no flex and no nowrap, so it was squeezed to 8 px and wrapped.
  const oldRendered = render(Object.assign('1 1 auto', {}), available, natural);
  assert.ok(oldRendered.lines > 1, 'the old shape really does wrap: ' + oldRendered.lines + ' lines');

  const now = Object.assign(render(meta['flex'], available, natural), {
    nowrap: meta['white-space'] === 'nowrap',
    overflowVisible: meta['overflow'] !== 'hidden',
  });
  assert.equal(now.lines, 1, 'the position never wraps, even when there is no room for the title');
  assert.equal(now.width, natural, 'it keeps its natural width: it is not shrunk at all');
  assert.ok(now.nowrap, 'white-space: nowrap is what makes the one line a promise');
  assert.ok(now.overflowVisible, 'and it is not clipped to a sliver of itself');
}
console.log('ok - a long title cannot squeeze "1/1" into one character per line');

// ---- the title: it is the item that gives ---------------------------------------------------
assert.match(title['flex'] || '', /^1 1 /, 'the title is the flexible item');
assert.equal(title['min-width'], '0', 'min-width: 0 is what lets a flex item shrink below its content');
assert.equal(title['text-overflow'], 'ellipsis', 'it truncates rather than overflows the card');
assert.equal(title['white-space'], 'nowrap', 'and stays on one line');
console.log('ok - the title truncates, so the position can keep its room');

// ---- the two together: the header stays one line --------------------------------------------
{
  // The rule that lays the header out is the shared `:is(preview, queue) .zvp-card-head` one;
  // the queue's own rule only adds order and padding. Read the effective value, not the
  // queue-only block, or this asserts undefined and passes for the wrong reason.
  const head = rule(') .zvp-card-head', { first: true });
  assert.equal(head['display'], 'flex', 'the header is the flex row this file reasons about');
  assert.equal(head['flex-wrap'], undefined, 'it never becomes a second line');
  assert.equal(head['align-items'], 'baseline', 'both items sit on one baseline');
}
console.log('ok - the header is one line by construction');

// ---- the regression this file exists for ----------------------------------------------------
{
  // Assert the pair, not one half: `flex: 0 0 auto` with wrapping still wraps once the card is
  // narrower than the token, and `nowrap` with shrink:1 still gets a sliver and clips.
  const both = meta['flex']?.startsWith('0 0') && meta['white-space'] === 'nowrap';
  assert.ok(both, 'fixed size AND nowrap: either one alone still leaves the owner\'s 1 / 1');
}
console.log('ok - neither half of the fix passes on its own');

console.log('queue-head-title (5 passed)');
