"use strict";
/* tools/console/live-check.js must stay honest: it is the one paste the owner runs. Round 9 added
 * four live questions (the appends that never happened, the big window's layer and width, and a
 * Twitch group's button). This replays the file against a fake DOM to prove the questions exist,
 * can pass, and can fail -- a check that cannot fail is not a check. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const src = fs.readFileSync(path.join(__dirname, "..", "tools", "console", "live-check.js"), "utf8");

function world({ bar = true, handoffInBar = true, z = 2147483644, w = 900, headers = [], style = null } = {}) {
  const logs = [];
  const card = {
    id: "zentral-video-preview", hidden: false,
    getBoundingClientRect: () => ({ width: 320, height: 240, left: 0, top: 0 }),
    querySelector: (sel) => (sel === ".zentral-video-preview-bar" ? barNode : sel === ".zvp-find-video" ? findNode : null),
    querySelectorAll: () => [],
    closest: () => null, contains: () => true,
  };
  const findNode = { parentNode: {} };
  const handoff = { textContent: "\u21aa", parentNode: null, getAttribute: () => "Continue here", title: "Continue here" };
  const barNode = { querySelectorAll: () => (handoffInBar ? [handoff] : []) };
  const queue = {
    hidden: false, hasAttribute: (k) => k === "data-enlarged",
    getBoundingClientRect: () => ({ width: w, height: 500, left: 0, top: 0 }),
  };
  const document = {
    getElementById: (id) => (id === "zentral-video-preview" ? card : id === "zentral-video-watch-queue" ? queue : null),
    querySelectorAll: (sel) => (sel.includes("zsg-header") ? headers : []),
    querySelector: () => null,
    documentElement: { getAttribute: () => null, hasAttribute: () => false },
    addEventListener() {}, removeEventListener() {},
  };
  const scope = {
    document, console: { log: (...a) => logs.push(a.join(" ")) },
    window: { innerWidth: 1920, innerHeight: 1080, ZentralVideoPreview: undefined },
    getComputedStyle: () => ({ zIndex: String(z) }),
    Services: { appinfo: { version: "125.0" }, prefs: { getPrefType: () => 0, getStringPref: (k, d) => d, getBoolPref: (k, d) => d, getIntPref: (k, d) => d, prefHasUserValue: () => false } },
    Cc: { "@mozilla.org/widget/clipboardhelper;1": { getService: () => ({ copyString() {} }) } },
    Ci: {}, gBrowser: undefined, setTimeout, clearTimeout, Promise, Date, Math, JSON, Array, Object, String, Number, RegExp, Error, encodeURIComponent, Intl,
  };
  const run = vm.runInNewContext(src, scope);
  return { run, logs };
}

(async () => {
  {
    const { run, logs } = world();
    await run;
    const text = logs.join("\n");
    // The four round-9 rows are in the report even when the feature is not mounted.
    for (const name of [
      "every control the card builds is actually in it",
      "the big queue window sits under the cards it must defer to",
      "the big window opens narrower than the viewport",
      "a Twitch site group is offered the same play button",
    ]) assert.ok(text.includes(name), "missing row: " + name + "\n" + text.slice(0, 500));
    console.log("ok - the four round-9 questions are in the one paste");
  }
  {
    // A detached \u21aa (the actual bug) must FAIL, not pass quietly.
    const { run, logs } = world({ handoffInBar: false });
    await run;
    const line = logs.find((l) => l.includes("actually in it")) || "";
    assert.match(line, /^FAIL/, "a missing \u21aa is a failure: " + line);
    console.log("ok - a bar with no \u21aa fails the check (that was the round-9 bug)");
  }
  {
    const { run, logs } = world({ handoffInBar: true });
    await run;
    const line = logs.find((l) => l.includes("actually in it")) || "";
    assert.match(line, /^PASS/, line);
    console.log("ok - a bar that holds it passes");
  }
  {
    const bad = world({ z: 10000 });
    await bad.run;
    const line = bad.logs.find((l) => l.includes("sits under the cards")) || "";
    assert.match(line, /^FAIL/, "10000 is the old too-low layer: " + line);
    const wide = world({ w: 1600 });
    await wide.run;
    const line2 = wide.logs.find((l) => l.includes("narrower than the viewport")) || "";
    assert.match(line2, /^FAIL/, "1600 px of a 1920 window is the old wall: " + line2);
    console.log("ok - the old z-height and the old wall both fail the report");
  }
  {
    const twitchHeader = {
      getAttribute: (k) => (k === "data-label" ? "Twitch" : k === "data-site" ? "https://www.twitch.tv/" : null),
      querySelector: () => ({ className: "zvp-site-play" }),
    };
    const bare = {
      getAttribute: (k) => (k === "data-label" ? "Twitch" : k === "data-site" ? "https://www.twitch.tv/" : null),
      querySelector: () => null,
    };
    const a = world({ headers: [twitchHeader] });
    await a.run;
    assert.match(a.logs.find((l) => l.includes("Twitch site group")) || "", /^PASS/, a.logs.join("\n").slice(0, 400));
    const b = world({ headers: [bare] });
    await b.run;
    assert.match(b.logs.find((l) => l.includes("Twitch site group")) || "", /^SKIP|^FAIL/,
      "a Twitch group with nothing playable is reported, not claimed as a pass");
    console.log("ok - a Twitch group's button is checked, and an empty one is not called a pass");
  }
  console.log("\nlive-check-round9 (5 passed)");
})().catch((e) => { console.error(e); process.exitCode = 1; });
