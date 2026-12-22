"use strict";
/* Safety rule in work/owner-checks.md: polling and public source labels never
 * grant gesture activation. The trusted UI/session actor path is tested separately.
 * These fakes do not establish Gecko activation or audible playback. */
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
          if (name !== "State") return instant(null);
          const answer = answerFor(++polls);
          return instant(answer);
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

test("public source-labelled start cannot activate a browsing context", () => {
  const w = world();
  w.queue.start(w.entries, { source: { group: "g" } });
  assert.equal(w.activations.length, 0, "source label is not a trusted gesture");
  assert.equal(w.activations[0], undefined, "no browsing-context request was made");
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
  assert.equal(w.activations.length, afterStart, "polling never grants a browsing-context gesture");
});

test("public next cannot activate a new browsing context", () => {
  const w = world();
  w.queue.start(w.entries, { source: { group: "g" } });
  w.queue.next();
  assert.equal(w.activations.length, 0, "public next does not carry trusted authority");
});

test("a refusing Gecko does not break the clock or the answer", () => {
  // An exposed but refusing legacy method must not be invoked by polling.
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
