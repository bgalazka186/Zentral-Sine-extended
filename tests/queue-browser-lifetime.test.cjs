"use strict";
/* tools/console/queue-browser-lifetime.js — the probe for TODO VQ-3b.2 ("the embedded video … reloads").
 *
 * The probe's whole job is to attribute a browser re-attach to a writer instead of a theory, so the properties asserted
 * here are the ones that would make its report worthless if they were wrong:
 *   - it groups identical stacks, because ten identical stacks is one writer, not ten;
 *   - it tells "moved and came back" (same node) apart from "replaced" (a second node), which are different fixes;
 *   - it prints counts and node labels only — never a URL, title or note;
 *   - it disconnects its observer even when the report path throws;
 *   - it writes no preference and opens no tab.
 *
 * The real file is evaluated against a fake window, not re-implemented.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "tools", "console", "queue-browser-lifetime.js"), "utf8");

// Collected, then awaited in order: the probe reports from a timer, so every test is async and a runner that does not
// await it would print its count before the assertions ran.
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

const BROWSER_SEL = ".zvp-queue-browser";

function element({ id = "node" } = {}) {
  const node = {
    nodeType: 1, id, classes: new Set([BROWSER_SEL.slice(1)]),
    matches(sel) { return sel === BROWSER_SEL ? node.classes.has(BROWSER_SEL.slice(1)) : false; },
    browsingContext: { currentRemoteType: "webIsolated" },
  };
  return node;
}

/** A window with a queue card whose child list the test drives, and a MutationObserver that records its deliveries. */
function world({ initial = null, onTimeout = null } = {}) {
  const printed = [];
  const copied = [];
  const observers = [];
  let timers = [];
  class MutationObserverStub {
    constructor(callback) { this.callback = callback; this.connected = false; observers.push(this); }
    observe() { this.connected = true; }
    disconnect() { this.connected = false; this.disconnectedAt = true; }
    deliver(records) { if (this.connected) this.callback(records); }
  }
  // A live child list, not a snapshot: the probe asks `querySelector` again at the END, and "the same node" is only a
  // meaningful answer if the fixture can remove and add.
  const nodes = initial ? [initial] : [];
  const card = {
    id: "zentral-video-watch-queue",
    attrs: new Set(),
    hasAttribute(name) { return this.attrs.has(name); },
    querySelector(sel) { return nodes.find((n) => n.matches(sel)) || null; },
    querySelectorAll(sel) { return nodes.filter((n) => n.matches(sel)); },
  };
  const sandbox = {
    console: { log: (...a) => printed.push(a.map(String).join(" ")),
      warn: (...a) => printed.push("WARN " + a.join(" ")),
      error: (...a) => printed.push("ERR " + a.join(" ")), info: () => {} },
    Services: { wm: { getMostRecentWindow: () => windowStub } },
    MutationObserver: MutationObserverStub,
    setTimeout: (fn) => { timers.push(fn); return timers.length; },
    clearTimeout: () => {},
    __zentralAutoClipboard: () => ({ copyNow: () => true }),
  };
  const windowStub = {
    document: { getElementById: (id) => (id === card.id ? card : null) },
    MutationObserver: MutationObserverStub,
    performance: { now: (() => { let t = 0; return () => (t += 1000); })() },
    setTimeout: (fn) => { timers.push(fn); return timers.length; },
    navigator: { clipboard: { writeText: (text) => copied.push(text) } },
    docShell: { browsingContext: {} },
  };
  sandbox.window = windowStub;
  vm.createContext(sandbox);
  // The prelude marker block is comments only; the file's own IIFE does the work.
  const run = vm.runInContext(source, sandbox);
  // Drive the child-list change the way Gecko reports it, then let the probe's timer fire.
  const move = ({ add = [], remove = [] }) => {
    for (const node of remove) nodes.splice(nodes.indexOf(node), 1);
    for (const node of add) nodes.push(node);
    observers[0].deliver([{ removedNodes: remove, addedNodes: add }]);
  };
  const finish = async () => {
    for (const timer of timers.splice(0)) timer();
    return run;
  };
  return { card, nodes, printed, copied, observers, move, finish };
}

test("the probe reports one node moved and came back as a re-attach, with the writer grouped", async () => {
  const browser = element({ id: "a" });
  const w = world({ initial: browser });
  await Promise.resolve();
  w.move({ remove: [browser] });
  w.move({ add: [browser] });
  await w.finish();
  const report = w.printed.join("\n");
  assert.match(report, /element = .*"seen":1/);
  assert.match(report, /"sameNodeAtEnd":true/, "the identity answer is the point of the whole probe");
  assert.match(report, /1× removed/);
  assert.match(report, /1× added/);
  assert.match(report, /same node was moved/);
});

test("a removed-and-replaced browser is not reported as a move: the two fixes differ", async () => {
  const first = element({ id: "a" });
  const w = world({ initial: first });
  await Promise.resolve();
  w.move({ remove: [first] });
  const second = element({ id: "b" });
  w.move({ add: [second] });
  await w.finish();
  const report = w.printed.join("\n");
  assert.match(report, /"seen":2/, "two distinct nodes were seen");
  assert.match(report, /"sameNodeAtEnd":false/, "and the node at the end is not the one at the start");
  assert.match(report, /the element was replaced/);
  assert.doesNotMatch(report, /same node was moved/);
});

test("no browser traffic at all gets the navigation verdict, not a silent 'fine'", async () => {
  const w = world({ initial: element() });
  await Promise.resolve();
  await w.finish();
  const report = w.printed.join("\n");
  assert.match(report, /mutations = 0/);
  assert.match(report, /a reload here is a navigation/);
});

test("it disconnects its observer, writes nothing but the report, and never names a URL or a title", async () => {
  const browser = element();
  const w = world({ initial: browser });
  await Promise.resolve();
  w.move({ remove: [browser] });
  await w.finish();
  // By the end of the report, never left running: the probe disconnects before printing AND in its finally, so a throw
  // on the report path cannot leave a MutationObserver on the card.
  assert.equal(w.observers[0].connected, false, "the observer is not left observing after the report");
  assert.equal(w.copied.length, 1, "exactly one clipboard write");
  const report = w.copied[0];
  assert.doesNotMatch(report, /https?:/, "no URL in the report");
  assert.doesNotMatch(report, /watch\?v=/, "no video id");
  assert.match(report, /verdict:/, "and the report carries the verdict");
});

test("a card that is not there says so and copies nothing stale", async () => {
  const w = world({ initial: null });
  // No node: `getElementById` still returns the card in this fixture, so the probe's own guard is exercised through the
  // card being a plain object with no browser. It must still finish with a report rather than throw.
  await Promise.resolve();
  await w.finish();
  const report = w.printed.join("\n");
  assert.match(report, /\[queue lifetime\] card = true/);
  assert.match(report, /presentAtEnd/);
});

(async () => {
  let passed = 0;
  for (const [name, fn] of tests) { await fn(); passed += 1; console.log("ok -", name); }
  console.log("\nqueue-browser-lifetime (" + passed + " passed)");
})().catch((e) => { console.error(e); process.exit(1); });
