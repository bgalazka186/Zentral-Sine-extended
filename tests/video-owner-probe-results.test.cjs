'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const todo=fs.readFileSync('TODO_OPEN_ITEMS.md','utf8'), index=fs.readFileSync('TODO_EXECUTION_INDEX.md','utf8');
function row(id) { const start=todo.indexOf('- **'+id+'**'), end=todo.indexOf('\n- **VQ-',start+1);return start<0?'':todo.slice(start,end<0?undefined:end); }
const a=row('VQ-3.5'),t=row('VQ-1.19'),s=row('VQ-11.3'),m=row('VQ-11.8');
assert.match(a,/default=1 permission=0 autoplay=paused-at-start paused=yes clock=zero/,'initial autoplay result saved');
assert.match(a,/provider click[\s\S]*audio plays[\s\S]*our play button[\s\S]*no audio/i,'contrasting click observations saved');
assert.match(a,/not prove[\s\S]*cause/i,'permission result does not prove cause');
assert.match(a,/older installed mod[\s\S]*muted=unknown volume=unknown/i,'old mod probe limitation recorded');
assert.match(a,/muted=no volume=positive[\s\S]*muted=yes volume=positive[\s\S]*muted=no volume=positive/i,'updated mod audio observations retained in order');
assert.match(t,/clock=advancing playing=yes paused=no autoplay=no-media entry=failed:no-media/,'contradictory Twitch output saved');
assert.match(t,/not.*refus/i,'do not infer provider refusal from playback');
assert.match(s,/picture visible \(owner observation; attachment integration not tested\)/,'owner snapshot result saved');
assert.match(s,/restricted Notes/i,'snapshot integration limitation retained');
assert.match(m,/next-supported=no previous-supported=no/,'media capability result saved');
assert.match(m,/hardware[\s\S]*not.*observ/i,'hardware routing remains unobserved');
for(const id of ['VQ-1.19','VQ-11.3','VQ-11.8']) assert.match(index,new RegExp(id.replace('.','\\.')+'[\\s\\S]{0,280}owner','i'),id+' index updated');
console.log('owner video probe results documented with limits');
