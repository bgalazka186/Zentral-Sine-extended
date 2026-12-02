"use strict";
/* The one-line version of the compact-reveal probe (the one pasted into the Browser Console) runs the same tests as the
 * readable one. Regenerate it with: npx terser tools/console/measure-compact-reveal.js -m --ecma 2020 -o tools/console/measure-compact-reveal.min.js
 * (mangle only: terser's compress drops the IIFE's return message). */
const path = require("node:path");
const fs = require("node:fs");
const min = path.join(__dirname, "..", "tools/console/measure-compact-reveal.min.js");
const text = fs.readFileSync(min, "utf8");
if (text.trim().split("\n").length !== 1) throw new Error("the one-line probe must be one line");
if (/zentral-on/.test(text) === false) throw new Error("the one-line probe lost its default label");
process.env.PROBE_FILE = min;
require("./measure-compact-reveal-snippet.test.cjs");
