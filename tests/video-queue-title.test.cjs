"use strict";
/* VQ-1.14 — every saved queue is called "Watch queue", so ten of them look like one.
 *
 * A saved queue is a note, and the note's first line is its name in every list. The title has to come from where the
 * queue came from: the site group it was built from, the note it was read from, or — when there is nothing better —
 * the moment it was saved.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const file = fs.readFileSync(path.join(__dirname, "..", "additional/video/ZentralVideoPreview.uc.js"), "utf8");
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

function lift(name) {
  const at = file.indexOf(`function ${name}(`);
  assert.ok(at > 0, `${name} is in the card`);
  let parens = 0, from = file.indexOf("(", at);
  for (let i = from; i < file.length; i += 1) {
    if (file[i] === "(") parens += 1;
    else if (file[i] === ")") { parens -= 1; if (parens === 0) { from = i; break; } }
  }
  let depth = 0;
  for (let i = file.indexOf("{", from); i < file.length; i += 1) {
    if (file[i] === "{") depth += 1;
    else if (file[i] === "}") { depth -= 1; if (depth === 0) return file.slice(at, i + 1); }
  }
  throw new Error(`${name} has no closing brace`);
}

const queueNoteTitle = vm.runInNewContext(`(function(){ ${lift("queueNoteTitle")}\nreturn queueNoteTitle; })()`, { Date });

// 2026-12-05 14:30 local time
const AT = new Date(2026, 11, 5, 14, 30, 0).getTime();

test("a group gives the title", () => {
  assert.equal(queueNoteTitle({ group: "Coding", count: 4, at: AT }), "Coding");
});

test("the source note gives the title when there is no group", () => {
  assert.equal(queueNoteTitle({ noteTitle: "Evening talks", count: 3, at: AT }), "Evening talks");
});

test("a mix says both, group first, without doubling the word", () => {
  assert.equal(queueNoteTitle({ group: "Coding", noteTitle: "Evening talks", count: 7, at: AT }),
    "Coding — Evening talks");
});

test("nothing to name it after: the moment it was saved", () => {
  const title = queueNoteTitle({ count: 2, at: AT });
  assert.match(title, /^Watch queue \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/, title);
  assert.ok(title.includes("2026-12-05"), "a sortable date, so a list of them reads in order: " + title);
});

test("a title is trimmed, collapsed and capped, and never empty", () => {
  assert.equal(queueNoteTitle({ group: "  A   B  ", count: 1, at: AT }), "A B");
  assert.equal(queueNoteTitle({ group: "", noteTitle: "", count: 1, at: AT }).startsWith("Watch queue "), true);
  assert.equal(queueNoteTitle({ group: "x".repeat(400), count: 1, at: AT }).length, 120, "capped at the writer's 120");
});

test("the save path uses it, and no longer hard-codes one sentence", () => {
  const at = file.indexOf("function saveQueueToNote()");
  let depth = 0, body = "";
  for (let i = file.indexOf("{", file.indexOf(")", at)); i < file.length; i += 1) {
    if (file[i] === "{") depth += 1;
    else if (file[i] === "}") { depth -= 1; if (depth === 0) { body = file.slice(at, i + 1); break; } }
  }
  assert.match(body, /queueNoteTitle\(/, "the title is built, not typed");
  assert.doesNotMatch(body, /title: t\("Watch queue"\)/, "the constant title is gone");
});

test("the note is renamed by its first line only, never by its content", () => {
  const { readNotesSource } = require("./helpers/read-notes-source.cjs");
  const seam = {};
  const win = { __zentralNotesTestSeam: seam, ZentralRuntime: { register() {} } };
  win.window = win;
  vm.runInNewContext(readNotesSource(), {
    window: win, globalThis: { Services: {} }, ChromeUtils: {}, URL, Date, JSON, Math, Promise, RegExp,
    Number, Map, Set, String, Array, Object, console,
  });
  const body = ["Watch queue 2026-12-05 14:30", "", "*Friday, 5 December 2026*", "", "1. [a](https://youtu.be/aaaaaaaaaaa)"].join("\n");
  const renamed = seam.core.renameNoteTitle(body, "  Evening   talks  ");
  assert.equal(renamed.split("\n")[0], "Evening talks", "one line, collapsed");
  assert.equal(renamed.split("\n").slice(1).join("\n"), body.split("\n").slice(1).join("\n"), "the queue below is untouched");
  assert.equal(seam.core.renameNoteTitle(body, "  ").split("\n")[0], "Watch queue", "an empty name is not accepted");
});

test("the save handler offers the rename only for a saved queue, and only after writing", () => {
  const { readNotesSource } = require("./helpers/read-notes-source.cjs");
  const notes = readNotesSource();
  // Code only: the comments around this handler talk about the store's signature, and a test that reads prose
  // asserts about prose.
  const code = notes.replace(/\/\/.*$/gm, "");
  const at = code.indexOf('listen(window, "zentral-notes-save-playlist"');
  assert.ok(at > 0, "the save handler exists");
  let depth = 0, body = "";
  for (let i = code.indexOf("{", code.indexOf(")", at)); i < code.length; i += 1) {
    if (code[i] === "{") depth += 1;
    else if (code[i] === "}") { depth -= 1; if (depth === 0) { body = code.slice(at, i + 1); break; } }
  }
  assert.match(body, /detail\.allowRename === true/, "opt-in from the sender, not for every caller");
  assert.match(body, /renameNoteTitle\(live\.body, next\)/, "the rename uses the pure rewriter on the live body");
  assert.match(body, /store\.update\(created\.id, /, "the store takes a body");
  assert.doesNotMatch(body, /\.update\([^)]*=>/, "no callback form");
  assert.ok(body.indexOf("store.create") < body.indexOf("store.update"), "written first, renamed after");
});

console.log(`\nvideo-queue-title (${passed} passed)`);
