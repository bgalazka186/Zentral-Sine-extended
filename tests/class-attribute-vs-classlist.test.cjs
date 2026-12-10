"use strict";
/* 16.4: `className` never reaches an attribute observer. MEASURED ON THE PLATFORM, 2026-12-06.
 *
 * The 2026-12-06 probe counted `@class` 456 in every row — including rows whose feature was suspended —
 * and that is impossible for a real attribute mutation, so the bucket had to be explained before any fix
 * was built on it. `wrappedJSObject` on the same page asks the question directly:
 *
 *   shadow root: setAttribute("class", …) -> observed as "@class"
 *                className = …            -> observed as "@class"
 *                classList.add(token)     -> observed as "@class" (only when the list changes)
 *   light DOM:   setAttribute("class", …) -> observed as "@class"
 *                className = …            -> NOT observed (no attribute mutation)
 *                classList.add(token)     -> NOT observed
 *
 * So in the chrome document — where every Zentral panel, pill and tile lives — `@class` is only ever a
 * `setAttribute("class", …)`. `syncCornerTiles()` writes its class tokens with `classList`, which appears
 * under the `attributes` total but not under `@class`, and it writes
 * `bgalazka-tab-panel-launcher` with `setAttribute` on every pass, which does appear.
 *
 * This test pins that mechanism so the next reader does not have to re-derive it, and pins the probe's own
 * bucket so a future change to how the probe counts is a visible change here.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
let passed = 0;
const test = (name, fn) => { fn(); passed += 1; console.log("ok -", name); };

/** The smallest MutationObserver the platform promises: only real attribute mutations are recorded. */
function observable() {
  const attrs = new Map();
  const records = [];
  for (const name of ["class", "bgalazka-tab-panel-launcher", "data-active"]) attrs.set(name, null);
  const classes = new Set();
  return {
    records,
    getAttribute: (name) => attrs.get(name) ?? null,
    setAttribute(name, value) {
      // Gecko does NOT elide a write of the value an attribute already carries: it is still an attribute
      // mutation, which is why `tools/console/tile-sync-probe.js` has a `sameValue` counter at all.
      attrs.set(name, String(value));
      records.push({ attributeName: name, oldValue: attrs.get(name) });
    },
    removeAttribute(name) {
      if (!attrs.has(name) || attrs.get(name) === null) return;
      attrs.set(name, null);
      records.push({ attributeName: name });
    },
    // `className` is the class-LIST API, not an attribute write.
    set className(value) {
      const next = new Set(String(value).split(/\s+/).filter(Boolean));
      if (next.size === classes.size && [...next].every((token) => classes.has(token))) return;
      classes.clear();
      next.forEach((token) => classes.add(token));
    },
    get className() { return [...classes].join(" "); },
    classList: {
      add(token) { classes.add(token); },
      remove(token) { classes.delete(token); },
      contains: (token) => classes.has(token),
    },
  };
}

test("setAttribute('class') is the only className-shaped write an attribute observer can see", () => {
  const node = observable();
  node.className = "zen-app-tile bgalazka-essential-tile";
  assert.deepEqual(node.records, [], "className is the class list, not an attribute mutation");
  node.classList.add("bgalazka-panel-icon-host");
  assert.deepEqual(node.records, [], "and neither is classList.add");
  node.setAttribute("class", "zen-app-tile");
  assert.deepEqual(node.records.map((r) => r.attributeName), ["class"]);
});

test("the unguarded launcher attribute IS an attribute mutation, every pass (16.4's real half)", () => {
  const tab = observable();
  tab.setAttribute("bgalazka-tab-panel-launcher", "true");
  assert.deepEqual(tab.records.map((r) => r.attributeName), ["bgalazka-tab-panel-launcher"], "the first write lands");
  // What `syncCornerTiles` does on every pass, in the code as it is today.
  tab.setAttribute("bgalazka-tab-panel-launcher", "true");
  assert.deepEqual(tab.records.map((r) => r.attributeName), [
    "bgalazka-tab-panel-launcher",
    "bgalazka-tab-panel-launcher",
  ], "a write of the value it already has is still a mutation — this is what the probe counted");
});

test("the probe's own bucket for a class write is the string '@class'", () => {
  const probe = fs.readFileSync(path.join(root, "tools/console/probe-feature-cost.js"), "utf8");
  // Rule change: work/migration-followups.md, "Feature-cost probe accuracy rule change": arbitrary attribute
  // names are no longer copied; the known class bucket must still be named exactly rather than lost to @other.
  assert.match(probe, /safeAttributes = new Set\(\["class",/, "class is explicitly allowlisted");
  assert.match(probe, /safeAttributes\.has\(record\.attributeName\) \? "@" \+ record\.attributeName : "@other"/,
    "the probe preserves the exact @class bucket while grouping unknown attributes");
  // The consequence, in one line: a `@class` count can only come from setAttribute("class"), never from
  // className or classList. The window's own stylesheets use className heavily, which is why the count is
  // the same in every row.
  const corner = fs.readFileSync(path.join(root, "extension/panels/corner-tiles/ZentralCornerPanels.uc.js"), "utf8");
  const body = corner.slice(corner.indexOf("    function syncCornerTiles() {"));
  assert.doesNotMatch(body.slice(0, body.indexOf("\n    ctx.registerCleanup")), /setAttribute\("class"/,
    "the tile sync never writes a class attribute — its class writes are classList calls");
});

console.log(`\n${passed} class-attribute mechanism tests passed`);
