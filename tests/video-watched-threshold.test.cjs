"use strict";
/* N22: watched at the chosen share; Remove watched keeps the playing entry and one Undo restores the order. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const source = fs.readFileSync(path.join(__dirname, "..", "additional/video/ZentralVideoPreview.uc.js"), "utf8");
const cut = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
const code = cut("function queueMarkByProgress", "function queueRemovePending") + cut("function queueUndoRemove", "// VQ-6.2: BULK MARKS");

let percent = 80;
const items = ["a", "b", "c", "d"].map((id) => ({ id }));
const api = new Function("watchItems", "Services", `
  let watchIndex = 2, listRevision = 0, queueUndo = null, queueRemoveOffer = null, playQueue = null;
  const queueDropRemoveOffer = () => { queueRemoveOffer = null; }, queueDropShuffleUndo = () => {};
  const watchControls = () => {}, notifyQueue = () => {}, t = (s) => s, setTimeout = undefined, queueEntryTitle = () => '';
  ${code}
  return { mark: queueMarkByProgress, remove: queueRemoveWatched, undo: queueUndoRemove, playing: () => watchItems[watchIndex].id };`)(
  items, { prefs: { getIntPref: () => percent } });
const order = () => items.map((e) => e.id).join("");
const at = (currentTime, more = {}) => ({ currentTime, duration: 100, ...more });

assert.equal(api.mark(items[0], at(79), false), false);
assert.equal(api.mark(items[0], at(80), false), true, "80 % by default");
percent = 95;
assert.equal(api.mark(items[1], at(90), false), false, "the setting is used");
for (const bad of [at(99, { adShowing: true }), at(99, { live: true }), at(99, { duration: NaN })]) assert.equal(api.mark(items[1], bad, false), false);
assert.equal(api.mark(items[1], at(99), true), false, "a diverged player says nothing about this entry");
assert.equal(api.mark({ watchedByHand: true }, at(99), false), false, "an unmarked entry stays unmarked");

items[2].watched = true; items[3].watched = true;
assert.equal(api.remove(), 2, "a and d; c is in the player");
assert.equal(order(), "bc");
assert.equal(api.playing(), "c");
api.undo();
assert.equal(order(), "abcd");
assert.equal(api.playing(), "c");
console.log("watched threshold: ok");
