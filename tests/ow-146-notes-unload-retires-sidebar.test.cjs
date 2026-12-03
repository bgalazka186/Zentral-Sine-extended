"use strict";
/* OW-146 — switching Notes off leaves nothing of it in the sidebar.
 *
 * The owner saw it visually: after Notes unloaded, its pseudo tabs and its pseudo folder stayed in the sidebar, the
 * folder centred and with no title. Nothing in the code looked wrong, because there are two teardowns and only one of
 * them was reached:
 *
 *   - `bindZen(false)` removes the window listeners, hides the hover card and closes the row menus;
 *   - `zenTeardown()` does all of that AND `zenApi.removeAll()`, which removes the marked tabs anywhere they ended up
 *     and retires the NOTES root and its sub-folders.
 *
 * Cleanup ran `bindZen(false)` alone, and `zenTeardown()` was reachable from exactly one place: a preference observer
 * for `zenMode() === "off"` — the person switching the sidebar integration off. Switching the Notes FEATURE off, or
 * unloading the mod, took the first path and left the DOM behind.
 *
 * This file pins the contract at the source level, the way the other OW tests pin an ordering or an ownership rule,
 * and checks that the removal it relies on can only ever touch our own marks.
 */
const assert = require("node:assert/strict");

// The Notes source is the main file plus any chunks its manifest lists, so it is read through the shared helper: reading
// the one file directly would silently miss a chunk (tests/read-notes-source.test.cjs fails on exactly that).
const { readNotesSource } = require("./helpers/read-notes-source.cjs");
const SOURCE = readNotesSource();

let passed = 0;
const test = (name, fn) => {
  try {
    fn();
    passed++;
    console.log("ok - " + name);
  } catch (error) {
    console.log("not ok - " + name);
    console.log((error && error.stack) || error);
    process.exitCode = 1;
  }
};

// The cleanup registration that owns the sidebar binding.
function cleanupBlock() {
  const start = SOURCE.indexOf("onCleanup(() => {\n        bindZen(false);");
  assert.ok(start >= 0, "the sidebar cleanup registration is gone");
  const end = SOURCE.indexOf("});", start);
  return SOURCE.slice(start, end);
}

test("the sidebar teardown on unload runs the full teardown, not only the listeners", () => {
  const block = cleanupBlock();
  assert.match(block, /bindZen\(false\)/, "the listeners still come off");
  assert.match(block, /zenTeardown\(\)/, "and the tabs and folder are retired");
});

test("zenTeardown removes our sidebar DOM through removeAll", () => {
  const start = SOURCE.indexOf("function zenTeardown() {");
  assert.ok(start >= 0, "zenTeardown is gone");
  const body = SOURCE.slice(start, SOURCE.indexOf("\n      }", start));
  assert.match(body, /zen\.destroy\(\)/, "the sync object is destroyed");
  assert.match(body, /zenApi\.removeAll\(\)/, "and everything the feature made is removed");
});

test("removeAll only ever touches our own marks", () => {
  const start = SOURCE.indexOf("        removeAll() {");
  assert.ok(start >= 0, "removeAll is gone");
  const body = SOURCE.slice(start, SOURCE.indexOf("\n        },", start));
  // Every sweep filters on one of our markers. The tab sweep builds its selector from `NOTES_ATTR`, so it is checked
  // as text rather than as a quoted string.
  assert.ok(body.includes('querySelectorAll?.("tab[" + NOTES_ATTR + "]")'), "the tab sweep uses our tab marker");
  const quoted = body.match(/querySelectorAll\?\.\([^)]+(?:\)|")/g) || [];
  assert.ok(quoted.length >= 2, "removeAll still sweeps the folders");
  for (const selector of quoted) {
    // The tab sweep is the one that carries `NOTES_ATTR` instead of the literal marker; it is checked above.
    if (selector.includes("NOTES_ATTR")) continue;
    assert.match(selector, /bgalazka-notes/, "every folder sweep is filtered by our marker: " + selector);
  }
  // A folder that holds a tab the person put there is released, never deleted.
  assert.match(body, /retireNotesFolder\(root, zenRemoveTab\)/);
  assert.match(SOURCE, /function retireNotesFolder[\s\S]{0,400}?foreignTabs \|\| foreignFolders\) releaseNotesFolder/,
    "retire keeps a person's folder as an ordinary folder");
});

test("the preference path and the unload path now share one teardown", () => {
  // `zenMode() === "off"` still calls it; this is what proves the two paths are not separate implementations again.
  assert.match(SOURCE, /if \(zenMode\(\) === "off"\) zenTeardown\(\);/);
  // Two call sites: the unload cleanup (inside a try) and the preference observer. One implementation, reached by both.
  // Count real call sites, not mentions: a `zenTeardown()` followed by `;` is a call, `function zenTeardown()` is not,
  // and the comment above the cleanup mentions it in prose.
  const calls = SOURCE.match(/zenTeardown\(\);|zenTeardown\(\);/g) || [];
  const realCalls = (SOURCE.match(/[^n]zenTeardown\(\);/g) || []).length;
  assert.ok(realCalls >= 2, "the cleanup and the preference path both call it");
  assert.equal((SOURCE.match(/function zenTeardown\(\)/g) || []).length, 1, "one teardown, not one per path");
  assert.ok(calls.length >= 2);
  assert.equal((SOURCE.match(/function zenTeardown\(\)/g) || []).length, 1, "one teardown, not one per path");
});

console.log(`\now-146-notes-unload-retires-sidebar (${passed} passed)`);
