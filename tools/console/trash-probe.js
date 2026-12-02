/* Zentral Notes: is the Windows Recycle Bin reachable from Zen?
 *
 * Paste this whole file into the Browser Console (Ctrl+Shift+J). It only READS the environment, then does one real
 * end-to-end test: it writes a small text file into the Windows temp folder, sends it to the Recycle Bin through the
 * same call Notes will use (shell32!SHFileOperationW via js-ctypes, FO_DELETE + FOF_ALLOWUNDO) and checks that the
 * file is gone and that the Recycle Bin count went up. The probe file stays in the Recycle Bin (empty it whenever).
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
  out.ctypes = typeof ctypes;
  out.ioUtils = guard("IOUtils", () => ({ remove: typeof IOUtils.remove, moveToTrash: typeof IOUtils.moveToTrash }));
  out.nsIFile = guard("nsIFile", () => {
    const f = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
    return { reveal: typeof f.reveal, launch: typeof f.launch, moveToTrash: typeof f.moveToTrash };
  });

  // ---- the two shell calls Notes needs -------------------------------------------------------------------
  // SHFILEOPSTRUCTW (shellapi.h): HWND, UINT, LPCWSTR, LPCWSTR, FILEOP_FLAGS(WORD), BOOL, LPVOID, LPCWSTR.
  const FO_DELETE = 0x3, FOF_ALLOWUNDO = 0x40, FOF_NOCONFIRMATION = 0x10, FOF_SILENT = 0x4, FOF_NOERRORUI = 0x400;
  const build = (C) => {
    const SHFILEOPSTRUCTW = C.StructType("SHFILEOPSTRUCTW", [
      { hWnd: C.voidptr_t },
      { wFunc: C.uint32_t },
      { pFrom: C.wchar_t.ptr },
      { pTo: C.wchar_t.ptr },
      { fFlags: C.uint16_t },
      { fAnyOperationsAborted: C.int32_t },
      { hNameMappings: C.voidptr_t },
      { lpszProgressTitle: C.wchar_t.ptr },
    ]);
    const SHQUERYRBINFO = C.StructType("SHQUERYRBINFO", [
      { cbSize: C.uint32_t },
      { i64Size: C.uint64_t },
      { i64NumItems: C.uint64_t },
    ]);
    const shell32 = C.open("shell32.dll");
    return {
      SHFILEOPSTRUCTW, SHQUERYRBINFO, shell32,
      SHFileOperationW: shell32.declare("SHFileOperationW", C.winapi_abi, C.int, SHFILEOPSTRUCTW.ptr),
      SHQueryRecycleBinW: shell32.declare("SHQueryRecycleBinW", C.winapi_abi, C.int32_t, C.wchar_t.ptr, SHQUERYRBINFO.ptr),
    };
  };
  // A NUL-terminated wide string; pFrom needs a second NUL, so callers pass +2.
  const wstr = (C, s, extra = 1) => {
    const a = C.wchar_t.array(s.length + extra)();
    for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
    for (let i = s.length; i < s.length + extra; i++) a[i] = 0;
    return a;
  };
  const winPath = (p) => String(p).replace(/\//g, "\\");
  const driveOf = (p) => { const m = /^([A-Za-z]:)[\\/]/.exec(winPath(p)); return m ? m[1] + "\\" : ""; };
  const recycleBin = (lib, root) => {
    const info = new lib.SHQUERYRBINFO();
    info.cbSize = lib.SHQUERYRBINFO.size;
    const hr = lib.SHQueryRecycleBinW(wstr(ctypes, root), info.address());
    return { hr, items: Number(String(info.i64NumItems)), bytes: Number(String(info.i64Size)) };
  };
  const trash = (lib, paths) => {
    const from = wstr(ctypes, paths.map(winPath).join("\0"), 2);
    const op = new lib.SHFILEOPSTRUCTW();
    op.hWnd = null; op.wFunc = FO_DELETE; op.pFrom = from; op.pTo = null;
    op.fFlags = FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOF_NOERRORUI;
    op.fAnyOperationsAborted = 0; op.hNameMappings = null; op.lpszProgressTitle = null;
    const code = lib.SHFileOperationW(op.address());
    return { code, aborted: Number(op.fAnyOperationsAborted) };
  };

  if (typeof ctypes === "object" && out.os === "WINNT") {
    const lib = guard("ctypes/shell32", () => build(ctypes));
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
        const bin = out.recycleBinBefore && out.recycleBinBefore.hr === 0 ? out.recycleBinBefore.items : null;
        const res = guard("SHFileOperationW", () => trash(lib, [probe]));
        const existsAfter = await IOUtils.exists(probe);
        const after = guard("SHQueryRecycleBinW after", () => recycleBin(lib, root));
        out.endToEnd = {
          file: probe, existedBefore: existed, result: res, existsAfter,
          recycleBinItemsBefore: bin, recycleBinItemsAfter: after ? after.items : null,
          verdict: !res ? "call failed" : res.code !== 0 ? "SHFileOperationW returned " + res.code
            : existsAfter ? "the file is still there" : after && bin !== null && after.items > bin ? "moved to the Recycle Bin" : "file gone, Recycle Bin count unchanged",
        };
      }
      try { lib.shell32.close(); } catch (_) {}
    }
  } else {
    out.skipped = "ctypes or Windows missing: nothing was tested end to end";
  }

  const text = "ZENTRAL TRASH PROBE\n" + JSON.stringify(out, null, 2);
  let copied = false;
  try { Cc["@mozilla.org/widget/clipboardhelper;1"].getService(Ci.nsIClipboardHelper).copyString(text); copied = true; } catch (e) { out.errors.push("clipboard: " + String((e && e.message) || e)); }
  try { if (typeof copy === "function") { copy(text); copied = true; } } catch (_) {}
  console.log(text);
  return copied ? "Report copied to the clipboard (" + text.length + " chars): paste it in the chat." : "Clipboard copy FAILED; copy the report printed above.";
})();
