/**
 * Runs inside the game page. Injected by src/executor/overlay.mjs, never
 * imported by the harness — it is a source file only so the CSS and markup can
 * be edited like code instead of inside a template string.
 *
 * It borrows the game's own palette, the deep blue rgb(16,32,108) panel and the
 * rgb(90,119,216) border it uses everywhere, so the panel belongs on screen.
 * Then it breaks from it deliberately: an amber edge, an amber title and a
 * monospace readout. The game uses neither anywhere, so there is no mistaking
 * this for the game's own HUD.
 *
 * The panel cannot affect the fight: no pointer events, and every update is a
 * one-way push from the executor. The one thing that talks back is the note
 * box, which only exists while the game is paused (Esc): what is typed there is
 * handed to the executor on its next update and logged against the paused tick.
 *
 * The keys held and the special combo sit in their own panel at the bottom
 * middle, larger, with the arrows as a cross (the mock the user approved on
 * 2026-10-19, scratch/overlay-mock/mock.png): in the side panel a held
 * direction was too faint to see.
 */

(() => {
  const ID = 'jev-overlay';
  document.getElementById(ID)?.remove();
  document.getElementById(ID + '-style')?.remove();
  document.getElementById('jev-keys')?.remove();
  window.__jevNoteCleanup?.();

  const style = document.createElement('style');
  style.id = ID + '-style';
  style.textContent = `
    #jev-overlay {
      position: fixed; left: .6vmin; bottom: .6vmin; z-index: 99999;
      width: 34.5vmin; min-width: 260px; pointer-events: none;
      font-family: Consolas, "Courier New", monospace;
      color: #fff;
      background: rgba(16, 32, 108, 0.93);
      border: 0.28vmin solid rgb(90, 119, 216);
      border-radius: 1.1vmin;
      box-shadow: 0 0 2.4vmin rgba(0, 0, 0, 0.7);
      overflow: hidden;
      transition: opacity .25s;
    }
    #jev-overlay.dead { opacity: .4; }
    #jev-overlay .jv-head {
      display: flex; justify-content: space-between; align-items: baseline;
      padding: .65vmin 1vmin .5vmin;
      border-bottom: .14vmin solid rgba(90, 119, 216, .5);
    }
    #jev-overlay .jv-title {
      color: #f0a830; font-weight: bold; font-size: 1.6vmin; letter-spacing: .04vmin;
      text-shadow: 0 1px 2px rgba(0, 0, 0, .85);
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    #jev-overlay .jv-body { padding: .7vmin 1vmin .8vmin; }
    #jev-overlay .jv-action {
      display: flex; align-items: center; gap: .7vmin;
      margin-bottom: .55vmin; border-radius: .4vmin;
    }
    #jev-overlay .jv-now {
      font-size: 2.25vmin; font-weight: bold; color: #fff; padding-left: .2vmin;
      text-shadow: 0 1px 3px rgba(0, 0, 0, .85), 0 0 .8vmin rgba(240, 168, 48, .45);
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    #jev-overlay .jv-badge {
      margin-left: auto; padding: .18vmin .58vmin; border-radius: .4vmin;
      font-size: 1.35vmin; font-weight: bold; letter-spacing: .12vmin;
      background: #f0a830; color: rgb(16, 32, 108); flex-shrink: 0;
    }
    #jev-overlay .jv-badge.reflex { background: #e2604a; color: #fff; }
    #jev-overlay .jv-badge.counter { background: #5ce1e6; color: rgb(16, 32, 108); }
    #jev-overlay .jv-badge.other { background: rgb(90, 119, 216); color: #fff; }
    #jev-overlay .jv-row {
      display: grid; grid-template-columns: 1fr auto; gap: .6vmin;
      align-items: center; margin: .25vmin 0;
      font-size: 1.65vmin; font-weight: bold; color: rgb(210, 224, 255);
      text-shadow: 0 1px 2px rgba(0, 0, 0, .85);
    }
    #jev-overlay .jv-row.top { color: #fff; }
    #jev-overlay .jv-row.cold { opacity: .55; }
    #jev-overlay .jv-name {
      position: relative; padding: .22vmin .5vmin; border-radius: .35vmin;
      overflow: hidden; white-space: nowrap; text-overflow: ellipsis; isolation: isolate;
    }
    #jev-overlay .jv-pct {
      font-variant-numeric: tabular-nums; min-width: 3.6ch; text-align: right;
    }
    #jev-overlay .jv-fill {
      position: absolute; left: 0; top: 0; bottom: 0; width: 0; z-index: -1;
      background: rgba(90, 119, 216, .55); transition: width .16s ease-out;
    }
    #jev-overlay .jv-row.top .jv-fill { background: rgba(240, 168, 48, .48); }
    #jev-overlay .jv-other {
      font-size: 1.35vmin; color: rgb(160, 180, 240);
      margin-top: .35vmin; padding-left: .2vmin;
    }
    #jev-overlay .jv-other:empty { display: none; }
    #jev-overlay .jv-meta {
      display: flex; gap: 1vmin; margin-top: .55vmin; padding-top: .45vmin;
      border-top: .14vmin solid rgba(90, 119, 216, .35);
      font-size: 1.3vmin; color: rgb(175, 194, 248);
      text-shadow: 0 1px 2px rgba(0, 0, 0, .85);
      white-space: nowrap;
    }
    #jev-overlay .jv-meta > span { overflow: hidden; text-overflow: ellipsis; }
    /* The keys held each tick and the special combo building up, at the
       bottom middle. A held key is amber, lifted and outlined in white; one
       pressed a moment ago keeps an amber edge; a finished combo turns green. */
    #jev-keys {
      position: fixed; left: 58%; bottom: .6vmin; transform: translateX(-50%); z-index: 99999;
      display: flex; align-items: flex-end; gap: 1.8vmin; padding: .54vmin 1.44vmin .72vmin;
      pointer-events: none; transition: opacity .25s;
      font-family: Consolas, "Courier New", monospace; color: rgb(126, 150, 230);
      background: rgba(16, 32, 108, 0.9);
      border: .27vmin solid rgb(90, 119, 216); border-radius: 1.08vmin;
      box-shadow: 0 0 2.16vmin rgba(0, 0, 0, .7);
    }
    #jev-keys.dead { opacity: .4; }
    #jev-keys .jk-lab {
      font-family: Arial, Helvetica, sans-serif; font-weight: bold; font-size: 1.08vmin;
      letter-spacing: .18vmin; color: #f0a830; text-align: center; margin-bottom: .36vmin;
    }
    #jev-keys .jk-pad {
      display: grid; grid-template-columns: repeat(3, 2.7vmin); grid-template-rows: repeat(3, 2.7vmin); gap: .27vmin;
    }
    #jev-keys .jk-row { display: flex; align-items: center; gap: .54vmin; }
    #jev-keys .jv-k {
      display: flex; align-items: center; justify-content: center; box-sizing: border-box;
      width: 2.7vmin; height: 2.7vmin; border-radius: .54vmin;
      font-size: 2.16vmin; font-weight: bold;
      background: rgba(0, 0, 0, .45); color: rgba(126, 150, 230, .35);
    }
    #jev-keys .jk-row .jv-k { width: 3.6vmin; height: 3.6vmin; }
    #jev-keys .jv-k.on {
      background: #f0a830; color: rgb(16, 32, 108); transform: scale(1.08);
      box-shadow: 0 0 1.26vmin #f0a830, inset 0 0 0 .18vmin #fff;
    }
    #jev-keys .jv-k.recent { color: #f0a830; border: .18vmin solid #f0a830; }
    #jev-keys .jv-k.cascade {
      animation: jk-cascade 140ms ease-out calc(var(--step, 0) * 45ms) both;
    }
    #jev-keys .jv-k.cascade.top-tier {
      animation: jk-cascade-top 420ms ease-out calc(var(--step, 0) * 45ms) both;
    }
    @keyframes jk-cascade {
      0% { background: rgba(0, 0, 0, .45); color: rgba(126, 150, 230, .35); }
      45% { background: #f0a830; color: rgb(16, 32, 108); }
      100% { background: #5fcf7a; color: rgb(16, 32, 108); }
    }
    @keyframes jk-cascade-top {
      0% { background: rgba(0, 0, 0, .45); color: rgba(126, 150, 230, .35); box-shadow: none; }
      28% {
        background: #72df8d; color: rgb(16, 32, 108);
        box-shadow: 0 0 1.25vmin rgba(240, 196, 80, .85), inset 0 0 0 .16vmin rgba(255, 248, 214, .9);
      }
      100% { background: #5fcf7a; color: rgb(16, 32, 108); box-shadow: none; }
    }
    #jev-keys .jv-sep { font-size: 1.8vmin; opacity: .6; }
    #jev-keys .jk-move {
      font-size: 1.58vmin; font-weight: bold; color: #fff; margin-left: .54vmin; white-space: nowrap;
      animation: jk-move-in 120ms ease-out 90ms both;
    }
    @keyframes jk-move-in {
      from { opacity: 0; }
      to { opacity: 1; }
    }
    #jev-note {
      position: fixed; left: 50%; top: 6vmin; transform: translateX(-50%);
      z-index: 100000; width: 60vmin; min-width: 420px; display: none;
      font-family: Arial, Helvetica, sans-serif; color: #fff;
      background: rgba(16, 32, 108, 0.96);
      border: 0.28vmin solid rgb(90, 119, 216);
      border-radius: 1.1vmin; box-shadow: 0 0 2.4vmin rgba(0, 0, 0, 0.7);
      padding: 1vmin 1.2vmin;
    }
    #jev-note.open { display: block; }
    #jev-note .jn-head {
      display: flex; justify-content: space-between; align-items: baseline;
      color: #f0a830; font-weight: bold; font-size: 1.75vmin; letter-spacing: .16vmin;
      margin-bottom: .7vmin;
    }
    #jev-note .jn-hint { color: rgb(126, 150, 230); font-weight: normal; letter-spacing: 0; font-size: 1.3vmin; }
    #jev-note textarea {
      width: 100%; box-sizing: border-box; height: 9vmin; resize: none;
      font-family: Consolas, "Courier New", monospace; font-size: 1.8vmin;
      color: #fff; background: rgba(0, 0, 0, .45);
      border: .14vmin solid rgb(90, 119, 216); border-radius: .5vmin; padding: .6vmin;
      outline: none;
    }
    #jev-note textarea:focus { border-color: #f0a830; }
    #jev-note .jn-saved {
      margin-top: .6vmin; font-family: Consolas, "Courier New", monospace;
      font-size: 1.35vmin; color: rgb(190, 208, 255);
    }
    #jev-overlay .jv-flash { animation: jv-flash .5s ease-out; }
    @keyframes jv-flash {
      from { background: rgba(240, 168, 48, .38); }
      to { background: transparent; }
    }
  `;
  document.head.appendChild(style);

  const el = document.createElement('div');
  el.id = ID;
  el.innerHTML = `
    <div class="jv-head">
      <span class="jv-title" data-title>LOCAL AI &middot; vela3-fast</span>
    </div>
    <div class="jv-body">
      <div class="jv-action">
        <span class="jv-now" data-now>&mdash;</span>
        <span class="jv-badge" data-badge>IDLE</span>
      </div>
      <div data-options></div>
      <div class="jv-other" data-other></div>
      <div class="jv-meta">
        <span data-near>&mdash;</span>
      </div>
    </div>
  `;
  document.body.appendChild(el);

  const keys = document.createElement('div');
  keys.id = 'jev-keys';
  keys.innerHTML = `
    <div><div class="jk-lab">MOVE</div><div class="jk-pad" data-pad></div></div>
    <div><div class="jk-lab">KEYS</div><div class="jk-row" data-keys></div></div>
    <div><div class="jk-lab">COMBO</div><div class="jk-row" data-combo></div></div>
  `;
  document.body.appendChild(keys);

  // --- the note box. It follows the game's own pause flag rather than
  // guessing from Esc presses, so it can never be open while the fight runs.
  const note = document.createElement('div');
  note.id = 'jev-note';
  note.innerHTML = `
    <div class="jn-head"><span style="white-space:nowrap">NOTE FOR THIS MOMENT</span>
      <span class="jn-hint">Enter saves &middot; Shift+Enter new line &middot; Esc resumes</span></div>
    <textarea spellcheck="false" placeholder="What did you see?"></textarea>
    <div class="jn-saved" data-saved></div>
  `;
  document.body.appendChild(note);
  const box = note.querySelector('textarea');
  const savedLine = note.querySelector('[data-saved]');
  const outbox = [];
  let savedHere = 0;
  let paused = false;

  const save = () => {
    const text = box.value.trim();
    if (!text) return;
    outbox.push({ text, at: Date.now() });
    box.value = '';
    savedHere++;
    savedLine.textContent = savedHere + ' note' + (savedHere === 1 ? '' : 's') + ' saved at this moment';
  };

  const isPaused = () => {
    const g = window.__jevGameRef;
    return !!g && g.J0 === 0 && g.pause === 1;
  };
  const poll = setInterval(() => {
    const now = isPaused();
    if (now === paused) return;
    paused = now;
    if (paused) {
      savedHere = 0;
      savedLine.textContent = '';
      note.classList.add('open');
      box.focus();
    } else {
      save();
      box.blur();
      note.classList.remove('open');
    }
  }, 100);

  // The game reads keys from a bubbling listener on window, and while paused
  // some letters do things (Q, N, H, Z). A capturing listener on window runs
  // before it, so typed keys stop here and only reach the textarea. Esc goes
  // through, because Esc is what resumes the game.
  const swallow = (e) => {
    if (document.activeElement !== box) return;
    if (e.key === 'Escape') {
      if (e.type === 'keydown') { save(); box.blur(); }
      return;
    }
    if (e.type === 'keydown' && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); save(); }
    e.stopPropagation();
  };
  for (const type of ['keydown', 'keyup', 'keypress']) window.addEventListener(type, swallow, true);
  window.__jevNoteCleanup = () => {
    clearInterval(poll);
    for (const type of ['keydown', 'keyup', 'keypress']) window.removeEventListener(type, swallow, true);
    note.remove();
    delete window.__jevNoteCleanup;
  };

  const q = (name) => el.querySelector('[data-' + name + ']');
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const humanize = (k) => String(k || '').replace(/^special_/, '').replace(/_(Fa|Fj|Ua|Uj|Da|Dj|ja)$/, '')
    .split(/[\s_-]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
  const labelOf = (d, k) => (d.names && d.names[k]) || humanize(k);
  let lastAction = null;
  let latchedFired = null;

  // Display-only rank smoothing so runner-up rows (#2-#3) do not bounce at 18 Hz
  // while row #1 always reflects the live winning choice.
  const EMA_ALPHA = 0.35;
  const SWAP_HYST = 0.04;
  const SURGE_BYPASS = 0.12;
  const RANK_HOLD_MS = 280;
  const ema = Object.create(null);
  let lastProbSig = '';
  let runnerOrder = [];
  let lastRunnerSwapAt = 0;
  let renderedRowKeys = '';

  function smoothTop3(probabilities) {
    const entries = Object.entries(probabilities || {});
    if (!entries.length) return [];
    const sig = entries.map(([k, v]) => k + ':' + v.toFixed(4)).join('|');
    if (sig !== lastProbSig) {
      lastProbSig = sig;
      const seen = new Set();
      for (const [k, p] of entries) {
        seen.add(k);
        ema[k] = k in ema ? EMA_ALPHA * p + (1 - EMA_ALPHA) * ema[k] : p;
      }
      for (const k of Object.keys(ema)) if (!seen.has(k)) delete ema[k];
    }

    entries.sort((a, b) => b[1] - a[1]);
    const [top1Key, top1Prob] = entries[0];
    const pool = entries.slice(1).map(([k]) => k);
    const want = Math.min(2, pool.length);
    if (!want) {
      runnerOrder = [];
      return [[top1Key, top1Prob]];
    }

    const kept = runnerOrder.filter((k) => pool.includes(k));
    const sortedByEma = [...pool].sort((a, b) => (ema[b] ?? 0) - (ema[a] ?? 0));
    const now = Date.now();
    const minKept = kept.length ? Math.min(...kept.map((k) => ema[k] ?? 0)) : -1;
    const bestOutside = sortedByEma.find((k) => !kept.includes(k));
    const surged = bestOutside != null && (ema[bestOutside] ?? 0) - minKept >= SURGE_BYPASS;

    let nextRunners;
    if (kept.length < want || surged) {
      nextRunners = sortedByEma.slice(0, want);
      lastRunnerSwapAt = now;
    } else if (now - lastRunnerSwapAt < RANK_HOLD_MS) {
      nextRunners = kept;
    } else {
      // Retain incumbents unless an outside option beats the weakest incumbent
      // by SWAP_HYST, and swap #2/#3 only when #3 beats #2 by SWAP_HYST.
      nextRunners = [...kept];
      if (bestOutside != null) {
        const weakestIdx = nextRunners.length > 1 && (ema[nextRunners[1]] ?? 0) <= (ema[nextRunners[0]] ?? 0) ? 1 : 0;
        if ((ema[bestOutside] ?? 0) > (ema[nextRunners[weakestIdx]] ?? 0) + SWAP_HYST) {
          nextRunners[weakestIdx] = bestOutside;
        }
      }
      if (nextRunners.length === 2 && (ema[nextRunners[1]] ?? 0) > (ema[nextRunners[0]] ?? 0) + SWAP_HYST) {
        nextRunners = [nextRunners[1], nextRunners[0]];
      }
      if (nextRunners.some((k, i) => k !== kept[i])) lastRunnerSwapAt = now;
    }

    runnerOrder = nextRunners;
    return [
      [top1Key, top1Prob],
      ...nextRunners.map((k) => [k, Math.min(top1Prob, ema[k] ?? probabilities[k] ?? 0)]),
    ];
  }

  // Keys in the game's own terms: D(efend), J(ump), A(ttack) and the arrows.
  const KEY_OF = { left: '←', right: '→', up: '↑', down: '↓', defend: 'D', jump: 'J', attack: 'A' };
  // The arrows as a cross, row by row; null is an empty cell.
  const PAD = [null, 'up', null, 'left', null, 'right', null, 'down', null];
  const BUTTONS = ['defend', 'jump', 'attack'];
  const cell = (text, cls = '', styleAttr = '') =>
    '<span class="jv-k' + (cls ? ' ' + cls : '') + '"' + (styleAttr ? ' style="' + styleAttr + '"' : '') + '>' + text + '</span>';
  const sep = '<span class="jv-sep">→</span>';
  // A combo's middle press as the move lists write it: F(orward) or B(ack)
  // by the way the fighter faces, the depth arrows, or J.
  const step = (slot, facing) => (slot === 'left' || slot === 'right'
    ? (slot === facing ? 'F' : 'B') : KEY_OF[slot] || '?');

  const kq = (name) => keys.querySelector('[data-' + name + ']');
  const lit = (input, s) => cell(KEY_OF[s], input.held.includes(s) ? 'on' : input.recent.includes(s) ? 'recent' : '');
  let lastComboSig = '';

  /**
   * Every key, lit while held and edged for a moment after a press; then
   * the special reader (`comboReader` in keyboard.mjs): once a special fires,
   * the three combo keys light in a 0/45/90 ms staggered visual cascade (with a
   * brief soft glow on the final key for top-tier specials only) and stay
   * latched to that move for COMBO_SHOWN_MS without delaying real key presses.
   */
  function drawInput(input, moveLabel) {
    kq('pad').innerHTML = PAD.map((s) => (s ? lit(input, s) : '<span></span>')).join('');
    kq('keys').innerHTML = BUTTONS.map((s) => lit(input, s)).join('');
    const c = input.combo;
    if (!c.fired) {
      latchedFired = null;
    } else if (!latchedFired || (c.fired.at != null && c.fired.at !== latchedFired.at)) {
      latchedFired = {
        at: c.fired.at ?? 0,
        via: c.fired.via,
        last: c.fired.last,
        facing: c.fired.facing || input.facing,
        move: c.fired.move || moveLabel || '',
        topTier: !!c.fired.topTier,
      };
    }
    const comboSig = latchedFired
      ? 'f:' + latchedFired.at + ':' + latchedFired.via + ':' + latchedFired.last + ':' + latchedFired.move + ':' + (latchedFired.topTier ? 1 : 0)
      : 's:' + c.stage + ':' + (c.via || '') + ':' + (input.facing || '');
    if (comboSig === lastComboSig) return;
    lastComboSig = comboSig;
    kq('combo').innerHTML = latchedFired
      ? cell('D', 'cascade', '--step:0') + sep
        + cell(step(latchedFired.via, latchedFired.facing), 'cascade', '--step:1') + sep
        + cell(KEY_OF[latchedFired.last], latchedFired.topTier ? 'cascade top-tier' : 'cascade', '--step:2')
        + (latchedFired.move ? '<span class="jk-move">' + esc(latchedFired.move) + '</span>' : '')
      : cell('D', c.stage >= 1 ? 'on' : '') + sep
        + cell(c.stage === 2 ? step(c.via, input.facing) : '·', c.stage === 2 ? 'on' : '') + sep
        + cell(c.stage === 2 ? (c.via === 'jump' ? 'A' : 'A/J') : '·');
  }

  window.__jev = (d) => {
    q('now').textContent = d.action ? labelOf(d, d.action) : '—';

    const badge = q('badge');
    const kind = d.badge || (d.source === 'drex' ? 'ai' : d.source) || 'idle';
    badge.textContent = kind.toUpperCase();
    badge.className = 'jv-badge'
      + (kind === 'reflex' ? ' reflex' : kind === 'counter' ? ' counter' : kind === 'ai' ? '' : ' other');

    const headBase = d.policyLabel === 'force' || d.policy === 'force'
      ? 'FORCE'
      : 'LOCAL AI · ' + (d.model && d.model !== 'vela3-student' ? d.model : 'vela3-fast');
    q('title').textContent = d.latencyMs != null ? headBase + ' · ' + Math.round(d.latencyMs) + ' ms' : headBase;

    // Top-3 contenders at full scale for phone-sized video, with the remaining
    // offered choices summarised on one line underneath.
    const rawKeys = Object.keys(d.probabilities || {});
    const top = smoothTop3(d.probabilities);
    const total = Math.max((d.options && d.options.length) || 0, rawKeys.length);
    const optsBox = q('options');
    if (top.length) {
      const keySig = 'p:' + top.map(([name]) => name).join('|');
      if (keySig !== renderedRowKeys) {
        renderedRowKeys = keySig;
        optsBox.innerHTML = top.map(([name], i) =>
          '<div class="jv-row' + (i === 0 ? ' top' : '') + '">'
          + '<span class="jv-name"><span class="jv-fill"></span><span data-rname></span></span>'
          + '<span class="jv-pct" data-rpct></span></div>').join('');
      }
      const rows = optsBox.children;
      for (let i = 0; i < top.length; i++) {
        const [name, p] = top[i];
        const rowEl = rows[i];
        const w = Math.round(p * 100) + '%';
        rowEl.className = 'jv-row' + (i === 0 ? ' top' : '') + (p < 0.05 ? ' cold' : '');
        rowEl.querySelector('.jv-fill').style.width = w;
        rowEl.querySelector('[data-rname]').textContent = labelOf(d, name);
        rowEl.querySelector('[data-rpct]').textContent = w;
      }
      const extra = total - top.length;
      q('other').textContent = extra > 0 ? '+' + extra + ' other' : '';
    } else {
      const preview = (d.options || []).slice(0, 3);
      renderedRowKeys = 'o:' + preview.join('|');
      optsBox.innerHTML = preview.map((name) =>
        '<div class="jv-row cold"><span class="jv-name">' + esc(labelOf(d, name))
        + '</span><span class="jv-pct">&middot;</span></div>').join('');
      const extra = ((d.options && d.options.length) || 0) - preview.length;
      q('other').textContent = extra > 0 ? '+' + extra + ' other' : '';
    }

    q('near').textContent = (d.nearest
      ? d.nearest.distance + ' · ' + d.nearest.name + ' · ' + d.nearest.doing
        + (d.nearest.vulnerable ? (d.nearest.helpless ? ' · helpless' : ' · open') : '')
      : 'no enemy')
      // The thrown weapon is the damage that arrives with no swing to see.
      + (d.threat ? ' · ' + d.threat.name + ' ' + d.threat.distance : '');

    if (d.input) drawInput(d.input, d.action ? labelOf(d, d.action) : '');

    el.classList.toggle('dead', !!d.dead);
    keys.classList.toggle('dead', !!d.dead);

    if (d.action !== lastAction) {
      lastAction = d.action;
      const row = el.querySelector('.jv-action');
      row.classList.remove('jv-flash');
      void row.offsetWidth;
      row.classList.add('jv-flash');
    }
    return { paused: isPaused(), notes: outbox.splice(0) };
  };

  return 'ok';
})()
