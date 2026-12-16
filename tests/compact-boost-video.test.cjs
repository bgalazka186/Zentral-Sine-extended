'use strict';
// The alternative compact version of the Boost tile and the Video cards: opt-in prefs wired everywhere a pref must be,
// one attribute written only when it differs, and styles that are attribute-scoped and cost no extra layout machinery.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { functionBlock } = require('./helpers/source-blocks.cjs');
const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
let passed = 0;
const test = (name, fn) => { fn(); passed += 1; console.log('ok -', name); };
const BOOST = 'zen.workspace.zentral.boost.widget_compact';
const VIDEO = 'zen.workspace.zentral.video_preview.alt_compact';

function wired(pref, settingsFile, preferencesFile) {
  const schema = JSON.parse(read(settingsFile)).schema.find(item => item.property === pref);
  assert.ok(schema, `${pref} is in the settings`);
  assert.equal(schema.type, 'checkbox');
  assert.equal(schema.defaultValue, false, 'opt-in');
  assert.ok(read('extension/settings/layout.json').includes(`"${pref}"`), 'settings layout');
  assert.ok(read(preferencesFile).includes(pref), 'generated Sine preferences');
  assert.ok(read('extension/settings/i18n/pl.json').includes(schema.label), 'Polish label');
}
function scoped(css, marker, attr) {
  const block = css.slice(css.indexOf(marker)).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[^{]*?(?=[#.:@])/, '');
  const rules = block.match(/[^{}]+\{[^}]*\}/g) || [];
  assert.ok(rules.length > 10, 'the block has rules');
  for (const rule of rules) {
    const selector = rule.slice(0, rule.indexOf('{'));
    assert.ok(selector.includes(attr) || selector.includes('@container'), `scoped to the switch: ${selector.trim().slice(0, 90)}`);
    assert.ok(!/:has\(|:nth-/.test(selector), 'no expensive selector');
  }
  assert.ok(!/z-index|animation|transition|filter|backdrop|@keyframes/.test(block), 'nothing that costs a frame');
  return block;
}

test('Boost: an opt-in pref, read by the tile through one option and one observer, written only when it differs', () => {
  wired(BOOST, 'additional/boost/settings.json', 'additional/boost/preferences.json');
  const main = read('additional/boost/ZentralBoost.uc.js');
  const widget = read('additional/boost/ZentralBoostWidget.js');
  assert.ok(main.includes(`WIDGET_COMPACT: "${BOOST}"`));
  assert.match(main, /isCompact: \(\) => prefBool\(PREF\.WIDGET_COMPACT, false\)/);
  assert.match(main, /observeCompactChange: \(callback\)/);
  assert.match(widget, /if \(root\.getAttribute\?\.\("data-zbw-compact"\) !== next\) root\.setAttribute\("data-zbw-compact", next\)/);
  assert.match(widget, /adapter\.observeCompactChange\(onCompactPreference\)[\s\S]{0,120}cardReleases\.push\(release\)/, 'released with the card');
  const sync = widget.slice(widget.indexOf('function syncCompact()'), widget.indexOf('function onCompactPreference()'));
  assert.ok(sync.length > 100 && !/setInterval|setTimeout|setTimer|getBoundingClientRect|offsetHeight/.test(sync), 'no timer and no measuring');
});
test('Boost: the styles shrink the tile to two short lines and keep four actions on one row at any width', () => {
  const block = scoped(read('additional/boost/ZentralBoostWidget.css'), 'ALTERNATIVE COMPACT VERSION', 'data-zbw-compact');
  assert.match(block, /repeat\(4, minmax\(0, 1fr\)\)/);
  assert.match(block, /height: 16px !important/);
  assert.match(block, /border-width: 0/);
});
test('Video: an opt-in pref, applied to both cards by one function that only writes a changed attribute', () => {
  wired(VIDEO, 'additional/video/settings.json', 'additional/video/preferences.json');
  assert.ok(read('additional/video/standalone.json').includes(`"${VIDEO}"`));
  const main = read('additional/video/ZentralVideoPreview.uc.js');
  assert.ok(main.includes(`const COMPACT_STYLE_PREF = "${VIDEO}"`));
  const writes = [];
  const card = (initial) => ({ initial, getAttribute: () => card.state[initial], setAttribute: (n, v) => { writes.push([initial, n, v]); card.state[initial] = v; } });
  card.state = {};
  const box = { getAttribute: (n) => card.state.box, setAttribute: (n, v) => { writes.push(['box', n, v]); card.state.box = v; } };
  const queue = { getAttribute: (n) => card.state.queue, setAttribute: (n, v) => { writes.push(['queue', n, v]); card.state.queue = v; } };
  let on = false;
  const ctx = { COMPACT_STYLE_PREF: VIDEO, COMPACT_AUTO_PREF: VIDEO + '_auto', box, watchCard: queue,
    Services: { prefs: { getBoolPref: (pref) => (pref === VIDEO ? on : false) } } };
  const apply = vm.runInNewContext('let videoAutoCompact = false;\n' + functionBlock(main, 'videoCompactMode').text + '\n' +
    functionBlock(main, 'applyCompactStyle').text + '\napplyCompactStyle', ctx);
  apply(); apply();
  assert.deepEqual(writes.map(w => w[2]), ['false', 'false'], 'each card written once, then left alone');
  on = true; apply(); apply();
  assert.deepEqual(writes.slice(2).map(w => w[2]), ['true', 'true']);
  ctx.watchCard = null; on = false; apply();
  assert.equal(writes.length, 5, 'a missing queue card is skipped, the preview card still follows');
  assert.match(main, /addObserver\(COMPACT_STYLE_PREF, onCompactStylePref\)/);
  assert.match(main, /removeObserver\(COMPACT_STYLE_PREF, onCompactStylePref\)/);
  assert.match(main, /watchCard\.id = 'zentral-video-watch-queue';\n\s+applyCompactStyle\(\);/, 'a queue card built later gets the look at once');
  assert.match(read('additional/video/controllers/ZentralVideoSidebar.js'), /deps\.applyCompactStyle\?\.\(\)/);
});
test('Video: the styles leave the Big view alone and add no layering or animation', () => {
  const block = scoped(read('additional/video/ZentralVideoPreview.css'), 'ALTERNATIVE COMPACT VERSION (opt-in: video_preview', 'data-zvp-compact');
  for (const rule of block.match(/[^{}]+\{[^}]*\}/g)) {
    assert.match(rule.slice(0, rule.indexOf('{')), /:not\(\[data-enlarged\]\)/, 'the Big view keeps its own sizes');
  }
  assert.match(block, /--zl-control-size: 18px/);
  assert.match(block, /#zentral-video-watch-queue\[data-zvp-compact="true"\]/);
});
console.log(`compact-boost-video (${passed} passed)`);
