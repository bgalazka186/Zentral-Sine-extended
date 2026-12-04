'use strict';
/* A MODE THAT NEEDS A TRANSPORT THIS ZEN DOES NOT HAVE MUST SAY SO, ONCE.
 *
 * The owner's round-11 report: "when i click find video now or it automatically detects video it
 * doesnt start to play immediately, its on still frame for a while ... i think it broken native
 * way of capturing and it completely fall back to capture video frames".
 *
 * `LIVE_MODES` starts with `frame-native`, described in the settings as the confirmed first
 * choice. The `frame-` modes are the only ones that ride the frame-script bridge, and current
 * Gecko has no `browser.messageManager` at all (the same fact `capture-channel` and
 * `transport-lease-payload` lock down). `startLivePreview` therefore built a receiver browser and
 * spun in its 5 s readiness loop asking a channel that cannot answer, per attempt, before the
 * paint loop moved on to the actor modes -- the owner's "still frame for a while". `bridge()`
 * then threw "Browser frame message manager unavailable", which the paint loop recorded as a
 * renderer failure with a retry backoff, so the dead mode also kept coming back.
 *
 * What the actor's `Preview` actually implements is the other half of the question, and it is
 * answered here rather than in a comment: `native`, `stream` and `canvas-stream`. `frame-native`
 * and `frame-stream` are the frame transport's spelling of the first two; the parent already
 * hands the actor the stripped name (`mode.replace("frame-", "")`), which is why the actor needs
 * no `frame-` case -- and why the frame modes can only work while the frame bridge exists.
 *
 * This test keeps the modes and the settings: a build that still has the bridge keeps them
 * available. On a build without it, the reason is named before a receiver is created.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const actorSrc = fs.readFileSync(path.join(root, 'additional/video/content/ZentralVideoActor.sys.mjs'), 'utf8');
const frameSrc = fs.readFileSync(path.join(root, 'additional/video/content/ZentralVideoFrame.js'), 'utf8');
const renderingSrc = fs.readFileSync(path.join(root, 'additional/video/controllers/ZentralVideoRendering.js'), 'utf8');
const transportSrc = fs.readFileSync(path.join(root, 'additional/video/controllers/ZentralVideoTransport.js'), 'utf8');

let passed = 0;
const ok = (name) => { passed++; console.log('ok -', name); };
const GONE = 'Frame bridge unavailable in this Zen (no message manager)';

/** The modes a renderer's `start()` really branches on, read from its own switch. */
function implementedModes(src) {
  const start = src.indexOf('async start({');
  const block = src.slice(start, src.indexOf('"Unknown preview mode"', start));
  return new Set([...block.matchAll(/mode === "([A-Za-z-]+)"/g)].map((m) => m[1]));
}

// ---- 1. the answer: what the actor's Preview implements ---------------------------------
{
  const actorModes = implementedModes(actorSrc);
  assert.deepEqual([...actorModes].sort(), ['canvas-stream', 'native', 'stream'],
    'the actor previews native cloning, a captured stream and a canvas stream; nothing else');
  assert.deepEqual([...implementedModes(frameSrc)].sort(), [...actorModes].sort(),
    'the frame helper mirrors the actor: a frame-* mode is the same renderer on another transport');
  assert.ok(![...actorModes].some((mode) => mode.startsWith('frame-')),
    'no helper has a `frame-` case: the parent strips the prefix before sending `mode`');
  assert.match(renderingSrc, /mode: mode\.replace\("frame-", ""\)/,
    'and that stripping happens in one place, in the parent');
  ok('Preview implements native, stream and canvas-stream; frame-* is transport, not a renderer');
}

// ---- boot the real Rendering module -----------------------------------------------------
function bootRendering({ frameChannel = false } = {}) {
  const factories = new Map();
  let receivers = 0;
  const document = {
    createXULElement() {
      receivers++;
      throw new Error('a receiver must not be created for a mode that cannot start');
    },
    getElementById: () => null,
    querySelector: () => null,
  };
  const window = {
    ZentralModuleLoader: { define: (id, factory) => factories.set(id, factory), rootURI: 'file:///zentral/' },
    innerWidth: 800, innerHeight: 600,
  };
  const deps = {
    BUILD: 'test-build', EXPERIMENT_HELPER_ID: 'testhelper',
    LIVE_MODES: ['frame-native', 'native', 'frame-stream', 'stream', 'canvas-stream'],
    RENDER_MODES: ['frame-native', 'native', 'frame-stream', 'stream', 'canvas-stream', 'canvas', 'snapshot'],
    WORKING_MODES: ['canvas', 'snapshot'],
    current: null, unavailableBySource: new Map(), failedRenderers: new Set(),
    rendererRetryCounts: new Map(),
    sourceKey: (source) => String(source?.data?.documentId) + ':' + String(source?.data?.frameId),
    frameChannel: () => frameChannel,
    liveModeEnabled: () => true,
    liveBridgeEnabled: () => true,
    experimentalBridgeDisabled: () => false,
    selectedModeOnly: () => true,
    disposed: false, previewGeneration: 4,
    Services: { prefs: { getIntPref: (_k, d) => d, getBoolPref: (_k, d) => d } },
    powerOn: () => false,
    methodError() {}, methodState: {}, t: (value) => value,
  };
  vm.runInNewContext(renderingSrc, {
    window, document, console, Map, Set, Object, Array, String, Number, Promise, Error, JSON, Date,
    Math, performance, setTimeout, clearTimeout,
  });
  const factory = factories.get('video/ZentralVideoRendering');
  assert.ok(factory, 'the rendering module registers itself');
  return { api: factory(deps), deps, receivers: () => receivers };
}

/** A source browser of this Zen: there is no frame-script channel on any of them. */
function videoSource({ frameChannel = false } = {}) {
  const browser = {
    isConnected: true,
    messageManager: frameChannel
      ? { loadFrameScript() {}, sendAsyncMessage() {}, addMessageListener() {}, removeMessageListener() {} }
      : undefined,
  };
  return {
    method: 'frame', browser,
    context: { currentWindowGlobal: { innerWindowId: 21 } },
    data: { kind: 'video', videoRef: { id: 1 }, documentId: 21, frameId: 3, canClone: true },
  };
}

(async () => {
  // ---- 2. the reason names the missing transport, and only for the frame modes ----------
  {
    const { api } = bootRendering();
    const source = videoSource();
    assert.equal(api.unavailableReason('frame-native', source), GONE,
      'frame-native needs the frame bridge, and this Zen has none');
    assert.equal(api.unavailableReason('frame-stream', source), GONE,
      'frame-stream needs the same bridge');
    for (const mode of ['native', 'stream', 'canvas-stream']) {
      assert.equal(api.unavailableReason(mode, source), '',
        mode + ' rides the actor, so it must stay available');
    }
    ok('the frame modes name the missing bridge; the actor modes stay available');
  }

  // ---- 3. the modes and the settings are kept for a build that has the bridge -----------
  {
    const { api } = bootRendering({ frameChannel: true });
    const source = videoSource({ frameChannel: true });
    assert.equal(api.unavailableReason('frame-native', source), '',
      'with a frame channel the first-choice mode must keep working');
    assert.equal(api.unavailableReason('frame-stream', source), '');
    assert.ok(/FRAME_TRANSPORT_MODES/.test(renderingSrc),
      'the frame modes are still named in the build, not deleted from it');
    ok('a Zen with the frame bridge keeps both frame modes available');
  }

  // ---- 4. no receiver is created, so the 5 s readiness loop cannot run ------------------
  {
    for (const diagnostic of [false, true]) {
      const { api, deps, receivers } = bootRendering();
      const source = videoSource();
      deps.current = source;
      let caught = null;
      try {
        // `diagnostic` skips the `unavailableReason` refusal, which is exactly the "Test all"
        // path the owner's console came from: it used to build a receiver and wait five seconds.
        await api.startLivePreview(source, 'frame-native', deps.previewGeneration, diagnostic);
      } catch (error) { caught = error; }
      assert.ok(caught, 'a frame mode cannot start in this Zen');
      assert.match(String(caught.message), /Frame bridge unavailable in this Zen/,
        'and the failure is the build fact, not a receiver-readiness timeout (got ' + caught?.message + ')');
      assert.equal(receivers(), 0, 'no receiver browser was created, so no readiness loop ran');
      assert.equal(deps.unavailableBySource.size, 0,
        'a missing transport is not a renderer failure: it must not start a retry backoff');
    }
    ok('a mode whose transport is absent fails before a receiver exists, with no retry recorded');
  }

  // ---- 5. canvas-stream travels on the actor channel -----------------------------------
  {
    const factories = new Map();
    const sent = [];
    const browser = {
      isConnected: true,
      browsingContext: {
        id: 9,
        get currentWindowGlobal() {
          return {
            isClosed: false, innerWindowId: 30,
            // FAKE-SUBSET: Preview only. This section proves which CHANNEL `canvas-stream` takes,
            // so the actor records the request and answers with the shape the parent checks
            // (`ok`); it does not model the other twelve kinds.
            getActor: () => ({ async sendQuery(kind, data) {
              sent.push({ kind, data: { ...data } });
              return kind === "Preview" ? { ok: true } : null;
            } }),
          };
        },
      },
      messageManager: undefined,
    };
    const window = { ZentralModuleLoader: { define: (id, factory) => factories.set(id, factory), rootURI: 'file:///zentral/' } };
    const deps = {
      ACTOR: 'ZentralVideoBridgeTest', CAPTIONS_PREF: 'p', CAPTION_EVENTS_PREF: 'p', CHANNEL: 'C',
      EXPERIMENTAL_FRAME_URI: 'data:a', EXPERIMENT_HELPER_ID: 'h', FRAME_URI: 'data:b', MEDIA_EVENTS_PREF: 'p',
      Services: { prefs: { getBoolPref: (_k, d = false) => d } }, actorAttempted: false, actorModuleURI: '', actorReady: false,
      bridges: new Map(), captionWatch: null, current: null, diagnostics: {}, enabled: () => true,
      experimentalBridgeDisabled: () => false, featureOn: () => true, liveBridgeEnabled: () => true,
      liveModeEnabled: () => true, methodError() {}, methodState: {}, nextRequest: 0,
      normalLivePreviewEnabled: () => true, queueDiscovery: false, setCaption() {}, videoHidden: false,
    };
    vm.runInNewContext(transportSrc, {
      window, console, Map, Set, Object, Array, String, Number, Promise, Error, JSON, Date,
      setTimeout, clearTimeout, globalThis: {},
      ChromeUtils: { importESModule: () => ({ Services: deps.Services }) },
      Services: deps.Services, Ci: {},
    });
    const api = factories.get('video/ZentralVideoTransport')(deps);
    // Actor registration is not what this section is about (it needs a real resource:// install);
    // latch it the way `ensureActor()` does after a successful registration.
    deps.actorAttempted = true;
    deps.actorReady = true;
    const result = await api.playerQuery(browser, 'canvas-stream', 'Preview', { videoRef: { id: 1 } });
    assert.equal(sent.length, 1, 'canvas-stream reaches the actor in one call');
    assert.equal(sent[0].kind, 'Preview');
    assert.deepEqual(result, { ok: true });
    assert.match(transportSrc, /mode === "native" \|\|\s*\n?\s*mode === "stream" \|\|\s*\n?\s*mode === "canvas-stream"/,
      'canvas-stream is on the direct actor branch, not the frame-script fallback');
    ok('canvas-stream is a direct actor mode, like native and stream');
  }
})().then(
  () => console.log(`\nframe-bridge-availability (${passed} passed)`),
  (error) => { console.error(error); process.exitCode = 1; },
);
