"use strict";
/* P4 — the one settings row of Hardcore Performance Mode.
 *
 * The mode is one integer preference. This file pins the places that must agree on it: the owner descriptor, the
 * category layout (a category of its own, next to Memory Boost, because it is not a Boost setting), the settings
 * catalog that makes the row visible, the generated Sine preference, and the Polish table. It also pins what the
 * row must NOT be: a setting of any standalone package.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { toSinePrefs } = require("../tools/lib/sine-prefs.cjs");

const ROOT = path.resolve(__dirname, "..");
const PREF = "zen.workspace.zentral.hardcore_level";
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const json = (rel) => JSON.parse(read(rel));
const plain = (value) => JSON.parse(JSON.stringify(value));
const walk = (dir) =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => (entry.isDirectory() ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)]));

const descriptor = json("extension/performance/settings.json");
const layout = json("extension/settings/layout.json");
const pl = json("extension/settings/i18n/pl.json");
const row = descriptor.schema[0];

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log("ok -", name);
};

test("the descriptor is owned by the mode and holds exactly one integer dropdown, off by default", () => {
  assert.equal(descriptor.owner, "hardcore");
  assert.equal(descriptor._documentation.feature_source, "extension/performance/ZentralHardcore.uc.js");
  assert.deepEqual(descriptor.schema.map((item) => item.property), [PREF]);
  assert.equal(row.type, "dropdown");
  // An enumeration, not a quantity: every numeric setting of this project is a free text field with a range
  // (tools/lib/sine-prefs.cjs), so the level is a string dropdown and stays a dropdown in Sine.
  assert.equal(row.defaultValue, "off", "off by default, and the default is one of the option values");
  assert.deepEqual(row.options.map((option) => option.value), ["off", "0", "1", "2", "3"]);
  assert.ok(row.options.some((option) => option.value === row.defaultValue));
  assert.equal("numeric" in row, false);
  assert.equal(/^-?\d+(\.\d+)?$/.test(String(row.defaultValue)), false, "numeric-prefs.test.cjs would reject a numeric dropdown");
  assert.equal(new Set(row.options.map((option) => option.label)).size, 5);
  assert.match(row.options[0].label, /off/i);
  // Level 0 is the rung that removes the paint work and pauses nothing (the owner's D3 request), and its label has
  // to say so: it is the level a slow window is switched to, and "Effects and timers" would be a lie about it.
  assert.match(row.options[1].label, /^Level 0\b/);
  assert.match(row.options[1].label, /nothing/i);
  for (const level of [1, 2, 3]) assert.match(row.options[level + 1].label, new RegExp(`^Level ${level}\\b`));
  assert.match(row.options[2].label, /timer/i, "level 1 adds the timers, and says so");
  assert.match(row.options[4].label, /restart/i, "level 3 says what it needs");
  assert.match(row.description, /restart/);
  assert.match(row.description, /Module switches are never changed\./);
  assert.deepEqual(descriptor.settings[PREF], { category: "hardcore", section: "Levels", owner: "hardcore" });
});

test("the category sits next to Memory Boost in the Performance group, with an icon the runtime knows", () => {
  const ids = layout.categories.map((category) => category.id);
  const index = ids.indexOf("hardcore");
  assert.ok(index > 0);
  assert.equal(ids[index - 1], "boost");
  const category = layout.categories[index];
  assert.equal(category.owner, "hardcore");
  assert.equal(category.group, "Performance");
  assert.deepEqual(category.sections.map((section) => section.label), ["Levels"]);
  assert.match(category.description, /Off by default/);
  assert.match(category.description, /restart/);
  const runtime = read("loader/ZentralRuntime.js");
  const from = runtime.indexOf("  const settingsIcons = Object.freeze({");
  const to = runtime.indexOf("\n  function settingsIcon(name) {", from);
  assert.ok(from > 0 && to > from, "the icon table is where the test cuts it");
  const icons = new Function(runtime.slice(from, to) + "\nreturn settingsIcons;")();
  assert.ok(Object.hasOwn(icons, category.icon), "unknown icon: " + category.icon);
});

test("the row is in the layout order once, after Memory Boost and before the next group", () => {
  const order = layout.order;
  const positions = order.map((entry, index) => (entry === PREF ? index : -1)).filter((index) => index >= 0);
  assert.deepEqual(positions.length, 1);
  const at = positions[0];
  assert.equal(order[at - 1].label, "**Hardcore performance · Levels**");
  assert.equal(order[at + 1].label, "**Panels**");
  assert.ok(order.slice(0, at).includes("zen.workspace.zentral.boost.game_restore_on_exit"));
});

test("the settings catalog loads the descriptor, and the generated Sine preference carries the row", () => {
  assert.match(read("extension/settings/controllers/ZentralSettingsCatalog.js"), /owner: "hardcore",\s*file: "extension\/performance\/settings\.json"/);
  assert.match(read("loader/ZentralRuntime.js"), /moduleLoader\.settingsOwners = new Set\(\[\s*"core",\s*\.\.\.MANIFEST\.map\(\(item\) => item\.id\),/);
  const generated = json("preferences.json").filter((entry) => entry.property === PREF);
  assert.equal(generated.length, 1);
  assert.deepEqual(plain(generated[0]), plain(toSinePrefs([row])[0]));
  assert.equal(generated[0].defaultValue, "off");
  assert.equal(generated[0].type, "dropdown", "not turned into a text twin");
  const numeric = json("loader/numeric-prefs.json");
  assert.equal(numeric.some((entry) => entry.key === PREF || entry.text === PREF), false);
});

test("both code readers fall back to the schema default, so Sine, the settings window and the code agree", () => {
  const feature = read("extension/performance/ZentralHardcore.uc.js");
  const runtime = read("loader/ZentralRuntime.js");
  assert.match(feature, new RegExp(`getStringPref\\(PREF, "${row.defaultValue}"\\)`));
  assert.match(runtime, new RegExp(`getPref\\(HARDCORE_PREF, "${row.defaultValue}"\\)`));
  // The write is the option value verbatim: 0 is written as "0", because it is a rung and not "off".
  for (const option of row.options) assert.ok(feature.includes(`Number.isInteger(value) && value >= 0 && value <= 3 ? String(value) : "off"`), "the feature writes the option values");
  assert.match(feature, /value >= 0 && value <= 3 \? String\(value\) : "off"/);
  const drift = spawnSync(process.execPath, [path.join(ROOT, "tools/check-default-drift.cjs"), "--json"], { cwd: ROOT, encoding: "utf8" });
  assert.equal(drift.status, 0, drift.stdout + drift.stderr);
});

test("every text of the row and its category has a Polish translation", () => {
  const category = layout.categories.find((item) => item.id === "hardcore");
  const texts = [row.label, row.description, ...row.options.map((option) => option.label), category.label, category.description, category.group, ...category.sections.map((section) => section.label)];
  for (const text of texts) {
    assert.equal(typeof pl[text], "string", "no Polish text for: " + text.slice(0, 60));
    assert.ok(pl[text].trim().length > 0);
  }
  const levels = row.options.slice(1).map((option) => pl[option.label]);
  assert.equal(new Set(levels).size, 4);
  for (const text of levels) assert.match(text, /^Poziom \d/);
});

test("no standalone package owns or borrows the mode", () => {
  const manifests = walk(path.join(ROOT, "additional")).filter((file) => file.endsWith(`${path.sep}standalone.json`));
  assert.ok(manifests.length >= 5);
  for (const file of manifests) {
    const dir = path.dirname(file);
    const manifest = json(path.relative(ROOT, file));
    const own = manifest.settings ? json(path.relative(ROOT, path.join(dir, manifest.settings))).schema || [] : [];
    assert.equal(own.some((item) => item.property === PREF), false, file);
    for (const group of manifest.borrowedSettings || []) {
      const rows = json(group.from).schema || [];
      assert.equal(group.properties.includes(PREF), false, file + " borrows " + group.from);
      assert.equal(rows.some((item) => item.property === PREF), false);
    }
  }
});

test("the catalog consistency tool passes with the new owner", () => {
  const result = spawnSync(process.execPath, [path.join(ROOT, "tools/check-settings-consistency.cjs")], { cwd: ROOT, encoding: "utf8" });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /catalog checks passed/);
});

console.log(`\nhardcore-settings (${passed} passed)`);
