"use strict";
/* E06: no test may stand in for a function the product does not have. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { productSource, declaredIn, standinNames } = require("./helpers/invented-standins.cjs");

const root = path.join(__dirname, "..");
const source = productSource(root);

// The check must be able to fail.
assert.deepEqual(standinNames("const queuePointerAt = () => null; const x = { watchGhost() {} };"), ["queuePointerAt", "watchGhost"]);
assert.ok(!declaredIn("queuePointerAt();", "queuePointerAt"), "a bare call is not a declaration");

// Names a test owns (its own helpers, not stand-ins). Each with a reason.
const OWN = new Set([
  // A sentinel: that test proves the product does NOT call it.
  "video-big-adopt-popover.test.cjs:queueBigCarriesPopover",
  // A harness builder of the test itself.
  "video-embed-id-guard.test.cjs:watchEntryWorld",
]);
const invented = [];
for (const file of fs.readdirSync(__dirname).filter((f) => f.endsWith(".test.cjs") && f !== path.basename(__filename))) {
  for (const name of standinNames(fs.readFileSync(path.join(__dirname, file), "utf8"))) {
    // queueMicrotask is the platform's, not ours.
    if (name !== "queueMicrotask" && !OWN.has(`${file}:${name}`) && !declaredIn(source, name)) invented.push(`${file}:${name}`);
  }
}
assert.deepEqual(invented, [], "stand-ins for functions that do not exist in the product:\n" + invented.join("\n"));
console.log("lifted fakes honesty: ok");
