"use strict";
// OW-149 / docs/archive/todo-2026-12-08/TODO_OPEN_ITEMS §3.1: "Export a note together with its pictures."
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
    assert.equal(Array.from(got.missing).length, 0);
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
    assert.equal(Array.from(got.missing).length, 0);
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

  // ---- 8. the single self-contained page: base64 is standard, and the four allowed types only -----------------
  {
    // Known vectors, not "looks like base64": RFC 4648 padding and a non-3-multiple length.
    assert.equal(c.bytesToBase64(new Uint8Array([])), "");
    assert.equal(c.bytesToBase64(new TextEncoder().encode("f")), "Zg==");
    assert.equal(c.bytesToBase64(new TextEncoder().encode("fo")), "Zm8=");
    assert.equal(c.bytesToBase64(new TextEncoder().encode("foo")), "Zm9v");
    assert.equal(c.bytesToBase64(new TextEncoder().encode("foob")), "Zm9vYg==");
    assert.equal(c.bytesToBase64(new TextEncoder().encode("fooba")), "Zm9vYmE=");
    assert.equal(c.bytesToBase64(new TextEncoder().encode("foobar")), "Zm9vYmFy");
    assert.equal(c.bytesToBase64([0, 0, 0]), "AAAA"); // zero bytes must not be trimmed away
    assert.equal(c.bytesToBase64([255, 255, 255]), "////");
    assert.equal(c.dataUri(PNG, "image/png").startsWith("data:image/png;base64,"), true);
    assert.equal(c.dataUri(PNG, "image/svg+xml"), "", "SVG is never inlined: it can carry script");
    assert.equal(c.dataUri(PNG, "text/html"), "", "an HTML payload cannot be smuggled in as a picture");
    assert.equal(c.dataUri(new Uint8Array([]), "image/png"), "", "no bytes, no URI");
  }

  // ---- 9. a page with its pictures built in, and the placeholder when one cannot be read ---------------------
  {
    const page = c.exportHtml("# Title\n\n![one](assets/a1/pic.png)\n", { flavor: "mixed" });
    // The ordinary HTML export says the picture was not bundled, which stays true for it: the file is not beside
    // the page. That placeholder is exactly why the single-file page has to render a real <img> of its own.
    assert.ok(page.includes("[picture: one]"), "the plain HTML export keeps its documented placeholder");
    const selfPage = c.exportHtml("# Title\n\n![one](assets/a1/pic.png)\n", { flavor: "mixed" }, { assetPictures: true });
    assert.ok(selfPage.includes('src="assets/a1/pic.png"'), "with asset pictures on, the page names the file it needs");
    assert.ok(!selfPage.includes("[picture: one]"), "and draws it instead of a placeholder");
    const expected = "data:image/png;base64," + c.bytesToBase64(PNG);
    const inlined = await c.inlinePagePictures(selfPage, reader({ "assets/a1/pic.png": PNG }));
    assert.equal(Array.from(inlined.missing).length, 0);
    assert.ok(inlined.html.includes('src="' + expected + '"'), "the picture is inside the page");
    assert.ok(!inlined.html.includes("assets/a1/pic.png"), "and no local path survives to be missing later");
    assert.ok(inlined.html.startsWith("<!DOCTYPE html>"), "still one complete document");
    // A picture the reader refuses: the page is still written, the hole is reported, nothing is invented.
    const hole = await c.inlinePagePictures(selfPage, async () => null);
    assert.deepEqual(Array.from(hole.missing), ["assets/a1/pic.png"]);
    assert.ok(hole.html.includes('src="assets/a1/pic.png"'), "the unreadable picture keeps its plain reference");
    // A reader that throws is the same outcome.
    const thrown = await c.inlinePagePictures(selfPage, async () => { throw new Error("EACCES"); });
    assert.deepEqual(Array.from(thrown.missing), ["assets/a1/pic.png"]);
    // The same picture on the page twice is read once and replaced everywhere.
    let reads = 0;
    const twice = await c.inlinePagePictures(
      c.exportHtml("# T\n\n![a](assets/a1/pic.png)\n\n![b](assets/a1/pic.png)\n", { flavor: "mixed" }, { assetPictures: true }),
      async (rel) => { reads++; return { bytes: PNG, mime: "image/png" }; },
    );
    assert.equal(reads, 1, "read once");
    assert.equal(twice.html.split(expected).length - 1, 2, "both occurrences are the data URI");
    // Code is not a picture, so an example inside a fence is left alone.
    const fenced = await c.inlinePagePictures(
      c.exportHtml("# T\n\n```\n![x](assets/a1/pic.png)\n```\n", { flavor: "mixed" }, { assetPictures: true }),
      async () => ({ bytes: PNG, mime: "image/png" }),
    );
    assert.equal(Array.from(fenced.missing).length, 0, "a fenced example is not a missing picture");
  }

  // ---- 10. selfContainedHtml is the one call the menu makes --------------------------------------------------
  {
    const expected = "data:image/png;base64," + c.bytesToBase64(PNG);
    const got = await c.selfContainedHtml("# T\n\n![p](assets/a1/pic.png)\n", { flavor: "mixed" },
      { readAsset: reader({ "assets/a1/pic.png": PNG }), fileName: "T.a1.md" });
    assert.ok(got.html.includes(expected), "pictures are inlined through the menu's own entry point");
    assert.ok(got.html.includes('name="zentral-export" content="T.a1.md"'), "the page says which note it is");
    assert.equal(Array.from(got.missing).length, 0);
    // Without a reader the page is the ordinary HTML export, so the old behaviour is reachable unchanged.
    const plain = await c.selfContainedHtml("# T\n\n![p](assets/a1/pic.png)\n", { flavor: "mixed" });
    assert.equal(plain.html, c.exportHtml("# T\n\n![p](assets/a1/pic.png)\n", { flavor: "mixed" }));
  }

  // ---- 11. the zip can carry pages instead of Markdown, and then pictures are not duplicated ------------------
  {
    // The page-mode planner call: pictures inside each page, none beside it.
    const page = (await c.selfContainedHtml("# A\n\n![p](assets/a1/pic.png)\n", { flavor: "mixed" },
      { readAsset: reader({ "assets/a1/pic.png": PNG }) })).html;
    const got = await plan({
      notes: [{ id: "a1", body: "# A\n\n![p](assets/a1/pic.png)\n" }],
      names: ["A.html"],
      bodyOf: () => page,
      withPictures: false,
      readAsset: reader({ "assets/a1/pic.png": PNG }),
    });
    assert.deepEqual(Array.from(got.entries, (e) => e.path), ["A.html"], "one page, no asset side files");
    const text = Buffer.from(got.entries[0].bytes).toString("utf8");
    assert.ok(text.includes(c.bytesToBase64(PNG)), "the picture travels inside the page instead");
    assert.equal(got.pictures, 0);
  }

  // ---- 12. print / save as PDF: the pictures go into the page, and a refused one becomes a placeholder ----------
  {
    const expected = "data:image/png;base64," + c.bytesToBase64(PNG);
    const body = "# T\n\n![photo](assets/a1/pic.png)\n";
    const printed = await c.printPageHtml(body, { flavor: "mixed" },
      { readAsset: reader({ "assets/a1/pic.png": PNG }), fileName: "T.a1.md" });
    // The whole point: the print page lives in the temp folder, so a relative asset path can never resolve there.
    // Everything it needs must be inside the file.
    assert.ok(printed.html.includes(expected), "the picture is embedded in the print page");
    assert.ok(!printed.html.includes('src="assets/a1/pic.png"'), "and no relative asset path is left to fail in the temp folder");
    assert.equal(Array.from(printed.missing).length, 0);
    // The dialog script is still there, exactly once, and inside the document.
    assert.equal(printed.html.split("addEventListener('load'").length - 1, 1, "one print script");
    assert.match(printed.html, /<\/script>\n<\/body>/);
    assert.ok(printed.html.startsWith("<!DOCTYPE html>"));

    // A picture the store refuses must NOT become a dead reference: in a temp page that prints as a broken image.
    const refused = await c.printPageHtml(body, { flavor: "mixed" },
      { readAsset: async () => null, fileName: "T.a1.md" });
    assert.deepEqual(Array.from(refused.missing), ["assets/a1/pic.png"], "the failure is still reported");
    assert.ok(!refused.html.includes('src="assets/a1/pic.png"'), "no dead img src survives");
    assert.ok(!/<img src="assets/.test(refused.html), "no bare <img> pointing at an unreadable file");
    assert.ok(refused.html.includes("[picture: pic.png]"), "it prints as the labelled placeholder the HTML export uses");
    // ...and the whole tag is replaced, so no `alt="…">` tail is left over from the original element.
    assert.ok(!refused.html.includes('alt="photo">'), "the replaced tag leaves no dangling attributes");
    assert.ok(refused.html.includes("addEventListener('load'"), "a page with a missing picture still prints");

    // No reader at all: the plain HTML export with the dialog, i.e. the old behaviour is reachable unchanged.
    const plain = await c.printPageHtml(body, { flavor: "mixed" });
    assert.ok(!plain.html.includes(expected));
    assert.ok(plain.html.includes("[picture: photo]"), "without a reader nothing is invented");
    assert.ok(plain.html.includes("addEventListener('load'"), "and the dialog still opens");

    // A note without pictures prints exactly as before: the marker of a regression here would be extra markup.
    const empty = await c.printPageHtml("# Only words\n", { flavor: "mixed" },
      { readAsset: reader({}), fileName: "T.md" });
    assert.equal(Array.from(empty.missing).length, 0);
    assert.ok(!/<img/.test(empty.html), "nothing is added to a note without pictures");
  }

  // ---- 13. the placeholder names the file, the way the ordinary HTML export does -------------------------------
  {
    const html = c.pagePlaceholder("assets/a1/holiday.png");
    assert.ok(html.includes("[picture: holiday.png]"));
    assert.ok(html.startsWith('<span class="zn-picture">'), "the same element the HTML export uses, so print CSS applies");
    assert.ok(c.pagePlaceholder("assets/a1/../../etc/x.png").includes("[picture: x.png]"), "only the file name is shown, never a path");
  }

  console.log("ok 13 - export/print carries pictures (round trip, missing, huge, none, collisions, single file, print)");
})().catch((error) => { console.error(error); process.exit(1); });
