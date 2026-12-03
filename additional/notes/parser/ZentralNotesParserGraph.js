/*
 * ZENTRAL FILE GUIDE - additional/notes/parser/ZentralNotesParserGraph.js
 *
 * Purpose: T4.3b — the pure parser / wiki-graph / import-export decisions of Notes, outside ZentralNotes.uc.js.
 *   The sheet still owns the DOM, the store and the full Markdown reader; this part answers link, fence,
 *   title, folder, export-name, backup-manifest and backlink questions from arguments.
 * Interaction / execution: loaded as "notes-parser" by the full pack's module loader and embedded in the
 *   standalone Notes bundle. `createParserGraph(deps)` binds the few host helpers (titleOf, cleanAnchor,
 *   parseBlocks, ...) once; the pure functions are also exported individually for Node tests.
 * Ownership / failure: no pref, timer, listener, disk or network access. A missing module means the sheet
 *   uses its compatibility shim, never a crash.
 * Registration: notes-parser
 * Loaded/created by: additional/notes/ZentralNotes.uc.js
 */
(function () {
  "use strict";
  const NOTE_ID_RE = /^[A-Za-z0-9_][A-Za-z0-9_ .-]{0,120}$/;
  // An id the store makes: "n" + base36 time + "-" + four base36 characters (makeId).
  const MADE_ID_RE = /^n[0-9a-z]+-[0-9a-z]{4}$/;
  // A note's file name without ".md" ("Title.ID"). It has to be one path segment on every system Notes runs on,
  // Windows included: no separator, no control character, none of < > : " / \ | ? *, never a leading dot, at
  // most 240 characters. ".." is refused as well, so a title can never walk out of the folder.
  const NOTE_FILE_RE = /^[^\\/:*?"<>|\u0000-\u001f\u007f.][^\\/:*?"<>|\u0000-\u001f\u007f]{0,239}$/;
  const NOTE_FILE_NAME_RE = /^(?:[^\\/:*?"<>|\u0000-\u001f\u007f.][^\\/:*?"<>|\u0000-\u001f\u007f]{0,239})\.md$/;
  const WIKI_RE = /(?<!!)\[\[([^\[\]\n|]{1,120})(?:\|([^\[\]\n]{1,120}))?\]\]/g;

  // What may go into a file name out of a title: characters a file name cannot hold become a blank, and so does
  // "#" (inside a link it would start a heading), runs of dots collapse (Windows drops trailing dots and blanks),
  // and the rest is cut so that "title.id.md" (plus the ".bak" / ".tmp" names a save uses) stays below the 255
  // characters every file system allows.
  function safeNoteTitle(title, id) {
    const room = Math.max(0, 200 - String(id ?? "").length - 1);
    let s = String(title ?? "")
      .replace(/[\u0000-\u001f\u007f<>:"/\\|?*#]+/g, " ")
      .replace(/\s+/g, " ")
      .replace(/\.{2,}/g, ".")
      .trim()
      .replace(/^[.\s]+/, "")
      .replace(/[.\s]+$/, "");
    if (s.length > room) s = s.slice(0, room).replace(/[.\s]+$/, "");
    return s;
  }
  // "Shopping list.n1a2b3c-xy12"; a note without a usable title keeps the bare id as its file name.
  function noteFileBase(title, id) {
    const own = String(id ?? "");
    if (!own) return "";
    const t = safeNoteTitle(title, own);
    return t ? t + "." + own : own;
  }
  // The id a file name belongs to. "Title.ID.md" is told from the old "<id>.md" by the id in the note's own front
  // matter, which counts only when the file name really ends with "." + that id. Without it the whole name is the
  // id, as before; a name that cannot be an id at all is not a note file ("").
  function noteIdFromFileName(name, frontMatterId = "") {
    const file = String(name ?? "");
    if (!NOTE_FILE_NAME_RE.test(file)) return "";
    const base = file.slice(0, -3);
    if (base.includes("..")) return "";
    const own = String(frontMatterId ?? "").trim();
    if (own && own !== base && NOTE_ID_RE.test(own) && !own.includes("..") && base.endsWith("." + own)) return own;
    if (!NOTE_ID_RE.test(base)) return "";
    // Without an id in the file: the part after the last dot when it is an id the store makes ("Title.ID.md" whose
    // front matter is gone), else the whole name, as before.
    const dot = base.lastIndexOf(".");
    const made = dot > 0 ? base.slice(dot + 1) : "";
    return MADE_ID_RE.test(made) ? made : base;
  }
  // A link target that is a note file, as the file name without ".md" (decoded, without the "#heading" part).
  function noteLinkFile(href) {
    let t = String(href ?? "").trim();
    if (!t || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(t) || /^[\\/]/.test(t)) return null;
    t = t.replace(/^\.\//, "");
    const hash = t.indexOf("#");
    if (hash >= 0) t = t.slice(0, hash);
    if (!t.endsWith(".md")) return null;
    let base;
    try { base = decodeURIComponent(t.slice(0, -3)); } catch (_) { base = t.slice(0, -3); } // a hand-typed "%" stays as it is
    return NOTE_FILE_RE.test(base) && !base.includes("..") ? base : null;
  }
  // Every reading of a file name, longest first: the whole name (the old "<id>.md", and a note without a title),
  // then what follows each dot from the right ("Title.ID", and an id that itself contains dots).
  function noteLinkCandidates(base) {
    const out = [String(base ?? "")];
    const s = String(base ?? "");
    for (let i = s.length - 1; i > 0; i--) if (s[i] === "." && s.slice(i + 1)) out.push(s.slice(i + 1));
    return out;
  }
  // The id a link points at. `exact(base)` is the id of the note whose file has exactly this name, when the caller
  // knows the files (it wins: a title may contain dots, and so may an id). `known(id)` then says whether a note with
  // that id exists, so an old or stale link still resolves. Without either the part after the last dot counts when
  // it is an id the store makes, else the whole name, as before.
  function noteLinkTarget(href, known, exact) {
    const base = noteLinkFile(href);
    if (base === null) return null;
    if (typeof exact === "function") { const id = exact(base); if (id) return id; }
    if (typeof known === "function") for (const c of noteLinkCandidates(base)) if (known(c)) return c;
    const dot = base.lastIndexOf(".");
    const guess = dot > 0 && MADE_ID_RE.test(base.slice(dot + 1)) ? base.slice(dot + 1) : base;
    return NOTE_ID_RE.test(guess) && !guess.includes("..") ? guess : null;
  }
  // Parentheses stay readable in a file name but would end a Markdown link target, so they are encoded too.
  const encodeNoteFile = (name) => encodeURIComponent(String(name ?? "")).replace(/\(/g, "%28").replace(/\)/g, "%29");

  const cleanLinkLabel = (label) => String(label ?? "").replace(/[\[\]\n]+/g, " ").replace(/\s+/g, " ").trim() || "note";

  // `name` is the file name (without ".md") of the linked note; `deps.fileNameOf(id)` supplies it when the caller
  // has no name at hand. Without either the id itself is the target, which is the old "<id>.md" link.
  function buildNoteLink(id, label, heading = "", deps = {}, name = "") {
    const cleanAnchor = deps.cleanAnchor || ((value) => String(value ?? ""));
    const target = name || (typeof deps.fileNameOf === "function" ? deps.fileNameOf(id) : "") || id;
    return "[" + cleanLinkLabel(label) + "](" + encodeNoteFile(target) + ".md" +
      (cleanAnchor(heading) ? "#" + cleanAnchor(heading) : "") + ")";
  }

  function insertNoteLink(value, s, e, id, label, heading = "", deps = {}, name = "") {
    const md = buildNoteLink(id, label, heading, deps, name);
    return { start: s, end: e, text: md, selStart: s + md.length, selEnd: s + md.length };
  }

  function nextMarkdownFence(line, fence) {
    const value = String(line ?? "");
    if (fence) {
      const close = new RegExp("^ {0,3}" + (fence.char === "`" ? "`" : "~") + "{" + fence.length + ",}[\t ]*$");
      return close.test(value) ? null : fence;
    }
    const open = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(value);
    if (!open || (open[1][0] === "`" && open[2].includes("`"))) return null;
    return { char: open[1][0], length: open[1].length };
  }

  function mapOutsideCode(text, fn) {
    let fence = null;
    return String(text).split("\n").map((line, li) => {
      const wasFenced = !!fence;
      const next = nextMarkdownFence(line, fence);
      if (wasFenced || next) { fence = next; return line; }
      return line.split(/(`+[^`]*`+)/).map((seg, i) => (i % 2 ? seg : fn(seg, li))).join("");
    }).join("\n");
  }

  function resolveNoteTitle(notes, title, deps = {}) {
    const titleOf = deps.titleOf || ((body) => String(body || "").split("\n")[0]);
    const want = String(title ?? "").trim().toLowerCase();
    if (!want) return null;
    const hits = notes.filter((n) => !n.trashed && titleOf(n.body).toLowerCase() === want);
    hits.sort((a, b) => b.updated - a.updated || (a.id < b.id ? -1 : 1));
    return hits.length ? { id: hits[0].id, ambiguous: hits.length > 1 } : null;
  }

  function parseWikiTarget(raw) {
    let rest = String(raw ?? "").trim();
    let heading = "";
    const hash = rest.indexOf("#");
    if (hash >= 0) {
      heading = rest.slice(hash + 1).split("#").map((x) => x.trim()).filter(Boolean).pop() || "";
      rest = rest.slice(0, hash).trim();
    }
    const segs = rest.split("/").map((x) => x.trim()).filter(Boolean);
    const title = segs.pop() || "";
    return { whole: rest, path: segs, title, heading, self: !rest && hash >= 0 };
  }

  function folderLabels(folders, folderId, deps = {}) {
    const cleanFolder = deps.cleanFolder || ((value) => String(value ?? ""));
    const id = cleanFolder(folderId);
    if (!id) return [];
    const byId = new Map((folders || []).filter((f) => f && f.id).map((f) => [f.id, f]));
    const segs = id.split("/");
    return segs.map((seg, i) => {
      const f = byId.get(segs.slice(0, i + 1).join("/"));
      return String((f && f.label) || seg);
    });
  }

  const labelsEndWith = (labels, path) => path.length <= labels.length &&
    path.every((p, i) => labels[labels.length - path.length + i].toLowerCase() === p.toLowerCase());

  function folderPathMatchesNote(note, folders, path, deps = {}) {
    const cleanFolder = deps.cleanFolder || ((value) => String(value ?? ""));
    const labels = folderLabels(folders, note?.folder, deps);
    if (labelsEndWith(labels, path)) return true;
    const id = cleanFolder(note?.folder);
    if (!id || (id !== "daily" && !id.startsWith("daily/")) || !Array.isArray(path) || !path.length ||
        String(path[0]).toLowerCase() !== "daily") return false;
    return labelsEndWith(labels.slice(1), path.slice(1));
  }

  // `deps.known(id)` says whether a note with that id exists, so a link written with the real file name resolves
  // to the note even when the title or the id contains dots.
  function noteLinksIn(body, resolve, deps = {}) {
    const expand = deps.expandWikiLinks || ((text) => String(text));
    const ids = new Set();
    mapOutsideCode(expand(body, resolve || (() => null)), (seg) => {
      for (const m of seg.matchAll(/\]\(([^\s)]+)(?:\s+"[^"]*")?\)/g)) {
        const id = noteLinkTarget(m[1], deps.known, deps.exact);
        if (id) ids.add(id);
      }
      return seg;
    });
    return ids;
  }

  // Export and rename: links to notes in `names` (id -> file name, extension included) point at that file; links
  // to notes that are not in `names` stay as they are.
  function rewriteNoteLinks(body, names, exact) {
    const has = (id) => names.has(id);
    return mapOutsideCode(body, (seg) =>
      seg.replace(/\]\(([^\s)]+)((?:\s+"[^"]*")?)\)/g, (all, href, title) => {
        const id = noteLinkTarget(href, has, exact);
        const name = id && names.get(id);
        const hash = /#.*$/.exec(href)?.[0] || "";
        return name ? "](" + encodeNoteFile(name) + hash + title + ")" : all;
      }),
    );
  }

  function uniqueFileNames(notes, ext = "md", deps = {}) {
    const titleOf = deps.titleOf || ((body) => String(body || "").split("\n")[0]);
    const safeFileName = deps.safeFileName || ((name, fallback) => String(name || fallback || "note"));
    const used = new Set();
    return notes.map((n) => {
      const base = safeFileName(titleOf(n.body), "note");
      let name = base, i = 2;
      while (used.has(name.toLowerCase())) name = base + " " + i++;
      used.add(name.toLowerCase());
      return name + "." + ext;
    });
  }

  function exportText(body, opts = {}, deps = {}) {
    const parseBlocks = deps.parseBlocks || (() => []);
    const hideFrontMatter = deps.hideFrontMatter || ((text) => String(text));
    const blocksText = deps.blocksText || (() => "");
    return blocksText(parseBlocks(hideFrontMatter(body), false, opts)) + "\n";
  }

  const markdownExportSnapshot = (notes) => (Array.isArray(notes) ? notes : []).filter(Boolean).map((note) => ({ ...note }));

  function cleanBackupZipPath(raw) {
    const s = String(raw ?? "").replace(/\\/g, "/");
    if (!s || s.length > 240 || /[\u0000-\u001f\u007f]/.test(s)) return "";
    if (s.startsWith("/") || s.endsWith("/") || /^[A-Za-z]:/.test(s)) return "";
    const parts = s.split("/");
    if (parts.some((p) => !p || p === "." || p === "..")) return "";
    return parts.join("/");
  }

  function buildBackupManifest(input = {}, deps = {}) {
    const { notes = [], assets = [], hasMeta = false, hasCalendar = false, hasHistory = false,
      spaceMode = "shared", createdAt = Date.now() } = input;
    const cleanSpaceMode = deps.cleanSpaceMode || ((value) => (value === "space" ? "space" : "shared"));
    let live = 0, trashed = 0;
    for (const n of notes) { if (n?.trashed) trashed++; else live++; }
    return {
      format: deps.format || "zentral-notes-backup",
      version: deps.version || 1,
      createdAt: Math.max(0, Number(createdAt) || 0),
      spaceMode: cleanSpaceMode(spaceMode),
      counts: { notes: live, trashed, assets: assets.length, meta: !!hasMeta, calendar: !!hasCalendar, history: !!hasHistory },
    };
  }

  const unlinkBroken = (body, item) => mapOutsideCode(body, (seg) => seg.split(item.raw).join(item.label));

  function findBacklinks(notes, target, folders = [], deps = {}) {
    const titleOf = deps.titleOf || ((body) => String(body || "").split("\n")[0]);
    const wikiResolver = deps.wikiResolver || (() => () => null);
    const mentionRe = deps.mentionRe || (() => null);
    const hasMention = deps.hasMention || (() => false);
    const noteLinksIn = deps.noteLinksIn || (() => new Set());
    const title = titleOf(target.body);
    const resolve = wikiResolver(notes, folders);
    const mention = mentionRe(title);
    const linked = [], mentions = [];
    for (const n of notes) {
      if (n.trashed || n.id === target.id) continue;
      if (noteLinksIn(n.body, resolve).has(target.id)) linked.push(n);
      else if (mention && hasMention(n.body, mention)) mentions.push(n);
    }
    return { linked, mentions };
  }

  const pure = {
    NOTE_ID_RE, MADE_ID_RE, NOTE_FILE_RE, NOTE_FILE_NAME_RE, WIKI_RE, safeNoteTitle, noteFileBase, noteIdFromFileName,
    noteLinkFile, noteLinkCandidates, noteLinkTarget, encodeNoteFile, cleanLinkLabel, buildNoteLink, insertNoteLink,
    nextMarkdownFence, mapOutsideCode, resolveNoteTitle, parseWikiTarget, folderLabels, labelsEndWith,
    folderPathMatchesNote, noteLinksIn, rewriteNoteLinks, uniqueFileNames, exportText, markdownExportSnapshot,
    cleanBackupZipPath, buildBackupManifest, unlinkBroken, findBacklinks,
  };

  // Bind the host's few helpers once, so every wrapper keeps its old signature.
  function createParserGraph(deps = {}) {
    return {
      noteLinkTarget: (href) => noteLinkTarget(href, deps.known, deps.exact),
      cleanLinkLabel,
      nextMarkdownFence,
      mapOutsideCode,
      parseWikiTarget,
      labelsEndWith,
      rewriteNoteLinks,
      markdownExportSnapshot,
      cleanBackupZipPath,
      unlinkBroken,
      buildNoteLink: (id, label, heading = "", name = "") => buildNoteLink(id, label, heading, deps, name),
      insertNoteLink: (value, s, e, id, label, heading = "", name = "") => insertNoteLink(value, s, e, id, label, heading, deps, name),
      resolveNoteTitle: (notes, title) => resolveNoteTitle(notes, title, deps),
      folderLabels: (folders, folderId) => folderLabels(folders, folderId, deps),
      folderPathMatchesNote: (note, folders, path) => folderPathMatchesNote(note, folders, path, deps),
      noteLinksIn: (body, resolve) => noteLinksIn(body, resolve, deps),
      uniqueFileNames: (notes, ext = "md") => uniqueFileNames(notes, ext, deps),
      rewriteNoteLinks: (body, names) => rewriteNoteLinks(body, names, deps.exact),
      exportText: (body, opts = {}) => exportText(body, opts, deps),
      buildBackupManifest: (input) => buildBackupManifest(input, deps),
      findBacklinks: (notes, target, folders = []) => findBacklinks(notes, target, folders, deps),
    };
  }

  const api = { ...pure, createParserGraph };
  if (typeof module === "object" && module.exports) module.exports = api;
  if (typeof window !== "undefined" && window.ZentralModuleLoader?.define)
    window.ZentralModuleLoader.define("notes-parser", () => api);
})();
