"use strict";
/* VQ-4b.1 (owner report): the ▶ on a YouTube group "can sometimes disappear … it should always be there".
 *
 * The button is how the owner starts a queue from a group, so its absence is not cosmetic. Source proof of the bug:
 * `decorateSiteHeader` did `if(!provider || !siteGroupHasVideos(h)) { old?.remove(); return; }`. A tab that is
 * mid-navigation, an ad-only page, or a sleeping tab whose lazy URL has not resolved makes `siteGroupHasVideos` false
 * for a moment — and that moment deleted the button. Nothing ever put it back: `syncSiteGroups` runs only on
 * `ZenWorkspacesUIUpdate`, at startup and on the pref, and the section observer watched `addedNodes` only, so a tab
 * becoming playable (discarded → live) was invisible. A header that was already built was never decorated again.
 *
 * What is asserted here: the button exists for any group of a known provider, whether or not a video is playable right
 * now; it says why when there is none; it returns to its normal state when the group becomes playable; and a tab
 * becoming playable re-checks the header. A group of a provider we do not host still gets no button.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const file = fs.readFileSync(path.join(__dirname, "..", "additional", "video", "ZentralVideoPreview.uc.js"), "utf8");
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

// `decorateSiteHeader` calls `cleanTabTitle`, so the slice must carry it (same technique as
// tests/video-site-group-providers.test.cjs: brace-matched, never counted).
const CLEAN_TAB_TITLE = (() => {
  const at = file.indexOf("function cleanTabTitle(");
  assert.ok(at > 0, "cleanTabTitle is in the card");
  let depth = 0;
  for (let i = file.indexOf("{", at); i < file.length; i += 1) {
    if (file[i] === "{") depth += 1;
    else if (file[i] === "}") { depth -= 1; if (depth === 0) return file.slice(file.indexOf("const TAB_TITLE_SUFFIX"), i + 1); }
  }
  throw new Error("cleanTabTitle has no closing brace");
})();
// The whole site-group block, INCLUDING syncSiteGroups and its observer: the observer is half of the fix.
const from = file.indexOf("        const siteSection =");
const to = file.indexOf("        const onPref = () => {");
assert.ok(from > 0 && to > from, "the site-group block is where this test expects it");
const block = CLEAN_TAB_TITLE + file.slice(from, to);

const SECTION = ".zen-workspace-normal-tabs-section";
const HEADER = '.zsg-header[context="zsg-header-menu"][data-label]';

/** A header that records its own children, so "removed" is observable instead of assumed. */
function header({ label, site = null, tabs = [] } = {}) {
  const attrs = { "data-label": label };
  if (site) attrs["data-site"] = site;
  const children = tabs.map((t) => t.tab);
  const h = {
    matches: (sel) => sel === HEADER,
    isConnected: true,
    children: [],
    parentElement: { matches: (sel) => sel === SECTION, children },
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    append(button) { h.children.push(button); },
    querySelector: () => h.children.find((node) => node.className === "zvp-site-play") || null,
    querySelectorAll: () => [], _tabs: tabs,
  };
  return h;
}
function tab(url, { label = "tab", group = null, live = true } = {}) {
  const attrs = {};
  if (group) attrs["zsg-group"] = group;
  if (!live) attrs["zen-dormant"] = "true";
  const node = {
    localName: "tab", label, url, linkedBrowser: { currentURI: { spec: url } },
    hasAttribute: (k) => k in attrs, getAttribute: (k) => (k in attrs ? attrs[k] : null),
    // A real attribute read for the `pending` filter the code uses.
    matches: () => false,
  };
  return { tab: node, url, node };
}

function world({ sections = [], videoNow = () => true } = {}) {
  const created = [];
  const observers = [];
  const ctx = {
    URL, disposed: false, enabled: () => true, handoffBusy: false,
    Services: { prefs: { getStringPref: (k, d) => d, getBoolPref: () => false } },
    document: {
      createElement: (tag) => {
        const el = {
          tagName: tag.toUpperCase(), className: "", dataset: {}, attributes: {}, _listeners: {},
          setAttribute(k, v) { this.attributes[k] = v; if (k === "title") this.title = v; },
          getAttribute(k) { return this.attributes[k] ?? null; },
          removeAttribute(k) { delete this.attributes[k]; if (k === "title") this.title = undefined; },
          addEventListener(type, fn) { (this._listeners[type] ||= []).push(fn); },
          remove() { this.removed = true; },
        };
        created.push(el);
        return el;
      },
      querySelectorAll: (sel) => (sel === SECTION ? sections : []),
    },
    MutationObserver: class { constructor(cb) { this.cb = cb; this.seen = []; observers.push(this); } observe() {} disconnect() {} },
    setTimeout: () => 0, clearTimeout: () => {},
    t: (s) => s,
    window: { ZentralMediaPlayer: { current: null }, SessionStore: null },
    ChromeUtils: { importESModule: () => { throw new Error("no session store in a test"); } },
    watchQueue: { start: () => true },
    watchFailed: () => {}, resetRendering: () => {}, groupObservers: new Map(),
  };
  // The real validator; `videoNow` decides whether a tab currently counts as playable. This is the moment that used
  // to delete the button, so it has to be controllable.
  ctx.watchEntry = (item) => (videoNow() ? { url: item.url } : null);
  const api = vm.runInNewContext(
    block + "\n({ decorateSiteHeader, syncSiteGroups, siteGroupHasVideos, siteGroupProvider });", ctx);
  return { api, ctx, created, observers };
}

test("the button exists for a group with no playable tab yet, and says why", () => {
  const w = world({ videoNow: () => false });
  const h = header({ label: "Watch later", site: "https://www.youtube.com/", tabs: [tab("https://www.youtube.com/", { group: "Watch later" })] });
  w.api.decorateSiteHeader(h);
  assert.equal(h.children.length, 1, "the button is appended even though nothing is playable right now");
  const button = h.children[0];
  assert.equal(button.dataset.empty, "true", "it is marked as having nothing to play, not hidden");
  assert.match(button.title, /no video/i, "and its title says why it cannot start yet");
});

test("the same button comes back to normal when the group becomes playable", () => {
  let playable = false;
  const w = world({ videoNow: () => playable });
  const h = header({ label: "Watch later", site: "https://www.youtube.com/", tabs: [tab("https://www.youtube.com/", { group: "Watch later" })] });
  w.api.decorateSiteHeader(h);
  const first = h.children[0];
  playable = true;
  w.api.decorateSiteHeader(h);
  assert.equal(h.children.length, 1, "it is the same button, not a second one");
  assert.equal(h.children[0], first);
  assert.ok(!("empty" in first.dataset) || first.dataset.empty !== "true", "the empty mark is cleared");
  assert.equal(first.title, "Play YouTube group", "and it is pressable again by its normal title");
  assert.ok(!first.removed, "the button was never removed on the way");
});

test("a group of a provider we do not host still gets no button", () => {
  const w = world();
  const h = header({ label: "Docs", tabs: [tab("https://example.com/", { group: "Docs" })] });
  w.api.decorateSiteHeader(h);
  assert.equal(h.children.length, 0);
});

test("a tab becoming playable re-checks its header (the observer watches attributes, not only added nodes)", () => {
  // This is the second half of the bug: even with the button kept, nothing re-decorated a header when a discarded tab
  // came back. The section observer must react to the attribute that says "this tab is asleep" changing.
  const sectionHeader = header({ label: "Watch later", site: "https://www.youtube.com/", tabs: [] });
  const section = {
    isConnected: true,
    querySelectorAll: (sel) => (sel.includes("zsg-header") ? [sectionHeader] : []),
  };
  const w = world({ sections: [section] });
  w.api.syncSiteGroups();
  assert.equal(w.observers.length, 1, "one observer per section");
  const observer = w.observers[0];
  const config = observer.calls || null;
  // The observer's own callback, driven the way Gecko drives it: a record for a tab whose `pending` attribute went away.
  const sleepingTab = tab("https://www.youtube.com/watch?v=aqz-KE-bpKQ", { group: "Watch later", live: true }).node;
  sleepingTab.parentElement = sectionHeader;
  observer.cb([{ type: "attributes", attributeName: "pending", target: sleepingTab, addedNodes: [] }]);
  assert.ok(sectionHeader.children.length >= 1, "the header was decorated again for the changed tab");
});

test("the observer's subscription includes attributes, or nothing above can happen", () => {
  const section = { isConnected: true, querySelectorAll: () => [] };
  const w = world({ sections: [section] });
  w.api.syncSiteGroups();
  const observation = w.observers[0].observed;
  assert.ok(observation, "the section was observed");
  assert.equal(observation.attributes, true, "attribute changes are watched");
  assert.equal(observation.childList, true, "and added nodes are still watched");
  assert.ok(Array.isArray(observation.attributeFilter) && observation.attributeFilter.includes("pending"),
    "narrowly: only the attributes that decide whether a tab is playable");
});

console.log("\nvideo-site-group-button (" + passed + " passed)");
