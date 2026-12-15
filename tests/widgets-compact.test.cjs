'use strict';
// The alternative compact version of each widget: the space rules follow what the smallest card needs, the switches
// are real prefs wired everywhere a pref must be, and the styles stay attribute-only (no extra layout machinery).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createFakeSidebarHarness } = require('./helpers/fake-widgets-harness.cjs');
const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const src = read('additional/widgets/ZentralWidgets.uc.js');
const css = read('additional/widgets/ZentralWidgets.css');
const P = 'zen.workspace.zentral.widgets.';
let passed = 0;
const test = (name, fn) => { fn(); passed += 1; console.log('ok -', name); };
const { computeWidgetArea, planWidgetSpace } = createFakeSidebarHarness().core;
// 900px sidebar, 176px of chrome, so `tabs` decides the free height.
const area = (freeHeight, config) => computeWidgetArea(
  { sidebarWidth: 150, sidebarHeight: 900, otherChromeHeight: 176, tabsContentHeight: 724 - freeHeight, videoPlayerVisible: false },
  { enabled: true, activeWidgetCount: 1, maxHeightShare: 45, minFreeHeight: 140, tabsReservePx: 24, ...config });

test('without a compact card nothing moved: 90px free still hides the tray at the default floor', () => {
  const a = area(90, {});
  assert.equal(a.visible, false);
  assert.equal(a.reason, 'low-free-height');
});
test('with a compact card the tray shows as soon as that card fits, and hides only when it does not', () => {
  const fits = area(90, { anyCompact: true, smallestNeedPx: 20 });
  assert.equal(fits.visible, true, '90px free is room for a 20px card');
  assert.ok(fits.maxTrayHeight >= 25);
  const none = area(40, { anyCompact: true, smallestNeedPx: 20 });
  assert.equal(none.visible, false, '40px free leaves 16px after the tabs reserve: no card fits');
  assert.equal(none.reason, 'low-free-height');
});
test('a floor the owner set is never lowered by the compact version', () => {
  assert.equal(area(90, { anyCompact: true, smallestNeedPx: 20, minFreeHeight: 200 }).visible, false);
  assert.equal(area(260, { anyCompact: true, smallestNeedPx: 20, minFreeHeight: 200 }).visible, true);
});
test('the width rule is untouched, and 150px passes it', () => {
  assert.equal(area(300, { anyCompact: true, smallestNeedPx: 20 }).visible, true);
  const narrow = computeWidgetArea({ sidebarWidth: 110, sidebarHeight: 900, otherChromeHeight: 176, tabsContentHeight: 200 },
    { enabled: true, activeWidgetCount: 1, anyCompact: true, smallestNeedPx: 20 });
  assert.equal(narrow.reason, 'narrow-sidebar');
});
test('the card planner uses each widget\'s own need, so small cards are not dropped for a size they no longer have', () => {
  const defs = [{ id: 'clock' }, { id: 'date' }];
  const plan = planWidgetSpace(defs, { priority: [], scroll: [] }, { pressure: true, maxHeight: 36, minHeight: 48, needs: { clock: 20, date: 16 } });
  assert.deepEqual([...plan.visible], ['clock', 'date']);
  const normal = planWidgetSpace(defs, { priority: [], scroll: [] }, { pressure: true, maxHeight: 36, minHeight: 48 });
  assert.deepEqual([...normal.visible], [], 'the same space holds neither card at the normal size');
});
test('every widget has its own opt-in switch, declared once and wired everywhere a pref must be', () => {
  for (const [id, pref] of [['clock', 'clock.compact'], ['date', 'date.compact'], ['weather', 'weather.compact']]) {
    assert.match(src, new RegExp(`id: "${id}"[\\s\\S]{0,400}compactPref: WIDGET_PREFS\\.${id.toUpperCase()}_COMPACT`));
    assert.match(src, new RegExp(`${id.toUpperCase()}_COMPACT: "${P.replace(/\./g, '\\.')}${pref.replace('.', '\\.')}"`));
    assert.match(src, new RegExp(`WIDGET_PREFS\\.${id.toUpperCase()}_COMPACT,\\n      \\]\\) \\{|WIDGET_PREFS\\.${id.toUpperCase()}_COMPACT,`), 'watched');
    const schema = JSON.parse(read('additional/widgets/settings.json')).schema.find(item => item.property === P + pref);
    assert.ok(schema, `${pref} is in the settings`);
    assert.equal(schema.type, 'checkbox');
    assert.equal(schema.defaultValue, false, 'opt-in');
    assert.ok(read('additional/widgets/standalone.json').includes(`"${P}${pref}"`), 'standalone preference order');
    assert.ok(read('extension/settings/layout.json').includes(`"${P}${pref}"`), 'settings layout');
    assert.ok(read('additional/widgets/preferences.json').includes(`${P}${pref}`), 'generated Sine preferences');
  }
});
test('a switch change reaches the layout pass: it is in the cheap key and not a polled value', () => {
  assert.match(src, /isWidgetCompact\(d\) \? 1 : 0\)\)\.join\(""\)/, 'part of the layout input key');
  assert.match(src, /setAttr\(mounted\.card, "data-zw-compact"/, 'written only when it differs');
  assert.match(src, /setAttr\(tray, "data-zw-compact"/);
  assert.ok(!/setInterval/.test(src));
});
test('the styles are attribute-only, win over the density rules, and add no layering', () => {
  const block = css.slice(css.indexOf('ALTERNATIVE COMPACT VERSION')).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[^{]*?(?=#zentral-sidebar-widgets)/, '');
  const rules = block.match(/[^{}]+\{[^}]*\}/g) || [];
  assert.ok(rules.length > 40);
  for (const rule of rules) {
    const selector = rule.slice(0, rule.indexOf('{'));
    assert.match(selector, /data-zw-compact/, `scoped to the switch: ${selector.trim().slice(0, 80)}`);
    assert.ok(!/:has\(|:nth-|\*/.test(selector), 'no expensive selector');
    for (const decl of rule.slice(rule.indexOf('{') + 1, -1).split(';').map(x => x.trim()).filter(Boolean))
      assert.match(decl, /!important$/, `forced like the rest of the sheet: ${decl}`);
  }
  assert.ok(!/z-index|animation|transition|filter|backdrop/.test(block), 'nothing that costs a frame');
  assert.match(block, /\.zw-date-badge \{ display: none/);
  assert.match(block, /font-size: 8px/);
});
console.log(`widgets-compact (${passed} passed)`);
