"use strict";
/* A fake chrome window for the one-line console pastes, so a probe is exercised as the script it really is
 * (tools/console/fullscreen-cost.min.js) instead of as text a test asserts against.
 *
 * It provides only what the paste reads: the document, two elements that can carry `data-enlarged`, the window's
 * fullScreen flag, a console, a clipboard, and timers the harness fires by hand — so a 30 s phase runs in milliseconds
 * and a test is deterministic. Any write from the probe throws, which is how "read-only" is proved rather than claimed.
 */
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const FILE = path.join(__dirname, "..", "..", "tools", "console", "fullscreen-cost.min.js");

function element(attrs = {}, box = { w: 10, h: 10 }) {
  return {
    attrs,
    isConnected: true,
    hidden: false,
    className: "browser",
    localName: "browser",
    hasAttribute: (name) => Object.prototype.hasOwnProperty.call(attrs, name),
    getAttribute: (name) => (Object.prototype.hasOwnProperty.call(attrs, name) ? String(attrs[name]) : null),
    setAttribute: () => { throw new Error("the probe must not write"); },
    removeAttribute: () => { throw new Error("the probe must not write"); },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: box.w, height: box.h }),
    querySelector: () => null,
    querySelectorAll: () => [],
  };
}

/** Start one phase of the probe against a fake window. Call `settle()` to run it to completion. */
function startProbe(options = {}) {
  const source = fs.readFileSync(FILE, "utf8");
  const timers = [];
  const log = () => {};
  // VQ-3b.4: the queue card's own fullscreen lives on the CARD (`data-enlarged-fullscreen`, set by setQueueBig/queueFullscreen).
  const cardAttrs = {};
  if (options.cardEnlarged) cardAttrs["data-enlarged"] = "true";
  if (options.cardFullscreen) cardAttrs["data-enlarged-fullscreen"] = "true";
  const card = element(cardAttrs, { w: 600, h: 340 });
  const previewAttrs = {};
  if (options.previewEnlarged) previewAttrs["data-enlarged"] = "true";
  if (options.documentFullScreen) previewAttrs["data-enlarged-fullscreen"] = "true";
  const preview = element(previewAttrs, { w: 1280, h: 720 });
  const win = {
    document: {
      visibilityState: "visible",
      fullscreenElement: null,
      getElementById: (id) => (id === "zentral-video-watch-queue" ? card : id === "zentral-video-preview" ? preview : null),
      querySelectorAll: (sel) => (/browser/.test(sel) ? [element({})] : []),
    },
    ZentralMediaPlayer: { current: { owner: "queue" } },
    fullScreen: !!options.documentFullScreen,
    getComputedStyle: () => ({ display: "block" }),
    ZentralVideoPreview: { surface: () => ({ renderer: "native", cloneHosts: [] }), enlarged: { toggleFullscreen: () => true } },
  };
  const sandbox = {
    console: { log, warn: log, error: log, info: log },
    window: win,
    setTimeout: (fn) => { timers.push({ fn }); return timers.length; },
    clearTimeout: (id) => { if (timers[id - 1]) timers[id - 1].cancelled = true; },
    Cc: { "@mozilla.org/widget/clipboardhelper;1": { getService: () => ({ copyString: () => {} }) } },
    Ci: { nsIClipboardHelper: {} },
    addEventListener: () => {},
    performance: { now: () => 1 },
    ChromeUtils: { requestProcInfo: async () => ({ pid: 1, cpuTime: 1e9, memory: 1e8, children: [] }) },
    Services: { wm: { getMostRecentWindow: () => win } },
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  const pending = vm.runInContext('fullscreenCost("' + (options.phase || "big") + '")', sandbox);
  const settle = async () => {
    // The probe awaits 9 sleeps plus one settle; every fire() releases the next one. More passes than it ever needs.
    for (let i = 0; i < 400; i++) {
      await new Promise((resolve) => setImmediate(resolve));
      for (const t of timers.splice(0)) if (!t.cancelled) t.fn();
    }
    return pending;
  };
  return { settle, cardAttrs, previewAttrs, win };
}

/** Convenience: start and settle in one call. */
async function runProbe(options) {
  return startProbe(options).settle();
}

module.exports = { startProbe, runProbe };
