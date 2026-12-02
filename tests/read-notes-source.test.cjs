"use strict";
/* The shared "Notes source" reader: one string today, main file + chunks (in manifest order) after the lazy-load split. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { readNotesSource, notesSourceFiles, NOTES_MAIN } = require("./helpers/read-notes-source.cjs");
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

test("without a manifest it is exactly the Notes file", () => {
  assert.deepEqual(notesSourceFiles(), [NOTES_MAIN]);
  assert.equal(readNotesSource(), fs.readFileSync(NOTES_MAIN, "utf8"));
});
test("with a manifest it is the main file plus the chunks, in manifest order", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "notes-src-"));
  try {
    fs.writeFileSync(path.join(dir, "ZentralNotes.uc.js"), "MAIN;");
    fs.writeFileSync(path.join(dir, "b.js"), "B;");
    fs.writeFileSync(path.join(dir, "a.js"), "A;");
    fs.writeFileSync(path.join(dir, "chunks.json"), JSON.stringify(["b.js", "a.js"]));
    assert.equal(readNotesSource(dir), "MAIN;\nB;\nA;");
    fs.writeFileSync(path.join(dir, "chunks.json"), "{}");
    assert.throws(() => readNotesSource(dir), /array of file names/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test("no test reads the Notes file directly any more (they would miss the chunks)", () => {
  const offenders = fs.readdirSync(__dirname).filter((f) => f.endsWith(".cjs")).filter((f) => {
    const s = fs.readFileSync(path.join(__dirname, f), "utf8");
    return /readFileSync\([^)]*ZentralNotes\.uc\.js["']\)/.test(s) && f !== "read-notes-source.test.cjs";
  });
  assert.deepEqual(offenders, [], "use readNotesSource(): " + offenders.join(", "));
});
console.log(`\n${passed} passed`);
