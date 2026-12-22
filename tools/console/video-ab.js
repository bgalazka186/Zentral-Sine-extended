/* VIDEO A/B — paste once into the Browser Console in a normal Zen window. Opt-in: contacts YouTube,
 * opens one temporary blank tab and two temporary full-site tabs, and runs two managed embeds.
 * Allow ~3 min. Close any playing video/queue first. Don't change tabs or Game Mode mid-run.
 * Uses Big Buck Bunny (same ID for both sides). Ads, blocked autoplay and mismatched quality
 * invalidate the comparison. Only test-owned tabs/queue are cleaned up. No preference changes.
 * For the functional Notes round trip too, leave the installed Watch queue demo open in Read/Split.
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
// `exact: true` because this probe's clipboard text is parsed as JSON by its own test: the recording is its report,
// byte for byte, with no header added in front of it.
// `exact` keeps the clipboard text byte-for-byte what this probe writes itself (its own test parses that JSON);
// `onCopied` hands the recording back so the probe's per-phase `console.log` still reaches the copy.
// The clipboard copy this probe already made, plus the recording of everything it printed: one copy out, all phases in.
var __pasteLog = __zentralAutoClipboard({ passive: true });
(async () => {
  const w = Services.wm.getMostRecentWindow('navigator:browser'), gb = w?.gBrowser;
  const owner = w?.ZentralMediaPlayer, video = w?.ZentralVideoPreview, q = video?.watchQueue;
  if (!gb || !q || !owner || owner.current || q.state().length || [...gb.tabs].some(t => t.soundPlaying))
    return 'SKIP: use a normal window with Video enabled, no queue and no playing audio';
  if (w.__zentralVideoABRunning) return 'SKIP: a comparison is already running';
  const initial = gb.selectedTab, own = new Map(), phases = [], checks = [];
  const url = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', sleep = n => new Promise(r=>setTimeout(r,n));
  const game = () => !!w.ZentralBoost?.gameModeState?.()?.on, initialGame = game();
  let background, site, session, expected, lease, result, sequence = 0;
  const principal = Services.scriptSecurityManager.createNullPrincipal({});
  function add(uri) {
    const tab = gb.addTab(uri, { triggeringPrincipal: principal }); own.set(tab, uri); gb.selectedTab = expected = tab; return tab;
  }
  function stillOurs(tab) {
    if (!tab?.isConnected || !own.has(tab)) return false;
    const spec = tab.linkedBrowser.currentURI?.spec;
    return spec === 'about:blank' || (own.get(tab) === url && /^https:\/\/www\.youtube\.com\/watch\?/.test(spec) && new URL(spec).searchParams.get('v')==='aqz-KE-bpKQ');
  }
  function remove(tab) { if (stillOurs(tab)) gb.removeTab(tab,{animate:false}); own.delete(tab); }
  function guard() {
    if (gb.selectedTab !== expected || !stillOurs(expected) || !stillOurs(background) || game() !== initialGame ||
        (lease || null) !== owner.current || (q.state().length && q.state().session !== session))
      throw Error('Session, test tab or Game Mode changed; comparison aborted');
  }
  const number = x => x == null || !Number.isFinite(Number(x)) ? NaN : Number(x);
  async function proc() {
    const p = await ChromeUtils.requestProcInfo(), rows = [p,...p.children];
    return { t:performance.now(), mem:rows.reduce((v,r)=>v+number(r.memory),0)/1048576,
      cpu:new Map(rows.map(r=>[r.pid,number(r.cpuTime)])) };
  }
  // One read per sample, only in the test browser. No installed delayed frame script,
  // actor, page mutation or request to a personal tab. Never include page URLs/titles in the report.
  async function media(b) {
    // document.hidden alone misses a collapsed sidebar or a player behind a sheet.
    const rect=b.getBoundingClientRect(), doc=b.ownerDocument;
    const top=doc.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2);
    const exposed=rect.width>0 && rect.height>0 && (top===b || b.contains(top));
    const mm = b.messageManager; if (!mm) return null;
    const name = 'Zentral:AB:'+Date.now()+':'+(++sequence);
    return new Promise(resolve => {
      function done(value) { clearTimeout(timer); try { mm.removeMessageListener(name,receive); } catch (_) {} resolve(value); }
      const receive = m => done(m.data ? {...m.data, exposed} : null);
      const timer = setTimeout(()=>done(null),1500);
      try {
        mm.addMessageListener(name,receive);
        const code = `(() => {const d=content.document,v=d.querySelector('video.html5-main-video')||d.querySelector('video');
          const r=v?.getBoundingClientRect(), visible=r && r.width>0 && r.height>0 && r.right>0 && r.bottom>0 && r.x<content.innerWidth && r.y<content.innerHeight;
          sendAsyncMessage(${JSON.stringify(name)},v?{width:v.videoWidth,height:v.videoHeight,time:v.currentTime,paused:v.paused,
          rate:v.playbackRate,visible:!!visible,hidden:d.hidden,ad:!!v.closest('.ad-showing,.ad-interrupting'),dropped:v.getVideoPlaybackQuality?.().droppedVideoFrames}:null)})();`;
        mm.loadFrameScript('data:application/javascript,'+encodeURIComponent(code),false);
      } catch (_) { done(null); }
    });
  }
  const median = vals => { const a=vals.filter(Number.isFinite).sort((x,y)=>x-y);return a.length?(a[(a.length-1)>>1]+a[a.length>>1])/2:null; };
  async function measure(phase,b) {
    await sleep(b?6500:3500); guard();
    const before=video.diagnostics?.().performance || {};
    let prev = await proc(); const samples=[], frames=[];
    if (b) frames.push(await media(b));
    for(let i=0;i<6;i++) {
      await sleep(3000); guard(); const p=await proc(); let ns=0;
      if(prev.cpu.size===p.cpu.size) for(const [pid,x] of p.cpu) { const d=x-prev.cpu.get(pid);ns+=d>=0?d:NaN; } else ns=NaN;
      samples.push({MiB:p.mem,cpu:ns/(p.t-prev.t)/10000}); prev=p;
      if (b) frames.push(await media(b));
    }
    const first=frames[0], good=!b || frames.every((f,i)=>f && f.visible && f.exposed && !f.paused && !f.hidden && !f.ad && f.width>0 && f.height>0 && f.rate===1 &&
      f.width===first.width && f.height===first.height && (!i || f.time>frames[i-1].time));
    const after=video.diagnostics?.().performance || {};
    const previewWork=Object.fromEntries(['scans','dirtyInspections','paintWakeups','frames','captureMs','bytes','paintPasses','skippedFrames','failures']
      .filter(k=>Number.isFinite(before[k])&&Number.isFinite(after[k])).map(k=>[k,after[k]-before[k]]));
    const row={phase,previewWork, game:initialGame, quality:first?`${first.width}x${first.height}`:null, playbackVerified:!!b&&good,
      loadedTabs:[...gb.tabs].filter(t=>!t.hasAttribute('pending')&&!t.hasAttribute('discarded')).length,
      managedPlayers:owner.current?1:0, medianMiB:median(samples.map(s=>s.MiB)), cpuPercent:median(samples.map(s=>s.cpu)),
      validCpuSamples:samples.filter(s=>Number.isFinite(s.cpu)).length, droppedFrames: first ? frames.at(-1)?.dropped-first.dropped : null,
      samples, media:frames}; phases.push(row); console.log('VIDEO A/B',phase,row);
  }
  w.__zentralVideoABRunning = true;
  try {
    const parked=w.__zentralDemoPlayerRoundTrip?.();
    if(parked) { lease=parked; checks.push('Notes leave/return: PASS'); owner.release(lease); lease=null; }
    else checks.push('Notes leave/return: SKIP (open the Watch queue demo in Read/Split)');
    background=add('about:blank'); await measure('idle');
    for(const phase of ['site','embed','embed','site']) {
      guard();
      if(phase==='site') {
        site=add(url); await measure(phase,site.linkedBrowser); guard(); gb.selectedTab=expected=background; remove(site); site=null;
      } else {
        const ok=q.start([{url,title:'Big Buck Bunny · A/B'}],{autoplay:true}); session=q.state().session; lease=owner.current;
        if(!ok || !lease) throw Error('Could not start test embed');
        await measure(phase,lease.browser); guard(); q.close(); lease=null; session=null;
      }
    }
    await measure('unloaded');
    const trials=phases.filter(p=>p.phase==='site'||p.phase==='embed');
    if(trials.every(p=>p.playbackVerified && p.medianMiB!=null && p.validCpuSamples>=4 && p.quality===trials[0].quality)) {
      const diff = k => median(trials.filter(p=>p.phase==='site').map(p=>p[k]))-median(trials.filter(p=>p.phase==='embed').map(p=>p[k]));
      result={siteMinusEmbedMiB:diff('medianMiB'),siteMinusEmbedCpuPoints:diff('cpuPercent'),note:'Positive favours embed. Whole-browser process tree; not private working set or GPU utilization.'};
    } else result='INCONCLUSIVE: inspect per-phase playback, resolution and counters. Do not infer savings.';
  } catch(e) { result='INCOMPLETE: '+e.message; }
  finally {
    try {
      if(session!=null && q.state().session===session && owner.current===lease) q.close();
      else if(lease?.owner==='notes') owner.release(lease);
      if(initial.isConnected && gb.selectedTab===expected && stillOurs(expected)) gb.selectedTab=initial;
      for(const tab of [...own.keys()].reverse()) remove(tab);
    } finally { delete w.__zentralVideoABRunning; }
  }
  const report=JSON.stringify({checks,result,phases},null,2);
  // The JSON *is* the report and its own test parses it byte for byte, so it stays the clipboard text unchanged. The
  // prelude runs in `passive` mode here for the same reason: it records every printed line (nothing to lose — `phases`
  // in this JSON already holds each row) and never overwrites this copy with a recording.
  console.log(report); try { Cc['@mozilla.org/widget/clipboardhelper;1'].getService(Ci.nsIClipboardHelper).copyString(__pasteLog.format(report)); } catch (_) {}
  return result;
})();
