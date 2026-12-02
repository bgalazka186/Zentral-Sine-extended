"use strict";
const { readNotesSource } = require("./helpers/read-notes-source.cjs");
/* Central language: a part's own choice, else the central Zentral language, else the browser's, else English.
 * Notes and Widgets each carry their own copy of the resolver (a standalone mod must work alone), so the copies are
 * cut out of the real sources, run, and compared word for word. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

const cut = (src, startMarker, endMarker) => {
  const a = src.indexOf(startMarker), b = src.indexOf(endMarker, a);
  assert.ok(a >= 0 && b > a, "block found: " + startMarker);
  return src.slice(a, b);
};
const notesSrc = readNotesSource();
const widgetsSrc = read("additional/widgets/ZentralWidgets.uc.js");
const boostSrc = read("additional/boost/ZentralBoost.uc.js");
const fnOf = (src) => cut(src, "function zentralResolveLanguage(", "\n  }\n".length ? (src.includes("    // What Notes really uses right now") && src.indexOf("function zentralResolveLanguage(") < src.indexOf("    // What Notes really uses right now") && src === notesSrc ? "    // What Notes really uses right now" : "\n  }\n") : "");
const notesFn = fnOf(notesSrc).trim().replace(/\n {4}/g, "\n");
const widgetsFn = fnOf(widgetsSrc).trim().replace(/\n {2}/g, "\n") + "\n}";
const norm = (t) => t.replace(/\s+/g, " ").trim();

test("the Boost copy is the same code too", () => {
  const a = boostSrc.indexOf("function zentralResolveLanguage("), b = boostSrc.indexOf("  // The language the card speaks right now", a);
  assert.ok(a > 0 && b > a);
  const copy = boostSrc.slice(a, b).trim();
  const notesCopy = notesFn.replace(/\s+/g, " ").trim();
  assert.equal(copy.replace(/\s+/g, " ").trim(), notesCopy);
});
test("the runtime's copy (Settings window language) is the same code too", () => {
  const rt = read("loader/ZentralRuntime.js");
  const a = rt.indexOf("function zentralResolveLanguage("), b = rt.indexOf("  const settingsTables = new Map();", a);
  assert.ok(a > 0 && b > a);
  assert.equal(rt.slice(a, b).replace(/\s+/g, " ").trim(), notesFn.replace(/\s+/g, " ").trim());
});
test("both copies of the resolver are the same code", () => {
  assert.equal(norm(notesFn), norm(widgetsFn.endsWith("}\n}") ? widgetsFn.slice(0, -2) : widgetsFn));
});

const zentralFn = notesFn;
const ctx = vm.createContext({});
vm.runInContext(notesFn + "\nglobalThis.resolve = zentralResolveLanguage;", ctx);
const r = (o) => ctx.resolve(o);

test("own choice wins over everything", () => {
  assert.equal(r({ override: "pl", central: "en", browser: "en-US" }), "pl");
  assert.equal(r({ override: "EN", central: "pl", browser: "pl-PL" }), "en");
});
test("inherit and auto both mean 'use the central language'", () => {
  for (const own of ["inherit", "auto", "", undefined, null])
    assert.equal(r({ override: own, central: "pl", browser: "en" }), "pl", String(own));
});
test("central 'auto' uses the browser language, a region is kept for the part to clean, English is the floor", () => {
  assert.equal(r({ override: "inherit", central: "auto", browser: "pl-PL" }), "pl-pl", "the part cleans a region down to its language");
  assert.equal(r({ override: "inherit", central: "auto", browser: "pl-PL", available: ["en", "pl"] }), "pl", "with a list it does so itself");
  assert.equal(r({ override: "inherit", central: "auto", browser: "en_US" }), "en-us", "without a table list the code is passed on; the part cleans it");
  assert.equal(r({ override: "inherit", central: "auto", browser: "" }), "en");
  assert.equal(r({}), "en");
});
test("with a list of installed languages, an unknown code falls through to the next level", () => {
  const available = ["en", "pl"];
  assert.equal(r({ override: "de", central: "pl", browser: "en", available }), "pl", "own choice not installed -> central");
  assert.equal(r({ override: "inherit", central: "de", browser: "pl-PL", available }), "pl", "central not installed -> browser");
  assert.equal(r({ override: "inherit", central: "de", browser: "fr-FR", available }), "en", "nothing installed -> English");
  assert.equal(r({ override: "pl-PL", central: "en", available }), "pl", "region -> base language");
});

test("the central pref is a real, owned setting with the agreed default", () => {
  const core = JSON.parse(read("loader/settings.json"));
  const item = core.schema.find((x) => x.property === "zen.workspace.zentral.language");
  assert.ok(item, "in core's schema");
  assert.equal(item.defaultValue, "auto");
  assert.deepEqual(item.options.map((o) => o.value), ["auto", "en", "pl"]);
  assert.equal(core.settings["zen.workspace.zentral.language"].category, "essentials");
  assert.ok(JSON.parse(read("extension/settings/layout.json")).order.includes("zen.workspace.zentral.language"), "shown in Settings");
  assert.ok(JSON.parse(read("preferences.json")).some((x) => x.property === "zen.workspace.zentral.language"), "in the generated Sine prefs");
});
test("Notes' own language defaults to 'same as central' (so the central choice reaches it)", () => {
  for (const file of ["additional/notes/preferences.json", "additional/notes/settings.json"]) {
    const item = (JSON.parse(read(file)).schema || JSON.parse(read(file))).find((x) => x.property === "zen.workspace.zentral.notes.language");
    assert.equal(item.defaultValue, "inherit", file);
    assert.equal(item.options[0].value, "inherit", file);
  }
});
test("Boost: its own language defaults to 'same as central', reaches the card, and the package ships both settings", () => {
  const item = JSON.parse(read("additional/boost/settings.json")).schema.find((x) => x.property === "zen.workspace.zentral.boost.language");
  assert.equal(item.defaultValue, "inherit");
  assert.deepEqual(item.options.map((o) => o.value), ["inherit", "en", "pl"]);
  assert.match(boostSrc, /currentLanguage: boostCurrentLanguage,/);
  assert.match(read("additional/boost/ZentralBoostWidget.js"), /api\.currentLanguage\(\)/);
  const prefs = JSON.parse(read("additional/boost/preferences.json"));
  for (const key of ["zen.workspace.zentral.boost.language", "zen.workspace.zentral.language"])
    assert.ok(prefs.some((x) => x.property === key), key + " in the standalone package");
});
test("Notes and Widgets read the resolver, watch the central pref, and the standalone packages ship it", () => {
  assert.doesNotMatch(notesSrc, /getStringPref\(PREF\.NOTES_LANGUAGE, "en"\)/, "no Notes code reads its raw pref any more");
  assert.match(notesSrc, /name === PREF\.NOTES_LANGUAGE \|\| name === ZENTRAL_LANGUAGE_PREF/, "a central change redraws Notes");
  assert.match(notesSrc, /Services\.prefs\.addObserver\(ZENTRAL_LANGUAGE_PREF, prefObserver\)/);
  assert.match(notesSrc, /removeObserver\(ZENTRAL_LANGUAGE_PREF, prefObserver\)/, "and lets go of it");
  assert.match(widgetsSrc, /ZENTRAL_LANGUAGE_PREF,\n\s*\]\) \{\n\s*watchPref/, "a central change redraws the widgets");
  for (const mod of ["notes", "widgets"]) {
    const prefs = JSON.parse(read(`additional/${mod}/preferences.json`));
    assert.ok(prefs.some((x) => x.property === "zen.workspace.zentral.language"), mod + " standalone ships the central setting");
  }
});

// t() asks Notes for its language on every string; reading two prefs and the locale each time showed up in a profile.
test("Notes keeps its resolved language until a language pref changes, and only once the observer is installed", () => {
  const block = cut(notesSrc, "    var notesLangRawCache = null", "    function notesLang() {");
  const prefsRead = [];
  const store = { "zen.workspace.zentral.notes.language": "inherit", "zen.workspace.zentral.language": "pl" };
  const box = vm.createContext({
    PREF: { NOTES_LANGUAGE: "zen.workspace.zentral.notes.language" },
    ZENTRAL_LANGUAGE_PREF: "zen.workspace.zentral.language",
    Services: { prefs: { getStringPref: (k, d) => { prefsRead.push(k); return k in store ? store[k] : d; } }, locale: { appLocaleAsBCP47: "en-US" } },
  });
  vm.runInContext(zentralFn + "\n" + block + "\nglobalThis.raw = notesLanguageRaw; globalThis.watch = (on) => { notesLangWatching = on; }; globalThis.drop = () => { notesLangRawCache = null; };", box);
  assert.equal(box.raw(), "pl");
  box.raw(); box.raw();
  assert.equal(prefsRead.length, 6, "no observer yet: every call reads both prefs (3 calls x 2)");
  prefsRead.length = 0;
  box.watch(true);
  assert.equal(box.raw(), "pl");
  box.raw(); box.raw(); box.raw();
  assert.equal(prefsRead.length, 2, "watching: one read of each pref, then the answer is kept");
  store["zen.workspace.zentral.language"] = "en";
  assert.equal(box.raw(), "pl", "still the kept answer until the observer says the pref changed");
  box.drop(); // what the observer does
  assert.equal(box.raw(), "en", "after the change it is read again");
  box.watch(false);
  store["zen.workspace.zentral.language"] = "pl";
  assert.equal(box.raw(), "pl", "unwatched (disposed): always fresh");
  assert.match(notesSrc, /observe\(_s, _t, name\) \{\s*if \(name === PREF\.NOTES_LANGUAGE \|\| name === ZENTRAL_LANGUAGE_PREF\) notesLangRawCache = null;/, "the observer drops it first thing");
  assert.match(notesSrc, /addObserver\(ZENTRAL_LANGUAGE_PREF, prefObserver\);\s*notesLangWatching = true;/);
  assert.match(notesSrc, /onCleanup\(\(\) => \{\s*notesLangWatching = false;\s*notesLangRawCache = null;/);
});

// The one-time hand-over: an explicit Notes language seeds the central one while that is unset.
test("an explicit Notes language seeds the central language once, and only while it is unset", () => {
  const block = cut(notesSrc, "      // One-time hand-over:", "      } catch (_) {}\n").trim() + "\n      } catch (_) {}";
  const run = ({ notes, central }) => {
    const store = new Map();
    if (notes !== undefined) store.set("zen.workspace.zentral.notes.language", notes);
    if (central !== undefined) store.set("zen.workspace.zentral.language", central);
    const sandbox = vm.createContext({
      PREF: { NOTES_LANGUAGE: "zen.workspace.zentral.notes.language" },
      ZENTRAL_LANGUAGE_PREF: "zen.workspace.zentral.language",
      Services: { prefs: {
        prefHasUserValue: (k) => store.has(k),
        getStringPref: (k, d) => (store.has(k) ? store.get(k) : d),
        setStringPref: (k, v) => store.set(k, v),
      } },
    });
    vm.runInContext(block, sandbox);
    return store.get("zen.workspace.zentral.language");
  };
  assert.equal(run({ notes: "pl" }), "pl", "seeded");
  assert.equal(run({ notes: "pl", central: "en" }), "en", "an existing central choice is never overwritten");
  assert.equal(run({ notes: "inherit" }), undefined, "'same as central' seeds nothing");
  assert.equal(run({}), undefined, "no Notes choice, nothing to seed");
});
console.log(`\n${passed} passed`);
