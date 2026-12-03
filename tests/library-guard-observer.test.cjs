"use strict";
/* P3: the Library/panel guard must not watch the whole document for added and removed nodes.
 *
 * `syncLibraryPanelGuard()` in zentral/apps/controllers/ZentralLibraryCompatibility.js is active whenever Apps is
 * enabled. Its observer used to ask for `childList` on the document element with `subtree: true`, so every node the
 * browser chrome inserts or removes (tabs, tooltips, menus, the URL bar's results, panel contents) became a mutation
 * record for it. It only ever looks for one thing there: a `zen-library` element that appears with [open] already
 * set.
 *
 * Now the attribute observer keeps the four attribute names at any depth (that is a filter check per attribute
 * change and nothing else), and added children are watched only where a library can be dropped in: the document
 * element, the body if there is one, and the parent of a library that is already there or is first seen through its
 * `open` attribute. Zen toggles that attribute when it opens the library, so the guard still sees it at any depth.
 *
 * The controller cannot boot here, so the real file is run in a `vm` against a fake document that delivers mutation
 * records the way the browser does (to the observers that asked for them).
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const file =
  process.env.LIBRARY_GUARD_FILE ||
  path.join(__dirname, "..", "zentral/apps/controllers/ZentralLibraryCompatibility.js");
const source = fs.readFileSync(file, "utf8");

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log("ok -", name);
};

const ATTRIBUTE_NAMES = ["open", "data-panel-side", "zen-right-side", "zen-sidebar-right"];

class El {
  constructor(localName, id = "") {
    this.localName = localName;
    this.id = id;
    this.attrs = new Map();
    this.children = [];
    this.parentElement = null;
    this.style = {};
    this.rect = null;
    this.ownerDocument = null;
  }
  hasAttribute(name) {
    return this.attrs.has(name);
  }
  getAttribute(name) {
    return this.attrs.has(name) ? this.attrs.get(name) : null;
  }
  setAttribute(name, value) {
    this.attrs.set(name, String(value));
  }
  removeAttribute(name) {
    this.attrs.delete(name);
  }
  toggleAttribute(name, force) {
    const on = force === undefined ? !this.attrs.has(name) : !!force;
    if (on) this.attrs.set(name, "");
    else this.attrs.delete(name);
    return on;
  }
  appendChild(child) {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  remove() {
    const parent = this.parentElement;
    if (parent) parent.children = parent.children.filter((node) => node !== this);
    this.parentElement = null;
  }
  getBoundingClientRect() {
    return this.rect || { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
  }
  querySelector(selector) {
    return this.ownerDocument.querySelector(selector);
  }
}

function makeWorld({ withLibrary = true, withBody = false } = {}) {
  const counters = { closePanel: 0, stopTracking: 0, libraryClosed: 0 };
  const observers = [];
  const prefObservers = [];
  const all = [];
  const root = new El("window");
  const wrapper = new El("hbox", "zen-main-app-wrapper");
  const panelRoot = new El("hbox", "zen-app-panel-root");
  const library = new El("zen-library");
  const body = withBody ? new El("body") : null;
  const document = {
    documentElement: root,
    body,
    createElement: (tag) => new El(tag),
    getElementById: (id) => all.find((node) => node.id === id) || null,
    querySelector(selector) {
      if (selector === "zen-library[open]") return all.find((node) => node.localName === "zen-library" && node.hasAttribute("open")) || null;
      if (selector === "zen-library") return all.find((node) => node.localName === "zen-library") || null;
      if (selector.startsWith("#")) return all.find((node) => node.id === selector.slice(1)) || null;
      throw new Error("unexpected selector " + selector);
    },
  };
  for (const node of [root, wrapper, panelRoot, library, body]) {
    if (!node) continue;
    node.ownerDocument = document;
    all.push(node);
  }
  root.appendChild(wrapper);
  root.appendChild(panelRoot);
  if (body) root.appendChild(body);
  if (withLibrary) wrapper.appendChild(library);

  const isAncestor = (ancestor, node) => {
    for (let n = node; n; n = n.parentElement) if (n === ancestor) return true;
    return false;
  };
  class FakeMutationObserver {
    constructor(callback) {
      this.callback = callback;
      this.targets = [];
      this.disconnected = false;
      observers.push(this);
    }
    observe(node, options = {}) {
      this.targets.push({ node, options });
    }
    disconnect() {
      this.disconnected = true;
      this.targets = [];
    }
    watching(node, kind) {
      return this.targets.filter(
        (entry) =>
          (entry.node === node || (entry.options.subtree && isAncestor(entry.node, node))) && entry.options[kind],
      );
    }
  }
  const window = { innerWidth: 2560, ZentralRuntime: { nativeSidebarSide: () => "left" } };
  const ctx = vm.createContext({
    window,
    document,
    MutationObserver: FakeMutationObserver,
    ChromeUtils: { importESModule: () => { throw new Error("not used"); } },
    console: { log() {}, warn() {} },
    setTimeout,
    clearTimeout,
  });
  let factory = null;
  // The real loader answers `define` and `readText`; a guard sheet is a file now, so the fake must answer both, and
  // it may only be asked for a path that exists.
  window.ZentralModuleLoader = {
    define: (name, fn) => (factory = fn),
    readText: (resource, owner) => {
      assert.match(resource, /^zentral\/apps\/styles\/[A-Za-z]+\.css$/, "the guard reads a stylesheet in its own folder");
      assert.equal(owner, "apps");
      return fs.readFileSync(path.join(__dirname, "..", resource), "utf8");
    },
  };
  vm.runInContext(source, ctx, { filename: "ZentralLibraryCompatibility.js" });
  assert.equal(typeof factory, "function");

  const access = {
    dom: { root: panelRoot },
    state: {},
    libraryYieldingToPanel: false,
    libraryGuardAPI: { close: () => counters.libraryClosed++ },
  };
  const api = factory({
    Services: {
      prefs: {
        getBoolPref: (_name, fallback) => fallback,
        addObserver: (name, fn) => prefObservers.push({ name, fn }),
        removeObserver: (name, fn) => {
          const index = prefObservers.findIndex((entry) => entry.name === name && entry.fn === fn);
          if (index >= 0) prefObservers.splice(index, 1);
        },
      },
    },
    shared: {
      Constants: { Apps: { PREF_ENABLED: "zen.workspace.zentral.apps.enabled" } },
      Core: { getPref: (_name, fallback) => fallback, log() {} },
      createSVGElement: () => ({}),
      SVG_STRINGS: {},
      WELL_KNOWN_SERVICES: {},
    },
    runtime: {},
    access,
  });
  api.closePanel = () => counters.closePanel++;
  api.stopPositionTracking = () => counters.stopTracking++;
  api.isPanelAttachedToRight = () => false;

  const world = {
    api,
    access,
    access,
    counters,
    observers,
    prefObservers,
    document,
    root,
    body,
    wrapper,
    panelRoot,
    library,
    makeLibrary(open) {
      const node = new El("zen-library");
      node.ownerDocument = document;
      all.push(node);
      if (open) node.setAttribute("open", "true");
      return node;
    },
    // The browser delivers a record to every observer that asked for that kind of change on that node.
    fireAttribute(node, attributeName) {
      const record = { type: "attributes", target: node, attributeName };
      for (const observer of observers)
        for (const entry of observer.watching(node, "attributes"))
          if (!entry.options.attributeFilter || entry.options.attributeFilter.includes(attributeName)) observer.callback([record], observer);
    },
    fireChildList(parent, addedNodes) {
      const record = { type: "childList", target: parent, addedNodes, removedNodes: [] };
      for (const observer of observers)
        if (observer.watching(parent, "childList").length) observer.callback([record], observer);
    },
    attributeObserver: () => observers.find((observer) => observer.targets.some((entry) => entry.options.attributes)),
    childObserver: () => observers.find((observer) => observer.targets.some((entry) => entry.options.childList)),
    openPanel(side = "left") {
      panelRoot.setAttribute("open", "");
      panelRoot.setAttribute("data-panel-side", side);
    },
  };
  return world;
}

test("the attribute observer keeps the four names at any depth and does not watch child lists", () => {
  const w = makeWorld();
  w.api.syncLibraryPanelGuard();
  const observer = w.attributeObserver();
  assert.ok(observer, "there is an attribute observer");
  assert.equal(observer.targets.length, 1);
  const { node, options } = observer.targets[0];
  assert.equal(node, w.root, "it is anchored on the document element");
  assert.equal(options.attributes, true);
  assert.equal(options.subtree, true, "the library's own `open` is seen wherever Zen keeps the element");
  assert.deepEqual([...options.attributeFilter], ATTRIBUTE_NAMES);
  assert.ok(!options.childList, "added and removed nodes are not watched through the whole document");
});

test("added children are watched only on the document element and the library's parent, never with a subtree", () => {
  const w = makeWorld();
  w.api.syncLibraryPanelGuard();
  const observer = w.childObserver();
  assert.ok(observer, "there is a child observer");
  const targets = observer.targets.map((entry) => entry.node);
  assert.deepEqual(targets, [w.root, w.wrapper], "the document element and the parent of the library");
  assert.ok(observer.targets.every((entry) => !entry.options.subtree && !entry.options.attributes));
  assert.equal(w.observers.length, 2, "one observer per kind");
});

test("with a body, the body is watched too; without a library at start only the document element is", () => {
  const w = makeWorld({ withLibrary: false, withBody: true });
  w.api.syncLibraryPanelGuard();
  assert.deepEqual(w.childObserver().targets.map((entry) => entry.node), [w.root, w.body]);
});

test("a node inserted deep in the document is not delivered to the guard", () => {
  const w = makeWorld();
  w.api.syncLibraryPanelGuard();
  const tooltip = new El("tooltip");
  w.wrapper.appendChild(tooltip);
  w.fireChildList(w.wrapper, [tooltip]);
  w.fireChildList(w.panelRoot, [new El("browser")]);
  assert.deepEqual(w.counters, { closePanel: 0, stopTracking: 0, libraryClosed: 0 });
});

test("the library opening on the panel's side closes the panel", () => {
  const w = makeWorld();
  w.api.syncLibraryPanelGuard();
  w.openPanel("left");
  w.library.setAttribute("open", "true");
  w.fireAttribute(w.library, "open");
  assert.equal(w.counters.closePanel, 1);
  assert.equal(w.panelRoot.hasAttribute("open"), false, "the panel gives way");
  assert.equal(w.root.hasAttribute("zentral-library-panel-conflict"), true, "and the conflict is marked");
  assert.equal(w.counters.stopTracking, 1);
});

test("a library dropped into the document element already open closes the panel", () => {
  const w = makeWorld({ withLibrary: false });
  w.api.syncLibraryPanelGuard();
  w.openPanel("left");
  const dropped = w.makeLibrary(true);
  w.root.appendChild(dropped);
  w.fireChildList(w.root, [dropped]);
  assert.equal(w.counters.closePanel, 1);
  assert.equal(w.panelRoot.hasAttribute("open"), false);
});

test("a library dropped into the body already open closes the panel", () => {
  const w = makeWorld({ withLibrary: false, withBody: true });
  w.api.syncLibraryPanelGuard();
  w.openPanel("left");
  const dropped = w.makeLibrary(true);
  w.body.appendChild(dropped);
  w.fireChildList(w.body, [dropped]);
  assert.equal(w.counters.closePanel, 1);
});

test("a library first seen through its `open` attribute has its parent watched from then on", () => {
  const w = makeWorld({ withLibrary: false });
  w.api.syncLibraryPanelGuard();
  const deep = new El("hbox", "zen-library-host");
  w.wrapper.appendChild(deep);
  const late = w.makeLibrary(false);
  deep.appendChild(late);
  assert.deepEqual(w.childObserver().targets.map((entry) => entry.node), [w.root], "not watched while it is unknown");
  w.openPanel("left");
  late.setAttribute("open", "true");
  w.fireAttribute(late, "open");
  assert.equal(w.counters.closePanel, 1, "the attribute path works at any depth");
  assert.deepEqual(w.childObserver().targets.map((entry) => entry.node), [w.root, deep], "and its parent is watched now");
  w.openPanel("left"); // the panel is opened again next to the open library
  const replacement = w.makeLibrary(true);
  deep.appendChild(replacement);
  w.fireChildList(deep, [replacement]);
  assert.equal(w.counters.closePanel, 2, "a replacement dropped in already open is seen");
});

test("with the native bridge: a panel opened next to the open library asks the library to close", () => {
  const w = makeWorld();
  w.api.syncLibraryPanelGuard();
  w.access.libraryGuardAPI = { close: () => w.counters.libraryClosed++ }; // the bridge the guard installs when Zen offers it
  w.library.setAttribute("open", "true");
  w.fireAttribute(w.library, "open");
  assert.equal(w.root.hasAttribute("zentral-library-panel-conflict"), false, "no panel, no conflict");
  w.openPanel("left");
  w.fireAttribute(w.panelRoot, "open");
  assert.equal(w.counters.libraryClosed, 1, "the library is asked to close");
  assert.equal(w.counters.closePanel, 0, "the panel stays");
  assert.equal(w.access.libraryYieldingToPanel, true);
  w.library.removeAttribute("open");
  w.fireAttribute(w.library, "open");
  assert.equal(w.access.libraryYieldingToPanel, false, "the library closing ends the yield");
  assert.equal(w.root.hasAttribute("zentral-library-panel-conflict"), false);
});

test("without the native bridge: a panel opened next to the open library closes again", () => {
  const w = makeWorld();
  w.api.syncLibraryPanelGuard();
  assert.equal(w.access.libraryGuardAPI, null, "no bridge on a default build");
  w.library.setAttribute("open", "true");
  w.fireAttribute(w.library, "open");
  w.openPanel("left");
  w.fireAttribute(w.panelRoot, "open");
  assert.equal(w.counters.closePanel, 1, "the panel gives way");
  assert.equal(w.panelRoot.hasAttribute("open"), false);
});

test("a side change while the library is open is still handled", () => {
  const w = makeWorld();
  w.api.syncLibraryPanelGuard();
  w.library.setAttribute("open", "true");
  w.fireAttribute(w.library, "open");
  w.openPanel("right");
  w.root.setAttribute("zen-right-side", "true");
  w.fireAttribute(w.root, "zen-right-side");
  assert.equal(w.counters.closePanel, 1, "the panel is on the library's side now");
  assert.equal(w.panelRoot.hasAttribute("open"), false);
});

test("removing the guard disconnects both observers and takes the style element away", () => {
  const w = makeWorld();
  w.api.syncLibraryPanelGuard();
  assert.equal(w.root.children.filter((node) => node.id === "zentral-library-panel-guard").length, 1);
  w.api.removeLibraryPanelGuard();
  assert.ok(w.observers.every((observer) => observer.disconnected), "no observer is left");
  assert.equal(w.access.libraryGuardObserver, null);
  assert.equal(w.root.children.filter((node) => node.id === "zentral-library-panel-guard").length, 0);
  const before = { ...w.counters };
  w.openPanel("left");
  w.library.setAttribute("open", "true");
  w.fireAttribute(w.library, "open");
  assert.deepEqual(w.counters, before, "and nothing is delivered afterwards");
});

test("setting the guard up twice does not leave the first observers behind", () => {
  const w = makeWorld();
  w.api.syncLibraryPanelGuard();
  const first = [...w.observers];
  w.api.syncLibraryPanelGuard();
  assert.equal(w.observers.length, 4);
  assert.ok(first.every((observer) => observer.disconnected));
  assert.equal(w.root.children.filter((node) => node.id === "zentral-library-panel-guard").length, 1);
});

console.log(`\n${passed} library guard observer tests passed`);

test("the guard's rule is a stylesheet the scanners can read, not a string", () => {
  // The rule that hides the panel while a library closes used to be a literal assigned to `style.textContent`, inside
  // this file. Two readers never saw it: `tools/audit-idle.cjs`, which reads `.css` files, and the generator of
  // Hardcore's level-1 effects sheet. A guard that hides a panel is also exactly the kind of rule that should be
  // visible to both.
  const w = makeWorld();
  // The sheet is installed with the guard, not with each sync.
  w.api.setupLibraryPanelGuard();
  // The sheet lives in the access object the controller was handed, which is where the module keeps its DOM state.
  const style = w.access.libraryGuardStyle;
  assert.equal(style.id, "zentral-library-panel-guard");
  // The fake loader above only answers a path in the controller's own styles folder, so reaching this point means
  // the sheet was read from a file. It must carry both halves of the guard, and no interpolation.
  // The guard attribute already means "a library is open and the panel is in its way", so the rule must not re-ask
  // that with a `:has()` on the root: that is the most expensive selector shape in the tree (tools/audit-idle.cjs).
  assert.match(style.textContent, /:root\[zentral-library-panel-conflict\] #zen-app-panel-root/);
  // Comments are not selectors: the explanation in the sheet mentions the `:has()` it replaced.
  const rules = style.textContent.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.equal(/:has\(/.test(rules), false, "a root :has() came back into the guard rule");
  assert.match(style.textContent, /visibility: hidden !important/);
  assert.match(style.textContent, /pointer-events: none !important/);
  assert.equal(/\$\{/.test(style.textContent), false, "the sheet has no run-time values, so it must not be templated");
  // The point of the change is that the rules leave this file: a literal that happens to render the same is still
  // invisible to the audit, so the source must read them from a stylesheet.
  assert.match(
    source,
    /libraryGuardStyle\.textContent = window\.ZentralModuleLoader\.readText\(\s*"zentral\/apps\/styles\/ZentralLibraryGuard\.css"/,
    "the guard's rules are a string in the script again, where no scanner can read them",
  );
});
