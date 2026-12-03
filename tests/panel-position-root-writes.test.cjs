"use strict";
/* P3: positionPanel() must not rewrite a custom property or an attribute that already holds the value.
 *
 * `positionPanel()` in zentral/apps/controllers/ZentralPanelPosition.js runs on every frame of a transition. It
 * used to write three custom properties (two on the panel root, one on the document element) and the panel's
 * `data-panel-side` attribute on every call, whether or not the value had changed. The browser parses and compares
 * each write, and every attribute write is handed to the observers that watch it (the Library guard watches
 * `data-panel-side`), for nothing.
 *
 * The real file is run in a `vm` against a fake document that counts the writes.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const file =
  process.env.PANEL_POSITION_FILE ||
  path.join(__dirname, "..", "zentral/apps/controllers/ZentralPanelPosition.js");
const source = fs.readFileSync(file, "utf8");

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log("ok -", name);
};

function makeStyle() {
  const props = new Map();
  const writes = [];
  return {
    props,
    writes,
    getPropertyValue: (name) => props.get(name) || "",
    setProperty: (name, value) => {
      props.set(name, String(value));
      writes.push(name);
    },
    removeProperty: (name) => props.delete(name),
  };
}

function makeWorld() {
  const docStyle = makeStyle();
  const docRoot = {
    style: docStyle,
    attrs: new Map(),
    writes: [],
    getAttribute(name) {
      return this.attrs.has(name) ? this.attrs.get(name) : null;
    },
    setAttribute(name, value) {
      this.attrs.set(name, String(value));
      this.writes.push(name);
    },
  };
  const panelStyle = makeStyle();
  const panel = {
    style: panelStyle,
    attrs: new Map(),
    writes: [],
    getAttribute(name) {
      return this.attrs.has(name) ? this.attrs.get(name) : null;
    },
    setAttribute(name, value) {
      this.attrs.set(name, String(value));
      this.writes.push(name);
    },
  };
  const rect = (values) => () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, ...values });
  const tabContainer = { getBoundingClientRect: rect({ width: 240, height: 1000 }) };
  const contentBox = { getBoundingClientRect: rect({ top: 40, width: 2000, height: 1200 }) };
  const navbar = { getBoundingClientRect: rect({ bottom: 60, height: 40 }) };
  const document = {
    documentElement: docRoot,
    getElementById: (id) => ({ "tabbrowser-tabbox": contentBox, "zen-appcontent-navbar-wrapper": navbar })[id] || null,
  };
  const window = {
    innerWidth: 2560,
    innerHeight: 1440,
    getComputedStyle: () => ({ display: "none", visibility: "visible", opacity: "1" }),
    ZentralRuntime: {},
  };
  const ctx = vm.createContext({ window, document, gBrowser: { tabContainer }, console: { log() {}, warn() {} } });
  let factory = null;
  window.ZentralModuleLoader = { define: (name, fn) => (factory = fn) };
  vm.runInContext(source, ctx, { filename: "ZentralPanelPosition.js" });
  const access = { state: { panelWidthPx: 420 }, dom: { root: panel } };
  const api = factory({
    Services: {},
    shared: { Constants: { Apps: { COLLAPSED_WIDTH_THRESHOLD: 60 } }, Core: {}, createSVGElement: () => ({}), SVG_STRINGS: {}, WELL_KNOWN_SERVICES: {} },
    runtime: {},
    access,
  });
  const world = {
    api,
    panel,
    panelStyle,
    docRoot,
    docStyle,
    bounds: { barInset: 44, autohide: true, left: 56, right: 2500 },
    verticalBar: true,
    attachedRight: false,
    collapsed: false,
  };
  api.isPlacementVerticalBar = () => world.verticalBar;
  api.isVerticalBarOnRight = () => false;
  api.getAppsBarPanelBounds = () => world.bounds;
  api.getAppsBarPanelMaxWidth = () => 800;
  api.updateWidthVar = () => {};
  api.isPanelAttachedToRight = () => world.attachedRight;
  api.isCollapsedSidebar = () => world.collapsed;
  return world;
}

const PROPERTIES = ["--zentral-appsbar-panel-inset", "--zentral-appsbar-edge-inset", "--zentral-appsbar-push-extra"];

test("with the apps bar: the first call writes the properties, the next call with the same geometry writes none", () => {
  const w = makeWorld();
  w.api.positionPanel();
  assert.deepEqual(w.panelStyle.writes, ["--zentral-appsbar-panel-inset", "--zentral-appsbar-edge-inset"]);
  assert.deepEqual(w.docStyle.writes, ["--zentral-appsbar-push-extra"]);
  assert.deepEqual(w.panel.writes, ["data-panel-side"]);
  assert.equal(w.panelStyle.getPropertyValue("--zentral-appsbar-panel-inset"), "56px");
  assert.equal(w.docStyle.getPropertyValue("--zentral-appsbar-push-extra"), "44px");
  for (let i = 0; i < 5; i++) w.api.positionPanel();
  assert.deepEqual(w.panelStyle.writes, ["--zentral-appsbar-panel-inset", "--zentral-appsbar-edge-inset"], "no repeated writes on the panel");
  assert.deepEqual(w.docStyle.writes, ["--zentral-appsbar-push-extra"], "and none on the document element");
  assert.deepEqual(w.panel.writes, ["data-panel-side"], "the attribute is set once");
});

test("a changed inset is written again, on the panel and on the document element", () => {
  const w = makeWorld();
  w.api.positionPanel();
  w.bounds.barInset = 52;
  w.api.positionPanel();
  assert.equal(w.panelStyle.getPropertyValue("--zentral-appsbar-panel-inset"), "64px");
  assert.equal(w.panelStyle.getPropertyValue("--zentral-appsbar-edge-inset"), "52px");
  assert.equal(w.docStyle.getPropertyValue("--zentral-appsbar-push-extra"), "52px");
  w.bounds.autohide = false;
  w.api.positionPanel();
  assert.equal(w.docStyle.getPropertyValue("--zentral-appsbar-push-extra"), "0px", "without autohide the bar reserves nothing");
  assert.equal(w.docStyle.writes.length, 3, "44 px, 52 px, then 0 px");
  assert.equal(w.panelStyle.writes.length, 4, "two properties, once for 44 px and once for 52 px");
});

test("the panel side attribute is written only when the side changes", () => {
  const w = makeWorld();
  w.api.positionPanel();
  assert.equal(w.panel.getAttribute("data-panel-side"), "left");
  w.attachedRight = true;
  w.api.positionPanel();
  assert.equal(w.panel.getAttribute("data-panel-side"), "right");
  w.api.positionPanel();
  assert.deepEqual(w.panel.writes, ["data-panel-side", "data-panel-side"]);
});

test("docked to the sidebar with edge attachment: the inset is written once", () => {
  const w = makeWorld();
  w.verticalBar = false;
  w.docRoot.attrs.set("bgalazka-edge-attached-panels", "true");
  w.api.positionPanel();
  w.api.positionPanel();
  assert.deepEqual(w.panelStyle.writes, ["--zentral-sidebar-edge-inset"]);
  assert.equal(w.docStyle.writes.length, 0, "nothing is written on the document element in this placement");
  assert.equal(w.panelStyle.getPropertyValue("--zentral-sidebar-edge-inset"), "0px", "the sidebar box is 240 px wide and starts at 0");
});

test("docked to the sidebar without edge attachment: no custom property is written at all", () => {
  const w = makeWorld();
  w.verticalBar = false;
  w.api.positionPanel();
  w.api.positionPanel();
  assert.deepEqual(w.panelStyle.writes, []);
  assert.deepEqual(w.docStyle.writes, []);
});

console.log(`\n${passed} panel position root-write tests passed`);
