"use strict";
/* Zentral's stylesheets reach windows where its scripts do not run.
 *
 * Sine installs the pack's CSS through the user-stylesheet mechanism, and a user stylesheet is shared by every chrome
 * window: a popup, a Little Zen window, the settings window. The window gate (`zentralWindowSkipReason`) stops the JS
 * there; nothing stops the CSS. So a rule that lands in such a window must be harmless -- either it only defines
 * custom properties, or it cannot match, because the element it styles is one Zentral creates and, with no Zentral JS,
 * nothing was created.
 *
 * Which rules can match in a skipped window: those that start at a global surface (`:root`, `html`, `body`, `*`) and
 * name no element, id, class or attribute of Zentral's own. Everything else is scoped to something Zentral built.
 *
 *   1. Such a rule may only declare custom properties, and none of them `!important` (a default that cannot be
 *      overridden is not a default).
 *   2. It may not touch Zen's own chrome (`#tabbrowser-tabs`, the toolbox, the page box, a native tab, a folder). A
 *      bare `filter` on a parked placeholder tab is the one accepted exception; it is listed with its reason, and a
 *      stale exemption fails rather than lingering.
 *   3. A `*` rule is only allowed inside a shadow root sheet -- a sheet Zentral adds to an element it created.
 *
 * What it cannot see: a rule scoped by one of our attributes that also moves something native. The scan in test 3 is
 * the evidence that no such rule exists today; the review of a diff is what keeps it that way.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log("ok -", name);
};

function stylesheets(dir, found = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || ["node_modules", "tests", "tools"].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) stylesheets(full, found);
    else if (entry.name.endsWith(".css")) found.push(full);
  }
  return found;
}

/* Sheets that only ever live inside something Zentral created. The exemption is verified, not taken on trust: the
 * installer named here must still mention the file. */
const SHADOW_ONLY = {
  "zentral/groups/styles/ZentralGroupsShadow.css": "zentral/groups/controllers/ZentralGroupsDom.js",
};

function parse(text) {
  const rules = [];
  const stripped = text.replace(/\/\*[\s\S]*?\*\//g, "");
  let depth = 0;
  let selector = "";
  let from = 0;
  let bodyStart = 0;
  for (let i = 0; i < stripped.length; i++) {
    const ch = stripped[i];
    if (ch === "{") {
      if (depth === 0) {
        selector = stripped.slice(from, i).trim();
        bodyStart = i + 1;
      }
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) {
        if (!selector.startsWith("@")) rules.push({ selector, body: stripped.slice(bodyStart, i) });
        from = i + 1;
      }
    }
  }
  return rules;
}

/* Split a selector list on the commas that separate rules, not the ones inside `:is(a, b)` or `[x="a,b"]`. */
function parts(selector) {
  const out = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i];
    if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    else if (ch === "," && depth === 0) {
      out.push(selector.slice(from, i).trim());
      from = i + 1;
    }
  }
  out.push(selector.slice(from).trim());
  return out.filter(Boolean);
}
/* A part starts at a global surface when it starts at `*`, `html`, `body`, `:root`, `#main-window`, or an `:is(...)`
 * list whose members are all global. Zen's own right-side rule is written `:is(html[zen-right-side], html[data-side])`
 * and is the document element either way. */
function startsGlobal(part) {
  const direct = /^(?:\*|html|body|:root|#main-window)(?:\s*(?:,|$)|\s*[^\w.#:\[])/;
  if (direct.test(part)) return true;
  const open = part.match(/^:is\(/);
  if (!open) return false;
  let depth = 0;
  let close = -1;
  for (let i = 4; i < part.length; i++) {
    if (part[i] === "(") depth++;
    else if (part[i] === ")") {
      depth--;
      if (depth === 0) {
        close = i;
        break;
      }
    }
  }
  if (close < 0) return false;
  const inner = part.slice(4, close);
  const rest = part.slice(close + 1);
  if (!/^(?:\s*(?:,|$)|\s*[^\w.#:\[])/.test(rest)) return false;
  const members = [];
  let level = 0;
  let from = 0;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch === "(" || ch === "[") level++;
    else if (ch === ")" || ch === "]") level--;
    else if (ch === "," && level === 0) {
      members.push(inner.slice(from, i).trim());
      from = i + 1;
    }
  }
  members.push(inner.slice(from).trim());
  return members.every((member) => /^(?:\*|html|body|:root|#main-window)(?:\s*(?:,|$)|\s*[^\w.#:\[])/.test(member));
}
/* Every name Zentral introduces: its ids, its classes, its attributes. A selector that mentions one anywhere -- even
 * inside `:has()` or `:not()` -- cannot match in a window where Zentral never ran, because the element it names is one
 * Zentral creates. `#zen-app-*` is Zentral's: the launcher creates the panel root and every tile. */
const OWNED = /#zen-app-|#zentral-|\.zen-app-|\.zentral-|[.#\[](?:bgalazka|zentral)-|__FC_[A-Z_]+__/;
const declarations = (body) => body.split(";").map((line) => line.trim()).filter(Boolean);
const reachable = (rule) => parts(rule.selector).filter((part) => startsGlobal(part) && !OWNED.test(part));

const NATIVE = ["#navigator-toolbox", "#tabbrowser-tab", "#tabbrowser-tabs", "#browser", "#zen-sidebar", "#urlbar", ".tabbrowser-tab", ".tab-", "zen-folder"];

/* The accepted exception: clearing Arc's grayscale on a parked placeholder tab inside a Notes folder. It changes one
 * property on one tab that only exists because Notes built the folder. `marker` must still be in the file, so if the
 * rule is rewritten the exemption has to be reconsidered instead of quietly covering the new rule. */
const ACCEPTED = [
  {
    file: "zentral/groups/styles/ZentralGroupsInjected.css",
    selector: ':root zen-folder tab[pending="true"]',
    reason: "parked placeholder tabs in Notes folders only exist when Notes built the folder",
    marker: 'tab[pending="true"]',
  },
];

const sheets = stylesheets(ROOT)
  .map((file) => ({ file: path.relative(ROOT, file).split(path.sep).join("/"), text: fs.readFileSync(file, "utf8") }))
  .filter((sheet) => !sheet.file.includes("standalone")); // bundles embed their sources; scanning them again proves nothing

const installed = sheets.filter((sheet) => {
  const installer = SHADOW_ONLY[sheet.file];
  if (!installer) return true;
  assert.ok(
    fs.readFileSync(path.join(ROOT, installer), "utf8").includes(path.basename(sheet.file)),
    `${sheet.file} is exempt as a shadow-root sheet, but ${installer} no longer loads it`,
  );
  return false;
});

const acceptedFor = (file, selector) => ACCEPTED.find((entry) => entry.file === file && entry.selector === selector);
const acceptedSeen = new Set();
function exempt(sheet, rule) {
  const accepted = acceptedFor(sheet.file, rule.selector);
  if (!accepted) return false;
  assert.ok(sheet.text.includes(accepted.marker), `${accepted.selector} is exempt for "${accepted.reason}", but that rule is gone`);
  acceptedSeen.add(accepted.selector);
  return true;
}

test("the scan sees the pack", () => {
  assert.ok(installed.length >= 40, `only ${installed.length} stylesheets found, the scan is broken`);
});

test("a rule that can land in a skipped window only defines custom properties, none !important", () => {
  const offenders = [];
  for (const sheet of installed) {
    for (const rule of parse(sheet.text)) {
      if (!reachable(rule).length || exempt(sheet, rule)) continue;
      for (const declaration of declarations(rule.body)) {
        if (!declaration.startsWith("--")) offenders.push(`${sheet.file}: ${rule.selector} { ${declaration} }`);
        else if (declaration.includes("!important")) offenders.push(`${sheet.file}: ${rule.selector} { ${declaration} }`);
      }
    }
  }
  assert.deepEqual(offenders, []);
});

test("such a rule never reaches Zen's own chrome, except the listed parked-tab filter", () => {
  const offenders = [];
  for (const sheet of installed) {
    for (const rule of parse(sheet.text)) {
      const open = reachable(rule);
      if (!open.length) continue;
      const hit = open.find((part) => NATIVE.some((token) => part.includes(token)));
      if (!hit) continue;
      if (exempt(sheet, rule)) continue;
      offenders.push(`${sheet.file}: ${rule.selector}`);
    }
  }
  assert.deepEqual(offenders, [], "a rule that starts at the root and styles native chrome would apply in every window");
  assert.equal(acceptedSeen.size, ACCEPTED.length, "an exemption no longer matches anything in the stylesheets");
});

test("a universal rule is only allowed inside a shadow root sheet", () => {
  const offenders = [];
  for (const sheet of installed) {
    for (const rule of parse(sheet.text)) {
      if (!parts(rule.selector).every((part) => /^\*(?:::(?:before|after))?$/.test(part))) continue;
      offenders.push(`${sheet.file}: ${rule.selector}`);
    }
  }
  assert.deepEqual(offenders, [], "a `*` rule in a window-wide sheet styles every element in every window");
});

test("the exemptions name files that exist", () => {
  for (const entry of ACCEPTED) assert.ok(sheets.some((sheet) => sheet.file === entry.file), entry.file);
  for (const [file, installer] of Object.entries(SHADOW_ONLY)) {
    assert.ok(fs.existsSync(path.join(ROOT, file)), file);
    assert.ok(fs.existsSync(path.join(ROOT, installer)), installer);
  }
});

console.log(`\ncss-in-skipped-windows (${passed} passed)`);
