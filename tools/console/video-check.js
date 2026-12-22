/*
 * ZENTRAL VIDEO CHECK — paste a snippet, get numbers, not adjectives.
 *
 * Two pastes, because a `<browser>` sits in a different process and the parent pane cannot
 * click inside it. `part: "setup"` runs in the browser console, `part: "click"` runs in the
 * console of the player pane (right-click the video → Inspect → Console).
 *
 * Part 1 (browser console) answers:
 *   - how tall the queue card's chrome is compared with the picture it needs
 *   - whether the ±10 s strips exist once or twice, and what actually happens on a click
 *   - whether Space reaches the player or is swallowed
 *   - whether a clone is left visible at the same time as the embed
 *
 * Part 2 (player pane console) reports the embed's own media element, so the numbers from
 * part 1 can be confirmed inside the document that really plays.
 *
 * Nothing here writes a preference, closes a tab it did not open, or prints a URL.
 */

// The same "Zentral diagnostic report v1" the other tools copy (docs/DIAGNOSTICS.md). This file carries no prelude.
const asReport = (title, lines, result) => ["Zentral diagnostic report v1", "[zentral build] " +
  (window.ZentralRuntime?.version ? "Zentral " + window.ZentralRuntime.version : "unknown"), "", "== " + title + " ==",
  ...lines.join("\n").split("\n").map((line) => "check: " + line), "", "RESULT: " + result].join("\n");

// ─── PART 1 · paste in the BROWSER console ────────────────────────────────────────────
if (part === "setup") {
  const preview = window.ZentralVideoPreview;
  if (!preview?.watchQueue) return "Zentral video is not loaded in this window";

  const queueCard = () => document.getElementById("zentral-video-watch-queue");
  const stage = () => queueCard()?.querySelector(".zvp-queue-stage");
  const h = (node) => Math.round(node?.getBoundingClientRect?.().height || 0);
  const gone = () => !!(queueCard()?.hasAttribute("data-superseded"));

  const report = [];
  const add = (ok, area, text) => report.push({ ok, area, text });

  // 1. The picture the queue needs, and the chrome around it.
  const queue = queueCard();
  if (!queue) {
    add(false, "surface", "no queue card: press ▶ on the playlist header first");
  } else {
    add(true, "surface", `queue card ${h(queue)} px, stage ${h(stage())} px`);
    const controls = [...queue.querySelectorAll(".zvp-queue-controls, .zvp-queue-seek-row")];
    const chrome = controls.reduce((sum, node) => sum + h(node), 0);
    const picture = h(stage());
    const ratio = picture ? Math.round((chrome / picture) * 100) : 0;
    add(
      ratio <= 45,
      "chrome",
      `${chrome} px of toolbar for a ${picture} px picture (${ratio} %)` +
        (ratio > 45 ? " — the chrome is eating the card" : ""),
    );
    const buttons = [...queue.querySelectorAll(".zvp-queue-controls button")];
    const sizes = new Set(buttons.map((b) => Math.round(b.getBoundingClientRect().height)));
    add(
      Math.max(...[...sizes, 0]) <= 30,
      "chrome",
      `${buttons.length} buttons, ${[...sizes].join("/") || 0} px tall`,
    );
  }

  // 1b. One toolbar, not two: the groups must not carry the block class themselves.
  const doubled = [...queue.querySelectorAll(".zvp-queue-controls .zvp-queue-controls")];
  add(
    doubled.length === 0,
    "chrome",
    doubled.length
      ? `${doubled.length} nested toolbar block(s): every rule applies twice`
      : "one toolbar block, two groups inside it",
  );

  // 2. Exactly one pair of ±10 s strips per picture.
  const previewBox = document.getElementById("zentral-video-preview");
  const sidebarStrips = [...(previewBox?.querySelectorAll(".zentral-video-preview-picture > .zentral-video-preview-skip") || [])];
  const edgeStrips = [...(queueCard()?.querySelectorAll(".zvp-queue-edge") || [])];
  const sidebarVisible = sidebarStrips.filter((b) => !b.hidden && !b.closest("[hidden]")).length;
  add(
    !(sidebarVisible && edgeStrips.length) && edgeStrips.length <= 2,
    "strips",
    `sidebar picture has ${sidebarVisible} (of ${sidebarStrips.length}), queue picture has ${edgeStrips.length}` +
      (sidebarVisible && edgeStrips.length ? " — two pairs on one screen" : ""),
  );

  // 2b. None of the sidebar's own strips may be reachable or painted while the queue owns
  // the slot. The owner saw them over the playing video: they were un-hidden 22%-wide
  // transparent zones, and their arrows came from a hover rule any theme could override.
  {
    const drawn = sidebarStrips.filter((b) => {
      const box = b.getBoundingClientRect?.();
      const own = getComputedStyle?.(b);
      const glyph = getComputedStyle?.(b, "::before")?.content;
      return !b.hidden && box && box.width > 4 && box.height > 4 &&
        (own?.display !== "none") && !!glyph && glyph !== "none" && glyph !== "normal";
    });
    const yielded = previewBox?.hasAttribute("data-yielded-to-queue");
    add(
      !yielded || drawn.length === 0,
      "strips",
      yielded
        ? (drawn.length
            ? `${drawn.length} sidebar strip(s) still drawn over the queue picture: ` +
              drawn.map((b) => b.className + " " + JSON.stringify(b.getBoundingClientRect?.().toJSON?.() || {})).join(" | ")
            : "the card yielded: none of its strips is drawn or hittable over the queue picture")
        : "the card owns the slot, so its strips may show on its own picture",
    );
  }

  // 3. Do they do anything? Click and ask the player where it is.
  const run = async () => {
    const wait = (ms) => new Promise((done) => setTimeout(done, ms));
    const forward = edgeStrips.find((b) => b.classList.contains("zvp-queue-edge-forward")) ||
      sidebarStrips.find((b) => b.classList.contains("zentral-video-preview-skip-forward"));
    if (!forward) {
      add(false, "strips", "no forward strip found to press");
    } else {
      const before = preview.watchQueue.state().time;
      const start = Date.now();
      forward.click();
      await wait(1200);
      const after = preview.watchQueue.state().time;
      add(
        Math.abs(after - before) > 1,
        "strips",
        `+10 s press: clock ${before.toFixed(1)} s → ${after.toFixed(1)} s after ${Date.now() - start} ms` +
          (Math.abs(after - before) > 1 ? "" : " — the press never reached the player"),
      );
    }

    // 4. The transport itself: does the actor answer at all?
    const source = preview.watchQueue;
    const started = Date.now();
    let actorLine;
    try {
      source.seekRelative(0);
      await wait(600);
      actorLine = `seekRelative(0) accepted in ${Date.now() - started} ms`;
      add(true, "transport", actorLine);
    } catch (error) {
      add(false, "transport", `transport threw: ${error.message}`);
    }

    // 5. Space: one press, one toggle, and only near the player.
    const state = () => preview.watchQueue.state();
    const toSpace = () => new KeyboardEvent("keydown", { key: " ", code: "Space", bubbles: true, cancelable: true });

    const active = document.activeElement;
    const typing = document.createElement("input");
    document.documentElement.append(typing);
    typing.focus();
    const pausedBeforeType = state().paused;
    typing.dispatchEvent(toSpace());
    await wait(400);
    add(
      state().paused === pausedBeforeType,
      "space",
      "Space while typing in a field: " + (state().paused === pausedBeforeType ? "field keeps the key" : "PLAYER TOGGLED — keys are being stolen"),
    );
    typing.remove();
    active?.focus?.();

    if (preview.watchQueue.state().playing) {
      const beforeSpace = state().paused;
      dispatchEvent(toSpace()); // a real key event on the window, as a keyboard would send it
      await wait(500);
      const afterSpace = state().paused;
      add(
        afterSpace !== beforeSpace,
        "space",
        `one Space over the player: ${beforeSpace ? "paused" : "playing"} → ${afterSpace ? "paused" : "playing"}`,
      );
    }

    // 6. One picture at a time: a clone must not be visible behind the embed.
    const surface = preview.surface?.() || {};
    // The preview card must yield while the queue owns the lease; a clone behind the embed
    // is the second player the owner saw.
    const yielded = !!document.getElementById("zentral-video-preview")?.hasAttribute("data-yielded-to-queue");
    add(
      !(surface.cloneHosts > 0 && surface.queueBrowser) || yielded,
      "surface",
      (yielded ? "preview card collapsed while the queue plays" : "preview card still drawing") +
        `, clone hosts ${surface.cloneHosts ?? "?"}`,
    );
    add(
      !(surface.cloneHosts > 0 && surface.queueBrowser),
      "surface",
      `clone hosts ${surface.cloneHosts ?? "?"}, queue browser ${surface.queueBrowser ? "present" : "absent"}, ` +
        `enlarged ${surface.enlarged ? "yes" : "no"}${surface.enlargedViaPreview ? " (via preview)" : ""}`,
    );
    if (surface.enlarged) add(!gone(), "surface", "enlarged, queue card not collapsed");
    add(!queueCard()?.hidden, "surface", "queue card mounted and visible");

    const ordered = report.map((row) => row.text).filter(Boolean);
    return asReport("Setup", [...ordered, "For the embed's own numbers, run part 2 in the player pane's console."],
      report.filter((row) => row.ok).length + " ok, " + report.filter((row) => !row.ok).length + " problems");
  };
  return run();
}

// ─── PART 2 · still the BROWSER console: the embed's own numbers ──────────────────────
// A <browser> inside the chrome window has no console of its own to open, so the check
// reaches into it through the registered content actor instead: ask it to move the media
// element, then read back where it really is. This is the only place the embed's geometry
// and clock can be observed, and it needs no extra paste.
if (part === "click") {
  const preview = window.ZentralVideoPreview;
  if (!preview?.inspectQueueMedia) return "this build has no embed inspector";
  const run = async () => {
    const media = await preview.inspectQueueMedia();
    if (!media.found) return asReport("Embed", ["embed not reporting: " + media.reason], "embed not reporting");
    const lines = [
      `embed media: readyState ${media.readyState}, ${media.videoWidth} px wide, ` +
        `${media.paused ? "paused" : "playing"} at ${media.time} s of ${media.duration ?? "live"} s`,
      `actor has an id for it: ${media.known ? "yes" : "no (the bar cannot control it yet)"}`,
      `native cloning available to the actor: ${media.canClone ? "yes" : "no"}`,
    ];
    const seek = await preview.probeSeek(Math.max(0, (media.time || 0) + 30));
    lines.push(
      `seek to ${seek.target} s: landed at ${seek.landed} s in ${seek.ms} ms (` +
        `${seek.reply}) — ${seek.ok ? "the embed moved" : "THE EMBED DID NOT MOVE"}`,
    );
    return asReport("Embed", lines, seek.ok ? "the embed moved" : "the embed did not move");
  };
  return run();
}

return 'pass part: "setup" (whole report) or part: "click" (embed only) — both in the browser console';
