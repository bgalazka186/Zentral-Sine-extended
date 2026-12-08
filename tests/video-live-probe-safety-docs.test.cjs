'use strict';
// VQ-8.3: the legacy live probe can replace a poster queue AND clear remembered data.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const root = process.env.VQ83_ROOT || path.resolve(__dirname, '..');
for (const file of ['tests/console/live-video-test.js','additional/video/README.md','docs/video-audit-checklist.md','TODO_OPEN_ITEMS.md','TODO_EXECUTION_INDEX.md']) {
  const text = fs.readFileSync(path.join(root,file),'utf8');
  assert.match(text, /(?:legacy|old) live (?:test|check|probe)[\s\S]{0,400}(?:remembered|saved) queue/i, file + ': warns about legacy probe clearing remembered queue');
  assert.match(text, /(?:disposable|isolated) (?:Zen )?profile/i, file + ': confines destructive legacy test to a disposable profile');
  const warning = text.slice(text.search(/(?:legacy|old) live (?:test|check|probe)/i), text.search(/(?:legacy|old) live (?:test|check|probe)/i) + 400);
  assert.match(warning, /poster[\s\S]{0,160}(?:fake-tested|fake.only)/i, file + ': describes poster protection as fake-tested, not verified Zen isolation');
}
const readme = fs.readFileSync(path.join(root,'additional/video/README.md'),'utf8');
const checklist = fs.readFileSync(path.join(root,'docs/video-audit-checklist.md'),'utf8');
assert.doesNotMatch(readme, /writes no preference/i, 'README must not promise the legacy test never writes a preference');
assert.doesNotMatch(checklist, /writes no preference/i, 'checklist must not promise the legacy test never writes a preference');
const contract = fs.readFileSync(path.join(root, 'docs/video-live-isolation-contract.md'), 'utf8');
assert.match(contract, /design only; not established in Zen/i, 'the contract is not a claim of implemented isolation');
assert.match(contract, /remembered queue preference[\s\S]*concurrent changes/i, 'remembered values and concurrent windows remain protected');
assert.match(contract, /state\(\)\.length === 0[\s\S]*not a profile isolation proof/i, 'an empty public queue is not isolation');
assert.match(contract, /disposable Zen profile/i, 'live validation is limited to a disposable profile');
console.log('VQ-8.3: legacy probe warning documentation guarded');
