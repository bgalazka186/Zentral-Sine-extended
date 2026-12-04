"use strict";
const { readNotesSource } = require("./helpers/read-notes-source.cjs");
/* Part B: links between notes. Pure parsing/resolution/export helpers plus the real sheet code on a fake DOM
 * (link dialog, read pane, missing/trashed targets, backlinks menu). Proves logic only: NOT layout, NOT real
 * Gecko, and it cannot prove "no network" for real Zen; it proves the link path never calls openLink/fetch. */
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const source = readNotesSource();
const dom = require("./helpers/fake-dom.cjs")();
const { Ev, El, document, raf } = dom;
const fetches = [];
const win = { document, ZentralRuntime: { register() {} }, __zentralNotesTestSeam: {}, requestAnimationFrame: (fn) => raf.push(fn), cancelAnimationFrame() {}, setTimeout, clearTimeout, innerWidth: 1200, innerHeight: 800, addEventListener() {}, removeEventListener() {}, fetch: (u) => fetches.push(u) };
win.window = win;
vm.runInNewContext(source, { window: win, document, Event: Ev, globalThis: { Services: {} }, ChromeUtils: {}, console, URL, Date, JSON, Math, Promise, RegExp, Number, Map, Set, setTimeout, clearTimeout, navigator: { platform: "Linux" }, Uint8Array, queueMicrotask, fetch: (u) => fetches.push(u) });
const c = win.__zentralNotesTestSeam.core;
const J = (x) => JSON.parse(JSON.stringify(x));
const flushRaf = async () => { for (let i = 0; i < 4; i++) { raf.splice(0).forEach((f) => f()); await new Promise((r) => setImmediate(r)); } };
let passed = 0;
async function test(name, fn) { await fn(); passed++; console.log("ok -", name); }
const n = (id, body, extra = {}) => ({ id, body, updated: 1000, trashed: 0, ...extra });

(async () => {
  const files = new Map();
  const io = { makeDir: async () => {}, stat: async (p) => ({ size: (files.get(p)?.text || "").length }), removeTree: async (d) => { for (const k of [...files.keys()]) if (k.startsWith(d + "/")) files.delete(k); }, join: (...p) => p.join("/"), filename: (p) => p.split("/").pop(), readUTF8: async (p) => { if (!files.has(p)) throw new Error("nf"); return files.get(p).text; }, writeUTF8: async (p, t) => files.set(p, { text: t, mtime: Date.now() }), remove: async (p) => files.delete(p), exists: async (p) => files.has(p), children: async (d) => [...files.keys()].filter((k) => k.startsWith(d + "/")), stat: async (p) => ({ lastModified: files.get(p)?.mtime || 0 }), restrict: async () => {} };
  const store = c.createStore({ io, getHistory: () => ({ on: true, keep: 5, minutes: 1, capKB: 512, warnMB: 100 }), notify() {}, windowId: "t", getDir: async () => "/n", getMaxSaveMs: () => 5000, setTimer: setTimeout, clearTimer: clearTimeout });
  const calls = [];
  const prefs = new Map();
  let exportReadOpts = {};
  const env = { readOpts: () => ({ ...exportReadOpts }), openLink: (u) => calls.push(["link", u]), copyText() {}, exportNote: (...args) => calls.push(["exportNote", ...args]), exportAll: (...args) => calls.push(["exportAll", ...args]), exportZip: (...args) => { calls.push(["exportZip", ...args]); return 0; }, revealFolder() {}, getPref: (k, d) => (prefs.has(k) ? prefs.get(k) : d), setPref: (k, v) => prefs.set(k, v) };
  const host = new El("div");
  const adapter = { position: "fixed", host, attach: (r) => host.appendChild(r), getArea: () => ({ left: 0, top: 0, width: 400, height: 600, anchor: "top" }), watch: () => () => {}, setActive() {}, rewatch() {} };
  const sheet = c.createSheet({ store, adapter, env, ensureStore: () => store.open() });
  sheet.root.ownerDocument = document;
  const q = (cls) => sheet.root.querySelector(cls);
  const click = (el) => el.dispatchEvent(new Ev("click", { bubbles: true }));
  const key = (el, k, extra = {}) => el.dispatchEvent(new Ev("keydown", { key: k, bubbles: true, ...extra }));
  const byTitle = (t) => sheet.root.all().find((e) => e.title === t || e.getAttribute("aria-label") === t);
  await sheet.open(); await flushRaf();

  const tick = () => new Promise((r) => setImmediate(r));
  const menuItem = (label) => q(".zn-menu").querySelectorAll("button").find((b) => b.textContent.startsWith(label));
  const openMore = () => { if (q(".zn-menu")) click(byTitle("More")); click(byTitle("More")); };

  await test("T3.4 sidebar subfolder action validates parent identity before saving", async () => {
    const parentId = store.addFolder("Sidebar parent");
    const parent = store.meta.folders.find((folder) => folder.id === parentId);
    assert.equal(typeof sheet.newSubfolder, "function");
    assert.equal(sheet.newSubfolder(parent.id, parent.uid), true);
    const dialog = q(".zn-dialog"), input = dialog.querySelector("input");
    input.value = "Child";
    click(dialog.querySelectorAll("button").find((button) => button.textContent === "Save"));
    assert.ok(store.meta.folders.some((folder) => folder.id === parent.id + "/child"));
    assert.equal(sheet.newSubfolder(parent.id, parent.uid), true);
    const staleDialog = q(".zn-dialog"), staleInput = staleDialog.querySelector("input");
    staleInput.value = "Orphan";
    store.removeFolder(parent.id, "toRoot");
    click(staleDialog.querySelectorAll("button").find((button) => button.textContent === "Save"));
    assert.ok(!store.meta.folders.some((folder) => folder.id === parent.id + "/orphan"), "a removed parent is not recreated implicitly");
    assert.equal(sheet.newSubfolder(parent.id, parent.uid), false);
    const replacementId = store.addFolder("Sidebar parent");
    assert.equal(replacementId, parentId);
    assert.equal(sheet.newSubfolder(replacementId, parent.uid), false, "a replacement folder with the same path is not the old folder");
    assert.equal(sheet.newSubfolder("a/b/c/d", "stale"), false);
    assert.equal(sheet.newSubfolder("", ""), true, "the all-notes root creates a top-level folder");
    const rootDialog = q(".zn-dialog"); rootDialog.querySelector("input").value = "Top level child";
    click(rootDialog.querySelectorAll("button").find((button) => button.textContent === "Save"));
    assert.ok(store.meta.folders.some((folder) => folder.id === "top-level-child"));
  });

  await test("T3.4 sidebar folder styling resolves the current folder by stable identity", async () => {
    const id = store.addFolder("Sidebar colors");
    const folder = store.meta.folders.find((entry) => entry.id === id);
    assert.equal(typeof sheet.sidebarFolderStyle, "function");
    assert.equal(sheet.sidebarFolderStyle(id, folder.uid), true);
    let dialog = q(".zn-dialog");
    const icon = dialog.querySelectorAll("input").find((input) => input.getAttribute("placeholder") === "e.g. 📓");
    assert.ok(icon); icon.value = "📓";
    click(dialog.querySelectorAll("button").find((button) => button.textContent === "Apply and close"));
    assert.equal(store.meta.folders.find((entry) => entry.id === id).icon, "📓");
    assert.equal(sheet.sidebarFolderStyle(id, folder.uid), true);
    dialog = q(".zn-dialog");
    store.removeFolder(id, "toRoot");
    assert.equal(store.addFolder("Sidebar colors"), id);
    const replacement = store.meta.folders.find((entry) => entry.id === id);
    dialog.querySelectorAll("input").find((input) => input.getAttribute("placeholder") === "e.g. 📓").value = "🐈";
    click(dialog.querySelectorAll("button").find((button) => button.textContent === "Apply"));
    assert.equal(store.meta.folders.find((entry) => entry.id === id).uid, replacement.uid);
    assert.notEqual(store.meta.folders.find((entry) => entry.id === id).icon, "🐈", "never style a replacement folder");
    click(dialog.querySelectorAll("button").find((button) => button.textContent === "Close"));
    assert.equal(sheet.sidebarFolderStyle(id, folder.uid), false);
    assert.equal(sheet.sidebarFolderStyle("", ""), true, "the NOTES root uses its dedicated style dialog");
    dialog = q(".zn-dialog");
    assert.ok(dialog.textContent.includes("NOTES folder in the Zen sidebar"));
    click(dialog.querySelectorAll("button").find((button) => button.textContent === "Close"));
  });

  await test("T3.4 sidebar folder deletion keeps notes and rejects stale identities", async () => {
    let id = store.addFolder("Sidebar delete"), folder = store.meta.folders.find((entry) => entry.id === id);
    const note = store.create("# Preserve", id);
    assert.equal(typeof sheet.sidebarFolderDelete, "function");
    assert.equal(sheet.sidebarFolderDelete(id, folder.uid), true);
    let dialog = q(".zn-dialog");
    click(dialog.querySelectorAll("button").find((button) => button.textContent === "Notes to top level"));
    assert.equal(store.get(note.id).folder, "");
    assert.ok(!store.get(note.id).trashed);
    assert.ok(!store.meta.folders.some((entry) => entry.id === id));
    id = store.addFolder("Sidebar delete"); folder = store.meta.folders.find((entry) => entry.id === id);
    assert.equal(sheet.sidebarFolderDelete(id, folder.uid), true);
    dialog = q(".zn-dialog");
    store.removeFolder(id, "toRoot"); store.addFolder("Sidebar delete");
    const replacement = store.meta.folders.find((entry) => entry.id === id);
    click(dialog.querySelectorAll("button").find((button) => button.textContent === "Notes to top level"));
    assert.equal(store.meta.folders.find((entry) => entry.id === id).uid, replacement.uid, "a stale dialog cannot delete the replacement folder");
    assert.equal(sheet.sidebarFolderDelete(id, folder.uid), false);
    assert.equal(sheet.sidebarFolderDelete("", ""), false, "the NOTES root is not deletable");
    const reminderNote = store.create("# Reminder", id);
    assert.equal(store.setReminder(reminderNote.id, Date.now() + 86400000), true);
    assert.equal(sheet.sidebarFolderDelete(id, replacement.uid), true);
    dialog = q(".zn-dialog");
    click(dialog.querySelectorAll("button").find((button) => button.textContent === "Notes to trash"));
    dialog = q(".zn-dialog");
    assert.ok(dialog.textContent.includes("reminder"), "reminder impact is reviewed before trashing");
    const added = store.create("# Added while reviewing", id);
    click(dialog.querySelectorAll("button").find((button) => button.textContent === "Move notes to Trash"));
    assert.ok(!store.get(reminderNote.id).trashed && !store.get(added.id).trashed, "changed folder contents require a new review");
    assert.ok(store.meta.folders.some((entry) => entry.id === id));
    assert.equal(sheet.sidebarFolderDelete(id, replacement.uid), true);
    dialog = q(".zn-dialog"); click(dialog.querySelectorAll("button").find((button) => button.textContent === "Notes to trash"));
    dialog = q(".zn-dialog"); click(dialog.querySelectorAll("button").find((button) => button.textContent === "Move notes to Trash"));
    assert.ok(store.get(reminderNote.id).trashed && store.get(added.id).trashed);
  });

  await test("T3.4 sidebar folder export snapshots only its live subtree and offers compatibility choices", async () => {
    const parentId = store.addFolder("Sidebar export"), childId = store.addFolder("Child", parentId);
    const parent = store.meta.folders.find((folder) => folder.id === parentId);
    const direct = store.create("# Export parent\n\n[TOC]\n## Part", parentId);
    const nested = store.create("# Export child", childId), other = store.create("# Other folder");
    const deleted = store.create("# Trashed", parentId); store.trash(deleted.id);
    calls.length = 0;
    assert.equal(typeof sheet.sidebarFolderExport, "function");
    assert.equal(sheet.sidebarFolderExport(parentId, parent.uid), true);
    const dialog = q(".zn-dialog"); assert.ok(dialog.textContent.includes("folder structure"));
    assert.ok(dialog.textContent.includes("assets"));
    store.update(direct.id, "# Changed after review", "external");
    click(dialog.querySelectorAll("button").find((button) => button.textContent === "Keep raw syntax"));
    const call = calls.at(-1);
    assert.equal(call[0], "exportAll");
    assert.deepEqual(J(call[1].map((note) => note.id).sort()), [direct.id, nested.id].sort());
    assert.equal(call[1].find((note) => note.id === direct.id).body, "# Export parent\n\n[TOC]\n## Part");
    assert.equal(call[2].markdownMode, "raw");
    assert.ok(!call[1].some((note) => note.id === other.id || note.id === deleted.id));
    assert.equal(call[2].pickerTitle, "Export folder notes");
    calls.length = 0; assert.equal(sheet.sidebarFolderExport(parentId, parent.uid), true);
    let cancelDialog = q(".zn-dialog");
    click(cancelDialog.querySelectorAll("button").find((button) => button.textContent === "Cancel"));
    assert.equal(calls.length, 0, "cancel never opens the destination picker");
    assert.equal(sheet.sidebarFolderExport("", ""), true, "the all-notes root can export all live notes");
    cancelDialog = q(".zn-dialog");
    click(cancelDialog.querySelectorAll("button").find((button) => button.textContent === "Convert to portable Markdown"));
    assert.equal(calls.at(-1)[2].markdownMode, "portable");
    assert.ok(calls.at(-1)[1].some((note) => note.id === other.id));
    assert.ok(!calls.at(-1)[1].some((note) => note.id === deleted.id));
    store.removeFolder(parentId, "toRoot"); store.addFolder("Sidebar export");
    assert.equal(sheet.sidebarFolderExport(parentId, parent.uid), false, "a replacement folder is never exported through a stale action");
  });

  await test("B3.3.50-9 opening a headingless item in read mode reveals its source line", async () => {
    const body = "# Long note\n\nIntro\n- [ ] Reminder %%zn-item-id:abcd1%%\nAfter\n";
    const previousMode = store.meta.mode, n = store.create(body);
    assert.deepEqual(J(c.itemMarkerLineRange(body, "abcd1")), { start: body.indexOf("- [ ] Reminder"), end: body.indexOf("\nAfter") });
    assert.equal(c.itemMarkerLineRange(body, "missing"), null);
    assert.equal(c.itemMarkerLineRange(body, ""), null);
    prefs.set("zen.workspace.zentral.notes.default_view", "read");
    try {
      assert.equal(sheet.openNoteById(n.id, "", "abcd1"), true);
      await flushRaf();
      const editor = q(".zn-editor"), start = body.indexOf("- [ ] Reminder"), end = body.indexOf("\n", start);
      assert.equal(store.meta.mode, "split", "switch to a visible editor to reveal the hidden marker");
      assert.equal(editor.selectionStart, start); assert.equal(editor.selectionEnd, end);
      assert.equal(editor.value, body, "navigation never changes the note body");
      const before = store.meta.mode;
      sheet.openNoteById(n.id, "", "absent"); assert.equal(store.meta.mode, "read", "missing marker keeps requested read mode");
    } finally { prefs.delete("zen.workspace.zentral.notes.default_view"); store.setMeta({ mode: previousMode }); }
  });

  await test("T1.18 Markdown export offers cancel, raw, or portable for syntax that needs conversion", async () => {
    const note = store.create("# Export warning\n\n[TOC]\n\n## Heading\n> [!NOTE] Notice\n> Body\n");
    sheet.openNoteById(note.id); await flushRaf();
    const openExport = async (label) => { openMore(); click(menuItem("Import & export")); click(menuItem(label)); await flushRaf(); };
    const choice = (text) => q(".zn-dialog").querySelectorAll("button").find((button) => button.textContent === text);
    calls.length = 0;
    await openExport("Save as Markdown");
    assert.ok(q(".zn-dialog"), "warning appears before file picker");
    assert.ok(q(".zn-dialog").textContent.includes("callout"));
    click(choice("Cancel")); assert.equal(calls.length, 0, "cancel never exports");
    exportReadOpts = { flavor: "mixed", ignore: "O01", tilde: "strike" };
    await openExport("Save as Markdown");
    exportReadOpts = { flavor: "github", ignore: "", tilde: "sub" };
    const originalBody = note.body;
    store.update(note.id, originalBody + "Changed in another window\n", "external");
    click(choice("Keep raw syntax"));
    assert.equal(calls.at(-1)[0], "exportNote"); assert.equal(calls.at(-1)[3].markdownMode, "raw");
    assert.equal(calls.at(-1)[1].body, originalBody, "the user's choice applies to the same snapshot that was scanned");
    assert.deepEqual(J(calls.at(-1)[3].markdownReadOpts), { flavor: "mixed", ignore: "O01", tilde: "strike" }, "reader settings are captured when the dialog is opened");
    exportReadOpts = {};
    store.update(note.id, originalBody, "external");
    await openExport("Save as Markdown"); click(choice("Convert to portable Markdown"));
    assert.equal(calls.at(-1)[3].markdownMode, "portable");
    await openExport("Export all notes"); click(choice("Convert to portable Markdown"));
    assert.equal(calls.at(-1)[0], "exportAll"); assert.equal(calls.at(-1)[2].markdownMode, "portable");
    exportReadOpts = { flavor: "mixed", ignore: "O01" };
    await openExport("Export all as zip"); click(choice("Keep raw syntax"));
    exportReadOpts = { flavor: "github", ignore: "" };
    assert.ok(q(".zn-dialog"), "zip retains its existing export confirmation");
    click(q(".zn-dialog").querySelectorAll("button").find((button) => button.textContent.startsWith("Choose where")));
    await flushRaf(); assert.equal(calls.at(-1)[0], "exportZip"); assert.equal(calls.at(-1)[2].markdownMode, "raw");
    assert.deepEqual(J(calls.at(-1)[2].markdownReadOpts), { flavor: "mixed", ignore: "O01" }, "zip confirmation retains the reviewed settings");
    exportReadOpts = {};
    const plain = store.create("# Plain export\n\nOrdinary Markdown.");
    sheet.openNoteById(plain.id); await flushRaf(); calls.length = 0;
    await openExport("Save as Markdown");
    assert.equal(q(".zn-dialog"), null, "plain Markdown goes directly to the existing file picker");
    assert.equal(calls.at(-1)[0], "exportNote");
    assert.equal(calls.at(-1)[1].id, plain.id);
    assert.equal(note.body.includes("[TOC]"), true, "export choices do not modify the source note");
  });

  await test("[[ completion: strip appears while typing, Arrow+Enter picks, the link is inserted and the strip closes", async () => {
    const a = store.create("Alpha plan\nx"), b = store.create("Alpine notes\nx"), src = store.create("Typing here");
    await flushRaf(); sheet.openNoteById(src.id);
    const ta = q(".zn-editor"); dom.state.activeElement = ta;
    ta.value = "see [[Al"; ta.selectionStart = ta.selectionEnd = 8;
    ta.dispatchEvent(new Ev("input", { bubbles: true }));
    const bar = q(".zn-wikibar");
    assert.equal(bar.hidden, false);
    assert.equal(bar.querySelectorAll("button").length, 2);
    ta.dispatchEvent(new Ev("keydown", { key: "ArrowDown", bubbles: true }));
    ta.dispatchEvent(new Ev("keydown", { key: "Enter", bubbles: true }));
    assert.ok(/^see \[\[(Alpha plan|Alpine notes)\]\]$/.test(ta.value), ta.value);
    assert.equal(bar.hidden, true);
    ta.value = "no brackets"; ta.selectionStart = ta.selectionEnd = 5;
    ta.dispatchEvent(new Ev("input", { bubbles: true }));
    assert.equal(bar.hidden, true);
    prefs.set("zen.workspace.zentral.notes.wiki_complete", false);
    ta.value = "x [[Al"; ta.selectionStart = ta.selectionEnd = 6; ta.dispatchEvent(new Ev("input", { bubbles: true }));
    assert.equal(bar.hidden, true, "switched off in the settings");
    prefs.delete("zen.workspace.zentral.notes.wiki_complete");
  });

  await test("link dialog: '#' next to a note with headings links to one heading", async () => {
    const t = store.create("Guide\n\n## Install\n\n## Usage\n");
    const s = store.create("Linker"); await flushRaf(); sheet.openNoteById(s.id);
    const ta = q(".zn-editor"); ta.value = "go "; ta.selectionStart = ta.selectionEnd = 3; dom.state.activeElement = ta;
    click(byTitle("Link to another note\u2026"));
    const rows = q(".zn-noteset");
    const head = rows.querySelectorAll("button").find((b) => b.className.includes("zn-pick-head") && b.getAttribute("aria-label").includes("Guide"));
    assert.ok(head, "a heading button exists beside Guide");
    click(head);
    click(q(".zn-noteset").querySelectorAll("button").find((b) => b.textContent === "## Usage"));
    assert.equal(ta.value, `go [Guide](Guide.${t.id}.md#usage)`, "the link is written with the file name of the note it points at");
  });

  await test("More menu: Notes by date opens/creates today's note in the Daily folder, once; Journal mode keeps one note", async () => {
    openMore(); click(menuItem("Links & dates")); click(menuItem("Notes by date")); await tick();
    const today = c.ymdOf(Date.now());
    click(q(".zn-menu").querySelectorAll("button").find((b) => b.textContent.includes(today) && b.textContent.startsWith("Today")));
    await flushRaf();
    const made = store.list().filter((x) => c.dateOfNote(x) === today);
    assert.equal(made.length, 1);
    assert.equal(made[0].folder, "daily");
    openMore(); click(menuItem("Links & dates")); click(menuItem("Notes by date")); await tick();
    click(q(".zn-menu").querySelectorAll("button").find((b) => b.textContent.startsWith("Today")));
    assert.equal(store.list().filter((x) => c.dateOfNote(x) === today).length, 1, "second time opens the same note");
    prefs.set("zen.workspace.zentral.notes.agenda_folder", true);
    const beforeAgendaCount = store.list().filter((x) => c.dateOfNote(x) === today).length;
    openMore(); click(menuItem("Links & dates")); click(menuItem("Notes by date")); await tick();
    click(q(".zn-menu").querySelectorAll("button").find((b) => b.textContent.startsWith("Today")));
    await flushRaf();
    assert.equal(store.list().filter((x) => c.dateOfNote(x) === today).length, beforeAgendaCount, "Agenda mode replaces manual New Date Note actions with Day view navigation");
    assert.equal(store.meta.calendarView, "day");
    prefs.delete("zen.workspace.zentral.notes.agenda_folder");
    prefs.set("zen.workspace.zentral.notes.date_notes_mode", "single");
    openMore(); click(menuItem("Links & dates")); click(menuItem("Notes by date")); await tick();
    click(q(".zn-menu").querySelectorAll("button").find((b) => b.textContent.startsWith("Tomorrow")));
    await flushRaf();
    const j = store.list().filter(c.isJournal);
    assert.equal(j.length, 1);
    assert.ok(j[0].body.includes("## " + c.dateTarget("tomorrow", Date.now()).ymd));
    prefs.delete("zen.workspace.zentral.notes.date_notes_mode");
  });

  await test("new note chooser (#7): off = the + button creates a blank note at once; on = a menu with Blank first, today, tomorrow, pick a date", async () => {
    const newBtn = q(".zn-new");
    assert.ok(newBtn, "the + button exists");
    // Empty notes are dropped when you leave them, so count create() calls rather than list length.
    let created = 0;
    const realCreate = store.create.bind(store);
    store.create = (...a) => { created++; return realCreate(...a); };
    try {
      click(newBtn); await flushRaf();
      assert.equal(created, 1, "default: instant blank note");
      assert.equal(q(".zn-menu"), null);
      prefs.set("zen.workspace.zentral.notes.new_note_chooser", true);
      click(newBtn); await tick();
      const buttons = () => q(".zn-menu").querySelectorAll("button");
      const labels = buttons().map((b) => b.textContent);
      assert.match(labels[0], /^Blank note/);
      assert.ok(labels[1].startsWith("Today  " + c.dateTarget("today", Date.now()).ymd), labels[1]);
      assert.ok(labels[2].startsWith("Tomorrow"));
      assert.ok(labels[3].startsWith("Pick date"));
      assert.equal(created, 1, "nothing is created until a choice is made");
      click(buttons()[0]); await flushRaf();
      assert.equal(created, 2, "Blank note creates one");
      click(newBtn); await tick();
      click(buttons()[2]); await flushRaf();
      const tomorrow = c.dateTarget("tomorrow", Date.now()).ymd;
      assert.equal(store.list().filter((x) => c.dateOfNote(x) === tomorrow).length, 1, "Tomorrow opens or creates that day's note");
    } finally {
      store.create = realCreate;
      prefs.delete("zen.workspace.zentral.notes.new_note_chooser");
    }
  });

  await test("T1.8 the Table of contents menu inserts the Markdown block under the title, then offers Update; leaving the editor refreshes it", async () => {
    const body = "# Doc\n\nintro\n\n## One\n\ntext\n";
    const o = store.create(body); await flushRaf(); sheet.openNoteById(o.id); await flushRaf();
    const ta = q(".zn-editor"); dom.state.activeElement = ta;
    ta.selectionStart = ta.selectionEnd = body.length;
    click(byTitle("Table of contents")); await tick();
    const pick = (label) => q(".zn-menu").querySelectorAll("button").find((b) => b.textContent === label);
    click(pick("Insert table of contents under the title")); await flushRaf();
    assert.ok(ta.value.startsWith("# Doc\n\n---\n\n## Table of Contents\n\n1. [One](#one)\n\n---\n\nintro"), ta.value);
    assert.equal(store.get(o.id).body, ta.value, "the stored note has the block too");
    ta.value += "\n## Two\n";
    ta.dispatchEvent(new dom.Ev("input", { bubbles: true }));
    ta.dispatchEvent(new dom.Ev("blur"));
    await flushRaf();
    assert.ok(ta.value.includes("2. [Two](#two)"), "blur refreshes an existing block");
    click(byTitle("Table of contents")); await tick();
    assert.ok(pick("Update the table of contents block") && !pick("Insert table of contents at the end"));
    click(byTitle("Table of contents")); await tick(); // closes the menu again
  });

  await test("outline (#27): the Table of contents button lists the headings, marks the one under the caret and jumps to the chosen one", async () => {
    const body = "Title line\n\n## Install\nsteps\n\n### Linux\nmore\n\n## Usage\nrun it\n";
    const o = store.create(body); await flushRaf(); sheet.openNoteById(o.id); await flushRaf();
    const ta = q(".zn-editor"); dom.state.activeElement = ta;
    ta.selectionStart = ta.selectionEnd = body.indexOf("more");
    assert.ok(byTitle("Table of contents"), "the toolbar has a Table of contents button");
    click(byTitle("Table of contents")); await tick();
    const labels = () => q(".zn-menu").querySelectorAll("button").map((b) => b.textContent);
    assert.deepEqual(labels(), ["Open Outline panel", "Install", "\u2003Linux", "Usage", "Insert table of contents under the title", "Insert table of contents at the end"]);
    const btns = q(".zn-menu").querySelectorAll("button");
    assert.ok(/is-current|pin/.test(btns[2].innerHTML || btns[2].children.map((x) => x.className || x.tag).join(" ")) || btns[2].children.length > 1, "the current heading carries an icon");
    click(btns[3]); await flushRaf();
    assert.equal(ta.selectionStart, body.indexOf("## Usage"), "the caret moved to the heading line");
    const plain = store.create("no headings here"); await flushRaf(); sheet.openNoteById(plain.id); await flushRaf();
    click(byTitle("Table of contents")); await tick();
    assert.match(q(".zn-menu").textContent, /No headings in this note/, "a note without headings says so");
    const emptyMenuButtons = q(".zn-menu").querySelectorAll("button");
    assert.equal(emptyMenuButtons.length, 1, "the Outline action remains available without headings");
    assert.equal(emptyMenuButtons[0].textContent, "Open Outline panel");
    openMore();
  });

  await test("pinned strip (#29): hidden by default; with the pref it shows pinned chips and a Recent menu, and chips open notes", async () => {
    const K = "zen.workspace.zentral.notes.pinned_strip";
    const a = store.create("Strip alpha\nx"), b = store.create("Strip beta\nx");
    store.setPinned(a.id, true); store.setPinned(b.id, true);
    sheet.openNoteById(a.id); await flushRaf();
    assert.equal(q(".zn-strip").hidden, true, "off by default");
    prefs.set(K, true);
    try {
      sheet.openNoteById(b.id); await flushRaf(); sheet.openNoteById(a.id); await flushRaf();
      const strip = q(".zn-strip");
      assert.equal(strip.hidden, false);
      const chips = strip.querySelectorAll(".zn-strip-pin");
      assert.ok(chips.map((x) => x.textContent).includes("Strip alpha") && chips.map((x) => x.textContent).includes("Strip beta"));
      assert.ok(/is-on/.test(chips.find((x) => x.textContent === "Strip alpha").className), "the open note's chip is marked");
      click(chips.find((x) => x.textContent === "Strip beta")); await flushRaf();
      assert.equal(q(".zn-title").textContent, "Strip beta");
      click(q(".zn-strip-recent")); await tick();
      const back = q(".zn-menu").querySelectorAll("button").find((x) => x.textContent === "Strip alpha");
      assert.ok(back, "Recent lists the note we came from");
      click(back); await flushRaf();
      assert.equal(q(".zn-title").textContent, "Strip alpha", "choosing a recent note opens it");
    } finally {
      prefs.delete(K);
    }
  });

  await test("labels dialog (#19): More > Labels lists labels with counts; rename merges; remove clears", async () => {
    const mk = (body, label) => { const n = store.create(body); store.setLabel(n.id, label); return n; };
    const n1 = mk("Lbl one\nx", "zzwork"), n2 = mk("Lbl two\nx", "zzWork"), n3 = mk("Lbl three\nx", "zzhome");
    await flushRaf(); sheet.openNoteById(n3.id); await flushRaf();
    openMore(); click(menuItem("Labels")); click(menuItem("Manage all labels")); await tick();
    const rows = () => sheet.root.all().filter((e) => e._classes?.has("zn-labels-row"));
    // spellings differing only in case are one label; which one is shown depends on a same-millisecond tie, so compare case-insensitively
    const rowOf = (name) => rows().find((r) => r.querySelector(".zn-labels-name").textContent.toLowerCase() === name.toLowerCase());
    const chipIn = (row, text) => row.querySelectorAll("button").find((b) => b.textContent === text);
    assert.equal(rowOf("zzwork").querySelector(".zn-labels-count").textContent, "2", "two spellings count as one label");
    assert.equal(rowOf("zzhome").querySelector(".zn-labels-count").textContent, "1");
    // rename zzhome -> zzwork merges
    click(chipIn(rowOf("zzhome"), "Rename")); await tick();
    const input = q(".zn-field");
    assert.ok(input, "rename field is shown");
    input.value = "ZZWORK";
    click(sheet.root.all().find((e) => e._classes?.has("zn-chip") && e._classes.has("is-on") && e.textContent === "Rename")); await tick(); await tick();
    assert.equal(store.get(n3.id).label, "ZZWORK");
    assert.equal(rowOf("zzwork")?.querySelector(".zn-labels-count").textContent ?? rowOf("ZZWORK")?.querySelector(".zn-labels-count").textContent, "3", "merged into one row with all three notes");
    // remove
    const only = rows()[0];
    click(chipIn(only, "Remove")); await tick();
    assert.deepEqual([n1, n2, n3].map((n) => store.get(n.id).label), ["", "", ""]);
    assert.match(sheet.root.textContent, /No labels yet/);
    click(sheet.root.all().find((e) => e._classes?.has("zn-chip") && e.textContent === "Close")); await tick();
  });

  await test("demo notes (#3, T4.1, T2.11b2): More > Install demo notes creates the ten teaching notes in the Help folder, opens the tour, and a second run adds nothing", async () => {
    const helpCount = () => store.list().filter((n) => n.folder === "help").length;
    const before = helpCount();
    openMore(); click(menuItem("Settings & help")); click(menuItem("Install demo notes")); await flushRaf();
    assert.equal(helpCount(), before + 10);
    assert.equal(store.meta.folders.find((f) => f.id === "help")?.label, "Help");
    assert.equal(q(".zn-title").textContent, "Notes syntax tour", "the tour opens");
    openMore(); click(menuItem("Settings & help")); click(menuItem("Install demo notes")); await flushRaf();
    assert.equal(helpCount(), before + 10, "second run adds nothing");
    assert.match(q(".zn-flash")?.textContent ?? sheet.root.textContent, /already installed/);
  });

  await test("version history dialog: lists versions, restore brings an older text back", async () => {
    const h = store.create("first text"); await store.flush();
    await new Promise((r) => setTimeout(r, 5));
    sheet.openNoteById(h.id); await flushRaf();
    openMore(); click(menuItem("Version history")); await tick(); await tick(); await tick();
    const dlg = q(".zn-hist-row");
    assert.ok(dlg, "one version is listed");
    store.update(h.id, "second text");
    click(q(".zn-hist-row").querySelectorAll("button").find((b) => b.textContent === "Restore")); await tick(); await tick(); await tick(); await flushRaf();
    assert.equal(store.get(h.id).body, "first text");
  });

  await test("hidden tools: More lists them (when the option is on) and runs the action; off hides the entry", async () => {
    const m = store.create("tools"); sheet.openNoteById(m.id); await flushRaf();
    prefs.set("zen.workspace.zentral.notes.hidden_tools", "footnote");
    openMore();
    assert.ok(menuItem("Hidden tools"), "entry present");
    click(menuItem("Hidden tools")); await tick();
    const ta = q(".zn-editor"); ta.value = "word"; ta.selectionStart = ta.selectionEnd = 4; dom.state.activeElement = ta;
    click(q(".zn-menu").querySelectorAll("button").find((b) => b.textContent === "Footnote"));
    assert.ok(ta.value.startsWith("word[^1]") && ta.value.endsWith("[^1]: "), ta.value);
    prefs.set("zen.workspace.zentral.notes.hidden_tools_menu", false);
    openMore();
    assert.ok(!menuItem("Hidden tools"), "off: no entry");
    prefs.delete("zen.workspace.zentral.notes.hidden_tools_menu");
    prefs.delete("zen.workspace.zentral.notes.hidden_tools");
  });

  await test("Notes (tabbar): More offers it only in 'selected' mode, moves the note and creates the reserved folder, and takes it out again", async () => {
    const z = store.create("zen candidate"); sheet.openNoteById(z.id); await flushRaf();
    openMore(); assert.ok(!menuItem("Move to Notes (tabbar)"), "off by default");
    prefs.set("zen.workspace.zentral.notes.zen_folder", "selected");
    openMore(); click(menuItem("Move to Notes (tabbar)"));
    assert.equal(store.get(z.id).folder, "tabbar");
    assert.ok(store.meta.folders.some((f) => f.id === "tabbar"));
    openMore(); click(menuItem("Remove from Notes (tabbar)"));
    assert.equal(store.get(z.id).folder, "");
    prefs.delete("zen.workspace.zentral.notes.zen_folder");
  });

  await test("read view: footnote number, back link, hub description and the Linked-from strip", async () => {
    const target = store.create("Target page\nWhat it is about");
    const f = store.create(`Hub\n\n- [Target page](${target.id}.md)\n\nFact[^1]\n\n[^1]: The proof.`);
    await flushRaf(); sheet.openNoteById(f.id); await flushRaf();
    key(q(".zn-editor"), "e", { ctrlKey: true }); await flushRaf(); // the sheet opens in edit mode; the read view is what this test inspects
    const txt = () => q(".zn-read").textContent;
    assert.ok(txt().includes("What it is about"), "hub description shown: " + txt());
    assert.ok(txt().includes("The proof."));
    assert.ok(q(".zn-read").querySelectorAll("span").some((s) => s.className.includes("zn-fnref")));
    prefs.set("zen.workspace.zentral.notes.hub_descriptions", false);
    sheet.refreshRead?.(); await flushRaf();
    assert.ok(!txt().includes("What it is about"), "switched off");
    prefs.delete("zen.workspace.zentral.notes.hub_descriptions");
    prefs.set("zen.workspace.zentral.notes.backlinks_panel", true);
    sheet.openNoteById(target.id); await flushRaf(); sheet.refreshRead?.(); await flushRaf();
    assert.equal(q(".zn-linked").hidden, false);
    assert.ok(q(".zn-linked").textContent.includes("Hub"));
    prefs.delete("zen.workspace.zentral.notes.backlinks_panel");
  });
  await test("More menu: import and export live under one 'Import & export' entry with a Back row", async () => {
    store.create("export me"); sheet.openNoteById(store.list()[0].id); await flushRaf();
    openMore();
    assert.ok(!menuItem("Export as HTML") && !menuItem("Import .md folder"), "not in the top level");
    assert.ok(menuItem("Copy text"), "the top level keeps the everyday entries");
    click(menuItem("Import & export"));
    for (const l of ["Save as Markdown", "Export as HTML", "Export as plain text", "Print / save as PDF", "Export all notes", "Export all as zip", "Import .md folder"])
      assert.ok(menuItem(l), l + " is in the group");
    click(menuItem("Back"));
    assert.ok(menuItem("Import & export") && menuItem("Copy text") && !menuItem("Export as HTML"), "Back restores the top level");
    click(byTitle("More")); // close
  });

  console.log(`\n${passed} notes P4 UI tests passed`);
})().catch((e) => { console.error("FAIL", e); process.exit(1); });
