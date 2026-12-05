"use strict";
/* VQ-2.7 — "no supported player for this page" is not an answer.
 *
 * Every refusal in the queue is currently a silent `null` plus a line in the console, so a note with a hundred lines
 * cannot say which twelve were skipped or why, and VQ-1.7's one notice cannot count them. `explainEntry(item)` returns
 * one reason code, `watchEntry` is built on it, and the codes are the vocabulary every later notice uses:
 *
 *   unreadable          the string is not a URL
 *   not-https           a protocol, port or credentials other than plain https
 *   playlist-url        a YouTube playlist page (`/playlist?list=`), not a video
 *   channel-page        a YouTube channel/profile page (`/@name`, `/c/`, `/user/`, `/channel/`)
 *   reserved-path       a Twitch path that is Twitch's own page, not a streamer (`/directory`, `/videos`, …)
 *   unsupported-host    a host outside the allow-list
 *   clip                a clip (Twitch clips are VQ-2.6; not supported yet)
 *   bad-id              the right host and path, but no usable id (`videoseries`, ten characters, `/watch` with no `v`)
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

const keyFrom = file.indexOf("const MEDIA_KEY_YOUTUBE_MODES");
const keyTo = file.indexOf("function watchEntry(item) {");
const api = vm.runInNewContext(`(function(){ ${file.slice(keyFrom, keyTo)}
  ${lift("explainEntry")}
  return { explainEntry, canonicalMediaKey };
})()`, { URL });

const code = (item) => api.explainEntry(item)?.reason ?? null;

test("a playable video has no reason", () => {
  for (const url of ["https://youtu.be/aaaaaaaaaaa", "https://www.youtube.com/watch?v=aaaaaaaaaaa",
    "https://www.twitch.tv/somestreamer", "https://www.twitch.tv/videos/123456789"]) {
    assert.equal(code({ url }), null, url);
    assert.equal(api.explainEntry({ url }).ok, true, url);
  }
});

test("every refusal has its own code", () => {
  const table = [
    ["https://www.youtube.com/playlist?list=PLx", "playlist-url"],
    ["https://www.youtube.com/@someone", "channel-page"],
    ["https://www.youtube.com/c/someone", "channel-page"],
    ["https://www.youtube.com/user/someone", "channel-page"],
    ["https://www.youtube.com/channel/UCaaaaaaaaaaaaaaaaaaaaaa", "channel-page"],
    ["https://www.twitch.tv/directory", "reserved-path"],
    ["https://www.twitch.tv/videos", "reserved-path"],
    ["https://www.twitch.tv/settings", "reserved-path"],
    // VQ-2.6 made Twitch clips playable; YOUTUBE clips stay a reason, because there is no embed for them the queue
    // may build.
    ["https://www.youtube.com/clip/UgkxABC123", "clip"],
    ["https://vimeo.com/123456789", "unsupported-host"],
    ["http://youtu.be/aaaaaaaaaaa", "not-https"],
    ["https://youtu.be:8443/aaaaaaaaaaa", "not-https"],
    ["https://u:p@youtu.be/aaaaaaaaaaa", "not-https"],
    ["https://www.youtube.com/embed/videoseries", "bad-id"],
    ["https://www.youtube.com/embed/live_stream", "bad-id"],
    ["https://youtu.be/aaaaaaaaaa", "bad-id"],
    ["https://www.youtube.com/watch?list=PLx", "bad-id"],
    ["https://youtu.be/", "bad-id"],
    ["not a url", "unreadable"],
    ["", "unreadable"],
    [undefined, "unreadable"],
    [42, "unreadable"],
  ];
  const wrong = table.filter(([url, expected]) => code({ url }) !== expected)
    .map(([url, expected]) => `${JSON.stringify(url)} -> ${code({ url })}, wanted ${expected}`);
  assert.deepEqual(wrong, []);
});

test("a reason carries a short detail for the console, never the whole URL", () => {
  const why = api.explainEntry({ url: "https://www.youtube.com/playlist?list=PLsecret" });
  assert.equal(typeof why.detail, "string");
  assert.ok(why.detail.length <= 80, "the detail is short: " + why.detail);
  assert.equal(api.explainEntry({ url: "https://youtu.be/aaaaaaaaaaa" }).detail, "");
});

test("watchEntry is explainEntry plus the player URL, so the two cannot disagree", () => {
  const at = file.indexOf("function watchEntry(item) {");
  let depth = 0, body = "";
  for (let i = file.indexOf("{", file.indexOf(")", at)); i < file.length; i += 1) {
    if (file[i] === "{") depth += 1;
    else if (file[i] === "}") { depth -= 1; if (depth === 0) { body = file.slice(at, i + 1); break; } }
  }
  assert.match(body, /explainEntry\(/, "watchEntry asks explainEntry");
  // One source of truth for "is this playable": if watchEntry re-tested hosts itself, the reason and the refusal
  // could drift apart, and the notice would name a code for something that played.
  assert.doesNotMatch(body, /hostname === 'youtu\.be'|includes\(u\.hostname\)/, "it does not repeat the host tests");
});

test("every refusal code the card can produce is in the documented vocabulary", () => {
  const at = file.indexOf("const ENTRY_REASONS");
  assert.ok(at > 0, "the vocabulary is a declared constant, so a new code is a visible edit");
  const block = file.slice(at, file.indexOf("]", at));
  for (const word of ["unreadable", "not-https", "playlist-url", "channel-page", "reserved-path",
    "unsupported-host", "clip", "bad-id"]) assert.ok(block.includes(word), word + " is documented");
});

console.log(`\nvideo-entry-reasons (${passed} passed)`);
