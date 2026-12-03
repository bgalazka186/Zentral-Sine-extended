"use strict";
/* P3: a change of the root's inline style must not re-render the Notes sheet unless the sheet's colours changed.
 *
 * The Notes look variables live in the root's inline style, so the sheet watches that attribute. Everything else
 * writes variables there too: the sidebar layout pass (`--zentral-safe-left/right`), the panel, the apps bar, other
 * modules. Before this change every one of those writes ran `refreshSheetThemeColors()`, which resolves the surface
 * and, with the sheet open, re-renders it (state, read pane, list, calendar, open colour dialogs). During a compact
 * sidebar reveal that was a full Notes re-render per root write.
 *
 * Now a style change is looked at once per frame, and only a surface that really changed is refreshed. A theme
 * attribute (`lwtheme`, `zentral-effective-theme`, ...) still refreshes at once, as before.
 *
 * The sheet cannot boot here, so the theme block (surface resolution, token sync, refresh, the observer) is cut out
 * of the real source and run in a `vm` against a fake root, window and calendar part.
 */
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { readNotesSource } = require("./helpers/read-notes-source.cjs");

const source = readNotesSource();
const from = source.indexOf("      const paletteRefreshers = new Set();");
const to = source.indexOf("      const setPref = (k, v) => {", from);
assert.ok(from > 0 && to > from, "the theme block is still where the test cuts it");
const block = source.slice(from, to);
assert.match(block, /function refreshSheetThemeColors\(\)/, "the block holds the refresh");
assert.match(block, /const themeObserver = new MutationObserver/, "and the observer");

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log("ok -", name);
};

const BASE_VARS = {
  "--zen-colors-base": "#1e1e24",
  "--zen-colors-text": "#e9e9f0",
  "--zen-colors-border": "#363640",
  "--zen-primary-color": "#83a5ff",
};

function makeWorld({ open = true, view = "list", calendarHidden = false } = {}) {
  const counters = { specs: 0, applyState: 0, refreshRead: 0, scheduleList: 0, renderCalendar: 0, palette: 0 };
  const state = { destroyed: false, isOpen: open, view, mode: "read" };
  const inline = new Map();
  const attrs = new Map();
  const rootDoc = {
    getAttribute: (name) => (attrs.has(name) ? attrs.get(name) : null),
    style: {
      getPropertyValue: (name) => inline.get(name) || "",
      setProperty: (name, value) => inline.set(name, String(value)),
    },
  };
  const frames = new Map();
  let nextId = 1;
  const observers = [];
  class FakeMutationObserver {
    constructor(callback) {
      this.callback = callback;
      this.targets = [];
      observers.push(this);
    }
    observe(node, options = {}) {
      this.targets.push({ node, filter: options.attributeFilter || null });
    }
    disconnect() {
      this.targets = [];
      this.disconnected = true;
    }
  }
  const window = {
    requestAnimationFrame(fn) {
      const id = nextId++;
      frames.set(id, fn);
      return id;
    },
    cancelAnimationFrame(id) {
      frames.delete(id);
    },
    matchMedia: () => null,
    getComputedStyle: () => ({
      getPropertyValue: (name) => inline.get(name) || BASE_VARS[name] || "",
    }),
  };
  const sheetRoot = { dataset: {}, style: { props: new Map(), setProperty(name, value) { this.props.set(name, String(value)); } } };
  const cleanups = [];
  const listened = [];
  const sandbox = {
    window,
    MutationObserver: FakeMutationObserver,
    listen: (target, type, fn) => sandbox.__listened.push({ target, type, fn }),
    cleanups,
    root: sheetRoot,
    prefStr: () => "",
    PREF: { THEME: "theme", LOOK_BG: "bg", LOOK_TEXT: "text", LOOK_ACCENT: "accent" },
    NOTE_THEMES: [["zentral", "Zentral"], ["recommended", "Recommended"], ["dark", "Dark"]],
    normalizeTheme: (value) => value || "zentral",
    cleanHex: (value) => (/^#[0-9a-f]{6}$/i.test(String(value || "").trim()) ? String(value).trim() : ""),
    CALENDAR_PART: {
      parseColorRgb: (value) => (/^#[0-9a-f]{6}$/i.test(String(value || "").trim()) ? String(value).trim() : null),
      resolveThemeSurface(theme, options) {
        counters.specs++;
        return {
          theme,
          scheme: options.scheme || "dark",
          isLight: options.scheme === "light",
          surface: options.overrides.bg || options.hostSurface || "#1e1e24",
          text: options.overrides.text || options.hostText || "#e9e9f0",
          muted: "#a4a4b2",
          line: options.overrides.line || options.hostLine || "#363640",
          accent: options.overrides.accent || options.hostAccent || "#83a5ff",
          accentOutline: "#83a5ff",
          accentFill: "#83a5ff",
        };
      },
    },
    setColorData() {},
    clearPaletteVars() {},
    resolveFolderVisual: () => ({}),
    document: { documentElement: rootDoc },
    applyState: () => counters.applyState++,
    refreshRead: () => counters.refreshRead++,
    scheduleList: () => counters.scheduleList++,
    renderCalendar: () => counters.renderCalendar++,
    calendarPane: { hidden: calendarHidden },
    __state: state,
    __counters: counters,
    __listened: listened,
  };
  for (const key of ["destroyed", "isOpen", "view", "mode"])
    Object.defineProperty(sandbox, key, { get: () => state[key], enumerable: true });
  const ctx = vm.createContext(sandbox);
  // `themeObserver` is declared inside a `try {` block, so it is not visible at the end of the block; the observer
  // itself is reachable through the fake MutationObserver constructor.
  const api = vm.runInContext(
    block +
      "\n;({ refreshSheetThemeColors, currentSurfaceSpec, syncSheetSurfaceTokens, paletteRefreshers, cleanups });",
    ctx,
    { filename: "ZentralNotes.theme-block.js" },
  );
  api.paletteRefreshers.add(() => {
    counters.palette++;
    return true;
  });

  return {
    api,
    counters,
    state,
    inline,
    attrs,
    rootDoc,
    sheetRoot,
    cleanups,
    listened,
    observers,
    frames,
    snapshot: () => ({ ...counters }),
    // The browser delivers the records after the attribute has changed.
    mutate(attribute, apply) {
      apply?.();
      for (const observer of observers)
        for (const target of [...observer.targets])
          if (target.node === rootDoc && (!target.filter || target.filter.includes(attribute)))
            observer.callback([{ target: rootDoc, attributeName: attribute }], observer);
    },
    // Two changes in the same task arrive as one batch of records.
    mutateMany(changes) {
      for (const [attribute, apply] of changes) {
        apply();
        for (const observer of observers)
          for (const target of [...observer.targets])
            if (target.node === rootDoc && (!target.filter || target.filter.includes(attribute)))
              observer.pending = (observer.pending || []).concat({ target: rootDoc, attributeName: attribute });
      }
      for (const observer of observers)
        if (observer.pending) {
          const records = observer.pending;
          observer.pending = null;
          observer.callback(records, observer);
        }
    },
    writeStyle(name, value) {
      this.mutate("style", () => inline.set(name, value));
    },
    frame() {
      const due = [...frames.values()];
      frames.clear();
      for (const fn of due) fn(0);
    },
    cleanup() {
      for (const fn of cleanups.splice(0)) fn();
    },
  };
}

test("an unrelated root style write does not re-render the open sheet", () => {
  const w = makeWorld();
  try {
    w.api.refreshSheetThemeColors(); // the sheet has its colours
    const base = w.snapshot();
    w.writeStyle("--zentral-safe-left", "300px"); // the sidebar layout pass
    assert.deepEqual(w.snapshot(), base, "nothing happens in the same task");
    assert.equal(w.frames.size, 1, "one look is scheduled");
    w.frame();
    assert.equal(w.counters.specs, base.specs + 1, "the surface is resolved once");
    assert.deepEqual(
      { applyState: w.counters.applyState, scheduleList: w.counters.scheduleList, renderCalendar: w.counters.renderCalendar, palette: w.counters.palette },
      { applyState: base.applyState, scheduleList: base.scheduleList, renderCalendar: base.renderCalendar, palette: base.palette },
      "and nothing is re-rendered",
    );
    assert.equal(w.frames.size, 0);
  } finally {
    w.cleanup();
  }
});

test("ten root style writes in one frame cost one look and no re-render", () => {
  const w = makeWorld();
  try {
    w.api.refreshSheetThemeColors();
    const base = w.snapshot();
    for (let i = 0; i < 10; i++) w.writeStyle("--zentral-safe-right", 300 - i + "px");
    assert.equal(w.frames.size, 1, "the looks are coalesced");
    w.frame();
    assert.equal(w.counters.specs, base.specs + 1);
    assert.equal(w.counters.applyState, base.applyState);
    assert.equal(w.counters.palette, base.palette);
    for (let i = 0; i < 5; i++) {
      w.writeStyle("--bgalazka-panel-width", 400 + i + "px");
      w.frame();
    }
    assert.equal(w.counters.specs, base.specs + 6, "one look per frame that had a write");
    assert.equal(w.counters.applyState, base.applyState, "and still no re-render");
  } finally {
    w.cleanup();
  }
});

test("a root style write that changes the sheet's colours refreshes it on the next frame", () => {
  const w = makeWorld();
  try {
    w.api.refreshSheetThemeColors();
    const base = w.snapshot();
    w.writeStyle("--zentral-notes-ov-bg", "#ffffff"); // the Notes look: an override colour
    assert.deepEqual(w.snapshot(), base, "not in the same task");
    w.frame();
    assert.equal(w.counters.applyState, base.applyState + 1);
    assert.equal(w.counters.scheduleList, base.scheduleList + 1);
    assert.equal(w.counters.renderCalendar, base.renderCalendar + 1);
    assert.equal(w.counters.palette, base.palette + 1);
    assert.equal(w.sheetRoot.style.props.get("--zn-surface-resolved"), "#ffffff", "the new surface is written on the sheet");
    // And the same write again changes nothing.
    const after = w.snapshot();
    w.writeStyle("--zentral-notes-ov-bg", "#ffffff");
    w.frame();
    assert.equal(w.counters.specs, after.specs + 1);
    assert.equal(w.counters.applyState, after.applyState);
    // A host palette change through the root's inline style is seen too (once the override no longer wins).
    w.writeStyle("--zen-colors-base", "#f4f4f6");
    w.frame();
    assert.equal(w.counters.applyState, after.applyState, "the sheet's own override colour still wins over the host");
    w.writeStyle("--zentral-notes-ov-bg", "");
    w.frame();
    assert.equal(w.counters.applyState, after.applyState + 1, "the host surface changed");
    assert.equal(w.sheetRoot.style.props.get("--zn-surface-resolved"), "#f4f4f6");
  } finally {
    w.cleanup();
  }
});

test("a theme attribute still refreshes at once, and a batch with one is not delayed", () => {
  const w = makeWorld();
  try {
    w.api.refreshSheetThemeColors();
    const base = w.snapshot();
    w.mutate("lwtheme", () => w.attrs.set("lwtheme", "true"));
    assert.equal(w.counters.applyState, base.applyState + 1, "at once");
    assert.equal(w.frames.size, 0, "no look is scheduled for it");
    const after = w.snapshot();
    w.mutateMany([
      ["style", () => w.inline.set("--zentral-safe-left", "12px")],
      ["zentral-effective-theme", () => w.attrs.set("zentral-effective-theme", "dark")],
    ]);
    assert.equal(w.counters.applyState, after.applyState + 1, "a batch with a theme attribute refreshes at once");
    assert.equal(w.frames.size, 0, "and no style look is left pending");
  } finally {
    w.cleanup();
  }
});

test("with the sheet closed a style write changes nothing either, and the dialogs are left alone", () => {
  const w = makeWorld({ open: false });
  try {
    w.api.refreshSheetThemeColors();
    const base = w.snapshot();
    w.writeStyle("--zentral-safe-left", "300px");
    w.frame();
    assert.equal(w.counters.specs, base.specs + 1);
    assert.equal(w.counters.palette, base.palette);
    w.writeStyle("--zentral-notes-ov-accent", "#ff0000");
    w.frame();
    assert.equal(w.counters.palette, base.palette + 1, "a real change still repaints an open colour dialog");
    assert.equal(w.counters.applyState, base.applyState, "and a closed sheet is not re-rendered");
  } finally {
    w.cleanup();
  }
});

test("the three theme events still refresh, and cleanup cancels a pending look", () => {
  const w = makeWorld();
  try {
    assert.deepEqual(
      w.listened.map((entry) => entry.type),
      ["zentral-notes-theme-changed", "zentral-appearance-theme-changed", "look-and-feel-changed"],
    );
    const base = w.snapshot();
    w.listened[1].fn();
    assert.equal(w.counters.applyState, base.applyState + 1, "the appearance event refreshes at once");
    w.writeStyle("--zentral-safe-left", "300px");
    assert.equal(w.frames.size, 1);
    w.cleanup();
    assert.equal(w.frames.size, 0, "the pending look is cancelled");
    assert.ok(w.observers.every((observer) => observer.disconnected), "and the observer is disconnected");
    const after = w.snapshot();
    w.frame();
    assert.deepEqual(w.snapshot(), after);
  } finally {
    w.cleanup();
  }
});

console.log(`\n${passed} notes theme style-write tests passed`);
