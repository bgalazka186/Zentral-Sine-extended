"use strict";
/* Round 9, the owner's bare minimum: "a Tab-group button shown on a group that is dedicated to
 * twitch.tv just like it is for youtube now". The queue could always play a Twitch entry
 * (`watchEntry` builds `player.twitch.tv`), and `playSiteGroup` was provider-agnostic in every
 * line but two: the header gate was a YouTube host allow-list and the member filter asked for a
 * `youtube-nocookie.com/embed/` src. A Twitch group therefore got no ▶ and, had it got one,
 * an empty queue.
 *
 * This runs the real slice of ZentralVideoPreview.uc.js -- the group table, the gate, the
 * validator-driven member filter, the button -- against fake headers and tabs. It proves what the
 * owner will press, in both providers, and proves the refusal did not become a lie.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const file = fs.readFileSync(path.join(__dirname, "..", "additional", "video", "ZentralVideoPreview.uc.js"), "utf8");
/** VQ-1.30's label cleaner, lifted from the card: these functions now call it, so the slice must carry it. */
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

const from = file.indexOf("        const siteSection =");
const to = file.indexOf("        function clearSiteGroups() {");
assert.ok(from > 0 && to > from, "the site-group block is where this test expects it");
const block = CLEAN_TAB_TITLE + file.slice(from, to);

const SECTION = ".zen-workspace-normal-tabs-section";
const HEADER = '.zsg-header[context="zsg-header-menu"][data-label]';

function header({ label, site = null, tabs = [] } = {}) {
  const attrs = { "data-label": label };
  if (site) attrs["data-site"] = site;
  const children = tabs.map((t) => t.tab);
  const h = {
    matches: (sel) => sel === HEADER,
    isConnected: true,
    parentElement: { matches: (sel) => sel === SECTION, children },
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    append: (b) => { h.appended = b; },
    querySelector: () => h.appended ?? null,
    _tabs: tabs,
  };
  return h;
}
function tab(url, { label = "tab", group = null, live = true } = {}) {
  const attrs = {};
  if (group) attrs["zsg-group"] = group;
  if (!live) attrs["zen-dormant"] = "true";
  const node = {
    localName: "tab",
    label,
    url,
    linkedBrowser: { currentURI: { spec: url } },
    hasAttribute: (k) => k in attrs,
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
  };
  return { tab: node, url, node };
}

// One world per scenario: the block's own dependencies, nothing else.
function world({ prefs = null, enabled = true } = {}, debug = false) {
  const created = [];
  const calls = [];
  const ctx = {
    URL,
    disposed: false,
    enabled: () => enabled,
    handoffBusy: false,
    watchEntry: null,
    Services: {
      prefs: {
        getStringPref: (k, d) => (k === "zen.sitegroups.sections" && prefs ? prefs : d),
        getBoolPref: () => false,
      },
    },
    document: {
      createElement: (tag) => {
        const el = {
          tagName: tag.toUpperCase(), dataset: {}, attributes: {}, children: [], _listeners: {},
          setAttribute(k, v) { this.attributes[k] = v; this[k] = v; },
          getAttribute(k) { return this.attributes[k] ?? null; },
          addEventListener(type, fn) { (this._listeners[type] ||= []).push(fn); },
          append() {}, remove() {},
        };
        created.push(el);
        return el;
      },
    },
    setTimeout: () => 0, clearTimeout: () => {},
    t: (s) => s,
    window: { ZentralMediaPlayer: { current: null }, SessionStore: null },
    ChromeUtils: { importESModule: () => { throw new Error("no session store in a test"); } },
    watchQueue: { start: (items) => { calls.push({ type: "start", items }); return true; } },
    watchFailed: () => {},
    resetRendering: () => {},
    groupObservers: new Map(),
  };
  // The real validator, copied from the module's own `watchEntry` body -- a test that fakes it
  // would prove nothing about Twitch, since Twitch support lives in the validator. Its two helpers
  // (VQ-1.1's player-mode set and predicate) are declared in the same block, so they come along.
  const wf = file.indexOf("        const YOUTUBE_PLAYER_MODES = new Set(");
  assert.ok(wf > 0, "the player-mode guard is still declared next to watchEntry");
  const we = file.indexOf("        function unloadWatch() {", wf);
  assert.ok(we > wf, "watchEntry body not found");
  const entrySrc = file.slice(wf, we) + "        return watchEntry;\n";
  const refused = [];
  ctx.watchFailed = (why, what) => refused.push({ why, what });
  // The validator is built in one context and the block in another, so the counter it writes to
  // is handed to it explicitly rather than closed over.
  ctx.watchEntry = vm.runInNewContext("(function(watchFailed){\n" + entrySrc + "})", { URL })(ctx.watchFailed);
  let api;
  try {
    api = vm.runInNewContext(
      block + "\n({ siteGroupProvider, youtubeHeader, siteGroupHasVideos, playSiteGroup, " +
      "decorateSiteHeader, siteGroupPlayTitle, SITE_GROUPS });", ctx);
  } catch (error) {
    // Before round 9 this is exactly what happened: the module had a YouTube-only gate and no
    // provider table, so nothing here could even be asked. Say that, rather than "X is not
    // defined" from inside a sliced block.
    assert.fail("the video module has no site-group provider table: " + error.message);
  }
  if (debug) console.log("from:", from, "to:", to, "\n", block.slice(block.indexOf("function siteGroupProvider"), block.indexOf("// Kept as the name")));
  return { api, created, calls, ctx };
}

const results = [];
const test = (name, fn) => { fn(); results.push(name); console.log("ok -", name); };

test("a twitch.tv header is a site group now, and so is YouTube", () => {
  const { api } = world();
  assert.equal(api.siteGroupProvider(header({ label: "Twitch", site: "https://www.twitch.tv/" }))?.key, "twitch");
  assert.equal(api.siteGroupProvider(header({ label: "YouTube", site: "https://www.youtube.com/" }))?.key, "youtube");
  // A host that has no player in this build gets no button rather than a button that refuses.
  assert.equal(api.siteGroupProvider(header({ label: "News", site: "https://news.example/" })), null);
  // A lookalike domain under a label that does not name a provider: no button.
  assert.equal(api.siteGroupProvider(header({ label: "Streams", site: "https://twitch.tv.evil.example/" })), null,
    "the host regex must not match a lookalike domain");
  assert.equal(api.siteGroupProvider(header({ label: "Streams", site: "https://youtube.com.evil.example/" })), null);
});

test("a renamed section is recognised through its configured sites, Twitch included", () => {
  const prefs = JSON.stringify([{ name: "Streams", sites: ["https://www.twitch.tv"] }]);
  const { api } = world({ prefs });
  assert.equal(api.siteGroupProvider(header({ label: "Streams" }))?.key, "twitch");
  // The shipped default label still works with no configuration at all.
  // The shipped default label ("YouTube") is recognised with no configuration at all; a
  // user-renamed section only through its configured sites, never by a guess.
  assert.equal(world().api.siteGroupProvider(header({ label: "YouTube" }))?.key, "youtube");
  assert.equal(world().api.siteGroupProvider(header({ label: "Twitch" }))?.key, "twitch");
  assert.equal(world().api.siteGroupProvider(header({ label: "Streams" })), null);
});

test("pressing ▶ on a Twitch group queues its channels and VODs, through watchEntry", () => {
  const { api, calls } = world();
  const tabs = [
    tab("https://www.twitch.tv/somestreamer", { label: "streamer", group: "Twitch" }),
    tab("https://www.twitch.tv/videos/123456789", { label: "vod", group: "Twitch" }),
    // A non-video member is filtered out by the validator, not by the host.
    tab("https://www.twitch.tv/directory", { label: "directory", group: "Twitch" }),
  ];
  const h = header({ label: "Twitch", site: "https://www.twitch.tv/", tabs });
  assert.equal(api.siteGroupHasVideos(h), true);
  assert.equal(api.playSiteGroup(h), "", "no refusal");
  assert.equal(calls.length, 1);
  const items = calls[0].items;
  assert.equal(items.length, 2, "the two playable tabs: " + JSON.stringify(items));
  assert.match(items[0].url, /somestreamer/);
  assert.match(items[1].url, /videos\/123456789/);
});

test("a mixed YouTube + Twitch queue keeps both, because the validator is the filter", () => {
  const { api, calls } = world();
  const h = header({
    label: "YouTube", site: "https://www.youtube.com/",
    tabs: [
      tab("https://www.youtube.com/watch?v=aaaaaaaaaaa", { label: "yt", group: "YouTube" }),
      tab("https://www.twitch.tv/somestreamer", { label: "tw", group: "YouTube" }),
    ],
  });
  assert.equal(api.playSiteGroup(h), "");
  assert.equal(calls[0].items.length, 2, "one press, one queue, two providers");
});

test("▶ says which provider it is for, and the refusal is not YouTube's", () => {
  const { api, created } = world();
  const h = header({ label: "Twitch", site: "https://www.twitch.tv/", tabs: [tab("https://www.twitch.tv/x", { group: "Twitch" })] });
  api.decorateSiteHeader(h);
  assert.ok(created.length, "a button was made");
  const button = created[0];
  assert.equal(button.title, "Play Twitch group");
  assert.equal(button.dataset.provider, "twitch");
  assert.equal(api.siteGroupPlayTitle(api.SITE_GROUPS[0]), "Play YouTube group");
  // An empty Twitch group is refused in its own words.
  const empty = header({ label: "Twitch", site: "https://www.twitch.tv/", tabs: [] });
  assert.equal(api.playSiteGroup(empty), "No videos in this group");
});

test("a group with nothing playable keeps its button, marked and explained", () => {
  // CHANGED 2026-12-06 (VQ-4b.1), deliberately, against the owner's report: this used to assert that no ▶ exists.
  // The removal was the bug — a tab mid-navigation or asleep made the button vanish and nothing ever restored it.
  // The original intent is kept and is what is asserted now: the owner must not mistake it for a working button.
  const { api } = world();
  const h = header({ label: "YouTube", site: "https://www.youtube.com/", tabs: [tab("https://www.youtube.com/feed/subscriptions", { group: "YouTube" })] });
  api.decorateSiteHeader(h);
  assert.ok(h.appended, "the button is there, because it must always be there");
  assert.equal(h.appended.dataset.empty, "true", "and it says it has nothing to play");
  assert.match(h.appended.title, /no video/i, "in words, not by being absent");
  // The refusal itself is unchanged: pressing it still answers with a sentence.
  assert.equal(api.playSiteGroup(h), "No videos in this group");
});

console.log(`\nvideo-site-group-providers (${results.length} passed)`);
