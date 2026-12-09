"use strict";
/* §10.5 — "Play this tab in Video": one row in the tab context menu, for a live tab AND a sleeping one.
 *
 * The owner's answers decided both halves:
 *   - it lives in the TAB context menu (right-click a tab), loaded or unloaded;
 *   - a sleeping tab must NOT be woken: its address is READ from the session data Gecko already keeps,
 *     which is the same reading `siteGroupTabUrl()` in the video module has always used for the site
 *     groups. Nothing here navigates, restores or reloads a tab.
 *
 * The queue is the existing one: `watchQueue.start([{url,title}], { source: { tab } })`, one entry. No
 * second player and no second play path; the source is checked to prove it.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const T = require("../additional/video/ZentralVideoTabPlay.js");
const video = fs.readFileSync(path.join(root, "additional/video/ZentralVideoPreview.uc.js"), "utf8");
// The queue's own validator, as the real one behaves: only a provider page the queue can build a player for.
const eligible = (item) => /^https:\/\/(?:youtu\.be\/|www\.youtube\.com\/watch|www\.twitch\.tv\/)/.test(String(item.url || ""));

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

const YT = "https://youtu.be/dQw4w9WgXcQ";
const liveTab = (url, label = "A video") => ({ label, linkedBrowser: { currentURI: { spec: url } } });
// The three shapes this tree calls "asleep": discarded, pending, and Zen's dormant tab.
const sleepingTab = (attributes, extra = {}) => ({
  label: "Sleeping",
  hasAttribute: (name) => attributes.includes(name),
  getAttribute: (name) => (name === "zen-dormant" ? "true" : null),
  linkedBrowser: { currentURI: { spec: "about:blank" } },   // what a sleeping tab HAS: nothing loaded
  ...extra,
});

test("a live tab queues the address it is showing", () => {
  const plan = T.planTabPlay(liveTab(YT), { eligible });
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.items, [{ url: YT, title: "A video" }]);
  assert.equal(plan.items.length, 1, "exactly one entry: this is the single-tab command");
});

test("a sleeping tab is named from session data and is never woken", () => {
  // 1. the tab's own cached lazy URL (what Gecko keeps for a discarded tab)
  const cached = sleepingTab(["discarded"], { __SS_lazyData: { url: YT } });
  assert.equal(T.tabIsSleeping(cached), true);
  assert.equal(T.tabPlayUrl(cached, null), YT);
  assert.equal(T.planTabPlay(cached, { eligible }).ok, true);
  // 2. SessionStore's own reader (a function in current Gecko)
  const byStore = sleepingTab(["zen-dormant"]);
  assert.equal(T.tabPlayUrl(byStore, { getLazyTabValue: (tab, key) => (key === "url" ? YT : "") }), YT);
  // 3. the older `getTabState` JSON shape, index-based
  const state = JSON.stringify({ index: 2, entries: [{ url: "https://example.com" }, { url: YT }] });
  assert.equal(T.tabPlayUrl(byStore, { getTabState: () => state }), YT);
  // `about:blank` is what a sleeping tab reports as its live URI: it must never be taken for the address.
  assert.notEqual(T.tabPlayUrl(byStore, null), "about:blank");
  // Nothing in the module may restore, reload or select the tab to learn its address.
  for (const forbidden of ["gBrowser.reloadTab", "gBrowser.selectedTab =", "browser.loadURI(", "restoreTab("]) {
    // The independently owned chat browser legitimately navigates on its own trusted action.
    // Remove only that named function before auditing this unrelated tab command.
    const audited = forbidden === "browser.loadURI(" ? ['queueOpenChat', 'queueChatSwitch'].reduce((source, name) => source.replace(require('./helpers/source-blocks.cjs').functionBlock(video, name).text, ''), video) : video;
    assert.equal(audited.includes(forbidden), false, "the tab item must not wake a tab: " + forbidden);
  }
});

test("a tab whose address cannot be read is refused, and the menu says why", () => {
  const empty = sleepingTab(["discarded"]);            // no session data at all
  const plan = T.planTabPlay(empty, { eligible });
  assert.equal(plan.ok, false);
  assert.match(plan.reason, /no address/i);
  const menu = T.tabPlayMenuItem(empty, { eligible });
  assert.equal(menu.disabled, true);
  assert.equal(menu.tooltip, plan.reason);
  // A page that is not a video the queue can play is refused for that reason, not the same one.
  const other = T.planTabPlay(liveTab("https://example.com/article"), { eligible });
  assert.equal(other.ok, false);
  assert.match(other.reason, /not a video/i);
});

test("the row is the owner's label, on any tab, and enabled for a sleeping video tab", () => {
  assert.equal(T.TAB_PLAY_ITEM_ID, "zentral-video-play-tab");
  assert.equal(T.TAB_PLAY_LABEL, "Play this tab in Video");
  const menu = T.tabPlayMenuItem(sleepingTab(["discarded"], { __SS_lazyData: { url: YT } }), { eligible });
  assert.equal(menu.disabled, false);
  assert.match(menu.tooltip, /sleeping tab/i, "the tooltip says the address comes from the sleeping tab");
  // The same function answers a pasted address, so both entry points share one rule.
  assert.equal(T.planAddressPlay(YT, { eligible }).items.length, 1);
  assert.equal(T.planAddressPlay("https://example.com", { eligible }).ok, false);
  assert.equal(T.planAddressPlay("   ", { eligible }).ok, false);
});

test("every sentence this file can show is in the one list, so Polish covers it", () => {
  for (const text of T.TAB_PLAY_TEXTS) assert.equal(typeof text, "string");
  assert.equal(T.TAB_PLAY_TEXTS.includes(T.TAB_PLAY_LABEL), true);
  for (const sentence of ["This tab has no address to play", "This tab is not a video the queue can play",
    "That address is not a video the queue can play", "No address to play"]) {
    assert.equal(T.TAB_PLAY_TEXTS.includes(sentence), true, "listed: " + sentence);
  }
});

test("the module wires the row into the real tab menu, and queues through the existing one-entry path", () => {
  // The row is added to #tabContextMenu and removed on destroy.
  assert.match(video, /document\.getElementById\("tabContextMenu"\)/);
  assert.match(video, /menu\.addEventListener\("popupshowing", onShowing\)/);
  assert.match(video, /item\.addEventListener\("command", onCommand\)/);
  assert.match(video, /tabPlay\?\.destroy\(\)/, "the row does not outlive the module");
  // The command starts the queue that already exists — one entry, and it plays — and never builds a player.
  // VQ-3.1: "plays" is carried by the gesture marker, not by `autoplay` (which stays reserved for console tools), so
  // the assertion is about the intent: a `source` descriptor on a `start()` call whose rule says "a gesture plays".
  assert.match(video, /watchQueue\.start\(result\.items, \{ source: \{ tab:/);
  assert.match(video, /function startWantsPlayback\(opts\)/);
  // A refusal reaches the owner as a sentence in the card's own notice line.
  assert.match(video, /notifyQueue\(t\(result\.reason\)\)/);
  // And it is optional: the module loads the part with `optional: true` and degrades to a grey row.
  assert.match(video, /ZentralVideoTabPlay\.js", \{ owner: "video", optional: true \}/);
});

console.log(`\nvideo-tab-play (${passed} passed)`);
