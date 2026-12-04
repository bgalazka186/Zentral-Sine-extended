/* WHAT IS ACTUALLY WRONG WITH THE QUEUE PLAYER — one paste, browser console (Ctrl+Shift+J).
 *
 * Answers five owner reports with numbers:
 *   A. the progress bar   — does State answer, does its clock move, does a seek land?
 *   B. the ±10 strips     — is the press even reaching the card, and does it change the clock?
 *   C. "click the embed"  — what does the actor see when nothing has been pressed yet?
 *   D. audio-only/clone   — does the preview card know the queue holds the lease?
 *   E. the toolbar        — how many rows, and what is clipped at this width?
 *
 * HOW TO RUN IT (read this first):
 *   With an EMBEDDED video: queue it, let it play, wait 5 s, then paste.
 *   With a CLONED (native) video: open the same video from a tab, let the preview draw it,
 *   then paste. Paste the same snippet twice — once per mode — and send both reports.
 *   Nothing is paused, no preference is written, no tab is opened, no URL or title printed.
 *   One press is made: the queue's +10 s strip, so B is measured, not assumed.
 */
(async () => {
  try {
    const preview = window.ZentralVideoPreview;
    const queue = document.getElementById('zentral-video-watch-queue');
    const card = document.getElementById('zentral-video-preview');
    const out = [];
    const say = (ok, text) => out.push((ok === null ? '  · ' : ok ? '  ok ' : '  !! ') + text);
    const ms = (n) => Math.round(n) + ' ms';
    // Declared before any section uses it: a `const` helper read further up its own scope is a
    // ReferenceError, not a hoisted function.
    const diagnosticActorName = () => {
      try { return window.ZentralVideoPreview?.diagnostics?.().actorName || ''; } catch (_) { return ''; }
    };

    if (!preview) { console.log('RESULT: the Video card is not loaded in this window'); return; }
    // `queue` and the embed are read from the DOM, so section S works even when the published
    // API is missing -- which is exactly the situation a broken build is in.

    // ---- A. the clock ---------------------------------------------------------------
    const state = (() => { try { return preview.watchQueue?.state?.() || null; } catch (e) { return 'threw: ' + e.message; } })();
    const lease = window.ZentralMediaPlayer?.current || null;
    console.log('lease owner: ' + (lease ? lease.owner : 'none') +
      ' · queue card: ' + (queue && !queue.hidden ? 'visible' : 'absent/hidden') +
      ' · preview card: ' + (card ? (card.hasAttribute('data-yielded-to-queue') ? 'yielded to queue' : 'has the slot') : 'absent'));
    if (typeof state === 'string') say(false, 'watchQueue.state() ' + state);
    else if (!state) say(false, 'watchQueue.state() answered nothing');
    else {
      say(!!state.playing, 'state(): playing=' + state.playing + ' paused=' + state.paused +
        ' time=' + Number(state.time).toFixed(1) + ' duration=' + Number(state.duration).toFixed(1) +
        ' audioOnly=' + state.audioOnly + ' diverged=' + state.diverged);
      say(Number(state.duration) > 0, Number(state.duration) > 0
        ? 'the bar has a duration to draw'
        : 'duration is 0: the actor is not reading the embed\'s video at all');
    }
    // The embed's zoom: YouTube's own chrome is drawn at this scale, so a value still at 1
    // means the provider's buttons are full-size inside a 320 px stage (too big to click).
    if (queue) {
      const embed = queue.querySelector('browser');
      let zoom = null;
      try { zoom = embed?.browsingContext?.fullZoom ?? null; } catch (_) {}
      say(zoom !== null && zoom < 0.95,
        'Z: embed zoom ' + (zoom === null ? 'unreadable' : Math.round(zoom * 100) + '%') +
        ' (YouTube\'s own buttons are drawn at this size)');
    }

    // ---- C. what the actor sees for the embed --------------------------------------
    const ping = async () => {
      const browser = lease?.browser || queue?.querySelector('browser');
      const global = browser?.browsingContext?.currentWindowGlobal;
      if (!global) return { where: 'no remote document (no <browser> or closed)', reply: null };
      const actor = global.getActor && (() => {
        // `diagnostics()` publishes the helper id only while the live bridge is on, so the
        // actor name is read from the card when it is there and from the actor list otherwise.
        let id = '';
        try { id = preview.diagnostics?.()?.helperId || ''; } catch (_) {}
        const names = id ? ['ZentralVideoBridgeV12Resolved_' + id] : [];
        const anyActor = (names.find((name) => { try { return !!global.getActor(name); } catch (_) { return false; } })) || '';
        try { return anyActor ? global.getActor(anyActor) : null; } catch (_) { return null; }
      })();
      if (!actor) return { where: 'the <browser> has no Zentral actor for that id', reply: null };
      try { return { where: 'actor answered', reply: await actor.sendQuery('State') }; }
      catch (e) { return { where: 'actor threw: ' + e.message, reply: null }; }
    };

    // ---- B + A: does the clock move on its own, and does a press move it? ---------
    const sample = async (label) => {
      const reply = await ping();
      if (!reply.reply) { say(false, label + ': ' + reply.where); return null; }
      const r = reply.reply;
      say(true, label + ': id=' + r.id + ' t=' + Number(r.currentTime).toFixed(1) +
        ' dur=' + Number(r.duration).toFixed(1) + ' paused=' + r.paused + ' muted=' + r.muted +
        ' ended=' + r.ended + ' readyState=' + r.readyState);
      return r;
    };
    const pressForward = () => {
      const strip = queue?.querySelector('.zvp-queue-edge-forward');
      if (!strip) return 'no .zvp-queue-edge-forward in the queue card';
      if (strip.hidden) return 'the +10 s strip is hidden (the card thinks the picture is not its own)';
      const box = strip.getBoundingClientRect();
      const covered = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      strip.click();
      return 'pressed; what sits at its centre: ' + (covered ? (covered.className || covered.localName) : 'nothing') +
        (covered !== strip && !strip.contains(covered) ? '  <-- the press may be going elsewhere' : '');
    };

    (async () => {
      const wait = (n) => new Promise((done) => setTimeout(done, n));
      const before = await sample('now');
      await wait(2200);
      const later = await sample('after 2.2 s');
      if (before && later) {
        const moved = Number(later.currentTime) - Number(before.currentTime);
        say(moved > 1, 'the clock moved ' + moved.toFixed(1) + ' s on its own in 2.2 s' +
          (moved > 1 ? '' : ' — the bar cannot move if the clock does not'));
      }

      const press = pressForward();
      say(/^pressed/.test(press), 'B: ' + press);
      await wait(1400);
      const after = await sample('after +10 s');
      if (after && before) {
        const delta = Number(after.currentTime) - Number(later ? later.currentTime : before.currentTime);
        say(delta > 6, 'A/B: the press moved the clock by ' + delta.toFixed(1) + ' s' +
          (delta > 6 ? '' : ' — the press never reached the video (that is B, and the bar follows)'));
      }

      // ---- S. the exact reply the notice comes from -------------------------------
      // "Odtwarzacz nie odpowiada" (the player is not answering) is printed for one reason
      // only: the queue's `State` came back as `null`, which the actor returns when its
      // document has no <video> element at all. So either no reply arrives, or there is
      // nothing to answer about. This tells the two apart, and it names the count.
      if (queue) {
        const embed = queue.querySelector('browser');
        let reply = 'no browser';
        let videos = 'n/a';
        const context = embed?.browsingContext;
        const global = context?.currentWindowGlobal;
        if (global && !global.isClosed) {
          const actor = global.getActor(diagnosticActorName());
          if (!actor) reply = 'no actor on this document (registration never ran for it)';
          else {
            try {
              const state = await actor.sendQuery('State', { experimentalEnabled: true });
              reply = state === null || state === undefined
                ? 'null (the actor sees no <video> in the embed document)'
                : 'object: id=' + state.id + ' duration=' + Math.round(state.duration) +
                  ' time=' + Math.round(state.currentTime) + ' paused=' + state.paused;
            } catch (error) { reply = 'threw: ' + String(error).slice(0, 120); }
          }
        } else if (embed) reply = 'the browser has no live document';
        try { videos = String(embed?.contentDocument?.querySelectorAll('video').length ?? 'cross-process'); }
        catch (_) { videos = 'cross-process'; }
        say(reply.startsWith('object') || /no <video>/.test(reply),
          'S: State answered "' + reply + '"; <video> in that document: ' + videos);
      }

      // ---- D. the two cards ------------------------------------------------------
      if (card) {
        const yielded = card.hasAttribute('data-yielded-to-queue');
        const stage = card.querySelector('.zentral-video-preview-picture');
        const stageBox = stage?.getBoundingClientRect();
        say(yielded || !lease || lease.owner !== 'queue',
          'D: preview card ' + (yielded ? 'yielded to the queue' : 'still has the slot') +
          ', its picture ' + (stageBox ? Math.round(stageBox.width) + '×' + Math.round(stageBox.height) : 'absent') +
          ' — a clone "detecting" the embed needs this card to yield, not to draw');
      }

      // ---- E. the toolbar -------------------------------------------------------
      if (queue) {
        const controls = queue.querySelector('.zvp-queue-controls');
        const box = controls?.getBoundingClientRect();
        // Hidden controls are not a row: they report top 0 and were counted as a second row.
        // They are collected BEFORE the filter, or the list of hidden ones is always empty —
        // it used to be read from the already-filtered set, which is why the report never said
        // which control was hidden.
        const allButtons = [...(controls?.querySelectorAll('button') || [])];
        const hidden = allButtons.filter((b) => b.hidden).map((b) => b.title || b.textContent);
        const buttons = allButtons
          .filter((b) => !b.hidden && (b.getClientRects ? b.getClientRects().length > 0 : true));
        const bottom = Math.max(0, ...buttons.map((b) => b.getBoundingClientRect().bottom));
        const rows = new Set(buttons.map((b) => Math.round(b.getBoundingClientRect().top))).size;
        // Shrinking is the owner's rule: when the width runs out the buttons get smaller, they
        // never move to a second row. So one row is the pass condition, and the tallest button
        // is the number to read (26 px ideal, smaller when the row is full).
        const tallest = Math.round(Math.max(0, ...buttons.map((b) => b.getBoundingClientRect().height)));
        say(rows <= 1, 'E: ' + buttons.length + ' controls in ' + rows + ' row(s), tallest ' +
          tallest + ' px, block ' + Math.round(box ? box.height : 0) + ' px tall, ' +
          Math.round(box ? box.width : 0) + ' px wide' +
          (hidden.length ? ' · hidden: ' + hidden.join(', ') : ''));
        const clipped = buttons.filter((b) => b.getBoundingClientRect().bottom > bottom + 1 ||
          b.getBoundingClientRect().right > (box ? box.right + 1 : Infinity));
        say(clipped.length === 0, 'E: ' + (clipped.length ? clipped.length + ' control(s) outside the block' : 'nothing clipped'));
      }

      const problems = out.filter((line) => line.startsWith('  !!')).length;
      console.log(out.join('\n'));
      console.log('RESULT: ' + (out.length - problems) + ' ok, ' + problems + ' problems');
    })();
  } catch (error) {
    console.log('RESULT: triage failed — ' + (error && error.message));
  }
})();
