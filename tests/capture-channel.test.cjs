'use strict';
/* EVERY KIND THE ACTOR IMPLEMENTS MUST TRAVEL THROUGH THE ACTOR.
 *
 * The owner's round-6 report: "the video feature seems to be disabled (the one that captures
 * and clones it), it does not see the clone player like it used to", with the preview reason
 * `Video frames: Error: No response from browser content frame`.
 *
 * The cause is a two-way contract with only one side written down: the actor has a `Capture`
 * case, and the transport's `ACTOR_KINDS` did not list it. `query()` therefore took the legacy
 * frame-script path for every single video frame. That channel no longer exists in this build
 * (no loadFrameScript, no sendAsyncMessage — locked), so each request waited out its 1.5 s
 * timeout and rejected with exactly the owner's message; rendering fell back to page
 * snapshots, and with no picture on screen there was nothing left to capture.
 *
 * No test compared the two lists, which is why a green suite shipped it. This one does.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const actor = fs.readFileSync(path.join(root, 'additional/video/content/ZentralVideoActor.sys.mjs'), 'utf8');
const transport = fs.readFileSync(path.join(root, 'additional/video/controllers/ZentralVideoTransport.js'), 'utf8');

/** The kinds the actor answers, read from its own switch. */
const implemented = new Set(
  [...actor.matchAll(/message\.name === "([A-Za-z]+)"/g)].map((m) => m[1]),
);

// ---- 1. the actor really does implement Capture (this is the half that was written) ---------
assert.ok(implemented.has('Capture'), 'the actor captures frames');
assert.ok(implemented.has('State') && implemented.has('Control'), 'and it answers the queue');

// ---- 2. every kind a caller actually sends through `query()` reaches the actor --------------
const routed = new Set((() => {
  const block = transport.slice(transport.indexOf('const ACTOR_KINDS = new Set('));
  return [...block.slice(0, block.indexOf(']);')).matchAll(/"([A-Za-z]+)"/g)].map((m) => m[1]);
})());

/** The kinds the controllers really ask the transport for, read from their call sites. */
const readdir = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
  entry.isDirectory() ? readdir(path.join(dir, entry.name)) : [path.join(dir, entry.name)]);
const callers = readdir(path.join(root, 'additional/video'))
  .filter((file) => /\.(js|uc\.js)$/.test(file) && !file.includes('standalone'))
  .map((file) => fs.readFileSync(file, 'utf8'));
const asked = new Set(callers.flatMap((text) =>
  [...text.matchAll(/(?:query|sendQuery)\([^)]*?,\s*"([A-Za-z]+)"/g)].map((m) => m[1])));

// One honest, documented exception: the caption WATCHER is still written only for the frame
// scripts, and the actor has no `WatchCaption` case. It is a separate defect (captions on the
// sidebar ride a channel this build no longer has) and it is NOT fixed here; naming it keeps
// this test green while making the gap impossible to forget. When captions move to the actor,
// delete this set and the assertion below passes on its own.
const KNOWN_NOT_IN_ACTOR = new Set(['WatchCaption']);

{
  // The precise defect, named: a kind the actor answers that the transport would not route.
  const missing = [...asked].filter((kind) => implemented.has(kind) && !routed.has(kind));
  assert.deepEqual(missing, [],
    'these kinds exist in the actor but would be sent to the legacy frame-script channel: ' +
    missing.join(', '));
  console.log('ok - every kind the callers send and the actor implements is routed to it');
}
{
  // The one that was actually broken, asserted by name so a future edit cannot quietly undo it.
  assert.ok(asked.has('Capture'), 'a caller really does ask for captured frames');
  assert.ok(routed.has('Capture'), 'Capture travels through the actor: the frame-script channel is gone');
  console.log('ok - Capture specifically is on the actor channel');
}
{
  // And the reverse direction stays honest: the transport must not route a kind the actor
  // cannot answer, or every request of that kind waits out a timeout.
  const invented = [...routed].filter((kind) => !implemented.has(kind));
  assert.deepEqual(invented, [],
    'these kinds are routed to the actor but have no case there: ' + invented.join(', '));
  console.log('ok - the transport routes no kind the actor cannot answer');
}
{
  // The known gap, asserted as a gap: if captions are ever fixed, this fails and says to
  // update the note above, which is the reminder this file exists to give.
  const unroutable = [...asked].filter((kind) => !implemented.has(kind) && !routed.has(kind));
  assert.deepEqual(unroutable.sort(), [...KNOWN_NOT_IN_ACTOR].sort(),
    'the set of kinds that reach neither channel changed: ' + unroutable.join(', '));
  console.log('ok - the one remaining kind on no channel is the caption watcher, and it is documented');
}

// ---- 3. the failure the owner saw cannot be produced by a Capture request -------------------
{
  // The message comes from the legacy path's timeout. With Capture on the actor channel, an
  // actor-based source never reaches it: `requestFrame` asks the actor for `method === "actor"`
  // and only the frame script for `method === "frame"`, which no longer exists.
  const rendering = fs.readFileSync(path.join(root, 'additional/video/controllers/ZentralVideoRendering.js'), 'utf8');
  assert.match(rendering, /source\.method === "frame"[\s\S]{0,200}"Capture"/,
    'a frame-script source would still ask the transport');
  assert.ok(
    /method === "frame" \|\| source\.method === "actor"/.test(rendering),
    'both transports are asked for a frame, and the actor one is the only live one',
  );
  // The legacy channel still exists in this file as a shell whose transport is unreachable
  // (`browser.messageManager` is gone in current Gecko, so `bridge()` throws) — the owner's
  // standing rule is that nothing new is built on it, not that the shell is deleted. The
  // invariant that matters is the one this file tests: no live kind is routed to it.
  assert.match(transport, /Browser frame message manager unavailable/,
    'the legacy channel fails loudly instead of pretending to work');
  assert.ok(routed.has('Capture') && routed.has('List') && routed.has('Control'),
    'and every live kind still goes through the actor');
  console.log('ok - the timeout that produced "No response from browser content frame" is unreachable for a Capture');
}

// ---- 4. canvas sources are not rejected by a size they cannot report ------------------------
{
  const discovery = fs.readFileSync(path.join(root, 'additional/video/controllers/ZentralVideoDiscovery.js'), 'utf8');
  const inspect = discovery.slice(discovery.indexOf('async function inspectDirect(item)'));
  const body = inspect.slice(0, inspect.indexOf('found.push('));
  // A canvas has no intrinsic size: `videoWidth` is 0, so gating on it rejected every canvas
  // video before it could be identified. The element's own box is the honest measure.
  assert.ok(!/media\.videoWidth\s*<|media\.videoHeight\s*</.test(body),
    'discovery does not gate on the decoded size: a canvas video reports 0 and would be skipped');
  assert.match(body, /width\s*<\s*240/, 'it gates on the original box instead');
  assert.match(body, /height\s*<\s*135/);
  console.log('ok - a canvas source is found instead of being rejected for reporting 0×0');
}

console.log('capture-channel (6 passed)');
