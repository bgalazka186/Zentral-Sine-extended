"use strict";
/* OW-148 — a reminder in the Zen sidebar is painted with the calendar's colour, and stays in step when it changes.
 *
 * The owner reported them as DESYNCED: recolour a note or a category and the calendar repaints while the sidebar row
 * keeps the old colour.
 *
 * The cause was two different readings of the same three layers. The calendar resolves LIVE on every paint — item
 * colour, else the linked note's (`store.get`), else the colour of the item's category looked up right now. The sidebar
 * projection read `item.x.color`, `item.x.noteColor` and `item.x.categoryColor`, a snapshot taken when the pseudo-tab was
 * built. Worse, the snapshot's `x.color` was the FULLY RESOLVED colour turned into a concrete hex, and `x.color` is the
 * first layer `resolveItemColor` consults — so the resolved value masked the note and the category permanently. A colour
 * that was computed once could never be recomputed.
 *
 * The fix: stop freezing a computed hex into the item's own layer, and give the projection the host's live resolver
 * (`colorOf`), the same three layers the calendar uses. The projection also has to notice the change, so the
 * incremental projector's per-item signature includes the live colour.
 */
const assert = require("node:assert/strict");
const C = require("../additional/notes/calendar/ZentralNotesCalendar.js");

let passed = 0;
const test = (name, fn) => {
  try {
    fn();
    passed++;
    console.log("ok - " + name);
  } catch (error) {
    console.log("not ok - " + name);
    console.log((error && error.stack) || error);
    process.exitCode = 1;
  }
};

const day = new Date(2026, 10, 13, 0, 0, 0).getTime();
const now = day + 10 * 3600000;
const reminder = C.makeItem(
  {
    id: "rem",
    summary: "rem",
    start: { dateTime: new Date(now + 5 * 60000).toISOString() },
    x: { kind: "reminder", src: "manual", category: "Work" },
  },
  now,
);

function makeApi() {
  const current = new Map();
  return {
    current,
    ensureRoot: () => true,
    list: () => [...current.values()],
    add: (entry) => (current.set(entry.key, { ...entry }), true),
    update: (entry) => current.set(entry.key, { ...entry }),
    remove: (key) => current.delete(key),
    reorder() {},
    removeAll: () => current.clear(),
  };
}
const colourOfRow = (api) => [...api.current.values()].find((e) => e.kind === "item")?.color ?? "";

test("without a resolver the stored layers are used, exactly as before", () => {
  const buckets = C.agendaZenProjection([reminder], now, 4);
  const row = buckets.flatMap((b) => b.items).find((i) => i.itemId === "rem");
  assert.ok(row, "the reminder projects");
  assert.equal(row.color, "", "no stored colour and no resolver means no colour, not a crash");
});

test("a resolver's colour reaches the row", () => {
  const buckets = C.agendaZenProjection([reminder], now, 4, () => false, null, null, {
    colorOf: () => "tomato",
  });
  const row = buckets.flatMap((b) => b.items).find((i) => i.itemId === "rem");
  assert.equal(row.color, "tomato");
});

test("recolouring the category repaints the sidebar row", () => {
  // The host's store: a category whose colour the person changes while the row is on screen.
  const store = { note: { color: "" }, category: { color: "blue" } };
  const colorOf = () =>
    C.resolveItemColor(reminder.x.color || "", store.note.color, store.category.color);
  const api = makeApi();
  const controller = C.createZenAgenda({
    api,
    getItems: () => [reminder],
    now: () => now,
    colorOf,
    // A timer that never fires and never holds the process open: this file asserts the paint, not the boundary wake.
    setTimer: () => 1,
    clearTimer: () => {},
  });
  controller.runNow();
  assert.equal(colourOfRow(api), "blue", "the row starts on the category colour");
  // The person recolours the category. Nothing about the ITEM changed: same id, same category name, same stack.
  store.category.color = "red";
  controller.runNow();
  assert.equal(colourOfRow(api), "red", "and the row follows the category, without touching the item");
});

test("recolouring the linked note repaints the sidebar row", () => {
  const store = { note: { color: "green" }, category: { color: "blue" } };
  const colorOf = () =>
    C.resolveItemColor(reminder.x.color || "", store.note.color, store.category.color);
  const api = makeApi();
  const controller = C.createZenAgenda({
    api,
    getItems: () => [reminder],
    now: () => now,
    colorOf,
    setTimer: () => 1,
    clearTimer: () => {},
  });
  controller.runNow();
  assert.equal(colourOfRow(api), "green", "the note layer wins over the category");
  store.note.color = "purple";
  controller.runNow();
  assert.equal(colourOfRow(api), "purple");
});

test("the incremental projector notices a colour it did not store on the item", () => {
  // The signature is what decides whether a cached row is rebuilt. A category recolour changes no stored field, so the
  // live colour has to be part of the signature or the projector considers the row unchanged and never repaints it.
  const store = { color: "blue" };
  const signature = (colorOf) => {
    const buckets = C.agendaZenProjection([reminder], now, 4, () => false, null, null, { colorOf });
    return buckets.flatMap((b) => b.items).find((i) => i.itemId === "rem").color;
  };
  assert.equal(signature(() => store.color), "blue");
  store.color = "red";
  assert.equal(signature(() => store.color), "red", "a fresh projection always reflects the live colour");
});

test("an item's own colour still wins over everything", () => {
  const own = C.makeItem(
    {
      ...JSON.parse(JSON.stringify(reminder)),
      id: "rem-own",
      x: { ...reminder.x, color: "teal" },
    },
    now,
  );
  const buckets = C.agendaZenProjection([own], now, 4, () => false, null, null, {
    colorOf: (item) => C.resolveItemColor(item.x?.color || "", "green", "blue"),
  });
  const row = buckets.flatMap((b) => b.items).find((i) => i.itemId === "rem-own");
  assert.equal(row.color, "teal");
});

console.log(`\now-148-agenda-colour-sync (${passed} passed)`);
