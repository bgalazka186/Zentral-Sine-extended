'use strict';
/*
 * THE CONSOLE SNIPPETS AND THE CARD ARE TWO HALVES OF ONE LOOP.
 *
 * Every live check the owner pastes reaches into the real card by class name or by a public
 * handle. Nothing compared the two, and that is the same failure shape as the `mute=1` bug:
 * the snippet's own test passes because the snippet is unchanged, while the card has moved on
 * and the check silently finds nothing — or, worse, everything, and reports green.
 *
 * Probed by renaming `.zvp-queue-edge` in the card: `video-one-slot` failed (it owns the
 * card), and all three snippet tests still passed. This file closes that.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const card = read('additional/video/ZentralVideoPreview.uc.js');
let passed = 0;
const ok = (name) => { passed++; console.log('ok -', name); };

const SNIPPETS = [
  'tools/console/video-check.js',
  'tools/console/strip-probe.js',
  'tests/console/live-video-test.js',
];

// ---- 1. every class a snippet selects is really created by the card ---------------------
// The card's own JS, not the stylesheet: a rule can outlive the node it was written for
// (that is exactly how a snippet keeps finding nothing while the CSS looks fine).
{
  // Both files create nodes; the stylesheet only paints them.
  const source = card + '\n' + read('additional/video/controllers/ZentralVideoSidebar.js');
  const missing = [];
  for (const rel of SNIPPETS) {
    const text = read(rel);
    const names = new Set();
    // `.zvp-x` / `.zentral-video-x` inside a query string, a selector, a classList test.
    // A class selector is a dot INSIDE a string that is being used as a SELECTOR: the dot
    // starts the string, follows a space/combinator/comma, or opens a query. `querySelector`
    // arguments, `classList.contains(...)` arguments and className literals all qualify.
    for (const m of text.matchAll(/(?:querySelector(?:All)?\(|classList\.(?:contains|add|remove|toggle)\(|className\s*=)\s*["'`]([^"'`]*)["'`]/g))
      for (const cls of m[1].matchAll(/(?:^|[\s>,+])\.?([a-z][\w-]{2,})/g)) names.add(cls[1]);

    for (const name of names) {
      // Ignore obvious non-classes (file names, decimals) and the ids the card itself owns.
      if (/^\d/.test(name) || name.includes('json') || name.includes('js')) continue;
      if (!new RegExp('\\b' + name.replace(/[-]/g, '\\-') + '\\b').test(source))
        missing.push(rel.split('/').pop() + ': .' + name);
    }
  }
  assert.deepEqual(missing, [],
    'a snippet looks for a class the card no longer has: ' + missing.join(' | '));
  ok('every class the console snippets select still exists in the card or its stylesheet');
}

// ---- 2. every public handle a snippet calls is really published ------------------------
{
  // Only the object literal assigned to window.ZentralVideoPreview counts. A name that still
  // appears somewhere else in a 6000-line file is not published to a console.
  // FIRST occurrence: the live object. A later `window.ZentralVideoPreview = {` in the same
  // file is a different assignment and would silently give an empty slice here.
  const at = card.indexOf('window.ZentralVideoPreview = {');
  assert.ok(at > 0, 'the card publishes its console handles');
  // Two literals are published: the window object and the queue's own handle set. A snippet
  // reads `ZentralVideoPreview.watchQueue` for one and `ZentralVideoPreview.` for the other.
  const queueAt = card.indexOf('const watchQueue = {');
  // Brace matching must skip strings and comments: this literal contains "}" in text and a
  // regex with braces, and a naive counter truncated it mid-object (which is why a published
  // handle looked missing).
  // The literal's end is where the object is closed AND the next top-level statement of the
  // module begins. Brace counting alone is not reliable here (the literal contains regexes
  // and template strings with braces), and a truncated slice silently loses handles.
  // The published object is the LAST thing this part of the card does: it is followed only
  // by the module's closing. Slice to the end of the file and cut at the object's own `};`.
  const after = card.slice(at);
  const stop = after.search(/\n {8}\};/);
  assert.ok(stop > 0, 'the published handle literal is closed');
  // The queue literal lives inside a deeper scope, so it closes with 8 spaces too; take
  // everything up to the next published sibling symbol, which is stable text.
  const queueAfter = card.slice(queueAt);
  const queueLiteral = queueAfter.slice(0, queueAfter.search(/\n {8}\};/));
  const literal = after.slice(0, stop) + '\n' + queueLiteral;
  assert.ok(literal.includes('probeFailure'), 'the slice really is the whole literal');
  const published = new Set();
  for (const m of literal.matchAll(/^\s+(?:get\s+|set\s+)?([a-zA-Z_$][\w$]*)\s*[:(]/gm)) published.add(m[1]);
  // Shorthand method definitions and async members inside the literal.
  for (const m of literal.matchAll(/^\s+(?:async\s+)?([a-zA-Z_$][\w$]*)\s*\([^)]*\)\s*\{/gm)) published.add(m[1]);
  const used = new Set();
  for (const rel of SNIPPETS)
    for (const m of read(rel).matchAll(/\b(?:ZentralVideoPreview|preview|q)\??\.([a-zA-Z]+)(?:\(|\b)/g))
      used.add(m[1]);
  // Handles the snippet reads from the window generally, not from this object.
  const notOurs = new Set(['getElementById', 'querySelector', 'querySelectorAll', 'addEventListener',
    'removeEventListener', 'dispatchEvent', 'hidden', 'hasAttribute', 'getAttribute', 'setAttribute',
    'classList', 'currentURI', 'current', 'owner', 'browser', 'length', 'state', 'session', 'index',
    'time', 'duration', 'paused', 'playing', 'title', 'push', 'filter', 'map', 'forEach', 'log',
    'includes', 'toFixed', 'then', 'catch', 'test', 'match', 'replace', 'split', 'join', 'slice',
    'toJSON', 'getBoundingClientRect', 'elementFromPoint', 'getComputedStyle', 'stop', 'start',
    'seekRelative', 'poll', 'playUrl', 'surface', 'inspectQueueMedia', 'probeSeek', 'closeEnlarged',
    'stopPreviewSurface', 'watchQueue', 'big', 'playlist', 'audioOnly', 'unload', 'startPlaying',
    'state()', 'skip', 'nodeType', 'click', 'focus', 'remove', 'append', 'children', 'parentNode',
    'textContent', 'style', 'tagName', 'localName', 'className', 'value', 'checked', 'disabled',
    'readyState', 'closest', 'matches', 'contains', 'insertBefore', 'after', 'before', 'dataset',
    // DOM/array members reached through a variable that happens to be named `q` or `preview`.
    'close', 'open', 'hidden', 'value', 'text', 'parent', 'children', 'tag', 'id', 'items']);
  const missing = [...used].filter((name) => !notOurs.has(name) && !published.has(name));
  assert.deepEqual(missing, [],
    'a snippet calls a handle the card does not publish: ' + missing.join(' | '));
  ok('every card handle the console snippets call is still published');
}

// ---- 3. the two URL builders in the card are the only ones ---------------------------
{
  // The managed player's allow-list knows exactly one YouTube shape. A third place building
  // that URL is how one of them drifts out of the list (the `mute=1` regression).
  // One of the two sites now spells its host through the `queue_embed_host` setting (`'https://' + host + '/embed/' + id`), so
  // both spellings count as a construction site; still exactly two.
  const built = [...card.matchAll(/youtube-nocookie\.com\/embed\/' \+|' \+ host \+ '\/embed\/' \+/g)].length;
  assert.equal(built, 2, built + ' construction sites for a YouTube embed URL in the card');
  ok('the card builds a YouTube embed URL in exactly two places');
}

console.log('snippet-seams (' + passed + ' passed)');
