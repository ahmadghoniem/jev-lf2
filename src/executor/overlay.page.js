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
  document.getElementById('jev-subpick')?.remove();
  document.getElementById('jev-keys')?.remove();
  window.__jevNoteCleanup?.();

  const style = document.createElement('style');
  style.id = ID + '-style';
  style.textContent = `
    #jev-overlay {
      position: fixed; left: .6vmin; bottom: .6vmin; z-index: 99999;
      width: 46.7vmin; min-width: 380px; pointer-events: none;
      /* At 75% of its size (note 2026-10-20T22-42-13: "the left overlay, make it smaller"). */
      transform: scale(.75); transform-origin: bottom left;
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
      padding: .75vmin 1.05vmin .45vmin;
      border-bottom: .14vmin solid rgba(90, 119, 216, .5);
    }
    #jev-overlay .jv-title {
      color: #f0a830; font-weight: bold; font-size: 1.7vmin; letter-spacing: .04vmin;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    #jev-overlay .jv-body { padding: .75vmin 1.05vmin .9vmin; }
    #jev-overlay .jv-action {
      display: flex; align-items: center; gap: .7vmin;
      margin-bottom: .45vmin; border-radius: .4vmin;
    }
    #jev-overlay .jv-now {
      font-size: 2.4vmin; font-weight: bold; color: #fff; padding-left: .3vmin;
      text-shadow: 0 0 .9vmin rgba(240, 168, 48, .5);
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    #jev-overlay .jv-badge {
      margin-left: auto; padding: .18vmin .6vmin; border-radius: .4vmin;
      font-size: 1.35vmin; font-weight: bold; letter-spacing: .15vmin;
      background: #f0a830; color: rgb(16, 32, 108);
    }
    #jev-overlay .jv-badge.reflex { background: #e2604a; color: #fff; }
    #jev-overlay .jv-badge.counter { background: #5ce1e6; color: rgb(16, 32, 108); }
    #jev-overlay .jv-badge.other { background: rgb(90, 119, 216); color: #fff; }
    #jev-overlay .jv-row {
      display: grid; grid-template-columns: 1fr auto; gap: .5vmin;
      align-items: center; margin: .15vmin 0;
      font-size: 1.5vmin; color: rgb(190, 208, 255);
    }
    #jev-overlay .jv-row.top { color: #fff; }
    /* Everything Jev could have done is on the panel; the ones it all but ruled
       out are dimmed rather than hidden, so the list reads as a shortlist
       without pretending the rejected options were never offered. */
    #jev-overlay .jv-row.cold { opacity: .45; }
    /* Options not offered this ask, fainter than a cold one, at the options'
       size, the reason cut to the panel's width. */
    #jev-overlay .jv-off {
      display: grid; grid-template-columns: auto 1fr; gap: .9vmin; margin: .15vmin 0;
      font-size: 1.5vmin; padding-left: .45vmin;
      color: rgb(150, 165, 210); opacity: .5; white-space: nowrap;
    }
    #jev-overlay .jv-off > span:first-child { text-decoration: line-through; }
    #jev-overlay .jv-off > span:last-child { overflow: hidden; text-overflow: ellipsis; }
    #jev-overlay .jv-count {
      font-size: 1.2vmin;
      color: rgb(126, 150, 230); margin: .45vmin 0 .3vmin;
      display: flex; justify-content: space-between;
    }
    #jev-overlay .jv-name {
      position: relative; padding: .12vmin .45vmin; border-radius: .3vmin;
      overflow: hidden; white-space: nowrap; text-overflow: ellipsis; isolation: isolate;
    }
    #jev-overlay .jv-fill {
      position: absolute; left: 0; top: 0; bottom: 0; width: 0; z-index: -1;
      background: rgba(90, 119, 216, .5); transition: width .18s;
    }
    #jev-overlay .jv-row.top .jv-fill { background: rgba(240, 168, 48, .42); }
    #jev-overlay .jv-bars {
      display: grid; grid-template-columns: auto 1fr auto; gap: .45vmin .75vmin;
      align-items: center; margin-top: .75vmin;
      font-size: 1.35vmin; color: rgb(190, 208, 255);
    }
    #jev-overlay .jv-track {
      position: relative; height: 1.05vmin; border-radius: .45vmin;
      background: rgba(0, 0, 0, .5); overflow: hidden;
    }
    #jev-overlay .jv-track > div { position: absolute; left: 0; top: 0; bottom: 0; width: 0; }
    #jev-overlay .jv-dark { background: rgba(217, 79, 79, .34); }
    #jev-overlay .jv-hp { background: #d94f4f; }
    #jev-overlay .jv-mp { background: rgb(90, 119, 216); }
    #jev-overlay .jv-meta {
      display: flex; gap: 1vmin; margin-top: .75vmin; padding-top: .45vmin;
      border-top: .14vmin solid rgba(90, 119, 216, .35);
      font-size: 1.2vmin; color: rgb(126, 150, 230);
      white-space: nowrap;
    }
    #jev-overlay .jv-meta > span { overflow: hidden; text-overflow: ellipsis; }
    /* The keys held each tick and the special combo building up, at the
       bottom middle. A held key is amber, lifted and outlined in white; one
       pressed a moment ago keeps an amber edge; a finished combo turns green. */
    #jev-keys {
      position: fixed; left: 56%; bottom: .36vmin; transform: translateX(-50%); z-index: 99999;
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
    #jev-keys .jv-k.done { background: #5fcf7a; color: rgb(16, 32, 108); }
    #jev-keys .jv-sep { font-size: 1.8vmin; opacity: .6; }
    #jev-keys .jk-move { font-size: 1.53vmin; color: #fff; margin-left: .54vmin; white-space: nowrap; }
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
    /* A kind of option (every special, every melee attack) is one row in the
       list; the follow-up that picked within it opens beside that row. */
    #jev-overlay .jv-row .jv-more { color: #f0a830; margin-left: .4vmin; }
    #jev-subpick {
      position: fixed; z-index: 99999; pointer-events: none; display: none;
      width: 30vmin; min-width: 260px;
      transform: scale(.75); transform-origin: top left;
      font-family: Consolas, "Courier New", monospace; font-size: 1.45vmin;
      color: rgb(190, 208, 255);
      background: rgba(16, 32, 108, 0.96);
      border: 0.28vmin solid rgb(90, 119, 216);
      border-radius: 1.1vmin; box-shadow: 0 0 2.4vmin rgba(0, 0, 0, 0.7);
      padding: .6vmin .9vmin .8vmin;
    }
    #jev-subpick.open { display: block; }
    #jev-subpick .js-head {
      color: #f0a830; font-family: Arial, Helvetica, sans-serif; font-weight: bold;
      font-size: 1.35vmin; letter-spacing: .14vmin; margin-bottom: .45vmin;
    }
    #jev-subpick .jv-row {
      display: grid; grid-template-columns: 1fr auto; gap: .5vmin;
      align-items: center; margin: .14vmin 0;
    }
    #jev-subpick .jv-row.top { color: #fff; }
    #jev-subpick .jv-row.cold { opacity: .45; }
    #jev-subpick .jv-name {
      position: relative; padding: .12vmin .45vmin; border-radius: .3vmin;
      overflow: hidden; white-space: nowrap; text-overflow: ellipsis; isolation: isolate;
    }
    #jev-subpick .jv-fill {
      position: absolute; left: 0; top: 0; bottom: 0; z-index: -1;
      background: rgba(90, 119, 216, .5);
    }
    #jev-subpick .jv-row.top .jv-fill { background: rgba(240, 168, 48, .42); }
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
      <div class="jv-count" data-count></div>
      <div data-options></div>
      <div data-withheld></div>
      <div class="jv-bars">
        <span>HP</span>
        <div class="jv-track"><div class="jv-dark" data-dark></div><div class="jv-hp" data-hp></div></div>
        <span data-hpn>&mdash;</span>
        <span>MP</span>
        <div class="jv-track"><div class="jv-mp" data-mp></div></div>
        <span data-mpn>&mdash;</span>
      </div>
      <div class="jv-meta">
        <span data-near>&mdash;</span>
        <span style="margin-left:auto" data-counts></span>
      </div>
    </div>
  `;
  document.body.appendChild(el);

  const subpick = document.createElement('div');
  subpick.id = 'jev-subpick';
  document.body.appendChild(subpick);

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
  const pct = (n, d) => (d ? Math.max(0, Math.min(1, n / d)) * 100 : 0) + '%';
  let lastAction = null;
  let latchedFired = null;

  // Keys in the game's own terms: D(efend), J(ump), A(ttack) and the arrows.
  const KEY_OF = { left: '←', right: '→', up: '↑', down: '↓', defend: 'D', jump: 'J', attack: 'A' };
  // The arrows as a cross, row by row; null is an empty cell.
  const PAD = [null, 'up', null, 'left', null, 'right', null, 'down', null];
  const BUTTONS = ['defend', 'jump', 'attack'];
  const cell = (text, cls = '') => '<span class="jv-k ' + cls + '">' + text + '</span>';
  const sep = '<span class="jv-sep">→</span>';
  // A combo's middle press as the move lists write it: F(orward) or B(ack)
  // by the way the fighter faces, the depth arrows, or J.
  const step = (slot, facing) => (slot === 'left' || slot === 'right'
    ? (slot === facing ? 'F' : 'B') : KEY_OF[slot] || '?');

  const kq = (name) => keys.querySelector('[data-' + name + ']');
  const lit = (input, s) => cell(KEY_OF[s], input.held.includes(s) ? 'on' : input.recent.includes(s) ? 'recent' : '');

  /**
   * Every key, lit while held and edged for a moment after a press; then
   * the special reader (`comboReader` in keyboard.mjs): once a special fires,
   * the combo strip stays latched to that move for COMBO_SHOWN_MS even if a
   * later Defend press re-arms the reader or the live action moves on.
   */
  function drawInput(input, action) {
    kq('pad').innerHTML = PAD.map((s) => (s ? lit(input, s) : '<span></span>')).join('');
    kq('keys').innerHTML = BUTTONS.map((s) => lit(input, s)).join('');
    const c = input.combo;
    if (!c.fired) {
      latchedFired = null;
    } else if (!latchedFired || (c.fired.at != null && c.fired.at !== latchedFired.at)) {
      const fallback = (action || '').replace(/^special_/, '').replace(/_/g, ' ').trim();
      latchedFired = {
        at: c.fired.at ?? 0,
        via: c.fired.via,
        last: c.fired.last,
        facing: c.fired.facing || input.facing,
        move: c.fired.move || fallback,
      };
    }
    kq('combo').innerHTML = latchedFired
      ? cell('D', 'done') + sep + cell(step(latchedFired.via, latchedFired.facing), 'done') + sep
        + cell(KEY_OF[latchedFired.last], 'done')
        + (latchedFired.move ? '<span class="jk-move">' + esc(latchedFired.move) + '</span>' : '')
      : cell('D', c.stage >= 1 ? 'on' : '') + sep
        + cell(c.stage === 2 ? step(c.via, input.facing) : '·', c.stage === 2 ? 'on' : '') + sep
        + cell(c.stage === 2 ? (c.via === 'jump' ? 'A' : 'A/J') : '·');
  }

  window.__jev = (d) => {
    q('now').textContent = d.action || '—';

    const badge = q('badge');
    const kind = d.badge || (d.source === 'drex' ? 'ai' : d.source) || 'idle';
    badge.textContent = kind.toUpperCase();
    badge.className = 'jv-badge'
      + (kind === 'reflex' ? ' reflex' : kind === 'counter' ? ' counter' : kind === 'ai' ? '' : ' other');

    const headBase = d.policyLabel === 'force' || d.policy === 'force'
      ? 'FORCE'
      : 'LOCAL AI · ' + (d.model && d.model !== 'vela3-student' ? d.model : 'vela3-fast');
    q('title').textContent = d.latencyMs != null ? headBase + ' · ' + Math.round(d.latencyMs) + ' ms' : headBase;

    // The probabilities are the point of the panel: what else was considered,
    // and by how much it lost. All of them are drawn — a truncated list looks
    // like a short menu, and then you cannot tell a move Jev rejected from one
    // it was never offered.
    const probs = Object.entries(d.probabilities || {}).sort((a, b) => b[1] - a[1]);
    const offered = (d.options && d.options.length) || probs.length;
    q('count').innerHTML = '<span>' + offered + ' options offered</span><span></span>';
    const followUps = d.followUps || {};
    const row = (name, p, i, attrs = '') =>
      '<div class="jv-row' + (i === 0 ? ' top' : '') + (p < 0.05 ? ' cold' : '') + '"' + attrs + '>'
      + '<span class="jv-name"><span class="jv-fill" style="width:' + Math.round(p * 100) + '%"></span>'
      + name.replace(/_/g, ' ') + (followUps[name] ? '<span class="jv-more">&#9656;</span>' : '') + '</span>'
      + '<span>' + Math.round(p * 100) + '%</span></div>';
    q('options').innerHTML = probs.map(([name, p], i) => row(name, p, i, ' data-kind="' + name + '"')).join('')
      // Before the first answer there are no probabilities, but the options are
      // already chosen; listing them shows what Jev is about to pick between.
      || (d.options || []).map((name) =>
        '<div class="jv-row cold"><span class="jv-name">' + name.replace(/_/g, ' ')
        + '</span><span>&middot;</span></div>').join('');

    q('withheld').innerHTML = (d.withheld || []).map((w) =>
      '<div class="jv-off"><span>' + esc(w.option.replace(/_/g, ' ')) + '</span><span>' + esc(w.because) + '</span></div>').join('');

    // The sub-menu: when the chosen row is a kind, the follow-up that picked
    // within it, beside that row, with the member actually played on top.
    const chosen = probs.length ? probs[0][0] : null;
    const sub = chosen && followUps[chosen];
    if (sub) {
      const members = Object.entries(sub.probabilities).sort((a, b) => b[1] - a[1]);
      subpick.innerHTML = '<div class="js-head">WHICH ' + chosen.replace(/_/g, ' ').toUpperCase() + '</div>'
        + members.map(([name, p], i) => row(name, p, i)).join('');
      const anchor = el.querySelector('[data-kind="' + chosen + '"]') || el;
      const box = el.getBoundingClientRect();
      const at = anchor.getBoundingClientRect();
      subpick.style.left = (box.right + 8) + 'px';
      subpick.classList.add('open');
      // Level with the row, kept on screen.
      subpick.style.top = Math.max(8, Math.min(at.top - 6, window.innerHeight - subpick.offsetHeight - 8)) + 'px';
    } else {
      subpick.classList.remove('open');
    }

    q('hp').style.width = pct(d.hp, d.hpMax);
    q('dark').style.width = pct(d.darkHp != null ? d.darkHp : d.hp, d.hpMax);
    q('hpn').textContent = Math.round(d.hp || 0);
    q('mp').style.width = pct(d.mp, d.mpMax || 500);
    q('mpn').textContent = Math.round(d.mp || 0);

    q('near').textContent = (d.nearest
      ? d.nearest.distance + ' · ' + d.nearest.name + ' · ' + d.nearest.doing
        + (d.nearest.vulnerable ? (d.nearest.helpless ? ' · helpless' : ' · open') : '')
      : 'no enemy')
      // The thrown weapon is the damage that arrives with no swing to see.
      + (d.threat ? ' · ' + d.threat.name + ' ' + d.threat.distance : '');
    q('counts').textContent = d.counts
      ? d.counts.decisions + ' dec · ' + d.counts.misses + ' miss · ' + d.counts.stale + ' stale'
      : '';

    if (d.input) drawInput(d.input, d.action);

    el.classList.toggle('dead', !!d.dead);
    keys.classList.toggle('dead', !!d.dead);
    subpick.style.opacity = d.dead ? '.4' : '';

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
