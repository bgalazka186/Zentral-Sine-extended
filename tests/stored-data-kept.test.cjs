"use strict";
/* Rare events (damaged file or pref, newer format after a downgrade, locked file) must not end in a silent overwrite. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { readNotesSource } = require("./helpers/read-notes-source.cjs");

const between = (source, from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));

(async () => {
  const code = between(readNotesSource(), "async function readStoredJson", "async function loadSpaceRegistry");
  const files = new Map();
  let locked = false, copyFails = false;
  const io = {
    exists: async (p) => files.has(p),
    readUTF8: async (p) => { if (locked) throw new Error("locked"); return files.get(p); },
    writeUTF8: async (p, text) => { if (copyFails) throw new Error("disk full"); files.set(p, text); },
  };
  const read = new Function("io", "now", code + "return readStoredJson;")(io, () => 7);
  const valid = (v) => v.version === 1;

  assert.equal(await read("/i.json", valid), null, "no file");
  files.set("/i.json", '{"version":1,"a":2}');
  assert.equal((await read("/i.json", valid)).a, 2);
  assert.equal(files.size, 1, "a good file is not copied");
  for (const bad of ["{broken", '{"version":2}', "null"]) {
    files.set("/i.json", bad);
    assert.equal(await read("/i.json", valid), null);
    assert.equal(files.get("/i.json.unreadable-7"), bad, "copied aside before anyone writes");
  }
  copyFails = true;
  await assert.rejects(read("/i.json", valid), "no copy, no overwrite");
  copyFails = false; locked = true;
  await assert.rejects(read("/i.json", valid), "a locked file is not treated as empty");

  const folders = fs.readFileSync(path.join(__dirname, "..", "additional/folders/ZentralColorfulFolders.uc.js"), "utf8");
  const readable = new Function("MAX_DATA_LENGTH",
    between(folders, "function readableData", "function parseThemes") + "return { readableData, readableThemes };")(1000);
  assert.ok(readable.readableData('{"v":2,"r":[]}') && readable.readableThemes("[]"));
  for (const bad of ["{x", '{"v":3,"r":[]}', "null", " ".repeat(1001)]) assert.ok(!readable.readableData(bad), bad.slice(0, 20));
  assert.ok(!readable.readableThemes("{}"));
  // Prefs rewritten from a value that read as empty.
  const panels = fs.readFileSync(path.join(__dirname, "..", "extension/panels/browsers/ZentralBrowserIntegrations.uc.js"), "utf8");
  const prefs = new Map();
  const Services = { prefs: { getStringPref: (k, d) => prefs.get(k) ?? d, setStringPref: (k, v) => prefs.set(k, v) } };
  const save = new Function("Services", "PANEL_CONTAINERS_PREF",
    /function savePanelContainerAssignments[\s\S]*?\n    }\n/.exec(panels)[0] + "return savePanelContainerAssignments;")(Services, "c");
  prefs.set("c", '{"a":2}'); save({ b: 1 });
  assert.ok(!prefs.has("c.unreadable"), "a good value is not copied");
  prefs.set("c", "{broken"); save({ b: 1 });
  assert.equal(prefs.get("c.unreadable"), "{broken");
  console.log("stored data kept: ok");
})().catch((error) => { console.error(error); process.exit(1); });
