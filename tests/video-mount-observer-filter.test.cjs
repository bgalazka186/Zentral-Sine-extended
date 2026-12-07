'use strict';
// AUD-06: fake control-flow proof, not a claim about observer callback cost in Gecko.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = process.env.AUD06_ROOT || path.join(__dirname, '..');
const file = fs.readFileSync(path.join(root, 'additional/video/controllers/ZentralVideoScheduling.js'), 'utf8');
const start = file.indexOf('        deps.mountObserver = new MutationObserver((records) => {');
const end = file.indexOf('        // A compact reveal can finish', start);
assert.ok(start >= 0 && end > start, 'actual observer section found');
let observer, timers = 0, mounts = 0, timerCallback;
class FakeObserver {
  constructor(callback) { this.callback = callback; observer = this; }
  observe(target, options) { this.target = target; this.options = options; }
  disconnect() { this.target = null; }
  emit(records) { if (this.target) this.callback(records); }
}
const sidebar = {}, box = { contains: target => !!target.inBox, isConnected: true };
const deps = { box, enabled: () => true, disposed: false, compactPaused: false, mount() { mounts++; } };
const context = { deps, MutationObserver: FakeObserver, document: { getElementById: () => sidebar },
  gBrowser: { tabContainer: { parentElement: sidebar } }, clearTimeout() {},
  setTimeout(fn, delay) { assert.equal(delay, 100); timers++; timerCallback = fn; return timers; } };
vm.runInNewContext(file.slice(start, end), context);
assert.equal(observer.target, sidebar, 'a connected preview still needs the current removal/anchor observer');
assert.equal(observer.options.subtree, true, 'the observer still covers the sidebar subtree');
const element = (isAnchor = false) => ({ nodeType: 1, matches: () => isAnchor, querySelector: () => null });
const event = (target, addedNodes = [], removedNodes = []) => ({ target, addedNodes, removedNodes });
observer.emit([event({}, [element()])]);
observer.emit([event({ closest: () => true }, [element(true)])]);
observer.emit([event({ inBox: true }, [element(true)])]);
assert.equal(timers, 0, 'unrelated, tab and preview mutations schedule no mount timer');
observer.emit([event({}, [], [box])]);
assert.equal(timers, 1, 'removing the preview schedules its remount');
timerCallback(); assert.equal(mounts, 1);
observer.emit([event({}, [element(true)])]);
assert.equal(timers, 2, 'an anchor rebuild schedules remount');
console.log('AUD-06: irrelevant records are filtered; preview removal and anchor rebuild remount (fake only)');
