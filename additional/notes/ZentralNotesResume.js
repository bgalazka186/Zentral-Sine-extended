/*
 * ZENTRAL FILE GUIDE - additional/notes/ZentralNotesResume.js
 *
 * Purpose: where a Notes video stopped, remembered per note and per video (docs/archive/todo-2026-12-08/TODO_OPEN_ITEMS.md §10.4).
 * Interaction / execution: loaded into the Notes source (see additional/notes/standalone.json
 *   `include`), installed as `window.ZentralNotesResume`, and published on the test seam. The sheet
 *   asks it for a position when a video is mounted and reports the clock back to it; the store asks
 *   it to forget a note when that note leaves the Trash for good.
 * Ownership / failure: pure data. It never touches the DOM, never reads a preference and never
 *   writes a file by itself: the value it returns is stored by the Notes store in `meta.json`
 *   (`videoPositions`), which is the same file the folders live in, so it is shared between windows
 *   and it survives a restart.
 * Loaded/created by: additional/notes/ZentralNotes.uc.js (the sheet) and its store.
 *
 * Navigation: ARCHITECTURE.md and FILE_GUIDE.json map the whole tree. Symbols below are static
 * contracts from this source, not a promise that every collaborator is enabled at runtime.
 */

/* THE OWNER'S ANSWER (§10.4): the position is remembered per note, it survives the note being moved
 * between folders AND the note being put in the Trash, and it is dropped when the note leaves the
 * Trash for good (empty, auto-empty, delete-forever). "Restore" brings the position back with the
 * note, because a restored note never stopped existing.
 *
 * Three rules are the whole contract, and none of them is a preference:
 *
 *   1. The key is the NOTE and the VIDEO, never the note alone: one note may embed two videos, and a
 *      position that follows the note would resume video B at video A's second.
 *   2. Only a played second is a position. 0, negative, NaN, Infinity and a finished video are all
 *      "no position", and the entry is removed. A video watched to the end must restart from the
 *      beginning, which is what `resumeURL()` already does for an absent entry.
 *   3. The table is bounded, and the oldest entry is the one that goes. An unbounded table in
 *      `meta.json` would grow with every video a person ever clicked.
 */

const RESUME_MAX_ENTRIES = 200;
// `meta.json` is read by every window of the app; a stored second is a small integer.
const RESUME_MAX_SECONDS = 24 * 60 * 60;
// The note id shape the rest of Notes uses (`n<base36>-<4 chars>`, see MADE_ID_RE).
const RESUME_NOTE_ID = /^n[0-9a-z]+-[0-9a-z]{4}$/;

/** A stored position as a whole second, or 0 when this is not a position at all. */
function cleanResumeSeconds(value) {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds < 1) return 0;
  return Math.min(RESUME_MAX_SECONDS, Math.floor(seconds));
}

/**
 * The video a position belongs to, as one short string.
 *
 * The Key is the provider id from the SAME allow-list the embeds use (a YouTube video id or a
 * Twitch channel/VOD), so two notes embedding one video share one position and an address that
 * cannot be played can never be stored. When a caller has no provider id it may pass the address;
 * that is normalised (https only, no credentials, no port, no fragment) and cut to a fixed length,
 * so a stored key is never a whole page address with a token in it.
 */
function cleanResumeKey(raw) {
  const text = String(raw ?? "").trim();
  if (!text || text.length > 2048) return "";
  // A key this file writes (`youtube:<id>`, `twitch:channel=…`) is already clean. Accepting it makes
  // every function here idempotent, which is what lets the table be re-cleaned on each read.
  if (/^youtube:[A-Za-z0-9_-]{11}$/.test(text)) return text;
  if (/^twitch:(?:channel=\w{1,25}|video=\d{1,20})$/.test(text)) return text;
  if (/^[A-Za-z0-9_-]{11}$/.test(text)) return "youtube:" + text;      // a YouTube id
  if (/^(?:channel=\w{1,25}|video=v?\d{1,20})$/.test(text)) return "twitch:" + text;
  let url;
  try {
    url = new URL(text);
  } catch (_) {
    return "";
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return "";
  const host = url.hostname.toLowerCase();
  if (host === "youtu.be") {
    const id = url.pathname.split("/").filter(Boolean);
    return id.length === 1 && /^[A-Za-z0-9_-]{11}$/.test(id[0]) ? "youtube:" + id[0] : "";
  }
  if (["youtube.com", "www.youtube.com", "m.youtube.com", "youtube-nocookie.com", "www.youtube-nocookie.com"].includes(host)) {
    const id = url.pathname === "/watch" ? url.searchParams.get("v") || ""
      : (/^\/(?:embed|shorts|live|v)\/([A-Za-z0-9_-]{11})\/?$/.exec(url.pathname) || [])[1] || "";
    return /^[A-Za-z0-9_-]{11}$/.test(id) ? "youtube:" + id : "";
  }
  if (["twitch.tv", "www.twitch.tv", "m.twitch.tv", "player.twitch.tv"].includes(host)) {
    const channel = /^\/(\w{1,25})\/?$/.exec(url.pathname);
    if (channel) return "twitch:channel=" + channel[1];
    const vod = /^\/videos?\/(\d{1,20})\/?$/.exec(url.pathname);
    if (vod) return "twitch:video=" + vod[1];
    const live = url.pathname === "/" ? url.searchParams.get("channel") || "" : "";
    const rec = url.pathname === "/" ? url.searchParams.get("video") || "" : "";
    if (/^\w{1,25}$/.test(live)) return "twitch:channel=" + live;
    if (/^\d{1,20}$/.test(rec.replace(/^v/, ""))) return "twitch:video=" + rec.replace(/^v/, "");
  }
  return "";
}

/** `meta.videoPositions` as a fresh table, dropping anything this file would not have written. */
function cleanResumeTable(raw) {
  const out = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  const entries = [];
  for (const [noteId, videos] of Object.entries(raw)) {
    if (!RESUME_NOTE_ID.test(noteId)) continue;
    if (!videos || typeof videos !== "object" || Array.isArray(videos)) continue;
    for (const [key, seconds] of Object.entries(videos)) {
      if (!cleanResumeKey(key)) continue;
      const value = cleanResumeSeconds(seconds);
      if (!value) continue;
      entries.push([noteId, key, value]);
    }
  }
  // Newest first is not stored, so the bound is a stable truncation, not a guess: the table is
  // written in insertion order, and the oldest entry is the first one.
  for (const [noteId, key, value] of entries.slice(-RESUME_MAX_ENTRIES)) {
    (out[noteId] ||= {})[key] = value;
  }
  return out;
}

/** The newest `RESUME_MAX_ENTRIES` positions, oldest dropped first. */
function boundResumeTable(table) {
  const flat = [];
  for (const [noteId, videos] of Object.entries(table)) {
    for (const [key, seconds] of Object.entries(videos)) flat.push([noteId, key, seconds]);
  }
  const out = {};
  for (const [noteId, key, seconds] of flat.slice(-RESUME_MAX_ENTRIES)) {
    (out[noteId] ||= {})[key] = seconds;
  }
  return out;
}

/** Where `key` stops in `noteId`'s own table, 0 for "start from the beginning". */
function resumeSeconds(table, noteId, key) {
  if (!RESUME_NOTE_ID.test(String(noteId || ""))) return 0;
  const videos = table && typeof table === "object" ? table[noteId] : null;
  return videos ? cleanResumeSeconds(videos[cleanResumeKey(key)]) : 0;
}

/**
 * The table with one position written, WITHOUT mutating the one handed in.
 *
 * Writing 0/`undefined`/a finished video REMOVES the entry (see rule 2), and an entry that is the
 * same second as before is a no-op, so a poll that reports 42 twice does not mark `meta.json` dirty
 * and does not wake the other windows.
 */
function withResumePosition(table, noteId, key, seconds) {
  const out = {};
  const note = String(noteId || "");
  const video = cleanResumeKey(key);
  const value = cleanResumeSeconds(seconds);
  const cleaned = table && typeof table === "object" && !Array.isArray(table) ? table : {};
  let touched = false;
  for (const [id, videos] of Object.entries(cleaned)) {
    if (!RESUME_NOTE_ID.test(id) || !videos || typeof videos !== "object") continue;
    const kept = {};
    for (const [k, v] of Object.entries(videos)) {
      if (!cleanResumeKey(k)) continue;
      if (id === note && k === video) {
        touched = true;
        if (!value) continue;           // removed: the video restarts
        kept[k] = value;
        continue;
      }
      const s = cleanResumeSeconds(v);
      if (s) kept[k] = s;
    }
    if (Object.keys(kept).length) out[id] = kept;
  }
  if (value && !touched && RESUME_NOTE_ID.test(note) && video) {
    (out[note] ||= {})[video] = value;
  }
  return boundResumeTable(out);
}

/** The table with one note's whole table gone (trash emptied, deleted for good); same keys. */
function withoutNotePositions(table, noteId) {
  const out = {};
  const note = String(noteId || "");
  if (!table || typeof table !== "object" || Array.isArray(table)) return out;
  for (const [id, videos] of Object.entries(table)) {
    if (id === note) continue;
    const kept = {};
    for (const [k, v] of Object.entries(videos || {})) {
      if (!cleanResumeKey(k)) continue;
      const s = cleanResumeSeconds(v);
      if (s) kept[k] = s;
    }
    if (Object.keys(kept).length) out[id] = kept;
  }
  return out;
}

/** What the sheet can build a position from: the provider id of a player source, else its address. */
function resumeKeyForSource(src) {
  const id = /\/embed\/([A-Za-z0-9_-]{11})(?:[?&]|$)/.exec(String(src || ""));
  if (id) return "youtube:" + id[1];
  const params = /[?&](channel|video)=([^&]+)/.exec(String(src || ""));
  if (params) {
    const value = params[2].replace(/^v/, "");
    return params[1] === "channel" ? "twitch:channel=" + value : "twitch:video=" + value;
  }
  return cleanResumeKey(src);
}

/* Published the same way every other Notes part is: the module loader sees this file in the full pack,
 * `build-standalone.cjs` embeds it in the standalone bundle, and the plain window handle is the floor
 * for a minimal host (a test window, a damaged pack). The file is loaded ONCE, so the two must be the
 * same object: `ZentralNotes.uc.js` reads either. */
const api = {
  RESUME_MAX_ENTRIES,
  RESUME_MAX_SECONDS,
  RESUME_NOTE_ID,
  cleanResumeSeconds,
  cleanResumeKey,
  cleanResumeTable,
  resumeSeconds,
  withResumePosition,
  withoutNotePositions,
  resumeKeyForSource,
};

if (typeof module === "object" && module.exports) module.exports = api;
if (typeof window !== "undefined") window.ZentralNotesResume = api;
if (typeof window !== "undefined" && window.ZentralModuleLoader?.define)
  window.ZentralModuleLoader.define("notes-resume", () => api);
