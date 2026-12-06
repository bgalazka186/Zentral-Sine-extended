'use strict';
/* TODO_EXECUTION_INDEX.md — the owner's order for the remaining work (2026-12-02).
 *
 * The index is only worth having if it is TRUE. Two ways it can rot, both silent:
 *
 *   1. A row finishes and loses its place in the index — or, worse, finishes and never gets marked `[done]`, which is
 *      exactly what happened to VQ-6.15 and VQ-6.16 (finished prose, no marker, counted as open by every grep).
 *   2. The index names a row that does not exist, or a row is dropped from the plan altogether — a row nobody planned is
 *      a row nobody does.
 *
 * So: every VQ id the index mentions must exist in TODO_OPEN_ITEMS.md, every open VQ row must appear in the plan, and the
 * counts printed on both files must agree with the files themselves.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const plan = fs.readFileSync(path.join(root, "TODO_EXECUTION_INDEX.md"), "utf8");
const todo = fs.readFileSync(path.join(root, "TODO_OPEN_ITEMS.md"), "utf8");

function rows(text) {
  // A row is a line starting with the id, and it OWNS every following line until the next row or heading. The naive
  // version of this (`grep '- **VQ-'`) counts 26 done; the truth is 54, because most rows carry `[done yyyy-mm-dd]` at the
  // start of their own completion paragraph rather than on the headline. That gap is the reason this test exists.
  const out = [];
  let cur = null;
  for (const line of text.split("\n")) {
    if (/^- \*\*VQ-[\d.]+\*\*/.test(line)) {
      if (cur) out.push(cur);
      cur = { id: /^- \*\*(VQ-[\d.]+)/.exec(line)[1], done: /\[done/.test(line), text: line };
      continue;
    }
    if (cur) {
      if (/^- \*\*|^#{2,3} /.test(line)) { out.push(cur); cur = null; continue; }
      cur.text += "\n" + line;
      if (/\[done/.test(line)) cur.done = true;
    }
  }
  if (cur) out.push(cur);
  return out;
}

const all = rows(todo);
const open = all.filter((row) => !row.done);
const ids = new Set(all.map((row) => row.id));

function test(name, fn) { fn(); console.log("ok -", name); }

test("the index only names rows that exist", () => {
  const named = [...plan.matchAll(/VQ-[\d.]+/g)].map((m) => m[0]).filter((id) => /^VQ-\d+\.\d+$/.test(id));
  const unknown = [...new Set(named)].filter((id) => !ids.has(id));
  assert.deepEqual(unknown, [], "the index mentions no invented row: " + unknown.join(", "));
});

test("every open VQ row is somewhere in the plan", () => {
  // VQ-12.2 is cancelled by the owner and is not work, so it is the one allowed absence -- and it says so in the file.
  const cancelled = new Set(["VQ-12.2"]);
  const missing = open.filter((row) => !cancelled.has(row.id) && !plan.includes(row.id)).map((row) => row.id);
  assert.deepEqual(missing, [], "no open row was left out of the order: " + missing.join(", "));
});

test("the counts printed in the index match the file", () => {
  const stated = /VQ: (\d+) of (\d+) done, (\d+) open/.exec(plan);
  assert.ok(stated, "the index states its counts");
  assert.equal(Number(stated[1]), all.length - open.length, "done");
  assert.equal(Number(stated[2]), all.length, "total");
  assert.equal(Number(stated[3]), open.length, "open");
});

test("a row with finished prose carries its [done] marker", () => {
  // The VQ-6.15/6.16 defect as a rule: the words "**Done" in a row mean the work happened, so the marker must be there or
  // every count in both files is wrong. This is what the check above runs on.
  const unmarked = [];
  for (const block of todo.split(/(?=^- \*\*VQ-)/m)) {
    const head = /^- \*\*(VQ-[\d.]+)\*\*/.exec(block);
    if (!head) continue;
    // Only the row's own paragraph, not everything up to the next row: a done row sitting above an open one would
    // otherwise lend its `**Done` to the open one.
    // Split on the line break without writing one inside a string literal: the first attempt searched for a
    // literal backslash-n, matched nothing, and reported every finished row as unmarked.
    const [headLine, ...rest] = block.split(String.fromCharCode(10));
    const body = rest.join(String.fromCharCode(10)).split(/^- \*\*|^#{2,3} /m)[0];
    // The marker lives on the COMPLETION paragraph for most rows, not on the headline (`- **VQ-1.1** [ME] …` then
    // `  **[done 2026-12-05]** …`), so "already marked" is asked of the whole block. Asking the headline instead was
    // the second bug in this one test.
    if (/\[done/.test(block)) continue;
    // A completion is a line that STARTS with `**Done`/`**done 20…` or `**[done`. The distinction matters and this test
    // is where it was learned: `**Doctor/diagnostics` begins with `**D` but completes nothing, so a bare `/\*\*Done/`
    // reports a perfectly open row as finished work.
    if (/^ {2,}\*\*(?:Done\b|done 20|\[done)/m.test(body)) unmarked.push(head[1]);
  }
  assert.deepEqual(unmarked, [], "finished rows marked done: " + unmarked.join(", "));
});

test("the index says what it is, so nobody edits the wrong file", () => {
  assert.match(plan, /This file is an index, not a replacement/);
  assert.match(plan, /TODO_OPEN_ITEMS\.md` keeps every row verbatim/);
  // The owner's own ordering instruction, quoted, because the next model to read this file needs to know what it obeys.
  assert.match(plan, /first do bugs and issues/);
});
