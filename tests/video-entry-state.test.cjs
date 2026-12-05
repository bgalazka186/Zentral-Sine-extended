"use strict";
/* VQ-5.1: the entry's state is one word from one place, and it has THREE answers.
 *
 * The false report this fixes is in the owner's own words: "Player did not start" appeared for a video that was merely
 * paused at 0 waiting for a click (autoplay blocked) — a video the owner can start by pressing ▶. In the source the
 * notice came from two independent counters (`watchPollCount > 3` for "no element", `> 6` for "element but no clock"),
 * so the same sentence meant two different failures, and "paused at the start" was indistinguishable from "this video
 * will never play here".
 *
 * The rule now: `entryState()` answers `ok`, `failed:<reason>` or `live`, and every part of the card that has to explain
 * itself reads it instead of counting polls. `no-media` (unavailable, region, age, embedding refused) is a failure and
 * offers Retry / open the site; `paused-at-start` is NOT a failure — it shows ▶ and one sentence; a live stream has no
 * duration and is its own state.
 *
 * Asserted here: the mapping in both directions, that a live item is `live` rather than `ok` with a zero duration, that
 * the notice/Retry decision follows the state and not a counter, and that a failure still says why in words.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const file = fs.readFileSync(path.join(ROOT, "additional/video/ZentralVideoPreview.uc.js"), "utf8");

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

function slice(from, to) {
  const a = file.indexOf(from);
  assert.ok(a > 0, "found " + from);
  const b = file.indexOf(to, a);
  assert.ok(b > a, to + " follows " + from);
  return file.slice(a, b);
}

function world({ autoplay = null, duration = 120, hasBrowser = true, media = null, live = null, openedAgo = 0 } = {}) {
  const now = Date.now();
  const scope = {
    watchBrowser: hasBrowser ? { id: "b" } : null,
    watchLease: hasBrowser ? { browser: { id: "b" } } : null,
    watchOpenedAt: openedAgo ? now - openedAgo * 1000 : 0,
    // The pref answers with the test's minute limit for the ONE key the block reads; 0 is the shipped default.
    Services: { prefs: { getIntPref: (key, fallback) => (String(key).endsWith('live_max_minutes') ? (live == null ? fallback : live) : fallback) } },
    Date: { now: () => now },
    watchAutoplay: autoplay,
    watchState: { time: 0, duration, paused: true, muted: false, quality: "", videoId: "", title: "" },
    watchMedia: media,
    t: (s) => s,
    console,
  };
  // From the block's first function to the next unrelated one: the block's own header comment says "VQ-5.1/VQ-5.3"
  // higher up in the file (a variable comment), so anchoring on the marker text found the wrong place.
  const block = slice("        function queueLiveLimitSeconds() {", "        function syncBigAvailability() {");
  const api = vm.runInNewContext(block + "\n({ entryState, entryStateNotice, entryStateFailed, entryStatePlaysOnPress })", scope);
  return { api };
}

test("VQ-5.1: a queue without a player is a poster, not a state", () => {
  const { api } = world({ hasBrowser: false });
  const state = api.entryState();
  assert.equal(state.kind, "poster");
  assert.equal(api.entryStateFailed(state), false);
});

test("VQ-5.1: playing is ok, including a video that is paused mid-way by its own owner", () => {
  const playing = world({ autoplay: { result: "playing", reads: 1 } }).api.entryState();
  assert.equal(playing.kind, "ok");
  const parked = world({ autoplay: null, duration: 120 }).api.entryState();
  assert.equal(parked.kind, "ok", "a queue whose re-read has not decided yet is not a failure");
});

test("VQ-5.1: paused-at-start is not a failure and says what to do", () => {
  const { api } = world({ autoplay: { result: "paused-at-start", reads: 1 } });
  const state = api.entryState();
  assert.equal(state.kind, "paused-at-start");
  assert.equal(api.entryStateFailed(state), false, "autoplay blocked is not 'did not start'");
  assert.equal(api.entryStatePlaysOnPress(state), true, "and ▶ must be offered");
  assert.equal(api.entryStateNotice(state), "Press play to start this video");
});

test("VQ-5.1: no media is a failure with a reason, and it offers the ways out", () => {
  const { api } = world({ autoplay: { result: "no-media", reads: 3 } });
  const state = api.entryState();
  assert.equal(state.kind, "failed:no-media");
  assert.equal(api.entryStateFailed(state), true);
  assert.equal(api.entryStatePlaysOnPress(state), false, "pressing play cannot fix a video that is not there");
  assert.equal(api.entryStateNotice(state), "This video cannot play here");
});

test("VQ-5.1: a live item is live, and only becomes failed:live-expired when its limit passed", () => {
  const live = world({ autoplay: { result: "playing", reads: 1 }, duration: Infinity, live: 0 }).api.entryState();
  assert.equal(live.kind, "live", "no finite duration is live, not 'ok at 0 s'");
  // The limit is minutes (0 = forever), measured from when the entry opened: a stream that never started cannot be
  // called "late" against a clock it does not have.
  const expired = world({ autoplay: { result: "playing", reads: 1 }, duration: Infinity, live: 1, openedAgo: 120 }).api.entryState();
  assert.equal(expired.kind, "failed:live-expired");
  assert.equal(world({ autoplay: { result: "playing", reads: 1 }, duration: Infinity, live: 1, openedAgo: 30 }).api.entryState().kind,
    "live", "inside the limit it is still live");
  assert.equal(world({ autoplay: { result: "playing", reads: 1 }, duration: Infinity, live: 0, openedAgo: 99999 }).api.entryState().kind,
    "live", "0 means wait forever");
});

test("VQ-5.1: the notice and Retry come from the state, not from a poll counter", () => {
  // The old code decided on `watchPollCount > 3` / `> 6`, so the same sentence meant two different failures and the
  // decision moved with how often this player happened to be read.
  const controls = slice("        function watchControls(", "        function setCleanPicture(");
  assert.doesNotMatch(controls, /watchPollCount\s*>\s*[0-9]/, "no poll-count threshold decides what the card says");
  assert.match(controls, /entryState\(\)/, "the card reads the state function");
  assert.match(controls, /retry/, "and still offers Retry for a failure");
  // The old decision was a REGEX over the sentence ("unavailable|did not start"), i.e. the card guessing from its own
  // prose. It must come from the state, or the sentence and the buttons can disagree again.
  assert.doesNotMatch(controls, /unavailable\|did not start/, "the failure is not re-derived by matching the notice text");
});

test("VQ-5.1: state() exposes the same word, so a paste can report it without guessing", () => {
  assert.match(file, /entryState: entryState\(\)/,
    "the public state carries the entry state, not a re-derivation of it");
});

(async () => {
  let passed = 0;
  for (const [name, fn] of tests) { await fn(); passed += 1; console.log("ok -", name); }
  console.log("\nvideo-entry-state (" + passed + " passed)");
})().catch((error) => { console.error(error); process.exit(1); });
