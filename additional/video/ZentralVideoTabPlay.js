/*
 * ZENTRAL FILE GUIDE - additional/video/ZentralVideoTabPlay.js
 *
 * Purpose: "Play this tab in Video" — the right-click item on a tab, and the rule that decides what it queues
 *   (TODO_OPEN_ITEMS.md §10.5). A single video tab, or a single address, becomes a ONE-ENTRY queue and starts
 *   through the queue that already exists (`watchQueue.start`); no new player, no second code path.
 * Interaction / execution: loaded by the video module (not standalone: the menu needs the full pack's chrome) and
 *   installed as `window.ZentralVideoTabPlay`. The module calls `tabUrl()` while the menu is opening and `queue()`
 *   when the item is pressed.
 * Ownership / failure: pure decisions plus ONE read of the browser. It never loads a page: a sleeping tab's address
 *   is read from the session data Gecko already keeps for it, which is the same reading `siteGroupTabUrl()` in
 *   ZentralVideoPreview.uc.js has always used for the site-group buttons (a dormant tab must not be woken just to
 *   be named). Every failure returns a sentence for the menu instead of throwing.
 * Loaded/created by: additional/video/ZentralVideoPreview.uc.js
 *
 * Navigation: ARCHITECTURE.md and FILE_GUIDE.json map the whole tree. Symbols below are static
 * contracts from this source, not a promise that every collaborator is enabled at runtime.
 */

/* THE OWNER'S ANSWER (§10.5): the item lives in the TAB context menu and works on any tab, loaded or asleep,
 * and a sleeping tab must NOT be woken. So the address is read, never navigated to: `SessionStore.getLazyTabValue`
 * (or the tab's own `__SS_lazyData`) answers for a dormant/discarded/pending tab, and `currentURI` answers for a
 * live one. A tab we cannot name is refused with a reason, because queueing an empty address is a bug report.
 */

const TAB_PLAY_LABEL = "Play this tab in Video";
const TAB_PLAY_ITEM_ID = "zentral-video-play-tab";
// EVERY owner-facing sentence this file can show, in one place. They are translated by the settings table
// (`runtime.settingsText`), and listed here so `tests/settings-language.test.cjs` can see what asks for a
// translation: a string this file can display must never be an orphan in `pl.json`, and `pl.json` must
// never hold a row nothing asks for.
const TAB_PLAY_TEXTS = Object.freeze([
  TAB_PLAY_LABEL,
  "Plays the address this sleeping tab already remembers",
  "This tab has no address to play",
  "This tab is not a video the queue can play",
  "That address is not a video the queue can play",
  "No address to play",
  "The tab-play helper is not available",
]);
// A tab is asleep in one of the three ways this tree already treats as "not live" (ZentralVideoDiscovery.js and
// Boost both name these): discarded, pending, or dormant. Naming them once keeps the two readers in agreement.
const TAB_PLAY_SLEEPING = ["discarded", "pending", "zen-dormant"];

/** True when this tab's document is not loaded, so its address can only come from session data. */
function tabIsSleeping(tab) {
  if (!tab || typeof tab !== "object") return false;
  if (tab.discarded === true) return true;
  if (typeof tab.hasAttribute !== "function") return false;
  if (tab.hasAttribute("pending") || tab.hasAttribute("discarded")) return true;
  return tab.hasAttribute("zen-dormant") && tab.getAttribute("zen-dormant") !== "false";
}

/**
 * The address of one tab WITHOUT waking it, or "" when there is none.
 *
 * `store` is the browser's SessionStore; it is passed in so a test can answer for a sleeping tab without a
 * browser. Both shapes are tried because Gecko has both: the tab's cached `__SS_lazyData.url`, and the
 * SessionStore's own reader (a function in current Gecko, a plain value in older builds).
 */
function tabPlayUrl(tab, store) {
  if (!tab || typeof tab !== "object") return "";
  const spec = (value) => (typeof value === "string" ? value.trim() : "");
  if (tabIsSleeping(tab)) {
    const cached = spec(tab.__SS_lazyData?.url);
    if (cached) return cached;
    try {
      if (typeof store?.getLazyTabValue === "function") return spec(store.getLazyTabValue(tab, "url"));
      if (typeof store?.getTabState === "function") {
        const state = JSON.parse(store.getTabState(tab) || "{}");
        const entries = Array.isArray(state.entries) ? state.entries : [];
        const index = entries.length ? Math.max(0, Math.min(entries.length - 1, (Number(state.index) || 1) - 1)) : -1;
        return index >= 0 ? spec(entries[index]?.url) : "";
      }
    } catch (_) { /* a tab whose session data is gone is refused below, not guessed at */ }
    return "";
  }
  return spec(tab.linkedBrowser?.currentURI?.spec);
}

/** The one-entry queue for a tab, or a reason it cannot be queued. `eligible` is the queue's own validator. */
function planTabPlay(tab, { store = null, eligible = () => true } = {}) {
  const url = tabPlayUrl(tab, store);
  if (!url) return { ok: false, reason: "This tab has no address to play", url: "" };
  const title = String(tab?.label || tab?.getAttribute?.("label") || "").trim().slice(0, 160);
  if (typeof eligible !== "function" || !eligible({ url, title })) {
    return { ok: false, reason: "This tab is not a video the queue can play", url };
  }
  return { ok: true, items: [{ url, title }], url };
}

/** The same plan for a pasted address, so one function answers both entry points. */
function planAddressPlay(raw, { eligible = () => true } = {}) {
  const url = String(raw ?? "").trim();
  if (!url) return { ok: false, reason: "No address to play", url: "" };
  if (typeof eligible !== "function" || !eligible({ url, title: "" })) {
    return { ok: false, reason: "That address is not a video the queue can play", url };
  }
  return { ok: true, items: [{ url, title: "" }], url };
}

/** How the item reads for one tab: the label it always has, and why it is disabled when it is. */
function tabPlayMenuItem(tab, opts = {}) {
  const plan = planTabPlay(tab, opts);
  const sleeping = tabIsSleeping(tab);
  return {
    id: TAB_PLAY_ITEM_ID,
    label: TAB_PLAY_LABEL,
    disabled: !plan.ok,
    // The reason is what the owner reads when the item is grey: it must say which part is missing.
    tooltip: plan.ok ? (sleeping ? "Plays the address this sleeping tab already remembers" : "") : plan.reason,
  };
}

const api = {
  TAB_PLAY_LABEL,
  TAB_PLAY_ITEM_ID,
  TAB_PLAY_TEXTS,
  TAB_PLAY_SLEEPING,
  tabIsSleeping,
  tabPlayUrl,
  planTabPlay,
  planAddressPlay,
  tabPlayMenuItem,
};

if (typeof module === "object" && module.exports) module.exports = api;
if (typeof window !== "undefined") window.ZentralVideoTabPlay = api;
if (typeof window !== "undefined" && window.ZentralModuleLoader?.define)
  window.ZentralModuleLoader.define("video/ZentralVideoTabPlay", () => api);
