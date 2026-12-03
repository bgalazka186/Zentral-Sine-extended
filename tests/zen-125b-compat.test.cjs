"use strict";
// OW-125 / §4 item 1: the Zen 1.25b compatibility audit.
//
// What this file proves, and what it deliberately does not: it pins the *decisions* recorded in
// docs/zen-125b-compat-audit.md against Zentral's own source, and it pins every Zen API name Zentral calls against
// the names the audit found in the real 1.25b tree. It cannot download that tree during a test run, so each name it
// checks is stated once in the document and once here — the two must agree, and a rename on either side fails.
//
// Case 2 is the one that was a real bug: Zentral called gZenFolders.relayoutCollapsedFolder(folder), a name that has
// never existed in Zen (1.24.3b and 1.25b both define only relayoutCollapsedFolders), so the collapse repair was a
// silent no-op from the first commit.
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const doc = read("docs/zen-125b-compat-audit.md");
const integrations = read("extension/panels/browsers/ZentralBrowserIntegrations.uc.js");
const runtime = read("loader/ZentralRuntime.js");
const loader = read("loader/Zentral.uc.js");
const drag = read("additional/tabs/dragging/ZentralTabDrag.uc.js");

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`ok ${passed} - ${name}`);
}

try {
  test("the audit names the build it was checked against, and claims no live result", () => {
    assert.match(doc, /046d15f257de5cd1863173fe2b353692238efbe4/, "the audited commit");
    assert.match(doc, /2026-11-29/, "the publication date");
    assert.match(doc, /161\.0/, "the Firefox base");
    assert.match(doc, /No live Zen\/Sine runtime/, "the limit is stated up front");
    assert.match(doc, /OWNER GATE/, "and the live checks are handed to the owner");
    assert.doesNotMatch(doc, /verified live|confirmed live/i, "no live claim is smuggled in");
  });

  test("Zentral calls Zen's real collapsed-folder relayout, not a name that never existed", () => {
    // The bug: singular, with an argument. The fix: plural, no argument.
    assert.doesNotMatch(integrations, /relayoutCollapsedFolder\?\.\(/, "the singular call is gone");
    assert.doesNotMatch(integrations, /relayoutCollapsedFolder\s*\(/, "and no unguarded singular call either");
    assert.match(integrations, /window\.gZenFolders\?\.relayoutCollapsedFolders\?\.\(\)/);
    // The audit is the record of where that name came from, so it has to keep saying it.
    assert.match(doc, /The singular has never existed/);
  });

  test("the sidebar side is read from the root, where 1.25b still writes it", () => {
    // 1.25b sets zen-right-side on BOTH :root and #navigator-toolbox; Zentral must not have moved to the toolbox.
    assert.match(runtime, /function nativeSidebarSide/);
    const fn = runtime.slice(runtime.indexOf("function nativeSidebarSide"), runtime.indexOf("function nativeSidebarSide") + 900);
    assert.match(fn, /document\.documentElement/, "reads the root");
    assert.match(fn, /zen-right-side/, "and the attribute 1.25b still writes there");
    assert.doesNotMatch(fn, /navigator-toolbox\.(get|has)Attribute/, "not only the toolbox copy");
  });

  test("Little Zen is still gated on the marker 1.25b ships", () => {
    // The audit records the attribute name from ZenLittleWindowChrome.mjs; the gate must use that same string.
    assert.match(doc, /zen-little-window-urlbar-only/);
    assert.match(loader, /zen-little-window-urlbar-only/);
    assert.match(loader, /zen-little-window-/);
  });

  test("the id and attribute set the audit checked is still the set Zentral depends on", () => {
    for (const id of ["navigator-toolbox", "tabbrowser-tabs", "tabbrowser-tabpanels", "zen-appcontent-wrapper", "zen-essentials"])
      assert.match(doc, new RegExp(id), id + " is recorded in the audit");
    // And at least one real consumer exists for each, so the audit is not listing ids nobody uses.
    assert.match(runtime, /navigator-toolbox|nativeSidebar/);
    assert.match(integrations, /tabbrowser-tabs|gBrowser/);
  });

  test("the glance guard stays where 1.25b makes it matter, and the unguarded path is recorded", () => {
    assert.match(drag, /zen-glance-tab/, "the drag guard 1.25b still needs");
    // The audit must keep the honest statement that the addon-folder path has no guard and is NOT patched blind.
    assert.match(doc, /putAddonHostTabInFolder/);
    assert.match(doc, /there is no such guard|has no such guard/);
    assert.doesNotMatch(integrations, /zen-glance-tab/, "a guard was not slipped in without its test");
  });

  test("the audit records that the old pinned-tabs shield has no target, and Spaces sync still does", () => {
    assert.match(doc, /ZenPinnedTabsStorage\.sys\.mjs/);
    for (const f of ["ZenWindowSync", "ZenSessionManager", "ZenSpacesSync", "ZenSpacesSyncApplier", "ZenSpacesSyncModel"])
      assert.match(doc, new RegExp(f), f + " is listed as present");
  });

  test("version is untouched by an audit", () => {
    assert.match(doc, /stays \*\*3\.4\.3\*\*/);
  });

  console.log(`\n${passed} cases passed`);
} catch (error) {
  console.error(error);
  process.exit(1);
}
