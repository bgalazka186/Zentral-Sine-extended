'use strict';
// The current work queue must classify every uncancelled, marker-open VQ row exactly once.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const todo = fs.readFileSync(path.join(root, 'TODO_OPEN_ITEMS.md'), 'utf8');
const plan = fs.readFileSync(path.join(root, 'TODO_EXECUTION_INDEX.md'), 'utf8');
const rows = [];
let current = null;
for (const line of todo.split('\n')) {
  const head = /^- \*\*(VQ-[\d.]+)\*\*/.exec(line);
  if (head) {
    if (current) rows.push(current);
    current = { id: head[1], text: line };
  } else if (current && /^- \*\*|^#{2,3} /.test(line)) {
    rows.push(current); current = null;
  } else if (current) current.text += '\n' + line;
}
if (current) rows.push(current);
const open = rows.filter(row => !row.text.includes('[done') && row.id !== 'VQ-12.2').map(row => row.id).sort();
const section = plan.split('<!-- VQ-RECONCILIATION-BEGIN -->')[1]?.split('<!-- VQ-RECONCILIATION-END -->')[0];
assert.ok(section, 'the current reconciliation section is present');
const seen = [];
for (const line of section.split('\n').filter(line => line.startsWith('- **'))) {
  const match = /^- \*\*.+ \((\d+)\):\*\*/.exec(line);
  assert.ok(match, 'each category states its count');
  const ids = [...line.matchAll(/`(VQ-\d+\.\d+)`/g)].map(m => m[1]);
  assert.equal(ids.length, Number(match[1]), 'category count agrees with listed rows');
  seen.push(...ids);
}
assert.equal(new Set(seen).size, seen.length, 'each open VQ row has exactly one primary category');
assert.deepEqual(seen.sort(), open, 'the reconciliation contains every uncancelled marker-open VQ row and no done rows');
assert.match(plan, new RegExp(`\\*\\*${open.length} uncancelled rows remain open\\*\\*`), 'the current open count matches');
console.log(`ok - ${open.length} uncancelled open VQ rows reconciled exactly once`);
