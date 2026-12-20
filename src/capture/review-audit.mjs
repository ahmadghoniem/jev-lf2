import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readJsonl } from '../cli.mjs';
import { resolveMoveName } from '../executor/hitlog.mjs';
import { runValidity } from '../telemetry/log.mjs';
import { readSavedRow } from '../lf2data/saved-runs.mjs';
import { framesFor, idFor, profileFor, index } from '../lf2data/tables.mjs';

const catalogs = new Map();
const frameId = new Map(index.map((x) => [x.id, x.character]));
const frames = (name) => framesFor(idFor(name)) ?? {};

function catalog(name) {
  if (!catalogs.has(name)) {
    const f = frames(name);
    const moves = (profileFor(name)?.moves ?? []).map((move) => {
      const chain = new Set();
      for (let k = move.entry; k > 0 && k < 999 && f[k] && !chain.has(k); k = Math.abs(f[k].next ?? 0)) chain.add(k);
      if (move.category === 'special') for (const k of Object.keys(f).map(Number)) {
        if (resolveMoveName({ id: idFor(name), frame: k }) === move.name) chain.add(k);
      }
      const spawns = [...new Set([...(move.spawns ?? []), ...[...chain].flatMap((k) => (f[k]?.opoint ?? []).map((o) => o.oid))])];
      return { ...move, chain, spawns };
    });
    catalogs.set(name, moves);
  }
  return catalogs.get(name);
}

function moveAt(name, entity, previous) {
  if (!entity) return null;
  const f = frames(name)[entity.frame];
  if (!f || /picking|rowing|crouch|landing|lying|falling|defend/.test(f.name ?? '')) return null;
  const choices = catalog(name).filter((m) => m.chain.has(entity.frame));
  if (entity.activeMove) return choices.find((m) => m.name === entity.activeMove) ?? null;
  return choices.find((m) => m.entry === entity.frame)
    ?? choices.find((m) => m.chain.has(previous?.frame)) ?? choices[0] ?? null;
}

export function poseName(name, entity, previous) {
  return entity?.activeMove ?? moveAt(name, entity, previous)?.name ?? frames(name)[entity?.frame]?.name ?? null;
}

function startAt(name, entity, previous, previousName = name) {
  const m = moveAt(name, entity, previous);
  if (!m || (name === previousName && entity.frame === previous?.frame)) return null;
  if (entity.frame === m.entry || (name === previousName && !m.chain.has(previous?.frame) && [...m.chain].indexOf(entity.frame) < 3)) return m;
  return null;
}

const keySet = (t) => (t.keys ?? []).slice().sort().join('+');
const objList = (t) => [...(t.energy ?? []), ...(t.items ?? []), ...(t.walls ?? [])];
const foeY = (t, f) => f.y ?? (t.me?.y != null && f.dy != null ? t.me.y + f.dy : null);
const faces = (t, dx) => dx === 0 || (t.me.facing === 'right') === (dx > 0);
const ownHit = (t, h) => h.owner === t.me?.slot || h.hitter === t.me?.slot;
const incoming = (t) => (t.hits ?? []).filter((h) => h.victim === t.me?.slot && h.hp > 0 && h.kind !== 'heal');
const stateOf = (name, entity) => frames(name)[entity?.frame]?.state;
const canTurn = (t) => ['neutral', 'walking', 'running', 'blocking'].includes(t.me?.doing)
  && moveAt(t.form, t.me)?.category !== 'special';
const canGuard = (t) => t?.me && [0, 1, 7].includes(stateOf(t.form, t.me));
const liveObject = (o) => o.alive !== false && (o.hp == null || o.hp > 0);
const selfHeal = (m) => m?.effect === 'heal_self';
const nearest = (t) => (t.threats ?? []).slice().sort((a, b) => Math.hypot(a.dx, a.dz) - Math.hypot(b.dx, b.dz))[0];
const compact = (m) => m && { name: m.name, entry: m.entry, kind: m.kind, reach: m.hitReach ?? m.reach, travel: m.travel, range: m.range,
  spawns: m.spawns, startupTicks: m.startupTicks, hitTicks: m.hitTicks, speed: m.speed };
const objectId = new Map(index.filter((r) => r.type !== 0).map((r) => [r.character, r.id]));
const actionMove = (name, action) => catalog(name).find((m) => action === `special_${m.name}` || action === m.name || action?.startsWith(`then_${m.name}_`) || action === `then_${m.name}`);
const takeDamage = (t, p, slot) => {
  const a = p?.me?.slot === slot ? p.me : p?.threats?.find((f) => f.slot === slot);
  const b = t.me?.slot === slot ? t.me : t.threats?.find((f) => f.slot === slot);
  return a && b && a.hp > b.hp;
};

export function loadReview(dir) {
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  const judgements = readJsonl(join(dir, 'judgements.jsonl')).map((j) => readSavedRow(j, manifest.character));
  const byAsk = new Map(judgements.map((j) => [j.tick, j]));
  const forms = judgements.filter((j) => j.arena?.me?.name).sort((a, b) => a.tick - b.tick);
  let name = manifest.character, formIndex = 0, turnedFrom = null;
  const ticks = readJsonl(join(dir, 'ticks.jsonl')).map((r) => {
    while (forms[formIndex]?.tick <= r.tick) name = forms[formIndex++].arena.me.name;
    const marker = r.me?.turnedFrom ?? null;
    const nextForm = forms[formIndex]?.arena.me;
    if (r.me?.name || r.me?.id != null) name = r.me.name ?? frameId.get(r.me.id) ?? name;
    else if (r.me && marker !== turnedFrom && nextForm && (nextForm.turnedFrom ?? null) === marker) name = nextForm.name;
    else if (r.me && nextForm && nextForm.name !== name && !frames(name)[r.me.frame] && frames(nextForm.name)[r.me.frame]) name = nextForm.name;
    const formUncertain = r.me && !r.me.name && r.me.id == null && nextForm && nextForm.name !== name;
    if (r.me) turnedFrom = marker;
    return { ...readSavedRow(r, name), ...(r.me && { form: name }), ...(formUncertain && { formUncertain: true }) };
  });
  const byTick = new Map(ticks.map((t) => [t.tick, t]));
  const notes = readJsonl(join(dir, 'notes.jsonl'));
  const arrivals = new Map(), active = new Map();
  for (const j of judgements) {
    const arrival = j.arrivalTick ?? ticks.find((t) => t.t >= j.t)?.tick;
    if (arrival != null) arrivals.set(arrival, [...(arrivals.get(arrival) ?? []), j.tick]);
    const applied = j.dispositions?.find((d) => d.status === 'applied');
    if (applied) active.set(j.tick, applied.tick);
  }
  for (const t of ticks) if (t.askedAt != null && !active.has(t.askedAt)) active.set(t.askedAt, t.tick);
  return { manifest, valid: manifest.valid ?? runValidity(ticks), ticks, judgements, notes, byTick, byAsk, arrivals, active };
}

function dangers(t) {
  return [
    ...objList(t).filter((o) => liveObject(o) && (o.hostile || (o.field && o.side !== 'ours' && Math.abs(o.dx) <= 80))),
    ...(t.threats ?? []).filter((f) => {
      const m = moveAt(f.name, f);
      if (!m && !/attack|shooting/.test(f.doing)) return false;
      if (m?.kind === 'utility' && m.effect !== 'grab' && !m.shield) return false;
      const reach = m?.kind === 'ranged' ? (m.range ?? 500) : (m?.hitReach ?? m?.reach ?? 100) + (m?.travel ?? 0) + 40;
      return Math.abs(f.dx) <= reach && Math.abs(f.dz) <= 35 && (!f.facing || (f.facing === 'left') === (f.dx > 0));
    }),
  ];
}

function holdVictim(t) {
  if (!t.me) return null;
  if ('caughtSlot' in t.me) return (t.threats ?? []).find((f) => f.slot === t.me.caughtSlot) ?? null;
  if (stateOf(t.form, t.me) !== 9) return null;
  return t.threats?.find((f) => stateOf(f.name, f) === 10 && Math.abs(f.dx) <= 90 && Math.abs(f.dz) <= 20);
}

export function auditReview(data) {
  const { ticks, judgements, manifest, notes, byAsk } = data;
  const moments = [], attempts = new Map(), executions = new Map(), starts = [], usage = new Map();
  const get = (action) => {
    if (!usage.has(action)) usage.set(action, { action, offers: 0, picks: 0, starts: 0, hits: 0, damagingStarts: 0, short_mp: 0, new_answer: 0, keyExecutions: 0 });
    return usage.get(action);
  };
  const flag = (kind, cause, lo, hi, evidence, score = 1) => {
    moments.push({ kind, cause, lo, hi, evidence, score });
  };
  for (const j of judgements) {
    for (const action of Object.keys(j.criteria?.action ?? {})) get(action).offers++;
    if (j.action) get(j.action).picks++;
  }
  const episodes = new Map();
  function episode(kind, cause, t, evidence, gap = 0) {
    const key = `${kind}|${cause}`;
    const p = episodes.get(key);
    if (p && t.tick <= p.hi + gap + 1) { p.hi = t.tick; p.evidence.last = evidence; p.score++; }
    else { const m = { kind, cause, lo: t.tick, hi: t.tick, evidence: { first: evidence, last: evidence }, score: 1 }; episodes.set(key, m); moments.push(m); }
  }
  let hold = null, recentFlips = [], lastDirection, lastLoss = -Infinity, lastLanding = null;
  const attacks = [], executed = new Set(), unassignedHits = [], receiptHitsByMove = new Map(), objectTracks = [], liveObjects = new Map();
  for (let i = 0; i < ticks.length; i++) {
    const t = ticks[i], p = ticks[i - 1];
    if (!t.me || t.observed === false) continue;
    const playing = !t.phase || t.phase === 'fight';
    const f = nearest(t), danger = playing ? dangers(t) : [];
    const move = playing ? startAt(t.form, t.me, p?.me, p?.form)
      ?? (t.activeExecution != null && t.castStartTick === t.tick ? moveAt(t.form, t.me, p?.me) : null) : null;
    const target = t.threats?.find((f) => f.slot === t.exec?.target) ?? f;
    const state = { action: t.action, askedAt: t.askedAt, keys: t.keys, frame: t.me.frame, facing: t.me.facing, idle: t.idle, did: t.did, source: t.source, target, activeMove: t.activeMove, moveTriggeredBy: t.moveTriggeredBy, menuWindow: t.menuWindow, askSuppressed: t.askSuppressed, phase: t.phase };
    if (t.exec && !executions.has(t.exec.id)) executions.set(t.exec.id, { ...t.exec, tick: t.tick, askedAt: t.askedAt });
    if (t.exec && t.keys?.length && !executed.has(t.exec.id)) { executed.add(t.exec.id); get(t.exec.action).keyExecutions++; }
    const loggedStarts = [];
    for (const e of t.attackEvents ?? []) {
      if (e.event === 'attempt') attempts.set(e.id, { ...e, exec: t.exec?.id, events: [] });
      const a = attempts.get(e.id);
      if (!a) continue;
      a.events.push(e);
      if (e.event === 'started') { a.start = t.tick; loggedStarts.push(a); }
      if (e.event === 'end') {
        a.reason = e.reason;
        if (['short_mp', 'new_answer'].includes(e.reason)) get(a.action)[e.reason]++;
        if (e.reason === 'short_mp') flag('short_mp', a.action, a.tick, t.tick, { attempt: a, mp: t.me.mp });
      }
    }
    for (const d of t.drops ?? []) {
      const action = d.action ?? byAsk.get(d.askedAt)?.action;
      if (action && ['short_mp', 'new_answer'].includes(d.why)) get(action)[d.why]++;
    }
    const prior = p?.exec;
    const matches = (action) => action === move?.name || action === `special_${move?.name}` || (action?.startsWith('then_') && action.slice(5) === move?.name);
    const moveExec = matches(prior?.action) ? prior : matches(t.exec?.action) ? t.exec : null;
    const started = loggedStarts.length ? loggedStarts.map((a) => ({ action: a.action, attempt: a.id, exec: t.activeExecution ?? a.exec, move: compact(actionMove(t.form, a.action) ?? moveAt(t.form, t.me, p?.me)) }))
      : move ? [{ action: moveExec?.action ?? (move.category === 'special' ? `special_${move.name}` : move.name), exec: t.activeExecution ?? moveExec?.id, move: compact(move), observed: true, executionUnconfirmed: t.activeExecution == null && !moveExec }] : [];
    if (holdVictim(t) && !holdVictim(p ?? {})) started.push({ action: 'grab', exec: prior?.action === 'grab' ? prior.id : undefined, observed: true });
    if (t.landing && t.landing !== 'none' && t.landing !== p?.landing && t.keys?.length) started.push({ action: t.landing, exec: t.exec?.id, observed: true });
    for (const s of started) {
      const a = { ...s, tick: t.tick, form: t.form, frame: t.me.frame, target: target?.slot, dx: target?.dx, dz: target?.dz, hits: [], objects: [] };
      starts.push(a);
      if (get(s.action).offers || get(s.action).picks) get(s.action).starts++;
      if (s.move?.kind === 'melee' || s.move?.kind === 'ranged') attacks.push(a);
    }
    if (move && target) {
      const evidence = { ...state, move: compact(move), targetY: foeY(t, target) };
      const limit = move.hitReach ?? move.reach ?? move.range;
      const reach = limit == null ? Infinity : limit + (move.travel ?? 0) + 40;
      if ((move.kind === 'melee' || (move.category === 'special' && (move.leaps || move.travel > 0 || move.form === 'charge'))) && !move.shield && Math.abs(target.dx) > reach) flag('far_attack', move.name, t.tick, t.tick, { ...evidence, reach });
      if (move.name === 'jump_attack') {
        const hit = ticks.slice(i, i + 16).find((r) => r.tick <= t.tick + 15 && incoming(r).length);
        if (foeY(t, target) === 0) flag('jump_attack_grounded', move.name, t.tick, hit?.tick ?? t.tick, { ...evidence, hits: hit?.hits });
      }
      if ((move.kind === 'utility' || move.shield) && !selfHeal(move) && move.effect !== 'grab' && !danger.length && (!t.lane || t.lane.alive === false)) flag('utility_no_danger', move.name, t.tick, t.tick, evidence);
      if (!selfHeal(move) && !faces(t, target.dx) && Math.abs(target.dx) > 40) flag('back_turned_attack', move.name, t.tick, t.tick, evidence);
    }
    const opposing = canTurn(t) ? danger.filter((d) => !faces(t, d.dx)
      && !t.keys?.includes(d.dx > 0 ? manifest.keys?.right ?? 'KeyL' : manifest.keys?.left ?? 'KeyJ')) : [];
    if (opposing.length && (t.me.doing === 'blocking' || t.action === 'defend' || t.action?.startsWith('dodge_') || t.action === 'run_out' || t.source === 'idle' || !t.keys?.length)) {
      for (const d of opposing) episode('back_turned_threat', d.name, t, { ...state, threat: d }, 3);
    }
    const xKey = t.keys?.includes(manifest.keys?.right ?? 'KeyL') ? 1 : t.keys?.includes(manifest.keys?.left ?? 'KeyJ') ? -1 : 0;
    const away = target && (xKey * target.dx < 0 || (t.me.doing === 'running' && (t.me.x - (p?.me?.x ?? t.me.x)) * target.dx < 0));
    if (playing && target && t.action === 'run_out' && !danger.length && (!t.lane || t.lane.alive === false) && away) {
      episode('run_out_no_danger', 'run_out', t, { ...state, danger: [] }, 2);
    }
    const direction = !playing ? null : t.action === 'run_out' ? 'away' : t.action?.startsWith('close_') ? 'close' : null;
    if (direction && direction !== lastDirection) {
      if (lastDirection) recentFlips.push({ tick: t.tick, action: t.action, dx: target?.dx, askedAt: t.askedAt });
      recentFlips = recentFlips.filter((x) => t.tick - x.tick <= 90);
      if (recentFlips.length >= 3) {
        flag('gap_oscillation', 'close_in/run_out', recentFlips[0].tick, t.tick, { flips: recentFlips });
        recentFlips = [];
      }
      lastDirection = direction;
    }
    if (t.landing?.includes('dash') && !p?.landing?.includes('dash')) {
      const hit = ticks.slice(i, i + 21).find((r) => r.tick <= t.tick + 20 && incoming(r).length);
      if (hit && !(lastLanding && t.tick <= lastLanding.lo + 2 && hit.tick === lastLanding.hi)) {
        flag('landing_dash_hit', 'landing_dash', t.tick, hit.tick, { ...state, landing: t.landing, hits: incoming(hit) });
        lastLanding = moments.at(-1);
      }
    }
    const victim = holdVictim(t);
    if (victim) {
      if (!hold || hold.slot !== victim.slot) hold = { slot: victim.slot, lo: t.tick, hp: victim.hp, damage: false, shortMp: false, first: state };
      hold.hi = t.tick; hold.last = state;
      hold.damage ||= takeDamage(t, p, victim.slot) || (t.hits ?? []).some((h) => h.victim === victim.slot && h.hp > 0);
      hold.shortMp ||= /short of MP/i.test(t.idle ?? '');
    } else if (hold) {
      if ((hold.hi - hold.lo >= 10 && !hold.damage) || hold.shortMp) flag('idle_grab', hold.shortMp ? 'short_mp' : 'no_damage', hold.lo, hold.hi, hold, hold.hi - hold.lo);
      hold = null;
    }
    if (playing && t.me.frame === 102 && p?.me?.frame !== 102 && (t.action?.startsWith('special_') || p?.action?.startsWith('special_'))) flag('special_roll', t.action?.startsWith('special_') ? t.action : p.action, p?.tick ?? t.tick, t.tick, state);
    const block = manifest.keys?.defend ?? 'Period';
    if (p?.source === 'reflex' && p.keys?.includes(block) && !t.keys?.includes(block)) {
      const hit = ticks.slice(i, i + 3).find((r) => r.tick <= t.tick + 2 && incoming(r).some((h) => h.blocked === false && !h.guardBroken));
      const beforeHit = hit && data.byTick.get(hit.tick - 1);
      const guardBroken = t.reflexEndReason === 'guardBroken' || t.me.doing === 'broken_guard' || incoming(t).some((h) => h.guardBroken);
      if (hit && !guardBroken) {
        const evidence = { previous: p.keys, ...state, reflexEndReason: t.reflexEndReason, hits: incoming(hit).filter((h) => h.blocked === false && !h.guardBroken) };
        if (canGuard(p) && canGuard(beforeHit)) flag('defend_release_hit', p.reflexKind ?? 'defend', t.tick, hit.tick, evidence);
        else {
          const cancelled = moveAt(p.form, p.me);
          const defendTo = frames(p.form)[p.me?.frame]?.transitions?.d;
          if (cancelled?.category === 'special' && defendTo === t.me.frame && !canGuard(t)) {
            flag('reflex_cancel_hit', cancelled.name, p.tick, hit.tick, { ...evidence, cancelledFrame: p.me.frame, cancelTo: t.me.frame });
          }
        }
      }
    }
    if (playing && t.blockWait?.waited > 6 && !t.blockWait.released) episode('block_wait', t.blockWait.special, t, t.blockWait);
    if (playing && t.idle && /short of MP/i.test(t.idle) && !victim) episode('short_mp_idle', t.idle, t, state);
    if (p?.me && t.tick > lastLoss && takeDamage(t, p, t.me.slot)) {
      const window = ticks.slice(i, i + 61).filter((r) => r.me && r.tick <= t.tick + 60);
      const end = window.at(-1);
      const loss = p.me.hp - end.me.hp;
      if (loss >= 60) {
        const hits = window.flatMap(incoming);
        const biggest = window.reduce((best, row) => {
          const damage = Math.max(0, ...incoming(row).map((h) => h.hp));
          return damage > best.hp ? { tick: row.tick, hp: damage } : best;
        }, { tick: t.tick, hp: 0 });
        flag('hp_loss', hits[0]?.move ?? 'unknown', t.tick, end.tick, { fromHp: p.me.hp, toHp: end.me.hp, hits }, loss);
        moments.at(-1).center = biggest.tick;
        lastLoss = end.tick;
      }
    }
    const previousObjects = new Map(liveObjects);
    const seenObjects = new Set();
    for (const o of [...(t.spawns ?? []), ...objList(t)]) {
      if (!liveObject(o)) continue;
      if (!o.objectId && (o.side !== 'ours' || (!o.inFlight && o.state !== 'flying'))) continue;
      const identity = o.objectId ?? o.slot;
      seenObjects.add(identity);
      let track = o.objectId ? objectTracks.find((track) => track.objectId === identity) : liveObjects.get(identity);
      if (!track || (!o.objectId && (track.name !== o.name || t.tick > track.last + 1))) {
        const candidates = (o.originalOwner == null ? o.side === 'ours' : o.originalOwner === t.me.slot) ? starts.filter((a) => a.move?.spawns?.includes(o.id ?? objectId.get(o.dataName ?? o.name)) && a.tick <= t.tick
          && t.tick - a.tick <= (a.move.hitTicks ?? a.move.startupTicks ?? 8) + 3) : [];
        const recordedCast = Object.hasOwn(o, 'spawnExecution') ? o.spawnExecution : t.cast?.[o.slot];
        const matching = candidates.filter((a) => a.exec != null && a.exec === recordedCast);
        const attributed = o.castStartTick == null ? null : starts.find((a) => a.tick === o.castStartTick && a.exec === o.spawnExecution);
        const start = attributed ?? (matching.length === 1 ? matching[0] : candidates.length === 1 ? candidates[0] : null);
        track = { slot: o.slot, objectId: o.objectId, name: o.name, originalOwner: o.originalOwner, first: t.tick, last: t.tick, recordedCast, start: start?.tick, candidateStarts: candidates.map((a) => a.tick), hits: [] };
        if (start) start.objects.push(objectTracks.length);
        objectTracks.push(track);
      }
      liveObjects.set(identity, track);
      track.last = t.tick;
      track.lastSlot = o.slot;
      track.currentOwner = o.currentOwner;
    }
    for (const slot of liveObjects.keys()) if (!seenObjects.has(slot)) liveObjects.delete(slot);
    for (const h of t.hits ?? []) {
      if (!ownHit(t, h) || h.victim === t.me.slot || !(h.hp > 0) || h.kind === 'heal') continue;
      receiptHitsByMove.set(h.move, (receiptHitsByMove.get(h.move) ?? 0) + 1);
      const direct = h.hitter === t.me.slot;
      const track = direct ? null : h.objectId ? objectTracks.find((o) => o.objectId === h.objectId) : liveObjects.get(h.hitter) ?? previousObjects.get(h.hitter);
      const candidates = direct ? starts.filter((a) => a.tick <= t.tick && a.move?.name === h.move && a.tick >= t.tick - 60 && (a.tick === t.tick || a.exec === p?.exec?.id || moveAt(t.form, t.me, p?.me)?.name === h.move || moveAt(p?.form, p?.me)?.name === h.move)) : [];
      const attributed = h.castStartTick == null ? null : starts.find((a) => a.tick === h.castStartTick && a.exec === h.cast);
      const s = attributed ?? (direct ? candidates.at(-1) : track?.start != null ? starts.find((a) => a.tick === track.start) : null);
      if (track) track.hits.push({ ...h, logTick: t.tick });
      if (s) {
        s.hits.push({ ...h, logTick: t.tick }); get(s.action).hits++;
        if (!direct && h.cast != null && s.exec != null && h.cast !== s.exec) episode('cast_lineage_gap', h.move, t, { receipt: h, observedObject: track, start: { tick: s.tick, exec: s.exec, action: s.action } }, 30);
      } else {
        const action = h.cast != null ? executions.get(h.cast)?.action : null;
        unassignedHits.push({ ...h, logTick: t.tick, action, candidateStarts: track?.candidateStarts ?? candidates.map((a) => a.tick), objectFirst: track?.first });
      }
    }
  }
  if (hold && ((hold.hi - hold.lo >= 10 && !hold.damage) || hold.shortMp)) flag('idle_grab', hold.shortMp ? 'short_mp' : 'no_damage', hold.lo, hold.hi, hold, hold.hi - hold.lo);
  for (const s of starts) if (s.hits.length) get(s.action).damagingStarts++;
  const last = ticks.findLast((t) => t.me && (!t.phase || t.phase === 'fight' || t.phase === 'ko_fall')) ?? ticks.findLast((t) => t.me);
  for (const n of notes) flag('note', 'user', n.tick, n.tick, n.text, 1000);
  if (last) flag('end', manifest.loop?.outcome ?? 'unknown', Math.max(ticks[0].tick, last.tick - 10), last.tick, { outcome: manifest.loop?.outcome, hp: last.me.hp });
  const hitLogging = manifest.loop?.hitReceipts || ticks.some((t) => t.hits?.length);
  if (hitLogging) {
    let streak = [];
    const flush = () => {
      if (streak.length >= 3) {
        flag('misses', streak[0].move.name, streak[0].tick, streak.at(-1).tick, { startsWithoutAttributedDamage: streak.map((a) => ({ ...a, flights: a.objects.map((n) => objectTracks[n]) })) }, streak.length);
        moments.at(-1).center = streak[0].tick;
      }
      streak = [];
    };
    for (const a of attacks) {
      const ambiguous = unassignedHits.some((h) => h.candidateStarts.includes(a.tick) || (h.cast != null && h.cast === a.exec) || (h.move === a.move.name && h.logTick >= a.tick && h.logTick <= a.tick + 60));
      const flights = a.objects.map((n) => objectTracks[n]);
      const complete = a.move.kind === 'melee' ? last.tick >= a.tick + 60
        : flights.length > 0 && flights.every((o) => o.last < last.tick - 1 && !o.hits.length);
      if (streak.length && a.tick - streak.at(-1).tick > 60) flush();
      if (a.hits.length || ambiguous || !complete || a.executionUnconfirmed) { flush(); continue; }
      streak.push(a);
    }
    flush();
  }
  for (const e of manifest.loop?.attackReceipts?.finalEvents ?? []) {
    const a = attempts.get(e.id);
    if (a) { a.events.push(e); a.reason = e.reason; }
  }
  const filtered = moments.filter((m) => m.kind !== 'run_out_no_danger' || m.hi > m.lo);
  const counts = Object.fromEntries([...new Set(filtered.map((m) => m.kind))].sort().map((k) => [k, filtered.filter((m) => m.kind === k).length]));
  return { run: manifest.id, difficulty: manifest.difficulty, loggedTicks: ticks.length, valid: data.valid ?? runValidity(ticks), usage: [...usage.values()].filter((u) => u.offers || u.picks).sort((a, b) => a.action.localeCompare(b.action)), counts, moments: filtered.sort((a, b) => a.lo - b.lo), starts, attempts: [...attempts.values()], unassignedHits, receiptHitsByMove: Object.fromEntries(receiptHitsByMove), objectTracks, hitLogging, preStart: ticks.find((t) => t.preStart)?.preStart, objectHits: ticks.flatMap((t) => (t.objectHits ?? []).map((h) => ({ ...h, logTick: t.tick }))) };
}

export function selectClips(data, audit, { all = false, before = 12, after = 12, max = Infinity, whole = false } = {}) {
  const priority = { note: 100, back_turned_threat: 90, idle_grab: 90, special_roll: 85, defend_release_hit: 85, reflex_cancel_hit: 85, gap_oscillation: 80, end: 60, hp_loss: 50, misses: 40 };
  const rank = (m) => priority[m.kind] ?? 70;
  const selected = [], seen = new Map();
  for (const m of audit.moments.slice().sort((a, b) => rank(b) - rank(a) || b.score - a.score || a.lo - b.lo)) {
    const key = `${m.kind}|${m.cause}`;
    if (!all && (seen.get(key) ?? 0) >= 2) continue;
    seen.set(key, (seen.get(key) ?? 0) + 1); selected.push(m);
  }
  const first = data.ticks[0].tick;
  const ko = data.ticks.find((t) => t.phase === 'end_screen' || (!t.me && t.dead))?.tick;
  const last = Math.min(data.ticks.at(-1).tick, ko == null ? Infinity : ko + 2);
  const merged = [];
  for (const m of selected.sort((a, b) => a.lo - b.lo)) {
    const lo = Math.max(first, m.lo - before), hi = Math.min(last, m.hi + after);
    if (hi < lo) continue;
    const c = merged.at(-1);
    if (c && lo <= c.hi + 1) { c.hi = Math.max(c.hi, hi); c.moments.push(m); }
    else merged.push({ lo, hi, moments: [m] });
  }
  const clips = [];
  for (const c of (whole ? [{ lo: first, hi: last, moments: selected }] : merged)) {
    for (let lo = c.lo; lo <= c.hi; lo += 240) {
      const hi = Math.min(c.hi, lo + 239);
      clips.push({ lo, hi, moments: c.moments.filter((m) => m.lo - before <= hi && m.hi + after >= lo) });
    }
  }
  return clips.sort((a, b) => Math.max(0, ...b.moments.map(rank)) - Math.max(0, ...a.moments.map(rank)) || a.lo - b.lo)
    .slice(0, max).sort((a, b) => a.lo - b.lo).map((c, i) => ({ n: i + 1, ...c }));
}

export function framePlan(data, clip) {
  const { ticks, arrivals, active } = data;
  const protectedTicks = new Set();
  const critical = new Set([...arrivals.keys(), ...active.values()]);
  const moveStates = new Set(["rolling", "holding_enemy", "dashing", "in_the_air", "jumping", "throwing", "flipping", "picking_up"]);
  const poseStarted = (a, b) => a && a.doing !== b?.doing && moveStates.has(a.doing);
  for (let i = 0; i < ticks.length; i++) {
    const t = ticks[i], p = ticks[i - 1];
    if (!t.me) continue;
    const changed = (a, b) => a && b && (a.hp < b.hp || a.mp < b.mp || a.facing !== b.facing);
    if (t.hits?.length || t.selfEffects?.length || t.reflexEndReason || t.opposingKeys || t.released?.length || t.objectHits?.length || t.answerEvents?.length || t.phase !== p?.phase || t.preStart || t.drops?.length || t.attackEvents?.some((e) => e.event === 'started') || changed(t.me, p?.me)
      || keySet(t) !== keySet(p ?? {}) || (t.reflexKind ?? t.reflex) !== (p?.reflexKind ?? p?.reflex) || poseStarted(t.me, p?.me) || (t.askedAt != null && t.askedAt !== p?.askedAt)
      || startAt(t.form, t.me, p?.me, p?.form) || t.threats?.some((f) => {
        const prev = p?.threats?.find((x) => x.slot === f.slot);
        return changed(f, prev) || poseStarted(f, prev) || startAt(f.name, f, prev);
      })) critical.add(t.tick);
  }
  for (const k of critical) for (let n = k - 4; n <= k + 4; n++) protectedTicks.add(n);
  const rows = ticks.filter((t) => t.tick >= clip.lo && t.tick <= clip.hi);
  const signature = (t) => JSON.stringify([t.form, t.me?.doing, poseName(t.form, t.me), t.phase, t.askSuppressed, t.menuWindow?.gate, t.me?.facing, t.me?.holding, t.action, t.source, t.reflexKind, t.did, t.idle, t.deferred, t.landing, keySet(t), (t.threats ?? []).map((f) => [f.slot, f.name, f.doing, poseName(f.name, f), f.facing]), objList(t).map((e) => [e.objectId ?? e.slot, e.name, e.state, e.side, e.hostile]).sort()]);
  const kept = [];
  for (let i = 0; i < rows.length;) {
    const t = rows[i];
    if (protectedTicks.has(t.tick)) { kept.push({ tick: t.tick, protected: true }); i++; continue; }
    let j = i;
    const sig = signature(t);
    while (j + 1 < rows.length && rows[j + 1].tick === rows[j].tick + 1 && !protectedTicks.has(rows[j + 1].tick) && signature(rows[j + 1]) === sig) j++;
    const indices = [...new Set([i, Math.floor((i + j) / 2), j])];
    for (const k of indices) kept.push({ tick: rows[k].tick, ...(j - i >= 3 && { collapsed: [t.tick, rows[j].tick] }) });
    i = j + 1;
  }
  return { before: rows.length, protected: rows.filter((t) => protectedTicks.has(t.tick)).length, frames: kept.map((f, i) => ({ frame: i + 1, videoSec: i, ...f })) };
}
