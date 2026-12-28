"use strict";
/* N29: one Undo restores queue and lists. N30: lists round-trip as text; an import only adds. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const source = fs.readFileSync(path.join(__dirname, "..", "additional/video/ZentralVideoPreview.uc.js"), "utf8");
const cut = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
const code = cut("const QUEUE_LISTS_KEY", "function queueAskName") ;
const prefs = new Map();
const api = new Function("prefs", `
  let watchItems = [], watchIndex = 0, watchCard = {}, queueRememberSeen = '', queueUndo = null, queueRememberPending = false,
    listRevision = 0, queueIdleCache = null, queueFilterText = '', watchBrowser = null, playQueue = null;
  const QUEUE_REMEMBER_KEY = 'saved';
  const Services = { prefs: { getStringPref: (k, d) => prefs.get(k) ?? d, setStringPref: (k, v) => prefs.set(k, v) } };
  const t = (s) => s, notifyQueue = () => {}, watchControls = () => {}, setFlag = () => {}, setTimeout = () => 1, clearTimeout = () => {};
  const queueRememberOn = () => true, queueRememberElsewhere = () => false, queueRememberSignature = () => '';
  const queueSavedSnapshot = () => { try { return JSON.parse(prefs.get('saved')); } catch (_) { return null; } };
  const queueRememberSave = () => prefs.set('saved', JSON.stringify({ index: watchIndex, items: watchItems }));
  const queueHistoryAdd = () => {}, unloadWatch = () => {}, closeWatch = () => {}, queueDropRemoveOffer = () => {};
  const queueRemoveEntry = (i) => { queueUndoArm('x'); watchItems.splice(i, 1); };
  const watchQueue = { start(items, o) { watchItems = items; watchIndex = o.startIndex || 0; watchCard = {}; return true; } };
  ${code}
  return { open: (ids) => watchQueue.start(ids.map((id) => ({ url: 'https://x/' + id, title: id })), {}), ids: () => watchItems.map((e) => e.title).join(''),
    items: () => watchItems, make: queueListNew, move: queueListMove, del: queueListRemove, remove: queueRemoveEntry, undo: queueActionUndoRun,
    lists: queueListsState, text: queueListsText, parse: queueParseLists, load: queueImportLists };`)(prefs);

api.open(["a", "b", "c"]);
api.remove(1); assert.equal(api.ids(), "ac");
assert.equal(api.undo(), true); assert.equal(api.ids(), "abc", "removal undone");
assert.equal(api.undo(), false, "only once");
const gta = api.make("GTA");
api.move([api.items()[0], api.items()[2]], gta);
assert.equal(api.ids(), "b");
api.undo();
assert.equal(api.ids(), "abc");
assert.equal(api.lists().lists[1].items.length, 0, "the moved videos left the other list again");
api.move([api.items()[2]], gta);
api.del();
assert.equal(api.lists().lists.length, 1);
api.undo();
assert.equal(api.lists().lists.length, 2, "the deleted list is back");
assert.equal(api.lists().active, "main");
const text = api.text();
assert.match(text, /## Main\n- \[a\]\(https:\/\/x\/a\)/);
assert.deepEqual(api.parse(text).map((l) => [l.name, l.items.length]), [["Main", 2], ["GTA", 1]]);
assert.equal(api.load(text), 2);
assert.equal(api.lists().lists.length, 4, "import adds, never replaces");
assert.equal(api.lists().lists[2].name, "Main (2)");
assert.equal(api.load("nothing here"), 0);
assert.equal(api.load("see https://youtu.be/zzzzzzzzzzz", () => "pasted"), 1);
console.log("undo and lists text: ok");
