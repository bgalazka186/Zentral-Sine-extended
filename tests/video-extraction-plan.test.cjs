'use strict';
// AUD-15: guard the plan, not a refactor. Source remains the runtime owner.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const root = process.env.AUD15_ROOT || path.resolve(__dirname, '..');
const index = fs.readFileSync(path.join(root, 'TODO_EXECUTION_INDEX.md'), 'utf8');
const rows = ['AUD-15a', 'AUD-15b', 'AUD-15c', 'AUD-15d', 'AUD-15e'];
for (const id of rows) {
  const marker = '**' + id + ' —';
  const at = index.indexOf(marker);
  assert.ok(at >= 0, id + ': planned extraction row exists');
  const next = index.indexOf('\n\n', at);
  assert.ok(next > at, id + ': bounded row exists');
  const row = index.slice(at, next);
  assert.match(row, /controllers\/ZentralVideo\w+\.js/, id + ': target controller named');
  assert.match(row, /without changing (?:a line|function bodies)/i, id + ': no behavior change in function bodies');
  assert.match(row, /tests green/i, id + ': green-test acceptance');
  assert.match(row, /neighbor/i, id + ': neighboring surface named');
}
assert.match(index, /AUD-15[\s\S]{0,10000}no refactor/i, 'AUD-15 itself performs no refactor');
console.log('AUD-15: one-controller rows and no-behavior-change acceptance checked');
