"use strict";
/* N23: resume points survive a restart, stay at most 15 s behind, and are not damaged by odd readings. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const source = fs.readFileSync(path.join(__dirname, "..", "loader/ZentralMediaPlayer.js"), "utf8");
const cut = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
// The memory-only core, then the saved copy around it.
const code = cut("const positions = new Map();", "function resumeURL") + cut("// N23: the saved copy.", "// VQ-1.18");
const prefs = new Map(), PREF = "zen.workspace.zentral.video_preview.resume_points";
let writes = 0;
const src = (id) => `https://www.youtube.com/embed/${id}?controls=1`;
function boot({ isPrivate = false, remember = true } = {}) {
  const window = {
    PrivateBrowsingUtils: { isWindowPrivate: () => isPrivate },
    Services: { prefs: { getBoolPref: () => remember, getStringPref: (k, d) => prefs.get(k) ?? d,
      setStringPref: (k, v) => { writes++; prefs.set(k, v); } } },
  };
  return new Function("window", `let current = null;\n${code}
    return { at(id, t, ended = false, duration = 1000) { current = { src: '${src("")}'.replace('embed/', 'embed/' + id) }; return keepPosition(current, t, ended, duration); },
      live(id) { keepLive({ src: 'https://www.youtube.com/embed/' + id }); },
      get: (id) => { load(); return resumeSeconds('https://www.youtube.com/embed/' + id); }, flush };`)(window);
}
const V = "aaaaaaaaaaa", W = "bbbbbbbbbbb";
let p = boot();
for (let t = 1; t <= 100; t++) p.at(V, t);
assert.ok(writes <= 7, "one write per 15 s of playback, not per tick: " + writes);
assert.ok(100 - boot().get(V) <= 15, "after a crash the point is at most 15 s behind");
p.flush();
assert.equal(boot().get(V), 100, "a release saves the exact point");
p = boot(); p.at(V, 3); p.flush();
assert.equal(boot().get(V), 100, "a few seconds from a seek still landing do not replace it");
p = boot(); p.at(W, 200); p.flush();
assert.equal(boot().get(V), 100, "another video's write keeps this one");
p = boot(); p.at(V, 995);
assert.equal(boot().get(V), 0, "a finished video starts over");
p = boot(); p.live(W);
assert.equal(boot().get(W), 0, "live has no position");
const before = prefs.get(PREF);
for (const off of [{ isPrivate: true }, { remember: false }]) { p = boot(off); p.at(V, 500); p.flush(); assert.equal(prefs.get(PREF), before); }
prefs.set(PREF, "{broken");
p = boot(); p.at(V, 50);
assert.equal(prefs.get(PREF + ".unreadable"), "{broken");
assert.equal(boot().get(V), 50);
console.log("resume persist: ok");
