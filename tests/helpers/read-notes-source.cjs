"use strict";
/* The Notes source, as the tests see it.
 * Today Notes is one file. When it is split into chunks (see docs/PLAN_NEXT_LANGUAGE_LAZY_NOTES_INDICATOR.md, section
 * 2), list the chunks in load order in additional/notes/chunks.json (an array of file names beside this source) and
 * every test keeps reading "the Notes source" as one string, so none of them has to change again. */
const fs = require("node:fs");
const path = require("node:path");

const NOTES_DIR = path.resolve(__dirname, "..", "..", "additional", "notes");
const MAIN = path.join(NOTES_DIR, "ZentralNotes.uc.js");

// `dir` exists only so the helper itself can be tested against a temporary folder.
function notesSourceFiles(dir = NOTES_DIR) {
  const main = path.join(dir, "ZentralNotes.uc.js");
  const manifest = path.join(dir, "chunks.json");
  if (!fs.existsSync(manifest)) return [main];
  const chunks = JSON.parse(fs.readFileSync(manifest, "utf8"));
  if (!Array.isArray(chunks) || !chunks.every((name) => typeof name === "string"))
    throw new Error("additional/notes/chunks.json must be an array of file names");
  return [main, ...chunks.map((name) => path.join(dir, name))];
}
function readNotesSource(dir = NOTES_DIR) {
  return notesSourceFiles(dir).map((file) => fs.readFileSync(file, "utf8")).join("\n");
}
module.exports = { readNotesSource, notesSourceFiles, NOTES_MAIN: MAIN };
