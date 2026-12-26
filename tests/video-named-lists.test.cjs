"use strict";
/* N26: nothing is lost on upgrade, switch, new, remove or a failed switch; a switch does not fill history. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const source = fs.readFileSync(path.join(__dirname, "..", "additional/video/ZentralVideoPreview.uc.js"), "utf8");
const cut = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
const code = cut("const QUEUE_LISTS_KEY", "let queueRememberPending = false");
const SAVED = "zen.workspace.zentral.video_preview.queue_saved", LISTS = "zen.workspace.zentral.video_preview.queue_lists";

function world(prefs = new Map()) {
  const state = { history: [], fail: false, elsewhere: false };
  const api = new Function("state", "prefs", `
    let watchItems = [], watchIndex = 0, watchCard = null, queueRememberSeen = '', queueUndo = null, queueRememberPending = false;
    const QUEUE_REMEMBER_KEY = '${SAVED}';
    const Services = { prefs: { getStringPref: (k, d) => prefs.get(k) ?? d, setStringPref: (k, v) => prefs.set(k, v) } };
    const t = (s) => s, notifyQueue = () => {}, watchControls = () => {}, setFlag = () => {};
    const queueRememberOn = () => true, queueRememberElsewhere = () => state.elsewhere, queueRememberSignature = () => '';
    const queueSavedSnapshot = () => { try { return JSON.parse(prefs.get(QUEUE_REMEMBER_KEY)); } catch (_) { return null; } };
    const queueRememberSave = () => prefs.set(QUEUE_REMEMBER_KEY, JSON.stringify({ index: watchIndex, items: watchItems }));
    const queueHistoryAdd = (s) => state.history.push(s);
    const watchQueue = { start(items, o) { if (state.fail) return false; watchItems = items; watchIndex = o.startIndex; watchCard = {}; return true; } };
    ${code}
    return { open: (ids) => watchQueue.start(ids.map((id) => ({ url: 'https://x/' + id, title: id })), { startIndex: 0 }),
      make: queueListNew, to: queueListSwitch, remove: queueListRemove, lists: queueListsState,
      items: () => watchItems, ids: () => watchItems.map((e) => e.title).join('') };`)(state, prefs);
  return { api, state, prefs };
}

let w = world(new Map([[SAVED, "{\"index\":1,\"items\":[{\"url\":\"https://x/a\",\"title\":\"a\"}]}"]]));
assert.equal(w.api.lists().active, "main", "an existing saved queue is the first list");
assert.equal(w.prefs.has(LISTS), false, "and nothing is rewritten");

w = world();
w.api.open(["a", "b", "c", "d"]);
assert.equal(w.api.make("GTA", [w.api.items()[1], w.api.items()[3]]), true);
assert.equal(w.api.ids(), "bd");
assert.equal(w.api.to("main"), true);
assert.equal(w.api.ids(), "ac");
w = world(w.prefs); w.api.open(["a", "c"]);
assert.equal(w.api.to("list1"), true, "survives a restart");
assert.equal(w.api.ids(), "bd");
assert.equal(w.state.history.length, 0, "switching fills no history");
w.state.fail = true;
const before = [w.prefs.get(SAVED), w.prefs.get(LISTS)];
assert.equal(w.api.to("main"), false);
assert.deepEqual([JSON.parse(w.prefs.get(SAVED)).items.length, JSON.parse(w.prefs.get(LISTS)).active], [2, "list1"], "a failed switch keeps the list");
w.state.fail = false; w.state.elsewhere = true;
assert.equal(w.api.to("main"), false, "another window: no switching");
w.state.elsewhere = false;
assert.equal(w.api.remove(), true);
assert.equal(w.api.ids(), "ac");
assert.equal(w.state.history[0].items.length, 2, "the removed list is in history");
assert.equal(w.api.lists().lists.length, 1);
assert.equal(w.api.make("all", w.api.items().slice()), false, "a list is never left empty");
w = world(new Map([[LISTS, "{broken"]]));
w.api.lists();
assert.equal(w.prefs.get(LISTS + ".unreadable"), "{broken");
console.log("named lists: ok");
