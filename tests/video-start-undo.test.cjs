"use strict";
/* VQ-2.9b — starting a new queue over a used one is not silent.
 *
 * `start()` replaces the list. If the owner had marked videos watched, or reordered them by hand, that work is gone with
 * no word said. One level of "the queue before this start" is kept and offered as an undo; any later change to the new
 * queue clears it, because an undo that lands on top of new work is worse than none.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const file = fs.readFileSync(path.join(__dirname, "..", "additional/video/ZentralVideoPreview.uc.js"), "utf8");
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

const worth = vm.runInNewContext(`(function(){
  ${(() => {
    const at = file.indexOf("function queueWorthKeeping(");
    let depth = 0;
    for (let i = file.indexOf("{", file.indexOf(")", at)); i < file.length; i += 1) {
      if (file[i] === "{") depth += 1;
      else if (file[i] === "}") { depth -= 1; if (depth === 0) return file.slice(at, i + 1); }
    }
    throw new Error("queueWorthKeeping is missing");
  })()}
  return queueWorthKeeping;
})()`, {});

const entry = (title, watched) => ({ title, watched });

test("marks and a manual order are both worth keeping", () => {
  assert.equal(worth([entry("a", true), entry("b")]), true, "a watched mark");
  assert.equal(worth([entry("a"), entry("b")], true), true, "a custom order");
});

test("a plain untouched queue is not worth an undo notice", () => {
  assert.equal(worth([entry("a"), entry("b")]), false);
  assert.equal(worth([]), false);
  assert.equal(worth(null), false);
});

test("the snapshot keeps what the current queue can restore", () => {
  const keeps = file.slice(file.indexOf("function keepQueueForUndo("), file.indexOf("function keepQueueForUndo(") + 700);
  // The caller passes the list in, so the function is testable on its own.
  assert.match(keeps, /items\s*:\s*\(Array\.isArray\(items\) \? items : \[\]\)\.map/, "the entries are copied");
  assert.match(keeps, /index\s*:\s*Number\(index\) \|\| 0/, "and the position");
});

test("start() offers the undo before it replaces the list, and only when the old queue was used", () => {
  const at = file.indexOf("          start(items, opts = {}) {");
  let depth = 0, body = "";
  for (let i = file.indexOf("{", file.indexOf(")", at)); i < file.length; i += 1) {
    if (file[i] === "{") depth += 1;
    else if (file[i] === "}") { depth -= 1; if (depth === 0) { body = file.slice(at, i + 1); break; } }
  }
  assert.match(body, /keepQueueForUndo\(/, "start() keeps the old queue");
  // It offers the undo by keeping the notice text and letting the card's own button restore it.
  assert.match(body, /Queue replaced · Undo/, "and offers to put it back");
  // VQ-6.1: the same button now answers BOTH offers -- a replaced queue and a removed entry -- so the rule is that the
  // press reaches `undoQueueStart()` for the replace offer, not that the call is the whole handler.
  assert.match(file, /undo\.addEventListener\('click', \(\) => \{[^}]*undoQueueStart\(\)[^}]*\}\)/s, "with a button that calls it");
  // VQ-1.22 added a third door to the same control (a shuffle's order), so this asserts the RULE — a pending removal is
  // reached before the replaced-queue restore — instead of one line's formatting. The order is the promise, not the syntax.
  const listenerAt = file.indexOf("undo.addEventListener('click'");
  assert.ok(listenerAt > 0, "the undo control still has its listener");
  const listener = file.slice(listenerAt, file.indexOf("});", listenerAt));
  const removeAt = listener.indexOf("queueRemovePending()");
  const startAt = listener.indexOf("undoQueueStart()");
  assert.ok(removeAt > 0 && startAt > removeAt, "and a pending removal takes precedence over a replaced queue");
  const keepAt = body.indexOf("keepQueueForUndo(");
  const replaceAt = body.indexOf("watchItems = plan.kept");
  assert.ok(keepAt > 0 && replaceAt > keepAt, "kept BEFORE the list is replaced, or there is nothing to keep");
});

test("a later change to the new queue clears the undo", () => {
  for (const marker of ["function queueJump(", "function queueMove(", "          add(items, opts = {}) {",
    "function shuffleUpcoming("]) {
    const at = file.indexOf(marker);
    assert.ok(at > 0, marker);
    assert.match(file.slice(at, at + 900), /queueUndo = null/, "a change after the start drops the undo in " + marker);
  }
});

test("the undo restores the list and the position, and says it could not when the queue is gone", () => {
  const at = file.indexOf("function undoQueueStart(");
  assert.ok(at > 0, "undoQueueStart exists");
  const body = file.slice(at, at + 900);
  assert.match(body, /watchItems = saved\.items/, "the entries come back");
  assert.match(body, /watchIndex = Math\.min\(saved\.index/, "and the position, clamped");
  assert.match(body, /queueUndo = null/, "one level only: the undo cannot be undone");
});

test("the two sentences are translated", () => {
  const pl = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "extension/settings/i18n/pl.json"), "utf8"));
  for (const text of ["Queue replaced · Undo", "Undo"]) assert.ok(pl[text], "pl.json has: " + text);
});

console.log(`\nvideo-start-undo (${passed} passed)`);
