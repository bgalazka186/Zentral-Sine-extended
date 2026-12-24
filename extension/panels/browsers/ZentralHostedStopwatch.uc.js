/*
 * ZENTRAL FILE GUIDE - extension/panels/browsers/ZentralHostedStopwatch.uc.js
 *
 * Purpose: N16 pilot. The Clock widget's stopwatch face drawn by a page in a hosted tab.
 * Interaction / execution: the Clock calls window.ZentralHostedStopwatch.render() when it paints. The stopwatch
 *   state stays in the Clock; the page receives copies and sends toggle/lap/reset/flip back.
 * Ownership / failure: off by default. render() returns false whenever the page is not ready, and the Clock then
 *   shows its built-in stopwatch.
 * Registration: hosted-stopwatch
 * Loaded/created by: loader/ZentralRuntime.js
 */
(function () {
  "use strict";
  const PREF = "zen.workspace.zentral.hosts.stopwatch";

  const HTML = `<!doctype html><meta charset="utf-8"><title>Zentral stopwatch</title><style>
html,body{margin:0;background:transparent;overflow:hidden;font:13px system-ui,sans-serif;text-align:center}
#time{font-size:24px;font-variant-numeric:tabular-nums;cursor:pointer}
button{font:inherit;color:inherit;background:transparent;border:1px solid currentColor;border-radius:6px;margin:2px;padding:1px 8px}
button:disabled{opacity:.4}
#laps{max-height:34px;overflow:auto;font-size:11px}
</style><div id="time">00:00</div><button id="toggle"></button><button id="lap"></button><button id="reset"></button><div id="laps"></div>`;

  // Stringified into the content process: self-contained.
  function pageMain(win, act) {
    const doc = win.document;
    const el = (id) => doc.getElementById(id);
    const format = (ms) => {
      const total = Math.max(0, Math.floor(ms / 1000));
      const pad = (n) => String(n).padStart(2, "0");
      const h = Math.floor(total / 3600);
      const m = Math.floor(total / 60) % 60;
      return (h ? h + ":" + pad(m) : String(m)) + ":" + pad(total % 60);
    };
    el("time").addEventListener("click", () => act("flip"));
    for (const id of ["toggle", "lap", "reset"]) el(id).addEventListener("click", () => act(id));
    return {
      // No timer in the page: the Clock already repaints once a second while the stopwatch runs, and sends the time.
      update(state) {
        doc.documentElement.style.color = state.color || "";
        el("toggle").textContent = state.running ? state.labels.stop : state.labels.start;
        el("lap").textContent = state.labels.lap;
        el("reset").textContent = state.labels.reset;
        el("lap").hidden = !state.running;
        el("reset").disabled = !state.running && !state.elapsedMs;
        el("laps").textContent = "";
        for (let i = state.laps.length - 1; i >= 0 && i >= state.laps.length - 20; i--) {
          const row = doc.createElement("div");
          row.textContent = "#" + (i + 1) + "  " + format(state.laps[i]);
          el("laps").appendChild(row);
        }
        el("time").textContent = format(state.elapsedMs);
      },
    };
  }

  function createStopwatch(window) {
    const Services = window.Services || globalThis.Services;
    let handle = null;
    let view = null;
    let owner = null;
    const enabled = () => { try { return Services.prefs.getBoolPref(PREF, false); } catch (_) { return false; } };
    const repaint = () => { try { view?.repaint(); } catch (error) { console.warn("[Zentral] hosted stopwatch repaint", error); } };

    function host() {
      // The service can be torn down and built again; a handle from the old one never becomes ready.
      if (window.ZentralHostService !== owner) { owner = window.ZentralHostService; handle = null; }
      if (handle || !owner) return handle;
      handle = window.ZentralHostService.register({
        id: "stopwatch",
        label: "Stopwatch",
        html: HTML,
        pageMain: String(pageMain),
        actions: ["toggle", "lap", "reset", "flip"],
        isActive: (data) => !!data?.running,
        onAction: (name) => view?.act(name),
        onChange: repaint,
      });
      return handle;
    }

    const observer = () => { if (!enabled()) handle?.stop(); repaint(); };
    Services.prefs.addObserver(PREF, observer);

    return {
      api: Object.freeze({
        // next: { slot, visible, stopwatch, labels, color, act, repaint }
        render(next) {
          view = next;
          if (!enabled() || !host()) return false;
          const { running, startedAt, accumulatedMs, laps } = next.stopwatch;
          return handle.show(next.slot, next.visible, {
            running: !!running, elapsedMs: accumulatedMs + (running ? Math.floor((Date.now() - startedAt) / 1000) * 1000 : 0),
            laps: laps.slice(), labels: next.labels, color: next.color,
          });
        },
        unmount(slot) {
          handle?.unmount(slot);
          if (view?.slot === slot) view = null;
        },
      }),
      destroy() {
        Services.prefs.removeObserver(PREF, observer);
        handle?.stop();
      },
    };
  }

  function init({ lifecycle }) {
    const stopwatch = createStopwatch(window);
    window.ZentralHostedStopwatch = stopwatch.api;
    lifecycle.own(() => {
      stopwatch.destroy();
      if (window.ZentralHostedStopwatch === stopwatch.api) delete window.ZentralHostedStopwatch;
    });
  }

  if (window.ZentralRuntime) window.ZentralRuntime.register({ id: "hosted-stopwatch", init });
})();
