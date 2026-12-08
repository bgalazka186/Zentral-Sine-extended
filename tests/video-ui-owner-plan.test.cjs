'use strict';
const assert=require('node:assert/strict'), fs=require('node:fs');
const todo=fs.readFileSync('TODO_OPEN_ITEMS.md','utf8'), plan=fs.readFileSync('TODO_EXECUTION_INDEX.md','utf8');
function row(id) { const start=todo.indexOf('- **'+id+'**'), end=todo.indexOf('\n- **VQ-',start+1); return start<0?'':todo.slice(start,end<0?undefined:end); }
const icons=row('VQ-1.35'),bar=row('VQ-1.36'),full=row('VQ-1.37');
assert.match(icons,/duplicat/i,'duplicated icon report recorded');
assert.match(icons,/different (?:actions|functions)/i,'distinct actions must not be conflated');
assert.match(bar,/unreadable/i,'top bar readability report recorded');
assert.match(bar,/fullscreen/i,'fullscreen legibility included');
assert.match(full,/whole screen/i,'fullscreen coverage expectation recorded');
assert.match(full,/hover/i,'hover reveals fullscreen controls');
assert.match(full,/keyboard/i,'keyboard accessibility retained');
assert.match(full,/performance/i,'fullscreen performance guarded');
assert.match(full,/no .*?(?:poll|timer|animation)/i,'no gratuitous recurring work');
for(const id of ['VQ-1.35','VQ-1.36','VQ-1.37'])assert.ok(plan.includes(id),id+' planned');
assert.match(plan,/three-second notice and ⊘/, 'live countdown instructions name the current cancel icon');
console.log('owner video UI planning guard passed');
