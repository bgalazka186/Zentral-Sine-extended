'use strict';
/* The queue's player browser is REUSED for the next video (the real-tab host keeps one browser for the whole queue). Releasing a
 * lease and opening the next one happens in one breath, but the NAVIGATION is not: until it commits, the browser still shows the
 * previous document -- a finished video -- and the poll read it as the NEW entry's page. Owner reports on 3.6.18-3.6.20:
 *   - with "play next after" = 0 the queue skipped to the last video and did not play it (the old page said `ended`, and `ended`
 *     counted for the new entry, again and again);
 *   - autoplay looked broken (the old page's "playing / has a clock" filled the new entry's first autoplay read, so the real start
 *     was never attempted).
 * This pins the guard: which document was left behind, when it stops being stale, and that every place that reads a page for the
 * current entry asks. FAKE-SUBSET: the guard is lifted from the real file; the browsers and documents are plain objects. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { functionBlock } = require('./helpers/source-blocks.cjs');
const src = fs.readFileSync('additional/video/ZentralVideoPreview.uc.js', 'utf8');

const sandbox = () => vm.runInNewContext('let watchStaleDoc = null;\n' + functionBlock(src, 'queueDocIsStale').text +
  '\n({ stale: queueDocIsStale, set: (v) => { watchStaleDoc = v; }, get: () => watchStaleDoc })', {});
const A = { name: 'browser A' }, B = { name: 'browser B' }, OLD = { name: 'old document' }, NEW = { name: 'new document' };

{ // 1. the guard: stale exactly while the browser still shows the document that was left
  const g = sandbox();
  assert.equal(g.stale(A, OLD), false, 'nothing was left behind: nothing is stale');
  g.set({ browser: A, global: OLD });
  assert.equal(g.stale(A, OLD), true, 'the document of the video we left is stale');
  assert.equal(g.stale(A, OLD), true, '...and stays stale for as long as the browser shows it (every poll, not just the first)');
  assert.equal(g.stale(A, null), false, 'no document right now is not evidence of another one: the guard is kept');
  assert.notEqual(g.get(), null);
  assert.equal(g.stale(A, NEW), false, 'the navigation committed: a different document is the new entry\'s');
  assert.equal(g.get(), null, 'and the guard is spent');
  assert.equal(g.stale(A, OLD), false, 'a spent guard never comes back');
  g.set({ browser: A, global: OLD });
  assert.equal(g.stale(B, OLD), false, 'another browser has no stale document'); assert.equal(g.get(), null);
}
{ // 2. the sequence from the report, with the real guard: the poll decision is `ended && !watchEnded` on whatever media it was given
  const g = sandbox();
  let watchEnded = false, advances = 0;
  const poll = (browser, global, media) => {
    if (media && g.stale(browser, global)) media = null;                // exactly the line in refreshQueueClock
    if (media && media.ended === true && !watchEnded) { watchEnded = true; advances++; return 'advance'; }
    return media ? 'media' : 'no-media';
  };
  // video 1 ends in the OLD document: the queue advances once and starts video 2 in the same browser
  assert.equal(poll(A, OLD, { ended: true }), 'advance');
  g.set({ browser: A, global: OLD }); watchEnded = false;               // unloadWatch(): the old document is recorded, the new entry resets `ended`
  // the navigation has not committed: the poll still reaches the OLD document, which still says `ended`
  assert.equal(poll(A, OLD, { ended: true }), 'no-media', 'the finished video is not the new entry');
  assert.equal(poll(A, OLD, { ended: true }), 'no-media');
  assert.equal(advances, 1, 'the queue did NOT advance again (this was the race to the last item at delay 0)');
  // the new document commits and plays: its first read is the first read of the entry
  assert.equal(poll(A, NEW, { ended: false, paused: true, currentTime: 0 }), 'media', 'a paused new document is a real "paused at start", so autoplay gets its chance');
  assert.equal(advances, 1);
  assert.equal(poll(A, NEW, { ended: true }), 'advance', 'and the NEW document\'s own end still advances'); assert.equal(advances, 2);
}
{ // 3. wiring: the guard is armed where a lease ends, dropped where a different browser opens, and asked wherever a page is read
  const unload = functionBlock(src, 'unloadWatch').text;
  assert.match(unload, /watchStaleDoc = leaving \? \{ browser: watchBrowser, global: leaving \} : null;/);
  assert.ok(unload.indexOf('watchStaleDoc =') < unload.indexOf('ZentralMediaPlayer?.release(watchLease)'), 'recorded BEFORE the lease (and the browser reference) is released');
  const open = functionBlock(src, 'openWatch').text;
  assert.match(open, /watchStaleDoc && watchStaleDoc\.browser !== b\) watchStaleDoc = null;/, 'a fresh browser clears it');
  assert.ok(open.indexOf('watchStaleDoc') < open.indexOf('attachTransport(watchLease)'));
  const clock = functionBlock(src, 'refreshQueueClock').text;
  const guard = "if (media && typeof queueDocIsStale === 'function' && queueDocIsStale(browser, global)) media = null;";
  assert.ok(clock.includes(guard), 'the clock poll treats the stale document as "no media yet"');
  assert.ok(clock.indexOf(guard) < clock.indexOf('if (!media) {'), 'before any use of the media');
  assert.ok(clock.indexOf(guard) < clock.indexOf('recordAutoplay('), 'so the first autoplay read is the NEW document\'s');
  assert.match(functionBlock(src, 'queueMedia').text, /queueDocIsStale\(browser, hit\.global\)\) return null;/, 'and so is every control that goes through queueMedia()');
}
console.log('video-stale-document (3 groups passed)');
