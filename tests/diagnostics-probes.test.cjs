"use strict";
// "Copy diagnostics" runs the read-only console tools itself. The real runProbe and the real tool files run here; the
// window is empty and every way of changing it throws, so a tool that starts writing fails this test.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const src = read("loader/ZentralRuntime.js").replace(/\r\n/g, "\n");
const block = src.slice(src.indexOf("  // Console tools that only read"), src.indexOf("  function noteDiagnostic("));
const writes = [];
const forbid = (what) => () => { writes.push(what); throw new Error("write: " + what); };
const rootNode = { getAttribute: () => null, hasAttribute: () => false, getAttributeNames: () => [] };
const win = {
  document: { documentElement: rootNode, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
    createElement: forbid("createElement") },
  Services: {
    appinfo: { name: "Zen", version: "1" },
    wm: { getMostRecentBrowserWindow: () => null, getEnumerator: () => ({ hasMoreElements: () => false }) },
    prefs: new Proxy({}, { get: (_, key) => (/^(set|clear)/.test(String(key)) ? forbid(String(key)) : () => "") }),
  },
  getComputedStyle: () => ({}),
};
win.window = win;

(async () => {
  const api = vm.runInNewContext(`${block}\n({ REPORT_PROBES, runProbe })`, {
    moduleLoader: {
      runScoped: (file, scope) => vm.runInNewContext(read(file), { ...win, window: win, ...scope }),
    },
  });
  assert.ok(api.REPORT_PROBES.length >= 7);
  // The loader's real path rule must let every probe through.
  const rule = /if \(!(\/\^tools.*?\$\/)\.test\(path\)\)/.exec(read("loader/Zentral.uc.js"));
  assert.ok(rule, "runScoped has its path rule");
  for (const name of api.REPORT_PROBES) assert.ok(vm.runInNewContext(rule[1]).test("tools/console/" + name + ".js"), name);
  for (const name of api.REPORT_PROBES) {
    const out = (await api.runProbe(name)).join("\n");
    assert.ok(out.trim(), name + " says something");
    assert.doesNotMatch(out, /probe failed|\[clipboard\]/, name + " runs in an empty window: " + out);
  }
  assert.deepEqual(writes, [], "no probe tried to change anything");
  console.log("diagnostics-probes: " + api.REPORT_PROBES.length + " read-only probes ran");
})().catch((error) => { console.error(error); process.exitCode = 1; });
