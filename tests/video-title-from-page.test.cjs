"use strict";
/* The length check also names placeholder entries, from the page data it already reads. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const source = fs.readFileSync(path.join(__dirname, "..", "additional/video/ZentralVideoPreview.uc.js"), "utf8");
const cut = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
const title = new Function(cut("function queueReadPlayerResponse", "function queueDurationFromWatchPage") +
  cut("function queueTitleFromWatchPage", "// One opt-in request at a time") + "return queueTitleFromWatchPage;")();
const page = (details) => `<script>var ytInitialPlayerResponse = ${JSON.stringify({ videoDetails: details })};</script>`;
assert.equal(title(page({ videoId: "abcdefghijk", title: "Zażółć {gęślą}", isLive: true }), "abcdefghijk"), "Zażółć {gęślą}");
assert.equal(title(page({ videoId: "otherotherx", title: "no" }), "abcdefghijk"), "", "another video's name is refused");
assert.equal(title("<html>consent wall</html>", "abcdefghijk"), "");
const check = cut("async function queueCheckDurations", "function queueDurationTotals");
assert.match(check, /!queueIsPlaceholderTitle\(entry\.title\)\) continue;/, "a known length with no name is still fetched");
assert.match(check, /revision = listRevision;/, "renaming does not stop the run");
console.log("title from page: ok");
