
import { readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { contactReach } from '../src/lf2data/frames.mjs';
import { profiles } from '../src/lf2data/tables.mjs';
import { meleeReach as punchContact } from '../src/state/bot.mjs';
import { isAttackOption } from '../src/executor/actions.mjs';
import { readJsonl } from '../src/cli.mjs';
import { readSavedRow } from '../src/lf2data/saved-runs.mjs';


export function analyzeRun(runDir) {
  const fullDir = resolve(process.cwd(), runDir);

  let manifest = {};
  try { manifest = JSON.parse(readFileSync(join(fullDir, 'manifest.json'), 'utf8')); } catch {   }

  const charName = manifest.character ?? 'Deep';
  const profile = profiles[charName.toLowerCase()] ?? null;
  // One contact basis (the owner's 12-08 D3 ruling): the punch contact, and each
  // basic attack's own contact. No extra slack on top.
  const effectiveMeleeReach = punchContact(profile) || 50;
  const basic = profile?.basicAttack;
  const effectiveBasicReach = basic?.kind === 'ranged' || basic?.reach == null
    ? Infinity
    : contactReach(basic);

  const ticks = readJsonl(join(fullDir, 'ticks.jsonl')).map((r) => readSavedRow(r, charName));
  const judgements = readJsonl(join(fullDir, 'judgements.jsonl')).map((r) => readSavedRow(r, charName));

  const totalTicks = ticks.length;
  let deadTicks = 0;
  const liveTicks = [];
  let firstDeadTick = null;

  for (const t of ticks) {
    if (t.dead || !t.me) {
      deadTicks++;
      if (!firstDeadTick && t.dead) firstDeadTick = t;
    } else {
      liveTicks.push(t);
    }
  }

  const liveTicksCount = liveTicks.length;
  const timeOfDeath = firstDeadTick
    ? `${(firstDeadTick.t / 1000).toFixed(1)}s (tick ${firstDeadTick.tick})`
    : 'none (survived)';
  const endingHp = firstDeadTick
    ? 0
    : (liveTicks.length ? liveTicks[liveTicks.length - 1].me.hp : 0);

  let totalDmgTaken = 0;
  let defendDmgTaken = 0;
  let prevHp = null;

  for (const t of liveTicks) {
    if (prevHp !== null && t.me.hp < prevHp) {
      const drop = prevHp - t.me.hp;
      totalDmgTaken += drop;
      if (t.action === 'defend') {
        defendDmgTaken += drop;
      }
    }
    prevHp = t.me.hp;
  }

  const nonDefendDmgTaken = totalDmgTaken - defendDmgTaken;
  const defendDmgPct = totalDmgTaken > 0 ? (defendDmgTaken / totalDmgTaken) * 100 : 0;

  const threatLastHp = new Map();
  const slotDamage = new Map();
  const slotNames = new Map();

  for (const t of liveTicks) {
    for (const thr of t.threats ?? []) {
      slotNames.set(thr.slot, thr.name);
      if (threatLastHp.has(thr.slot)) {
        const prev = threatLastHp.get(thr.slot);
        if (thr.hp < prev) {
          const fall = prev - thr.hp;
          slotDamage.set(thr.slot, (slotDamage.get(thr.slot) || 0) + fall);
        }
      }
      threatLastHp.set(thr.slot, thr.hp);
    }
  }

  let totalDmgDealt = 0;
  const slotDealt = [];
  for (const [slot, name] of slotNames.entries()) {
    const dmg = slotDamage.get(slot) || 0;
    totalDmgDealt += dmg;
    slotDealt.push({ slot, name, dmg });
  }
  slotDealt.sort((a, b) => a.slot - b.slot);

  const sourceCounts = { student: 0, reflex: 0, idle: 0 };
  const actionCounts = new Map();

  for (const t of liveTicks) {
    const src = t.source === 'jev' || t.source === 'drex' ? 'student' : (t.source ?? 'idle');
    sourceCounts[src] = (sourceCounts[src] || 0) + 1;
    const act = t.action ?? 'wait';
    actionCounts.set(act, (actionCounts.get(act) || 0) + 1);
  }

  const sortedActions = [...actionCounts.entries()].sort((a, b) => b[1] - a[1]);
  const topActions = sortedActions.slice(0, 10).map(([action, count]) => ({
    action,
    count,
    pct: liveTicksCount > 0 ? (count / liveTicksCount) * 100 : 0,
  }));

  const latencies = judgements
    .map((j) => j.latencyMs)
    .filter((l) => typeof l === 'number')
    .sort((a, b) => a - b);

  const p50 = latencies.length ? latencies[Math.floor(latencies.length * 0.50)] : null;
  const p95 = latencies.length ? latencies[Math.floor(latencies.length * 0.95)] : null;
  const maxLatency = latencies.length ? latencies[latencies.length - 1] : null;

  const totalJudgements = judgements.length;
  const missedJudgements = judgements.filter((j) => !j.answers).length;

  const missRate = totalJudgements > 0 ? (missedJudgements / totalJudgements) * 100 : null;

  const inputTokenCounts = judgements
    .map((j) => j.usage?.input_tokens)
    .filter((t) => typeof t === 'number');
  const meanInputTokens = inputTokenCounts.length
    ? inputTokenCounts.reduce((a, b) => a + b, 0) / inputTokenCounts.length
    : null;

  let attacksStarted = 0;
  let attacksWhiffed = 0;
  let prevAction = null;

  for (const t of liveTicks) {
    const act = t.action;
    const isActAttack = isAttack(act);
    const wasPrevAttack = isAttack(prevAction);

    if (isActAttack && !wasPrevAttack) {
      attacksStarted++;
      const isBasic = (act === 'punch' || act === 'shoot' || act === profile?.basicAttack?.name);
      const reach = isBasic ? effectiveBasicReach : effectiveMeleeReach;

      let nearestDist = Infinity;
      for (const thr of t.threats ?? []) {
        const dist = Math.hypot(thr.dx, thr.dz);
        if (dist < nearestDist) nearestDist = dist;
      }

      if (nearestDist > reach) {
        attacksWhiffed++;
      }
    }
    prevAction = act;
  }

  const whiffRate = attacksStarted > 0 ? (attacksWhiffed / attacksStarted) * 100 : 0;

  let insideReachCount = 0;
  let outsideReachCount = 0;

  for (const t of liveTicks) {
    let nearestDist = Infinity;
    for (const thr of t.threats ?? []) {
      const dist = Math.hypot(thr.dx, thr.dz);
      if (dist < nearestDist) nearestDist = dist;
    }
    if (nearestDist <= effectiveMeleeReach) {
      insideReachCount++;
    } else {
      outsideReachCount++;
    }
  }

  const insideReachPct = liveTicksCount > 0 ? (insideReachCount / liveTicksCount) * 100 : 0;
  const outsideReachPct = liveTicksCount > 0 ? (outsideReachCount / liveTicksCount) * 100 : 0;

  const tickHpMap = new Map();
  for (const t of ticks) {
    tickHpMap.set(t.tick, (t.dead || !t.me) ? 0 : t.me.hp);
  }

  const confBuckets = {
    low: [],
    medium: [],
    high: [],
  };

  for (const j of judgements) {
    const conf = j.answers?.action?.confidence;
    if (typeof conf !== 'number') continue;
    const startTick = j.tick;
    const startHp = tickHpMap.get(startTick);
    if (startHp === undefined) continue;
    const endHp = tickHpMap.has(startTick + 30) ? tickHpMap.get(startTick + 30) : 0;
    const delta = endHp - startHp;

    if (conf < 0.3) confBuckets.low.push(delta);
    else if (conf < 0.5) confBuckets.medium.push(delta);
    else confBuckets.high.push(delta);
  }

  const meanDelta = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
  const confidenceOutcome = {
    low: { count: confBuckets.low.length, meanHpDelta: meanDelta(confBuckets.low) },
    medium: { count: confBuckets.medium.length, meanHpDelta: meanDelta(confBuckets.medium) },
    high: { count: confBuckets.high.length, meanHpDelta: meanDelta(confBuckets.high) },
  };

  let totalOptionsOffered = 0;
  const allOfferedOptions = new Set();
  const allChosenOptions = new Set();

  for (const j of judgements) {
    const opts = Object.keys(j.criteria?.action || {});
    totalOptionsOffered += opts.length;
    for (const opt of opts) allOfferedOptions.add(opt);

    const chosen = j.action ?? j.answers?.action?.choice;
    if (chosen) allChosenOptions.add(chosen);
  }

  const avgOptionsOffered = totalJudgements > 0
    ? totalOptionsOffered / totalJudgements
    : null;
  const neverChosenOptions = [...allOfferedOptions]
    .filter((o) => !allChosenOptions.has(o))
    .sort();

  const utilityCasts = gradeUtilityCasts(ticks, manifest);

  return {
    runDir,
    manifest,
    policy: manifest.policy ?? 'unknown',
    character: charName,
    archetype: manifest.archetype ?? profile?.archetype ?? 'melee',
    effectiveMeleeReach,
    survival: {
      totalTicks,
      liveTicks: liveTicksCount,
      deadTicks,
      livePct: totalTicks > 0 ? (liveTicksCount / totalTicks) * 100 : 0,
      deadPct: totalTicks > 0 ? (deadTicks / totalTicks) * 100 : 0,
      timeOfDeath,
      deathSec: firstDeadTick ? firstDeadTick.t / 1000 : null,
      endingHp,
    },
    damageTaken: {
      total: totalDmgTaken,
      defending: defendDmgTaken,
      defendingPct: defendDmgPct,
      nonDefending: nonDefendDmgTaken,
      nonDefendingPct: totalDmgTaken > 0 ? (nonDefendDmgTaken / totalDmgTaken) * 100 : 0,
    },
    damageDealt: {
      total: totalDmgDealt,
      slots: slotDealt,
    },
    actionMix: {
      sources: sourceCounts,
      topActions,
      liveTicksCount,
    },
    latency: {
      p50,
      p95,
      max: maxLatency,
      totalJudgements,
      misses: missedJudgements,
      missRate,
      meanInputTokens,
    },
    whiff: {
      attacksStarted,
      attacksWhiffed,
      whiffRate,
    },
    timeInReach: {
      insideCount: insideReachCount,
      insidePct: insideReachPct,
      outsideCount: outsideReachCount,
      outsidePct: outsideReachPct,
    },
    confidenceOutcome,
    optionsOffered: {
      avgOffered: avgOptionsOffered,
      totalDistinctOffered: allOfferedOptions.size,
      totalChosen: allChosenOptions.size,
      neverChosen: neverChosenOptions,
    },
    utilityCasts,
  };
}

function isAttack(action) {
  return !!action && isAttackOption(action);
}

const INVIS_DURATION = 180;
const INVIS_FRAMES = new Set([250, 251, 252, 253, 254, 255, 256, 257]);
const CLONE_WINDUP_FRAMES = new Set([260, 261, 262, 263, 264, 265, 266, 267, 268, 269, 270]);
const INVIS_ACTIONS = new Set(['special_invisibility', 'special_disappear']);
const CLONE_ACTIONS = new Set(['special_shadow_clones', 'special__man']);

function gradeUtilityCasts(ticks, manifest = {}) {
  const hasReceipts = Boolean(
    manifest?.loop?.hitReceipts
    || manifest?.hitReceipts
    || ticks.some((r) => Array.isArray(r.hits) || r.hitReceipts),
  );

  const firstSlotRow = ticks.find((r) => r.me?.slot != null);
  let mySlot = firstSlotRow?.me?.slot ?? null;
  if (mySlot == null) {
    const taken = new Set();
    for (const r of ticks) {
      for (const t of r.threats ?? []) if (t.slot != null) taken.add(t.slot);
      for (const a of r.allies ?? []) if (a.slot != null) taken.add(a.slot);
    }
    mySlot = 0;
    while (taken.has(mySlot)) mySlot++;
  }

  const isRudolf = manifest?.character?.toLowerCase() === 'rudolf'
    || ticks.some((r) => (r.me?.blink ?? 0) < 0 || INVIS_ACTIONS.has(r.action) || CLONE_ACTIONS.has(r.action));
  const usesBlink = ticks.some((r) => r.me?.blink != null);

  const invisIntervals = [];
  let activeInvis = null;
  let prevFrame = null;

  for (let idx = 0; idx < ticks.length; idx++) {
    const r = ticks[idx];
    if (!r.me) continue;
    const blink = r.me.blink ?? 0;
    if (usesBlink || blink < 0) {
      if (blink < 0) {
        if (!activeInvis) activeInvis = { startTick: r.tick, startIdx: idx, lastIdx: idx, viaBlink: true };
        else activeInvis.lastIdx = idx;
      } else if (activeInvis?.viaBlink) {
        invisIntervals.push({ ...activeInvis, completed: true });
        activeInvis = null;
      }
    } else {
      if (!activeInvis) {
        if (isRudolf && prevFrame != null && INVIS_FRAMES.has(prevFrame) && r.me.frame < 180) {
          activeInvis = { startTick: r.tick, startIdx: idx, lastIdx: idx, viaBlink: false };
        }
      } else {
        if (r.tick < activeInvis.startTick + INVIS_DURATION) {
          activeInvis.lastIdx = idx;
        } else {
          invisIntervals.push({ ...activeInvis, completed: true });
          activeInvis = null;
        }
      }
    }
    prevFrame = r.me.frame;
  }
  if (activeInvis) invisIntervals.push({ ...activeInvis, completed: false });

  const cloneCasts = [];
  let pendingClone = null;
  const activeCloneCasts = [];
  const claimedCloneSlots = new Set();

  for (let idx = 0; idx < ticks.length; idx++) {
    const r = ticks[idx];
    if (!r.me) continue;
    const f = r.me.frame;
    const allyClones = (r.allies ?? []).filter((a) => (a.parent === mySlot || (a.parent == null && a.name === 'Rudolf')) && (a.hp ?? 1) > 0);
    const allyCloneSlots = new Set(allyClones.map((a) => a.slot));

    for (let c = activeCloneCasts.length - 1; c >= 0; c--) {
      const cast = activeCloneCasts[c];
      if (cast.sawAllies) {
        const stillAlive = [...cast.cloneSlots].some((s) => allyCloneSlots.has(s));
        if (!stillAlive) {
          for (const s of cast.cloneSlots) claimedCloneSlots.delete(s);
          cast.endIdx = idx - 1;
          cast.completed = true;
          cloneCasts.push(cast);
          activeCloneCasts.splice(c, 1);
        } else {
          cast.lastIdx = idx;
        }
      } else {
        const unclaimed = allyClones.filter((a) => !claimedCloneSlots.has(a.slot));
        if (unclaimed.length) {
          for (const a of unclaimed) { cast.cloneSlots.add(a.slot); claimedCloneSlots.add(a.slot); }
          cast.sawAllies = true;
          cast.lastIdx = idx;
        }
      }
    }
    for (const s of [...claimedCloneSlots]) {
      if (!allyCloneSlots.has(s) && !activeCloneCasts.some((cast) => cast.cloneSlots.has(s))) {
        claimedCloneSlots.delete(s);
      }
    }

    const inCloneMove = (isRudolf && (CLONE_WINDUP_FRAMES.has(f) || f === 271)) || CLONE_ACTIONS.has(r.action) && (CLONE_WINDUP_FRAMES.has(f) || f === 271);
    if (!pendingClone && inCloneMove) {
      pendingClone = { startTick: r.tick, startIdx: idx, lastIdx: idx, spawned: f === 271 };
      if (f === 271) {
        const cast = {
          startTick: pendingClone.startTick, startIdx: idx, lastIdx: idx,
          spawned: true, sawAllies: false, cloneSlots: new Set(), completed: false,
        };
        const unclaimed = allyClones.filter((a) => !claimedCloneSlots.has(a.slot));
        if (unclaimed.length) {
          for (const a of unclaimed) { cast.cloneSlots.add(a.slot); claimedCloneSlots.add(a.slot); }
          cast.sawAllies = true;
        }
        activeCloneCasts.push(cast);
        pendingClone = null;
      }
    } else if (pendingClone) {
      if (f === 271) {
        const cast = {
          startTick: pendingClone.startTick, startIdx: idx, lastIdx: idx,
          spawned: true, sawAllies: false, cloneSlots: new Set(), completed: false,
        };
        const unclaimed = allyClones.filter((a) => !claimedCloneSlots.has(a.slot));
        if (unclaimed.length) {
          for (const a of unclaimed) { cast.cloneSlots.add(a.slot); claimedCloneSlots.add(a.slot); }
          cast.sawAllies = true;
        }
        activeCloneCasts.push(cast);
        pendingClone = null;
      } else if (CLONE_WINDUP_FRAMES.has(f)) {
        pendingClone.lastIdx = idx;
      } else {
        const unclaimed = allyClones.filter((a) => !claimedCloneSlots.has(a.slot));
        if (unclaimed.length) {
          const cast = {
            startTick: pendingClone.startTick, startIdx: idx, lastIdx: idx,
            spawned: true, sawAllies: true, cloneSlots: new Set(unclaimed.map((a) => a.slot)), completed: false,
          };
          for (const a of unclaimed) claimedCloneSlots.add(a.slot);
          activeCloneCasts.push(cast);
        } else {
          cloneCasts.push({
            startTick: pendingClone.startTick, startIdx: pendingClone.startIdx, endIdx: idx - 1,
            spawned: false, cloneSlots: new Set(), completed: true,
          });
        }
        pendingClone = null;
      }
    } else if (isRudolf && !activeCloneCasts.length) {
      const unclaimed = allyClones.filter((a) => !claimedCloneSlots.has(a.slot));
      if (unclaimed.length) {
        const cast = {
          startTick: r.tick, startIdx: idx, lastIdx: idx,
          spawned: true, sawAllies: true, cloneSlots: new Set(unclaimed.map((a) => a.slot)), completed: false,
        };
        for (const a of unclaimed) claimedCloneSlots.add(a.slot);
        activeCloneCasts.push(cast);
      }
    }
  }
  if (pendingClone) {
    cloneCasts.push({
      startTick: pendingClone.startTick, startIdx: pendingClone.startIdx, endIdx: pendingClone.lastIdx,
      spawned: false, cloneSlots: new Set(), completed: false,
    });
  }
  for (const cast of activeCloneCasts) {
    cloneCasts.push({ ...cast, endIdx: cast.lastIdx, completed: false });
  }

  const tally = () => ({ useful: 0, wasted: 0, ungraded: 0, total: 0, intervals: [] });
  const invisResult = tally();
  for (const iv of invisIntervals) {
    let grade = 'ungraded';
    if (iv.completed && hasReceipts) {
      let landedHit = false;
      let dodged = false;
      const seenClosingProj = new Set();
      for (let i = iv.startIdx; i <= iv.lastIdx; i++) {
        const row = ticks[i];
        const allySlots = new Set((row.allies ?? []).map((a) => a.slot));
        for (const h of row.hits ?? []) {
          if ((h.owner === mySlot || h.hitter === mySlot) && h.victim !== mySlot && !allySlots.has(h.victim)) {
            landedHit = true;
          }
        }
        if (row.action === 'dodge' || row.action === 'dodge_up' || row.action === 'dodge_down'
            || row.reflexKind === 'lane_dodge' || row.reflexKind === 'fire_step'
            || row.lane != null) {
          dodged = true;
        }
        for (const p of [...(row.items ?? []), ...(row.energy ?? [])]) {
          const foeProj = p.hostile || (p.inFlight && p.side === 'foe');
          if (!foeProj) continue;
          if (p.closing) seenClosingProj.add(p.slot);
          if (((p.range ?? Infinity) <= 60 && Math.abs(p.dz ?? 0) <= 18) || (p.passed && seenClosingProj.has(p.slot))) {
            dodged = true;
          }
        }
        for (const t of row.threats ?? []) {
          if (t.doing === 'attacking' && Math.abs(t.dx ?? Infinity) <= 80 && Math.abs(t.dz ?? Infinity) <= 20) {
            dodged = true;
          }
        }
      }
      grade = (landedHit || dodged) ? 'useful' : 'wasted';
    }
    invisResult[grade]++;
    invisResult.total++;
    invisResult.intervals.push({
      startTick: iv.startTick,
      endTick: ticks[iv.lastIdx]?.tick ?? iv.startTick,
      completed: iv.completed,
      grade,
    });
  }

  const clonesResult = tally();
  for (const c of cloneCasts) {
    let grade = 'ungraded';
    if (c.completed && hasReceipts && c.spawned) {
      let cameIntoPlay = false;
      const end = Math.min(ticks.length - 1, (c.endIdx ?? c.lastIdx) + 1);
      for (let i = c.startIdx; i <= end; i++) {
        const row = ticks[i];
        for (const h of row.hits ?? []) {
          if (c.cloneSlots.has(h.hitter) && h.victim !== mySlot && !c.cloneSlots.has(h.victim)) cameIntoPlay = true;
          if (c.cloneSlots.has(h.victim)) cameIntoPlay = true;
          if (h.id === 5 && h.owner === mySlot && h.hitter !== mySlot && h.victim !== mySlot) cameIntoPlay = true;
        }
      }
      grade = cameIntoPlay ? 'useful' : 'wasted';
    }
    clonesResult[grade]++;
    clonesResult.total++;
    clonesResult.intervals.push({
      startTick: c.startTick,
      endTick: ticks[c.endIdx ?? c.lastIdx]?.tick ?? c.startTick,
      completed: c.completed,
      spawned: c.spawned,
      grade,
    });
  }

  return { hasReceipts, invisibility: invisResult, shadow_clones: clonesResult };
}

export function formatSingleRun(m) {
  const lines = [];
  const add = (str = '') => lines.push(str);

  add(`Run: ${m.runDir}`);
  add(`Policy: ${m.policy} | Character: ${m.character} (${m.archetype})`);
  add('----------------------------------------------------------------------');

  add('Survival');
  add(`  Ticks alive:                          ${m.survival.liveTicks} / ${m.survival.totalTicks} (${m.survival.livePct.toFixed(1)}%)`);
  add(`  Ticks dead:                           ${m.survival.deadTicks} / ${m.survival.totalTicks} (${m.survival.deadPct.toFixed(1)}%)`);
  add(`  Time of death:                        ${m.survival.timeOfDeath}`);
  add(`  HP at end:                            ${m.survival.endingHp}`);
  add();

  add('Damage Taken');
  add(`  Total HP lost:                        ${m.damageTaken.total}`);
  add(`  While defending:                      ${m.damageTaken.defending} (${m.damageTaken.defendingPct.toFixed(1)}%)`);
  add(`  While not defending:                  ${m.damageTaken.nonDefending} (${m.damageTaken.nonDefendingPct.toFixed(1)}%)`);
  add();

  add('Damage Dealt (upper bound)*');
  add(`  Total damage dealt:                   ${m.damageDealt.total}`);
  for (const s of m.damageDealt.slots) {
    add(`  Slot ${s.slot} (${s.name}):`.padEnd(40) + `${s.dmg}`);
  }
  add('  *Note: Upper bound; with multiple fighters, hits from other COMs may be counted.');
  add();

  add('Action Mix');
  add('  Live ticks by source:');
  for (const [src, count] of Object.entries(m.actionMix.sources)) {
    const pct = m.actionMix.liveTicksCount > 0
      ? (count / m.actionMix.liveTicksCount) * 100
      : 0;
    add(`    ${src}:`.padEnd(40) + `${count} (${pct.toFixed(1)}%)`);
  }
  add('  Most common actions:');
  for (const a of m.actionMix.topActions) {
    add(`    ${a.action}:`.padEnd(40) + `${a.count} (${a.pct.toFixed(1)}%)`);
  }
  add();

  add('Decision Latency & Usage');
  add(`  Latency p50:                          ${m.latency.p50 !== null ? `${m.latency.p50} ms` : 'not available'}`);
  add(`  Latency p95:                          ${m.latency.p95 !== null ? `${m.latency.p95} ms` : 'not available'}`);
  add(`  Latency max:                          ${m.latency.max !== null ? `${m.latency.max} ms` : 'not available'}`);
  add(`  Miss rate:                            ${m.latency.missRate !== null ? `${m.latency.missRate.toFixed(1)}% (${m.latency.misses}/${m.latency.totalJudgements})` : 'not available'}`);
  add(`  Mean input tokens:                    ${m.latency.meanInputTokens !== null ? m.latency.meanInputTokens.toFixed(1) : 'not available'}`);
  add();

  add('Whiff Rate');
  add(`  Attacks started:                      ${m.whiff.attacksStarted}`);
  add(`  Attacks whiffed (out of reach):       ${m.whiff.attacksWhiffed} (${m.whiff.whiffRate.toFixed(1)}%)`);
  add();

  add('Time in Reach');
  add(`  Inside reach (<= ${m.effectiveMeleeReach}):                 ${m.timeInReach.insideCount} (${m.timeInReach.insidePct.toFixed(1)}%)`);
  add(`  Outside reach (> ${m.effectiveMeleeReach}):                 ${m.timeInReach.outsideCount} (${m.timeInReach.outsidePct.toFixed(1)}%)`);
  add();

  add('Confidence Against Outcome (mean HP change over 30 ticks)');
  if (m.confidenceOutcome.low.count === 0 && m.confidenceOutcome.medium.count === 0 && m.confidenceOutcome.high.count === 0) {
    add('  Not available (no confidence scores recorded)');
  } else {
    const fmtBucket = (b) => (b.meanHpDelta !== null ? `${b.meanHpDelta >= 0 ? '+' : ''}${b.meanHpDelta.toFixed(2)} (${b.count} decisions)` : `none (0 decisions)`);
    add(`  Low (<0.3):                           ${fmtBucket(m.confidenceOutcome.low)}`);
    add(`  Medium (<0.5):                        ${fmtBucket(m.confidenceOutcome.medium)}`);
    add(`  High (>=0.5):                         ${fmtBucket(m.confidenceOutcome.high)}`);
  }
  add();

  add('Options Offered');
  add(`  Mean options per decision:            ${m.optionsOffered.avgOffered !== null ? m.optionsOffered.avgOffered.toFixed(2) : 'not available'}`);
  add(`  Offered but never chosen:             ${m.optionsOffered.neverChosen.length} of ${m.optionsOffered.totalDistinctOffered} offered`);
  if (m.optionsOffered.neverChosen.length > 0) {
    const wrapped = wrapList(m.optionsOffered.neverChosen, 4, 75);
    for (const line of wrapped) add(line);
  }
  if (m.utilityCasts) {
    add();
    add(`Utility Casts (receipts: ${m.utilityCasts.hasReceipts ? 'yes' : 'no'})`);
    for (const key of ['invisibility', 'shadow_clones']) {
      const u = m.utilityCasts[key];
      add(`  ${key}:`.padEnd(40) + `useful ${u.useful}, wasted ${u.wasted}, ungraded ${u.ungraded} (total ${u.total})`);
    }
  }
  add('----------------------------------------------------------------------');

  return lines.join('\n');
}

export function formatComparison(a, b) {
  const lines = [];
  const add = (str = '') => lines.push(str);

  const row = (name, valA, valB, delta = '-') => {
    const c1 = String(name).padEnd(38);
    const c2 = String(valA).padEnd(22);
    const c3 = String(valB).padEnd(22);
    const c4 = String(delta);
    return `${c1}${c2}${c3}${c4}`.trimEnd();
  };

  const numDelta = (valA, valB, unit = '', decimals = 0) => {
    if (typeof valA !== 'number' || typeof valB !== 'number') return '-';
    const diff = valB - valA;
    const sign = diff > 0 ? '+' : '';
    const formatted = decimals > 0 ? diff.toFixed(decimals) : String(Math.round(diff));
    return `${sign}${formatted}${unit}`;
  };

  const pctDelta = (pctA, pctB) => {
    if (typeof pctA !== 'number' || typeof pctB !== 'number') return '-';
    const diff = pctB - pctA;
    const sign = diff > 0 ? '+' : '';
    return `${sign}${diff.toFixed(1)}%`;
  };

  add(row('Metric', `Run A (${a.policy})`, `Run B (${b.policy})`, 'Delta (B - A)'));
  add('-'.repeat(100));

  add(row('Run ID', a.manifest.id ?? a.runDir, b.manifest.id ?? b.runDir, '-'));
  add(row('Policy', a.policy, b.policy, '-'));
  add(row('Character', `${a.character} (${a.archetype})`, `${b.character} (${b.archetype})`, '-'));
  add();

  const deathDelta = (a.survival.deathSec !== null && b.survival.deathSec !== null)
    ? numDelta(a.survival.deathSec, b.survival.deathSec, 's', 1)
    : '-';

  add('Survival');
  add(row(
    '  Ticks alive',
    `${a.survival.liveTicks} (${a.survival.livePct.toFixed(1)}%)`,
    `${b.survival.liveTicks} (${b.survival.livePct.toFixed(1)}%)`,
    `${numDelta(a.survival.liveTicks, b.survival.liveTicks)} (${pctDelta(a.survival.livePct, b.survival.livePct)})`
  ));
  add(row(
    '  Ticks dead',
    `${a.survival.deadTicks} (${a.survival.deadPct.toFixed(1)}%)`,
    `${b.survival.deadTicks} (${b.survival.deadPct.toFixed(1)}%)`,
    `${numDelta(a.survival.deadTicks, b.survival.deadTicks)} (${pctDelta(a.survival.deadPct, b.survival.deadPct)})`
  ));
  add(row(
    '  Total ticks',
    a.survival.totalTicks,
    b.survival.totalTicks,
    numDelta(a.survival.totalTicks, b.survival.totalTicks)
  ));
  add(row('  Time of death', a.survival.timeOfDeath, b.survival.timeOfDeath, deathDelta));
  add(row('  HP at end', a.survival.endingHp, b.survival.endingHp, numDelta(a.survival.endingHp, b.survival.endingHp)));
  add();

  add('Damage Taken');
  add(row('  Total HP lost', a.damageTaken.total, b.damageTaken.total, numDelta(a.damageTaken.total, b.damageTaken.total)));
  add(row(
    '  While defending',
    `${a.damageTaken.defending} (${a.damageTaken.defendingPct.toFixed(1)}%)`,
    `${b.damageTaken.defending} (${b.damageTaken.defendingPct.toFixed(1)}%)`,
    `${numDelta(a.damageTaken.defending, b.damageTaken.defending)} (${pctDelta(a.damageTaken.defendingPct, b.damageTaken.defendingPct)})`
  ));
  add(row(
    '  While not defending',
    `${a.damageTaken.nonDefending} (${a.damageTaken.nonDefendingPct.toFixed(1)}%)`,
    `${b.damageTaken.nonDefending} (${b.damageTaken.nonDefendingPct.toFixed(1)}%)`,
    `${numDelta(a.damageTaken.nonDefending, b.damageTaken.nonDefending)} (${pctDelta(a.damageTaken.nonDefendingPct, b.damageTaken.nonDefendingPct)})`
  ));
  add();

  add('Damage Dealt (upper bound)*');
  add(row('  Total damage dealt', a.damageDealt.total, b.damageDealt.total, numDelta(a.damageDealt.total, b.damageDealt.total)));

  const allSlots = new Map();
  for (const s of a.damageDealt.slots) allSlots.set(s.slot, s.name);
  for (const s of b.damageDealt.slots) allSlots.set(s.slot, s.name);

  for (const [slot, name] of [...allSlots.entries()].sort((x, y) => x[0] - y[0])) {
    const dmgA = a.damageDealt.slots.find((s) => s.slot === slot)?.dmg ?? 0;
    const dmgB = b.damageDealt.slots.find((s) => s.slot === slot)?.dmg ?? 0;
    add(row(`  Slot ${slot} (${name})`, dmgA, dmgB, numDelta(dmgA, dmgB)));
  }
  add('  *Note: Over-credits with multiple fighters; hits from other COMs may be counted.');
  add();

  add('Action Mix (source share)');
  const allSources = new Set([
    ...Object.keys(a.actionMix.sources),
    ...Object.keys(b.actionMix.sources),
  ]);
  for (const src of ['student', 'reflex', 'idle', ...allSources]) {
    if (!allSources.has(src)) continue;
    allSources.delete(src);
    const cntA = a.actionMix.sources[src] || 0;
    const cntB = b.actionMix.sources[src] || 0;
    const pctA = a.actionMix.liveTicksCount > 0 ? (cntA / a.actionMix.liveTicksCount) * 100 : 0;
    const pctB = b.actionMix.liveTicksCount > 0 ? (cntB / b.actionMix.liveTicksCount) * 100 : 0;
    add(row(`  ${src}`, `${pctA.toFixed(1)}% (${cntA})`, `${pctB.toFixed(1)}% (${cntB})`, pctDelta(pctA, pctB)));
  }
  add();

  add('Action Mix (top actions by frequency)');
  const unionActions = new Set([
    ...a.actionMix.topActions.slice(0, 7).map((x) => x.action),
    ...b.actionMix.topActions.slice(0, 7).map((x) => x.action),
  ]);
  for (const act of unionActions) {
    const itemA = a.actionMix.topActions.find((x) => x.action === act);
    const itemB = b.actionMix.topActions.find((x) => x.action === act);
    const strA = itemA ? `${itemA.pct.toFixed(1)}% (${itemA.count})` : '0.0% (0)';
    const strB = itemB ? `${itemB.pct.toFixed(1)}% (${itemB.count})` : '0.0% (0)';
    const delta = pctDelta(itemA?.pct ?? 0, itemB?.pct ?? 0);
    add(row(`  ${act}`, strA, strB, delta));
  }
  add();

  add('Decision Latency & Usage');
  const fmtLat = (lat) => (lat !== null ? `${lat} ms` : 'not available');
  add(row('  Latency p50', fmtLat(a.latency.p50), fmtLat(b.latency.p50), (a.latency.p50 && b.latency.p50) ? numDelta(a.latency.p50, b.latency.p50, ' ms') : '-'));
  add(row('  Latency p95', fmtLat(a.latency.p95), fmtLat(b.latency.p95), (a.latency.p95 && b.latency.p95) ? numDelta(a.latency.p95, b.latency.p95, ' ms') : '-'));
  add(row('  Latency max', fmtLat(a.latency.max), fmtLat(b.latency.max), (a.latency.max && b.latency.max) ? numDelta(a.latency.max, b.latency.max, ' ms') : '-'));

  const fmtMiss = (lat) => {
    if (lat.missRate === null) return 'not available';
    return `${lat.missRate.toFixed(1)}% (${lat.misses}/${lat.totalJudgements})`;
  };
  add(row('  Miss rate', fmtMiss(a.latency), fmtMiss(b.latency), (a.latency.missRate !== null && b.latency.missRate !== null) ? pctDelta(a.latency.missRate, b.latency.missRate) : '-'));

  const fmtTok = (tok) => (tok !== null ? tok.toFixed(1) : 'not available');
  add(row('  Mean input tokens', fmtTok(a.latency.meanInputTokens), fmtTok(b.latency.meanInputTokens), (a.latency.meanInputTokens && b.latency.meanInputTokens) ? numDelta(a.latency.meanInputTokens, b.latency.meanInputTokens, '', 1) : '-'));
  add();

  add('Whiff Rate');
  add(row('  Attacks started', a.whiff.attacksStarted, b.whiff.attacksStarted, numDelta(a.whiff.attacksStarted, b.whiff.attacksStarted)));
  add(row(
    '  Attacks whiffed',
    `${a.whiff.attacksWhiffed} (${a.whiff.whiffRate.toFixed(1)}%)`,
    `${b.whiff.attacksWhiffed} (${b.whiff.whiffRate.toFixed(1)}%)`,
    `${numDelta(a.whiff.attacksWhiffed, b.whiff.attacksWhiffed)} (${pctDelta(a.whiff.whiffRate, b.whiff.whiffRate)})`
  ));
  add();

  add('Time in Reach');
  add(row(
    `  Inside reach (<= ${a.effectiveMeleeReach})`,
    `${a.timeInReach.insidePct.toFixed(1)}% (${a.timeInReach.insideCount})`,
    `${b.timeInReach.insidePct.toFixed(1)}% (${b.timeInReach.insideCount})`,
    `${pctDelta(a.timeInReach.insidePct, b.timeInReach.insidePct)} (${numDelta(a.timeInReach.insideCount, b.timeInReach.insideCount)})`
  ));
  add(row(
    `  Outside reach (> ${a.effectiveMeleeReach})`,
    `${a.timeInReach.outsidePct.toFixed(1)}% (${a.timeInReach.outsideCount})`,
    `${b.timeInReach.outsidePct.toFixed(1)}% (${b.timeInReach.outsideCount})`,
    `${pctDelta(a.timeInReach.outsidePct, b.timeInReach.outsidePct)} (${numDelta(a.timeInReach.outsideCount, b.timeInReach.outsideCount)})`
  ));
  add();

  add('Confidence Against Outcome (mean HP delta / +30 ticks)');
  const fmtBucket = (bkt) => (bkt.meanHpDelta !== null ? `${bkt.meanHpDelta >= 0 ? '+' : ''}${bkt.meanHpDelta.toFixed(2)} (${bkt.count} dec)` : 'not available');
  add(row('  Low (<0.3)', fmtBucket(a.confidenceOutcome.low), fmtBucket(b.confidenceOutcome.low), '-'));
  add(row('  Medium (<0.5)', fmtBucket(a.confidenceOutcome.medium), fmtBucket(b.confidenceOutcome.medium), '-'));
  add(row('  High (>=0.5)', fmtBucket(a.confidenceOutcome.high), fmtBucket(b.confidenceOutcome.high), '-'));
  add();

  add('Options Offered');
  const fmtAvgOpts = (opts) => (opts.avgOffered !== null ? opts.avgOffered.toFixed(2) : 'not available');
  add(row(
    '  Mean options offered',
    fmtAvgOpts(a.optionsOffered),
    fmtAvgOpts(b.optionsOffered),
    (a.optionsOffered.avgOffered && b.optionsOffered.avgOffered) ? numDelta(a.optionsOffered.avgOffered, b.optionsOffered.avgOffered, '', 2) : '-'
  ));
  add(row(
    '  Never chosen count',
    `${a.optionsOffered.neverChosen.length} of ${a.optionsOffered.totalDistinctOffered}`,
    `${b.optionsOffered.neverChosen.length} of ${b.optionsOffered.totalDistinctOffered}`,
    numDelta(a.optionsOffered.neverChosen.length, b.optionsOffered.neverChosen.length)
  ));
  add('  Never chosen options:');
  add(`    Run A (${a.optionsOffered.neverChosen.length}):`);
  for (const line of wrapList(a.optionsOffered.neverChosen, 6, 95)) add(line);
  add(`    Run B (${b.optionsOffered.neverChosen.length}):`);
  for (const line of wrapList(b.optionsOffered.neverChosen, 6, 95)) add(line);
  if (a.utilityCasts || b.utilityCasts) {
    add();
    add('Utility Casts');
    const fmtUtil = (u) => (u ? `${u.useful}u / ${u.wasted}w / ${u.ungraded}? (${u.total})` : 'not available');
    for (const key of ['invisibility', 'shadow_clones']) {
      add(row(`  ${key}`, fmtUtil(a.utilityCasts?.[key]), fmtUtil(b.utilityCasts?.[key]), '-'));
    }
  }
  add('-'.repeat(100));

  return lines.join('\n');
}

function wrapList(items, indent = 2, maxWidth = 80) {
  if (!items.length) return [' '.repeat(indent) + 'none'];
  const prefix = ' '.repeat(indent);
  const lines = [];
  let current = prefix;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const isLast = (i === items.length - 1);
    const piece = item + (isLast ? '' : ', ');

    if (current.length + piece.length > maxWidth && current.trim().length > 0) {
      lines.push(current.trimEnd());
      current = prefix + piece;
    } else {
      current += piece;
    }
  }
  if (current.trim().length > 0) lines.push(current.trimEnd());
  return lines;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));

if (!isMain) {
} else if (args.length === 1) {
  const analysis = analyzeRun(args[0]);
  console.log(formatSingleRun(analysis));
} else if (args.length >= 2) {
  const analysisA = analyzeRun(args[0]);
  const analysisB = analyzeRun(args[1]);
  console.log(formatComparison(analysisA, analysisB));
} else {
  console.log('Usage: node scripts/report-run.mjs <runDir> [<runDirB>]');
}
