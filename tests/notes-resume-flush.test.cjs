'use strict';
/* VQ-1.32: "unflushed position on release. The Notes embed reporter writes a position every 5 s, and a release (queue
 * start, close, navigation) drops the last interval. Flush one final read in `onRelease` through the same reporter, best
 * effort, no new timer."
 *
 * THE SIZE OF THE LOSS, from the code: `startResumeReporting` reports on every ANSWER whose second differs from the last
 * one, and arms the next read 5 s out. So the position IS current to within one interval -- what was missing is the
 * interval itself. Switch to another note 4 s after the last write and those 4 seconds are gone from the stored position;
 * close the window mid-video and up to 5 s are gone. Worse, the reporter's own first read waits one interval (the embed
 * has nothing to say yet), so a short watch can end with nothing stored at all.
 *
 * THE FIX is the row's: on release, ONE more read through the same `tick`, immediately, and no new timer. Best effort
 * means exactly that -- a player that has already gone says nothing and nothing is logged. The reporter's return value is
 * what the caller keeps (`resume.arm(stopReporting)` stores it), so the flush has to be reachable from the function the
 * caller already holds: it is a property on the stopper, which is also why it cannot be forgotten by a caller that only
 * ever calls it.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const { readNotesSource } = require("./helpers/read-notes-source.cjs");
const notes = readNotesSource();

/* The reporter, lifted with the one constant it closes over (the ladder), and given a fake clock and a fake lease. */
function world({ clock = 0, media = null, answerThrows = false } = {}) {
  const at = notes.indexOf("    const NOTES_CLOCK_BACKOFF");
  assert.ok(at > 0, "the reporter's ladder is in the Notes source");
  let depth = 0, end = -1;
  for (let i = notes.indexOf("{", notes.indexOf("    function startResumeReporting(")); i < notes.length; i += 1) {
    if (notes[i] === "{") depth += 1;
    else if (notes[i] === "}" && (depth -= 1) === 0) { end = i + 1; break; }
  }
  const source = notes.slice(at, end);
  const timers = [];
  // `clearTimeout` is a real part of the contract here: the flush must arm nothing, and a stopped reporter must cancel the
  // timer it already had. A counter that ignores cancellation would call a cancelled timer "armed" (it did, first run).
  let cancelled = 0;
  const reports = [];
  let reads = 0;
  const scope = {
    window: {
      setTimeout: (fn, ms) => { timers.push({ fn, ms, id: timers.length + 1 }); return timers.length; },
      clearTimeout: (id) => {
        cancelled += 1;
        const entry = timers.find((t) => t.id === id);
        if (entry) entry.fired = true;         // cancelled == will never run
      },
    },
    Number, Math, Array, Promise,
    notesClockDelay: (n) => [5000, 10000, 20000, 30000][Math.min(Number(n) || 0, 3)],
    readNotesPlayerClock: () => {
      reads += 1;
      if (answerThrows) throw new Error("no actor");
      if (media === null) return null;
      return Promise.resolve({ currentTime: media, ended: false });
    },
    resume: { report: (noteId, source2, seconds) => reports.push({ noteId, src: source2, seconds }) },
  };
  scope.__now = () => clock;
  const api = vm.runInNewContext(source + "\n({ startResumeReporting })", scope);
  return {
    api,
    timers,
    reports,
    scope,
    reads: () => reads,
    // The next armed read, fired as the fake clock would.
    fireNext(ms = 0) {
      const entry = timers.find((t) => !t.fired);
      if (!entry) return false;
      entry.fired = true;
      clock += ms || entry.ms;
      entry.fn();
      return true;
    },
    pending: () => timers.filter((t) => !t.fired).length,
  };
}
/* `resume.report` arrives inside a promise handler (`answer.then`), exactly as it does from the actor. So these tests are
 * async and drain the microtask queue before asserting -- the first version of the flush test asserted synchronously and
 * saw an empty report list from a flush that had worked. */
const settle = () => new Promise((resolve) => setImmediate(resolve));
async function test(name, fn) { await fn(); console.log("ok -", name); }

(async () => {
  await test("VQ-1.32: releasing flushes one last read through the same reporter", async () => {
    const w = world({ media: 42 });
    const stop = w.api.startResumeReporting(w.scope.resume, "note-1", "https://youtu.be/aaaaaaaaaaa", { id: "b" });
    assert.equal(w.reports.length, 0, "nothing is written before the first interval");
    // Release BEFORE the first read ever ran: that is the short watch, and it used to store nothing at all.
    const flushed = stop.flush();
    assert.equal(flushed, true, "the flush reports what it did");
    await settle();
    assert.equal(w.reads(), 1, "one immediate read");
    assert.deepEqual(w.reports, [{ noteId: "note-1", src: "https://youtu.be/aaaaaaaaaaa", seconds: 42 }],
      "and the report went through `resume.report`, the same path the timed reads use");
  });

  await test("VQ-1.32: the flush is the same tick -- it does not double a read that is already in flight", async () => {
    // An answer that has not arrived sets `pending`; a second read then would be a promise for the same second, and the
    // row asks for ONE final read, not one more per release.
    const w = world({ media: 7 });
    const stop = w.api.startResumeReporting(w.scope.resume, "n", "src", { id: "b" });
    assert.equal(w.pending(), 1, "the first read is armed");
    // A tick with a null answer leaves `pending` false, so the flush reads. Then a flush while a read is in flight does not.
    const slow = world({ media: 7 });
    const stopSlow = slow.api.startResumeReporting(slow.scope.resume, "n", "src", { id: "b" });
    // Make the read never answer: replace it after construction is not possible, so drive the real one and count.
    const before = slow.reads();
    stopSlow.flush();
    stopSlow.flush();
    assert.ok(slow.reads() - before <= 1, "two flushes do not read twice: " + (slow.reads() - before));
    assert.equal(typeof stop.flush, "function");
  });

  await test("VQ-1.32: the flush starts no timer", async () => {
    const w = world({ media: 10 });
    const stop = w.api.startResumeReporting(w.scope.resume, "n", "src", { id: "b" });
    const armed = w.pending();
    stop.flush();
    await settle();
    assert.equal(w.pending() <= armed, true, "no new timer: the flush is one read, not a shorter interval");
  });

  await test("VQ-1.32: stopping still stops, and a flush afterwards reads nothing", async () => {
    const w = world({ media: 30 });
    const stop = w.api.startResumeReporting(w.scope.resume, "n", "src", { id: "b" });
    stop();
    const after = w.reads();
    assert.equal(stop.flush(), false, "a released reporter does not read");
    assert.equal(w.reads(), after, "and the player is not asked again");
    assert.equal(w.reports.length, 0, "nothing is stored by a stopped reporter");
  });

  await test("VQ-1.32: best effort -- a player with no actor, or one that answers null, flushes silently", async () => {
    const noActor = world({ media: 12, answerThrows: true });
    const stopA = noActor.api.startResumeReporting(noActor.scope.resume, "n", "src", { id: "b" });
    assert.doesNotThrow(() => stopA.flush(), "a throwing clock read is not an exception on release");
    assert.equal(noActor.reports.length, 0);
    const silent = world({ media: null });
    const stopB = silent.api.startResumeReporting(silent.scope.resume, "n", "src", { id: "b" });
    // `flush()` answers "did I try", not "did the player answer" -- the read is a promise, so best effort is the
    // honest contract. What matters is that nothing is STORED and no retry timer was armed by the flush.
    const armedBefore = silent.pending();
    assert.equal(stopB.flush(), true, "the flush made the attempt");
    await settle();
    assert.equal(silent.reports.length, 0, "a player that answered nothing stores nothing");
    assert.equal(silent.pending(), armedBefore, "and the flush armed no retry");
  });

  await test("VQ-1.32: the release path actually calls it, before it stops the reporter", async () => {
    // The wiring, on the source: `onRelease` must flush, and the flush must precede the stop (a stop first would make the
    // read impossible -- `stopped` short-circuits it).
    const mount = notes.slice(notes.indexOf("function mountProviderPlayer("), notes.indexOf("function renderTwitchPoster("));
    // Brace-matched, not `[^}]*`: the arrow's body contains a `try { … }` block, and a negated class stopped at its
    // closing brace -- the assertion then read half a callback and saw no flush in it.
    const release = (() => {
      const at = mount.indexOf("onRelease: () => {");
      assert.ok(at > 0, "the lease still carries an onRelease");
      let depth = 0, began = false, end = -1;
      for (let i = mount.indexOf("{", at); i < mount.length; i += 1) {
        if (mount[i] === "{") { depth += 1; began = true; }
        else if (mount[i] === "}") { depth -= 1; if (began && depth === 0) { end = i + 1; break; } }
      }
      return [null, mount.slice(mount.indexOf("{", at) + 1, end - 1)];
    })();
    assert.ok(release, "the lease still carries an onRelease");
    // The call is optional-chained on purpose: a lease may carry a reporter without a flush, and the release path is not
    // the place to discover that with a TypeError.
    assert.match(release[1], /\.flush\?\.\(\)/, "onRelease flushes the position");
    assert.match(release[1], /stopReporting\(\)/, "and still stops the reporter");
    assert.ok(release[1].indexOf(".flush") < release[1].indexOf("stopReporting()"),
      "flush BEFORE stop");
    // And the queue/close paths go through the same `onRelease` -- it is the loader that calls it on release.
    const player = fs.readFileSync(path.join(__dirname, "..", "loader", "ZentralMediaPlayer.js"), "utf8");
    assert.match(player, /onRelease/, "the loader owns the callback");
  });

  console.log("\n6 resume-flush checks passed");
})().catch((error) => { console.error(error); process.exitCode = 1; });
