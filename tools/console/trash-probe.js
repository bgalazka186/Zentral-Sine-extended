/* Zentral Notes: is the Windows Recycle Bin reachable from Zen?
 *
 * Paste this whole file into the Browser Console (Ctrl+Shift+J). It only READS the environment, then does one real
 * end-to-end test: it writes a small text file into the Windows temp folder, sends it to the Recycle Bin through the
 * same call Notes will use (shell32!SHFileOperationW via js-ctypes, FO_DELETE + FOF_ALLOWUNDO) and checks that the
 * file is gone and that the Recycle Bin count went up. The probe file stays in the Recycle Bin (empty it whenever).
 *
 * js-ctypes is not a global any more: it is the `ctypes` export of resource://gre/modules/ctypes.sys.mjs.
 *
 * The report is copied to the clipboard on its own and printed below; paste it back in the chat.
 * Nothing else is touched: no note, no setting, no profile file.
 */

/* zentral-clipboard-prelude:start
 *
 * Pasted at the top of every console tool in this folder, so a run copies itself without anyone selecting text.
 *
 * Why it exists: the two things that used to get lost were the printed *warnings* and the *errors*. A probe that throws
 * never reaches its own clipboard call, and a line printed with console.warn never entered a report at all. So this
 * records every console line from the moment it is installed, and copies when the console has been quiet for a moment —
 * a tool that answers with `return` inside an IIFE, or from a `setTimeout` after 10 s, both end the same way: quiet, then
 * a copy that contains the whole run.
 *
 * It is inlined verbatim into each tool by tools/apply-console-clipboard.cjs (which is also how `--check` proves the
 * copies have not drifted), and tests/console-clipboard-prelude.test.cjs replays it against a fake console: the original
 * output still goes out, warn/error are recorded, a thrown error still copies, and the wrapper is removed afterwards.
 *
 * It never changes behaviour: no preference, no file, no DOM. If the clipboard is unavailable it says so in one line and
 * the recording is printed instead.
 */
var __zentralAutoClipboard = function (options) {
  const opts = options || {};
  const lines = [];
  const original = { log: console.log, warn: console.warn, error: console.error, info: console.info };
  // WHICH BUILD MEASURED THIS. The first SponsorBlock reports could not say which build was running or which embed flags it had,
  // and a report that does not name its build cannot be compared with the next one. One line, every field optional, nothing
  // personal: the Zentral version, the video build, the browser name and version. Anything that cannot be read is simply left out.
  const identityLine = () => {
    const pick = (fn) => { try { const v = fn(); return v === undefined || v === null || v === "" ? null : String(v); } catch (_) { return null; } };
    // (a named function, not an IIFE: tests locate a probe's own code by the first IIFE in the file)
    function currentWindow() {
      try { return Services.wm.getMostRecentBrowserWindow() || (typeof window !== "undefined" ? window : null); }
      catch (_) { return typeof window !== "undefined" ? window : null; }
    }
    const win = currentWindow();
    const parts = [];
    const zentral = pick(() => win.ZentralRuntime.version);
    const video = pick(() => win.ZentralVideoPreview.diagnostics().build);
    const browser = pick(() => Services.appinfo.name + " " + Services.appinfo.version);
    if (zentral) parts.push("Zentral " + zentral);
    if (video) parts.push("video " + video);
    if (browser) parts.push(browser);
    return "[zentral build] " + (parts.join(" · ") || "unknown (not run in a browser window)");
  };
  const toText = (value) => {
    if (typeof value === "string") return value;
    // Not `instanceof Error`: an error thrown by another realm (a panel's content process, a frame script) fails that
    // test and used to be recorded as "{}" — which is exactly the line that must survive.
    if (value && typeof value === "object" && typeof value.message === "string" &&
        (typeof value.name === "string" || typeof value.stack === "string"))
      return (value.name || "Error") + ": " + value.message;
    try {
      const json = JSON.stringify(value);
      return json === undefined ? String(value) : json;
    } catch (_) {
      return String(value);
    }
  };
  // "Zentral diagnostic report v1" (docs/DIAGNOSTICS.md): header, build line, `== Title ==` sections of `key: value`
  // lines, one final RESULT line. Every output line gets a key, so stripping the key gives the original text back.
  const formatReport = (entries, result) => ["Zentral diagnostic report v1", identityLine(), "", "== Run ==",
    "copied: " + new Date().toISOString(), "lines: " + entries.length, "", "== Output ==", ...entries, "", "RESULT: " + result].join("\n");
  const keyed = (key, text) => String(text).split("\n").map((line) => key + ": " + line);
  const verdict = (text, fallback) => {
    const found = String(text).match(/^RESULT\b[:\s-]*.*$/gm);
    return found ? found[found.length - 1].replace(/^RESULT\b[:\s-]*/, "") : fallback;
  };
  let failed = false;
  const recordedReport = () => {
    const entries = [];
    const count = { error: 0, warn: 0 };
    for (const line of lines) {
      const level = /^\[(warn|error|info)\] /.exec(line);
      if (level && level[1] !== "info") count[level[1]] += 1;
      entries.push(...keyed(level ? level[1] : "log", level ? line.slice(level[0].length) : line));
    }
    return formatReport(entries, failed ? "stopped by an uncaught error" :
      verdict(lines.join("\n"), "finished, " + count.error + " error line(s), " + count.warn + " warning line(s)"));
  };
  let quiet = null;
  let copied = false;
  let dirty = false;
  const copy = (exact) => {
    // A header, because the owner pastes this into a chat next to other reports: it says which run and how big it is.
    // `exact` is for the tools whose copy is consumed by their own tests (a JSON report, a one-line RESULT): those get
    // the recording when it carries nothing but their own output, and the clipboard text they wrote themselves
    // otherwise — so an improvement for a person never changes what a test reads.
    const recorded = lines.join("\n");
    const text = exact === true ? recorded : recordedReport();
    if (!recorded.trim()) return false;
    try {
      Cc["@mozilla.org/widget/clipboardhelper;1"].getService(Ci.nsIClipboardHelper).copyString(text);
      return true;
    } catch (_) {}
    try {
      if (typeof navigator !== "undefined" && navigator?.clipboard?.writeText) {
        navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) {}
    return false;
  };
  const restore = () => {
    for (const name of Object.keys(original)) console[name] = original[name];
  };
  const finish = () => {
    if (quiet === null) return false; // already finished and restored
    clearTimeout(quiet);
    quiet = null;
    copied = true;
    const ok = copy();
    restore();
    original.log.call(console,
      ok
        ? "[clipboard] " + lines.length + " console line(s) copied — paste them in the chat."
        : "[clipboard] could not copy; the report is printed above.");
    return ok;
  };
  // One copy per quiet period, not per line: a MutationObserver dump of 300 lines must not write the clipboard 300
  // times. The timer is armed by a *new line*, never by itself — an always-armed timer keeps a node replay of this
  // file alive forever, which is how the first version of this block made every harness time out at 600 s.
  // `hold()` is for a tool that prints setup lines and then waits for a person: nothing is copied while held (the window
  // would fill the clipboard with instructions), and `release()` arms the copy for the next quiet period. It is opt-in,
  // so every existing tool keeps the old behaviour exactly.
  let held = false;
  const arm = () => {
    dirty = true;
    if (opts.quiet === false) return; // a tool that finishes by hand (read-only, no timer of its own)
    // A host without timers (a replay in a sandbox, an older console) must not turn the prelude into the crash it is
    // supposed to report: without a timer there is simply no automatic copy, and `finish()` still works.
    if (typeof setTimeout !== "function") return;
    if (quiet !== null && typeof clearTimeout === "function") clearTimeout(quiet);
    quiet = setTimeout(function () {
      quiet = null;
      if (held) return;
      if (!dirty || !lines.length) return;
      // NOTE: `dirty` stays true. The next console line re-arms another copy anyway, so leaving it set costs nothing and
      // removes a silent failure: this used to clear it, and a tool that prints, waits for the owner, and prints again
      // (the fullscreen probe runs three phases minutes apart) copied its INSTALL lines 1.2 s in and could never copy
      // again — `[zentral console report] 4 line(s)` and no report. One copy per quiet period is still what happens; a
      // quiet period is only ever ended by a new line.
      // `exact: true` is for the tools whose clipboard text their own test parses as JSON: the recording *is* their
      // report (they print exactly one thing), so the header is left off and the bytes stay what the test expects.
      // `passive` is for a tool that already copies its own formatted report and appends `__pasteLog.lines` to it: the
      // prelude records, and never overwrites that copy with the recording.
      const ok = opts.passive === true ? false : copy(opts.exact === true);
      if (ok) {
        copied = true;
        if (opts.onCopied) { try { opts.onCopied(lines.join("\n")); } catch (_) {} }
        // Say it, or the owner has no way to know whether the clipboard is current. Not recorded, because it is a
        // statement about the copy, not part of the report. Still installed: the next line arms another copy, so the
        // last copy of a run is the complete one.
        original.log.call(console, "[clipboard] " + lines.length + " console line(s) copied — paste them in the chat.");
      }
    }, opts.quietMs || 1200);
  };
  for (const name of Object.keys(original)) {
    console[name] = function (...args) {
      // Cap the recording at the NEWEST 600 lines: a person reads this, and the report is the last thing a probe
      // prints — dropping the tail would drop the answer and keep the setup noise.
      lines.push((name === "log" ? "" : "[" + name + "] ") + args.map(toText).join(" "));
      if (lines.length > 600) lines.splice(0, lines.length - 600);
      arm();
      return original[name].apply(console, args);
    };
  }
  // A thrown error is the case that used to lose everything: copy first, then let it propagate as usual.
  try {
    if (typeof addEventListener === "function") {
      addEventListener("error", () => { failed = true; finish(); });
      addEventListener("unhandledrejection", () => { failed = true; finish(); });
    }
  } catch (_) {}
  arm();
  return { finish, copy, restore, lines, get copied() { return copied; },
    // For a tool that copies its own report: the same format, its text under `out:`.
    format(report) { return formatReport(keyed("out", report), verdict(report, "see the output above")); },
    // Copy the recording RIGHT NOW. For a tool that prints setup lines, waits for a person, then prints a report: the
    // automatic copy cannot know which moment is the report, but the tool does. Deterministic, no timers involved.
    copyNow() {
      if (!lines.length) return false;
      const ok = copy(opts.exact === true);
      if (ok) copied = true;
      original.log.call(console, ok
        ? "[clipboard] " + lines.length + " console line(s) copied — paste them in the chat."
        : "[clipboard] could not copy; the report is printed above.");
      return ok;
    },
    hold(reason) { held = true; return true; },
    // Releasing re-arms a copy: the next quiet period after this point copies.
    release() { held = false; arm(); return true; },
    get held() { return held; } };
};
/* zentral-clipboard-prelude:end */
var __pasteLog = __zentralAutoClipboard();
(async () => {
  const out = { errors: [] };
  const guard = (name, fn) => { try { return fn(); } catch (e) { out.errors.push(name + ": " + String((e && e.message) || e)); return null; } };

  out.os = guard("appinfo.OS", () => Services.appinfo.OS);
  out.version = guard("appinfo.version", () => Services.appinfo.version);
  out.tempDir = guard("PathUtils.tempDir", () => PathUtils.tempDir);
  out.ioUtils = guard("IOUtils", () => ({ remove: typeof IOUtils.remove, moveToTrash: typeof IOUtils.moveToTrash }));
  out.nsIFile = guard("nsIFile", () => {
    const f = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
    return { reveal: typeof f.reveal, launch: typeof f.launch, moveToTrash: typeof f.moveToTrash };
  });
  // The bare global (older browsers) first, then the module every current build ships.
  const globalCtypes = guard("typeof ctypes", () => typeof ctypes);
  const moduleCtypes = guard("ctypes.sys.mjs", () => typeof ChromeUtils.importESModule("resource://gre/modules/ctypes.sys.mjs")?.ctypes);
  out.ctypes = { global: globalCtypes ?? "error", module: moduleCtypes ?? "error" };
  const C = guard("load ctypes", () => {
    if (globalCtypes === "object") return ctypes;
    const mod = ChromeUtils.importESModule("resource://gre/modules/ctypes.sys.mjs");
    return mod && typeof mod.ctypes === "object" ? mod.ctypes : null;
  });

  // ---- the two shell calls Notes needs -------------------------------------------------------------------
  // SHFILEOPSTRUCTW (shellapi.h): HWND, UINT, LPCWSTR, LPCWSTR, FILEOP_FLAGS(WORD), BOOL, LPVOID, LPCWSTR.
  // Windows wchar_t is 16 bits wide and js-ctypes has no wchar_t at all (js/src/ctypes/typedefs.h), so every LPCWSTR
  // is char16_t.ptr. (The first probe asked for a wchar_t type; Zen 1.25b has none: "wchar_t is undefined".)
  const FO_DELETE = 0x3, FOF_ALLOWUNDO = 0x40, FOF_NOCONFIRMATION = 0x10, FOF_SILENT = 0x4, FOF_NOERRORUI = 0x400;
  const build = (K) => {
    const SHFILEOPSTRUCTW = K.StructType("SHFILEOPSTRUCTW", [
      { hWnd: K.voidptr_t },
      { wFunc: K.uint32_t },
      { pFrom: K.char16_t.ptr },
      { pTo: K.char16_t.ptr },
      { fFlags: K.uint16_t },
      { fAnyOperationsAborted: K.int32_t },
      { hNameMappings: K.voidptr_t },
      { lpszProgressTitle: K.char16_t.ptr },
    ]);
    const SHQUERYRBINFO = K.StructType("SHQUERYRBINFO", [
      { cbSize: K.uint32_t },
      { i64Size: K.uint64_t },
      { i64NumItems: K.uint64_t },
    ]);
    const shell32 = K.open("shell32.dll");
    return {
      SHFILEOPSTRUCTW, SHQUERYRBINFO, shell32,
      SHFileOperationW: shell32.declare("SHFileOperationW", K.winapi_abi, K.int, SHFILEOPSTRUCTW.ptr),
      SHQueryRecycleBinW: shell32.declare("SHQueryRecycleBinW", K.winapi_abi, K.int32_t, K.char16_t.ptr, SHQUERYRBINFO.ptr),
    };
  };
  // A NUL-terminated wide string; pFrom needs a second NUL, so callers pass +2.
  const wstr = (K, s, extra = 1) => {
    const a = K.char16_t.array(s.length + extra)();
    for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
    for (let i = s.length; i < s.length + extra; i++) a[i] = 0;
    return a;
  };
  const winPath = (p) => String(p).replace(/\//g, "\\");
  const driveOf = (p) => { const m = /^([A-Za-z]:)[\\/]/.exec(winPath(p)); return m ? m[1] + "\\" : ""; };
  const recycleBin = (lib, root) => {
    const info = new lib.SHQUERYRBINFO();
    info.cbSize = lib.SHQUERYRBINFO.size;
    const hr = lib.SHQueryRecycleBinW(wstr(C, root), info.address());
    return { hr, items: Number(String(info.i64NumItems)), bytes: Number(String(info.i64Size)) };
  };
  const trash = (lib, paths) => {
    const from = wstr(C, paths.map(winPath).join("\0"), 2);
    const op = new lib.SHFILEOPSTRUCTW();
    op.hWnd = null; op.wFunc = FO_DELETE; op.pFrom = from; op.pTo = null;
    op.fFlags = FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOF_NOERRORUI;
    op.fAnyOperationsAborted = 0; op.hNameMappings = null; op.lpszProgressTitle = null;
    const code = lib.SHFileOperationW(op.address());
    return { code, aborted: Number(op.fAnyOperationsAborted) };
  };

  if (C && out.os === "WINNT") {
    const lib = guard("ctypes/shell32", () => build(C));
    if (lib) {
      out.structSize = { SHFILEOPSTRUCTW: lib.SHFILEOPSTRUCTW.size, SHQUERYRBINFO: lib.SHQUERYRBINFO.size };
      const root = driveOf(out.tempDir || "");
      out.drive = root;
      out.recycleBinBefore = guard("SHQueryRecycleBinW", () => recycleBin(lib, root));
      // One real file, nothing else. Without a Recycle Bin on this drive FOF_ALLOWUNDO would delete for good, so the
      // test is not run there: the shipped action refuses in the same situation.
      const binReady = Boolean(out.recycleBinBefore && out.recycleBinBefore.hr === 0);
      const probe = binReady ? guard("write probe file", () => PathUtils.join(PathUtils.tempDir, "zentral-trash-probe-" + Date.now() + ".txt")) : null;
      if (!binReady) out.skipped = "no Recycle Bin on " + root + " (SHQueryRecycleBinW returned " + (out.recycleBinBefore ? out.recycleBinBefore.hr : "nothing") + ")";
      if (probe) {
        await IOUtils.writeUTF8(probe, "Zentral Notes trash probe " + new Date().toISOString() + "\n");
        const existed = await IOUtils.exists(probe);
        const bin = out.recycleBinBefore.items;
        const res = guard("SHFileOperationW", () => trash(lib, [probe]));
        const existsAfter = await IOUtils.exists(probe);
        const after = guard("SHQueryRecycleBinW after", () => recycleBin(lib, root));
        out.endToEnd = {
          file: probe, existedBefore: existed, result: res, existsAfter,
          recycleBinItemsBefore: bin, recycleBinItemsAfter: after ? after.items : null,
          verdict: !res ? "call failed" : res.code !== 0 ? "SHFileOperationW returned " + res.code
            : existsAfter ? "the file is still there" : after && after.items > bin ? "moved to the Recycle Bin" : "file gone, Recycle Bin count unchanged",
        };
      }
      try { lib.shell32.close(); } catch (_) {}
    }
  } else {
    out.skipped = "no ctypes or not Windows: nothing was tested end to end";
  }

  const text = "ZENTRAL TRASH PROBE\n" + JSON.stringify(out, null, 2);
  let copied = false;
  try { Cc["@mozilla.org/widget/clipboardhelper;1"].getService(Ci.nsIClipboardHelper).copyString(typeof __pasteLog?.format === "function" ? __pasteLog.format(text) : text); copied = true; } catch (e) { out.errors.push("clipboard: " + String((e && e.message) || e)); }
  try { if (typeof copy === "function") { copy(text); copied = true; } } catch (_) {}
  console.log(text);
  return copied ? "Report copied to the clipboard (" + text.length + " chars): paste it in the chat." : "Clipboard copy FAILED; copy the report printed above.";
})();
