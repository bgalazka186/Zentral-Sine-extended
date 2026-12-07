'use strict';
// VQ-4.9: the documented group path must not deny the already implemented append path.
const fs = require('node:fs'), assert = require('node:assert/strict');
const readme = fs.readFileSync('additional/video/README.md', 'utf8');
const paragraph = readme.split('\n').find(line => line.startsWith('**Which group?**'));
assert.ok(paragraph, 'group instructions exist');
assert.doesNotMatch(paragraph, /Close an existing player or queue first\./, 'running queues must not be described as a refusal');
assert.match(paragraph, /running queue.*append/i, 'group instructions describe append to a running queue');
assert.match(paragraph, /foreign player/i, 'foreign player refusal remains distinct');
console.log('VQ-4.9 group documentation contract passed');
