"use strict";
/* tools/console/live-check.js is the one paste the owner runs at the end: every feature, every behaviour he asked for
 * and the memory numbers, in one pass, copied to the clipboard and opened as a page.
 *
 * Real Zen cannot run here, so the snippet is replayed twice against fake windows:
 *   - a healthy window, where it must reach its summary with no failure and copy the report;
 *   - a window with nothing of ours in it, where every feature check must SKIP rather than fail (a report full of red
 *     because the mod is not loaded would train the owner to ignore red).
 * The fake preferences are a real typed store, so the "half-written preference" check is exercised both ways.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const src = fs.readFileSync(path.join(__dirname, "..", "tools/console/live-check.js"), "utf8");

let passed = 0;
const test = async (name, fn) => {
  await fn();
  passed += 1;
  console.log("ok -", name);
};

function prefsStore(initial = {}) {
  const values = new Map(Object.entries(initial));
  const api = {
    PREF_BOOL: 128,
    PREF_INT: 64,
    PREF_STRING: 32,
    getPrefType: (key) => {
      if (!values.has(key)) return 0;
      const value = values.get(key);
      return typeof value === "boolean" ? 128 : typeof value === "number" ? 64 : 32;
    },
    getBoolPref: (key) => values.get(key),
    getIntPref: (key) => values.get(key),
    getStringPref: (key) => String(values.get(key)),
    set: (key, value) => values.set(key, value),
    values,
  };
  return api;
}

function world({ loaded = true, prefs = {}, notes = true } = {}) {
  const clipboard = [];
  const logs = [];
  const tabs = [];
  const store = prefsStore({
    "zen.workspace.zentral.language": "pl",
    "zen.workspace.zentral.hardcore_level": "1",
    "zen.workspace.zentral.boost.game_restore_on_exit": "ask",
    ...prefs,
  });
  const runtime = loaded
    ? {
        version: "3.4.3",
        snapshot: () => ({
          features: [
            { id: "apps", state: "active" },
            { id: "notes", state: "active" },
            { id: "boost", state: "active" },
            { id: "hardcore", state: "active" },
            { id: "video", state: "suspended" },
          ],
        }),
        diagnosticsReport: () => "the layout budget is enforced; see tests/panel-position-*",
        settingsText: (text) => text,
      }
    : null;
  const boost = loaded
    ? {
        memoryMB: () => 4096,
        gameModeState: () => ({
          on: false, hardcore: "released", hardcoreLevel: 0,
          transparency: { pref: "browser.tabs.allow_transparent_browser", state: "on" },
          light: { borrowed: false, changed: [], restored: [], reason: "not-borrowed" },
        }),
        lightProfileState: () => ({ on: false, undo: [], plan: { changing: 2, rows: [{ state: "would" }, { state: "absent" }] } }),
      }
    : null;
  const document = {
    documentElement: {
      getAttribute: (name) =>
        ({ windowtype: "navigator:browser", "zen-compact-mode": null, "zen-right-side": "left" })[name] ?? null,
      hasAttribute: () => false,
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    getElementById: () => null,
  };
  const win = {
    document,
    innerWidth: 2560,
    innerHeight: 1440,
    ZentralRuntime: runtime,
    ZentralBoost: boost,
    ZentralHardcore: loaded
      ? { level: () => 1, status: () => ({ level: 1, on: true, effects: true, paused: false, suspended: [] }) }
      : null,
    __zentralNotesTestSeam: notes
      ? {
          core: {
            parseMediaEmbed: (url) => {
              if (/^https:\/\/youtu\.be\/[A-Za-z0-9_-]{11}$/.test(url)) return { provider: "youtube" };
              const ch = /^https:\/\/www\.twitch\.tv\/([A-Za-z0-9_]{1,25})$/.exec(url);
              if (ch) return { provider: "twitch", src: "https://player.twitch.tv/?channel=" + ch[1] };
              if (/^https:\/\/www\.twitch\.tv\/videos\/\d+$/.test(url)) return { provider: "twitch" };
              return null;
            },
          },
        }
      : null,
    console: { log: (...args) => logs.push(args.join(" ")) },
    gBrowser: { addTab: (url) => { tabs.push(url); return { id: tabs.length }; }, selectedTab: null },
  };
  win.window = win;
  const services = {
    appinfo: { version: "161.0", appBuildID: "20261129" },
    scriptSecurityManager: { getSystemPrincipal: () => ({ system: true }) },
  };
  const sandbox = {
    ...win,
    window: win,
    globalThis: win,
    console: win.console,
    Cc: { "@mozilla.org/widget/clipboardhelper;1": { getService: () => ({ copyString: (text) => clipboard.push(text) }) } },
    Ci: { nsIClipboardHelper: Symbol("clipboard") },
    Services: services,
    ChromeUtils: { requestProcInfo: () => ({ memory: 900_000_000, children: [{ memory: 500_000_000 }, { memory: 1_200_000_000 }] }) },
    Date, JSON, Math, Number, String, Object, Array, Promise, Map, Set, RegExp, Boolean, Symbol, isNaN, parseInt, parseFloat, encodeURIComponent,
  };
  // The preference service: the snippet asks the component for it, so `Cc` answers with the same store.
  sandbox.Cc["@mozilla.org/preferences-service;1"] = { getService: () => store };
  vm.createContext(sandbox);
  return { sandbox, clipboard, logs, tabs, store };
}

test("a healthy window reaches its summary with no failure, and copies the report", async () => {
  const w = world();
  const answer = await vm.runInContext(src, w.sandbox, { filename: "live-check.js" });
  assert.match(answer, /^RESULT: \d+ pass, 0 fail, \d+ skip/);
  assert.equal(w.clipboard.length, 1, "one clipboard copy");
  const report = w.clipboard[0];
  assert.match(report, /ZENTRAL LIVE CHECK/);
  assert.match(report, /Twitch and YouTube are the only providers/);
  // §1.11: the memory lines are the point of the paste, so the per-process rows are checked, not just the total.
  assert.match(report, /card total=900\+2 children = 2600 MB/);
  assert.match(report, /process .*1200 MB/);
  assert.equal(w.tabs.length, 1, "the HTML report is opened as a page");
  assert.match(decodeURIComponent(w.tabs[0]), /<table>/);
});

test("a window with none of our code SKIPs instead of failing", async () => {
  const w = world({ loaded: false, notes: false });
  const answer = await vm.runInContext(src, w.sandbox, { filename: "live-check.js" });
  assert.match(answer, /0 fail/);
  assert.match(answer, /skip/);
  const report = w.clipboard[0];
  assert.equal(/^FAIL/m.test(report), false, "nothing is red in a window that never loaded the pack:\n" + report);
  assert.match(report, /SKIP  environment  zentral — not loaded in this window/);
  assert.match(report, /SKIP  boost +state — Boost is not loaded in this window/);
});

test("a preference left in a shape no code writes is reported", async () => {
  const w = world({ prefs: { "zen.workspace.zentral.windows": "sometimes" } });
  const answer = await vm.runInContext(src, w.sandbox, { filename: "live-check.js" });
  assert.match(answer, /1 fail/);
  assert.match(w.clipboard[0], /zen\.workspace\.zentral\.windows=sometimes/);
});

test("the snippet writes no preference and closes nothing", async () => {
  const w = world();
  const before = JSON.stringify([...w.store.values.entries()]);
  await vm.runInContext(src, w.sandbox, { filename: "live-check.js" });
  assert.equal(JSON.stringify([...w.store.values.entries()]), before, "the store is untouched");
  // The only DOM action is the report tab; there is no remove/close/open-preference call anywhere in the source.
  assert.doesNotMatch(src, /removeTab|gBrowser\.removeCurrentTab|setBoolPref|setStringPref|setIntPref/);
  // And the one tab it opens is the report, built from a data: URL it wrote itself.
  assert.match(w.tabs[0], /^data:text\/html;charset=utf-8,/);
});

console.log(`\nlive-check-snippet (${passed} passed)`);
