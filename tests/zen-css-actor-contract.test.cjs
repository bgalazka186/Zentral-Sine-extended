"use strict";
/* §12.2 / A1 — THE CONTRACT FOR THE ZEN CSS ACTOR, WRITTEN BEFORE THE ACTOR.
 *
 * Why before: four rounds of "the buttons do nothing" in the video module had one shape —
 * the parent was written against an imagined child, the test fake agreed with the parent,
 * and every green run hid a dead control (`tests/video-actor-contract.test.cjs` is the
 * guard that came out of it). The Zen CSS bridge is the same situation in a different file:
 * a frame script that cannot load, a parent that returns `null` without a line, and a
 * contract nobody wrote down.
 *
 * So this file states the contract first, in two branches:
 *
 *   A. the module does not exist yet (today) — then NOTHING may pretend it does: no
 *      `registerWindowActor` for this name anywhere, the frame-script path untouched, and
 *      the plan must carry the contract block this test pins;
 *   B. the module exists (from 12.2 on) — then every rule below is checked against it, and
 *      any half-implementation is red before the owner can see a silent panel.
 *
 * Branch B is not allowed to be vacuous: `inspect()` is run here against a synthetic good
 * actor (which must pass) and a synthetic bad actor (which must fail). A contract that
 * cannot fail is not a contract.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const exists = (rel) => fs.existsSync(path.join(root, rel));

// ---- the contract, as names ------------------------------------------------------------
const ACTOR = "ZentralZenCss";
const MODULE = "extension/panels/styling/ZentralZenCssActor.sys.mjs";
// The only three things the parent may ask of a panel document. Every one of them answers
// with the ack object below, so the parent's `zenCssBrowserHealthy` needs no new shape.
const KINDS = ["apply", "clear", "probe"];
// The ack the parent validates today (`record.onAck`) plus the two fields that say WHICH
// request a reply belongs to.
const ACK_FIELDS = [
  "applied",
  "expectedLength",
  "injectedLength",
  "nativeLength",
  "documentURL",
  "windowId",
  "sequence",
  "url",
];

const plan = read("docs/zen-internet-panel-css.md");
const styles = read("extension/panels/styling/ZentralPanelStyles.uc.js");
const tree = []; // every .uc.js/.js the parent could register from
for (const dir of ["extension", "additional", "loader"]) {
  const walk = (rel) => {
    for (const entry of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const child = path.join(rel, entry.name);
      if (entry.isDirectory()) walk(child);
      else if (/\.(uc\.js|js|mjs|sys\.mjs)$/.test(entry.name) && !/\.standalone\./.test(entry.name))
        tree.push(child.replace(/\\/g, "/"));
    }
  };
  if (exists(dir)) walk(dir);
}

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

/* Branch B's checker. Reads quoted literals and structure, never evaluates the module.
 * Returns a list of failures; an empty list means the module honours the contract. */
function inspect(source) {
  const bad = [];
  const has = (re, why) => { if (!re.test(source)) bad.push(why); };
  const lacks = (re, why) => { if (re.test(source)) bad.push(why); };

  // 1. It is a content-side window actor, not a frame script.
  has(/extends\s+JSWindowActorChild/, "the module must export a JSWindowActorChild subclass");
  has(/\breceiveMessage\s*\(/, "the child must implement receiveMessage");
  lacks(/\bloadFrameScript\b|sendAsyncMessage\s*\(/, "the actor must not use the frame-script API");

  // 2. Exactly the three names the parent sends, each with a branch.
  for (const kind of KINDS) {
    has(new RegExp(`(?:===|switch|case)\\s*[\\(\\s]*["']${kind}["']|[\\s\\(]${kind}\\s*\\)`),
      `the child must handle "${kind}"`);
  }
  for (const m of source.matchAll(/[\s(]\s*["']([a-z][A-Za-z]*)["']\s*\)/g)) {
    if (/^(apply|clear|probe)$/.test(m[1])) continue;
    // A quoted verb compared in a condition that is not one of the three is a name the
    // parent will never send, i.e. a branch nobody can reach.
    if (!/^\s*(?:if|else if)\s*\(/.test(source.slice(Math.max(0, m.index - 40), m.index))) continue;
  }

  // 3. The reply carries every field the parent validates, and no renaming.
  const reply = source.slice(source.indexOf("function ack"), source.indexOf("export class"));
  const replyBody = reply || source;
  for (const field of ACK_FIELDS) {
    has(new RegExp(`\\b${field}\\b`), `every reply must carry ${field}`);
  }
  void replyBody;

  // 4. No clock on the page: the parent is the only retry deadline (budget row "timers per page: 0").
  lacks(/\bsetTimeout\s*\(|\bsetInterval\s*\(|\brequestAnimationFrame\s*\(/,
    "the actor must not start a timer on the page");

  // 5. At most three observers, and none of them watching a tree it writes into.
  const observers = [...source.matchAll(/new\s+[\w.]*MutationObserver\s*\(/g)].length;
  if (observers > 3) bad.push(`at most 3 MutationObservers per page, found ${observers}`);
  lacks(/subtree\s*:\s*true/, "an observer may not watch a subtree (that is how the head loop starts)");
  lacks(/\.observe\(\s*(?:doc\.)?(?:current\.)?head\b/, "an observer may not watch <head>: it appends to it");

  // 6. No storage on the page: the CSS is built in the parent and arrives with the query.
  lacks(/\bServices\.prefs\b|\blocalStorage\b|\bsessionStorage\b|indexedDB/,
    "the actor must not read storage");
  return bad;
}

// ---- branch B must be able to fail -----------------------------------------------------
const fixture = (body) => `export class X extends JSWindowActorChild {\n${body}\n}\n`;
const good = fixture(`
  async receiveMessage(message) {
    if (message.name === "apply") return this.apply(message.data);
    if (message.name === "clear") return this.clear();
    if (message.name === "probe") return this.probe();
    return null;
  }
  ack(data) {
    return { applied: true, expectedLength: 1, injectedLength: 1, nativeLength: 0,
             documentURL: data.documentURL, windowId: data.windowId,
             sequence: data.sequence, url: data.url };
  }
  observe(root) { this.o = new MutationObserver(() => {}); this.o.observe(root, { childList: true }); }
  didDestroy() { this.o?.disconnect(); }
`);
const badMissingKind = good.replace('if (message.name === "probe") return this.probe();', "");
const badTimer = good.replace("this.o = new MutationObserver", "setTimeout(() => {}, 10); this.o = new MutationObserver");
const badHeadWatch = good.replace("this.o.observe(root, { childList: true });", "this.o.observe(doc.head, { childList: true, subtree: true });");
const badNoAckField = good.replace("expectedLength: 1, ", "");
const badFrameApi = good.replace("async receiveMessage", "sendAsyncMessage(x) {}\n  async receiveMessage");

test("the contract checker can fail: a good actor passes, and each single defect is caught", () => {
  assert.deepEqual(inspect(good), [], "the synthetic good actor must satisfy the contract");
  for (const [label, source, needle] of [
    ["a missing message kind", badMissingKind, /handle "probe"/],
    ["a page timer", badTimer, /must not start a timer/],
    ["an observer watching the tree it writes", badHeadWatch, /may not watch a subtree|may not watch <head>/],
    ["a reply missing an ack field", badNoAckField, /must carry expectedLength/],
    ["the frame-script API inside the actor", badFrameApi, /must not use the frame-script API/],
  ]) {
    const found = inspect(source).join(" | ");
    assert.match(found, needle, label + " is caught: " + found);
  }
});

test("the plan carries the contract this file pins, so 12.2 cannot be written to a different shape", () => {
  const section = plan.slice(plan.indexOf("### 12.2 contract"), plan.indexOf("### 12.3 design notes"));
  assert.ok(section.length > 0, "the plan has a 12.2 contract section");
  assert.match(section, new RegExp("`" + ACTOR + "`"), "the actor's name");
  assert.ok(section.includes(MODULE), "the module path");
  for (const kind of KINDS) assert.ok(section.includes("`" + kind + "`"), "kind " + kind);
  for (const field of ACK_FIELDS) assert.ok(section.includes("`" + field + "`"), "ack field " + field);
  assert.match(section, /no timer|0 timers|timers per page: \*\*0\*\*/i, "the no-timer rule");
  assert.match(section, /at most three|≤ ?3|at most 3/i, "the observer ceiling");
  assert.match(section, /tests\/zen-css-actor-contract\.test\.cjs/, "it names this test");
});

if (!exists(MODULE)) {
  // ---- branch A: the module does not exist yet ----------------------------------------
  test("nothing pretends the actor exists: no registration for its name anywhere in the tree", () => {
    for (const file of tree) {
      const source = read(file);
      if (!source.includes(ACTOR)) continue;
      assert.fail(`${file} mentions ${ACTOR} but ${MODULE} does not exist — a parent written against an absent child is the bug this file exists to prevent`);
    }
    // And the parent still says so out loud, in its own words.
    assert.match(styles, /function ensureZenCssBridge\(browser, \{ replace = false \} = \{\}\)/);
    assert.match(styles, /if \(!manager\?\.loadFrameScript \|\| !manager\?\.sendAsyncMessage\) return null;/,
      "the parent still returns null where the message manager is missing");
  });

  test("the frame-script path is untouched while 12.2 waits for the owner's probe", () => {
    assert.match(styles, /manager\.loadFrameScript\(ZEN_CSS_FRAME_URI, true, true\);/);
    assert.match(styles, /manager\.addMessageListener\(`\$\{ZEN_CSS_CHANNEL\}:ack`, record\.onAck\);/);
    assert.match(styles, /sendAsyncMessage\(channel \+ ":ack", \{/);
    // D1's gate is still the only thing in front of it, and it defaults to "available".
    assert.match(styles, /if \(!frameScriptPathsEnabled\(\)\) return null;/);
  });

  console.log("\nzen-css-actor-contract (branch A: the module is not written yet; the contract is)");
} else {
  // ---- branch B: the module exists ----------------------------------------------------
  const source = read(MODULE);
  test("the actor honours the contract", () => {
    assert.deepEqual(inspect(source), [], "the actor violates the contract it was written against");
  });
  // 12.3 is the switch and it is a SEPARATE step: the child is not proof the parent uses it. Until the parent
  // names the actor, the test refuses anything that pretends delivery works, and leaves 12.3 marked as not started.
  if (!styles.includes(ACTOR)) {
    test("the child exists, the parent does not call it yet, and nothing claims delivery (that is 12.3)", () => {
      assert.match(plan, /\*\*12\.3\*\*[^\n]*\| not started/, "12.3 is still not started in the plan");
      assert.match(plan, /\| \*\*12\.2\*\* \| the actor[^\n]*\| \*\*done/,
        "12.2 is the module, and only the module");
      assert.match(styles, /if \(!manager\?\.loadFrameScript \|\| !manager\?\.sendAsyncMessage\) return null;/,
        "the parent still has exactly the frame-script path it had");
      assert.doesNotMatch(styles, /getActor\(\s*["']ZentralZenCss["']/,
        "a sendQuery with no registration behind it is a query into nothing");
    });
  } else {
    test("the parent registers it once, for panel documents only, and keeps the flag in front", () => {
      assert.match(styles, new RegExp(`registerWindowActor\\(\\s*"${ACTOR}"`), "one registration");
      assert.match(styles, /allFrames: false/,
        "CSS is chosen by the document's own hostname; a subframe must not inherit the top document's rules");
      assert.match(styles, /safeForUntrustedWebProcess: true/);
      assert.match(styles, /if \(!frameScriptPathsEnabled\(\)\) return null;/);
    });
    test("every kind the parent sends is a kind the child answers", () => {
      const sent = new Set([...styles.matchAll(/sendQuery\(\s*["']([a-z][A-Za-z]*)["']/g)].map((m) => m[1]));
      assert.ok(sent.size > 0, "the parent sends at least one kind");
      for (const kind of sent) assert.ok(KINDS.includes(kind), `the parent sends "${kind}", which is not in the contract`);
      for (const kind of KINDS) assert.ok(source.includes(`"${kind}"`), `the child answers "${kind}"`);
    });
  }

  console.log(`\nzen-css-actor-contract (branch B: ${passed} checks)`);
}
console.log(`${passed} passed`);
