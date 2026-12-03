#!/usr/bin/env node
"use strict";
/* P4 — Hardcore Performance Mode, level 1: the effects sheet.
 *
 * Level 1 removes the expensive paint work Zentral's own stylesheets ask for: backdrop blurs, filter blurs and
 * large drop shadows, blend modes, layer hints, keyframe animations, `transition: all` and large box shadows.
 * Ordinary transitions stay: several features wait for `transitionend` on a specific element, and a level that
 * silently stops those events would hang them.
 *
 * The sheet is GENERATED, never hand-edited. The generator reads every stylesheet the full pack loads (the CSS
 * manifest plus the four injected ones — in practice every `.css` under loader/, zentral/, extension/ and
 * additional/), finds the declarations listed in `neutralize()` and writes one override rule per source rule,
 * with the source selector and the source at-rule chain copied verbatim and the value replaced by `!important`.
 * Copying the selector is what keeps the override scoped to Zentral's own elements: nothing here can reach a web
 * page or a native Zen surface the original rule did not already style.
 *
 * Usage:
 *   node tools/build-hardcore-css.cjs            write extension/performance/ZentralHardcoreEffects.css
 *   node tools/build-hardcore-css.cjs --check    change nothing; exit 1 if the sheet is stale
 *   node tools/build-hardcore-css.cjs --report   print what is neutralized, by property and by file
 */
const fs = require("node:fs");
const path = require("node:path");

// ZENTRAL_HARDCORE_ROOT lets a test run the tool against a throwaway tree instead of the checkout.
const ROOT = path.resolve(process.env.ZENTRAL_HARDCORE_ROOT || path.join(__dirname, ".."));
const OUT = "extension/performance/ZentralHardcoreEffects.css";
const SOURCE_DIRS = ["loader", "zentral", "extension", "additional"];
// The generated sheet is the one stylesheet that is not an input: it must never neutralize itself. The mode's
// button sheet IS an input, so a blur or a large shadow added to the level-3 button is removed at level 1 like any
// other (and stays at level 3, where this sheet is not loaded).
const NOT_SOURCES = new Set([OUT]);
// A box shadow or drop shadow with at least this blur radius is "large" (the count in docs/perf-audit-p3.md).
const LARGE_BLUR_PX = 12;
const INHERITED = new Set(["none", "initial", "inherit", "unset", "revert", "revert-layer", "normal", "auto"]);

/* ------------------------------------------------------------------ scanner */
// A block scanner that is aware of comments, strings and parentheses. It keeps source offsets and line numbers
// so a report can point at the declaration that was neutralized. It does not validate CSS: an invalid rule is
// dropped by the browser's parser exactly as it would have been in the source file.
function scan(css) {
  const root = { type: "root", children: [] };
  const stack = [root];
  let buf = "";
  let start = 0;
  let i = 0;
  let line = 1;
  let parens = 0;
  const push = (node) => stack[stack.length - 1].children.push(node);
  const flush = (end) => {
    const text = buf.trim();
    buf = "";
    if (!text) return;
    const node = { type: "decl", text, start, end, line };
    const m = /^([-\w]+)\s*:\s*([\s\S]*)$/.exec(text);
    if (m) {
      node.prop = m[1].toLowerCase();
      let value = m[2].trim();
      const important = /!\s*important\s*$/i.exec(value);
      node.important = Boolean(important);
      if (important) value = value.slice(0, important.index).trim();
      node.value = value;
    }
    push(node);
  };
  while (i < css.length) {
    const c = css[i];
    if (c === "\n") {
      line++;
      buf += c;
      i++;
      continue;
    }
    if (c === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      const stop = end < 0 ? css.length : end + 2;
      for (let k = i; k < stop; k++) if (css[k] === "\n") line++;
      i = stop;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < css.length && css[j] !== c) {
        if (css[j] === "\\") j++;
        if (css[j] === "\n") line++;
        j++;
      }
      buf += css.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    if (c === "(") {
      parens++;
      buf += c;
      i++;
      continue;
    }
    if (c === ")") {
      parens = Math.max(0, parens - 1);
      buf += c;
      i++;
      continue;
    }
    // A `;`, `{` or `}` inside parentheses belongs to a value (`url(data:image/png;base64,…)`), not to the syntax.
    if (parens > 0) {
      buf += c;
      i++;
      continue;
    }
    if (c === "{") {
      const prelude = buf.trim();
      const node = { type: "block", prelude, start, line, children: [] };
      if (prelude.startsWith("@")) {
        const m = /^@([-\w]+)/.exec(prelude);
        node.at = m ? m[1].toLowerCase() : "";
      }
      push(node);
      stack.push(node);
      buf = "";
      start = i + 1;
      i++;
      continue;
    }
    if (c === "}") {
      flush(i);
      const node = stack.pop();
      node.end = i + 1;
      buf = "";
      start = i + 1;
      i++;
      continue;
    }
    if (c === ";") {
      flush(i);
      start = i + 1;
      i++;
      continue;
    }
    if (!buf.trim() && /\s/.test(c)) {
      i++; // leading whitespace is not part of the node
      continue;
    }
    if (!buf) start = i;
    buf += c;
    i++;
  }
  if (buf.trim()) flush(css.length);
  return root;
}

/* ------------------------------------------------------------------ values */
// Split a comma-separated value at the top level (commas inside functions stay).
function splitTop(value) {
  const out = [];
  let depth = 0;
  let quote = null;
  let current = "";
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (quote) {
      current += c;
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      current += c;
      continue;
    }
    if (c === "(") depth++;
    if (c === ")") depth--;
    if (c === "," && depth === 0) {
      out.push(current.trim());
      current = "";
      continue;
    }
    current += c;
  }
  if (current.trim()) out.push(current.trim());
  return out;
}
const LENGTH = /^-?(?:\d+\.?\d*|\.\d+)(px|rem|em|%|vh|vw|vmin|vmax|pt|ch|ex|cm|mm|in|pc|q)?$/i;
// A token that can stand where a length is expected without being one: a custom property or a calculation.
const COMPUTED = /^(?:var|calc|clamp|min|max)\(/i;
function toPx(token) {
  if (!LENGTH.test(token)) return null;
  const unit = /[a-z%]+$/i.exec(token)?.[0]?.toLowerCase();
  const number = parseFloat(token);
  if (!Number.isFinite(number)) return null;
  if (!unit || unit === "px") return number;
  if (unit === "rem" || unit === "em") return number * 16; // an estimate; only used to rank "large"
  return null; // percentages and viewport units are not comparable with a blur radius
}
// Whitespace-separated tokens of one layer, with a function call kept whole (`color-mix(in srgb, a 10%, b)`).
function topLevelTokens(value) {
  const out = [];
  let depth = 0;
  let quote = null;
  let current = "";
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (quote) {
      current += c;
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      current += c;
      continue;
    }
    if (c === "(") depth++;
    if (c === ")") depth--;
    if (/\s/.test(c) && depth === 0) {
      if (current) out.push(current);
      current = "";
      continue;
    }
    current += c;
  }
  if (current) out.push(current);
  return out;
}
// The blur radius of one shadow layer: the third length. `inset` and the colour are not lengths. Returns null when
// the radius cannot be known — a custom property or a calculation stands where one of the first three lengths goes,
// so the layer may be a large shadow. A `var()` that is only ever a colour (its fallback is a colour, or every
// definition in the stylesheets reads as one) is the layer's colour, not a length: `inset 2px 0 var(--selected)`
// is a two-pixel marker, and removing it would take away an indicator rather than an effect.
// A whole value that is one colour. The function form must end at its closing parenthesis, so that a fallback like
// `rgba(0, 0, 0, 0.24) 0px 3px 8px 0px` (a shadow, not a colour) is not read as one.
const COLOUR = /^(?:#(?:[0-9a-f]{3,8})|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark)\([\s\S]*\)|(?:transparent|currentcolor|black|white|red|green|blue|gray|grey|yellow|orange|purple|pink|cyan|magenta|silver|gold|navy|teal|maroon|olive|lime|aqua|fuchsia))$/i;
const COLOUR_ANYWHERE = /#(?:[0-9a-f]{3,8})\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\(/i;
const LENGTH_ANYWHERE = /\d\s*(?:px|rem|em|%|vh|vw|vmin|vmax|pt|ch|ex|cm|mm|in|pc|q)\b/i;
function isColourToken(token, known) {
  const m = /^var\(\s*(--[\w-]+)\s*(?:,([\s\S]*))?\)$/i.exec(token);
  if (!m) return false; // calc() and friends stand for a length
  const fallback = m[2]?.trim();
  if (fallback) return COLOUR.test(fallback);
  const definitions = known?.get(m[1]);
  if (!definitions?.length) return false;
  return definitions.every((value) => COLOUR_ANYWHERE.test(value) && !LENGTH_ANYWHERE.test(value));
}
function shadowBlur(layer, known) {
  const lengths = [];
  for (const token of topLevelTokens(layer)) {
    if (token === "inset") continue;
    if (LENGTH.test(token)) {
      lengths.push(token);
      continue;
    }
    if (lengths.length >= 3) continue; // the radius is already known
    if (COMPUTED.test(token) && !isColourToken(token, known)) return null;
  }
  if (lengths.length < 3) return 0;
  return toPx(lengths[2]);
}
function hasLargeShadow(value, known) {
  return splitTop(value).some((layer) => {
    const blur = shadowBlur(layer, known);
    return blur == null || blur >= LARGE_BLUR_PX;
  });
}
function largeFilter(value, known) {
  if (/(?:^|[^\w-])blur\(/i.test(value)) return true;
  // A custom property or a calculation as a whole filter may hold a blur.
  if (topLevelTokens(value).some((token) => COMPUTED.test(token))) return true;
  for (const match of value.matchAll(/drop-shadow\(/gi)) {
    // Read the argument list of this drop-shadow() only (the text after its opening parenthesis).
    let depth = 1;
    let args = "";
    for (let i = match.index + "drop-shadow(".length; i < value.length; i++) {
      const c = value[i];
      if (c === "(") depth++;
      else if (c === ")") {
        depth--;
        if (depth === 0) break;
      }
      args += c;
    }
    if (hasLargeShadow(args, known)) return true;
  }
  return false;
}

/* ------------------------------------------------------------------ policy */
// The one place that says what level 1 removes. Returns the replacement value, or null to leave the declaration.
// `known` maps a custom property to every value the stylesheets give it (see build()).
function neutralize(prop, value, known) {
  const v = String(value || "").trim();
  const lower = v.toLowerCase();
  if (!v) return null;
  switch (prop) {
    case "backdrop-filter":
      // A custom property may hold a blur, so an unknown value is treated as expensive.
      return INHERITED.has(lower) ? null : "none";
    case "filter":
      return largeFilter(v, known) ? "none" : null;
    case "mix-blend-mode":
      return INHERITED.has(lower) ? null : "normal";
    case "will-change":
      return INHERITED.has(lower) ? null : "auto";
    case "animation":
    case "animation-name":
      return INHERITED.has(lower) ? null : "none";
    case "transition":
      // `all` in any part of the shorthand: the browser would then animate every property that changes.
      return splitTop(v).some((part) => /^all(?:$|\s)/i.test(part.trim())) ? "none" : null;
    case "transition-property":
      return splitTop(v).some((part) => part.toLowerCase() === "all") ? "none" : null;
    case "box-shadow":
      return hasLargeShadow(v, known) ? "none" : null;
    default:
      return null;
  }
}

/* ------------------------------------------------------------------ collect */
const SKIPPED_AT = new Set([
  "keyframes",
  "-webkit-keyframes",
  "-moz-keyframes",
  "font-face",
  "property",
  "page",
  "counter-style",
  "font-feature-values",
  "viewport",
]);
function collect(css, file, known) {
  const found = [];
  const walk = (node, chain) => {
    for (const child of node.children) {
      if (child.type === "block") {
        if (child.at) {
          if (SKIPPED_AT.has(child.at)) continue;
          walk(child, chain.concat({ at: child.prelude }));
          continue;
        }
        if (!child.prelude) continue;
        const overrides = [];
        for (const decl of child.children) {
          if (decl.type !== "decl" || !decl.prop) continue;
          const replacement = neutralize(decl.prop, decl.value, known);
          if (replacement == null) continue;
          overrides.push({ prop: decl.prop, value: replacement, line: decl.line, from: decl.value });
        }
        if (overrides.length) found.push({ file, chain, selector: child.prelude, overrides });
        walk(child, chain.concat({ rule: child.prelude }));
      }
    }
  };
  walk(scan(css), []);
  return found;
}

// Every `--name: value` in one stylesheet, so a `var(--name)` with no fallback can be told from a colour.
function customProperties(css) {
  const found = new Map();
  const walk = (node) => {
    for (const child of node.children) {
      if (child.type === "block") {
        walk(child);
        continue;
      }
      if (child.type !== "decl" || !child.prop?.startsWith("--")) continue;
      const values = found.get(child.prop) || [];
      values.push(child.value);
      found.set(child.prop, values);
    }
  };
  walk(scan(css));
  return found;
}

function sourceFiles(root = ROOT) {
  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".css")) {
        const rel = path.relative(root, full).split(path.sep).join("/");
        if (!NOT_SOURCES.has(rel)) out.push(rel);
      }
    }
  };
  for (const dir of SOURCE_DIRS) walk(path.join(root, dir));
  return out.sort();
}

function build(root = ROOT) {
  const sources = sourceFiles(root).map((file) => [file, fs.readFileSync(path.join(root, file), "utf8")]);
  const known = new Map();
  for (const [, css] of sources)
    for (const [name, values] of customProperties(css)) {
      const list = known.get(name) || [];
      list.push(...values);
      known.set(name, list);
    }
  const entries = [];
  for (const [file, css] of sources) entries.push(...collect(css, file, known));
  return { entries, text: render(entries) };
}

function render(entries) {
  const lines = [
    "/*",
    " * GENERATED by tools/build-hardcore-css.cjs — do not edit. Run the tool after changing any stylesheet.",
    " *",
    " * Hardcore Performance Mode, level 1 and above. Each rule repeats the selector and the at-rule chain of the",
    " * Zentral rule that asked for the expensive paint work, and replaces the value. Loaded as the last user sheet",
    " * while the mode is on, so `!important` wins over both the user sheets and the injected <style> elements.",
    " *",
    ` * Large shadow: a blur radius of ${LARGE_BLUR_PX}px or more.`,
    " */",
    "",
  ];
  let file = null;
  for (const entry of entries) {
    if (entry.file !== file) {
      if (file !== null) lines.push("");
      file = entry.file;
      lines.push(`/* ---- ${file} ---- */`);
    }
    const open = entry.chain.map((link) => (link.at ? `${link.at} {` : `${link.rule} {`));
    const close = entry.chain.map(() => "}");
    lines.push(...open);
    lines.push(`${entry.selector} {`);
    for (const override of entry.overrides) lines.push(`  ${override.prop}: ${override.value} !important;`);
    lines.push("}");
    lines.push(...close.reverse());
  }
  lines.push("");
  return lines.join("\n");
}

function report(entries) {
  const byProp = new Map();
  for (const entry of entries)
    for (const override of entry.overrides) {
      if (!byProp.has(override.prop)) byProp.set(override.prop, []);
      byProp.get(override.prop).push({ file: entry.file, line: override.line, from: override.from });
    }
  const files = new Set(entries.map((entry) => entry.file));
  console.log(`${entries.length} override rules from ${files.size} stylesheets`);
  for (const [prop, rows] of [...byProp].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])))
    console.log(`  ${prop}: ${rows.length}`);
  for (const [prop, rows] of [...byProp].sort((a, b) => a[0].localeCompare(b[0])))
    for (const row of rows) console.log(`    ${prop}  ${row.file}:${row.line}  ${row.from.replace(/\s+/g, " ").slice(0, 70)}`);
}

function main() {
  const { entries, text } = build();
  const target = path.join(ROOT, OUT);
  if (process.argv.includes("--report")) return report(entries);
  if (process.argv.includes("--check")) {
    const current = fs.existsSync(target) ? fs.readFileSync(target, "utf8") : "";
    if (current !== text) {
      console.error(`${OUT} is stale: run node tools/build-hardcore-css.cjs`);
      process.exit(1);
    }
    console.log(`${OUT} is current (${entries.length} rules)`);
    return;
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, text);
  console.log(`wrote ${OUT} (${entries.length} rules)`);
}

if (require.main === module) main();

module.exports = {
  LARGE_BLUR_PX,
  OUT,
  build,
  collect,
  customProperties,
  hasLargeShadow,
  largeFilter,
  neutralize,
  render,
  scan,
  shadowBlur,
  sourceFiles,
  splitTop,
};
