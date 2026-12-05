"use strict";
/* tools/build-console-oneliner.cjs turns a readable console tool into the one line the owner pastes. It is a build
 * step, so its output is only worth trusting if it cannot quietly change what the tool DOES.
 *
 * This test exists because it did. With `compress: {passes: 2}` the build deleted `return "Measuring for 45 s …"` in
 * measure-compact-reveal.js — the console's reply that tells the owner to hover the sidebar. The one-liner still parsed
 * and still ran; it just never said anything. A minifier is allowed to lose comments and whitespace, nothing else, so
 * the rule enforced here is: every statement in the source is still in the one-line build, and the echo survives.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const dir = path.join(__dirname, "..", "tools", "console");
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

const sources = fs.readdirSync(dir).filter((n) => n.endsWith(".js") && !n.endsWith(".min.js") && !n.startsWith("_"))
  .filter((n) => fs.existsSync(path.join(dir, n.replace(/\.js$/, ".min.js"))));

/** Every string literal the tool can actually print, in source order — comments and template text excluded, because
 *  those are exactly what a minifier is allowed to drop. Written as a small scanner instead of a regex so that a `//`
 *  inside a string (a URL in a message) does not start a comment and a quote inside a comment does not start a string. */
function stringLiterals(code) {
  const found = [];
  for (let i = 0; i < code.length; i++) {
    const ch = code[i], next = code[i + 1];
    if (ch === "/" && next === "/") { while (i < code.length && code[i] !== "\n") i++; continue; }
    if (ch === "/" && next === "*") { i += 2; while (i < code.length && !(code[i] === "*" && code[i + 1] === "/")) i++; i++; continue; }
    if (ch === '"' || ch === "'") {
      const quote = ch; let value = ""; i++;
      while (i < code.length && code[i] !== quote) {
        if (code[i] === "\\") { value += code[i] + code[i + 1]; i += 2; continue; }
        value += code[i]; i++;
      }
      found.push(value); continue;
    }
  }
  return found;
}

test("there is at least one tool with a one-line build, and every one of them parses", () => {
  assert.ok(sources.length >= 2, "found " + sources.length + " one-line tools");
  for (const name of sources) {
    const text = fs.readFileSync(path.join(dir, name.replace(/\.js$/, ".min.js")), "utf8");
    assert.equal(text.trim().split("\n").length, 1, name + ".min.js must be one line");
    new vm.Script(text, { filename: name }); // a console paste is a script
  }
});

test("no message the readable tool can print is missing from its one-line build", () => {
  // The failure this catches is not "the build is ugly": it is a line the owner needed to read, gone.
  for (const name of sources) {
    const src = fs.readFileSync(path.join(dir, name), "utf8");
    const min = fs.readFileSync(path.join(dir, name.replace(/\.js$/, ".min.js")), "utf8");
    const minLiterals = new Set(stringLiterals(min));
    const missing = stringLiterals(src).filter((text) => !minLiterals.has(text));
    assert.deepEqual(missing, [], name + " lost printable text in the one-line build");
  }
});

test("the build never compresses, so a statement cannot be dropped as an unused value", () => {
  const builder = fs.readFileSync(path.join(__dirname, "..", "tools", "build-console-oneliner.cjs"), "utf8");
  const options = builder.slice(builder.indexOf("const TERSER_OPTIONS"), builder.indexOf("};", builder.indexOf("const TERSER_OPTIONS")));
  assert.match(options, /compress:\s*false/, "compress must stay off: it deleted the compact-reveal echo");
  assert.match(options, /mangle:\s*true/, "names are still mangled — that is what makes it one short line");
});

test("the compact-reveal echo — the reply that tells the owner what to do — is still there", () => {
  const min = fs.readFileSync(path.join(dir, "measure-compact-reveal.min.js"), "utf8");
  assert.match(min, /Measuring for/);
  assert.match(min, /Hover-reveal the sidebar/);
});

console.log("\nconsole-oneliner-build (" + passed + " passed)");
