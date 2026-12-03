"use strict";
/* P4 — the level-1 effects sheet and the tool that generates it.
 *
 * The sheet is not written by hand: tools/build-hardcore-css.cjs reads every stylesheet the full pack loads, finds
 * the declarations that ask for expensive paint work, and writes one override per source rule with the source
 * selector copied verbatim. Two things follow, and both are checked here against the committed file:
 *   - the sheet can only restyle what Zentral already styles (every selector in it exists in a source stylesheet);
 *   - it only ever turns a value off (`none`, `auto`, `normal`), always with `!important`.
 * The policy itself is pinned with a table: what level 1 removes, and what it must leave alone — ordinary
 * transitions above all, because several features wait for `transitionend`.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const ROOT = path.resolve(__dirname, "..");
const TOOL = path.join(ROOT, "tools/build-hardcore-css.cjs");
const tool = require(TOOL);
const {
  LARGE_BLUR_PX,
  OUT,
  build,
  collect,
  customProperties,
  neutralize,
  render,
  scan,
  shadowBlur,
  sourceFiles,
} = tool;

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log("ok -", name);
};
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const normalize = (selector) => selector.replace(/\s+/g, " ").trim();

/* ------------------------------------------------------------------ policy */
test("level 1 removes blurs, blend modes, layer hints, animations, `transition: all` and large shadows", () => {
  const cases = [
    ["backdrop-filter", "blur(6px)", "none"],
    ["backdrop-filter", "var(--glass)", "none", "an unknown value may be a blur"],
    ["backdrop-filter", "none", null],
    ["backdrop-filter", "inherit", null],
    ["filter", "blur(4px)", "none"],
    ["filter", "drop-shadow(0 8px 18px #0004)", "none"],
    ["filter", "var(--icon-filter)", "none"],
    ["filter", "drop-shadow(0 1px 2px rgba(0, 0, 0, 0.4))", null, "a two-pixel shadow is not a large one"],
    ["filter", "saturate(118%) drop-shadow(0 2px 4px rgba(0, 0, 0, 0.5))", null],
    ["filter", "saturate(35%) opacity(0.72)", null],
    ["filter", "grayscale(1)", null],
    ["filter", "none", null],
    ["mix-blend-mode", "multiply", "normal"],
    ["mix-blend-mode", "normal", null],
    ["will-change", "transform, opacity", "auto"],
    ["will-change", "auto", null],
    ["animation", "zn-in 0.14s ease-out", "none"],
    ["animation", "none", null],
    ["animation-name", "spin", "none"],
    ["transition", "all 0.15s ease", "none"],
    ["transition", "opacity 0.2s ease, all 0.3s", "none"],
    ["transition", "opacity 0.2s ease", null, "an ordinary transition stays: features wait for transitionend"],
    ["transition", "transform 0.2s ease, opacity 0.1s", null],
    ["transition-property", "all", "none"],
    ["transition-property", "opacity, transform", null],
    ["box-shadow", "0 10px 30px rgba(0, 0, 0, 0.35)", "none"],
    ["box-shadow", "0 4px 16px rgba(0, 0, 0, 0.35)", "none"],
    ["box-shadow", "0 2px 10px rgba(0, 0, 0, 0.3)", null],
    ["box-shadow", "0 0 0 2px #70afff", null, "an outline ring is not a shadow"],
    ["box-shadow", "inset 0 0 0 1px color-mix(in srgb, currentColor 45%, transparent)", null],
    ["box-shadow", "0 12px 32px color-mix(in srgb, black var(--zl-depth), transparent)", "none"],
    ["box-shadow", "var(--zentral-notes-ov-shadow)", "none", "an unknown shadow may be a large one"],
    ["box-shadow", "var(--bgalazka-look-rss-card-shadow, 0 6px 24px #0008)", "none"],
    ["box-shadow", "inset 2px 0 var(--zl-video-selected, #7d0000)", null, "a two-pixel marker whose colour is a variable"],
    ["box-shadow", "none", null],
    ["text-shadow", "0 0 12px red", null, "text shadows are not part of level 1"],
    ["color", "red", null],
    ["opacity", "0.5", null],
    ["", "", null],
  ];
  for (const [prop, value, expected, why] of cases)
    assert.equal(neutralize(prop, value), expected, `${prop}: ${value}${why ? " — " + why : ""}`);
  assert.equal(LARGE_BLUR_PX, 12);
});

test("a shadow's blur radius is the third length; a variable where a length goes makes it unknown", () => {
  assert.equal(shadowBlur("0 10px 30px rgba(0, 0, 0, 0.35)"), 30);
  assert.equal(shadowBlur("0 4px 16px rgba(0,0,0,.35)"), 16);
  assert.equal(shadowBlur("0 2px 10px rgba(0,0,0,.3)"), 10);
  assert.equal(shadowBlur("0 0 12px"), 12);
  assert.equal(shadowBlur("0 0 0 2px #70afff"), 0);
  assert.equal(shadowBlur("inset 0 0 0 1px color-mix(in srgb, currentColor 45%, transparent)"), 0);
  assert.equal(shadowBlur("0 1rem 2rem #000"), 32, "rem is estimated, only to rank a shadow as large");
  assert.equal(shadowBlur("0 0 0 1px var(--c, red)"), 0, "a variable after three lengths is the colour");
  assert.equal(shadowBlur("var(--x)"), null);
  assert.equal(shadowBlur("0 12px var(--blur)"), null);
  assert.equal(shadowBlur("0 0 calc(2px + 1px) 3px red"), null);
  assert.equal(shadowBlur("var(--s, rgba(0,0,0,.24) 0px 3px 8px 0px)"), null, "a fallback that is a shadow is not a colour");
  assert.equal(shadowBlur("inset 2px 0 var(--c, #7d0000)"), 0);
  assert.equal(shadowBlur("inset 2px 0 var(--c)", new Map([["--c", ["var(--other, #7d0000)"]]])), 0, "defined only as a colour");
  assert.equal(shadowBlur("inset 2px 0 var(--c)", new Map([["--c", ["0 4px 20px #000"]]])), null);
  assert.equal(shadowBlur("inset 2px 0 var(--c)", new Map()), null, "defined nowhere in the stylesheets");
});

test("custom properties are collected with every value the stylesheets give them", () => {
  const found = customProperties(":root { --a: red; --b: 0 4px 20px #000; }\n.x { --a: blue; color: var(--a); }");
  assert.deepEqual([...found.keys()], ["--a", "--b"]);
  assert.deepEqual(found.get("--a"), ["red", "blue"]);
  assert.deepEqual(found.get("--b"), ["0 4px 20px #000"]);
});

/* ------------------------------------------------------------------ scanner */
test("the scanner keeps comments, strings and data URLs out of the syntax, and skips keyframes", () => {
  const css = `
/* a comment with { braces } and ; inside */
.a { color: red; /* inner */ background: url("data:image/png;base64,AAA{b};"); }
.b::after { content: "}"; box-shadow: 0 10px 30px red; }
@media (min-width: 10px) { .c { animation: spin 1s linear infinite; } }
@keyframes spin { from { transform: rotate(0); } to { box-shadow: 0 20px 40px red; } }
`;
  const found = collect(css, "x.css");
  assert.deepEqual(
    found.map((entry) => [entry.selector, entry.chain.map((link) => link.at || link.rule), entry.overrides.map((o) => o.prop)]),
    [
      [".b::after", [], ["box-shadow"]],
      [".c", ["@media (min-width: 10px)"], ["animation"]],
    ],
  );
  const text = render(found);
  assert.match(text, /\.b::after \{\n  box-shadow: none !important;\n\}/);
  assert.match(text, /@media \(min-width: 10px\) \{\n\.c \{\n  animation: none !important;\n\}\n\}/);
  assert.doesNotMatch(text, /rotate|20px 40px/);
});

test("a declaration with no property (a parse leftover) is never turned into a rule", () => {
  const found = collect(".a { color: red; ; } .b { }", "x.css");
  assert.deepEqual(found, []);
  assert.equal(scan(".a { color: red }").children[0].children[0].prop, "color");
});

/* ------------------------------------------------------------------ the committed sheet */
const ALLOWED = {
  "box-shadow": ["none"],
  animation: ["none"],
  "animation-name": ["none"],
  transition: ["none"],
  "transition-property": ["none"],
  "backdrop-filter": ["none"],
  filter: ["none"],
  "mix-blend-mode": ["normal"],
  "will-change": ["auto"],
};
const sources = sourceFiles(ROOT);
const sourceText = new Map(sources.map((file) => [file, read(file)]));
const { entries, text } = build(ROOT);

test("the committed sheet is exactly what the tool generates now", () => {
  assert.equal(text, read(OUT), `${OUT} is stale: run node tools/build-hardcore-css.cjs`);
  assert.match(text, /GENERATED by tools\/build-hardcore-css\.cjs/);
  const check = spawnSync(process.execPath, [TOOL, "--check"], { cwd: ROOT, encoding: "utf8" });
  assert.equal(check.status, 0, check.stderr);
  const report = spawnSync(process.execPath, [TOOL, "--report"], { cwd: ROOT, encoding: "utf8" });
  assert.equal(report.status, 0, report.stderr);
  assert.match(report.stdout, new RegExp(`^${entries.length} override rules from \\d+ stylesheets`));
});

test("every override only switches a value off, with !important", () => {
  const rules = [];
  const walk = (node) => {
    for (const child of node.children) {
      if (child.type === "block") {
        if (!child.at && child.prelude) rules.push(child);
        walk(child);
      }
    }
  };
  walk(scan(text));
  assert.equal(rules.length, entries.length);
  let declarations = 0;
  for (const rule of rules)
    for (const decl of rule.children) {
      assert.equal(decl.type, "decl");
      assert.ok(ALLOWED[decl.prop], `unexpected property in the sheet: ${decl.prop}`);
      assert.ok(ALLOWED[decl.prop].includes(decl.value), `${decl.prop}: ${decl.value}`);
      assert.equal(decl.important, true, `${decl.prop} must be !important`);
      declarations++;
    }
  assert.equal(declarations, entries.reduce((total, entry) => total + entry.overrides.length, 0));
  assert.ok(declarations > 50, "the sheet is not empty: " + declarations);
});

test("every selector in the sheet is a selector Zentral already styles", () => {
  const known = new Set();
  for (const css of sourceText.values()) {
    const walk = (node) => {
      for (const child of node.children) {
        if (child.type !== "block") continue;
        if (!child.at && child.prelude) known.add(normalize(child.prelude));
        walk(child);
      }
    };
    walk(scan(css));
  }
  assert.ok(known.size > 2000);
  for (const entry of entries) assert.ok(known.has(normalize(entry.selector)), `not a Zentral selector: ${entry.selector}`);
});

test("the injected stylesheets are inputs too, and the mode's own button sheet asks for nothing", () => {
  const files = new Set(entries.map((entry) => entry.file));
  for (const injected of [
    "zentral/apps/styles/ZentralAppsInjected.css",
    "zentral/groups/styles/ZentralGroupsInjected.css",
    "extension/settings/styles/ZentralSettingsInjected.css",
  ])
    assert.ok(files.has(injected), injected + " is loaded outside the CSS manifest and must still be read");
  assert.ok(sources.includes("extension/performance/ZentralHardcore.css"));
  assert.deepEqual(collect(sourceText.get("extension/performance/ZentralHardcore.css"), "button"), []);
  assert.equal(files.has("extension/performance/ZentralHardcore.css"), false);
  assert.equal(files.has(OUT), false, "the sheet never neutralizes itself");
});

test("only `transition: all` is turned off; every other transition is left to run", () => {
  // The tree no longer holds a single `transition: all` (the last three were replaced by explicit properties), so the
  // committed sheet carries no transition override. The rule itself is still pinned, above, against `neutralize()`.
  const transitions = entries.flatMap((entry) => entry.overrides.filter((o) => o.prop.startsWith("transition")).map((o) => o.from));
  assert.equal(transitions.length, 0);
  for (const value of transitions) assert.match(value, /^all\b/);
  // Independently: the number of `transition: all…` declarations in the sources is the number of overrides.
  let all = 0;
  for (const css of sourceText.values())
    for (const match of css.matchAll(/(?:^|[;{]\s*)transition:\s*([^;}]+)/g)) if (/^all\b/.test(match[1].trim())) all++;
  assert.equal(all, transitions.length);
});

test("the tool refuses a stale sheet and writes a current one, in a throwaway tree", () => {
  const tree = fs.mkdtempSync(path.join(os.tmpdir(), "zentral-hardcore-"));
  try {
    for (const dir of ["loader", "zentral", "extension/performance", "additional"])
      fs.mkdirSync(path.join(tree, dir), { recursive: true });
    fs.writeFileSync(path.join(tree, "loader/a.css"), ".x { box-shadow: 0 10px 30px red; transition: opacity 0.2s; }\n");
    const env = { ...process.env, ZENTRAL_HARDCORE_ROOT: tree };
    const stale = spawnSync(process.execPath, [TOOL, "--check"], { cwd: ROOT, env, encoding: "utf8" });
    assert.equal(stale.status, 1);
    assert.match(stale.stderr, /is stale/);
    const written = spawnSync(process.execPath, [TOOL], { cwd: ROOT, env, encoding: "utf8" });
    assert.equal(written.status, 0, written.stderr);
    const sheet = fs.readFileSync(path.join(tree, OUT), "utf8");
    assert.match(sheet, /\.x \{\n  box-shadow: none !important;\n\}/);
    assert.doesNotMatch(sheet, /transition/);
    const fresh = spawnSync(process.execPath, [TOOL, "--check"], { cwd: ROOT, env, encoding: "utf8" });
    assert.equal(fresh.status, 0, fresh.stderr);
  } finally {
    fs.rmSync(tree, { recursive: true, force: true });
  }
});

console.log(`\nhardcore-effects-sheet (${passed} passed)`);
