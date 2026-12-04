'use strict';
const assert = require('node:assert/strict');
const {audit, findings} = require('../tools/audit-window-css.cjs');
const report = audit();
assert.ok(report.some(r => /Startup\.css$/.test(r.sheet)), 'nested standalone manifests are included');
for (const {sheet,bare} of report) assert.deepEqual(bare, [], sheet);
const css = `@media (width > 0px) { :is(#zentral-widget,tab) { opacity:0 } }
:root:not([zentral-loaded]) toolbar, #zentral-control { padding: 4px }
:has(> #zentral-video-preview) tab, :where(#zentral-a,#zentral-b) { min-height:0 }
tab[title=".zn-editor"] { display:none }`;
assert.deepEqual(findings(css).map(x=>x.arm),[':is(#zentral-widget,tab)',':root:not([zentral-loaded]) toolbar','tab[title=".zn-editor"]']);
console.log(`PASS: ${report.length} Sine chrome sheets scoped to module-owned UI or markers`);
