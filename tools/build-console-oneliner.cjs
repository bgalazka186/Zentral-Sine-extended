#!/usr/bin/env node
"use strict";
/* Turn a readable console tool into ONE line, for pasting.
 *
 * Why this exists: the readable tools are 200+ lines. A Browser Console has to accept a multi-line paste, and if it does
 * not (or if the paste is clipped, or a blank line ends it early), the failure looks like "the tool does nothing" — the
 * owner cannot tell a broken tool from a paste that never ran. One line cannot be clipped, cannot contain a blank line,
 * and cannot be re-indented by the console.
 *
 * It does NOT change behaviour: the source is parsed and re-emitted by terser with `compress: false`, so comments and
 * formatting go, statements do not. The one-line output is loaded as a SCRIPT here, which is exactly what a console
 * paste is, so a parse error fails this command instead of the owner's console.
 *
 * Usage: node tools/build-console-oneliner.cjs tools/console/fullscreen-cost.js
 *        node tools/build-console-oneliner.cjs --check        (regenerate every *.min.js and compare)
 */
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const dir = path.join(__dirname, "console");
const SUFFIX = ".min.js";

/** `terser` options: mangle (names), never compress (statements).
 *
 *  Why compression is off, after it was on: a tool's *value* is often its echo — `measure-compact-reveal.js` ends with
 *  `return "Measuring for " + SECONDS + " s (label: " + LABEL + ")…"`, which is the console's reply to the paste. To a
 *  minifier that IIFE result is an unused value, so `compress` deleted the statement: the one-line build still parses,
 *  still runs, and silently stops telling the owner what to do. `compress: false` re-emits statements, so a build can
 *  only lose comments and formatting — never behaviour. */
const TERSER_OPTIONS = {
  compress: false,
  mangle: true,
  format: { comments: false, semicolons: true, max_line_len: 0 },
};

async function minify(file) {
  let terser;
  try { terser = require("terser"); }
  catch (_) {
    throw new Error("terser is not installed. It is a build-time tool, not a runtime dependency:\n" +
      "  npm install --no-save terser@5");
  }
  const source = fs.readFileSync(file, "utf8");
  const out = await terser.minify(source, TERSER_OPTIONS);
  if (out.error) throw out.error;
  const oneLine = out.code.trim();
  if (oneLine.includes("\n")) throw new Error("terser did not produce a single line for " + file);
  // A console paste is a script. If it does not parse here it will not run there.
  new vm.Script(oneLine, { filename: path.basename(file) + SUFFIX });
  return oneLine + "\n";
}

(async () => {
  const check = process.argv.includes("--check");
  const targets = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
  const files = targets.length ? targets
    : fs.readdirSync(dir).filter((name) => name.endsWith(".js") && !name.endsWith(SUFFIX) && !name.startsWith("_"))
      .map((name) => path.join(dir, name)).filter((full) => fs.existsSync(full + "" ) && name_allows(full));
  function name_allows(full) { return fs.existsSync(full.replace(/\.js$/, SUFFIX)); }
  const problems = [];
  for (const file of files) {
    const out = file.replace(/\.js$/, SUFFIX);
    const built = await minify(file);
    // A named target is created; a sweep only refreshes what is already there (a tool nobody built a one-liner for is
    // not a stale one-liner).
    const existed = fs.existsSync(out);
    if (!existed && !targets.length) continue;
    if (!existed || fs.readFileSync(out, "utf8") !== built) {
      if (check) problems.push(path.basename(out) + " is stale (run without --check)");
      else {
        fs.writeFileSync(out, built);
        console.log("[console oneliner] wrote " + path.relative(process.cwd(), out) +
          " (" + built.trim().length + " bytes, 1 line)");
      }
    }
  }
  if (problems.length) { for (const p of problems) console.error("[console oneliner] " + p); process.exit(1); }
  console.log(`[console oneliner] ${check ? "all one-line builds are current" : "done"}`);
})().catch((error) => { console.error("[console oneliner] " + error.message); process.exit(1); });
