'use strict';
// AUD-14: the existing checklist and Watch queue paragraph describe the
// actually implemented transition, without claiming rejected AUD-03 exists.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const root = process.env.AUD14_ROOT || path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const checklist = read('docs/video-audit-checklist.md');
const readme = read('additional/video/README.md');
assert.match(checklist, /play\s*→\s*⛶\s*→\s*⇤[\s\S]{0,240}same (?:playback )?(?:time|position)/i, 'AUD-14: explicit Big exit direction and same playback time');
assert.match(checklist, /fake[\s\S]{0,200}Gecko/i, 'fake tests must not be presented as Gecko evidence');
const start = readme.indexOf('**Watch queue in the big video UI.**');
const end = readme.indexOf('\n\n', start);
assert.ok(start >= 0 && end > start, 'Watch queue Big paragraph exists');
const paragraph = readme.slice(start, end);
assert.match(paragraph, /atomic/i, 'AUD-14: live Big moves are atomic or refused');
assert.match(paragraph, /refus/i, 'AUD-14: unavailable atomic move is refused');
assert.match(paragraph, /surfaceOwner[\s\S]{0,100}(?:not|no)/i, 'AUD-14: do not invent rejected surfaceOwner');
console.log('AUD-14: Big exit and truthful ownership documentation checked');
