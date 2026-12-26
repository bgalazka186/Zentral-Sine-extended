"use strict";
/* Playlist off/on keeps the list, stays off across a restart, and lengths are saved with the queue. Fakes, not Zen. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const source = fs.readFileSync(path.join(__dirname, "..", "additional/video/ZentralVideoPreview.uc.js"), "utf8");
const cut = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
const prefs = new Map();
function boot(remember) {
  return new Function("prefs", "remember", `
    let watchItems = [], watchCard = null, watchIndex = 0, queueIdleCache = null, started = null, closedKeeping = null;
    const Services = { prefs: { getBoolPref: (k, d) => prefs.get(k) ?? d, setBoolPref: (k, v) => prefs.set(k, v) } };
    const queueRememberOn = () => remember, queueRememberSave = () => prefs.set('saved', watchItems.length), refreshCard = () => {};
    const closeWatch = (o) => { closedKeeping = o.preserveRemembered; watchCard = null; watchItems = []; };
    const queueListRows = (e) => e.map((x) => ({ ...x }));
    ${cut("const QUEUE_PAUSED_KEY", "let queueRememberPending = false")}
    return { open: (items) => { watchItems = items; watchCard = {}; }, park: queueParkPlaylist, paused: queuePaused,
      on: () => queuePausedSet(false), parked: () => queueParked, kept: () => closedKeeping };`)(prefs, remember);
}
let api = boot(true);
assert.equal(api.park(), false, "nothing open");
api.open([{ url: "https://x/a" }, { url: "https://x/b" }]);
assert.equal(api.park(), true);
assert.equal(api.kept(), true, "closed without forgetting");
assert.equal(api.paused(), true);
assert.equal(boot(true).paused(), true, "still off after a restart");
api.on();
assert.equal(api.paused(), false);
api = boot(false);
api.open([{ url: "https://x/a" }]);
api.park();
assert.equal(api.parked().items.length, 1, "without remembering it waits in memory");
assert.match(cut("function queueRememberResume", "function queueRememberSchedule"), /queuePaused\(\)\) return false;/);
for (const [from, to] of [["function queueRememberSave", "function queueRememberLoad"], ["function queueRememberLoad", "function queueRememberClear"],
  ["function queueRememberSignature", "function queueRememberTouch"], ["function queueRestoreMarks", "// VQ-2.9"]]) {
  assert.match(cut(from, to), /duration/i, from + " carries the length");
}
const card = fs.readFileSync(path.join(__dirname, "..", "additional/video/controllers/ZentralVideoSidebar.js"), "utf8");
assert.match(card, /_idleHistory, !\(closed && info\.history > 0 && \(idle \|\| info\.paused\)\)/, "history over a video only when off");
console.log("playlist off: ok");
