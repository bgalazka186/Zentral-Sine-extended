"use strict";
/* 16.1/16.2 — THE SETTINGS LIST AND THE STATUS LINE WRITE ON EVERY PASS.
 *
 * The owner's 2026-12-06 feature probe counted, over a resting window (no clicking, nothing playing),
 * 432 writes of `option` inside `#zs-video-preview-renderer` in 12 s — 36 a second on an 8-entry list —
 * plus 85 each of `-active-mode`, `-method-help` and `-selected-mode-only`, and 769 `@title`. Both
 * functions behind those numbers were read before this file was written:
 *
 *   refreshSettingList()  (ZentralVideoSidebar.js:1548)
 *     -> renderOptions()  (:828) builds a new DocumentFragment and replaceChildren()s the source list
 *     -> refreshRendererOptions() (ZentralVideoRendering.js:145) rewrites hidden/disabled/title on
 *        every option, then picker.value, picker.title, the discovery picker, its help row, the
 *        availability text and sourceCapabilities.title — unconditionally.
 *
 *   the paint finally block (ZentralVideoRendering.js:1172-1181)
 *     -> refreshPlaybackStatus() on every pass (:1477 in Sidebar.js)
 *     -> refreshMethodStatus() at most every 500 ms — over a ~10 Hz paint loop that is still ~10 full
 *        rewrites a second of a multi-line string.
 *
 * None of them compares before writing. A write of the value a node already carries is still a
 * mutation: it invalidates style, wakes every observer and costs a record. This test drives the REAL
 * functions from the REAL files (loaded through the module loader the way the browser loads them),
 * over a fixture that counts every property assignment and every child-list replacement, and requires
 * the second identical pass to write NOTHING — while a genuine change must still land.
 *
 * Red before the fix: the second pass wrote all 8 options (24 property writes), both pickers, the
 * availability text, the status line and the notice.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const controllers = path.join(root, "additional", "video", "controllers");
const { document, El } = require("./helpers/fake-dom.cjs")();
// The fake DOM has no fragment factory; `renderOptions` builds one and the list adopts its children.
document.createDocumentFragment = () => new El("#fragment");

let passed = 0;
const test = (name, fn) => { fn(); passed += 1; console.log("ok -", name); };

// ---- load the two real modules, exactly as the browser does ------------------------------
const modules = {};
const loader = {
  load() {},
  create: () => null,
  define(name, factory) { modules[name] = factory; },
};
const services = {
  prefs: {
    getBoolPref: (_k, d) => d,
    getIntPref: (_k, d) => d,
    getStringPref: (_k, d) => d,
  },
};
function loadController(file) {
  vm.runInNewContext(fs.readFileSync(path.join(controllers, file), "utf8"), {
    Services: services,
    globalThis: { Services: services },
    window: { ZentralModuleLoader: loader },
    document,
    ChromeUtils: { importESModule: () => ({ Services: services }) },
    console: { log() {}, warn() {}, error() {} },
    setTimeout,
    clearTimeout,
    Date,
    Promise,
    Map,
    Set,
    JSON,
    Math,
    Number,
    String,
    Object,
    Array,
    RegExp,
  });
}
loadController("ZentralVideoRendering.js");
loadController("ZentralVideoSidebar.js");
assert.ok(modules["video/ZentralVideoRendering"], "the rendering controller defines itself");
assert.ok(modules["video/ZentralVideoSidebar"], "the sidebar controller defines itself");

// ---- a fixture that counts writes --------------------------------------------------------
const writes = [];
const note = (what) => writes.push(what);
/** Count every assignment to the named properties of `node`, keeping real storage behind them. */
function counted(node, props, label) {
  for (const prop of props) {
    let value = prop === "textContent" ? "" : prop === "checked" ? false : "";
    Object.defineProperty(node, prop, {
      configurable: true,
      enumerable: true,
      get: () => value,
      set(next) {
        note(`${label}.${prop}=${String(next)}`);
        value = next;
      },
    });
  }
  return node;
}
function mount(node, id) {
  if (id) node.id = id;
  document.body.appendChild(node);
  return node;
}
/** A <select> that behaves like one: `options` follows `replaceChildren`, which flattens a fragment. */
function listSelect(node) {
  Object.defineProperty(node, "options", {
    configurable: true,
    get: () => node.children.filter((child) => child.tag === "option"),
  });
  const replace = El.prototype.replaceChildren.bind(node);
  node.replaceChildren = (fragment) => replace(...(fragment ? [...fragment.children] : []));
  return node;
}
function select(id, values, label, size) {
  const node = listSelect(mount(counted(new El("select"), ["value", "title", "hidden", "disabled"], label), id));
  const options = values.map((value) => {
    const option = counted(new El("option"), ["hidden", "disabled", "title", "textContent"], `${label}[${value}]`);
    option.value = value;
    option.textContent = value;
    node.appendChild(option);
    return option;
  });
  node.size = size;
  return node;
}

const RENDER_MODES = ["frame-native", "native", "frame-stream", "stream", "canvas-stream", "canvas", "snapshot"];
const picker = select("zs-video-preview-renderer", ["auto", ...RENDER_MODES], "renderer");
const discovery = select("zs-video-preview-discovery", ["auto", "actor", "direct"], "discovery");
const discoveryHelp = mount(counted(new El("div"), ["hidden", "textContent"], "discovery-help"), "zs-video-preview-discovery-help");
const availability = mount(counted(new El("div"), ["textContent"], "availability"), "zs-video-preview-availability");
const sourceList = listSelect(mount(counted(new El("select"), ["value", "selectedIndex"], "sources"), "zs-video-preview-sources"));
const activeMode = mount(counted(new El("div"), ["textContent", "title"], "active-mode"), "zs-video-preview-active-mode");
const methodHelp = mount(counted(new El("div"), ["textContent", "title"], "method-help"), "zs-video-preview-method-help");
const modeOnly = mount(counted(new El("input"), ["checked", "disabled", "title"], "selected-mode-only"), "zs-video-preview-selected-mode-only");
const bridges = mount(counted(new El("div"), ["textContent"], "bridges"), "zs-video-preview-bridges");
const settingsStatus = mount(counted(new El("div"), ["textContent"], "settings-status"), "zs-video-preview-status");
const notice = mount(counted(new El("div"), ["textContent", "hidden"], "notice"), "zs-video-preview-notice");
const box = mount(counted(new El("div"), ["hidden"], "box"), "zentral-video-preview-box");
// `toggleAttribute` is the panel's own "native preview deferred" marker; count it like any other write.
box.toggleAttribute = function (name, on) {
  const now = this.hasAttribute(name);
  if (!!on === now) return now;
  note(`box.toggleAttribute(${name},${on})`);
  if (on) this.setAttribute(name, "true"); else this.removeAttribute(name);
  return !!on;
};
// replaceChildren is the list rebuild: count the call itself, not the children it discards.
let listRebuilds = 0;
const realReplaceChildren = sourceList.replaceChildren.bind(sourceList);
sourceList.replaceChildren = (...kids) => { listRebuilds += 1; return realReplaceChildren(...kids); };

// ---- deps: only what the two functions read ---------------------------------------------
const source = { data: { kind: "video", id: "media-1", frameId: 1, rect: { x: 0, y: 0 }, videoRef: "v1", canClone: true, canStream: true, canCanvasStream: true } };
const deps = {
  BUILD: "test",
  RENDER_MODES,
  LIVE_MODES: ["frame-native", "native", "frame-stream", "stream"],
  methodState: { probe: "ok" },
  metrics: { discoveryCalls: 0, lastScanMs: 0, frames: 0, captureMs: 0, effectiveFps: 0, skippedFrames: 0, bytes: 0, paintMs: 0, paintPasses: 0, failures: 0, transport: { raw: { frames: 0, ms: 0, bytes: 0 }, jpeg: { frames: 0, ms: 0, bytes: 0 } } },
  browserReports: new Map(),
  discoveryLocks: new Map(),
  unavailableBySource: new Map(),
  failedRenderers: new Set(),
  current: source,
  sources: [{ id: "media-1", label: "Source one" }],
  sourceCapabilities: mount(counted(new El("span"), ["textContent", "title"], "source-capabilities"), "source-capabilities"),
  box,
  previewModeNotice: notice,
  previewMode: "native",
  previewTransitionReason: "",
  renderBusy: false,
  sourceVisibilityBlocked: false,
  canvas: counted(new El("canvas"), ["width", "height"], "canvas"),
  enabled: () => true,
  experimentalBridgeDisabled: () => true,
  lastExperiment: null,
  liveModeEnabled: () => true,
  rendererChoice: () => "auto",
  discoveryChoice: () => "auto",
  discoveryWinner: "frame",
  selectedModeOnly: () => false,
  // `deps.current` is a source record whose id lives on `data`; the list holds plain `{id,label}` rows.
  sourceKey: (item) => item.id ?? item.data?.id,
  sourceLabel: (item) => item.label ?? item.data?.id,
  sameSource: (a, b) => a?.id === b?.id,
  methodName: (mode) => mode,
  methodDescription: () => "A description of the chosen method",
  scanIntervalMs: () => 5000,
  autoShowVideo: () => true,
  hideMutedDuplicates: () => false,
  sourceCertainlyHidden: () => false,
  compactPaused: false,
  pauseWhenCompactHidden: () => false,
  captureRateTenths: () => 50,
  featureOn: () => false,
  nativePreviewDeferred: () => false,
  Services: services,
  STRICT_MODE_PREF: "zen.workspace.zentral.video_preview.selected_mode_only",
  text: (label) => label,
  diagnostics: { lastError: "" },
  // The two functions under test ask each other for these.
  refreshPlaybackStatus: () => {},
};
const rendering = modules["video/ZentralVideoRendering"](deps);
const sidebar = modules["video/ZentralVideoSidebar"](deps);
deps.refreshPlaybackStatus = sidebar.refreshPlaybackStatus;
deps.refreshRendererOptions = rendering.refreshRendererOptions;

// =========================================================================================
test("the second identical refresh of the renderer list writes nothing (16.1)", () => {
  rendering.refreshRendererOptions();
  assert.ok(writes.length > 8, "the first pass does write the list: " + writes.length);
  writes.length = 0;
  rendering.refreshRendererOptions();
  assert.deepEqual(writes, [], "an unchanged pass must not write: " + writes.join(", "));
});

test("a real change to one option still lands, and still only that one (16.1)", () => {
  // One mode becomes unavailable: its option is disabled with a reason and nothing else moves.
  deps.unavailableBySource.set("media-1", new Map([["snapshot", { reason: "no rect", until: Date.now() + 60000 }]]));
  writes.length = 0;
  rendering.refreshRendererOptions();
  const changed = writes.filter((entry) => entry.startsWith("renderer[snapshot]"));
  assert.deepEqual(changed.sort(), [
    "renderer[snapshot].disabled=true",
    "renderer[snapshot].title=no rect; retry in 60s",
  ].sort(), "only the option that changed is written: " + writes.join(", "));
  const summaries = writes.filter((entry) => entry.startsWith("availability.textContent="));
  assert.equal(summaries.length, 1, "the availability summary is written once: " + writes.join(", "));
  assert.ok(summaries[0].endsWith("snapshot: no rect; retry in 60s"), "and it carries the new reason");
  assert.equal(writes.filter((entry) => entry.startsWith("renderer[") && !entry.startsWith("renderer[snapshot]")).length, 0,
    "the unchanged options are not rewritten");
});

test("the source list is not rebuilt when what it shows has not changed (16.1)", () => {
  listRebuilds = 0;
  sidebar.renderOptions(sourceList);
  assert.equal(listRebuilds, 1, "the first render builds the list");
  assert.equal(sourceList.children.length, 1, "one source, one option");
  sidebar.renderOptions(sourceList);
  assert.equal(listRebuilds, 1, "an identical render must not replace the children again");
  deps.sources = [{ id: "media-1", label: "Source one renamed" }];
  sidebar.renderOptions(sourceList);
  assert.equal(listRebuilds, 2, "a changed label is a rebuild");
});

test("the status line and the method text are written once, not on every paint (16.2)", () => {
  sidebar.refreshPlaybackStatus();
  sidebar.refreshMethodStatus();
  assert.ok(writes.length > 0, "the first pass writes");
  writes.length = 0;
  sidebar.refreshPlaybackStatus();
  sidebar.refreshMethodStatus();
  assert.deepEqual(writes, [], "an unchanged status pass must not write: " + writes.join(", "));
});

test("a real status change still lands (16.2)", () => {
  writes.length = 0;
  deps.previewMode = "canvas";
  sidebar.refreshPlaybackStatus();
  assert.ok(writes.includes("active-mode.textContent=Active: canvas · fallback"),
    "the mode line follows the renderer: " + writes.join(", "));
  assert.ok(!writes.some((entry) => entry.startsWith("method-help.")), "the help text did not change");
});

console.log(`\n${passed} video settings no-op write tests passed`);
