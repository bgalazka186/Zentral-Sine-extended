"use strict";
/* tools/console/trash-probe.js is pasted into the Browser Console by the owner to find out whether Zen can reach the
 * Windows Recycle Bin (Gecko has no API for it; Notes plans to call shell32!SHFileOperationW through js-ctypes).
 * Real Zen cannot run here, so the probe is replayed against a fake ctypes + shell32: the struct layout, the flags,
 * the double-NUL pFrom list, the "no Recycle Bin, no call" guard and the clipboard copy are all checked. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { readNotesSource } = require("./helpers/read-notes-source.cjs");
const src = fs.readFileSync(path.join(__dirname, "..", "tools/console/trash-probe.js"), "utf8");
let passed = 0;
const test = async (name, fn) => { await fn(); passed++; console.log("ok -", name); };

const SIZES = { voidptr_t: 8, "char16_t.ptr": 8, uint32_t: 4, uint16_t: 2, int32_t: 4, uint64_t: 8 };
// Natural alignment on x64, the layout the real SHFILEOPSTRUCTW / SHQUERYRBINFO have.
function sizeof(fields) {
  let off = 0, align = 1;
  for (const field of fields) {
    const key = Object.values(field)[0].t;
    const size = SIZES[key];
    assert.ok(size, "the probe must not use an unknown ctypes type: " + key);
    off = Math.ceil(off / size) * size + size;
    align = Math.max(align, size);
  }
  return Math.ceil(off / align) * align;
}
const decode = (a) => { let s = ""; for (let i = 0; i < a.length && a[i]; i++) s += String.fromCharCode(a[i]); return s; };

function world({ os = "WINNT", recycleHr = 0, trashCode = 0, ctypesSource = "module" } = {}) {
  const files = new Map(), bin = [], calls = [], clipboard = [], logs = [];
  const C = {
    voidptr_t: { t: "voidptr_t" }, uint32_t: { t: "uint32_t" }, uint16_t: { t: "uint16_t" }, int32_t: { t: "int32_t" },
    uint64_t: { t: "uint64_t" }, int: { t: "int" }, winapi_abi: "winapi",
    // Only what js-ctypes really has. It has NO wchar_t (mozilla-firefox/firefox, js/src/ctypes/typedefs.h):
    // a Windows wide string is char16_t, so a fake that offered wchar_t would hide a call that fails in Zen.
    char16_t: {
      t: "char16_t", ptr: { t: "char16_t.ptr" },
      array: (n) => () => { const a = { length: n }; for (let i = 0; i < n; i++) a[i] = 0; return a; },
    },
    StructType: (name, fields) => {
      const T = function () { for (const f of fields) this[Object.keys(f)[0]] = undefined; };
      T.size = sizeof(fields); T.ptr = { t: name + ".ptr" };
      T.prototype.address = function () { return { struct: name, self: this }; };
      return T;
    },
    open: (dll) => ({
      declare: (name, abi, ret, ...args) => (...params) => {
        calls.push({ name, abi, ret: ret.t, args: args.map((a) => a.t), params });
        if (name === "SHQueryRecycleBinW") {
          const info = params[1].self;
          if (recycleHr !== 0) return recycleHr;
          info.i64NumItems = bin.length; info.i64Size = 4096 * bin.length;
          return 0;
        }
        const op = params[0].self;
        if (trashCode !== 0) return trashCode;
        for (const p of decode(op.pFrom).split("\0")) if (files.delete(p.replace(/\\/g, "/")) || files.delete(p)) bin.push(p);
        op.fAnyOperationsAborted = 0;
        return 0;
      },
      close: () => {},
    }),
  };
  // ctypesSource: "module" = resource://gre/modules/ctypes.sys.mjs (every current build), "global" = the bare global
  // of older builds, "none" = neither (the probe must then test nothing at all).
  const sandbox = {
    ChromeUtils: {
      importESModule: (uri) => {
        if (uri !== "resource://gre/modules/ctypes.sys.mjs") throw new Error("no such module: " + uri);
        if (ctypesSource !== "module") throw new Error("ctypes module missing");
        return { ctypes: C };
      },
    },
    Services: { appinfo: { OS: os, version: "1.25b" } },
    IOUtils: { writeUTF8: async (p, text) => { files.set(p, text); }, exists: async (p) => files.has(p) },
    PathUtils: { tempDir: "C:\\Users\\owner\\AppData\\Local\\Temp", join: (...parts) => parts.join("\\") },
    Cc: {
      "@mozilla.org/widget/clipboardhelper;1": { getService: () => ({ copyString: (text) => clipboard.push(require('./helpers/diagnostic-report.cjs').reportOutput(text)) }) },
      "@mozilla.org/file/local;1": { createInstance: () => ({ reveal() {}, launch() {} }) },
    },
    Ci: { nsIClipboardHelper: "clipboard", nsIFile: "file" },
    console: { log: (...a) => logs.push(a.join(" ")) },
  };
  if (ctypesSource === "global") sandbox.ctypes = C;
  return { sandbox, files, bin, calls, clipboard, logs, C };
}

async function run(opts) {
  const w = world(opts);
  const message = await vm.runInNewContext(src, w.sandbox);
  assert.equal(w.logs.length, 1, "the probe prints its report exactly once");
  const report = JSON.parse(w.logs[0].slice(w.logs[0].indexOf("{")));
  return { ...w, message, report };
}

(async () => {
  await test("Windows with a Recycle Bin: the probe file really goes to the Recycle Bin and the report is copied", async () => {
    const { report, message, clipboard, calls, bin, files } = await run({});
    assert.equal(report.os, "WINNT");
    assert.deepEqual(report.ctypes, { global: "undefined", module: "object" }, "current builds expose ctypes as a module, not a global");
    assert.deepEqual(report.nsIFile, { reveal: "function", launch: "function", moveToTrash: "undefined" }, "nsIFile has no moveToTrash");
    assert.equal(report.ioUtils.moveToTrash, "undefined");
    assert.deepEqual(report.structSize, { SHFILEOPSTRUCTW: 56, SHQUERYRBINFO: 24 }, "the declared structs have the documented x64 layout");
    assert.equal(report.drive, "C:\\");
    assert.equal(report.recycleBinBefore.hr, 0);
    assert.equal(report.endToEnd.existedBefore, true);
    assert.equal(report.endToEnd.existsAfter, false);
    assert.equal(report.endToEnd.verdict, "moved to the Recycle Bin");
    assert.deepEqual([report.endToEnd.recycleBinItemsBefore, report.endToEnd.recycleBinItemsAfter], [0, 1]);
    assert.equal(bin.length, 1);
    assert.equal(files.size, 0);
    assert.match(message, /copied to the clipboard/);
    assert.equal(clipboard.length, 1);
    assert.ok(clipboard[0].startsWith("ZENTRAL TRASH PROBE\n{"));
    assert.deepEqual(JSON.parse(clipboard[0].slice(clipboard[0].indexOf("{"))), report);
    // The exact request the shipped action will send.
    const op = calls.find((c) => c.name === "SHFileOperationW");
    assert.deepEqual(op.args, ["SHFILEOPSTRUCTW.ptr"]);
    assert.equal(op.abi, "winapi");
    assert.equal(op.params[0].self.wFunc, 0x3, "FO_DELETE");
    assert.equal(op.params[0].self.fFlags, 0x454, "FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOF_NOERRORUI");
    const from = op.params[0].self.pFrom;
    const target = report.endToEnd.file.replace(/\//g, "\\");
    assert.equal(decode(from), target);
    assert.equal(from.length, target.length + 2, "pFrom is double-NUL terminated");
    assert.deepEqual([from[target.length], from[target.length + 1]], [0, 0]);
    assert.deepEqual(calls.map((c) => c.name), ["SHQueryRecycleBinW", "SHFileOperationW", "SHQueryRecycleBinW"]);
  });

  await test("no Recycle Bin on the drive: nothing is written and nothing is deleted", async () => {
    const { report, files, calls } = await run({ recycleHr: -2147024893 });
    assert.match(report.skipped, /^no Recycle Bin on C:\\/);
    assert.equal(report.endToEnd, undefined);
    assert.equal(files.size, 0);
    assert.equal(calls.some((c) => c.name === "SHFileOperationW"), false, "FOF_ALLOWUNDO without a Recycle Bin would delete for good");
  });

  await test("the shell refuses (a sharing violation): the file stays and the code is reported", async () => {
    const { report, files } = await run({ trashCode: 32 });
    assert.equal(report.endToEnd.result.code, 32, "ERROR_SHARING_VIOLATION");
    assert.equal(report.endToEnd.existsAfter, true);
    assert.equal(report.endToEnd.verdict, "SHFileOperationW returned 32");
    assert.equal(files.size, 1);
  });

  await test("an older build with the bare ctypes global is used as it is", async () => {
    const { report, bin } = await run({ ctypesSource: "global" });
    assert.deepEqual(report.ctypes, { global: "object", module: "error" }, "the module is not there, so its import failed");
    assert.equal(report.endToEnd.verdict, "moved to the Recycle Bin");
    assert.equal(bin.length, 1);
  });

  await test("no ctypes at all (module and global): the probe says so and touches nothing", async () => {
    const { report, files, calls } = await run({ ctypesSource: "none" });
    assert.deepEqual(report.ctypes, { global: "undefined", module: "error" });
    assert.match(report.skipped, /no ctypes or not Windows/);
    assert.equal(files.size, 0);
    assert.equal(calls.length, 0);
  });

  await test("not Windows: the probe reports what it found and tests nothing", async () => {
    const { report, files, calls } = await run({ os: "Darwin" });
    assert.equal(report.os, "Darwin");
    assert.match(report.skipped, /nothing was tested/);
    assert.equal(files.size, 0);
    assert.equal(calls.length, 0);
  });

  // ---- the shipped action itself (additional/notes/ZentralNotes.uc.js), cut out and run against the same fake ----
  const NOTES = readNotesSource(); // the shared reader: main file + chunks after the lazy-load split
  const slice = (from, to) => {
    const a = NOTES.indexOf(from), b = NOTES.indexOf(to, a);
    assert.ok(a > 0 && b > a, "the shipped source still has: " + from);
    return NOTES.slice(a, b);
  };
  const SHELL_SOURCE = slice("      let winShell = null;", "      const systemTrash = ");
  const plain = (value) => JSON.parse(JSON.stringify(value));
  function notesWorld({ platform = "Win32", ...opts } = {}) {
    const w = world(opts);
    const warns = [];
    const sandbox = { navigator: { platform }, ChromeUtils: w.sandbox.ChromeUtils, warn: (...a) => warns.push(a.map(String).join(" ")), console };
    if (opts.ctypesSource === "global") sandbox.ctypes = w.C;
    vm.createContext(sandbox);
    vm.runInContext(
      slice("    function windowsDriveOf(path) {", "    // SHFileOperationW wants Windows paths") +
      slice("    const windowsTrashFrom = ", "\n") +
      slice("    const WINDOWS_TRASH = ", "\n") +
      SHELL_SOURCE +
      "\nthis.windowsShell = windowsShell;",
      sandbox,
    );
    return { ...w, warns, shell: () => vm.runInContext("windowsShell()", sandbox) };
  }

  await test("the shipped action builds its shell with real js-ctypes types and sends the documented request", async () => {
    const w = notesWorld({});
    const shell = w.shell();
    assert.deepEqual(w.warns, [], "nothing is reported: the shell is built");
    assert.ok(shell, "Windows gets a shell");
    assert.equal(shell.available(["C:\\profile\\zentral-notes\\A.n1.md"]), true);
    assert.equal(shell.available(["C:\\profile\\zentral-notes\\A.n1.md", "\\\\server\\share\\B.n2.md"]), false, "a UNC path has no Recycle Bin of its own");
    const path = "C:\\profile\\zentral-notes\\A.n1.md";
    assert.deepEqual(plain(shell.trash([path])), { code: 0, aborted: 0 }); // plain(): the value was made in the vm realm
    const op = w.calls.find((c) => c.name === "SHFileOperationW").params[0].self;
    assert.equal(op.wFunc, 0x3, "FO_DELETE");
    assert.equal(op.fFlags, 0x454, "FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOF_NOERRORUI");
    assert.equal(op.pTo, null);
    assert.equal(decode(op.pFrom), path);
    assert.equal(op.pFrom.length, path.length + 2, "pFrom is double-NUL terminated");
    // One query (the plain path); the UNC path is refused before any shell call, then the one delete.
    assert.deepEqual(w.calls.map((c) => c.name), ["SHQueryRecycleBinW", "SHFileOperationW"]);
  });

  await test("the shipped action never calls SHFileOperationW on a drive without a Recycle Bin", async () => {
    const w = notesWorld({ recycleHr: -2147024893 });
    const shell = w.shell();
    assert.ok(shell);
    assert.equal(shell.available(["C:\\profile\\zentral-notes\\A.n1.md"]), false);
    assert.equal(w.calls.some((c) => c.name === "SHFileOperationW"), false, "FOF_ALLOWUNDO without a Recycle Bin would delete for good");
  });

  await test("the shipped action has no shell on other systems and without ctypes", async () => {
    assert.equal(notesWorld({ platform: "Linux" }).shell(), null);
    assert.equal(notesWorld({ platform: "MacIntel" }).shell(), null);
    const none = notesWorld({ ctypesSource: "none" });
    assert.equal(none.shell(), null);
    assert.equal(none.warns.length, 1, "a missing ctypes is reported once per attempt, and nothing is called");
    assert.equal(none.calls.length, 0);
  });

  await test("every ctypes name the probe and the action use exists in js-ctypes", async () => {
    // The type constructors of js-ctypes: mozilla-firefox/firefox, js/src/ctypes/typedefs.h (CTYPES_FOR_EACH_*_TYPE)
    // and js/src/ctypes/CTypes.cpp (voidptr_t, void_t, jschar). There is no wchar_t in either file.
    const TYPES = ["bool", "int8_t", "int16_t", "int32_t", "uint8_t", "uint16_t", "uint32_t", "short", "unsigned_short", "int",
      "unsigned_int", "int64_t", "uint64_t", "long", "unsigned_long", "long_long", "unsigned_long_long", "size_t", "ssize_t",
      "off_t", "intptr_t", "uintptr_t", "float32_t", "float64_t", "float", "double", "char", "signed_char", "unsigned_char",
      "char16_t", "voidptr_t", "void_t", "jschar"];
    const MEMBERS = new Set([...TYPES, "void", "StructType", "ArrayType", "PointerType", "FunctionType", "open", "cast", "getCData",
      "libraryName", "errno", "winapi_abi", "stdcall_abi", "cdecl_abi", "default_abi"]);
    const code = (text) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, ""); // comments say what was used before
    const used = new Set([...code(src).matchAll(/\bK\.(\w+)/g), ...code(SHELL_SOURCE).matchAll(/\bCT\.(\w+)/g)].map((m) => m[1]));
    assert.ok(used.size >= 8, "found " + used.size + " ctypes names");
    assert.deepEqual([...used].filter((name) => !MEMBERS.has(name)).sort(), [], "names js-ctypes does not have");
    assert.equal(used.has("wchar_t"), false, "js-ctypes has no wchar_t; Windows wide strings are char16_t");
    assert.equal(used.has("char16_t"), true, "the wide strings are char16_t");
  });

  console.log(`${passed} trash probe tests passed`);
})().catch((error) => { console.error(error); process.exitCode = 1; });
