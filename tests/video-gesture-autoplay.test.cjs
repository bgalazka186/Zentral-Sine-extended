"use strict";
/* VQ-3.1: a queue started by the owner's gesture plays; a queue that was not asked for shows a poster.
 *
 * Why this needs a test: `start()` is reached from six places, and the rule "who asked decides" is invisible in the
 * code that calls it. The failure this locks out is the one the owner described — pressing "Play embeds in Video" and
 * seeing a poster, so the button looks like it did nothing until a second click.
 *
 * The queue is lifted from the real file (the same brace-slice as tests/video-watch-queue.test.cjs) and driven against
 * a fake single-player owner, so the assertion is about the lease, not about a string.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { document } = require("./helpers/fake-dom.cjs")();
// The Notes file is read through the shared reader, so this test keeps working when Notes is split into chunks.
const { readNotesSource } = require("./helpers/read-notes-source.cjs");
const src = fs.readFileSync(require.resolve("../additional/video/ZentralVideoPreview.uc.js"), "utf8");
const root = document.documentElement;
const box = { parentNode: root, after: (el) => root.append(el) };
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

function world({ gameMode = false, items = null } = {}) {
  let active = null, starts = 0;
  const owner = {
    open(opts) {
      assert.equal(active, null, "one player at a time");
      starts++;
      const browser = document.createElement("browser");
      opts.host.append(browser);
      browser.currentURI = { spec: opts.src };
      // The clock, as the real actor answers it: `State` and `List` carry the media, `Control` looks at the action
      // (a fake that answered every action the same way is how `{type:'toggle'}` once passed a whole suite).
      browser.browsingContext = { currentWindowGlobal: { isClosed: false, getActor: () => ({
        sendQuery(name, data = {}) {
          const media = { id: 1, kind: "video", currentTime: 0, duration: 100, paused: false, ended: false };
          const answer = name === "State" ? media : name === "List" ? [media]
            : name === "Control" ? { currentTime: data.action === "seek" ? data.value : 0, paused: data.action === "toggle" }
              : null;
          return { then(run) { run(answer); return { catch() {} }; } };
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
      Services: { prefs: { getBoolPref: (name, fallback) => (name === "zen.workspace.zentral.boost.game_mode" ? gameMode : fallback) } } },
  );
  const ids = items || ["aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc"];
  const entries = ids.map((id, i) => ({ title: String(i), url: "https://youtu.be/" + id }));
  return { queue, entries, get starts() { return starts; }, get active() { return active; } };
}

test("the owner's gesture starts playing: a site group, a note row, a tab, a pasted address", () => {
  for (const source of [{ group: "Watch later" }, { noteTitle: "Music" }, { tab: "Some video" }]) {
    const w = world();
    assert.equal(w.queue.start(w.entries, { source }), true);
    assert.equal(w.starts, 1, JSON.stringify(source) + " must open the player, not a poster");
    assert.match(w.active.src, /aaaaaaaaaaa/, "it starts at the first entry");
    w.queue.close();
  }
});

test("a poster is still a poster: an explicit {poster:true}, a restore, Game Mode, and no options at all", () => {
  for (const [label, options] of [["{poster:true}", { poster: true }], ["a restore", { restored: true }], ["nothing", undefined]]) {
    const w = world();
    assert.equal(w.queue.start(w.entries, options), true);
    assert.equal(w.starts, 0, label + " must show the poster and load no player");
    assert.equal(w.queue.state().poster, true);
    w.queue.close();
  }
  const game = world({ gameMode: true });
  assert.equal(game.queue.start(game.entries, { source: { group: "Watch later" } }), true);
  assert.equal(game.starts, 0, "Game Mode wants a poster even from a gesture");
  game.queue.close();
});

test("{poster:true} beats a gesture in the same call — the explicit answer wins", () => {
  const w = world();
  w.queue.start(w.entries, { source: { group: "g" }, poster: true });
  assert.equal(w.starts, 0);
  w.queue.close();
});

test("the console's {autoplay:true} path is unchanged, so tools and the live check still work", () => {
  const w = world();
  w.queue.start(w.entries, { autoplay: true });
  assert.equal(w.starts, 1);
  w.queue.close();
});

test("every gesture entry point passes a source marker, and the rule reads only those markers", () => {
  // A caller that forgets the marker silently regresses this: the button would go back to showing a poster. These are
  // the four call sites, checked by what they pass rather than by a comment.
  const notes = readNotesSource();
  // VQ-6.14: the same descriptor also carries the note's id, so "Update note" can write back to the right note. The
  // marker this test is about is `source` itself; the id rides inside it rather than beside it.
  // VQ-1.24 gave the descriptor two more fields (the note's refused lines and the addresses it did offer), so the
  // literal one-line form is gone; what this guards is that `source` is still passed at the note menu, as a gesture.
  assert.match(notes, /const gesture = \{\s*source: \{ noteTitle: n\.title \|\| "", noteId: n\.id \}/);
  assert.ok(!/queue\.start\(queued, \{ autoplay: true \}\)/.test(notes), "Notes no longer relies on autoplay");
  assert.match(src, /watchQueue\.start\(result\.items, \{ source: \{ tab: String\(tab\?\.label \|\| "tab"\) \} \}\)/);
  assert.match(src, /watchQueue\.start\(result\.items, \{ source: \{ tab: "address" \} \}\)/);
  assert.match(src, /watchQueue\.start\(items, \{ source: \{ group: label \|\| '' \} \}\)/);
  // And the rule itself is one function, not scattered conditions.
  assert.match(src, /function startWantsPlayback\(opts\)/);
  assert.match(src, /const GESTURE_SOURCES = \['group', 'noteTitle', 'tab'\];/);
});

console.log("\nvideo-gesture-autoplay (" + passed + " passed)");
