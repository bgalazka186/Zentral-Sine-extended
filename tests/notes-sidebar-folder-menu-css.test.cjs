"use strict";
const { readNotesSource } = require("./helpers/read-notes-source.cjs");
const assert = require("node:assert/strict"), fs = require("node:fs");
const css = fs.readFileSync(require.resolve("../additional/notes/ZentralNotes.css"), "utf8");
const source = readNotesSource();
const rule = /:root\[zentral-notes-folder-ctx="true"\]\s+#zenFolderActions\s*>\s*:is\(([\s\S]*?)\)\s*\{\s*display:\s*none\s*!important;?\s*\}/.exec(css);
assert.ok(rule, "native folder actions are hidden only while a Notes folder popup is open");
for (const id of ["context_zenFolderRename", "context_zenFolderUnpack", "context_zenFolderUnloadAll", "context_zenFolderNewSubfolder", "context_zenFolderDelete", "context_zenFolderToSpace", "context_zenFolderChangeIcon", "context_zenShareFolder", "context_zenChangeFolderSpace"]) assert.ok(rule[1].includes("#" + id), `hide incompatible native action ${id}`);
assert.ok(!rule[1].includes("zentral-notes-folder-own"));
assert.ok(!rule[1].includes("bgalazka-fc"), "other extensions' menu items are not globally hidden");
assert.match(css, /#context_zenFolderChangeIcon, #context_zenFolderNewSubfolder, #context_zenShareFolder\s*\) \+ menuseparator \{ display: none !important; \}/, "only separators belonging to known native items are hidden");
assert.match(source, /setAttribute\("zentral-notes-folder-ctx", "true"\)/);
assert.match(source, /ev\.target\?\.id === "zenFolderActions"[^\n]*removeAttribute\("zentral-notes-folder-ctx"\)/);
assert.match(source, /document\.documentElement\.removeAttribute\("zentral-notes-folder-ctx"\)/);
const agendaRule = /:root\[zentral-agenda-folder-ctx="true"\]\s+#zenFolderActions\s*>\s*:is\(([\s\S]*?)\)\s*\{\s*display:\s*none\s*!important;?\s*\}/.exec(css);
assert.ok(agendaRule, "Agenda folder projection uses the same scoped native-action protection");
for (const id of ["context_zenFolderRename", "context_zenFolderDelete", "context_zenFolderNewSubfolder"]) assert.ok(agendaRule[1].includes("#" + id));
assert.match(source, /window\[act\]\("popupshowing", onAgendaFolderMenuShowing, true\)/);
assert.match(source, /window\[act\]\("popuphidden", onAgendaFolderMenuHidden, true\)/);
assert.match(source, /onCleanup\(\(\) => bindAgenda\(false\)\)/, "Agenda menu listeners are removed on teardown");
const enTable = require("../additional/notes/i18n/en.js");
for (const [key, expected] of [
  ["sidebar.agenda.openDayView", "Open Day view"],
  ["sidebar.agenda.createReminderDay", "Create reminder for this day"],
  ["sidebar.agenda.createEventDay", "Create event for this day"],
]) {
  assert.ok(source.includes(key), `sidebar menu uses i18n key ${key}`);
  assert.ok(String(enTable.strings[key] || "").includes(expected), `English table defines ${key}`);
}
assert.match(css, /:root\[zentral-agenda-ctx="item"\] #tabContextMenu > :not\(\[zentral-agenda-own\]\) \{ display: none !important; \}/);
assert.match(source, /window\[act\]\("popupshowing", onAgendaTabMenuShowing, true\)/);
assert.match(source, /runAgendaItemAction\?\.\(identity, row\.command\)/);
assert.match(source, /bgalazka-notes-agenda-record-id/, "stored record identity is separate from history identity");
assert.match(source, /stillLive\s*=\s*\(\)\s*=>[\s\S]{0,400}?JSON\.stringify\(agendaTabIdentity\(tab\)\)\s*===\s*JSON\.stringify\(identity\)/, "callbacks revalidate sidebar identity");
// SB6.11: our own row menu is built from the same bound rows, so both entry points run the same actions.
assert.match(source, /function agendaItemMenuRows\(tab\)/, "one shared Agenda row binder for both menus");
assert.match(source, /function onOwnRowContextMenu\(event\)/, "our sidebar rows get our own menu");
assert.match(source, /window\.addEventListener\("contextmenu", onOwnRowContextMenu, true\)/, "the row menu is bound even when only the Agenda folder is on");
assert.match(source, /zentral-notes-row-menu/, "the row menu has its own id, not Zen's");
assert.match(source, /sidebar\.row\.zenActions/, "the native actions stay reachable from our menu");
console.log("Notes and Agenda sidebar menu CSS tests passed");
