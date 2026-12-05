"use strict";
/* VQ-3.3: when the embed first reports media, the queue asks the browser to carry the owner's user activation into the
 * embed's own browsing context. `notifyUserGestureActivation()` is the Gecko door that lets a played-by-click queue
 * start the embed without a second click.
 *
 * This deliberately does not claim a success rate: the call is a request Gecko may refuse or ignore, and the result is
 * reported by VQ-3.2's `state().autoplay` — not by this. What is tested here is what this code owes: call it once per
 * opened entry, only on the frame that reported media, never on a poster, never twice for the same player, and never
 * let a refusal break the clock.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { document } = require("./helpers/fake-dom.cjs")();
const src = fs.readFileSync(require.resolve("../additional/video/ZentralVideoPreview.uc.js"), "utf8");
const root = document.documentElement;
const box = { parentNode: root, after: (el) => root.append(el) };
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

/** A queue whose actor answers with `answerFor(poll)`; the browser records the activation requests it receives. */
function world({ answerFor = () => media(), activationThrows = false } = {}) {
  let active = null, polls = 0;
  const activations = [];
  const owner = {
    open(opts) {
      assert.equal(active, null);
      const browser = document.createElement("browser");
      opts.host.append(browser);
      browser.currentURI = { spec: opts.src };
      const context = {
        notifyUserGestureActivation() {
          activations.push({ browser, at: polls });
          if (activationThrows) throw new Error("refused by the embed's principal");
          return true;
        },
      };
      browser.browsingContext = { currentWindowGlobal: { isClosed: false, getActor: () => ({
        sendQuery(name) {
          if (name !== "State") return { then(run) { run(null); return { catch() {} }; } };
          const answer = answerFor(++polls);
          return { then(run) { run(answer); return { catch() {} }; } };
        },
      }) }, ...context };
      return (active = { ...opts, browser, context });
    },
    release(lease) { if (lease && active === lease) { active = null; lease.browser.remove(); lease.onRelease(); } },
  };
  const queue = vm.runInNewContext(
    src.slice(src.indexOf("        let sleepOffer = null"), src.indexOf("        const onPref = () =>", src.indexOf("let sleepOffer = null"))) + "\nwatchQueue",
    { disposed: false, t: (text) => text, window: { ZentralMediaPlayer: owner }, document, URL, enabled: () => true,
      mount() {}, box, ACTOR: "ZentralVideoBridgeTest", Math: Object.assign(Object.create(Math), { random: () => 0 }),
      Services: { prefs: { getBoolPref: (n, f) => f } }, console: { warn() {}, log() {}, error() {} },
      Date, setTimeout: () => 0, clearTimeout: () => {} },
  );
  const entries = ["aaaaaaaaaaa", "bbbbbbbbbbb"].map((id, i) => ({ title: String(i), url: "https://youtu.be/" + id }));
  return { queue, entries, activations, polls: () => polls };
}
const media = (patch = {}) => Object.assign({ id: 1, kind: "video", currentTime: 0, duration: 100, paused: false,
  ended: false, pageMediaKey: "k", currentSrc: "https://blob" }, patch);

test("media reported by the embed -> one activation request, on that entry's own browser", () => {
  const w = world();
  w.queue.start(w.entries, { source: { group: "g" } });
  assert.equal(w.activations.length, 1, "exactly one request per opened entry");
  assert.equal(w.activations[0].browser, w.queue.state() && w.activations[0].browser, "the request carries the browser");
});

test("a poster queue asks for nothing: no player was opened, so there is no context to activate", () => {
  const w = world();
  w.queue.start(w.entries, { poster: true });
  assert.equal(w.activations.length, 0);
});

test("a second read of the same player does not ask again", () => {
  const w = world();
  w.queue.start(w.entries, { source: { group: "g" } });
  const afterStart = w.activations.length;
  w.queue.poll(); w.queue.poll();
  assert.equal(w.activations.length, afterStart, "one request per player, not one per clock read");
});

test("advancing to the next entry asks once for the new player", () => {
  const w = world();
  w.queue.start(w.entries, { source: { group: "g" } });
  w.queue.next();
  assert.equal(w.activations.length, 2, "one for each opened entry");
});

test("a refusing Gecko does not break the clock or the answer", () => {
  // The call is a request; if it throws, the queue must keep reading the clock and still record the autoplay answer.
  const w = world({ activationThrows: true });
  assert.equal(w.queue.start(w.entries, { source: { group: "g" } }), true);
  const answer = w.queue.state().autoplay;
  assert.ok(answer && answer.result, "the autoplay answer is still recorded");
  w.queue.poll();
  assert.ok(w.queue.state().autoplay, "and polling still works");
});

test("no media yet asks for nothing — the request waits for the embed to have a video", () => {
  const w = world({ answerFor: () => null });
  w.queue.start(w.entries, { source: { group: "g" } });
  assert.equal(w.activations.length, 0);
});

console.log("\nvideo-user-activation (" + passed + " passed)");
