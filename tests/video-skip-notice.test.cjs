"use strict";
/* VQ-1.7 — "N of M cannot be played" must name why, or it cannot be acted on.
 *
 * A note with a hundred lines is the owner's real case: a dozen are skipped and the only trace was a console line per
 * refusal. `summariseSkips` turns the reason codes (VQ-2.7) into ONE sentence with the reasons in it, and the console
 * lines stay where they are.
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

const summariseSkips = vm.runInNewContext(`(function(){
  ${file.slice(file.indexOf("const SKIP_WORDS = {"), file.indexOf("function summariseSkips("))}
  ${lift("summariseSkips")}
  return summariseSkips; })()`, {});

test("one sentence, with the count and the reasons", () => {
  const said = summariseSkips(["clip", "unsupported-host", "clip", "bad-id"], 12);
  assert.match(said, /^4 of 12 cannot be played: /, "four codes, one sentence");
  assert.match(said, /clip/, "the word for the reason is in it");
  assert.ok(said.length < 160, "short enough for a card: " + said);
});

test("the reasons are ordered by count, the most common first", () => {
  const said = summariseSkips(["bad-id", "clip", "clip", "clip", "unsupported-host"], 5);
  assert.ok(said.indexOf("clip") < said.indexOf("no video id"), said);
  assert.ok(said.indexOf("no video id") < said.indexOf("unsupported site"), said);
});

test("every reason code has a word a person can read, and an unknown code is not lost", () => {
  const words = {
    unreadable: /unreadable|not a link/i,
    "not-https": /https/i,
    "playlist-url": /playlist/i,
    "channel-page": /channel/i,
    "reserved-path": /Twitch page/i,
    "unsupported-host": /unsupported|not supported/i,
    clip: /clip/i,
    "bad-id": /no video id|not a video id/i,
  };
  for (const [code, pattern] of Object.entries(words)) {
    const said = summariseSkips([code], 2);
    assert.match(said, pattern, `${code}: ${said}`);
  }
  assert.match(summariseSkips(["something-new"], 2), /something-new/, "an unknown code is shown as itself");
});

test("nothing skipped says nothing at all", () => {
  assert.equal(summariseSkips([], 5), "");
  assert.equal(summariseSkips(null, 5), "");
});

test("it is one line: no newlines, so it fits the notice row", () => {
  const said = summariseSkips(["clip", "bad-id", "unreadable"], 4);
  assert.doesNotMatch(said, /\n/);
});

test("the console keeps every individual line — the summary is additional, not a replacement", () => {
  // `watchFailed` is called once per refusal, and the notice is built from the codes collected beside it. The first
  // version of `acceptQueueItems` counted the reasons and forgot to log them, which this test and
  // `video-playlist-in-big-video` both caught: the console had exactly one line, from a different failure.
  for (const [name, slice] of [["explainEntry's caller", file.slice(file.indexOf("function acceptQueueItems("),
    file.indexOf("function watchEntry(item) {"))], ["watchEntry", file.slice(file.indexOf("function watchEntry(item) {"),
      file.indexOf("function unloadWatch("))]]) {
    assert.match(slice, /watchFailed\(why\.reason, why\.detail\)/, "the per-item console line remains in " + name);
  }
});

console.log(`\nvideo-skip-notice (${passed} passed)`);
