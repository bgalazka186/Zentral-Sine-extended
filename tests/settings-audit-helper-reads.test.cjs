"use strict";
/* A4 — the audit's recognition rule for a pref read through a HELPER.
 *
 * `docs/settings-audit.md` had exactly two rows in group B (a schema row with no evidence of a read):
 * `…library_resize.minimum_content_width_px` and `…library_resize.animate_content`. Both ARE read:
 *
 *   - `number(".minimum_content_width_px", 200, 0, 1000)` → `function number(key, …) { … getIntPref(PREF + key, …) }`
 *   - `Services.prefs.getBoolPref(PREF + ".animate_content", false)`
 *
 * and `PREF` is the file's own literal. The audit's leaf scan could not see either, so it reported "no evidence" for
 * code that exists — the one failure mode a settings audit must not have, because the fix a reader would reach for is
 * to delete a live preference. So the rule moved, not the preference. This file pins the rule on those two real
 * shapes, on a shape it must NOT match, and on the audit's output.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const root = path.join(__dirname, "..");
const TOOL = path.join(root, "tools", "audit-settings.cjs");

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };
// The tool resolves its tree as `../` from its own location, so a fixture tree gets a COPY of the tool inside it
// (the same trick `tests/settings-audit.test.cjs` documents for the audit tools).
const auditJson = (cwd) => {
  const tools = path.join(cwd, "tools");
  fs.mkdirSync(tools, { recursive: true });
  fs.copyFileSync(TOOL, path.join(tools, "audit-settings.cjs"));
  return JSON.parse(
    execFileSync(process.execPath, [path.join(tools, "audit-settings.cjs"), "--json"], { cwd, encoding: "utf8" }),
  );
};

// ---- a fixture tree: one mod, one helper-read pref, one literal-read pref, one unread pref ----------
function fixture(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "settings-helper-"));
  const write = (rel, body) => {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, body);
  };
  for (const [rel, body] of Object.entries(files)) write(rel, body);
  write("docs/.keep", "");
  return dir;
}

// The generated Sine list (`preferences.json`) is NOT an owner: the audit reads only settings.json.
const SCHEMA = JSON.stringify([
  { property: "zen.test.mod.by_helper", type: "string", defaultValue: "200" },
  { property: "zen.test.mod.by_literal", type: "checkbox", defaultValue: false },
  { property: "zen.test.mod.never_read", type: "checkbox", defaultValue: true },
]);
// The owner schema is what makes a pref "declared": `{ owner, schema: [...] }`, the shape every mod's
// settings.json has.
const SETTINGS = JSON.stringify({
  owner: "test",
  schema: [
    { property: "zen.test.mod.by_helper", category: "test", section: "Test", label: "Helper", type: "string", defaultValue: "200" },
    { property: "zen.test.mod.by_literal", category: "test", section: "Test", label: "Literal", type: "checkbox", defaultValue: false },
    { property: "zen.test.mod.never_read", category: "test", section: "Test", label: "Unread", type: "checkbox", defaultValue: true },
  ],
});
const SOURCE = `
const PREF = "zen.test.mod";
function number(key, fallback, min, max) {
  let value;
  try {
    value = Services.prefs.getIntPref(PREF + key, fallback);
  } catch (_) {
    value = fallback;
  }
  return Math.max(min, Math.min(max, value));
}
const width = number(".by_helper", 200, 0, 1000);
const on = Services.prefs.getBoolPref(PREF + ".by_literal", false);
const assembled = Services.prefs.getStringPref(PREF + "." + key, "x");
`;

test("the two shapes the tree really uses are reads, and the assembled key is not", () => {
  const dir = fixture({
    "preferences.json": SCHEMA,
    "additional/test/settings.json": SETTINGS,
    "additional/test/ZentralTest.uc.js": SOURCE,
  });
  const result = auditJson(dir);
  const dead = result.unknownDead.map((row) => row.pref);
  assert.deepEqual(
    dead,
    ["zen.test.mod.never_read"],
    "only the pref nothing reads may be reported; got " + JSON.stringify(dead),
  );
  // The helper read and the literal read are both PROVEN now: they moved out of B and into B*.
  const dynamic = result.dynamicDead.map((row) => row.pref);
  assert.ok(dynamic.includes("zen.test.mod.by_helper"), "the helper-suffix read is proven");
  assert.ok(dynamic.includes("zen.test.mod.by_literal"), "the literal-suffix read is proven");
  // `PREF + "." + key` must not become the key `zen.test.mod.` — a bare prefix is not a preference.
  assert.ok(!result.orphans.some((row) => row.pref === "zen.test.mod."), "a variable suffix is not a key");
});

test("a helper read is a read, so the pref is no longer an orphan either", () => {
  // `by_literal` is read and owned; the point of the rule is that the audit's two lists stay disjoint.
  const dir = fixture({
    "preferences.json": SCHEMA,
    "additional/test/settings.json": SETTINGS,
    "additional/test/ZentralTest.uc.js": SOURCE,
  });
  const result = auditJson(dir);
  const orphans = result.orphans.map((row) => row.pref);
  for (const pref of ["zen.test.mod.by_helper", "zen.test.mod.by_literal"]) {
    assert.ok(!orphans.includes(pref), pref + " is owned and read, so it is not an orphan");
  }
});

test("the rule is scoped: a helper that does not concatenate the prefix is not evidence", () => {
  const dir = fixture({
    "preferences.json": SCHEMA,
    "additional/test/settings.json": SETTINGS,
    "additional/test/ZentralTest.uc.js": `
const PREF = "zen.test.mod";
function number(key, fallback) {
  return Number(Services.prefs.getStringPref(key, fallback));
}
const width = number(".by_helper", 200);
`,
  });
  const result = auditJson(dir);
  const dead = result.unknownDead.map((row) => row.pref);
  assert.ok(dead.includes("zen.test.mod.by_helper"), "the key is not PREF + key here, so nothing is proven");
});

test("the real tree has no 'no evidence of a read' row left, and the two A4 rows are proven", () => {
  const result = auditJson(root);
  assert.deepEqual(result.unknownDead, [], "group B is empty: " + JSON.stringify(result.unknownDead));
  const dynamic = new Set(result.dynamicDead.map((row) => row.pref));
  for (const pref of [
    "zen.workspace.zentral.experimental.library_resize.minimum_content_width_px",
    "zen.workspace.zentral.experimental.library_resize.animate_content",
  ]) {
    assert.ok(dynamic.has(pref), pref + " is proven read, with its evidence in the report");
  }
  // No live preference was removed to get here: both rows are still declared.
  const settings = JSON.parse(fs.readFileSync(path.join(root, "additional/library/settings.json"), "utf8"));
  const declared = JSON.stringify(settings);
  for (const pref of ["minimum_content_width_px", "animate_content"]) {
    assert.ok(declared.includes(pref), "the preference is still declared: " + pref);
  }
});

console.log(`\nsettings-audit-helper-reads (${passed} passed)`);
