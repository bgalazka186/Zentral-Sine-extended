'use strict';
// AUD-10 / AGENTS B5: scoped, conservative source guard, not a JS parser.
// Checks named functions and all declared queueBig* functions, including nested
// callbacks. Comment-only catch bodies count as empty. Notes monolith excluded.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { functionBlock } = require('./helpers/source-blocks.cjs');
const root = process.env.AUD10_ROOT || path.resolve(__dirname, '..');
const files = {
  'additional/video/ZentralVideoPreview.uc.js': ['queueTopLayer', 'setQueueBig', 'playWatch', 'openWatch', 'unloadWatch', 'moveCardKeepingPlayer'],
  'additional/video/controllers/ZentralVideoEnlarge.js': ['open', 'close'],
  'additional/video/controllers/ZentralVideoSidebar.js': ['mount'],
  'loader/ZentralMediaPlayer.js': ['open', 'release', 'preserveAcrossMoves'],
};
const failures = [];
for (const [file, fixed] of Object.entries(files)) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const names = file.endsWith('ZentralVideoPreview.uc.js')
    ? [...new Set([...fixed, ...[...source.matchAll(/\bfunction\s+(queueBig\w*)\s*\(/g)].map(m => m[1])])]
    : fixed;
  for (const name of names) {
    const body = functionBlock(source, name).text;
    const empty = [...body.matchAll(/catch\s*(?:\(\s*\w+\s*\))?\s*\{\s*(?:(?:\/\*[\s\S]*?\*\/|\/\/[^\n]*)\s*)*\}/g)];
    if (empty.length) failures.push(`${file} ${name}: ${empty.length} empty catch(es)`);
  }
}
assert.deepEqual(failures, [], 'critical move, lease and top-layer paths must not swallow errors');
console.log('AUD-10: no empty catches in the scoped critical function bodies');
