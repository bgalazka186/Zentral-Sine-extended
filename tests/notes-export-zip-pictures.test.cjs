"use strict";
// OW-149 / TODO_OPEN_ITEMS §3.1: "Export a note together with its pictures."
//
// The question this test answers first is the one the item starts with: what does the existing export zip do with
// pictures? It wrote one `.md` per note and no asset at all, so every `![alt](assets/<id>/<file>)` in the archive
// pointed at a file the archive did not contain. The planner below is the real one the menu action calls.
//
// The cases are the ones the item asks for: a round trip, a missing picture, a huge picture, a note without
// pictures, and name collisions.
const { readNotesSource } = require("./helpers/read-notes-source.cjs");
const assert = require("node:assert/strict"), vm = require("node:vm");
const window = { __zentralNotesTestSeam: {}, __zentralNotesParts: {}, ZentralRuntime: { register() {} } };
window.window = window;
vm.runInNewContext(readNotesSource(), {
  window, globalThis: { Services: {} }, ChromeUtils: {}, URL, Date, JSON, Math, Promise, RegExp, Number, Map, Set,
  TextEncoder, console,
});
const c = window.__zentralNotesTestSeam.core;
const plan = c.exportZipEntries;
assert.equal(typeof plan, "function", "the export planner is reachable from the seam the UI calls");

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const noteA = { id: "a1", body: "Text ![one](assets/a1/pic.png) end", updated: 1700000000000 };
const noteB = { id: "b2", body: "![two](assets/b2/other.jpg)", updated: 1700000001000 };

// The store's reader: only what exists *and* passes the allow-list comes back.
const reader = (files) => async (rel) => (files[rel] ? { bytes: files[rel], mime: "image/png" } : null);

(async () => {
  // ---- 1. round trip: every picture a note points at is in the archive, under its own relative path ------------
  {
    const files = {
      "assets/a1/pic.png": PNG,
      "assets/b2/other.jpg": PNG,
    };
    const got = await plan({ notes: [noteA, noteB], names: ["A.md", "B.md"], bodyOf: (n) => n.body, readAsset: reader(files) });
    assert.deepEqual(Array.from(got.entries, (e) => e.path).sort(),
      ["A.md", "B.md", "assets/a1/pic.png", "assets/b2/other.jpg"]);
    assert.equal(got.pictures, 2);
    assert.equal(got.missing.length, 0);
    const markdown = Buffer.from(got.entries[0].bytes).toString("utf8");
    assert.equal(markdown, noteA.body);
    // The archive path and the Markdown link are the same string, which is what makes the round trip work: unzip
    // anywhere and the image renders. That equality is the actual contract, not "a file named pic.png exists".
    assert.ok(markdown.includes("](assets/a1/pic.png)"), "the link in the .md matches the packed path");
    assert.ok(got.entries.some((e) => e.path === "assets/a1/pic.png"), "the packed path is exactly the link target");
    // Bytes are carried verbatim, not re-encoded or base64-wrapped.
    assert.deepEqual(Array.from(got.entries.find((e) => e.path === "assets/a1/pic.png").bytes), Array.from(PNG));
  }

  // ---- 2. a missing picture: the note is still exported, the picture is reported, nothing is invented -----------
  {
    const got = await plan({
      notes: [noteA, noteB],
      names: ["A.md", "B.md"],
      bodyOf: (n) => n.body,
      readAsset: reader({ "assets/a1/pic.png": PNG }), // b2/other.jpg is gone
    });
    assert.equal(got.notes, 2, "one unreadable picture does not abort the export of the note that refers to it");
    assert.deepEqual(Array.from(got.entries, (e) => e.path).sort(), ["A.md", "B.md", "assets/a1/pic.png"]);
    assert.deepEqual(Array.from(got.missing), ["assets/b2/other.jpg"], "the skipped picture is reported, not silently dropped");
    assert.equal(got.pictures, 1);
  }

  // ---- 3. a huge picture: the store refuses it, so the archive must not contain it -----------------------------
  {
    // readAsset enforces the caps (5 MB for a picture) and returns null; the planner must not fall back to
    // reading the file itself, so a refused asset is treated exactly like a missing one.
    const refuser = async () => null;
    const huge = { id: "c3", body: "![huge](assets/c3/huge.png)" };
    const got = await plan({ notes: [huge], names: ["C.md"], bodyOf: (n) => n.body, readAsset: refuser });
    assert.deepEqual(Array.from(got.entries, (e) => e.path), ["C.md"], "a refused (too large) picture is not packed");
    assert.deepEqual(Array.from(got.missing), ["assets/c3/huge.png"]);
    assert.equal(got.pictures, 0);
    // A reader that throws (unreadable file, permission error) is the same outcome, not a failed export.
    const got2 = await plan({
      notes: [huge], names: ["C.md"], bodyOf: (n) => n.body,
      readAsset: async () => { throw new Error("EACCES"); },
    });
    assert.deepEqual(Array.from(got2.entries, (e) => e.path), ["C.md"]);
    assert.deepEqual(Array.from(got2.missing), ["assets/c3/huge.png"]);
  }

  // ---- 4. a note without pictures: nothing extra appears, and the reader is never called -----------------------
  {
    let calls = 0;
    const got = await plan({
      notes: [{ id: "d4", body: "Just words, and a link to ![x](https://example.test/y.png)" }],
      names: ["D.md"],
      bodyOf: (n) => n.body,
      readAsset: async () => { calls++; return null; },
    });
    assert.deepEqual(Array.from(got.entries, (e) => e.path), ["D.md"]);
    assert.equal(calls, 0, "a remote image is not an asset and is never read from disk");
    assert.equal(got.pictures, 0);
    assert.equal(got.missing.length, 0);
  }

  // ---- 5. name collisions: two notes, one picture shared; plus notes with the same title -----------------------
  {
    // A picture referenced twice (same note and a transclusion in another note) is packed once.
    const shared = { id: "e5", body: "![again](assets/a1/pic.png)" };
    const got = await plan({
      notes: [noteA, shared],
      names: ["A.md", "A-2.md"], // uniqueFileNames() output for two notes titled the same
      bodyOf: (n) => n.body,
      readAsset: reader({ "assets/a1/pic.png": PNG }),
    });
    assert.deepEqual(Array.from(got.entries, (e) => e.path).sort(), ["A-2.md", "A.md", "assets/a1/pic.png"]);
    assert.equal(got.pictures, 1, "a picture shared by two notes is stored once");
    assert.equal(got.entries.filter((e) => e.path === "assets/a1/pic.png").length, 1, "no duplicate zip entries");
    // Two notes with different ids each keep their own folder, so identical file names never collide.
    const twin = { id: "f6", body: "![same name](assets/f6/pic.png)" };
    const got2 = await plan({
      notes: [noteA, twin], names: ["A.md", "F.md"], bodyOf: (n) => n.body,
      readAsset: reader({ "assets/a1/pic.png": PNG, "assets/f6/pic.png": PNG }),
    });
    assert.deepEqual(Array.from(got2.entries, (e) => e.path).sort(),
      ["A.md", "F.md", "assets/a1/pic.png", "assets/f6/pic.png"],
      "same file name, different note id: both survive");
  }

  // ---- 6. what the body *becomes* is what is packed, and code examples are not pictures ------------------------
  {
    // The exported text is produced from the note, so the planner must scan the exported body: a reference the
    // export converted away (or a picture whose Markdown the export rewrote) must follow the text, not the store.
    const rewritten = await plan({
      notes: [{ id: "g7", body: "![p](assets/g7/pic.png)" }],
      names: ["G.md"],
      bodyOf: () => "no pictures after conversion",
      readAsset: reader({ "assets/g7/pic.png": PNG }),
    });
    assert.deepEqual(Array.from(rewritten.entries, (e) => e.path), ["G.md"], "the stored body alone does not decide what is packed");
    // Fenced and inline code are examples, not references — same rule as the integrity report and cleanup.
    const examples = await plan({
      notes: [{ id: "h8", body: "```\n![p](assets/h8/pic.png)\n```\nand `![p](assets/h8/pic.png)` inline" }],
      names: ["H.md"],
      bodyOf: (n) => n.body,
      readAsset: reader({ "assets/h8/pic.png": PNG }),
    });
    assert.deepEqual(Array.from(examples.entries, (e) => e.path), ["H.md"]);
    assert.equal(examples.pictures, 0);
  }

  // ---- 7. trashed notes and the picture switch ----------------------------------------------------------------
  {
    const trashed = { id: "i9", body: "![p](assets/i9/pic.png)", trashed: true };
    const got = await plan({
      notes: [noteA, trashed], names: ["A.md", "I.md"], bodyOf: (n) => n.body,
      readAsset: reader({ "assets/a1/pic.png": PNG, "assets/i9/pic.png": PNG }),
    });
    assert.equal(got.notes, 1, "a trashed note is not exported");
    assert.ok(!got.entries.some((e) => e.path === "assets/i9/pic.png"), "and neither are its pictures");
    const off = await plan({
      notes: [noteA], names: ["A.md"], bodyOf: (n) => n.body, withPictures: false,
      readAsset: reader({ "assets/a1/pic.png": PNG }),
    });
    assert.deepEqual(Array.from(off.entries, (e) => e.path), ["A.md"], "text-only export stays available");
    assert.equal(off.pictures, 0);
  }

  console.log("ok 7 - export zip carries pictures (round trip, missing, huge, none, collisions)");
})().catch((error) => { console.error(error); process.exit(1); });
