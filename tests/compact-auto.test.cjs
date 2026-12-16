'use strict';
// "Compact only when space is tight": five opt-in prefs, each widget a participant of the shared arbiter, the list that
// grows with its content, and the guarantee that a widget on "off" or "always" is never touched by the arbiter.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
let passed = 0;
const test = (name, fn) => { fn(); passed += 1; console.log('ok -', name); };
const W = 'zen.workspace.zentral.widgets.';
const AUTO = [
  [W + 'clock.compact_auto', 'additional/widgets/settings.json', 'additional/widgets/preferences.json'],
  [W + 'date.compact_auto', 'additional/widgets/settings.json', 'additional/widgets/preferences.json'],
  [W + 'weather.compact_auto', 'additional/widgets/settings.json', 'additional/widgets/preferences.json'],
  ['zen.workspace.zentral.boost.widget_compact_auto', 'additional/boost/settings.json', 'additional/boost/preferences.json'],
  ['zen.workspace.zentral.video_preview.alt_compact_auto', 'additional/video/settings.json', 'additional/video/preferences.json'],
];

test('each widget has its own "only when space is tight" switch, off by default, wired everywhere a pref must be', () => {
  for (const [pref, settings, generated] of AUTO) {
    const schema = JSON.parse(read(settings)).schema.find(item => item.property === pref);
    assert.ok(schema, `${pref} is in the settings`);
    assert.equal(schema.type, 'checkbox');
    assert.equal(schema.defaultValue, false);
    assert.ok(read('extension/settings/layout.json').includes(`"${pref}"`), 'settings layout');
    assert.ok(read(generated).includes(pref), 'generated Sine preferences');
    assert.ok(read('extension/settings/i18n/pl.json').includes(schema.label), 'Polish label');
  }
});
test('the shared arbiter ships with every module that is a participant, in both packagings', () => {
  const catalog = read('loader/ZentralCatalog.js');
  for (const id of ['boost', 'video', 'widgets']) {
    assert.match(catalog, new RegExp(`id:\\s*"${id}"[\\s\\S]{0,260}loader/ZentralSpaceBudget\\.js`), `${id} in the full pack`);
    assert.ok(JSON.parse(read(`additional/${id}/standalone.json`)).sharedSources.includes('loader/ZentralSpaceBudget.js'), `${id} standalone`);
  }
  for (const bundle of ['additional/boost/ZentralBoost.standalone.uc.js', 'additional/video/ZentralVideoPreview.standalone.uc.js', 'additional/widgets/ZentralWidgets.standalone.uc.js']) {
    assert.ok(read(bundle).includes('installZentralSpace'), `${bundle} carries the arbiter`);
  }
});
test('Widgets: three participants in one "tray" group, the owner\'s own cap as the group limit, cleaned up on destroy', () => {
  const src = read('additional/widgets/ZentralWidgets.uc.js');
  assert.match(src, /group: "tray"/);
  assert.match(src, /space\?\.setGroup\("tray"/);
  assert.match(src, /Math\.min\(rawAvailable - config\.tabsReservePx, Math\.floor\(rawAvailable \* \(config\.maxHeightShare \/ 100\)\)\)/, 'the same cap the tray itself applies');
  assert.match(src, /for \(const id of \[\.\.\.spaceCleanups\.keys\(\)\]\) unregisterSpaceParticipant\(id\)/);
  assert.match(src, /space\?\.request\(\);\s*\n\s*return area;/, 'a real pass tells the arbiter once');
  for (const w of ['CLOCK', 'DATE', 'WEATHER']) assert.match(src, new RegExp(`compactAutoPref: WIDGET_PREFS\\.${w}_COMPACT_AUTO`));
  // "off" and "always" are the owner's: the arbiter's answer only counts while the mode is auto
  assert.match(src, /return mode === "always" \|\| \(mode === "auto" && autoCompactIds\.has\(def\.id\)\)/);
});
test('Boost and Video: the same three modes, the playlist left out of the Video size, released on dispose', () => {
  const boost = read('additional/boost/ZentralBoostWidget.js');
  assert.match(boost, /const on = mode === "always" \|\| \(mode === "auto" && autoCompact\)/);
  assert.match(boost, /cardReleases\.push\(space\.register\(\{\s*id: "boost"/);
  const video = read('additional/video/ZentralVideoPreview.uc.js');
  assert.match(video, /const next = mode === 'always' \|\| \(mode === 'auto' && videoAutoCompact\) \? 'true' : 'false'/);
  assert.match(video, /querySelector\?\.\('\.zvp-queue-details'\)/, 'the list block is measured so it can be left out');
  assert.match(video, /try \{ spaceOff\?\.\(\); \} catch/);
});
test('the arbiter runs from observers and one coalescing timer only: no polling anywhere in it', () => {
  const src = read('loader/ZentralSpaceBudget.js');
  assert.ok(!/setInterval/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')), 'no setInterval');
  assert.match(src, /new RO\(\(\) => request\(\)\)/);
  assert.match(src, /if \(timer !== null \|\| !participants\.size\) return;/, 'one pending run at a time');
});
test('the playlist grows with its content up to the card\'s viewport-based cap, in the sidebar, Big and fullscreen', () => {
  const css = read('additional/video/ZentralVideoPreview.css');
  assert.ok(!/max-height: min\(28vh, 190px\)/.test(css), 'the fixed 190px cap is gone');
  assert.match(css, /\.zvp-queue-details \{ flex: 0 1 auto; min-height: min\(64px, 10vh\); max-height: none; overflow: auto; \}/);
  assert.match(css, /#zentral-video-watch-queue \{ max-height: min\(72vh, 560px\); overflow: hidden; \}/, 'the card still bounds it');
  assert.match(css, /\[data-enlarged-fullscreen\] \.zvp-queue-fullscreen-content \{[^}]*overflow-y: auto/, 'the fullscreen panel scrolls');
});
console.log(`compact-auto (${passed} passed)`);
