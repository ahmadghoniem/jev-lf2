// L5 log sweep: attacks into downed enemies, next-hit KDs, MP waste, then_ chains, oddities.
// Reads saved logs only. No games, no server.
// Run from jev-harness/ (tables.mjs reads build/ relative to cwd):
//   cd jev-harness && node training/scratch-r7/log-sweep/L5.mjs

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { framesFor } from '../../../src/lf2data/tables.mjs';
import { nextWindow, findLink } from '../../../src/lf2data/frames.mjs';

const OUT = 'C:/LF2-Remastered/jev-harness/training/scratch-r7/log-sweep/L5.json';
const SCAN = 'C:/LF2-Remastered/jev-harness/training/scratch-r7/local-results/paid-cancel-scan.json';
const RUN_DIR = 'C:/LF2-Remastered/jev-harness/runs';

const RUNS = ['2026-12-05T08-54-13', '2026-12-05T08-55-48', '2026-12-05T08-57-22'];

// Anything but these (plus then_ is an attack; throw_* deal damage) counts as an attack.
const NON_ATTACK = new Set([
  'wait', 'defend', 'run_in', 'run_out', 'close_in', 'close_distance',
  'jump_back', 'jump_up', 'jump_over', 'roll_away', 'stay_down', 'flip_up',
  'land_roll', 'land_dash_away', 'land_dash_toward', 'grab',
]);
const isAttack = (p) => !NON_ATTACK.has(p);
const ATTACK_DOINGS = new Set(['attacking', 'winding_up_attack', 'shooting', 'casting']);

const num = (s) => {
  const m = /(\d+)\s*of\s*(\d+)/.exec(s ?? '');
  return m ? { n: +m[1], of: +m[2] } : { n: null, of: null };
};
const mpCostOf = (text) => {
  const m = /MP cost (\d+)/.exec(text ?? '');
  return m ? +m[1] : 0;
};
// The menu clause about the enemy's condition: prefer the "On the enemy as it is now" sentence.
function menuClause(text) {
  if (!text) return '';
  const out = [];
  const onIt = /On the enemy as it is now[^.]*\./.exec(text);
  if (onIt) out.push(onIt[0]);
  const pats = [
    /The enemy is (lying on the ground|falling|dizzy)[^.]*\./,
    /The enemy cannot be hit[^.]*\./,
    /The enemy can't act[^.]*\./,
    /It recovers before you get there[^.]*\./,
    /stays dizzy[^.]*\./,
  ];
  for (const p of pats) {
    const m = p.exec(text);
    if (m && !out.includes(m[0])) out.push(m[0]);
    if (out.length >= 3) break;
  }
  return out.join(' ');
}

let PROFILES = null;
try { PROFILES = JSON.parse(readFileSync('build/_profiles.json', 'utf8')); } catch { PROFILES = {}; }
// max fall of the move behind an option; punch/basic (20-25) and Davis ball (20) can't juggle.
function maxFallOf(fighter, pick) {
  const P = PROFILES?.[String(fighter ?? '').toLowerCase()];
  if (!P) return null;
  let name = pick.replace(/^special_/, '');
  let mv = null;
  if (pick === 'rush_attack' || pick === 'punch') mv = P.basicAttack;
  else if (pick.startsWith('then_')) {
    const w = pick.slice(5).replace(/2$/, '').replace(/3$/, '');
    const map = { blast: 'blast', jump_sword: 'jump_sword_Da', dash_sword: 'dash_sword', many_punch: 'many_punch', singlong: 'singlong', jumphit: 'jumphit', run_attack: 'run_attack', ball2: 'ball1' };
    mv = P.moves.find((m) => m.name === (map[w] ?? w)) ?? null;
  } else mv = P.moves.find((m) => m.name === name) ?? null;
  if (!mv) return null;
  const falls = (mv.hitFalls?.length ? mv.hitFalls : [mv.fall ?? 20]).filter((f) => f != null);
  return Math.max(...falls);
}
const canJuggle = (fighter, pick) => {
  const f = maxFallOf(fighter, pick);
  return f == null ? null : f > 40;
};

const load = (run) => ({
  manifest: JSON.parse(readFileSync(`${RUN_DIR}/${run}/manifest.json`, 'utf8')),
  judge: readFileSync(`${RUN_DIR}/${run}/judgements.jsonl`, 'utf8').trim().split('\n').map((l) => JSON.parse(l)),
  ticks: readFileSync(`${RUN_DIR}/${run}/ticks.jsonl`, 'utf8').trim().split('\n').map((l) => JSON.parse(l)),
});

// 79 pure cancels the reflex would have handled: leave out of Q3.
const scan = JSON.parse(readFileSync(SCAN, 'utf8'));
const WASTEFUL = new Set((scan.wasteful ?? []).map((w) => `${w.run}:${w.tick}`));

const result = {
  slot: 'L5', games: RUNS, skipped: { no_choice: 0, first_ask: 0 },
  q1_downed_attacks: [], q2_next_hit_knocks_down: [], q3_mp_waste: [], q4_chains: [], q5_odd: [],
};

for (const run of RUNS) {
  const { manifest, judge, ticks } = load(run);
  const fighter = manifest.character ?? manifest.fighter ?? '?';
  const vs = manifest.vs ?? '?';
  const byTick = new Map(ticks.map((r) => [r.tick, r]));
  const tickRow = (t) => byTick.get(t) ?? null;

  const answered = [];
  for (const j of judge) {
    const crit = j.questions?.action?.criteria;
    if (!crit) { result.skipped.first_ask++; continue; }
    const pick = j.answers?.action?.choice;
    if (!pick) { result.skipped.no_choice++; continue; }
    answered.push({ j, pick, crit });
  }
  // rows with no choice but WITH criteria (missed asks after the first): count too.
  for (const j of judge) {
    if (j.questions?.action?.criteria && !j.answers?.action?.choice) result.skipped.no_choice++;
  }

  const st0 = (j) => j.state?.threats?.[0] ?? {};
  const arenaOf = (j) => j.arena ?? {};
  const oursOut = (j) => {
    const a = arenaOf(j);
    if ((a.ownEnergy ?? []).length > 0) return true;
    const tr = tickRow(j.tick);
    if (!tr) return false;
    if ((tr.energy ?? []).some((e) => e.side === 'ours')) return true;
    if ((tr.items ?? []).some((e) => e.inFlight && e.side === 'ours')) return true;
    if (ATTACK_DOINGS.has(tr.me?.doing)) return true;
    return false;
  };
  const enemyHpAt = (tick, fb) => {
    const r = tickRow(tick);
    const h = r?.threats?.[0]?.hp;
    return typeof h === 'number' ? h : fb;
  };
  const minEnemyHp = (from, span) => {
    let m = Infinity;
    for (let t = from + 1; t <= from + span; t++) {
      const h = tickRow(t)?.threats?.[0]?.hp;
      if (typeof h === 'number') m = Math.min(m, h);
    }
    return m;
  };
  const enemyDoingAt = (tick) => tickRow(tick)?.threats?.[0]?.doing ?? null;
  const kdWithin = (from, span) => {
    for (let t = from + 1; t <= from + span; t++) if (enemyDoingAt(t) === 'knocked_down') return t;
    return null;
  };
  const firstDrop = (hpAsk, from, span) => {
    if (!Number.isFinite(hpAsk)) return null;
    for (let t = from + 1; t <= from + span; t++) {
      const h = tickRow(t)?.threats?.[0]?.hp;
      if (typeof h === 'number' && h < hpAsk) return { tick: t, doing: enemyDoingAt(t) };
    }
    return null;
  };
  const execTickFor = (pick, from, span = 60) => {
    for (let t = from + 1; t <= from + span; t++) {
      const r = tickRow(t);
      if (r?.exec?.action === pick) {
        // walk back to the start of this exec (ids turn over while one action runs on)
        let s = t;
        const id = r.exec?.id;
        while (s - 1 >= 1) {
          const p = tickRow(s - 1);
          if (!p || p.exec?.id !== id || p.exec?.action !== pick) break;
          s--;
        }
        return { tick: t, start: s };
      }
    }
    return null;
  };
  const exTick = (e) => (e == null ? null : e.tick);
  // End of this pick's segment: first tick a different action takes over (exec ids turn over even
  // while the same action keeps running, so compare action names), cap +40.
  const segEnd = (ex, pick, cap = 40) => {
    for (let t = ex + 1; t <= ex + cap; t++) {
      const r = tickRow(t);
      if (!r || (r.exec?.action !== pick && r.exec?.action != null)) return t;
    }
    return ex + cap;
  };
  // Attribute an enemy HP drop to this pick: drop after exec, inside its segment, while hittable
  // (falling counts only if the move can juggle, fall over 40). Lying/rising bodies can't be hit.
  const attribute = (fighter, pick, ex, hpAsk, oursOutFlag) => {
    if (ex == null || !Number.isFinite(hpAsk)) return { mine: false, hp: 0, drop: null, note: ex == null ? 'pick never executed' : 'no baseline' };
    const ext = ex?.tick ?? ex;
    const hpEx = enemyHpAt(ext, hpAsk);
    const end = segEnd(ext, pick);
    let drop = null, m = hpEx;
    for (let t = ext + 1; t <= end; t++) {
      const h = tickRow(t)?.threats?.[0]?.hp;
      if (typeof h !== 'number') continue;
      if (h < hpEx && !drop) drop = { tick: t, doing: enemyDoingAt(t), amount: hpEx - h };
      m = Math.min(m, h);
    }
    if (!drop) return { mine: false, hp: 0, drop: null, note: 'no enemy HP drop inside this pick\u2019s segment' };
    const j = canJuggle(fighter, pick);
    if (drop.doing === 'knocked_down' || drop.doing === 'landing')
      return { mine: false, hp: 0, drop, note: 'drop while enemy still down: from an earlier in-flight hit, not this pick' };
    if (drop.doing === 'falling' && j === false)
      return { mine: false, hp: 0, drop, note: `drop while falling but ${pick} is too weak to juggle (fall ${maxFallOf(fighter, pick)}): from an earlier hit` };
    if (drop.doing === 'falling' && j == null)
      return { mine: true, hp: hpEx - m, drop, note: 'drop while falling, juggle ability unknown for this move' };
    return { mine: true, hp: hpEx - m, drop,
      note: oursOutFlag ? 'drop after exec while hittable: credited to this pick, though an earlier in-flight hit could share credit' : 'drop after exec while hittable: this pick\u2019s hit' };
  };
  const mpSpentFor = (askTick, info) => {
    if (info == null) return { spent: 0, repick: false, start: null };
    if (info.start <= askTick) return { spent: 0, repick: true, start: info.start };
    const beforeRow = tickRow(info.start - 1) ?? tickRow(info.start);
    const id = tickRow(info.start)?.exec?.id;
    const mpBefore = beforeRow?.me?.mp;
    let m = mpBefore;
    for (let t = info.start; t <= info.start + 30; t++) {
      const r = tickRow(t);
      if (!r || (id != null && r.exec?.id !== id)) break;
      if (typeof r.me?.mp === 'number') m = Math.min(m, r.me.mp);
    }
    if (typeof mpBefore !== 'number' || typeof m !== 'number') return { spent: 0, repick: false, start: info.start };
    return { spent: Math.max(0, mpBefore - m), repick: false, start: info.start };
  };
  const isRising = (j) => {
    // landing right after lying (frame 219) = getting up, can't be hit.
    // landing from a jump (frame 215) can be hit.
    const tr = tickRow(j.tick);
    if (st0(j).doing !== 'landing') return false;
    const fr = arenaOf(j).threats?.[0]?.frame ?? tr?.threats?.[0]?.frame;
    if (fr === 219) return true;
    for (let t = j.tick - 1; t >= Math.max(1, j.tick - 6); t--) {
      if (enemyDoingAt(t) === 'knocked_down') return true;
      if (enemyDoingAt(t) === 'landing') continue;
      break;
    }
    return false;
  };
  const base = (j, pick) => {
    const s = st0(j);
    const tr = tickRow(j.tick);
    const clause = menuClause(j.questions.action.criteria[pick]);
    const keys = Object.keys(j.questions.action.criteria);
    return {
      run, tick: j.tick, fighter, vs, pick,
      mp_spent: 0, enemy_doing: s.doing ?? '?', enemy_fall: s.fall_meter ?? '?',
      menu_clause: clause, connected: false, hp_dealt: 0, why: '',
      _offered_attacks: keys.filter((k) => k !== pick && isAttack(k)),
      _offered_other: keys.filter((k) => k !== pick && !isAttack(k)),
      _enemy_hp_ask: enemyHpAt(j.tick, parseInt(num(s.hp).n ?? NaN)),
      _st: s, _tr: tr,
    };
  };

  // ---- Q1: attacks into a downed enemy ----
  for (const { j, pick } of answered) {
    if (!isAttack(pick)) continue;
    const s = st0(j);
    let kind = null;
    if (s.doing === 'knocked_down') kind = 'lying';
    else if (s.doing === 'landing' && isRising(j)) kind = 'lying'; // rising after lying
    else if (s.doing === 'falling') kind = 'falling';
    else if (s.doing === 'dizzy' && oursOut(j) && kdWithin(j.tick, 40) != null) kind = 'dizzy_next_kd';
    if (!kind) continue;
    const it = base(j, pick);
    it.downed_kind = kind;
    const hpAsk = it._enemy_hp_ask;
    const ex = execTickFor(pick, j.tick, 40);
    const mp = mpSpentFor(j.tick, ex);
    it.mp_spent = mp.spent;
    const attr = attribute(fighter, pick, ex, hpAsk, oursOut(j));
    it.connected = attr.mine;
    it.hp_dealt = attr.mine ? attr.hp : 0;
    const execNote = ex == null ? 'never shown in exec within 40 ticks (superseded: picked but never fired)'
      : mp.repick ? `re-pick of the same ${pick} already running since tick ${mp.start} (its MP was paid when it started)` : `fresh exec from tick ${ex.tick} (started ${mp.start})`;
    const dropNote = attr.drop ? `first segment HP drop at tick ${attr.drop.tick} while enemy ${attr.drop.doing} (${attr.note})` : attr.note;
    const acts = it._offered_attacks, other = it._offered_other;
    const kdT = kind === 'dizzy_next_kd' ? kdWithin(j.tick, 40) : null;
    it.why =
      `state: enemy ${s.doing}${kind === 'lying' && s.doing === 'landing' ? ' (rising: getting-up frames after lying)' : ''}, ` +
      `fall ${s.fall_meter}, vulnerable ${s.vulnerable}, hp ${s.hp}` +
      (kind === 'dizzy_next_kd' ? `; ours already on the way (ownEnergy/attack frames), enemy down at tick ${kdT}, so the in-flight hit did the KD` : '') +
      `; menu: "${it.menu_clause || '(no enemy-condition clause)'}"` +
      `; ${execNote}; ${dropNote}` +
      (!it.connected ? ' (this pick dealt nothing: whiffed into a body that cannot be hit, or never fired)' : '') +
      `; else offered: attacks [${acts.join(', ') || 'none'}], other [${other.join(', ') || 'none'}]` +
      `; missing/misleading: the ask names the enemy's state but gives no hit-timing vs the lying/rising window, and downFact names only knocked_down/in_the_air, so a rising (landing) enemy reads like a hittable one; ` +
      `the student copy strips the learned knock-down teaching, so only the per-option "On the enemy as it is now" sentence carries the consequence.`;
    delete it._offered_attacks; delete it._offered_other; delete it._enemy_hp_ask; delete it._st; delete it._tr;
    result.q1_downed_attacks.push(it);
  }

  // ---- Q2: previous hit on its way that KDs, model fires again ----
  for (const { j, pick } of answered) {
    if (!isAttack(pick)) continue;
    const s = st0(j);
    if (s.doing === 'knocked_down' || (s.doing === 'landing' && isRising(j))) continue; // already down: Q1's turf
    if (!oursOut(j)) continue;
    const kdT = kdWithin(j.tick, 30);
    if (kdT == null) continue;
    const hpAsk = enemyHpAt(j.tick, parseInt(num(s.hp).n ?? NaN));
    const ex2 = execTickFor(pick, j.tick, 40);
    const attr2 = attribute(fighter, pick, ex2, hpAsk, true);
    if (attr2.mine) continue; // the new attack connected (juggle/follow-up): not a wasted re-fire
    const it = base(j, pick);
    const mp2 = mpSpentFor(j.tick, ex2);
    it.mp_spent = mp2.spent;
    it.connected = false; it.hp_dealt = 0;
    const fallNow = num(s.fall_meter).n ?? 0;
    const pickFall = maxFallOf(fighter, pick);
    it._execNote = ex2 == null ? 'picked but never executed (a later answer superseded it before the keys went in)'
      : mp2.repick ? `re-pick of the same ${pick} already running since tick ${mp2.start}` : `fresh exec from tick ${ex2.tick} (started ${mp2.start})`;
    it.why =
      `at ask tick ${j.tick} our ball/swing already out (ownEnergy ${(arenaOf(j).ownEnergy ?? []).length}, ` +
      `me doing ${tickRow(j.tick)?.me?.doing}), enemy fall ${s.fall_meter}` +
      (pickFall != null ? `, this pick adds up to ${pickFall} (meter ${fallNow}+${pickFall}=${fallNow + pickFall}${fallNow + pickFall > 60 ? ', over 60' : ''})` : '') + '; ' +
      `${it._execNote}; ` +
      `enemy down at tick ${kdT} from the earlier hit while the new ${pick} dealt nothing itself` +
      (attr2.drop ? ` (a nearby HP drop at tick ${attr2.drop.tick} while ${attr2.drop.doing}: ${attr2.note})` : '') +
      (() => { delete it._execNote; return ''; })() +
      `; menu: "${it.menu_clause || '(no enemy-condition clause)'}"` +
      `; the ask says nothing about our own projectile being mid-flight, so the model cannot tell its re-fire is redundant.`;
    delete it._offered_attacks; delete it._offered_other; delete it._enemy_hp_ask; delete it._st; delete it._tr;
    result.q2_next_hit_knocks_down.push(it);
  }

  // ---- Q3: MP for nothing ----
  for (const { j, pick } of answered) {
    if (WASTEFUL.has(`${run}:${j.tick}`)) continue;
    const ex = execTickFor(pick, j.tick, 60);
    if (ex == null) continue;
    const { spent } = mpSpentFor(j.tick, ex);
    if (spent <= 0) continue;
    const s = st0(j);
    const hpAsk = enemyHpAt(ex.tick, enemyHpAt(j.tick, parseInt(num(s.hp).n ?? NaN)));
    let m = Infinity;
    for (let t = ex.tick + 1; t <= ex.tick + 60; t++) {
      const h = tickRow(t)?.threats?.[0]?.hp;
      if (typeof h === 'number') m = Math.min(m, h);
    }
    const dealt = Number.isFinite(hpAsk) && m !== Infinity ? Math.max(0, hpAsk - m) : 0;
    // hostile projectile neutralized? hostile energy at exec, gone within 60, and it never touched us.
    const hostAt = (tickRow(ex.tick)?.energy ?? []).filter((e) => e.hostile).length;
    let hostGone = false;
    if (hostAt > 0) {
      const meHp0 = tickRow(ex.tick)?.me?.hp;
      let meDrop = 0, goneTick = null;
      for (let t = ex.tick + 1; t <= ex.tick + 60; t++) {
        const r = tickRow(t);
        if (!r) continue;
        if ((r.energy ?? []).filter((e) => e.hostile).length === 0 && goneTick == null) goneTick = t;
        if (typeof r.me?.hp === 'number' && typeof meHp0 === 'number') meDrop = Math.max(meDrop, meHp0 - r.me.hp);
      }
      hostGone = goneTick != null && meDrop <= 0;
    }
    if (dealt > 0 || hostGone) continue;
    const it = base(j, pick);
    it.mp_spent = spent; it.connected = false; it.hp_dealt = 0;
    let reflexNote = 'reflex did not act between ask and exec';
    for (let t = j.tick + 1; t <= ex; t++) {
      const r = tickRow(t);
      if (r?.source === 'reflex') { reflexNote = `reflex acted first at tick ${t} (${r.reflex ?? r.exec?.by}) before exec at ${ex.tick}`; break; }
    }
    it.why =
      `exec at tick ${ex.tick} (started ${ex.start}), MP ${spent} actually spent; no enemy HP drop within 60 ticks after exec, no hostile projectile cleared; ` +
      `${reflexNote}; danger at ask: ${JSON.stringify(s ? (j.state?.danger ?? []) : [])}` +
      `; menu: "${it.menu_clause || '(no enemy-condition clause)'}"` +
      (it.enemy_doing === 'knocked_down' || (it.enemy_doing === 'landing' && isRising(j)) ? '; fired at a body that cannot be hit' : '');
    delete it._offered_attacks; delete it._offered_other; delete it._enemy_hp_ask; delete it._st; delete it._tr;
    result.q3_mp_waste.push(it);
  }

  // ---- Q4: then_ chains ----
  let framesCache = null;
  for (const { j, pick } of answered) {
    if (!pick.startsWith('then_')) continue;
    const it = base(j, pick);
    const want = pick.slice('then_'.length);
    const a = arenaOf(j);
    if (!framesCache) framesCache = new Map();
    if (!framesCache.has(a.me?.id)) { try { framesCache.set(a.me.id, framesFor(a.me.id)); } catch { framesCache.set(a.me.id, null); } }
    const frames = framesCache.get(a.me?.id);
    let target = null, winInfo = '';
    if (frames) {
      const win = nextWindow(frames, a.me?.frame, a.me?.waiting ?? 0);
      if (!win) winInfo = 'no follow-up window open at ask (nextWindow null)';
      else {
        const link = findLink(frames, win, want);
        if (!link) winInfo = `window open but '${want}' not among its links`;
        else { target = link.to; winInfo = `link to frame ${link.to}`; }
      }
    } else winInfo = 'no frame data for me.id';
    let executed = false, key = false, entered = false;
    const seenFrames = [];
    for (let t = j.tick + 1; t <= j.tick + 15; t++) {
      const r = tickRow(t);
      if (!r) continue;
      if (r.exec?.action === pick) {
        executed = true;
        if ((r.pressed ?? []).length > 0) key = true;
      }
      if (target != null && r.me?.frame === target) entered = true;
      if (seenFrames.length < 8) seenFrames.push(`${r.me?.frame}/${r.me?.doing}`);
    }
    it.executed = executed; it.key_pressed = key; it.frame_entered = entered;
    const ex = execTickFor(pick, j.tick, 15);
    it.mp_spent = mpSpentFor(j.tick, ex).spent;
    const attr4 = attribute(fighter, pick, ex, it._enemy_hp_ask, false);
    it.hp_dealt = attr4.mine ? attr4.hp : 0;
    it.connected = attr4.mine;
    it.why = `${winInfo}; exec ${executed ? `shown at tick ${ex.tick}` : 'never shown in 15 ticks'}` +
      `${executed && !key ? '; no tap key pressed while it ran' : ''}` +
      `${executed && key && !entered && target != null ? `; keys went in but frame ${target} never showed (frames: ${seenFrames.join(' ')})` : ''}` +
      `; menu: "${it.menu_clause || '(no clause)'}"`;
    delete it._offered_attacks; delete it._offered_other; delete it._enemy_hp_ask; delete it._st; delete it._tr;
    result.q4_chains.push(it);
  }

  // ---- Q5a: repeats (same pick >=4 answered asks in a row) ----
  let runStart = 0;
  for (let i = 1; i <= answered.length; i++) {
    if (i < answered.length && answered[i].pick === answered[runStart].pick) continue;
    const len = i - runStart;
    if (len >= 4) {
      const slice = answered.slice(runStart, i);
      const first = slice[0];
      const it = base(first.j, first.pick);
      const hps = slice.map(({ j: jj }) => {
        const h = enemyHpAt(jj.tick, NaN);
        return Number.isFinite(h) ? h : null;
      }).filter((h) => h != null);
      it.hp_dealt = hps.length >= 2 ? Math.max(0, hps[0] - Math.min(...hps)) : 0;
      it.connected = it.hp_dealt > 0;
      { const seen = new Set(); let tot = 0;
        for (const { j: jj, pick: p } of slice) {
          const info = execTickFor(p, jj.tick, 40);
          const mp = mpSpentFor(jj.tick, info);
          if (info && !seen.has(info.start)) { seen.add(info.start); tot += mp.spent; }
        }
        it.mp_spent = tot; }
      it.enemy_doing = slice.map(({ j: jj }) => `${jj.tick}:${st0(jj).doing}`).join(' ');
      it.why = `picked ${len} answered asks in a row (ticks ${slice[0].j.tick}-${slice[slice.length - 1].j.tick}); ` +
        `enemy through the run: ${slice.map(({ j: jj }) => st0(jj).doing).join('>')}; ` +
        `${it.connected ? `enemy HP fell ${it.hp_dealt} across the run` : 'no enemy HP fall across the run'}`;
      delete it._offered_attacks; delete it._offered_other; delete it._enemy_hp_ask; delete it._st; delete it._tr;
      result.q5_odd.push(it);
    }
    runStart = i;
  }
  // ---- Q5b: picks never carried out; Q5c: reflex fought the pick ----
  for (const { j, pick } of answered) {
    const ex = execTickFor(pick, j.tick, 60);
    if (ex == null) {
      const it = base(j, pick);
      it.mp_spent = 0;
      const hpAsk = it._enemy_hp_ask;
      const m = minEnemyHp(j.tick, 40);
      it.hp_dealt = Number.isFinite(hpAsk) && m !== Infinity ? Math.max(0, hpAsk - m) : 0;
      it.connected = it.hp_dealt > 0;
      it.why = `never shown in exec within 60 ticks (menu offered [${Object.keys(j.questions.action.criteria).join(', ')}]); ` +
        `likely superseded by a later answer (asks every ~7 ticks) or overruled by the reflex; ` +
        `menu: "${it.menu_clause || '(no clause)'}"`;
      delete it._offered_attacks; delete it._offered_other; delete it._enemy_hp_ask; delete it._st; delete it._tr;
      result.q5_odd.push(it);
      continue;
    }
    let reflexRow = null;
    for (let t = j.tick + 1; t <= Math.min(ex.tick - 1, j.tick + 10); t++) {
      const r = tickRow(t);
      if (r?.source === 'reflex' && r.exec?.action !== pick) { reflexRow = r; break; }
    }
    const lateExec = ex.tick - j.tick > 15;
    if (reflexRow && lateExec) {
      const it = base(j, pick);
      it.mp_spent = mpSpentFor(j.tick, ex).spent;
      const hpAsk = it._enemy_hp_ask;
      const m = minEnemyHp(j.tick, 40);
      it.hp_dealt = Number.isFinite(hpAsk) && m !== Infinity ? Math.max(0, hpAsk - m) : 0;
      it.connected = it.hp_dealt > 0;
      it.why = `reflex fired at tick ${reflexRow.tick} (${reflexRow.reflex ?? reflexRow.exec?.by}) and the pick only ran at tick ${ex.tick}; ` +
        `the reflex handled something before the answer was carried out`;
      delete it._offered_attacks; delete it._offered_other; delete it._enemy_hp_ask; delete it._st; delete it._tr;
      result.q5_odd.push(it);
    }
  }
}

mkdirSync('C:/LF2-Remastered/jev-harness/training/scratch-r7/log-sweep', { recursive: true });
writeFileSync(OUT, JSON.stringify(result, null, 1));
const count = (arr, run) => arr.filter((x) => x.run === run).length;
for (const run of RUNS) {
  console.log(run, 'q1:', count(result.q1_downed_attacks, run),
    'q2:', count(result.q2_next_hit_knocks_down, run),
    'q3:', count(result.q3_mp_waste, run),
    'q4:', count(result.q4_chains, run),
    'q5:', count(result.q5_odd, run));
}
console.log('skipped:', JSON.stringify(result.skipped));
console.log('wrote', OUT);
