"use strict";
// N10: the fence loader runs a block whatever its inner names and order are, and fails loudly on a broken fence.
const assert = require("node:assert/strict");
const { loadPure, pureBlock } = require("./helpers/source-blocks.cjs");

const before = "x();\n/* @pure:add */\nconst one = 1;\nfunction add(value) { const next = value + one; return next; }\n/* @pure:end */\ny();";
const after = "/* @pure:add */\nfunction add(n) { return n + one; }\nconst one = 1;\n/* @pure:end */";
for (const src of [before, after]) assert.equal(loadPure([[src, "add"]], "add")(2), 3);
assert.equal(loadPure([[after, "add"]], "typeof process"), "undefined", "only the given globals are visible");
assert.throws(() => pureBlock(before, "missing"), /found 0/);
assert.throws(() => pureBlock(before + before, "add"), /found 2/);
assert.throws(() => pureBlock("/* @pure:a */ 1", "a"), /no \/\* @pure:end/);
assert.throws(() => pureBlock("/* @pure:a */ /* @pure:b */ /* @pure:end */", "a"), /no \/\* @pure:end/);
console.log("pure-blocks: 7 checks passed");
