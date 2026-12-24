"use strict";
/* N16: the host service and the hosted stopwatch. Rules defended: a hung page is noticed and restarted; restarts
 * stop after 3; nothing is scheduled while idle or hidden; the browser goes back to its tab before its slot goes away.
 * The content process is faked by running the real frame script in a vm. A fake is not Zen: see
 * tools/console/host-service-probe.js. */
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const read = (name) => fs.readFileSync(path.join(__dirname, "..", "extension/panels/browsers", name), "utf8");

function element() {
  const listeners = {};
  return {
    children: [], style: {}, textContent: "", isConnected: true,
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    removeEventListener(type, fn) { listeners[type] = (listeners[type] || []).filter((f) => f !== fn); },
    emit(type) { for (const fn of listeners[type] || []) fn({}); },
    appendChild(child) { this.children.push(child); child.parentNode = this; },
  };
}

function world({ bridge = true } = {}) {
  let now = 0, nextId = 0, hung = false;
  const timers = new Map();
  const calls = { acquire: 0, release: 0, restore: 0 };
  const elements = {};
  const contentDoc = {
    readyState: "complete", documentElement: element(),
    getElementById: (id) => (elements[id] ||= element()),
    createElement: element,
  };
  const prefs = { value: true, observers: [] };
  const tabStack = element();

  // The content process: the real frame script, with no timers available to it.
  function runInContent(source, url, sendAsyncMessage, listen) {
    vm.runInNewContext(source, {
      content: { document: contentDoc, location: { href: url } },
      sendAsyncMessage,
      addMessageListener: (_, fn) => listen(fn),
      addEventListener() {},
      Date,
    });
  }

  function makeBrowser() {
    const up = [];
    let down = null, url = "";
    const browser = element();
    Object.assign(browser, {
      isRemoteBrowser: true, remoteType: "file", parentNode: tabStack,
      setAttribute() {},
      loadURI(uri) { url = uri; },
      messageManager: {
        addMessageListener(_, fn) { up.push(fn); },
        removeMessageListener() { up.length = 0; },
        sendAsyncMessage(_, data) { if (!hung && down) down({ data }); },
        loadFrameScript() {
          const [uri] = arguments;
          const source = decodeURIComponent(uri.slice(uri.indexOf(",") + 1));
          runInContent(source, url, (_, data) => { for (const fn of up) fn({ data }); }, (fn) => { down = fn; });
        },
      },
    });
    return browser;
  }

  const windowEvents = element();
  const window = {
    addEventListener: windowEvents.addEventListener,
    removeEventListener: windowEvents.removeEventListener,
    document: { hidden: false, addEventListener() {}, removeEventListener() {} },
    setTimeout(fn, ms) { timers.set(++nextId, { fn, at: now + ms }); return nextId; },
    clearTimeout(id) { timers.delete(id); },
    Services: {
      io: { newURI: (s) => s },
      scriptSecurityManager: { getSystemPrincipal: () => ({}) },
      prefs: {
        getBoolPref: () => prefs.value,
        addObserver: (_, fn) => prefs.observers.push(fn),
        removeObserver() {},
      },
    },
    IOUtils: { async makeDirectory() {}, async writeUTF8() {} },
    PathUtils: { profileDir: "/p", join: (...p) => p.join("/"), toFileURI: (p) => "file://" + p },
  };
  let browser = null, tab = null;
  if (bridge) {
    window.ZentralAddonHosts = {
      acquire() { calls.acquire++; browser = makeBrowser(); tab = { isConnected: true }; return { browser, tab }; },
      release() { calls.release++; return true; },
      restore() { calls.restore++; browser.parentNode = tabStack; return true; },
    };
  }
  const realNow = Date.now;
  Date.now = () => now;
  window.ZentralRuntime = {
    register({ init }) { init({ lifecycle: { own() {} } }); },
  };
  for (const file of ["ZentralHostService.uc.js", "ZentralHostedStopwatch.uc.js"]) {
    new Function("window", "console", read(file))(window, { warn: (...a) => process.env.HOSTDEBUG && console.log(...a) });
  }
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  async function advance(ms) {
    const end = now + ms;
    for (;;) {
      const next = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
      if (!next || next[1].at > end) break;
      timers.delete(next[0]);
      now = next[1].at;
      next[1].fn();
      await flush();
    }
    now = end;
  }
  return {
    window, calls, timers, elements, prefs, advance, flush,
    hang(value) { hung = value; },
    browser: () => browser,
    // What the bridge does when the user closes the host tab: browser back in its tab, record gone.
    closeTab() {
      browser._bgalazkaAddonHostBrowser = false;
      browser.parentNode = tabStack;
    },
    done() { Date.now = realNow; },
  };
}

async function open(w, stopwatch = {}) {
  const acted = [];
  const slot = element();
  const next = {
    slot, visible: true, color: "rgb(1, 1, 1)",
    stopwatch: { running: false, startedAt: 0, accumulatedMs: 0, laps: [], ...stopwatch },
    labels: { start: "Start", stop: "Stop", lap: "Lap", reset: "Reset" },
    act: (name) => acted.push(name), repaint() {},
  };
  const render = (change) => w.window.ZentralHostedStopwatch.render(Object.assign(next, change));
  render();
  await w.flush();
  return { slot, render, acted, next };
}

(async () => {
  let w = world();
  let ui = await open(w);
  assert.strictEqual(ui.render(), true, "page becomes ready");
  assert.strictEqual(w.browser().parentNode, ui.slot, "browser is shown in the slot");
  assert.strictEqual(w.elements.toggle.textContent, "Start", "state reached the page");
  assert.strictEqual(w.timers.size, 0, "idle stopwatch schedules nothing");
  w.elements.toggle.emit("click");
  assert.deepStrictEqual(ui.acted, ["toggle"], "page actions reach the Clock");

  ui.render({ stopwatch: { running: true, startedAt: 0, accumulatedMs: 0, laps: [] } });
  assert.strictEqual(w.timers.size, 1, "running and visible: one heartbeat");
  await w.advance(61000);
  assert.strictEqual(w.calls.acquire, 1, "a healthy page is not restarted");
  ui.render();
  assert.strictEqual(w.elements.time.textContent, "1:01", "the page draws the time it is sent");
  ui.render({ visible: false });
  await w.advance(10000);
  assert.strictEqual(w.timers.size, 0, "hidden: nothing scheduled");

  ui.render({ visible: true });
  w.hang(true);
  await w.advance(15000);
  assert.strictEqual(w.calls.release, 1, "hung page is closed");
  assert.strictEqual(w.calls.acquire, 2, "and replaced");
  await w.advance(120000);
  assert.strictEqual(w.calls.acquire, 4, "3 restarts at most");
  assert.strictEqual(ui.render(), false, "then the built-in stopwatch is used");
  assert.strictEqual(w.window.ZentralHostService.snapshot()[0].state, "failed");
  assert.strictEqual(w.timers.size, 0, "a failed host schedules nothing");
  w.hang(false);
  w.prefs.value = false; w.prefs.observers.forEach((fn) => fn());
  w.prefs.value = true;
  ui.render(); await w.flush();
  assert.strictEqual(ui.render(), true, "toggling the setting retries");
  w.done();

  w = world();
  ui = await open(w);
  w.hang(true);
  ui.slot.emit("mouseover");
  await w.advance(9000);
  assert.strictEqual(w.calls.acquire, 2, "an idle hung page is noticed when the pointer reaches it");
  w.done();

  w = world();
  ui = await open(w);
  w.window.ZentralHostedStopwatch.unmount(ui.slot);
  assert.strictEqual(w.calls.restore, 1, "browser is back in its tab before the card goes");
  assert.notStrictEqual(w.browser().parentNode, ui.slot);
  w.done();

  w = world();
  ui = await open(w);
  ui.render({ slot: Object.assign(element(), { isConnected: false }) });
  assert.strictEqual(w.browser().parentNode, ui.slot, "a detached card never receives the browser");
  w.done();

  w = world();
  ui = await open(w);
  w.browser().emit("oop-browser-crashed");
  assert.strictEqual(ui.render(), false, "a crashed page gives way to the built-in stopwatch at once");
  await w.advance(10);
  await w.flush();
  assert.strictEqual(w.calls.acquire, 2, "and is replaced, even though the stopwatch was idle");
  assert.strictEqual(ui.render(), true);
  w.done();

  w = world();
  ui = await open(w);
  const closed = w.browser();
  w.closeTab();
  ui.render();
  assert.notStrictEqual(closed.parentNode, ui.slot, "a closed host tab's browser is not pulled back into the card");
  await w.advance(10);
  await w.flush();
  assert.strictEqual(w.calls.acquire, 2);
  w.done();

  w = world({ bridge: false });
  ui = await open(w);
  assert.strictEqual(ui.render(), false, "no bridge: built-in stopwatch");
  assert.strictEqual(w.timers.size, 0);
  w.done();

  w = world();
  w.prefs.value = false;
  ui = await open(w);
  assert.strictEqual(w.calls.acquire, 0, "off by default costs nothing");
  w.done();

  // A card holding the browser must be moved with moveBefore, or the browser is rebuilt.
  const widgets = fs.readFileSync(path.join(__dirname, "..", "additional/widgets/ZentralWidgets.uc.js"), "utf8");
  const source = /function moveKeepingState\([\s\S]*?\n  }\n/.exec(widgets)[0];
  const move = new Function(source + "return moveKeepingState;")();
  const used = [];
  const parent = { isConnected: true, moveBefore: () => used.push("move"), insertBefore: () => used.push("insert"), appendChild: () => used.push("append") };
  move(parent, { isConnected: true }, null);
  move(parent, { isConnected: false }, null);
  assert.deepStrictEqual(used, ["move", "append"]);

  console.log("host service: all rules hold");
})().catch((error) => { console.error(error); process.exit(1); });
