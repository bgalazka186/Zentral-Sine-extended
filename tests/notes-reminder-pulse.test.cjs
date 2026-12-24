'use strict';
/* N06: a due or follow-up reminder card pulsed by animating its OWN `border-color` and `box-shadow`, which repaints the card on every
 * frame for as long as it is on screen (a due reminder can stay for hours). The pulse is now drawn by an `::after` pseudo-element that
 * changes only `opacity`, which the compositor runs on its own layer. This pins: no infinite animation of a repainting property is left
 * on these cards, the keyframes touch nothing but opacity, level 1 and reduced motion switch the pseudo-element off, the corner layout
 * stays still, and the idle audit tells the two kinds apart. Pure CSS text, no Gecko. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { audit } = require('../tools/audit-idle.cjs');

const css = fs.readFileSync('additional/notes/ZentralNotes.css', 'utf8');
const hardcore = fs.readFileSync('extension/performance/ZentralHardcoreEffects.css', 'utf8');
const rules = [...css.matchAll(/([^{}@]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1].trim(), body: m[2] }));
const keyframes = (name) => {
  const m = new RegExp('@keyframes\\s+' + name + '\\s*\\{([^@]*?\\})\\s*\\}').exec(css) || new RegExp('@keyframes\\s+' + name + '\\s*\\{(.*?\\})\\s*\\}', 's').exec(css);
  assert.ok(m, name + ' exists'); return m[1];
};

// 1. No rule that matches the CARD ITSELF animates it any more.
for (const r of rules) {
  if (/\.zn-reminder-card/.test(r.selector) && !/::after/.test(r.selector) && !/@media/.test(r.selector)) {
    assert.ok(!/\banimation\s*:\s*(?!none)/.test(r.body), 'the card itself is not animated: ' + r.selector);
  }
}
// 2. The keyframes change ONLY opacity.
for (const name of ['zn-reminder-due-accent', 'zn-reminder-calm-accent']) {
  const props = [...new Set([...keyframes(name).matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]))];
  assert.deepEqual(props, ['opacity'], name + ' animates opacity and nothing that repaints');
}
// 3. The pseudo-element carries the animation, is invisible at rest, never takes the pointer, and sits over the card's own border.
for (const [selector, frames] of [['[data-stage="due"]::after', 'zn-reminder-due-accent'], ['[data-stage="followup"]::after', 'zn-reminder-calm-accent']]) {
  const r = rules.find((x) => x.selector.includes('.zn-reminder-card' + selector));
  assert.ok(r, selector + ' is styled');
  assert.match(r.body, new RegExp('animation:\\s*' + frames + '\\b[^;]*infinite'));
  assert.match(r.body, /opacity:\s*0\b/, 'invisible at rest'); assert.match(r.body, /pointer-events:\s*none/); assert.match(r.body, /position:\s*absolute/);
  assert.match(r.body, /inset:\s*-\d/, 'drawn over the border, outside the padding box');
  assert.match(r.body, /content:\s*""/);
}
// 4. The cards that host the pseudo-element are positioned (it would otherwise anchor to a far ancestor).
for (const sel of ['.zn-reminder-card[data-stage="due"],', '.zn-reminder-card[data-stage="followup"] {']) {
  const i = css.indexOf(sel); assert.ok(i >= 0, sel);
  assert.match(css.slice(i, css.indexOf('}', i)), /position:\s*relative/, sel + ' is position: relative');
}
// 5. Corner layout stays still; reduced motion and level 1 switch the pseudo-element off too.
assert.match(css, /\.zn-reminder-card\[data-layout="corner"\]::after \{ animation: none; opacity: 0; \}/);
const reduced = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?\})\s*\}/.exec(css.slice(css.indexOf('zn-reminder-calm-accent')))[1];
for (const s of ['[data-stage="due"]::after', '[data-layout="large"]::after', '[data-layout="centred"]::after', '[data-stage="followup"]::after']) assert.ok(reduced.includes(s), 'reduced motion: ' + s);
assert.match(reduced, /animation:\s*none/);
// The generated sheet carries no source comments: read the rules themselves.
const levelOne = [...hardcore.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, , body]) => /animation:\s*none\s*!important/.test(body))
  .map(([, selectors]) => selectors).join(',');
for (const s of ['[data-stage="due"]::after', '[data-layout="large"]::after', '[data-stage="followup"]::after']) assert.ok(levelOne.includes(s), 'level 1: ' + s);
// 6. The idle audit now tells a compositor-only infinite animation (opacity/transform) from one that repaints.
const findings = audit();
const reminder = findings.filter((f) => f.kind === 'infinite-animation' && /zn-reminder-card/.test(f.what));
assert.equal(reminder.length, 2, 'both pseudo-element pulses are reported');
assert.ok(reminder.every((f) => f.severity === 1 && /opacity\/transform/.test(f.why)), 'as the cheap kind, with the reason');
assert.ok(!findings.some((f) => f.kind === 'infinite-animation' && f.severity === 3 && /reminder/.test(f.what + f.why)), 'and none of the expensive kind');
console.log('notes-reminder-pulse (6 groups passed)');
