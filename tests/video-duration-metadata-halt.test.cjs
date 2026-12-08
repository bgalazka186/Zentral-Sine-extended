'use strict';
// The halt prevents unverified discovery data being presented as a full duration.
const assert=require('node:assert/strict'),fs=require('node:fs');
const todo=fs.readFileSync('TODO_OPEN_ITEMS.md','utf8');
const index=fs.readFileSync('TODO_EXECUTION_INDEX.md','utf8');
const row=todo.slice(todo.indexOf('- **VQ-11.14**'),todo.indexOf('### Phase 12.'));
assert.match(row,/planTabPlay` supplies only URL and title/i,'tab source shape is recorded');
assert.match(row,/discovery.*ad.*identity/is,'discovery ad and identity limits are recorded');
assert.match(row,/halted.*verif/i,'unverified metadata path stays halted');
assert.match(index,/VQ-11\.14.*halted/is,'halt appears in execution index');
console.log('VQ-11.14 metadata halt documentation guard passed');
