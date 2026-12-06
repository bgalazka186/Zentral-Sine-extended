'use strict';
/* VQ-1.28: "a pause near the end counts as finished. The actor's `finished()` returns true when the element is paused
 * within 0.75 s of the duration. A user pause, or a seek to the end followed by a pause, advances the queue and marks the
 * item watched. Ignore the 'paused near the end' rule when the queue itself toggled pause or seeked within the last 3 s
 * (track `lastUserActionAt`); keep the real `ended` flag untouched."
 *
 * WHERE THE RULE LIVES: `ZentralVideoBridgeChild.finished(media)` in content/ZentralVideoActor.sys.mjs. The card does not
 * compute it -- it reads the reply's `ended` field (ZentralVideoPreview.uc.js ~L6691, `if (media.ended === true &&
 * !watchEnded)`), so the actor is the one place to fix.
 *
 * THE DISTINCTION the row asks for cannot be read from the element: a pause at 0:59.6 of 1:00 and the provider's own
 * end-of-video pause at 0:59.9 are the same `paused` + `currentTime` + `duration`. What differs is who stopped it, and the
 * actor knows that -- every pause/seek it performs goes through its own `control()`. So the actor stamps the moment and
 * `finished()` declines to call a self-made pause "finished" for FINISHED_QUIET_MS. The real `ended` flag is not subject
 * to the quiet window: a video that truly ended is finished however it got there.
 *
 * The reader below lifts `finished()` out of the real source (the module cannot be imported here -- it needs Gecko
 * globals), so this asserts the shipped rule, not a copy of it.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const actorSrc = fs.readFileSync(path.join(root, "additional", "video", "content", "ZentralVideoActor.sys.mjs"), "utf8");
const previewSrc = fs.readFileSync(path.join(root, "additional", "video", "ZentralVideoPreview.uc.js"), "utf8");

function method(name) {
  const start = actorSrc.indexOf("  static " + name + "(media");
  const getterStart = actorSrc.indexOf("static get " + name);
  const from = start > 0 ? start : getterStart;
  assert.ok(from > 0, "the actor still has " + name);
  let depth = 0, began = false, end = -1;
  for (let i = from; i < actorSrc.length; i += 1) {
    if (actorSrc[i] === "{") { depth += 1; began = true; }
    else if (actorSrc[i] === "}") { depth -= 1; if (began && depth === 0) { end = i + 1; break; } }
  }
  return actorSrc.slice(from, end);
}

const now = { value: 1_000_000 };
// The rule as it is written, plus the module-level constant it reads. The constant must be module-level: a bare
// `FINISHED_QUIET_MS` inside a static method resolves against the class and then the global scope, and the class has no
// such member -- the first version of this fix threw `FINISHED_QUIET_MS is not defined` the moment the rule fired, and
// this test is what found it.
const quiet = Number(/const FINISHED_QUIET_MS = (\d+);/.exec(actorSrc)?.[1]);
assert.ok(quiet > 0, "the module has its quiet window as a constant");
const finished = vm.runInNewContext(
  "const FINISHED_QUIET_MS = " + quiet + ";\n" +
    method("finished").replace("static finished", "function finished") + "\nfinished",
  { Date: { now: () => now.value }, Number, Math },
);

function video(over = {}) {
  return { ended: false, paused: true, duration: 60, currentTime: 59.6, ...over };
}
function test(name, fn) { fn(); console.log("ok -", name); }

test("VQ-1.28: a pause at the very end, not made by the actor, is still finished", () => {
  // The provider's own end-of-video pause: the actor never touched the element, so it has no stamp. This must keep
  // working -- it is the reason the paused-near-the-end rule exists at all.
  assert.equal(finished(video(), 0), true, "no stamp means no quiet window");
});

test("VQ-1.28: the actor's own pause 0.4 s ago is not a finished video", () => {
  assert.equal(finished(video(), now.value - 400), false, "the owner stopped at the credits");
});

test("VQ-1.28: a seek to the end, then a pause, is not a finished video", () => {
  // Same state, same window -- the only thing that changed is that this actor did it.
  assert.equal(finished(video({ currentTime: 59.99 }), now.value - 1200), false);
});

test("VQ-1.28: after three seconds the quiet window is over and the rule applies again", () => {
  assert.equal(finished(video(), now.value - 3000), true, "3 s later, a pause near the end counts again");
  assert.equal(finished(video(), now.value - 2999), false, "one millisecond earlier it does not");
});

test("VQ-1.28: the real `ended` flag is untouched by the quiet window", () => {
  assert.equal(finished(video({ ended: true }), now.value - 100), true, "a video that truly ended is finished");
  assert.equal(finished(video({ ended: true, currentTime: 0 }), now.value - 1), true, "even after the actor paused it");
});

test("VQ-1.28: a pause nowhere near the end is never finished", () => {
  assert.equal(finished(video({ currentTime: 30 }), 0), false);
  assert.equal(finished(video({ paused: false, currentTime: 59.9 }), 0), false, "a playing video is not finished");
  assert.equal(finished(video({ duration: 0 }), 0), false);
  assert.equal(finished(video({ duration: Infinity, currentTime: Infinity }), 0), false, "a live stream has no end");
  assert.equal(finished(null, 0), false);
});

test("VQ-1.28: the actor stamps the verbs that can leave a video paused at the end", () => {
  // The quiet window is only worth having if the stamp is actually taken. Both the live path and the standalone bundle
  // read the same source, so this is checked on the source: `control()` must stamp before it acts.
  const control = actorSrc.slice(actorSrc.indexOf("  control({ id, action"), actorSrc.indexOf("  // The player's bar reads through us"));
  const setAt = control.indexOf("this.selfActions.set(media, Date.now())");
  assert.ok(setAt > 0, "control() records when it paused or seeked");
  const switchAt = control.indexOf("switch (action)");
  assert.ok(setAt < switchAt, "and records it before the action runs, not after");
  // The guard reads from the start of its own condition, not from the assignment: the verbs are named BEFORE the set,
  // which is where the first version of this assertion pointed (and it failed for exactly that reason).
  const guardAt = control.lastIndexOf("if (action ===", setAt);
  assert.ok(guardAt > 0 && guardAt < setAt, "the verbs are tested in the same guard as the stamp");
  for (const verb of ["toggle", "seek", "seekRelative", "seekFraction"]) {
    assert.match(control.slice(guardAt, switchAt), new RegExp('action === "' + verb + '"'),
      "a " + verb + " is stamped");
  }
});

test("VQ-1.28: the state reply passes the stamp to finished()", () => {
  assert.match(actorSrc, /ended:\s*ZentralVideoBridgeChild\.finished\(media,\s*this\.selfActions\.get\(media\)\s*\|\|\s*0\)/,
    "the reply is not the bare flag any more");
  // And the card still reads only the reply: the fix did not move the rule into the sidebar.
  assert.match(previewSrc, /if \(media\.ended === true && !watchEnded\)/,
    "the card keeps trusting the actor's answer");
});
