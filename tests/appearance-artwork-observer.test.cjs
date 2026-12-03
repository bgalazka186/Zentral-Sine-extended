"use strict";
/* P3: the density-icons artwork watcher must not watch the whole document for added and removed nodes.
 *
 * With `DENSITY_ICONS` on, `extension/appearance/ZentralAppearance.js` scaled the native folder and workspace
 * artwork. It found new artwork with a MutationObserver on the document element (`subtree`, `childList`), so every
 * node the browser chrome inserted or removed anywhere became a record for it. The artwork only ever appears in the
 * tab strip and in the sidebar/toolbar that holds it, so only those hosts are watched now; a layout without any of
 * them falls back to the document element, and the hosts are looked up again when a layout attribute changes.
 *
 * The module cannot boot here, so the artwork block is cut out of the real source and run in a `vm`.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const file = process.env.APPEARANCE_FILE || path.join(__dirname, "..", "extension/appearance/ZentralAppearance.js");
const source = fs.readFileSync(file, "utf8");
const from = source.indexOf("    const artworkSelector =");
const to = source.indexOf("    let lookFrame = null,", from);
assert.ok(from > 0 && to > from, "the artwork block is still where the test cuts it");
const block = source.slice(from, to);
assert.match(block, /function syncArtworkObservation\(\)/);

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log("ok -", name);
};

function makeNode(id, { folder = false } = {}) {
  const props = new Map();
  return {
    id,
    folder,
    isConnected: true,
    clientWidth: 24,
    style: {
      props,
      getPropertyValue: (name) => props.get(name) || "",
      setProperty: (name, value) => props.set(name, String(value)),
      removeProperty: (name) => props.delete(name),
    },
    classList: { contains: (name) => name === "tab-group-folder-icon" && folder },
    querySelector: () => null,
    matches: (selector) => folder && selector.includes("tab-group-folder-icon"),
  };
}

function makeWorld({ hosts = ["tabbrowser-tabs", "navigator-toolbox", "sidebar-box"] } = {}) {
  const prefs = new Map();
  const nodes = new Map();
  for (const id of [...hosts, "appcontent", "html"]) nodes.set(id, makeNode(id));
  const root = nodes.get("html");
  const mutationObservers = [];
  const resizeObservers = [];
  let discoveries = 0;
  const artwork = [];
  class FakeMutationObserver {
    constructor(callback) {
      this.callback = callback;
      this.targets = [];
      this.disconnected = false;
      mutationObservers.push(this);
    }
    observe(node, options = {}) {
      this.targets.push({ node, options });
    }
    disconnect() {
      this.disconnected = true;
      this.targets = [];
    }
  }
  class FakeResizeObserver {
    constructor(callback) {
      this.callback = callback;
      this.targets = [];
      resizeObservers.push(this);
    }
    observe(node) {
      this.targets.push(node);
    }
    unobserve(node) {
      this.targets = this.targets.filter((entry) => entry !== node);
    }
    disconnect() {
      this.targets = [];
    }
  }
  const frames = new Map();
  let nextId = 1;
  const document = {
    documentElement: root,
    getElementById: (id) => nodes.get(id) || null,
    querySelectorAll: () => {
      discoveries++;
      return [...artwork];
    },
  };
  const window = {
    getComputedStyle: () => ({ width: "24px" }),
    requestAnimationFrame(fn) {
      const id = nextId++;
      frames.set(id, fn);
      return id;
    },
    cancelAnimationFrame(id) {
      frames.delete(id);
    },
  };
  const cleanups = [];
  const ctx = {
    getPref: (name, fallback) => (prefs.has(name) ? prefs.get(name) : fallback),
    registerCleanup: (fn) => cleanups.push(fn),
  };
  const sandbox = {
    window,
    document,
    ctx,
    ResizeObserver: FakeResizeObserver,
    MutationObserver: FakeMutationObserver,
    LOOK_PREFS: { DENSITY_ICONS: "density_icons", FOLDER_ICON_SIZE: "folder_icon_size", WORKSPACE_ICON_SIZE: "workspace_icon_size" },
    LOOK_BOUNDS: { folder_icon_size: [8, 64], workspace_icon_size: [8, 64] },
    LOOK_DEFAULTS: { folder_icon_size: 24, workspace_icon_size: 24 },
    parseFloat,
    String,
    Math,
    Number,
    Set,
    Array,
  };
  const api = vm.runInContext(
    block + "\n;({ syncArtworkObservation, queueArtworkScale, syncArtworkScale, artworkObserver, artworkLayoutObserver, artworkNodes });",
    vm.createContext(sandbox),
    { filename: "ZentralAppearance.artwork.js" },
  );
  const world = {
    api,
    prefs,
    nodes,
    root,
    artwork,
    cleanups,
    mutationObservers,
    resizeObservers,
    setEnabled(value) {
      prefs.set("density_icons", value);
    },
    discoveries: () => discoveries,
    childObserver: () => mutationObservers.find((observer) => observer.targets.some((entry) => entry.options.childList)),
    attributeObserver: () => mutationObservers.find((observer) => observer.targets.some((entry) => entry.options.attributes)),
    frame() {
      const due = [...frames.values()];
      frames.clear();
      for (const fn of due) fn(0);
    },
    addFolderIcon(id) {
      const node = makeNode(id, { folder: true });
      artwork.push(node);
      return node;
    },
    deliverChildList(parent, addedNodes) {
      for (const observer of mutationObservers)
        if (observer.targets.some((entry) => entry.node === parent && entry.options.childList))
          observer.callback([{ type: "childList", target: parent, addedNodes, removedNodes: [] }], observer);
    },
    deliverRootAttribute(name) {
      for (const observer of mutationObservers)
        if (observer.targets.some((entry) => entry.node === root && entry.options.attributes && entry.options.attributeFilter.includes(name)))
          observer.callback([{ type: "attributes", target: root, attributeName: name }], observer);
    },
  };
  return world;
}

test("with the preference off nothing is observed", () => {
  const w = makeWorld();
  w.setEnabled(false);
  w.api.syncArtworkObservation();
  assert.deepEqual(w.mutationObservers.map((observer) => observer.targets.length), [0, 0], "no observer has a target");
  assert.equal(w.api.artworkNodes.size, 0);
});

test("with the preference on only the tab strip, the toolbox and the sidebar box are watched for child lists", () => {
  const w = makeWorld();
  w.setEnabled(true);
  w.api.syncArtworkObservation();
  const observer = w.childObserver();
  assert.deepEqual(observer.targets.map((entry) => entry.node), [w.nodes.get("tabbrowser-tabs"), w.nodes.get("navigator-toolbox"), w.nodes.get("sidebar-box")]);
  assert.ok(observer.targets.every((entry) => entry.options.subtree === true && entry.options.childList === true && !entry.options.attributes));
  assert.ok(!observer.targets.some((entry) => entry.node === w.root), "the document element is not watched for child lists");
  const attributes = w.attributeObserver();
  assert.equal(attributes.targets.length, 1);
  assert.equal(attributes.targets[0].node, w.root, "layout attributes stay on the root");
  assert.deepEqual([...attributes.targets[0].options.attributeFilter], ["zen-compact-mode", "zen-sidebar-collapsed", "zen-sidebar-expanded", "zen-right-side", "zen-sidebar-right"]);
});

test("a node added somewhere else in the document is not delivered; a folder icon in the tab strip is", () => {
  const w = makeWorld();
  w.setEnabled(true);
  w.api.syncArtworkObservation();
  const before = w.discoveries();
  w.deliverChildList(w.nodes.get("appcontent"), [makeNode("tooltip")]);
  assert.equal(w.discoveries(), before, "an unrelated insertion costs nothing");
  const icon = w.addFolderIcon("folder-icon-1");
  w.deliverChildList(w.nodes.get("tabbrowser-tabs"), [icon]);
  w.frame();
  assert.equal(w.discoveries(), before + 1, "the new icon is discovered");
  assert.equal(icon.style.getPropertyValue("--bgalazka-artwork-scale"), "1", "and scaled");
  assert.ok(w.api.artworkNodes.has(icon));
  assert.ok(w.resizeObservers[0].targets.includes(icon), "its size is watched");
});

test("a layout without any of the hosts falls back to the document element", () => {
  const w = makeWorld({ hosts: [] });
  w.setEnabled(true);
  w.api.syncArtworkObservation();
  assert.deepEqual(w.childObserver().targets.map((entry) => entry.node), [w.root]);
});

test("a replaced sidebar host is picked up when a layout attribute changes", () => {
  const w = makeWorld();
  w.setEnabled(true);
  w.api.syncArtworkObservation();
  const oldSidebar = w.nodes.get("sidebar-box");
  oldSidebar.isConnected = false;
  const newSidebar = makeNode("sidebar-box");
  w.nodes.set("sidebar-box", newSidebar);
  w.deliverRootAttribute("zen-sidebar-expanded");
  assert.deepEqual(w.childObserver().targets.map((entry) => entry.node), [w.nodes.get("tabbrowser-tabs"), w.nodes.get("navigator-toolbox"), newSidebar]);
  const before = w.discoveries();
  const icon = w.addFolderIcon("folder-icon-2");
  w.deliverChildList(newSidebar, [icon]);
  w.frame();
  assert.equal(w.discoveries(), before + 1);
});

test("turning the preference off disconnects both observers; cleanup disconnects everything", () => {
  const w = makeWorld();
  w.setEnabled(true);
  w.api.syncArtworkObservation();
  const icon = w.addFolderIcon("folder-icon-3");
  w.deliverChildList(w.nodes.get("tabbrowser-tabs"), [icon]);
  w.frame();
  assert.equal(w.api.artworkNodes.size, 1);
  w.setEnabled(false);
  w.api.syncArtworkObservation();
  assert.ok(w.mutationObservers.every((observer) => observer.targets.length === 0), "nothing is observed");
  w.frame();
  assert.equal(w.api.artworkNodes.size, 0, "the scale is taken off the artwork again");
  assert.equal(icon.style.getPropertyValue("--bgalazka-artwork-scale"), "");
  w.setEnabled(true);
  w.api.syncArtworkObservation();
  assert.equal(w.childObserver().targets.length, 3, "and it can be turned on again");
  for (const fn of w.cleanups) fn();
  assert.ok(w.mutationObservers.every((observer) => observer.disconnected));
  assert.ok(w.resizeObservers.every((observer) => observer.targets.length === 0));
});

console.log(`\n${passed} appearance artwork observer tests passed`);
