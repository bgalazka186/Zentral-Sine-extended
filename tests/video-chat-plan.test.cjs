'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs');
const contract = fs.readFileSync(process.env.VQ_CHAT_CONTRACT || 'docs/video-chat-surface-contract.md','utf8');
assert.match(contract, /design only; no chat feature/i);
assert.match(contract, /in-page Next[\s\S]*?Do not treat `watchDiverged\(\) === false`\s+as proof of actual current identity/i);
assert.match(contract, /private context[\s\S]*default container/i);
assert.match(contract, /no channel can be inferred/i);
assert.match(contract, /must not open or automatically\s+navigate chat/i);
console.log('VQ-12.12 chat planning guard passed');
