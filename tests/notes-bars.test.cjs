"use strict";
const { readNotesSource } = require("./helpers/read-notes-source.cjs");
/* Runs the real start() of additional/notes/ZentralNotes.uc.js against a fake panel suite DOM:
 * button placement on the primary bar and Triple View bar, sheet placement inside the slider,
 * preferences, shortcut, and full cleanup. Does NOT prove real layout or Gecko behavior. */
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const source = readNotesSource();
const dom = require("./helpers/fake-dom.cjs")();
const { El, Ev, document, raf } = dom;

const prefs = new Map();
const prefObservers = [];
const windowListeners = [];
const mutationCallbacks = [];
let registered = null;
const disk = new Map();
const Services = {
  prefs: {
    getBoolPref: (k, d) => (prefs.has(k) ? prefs.get(k) : d),
    getStringPref: (k, d) => (prefs.has(k) ? prefs.get(k) : d),
    getIntPref: (k, d) => (prefs.has(k) ? prefs.get(k) : d),
    setBoolPref: (k, v) => prefs.set(k, !!v),
    setStringPref: (k, v) => prefs.set(k, String(v)),
    setIntPref: (k, v) => prefs.set(k, Math.round(Number(v))),
    addObserver: (_b, o) => prefObservers.push(o),
    removeObserver: (_b, o) => prefObservers.splice(prefObservers.indexOf(o), 1),
  },
  obs: { addObserver() {}, removeObserver() {}, notifyObservers() {} },
};
class FakeMO { constructor(cb) { this.cb = cb; mutationCallbacks.push(cb); } observe() {} disconnect() { const i = mutationCallbacks.indexOf(this.cb); if (i >= 0) mutationCallbacks.splice(i, 1); } }
class FakeRO { observe() {} disconnect() {} }
// Fake CustomizableUI: one shared widget table, like the real one.
const cui = {
  widgets: new Map(),
  getWidget: (id) => ({ provider: cui.widgets.has(id) ? "api" : null }),
  createWidget(def) { if (cui.widgets.has(def.id)) throw new Error("exists"); cui.widgets.set(def.id, def); },
  destroyWidget(id) { cui.widgets.delete(id); },
  placed: [],
  ensureWidgetPlacedInWindow(id, w) { cui.placed.push(id); },
};
// Popover support for the fake elements (the standalone card enters the top layer while focused).
El.prototype.showPopover = function () { if (this._pop) throw new Error("already open"); this._pop = true; this.shown = (this.shown || 0) + 1; };
El.prototype.hidePopover = function () { this._pop = false; };
El.prototype.matches = function (sel) { return sel === ":popover-open" && !!this._pop; };
Object.defineProperty(El.prototype, "offsetParent", { get() { return this.parent; }, configurable: true }); // layout needs a positioned parent
document.dispatchEvent = document.dispatchEvent || (() => true);
const win = {
  document,
  // 16.7 drives the same `showNotes` the pseudo-tab route ends in. The seam is opt-in: `ZentralNotes.uc.js`
  // publishes it only when this object exists before start(), and only the coordinator's own functions.
  __zentralNotesTestSeam: {},
  __zentralNotesLangTables: { en: require("../additional/notes/i18n/en.js"), pl: require("../additional/notes/i18n/pl.js") },
  ZentralRuntime: {
    register: (def) => (registered = def),
    nativeSidebarSide: () => {
      const r = document.getElementById("navigator-toolbox")?.getBoundingClientRect();
      return r && r.width > 0 && r.left + r.width / 2 > 600 ? "right" : "left";
    },
  },
  requestAnimationFrame: (fn) => raf.push(fn), cancelAnimationFrame() {},
  setTimeout, clearTimeout, innerWidth: 1200, innerHeight: 800,
  addEventListener: (t, fn, c) => windowListeners.push({ t, fn, c }),
  removeEventListener: (t, fn) => { const i = windowListeners.findIndex((l) => l.t === t && l.fn === fn); if (i >= 0) windowListeners.splice(i, 1); },
};
win.window = win;
vm.runInNewContext(source, {
  window: win, document, Event: Ev, globalThis: { Services, CustomizableUI: cui }, ChromeUtils: {}, console, URL, Date, JSON, Math, Promise, RegExp, Number, Map, Set, setTimeout, clearTimeout,
  MutationObserver: FakeMO, ResizeObserver: FakeRO, navigator: { platform: "Linux" },
  PathUtils: { profileDir: "/profile", join: (...p) => p.join("/"), filename: (p) => p.split("/").pop() },
  IOUtils: {
    makeDirectory: async () => {}, setPermissions: async () => {},
    readUTF8: async (p) => { if (!disk.has(p)) throw new Error("nf"); return disk.get(p); },
    writeUTF8: async (p, t) => disk.set(p, t), remove: async (p) => disk.delete(p), exists: async (p) => disk.has(p),
    getChildren: async (d) => [...disk.keys()].filter((k) => k.startsWith(d + "/")), stat: async () => ({ lastModified: 1 }),
  },
});
const flush = async () => { for (let i = 0; i < 4; i++) { raf.splice(0).forEach((f) => f()); await new Promise((r) => setImmediate(r)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readMeta = () => { const f = disk.get("/profile/zentral-notes/meta.json"); return f ? JSON.parse(f) : {}; };
const isNotesBtn = (e) => e && e._classes.has("zentral-notes-btn");
const sheetsIn = (host) => host.children.filter((c) => c._classes.has("zentral-notes-sheet"));
let passed = 0;
async function test(name, fn) { await fn(); passed++; console.log("ok -", name); }

(async () => {
  // fake panel suite
  const root = new El("div"); root.id = "zen-app-panel-root"; root.setAttribute("open", "");
  const slider = new El("div"); slider.id = "zen-app-panel-slider";
  const toolbar = new El("div"); toolbar.id = "zen-app-panel-toolbar";
  const back = new El("button"), url = new El("input");
  toolbar.append(back, url);
  const page = new El("browser");
  slider.append(toolbar, page);
  root.append(slider);
  document.body.append(root);

  const floatCard0 = () => document.documentElement.children.find((c) => c._classes.has("zentral-notes-sheet") && c.dataset.host === "float");
  let stop;
  await test("registers as 'notes' and starts without touching the page", async () => {
    assert.equal(registered.id, "notes");
    stop = registered.init();
    assert.equal(typeof stop, "function");
    assert.ok(isNotesBtn(toolbar.firstElementChild), "button is the first (max left) child of the URL bar");
    assert.equal(toolbar.children[1], back);
    assert.equal(toolbar.firstElementChild.hidden, false);
    const html = document.documentElement;
    assert.equal(html.getAttribute("zentral-notes-wrap"), "on", "wrap defaults to on");
    prefs.set("zen.workspace.zentral.notes.wrap_lines", false);
    prefObservers.forEach((o) => o.observe(null, "nsPref:changed", "zen.workspace.zentral.notes.wrap_lines"));
    assert.equal(html.getAttribute("zentral-notes-wrap"), "off", "wrap preference applies live");
    prefs.set("zen.workspace.zentral.notes.wrap_lines", true);
    prefObservers.forEach((o) => o.observe(null, "nsPref:changed", "zen.workspace.zentral.notes.wrap_lines"));
  });

  await test("button opens a sheet inside the slider over the panel; the browser is untouched; second click closes", async () => {
    const btn = toolbar.firstElementChild;
    const before = JSON.stringify([page.parent === slider, page.hidden, page.children.length]);
    btn.click();
    await sleep(30); await flush();
    const sheets = sheetsIn(slider);
    assert.equal(sheets.length, 1);
    assert.equal(sheets[0].hidden, false);
    assert.equal(btn.dataset.active, "true");
    assert.equal(JSON.stringify([page.parent === slider, page.hidden, page.children.length]), before, "page element untouched");
    const ta = sheets[0].querySelector(".zn-editor");
    ta.value = "quick note"; ta.dispatchEvent(new Ev("input", { bubbles: true }));
    btn.click();
    await flush();
    assert.equal(sheets[0].hidden, true);
    assert.equal(btn.dataset.active, "false");
    await sleep(60);
    assert.ok([...disk.keys()].some((k) => k.startsWith("/profile/zentral-notes/") && k.endsWith(".md")), "note saved to the profile folder, not prefs");
  });

  await test("R3 the old reveal strip is gone (S6 B2): even with the stale pref set no strip is created and nothing opens on hover", async () => {
    const P = "zen.workspace.zentral.notes.";
    const strips = () => toolbar.children.filter((e) => e._classes.has("zentral-notes-reveal-strip"));
    prefs.set(P + "reveal_delay_ms", 0);
    prefs.set(P + "reveal_strip", true);
    prefObservers.forEach((o) => o.observe(null, "nsPref:changed", P + "reveal_strip"));
    await sleep(30); await flush();
    assert.equal(strips().length, 0, "no strip, whatever the old pref says");
    prefs.set(P + "reveal_strip", false);
    prefObservers.forEach((o) => o.observe(null, "nsPref:changed", P + "reveal_strip"));
  });

  await test("R2 push page in a panel: the sheet takes a share of the panel height through the reserve variable, released on close", async () => {
    const P = "zen.workspace.zentral.notes.";
    const calls = [];
    const st = document.documentElement.style;
    const [sp, rp] = [st.setProperty, st.removeProperty];
    st.setProperty = (k, v) => calls.push(["set", k, v]);
    st.removeProperty = (k) => calls.push(["remove", k]);
    prefs.set(P + "push_page", false); // slot model: a panel-hosted sheet pushes regardless of this pref
    prefs.set(P + "push_panel_percent", 50);
    const btn = toolbar.firstElementChild;
    btn.click();
    await sleep(30); await flush();
    const reserve = calls.filter((c) => c[1] === "--zentral-notes-panel-reserve");
    assert.deepEqual(reserve[0], ["set", "--zentral-notes-panel-reserve", "300px"], "50% of the 600px page");
    btn.click();
    await flush();
    assert.equal(calls.filter((c) => c[1] === "--zentral-notes-panel-reserve").pop()[0], "remove", "released on close");
    st.setProperty = sp; st.removeProperty = rp;
  });

  await test("dock slot edge can resize its reserved height and remembers the resulting share", async () => {
    const P = "zen.workspace.zentral.notes.";
    let reserve = 0;
    const st = document.documentElement.style;
    const [sp, rp] = [st.setProperty, st.removeProperty];
    st.setProperty = (k, v) => { if (k === "--zentral-notes-panel-reserve") reserve = Number.parseFloat(v) || 0; };
    st.removeProperty = (k) => { if (k === "--zentral-notes-panel-reserve") reserve = 0; };
    page.getBoundingClientRect = () => ({ left: 0, top: 0, right: 400, bottom: 600 - reserve, width: 400, height: 600 - reserve });
    // The real panel root is inset from the window and SHRINKS by the reserve (its URL bar, 40px, lies below the page).
    root.getBoundingClientRect = () => ({ left: 0, top: 12, right: 400, bottom: 640 - reserve, width: 400, height: 628 - reserve });
    prefs.set(P + "push_panel_percent", 50);
    const btn = toolbar.firstElementChild;
    btn.click(); await sleep(30); await flush();
    const sheet = sheetsIn(slider)[0];
    assert.equal(sheet.dataset.slot, "dock");
    assert.equal(reserve, 300, "starts at half of the full 600px panel area");
    const north = sheet.querySelectorAll(".zn-rz").find((g) => g.getAttribute("data-h") === "n");
    assert.ok(north, "docked slot exposes its top resize edge");
    north.dispatchEvent(new Ev("pointerdown", { bubbles: true, button: 0, clientY: 300, pointerId: 41 }));
    sheet.dispatchEvent(new Ev("pointermove", { bubbles: true, clientY: 240, pointerId: 41 }));
    await flush();
    assert.equal(reserve, 360, "dragging the top edge upward increases the slot by 60px");
    sheet.dispatchEvent(new Ev("pointerup", { bubbles: true, pointerId: 41 }));
    await sleep(750); await flush();
    assert.equal(readMeta().shareDock, 0.6, "the user resize is stored as a fraction, not a stale pixel count");
    // A repeated layout must not change the reserved height (base geometry is invariant).
    for (let i = 0; i < 4; i++) { sheet.dispatchEvent(new Ev("resize")); await flush(); }
    assert.equal(reserve, 360, "subsequent layouts do not accumulate the reserve twice");
    const larger = sheet.querySelector(".zn-head").children.find((el) => el.title.startsWith("Larger"));
    assert.ok(larger, "Larger control exists in dock mode");
    larger.dispatchEvent(new Ev("pointerdown", { bubbles: true, button: 0 }));
    await sleep(480); await flush();
    assert.equal(sheet.dataset.size, "span", "holding Larger expands to the full page span");
    assert.equal(reserve, 0, "full-span mode releases the panel's dock reserve");
    larger.dispatchEvent(new Ev("pointerup", { bubbles: true }));
    larger.click(); await flush();
    assert.equal(sheet.dataset.size, "span", "the pointer-up click is swallowed after the hold");
    larger.click(); await flush();
    assert.equal(sheet.dataset.size, "peek", "a subsequent tap returns to the docked peek size");
    btn.click(); await flush();
    st.setProperty = sp; st.removeProperty = rp;
    page.getBoundingClientRect = () => ({ left: 0, top: 0, right: 400, bottom: 600, width: 400, height: 600 });
  });

  await test("V4-R1/R4 quad: in Triple View the sheet is the third slot (root attr + slot marker); a normal panel is not quad", async () => {
    const root = document.documentElement;
    const has = (a) => root.hasAttribute(a);
    const btn = toolbar.firstElementChild;
    btn.click();
    await sleep(30); await flush();
    assert.equal(has("bgalazka-notes-pseudo"), true, "normal panel: pseudo Triple View (page on top, Notes band below)");
    assert.equal(has("bgalazka-quad-view"), true);
    btn.click();
    await flush();
    assert.equal(has("bgalazka-quad-view"), false, "released after closing the pseudo band");
    assert.equal(has("bgalazka-notes-pseudo"), false);
    root.setAttribute("bgalazka-triple-view", "true");
    btn.click();
    await sleep(30); await flush();
    assert.equal(has("bgalazka-quad-view"), false, "Triple View without its middle bar: no quad slot (the card waits, see the W5 tests)");
    assert.ok(floatCard0() && !floatCard0().hidden, "no middle bar yet: the card is the fallback");
    assert.equal(floatCard0().style.top, "0px");
    assert.equal(floatCard0().style.height, "800px", "a fresh floating card fills its safe room");
    btn.click();
    await flush();
    root.removeAttribute("bgalazka-triple-view");
  });

  await test("preferences: hide button, disable and re-enable", async () => {
    const btn = toolbar.firstElementChild;
    prefs.set("zen.workspace.zentral.notes.show_button", false);
    prefObservers.forEach((o) => o.observe(null, "nsPref:changed", "zen.workspace.zentral.notes.show_button"));
    assert.equal(btn.hidden, true);
    prefs.set("zen.workspace.zentral.notes.show_button", true);
    prefObservers.forEach((o) => o.observe(null, "nsPref:changed", "zen.workspace.zentral.notes.show_button"));
    assert.equal(btn.hidden, false);
    prefs.set("zen.workspace.zentral.notes.enabled", false);
    prefObservers.forEach((o) => o.observe(null, "nsPref:changed", "zen.workspace.zentral.notes.enabled"));
    assert.ok(!toolbar.children.some(isNotesBtn), "button removed while disabled");
    prefs.set("zen.workspace.zentral.notes.enabled", true);
    prefObservers.forEach((o) => o.observe(null, "nsPref:changed", "zen.workspace.zentral.notes.enabled"));
    assert.ok(isNotesBtn(toolbar.firstElementChild), "button back when enabled");
  });

  await test("a Triple View / Super Pin bar that appears later gets its own button; Notes MOVES to the bar that was clicked (one Notes at a time)", async () => {
    const box = new El("div"), bar = new El("div");
    bar.className = "bgalazka-super-bar";
    bar.append(new El("button"));
    box.append(bar);
    slider.append(box);
    mutationCallbacks.slice().forEach((cb) => cb([{ addedNodes: [box], removedNodes: [] }]));
    await sleep(120);
    assert.ok(isNotesBtn(bar.firstElementChild));
    toolbar.firstElementChild.click(); await sleep(30); await flush();
    const openSheets = () => sheetsIn(slider).filter((s) => !s.hidden);
    assert.equal(openSheets().length, 1, "first click: the main panel's sheet");
    const first = openSheets()[0].querySelector(".zn-editor");
    dom.state.activeElement = first; first.value = "typed in the first"; first.dispatchEvent(new Ev("input", { bubbles: true })); await flush();
    bar.firstElementChild.click(); await sleep(30); await flush();
    const sheets = sheetsIn(slider);
    assert.equal(sheets.length, 2, "one sheet object per bar that was used");
    assert.equal(openSheets().length, 1, "Notes moved: the first bar's sheet closed, never two at once");
    assert.equal(toolbar.firstElementChild.dataset.active, "false");
    assert.equal(bar.firstElementChild.dataset.active, "true");
    assert.equal(openSheets()[0].querySelector(".zn-editor").value, "typed in the first", "the same note came along");
    // shortcut closes what is open
    const key = windowListeners.find((l) => l.t === "keydown" && l.c === true);
    const press = new Ev("keydown", { key: "N", code: "KeyN", altKey: true, shiftKey: true, ctrlKey: false, metaKey: false });
    key.fn(press);
    assert.ok(press.defaultPrevented);
    await flush();
    assert.ok(sheets.every((s) => s.hidden), "shortcut closed it");
    key.fn(new Ev("keydown", { key: "N", code: "KeyN", altKey: true, shiftKey: true, ctrlKey: false, metaKey: false }));
    await sleep(30); await flush();
    assert.equal(openSheets().length, 1, "shortcut opens one sheet again");
    // bar removed -> its button and sheet are cleaned up
    box.remove();
    mutationCallbacks.slice().forEach((cb) => cb([{ addedNodes: [], removedNodes: [box] }]));
    await sleep(120);
    assert.equal(sheetsIn(slider).length, 1);
  });

  await test("Triple View <-> one panel (S6 B2): no hover strips, and Notes is never open on two bars at once", async () => {
    const P = "zen.workspace.zentral.notes.";
    const box = new El("div"), bar = new El("div");
    bar.className = "bgalazka-super-bar";
    bar.append(new El("button"));
    box.append(bar);
    slider.append(box);
    mutationCallbacks.slice().forEach((cb) => cb([{ addedNodes: [box], removedNodes: [] }]));
    await sleep(120);
    for (const b of [toolbar.firstElementChild, bar.firstElementChild]) if (b.dataset.active === "true") b.click(); // earlier tests may leave a sheet open
    await flush();
    prefs.set(P + "reveal_delay_ms", 0);
    const strips = () => [toolbar, bar].reduce((n, b) => n + b.children.filter((e) => e._classes.has("zentral-notes-reveal-strip")).length, 0);
    assert.equal(strips(), 0, "no hover strip on any bar");
    const openSheets = () => sheetsIn(slider).filter((x) => x.hidden === false).length;
    // Triple View: the request from either bar lands between the cards; hammering both buttons never opens two
    document.documentElement.setAttribute("bgalazka-triple-view", "true");
    toolbar.firstElementChild.click();
    bar.firstElementChild.click();
    await sleep(60); await flush();
    assert.ok(openSheets() <= 1, "at most one open sheet after two quick requests in Triple View");
    // back to one panel
    document.documentElement.removeAttribute("bgalazka-triple-view");
    await sleep(60); await flush();
    assert.ok(openSheets() <= 1, "at most one open sheet after leaving Triple View");
    assert.equal(strips(), 0, "still no strips");
    for (const b of [toolbar.firstElementChild, bar.firstElementChild]) if (b.dataset.active === "true") b.click();
    await flush();
    box.remove();
    mutationCallbacks.slice().forEach((cb) => cb([{ addedNodes: [], removedNodes: [box] }]));
    await sleep(120);
  });

  await test("W5: shortcut while the panel is hidden (autohide) brings the panel back through the reveal event, then docks the sheet in it", async () => {
    const key = windowListeners.find((l) => l.t === "keydown" && l.c === true);
    const press = () => key.fn(new Ev("keydown", { key: "N", code: "KeyN", altKey: true, shiftKey: true, ctrlKey: false, metaKey: false }));
    const html = document.documentElement;
    const floatCard = () => html.children.find((c) => c._classes.has("zentral-notes-sheet") && c.dataset.host === "float");
    if (sheetsIn(slider).some((s) => !s.hidden)) { press(); await flush(); }
    assert.ok(sheetsIn(slider).every((s) => s.hidden), "start with every panel sheet closed");
    html.setAttribute("bgalazka-hover-panel-enabled", "true");
    html.setAttribute("bgalazka-hover-panel-hidden", "true");
    dom.state.activeElement = url; // focus is still inside the hidden panel
    // The panel suite answers the event like ZentralPanelHover does: it slides the panel back.
    const events = [];
    const realDispatch = document.dispatchEvent;
    document.dispatchEvent = (ev) => { events.push(ev.type); if (ev.type === "zentral-notes-request-reveal") setTimeout(() => html.removeAttribute("bgalazka-hover-panel-hidden"), 20); return true; };
    press(); await sleep(150); await flush();
    document.dispatchEvent = realDispatch;
    assert.deepEqual(events.filter((t) => t === "zentral-notes-request-reveal"), ["zentral-notes-request-reveal"], "exactly one reveal request");
    assert.ok(sheetsIn(slider).some((s) => !s.hidden), "the sheet opened in the panel that came back");
    assert.equal(floatCard()?.hidden ?? true, true, "no card next to the panel");
    press(); await flush();
    assert.ok(sheetsIn(slider).every((s) => s.hidden), "and closes with the same shortcut");
    html.removeAttribute("bgalazka-hover-panel-enabled");
    html.removeAttribute("bgalazka-hover-panel-hidden");
    dom.state.activeElement = null;
  });

  await test("W5: a panel that does not answer the reveal request leaves the card as the fallback, and the card is not pulled into the hidden panel again", async () => {
    const key = windowListeners.find((l) => l.t === "keydown" && l.c === true);
    const press = () => key.fn(new Ev("keydown", { key: "N", code: "KeyN", altKey: true, shiftKey: true, ctrlKey: false, metaKey: false }));
    const html = document.documentElement;
    const floatCard = () => html.children.find((c) => c._classes.has("zentral-notes-sheet") && c.dataset.host === "float");
    html.setAttribute("bgalazka-hover-panel-enabled", "true");
    html.setAttribute("bgalazka-hover-panel-hidden", "true");
    press(); await sleep(900); await flush();
    assert.ok(floatCard() && !floatCard().hidden, "no answer within the wait: the card opened");
    assert.ok(sheetsIn(slider).every((s) => s.hidden), "no sheet on the hidden bar");
    mutationCallbacks.slice().forEach((cb) => cb([{ type: "attributes", addedNodes: [], removedNodes: [] }]));
    await sleep(120); await flush();
    assert.ok(!floatCard().hidden && sheetsIn(slider).every((s) => s.hidden), "a later sync does not move the card into the hidden panel");
    press(); await flush();
    assert.equal(floatCard().hidden, true, "closes with the same shortcut");
    html.removeAttribute("bgalazka-hover-panel-enabled");
    html.removeAttribute("bgalazka-hover-panel-hidden");
  });

  await test("W5: the card and a panel are never open together: the panel appearing pulls an open card into it; both orderings", async () => {
    const key = windowListeners.find((l) => l.t === "keydown" && l.c === true);
    const press = () => key.fn(new Ev("keydown", { key: "N", code: "KeyN", altKey: true, shiftKey: true, ctrlKey: false, metaKey: false }));
    const html = document.documentElement;
    const floatCard = () => html.children.find((c) => c._classes.has("zentral-notes-sheet") && c.dataset.host === "float");
    const syncNow = async () => { mutationCallbacks.slice().forEach((cb) => cb([{ type: "attributes", addedNodes: [], removedNodes: [] }])); await sleep(150); await flush(); };
    // order 1: no panel, card open, then the panel opens
    root.removeAttribute("open");
    await syncNow();
    press(); await sleep(40); await flush();
    assert.ok(floatCard() && !floatCard().hidden, "no panel: the card");
    assert.ok(sheetsIn(slider).every((s) => s.hidden));
    root.setAttribute("open", "");
    await syncNow();
    assert.equal(floatCard().hidden, true, "the panel opened: the card closed");
    assert.ok(sheetsIn(slider).some((s) => !s.hidden), "and Notes re-opened inside the panel");
    // order 2: panel open with Notes, the panel closes (Notes goes with it), the shortcut gives the card, the panel returns
    root.removeAttribute("open");
    await syncNow();
    press(); await sleep(40); await flush(); // closes whatever is still open
    if (!floatCard() || floatCard().hidden) { press(); await sleep(40); await flush(); }
    assert.ok(floatCard() && !floatCard().hidden, "panel gone: the card again");
    root.setAttribute("open", "");
    await syncNow();
    assert.equal(floatCard().hidden, true);
    assert.equal(sheetsIn(slider).filter((s) => !s.hidden).length, 1, "exactly one Notes");
    press(); await flush();
  });

  await test("W5 Triple View: both bars open the sheet between the cards, the top bar's button follows, never the card", async () => {
    const html = document.documentElement;
    const floatCard = () => html.children.find((c) => c._classes.has("zentral-notes-sheet") && c.dataset.host === "float");
    const box = new El("div"), bar = new El("div");
    bar.className = "bgalazka-super-bar";
    bar.append(new El("button"));
    box.append(bar);
    slider.append(box);
    html.setAttribute("bgalazka-triple-view", "true");
    mutationCallbacks.slice().forEach((cb) => cb([{ addedNodes: [box], removedNodes: [] }]));
    await sleep(120);
    const top = toolbar.firstElementChild, mid = bar.firstElementChild;
    top.click(); await sleep(40); await flush();
    const open = () => sheetsIn(slider).filter((s) => !s.hidden);
    assert.equal(open().length, 1);
    assert.equal(open()[0].dataset.slot, "gap", "between the two cards");
    assert.equal(mid.dataset.active, "true");
    assert.equal(top.dataset.active, "true", "the top bar's button shows that Notes is open");
    assert.equal(floatCard()?.hidden ?? true, true, "no card");
    top.click(); await flush();
    assert.equal(open().length, 0, "the top bar's button closes it again");
    assert.equal(top.dataset.active, "false");
    mid.click(); await sleep(40); await flush();
    assert.equal(open().length, 1);
    mid.click(); await flush();
    html.removeAttribute("bgalazka-triple-view");
    box.remove();
    mutationCallbacks.slice().forEach((cb) => cb([{ addedNodes: [], removedNodes: [box] }]));
    await sleep(120);
  });

  /* 16.7 — the owner's one Notes ask (2026-12-06): "if notes is in panel and panel is active and open but hidden,
   * clicking on note/reminder pseudo-tab should reveal it". The pseudo-tab route ends in `showNotes("")`, whose
   * early return answered an OPEN sheet without asking whether that sheet could be seen — so an autohidden panel
   * stayed hidden and the click did nothing visible. `showNotes` now asks for the reveal (the same one-event
   * contract the shortcut has used since S6 W5) before it returns a hidden host. */
  await test("16.7: a pseudo-tab request reveals a panel that is open but hidden, and still does nothing when visible", async () => {
    const html = document.documentElement;
    root.setAttribute("open", "");
    if (floatCard0() && !floatCard0().hidden) floatCard0().querySelector(".zn-btn"); // no-op: keeps the linter honest
    // Open Notes on the primary bar, the ordinary way.
    if (!sheetsIn(slider).some((s) => !s.hidden)) { toolbar.firstElementChild.click(); await sleep(40); await flush(); }
    assert.ok(sheetsIn(slider).some((s) => !s.hidden), "Notes is open inside the panel");
    const events = [];
    const realDispatch = document.dispatchEvent;
    let answerReveal = true;
    document.dispatchEvent = (ev) => {
      events.push(ev.type);
      // The panel suite answers like ZentralPanelHover does: it slides the panel back.
      if (ev.type === "zentral-notes-request-reveal" && answerReveal) setTimeout(() => html.removeAttribute("bgalazka-hover-panel-hidden"), 20);
      return true;
    };
    const revealRequests = () => events.filter((t) => t === "zentral-notes-request-reveal").length;
    try {
      // (a) visible panel: a request must not ask for a reveal.
      html.removeAttribute("bgalazka-hover-panel-hidden");
      await win.__zentralNotesTestSeam.sidebar.showNotes("");
      assert.equal(revealRequests(), 0, "a visible panel is not asked to reveal itself");
      assert.ok(sheetsIn(slider).some((s) => !s.hidden), "and the open sheet is still the one returned");

      // (b) open but hidden: the request reveals it.
      html.setAttribute("bgalazka-hover-panel-enabled", "true");
      html.setAttribute("bgalazka-hover-panel-hidden", "true");
      const handle = await win.__zentralNotesTestSeam.sidebar.showNotes("");
      assert.equal(revealRequests(), 1, "exactly one reveal request for one request: " + JSON.stringify(events));
      assert.equal(html.hasAttribute("bgalazka-hover-panel-hidden"), false, "the panel is visible again");
      assert.ok(handle, "the same sheet is returned, not a second Notes");

      // (c) the panel does not answer: the sheet still comes back, and nothing is opened twice.
      html.setAttribute("bgalazka-hover-panel-hidden", "true");
      answerReveal = false;
      events.length = 0;
      const sheet = sheetsIn(slider).filter((s) => !s.hidden).length;
      await win.__zentralNotesTestSeam.sidebar.showNotes("");
      assert.equal(revealRequests(), 1, "one request was made");
      assert.equal(html.hasAttribute("bgalazka-hover-panel-hidden"), true, "an unanswering panel stays hidden");
      assert.equal(sheetsIn(slider).filter((s) => !s.hidden).length, sheet, "and no second sheet was built");
      html.removeAttribute("bgalazka-hover-panel-hidden");
      html.removeAttribute("bgalazka-hover-panel-enabled");
    } finally {
      answerReveal = true;
      document.dispatchEvent = realDispatch;
      if (sheetsIn(slider).some((s) => !s.hidden)) { toolbar.firstElementChild.click(); await flush(); }
      await sleep(120);
    }
  });

  await test("dock to sidebar: button appears in the sidebar row, card opens beside the sidebar, toggle cleans up", async () => {
    root.removeAttribute("open"); // the card is the no-panel fallback (S6 W5): the next tests run with the panel closed
    const toolbox = new El("div"); toolbox.id = "navigator-toolbox";
    const bottom = new El("div"); bottom.id = "zen-sidebar-bottom-buttons";
    toolbox.append(bottom);
    document.body.append(toolbox);
    // fake geometry: sidebar 0..280 wide on the left, content to its right
    toolbox.getBoundingClientRect = () => ({ left: 0, top: 0, right: 280, bottom: 800, width: 280, height: 800 });
    const content = new El("div"); content.id = "appcontent";
    content.getBoundingClientRect = () => ({ left: 280, top: 30, right: 1200, bottom: 800, width: 920, height: 770 });
    document.body.append(content);
    // close anything open from earlier steps (shortcut toggles all)
    for (const s of sheetsIn(slider)) if (!s.hidden) windowListeners.find((l) => l.t === "keydown" && l.c === true).fn(new Ev("keydown", { key: "N", code: "KeyN", altKey: true, shiftKey: true, ctrlKey: false, metaKey: false }));
    await flush();
    const trigger = () => prefObservers.forEach((o) => o.observe(null, "nsPref:changed", "zen.workspace.zentral.notes.dock_sidebar"));
    assert.ok(!bottom.children.some(isNotesBtn), "off by default: no sidebar button");
    prefs.set("zen.workspace.zentral.notes.dock_sidebar", true); trigger();
    const sbtn = bottom.children.find(isNotesBtn);
    assert.ok(sbtn, "sidebar button added");
    sbtn.click(); await sleep(30); await flush();
    const card = document.documentElement.children.find((c) => c._classes.has("zentral-notes-sheet") && c.dataset.host === "dock");
    assert.ok(card, "dock card exists");
    assert.equal(card.hidden, false);
    assert.equal(sbtn.dataset.active, "true");
    assert.equal(card.style.left, "286px", "starts at the sidebar's content edge (280) plus the 6px margin");
    assert.equal(card.style.top, "30px", "fresh card starts at the available content top");
    assert.equal(card.style.height, "770px", "fresh card fills the available content height");
    // sidebar on the right: the card sits to its left
    toolbox.getBoundingClientRect = () => ({ left: 920, top: 0, right: 1200, bottom: 800, width: 280, height: 800 });
    card.querySelector(".zn-btn"); // layout is rAF-driven; trigger via the pref refresh path
    prefObservers.forEach((o) => o.observe(null, "nsPref:changed", "zen.workspace.zentral.notes.dock_sidebar")); await flush();
    assert.equal(Number.parseInt(card.style.left) + Number.parseInt(card.style.width) + 6 <= 920, true, "right-hand sidebar: card ends at the sidebar's edge");
    sbtn.click(); await flush();
    assert.equal(card.hidden, true);
    assert.equal(sbtn.dataset.active, "false");
    prefs.set("zen.workspace.zentral.notes.dock_sidebar", false); trigger();
    assert.ok(!bottom.children.some(isNotesBtn), "toggle off removes the sidebar button");
  });


  const keyOf = (spec) => new Ev("keydown", { key: spec.key, code: spec.code, altKey: !!spec.alt, shiftKey: !!spec.shift, ctrlKey: !!spec.ctrl, metaKey: false });
  const press = (spec) => windowListeners.find((l) => l.t === "keydown" && l.c === true).fn(keyOf(spec));
  const outside = (target) => windowListeners.filter((l) => l.t === "mousedown" && l.c === true).forEach((l) => l.fn(new Ev("mousedown", { target, bubbles: true })));
  const floatCard = () => document.documentElement.children.find((c) => c._classes.has("zentral-notes-sheet") && c.dataset.host === "float");

  await test("panel autohide owns pointer-away hiding; outside-click collapse stays hidden and never leaves a second Notes reveal strip", async () => {
    const html = document.documentElement;
    root.setAttribute("open", "");
    html.setAttribute("bgalazka-triple-view", "true");
    const box = new El("div"), bar = new El("div");
    bar.className = "bgalazka-super-bar";
    bar.append(new El("button"));
    box.append(bar);
    slider.append(box);
    mutationCallbacks.slice().forEach((cb) => cb([{ type: "childList", addedNodes: [box], removedNodes: [] }]));
    await sleep(120);

    bar.firstElementChild.click();
    await sleep(40); await flush();
    const first = sheetsIn(slider).find((s) => !s.hidden);
    assert.ok(first, "the Triple View bar opened Notes");
    const hover = first.querySelector(".zn-hover-btn");
    assert.ok(hover, "panel-hosted Notes exposes its autohide control");
    hover.click(); // Autohide: pointer-away (the panel owns the actual hide)
    await sleep(720); await flush();
    assert.equal(first.dataset.dock, "hover");
    assert.equal(first.dataset.collapsed, undefined, "pointer-away alone does not fold Notes inside the panel");
    assert.equal(slider.children.filter((e) => e._classes.has("zentral-notes-reveal")).length, 0, "no second Notes reveal target");

    const syncPanelVisibility = () => mutationCallbacks.slice().forEach((cb) => cb([{ type: "attributes", attributeName: "bgalazka-hover-panel-hidden", addedNodes: [], removedNodes: [] }]));
    html.setAttribute("bgalazka-hover-panel-enabled", "true");
    html.setAttribute("bgalazka-hover-panel-hidden", "true");
    syncPanelVisibility();
    await sleep(30);
    assert.equal(first.dataset.collapsed, "true", "Notes enters its hidden state with the parent panel");
    assert.equal(slider.children.filter((e) => e._classes.has("zentral-notes-reveal")).length, 0, "the parent panel remains the only reveal target");
    html.removeAttribute("bgalazka-hover-panel-hidden");
    syncPanelVisibility();
    await sleep(30);
    assert.equal(first.dataset.collapsed, "true", "Notes stays collapsed after the parent panel is revealed");
    const notesReveal = slider.children.find((e) => e._classes.has("zentral-notes-reveal"));
    assert.ok(notesReveal, "the collapsed Notes sheet gets one local hover target inside the now-visible panel");
    assert.equal(slider.children.filter((e) => e._classes.has("zentral-notes-reveal")).length, 1, "there is only one Notes reveal target");
    await sleep(500); // Ignore the reveal target being inserted under the pointer during the panel's own reveal.
    notesReveal.dispatchEvent(new Ev("mouseenter", { bubbles: true }));
    await sleep(160); await flush();
    assert.equal(first.dataset.collapsed, undefined, "hovering the Notes reveal target opens the sheet");
    assert.equal(slider.children.filter((e) => e._classes.has("zentral-notes-reveal")).length, 0, "the Notes reveal target is removed after opening");
    html.removeAttribute("bgalazka-hover-panel-enabled");

    hover.click(); // Switch the same mode to outside-click.
    outside(page);
    await flush();
    assert.equal(first.dataset.collapsed, "true", "an outside press folds Notes");
    const strip = slider.children.find((e) => e._classes.has("zentral-notes-reveal"));
    assert.ok(strip, "one reveal target belongs to the one folded Notes instance");

    // The reveal element is a childList mutation in the real DOM; that sync must not mistake
    // the folded instance for a closed sheet and restore it through `followKind`.
    mutationCallbacks.slice().forEach((cb) => cb([{ type: "childList", target: slider, addedNodes: [strip], removedNodes: [] }]));
    await sleep(120); await flush();
    assert.equal(first.dataset.collapsed, "true", "the sync pass does not immediately reopen it");
    assert.equal(slider.children.filter((e) => e._classes.has("zentral-notes-reveal")).length, 1, "there is still exactly one reveal target");
    hover.click(); // Third click: turn autohide off and restore the normal pinned state for later tests.
    await flush();
    assert.equal(first.dataset.collapsed, undefined);

    html.removeAttribute("bgalazka-triple-view");
    toolbar.firstElementChild.click();
    await sleep(40); await flush();
    assert.equal(first.hidden, true, "opening the primary host closes the folded Triple View instance");
    assert.equal(slider.children.filter((e) => e._classes.has("zentral-notes-reveal")).length, 0, "closing the old host removes its reveal target");
    assert.equal(sheetsIn(slider).filter((s) => !s.hidden).length, 1, "only the new primary Notes instance is shown");
    toolbar.firstElementChild.click();
    await flush();

    box.remove();
    mutationCallbacks.slice().forEach((cb) => cb([{ type: "childList", addedNodes: [], removedNodes: [box] }]));
    await sleep(120);
    root.removeAttribute("open");
  });

  await test("Customize toolbar widget: created once, icon is the Notes drawing, click goes to the pressed window, follows the enable switch", async () => {
    const def = cui.widgets.get("zentral-notes-toolbar-button");
    assert.ok(def, "widget registered");
    assert.equal(def.label, "Notes");
    assert.equal(def.defaultArea, undefined, "only in the palette until the person places it");
    def.onCreated({ ownerDocument: document });
    const st = document.getElementById("zentral-notes-toolbar-style");
    assert.ok(st, "icon rule lives in a window style element, not an inline style on one node");
    const css = decodeURIComponent(st.textContent);
    assert.ok(css.includes("#zentral-notes-toolbar-button{list-style-image:url(\"data:image/svg+xml"), "rule targets the widget id");
    assert.ok(css.includes("M15.5 3H5a2 2 0 0 0-2 2v14"), "same drawing as every other Notes icon");
    assert.ok(css.includes("context-stroke") && css.includes("-moz-context-properties:fill,stroke"), "SVG may take the toolbar's text color");
    def.onCreated({ ownerDocument: document });
    assert.equal(document.documentElement.all().filter((e) => e.id === "zentral-notes-toolbar-style").length, 1, "style added once per window");
    let toggled = 0; const real = win.__zentralNotesToggle; win.__zentralNotesToggle = () => { toggled++; real(); };
    def.onCommand({ target: { ownerGlobal: win } });
    assert.equal(toggled, 1, "the command reaches the window the button was pressed in");
    def.onCommand({ target: { ownerGlobal: {} } }); // a window without Notes: nothing happens, no throw
    win.__zentralNotesToggle = real;
    await flush();
    for (const s of sheetsIn(slider)) if (!s.hidden) press({ key: "N", code: "KeyN", alt: true, shift: true });
    await flush();
    prefs.set("zen.workspace.zentral.notes.enabled", false);
    prefObservers.forEach((o) => o.observe(null, "nsPref:changed", "zen.workspace.zentral.notes.enabled"));
    assert.equal(cui.widgets.size, 0, "disabled: widget removed");
    prefs.set("zen.workspace.zentral.notes.enabled", true);
    prefObservers.forEach((o) => o.observe(null, "nsPref:changed", "zen.workspace.zentral.notes.enabled"));
    assert.equal(cui.widgets.size, 1, "enabled: widget back");
  });

  await test("global shortcuts from the shared table open the standalone card; it keeps clear of the native sidebar", async () => {
    const toolbox = document.getElementById("navigator-toolbox");
    assert.ok(toolbox, "left over from the dock test");
    toolbox.getBoundingClientRect = () => ({ left: 920, top: 0, right: 1200, bottom: 800, width: 280, height: 800 });
    prefs.set("zen.workspace.zentral.notes.shortcuts", JSON.stringify({ openFloating: "Alt+Shift+F", quickNew: "Alt+Shift+Q", span: "Ctrl+Alt+J" }));
    for (const s of document.documentElement.all().filter((c) => c._classes.has("zentral-notes-sheet") && !c.hidden)) press({ key: "N", code: "KeyN", alt: true, shift: true });
    await flush();
    press({ key: "F", code: "KeyF", alt: true, shift: true });
    await sleep(40); await flush();
    const card = floatCard();
    assert.ok(card && !card.hidden, "Alt+Shift+F opened the standalone card");
    assert.equal(card.style.left, "10px", "sidebar on the right: the card starts on the LEFT (4px margin + 6px)");
    assert.equal(card.style.width, "448px");
    assert.equal(card.dataset.geo, "on");
    prefs.set("zen.workspace.zentral.notes.avoid_sidebar", false);
    prefObservers.forEach((o) => o.observe(null, "nsPref:changed", "zen.workspace.zentral.notes.avoid_sidebar")); await flush();
    assert.equal(card.style.left, "742px", "option off: the old place at the right edge (1200 - 460 - 4 + 6)");
    prefs.set("zen.workspace.zentral.notes.avoid_sidebar", true);
    prefObservers.forEach((o) => o.observe(null, "nsPref:changed", "zen.workspace.zentral.notes.avoid_sidebar")); await flush();
    assert.equal(card.style.left, "10px");
    toolbox.getBoundingClientRect = () => ({ left: 0, top: 0, right: 280, bottom: 800, width: 280, height: 800 });
    prefObservers.forEach((o) => o.observe(null, "nsPref:changed", "zen.workspace.zentral.notes.avoid_sidebar")); await flush();
    assert.ok(Number.parseInt(card.style.left) >= 280, "sidebar on the left: the card sits right of it");
  });

  await test("top layer only while focused: raised on open and on a press inside, dropped (attribute removed, still visible) by a press outside", async () => {
    const card = floatCard();
    assert.equal(card.getAttribute("popover"), "manual", "raised when it opened");
    assert.equal(card._pop, true);
    outside(page);
    assert.equal(card.getAttribute("popover"), null, "attribute removed on drop, or the card would vanish (display:none)");
    assert.equal(card._pop, false);
    assert.equal(card.hidden, false, "still visible, now an ordinary layer below Big Preview");
    const before = card.shown;
    card.dispatchEvent(new Ev("pointerdown", { bubbles: true, button: 0 }));
    assert.equal(card._pop, true, "pressing inside raises it again");
    assert.equal(card.shown, before + 1);
    card.dispatchEvent(new Ev("pointerdown", { bubbles: true, button: 0 }));
    dom.state.activeElement = card.querySelector(".zn-editor");
    card.dispatchEvent(new Ev("pointerdown", { bubbles: true, button: 0 }));
    assert.equal(card.shown, before + 1, "no hide/show churn while it is already on top and focused (it would blur the editor)");
  });

  await test("window pin: kept open by default; unpinned closes on an outside press but not on the sidebar, the bar button or itself", async () => {
    const card = floatCard();
    const keep = card.querySelector(".zn-keep-btn");
    assert.equal(keep.classList.contains("is-on"), true, "pinned by default (the old behavior)");
    outside(page);
    assert.equal(card.hidden, false, "pinned: outside press does not close");
    keep.click();
    assert.equal(keep.classList.contains("is-on"), false);
    outside(document.getElementById("navigator-toolbox"));
    assert.equal(card.hidden, false, "native sidebar is exempt");
    const stray = new El("div"); stray.className = "zentral-notes-btn"; document.body.append(stray);
    outside(stray);
    assert.equal(card.hidden, false, "a Notes button is exempt (its own click toggles)");
    outside(card.querySelector(".zn-editor"));
    assert.equal(card.hidden, false, "a press inside is not outside");
    stray.remove();
    outside(page);
    await flush();
    assert.equal(card.hidden, true, "unpinned: pressing the page closes it");
    assert.ok(!windowListeners.some((l) => l.t === "mousedown"), "the outside listener exists only while open");
    await sleep(700);
    assert.equal(readMeta().pinned, false, "the pin state is remembered");
    press({ key: "F", code: "KeyF", alt: true, shift: true });
    await sleep(40); await flush();
    assert.equal(card.querySelector(".zn-keep-btn").classList.contains("is-on"), false, "and restored on the next open");
    card.querySelector(".zn-keep-btn").click();
    assert.equal(card.querySelector(".zn-keep-btn").classList.contains("is-on"), true);
  });

  await test("hover reveal (V4-R5): the standalone card never tucks; an outside press leaves an unpinned card to the pin rules only", async () => {
    const card = floatCard();
    const keep = card.querySelector(".zn-keep-btn");
    const strips = () => document.documentElement.children.filter((c) => c._classes.has("zentral-notes-reveal"));
    prefs.set("zen.workspace.zentral.notes.hover_reveal", true);
    if (keep.classList.contains("is-on")) keep.click();
    press({ key: "F", code: "KeyF", alt: true, shift: true });
    await sleep(40); await flush();
    press({ key: "F", code: "KeyF", alt: true, shift: true });
    await sleep(40); await flush();
    assert.equal(card.dataset.tucked, undefined, "no tuck state exists any more");
    assert.equal(strips().length, 0, "the standalone card has no reveal strip (hover mode belongs to panel-hosted sheets)");
    prefs.set("zen.workspace.zentral.notes.hover_reveal", false);
    if (!keep.classList.contains("is-on")) keep.click();
    assert.equal(keep.classList.contains("is-on"), true);
  });

  await test("hold Larger: tap = larger / smaller, hold = fill the whole area, the click that ends a hold does nothing", async () => {
    const card = floatCard();
    const btn = card.querySelector(".zn-head").children.find((b) => b.title.startsWith("Larger"));
    assert.ok(btn);
    const tap = () => { btn.dispatchEvent(new Ev("pointerdown", { bubbles: true, button: 0 })); btn.dispatchEvent(new Ev("pointerup", { bubbles: true })); btn.click(); };
    tap(); await flush();
    assert.equal(card.dataset.size, "full");
    assert.equal(card.style.height, "800px", "Larger never shrinks a new full-height card");
    tap(); await flush();
    assert.equal(card.dataset.size, "peek");
    btn.dispatchEvent(new Ev("pointerdown", { bubbles: true, button: 0 }));
    await sleep(520);
    btn.dispatchEvent(new Ev("pointerup", { bubbles: true })); btn.click(); await flush();
    assert.equal(card.dataset.size, "span", "held: fills all the free space");
    assert.ok(Number.parseInt(card.style.width) > 800, "wider than the usual card");
    tap(); await flush();
    assert.equal(card.dataset.size, "peek", "a tap on a spanned card goes back");
    // pointer leaves before the hold time: nothing fires
    btn.dispatchEvent(new Ev("pointerdown", { bubbles: true, button: 0 }));
    btn.dispatchEvent(new Ev("pointerleave", { bubbles: true }));
    await sleep(520);
    assert.equal(card.dataset.size, "peek");
  });

  await test("drag the title bar and resize a grip: frame-throttled, saved once on release, restored on reopen, reset by double click", async () => {
    const card = floatCard();
    const px = (v) => Number.parseInt(v);
    // a real element reports where it is; the fake one needs to be told
    card.getBoundingClientRect = () => ({ left: px(card.style.left), top: px(card.style.top), width: px(card.style.width), height: px(card.style.height), right: 0, bottom: 0 });
    document.getElementById("navigator-toolbox").getBoundingClientRect = () => ({ left: 920, top: 0, right: 1200, bottom: 800, width: 280, height: 800 });
    prefObservers.forEach((o) => o.observe(null, "nsPref:changed", "zen.workspace.zentral.notes.avoid_sidebar")); await flush();
    // Exercise move and growth with a smaller box; a fresh full-height box cannot move upward or grow.
    card.style.top = "200px"; card.style.height = "500px";
    const s0 = { x: px(card.style.left), y: px(card.style.top), w: px(card.style.width), h: px(card.style.height) };
    assert.equal(s0.x, 10, "default place: left of the right-hand sidebar");
    const head = card.querySelector(".zn-head");
    head.dispatchEvent(new Ev("pointerdown", { bubbles: true, button: 0, clientX: 100, clientY: 100, pointerId: 1 }));
    const rafBefore = raf.length;
    for (let i = 1; i <= 30; i++) card.dispatchEvent(new Ev("pointermove", { bubbles: true, clientX: 100 + i * 2, clientY: 100 - i, pointerId: 1 }));
    assert.equal(raf.length - rafBefore, 1, "thirty pointer events schedule ONE frame of work");
    assert.equal(card.dataset.dragging, "true");
    raf.splice(0).forEach((f) => f());
    assert.equal(card.style.left, s0.x + 60 + "px", "moved by the pointer distance");
    assert.equal(card.style.top, s0.y - 30 + "px", "dragged up");
    card.dispatchEvent(new Ev("pointermove", { bubbles: true, clientX: 160, clientY: 99999, pointerId: 1 }));
    raf.splice(0).forEach((f) => f());
    assert.equal(px(card.style.top) + px(card.style.height), 800, "dragged far down: stops at the window's lower edge");
    card.dispatchEvent(new Ev("pointermove", { bubbles: true, clientX: 160, clientY: 70, pointerId: 1 }));
    raf.splice(0).forEach((f) => f());
    assert.equal(readMeta().geo?.float, undefined, "nothing is written while dragging");
    card.dispatchEvent(new Ev("pointerup", { bubbles: true, pointerId: 1 }));
    assert.equal(card.dataset.dragging, undefined);
    await sleep(700);
    assert.deepEqual(JSON.parse(JSON.stringify(readMeta().geo.float)), { x: s0.x + 60, y: s0.y - 30, w: s0.w, h: s0.h });
    assert.equal(readMeta().size, "peek");
    // the click that ends a title drag must not open the notes list
    const clickEv = new Ev("click", { bubbles: true }); head.dispatchEvent(clickEv);
    assert.equal(clickEv.stopped, true, "swallowed once");
    // resize from the south-east grip
    const se = card.querySelectorAll(".zn-rz").find((g) => g.getAttribute("data-h") === "se");
    se.dispatchEvent(new Ev("pointerdown", { bubbles: true, button: 0, clientX: 400, clientY: 400, pointerId: 2 }));
    card.dispatchEvent(new Ev("pointermove", { bubbles: true, clientX: 440, clientY: 420, pointerId: 2 }));
    raf.splice(0).forEach((f) => f());
    assert.equal(px(card.style.width), s0.w + 40);
    assert.equal(px(card.style.height), s0.h + 20);
    assert.equal(px(card.style.left), s0.x + 60, "a south-east drag leaves the origin where it is");
    card.dispatchEvent(new Ev("pointerup", { bubbles: true, pointerId: 2 }));
    const resized = card.style.width;
    // close and reopen: the place is remembered
    press({ key: "F", code: "KeyF", alt: true, shift: true }); await flush();
    assert.equal(card.hidden, true);
    press({ key: "F", code: "KeyF", alt: true, shift: true }); await sleep(40); await flush();
    assert.equal(card.style.width, resized, "size restored");
    assert.equal(card.style.left, s0.x + 60 + "px", "position restored");
    // a window that got smaller pulls the card back inside
    win.innerWidth = 500;
    windowListeners.filter((l) => l.t === "resize").forEach((l) => l.fn()); await flush();
    assert.ok(px(card.style.left) + px(card.style.width) <= 500, "kept inside the window");
    win.innerWidth = 1200;
    windowListeners.filter((l) => l.t === "resize").forEach((l) => l.fn()); await flush();
    // double click on the empty title bar resets
    head.dispatchEvent(new Ev("dblclick", { bubbles: true, target: head }));
    await flush();
    assert.equal(card.style.width, s0.w + "px", "back to the default size");
    assert.equal(card.style.left, s0.x + "px");
    await sleep(700);
    assert.equal(readMeta().geo.float, undefined, "stored position removed");
    // a press on a header button never starts a drag
    const closeBtn = head.children[head.children.length - 1];
    const framesBefore = raf.length; // the chrome watcher may have a settle frame queued of its own
    closeBtn.dispatchEvent(new Ev("pointerdown", { bubbles: true, button: 0, clientX: 5, clientY: 5, pointerId: 3 }));
    card.dispatchEvent(new Ev("pointermove", { bubbles: true, clientX: 300, clientY: 300, pointerId: 3 }));
    assert.equal(raf.length, framesBefore, "no frame scheduled: buttons are not drag handles");
  });

  await test("S6 card-as-panel: dragging past an edge docks the card (full height, flush), push comes from that side only while docked", async () => {
    const card = floatCard();
    const html = document.documentElement;
    const px = (v) => Number.parseInt(v);
    const tabbox = new El("div"); tabbox.id = "tabbrowser-tabbox"; document.body.append(tabbox);
    tabbox.getBoundingClientRect = () => ({ left: 0, top: 0, right: 920, bottom: 800, width: 920, height: 800 });
    const head = card.querySelector(".zn-head");
    const sx = px(card.style.left), beforeDockHeight = card.style.height;
    head.dispatchEvent(new Ev("pointerdown", { bubbles: true, button: 0, clientX: 300, clientY: 100, pointerId: 11 }));
    card.dispatchEvent(new Ev("pointermove", { bubbles: true, clientX: 300 - sx - 60, clientY: 100, pointerId: 11 }));
    raf.splice(0).forEach((f) => f());
    // like the panel: the card follows the pointer and a dashed ghost previews the dock strip (no morphing)
    const ghostEl = () => document.documentElement.all().find((c) => c._classes.has("zentral-notes-ghost"));
    assert.equal(ghostEl()?.dataset.active, "true", "pushed 60px past the left edge: the ghost shows");
    assert.equal(ghostEl().style.left, "0px");
    assert.equal(ghostEl().style.top, "0px", "the preview is a full-height strip");
    assert.equal(ghostEl().style.height, "800px");
    assert.equal(card.style.left, "0px", "the card itself is just clamped inside the room");
    assert.equal(card.style.height, beforeDockHeight, "the card keeps its own size while it is dragged");
    card.dispatchEvent(new Ev("pointerup", { bubbles: true, pointerId: 11 }));
    await flush();
    assert.equal(ghostEl().dataset.active, undefined, "released: the ghost is gone");
    assert.equal(card.dataset.docked, "left");
    assert.equal(readMeta().cardDock ?? "", "", "written lazily");
    await sleep(700);
    assert.equal(readMeta().cardDock, "left");
    assert.ok(readMeta().cardW >= 240);
    assert.equal(card.style.left, "0px");
    assert.equal(card.style.height, "800px", "full height of the room");
    // push: only docked, from the docked side
    assert.equal(html.getAttribute("zentral-notes-push"), null, "push page is off");
    let pushVar = "";
    const [spv, rpv] = [html.style.setProperty, html.style.removeProperty];
    html.style.setProperty = (k, v) => { if (k === "--zentral-notes-push") pushVar = v; };
    html.style.removeProperty = (k) => { if (k === "--zentral-notes-push") pushVar = ""; };
    prefs.set("zen.workspace.zentral.notes.push_page", true);
    prefObservers.forEach((o) => o.observe(null, "nsPref:changed", "zen.workspace.zentral.notes.push_page")); await flush();
    assert.equal(html.getAttribute("zentral-notes-push"), "left", "docked left pushes from the left");
    assert.equal(pushVar, card.style.width, "by exactly the card's width");
    // the pill exists and its push / autohide buttons reflect the docked state
    const pill = document.documentElement.all().find((c) => c._classes.has("zentral-notes-pill"));
    assert.ok(pill && !pill.hidden, "pill beside the card");
    assert.equal(pill.dataset.side, "right", "docked left: the pill is on the page side");
    const pb = (id) => pill.querySelectorAll("button").find((b) => b.dataset.id === id);
    assert.equal(pb("push").classList.contains("is-on"), true);
    assert.equal(pb("push").getAttribute("aria-disabled"), "false");
    // drag it away from the edge: it detaches (floats) and the page is released
    card.getBoundingClientRect = () => ({ left: px(card.style.left), top: px(card.style.top), width: px(card.style.width), height: px(card.style.height), right: 0, bottom: 0 });
    head.dispatchEvent(new Ev("pointerdown", { bubbles: true, button: 0, clientX: 100, clientY: 100, pointerId: 12 }));
    card.dispatchEvent(new Ev("pointermove", { bubbles: true, clientX: 400, clientY: 160, pointerId: 12 }));
    raf.splice(0).forEach((f) => f());
    card.dispatchEvent(new Ev("pointerup", { bubbles: true, pointerId: 12 }));
    await flush();
    assert.equal(card.dataset.docked, undefined, "dragged away: detached");
    assert.equal(html.getAttribute("zentral-notes-push"), null, "a detached card never pushes");
    assert.equal(pb("push").getAttribute("aria-disabled"), "true");
    assert.equal(pushVar, "", "and its margin variable is removed");
    html.style.setProperty = spv; html.style.removeProperty = rpv;
    await sleep(700);
    assert.equal(readMeta().cardDock ?? "", "");
    prefs.set("zen.workspace.zentral.notes.push_page", false);
    prefObservers.forEach((o) => o.observe(null, "nsPref:changed", "zen.workspace.zentral.notes.push_page")); await flush();
    tabbox.remove();
  });

  await test("S6 card-as-panel: docked card resizes only from its inner edge and keeps the width; split view widens it without storing the widened size", async () => {
    const card = floatCard();
    const px = (v) => Number.parseInt(v);
    const html = document.documentElement;
    card.getBoundingClientRect = () => ({ left: px(card.style.left), top: px(card.style.top), width: px(card.style.width), height: px(card.style.height), right: 0, bottom: 0 });
    // dock at the right edge of the room (920 wide, the sidebar is on the right)
    const head = card.querySelector(".zn-head");
    head.dispatchEvent(new Ev("pointerdown", { bubbles: true, button: 0, clientX: 400, clientY: 100, pointerId: 21 }));
    card.dispatchEvent(new Ev("pointermove", { bubbles: true, clientX: 2000, clientY: 100, pointerId: 21 }));
    raf.splice(0).forEach((f) => f());
    assert.equal(document.documentElement.all().find((c) => c._classes.has("zentral-notes-ghost"))?.dataset.active, "true", "right ghost");
    card.dispatchEvent(new Ev("pointerup", { bubbles: true, pointerId: 21 }));
    await flush();
    assert.equal(card.dataset.docked, "right");
    const w0 = px(card.style.width);
    assert.equal(px(card.style.left) + w0, 920, "flush against the right edge of the room (left of the sidebar)");
    // only the inner (west) grip works; a corner does nothing
    const grips = card.querySelectorAll(".zn-rz");
    const se = grips.find((g) => g.getAttribute("data-h") === "se");
    const before = raf.length;
    se.dispatchEvent(new Ev("pointerdown", { bubbles: true, button: 0, clientX: 900, clientY: 700, pointerId: 22 }));
    card.dispatchEvent(new Ev("pointermove", { bubbles: true, clientX: 800, clientY: 600, pointerId: 22 }));
    assert.equal(raf.length, before, "a docked card ignores corner grips");
    card.dispatchEvent(new Ev("pointerup", { bubbles: true, pointerId: 22 }));
    const west = grips.find((g) => g.getAttribute("data-h") === "w");
    west.dispatchEvent(new Ev("pointerdown", { bubbles: true, button: 0, clientX: 500, clientY: 300, pointerId: 23 }));
    card.dispatchEvent(new Ev("pointermove", { bubbles: true, clientX: 420, clientY: 300, pointerId: 23 }));
    raf.splice(0).forEach((f) => f());
    assert.equal(px(card.style.width), w0 + 80, "dragged 80px to the left: 80px wider");
    assert.equal(px(card.style.left) + px(card.style.width), 920, "the outer edge stays on the window edge");
    card.dispatchEvent(new Ev("pointerup", { bubbles: true, pointerId: 23 }));
    await sleep(700);
    assert.equal(readMeta().cardW, w0 + 80, "the docked width is remembered on its own");
    assert.equal(px(card.style.height), 800, "still full height");
    // split view widens the display only
    const split = card.querySelectorAll("button").find((b) => /split/i.test(b.title || ""));
    assert.ok(split, "split button");
    split.click(); await sleep(30); await flush();
    const wide = px(card.style.width);
    assert.ok(wide > w0 + 80, "split view widens the docked card");
    assert.equal(px(card.style.left) + wide, 920, "and keeps it flush at the edge");
    split.click(); await sleep(30); await flush();
    assert.equal(px(card.style.width), w0 + 80, "back to the remembered width: nothing accumulated");
    assert.equal(readMeta().cardW, w0 + 80);
  });

  const readMetaPinned = () => { try { return readMeta().pinned; } catch (_) { return undefined; } };

  await test("S6 card-as-panel: autohide folds a docked card to an edge strip and a hover brings it back; push is released while it is hidden", async () => {
    const card = floatCard();
    const html = document.documentElement;
    const tabbox = new El("div"); tabbox.id = "tabbrowser-tabbox"; document.body.append(tabbox);
    tabbox.getBoundingClientRect = () => ({ left: 0, top: 0, right: 920, bottom: 800, width: 920, height: 800 });
    dom.state.activeElement = null;
    prefs.set("zen.workspace.zentral.notes.push_page", true);
    prefs.set("zen.workspace.zentral.notes.card_autohide", true);
    prefObservers.forEach((o) => o.observe(null, "nsPref:changed", "zen.workspace.zentral.notes.card_autohide")); await flush();
    assert.equal(html.getAttribute("zentral-notes-push"), "right", "docked right and shown: pushes from the right");
    await sleep(1100); await flush();
    assert.equal(card.dataset.collapsed, "true", "no pointer, no focus inside: folded away");
    assert.equal(html.getAttribute("zentral-notes-push"), null, "the page gets its room back while the card is hidden");
    let strip = document.documentElement.all().find((c) => c._classes.has("zentral-notes-reveal"));
    assert.ok(strip, "an edge strip stays");
    assert.equal(strip.dataset.edge, "right");
    assert.equal(parseInt(strip.style.top), 0);
    assert.equal(parseInt(strip.style.height), 800, "the strip spans the docked edge");
    assert.equal(strip.style.right, "280px", "the reveal strip sits at the card's safe-area edge, left of the right-hand sidebar");
    assert.equal(strip.style.left, "auto", "right-edge placement is anchored from the right, not rounded outside the viewport");
    strip.dispatchEvent(new Ev("mouseenter", { bubbles: true }));
    await sleep(150); await flush();
    assert.equal(card.dataset.collapsed, undefined, "hovering the right-hand safe-area strip reveals the card");
    await sleep(700); await flush();
    assert.equal(card.dataset.collapsed, "true", "a hover-opened standalone card folds again when the pointer stays away");
    strip = document.documentElement.all().find((c) => c._classes.has("zentral-notes-reveal"));
    assert.ok(strip, "the right-edge target is recreated after the grace period");
    const pill = document.documentElement.all().find((c) => c._classes.has("zentral-notes-pill"));
    assert.equal(pill.hidden, true, "no pill while hidden");
    strip.dispatchEvent(new Ev("mousedown", { bubbles: true }));
    await flush();
    assert.equal(card.dataset.collapsed, undefined, "pressing the strip reveals the card at once");
    assert.equal(html.getAttribute("zentral-notes-push"), "right");
    // autohide acts as pinned: an UNPINNED docked card is not closed by a press elsewhere while autohide is on
    const keepBtn = card.querySelector(".zn-keep-btn");
    if (keepBtn.classList.contains("is-on") && readMetaPinned() !== false) {
      // the header pin shows the saved pin; turn the saved pin off through the pill's pin button
      const pillNow = html.all().find((c) => c._classes.has("zentral-notes-pill"));
      pillNow.querySelectorAll("button").find((b) => b.dataset.id === "pin")?.click();
      await flush();
    }
    outside(page);
    await flush();
    assert.equal(card.hidden, false, "autohide on: an outside press does not close an unpinned card (it acts as pinned)");
    // switching autohide off keeps it shown
    prefs.set("zen.workspace.zentral.notes.card_autohide", false);
    prefs.set("zen.workspace.zentral.notes.push_page", false);
    prefObservers.forEach((o) => o.observe(null, "nsPref:changed", "zen.workspace.zentral.notes.card_autohide")); await flush();
    assert.equal(card.dataset.collapsed, undefined);
    // hold the move button: detach again, then clean up for the next tests
    tabbox.remove();
  });

  await test("S6 card-as-panel: pill hide click hides once without autohide; a 550 ms hold toggles the saved pref", async () => {
    const card = floatCard();
    const html = document.documentElement;
    const pill = html.all().find((c) => c._classes.has("zentral-notes-pill"));
    assert.ok(pill && !pill.hidden, "the docked card's pill is visible");
    const hide = pill.querySelectorAll("button").find((b) => b.dataset.id === "hide");
    assert.ok(hide);
    prefs.set("zen.workspace.zentral.notes.card_autohide", false);
    prefs.set("zen.workspace.zentral.notes.push_page", false);
    prefObservers.forEach((o) => o.observe(null, "nsPref:changed", "zen.workspace.zentral.notes.card_autohide"));
    await flush();
    assert.equal(card.dataset.docked, "right", "the card is still docked at the right edge");
    assert.equal(card.dataset.collapsed, undefined, "it starts expanded with saved autohide off");

    let pointerId = 61;
    const fire = (type, extra = {}) => {
      const ev = new Ev(type, {
        bubbles: true, target: hide, button: 0, pointerId,
        clientX: 100, clientY: 100, ...extra,
      });
      hide.dispatchEvent(ev);
      windowListeners.filter((l) => l.t === type).forEach((l) => l.fn(ev));
      return ev;
    };
    fire("pointerdown");
    fire("pointermove", { clientX: 105, clientY: 106 });
    fire("pointerup", { clientX: 105, clientY: 106 });
    hide.click();
    await flush();
    assert.equal(card.dataset.collapsed, "true", "a short pointer press / click hides once with autohide off");
    assert.equal(prefs.get("zen.workspace.zentral.notes.card_autohide"), false, "hide once never changes the saved pref");
    assert.equal(hide.getAttribute("data-once-hidden"), "true", "the pill marks the one-shot hide");
    const strip = html.all().find((c) => c._classes.has("zentral-notes-reveal"));
    assert.ok(strip, "the hidden card leaves its reveal strip");
    strip.dispatchEvent(new Ev("mousedown", { bubbles: true }));
    await flush();
    assert.equal(card.dataset.collapsed, undefined, "pressing the strip reveals it once");
    assert.equal(hide.getAttribute("data-once-hidden"), null, "the one-shot marker is cleared after reveal");

    pointerId = 62;
    fire("pointerdown");
    await sleep(600);
    assert.equal(hide.getAttribute("data-hold-active"), "true", "the hold state is visible");
    fire("pointerup");
    hide.click();
    await flush();
    assert.equal(prefs.get("zen.workspace.zentral.notes.card_autohide"), true, "a completed hold toggles autohide on");
    assert.equal(hide.getAttribute("data-hold-active"), null);
    assert.equal(card.dataset.collapsed, undefined, "the hold itself does not hide the card");
    prefs.set("zen.workspace.zentral.notes.card_autohide", false);
    prefObservers.forEach((o) => o.observe(null, "nsPref:changed", "zen.workspace.zentral.notes.card_autohide"));
    await flush();
  });

  await test("S6 card-as-panel: pill buttons act (push and autohide are refused while detached, larger / close work), handles toggle shows every grip", async () => {
    const card = floatCard();
    const html = document.documentElement;
    const pill = html.all().find((c) => c._classes.has("zentral-notes-pill"));
    assert.ok(pill);
    const pb = (id) => pill.querySelectorAll("button").find((b) => b.dataset.id === id);
    // dock state is right here; detach through the hold action's function by dragging away
    card.getBoundingClientRect = () => ({ left: Number.parseInt(card.style.left), top: Number.parseInt(card.style.top), width: Number.parseInt(card.style.width), height: Number.parseInt(card.style.height), right: 0, bottom: 0 });
    const head = card.querySelector(".zn-head");
    head.dispatchEvent(new Ev("pointerdown", { bubbles: true, button: 0, clientX: 600, clientY: 100, pointerId: 31 }));
    card.dispatchEvent(new Ev("pointermove", { bubbles: true, clientX: 300, clientY: 200, pointerId: 31 }));
    raf.splice(0).forEach((f) => f());
    card.dispatchEvent(new Ev("pointerup", { bubbles: true, pointerId: 31 }));
    await flush();
    assert.equal(card.dataset.docked, undefined);
    const pushBefore = prefs.get("zen.workspace.zentral.notes.push_page");
    pb("push").click(); await flush();
    assert.equal(prefs.get("zen.workspace.zentral.notes.push_page"), pushBefore, "push refused while detached");
    pb("hide").click(); await flush();
    assert.notEqual(prefs.get("zen.workspace.zentral.notes.card_autohide"), true, "autohide toggle refused while detached");
    assert.equal(card.dataset.collapsed, undefined, "a one-shot hide is refused while detached");
    pb("move").dispatchEvent(new Ev("pointerdown", { bubbles: true, button: 0, clientX: 5, clientY: 5, pointerId: 32 }));
    pb("move").dispatchEvent(new Ev("pointerup", { bubbles: true, pointerId: 32 }));
    pb("move").click(); await flush();
    assert.equal(card.dataset.handles, "all", "tap on move: all-side handles");
    pb("move").dispatchEvent(new Ev("pointerdown", { bubbles: true, button: 0, clientX: 5, clientY: 5, pointerId: 33 }));
    pb("move").dispatchEvent(new Ev("pointerup", { bubbles: true, pointerId: 33 }));
    pb("move").click(); await flush();
    assert.equal(card.dataset.handles, undefined, "tap again: back to normal");
    pb("size").click(); await sleep(20); await flush();
    assert.equal(card.dataset.size, "span", "larger button fills the area");
    pb("size").click(); await sleep(20); await flush();
    assert.equal(card.dataset.size, "peek");
    pb("close").click(); await flush();
    assert.equal(card.hidden, true, "close button closes");
    assert.ok(!html.all().some((c) => c._classes.has("zentral-notes-pill")), "the pill goes with the card");
    press({ key: "F", code: "KeyF", alt: true, shift: true }); await sleep(40); await flush();
    assert.equal(floatCard().hidden, false);
  });

  await test("default view: a NEW note starts in the chosen view (split / edit; read and last start in the editor, an empty note has nothing to read)", async () => {
    const card = floatCard();
    prefs.set("zen.workspace.zentral.notes.shortcuts", JSON.stringify({ openFloating: "Alt+Shift+F", quickNew: "Alt+Shift+Q", span: "Ctrl+Alt+J" }));
    const quickNew = async () => { press({ key: "Q", code: "KeyQ", alt: true, shift: true }); await sleep(40); await flush(); };
    for (const [pref, want] of [["split", "split"], ["edit", "edit"], ["read", "edit"], ["last", "edit"]]) {
      prefs.set("zen.workspace.zentral.notes.default_view", pref);
      await quickNew();
      assert.equal(card.dataset.mode, want, `default view ${pref}: a new note opens in ${want}`);
    }
    prefs.set("zen.workspace.zentral.notes.default_view", "last");
  });

  await test("Notes follows a rebuilt primary Zentral panel if it was already open; manual close clears the restore target", async () => {
    root.setAttribute("open", ""); // the panel is back (the card tests above ran without it)
    const oldToolbar = toolbar;
    const btn = oldToolbar.firstElementChild;
    // Begin closed, then open on the current primary panel.
    if (sheetsIn(slider).some((s) => !s.hidden)) {
      const active = oldToolbar.children.find(isNotesBtn);
      if (active?.dataset.active === "true") active.click();
      await flush();
    }
    btn.click(); await sleep(40); await flush();
    assert.equal(sheetsIn(slider).some((s) => !s.hidden), true, "Notes opens on the original panel");
    await sleep(750);
    assert.equal(readMeta().openIn, "primary", "the selected Zentral panel kind is persisted");

    const replacement = new El("div"); replacement.id = "zen-app-panel-toolbar";
    replacement.append(new El("button"), new El("input"));
    oldToolbar.remove();
    slider.insertBefore(replacement, page);
    mutationCallbacks.slice().forEach((cb) => cb([{ addedNodes: [replacement], removedNodes: [oldToolbar] }]));
    await sleep(180); await flush();
    assert.ok(isNotesBtn(replacement.firstElementChild), "replacement panel gets its Notes button");
    assert.equal(sheetsIn(slider).some((s) => !s.hidden), true, "Notes automatically reopens on the replacement primary panel");

    replacement.firstElementChild.click(); await flush();
    await sleep(750);
    assert.equal(sheetsIn(slider).every((s) => s.hidden), true, "manual close remains closed");
    assert.equal(readMeta().openIn, "", "manual close clears the remembered target");
    // Restore the test fixture so later tests continue using a primary toolbar.
    replacement.remove();
    slider.insertBefore(oldToolbar, page);
    mutationCallbacks.slice().forEach((cb) => cb([{ addedNodes: [oldToolbar], removedNodes: [replacement] }]));
    await sleep(140); await flush();
  });

  await test("Recent: opening notes builds the list (newest first); quick new note works from anywhere", async () => {
    const mds = () => [...disk.keys()].filter((k) => k.startsWith("/profile/zentral-notes/") && k.endsWith(".md") && !k.includes("/history/"));
    const before = mds().length;
    press({ key: "F", code: "KeyF", alt: true, shift: true }); await flush(); // close the card
    for (const s of document.documentElement.all().filter((c) => c._classes.has("zentral-notes-sheet") && !c.hidden)) press({ key: "N", code: "KeyN", alt: true, shift: true });
    await flush();
    press({ key: "Q", code: "KeyQ", alt: true, shift: true });
    await sleep(60); await flush();
    const open = document.documentElement.all().concat(slider.all()).filter((c) => c._classes.has("zentral-notes-sheet") && !c.hidden);
    assert.ok(open.length, "quick new opened a sheet");
    const ta = open[0].querySelector(".zn-editor");
    assert.equal(ta.value, "", "and it is a fresh, empty note");
    dom.state.activeElement = ta; ta.value = "brand new from anywhere"; ta.dispatchEvent(new Ev("input", { bubbles: true }));
    await sleep(1000); await flush();
    assert.equal(mds().length, before + 1, "saved as an additional note");
    await sleep(700);
    const recent = readMeta().recent;
    assert.ok(Array.isArray(recent) && recent.length >= 1 && recent.length <= 8, "recent list persisted");
    assert.equal(new Set(recent).size, recent.length);
    const chip = open[0].querySelector(".zn-chips").children.find((c) => c.textContent === "Recent");
    assert.ok(chip, "Recent chip in the list view");
    open[0].querySelector(".zn-list-btn").click(); chip.click(); await flush();
    assert.ok(open[0].querySelectorAll(".zn-item").length >= 1, "recent notes are listed");
    press({ key: "N", code: "KeyN", alt: true, shift: true }); await flush();
  });

  await test("Open on Startup restores the last Notes panel recorded in meta.json", async () => {
    // Shut down the first runtime cleanly so the second init models a fresh browser window.
    for (const s of sheetsIn(slider)) if (!s.hidden) {
      const b = toolbar.children.find(isNotesBtn);
      if (b?.dataset.active === "true") b.click();
    }
    await sleep(750); await flush();
    await stop();
    const metaPath = "/profile/zentral-notes/meta.json";
    const saved = readMeta();
    saved.openIn = "primary";
    disk.set(metaPath, JSON.stringify(saved));
    prefs.set("zen.workspace.bgalazka.open_at_startup", "true");
    stop = registered.init();
    await sleep(180); await flush();
    assert.ok(isNotesBtn(toolbar.firstElementChild), "the Notes button is restored on the primary bar");
    assert.equal(sheetsIn(slider).some((s) => !s.hidden), true, "startup restoration opens Notes on that bar");
    const restored = sheetsIn(slider).find((s) => !s.hidden);
    assert.equal(restored.dataset.host, undefined, "it is a panel-hosted sheet, not the floating card");
    toolbar.firstElementChild.click(); await flush();
    await sleep(750);
    assert.equal(readMeta().openIn, "", "a manual close after restore clears the saved target");
  });

  await test("destroy removes buttons, sheets, observers and listeners", async () => {
    await stop();
    assert.ok(!toolbar.children.some(isNotesBtn));
    assert.equal(sheetsIn(slider).length, 0);
    assert.equal(document.documentElement.children.filter((c) => c._classes.has("zentral-notes-sheet")).length, 0, "floating card removed too");
    assert.equal(prefObservers.length, 0);
    assert.ok(!document.documentElement.hasAttribute("zentral-notes-wrap"), "view attributes removed");
    assert.equal(mutationCallbacks.length, 0);
    assert.ok(!windowListeners.some((l) => l.t === "keydown"));
    assert.ok(!windowListeners.some((l) => l.t === "mousedown"), "outside-press listener gone");
    assert.equal(cui.widgets.size, 0, "toolbar widget removed with its owner");
    assert.equal(win.__zentralNotesToggle, undefined);
  });
  console.log(`\n${passed} notes bar tests passed`);
})().catch((e) => { console.error("FAIL", e); process.exit(1); });
