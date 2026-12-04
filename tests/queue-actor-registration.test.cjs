'use strict';
/*
 * THE QUEUE'S TRANSPORT NEEDS A WINDOW ACTOR THAT EXISTED.
 *
 * The owner: "the progress bar stopped working, and ±10 s does nothing". The cause was one
 * conditional: `ensureActor()` — the only caller of `ChromeUtils.registerWindowActor` — ran
 * only when `liveBridgeEnabled() && rendererChoice() ∈ {auto,native,stream}`, which is false
 * when the experimental bridge is disabled (the DEFAULT). With no actor, every `State` and
 * every `Control` the queue sent resolved to `null`: no clock (bar frozen), no seek (±10 s,
 * scrubbing, ±arrow keys), and the only transport left was the provider's own UI.
 *
 * No test touched registration at all — the fakes always answered. This one reads the real
 * source for the two things that were wrong and cannot be seen in a fake:
 *   1. the queue registers the actor itself, so it never depends on the capture bridge;
 *   2. every message the queue sends renews the actor's document lease.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const card = fs.readFileSync(path.join(root, 'additional/video/ZentralVideoPreview.uc.js'), 'utf8');
let passed = 0;
const ok = (name) => { passed++; console.log('ok -', name); };

// ---- 1. the queue has its own path to registration -----------------------------------
{
  const at = card.indexOf('function ensureQueueActor()');
  assert.ok(at > 0, 'the queue owns a registration path');
  const body = card.slice(at, card.indexOf('function actorQuery('));
  assert.match(body, /ZentralVideoPreview\?\.ensureActor\?\.\(\)/,
    'it asks the card for the same actor the scan registers');
  // The failure this prevents: registration only under the capture bridge.
  const scheduler = fs.readFileSync(path.join(root, 'additional/video/controllers/ZentralVideoScheduling.js'), 'utf8');
  assert.match(scheduler, /deps\.liveBridgeEnabled\(\) &&/,
    'the scan still gates registration (that gate is why the queue needs its own path)');
  ok('the queue registers the window actor itself, not through the capture bridge');
}

// ---- 2. every queue message renews the lease and says what it is ---------------------
{
  const at = card.indexOf('function actorQuery(name, data)');
  const body = card.slice(card.indexOf('function queueActor()'), card.indexOf('function pollTransport()'));
  assert.match(body, /experimentalEnabled: true/,
    'a queue message authorises the document: without it the lease expires after 15 s');
  assert.match(body, /Object\.assign\(\{\}, data, \{ experimentalEnabled: true \}\)/,
    'and it keeps the caller\'s own payload (state/control arguments)');
  assert.match(body, /getActor\(ACTOR\)/);
  ok('every State/Control the queue sends carries the lease and its own payload');
}

// ---- 3. a silent press is not allowed any more ---------------------------------------
{
  assert.match(card, /t\("The player is not answering"\)/,
    'a press with no media says so instead of doing nothing');
  assert.match(card, /t\("No player yet: press play first"\)/);
  assert.match(card, /t\("The player refused that control"\)/,
    'a control the actor declines is reported');
  const send = card.slice(card.indexOf('function sendTransport(command)'), card.indexOf('function queueMedia()'));
  assert.equal((send.match(/notifyQueue/g) || []).length, 3,
    'all three silent paths (no media, null reply, thrown reply) now say something');
  ok('a refused or unanswered control is reported, never silent');
}

// ---- 4. the ±10 strips exist before a player does --------------------------------------
{
  const css = fs.readFileSync(path.join(root, 'additional/video/ZentralVideoPreview.css'), 'utf8');
  const edge = css.slice(css.indexOf('#zentral-video-watch-queue .zvp-queue-edge {'), css.indexOf('.zvp-queue-edge-back {'));
  assert.match(edge, /z-index: 3/, 'the strips sit above the poster, so they are there in every state');
  const poster = css.slice(css.indexOf('#zentral-video-watch-queue .zvp-queue-poster {'), css.indexOf('.zvp-queue-poster[hidden]'));
  assert.match(poster, /position: absolute/);
  assert.ok(/z-index/.test(edge) && !/z-index:\s*[4-9]/.test(poster),
    'the poster never paints over the strips');
  assert.match(card, /aria-disabled', String\(!ready\)/,
    'with no player the strips are marked unusable rather than pretending');
  ok('the ±10 strips are present and honest before a player exists');
}

console.log('queue-actor-registration (' + passed + ' passed)');
