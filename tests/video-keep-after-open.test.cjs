"use strict";
/* E03: by default the opened entry leaves the queue; with the setting it stays and the player is released. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const source = fs.readFileSync(path.join(__dirname, "..", "additional/video/ZentralVideoPreview.uc.js"), "utf8");
const code = source.slice(source.indexOf("function queueOpenCurrentInTab"), source.indexOf("// VQ-6.10: THE SLEEP TIMER"));
function run(keep, opens = true) {
  const calls = { removed: 0, unloaded: 0 };
  new Function("keep", "opens", "calls", `
    const watchItems = [{ url: 'https://x/a' }], watchIndex = 0, watchBrowser = {}, watchMedia = null, watchState = {};
    const Services = { prefs: { getBoolPref: () => keep } };
    const window = { gBrowser: { loadOneTab: () => (opens ? {} : null) } };
    const watchDiverged = () => false, watchFailed = () => {}, notifyQueue = () => {}, t = (s) => s;
    const queueRemoveEntry = () => calls.removed++, unloadWatch = () => calls.unloaded++, queueCurrentTimeURL = () => '';
    ${code}
    queueOpenCurrentInTab({ isTrusted: true });`)(keep, opens, calls);
  return calls;
}
assert.deepEqual(run(false), { removed: 1, unloaded: 0 }, "default unchanged");
assert.deepEqual(run(true), { removed: 0, unloaded: 1 });
assert.deepEqual(run(true, false), { removed: 0, unloaded: 0 }, "a tab that did not open changes nothing");
console.log("keep after open: ok");
