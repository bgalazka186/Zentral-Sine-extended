"use strict";
/* tools/console/live-check.js must stay honest: it is the one paste the owner runs. Round 10
 * added three questions, one per mistake the owner reported:
 *   1. the big window's grip bar is on screen (so the window can be dragged back);
 *   2. the ±10 s strips leave the provider's own corners alone;
 *   3. the ⚙ button really asked for a different surface (the loaded URL carries the flag).
 * This replays the real file against a fake DOM. Every row must be able to PASS and to FAIL --
 * a check that cannot fail is not a check. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const src = fs.readFileSync(path.join(__dirname, "..", "tools", "console", "live-check.js"), "utf8");

function box(left, top, width, height) {
  return { left, top, width, height, right: left + width, bottom: top + height };
}

function world({
  enlarged = true,
  moverBox = box(212, 300, 600, 18),
  mover = true,
  stageBox = box(200, 300, 640, 360),
  strips = [{ box: box(200, 420, 28, 120) }, { box: box(812, 420, 28, 120) }],
  leaseSrc = "https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?autoplay=1&controls=0&modestbranding=1&rel=0&playsinline=1&iv_load_policy=3&disablekb=1",
  providerUI = false,
  queue = true,
  innerWidth = 1920,
  innerHeight = 1080,
} = {}) {
  const logs = [];
  const moverNode = movers => ({ getBoundingClientRect: () => moverBox });
  const stageNode = { getBoundingClientRect: () => stageBox };
  const stripNodes = strips.map((s) => ({ getBoundingClientRect: () => s.box }));
  const card = {
    id: "zentral-video-watch-queue",
    hidden: false,
    hasAttribute: (k) => (k === "data-enlarged" ? enlarged : false),
    getBoundingClientRect: () => box(200, 300, 700, 500),
    querySelector: (sel) => {
      if (sel === ".zvp-queue-mover") return mover ? moverNode() : null;
      if (sel === ".zvp-queue-stage") return stageNode;
      return null;
    },
    querySelectorAll: (sel) => (sel === ".zvp-queue-edge" ? stripNodes : []),
  };
  const owner = {
    current: leaseSrc == null ? null : { owner: "queue", src: leaseSrc },
  };
  const video = {
    watchQueue: queue ? { state: () => ({ providerUI }) } : undefined,
  };
  const document = {
    getElementById: (id) => (id === "zentral-video-watch-queue" ? card : null),
    querySelectorAll: () => [],
    querySelector: () => null,
    documentElement: { getAttribute: () => null, hasAttribute: () => false },
    addEventListener() {}, removeEventListener() {},
  };
  const scope = {
    document, console: { log: (...a) => logs.push(a.join(" ")) },
    window: { innerWidth, innerHeight, ZentralVideoPreview: video, ZentralMediaPlayer: owner },
    getComputedStyle: () => ({ zIndex: "2147483644" }),
    Services: { appinfo: { version: "125.0" }, prefs: { getPrefType: () => 0, getStringPref: (k, d) => d, getBoolPref: (k, d) => d, getIntPref: (k, d) => d, prefHasUserValue: () => false } },
    Cc: { "@mozilla.org/widget/clipboardhelper;1": { getService: () => ({ copyString() {} }) } },
    Ci: {}, gBrowser: undefined, setTimeout, clearTimeout, Promise, Date, Math, JSON, Array, Object, String, Number, RegExp, Error, encodeURIComponent, Intl,
  };
  const run = vm.runInNewContext(src, scope);
  return { run, logs };
}

const row = (logs, needle) => logs.find((l) => l.includes(needle)) || "";

(async () => {
  // ---- the three rows exist even when nothing is mounted -------------------------------
  {
    const { run, logs } = world({ queue: false, leaseSrc: null });
    await run;
    const text = logs.join("\n");
    for (const name of [
      "the big window's grip bar is on screen",
      "the ±10 s strips leave the provider's own corner controls alone",
      "the ⚙ button really asks for a different surface",
    ]) assert.ok(text.includes(name), "missing row: " + name + "\n" + text.slice(0, 600));
    console.log("ok - the three round-10 questions are in the one paste");
  }

  // ---- 1. the grip bar ------------------------------------------------------------------
  {
    const pass = world();
    await pass.run;
    assert.match(row(pass.logs, "grip bar is on screen"), /^PASS/, row(pass.logs, "grip bar is on screen"));
    console.log("ok - a grip bar inside the window passes");
  }
  {
    // The round-10 bug: the head (and the bar in it) dragged above the top edge.
    const up = world({ moverBox: box(212, -40, 600, 18) });
    await up.run;
    assert.match(row(up.logs, "grip bar is on screen"), /^FAIL.*cut off vertically/,
      row(up.logs, "grip bar is on screen"));
    // And the other half of the report: dragged off to the right, only its last pixels remain.
    const right = world({ moverBox: box(1880, 300, 600, 18) });
    await right.run;
    assert.match(row(right.logs, "grip bar is on screen"), /^FAIL.*grip bar is on screen/,
      row(right.logs, "grip bar is on screen"));
    // A missing bar is the worst case, and must say so instead of skipping.
    const none = world({ mover: false });
    await none.run;
    assert.match(row(none.logs, "grip bar is on screen"), /^FAIL/);
    console.log("ok - a bar dragged off the top, the right, or absent all fail");
  }
  {
    const closed = world({ enlarged: false });
    await closed.run;
    assert.match(row(closed.logs, "grip bar is on screen"), /^SKIP.*big window not open/);
    console.log("ok - a closed big window is an honest skip");
  }

  // ---- 2. the strips -------------------------------------------------------------------
  {
    const pass = world();
    await pass.run;
    assert.match(row(pass.logs, "leave the provider's own corner controls alone"), /^PASS/);
  }
  {
    // The old shape: a full-height 44 px column. It must fail, and say what it saw.
    const old = world({ strips: [
      { box: box(200, 300, 44, 360) }, { box: box(796, 300, 44, 360) }] });
    await old.run;
    const line = row(old.logs, "leave the provider's own corner controls alone");
    assert.match(line, /^FAIL/, line);
    assert.match(line, /0% top \/ 0% bottom/, "it names the insets it measured: " + line);
    assert.match(line, /44 px wide/, "and the width: " + line);
    // A band that is short enough but too wide is still over the provider's bar's ends.
    const wide = world({ strips: [{ box: box(200, 400, 60, 120) }, { box: box(780, 400, 60, 120) }] });
    await wide.run;
    assert.match(row(wide.logs, "leave the provider's own corner controls alone"), /^FAIL.*60 px wide/);
    // A collapsed stage (audio only) has no corners to cover.
    const collapsed = world({ stageBox: box(200, 300, 640, 0) });
    await collapsed.run;
    assert.match(row(collapsed.logs, "leave the provider's own corner controls alone"), /^SKIP/);
    console.log("ok - the old full-height column fails, and a collapsed stage is a skip");
  }

  // ---- 3. the surface --------------------------------------------------------------
  {
    const clean = world({ providerUI: false });
    await clean.run;
    assert.match(row(clean.logs, "really asks for a different surface"), /^PASS/);
    const provider = world({ providerUI: true,
      leaseSrc: "https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?autoplay=1&controls=1&modestbranding=1&rel=0&playsinline=1&iv_load_policy=3" });
    await provider.run;
    assert.match(row(provider.logs, "really asks for a different surface"), /^PASS/);
  }
  {
    // The round-10 bug, exactly: the card says one surface, the player was loaded with the
    // other. This is what the owner saw as "it only reloads the video".
    const stuck = world({ providerUI: true,
      leaseSrc: "https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?autoplay=1&controls=0&modestbranding=1&rel=0&playsinline=1&iv_load_policy=3&disablekb=1" });
    await stuck.run;
    const line = row(stuck.logs, "really asks for a different surface");
    assert.match(line, /^FAIL/, line);
    assert.match(line, /loaded with 0 but the card says controls=1/, line);
    // A Twitch embed has no such switch, so the row must not pretend to test one.
    const twitch = world({ leaseSrc: "https://player.twitch.tv/?channel=test&parent=player.twitch.tv&autoplay=true" });
    await twitch.run;
    assert.match(row(twitch.logs, "really asks for a different surface"), /^SKIP.*YouTube-only/);
    console.log("ok - a card/URL disagreement fails, and a provider without the flag is a skip");
  }
  console.log("\nlive-check-round10 (6 passed)");
})().catch((e) => { console.error(e); process.exitCode = 1; });
