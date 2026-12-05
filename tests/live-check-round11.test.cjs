"use strict";
/* tools/console/live-check.js, round 11: the acceptance line the owner named himself.
 *
 * His words: with a YouTube video playing and actively watched, the status line must read
 * `Active: … · fallback · Source video is visible; native cloning deferred`. That sentence is built at
 * `additional/video/controllers/ZentralVideoSidebar.js:1443` from `deps.sourceVisibilityBlocked`, so the paste can check
 * the string, its three parts separately, and whether the module's own boolean agrees with the card.
 *
 * The reason this needs a test: a row that only looks for the text would pass on a card that says it for the wrong
 * reason, and a row that only reads the boolean would pass while the person sees a different sentence. Both halves are
 * asserted, and every row must be able to PASS, FAIL and SKIP.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const src = fs.readFileSync(path.join(__dirname, "..", "tools", "console", "live-check.js"), "utf8");

function world({ status = null, current = null, state = null } = {}) {
  const logs = [];
  const document = {
    getElementById: (id) => (id === "zs-video-preview-active-mode" && status !== null
      ? { textContent: status }
      : null),
    querySelectorAll: () => [],
    querySelector: () => null,
    documentElement: { getAttribute: () => null, hasAttribute: () => false },
    addEventListener() {}, removeEventListener() {},
  };
  const video = current === null && state === null ? undefined : {
    current,
    ...(state === null ? {} : { renderState: () => state }),
  };
  const scope = {
    document, console: { log: (...a) => logs.push(a.join(" ")) },
    window: { innerWidth: 1920, innerHeight: 1080, ZentralVideoPreview: video },
    getComputedStyle: () => ({ zIndex: "2147483644" }),
    Services: { appinfo: { version: "125.0" }, prefs: { getPrefType: () => 0, getStringPref: (k, d) => d, getBoolPref: (k, d) => d, getIntPref: (k, d) => d, prefHasUserValue: () => false } },
    Cc: { "@mozilla.org/widget/clipboardhelper;1": { getService: () => ({ copyString() {} }) } },
    Ci: {}, gBrowser: undefined, setTimeout, clearTimeout, Promise, Date, Math, JSON, Array, Object, String, Number,
    RegExp, Error, encodeURIComponent, Intl,
  };
  const run = vm.runInNewContext(src, scope);
  return { run, logs };
}
const row = (logs, needle) => logs.find((l) => l.includes(needle)) || "";
let passed = 0;

const LINE = "Active: Frame native \u00b7 fallback \u00b7 Source video is visible; native cloning deferred";

(async () => {
  // ---- the rows exist in the one paste ---------------------------------------------------
  {
    const { run, logs } = world();
    await run;
    const text = logs.join("\n");
    for (const name of [
      "the status line says what the owner asked it to say",
      "the source's own visibility is what produced that line",
    ]) assert.ok(text.includes(name), "missing row: " + name);
    passed++; console.log("ok - both round-11 rows are in the one paste");
  }

  // ---- the sentence, in the shape he asked for -------------------------------------------
  {
    const { run, logs } = world({ status: LINE, current: { data: { kind: "video" } },
      state: { sourceVisibilityBlocked: true } });
    await run;
    assert.match(row(logs, "the status line says what the owner asked"), /^PASS/,
      row(logs, "the status line says what the owner asked"));
    assert.match(row(logs, "the source's own visibility"), /^PASS/);
    passed++; console.log("ok - the line he named passes, and the boolean agrees with it");
  }

  // ---- a near-match is reported as a near-match, with the three parts named ---------------
  {
    const noFallback = "Active: Frame native \u00b7 Source video is visible; native cloning deferred";
    const { run, logs } = world({ status: noFallback, current: { data: { kind: "video" } },
      state: { sourceVisibilityBlocked: true } });
    await run;
    const line = row(logs, "the status line says what the owner asked");
    assert.match(line, /^FAIL/, line);
    assert.match(line, /active=true fallback=false deferred=true/, "it names which part is missing: " + line);
    passed++; console.log("ok - a missing 'fallback' part fails and says which part");
  }
  {
    // The half-fixed state: the card says the line, the module has no blocked flag any more.
    const { run, logs } = world({ status: LINE, current: { data: { kind: "video" } },
      state: { sourceVisibilityBlocked: false } });
    await run;
    assert.match(row(logs, "the source's own visibility"), /^FAIL.*blocked=false.*says true/,
      row(logs, "the source's own visibility"));
    passed++; console.log("ok - a card that says it while the module says otherwise fails");
  }

  // ---- honest skips ----------------------------------------------------------------------
  {
    const none = world({ status: "" });
    await none.run;
    assert.match(row(none.logs, "the status line says what the owner asked"), /^SKIP.*no active preview/);
    const absent = world();
    await absent.run;
    assert.match(row(absent.logs, "the status line says what the owner asked"), /^SKIP.*no status line/);
    // No current source: the second row must not invent a boolean from nothing.
    const idle = world({ status: LINE });
    await idle.run;
    assert.match(row(idle.logs, "the source's own visibility"), /^SKIP.*no current source/);
    const opaque = world({ status: LINE, current: { data: { kind: "video" } }, state: {} });
    await opaque.run;
    assert.match(row(opaque.logs, "the source's own visibility"), /^SKIP.*does not publish sourceVisibilityBlocked/);
    passed++; console.log("ok - no status line, no src, and no published flag are all honest skips");
  }

  // ---- the paste still changes nothing ---------------------------------------------------
  assert.doesNotMatch(src, /setBoolPref|setIntPref|setStringPref|setCharPref/, "the paste writes no preference");
  console.log(`\nlive-check-round11 (${passed} passed)`);
})();
