#!/usr/bin/env node
/* SETTINGS CLEANUP PASS -- DIAGNOSIS ONLY (docs/archive/todo-2026-12-08/TODO_OPEN_ITEMS.md §10.7).
 *
 * Finds the two defects the owner asked about, and nothing else:
 *
 *   A. a preference CODE READS that no schema owns        -> the value has no settings row
 *   B. a schema ROW that no code path reads              -> a switch that changes nothing
 *
 * It is deliberately conservative, because "DO NOT GUESS ANYTHING MAKE 100% SURE": every row it
 * prints is a place a human can open and check, and a key built at runtime is NOT reported as
 * dead unless its leaf name appears nowhere in the tree at all. The categories are:
 *
 *   A-orphan     read by code, owned by no schema and not declared as an external pref.
 *                Usually a NATIVE Zen/Firefox pref the project changes on purpose; each needs a
 *                line in the owning manifest's `externalPrefs` (or it is a leftover).
 *   A-dangling   read by code, not owned, and its name matches nothing known -- the strongest
 *                candidate for a typo. Reported separately so a real bug is not lost in a list of
 *                native prefs.
 *   B-unknown    schema row whose FULL key appears in no source file.
 *   B-dynamic    schema row whose full key appears nowhere, but whose LEAF name does -- the prefix
 *                or the leaf is concatenated at runtime (`PREFIX + "enabled"`, `number(".x")`).
 *                Not dead, and not reported as dead; listed so the count adds up.
 *
 * `--write` regenerates docs/settings-audit.md. `--json` prints the same data for a script.
 * NOTHING IS DELETED, RENAMED OR EDITED BY THIS TOOL.
 */
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const REPORT = "docs/settings-audit.md";
// `tools/` is deliberately NOT skipped for reading settings (some probes read real prefs), but a
// tool naming a key it scans for is not the product reading it -- see `isTool`.
const TOOL_DIR = "tools/";
const SKIP = new Set([".git", "node_modules", "docs", "tests", "upstream", "patches", ".cache"]);
const CODE = /\.(js|cjs|mjs)$/;
const PREF = /["'`]((?:zen|browser|ui|toolkit|layout|extensions|zentral)\.[A-Za-z0-9_.-]+)["'`]/g;

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}
const rel = (file) => path.relative(ROOT, file).split(path.sep).join("/");

function collect() {
  const files = walk(ROOT);
  const code = files
    .filter((file) => CODE.test(file) && !/\.standalone\.uc\.js$/.test(file))
    .map((file) => ({ file: rel(file), text: fs.readFileSync(file, "utf8") }));

  // Owner schemas: the only place a pref is "declared" for code. `preferences.json` is the
  // generated Sine UI list, so it is NOT used as an owner here (it is generated from these).
  const owned = new Map();
  for (const file of files.filter((f) => f.endsWith("settings.json") && !f.includes("standalone"))) {
    let data;
    try { data = JSON.parse(fs.readFileSync(file, "utf8")); } catch (_) { continue; }
    if (!data.owner || !Array.isArray(data.schema)) continue;
    for (const item of data.schema) if (item.property) owned.set(item.property, rel(file));
  }
  // Native/other-mod prefs a package says it changes, with the manifest that says so.
  const external = new Map();
  for (const file of files.filter((f) => f.endsWith("standalone.json"))) {
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    for (const pref of data.externalPrefs || []) external.set(pref, rel(file));
  }
  // The native-browser settings panel edits real Zen/Firefox prefs by design.
  const nativePanel = code.find((entry) => entry.file.endsWith("ZentralNativeBrowserSettings.js"));
  // Third half of §10.7: schema `defaultValue` vs the fallback the code passes to its reader. The
  // checker already exists and is reused, not rewritten: a user whose pref is unset sees the
  // schema value in the UI, so a different code fallback means the UI lies.
  const drift = (() => {
    try {
      return require("./check-default-drift.cjs").scan();
    } catch (error) {
      return [{ key: "(default-drift check failed)", code: String(error && error.message) }];
    }
  })();

  // TWO QUESTIONS, TWO SETS. They were one set in my first version, and the tool then reported
  // 224 "settings nothing reads" while `ZentralAppearance.js` names `show_chevron` at line 27.
  //
  //   mentions -- "is this key named anywhere in the tree at all?"  (direction B: is it dead?)
  //   reads    -- "does code actually ask the browser for this?"    (direction A: is it owned?)
  //
  // A key as an OBJECT KEY (`schema: "zentral.video.matrix.v1"`) is a MENTION but not a READ:
  // the video diagnostics write that string into a JSON report. That distinction is the whole
  // fix; using one set for both questions made the audit useless in both directions.
  const mentions = new Map();
  const reads = new Map();
  const readKinds = new Map();
  for (const { file, text } of code) {
    text.split("\n").forEach((line, index) => {
      const isObjectKey = (column) => /[:{]\s*["'`]?$/.test(line.slice(0, column).split("//")[0]);
      // A fragment joined to something else is not a key: `PREFIX + "part"` or `"part" + SUFFIX`.
      // Read the literal that holds this match and look at the character on either side of it.
      const isConcatenated = (literalStart) => {
        const before = line.slice(0, literalStart).trimEnd();
        if (/\+$/.test(before)) return true;
        const rest = line.slice(literalStart).slice(1);
        const close = rest.search(/["'`]/);
        if (close < 0) return false;
        return /^\s*\+/.test(rest.slice(close + 1));
      };
      for (const match of line.matchAll(PREF)) {
        const pref = match[1];
        // `endswith(".")` is `PREFIX + name`; `endswith("_")` is an OBSERVER on a subtree
        // (`addObserver("zen.workspace.bgalazka.hide_", …)`). Neither is a preference.
        if (pref.endsWith(".") || pref.endsWith("_")) continue;
        const where = file + ":" + (index + 1);
        if (!mentions.has(pref)) mentions.set(pref, []);
        mentions.get(pref).push(where);
        // A key inside a `NAME: "pref"` CONSTANT is a mention, not a read: the read happens
        // wherever the constant is used, and that is what `reads` is for.
        if (isObjectKey(match.index)) continue;
        // HOW it is read is the evidence a human needs to classify the row without guessing:
        // a `getBoolPref` is a setting somebody toggles, a `getStringPref` holding JSON is data.
        const how = /(getBoolPref|getIntPref|getStringPref|setBoolPref|setIntPref|setStringPref|addObserver|getPref|setPref)\b/.exec(line.slice(0, match.index));
        const readKind = how ? how[1] : "other";
        // A scanner listing key names (`tools/audit-settings.cjs`, `check-default-drift`) is
        // examining prefs, not owning them. Counted as a mention only.
        if (file.startsWith(TOOL_DIR)) continue;
        // `PREFIX + "part"` is a key being ASSEMBLED; the assembled result is what is read.
        if (isConcatenated(line, match.index)) continue;
        // A file name is not a preference: `ui.json` is a data file, and the build's own pref
        // scan already skips this shape. Skipping it here keeps the audit's rows honest.
        if (/^[A-Za-z][A-Za-z0-9_.-]*\.(?:json|jsonl|tmp|md|txt)$/.test(pref)) continue;
        if (!reads.has(pref)) reads.set(pref, []);
        reads.get(pref).push(where);
        if (!readKinds.has(pref)) readKinds.set(pref, new Set());
        readKinds.get(pref).add(readKind);
      }
    });
  }

  // A concat segment is safe to build the key when it is joined to ITSELF: `default_ + part`
  // as a prefix, or `+ part + "_opacity"` as a suffix. The segment must be delimited by `+` on
  // both sides (in a string), which is exactly the shape `PREFIX + "default_" + part` and
  // `"default_" + part + "_opacity"` have. `"only_when_not_pushing"` used to be appended to a
  // PREF constant that is later extended, which no segment rule can prove -- such a key stays in
  // B-unknown on purpose.
  const segments = new Set();
  for (const { text } of code) {
    for (const match of text.matchAll(/["'`]([a-z0-9_]+_[a-z0-9_]*)["'`]\s*\+/g)) segments.add(match[1]);
    for (const match of text.matchAll(/\+\s*["'`](_[a-z0-9_]+)["'`]/g)) segments.add(match[1]);
  }

  // A pref read through a HELPER, not spelled out at the call site. Two shapes exist in this tree and both were
  // reported as "no evidence of a read" until this rule was added (A4): a constant PREFIX plus a literal suffix
  // (`Services.prefs.getIntPref(PREF + key, …)` called as `number(".minimum_content_width_px", …)`, where `key` is
  // the caller's argument), and a constant prefix plus a literal suffix in its own statement
  // (`getBoolPref(PREF + ".animate_content", …)`). `PREF` and the helper are bound within the same file, which is
  // what makes this a proof and not a guess: the helper's body shows `PREF + key`, so a call `name(".leaf")` reads
  // `PREF + ".leaf"`, and `PREF` is that file's own literal.
  const lineAt = (text, index) => text.slice(0, index).split("\n").length;
  const helperReads = new Map(); // pref -> file:line
  for (const { file, text } of code) {
    const prefixes = [...text.matchAll(/\bconst\s+([A-Za-z_$][\w$]*)\s*=\s*["'`]([^"'`]+)["'`]/g)]
      .filter((m) => /^[a-z]+(?:\.[a-z0-9_]+)+$/.test(m[2]) && !/\.json$/.test(m[2]))
      .map((m) => ({ name: m[1], value: m[2] }));
    if (!prefixes.length) continue;
    const byPrefix = (line, offset) =>
      prefixes.find((p) => new RegExp("\\b" + p.name + "\\s*\\+").test(line.slice(0, offset)));
    // (1) a helper that takes the suffix: `function number(key, …) { … getIntPref(PREF + key, …) }`
    const helpers = [];
    for (const match of text.matchAll(/function\s+([A-Za-z_$][\w$]*)\s*\(\s*([A-Za-z_$][\w$]*)/g)) {
      const body = text.slice(match.index, match.index + 600);
      const readsKey = new RegExp("get(?:Int|Bool|String|Char)Pref\\(\\s*([A-Za-z_$][\\w$]*)\\s*\\+\\s*" + match[2] + "\\b").exec(body);
      if (readsKey) helpers.push({ name: match[1], prefix: readsKey[1] });
    }
    for (const helper of helpers) {
      const prefix = prefixes.find((p) => p.name === helper.prefix);
      if (!prefix) continue;
      const callPattern = new RegExp("\\b" + helper.name + "\\(\\s*[\"']([^\"']+)[\"']", "g");
      for (const call of text.matchAll(callPattern)) {
        const pref = prefix.value + call[1];
        if (!helperReads.has(pref)) helperReads.set(pref, file + ":" + lineAt(text, call.index) + " via " + helper.name + "()");
      }
    }
    // (2) a read on one statement: `… getIntPref(PREF + ".animate_content", …)`
    const oneLine = /(?:get|set)(?:Int|Bool|String|Char)Pref\(\s*([A-Za-z_$][\w$]*)\s*\+\s*(["'\x60])([^"'\x60]+)\2/g;
    for (const read of text.matchAll(oneLine)) {
      const prefix = prefixes.find((p) => p.name === read[1]);
      if (!prefix) continue;
      // `PREFIX + "." + suffix` is NOT the key `PREFIX.` — the suffix is a variable, which the concat-segment rule
      // already handles. Keeping the bare prefix as a "read" put `…sidebar_startup_recalculate.` into the orphan list
      // (A4, first run). Only the literal suffix belongs to this rule.
      const after = text.slice(read.index + read[0].length, read.index + read[0].length + 12);
      if (/^\s*\+/.test(after) && read[3].endsWith(".")) continue;
      const pref = prefix.value + read[3];
      if (!helperReads.has(pref)) helperReads.set(pref, file + ":" + lineAt(text, read.index) + " via " + prefix.name + " + literal");
    }
  }
  // A helper-proven read is a read, not a mention: it says WHO reads the key, which is the question the audit asks.
  for (const [pref, where] of helperReads) {
    if (!reads.has(pref)) reads.set(pref, []);
    if (!reads.get(pref).includes(where)) reads.get(pref).push(where);
    if (!readKinds.has(pref)) readKinds.set(pref, new Set());
    readKinds.get(pref).add("helper");
    if (!mentions.has(pref)) mentions.set(pref, []);
    if (!mentions.get(pref).includes(where)) mentions.get(pref).push(where);
  }

  const orphanReads = [...reads].filter(([pref]) => !owned.has(pref) && !external.has(pref));
  const unknownDead = [];
  const dynamicDead = [];
  for (const [pref, owner] of owned) {
    if (mentions.has(pref)) continue;
    const leaf = pref.split(".").pop();
    const proven = [...segments].filter((segment) => pref.includes(segment));
    if (proven.length) {
      dynamicDead.push({ pref, owner, via: proven.map((segment) => "cross concatenation: " + segment) });
      continue;
    }
    const leafPattern = new RegExp("[\"'`]" + leaf.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "[\"'`]");
    const leafHits = code.filter((entry) => leafPattern.test(entry.text)).map((entry) => entry.file);
    // The leaf alone is NOT proof that the key is built: it is listed with its evidence and kept
    // out of the "nothing found" list, so that list stays small enough to open by hand.
    if (leafHits.length) dynamicDead.push({ pref, owner, via: leafHits.map((file) => "leaf quoted in " + file) });
    else unknownDead.push({ pref, owner, leafSeenIn: leafHits });
  }

  // A helper-proven read is listed as B* (key built at runtime) with its evidence, so the report shows WHERE it is
  // read instead of dropping the row. Without this the pref would be skipped by the loop above (it is mentioned) and
  // appear in neither list, which reads as "not audited" rather than "proven".
  for (const [pref, where] of helperReads) {
    if (!owned.has(pref)) continue;
    const row = dynamicDead.find((entry) => entry.pref === pref);
    if (row) row.via.push("read via " + where);
    else dynamicDead.push({ pref, owner: owned.get(pref), via: ["read via " + where] });
  }

  // A native-panel read is expected: the panel IS the owner of that pref from the user's side.
  const nativePanelPrefs = new Set(
    nativePanel ? [...nativePanel.text.matchAll(PREF)].map((m) => m[1]) : [],
  );

  return { code, owned, external, reads, mentions, readKinds, orphanReads, unknownDead, dynamicDead, nativePanelPrefs, drift };
}

function classify(data) {
  const orphans = data.orphanReads.map(([pref, hits]) => ({
    pref,
    hits,
    how: [...(data.readKinds.get(pref) || ["other"])].sort().join(" / "),
    kind: data.nativePanelPrefs.has(pref) ? "native-panel" : "orphan",
  }));
  return {
    generatedAt: new Date().toISOString().slice(0, 10),
    totals: {
      owned: data.owned.size,
      read: data.reads.size,
      mentioned: data.mentions.size,
      orphans: orphans.length,
      unknownDead: data.unknownDead.length,
      dynamicDead: data.dynamicDead.length,
      drift: data.drift.length,
    },
    orphans,
    unknownDead: data.unknownDead,
    dynamicDead: data.dynamicDead,
    drift: data.drift,
  };
}

function markdown(result) {
  const lines = [
    "# Settings audit (docs/archive/todo-2026-12-08/TODO_OPEN_ITEMS.md §10.7)",
    "",
    "Generated by `node tools/audit-settings.cjs --write`. Diagnosis only: **no preference was",
    "deleted, renamed or edited**. Every row is a place to open and check.",
    "",
    "| | count |",
    "| :-- | --: |",
    "| owner schema rows | " + result.totals.owned + " |",
    "| preferences read by code | " + result.totals.read + " |",
    "| A: read, owned by no schema, not declared external | " + result.totals.orphans + " |",
    "| B: schema row with no evidence of a read (open each one) | " + result.totals.unknownDead + " |",
    "| B (dynamic): leaf name appears, so the key is built at runtime | " + result.totals.dynamicDead + " |",
    "| C: declared default differs from the code fallback | " + result.totals.drift + " |",
    "",
    "## A. Read by code, declared nowhere",
    "",
    "`kind: native-panel` entries are read by `ZentralNativeBrowserSettings.js`, the panel that",
    "edits **native** Zen/Firefox preferences by design — those rows are the feature, not a bug.",
    "Everything listed as `orphan` needs one line in the owning `standalone.json`'s `externalPrefs`",
    "(if it is a native pref Zentral changes on purpose) or an owner schema row (if it is ours),",
    "or it is a leftover read. **Do not add them until the owner approves each.**",
    "",
    "| pref | kind | how | named at |",
    "| :-- | :-- | :-- | :-- |",
    ...result.orphans
      .sort((a, b) => a.kind.localeCompare(b.kind) || a.pref.localeCompare(b.pref))
      .map((row) => "| `" + row.pref + "` | " + row.kind + " | " + row.how + " | " + row.hits.slice(0, 4).join("<br>") + " |"),
    "",
    "## B. Schema rows whose full key appears in no source file",
    "",
    "These are the candidates for \"a setting that changes nothing\". Each must be opened before",
    "any decision. The `leaf seen in` column says where the bare part name appears: a hit there",
    "means the key is probably assembled by a rule the previous version missed, and a blank cell",
    "means nothing in the tree mentions it at all.",
    "",
    "| pref | declared in | leaf seen in |",
    "| :-- | :-- | :-- |",
    ...result.unknownDead.sort((a, b) => a.pref.localeCompare(b.pref)).map((row) =>
      "| `" + row.pref + "` | " + row.owner + " | " + (row.leafSeenIn?.slice(0, 3).join("<br>") || "") + " |"),
    "",
    "## B (dynamic). Full key absent, leaf present — built at runtime",
    "",
    "Listed so the counts add up and so nobody re-reports them as dead. Example:",
    "`folder_colors.default_back` is `PREFIX + \"default_back\"` with `PREFIX =",
    "\"zen.workspace.zentral.folder_colors.\"`.",
    "",
    "| pref | declared in | leaf seen in |",
    "| :-- | :-- | :-- |",
    ...result.dynamicDead
      .sort((a, b) => a.pref.localeCompare(b.pref))
      .map((row) => "| `" + row.pref + "` | " + row.owner + " | " + row.via.slice(0, 3).join("<br>") + " |"),
    "",
    "## C. Declared default differs from the code fallback",
    "",
    "From `tools/check-default-drift.cjs` (the same check the build loop runs). The schema",
    "`defaultValue` is what the Settings window shows for a pref the user never touched, so a",
    "different fallback in code means the window promises one thing and the feature does another.",
    "",
    "| pref | in schema | in code | where |",
    "| :-- | :-- | :-- | :-- |",
    ...(result.drift.length
      ? result.drift.map((row) =>
          "| `" + row.key + "` | `" + JSON.stringify(row.schema) + "` | `" + JSON.stringify(row.code) + "` | " +
          (row.file ? row.file + ":" + row.line : "check failed") + " |")
      : ["| (none) | — | — | defaults agree |"]),
    "",
  ];
  return lines.join("\n");
}

const result = classify(collect());
if (process.argv.includes("--json")) {
  console.log(JSON.stringify(result, null, 2));
} else if (process.argv.includes("--write")) {
  fs.writeFileSync(path.join(ROOT, REPORT), markdown(result));
  console.log("wrote " + REPORT);
} else {
  const t = result.totals;
  console.log("owner schema rows: " + t.owned + ", read by code: " + t.read + ", named anywhere: " + t.mentioned);
  console.log("A  read but declared nowhere: " + t.orphans +
    " (" + result.orphans.filter((row) => row.kind === "native-panel").length + " are the native settings panel)");
  console.log("B  schema rows with no evidence of a read: " + t.unknownDead + " (open each; leaf hits listed in the report)");
  console.log("B* dynamic (leaf present, key built at runtime): " + t.dynamicDead);
  console.log("C  declared default differs from the code fallback: " + t.drift);
  if (process.argv.includes("--verbose")) for (const row of [...result.orphans, ...result.unknownDead]) console.log("  " + (row.kind || "B") + " " + row.pref);
  console.log("run with --write to regenerate " + REPORT);
}
