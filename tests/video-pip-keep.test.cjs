"use strict";
/* The next video loads into the same page only while Picture-in-Picture is open, and the old video's end cannot skip it.
 * Fake player and actor: the PiP window itself is a live check. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const source = fs.readFileSync(path.join(__dirname, "..", "additional/video/ZentralVideoPreview.uc.js"), "utf8");
const cut = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
const A = "aaaaaaaaaaa", B = "bbbbbbbbbbb";
const state = { pip: true, on: true, loaded: true, sent: [], reloads: 0, retargeted: null };
const api = new Function("state", `
  let watchItems = [{ src: '${A}' }, { src: '${B}', title: 'B' }], watchIndex = 0, watchState = { videoId: '${A}' }, listRevision = 0,
    watchEnded = false, watchFailedSkipFor, watchFailedSkipAt, queueAdvancePending = false, watchMedia = { pictureInPicture: true };
  const watchBrowser = { currentURI: { spec: '${A}' } }, watchLease = {};
  const Services = { prefs: { getBoolPref: () => state.on } };
  const window = { ZentralMediaPlayer: { current: watchLease, retarget: (_, src) => (state.retargeted = src, true), resumeSeconds: () => 30 } };
  const queueVideoId = (u) => u, queueMedia = () => ({ id: 1, pageMediaKey: 'k', currentSrc: 's' }), watchControls = () => {};
  const queueDropUnmuteGesture = () => {}, queueMarkStarted = () => {}, playWatch = () => state.reloads++, notifyQueue = () => {}, t = (s) => s;
  const actorQuery = (_, d) => { state.sent.push(d); return Promise.resolve({ videoLoaded: state.loaded }); };
  ${cut("let watchInPlace = null", "// The main row is already full")}
  return { advance: () => { queueAdvancePending = true; }, go: (i) => { watchMedia = { pictureInPicture: state.pip }; return queueSwitchInPlace(i); }, stale: (m) => queueSampleIsStale(m, watchBrowser) };`)(state);

(async () => {
  state.pip = false; assert.equal(api.go(1), false, "no PiP: the normal reload");
  state.pip = true; state.on = false; assert.equal(api.go(1), false, "switched off");
  state.on = true; assert.equal(api.go(1), true);
  assert.equal(state.retargeted, B, "positions now belong to the new video");
  assert.deepEqual(state.sent[0].value, { id: B, start: 30 });
  assert.equal(api.go(1), false, "reopening the same entry is a real reload, so changed player settings apply");
  api.advance(); assert.equal(api.go(1), true, "repeat-one still keeps the window");
  assert.equal(api.stale({ playingId: A, ended: true }), true, "the old video's end is ignored");
  assert.equal(api.stale({ playingId: B, naturalEnd: true }), true, "so is a left-over end flag");
  assert.equal(api.stale({ playingId: B }), false);
  assert.equal(api.stale({ playingId: B, ended: true }), false, "then its own end counts");
  for (let i = 0; i < 10; i++) api.stale({ playingId: A });
  assert.equal(state.reloads, 1, "a change that never happens falls back to a reload");
  console.log("pip keep: ok");
})().catch((error) => { console.error(error); process.exit(1); });
