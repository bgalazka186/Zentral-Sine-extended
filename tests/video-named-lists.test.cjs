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
    let listRevision = 0, queueIdleCache = null, queueFilterText = 'x';
    const closeWatch = () => { watchCard = null; watchItems = []; }, unloadWatch = () => {}, queueRemoveEntry = (i) => watchItems.splice(i, 1), queueDropRemoveOffer = () => {};
    const queueRememberSave = () => prefs.set(QUEUE_REMEMBER_KEY, JSON.stringify({ index: watchIndex, items: watchItems }));
    const queueHistoryAdd = (s) => state.history.push(s);
    let watchBrowser = null; const playWatch = () => { state.played = (state.played || 0) + 1; watchBrowser = {}; };
    const watchQueue = { start(items, o) { if (state.fail) return false; watchItems = items; watchIndex = o.startIndex; watchCard = {}; return true; } };
    ${code}
    return { move: (e, id) => queueListMove(e, id), lists: queueListsState, open: (ids) => watchQueue.start(ids.map((id) => ({ url: 'https://x/' + id, title: id })), { startIndex: 0 }),
      make: queueListNew, to: queueListSwitch, remove: queueListRemove, saved: () => prefs.get(QUEUE_REMEMBER_KEY), drop: () => { watchItems.splice(0); return queueEmptied(); }, back: () => queueListBack()?.id,
      items: () => watchItems, load: () => { watchBrowser = {}; }, ids: () => watchItems.map((e) => e.title).join('') };`)(state, prefs);
  return { api, state, prefs };
}

let w = world(new Map([[SAVED, "{\"index\":1,\"items\":[{\"url\":\"https://x/a\",\"title\":\"a\"}]}"]]));
assert.equal(w.api.lists().active, "main", "an existing saved queue is the first list");
assert.equal(w.prefs.has(LISTS), false, "and nothing is rewritten");

w = world();
w.api.open(["a", "b", "c", "d"]);
const gta = w.api.make("GTA");
assert.equal(w.api.ids(), "abcd", "a new list is empty and touches nothing");
assert.equal(w.api.move([w.api.items()[1], w.api.items()[3]], gta), true);
assert.equal(w.api.ids(), "ac");
assert.equal(w.api.move([w.api.items()[0]], gta), true, "the playing one can be moved too");
assert.equal(w.api.ids(), "c");
assert.equal(w.api.to(gta), true);
assert.equal(w.api.ids(), "bda");
w = world(w.prefs); w.api.open(["b", "d", "a"]);
assert.equal(w.api.to("main"), true, "survives a restart");
assert.equal(w.api.ids(), "c");
assert.equal(w.state.history.length, 0, "moving and switching fill no history");
const empty = w.api.make("Later");
assert.equal(w.api.to(empty), true, "an empty list can be chosen");
assert.equal(w.api.ids(), "");
assert.equal(w.api.saved(), "", "and the next video starts it");
assert.equal(w.api.lists().previous, "main");
assert.equal(w.api.to("main"), true);
w.state.fail = true;
assert.equal(w.api.to(gta), false);
assert.equal(w.api.lists().active, "main", "a failed switch changes nothing");
w.state.fail = false; w.state.elsewhere = true;
assert.equal(w.api.to(gta), false, "another window: no switching");
w.state.elsewhere = false;
w.api.to(gta);
assert.equal(w.api.remove(), true);
assert.equal(w.state.history[0].items.length, 3, "the removed list is in history");
assert.equal(w.api.lists().lists.length, 2);
w = world(new Map([[LISTS, "{broken"]]));
w.api.lists();
assert.equal(w.prefs.get(LISTS + ".unreadable"), "{broken");
// The reported dead end: delete the last video of list 2, then go to list 1.
w = world();
w.api.open(["a", "b"]);
const two = w.api.make("two");
w.api.move([w.api.items()[1]], two);
w.api.to(two);
w.api.drop();
assert.equal(w.api.saved(), "", "the removed video does not come back after a restart");
assert.equal(w.api.back(), "main", "and there is a way back even from the empty card");
assert.equal(w.api.to("main"), true);
assert.equal(w.api.ids(), "a");
assert.equal(w.api.lists().lists.find((l) => l.id === two).items.length, 0, "list 2 stays empty");
assert.match(source, /setFlag\(ui\.details, 'hidden', !watchItems\.length && !\(typeof queueListsNamed/, "the list button stays on screen");
assert.match(source, /if \(!watchItems\.length && typeof queueEmptied === 'function'\) queueEmptied\(\);/);
// Deleting a list while its video is loaded must load the next list's video too, not leave a bare poster.
w = world();
w.api.open(["a", "b"]);
const other = w.api.make("x");
w.api.move([w.api.items()[1]], other);
w.api.to(other);
w.state.played = 0; w.api.load();
assert.equal(w.api.remove(), true);
assert.equal(w.state.played, 1);
console.log("named lists: ok");
