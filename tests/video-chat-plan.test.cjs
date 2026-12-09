'use strict';
// The owner changed the tab/confirmation contract; see work/stream-chat-implementation-plan.md.
const assert = require('node:assert/strict'), fs = require('node:fs');
const contract = fs.readFileSync(process.env.VQ_CHAT_CONTRACT || 'docs/video-chat-surface-contract.md','utf8');
assert.match(contract, /embedded chat candidate; live Zen verification pending/i);
assert.match(contract, /selected queue item[\s\S]*?can differ/i);
assert.match(contract, /in-page Next[\s\S]*?do not treat `watchDiverged\(\) === false` as proof/i);
assert.match(contract, /private context[\s\S]*?default container/i);
assert.match(contract, /No channel can be inferred/i);
assert.match(contract, /does not automatically follow the queue/i);
assert.match(contract, /one-click[\s\S]*?not authorize changing the managed player URL gate/i);
assert.match(contract, /keep the independently owned chat open on queue close/i);
assert.match(contract, /Real owner confirmation is required/i);
console.log('VQ-12.12 chat planning guard passed');
