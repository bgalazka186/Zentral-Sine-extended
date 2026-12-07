'use strict';
// VQ-10.5 partial console sensor: fake events only; see halted coverage note.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');
const root = process.env.VQ105_ROOT || path.resolve(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'tools/console/video-stress.js'), 'utf8');
const code = src.slice(src.indexOf('(async () => {')).replace('const scenarios = parserScenarios();', `const scenarios = [{ name: 'emit', run: async () => {
  __emit({ sourceName: 'file:///private/zentral/additional/video/test.js', flags: 0, message: 'secret canary' });
  __emit({ sourceName: 'file:///private/zentral/additional/video/test.js', flags: 1, message: '[Zentral video] secret canary' });
  __emit({ sourceName: 'file:///private/other.js', flags: 0, message: 'outside canary' });
  __emit({ sourceName: 'file:///private/zentral/additional/../outside.js', flags: 0, message: 'outside canary' });
  __reject({ reason: 'private rejection' });
  return { state: 'pass' }; } }];`);
(async () => {
  let listener, removed = 0, rejectionHandler, rejectionRemoved = 0; const copies = [];
  const browser = { ZentralRuntime: { rootURI: 'file:///private/zentral/', version: '1.0' },
    addEventListener: (name, fn) => { if (name === 'unhandledrejection') rejectionHandler = fn; },
    removeEventListener: (name, fn) => { if (name === 'unhandledrejection' && fn === rejectionHandler) rejectionRemoved++; } };
  const Services = { appinfo: {version:'1',OS:'Linux'}, wm: {getMostRecentWindow: () => browser, getEnumerator: () => { let pending = true; return { hasMoreElements: () => pending, getNext: () => { pending = false; return browser; } }; } },
    console: { registerListener: l => { listener = l; }, unregisterListener: l => { if (l === listener) removed++; } } };
  const context = { window: {}, Services, Ci: {nsIScriptError: {warningFlag: 1, infoFlag: 2}, nsIClipboardHelper: {}},
    Cc: {'@mozilla.org/widget/clipboardhelper;1': {getService: () => ({copyString: x => copies.push(x)})}},
    console: {log() {}}, setTimeout, clearTimeout, Date, Promise, __pasteLog: {restore() {}},
    __emit: event => listener.observe({ ...event, QueryInterface: () => event }), __reject: event => rejectionHandler(event) };
  await vm.runInNewContext(code, context);
  assert.equal(removed, 1, 'console listener unregisters at cleanup'); assert.equal(rejectionRemoved, 1, 'window event listener unregisters');
  const report = copies[0]; assert.match(report, /zentral-script-errors 1/); assert.match(report, /zentral-video-warnings 1/); assert.match(report, /window-unhandled-rejections 1/);
  assert.match(report, /PROBLEM \[high\] zentral-script-error: 1 vs 0 scenario console/); assert.match(report, /1 problems/); assert.match(report, /console-rejection-coverage-window-only/); assert.match(report, /console-script-coverage-full-root-only/);
  assert.doesNotMatch(report, /secret canary|outside canary|private|file:\/\//, 'report contains no message or path');
  console.log('VQ-10.5: partial console classification and cleanup passed (fake only)');
})().catch(e => { console.error(e); process.exitCode = 1; });
