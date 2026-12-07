"use strict";
/* The Settings window in Polish (display text only; the English label stays the key everywhere).
 * extension/settings/i18n/pl.json is a flat object, English text -> Polish. The runtime's settingsText() looks a text
 * up and returns the English text itself when there is no translation, so a gap can never blank a label.
 * Hard requirements checked here: every category, section, navigation group and category description, every Start
 * here row and every "What's new" row has a Polish text; no Polish entry is dead (nothing asks for it). The rest of
 * the schema is reported, not required: more rows get translated step by step. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const json = (rel) => JSON.parse(read(rel));
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

const pl = json("extension/settings/i18n/pl.json");
const layout = json("extension/settings/layout.json");
const release = json("extension/settings/release-settings.json");
const runtimeSrc = read("loader/ZentralRuntime.js");

// every owner schema, the way the catalog reads them
const schema = new Map();
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? (e.name === "node_modules" || e.name === ".git" || e.name === "tests" ? [] : walk(path.join(dir, e.name))) : [path.join(dir, e.name)]);
for (const file of walk(root).filter((f) => /settings\.json$/.test(f) && !f.includes("standalone") && !f.includes("/docs/"))) {
  let d; try { d = JSON.parse(fs.readFileSync(file, "utf8")); } catch (_) { continue; }
  if (d && Array.isArray(d.schema)) for (const item of d.schema) if (item.property) schema.set(item.property, item);
}

// The hand-built rows (ZentralFeatureSettings.js) carry their own English: the first two string-literal arguments of
// createToggleRow / createSelectRow / createSliderRow / createTextRow / createColorRow / createKeybindRow.
function rowLiterals(src) {
  const out = [];
  const call = /create(?:Toggle|Select|Slider|Text|Color|Keybind)Row\(/g;
  const literal = (i) => {
    while (/\s/.test(src[i])) i++;
    const q = src[i];
    if (q !== '"' && q !== "'") return null;
    let j = i + 1, text = "";
    while (j < src.length && src[j] !== q) { if (src[j] === "\\") { text += src[j + 1] === "n" ? "\n" : src[j + 1]; j += 2; } else text += src[j++]; }
    let k = j + 1;
    while (/\s/.test(src[k])) k++;
    return { text, next: k, plain: src[k] === "," || src[k] === ")" };
  };
  for (let m; (m = call.exec(src)); ) {
    const first = literal(m.index + m[0].length);
    if (!first) continue;
    if (first.plain && /[A-Za-z]{3}/.test(first.text)) out.push(first.text);
    if (src[first.next] === ",") {
      const second = literal(first.next + 1);
      if (second && second.plain && /[A-Za-z]{3}/.test(second.text)) out.push(second.text);
    }
  }
  return out;
}
const handBuilt = [...new Set(rowLiterals(read("extension/settings/controllers/ZentralFeatureSettings.js")))];
// time/number tokens that read the same in Polish
const SAME = /^(?:\d+(?:[.,]\d+)?\s*(?:ms|px|%)?|Off)$/;
// The refusal table's sentences (`NO_HANDOFF_TEXT` in the video module): one English line per reason code. They reach a
// tooltip through `whyNoHandoffText`, not through a `t("...")` literal, so both the "nothing dead" and the "nothing
// missing" directions need to read them from here.
function reasonTable(src) {
  const from = src.indexOf("const NO_HANDOFF_TEXT = {");
  assert.ok(from > 0, "the refusal table is still in the video module");
  const block = src.slice(from, src.indexOf("\n        };", from));
  return [...block.matchAll(/'[a-z-]+':\s*"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]);
}
// The handoff's failure sentences (`HANDOFF_FAILURE_TEXT`, VQ-4.6): what the card says when the transfer was not
// verified. Same reason as the refusal table -- the literals live in a lookup, not in a `t("...")` call.
function failureTable(src) {
  const from = src.indexOf("const HANDOFF_FAILURE_TEXT = {");
  assert.ok(from > 0, "the handoff failure table is still in the video module");
  const block = src.slice(from, src.indexOf("\n        };", from));
  const out = [...block.matchAll(/'[a-z-]+':\s*"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]);
  // The wrong-page sentence is written inline at the call site (it shares a line with `handoffFailureText`), so it is
  // read from there rather than duplicated into the table.
  const inline = /"The embed opened a different page; the original keeps playing"/.exec(src);
  if (inline) out.push(inline[0].slice(1, -1));
  return out;
}
const textsOf = (item) => [item.label, item.description, ...(item.options || []).map((o) => o.label)].filter(Boolean);

test("the table is a flat object of non-empty strings with the same placeholders as their English", () => {
  assert.ok(pl && typeof pl === "object" && !Array.isArray(pl));
  const holes = (s) => (s.match(/\{\w+\}/g) || []).sort().join(",");
  for (const [en, text] of Object.entries(pl)) {
    assert.equal(typeof text, "string", en);
    assert.ok(text.trim().length > 0, "empty translation for: " + en);
    assert.equal(holes(text), holes(en), "placeholders differ for: " + en);
  }
});
test("every category, section, navigation group and category description has a Polish text", () => {
  const need = [];
  for (const c of layout.categories) {
    need.push(c.label, c.group); if (c.description) need.push(c.description);
    for (const s of c.sections) need.push(s.label);
  }
  const missing = [...new Set(need)].filter((t) => !(t in pl));
  assert.deepEqual(missing, [], "no Polish text for: " + missing.join(" | "));
});
test("every Start here row and every What's new row (labels, descriptions, options) has a Polish text", () => {
  const start = layout.order.filter((x) => typeof x === "string").slice(0, 12).filter((k) => schema.get(k)?.label && layout.order.indexOf(k) < layout.order.findIndex((x) => typeof x === "object" && /Appearance/.test(x.label)));
  const extra = ["zen.workspace.zentral.notes.enabled", "zen.workspace.zentral.widgets.enabled", "zen.workspace.zentral.boost.enabled", "zen.workspace.bgalazka.hide_unattached_app_controls"];
  const keys = [...new Set([...start, ...release.keys, ...extra])];
  assert.ok(keys.length >= 38, "found " + keys.length + " rows");
  const missing = [];
  for (const k of keys) { const item = schema.get(k); assert.ok(item, "unknown setting " + k); for (const t of textsOf(item)) if (!(t in pl)) missing.push(k.split(".").slice(-2).join(".") + ": " + t.slice(0, 50)); }
  assert.deepEqual(missing, [], "untranslated: " + missing.join(" | "));
});
test("every hand-built row's label and description (ZentralFeatureSettings.js) has a Polish text", () => {
  assert.ok(handBuilt.length >= 150, "found " + handBuilt.length + " hand-built row texts");
  const missing = handBuilt.filter((t) => !(t in pl) && !SAME.test(t));
  assert.deepEqual(missing, [], "untranslated rows: " + missing.map((t) => t.slice(0, 60)).join(" | "));
});
// §10.10, the owner's chosen scope: the video card's on-screen text is display-only and is translated through the
// SAME table (`runtime.settingsText`). The dead-entry rule above already covered it in one direction (nothing in
// pl.json may be unasked for). This is the other direction, and the one that matters for a person using the card in
// Polish: every string the card can DRAW — button `title`/`aria-label` tooltips, the playlist rows, the notice line,
// the method names — must have a Polish text. A missing one is silent in the UI (the English passes through), which is
// why it needs a test and not a reading pass.
test("every string the video card can draw has a Polish text (titles, tooltips, playlist rows, notices)", () => {
  const videoFile = read("additional/video/ZentralVideoPreview.uc.js");
  const literal = /\bt\(\s*"((?:[^"\\]|\\.)*)"/g;
  const drawn = new Set();
  for (const m of videoFile.matchAll(literal)) drawn.add(JSON.parse('"' + m[1] + '"'));
  // VQ-4.2: the refusal reasons are a table of sentences, looked up by code and passed through `t()` at that moment
  // (`whyNoHandoffText`), so the literals are not in a `t("...")` call and the scanner above cannot see them. They are
  // words a person reads in a hover tooltip, which is exactly what this test exists for, so read the table itself.
  const reasons = reasonTable(videoFile);
  assert.equal(reasons.length, 15, "the refusal table still has one sentence per code");
  for (const text of reasons) drawn.add(text);
  // VQ-4.6: and the handoff's failure sentences.
  const failures = failureTable(videoFile);
  // Seven causes in the table, plus the one sentence written inline at the call site (it shares its line with
  // `handoffFailureText`, so it is not a table row).
  assert.equal(failures.length, 8, "the failure table still has one sentence per cause");
  for (const text of failures) drawn.add(text);
  // The card's controls are icon-only: the words a person reads ARE `title`/`aria-label`, so the two `t()` calls that
  // fill them (the iconTitles table and the per-control assignments) are the tooltips. Asserting they are in `drawn`
  // keeps a future control from being wired with a literal that skips the table.
  assert.match(videoFile, /const iconTitles = \{ prev:t\("Previous"\), play:t\("Play"\), next:t\("Next"\)/,
    "the playlist buttons take their tooltips from t()");
  assert.match(videoFile, /node\.title = title; node\.setAttribute\("aria-label", title\)/,
    "and both the tooltip and the accessible name are set from that table");
  assert.ok(drawn.size >= 50, "the card's whole vocabulary is read (" + drawn.size + " strings)");
  for (const tooltip of ["Big queue view", "Save playlist to a note", "Close queue", "Reorder playlist",
    "Move earlier", "Move later", "Mark watched", "Shuffle upcoming"]) {
    assert.equal(drawn.has(tooltip), true, "a playlist tooltip is translated through t(): " + tooltip);
  }
  const missing = [...drawn].filter((text) => !(text in pl) && !SAME.test(text)).sort();
  assert.deepEqual(missing, [], "the video card would draw English on a Polish profile: " + missing.join(" | "));
});

test("no Polish entry is dead: every key is a layout text, a schema text or a literal settingsText(...) argument", () => {
  const known = new Set();
  for (const c of layout.categories) { known.add(c.label); known.add(c.group); if (c.description) known.add(c.description); for (const s of c.sections) known.add(s.label); }
  for (const item of schema.values()) for (const t of textsOf(item)) known.add(t);
  const literal = /settingsText\(\s*"((?:[^"\\]|\\.)*)"/g;
  for (const rel of ["loader/ZentralRuntime.js", "extension/settings/controllers/ZentralReleaseLab.js", "extension/settings/controllers/ZentralSettingsRows.js"])
    for (const m of read(rel).matchAll(literal)) known.add(JSON.parse('"' + m[1] + '"'));
  for (const m of read("extension/settings/controllers/ZentralReleaseLab.js").matchAll(/\bst\(\s*"((?:[^"\\]|\\.)*)"/g)) known.add(JSON.parse('"' + m[1] + '"'));
  // The status dot's tooltip: healthResult("state", "English template", ...) and say(" (Right-click...)", ...) in the panel toolbar.
  const toolbar = read("extension/panels/navigation/ZentralPanelToolbar.uc.js");
  for (const m of toolbar.matchAll(/healthResult\(\s*"[a-z]+",\s*"((?:[^"\\]|\\.)*)"/g)) known.add(JSON.parse('"' + m[1] + '"'));
  for (const m of toolbar.matchAll(/say\([^"]*"((?:[^"\\]|\\.)*)"/g)) known.add(JSON.parse('"' + m[1] + '"'));
  for (const t of handBuilt) known.add(t);
  // §5: on-screen text of the mods that is display-only, translated through the SAME table by `runtime.settingsText`.
  // The RSS card's three buttons are `["open", "Open"]`-style pairs, the Library note is one long string literal and
  // Video's method table is keyed by mode. Reading them here keeps the dead-entry rule honest in both directions.
  const rss = read("additional/rss/ZentralRssDisplay.uc.js");
  for (const m of rss.matchAll(/\["[a-z]+",\s*"((?:[^"\\]|\\.)*)"\]/g)) known.add(JSON.parse('"' + m[1] + '"'));
  const library = read("additional/library/ZentralLibraryResize.uc.js");
  for (const m of library.matchAll(/const noteText =\s*\n?\s*"((?:[^"\\]|\\.)*)"/g)) known.add(JSON.parse('"' + m[1] + '"'));
  const video = read("additional/video/ZentralVideoPreview.uc.js");
  // `t(` and the literal may sit on different lines (a conditional inside the call is a real
  // shape). A one-line-only regex reported the string as unused, which is a false alarm in
  // the direction that hides a genuine gap.
  for (const text of reasonTable(video)) known.add(text);
  // VQ-4.6: the same shape for the handoff FAILURE sentences (one English line per cause), reached through
  // `handoffFailureText` and therefore invisible to the `t("...")` scan for the same reason.
  for (const text of failureTable(video)) known.add(text);
  const tLiteral = /\bt\(\s*(?:\n\s*)?(?:"([^"]+)"|(?:[^\n]*\n\s*)?:\s*"([^"]+)")/g;
  for (const text of [video, read("additional/video/controllers/ZentralVideoSidebar.js")])
    for (const m of text.matchAll(tLiteral)) known.add(m[1] ?? m[2]);
  // §10.5: the tab-menu item's sentences, from the one list the part declares for exactly this reason.
  const tabPlay = read("additional/video/ZentralVideoTabPlay.js");
  const tabTexts = tabPlay.slice(tabPlay.indexOf("const TAB_PLAY_TEXTS"), tabPlay.indexOf("]);", tabPlay.indexOf("const TAB_PLAY_TEXTS")));
  for (const m of tabTexts.matchAll(/^\s*(?:[A-Z_]+|)"((?:[^"\\]|\\.)*)",?$/gm)) known.add(JSON.parse('"' + m[1] + '"'));
  for (const block of ["function methodName(mode)", "function methodDescription(mode)"]) {
    const from = video.indexOf(block);
    const to = video.indexOf("}\n", from);
    for (const m of video.slice(from, to).matchAll(/^(?:\s*)(?:[a-z-]+|"[a-z-]+"):\s*"((?:[^"\\]|\\.)*)"/gm))
      known.add(JSON.parse('"' + m[1] + '"'));
  }
  // Option lists and values that are not the first two arguments of a row call are still literals in that file.
  for (const m of read("extension/settings/controllers/ZentralFeatureSettings.js").matchAll(/"((?:[^"\\\n]|\\.)*)"/g)) known.add(m[1].replace(/\\"/g, '"'));
  for (const m of read("extension/settings/controllers/ZentralFeatureSettings.js").matchAll(/'((?:[^'\\\n]|\\.)*)'/g)) known.add(m[1].replace(/\\"/g, '"').replace(/\\'/g, "'"));
  // The Shell's hand-written HTML: element text, title/placeholder/aria-label attributes, st("...") and plain literals.
  const shell = read("extension/settings/controllers/ZentralSettingsShell.js");
  for (const m of shell.matchAll(/>([^<>{}`$]{3,}?)</g)) known.add(m[1].replace(/\s+/g, " ").trim());
  for (const m of shell.matchAll(/\b(?:title|placeholder|aria-label)="([^"$]{3,})"/g)) known.add(m[1].replace(/\s+/g, " ").trim());
  for (const m of shell.matchAll(/\bst\(\s*(?:"((?:[^"\\]|\\.)*)"|`([^`$]*)`)/g)) known.add((m[1] ?? m[2]).replace(/\\(.)/g, "$1"));
  for (const m of shell.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)) known.add(m[1].replace(/\\"/g, '"'));
  const dead = Object.keys(pl).filter((k) => !known.has(k));
  assert.deepEqual(dead, [], "Polish entries nothing asks for: " + dead.join(" | "));
});

// ---- settingsText itself, cut from the real runtime and run ----
const a = runtimeSrc.indexOf("  const SETTINGS_I18N = "), b = runtimeSrc.indexOf("  // ---- support report");
assert.ok(a > 0 && b > a);
function make({ central = "auto", browser = "", table = read("extension/settings/i18n/pl.json") } = {}) {
  const warns = [], notes = [];
  let clock = 1000;
  const prefs = { "zen.workspace.zentral.language": central };
  const ctx = vm.createContext({
    Services: { prefs: { getStringPref: (k, d) => (k in prefs ? prefs[k] : d) }, locale: { appLocaleAsBCP47: browser } },
    moduleLoader: { readText: () => { if (table === null) throw new Error("missing"); return table; } },
    runtime: { noteDiagnostic: (...a) => notes.push(a) },
    console: { warn: (...x) => warns.push(x.map(String).join(" ")) },
    Date: { now: () => clock }, JSON, Object, Map, String,
  });
  vm.runInContext(runtimeSrc.slice(a, b) + "\nglobalThis.settingsText = settingsText;", ctx);
  return { t: ctx.settingsText, warns, notes, prefs, tick: (ms) => { clock += ms; } };
}
test("English stays English; Polish translates; an unknown text passes through unchanged", () => {
  assert.equal(make({}).t("Start here"), "Start here");
  assert.equal(make({ central: "pl" }).t("Start here"), "Zacznij tutaj");
  assert.equal(make({ central: "pl" }).t("A setting nobody translated yet"), "A setting nobody translated yet");
  assert.equal(make({ central: "pl" }).t(""), "");
  assert.equal(make({ central: "pl" }).t(undefined), "");
});
test("'auto' follows the browser language; an uninstalled language falls back to English", () => {
  assert.equal(make({ browser: "pl-PL" }).t("Start here"), "Zacznij tutaj");
  assert.equal(make({ browser: "de-DE" }).t("Start here"), "Start here");
  assert.equal(make({ central: "de" }).t("Start here"), "Start here");
});
test("placeholders are filled, in either language", () => {
  assert.equal(make({ central: "pl" }).t("All {name} settings", { name: "notatki" }), "Wszystkie ustawienia: notatki");
  assert.equal(make({}).t("All {name} settings", { name: "notes" }), "All notes settings");
});
test("a broken or missing table is reported once and never blanks a label", () => {
  for (const table of ["{not json", "[1,2]", null]) {
    const m = make({ central: "pl", table });
    assert.equal(m.t("Start here"), "Start here");
    assert.equal(m.t("Notes"), "Notes");
    assert.equal(m.warns.length, table === null || table === "{not json" ? 1 : 0, "reported once: " + table);
  }
});
test("the language is read again after a second, so a change shows the next time the window opens", () => {
  const m = make({ central: "en" });
  assert.equal(m.t("Start here"), "Start here");
  m.prefs["zen.workspace.zentral.language"] = "pl";
  assert.equal(m.t("Start here"), "Start here", "within the second: the kept answer (one window build)");
  m.tick(1500);
  assert.equal(m.t("Start here"), "Zacznij tutaj");
});
test("every display sink uses it, and the English text stays the key (section ids, search, layout)", () => {
  for (const re of [
    /heading\.textContent = settingsText\(definition\.label\)/, /document\.createTextNode\(settingsText\(label\)\)/,
    /description\.textContent = settingsText\(definition\.description\)/, /document\.createTextNode\(settingsText\(definition\.label\)\)/,
    /heading\.textContent = settingsText\(group\)/, /search\.placeholder = settingsText\("Find a setting"\)/,
    /label\.textContent = settingsText\(item\.label\)/, /el\.textContent = settingsText\(option\.label\)/,
    /settingsText\(item\.label\) \+ " · " \+ settingsText\(definition\.label\)/,
    /segment\.dataset\.settingsSection = label;/, // the English label still identifies the section
    /settingsText,\n\s+noteDiagnostic,/, // published
  ]) assert.match(runtimeSrc, re, String(re));
  const rows = read("extension/settings/controllers/ZentralSettingsRows.js");
  assert.equal((rows.match(/label\.textContent = st\(labelText\);/g) || []).length, 6);
  assert.equal((rows.match(/sublabel\.textContent = st\(sublabelText\);/g) || []).length, 6);
  assert.match(rows, /optionEl\.textContent = st\(opt\.label\);/);
  assert.doesNotMatch(rows, /\blabel\.textContent = labelText;/, "no untranslated sink is left");
});

// ---- the Shell's hand-written markup is translated by an exact-match DOM pass ----
const SHELL_SAME = new Set(["Alt", "Alt+Q", "Zentral Extended: bgalazka186/Zentral-Sine-extended", "Original Zentral base: Michele501st/Zentral-Sine"]);
const shellSrc = read("extension/settings/controllers/ZentralSettingsShell.js");
const shellTexts = [...new Set([
  ...[...shellSrc.matchAll(/>([^<>{}`$]{3,}?)</g)].map((m) => m[1]),
  ...[...shellSrc.matchAll(/\b(?:title|placeholder|aria-label)="([^"$]{3,})"/g)].map((m) => m[1]),
].map((t) => t.replace(/\s+/g, " ").trim()).filter((t) => /[A-Za-z]{3}/.test(t) && !/&&|=>|;$|^\/\//.test(t)))];
test("every visible text in the Shell's hand-written HTML has a Polish text", () => {
  assert.ok(shellTexts.length >= 90, "found " + shellTexts.length);
  const missing = shellTexts.filter((t) => !(t in pl) && !SHELL_SAME.has(t));
  assert.deepEqual(missing, [], "untranslated: " + missing.map((t) => t.slice(0, 60)).join(" | "));
});
test("the Shell's dynamic messages go through settingsText too", () => {
  for (const key of ["Saving to: {path}", "✓ Copied!", "⚠️ Failed", "✓ Exported!", "Submitting...", "Preparing report...", "✓ Issue #{n} created!", "Enabled", "Disabled", "Press keys..."])
    assert.ok(key in pl, key);
  assert.doesNotMatch(shellSrc, /\.textContent = "(?:Export|Copy|Default Folder|Press keys\.\.\.|Preparing report\.\.\.|✓ Exported!)"/, "no untranslated sink is left");
  assert.match(shellSrc, /const st = \(text, params\) => runtime\?\.settingsText\?\.\(text, params\) \?\? text;/);
});
{
  const from = runtimeSrc.indexOf("  const settingsTranslated = new WeakSet();"), to = runtimeSrc.indexOf("  function organizeNativeSettings(modal) {");
  assert.ok(from > 0 && to > from);
  const mkNode = (value, tag = "span") => ({ nodeValue: value, parentElement: { localName: tag } });
  const mkEl = (attrs) => ({ attrs: { ...attrs }, getAttribute(n) { return n in this.attrs ? this.attrs[n] : null; }, setAttribute(n, v) { this.attrs[n] = v; } });
  function dom(nodes, elements, lang) {
    const warns = [];
    const m = make({ central: lang });
    const ctx = vm.createContext({
      settingsLanguage: () => (lang === "pl" ? "pl" : "en"),
      settingsTable: (code) => (code === "pl" ? JSON.parse(read("extension/settings/i18n/pl.json")) : null),
      console: { warn: (...a) => warns.push(a.join(" ")) },
      document: { createTreeWalker: () => { let i = -1; return { nextNode: () => nodes[++i] || null }; } },
      WeakSet, Object, String, Array,
    });
    vm.runInContext(runtimeSrc.slice(from, to) + "\nglobalThis.go = translateSettingsDom;", ctx);
    const root = { querySelectorAll: () => elements };
    return { run: () => ctx.go(root), warns, m };
  }
  test("the DOM pass translates exact matches, keeps the spaces around them, and leaves everything else alone", () => {
    const nodes = [mkNode("\n   Apps Placement  \n"), mkNode("Some text nobody translated"), mkNode("Apps", "script"), mkNode("Apps", "style"), mkNode("Apps", "textarea"), mkNode("Close   Settings")];
    const els = [mkEl({ title: "Close Settings", placeholder: "Brief summary of the issue...", "aria-label": "Unknown label" })];
    const d = dom(nodes, els, "pl");
    d.run();
    assert.equal(nodes[0].nodeValue, "\n   Rozmieszczenie aplikacji  \n");
    assert.equal(nodes[1].nodeValue, "Some text nobody translated");
    assert.deepEqual([nodes[2].nodeValue, nodes[3].nodeValue, nodes[4].nodeValue], ["Apps", "Apps", "Apps"], "script/style/textarea are never touched");
    assert.equal(nodes[5].nodeValue, "Zamknij ustawienia", "runs of whitespace inside the text still match");
    assert.deepEqual(els[0].attrs, { title: "Zamknij ustawienia", placeholder: "Krótkie podsumowanie problemu...", "aria-label": "Unknown label" });
    assert.deepEqual(d.warns, []);
  });
  test("English does nothing, and a node is translated once (a second pass cannot double-translate)", () => {
    const en = [mkNode("Apps Placement")];
    dom(en, [], "en").run();
    assert.equal(en[0].nodeValue, "Apps Placement");
    const nodes = [mkNode("Apps")];
    const d = dom(nodes, [], "pl");
    d.run();
    assert.equal(nodes[0].nodeValue, "Aplikacje");
    nodes[0].nodeValue = "Apps"; // code later puts English back into the same node: it was handled already
    d.run();
    assert.equal(nodes[0].nodeValue, "Apps");
  });
  test("it is wired as the tail of every organize pass", () => {
    assert.match(runtimeSrc, /function organizeNativeSettings\(modal\) \{\s*organizeNativeSettingsCore\(modal\);\s*translateSettingsDom\(modal\);\s*\}/);
    assert.match(runtimeSrc, /runtime\.organizeSettings = organizeNativeSettings;/);
  });
}
test("every Notes setting text (labels, descriptions, options) has a Polish text", () => {
  const notes = json("additional/notes/settings.json");
  assert.ok(notes.schema.length >= 120);
  const missing = [];
  for (const item of notes.schema) for (const t of textsOf(item)) if (!(t in pl)) missing.push(t.slice(0, 60));
  assert.deepEqual(missing, [], "untranslated Notes texts: " + missing.join(" | "));
});
test("a schema row's label is translated whole, then the bracketed unit note is dropped (the readout shows it)", () => {
  assert.match(runtimeSrc, /const fullLabel = settingsText\(item\.label\);\s*label\.textContent = fullLabel\.replace\(\/\\s\*\\\(\[\^\)\]\*\\\)\\s\*\$\/, ""\) \|\| fullLabel;/);
  const strip = (t) => t.replace(/\s*\([^)]*\)\s*$/, "") || t;
  assert.equal(strip(pl["Text size (px, 8–40)"]), "Rozmiar tekstu");
  assert.equal(strip("(px)"), "(px)", "a label that is only a note keeps it");
  assert.ok(!/\)\s*\(/.test(pl["Text size (px, 8–40)"]));
});
test("every Widgets, Boost, Colorful folders and Video setting text has a Polish text (numbers, units and technical tokens excepted)", () => {
  const TOKENS = new Set(["auto", "frame", "actor", "direct", "contain", "cover"]);
  const readsSame = (t) => TOKENS.has(t) || !/[A-Za-z]{4}/.test(t) || /^\d+(?:[.,]\d+)?\s*(?:px|ms|FPS)$/.test(t);
  const missing = [];
  for (const mod of ["widgets", "boost", "folders", "video"]) {
    const d = json(`additional/${mod}/settings.json`);
    for (const item of d.schema) for (const t of textsOf(item)) if (!(t in pl) && !readsSame(t)) missing.push(mod + ": " + t.slice(0, 50));
  }
  assert.deepEqual(missing, [], "untranslated: " + missing.join(" | "));
});
test("every t(\"...\") the Video card shows has a Polish text", () => {
  // The dead-entry test above proves nothing in the table is unused. It does NOT prove the
  // reverse — and for two rounds it did not: six t() strings (including "Player did not
  // start") had no Polish text and the owner would have read English in a Polish window.
  // strings the owner sees are the t() literal; nothing else translates them.
  const missing = [];
  for (const rel of ["additional/video/ZentralVideoPreview.uc.js", "additional/video/controllers/ZentralVideoSidebar.js"])
    for (const m of read(rel).matchAll(/(?<![\w$.])t\("([^"]+)"\)/g))
      if (!(m[1] in pl)) missing.push(rel.split("/").pop() + ": " + m[1]);
  assert.deepEqual([...new Set(missing)], [], "no Polish text for: " + [...new Set(missing)].join(" | "));
});
test("every other settings file's texts (appearance, core loader, panels, navigation, apps, groups, tabs, RSS, Library, theme, diagnostics) have a Polish text", () => {
  // Every settings file is covered now (the appearance block and the core loader file were the last two).
  const LATER = [];
  const FINISHED_ELSEWHERE = ["additional/notes/", "additional/video/", "additional/widgets/", "additional/boost/", "additional/folders/"];
  const BRANDS = new Set(["DuckDuckGo", "Startpage", "Brave Search", "Yahoo Search", "Ecosia", "Qwant", "YouTube", "Wikipedia", "Reddit", "GitHub"]);
  const readsSame = (t) => BRANDS.has(t) || !/[A-Za-z]{4}/.test(t);
  const missing = [];
  let files = 0;
  for (const file of walk(root)) {
    const rel = path.relative(root, file).split(path.sep).join("/");
    if (!/settings\.json$/.test(rel) || rel.includes("standalone") || rel.startsWith("docs/") || rel.startsWith("tests/")) continue;
    if (LATER.includes(rel) || FINISHED_ELSEWHERE.some((d) => rel.startsWith(d))) continue;
    let d; try { d = JSON.parse(fs.readFileSync(file, "utf8")); } catch (_) { continue; }
    if (!d || !Array.isArray(d.schema)) continue;
    files++;
    for (const item of d.schema) for (const t of textsOf(item)) if (!(t in pl) && !readsSame(t)) missing.push(rel.split("/").slice(-2).join("/") + ": " + t.slice(0, 50));
  }
  assert.ok(files >= 16, "checked " + files + " settings files");
  assert.deepEqual(missing, [], "untranslated: " + missing.join(" | "));
});
test("a mod's own on-screen text goes through the same table, and English stays the key", () => {
  // Not a translations-coverage test: it is the wiring. Three mods now ask the runtime for their display text, and each
  // one must fall back to the English string when the runtime is absent (a standalone module) or has no table.
  const pairs = [
    ["additional/rss/ZentralRssDisplay.uc.js", /const label = \(text\) => \(typeof ZentralRuntime\?\.settingsText === "function" \? ZentralRuntime\.settingsText\(text\) : text\);/],
    ["additional/library/ZentralLibraryResize.uc.js", /note\.textContent = typeof runtime\.settingsText === "function" \? runtime\.settingsText\(noteText\) : noteText;/],
    ["additional/video/ZentralVideoPreview.uc.js", /const t = \(text\) => \(typeof ZentralRuntime\?\.settingsText === "function" \? ZentralRuntime\.settingsText\(text\) : text\);/],
  ];
  for (const [rel, pattern] of pairs) {
    const src = read(rel);
    assert.match(src, pattern, rel + " asks the runtime for its display text and keeps English as the fallback");
    // The English text must still BE the key: no translation may be hard-coded in the mod.
    assert.doesNotMatch(src, /\bPolish\b|\bPolsku\b/, rel + " carries no translation of its own");
  }
  // And the three buttons the RSS card shows really are in the table, so the wiring has something to find.
  assert.equal(pl.Open, "Otwórz");
  assert.equal(pl.Dismiss, "Odrzuć");
  assert.equal(pl["Dismiss all"], "Odrzuć wszystko");
});

test("progress report: how much of the schema's own text (numbers and units aside) is translated", () => {
  let all = 0, done = 0;
  for (const item of schema.values()) for (const t of textsOf(item)) { if (!/[A-Za-z]{4}/.test(t)) continue; all++; if (t in pl) done++; } // numbers and units read the same in Polish
  console.log(`   (schema texts translated: ${done}/${all}, ${Math.round((100 * done) / all)}%)`);
  assert.ok(done > 0);
});
console.log(`\n${passed} passed`);
