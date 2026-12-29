"use strict";
/* E06: a stand-in for a function that does not exist lets a test pass while the product calls nothing (queuePointerAt).
 * Every function a test defines under the product's own naming (queue…, watch…, actor…, Zentral…) must be declared
 * somewhere in the product. Text-based: it does not prove the stand-in BEHAVES like the real one. */
const fs = require("node:fs");
const path = require("node:path");

const NAME = "((?:queue|watch|actor|zentral|Zentral)[A-Z]\\w*)";
const ARROW = "(?:async\\s+)?(?:function\\b|\\([^()]*\\)\\s*=>|\\w+\\s*=>)";
// How tests write a stand-in: a declaration, an assignment or property, or a method shorthand.
const STANDINS = [
  new RegExp(`\\bfunction\\s+${NAME}\\s*\\(`, "g"),
  new RegExp(`\\b${NAME}\\s*[=:]\\s*${ARROW}`, "g"),
  new RegExp(`[{,]\\s*${NAME}\\s*\\([^()]*\\)\\s*\\{`, "g"),
];

function productSource(root) {
  const parts = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(js|mjs)$/.test(entry.name) && !entry.name.includes(".standalone.")) parts.push(fs.readFileSync(full, "utf8"));
    }
  };
  for (const dir of ["additional", "extension", "loader", "zentral", "tools", "tests/console"]) walk(path.join(root, dir));
  return parts.join("\n");
}

function declaredIn(source, name) {
  return new RegExp(`function\\*?\\s+${name}\\b|\\b(?:const|let|var|class|get|set)\\s+${name}\\b|[.\\b]?\\b${name}\\s*[=:]\\s*[^=]|` +
    `^\\s*(?:async\\s+)?${name}\\s*\\([^)]*\\)\\s*\\{`, "m").test(source);
}

function standinNames(testSource) {
  const names = new Set();
  for (const pattern of STANDINS) for (const match of testSource.matchAll(pattern)) names.add(match[1]);
  return [...names];
}

module.exports = { productSource, declaredIn, standinNames };
