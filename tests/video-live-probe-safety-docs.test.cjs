'use strict';
// VQ-8.3: the legacy live probe can replace a poster queue AND clear remembered data.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const root = process.env.VQ83_ROOT || path.resolve(__dirname, '..');
for (const file of ['tests/console/live-video-test.js','additional/video/README.md','docs/video-audit-checklist.md','TODO_OPEN_ITEMS.md','TODO_EXECUTION_INDEX.md']) {
  const text = fs.readFileSync(path.join(root,file),'utf8');
  assert.match(text, /(?:legacy|old) live (?:test|check|probe)[\s\S]{0,400}(?:remembered|saved) queue/i, file + ': warns about legacy probe clearing remembered queue');
  assert.match(text, /(?:disposable|isolated) (?:Zen )?profile/i, file + ': confines destructive legacy test to a disposable profile');
}
const readme = fs.readFileSync(path.join(root,'additional/video/README.md'),'utf8');
const checklist = fs.readFileSync(path.join(root,'docs/video-audit-checklist.md'),'utf8');
assert.doesNotMatch(readme, /writes no preference/i, 'README must not promise the legacy test never writes a preference');
assert.doesNotMatch(checklist, /writes no preference/i, 'checklist must not promise the legacy test never writes a preference');
console.log('VQ-8.3: legacy probe warning documentation guarded');
