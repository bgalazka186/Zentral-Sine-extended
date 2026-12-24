"use strict";
/* Find in other notes must not re-fold unchanged notes on every keystroke, and must still see edits and diacritics. */
const assert = require("node:assert");
const { readNotesSource } = require("./helpers/read-notes-source.cjs");

const source = readNotesSource();
const piece = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
const code = piece("const FOLD_EXTRA", "// Next (dir 1)");
assert.ok(code.includes("foldedNote"), "the slice holds the search code");
const { searchOtherNotes } = new Function(
  "const FIND_MAX_SCAN = 400000, FIND_MAX_QUERY = 200;\n" + code + "\nreturn { searchOtherNotes };")();

const note = { id: "a", updated: 1, label: "Zażółć", text: "Gęślą JAŹŃ", get body() { return this.text; } };
assert.strictEqual(searchOtherNotes([note], "gesla jazn").count, 1, "diacritics and case are ignored");
assert.strictEqual(searchOtherNotes([note], "zazolc").count, 1, "labels too");

const started = process.hrtime.bigint();
const many = Array.from({ length: 500 }, (_, i) => ({ id: "n" + i, updated: i, body: "zwykły tekst ".repeat(400) }));
searchOtherNotes(many, "brak");
const first = Number(process.hrtime.bigint() - started);
const again = process.hrtime.bigint();
searchOtherNotes(many, "brak2");
assert.ok(Number(process.hrtime.bigint() - again) * 5 < first, "a second keystroke reuses the folded text");

note.text = "nowa treść";
assert.strictEqual(searchOtherNotes([note], "tresc").count, 1, "an edit is seen");
assert.strictEqual(searchOtherNotes([note], "jazn").count, 0);
console.log("notes find fold cache: ok");
