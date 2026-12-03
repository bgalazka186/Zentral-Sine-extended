"use strict";
/* Notes: every date surface reads the sheet's own clock.
 *
 * Found while chasing a red test: "Notes by date" opened its date field on `ymdOf(Date.now())` instead of the
 * sheet's clock (`env.now`). In a test that holds the clock still the dialog opened on the real today, so its
 * calendar showed a month the test never asked for; in a live window with a replay or a shifted clock the same
 * line would write a date note under the wrong day. `env.now` only helps if the code that answers "what day is
 * it" goes through it, so this file pins that: a local-time "now" that is not the sheet's clock fails here.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const FILE = path.join(ROOT, "additional/notes/ZentralNotes.uc.js");
const source = fs.readFileSync(FILE, "utf8");

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log("ok -", name);
};

// The sheet body starts at `createSheet`; the scan does not need its exact end, so it reads from that LINE to the end
// of the file. Everything after that point is inside the sheet or a helper it calls.
const LINES = source.split("\n");
const sheetStart = LINES.findIndex((line) => line.includes("function createSheet({ store, adapter, env, ensureStore }) {"));
assert.ok(sheetStart > 0, "the sheet is still called createSheet");

// A local-time "now": what time is it *here*? `new Date(ms)` is an instant and `Date.now()` alone is a timestamp
// (an mtime, a toast deadline), so each form is tested on its own instead of with one broad pattern.
const localNow = (line) => {
  // `new Date()` with nothing in the brackets. `new Date(x)`, `new Date(0)` and `new Date(ms)` are instants.
  if (/new\s+Date\(\s*\)/.test(line)) return "new Date()";
  // Today, as a date-note key or as the base of a date target.
  if (/ymdOf\(\s*Date\.now\(\)\s*\)/.test(line)) return "ymdOf(Date.now())";
  if (/dateTarget\(\s*["']today["']\s*,\s*Date\.now\(\)\s*\)/.test(line)) return 'dateTarget("today", Date.now())';
  return "";
};

test("the sheet states one clock, once", () => {
  const declarations = source.match(/const nowMs = \(\) =>/g) || [];
  assert.equal(declarations.length, 1, "a second `nowMs` shadowed the first one: two clocks in one sheet");
  // It must honour the injected clock, and it must exist before the sheet body uses it.
  const at = source.indexOf("const nowMs = () => (env && env.now ? env.now() : Date.now());");
  // The declaration is among the first few statements of the sheet, so no date surface can run before it exists.
  const declaredOn = source.slice(0, at).split("\n").length;
  assert.ok(declaredOn - (sheetStart + 1) < 30, `the clock is declared ${declaredOn - sheetStart} lines into the sheet`);
});

test("no date surface asks the machine what day it is", () => {
  const offenders = [];
  let scanned = 0;
  for (let index = sheetStart; index < LINES.length; index++) {
    const line = LINES[index];
    // Skip comments and the clock declaration itself.
    if (/^\s*(?:\/\/|\*)/.test(line)) continue;
    if (/const nowMs = \(\) =>/.test(line)) continue;
    scanned++;
    const form = localNow(line);
    if (form) offenders.push(`${index + 1}: ${form} — ${line.trim().slice(0, 100)}`);
  }
  // A scan that reads nothing passes for the wrong reason: the sheet is tens of thousands of lines.
  assert.ok(scanned > 10000, `the scan only looked at ${scanned} lines of the sheet`);
  assert.deepEqual(offenders, [], "these lines read the machine's clock instead of the sheet's:\n" + offenders.join("\n"));
});

test("the date dialog and today's quick capture go through it", () => {
  // The two that were wrong, named so the fix cannot be undone by a rewrite that looks equivalent.
  assert.match(source, /parseYmd\(initialDate\) \? initialDate : ymdOf\(nowMs\(\)\)/, "the date dialog reads the machine clock again");
  assert.match(source, /dateTarget\("today", nowMs\(\)\)/, "quick capture reads the machine clock again");
});

test("a date surface outside the sheet is given the clock, not made to reach for it", () => {
  // The backup archive's file name is written by `exportBackupZip`, which lives in the window host — a sibling
  // closure, where the sheet's clock does not exist. Reaching for `nowMs()` there is a ReferenceError the moment a
  // backup is saved, and the scan above cannot see it: its rule is about *local-time* reads, and `new Date(nowMs())`
  // is not one. The clock is passed in instead, by the env that assembles the host surface.
  assert.match(source, /async function exportBackupZip\(clock = Date\.now\)/, "the host's backup function no longer takes a clock");
  assert.match(source, /exportBackupZip: \(\) => exportBackupZip\(\(\) => \(env\.now \? env\.now\(\) : Date\.now\(\)\)\)/,
    "the sheet stopped handing its own clock to the backup file name");
  // And the name is dated by that clock, not by the machine's.
  assert.match(source, /const d = new Date\(clock\(\)\)/);
});

test("a clock the sheet cannot read falls back instead of throwing", () => {
  // `env` is optional (a sheet can be built without one), and a bad host clock must not break a dialog.
  const declaration = source.match(/const nowMs = \(\) => [^;]+;/)[0];
  assert.match(declaration, /env && env\.now/, "an env-less sheet would throw on the first date surface");
  assert.match(declaration, /Date\.now\(\)/, "there is no fallback clock");
});

console.log(`\nnotes sheet clock (${passed} passed)`);
