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

  // 2. Exactly one pair of ±10 s strips per picture.
  const previewBox = document.getElementById("zentral-video-preview");
  const sidebarStrips = [...(previewBox?.querySelectorAll(".zentral-video-preview-picture > .zentral-video-preview-skip") || [])];
  const edgeStrips = [...(queueCard()?.querySelectorAll(".zvp-queue-edge") || [])];
  add(
    !(sidebarStrips.length && edgeStrips.length),
    "strips",
    `sidebar picture has ${sidebarStrips.length}, queue picture has ${edgeStrips.length}` +
      (sidebarStrips.length && edgeStrips.length ? " — two pairs on one screen" : ""),
  );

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
    add(
      !(surface.cloneHosts > 0 && surface.queueBrowser),
      "surface",
      `clone hosts ${surface.cloneHosts ?? "?"}, queue browser ${surface.queueBrowser ? "present" : "absent"}, ` +
        `enlarged ${surface.enlarged ? "yes" : "no"}${surface.enlargedViaPreview ? " (via preview)" : ""}`,
    );
    if (surface.enlarged) add(!gone(), "surface", "enlarged, queue card not collapsed");
    add(!queueCard()?.hidden, "surface", "queue card mounted and visible");

    const ordered = report.map((row) => row.text).filter(Boolean);
    return (
      ordered.join("\n") +
      "\n\nRESULT: " +
      report.filter((row) => row.ok).length +
      " ok, " +
      report.filter((row) => !row.ok).length +
      " problems" +
      "\n\nFor the embed's own numbers, run part 2 in the player pane's console."
    );
  };
  return run();
}

// ─── PART 2 · paste in the PLAYER PANE console (right-click the video → Inspect) ───────
if (part === "click") {
  // This document is the embedded player itself. It cannot be reached from the parent pane,
  // so this half reports the one thing only it knows: the media element the bar drives.
  const videos = [...document.querySelectorAll("video")];
  const media = videos.find((v) => v.videoWidth > 0) || videos[0];
  if (!media) return "no <video> in this document (wrong console?)";
  const before = media.currentTime;
  media.currentTime = Math.min(media.duration || 1e9, before + 10);
  return JSON.stringify({
    document: document.documentURI.replace(/\?.*$/, ""),
    readyState: media.readyState,
    paused: media.paused,
    duration: Number.isFinite(media.duration) ? Math.round(media.duration) : "live",
    seekWorked: Math.abs(media.currentTime - before) > 1,
    from: Math.round(before),
    to: Math.round(media.currentTime),
  });
}

return 'pass part: "setup" (browser console) or part: "click" (player pane console)';
