#!/usr/bin/env node
/* ONE SOURCE OF TRUTH FOR THE VIDEO BUILD AND HELPER ID (docs/archive/todo-2026-12-08/TODO_OPEN_ITEMS.md §10.1).
 *
 * The round-11 bug: `BUILD` was bumped in the parent, `EXPERIMENT_BUILD` stayed at the old value in
 * the actor and in the frame helper, and the parent refuses a helper whose build differs
 * ("helper-version: Stale helper"). No restart can reconcile two constants in two files, and the
 * owner restarted into the same line.
 *
 * The two values are recorded in exactly ONE place, `additional/video/build.json`, and this tool
 * writes them into the three source files:
 *
 *   additional/video/ZentralVideoPreview.uc.js        EXPERIMENT_HELPER_ID, BUILD
 *   additional/video/content/ZentralVideoActor.sys.mjs EXPERIMENT_HELPER_ID, EXPERIMENT_BUILD
 *   additional/video/content/ZentralVideoFrame.js      EXPERIMENT_HELPER_ID, EXPERIMENT_BUILD
 *
 * `BUILD` sits JUST OUTSIDE the parent's `BEGIN/END GENERATED EXPERIMENTAL HELPERS` block (the
 * block itself is hand-written; `tools/build-standalone.cjs` only swaps the loader name), so a
 * tool that trusted the markers would leave the parent behind -- the exact failure it exists to
 * prevent. It therefore edits declared constants by name and refuses when a name is not unique.
 *
 * Usage:
 *   node tools/sync-video-build.cjs --check      exit 1 and name every file that disagrees; writes nothing
 *   node tools/sync-video-build.cjs              make every file agree with the record, in place
 *   node tools/sync-video-build.cjs --set <build> [--helper <id>]
 *                                                change the record and every file in one step
 *   --root <dir>                                 operate on another checkout (used by the test)
 *
 * `tests/video-build-sync.test.cjs` drives every behaviour against throwaway copies (--root);
 * `tests/video-build-contract.test.cjs` stays the alarm that no writer is ever bypassed.
 */
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const PLACES = [
  { key: "parent", file: "additional/video/ZentralVideoPreview.uc.js", build: "BUILD" },
  { key: "actor", file: "additional/video/content/ZentralVideoActor.sys.mjs", build: "EXPERIMENT_BUILD" },
  { key: "frame", file: "additional/video/content/ZentralVideoFrame.js", build: "EXPERIMENT_BUILD" },
];
const HELPER = "EXPERIMENT_HELPER_ID";
// THE record. The tool never decides which of three disagreeing files is right: that would be a
// guess, and a drifted parent would then quietly rewrite both helpers to match itself -- the
// round-11 bug in the opposite direction.
const RECORD = "additional/video/build.json";
const BUILD_FORMAT = /^video-preview-\d{4}-\d{2}-\d{2}-\d{2}-[a-z0-9-]+$/;
const HELPER_FORMAT = /^[0-9a-f]{16}$/;

function parseArgs(argv) {
  const args = { check: false, set: null, helper: null, root: path.resolve(__dirname, "..") };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--check") args.check = true;
    else if (arg === "--set") args.set = argv[++i];
    else if (arg === "--helper") args.helper = argv[++i];
    else if (arg === "--root") args.root = path.resolve(argv[++i]);
    else throw new Error("unknown argument: " + arg);
  }
  return args;
}

/** The value of `const NAME = "..."`, and a refusal when the name appears zero or many times. */
function readConstant(text, name, file) {
  const pattern = new RegExp('(const ' + name + ' = ")([^"]*)(";)', "g");
  const found = [...text.matchAll(pattern)];
  if (found.length !== 1)
    throw new Error(
      file + ': expected `const ' + name + ' = "..."` exactly once, found ' + found.length +
        (found.length > 1 ? " (ambiguous: which one is the build?)" : ""),
    );
  return found[0][2];
}

function writeConstant(text, name, value, file) {
  const pattern = new RegExp('(const ' + name + ' = ")([^"]*)(";)');
  if (!pattern.test(text))
    throw new Error(file + ": no `const " + name + "` to write");
  return text.replace(pattern, (_all, before, _old, after) => before + value + after);
}

function readRecord(root) {
  const file = path.join(root, RECORD);
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(RECORD + ": cannot read the single source of truth (" + error.message + ")");
  }
  if (!BUILD_FORMAT.test(String(data.build || "")))
    throw new Error(RECORD + ': "build" must look like video-preview-YYYY-MM-DD-HH-name');
  if (!HELPER_FORMAT.test(String(data.helperId || "")))
    throw new Error(RECORD + ': "helperId" must be 16 lowercase hex characters');
  return { build: data.build, helper: data.helperId, file };
}

function readTree(root) {
  return PLACES.map((place) => {
    const abs = path.join(root, place.file);
    const text = fs.readFileSync(abs, "utf8");
    return {
      ...place,
      abs,
      text,
      buildValue: readConstant(text, place.build, place.file),
      helperValue: readConstant(text, HELPER, place.file),
    };
  });
}

function report(rows, target) {
  const lines = [
    "build:  " + target.build,
    "helper: " + target.helper,
    "",
  ];
  for (const row of rows) {
    const drift = [];
    if (row.buildValue !== target.build) drift.push(row.build + " = " + row.buildValue);
    if (row.helperValue !== target.helper) drift.push(HELPER + " = " + row.helperValue);
    lines.push((drift.length ? "DRIFT  " : "ok     ") + row.file + (drift.length ? "  (" + drift.join(", ") + ")" : ""));
  }
  return lines.join("\n");
}

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exit(2);
  }

  let rows;
  let target;
  try {
    rows = readTree(args.root);
    const record = readRecord(args.root);
    target = { build: args.set ?? record.build, helper: args.helper ?? record.helper };
  } catch (error) {
    console.error(error.message);
    process.exit(2);
  }
  if (args.set !== null && !BUILD_FORMAT.test(String(args.set))) {
    console.error("--set needs a build string like video-preview-2026-12-02-26-window-and-twitch, got: " + args.set);
    process.exit(2);
  }
  if (args.helper !== null && !HELPER_FORMAT.test(String(args.helper))) {
    console.error("--helper needs 16 lowercase hex characters, got: " + args.helper);
    process.exit(2);
  }

  const inSync = rows.every((row) => row.buildValue === target.build && row.helperValue === target.helper);
  if (args.check) {
    console.log(report(rows, target));
    if (!inSync) {
      console.log("\nout of sync: run `node tools/sync-video-build.cjs` (this check wrote nothing)");
      process.exit(1);
    }
    console.log("\nin sync");
    return;
  }

  // `--set` / `--helper` change the RECORD first, so the next run -- and every other checkout,
  // once build.json is committed -- sees the same authority.
  const record = readRecord(args.root);
  if (args.set !== null || args.helper !== null) {
    const data = JSON.parse(fs.readFileSync(record.file, "utf8"));
    data.build = target.build;
    data.helperId = target.helper;
    fs.writeFileSync(record.file, JSON.stringify(data, null, 2) + "\n");
  }

  if (inSync) {
    console.log(report(rows, target));
    console.log("\nin sync; nothing written");
    return;
  }

  for (const row of rows) {
    let text = row.text;
    if (row.helperValue !== target.helper) text = writeConstant(text, HELPER, target.helper, row.file);
    if (row.buildValue !== target.build) text = writeConstant(text, row.build, target.build, row.file);
    if (text !== row.text) fs.writeFileSync(row.abs, text);
  }
  console.log(report(readTree(args.root), target));
  console.log("\nwrote the values from " + RECORD + " into " + rows.map((row) => row.file).join(", "));
}

main();
