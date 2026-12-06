"use strict";
/* 16.5: `@bgalazka-fc-layers` 252 and `@bgalazka-folder-colors` 228 in the 2026-12-06 probe, in every row.
 *
 * The row said "not yet localised — one probe run with the sidebar expanded, naming the writer". This file names it
 * without a profile, because the writer is provable from the tree: `paintFolder(folder)` (ZentralColorfulFolders.uc.js)
 * runs on EVERY pass of `paintAll()`, and `paintAll()` is scheduled from a MutationObserver on the whole chrome subtree
 * (`childList, subtree, attributes` filtered), from TabOpen/TabClose/TabAttrModified/aftercustomization, from every
 * preference in three branches, and four times after startup. Nothing in the pass compares: `folder.setAttribute(MARK,
 * "true")` and `folder.setAttribute(LAYERS_ATTR, layers)` are written on every call, whether or not the folder already
 * carries exactly those values.
 *
 * A DOM write of a value an attribute already has is still a mutation — it invalidates style for the folder's subtree
 * and re-enters the same observer that scheduled this pass, which is the loop §16 opens with ("~126 mutations/s with
 * features suspended"). So: two passes over one unchanged folder must write nothing the second time.
 *
 * The real `paintFolder` is lifted with its braces balanced and run against a fake folder that counts every write; the
 * second pass must be empty, and a real change (a colour removed) must still land.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const source = fs.readFileSync(path.join(root, "additional/folders/ZentralColorfulFolders.uc.js"), "utf8");

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

function functionBody(name) {
  const start = source.indexOf("    function " + name + "(");
  assert.ok(start > 0, name + " is still in the module");
  let depth = 0, end = -1;
  for (let i = source.indexOf("{", start); i < source.length; i += 1) {
    if (source[i] === "{") depth += 1;
    else if (source[i] === "}") { depth -= 1; if (depth === 0) { end = i + 1; break; } }
  }
  return source.slice(start, end);
}

function harness({ styles = { "--bgalazka-fc-accent": "red", "--bgalazka-fc-tint": "blue" } } = {}) {
  const writes = [];
  const attributes = new Map();
  const styleProperties = new Map();
  const priorities = new Map();
  const folder = {
    localName: "zen-folder",
    isConnected: true,
    attributes,
    // A CSSStyleDeclaration-shaped bag. `getPropertyValue` returns what was set, which is what the real one does for the
    // CUSTOM properties this module owns (they are stored as a raw token stream); `getPropertyPriority` answers per
    // property, because a plain `getPropertyPriority()` returning "" would make every pass look like a change.
    style: {
      get length() { return styleProperties.size; },
      item(i) { return [...styleProperties.keys()][i] ?? ""; },
      setProperty(property, value, priority) {
        writes.push("style.setProperty " + property + "=" + value);
        if (value) { styleProperties.set(property, value); priorities.set(property, priority || ""); }
        else { styleProperties.delete(property); priorities.delete(property); }
      },
      getPropertyValue: (property) => styleProperties.get(property) || "",
      getPropertyPriority: (property) => priorities.get(property) || "",
      removeProperty(property) {
        writes.push("style.removeProperty " + property);
        styleProperties.delete(property);
        priorities.delete(property);
      },
    },
    getAttribute: (name) => (attributes.has(name) ? attributes.get(name) : null),
    hasAttribute: (name) => attributes.has(name),
    setAttribute(name, value) {
      writes.push("setAttribute " + name + "=" + value);
      attributes.set(name, String(value));
    },
    removeAttribute(name) {
      writes.push("removeAttribute " + name);
      attributes.delete(name);
    },
  };
  const state = { styles: { ...styles } };
  const prelude = `
    const MARK = "bgalazka-folder-colors";
    const LAYERS_ATTR = "bgalazka-fc-layers";
    const LINE_HOT_ATTR = "bgalazka-line-hot";
    const owned = new WeakMap();
    const painted = new Set();
    let hoveredLineFolder = null;
    function enabled() { return true; }
    function isNotesOwned() { return false; }
    function notesBridge() { return null; }
    function styleMapFor() { return state.styles; }
  `;
  const scope = {
    state, WeakMap, Set, Map, Object, String,
    console: { warn() {}, log() {}, error() {} },
  };
  const api = vm.runInNewContext(prelude + "\n" + functionBody("rememberAndSet") + "\n" + functionBody("clearFolderPaint")
    + "\n" + functionBody("paintFolder") + "\n({ paintFolder, clearFolderPaint, owned, painted })", scope);
  return { api, folder, writes, attributes, styleProperties, state };
}

test("16.5: a second paint pass over an unchanged folder writes nothing", () => {
  const h = harness();
  h.api.paintFolder(h.folder);
  const first = h.writes.length;
  assert.ok(first > 0, "the first pass paints the folder: " + h.writes.join(", "));
  assert.equal(h.attributes.get("bgalazka-folder-colors"), "true");
  assert.match(String(h.attributes.get("bgalazka-fc-layers")), /accent/);

  h.writes.length = 0;
  h.api.paintFolder(h.folder);
  assert.deepEqual(h.writes, [], "the same folder, the same colours: no write at all -- " + h.writes.join(", "));
});

test("16.5: a real change still lands, and only the properties that changed are written", () => {
  const h = harness();
  h.api.paintFolder(h.folder);
  h.writes.length = 0;
  // The owner removes the tint: only that one property and the layer list may be touched.
  h.state.styles = { "--bgalazka-fc-accent": "red" };
  h.api.paintFolder(h.folder);
  const touched = h.writes.filter((w) => w.includes("--bgalazka-fc-tint"));
  assert.equal(touched.length, 1, "the removed tint is cleared exactly once: " + h.writes.join(", "));
  assert.equal(h.attributes.get("bgalazka-fc-layers"), "accent", "and the layer list follows: " + h.attributes.get("bgalazka-fc-layers"));
  assert.ok(!h.writes.some((w) => w === "setAttribute bgalazka-folder-colors=true"),
    "the unchanged MARK is not rewritten");
});

test("16.5: a folder with no colours is cleared once, not on every pass", () => {
  const h = harness({ styles: {} });
  h.api.paintFolder(h.folder);
  h.writes.length = 0;
  h.api.paintFolder(h.folder);
  assert.deepEqual(h.writes, [], "an already-clean folder is not cleared again: " + h.writes.join(", "));
});

test("16.5: the pass reads the live values, so a style changed elsewhere is still repainted", () => {
  // The guard must be a comparison against what the DOM already carries, never a cached "painted" flag: a theme change
  // or a Zen restyle can change a value under us, and the folder has to follow.
  const h = harness();
  h.api.paintFolder(h.folder);
  h.writes.length = 0;
  h.state.styles = { "--bgalazka-fc-accent": "green", "--bgalazka-fc-tint": "blue" };
  h.api.paintFolder(h.folder);
  assert.ok(h.writes.some((w) => /setProperty --bgalazka-fc-accent=green/.test(w)),
    "a new accent is written: " + h.writes.join(", "));
});

test("16.5: the observer that schedules the pass is why this matters", () => {
  // Documented as an assertion so nobody "optimises" the comparison away later: the pass is scheduled by a mutation
  // observer over the whole chrome subtree, so a write with no change re-triggers the pass that made it.
  const observeAt = source.indexOf("observer = new MutationObserver(() => schedulePaint())");
  assert.ok(observeAt > 0, "the MutationObserver that schedules paintAll is still there");
  const observe = source.slice(observeAt, observeAt + 420);
  assert.match(observe, /subtree: true/, "it watches the subtree");
  assert.match(observe, /attributes: true/, "including attribute changes -- which is what this file removes");
  const listener = source.slice(source.indexOf('for (const type of ["TabOpen"'));
  assert.match(listener.slice(0, 200), /\["TabOpen", "TabClose", "TabAttrModified", "aftercustomization"\]/,
    "every tab change schedules the pass (one loop, so the four names are one fact)");
  assert.match(listener.slice(0, 200), /lifecycle\.listen\(window, type, schedulePaint, true\)/);
});

console.log("\nfolder-paint-noop-writes (" + passed + " passed)");
