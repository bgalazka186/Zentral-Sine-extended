"use strict";
const { readNotesSource } = require("./helpers/read-notes-source.cjs");
/* The note menu's three file actions (owner request, 7B "quick"): Show in folder, Open in Obsidian, Delete to the
 * system Trash. Gecko has no OS-Trash API (nsIFile: reveal/launch only; IOUtils: remove only), so the pure parts
 * (the Obsidian URI, the SHFileOperationW request, the "is there a Recycle Bin on this drive" guard) and the store's
 * "hand the note's files to the system Trash" step are tested here; the js-ctypes binding itself is checked by
 * tools/console/trash-probe.js in real Zen (tests/trash-probe-snippet.test.cjs). */
const assert = require("node:assert/strict");
const vm = require("node:vm");
const source = readNotesSource();
const seam = {};
const win = { __zentralNotesTestSeam: seam, ZentralRuntime: { register() {} } };
win.window = win;
vm.runInNewContext(source, { window: win, globalThis: { Services: {} }, ChromeUtils: {}, URL, Date, JSON, Math, Promise, RegExp, Number, Map, Set, Uint8Array, console });
const c = seam.core;
const plain = (v) => JSON.parse(JSON.stringify(v)); // the source runs in another realm: compare plain data
const en = require("../additional/notes/i18n/en.js");
const pl = require("../additional/notes/i18n/pl.js");
let passed = 0;
const test = async (name, fn) => { await fn(); passed++; console.log("ok -", name); };
// The store finishes a little bookkeeping after flush() resolves; a test that counts events waits for it.
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function fakeIO() {
  const files = new Map(), dirs = new Set();
  const norm = (p) => p.replace(/\\/g, "/").replace(/\/+$/, "");
  return {
    files, dirs,
    join: (...parts) => norm(parts.join("/")), filename: (p) => p.split("/").pop(),
    readUTF8: async (p) => { if (!files.has(p)) throw new Error("missing"); return files.get(p).text; },
    writeUTF8: async (p, text) => files.set(p, { text, mtime: Date.now() }),
    remove: async (p) => { if (!files.has(p)) throw new Error("missing"); files.delete(p); },
    exists: async (p) => files.has(p) || dirs.has(p),
    children: async (folder) => {
      if (!dirs.has(folder) && ![...dirs].some((d) => d.startsWith(folder + "/")) && ![...files.keys()].some((f) => f.startsWith(folder + "/"))) throw new Error("missing folder");
      const paths = [...dirs, ...files.keys()].filter((p) => p.startsWith(folder + "/"));
      return [...new Set(paths.filter((p) => !p.slice(folder.length + 1).includes("/")))];
    },
    stat: async (p) => files.has(p) ? { type: "regular", size: files.get(p).bytes?.length ?? 0, lastModified: files.get(p).mtime || 0 } : { type: "directory", size: 0, lastModified: 0 },
    restrict: async () => {}, makeDir: async (p) => { dirs.add(p); const parent = p.slice(0, p.lastIndexOf("/")); if (parent) dirs.add(parent); },
    writeBytes: async (p, bytes) => { if (files.has(p)) throw new Error("exists"); dirs.add(p.slice(0, p.lastIndexOf("/"))); files.set(p, { bytes: new Uint8Array(bytes), mtime: Date.now() }); },
    readBytes: async (p) => { if (!files.has(p)) throw new Error("missing"); return new Uint8Array(files.get(p).bytes); },
    removeTree: async (folder) => { for (const p of [...files.keys()]) if (p.startsWith(folder + "/")) files.delete(p); for (const p of [...dirs]) if (p === folder || p.startsWith(folder + "/")) dirs.delete(p); },
    // What the OS does with the paths it is handed: they are gone from where they were.
    discard(paths) {
      for (const p of paths) {
        files.delete(p);
        for (const k of [...files.keys()]) if (k.startsWith(p + "/")) files.delete(k);
        for (const d of [...dirs]) if (d === p || d.startsWith(p + "/")) dirs.delete(d);
      }
    },
  };
}
async function world() {
  const io = fakeIO(), events = [], notified = [];
  const store = c.createStore({ io, notify: (n) => notified.push(n), windowId: "menu-actions", getDir: async () => "/notes", getMaxSaveMs: () => 5000, setTimer: () => 1, clearTimer: () => {} });
  await store.open();
  store.on((e) => events.push(e));
  return { io, store, events, notified };
}

(async () => {
  // ---------------------------------------------------------------- pure: paths, Obsidian, the shell request
  await test("parentPath walks up Windows and POSIX paths and stops at the root", () => {
    assert.equal(c.parentPath("C:\\notes\\sub"), "C:\\notes");
    assert.equal(c.parentPath("C:\\notes\\sub\\"), "C:\\notes");
    assert.equal(c.parentPath("C:\\notes"), "C:");
    assert.equal(c.parentPath("C:\\"), "C:");
    assert.equal(c.parentPath("/home/u/notes"), "/home/u");
    assert.equal(c.parentPath("/notes"), "/");
    assert.equal(c.parentPath("/"), "/");
    assert.equal(c.parentPath("\\\\server\\share\\dir"), "\\\\server\\share");
    assert.equal(c.parentPath("notes"), "");
    assert.equal(c.parentPath(""), "");
    assert.equal(c.parentPath(null), "");
  });

  await test("obsidianOpenUri hands Obsidian the file's absolute path (Obsidian finds the vault itself)", () => {
    assert.equal(c.obsidianOpenUri("C:\\Vault", "C:\\Vault\\Notes\\Shopping list.n1a2b3c-xy12.md"),
      "obsidian://open?path=C%3A%5CVault%5CNotes%5CShopping%20list.n1a2b3c-xy12.md");
    assert.equal(c.obsidianOpenUri("D:\\My Vault\\", "D:\\My Vault\\A#B?C%25.md"), "obsidian://open?path=D%3A%5CMy%20Vault%5CA%23B%3FC%2525.md");
    assert.equal(c.obsidianOpenUri("/home/u/Vault", "/home/u/Vault/Note.md"), "obsidian://open?path=%2Fhome%2Fu%2FVault%2FNote.md");
    assert.equal(c.obsidianOpenUri("C:\\Vault", "C:\\Vault\\a.md.md"), "obsidian://open?path=C%3A%5CVault%5Ca.md.md", "the real file name is passed as it is");
  });

  await test("obsidianOpenUri refuses a file outside the vault, a traversal and a drive root", () => {
    assert.equal(c.obsidianOpenUri("C:\\Vault", "C:\\Other\\Note.md"), "");
    assert.equal(c.obsidianOpenUri("C:\\Vault", "C:\\Vault\\..\\Note.md"), "");
    assert.equal(c.obsidianOpenUri("C:\\Vault", "C:\\Vault"), "");
    assert.equal(c.obsidianOpenUri("C:\\", "C:\\Note.md"), "");
    assert.equal(c.obsidianOpenUri("", "C:\\Note.md"), "");
    assert.equal(c.obsidianOpenUri("C:\\Vault", null), "");
  });

  await test("the Recycle Bin lookup only accepts a plain drive path", () => {
    assert.equal(c.windowsDriveOf("C:\\notes\\a.md"), "C:\\");
    assert.equal(c.windowsDriveOf("c:/notes/a.md"), "c:\\");
    assert.equal(c.windowsDriveOf("\\\\server\\share\\a.md"), "");
    assert.equal(c.windowsDriveOf("/home/u/a.md"), "");
    assert.equal(c.windowsDriveOf("a.md"), "");
  });

  await test("the SHFileOperationW request is FO_DELETE + FOF_ALLOWUNDO and a double-NUL list of Windows paths", () => {
    assert.deepEqual(plain(c.WINDOWS_TRASH), { wFunc: 0x3, fFlags: 0x454 });
    assert.equal(c.windowsTrashFrom(["C:/notes/a.md", "C:\\notes\\assets\\a"]), "C:\\notes\\a.md\0C:\\notes\\assets\\a\0\0");
    assert.equal(c.windowsTrashFrom(["C:\\a.md"]), "C:\\a.md\0\0");
    assert.equal(c.windowsTrashFrom([]), "\0\0");
  });

  await test("a shell result is mapped to ok / cancelled / a named Windows error", () => {
    assert.deepEqual(plain(c.windowsTrashOutcome(0, 0)), { ok: true, code: 0 });
    assert.deepEqual(plain(c.windowsTrashOutcome(0, 1)), { ok: false, reason: "cancelled", code: 0 });
    assert.deepEqual(plain(c.windowsTrashOutcome(32, 0)), { ok: false, reason: "inUse", code: 32 });
    assert.deepEqual(plain(c.windowsTrashOutcome(5, 0)), { ok: false, reason: "accessDenied", code: 5 });
    assert.deepEqual(plain(c.windowsTrashOutcome(123, 0)), { ok: false, reason: "invalidName", code: 123 }, "123 is ERROR_INVALID_NAME (117 is an IOCTL error, not a name)");
    assert.deepEqual(plain(c.windowsTrashOutcome(1223, 0)), { ok: false, reason: "cancelled", code: 1223 });
    assert.deepEqual(plain(c.windowsTrashOutcome(999, 0)), { ok: false, reason: "failed", code: 999 });
    assert.deepEqual(plain(c.windowsTrashOutcome(undefined, 0)), { ok: false, reason: "failed", code: null });
  });

  await test("runSystemTrash never calls the shell without a Recycle Bin on the drive", async () => {
    const calls = [];
    const shell = (available) => ({ available: async (paths) => { calls.push(["available", paths]); return available; }, trash: async (paths) => { calls.push(["trash", paths]); return { code: 0, aborted: 0 }; } });
    assert.deepEqual(plain(await c.runSystemTrash(["C:\\a.md"], null)), { ok: false, reason: "unsupported" });
    assert.deepEqual(plain(await c.runSystemTrash([], shell(true))), { ok: false, reason: "missing" });
    assert.deepEqual(plain(await c.runSystemTrash(["C:\\a.md"], shell(false))), { ok: false, reason: "noBin" });
    assert.deepEqual(calls, [["available", ["C:\\a.md"]]], "the shell was asked whether the drive has a Recycle Bin, and nothing was deleted");
    assert.deepEqual(plain(await c.runSystemTrash(["C:\\a.md"], { available: async () => { throw new Error("boom"); }, trash: async () => ({ code: 0 }) })), { ok: false, reason: "noBin" });
    assert.deepEqual(plain(await c.runSystemTrash(["C:\\a.md", "", null], shell(true))), { ok: true, paths: ["C:\\a.md"] });
    assert.deepEqual(plain(await c.runSystemTrash(["C:\\a.md"], { available: async () => true, trash: async () => ({ code: 32, aborted: 0 }) })), { ok: false, reason: "inUse", code: 32 });
    assert.deepEqual(plain(await c.runSystemTrash(["C:\\a.md"], { available: async () => true, trash: async () => { throw new Error("nope"); } })), { ok: false, reason: "failed", error: "nope" });
  });

  // ---------------------------------------------------------------- store: the note's files go to the system Trash
  await test("the system Trash takes the note file, its .bak, its pictures and its history; the note leaves Notes", async () => {
    const { io, store, events, notified } = await world();
    const a = store.create("# A\ntext");
    await store.flush(); await tick();
    const file = "/notes/A." + a.id + ".md"; // the note's file is named after its title and its id
    io.files.set(file + ".bak", { text: "older", mtime: 1 });
    await io.makeDir("/notes/assets/" + a.id);
    await io.writeBytes("/notes/assets/" + a.id + "/pic.png", Uint8Array.from([1]));
    await io.makeDir("/notes/history/" + a.id);
    await io.writeBytes("/notes/history/" + a.id + "/20260101T000000Z.md", Uint8Array.from([2]));
    assert.equal(store.notePath(a.id), file);
    events.length = 0; notified.length = 0; // only what the action itself announces
    let handed = null;
    const res = await store.trashToSystem(a.id, async (paths) => { handed = paths; io.discard(paths); return { ok: true, paths }; });
    assert.deepEqual(plain(handed), [file, file + ".bak", "/notes/assets/" + a.id, "/notes/history/" + a.id]);
    assert.deepEqual(plain(res), { ok: true, paths: plain(handed) });
    assert.equal(store.get(a.id), null);
    assert.equal(store.list().length, 0);
    assert.deepEqual(events.map((e) => [e.type, e.id]), [["remove", a.id]]);
    assert.deepEqual(notified.map((n) => [n.kind, n.id, n.dir]), [["deleted", a.id, "/notes"]]);
    assert.equal(await io.exists(file), false);
  });

  await test("a refusal leaves the note, its files and an unsaved edit exactly as they were", async () => {
    const { io, store, events, notified } = await world();
    const a = store.create("# A\ntext");
    await store.flush(); await tick();
    store.update(a.id, "# A\nedited but not saved");
    events.length = 0; notified.length = 0;
    const refused = await store.trashToSystem(a.id, async () => ({ ok: false, reason: "inUse", code: 32 }));
    assert.deepEqual(plain(refused), { ok: false, reason: "inUse", code: 32 });
    assert.equal(store.get(a.id).body, "# A\nedited but not saved");
    assert.equal(await io.exists("/notes/A." + a.id + ".md"), true);
    assert.deepEqual(events, []);
    assert.deepEqual(notified, []);
    // The edit was not dropped from the save set: it is still written.
    await store.flush(); await tick();
    assert.equal((await io.readUTF8("/notes/A." + a.id + ".md")).includes("edited but not saved"), true);
    // A shell that throws is a failure too, not a delete.
    assert.deepEqual(plain(await store.trashToSystem(a.id, async () => { throw new Error("shell gone"); })), { ok: false, reason: "failed" });
    assert.ok(store.get(a.id));
  });

  await test("pictures another note still shows stay where they are", async () => {
    const { io, store } = await world();
    const a = store.create("# A\n![[pic.png]]");
    const b = store.create("# B\n[pic](assets/" + a.id + "/pic.png)");
    await store.flush(); await tick();
    await io.makeDir("/notes/assets/" + a.id);
    await io.writeBytes("/notes/assets/" + a.id + "/pic.png", Uint8Array.from([1]));
    let handed = null;
    await store.trashToSystem(a.id, async (paths) => { handed = paths; io.discard(paths); return { ok: true, paths }; });
    assert.equal(handed[0], "/notes/A." + a.id + ".md");
    assert.equal(handed.includes("/notes/assets/" + a.id), false, "pictures another note still shows are not trashed");
    assert.equal(await io.exists("/notes/assets/" + a.id + "/pic.png"), true);
    assert.ok(store.get(b.id));
  });

  await test("nothing to hand over, an unknown note and a missing shell are reported, never guessed", async () => {
    const { store } = await world();
    let called = 0;
    const trashFn = async () => { called++; return { ok: true }; };
    const saved = store.create("# Saved\n");
    await store.flush(); await tick();
    assert.deepEqual(plain(await store.trashToSystem("no-such-note", trashFn)), { ok: false, reason: "missing" });
    const draft = store.create("# Draft only in memory\n");
    assert.deepEqual(plain(await store.trashToSystem(draft.id, trashFn)), { ok: false, reason: "missing" });
    assert.deepEqual(plain(await store.trashToSystem(saved.id)), { ok: false, reason: "unsupported" });
    assert.equal(called, 0);
    assert.ok(store.get(saved.id) && store.get(draft.id));
    assert.equal(store.notePath("no-such-note"), "");
  });

  // ---------------------------------------------------------------- the menu rows and their texts
  await test("the note menu offers the three actions, in the list menu and in the Trash menu", () => {
    const menu = source.slice(source.indexOf("function noteMenuItems(n) {"), source.indexOf("function setCompanionOpenBeside(n) {"));
    assert.ok(menu, "the note menu is where it was");
    assert.equal((menu.match(/t\("tree\.note\.showInFolder"\)/g) || []).length, 2, "Show in folder, for a live note and for a trashed one");
    assert.equal((menu.match(/\.\.\.obsidianRow\(n\)/g) || []).length, 2, "Open in Obsidian, for a live note and for a trashed one");
    assert.equal((menu.match(/\.\.\.systemTrashRow\(n\)/g) || []).length, 2, "Delete to the system Trash, beside Move to trash and beside Delete forever");
    assert.match(menu, /!shareInfo\?\.sharedFromOtherSpace \? \[\{ sep: true \}, \{ icon: "trash", label: "Move to trash"[\s\S]*\.\.\.systemTrashRow\(n\)\]/, "a note owned by another space is never trashed from here");
    assert.match(source, /function systemTrashRow\(n\) \{[\s\S]*if \(!state\.supported\) return \[\];/, "the row is hidden where there is no system Trash at all");
    assert.match(source, /function askNoteSystemTrash\(id, after\) \{[\s\S]*openCard\([\s\S]*env\.trashNoteInSystem\?\.\(id\)/, "the action asks first, then hands the files to the system Trash");
  });

  await test("the shipped binding is the shell call, guarded by the Recycle Bin check, loaded from the ctypes module", () => {
    const block = source.slice(source.indexOf("function windowsShell() {"), source.indexOf("const systemTrash = (paths) => runSystemTrash(paths, windowsShell());"));
    assert.match(block, /ChromeUtils\.importESModule\("resource:\/\/gre\/modules\/ctypes\.sys\.mjs"\)\?\.ctypes/, "js-ctypes is a module in current builds");
    assert.match(block, /typeof ctypes === "object"/, "the bare global of older builds is still accepted");
    assert.match(block, /SHQueryRecycleBinW\(wstr\(root, 1\), info\.address\(\)\) === 0/, "a drive without a Recycle Bin is refused");
    assert.match(block, /op\.wFunc = WINDOWS_TRASH\.wFunc;/);
    assert.match(block, /op\.fFlags = WINDOWS_TRASH\.fFlags;/);
    assert.match(block, /op\.pFrom = wstr\(windowsTrashFrom\(paths\)\);/);
    assert.doesNotMatch(block, /moveToTrash/, "there is no such API; the code must not pretend there is");
  });

  await test("start-up does not open the notes folder for the menu's Obsidian row", async () => {
    const { createFakeZen } = require("./helpers/fake-zen-browser.cjs");
    const zen = createFakeZen({ files: new Map(), id: "startup" });
    try {
      await new Promise((resolve) => setTimeout(resolve, 30));
      assert.equal(zen.seam.store.dir, null, "a window must not read the whole notes folder just to have an answer ready for a menu nobody opened");
      assert.doesNotMatch(source, /withStore\(\(\) => \{ refreshObsidianVault/, "the lookup starts when the menu is opened, not before");
      assert.match(source, /function obsidianRow\(n\) \{\n        quiet\(env\.refreshObsidianVault\?\.\(\)\);/, "every menu opening refreshes the answer for the next one");
      await zen.seam.ensureStore();
      assert.equal(zen.seam.store.dir, "/profile/zentral-notes");
    } finally { await zen.destroy(); }
  });

  await test("every new menu text exists in English and in Polish", () => {
    const keys = Object.keys(en.strings).filter((k) => /^tree\.note\.(showInFolder|shownInFolder|fileMissing|openInObsidian|obsidian|systemTrash)/.test(k));
    assert.equal(keys.length, 22);
    for (const key of keys) assert.equal(typeof pl.strings[key], "string", "Polish is missing " + key);
    assert.equal(pl.strings["tree.note.systemTrash"], "Usu\u0144 do Kosza systemowego");
  });

  console.log(`${passed} note menu action tests passed`);
})().catch((error) => { console.error(error); process.exitCode = 1; });
