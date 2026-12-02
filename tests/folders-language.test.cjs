"use strict";
/* Colorful Folders speaks the central Zentral language: English text is the key, a Polish table translates it.
 * Every tr("...") in the source must have a Polish entry and every Polish entry must be used; placeholders survive;
 * the load-time tables are translated where they are shown; the code shared with Notes is untouched. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

const src = read("additional/folders/ZentralColorfulFolders.uc.js");
const a = src.indexOf("  const ZENTRAL_LANGUAGE_PREF"), b = src.indexOf("  // Zen's own custom properties that belong to one switchable part");
assert.ok(a > 0 && b > a, "language block found");
const block = src.slice(a, b);

function make(prefs, locale = "") {
  const ctx = vm.createContext({
    PREFIX: "zen.workspace.zentral.folder_colors.",
    Services: { prefs: { getStringPref: (k, d) => (k in prefs ? prefs[k] : d) }, locale: { appLocaleAsBCP47: locale } },
  });
  vm.runInContext(block + "\nglobalThis.tr = tr; globalThis.table = FOLDERS_STRINGS.pl; globalThis.resolve = zentralResolveLanguage;", ctx);
  return ctx;
}
const own = "zen.workspace.zentral.folder_colors.language", central = "zen.workspace.zentral.language";

test("the folders resolver is the same code as Notes' (and so the other copies)", () => {
  const notes = read("additional/notes/ZentralNotes.uc.js");
  const cut = (s, from, to) => s.slice(s.indexOf(from), s.indexOf(to, s.indexOf(from))).replace(/\s+/g, " ").trim();
  assert.equal(cut(src, "function zentralResolveLanguage(", "  const FOLDERS_STRINGS"), cut(notes, "function zentralResolveLanguage(", "    // What Notes really uses right now"));
});
test("English stays English; Polish translates; own choice beats central; browser Polish is picked up under 'auto'", () => {
  assert.equal(make({}).tr("Reset to default"), "Reset to default");
  assert.equal(make({ [central]: "pl" }).tr("Reset to default"), "Przywróć domyślne");
  assert.equal(make({ [central]: "pl", [own]: "en" }).tr("Reset to default"), "Reset to default");
  assert.equal(make({ [central]: "en", [own]: "pl" }).tr("Reset to default"), "Przywróć domyślne");
  assert.equal(make({}, "pl-PL").tr("Reset to default"), "Przywróć domyślne");
  assert.equal(make({ [central]: "de" }, "fr").tr("Reset to default"), "Reset to default", "no German table: English");
});
test("text without a translation (a user's theme name, a palette color) passes through unchanged", () => {
  const { tr } = make({ [central]: "pl" });
  assert.equal(tr("My own theme 42"), "My own theme 42");
  assert.equal(tr("Kraft paper"), "Kraft paper");
});
test("placeholders are filled, and an unknown one is left visible", () => {
  const { tr } = make({ [central]: "pl" });
  assert.equal(tr("Applied to {done} folders", { done: 3 }), "Zastosowano do folderów: 3");
  assert.equal(tr("Use {color} as primary", { color: "#ff0000" }), "Użyj #ff0000 jako głównego");
  assert.equal(make({}).tr("Use {color} as primary", { color: "#ff0000" }), "Use #ff0000 as primary");
  assert.equal(tr("Applied to {done} folders", {}), "Zastosowano do folderów: {done}");
});
test("every tr(\"...\") literal in the file has a Polish entry, and every Polish entry is used", () => {
  const { table } = make({});
  const used = new Set([...src.matchAll(/\btr\("((?:[^"\\]|\\.)*)"/g)].map((m) => JSON.parse('"' + m[1] + '"')));
  // Strings shown through load-time tables are translated at the point of use with tr(variable): list them here.
  const viaTables = [...src.slice(src.indexOf("const PART_LABELS"), src.indexOf("const PART_PREFS")).matchAll(/:\s*"((?:[^"\\]|\\.)*)"|,\s*"((?:[^"\\]|\\.)*)",\s*(?:true|false)\]/g)].map((m) => m[1] || m[2]);
  const levels = [...src.slice(src.indexOf("const LEVEL_NAMES"), src.indexOf("function announceDefaultsChanged")).matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]);
  const groups = [...src.matchAll(/\{ group: "([^"]+)"/g)].map((m) => m[1]);
  for (const k of [...viaTables, ...levels, ...groups]) used.add(k);
  const missing = [...used].filter((k) => !(k in table) && !/^#|^[a-z]+$/.test(k));
  assert.deepEqual(missing, [], "no Polish text for: " + missing.join(" | "));
  // (the two "Applied to" keys are chosen by a ternary inside one tr() call, and " as hex" / " opacity" are suffixes)
  const unused = Object.keys(table).filter((k) => !used.has(k) && ![" as hex", " opacity", "Applied to {done} folder", "Applied to {done} folders"].includes(k));
  assert.deepEqual(unused, [], "Polish entries nothing asks for: " + unused.join(" | "));
});
test("the label tables stay English at load time and are translated where shown", () => {
  for (const use of [/tr\(LEVEL_NAMES\[level\] \|\| LEVEL_NAMES\[0\]\)/, /tr\(PART_LABELS\[part\]\)/, /const label = tr\(labelEn\);/, /tr\(LEVEL_NAMES\[index\]\)/, /tr\(group\.group\)/])
    assert.match(src, use);
});
test("the code Notes shares (FOLDER-STYLE-CORE) was not touched", () => {
  const core = src.slice(src.indexOf("// <<FOLDER-STYLE-CORE") >= 0 ? src.indexOf("// <<FOLDER-STYLE-CORE") : 0, src.indexOf("// FOLDER-STYLE-CORE>>"));
  assert.doesNotMatch(core, /\btr\(/);
});
test("the setting exists, defaults to 'same as central', and the standalone ships it with the central one", () => {
  const item = JSON.parse(read("additional/folders/settings.json")).schema.find((x) => x.property === own);
  assert.equal(item.defaultValue, "inherit");
  assert.deepEqual(item.options.map((o) => o.value), ["inherit", "en", "pl"]);
  const prefs = JSON.parse(read("additional/folders/preferences.json"));
  for (const key of [own, central]) assert.ok(prefs.some((x) => x.property === key), key);
  assert.ok(JSON.parse(read("extension/settings/layout.json")).order.includes(own), "shown in Settings");
});
console.log(`\n${passed} passed`);
