"use strict";
/* VQ-1.30 — a tab label is not a title.
 *
 * `playSiteGroup` and the handoff path put `tab.label` straight into the queue, so a queue row can read
 * "(3) Lo-fi beats - YouTube" — a notification counter and a site suffix are the browser's decorations, not the
 * video's name. One pure `cleanTabTitle(label)` strips them, and must not damage a real title that legitimately
 * starts with "(" or ends with "YouTube".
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

const cleanTabTitle = vm.runInNewContext(`(function(){
  ${/const TAB_TITLE_SUFFIX = .*;/.exec(file)[0]}
  ${lift("cleanTabTitle")}
  return cleanTabTitle; })()`, {});

test("a notification counter is decoration", () => {
  assert.equal(cleanTabTitle("(3) Lo-fi beats - YouTube"), "Lo-fi beats");
  assert.equal(cleanTabTitle("(12) Twitch"), "Twitch");
  assert.equal(cleanTabTitle("(1) A talk"), "A talk");
});

test("the site suffix is decoration, and both together are stripped once", () => {
  assert.equal(cleanTabTitle("A talk - YouTube"), "A talk");
  assert.equal(cleanTabTitle("Live - Twitch"), "Live");
  assert.equal(cleanTabTitle("(3) A talk - YouTube"), "A talk");
  assert.equal(cleanTabTitle("A talk - YouTube Music"), "A talk");
});

test("a title that legitimately starts with a bracket keeps it", () => {
  // "(2024) A year in review" is the video's name, not a counter: only 1-3 digits inside the brackets count.
  assert.equal(cleanTabTitle("(2024) A year in review"), "(2024) A year in review");
  assert.equal(cleanTabTitle("(live) A concert"), "(live) A concert");
});

test("a title that genuinely ends in 'YouTube' keeps it when it is not a suffix pattern", () => {
  assert.equal(cleanTabTitle("How YouTube works"), "How YouTube works");
  assert.equal(cleanTabTitle("YouTube"), "YouTube");
  // The suffix form is ' - YouTube'; a title that IS the word is not a suffix.
  assert.equal(cleanTabTitle("A talk about YouTube - YouTube"), "A talk about YouTube");
});

test("whitespace is collapsed and a blank label falls back", () => {
  assert.equal(cleanTabTitle("  A   talk  "), "A talk");
  assert.equal(cleanTabTitle(""), "Video");
  assert.equal(cleanTabTitle(null), "Video");
  assert.equal(cleanTabTitle("(3)"), "Video", "nothing left after the decoration is not a title");
});

test("the site group and the handoff both use it, not the raw label", () => {
  const uses = [...file.matchAll(/title:\s*cleanTabTitle\(tab\.label\)/g)].length;
  assert.ok(uses >= 2, "both entry points clean the label (found " + uses + ")");
  assert.doesNotMatch(file, /title:\s*tab\.label/, "no path keeps the raw label");
});

console.log(`\nvideo-tab-title (${passed} passed)`);
