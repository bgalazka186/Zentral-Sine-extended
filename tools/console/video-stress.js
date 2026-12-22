/* ZENTRAL VIDEO STRESS — VQ-10.1 skeleton, not yet a measurement suite.
 * Paste into Zen Browser Console. Quick mode is reserved for about two minutes;
 * the hard stop is fifteen minutes. Abort any time with:
 *   window.__zentralStressAbort = true
 * This skeleton opens no tabs, sends no requests and changes no preferences.
 * Future scenarios must register cleanup immediately, use only temporary tabs,
 * restore any preference they change, avoid private data, and cooperate with
 * api.active()/api.wait() so no work continues after abort or the watchdog.
 * Clipboard prelude captures console output; avoid unrelated sensitive output
 * while this tool runs. No scenario measurements are claimed by this skeleton.
 */

/* zentral-clipboard-prelude:start
 *
 * Pasted at the top of every console tool in this folder, so a run copies itself without anyone selecting text.
 *
 * Why it exists: the two things that used to get lost were the printed *warnings* and the *errors*. A probe that throws
 * never reaches its own clipboard call, and a line printed with console.warn never entered a report at all. So this
 * records every console line from the moment it is installed, and copies when the console has been quiet for a moment —
 * a tool that answers with `return` inside an IIFE, or from a `setTimeout` after 10 s, both end the same way: quiet, then
 * a copy that contains the whole run.
 *
 * It is inlined verbatim into each tool by tools/apply-console-clipboard.cjs (which is also how `--check` proves the
 * copies have not drifted), and tests/console-clipboard-prelude.test.cjs replays it against a fake console: the original
 * output still goes out, warn/error are recorded, a thrown error still copies, and the wrapper is removed afterwards.
 *
 * It never changes behaviour: no preference, no file, no DOM. If the clipboard is unavailable it says so in one line and
 * the recording is printed instead.
 */
var __zentralAutoClipboard = function (options) {
  const opts = options || {};
  const lines = [];
  const original = { log: console.log, warn: console.warn, error: console.error, info: console.info };
  // WHICH BUILD MEASURED THIS. The first SponsorBlock reports could not say which build was running or which embed flags it had,
  // and a report that does not name its build cannot be compared with the next one. One line, every field optional, nothing
  // personal: the Zentral version, the video build, the browser name and version. Anything that cannot be read is simply left out.
  const identityLine = () => {
    const pick = (fn) => { try { const v = fn(); return v === undefined || v === null || v === "" ? null : String(v); } catch (_) { return null; } };
    // (a named function, not an IIFE: tests locate a probe's own code by the first IIFE in the file)
    function currentWindow() {
      try { return Services.wm.getMostRecentBrowserWindow() || (typeof window !== "undefined" ? window : null); }
      catch (_) { return typeof window !== "undefined" ? window : null; }
    }
    const win = currentWindow();
    const parts = [];
    const zentral = pick(() => win.ZentralRuntime.version);
    const video = pick(() => win.ZentralVideoPreview.diagnostics().build);
    const browser = pick(() => Services.appinfo.name + " " + Services.appinfo.version);
    if (zentral) parts.push("Zentral " + zentral);
    if (video) parts.push("video " + video);
    if (browser) parts.push(browser);
    return "[zentral build] " + (parts.join(" · ") || "unknown (not run in a browser window)");
  };
  const toText = (value) => {
    if (typeof value === "string") return value;
    // Not `instanceof Error`: an error thrown by another realm (a panel's content process, a frame script) fails that
    // test and used to be recorded as "{}" — which is exactly the line that must survive.
    if (value && typeof value === "object" && typeof value.message === "string" &&
        (typeof value.name === "string" || typeof value.stack === "string"))
      return (value.name || "Error") + ": " + value.message;
    try {
      const json = JSON.stringify(value);
      return json === undefined ? String(value) : json;
    } catch (_) {
      return String(value);
    }
  };
  // "Zentral diagnostic report v1" (docs/DIAGNOSTICS.md): header, build line, `== Title ==` sections of `key: value`
  // lines, one final RESULT line. Every output line gets a key, so stripping the key gives the original text back.
  const formatReport = (entries, result) => ["Zentral diagnostic report v1", identityLine(), "", "== Run ==",
    "copied: " + new Date().toISOString(), "lines: " + entries.length, "", "== Output ==", ...entries, "", "RESULT: " + result].join("\n");
  const keyed = (key, text) => String(text).split("\n").map((line) => key + ": " + line);
  const verdict = (text, fallback) => {
    const found = String(text).match(/^RESULT\b[:\s-]*.*$/gm);
    return found ? found[found.length - 1].replace(/^RESULT\b[:\s-]*/, "") : fallback;
  };
  let failed = false;
  const recordedReport = () => {
    const entries = [];
    const count = { error: 0, warn: 0 };
    for (const line of lines) {
      const level = /^\[(warn|error|info)\] /.exec(line);
      if (level && level[1] !== "info") count[level[1]] += 1;
      entries.push(...keyed(level ? level[1] : "log", level ? line.slice(level[0].length) : line));
    }
    return formatReport(entries, failed ? "stopped by an uncaught error" :
      verdict(lines.join("\n"), "finished, " + count.error + " error line(s), " + count.warn + " warning line(s)"));
  };
  let quiet = null;
  let copied = false;
  let dirty = false;
  const copy = (exact) => {
    // A header, because the owner pastes this into a chat next to other reports: it says which run and how big it is.
    // `exact` is for the tools whose copy is consumed by their own tests (a JSON report, a one-line RESULT): those get
    // the recording when it carries nothing but their own output, and the clipboard text they wrote themselves
    // otherwise — so an improvement for a person never changes what a test reads.
    const recorded = lines.join("\n");
    const text = exact === true ? recorded : recordedReport();
    if (!recorded.trim()) return false;
    try {
      Cc["@mozilla.org/widget/clipboardhelper;1"].getService(Ci.nsIClipboardHelper).copyString(text);
      return true;
    } catch (_) {}
    try {
      if (typeof navigator !== "undefined" && navigator?.clipboard?.writeText) {
        navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) {}
    return false;
  };
  const restore = () => {
    for (const name of Object.keys(original)) console[name] = original[name];
  };
  const finish = () => {
    if (quiet === null) return false; // already finished and restored
    clearTimeout(quiet);
    quiet = null;
    copied = true;
    const ok = copy();
    restore();
    original.log.call(console,
      ok
        ? "[clipboard] " + lines.length + " console line(s) copied — paste them in the chat."
        : "[clipboard] could not copy; the report is printed above.");
    return ok;
  };
  // One copy per quiet period, not per line: a MutationObserver dump of 300 lines must not write the clipboard 300
  // times. The timer is armed by a *new line*, never by itself — an always-armed timer keeps a node replay of this
  // file alive forever, which is how the first version of this block made every harness time out at 600 s.
  // `hold()` is for a tool that prints setup lines and then waits for a person: nothing is copied while held (the window
  // would fill the clipboard with instructions), and `release()` arms the copy for the next quiet period. It is opt-in,
  // so every existing tool keeps the old behaviour exactly.
  let held = false;
  const arm = () => {
    dirty = true;
    if (opts.quiet === false) return; // a tool that finishes by hand (read-only, no timer of its own)
    // A host without timers (a replay in a sandbox, an older console) must not turn the prelude into the crash it is
    // supposed to report: without a timer there is simply no automatic copy, and `finish()` still works.
    if (typeof setTimeout !== "function") return;
    if (quiet !== null && typeof clearTimeout === "function") clearTimeout(quiet);
    quiet = setTimeout(function () {
      quiet = null;
      if (held) return;
      if (!dirty || !lines.length) return;
      // NOTE: `dirty` stays true. The next console line re-arms another copy anyway, so leaving it set costs nothing and
      // removes a silent failure: this used to clear it, and a tool that prints, waits for the owner, and prints again
      // (the fullscreen probe runs three phases minutes apart) copied its INSTALL lines 1.2 s in and could never copy
      // again — `[zentral console report] 4 line(s)` and no report. One copy per quiet period is still what happens; a
      // quiet period is only ever ended by a new line.
      // `exact: true` is for the tools whose clipboard text their own test parses as JSON: the recording *is* their
      // report (they print exactly one thing), so the header is left off and the bytes stay what the test expects.
      // `passive` is for a tool that already copies its own formatted report and appends `__pasteLog.lines` to it: the
      // prelude records, and never overwrites that copy with the recording.
      const ok = opts.passive === true ? false : copy(opts.exact === true);
      if (ok) {
        copied = true;
        if (opts.onCopied) { try { opts.onCopied(lines.join("\n")); } catch (_) {} }
        // Say it, or the owner has no way to know whether the clipboard is current. Not recorded, because it is a
        // statement about the copy, not part of the report. Still installed: the next line arms another copy, so the
        // last copy of a run is the complete one.
        original.log.call(console, "[clipboard] " + lines.length + " console line(s) copied — paste them in the chat.");
      }
    }, opts.quietMs || 1200);
  };
  for (const name of Object.keys(original)) {
    console[name] = function (...args) {
      // Cap the recording at the NEWEST 600 lines: a person reads this, and the report is the last thing a probe
      // prints — dropping the tail would drop the answer and keep the setup noise.
      lines.push((name === "log" ? "" : "[" + name + "] ") + args.map(toText).join(" "));
      if (lines.length > 600) lines.splice(0, lines.length - 600);
      arm();
      return original[name].apply(console, args);
    };
  }
  // A thrown error is the case that used to lose everything: copy first, then let it propagate as usual.
  try {
    if (typeof addEventListener === "function") {
      addEventListener("error", () => { failed = true; finish(); });
      addEventListener("unhandledrejection", () => { failed = true; finish(); });
    }
  } catch (_) {}
  arm();
  return { finish, copy, restore, lines, get copied() { return copied; },
    // For a tool that copies its own report: the same format, its text under `out:`.
    format(report) { return formatReport(keyed("out", report), verdict(report, "see the output above")); },
    // Copy the recording RIGHT NOW. For a tool that prints setup lines, waits for a person, then prints a report: the
    // automatic copy cannot know which moment is the report, but the tool does. Deterministic, no timers involved.
    copyNow() {
      if (!lines.length) return false;
      const ok = copy(opts.exact === true);
      if (ok) copied = true;
      original.log.call(console, ok
        ? "[clipboard] " + lines.length + " console line(s) copied — paste them in the chat."
        : "[clipboard] could not copy; the report is printed above.");
      return ok;
    },
    hold(reason) { held = true; return true; },
    // Releasing re-arms a copy: the next quiet period after this point copies.
    release() { held = false; arm(); return true; },
    get held() { return held; } };
};
/* zentral-clipboard-prelude:end */
var __pasteLog = __zentralAutoClipboard({ passive: true, quiet: false });
(async () => {
  const MODE = "quick";
  const SEED = 0x51eeda7;
  const HARD_STOP_MS = 15 * 60 * 1000;
  const ABORT_CHECK_MS = 250;
  const CLEANUP_LIMIT_MS = 2000;
  const PROCESS_SAMPLE_MS = 1000;
  const INTERACTION_COUNTDOWN_MS = 1000;
  const INTERACTION_WINDOW_MS = 25000;
  const INTERACTION_POLL_MS = 500;
  // Threshold units are explicit; raw window-wide timer counts cannot be used
  // until a scenario has established queue ownership.
  const THRESHOLDS = Object.freeze({
    'idle-cpu-percent': { limit: 0.5, severity: 5 },
    'idle-attribute-mutations': { limit: 0, severity: 5 },
    'playing-intervals': { limit: 1, severity: 5, queueTimers: true },
    'idle-intervals': { limit: 0, severity: 5, queueTimers: true },
    'closed-queue-timers': { limit: 0, severity: 5, queueTimers: true },
    'rss-growth-mb-per-cycle': { limit: 2, severity: 5 },
    'advance-seconds': { limit: 8, severity: 5 },
    'hidden-advance-seconds': { limit: 12, severity: 5 },
    'first-media-seconds': { limit: 15, severity: 5 },
    'manual-clicks': { limit: 0, severity: 9 },
    'zentral-script-errors': { limit: 0, severity: 9 },
    'leftover-browser-count': { limit: 0, severity: 9 },
    'leftover-lease-count': { limit: 0, severity: 9 },
  });
  if (window.__zentralStressRunning) { __pasteLog.restore(); return '[stress] already running'; }
  const pasteLog = __pasteLog;
  window.__zentralStressRunning = true;
  window.__zentralStressAbort = false;
  const started = Date.now(), cleanup = [], rows = [], measurements = [], interactions = [], consoleProblems = [], verdictProblems = [], completedScenarios = new Set();
  let randomState = SEED >>> 0;
  // Callers supply fixed scenario labels and reason codes, never provider data.
  const code = value => typeof value === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/i.test(value) ? value : 'unknown';
  const metadata = () => {
    const safe = fn => { try { return fn(); } catch (_) { return null; } };
    const browser = safe(() => Services.wm.getMostRecentWindow('navigator:browser'));
    const runtime = browser?.ZentralRuntime || browser?.__zentralStandaloneRuntime;
    const version = value => typeof value === 'string' && /^[a-z0-9._-]{1,100}$/i.test(value) ? value : 'unknown';
    const windows = safe(() => {
      const e = Services.wm.getEnumerator('navigator:browser'); let n = 0;
      while (e.hasMoreElements()) { e.getNext(); n++; }
      return n;
    });
    return { zentral: version(runtime?.version), build: version(safe(() => browser?.ZentralVideoPreview?.diagnostics?.()?.build)),
      zen: version(safe(() => Services.appinfo.version)), os: version(safe(() => Services.appinfo.OS)),
      windows: Number.isInteger(windows) ? windows : 'unknown' };
  };
  const makeReport = () => {
    const info = metadata();
    const counts = { pass: 0, fail: 0, skip: 0 };
    for (const row of rows) counts[row.state.toLowerCase()]++;
    const problems = [...rows.filter(r => r.state === 'FAIL'), ...consoleProblems, ...verdictProblems].sort((a, b) => b.severity - a.severity);
    const summary = 'STRESS RESULT: ' + counts.pass + ' pass, ' + counts.fail + ' fail, ' + counts.skip + ' skip, ' + problems.length + ' problems';
    const json = 'ZSTRESS_JSON ' + JSON.stringify({ ...counts, problems: problems.length, mode: MODE, seed: SEED, durationMs: Date.now() - started });
    const header = [
      (stopReason && stopReason !== 'finished' ? 'INCOMPLETE ' : '') + 'ZENTRAL VIDEO STRESS',
      'Zentral: ' + info.zentral + ' | video BUILD: ' + info.build + ' | Zen: ' + info.zen + ' | OS: ' + info.os,
      'windows: ' + info.windows + ' | date: ' + new Date(started).toISOString() + ' | mode: ' + MODE + ' | duration ms: ' + (Date.now() - started),
      'seed: ' + SEED,
      'THRESHOLDS', ...Object.entries(THRESHOLDS).map(([name, rule]) => name + ' ' + rule.limit),
    ];
    const formatProblem = r => {
      const level = r.severity >= 7 ? 'high' : r.severity >= 4 ? 'medium' : 'low';
      const detail = Number.isFinite(r.value) && Number.isFinite(r.limit) ? r.value + ' vs ' + r.limit : r.reason;
      return 'PROBLEM [' + level + '] ' + r.name + ': ' + detail + ' scenario ' + (r.scenario || r.name);
    };
    const sections = [
      ['TOP PROBLEMS', problems.slice(0, 5).map(formatProblem)],
      ['SCENARIOS', rows.map(r => r.state + ' ' + r.name + ' ' + r.ms + 'ms ' + r.reason)],
      ['PROBLEMS', problems.map(formatProblem)],
      ['MEASUREMENTS', measurements],
      ['UNRUN SCENARIOS', scenarios.map((scenario, i) => completedScenarios.has(i) ? null : code(scenario.name)).filter(Boolean)],
      ['INTERACTIONS', interactions],
    ];
    // Reserve space for every heading, the marker and the two final lines.
    // Validated ASCII makes character and UTF-8 byte counts identical.
    const max = 120 * 1024, tail = summary + '\n' + json;
    const reserved = header.join('\n').length + tail.length + sections.reduce((n, section) => n + section[0].length, 0) + 64;
    let budget = max - reserved, truncated = false, result = header.join('\n') + '\n';
    for (const [heading, entries] of sections) {
      result += heading + '\n';
      // Equal per-section quotas ensure large problem tables cannot starve other tables.
      let quota = Math.floor((max - reserved) / sections.length);
      for (const line of entries) {
        if (line.length + 1 > budget || line.length + 1 > quota) { truncated = true; break; }
        result += line + '\n'; budget -= line.length + 1; quota -= line.length + 1;
      }
    }
    if (truncated) result += '[truncated]\n';
    return result + tail;
  };
  let stopReason = null, watchTimer = null, resolveStop;
  const stopped = new Promise(resolve => { resolveStop = resolve; });
  const stop = reason => {
    if (stopReason) return;
    stopReason = reason;
    resolveStop(reason);
  };
  const check = () => {
    if (window.__zentralStressAbort) stop('aborted');
    else if (Date.now() - started >= HARD_STOP_MS) stop('hard stop');
    if (!stopReason) watchTimer = setTimeout(check, ABORT_CHECK_MS);
  };
  let selectedPlayingTab = null;
  const api = {
    activeTab: () => selectedPlayingTab,
    active: () => !stopReason,
    random() {
      if (stopReason) throw new Error('stress run stopped');
      randomState ^= randomState << 13; randomState ^= randomState >>> 17; randomState ^= randomState << 5;
      randomState >>>= 0;
      return randomState / 4294967296;
    },
    verdict(scenario, metric, value, options = {}) {
      if (stopReason || !Object.prototype.hasOwnProperty.call(THRESHOLDS, metric) || !Number.isFinite(value) || value < 0) return 'skip';
      const rule = THRESHOLDS[metric];
      if (rule.queueTimers && options.queueTimersVerified !== true) return 'skip';
      if (value <= rule.limit) return 'pass';
      verdictProblems.push({ name: metric, scenario: code(scenario), value, limit: rule.limit, severity: rule.severity });
      return 'problem';
    },
    measurement(name, value) { if (stopReason) throw new Error('stress run stopped'); if (Number.isFinite(value)) measurements.push(code(name) + ' ' + value); },
    interaction(reason) { if (stopReason) throw new Error('stress run stopped'); interactions.push(code(reason)); },
    cleanup(fn) {
      if (stopReason) throw new Error('stress run stopped');
      if (typeof fn !== 'function') throw new TypeError('cleanup must be a function');
      cleanup.push(fn);
    },
    async wait(ms) {
      if (stopReason) throw new Error(stopReason);
      let timer;
      try {
        const result = await Promise.race([
          new Promise(resolve => { timer = setTimeout(() => resolve('waited'), Math.max(0, ms)); }),
          stopped,
        ]);
        if (result !== 'waited') throw new Error(result);
      } finally { if (timer != null) clearTimeout(timer); }
    },
  };
  // All user interaction happens before sampling or scenarios. Detection reads
  // the selected tab and the Video module's existing scan; it never logs a
  // title, address or tab object, and never navigates or closes the tab.
  const interactionPreamble = async () => {
    console.log('[stress] STEP 1 of 2: click a normal tab playing a video and leave it focused.');
    let browser;
    try { browser = Services.wm.getMostRecentWindow('navigator:browser'); } catch (_) {}
    if (browser?.gBrowser) {
      try {
        for (let n = 3; n > 0; n--) {
          console.log('[stress] STEP 1 of 2 in ' + n + '...');
          await api.wait(INTERACTION_COUNTDOWN_MS);
        }
        console.log('[stress] NOW: choose the playing tab. You have 25 seconds.');
        const deadline = Date.now() + INTERACTION_WINDOW_MS;
        while (!stopReason && Date.now() < deadline) {
          const tab = browser.gBrowser.selectedTab;
          let playing = false;
          try { playing = !!tab?.hasAttribute('soundplaying'); } catch (_) {}
          if (!playing && tab) {
            try { playing = !!browser.ZentralVideoPreview?.scannedItems?.().some(item => item.tab === tab && item.paused === false); }
            catch (_) {}
          }
          if (playing) { selectedPlayingTab = tab; break; }
          await api.wait(Math.min(INTERACTION_POLL_MS, Math.max(0, deadline - Date.now())));
        }
      } catch (error) { if (!stopReason) throw error; }
    }
    if (stopReason) return;
    api.interaction(selectedPlayingTab ? 'active-playing-tab-detected' : 'no-active-playing-tab');
    console.log(selectedPlayingTab ? '[stress] active playing tab detected' : '[stress] no active playing tab; dependent scenarios will skip');
    console.log('[stress] STEP 2 of 2: do not touch mouse or keyboard until DONE, you can use Zen again.');
    console.log('[stress] HANDS OFF');
  };
  // This deliberately measures the whole selected browser window, including
  // non-Zentral timers, and cannot see handles created before installation.
  // It does not turn these incomplete counts into leak verdicts.
  const installAccounting = () => {
    let browser;
    try { browser = Services.wm.getMostRecentWindow('navigator:browser'); } catch (_) {}
    const document = browser?.document;
    if (!browser || !document) { measurements.push('accounting-window-unavailable'); return { sample() {} }; }
    measurements.push('window-timer-coverage-since-install', 'window-timers-include-other-features');
    const pending = new Map(), counters = { created: 0, cleared: 0 };
    let timersObserved = false;
    const totals = { video: { attribute: 0, text: 0, childList: 0 }, queue: { attribute: 0, text: 0, childList: 0 } };
    const observers = new Map(), observed = { video: false, queue: false }, began = Date.now();
    api.cleanup(() => {
      if (timersObserved) measurements.push('window-timers-created ' + counters.created, 'window-timers-cleared ' + counters.cleared,
        'window-timeouts-pending ' + [...pending.values()].filter(x => x === 'timeout').length,
        'window-intervals-pending ' + [...pending.values()].filter(x => x === 'interval').length);
      const elapsed = Date.now() - began;
      for (const [name, count] of Object.entries(totals)) {
        if (!observed[name]) { measurements.push(name + '-mutations-unavailable'); continue; }
        measurements.push(name + '-mutation-coverage-observed');
        measurements.push(name + '-attribute-mutations ' + count.attribute, name + '-text-mutations ' + count.text,
          name + '-child-list-mutations ' + count.childList);
        if (elapsed > 0) measurements.push(name + '-attribute-mutations-per-minute ' + Math.round(count.attribute * 60000 / elapsed),
          name + '-text-mutations-per-minute ' + Math.round(count.text * 60000 / elapsed),
          name + '-child-list-mutations-per-minute ' + Math.round(count.childList * 60000 / elapsed));
      }
    });
    try {
      const original = { setTimeout: browser.setTimeout, clearTimeout: browser.clearTimeout,
        setInterval: browser.setInterval, clearInterval: browser.clearInterval };
      if (Object.values(original).some(fn => typeof fn !== 'function')) throw new Error('missing timers');
      const wrappers = {};
      for (const [setter, kind] of [['setTimeout', 'timeout'], ['setInterval', 'interval']]) {
        wrappers[setter] = function (callback, ...args) {
          if (typeof callback !== 'function') {
            measurements.push('window-nonfunction-timer-untracked');
            return Reflect.apply(original[setter], this, [callback, ...args]);
          }
          let id;
          const wrapped = kind === 'timeout' ? function (...values) {
            pending.delete(id); return Reflect.apply(callback, this, values);
          } : callback;
          id = Reflect.apply(original[setter], this, [wrapped, ...args]);
          pending.set(id, kind); counters.created++; return id;
        };
      }
      for (const clearer of ['clearTimeout', 'clearInterval']) wrappers[clearer] = function (id) {
        const result = Reflect.apply(original[clearer], this, [id]);
        if (pending.delete(id)) counters.cleared++;
        return result;
      };
      // Register restoration before assigning any wrapper, including if a
      // host rejects one assignment halfway through installation.
      api.cleanup(() => {
        for (const name of Object.keys(wrappers)) {
          if (browser[name] === wrappers[name]) browser[name] = original[name];
          else if (browser[name] !== original[name]) measurements.push('window-timer-restore-conflict');
        }
      });
      for (const name of Object.keys(wrappers)) {
        browser[name] = wrappers[name];
        if (browser[name] !== wrappers[name]) throw new Error('timer wrapper rejected');
      }
      timersObserved = true;
    } catch (_) { measurements.push('window-timer-accounting-unavailable'); }
    const countRecords = (name, records) => {
      for (const record of records) {
        // A structural replacement can carry an entire text subtree: count the
        // record separately without reading content or claiming its text changed.
        if (record.type === 'childList') totals[name].childList++;
        if (record.type === 'attributes') totals[name].attribute++;
        else if (record.type === 'characterData' || (record.type === 'childList' &&
          [...(record.addedNodes || []), ...(record.removedNodes || [])].some(node => node.nodeType === 3))) totals[name].text++;
      }
    };
    const detach = name => {
      const observer = observers.get(name)?.observer;
      if (!observer) return;
      try { countRecords(name, observer.takeRecords()); } catch (_) {}
      observer.disconnect(); observers.delete(name);
    };
    api.cleanup(() => { for (const name of [...observers.keys()]) detach(name); });
    const refresh = () => {
      if (stopReason) return;
      for (const [name, id] of [['video', 'zentral-video-preview'], ['queue', 'zentral-video-watch-queue']]) {
        const card = document.getElementById(id);
        if (observers.get(name)?.card === card) continue;
        detach(name);
        if (!card) continue;
        try {
          const observer = new browser.MutationObserver(records => countRecords(name, records));
          observer.observe(card, { subtree: true, attributes: true, characterData: true, childList: true });
          observers.set(name, { card, observer }); observed[name] = true;
        } catch (_) { measurements.push(name + '-mutation-observer-unavailable'); }
      }
    };
    api.refreshAccounting = refresh;
    const sample = phase => {
      refresh();
      try {
        const count = node => {
          if (!node) return 0;
          const walker = document.createTreeWalker(node, 0xffffffff); let n = 1;
          while (walker.nextNode()) n++;
          return n;
        };
        const prefix = 'dom-' + code(phase).slice(0, 40) + '-';
        measurements.push(prefix + 'window-nodes ' + count(document.documentElement),
          prefix + 'video-nodes ' + count(document.getElementById('zentral-video-preview')),
          prefix + 'queue-nodes ' + count(document.getElementById('zentral-video-watch-queue')),
          prefix + 'queue-browsers ' + document.querySelectorAll('.zvp-queue-browser').length);
      } catch (_) { measurements.push('dom-node-count-unavailable'); }
    };
    return { sample };
  };
  // Partial coverage: console script errors are attributable only when the
  // full runtime exposes its root URI. Window rejection events do not cover
  // content processes or windows opened later. Never report event contents.
  const installConsoleSensor = () => {
    let scriptErrors = 0, videoWarnings = 0, apiWarnings = 0, rejections = 0;
    let apiObserved = false, scriptObserved = false, rejectionObservers = 0;
    const windows = [], roots = new Set();
    try {
      const enumerator = Services.wm.getEnumerator('navigator:browser');
      while (enumerator.hasMoreElements()) {
        const browser = enumerator.getNext(); windows.push(browser);
        const root = browser?.ZentralRuntime?.rootURI;
        if (typeof root === 'string' && root.endsWith('/')) roots.add(root);
      }
    } catch (_) { measurements.push('console-window-enumeration-unavailable'); }
    if (!roots.size) measurements.push('console-zentral-root-unavailable');
    measurements.push('console-rejection-coverage-window-only', 'console-script-coverage-full-root-only');
    // Registered first so it runs last, after the listeners are detached.
    api.cleanup(() => {
      if (scriptObserved) {
        if (roots.size) measurements.push('zentral-script-errors ' + scriptErrors);
        measurements.push('zentral-video-warnings ' + videoWarnings);
      }
      if (rejectionObservers) measurements.push('window-unhandled-rejections ' + rejections);
      else measurements.push('console-rejection-observers-unavailable');
      if (apiObserved) measurements.push('zentral-video-console-api-warnings ' + apiWarnings);
    });
    const inTree = source => typeof source === 'string' && [...roots].some(root => {
      if (!source.startsWith(root)) return false;
      const relative = source.slice(root.length);
      return /^(?:loader|zentral|extension|additional)\/[a-z0-9_./-]+\.(?:js|mjs)$/i.test(relative) &&
        !relative.split('/').includes('..');
    });
    // Console API events may not be nsIScriptError. Count them separately to
    // avoid assuming these two services deliver disjoint events. Inspect only
    // the first primitive string; never serialize arguments or report content.
    try {
      const storage = Cc['@mozilla.org/consoleAPI-storage;1'].getService(Ci.nsIConsoleAPIStorage);
      const principal = Services.scriptSecurityManager.getSystemPrincipal();
      if (typeof storage.addLogEventListener !== 'function' || typeof storage.removeLogEventListener !== 'function')
        throw new Error('console API listener unavailable');
      const onLog = event => {
        try {
          const first = event?.arguments?.[0];
          if (event?.level === 'warn' && typeof first === 'string' && first.startsWith('[Zentral video]')) apiWarnings++;
        } catch (_) { /* An inaccessible event cannot be attributed safely. */ }
      };
      storage.addLogEventListener(onLog, principal);
      apiObserved = true;
      api.cleanup(() => storage.removeLogEventListener(onLog));
      measurements.push('console-api-coverage-current-process-only');
    } catch (_) { measurements.push('console-api-listener-unavailable'); }
    const rejection = () => { rejections++; };
    for (const browser of windows) {
      try {
        browser.addEventListener('unhandledrejection', rejection);
        rejectionObservers++;
        api.cleanup(() => browser.removeEventListener('unhandledrejection', rejection));
      } catch (_) { measurements.push('console-window-rejection-listener-unavailable'); }
    }
    try {
      const script = Ci.nsIScriptError;
      if (!script || !Number.isInteger(script.warningFlag) || !Number.isInteger(script.infoFlag)) throw new Error('missing flags');
      const listener = { observe(message) {
        try {
          const entry = message.QueryInterface(script);
          if (!Number.isInteger(entry.flags)) return;
          const warning = !!(entry.flags & script.warningFlag), info = !!(entry.flags & script.infoFlag);
          if (warning && typeof entry.message === 'string' && entry.message.includes('[Zentral video]')) videoWarnings++;
          if (!warning && !info && inTree(entry.sourceName)) {
            scriptErrors++;
            consoleProblems.push({ name: 'zentral-script-error', scenario: 'console', value: 1, limit: 0, severity: 9 });
          }
        } catch (_) { /* Other console messages are not nsIScriptError. */ }
      } };
      Services.console.registerListener(listener);
      scriptObserved = true;
      api.cleanup(() => Services.console.unregisterListener(listener));
    } catch (_) { measurements.push('console-script-listener-unavailable'); }
  };
  // Four snapshots provide three intervals for median CPU%, and three RSS
  // samples. PIDs are used only to validate deltas; they never enter the report.
  const sampleProcesses = async (phase, stillRunning = () => true) => {
    if (typeof ChromeUtils === 'undefined' || typeof ChromeUtils.requestProcInfo !== 'function') {
      measurements.push('process-sensor-unavailable'); return;
    }
    const snapshots = [];
    const collect = async () => {
      if (phase === 'after') {
        try {
          if (typeof Cu !== 'undefined' && typeof Cu.forceGC === 'function') Cu.forceGC();
          else {
            const browser = Services.wm.getMostRecentWindow('navigator:browser');
            if (typeof browser?.windowUtils?.garbageCollect !== 'function') throw new Error('missing');
            browser.windowUtils.garbageCollect();
          }
        } catch (_) { measurements.push('process-gc-unavailable'); }
      }
      const root = await ChromeUtils.requestProcInfo();
      const at = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
      const groups = new Map();
      const add = (name, node) => {
        if (!groups.has(name)) groups.set(name, new Map());
        if (node.pid == null) throw new Error('missing process identity');
        const counter = value => value == null || !Number.isFinite(Number(value)) || Number(value) < 0 ? NaN : Number(value);
        groups.get(name).set(node.pid, { cpu: counter(node.cpuTime), rss: counter(node.memory) });
      };
      const visit = node => {
        const type = typeof node.type === 'string' && /^[a-z0-9-]{1,32}$/i.test(node.type) ? node.type.toLowerCase() : 'unknown';
        add('total', node); add(type === 'total' ? 'unknown' : type, node);
        for (const child of node.children || []) visit(child);
      };
      visit(root); return { at, groups };
    };
    try {
      for (let i = 0; i < 4; i++) {
        if (stopReason) return;
        if (!stillRunning()) { measurements.push(code(phase.slice(0, 60) + '-process-sample-incomplete')); return; }
        if (i) await api.wait(PROCESS_SAMPLE_MS);
        if (stopReason) return;
        if (!stillRunning()) { measurements.push(code(phase.slice(0, 60) + '-process-sample-incomplete')); return; }
        const snapshot = await Promise.race([collect(), stopped.then(() => null)]);
        if (!snapshot || stopReason) return;
        if (!stillRunning()) { measurements.push(code(phase.slice(0, 60) + '-process-sample-incomplete')); return; }
        snapshots.push(snapshot);
      }
      const median = values => { const a = values.filter(Number.isFinite).sort((a,b) => a-b); return a.length === 3 ? a[1] : null; };
      const names = new Set(snapshots.flatMap(x => [...x.groups.keys()]));
      for (const name of names) {
        const groups = snapshots.map(x => x.groups.get(name));
        if (groups.some(x => !x)) continue;
        const sum = (group, key) => [...group.values()].reduce((n, p) => n + p[key], 0);
        const rss = median(groups.slice(1).map(g => sum(g, 'rss')));
        const cpuTime = median(groups.slice(1).map(g => sum(g, 'cpu')));
        const count = median(groups.slice(1).map(g => g.size));
        const cpu = median(groups.slice(1).map((g, i) => {
          const prev = groups[i], dt = snapshots[i+1].at - snapshots[i].at;
          if (!(dt > 0) || prev.size !== g.size) return NaN;
          let delta = 0;
          for (const [pid, item] of g) {
            const prior = prev.get(pid), d = item.cpu - prior?.cpu;
            if (!prior || !Number.isFinite(d) || d < 0) return NaN;
            delta += d;
          }
          return delta / dt / 10000;
        }));
        const prefix = phase + '-' + name + '-';
        if (rss != null) api.measurement(prefix + 'rss-bytes', rss);
        if (cpuTime != null) api.measurement(prefix + 'cpu-time-ns', cpuTime);
        if (count != null) api.measurement(prefix + 'process-count', count);
        if (cpu != null) api.measurement(prefix + 'cpu-percent', cpu);
      }
    } catch (_) { if (!stopReason) measurements.push('process-sensor-read-failed'); }
  };
  // Pure parser fixtures only. They are never loaded or navigated, and only
  // case numbers, not the fixture URLs or titles, enter the report.
  const parserScenarios = () => {
    const fixtures = [
      ['https://www.youtube.com/embed/videoseries', null, 'bad-id'],
      ['https://www.youtube.com/embed/live_stream', null, 'bad-id'],
      ['https://www.youtube.com/watch?list=PLtest', null, 'bad-id'],
      ['https://www.youtube.com/playlist?list=PLtest', null, 'playlist-url'],
      ['https://music.youtube.com/watch?v=aaaaaaaaaaa', 'yt:aaaaaaaaaaa', null],
      ['https://www.youtube.com/shorts/bbbbbbbbbbb', 'yt:bbbbbbbbbbb', null],
      ['https://www.youtube.com/live/ccccccccccc', 'yt:ccccccccccc', null],
      ['https://www.youtube.com/clip/UgSample', null, 'clip'],
      ['https://clips.twitch.tv/SomeSlug_1', 'tw:clip:SomeSlug_1', null],
      ['https://www.twitch.tv/somestreamer/clip/SomeSlug_1', 'tw:clip:SomeSlug_1', null],
      ['https://www.twitch.tv/directory', null, 'reserved-path'],
      ['https://www.youtube.com:8443/watch?v=aaaaaaaaaaa', null, 'not-https'],
      ['https://user:pass@www.youtube.com/watch?v=aaaaaaaaaaa', null, 'not-https'],
      ['http://www.youtube.com/watch?v=aaaaaaaaaaa', null, 'not-https'],
      ['https://www.youtube.com/shorts/ąąąąąąąąąąą', null, 'bad-id'],
      ['https://example.invalid/watch?v=aaaaaaaaaaa', null, 'unsupported-host'],
    ];
    const browser = () => { try { return Services.wm.getMostRecentWindow('navigator:browser'); } catch (_) { return null; } };
    const seam = () => browser()?.__zentralVideoTestSeam;
    return [
      { name: 'parser-explain', run: async () => {
        const fn = seam()?.explainEntry;
        if (typeof fn !== 'function') return { state: 'skip', reason: 'missing-explain-entry' };
        for (let i = 0; i < fixtures.length; i++) {
          const [url, key, reason] = fixtures[i], result = fn({ url });
          if (!result || result.ok !== (key !== null) || (key === null ? result.reason !== reason : result.key !== key))
            return { state: 'fail', reason: 'case-' + (i + 1), severity: 5 };
        }
        return { state: 'pass', reason: 'table-passed' };
      } },
      { name: 'parser-key', run: async () => {
        const fn = seam()?.canonicalMediaKey;
        if (typeof fn !== 'function') return { state: 'skip', reason: 'missing-canonical-media-key' };
        for (let i = 0; i < fixtures.length; i++) {
          const [url, key] = fixtures[i];
          if (fn(url) !== key) return { state: 'fail', reason: 'case-' + (i + 1), severity: 5 };
        }
        return { state: 'pass', reason: 'table-passed' };
      } },
      { name: 'parser-entry', run: async () => {
        const fn = seam()?.watchEntry;
        if (typeof fn !== 'function') return { state: 'skip', reason: 'missing-watch-entry' };
        for (let i = 0; i < fixtures.length; i++) {
          const [url, key] = fixtures[i], title = 'ą'.repeat(170), result = fn({ url, title });
          if (key === null ? result != null : !result || result.title !== title.slice(0, 160))
            return { state: 'fail', reason: 'case-' + (i + 1), severity: 5 };
        }
        return { state: 'pass', reason: 'table-passed' };
      } },
      { name: 'notes-title-roundtrip', run: async () => {
        const core = browser()?.__zentralNotesTestSeam?.core;
        if (typeof core?.playlistNoteBody !== 'function' || typeof core?.playlistNoteEntries !== 'function')
          return { state: 'skip', reason: 'missing-notes-title-functions' };
        const entries = [
          { url: 'https://youtu.be/aaaaaaaaaaa', title: 'Foo [live] set' },
          { url: 'https://youtu.be/bbbbbbbbbbb', title: 'a\\b' },
        ];
        const result = core.playlistNoteEntries(core.playlistNoteBody(entries, { title: 'test' }));
        if (!Array.isArray(result) || result.length !== entries.length || result.some((x, i) => x.title !== entries[i].title))
          return { state: 'fail', reason: 'title-roundtrip', severity: 5 };
        return { state: 'pass', reason: 'roundtrip-passed' };
      } },
    ];
  };
  // Each later scenario must register cleanup before performing any mutation.
  let accounting = null;
  const scenarios = parserScenarios();
  try {
    console.log('[stress] ' + MODE + ' · parser checks only; live scenarios not implemented');
    check();
    await interactionPreamble();
    if (!stopReason) {
      installConsoleSensor();
      accounting = installAccounting();
      accounting.sample('baseline');
      await sampleProcesses('baseline');
    }
    for (const [index, scenario] of scenarios.entries()) {
      if (stopReason) break;
      console.log('[stress] ' + (index + 1) + '/' + scenarios.length + ' ' + code(scenario.name) + '...');
      accounting.sample('during-' + code(scenario.name).slice(0, 25));
      if (scenario.requiresActiveTab && !selectedPlayingTab) {
        rows.push({ name: code(scenario.name), state: 'SKIP', ms: 0, reason: 'no-active-playing-tab', severity: 0 });
        completedScenarios.add(index);
        console.log('[stress] SKIP ' + code(scenario.name) + ' no-active-playing-tab');
        continue;
      }
      const at = Date.now();
      try {
        let scenarioRunning = true;
        const execution = Promise.resolve().then(() => scenario.run(api)).then(
          value => ({ kind: 'result', value }), error => ({ kind: 'error', error })
        ).finally(() => { scenarioRunning = false; });
        const sampling = sampleProcesses('during-' + code(scenario.name).slice(0, 32), () => scenarioRunning);
        const outcome = await Promise.race([execution, stopped.then(reason => ({ kind: 'stopped', reason }))]);
        await sampling;
        if (outcome.kind === 'stopped') break;
        if (outcome.kind === 'error') throw outcome.error;
        const state = outcome.value?.state === 'skip' ? 'SKIP' : outcome.value?.state === 'fail' ? 'FAIL' : 'PASS';
        rows.push({ name: code(scenario.name), state, ms: Date.now() - at, reason: code(outcome.value?.reason), severity: Number.isFinite(outcome.value?.severity) ? Math.max(0, Math.min(9, outcome.value.severity)) : 0 });
        completedScenarios.add(index);
        console.log('[stress] ' + state + ' ' + code(scenario.name) + ' ' + (Date.now() - at) + 'ms');
      } catch (error) {
        // Arbitrary provider exceptions may contain URLs, titles or paths. Only
        // a scenario-owned, reviewed reason may be printed as a message.
        const kind = /^[A-Za-z]+Error$/.test(error?.name || '') ? error.name : 'Error';
        const message = typeof error?.stressReason === 'string' && /^[a-z0-9 -]{1,80}$/i.test(error.stressReason)
          ? error.stressReason : 'message withheld for privacy';
        rows.push({ name: code(scenario.name), state: 'FAIL', ms: Date.now() - at, reason: code(error?.stressReason), severity: 0 });
        completedScenarios.add(index);
        console.log('[stress] FAIL ' + code(scenario.name) + ' ' + kind + ': ' + message);
      }
    }
  } catch (_) {
    stop('runner-error');
    console.log('[stress] runner error (details withheld for privacy)');
  } finally {
    if (!stopReason) { accounting?.sample('after'); await sampleProcesses('after'); }
    stop(stopReason || 'finished');
    if (watchTimer != null) clearTimeout(watchTimer);
    const cleanupDeadline = Date.now() + CLEANUP_LIMIT_MS;
    while (cleanup.length) {
      const fn = cleanup.pop();
      let timer;
      try {
        const remaining = Math.max(0, cleanupDeadline - Date.now());
        const result = await Promise.race([
          Promise.resolve().then(fn).then(() => 'complete'),
          new Promise(resolve => { timer = setTimeout(() => resolve('timeout'), remaining); }),
        ]);
        if (result === 'timeout') console.log('[stress] cleanup timed out');
      } catch (_) { console.log('[stress] cleanup failed (details withheld for privacy)'); }
      finally { if (timer != null) clearTimeout(timer); }
    }
    window.__zentralStressRunning = false;
    console.log('[stress] done · ' + stopReason + ' · ' + rows.length + ' scenario(s)');
    const report = makeReport();
    // The prelude is passive so it cannot overwrite this exact, bounded report.
    pasteLog.restore();
    try { Cc['@mozilla.org/widget/clipboardhelper;1'].getService(Ci.nsIClipboardHelper).copyString(typeof pasteLog.format === "function" ? pasteLog.format(report) : report); }
    catch (_) { console.log('[stress] clipboard unavailable; report follows'); }
    for (let offset = 0; offset < report.length; offset += 20 * 1024) console.log(report.slice(offset, offset + 20 * 1024));
    console.log('DONE, you can use Zen again');
  }
  return '[stress] ' + stopReason;
})()
