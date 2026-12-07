'use strict';
// AUD-12 conservative guard: inventory all textual insertion-call candidates,
// not just names guessed to contain browsers. This deliberately over-matches.
// It cannot inspect runtime aliases/dynamic property access, Gecko semantics,
// generated bundles, or the Notes monolith (which is excluded by instruction).
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(process.env.AUD12_ROOT || path.join(__dirname, '..'));
const inventoryPath = path.join(root, 'tests/fixtures/browser-reparent-inventory.json');
const expected = JSON.parse(fs.readFileSync(inventoryPath, 'utf8'));
const methods = /\b(?:appendChild|insertBefore|append|after|before|replaceChildren)\s*\(/g;
const rows = [];
function walk(dir) {
  for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) walk(rel);
    else if (/\.(?:js|mjs)$/.test(entry.name) && !entry.name.endsWith('.standalone.uc.js') &&
      rel !== 'additional/notes/ZentralNotes.uc.js') {
      for (const line of fs.readFileSync(path.join(root, rel), 'utf8').split('\n')) {
        const matches = [...line.matchAll(methods)];
        for (let i = 0; i < matches.length; i++) rows.push(rel + ' | ' + line.trim());
      }
    }
  }
}
for (const dir of ['additional/video', 'additional/notes', 'loader']) walk(dir);
rows.sort();
assert.deepEqual(rows, expected, 'insertion call inventory changed: investigate browser ownership and update the list');
console.log('AUD-12: ' + rows.length + ' insertion-call candidates match the reviewed inventory (Notes monolith excluded)');
