"use strict";
const { readNotesSource } = require("./helpers/read-notes-source.cjs");
/* Note files are named "Title.ID.md" (owner decision, 2026-12-02): the title part follows the note's first line and
 * the id never changes; a link is written with the real file name, so it also works in Obsidian; renaming a note
 * rewrites the links to it; every existing file is renamed once, at start-up, inside the coordinated start-up step.
 * A rename that cannot be done is left undone and the old name keeps working. */
const assert = require("node:assert/strict");
const vm = require("node:vm");
const source = readNotesSource();
const PARSER = require("../additional/notes/parser/ZentralNotesParserGraph.js");

function boot(withParser) {
  const seam = {};
  const win = { __zentralNotesTestSeam: seam, ZentralRuntime: { register() {} } };
  if (withParser) win.__zentralNotesParts = { "notes-parser": PARSER };
  win.window = win;
  vm.runInNewContext(source, { window: win, globalThis: { Services: {} }, ChromeUtils: {}, URL, Date, JSON, Math, Promise, RegExp, Number, Map, Set, Uint8Array, console });
  return seam.core;
}
const c = boot(false); // the host's own copies (no parser part)
const full = boot(true); // the full pack: the parser part answers
const plain = (v) => JSON.parse(JSON.stringify(v)); // the source runs in another realm
let passed = 0;
const test = async (name, fn) => { await fn(); passed++; console.log("ok -", name); };
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function fakeIO({ move = true, failMove = false, folderMove = false } = {}) {
  const files = new Map(), dirs = new Set();
  const io = {
    files, dirs,
    join: (...parts) => parts.join("/").replace(/\/+/g, "/").replace(/\/$/, ""),
    filename: (p) => p.split("/").pop(),
    readUTF8: async (p) => { if (!files.has(p)) throw new Error("missing"); return files.get(p).text; },
    writeUTF8: async (p, text, opts = {}) => {
      if (opts.mode === "create" && files.has(p)) throw new Error("exists");
      if (opts.backupFile && files.has(p)) files.set(opts.backupFile, { ...files.get(p) });
      files.set(p, { text: String(text), mtime: Date.now() });
    },
    remove: async (p) => { files.delete(p); },
    exists: async (p) => files.has(p) || dirs.has(p),
    children: async (folder) => {
      const all = [...dirs, ...files.keys()].filter((p) => p.startsWith(folder + "/"));
      if (!dirs.has(folder) && !all.length) throw new Error("missing folder");
      return [...new Set(all.filter((p) => !p.slice(folder.length + 1).includes("/")))];
    },
    stat: async (p) => (files.has(p) ? { type: "regular", size: (files.get(p).text || "").length, lastModified: files.get(p).mtime || 0 } : { type: "directory", size: 0, lastModified: 0 }),
    restrict: async () => {},
    makeDir: async (p) => { dirs.add(p); const parent = p.slice(0, p.lastIndexOf("/")); if (parent) dirs.add(parent); },
    writeBytes: async (p, bytes) => { files.set(p, { bytes: new Uint8Array(bytes), mtime: Date.now() }); },
    readBytes: async (p) => { if (!files.has(p)) throw new Error("missing"); return new Uint8Array(files.get(p).bytes); },
    removeTree: async (folder) => { for (const p of [...files.keys()]) if (p.startsWith(folder + "/")) files.delete(p); for (const p of [...dirs]) if (p === folder || p.startsWith(folder + "/")) dirs.delete(p); },
  };
  if (move) io.move = async (from, to) => {
    if (failMove) throw new Error("the disk is busy");
    if (!files.has(from)) throw new Error("missing");
    files.set(to, files.get(from));
    files.delete(from);
  };
  // A storage whose "move" only handles folders: a single file stays where it is without an error.
  if (folderMove) io.moveTree = async (from, to) => { for (const p of [...files.keys()]) if (p.startsWith(from + "/")) { files.set(to + p.slice(from.length), files.get(p)); files.delete(p); } };
  return io;
}
async function world(opts = {}) {
  const io = fakeIO(opts), events = [], notified = [];
  const store = c.createStore({ io, notify: (n) => notified.push(n), windowId: opts.windowId || "file-names", getDir: async () => "/notes", getMaxSaveMs: () => 5000, setTimer: () => 1, clearTimer: () => {} });
  store.on((e) => events.push(e));
  if (opts.open !== false) await store.open();
  return { io, store, events, notified };
}
const noteText = (id, body) => "---\nid: " + id + "\ncreated: 2026-01-01T00:00:00.000Z\nupdated: 2026-01-01T00:00:00.000Z\n---\n\n" + body;
const names = (io) => [...io.files.keys()].filter((p) => p.endsWith(".md") && p.split("/").length === 3).map((p) => p.slice("/notes/".length)).sort(); // note files only, not the version history

(async () => {
  // ------------------------------------------------------------------ the pure rules
  await test("the host copies and the parser part agree on every file-name rule", () => {
    const titles = ["Shopping list", "50/50: yes?", "  ..  ", "Wait.. what", "A. ", "", "Zakupy (lista)", "x".repeat(400), "a\tb\nc", "CON", ".hidden", " leading", "trailing ", "a<b>c|d\"e*f"];
    for (const title of titles) {
      assert.equal(c.safeNoteTitle(title, "n1a2b3c-xy12"), PARSER.safeNoteTitle(title, "n1a2b3c-xy12"), "safeNoteTitle " + JSON.stringify(title));
      assert.equal(full.safeNoteTitle(title, "n1a2b3c-xy12"), PARSER.safeNoteTitle(title, "n1a2b3c-xy12"));
      assert.equal(c.noteFileBase(title, "n1a2b3c-xy12"), PARSER.noteFileBase(title, "n1a2b3c-xy12"), "noteFileBase " + JSON.stringify(title));
    }
    const fileNames = [["Shopping list.n1a2b3c-xy12.md", "n1a2b3c-xy12"], ["Shopping list.n1a2b3c-xy12.md", ""], ["n1a2b3c-xy12.md", "n1a2b3c-xy12"], ["Meeting notes 2024.01.md", ""], ["Meeting notes 2024.01.Meeting notes 2024.01.md", "Meeting notes 2024.01"],
      ["Zakupy (lista).n1.md", "n1"], ["Zakupy (lista).n1.md", ""], ["x.md", "other"], ["../x.md", "x"], ["a..b.md", ""], [".hidden.md", ""], ["a/b.md", ""], ["x.md.bak", ""], ["x.MD", ""], ["", ""]];
    for (const [name, own] of fileNames) {
      assert.equal(c.noteIdFromFileName(name, own), PARSER.noteIdFromFileName(name, own), "noteIdFromFileName " + name);
      assert.equal(full.noteIdFromFileName(name, own), PARSER.noteIdFromFileName(name, own));
    }
    const hrefs = ["n1abc-0001.md", "./n1abc-0001.md#top", "My%20note.md", "Shopping%20list.n1a2b3c-xy12.md", "a.b.md", "Zakupy%20(lista).n1.md", "https://x.org/a.md", "/abs/a.md", "../a.md", "dir/a.md", "a%2Fb.md", "a.txt", "a.MD", "", "%E0%A4%A.md", "a..b.md", "C:\\x.md"];
    for (const href of hrefs) {
      assert.equal(c.noteLinkFile(href), PARSER.noteLinkFile(href), "noteLinkFile " + href);
      assert.equal(c.noteLinkTarget(href), PARSER.noteLinkTarget(href), "noteLinkTarget " + href);
      assert.equal(full.noteLinkTarget(href), PARSER.noteLinkTarget(href));
    }
    for (const base of ["A.B.C", "id", "Meeting notes 2024.01", "x."]) {
      assert.deepEqual(plain(c.noteLinkCandidates(base)), PARSER.noteLinkCandidates(base));
      assert.equal(c.encodeNoteFile(base), PARSER.encodeNoteFile(base));
    }
  });

  await test("a title becomes a file name: nothing a file system refuses, no dot or blank at an end, bounded length", () => {
    assert.equal(c.noteFileBase("Shopping list", "n1a2b3c-xy12"), "Shopping list.n1a2b3c-xy12");
    assert.equal(c.noteFileBase("50/50: yes?", "n1"), "50 50 yes.n1");
    assert.equal(c.noteFileBase("Wait.. what", "n1"), "Wait. what.n1");
    assert.equal(c.noteFileBase("A. ", "n1"), "A.n1");
    assert.equal(c.noteFileBase("  ..  ", "n1"), "n1", "a title that leaves nothing usable keeps the bare id");
    assert.equal(c.noteFileBase("", "n1"), "n1");
    assert.equal(c.noteFileBase("Zakupy (lista)", "n1"), "Zakupy (lista).n1");
    assert.equal(c.noteFileBase("x", ""), "");
    const long = c.noteFileBase("y".repeat(400), "n1a2b3c-xy12");
    assert.ok(long.length <= 200 && long.endsWith(".n1a2b3c-xy12"), long.length);
    assert.equal(c.noteFileBase("z".repeat(199) + ".", "n1a2b3c-xy12").endsWith("..n1a2b3c-xy12"), false, "a cut never leaves a trailing dot");
    for (const title of ["a/b", "a\\b", "a:b", "a*b", "a?b", 'a"b', "a<b", "a>b", "a|b", "a\u0000b", "a\u007fb"]) assert.ok(c.NOTE_FILE_RE.test(c.noteFileBase(title, "n1")), JSON.stringify(title));
  });

  await test("the id comes from the file name and the note's own front matter", () => {
    assert.equal(c.noteIdFromFileName("Shopping list.n1a2b3c-xy12.md", "n1a2b3c-xy12"), "n1a2b3c-xy12");
    assert.equal(c.noteIdFromFileName("Shopping list.n1a2b3c-xy12.md", ""), "n1a2b3c-xy12", "an id the store makes is read from the name when the file has no front matter");
    assert.equal(c.noteIdFromFileName("n1a2b3c-xy12.md", "n1a2b3c-xy12"), "n1a2b3c-xy12", "the old layout");
    assert.equal(c.noteIdFromFileName("Meeting notes 2024.01.md", ""), "Meeting notes 2024.01", "a foreign file keeps its whole name as its id");
    assert.equal(c.noteIdFromFileName("Meeting notes 2024.01.Meeting notes 2024.01.md", "Meeting notes 2024.01"), "Meeting notes 2024.01", "an id with dots is read back from the file's own id");
    assert.equal(c.noteIdFromFileName("Zakupy (lista).n1.md", "n1"), "n1");
    assert.equal(c.noteIdFromFileName("Zakupy (lista).n1.md", ""), "", "without its id such a name is not a note file");
    assert.equal(c.noteIdFromFileName("x.md", "other"), "x", "an id the file name does not end with is ignored");
    for (const bad of ["../x.md", "a..b.md", ".hidden.md", "a/b.md", "x.md.bak", "x.MD", "", "meta.json"]) assert.equal(c.noteIdFromFileName(bad, ""), "", bad);
    assert.ok(c.FILE_RE.test("Zakupy (lista).n1.md") && c.FILE_RE.test("a.b.md") && !c.FILE_RE.test("a:b.md") && !c.FILE_RE.test(".md"));
  });

  await test("a link is read back: old links, Title.ID links, exact file names, ids with dots", () => {
    assert.equal(c.noteLinkFile("Shopping%20list.n1a2b3c-xy12.md#top"), "Shopping list.n1a2b3c-xy12");
    assert.deepEqual(plain(c.noteLinkCandidates("A.B.C")), ["A.B.C", "C", "B.C"]);
    assert.equal(c.noteLinkTarget("Shopping%20list.n1a2b3c-xy12.md"), "n1a2b3c-xy12", "the part after the last dot is an id the store makes");
    assert.equal(c.noteLinkTarget("Meeting%20notes%202024.01.md"), "Meeting notes 2024.01", "anything else is the whole name, as before");
    const known = (id) => id === "01" || id === "Meeting notes 2024.01";
    assert.equal(PARSER.noteLinkTarget("Meeting%20notes%202024.01.Meeting%20notes%202024.01.md", known), "01", "without the file list a shorter id can win");
    assert.equal(PARSER.noteLinkTarget("Meeting%20notes%202024.01.Meeting%20notes%202024.01.md", known, (base) => (base === "Meeting notes 2024.01.Meeting notes 2024.01" ? "Meeting notes 2024.01" : "")), "Meeting notes 2024.01", "the file's own name wins");
    assert.equal(PARSER.noteLinkTarget("Old%20name.n1.md", (id) => id === "n1"), "n1", "a stale link still resolves through the id");
  });

  await test("a link is written with the real file name and reads back to the same note", async () => {
    const { store } = await world();
    const a = store.create("# Shopping list\ntext");
    const b = store.create("# Recipes\n[list](" + a.id + ".md)");
    const md = c.buildNoteLink(a.id, "the list", "top");
    assert.equal(md, "[the list](Shopping%20list." + a.id + ".md#top)");
    assert.equal(c.noteLinkTarget(md.split("](")[1].slice(0, -1)), a.id);
    assert.equal(c.buildNoteLink("no-such-note", "x"), "[x](no-such-note.md)", "a note this window does not have keeps the old form");
    assert.equal(c.noteLinkTarget(c.buildNoteLink(b.id, "x").slice(4, -1)), b.id);
    assert.deepEqual(plain([...c.noteLinksIn(b.body)]), [a.id]);
    await store.close();
  });

  await test("renaming rewrites every link that points at the old name, and only those", () => {
    const names = new Map([["n1", "New title.n1.md"], ["Meeting notes 2024.01", "Meeting notes 2024.01.Meeting notes 2024.01.md"]]);
    const body = "[a](n1.md) [b](Old%20title.n1.md#h) [c](Meeting%20notes%202024.01.md) [d](Other.n2.md) [e](https://x.org/n1.md) `](n1.md)`\n```\n](n1.md)\n```";
    const out = c.rewriteNoteLinks(body, names);
    assert.equal(out, "[a](New%20title.n1.md) [b](New%20title.n1.md#h) [c](Meeting%20notes%202024.01.Meeting%20notes%202024.01.md) [d](Other.n2.md) [e](https://x.org/n1.md) `](n1.md)`\n```\n](n1.md)\n```");
    const parens = c.rewriteNoteLinks("[p](n1a2b3c-xy12.md)", new Map([["n1a2b3c-xy12", "Zakupy (lista).n1a2b3c-xy12.md"]]));
    assert.equal(parens, "[p](Zakupy%20%28lista%29.n1a2b3c-xy12.md)");
    assert.equal(c.noteLinkTarget(parens.slice(4, -1)), "n1a2b3c-xy12", "and it reads back");
    assert.equal(PARSER.rewriteNoteLinks(body, names), out, "the parser part rewrites the same way");
  });

  // ------------------------------------------------------------------ the store
  await test("a saved note is stored as Title.ID.md and its file follows the title", async () => {
    const { io, store, notified } = await world();
    const a = store.create("# Shopping list\ntext");
    await store.flush(); await tick();
    assert.deepEqual(names(io), ["Shopping list." + a.id + ".md"]);
    assert.equal(store.notePath(a.id), "/notes/Shopping list." + a.id + ".md");
    const before = io.files.get(store.notePath(a.id)).text;
    store.update(a.id, "# Shopping list\nmore text");
    await store.flush(); await tick();
    assert.equal(io.files.get(store.notePath(a.id)).text.includes("more text"), true);
    assert.deepEqual(names(io), ["Shopping list." + a.id + ".md"]);
    store.update(a.id, "# Groceries\nmore text");
    await store.flush(); await tick();
    assert.deepEqual(names(io), ["Groceries." + a.id + ".md"], "the old file is gone, not left beside the new one");
    assert.equal(io.files.has("/notes/Shopping list." + a.id + ".md"), false);
    assert.equal(io.files.has("/notes/Shopping list." + a.id + ".md.bak"), false, "and so is its backup copy");
    assert.ok(notified.some((n) => n.kind === "renamed" && n.id === a.id && n.file === "Groceries." + a.id), "the other windows are told the new name");
    assert.ok(notified.some((n) => n.kind === "saved" && n.file === "Groceries." + a.id));
    store.update(a.id, "   ");
    await store.flush(); await tick();
    assert.deepEqual(names(io), [a.id + ".md"], "a note without a title keeps the bare id");
    assert.ok(before.includes("id: " + a.id));
    await store.close();
  });

  await test("renaming a note rewrites the links to it in other notes and leaves their own times alone", async () => {
    const { io, store, events } = await world();
    const target = store.create("# Old title\ntarget");
    const other = store.create("# Other\n[old](" + target.id + ".md) and [mine](Other." + "x.md)".replace("x", store.create("# Third\nt").id));
    const third = store.list().find((n) => n.id !== target.id && n.id !== other.id);
    store.update(other.id, "# Other\n[old](" + target.id + ".md) and [third](Third." + third.id + ".md)");
    await store.flush(); await tick();
    const otherBefore = store.get(other.id);
    const updatedBefore = otherBefore.updated;
    store.update(target.id, "# New title\ntarget");
    await store.flush(); await tick();
    assert.deepEqual(names(io), ["New title." + target.id + ".md", "Other." + other.id + ".md", "Third." + third.id + ".md"].sort());
    assert.equal(store.get(other.id).body, "# Other\n[old](New%20title." + target.id + ".md) and [third](Third." + third.id + ".md)");
    assert.equal(store.get(other.id).updated, updatedBefore, "a link fix is not an edit of that note");
    assert.equal(io.files.get("/notes/Other." + other.id + ".md").text.includes("New%20title." + target.id + ".md"), true, "and it is saved");
    assert.ok(events.some((e) => e.type === "change" && e.id === other.id && e.source === "rename"));
    assert.deepEqual(plain([...c.noteLinksIn(store.get(other.id).body)]).sort(), [target.id, third.id].sort());
    await store.close();
  });

  await test("start-up renames every existing file once, rewrites the links and writes the id into a foreign file", async () => {
    const { io, store, notified } = await world({ open: false });
    io.files.set("/notes/n1a2b3c-xy12.md", { text: noteText("n1a2b3c-xy12", "# Shopping list\ntext"), mtime: 1 });
    io.files.set("/notes/n1b2c3d-zz99.md", { text: noteText("n1b2c3d-zz99", "# Other\n[list](n1a2b3c-xy12.md)"), mtime: 1 });
    io.files.set("/notes/Recipes.md", { text: "# Best recipes\n[list](n1a2b3c-xy12.md)", mtime: 1 });
    io.files.set("/notes/Meeting notes 2024.01.md", { text: "# Meeting\n[recipes](Recipes.md)", mtime: 1 });
    io.files.set("/notes/untitled-note.md", { text: noteText("untitled-note", ""), mtime: 1 });
    io.files.set("/notes/Zakupy (lista).md", { text: "# Foreign with brackets\n", mtime: 1 });
    await store.open(); await tick();
    assert.deepEqual(names(io), ["Best recipes.Recipes.md", "Meeting.Meeting notes 2024.01.md", "Other.n1b2c3d-zz99.md", "Shopping list.n1a2b3c-xy12.md", "untitled-note.md", "Zakupy (lista).md"].sort());
    assert.deepEqual(plain(store.list().map((n) => n.id)).sort(), ["Meeting notes 2024.01", "Recipes", "n1a2b3c-xy12", "n1b2c3d-zz99", "untitled-note"].sort());
    assert.equal(store.get("n1b2c3d-zz99").body.trim(), "# Other\n[list](Shopping%20list.n1a2b3c-xy12.md)");
    assert.equal(store.get("Meeting notes 2024.01").body.trim(), "# Meeting\n[recipes](Best%20recipes.Recipes.md)");
    assert.equal(io.files.get("/notes/Best recipes.Recipes.md").text.startsWith("---\nid: Recipes\n"), true, "a foreign file gets the id it is renamed under");
    assert.equal(io.files.get("/notes/Meeting.Meeting notes 2024.01.md").text.startsWith("---\nid: Meeting notes 2024.01\n"), true);
    assert.equal(io.files.has("/notes/Zakupy (lista).md"), true, "a file that cannot be a note is left alone");
    assert.equal(store.get("untitled-note").id, "untitled-note");
    // A second start finds nothing left to do.
    const again = await world({ open: false });
    for (const [p, v] of io.files) again.io.files.set(p, v);
    await again.store.open(); await tick();
    assert.deepEqual(names(again.io), names(io));
    assert.equal(again.notified.filter((n) => n.kind === "renamed").length, 0);
    await store.close(); await again.store.close();
  });

  await test("a rename that cannot be done keeps the old name and the note is still saved", async () => {
    // The file that is in the way is not a note of its own (a name with brackets cannot be an id).
    const blocked = await world({ open: false });
    blocked.io.files.set("/notes/n1a2b3c-xy12.md", { text: noteText("n1a2b3c-xy12", "# Zakupy (lista)\ntext"), mtime: 1 });
    blocked.io.files.set("/notes/Zakupy (lista).n1a2b3c-xy12.md", { text: "a file somebody else put there", mtime: 1 });
    await blocked.store.open(); await tick();
    assert.equal(blocked.store.get("n1a2b3c-xy12").id, "n1a2b3c-xy12");
    assert.equal(blocked.store.notePath("n1a2b3c-xy12"), "/notes/n1a2b3c-xy12.md", "never overwrite a file that is already there");
    assert.equal(blocked.io.files.get("/notes/Zakupy (lista).n1a2b3c-xy12.md").text, "a file somebody else put there");
    blocked.store.update("n1a2b3c-xy12", "# Zakupy (lista)\nedited");
    await blocked.store.flush(); await tick();
    assert.equal(blocked.io.files.get("/notes/n1a2b3c-xy12.md").text.includes("edited"), true);
    await blocked.store.close();

    const busy = await world({ open: false, failMove: true });
    busy.io.files.set("/notes/n1a2b3c-xy12.md", { text: noteText("n1a2b3c-xy12", "# Shopping list\ntext"), mtime: 1 });
    await busy.store.open(); await tick();
    assert.deepEqual(names(busy.io), ["n1a2b3c-xy12.md"]);
    busy.store.update("n1a2b3c-xy12", "# Shopping list\nedited");
    await busy.store.flush(); await tick();
    assert.equal(busy.io.files.get("/notes/n1a2b3c-xy12.md").text.includes("edited"), true, "a failed rename costs nothing");
    await busy.store.close();

    const still = await world({ open: false, move: false });
    still.io.files.set("/notes/n1a2b3c-xy12.md", { text: noteText("n1a2b3c-xy12", "# Shopping list\ntext"), mtime: 1 });
    await still.store.open(); await tick();
    assert.deepEqual(names(still.io), ["n1a2b3c-xy12.md"], "a storage that cannot move files keeps the old names");
    await still.store.close();

    const folders = await world({ open: false, move: false, folderMove: true });
    folders.io.files.set("/notes/n1a2b3c-xy12.md", { text: noteText("n1a2b3c-xy12", "# Shopping list\ntext"), mtime: 1 });
    await folders.store.open(); await tick();
    assert.deepEqual(names(folders.io), ["n1a2b3c-xy12.md"], "a move that left the file where it was is a failed rename, not a lost file");
    assert.equal(folders.store.get("n1a2b3c-xy12").body.trim(), "# Shopping list\ntext");
    await folders.store.close();
  });

  await test("a file renamed outside Notes gets one id and keeps it", async () => {
    const { io, store } = await world({ open: false });
    io.files.set("/notes/something.md", { text: noteText("n1a2b3c-xy12", "# Shopping list\ntext"), mtime: 1 });
    io.files.set("/notes/a.b.md", { text: noteText("b", "# Short\ntext"), mtime: 1 });
    await store.open(); await tick();
    assert.deepEqual(plain(store.list().map((n) => n.id)).sort(), ["b", "something"], "the id is the file's name, as before, when the name does not end with the id in the file");
    assert.deepEqual(names(io), ["Shopping list.something.md", "Short.b.md"]);
    assert.ok(io.files.get("/notes/Shopping list.something.md").text.startsWith("---\nid: something\n"), "and the file now carries that id");
    const again = await world({ open: false });
    for (const [p, v] of io.files) again.io.files.set(p, v);
    await again.store.open(); await tick();
    assert.deepEqual(plain(again.store.list().map((n) => n.id)).sort(), ["b", "something"], "the ids do not change from one start to the next");
    assert.deepEqual(names(again.io), names(io));
    await store.close(); await again.store.close();
  });

  await test("a second window follows the file name the first one reports", async () => {
    const first = await world({ open: false, windowId: "win-a" });
    first.io.files.set("/notes/n1a2b3c-xy12.md", { text: noteText("n1a2b3c-xy12", "# Shopping list\ntext"), mtime: 1 });
    await first.store.open(); await tick();
    const second = await world({ open: false, windowId: "win-b" });
    for (const [p, v] of first.io.files) second.io.files.set(p, v);
    await second.store.open(); await tick();
    assert.equal(second.store.notePath("n1a2b3c-xy12"), "/notes/Shopping list.n1a2b3c-xy12.md");
    first.store.update("n1a2b3c-xy12", "# Groceries\ntext");
    await first.store.flush(); await tick();
    const told = first.notified.filter((n) => n.id === "n1a2b3c-xy12").pop();
    second.io.files.set("/notes/Groceries.n1a2b3c-xy12.md", first.io.files.get("/notes/Groceries.n1a2b3c-xy12.md"));
    second.io.files.delete("/notes/Shopping list.n1a2b3c-xy12.md");
    second.store.onRemoteMessage(JSON.stringify({ ...told, origin: "win-a" }));
    await tick(); await tick();
    assert.equal(second.store.notePath("n1a2b3c-xy12"), "/notes/Groceries.n1a2b3c-xy12.md");
    assert.equal(second.store.get("n1a2b3c-xy12").body, "# Groceries\ntext");
    await first.store.close(); await second.store.close();
  });

  await test("refresh finds a file renamed outside Notes, a new file and a deleted one", async () => {
    const { io, store, events } = await world();
    const a = store.create("# Shopping list\ntext");
    await store.flush(); await tick();
    events.length = 0;
    const text = io.files.get(store.notePath(a.id)).text;
    io.files.delete(store.notePath(a.id));
    io.files.set("/notes/Hand renamed." + a.id + ".md", { text, mtime: Date.now() + 5000 });
    io.files.set("/notes/Outside.md", { text: "# Outside\nmade by another program", mtime: Date.now() + 5000 });
    await store.refresh(); await tick();
    assert.equal(store.notePath(a.id), "/notes/Hand renamed." + a.id + ".md");
    assert.equal(store.get("Outside").body, "# Outside\nmade by another program");
    io.files.delete("/notes/Hand renamed." + a.id + ".md");
    await store.refresh(); await tick();
    assert.equal(store.get(a.id), null);
    assert.ok(events.some((e) => e.type === "remove" && e.id === a.id));
    await store.close();
  });

  await test("the system Trash, the 48 h backup and the note path all use the current file name", async () => {
    const { io, store } = await world();
    const a = store.create("# Shopping list\ntext");
    const b = store.create("# Other\n[list](Shopping%20list." + a.id + ".md)");
    await store.flush(); await tick();
    let handed = null;
    const res = await store.trashToSystem(a.id, async (paths) => { handed = paths; for (const p of paths) io.files.delete(p); return { ok: true, paths }; });
    assert.equal(res.ok, true);
    assert.deepEqual(plain(handed).sort(), ["/notes/Shopping list." + a.id + ".md", "/notes/history/" + a.id].sort(), "the note's file under its current name, and its version history");
    assert.equal(store.get(a.id), null);
    await store.deleteForever(b.id); await tick();
    assert.equal(io.files.has("/notes/Other." + b.id + ".md"), false);
    assert.equal(io.files.has("/notes/Other." + b.id + ".md.bak"), false);
    const backups = await store.listBackups();
    assert.deepEqual(plain(backups.map((e) => e.id)), [b.id], "the deleted note is in the 48 h backup under its id");
    await store.close();
  });

  console.log(`${passed} note file name tests passed`);
})().catch((error) => { console.error(error); process.exitCode = 1; });
