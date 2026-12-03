"use strict";
/* Tab Groups: each group's shadow root gets the sheet from its file, once, and the rules are the ones Zen needs hidden.
 *
 * The controller (zentral/groups/controllers/ZentralGroupsDom.js) is a module-loader factory that draws the group row
 * itself and hides Zen's own marker, icon and pseudo-element chrome inside the group's shadow root — a shadow root
 * cannot be styled from outside, so every group carries a copy of the sheet. That sheet was a template literal, which
 * meant tools/audit-idle.cjs and the generator of Hardcore's level-1 sheet read neither.
 *
 * This is the only test that runs this controller, so it also pins what the sheet must contain: the native pieces it
 * hides, and the collapsed-state overrides. A sheet that renders "about right" is not enough — a missing rule leaves
 * Zen's marker visible over Zentral's row.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");
const SOURCE = fs.readFileSync(path.join(ROOT, "zentral/groups/controllers/ZentralGroupsDom.js"), "utf8");
const SHEET = fs.readFileSync(path.join(ROOT, "zentral/groups/styles/ZentralGroupsShadow.css"), "utf8");

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log("ok -", name);
};

class Node {
  constructor(localName) {
    this.localName = localName;
    this.classList = { contains: () => false, add() {}, remove() {} };
    this.attrs = new Map();
    this.children = [];
    this.style = { setProperty() {}, removeProperty() {}, getPropertyValue: () => "", cssText: "" };
    this.shadowRoot = null;
    this.parentElement = null;
  }
  hasAttribute(name) { return this.attrs.has(name); }
  getAttribute(name) { return this.attrs.has(name) ? this.attrs.get(name) : null; }
  setAttribute(name, value) { this.attrs.set(name, String(value)); }
  removeAttribute(name) { this.attrs.delete(name); }
  appendChild(child) { child.parentElement = this; this.children.push(child); return child; }
  insertBefore(child) { child.parentElement = this; this.children.unshift(child); return child; }
  querySelector() { return null; }
  querySelectorAll() { return []; }
  getBoundingClientRect() { return { width: 100, height: 20, left: 0, top: 0 }; }
  get firstChild() { return this.children[0] || null; }
  get lastChild() { return this.children[this.children.length - 1] || null; }
  get nextSibling() { return null; }
  get parentNode() { return this.parentElement; }
  addEventListener() {}
  removeEventListener() {}
  closest() { return null; }
}

function makeWorld({ withShadow = true } = {}) {
  const reads = [];
  const group = new Node("tab-group");
  if (withShadow) {
    const styleNodes = [];
    group.shadowRoot = {
      querySelector: (selector) => (selector === ".zentral-shadow-style" ? styleNodes.find((n) => n.className === "zentral-shadow-style") || null : null),
      appendChild: (node) => { styleNodes.push(node); return node; },
      styleNodes,
    };
  }
  const document = {
    createElement: (tag) => new Node(tag),
    createElementNS: (_ns, tag) => new Node(tag),
    querySelector: () => null,
    querySelectorAll: () => [],
    documentElement: new Node("window"),
    addEventListener() {},
    removeEventListener() {},
  };
  // The controller reads the observer constructors as globals, the way the chrome window has them.
  class Observer { observe() {} disconnect() {} takeRecords() { return []; } }
  const window = {
    MutationObserver: Observer,
    ResizeObserver: Observer,
    ZentralModuleLoader: {
      define: (_name, factory) => { window.__factory = factory; },
      readText: (resource, owner) => {
        reads.push([resource, owner]);
        return fs.readFileSync(path.join(ROOT, resource), "utf8");
      },
    },
    addEventListener() {},
    removeEventListener() {},
  };
  const sandbox = {
    window,
    document,
    globalThis: { document },
    console,
    Services: { prefs: { getBoolPref: (_n, d) => d, getStringPref: (_n, d) => d, getIntPref: (_n, d) => d, addObserver() {}, removeObserver() {} } },
    setTimeout: () => 0,
    clearTimeout: () => {},
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    ChromeUtils: { importESModule: () => ({}) },
    navigator: { platform: "" },
    MutationObserver: Observer,
    ResizeObserver: Observer,
  };
  sandbox.globalThis.window = window;
  vm.runInNewContext(SOURCE, sandbox, { filename: "ZentralGroupsDom.js" });
  return { window, document, group, reads };
}

// The factory needs a good deal of host plumbing; everything the shadow-sheet path touches is inert here.
function processGroup(world) {
  const inert = () => undefined;
  const access = {
    processedGroups: new WeakSet(),
    // The controller tracks one style watcher per group here; a Map, as the host builds it.
    groupObservers: new Map(),
    state: {},
    dom: {},
  };
  // The controller takes its timers and observers from `lifecycle`, which the host builds per window.
  const lifecycle = {
    capturePresentation: inert,
    own: inert,
    listen: inert,
    onCleanup: inert,
    setTimeout: () => 0,
    clearTimeout: inert,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: inert,
    MutationObserver: class { observe() {} disconnect() {} takeRecords() { return []; } },
  };
  const factory = world.window.__factory;
  const api = factory({
    Services: sandboxServices(),
    shared: {
      Constants: { Groups: {}, TabGroups: { PREF_THUMBNAILS: "zen.workspace.zentral.tab_groups.thumbnails" } },
      Core: { getPref: (_n, d) => d, log: inert },
      WELL_KNOWN_SERVICES: {},
      SVG_STRINGS: {},
      createSVGElement: () => new Node("svg"),
      // The controller takes its timer and observer helpers from the shared bag; the host object is the same one
      // the chrome window uses, so a constructor named here must behave like the global.
      setTimeout: () => 0,
      clearTimeout: () => {},
      requestAnimationFrame: () => 0,
      cancelAnimationFrame: () => {},
      MutationObserver: class { observe() {} disconnect() {} },
      ResizeObserver: class { observe() {} disconnect() {} },
    },
    runtime: { nativeSidebarSide: () => "left" },
    access,
    lifecycle,
  });
  // The collaborators this path calls but does not own.
  for (const name of ["isLibraryCopy", "checkAndApplyFirstTimeGroupColor", "addContextMenu", "scheduleBadgeUpdate", "updateCollapsedLabel", "updateAllSubGroupsBadges", "safeHideTooltip", "getDirectTabs"])
    if (typeof api[name] !== "function") api[name] = inert;
  api.isLibraryCopy = () => false;
  api.scheduleBadgeUpdate = inert;
  api.updateCollapsedLabel = inert;
  api.updateAllSubGroupsBadges = inert;
  api.safeHideTooltip = inert;
  api.processGroup(world.group);
  return api;
}

function sandboxServices() {
  return {
    prefs: { getBoolPref: (_n, d) => d, getStringPref: (_n, d) => d, getIntPref: (_n, d) => d, addObserver() {}, removeObserver() {} },
    wm: { getEnumerator: () => [] },
  };
}

test("the sheet is read from its file, by path and with an owner", () => {
  const world = makeWorld();
  processGroup(world);
  assert.deepEqual(world.reads, [["zentral/groups/styles/ZentralGroupsShadow.css", "groups"]],
    "the group's sheet is read from the styles folder, exactly once");
});

test("the group's shadow root carries the sheet, and the file is what it carries", () => {
  const world = makeWorld();
  processGroup(world);
  const styles = world.group.shadowRoot.styleNodes;
  assert.equal(styles.length, 1, "one sheet per shadow root");
  assert.equal(styles[0].className, "zentral-shadow-style", "the guard that keeps it single is the class name");
  const strip = (text) => text.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").map((l) => l.trim()).filter(Boolean).join(" ").replace(/\s+/g, " ");
  assert.equal(strip(styles[0].textContent), strip(SHEET), "the shadow root gets the file, not a copy of it");
});

test("the sheet hides every native piece Zen draws, including the collapsed state", () => {
  // Each of these is a rule that was in the literal. A rewrite that drops one leaves Zen's chrome over the row.
  for (const selector of [
    "* {",                                   // the row itself
    ".group-marker",
    ".tab-group-icon > image",
    ".tab-group-icon > img",
    ".tab-group-icon > svg:not(.zentral-chevron)", // the chevron Zentral draws stays visible
    ".tab-group-icon::before",
    ":host([collapsed]) .tab-group-icon",
    ":host([collapsed]) .tab-group-icon::before",
    ":host([collapsed]) .tab-group-container::after",
    ":host([collapsed]) .tab-group-container::before",
  ]) assert.ok(SHEET.includes(selector), `the sheet no longer hides ${selector}`);
  assert.equal(/:has\(/.test(SHEET.replace(/\/\*[\s\S]*?\*\//g, "")), false, "a :has() would be re-evaluated for every group's tree");
  assert.equal(/__[A-Z_]+__/.test(SHEET), false, "the sheet is static: it has no tokens to leave unfilled");
});

test("the controller has no sheet literal left, so the rules cannot come back as a string", () => {
  // A literal that renders the same rules would pass every assertion above and still be invisible to the scanners.
  assert.equal(/style\.textContent = `/.test(SOURCE), false, "a template literal is assigning CSS again");
  assert.match(SOURCE, /readText\(\s*"zentral\/groups\/styles\/ZentralGroupsShadow\.css"/, "the sheet is read from its file");
  // One read per module load, not per group: the sheet is the same for every group.
  assert.match(SOURCE, /shadowSheet \|\|\s*\n?\s*\(shadowSheet = /, "the sheet is cached, not re-read for every group");
});

test("a group without a shadow root is left alone and still reads nothing", () => {
  const world = makeWorld({ withShadow: false });
  processGroup(world);
  assert.deepEqual(world.reads, [], "no shadow root, no sheet read");
});

console.log(`\nPASS groups-shadow-sheet (${passed} tests)`);
