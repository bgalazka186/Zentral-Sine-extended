'use strict';
/*
 * THE CONTRACT BETWEEN THE SIDEBAR AND THE CONTENT ACTOR.
 *
 * Four rounds of "the buttons do nothing" had the same shape: the sidebar was written
 * against an imagined actor, the test fake agreed with it, and every green test hid a dead
 * control. This file reads the REAL actor source (it cannot be imported here — it needs
 * Gecko globals) and holds the sidebar to what that source actually implements:
 *
 *   1. every action the sidebar sends to `Control` has a `case` in the actor's control();
 *   2. the payload carries the argument the actor reads (seeks need `value`, not `time`);
 *   3. every field the queue reads from a reply is produced by the actor, or is listed
 *      here as deliberately not relied on.
 *
 * It is a guard, not a parser: it reads quoted literals, never evaluates the actor.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const actorSrc = fs.readFileSync(path.join(root, 'additional', 'video', 'content', 'ZentralVideoActor.sys.mjs'), 'utf8');
const previewSrc = fs.readFileSync(path.join(root, 'additional', 'video', 'ZentralVideoPreview.uc.js'), 'utf8');
const sidebarSrc = fs.readFileSync(path.join(root, 'additional', 'video', 'controllers', 'ZentralVideoSidebar.js'), 'utf8');
const source = [previewSrc, sidebarSrc].join('\n');
let passed = 0;
const ok = (name) => { passed += 1; console.log('ok -', name); };

// The actor's control() case labels, as written.
const controlBody = actorSrc.slice(actorSrc.indexOf('  control({ id, action'));
const actorCases = new Set([...controlBody.matchAll(/case "([A-Za-z]+)"/g)].map((m) => m[1]));

// Actions the sidebar/queue/enlarge code can send to Control.
const sentActions = new Set();
for (const m of source.matchAll(/action:\s*["']([a-z][A-Za-z]*)["']/g)) sentActions.add(m[1]);
for (const m of source.matchAll(/action:\s*command\.action|(?<![\w.$-])action\s*=\s*["']([a-z][A-Za-z]*)["']/g)) {
  if (m[1]) sentActions.add(m[1]);
}
// queueControl maps its own verbs onto actor actions; read that map too.
const queueControl = previewSrc.slice(previewSrc.indexOf('function queueControl(kind, value)'), previewSrc.indexOf('function sendTransport(command)'));
for (const m of queueControl.matchAll(/action:\s*'([a-z][A-Za-z]*)'/g)) sentActions.add(m[1]);
// The enlarge/player-input modules send these through `control()`.
for (const verb of ['toggle', 'mute', 'volumeRelative', 'rateRelative', 'seekFraction', 'seekRelative', 'seek', 'state']) sentActions.add(verb);

// 1. Every action sent has a case in the actor.
for (const action of [...sentActions].sort()) {
  assert.ok(
    actorCases.has(action),
    `the sidebar sends Control action "${action}" but the actor has no case for it ` +
      `(it implements: ${[...actorCases].join(', ')})`,
  );
}
ok(`every Control action the sidebar sends exists in the actor (${[...sentActions].sort().join(', ')})`);

// 2. Seeks must carry `value`, because that is what the actor's cases read.
const VALUE_ACTIONS = ['seek', 'seekRelative', 'seekFraction', 'rateRelative', 'volumeRelative'];
for (const action of VALUE_ACTIONS) {
  assert.ok(actorCases.has(action), `actor missing ${action}`);
}
assert.ok(/case "seek":[\s\S]{0,200}Number\.isFinite\(value\)/.test(controlBody),
  'the actor reads `value` for seek');
assert.ok(/case "seekTime":/.test(controlBody) && !/case "seekTime":[\s\S]{0,120}currentTime\s*=/.test(controlBody),
  'act on `seek`, never on the empty seekTime case');
// No send site may pass a seek position under a name the actor does not read.
const seekSends = [...source.matchAll(/action:\s*['"]seek['"][^}]*}/g)].map((m) => m[0]);
assert.ok(seekSends.length > 0, 'there is at least one seek send site');
for (const send of seekSends) {
  assert.ok(/value:/.test(send), 'a seek send site passes `value`: ' + send.replace(/\s+/g, ' '));
  assert.ok(!/\btime:\s*(?:Number|bounded|target)/.test(send), 'a seek send site must not pass position as `time`: ' + send);
}
ok('every seek send site passes the argument the actor actually reads');

// 3. Every reply field the queue reads is produced by the actor (or is optional here).
const produced = new Set();
// `found.push({...})` in list(), and the reply object in control() / state().
const stateBody = actorSrc.slice(actorSrc.indexOf('  state() {'), actorSrc.indexOf('  list({ requireAudio'));
const replyObjects = [
  ...actorSrc.matchAll(/found\.push\(\{([\s\S]*?)\}\)/g),
  ...actorSrc.matchAll(/return \{([\s\S]{0,600}?)\};/g),
  [null, stateBody],
];
for (const block of replyObjects) {
  const body = block[1];
  // shorthand properties (`id,`) and explicit ones (`currentTime: …`) both count.
  for (const m of body.matchAll(/([A-Za-z]+):/g)) produced.add(m[1]);
  for (const m of body.matchAll(/^\s{4,6}([A-Za-z]+),$/gm)) produced.add(m[1]);
}
// Deliberately NOT relied on: the sidebar must not branch on these.
const NOT_RELIED_ON = new Set(['acknowledged']);
const readFields = new Set();
const readSources = [
  previewSrc.slice(previewSrc.indexOf('function refreshQueueClock'), previewSrc.indexOf('function seekFromBar')),
  previewSrc.slice(previewSrc.indexOf('function sendTransport'), previewSrc.indexOf('function queueMedia')),
];
for (const block of readSources) {
  for (const m of block.matchAll(/media\.([A-Za-z]+)/g)) readFields.add(m[1]);
  for (const m of block.matchAll(/data\.([A-Za-z]+)/g)) readFields.add(m[1]);
}
for (const field of [...readFields].sort()) {
  if (NOT_RELIED_ON.has(field)) continue;
  assert.ok(produced.has(field), `the queue reads "${field}" from an actor reply, but no actor reply produces it`);
}
ok(`every reply field the queue reads is produced by the actor (${[...readFields].sort().join(', ')})`);

// 4. The dead "different video" branch: the actor never reports a videoId.
assert.ok(!/media\.videoId/.test(previewSrc), 'the queue does not branch on a videoId the actor never sends');

// 5. No frame scripts anywhere in the video module tree: they do not exist on this Gecko.
for (const [name, text] of [['preview', previewSrc], ['sidebar', sidebarSrc]]) {
  assert.ok(!/loadFrameScript/.test(text), `${name} must not use loadFrameScript`);
}
ok('no frame scripts in the module; the actor is the only transport');

console.log(`video-actor-contract (${passed} passed)`);

// ---- the two owner reports that came from this contract -------------------------------
// (a) "the next item does not switch": `ended` is a RULE in the actor, not the raw flag.
{
  // VQ-1.28 gave the rule a second argument (the moment this actor last paused or seeked, 0 when it never did), so the
  // signature is no longer bare `media` -- the rule and its one definition are what matter, not the parameter list.
  assert.match(actorSrc, /static finished\(media, selfActionAt = 0\) \{/, 'the actor owns one definition of "finished"');
  const body = actorSrc.slice(actorSrc.indexOf('static finished(media'), actorSrc.indexOf('async preview(data)'));
  assert.match(body, /media\.ended\) return true/, 'the element flag still counts');
  assert.match(body, /media\.paused/,
    'and so does a paused element at the very end: a provider embed ends that way');
  // This assertion used to name `ZentralVideoActor`, a class that does not exist in this file,
  // so it was protecting a ReferenceError: every `State` threw inside the child and the queue
  // read duration 0 in the embed. Match the call by shape, then prove the callee is defined.
  // VQ-1.28: the call now carries the actor's own last-pause/seek stamp as a second argument; the argument list is not
  // what this guards, the callee is.
  const stateCall = actorSrc.match(/ended:\s*([A-Za-z_$][\w$]*)\.finished\(media\b/);
  assert.ok(stateCall, 'the State reply uses the finished() rule, so the queue advances on it');
  assert.ok(
    new RegExp(`(?:class|const|let|var|function)\\s+${stateCall[1]}\\b`).test(actorSrc),
    `the State reply calls ${stateCall[1]}.finished(), and that name must exist in this module`,
  );
  ok('a provider end (paused at the end, no flag) is reported as finished');
}
// (b) "our play button does not work": an audible play() from a message is refused, a muted
// one is allowed, and the reply says which happened.
{
  const control = actorSrc.slice(actorSrc.indexOf('case "toggle":'), actorSrc.indexOf('case "mute":'));
  assert.match(control, /media\.play\(\)\.catch\(/, 'the first attempt is the audible one');
  assert.match(control, /media\.muted = true; media\.play\(\)\.catch\(/, 'a refusal retries muted');
  assert.match(actorSrc, /case "playMuted":/, 'the queue can ask for a muted start explicitly');
  assert.match(actorSrc, /case "unmute":/, 'and an explicit press can bring the sound back');
  // The muted start is the actor's, not a URL flag: `PLAYER_KEYS` is an exact key set and
  // an unknown `mute=1` made EVERY embed fail with "Invalid player URL".
  assert.ok(!/mute=1/.test(previewSrc),
    'the clean URL carries no `mute`: the managed player would reject the whole URL');
  // Rebuilt from scratch: the builder starts at `?autoplay=1` and appends only the flags this
  // card owns. Round 10 made `controls` a function of the requested surface (`0` clean, `1` the
  // provider's own chrome), so the assertion pins the rewrite and the one flag, not the old
  // hardcoded string -- and managed-player proves both surfaces against the real allow-list.
  assert.match(previewSrc, /return 'https:\/\/' \+ host \+ '\/embed\/' \+ id \+ '\?autoplay=1' \+\s*\n?\s*'&controls=' \+ controls/,
    'the clean URL is rebuilt from scratch, so no inherited parameter can fail the allow-list');
  assert.match(previewSrc, /const controls = providerUI === true \? '1' : '0';/,
    'and the only surface flag is the one the owner asked for');
  assert.match(previewSrc, /if \(watchBrowser && watchState\.muted\) \{ queueControl\('unmute'\); return; \}/,
    'the speaker control unmutes a muted embed instead of hiding the picture');
  ok('a refused play is retried muted and unmuted by an explicit press');
}
console.log('video-actor-contract (' + passed + ' passed)');

// N12: a queue query carries the load number, and the two replies the queue reads come back tagged with it.
assert.match(actorSrc, /return \{ documentId, generation: actor\._queueLoad\.generation, videoId: /, 'the tag names document, load and video');
for (const kind of ['State', 'Control']) assert.ok(actorSrc.includes(`message.name === "${kind}") return queueTagged(this, message.data,`), kind + ' replies are tagged');
console.log('ok - queue replies carry the load tag');
