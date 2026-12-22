'use strict';
/* N12: the queue's player browser is reused, so after a new load it can still answer for an older one. Owner reports:
 * skip with "play next after" = 0 ran to the last video; autoplay was never attempted; black screen after remove.
 * The real parent guard and the real actor tag (both fenced) replay those three here; documents are plain objects. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { functionBlock, loadPure } = require('./helpers/source-blocks.cjs');
const src = fs.readFileSync('additional/video/ZentralVideoPreview.uc.js', 'utf8');
const actorSrc = fs.readFileSync('additional/video/content/ZentralVideoActor.sys.mjs', 'utf8');

const tagOf = loadPure([[actorSrc, 'queueTag']], 'queueReplyTag');
const parent = () => loadPure([[src, 'queueLoadGuard']], '({ begin: queueBeginLoad, retire: queueRetireDoc, retired: queueDocRetired, tag: queueLoadTag, current: queueReplyIsCurrent })');
let nextId = 1;
const page = (videoId) => ({ innerWindowId: nextId++, videoId, actor: {} });
// One query and its answer: what `shown` (the document in the browser right now) says to what the queue sends.
function ask(queue, shown, media) {
  const told = queue.tag();
  const reply = { ...media, queueTag: tagOf(shown.actor, told, shown.innerWindowId, '/embed/' + shown.videoId) };
  return queue.current(reply, told.generation, shown) ? reply : null;
}
const A = 'aaaaaaaaaaa', B = 'bbbbbbbbbbb', C = 'ccccccccccc';

{ // 1. skip at delay 0: the finished page still says `ended` after the next load began
  const q = parent(), first = page(A);
  q.begin({ load: 1 }, A);
  assert.ok(ask(q, first, { ended: true }), 'its own end is believed once');
  q.retire(first); q.begin({ load: 2 }, B);
  assert.equal(ask(q, first, { ended: true }), null, 'and never again, so the queue cannot run to the last video');
  const second = page(B);
  assert.ok(ask(q, second, { paused: true }), 'the new page is heard');
}
{ // 2. autoplay never attempted: the old page's "playing, has a clock" must not fill the new entry's first read,
  //    even when it was never asked before (skipped faster than one poll) and nothing retired it
  const q = parent(), old = page(A);
  q.begin({ load: 1 }, A);
  q.retire(old); q.begin({ load: 2 }, B);
  assert.equal(ask(q, old, { paused: false, currentTime: 40 }), null);
  const asked = page(A), r = parent();
  r.begin({ load: 1 }, A); ask(r, asked, {}); r.begin({ load: 2 }, B);
  assert.equal(ask(r, asked, { paused: false, currentTime: 40 }), null, 'a page told load 1 cannot become load 2');
}
{ // 3. black screen after remove: a page from a removed entry commits late, after the next load was already issued
  const q = parent();
  q.begin({ load: 1 }, A); q.begin({ load: 2 }, B); q.begin({ load: 3 }, C);
  assert.equal(ask(q, page(B), { paused: false }), null, 'it shows another video than the one expected');
  assert.ok(ask(q, page(C), { paused: true }));
}
{ // 4. a live document that is reused keeps its load number; a reply in flight across a load is dropped; old actors
  const q = parent(), doc = page(A);
  q.begin({ load: 1 }, A); ask(q, doc, {}); q.retire(doc); q.begin({ load: 1 }, A);
  assert.ok(ask(q, doc, {}), 'nothing was loaded, so it is still this load');
  const told = q.tag(); q.begin({ load: 2 }, B);
  assert.equal(q.current({ volume: 0 }, told.generation, doc), false, 'a late volume or mute reply');
  assert.equal(q.current({ paused: true }, q.tag().generation, page(B)), true, 'an untagged reply from a cached actor module');
}
{ // 5. wiring: retired before the lease goes, numbered before the first query, one gate, no extra message
  const unload = functionBlock(src, 'unloadWatch').text;
  assert.ok(unload.indexOf('queueRetireDoc(') > 0 && unload.indexOf('queueRetireDoc(') < unload.indexOf('ZentralMediaPlayer?.release(watchLease)'));
  const open = functionBlock(src, 'openWatch').text;
  assert.ok(open.indexOf('queueBeginLoad(watchLease') > 0 && open.indexOf('queueBeginLoad(watchLease') < open.indexOf('attachTransport(watchLease)'));
  const query = functionBlock(src, 'actorQuery').text;
  assert.match(query, /payload\.queueLoad = queueLoadTag\(\)/);
  assert.match(query, /queueReplyIsCurrent\(reply, payload\.queueLoad\.generation, global\)/);
  assert.equal((query.match(/sendQuery\(/g) || []).length, 1);
  assert.match(actorSrc, /"State"\) return queueTagged\(this, message\.data, this\.state\(\)\)/);
  assert.match(actorSrc, /"Control"\) return queueTagged\(this, message\.data, this\.control\(message\.data\)\)/);
  assert.doesNotMatch(src, /queueDocIsStale|watchStaleDoc/, 'the single stale-document guard is gone');
}
console.log('video-stale-document (5 groups passed)');
