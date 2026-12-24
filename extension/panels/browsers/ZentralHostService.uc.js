/*
 * ZENTRAL FILE GUIDE - extension/panels/browsers/ZentralHostService.uc.js
 *
 * Purpose: N16. Host a feature page in a hidden real tab (through window.ZentralAddonHosts) and show it in a slot
 *   in browser chrome: lifecycle per id, a hang watchdog with a restart limit, and an on-demand resource report.
 * Interaction / execution: a feature calls window.ZentralHostService.register(definition) and then
 *   handle.show(slot, visible, state). State lives with the caller; the page only draws it and sends actions back.
 * Ownership / failure: every failure ends in "not ready", and the caller keeps its own built-in UI. Nothing is
 *   scheduled while a page is hidden or inactive and has answered everything.
 * Registration: host-service
 * Loaded/created by: loader/ZentralRuntime.js
 */
(function () {
  "use strict";

  const PING_EVERY_MS = 2000;
  const REPLY_DEADLINE_MS = 4000;
  const START_DEADLINE_MS = 8000;
  const MISSES_BEFORE_RESTART = 2;
  const MAX_RESTARTS = 3;
  const RESTART_WINDOW_MS = 5 * 60 * 1000;
  const CRASH_EVENTS = ["oop-browser-crashed", "oop-browser-buildid-mismatch"];

  // Runs in the CONTENT process as a frame script (stringified): it may use nothing from the outer scope.
  function frameMain(config, pageMain) {
    const post = (data) => sendAsyncMessage(config.channel + ":up", data);
    let page = null;
    const wire = () => {
      const doc = content?.document;
      if (page || !doc || content.location.href !== config.url || doc.readyState === "loading") return;
      page = pageMain(content, (name) => post({ type: "action", name }));
      post({ type: "ready" });
    };
    addMessageListener(config.channel + ":down", ({ data }) => {
      wire();
      if (!page) return;
      if (data.type === "state") page.update(data.state);
      // Deliberate, BOUNDED hang for the watchdog check (ZentralHostService.debugHang).
      if (data.type === "hang") { const end = Date.now() + data.ms; while (Date.now() < end) {} }
      post({ type: "ack", seq: data.seq });
    });
    addEventListener("DOMContentLoaded", () => { page = null; wire(); }, true);
    wire();
  }

  function createService(window) {
    const Services = window.Services || globalThis.Services;
    const hosts = new Map();
    let generation = 0;
    let disposed = false;

    const warn = (label, error) => console.warn("[ZentralHostService] " + label, error);

    async function writePage(id, html) {
      const IO = window.IOUtils || globalThis.IOUtils;
      const Paths = window.PathUtils || globalThis.PathUtils;
      const directory = Paths.join(Paths.profileDir, "zentral-hosts");
      await IO.makeDirectory(directory, { ignoreExisting: true });
      const file = Paths.join(directory, id + ".html");
      // Atomic: another window may be loading this file while this one writes it.
      await IO.writeUTF8(file, html, { tmpPath: `${file}.${Date.now()}.tmp` });
      // A file: page runs in the file content process, away from the browser interface and from websites.
      return Paths.toFileURI(file);
    }

    function register(definition) {
      const { id } = definition;
      if (hosts.has(id)) return hosts.get(id).handle;
      const hostId = "zentral-host-" + id;
      const host = {
        state: "idle", reason: null, browser: null, tab: null, slot: null, visible: false,
        url: null, manager: null, channel: null, onUp: null, onFrame: null,
        data: null, sent: null, seq: 0, pending: 0, misses: 0, timer: null, timerDue: 0, restarts: [], totalRestarts: 0, run: 0,
      };
      const onScreen = () => !!(host.visible && host.slot?.isConnected !== false && !window.document.hidden);
      const changed = () => { try { definition.onChange?.(); } catch (error) { warn("onChange " + id, error); } };
      const setState = (state, reason = null) => {
        if (host.state === state && host.reason === reason) return;
        host.state = state; host.reason = reason; changed();
      };

      function clearTimer() {
        if (host.timer !== null) window.clearTimeout(host.timer);
        host.timer = null;
      }
      function arm(ms, fn) {
        clearTimer();
        host.timerDue = Date.now() + ms;
        host.timer = window.setTimeout(() => { host.timer = null; fn(); }, ms);
      }

      // Without these a background tab's page is not painted and its timers are throttled.
      function setActivity(active) {
        const browser = host.browser;
        if (!browser) return;
        const steps = [
          () => { if (browser.zenModeActive !== active) browser.zenModeActive = active; },
          () => { if (browser.docShellIsActive !== active) browser.docShellIsActive = active; },
          () => { if (browser.isRemoteBrowser && browser.renderLayers !== active) browser.renderLayers = active; },
        ];
        for (const step of active ? steps : steps.reverse()) { try { step(); } catch (_) {} }
      }

      function post(message) {
        const seq = ++host.seq;
        // The deadline belongs to the OLDEST unanswered message: later sends must not push it away. Armed before
        // sending, so an immediate answer finds it.
        if (!host.pending) { host.pending = seq; arm(REPLY_DEADLINE_MS, missed); }
        try { host.manager.sendAsyncMessage(host.channel + ":down", { ...message, seq }); }
        catch (error) { warn("send " + id, error); }
      }

      function missed() {
        // A sleeping or stalled computer fires timers late; that says nothing about the page.
        const late = Date.now() - host.timerDue > REPLY_DEADLINE_MS;
        host.pending = 0;
        if (!late && ++host.misses >= MISSES_BEFORE_RESTART) return restart("hung");
        post({ type: "ping" });
      }

      function idle() {
        clearTimer();
        if (host.state === "ready" && onScreen() && definition.isActive?.(host.data)) {
          arm(PING_EVERY_MS, () => { if (onScreen()) post({ type: "ping" }); });
        }
      }

      function sync() {
        if (host.state !== "ready") return;
        const next = JSON.stringify(host.data);
        if (next !== host.sent) { host.sent = next; post({ type: "state", state: host.data }); }
        else if (!host.pending && host.timer === null) idle();
      }

      function receive({ data }) {
        if (data?.type === "ready") {
          if (host.browser?.isRemoteBrowser === false) return fail("not-isolated");
          host.pending = 0; host.misses = 0; host.sent = null; clearTimer();
          setState("ready");
          sync();
        } else if (data?.type === "ack") {
          if (!host.pending || data.seq < host.pending) return;
          host.pending = 0; host.misses = 0;
          idle();
        } else if (data?.type === "action" && definition.actions.includes(data.name)) {
          try { definition.onAction(data.name); } catch (error) { warn("action " + id, error); }
        }
      }

      // A process switch gives the browser a NEW message manager; bind to whichever one it has now.
      function wire() {
        const manager = host.browser?.messageManager;
        if (!manager || manager === host.manager) return;
        host.manager?.removeMessageListener?.(host.channel + ":up", host.onUp);
        host.manager = manager;
        manager.addMessageListener(host.channel + ":up", host.onUp);
        const config = JSON.stringify({ channel: host.channel, url: host.url });
        const source = `(${frameMain})(${config}, ${definition.pageMain});`;
        manager.loadFrameScript("data:application/javascript;charset=utf-8," + encodeURIComponent(source), true);
      }

      function mount() {
        if (!host.browser || !host.slot || host.browser.parentNode === host.slot) return;
        window.ZentralMediaPlayer?.preserveAcrossMoves?.(host.browser);
        if (typeof host.browser._zentralMoveTo === "function") host.browser._zentralMoveTo(host.slot);
        else host.slot.appendChild(host.browser);
      }

      async function start() {
        const run = ++host.run;
        const api = window.ZentralAddonHosts;
        if (!api) return setState("unavailable", "no-bridge");
        setState("starting");
        try {
          const url = await writePage(id, definition.html);
          if (run !== host.run || disposed) return;
          const lease = api.acquire(hostId, definition.label);
          if (!lease) return setState("unavailable", "no-host-tab");
          Object.assign(host, { browser: lease.browser, tab: lease.tab, url, channel: `ZentralHost:${id}:${++generation}` });
          host.onUp = (message) => { if (run === host.run) receive(message); };
          host.onFrame = () => { wire(); setActivity(onScreen()); };
          host.browser.addEventListener("XULFrameLoaderCreated", host.onFrame);
          host.onCrash = () => { if (run === host.run) lost("crashed"); };
          host.onTabGone = (event) => { if (run === host.run && event.target === host.tab) lost("tab-closed"); };
          for (const type of CRASH_EVENTS) host.browser.addEventListener(type, host.onCrash);
          window.addEventListener?.("TabClose", host.onTabGone, true);
          window.addEventListener?.("TabBrowserDiscarded", host.onTabGone, true);
          host.browser.setAttribute("transparent", "true");
          mount();
          setActivity(onScreen());
          host.browser.loadURI(Services.io.newURI(url), { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
          arm(START_DEADLINE_MS, () => restart("start-timeout"));
          wire();
        } catch (error) {
          warn("start " + id, error);
          restart("start-error");
        }
      }

      // The tab or its content process is gone, or going, through no action of ours.
      const alive = () => host.tab?.isConnected !== false && host.browser?._bgalazkaAddonHostBrowser !== false;

      function detach() {
        try { host.browser.removeEventListener("XULFrameLoaderCreated", host.onFrame); } catch (_) {}
        for (const type of CRASH_EVENTS) { try { host.browser.removeEventListener(type, host.onCrash); } catch (_) {} }
        window.removeEventListener?.("TabClose", host.onTabGone, true);
        window.removeEventListener?.("TabBrowserDiscarded", host.onTabGone, true);
        try { host.manager?.removeMessageListener?.(host.channel + ":up", host.onUp); } catch (_) {}
      }

      // Stop using the dead host at once, restart on the next task: tabbrowser is still handling the same event.
      function lost(reason) {
        if (!host.browser) return;
        const run = ++host.run;
        clearTimer();
        setState("starting", reason);
        window.setTimeout(() => { if (run === host.run) restart(reason); }, 0);
      }

      function close() {
        host.run++;
        clearTimer();
        host.pending = 0; host.misses = 0; host.sent = null;
        if (!host.browser) return;
        detach();
        setActivity(false);
        try { window.ZentralAddonHosts?.release?.(hostId); } catch (error) { warn("release " + id, error); }
        host.browser = host.tab = host.manager = null;
      }

      function fail(reason) { close(); setState("failed", reason); }

      function restart(reason) {
        const now = Date.now();
        host.restarts = host.restarts.filter((at) => now - at < RESTART_WINDOW_MS);
        if (host.restarts.length >= MAX_RESTARTS) return fail(reason);
        host.restarts.push(now);
        host.totalRestarts++;
        console.warn(`[ZentralHostService] restarting ${id}: ${reason}`);
        close();
        if (onScreen()) start();
        else setState("idle", reason);
      }

      const onVisibility = () => handle.show(host.slot, host.visible, host.data);
      const onPointer = () => { if (host.state === "ready" && !host.pending) post({ type: "ping" }); };

      const handle = Object.freeze({
        // The one entry point, safe to call on every repaint. Returns true while the page can replace built-in UI.
        show(slot, visible, data) {
          // A card that is not in the document (yet, or any more) must never receive the browser.
          if (disposed || !slot || slot.isConnected === false) return false;
          const wasOnScreen = host.visible;
          if (slot !== host.slot) {
            host.slot?.removeEventListener?.("mouseover", onPointer);
            host.slot = slot;
            slot.addEventListener?.("mouseover", onPointer);
          }
          host.visible = !!visible;
          host.data = data;
          if (host.browser && !alive()) lost("tab-gone");
          const shown = onScreen();
          if (host.browser && alive()) {
            mount();
            setActivity(shown);
            if (!shown && !host.pending) clearTimer();
          }
          // "unavailable" is retried when the slot comes into view again, never once per repaint.
          if (shown && (host.state === "idle" || (host.state === "unavailable" && !wasOnScreen))) start();
          else if (shown) sync();
          return host.state === "ready";
        },
        // Call before the slot leaves the document: a tab's browser must not be removed with it.
        unmount(slot) {
          if (slot !== host.slot) return;
          slot.removeEventListener?.("mouseover", onPointer);
          host.slot = null; host.visible = false;
          if (!host.browser) return;
          setActivity(false);
          if (!host.pending) clearTimer();
          if (window.ZentralAddonHosts?.restore?.(hostId) !== true) { close(); setState("idle", "park-failed"); }
        },
        // Close the tab and forget failures (setting switched off).
        stop() {
          close();
          host.restarts = [];
          host.state = "idle"; host.reason = null;
        },
      });

      hosts.set(id, {
        host, handle, post,
        destroy() {
          handle.stop();
          host.slot?.removeEventListener?.("mouseover", onPointer);
          window.document.removeEventListener("visibilitychange", onVisibility);
        },
      });
      window.document.addEventListener("visibilitychange", onVisibility);
      return handle;
    }

    const snapshot = () => [...hosts].map(([id, { host }]) => ({
      id, state: host.state, reason: host.reason, visible: host.visible, restarts: host.totalRestarts,
      remoteType: host.browser?.remoteType ?? null,
      pid: host.browser?.browsingContext?.currentWindowGlobal?.osPid ?? null,
    }));

    return Object.freeze({
      register,
      snapshot,
      // On demand only. Memory is per PROCESS, so hosts sharing a pid share the number.
      async resources() {
        const rows = snapshot();
        const chrome = window.ChromeUtils || globalThis.ChromeUtils;
        const info = await chrome?.requestProcInfo?.();
        return rows.map((row) => ({ ...row, processMemory: info?.children?.find((p) => p.pid === row.pid)?.memory ?? null }));
      },
      debugHang(id, ms = 30000) {
        const entry = hosts.get(id);
        if (entry?.host.state !== "ready") return false;
        entry.post({ type: "hang", ms: Math.min(Number(ms) || 0, 60000) });
        return true;
      },
      destroy() {
        disposed = true;
        for (const entry of hosts.values()) entry.destroy();
        hosts.clear();
      },
    });
  }

  function init({ lifecycle }) {
    const service = createService(window);
    window.ZentralHostService = service;
    lifecycle.own(() => {
      service.destroy();
      if (window.ZentralHostService === service) delete window.ZentralHostService;
    });
  }

  if (window.ZentralRuntime) window.ZentralRuntime.register({ id: "host-service", init });
})();
