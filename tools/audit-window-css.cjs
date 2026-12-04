// Sine loads manifest chrome sheets even where JS is skipped. Check each selector arm
// for a positive Zentral-owned element/marker, not just a marker inside :not().
'use strict';
const fs = require('node:fs'), path = require('node:path');
const {scan, splitTop} = require('./build-hardcore-css.cjs');
const root = path.resolve(__dirname, '..');
function anchored(selector) {
  // Simplify innermost functional pseudos first. :is/:where have to be safe
  // in EVERY alternative. Other functions don't count as evidence of ownership.
  selector = selector.replace(/::highlight\(zn-[\w-]+\)/g, '.zentral-owned')
    .replace(/\[id(?:\^)?="bgalazka-zentral-[\w-]+"\]/g, '.zentral-owned');
  let prev;
  do {
    prev = selector;
    selector = selector.replace(/:([\w-]+)\(([^()]*)\)/g, (_, name, args) =>
      ['is','where','has'].includes(name) && splitTop(args).every(anchored) ? '.zentral-owned' : '');
  } while (selector !== prev);
  selector = selector.replace(/"[^"\n]*"|'[^'\n]*'/g, '');
  return /(?:[#.]|\[)(?:zentral-|bgalazka-|zbw-|zn-|zw-|zvp-|zs-)/.test(selector);
}
function findings(css) {
  const bare = [];
  function walk(node) {
    for (const child of node.children || []) {
      if (child.at === 'keyframes') continue;
      if (child.type !== 'block') continue;
      if (!child.at) for (const arm of splitTop(child.prelude)) if (!anchored(arm)) bare.push({line: child.line, arm});
      walk(child);
    }
  }
  walk(scan(css)); return bare;
}
function audit() {
  const themes = ['theme.json'];
  function visit(dir) { for (const e of fs.readdirSync(dir,{withFileTypes:true})) {
    const f = path.join(dir,e.name); if (e.isDirectory()) visit(f); else if (e.name === 'theme.json') themes.push(path.relative(root,f));
  } }
  visit(path.join(root,'additional'));
  return themes.flatMap(file => {
    const chrome = JSON.parse(fs.readFileSync(path.join(root,file),'utf8')).style?.chrome;
    if (!chrome) return [];
    const sheet = path.join(path.dirname(file),chrome);
    return [{ sheet, bare: findings(fs.readFileSync(path.join(root,sheet),'utf8')) }];
  });
}
module.exports = {audit, findings};
if (require.main === module) for (const {sheet,bare} of audit()) {
  console.log(`${sheet}: ${bare.length} unscoped selectors`); for (const {line,arm} of bare) console.log(`  ${line}: ${arm}`);
  if (bare.length) process.exitCode = 1;
}
