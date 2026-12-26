"use strict";
/* N25: chapters from a description; an idle repaint writes nothing. Fake DOM: the look is a live check. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const source = fs.readFileSync(path.join(__dirname, "..", "additional/video/ZentralVideoPreview.uc.js"), "utf8");
const cut = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
const prefs = new Map();
let writes = 0;
const node = () => new Proxy({ options: [], style: {}, append(o) { this.options.push(o); }, textContent: "", value: "" }, {
  set(t, k, v) { if (k !== "chapterSignature") writes++; t[k] = v; return true; } });
const make = () => new Function("Services", "state", `
  let watchState = state, watchIndex = 0;
  const watchItems = [{ url: 'yt:abc' }];
  const canonicalMediaKey = (u) => u, watchDiverged = () => false, queueRememberOn = () => true;
  const setFlag = (n, k, v) => { if (n[k] !== !!v) n[k] = !!v; }, clock = (s) => String(s), document = { createElement: () => ({}) };
  const queueReadPlayerResponse = (h) => JSON.parse(h);
  ${cut("function queueParseChapters", "// One opt-in request at a time")}
  return { parse: queueParseChapters, read: queueReadChapters, paint: queuePaintChapters, known: (id) => queueChapters().has(id) };`)(
  { prefs: { getStringPref: (k, d) => prefs.get(k) ?? d, setStringPref: (k, v) => prefs.set(k, v) } },
  { duration: 600, time: 0, live: false, adShowing: false });

const text = "Intro text\n0:00 Start\n1:30 - Middle part\n(1:02:03) Far end\n";
let api = make();
assert.deepEqual(api.parse(text), [[0, "Start"], [90, "Middle part"], [3723, "Far end"]]);
for (const none of ["", "1:00 a\n2:00 b\n3:00 c", "0:00 a\n1:00 b", "see 0:00 in the video"]) assert.deepEqual(api.parse(none), []);
api.read(JSON.stringify({ videoDetails: { videoId: "zzz", shortDescription: text } }), "abc");
assert.equal(api.known("abc"), false, "another video's page records nothing");
api.read(JSON.stringify({ videoDetails: { videoId: "abc", shortDescription: text } }), "abc");
api = make();
assert.equal(api.known("abc"), true, "survives a restart");
const ui = { chapterRow: node(), chapterList: node(), chapterMarks: { style: {} } };
api.paint(ui);
assert.equal(ui.chapterList.options.length, 2, "a chapter past the end is dropped");
writes = 0; api.paint(ui);
assert.equal(writes, 0, "idle repaint");
console.log("chapters: ok");
