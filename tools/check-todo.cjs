#!/usr/bin/env node
'use strict';
// Structural guard only: does not judge whether a task is true, safe, or complete in Zen.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const problems = [];
function read(relative) {
  const file = path.resolve(root, relative);
  if (!file.startsWith(root + path.sep)) throw new Error('path outside worktree');
  const text = fs.readFileSync(file, 'utf8');
  if (Buffer.byteLength(text) >= 40000) problems.push(`${relative}: 40,000-byte limit reached`);
  return text;
}
const todo = read('TODO.md');
const pieces = todo.split(/^## Details\s*$/m);
if (pieces.length !== 2) problems.push('TODO.md must have exactly one Details heading');
let index = pieces[0];
const localDetails = pieces[1] || '';
const pages = new Set();
index = index.replace(/^- \[index\]\((work\/[A-Za-z0-9._/-]+\.md)\)$/gm, (line, file) => {
  if (!path.resolve(root, file).startsWith(path.join(root, 'work') + path.sep) || pages.has(file)) {
    problems.push(`invalid or duplicate index page: ${file}`); return '';
  }
  pages.add(file);
  try {
    const content = read(file);
    if (/^- \[index\]/m.test(content)) problems.push(`${file}: nested index page not allowed`);
    return content;
  } catch (error) { problems.push(`cannot read index ${file}: ${error.message}`); return ''; }
});
const rows = [...index.matchAll(/^- \[([ x])\] \*\*([A-Za-z0-9.-]+)\*\* · (READY|WAIT|BLOCKED|HOLD|REVIEW|DONE) · ([^\n]+)$/gm)];
const candidates = index.split('\n').filter(line => /^- \[/.test(line));
if (rows.length !== candidates.length || !rows.length) problems.push('invalid or missing list rows');
const ids = new Set();
const detailsByFile = new Map([['TODO.md', localDetails]]);
for (const row of rows) {
  const [, flag, id, status, title] = row;
  if (ids.has(id)) problems.push(`duplicate row: ${id}`);
  ids.add(id);
  if ((flag === 'x') !== (status === 'DONE')) problems.push(`${id}: flag and DONE must agree`);
  const link = title.match(/ · \[details\]\((work\/[A-Za-z0-9._/-]+\.md)#([A-Za-z0-9.-]+)\)$/);
  const file = link ? link[1] : 'TODO.md';
  if (link && link[2] !== id.toLowerCase()) problems.push(`${id}: incorrect detail anchor`);
  if (link && !path.resolve(root, file).startsWith(path.join(root, 'work') + path.sep)) problems.push(`${id}: detail must stay in work/`);
  if (!detailsByFile.has(file)) {
    try { detailsByFile.set(file, read(file)); }
    catch (error) { problems.push(`${id}: cannot read ${file}: ${error.message}`); detailsByFile.set(file, ''); }
  }
  const headings = [...detailsByFile.get(file).matchAll(/^### ([A-Za-z0-9.-]+) · [^\n]+$/gm)];
  if (headings.filter(h => h[1] === id).length !== 1) problems.push(`${id}: expected exactly one detail in ${file}`);
}
const detailIds = new Set();
for (const [file, text] of detailsByFile) {
  const headings = [...text.matchAll(/^### ([A-Za-z0-9.-]+) · [^\n]+$/gm)];
  for (let i = 0; i < headings.length; i++) {
    const heading = headings[i], id = heading[1];
    if (!ids.has(id)) problems.push(`${file}: unindexed detail ${id}`);
    if (detailIds.has(id)) problems.push(`${file}: duplicate detail ${id}`);
    detailIds.add(id);
    const block = text.slice(heading.index, headings[i + 1]?.index ?? text.length);
    for (const field of ['Change', 'Gate', 'Where', 'Owner check']) {
      if (!new RegExp(`^- ${field}: .+`, 'm').test(block)) problems.push(`${id}: missing ${field}`);
    }
  }
}
if (problems.length) { for (const problem of problems) console.error(problem); process.exitCode = 1; }
else console.log(`TODO structure OK: ${rows.length} rows, ${detailsByFile.size} detail file(s); no status or live behavior inferred`);
