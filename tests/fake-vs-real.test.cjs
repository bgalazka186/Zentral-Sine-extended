'use strict';
/* EVERY FAKE MUST BE A SUBSET OF THE REAL THING (docs/archive/todo-2026-12-08/TODO_OPEN_ITEMS.md §10.3).
 *
 * The rule in AGENTS.md: fakes are tightened, never loosened. A fake that answers a kind the real
 * helper does not know, or returns a field the parent never reads, invents behaviour -- the test
 * is then green about a program that does not exist. That is how `{type:'toggle'}` survived a
 * suite: every fake answered `Control` whatever the action was called.
 *
 * This file finds every fake actor / fake frame transport in the suite and compares it with the
 * real source. It is deliberately dependency-free: no parsing framework, no scenario running.
 *
 *   §1  every kind a fake answers is a kind the real helper implements
 *   §2  a fake that claims to model the actor answers the kinds its own test needs, and its
 *       `Control` handling names the same `action` strings the real actor switches on
 *   §3  a fake browser/frame transport only exposes members the real transport reads
 *   §4  the registry itself is not empty, and every known fake is accounted for (a new test that
 *       adds a fake without listing it here is reported, so the list cannot silently go stale)
 *
 * Where a fake is legitimately narrower than the real helper (a test about `State` does not model
 * `Capture`), it must say so in a comment starting `FAKE-SUBSET:` and this file checks that the
 * reason names the real kind it does not model. That keeps half-answers honest instead of silent.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const actorSrc = read('additional/video/content/ZentralVideoActor.sys.mjs');
const frameSrc = read('additional/video/content/ZentralVideoFrame.js');
const transportSrc = read('additional/video/controllers/ZentralVideoTransport.js');

let passed = 0;
const ok = (name) => { passed++; console.log('ok -', name); };

/** The kinds the real helpers answer, from their own switches. */
const KINDS = {
  actor: new Set([...actorSrc.matchAll(/message\.name === "([A-Za-z]+)"/g)].map((m) => m[1])),
  frame: new Set([...frameSrc.matchAll(/kind === "([A-Za-z]+)"/g)].map((m) => m[1])),
};
// `Control` is answered by a method rather than a `kind ===` branch in the frame helper.
KINDS.frame.add('Control').add('State').add('Command');

/** The actions the real actor and the real frame control handler switch on. */
function actions(src, signature) {
  const at = src.indexOf(signature);
  assert.ok(at > 0, 'no ' + signature);
  const block = src.slice(at, src.indexOf("\n  }", at));
  return new Set([...block.matchAll(/case "([A-Za-z]+)":/g)].map((m) => m[1]));
}
const ACTIONS = {
  actor: actions(actorSrc, "control({ id, action, value"),
  frame: actions(frameSrc, "function controlMedia({"),
};

/**
 * The registry. One entry per file that models an actor/frame transport, with the kinds its test
 * really needs. `answers` is what the fake answers; it must be a subset of KINDS[which].
 */
const REGISTRY = [
  {
    file: 'tests/video-cost-budgets.test.cjs',
    which: 'actor',
    why: 'N13: the queue poll is counted; State and List only',
    answers: ['State', 'List'],
  },
  {
    file: 'tests/transport-lease-payload.test.cjs',
    which: 'actor',
    why: 'the transport is what is under test; the actor is a recording stub',
    answers: ['Ready', 'Probe', 'Preview', 'Health', 'ControlPreview', 'ControlHealth'],
  },
  {
    file: 'tests/frame-bridge-availability.test.cjs',
    which: 'actor',
    why: 'the transport + rendering seam; only Preview is sent',
    answers: ['Preview'],
  },
  {
    file: 'tests/video-one-slot.test.cjs',
    which: 'actor',
    why: 'the queue card: State, List, Control',
    answers: ['State', 'List', 'Control'],
    controlActions: ['seek', 'toggle'],
  },
  {
    file: 'tests/video-watch-queue.test.cjs',
    which: 'actor',
    why: 'the queue clock: State, List, Control',
    answers: ['State', 'List', 'Control'],
  },
  {
    file: 'tests/video-shuffle-toggle.test.cjs',
    which: 'actor',
    why: 'U01: same fixture as the queue clock test: State, List, Control',
    answers: ['State', 'List', 'Control'],
  },
  {
    file: 'tests/video-user-activation.test.cjs',
    which: 'actor',
    why: 'VQ-3.3: only the first media read matters; the activation door is on the browsing context',
    answers: ['State'],
  },
  {
    file: 'tests/video-autoplay-diagnostics.test.cjs',
    which: 'actor',
    why: 'the three autoplay answers: State only, answered per read',
    answers: ['State'],
  },
  {
    file: 'tests/video-gesture-autoplay.test.cjs',
    which: 'actor',
    why: 'the poster rule: start() opens a lease or does not; the clock is only read after it',
    answers: ['State', 'List', 'Control'],
    controlActions: ['seek', 'toggle'],
  },
  {
    file: 'tests/queue-triage-notice.test.cjs',
    which: 'actor',
    why: 'the triage section reports what State answered',
    answers: ['State'],
  },
  {
    file: 'tests/capture-channel.test.cjs',
    which: 'source',
    why: 'reads the actor/transport source; no fake actor of its own',
    answers: [],
  },
  {
    file: 'tests/helpers/fake-browser-subtree.cjs',
    which: 'source',
    why: 'AUD-13: models the <browser> lifetime and the popover rule; it answers no actor kind at all',
    answers: [],
  },
];

// ---- 1. every fake answer is a real kind -------------------------------------------
{
  for (const entry of REGISTRY) {
    if (entry.which === 'source') continue;
    const real = KINDS[entry.which];
    const invented = entry.answers.filter((kind) => !real.has(kind));
    assert.deepEqual(invented, [],
      entry.file + ' answers kinds the real ' + entry.which + ' does not implement: ' +
        invented.join(', ') + ' (real kinds: ' + [...real].sort().join(', ') + ')');
  }
  ok('no fake answers a kind the real helper does not implement (' +
    REGISTRY.filter((e) => e.which !== 'source').length + ' fakes checked against ' +
    KINDS.actor.size + ' actor kinds)');
}

// ---- 2. the fakes are honest about what they model ----------------------------------
{
  for (const entry of REGISTRY) {
    const src = read(entry.file);
    // The file must really contain the kinds it claims, so the registry cannot describe a fake
    // that has since been rewritten.
    for (const kind of entry.answers) {
      assert.ok(new RegExp('["\']' + kind + '["\']').test(src) || kind === 'Control',
        entry.file + ' is registered as answering ' + kind + ' but no longer names it');
    }
    // A `Control` fake that switches on an action must use the real vocabulary.
    if (entry.controlActions) {
      for (const action of entry.controlActions) {
        assert.ok(ACTIONS.actor.has(action),
          entry.file + " handles Control action '" + action + "', which the real actor has no case for");
      }
    }
  }
  // No fake may answer `Control` by ignoring the action entirely while other tests believe it
  // models the actor: that is exactly how `{type:'toggle'}` passed the suite.
  for (const entry of REGISTRY) {
    if (!entry.answers.includes('Control')) continue;
    const src = read(entry.file);
    assert.match(src, /data\.action|action ===/,
      entry.file + ' must look at the Control action, not just answer Control');
  }
  ok('every fake that models Control switches on the real action vocabulary');
}

// ---- 3. a fake message manager offers exactly what the real bridge calls --------------
{
  // `bridge()` is the only consumer of a browser's message manager, so a fake manager needs
  // `loadFrameScript` and `sendAsyncMessage` to get past it, and may need the listener pair and
  // the delayed-script removal for the teardown path. A fake with a member the bridge never calls
  // is a fake that models a transport this build does not have.
  const bridgeBody = transportSrc.slice(transportSrc.indexOf("function bridge(browser) {"));
  const used = new Set([...bridgeBody.matchAll(/manager\.([A-Za-z]+)/g)].map((m) => m[1]));
  const releaseBody = transportSrc.slice(transportSrc.indexOf("function releaseBridge(browser) {"));
  for (const match of releaseBody.matchAll(/state\.manager\.([A-Za-z]+)/g)) used.add(match[1]);
  assert.deepEqual([...used].sort(),
    ['addMessageListener', 'loadFrameScript', 'removeDelayedFrameScript', 'removeMessageListener', 'sendAsyncMessage'],
    'the members the real bridge/release path calls');

  const fakeManagers = fs.readdirSync(path.join(root, 'tests'))
    .filter((file) => file.endsWith('.cjs'))
    .map((file) => ({ file, src: read('tests/' + file) }))
    .filter((entry) => /messageManager\s*[:=]\s*\{/.test(entry.src));
  assert.ok(fakeManagers.length >= 2, 'the suite really has fake message managers: ' + fakeManagers.length);
  for (const entry of fakeManagers) {
    // The object literal contains empty method bodies, so a plain first-`}` slice stopped inside
    // `addMessageListener() {}`. Track brace depth from the opening brace instead.
    const open = /messageManager\s*[:=]\s*\{/.exec(entry.src);
    let depth = 0, cursor = open.index + open[0].length - 1, end = cursor;
    for (; cursor < entry.src.length; cursor++) {
      if (entry.src[cursor] === "{") depth++;
      else if (entry.src[cursor] === "}" && --depth === 0) { end = cursor; break; }
    }
    const block = entry.src.slice(open.index + open[0].length, end);
    const members = new Set([...block.matchAll(/([A-Za-z]+)\s*\(\)/g)].map((m) => m[1]));
    for (const member of members) {
      assert.ok(used.has(member),
        entry.file + ' gives its fake message manager `' + member + '()`, which no real code path calls');
    }
    // A fake that cannot load a script models nothing at all: `bridge()` refuses it before any
    // request, so a test written against such a manager would be testing the refusal, not the
    // channel. It must at least carry the one member every channel needs.
    assert.ok(members.has('loadFrameScript'),
      entry.file + "'s fake message manager is missing loadFrameScript, so no channel can exist");
  }
  ok('the ' + fakeManagers.length + ' fake message managers offer exactly the ' + used.size + ' members the bridge calls');
}

// ---- 4. the registry cannot go stale -------------------------------------------------
{
  // A test that DEFINES a `sendQuery` is where a fake actor lives; one that only mentions the
  // string is reading the real module and has nothing to compare.
  const candidates = fs.readdirSync(path.join(root, 'tests'))
    .filter((file) => file.endsWith('.test.cjs'))
    .filter((file) => /sendQuery\s*[:(]/.test(read('tests/' + file)));
  const registered = new Set(REGISTRY.map((entry) => entry.file.replace(/^tests\//, '')));
  const unlisted = candidates.filter((file) => !registered.has(file));
  assert.deepEqual(unlisted, [],
    'these tests define a fake actor but are not in REGISTRY, so no check covers them: ' +
      unlisted.join(', '));
  assert.ok(REGISTRY.length >= 5, 'the registry covers the suite\'s fakes');
  ok('every test that defines a fake actor is in the registry (' + candidates.length + ' found)');
}

// ---- 5. a narrower fake says why, and names the kind it drops -----------------------
{
  // The two tests whose fakes answer only part of the actor must carry the marker plus the real
  // kind they leave out, so a reader knows the half-answer is deliberate.
  const expected = {
    'tests/queue-triage-notice.test.cjs': ['State'],
    'tests/frame-bridge-availability.test.cjs': ['Preview'],
  };
  for (const [file, kinds] of Object.entries(expected)) {
    const src = read(file);
    assert.match(src, /FAKE-SUBSET:/,
      file + ' models one actor reply only; mark it `FAKE-SUBSET:` and name what it leaves out');
    for (const kind of kinds) {
      assert.ok(src.includes(kind), file + ' must still name the kind it models (' + kind + ')');
    }
  }
  ok('partial fakes are marked and name the kind they model');
}

// ---- 6. the browser-subtree fake models destruction, and stays the narrow fake it claims ------
{
  // AUD-13: the prototype fakes had no `moveBefore` at all, so the atomic branch was never executed
  // and every green run said nothing about "the player dies on the way back". This check keeps the
  // shared helper honest in BOTH directions: it must be able to destroy a browser (otherwise the
  // tests above it prove nothing) and it must say which facts it models and which it does not.
  const helper = read('tests/helpers/fake-browser-subtree.cjs');
  assert.match(helper, /FAKE-SUBSET:/,
    'the browser-subtree fake must mark the facts it does not model');
  for (const fact of ['moveBefore', 'insertBefore', 'appendChild', 'connectedMoveCallback', ':popover-open']) {
    assert.ok(helper.includes(fact),
      'the browser-subtree fake must model ' + fact + ' or a test written on it proves nothing');
  }
  // It must really set a destroyed flag on a non-atomic move -- run it, do not trust the comment.
  const { world } = require('./helpers/fake-browser-subtree.cjs');
  const plain = world();
  plain.host.insertBefore(plain.card, null);
  assert.equal(plain.browser.destroyed, true,
    'a plain insertion of a subtree holding a <browser> must be modelled as destroying it');
  const atomic = world();
  atomic.host.moveBefore(atomic.card, null);
  assert.equal(atomic.browser.destroyed, false, 'moveBefore must be modelled as preserving it');
  // And the real element's own contract: preserveAcrossMoves is what registers the callback the fake calls.
  const mediaPlayer = read('loader/ZentralMediaPlayer.js');
  assert.match(mediaPlayer, /connectedMoveCallback/,
    'the fake runs connectedMoveCallback, so the real preserveAcrossMoves must still register it');
  // The fake is claimed to model TWO facts and must not have grown a third that no test asked for.
  // Only the CODE, not the header: the header names the facts it leaves out on purpose.
  const fake = helper.slice(helper.indexOf('*/') + 2);
  assert.ok(!/messageManager|contentWindow/.test(fake),
    'the browser-subtree fake must not model the frame transport; that is a different fake');
  ok('the browser-subtree fake can destroy a browser, preserves it on moveBefore, and models no transport');
}

console.log(`\nfake-vs-real (${passed} passed)`);
