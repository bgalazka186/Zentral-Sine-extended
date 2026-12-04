'use strict';
/* "ODTWARZACZ NIE ODPOWIADA" HAS EXACTLY ONE CAUSE, AND IT IS NOT AMBIGUOUS.
 *
 * The queue prints that notice when `queueMedia()` is null, which happens when the actor's
 * `State` reply was null. `state()` returns null only when the embed's document contains no
 * `<video>` element -- so "the player is not answering" can only mean "there is no player to
 * answer". The triage paste used to stop at "duration is 0", which is the same symptom as a
 * dead actor, a refused lease and an element that has not been created yet.
 *
 * Section S now asks the actor directly and prints the reply plus the element count, so the
 * next report is a diagnosis instead of another round of questions.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'tools', 'console', 'queue-triage.js'), 'utf8');

// ---- the source says what it is for ---------------------------------------------------------
assert.match(src, /State answered/, 'the report names the State reply');
assert.match(src, /the actor sees no <video>/, 'and distinguishes "nothing to answer about"');
assert.match(src, /registration never ran/, 'and "no actor on this document"');

// ---- and the section is reachable: it runs and reports, rather than throwing -----------------
function world({ state = null, hasActor = true, videos = 0 } = {}) {
  const out = [];
  // FAKE-SUBSET: State only. The paste under test asks the actor one question -- what the embed's
  // player looks like -- and this fake answers that and nothing else. Answering every name with
  // the same object (the previous version) modelled an actor that always has a video, which is
  // the exact confusion the paste exists to diagnose. Unknown kinds answer `null`, as the real
  // switch does when it falls through.
  const actor = hasActor
    ? {
        sendQuery: async (name) =>
          name === "State" ? state : null,
      }
    : null;
  const embed = {
    browsingContext: { currentWindowGlobal: { isClosed: false, getActor: () => actor } },
    contentDocument: { querySelectorAll: () => Array.from({ length: videos }, () => ({})) },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 300, height: 170 }),
  };
  const queue = {
    querySelector: (sel) => (sel === 'browser' ? embed : null),
    querySelectorAll: () => [],
    hasAttribute: () => false,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 300, height: 200 }),
  };
  const document = {
    getElementById: (id) => (id === 'zentral-video-watch-queue' ? queue : null),
    querySelector: () => null,
    hidden: false,
  };
  const console = {
    log: (...args) => out.push(args.join(' ')),
    warn: () => {},
    error: () => {},
  };
  const window = {
    ZentralVideoPreview: {
      diagnostics: () => ({ actorName: 'ZentralVideoBridgeV12Resolved_test' }),
      watchQueue: null,
      surfaceState: () => ({}),
    },
    ZentralMediaPlayer: null,
  };
  // A setTimeout that resolves immediately: the paste waits 2.2 s + 1.4 s for real, and a test
  // that waits them would be slower than the section it checks. Passing them straight through
  // also keeps the paste's own `await`s in order, which a mismatched clock pair did not.
  const immediately = (fn) => { setImmediate(fn); return 0; };
  // The paste resolves its top-level promise immediately but prints from an inner async block.
  // Wait a turn of the event loop before reading `out`, or every assertion sees the first line.
  const settle = () => new Promise((done) => setImmediate(() => setImmediate(done)));
  return { scope: { console, document, window, setTimeout: immediately, clearTimeout: () => {}, Date }, out, settle };
}

(async () => {
  {
    // No element yet: the reply is null and the count is zero -- the honest diagnosis.
    const { scope, out, settle } = world({ state: null, videos: 0 });
    await vm.runInNewContext(src, scope);
    await settle();
    const report = out.join('\n');
    assert.match(report, /S: State answered "null \(the actor sees no <video> in the embed document\)"/, report);
    assert.match(report, /<video> in that document: 0/, report);
    console.log('ok - a null reply is reported as "no <video>", with the count');
  }
  {
    // A live element: the same section must say so, and mark it ok.
    const { scope, out, settle } = world({
      state: { id: 3, duration: 240, currentTime: 12, paused: true }, videos: 1,
    });
    await vm.runInNewContext(src, scope);
    await settle();
    const report = out.join('\n');
    assert.match(report, /State answered "object: id=3 duration=240 time=12 paused=true"/, report);
    assert.match(report, /  ok S:/, report);
    console.log('ok - a real reply is printed as numbers, not as "duration is 0"');
  }
  {
    // No actor on the document is a different sentence, because it is a different fix.
    const { scope, out, settle } = world({ hasActor: false });
    await vm.runInNewContext(src, scope);
    await settle();
    const report = out.join('\n');
    assert.match(report, /no actor on this document \(registration never ran for it\)/, report);
    console.log('ok - a missing actor is reported as a missing actor');
  }
  // The paste must stay read-only: it asks, presses once, and writes nothing.
  const bare = src.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!/setBoolPref|setStringPref|setIntPref|clearUserPref/.test(bare), 'no preference is written');
  assert.ok(!/\.pause\(|\.play\(/.test(bare), 'nothing is played or paused');
  console.log('ok - the paste writes no preference and transports nothing but the one +10 s press');

  console.log('queue-triage-notice (4 passed)');
})();
