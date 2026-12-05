"use strict";
/* VQ-1.8 + VQ-1.9 + VQ-1.10 — one resume position per video, and honest boundaries.
 *
 * 1.8: `positions` was keyed by the whole `src`, which contains `controls=0|1` and `disablekb=1`. Watching in the clean
 *      picture and then switching to the provider UI (⚙) asked for a DIFFERENT key, so the video started at 0. The key
 *      must be the video's identity (VQ-2.1: `yt:<id>`, `tw:v:<id>`, `tw:c:<channel>`), not the player surface.
 * 1.9: `checkpoint(lease, 0)` deleted the saved position. Right after reopening with `start=300` the first clock reads
 *      can report 0 before the seek lands; closing in that window lost the resume point. A 0 read within 5 s of an open
 *      that requested a start must be ignored.
 * 1.10: a video stopped in its last 10 s (or past 95 %) is finished, not resumable. Storing it means the next open
 *      starts a few seconds before the end, ends at once and auto-advances.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "loader/ZentralMediaPlayer.js"), "utf8");
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

/** The loader in a sandbox, with a controllable clock — the same shape `managed-player.test.cjs` uses. */
function boot(now = 0) {
  const created = [];
  const clock = { now };
  const sandbox = {
    console, URL, Math, Number, Object, Map, Set, String, Array, JSON, Error, Promise, RegExp, Date,
    Cc: { "@mozilla.org/referrer-info;1": { createInstance: () => ({ init() {} }) } },
    Ci: { nsIReferrerInfo: { ORIGIN: 0 } },
    document: {
      createXULElement: () => {
        const attr = {};
        const b = {
          attr, isConnected: true, parentNode: null, style: {},
          setAttribute: (k, v) => { attr[k] = v; }, getAttribute: (k) => attr[k], removeAttribute: (k) => { delete attr[k]; },
          addEventListener() {}, removeEventListener() {}, remove() { this.isConnected = false; },
          loadURI: (uri) => created.push(String(uri.spec ?? uri)),
        };
        return b;
      },
    },
    window: { addEventListener() {} },
  };
  sandbox.window.ZentralMediaPlayer = null;
  // The loader's own `Date.now()` is the fake clock; nothing else in it reads time.
  sandbox.Date = Object.assign(Object.create(Date), { now: () => clock.now });
  vm.runInNewContext(source, sandbox);
  const owner = sandbox.window.ZentralMediaPlayer;
  const host = { isConnected: true, append() {}, appendChild() {} };
  const services = {
    scriptSecurityManager: { createNullPrincipal: () => ({}) },
    io: { newURI: (s) => ({ spec: s }) },
  };
  const open = (src, startSeconds) => owner.open({ host, owner: "queue", title: "t", src, onRelease() {}, startSeconds }, services);
  return { owner, open, created, clock };
}

const CLEAN = "https://www.youtube-nocookie.com/embed/aaaaaaaaaaa?autoplay=1&controls=0&disablekb=1";
const PROVIDER = "https://www.youtube-nocookie.com/embed/aaaaaaaaaaa?autoplay=1&controls=1&disablekb=1";

test("1.8: the resume point survives switching the player surface", () => {
  const { owner, open, created } = boot();
  const lease = open(CLEAN);
  assert.equal(owner.checkpoint(lease, 300, false), true, "300 s is stored");
  const again = open(PROVIDER);
  assert.match(created.at(-1), /start=300/, "the provider-UI URL resumes at 300, not 0: " + created.at(-1));
  assert.ok(again);
});

test("1.8: two different videos keep two different positions", () => {
  const { owner, open, created } = boot();
  const a = open("https://www.youtube-nocookie.com/embed/aaaaaaaaaaa?autoplay=1&controls=0");
  owner.checkpoint(a, 120, false);
  const b = open("https://www.youtube-nocookie.com/embed/bbbbbbbbbbb?autoplay=1&controls=0");
  assert.doesNotMatch(created.at(-1), /start=/, "a different video does not inherit the last one's time");
  owner.checkpoint(b, 40, false);
  open("https://www.youtube-nocookie.com/embed/aaaaaaaaaaa?autoplay=1&controls=1");
  assert.match(created.at(-1), /start=120/);
});

test("1.8: a Twitch VOD resumes too, and a live channel still keeps nothing", () => {
  const { owner, open, created } = boot();
  const vod = open("https://player.twitch.tv/?video=v123456789&parent=player.twitch.tv&autoplay=true");
  owner.checkpoint(vod, 500, false);
  open("https://player.twitch.tv/?video=v123456789&parent=player.twitch.tv&autoplay=true&controls=1".replace("&controls=1", ""));
  assert.match(created.at(-1), /time=0h8m20s/, "a VOD resumes with Twitch's own time grammar: " + created.at(-1));
  const live = open("https://player.twitch.tv/?channel=somestreamer&parent=player.twitch.tv&autoplay=true");
  assert.equal(owner.checkpoint(live, 30, false), false, "a live channel keeps no position");
});

test("1.9: a 0 reading right after a resumed open does not erase the point", () => {
  const { owner, open, clock } = boot();
  const first = open(CLEAN);
  owner.checkpoint(first, 300, false);
  clock.now = 1000;
  const resumed = open(CLEAN);
  clock.now = 1000 + 1200; // the clock has not caught up with the seek yet
  owner.checkpoint(resumed, 0, false);
  open(CLEAN);
  // `created` is read from the last open; assert through behaviour instead of the same array twice.
  assert.equal(owner.resumeSeconds?.(CLEAN), 300, "the saved position is still 300");
  clock.now = 1000 + 6000; // the 5 s window has passed
  owner.checkpoint(resumed, 0, false);
  assert.equal(owner.resumeSeconds?.(CLEAN), 300, "a 0 read after the window still means 'unknown', not 'at the beginning'");
});

test("1.9: a genuine 0 after the window is honoured as the beginning", () => {
  const { owner, open, clock } = boot();
  const lease = open(CLEAN, 300);
  clock.now += 20000;
  owner.checkpoint(lease, 0, false);
  assert.equal(owner.resumeSeconds?.(CLEAN) ?? 0, 0, "the owner watched from the start, so the point is gone");
});

test("1.10: the last seconds and the last 5 % are 'finished', not 'resume here'", () => {
  const { owner, open } = boot();
  const cases = [
    [600, 591, "last 10 s"],
    [600, 601, "past the end"],
    [600, 570, "95 % exactly"],
    [600, 480, "80 % is not the end"],
    [600, 590, "10 s exactly"],
    [600, 589, "11 s before the end is still resumable"],
  ];
  for (const [duration, seconds, why] of cases) {
    const lease = open(CLEAN);
    const stored = owner.checkpoint(lease, seconds, false, duration);
    const resume = owner.resumeSeconds?.(CLEAN) ?? 0;
    const nearEnd = seconds >= duration - 10 || seconds >= duration * 0.95;
    assert.equal(resume > 0, !nearEnd, why + ": stored " + resume + " s from " + seconds);
  }
  // An unknown duration is not a reason to throw the point away.
  const lease = open(CLEAN);
  owner.checkpoint(lease, 591, false, 0);
  assert.ok((owner.resumeSeconds?.(CLEAN) ?? 0) > 0, "no duration: the position is kept as before");
});

test("a saved point beats a link's t=, and t= is used when nothing is stored", () => {
  // VQ-2.3: where the owner stopped matters more than the author's "start here".
  const { owner, open, created } = boot();
  open("https://www.youtube-nocookie.com/embed/aaaaaaaaaaa?autoplay=1&controls=0", 30);
  assert.match(created.at(-1), /start=30/, "nothing stored: the link's time is used");
  const lease = open("https://www.youtube-nocookie.com/embed/aaaaaaaaaaa?autoplay=1&controls=0");
  owner.checkpoint(lease, 300, false, 600);
  open("https://www.youtube-nocookie.com/embed/aaaaaaaaaaa?autoplay=1&controls=0", 30);
  assert.match(created.at(-1), /start=300/, "stored: the owner's own place wins over the link: " + created.at(-1));
});

console.log(`\nmedia-resume-contract (${passed} passed)`);
