"use strict";
/* EVERY KIND THAT NEEDS A LEASE MUST CARRY ONE -- ON WHICHEVER CHANNEL IT TRAVELS.
 *
 * The owner's round-10 paste: fifteen `Error: disabled: Experimental Video Bridge disabled in
 * settings` lines from `ZentralVideoActor.sys.mjs`, `methods.native` and `methods.stream`
 * refused with `helper-version`, and the preview stuck on the slow "Video frames" path that
 * holds a still frame for a while before anything plays.
 *
 * The actor grants its 15 s document lease from the MESSAGE PAYLOAD
 * (`authorizeExperiments`), and it throws that error for Ready / Probe / Preview / Health /
 * ControlPreview / ControlHealth without one. The legacy frame-script path added
 * `experimentalEnabled` / `previewEnabled` to every request it sent. When `query()` was moved
 * onto the actor, `actorBridge().send()` forwarded the caller's data only -- so those six kinds
 * started arriving without a lease, and every one of them was refused. `playerQuery()` adds
 * the payload for `native`/`stream` alone, which is why exactly those two modes reached a
 * different failure and every other mode died with the owner's console line.
 *
 * This drives the REAL transport module with a fake browser whose actor records what it is
 * sent, and the REAL actor's lease rules are read from its own source.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const transportSrc = fs.readFileSync(path.join(root, "additional/video/controllers/ZentralVideoTransport.js"), "utf8");
const actorSrc = fs.readFileSync(path.join(root, "additional/video/content/ZentralVideoActor.sys.mjs"), "utf8");

let passed = 0;
const ok = (name) => { passed++; console.log("ok -", name); };

// ---- the actor's own list, read from the switch that throws ----------------------------
const leaseRequired = (() => {
  const at = actorSrc.indexOf("async receiveMessage(message) {");
  const block = actorSrc.slice(at, actorSrc.indexOf("if (message.name === \"Ready\")", at));
  const list = block.slice(block.indexOf("["), block.indexOf("].includes"));
  return new Set([...list.matchAll(/"([A-Za-z]+)"/g)].map((m) => m[1]));
})();

// ---- boot the real module ------------------------------------------------------------
function boot({ live = true, experimentalDisabled = false, actorThrows = null } = {}) {
  const sent = [];
  const factories = new Map();
  const browser = {
    isConnected: true,
    browsingContext: {
      id: 7,
      get currentWindowGlobal() {
        return {
          isClosed: false,
          getActor: () => ({
            async sendQuery(kind, data) {
            sent.push({ kind, data: { ...data } });
            if (actorThrows) throw new Error(actorThrows);
            // A Ready reply carries the fingerprints the parent compares.
            return kind === "Ready" ? { ok: true, ready: true, build: "b", helperId: "h" } : { ok: true };
          },
          }),
        };
      },
    },
  };
  const window = {
    ZentralModuleLoader: {
      define: (id, factory) => factories.set(id, factory),
      rootURI: "file:///zentral/",
    },
    // THIS Zen has no frame-script channel: `browser.messageManager` is undefined, exactly as
    // it is in the owner's build, so `bridge()` must fail loudly instead of pretending.
    messageManager: undefined,
  };
  const deps = {
    ACTOR: "ZentralVideoBridgeTest",
    CAPTIONS_PREF: "test.captions",
    CAPTION_EVENTS_PREF: "test.caption_events",
    CHANNEL: "ZentralVideoPreview:test",
    EXPERIMENTAL_FRAME_URI: "data:experimental",
    EXPERIMENT_HELPER_ID: "testhelper",
    FRAME_URI: "data:frame",
    MEDIA_EVENTS_PREF: "test.media_events",
    Services: { prefs: { getBoolPref: (_k, d = false) => d } },
    actorAttempted: false, actorModuleURI: "", actorReady: false,
    bridges: new Map(), captionWatch: null, current: null,
    diagnostics: {}, enabled: () => true,
    experimentalBridgeDisabled: () => experimentalDisabled,
    featureOn: () => true,
    liveBridgeEnabled: () => live,
    liveModeEnabled: (mode) => ["frame-native", "native", "frame-stream", "stream", "canvas-stream"].includes(mode),
    methodError() {}, methodState: {}, nextRequest: 0,
    normalLivePreviewEnabled: () => true,
    queueDiscovery: false, setCaption() {}, videoHidden: false,
  };
  vm.runInNewContext(transportSrc, {
    window, console, Map, Set, Object, Array, String, Number, Promise, Error, JSON, Date,
    setTimeout, clearTimeout,
    // The module imports Services at load time; there is no globalThis.Services in a bare
    // sandbox, so the import path is provided here and answers with the same fake above.
    globalThis: {},
    ChromeUtils: { importESModule: () => ({ Services: deps.Services }) },
    Services: deps.Services,
    Ci: {},
  });
  const factory = factories.get("video/ZentralVideoTransport");
  assert.ok(factory, "the transport module registers itself");
  const api = factory(deps);
  return { api, sent, browser, window };
}

// ---- 1. the two halves name the same kinds ------------------------------------------
{
  assert.ok(leaseRequired.size >= 6, "the actor really gates these kinds: " + [...leaseRequired].join(", "));
  assert.ok(leaseRequired.has("Ready") && leaseRequired.has("Probe") && leaseRequired.has("Health"),
    "including the three the preview's start path uses first");
  const declared = (() => {
    const at = transportSrc.indexOf("const LEASE_KINDS = new Set([");
    assert.ok(at > 0, "the transport declares which kinds need a lease");
    const block = transportSrc.slice(at, transportSrc.indexOf("]);", at));
    return new Set([...block.matchAll(/"([A-Za-z]+)"/g)].map((m) => m[1]));
  })();
  assert.deepEqual([...declared].sort(), [...leaseRequired].sort(),
    "the transport's lease list must be the actor's list, not a copy that can drift");
  ok("the transport and the actor agree on which kinds need a lease (" + [...declared].sort().join(", ") + ")");
}

(async () => {
  // ---- 2. with the live bridge on, every gated kind carries both flags -----------------
  {
    const { api, sent, browser } = boot({ live: true });
    for (const kind of leaseRequired) {
      sent.length = 0;
      await api.query(browser, kind, { callerField: 1 });
      const call = sent.find((entry) => entry.kind === kind);
      assert.ok(call, kind + " was not sent through the actor (sent: " + JSON.stringify(sent) + ")");
      assert.equal(call.data.experimentalEnabled, true,
        kind + " arrives without a lease, so the actor refuses it with the owner's console error");
      assert.equal(call.data.previewEnabled, true, kind + " carries the normal-preview flag too");
    }
    ok("every lease-required kind carries the lease when it travels over the actor");
  }

  // ---- 3. the caller's own fields survive, and are not overwritten --------------------
  {
    const { api, sent, browser } = boot({ live: true });
    sent.length = 0;
    await api.query(browser, "Probe", { videoRef: { id: 3 }, frameId: 11, ignoreDocumentVisibility: true });
    const call = sent.find((entry) => entry.kind === "Probe");
    assert.equal(call.data.videoRef.id, 3, "the caller's reference is intact");
    assert.equal(call.data.frameId, 11);
    assert.equal(call.data.ignoreDocumentVisibility, true);
    ok("the leverage is added beside the caller's fields, never instead of them");
  }

  // ---- 4. the kinds that must NOT carry it stay clean --------------------------------
  {
    const { api, sent, browser } = boot({ live: true });
    for (const kind of ["List", "Control", "State", "Caption", "Capture"]) {
      sent.length = 0;
      await api.query(browser, kind, { id: 1, action: "toggle" });
      const call = sent.find((entry) => entry.kind === kind);
      assert.ok(call, kind + " is routed to the actor");
      assert.equal("experimentalEnabled" in call.data, false,
        kind + " must not carry the lease: the queue sends its own and List is not gated");
      assert.equal("previewEnabled" in call.data, false, kind + " carries no preview flag");
    }
    ok("List, Control, State, Caption and Capture are not given a lease they do not need");
  }

  // ---- 5. with the live bridge off, nothing is added ----------------------------------
  {
    const { api, sent, browser } = boot({ live: false });
    sent.length = 0;
    // With the bridge off the module still routes gated kinds; the payload must be absent.
    await api.query(browser, "Ready", {});
    const call = sent.find((entry) => entry.kind === "Ready");
    assert.ok(call, "Ready still travels");
    assert.equal("experimentalEnabled" in call.data, false, "no bridge, no lease");
    assert.equal("previewEnabled" in call.data, false, "and no preview flag");
    ok("with the live bridge off nothing is added to any request");
  }

  // ---- 6. the owner's experiments-off switch is what the flag reflects ---------------
  {
    const { api, sent, browser } = boot({ live: true, experimentalDisabled: true });
    sent.length = 0;
    await api.query(browser, "Probe", {});
    const call = sent.find((entry) => entry.kind === "Probe");
    // `authorizeExperiments` grants a NORMAL preview lease from `previewEnabled` alone, so the
    // normal path keeps its lease while the experiment-gated sections stay shut. That is the
    // existing actor rule, not a new one.
    assert.equal(call.data.experimentalEnabled, false, "the experiment switch is off, and says so");
    assert.equal(call.data.previewEnabled, true, "normal previewing is still authorized");
    ok("a disabled experiment bridge is reported honestly instead of being hidden");
  }
  // ---- 7. the actor answers these kinds; the dead frame channel must not answer first ----
  // The owner's console showed Preview/ControlPreview/ControlHealth failing before any content
  // code ran. They are gated kinds outside `ACTOR_KINDS`, so `query` used to hand them to
  // `bridge()`, which throws "Browser frame message manager unavailable" on this build.
  {
    const { api, sent, browser } = boot({ live: true });
    for (const kind of ["Preview", "ControlPreview", "ControlHealth"]) {
      sent.length = 0;
      const answer = await api.query(browser, kind, { id: 2 });
      assert.equal(sent.length, 1, kind + " must reach the actor (it implements the kind)");
      assert.equal(sent[0].kind, kind);
      assert.ok(answer !== undefined, kind + " resolves instead of dying on the dead channel");
    }
    ok("Preview, ControlPreview and ControlHealth reach the actor instead of the dead frame channel");
  }

  // ---- 8. an actor refusal stays an actor refusal ---------------------------------------
  // If the actor itself says "disabled", the parent must not retry on a channel that cannot
  // exist: that replaced the real message with "Browser frame message manager unavailable"
  // in the opposite direction, and hid which refusal happened.
  {
    const { api, browser } = boot({ live: true, actorThrows: "disabled: Experimental Video Bridge disabled in settings" });
    let caught = null;
    try { await api.query(browser, "Preview", {}); } catch (error) { caught = String(error?.message || error); }
    assert.ok(caught && caught.includes("Experimental Video Bridge disabled"),
      "the actor's own refusal must be the error the caller sees (got " + caught + ")");
    ok("a refusal from the actor is reported as the actor's refusal");
  }
})().then(
  () => console.log("\ntransport-lease-payload (" + passed + " passed)"),
  (e) => { console.error(e); process.exitCode = 1; },
);
