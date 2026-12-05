'use strict';
/* THE "TWO PLAYERS" RULE MUST NOT APPLY IN AUDIO ONLY.
 *
 * The owner: "the clone player disappears completely when I turn on embedded video", and then,
 * precisely: "search for all rules that say the two players cannot coexist, because the clone
 * player disappears completely when I turn on embedded video ... this rule should STOP in audio
 * only mode".
 *
 * There are exactly three such rules, and all three were written for the case where both
 * surfaces would draw a PICTURE at once. Audio only draws no queue picture at all (its stage is
 * height 0), so the clone is the only picture there is -- and the rule that keeps two pictures
 * apart has nothing to keep apart. All three now yield in audio only, and this file pins all
 * three, because two of them alone still leave the owner with no picture:
 *
 *   1. opening the embed tears the clone down          (openWatch)
 *   2. the preview card is marked as yielded           (syncWatchSurface)
 *   3. the yielded flag collapses the card to its head (the CSS rule)
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const card = fs.readFileSync(path.join(root, 'additional/video/ZentralVideoPreview.uc.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'additional/video/ZentralVideoPreview.css'), 'utf8');

// ---- 1. the teardown ------------------------------------------------------------------------
{
  const at = card.indexOf('function openWatch(entry, startSeconds)');
  assert.ok(at > 0, 'the embed is opened in one place');
  // The window is measured against the teardown itself, not a fixed count of characters: a
  // one-line fix elsewhere in `openWatch` (VQ-1.1's `cleanPlayerSrc` fallback) used to push the
  // line past a magic 1400 and fail a test about something else.
  const stop = card.indexOf('function openWatch(', at + 1);
  const body = card.slice(at, stop > at ? card.lastIndexOf('\n        }', stop) : at + 2000);
  assert.match(body, /!watchAudioOnly && window\.ZentralMediaPlayer\?\.current\?\.owner !== 'queue'/,
    'the clone is torn down only when the queue will actually draw a picture');
  assert.match(body, /stopPreviewSurface/, 'and the hook that does it is still there');
  console.log('ok - opening the embed does not tear the clone down in audio only');
}

// ---- 2. the yield flag ----------------------------------------------------------------------
{
  const at = card.indexOf('function syncWatchSurface(lease)');
  const body = card.slice(at, at + 1600);
  assert.match(body, /lease\?\.owner === 'queue' && !watchAudioOnly/,
    'the preview card yields only when the queue draws a picture');
  assert.match(body, /data-queue-audio-only/,
    'and audio-only is recorded on the card, so the CSS can honour it even from a stale flag');
  console.log('ok - the preview card does not yield to a queue that draws nothing');
}

// ---- 3. the CSS -----------------------------------------------------------------------------
{
  const rule = css.slice(css.indexOf('[data-yielded-to-queue]'), css.indexOf('[data-yielded-to-queue]') + 300);
  assert.match(rule, /:not\(\[data-queue-audio-only\]\)/,
    'the collapse rule exempts audio only: a stale flag alone cannot hide the picture');
  assert.ok(!/^#zentral-video-preview\[data-yielded-to-queue\]\s*>\s*:not\(\.zvp-card-head\)/m.test(css),
    'there is no unexempted collapse rule left');
  console.log('ok - the collapse rule stops in audio only');
}

// ---- 4. and the mode switch re-applies the decision both ways -------------------------------
{
  const at = card.indexOf('function setAudioOnly(on)');
  const body = card.slice(at, at + 900);
  assert.match(body, /syncWatchSurface\(/, 'entering or leaving audio only re-decides the yield');
  assert.match(body, /previewAgain/, 'and entering it brings the clone back');
  // The hook has to exist: a call to a name nobody publishes is how a "fix" does nothing.
  assert.match(card, /previewAgain: \(\) =>/, 'the preview publishes the hook the queue calls');
  console.log('ok - the mode switch restarts the clone and re-applies the rule');
}

// ---- 5. the queue's own picture stays hidden in audio only ---------------------------------
{
  // The exemption must not become "both pictures are fine": the queue's stage is still 0 tall.
  assert.match(css, /\[data-audio-only\] \.zvp-queue-stage \{ aspect-ratio: auto; height: 0;/,
    'the queue still draws no picture in audio only: that is what makes the exemption safe');
  console.log('ok - the exemption cannot put two pictures on screen');
}

console.log('audio-only-one-picture (5 passed)');
