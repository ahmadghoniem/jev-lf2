// Paid-cancel scan: how often did the model spend MP on a cancel the reflex would have handled?
// Reads 25 games in jev-harness/runs (paired-t5-loop.jsonl, run && status==0).
// Imports harness code ONLY from the frozen worktree C:/LF2-Remastered/jev-harness-paidcancel.
// Run from C:/LF2-Remastered:  node training/scratch-r7/paid_cancel_scan.mjs
// Writes: training/scratch-r7/local-results/paid-cancel-scan.json
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const H = 'file:///C:/LF2-Remastered/jev-harness-paidcancel/src';
const { createReflex } = await import(H + '/executor/reflex.mjs');
const { framesFor, profileFor } = await import(H + '/lf2data/tables.mjs');
const { label } = await import(H + '/state/options.mjs');
const { doing, resetFrameMemory } = await import(H + '/state/arena.mjs');
const { meet } = await import(H + '/lf2data/interactions.mjs');

const ROOT = 'C:/LF2-Remastered';
const BALL_CLASS = { 3000: 'normal', 3005: 'breaker', 3006: 'piercing' };
const classAt = (id, frame) => BALL_CLASS[framesFor(id)?.[frame]?.state] ?? null;
const frameState = (id, frame) => framesFor(id)?.[frame]?.state ?? null;
function spawnCls(id) {
  const fr = framesFor(id);
  if (!fr) return null;
  for (const k of Object.keys(fr).map(Number).sort((a, b) => a - b)) {
    const c = BALL_CLASS[fr[k]?.state];
    if (c) return c;
  }
  return null;
}
// max bdefend from this frame on (mirrors reflex.mjs bdefendOf fallback 16)
function bdefendOf(id, frame) {
  const frames = framesFor(id) ?? {};
  let most = 0, found = false;
  const take = (f) => { for (const i of (f?.itr ?? [])) { if (i.kind === 0 || i.kind === 9) { found = true; most = Math.max(most, i.bdefend ?? 0); } } };
  if (frame != null && frames[frame]) { const ks = Object.keys(frames).map(Number).sort((a, b) => a - b); for (const k of ks) if (k >= frame) take(frames[k]); }
  else for (const f of Object.values(frames)) take(f);
  return found ? most : 16;
}

const FREE_NON_ATTACKS = new Set(['wait', 'defend', 'close_distance', 'close_in', 'run_in', 'run_out', 'roll_away', 'jump_up', 'jump_over', 'jump_back']);
const HELPLESS = new Set(['broken_guard', 'caught', 'frozen', 'burning', 'drinking', 'staggered', 'falling', 'knocked_down', 'dizzy', 'holding_enemy', 'throwing', 'unknown']);
const mpRe = /MP cost (\d+)/;

// ---- option key -> profile move ----
const moveMapCache = new Map();
function optionMoves(fighter) {
  if (moveMapCache.has(fighter)) return moveMapCache.get(fighter);
  const profile = profileFor(fighter);
  const map = {};
  if (profile) {
    const basic = profile.basicAttack;
    for (const m of (profile.moves ?? [])) {
      const l = label(m);
      let nm;
      if (m.kind === 'ranged') nm = (basic && m.entry === basic.entry) ? 'shoot' : (m.category === 'special' ? `special_${l}` : l);
      else if (m.kind === 'melee') nm = (m.category === 'special' ? `special_${l}` : l);
      else nm = `special_${l}`;
      if (!(nm in map)) map[nm] = m;
    }
    if (basic) map['rush_attack'] = basic;
  }
  moveMapCache.set(fighter, map);
  return map;
}

// ---- ours descriptor for meet() ----
function oursFor(move, meId, held) {
  if (!move) return null;
  if (move.name === 'force_field') return { kind: 'field' };
  if (move.name === 'Down_punch') return { kind: 'column' };
  if (move.name === 'Whirlwind') return { kind: 'whirlwind' }; // no engine rule: unsettled
  if (move.name === 'flame' || move.name === 'burn_run' || move.name === 'explosion') return { kind: 'flame' };
  if (move.kind === 'ranged' && (move.spawns ?? []).length) {
    const id = move.spawns[0];
    if (id === 201 || id === 202) return { kind: 'weapon', id };
    if (id === 211) return { kind: 'flame' };
    if (id === 212) return { kind: 'column' };
    return { kind: 'ball', cls: spawnCls(id), id };
  }
  if (move.kind === 'melee' && ((move.damage ?? 0) > 0 || (move.hitDamages ?? []).length)) {
    return { kind: 'strike', effect: move.name === 'burn_run' ? 2 : (move.effect ?? null), by: meId, held: held?.id ?? null };
  }
  return null;
}

function theirsFor(e) {
  if (e.energy) {
    if (e.id === 211) return { kind: 'flame', live: true };
    if (e.id === 212) return { kind: 'column', live: false };
    const cls = classAt(e.id, e.frame);
    if (cls) return { kind: 'ball', cls, id: e.id, live: true };
    return { kind: 'spent', id: e.id, live: false };
  }
  if (frameState(e.id, e.frame) === 1002) return { kind: 'weapon', id: e.id, live: true };
  return { kind: 'deadweapon', id: e.id, live: false };
}
function classLabel(t, e) {
  if (t.kind === 'ball') return `ball:${t.cls}`;
  if (t.kind === 'weapon') return 'thrown weapon';
  if (t.kind === 'flame') return 'flame';
  if (t.kind === 'column') return 'column';
  return `spent/dead (${e.name})`;
}

function groupOf(ours, theirs, offLine) {
  if (!theirs || theirs.kind === 'spent' || theirs.kind === 'deadweapon') return { g: 'x', why: 'incoming already spent' };
  if (theirs.kind !== 'ball' && theirs.kind !== 'weapon' && theirs.kind !== 'flame') return { g: 'x', why: `incoming kind ${theirs.kind}` };
  if (offLine) return { g: 'd', why: 'out of line' };
  if (!ours) return { g: 'd', why: 'utility/wait/defend (no object)' };
  if (ours.kind === 'strike') return { g: 'd', why: 'melee strike (no projectile meeting)' };
  if (ours.kind === 'whirlwind' || ours.kind === 'column' && theirs.kind === 'flame') {
    const m = meet(ours, theirs);
    if (m.ours === 'unsettled') return { g: 'u', why: 'no engine rule', rules: m.rules };
  }
  if (ours.kind !== 'ball' && ours.kind !== 'weapon' && ours.kind !== 'field' && ours.kind !== 'flame' && ours.kind !== 'column')
    return { g: 'd', why: `ours kind ${ours.kind}` };
  const m = meet(ours, theirs);
  const o = m.ours, t = m.theirs;
  if (['sent_back', 'sent_back_homes', 'turned_sent_back'].includes(t)) return { g: 'b', why: t, rules: m.rules };
  if (o === 'goes_on' && t === 'stops') return { g: 'b', why: 'goes through / theirs stops', rules: m.rules };
  if (o === 'stops' && t === 'stops') return { g: 'a', why: 'both stop', rules: m.rules };
  if (o === 'turned_sent_back') return { g: 'c', why: 'ours converted against us (B6)', rules: m.rules };
  if ((o === 'stops' && t === 'goes_on') || t === 'hits_fighter') return { g: 'c', why: t === 'hits_fighter' ? 'hits_fighter' : 'ours stops, theirs goes on', rules: m.rules };
  if (o === 'goes_on' && t === 'goes_on') return { g: 'd', why: 'both pass (no meeting)', rules: m.rules };
  return { g: 'u', why: `unsettled ${o}/${t}`, rules: m.rules };
}

// ---- reflex probe: advance P toward us pace/tick, first k where reflex fires ----
function probe(arena, P, { freeMe = false } = {}) {
  if (!(P.pace > 0)) return { fired: false, diag: 'no_pace' };
  resetFrameMemory();
  const base = freeMe ? { ...arena, me: { ...arena.me, frame: 0, waiting: 0 } } : arena;
  const sgn = Math.sign(P.dx) || 1;
  const advP = (e, k) => (e.slot === P.slot ? {
    ...e,
    gap: e.gap - e.pace * k,
    range: e.range - e.pace * k,
    dx: sgn * (Math.abs(e.dx) - e.pace * k),
    x: e.x - sgn * e.pace * k,
    dz: (e.dz ?? 0) + (e.vz ?? 0) * k,
  } : e);
  const fires = [];
  for (let k = 0; k < 60; k++) {
    if (P.gap - P.pace * k < 0) break;
    // match by slot within P's own array (slots repeat across items/energy); fresh reflex per k like the worked example
    const b = {
      ...base,
      energy: (base.energy ?? []).map((e) => (P.energy ? advP(e, k) : e)),
      items: (base.items ?? []).map((e) => (P.energy ? e : advP(e, k))),
    };
    const o = createReflex()(b);
    if (o) {
      const etaP = (P.range - P.pace * k) / (P.speed || 1e-9);
      let attributed = 'other';
      if (o.kind === 'block_thrown' && o.slot === P.slot) attributed = 'P';
      else if (o.kind === 'lane_dodge') {
        const typeOk = P.energy ? /energy ball/.test(o.reason) : /thrown weapon|star/.test(o.reason);
        if (typeOk && Math.abs((o.eta ?? etaP) - etaP) <= 6) attributed = 'P';
        else if (/a throw on our line/.test(o.reason)) attributed = 'thrower';
      }
      fires.push({ k, kind: o.kind, reason: o.reason, eta: o.eta ?? null, worn: /guard worn/.test(o.reason || ''), attributed });
    }
  }
  if (fires.length) {
    const first = fires[0];
    const firstP = fires.find((f) => f.attributed === 'P') ?? null;
    const breaker = fires.find((f) => f.worn && (!firstP || f.k < firstP.k)) ?? null;
    return { fired: true, ...first, first, fires: fires.length, firstP, guardBreaksFirst: !!breaker };
  }
  // diagnose the null
  const etaP0 = P.range / (P.speed || 1e-9);
  const arrDz = (P.dz ?? 0) + (P.vz ?? 0) * etaP0;
  const d = doing(freeMe ? { ...arena.me, frame: 0, waiting: 0 } : arena.me, arena.held ?? null);
  let diag = 'no_fire_unknown';
  if ((P.speed ?? 0) <= 0) diag = 'motionless';
  else if (Math.abs(arrDz) > 25) diag = 'off_line';
  else if (HELPLESS.has(d)) diag = `me_helpless:${d}`;
  else if (d !== 'neutral' && d !== 'walking' && d !== 'blocking') diag = `me_busy:${d}`;
  return { fired: false, diag, meDoing: d, arrDz: +arrDz.toFixed(1) };
}

// ---- tick-log follower ----
const FREE_DOING = new Set(['neutral', 'walking', 'running', 'blocking']);
function busyUntil(tickRows, T) {
  for (let t = T; t <= T + 60; t++) {
    const r = tickRows.get(t);
    if (r?.me && FREE_DOING.has(r.me.doing)) return t;
  }
  return T + 61;
}
function follow(tickRows, T, slot, isEnergy, pName, choiceKey) {
  const W = 90;
  const all = [];
  const arr = isEnergy ? 'energy' : 'items';
  for (let t = T; t <= T + W; t++) {
    const r = tickRows.get(t);
    if (!r) continue;
    const hit = (r[arr] ?? []).find((e) => e.slot === slot);
    if (hit) all.push({ t, name: hit.name, range: hit.range, state: hit.state, side: hit.side, closing: hit.closing, hp: r.me?.hp });
  }
  if (!all.length) return { outcome: 'absent_from_log', seen: 0 };
  // leading foe segment (same object, same side); a later same-slot object is a reuse, not a flip
  const foe = [];
  for (const s of all) { if (s.side === 'foe') foe.push(s); else break; }
  const rest = all.slice(foe.length);
  const flipRow = rest.length && foe.length && rest[0].side === 'ours' && rest[0].name === foe[0].name && rest[0].t - foe[foe.length - 1].t <= 1 ? rest[0] : null;
  const first = foe.length ? foe[0] : all[0];
  const foeLast = foe.length ? foe[foe.length - 1] : null;
  // tight HP window around P's resolution: sibling volley hits outside it don't count against P
  const hpBaseT = foeLast ? Math.max(first.t, foeLast.t - 3) : first.t;
  const hpBaseRow = tickRows.get(hpBaseT);
  const hpBase = hpBaseRow?.me?.hp ?? first.hp;
  const endT = Math.min((foeLast?.t ?? first.t) + 8, T + W);
  let minHp = hpBase;
  for (let t = hpBaseT; t <= endT; t++) { const r = tickRows.get(t); if (r?.me && Number.isFinite(r.me.hp)) minHp = Math.min(minHp, r.me.hp); }
  const hpDrop = (hpBase != null && minHp != null) ? Math.max(0, hpBase - minHp) : null;
  const HURT = new Set(['staggered', 'falling', 'knocked_down', 'dizzy', 'burning', 'frozen', 'caught']);
  let hurt = false;
  if (foeLast) for (let t = foeLast.t; t <= Math.min(foeLast.t + 6, T + W); t++) {
    const d = tickRows.get(t)?.me?.doing;
    if (HURT.has(d)) { hurt = true; break; }
  }
  // our spawned objects appearing after T
  const oursSpawn = [];
  const before = new Set();
  {
    const r0 = tickRows.get(T);
    if (r0) for (const e of [...(r0.items ?? []), ...(r0.energy ?? [])]) if (e.side === 'ours') before.add(e.slot);
  }
  const oursSeen = new Set();
  for (let t = T + 1; t <= Math.min(T + 30, T + W); t++) {
    const r = tickRows.get(t);
    if (!r) continue;
    for (const e of [...(r.items ?? []), ...(r.energy ?? [])]) {
      if (e.side === 'ours' && !before.has(e.slot) && !oursSeen.has(e.slot)) { oursSeen.add(e.slot); oursSpawn.push({ slot: e.slot, name: e.name, firstT: t }); }
    }
  }
  const oursFirstT = oursSpawn.length ? Math.min(...oursSpawn.map((o) => o.firstT)) : null;
  const oursLate = foeLast && oursFirstT != null && oursFirstT > foeLast.t + 1;
  // when our pick actually executed (model action in the tick log)
  let execTick = null;
  if (choiceKey) {
    for (let t = T; t <= T + W; t++) {
      const r = tickRows.get(t);
      if (r?.exec?.by === 'model' && r.exec?.action === choiceKey) { execTick = t; break; }
    }
  }
  // reflex acts in window
  const winEnd = Math.min((foeLast?.t ?? first.t) + 5, T + W);
  let reflexActs = 0, reflexFirst = null, reflexBefore = 0;
  for (let t = T; t <= winEnd; t++) {
    const r = tickRows.get(t);
    if (r && r.source === 'reflex' && (r.reflexKind === 'lane_dodge' || r.reflexKind === 'block_thrown')) {
      reflexActs++; if (reflexFirst == null) reflexFirst = t;
      if (execTick != null && t < execTick) reflexBefore++;
    }
  }
  let outcome;
  if (flipRow) outcome = 'turned_back';
  else if (!foe.length) outcome = 'absent_from_log';
  else if (foeLast.t < T + W) {
    if (foeLast.range > 100) outcome = oursSpawn.length && !oursLate ? 'cancelled_midflight' : 'vanished_far';
    else if (hpDrop >= 15 && hurt) outcome = 'hit_us';
    else if (hpDrop >= 15) outcome = 'hp_drop_unattributed';
    else outcome = 'stopped_near_us';
  } else {
    outcome = foeLast.closing === false ? 'passed_us' : 'still_closing';
  }
  return {
    outcome, seen: all.length, firstT: first.t, lastT: foeLast?.t ?? first.t,
    lastRange: foeLast ? Math.round(foeLast.range) : null, lastState: foeLast?.state ?? null,
    hpDrop, hurt, reflexActs, reflexFirst, reflexBefore, oursSpawn, oursFirstT, oursLate: !!oursLate, execTick,
  };
}
function agrees(group, outcome, theirsKind) {
  if (outcome === 'hp_drop_unattributed') return 'partial';
  if (group === 'a') {
    // W3: a knocked-out star/arrow joins the hitter's side, so turned_back AGREES when theirs is a weapon
    if (['cancelled_midflight', 'stopped_near_us'].includes(outcome)) return 'agree';
    if (outcome === 'turned_back' && theirsKind === 'weapon') return 'agree';
    if (['vanished_far', 'turned_back'].includes(outcome)) return 'partial';
    return 'disagree';
  }
  if (group === 'b') {
    if (['turned_back', 'cancelled_midflight', 'stopped_near_us'].includes(outcome)) return 'agree';
    if (outcome === 'vanished_far') return 'partial';
    return 'disagree';
  }
  if (group === 'c') {
    if (['hit_us', 'passed_us', 'still_closing'].includes(outcome)) return 'agree';
    if (['stopped_near_us', 'vanished_far'].includes(outcome)) return 'partial';
    return 'disagree';
  }
  return 'n/a';
}

// ================= main =================
const manifest = readFileSync(`${ROOT}/jev-harness/runs/paired-t5-loop.jsonl`, 'utf8').trim().split('\n').map(JSON.parse);
const games = manifest.filter((r) => r.run && r.status === 0);
console.log(`games: ${games.length}`);

const incomingAsks = [];   // Q1 rows
const paidPicks = [];      // Q2/Q3 rows
const baseline = [];       // Q4 rows
const runTicks = new Map();

for (const g of games) {
  const run = g.run;
  const J = readFileSync(`${ROOT}/jev-harness/runs/${run}/judgements.jsonl`, 'utf8').trim().split('\n').map(JSON.parse);
  const T = readFileSync(`${ROOT}/jev-harness/runs/${run}/ticks.jsonl`, 'utf8').trim().split('\n').map(JSON.parse);
  const byTick = new Map(T.map((r) => [r.tick, r]));
  runTicks.set(run, byTick);
  const moves = optionMoves(g.fighter);
  for (const r of J) {
    const arena = r.arena;
    if (!arena) continue;
    const incE = (arena.energy ?? []).filter((e) => e.hostile && e.closing).map((e) => ({ ...e, energy: true }));
    const incI = (arena.items ?? []).filter((e) => e.hostile && e.closing).map((e) => ({ ...e, energy: false }));
    const inc = [...incE, ...incI];
    if (!inc.length) continue;
    const live = inc.filter((e) => theirsFor(e).live);
    // nearest LIVE threat first; fall back to nearest overall (spent puff) -> group x
    const P = ([...live].sort((a, b) => a.gap - b.gap)[0]) ?? ([...inc].sort((a, b) => a.gap - b.gap)[0]);
    const th = theirsFor(P);
    const choice = r.answers?.action?.choice ?? null;
    const crit = choice ? (r.questions?.action?.criteria?.[choice] ?? null) : null;
    const mp = crit ? (+(mpRe.exec(String(crit))?.[1] ?? 0)) : 0;
    const move = choice ? (moves[choice] ?? null) : null;
    const row = {
      run, tick: r.tick, fighter: arena.me?.name ?? g.fighter, vs: g.vs,
      choice, mp, moveName: move?.name ?? null, moveKind: move?.kind ?? null,
      pSlot: P.slot, pName: P.name, pId: P.id, pFrame: P.frame,
      pGap: Math.round(P.gap), pPace: +P.pace?.toFixed?.(2),
      pClass: classLabel(th, P), pKind: th.kind, pCls: th.cls ?? null, pLive: th.live,
      nInc: inc.length,
      meMp: arena.me?.mp ?? null, meGuard: arena.me?.guard ?? null,
      meDoing: null, group: null, groupWhy: null, rules: [],
      probeA: null, probeB: null, handled: false, handledHow: null,
      log: null, agree: 'n/a',
    };
    try { row.meDoing = doing(arena.me, arena.held ?? null); } catch { row.meDoing = '?'; }
    incomingAsks.push(row);

    const isPaid = choice && (mp > 0 || move?.kind === 'ranged');
    if (isPaid && choice) {
      const ours = oursFor(move, arena.me?.id, arena.held ?? null);
      const etaP = (P.speed > 0) ? P.range / P.speed : Infinity;
      const arrDz = (P.dz ?? 0) + (P.vz ?? 0) * etaP;
      const offLine = P.speed > 0 && Math.abs(arrDz) > 25;
      const gr = groupOf(ours, th, offLine);
      row.group = gr.g; row.groupWhy = gr.why; row.rules = gr.rules ?? [];
      row.oursKind = ours?.kind ?? null; row.oursCls = ours?.cls ?? null;
      row.arrDz = Number.isFinite(arrDz) ? +arrDz.toFixed(1) : null;
      if (gr.g !== 'x' && th.live) {
        row.probeA = probe(arena, P, { freeMe: false });
        let hP = row.probeA.firstP ?? null;
        if (!hP && !HELPLESS.has(row.meDoing)) {
          row.probeB = probe(arena, P, { freeMe: true });
          if (row.probeB.firstP) {
            // conservative recovery check: busyUntil from the log includes this pick's own execution
            const need = r.tick + row.probeB.firstP.k;
            const bu = busyUntil(byTick, r.tick);
            if (bu <= need - 1) hP = { ...row.probeB.firstP, viaFreeMe: true, busyUntil: bu };
            else row.tooLate = { busyUntil: bu, neededBy: need };
          }
        }
        if (hP) {
          row.handled = true;
          row.handledK = hP.k; row.handledViaFreeMe = !!hP.viaFreeMe;
          row.handledHow = `${hP.kind}${hP.worn ? ' (guard worn: block breaks)' : ''}${hP.viaFreeMe ? ` [me busy at ask, free by tick ${hP.busyUntil}]` : ''}${row.probeA.guardBreaksFirst || row.probeB?.guardBreaksFirst ? ' [earlier worn block breaks guard]' : ''} at k=${hP.k}`;
        } else if (row.probeA.fired || row.probeB?.fired) {
          const f = row.probeA.first ?? row.probeB.first;
          row.handledHow = `${f.kind} (other cause) at k=${f.k}`;
        }
      }
      row.log = follow(byTick, r.tick, P.slot, P.energy, P.name, choice);
      row.agree = agrees(gr.g, row.log.outcome, th.kind);
      paidPicks.push(row);
    } else if (choice && FREE_NON_ATTACKS.has(choice)) {
      row.log = follow(byTick, r.tick, P.slot, P.energy, P.name, choice);
      if (th.live && gr0live(th)) {
        row.probeA = probe(arena, P, { freeMe: false });
        let hF = row.probeA.firstP ?? null;
        if (!hF && !HELPLESS.has(row.meDoing)) {
          row.probeB = probe(arena, P, { freeMe: true });
          if (row.probeB.firstP) {
            const need = r.tick + row.probeB.firstP.k;
            const bu = busyUntil(byTick, r.tick);
            if (bu <= need - 1) hF = { ...row.probeB.firstP, viaFreeMe: true, busyUntil: bu };
            else row.tooLate = { busyUntil: bu, neededBy: need };
          }
        }
        if (hF) { row.handled = true; row.handledHow = `${hF.kind}${hF.viaFreeMe ? ` [me busy at ask, free by tick ${hF.busyUntil}]` : ''} at k=${hF.k}`; }
        else if (row.probeA.first || row.probeB?.first) {
          const f = row.probeA.first ?? row.probeB.first;
          row.handledHow = `${f.kind} (other cause) at k=${f.k}`;
        }
      }
      baseline.push(row);
    } else if (!choice && th.live) {
      // auxiliary baseline: ask missed (no answer in time) -> the model did nothing; pure reflex handling
      row.log = follow(byTick, r.tick, P.slot, P.energy, P.name, null);
      row.probeA = probe(arena, P, { freeMe: false });
      let hM = row.probeA.firstP ?? null;
      if (!hM && !HELPLESS.has(row.meDoing)) {
        row.probeB = probe(arena, P, { freeMe: true });
        if (row.probeB.firstP) {
          const need = r.tick + row.probeB.firstP.k;
          const bu = busyUntil(byTick, r.tick);
          if (bu <= need - 1) hM = { ...row.probeB.firstP, viaFreeMe: true, busyUntil: bu };
          else row.tooLate = { busyUntil: bu, neededBy: need };
        }
      }
      if (hM) { row.handled = true; row.handledHow = `${hM.kind}${hM.viaFreeMe ? ` [me busy at ask, free by tick ${hM.busyUntil}]` : ''} at k=${hM.k}`; }
      else if (row.probeA.fired || row.probeB?.fired) {
        const f = row.probeA.first ?? row.probeB.first;
        row.handledHow = `${f.kind} (other cause) at k=${f.k}`;
      }
      row.miss = true;
      baseline.push(row);
    }
  }
}
function gr0live(th) { return th.kind === 'ball' || th.kind === 'weapon' || th.kind === 'flame'; }

// ---- Q5: what the MP cost us ----
const wasteful = paidPicks.filter((r) => r.group === 'a' && r.handled && r.pLive && r.mp > 0);
let totalWastedMp = 0;
for (const w of wasteful) totalWastedMp += w.mp;
// later asks per run for the 90-tick deprivation check
const asksByRun = new Map();
for (const r of incomingAsks) {
  if (!asksByRun.has(r.run)) asksByRun.set(r.run, []);
  asksByRun.get(r.run).push(r);
}
for (const rows of asksByRun.values()) rows.sort((a, b) => a.tick - b.tick);
let deprived = 0;
const depriveDetail = [];
for (const w of wasteful) {
  const rows = (asksByRun.get(w.run) ?? []).filter((r) => r.tick > w.tick && r.tick <= w.tick + 90);
  // need criteria + mp of those later asks: reload minimal info from file
  const J = readFileSync(`${ROOT}/jev-harness/runs/${w.run}/judgements.jsonl`, 'utf8').trim().split('\n').map(JSON.parse);
  const byTickJ = new Map(J.map((r) => [r.tick, r]));
  const missed = [];
  for (const rr of rows) {
    const jr = byTickJ.get(rr.tick);
    if (!jr?.arena) continue;
    const mpNow = jr.arena.me?.mp ?? 0;
    const crit = jr.questions?.action?.criteria ?? {};
    for (const [k, text] of Object.entries(crit)) {
      if (!k.startsWith('special_')) continue;
      const cost = +(mpRe.exec(String(text))?.[1] ?? 0);
      if (cost > mpNow && cost <= mpNow + w.mp) missed.push({ tick: rr.tick, option: k, cost, mpNow });
    }
  }
  // dedupe to first occurrence per option
  const seenOpt = new Set();
  const uniq = missed.filter((m) => (seenOpt.has(m.option) ? false : (seenOpt.add(m.option), true)));
  w.deprivedBy = uniq;
  if (uniq.length) { deprived++; depriveDetail.push({ run: w.run, tick: w.tick, pick: w.choice, mp: w.mp, missed: uniq }); }
}
const top5 = [...wasteful].sort((a, b) => b.mp - a.mp || a.pGap - b.pGap).slice(0, 5);

// ---- assemble + write JSON ----
mkdirSync(`${ROOT}/jev-harness/training/scratch-r7/local-results`, { recursive: true });
const summary = {
  games: games.length,
  q1: {
    totalIncomingAsks: incomingAsks.length,
    live: incomingAsks.filter((r) => r.pLive).length,
    dead: incomingAsks.filter((r) => !r.pLive).length,
    perRunLive: games.map((g) => ({
      run: g.run, fighter: g.fighter, vs: g.vs,
      live: incomingAsks.filter((r) => r.run === g.run && r.pLive).length,
      dead: incomingAsks.filter((r) => r.run === g.run && !r.pLive).length,
    })),
  },
  q2paid: {
    total: paidPicks.length,
    byGroup: Object.fromEntries(['a', 'b', 'c', 'd', 'u', 'x'].map((g) => [g, {
      n: paidPicks.filter((r) => r.group === g).length,
      mp: paidPicks.filter((r) => r.group === g).reduce((s, r) => s + (r.mp || 0), 0),
    }])),
  },
  q3probe: {
    handled: paidPicks.filter((r) => r.handled).length,
  },
  q4base: { n: baseline.length },
  q5: { wastefulPicks: wasteful.length, totalWastedMp, deprived, top5: top5.map((r) => ({ run: r.run, tick: r.tick })) },
};
const out = {
  meta: {
    games: games.map((g) => ({ run: g.run, fighter: g.fighter, vs: g.vs })),
    command: 'node training/scratch-r7/paid_cancel_scan.mjs   (run from C:/LF2-Remastered)',
    code: 'C:/LF2-Remastered/jev-harness-paidcancel (frozen worktree) + C:/LF2-Remastered/jev-harness/training/scratch-r7/paid_cancel_scan.mjs',
  },
  summary,
  q1: {
    perRun: games.map((g) => ({ run: g.run, fighter: g.fighter, vs: g.vs, n: incomingAsks.filter((r) => r.run === g.run).length })),
    perFighter: [...new Set(incomingAsks.map((r) => r.fighter))].map((f) => ({ fighter: f, n: incomingAsks.filter((r) => r.fighter === f).length })),
    perClass: [...new Set(incomingAsks.map((r) => r.pClass))].map((c) => ({ class: c, n: incomingAsks.filter((r) => r.pClass === c).length })),
  },
  paid: paidPicks,
  baseline,
  wasteful: wasteful.map((w) => ({
    run: w.run, tick: w.tick, fighter: w.fighter, vs: w.vs, choice: w.choice, mp: w.mp,
    incoming: `${w.pName} (slot ${w.pSlot}, ${w.pClass}, gap ${w.pGap})`,
    probe: w.handledHow, probeA: w.probeA, probeB: w.probeB,
    log: w.log, agree: w.agree, deprivedBy: w.deprivedBy,
  })),
  deprivedCount: deprived,
  top5: top5.map((r) => ({
    run: r.run, tick: r.tick, fighter: r.fighter, vs: r.vs, choice: r.choice, mp: r.mp,
    incoming: `${r.pName} (slot ${r.pSlot}, ${r.pClass}, gap ${r.pGap})`,
    probe: r.handledHow, log: r.log, deprivedBy: r.deprivedBy,
  })),
};
writeFileSync(`${ROOT}/jev-harness/training/scratch-r7/local-results/paid-cancel-scan.json`, JSON.stringify(out, null, 1));
console.log(JSON.stringify(summary, null, 1));

// ---- stdout tables ----
const cnt = (arr, f) => arr.filter(f).length;
console.log('\n== Q1 incoming asks: total', incomingAsks.length, 'live', cnt(incomingAsks, (r) => r.pLive), 'spent/dead', cnt(incomingAsks, (r) => !r.pLive));
console.log('per class:'); for (const c of out.q1.perClass) console.log(' ', c.class, c.n);
console.log('per fighter:'); for (const c of out.q1.perFighter) console.log(' ', c.fighter, c.n);
console.log('\n== Q2 paid picks:', paidPicks.length);
for (const g of ['a', 'b', 'c', 'd', 'u', 'x']) {
  const rows = paidPicks.filter((r) => r.group === g);
  console.log(` group ${g}: n=${rows.length} mp=${rows.reduce((s, r) => s + r.mp, 0)}`);
}
console.log('log agreement (paid, live, grouped a/b/c):');
for (const g of ['a', 'b', 'c']) {
  const rows = paidPicks.filter((r) => r.group === g && r.pLive);
  console.log(` ${g}:`, ['agree', 'partial', 'disagree', 'n/a'].map((a) => `${a}=${cnt(rows, (r) => r.agree === a)}`).join(' '), `n=${rows.length}`);
}
console.log('\n== Q3 probe on paid picks (live only):');
{
  const rows = paidPicks.filter((r) => r.pLive && r.group !== 'x');
  const h = rows.filter((r) => r.handled);
  console.log(' handled(attributed to P):', h.length, 'of', rows.length);
  console.log('  by dodge:', cnt(h, (r) => /lane_dodge/.test(r.handledHow)), 'by block:', cnt(h, (r) => /block_thrown/.test(r.handledHow)),
    'worn/breaks:', cnt(h, (r) => /worn/.test(r.handledHow)),
    'guard breaks first:', cnt(h, (r) => /earlier worn block/.test(r.handledHow)),
    'firm (free at ask):', cnt(h, (r) => !/busy at ask/.test(r.handledHow)),
    'via free-me (busy at ask, recovered in time):', cnt(h, (r) => /busy at ask/.test(r.handledHow)));
  console.log('  fired but other cause:', cnt(rows, (r) => !r.handled && /other cause/.test(r.handledHow || '')),
    '| too late (busy past handling moment):', cnt(rows, (r) => !!r.tooLate && !r.handled));
  const nh = rows.filter((r) => !r.handled && !/other cause/.test(r.handledHow || ''));
  const diags = {};
  for (const r of nh) {
    const d = r.tooLate ? `tooLate:busyUntil${r.tooLate.busyUntil}_need${r.tooLate.neededBy}`
      : ((r.probeB && !r.probeB.fired ? 'B:' + r.probeB.diag : null) ?? ('A:' + (r.probeA?.diag ?? r.probeA?.kind ?? 'none')));
    diags[d] = (diags[d] ?? 0) + 1;
  }
  console.log(' not handled diags:', JSON.stringify(diags));
  console.log(' oursLate (ours spawned after foe gone):', cnt(rows, (r) => r.log?.oursLate), '| execTick found:', cnt(rows, (r) => r.log?.execTick != null));
}
console.log('\n== Q4 baseline: free non-attack picks (task set):', cnt(baseline, (r) => !r.miss));
{
  const live = baseline.filter((r) => r.pLive && !r.miss);
  console.log(' (task set is empty: the model never picked wait/defend/close_*/jump_*/roll_away/run_* under fire)');
  const aux = baseline.filter((r) => r.miss);
  console.log(' auxiliary baseline = missed asks (no answer, model did nothing):', aux.length);
  const h = aux.filter((r) => r.handled);
  const acted = aux.filter((r) => (r.log?.reflexActs ?? 0) > 0);
  const hp = aux.map((r) => r.log?.hpDrop ?? 0);
  console.log('  probe handled:', h.length, 'of', aux.length, '| reflex acted in log:', acted.length,
    'mean hpDrop:', (hp.reduce((a, b) => a + b, 0) / Math.max(1, hp.length)).toFixed(1),
    'hpDrop>=15:', cnt(aux, (r) => (r.log?.hpDrop ?? 0) >= 15));
  const ph = aux.filter((r) => r.handled);
  console.log('  probe-said-handled:', ph.length, 'of which reflex acted:', cnt(ph, (r) => (r.log?.reflexActs ?? 0) > 0),
    'hit (hpDrop>=15):', cnt(ph, (r) => (r.log?.hpDrop ?? 0) >= 15));
}
console.log('\n== Q5 waste: picks', wasteful.length, 'MP', totalWastedMp, 'deprived within 90 ticks:', deprived);
for (const t of top5) console.log(` ${t.run} tick ${t.tick} ${t.fighter} ${t.choice} mp${t.mp} vs ${t.pName} gap${t.pGap} :: ${t.handledHow} :: log ${t.log?.outcome} hpDrop ${t.log?.hpDrop} exec@${t.log?.execTick} oursLate=${t.log?.oursLate} reflexBefore=${t.log?.reflexBefore}`);
