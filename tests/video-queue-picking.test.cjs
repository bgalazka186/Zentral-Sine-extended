"use strict";
/* Picking and dragging queue rows, and the Loop toggle. The real functions, run against fake rows (not a real layout). */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "..", "additional/video/ZentralVideoPreview.uc.js"), "utf8");
const cut = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
const code = cut("function queueDropIndex", "function queueJump") + cut("function queueMoveMany", "function queueMove(delta)");

function control() {
  const on = {}, attrs = {};
  return { textContent: "", getAttribute: (k) => attrs[k] ?? null, removeAttribute: (k) => { delete attrs[k]; }, addEventListener: (t, f) => { on[t] = f; }, setAttribute: (k, v) => { attrs[k] = v; }, attrs,
    fire: (type, event = {}) => on[type]?.({ button: 0, preventDefault() {}, stopPropagation() {}, ...event }) };
}

function world() {
  const items = ["a", "b", "c", "d", "e"].map((id) => ({ id }));
  const ui = { removeRows: control(), loopToggle: control(), selectToggle: control(), pickCount: control() };
  const api = new Function("items", `
    let watchItems = items, watchIndex = 1, watchRepeat = 'off', listRevision = 0, queueOrderTouched = false,
      queueUndo = null, queueView = null, playQueue = null;
    const watchControls = () => {}, queueDropShuffleUndo = () => {};
    // The REAL flag writers: a stand-in here once hid that no data- attribute was ever set.
    ${cut("function setIfChanged", "function watchControls(")}
    const queueVisibleIndices = () => watchItems.map((_, i) => i);
    ${code}
    return { mount: mountQueuePicking, order: () => watchItems.map((e) => e.id).join(''),
      playing: () => watchItems[watchIndex].id, repeat: () => watchRepeat, advance: () => watchItems.push(watchItems.shift()) };`)(items);
  // One row per position, 10 px high; a row's index is its current position.
  const lines = items.map((_, i) => {
    const attrs = {};
    return { attrs, dataset: { zvpIndex: String(i) }, closest: (s) => (s === "button" ? null : lines[i]),
      getAttribute: (k) => attrs[k] ?? null, setAttribute: (k, v) => { attrs[k] = v; }, removeAttribute: (k) => { delete attrs[k]; } };
  });
  const rowAt = (_, y) => { const i = Math.floor(y / 10); return lines[i] ? { line: lines[i], index: i, rect: { top: i * 10, height: 10 } } : null; };
  const played = [];
  const picking = api.mount(ui, { rowAt, rows: () => lines, play: (i) => played.push(i) });
  const down = (i, mods = {}) => ui.removeRows.fire("pointerdown", { target: lines[i], clientY: i * 10 + 5, ...mods });
  const move = (y) => ui.removeRows.fire("pointermove", { clientY: y });
  const up = () => ui.removeRows.fire("pointerup");
  const drag = (from, y, mods) => { down(from, mods); move(y); up(); };
  const click = (i, mods) => { down(i, mods); up(); };
  const selection = () => picking.selection().map((e) => e.id).join("");
  const dblclick = (i, mods) => ui.removeRows.fire("dblclick", { target: {}, clientY: i * 10 + 5, ...mods });
  return { api, ui, lines, down, move, up, drag, click, selection, dblclick, played };
}

let w = world();
w.down(0); w.move(38);
assert.equal(w.lines[3].attrs["data-zvp-drop-after"], "true", "the line shows below the row");
w.move(31);
assert.equal(w.lines[3].attrs["data-zvp-drop-before"], "true", "or above it");
w.up();
assert.equal(w.api.order(), "bcade");
assert.equal(w.api.playing(), "b", "the playing video keeps playing");

w = world();
w.click(1); w.click(3, { shiftKey: true });
assert.equal(w.selection(), "bcd", "shift selects the range");
assert.equal(w.lines[2].attrs["data-zvp-selected"], "true", "and the rows carry the attribute the stylesheet reads");
w.click(2, { ctrlKey: true });
assert.equal(w.selection(), "bd", "ctrl removes one");
w.drag(1, 48);
assert.equal(w.api.order(), "acebd", "the selection moves together, in order");
assert.equal(w.api.playing(), "b");

w = world();
w.drag(1, 35, { shiftKey: true });
assert.equal(w.selection(), "bcd", "a shift sweep selects what it passes");
assert.equal(w.api.order(), "abcde", "and moves nothing");

w = world();
w.ui.selectToggle.fire("click");
w.drag(2, 45);
assert.equal(w.selection(), "cde", "select mode: a plain sweep selects");
w.drag(3, 2);
assert.equal(w.api.order(), "cdeab");
assert.equal(w.ui.selectToggle.attrs["aria-pressed"], "false", "select mode is one-shot");
assert.equal(w.selection(), "");

w = world();
w.ui.selectToggle.fire("click");
w.click(0); w.click(2); w.click(0);
assert.equal(w.selection(), "c", "select mode: a second click deselects only that row");

w = world();
w.down(0); w.move(45);
w.api.advance();
w.ui.removeRows.fire("keydown", { key: "Escape" });
assert.equal(w.api.order(), "bcdea", "Escape abandons the drag");

w = world();
w.click(3); w.click(3); w.dblclick(3);
assert.deepEqual(w.played, [3], "double-click plays that row, although the capturing list is the target");
w.dblclick(2, { shiftKey: true });
w.ui.selectToggle.fire("click"); w.dblclick(2);
assert.deepEqual(w.played, [3], "not while selecting");
console.log("queue picking: ok");
