"use strict";
/* N24: low quality while Game Mode is on, auto again afterwards. Fake player: that YouTube obeys is a live check. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", "additional/video", f), "utf8");
const cut = (s, from, to) => s.slice(s.indexOf(from), s.indexOf(to, s.indexOf(from)));

const setQuality = new Function(cut(read("content/ZentralVideoActor.sys.mjs"), "function queueSetQuality", "// Strict check") + "return queueSetQuality;")();
const calls = [];
const doc = (host, api = { setPlaybackQualityRange: (a, b) => calls.push([a, b]) }) => ({ location: { hostname: host }, getElementById: () => api });
assert.equal(setQuality(doc("www.youtube.com"), "tiny"), true);
assert.deepEqual(calls, [["tiny", "tiny"]]);
assert.equal(setQuality(doc("evil.example"), "tiny"), false);
assert.equal(setQuality(doc("www.youtube.com"), "hd2160; x"), false);
assert.equal(setQuality(doc("www.youtube.com", {}), "tiny"), false, "method gone: a plain false");

const state = { game: false, level: "tiny", works: true, src: "one", sent: [] };
const apply = new Function("state", `
  let watchBrowser = {}, watchState = { adShowing: false };
  const Services = { prefs: { getStringPref: () => state.level, getBoolPref: () => state.game } };
  const queueMedia = () => ({ id: 1, pageMediaKey: 'k', currentSrc: state.src });
  const actorQuery = (_, d) => { state.sent.push(d.value); return Promise.resolve({ qualityApplied: state.works }); };
  ${cut(read("ZentralVideoPreview.uc.js"), "let watchQuality = null", "function queueGlobal()")}
  return queueApplyGameQuality;`)(state);
const tick = async () => { apply(); await new Promise((r) => setImmediate(r)); };

(async () => {
  await tick();
  assert.deepEqual(state.sent, [], "no game, nothing sent");
  state.game = true; await tick(); await tick();
  assert.deepEqual(state.sent, ["tiny"], "once per video, not on every clock read");
  state.src = "two"; await tick();
  assert.deepEqual(state.sent, ["tiny", "tiny"], "the next video too");
  state.game = false; await tick(); await tick();
  assert.deepEqual(state.sent.slice(2), ["auto"]);
  state.game = true; state.works = false; state.sent.length = 0;
  for (let i = 0; i < 20; i++) await tick();
  assert.equal(state.sent.length, 5, "a player that refuses is left alone");
  state.level = "off"; state.works = true; state.sent.length = 0; await tick();
  assert.deepEqual(state.sent, ["auto"], "switching the setting off gives quality back");
  console.log("game quality: ok");
})().catch((error) => { console.error(error); process.exit(1); });
