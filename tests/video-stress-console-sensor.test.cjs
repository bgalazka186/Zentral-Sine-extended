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
  __api({level:'warn', arguments:['[Zentral video] watch queue · private warning', {secret:'private'}]});
  __api({level:'log', arguments:['[Zentral video] not a warning']});
  __api({level:'warn', arguments:['unrelated private warning']});
  __api({level:'warn', arguments:[{toString(){throw Error('must not stringify');}}]});
  __reject({ reason: 'private rejection' });
  return { state: 'pass' }; } }];`);
(async () => {
  let listener, apiListener, removed = 0, apiRemoved = 0, rejectionHandler, rejectionRemoved = 0; const copies = [];
  const apiStorage = { addLogEventListener(fn) { apiListener = fn; }, removeLogEventListener(fn) { if (fn === apiListener) apiRemoved++; } };
  const browser = { ZentralRuntime: { rootURI: 'file:///private/zentral/', version: '1.0' },
    addEventListener: (name, fn) => { if (name === 'unhandledrejection') rejectionHandler = fn; },
    removeEventListener: (name, fn) => { if (name === 'unhandledrejection' && fn === rejectionHandler) rejectionRemoved++; } };
  const Services = { appinfo: {version:'1',OS:'Linux'}, scriptSecurityManager: { getSystemPrincipal: () => ({}) }, wm: {getMostRecentWindow: () => browser, getEnumerator: () => { let pending = true; return { hasMoreElements: () => pending, getNext: () => { pending = false; return browser; } }; } },
    console: { registerListener: l => { listener = l; }, unregisterListener: l => { if (l === listener) removed++; } } };
  const context = { window: {}, Services, Ci: {nsIScriptError: {warningFlag: 1, infoFlag: 2}, nsIClipboardHelper: {}, nsIConsoleAPIStorage: {}},
    Cc: {'@mozilla.org/widget/clipboardhelper;1': {getService: () => ({copyString: x => copies.push(x)})}, '@mozilla.org/consoleAPI-storage;1': {getService: () => apiStorage}},
    console: {log() {}}, setTimeout, clearTimeout, Date, Promise, __pasteLog: {restore() {}},
    __emit: event => listener.observe({ ...event, QueryInterface: () => event }), __api: event => apiListener(event), __reject: event => rejectionHandler(event) };
  await vm.runInNewContext(code, context);
  assert.equal(apiRemoved, 1, 'console API listener unregisters at cleanup');
  assert.equal(removed, 1, 'console listener unregisters at cleanup'); assert.equal(rejectionRemoved, 1, 'window event listener unregisters');
  const report = copies[0]; assert.match(report, /zentral-script-errors 1/); assert.match(report, /zentral-video-warnings 1/); assert.match(report, /window-unhandled-rejections 1/);
  assert.match(report, /PROBLEM \[high\] zentral-script-error: 1 vs 0 scenario console/); assert.match(report, /1 problems/); assert.match(report, /console-rejection-coverage-window-only/); assert.match(report, /console-script-coverage-full-root-only/);
  assert.match(report, /zentral-video-console-api-warnings 1/, 'console API warning is counted separately');
  assert.match(report, /console-api-coverage-current-process-only/, 'coverage boundary is stated');
  assert.doesNotMatch(report, /secret canary|outside canary|private|file:\/\//, 'report contains no message or path');
  delete context.Cc['@mozilla.org/consoleAPI-storage;1'];
  const noApi = src.slice(src.indexOf('(async () => {')).replace('const scenarios = parserScenarios();',
    `const scenarios = [{ name: 'empty', run: async () => ({state:'pass'}) }];`);
  await vm.runInNewContext(noApi, context);
  assert.match(copies[1], /console-api-listener-unavailable/, 'unavailable API is labeled');
  assert.doesNotMatch(copies[1], /zentral-video-console-api-warnings 0/, 'missing API cannot claim zero warnings');
  context.Services.console = null;
  browser.addEventListener = () => { throw Error('listener unavailable'); };
  await vm.runInNewContext(noApi, context);
  const unavailableMeasurements = copies[2].split('MEASUREMENTS\n')[1].split('UNRUN SCENARIOS\n')[0];
  assert.match(copies[2], /console-script-listener-unavailable/);
  assert.match(copies[2], /console-window-rejection-listener-unavailable/);
  assert.doesNotMatch(unavailableMeasurements, /zentral-script-errors 0/, 'missing script sensor cannot claim zero errors');
  assert.doesNotMatch(unavailableMeasurements, /zentral-video-warnings 0/, 'missing script sensor cannot claim zero warnings');
  assert.doesNotMatch(unavailableMeasurements, /window-unhandled-rejections 0/, 'missing rejection sensor cannot claim zero rejections');
  context.Services.console = { registerListener() {}, unregisterListener() {} };
  browser.ZentralRuntime.rootURI = undefined;
  await vm.runInNewContext(noApi, context);
  const noRootMeasurements = copies[3].split('MEASUREMENTS\n')[1].split('UNRUN SCENARIOS\n')[0];
  assert.match(noRootMeasurements, /console-zentral-root-unavailable/);
  assert.doesNotMatch(noRootMeasurements, /zentral-script-errors 0/, 'unknown source root cannot claim zero attributed errors');
  assert.match(noRootMeasurements, /zentral-video-warnings 0/, 'independent warning sensor still reports observed zero');
  console.log('VQ-10.5: partial console classification and cleanup passed (fake only)');
})().catch(e => { console.error(e); process.exitCode = 1; });
