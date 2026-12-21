'use strict';
/* N04: when the queue's YouTube player falls back to a bare browser, SponsorBlock and the ad blocker do not run for it, and nothing
 * said so. The hint is ONE sentence in the existing notice slot, once per queue session, never when the owner switched the host-tab
 * setting off, never for a hosted player, never for a non-YouTube one. The real function is lifted from the card. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { functionBlock } = require('./helpers/source-blocks.cjs');
const src = fs.readFileSync('additional/video/ZentralVideoPreview.uc.js', 'utf8');
const SENTENCE = 'Add-ons such as SponsorBlock and the ad blocker are not active for this video';

function world({ status, lease = { src: 'https://www.youtube-nocookie.com/embed/aaaaaaaaaaa?autoplay=1', hosted: false }, session = 1 } = {}) {
  const notes = [];
  const sandbox = { watchSession: session, watchLease: lease, notifyQueue: (m) => notes.push(m), t: (s) => s,
    window: { ZentralMediaPlayer: { hostStatus: () => status } } };
  vm.runInNewContext('let watchHostHintSession = -1;\n' + functionBlock(src, 'queueHostHint').text + '\nthis.run = queueHostHint; this.get = () => watchHostHintSession;', sandbox);
  return { run: () => sandbox.run(), notes, sandbox, get: () => sandbox.get() };
}
const bare = (reason) => ({ state: 'bare', reason, setting: true, bridge: false, idleTimer: false });

{ // every reason that is NOT the owner's own choice shows the sentence, once
  for (const reason of ['no-bridge', 'bridge-refused', 'acquire-failed', 'no-mover', 'dead-browser']) {
    const w = world({ status: bare(reason) }); w.run();
    assert.deepEqual(w.notes, [SENTENCE], reason + ': the sentence is shown');
    w.run(); w.run(); assert.equal(w.notes.length, 1, reason + ': once per queue session, not per video');
  }
}
{ // a new queue session shows it again
  const w = world({ status: bare('no-bridge') }); w.run(); w.sandbox.watchSession = 2; w.run();
  assert.equal(w.notes.length, 2, 'a new queue is a new session');
}
{ // never when it would be noise or wrong
  assert.equal(world({ status: bare('setting-off') }).notes.length + (() => { const w = world({ status: bare('setting-off') }); w.run(); return w.notes.length; })(), 0, 'the owner switched the setting off: no hint');
  const hosted = world({ status: { state: 'hosted', reason: null }, lease: { src: 'https://www.youtube-nocookie.com/embed/aaaaaaaaaaa?autoplay=1', hosted: true } }); hosted.run();
  assert.equal(hosted.notes.length, 0, 'a hosted player: nothing to say');
  const stale = world({ status: bare('no-bridge'), lease: { src: 'https://player.twitch.tv/?channel=x&parent=player.twitch.tv&autoplay=true', hosted: false } }); stale.run();
  assert.equal(stale.notes.length, 0, 'a Twitch player: the status is about an EARLIER YouTube player, so it says nothing');
  const none = world({ status: undefined }); none.run(); assert.equal(none.notes.length, 0, 'no status API: no hint');
  const thrower = world({ status: bare('no-bridge') }); thrower.sandbox.window.ZentralMediaPlayer.hostStatus = () => { throw new Error('x'); }; thrower.run();
  assert.equal(thrower.notes.length, 0, 'a failing status read never breaks opening a player');
}
{ // wiring: asked from the success path of openWatch only, and guarded for the sandboxes that lift openWatch
  const open = functionBlock(src, 'openWatch').text;
  assert.match(open, /if \(typeof queueHostHint === 'function'\) queueHostHint\(\);\s*\n\s*watchControls\(\);\s*\n\s*return true;/);
  const pl = JSON.parse(fs.readFileSync('extension/settings/i18n/pl.json', 'utf8'));
  assert.ok(pl[SENTENCE], 'Polish for the sentence');
}
console.log('video-host-hint (4 groups passed)');
