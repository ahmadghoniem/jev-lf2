// L3 sweep: attacks into downed enemies, next-hit-knocks-down redundancy, MP waste,
// then_ chains, oddities. Reads saved logs only; no games.
// Slot games: 2026-12-05T08-47-50 (John vs Woody), 2026-12-05T08-49-09 (John vs Davis),
// 2026-12-05T09-16-29 (John vs Woody).
// Run from C:/LF2-Remastered:  node training/scratch-r7/log-sweep/L3.mjs
// Writes: training/scratch-r7/log-sweep/L3.json
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const ROOT = 'C:/LF2-Remastered';
const RUNS = ['2026-12-05T08-47-50', '2026-12-05T08-49-09', '2026-12-05T09-16-29'];

// ---- paid-cancel-scan exclusions (79 wasteful pairs; 14 in our 3 games) ----
const paidScan = JSON.parse(readFileSync(`${ROOT}/jev-harness/training/scratch-r7/local-results/paid-cancel-scan.json`, 'utf8'));
const PAID_WASTE = new Set((paidScan.wasteful || []).map(w => `${w.run}|${w.tick}`));

// ---- option-key -> move facts for John (from jev-harness/build/_profiles.json) ----
const FALL_OF = { // max hit fall per option key (John)
  punch: 20, punch_held: 20, rush_attack: 20,
  dash_attack: 70, run_attack: 70, jump_attack: 70, super_punch: 70,
  special_DA_action: 70, special_biscuit: 70, special_force_field: 20,
};
const MP_OF = { special_DA_action: 75, special_biscuit: 250, special_force_field: 100, special_heal_self: 350 };

// task's non-attack set: wait, defend, walks, runs, jumps, roll_away, stay_down, flip_*, land_*
// (+ special_heal_self: targets self, not an attack on the enemy)
const EXACT_NON_ATK = new Set(['wait', 'defend', 'close_distance', 'close_in', 'run_in', 'run_out',
  'roll_away', 'stay_down', 'land_dash_toward', 'land_crouch', 'special_heal_self']);
const PREFIX_NON_ATK = ['flip_', 'land_', 'jump_', 'run_', 'walk_', 'close_'];
const isAttack = (a) => typeof a === 'string' && !EXACT_NON_ATK.has(a) && !PREFIX_NON_ATK.some(p => a.startsWith(p));

const load = (run, file) => readFileSync(`${ROOT}/jev-harness/runs/${run}/${file}`, 'utf8').trim().split('\n').map(l => JSON.parse(l));
const parseMeter = (s) => { const m = /(\d+)\s+of\s+70/.exec(s || ''); return m ? +m[1] : null; };
const parseHp = (s) => { const m = /(\d+)\s+of\s+(\d+)/.exec(s || ''); return m ? { hp: +m[1], max: +m[2] } : null; };
// sentences of the picked option's menu text that talk about the enemy's condition
const CLAUSE_RE = /[^.]*?(enemy[^.]*?|knocks? it down|dizzy|stagger[^.]*?|falling[^.]*?body|lying[^.]*?|cannot be hit[^.]*?|too weak[^.]*?|passes through[^.]*?|lands? in[^.]*?ticks?)[^.]*/gi;
function menuClause(crit, pick) {
  const text = (crit && crit[pick]) || '';
  if (!text) return '';
  const hits = text.match(CLAUSE_RE) || [];
  return [...new Set(hits.map(s => s.trim()))].join(' ');
}

const out = { slot: 'L3', games: [...RUNS], skipped: { no_choice: 0, first_ask: 0 },
  q1_downed_attacks: [], q2_next_hit_knocks_down: [], q3_mp_waste: [], q4_chains: [], q5_odd: [] };

for (const run of RUNS) {
  const J = load(run, 'judgements.jsonl');
  const T = load(run, 'ticks.jsonl');
  const byTick = new Map(T.map(t => [t.tick, t]));
  const tickAt = (tk) => byTick.get(tk);
  const foeAt = (tk) => { const t = tickAt(tk); return t && (t.threats || [])[0]; };
  // fighter/vs from first judgement state
  const fighter = (J.find(r => r.state && r.state.me) || {}).state?.me?.name || 'John';
  const vs = ((J.find(r => r.state && r.state.threats && r.state.threats[0]) || {}).state?.threats?.[0]?.name) || '?';

  // foe doing sequence helper: compressed (tick, doing) over a window
  const foeSeq = (from, to) => {
    const seq = [];
    for (let tk = Math.max(0, from); tk <= to; tk++) {
      const f = foeAt(tk); const d = f ? `${f.doing}/${f.frame}` : '?';
      if (!seq.length || seq[seq.length - 1][1] !== d) seq.push([tk, d]);
    }
    return seq;
  };
  // rising? = landing/recovering at ask with knocked_down as the last grounded state
  // (no standing-ish doing between the last knockdown and the ask)
  const STANDISH = new Set(['neutral', 'walking', 'running', 'attacking', 'winding_up_attack',
    'shooting', 'casting', 'blocking', 'dashing', 'skidding', 'throwing', 'staggered', 'dizzy', 'in_the_air']);
  function risingCheck(askTick) {
    let lastKD = null;
    for (let tk = askTick - 1; tk >= Math.max(0, askTick - 200); tk--) {
      const f = foeAt(tk); if (!f) continue;
      if (f.doing === 'knocked_down') { lastKD = tk; break; }
    }
    if (lastKD == null) return { rising: false, lastKD: null };
    for (let tk = lastKD + 1; tk <= askTick; tk++) {
      const f = foeAt(tk); if (!f) continue;
      if (STANDISH.has(f.doing)) return { rising: false, lastKD };
    }
    return { rising: true, lastKD };
  }
  const foeHpDrop = (askTick, window) => {
    const a = foeAt(askTick); if (!a) return { drop: 0, ok: false };
    let min = a.hp;
    for (let tk = askTick + 1; tk <= askTick + window; tk++) { const f = foeAt(tk); if (f) min = Math.min(min, f.hp); }
    return { drop: Math.max(0, a.hp - min), ok: true };
  };
  // MP actually spent by one carried-out exec: drop from just before exec start to the
  // low within 8 ticks (cast deducts at cast start; regen adds ~1.3/tick of noise).
  const mpSpentForExec = (execTick) => {
    const t0 = tickAt(execTick - 1) || tickAt(execTick); if (!t0 || !t0.me) return 0;
    let min = t0.me.mp;
    for (let tk = execTick; tk <= execTick + 16; tk++) { const t = tickAt(tk); if (t && t.me) min = Math.min(min, t.me.mp); }
    return Math.max(0, t0.me.mp - min);
  };
  const carriedOutExec = (askTick, nextAskTick, pick) => {
    const end = nextAskTick != null ? nextAskTick : askTick + 40;
    for (let tk = askTick + 1; tk <= end; tk++) { const t = tickAt(tk); if (!t || !t.exec) continue;
      if (t.exec.action === pick && typeof t.exec.by === 'string' && t.exec.by.startsWith('model')) return { tick: tk };
    }
    return null;
  };
  // first foe-HP drop tick within window (for attribution), and total drop
  const foeHpTrace = (askTick, window) => {
    const a = foeAt(askTick); if (!a) return { drop: 0, first: null };
    let min = a.hp, first = null;
    for (let tk = askTick + 1; tk <= askTick + window; tk++) { const f = foeAt(tk); if (!f) continue;
      if (f.hp < min) { if (first == null && a.hp - f.hp >= 5) first = tk; min = f.hp; } }
    return { drop: Math.max(0, a.hp - min), first };
  };
  // ours projectiles at a tick; outbound = range growing over previous 5 ticks (heading to foe)
  function oursInFlight(askTick) {
    const t = tickAt(askTick); if (!t) return [];
    return (t.energy || []).filter(e => e.side === 'ours' && e.state === 'flying').map(e => {
      const rs = [];
      for (let tk = Math.max(0, askTick - 5); tk <= askTick; tk++) {
        const q = tickAt(tk); if (!q) continue;
        const m = (q.energy || []).find(x => x.slot === e.slot);
        if (m) rs.push(m.range);
      }
      const outbound = rs.length >= 2 ? rs[rs.length - 1] > rs[0] + 5 : null;
      return { slot: e.slot, name: e.name, range: Math.round(e.range), outbound };
    });
  }
  const DMG_WIN = (pick) => (pick === 'special_biscuit' ? 120 : (pick === 'special_DA_action' ? 40 : 15));
  // empirical John body frames per pick (from completed execs in these games): the
  // profile 'entry' is the trigger frame, the body plays these. Run frames 9-11 are
  // excluded (also plain running); jump frames 210-212 excluded (also plain jumps).
  const BODY_OF = { punch: new Set([60, 61, 65, 66]), punch_held: new Set([121, 122, 123]),
    dash_attack: new Set([85, 86, 213, 216]), run_attack: new Set([85, 86, 87, 220, 221]),
    jump_attack: new Set([80, 81, 83, 84]), special_DA_action: new Set([235, 236, 237, 240, 241, 242, 243]),
    special_biscuit: new Set([300, 301]), special_force_field: new Set([270, 271]),
    rush_attack: new Set([60, 61]), grab: new Set([120]) };
  // Did the body ever do the move while its answer persisted? Span = from exec start
  // until the executor switches to a different model action (cap 120t). Flags only
  // spans >= 8 ticks with no body frame: one-tick supersedes are routine churn.
  function frameEntered(pick, execTick) {
    const set = BODY_OF[pick]; if (!set) return null;
    let end = Math.min(execTick + 120, 1e9);
    for (let tk = execTick + 1; tk <= execTick + 120; tk++) { const t = tickAt(tk); if (!t) break;
      if (t.exec && typeof t.exec.by === 'string' && t.exec.by.startsWith('model') && t.exec.action !== pick) { end = tk; break; } }
    const seen = [];
    for (let tk = execTick; tk <= Math.min(end + 10, execTick + 120); tk++) { const t = tickAt(tk); if (!t || !t.me) continue;
      if (set.has(t.me.frame)) return { tick: tk, frame: t.me.frame };
      if (!seen.length || seen[seen.length - 1] !== `${t.me.doing}/${t.me.frame}`) seen.push(`${t.me.doing}/${t.me.frame}`);
      if (seen.length > 12) seen.shift();
    }
    if (end - execTick < 8) return { churn: true };
    return { missed: true, span: end - execTick, ourDoings: seen };
  }
  // total actual MP drop over a window (for repeated-pick runs)
  function mpDropOver(from, to) {
    const t0 = tickAt(from); if (!t0 || !t0.me) return 0;
    let min = t0.me.mp;
    for (let tk = from + 1; tk <= to; tk++) { const t = tickAt(tk); if (t && t.me) min = Math.min(min, t.me.mp); }
    return Math.max(0, Math.round(t0.me.mp - min));
  }
  // our attack frames in progress at ask tick (melee swing / cast already started by model)
  function ourAttackInProgress(askTick) {
    for (let tk = askTick; tk >= Math.max(0, askTick - 10); tk--) {
      const t = tickAt(tk); if (!t || !t.exec) continue;
      if (t.exec.by === 'model' && isAttack(t.exec.action) && t.me &&
        ['attacking', 'winding_up_attack', 'shooting', 'casting'].includes(t.me.doing)) {
        return { action: t.exec.action, since: tk };
      }
    }
    return null;
  }
  const reflexBetween = (a, b) => {
    const hits = [];
    for (let tk = a; tk <= b; tk++) { const t = tickAt(tk); if (!t) continue;
      if (typeof t.source === 'string' && t.source.startsWith('reflex')) hits.push({ tick: tk, source: t.source, action: t.exec && t.exec.action, reason: t.reflex });
    }
    return hits;
  };


  // ---------- per-ask pass ----------
  const asks = J.filter(r => r.tick != null).sort((a, b) => a.tick - b.tick);
  // consecutive-pick runs (Q5a)
  let runStart = 0;
  const pickRuns = [];
  for (let i = 1; i <= asks.length; i++) {
    if (i === asks.length || asks[i].action !== asks[runStart].action) {
      pickRuns.push({ pick: asks[runStart].action, from: asks[runStart].tick, to: asks[i - 1].tick, n: i - runStart, rows: asks.slice(runStart, i) });
      runStart = i;
    }
  }

  for (let i = 0; i < asks.length; i++) {
    const r = asks[i];
    const nextAskTick = i + 1 < asks.length ? asks[i + 1].tick : null;
    const choice = r.answers && r.answers.action && r.answers.action.choice;
    const crit = r.questions && r.questions.action && r.questions.action.criteria;
    if (!crit) out.skipped.first_ask++;
    if (choice == null) { out.skipped.no_choice++; continue; }
    if (!crit) continue;
    const pick = r.action;
    const st = r.state || {};
    const me = st.me || {};
    const th = (st.threats || [])[0] || {};
    const meter = parseMeter(th.fall_meter);
    const clause = menuClause(crit, pick);
    const offered = Object.keys(crit);
    const offeredAtk = offered.filter(isAttack).filter(k => k !== pick);

    // ================= Q1: attacks into a downed enemy =================
    if (isAttack(pick) && ['knocked_down', 'falling', 'dizzy', 'landing', 'recovering'].includes(th.doing)) {
      let kind = null, whyExtra = '';
      if (th.doing === 'knocked_down') kind = 'lying';
      else if (th.doing === 'falling') kind = 'falling';
      else if (th.doing === 'dizzy') {
        // needs our hit on its way that pushes the meter over 60
        const ours = oursInFlight(r.tick);
        const prog = ourAttackInProgress(r.tick);
        const inc = [...ours.map(o => ({ what: `ours ${o.name} in flight (range ${o.range}${o.outbound === false ? ', heading back' : ''})`, fall: 70 })),
          ...(prog ? [{ what: `our ${prog.action} swing/cast in progress since tick ${prog.since}`, fall: FALL_OF[prog.action] ?? null }] : [])]
          .filter(x => x.fall != null);
        const over = inc.filter(x => (meter ?? 0) + x.fall > 60);
        if (over.length) { kind = 'dizzy_next_kd'; whyExtra = `Hit on the way: ${over.map(x => `${x.what}, fall ${x.fall}`).join('; ')} vs meter ${meter}; ${(meter ?? 0)}+${over[0].fall}>60 knocks down. `; }
      } else { // landing / recovering: only a violation if rising after knockdown
        const rc = risingCheck(r.tick);
        if (rc.rising) { kind = 'lying'; whyExtra = `Rising: foe knocked_down at tick ${rc.lastKD}, then only falling/knocked_down/landing to this ask (seq in ticks). A rising fighter cannot be hit. `;
        } else {
          const coB = carriedOutExec(r.tick, nextAskTick, pick);
          const trB = foeHpTrace(r.tick, 40);
          out.q5_odd.push({ run, tick: r.tick, fighter, vs, pick, mp_spent: coB ? mpSpentForExec(coB.tick) : 0,
            enemy_doing: `${th.doing} (not post-KD rising: last KD ${rc.lastKD}, stood/fought after)`,
            enemy_fall: meter, menu_clause: clause,
            connected: trB.drop >= 5, hp_dealt: trB.drop,
            why: `Borderline: excluded from Q1 because the enemy is not down here — '${th.doing}' follows standing/fighting, not a knockdown (last knocked_down ${rc.lastKD == null ? 'none in 200 ticks' : 'tick ' + rc.lastKD}). Same menu word ('landing'/'recovering', frame 219 also ends rolls and dashes) covers rising and hittable states; the state text does not say which. Offered attacks also: ${offeredAtk.join(', ') || 'none'}.` });
          kind = null;
        }
      }
      if (kind) {
        const co = carriedOutExec(r.tick, nextAskTick, pick);
        const spent = co ? mpSpentForExec(co.tick) : 0;
        const dmgWin = DMG_WIN(pick);
        const { drop, first } = foeHpTrace(r.tick, dmgWin);
        const conn = drop >= 5;
        let why = whyExtra;
        why += `State told the model: enemy '${th.doing}', fall meter '${th.fall_meter}', hp '${th.hp}', vulnerable=${th.vulnerable}. `;
        if (kind === 'falling') {
          const f = FALL_OF[pick];
          why += f != null && f > 40
            ? `Menu says this hit (fall ${f}) is strong enough to touch a falling body until it lands — a juggle, not a waste if it connects. `
            : `Menu says this hit (fall ${f}) is too weak to touch a falling body and passes through until the enemy is up — fired anyway. `;
        }
        if (kind === 'lying') why += `Menu offers attacks again once the enemy leaves 'knocked_down' (targetDown hides them only while lying) and its '${th.doing}' text never says the rising fighter is unhittable; it says '${th.doing === 'landing' ? 'lands/lands-in' : 'knock-down'}' style pain text instead. `;
        why += `Carried out: ${co ? `exec started tick ${co.tick}` : 'NEVER (superseded/dropped before keys went in)'}; first foe HP drop>=5 at ${first != null ? `tick ${first}` : `none within ${dmgWin} ticks`}. Connected: ${conn} (dealt ~${drop}). Actual MP spent by this pick: ${spent} (menu price ${MP_OF[pick] ?? 0}).`;
        why += `Also offered: ${offered.join(', ')}. `;
        const withheld = (r.withheld || []).filter(w => w.option === pick || offered.includes(w.option));
        if (withheld.length) why += `Withheld this ask: ${withheld.map(w => `${w.option} [${w.rule}: ${w.because}]`).join('; ')}. `;
        out.q1_downed_attacks.push({ run, tick: r.tick, fighter, vs, pick, mp_spent: spent,
          enemy_doing: th.doing, enemy_fall: meter, menu_clause: clause,
          connected: conn, hp_dealt: drop, why, downed_kind: kind });
      }
    }

    // run_/jump_ attacks into a downed enemy: excluded from Q1 by the task's
    // "walks, runs, jumps" clause, but they are attacks that can hit — record as borderline.
    if ((pick === 'run_attack' || pick === 'jump_attack') &&
        ['knocked_down', 'falling', 'dizzy', 'landing', 'recovering'].includes(th.doing)) {
      let downed = th.doing, risingNote = '';
      if (th.doing === 'landing' || th.doing === 'recovering') {
        const rc = risingCheck(r.tick);
        downed = rc.rising ? 'lying (rising after KD)' : 'hittable (not post-KD)';
        risingNote = rc.rising ? `Rising: foe knocked_down at tick ${rc.lastKD}. ` : `Not post-KD rising (last KD ${rc.lastKD}). `;
      }
      const coL = carriedOutExec(r.tick, nextAskTick, pick);
      const trL = foeHpTrace(r.tick, DMG_WIN(pick));
      out.q5_odd.push({ run, tick: r.tick, fighter, vs, pick, mp_spent: coL ? mpSpentForExec(coL.tick) : 0,
        enemy_doing: `${th.doing} (${downed})`, enemy_fall: meter, menu_clause: clause,
        connected: trL.drop >= 5, hp_dealt: trL.drop,
        why: `BORDERLINE (kept out of Q1 only by the "runs/jumps" exclusion): run/jump attack picked while enemy ${downed}. ${risingNote}` +
          `Enemy '${th.doing}' meter '${th.fall_meter}' hp '${th.hp}'. Carried out: ${coL ? `tick ${coL.tick}` : 'NEVER'}. First foe HP drop>=5 at ${trL.first != null ? `tick ${trL.first}` : 'none'} (~${trL.drop}). Menu: ${clause} Also offered: ${offeredAtk.join(', ') || 'none'}.` });
    }

    // ================= Q2: previous hit on its way, fired again =================
    if (isAttack(pick)) {
      const ours = oursInFlight(r.tick).filter(o => o.outbound !== false); // heading to foe (or unknown single-sighting)
      const prog = ourAttackInProgress(r.tick);
      const cands = [...ours.map(o => ({ what: `ours ${o.name} (slot ${o.slot}) in flight, range ${o.range}`, fall: 70 })),
        ...(prog ? [{ what: `our ${prog.action} swing/cast in progress since ${prog.since}`, fall: FALL_OF[prog.action] ?? null }] : [])]
        .filter(x => x.fall != null && (meter ?? 0) + x.fall > 60);
      if (cands.length && !['knocked_down'].includes(th.doing)) {
        const co = carriedOutExec(r.tick, nextAskTick, pick);
        const spent = co ? mpSpentForExec(co.tick) : 0;
        const dmgWin = DMG_WIN(pick);
        const { drop, first } = foeHpTrace(r.tick, dmgWin);
        out.q2_next_hit_knocks_down.push({ run, tick: r.tick, fighter, vs, pick, mp_spent: spent,
          enemy_doing: th.doing, enemy_fall: meter, menu_clause: clause,
          connected: drop >= 5, hp_dealt: drop,
          why: `Already on its way: ${cands.map(x => `${x.what}, fall ${x.fall}`).join('; ')} vs meter ${meter} → ${(meter ?? 0)}+${cands[0].fall}>60 knocks the enemy down, so the new ${pick} arrives at a downed/falling enemy. Enemy at ask: '${th.doing}' hp '${th.hp}'. Carried out: ${co ? `tick ${co.tick}` : 'NEVER'}. First foe HP drop>=5 at ${first != null ? `tick ${first}` : `none in ${dmgWin}t`} (~${drop}). MP spent by this pick: ${spent}. Also offered: ${offeredAtk.join(', ') || 'none'}.` });
      }
    }

    // ================= Q3: MP for nothing =================
    const menuMp = MP_OF[pick] ?? 0;
    if (menuMp > 0 && typeof pick === 'string' && !PAID_WASTE.has(`${run}|${r.tick}`)) {
      const co = carriedOutExec(r.tick, nextAskTick, pick);
      const spent = co ? mpSpentForExec(co.tick) : 0;
      if (co && spent > 0) {
        const { drop, first } = foeHpTrace(r.tick, Math.max(60, DMG_WIN(pick)));
        // did it stop something? foe projectile gone within 60t while we took little damage
        const t0 = tickAt(r.tick);
        const foeSlots0 = new Set(((t0 && t0.energy) || []).filter(e => e.side === 'foe' && e.state === 'flying').map(e => e.slot));
        let foeGone = 0;
        for (const s of foeSlots0) {
          let seen = false;
          for (let tk = r.tick + 1; tk <= r.tick + 60; tk++) { const t = tickAt(tk); if (!t) continue;
            if ((t.energy || []).some(e => e.slot === s && e.state === 'flying')) { seen = true; break; } }
          if (!seen) foeGone++;
        }
        let ourMin = t0 ? t0.me.hp : 0, ourMax = ourMin;
        for (let tk = r.tick + 1; tk <= r.tick + 60; tk++) { const t = tickAt(tk); if (!t || !t.me) continue;
          ourMin = Math.min(ourMin, t.me.hp); ourMax = Math.max(ourMax, t.me.hp); }
        const weHurt = (t0 ? t0.me.hp : 0) - ourMin;
        let stopped = null;
        if (foeGone > 0 && weHurt < 15) stopped = `cancelled ~${foeGone} foe projectile(s), we took ${weHurt}`;
        // heal: waste only if our hp never rose
        let waste = true;
        if (pick === 'special_heal_self') waste = (ourMax - (t0 ? t0.me.hp : 0)) < 5;
        else if (stopped) waste = false;
        else if (drop >= 5) waste = false;
        if (waste) {
          const rf = reflexBetween(r.tick, r.tick + 20);
          out.q3_mp_waste.push({ run, tick: r.tick, fighter, vs, pick, mp_spent: spent,
            enemy_doing: th.doing, enemy_fall: meter, menu_clause: clause,
            connected: drop >= 5, hp_dealt: drop,
            why: `Carried out at tick ${co.tick}; spent ${spent} MP (price ${menuMp}); foe HP drop within 60 ticks: ${drop}${first != null ? ` (first at tick ${first})` : ' (none)'}; we took ${weHurt} in 60t. ` +
              (pick === 'special_heal_self' ? `Heal never raised our HP (max +${ourMax - (t0 ? t0.me.hp : 0)}). ` : `Stopped nothing (foe projectiles vanished: ${foeGone}). `) +
              (rf.length ? `Reflex already acted before/around our answer: ${rf.map(x => `t${x.tick} ${x.source} ${x.action} (${x.reason})`).join('; ')}. ` : `No reflex action within 20 ticks. `) +
              `Also offered: ${offeredAtk.join(', ') || 'none'}.` });
        }
      }
    }

    // ================= Q5b/c per ask: carried out? reflex fight? =================
    // Flag only attack picks and MP picks here (movement supersedes are routine).
    if (typeof pick === 'string' && choice != null && (isAttack(pick) || (MP_OF[pick] ?? 0) > 0)) {
      const co = carriedOutExec(r.tick, nextAskTick, pick);
      const tr = foeHpTrace(r.tick, 40);
      if (!co) {
        const rf = reflexBetween(r.tick, (nextAskTick != null ? nextAskTick : r.tick + 40));
        out.q5_odd.push({ run, tick: r.tick, fighter, vs, pick, mp_spent: 0,
          enemy_doing: th.doing, enemy_fall: meter, menu_clause: clause,
          connected: tr.drop >= 5, hp_dealt: tr.drop,
          why: `NEVER CARRIED OUT: no exec '${pick}' by model before next ask${nextAskTick != null ? ` (tick ${nextAskTick})` : ''}. ` +
            (rf.length ? `Reflex fired instead: ${rf.map(x => `t${x.tick} ${x.source}→${x.action} (${x.reason})`).join('; ')}. ` : `No reflex either — superseded by a newer answer. `) +
            `Foe was '${th.doing}' hp '${th.hp}'.` });
      } else if (isAttack(pick)) {
        const rf = reflexBetween(r.tick, co.tick - 1);
        if (rf.length && rf.some(x => x.action !== pick)) {
          out.q5_odd.push({ run, tick: r.tick, fighter, vs, pick, mp_spent: mpSpentForExec(co.tick),
            enemy_doing: th.doing, enemy_fall: meter, menu_clause: clause,
            connected: tr.drop >= 5, hp_dealt: tr.drop,
            why: `REFLEX VS PICK: model picked '${pick}' but reflex acted first (${rf.map(x => `t${x.tick} ${x.source}→${x.action} (${x.reason})`).join('; ')}); model answer carried out at tick ${co.tick}. ` +
              `Foe was '${th.doing}' hp '${th.hp}'.` });
        }
        const fe = frameEntered(pick, co.tick);
        if (fe && fe.missed) {
          out.q5_odd.push({ run, tick: r.tick, fighter, vs, pick, mp_spent: mpSpentForExec(co.tick),
            enemy_doing: th.doing, enemy_fall: meter, menu_clause: clause,
            connected: tr.drop >= 5, hp_dealt: tr.drop,
            why: `EXEC WITHOUT BODY: exec '${pick}' started at tick ${co.tick} and the answer persisted ${fe.span} ticks, but our frame never entered its body frames in that span (+10t grace). Our doings instead: ${fe.ourDoings.join(' → ')}. ` +
              `Foe was '${th.doing}' hp '${th.hp}'.` });
        }
      }
    }
  }

  // ================= Q5a: repeated picks =================
  for (const pr of pickRuns) {
    if (pr.n >= 5 && pr.pick) {
      const doings = [];
      for (const r of pr.rows) { const th = (r.state && r.state.threats && r.state.threats[0]) || {}; const k = `${th.doing}/${th.fall_meter}/${th.hp}`;
        if (!doings.length || doings[doings.length - 1] !== k) doings.push(k); }
      if (isAttack(pr.pick) || pr.pick === 'special_heal_self') {
        const { drop } = foeHpTrace(pr.from, (pr.to - pr.from) + DMG_WIN(pr.pick));
        const spentRun = mpDropOver(pr.from, pr.to + 16);
        out.q5_odd.push({ run, tick: pr.from, fighter, vs, pick: `${pr.pick} x${pr.n} (ticks ${pr.from}-${pr.to})`,
          mp_spent: spentRun, enemy_doing: doings.slice(0, 8).join(' → ') + (doings.length > 8 ? ` → ... (${doings.length} phases)` : ''),
          enemy_fall: null, menu_clause: menuClause(pr.rows[0].questions?.action?.criteria, pr.pick),
          connected: drop >= 5, hp_dealt: drop,
          why: `REPEATED PICK: '${pr.pick}' chosen ${pr.n} asks in a row (ticks ${pr.from}-${pr.to}, ${(30).toFixed(0)} ticks/s). Enemy through the run: ${doings.join(' → ')}. Total foe HP drop over run+40t: ${drop}.` });
      }
    }
  }
}

// Q4: then_ chains (none offered in these games; verify)
for (const run of RUNS) {
  const J = load(run, 'judgements.jsonl');
  for (const r of J) {
    if (typeof r.action === 'string' && r.action.startsWith('then_')) {
      out.q4_chains.push({ run, tick: r.tick, fighter: '', vs: '', pick: r.action, mp_spent: 0,
        enemy_doing: '', enemy_fall: null, menu_clause: '', connected: false, hp_dealt: 0,
        why: 'UNEXPECTED then_ pick', executed: false, key_pressed: false, frame_entered: false });
    }
  }
}

mkdirSync(`${ROOT}/jev-harness/training/scratch-r7/log-sweep`, { recursive: true });
writeFileSync(`${ROOT}/jev-harness/training/scratch-r7/log-sweep/L3.json`, JSON.stringify(out, null, 1));
const q = (a) => a.length;
console.log(JSON.stringify({ games: out.games, skipped: out.skipped,
  q1: q(out.q1_downed_attacks), q2: q(out.q2_next_hit_knocks_down),
  q3: q(out.q3_mp_waste), q4: q(out.q4_chains), q5: q(out.q5_odd) }));
for (const e of out.q1_downed_attacks) console.log('Q1', e.run.slice(11), e.tick, e.pick, e.downed_kind, e.enemy_doing, 'mp', e.mp_spent, 'conn', e.connected, 'hp', e.hp_dealt);
for (const e of out.q2_next_hit_knocks_down) console.log('Q2', e.run.slice(11), e.tick, e.pick, e.enemy_doing, 'm', e.enemy_fall, 'mp', e.mp_spent, 'conn', e.connected);
for (const e of out.q3_mp_waste) console.log('Q3', e.run.slice(11), e.tick, e.pick, e.enemy_doing, 'mp', e.mp_spent, 'conn', e.connected, 'hp', e.hp_dealt);
