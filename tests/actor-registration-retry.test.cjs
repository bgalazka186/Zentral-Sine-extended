'use strict';
/* ONE EARLY FAILURE MUST NOT DISABLE THE ACTOR FOR THE SESSION (docs/archive/todo-2026-12-08/TODO_OPEN_ITEMS.md §10.6).
 *
 * `ensureActor()` sets `deps.actorAttempted = true` BEFORE it tries, and nothing ever clears it.
 * So a single failure -- the resource alias not ready yet at startup, `registerWindowActor`
 * throwing for any reason other than "already registered", the package path not resolvable in the
 * first second of a session -- is permanent: every later `ensureActor()` returns the same `false`,
 * Discovery returns `[]` for the rest of the session, and the preview falls back to still frames.
 * The owner's symptom is "the clone feature is disabled and it does not find it" with no attempt
 * left that could succeed.
 *
 * The fix is a bounded retry, not a loop:
 *   - a failure is recorded with its reason and a generation number;
 *   - one retry is allowed per GENERATION change (the caller also bumps it on a document
 *     navigation), which is what makes it a retry and not a background job;
 *   - a permanent refusal (a non-installed actor location, a registration that will never work)
 *     is latched for good, because retrying it cannot succeed;
 *   - the reason stays readable in `methodState.actor`, so the diagnostics line says why.
 *
 * This test drives the REAL transport module in a `node:vm` sandbox with a fake `ChromeUtils`, so
 * it exercises `ensureActor()` itself, not a copy of its rules.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'additional/video/controllers/ZentralVideoTransport.js'), 'utf8');

let passed = 0;
const ok = (name) => { passed++; console.log('ok -', name); };

/**
 * Boot the transport with a `registerWindowActor` we control.
 * `failures` is how many calls throw before a call succeeds; `permanent` throws something that
 * proves the location itself is wrong (the resource must resolve to file:/jar:).
 */
function boot({ failures = 0, permanent = null, aliasFails = 0 } = {}) {
  const factories = new Map();
  const calls = { register: 0, alias: 0 };
  const errors = [];
  const state = { actorAttempted: false, actorReady: false, methodState: {} };
  // A relative URI resolves against its base, exactly as the installed-package path does: a
  // resource:// root plus a relative file name is still a resource: URI, which the loop must then
  // resolve to the real file:/jar: location.
  const uri = (spec, base) => {
    const absolute = /^[a-z]+:/.test(String(spec)) ? String(spec) : (base ? base.spec + String(spec) : String(spec));
    return { spec: absolute, scheme: absolute.split(":")[0], base };
  };
  const Services = {
    io: {
      newURI: (spec, _charset, base) => uri(spec, base),
      getProtocolHandler: () => ({
        QueryInterface: () => Services.io.getProtocolHandler(),
        resolveURI: (value) => {
          calls.alias++;
          if (calls.alias <= aliasFails) throw new Error("alias not ready");
          // A real installed location: the loop accepts only file:/jar:.
          return "file:///home/user/.zen/zentral/video/content/";
        },
        setSubstitution: () => {},
      }),
    },
    prefs: { getBoolPref: (_k, d = false) => d },
  };
  const ChromeUtils = {
    importESModule: () => ({ Services }),
    registerWindowActor: (name) => {
      calls.register++;
      if (permanent) throw new Error(permanent);
      if (calls.register <= failures) throw new Error("registration failed: actor system not ready");
    },
  };
  const window = { ZentralModuleLoader: { define: (id, factory) => factories.set(id, factory), rootURI: "resource://zentral/" } };
  const deps = {
    ACTOR: "ZentralVideoBridgeTest", CAPTIONS_PREF: "p", CAPTION_EVENTS_PREF: "p", CHANNEL: "C",
    EXPERIMENTAL_FRAME_URI: "data:a", EXPERIMENT_HELPER_ID: "0123456789abcdef", FRAME_URI: "data:b",
    MEDIA_EVENTS_PREF: "p", Services,
    get actorAttempted() { return state.actorAttempted; },
    set actorAttempted(value) { state.actorAttempted = value; },
    get actorReady() { return state.actorReady; },
    set actorReady(value) { state.actorReady = value; },
    actorModuleURI: "", bridges: new Map(), captionWatch: null, current: null,
    diagnostics: {}, enabled: () => true, experimentalBridgeDisabled: () => false,
    featureOn: () => true, liveBridgeEnabled: () => true, liveModeEnabled: () => true,
    methodError: (method, error) => { errors.push(String(error)); state.methodState[method] = String(error).slice(0, 160); },
    methodState: state.methodState, nextRequest: 0, normalLivePreviewEnabled: () => true,
    queueDiscovery: false, setCaption() {}, videoHidden: false,
  };
  vm.runInNewContext(src, {
    window, console, Map, Set, Object, Array, String, Number, Promise, Error, JSON, Date,
    setTimeout, clearTimeout, globalThis: {}, ChromeUtils, Services, Ci: { nsIResProtocolHandler: {} }, Components: {},
  });
  const api = factories.get("video/ZentralVideoTransport")(deps);
  return { api, calls, deps, state, errors };
}

// ---- 1. a transient failure is retried, and the retry can succeed ----------------------
{
  const { api, calls, deps, state } = boot({ failures: 1 });
  assert.equal(api.ensureActor(), false, 'the first call fails');
  assert.equal(calls.register, 1);
  // The generation moves on (a scan, a navigation, the card mounting) and the retry succeeds.
  deps.actorAttempted; // read, to prove the latch is not a boolean the caller must know about
  state.retryGeneration = 1;
  const second = api.ensureActor({ generation: 1 });
  assert.equal(second, true,
    'one failure at startup must not disable the actor: the next generation retries and succeeds');
  assert.equal(calls.register, 2, 'the retry really called registerWindowActor again');
  assert.equal(deps.actorReady, true);
  ok('a transient registration failure is retried on the next generation and can succeed');
}

// ---- 2. the retry is bounded: a second call in the same generation is free --------------
{
  const { api, calls } = boot({ failures: 1 });
  assert.equal(api.ensureActor({ generation: 0 }), false);
  for (let i = 0; i < 5; i++) assert.equal(api.ensureActor({ generation: 0 }), false);
  assert.equal(calls.register, 1, 'the same generation does not retry again: no busy loop');
  ok('the retry happens once per generation, not once per call');
}

// ---- 3. a permanent refusal is latched for good ----------------------------------------
{
  const { api, calls, deps } = boot({ permanent: "Actor resource must resolve to an installed file" });
  assert.equal(api.ensureActor({ generation: 0 }), false);
  assert.equal(api.ensureActor({ generation: 1 }), false);
  assert.equal(api.ensureActor({ generation: 2 }), false);
  assert.equal(calls.register, 1,
    'a refusal that cannot succeed is not retried every generation (it is a build fact)');
  assert.match(String(deps.methodState.actor), /installed file/,
    'and the reason stays readable for the diagnostics line');
  ok('a permanent refusal is latched and explained, not retried');
}

// ---- 4. success is latched as before: no further registrations -------------------------
{
  const { api, calls } = boot();
  assert.equal(api.ensureActor({ generation: 0 }), true);
  for (let generation = 1; generation < 8; generation++) api.ensureActor({ generation });
  assert.equal(calls.register, 1, 'a registered actor is never registered a second time');
  ok('success is still a one-time latch: eight calls, one registration');
}

// ---- 5. the failure reason is in methodState, so the card can say it -------------------
{
  const { api, deps } = boot({ failures: 1 });
  api.ensureActor({ generation: 0 });
  assert.match(String(deps.methodState.actor), /registration failed|not ready/,
    'a failed attempt writes its reason, which is what the card prints');
  ok('a failed attempt leaves its reason in methodState.actor');
}

// ---- 6. alias failures are transient too (the alias is created by us, a moment later) --
{
  const { api, calls, deps } = boot({ aliasFails: 1 });
  assert.equal(api.ensureActor({ generation: 0 }), false, 'the alias was not ready on the first try');
  assert.equal(api.ensureActor({ generation: 1 }), true, 'and is retried on the next generation');
  assert.ok(calls.register >= 1, 'and the registration then ran');
  assert.equal(deps.actorReady, true);
  ok('a resource-alias failure is treated as transient, not as a dead feature');
}

console.log(`\nactor-registration-retry (${passed} passed)`);
