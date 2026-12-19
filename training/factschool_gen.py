"""Fact School generator.

python -I training/factschool_gen.py [--out PATH] [--split PATH]"""

from __future__ import annotations

import argparse
import hashlib
import json
import random
import re
import subprocess
import sys
from collections import Counter, defaultdict
from itertools import combinations
from pathlib import Path

HARNESS_DIR = Path(__file__).resolve().parents[1]
OUT_PATH = HARNESS_DIR / "training" / "factschool.jsonl"
SPLIT_PATH = OUT_PATH.parent / "split-final.json"
TAUGHT = [
    "Henry",
    "Woody",
    "Davis",
    "Louis",
    "Firen",
    "Freeze",
    "Dennis",
    "Deep",
    "John",
    "Rudolf",
]

CORE_DIMS = ["does", "timing", "block", "ball_class", "recall", "other"]

TRAIN_VARIANTS = 3
TEST_VARIANTS = 2
STATE_PER_FIGHTER = 20
STATE_TRAIN_PER_FIGHTER = 16

# No single kind may dominate the train split (12% bar). Stateless rows are
# capped by teaching fewer option-set variants for the biggest kinds; the
# state-grounded rows are capped per fact below (KIND_GROUND_TRAIN). Both
# caps are reported by the coverage printout; the verify script rechecks.
KIND_TRAIN_VARIANTS = {
    "follow_up_link": 1,
    "what_it_does": 2,
    "falling_body_hit": 2,
    "ball_reflect": 2,
    "hold_components": 2,
    "punch_vs_ball": 2,
}
# Grounded train rows per fact (test stays GROUND_TEST_PER_FACT). Small
# presence-checked kinds keep 6; the wide move-covering kinds take fewer so
# falling_body_hit / ball_reflect stay under the 12% bar (see report).
KIND_GROUND_TRAIN = {
    "falling_body_hit": 1,
    "ball_reflect": 1,
    "dizzy_impacts": 5,
    "hold_components": 6,
    "ball_class_clash": 6,
    "ball_clash": 6,
    "field_vs_object": 6,
    "melee_reach_check": 8,
}



NODE_EXTRACT_FIGHTERS = r"""
const H = new URL('./src', process.env.HARNESS_URL).href;
const { profileFor, framesFor, headerFor, index, weapons } = await import(`${H}/lf2data/tables.mjs`);
const { enemyMoves, enemyMoveNow, specialDesc } = await import(`${H}/state/enemykit.mjs`);
const { takesCombo, nextWindow, linkName, laneSpeed, contactReach, lifeTicks } = await import(`${H}/lf2data/frames.mjs`);
const { renameLink } = await import(`${H}/lf2data/move-names.mjs`);
const { FLIP_LANDING, plainName } = await import(`${H}/state/options.mjs`);
const { F } = await import(`${H}/state/fields.mjs`);
const { meet, onFighter, ICE_TURNS, ICE_BALL, ICE_SWORD, FREEZE, CHASER, DEEP_BALL,
  SUPER_ARROW, FIREN_BALL, BISCUIT } = await import(`${H}/lf2data/interactions.mjs`);
const { mpLoopFrames } = await import(`${H}/lf2data/frames.mjs`);
const { standoffOf, meleeReach } = await import(`${H}/state/bot.mjs`);
const { closeStopAt } = await import(`${H}/executor/actions.mjs`);

const TAUGHT = ['Henry', 'Woody', 'Davis', 'Louis', 'Firen', 'Freeze', 'Dennis', 'Deep', 'John', 'Rudolf'];
const EFFECT_ITR = new Set([0, 1, 3, 6, 10, 11, 15, 16]);
const EFFECT_STATES = new Set([400, 401, 500, 501, 1700, 9995, 9996]);
const projectile = (id, cls = 'normal') => ({ kind: 'ball', cls, id });
const strike = (effect = 0, by, held) => ({ kind: 'strike', effect, by, held });
const ordinaryBall = projectile(FIREN_BALL);
const piercingBall = projectile(BISCUIT, 'piercing');
const breaker = projectile(204, 'breaker');
const chaser = projectile(CHASER);
const field = { kind: 'field' };

function meetings(object, rivals) {
  return Object.fromEntries(Object.entries(rivals).flatMap(([key, rival]) => {
    const result = meet(object, rival);
    return result.ours === 'unsettled' || result.theirs === 'unsettled' ? [] : [[key, result]];
  }));
}

function guardSequence(m) {
  let guard = 0;
  const sequence = [];
  for (const [i, bdefend] of (m.hitGuard ?? []).entries()) {
    if (i) guard = Math.max(0, guard - Math.max(0, m.hitAt[i] - m.hitAt[i - 1] - 5));
    const hit = onFighter({ bdefend, injury: m.hitDamages[i] }, { blocking: true, guard });
    sequence.push(hit);
    if (hit.result !== 'block_holds') break;
    guard = hit.guardAfter;
  }
  return sequence;
}

function holdData(frames) {
  const point = (id) => frames[id].cpoint.find((c) => c.kind === 1);
  const { aaction, taction, decrease } = point(121);
  const punch = chainOf(frames, aaction).slice(0, 2);
  const cost = punch.reduce((sum, { id, frame }, i) => sum + (frame.wait + i) * point(id).decrease, 0);
  return {
    catchCost: frames[120].wait * point(120).decrease,
    idleCost: -decrease,
    punchCost: cost,
    punchDamage: point(punch.at(-1).id).injury,
    throwDamage: Math.max(...chainOf(frames, Math.abs(taction)).map(({ frame }) =>
      frame.cpoint?.find((c) => c.kind === 1)?.throwinjury ?? 0)),
  };
}

function chainOf(frames, entry) {
  const out = [];
  for (let id = entry, n = 0; n < 40 && frames?.[id] && !out.some((c) => c.id === id); n++) {
    out.push({ id, frame: frames[id] });
    const next = frames[id].next;
    if (typeof next !== 'number' || next <= 0 || next >= 999) break;
    id = next;
  }
  return out;
}

function playedFrom(frames, id, action) {
  const seen = new Set();
  const todo = [action ?? 0];
  while (todo.length && seen.size < 80) {
    for (let f = todo.pop(), n = 0; n < 40 && frames[f] && !seen.has(f); n++) {
      seen.add(f);
      for (const o of frames[f].opoint ?? []) if (o.oid === id) todo.push(o.action);
      const next = frames[f].next;
      if (typeof next !== 'number' || next <= 0 || next >= 999) break;
      f = next;
    }
  }
  return [...seen].map((f) => frames[f]);
}

function ballOf(id, action) {
  const row = index.find((r) => r.id === id);
  const frames = framesFor(id);
  if (!row || !frames) return null;
  if (row.type !== 3) return { cls: 'thrown', name: plainName(row.file), object: { kind: 'weapon', id } };
  const live = playedFrom(frames, id, action).filter((f) => (f.itr ?? []).length || (f.bdy ?? []).length);
  if (!live.length) return null;
  if (live.every((f) => (f.itr ?? []).every((it) => it.effect === 20))) return null;
  const states = new Set(live.map((f) => f.state));
  const cls = live.some((f) => (f.itr ?? []).some((it) => it.kind === 15 || it.kind === 16)) ? 'whirl'
    : states.has(3005) ? 'strongest'
    : states.has(3006) ? 'piercing'
    : states.has(18) ? 'flame'
    : states.has(15) ? 'column'
    : 'normal';
  const object = ['normal', 'piercing', 'strongest'].includes(cls)
    ? projectile(id, cls === 'strongest' ? 'breaker' : cls) : { kind: cls };
  return { cls, ice: id === ICE_BALL, object };
}

function moveBall(frames, m) {
  for (const { frame } of chainOf(frames, m.entry)) {
    for (const o of frame.opoint ?? []) {
      const b = ballOf(o.oid, o.action);
      if (b) return b;
    }
  }
  return null;
}

function groundFireInfo(chain) {
  for (const { frame } of chain) {
    for (const o of frame.opoint ?? []) {
      const of = framesFor(o.oid);
      if (of?.[o.action]?.name !== 'ground_fire') continue;
      for (let id = o.action, n = 0; of[id] && n < 12; id = of[id].next, n++) {
        const hit = (of[id].itr ?? []).find((i) => i.kind === 0 && i.injury);
        if (!hit) continue;
        return {
          injury: hit.injury,
          vrest: hit.vrest ?? null,
          knocksDown: (hit.fall ?? 0) > 60,
          setsOnFire: hit.effect === 20,
          guard: hit.bdefend ?? 0,
        };
      }
    }
  }
  return null;
}

function noBodyOf(chain) {
  let tick = 0;
  let first = null;
  let last = null;
  for (const { frame } of chain) {
    const dur = (frame.wait ?? 0) + 1;
    if (!frame.bdy || frame.bdy.length === 0) {
      if (first === null) first = tick;
      last = tick + dur - 1;
    }
    tick += dur;
  }
  if (first === null) return null;
  return { startTick: first, endTick: last, totalTicks: tick, allTicks: first === 0 && last === tick - 1 };
}

// The landing crouch (frame 215) facts (L7): Defend rolls (frame 102), Jump dashes
// (213/214). Counted here off the frame tables, never pasted from prose.
// - a roll's bodyless ticks: frames whose bdy is empty, which nothing can hit;
// - a roll's own recovery crouch (219 crouch2) and its ticks;
// - a dash's air ticks and the distance it carries (dash_distance per tick, px.js
//   this.Cs=this.e0.tr on the landing frames @873946, whose fields are
//   frames 213/214/216/217 of the crouch chain); the dash's frames carry body
//   boxes, so it can be hit mid-dash.
function landingOf(frames, header) {
  const walk = (start) => {
    const out = [];
    const seen = new Set();
    for (let id = start; frames[id] && !seen.has(id);) {
      seen.add(id);
      out.push(frames[id]);
      const next = frames[id].next;
      if (typeof next !== 'number' || next <= 0 || next >= 999) break;
      id = next;
    }
    return out;
  };
  const ticks = (list) => list.reduce((n, f) => n + (f.wait ?? 0) + 1, 0);
  const roll = walk(102);
  const bodyless = roll.filter((f) => !(f.bdy ?? []).length);
  const dash = walk(213);
  const dashAir = ticks(dash);
  const perTick = header?.dash_distance ?? 0;
  return {
    crouchFrame: FLIP_LANDING,
    crouchTicks: (frames[FLIP_LANDING]?.wait ?? 0) + 1,
    rollBodyless: ticks(bodyless),
    rollBodylessFrames: [bodyless[0]?.id, bodyless.at(-1)?.id],
    dashAir,
    dashPerTick: perTick,
    dashDistance: Math.round(dashAir * perTick),
    dashHasBody: dash.some((f) => (f.bdy ?? []).length > 0),
  };
}

function isNonCosmeticSpawn(oid, action) {
  const row = index.find((r) => r.id === oid);
  if (!row) return false;
  if (row.type === 0 || row.type === 1 || row.type === 2) return true;
  const f = framesFor(oid);
  if (!f) return false;
  let cur = action ?? 0;
  const seen = new Set();
  for (let i = 0; i < 20 && f[cur] && !seen.has(cur); i++) {
    seen.add(cur);
    if ((f[cur].itr ?? []).length || (f[cur].bdy ?? []).length) return true;
    const next = f[cur].next;
    if (typeof next !== 'number' || next <= 0 || next >= 999) break;
    cur = next;
  }
  return false;
}

function utilityEffectTick(chain, m) {
  if (m.effect === 'lift' && m.hitTicks) return m.hitTicks;
  if (m.effect === 'invisible' && m.hitTicks) return m.hitTicks;
  let elapsed = 0;
  for (const { frame } of chain) {
    const hasItr = (frame.itr ?? []).some((it) => EFFECT_ITR.has(it.kind));
    const hasState = EFFECT_STATES.has(frame.state);
    const hasSpawn = (frame.opoint ?? []).some((o) => isNonCosmeticSpawn(o.oid, o.action ?? 0));
    if (hasItr || hasState || hasSpawn) {
      if (elapsed > 0) return elapsed;
    }
    elapsed += (frame.wait ?? 0) + 1;
  }
  return m.hitTicks ?? elapsed;
}

function followUps(frames, fighter) {
  const links = Object.entries(frames).flatMap(([id, f]) => {
    const from = Number(id);
    const win = nextWindow(frames, from);
    return (win?.links ?? []).filter((l) => l.frame === from).map((l) => {
      const path = chainOf(frames, from).map((x) => x.id);
      return { ...l, source: renameLink(fighter, f.name, from), name: linkName(frames, l, win.links, fighter),
        frames: path.slice(0, path.indexOf(l.endFrame) + 1) };
    });
  });
  return links.filter((l) => !links.some((other) =>
    other.key === l.key && other.to === l.to && other.frames.length > l.frames.length && other.frames.includes(l.frame)));
}

function attackFacts(frames, m, chain) {
  const strike = m.leaps && m.followUp?.includes('attack')
    ? [...chain, ...chain.flatMap(({ frame }) => frame.transitions?.a
      ? chainOf(frames, Math.abs(frame.transitions.a)) : [])]
    : chain;
  const bodyHits = (f) => (f.itr ?? []).filter((it) =>
    [3, 10, 11].includes(it.kind) || ([0, 6, 9, 15, 16].includes(it.kind) && it.injury > 0 && it.effect !== 4));
  const direct = strike.flatMap(({ frame }) => bodyHits(frame));
  const spawned = chain.flatMap(({ frame }) => (frame.opoint ?? []).flatMap((o) => {
    const row = index.find((r) => r.id === o.oid);
    return row && [1, 2, 3].includes(row.type)
      ? playedFrom(framesFor(o.oid), o.oid, o.action).flatMap(bodyHits) : [];
  }));
  const falls = (hits) => [...new Set(hits.map((it) => it.fall || 20))].sort((a, b) => a - b);
  let elapsed = 0;
  const offsets = new Map();
  const lane = [];
  for (const { id, frame } of chain) {
    offsets.set(id, elapsed);
    const speed = laneSpeed(frame, m.header);
    const duration = (frame.wait ?? 0) + 1;
    if (speed != null) lane.push({ id, speed, start: elapsed, duration });
    elapsed += duration;
  }
  const loopStart = offsets.get(chain.at(-1)?.frame.next) ?? null;
  const strikesBall = strike.flatMap(({ frame }) => (frame.itr ?? []).filter((it) => it.kind === 0 && it.effect !== 20));
  return {
    directFalls: falls(direct.filter((it) => ![10, 11].includes(it.kind))),
    spawnedFalls: falls(spawned),
    hitFalls: m.hitFalls ?? [],
    lifts: direct.some((it) => [10, 11].includes(it.kind)),
    strikeBall: strikesBall.length ? meet(
      { kind: 'strike', effect: strikesBall[0].effect, by: m.by }, ordinaryBall) : null,
    lane,
    loopStart,
  };
}

const out = {};
for (const name of TAUGHT) {
  const row = index.find((r) => r.type === 0 && r.character?.toLowerCase() === name.toLowerCase());
  const id = row.id;
  const p = profileFor(name);
  const fr = framesFor(id);
  const header = headerFor(name);
  const allLines = enemyMoves({ id, name }) ?? [];
  const specialLines = allLines.filter((l) => /^\d+ MP:/.test(l));
  const basicGuardLine = allLines.find((l) => l.startsWith('Its ')) ?? null;

  const allyOnly = (x) => x.effect === 'heal_ally' || x.effect === 'teleport_to_ally';
  const specials = p.moves.filter((x) => x.category === 'special' && !x.needsWeapon && !allyOnly(x));
  if (specials.length !== specialLines.length) {
    throw new Error(`Mismatch for ${name}: ${specials.length} specials vs ${specialLines.length} lines`);
  }

  const loopFrames = mpLoopFrames(fr);
  const mapped = specials.map((m, i) => {
    const chain = chainOf(fr, m.entry);
    const looping = chain.filter(({ id: fid }) => loopFrames.has(fid)).map(({ id: fid }) => fid);
    const spawned = m.kind === 'ranged' ? moveBall(fr, m) : null;
    const ball = !m.form || ['flame', 'whirl'].includes(spawned?.cls) ? spawned : null;
    let line = specialLines[i];
    const clashes = ball ? meetings(ball.object, {
      normal: ordinaryBall, piercing: piercingBall, breaker, punch: strike(),
      weapon: { kind: 'weapon' },
    }) : {};
    if (clashes.punch?.ours === 'sent_back_homes') {
      line = line.replace(/a punch or kick of yours (?:sends it back|makes it vanish)/,
        'a plain non-ice punch or kick sends it back and it chases again');
    } else if (clashes.punch?.ours === 'stops' && ball.cls === 'normal') {
      line = line.replace('a punch or kick of yours makes it vanish', 'a plain non-ice punch or kick of yours makes it vanish');
    }
    const phases = (m.falloff ?? []).filter((band) => band.fall != null && band.bdefend != null).map((band) => {
      const hit = { fall: band.fall, bdefend: band.bdefend, injury: band.injury };
      return { to: band.to, open: onFighter(hit, {}).result,
        blocked: onFighter(hit, { blocking: true }).result };
    });
    if (phases.length > 1) {
      line = line.replace(', knocking you down.', '. It knocks down a fresh fighter in its first phase only.')
        .replace('Blocking it breaks your block.', 'Against a fresh block, its first two phases break the guard after the hit.');
    }
    specialLines[i] = line;
    const lineMp = Number(line.split(' MP:', 1)[0]);
    const wObj = m.effect === 'weapon' && m.weaponId != null
      ? Object.values(weapons ?? {}).find((x) => x.id === m.weaponId) : null;
    const weapon = wObj?.attacks?.normal ? {
      id: wObj.id,
      normalDamage: wObj.attacks.normal.injury,
      runDamage: wObj.attacks.run?.injury ?? null,
      jumpDamage: wObj.attacks.jump?.injury ?? null,
      dashDamage: wObj.attacks.dash?.injury ?? null,
      dashBdefend: wObj.attacks.dash?.bdefend ?? null,
      freezes: Object.values(wObj.attacks).some((x) => x.effect === 3),
      weaponHp: wObj.weaponHp ?? null,
      dropHurt: wObj.dropHurt ?? null,
    } : null;

    let animTicks = 0;
    for (const { frame } of chain) animTicks += (frame.wait ?? 0) + 1;

    let fieldSpawnTick = null;
    let shieldActiveTicks = null;
    if (m.shield) {
      let el = 0;
      for (const { frame } of chain) {
        const op = (frame.opoint ?? []).find((o) => isNonCosmeticSpawn(o.oid, o.action ?? 0));
        if (op) {
          fieldSpawnTick = el;
          shieldActiveTicks = lifeTicks(framesFor(op.oid), op.action ?? 0);
          break;
        }
        el += (frame.wait ?? 0) + 1;
      }
    }

    return {
      name: m.name,
      entry: m.entry,
      kind: m.kind,
      effect: m.effect ?? null,
      becomes: m.becomes ?? null,
      look: enemyMoveNow({ id, name, frame: m.entry }) ?? null,
      whatItDoes: (m.shield || m.kind === 'utility') ? specialDesc(m, { frames: fr }).whatItDoes : null,
      line,
      mp: m.mp ?? 0,
      lineMp,
      hpCost: m.hpCost ?? 0,
      hpBelow: m.hpBelow ?? null,
      allowedWhenShort: !!m.allowedWhenShort,
      damage: m.damage ?? null,
      hits: m.hits ?? null,
      hitDamages: m.hitDamages ?? null,
      hitAt: m.hitAt ?? [],
      guardSequence: guardSequence(m),
      phaseOutcomes: phases,
      reach: m.reach ?? null,
      hitReach: m.hitReach ?? null,
      range: m.range ?? null,
      travel: m.travel ?? null,
      area: m.area ?? null,
      startupTicks: m.startupTicks ?? null,
      hitTicks: m.hitTicks ?? null,
      effectTick: m.kind === 'utility' ? utilityEffectTick(chain, m) : (m.hitTicks ?? m.startupTicks ?? null),
      loopFrames: looping,
      animTicks,
      fieldSpawnTick,
      shieldActiveTicks,
      speed: m.speed ?? null,
      flightTicks: m.flightTicks ?? null,
      knocksDown: !!m.knocksDown,
      fall: m.fall ?? null,
      bdefend: m.bdefend ?? null,
      breaksBlockAt: m.breaksBlockAt ?? null,
      blockedHits: m.blockedHits ?? null,
      form: m.form ?? null,
      element: m.element ?? null,
      clash: m.clash ?? null,
      homes: !!m.homes,
      leaps: !!m.leaps,
      followUp: m.followUp ?? null,
      held: m.held ?? null,
      volley: m.volley ?? null,
      drifts: m.drifts ?? null,
      onFrozen: m.onFrozen ?? null,
      shield: m.shield ?? null,
      hiddenTicks: m.hiddenTicks ?? null,
      clones: m.clones ?? null,
      lift: m.lift ?? null,
      goneTicks: m.goneTicks ?? null,
      bodyTicks: m.bodyTicks ?? null,
      endsInto: m.endsInto ?? null,
      ball,
      clashes,
      singleBlock: m.bdefend == null ? null : onFighter(
        { bdefend: m.bdefend }, { blocking: true }).result,
      groundFire: groundFireInfo(chain),
      weapon,
      // One miss distance per move, read off the move (computed once in
      // src/lf2data/profile.mjs). Never recomputed here.
      deadzone: m.spawnDeadzone ?? null,
      noBody: noBodyOf(chain),
      fromGuard: takesCombo(fr, 110, m.input),
      ...attackFacts(fr, { ...m, header, by: id }, chain),
    };
  });

  const basics = [];
  for (const m of p.moves.filter((x) => x.category !== 'special' && !x.needsWeapon)) {
    const chain = chainOf(fr, m.entry);
    basics.push({ name: m.name, kind: m.kind, hits: m.hits ?? null,
      hitDamages: m.hitDamages ?? null, hitAt: m.hitAt ?? [],
      ...attackFacts(fr, { ...m, header, by: id }, chain) });
  }

  const seenMelee = new Set();
  const meleeReaches = [];
  for (const m of p.moves.filter((x) => x.kind === 'melee' && !x.needsWeapon && !x.shield)) {
    if (seenMelee.has(m.name)) continue;
    seenMelee.add(m.name);
    const depthWidths = chainOf(fr, m.entry).flatMap(({ frame }) =>
      (frame.itr ?? []).filter((box) => box.kind === 0 && box.injury > 0).map((box) => box.zwidth || 16));
    if (!depthWidths.length) continue;
    meleeReaches.push({
      name: m.name,
      category: m.category,
      contactReach: contactReach(m),
      minDepth: Math.min(...depthWidths),
      maxDepth: Math.max(...depthWidths),
      travel: m.travel ?? 0,
      leaps: !!m.leaps,
    });
  }

  out[name] = {
    id,
    archetype: p.archetype,
    specialLines,
    basicGuardLine,
    basics,
    specials: mapped,
    meleeReaches,
    followUps: followUps(fr, name),
    walkingSpeedz: header.walking_speedz,
    landingCrouch: fr[FLIP_LANDING]?.name === 'crouch' ? FLIP_LANDING : null,
    landing: landingOf(fr, header),
    // "Close the distance" stops by MP (L1, L32). Both stops come from the
    // harness's own code path (src/executor/actions.mjs closeStopAt), read here,
    // never restated: with the MP for the cheapest ranged move it stops at this
    // fighter's shooting range (standoffOf); without it, just outside the
    // enemy's punch reach (meleeReach(enemy) + CLOSE_SLACK, 40). The enemy's
    // reach is not a single number, so the stateless row states the rule and the
    // grounded rows carry the actual stop.
    close: {
      cheapestRangedMp: p.cheapestRangedMp ?? null,
      hasRanged: !!p.hasRanged,
      standoff: standoffOf(p),
      ownMeleeReach: meleeReach(p),
    },
    hold: holdData(fr),
  };
}

const clsOfObject = (id) => {
  const row = index.find((r) => r.id === id);
  const fr = framesFor(id);
  if (!fr) return null;
  if (row && (row.type === 1 || row.type === 2)) return 'thrown';
  const states = new Set(Object.values(fr).map((f) => f.state));
  const whirl = Object.values(fr).some((f) => (f.itr ?? []).some((it) => it.kind === 15 || it.kind === 16));
  if (whirl) return 'whirl';
  if (states.has(3005)) return 'strongest';
  if (states.has(3006)) return 'piercing';
  if (states.has(18)) return 'flame';
  if (states.has(15)) return 'column';
  if (states.has(3000)) return 'normal';
  return null;
};
const iceTargets = [...ICE_TURNS].map((id) => ({
  id,
  cls: clsOfObject(id),
  ...meetings(projectile(id), {
    ice_ball: projectile(ICE_BALL), freeze_punch: strike(0, FREEZE), ice_sword: strike(3, null, ICE_SWORD),
  }),
}));
const rules = {
  classTable: Object.fromEntries(Object.entries({ normal: ordinaryBall, piercing: piercingBall, breaker })
    .map(([key, ball]) => [key, meetings(ball, { normal: ordinaryBall, piercing: piercingBall, breaker })])),
  field: meetings(field, { normal: ordinaryBall, chaser, energy_disk: piercingBall, breaker,
    deep: projectile(DEEP_BALL), arrow: projectile(SUPER_ARROW),
    weapon: { kind: 'weapon' }, column: { kind: 'column' } }),
  chaserMelee: meet(chaser, strike(4)),
  heldSwing: meet(strike(0, null, 1), ordinaryBall),
  // The reflect boundaries (D6, the owner 12-19 "agreed"): the objects a punch
  // or a held sword does NOT turn, and the two normal balls it sends back
  // unchanged. Targets: a piercing ball (Henry's super arrow, John's disk), a
  // ball-breaker (Henry's/Louis's wind), Firen's fire ball (210, sent back as
  // fire), Freeze's own ice ball (209, sent back). Computed with meet, so the
  // answer is the engine's (B2 cancels piercing/breaker, B3 sends the rest).
  reflect: {
    plain: Object.fromEntries(Object.entries({ piercing: piercingBall, breaker,
      fireball: projectile(FIREN_BALL), iceball: projectile(ICE_BALL) }).map(([k, v]) => [k, meet(strike(0), v)])),
    fist: Object.fromEntries(Object.entries({ piercing: piercingBall, breaker,
      fireball: projectile(FIREN_BALL), iceball: projectile(ICE_BALL) }).map(([k, v]) => [k, meet(strike(0, FREEZE), v)])),
    sword: Object.fromEntries(Object.entries({ piercing: piercingBall, breaker,
      fireball: projectile(FIREN_BALL), iceball: projectile(ICE_BALL) }).map(([k, v]) => [k, meet(strike(3, null, ICE_SWORD), v)])),
  },
  iceTargets,
  targetClasses: Object.fromEntries(iceTargets.map((t) => [t.id, t.cls])),
  landingLoss: F.landingLoss,
};
process.stdout.write(JSON.stringify({ fighters: out, rules }));
"""


NODE_SAMPLE_STATES = r"""
import fs from 'node:fs';
import path from 'node:path';

const H = new URL('./src', process.env.HARNESS_URL).href;
const { profileFor, index } = await import(`${H}/lf2data/tables.mjs`);
const { semanticState } = await import(`${H}/state/arena.mjs`);
const { offer } = await import(`${H}/executor/policies.mjs`);
const { studentCopy } = await import(`${H}/state/student.mjs`);

const TAUGHT = ['Henry', 'Woody', 'Davis', 'Louis', 'Firen', 'Freeze', 'Dennis', 'Deep', 'John', 'Rudolf'];
const TAUGHT_SET = new Set(TAUGHT);
// Saved games live outside this worktree (read-only); RUNS_DIR points at them.
const RUNS = process.env.RUNS_DIR || path.join(process.env.HARNESS_DIR, 'runs');
const NEED = Number(process.env.FS_NEED || '20');
const MAX_PER_RUN = Number(process.env.FS_MAX_PER_RUN || '2');
const COST = /(?:^| )MP cost (\d+)\./;
const EXCLUDED = new Set(JSON.parse(process.env.FS_EXCLUDED_RUNS || '[]'));
const TEST_TICKS = JSON.parse(process.env.FS_TEST_TICKS || '{}');
const TEST_WINDOW = Number(process.env.FS_TEST_WINDOW || '0');

const dirs = fs.readdirSync(RUNS).filter((d) => !d.startsWith('.')).sort().reverse();

const priceSamples = Object.fromEntries(TAUGHT.map((f) => [f, []]));
const recallSamples = Object.fromEntries(TAUGHT.map((f) => [f, []]));

for (const d of dirs) {
  if (TAUGHT.every((f) => priceSamples[f].length >= NEED && recallSamples[f].length >= NEED)) break;
  if (EXCLUDED.has(d)) continue;
  const mf = path.join(RUNS, d, 'manifest.json');
  const jf = path.join(RUNS, d, 'judgements.jsonl');
  if (!fs.existsSync(mf) || !fs.existsSync(jf)) continue;
  let meta;
  try {
    meta = JSON.parse(fs.readFileSync(mf, 'utf8'));
  } catch { continue; }
  // Fact School samples only scored-calibre games: crazy, never forced, never a
  // mirror, new enough to have full manifests (the same bar make-split rules).
  if (!meta?.endedAt) continue;
  if (meta.difficulty !== 'crazy' || meta.policy === 'force') continue;
  if (d.slice(0, 10) < '2026-10-22') continue;
  if (!meta.character || !meta.vs || !TAUGHT_SET.has(meta.character) || !TAUGHT_SET.has(meta.vs)) continue;
  if (meta.character.toLowerCase() === meta.vs.toLowerCase()) continue;
  const raw = fs.readFileSync(jf, 'utf8');
  const lines = raw.split('\n').filter(Boolean);
  if (!lines.length) continue;

  let first;
  try { first = JSON.parse(lines[0]); } catch { continue; }
  const meName0 = first?.arena?.me?.name;
  const enName0 = first?.arena?.threats?.[0]?.name;
  if (!meta.vs && meName0 && enName0 && meName0.toLowerCase() === enName0.toLowerCase()) continue;
  const wantPrice = TAUGHT_SET.has(meName0) && priceSamples[meName0].length < NEED;
  const wantRecall = TAUGHT_SET.has(enName0) && recallSamples[enName0].length < NEED;
  if (!wantPrice && !wantRecall) continue;

  let gotP = 0;
  let gotR = 0;
  const startIdx = lines.length > 10 ? Math.floor(lines.length * 0.2) : 0;
  const step = Math.max(1, Math.floor((lines.length - startIdx) / 20));
  for (let i = startIdx; i < lines.length && (gotP < MAX_PER_RUN || gotR < MAX_PER_RUN); i += step) {
    let j;
    try { j = JSON.parse(lines[i]); } catch { continue; }
    if (Object.hasOwn(TEST_TICKS, d) && TEST_TICKS[d].some((tick) => Math.abs(j.tick - tick) <= TEST_WINDOW)) continue;
    const a = j.arena;
    if (!a?.me || !a.threats?.length) continue;
    if (a.me.turnedFrom != null) continue;
    const mn = a.me.name;
    const en = a.threats[0].name;
    if (!TAUGHT_SET.has(mn) || !TAUGHT_SET.has(en) || mn.toLowerCase() === en.toLowerCase()) continue;
    const prof = profileFor(mn);
    if (!prof) continue;
    const arena = { ...a, nearest: a.threats[0]?.gap ?? Infinity };

    let st;
    try {
      const rawSt = semanticState({ arena, profile: prof });
      st = studentCopy({ state: rawSt, questions: {}, arena }).state;
    } catch { continue; }

    if (!st?.me?.name || !Array.isArray(st?.threats) || !st.threats.length) continue;
    if (st.threats.some((t) => !TAUGHT_SET.has(t.name) || 'special_moves' in t)) continue;

    if (wantPrice && gotP < MAX_PER_RUN && priceSamples[mn].length < NEED) {
      let opts;
      try { opts = offer(arena, prof); } catch { continue; }
      const mp = Math.min(a.me.mp ?? 0, 500);
      const costs = {};
      for (const [k, v] of Object.entries(opts)) {
        if (!k.startsWith('special_')) continue;
        const m = COST.exec(String(v || ''));
        if (m && !String(v).includes('still works when MP runs out')) costs[k] = Number(m[1]);
      }
      const pay = Object.keys(costs).filter((k) => costs[k] <= mp).sort();
      const cant = Object.keys(costs).filter((k) => costs[k] > mp).sort();
      if (pay.length && cant.length) {
        priceSamples[mn].push({
          run: d,
          tick: j.tick,
          me: mn,
          enemy: en,
          mp,
          pay,
          cant,
          costs,
          source: 'logged',
          state: st,
        });
        gotP++;
      }
    }

    if (wantRecall && gotR < MAX_PER_RUN && recallSamples[en].length < NEED) {
      recallSamples[en].push({
        run: d,
        tick: j.tick,
        me: mn,
        enemy: en,
        source: 'logged',
        state: st,
      });
      gotR++;
    }
  }
}

function synthState(meName, enName, mp) {
  const meRow = index.find((r) => r.type === 0 && r.character?.toLowerCase() === meName.toLowerCase());
  const enRow = index.find((r) => r.type === 0 && r.character?.toLowerCase() === enName.toLowerCase());
  const prof = profileFor(meName);
  const arena = {
    me: {
      slot: 0, name: meName, id: meRow.id, x: 250, y: 0, z: 400, hp: 460, darkHp: 500, hpMax: 500,
      mp, frame: 0, waiting: 0, facing: 'right', team: 10, human: true, alive: true, guard: 0, fall: 0, vy: 0, lifted: false,
    },
    threats: [{
      slot: 1, name: enName, id: enRow.id, x: 470, y: 0, z: 400, hp: 480, darkHp: 500, hpMax: 500,
      mp: 250, frame: 0, waiting: 0, facing: 'left', team: 20, human: false, alive: true, guard: 0, fall: 0, vy: 0, lifted: false,
      dx: 220, dz: 0, dy: 0, gap: 220, zGap: 0, yGap: 0, range: 220, side: 'right', infront: true, aligned: true, onScreen: true,
      doing: 'neutral', vulnerable: false, helpless: false, zClosing: 0, xClosing: 0, xComing: 0, zSpeed: 0,
    }],
    allies: [], held: null, items: [], energy: [], ownEnergy: [], walls: [], flying: [],
    stageWidth: 794, stageDepth: { top: 332, bottom: 452 }, nearest: 220, answerTicks: 8,
  };
  const rawSt = semanticState({ arena, profile: prof });
  const st = studentCopy({ state: rawSt, questions: {}, arena }).state;
  const opts = offer(arena, prof);
  return { st, opts };
}

for (const f of TAUGHT) {
  const prof = profileFor(f);
  const posMps = [...new Set(prof.moves.filter((m) => m.category === 'special' && m.mp > 0 && !m.allowedWhenShort).map((m) => m.mp))].sort((a, b) => a - b);
  let k = 0;
  while (priceSamples[f].length < NEED && posMps.length >= 2) {
    const en = TAUGHT[(TAUGHT.indexOf(f) + 1 + k % (TAUGHT.length - 1)) % TAUGHT.length];
    const mp = Math.floor((posMps[0] + posMps[posMps.length - 1]) / 2);
    const { st, opts } = synthState(f, en, mp);
    const costs = {};
    for (const [optK, optV] of Object.entries(opts)) {
      if (!optK.startsWith('special_')) continue;
      const m = COST.exec(String(optV || ''));
      if (m && !String(optV).includes('still works when MP runs out')) costs[optK] = Number(m[1]);
    }
    const pay = Object.keys(costs).filter((x) => costs[x] <= mp).sort();
    const cant = Object.keys(costs).filter((x) => costs[x] > mp).sort();
    if (pay.length && cant.length) {
      priceSamples[f].push({ run: `synth_${k}`, tick: 100 + k, me: f, enemy: en, mp, pay, cant, costs, source: 'synthesized', state: st });
    }
    k++;
    if (k > 50) break;
  }
  k = 0;
  while (recallSamples[f].length < NEED) {
    const me = TAUGHT[(TAUGHT.indexOf(f) + 1 + k % (TAUGHT.length - 1)) % TAUGHT.length];
    const { st } = synthState(me, f, 200);
    recallSamples[f].push({ run: `synth_${k}`, tick: 100 + k, me, enemy: f, source: 'synthesized', state: st });
    k++;
  }
}

process.stdout.write(JSON.stringify({ price: priceSamples, recall: recallSamples }));
"""


NODE_SAMPLE_GROUNDED = r"""
import fs from 'node:fs';
import path from 'node:path';

const H = new URL('./src', process.env.HARNESS_URL).href;
const { profileFor, framesFor, index } = await import(`${H}/lf2data/tables.mjs`);
const { runEdgeProof } = await import(new URL('./training/run-edge.mjs', process.env.HARNESS_URL));
const { semanticState, resetFrameMemory } = await import(`${H}/state/arena.mjs`);
const { studentCopy } = await import(`${H}/state/student.mjs`);
const { ICE_BALL } = await import(`${H}/lf2data/interactions.mjs`);
const { contactReach, mpLoopFrames } = await import(`${H}/lf2data/frames.mjs`);
const { offer } = await import(`${H}/executor/policies.mjs`);
const { closeStopAt } = await import(`${H}/executor/actions.mjs`);

const TAUGHT = ['Henry', 'Woody', 'Davis', 'Louis', 'Firen', 'Freeze', 'Dennis', 'Deep', 'John', 'Rudolf'];
const TAUGHT_SET = new Set(TAUGHT);
// Saved games live outside this worktree (read-only); RUNS_DIR points at them.
const RUNS = process.env.RUNS_DIR || path.join(process.env.HARNESS_DIR, 'runs');
const EXCLUDED = new Set(JSON.parse(process.env.FS_EXCLUDED_RUNS || '[]'));
const TEST_TICKS = JSON.parse(process.env.FS_TEST_TICKS || '{}');
const TEST_WINDOW = Number(process.env.FS_TEST_WINDOW || '0');
// At most PER_GAME samples of one situation from a game, SPACING ticks apart, so
// one game cannot dominate a situation pool. PER_SIT(_ME) bounds stdout.
const SPACING = 45;
const PER_GAME = 3;
// Holds and falls last long enough to show several distinct moments per game.
const PER_GAME_SIT = { hold: 6, falling: 5, dizzy: 5 };
const SPACING_SIT = { hold: 30 };
const PER_SIT = 900;
const PER_SIT_ME = { falling: 130, hold: 130, dizzy: 80,
  reach_close: 60, reach_in: 50, reach_out: 50, reach_far: 50, reach_off: 50 };
const SIT_CAP = { john_full: 60, louis: 200, rudolf_transformed: 150, rudolf_stored: 150, rudolf_none: 150,
  rudolf_invisible: 200, loop_running: 200, close_stop: 200,
  frozen: 200, flipping: 120, lying: 200, burning: 120, weaponBall: 300,
  fieldBall: 400, offscreen: 120, firen_ball: 300, freeze_ball: 400,
  dennis_ball: 300, ball_hold: 200, run_edge: 120, run_mid: 120,
  reach_close: 600, reach_in: 500, reach_out: 500, reach_far: 500, reach_off: 500 };

// Looping specials (Firen's burning run, Dennis's whirlwind kick and the
// like): the frames that repeat while their move holds, mapped to the move's
// name, so a real moment inside one can be tagged (L15a).
const loopMoves = Object.fromEntries(TAUGHT.map((name) => {
  const p = profileFor(name);
  const fr = framesFor(index.find((r) => r.type === 0 && r.character === name).id);
  const loop = mpLoopFrames(fr);
  const byFrame = {};
  for (const m of p.moves.filter((x) => x.category === 'special')) {
    const seen = new Set();
    for (let id = m.entry, n = 0; fr?.[id] && !seen.has(id) && n < 40; n++) {
      seen.add(id);
      if (loop.has(id)) byFrame[id] = m.name;
      const nx = fr[id].next;
      if (typeof nx !== 'number' || nx <= 0 || nx >= 999) break;
      id = nx;
    }
  }
  return [name, byFrame];
}));

const meleeBounds = Object.fromEntries(TAUGHT.map((name) => {
  const reaches = profileFor(name).moves
    .filter((x) => x.kind === 'melee' && !x.needsWeapon && !x.shield)
    .map((x) => contactReach(x));
  return [name, { min: Math.min(...reaches), max: Math.max(...reaches) }];
}));

const out = [];
const totals = {};
const totalsMe = {};
const seen = {};
let gamesScanned = 0;

const dirs = fs.readdirSync(RUNS).filter((d) => /^2026-/.test(d)).sort();

for (const d of dirs) {
  if (EXCLUDED.has(d)) continue;
  const mf = path.join(RUNS, d, 'manifest.json');
  const jf = path.join(RUNS, d, 'judgements.jsonl');
  if (!fs.existsSync(mf) || !fs.existsSync(jf)) continue;
  let meta;
  try {
    meta = JSON.parse(fs.readFileSync(mf, 'utf8'));
  } catch { continue; }
  // Same scored-calibre bar as the state-reading sampler: train-split games
  // only (val/sealed excluded above, test ticks guarded per tick), crazy,
  // never forced, never a mirror matchup.
  if (!meta?.endedAt) continue;
  if (meta.difficulty !== 'crazy' || meta.policy === 'force') continue;
  if (d.slice(0, 10) < '2026-10-22') continue;
  if (!meta.character || !meta.vs || !TAUGHT_SET.has(meta.character) || !TAUGHT_SET.has(meta.vs)) continue;
  if (meta.character.toLowerCase() === meta.vs.toLowerCase()) continue;
  const raw = fs.readFileSync(jf, 'utf8');
  const lines = raw.split('\n').filter(Boolean);
  if (!lines.length) continue;
  gamesScanned++;
  resetFrameMemory();

  for (const line of lines) {
    let j;
    try { j = JSON.parse(line); } catch { continue; }
    if (Object.hasOwn(TEST_TICKS, d) && TEST_TICKS[d].some((tick) => Math.abs(j.tick - tick) <= TEST_WINDOW)) continue;
    const a = j.arena;
    if (!a?.me || !a.threats?.length) continue;
    const mn = a.me.name;
    // Transformed Rudolf keeps turnedFrom set while changed; every other
    // transitional catch frame is skipped, as in the state-reading sampler.
    const rudolfTransformed = meta.character === 'Rudolf' && mn !== 'Rudolf';
    if (a.me.turnedFrom != null && !rudolfTransformed) continue;
    if (!TAUGHT_SET.has(mn)) continue;
    const th = a.threats;
    if (th.some((t) => !TAUGHT_SET.has(t.name))) continue;
    // No mirror states, except Rudolf's transform: after he turns into the
    // caught fighter his side carries that fighter's name (game-real).
    if (th.some((t) => t.name.toLowerCase() === mn.toLowerCase()) && meta.character !== 'Rudolf') continue;

    const balls = [...(a.energy ?? []).filter((e) => e.inFlight && e.onScreen !== false),
                   ...(a.ownEnergy ?? []).filter((e) => e.inFlight && e.onScreen !== false)];
    const hurtItems = (a.items ?? []).filter((x) => x.hurts && x.inFlight && !x.carried && x.onScreen !== false);
    const field = (a.walls ?? []).some((w) => w.field);
    const has = (name) => mn === name || th.some((t) => t.name === name);
    const falling = th.some((t) => t.doing === 'falling'
      && ((framesFor(t.id)?.[t.frame]?.bdy ?? []).length > 0));
    const dizzy = th.some((t) => t.doing === 'dizzy');
    const frozen = th.some((t) => t.doing === 'frozen');
    const flipping = th.some((t) => t.doing === 'flipping');
    const lying = th.some((t) => t.doing === 'knocked_down');
    const burning = th.some((t) => t.doing === 'burning');
    const hold = a.held != null || th.some((t) => t.doing === 'caught');
    const offscreen = th.some((t) => t.onScreen === false);
    const johnFull = mn === 'John' && (a.me.hp ?? 0) >= (a.me.hpMax ?? 500);

    const cands = [];
    const runProof = runEdgeProof(a);
    if (runProof) cands.push([runProof.atEdge ? 'run_edge' : 'run_mid', {}]);
    if (falling) cands.push(['falling', {}]);
    if (dizzy) cands.push(['dizzy', {}]);
    if (frozen && has('Freeze')) cands.push(['frozen', {}]);
    if (hold) cands.push(['hold', {}]);
    if (flipping) cands.push(['flipping', {}]);
    // Inside a looping special's own frames while an enemy lies knocked down,
    // with the move's name looked up off the frame tables (L15a): Firen's
    // burning run, Dennis's whirlwind kick. The lying frame has no body box, so
    // nothing can hit it (see the loop builder's cite).
    const loopMove = loopMoves[mn]?.[a.me.frame];
    if (loopMove && lying) cands.push(['loop_running', { loopMove }]);
    // Enemy Rudolf invisible right now (L22): only where the game's own read
    // carries it, the blink counter logged negative, which the state renders as
    // threats[].invisible_ticks. The invisibility is never rebuilt from his cast
    // animation (the owner, scratch/handoff/l11-sealed-reply.md item 3: no rebuilt
    // timer), so a game that does not record the counter never enters this pool.
    // No training game records it yet (the reader added `blink` on 12-08; the one
    // foe-Rudolf game that logs it is val), so this pool is empty until the L20 or
    // later games bring a training game that logs it.
    if (th.some((t) => t.name === 'Rudolf' && typeof t.blink === 'number' && t.blink < 0)) {
      cands.push(['rudolf_invisible', {}]);
    }
    if (lying) cands.push(['lying', {}]);
    if (burning) cands.push(['burning', {}]);
    if (balls.length >= 2) cands.push(['ball2', { nBalls: balls.length }]);
    if (balls.length >= 1 && hurtItems.length >= 1) cands.push(['weaponBall', {}]);
    if (field && (balls.length >= 1 || hurtItems.length >= 1)) cands.push(['fieldBall', {}]);
    if (offscreen) cands.push(['offscreen', {}]);
    if (johnFull) cands.push(['john_full', {}]);
    if (has('Louis')) cands.push(['louis', {}]);
    // Our Rudolf with a caught form stored, or none yet (state me.stored_form), so the grounded transform question
    // has both answers (the owner, 12-17: the Rudolf live-state quiz question goes in).
    if (mn === 'Rudolf') {
      cands.push([a.me?.lastForm != null && a.me.lastForm !== a.me.id ? 'rudolf_stored' : 'rudolf_none', {}]);
    }
    // Our Rudolf inside the fighter he caught (state me.turned_from), for the grounded turn-back question (the owner,
    // 12-17: "yes"; three model games have these moments: v Henry 11-19, v Deep 12-02, v John 12-12).
    if (rudolfTransformed && a.me.turnedFrom != null) cands.push(['rudolf_transformed', {}]);
    if (has('Firen') && balls.length >= 1) cands.push(['firen_ball', { nBalls: balls.length }]);
    if (has('Freeze') && balls.length >= 1) cands.push(['freeze_ball',
      { nBalls: balls.length, ice: balls.some((b) => b.id === ICE_BALL) }]);
    if (has('Dennis') && balls.length >= 1) cands.push(['dennis_ball', { nBalls: balls.length }]);
    if (balls.length >= 1 && a.held != null) cands.push(['ball_hold', {}]);
    if (th.length === 1 && a.held == null && th[0].onScreen !== false && th[0].doing !== 'knocked_down') {
      const t0 = th[0];
      const bnd = meleeBounds[mn];
      if (bnd) {
        if ((t0.zGap ?? 99) <= 10 && t0.gap <= bnd.min - 5) cands.push(['reach_close', {}]);
        else if ((t0.zGap ?? 99) <= 10 && t0.gap <= bnd.max - 5) cands.push(['reach_in', {}]);
        if ((t0.zGap ?? 99) <= 10 && t0.gap >= bnd.min + 25 && t0.gap < 200) cands.push(['reach_out', {}]);
        if ((t0.zGap ?? 99) <= 10 && t0.gap >= 200) cands.push(['reach_far', {}]);
        if ((t0.zGap ?? 0) >= 18) cands.push(['reach_off', {}]);
      }
    }
    // "Close the distance" is offered (L32): the stop the harness's own code
    // path walks to, with the branch the MP picks. Only where the option text
    // shows the walk (a plain or a stopping walk).
    {
      const prof = profileFor(mn);
      let opts;
      try { opts = offer({ ...a, nearest: a.threats[0]?.gap ?? Infinity }, prof); } catch { opts = null; }
      // A stopping walk only: the off-screen text ("Walk toward the enemy.")
      // names no stop, so a row answering with one would be wrong there.
      const text = opts?.close_distance;
      if (typeof text === 'string' && /(?:stop \d+ away|stopping \d+ away)/.test(text)) {
        const near = th[0];
        const mp = Math.min(a.me.mp ?? 0, 500);
        const stop = Math.round(closeStopAt(prof, { ...a.me, mp }, near));
        const canPay = !!(prof?.hasRanged && mp >= (prof.cheapestRangedMp ?? 0));
        // The stop is kept only as a presence check (a stopping walk). The
        // question and answer carry no number: the printed stop is a harness
        // setting the model reads from the option text (L19).
        cands.push(['close_stop', { closeStop: stop, closeCanPay: canPay,
          closeCheapest: prof?.cheapestRangedMp ?? null, closeStateHasCosts: false }]);
      }
    }
    if (!cands.length) continue;

    // The state is the one the student would see at that tick: the same
    // builder the asks use (semanticState, then the student's copy).
    const buildState = () => {
      let prof;
      try { prof = profileFor(mn); } catch { return null; }
      if (!prof) return null;
      const arena = { ...a, nearest: a.threats[0]?.gap ?? Infinity };
      let st;
      try {
        const rawSt = semanticState({ arena, profile: prof });
        st = studentCopy({ state: rawSt, questions: {}, arena }).state;
      } catch { return null; }
      if (!st?.me?.name || !Array.isArray(st?.threats) || !st.threats.length) return null;
      if (st.threats.some((t) => !TAUGHT_SET.has(t.name) || 'special_moves' in t)) return null;
      return st;
    };

    const wanted = cands.filter(([sit]) => {
      if ((totals[sit] ?? 0) >= (SIT_CAP[sit] ?? PER_SIT)) return false;
      if ((totalsMe[sit + '|' + mn] ?? 0) >= (PER_SIT_ME[sit] ?? Infinity)) return false;
      const perGame = PER_GAME_SIT[sit] ?? PER_GAME;
      const spacing = SPACING_SIT[sit] ?? SPACING;
      const s = seen[sit + '|' + d] ?? { n: 0, last: -1e9 };
      return s.n < perGame && j.tick - s.last >= spacing;
    });
    if (!wanted.length) continue;
    const st = buildState();
    if (!st) continue;
    // Actual object ids for the live balls, so grounded ice/field rows bind
    // the exact object instead of inferring it from the class text: danger
    // entries are hostile balls, own_projectiles are ours, matched by side
    // and rounded distance in the builders.
    const arenaBalls = balls.map((b) => ({
      id: b.id, side: b.hostile === true ? 'foe' : 'own',
      dist: Math.round(b.range ?? 0),
    }));
    for (const [sit, extra] of wanted) {
      out.push({ sit, me: mn, run: d, tick: j.tick, state: st, arenaBalls, ...extra });
      totals[sit] = (totals[sit] ?? 0) + 1;
      totalsMe[sit + '|' + mn] = (totalsMe[sit + '|' + mn] ?? 0) + 1;
      const key = sit + '|' + d;
      seen[key] = { n: (seen[key]?.n ?? 0) + 1, last: j.tick };
    }
  }
}

process.stdout.write(JSON.stringify({ samples: out, totals, gamesScanned }));
"""


def run_node_json(script: str, env_extra: dict[str, str] | None = None) -> dict:
    import os

    env = os.environ.copy()
    env["HARNESS_DIR"] = str(HARNESS_DIR)
    env["HARNESS_URL"] = HARNESS_DIR.as_uri() + "/"
    if env_extra:
        env.update(env_extra)
    res = subprocess.run(
        ["node", "--input-type=module", "-"],
        cwd=str(HARNESS_DIR),
        input=script,
        capture_output=True,
        text=True,
        encoding="utf-8",
        env=env,
        check=False,
    )
    if res.returncode != 0:
        raise RuntimeError(
            f"Node extraction failed (exit {res.returncode}):\nSTDERR:\n{res.stderr}\nSTDOUT:\n{res.stdout[:500]}"
        )
    return json.loads(res.stdout)


def stable_seed(*parts: object) -> int:
    raw = "|".join(str(p) for p in parts).encode("utf-8")
    return int.from_bytes(hashlib.sha256(raw).digest()[:8], "big")



BALL_CLASS_LABEL = {
    "strongest": "a ball-breaker",
    "piercing": "a piercing ball",
    "normal": "a non-ice normal ball",
    "flame": "a flame",
    "column": "an ice column",
    "whirl": "a whirlwind",
    "thrown": "a thrown projectile",
}

BLOCK_OUTCOMES = {
    "block_holds": "the hit is blocked and the guard holds",
    "block_breaks": "the hit is blocked and the guard breaks",
    "through_block": "the hit goes straight through the guard",
}

EXTRA_BLOCK_WRONG = [
    "the hit bounces straight back at you",
    "the hit heals the blocking fighter",
    "the hit freezes the attacker solid in place",
]

FALL_OUTCOMES = {"knocked_down": "knock-down", "dizzied": "dizzy", "hit": "stagger"}

DROPPED_KINDS = {
    "mp_cost", "damage", "recall_from_mp", "startup_ticks", "spawn_deadzone", "hp_cost",
    "hp_threshold", "damage_bands", "guard_cost", "reach_range", "fall_value", "keys",
    "recall_from_keys", "shield_walk_in", "clones_count_hp", "heal_amount",
    "heal_uninterruptible", "mp_paused_effect", "grab_damage", "lift_landing_damage",
}
D13_KINDS = {"hold_components", "dizzy_impacts", "dizzy_duration", "louis_transform", "louis_armour", "throw_landing"}

def body_of(line: str) -> str:
    return (line.split(": ", 1)[1] if ": " in line else line).rstrip(".")


def desc_of(m: dict) -> str:
    if m.get("whatItDoes"):
        return m["whatItDoes"]
    line = m["line"]
    body = body_of(line)
    if m["kind"] == "utility":
        return body.split(". Until then", 1)[0]
    cut = re.search(r", (\d+ (?:hits|each|within)|\d+[,.;]|\d+$)", body)
    d = body[: cut.start()] if cut else body
    if m["element"] == "fire" and "setting you on fire" not in d:
        d += ", setting you on fire"
    if m["element"] == "ice" and "freezing you" not in d:
        d += ", freezing you"
    return d


def ball_class_of(m: dict) -> str | None:
    b = m.get("ball")
    if not b:
        return None
    if b["cls"] == "normal" and b.get("ice"):
        return "an ice ball (a normal ball that freezes)"
    return BALL_CLASS_LABEL.get(b["cls"])


BALL_OUTCOMES = {
    "stops": "vanishes",
    "goes_on": "carries on",
    "sent_back": "flies back toward its thrower",
    "sent_back_homes": "is sent back toward its thrower and chases again",
    "turned_sent_back": "turns into an ice ball and flies back without chasing",
    "hits_fighter": "carries on and hits the fighter",
}


def collision_answer(result: dict, ours: str, theirs: str) -> str:
    return f"{ours} {BALL_OUTCOMES[result['ours']]} and {theirs} {BALL_OUTCOMES[result['theirs']]}"


COLLISION_WRONG = [
    "both pass through each other and carry on unchanged",
    "both reverse direction and fly back toward their throwers",
    "both split into two separate normal balls on contact",
    "both drop straight down to the floor and vanish harmlessly",
    "both pause in mid-air and turn into piercing shots",
]

EXTRA_FALSE_DESCS = [
    "drains 80 MP",
    "drops a boulder",
    "heals 250 HP",
    "turns to stone",
    "spawns 5 bombs",
    "freezes ground",
    "builds a stone wall behind you that drains enemy MP on contact for 90 ticks",
    "drains 150 MP from the enemy and refills your own HP bar back up to full",
    "teleports behind the enemy and drops a heavy boulder that breaks all guards",
    "summons a lightning bolt from above that stuns the enemy for 120 ticks",
    "creates a healing aura that restores 50 HP per second while you stand still",
    "summons a ring of boulders around you that reflects every melee strike back at the attacker for 80 ticks",
    "drains half of the enemy's MP bar on contact and turns any nearby thrown weapon into a healing bottle",
    "creates a shockwave across the full stage that pulls the enemy toward you and resets its guard to 0",
    "turns your fighter to solid metal for 90 ticks, reflecting every fireball and arrow back at double speed",
    "summons a wall of solid stone across the lane that blocks every melee strike, drains 40 MP from any enemy touching it, and heals you on contact",
    "calls down three lightning bolts across the screen that freeze the enemy in place for 60 ticks, drain 100 MP, and turn dropped weapons into dust",
    "drops a gravity trap on the floor that pulls the enemy backward from 300 away, locks its jump and block for 80 ticks, and steals 80 MP on impact",
    "wraps the fighter in a reflective aura for 120 ticks that bounces every melee punch back at full damage and doubles passive HP regeneration rate",
    "launches a slow shockwave ring across the whole stage that disarms the enemy, clears its MP bar to 0, and heals you for half of the damage dealt",
    "swaps your current HP and MP totals with the enemy on contact, freezes the enemy's MP bar for 120 ticks, and lets you steal any weapon it holds from across the stage; after that it resets both fighters' guard meters to 0",
    "summons a floating mirror behind you for 150 ticks that copies every special move the enemy fires, turns normal balls into healing bottles, and blocks all melee strikes from behind while draining 20 MP from the enemy each hit",
    "opens a warp portal on the floor that teleports the enemy to the opposite edge of the stage, removes its passive HP regeneration for the rest of the match, and locks all of its special moves until it lands a clean melee punch",
    "drops a storm cloud overhead for 120 ticks that strikes any grounded enemy every 15 ticks for 35 unblockable damage, shatters every weapon on the floor, and restores 25 MP to you each time a bolt hits without lifting the enemy",
    "locks onto the enemy across the whole stage, drains 200 MP over 60 ticks without needing a grab, and converts any enemy projectile in flight into a friendly stone boulder that drops onto the enemy from above for 50 damage",
]

EXTRA_FALSE_SPECIAL_NAMES = [
    "ice_ray", "air_cut", "orb_hit", "sky_cut",
    "flute_melody_burst", "phantom_shadow_step",
]

EXTRA_FALSE_SPECIAL_LINES = [
    "100 MP: drops a heavy stone boulder straight down from above.",
    "150 MP: drains 100 MP from the enemy and heals 50 HP at once.",
    "75 MP: teleports to the far stage edge and resets guard to 0.",
    "200 MP: spawns 3 floating mines on the lane that last 90 ticks.",
    "50 MP: turns to solid stone for 40 ticks, taking 0 HP damage.",
    "200 MP: launches a slow shockwave wave forward, 70 within 180, 45 to 320, 25 to 460, 10 to 580, knocking you down in its first two phases only. Against a fresh block, its first three phases break the guard after the hit. It carries on past normal balls and piercing balls, while a ball-breaker stops it. A plain punch or kick cannot stop it and takes the full shockwave hit.",
    "250 MP: sweeps a twin thunder arc forward and behind, 75 within 150, 50 to 300, 30 to 440, 15 to 560, leaving you dizzy in its first two phases and staggering farther out. Blocking it holds in every phase with 10 guard cost each. It stops against any piercing ball or ball-breaker, passes through ground fire, and drains 60 MP from the target on any unblocked hit in close range.",
    "175 MP: sends a rolling quake gust along the floor, 65 within 200, 40 to 340, 20 to 480, 10 to 600, knocking you down at close range and staggering at long range. Against a fresh block, every phase goes straight through the guard at full damage. Normal balls bounce over it untouched, while piercing balls shatter it on contact and leave a 40-tick dust cloud behind it.",
]


def _length_band(ans: str, pool: list[str], extra: list[str] = ()) -> list[str]:
    lo, hi = 0.75 * len(ans), 1.33 * len(ans)
    matched = list(dict.fromkeys(x for x in pool if x != ans and lo <= len(x) <= hi))
    if len(matched) < OPTIONS_PER_QUESTION - 1 and extra:
        for x in extra:
            if x != ans and x not in matched and lo <= len(x) <= hi:
                matched.append(x)
    return matched


# Made-up moves of each kind that no taught fighter has, to fill a same-kind pool at the answer's length.
EXTRA_SAME_KIND = {
    "ranged": ["fires a laser", "spits poison", "throws a bomb", "fires 5 rockets", "shoots 3 darts", "fires a beam of light",
               "spits poison forward", "throws a boomerang that comes back", "rains needles from above"],
    "melee": ["headbutts where it stands", "stomps the ground where it stands", "rolls forward 150, tackling",
              "hops back 80, kicking"],
    "utility": ["swaps places with you", "drains 80 MP", "turns to stone", "heals 250 HP",
                "swaps places with you and refills 100 MP at once",
                "hides underground for 60 ticks, then pops up behind you",
                "drains 80 MP from you and adds it to its own bar", "swaps its HP with yours, once per fight"],
}


def _same_kind(m: dict, specials: list[dict], ans: str) -> list[str]:
    """Wrong answers for "what does <move> do" drawn from moves of the same kind (ranged, melee, utility), so the
    options read alike and the move's name has less to match (the owner, 12-15: "agreed and let me see the before and
    after afterwards"). A description that is part of the answer, or contains it, is true of the move and left out, and
    so is a ball of the same named class ("throws a normal ball" is true of Freeze's ice blast). Kept to the length
    band of `_length_band` so the right answer is not the odd one out by length; made-up moves of the same kind fill
    it when the real ones run short."""
    own_cls = (m.get("ball") or {}).get("cls")
    out: list[str] = []
    for o in specials:
        if o is m or o["kind"] != m["kind"]:
            continue
        if own_cls in ("normal", "piercing") and (o.get("ball") or {}).get("cls") == own_cls:
            continue
        d = desc_of(o)
        if d == ans or d in ans or ans in d:
            continue
        out.append(d)
    return _length_band(ans, list(dict.fromkeys(out)), EXTRA_SAME_KIND.get(m["kind"], []))


def ground_block_of(guard: int) -> str:
    return f"a block takes it, {guard} guard a touch"


def ground_block_options(guard: int) -> list[str]:
    return [
        ground_block_of(guard),
        "a block stops it with 0 guard",
        f"a block takes it, {guard + 10} guard a touch",
        "the fire always burns through a block",
        f"a block takes it, {guard + 27} guard a touch",
        "a block reflects the fire back at Firen",
    ]


def duration_of(m: dict) -> str | None:
    line = m["line"]
    if m.get("hiddenTicks"):
        return f"for about {m['hiddenTicks']} ticks"
    if m.get("shieldActiveTicks"):
        return f"for about {m['shieldActiveTicks']} ticks"
    if m.get("shield") and m["shield"].get("ticks"):
        return f"for about {m['shield']['ticks']} ticks"
    if m.get("goneTicks"):
        return f"for {m['goneTicks']} ticks vanished"
    if m.get("lift") and m["lift"].get("busyTicks"):
        return f"for about {m['lift']['busyTicks']} ticks"
    over_m = re.search(r"over (?:about )?(\d+) ticks", line)
    if over_m:
        return f"for about {over_m.group(1)} ticks"
    if m.get("held"):
        return "until out of MP or ended"
    return None


def volley_of(m: dict) -> str | None:
    v = m.get("volley")
    if not v or not v.get("shots") or len(v["shots"]) < 2:
        return None
    shots = v["shots"]
    if m.get("ball") and m["ball"]["cls"] == "thrown":
        first_tick = shots[0]["tick"]
        n_first = sum(1 for s in shots if s["tick"] == first_tick)
        if v.get("loopShots") and v.get("loopMp"):
            return f"{n_first} at once, then {v['loopShots']} more per {v['loopMp']} MP"
        return f"{n_first} at once"
    if v.get("loopShots") and v.get("loopMp"):
        return f"{v['loopShots']} more for every further {v['loopMp']} MP"
    return f"up to {len(shots)} in a row ({shots[-1]['mp']} MP in all)"


def no_body_label(nb: dict) -> str:
    if nb["allTicks"]:
        return f"all {nb['totalTicks']} ticks"
    return f"ticks {nb['startTick']} to {nb['endTick']}"



def generate_special_facts(fighters: dict) -> list[dict]:
    all_specials = [m for f in TAUGHT for m in fighters[f]["specials"]]

    pool_duration = sorted(
        {d for m in all_specials if (d := duration_of(m)) is not None}
        | {
            "for about 45 ticks",
            "for about 60 ticks",
            "for about 80 ticks",
            "for about 120 ticks",
            "for about 150 ticks total",
            "for about 240 ticks total",
            "for about 300 ticks total",
            "for about 400 ticks total",
        }
    )
    pool_volley = sorted({v for m in all_specials if (v := volley_of(m)) is not None}) + [
        "only 1 shot, with no repeat or volley",
        "up to 2 in a row (100 MP in all)",
        "up to 5 in a row (250 MP in all)",
        "3 at once, then 3 more per 150 MP",
    ]
    pool_no_body = sorted({no_body_label(m["noBody"]) for m in all_specials if m.get("noBody")}) + [
        "none (0 ticks)",
        "ticks 1 to 5",
        "ticks 2 to 9",
        "all 20 ticks",
    ]
    all_descs = sorted({desc_of(m) for m in all_specials})
    all_special_names = sorted({m["name"] for m in all_specials})

    facts: list[dict] = []

    for F in TAUGHT:
        f_specials = fighters[F]["specials"]
        f_names = [x["name"] for x in f_specials]
        f_descs = [desc_of(x) for x in f_specials]

        for m in f_specials:
            nm = f"{F}'s {m['name']}"
            line = m["line"]

            def add(dim: str, kind: str, qs: list[str], ans: object, pool: list[object],
                    evidence: list[str] | None = None) -> None:
                options = [str(x) for x in pool]
                if (m["ball"] or {}).get("cls") == "column":
                    options = [x for x in options if "ball-breaker" not in x.lower()]
                facts.append(
                    {
                        "group": "special",
                        "dim": dim,
                        "F": F,
                        "move": m["name"],
                        "kind": kind,
                        "qs": qs,
                        "ans": str(ans),
                        "pool": options,
                        **({"evidence": evidence} if evidence else {}),
                    }
                )

            d_ans = desc_of(m)
            d_pool = _same_kind(m, all_specials, d_ans)
            if len(d_pool) < OPTIONS_PER_QUESTION - 1:
                d_pool = _length_band(d_ans, f_descs + all_descs, EXTRA_FALSE_DESCS)
            add(
                "does",
                "what_it_does",
                [
                    f"What does {nm} do?",
                    f"{nm} does what?",
                    f"Describe what {nm} does.",
                ],
                d_ans,
                d_pool,
            )

            phases = m["phaseOutcomes"]
            phase_ranges = ", then ".join(f"to about {phase['to']}" for phase in phases)
            if phases:
                outcomes = ". ".join(f"In phase {i}, {BLOCK_OUTCOMES[phase['blocked']]}"
                                     for i, phase in enumerate(phases, 1))
                phase_cands = [
                    ". ".join(f"In phase {i}, {BLOCK_OUTCOMES[k]}" for i, k in enumerate(seq, 1))
                    for seq in (
                        ("through_block", "through_block", "through_block", "through_block"),
                        ("block_holds", "block_holds", "block_holds", "block_holds"),
                        ("block_holds", "block_holds", "block_holds", "block_breaks"),
                        ("through_block", "block_breaks", "block_breaks", "block_breaks"),
                        ("block_breaks", "block_holds", "block_holds", "block_holds"),
                        ("block_breaks", "block_breaks", "block_breaks", "block_holds"),
                    )
                ]
                add("block", "block_interaction", [
                    f"What happens to a fresh guard in each flight phase of {nm} ({phase_ranges})?",
                    f"How does a fresh front block fare against {nm} in each of its four flight phases?",
                    f"Read from first to fourth, how do the wind phases of {nm} affect a fresh block?",
                ], outcomes, [opt for opt in phase_cands if opt != outcomes][:5], ["G1", "G2", "G6", "S4", "S5"])
            elif m["hits"] and m["hits"] > 1:
                sequence = m["guardSequence"]
                last = sequence[-1]["result"]
                blocked = sum(hit["result"] != "through_block" for hit in sequence)
                if m["breaksBlockAt"]:
                    assert last == "block_breaks" and blocked == m["breaksBlockAt"], (nm, sequence)
                answer = {
                    "block_breaks": f"{blocked} hits are blocked, and hit {blocked} breaks the guard after chip damage.",
                    "block_holds": f"all {blocked} hits are blocked for chip damage, and the fresh guard holds.",
                    "through_block": f"hit {len(sequence)} goes through in full after {blocked} hits are blocked.",
                }[last]
                if last == "block_breaks":
                    bh_wrong = [
                        "the first hit goes straight through the guard for full damage.",
                        "only 1 hit is blocked, and hit 1 breaks the guard right away.",
                        f"all {blocked} hits are blocked for chip damage, and the fresh guard holds.",
                        f"{blocked - 1} hits are blocked, and hit {blocked - 1} breaks the fresh guard after chip damage.",
                        f"{blocked - 1} hits are blocked, and hit {blocked} goes straight through for full damage.",
                    ]
                elif last == "block_holds":
                    bh_wrong = [
                        "the first hit goes straight through the guard for full damage.",
                        "only 1 hit is blocked, and hit 1 breaks the guard right away.",
                        f"{blocked} hits are blocked, and hit {blocked} breaks the fresh guard after chip damage.",
                        "only 1 hit is blocked, and hit 2 goes straight through for full damage.",
                        f"all {blocked} hits are blocked for 0 damage, and guard resets between hits.",
                    ]
                else:
                    bh_wrong = [
                        "the first hit goes right through the guard for full damage.",
                        "only 1 hit is blocked, and hit 1 breaks the guard right away.",
                        f"all {len(sequence)} hits are blocked for chip damage, and the fresh guard holds.",
                        f"{len(sequence)} hits are blocked, and hit {len(sequence)} breaks the guard after chip damage.",
                        f"all {len(sequence)} hits go straight through the fresh guard for full damage.",
                    ]
                move = f"the casting strikes of {nm}" if m["shield"] else nm
                add("block", "blocked_hits", [
                    f"Starting with a fresh front block, how many contacts from {move} does the guard take, and does it break?",
                    f"Against a fresh front guard, what happens as the hits of {move} connect in order?",
                    f"How many hits from {move} are actually blocked if the target starts with a fresh guard?",
                ], answer, bh_wrong, ["G1", "G2", "G6"])
            elif m["singleBlock"]:
                outcome = m["singleBlock"]
                add("block", "block_interaction", [
                    f"What does one hit of {nm} do to a fresh front guard?",
                    f"When a target with a fresh front guard takes a hit from {nm}, what happens to its block?",
                    f"Does a fresh guard hold, break, or get bypassed on a front hit of {nm}?",
                ], BLOCK_OUTCOMES[outcome], [*BLOCK_OUTCOMES.values(), *EXTRA_BLOCK_WRONG], ["G1", "G2", "G6"])

            if m["blockedHits"]:
                add("block", "contacts_against_block", [
                    f"How many total contacts can {nm} make against a target that starts blocking, counting any later clean hit?",
                    f"Starting against a fresh front block, how many times in all can {nm} connect, including after the guard breaks if it does?",
                    f"What is the total number of contacts from {nm} into a target that begins in a fresh front block?",
                ], m["blockedHits"], [1, 2, 3, 4, 5, 6], ["G1", "G2", "G6", "build/_profiles.json blockedHits"])

            if m.get("groundFire"):
                gf = m["groundFire"]
                gf_ans = (
                    f"hurts {gf['injury']}"
                    + (f" every {gf['vrest']} ticks" if gf.get("vrest") else "")
                    + (", knocks you down" if gf.get("knocksDown") else "")
                    + (", and sets you on fire" if gf.get("setsOnFire") else "")
                )
                add(
                    "does",
                    "ground_fire_effect",
                    [
                        f"What happens if you stand unguarded in the fire left on the ground by {nm}?",
                        f"{nm} leaves fire on the ground. What does it do to an unguarded fighter?",
                        f"What does standing in the ground fire from {nm} do without a block?",
                    ],
                    gf_ans,
                    [
                        gf_ans,
                        "does nothing to an unguarded fighter: the fire is only visual",
                        "slows your walking speed in the fire without dealing damage",
                        "drains 20 MP every 20 ticks without dealing any HP damage",
                        "hurts 45 every 10 ticks, staggers you upright, without fire",
                        "hurts 10 every 20 ticks and leaves you dizzy without knocking down",
                    ],
                )

            if "cannot flip upright before landing" in line:
                add(
                    "does",
                    "lift_no_flip",
                    [
                        f"Can a fighter lifted by {nm} flip upright before landing?",
                        f"Lifted by {nm}: does pressing Jump let you flip upright?",
                        f"Does {nm} allow a lifted target to flip upright before hitting the ground?",
                    ],
                    "no: you may not flip",
                    ["yes: you can flip up", "no: you may not flip"],
                )

            if m.get("weapon"):
                w = m["weapon"]
                w_ans = (
                    f"{w['normalDamage']} a swing"
                    + (f", {w['runDamage']} running" if w.get("runDamage") else "")
                    + (", freezing you" if w.get("freezes") else "")
                )
                add(
                    "does",
                    "weapon_swings",
                    [
                        f"What do swings with the weapon made by {nm} do?",
                        f"{nm}: damage and effect of the summoned weapon?",
                        f"How hard does the weapon from {nm} hit?",
                    ],
                    w_ans,
                    [
                        w_ans,
                        "15 a swing, 20 running, with no freeze",
                        "60 a swing, 80 running, setting fire",
                        "20 a swing, 30 running, knocking down",
                        "35 a swing, 25 running, no effect",
                        "30 a swing, 40 running, with no freeze",
                    ],
                )

            if m.get("becomes") == "last_caught":
                tf_ans = "requires a neck-hold catch first; after that, turning into that fighter again or turning back costs 0 MP"
                add(
                    "does",
                    "transform_condition",
                    [
                        f"When can {nm} be used, and what does repeating or reverting cost?",
                        f"{nm}: how do the first catch, repeat, and turn-back work?",
                        f"What condition does {nm} require before it works?",
                    ],
                    tf_ans,
                    [
                        tf_ans,
                        "works at any time with no neck-hold catch first, turning into a random fighter each time for 150 MP",
                        "works only below 150 HP with no neck-hold catch first, turning permanently into that fighter for 0 MP",
                        "requires a neck-hold catch first; after that, turning into that fighter again or turning back costs 150 MP",
                        "requires a neck-hold catch first; after that, it lasts permanently and turning back is never available",
                        "works on any hit without a neck-hold catch first; turning into that fighter again costs 350 MP each time",
                    ],
                )

            dur = duration_of(m)
            if dur is not None:
                add(
                    "timing",
                    "duration",
                    [
                        f"How long does the effect of {nm} last?",
                        f"{nm}: duration?",
                        f"For how long does {nm} stay active?",
                    ],
                    dur,
                    pool_duration,
                )

            if m.get("groundFire"):
                guard = m["groundFire"]["guard"]
                add(
                    "block",
                    "ground_fire_block",
                    [
                        f"What happens on a blocked touch from the ground fire left by {nm}?",
                        f"How does the ground fire from {nm} affect a block that holds?",
                        f"What does one touch of the ground fire left by {nm} do to a block?",
                    ],
                    ground_block_of(guard),
                    ground_block_options(guard),
                )

            clashes = m["clashes"]
            if "normal" in clashes:
                if m["ball"]["cls"] in ("strongest", "piercing"):
                    matchups = ("normal", "piercing", "breaker")
                    answers = [f"Against a {label}, {collision_answer(clashes[key], 'it', 'the other ball')}"
                               for key, label in zip(matchups, ("normal", "piercing", "ball-breaker"), strict=True)]
                    bc_ans = ". ".join(answers)
                    bc_cands = [
                        "Against a normal, it carries on and the other ball vanishes. Against a piercing, it carries on and the other ball vanishes. Against a ball-breaker, it vanishes and the other ball vanishes",
                        "Against a normal, it carries on and the other ball vanishes. Against a piercing, it vanishes and the other ball vanishes. Against a ball-breaker, it vanishes and the other ball carries on",
                        "Against a normal, it vanishes and the other ball vanishes. Against a piercing, it vanishes and the other ball vanishes. Against a ball-breaker, it vanishes and the other ball vanishes",
                        "Against a normal, it carries on and the other ball carries on. Against a piercing, it carries on and the other ball carries on. Against a ball-breaker, it carries on and the other ball carries on",
                        "Against a normal, it carries on and the other ball flies back. Against a piercing, it carries on and the other ball flies back. Against a ball-breaker, it carries on and the other ball flies back",
                        "Against a normal, it vanishes and the other ball carries on. Against a piercing, it vanishes and the other ball carries on. Against a ball-breaker, it carries on and the other ball vanishes",
                    ]
                    add("ball_class", "ball_clash", [
                        f"What happens when {nm} meets each of the three ball classes?",
                        f"How does {nm} fare against normal balls, piercing balls and ball-breakers?",
                        f"What are the three ball-class matchups for {nm}?",
                    ], bc_ans, [opt for opt in bc_cands if opt != bc_ans],
                        sorted({rule for key in matchups for rule in clashes[key]["rules"]}))
                elif m["ball"]["cls"] == "column":
                    normal, piercing, breaker, weapon = (clashes[key] for key in ("normal", "piercing", "breaker", "weapon"))
                    assert weapon["theirs"] == "stops", weapon
                    answer = ". ".join([
                        collision_answer(normal, "the column", "a normal ball"),
                        collision_answer(piercing, "the column", "a piercing ball"),
                        collision_answer(breaker, "the column", "a ball-breaker"),
                        f"the column {BALL_OUTCOMES[weapon['ours']]} and a thrown weapon falls harmless",
                    ])
                    add("ball_class", "ball_clash", [
                        f"What happens when a ball of each class or a thrown weapon reaches a column from {nm}?",
                        f"How does a column from {nm} fare against the three kinds of ball and against a thrown weapon?",
                        f"Give the outcomes when a column from {nm} meets a normal ball, piercing ball, ball-breaker or thrown weapon.",
                    ], answer, [
                        "the column carries on and a normal ball vanishes. the column carries on and a piercing ball vanishes. the column carries on and a strong wind vanishes. the column carries on and a thrown weapon falls harmless",
                        "the column vanishes and a normal ball carries on. the column vanishes and a piercing ball carries on. the column vanishes and a strong wind carries on. the column vanishes and a thrown weapon carries on",
                        "the column carries on and a normal ball carries on. the column carries on and a piercing ball carries on. the column carries on and a strong wind carries on. the column carries on and a thrown weapon carries on",
                        "the column carries on and a normal ball flies back. the column vanishes and a piercing ball vanishes. the column vanishes and a strong wind vanishes. the column carries on and a thrown weapon flies back",
                        "the column vanishes and a normal ball flies back. the column carries on and a piercing ball vanishes. the column vanishes and a strong wind carries on. the column carries on and a thrown weapon falls harmless",
                    ], sorted({rule for result in (normal, piercing, breaker, weapon) for rule in result["rules"]}))
                elif m["ball"]["cls"] != "thrown":
                    result = clashes["normal"]
                    bc_ans = collision_answer(result, "the object from the move", "Firen's ball")
                    bc_cands = [
                        "the object from the move vanishes and Firen's ball vanishes",
                        "the object from the move carries on and Firen's ball vanishes",
                        "the object from the move vanishes and Firen's ball carries on",
                        "the object from the move carries on and Firen's ball carries on",
                        "the object from the move flies back and Firen's ball flies back",
                        "the object from the move drops down and Firen's ball drops",
                    ]
                    add("ball_class", "ball_clash", [
                        f"What happens when Firen's normal ball meets {nm}?",
                        f"How do {nm} and Firen's normal ball affect one another?",
                        f"What is the outcome of a clash between {nm} and Firen's normal ball?",
                    ], bc_ans, [opt for opt in bc_cands if opt != bc_ans], result["rules"])

            if "punch" in clashes:
                result = clashes["punch"]
                punch_ball_outcomes = {
                    "stops": "it stops on contact and cannot fly on to hit",
                    "sent_back": "it reverses and flies straight back at its thrower",
                    "sent_back_homes": "it is sent back toward its thrower and chases again",
                    "hits_fighter": "it carries right through the strike and hits you",
                    "goes_on": "it passes straight through untouched and stays up",
                }
                pb_ans = punch_ball_outcomes[result["ours"]]
                pb_cands = [
                    punch_ball_outcomes["stops"],
                    ("it flies straight back without chasing again" if result["ours"] == "sent_back_homes"
                     else punch_ball_outcomes["sent_back"]),
                    punch_ball_outcomes["sent_back_homes"],
                    punch_ball_outcomes["hits_fighter"],
                    "it splits into two tiny shots on contact",
                    "it pauses in mid-air and drops straight to the ground",
                ]
                if result["ours"] == "goes_on":
                    pb_cands.append(punch_ball_outcomes["goes_on"])
                if m["ball"]["cls"] == "column":
                    pb_cands = [
                        punch_ball_outcomes["goes_on"],
                        "it reverses and slides back toward Freeze intact",
                        "it splits into two standing ice columns on contact",
                        "it stays standing and freezes the attacker solid",
                        "it turns into a chasing ice ball on contact",
                    ]
                add("ball_class", "punch_vs_ball", [
                    f"What happens to {nm} when a fighter tries to hit it with an ordinary non-ice punch or kick?",
                    f"How does the object from {nm} fare against a plain non-ice strike?",
                    f"A fighter tries to hit {nm} with a plain non-ice strike. What does the move's object do?",
                ], pb_ans, [opt for opt in pb_cands if opt != pb_ans][:5], result["rules"])

            if m.get("look"):
                look_pool = _length_band(m["name"], f_names + all_special_names, EXTRA_FALSE_SPECIAL_NAMES)
                add(
                    "recall",
                    "recall_from_look",
                    [
                        f"{F}'s move in the state is \"{m['look']}\". Which special is that?",
                        f"When {F} {m['look']}, which special is it?",
                        f"In the fight state, {F}'s move says \"{m['look']}\". Which special is that?",
                    ],
                    m["name"],
                    look_pool,
                )

            if phases:
                outcomes = ", ".join(FALL_OUTCOMES[phase["open"]] for phase in phases)
                kd_ans = f"The first to fourth phases cause {outcomes}, respectively."
                kd_cands = [
                    "The first to fourth phases cause knock-down, knock-down, knock-down, knock-down, in order.",
                    "The first to fourth phases cause knock-down, knock-down, stagger, stagger, respectively.",
                    "The first to fourth phases cause stagger, stagger, stagger, stagger, respectively.",
                    "The first to fourth phases cause dizzy, dizzy, stagger, stagger, respectively.",
                    "The first to fourth phases cause stagger, stagger, dizzy, knock-down, respectively.",
                    "The first to fourth phases cause knock-down, dizzy, dizzy, stagger, respectively.",
                ]
                add("other", "knocks_down", [
                    f"What reaction does a fresh, unblocking fighter have in each flight phase of {nm} ({phase_ranges})?",
                    f"From the first to the fourth wind phase of {nm}, what does each hit do to a fresh fighter?",
                    f"Which phases of {nm} cause knock-down, dizzy or stagger against a fresh fighter?",
                ], kd_ans, [opt for opt in kd_cands if opt != kd_ans][:5],
                    ["R3", "S4", "S5", "Hits that change with time or distance (px.js @903666)"])
            elif m["shield"]:
                add("other", "knocks_down", [
                    f"What happens to a fresh fighter walking unblocked into the established field from {nm}?",
                    f"Once {nm} has set up the field, does contact knock down a fresh unblocking fighter?",
                    f"What is the result when a fresh target runs into the already active field from {nm}?",
                ], "the fighter is knocked down and the field is spent", [
                    "the fighter only staggers and the field stays up",
                    "the fighter is knocked down and the field stays up",
                    "the fighter is frozen solid and the field stays up",
                    "the fighter passes right through without taking damage",
                    "the fighter turns dizzy and the field bounces back",
                ], ["F3"])
            elif m["kind"] != "utility":
                add(
                    "other",
                    "knocks_down",
                    [
                        f"Does {nm} knock down a fresh, unblocking target when it lands in full?",
                        f"Can {nm} cause a knock-down on its own against a fresh target that takes its full hit sequence?",
                        f"Is a fresh target knocked down when all of {nm}'s hits land unblocked?",
                    ],
                    # "a" is in the test question ("a fresh target") and used to sit only on the
                    # yes line, so word-overlap picked yes. Both lines now share that question's words.
                    "yes: it causes knock-down" if m["knocksDown"] else "no: it causes no knock-down",
                    ["yes: it causes knock-down", "no: it causes no knock-down"],
                )

            if m["element"] in ("fire", "ice"):
                el_ans = "sets the target on fire" if m["element"] == "fire" else "freezes the target solid"
                add(
                    "other",
                    "element",
                    [
                        f"What elemental effect does {nm} apply on hit?",
                        f"{nm}: fire or ice effect?",
                        f"Does {nm} set you on fire or freeze you?",
                    ],
                    el_ans,
                    [
                        "sets the target on fire",
                        "freezes the target solid",
                        "applies neither fire nor ice",
                        "drains the enemy's MP",
                        "heals the enemy's HP",
                        "turns target invisible",
                    ],
                )

            v_ans = volley_of(m)
            if v_ans:
                add(
                    "other",
                    "volley",
                    [
                        f"How does {nm} repeat or volley when you keep pressing Attack?",
                        f"{nm}: volley or repeat count?",
                        f"Pressing on with {nm}, how many shots does it fire?",
                    ],
                    v_ans,
                    pool_volley,
                )

            if m["leaps"] and m.get("followUp") and "attack" in m["followUp"]:
                add(
                    "other",
                    "in_air_followup",
                    [
                        f"Once {nm} leaps, what makes it strike?",
                        f"Does {nm} strike automatically during the leap?",
                        f"When does {nm} deliver its hit?",
                    ],
                    "only if Attack is pressed in the air",
                    [
                        "only if Attack is pressed in the air",
                        "automatically right as it takes off",
                        "automatically when it hits the ground",
                        "only if Defend is pressed in the air",
                        "only if Jump is pressed a second time",
                        "automatically at the peak of the leap",
                    ],
                )

            if m["kind"] == "ranged" and m["form"] is None and m.get("ball") and m["ball"]["cls"] != "thrown":
                add(
                    "other",
                    "steers",
                    [
                        f"Does {nm} chase its target?",
                        f"{nm}: does the shot chase you?",
                        f"Once fired, does {nm} turn to follow its target?",
                    ],
                    "yes: it chases you" if m["homes"] else "no: it never chases you",
                    ["yes: it chases you", "no: it never chases you"],
                )

            if m.get("onFrozen") in ("plain", "misses"):
                of_ans = (
                    "it misses an enemy that is already frozen"
                    if m["onFrozen"] == "misses"
                    else "it hits the enemy, but does not freeze again"
                )
                add(
                    "other",
                    "on_frozen",
                    [
                        f"What happens when {nm} meets an enemy that is already frozen?",
                        f"{nm} against an already-frozen enemy:",
                        f"How does {nm} interact with a frozen target?",
                    ],
                    of_ans,
                    [
                        "it misses an enemy that is already frozen",
                        "it hits the enemy, but does not freeze again",
                        "it hits and starts a fresh freeze from the start",
                        "it heals the frozen enemy instead of hurting it",
                        "it bounces back off the frozen enemy",
                        "it does zero damage and melts the ice early",
                    ],
                )

            if m.get("noBody"):
                add(
                    "other",
                    "invulnerable_window",
                    [
                        f"During {nm}, on which ticks is there no body box to hit?",
                        f"{nm}: when can nothing hit {F}?",
                        f"On what ticks of {nm} is {F} unhittable?",
                    ],
                    no_body_label(m["noBody"]),
                    pool_no_body,
                )

    return facts



def generate_game_rule_facts(fighters: dict) -> list[dict]:
    ground_guard = next(
        m["groundFire"]["guard"]
        for f in fighters.values() for m in f["specials"] if m["groundFire"]
    )
    rules_spec = [
        (
            "guard",
            "guard_break_threshold",
            [
                "Each blocked hit adds its guard cost to the guard meter. Past what value does the guard break?",
                "At what guard meter threshold does a block break?",
                "Your guard breaks once the guard meter passes?",
            ],
            "30",
            ["10", "16", "20", "30", "45", "60", "90"],
        ),
        (
            "guard",
            "guard_drain",
            [
                "How fast does the guard meter drain?",
                "Guard meter cooldown rate?",
                "Each tick, the guard meter goes down by?",
            ],
            "1 per tick, pausing during hit freeze (5 ticks blocked, 3 clean)",
            [
                "1 per tick continuously, never pausing during hit freeze",
                "5 per tick, pausing during hit freeze (5 ticks blocked, 3 clean)",
                "1 per tick, pausing during hit freeze (3 ticks blocked, 5 clean)",
                "10 per tick, pausing during hit freeze (5 ticks blocked, 3 clean)",
                "all at once after one full second without taking any blocked or clean hits",
            ],
        ),
        (
            "guard",
            "guard_unblockable_threshold",
            [
                "A hit with guard cost over what value goes straight through a block?",
                "Past what guard cost does a hit ignore a block and deal full damage?",
                "Hits become unblockable past a guard cost of?",
            ],
            "60",
            ["16", "30", "45", "60", "80", "90"],
        ),
        (
            "guard",
            "broken_guard_defend",
            [
                "When your guard_state is broken, what happens if you press defend?",
                "Your guard is broken. Does pressing defend block an incoming hit?",
                "With guard_state broken, what does defend do?",
            ],
            "nothing: you cannot block while your guard is broken, and hits land in full",
            [
                "nothing: you cannot block while your guard is broken, and hits land in full",
                "it raises a weak block while broken and takes incoming hits at half",
                "it resets your broken guard meter straight to 0 so you can block right away",
                "it reflects incoming projectiles back at the enemy while your guard is broken",
                "it cuts the broken guard recovery in half so hits land only for chip damage",
                "it triggers an automatic roll away so incoming hits miss while guard is broken",
            ],
        ),
        (
            "guard",
            "block_from_behind",
            [
                "You block facing one way and a hit comes from behind. What happens?",
                "Does blocking from the front stop a hit from behind?",
                "A hit from behind while you block the other way:",
            ],
            "it gets through and hits in full",
            [
                "it gets through and hits in full",
                "the front block stops it normally",
                "it breaks your block for 0 damage",
                "it turns you around and blocks it",
                "it deals half damage on your back",
                "it gets blocked for a tenth of HP",
            ],
        ),
        (
            "guard",
            "blocked_damage",
            [
                "How much damage does a front hit deal if your block takes it?",
                "What damage do you take on a blocked hit, including the one that breaks the guard?",
                "If the guard breaks on a blocked hit, how much of that hit's damage gets through?",
            ],
            "one tenth of its damage, rounded down, even on the hit that breaks the guard",
            [
                "one tenth of its damage, rounded down, even on the hit that breaks the guard",
                "half of its damage, rounded down, and full damage on the hit that breaks guard",
                "full damage on every blocked hit, while only stopping knock-down or stagger",
                "zero damage while the guard holds, and full damage on the hit that breaks it",
                "one tenth of its damage while holding, and full damage once the guard breaks",
                "one quarter of its damage, rounded down, even on the hit that breaks the guard",
            ],
        ),
        (
            "guard",
            "clean_hit_guard_meter",
            [
                "What does an unblocked clean hit set your guard meter to?",
                "After taking a clean unblocked hit, your guard meter becomes?",
                "Clean hit guard meter value:",
            ],
            "45",
            ["10", "15", "20", "30", "45", "60"],
        ),
        (
            "basic_attacks",
            "basic_melee_mp_cost",
            [
                "How much MP does a plain standing unarmed punch cost?",
                "What is the MP cost of standing Attack for a fighter who punches with it?",
                "How much MP does a fighter spend pressing plain Attack for a standing unarmed punch?",
            ],
            "0 MP",
            ["0 MP", "5 MP", "8 MP", "15 MP", "25 MP", "50 MP"],
        ),
        (
            "basic_attacks",
            "basic_heavy_block",
            [
                "Can basic attacks break or go through a block?",
                "What happens when a heavy basic attack (guard cost over 30 or over 60) hits a block?",
                "Do basic attacks ever break a guard?",
            ],
            "a blocked hit costing 31 to 60 breaks a fresh guard after the hit. A hit costing over 60 goes through.",
            [
                "a blocked hit costing 31 to 60 breaks a fresh guard after the hit. A hit costing over 60 goes through.",
                "no basic attack can break or bypass a fresh guard: only specials that cost MP break a block.",
                "every basic attack is always stopped by a fresh block regardless of its guard cost, leaving the front guard intact.",
                "every basic punch and kick goes straight through a fresh front block and deals full unblocked damage on every impact.",
                "a blocked basic over 30 goes straight through at full damage, while 30 or less holds a guard.",
                "a blocked basic costing 16 to 60 breaks a fresh guard before the hit, dealing full damage.",
            ],
        ),
        (
            "fall",
            "knockdown_landing_damage",
            [
                "How much HP does an ordinary knockdown landing take?",
                "Landing damage from a normal knockdown:",
                "When a knocked-down fighter hits the floor, how much HP does the landing deal?",
            ],
            "0 HP, flipped or not",
            [
                "0 HP, flipped or not",
                "30 HP unless flipped",
                "20 HP unless flipped",
                "15 HP, flipped or not",
                "10 HP unless flipped",
                "half the hit damage",
            ],
        ),
        (
            "fall",
            "flip_air_invulnerable",
            [
                "Can a fighter that has flipped upright in the air be hit while flipping?",
                "While flipping in the air after pressing Jump, can hits connect?",
                "Is a flipping fighter hittable in mid-air?",
            ],
            "no: a flipping fighter cannot be hit in the air",
            [
                "no: a flipping fighter cannot be hit in the air",
                "yes: a flipping fighter takes full hit damage",
                "yes: a flipping fighter takes double damage",
                "only projectiles can hit a flipping fighter",
                "only melee strikes can hit a flipping fighter",
                "yes: a flipping fighter takes half damage in air",
            ],
        ),
        (
            "timing",
            "ticks_per_second",
            [
                "How many game ticks make one second?",
                "Ticks per second in LF2?",
                "One second equals how many ticks?",
            ],
            "30 ticks",
            ["10 ticks", "20 ticks", "24 ticks", "30 ticks", "45 ticks", "60 ticks"],
        ),
        (
            "mp",
            "mp_cap",
            [
                "What is the maximum MP a fighter can hold?",
                "MP bar cap?",
                "Full MP is how much?",
            ],
            "500",
            ["100", "200", "250", "300", "400", "500"],
        ),
        (
            "mp",
            "mp_refill_curve",
            [
                "How does MP refill rate change with HP?",
                "When does MP refill faster?",
                "Relationship between HP and MP regeneration rate:",
            ],
            "faster at lower HP: 10/20/30/40/50 MP per second across 401-500, 301-400, 201-300, 101-200, and 1-100 HP",
            [
                "faster at lower HP: 10/20/30/40/50 MP per second across 401-500, 301-400, 201-300, 101-200, and 1-100 HP",
                "faster at higher HP: 50/40/30/20/10 MP per second across 401-500, 301-400, 201-300, 101-200, and 1-100 HP",
                "constant at every HP: 25 MP per second across 401-500, 301-400, 201-300, 101-200, and 1-100 HP alike",
                "faster at lower HP: 5/10/15/20/25 MP per second across 401-500, 301-400, 201-300, 101-200, and 1-100 HP",
                "only while blocking or standing still: 30 MP per second regardless of HP, and 0 MP/s while moving",
                "faster at lower HP: 20/40/60/80/100 MP per second across 401-500, 301-400, 201-300, 101-200, and 1-100 HP",
            ],
        ),
        (
            "mp",
            "mp_refill_endpoints",
            [
                "At 401-500 HP vs 1-100 HP, what are the MP refill rates per second?",
                "MP refill speed at full HP (401-500) compared to critical HP (1-100):",
                "How many MP per second regenerate at 401-500 HP vs 1-100 HP?",
            ],
            "10 MP/s at 401-500 HP, 50 MP/s at 1-100 HP",
            [
                "10 MP/s at 401-500 HP, 50 MP/s at 1-100 HP",
                "50 MP/s at 401-500 HP, 10 MP/s at 1-100 HP",
                "20 MP/s at 401-500 HP, 20 MP/s at 1-100 HP",
                "15 MP/s at 401-500 HP, 35 MP/s at 1-100 HP",
                "25 MP/s at 401-500 HP, 50 MP/s at 1-100 HP",
                "10 MP/s at 401-500 HP, 30 MP/s at 1-100 HP",
            ],
        ),
        (
            "mp",
            "mp_unaffordable_special",
            [
                "What happens right away if you pick a special that costs MP to start, and its cost is higher than your current MP?",
                "You pick a special that costs MP to start and you cannot pay for it. What does your fighter do?",
                "Picking a special that costs MP to start when you do not have enough MP:",
            ],
            "the special does not start and no MP is taken: the game starts a special only when you have its MP",
            [
                "the special does not start and no MP is taken: the game starts a special only when you have its MP",
                "the special starts anyway and drops your MP below zero, pausing MP refill until the debt is repaid",
                "the special still fires at reduced damage and spends whatever MP you currently have down to 0 MP",
                "the special starts normally by draining the missing cost from your HP bar instead of your MP bar",
                "the special does not start, but the game still drains all of your remaining MP down to 0 on failure",
                "the special queues up and fires automatically the moment passive MP regeneration reaches its MP cost",
            ],
        ),
        (
            "mp",
            "mp_short_still_works",
            [
                "A move says 'MP cost 12. It still works when MP runs out.' You have 5 MP and pick it. What happens?",
                "You pick a move that costs 12 MP and still works when MP runs out, with 5 MP left:",
                "With 5 MP, a move marked 'MP cost 12. It still works when MP runs out.' does what?",
            ],
            "it comes out in full, and your MP drops to 0",
            [
                "it comes out in full, and your MP drops to 0",
                "it fails to start, and no MP is taken at all",
                "it comes out in full, leaving -7 MP",
                "it comes out at half power, leaving 5 MP left",
                "it comes out in full, taking 7 HP for the gap",
                "it starts up, then cancels early at 0 MP left",
            ],
        ),
        (
            "mp",
            "mp_short_still_works_paid",
            [
                "A move says 'MP cost 12. It still works when MP runs out.' You have 30 MP and pick it. What happens?",
                "You pick a move that costs 12 MP and still works when MP runs out, with 30 MP:",
                "With 30 MP, a move marked 'MP cost 12. It still works when MP runs out.' does what?",
            ],
            "it comes out and takes 12, leaving 18",
            [
                "it comes out and takes 12, leaving 18",
                "it comes out and takes 0, leaving 30",
                "it comes out and takes all 30 down to 0",
                "it fails to start until MP reaches 50",
                "it comes out and takes 24, leaving 6",
                "it comes out and takes 6, leaving 24",
            ],
        ),
        (
            "mp",
            "explosion_hp_cost",
            [
                "Firen picks his explosion. Its frame costs mp 4300: what does that charge, and what HP does he need to start it?",
                "What do the last three digits and the thousands of Firen's explosion mp 4300 mean, and when can he not start it?",
                "Firen's explosion costs HP as well as MP. How much of each, and what HP does starting need?",
            ],
            "mp 4300 means 300 MP plus 40 HP, and it needs more than 40 HP to start: the thousands are tens of HP. It is the only such frame in the ten fighters.",
            [
                "mp 4300 means 4300 MP and 0 HP, and it can start at any HP above 0 once Firen saves enough MP over time; several fighters share frames like this.",
                "mp 4300 means 300 MP plus 40 HP, and it can start at any HP above 0 (even at 1 HP, leaving Firen alive at 1 HP); it is the only such frame here.",
                "mp 4300 means 430 MP and 0 HP, and it needs more than 430 MP to start with no HP cost at all; the trailing zero is ignored by the engine.",
                "mp 4300 means 300 MP plus 400 HP, and it needs more than 400 HP to start because the thousands digit stands for hundreds of HP in every fighter.",
                "mp 4300 means 300 MP plus 40 HP charged only if the blast misses, and it can start at 40 HP exactly; Firen and Freeze both have moves with an HP cost.",
            ],
        ),
        (
            "mp",
            "held_move_mp",
            [
                "How does a held special (such as fire_run, inferno, or whirlwind_kick) keep going after it starts, and when does it stop?",
                "After a held special starts, what governs how long it keeps running?",
                "What is the general MP rule for held specials like fire_run, inferno, and whirlwind_kick?",
            ],
            "it keeps going until your MP runs out or it is interrupted, draining MP each loop while MP refills",
            [
                "it keeps going for a fixed 30 ticks regardless of current MP, then stops cleanly even at full MP",
                "it keeps going for 0 extra MP after the startup cost, ending only when the player presses Defend",
                "it drains HP once MP runs out and continues indefinitely until the fighter is knocked down or KOd",
                "it keeps going until your MP runs out, while passive MP refill is completely paused during the move",
                "it charges all remaining MP up front on start and runs for a fixed 90 ticks without draining MP per loop",
            ],
        ),
        (
            "ball_rules",
            "ball_overlap_miss",
            [
                "What happens when a ball whose spawn hitbox starts ahead of you is fired while overlapping the enemy?",
                "Firing an energy ball at point-blank overlap with the enemy:",
                "Why can a ball fired while overlapping the enemy fail to connect?",
            ],
            "it spawns past the enemy's body and misses",
            [
                "it spawns past the enemy's body and misses",
                "it hits at point blank for double damage",
                "it reflects straight back into the caster",
                "it turns into a close punch automatically",
                "it hits the enemy twice on the same tick",
                "it breaks the enemy's guard before spawning",
            ],
        ),
        (
            "ground_fire",
            "ground_fire_standing",
            [
                "What happens to a guard held in ground fire while the fire run keeps hitting it?",
                "What happens if the fire run repeatedly hits a fighter blocking in the ground fire?",
                "Why can a fighter end up burning if it stays on block in the run's ground fire and the run hits it?",
            ],
            f"{ground_block_of(ground_guard)}, and repeated contacts can break the guard, letting a later hit burn the fighter",
            [
                "ground fire drains MP instead of adding guard, so the block holds forever until your MP bar runs completely dry",
                "ground fire resets the guard meter back to 0 on each touch, so blocking in the fire keeps the guard fresh",
                "ground fire ignores blocks completely and burns straight through a fresh front guard on the very first touch",
                "a block takes it with 0 guard added per touch, so only a hit from behind can break the guard and burn you",
                "a block takes it, 31 guard a touch, so the very first ground-fire contact breaks a fresh guard and burns right away",
            ],
        ),
        (
            "ground_fire",
            "burning_state",
            [
                "What happens to a fighter set on fire by a fire hit?",
                "An enemy hit by fire:",
                "When a fire attack sets a fighter on fire, what state does it enter?",
            ],
            "it flies through the air burning and lands lying down",
            [
                "it flies through the air burning and lands lying down",
                "it stays standing upright in a dizzy pose for 20 ticks",
                "it keeps acting normally while losing 1 HP every tick",
                "it is frozen solid in place until another hit lands",
                "it drops straight down without flying through the air",
                "it sprints forward burning and can still block hits",
            ],
        ),
        (
            "combat_states",
            "lying_unhittable",
            [
                "Can a fighter lying on the ground after a knockdown be hit?",
                "Hitting an enemy that is lying down:",
                "Is a knocked-down fighter hittable while lying on the floor?",
            ],
            "no: a lying fighter can't be hit until it gets up (it lies for about 31 ticks)",
            [
                "no: a lying fighter can't be hit until it gets up (it lies for about 31 ticks)",
                "yes: any melee strike or energy ball hits a lying fighter on the floor in full",
                "yes: a lying fighter takes double damage from every hit while flat on the floor",
                "only ranged specials and fire trails can hit a lying fighter on the ground",
                "no: a lying fighter can't be hit, and it stays flat on the floor for 90 ticks",
                "only attacks with fall over 40 can hit a lying fighter while it is on the floor",
            ],
        ),
        (
            "combat_states",
            "falling_hittable",
            [
                "What is the fall gate for touching a fighter that is falling after a hit and still has a body box?",
                "Which hits can touch a body in the hittable frames of a knockdown fall?",
                "When a fighter is in state 12 and has a body box, which hits pass the fall check?",
            ],
            "each hit needs fall over 40; kind-10 boxes skip the gate and lift whoever they meet, "
            "while kind-11 boxes meet too but only lift a victim that is already lifted",
            [
                "all hits pass the fall gate automatically once the fighter is airborne, regardless of each hit's fall value or whether the box is kind 0, kind 10, or kind 11",
                "the move's combined fall across all hits must exceed 40, and once it does every hit in the move touches the falling body regardless of its individual fall value",
                "every hit needs fall of at least 40 to touch a falling body, including kind-10 and kind-11 lift boxes, which never skip the fall gate on a falling fighter",
                "each hit needs fall over 60 to touch a falling body; both kind-10 and kind-11 lift boxes miss any falling fighter until the fighter lands and stands back up",
                "only hits with fall 40 or less can touch a falling body, while hits over 40 pass through; kind-10 boxes deal flat damage without lifting a falling fighter",
            ],
        ),
        (
            "combat_states",
            "rising_unhittable",
            [
                "Can a fighter that is getting up (or blinking as it thaws) be hit?",
                "Getting up, the get-up blink and the thaw blink: which of them can be hit?",
                "The state shows hittable_in_ticks on a rising or thawing enemy: what does it mean?",
            ],
            "no: getting up and its blink are one case, and so is the thaw blink, so a rising fighter can't be hit until its hittable_in_ticks reaches 0",
            [
                "no: getting up and its blink are one case, and so is the thaw blink, so a rising fighter can't be hit until its hittable_in_ticks reaches 0",
                "yes: as soon as the fighter starts getting up from the floor it is hittable again, and hittable_in_ticks only tracks its guard cooldown",
                "only the thaw blink can be hit before hittable_in_ticks reaches 0; the get-up blink stays invulnerable to every strike and projectile",
                "getting up can be hit in full as soon as the fighter leaves the floor, whereas the thaw blink stays unhittable until hittable_in_ticks is 0",
                "no for melee strikes, while projectiles and fire still hit during get-up blink and thaw blink before hittable_in_ticks counts down to 0",
                "yes: both the get-up blink and the thaw blink take reduced chip damage while hittable_in_ticks counts down, then full damage once it hits 0",
            ],
        ),
        (
            "combat_states",
            "frozen_locked",
            [
                "While a fighter is frozen solid, can it move, block, or attack, and what ends the ice?",
                "A frozen fighter is hit before it thaws: can it act, and what does the hit do?",
                "Frozen (ice) vs staggered or dizzy: what can the fighter do, and how does the state end?",
            ],
            "nothing: a frozen fighter cannot move, block, or attack until the ice ends about 91 ticks later, when it thaws and falls; any hit before that lands in full and knocks it down",
            [
                "it can still block incoming hits from the front while frozen, though it cannot move or attack until the ice ends about 91 ticks later and drops it upright into neutral",
                "it cannot move or attack, but it thaws after about 20 ticks straight into standing neutral while keeping its guard meter; hits before thaw only stagger it without knockdown",
                "it cannot act while frozen for about 91 ticks, and any hit before it thaws is blocked by the ice shell at a tenth of its damage without breaking the ice or knocking it down",
                "it can break out of the ice early by pressing Jump or Attack before the 91 ticks end, and any hit before it thaws resets the 91-tick freeze timer instead of knocking it down",
                "nothing while frozen for about 45 ticks, after which it thaws standing upright with full guard; any hit before that deals half damage and leaves it dizzy instead of knocking it down",
            ],
        ),
        (
            "combat_states",
            "staggered_dizzy_locked",
            [
                "While a fighter is staggered (reeling) or dizzy, can it move, block, or attack?",
                "Can a staggered or dizzy fighter block an incoming hit?",
                "What actions can a fighter take while staggered or dizzy?",
            ],
            "none: it cannot move, block, or attack until the state ends",
            [
                "none: it cannot move, block, or attack until the state ends",
                "it can still block from the front, though it cannot attack",
                "it can roll or jump out of stagger or dizzy at any moment",
                "it can still cast any special move that costs MP to cancel out",
                "it can walk slowly backward, though it cannot block or hit",
                "it can block while staggered, but cannot act while dizzy",
            ],
        ),
        (
            "combat_states",
            "drinking_locked_hit",
            [
                "While a fighter is drinking from a bottle, can it block or attack, and what happens if it is hit?",
                "A drinking fighter is hit: what happens to the drink?",
                "Rules of drinking from a bottle:",
            ],
            "it cannot move, block, or attack while drinking, and any hit stops the drink immediately",
            [
                "it cannot move, block, or attack while drinking, and any hit stops the drink immediately",
                "it can still block hits from the front while drinking and finishes the bottle right after",
                "it cannot move or attack while drinking, and a hit deals damage without stopping the drink",
                "drinking makes the fighter invulnerable to all hits until the bottle is completely empty",
                "it can walk and jump while drinking, and only a knockdown hit stops the bottle early",
                "it cannot block while drinking, but a hit only pauses the drink and lets it resume after",
            ],
        ),
        (
            "combat_states",
            "milk_vs_beer",
            [
                "What do milk and beer restore while being drunk?",
                "Milk vs beer restoration rates:",
                "Compare what drinking milk gives versus drinking beer:",
            ],
            "milk gives 4 HP every 5 ticks and 5 MP every 6 ticks; beer gives 3 MP a tick and no HP",
            [
                "milk gives 4 HP every 5 ticks and 5 MP every 6 ticks; beer gives 3 MP a tick and no HP",
                "milk gives 3 MP a tick and no HP; beer gives 4 HP every 5 ticks and 5 MP every 6 ticks",
                "both milk and beer restore 100 HP and 100 MP instantly as soon as the bottle is opened",
                "milk gives 10 HP a tick with no MP; beer gives 10 MP a tick with no HP while being drunk",
                "milk gives 4 HP every 5 ticks and no MP; beer gives 5 MP every 6 ticks and 2 HP a tick",
                "milk gives 8 HP every 8 ticks and 3 MP a tick; beer gives 6 MP a tick and 4 HP a tick",
            ],
        ),
    ]

    facts: list[dict] = []
    for topic, rule_id, qs, ans, pool in rules_spec:
        facts.append(
            {
                "group": "game_rule",
                "dim": "game_rule",
                "F": "rules",
                "move": rule_id,
                "kind": f"rule_{topic}",
                "qs": qs,
                "ans": ans,
                "pool": pool,
            }
        )

    bg_all_cands = [
        "Its run attack breaks a block.",
        "Its jump attack breaks a block.",
        "Its punch alone breaks a block.",
        "No basic attack breaks a block.",
        "Its super punch breaks a block.",
        "Its run attack, jump attack break a block.",
        "Its plain punch, run attack break a block.",
        "None of its basic attacks break a block.",
        "Every basic attack goes through a block.",
        "Its dash attack, jump attack break a block.",
        "Its dash attack, super punch, jump attack break a block.",
        "Its dash attack, run attack, super punch break a block.",
        "Its plain punch, run attack, jump attack break a block.",
        "Every basic attack leaves a fresh front guard intact.",
        "Its dash attack alone goes straight through a block.",
        "Its run attack, jump attack, plain punch go through it.",
        "Its dash attack, super punch break a block; run attack goes through.",
        "Every basic attack goes straight through a front block at full HP.",
        "Only its plain standing attack breaks a block; moving basics hold.",
        "Its dash attack, run attack break a block; jump attack holds guard.",
        "None of its basic attacks can break or go through a fresh front block.",
        "Its dash attack, run attack, jump attack, super punch all break a block; none goes through.",
        "Its run attack, super punch, jump attack break a block; its dash attack goes through a block.",
        "Every one of its basic attacks goes straight through a front block and deals full unblocked HP.",
        "Its plain punch, dash attack, run attack break a block; its super punch goes through a block.",
        "None of its basic attacks break or go through a fresh front block; every basic leaves it intact.",
    ]
    for F in TAUGHT:
        bg = fighters[F]["basicGuardLine"]
        if not bg:
            continue
        facts.append(
            {
                "group": "game_rule",
                "dim": "game_rule",
                "F": F,
                "move": "basic_attacks",
                "kind": "basic_guard",
                "qs": [
                    f"Which of {F}'s basic attacks break or go through a block?",
                    f"{F}: basic attacks that break or go through a block?",
                    f"What do {F}'s heavy basic attacks do against a block?",
                ],
                "ans": bg,
                "pool": _length_band(bg, bg_all_cands),
            }
        )

    return facts


def engine_fact(kind: str, fighter: str, move: str, qs: list[str], answer: str,
                wrong: list[str], evidence: list[str], eng: dict | None = None) -> dict:
    fact = {
        "group": "game_rule", "dim": "game_rule", "F": fighter, "move": move,
        "kind": kind, "qs": qs, "ans": answer, "pool": wrong, "evidence": evidence,
    }
    if eng is not None:
        fact["eng"] = eng
    return fact


def generate_collision_facts(rules: dict) -> list[dict]:
    facts = []
    class_names = {"normal": "normal ball", "piercing": "piercing ball", "breaker": "ball-breaker"}
    for left, right in (*combinations(class_names, 2), *((key, key) for key in class_names)):
        a, b = class_names[left], class_names[right]
        result = rules["classTable"][left][right]
        ans = collision_answer(result, f"the first {a}", f"the second {b}")
        clash_candidates = [
            f"the first {a} vanishes and the second {b} vanishes",
            f"the first {a} vanishes and the second {b} carries on",
            f"the first {a} carries on and the second {b} vanishes",
            f"the first {a} carries on and the second {b} carries on",
            f"the first {a} bounces back and the second {b} bounces back",
            f"the first {a} drops and the second {b} drops",
        ]
        facts.append(engine_fact("ball_class_clash", "rules", f"{left}_vs_{right}", [
            f"What happens when a plain {a} meets a plain {b}?",
            f"How do a plain {a} and a plain {b} affect each other on contact?",
            f"A plain {a} collides with a plain {b}. What do they do?",
        ], ans, [opt for opt in clash_candidates if opt != ans], result["rules"],
            {"left": left, "right": right, "ours": result["ours"], "theirs": result["theirs"]}))

    field_targets = {
        "normal": "Firen's fire ball", "chaser": "Dennis's chasing ball",
        "energy_disk": "John's piercing energy disk", "breaker": "a ball-breaker", "deep": "Deep's sword wave",
        "arrow": "Henry's super arrow", "weapon": "a thrown weapon", "column": "an ice column",
    }
    field_answers = {
        "stops": "it stops immediately and vanishes without passing",
        "sent_back": "it reverses course and flies back toward its thrower",
        "sent_back_homes": "it is sent back toward its thrower and chases again",
    }
    for key, name in field_targets.items():
        result = rules["field"][key]
        outcome = result["theirs"]
        answer = ("it is knocked out of the air and falls harmlessly" if key == "weapon" and outcome == "stops"
                  else field_answers[outcome])
        facts.append(engine_fact("field_vs_object", "John", key, [
            f"What happens to {name} when it reaches John's established force field?",
            f"What does John's force field do to {name} on contact?",
            f"When {name} meets John's force field, what happens to the incoming object?",
        ], answer, [
            "it splits into two pieces and both keep flying forward",
            "it passes straight through without changing its course",
            "it breaks the barrier and carries on forward",
            "it hovers frozen in place until the field fades",
            ("it reverses course and flies back toward its thrower" if outcome == "stops"
             else "it stops immediately and vanishes without returning"),
        ], result["rules"], {"fieldKey": key}))

    chaser = "Dennis's chasing ball"
    result = rules["chaserMelee"]
    facts.append(engine_fact("ball_reflect", "Dennis", "chasing_ball_melee", [
        f"What happens when an ordinary non-ice melee special hits {chaser}?",
        f"A non-ice melee special with a fist or kick hits {chaser}. What does the ball do?",
        f"How does {chaser} respond to a hit from a fighter's normal melee special?",
    ], f"it {BALL_OUTCOMES[result['ours']]}", [
        "it vanishes on impact and never returns to its thrower",
        "it goes back in a straight line and stops chasing",
        "it turns into a piercing shot and carries on forward",
        "it turns into an ice shot and reverses without chasing",
        "it slows down and drops harmlessly down to the ground",
    ], result["rules"]))

    result = rules["heldSwing"]
    facts.append(engine_fact("ball_reflect", "rules", "held_weapon_swing", [
        "What happens when a regular held weapon swings into Firen's normal ball?",
        "How does a swing with a non-ice held weapon affect Firen's ball?",
        "A fighter hits Firen's normal ball with a held stick. What happens to the ball?",
    ], f"the ball {BALL_OUTCOMES[result['theirs']]}", [
        "the ball vanishes immediately on impact",
        "the ball keeps moving in the same way",
        "the ball turns to ice and reverses back",
        "the ball splits into two smaller shots",
        "the ball drops harmlessly to the floor",
    ], result["rules"]))

    ice_labels = {"ice_ball": "Freeze's ice blast", "freeze_punch": "Freeze's fist", "ice_sword": "a held ice sword"}
    target_names = {
        200: "John's energy blast", 203: "Deep's sword wave", 205: "Dennis's energy ball",
        206: "Woody's energy ball", 207: "Davis's energy ball", 215: chaser, 216: "Jack's ball",
    }
    for target in rules["iceTargets"]:
        name = target_names[target["id"]]
        target_cls = (rules.get("targetClasses") or {}).get(str(target["id"]))
        for key, label in ice_labels.items():
            result = target[key]
            answer = (collision_answer(result, name, label) if key == "ice_ball"
                      else BALL_OUTCOMES[result["ours"]])
            ice_wrong = [
                f"{name} reverses in its original form with its original behavior and Freeze's ice blast vanishes",
                f"{name} vanishes immediately on impact and Freeze's ice blast vanishes immediately on impact too",
                f"{name} keeps flying forward in its original form and Freeze's ice blast vanishes on contact",
                f"{name} turns into an ice ball and flies back without chasing and Freeze's ice blast vanishes",
                f"{name} passes straight through unchanged and Freeze's ice blast carries on straight ahead",
            ] if key == "ice_ball" else [
                "reverses as an ordinary ball and keeps its own behavior",
                "vanishes on impact instead of flying back as a ball",
                "carries on forward as an ordinary ball without freezing",
                "turns into an ice ball and keeps flying forward at Freeze",
                "drops straight down as an inert ball and shatters on impact",
            ]
            facts.append(engine_fact("ball_clash" if key == "ice_ball" else "ball_reflect", "Freeze",
                                     f"{key}_{target['id']}", [
                f"What happens when {label} strikes {name}?",
                f"How does contact with {label} change {name}?",
                f"What is the outcome for {name} when it meets {label}?",
            ], answer, ice_wrong, result["rules"], {"side": key, "target": target["id"], "targetCls": target_cls,
                                     "ours": result["ours"], "theirs": result["theirs"]}))
    # B7: Firen's fireball is not on the conversion list. Against the ice
    # blast the two are normal against normal: each destroys the other.
    facts.append(engine_fact("ball_clash", "Freeze", "ice_ball_210", [
        "What happens when Freeze's ice blast strikes Firen's fireball?",
        "How does contact with Freeze's ice blast change Firen's fireball?",
        "What is the outcome for Firen's fireball when it meets Freeze's ice blast?",
    ], "Firen's fireball vanishes and Freeze's ice blast vanishes", [
        "Firen's fireball turns to ice and Freeze's ice blast goes on",
        "Firen's fireball goes on and Freeze's ice blast vanishes",
        "Firen's fireball vanishes and Freeze's ice blast goes on",
        "Firen's fireball and Freeze's ice blast pass through intact",
        "Firen's fireball flies back and Freeze's ice blast reverses",
    ], ["training/clashes/engine-proofs.md B7", "training/clashes/engine-proofs.md B1",
         "training/clashes/engine-proofs.md B3"],
        {"side": "ice_ball", "target": 210, "targetCls": "normal",
         "ours": "stops", "theirs": "stops"}))
    return facts


def generate_meeting_facts(fighters: dict, rules: dict) -> list[dict]:
    facts = []
    facts.append(engine_fact("on_frozen", "Freeze", "whirlwind", [
        "What happens when Freeze's whirlwind hits an already frozen enemy?",
        "Freeze's whirlwind against a frozen fighter: what happens?",
    ], "it deals damage and starts the freeze again", [
        "it passes right through a freeze untouched",
        "it deals damage without starting a new freeze",
        "it deals no damage and thaws the freeze early",
        "it deals no damage and starts the freeze again",
        "it knocks the enemy out of the freeze without damage",
    ], ["kind 16 damages the fighter and sets frame 200"], {"desc": "Freeze's whirlwind"}))
    facts.append(engine_fact("thrown_weapon_vs_ball", "rules", "arrow_vs_normal_ball", [
        "What happens when a plain arrow or ninja star meets a normal ball in flight?",
        "A thrown plain arrow or star touches a normal ball. What do they do?",
        "How does a normal ball affect a flying plain arrow or ninja star on contact?",
    ], "both stop: the normal ball is destroyed and the weapon is knocked out of the air and falls", [
        "the normal ball carries on untouched while the weapon is knocked out of the air and falls",
        "the weapon keeps flying untouched while the normal ball is destroyed and vanishes at once",
        "both pass through unchanged: the normal ball and the weapon keep flying on the same path",
        "the normal ball reverses toward its thrower while the weapon keeps flying along its path",
        "the normal ball is destroyed while the weapon reverses course and flies back at its thrower",
    ], ["training/clashes/engine-proofs.md W4", "jev-harness/src/lf2data/interactions.mjs:26-27"]))
    # arrow_vs_breaker (the weapon-versus-strong-ball lesson) removed 12-12: the
    # owner drops the two weapon lessons ("we can drop that instead of chasing
    # it i agree"); the chair kept the normal-ball one above (thrown_weapon_vs_ball /
    # arrow_vs_normal_ball). The pair family it backed is in select_flips.py's
    # DROPPED_BY_RULING.
    facts.append(engine_fact("whirlwind_vs_ball", "Freeze", "whirlwind", [
        "What happens when Freeze's whirlwind reaches a live ball, arrow or star?",
        "Freeze's whirlwind touches a ball or a thrown weapon in flight. What changes?",
        "Does Freeze's whirlwind stop, send back or freeze a ball it meets?",
    ], "nothing: its kind 15 and 16 boxes act only on a fighter, so balls and thrown weapons pass through untouched", [
        "it destroys normal balls on contact and knocks thrown weapons out of the air so they fall harmlessly to the floor",
        "it reverses normal balls back toward their throwers and sends thrown weapons flying straight back the same way",
        "it traps balls and thrown weapons inside the ice, freezing them in place until the whirlwind expires",
        "it turns every normal ball into an ice ball flying back while thrown weapons are destroyed on contact",
        "it lifts balls and thrown weapons upward into the air and breaks piercing balls on contact right away",
    ], ["px.js: kinds 15/16 act only when the victim's type is 0", "training/clashes/engine-proofs.md S1"]))
    facts.append(engine_fact("fire_run_vs_ball", "Firen", "fire_run", [
        "Firen's fire run meets a normal ball, arrow or star: which side wins?",
        "A normal ball flies at Firen during his fire run. What decides whether it lands?",
        "How does a normal ball or thrown weapon fare against Firen's running fire?",
    ], "whichever box touches first wins, with fire winning a tie: fire destroys the ball or drops the weapon and skips its hit, so only hitting Firen a tick earlier ends the run", [
        "the fire always wins regardless of timing: Firen's body is protected while running, so a normal ball or thrown weapon is always destroyed or dropped before it can land",
        "the shot always wins and lands on Firen to end the run, because projectiles resolve before fighter attacks and Firen's fire cannot destroy or drop a normal ball or thrown weapon",
        "neither side wins outright because both always trade: Firen's fire destroys the normal ball or drops the weapon while the shot still lands on Firen that same tick, ending his run",
        "neither side wins or changes the other during the run: Firen's fire passes around the normal ball or thrown weapon, and Firen carries through untouched without ending his fire run",
        "whichever box touches first wins, with the ball winning a tie: on a same-tick clash the ball or thrown weapon lands on Firen first and stops his fire run before burning",
    ], ["training/clashes/engine-proofs.md R2-R4", "B3", "W3", "T2-T3"], {"need": "normal"}))
    facts.append(engine_fact("fire_run_vs_ball", "Firen", "fire_run_strong", [
        "What happens when a piercing ball or ball-breaker reaches Firen during his fire run?",
        "A strong ball flies at Firen's running fire. Does the fire stop it?",
        "How does Firen's fire run fare against a piercing ball or ball-breaker?",
    ], "it always lands on Firen and ends the run: the fire cannot change a strong ball, so its hit still resolves that tick", [
        "the fire destroys the strong ball before it can reach Firen, so his fire run carries on completely uninterrupted",
        "both pass straight through each other untouched: the strong ball continues past and Firen keeps his fire run going",
        "whichever box touches first wins: if Firen's running fire touches first, the strong ball stops and Firen's run holds",
        "Firen's running fire weakens the strong ball into a normal ball on contact, which then vanishes without ending the run",
        "the strong ball lands on Firen for chip damage, but Firen's fire run has full armour so he keeps running right through it",
    ], ["training/clashes/engine-proofs.md R2-R3", "B2"], {"need": "strong"}))
    facts.append(engine_fact("heal_full_hp", "John", "heal_self", [
        "What happens if John heals himself while already at full HP?",
        "John picks his self-heal at full HP. How much HP does it restore, and what does it cost?",
        "Healing at full HP does what?",
    ], "it restores nothing but still costs its 350 MP: at full HP there is no HP to restore", [
        "it costs its usual 350 MP on cast to restore 100 bonus HP straight above full HP",
        "it refuses to start at full HP, taking 0 MP so there is nothing spent to restore HP",
        "it drains the 350 MP at full HP and uses it to restore 100 HP to the enemy instead",
        "it cannot restore HP at full HP, so it converts the 350 MP into a temporary force field",
        "it spends 350 MP at full HP to restore 50 permanent max HP above John's normal ceiling",
    ], ["src/state/enemykit.mjs heal_self", "state.me.hp at hpMax"]))
    # No ally facts (the owner, 12-14: one-on-one only, "make sure you are not leaving traces for it in the training data").
    facts.append(engine_fact("turn_back", "Rudolf", "turn_back", [
        "When does Rudolf's turn-back into his old self work?",
        "Rudolf picks turn-back. When does it have anything to turn back from?",
        "How does the state show whether Rudolf can turn back?",
    ], "only while transformed, when the menu offers it: state me.name shows the caught fighter's name, not Rudolf", [
        "at any time during the match, changing state me.name from Rudolf into a different random enemy fighter instead",
        "only while Rudolf is below half HP, when state me.name still shows Rudolf and the menu unlocks his turn-back",
        "only while holding an enemy in a grip, when state me.name still shows Rudolf and the enemy is caught",
        "only while Rudolf is invisible, when state me.name shows Rudolf and invisible_ticks is counting down",
        "only after Rudolf spawns shadow clones, when state me.name shows Rudolf and the clones are still alive",
    ], ["src/state/options.mjs turn_back", "src/executor/actions.mjs turn_back", "state me.name"]))
    facts.append(engine_fact("off_screen_shot", "rules", "ranged_off_screen", [
        "What happens to an ordinary flying ball when it goes out of the camera's view?",
        "Can a flying ball hit a fighter who is outside the camera's view?",
        "Where does the game remove a type-3 projectile that flies out of the stage?",
    ], "The camera does not affect the ball. It can hit an off-screen fighter if their boxes meet. "
       "The stage removes it once it goes more than 300 pixels past either end; its own lifetime can end it sooner.", [
        "The camera stops the ball the instant it goes past the edge of the visible screen: it vanishes out of view, so it can never hit an off-screen fighter or travel across the rest of the stage.",
        "The ball keeps flying when it goes out of the camera's view, but hit tests pause off screen, so it cannot hit an off-screen fighter and stays alive until it passes 300 pixels past either end of the stage.",
        "The camera does not stop the ball and it can hit an off-screen fighter, but the stage removes it the instant it goes past either end of the stage with no 300-pixel margin beyond the boundary.",
        "The camera does not affect the ball while it stays inside the stage, where it can hit an off-screen fighter, and once it goes to either end of the stage it bounces straight back into the arena.",
        "The camera does not affect the ball, so it can hit an off-screen fighter and keeps flying forever after it goes past either end of the stage until its own lifetime expires with no stage distance removal at all.",
    ], ["px.js J6av @883878 (type 3, x < -300 or x > stage width + 300)", "px.js ZLbB @893696 (world hit boxes)"]))
    facts.append(engine_fact("run_out_at_edge", "rules", "running_room", [
        "Your back is at the stage edge. Does running away gain ground?",
        "How does the ground you gain by running away change between the stage edge and mid-stage?",
        "What limits a straight run away when you are already at the end of the stage?",
    ], "At the stage edge, running farther outward gains no ground. Mid-stage, the same run gains ground "
       "when the path is clear.", [
        "At the stage edge, running farther outward keeps gaining ground past the end just as it does mid-stage on a clear path.",
        "At the stage edge, running outward bounces the fighter back toward mid-stage, losing ground instead of stopping at the end.",
        "Running away gains the exact same ground at the stage edge as mid-stage, because the stage scrolls outward with the run.",
        "At the stage edge, running outward wraps the fighter across the ground to the opposite stage end, while mid-stage it moves normally.",
        "At the stage edge, running outward gains ground at walking speed, whereas mid-stage running away stops after a single step.",
    ], ["px.js J6av @883505 (ordinary fighter x clamped to stage bounds)",
        "px.js @872386 (running step uses the fighter's running speed)",
        "_res_bg/lf/bg_x3.txt (Lion Forest width 3200)"]))
    facts.append(engine_fact("catch_transform", "Rudolf", "hold", [
        "What happens when Rudolf uses his transform while holding an enemy, and what does the first transform cost?",
        "During a neck hold, how does Rudolf's transformation affect the held fighter and Rudolf's MP?",
        "What does Rudolf's first transform from a neck hold do, and how much MP does it require?",
    ], "Rudolf throws the held enemy and turns into that fighter; the first transform costs 150 MP.", [
        "Rudolf keeps the held enemy in grip and turns into that fighter; the transform is free.",
        "The held enemy is thrown and turns into Rudolf, while Rudolf stays his fighter for a 150-MP transform.",
        "Rudolf releases the held enemy upright and turns into a random fighter; the first transform costs 150 MP.",
        "Rudolf throws the held enemy and turns into that fighter, but the first transform costs 350 MP.",
        "Rudolf drops the held enemy in place and turns into that fighter; the transform costs 50 MP.",
    ], ["jev-harness/src/state/options.mjs:944-950", "Rudolf frame 235 MP and catching transition"]))
    # The later transform, into the stored form (the owner, 12-14: the state shows stored_form, 'none' before a catch,
    # "and we teach the model not to pick it"; 12-17: the live-state question goes in). Grounded on Rudolf's own state
    # by b_rudolfform; this stateless row states the rule.
    facts.append(engine_fact("rudolf_stored_form", "Rudolf", "transform", [
        "What does Rudolf's transform do before he has caught anyone, and what does it do once he has?",
        "Before and after his first neck-hold catch, what happens when Rudolf uses his transform?",
        "How does a stored caught form change what Rudolf's transform does?",
    ], "Before any catch it does nothing, since it needs a prior catch; after one it turns him into the last fighter he caught, at no MP.", [
        "Before any catch it turns him into the enemy he faces for 150 MP; after one it turns him into the last fighter he caught, at no MP.",
        "Before any catch it turns him into a random fighter; after one it turns him into the last fighter he caught for 150 MP.",
        "Before any catch it does nothing; after one it turns him into the last fighter he caught, but only while he holds an enemy by the neck.",
        "Before any catch it makes him invisible; after one it turns him into the last fighter he caught, at no MP.",
        "Before any catch it does nothing; after one it turns him into the first fighter he ever caught, for 150 MP each time.",
    ], ["jev-harness/src/state/enemykit.mjs specialDesc (becomes last_caught: 'Needs a prior catch.', turns at no MP)",
        "jev-harness/src/state/arena.mjs stored_form"]))
    facts.append(engine_fact("flip_body_window", "rules", "projectile", [
        "How can a projectile interact with a fighter during a bodyless flip and after a hittable body box returns?",
        "Compare projectile contact during bodyless somersault frames and after the fighter has a body box again.",
        "What changes for a projectile when a flipping fighter's hittable body box returns?",
    ], "Bodyless somersault frames have no body for the projectile to hit; after a body box returns, a projectile whose hit box overlaps it can hit.", [
        "The fighter is hittable throughout the bodyless somersault frames, then loses the body box once landing returns so a projectile passes through.",
        "Starting bodyless somersault frames makes the fighter invulnerable to any projectile until the next attack, even after a hittable body box returns.",
        "A projectile can still hit during bodyless somersault frames, but once the fighter's landing body box returns that projectile passes through harmlessly.",
        "Bodyless somersault frames reflect any projectile that crosses them; after a body box returns, a projectile is blocked automatically without damage.",
        "Neither bodyless somersault frames nor the body box that returns can be hit by a projectile; only melee strikes can connect after a flip.",
    ], ["jev-harness/src/state/options.mjs:956-998", "training/clashes/engine-proofs.md T1-T2"]))
    facts.append(engine_fact("flip_recovery", "rules", "ordinary_fall", [
        "After an ordinary knockdown, what are the landing HP charge and recovery difference for an upright flip versus staying down?",
        "Compare an upright flip with staying down after an ordinary knockdown, in landing damage and recovery.",
        "What landing HP does an ordinary knockdown charge, and which fall choice reaches an upright state sooner?",
    ], "An ordinary knockdown charges 0 HP on landing either way; an upright flip can return to an actionable state sooner.", [
        "An ordinary knockdown charges 30 HP on landing either way; neither an upright flip nor staying down recovers sooner.",
        "An ordinary knockdown charges 30 HP on landing for an upright flip and 0 HP staying down; neither recovers sooner.",
        "An ordinary knockdown charges 0 HP on landing either way, but staying down always reaches an upright actionable state sooner than a flip.",
        "An ordinary knockdown charges 30 HP on landing if you stay down and 0 HP if you flip upright, while staying down recovers sooner.",
        "An ordinary knockdown charges 20 HP on landing if you stay down and 10 HP if you flip upright, with staying down recovering sooner.",
    ], ["rule_fall knockdown_landing_damage", "jev-harness/src/state/options.mjs:977-1001"]))
    facts.append(engine_fact("grab_dizzy", "rules", "walk_catch", [
        "What can happen when a fighter walks into a dizzy enemy within the ordinary catch box?",
        "What can the ordinary walking catch do when its catch box reaches a dizzy opponent?",
        "When the walking catch box reaches a dizzy opponent, what can the fighter start?",
    ], "The fighter can catch the dizzy opponent in a neck hold.", [
        "The fighter's catch box pushes the dizzy opponent out of reach.",
        "The fighter throws the dizzy opponent with no catch hold.",
        "The fighter can catch a dizzy opponent only after dizzy ends.",
        "The fighter's catch box knocks the dizzy opponent down.",
        "The fighter's catch box bounces off a dizzy opponent.",
    ], ["px.js ZLbB @893696 (kind-1 box contact)", "game walking frames 5 through 8; catching frames H1 through H3"]))
    for arrival, remaining, answer, timing_wrong in (
        (8, 12, "The enemy is still dizzy, with about 4 ticks remaining.", [
            "The enemy recovered from dizzy 4 ticks before contact.",
            "The enemy is still dizzy, with about 8 ticks remaining.",
            "The enemy stays dizzy for unlimited ticks until hit.",
            "The catch reaches the dizzy enemy in 0 ticks anywhere.",
            "The enemy is still dizzy, with about 12 ticks remaining.",
        ]),
        (14, 12, "The enemy has recovered from the dizzy state before the catch reaches it.", [
            "The enemy is still dizzy with 6 ticks left when the catch reaches it.",
            "The enemy is still dizzy with 2 ticks left when the catch reaches it.",
            "The enemy stays in the dizzy state until another attack lands before the catch reaches it.",
            "The walking catch reaches the dizzy enemy immediately regardless of travel time.",
            "The enemy enters a second dizzy state right as the walking catch reaches it.",
        ]),
    ):
        facts.append(engine_fact("grab_dizzy_timing", "rules", f"arrival_{arrival}", [
            f"The walking catch reaches an enemy in {arrival} ticks. Its uninterrupted dizzy lasts {remaining} more ticks. What is its state on arrival?",
            f"With {remaining} ticks of uninterrupted dizzy left and the catch arriving in {arrival}, is the enemy still dizzy on arrival?",
            f"An enemy stays dizzy for another {remaining} ticks, while the walking catch takes {arrival} ticks to arrive. What happens first?",
        ], answer, timing_wrong, ["px.js @902781 (dizzy pose chain)", "game walking frames 5 through 8"], {"arrival": arrival}))
    for fighter, data in fighters.items():
        hold = data["hold"]
        assert all(type(value) is int and value > 0 for value in hold.values()), (fighter, hold)
        facts.append(engine_fact("hold_components", fighter, "damage", [
            f"In {fighter}'s neck hold, how much damage does the punch deal and how much landing loss does the throw charge?",
            f"What are the punch damage and the throw's base landing loss from {fighter}'s neck hold?",
            f"How much HP is charged by one punch in {fighter}'s grip and by the landing from its throw?",
        ], f"{hold['punchDamage']} per punch and {hold['throwDamage']} base landing loss from the throw", [
            "30 HP per punch and 15 base landing loss from the throw",
            "15 per punch and 15 base landing loss from a throw",
            "0 per punch and 30 base landing loss from a throw",
            "20 HP per punch and 40 base landing loss from the throw",
            "15 per punch and 0 base landing loss from the throw",
        ], ["H2", "H3"], {"punch": hold['punchDamage'], "throw": hold['throwDamage']}))

        for extra in range(4):
            timer, count = 300 - hold["catchCost"], 0
            while timer >= hold["idleCost"] * (1 + extra):
                timer -= hold["idleCost"] * (1 + extra) + hold["punchCost"]
                count += 1
            timing = ("one extra idle-grip tick before each punch" if extra == 1
                      else f"{extra} extra idle-grip ticks before each punch")
            facts.append(engine_fact("hold_components", fighter, f"timing_{extra}", [
                f"At {timing}, how many punches fit in {fighter}'s hold, and what is the most punches a throw can follow?",
                f"For {fighter}'s hold with {timing}, give the punch limit and the last chance to throw.",
                f"With {timing}, how many punches fit in {fighter}'s hold, and after which punch is it too late to throw?",
            ], f"{count} punches fit. A throw can follow at most {count - 1} punches.", [
                f"{count} punches fit. A throw can still follow all {count} punches.",
                f"{count - 1} punches fit. A throw may follow {count - 2} punches.",
                f"{count + 1} punches fit. A throw can follow up to {count} full punches.",
                f"{count} punches fit. A throw may follow {count - 2} punches.",
                f"{count - 1} punches fit. A throw can follow at most {count - 1} punches.",
            ], ["H1", "H2", "H3"]))

        facts.append(engine_fact("hold_components", fighter, "timer", [
            f"How does {fighter}'s neck-hold timer start, count down, and release the target?",
            f"What starts and ends the hold timer for {fighter}, and what subtracts from it?",
            f"While {fighter} holds an enemy, what is the timer's starting value and when does it let go?",
        ], (f"it starts at 300, draining each tick by the catching frame's decrease "
            f"({hold['catchCost']} on catch, {hold['idleCost']} per idle-grip tick, "
            f"{hold['punchCost']} per punch), and releases when below 0 on the idle grip."), [
            f"it starts at 300, draining {hold['catchCost']} on catch and {hold['punchCost']} per punch with 0 drain per idle-grip tick, and releases the enemy automatically right on the fifth punch.",
            f"it starts at 200, draining each tick by the catching frame's decrease ({hold['catchCost']} on catch, {hold['idleCost']} per idle-grip tick, {hold['punchCost']} per punch), and releases mid-punch the moment it hits 0.",
            f"it starts at 300, draining a flat {hold['idleCost']} per tick on every single catching frame regardless of punches or catch cost, and releases the enemy immediately once the timer reaches 0.",
            f"it starts at 100, draining {hold['punchCost']} only when a punch lands with no per-tick drain while holding the idle grip, and releases the target as soon as its guard breaks.",
            f"it starts at 300, rising each tick by the catching frame's value ({hold['catchCost']} on catch, {hold['idleCost']} per idle-grip tick, {hold['punchCost']} per punch), and releases the target once past 500.",
        ], ["H1", "H3"]))

        for move in {m["name"]: m for m in [*data["basics"], *data["specials"]]}.values():
            if not move["hits"] or move["hits"] < 2:
                continue
            name = f"{fighter}'s {move['name']}"
            impacts = list(zip(move["hitAt"], move["hitDamages"], move["hitFalls"], strict=True))
            assert len(impacts) == move["hits"], (name, impacts)

            def impact_text(entries: list[tuple[int, int, int]]) -> str:
                return ", then ".join(f"tick {tick} ({damage} damage, fall {fall})" for tick, damage, fall in entries)

            attack = f"the casting strikes of {name}" if move.get("shield") else name
            facts.append(engine_fact("dizzy_impacts", fighter, move["name"], [
                f"Counting from the start of {attack}, what are the ticks, HP damage and fall of its unblocked hits?",
                f"Which sequence gives the unblocked hits of {attack}, with their tick, damage and fall?",
                f"Read the unblocked impact sequence for {attack}. When does each hit land, and what damage and fall does it have?",
            ], impact_text(impacts), [
                impact_text([(tick + 8, damage, fall) for tick, damage, fall in impacts]),
                impact_text([(tick, damage, fall + 20) for tick, damage, fall in impacts]),
                impact_text([(tick, damage + 10, fall) for tick, damage, fall in impacts]),
                impact_text([(max(1, tick - 2), damage, 5 if fall >= 20 else 1) for tick, damage, fall in impacts]),
                impact_text([(max(1, tick - 1), damage + 5, fall + 10) for tick, damage, fall in impacts]),
            ], ["R2", "Hits that change with time or distance (px.js @903666)",
                "build/_profiles.json hitAt/hitDamages/hitFalls"],
            {"damages": [damage for _, damage, _ in impacts],
             "total": sum(damage for _, damage, _ in impacts)}))

    facts.append(engine_fact("dizzy_duration", "rules", "recovery", [
        "When does a grounded fighter recover from an uninterrupted dizzy?",
        "Does the fall meter draining down to 40 end dizziness on the ground?",
        "From entering dizzy on the ground to recovering without another hit, what ends it?",
    ], "Dizziness ends when the dizzy pose frames finish playing: the fall meter is set to 60 on entry and draining it does not end the dizziness.", [
        "Dizziness ends after 20 ticks of meter decay: the fall meter starts at 60 on entry and draining it down to 40 ends the dizzy pose early.",
        "Dizziness ends after 10 ticks of meter decay: the fall meter starts at 60 on entry and draining it down to 50 ends the dizzy pose at once.",
        "Dizziness never ends on its own once entered: the fall meter freezes at 60 without draining and the dizzy pose repeats until another hit lands.",
        "Dizziness ends only when draining the fall meter takes it all the way from 60 down to 0, looping the dizzy pose frames until it empties.",
        "Dizziness ends as soon as the fighter presses Defend or Jump, draining the fall meter from 60 straight to 0 without finishing the dizzy pose.",
    ], ["px.js @902781 sets the meter to 60 on entry to frame 226", "dizzy runs frames 226-229 then leaves the state", "src/state/arena.mjs painWindow", "saved recovery exits frame 229 waiting 6 at meter 33, recovers next tick at 32"]))

    transform = next(m for m in fighters["Louis"]["specials"] if m["hpBelow"] is not None)
    hp = transform["hpBelow"]
    facts.append(engine_fact("louis_transform", "Louis", transform["name"], [
        "What HP lets Louis transform, and in which directions does the transform send wind?",
        "When is Louis's transform available, and what winds come out as he transforms?",
        "Give Louis's transform HP condition and the directions of its two winds.",
    ], f"Louis can transform below {hp} HP. He sends one live wind forward and one backward.", [
        f"Louis can transform at {hp} HP or higher. He sends a live wind forward twice in a row.",
        f"Louis can transform below {hp} HP. He sends only a single live wind straight forward.",
        "Louis can transform at any HP level. He sends one live wind forward and one backward.",
        f"Louis can transform below {hp} HP. He sends one live wind upward and one sideways.",
        "Louis can transform only below 50 HP. He sends one live wind forward and one backward.",
    ], ["S4", "R3", "R3–R6 per-fighter note", "build/_profiles.json Louis transform.hpBelow"], {"hpBelow": hp}))

    armour_evidence = ["#22 (lf2-s13, lf2-s14 D1)", "jev-harness src/state/arena.mjs louisArmoured",
                       "jev-harness src/state/enemykit.mjs utilityText armour_off"]
    facts.append(engine_fact("louis_armour", "Louis", "armour", [
        "What does Louis's armour do to a hit that lands on him?",
        "When Louis's armour is on and a hit lands, how much damage does it deal and does he stagger?",
        "Describe the effect of Louis's armour on an ordinary hit.",
    ], "The hit deals a tenth of its damage and does not stagger him.", [
        "The hit deals half of its damage and does not stagger him.",
        "The hit deals zero damage to him and makes him stagger back.",
        "The hit deals its full damage to him and does not stagger him.",
        "The hit deals a tenth of its damage and makes him stagger.",
        "The hit deals a quarter of its damage and makes him stagger down.",
    ], armour_evidence))
    facts.append(engine_fact("louis_armour", "Louis", "armour_bypass", [
        "Which hits get through Louis's armour at full effect?",
        "What kinds of hit ignore Louis's armour?",
        "Louis's armour is on. Which hits still land in full?",
    ], "Fire, ice and piercing hits.", [
        "Only ball-breaker wind hits.",
        "Only jumping and dash hits.",
        "No hits until he drops it.",
        "All melee and weapon hits.",
        "Only fire and normal ball hits.",
    ], armour_evidence))
    facts.append(engine_fact("louis_armour", "Louis", "armour_off", [
        "When is Louis's armour off before he throws it off?",
        "Louis still has his armour. When does it not protect him?",
        "In which moments does Louis's armour not work, short of throwing it off?",
    ], "While he attacks, and while his guard meter is above 1.", [
        "While he is walking or running across the stage floor.",
        "While his remaining HP is below half of his maximum.",
        "Only while he is lying flat on the ground after a fall.",
        "While he is jumping or dashing through the air.",
        "While he blocks, and while his MP is below half full.",
    ], armour_evidence))

    landing_costs = {data["hold"]["throwDamage"] for data in fighters.values()}
    assert len(landing_costs) == 1
    cost = next(iter(landing_costs))
    facts.append(engine_fact("throw_landing", "rules", "landing_loss", [
        "How much base landing HP loss does a thrown fighter owe if it stays down, and what does an upright flip save?",
        "Compare the base landing charge for staying down after a neck throw with landing after a successful upright flip.",
        "After a neck throw, how does a successful flip change the HP charged by the landing itself?",
    ], f"Staying down charges {cost} base HP on landing. A successful flip saves that entire charge.", [
        f"Staying down charges {cost} base HP on landing. A successful flip still charges all {cost} HP.",
        f"Staying down charges 0 base HP on landing. A successful flip adds the {cost} base HP charge.",
        f"Staying down adds no landing charge: {cost} HP is charged at throw start before a successful flip.",
        f"Staying down charges {cost} base HP on landing. A successful flip saves only half the charge.",
        "Staying down charges 15 base HP on landing. A successful flip cuts that charge to 5 HP.",
    ], ["H2", f"src/state/fields.mjs F.landingLoss ({rules['landingLoss']})", "px.js @864166, @865829, @920698"]))
    # Consistency additions (owner 12-11: every pairs lesson in Fact School
    # too): engine rules with no can't-work pair, each naming its objects.
    facts.append(engine_fact("flame_vs_field", "Firen", "flame", [
        "Firen pours his flame breath at John through John's standing force field. What happens to the flame, and what happens to Firen's fireball instead?",
        "How does John's standing force field treat Firen's flame breath, compared with his fireball?",
        "Firen's flame reaches John's force field. Does the field stop it, send it back, or let it through?",
    ], "the flame passes through untouched: the field has no body box, so no hit box meets it. "
         "A fireball is different: the field sends it back.", [
        "the field catches the flame and sends it back at Firen, just like the field sends Firen's fireball flying straight back at him.",
        "the field destroys the flame on contact without sending it back, while Firen's fireball passes straight through the field untouched.",
        "both the flame and Firen's fireball pass straight through the field without bouncing back because fire ignores John's force field.",
        "the flame destroys the field immediately on contact without bouncing back, while Firen's fireball is destroyed and vanishes on contact too.",
        "the flame is stopped by the field instead of bouncing back until the field runs out of HP, while Firen's fireball knocks the field down early.",
    ], ["training/clashes/engine-proofs.md F4", "training/clashes/engine-proofs.md F1",
         "12-05 clashrig: flame took John 500 to 415 through the field"]))
    # John's field cast too late: dropped from Fact School and the pairs (owner 12-12: "a very narrow edge case").
    # weapon_into_strike (the weapon-into-strike lesson) removed 12-12 with the
    # other weapon lesson: the owner drops the two weapon lessons narrowly and
    # keeps the normal-ball fact (thrown_weapon_vs_ball / arrow_vs_normal_ball).
    # Its pair family thrown_weapon_into_strike is in select_flips.py's
    # DROPPED_BY_RULING.
    facts.append(engine_fact("flip_up_edge", "rules", "edge", [
        "You are falling with the wall 60 or less behind you and the enemy free and closing. What does flipping up risk, and what does staying down cost after an ordinary (non-thrown) fall?",
        "Falling near your wall with the enemy free: compare flipping up with staying down.",
        "Why is flipping up the bad pick when you fall at the wall with the enemy near, and what does staying down cost there?",
    ], "flipping up puts you at the wall in a ~3-tick helpless landing crouch while the enemy is free; "
         "staying down costs 0 HP on an ordinary fall and avoids that crouch (only a thrown fall charges 30 HP unless flipped).", [
        "flipping up is safe at the wall because the landing crouch automatically blocks incoming hits from the free enemy for those 3 ticks; staying down charges 30 HP on an ordinary fall just like a thrown fall.",
        "flipping up skips the landing crouch altogether at the wall and returns you to neutral before the free enemy arrives; staying down costs 30 HP on both an ordinary fall and a thrown fall and leaves you hittable flat.",
        "flipping up bounces you away from the wall out of the free enemy's reach with no landing crouch at all; staying down costs 20 HP on an ordinary fall and 30 HP on a thrown fall with no way to avoid the landing damage.",
        "flipping up grants 15 ticks of get-up blink through the landing crouch at the wall so the free enemy cannot hit you; staying down skips that blink and charges 30 HP on an ordinary fall just like a thrown fall.",
        "flipping up puts you in a ~3-tick landing crouch only in mid-stage, while at the wall it rolls away from the free enemy; staying down costs 30 HP after an ordinary fall just as it does after a thrown fall.",
    ], ["room_behind 60 or less with the enemy free and near", "the landing crouch lasts about 3 ticks with no action",
         "throw_landing covers the thrown fall"],))
    return facts


# D6 (the owner 12-19 "agreed"): what a punch or a held sword does and does not
# turn, per Neon's code reading (code-proofs 1219 question 4). Each row names the
# exact ball the answer is looked up for (Dennis 205 vs his chaser 215 share a
# class word, and 210/209 are the two normal balls sent back unchanged).
def generate_reflect_boundary_facts(rules: dict) -> list[dict]:
    facts = []
    strikers = {
        "plain": ("a plain non-ice punch", "a plain non-ice punch"),
        "fist": ("Freeze's fist", "Freeze's fist"),
        "sword": ("a held ice sword", "a held ice sword"),
    }
    untouchable = {
        "piercing": ("Henry's super arrow", "piercing"),
        "breaker": ("Henry's or Louis's wind (a ball-breaker)", "breaker"),
    }
    # A piercing ball or ball-breaker: the strike cannot touch it, it hits the fighter.
    for key, (label, cls) in untouchable.items():
        for skey, (subj, _) in strikers.items():
            res = rules["reflect"][skey][key]
            assert res["ours"] == "no_meeting" and res["theirs"] == "hits_fighter", (skey, key, res)
            facts.append(engine_fact("ball_reflect", "rules", f"reflect_{skey}_{key}", [
                f"What happens when {subj} meets {label}?",
                f"{label} reaches {subj}. Does the strike turn it?",
                f"How does {subj} affect {label}?",
            ], f"the strike cannot touch it: {label} ignores the punch or sword and lands on the fighter in full.", [
                f"the strike sends {label} back toward its thrower.",
                f"the strike turns {label} into an ice ball flying back.",
                f"the strike destroys {label} on contact without taking its hit.",
                f"the strike and {label} pass through each other untouched.",
                f"the strike stops {label} in mid-air where it hangs until it fades.",
            ], ["training/clashes/engine-proofs.md B2", "training/clashes/engine-proofs.md M1",
                 "C:/Users/Ahmed Ibrahim/.mngr/pi/briefs/neon-code-proofs-1219.md Q4"],
                {"side": skey, "targetCls": cls}))
    # The two normal balls sent back unchanged: Firen's fire ball and Freeze's
    # own ice ball (both off the seven-ball turn list, so B3 sends them back as
    # they are).
    unchanged = {"fireball": "Firen's fire ball", "iceball": "Freeze's ice ball"}
    for key, label in unchanged.items():
        for skey, (subj, _) in strikers.items():
            res = rules["reflect"][skey][key]
            assert res["ours"] == "goes_on" and res["theirs"] in ("sent_back",), (skey, key, res)
            facts.append(engine_fact("ball_reflect", "rules", f"reflect_{skey}_{key}", [
                f"What happens when {subj} meets {label}?",
                f"{label} reaches {subj}. What does the strike do to it?",
                f"How does {subj} affect {label}?",
            ], f"{label} reverses and flies back at its thrower unchanged (sent back, not frozen).", [
                f"{label} turns into an ice ball and flies back without chasing.",
                f"{label} vanishes on contact and the strike carries on.",
                f"{label} ignores the strike and lands on the fighter in full.",
                f"{label} and the strike pass through each other untouched.",
                f"{label} stops in mid-air on the strike without reversing.",
            ], ["training/clashes/engine-proofs.md B3", "training/clashes/engine-proofs.md M3",
                 "C:/Users/Ahmed Ibrahim/.mngr/pi/briefs/neon-code-proofs-1219.md Q4"],
                {"side": skey, "targetCls": "normal"}))
    # The seven-ball turn, per striker, with each target named exactly, is built
    # in generate_meeting_facts (Freeze's fist and sword against each of the
    # seven ids); it is left there.
    return facts


def generate_final_review_facts(fighters: dict) -> list[dict]:
    """Facts added for the final run (council lf2-final-review round 4).
    All three are facts only, no pairs: the owner's 4-punch hold sentence,
    a per-fighter juggle summary read off the game data, and the invisible
    Rudolf state field."""
    facts = []

    for fighter, data in fighters.items():
        hold = data["hold"]
        assert all(type(value) is int and value > 0 for value in hold.values()), (fighter, hold)
        # The game's own hold-timer rule (H1-H3), with no harness timing in it (L19, Neon 8541de82: the old row
        # taught "4 punches into a throw at the harness's normal timing", wrong once the punches are pressed a tick
        # faster). The count given is at the game's fastest pressing (on the grip's first tick); live, the state's
        # hold_timer_at_grip and punches_this_hold say where the timer is.
        timer, fast = 300 - hold["catchCost"], 0
        while timer >= hold["idleCost"]:
            timer -= hold["idleCost"] + hold["punchCost"]
            fast += 1
        idle, cost, catch = hold["idleCost"], hold["punchCost"], hold["catchCost"]
        punch, throw = hold["punchDamage"], hold["throwDamage"]
        rule = (f"The hold timer starts at 300 and the catch takes {catch}; each tick on the idle grip takes {idle} "
                f"and each punch {cost}. The hold ends on the idle grip once the timer is below 0, and a throw starts "
                f"only from the idle grip. Pressed on the grip's first tick, {fast} punches fit and a throw is still "
                f"possible after the {fast - 1}{_ordinal(fast - 1)}; every extra tick on the grip costs {idle} more. "
                f"A punch deals {punch} HP and the throw {throw} HP on landing.")
        facts.append(engine_fact("hold_best", fighter, "hold_best", [
            f"In {fighter}'s neck hold, how does the hold timer limit the punches and the throw?",
            f"{fighter} has a dizzy enemy in a neck hold. What decides how many punches fit before a throw?",
            f"How does {fighter}'s neck-hold timer work, and how many punches fit at the fastest pressing?",
        ], rule, [
            rule.replace("starts at 300", "starts at 500"),
            rule.replace("The hold ends on the idle grip once the timer is below 0", "Each punch ends the hold once the timer is below 0"),
            rule.replace(f"{fast} punches fit and a throw is still possible after the {fast - 1}{_ordinal(fast - 1)}",
                         f"{fast} punches fit and a throw is still possible after the {fast}{_ordinal(fast)}"),
            rule.replace("every extra tick on the grip costs", "extra ticks on the grip cost nothing; only a punch costs").replace(f" {idle} more.", "."),
            rule.replace(f"{fast} punches fit", f"{fast + 2} punches fit").replace(f"after the {fast - 1}{_ordinal(fast - 1)}", f"after the {fast + 1}{_ordinal(fast + 1)}"),
        ], ["training/clashes/engine-proofs.md H1-H3", "H2", "H3",
             "python -I training/engine-tools/hold_timer.py"]))

    # Rudolf's transform from the hold: same punch math, but the hold must
    # stay alive and the first transform costs 150 MP.
    facts.append(engine_fact("hold_best", "Rudolf", "hold_transform", [
        "Rudolf holds a dizzy enemy and turns into it from the hold. How many punches into a transform deals the most damage, and what does it need?",
        "For Rudolf's dizzy grab into his transform, what is the best damage and what must still be available?",
        "Rudolf punches a held enemy and then transforms from the hold. How many punches first, and what does the transform cost and need?",
    ], "Each punch deals 15 HP and the transform from the idle grip adds 30; it needs the hold still alive (the hold "
         "timer not yet below 0 on the idle grip) and the first transform costs 150 MP, so as many punches as the "
         "timer leaves, then the transform with 150 MP left.", [
        "Each punch deals 15 HP and the transform adds 30, but transforming ends the hold for 0 MP, so any punch beforehand cancels the transform.",
        "Each punch deals 15 HP and the transform adds 30; the first transform costs 0 MP, so only the hold needs to stay alive.",
        "Each punch deals 15 HP and the transform adds 30; it works even after the hold has ended, as long as 150 MP is left.",
        "Each punch deals 15 HP and the transform adds nothing; the first transform costs 150 MP while the hold stays alive.",
        "Each punch deals 15 HP and the transform adds 30; the first transform costs 250 MP while the hold is still alive.",
    ], ["training/clashes/engine-proofs.md H1-H3", "H2",
         "jev-harness/src/state/options.mjs turn_back"]))

    for fighter, data in fighters.items():
        seen: set[str] = set()
        can, weak = [], []
        for m in [*data["specials"], *data["basics"]]:
            if m["name"] in seen:
                continue
            seen.add(m["name"])
            # Lifts first: a move with lift boxes but no recorded falls
            # (Henry's sonata) still qualifies via its kind-10 boxes.
            name = m["name"]
            if fighter in ("Henry", "Rudolf") and name == "punch" and m.get("kind") == "ranged":
                name = "shoot"  # the menu's name for their basic attack
            falls = sorted(set(m.get("directFalls") or []) | set(m.get("spawnedFalls") or []))
            if m.get("lifts"):
                can.append(f"{name} (its kind-10 boxes)")
            elif not falls:
                continue  # no hitboxes that affect fighters: not a juggling question
            elif all(fall > 40 for fall in falls):
                can.append(name)
            elif any(fall > 40 for fall in falls):
                each = m.get("hitFalls") or []
                if (not m.get("spawnedFalls") and sorted(set(each)) == falls
                        and [i for i, fall in enumerate(each) if fall > 40] == [len(each) - 1]):
                    can.append(f"{name} (only its last hit)")
                else:
                    strong = sorted(fall for fall in falls if fall > 40)
                    can.append(f"{name} (only its fall {' or '.join(map(str, strong))} hits)")
            else:
                weak.append(name)
        bare = lambda s: s.split(" (")[0]
        if weak:
            answer = (f"can still hit him: {', '.join(can)}. "
                      f"Pass through him: {', '.join(weak)}.")
            juggle_wrong = [
                f"can still hit him: {', '.join([*can, *weak])}. Pass through him: none.",
                f"can still hit him: {', '.join([weak[0], *can[1:]])}. Pass through him: {', '.join([bare(can[0]), *weak[1:]])}.",
                f"can still hit him: {', '.join([*can[:-1], weak[0]])}. Pass through him: {', '.join([bare(can[-1]), *weak[1:]])}.",
                f"can still hit him: {', '.join(can[1:])}. Pass through him: {', '.join([bare(can[0]), *weak])}.",
                f"can still hit him: {', '.join(can[:-1])}. Pass through him: {', '.join([bare(can[-1]), *weak])}.",
            ]
        else:
            answer = f"can still hit him: {', '.join(can)}. Pass through him: none."
            juggle_wrong = [
                f"can still hit him: {', '.join(can[1:])}. Pass through him: {bare(can[0])}.",
                f"can still hit him: {', '.join(can[:-1])}. Pass through him: {bare(can[-1])}.",
                f"can still hit him: {', '.join(can[:-2])}. Pass through him: {', '.join(bare(x) for x in can[-2:])}.",
                f"can still hit him: {', '.join([*can[:2], *can[3:]])}. Pass through him: {bare(can[2])}.",
                f"can still hit him: {', '.join([*can[:4], *can[6:]])}. Pass through him: {', '.join(bare(x) for x in can[4:6])}.",
            ]
        facts.append(engine_fact("juggle_moves", fighter, "juggle", [
            f"Which of {fighter}'s moves can still hit an enemy falling after a hit, "
            "while the enemy still has a body box?",
            f"{fighter} faces a falling enemy whose body box is still up. "
            "Which of his moves pass the fall gate, and which pass through?",
            f"Which of {fighter}'s hits can touch a falling body, and which pass through it?",
        ], answer, juggle_wrong, ["training/clashes/engine-proofs.md falling-body gate (fall over 40, kinds 10/11 skip)",
             f"build/{fighter.lower()}.json fall values"]))

    # Thrown weapons are not any fighter's move, so the per-fighter summary
    # cannot carry them: one rules fact from the weapon data (state 1002 is
    # the flying weapon; kind-0 hits; fall gate over 40).
    facts.append(engine_fact("juggle_moves", "rules", "thrown_weapon", [
        "A thrown plain arrow, ninja star or ice sword reaches an enemy falling after a hit, "
        "while the enemy still has a body box. Which of them can touch him?",
        "Which thrown weapons pass the fall gate on a falling body with its box still up?",
        "A falling enemy with its body box up meets a flying arrow, star and ice sword. What touches him?",
    ], "the thrown ice sword (fall 70) and the plain arrow (fall 60) can touch him; "
         "the ninja star (fall 20) passes through him.", [
        "none of the three thrown weapons can touch him: the ice sword (fall 30), plain arrow (fall 20) and ninja star (fall 20) miss.",
        "all three thrown weapons can touch him: the ice sword (fall 70), plain arrow (fall 60) and ninja star (fall 50) all hit.",
        "only the thrown ice sword (fall 70) can touch him; both the plain arrow (fall 30) and the ninja star (fall 20) miss him.",
        "only the ninja star (fall 60) can touch him; both the thrown ice sword (fall 40) and the plain arrow (fall 20) miss him.",
        "the plain arrow (fall 60) and the ninja star (fall 50) can touch him; the thrown ice sword (fall 30) passes through him.",
    ], ["build/henry_arrow1.json state 1002 kind-0 fall 60",
         "build/rudolf_weapon.json state 1002 kind-0 fall 20",
         "build/weapon7.json state 1002 kind-0 fall 70",
         "training/clashes/engine-proofs.md falling-body gate"]))

    facts.append(engine_fact("invisible_body", "Rudolf", "invisibility", [
        "While Rudolf's invisible_ticks is set, which of your hits can touch him?",
        "Rudolf is invisible with invisible_ticks counting down. What can hit him before it reaches 0?",
        "Your strike reaches the invisible Rudolf. Does it land?",
    ], "none of them: while his blink counter is nonzero the engine skips every hit except itr "
         "kinds 8 and 14, so your attacks deal nothing. He can still hit you, and the menu stays.", [
        "all of your hits still land on him in full: invisibility only hides Rudolf from view while his blink counter ticks down, so attacks still damage him and he can still hit back.",
        "only fire and ice hits touch him while his blink counter is nonzero: plain strikes and normal balls pass through, but fire or ice breaks his invisibility early and damages him.",
        "none of your hits touch him while his blink counter is nonzero, and Rudolf cannot hit you back either because all attack boxes are disabled until his invisibility wears off.",
        "only melee strikes and neck grabs touch him while his blink counter is nonzero: ranged balls and thrown weapons pass through, and landing a punch ends his invisibility early.",
        "only piercing balls and ball-breakers touch him while his blink counter is nonzero: ordinary hits skip him, but strong projectiles deal full damage and clear his blink counter.",
    ], ["px.js @894517 0!=e.Je[s].es&&8!=S.kind&&14!=S.kind",
         "px.js @931568 a.Je[J].es=1100-a.Je[J].Ts",
         "src/state/arena.mjs enemyHitWindow",
         "training/clashes/engine-proofs.md Rudolf's invisibility"]))

    # A loop's hits against a lying enemy (L15a, the owner 12-17 "agreed"). One
    # stateless rule for every looping special, grounded on the real moments by
    # b_loop: the hit test needs the victim's body box, and the lying frame has
    # none, so no hit lands however far the loop runs (px.js XNl6 @893296
    # requires the victim frame's Xn; davis-r.txt frame 230 has no bdy).
    facts.append(engine_fact("loop_hit_lying", "rules", "lying_body", [
        "Your looping special keeps running while the enemy lies knocked down. Can any of its hits land on him now?",
        "An enemy is lying flat after a knockdown. Does a looping special's hit reach him?",
        "While the enemy lies on the ground, can a running loop's next hit touch him?",
    ], "no: a lying fighter's frame (229/230, state 14) has no body box, and every hit test needs the victim's body "
       "box to overlap the attacker's attack box, so a loop cannot touch a lying enemy until he is hittable again.", [
        "yes: a loop's hit still lands on a lying enemy in full, because the loop's own attack box reaches the ground.",
        "yes, but only the loop's first hit lands before the enemy is on the ground.",
        "no: a loop can never touch any enemy that has been knocked down at all, not even as he gets up.",
        "yes, but only while the enemy is still falling and not yet flat on the ground.",
        "no: the loop is stopped by the game the moment the enemy is knocked down.",
    ], ["px.js XNl6 @893296 (a victim frame with Xn==0 has no body box to meet)",
         "px.js ZLbB @893696 (same gate, inside the hit test)",
         "framechain.py davis 230 (lying, state 14, body no; all 10 fighters the same)",
         "training/touchup/findings.md F28"]))
    return facts


def generate_own_state_and_reach_facts(fighters: dict) -> list[dict]:
    """Own lasting moves, engine-verified edge rules, and melee reach (owner 12-12).
    Every number is verified directly against px.js and build/*.json."""
    facts: list[dict] = []

    # 1. John's heal (heal_self, darkHp ceiling, passive regen ceiling)
    facts.append(engine_fact("john_heal", "John", "heal_rate_ceiling", [
        "How does John's heal_self restore HP over time, and what ceiling stops it?",
        "John casts heal_self: how much HP does it restore, over how many ticks, and where does the healing stop?",
        "Describe the heal rate, duration, and HP ceiling of John's heal_self.",
    ], "it heals over 100 ticks (8 HP every 8 ticks, up to 104 HP), stopping at the HP ceiling (darkHp), "
         "which every hit lowers by a third of its damage", [
        "it restores 100 HP instantly over 0 ticks on cast and always heals all the way back to 500 max HP, ignoring the HP ceiling (darkHp) even after hits",
        "it heals over 100 ticks (8 HP every 8 ticks, up to 104 HP), always climbing to 500 max HP because heal_self also raises the HP ceiling (darkHp) too",
        "it heals over 100 ticks (1 HP every 12 ticks, up to 8 HP), stopping at the HP ceiling (darkHp) and cancelling early as soon as John is hit",
        "it heals over 150 ticks (10 HP every 10 ticks, up to 150 HP), stopping at the HP ceiling (darkHp), which every hit lowers by half its damage",
        "it heals over 60 ticks (12 HP every 6 ticks, up to 120 HP), stopping at the HP ceiling (darkHp), which drops by the full damage of each hit",
    ], ["px.js @940349 S3=1100", "px.js @939856 S3%8==0 +8 capped at $e",
        "px.js @903912 $e-=Math.floor(dmg/3)", "build/john.json heal_self state 1700"]))

    facts.append(engine_fact("john_heal", "John", "heal_at_ceiling", [
        "John's HP is already at his HP ceiling (darkHp), even if that ceiling is below 500. What happens if he casts heal_self?",
        "What does John's heal_self do when his current HP has already reached his darkHp ceiling?",
        "If John casts heal_self at his HP ceiling (darkHp), how much HP does it restore and what does it cost?",
    ], "it restores nothing and still costs 350 MP: healing stops immediately once HP is at the darkHp ceiling", [
        "it raises the darkHp ceiling by 104 HP and heals up to the new ceiling while costing the usual 350 MP on cast",
        "the cast is refused when John's HP is at the darkHp ceiling, so it restores nothing and refunds all 350 MP",
        "it restores 8 HP every 8 ticks past the darkHp ceiling until John reaches 500 HP for 350 MP",
        "it restores nothing at the darkHp ceiling, but refunds half the cost so John pays only 175 MP",
        "it resets John's darkHp ceiling all the way back to 500 HP for 350 MP before starting a heal",
    ], ["px.js @939856 a.Je[J].qe<a.Je[J].$e?...:a.Je[J].S3=0", "build/john.json heal_self mp 350"]))

    facts.append(engine_fact("john_heal", "rules", "passive_regen_ceiling", [
        "How fast does passive HP regeneration refill, and what ceiling stops it?",
        "Does passive HP regeneration restore HP past the darkHp ceiling lowered by hits?",
        "What stops passive HP regeneration, and how does taking a hit move that ceiling?",
    ], "passive regen restores 1 HP every 12 ticks and stops at the HP ceiling (darkHp), "
         "which each hit lowers by a third of its damage", [
        "passive regen restores 1 HP every 12 ticks and stops only at 500 full HP, passing right through the HP ceiling (darkHp) lowered by hits",
        "passive regen restores 8 HP every 8 ticks and stops at the HP ceiling (darkHp), which each hit lowers by a third of its damage",
        "passive regen restores 1 HP every 12 ticks only while blocking and stops only at 500 max HP, ignoring the HP ceiling (darkHp) lowered by hits",
        "passive regen restores 1 HP every 6 ticks and stops at the HP ceiling (darkHp), which each hit lowers by half of its damage",
        "passive regen restores 2 HP every 12 ticks and stops at the HP ceiling (darkHp), which drops by each hit's full damage",
    ], ["px.js @930787 0<qe&&qe<$e&&0==Fl&&qe++", "px.js @903912 $e-=Math.floor(dmg/3)"]))

    # 2. Rudolf's own invisibility (matching how the enemy version is taught)
    facts.append(engine_fact("own_invisibility", "Rudolf", "own_hits_pass", [
        "When you play Rudolf and your own invisible_ticks is counting down, how long does invisibility last and which enemy hits can touch you?",
        "As Rudolf while your own invisibility is active, what happens when enemy strikes, balls or throws reach you?",
        "Your own Rudolf is invisible (invisible_ticks set). How many ticks does it last, and what can hit you?",
    ], "it lasts 180 ticks, and every hit except itr kinds 8 and 14 (solid wall or ice column) "
         "passes through you, so enemy strikes, balls and throws deal nothing", [
        "it lasts 180 ticks, but it only hides you visually from the enemy, so enemy strikes, balls and throws still connect on your body and deal full damage as normal",
        "it lasts 180 ticks, and only enemy balls and throws pass through you while enemy melee strikes and neck grabs still hit and damage you in full",
        "it lasts 90 ticks, and every hit passes through you until the first enemy strike, ball or throw overlaps your body, so enemy strikes, balls and throws cancel it early",
        "it lasts 180 ticks, and normal enemy strikes, balls and throws pass through you, while fire, ice, piercing balls and ball-breakers still hit you and deal full damage",
        "it lasts 120 ticks, and all enemy strikes, balls and throws pass through you, including solid walls and ice columns, while also preventing all of your own attacks from landing",
    ], ["px.js @931568 a.Je[J].es=1100-a.Je[J].Ts (-180)", "px.js @859621 es<0&&es++",
        "px.js @894532 0!=e.Je[s].es&&8!=S.kind&&14!=S.kind"]))

    facts.append(engine_fact("own_invisibility", "Rudolf", "own_mp_attack_clones", [
        "While you are invisible as Rudolf, does attacking end it, does your MP refill, and what happens to your clones?",
        "As invisible Rudolf, what happens to invisibility when you attack, to your MP refill, and to live shadow clones?",
        "State how Rudolf's own invisibility affects attacking, MP regeneration, and his shadow clones.",
    ], "attacking does not end invisibility, your MP does not refill while invisible, "
         "and your live clones turn invisible with you for the same 180 ticks", [
        "attacking ends invisibility right away, your MP keeps its normal refill while invisible, and your live clones stay visible the entire duration",
        "attacking does not end invisibility, your MP gets double-speed refill while invisible, and your live clones vanish immediately when you cast it",
        "attacking does not end invisibility, your MP still gets its normal refill while invisible, and your live clones stay visible while you fade out",
        "attacking ends invisibility right away, your MP does not refill while invisible, and your live clones turn invisible with you for the same 180 ticks",
        "attacking does not end invisibility, your MP loses its refill and drains 3 per tick while invisible, and your live clones turn invisible for 90 ticks",
    ], ["px.js @931381 0<=a.Je[J].es (MP regen paused)", "px.js @931528 parent==J clones get es=-180",
        "px.js no es reset on attacks"]))

    # 3. Louis's own armour (matching how the enemy version is taught)
    facts.append(engine_fact("own_louis_armour", "Louis", "own_armour_effect", [
        "When you play Louis and your own armour is on, what happens when an ordinary enemy hit lands on you?",
        "As Louis with your own armour on, how much damage does a plain enemy hit deal, does it stagger you, and what happens to your guard meter?",
        "Your own Louis shows armour 'on' and takes an ordinary hit. What does it do to your HP, stance, and guard meter?",
    ], "it deals a tenth of its damage (rounded down) without staggering you, and adds the hit's guard cost to "
         "your guard meter, turning your armour off until the guard meter drains back to 1 or less", [
        "it deals half of its damage (rounded down) without staggering you, and leaves your guard meter unchanged at 0 so your armour stays active through every follow-up hit that lands on you",
        "it deals 0 damage without staggering you, and adds nothing to your guard meter so your armour stays active against ordinary hits until you throw it off or transform",
        "it deals a tenth of its damage (rounded down) while still staggering you into a hurt pose, and clears your guard meter to 0 so your armour turns right back on",
        "it deals a tenth of its damage (rounded down) without staggering you, and adds the hit's guard cost to your guard meter, keeping your armour active until your guard meter breaks past 30 on a heavy hit",
        "it deals a quarter of its damage (rounded down) without staggering you, and sets your guard meter straight to 45 right away, turning your armour off until the guard meter drains all the way down to 0",
    ], ["px.js @902897 id==6 && h3<=1 && (Ts<20||state in 4,5,7)",
        "px.js @910580 c=Math.floor(g/10)", "px.js @911037 h3+=d.Uo"]))

    facts.append(engine_fact("own_louis_armour", "Louis", "own_armour_bypass_off", [
        "When you play Louis, which enemy hits bypass your armour in full, and when is your own armour off?",
        "As Louis, which hits ignore your own armour, and what turns your armour off?",
        "Your own Louis armour fails to protect you against which hits and in which situations?",
    ], "fire, ice and piercing hits (John's energy disk and Henry's super arrow) bypass your armour in full; "
         "your armour is off while you attack, while your guard meter is above 1, and permanently after transforming into LouisEX", [
        "only ball-breaker wind hits bypass your armour in full while fire, ice and piercing hits are reduced; your armour stays on while you attack and turns off only after transforming into LouisEX",
        "all melee punches and kick hits bypass your armour in full while every projectile is reduced to a tenth; your armour is off while you walk or jump and stays active after transforming into LouisEX",
        "fire, ice and ball-breaker hits bypass your armour in full while piercing hits (John's energy disk and Henry's super arrow) are reduced to a tenth; your armour stays active while you attack and at any guard meter level until you lose",
        "only fire and ice hits bypass your armour in full while piercing hits are reduced to a tenth; your armour is off while you walk, run or jump, and stays on after transforming into LouisEX",
        "no enemy hits ever bypass your armour while it is active; your armour turns off only when your HP drops below 150 or your guard meter exceeds 15, and then returns permanently at full strength right after transforming into LouisEX",
    ], ["px.js @902897 effect 2/3/20..39, id 214/208 bypass", "px.js @902897 h3>1 or attacking turns armour off",
        "px.js @929560 transform swaps id 6 -> 50"]))

    # 4. Our own force field: ~167 ticks + our own energy balls fired through our own field
    field_ticks = next(
        (m.get("shieldActiveTicks") for m in fighters["John"]["specials"] if m.get("shield")),
        167,
    )
    facts.append(engine_fact("own_force_field", "John", "own_field_duration", [
        "How long does your own force field from John's energy_shield stay active, and what spends it early?",
        "As John, once your force field forms, about how many ticks does it last if untouched and can it hurt John?",
        "What is the active duration of John's own force field, and what happens when John or an enemy walks into it?",
    ], f"it lasts about {field_ticks} ticks (500 HP draining 3 per tick), cannot hurt John, "
         "and is spent immediately if an enemy fighter walks into it", [
        "it lasts about 60 ticks (300 HP draining 5 per tick), can hurt any fighter who walks into it including John or the enemy, and stays up",
        "it lasts unlimited ticks with no per-tick drain, cannot hurt John, and breaks only after three enemy balls hit it even if an enemy walks in",
        f"it lasts about {field_ticks} ticks (500 HP draining 3 per tick), cannot hurt John, and stays active even if an enemy fighter walks into it",
        f"it lasts about {field_ticks} ticks (500 HP draining 3 per tick), can hurt John if he walks into it, and ignores an enemy who walks through",
        "it lasts about 100 ticks (500 HP draining 5 per tick), cannot hurt John, and lets an enemy fighter who walks into it pass right through",
    ], ["build/john_ball.json forcefield transitions.a=3", "px.js @859438 ceil(500/3)=167",
        "px.js @894580 kind 9 skips same-team type 0", "px.js @902361 enemy type 0 sets field qe=0"]))

    facts.append(engine_fact("own_force_field", "John", "own_ball_through_own_field", [
        "As John, what happens if you fire your own energy_blast or energy_disk through your own standing force field?",
        "Your own force field stands in front of you as John and you fire John's energy_blast or energy_disk through it. What happens?",
        "Does John's own force field let John's own energy balls fly through forward, or does it send them back?",
    ], "the field catches your own energy balls too: John's energy_blast is sent flying back behind you "
         "(same team, so harmless to you, wasted), and John's energy_disk is knocked backwards before chasing again", [
        "the field skips your own energy balls completely instead of sending them back: both John's energy_blast and John's energy_disk pass straight forward through your own standing force field without slowing down",
        "the field destroys your own energy balls on contact instead of sending them back: both John's energy_blast and John's energy_disk vanish immediately and spend the standing force field early at the same time",
        "the field upgrades your own energy balls instead of sending them back: John's energy_blast becomes a piercing shot and John's energy_disk becomes a ball-breaker while flying forward toward the enemy",
        "the field reflects only John's energy_blast back behind you (where it damages John on contact), while other energy balls like John's piercing energy_disk pass straight forward through your own field",
        "the field catches your own energy balls too: John's energy_blast is sent back behind you and hits John for full damage, while John's energy_disk vanishes on contact with the field",
    ], ["px.js @894580 ZLbB only skips same-team kind 9 for type 0 fighters, not type 3 balls",
        "px.js @914797 kind 9 sets Ts=30 on type 3 non-3005 balls",
        "build/john_ball.json rebounding spawns facing 1", "build/john_biscuit.json rebounding dvx=-14"]))

    # 5. Summoning the ice sword with one already in hand + ice sword wear
    sword = next(m["weapon"] for m in fighters["Freeze"]["specials"] if m.get("weapon"))
    w_hp, w_drop = sword["weaponHp"], sword["dropHurt"]
    facts.append(engine_fact("summon_sword_holding", "Freeze", "resummon", [
        "Freeze is already holding an ice sword and casts summon_sword again. What does the game do to the old sword, the new sword, and Freeze's MP?",
        "What happens when Freeze uses summon_sword while already holding an ice sword?",
        "If Freeze casts summon_sword with an ice sword already in hand, does it refuse to cast, delete the old sword, or drop it?",
    ], f"it still costs 150 MP, drops the old ice sword to the floor (taking {w_drop} durability wear on impact and "
         f"leaving it on the ground for either fighter to pick up unless it shatters), and spawns a fresh {w_hp}-HP ice sword in hand", [
        "the move refuses to start whenever Freeze is already holding an ice sword in hand, so Freeze keeps the old sword with its remaining durability, spawns no fresh sword, and keeps all 150 MP without dropping anything onto the floor",
        f"it deletes the old ice sword cleanly from the stage and restores Freeze's held sword in hand back to a fresh {w_hp} HP for 0 MP, leaving no dropped sword on the ground for either fighter to pick up or break",
        f"it still costs 150 MP, stacks a second {w_hp}-HP ice sword onto the old sword in hand for double swing damage and combined durability, and drops nothing onto the ground for either fighter",
        f"it still costs 150 MP, throws the old ice sword straight forward as a live weapon with no {w_drop}-HP ground impact wear when it lands, and spawns a fresh {w_hp}-HP ice sword in Freeze's hand immediately during the cast animation",
        f"it still costs 150 MP, shatters the old ice sword in hand on the spot regardless of its remaining durability so nothing hits the floor, and spawns a fresh {w_hp}-HP ice sword in hand",
    ], ["px.js @880900 special combos only block dh==2 heavy weapons, not dh==1",
        "build/freeze.json Sword mp=150 wpoint kind=3 drop, opoint kind=2 oid=213",
        "px.js @900739 3==i.kind drops held weapon", "px.js @865018 ground hit v3-=35",
        "px.js @933815 2==y.kind spawns fresh weapon7 v3=200"]))

    facts.append(engine_fact("ice_sword_wear", "Freeze", "wear", [
        "How much durability (weapon HP) does Freeze's summoned ice sword start with, what lowers it, and when does it shatter?",
        "What lowers the durability of Freeze's ice sword (weapon7), and does swinging it in hand wear it down?",
        "Give the starting durability of Freeze's ice sword and what reduces it until it breaks.",
    ], f"it starts at {w_hp} HP; held swings deal no wear, hitting the ground lowers durability by {w_drop}, "
         "and an unheld hit lowers it by the hit's damage (a 100-guard-cost hit shatters it at once); it breaks below 0", [
        f"it starts at {w_hp} HP; every melee swing while held lowers durability by {w_drop} wear, hitting the ground deals no wear at all, and it breaks as soon as its durability reaches 0 after enough held swings",
        "it starts at 100 HP; each held swing lowers durability by 20 wear, hitting the ground once breaks it immediately on the first impact, and enemy hits while it lies dropped or thrown on the ground pass through untouched",
        "it starts at 500 HP and drains 3 wear per tick while held like a force field; hitting the ground lowers durability by 50, unheld hits do nothing to it while on the floor, and it breaks once durability reaches 0 HP",
        f"it starts at {w_hp} HP; held swings and hitting the ground both deal no wear, only an enemy melee hit while it is held in hand lowers durability by that hit's damage, and it breaks the instant durability hits 0",
        f"it starts at {w_hp} HP; hitting the ground lowers durability by {w_drop} wear, held swings lower durability by 15 each, unheld hits cannot damage it on the floor, and it breaks whenever durability drops below 50 HP",
    ], ["build/weapon7.json weapon_hp=200 weapon_drop_hurt=35", "px.js @858035 v3=hr",
        "px.js @865018 type 1 ground impact v3-=ar", "px.js @904199, @911037 unheld hit v3-=injury",
        "px.js @934372 v3<0 shatters"]))

    # 6. Rudolf's clones, lifted enemy ongoing effects (lift_no_flip already exists), frozen thaw blink (frozen_locked already exists)
    facts.append(engine_fact("rudolf_clones", "Rudolf", "clones_details", [
        "How much HP and MP do Rudolf's shadow clones have, and what state changes do they copy from Rudolf?",
        "Describe the HP, MP cap, and shared effects of Rudolf's shadow clones.",
        "When Rudolf turns invisible or transforms while his shadow clones are alive, what happens to the clones, and what are their HP and MP limits?",
    ], "each of the 2 clones has 10 max HP, starts at 5 MP (regenerating up to a 150 MP cap), inherits Rudolf's "
         "invisibility on spawn, and turns invisible or transforms alongside Rudolf whenever he does", [
        "each of the 2 clones has 500 max HP and 500 max MP matching Rudolf, spawns visible even if Rudolf is invisible, and stays visible in Rudolf's form when he turns invisible or transforms",
        "each of the 2 clones has 10 max HP and 0 MP with no MP regeneration at all, turns invisible alongside Rudolf, and disappears immediately on the spot as soon as Rudolf transforms",
        "Rudolf spawns 1 clone with 100 max HP that copies his current HP and MP on spawn, keeps fighting independently of other clones, and never turns invisible or transforms when Rudolf turns invisible",
        "each of the 2 clones has 50 max HP, starts at 150 MP (regenerating up to a 500 MP cap), inherits Rudolf's invisibility on spawn, and turns invisible or transforms only if it catches an enemy itself",
        "each of the 2 clones has 10 max HP, starts at 50 MP (regenerating up to a 300 MP cap), spawns visible regardless of Rudolf's state, and turns invisible only when Rudolf transforms",
    ], ["build/rudolf.json +man oid=5 facing=20 (2 clones)", "px.js @933815 qe=Ke=$e=10, je=5",
        "px.js @931381 parent!=-1 MP regen cap 150", "px.js @933200 es=parent.es",
        "px.js @931528 invisibility copied", "px.js @922469, @926049, @927866 transform copied"]))

    facts.append(engine_fact("lifted_enemy", "Henry", "lifted_effects", [
        "Besides blocking an upright flip, what ongoing damage and weapon effects apply to an enemy lifted by Henry's sonata_of_the_death?",
        "An enemy is lifted by Henry's sonata_of_the_death. What happens to its HP in the air, on landing, and to any held weapon?",
        "What does Henry's flute lift status do to a lifted enemy until it hits the floor?",
    ], "it cannot flip upright until landing, drops any held weapon, takes 9 HP damage every 12 ticks while airborne, "
         "and takes 20 HP landing damage when it hits the floor", [
        "it takes 0 HP damage airborne, keeps any held weapon, can flip upright once Henry stops playing, and takes 20 HP landing damage on the floor",
        "it cannot flip upright until landing, keeps any held weapon in hand, takes 0 HP damage while airborne, and takes 30 HP landing damage like a neck throw when it hits the floor",
        "it cannot flip upright until landing, drops any held weapon, takes 20 HP damage every 12 ticks while airborne, and takes 0 HP landing damage when it hits the floor",
        "it can flip upright at the top of the lift, drops any held weapon, takes 9 HP damage every 12 ticks while airborne, and takes 30 HP landing damage when it hits the floor",
        "it cannot flip upright until landing, shatters any held weapon on lift, takes 15 HP damage every 8 ticks while airborne, and takes 10 HP landing damage when it hits the floor",
    ], ["px.js @915219 A3=-20 and disarm dh=0", "px.js @874206 flip requires 0<=A3",
        "px.js @930921 A3<0 && Fl==0 deals 9 dmg", "px.js @864394 landing takes |A3|=20 dmg"]))

    facts.append(engine_fact("frozen_thaw", "Freeze", "thaw_blink", [
        "When a frozen enemy finishes its 91-tick ice pose without being hit, what invulnerability window starts as it thaws?",
        "What happens right as a frozen enemy thaws out of its 91-tick ice pose untouched, compared with hitting it before thaw?",
        "After 91 ticks in ice without taking a hit, what state and invulnerability does the thawing fighter enter?",
    ], "thawing sets 20 ticks of thaw invulnerability (blink) as the fighter falls, so hits pass through during "
         "those 20 ticks; hitting it before it thaws lands in full and knocks it down", [
        "thawing leaves the fighter fully hittable with 0 ticks of thaw invulnerability as the fighter falls, so follow-up hits connect at once just like hitting it before it thaws",
        "thawing sets 180 ticks of thaw invulnerability (blink) like Rudolf's invisibility as the fighter falls, while hitting it before it thaws only deals half damage without knockdown",
        "thawing returns the fighter straight to standing neutral with full guard and 0 ticks of thaw invulnerability, while hitting it before it thaws resets the 91-tick ice pose instead",
        "thawing sets 15 ticks of thaw invulnerability (blink) only after the fighter stands up from lying down, while hitting it before it thaws deals 0 damage and merely breaks the ice pose",
        "thawing sets 40 ticks of thaw invulnerability (blink) as the fighter falls, during which it cannot take damage, and hitting it before it thaws staggers the fighter upright instead",
    ], ["build/davis.json ice state 13 wait 90 (91 ticks) -> thaw -> falling",
        "px.js @861772 202==this.Ts&&(this.es=20)", "px.js @894532 es!=0 skips hits except kind 8/14"]))

    # 7. Melee reach rules (stateless; grounded per-move rows are generated via generate_reach_ground_specs)
    facts.append(engine_fact("melee_reach", "rules", "beyond_contact_reach", [
        "A fighter makes a stationary melee strike. The enemy stays beyond all of its hit boxes. What happens?",
        "Can a stationary melee strike hit an enemy whose body stays outside its reach or depth?",
        "What happens when the enemy's body never overlaps a stationary strike's attack box?",
    ], "The strike plays from the fighter's position and misses that enemy.", [
        "The fighter walks forward automatically until the strike hits that enemy.",
        "The fighter's strike stretches its box forward to hit that enemy.",
        "The fighter's strike turns into a ranged shot toward that enemy.",
        "The fighter's strike pulls that enemy closer so the attack box connects.",
        "The fighter's strike deals half damage to that enemy without overlap.",
    ], ["px.js ZLbB @893696 (world hit boxes)", "src/lf2data/frames.mjs contactReach"]))

    facts.append(engine_fact("melee_reach", "rules", "contact_reach_check", [
        "What must overlap for a melee strike to hit somebody?",
        "How do the strike's attack box and the enemy's body determine whether a melee attack can hit?",
        "What part of the melee hit test uses the depth difference between fighters?",
    ], "The strike's attack box and the target's body box must overlap in horizontal position and height, "
       "and their depth difference must be less than the attack box's depth limit. The default limit is 16 pixels.", [
        "Only horizontal overlap between the strike's attack box and the target's body box matters; height and depth difference are ignored completely whenever both fighters are visible on screen together.",
        "The strike's attack box and the target's body box must overlap horizontally, while the enemy only needs to face you on screen; no height overlap or depth difference limit is checked by the hit test.",
        "The strike's attack box and the target's body box must overlap in horizontal position and height, and every melee strike checks depth difference against a fixed limit of 12 pixels with no per-box default or override.",
        "The strike's attack box and the target's body box must overlap in horizontal position only, and their depth difference must be under 32 pixels; height differences between fighters never cause a melee strike to miss.",
        "The strike's attack box and the target's body box must have a depth difference of 0 pixels while overlapping horizontally and vertically, with no default 16-pixel overlap tolerance for depth.",
    ], ["px.js ZLbB @893696 (strict box overlap and depth; zero zwidth defaults to 16)"]))

    return facts


def generate_reach_ground_specs(fighters: dict) -> list[dict]:
    """Specs for state-grounded reach rows ('is the enemy inside this move's reach?').
    Grounded only (no stateless reach-number memorization rows; reach_range stays dropped)."""
    want_specials = {
        "Woody": {"flip_kick"},
        "Davis": {"dragon_punch"},
        "Louis": {"shadowless_kick"},
        "Dennis": {"many_foot"},
        "Deep": {"strike"},
        "Rudolf": {"leap_attack"},
    }
    specs: list[dict] = []
    for fighter in TAUGHT:
        melees = {m["name"]: m for m in fighters[fighter].get("meleeReaches", [])}
        picks = []
        if "punch" in melees:
            picks.append(melees["punch"])
        elif "super_punch" in melees:
            picks.append(melees["super_punch"])
        for sp in sorted(want_specials.get(fighter, ())):
            if sp in melees:
                picks.append(melees[sp])
        for m in picks:
            specs.append({
                "group": "game_rule",
                "dim": "game_rule",
                "F": fighter,
                "move": m["name"],
                "kind": "melee_reach_check",
                "qs": ["", ""],
                "ans": "",
                "pool": [],
                "evidence": [
                    f"build/{fighter.lower()}.json {m['name']} contactReach={m['contactReach']}",
                    "src/lf2data/frames.mjs contactReach",
                    "px.js ZLbB @893696 (strict move-specific depth)",
                ],
                "eng": {"contactReach": m["contactReach"], "travel": m["travel"],
                        "minDepth": m["minDepth"], "maxDepth": m["maxDepth"]},
            })
    return specs


def generate_loop_ground_specs(fighters: dict) -> list[dict]:
    """Specs for state-grounded loop rows ('can your burning run hit him now?').
    One per looping special (a special whose frames include the move's own MP
    loop), so the drills name the exact loop the state is inside, not a pasted
    name (the owner 12-11: a grounded question names the object it means)."""
    specs: list[dict] = []
    for fighter in TAUGHT:
        for m in fighters[fighter].get("specials", []):
            if not m.get("loopFrames"):
                continue
            specs.append({
                "group": "game_rule",
                "dim": "game_rule",
                "F": fighter,
                "move": m["name"],
                "kind": "loop_hit_lying",
                "qs": ["", ""],
                "ans": "no: a lying enemy has no body box for the loop's hits to meet, so none lands",
                "pool": list(fact_pool_loop()),
                "evidence": [
                    "px.js XNl6 @893296 (a victim frame with Xn==0 has no body box to meet)",
                    "framechain.py <fighter> 230 (lying, state 14, body no)",
                    "training/touchup/findings.md F28",
                ],
                "eng": {"loop": m["name"]},
            })
    return specs


def fact_pool_loop() -> tuple[str, ...]:
    return (
        "yes: a loop's hit still lands on a lying enemy in full, because the loop's own attack box reaches the ground.",
        "yes, but only the loop's first hit lands before the enemy is on the ground.",
        "no: a loop can never touch any enemy that has been knocked down at all, not even as he gets up.",
        "yes, but only while the enemy is still falling and not yet flat on the ground.",
        "no: the loop is stopped by the game the moment the enemy is knocked down.",
        "yes: the loop's later hits touch a lying enemy even though its first hit misses.",
    )


def _ordinal(n: int) -> str:
    return "st" if n == 1 else "nd" if n == 2 else "rd" if n == 3 else "th"



FOLLOW_KEYS = {
    "a": "Attack", "j": "Jump", "d": "Defend",
    "Fa": "Defend, Forward, Attack", "Fj": "Defend, Forward, Jump",
    "Da": "Defend, Down, Attack", "Dj": "Defend, Down, Jump",
    "Ua": "Defend, Up, Attack", "Uj": "Defend, Up, Jump",
    "ja": "Defend, Jump, Attack",
}


FOLLOW_UP_PHASES = {
    ("Henry", 84): "jump attack recovery",
    ("Woody", 78): "run attack recovery after the 25-damage strike",
    ("Woody", 88): "run attack recovery after the 35-damage strike",
    ("Deep", 267): "rising phase of leap attack",
    ("Deep", 276): "pre-jump phase of strike",
}
FOLLOW_UP_MOVE_NAMES = {
    "catching": "neck hold", "crouch": "landing crouch",
    "crouch2": "crouch after a flip", "rowing": "flip",
}


def generate_close_facts(fighters: dict) -> list[dict]:
    """"Close the distance" (L32, the owner 12-19: "I recommend adding it once
    the fact school work converges"): what the option does, per fighter. The two
    stops are the harness's own code path (src/executor/actions.mjs closeStopAt,
    read off the extractor's `close`): with the MP for this fighter's cheapest
    ranged move it stops at that move's shooting range; without that MP, just
    outside the enemy's punch reach. No stop number is stated: the printed stop
    is a harness setting the model reads from the option text (L19 draws it
    90-300 across training boards), so the row states the rule and the option
    text carries the distance. Facts only, no advice."""
    facts: list[dict] = []
    for fighter, data in fighters.items():
        close = data.get("close") or {}
        if not close.get("hasRanged"):
            continue
        facts.append(engine_fact("close_distance", fighter, "stop_at", [
            f"What decides where {fighter}'s \"close the distance\" walk stops?",
            f"{fighter} picks \"close the distance\". Where does the walk stop?",
            f"Describe the stop of {fighter}'s \"close the distance\" when it can pay for a shot and when it cannot.",
        ], "the stop follows the MP for this fighter's cheapest ranged move: with that MP it stops at that move's "
           "shooting range; without it, just outside the enemy's punch reach. The option text prints the stop distance.", [
            "it always stops at its cheapest ranged move's shooting range, whatever its MP.",
            "it always walks in to just outside the enemy's punch reach, whatever its MP.",
            "it stops right up against the enemy whatever its MP.",
            "its stop does not depend on MP: it stops where the nearest enemy's line ends.",
            "it stops at the enemy's punch reach with MP, and at its shooting range without it, reversing the two.",
        ], ["src/executor/actions.mjs closeStopAt (L1)",
            "src/state/bot.mjs standoffOf (the cheapest ranged move's shooting range)",
            "training/touchup/rulings.md Close the distance (L19 draws the printed stop, so no row states it)"]))
    return facts


def generate_landing_facts(fighters: dict) -> list[dict]:
    """The four landing facts (L7, the owner 12-17 "in"; numbers per fighter off
    the frame tables via landingOf). Engine rules: px.js @873946 (frame 215:
    Defend rolls 102, Jump dashes 213+As / 214-As), G4 (the block needs Defend
    fresh, so the crouch cannot block), the bodyless roll frames and the dash's
    own body boxes (framechain/bdy)."""
    facts: list[dict] = []
    # A: Defend on the landing crouch rolls and cannot block there.
    facts.append(engine_fact("landing_roll", "rules", "crouch", [
        "From the landing crouch after a jump or flip, what does Defend do, and can it block there?",
        "The fighter is in the landing crouch. Pressing Defend: does it raise a block or a roll?",
        "What does Defend start in the landing crouch, and can a block be raised in that crouch?",
    ], "Defend starts a roll; it does not raise a block, because the block needs Defend held and freshly "
       "pressed and starts only from a ground frame, not from the crouch.", [
        "Defend raises a normal front block in the landing crouch, taking only a tenth of the hit.",
        "Defend does nothing in the landing crouch; the fighter stands up after the crouch ends.",
        "Defend starts a fresh jump out of the landing crouch without any block.",
        "Defend raises a block only when Defend is already held from before the landing.",
        "Defend starts a dash along the lanes instead of a block.",
    ], ["px.js @873946 (215==this.Ts&&(0<this.Ks&&0<this.c3?this.Ts=102",
        "training/clashes/engine-proofs.md G4 (the block starts from a ground frame on a fresh Defend press)"]))
    for fighter, data in fighters.items():
        land = data.get("landing")
        if not land:
            continue
        roll, dash = land["rollBodyless"], land["dashAir"]
        dist, per_tick = land["dashDistance"], land["dashPerTick"]
        f0, f1 = land["rollBodylessFrames"]
        # B: a landing roll has no body for N ticks (nothing can hit it there).
        facts.append(engine_fact("landing_roll", fighter, "roll_body", [
            f"In {fighter}'s roll from the landing crouch, how many ticks are its frames bodyless?",
            f"{fighter} rolls out of the landing crouch. For how many ticks do its roll frames have no body box to hit?",
            f"How many bodyless ticks does {fighter}'s landing roll have before its recovery crouch?",
        ], f"{roll} bodyless ticks in the roll; nothing can hit a bodyless frame.", [
            f"{roll + 3} bodyless ticks in the roll.",
            f"{max(1, roll - 3)} bodyless ticks in the roll.",
            "0 ticks: every roll frame carries a body box and can be hit.",
            f"{roll * 2} bodyless ticks in the roll.",
            f"{roll} bodyless ticks in the roll, and its recovery crouch is bodyless too.",
        ], [f"build/{fighter.lower()}-r.txt roll frames {f0}-{f1} have no bdy, via framechain.py {fighter.lower()} 102",
            "a frame with no body box (Xn==0) cannot be hit, px.js XNl6 @893296"]))
        # C: the dash goes the way the direction is held and its frames have a body.
        facts.append(engine_fact("landing_dash", fighter, "dash_body", [
            f"In {fighter}'s dash from the landing crouch, which way does it go, and can it be hit mid-dash?",
            f"{fighter} dashes out of the landing crouch. Does the dash follow the direction key, and is there a body to hit during it?",
            f"What decides {fighter}'s landing dash direction, and can a hit land during the dash?",
        ], (f"the dash goes the way the direction is held (Left/Right picks the way on the crouch, and Left/Right "
            f"turns the dash), and its {dash} air ticks carry body boxes, so it can be hit mid-dash."),
            # Each wrong line is longer than that answer for any tick count the tables emit, so the
            # length shortcut does not land on the right line. The facts in the wrong lines are unchanged.
            _answer_not_longest(
            f"the dash goes the way the direction is held (Left/Right picks the way on the crouch, and Left/Right "
            f"turns the dash), and its {dash} air ticks carry body boxes, so it can be hit mid-dash.", [
            "the dash always goes forward, the way the fighter faces, regardless of the direction key, and the held direction is ignored for the whole dash while the facing chosen at the start stays the only way it travels.",
            "the dash goes the way the direction is held, but its frames have no body box, so nothing can hit it mid-dash, and those air frames stay bodyless from the first air frame through the last.",
            "the dash goes backward, opposite the direction key, and can be hit mid-dash, because holding Left or Right sends it the other way from the key while the air frames stay hittable the whole time.",
            "the dash stays in place, and only the first frame can be hit. It covers no ground and no lane, and every later air frame has nothing an attack can meet.",
            "Left or Right only steers the dash along the lanes. It cannot turn the dash to the other way, and the facing stays what it was when the dash began, for the whole run of air frames.",
        ]), ["px.js @873946 (0<this.ge&&(0<this.right||.001<this.Cs)&&0<this.l3&&(...this.Ts=213+this.As",
            "build/<fighter>-r.txt frames 213/216 bdy, via framechain.py <fighter> 213"]))
        # D: how far the dash carries per fighter.
        facts.append(engine_fact("landing_dash", fighter, "dash_distance", [
            f"How far does {fighter}'s dash from the landing crouch carry it?",
            f"{fighter} dashes out of the landing crouch: how far across the ground does the dash carry it?",
            f"What is the travel distance of {fighter}'s dash started from the landing crouch?",
        ], f"about {dist} across the ground over the dash's {dash} ticks ({per_tick}/tick).", [
            f"about {dist + 50} across the ground over the dash's {dash} ticks.",
            f"about {max(20, dist - 50)} across the ground over the dash's {dash} ticks.",
            "the dash carries the fighter no distance at all; it only changes the pose.",
            f"about {dist * 2} across the ground over the dash's {dash} ticks.",
            f"about {dist} along the lanes, with no movement across the ground.",
        ], [f"build/{fighter.lower()}.json header dash_distance", "build/<fighter>-r.txt frames 213/216, via framechain.py <fighter> 213"]))
    return facts


# The test questions ask "which of its hits can touch" a "falling body". The overlap
# scorer picks the option that shares the most of those words, so every option carries
# the same stem and the fact sits in words the question does not use ("of" used to be
# only on "all of its hits"). Wrong lines are kept longer than the right one.
_FALL_STEM = "Of its hits, the ones that can touch the falling body are: "
# Same idea for the burning-body question: "a hit", "burning", "fall gate" sit on every line.
_BURN_STEM = "A hit on a burning body meets this fall gate: "


def _fall_line(claim: str) -> str:
    return _FALL_STEM + claim


def _burn_line(claim: str) -> str:
    return _BURN_STEM + claim


def _answer_not_longest(answer: str, wrong: list[str]) -> list[str]:
    """Keep the right answer from being the longest option. The tail adds no new fact."""
    tail = ", with no separate fall total piled on"
    out = []
    for line in wrong:
        while len(line) <= len(answer):
            line += tail
        out.append(line)
    assert answer not in out and len(set(out)) == len(out), answer
    return out


def falling_body_answer(move: dict) -> tuple[str, list[str]]:
    present = _fall_line("every one, each with enough fall")
    absent = _fall_line("none, since none pass the fall gate")
    no_hit = _fall_line("none, since no fighter hitboxes pass the fall gate")
    pooled = _fall_line("none, unless their fall gets pooled first")
    half_dmg = _fall_line("every one, each at half damage per fall")
    zero_dmg = _fall_line("every one, each for 0 HP once past the fall gate")
    frozen_req = _fall_line("every one, but only while frozen")
    # Kind 10 boxes always skip the gate and lift whoever they meet; kind 11
    # boxes meet too but only lift a victim that is already lifted (px.js
    # 11==d.kind && victim A3<0, A3 = landingLoss), otherwise the hit lands
    # as an ordinary hit.
    if move["lifts"]:
        answer = _fall_line("kind-10 boxes skip the gate to lift; kind-11 lifts only one already lifted")
        return answer, _answer_not_longest(answer, [
            _fall_line("none at all, though hits exist"),
            _fall_line("none, since no fighter hitboxes exist"),
            _fall_line("none, unless fall over 40 gets pooled first"),
            _fall_line("kind-10 boxes need fall over 40; kind-11 boxes never touch falling"),
            _fall_line("only the final one has fall over 40; lift boxes miss"),
        ])
    falls = sorted(set(move["directFalls"]) | set(move["spawnedFalls"]))
    strong = [fall for fall in falls if fall > 40]
    if not falls:
        return no_hit, _answer_not_longest(no_hit, [present, absent, pooled, half_dmg, frozen_req])
    if not strong:
        return absent, _answer_not_longest(absent, [present, no_hit, pooled, half_dmg, frozen_req])
    if strong == falls:
        return present, _answer_not_longest(present, [absent, no_hit, pooled, half_dmg, zero_dmg])
    each = move["hitFalls"]
    if not move["spawnedFalls"] and sorted(set(each)) == falls and [i for i, fall in enumerate(each) if fall > 40] == [len(each) - 1]:
        answer = _fall_line(f"only the last one (fall order {', '.join(map(str, each))})")
    else:
        answer = _fall_line(f"only those at fall {' or '.join(map(str, strong))}")
    return answer, _answer_not_longest(answer, [present, absent, pooled, half_dmg, zero_dmg])


def generate_part2_facts(fighters: dict) -> list[dict]:
    facts: list[dict] = []

    def add(kind: str, fighter: str, move: str, qs: list[str], ans: str, wrong: list[str],
            eng: dict | None = None) -> None:
        assert len(set(wrong)) >= 2 and ans not in wrong, (kind, fighter, move)
        fact = {
            "group": "game_rule", "dim": "game_rule", "F": fighter, "move": move,
            "kind": kind, "qs": qs, "ans": ans, "pool": wrong,
        }
        if eng is not None:
            fact["eng"] = eng
        facts.append(fact)

    def rule(kind: str, move: str, qs: list[str], ans: str, wrong: list[str]) -> None:
        add(kind, "rules", move, qs, ans, wrong)

    ally_links = {"teleport_to_friend"}
    all_then_global = sorted({
        f"then_{link['name']}"
        for d in fighters.values()
        for link in d["followUps"]
        if link["name"] not in ally_links
    })
    extra_short_then = ["then_kick", "then_roll", "then_guard"]

    for fighter, data in fighters.items():
        destinations = list(dict.fromkeys(
            link["name"] for link in data["followUps"] if link["name"] not in ally_links
        ))
        other_entries = [m["name"] for m in [*data["specials"], *data["basics"]] if m["name"] not in ally_links]
        for link in data["followUps"]:
            if link["name"] in ally_links:
                continue
            key = FOLLOW_KEYS[link["key"]]
            source = link["source"]
            phase = FOLLOW_UP_PHASES.get(
                (fighter, link["frame"]), FOLLOW_UP_MOVE_NAMES.get(source, source.replace("_", " ")),
            )
            target = f"then_{link['name']}"
            move = f"{source}_{link['frame']}_{link['key']}_{link['to']}"
            raw_pool = list(dict.fromkeys([
                *(f"then_{name}" for name in destinations if name != link["name"]),
                *(f"then_{name}" for name in other_entries if name != link["name"]),
                *(x for x in all_then_global if x != target),
            ]))
            wrong = _length_band(target, raw_pool, extra_short_then)
            add("follow_up_link", fighter, move, [
                f"What follow-up does {fighter} start with {key} when the follow-up window for {phase} is open?",
                f"For {fighter}, which option is linked to {key} during the follow-up window for {phase}?",
                f"Which option key corresponds to pressing {key} during {fighter}'s follow-up window for {phase}?",
            ], target, wrong)

        if data["landingCrouch"]:
            landing = f"{fighter}'s landing crouch"
            add("landing_crouch", fighter, "roll", [
                f"What does Defend start in {landing} after a jump or flip?",
                f"{fighter} presses Defend in the crouch just after a jump or flip. What starts?",
                f"Which action is linked to Defend in {landing}?",
            ], "starts a roll", [
                "starts a dash",
                "holds a block",
                "throws a punch",
                "starts a jump",
                "does nothing",
            ])
            add("landing_crouch", fighter, "dash", [
                f"What does Jump with no direction start in {landing} while sideways speed remains?",
                f"{fighter} still has sideways speed in the crouch after a jump or flip. What does Jump alone start?",
                f"In {landing}, what happens if {fighter} presses Jump alone while still drifting sideways?",
            ], "starts a dash", [
                "starts a roll",
                "starts a jump",
                "holds a block",
                "throws a punch",
                "does nothing",
            ])
            add("landing_crouch", fighter, "steer_dash", [
                f"How does Up or Down affect {fighter}'s dash from the crouch after a jump or flip?",
                f"What does {fighter} change by holding Up or Down while doing a landing dash?",
                f"During {fighter}'s dash out of the landing crouch, what does Up or Down control?",
            ], "it steers the dash along the lanes", [
                "it reverses the dash along the lane",
                "it turns the dash into a ground roll",
                "it flips facing without changing lane",
                "it stops the dash into a crouch",
                "it cancels the dash into a jump",
            ])
            add("landing_crouch", fighter, "turn_dash", [
                f"What can Left or Right change during {fighter}'s dash out of the landing crouch?",
                f"After dashing out of a jump or flip landing, what can {fighter} do with Left or Right?",
                f"What does pressing Left or Right during {fighter}'s landing dash do to the fighter?",
            ], "it can turn the fighter to face the other way", [
                "it steers the dash across lanes without turning",
                "it puts the fighter straight into a front block",
                "it triggers a dash attack by itself on the spot",
                "it stops the dash immediately into a standing pose",
                "it turns the dash into a roll in that way",
            ])
            add("landing_crouch", fighter, "attack", [
                f"What does Attack on its own start in {landing}?",
                f"Does {fighter} start an attack by pressing Attack alone in the crouch after a jump or flip?",
                f"While {fighter} is still in {landing}, what does Attack by itself do?",
            ], "it starts nothing in that crouch", [
                "it starts a roll out of the crouch",
                "it starts a standing plain attack",
                "it starts a running dash attack",
                "it starts a jump attack in place",
                "it starts a front block in place",
            ])

        basics = {m["name"]: m for m in reversed(data["basics"])}
        for m in [*data["specials"], *basics.values()]:
            name = m["name"]
            move = f"{fighter}'s {name}"
            # Weak-only moves ask no falling-body drill at all: the owner
            # dropped the weak-hit lesson. Moves with no hitboxes keep their
            # row (it teaches the move cannot hit); moves with a qualifying
            # hit name it via falling_body_answer.
            falls = sorted(set(m["directFalls"] or []) | set(m["spawnedFalls"] or []))
            if falls and not m["lifts"] and not any(fall > 40 for fall in falls):
                continue
            answer, wrong = falling_body_answer(m)
            add("falling_body_hit", fighter, name, [
                f"Which hits of {move} can touch an enemy falling after a hit, while it still has a body box?",
                f"Which hits from {move} pass the fall gate on a falling body (state 12)?",
                f"An enemy is falling after a hit and its body box is still up. Which hits of {move} can touch it?",
            ], answer, wrong, {"firstFall": (m["hitFalls"] or [None])[0],
                                 "lifts": m["lifts"], "hasHits": bool(m["hits"]),
                                 "maxFall": max((m["directFalls"] or []) + (m["spawnedFalls"] or []),
                                                  default=None)})

            by_speed = defaultdict(list)
            for segment in m["lane"]:
                by_speed[segment["speed"]].append(segment)
            walk = data["walkingSpeedz"]
            for speed, segments in by_speed.items():
                phase = "its steering phase"
                if len(by_speed) > 1:
                    loop_start = m["loopStart"]
                    in_loop = loop_start is not None and all(segment["start"] >= loop_start for segment in segments)
                    origin = loop_start if in_loop else 0
                    spans = []
                    for segment in segments:
                        first = segment["start"] - origin + 1
                        last = first + segment["duration"] - 1
                        spans.append(str(first) if first == last else f"{first} through {last}")
                    timing = "of each pass through its steering loop" if in_loop else "from the start of the move"
                    phase = f"ticks {' and '.join(spans)} {timing}"
                add("lane_steer", fighter, f"{name}_{segments[0]['id']}", [
                    f"How fast can {move} steer along the lanes with Up or Down during {phase}?",
                    f"At what lane speed does Up or Down move {fighter} during {name} in {phase}?",
                    f"How does Up or Down lane speed during {phase} of {move} compare with walking?",
                ], f"{speed:g} per tick along the lanes, compared with {walk:g} walking", [
                    "0 per tick: Up and Down cannot move it across the lanes",
                    f"{walk + speed:g} per tick along the lanes, compared with {walk:g} walking",
                    f"{speed * 2:g} per tick along the lanes, compared with {walk:g} walking",
                    f"{walk:g} per tick along the lanes, the same speed as walking",
                    f"{round(speed / 2, 2):g} per tick along the lanes, compared with {walk:g} walking",
                ])

            result = m["strikeBall"]
            if result:
                strike_outcomes = {
                    "sent_back": "it reverses and flies back toward its thrower",
                    "stops": "it is destroyed on contact and vanishes",
                }
                strike_ans = strike_outcomes[result["theirs"]]
                facts.append(engine_fact("ball_reflect", fighter, name, [
                    f"What happens to Firen's normal ball when the fighter's own strike in {move} hits it?",
                    f"Firen's ball meets a strike from {move}. What does the ball do?",
                    f"How does a hit from the fighter's strike in {move} affect Firen's ball?",
                ], strike_ans, [
                    option for option in [
                        strike_outcomes["sent_back"],
                        strike_outcomes["stops"],
                        "it passes straight through the strike untouched",
                        "it splits into two smaller balls on contact",
                        "it drops out of the air and rolls on the floor",
                        "it turns into a piercing ball and carries on",
                    ] if option != strike_ans
                ], result["rules"]))
            elif name == "punch" and m["kind"] == "ranged":
                add("ball_reflect", fighter, name, [
                    f"Does {fighter}'s unarmed standing Attack send a normal ball back with a strike?",
                    f"Why does {fighter}'s plain Attack lack the normal-ball rebound of a punch?",
                    f"How does {fighter}'s standing Attack differ from a fist that can send a normal ball back?",
                ], "it fires a projectile instead of striking with a fist", [
                    "it is a close fist strike that sends a normal ball back",
                    "it swings a held ice sword that freezes a normal ball",
                    "it is a kick strike that sends a normal ball back",
                    "it destroys a normal ball on contact with a punch",
                    "it passes straight through a normal ball with a fist",
                ])

    rule("falling_body_hit", "burning_body", [
        "What fall gate applies to a hit touching a burning fighter's body (state 18)?",
        "Does an airborne burning fighter use the same fall-over-40 gate as a fighter falling from a knockdown?",
        "How much fall must a hit have to pass a fall gate on a burning body?",
    ], _burn_line("none at all"), _answer_not_longest(_burn_line("none at all"), [
        _burn_line("over 40"),
        _burn_line("over 60"),
        _burn_line("exactly 40"),
        _burn_line("one that blocks every strike"),
        _burn_line("only ice gets through"),
    ]))
    rule("fall_meter", "add", [
        "What does an ordinary landed hit add to the fall meter when its fall value is nonzero or unset?",
        "How does a landed hit's fall value determine what it adds to the meter, including when fall is zero?",
        "How much fall does a landed hit add when it has a nonzero fall value, and how much when it has none set?",
    ], "it adds the hit's fall value if nonzero, or 20 if fall is unset (0)", [
        "it adds the hit's exact fall value even when fall is unset (0)",
        "it adds the hit's raw HP damage instead of the hit's fall value",
        "it always adds a fixed 20 per landed hit regardless of fall value",
        "it adds the hit's fall value if nonzero, or 40 if fall is unset (0)",
        "it adds the hit's guard cost if nonzero, or 16 when fall is unset (0)",
    ])
    rule("fall_meter", "ladder", [
        "For an ordinary grounded hit, what are the stagger, dizzy and knock-down bands of the resulting fall meter?",
        "Which reaction goes with a resulting fall meter of 40 or less, 41–60, and over 60, after an ordinary grounded hit?",
        "After an ordinary hit on a grounded fighter, give the fall-meter bands for stagger, dizzy and knock-down.",
    ], "40 or less staggers; 41–60 dizzies; over 60 knocks down", [
        "40 or less dizzies; 41–60 staggers; over 60 knocks down",
        "40 or less staggers; 41–59 dizzies; 60 and up knocks down",
        "40 or less knocks down; 41–60 dizzies; over 60 staggers",
        "20 or less staggers; 21–50 dizzies; over 50 knocks down",
        "40 or less staggers; 41–70 dizzies; over 70 knocks down",
    ])
    rule("fall_meter", "fresh_fall_60", [
        "What does an ordinary fall-60 hit do to a fresh grounded target?",
        "If the fall meter starts at zero, what reaction does a grounded fighter have to an ordinary hit with fall 60?",
        "A fresh grounded fighter takes a normal unblocked hit with fall 60. What state follows?",
    ], "the fighter goes dizzy", [
        "the fighter is knocked down",
        "the fighter staggers",
        "the fighter freezes solid",
        "the fighter starts burning",
        "the fighter stays neutral",
    ])
    rule("fall_meter", "decay", [
        "How quickly does the fall meter drain between hits on ticks when it updates?",
        "What is the fall meter's decay per tick?",
        "How much fall leaves the meter on a tick of decay?",
    ], "1 per tick", ["2 per tick", "3 per tick", "5 per tick", "0 per tick", "10 a tick"])
    return facts



# Up to 6 options a question (the owner, 12-14, on F16 "Every question has at most 4 options": "6 is enough"). A
# hand-written fact with only 3 wrong answers still gets 4 until it is given more.
OPTIONS_PER_QUESTION = 6


def make_option_set(ans: str, pool: list[str], seed: int) -> list[str]:
    rng = random.Random(seed)
    others = list(dict.fromkeys(x for x in pool if x != ans))
    picked = rng.sample(others, min(OPTIONS_PER_QUESTION - 1, len(others))) if others else []
    opts = [ans] + picked
    rng.shuffle(opts)
    return opts


def materialize_fact_rows(facts: list[dict], *, test_only: bool = False) -> list[dict]:
    rows: list[dict] = []
    for idx, f in enumerate(facts):
        qs = f["qs"]
        assert len(qs) >= 2, f"Fact needs >= 2 wordings for train/test split: {f}"
        last_w = len(qs) - 1
        train_variants = KIND_TRAIN_VARIANTS.get(f["kind"], TRAIN_VARIANTS)

        seen_train: set[tuple[str, frozenset[str]]] = set()
        for w in range(0 if test_only else last_w):
            v_emitted = 0
            for attempt in range(train_variants * 4):
                if v_emitted >= train_variants:
                    break
                seed = stable_seed("train", f["group"], f["F"], f["move"], f["kind"], idx, w, attempt)
                opts = make_option_set(f["ans"], f["pool"], seed)
                key = (qs[w], frozenset(opts))
                if key in seen_train or len(opts) < 2:
                    continue
                seen_train.add(key)
                rows.append(
                    {
                        "id": f"{f['group']}/{f['F']}/{f['move']}/{f['kind']}/w{w}/v{v_emitted}",
                        "run": "facts",
                        "character": f["F"],
                        "move": f["move"],
                        "version": "fact",
                        "group": f["group"],
                        "kind": f["kind"],
                        "split": "train",
                        "state": "",
                        **({"evidence": f["evidence"]} if "evidence" in f else {}),
                        "questions": {
                            "fact": {
                                "instructions": qs[w],
                                "options": {o: None for o in opts},
                                "target": {f["ans"]: 1.0},
                                "blocked": [],
                            }
                        },
                    }
                )
                v_emitted += 1

        seen_test: set[tuple[str, frozenset[str]]] = set()
        v_emitted = 0
        for attempt in range(TEST_VARIANTS * 4):
            if v_emitted >= TEST_VARIANTS:
                break
            seed = stable_seed("test", f["group"], f["F"], f["move"], f["kind"], idx, last_w, attempt)
            opts = make_option_set(f["ans"], f["pool"], seed)
            key = (qs[last_w], frozenset(opts))
            if key in seen_test or len(opts) < 2:
                continue
            seen_test.add(key)
            rows.append(
                {
                    "id": f"{f['group']}/{f['F']}/{f['move']}/{f['kind']}/w{last_w}/v{v_emitted}",
                    "run": "facts",
                    "character": f["F"],
                    "move": f["move"],
                    "version": "fact",
                    "group": f["group"],
                    "kind": f["kind"],
                    "split": "test",
                    "state": "",
                    **({"evidence": f["evidence"]} if "evidence" in f else {}),
                    "questions": {
                        "fact": {
                            "instructions": qs[last_w],
                            "options": {o: None for o in opts},
                            "target": {f["ans"]: 1.0},
                            "blocked": [],
                        }
                    },
                }
            )
            v_emitted += 1

    return rows


def materialize_never_together(facts: list[dict], train_rows: list[dict]) -> list[dict]:
    pairs = [
        (("Dennis", "chasing_ball", "punch_vs_ball"), ("Louis", "phoenix_palm", "knocks_down")),
        (("Freeze", "ice_sword_215", "ball_reflect"), ("Davis", "many_punch", "blocked_hits")),
        (("John", "chaser", "field_vs_object"), ("rules", "recovery", "dizzy_duration")),
        (("Davis", "timing_1", "hold_components"), ("Henry", "dragon_palm", "knocks_down")),
        (("Louis", "transform", "louis_transform"), ("rules", "landing_loss", "throw_landing")),
        (("Freeze", "ice_ball_215", "ball_clash"), ("Woody", "turning_kick", "dizzy_impacts")),
        (("John", "arrow", "field_vs_object"), ("Louis", "shadowless_kick", "blocked_hits")),
        (("rules", "fresh_fall_60", "fall_meter"), ("Henry", "timing_0", "hold_components")),
    ]
    by_key = {(f["F"], f["move"], f["kind"]): f for f in facts}
    train_questions = defaultdict(set)
    for row in train_rows:
        key = row["character"], row["move"], row["kind"]
        train_questions[key].add(row["questions"]["fact"]["instructions"])
    combined = []
    for left, right in pairs:
        a, b = by_key[left], by_key[right]
        assert train_questions[left] and train_questions[right], (left, right)
        assert train_questions[left].isdisjoint(train_questions[right]), (left, right)
        a_wrongs = [option for option in dict.fromkeys(a["pool"]) if option != a["ans"]]
        b_wrongs = [option for option in dict.fromkeys(b["pool"]) if option != b["ans"]]
        a_w0, a_w1 = a_wrongs[0], a_wrongs[1]
        b_w0, b_w1 = b_wrongs[0], b_wrongs[1]

        def both(first: str, second: str) -> str:
            return f"A) {first} B) {second}"

        combined.append({
            "group": "never_together", "F": a["F"],
            "move": f"{a['move']}+{b['F']}_{b['move']}", "kind": "fact_pair",
            "qs": [both(a["qs"][0], b["qs"][0]), both(a["qs"][-1], b["qs"][-1])],
            "ans": both(a["ans"], b["ans"]),
            "pool": [
                both(a_w0, b["ans"]),
                both(a["ans"], b_w0),
                both(a_w0, b_w0),
                both(a_w1, b["ans"]),
                both(a["ans"], b_w1),
            ],
            "evidence": sorted(set(a.get("evidence", []) + b.get("evidence", []))),
        })
    return materialize_fact_rows(combined, test_only=True)


PRICE_POS_TRAIN = [
    "Which of these specials can you pay for with the MP you have now?",
    "With the MP you have now, which one of these specials can you afford?",
]
PRICE_POS_TEST = "Given your current MP in the state, which of these specials is affordable?"

PRICE_NEG_TRAIN = [
    "Which of these specials can you not pay for with the MP you have now?",
    "With the MP you have now, which one of these specials is too expensive?",
]
PRICE_NEG_TEST = "Given your current MP in the state, which of these specials can you not afford?"

RECALL_TRAIN = [
    "Which of these is one of the enemy's special moves?",
    "Which move-list line belongs to the enemy in this fight?",
]
RECALL_TEST = "Based on who the enemy is in the state, which of these specials is theirs?"


def make_take_split(game_split: dict[str, str], bucket_train: dict) -> callable:
    """Shared Fact School splitter: a game (run dir or synth id) teaches one
    split only, whichever bucket claims it first. Later buckets reuse that
    split. bucket_train counts each bucket's own train takes; the cap only
    gates unclaimed games, so a bucket's train count can shift where its
    samples reuse games claimed by another bucket."""

    def peek_split(game: str, bucket: tuple, cap: int) -> str:
        if game in game_split:
            return game_split[game]
        return "train" if bucket_train[bucket] < cap else "test"

    def take_split(game: str, bucket: tuple, cap: int) -> str:
        split = peek_split(game, bucket, cap)
        if game not in game_split:
            game_split[game] = split
        if split == "train":
            bucket_train[bucket] += 1
        return split

    take_split.peek = peek_split  # type: ignore[attr-defined]
    return take_split


def materialize_state_reading_rows(samples: dict, fighters: dict,
                                   game_split: dict, bucket_train: dict) -> tuple[list[dict], dict]:
    rows: list[dict] = []
    stats = {
        "price_logged": 0,
        "price_synth": 0,
        "recall_logged": 0,
        "recall_synth": 0,
        "price_skipped_margin": 0,
        "price_per_fighter": {},
        "recall_per_fighter": {},
    }

    line_owners: dict[str, set[str]] = defaultdict(set)
    for f in TAUGHT:
        for line in fighters[f]["specialLines"]:
            line_owners[line].add(f)
    unique_lines = {
        f: [line for line in fighters[f]["specialLines"] if len(line_owners[line]) == 1]
        for f in TAUGHT
    }

    take_split = make_take_split(game_split, bucket_train)

    for f in TAUGHT:
        f_samples = samples["price"][f]
        logged_n = sum(1 for s in f_samples if s["source"] == "logged")
        synth_n = len(f_samples) - logged_n
        stats["price_logged"] += logged_n
        stats["price_synth"] += synth_n
        stats["price_per_fighter"][f] = {"logged": logged_n, "synthesized": synth_n}

        skipped_margin = 0
        for i, s in enumerate(f_samples):
            split = take_split(s["run"], ("price", f), STATE_TRAIN_PER_FIGHTER)
            flip = (i % 2) == 1
            rng = random.Random(stable_seed("price", f, s["run"], s["tick"], i))
            mp = s["mp"]
            # Threshold margin (shared HP_MARGIN/MP_MARGIN rule: 25 MP from the
            # line, on both sides with no fallback). The answer must clear the
            # line by a full margin, and so must every distractor: an option
            # within 25 MP of the line is regen luck either way, affordable
            # or not. Allow 2-3 distractors so tight menus still ask.
            pay_ok = sorted(k for k in s["pay"] if s["costs"][k] <= mp - MP_MARGIN)
            cant_ok = sorted(k for k in s["cant"] if s["costs"][k] >= mp + MP_MARGIN)
            # Assigned side first (alternates affordable/unaffordable down the
            # samples); the other side if it has no margin-clearing answer.
            # Skip only when neither side can ask its threshold cleanly.
            asked = None
            for side in ([flip, not flip] if (i % 2) == 1 else [not flip, flip]):
                if side and cant_ok and len(pay_ok) >= 2:
                    ans = rng.choice(cant_ok)
                    distractors = rng.sample(pay_ok, min(OPTIONS_PER_QUESTION - 1, len(pay_ok)))
                    instr = PRICE_NEG_TEST if split == "test" else PRICE_NEG_TRAIN[(i // 2) % len(PRICE_NEG_TRAIN)]
                    asked = True
                    break
                if not side and pay_ok and len(cant_ok) >= 2:
                    ans = rng.choice(pay_ok)
                    distractors = rng.sample(cant_ok, min(OPTIONS_PER_QUESTION - 1, len(cant_ok)))
                    instr = PRICE_POS_TEST if split == "test" else PRICE_POS_TRAIN[(i // 2) % len(PRICE_POS_TRAIN)]
                    asked = True
                    break
            if not asked:
                skipped_margin += 1
                continue
            opts = [ans] + distractors
            rng.shuffle(opts)
            # No costs in the question (the owner, 12-14, F16: the printed costs made the dearest one the answer 85 of
            # 85 times without reading the state). The live menu keeps "MP cost N" in each option: that raw fact is
            # what the model compares with its own MP in play. Here it reads its MP from the state and must know
            # the prices.
            rows.append(
                {
                    "id": f"state_reading/price/{f}/{s['run']}_t{s['tick']}/i{i}",
                    "run": "facts",
                    "character": f,
                    "move": "-",
                    "version": "fact",
                    "group": "state_reading",
                    "kind": "price",
                    "split": split,
                    "state": s["state"],
                    "questions": {
                        "fact": {
                            "instructions": instr,
                            "options": {o: None for o in opts},
                            "target": {ans: 1.0},
                            "blocked": [],
                        }
                    },
                }
            )
        stats["price_skipped_margin"] += skipped_margin

    for f in TAUGHT:
        f_samples = samples["recall"][f]
        logged_n = sum(1 for s in f_samples if s["source"] == "logged")
        synth_n = len(f_samples) - logged_n
        stats["recall_logged"] += logged_n
        stats["recall_synth"] += synth_n
        stats["recall_per_fighter"][f] = {"logged": logged_n, "synthesized": synth_n}

        own_lines = unique_lines[f]
        other_lines = [l for other_f in TAUGHT if other_f != f for l in unique_lines[other_f]]

        for i, s in enumerate(f_samples):
            split = take_split(s["run"], ("recall", f), STATE_TRAIN_PER_FIGHTER)
            rng = random.Random(stable_seed("recall", f, s["run"], s["tick"], i))
            ans = own_lines[i % len(own_lines)]
            recall_pool = _length_band(ans, other_lines, EXTRA_FALSE_SPECIAL_LINES)
            distractors = rng.sample(recall_pool, min(OPTIONS_PER_QUESTION - 1, len(recall_pool)))
            opts = [ans] + distractors
            rng.shuffle(opts)
            instr = RECALL_TEST if split == "test" else RECALL_TRAIN[i % len(RECALL_TRAIN)]
            rows.append(
                {
                    "id": f"state_reading/recall/{f}/{s['run']}_t{s['tick']}/i{i}",
                    "run": "facts",
                    "character": f,
                    "move": "-",
                    "version": "fact",
                    "group": "state_reading",
                    "kind": "recall",
                    "split": split,
                    "state": s["state"],
                    "questions": {
                        "fact": {
                            "instructions": instr,
                            "options": {o: None for o in opts},
                            "target": {ans: 1.0},
                            "blocked": [],
                        }
                    },
                }
            )

    return rows, stats


GROUND_TRAIN_PER_FACT = 6
GROUND_TEST_PER_FACT = 2


def grounded_targets(fact: dict) -> tuple[list[str], str | None, str] | None:
    """Which sampled situation can ground a stateless fight fact, whose fighter
    must be on screen for it, and which question builder asks it.

    Returns (situations, me_filter, builder) where me_filter is None
    (anybody's game), "F" (the fact's own fighter must be ours) or a fighter
    name. A builder takes (fact, state) and returns
    (train_wordings, test_wording, answer, wrongs), or None when that state
    cannot carry an honest state-dependent question: it must name only
    fighters, moves and objects present in the state, ask about that state,
    and compute the answer from the state plus the engine rules in
    clashes/engine-proofs.md. Kinds whose answer cannot change
    with the state (catch, flips, grab, heal, off-screen, thrown
    weapons, whirlwind, throw landing, hold timing, hold best, juggle
    summaries, invisible body) stay stateless rows
    instead of pasted ones, as do the special-group move facts."""
    kind, F, move = fact["kind"], fact["F"], fact["move"]
    if kind == "falling_body_hit":
        if F == "rules":  # the burning-body rule: no fall gate on a burning body
            return (["burning"], None, "burn")
        if not (fact.get("eng") or {}).get("hasHits"):
            return None  # hitless moves keep their stateless row only
        return (["falling"], "F", "fall")
    if kind == "on_frozen":
        return None  # one static rule; stays stateless
    if kind == "thrown_weapon_vs_ball":
        return None  # arrows almost never show in danger; stays stateless
    if kind == "whirlwind_vs_ball":
        return None  # one static rule; stays stateless
    if kind == "fire_run_vs_ball":
        return (["firen_ball", "ball2"], None, "fire")
    if kind == "heal_full_hp":
        return None  # static at full HP; stays stateless
    if kind == "loop_hit_lying":
        # Inside one of our looping specials while the enemy lies knocked down:
        # real-moment drills (L15a, the owner 12-17 "agreed"). Only the per-move
        # specs carry eng.loop and ground rows; the stateless rule row stays
        # stateless.
        if not (fact.get("eng") or {}).get("loop"):
            return None
        return (["loop_running"], "F", "loop")
    if kind == "close_distance":
        # "Close the distance" on a real moment where it is offered (L32): the
        # fact's own fighter, the stop from the harness's own code path.
        return (["close_stop"], "F", "close")
    if kind == "invisible_body":
        # Enemy Rudolf invisible right now (L22): only where the game read
        # carries threats[].invisible_ticks (the counter logged negative, never a
        # rebuilt timer). No training game logs it yet, so this adds no rows and
        # the stateless rule rows stand alone.
        return (["rudolf_invisible"], None, "invisible")
    if kind == "turn_back":
        # Our Rudolf inside the fighter he caught (me.turned_from: "yes") against
        # plain Rudolf ("no"). Inside the caught fighter both sides carry the
        # same name; the grounded picker lets that game-real mirror through for
        # this builder only, and the data checks read the game from the row id
        # (the owner, 12-17: "yes" to the three games' turn-back question).
        return (["rudolf_transformed", "rudolf_none", "rudolf_stored"], None, "turnback")
    if kind == "run_out_at_edge":
        return (["run_edge", "run_mid"], None, "runedge")
    if kind == "off_screen_shot":
        return None  # one static rule; stays stateless
    if kind == "catch_transform":
        return None  # one static rule; stays stateless
    if kind == "rudolf_stored_form":
        return (["rudolf_stored", "rudolf_none"], "F", "rudolfform")
    if kind == "flip_body_window":
        return None  # one static rule; stays stateless
    if kind == "flip_recovery":
        return None  # one static rule; stays stateless
    if kind == "grab_dizzy":
        return None  # static rule; stays stateless
    if kind == "grab_dizzy_timing":
        return (["dizzy"], None, "grabtime")
    if kind == "hold_components":
        if move == "damage":
            return (["hold"], "F", "hold")
        return None  # timing and timer rows stay stateless
    if kind == "dizzy_impacts":
        return (["dizzy"], "F", "dizzydmg")
    if kind == "dizzy_duration":
        return (["dizzy"], None, "dizzyclock")
    if kind == "louis_transform":
        return (["louis"], None, "louishp")
    if kind == "louis_armour":
        if move == "armour":
            return (["louis"], None, "louisarm")
        return None  # bypass/off rows stay stateless
    if kind == "throw_landing":
        # Only a throw's landing charges the base loss, and the state never
        # says whether the fall followed a throw; stays stateless.
        return None
    if kind == "ball_class_clash":
        return (["ball2"], None, "pair")
    if kind == "field_vs_object":
        if (fact.get("eng") or {}).get("fieldKey") in ("normal", "breaker", "chaser", "deep", "arrow"):
            # Enemy John's field with our own ball reaching it, bound by the
            # ball's recorded object id (stateless facts name each object).
            # The disk stays stateless only: seeing it needs foe John, which
            # is a mirror matchup the data checks forbid.
            return (["fieldBall", "ball2"], None, "field")
        return None  # disk/weapon/column displays stay stateless
    if kind in ("ball_reflect", "ball_clash"):
        if move == "chasing_ball_melee":
            return (["dennis_ball", "ball2"], None, "chaser")
        if move == "held_weapon_swing":
            return (["ball2"], None, "held")
        if re.fullmatch(r"(ice_ball|freeze_punch|ice_sword)_\d+", move or ""):
            # Striker and target both bind by recorded object id in b_ice:
            # our Freeze (foe's ball in danger, our blast among own
            # projectiles), foe Freeze (our ball among own projectiles, his
            # blast in danger), or our fist/sword vs the foe's ball (B6 list;
            # 210 is B7, both stop).
            return (["freeze_ball", "ball2"], None, "ice")
        # The reflect boundaries (D6): our own punch/fist/sword against one of
        # the two normal balls it sends back unchanged, on a real moment where
        # the move's own fire ball or ice blast is in the air (the firen_ball /
        # freeze_ball situations carry the firer).
        if re.fullmatch(r"reflect_(freeze_punch|ice_sword)_(fireball|iceball)", move or ""):
            return (["firen_ball", "freeze_ball"], None, "reflect")
        if re.fullmatch(r"reflect_plain_(fireball|iceball)", move or ""):
            return (["ball2"], None, "reflect")
        # A fighter's own strike meeting a normal ball (generate_part2_facts):
        # our strike, so our fighter, with that ball on screen.
        if F in TAUGHT:
            return (["ball2"], "F", "strike")
        return None
    if kind == "melee_reach_check":
        return (["reach_close", "reach_in", "reach_out", "reach_far", "reach_off"], "F", "reach")
    return None


def _hp_pair(text: object) -> tuple[int | None, int | None]:
    m = re.fullmatch(r"(-?\d+) of (\d+)", str(text or "").strip())
    return (int(m.group(1)), int(m.group(2))) if m else (None, None)


# Shared HP/MP margin rule (AGENTS.md rule 2; mirrors training/pair-margins.mjs,
# which is the JS copy the pair builders call: HP_MARGIN 5, MP_MARGIN 25). A
# threshold row only ships when the tested value sits at least a full margin
# from the line on both sides, so regen luck or a 1-point gap never decides it.
# There is no shared Python copy, so this file carries the same rule inline.
HP_MARGIN = 5
MP_MARGIN = 25


def _state_names(state: dict) -> set[str]:
    names = set()
    me = (state.get("me") or {}).get("name")
    if me:
        names.add(me)
    for t in state.get("threats", []) or []:
        if t.get("name"):
            names.add(t["name"])
    return names


def _threat_doing(state: dict, doing: str) -> dict | None:
    for t in state.get("threats", []) or []:
        if t.get("doing") == doing:
            return t
    return None


def _named_entry(state: dict, name: str) -> dict | None:
    if (state.get("me") or {}).get("name") == name:
        return state["me"]
    for t in state.get("threats", []) or []:
        if t.get("name") == name:
            return t
    return None


# Display word in a state danger entry -> engine ball class. ballNow names
# class balls by kind (plus " that chases" for homing ones); owner-named
# entries (arrows, stars, blades, boxes) are thrown weapons, not balls.
DANGER_BALL_CLASS = {
    "a normal ball": "normal",
    "a piercing ball": "piercing",
    "a ball-breaker": "strongest",
    "a flame": "flame",
}


def _danger_ball_class(what: str) -> str | None:
    base = what[: -len(" that chases")] if what.endswith(" that chases") else what
    return DANGER_BALL_CLASS.get(base)


def _danger_balls(state: dict) -> list[dict]:
    return [d for d in state.get("danger", []) or []
            if isinstance(d, dict) and d.get("what") and _danger_ball_class(d["what"])]


def _danger_named(state: dict, what: str) -> list[dict]:
    return [d for d in state.get("danger", []) or []
            if isinstance(d, dict) and d.get("what") == what]


def _has_field(state: dict) -> dict | None:
    for d in state.get("danger", []) or []:
        if isinstance(d, dict) and d.get("what") == "force field":
            return d
    return None


def _arrives(entry: dict) -> str:
    if entry.get("arrives_in_ticks") is not None:
        return f", arriving in about {entry['arrives_in_ticks']} ticks"
    return ""


def _flywhere(entry: dict) -> str:
    """Location tail for a flying object: own projectiles carry no distance,
    so they read 'is flying, arriving…' instead of 'is flying in flight'."""
    loc = f" {_at(entry)}" if entry.get("distance") is not None else ""
    return f"{loc}{_arrives(entry)}"


def _core(what: str) -> str:
    """Danger display word without its leading article: 'a normal ball' ->
    'normal ball'. Builders add their own article so questions never read
    'the a normal ball'."""
    for art in ("a ", "an "):
        if what.startswith(art):
            return what[len(art):]
    return what


def _sent(what: str) -> str:
    """The display word as a sentence start: 'a normal ball' -> 'A normal ball'."""
    for art in ("a ", "an "):
        if what.startswith(art):
            return "A " + what[len(art):]
    return what[:1].upper() + what[1:]


def _at(entry: dict) -> str:
    dist = entry.get("distance")
    return f"{dist} away" if dist is not None else "in flight"


def _fighter_clause(state: dict, name: str) -> str:
    """'Dennis is shooting 54 away' for a threat, 'You are attacking' when
    it is us (our state entry has no distance and a stance, not a doing)."""
    E = _named_entry(state, name) or {}
    doing = E.get("doing") or E.get("stance", "fighting")
    if (state.get("me") or {}).get("name") == name:
        return f"You are {doing}"
    return f"{name} is {doing} {_at(E)}"


def b_fall(fact: dict, state: dict, arena_balls=None, sample=None) -> tuple | None:
    """Which hits of our move can touch the falling threat in this state.
    The state picks the rule branch (falling with a body box -> the fall
    gate); the move's engine falls pick the answer, so rows for different
    moves and different states answer differently."""
    eng = fact.get("eng") or {}
    if not eng.get("hasHits"):
        return None
    if (state.get("me") or {}).get("name") != fact["F"]:
        return None
    t = _threat_doing(state, "falling")
    if t is None:
        return None
    enemy, move = t["name"], fact["move"]
    first = eng.get("firstFall")
    train = [
        f"From the state, {enemy} is falling. Which hits of your {move} can touch him while he still has a body box?",
        f"The falling {enemy} in the state still has a body box. Which hits from your {move} pass the fall gate on him?",
    ]
    test = (f"Your {move} against the falling {enemy} in the state (body box still up): "
            f"which of its hits can touch him?")
    # The gate is per hit, not per move: a weak first hit can miss while a
    # later strong hit (fall over 40) still touches (px.js fall gate). The
    # stateless answer already counts those later hits, so reuse it here.
    # Weak-only moves ask no grounded drill at all: the owner dropped the
    # weak-hit lesson, so a move with no qualifying hit has no row here.
    if eng.get("lifts") or (first is not None and first > 40) or (eng.get("maxFall") or 0) > 40:
        return (train, test, fact["ans"], list(fact["pool"]))
    return None


def b_burn(fact: dict, state: dict, arena_balls=None, sample=None) -> tuple | None:
    """No fall gate on a burning body: the victim's state, not the move,
    decides, so this answers differently from the falling-body rows."""
    t = _threat_doing(state, "burning")
    if t is None:
        return None
    enemy = t["name"]
    train = [
        f"From the state, {enemy} is burning after a fire hit. What fall gate applies to a hit touching his burning body?",
        f"The burning {enemy} in the state still has a body box. How much fall must a hit have to touch him?",
    ]
    test = f"A hit reaches the burning {enemy} in the state. Does any fall gate stop it?"
    return (train, test, fact["ans"], list(fact["pool"]))


def _pick_distinct_ints(avoid: set[int], cands: list[int], need: int, lo: int, hi: int) -> list[int]:
    out: list[int] = []
    used = set(avoid)
    for v in cands:
        v = max(lo, min(hi, v))
        if v not in used:
            used.add(v)
            out.append(v)
            if len(out) == need:
                return out
    for step in range(5, hi + 50, 5):
        for v in (lo + step, hi - step):
            if lo <= v <= hi and v not in used:
                used.add(v)
                out.append(v)
                if len(out) == need:
                    return out
    return out


def b_dizzydmg(fact: dict, state: dict, arena_balls=None, sample=None) -> tuple | None:
    """Full-sequence damage from the engine against the threat's live HP:
    the model reads the enemy's HP from the state and knows the move's damage."""
    eng = fact.get("eng") or {}
    if not eng.get("damages"):
        return None
    if (state.get("me") or {}).get("name") != fact["F"]:
        return None
    t = _threat_doing(state, "dizzy")
    if t is None:
        return None
    H, P = _hp_pair(t.get("hp"))
    if H is None:
        return None
    enemy, move, total = t["name"], fact["move"], eng["total"]
    # Kill-vs-survive is a threshold: keep 5 HP from the line on both sides
    # (shared _margin_ok rule), so a near-tie never teaches either outcome.
    if abs(H - total) < HP_MARGIN:
        return None
    R = H - total
    train = [
        f"From the state, {enemy} is dizzy. If your {move} lands every unblocked hit, what HP is he left on?",
        f"Going by the state, the dizzy {enemy} takes the full unblocked sequence from your {move}: what HP does he have left?",
    ]
    test = f"Your {move} lands its whole unblocked sequence on the dizzy {enemy} in the state. What HP is he on afterwards?"
    # The test question says "he" and "the whole sequence". Only the right line used
    # to repeat both ("he survives the full sequence"), so overlap picked it. Every
    # line now carries those words; the HP number and the reason are what differ.
    def hp_line(n: int, why: str) -> str:
        return f"{n} of {P} HP (he is on this HP after the whole sequence, {why})"

    if R > 0:
        ans = hp_line(R, "since he survives it")
        w1, w2, w3 = _pick_distinct_ints(
            {R, H, 0}, [R + 10, R - 10, R + 20, R - 20, H - total // 2, R + 30], 3, 1, P,
        )
        wrongs = [
            hp_line(H, "since he cannot be hit"),
            hp_line(w1, "since he survives with extra remaining"),
            hp_line(w2, "since he survives with less remaining"),
            hp_line(w3, "since only part connects"),
            hp_line(0, "since it finishes him"),
        ]
    else:
        ans = hp_line(0, "since it finishes him")
        w1, w2, w3, w4 = _pick_distinct_ints(
            {0, H}, [max(5, H // 2), max(10, H - 10), min(P, H + 15), max(15, H // 3), 25, 40], 4, 1, P,
        )
        wrongs = [
            hp_line(H, "since he cannot be hit"),
            hp_line(w1, "since only half is removed"),
            hp_line(w2, "since only the last connects"),
            hp_line(w3, "since he regains some while down"),
            hp_line(w4, "since he survives with very low remaining"),
        ]
    return (train, test, ans, wrongs)


def b_hold(fact: dict, state: dict, arena_balls=None, sample=None) -> tuple | None:
    """Punch plus throw-landing arithmetic on the held threat's live HP:
    the model reads the held enemy's HP from the state and knows punch/throw costs."""
    eng = fact.get("eng") or {}
    if (state.get("me") or {}).get("name") != fact["F"]:
        return None
    if ((state.get("me") or {}).get("doing") == "caught"):
        return None  # we are the one being held, not holding
    t = _threat_doing(state, "caught")
    if t is None:
        return None
    H, P = _hp_pair(t.get("hp"))
    if H is None:
        return None
    enemy, punch, throw = t["name"], eng["punch"], eng["throw"]
    # Kill-vs-survive is a threshold: keep 5 HP from the line on both sides.
    if abs(H - (punch + throw)) < HP_MARGIN:
        return None
    R = H - punch - throw
    train = [
        f"From the state, you are holding {enemy}. After one hold punch and an unflipped throw landing, what HP is he on?",
        f"Going by the state, the held {enemy} takes one punch and your throw's unflipped landing: what HP does he have left?",
    ]
    test = f"You punch the held {enemy} from the state once and throw him without a flip. What HP is he on after landing?"
    if R > 0:
        ans = f"{R} of {P} HP (punch plus throw landing cost)"
        w_no_throw, w_no_punch, w_extra = _pick_distinct_ints(
            {R, H, 0}, [H - punch, H - throw, R - 10, R + 10, R - 20, R + 20], 3, 1, P,
        )
        wrongs = [
            f"{w_no_throw} of {P} HP (punch only, free throw)",
            f"{H} of {P} HP (no HP lost on punch or throw landing)",
            f"{w_no_punch} of {P} HP (0 punch, throw landing)",
            f"{w_extra} of {P} HP (punch and throw landing deal extra)",
            f"0 of {P} HP (one punch and throw landing finish him)",
        ]
    else:
        ans = f"0 of {P} HP (punch and throw landing finish him)"
        w1, w2, w3, w4 = _pick_distinct_ints(
            {0, H}, [H - punch, max(10, H // 2), max(15, H - 10), min(P, H + 15), 25, 35], 4, 1, P,
        )
        wrongs = [
            f"{H} of {P} HP (no HP lost on punch or throw landing)",
            f"{w1} of {P} HP (punch only, throw landing free)",
            f"{w2} of {P} HP (punch and throw landing halve HP)",
            f"{w3} of {P} HP (hold ends before throw landing hits)",
            f"{w4} of {P} HP (punch and throw landing heal on drop)",
        ]
    return (train, test, ans, wrongs)


def b_dizzyclock(fact: dict, state: dict, arena_balls=None, sample=None) -> tuple | None:
    """Dizzy time left from the live dizzy pose clock: the model reads
    open_ticks from the state rather than from the question text."""
    t = _threat_doing(state, "dizzy")
    if t is None:
        return None
    R = t.get("open_ticks")
    if not isinstance(R, int) or R <= 0:
        return None
    enemy = t["name"]
    train = [
        f"From the state, {enemy} is dizzy. With no new hits, about how many ticks until he recovers?",
        f"Going by the state, about how many ticks does the dizzy {enemy} stay out with no new hits?",
    ]
    test = f"With nothing else landing on the dizzy {enemy} in the state, about when does he recover?"
    ans = f"about {R} ticks: he recovers when the dizzy pose finishes, not when the meter drains"
    t1, t2, t3, t4, t5 = _pick_distinct_ints(
        {R}, [R + 10, max(1, R - 10), R + 20, max(2, R - 5), 60, R + 15, R + 25], 5, 1, 120,
    )
    wrongs = [
        f"about {t1} ticks: he recovers after the dizzy pose runs extra ticks past the clock",
        f"about {t2} ticks: he recovers from dizzy pose early when fall meter drains to 50",
        f"about {t3} ticks: he recovers from the dizzy pose when the fall meter hits 0",
        f"about {t4} ticks: he recovers from the dizzy pose as soon as the fall meter reaches 40",
        f"about {t5} ticks: he recovers only after repeating the full dizzy pose cycle once more",
    ]
    return (train, test, ans, wrongs)


def b_runedge(fact: dict, state: dict, arena_balls=None, sample=None) -> tuple | None:
    room = state.get("me", {}).get("room_behind")
    if room != 0 and (not isinstance(room, int) or room < 200):
        return None
    train = [
        "From the state, does running straight away gain ground on a clear path?",
        "The enemy is in front of you. Going by the state, does the stage leave room behind you for a running step?",
    ]
    test = "Does running straight away from the enemy gain ground from your position in the state?"
    at_edge = "No: you are already at the stage edge, so the stage clamps your run."
    has_room = "Yes: there is room behind you in the stage for a full running step."
    extras = [
        "No: running away bounces you straight toward the enemy on step one.",
        "Yes: running away lets you move past the stage boundary indefinitely.",
        "No: running away wraps you across to the opposite end of the stage.",
        "Yes: running away works at any edge because the camera scrolls back.",
    ]
    if room == 0:
        return train, test, at_edge, [has_room, *extras]
    return train, test, has_room, [at_edge, *extras]


def b_grabtime(fact: dict, state: dict, arena_balls=None, sample=None) -> tuple | None:
    """Catch arrival (fixed per fact) against dizzy time left read from
    the live state (open_ticks): the verdict flips with the clock."""
    A = (fact.get("eng") or {}).get("arrival")
    if A is None:
        return None
    t = _threat_doing(state, "dizzy")
    if t is None:
        return None
    R = t.get("open_ticks")
    if not isinstance(R, int) or R <= 0:
        return None
    # A 1-tick gap either way is engine noise (sampled out of step with the
    # game tick): skip the boundary row instead of teaching it.
    if abs(R - A) < 2:
        return None
    enemy = t["name"]
    train = [
        f"From the state, {enemy} is dizzy. Your walking catch reaches him in {A} ticks: is he still dizzy when it arrives?",
        f"Going by the state, your walking catch takes {A} ticks to reach the dizzy {enemy}. What is his state on arrival?",
    ]
    test = f"Your walking catch takes {A} ticks to reach the dizzy {enemy} in the state. Does it catch him dizzy?"
    if A <= R:
        rem = R - A
        ans = f"still dizzy on arrival, with about {rem} ticks remaining"
        d1, d2, d3, d4 = _pick_distinct_ints(
            {rem}, [rem + 5, rem + 10, max(1, rem - 3), R + A, rem + 3, rem + 15], 4, 1, 120,
        )
        wrongs = [
            f"recovered before arrival, about {A} ticks before the catch",
            f"still dizzy on arrival, with about {d1} ticks remaining",
            f"still dizzy on arrival, with about {d2} ticks remaining",
            f"still dizzy on arrival, with about {d3} ticks remaining",
            f"still dizzy on arrival, with about {d4} ticks remaining",
        ]
    else:
        ans = "recovered from dizzy before the walking catch reaches him"
        wrongs = [
            "still dizzy on arrival, ready to be caught in a neck hold",
            "still dizzy when it arrives because dizzy waits for a hit",
            "re-enters a fresh dizzy state right as the catch arrives",
            "the walking catch arrives at once regardless of distance",
            "the walking catch passes through a fighter recovering late",
        ]
    return (train, test, ans, wrongs)


def b_louishp(fact: dict, state: dict, arena_balls=None, sample=None) -> tuple | None:
    """Transform HP gate against Louis's live HP read from the state:
    no HP or threshold numbers printed in the question or options."""
    T = (fact.get("eng") or {}).get("hpBelow")
    if T is None:
        return None
    E = _named_entry(state, "Louis")
    if E is None:
        return None
    H, P = _hp_pair(E.get("hp"))
    if H is None:
        return None
    if abs(H - T) < HP_MARGIN:
        return None
    train = [
        "From the state, is Louis's transform available right now?",
        "Going by Louis's current HP in the state, can he transform now?",
    ]
    test = "Based on the state, does Louis meet the HP requirement to transform right now?"
    if H < T:
        ans = "yes: his current HP is below his transform threshold"
        wrongs = [
            "no: his current HP is still above his transform limit",
            "yes, but only while he is holding a front block up",
            "no: he must be above half of his max HP to transform",
            "no: his transform only works while his guard is broken",
            "yes, but only after his MP bar fills all the way up",
        ]
    else:
        ans = "no: his current HP is not below his transform limit"
        wrongs = [
            "yes: his current HP is already below his transform limit",
            "yes, but only while his guard meter is broken open",
            "no: his transform requires him to be at full max HP",
            "yes: Louis can transform at any HP level in a fight",
            "no: he can only transform while lying on the ground",
        ]
    return (train, test, ans, wrongs)


def b_rudolfform(fact: dict, state: dict, arena_balls=None, sample=None) -> tuple | None:
    """Rudolf's transform against his own stored form read from the state
    (me.stored_form, 'none' before a catch): the question names no form."""
    me = state.get("me") or {}
    if me.get("name") != "Rudolf":
        return None
    X = me.get("stored_form")
    if not X:
        return None
    train = [
        "From the state, can you use Rudolf's transform right now, and what would it do?",
        "Going by your stored form in the state, what does Rudolf's transform do now?",
    ]
    test = "Based on the state, would Rudolf's transform work if you used it now, and into whom?"
    if X == "none":
        ans = "no: no caught form is stored yet, so the transform needs a prior catch"
        wrongs = [
            "yes: you turn into the enemy you are facing, at no MP",
            "yes: you turn into a random fighter for 150 MP",
            "yes: you turn invisible for a few seconds instead",
            "yes: you turn into the last fighter you hit, at no MP",
            "no: the transform only works below half your max HP",
        ]
    else:
        ans = f"yes: you turn into {X}, at no MP"
        wrongs = [
            "no: no caught form is stored yet, so the transform needs a prior catch",
            f"yes: you turn into {X}, but it costs 150 MP",
            "yes: you turn into a random fighter, at no MP",
            f"no: you can turn into {X} only while holding an enemy by the neck",
            "yes: you turn invisible for a few seconds instead",
        ]
    return (train, test, ans, wrongs)


def b_turnback(fact: dict, state: dict, arena_balls=None, sample=None) -> tuple | None:
    """Rudolf's turn-back against our own state: me.turned_from names the
    fighter we turn back into; plain Rudolf has nothing to turn back from."""
    me = state.get("me") or {}
    X = me.get("turned_from")
    if X is None and me.get("name") != "Rudolf":
        return None
    train = [
        "From the state, can you turn back right now, and into whom?",
        "Going by the state, what does turning back do for you now?",
    ]
    test = "Based on the state, would turning back work if you used it now, and what would you become?"
    if X:
        ans = f"yes: you turn back into {X} and fight with {X}'s own moves again"
        wrongs = [
            f"no: you are {X} already, so there is nothing to turn back from",
            f"yes: you turn back into {X}, but it costs 150 MP",
            "yes: you turn into a random fighter instead",
            "no: turning back only works while you hold an enemy by the neck",
            f"yes: you turn into the enemy you face, not {X}",
        ]
    else:
        ans = "no: you are Rudolf already and not inside a caught fighter, so there is nothing to turn back from"
        wrongs = [
            "yes: you turn back into the last fighter you caught",
            "yes: you turn into the enemy you face, at no MP",
            "yes: you turn back into Rudolf and refill your MP",
            "no: turning back only works below half your max HP",
            "yes: you turn invisible for a few seconds instead",
        ]
    return (train, test, ans, wrongs)


def b_louisarm(fact: dict, state: dict, arena_balls=None, sample=None) -> tuple | None:
    """The armour readout in this state decides: the model reads Louis's
    armour status from the state rather than from the question text."""
    E = _named_entry(state, "Louis")
    if E is None or E.get("name") != "Louis":
        return None
    X = E.get("armour")
    if X not in ("on", "off (attacking)"):
        return None
    # When Louis is us, the hit in question is the enemy's, not ours.
    hit = "the enemy's next ordinary hit" if (state.get("me") or {}).get("name") == "Louis" else "your next ordinary hit"
    train = [
        f"From the state, does {hit} stagger Louis right now, and how much damage does it deal?",
        f"Going by Louis's state right now, what does {hit} do to him?",
    ]
    test = f"Based on the state, how does Louis take {hit} right now: stagger and damage?"
    if X == "on":
        ans = "no stagger, and he takes a tenth of the hit's damage"
        wrongs = [
            "it staggers him and deals the hit's full damage",
            "it freezes him solid and deals zero HP damage",
            "no stagger, and he takes double the hit's normal damage",
            "no stagger, and he takes half of the hit's normal damage",
            "it staggers him back and takes a tenth of the hit's HP",
        ]
    else:
        ans = "his armour is off while attacking, so the hit lands in full"
        wrongs = [
            "his armour stays on while attacking, taking a tenth with no stagger",
            "his armour is off while attacking, yet still cuts damage to a tenth",
            "the hit misses Louis completely while he is attacking",
            "his armour stays on while attacking and bounces it back",
            "his armour is off while attacking, dealing zero damage",
        ]
    return (train, test, ans, wrongs)


_CLASS_WORD = {"normal": "normal ball", "piercing": "piercing ball", "strongest": "ball-breaker"}


def b_pair(fact: dict, state: dict, arena_balls=None, sample=None) -> tuple | None:
    """Two classifiable balls in this state meet: the answer is
    the engine outcome for exactly that class pair, so it changes with the
    balls on screen."""
    eng = fact.get("eng") or {}
    balls = sorted(_danger_balls(state), key=lambda d: d.get("distance", 10 ** 9))
    classes = [_danger_ball_class(b["what"]) for b in balls]
    use = None
    for i in range(len(balls)):
        for j in range(len(balls)):
            if i != j and [classes[i], classes[j]] == [eng.get("left"), eng.get("right")]:
                use = (i, j)
                break
        if use is not None:
            break
    if use is None:
        return None
    i, j = use
    b1, b2 = balls[i], balls[j]
    c1, c2 = _CLASS_WORD[classes[i]], _CLASS_WORD[classes[j]]
    w1, w2 = b1["what"], b2["what"]
    if classes[i] == classes[j]:
        # Same class twice: tell the two apart by distance, else the answer
        # reads 'the normal ball vanishes and the normal ball vanishes'.
        near1 = (b1.get("distance", 10 ** 9) or 0) <= (b2.get("distance", 10 ** 9) or 0)
        ours_label, theirs_label = ((f"the nearer {c1}", f"the further {c2}")
                                    if near1 else (f"the further {c1}", f"the nearer {c2}"))
        meet_q = f"the nearer {c1} meets the further {c2}" if near1 else f"the further {c1} meets the nearer {c2}"
    else:
        ours_label, theirs_label, meet_q = f"the {c1}", f"the {c2}", f"the {c1} meets the {c2}"
    train = [
        f"Two balls are flying in the state: {w1} and {w2}. What happens when {meet_q}?",
        f"Going by the state, {ours_label} and {theirs_label} are both flying. What happens when they meet?",
    ]
    test = f"From the state, {ours_label} and {theirs_label} meet in flight. What does each do?"
    ans = collision_answer({"ours": eng["ours"], "theirs": eng["theirs"], "rules": []},
                            ours_label, theirs_label)
    pair_cands = [
        f"{ours_label} vanishes and {theirs_label} vanishes",
        f"{ours_label} vanishes and {theirs_label} carries on",
        f"{ours_label} carries on and {theirs_label} vanishes",
        f"{ours_label} carries on and {theirs_label} carries on",
        f"{ours_label} flies back and {theirs_label} flies back",
        f"{ours_label} drops and {theirs_label} drops",
    ]
    return (train, test, ans, [opt for opt in pair_cands if opt != ans])


def _ball_present(state: dict, cls: str) -> dict | None:
    cands = [d for d in _danger_balls(state) if _danger_ball_class(d["what"]) == cls]
    if not cands:
        return None
    return min(cands, key=lambda d: d.get("distance", 10 ** 9))


# Ball object identity for the ice and field rows (engine-proofs B5-B7, F1-F2).
# The state only prints the ball class ("a normal ball"), so a grounded row
# binds the exact object id carried from the arena (see the sampler's
# arenaBalls): the rendered danger/own-projectile entry must match one live
# ball whose recorded id equals the fact's target. Class text is never used
# to infer identity (Dennis 205 vs 215 share a class word). The question then
# names that exact object, and the outcome is looked up for that object.
ICE_BALL_OBJECT = {
    200: ("John", "John's energy blast"),
    203: ("Deep", "Deep's sword wave"),
    205: ("Dennis", "Dennis's energy ball"),
    206: ("Woody", "Woody's energy ball"),
    207: ("Davis", "Davis's energy ball"),
    215: ("Dennis", "Dennis's chasing ball"),
    216: ("Jack", "Jack's ball"),
    210: ("Firen", "Firen's fireball"),
}
FIELD_BALL_OBJECT = {
    203: "Deep's sword wave",
    205: "Dennis's energy ball",
    206: "Woody's energy ball",
    207: "Davis's energy ball",
    209: "Freeze's ice blast",
    210: "Firen's fireball",
    215: "Dennis's chasing ball",
    208: "Henry's super arrow",
    204: "a ball-breaker",
}
# Our ball by fighter, for field rows on an enemy John's field: the meeting
# the state can show is our own ball (own projectiles) reaching his field.


# Ball class by object id (game data, never display text): Dennis 205 and
# 215 share the "normal ball" word, split by the homing suffix instead.
BALL_CLASS_BY_ID = {
    200: "normal", 203: "normal", 205: "normal", 206: "normal",
    207: "normal", 209: "normal", 210: "normal", 215: "normal",
    216: "normal", 214: "piercing", 208: "piercing", 204: "strongest",
}


def _recorded_id(entry: dict, side: str, arena_balls) -> int | None:
    """Object id backing a rendered ball entry, from the arena's live balls.
    Danger entries are hostile ('foe' side) and carry a distance; own
    projectiles are ours ('own' side) with no distance. Class comes from the
    id (never the display text), with Dennis 205 vs 215 split by the homing
    suffix. None unless exactly one live ball backs the entry."""
    if not arena_balls:
        return None
    cls = _danger_ball_class(entry.get("what", ""))
    wants_chase = entry.get("what", "").endswith(" that chases")
    cands = []
    for b in arena_balls:
        if b.get("side") != side or not isinstance(b.get("id"), int):
            continue
        if BALL_CLASS_BY_ID.get(b["id"]) != cls:
            continue
        if (b["id"] == 215) != wants_chase:
            continue
        if side == "foe" and b.get("dist") != entry.get("distance"):
            continue
        cands.append(b["id"])
    # Same id twice (a volley) still binds: the outcome is looked up for
    # that id either way. Different ids never bind.
    return cands[0] if len(set(cands)) == 1 else None


def _own_balls(state: dict, cls: str | None = None, chasing: bool | None = None) -> list[dict]:
    """Our live balls from own_projectiles, optionally filtered by class
    and the homing suffix."""
    out = []
    for o in state.get("own_projectiles", []) or []:
        if not isinstance(o, dict) or not o.get("what"):
            continue
        if cls is not None and _danger_ball_class(o["what"]) != cls:
            continue
        if chasing is not None and o["what"].endswith(" chases") != chasing:
            continue
        out.append(o)
    return out


def _foe_name(state: dict) -> str | None:
    threats = state.get("threats") or []
    if len(threats) != 1:
        return None
    return threats[0].get("name")


def b_ice(fact: dict, state: dict, arena_balls=None, sample=None) -> tuple | None:
    """Freeze's ice outcome for the exact incoming ball, bound by object id
    from the arena (never the class text, so Dennis 205 vs 215 cannot mix).
    Two honest layouts: our Freeze (foe's id==target ball in danger, our ice
    blast 209 among own projectiles) or foe Freeze (our id==target ball among
    own projectiles, his ice blast 209 in danger). B6 converts only the
    seven listed balls; Firen's fireball (210) is B7 (both stop)."""
    eng = fact.get("eng") or {}
    target = eng.get("target")
    info = ICE_BALL_OBJECT.get(target)
    if info is None:
        return None
    owner, label = info
    me = (state.get("me") or {}).get("name")
    desc = {"ice_ball": "Freeze's ice blast", "freeze_punch": "Freeze's fist",
            "ice_sword": "a held ice sword"}[eng["side"]]
    cls = eng.get("targetCls")
    if eng["side"] == "ice_ball":
        if me == "Freeze":
            if _foe_name(state) != owner:
                return None
            cands = [d for d in _danger_balls(state) if _danger_ball_class(d["what"]) == cls]
            if len(cands) != 1:
                return None
            b, side, entry = cands[0], "foe", cands[0]
            own_ice = [o for o in _own_balls(state)
                       if _recorded_id(o, "own", arena_balls) == 209]
            if not own_ice:
                return None
        elif _foe_name(state) == "Freeze":
            if me != owner:
                return None
            cands = [o for o in _own_balls(state) if _danger_ball_class(o["what"]) == cls]
            if len(cands) != 1:
                return None
            b, side, entry = cands[0], "own", cands[0]
            foe_ice = [d for d in _danger_balls(state)
                       if _recorded_id(d, "foe", arena_balls) == 209]
            if len(foe_ice) != 1:
                return None
        else:
            return None
        if _recorded_id(entry, side, arena_balls) != target:
            return None
        # Outcome for this exact object (B6 conversion, or B7 mutual stop).
        ans = (f"{label} {BALL_OUTCOMES[eng['ours']]} "
               f"and Freeze's ice blast {BALL_OUTCOMES[eng['theirs']]}")
        train = [
            f"From the state, {label} is in flight. What happens when {desc} strikes it?",
            f"Going by the state, {label} meets {desc}. What does the contact change?",
        ]
        test = f"In the state, {desc} reaches {label} in flight. What is the outcome?"
        return (train, test, ans, list(fact["pool"]))
    # Fist or held sword: our Freeze strikes the foe's id==target ball.
    if me != "Freeze" or _foe_name(state) != owner:
        return None
    cands = [d for d in _danger_balls(state) if _danger_ball_class(d["what"]) == cls]
    if len(cands) != 1:
        return None
    b = cands[0]
    if _recorded_id(b, "foe", arena_balls) != target:
        return None
    train = [
        f"From the state, {label} is in flight. What happens when {desc} strikes it?",
        f"Going by the state, {label} meets {desc}. What does the contact change?",
    ]
    test = f"In the state, {desc} reaches {label} in flight. What is the outcome?"
    return (train, test, fact["ans"], list(fact["pool"]))


def b_chaser(fact: dict, state: dict, arena_balls=None, sample=None) -> tuple | None:
    if "Dennis" not in _state_names(state):
        return None
    chasing = [d for d in state.get("danger", []) or []
                if isinstance(d, dict) and d.get("what", "").endswith(" chases")]
    if not chasing:
        return None
    b = min(chasing, key=lambda d: d.get("distance", 10 ** 9))
    train = [
        f"From the state, {b['what']} is in flight. What happens when an ordinary non-ice melee special hits it?",
        f"Going by the state, {_sent(b['what'])} is approaching. What does an ordinary non-ice melee special do to it?",
    ]
    test = f"An ordinary non-ice melee special meets the {_core(b['what'])} in the state. What does the ball do?"
    return (train, test, fact["ans"], list(fact["pool"]))


def b_held(fact: dict, state: dict, arena_balls=None, sample=None) -> tuple | None:
    b = _danger_named(state, "a normal ball")
    if not b:
        return None
    train = [
        "From the state, a normal ball is flying at you. What happens when a regular held weapon swings into it?",
        "Going by the state, the incoming normal ball meets a regular held-weapon swing. What does the ball do?",
    ]
    test = "A regular held weapon swings into the incoming normal ball from the state. What happens to the ball?"
    return (train, test, fact["ans"], list(fact["pool"]))


def b_strike(fact: dict, state: dict, arena_balls=None, sample=None) -> tuple | None:
    """Our strike meeting the normal ball on screen: the ball is named
    from the state, never assumed."""
    if (state.get("me") or {}).get("name") != fact["F"]:
        return None
    b = _danger_named(state, "a normal ball")
    if not b:
        return None
    move = fact["move"]
    train = [
        f"From the state, a normal ball is flying at you. What does a strike from your {move} do to it?",
        f"Going by the state, the incoming normal ball meets a strike from your {move}. How does the ball come out of it?",
    ]
    test = f"Your {move}'s strike hits the incoming normal ball from the state. What does the ball do?"
    return (train, test, fact["ans"], list(fact["pool"]))


def b_fire(fact: dict, state: dict, arena_balls=None, sample=None) -> tuple | None:
    need = (fact.get("eng") or {}).get("need")
    if "Firen" not in _state_names(state):
        return None
    if need == "normal":
        b = _danger_named(state, "a normal ball")
        b = min(b, key=lambda d: d.get("distance", 10 ** 9)) if b else None
    elif need == "strong":
        b = None
        for cand in _danger_balls(state):
            if _danger_ball_class(cand["what"]) in ("piercing", "strongest"):
                if b is None or cand.get("distance", 10 ** 9) < b.get("distance", 10 ** 9):
                    b = cand
    else:
        return None
    if b is None:
        return None
    fire = "your running fire" if (state.get("me") or {}).get("name") == "Firen" else "his running fire"
    train = [
        f"From the state, {b['what']} is in flight. What happens when it reaches {fire}?",
        f"Going by the state, the {_core(b['what'])} flies at Firen's running fire. Which side wins?",
    ]
    test = f"{_sent(b['what'])} in the state reaches Firen's running fire. What decides whether it lands?"
    return (train, test, fact["ans"], list(fact["pool"]))


def b_field(fact: dict, state: dict, arena_balls=None, sample=None) -> tuple | None:
    """John's field outcome for the exact incoming object. Only an enemy
    John's standing field ever reaches the danger list (arena.mjs renders
    hostile walls only), so the foe must be John and the meeting the state
    can show is our own ball (own projectiles) reaching his field. The ball
    binds by recorded object id: Deep's sword wave vanishes (B5) while other
    normal balls reflect (F1), Henry's super arrow vanishes while the disk
    would reflect, breakers vanish (F2). Thrown weapons stay stateless (no
    item ids to bind)."""
    if _foe_name(state) != "John":
        return None
    key = (fact.get("eng") or {}).get("fieldKey")
    field = _has_field(state)
    if field is None:
        return None
    me = (state.get("me") or {}).get("name")
    if key == "normal":
        # Our normal ball only: Deep's own blast is the "deep" key.
        expected = {"Woody": 206, "Davis": 207, "Firen": 210,
                    "Freeze": 209, "Dennis": 205}.get(me or "")
        if expected is None:
            return None
        cands = _own_balls(state, "normal", chasing=False)
    elif key == "deep":
        if me != "Deep":
            return None
        expected = 203
        cands = _own_balls(state, "normal", chasing=False)
    elif key == "breaker":
        if me not in ("Henry", "Louis"):
            return None
        expected = 204
        cands = _own_balls(state, "strongest")
    elif key == "chaser":
        if me != "Dennis":
            return None
        expected = 215
        cands = _own_balls(state, "normal", chasing=True)
    elif key == "arrow":
        if me != "Henry":
            return None
        expected = 208
        cands = _own_balls(state, "piercing")
    else:
        return None
    if len(cands) != 1:
        return None
    b = cands[0]
    if _recorded_id(b, "own", arena_balls) != expected:
        return None
    label = FIELD_BALL_OBJECT[expected]
    train = [
        f"From the state, a force field is standing and {label} is in flight. What happens when it reaches the field?",
        f"Going by the state, {label} flies at the standing force field. What does the field do to it?",
    ]
    test = f"In the state, the force field meets {label}. What happens to the object?"
    return (train, test, fact["ans"], list(fact["pool"]))


def b_reflect(fact: dict, state: dict, arena_balls=None, sample=None) -> tuple | None:
    """The reflect boundary (D6) on a real moment: our punch, Freeze's fist or a
    held sword meeting Firen's fire ball or Freeze's ice ball, which the strike
    sends back unchanged (B3: neither is on the seven-ball turn list). The ball
    is bound by its own recorded object id from the arena; the question names the
    Firer actually in the state, so no class word is trusted."""
    eng = fact.get("eng") or {}
    target = ({"fireball": 210, "iceball": 209}).get((fact.get("move") or "").rsplit("_", 1)[-1])
    if target is None:
        return None
    label = "Firen's fire ball" if target == 210 else "Freeze's ice ball"
    me = (state.get("me") or {}).get("name")
    side = eng.get("side")
    desc = {"plain": "a plain non-ice punch", "fist": "Freeze's fist",
            "sword": "a held ice sword"}[side]
    if side in ("fist", "sword") and me != "Freeze":
        return None
    cands = [d for d in _danger_balls(state)
             if _recorded_id(d, "foe", arena_balls) == target]
    if len(cands) != 1:
        return None
    b = cands[0]
    who = _foe_name(state)
    if target == 210 and who != "Firen":
        return None
    if target == 209 and who != "Freeze":
        return None
    train = [
        f"From the state, {label} is in flight. What does {desc} do to it?",
        f"Going by the state, {label} meets {desc}. What happens to the ball?",
    ]
    test = f"In the state, {desc} strikes the incoming {label}. What does the ball do?"
    return (train, test, fact["ans"], list(fact["pool"]))


def b_loop(fact: dict, state: dict, arena_balls=None, sample=None) -> tuple | None:
    """Inside one of our looping specials while the enemy lies knocked down. The
    move names the loop; the answer is that no hit can land, because the lying
    frame (230, state 14) has no body box, so no attack box meets one (px.js
    XNl6/ZLbB @893296: a victim frame with Xn==0 is skipped whatever the hitter).
    The question is asked of the loop the state is inside, never a pasted name."""
    move = (fact.get("eng") or {}).get("loop")
    if not move or (state.get("me") or {}).get("name") != fact["F"]:
        return None
    t = _threat_doing(state, "knocked_down")
    if t is None:
        return None
    enemy = t["name"]
    train = [
        f"From the state, {enemy} is lying knocked down and you are in your {move}. Can your {move} hit him now?",
        f"Going by the state, {enemy} lies knocked down inside your {move}. Does any of its hits touch him?",
    ]
    test = f"Your {move} is running and {enemy} in the state lies knocked down. Can it land on him?"
    return (train, test, fact["ans"], list(fact["pool"]))


def b_close(fact: dict, state: dict, arena_balls=None, sample=None) -> tuple | None:
    """"Close the distance" on a real moment (L32): which of the two stops
    applies, computed by the harness's own code path (the sampler's closeStop/
    closeCanPay, from src/executor/actions.mjs closeStopAt). No stop number is
    asked or answered: the printed distance is a harness setting the model reads
    from the option text (L19), so the row asks which stop applies and why, from
    the MP in the state against the cheapest ranged move's cost. The cost is only
    named when the state's own move list carries it; today the state prints no
    own move list, so the answer states the branch without it."""
    s = sample or {}
    pay = s.get("closeCanPay")
    if pay is None or not isinstance(s.get("closeStop"), int):
        return None
    if (state.get("me") or {}).get("name") != fact["F"]:
        return None
    t = (state.get("threats") or [None])[0]
    if not t or t.get("name") == fact["F"]:
        return None
    enemy = t["name"]
    # The state's own move list carries the cheapest ranged move's cost only where
    # a state prints one (currently none does); name it only then.
    cost = s.get("closeCheapest")
    cost_of = f" (cost {cost} MP)" if s.get("closeStateHasCosts") and isinstance(cost, int) else ""
    if pay:
        ans = f"at that move's shooting range: the state's MP covers your cheapest ranged move{cost_of}"
    else:
        ans = (f"just outside {enemy}'s punch reach: the state's MP is short of your cheapest ranged move{cost_of}")
    train = [
        f"From the state, you pick \"close the distance\" toward {enemy}. Which stop does the walk use, and why?",
        f"Going by the state, does \"close the distance\" stop at your shooting range or at {enemy}'s punch reach, and why?",
    ]
    test = f"In the state you pick \"close the distance\" with {enemy} ahead. Which of the two stops applies?"
    wrongs = [
        (f"just outside {enemy}'s punch reach: the state's MP is short of your cheapest ranged move" if pay
         else "at your cheapest ranged move's shooting range: the state's MP covers it"),
        "it stops right up against the enemy whatever the MP",
        "its stop does not depend on MP: it stops where the enemy's line ends",
        "at the enemy's punch reach with MP, and at your shooting range without it",
        "out of sight of the enemy: it stops as soon as the enemy leaves your line",
    ]
    return (train, test, ans, wrongs)


def b_invisible(fact: dict, state: dict, arena_balls=None, sample=None) -> tuple | None:
    """Enemy Rudolf invisible in this state: hits pass through him. The state
    carries threats[].invisible_ticks while his blink counter is negative (raw
    neutral fact, like the other enemy fields), and px.js ZLbB skips every hit
    except itr kinds 8 and 14 while it is nonzero. The state has to carry
    invisible_ticks for the question to be honest (the sampler offers the moment
    only where the game logs the counter); the invisibility is never rebuilt from
    his cast. No training moment carries it yet, so this adds no rows today; the
    stateless rule row stays, and the L20 or later games that log the field will
    fill it. The questions change with the state; the answer is the standing
    rule."""
    t = None
    for cand in state.get("threats", []) or []:
        if cand.get("name") == "Rudolf" and cand.get("invisible_ticks"):
            t = cand
            break
    if t is None:
        return None
    enemy = t["name"]
    train = [
        f"From the state, {enemy} is invisible. Which of your hits can touch him right now?",
        f"Going by the state, the invisible {enemy} is in front of you. Does your next strike land?",
    ]
    test = f"Your strike reaches the invisible {enemy} in the state. Does it deal anything to him?"
    return (train, test, fact["ans"], list(fact["pool"]))


def b_reach(fact: dict, state: dict, arena_balls=None, sample=None) -> tuple | None:
    """Grounded reach check on a real train/test state: is the enemy inside
    this move's contact reach and attack-box depth from frame data?
    Enforces a clear margin on both distance (<= reach - 5 vs >= reach + 25)
    and line_gap around the move's actual depth limits."""
    eng = fact.get("eng") or {}
    reach = eng.get("contactReach")
    if reach is None:
        return None
    me = state.get("me") or {}
    if me.get("name") != fact["F"] or me.get("holding") != "none":
        return None
    threats = state.get("threats") or []
    if len(threats) != 1:
        return None
    t = threats[0]
    if t.get("on_screen") is False or t.get("doing") == "knocked_down":
        return None
    dist = t.get("distance")
    zgap = t.get("line_gap")
    line = t.get("line")
    if not isinstance(dist, int) or not isinstance(zgap, int) or not line:
        return None
    in_x = dist <= reach - 5
    out_x = dist >= reach + 25
    in_z = zgap <= eng["minDepth"] - 2
    out_z = zgap >= eng["maxDepth"] + 2
    if not (in_x or out_x) or not (in_z or out_z):
        return None
    enemy = t["name"]
    move = fact["move"]
    # No numbers in the question or the options (the owner, 12-14, F16: printing the reach and the distance solved
    # 160 of 160 rows without the state): the model reads the distance and line gap from the state and must know
    # the move's reach and depth.
    opt_yes = f"yes: {enemy} is within reach and close enough to your line"
    opt_far = f"no: {enemy} is too far away, past this move's contact reach"
    opt_off = f"no: {enemy} is too far off your line for its attack boxes"
    opt_both = f"no: {enemy} is past its reach and too far off your line"
    opt_stage = f"yes: your {move} reaches {enemy} anywhere across the stage"
    opt_weapon = f"no: your {move} can only hit {enemy} while holding a weapon"
    if in_x and in_z:
        ans = opt_yes
    elif out_x and in_z:
        ans = opt_far
    elif in_x and out_z:
        ans = opt_off
    else:
        ans = opt_both
    wrongs = [o for o in (opt_yes, opt_far, opt_off, opt_both, opt_stage, opt_weapon) if o != ans]
    train = [
        f"From the state, is {enemy} inside your {move}'s reach right now?",
        f"Could your {move} touch {enemy} from where you both stand now?",
    ]
    test = f"Going by the state, can your {move} reach {enemy} as you stand now?"
    return (train, test, ans, wrongs)


BUILDERS = {
    "fall": b_fall, "burn": b_burn, "dizzydmg": b_dizzydmg, "hold": b_hold,
    "dizzyclock": b_dizzyclock, "runedge": b_runedge, "grabtime": b_grabtime, "louishp": b_louishp,
    "louisarm": b_louisarm, "rudolfform": b_rudolfform, "turnback": b_turnback, "pair": b_pair, "ice": b_ice, "chaser": b_chaser,
    "held": b_held, "strike": b_strike, "fire": b_fire, "field": b_field,
    "reach": b_reach, "invisible": b_invisible, "loop": b_loop, "reflect": b_reflect, "close": b_close,
}


def materialize_grounded_rows(fight_facts: list[dict], pools: dict[str, list[dict]],
                              game_split: dict, bucket_train: dict) -> tuple[list[dict], dict]:
    """State-grounded versions of the fight facts: each row carries a real
    train/test game state, names only fighters, moves and objects present in
    that state, asks about that state, and answers from the state plus the
    engine rules (clashes/engine-proofs.md). A builder returns
    None when a state cannot carry an honest state-dependent question, so
    those facts keep their stateless rows only. Splits reuse the shared
    take_split, so a game teaches one Fact School split only. Per-fact train
    targets (KIND_GROUND_TRAIN) cap the wide move-covering kinds so no kind
    passes 12% of the train rows."""
    take_split = make_take_split(game_split, bucket_train)
    rows: list[dict] = []
    per_kind: dict[str, Counter] = defaultdict(Counter)
    short: list[str] = []
    n_facts = 0

    for fact in fight_facts:
        tgt = grounded_targets(fact)
        if tgt is None:
            continue
        sits, me_filter, builder_name = tgt
        builder = BUILDERS[builder_name]
        need_me = fact["F"] if me_filter == "F" else me_filter
        cands: list[dict] = []
        n_mirror = 0
        per_sit_cands: list[list[dict]] = []
        for sit in sits:
            bucket_cands: list[dict] = []
            for s in pools.get(sit, []):
                if need_me is not None and s["me"] != need_me:
                    continue
                # No mirror matches anywhere, except our Rudolf inside the
                # fighter he caught for the turn-back question (game-real).
                if any(t.get("name", "").lower() == s["me"].lower()
                       for t in s["state"].get("threats", [])) and not (
                           builder_name == "turnback" and (s["state"].get("me") or {}).get("turned_from")):
                    n_mirror += 1
                    continue
                bucket_cands.append(s)
            per_sit_cands.append(bucket_cands)
        if builder_name in ("reach", "runedge", "rudolfform", "turnback") and len(per_sit_cands) > 1:
            # Interleave situations so both splits get examples of each outcome.
            max_len = max((len(b) for b in per_sit_cands), default=0)
            for idx_s in range(max_len):
                for b in per_sit_cands:
                    if idx_s < len(b):
                        cands.append(b[idx_s])
        else:
            for b in per_sit_cands:
                cands.extend(b)
        if not cands:
            why = "no samples" if not n_mirror else f"{n_mirror} candidates all mirror-named"
            short.append(f"{fact['F']}/{fact['move']}/{fact['kind']}: {why}")
            continue
        n_facts += 1
        train_target = KIND_GROUND_TRAIN.get(fact["kind"], GROUND_TRAIN_PER_FACT)
        offset = stable_seed("gorder", fact["F"], fact["move"], fact["kind"]) % len(cands)
        ordered = cands[offset:] + cands[:offset]
        bucket = ("g", fact["kind"], fact["F"], fact["move"])
        n_train = n_test = emitted = 0
        per_outcome: dict[tuple[str, bool], int] = defaultdict(int)
        used_games: dict[str, int] = defaultdict(int)
        for per_game_cap in (1, 3):
            done = False
            for s in ordered:
                if n_train >= train_target and n_test >= GROUND_TEST_PER_FACT:
                    done = True
                    break
                if used_games[s["run"]] >= per_game_cap:
                    continue
                built = builder(fact, s["state"], s.get("arenaBalls"), s)
                if built is None:
                    continue  # state cannot carry this question; try the next
                train_qs, test_q, ans, wrongs = built
                peeked = take_split.peek(s["run"], bucket, train_target)
                if peeked == "train" and n_train >= train_target:
                    continue
                if peeked == "test" and n_test >= GROUND_TEST_PER_FACT:
                    continue
                if builder_name in ("reach", "runedge", "rudolfform", "turnback"):
                    is_yes = ans.lower().startswith("yes")
                    lim = (train_target // 2 if is_yes else train_target - train_target // 2) if peeked == "train" else (GROUND_TEST_PER_FACT // 2 if is_yes else GROUND_TEST_PER_FACT - GROUND_TEST_PER_FACT // 2)
                    if per_outcome[(peeked, is_yes)] >= lim:
                        continue
                split = take_split(s["run"], bucket, train_target)
                assert split == peeked, (fact["kind"], s["run"])
                if builder_name in ("reach", "runedge", "rudolfform", "turnback"):
                    per_outcome[(split, ans.lower().startswith("yes"))] += 1
                if split == "train":
                    instr = train_qs[n_train % len(train_qs)]
                    n_train += 1
                else:
                    instr = test_q
                    n_test += 1
                used_games[s["run"]] += 1
                opts = make_option_set(ans, wrongs,
                                       stable_seed("grounded", split, fact["group"],
                                                   fact["F"], fact["move"], s["run"], s["tick"]))
                assert len(opts) >= 2 and ans in opts
                move_safe = re.sub(r"[^A-Za-z0-9_+=.-]", "_", fact["move"])
                row = {
                    "id": f"state_reading/{fact['kind']}/{fact['F']}/{s['run']}_t{s['tick']}/g{move_safe}_{emitted}",
                    "run": "facts",
                    "character": fact["F"],
                    "move": fact["move"],
                    "version": "fact",
                    "group": "state_reading",
                    "kind": fact["kind"],
                    "split": split,
                    "state": s["state"],
                    **({"evidence": fact["evidence"]} if "evidence" in fact else {}),
                    "questions": {
                        "fact": {
                            "instructions": instr,
                            "options": {o: None for o in opts},
                            "target": {ans: 1.0},
                            "blocked": [],
                        }
                    },
                }
                rows.append(row)
                per_kind[fact["kind"]][split] += 1
                emitted += 1
            if done:
                break
        if n_train < train_target or n_test < GROUND_TEST_PER_FACT:
            short.append(f"{fact['F']}/{fact['move']}/{fact['kind']}: train {n_train}, test {n_test}")

    stats = {"per_kind": {k: dict(v) for k, v in per_kind.items()},
             "facts": n_facts, "short": short}
    return rows, stats



FORBIDDEN_ADVICE_PATTERNS = [
    r"\bgood moment to\b",
    r"\bwhich move is best\b",
    r"\bwhich move stops it\b",
    r"\bbest option\b",
    r"\bshould you\b",
    r"\byou should\b",
    r"\bthis is the time to\b",
    r"\bso this would miss\b",
    r"\bbeats blocking the ball\b",
    r"\bpick punch\b",
    r"\brefill is being wasted\b",
    r"\bMP arrives in\b",
]


def validate_rows(
    rows: list[dict], fighters: dict, excluded_runs: set[str],
    test_ticks: dict[str, list[int]], test_window: int,
) -> None:
    seen_ids: set[str] = set()
    pairs = {"train": set(), "test": set()}
    train_instr_by_fact: dict[tuple[str, str, str, str], set[str]] = defaultdict(set)
    test_instr_by_fact: dict[tuple[str, str, str, str], set[str]] = defaultdict(set)

    required_top = {"id", "run", "character", "move", "version", "group", "kind", "split", "state", "questions"}
    for r in rows:
        missing = required_top - set(r.keys())
        assert not missing, f"Row {r.get('id')} missing keys: {missing}"
        assert r["id"] not in seen_ids, f"Duplicate id: {r['id']}"
        seen_ids.add(r["id"])
        assert r["run"] == "facts"
        assert r["version"] == "fact"
        assert r["group"] in {"special", "game_rule", "state_reading", "never_together"}
        assert r["split"] in {"train", "test"}
        assert r["kind"] not in DROPPED_KINDS, r["id"]
        if r["kind"] in D13_KINDS:
            assert r.get("evidence"), r["id"]
        if r["group"] == "never_together":
            assert r["split"] == "test" and r["kind"] == "fact_pair", r["id"]

        q = r["questions"]["fact"]
        opts = q["options"]
        tgt = q["target"]
        assert isinstance(q["instructions"], str) and q["instructions"].strip()
        assert len(opts) >= 2, f"Too few options on {r['id']}"
        assert len(tgt) == 1, f"Target must have 1 entry on {r['id']}"
        ans, prob = next(iter(tgt.items()))
        pairs[r["split"]].add((q["instructions"], ans))
        assert prob == 1.0 and ans in opts, f"Invalid target on {r['id']}: {tgt} not in {opts}"
        assert all(isinstance(k, str) and k.strip() for k in opts), f"Empty option key on {r['id']}"
        assert q["blocked"] == []

        blob = q["instructions"] + " || " + " || ".join(opts.keys())
        assert not re.search(r"\bframes?\s+\d", blob, flags=re.IGNORECASE), f"Frame number in {r['id']}: {blob}"
        for pat in FORBIDDEN_ADVICE_PATTERNS:
            assert not re.search(pat, blob, flags=re.IGNORECASE), f"Forbidden advice pattern {pat!r} in {r['id']}: {blob}"

        if r["group"] == "state_reading":
            run_id, tick = r["id"].split("/")[3].rsplit("_t", 1)
            assert run_id not in excluded_runs, f"Excluded sample run in {r['id']}"
            assert not any(abs(int(tick) - x) <= test_window for x in test_ticks.get(run_id, [])), (
                f"Protected test window in {r['id']}"
            )
            st = r["state"]
            assert isinstance(st, dict), f"state_reading row missing dict state: {r['id']}"
            assert st.get("me", {}).get("name") in TAUGHT, f"Missing taught me.name in {r['id']}"
            assert st.get("threats"), f"Missing threats in {r['id']}"
            for t in st["threats"]:
                assert t.get("name") in TAUGHT, f"Non-taught threat in {r['id']}"
                assert "special_moves" not in t, f"Leaked special_moves in {r['id']}"
            st_str = json.dumps(st)
            for pat in FORBIDDEN_ADVICE_PATTERNS:
                assert not re.search(pat, st_str, flags=re.IGNORECASE), f"Advice leaked into state on {r['id']}"
        else:
            assert r["state"] == "", f"Non-state_reading row has non-empty state: {r['id']}"

        fkey = (r["group"], r["character"], r["move"], r["kind"])
        if r["split"] == "train":
            train_instr_by_fact[fkey].add(q["instructions"])
        else:
            test_instr_by_fact[fkey].add(q["instructions"])

    overlap = pairs["train"] & pairs["test"]
    assert not overlap, f"Exact train/test (question, answer) overlap: {sorted(overlap)[:5]}"

    for fkey, test_qs in test_instr_by_fact.items():
        overlap = test_qs & train_instr_by_fact.get(fkey, set())
        assert not overlap, f"Train/test wording overlap for {fkey}: {overlap}"

    sr_train_runs: dict[tuple[str, str], set[str]] = defaultdict(set)
    sr_test_runs: dict[tuple[str, str], set[str]] = defaultdict(set)
    for r in rows:
        if r["group"] == "state_reading":
            run_id = r["id"].split("/")[3].rsplit("_t", 1)[0]
            if r["split"] == "train":
                sr_train_runs[(r["kind"], r["character"])].add(run_id)
            else:
                sr_test_runs[(r["kind"], r["character"])].add(run_id)
    for k, te_runs in sr_test_runs.items():
        ov = te_runs & sr_train_runs.get(k, set())
        assert not ov, f"State-reading train/test run overlap for {k}: {ov}"

    sr_train_games: set[str] = set()
    sr_test_games: set[str] = set()
    for r in rows:
        if r["group"] == "state_reading":
            (sr_train_games if r["split"] == "train" else sr_test_games).add(
                r["id"].split("/")[3].rsplit("_t", 1)[0])
    game_ov = sr_train_games & sr_test_games
    assert not game_ov, f"State-reading train/test game overlap: {sorted(game_ov)[:5]}"

    by_sp = defaultdict(set)
    for r in rows:
        if r["group"] == "special":
            by_sp[(r["character"], r["move"])].add(r["kind"])
    for f in TAUGHT:
        for m in fighters[f]["specials"]:
            kinds = by_sp[(f, m["name"])]
            for req in ("what_it_does", "recall_from_look"):
                assert req in kinds, f"Missing {req} for {f}'s {m['name']} (has {kinds})"



def audit_move_line(F: str, m: dict) -> list[tuple[str, str, str]]:
    line = m["line"]
    findings: list[tuple[str, str, str]] = []

    if m["hpCost"] > 0 and f"{m['hpCost']} HP" not in line:
        findings.append(("cost", "REAL_GAP", f"enemykit line omits hpCost={m['hpCost']} HP (covered via profile.moves.hpCost)"))

    has_startup_in_line = bool(re.search(r"landing \d+ ticks after it starts", line))
    has_dur_in_line = bool(re.search(r"(?:for|over) (?:about )?\d+ ticks|in the next \d+ ticks", line))
    if not has_startup_in_line:
        if m["kind"] == "ranged":
            findings.append((
                "timing",
                "REAL_GAP",
                f"enemykit line omits startup/launch ticks ({m['effectTick']}t)"
                + (f" and projectile speed ({m['speed']}/t)" if m.get("speed") else "")
                + " — covered via profile.moves",
            ))
        elif m["kind"] == "utility":
            extra = []
            if m.get("goneTicks"):
                extra.append(f"goneTicks={m['goneTicks']}")
            if m.get("noBody"):
                extra.append(f"invuln {no_body_label(m['noBody'])}")
            if m.get("lift"):
                extra.append(f"busyTicks={m['lift']['busyTicks']}/holdTicks={m['lift']['holdTicks']}")
            if not has_dur_in_line:
                extra.append("no duration/cadence in line")
            findings.append((
                "timing",
                "REAL_GAP",
                f"enemykit line omits startup ({m['effectTick']}t)" + (f" & {', '.join(extra)}" if extra else "") + " — startup covered via frames",
            ))
    if m.get("shield") and m.get("fieldSpawnTick") is not None and m["fieldSpawnTick"] != m["hitTicks"]:
        findings.append((
            "timing",
            "THIN_LINE",
            f"enemykit line gives melee push timing ({m['hitTicks']}t) but omits field spawn tick ({m['fieldSpawnTick']}t) and single-fighter-hit destruction",
        ))
    if m.get("held"):
        findings.append((
            "timing",
            "THIN_LINE",
            f"enemykit line omits held MP drain rate ({m['held']['mpPerSecond']} MP/s in profile.moves)",
        ))

    has_reach_in_line = bool(
        re.search(r"reaching (?:about )?\d+|within (?:about )?\d+|up to (?:about )?\d+ away|teleports to (?:about )?\d+|charges forward", line)
    )
    if not has_reach_in_line:
        if m["kind"] == "utility" and m["effect"] in ("transform", "weapon", "heal_self", "invisible", "clone"):
            findings.append(("reach", "N/A", "self-cast utility (no target reach)"))
        elif m["kind"] == "ranged" and m["range"] is not None:
            findings.append((
                "reach",
                "REAL_GAP",
                f"enemykit line omits finite range (about {m['range']} in profile.moves)"
                + (" & 2-shot z-drift spread" if m.get("drifts") else ""),
            ))
        elif m["kind"] == "ranged" and m["range"] is None:
            findings.append((
                "reach",
                "THIN_LINE",
                "infinite travel ('flies until it hits') implied rather than stated explicitly in line"
                + (f"; also omits spawn deadzone (<{m['deadzone']})" if m.get("deadzone") else ""),
            ))
    elif m.get("deadzone"):
        findings.append((
            "reach",
            "THIN_LINE",
            f"enemykit line omits point-blank spawn deadzone (misses under ~{m['deadzone']})",
        ))

    if not m["singleBlock"]:
        if m["effect"] in ("lift", "grab"):
            findings.append((
                "block",
                "REAL_GAP",
                f"offensive utility ({m['effect']}) — enemykit line omits whether a block stops it (kind 10/11 lift & kind 3 grab bypass kind-0 block)",
            ))
        else:
            extra = " (though weapon dash swing has bdefend=60)" if m.get("weapon") else ""
            findings.append(("block", "N/A", f"non-attack utility{extra}"))

    if ball_class_of(m) is None and not m.get("shield"):
        if m["form"] == "charge":
            findings.append((
                "ball_class",
                "REAL_GAP",
                "enemykit line omits charge body-fire vs ball interaction (fire effect 2 destroys normal balls; ground fire effect 20 ignores balls)",
            ))
        else:
            findings.append(("ball_class", "N/A", f"{m['kind']} move spawns no projectile or field"))

    if m["effect"] == "invisible":
        findings.append((
            "does",
            "THIN_LINE",
            "enemykit line gives duration (180t) & MP pause, but omits whether caster remains hittable/visible-on-hit or what cancels invisibility",
        ))
    elif m["effect"] == "clone":
        findings.append((
            "does",
            "THIN_LINE",
            "enemykit line gives count (2) & HP (10), but omits clone lifespan, AI attack behavior, and friendly-fire/vanish rules",
        ))
    elif m["effect"] == "teleport_to_enemy":
        findings.append((
            "does",
            "THIN_LINE",
            f"enemykit line omits facing-side landing rule (behind vs front), invuln window ({no_body_label(m['noBody'])}), endsInto combos ({','.join(m.get('endsInto') or [])}), and cannot-start-from-guard",
        ))
    elif m["effect"] == "transform" and m.get("becomes") == "armour_off":
        findings.append((
            "does",
            "THIN_LINE",
            f"enemykit line omits transform invuln ({no_body_label(m['noBody'])}), knockback burst, and transformed form's moves/speed; passive armour itself is absent from enemykit",
        ))
    elif m["effect"] == "weapon" and m.get("weapon"):
        w = m["weapon"]
        findings.append((
            "does",
            "THIN_LINE",
            f"enemykit line omits weapon durability (weaponHp={w['weaponHp']}), drop-on-knockdown (dropHurt={w['dropHurt']}), and enemy pickup risk",
        ))
    elif m.get("onFrozen") == "misses":
        findings.append((
            "does",
            "THIN_LINE",
            "enemykit line omits that this move misses an already-frozen enemy (covered via profile.moves.onFrozen)",
        ))
    elif m["homes"] and m.get("ball") and m["ball"]["cls"] == "normal":
        findings.append((
            "does",
            "THIN_LINE",
            "enemykit line omits first-3-ticks higher damage (65 vs 40) on homing ball",
        ))

    return findings


def print_grounded_report(rows: list[dict], ground_stats: dict, targeted_kinds: set[str]) -> None:
    by_kind: dict[str, Counter] = defaultdict(Counter)
    for r in rows:
        if r["group"] == "never_together":
            continue
        side = "state" if r["group"] == "state_reading" else "stateless"
        by_kind[r["kind"]][(side, r["split"])] += 1
    print("\n" + "=" * 114)
    print("STATE-GROUNDED FIGHT FACTS — PER-KIND COUNTS (stateless vs state)")
    print("=" * 114)
    print(f"{'kind':<24}{'stateless tr/te':>16}{'state tr/te':>16}{'grounded facts':>16}")
    gk = ground_stats["per_kind"]
    for kind in sorted(set(by_kind) | set(gk)):
        sl_tr = by_kind[kind][("stateless", "train")]
        sl_te = by_kind[kind][("stateless", "test")]
        st_tr = by_kind[kind][("state", "train")]
        st_te = by_kind[kind][("state", "test")]
        if kind in gk:
            mark = ""
        elif kind in targeted_kinds:
            mark = " (in scope but ungroundable: see short list)"
        else:
            mark = " (not grounded: price/recall or out of scope)"
        print(f"{kind:<24}{sl_tr:>7}/{sl_te:<8}{st_tr:>7}/{st_te:<8}" + mark)
    tr_state = sum(1 for r in rows if r["split"] == "train" and r["state"] != "")
    tr_all = sum(1 for r in rows if r["split"] == "train")
    te_state = sum(1 for r in rows if r["split"] == "test" and r["state"] != "")
    print(f"\nstate-grounded share of train: {tr_state}/{tr_all} = {tr_state / tr_all:.1%}" +
          " (stateless rows carry the kinds no state can decide; see short list and grounded_targets)")
    print(f"grounded facts with rows: {ground_stats['facts']}; "
          f"test state-grounded rows: {te_state}")
    if ground_stats["short"]:
        print(f"facts short of their per-kind train target / "
              f"{GROUND_TEST_PER_FACT} test target ({len(ground_stats['short'])}):")
        for s in ground_stats["short"][:30]:
            print(f"  - {s}")

    print("\n5 SAMPLE STATE-GROUNDED ROWS (state trimmed):")
    shown = 0
    for r in rows:
        if r["group"] != "state_reading" or r["kind"] in ("price", "recall"):
            continue
        st = r["state"]
        trim = {
            "me": {k: st["me"].get(k) for k in ("name", "stance", "hp", "mp")},
            "threats": [{k: t.get(k) for k in ("name", "doing", "distance", "hp")} for t in st.get("threats", [])],
            "danger": st.get("danger", []),
            "own_projectiles": st.get("own_projectiles", []),
        }
        print(f"\n  [{r['split']}] {r['id']}")
        print(f"  Q: {r['questions']['fact']['instructions']}")
        print(f"  A: {list(r['questions']['fact']['target'])[0]}")
        print(f"  state: {json.dumps(trim, ensure_ascii=False)[:600]}")
        shown += 1
        if shown >= 5:
            break


def print_coverage_and_audit(
    fighters: dict,
    special_facts: list[dict],
    rule_facts: list[dict],
    rows: list[dict],
    sample_stats: dict,
) -> None:
    fact_counts: dict[tuple[str, str], Counter] = defaultdict(Counter)
    row_counts: dict[tuple[str, str], Counter] = defaultdict(Counter)
    dim_of_kind: dict[tuple[str, str, str], str] = {}

    for f in special_facts:
        fact_counts[(f["F"], f["move"])][f["dim"]] += 1
        dim_of_kind[(f["F"], f["move"], f["kind"])] = f["dim"]

    for r in rows:
        if r["group"] == "special":
            dim = dim_of_kind[(r["character"], r["move"], r["kind"])]
            row_counts[(r["character"], r["move"])][dim] += 1
            row_counts[(r["character"], r["move"])]["_total"] += 1

    print("=" * 114)
    print("NEON ROUND 4 FACT SCHOOL — COVERAGE TABLE")
    print("=" * 114)

    print(f"{'Fighter':<8} {'Special':<16} {'MP':>4} | " + " ".join(f"{d[:6]:>6}" for d in CORE_DIMS) + f" | {'Facts':>5} {'Rows':>5}")
    print("-" * 114)

    grand_dim = Counter()
    grand_facts = 0
    grand_rows = 0

    for F in TAUGHT:
        f_facts_sum = 0
        f_rows_sum = 0
        for m in fighters[F]["specials"]:
            c = fact_counts[(F, m["name"])]
            rc = row_counts[(F, m["name"])]["_total"]
            tot_f = sum(c.values())
            f_facts_sum += tot_f
            f_rows_sum += rc
            grand_facts += tot_f
            grand_rows += rc
            for d in CORE_DIMS:
                grand_dim[d] += c[d]
            vals = " ".join(f"{c[d]:>6}" for d in CORE_DIMS)
            print(f"{F:<8} {m['name']:<16} {m['lineMp']:>4} | {vals} | {tot_f:>5} {rc:>5}")
        print(f"  -> {F} subtotal: {len(fighters[F]['specials'])} specials, {f_facts_sum} facts, {f_rows_sum} rows")
        print("-" * 114)

    tot_vals = " ".join(f"{grand_dim[d]:>6}" for d in CORE_DIMS)
    total_specials = sum(len(fighters[f]["specials"]) for f in TAUGHT)
    print(f"{'TOTAL':<8} {f'{total_specials} specials':<16} {'':>4} | {tot_vals} | {grand_facts:>5} {grand_rows:>5}")
    print("=" * 114)

    by_grp_split = Counter((r["group"], r["split"]) for r in rows)
    by_kind = Counter((r["kind"], r["split"]) for r in rows)
    by_fighter = Counter((r["character"], r["split"]) for r in rows)
    print("\nGROUP & SPLIT SUMMARY:")
    for g in ("special", "game_rule", "state_reading", "never_together"):
        tr = by_grp_split[(g, "train")]
        te = by_grp_split[(g, "test")]
        print(f"  {g:<14}: train={tr:>5}, test={te:>5}, total={tr + te:>5}")
    tr_all = sum(v for (_, s), v in by_grp_split.items() if s == "train")
    te_all = sum(v for (_, s), v in by_grp_split.items() if s == "test")
    print(f"  {'ALL':<14}: train={tr_all:>5}, test={te_all:>5}, total={tr_all + te_all:>5}")
    recall = by_grp_split["special", "test"] + by_grp_split["game_rule", "test"]
    print(f"  Test groups: recall={recall}, never_together={by_grp_split['never_together', 'test']}, "
          f"held-out states={by_grp_split['state_reading', 'test']}")
    print(f"  Special facts: {len(special_facts)} | Game-rule facts: {len(rule_facts)}")
    print(
        f"  State-reading sources: price logged={sample_stats['price_logged']} synth={sample_stats['price_synth']} | "
        f"recall logged={sample_stats['recall_logged']} synth={sample_stats['recall_synth']} | "
        f"price skipped inside 25-MP margin={sample_stats.get('price_skipped_margin', 0)}"
    )
    print("\nROWS BY KIND (train / test / total)")
    max_kind = None
    max_share = 0.0
    for kind in sorted({kind for kind, _ in by_kind}):
        train, test = (by_kind[kind, split] for split in ("train", "test"))
        share = (100.0 * train / tr_all) if tr_all else 0.0
        if share > max_share:
            max_share, max_kind = share, kind
        print(f"  {kind}: {train} / {test} / {train + test} ({share:.2f}% train)")
    print(f"  -> MAX KIND SHARE: {max_kind} = {max_share:.2f}% (bar <= 12.00%), train total = {tr_all} (bar >= 1800)")
    print("\nROWS BY FIGHTER (train / test / total)")
    for fighter in sorted({fighter for fighter, _ in by_fighter}):
        train, test = (by_fighter[fighter, split] for split in ("train", "test"))
        print(f"  {fighter}: {train} / {test} / {train + test}")

    print("\n" + "=" * 114)
    print("THIN MOVE-LIST LINES AUDIT (enemykit.mjs vs core dimensions)")
    print("=" * 114)
    print("Fighter-level passive gap (absent from ALL enemykit.mjs move-list lines & profile.moves):")
    print("  - Louis [REAL_GAP]: Louis's passive armour (takes 1/10 dmg & no stagger from plain hits while standing/walking/running/jumping/blocking with guard_meter <= 1; bypassed by fire, ice, John's energy disk, Henry's super arrow; off 45t after a full hit; lost after transform to LouisEX) has NO representation in enemykit.mjs.")
    print()

    real_gap_count = 0
    thin_line_count = 0
    na_count = 0
    for F in TAUGHT:
        for m in fighters[F]["specials"]:
            findings = audit_move_line(F, m)
            if not findings:
                continue
            print(f"{F:<7} {m['name']:<15} ({m['kind']:<7}, {m['lineMp']:>3} MP):")
            for dim, status, detail in findings:
                if status == "REAL_GAP":
                    real_gap_count += 1
                elif status == "THIN_LINE":
                    thin_line_count += 1
                else:
                    na_count += 1
                print(f"    [{status:<9}] {dim:<10}: {detail}")
    print("-" * 114)
    print(f"Audit totals across {total_specials} specials: REAL_GAP={real_gap_count}, THIN_LINE={thin_line_count}, genuine N/A={na_count}")



def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--out", type=Path, default=OUT_PATH, help=f"JSONL output path (default: {OUT_PATH.name})")
    parser.add_argument("--split", type=Path, default=SPLIT_PATH, help="Game split JSON with excluded runs and test windows")
    args = parser.parse_args()
    split = json.loads(args.split.read_text(encoding="utf-8"))
    excluded_runs: set[str] = set()
    for key in ("val", "sealed"):
        runs = split.get(key)
        if not isinstance(runs, list) or not all(isinstance(run, str) and run for run in runs):
            parser.error(f"{args.split} must contain a list of run IDs for {key!r}")
        excluded_runs.update(runs)
    test_ticks = split.get("test")
    test_window = split.get("testWindow")
    if not isinstance(test_ticks, dict) or not all(
        isinstance(ticks, list) and all(type(tick) is int for tick in ticks) for ticks in test_ticks.values()
    ):
        parser.error(f"{args.split} must map test run IDs to tick lists")
    if type(test_window) is not int or test_window < 0:
        parser.error(f"{args.split} must contain a nonnegative testWindow")

    excluded_runs.update(test_ticks)

    print("Extracting live fighter move tables and enemykit lines from jev-harness (read-only)...")
    extracted = run_node_json(NODE_EXTRACT_FIGHTERS)
    fighters, rules = extracted["fighters"], extracted["rules"]

    print(f"Sampling clean state-reading fights (excluded {len(excluded_runs)} val/test/sealed runs)...")
    samples = run_node_json(
        NODE_SAMPLE_STATES,
        env_extra={
            "FS_NEED": str(STATE_PER_FIGHTER),
            "FS_MAX_PER_RUN": "1",
            "FS_EXCLUDED_RUNS": json.dumps(sorted(excluded_runs)),
            "FS_TEST_TICKS": json.dumps(test_ticks, separators=(",", ":")),
            "FS_TEST_WINDOW": str(test_window),
        },
    )

    special_facts = generate_special_facts(fighters)
    rule_facts = (generate_game_rule_facts(fighters) + generate_part2_facts(fighters)
                  + generate_collision_facts(rules) + generate_meeting_facts(fighters, rules)
                  + generate_reflect_boundary_facts(rules)
                  + generate_landing_facts(fighters)
                  + generate_close_facts(fighters)
                  + generate_final_review_facts(fighters)
                  + generate_own_state_and_reach_facts(fighters))

    rows: list[dict] = []
    rows.extend(materialize_fact_rows(special_facts))
    rows.extend(materialize_fact_rows(rule_facts))
    rows.extend(materialize_never_together(special_facts + rule_facts, [r for r in rows if r["split"] == "train"]))
    game_split: dict[str, str] = {}
    bucket_train: dict = defaultdict(int)
    state_rows, sample_stats = materialize_state_reading_rows(samples, fighters, game_split, bucket_train)
    rows.extend(state_rows)

    print("Sampling state-grounded fight moments (same game bar, same builders)...")
    grounded = run_node_json(
        NODE_SAMPLE_GROUNDED,
        env_extra={
            "FS_EXCLUDED_RUNS": json.dumps(sorted(excluded_runs)),
            "FS_TEST_TICKS": json.dumps(test_ticks, separators=(",", ":")),
            "FS_TEST_WINDOW": str(test_window),
        },
    )
    pools: dict[str, list[dict]] = defaultdict(list)
    for s in grounded["samples"]:
        pools[s["sit"]].append(s)
    print(f"  grounded moments: {len(grounded['samples'])} states from "
          f"{grounded['gamesScanned']} games; per situation: "
          f"{dict(sorted(grounded['totals'].items()))}")
    fight_facts = ([f for f in rule_facts if grounded_targets(f) is not None]
                   + generate_reach_ground_specs(fighters)
                   + generate_loop_ground_specs(fighters))
    ground_rows, ground_stats = materialize_grounded_rows(fight_facts, pools, game_split, bucket_train)
    rows.extend(ground_rows)

    print("Running strict validation checks...")
    validate_rows(rows, fighters, excluded_runs, test_ticks, test_window)
    print("Validation passed.")

    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open("w", encoding="utf-8") as fh:
        for r in rows:
            fh.write(json.dumps(r, ensure_ascii=False) + "\n")

    print(f"Wrote {len(rows)} rows to {args.out}\n")
    print_coverage_and_audit(fighters, special_facts, rule_facts, rows, sample_stats)
    targeted = {f["kind"] for f in fight_facts}
    print_grounded_report(rows, ground_stats, targeted)
    return 0


if __name__ == "__main__":
    sys.exit(main())
