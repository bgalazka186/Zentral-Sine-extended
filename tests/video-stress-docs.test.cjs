'use strict';
// VQ-10.19: keep the owner's handoff aligned with the implemented partial snippet.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const root = process.env.VQ1019_ROOT || path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root,p),'utf8');
const readme = read('additional/video/README.md'), doc = read('docs/video-audit-checklist.md');
for (const [label, text] of [['README',readme],['owner doc',doc]]) {
  for (const phrase of ['tools/console/video-stress.js','partial','tests/console/live-video-test.js','tools/console/video-ab.js'])
    assert.ok(text.toLowerCase().includes(phrase.toLowerCase()), label + ' names ' + phrase);
}
for (const phrase of ['Ctrl+Shift+J','HANDS OFF','DONE, you can use Zen again','window.__zentralStressAbort = true','15 minutes',
  'SKIP','INCOMPLETE','whole-window','pre-existing','no queue-timer verdict','no live Zen'])
  assert.ok(doc.toLowerCase().includes(phrase.toLowerCase()), 'owner doc says ' + phrase);
assert.match(doc,/does not open.*tabs/i); assert.match(doc,/does not write.*pref/i);
assert.match(doc,/no.*full.*stress.*suite/i); assert.match(doc,/process.*tree/i);
assert.match(doc,/review.*report/i, 'owner is told to review the report before sharing');
console.log('VQ-10.19: partial stress documentation handoff passed');
