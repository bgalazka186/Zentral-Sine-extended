"use strict";
/* tools/console/trash-probe.js is pasted into the Browser Console by the owner to find out whether Zen can reach the
 * Windows Recycle Bin (Gecko has no API for it; Notes plans to call shell32!SHFileOperationW through js-ctypes).
 * Real Zen cannot run here, so the probe is replayed against a fake ctypes + shell32: the struct layout, the flags,
 * the double-NUL pFrom list, the "no Recycle Bin, no call" guard and the clipboard copy are all checked. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const src = fs.readFileSync(path.join(__dirname, "..", "tools/console/trash-probe.js"), "utf8");
let passed = 0;
const test = async (name, fn) => { await fn(); passed++; console.log("ok -", name); };

const SIZES = { voidptr_t: 8, "wchar_t.ptr": 8, uint32_t: 4, uint16_t: 2, int32_t: 4, uint64_t: 8 };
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
    wchar_t: {
      t: "wchar_t", ptr: { t: "wchar_t.ptr" },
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
      "@mozilla.org/widget/clipboardhelper;1": { getService: () => ({ copyString: (text) => clipboard.push(text) }) },
      "@mozilla.org/file/local;1": { createInstance: () => ({ reveal() {}, launch() {} }) },
    },
    Ci: { nsIClipboardHelper: "clipboard", nsIFile: "file" },
    console: { log: (...a) => logs.push(a.join(" ")) },
  };
  if (ctypesSource === "global") sandbox.ctypes = C;
  return { sandbox, files, bin, calls, clipboard, logs };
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

  console.log(`${passed} trash probe tests passed`);
})().catch((error) => { console.error(error); process.exitCode = 1; });
