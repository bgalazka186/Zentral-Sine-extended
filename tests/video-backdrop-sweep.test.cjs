'use strict';
/* N07: a `backdrop-filter` is recomputed whenever what is BEHIND the element changes. On a surface that moves with a gesture, or that
 * sits over the playing video, that is every frame. The video CSS had three: the sidebar card (static: its backdrop is the sidebar),
 * the Big header (its backdrop changes while the Big window is dragged or resized) and the controls dock (over the playing video).
 * This pins the decision for each, and makes a FOURTH one a decision somebody has to write down here. Pure CSS text. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const css = fs.readFileSync('additional/video/ZentralVideoPreview.css', 'utf8');
const rules = [...css.matchAll(/([^{}@]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1].replace(/\/\*[\s\S]*?\*\//g, '').trim(), body: m[2] }));

const filterOf = (r) => (/(?<!-webkit-)backdrop-filter\s*:\s*([^;}]+)/.exec(r.body) || [])[1]?.trim();
const blurred = rules.filter((r) => { const v = filterOf(r); return v && v !== 'none'; });
// The reviewed list: every element with a blur, and why it is allowed.
const REVIEWED = [
  ['#zentral-video-watch-queue:not([data-enlarged])', 'the sidebar card: its backdrop is the sidebar, which does not change while the card stays put'],
  ['.zvp-card-head', 'the Big header: allowed at rest; switched off while the window moves (checked below)'],
];
assert.equal(blurred.length, REVIEWED.length, 'exactly the reviewed blurs exist: ' + blurred.map((r) => r.selector.slice(-60)).join(' | '));
for (const [needle, why] of REVIEWED) assert.ok(blurred.some((r) => r.selector.includes(needle)), 'reviewed: ' + needle + ' (' + why + ')');

// The dock over the playing video has NO blur in any state (its hover rule keeps the background and radius).
const dock = rules.filter((r) => /zvp-queue-fullscreen-dock:is\(:hover/.test(r.selector));
assert.ok(dock.length >= 1);
for (const r of dock) assert.ok([undefined, 'none'].includes(filterOf(r)), 'the dock over the video is not blurred: ' + r.selector.slice(-60));
assert.ok(dock.some((r) => /border-radius:\s*8px/.test(r.body) && /background:/.test(r.body)), 'and it keeps its background and shape');

// The Big header's blur is OFF while the window is being dragged or resized.
const moving = rules.find((r) => /\[data-big-moving\][^{]*\.zvp-card-head/.test(r.selector));
assert.ok(moving, 'a rule for the moving state exists');
assert.equal(filterOf(moving), 'none');
// ...and it is at least as specific as the rule that turns the blur on, or it would lose.
// CSS specificity as a (ids, classes+attributes+pseudo-classes, elements) tuple; `:not(x)` counts as x, `::pseudo-elements` as elements.
const spec = (sel) => {
  const s = sel.replace(/:not\(([^)]*)\)/g, ' $1 ');
  const ids = (s.match(/#[\w-]+/g) || []).length;
  const classes = (s.match(/\.[\w-]+|\[[^\]]*\]|(?<!:):(?!:)[a-z-]+/g) || []).length;
  return [ids, classes];
};
const outranks = (a, b) => a[0] > b[0] || (a[0] === b[0] && a[1] >= b[1]);
const on = blurred.find((r) => r.selector.includes('.zvp-card-head'));
assert.ok(outranks(spec(moving.selector), spec(on.selector)), 'the moving rule is not out-ranked by the rule that enables the blur: ' + JSON.stringify([spec(moving.selector), spec(on.selector)]));
assert.ok(css.indexOf(moving.selector) > css.indexOf(on.selector), 'and comes after it (equal specificity: the later one wins)');
// The attribute the rule keys on is the one the drag really sets.
const preview = fs.readFileSync('additional/video/ZentralVideoPreview.uc.js', 'utf8');
assert.match(preview, /watchCard\??\.setAttribute\('data-big-moving'/, 'the drag sets data-big-moving');
console.log('video-backdrop-sweep (4 groups passed)');
