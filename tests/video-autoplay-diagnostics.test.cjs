"use strict";
/* VQ-3.2: after a player opens, the queue says — within its first three clock reads — whether the embed is
 * `playing`, `paused-at-start` or `no-media`, and says it once per session when autoplay was blocked.
 *
 * Why a test: "autoplay is blocked" has been a guess in four owner reports. The three answers have different fixes
 * (`paused-at-start` is a click away; `no-media` is an unavailable video; `playing` needs nothing), so the queue must
 * record which one it is instead of letting the owner describe it.
 */
const assert = require("node:assert/strict");
// A thenable that answers on the spot and chains like a Promise (actorQuery filters the reply before the caller sees it).
const instant = (value) => ({ then(run) { const next = run(value); return next && typeof next.then === 'function' ? next : instant(next); }, catch() { return this; } });
const fs = require("node:fs");
const vm = require("node:vm");
const { document } = require("./helpers/fake-dom.cjs")();
const src = fs.readFileSync(require.resolve("../additional/video/ZentralVideoPreview.uc.js"), "utf8");
const root = document.documentElement;
const box = { parentNode: root, after: (el) => root.append(el) };
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

/** A queue whose actor answers with `answerFor(pollNumber)`. Polls are driven by hand so no timer is involved. */
function world(answerFor) {
  let active = null, polls = 0, warned = 0;
  const logs = [];
  const owner = {
    open(opts) {
      assert.equal(active, null);
      const browser = document.createElement("browser");
      opts.host.append(browser);
      browser.currentURI = { spec: opts.src };
      browser.browsingContext = { currentWindowGlobal: { isClosed: false, getActor: () => ({
        sendQuery(name) {
          if (name !== "State") return instant(null);
          const answer = answerFor(++polls);
          return instant(answer);
        },
      }) } };
      return (active = { ...opts, browser });
    },
    release(lease) { if (lease && active === lease) { active = null; lease.browser.remove(); lease.onRelease(); } },
  };
  const queue = vm.runInNewContext(
    src.slice(src.indexOf("        let sleepOffer = null"), src.indexOf("        const onPref = () =>", src.indexOf("let sleepOffer = null"))) + "\nwatchQueue",
    { disposed: false, t: (text) => text, window: { ZentralMediaPlayer: owner }, document, URL, enabled: () => true,
      mount() {}, box, ACTOR: "ZentralVideoBridgeTest", Math: Object.assign(Object.create(Math), { random: () => 0 }),
      Services: { prefs: { getBoolPref: (n, f) => f } },
      // Counted by MESSAGE, not by call: the lifted slice warns about two harness-only gaps (it has no `picture` and no
      // window event target), and those must not be mistaken for this feature's one line.
      console: { warn: (...args) => { const text = args.join(" "); if (/autoplay blocked/.test(text)) warned++; logs.push(text); },
        log() {}, error() {} },
      Date, setTimeout: () => 0, clearTimeout: () => {} },
  );
  const entries = ["aaaaaaaaaaa", "bbbbbbbbbbb"].map((id, i) => ({ title: String(i), url: "https://youtu.be/" + id }));
  return { queue, entries, polls: () => polls, warned: () => warned, logs };
}

const media = (patch = {}) => Object.assign({ id: 1, kind: "video", currentTime: 0, duration: 100, paused: false,
  ended: false, pageMediaKey: "k", currentSrc: "https://blob" }, patch);

test("a playing embed is recorded as playing, and nothing is warned about", () => {
  const w = world(() => media({ currentTime: 0.4 }));
  w.queue.start(w.entries, { source: { group: "g" } });
  // Cross-realm object: compare the shape, not identity (the repo's own note for vm-lifted code).
  assert.equal(JSON.stringify(w.queue.state().autoplay), JSON.stringify({ result: "playing", reads: 1 }));
  assert.equal(w.warned(), 0);
});

test("an embed that stays paused at 0 is paused-at-start, warned once per session, not a failure", () => {
  const w = world(() => media({ paused: true, currentTime: 0 }));
  w.queue.start(w.entries, { source: { group: "g" } });
  const first = w.queue.state().autoplay;
  assert.equal(first.reads, 1);
  assert.equal(first.result, "paused-at-start");
  assert.equal(w.warned(), 1, "one line per session");
  assert.match(w.logs.filter((line) => /autoplay blocked/.test(line))[0], /autoplay blocked/);
  // A second entry in the same session must not warn again; it records its own answer.
  w.queue.next();
  assert.equal(w.warned(), 1, "still one line");
});

test("no video element is never reported as an autoplay block", () => {
  const w = world(() => null);
  w.queue.start(w.entries, { source: { group: "g" } });
  w.queue.poll(); w.queue.poll();
  assert.equal(w.queue.state().autoplay.result, "no-media");
  // The three answers have three different fixes: only `paused-at-start` is an autoplay problem.
  assert.equal(w.warned(), 0);
});

test("no media in the first read is not an answer: `no-media` is only final after three reads", () => {
  // The embed's page is still loading a moment after the lease opens, so an empty first read is normal. Deciding
  // `no-media` on it would label every slow load as "unavailable".
  const w = world((n) => (n === 1 ? null : media({ paused: true, currentTime: 0 })));
  w.queue.start(w.entries, { source: { group: "g" } });
  w.queue.poll(); // AUD-09: the second read is a later tick, no longer an immediate duplicate.
  assert.equal(w.queue.state().autoplay.result, "paused-at-start", "read 2 had an element and it was paused");
  assert.equal(w.queue.state().autoplay.reads, 2);
});

test("a player that never produces an element is no-media, and it is only said at the third read", () => {
  // AUD-09: start reads once; the later two reads are separate ticks. The answer still arrives on read three,
  // never from the first, so a slow load is not prematurely marked unavailable.
  const w = world(() => null);
  w.queue.start(w.entries, { source: { group: "g" } });
  w.queue.poll(); w.queue.poll();
  assert.equal(JSON.stringify(w.queue.state().autoplay), JSON.stringify({ result: "no-media", reads: 3 }));
  assert.ok(w.polls() >= 3, "three reads were needed, and they happened: " + w.polls());
});

test("once decided, later reads never rewrite the answer for that entry", () => {
  let paused = true;
  const w = world(() => media({ paused, currentTime: 0 }));
  w.queue.start(w.entries, { source: { group: "g" } });
  assert.equal(w.queue.state().autoplay.result, "paused-at-start");
  paused = false;
  w.queue.poll(); w.queue.poll();
  assert.equal(w.queue.state().autoplay.result, "paused-at-start", "the entry's opening answer stands");
});

test("late media clears the current failure while preserving opening diagnostics", () => {
  const w = world((n) => n <= 3 ? null : media({ currentTime: 5, paused: false }));
  w.queue.start(w.entries, { source: { group: "g" } });
  w.queue.poll(); w.queue.poll();
  assert.equal(w.queue.state().entryState.kind, "failed:no-media", "three empty reads report no media");
  w.queue.poll();
  assert.equal(w.queue.state().autoplay.result, "no-media", "opening diagnostic stays historical");
  assert.equal(w.queue.state().entryState.kind, "ok", "late playing media clears stale failed state");
});

test("late paused media offers play instead of a stale no-media error", () => {
  const w = world((n) => n <= 3 ? null : media({ paused: true, currentTime: 0 }));
  w.queue.start(w.entries, { source: { group: "g" } });
  w.queue.poll(); w.queue.poll(); w.queue.poll();
  assert.equal(w.queue.state().autoplay.result, "no-media");
  assert.equal(w.queue.state().entryState.kind, "paused-at-start", "late paused media can be started by user");
});

test("a player started by click clears only the current paused-at-start notice", () => {
  let paused = true;
  const w = world(() => media({ paused, currentTime: paused ? 0 : 4 }));
  w.queue.start(w.entries, { source: { group: "g" } });
  assert.equal(w.queue.state().entryState.kind, "paused-at-start");
  paused = false; w.queue.poll();
  assert.equal(w.queue.state().autoplay.result, "paused-at-start", "opening diagnostic remains available");
  assert.equal(w.queue.state().entryState.kind, "ok", "playing clears stale paused-at-start notice");
});

test("public queue state exposes observed mute and level without changing playback", () => {
  const w = world(() => media({ muted: true, volume: 0.6, paused: false, currentTime: 2 }));
  w.queue.start(w.entries, { source: { group: "g" } });
  assert.equal(w.queue.state().muted, true, "observed player mute is visible to diagnostics");
  assert.equal(w.queue.state().volume, 0.6, "observed player volume is visible to diagnostics");
  w.queue.unload();
  assert.equal(w.queue.state().muted, null, "unloading forgets the previous player's audio state");
  assert.equal(w.queue.state().volume, null, "unloading forgets the previous player's level");
  const absent = world(() => null);
  absent.queue.start(absent.entries, { source: { group: "g" } });
  assert.equal(absent.queue.state().muted, null, "mute is unknown before an actor reports media");
  assert.equal(absent.queue.state().volume, null, "volume is unknown before an actor reports media");
  const ad = world(() => media({ muted: true, volume: 0, adShowing: true }));
  ad.queue.start(ad.entries, { source: { group: "g" } });
  assert.equal(ad.queue.state().muted, true, "ad early-return does not expose the default mute placeholder");
  assert.equal(ad.queue.state().volume, 0, "ad early-return reports its own observed level");
  const missing = world(() => media());
  missing.queue.start(missing.entries, { source: { group: "g" } });
  assert.equal(missing.queue.state().muted, null, "missing actor mute is not invented");
  assert.equal(missing.queue.state().volume, null, "missing actor volume is not invented");
});

test("a poster queue (nothing opened) has no autoplay answer at all", () => {
  const w = world(() => media());
  w.queue.start(w.entries, { poster: true });
  assert.equal(w.queue.state().autoplay, null);
});

console.log("\nvideo-autoplay-diagnostics (" + passed + " passed)");
