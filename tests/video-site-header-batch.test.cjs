'use strict';
// AUD-07 fake-only: count calls and queries through the actual observer callback.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = process.env.AUD07_ROOT || path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'additional/video/ZentralVideoPreview.uc.js'), 'utf8');
const start = source.indexOf('        function syncSiteGroups() {');
const end = source.indexOf('        const onPref =', start);
assert.ok(start >= 0 && end > start, 'site group observer implementation found');
let callback, queries = 0;
const calls = new Map();
const section = { isConnected: true, querySelectorAll(selector) { queries++; assert.match(selector, /:scope/); return headers; } };
const headers = Array.from({ length: 40 }, (_, i) => ({ id: i, parentElement: section }));
class Observer {
  constructor(fn) { callback = fn; }
  observe() {} disconnect() {}
}
const context = { disposed: false, enabled: () => true, clearSiteGroups() {}, forgetSiteSection() {},
  groupObservers: new Map(), document: { querySelectorAll: () => [section] },
  siteSection: '.section', siteHeader: '.header', MutationObserver: Observer,
  decorateSiteHeader(header) { calls.set(header, (calls.get(header) || 0) + 1); } };
const sync = vm.runInNewContext(source.slice(start, end) + '\nsyncSiteGroups', context);
sync();
calls.clear(); queries = 0;
const records = Array.from({ length: 40 }, () => ({ type: 'attributes', target: { parentElement: section }, addedNodes: [] }));
// Include child-list records that mention an affected header repeatedly.
records.push({ type: 'childList', addedNodes: [headers[0], headers[0]] });
callback(records);
assert.equal(queries, 1, 'one header query per attribute batch, not one per record');
assert.equal(calls.size, 40, 'all 40 affected headers are updated');
for (const header of headers) assert.equal(calls.get(header), 1, 'each affected header is decorated once, including added nodes');
// A batch with only child insertions should not query all headers.
calls.clear(); queries = 0;
callback([{ type: 'childList', addedNodes: [headers[0], headers[0]] }]);
assert.equal(queries, 0);
assert.equal(calls.get(headers[0]), 1, 'repeated additions still decorate once');
calls.clear(); queries = 0;
callback([{ type: 'attributes', target: { parentElement: {} }, addedNodes: [] }]);
assert.equal(queries, 1);
assert.equal(calls.size, 0, 'an unrelated owner must not refresh every header');
console.log('AUD-07: 40 records collapse into one header pass (fake only)');
// Idempotence: repeat calls must not write unchanged attributes or dataset.
{
  const at = source.indexOf('        function decorateSiteHeader(h) {');
  const until = source.indexOf('        function forgetSiteSection(', at);
  assert.ok(at >= 0 && until > at);
  let writes = 0;
  const attrs = { 'aria-disabled': 'true' };
  const dataset = new Proxy({ empty: 'true' }, {
    set(target, key, value) { writes++; target[key] = value; return true; },
    deleteProperty(target, key) { writes++; delete target[key]; return true; },
  });
  const button = { title: 'empty', disabled: false, dataset,
    getAttribute: k => attrs[k] ?? null, setAttribute(k, v) { writes++; attrs[k] = v; } };
  const h = { matches: () => true, querySelector: () => button };
  const state = { disposed: false, enabled: () => true, siteHeader: '.header',
    siteGroupProvider: () => ({ key: 'youtube' }), siteGroupHasVideos: () => false,
    siteGroupEmptyTitle: () => 'empty', siteGroupPlayTitle: () => 'play' };
  const decorate = vm.runInNewContext(source.slice(at, until) + '\ndecorateSiteHeader', state);
  decorate(h); decorate(h);
  assert.equal(writes, 0, 'unchanged header produces no repeated attribute writes');
  state.siteGroupHasVideos = () => true;
  decorate(h);
  assert.ok(writes > 0, 'a real state transition still updates the button');
  assert.equal(attrs['aria-disabled'], 'false');
  assert.equal('empty' in dataset, false);
}
