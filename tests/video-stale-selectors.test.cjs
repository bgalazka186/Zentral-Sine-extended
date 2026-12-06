"use strict";
/* 16.9, item B8 of the 2026-12-06 audit: "dead `.zvp-queue-back`/`.zvp-tools`" — the part of the audit that IS true in
 * the tree, and the only part this row can act on without a live profile.
 *
 * The row refuses the rest of 16.9 (`L1/L2/L3/L5/L6`, `B1/B2/B3/B5/B6`) as unverified: those need a profile, and the
 * probe numbers they would explain are the ones 16.1–16.4 and 16.5 already explain. Two audit items are checkable from
 * the tree, and both leave the same kind of rot: a rule and a probe that query selectors the module stopped building.
 *
 *   - `#zentral-video-watch-queue .zvp-queue-back` is a stylesheet rule for a control that no longer exists. The card's
 *     way back from the big view is the SAME `⛶` button (`data-zvp-action="big"`, whose title becomes "Back to
 *     sidebar"), so `.zvp-queue-back` has been dead since VQ-3b.3 replaced a second back control with one.
 *   - `tools/console/live-check.js` asks for `#zentral-video-preview .zvp-tools > summary` and `.zvp-tools-grid`, which
 *     the icon-only redesign removed by owner request. A probe that queries a selector nothing builds reports "skip"
 *     forever, which is worse than a deletion: a skip reads like "nothing to check" instead of "this check is dead".
 *
 * The assertion is mechanical, so the next dead selector is caught the same way: every `zvp-*` class named in the video
 * stylesheet must be reachable from either the module's source or a documented exception list.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const css = fs.readFileSync(path.join(root, "additional/video/ZentralVideoPreview.css"), "utf8");
const cardSource = fs.readFileSync(path.join(root, "additional/video/ZentralVideoPreview.uc.js"), "utf8");
// The card's classes are not all built by the card: the settings page builds `.zvp-settings-group`, the sidebar
// controller builds `.zvp-find-video`, and the tab-group bridge builds `.zvp-site-play`. "Nothing builds it" has to mean
// the whole video module, not one file of it.
const controllers = fs.readdirSync(path.join(root, "additional/video/controllers"))
  .filter((name) => name.endsWith(".js"))
  .map((name) => fs.readFileSync(path.join(root, "additional/video/controllers", name), "utf8"));
const videoSource = [cardSource, ...controllers, fs.readFileSync(path.join(root, "additional/video/ZentralVideoTabPlay.js"), "utf8")].join("\n");
const liveCheck = fs.readFileSync(path.join(root, "tools/console/live-check.js"), "utf8");

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

/* Classes the module does not write because they are built elsewhere or by CSS itself, with the reason. Everything else
 * must be a class the module actually creates. */
const BUILT_ELSEWHERE = new Map([
  ["zvp-queue-browser", "set on the <browser> by the queue's own open path (b.classList.add)"],
  ["zvp-site-play", "built by the tab-group bridge (ZentralVideoTabPlay.js), not by the card"],
  ["zvp-feedback", "the preview's own feedback strip, built in the sidebar controller"],
]);

test("16.9/B8: no stylesheet rule targets a class the video module never builds", () => {
  // Selectors only: a COMMENT that names a removed class (several do, on purpose, to record why it went) is not a rule.
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const named = new Set([...withoutComments.matchAll(/\.(zvp-[a-z0-9-]+)/g)].map((m) => m[1]));
  assert.ok(named.size > 10, "the stylesheet has the card's classes: " + named.size);
  const dead = [];
  for (const name of named) {
    if (videoSource.includes(name)) continue;
    if (BUILT_ELSEWHERE.has(name)) continue;
    dead.push(name);
  }
  assert.deepEqual(dead, [], "stylesheet rules for classes nothing builds (16.9/B8): " + dead.join(", "));
});

test("16.9/B8: the rule for the removed `.zvp-queue-back` is gone, and the one back control stays", () => {
  assert.ok(!css.includes(".zvp-queue-back"), "the dead rule is removed");
  // The big view's way back is the same button that opened it: one control, one title that names the action.
  assert.match(cardSource, /t\("Back to sidebar"\)/, "the ⛶ says how to get back");
  assert.match(cardSource, /data-zvp-action="big"|dataset\.zvpAction = 'big'|button\("", "⛶", \(\) => setQueueBig\(true\), "big"\)/,
    "and it is the `big` control, not a second button");
});

test("16.9/B8: the live check no longer queries the removed tools markup", () => {
  // `.zvp-tools` was the labelled text grid the owner asked to remove (it doubled the card height and explained nothing
  // a hover title does not). A probe that asks for it can only ever answer "skip".
  const deadQueries = [];
  const probeCode = liveCheck.replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
  for (const match of probeCode.matchAll(/\.zvp-[a-z0-9-]+/g)) {
    const name = match[0].slice(1);
    if (videoSource.includes(name) || css.includes("." + name)) continue;
    deadQueries.push(name);
  }
  assert.deepEqual([...new Set(deadQueries)], [], "live-check.js queries selectors nothing builds: " + [...new Set(deadQueries)].join(", "));
  // The one labelled row that still exists is the sources list, and the check is allowed to name it.
  assert.match(liveCheck, /zentral-video-preview-sources|data-zvp-action/, "the remaining video checks name real nodes");
});

console.log("\nvideo-stale-selectors (" + passed + " passed)");
