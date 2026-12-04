'use strict';
/* tools/console/audio-only-probe.js answers the owner's round-6 report — "when in audio only
 * mode the feature does not find it automatically like it used to" — for the FIRST FALLBACK
 * surface, which is what renders while the page video is visible.
 *
 * A probe that prints a line is not a test; a probe that cannot tell a working window from a
 * broken one is a liability. This replays both shapes and checks the verdict moves.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'tools', 'console', 'audio-only-probe.js'), 'utf8');

function world(probe) {
  const scope = { window: { ZentralVideoPreview: probe === undefined ? {} : { audioOnlyProbe: () => probe } } };
  return String(vm.runInNewContext(src, scope));
}

// The healthy shape: a picture mode is still set, nothing fell back, the queue holds a player.
const healthy = {
  source: { kind: 'video', paused: false },
  preview: { mode: 'frame-native', requested: 'auto', fallbackReason: '', picture: true },
  queue: { ready: true, size: 1 },
  enlarged: false, yielded: true, cardSize: { w: 300, h: 190 },
};
{
  const line = world(healthy);
  assert.match(line, /^RESULT: /, line);
  assert.match(line, /source=video/, 'the source is still a video');
  assert.match(line, /mode=frame-native/, 'the mode that renders it is named');
  assert.match(line, /reason=—/, 'no fallback reason means nothing fell back');
  assert.match(line, /queue=ready/);
  assert.match(line, /card=300×190/);
  console.log('ok - a working window reports its mode, its reason and its size');
}
const lost = { ...healthy, preview: { mode: null, requested: 'auto', fallbackReason: 'Power saving: original video is visible', picture: false } };
{
  // The shape the owner describes: audio only, and the preview lost the source.
  const line = world(lost);
  assert.match(line, /mode=—/, 'a missing mode is visible, not blank');
  assert.match(line, /picture=no/);
  assert.match(line, /reason=Power saving/, 'the fallback reason is the diagnosis, so it is printed');
  console.log('ok - a preview that lost the source shows an empty mode and the reason why');
}
{
  // Audio only may legitimately keep the mode and only hide the picture: that must read as
  // healthy, because it is. If both shapes looked the same the probe would be useless.
  const hidden = { ...healthy, preview: { ...healthy.preview, picture: false } };
  const line = world(hidden);
  assert.match(line, /mode=frame-native/);
  assert.match(line, /picture=no/);
  // Both say "no picture"; only one of them lost the renderer. They must not read alike.
  assert.match(line, /reason=—/);
  assert.notEqual(line.replace(/card=\S+/, ''), world(lost).replace(/card=\S+/, ''));
  console.log('ok - "picture hidden but mode alive" is distinguishable from "mode lost"');
}
{
  const line = world({ error: 'boom' });
  assert.match(line, /source=—/, 'an erroring probe still prints one parseable line');
  assert.match(line, /^RESULT: /, line);
  console.log('ok - a broken probe degrades to one line instead of throwing');
}
// It must stay read-only: this paste runs in the owner's window while a video plays.
assert.ok(!/\.pause\(|\.play\(|prefs|setBoolPref|currentTime\s*=/.test(src.replace(/\/\/.*$/gm, '')),
  'the probe only reads: it never plays, pauses, seeks or writes a preference');
assert.ok(!/wrappedJSObject|contentDocument|messageManager/.test(src),
  'and it never reaches into a page document or a frame script');
console.log('audio-only-probe-snippet (4 passed)');
