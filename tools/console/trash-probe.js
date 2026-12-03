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
  try { Cc["@mozilla.org/widget/clipboardhelper;1"].getService(Ci.nsIClipboardHelper).copyString(text); copied = true; } catch (e) { out.errors.push("clipboard: " + String((e && e.message) || e)); }
  try { if (typeof copy === "function") { copy(text); copied = true; } } catch (_) {}
  console.log(text);
  return copied ? "Report copied to the clipboard (" + text.length + " chars): paste it in the chat." : "Clipboard copy FAILED; copy the report printed above.";
})();
