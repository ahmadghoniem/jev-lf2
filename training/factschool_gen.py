"""Neon Round 4 Fact School generator.

Generates `C:/LF2-Remastered/neon-plan/factschool-r4.jsonl` directly from live
`C:/LF2-Remastered/jev-harness/src` data (strictly read-only via `node`) and
clean rebuilt fight states from `C:/LF2-Remastered/jev-harness/runs/`.

Three groups in output JSONL:
  1. `special`       — uniform, data-driven questions for every special of all
                       10 taught fighters, built identically from each move's
                       `enemykit.mjs` move-list line + uniform `profile.moves`
                       and frame/weapon fields (zero fighter-name hardcoding).
  2. `game_rule`     — concise game-wide mechanics that belong to no single
                       special (guard meter, unblockable hits, broken guard,
                       fall/dizzy/knockdown/throw/flip, MP refill & short MP,
                       overlapping ball deadzone, ball-class clashes, ground
                       fire, basic heavy attacks, follow-ups, landings, lane
                       steering, the fall meter, holds and ball reflection).
  3. `state_reading` — real clean fight states rebuilt through today's
                       `semanticState` + `offer` + `studentCopy` (no advice,
                       no move list for taught fighters, fighters named) for
                       MP payability (`price`) and enemy move recall (`recall`).

Run:
    python -I neon-plan/factschool_gen.py [--out PATH] [--split PATH]
"""

from __future__ import annotations

import argparse
import hashlib
import json
import random
import re
import subprocess
import sys
from collections import Counter, defaultdict
from pathlib import Path

HARNESS_DIR = Path("C:/LF2-Remastered/jev-harness")
OUT_PATH = Path("C:/LF2-Remastered/neon-plan/factschool-r4.jsonl")
SPLIT_PATH = OUT_PATH.parent / "data-r8" / "split.json"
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

CORE_DIMS = ["does", "cost", "timing", "reach", "block", "ball_class", "recall", "other"]

TRAIN_VARIANTS = 3
TEST_VARIANTS = 2
STATE_PER_FIGHTER = 20  # 16 train + 4 test per fighter for price and for recall
STATE_TRAIN_PER_FIGHTER = 16


# ---------------------------------------------------------------------------
# 1. Live read-only extraction from jev-harness/src
# ---------------------------------------------------------------------------

NODE_EXTRACT_FIGHTERS = r"""
const H = 'file:///C:/LF2-Remastered/jev-harness/src';
const { profileFor, framesFor, headerFor, index, weapons } = await import(`${H}/lf2data/tables.mjs`);
const { enemyMoves, enemyMoveNow } = await import(`${H}/state/enemykit.mjs`);
const { holdTransform, takesCombo, nextWindow, linkName, laneSpeed, BODY_HALF } = await import(`${H}/lf2data/frames.mjs`);
const { FLIP_LANDING, gripOptions, plainName } = await import(`${H}/state/options.mjs`);

const TAUGHT = ['Henry', 'Woody', 'Davis', 'Louis', 'Firen', 'Freeze', 'Dennis', 'Deep', 'John', 'Rudolf'];
const KEY = { Fa: 'D>A', Fj: 'D>J', Da: 'DvA', Dj: 'DvJ', Ua: 'D^A', Uj: 'D^J', ja: 'DJA' };
const ICE_BALL = 209;
const EFFECT_ITR = new Set([0, 1, 3, 6, 10, 11, 15, 16]);
const EFFECT_STATES = new Set([400, 401, 500, 501, 1700, 9995, 9996]);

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
  if (row.type !== 3) return { cls: 'thrown', name: plainName(row.file), ice: false };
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
  return { cls, ice: id === ICE_BALL };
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

function deadzoneOf(move, frames) {
  if (move.kind !== 'ranged' || move.form || !move.spawns?.length) return null;
  for (const { frame } of chainOf(frames, move.entry)) {
    for (const op of frame.opoint ?? []) {
      if (!move.spawns.includes(op.oid)) continue;
      const pf = framesFor(op.oid)?.[op.action ?? 0];
      const pit = pf?.itr?.find((i) => i.kind === 0 && (i.injury ?? 0) > 0);
      if (!pit) continue;
      const pLeft = (op.x - (frame.centerx ?? 0)) + (pit.x - (pf.centerx ?? 0));
      const dead = Math.round(pLeft - BODY_HALF);
      return dead >= 10 ? dead : null;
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

function followUps(frames) {
  const links = Object.entries(frames).flatMap(([id, f]) => {
    const from = Number(id);
    const win = nextWindow(frames, from);
    return (win?.links ?? []).filter((l) => l.frame === from).map((l) => {
      const path = chainOf(frames, from).map((x) => x.id);
      return { ...l, source: f.name, name: linkName(frames, l, win.links),
        frames: path.slice(0, path.indexOf(l.endFrame) + 1) };
    });
  });
  // nextWindow extends a continuous link along next. Starting partway through
  // that window finds the same link again, so keep the maximal window.
  return links.filter((l) => !links.some((other) =>
    other.key === l.key && other.to === l.to && other.frames.length > l.frames.length && other.frames.includes(l.frame)));
}

function attackFacts(frames, m, chain) {
  // A leap with a separate Attack link does its strike in that linked round.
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
    reflect: strikesBall.some((it) => it.effect !== 2),
    burnsBall: strikesBall.some((it) => it.effect === 2),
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
  const allLines = (enemyMoves({ id, name }) ?? []).map((line) => line.replaceAll('A block does not stop it', 'It goes through a block'));
  const specialLines = allLines.filter((l) => /^\d+ MP:/.test(l));
  const basicGuardLine = allLines.find((l) => l.startsWith('Its ')) ?? null;
  const ballReturnLine = allLines.find((l) => l.startsWith('Any punch or kick')) ?? null;

  const allyOnly = (x) => x.effect === 'heal_ally' || x.effect === 'teleport_to_ally';
  const specials = p.moves.filter((x) => x.category === 'special' && !x.needsWeapon && !allyOnly(x));
  if (specials.length !== specialLines.length) {
    throw new Error(`Mismatch for ${name}: ${specials.length} specials vs ${specialLines.length} lines`);
  }

  const mapped = specials.map((m, i) => {
    const chain = chainOf(fr, m.entry);
    const spawned = m.kind === 'ranged' ? moveBall(fr, m) : null;
    const ball = !m.form || ['flame', 'whirl'].includes(spawned?.cls) ? spawned : null;
    // The generic normal-ball line doesn't distinguish a homing ball with no rebound (engine-proofs B5).
    let line = specialLines[i];
    if (ball?.cls === 'normal') {
      line = m.homes
        ? line.replace(/a punch or kick of yours (?:sends it back|makes it vanish)/, 'a plain non-ice strike does not send it back')
        : line.replace('a punch or kick of yours makes it vanish', 'a plain non-ice punch or kick of yours makes it vanish');
    }
    specialLines[i] = line;
    const lineMp = Number(line.split(' MP:', 1)[0]);
    const holdTf = m.becomes === 'last_caught' ? holdTransform(fr) : null;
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

    // Field spawn tick when shield present
    let fieldSpawnTick = null;
    if (m.shield) {
      let el = 0;
      for (const { frame } of chain) {
        if ((frame.opoint ?? []).some((o) => isNonCosmeticSpawn(o.oid, o.action ?? 0))) {
          fieldSpawnTick = el;
          break;
        }
        el += (frame.wait ?? 0) + 1;
      }
    }

    return {
      name: m.name,
      input: m.input,
      keys: KEY[m.input] ?? m.input,
      entry: m.entry,
      kind: m.kind,
      effect: m.effect ?? null,
      becomes: m.becomes ?? null,
      look: enemyMoveNow({ id, name, frame: m.entry }) ?? null,
      line,
      mp: m.mp ?? 0,
      lineMp,
      holdTransformMp: holdTf?.mp ?? null,
      hpCost: m.hpCost ?? 0,
      hpBelow: m.hpBelow ?? null,
      allowedWhenShort: !!m.allowedWhenShort,
      damage: m.damage ?? null,
      totalDamage: m.totalDamage ?? null,
      hits: m.hits ?? null,
      hitDamages: m.hitDamages ?? null,
      falloff: m.falloff ?? null,
      reach: m.reach ?? null,
      hitReach: m.hitReach ?? null,
      range: m.range ?? null,
      travel: m.travel ?? null,
      area: m.area ?? null,
      startupTicks: m.startupTicks ?? null,
      hitTicks: m.hitTicks ?? null,
      effectTick: m.kind === 'utility' ? utilityEffectTick(chain, m) : (m.hitTicks ?? m.startupTicks ?? null),
      animTicks,
      fieldSpawnTick,
      speed: m.speed ?? null,
      flightTicks: m.flightTicks ?? null,
      knocksDown: !!m.knocksDown,
      fall: m.fall ?? null,
      breaksGuard: !!m.breaksGuard,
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
      groundFire: groundFireInfo(chain),
      weapon,
      deadzone: deadzoneOf(m, fr),
      noBody: noBodyOf(chain),
      fromGuard: takesCombo(fr, 110, m.input),
      ...attackFacts(fr, { ...m, header }, chain),
    };
  });

  // Basic attacks (uniformly from frame data, matching enemykit.mjs)
  const breaks = new Set(), through = new Set();
  const basics = [];
  for (const m of p.moves.filter((x) => x.category !== 'special' && !x.needsWeapon)) {
    const chain = chainOf(fr, m.entry);
    const plain = m.kind === 'ranged' ? 'plain shot' : m.name.replace(/_/g, ' ');
    let maxBd = 0;
    for (const { frame } of chain) {
      for (const it of frame.itr ?? []) if (it.kind === 0) maxBd = Math.max(maxBd, it.bdefend ?? 0);
    }
    if (maxBd > 60) through.add(plain);
    else if (maxBd > 30) breaks.add(plain);
    basics.push({ name: m.name, entry: m.entry, plain, kind: m.kind, mp: m.mp ?? 0, allowedWhenShort: !!m.allowedWhenShort,
      maxBd, damage: m.damage ?? null, fall: m.fall ?? null, ...attackFacts(fr, { ...m, header }, chain) });
  }

  out[name] = {
    id,
    archetype: p.archetype,
    specialLines,
    basicGuardLine,
    ballReturnLine,
    basicBreaks: [...breaks],
    basicThrough: [...through],
    basics,
    specials: mapped,
    followUps: followUps(fr),
    walkingSpeedz: header.walking_speedz,
    landingCrouch: fr[FLIP_LANDING]?.name === 'crouch' ? FLIP_LANDING : null,
    hold: gripOptions(fr, header),
  };
}

process.stdout.write(JSON.stringify(out));
"""


NODE_SAMPLE_STATES = r"""
import fs from 'node:fs';
import path from 'node:path';

const H = 'file:///C:/LF2-Remastered/jev-harness/src';
const { profileFor, index } = await import(`${H}/lf2data/tables.mjs`);
const { semanticState } = await import(`${H}/state/arena.mjs`);
const { offer } = await import(`${H}/executor/policies.mjs`);
const { studentCopy } = await import(`${H}/state/student.mjs`);

const TAUGHT = ['Henry', 'Woody', 'Davis', 'Louis', 'Firen', 'Freeze', 'Dennis', 'Deep', 'John', 'Rudolf'];
const TAUGHT_SET = new Set(TAUGHT);
const RUNS = 'C:/LF2-Remastered/jev-harness/runs';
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
  try {
    const meta = JSON.parse(fs.readFileSync(mf, 'utf8'));
    if (!meta?.endedAt) continue;
  } catch { continue; }
  const raw = fs.readFileSync(jf, 'utf8');
  const lines = raw.split('\n').filter(Boolean);
  if (!lines.length) continue;

  let first;
  try { first = JSON.parse(lines[0]); } catch { continue; }
  const meName0 = first?.arena?.me?.name;
  const enName0 = first?.arena?.threats?.[0]?.name;
  const wantPrice = TAUGHT_SET.has(meName0) && priceSamples[meName0].length < NEED;
  const wantRecall = TAUGHT_SET.has(enName0) && recallSamples[enName0].length < NEED;
  if (!wantPrice && !wantRecall) continue;

  let gotP = 0;
  let gotR = 0;
  // Start past opening ticks (20% into the fight) so states have diverse HP, MP, danger, and actions.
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
    if (!TAUGHT_SET.has(mn) || !TAUGHT_SET.has(en)) continue;
    const prof = profileFor(mn);
    if (!prof) continue;
    const arena = { ...a, nearest: a.threats[0]?.gap ?? Infinity };

    let st;
    try {
      const rawSt = semanticState({ arena, profile: prof });
      st = studentCopy({ state: rawSt, questions: {}, arena }).state;
    } catch { continue; }

    // Strict cleanliness check: fighters named and zero special_moves leaked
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

// Fallback synthesis ONLY if any fighter came up short in logged runs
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
    const en = TAUGHT[(TAUGHT.indexOf(f) + 1 + k) % TAUGHT.length];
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
    const me = TAUGHT[(TAUGHT.indexOf(f) + 1 + k) % TAUGHT.length];
    const { st } = synthState(me, f, 200);
    recallSamples[f].push({ run: `synth_${k}`, tick: 100 + k, me, enemy: f, source: 'synthesized', state: st });
    k++;
  }
}

process.stdout.write(JSON.stringify({ price: priceSamples, recall: recallSamples }));
"""


def run_node_json(script: str, env_extra: dict[str, str] | None = None) -> dict:
    import os

    env = os.environ.copy()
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


# ---------------------------------------------------------------------------
# 2. Uniform parsing helpers (100% data/line driven, ZERO fighter hardcoding)
# ---------------------------------------------------------------------------

BALL_CLASS_LABEL = {
    "strongest": "a ball-breaker",
    "piercing": "a piercing ball",
    "normal": "a normal ball",
    "flame": "a flame",
    "column": "an ice column",
    "whirl": "a whirlwind",
    "thrown": "a thrown projectile",
}

BLOCK_POOL = [
    "a block stops it",
    "blocking it breaks your block",
    "its last hit breaks your block",
    "a block takes its hit without stopping it",
    "it goes through a block",
]

BALL_CLASS_POOL = [
    "a normal ball",
    "an ice ball (a normal ball that freezes)",
    "a piercing ball",
    "a ball-breaker",
    "a flame",
    "an ice column",
    "a whirlwind",
    "a thrown projectile",
]

BREAKER_CLASH = "It wipes out any ball it meets and carries on, except another ball-breaker: the two vanish together; a block takes its hit without stopping it, and no punch or kick sends it back."
PIERCING_CLASH = "It goes through normal balls, wiping them out; a ball-breaker stops it, and against another piercing ball both vanish; a block takes its hit without stopping it, and no punch or kick sends it back."

BALL_CLASH_POOL = [
    "they wipe each other out",
    "the incoming ball flies through untouched and destroys the other object",
    "the incoming ball turns around without changing type and both keep flying",
    "both pass through each other without changing course",
]

PUNCH_VS_BALL_POOL = [
    "a punch or kick of yours sends it back",
    "a punch or kick of yours makes it vanish",
    "the ball splits into two shots that keep flying",
    "the ball stops in midair",
]

FIELD_VS_POOL = [
    "sent back at you",
    "vanishes",
    "knocked out of the air and falls harmless",
    "passes straight through",
]


def round5(val: float) -> int:
    return int(round(val / 5.0) * 5)


def body_of(line: str) -> str:
    return (line.split(": ", 1)[1] if ": " in line else line).rstrip(".")


def desc_of(m: dict) -> str:
    """Parse clean 'what it does' summary from the move-list line."""
    line = m["line"]
    body = body_of(line)
    if m["kind"] == "utility":
        return body
    # Keep the core action phrase before damage numbers, then re-attach element if present
    cut = re.search(r", (\d+ (?:hits|each|within)|\d+[,.;]|\d+$)", body)
    d = body[: cut.start()] if cut else body
    if m["element"] == "fire" and "setting you on fire" not in d:
        d += ", setting you on fire"
    if m["element"] == "ice" and "freezing you" not in d:
        d += ", freezing you"
    return d


def block_of(m: dict) -> str | None:
    """Parse block interaction uniformly from move-list line + structured fields."""
    main_line = m["line"].split(" The fire it leaves on the ground")[0]
    if "a block takes its hit without stopping it" in main_line:
        return "a block takes its hit without stopping it"
    if "It goes through a block" in main_line or m["breaksGuard"]:
        return "it goes through a block"
    if "Blocking it breaks your block" in main_line:
        return "blocking it breaks your block"
    late = re.search(r"A block holds against the hits? before its (\w+), which breaks it", main_line)
    if late:
        return f"its {late.group(1)} hit breaks your block"
    if "A block stops it" in main_line:
        return "a block stops it"
    return None


def ball_class_of(m: dict) -> str | None:
    b = m.get("ball")
    if not b:
        return None
    if b["cls"] == "normal" and b.get("ice"):
        return "an ice ball (a normal ball that freezes)"
    return BALL_CLASS_LABEL.get(b["cls"])


def ball_clash_of(m: dict) -> str | None:
    line = m["line"]
    for clash in (BREAKER_CLASH, PIERCING_CLASH):
        if clash in line:
            return clash
    ice = re.search(r"if yours is ([^;]+?), yours (turns to ice and flies back at you while this one flies on)", line)
    if ice:
        return f"if yours is {ice[1]}, yours {ice[2]}; otherwise the two normal balls wipe each other out"
    if "wipe each other out" in line:
        return "they wipe each other out"
    if "burns away a normal ball" in line:
        return "its fire burns away a normal ball"
    if "balls pass through it" in line:
        return "balls pass through it"
    if "A ball that meets the ice breaks it" in line:
        return "a ball breaks the ice, and a normal ball is wiped out with it"
    return None


def punch_vs_ball_of(m: dict) -> str | None:
    line = m["line"]
    if "a plain non-ice strike does not send it back" in line:
        return "a plain non-ice strike does not send it back"
    if "no punch or kick sends it back" in line:
        return "no punch or kick sends it back"
    if "a punch or kick of yours sends it back" in line:
        return "a punch or kick of yours sends it back"
    if "a plain non-ice punch or kick of yours makes it vanish" in line:
        return "a punch or kick of yours makes it vanish"
    if "nothing can hit the fire" in line:
        return "nothing can hit the fire"
    return None


def ground_block_of(guard: int) -> str:
    return f"a block takes it, {guard} guard a touch"


def ground_block_options(guard: int) -> list[str]:
    return [
        ground_block_of(guard),
        "a block takes it without adding guard",
        f"a block takes it, {guard + 10} guard a touch",
        "the fire always burns through a block",
    ]


def reach_of(m: dict) -> str | None:
    """Uniform reach/range answer matching enemykit.mjs rounding rules."""
    line = m["line"]
    if m["form"] == "charge":
        return "as far as it runs (until MP runs out or it stops)"
    if m["form"] == "burst" and m["range"]:
        return f"about {m['range']} around it"
    if (m["form"] == "stream" or (m.get("ball") and m["ball"]["cls"] == "column")) and m["range"]:
        return f"about {m['range']}"
    if m["form"] == "whirlwind" and m["range"]:
        return f"about {m['range']}"
    if m["kind"] == "ranged":
        if m["range"] is None:
            return "flies until it hits"
        return f"about {round5(m['range'])}"
    if m["kind"] == "melee" and m["reach"]:
        return f"about {round5(m['reach'])}"
    if m["effect"] == "lift" and m.get("lift") and m["lift"].get("boxes"):
        front = max(b["front"] for b in m["lift"]["boxes"])
        behind = m["lift"]["behind"]
        return f"about {front} in front and {behind} behind"
    grab_m = re.search(r"from up to about (\d+) away", line)
    if grab_m:
        return f"up to about {grab_m.group(1)} away"
    tp_m = re.search(r"teleports to about (\d+) in front of you", line)
    if tp_m:
        return f"about {tp_m.group(1)} in front of the enemy, on their line"
    return None


def duration_of(m: dict) -> str | None:
    """Uniform duration extracted from move data or move-list line."""
    line = m["line"]
    if m.get("hiddenTicks"):
        return f"about {m['hiddenTicks']} ticks"
    if m.get("shield") and m["shield"].get("ticks"):
        return f"{m['shield']['ticks']} ticks"
    if m.get("goneTicks"):
        return f"{m['goneTicks']} ticks vanished"
    if m.get("lift") and m["lift"].get("busyTicks"):
        return f"{m['lift']['busyTicks']} ticks"
    over_m = re.search(r"over about (\d+) ticks", line)
    if over_m:
        return f"about {over_m.group(1)} ticks"
    if m.get("held"):
        return "until MP runs out or stopped"
    return None


def hits_of(m: dict) -> str | None:
    h = m.get("hitDamages") or []
    hits = m.get("hits")
    if not hits or hits < 2 or len(h) != hits:
        return None
    total = m.get("totalDamage") or sum(h)
    if len(set(h)) == 1:
        return f"{hits} hits of {h[0]} ({total} in all)"
    return f"{hits} hits for {total} ({', '.join(map(str, h))})"


def bands_of(m: dict) -> str | None:
    b = m.get("falloff") or []
    if len(b) < 2:
        return None
    injuries = {x["injury"] for x in b}
    if len(injuries) < 2:
        return None
    return ", ".join(
        f"{x['injury']} {'to' if i else 'within'} about {round5(x['to'])}"
        for i, x in enumerate(b)
    )


def volley_of(m: dict) -> str | None:
    v = m.get("volley")
    if not v or not v.get("shots") or len(v["shots"]) < 2:
        return None
    shots = v["shots"]
    if m.get("ball") and m["ball"]["cls"] == "thrown":
        first_tick = shots[0]["tick"]
        n_first = sum(1 for s in shots if s["tick"] == first_tick)
        if v.get("loopShots") and v.get("loopMp"):
            return f"{n_first} at once, and {v['loopShots']} more for every further {v['loopMp']} MP"
        return f"{n_first} at once"
    if v.get("loopShots") and v.get("loopMp"):
        return f"{v['loopShots']} more for every further {v['loopMp']} MP"
    return f"up to {len(shots)} in a row ({shots[-1]['mp']} MP in all)"


def no_body_label(nb: dict) -> str:
    if nb["allTicks"]:
        return f"all {nb['totalTicks']} ticks"
    return f"ticks {nb['startTick']} to {nb['endTick']}"


# ---------------------------------------------------------------------------
# 3. Uniform Per-Special Fact Generator (`group = "special"`)
# ---------------------------------------------------------------------------

def generate_special_facts(fighters: dict) -> list[dict]:
    """Generate facts uniformly across all specials of all 10 taught fighters.

    INVARIANT: Zero fighter-name or move-name conditionals. Every question is
    triggered exclusively by uniform fields of `profile.moves` / frame data or
    uniform clauses in `enemykit.mjs` move-list lines.
    """
    all_specials = [m for f in TAUGHT for m in fighters[f]["specials"]]

    # Build global distractor pools purely from the extracted data
    pool_mp = sorted({m["lineMp"] for m in all_specials})
    pool_damage = sorted({(m["totalDamage"] or m["damage"]) for m in all_specials if (m["totalDamage"] or m["damage"])})
    pool_reach = sorted({r for m in all_specials if (r := reach_of(m)) is not None})
    pool_timing = sorted({f"{m['effectTick']} ticks" for m in all_specials if m.get("effectTick")}, key=lambda s: int(s.split()[0]))
    pool_duration = sorted(
        {d for m in all_specials if (d := duration_of(m)) is not None}
        | {"about 60 ticks", "about 120 ticks", "about 300 ticks"}
    )
    pool_hits = sorted({h for m in all_specials if (h := hits_of(m)) is not None})
    pool_bands = sorted({b for m in all_specials if (b := bands_of(m)) is not None}) + [
        "same damage at any distance",
        "40 within about 200, 10 to about 400",
    ]
    pool_volley = sorted({v for m in all_specials if (v := volley_of(m)) is not None}) + ["1 shot, no repeat"]
    pool_bdefend = sorted({m["bdefend"] for m in all_specials if m["bdefend"] is not None and m["damage"]}) + [30, 45, 100]
    pool_bdefend = sorted(set(pool_bdefend))
    pool_fall = sorted({m["fall"] for m in all_specials if m["fall"]} | {10, 30, 40, 50})
    pool_keys = ["D>A", "D>J", "D^A", "D^J", "DvA", "DvJ", "DJA"]
    pool_no_body = sorted({no_body_label(m["noBody"]) for m in all_specials if m.get("noBody")}) + [
        "never: can be hit throughout",
    ]
    pool_deadzone = sorted({f"under about {m['deadzone']} away" for m in all_specials if m.get("deadzone")}) + [
        "under about 50 away",
        "no point-blank deadzone",
    ]
    all_descs = sorted({desc_of(m) for m in all_specials})

    facts: list[dict] = []

    for F in TAUGHT:
        f_specials = fighters[F]["specials"]
        f_names = [x["name"] for x in f_specials]
        f_descs = [desc_of(x) for x in f_specials]

        for m in f_specials:
            nm = f"{F}'s {m['name']}"
            line = m["line"]

            def add(dim: str, kind: str, qs: list[str], ans: object, pool: list[object]) -> None:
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
                    }
                )

            # ---- Dimension 1: does (what it does) ----
            d_ans = desc_of(m)
            d_pool = list(dict.fromkeys(f_descs + [x for x in all_descs if x != d_ans]))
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

            # Uniform line-parsed effect clauses for special mechanics (no fighter checks!)
            if m.get("shield"):
                sh = m["shield"]
                walk_ans = f"{sh['damage']} damage and a knock-down" if sh.get("knocksDown") else f"{sh['damage']} damage"
                add(
                    "does",
                    "shield_walk_in",
                    [
                        f"What happens to an enemy that walks into the field left by {nm}?",
                        f"Walking into {nm}'s standing field deals what?",
                        f"If an enemy steps into the field from {nm}, what happens?",
                    ],
                    walk_ans,
                    [
                        walk_ans,
                        "20 damage, no knock-down",
                        "nothing: it only blocks balls",
                        "freezes the enemy solid",
                    ],
                )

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
                        "nothing: it is only visual",
                        "slows your movement without dealing damage",
                        "drains 20 MP every 20 ticks without HP damage",
                    ],
                )

            lift_dmg = re.search(r"loses (\d+) HP when it lands", line)
            if lift_dmg:
                add(
                    "does",
                    "lift_landing_damage",
                    [
                        f"How much HP does a fighter lifted by {nm} lose when it lands?",
                        f"{nm}: landing damage when dropped?",
                        f"After being lifted by {nm}, landing takes how much HP?",
                    ],
                    f"{lift_dmg.group(1)} HP",
                    ["0 HP", "20 HP", "30 HP", "60 HP"],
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
                    "no",
                    ["yes", "no"],
                )

            if "MP does not refill meanwhile" in line:
                add(
                    "does",
                    "mp_paused_effect",
                    [
                        f"While {nm} is active, does {F}'s MP refill?",
                        f"During {nm}, what happens to {F}'s MP refill?",
                        f"Does MP refill while {nm} keeps {F} invisible?",
                    ],
                    "no: MP does not refill meanwhile",
                    [
                        "no: MP does not refill meanwhile",
                        "yes: MP refills at the normal rate",
                        "yes: MP refills twice as fast",
                        "MP drains to 0 immediately",
                    ],
                )

            heal_m = re.search(r"heals itself up to about (\d+) HP", line)
            if heal_m:
                cap_clause = " (never past regrowable HP)" if "never past the HP that can still grow back" in line else ""
                add(
                    "does",
                    "heal_amount",
                    [
                        f"Up to how much HP does {nm} restore?",
                        f"{nm}: maximum HP healed?",
                        f"How much health can {nm} recover?",
                    ],
                    f"up to about {heal_m.group(1)} HP{cap_clause}",
                    [
                        f"up to about {heal_m.group(1)} HP{cap_clause}",
                        "up to 50 HP",
                        "full 500 HP instantly",
                        "restores MP instead of HP",
                    ],
                )
            if "once started, a hit does not stop it" in line:
                add(
                    "does",
                    "heal_uninterruptible",
                    [
                        f"Once {nm} has started healing, does hitting {F} stop the heal?",
                        f"Can a hit interrupt {nm} after the heal has started?",
                        f"If {F} is hit after {nm} starts healing, what happens to the heal?",
                    ],
                    "no: a hit does not stop it once started",
                    [
                        "no: a hit does not stop it once started",
                        "yes: any hit cancels the remaining heal",
                        "yes: a hit reverses the heal into damage",
                    ],
                )

            if m.get("clones"):
                cl = m["clones"]
                cl_ans = f"{cl['count']} copies, {cl['hp']} HP each"
                add(
                    "does",
                    "clones_count_hp",
                    [
                        f"How many copies does {nm} make, and how much HP does each have?",
                        f"{nm}: clone count and HP?",
                        f"What copies are created by {nm}?",
                    ],
                    cl_ans,
                    [
                        cl_ans,
                        "1 copy, 100 HP",
                        "3 copies, 50 HP each",
                        "2 copies, 500 HP each",
                    ],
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
                        "15 a swing, 20 running, no freeze",
                        "60 a swing, 80 running, setting you on fire",
                        "20 a swing, knocks down without freezing",
                    ],
                )

            grab_dmg = re.search(r": (\d+) if you are close, about (\d+) from a spin and throw if farther", line)
            if grab_dmg:
                g_ans = f"{grab_dmg.group(1)} up close, about {grab_dmg.group(2)} from a spin and throw if farther"
                add(
                    "does",
                    "grab_damage",
                    [
                        f"How much damage does {nm} deal?",
                        f"{nm}: damage when it catches you?",
                        f"What damage does {nm} do up close vs farther away?",
                    ],
                    g_ans,
                    [
                        g_ans,
                        "30 up close, 80 from farther away",
                        "40 at every distance",
                        "0 damage: it only holds you in place",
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
                        "works at any time into a random fighter for 150 MP",
                        "works only below 150 HP and lasts permanently",
                        "costs 150 MP every time, including turning back",
                    ],
                )

            # ---- Dimension 2: cost (MP, HP, HP threshold) ----
            add(
                "cost",
                "mp_cost",
                [
                    f"How much MP does {nm} cost?",
                    f"{nm}: MP cost?",
                    f"MP needed for {nm}?",
                ],
                m["lineMp"],
                pool_mp,
            )

            if m["hpCost"] > 0:
                add(
                    "cost",
                    "hp_cost",
                    [
                        f"How much HP does {nm} cost?",
                        f"{nm}: HP cost?",
                        f"What does {nm} cost you in HP?",
                    ],
                    m["hpCost"],
                    [10, 20, 40, 60, 80],
                )

            if m["hpBelow"] is not None:
                add(
                    "cost",
                    "hp_threshold",
                    [
                        f"Below what HP does {nm} work?",
                        f"{nm}: HP requirement?",
                        f"At what HP does {nm} become usable?",
                    ],
                    f"below {m['hpBelow']} HP",
                    ["below 100 HP", "below 150 HP", "below 200 HP", "below 250 HP", "at any HP"],
                )

            # ---- Dimension 3: timing (startup/hitTicks + duration if present) ----
            if m.get("effectTick"):
                if m["kind"] == "melee":
                    t_qs = [
                        f"How many ticks after the keys does {nm} land its first hit?",
                        f"{nm}: ticks from start to first hit?",
                        f"Ticks until {nm} hits?",
                    ]
                elif m["kind"] == "ranged":
                    t_qs = [
                        f"How many ticks after the keys does {nm} launch or hit?",
                        f"{nm}: ticks from start to launch?",
                        f"Startup ticks until {nm} comes out?",
                    ]
                else:
                    t_qs = [
                        f"How many ticks after the keys does {nm} take effect?",
                        f"{nm}: ticks from start until it takes effect?",
                        f"Startup ticks for {nm}?",
                    ]
                add("timing", "startup_ticks", t_qs, f"{m['effectTick']} ticks", pool_timing)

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

            # ---- Dimension 4: reach / range ----
            r_ans = reach_of(m)
            if r_ans is not None:
                if m["effect"] == "teleport_to_enemy":
                    r_qs = [
                        f"Where does {nm} place {F} relative to the enemy?",
                        f"{nm}: landing distance from the enemy?",
                        f"Where does {F} reappear after {nm}?",
                    ]
                else:
                    r_qs = [
                        f"How far does {nm} reach?",
                        f"{nm}: reach or range?",
                        f"What is the range of {nm}?",
                    ]
                add("reach", "reach_range", r_qs, r_ans, pool_reach)

            # ---- Dimension 5: block ----
            b_ans = block_of(m)
            if b_ans is not None:
                if b_ans == "a block takes its hit without stopping it":
                    b_qs = [
                        f"What happens to the projectile from {nm} when its hit is blocked?",
                        f"Does the projectile from {nm} keep moving after a blocked hit?",
                        f"How does a blocked hit affect the flight of the projectile from {nm}?",
                    ]
                    b_pool = [
                        "the projectile vanishes on the blocked hit",
                        "the projectile reverses and flies back at its thrower",
                        "the projectile stops in place until the block is lowered",
                    ]
                else:
                    b_qs = [
                        f"What happens when you block {nm}?",
                        f"{nm} against a block?",
                        f"Does a block stop {nm}?",
                    ]
                    b_pool = BLOCK_POOL
                add(
                    "block", "block_interaction", b_qs, b_ans, b_pool,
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

            # ---- Dimension 6: ball_class (ball class, ball clash, punch vs ball, field vs ball) ----
            bc_ans = ball_class_of(m)
            if bc_ans is not None:
                add(
                    "ball_class",
                    "ball_class",
                    [
                        f"What class of projectile or object does {nm} produce?",
                        f"{nm}: projectile class?",
                        f"In the game's ball classes, what is {nm}?",
                    ],
                    bc_ans,
                    BALL_CLASS_POOL,
                )

            clash_ans = ball_clash_of(m)
            if clash_ans is not None:
                if clash_ans in (BREAKER_CLASH, PIERCING_CLASH):
                    clash_qs = [
                        f"How does {nm} behave against normal balls, piercing balls and ball-breakers?",
                        f"What are the rules for {nm} when it meets other classes of ball?",
                        f"Describe the ball clashes of {nm}, including clashes with its own class.",
                    ]
                    clash_pool = [
                        "it vanishes on every ball collision and the other ball always flies on",
                        "it sends every ball it touches back at its thrower",
                        "it passes through all three classes without affecting any of them",
                    ]
                else:
                    clash_qs = [
                        f"Your normal ball meets {nm}. What happens?",
                        f"How does {nm} interact with an enemy normal ball?",
                        f"What happens when a normal ball clashes with {nm}?",
                    ]
                    if clash_ans == "balls pass through it":
                        clash_pool = BALL_CLASH_POOL[:-1]
                    elif clash_ans.startswith("a ball breaks the ice"):
                        clash_pool = BALL_CLASH_POOL[1:]
                    else:
                        clash_pool = BALL_CLASH_POOL
                add(
                    "ball_class",
                    "ball_clash",
                    clash_qs,
                    clash_ans,
                    clash_pool,
                )

            pvb_ans = punch_vs_ball_of(m)
            if pvb_ans is not None:
                strike = "plain non-ice punch or kick" if "plain non-ice" in line else "punch or kick"
                add(
                    "ball_class",
                    "punch_vs_ball",
                    [
                        f"What happens if your {strike} hits {nm}?",
                        f"How does {nm} react to a {strike}?",
                        f"What does a {strike} do to the object produced by {nm}?",
                    ],
                    pvb_ans,
                    PUNCH_VS_BALL_POOL,
                )

            if m.get("shield"):
                field = re.search(
                    r"A ball that flies into it is ([^,]+), except ([^,]+), which vanish in it; "
                    r"a ball-breaker (\w+); a thrown weapon is ([^.]+)\.",
                    line,
                )
                assert field, f"Unexpected force field text in {line!r}"
                returned, exceptions, breaker, thrown = field.groups()
                outcomes = [
                    ("field_vs_normal_piercing", f"a normal or piercing ball other than {exceptions}", returned),
                    ("field_vs_ball_breaker", "a ball-breaker", breaker),
                    ("field_vs_thrown_weapon", "a thrown weapon", thrown),
                ]
                for ball in exceptions.split(" and "):
                    slug = re.sub(r"[^a-z0-9 ]", "", ball.lower()).replace(" ", "_")
                    outcomes.append((f"field_vs_{slug}", ball, "vanishes"))
                for kind, incoming, answer in outcomes:
                    add(
                        "ball_class", kind,
                        [
                            f"What happens when {incoming} hits the field from {nm}?",
                            f"How does the field from {nm} interact with {incoming}?",
                            f"Outcome when {incoming} reaches the field from {nm}?",
                        ],
                        answer, FIELD_VS_POOL,
                    )

            # ---- Dimension 7: recall (mapping back to the move name) ----
            # Every special has unique keys and unique `look` within its fighter!
            add(
                "recall",
                "recall_from_keys",
                [
                    f"Which of {F}'s specials is pressed with {m['keys']}?",
                    f"{F}: which special uses {m['keys']}?",
                    f"Pressing {m['keys']} as {F} starts which special?",
                ],
                m["name"],
                f_names,
            )

            if m.get("look"):
                add(
                    "recall",
                    "recall_from_look",
                    [
                        f"{F}'s move in the state is \"{m['look']}\". Which special is that?",
                        f"When {F} {m['look']}, which special is it?",
                        f"In the fight state, {F}'s move says \"{m['look']}\". Which special is that?",
                    ],
                    m["name"],
                    f_names,
                )

            if sum(1 for x in f_specials if x["lineMp"] == m["lineMp"]) == 1:
                add(
                    "recall",
                    "recall_from_mp",
                    [
                        f"Which of {F}'s specials costs {m['lineMp']} MP?",
                        f"{F} has one special costing {m['lineMp']} MP. Which is it?",
                        f"{F} spends {m['lineMp']} MP on which special?",
                    ],
                    m["name"],
                    f_names,
                )

            # ---- Dimension 8: other uniform data-driven attributes ----
            add(
                "other",
                "keys",
                [
                    f"Which keys start {nm}?",
                    f"{nm} is pressed with which keys?",
                    f"Key input for {nm}?",
                ],
                m["keys"],
                pool_keys,
            )

            dmg_val = m["totalDamage"] if m["totalDamage"] is not None else m["damage"]
            if dmg_val:
                if m.get("ball") and m["ball"]["cls"] == "thrown" and m.get("volley"):
                    dmg_qs = [
                        f"How much damage does each projectile of {nm} deal?",
                        f"{nm}: damage per shot?",
                        f"Single-shot damage of {nm}?",
                    ]
                elif bands_of(m):
                    dmg_qs = [
                        f"What is the peak up-close damage of {nm}?",
                        f"{nm}: maximum damage at close range?",
                        f"Highest damage band of {nm}?",
                    ]
                else:
                    dmg_qs = [
                        f"How much damage does {nm} deal when it lands in full?",
                        f"{nm}: full damage?",
                        f"Damage of {nm} when all of it lands?",
                    ]
                add("other", "damage", dmg_qs, dmg_val, pool_damage)

            h_ans = hits_of(m)
            if h_ans:
                add(
                    "other",
                    "hits",
                    [
                        f"How many hits does {nm} land, and for how much each?",
                        f"{nm}: hit count and damage per hit?",
                        f"Hits and damage breakdown of {nm}?",
                    ],
                    h_ans,
                    pool_hits,
                )

            b_bands = bands_of(m)
            if b_bands:
                add(
                    "other",
                    "damage_bands",
                    [
                        f"How does the damage of {nm} change with distance?",
                        f"{nm}: damage at each distance band?",
                        f"Distance falloff bands for {nm}?",
                    ],
                    b_bands,
                    pool_bands,
                )

            if m["kind"] != "utility":
                add(
                    "other",
                    "knocks_down",
                    [
                        f"Does {nm} knock a fresh target down?",
                        f"Are you knocked down by {nm}?",
                        f"Does {nm} cause a knock-down?",
                    ],
                    "yes" if m["knocksDown"] else "no",
                    ["yes", "no"],
                )

            if m["element"] in ("fire", "ice"):
                el_ans = "sets you on fire" if m["element"] == "fire" else "freezes you"
                add(
                    "other",
                    "element",
                    [
                        f"What elemental effect does {nm} apply on hit?",
                        f"{nm}: fire or ice effect?",
                        f"Does {nm} set you on fire or freeze you?",
                    ],
                    el_ans,
                    ["sets you on fire", "freezes you", "neither fire nor ice"],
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
                        "automatically as it takes off",
                        "automatically when it touches the ground",
                    ],
                )

            if m["kind"] == "ranged" and m["form"] is None and m.get("ball") and m["ball"]["cls"] != "thrown":
                add(
                    "other",
                    "steers",
                    [
                        f"Does {nm} steer itself toward its target?",
                        f"{nm}: does the shot home in on you?",
                        f"Once fired, does {nm} turn to follow its target?",
                    ],
                    "yes" if m["homes"] else "no",
                    ["yes", "no"],
                )

            if m["bdefend"] is not None and m["damage"]:
                add(
                    "other",
                    "guard_cost",
                    [
                        f"How much does a blocked hit of {nm} add to the guard meter?",
                        f"{nm}: guard cost (bdefend)?",
                        f"Guard meter added by blocking {nm}?",
                    ],
                    m["bdefend"],
                    pool_bdefend,
                )

            if m["fall"]:
                varies = len(set(m["directFalls"]) | set(m["spawnedFalls"])) > 1
                hit = "one hit"
                if varies:
                    hit = "the initial projectile hit" if m["kind"] == "ranged" and m["form"] != "charge" else "the first hit"
                add(
                    "other",
                    "fall_value",
                    [
                        f"What fall value does {hit} of {nm} add?",
                        f"{nm}: fall value of {hit}?",
                        f"How much does {hit} of {nm} add to the fall count?",
                    ],
                    m["fall"],
                    pool_fall,
                )

            if m.get("blockedHits"):
                add(
                    "other",
                    "blocked_hits",
                    [
                        f"How many hits of {nm} land into a block?",
                        f"Blocked, how many times does {nm} connect?",
                        f"{nm} against a blocking enemy: how many hits land?",
                    ],
                    m["blockedHits"],
                    [1, 2, 3, 4, 5],
                )

            if m.get("onFrozen") in ("plain", "misses"):
                of_ans = (
                    "it misses an enemy that is already frozen"
                    if m["onFrozen"] == "misses"
                    else "it hits, but does not freeze again"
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
                        "it hits, but does not freeze again",
                        "it freezes the enemy again from the start",
                    ],
                )

            if m.get("deadzone"):
                add(
                    "other",
                    "spawn_deadzone",
                    [
                        f"At what overlapping distance does {nm} spawn past the enemy and miss?",
                        f"{nm}: point-blank spawn deadzone?",
                        f"How close must an enemy overlap for {nm} to spawn past them and miss?",
                    ],
                    f"under about {m['deadzone']} away",
                    pool_deadzone,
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


# ---------------------------------------------------------------------------
# 4. Game-Wide Rules (`group = "game_rule"`, belonging to no single special)
# ---------------------------------------------------------------------------

def generate_game_rule_facts(fighters: dict) -> list[dict]:
    """Concise, verified game-wide mechanics (zero advice, zero per-special picks)."""
    ground_guard = next(
        m["groundFire"]["guard"]
        for f in fighters.values() for m in f["specials"] if m["groundFire"]
    )
    rules_spec = [
        # --- Guard & Blocking ---
        (
            "guard",
            "guard_break_threshold",
            [
                "Each blocked hit adds its guard cost to the guard meter. Past what value does the guard break?",
                "At what guard meter threshold does a block break?",
                "Your guard breaks once the guard meter passes?",
            ],
            "30",
            ["10", "16", "20", "30", "45", "60", "100"],
        ),
        (
            "guard",
            "guard_drain",
            [
                "How fast does the guard meter drain?",
                "Guard meter cooldown rate?",
                "Each tick, the guard meter goes down by?",
            ],
            "about 1 a tick",
            ["about 1 a tick", "5 a tick", "10 a tick", "all at once after a second", "it never drains"],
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
            ["16", "30", "45", "60", "80", "100"],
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
                "it blocks the hit at half damage",
                "it resets the guard meter to 0 immediately",
                "it reflects projectiles back at the enemy",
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
                "the block stops it normally",
                "it breaks your block for 0 damage",
                "it turns you around and reflects it",
            ],
        ),
        (
            "guard",
            "blocked_damage",
            [
                "When a hit is stopped by your block from the front, how much damage do you take?",
                "Damage taken from a blocked hit while your guard holds:",
                "While a block holds, how much of a hit's damage gets through?",
            ],
            "one tenth of its damage",
            [
                "one tenth of its damage",
                "half of its damage",
                "full damage",
                "double damage",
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
            "45 (then drains 1 a tick)",
            [
                "45 (then drains 1 a tick)",
                "0 (resets completely)",
                "10 (then drains 1 a tick)",
                "100 (stays full for 2 seconds)",
            ],
        ),
        (
            "basic_attacks",
            "basic_melee_mp_cost",
            [
                "How much MP do plain melee punches, kicks, and rush attacks cost?",
                "MP cost of ordinary melee punches and kicks?",
                "What do standard melee basic attacks cost in MP?",
            ],
            "0 MP",
            ["0 MP", "15 MP", "25 MP", "50 MP", "75 MP"],
        ),
        (
            "basic_attacks",
            "basic_heavy_block",
            [
                "Can basic attacks break or go through a block?",
                "What happens when a heavy basic attack (guard cost over 30 or over 60) hits a block?",
                "Do basic attacks ever break a guard?",
            ],
            "yes: basic attacks with guard cost over 30 break a block (like every fighter's dash attack), and over 60 go through a block",
            [
                "yes: basic attacks with guard cost over 30 break a block (like every fighter's dash attack), and over 60 go through a block",
                "no: only specials costing MP can break a block",
                "no: every basic attack is always stopped by a block",
                "every basic punch goes straight through a block",
            ],
        ),
        # --- Fall, Dizzy, Knockdown, Throw & Flip ---
        (
            "fall",
            "fall_stagger_threshold",
            [
                "An ordinary hit on a fighter on the ground raises the fall count to at most 40. Past what count does the fighter stagger?",
                "What is the lower fall threshold for a stagger from an ordinary hit on a fighter on the ground?",
                "For an ordinary hit on a fighter on the ground, what fall count must it exceed to cause a stagger short of dizzy?",
            ],
            "20",
            ["10", "20", "30", "40", "50", "60", "80"],
        ),
        (
            "fall",
            "fall_dizzy_threshold",
            [
                "An ordinary hit on a fighter on the ground leaves the fall meter at 60 or less. Past what count does the fighter go dizzy?",
                "What is the lower fall threshold for the dance of pain from an ordinary hit on a fighter on the ground?",
                "For an ordinary hit on a fighter on the ground, what fall count must it exceed to cause dizzy short of a knockdown?",
            ],
            "40",
            ["10", "20", "30", "40", "50", "60", "80"],
        ),
        (
            "fall",
            "fall_knockdown_threshold",
            [
                "For an ordinary hit on a fighter on the ground, past what fall count does knockdown occur?",
                "What is the knockdown threshold for an ordinary hit on a fighter on the ground?",
                "An ordinary hit on a fighter on the ground causes a knockdown once the resulting fall count passes what value?",
            ],
            "60",
            ["20", "30", "40", "50", "60", "80", "100"],
        ),
        (
            "fall",
            "fall_default_value",
            [
                "A hit whose data sets no fall value adds how much to the fall count?",
                "Default fall value when a hit has none set?",
                "No fall value set counts as what fall?",
            ],
            "20",
            ["0", "1", "10", "20", "40", "60"],
        ),
        (
            "fall",
            "dizzy_fall_meter",
            [
                "When a fighter goes dizzy (dance of pain), what is its fall count set to, and how fast does it drain?",
                "Dizzy start fall count and drain rate?",
                "In the dance of pain, what happens to the fall meter?",
            ],
            "set to 60, draining 1 a tick",
            [
                "set to 60, draining 1 a tick",
                "set to 40, draining 2 a tick",
                "reset to 0 and stays at 0",
                "set to 100 and never drains",
            ],
        ),
        (
            "fall",
            "dizzy_duration",
            [
                "How long does the dance of pain (dizzy) last?",
                "Duration of the dizzy state?",
                "A dizzy fighter stays in the dance of pain for how many ticks?",
            ],
            "28 ticks",
            ["7 ticks", "14 ticks", "28 ticks", "45 ticks", "60 ticks", "90 ticks"],
        ),
        (
            "fall",
            "dizzy_knockdown_rule",
            [
                "When does a hit on a dizzy fighter knock it down?",
                "Dizzy knockdown rule: which hit knocks a dizzy fighter down?",
                "On a dizzy target, a hit causes a knockdown when?",
            ],
            "when the hit's fall value is greater than the ticks spent in dizzy",
            [
                "when the hit's fall value is greater than the ticks spent in dizzy",
                "always, regardless of fall value",
                "never: dizzy fighters cannot be knocked down",
                "only when the hit deals over 50 damage",
            ],
        ),
        (
            "fall",
            "throw_landing_damage",
            [
                "How much HP does a thrown fighter lose on landing if it does not flip, and what saves it?",
                "Throw landing damage and how to avoid it:",
                "What does pressing Jump while falling from a throw save you?",
            ],
            "30 HP on landing, saved by pressing Jump to flip upright",
            [
                "30 HP on landing, saved by pressing Jump to flip upright",
                "0 HP: throws deal no landing damage",
                "60 HP on landing, saved by holding Defend",
                "20 HP on landing, which cannot be flipped",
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
                "half of the hit's damage",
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
                "yes: it takes normal damage in mid-air",
                "yes: it takes double damage while flipping",
                "only projectiles can hit a flipping fighter",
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
            ["10 ticks", "20 ticks", "24 ticks", "30 ticks", "60 ticks"],
        ),
        # --- MP Refill & Unaffordable Specials ---
        (
            "mp",
            "mp_cap",
            [
                "What is the maximum MP a fighter can hold?",
                "MP bar cap?",
                "Full MP is how much?",
            ],
            "500",
            ["100", "250", "300", "400", "500", "1000"],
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
                "faster at higher HP: 50 MP/s when full and 10 MP/s when low",
                "constant 25 MP per second at every HP",
                "MP only refills while blocking or standing still",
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
                "5 MP/s at 401-500 HP, 25 MP/s at 1-100 HP",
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
            # The game's own rule (px.js combo check, lf2-s3 Q2), not the harness's wait (the user, 2026-11-29). Only for a
            # special with a cost to start: one whose MP is taken as it plays (a negative cost) starts short (lf2-s4).
            "the special does not start and no MP is taken: the game starts a special only when you have its MP",
            [
                "the special does not start and no MP is taken: the game starts a special only when you have its MP",
                "it starts anyway and leaves your MP below zero",
                "it fires the special at reduced damage using whatever MP you have",
                "it drains your HP instead of MP",
            ],
        ),
        # A move whose MP is taken as it plays (a negative frame cost entered by `next`, no `hit_d`: Henry's and
        # Hunter's arrows, Rudolf's first star; Louis's run and dash attacks, debited the same way when started) works short and leaves the bar at 0; px.js
        # (byte ~859354) debits it when there is enough and clamps at 0 when not (the user, 2026-11-30).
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
                "it does not start and no MP is taken",
                "it comes out and your MP goes to -7",
                "it comes out at reduced damage",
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
                "it comes out and takes nothing, since it works without MP",
                "it comes out and takes all 30",
                "it does not start until you have more MP",
            ],
        ),
        # --- Point-blank overlapping ball rule ---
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
                "it deals double damage at point blank",
                "it reflects back and hits the caster",
                "it turns into a melee punch automatically",
            ],
        ),
        # --- Ball Class Interactions ---
        (
            "ball_rules",
            "ball_normal_vs_normal",
            [
                "Two ordinary normal balls (state 3000) meet in the air. What happens?",
                "Normal ball vs normal ball:",
                "When your normal ball collides with an enemy normal ball:",
            ],
            "both wipe each other out",
            [
                "both wipe each other out",
                "both pass straight through each other",
                "the higher-damage ball always carries on",
                "both reverse direction and fly back",
            ],
        ),
        (
            "ball_rules",
            "ball_piercing_vs_normal",
            [
                "A piercing ball (state 3006) meets a normal ball (state 3000). What happens?",
                "Piercing ball vs normal ball:",
                "When a piercing ball hits an enemy normal ball:",
            ],
            "the piercing ball wipes out the normal ball and carries on",
            [
                "the piercing ball wipes out the normal ball and carries on",
                "both wipe each other out",
                "the normal ball reflects the piercing ball",
                "they pass through each other untouched",
            ],
        ),
        (
            "ball_rules",
            "ball_breaker_vs_all",
            [
                "A ball-breaker (state 3005) meets a normal ball or a piercing ball. What happens?",
                "Ball-breaker vs normal or piercing ball:",
                "When a ball-breaker collides with a normal or piercing ball:",
            ],
            "the ball-breaker wipes out the other ball and carries on",
            [
                "the ball-breaker wipes out the other ball and carries on",
                "a piercing ball stops a ball-breaker",
                "a normal ball sends the ball-breaker back",
                "they pass through each other",
            ],
        ),
        (
            "ball_rules",
            "ball_breaker_vs_ball_breaker",
            [
                "What happens when two ball-breakers meet?",
                "How do two colliding ball-breakers affect each other?",
                "Two ball-breakers collide in flight. What is the result?",
            ],
            "both vanish",
            ["both vanish", "both carry on", "only the one with less damage vanishes", "both turn back at their throwers"],
        ),
        (
            "ball_rules",
            "ball_piercing_vs_piercing",
            [
                "What happens when two piercing balls meet?",
                "How do two colliding piercing balls affect each other?",
                "Two piercing balls collide in flight. What is the result?",
            ],
            "both vanish",
            ["both vanish", "both carry on", "only the one with less damage vanishes", "both turn back at their throwers"],
        ),
        (
            "ball_rules",
            "ball_punch_vs_normal",
            [
                "A plain punch hits a normal ball that can rebound. What happens?",
                "How does an ordinary kick affect a rebound-capable normal ball?",
                "What happens to a normal ball with a rebound when a plain strike touches it?",
            ],
            "it sends the ball back at its thrower",
            [
                "it sends the ball back at its thrower",
                "the punch does nothing and the ball hits you",
                "the ball splits into two normal balls",
                "the ball passes straight through your body",
            ],
        ),
        (
            "ball_rules",
            "ball_punch_vs_piercing_breaker",
            [
                "A fighter's punch or kick meets a piercing ball or a ball-breaker. What happens?",
                "Can a punch or kick send back a piercing ball or ball-breaker?",
                "Punch or kick vs piercing ball or ball-breaker:",
            ],
            "the strike does not send it back",
            [
                "the strike does not send it back",
                "it sends the ball flying back at its owner",
                "the strike destroys the ball",
                "the strike makes the ball fall harmless to the ground",
            ],
        ),
        (
            "ball_rules",
            "ball_fire_vs_normal",
            [
                "A fire flame (state 18) meets an enemy normal ball. What happens?",
                "Fire vs normal ball:",
                "When a normal ball flies into a fire attack:",
            ],
            "the fire burns away the normal ball (it vanishes), and nothing can hit the fire",
            [
                "the fire burns away the normal ball (it vanishes), and nothing can hit the fire",
                "the normal ball puts out the fire and carries on",
                "the fire reflects the normal ball back at its owner",
                "they pass through each other untouched",
            ],
        ),
        (
            "ball_rules",
            "ball_ice_vs_normal_fire",
            [
                "What happens when an ice ball meets Davis's ball compared with Firen's ball?",
                "How does an ice ball clash with Davis's ball and with Firen's ball?",
                "What is the difference between an ice ball hitting Davis's ball and one hitting Firen's ball?",
            ],
            "Davis's ball turns to ice and flies back at Davis while the original ice ball flies on; Firen's ball and the ice ball wipe each other out",
            [
                "Davis's ball turns to ice and flies back at Davis while the original ice ball vanishes; both balls carry on against Firen's ball",
                "Firen's ball turns to ice while Davis's ball trades with the ice ball",
                "it destroys both types of ball and flies on without turning either into ice",
            ],
        ),
        # --- Ground fire & burning ---
        (
            "ground_fire",
            "ground_fire_standing",
            [
                "What happens to a guard held in ground fire while the fire run keeps hitting it?",
                "What happens if the fire run repeatedly hits a fighter blocking in the ground fire?",
                "Why can a fighter end up burning if it stays on block in the run's ground fire and the run hits it?",
            ],
            f"{ground_block_of(ground_guard)}, but the combined hits break the guard and the fire burns the fighter",
            [
                "ground fire drains MP instead of adding guard, so only MP can run out",
                "ground fire clears the guard meter each time it touches the block",
                "the ground fire burns through a block on the first touch, before the guard breaks",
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
                "it stands in place dizzy for 28 ticks",
                "it keeps acting normally while losing 1 HP a tick",
                "it is frozen solid in place",
            ],
        ),
        # --- Universal Combat States ---
        (
            "combat_states",
            "lying_unhittable",
            [
                "Can a fighter lying on the ground after a knockdown be hit?",
                "Hitting an enemy that is lying down:",
                "Is a knocked-down fighter hittable while lying on the floor?",
            ],
            "no: nothing can hit it until it gets up (it lies for about 31 ticks)",
            [
                "no: nothing can hit it until it gets up (it lies for about 31 ticks)",
                "yes: any melee or ball hits it on the floor",
                "yes: it takes double damage while lying down",
                "only ranged specials can hit a lying fighter",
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
            "each hit needs fall over 40, except kind 10 and 11 lift boxes",
            [
                "all hits pass the fall check once the fighter is airborne",
                "the move's combined fall must exceed 40, then every hit in it can touch",
                "every hit needs fall of at least 40, including lift boxes",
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
                "it can block from the front but cannot attack",
                "it can roll or jump away at any time",
                "it can still cast specials that cost MP",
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
                "it can block while drinking and finishes the bottle after",
                "a hit does not stop the drink once it starts",
                "drinking makes the fighter invulnerable until empty",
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
                "milk gives 3 MP a tick and no HP; beer gives 4 HP every 5 ticks",
                "both milk and beer restore 100 HP instantly",
                "milk gives 10 HP a tick; beer gives 10 MP a tick",
            ],
        ),
        (
            "combat_states",
            "neck_hold_timings",
            [
                "About when does a fighter get back up if the neck hold ends after a punch and drops it beside the holder?",
                "How long is the get-up after the last hold punch drops the target?",
                "After a neck hold ends with the target falling beside the holder, about how long until it stands?",
            ],
            "about 38 ticks",
            ["about 10 ticks", "about 20 ticks", "about 38 ticks", "about 55 ticks"],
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

    # Uniform per-fighter basic heavy attacks line directly from live enemykit.mjs
    bg_pool = sorted({fighters[f]["basicGuardLine"] for f in TAUGHT if fighters[f]["basicGuardLine"]})
    bg_pool.append("None of its basic attacks break or go through a block.")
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
                "pool": bg_pool,
            }
        )

    return facts


# ---------------------------------------------------------------------------
# Part 2 facts
# ---------------------------------------------------------------------------

FOLLOW_KEYS = {
    "a": "Attack", "j": "Jump", "d": "Defend",
    "Fa": "Defend, Forward, Attack", "Fj": "Defend, Forward, Jump",
    "Da": "Defend, Down, Attack", "Dj": "Defend, Down, Jump",
    "Ua": "Defend, Up, Attack", "Uj": "Defend, Up, Jump",
    "ja": "Defend, Jump, Attack",
}


# These phases identify recovery or distinguish two outcomes for the same input.
FOLLOW_UP_PHASES = {
    ("Henry", 84): "jump attack recovery",
    ("Woody", 78): "run attack recovery after the 25-damage strike",
    ("Woody", 88): "run attack recovery after the 35-damage strike",
    ("Deep", 267): "rising phase of jump sword",
    ("Deep", 276): "pre-jump phase of jump sword",
}
FOLLOW_UP_MOVE_NAMES = {
    "catching": "neck hold", "crouch": "landing crouch",
    "crouch2": "crouch after a flip", "rowing": "flip",
}


def falling_body_answer(move: dict) -> tuple[str, list[str]]:
    present = "all of its hits have enough fall to touch the falling body"
    absent = "it has hits, but none can touch the falling body"
    no_hit = "it has no hitboxes that affect fighters"
    pooled = "its hits must pool their fall before any can touch"
    if move["lifts"]:
        return "its lift boxes can touch because kinds 10 and 11 skip the fall gate", [absent, no_hit, pooled]
    falls = sorted(set(move["directFalls"]) | set(move["spawnedFalls"]))
    strong = [fall for fall in falls if fall > 40]
    if not falls:
        return no_hit, ["the first hit can touch", absent, pooled]
    if not strong:
        return absent, [present, no_hit, pooled]
    if strong == falls:
        return present, [absent, no_hit, pooled]
    each = move["hitFalls"]
    if not move["spawnedFalls"] and sorted(set(each)) == falls and [i for i, fall in enumerate(each) if fall > 40] == [len(each) - 1]:
        answer = f"only the last hit can touch (falls {', '.join(map(str, each))} in order)"
    else:
        answer = f"only hits with fall {' or '.join(map(str, strong))} can touch"
    return answer, [present, absent, pooled]


def generate_part2_facts(fighters: dict) -> list[dict]:
    facts: list[dict] = []

    def add(kind: str, fighter: str, move: str, qs: list[str], ans: str, wrong: list[str]) -> None:
        assert len(set(wrong)) >= 2 and ans not in wrong, (kind, fighter, move)
        facts.append({
            "group": "game_rule", "dim": "game_rule", "F": fighter, "move": move,
            "kind": kind, "qs": qs, "ans": ans, "pool": wrong,
        })

    def rule(kind: str, move: str, qs: list[str], ans: str, wrong: list[str]) -> None:
        add(kind, "rules", move, qs, ans, wrong)

    ice_fighter, ice_ball = next(
        (f, m) for f, data in fighters.items() for m in data["specials"] if (m["ball"] or {}).get("ice")
    )
    turns = re.search(r"if yours is (.*?), yours turns to ice", ice_ball["line"])
    assert turns, f"Unexpected ice ball text in {ice_ball['line']!r}"
    ice_example = f"{turns[1].split(',')[0]} ball"
    # The ice-ball and ice-strike conversions share the same target IDs (engine-proofs B6, M3).
    ice_homing_balls = [
        f"{f}'s {m['name'].replace('_', ' ')}" for f, data in fighters.items() for m in data["specials"]
        if m["homes"] and (m["ball"] or {}).get("cls") == "normal" and f"{f}'s" in turns[1]
    ]

    for fighter, data in fighters.items():
        destinations = list(dict.fromkeys(link["name"] for link in data["followUps"]))
        other_entries = [m["name"] for m in [*data["specials"], *data["basics"]]]
        for link in data["followUps"]:
            key = FOLLOW_KEYS[link["key"]]
            source = link["source"]
            phase = FOLLOW_UP_PHASES.get(
                (fighter, link["frame"]), FOLLOW_UP_MOVE_NAMES.get(source, source.replace("_", " ")),
            )
            target = f"then_{link['name']}"
            move = f"{source}_{link['frame']}_{link['key']}_{link['to']}"
            wrong = [f"then_{name}" for name in destinations if name != link["name"]]
            if len(wrong) < 3:
                wrong = list(dict.fromkeys([
                    *wrong, *(f"then_{name}" for name in other_entries if name != link["name"]),
                ]))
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
            ], "a roll", ["a dash", "a standing block", "a plain attack"])
            add("landing_crouch", fighter, "dash", [
                f"What does Jump with no direction start in {landing} while sideways speed remains?",
                f"{fighter} still has sideways speed in the crouch after a jump or flip. What does Jump alone start?",
                f"In {landing}, what happens if {fighter} presses Jump alone while still drifting sideways?",
            ], "a dash", ["a roll", "a plain vertical jump", "it waits in the crouch until it stops moving"])
            add("landing_crouch", fighter, "steer_dash", [
                f"How does Up or Down affect {fighter}'s dash from the crouch after a jump or flip?",
                f"What does {fighter} change by holding Up or Down while doing a landing dash?",
                f"During {fighter}'s dash out of the landing crouch, what does Up or Down control?",
            ], "it steers the dash along the lanes", [
                "it reverses the dash along the same lane", "it turns the dash into a roll", "it changes the facing without moving across lanes",
            ])
            add("landing_crouch", fighter, "turn_dash", [
                f"What can Left or Right change during {fighter}'s dash out of the landing crouch?",
                f"After dashing out of a jump or flip landing, what can {fighter} do with Left or Right?",
                f"What does pressing Left or Right during {fighter}'s landing dash do to the fighter?",
            ], "it can turn the fighter to face the other way", [
                "it moves the dash into another lane without turning the fighter", "it puts the fighter on block", "it triggers a dash attack by itself",
            ])
            add("landing_crouch", fighter, "attack", [
                f"What does Attack on its own start in {landing}?",
                f"Does {fighter} start an attack by pressing Attack alone in the crouch after a jump or flip?",
                f"While {fighter} is still in {landing}, what does Attack by itself do?",
            ], "it starts nothing in that crouch", ["a roll", "a standing attack", "a dash attack"])

        hold = data["hold"]
        if "punch_held" in hold:
            punch = re.search(r"(\d+) a punch, about (\d+) ticks each", hold["punch_held"])
            assert punch, f"Unexpected hold punch text for {fighter}"
            damage, spacing = map(int, punch.groups())
            add("hold_components", fighter, "punch_damage", [
                f"How much damage does one punch deal in {fighter}'s neck hold?",
                f"What is the damage of a single punch while {fighter} holds an enemy?",
                f"An enemy is in {fighter}'s neck hold. How much damage does the next punch itself deal?",
            ], f"{damage} damage", [f"{damage + offset} damage" for offset in (-5, 5, 15)])
            add("hold_components", fighter, "punch_spacing", [
                f"About how many ticks does one punch take in {fighter}'s neck hold?",
                f"About how long until another hold punch can start after {fighter} starts one?",
                f"What is the approximate spacing of {fighter}'s consecutive neck-hold punches?",
            ], f"about {spacing} ticks", [f"about {spacing + offset} ticks" for offset in (-4, 4, 8)])
        if "throw_forward" in hold:
            throw = re.search(r"It takes (\d+) on landing", hold["throw_forward"])
            assert throw, f"Unexpected hold throw text for {fighter}"
            damage = int(throw[1])
            add("hold_components", fighter, "throw_landing_damage", [
                f"How much damage does the held fighter take on landing from {fighter}'s neck throw?",
                f"What damage does landing from {fighter}'s neck-hold throw itself deal?",
                f"{fighter} throws the held fighter. How much damage does just the landing deal?",
            ], f"{damage} damage", [f"{damage + offset} damage" for offset in (-15, -10, 10)])

        reflect_text = "Its strike sends a normal ball it touches back at the thrower."
        reflect_wrong = ["It destroys the ball.", "It leaves the ball's flight unchanged.", "It stops the ball in midair."]
        add("ball_reflect", fighter, "held_weapon_swing", [
            f"What does {fighter}'s swing with a held weapon do to a rebound-capable normal ball it touches?",
            f"How does a rebound-capable normal ball react when {fighter}'s held weapon hits it during a swing?",
            f"{fighter} swings a held weapon into a normal ball that can rebound. Where does the ball go?",
        ], "Its swing sends a normal ball it touches back at the thrower.", reflect_wrong)
        if fighter == ice_fighter:
            for ball in [ice_example, *ice_homing_balls]:
                slug = re.sub(r"[^a-z0-9 ]", "", ball.lower().replace("_", " ")).replace(" ", "_")
                add("ball_reflect", fighter, f"ice_punch_{slug}", [
                    f"What happens to {ball} when {fighter}'s plain punch touches it?",
                    f"How does {fighter}'s punch change {ball} on contact?",
                    f"Where does {ball} go after {fighter} punches it?",
                ], "it turns to ice and flies back at the thrower", [
                    "it flies back in its original form", "it vanishes", "it keeps flying without changing type or side",
                ])

        basics = {m["name"]: m for m in reversed(data["basics"])}
        for m in [*data["specials"], *basics.values()]:
            name = m["name"]
            move = f"{fighter}'s {name}"
            answer, wrong = falling_body_answer(m)
            add("falling_body_hit", fighter, name, [
                f"Which hits of {move} can touch an enemy falling after a hit, while it still has a body box?",
                f"Which hits from {move} pass the fall gate on a falling body (state 12)?",
                f"An enemy is falling after a hit and its body box is still up. Which hits of {move} can touch it?",
            ], answer, wrong)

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
                    "Up and Down cannot move it across lanes during that part of the move",
                    f"{walk + speed:g} per tick along the lanes, compared with {walk:g} walking",
                    f"{speed * 2:g} per tick along the lanes, compared with {walk:g} walking",
                ])

            if (m.get("weapon") or {}).get("freezes"):
                for i, ball in enumerate([ice_example, *ice_homing_balls]):
                    add("ball_reflect", fighter, f"{name}_swing_{i}", [
                        f"What does a swing of the ice weapon made by {move} do to {ball}?",
                        f"If the ice sword from {move} swings into {ball}, what happens to the ball?",
                        f"Where does {ball} go when a swing with the ice sword from {move} hits it?",
                    ], "Its swing sends a normal ball it touches back at the thrower, turned to ice.", [
                        "It sends the ball back in its original form.", "It destroys the ball.", "It leaves the ball frozen in place.",
                    ])
            if m["reflect"] or m["burnsBall"]:
                reflect_answer = reflect_text if m["reflect"] else "It destroys the ball."
                add("ball_reflect", fighter, name, [
                    f"What does {move}'s own strike do to a rebound-capable normal ball it touches?",
                    f"How does a rebound-capable normal ball react when the fighter's strike in {move} touches it?",
                    f"A normal ball that can rebound meets the fighter's strike during {move}. What happens to it?",
                ], reflect_answer, [option for option in [reflect_text, *reflect_wrong] if option != reflect_answer])
            elif name == "punch" and m["kind"] == "ranged":
                add("ball_reflect", fighter, name, [
                    f"Does {fighter}'s unarmed standing Attack send a normal ball back with a strike?",
                    f"Why does {fighter}'s plain Attack lack the normal-ball rebound of a punch?",
                    f"How does {fighter}'s standing Attack differ from a fist that can send a normal ball back?",
                ], "it fires a projectile instead of striking with a fist", [
                    "it is a fist strike that sends the ball back", "it swings an ice sword", "it is a kick that sends the ball back",
                ])

    rule("falling_body_hit", "burning_body", [
        "What fall gate applies to a hit touching a burning fighter's body (state 18)?",
        "Does an airborne burning fighter use the same fall-over-40 gate as a fighter falling from a knockdown?",
        "How much fall must a hit have to pass a fall gate on a burning body?",
    ], "there is no fall gate on a burning body", [
        "each hit needs fall over 40", "each hit needs fall over 60", "only hits with fall exactly 40 can touch",
    ])
    rule("fall_meter", "add", [
        "What does an ordinary landed hit add to the fall meter when its fall value is nonzero or unset?",
        "How does a landed hit's fall value determine what it adds to the meter, including when fall is zero?",
        "How much fall does a landed hit add when it has a nonzero fall value, and how much when it has none set?",
    ], "it adds the hit's fall value if nonzero, or 20 if fall is unset (0)", [
        "it adds the hit's fall value even when it is 0", "it adds the hit's HP damage", "it adds a fixed 20 per hit",
    ])
    rule("fall_meter", "dizzy", [
        "An ordinary hit on a fighter on the ground brings the fall meter over 40 but no higher than 60. What reaction follows?",
        "What is the reaction to an ordinary hit on a fighter on the ground when the resulting fall totals 41 to 60?",
        "What state follows an ordinary hit on a fighter on the ground if the fall meter ends up over 40 and at most 60?",
    ], "the fighter goes dizzy", ["the fighter is knocked down", "the fighter's guard automatically breaks", "the fighter keeps moving without a reaction"])
    rule("fall_meter", "knockdown", [
        "An ordinary hit on a fighter on the ground brings the fall meter past 60. What reaction follows?",
        "What is the reaction to an ordinary hit on a fighter on the ground when the resulting fall exceeds 60?",
        "What state follows an ordinary hit on a fighter on the ground if the fall meter ends up over 60?",
    ], "the fighter is knocked down", ["the fighter goes dizzy", "the fighter automatically rolls", "the fighter keeps moving without a reaction"])
    rule("fall_meter", "decay", [
        "How quickly does the fall meter drain between hits on ticks when it updates?",
        "What is the fall meter's decay per tick?",
        "How much fall leaves the meter on a tick of decay?",
    ], "1 per tick", ["2 per tick", "5 per tick", "it only resets when another hit lands"])
    rule("fall_meter", "dizzy_reset", [
        "What does the fall meter get set to when a fighter enters dizzy?",
        "What fall count does the dance of pain start with?",
        "When a hit puts a fighter into dizzy, to what value does the fall meter jump?",
    ], "60", ["0", "40", "100"])
    rule("hold_components", "usual_final_punch", [
        "At the harness's usual punch timing, which punch is followed by release from a neck hold?",
        "How many consecutive punches usually fit before the grip releases at the harness's timing?",
        "Which punch normally comes just before the neck hold releases at the harness's usual spacing?",
    ], "the fifth punch", ["the third punch", "the fourth punch", "the sixth punch"])
    rule("hold_components", "grip_release", [
        "What actually determines when repeated punches release a neck hold?",
        "Why can a different number of punches fit in the neck hold at different press timings?",
        "When does the game release the target in the idle neck grip?",
    ], "the grip releases once its timer goes below zero on the idle grip frame", [
        "the grip releases every time the fifth punch connects", "the grip releases when the punch button is let go",
        "the grip releases when the target's guard meter fills",
    ])
    rule("ball_reflect", "homing_ball", [
        "Does an ordinary non-ice punch send a homing normal ball back at its thrower?",
        "Can a homing normal ball rebound toward its thrower from a plain non-ice strike?",
        "What happens to the flight of a homing normal ball when a plain non-ice punch touches it?",
    ], "it does not rebound back at its thrower", [
        "it turns and flies straight back at the thrower", "it splits into two balls that fly back",
        "it turns into a piercing ball and flies back",
    ])
    rule("ball_reflect", "piercing_ball", [
        "What does a plain strike do to a piercing ball it touches?",
        "Can a held weapon's swing send a piercing ball back?",
        "How does a piercing ball react to a melee strike that would reflect a normal ball?",
    ], "the strike does not send it back", ["it flies back at its thrower", "the strike destroys it", "the strike splits it into two normal balls"])
    rule("ball_reflect", "ball_breaker", [
        "What does a plain strike do to a ball-breaker it touches?",
        "Can a held weapon's swing send a ball-breaker back?",
        "How does a ball-breaker react to a melee strike that would reflect a normal ball?",
    ], "the strike does not send it back", ["it flies back at its thrower", "the strike destroys it", "the strike splits it into two normal balls"])
    return facts


# ---------------------------------------------------------------------------
# 5. Row Materialization (train/test split, dedup, state_reading quizzes)
# ---------------------------------------------------------------------------

def make_option_set(ans: str, pool: list[str], seed: int) -> list[str]:
    rng = random.Random(seed)
    others = list(dict.fromkeys(x for x in pool if x != ans))
    picked = rng.sample(others, min(3, len(others))) if others else []
    opts = [ans] + picked
    rng.shuffle(opts)
    return opts


def materialize_fact_rows(facts: list[dict]) -> list[dict]:
    rows: list[dict] = []
    for idx, f in enumerate(facts):
        qs = f["qs"]
        assert len(qs) >= 2, f"Fact needs >= 2 wordings for train/test split: {f}"
        last_w = len(qs) - 1

        # Train wordings (0 .. last_w - 1)
        seen_train: set[tuple[str, frozenset[str]]] = set()
        for w in range(last_w):
            v_emitted = 0
            for attempt in range(TRAIN_VARIANTS * 4):
                if v_emitted >= TRAIN_VARIANTS:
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

        # Held-back test wording (last_w)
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


def materialize_state_reading_rows(samples: dict, fighters: dict) -> tuple[list[dict], dict]:
    """Build clean state-reading `price` and `recall` rows with held-out games & wordings."""
    rows: list[dict] = []
    stats = {
        "price_logged": 0,
        "price_synth": 0,
        "recall_logged": 0,
        "recall_synth": 0,
        "price_per_fighter": {},
        "recall_per_fighter": {},
    }

    # Unique special move-list lines owned by exactly 1 fighter (for recall)
    line_owners: dict[str, set[str]] = defaultdict(set)
    for f in TAUGHT:
        for line in fighters[f]["specialLines"]:
            line_owners[line].add(f)
    unique_lines = {
        f: [line for line in fighters[f]["specialLines"] if len(line_owners[line]) == 1]
        for f in TAUGHT
    }

    # --- 1. MP payability (`price`) ---
    for f in TAUGHT:
        f_samples = samples["price"][f]
        # Order by run so train (first 16) and test (last 4) come from distinct games where possible
        logged_n = sum(1 for s in f_samples if s["source"] == "logged")
        synth_n = len(f_samples) - logged_n
        stats["price_logged"] += logged_n
        stats["price_synth"] += synth_n
        stats["price_per_fighter"][f] = {"logged": logged_n, "synthesized": synth_n}

        for i, s in enumerate(f_samples):
            split = "train" if i < STATE_TRAIN_PER_FIGHTER else "test"
            flip = (i % 2) == 1  # balanced: half positive (can pay), half negative (cannot pay)
            rng = random.Random(stable_seed("price", f, s["run"], s["tick"], i))

            if flip:
                ans = rng.choice(s["cant"])
                distractors = rng.sample(s["pay"], min(3, len(s["pay"])))
                instr = PRICE_NEG_TEST if split == "test" else PRICE_NEG_TRAIN[(i // 2) % len(PRICE_NEG_TRAIN)]
            else:
                ans = rng.choice(s["pay"])
                distractors = rng.sample(s["cant"], min(3, len(s["cant"])))
                instr = PRICE_POS_TEST if split == "test" else PRICE_POS_TRAIN[(i // 2) % len(PRICE_POS_TRAIN)]

            opts = [ans] + distractors
            rng.shuffle(opts)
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

    # --- 2. Enemy move recall (`recall`) ---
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
            split = "train" if i < STATE_TRAIN_PER_FIGHTER else "test"
            rng = random.Random(stable_seed("recall", f, s["run"], s["tick"], i))
            ans = own_lines[i % len(own_lines)]  # cycles evenly over all of f's specials
            distractors = rng.sample(other_lines, 3)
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


# ---------------------------------------------------------------------------
# 6. Verification & Assertions
# ---------------------------------------------------------------------------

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
        assert r["group"] in {"special", "game_rule", "state_reading"}
        assert r["split"] in {"train", "test"}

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

        # Check forbidden advice/prescription strings
        blob = q["instructions"] + " || " + " || ".join(opts.keys())
        assert not re.search(r"\bframes?\s+\d", blob, flags=re.IGNORECASE), f"Frame number in {r['id']}: {blob}"
        for pat in FORBIDDEN_ADVICE_PATTERNS:
            assert not re.search(pat, blob, flags=re.IGNORECASE), f"Forbidden advice pattern {pat!r} in {r['id']}: {blob}"

        # State cleanliness check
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

    # Assert zero train/test wording overlap for every fact
    for fkey, test_qs in test_instr_by_fact.items():
        overlap = test_qs & train_instr_by_fact.get(fkey, set())
        assert not overlap, f"Train/test wording overlap for {fkey}: {overlap}"

    # Assert zero train/test run overlap for state_reading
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

    # Verify every special of every taught fighter has core coverage
    by_sp = defaultdict(set)
    for r in rows:
        if r["group"] == "special":
            by_sp[(r["character"], r["move"])].add(r["kind"])
    for f in TAUGHT:
        for m in fighters[f]["specials"]:
            kinds = by_sp[(f, m["name"])]
            for req in ("what_it_does", "mp_cost", "startup_ticks", "recall_from_keys", "recall_from_look"):
                assert req in kinds, f"Missing {req} for {f}'s {m['name']} (has {kinds})"


# ---------------------------------------------------------------------------
# 7. Coverage Table & Thin Move-List Lines Audit
# ---------------------------------------------------------------------------

def audit_move_line(F: str, m: dict) -> list[tuple[str, str, str]]:
    """Return list of (dimension, status, detail) for every dimension missing or thin in enemykit.mjs's move-list line."""
    line = m["line"]
    findings: list[tuple[str, str, str]] = []

    # 1. Cost check
    if m["hpCost"] > 0 and f"{m['hpCost']} HP" not in line:
        findings.append(("cost", "REAL_GAP", f"enemykit line omits hpCost={m['hpCost']} HP (covered via profile.moves.hpCost)"))

    # 2. Timing check (in move-list line itself)
    has_startup_in_line = bool(re.search(r"landing \d+ ticks after it starts", line))
    has_dur_in_line = bool(re.search(r"(?:for|over) about \d+ ticks|in the next \d+ ticks", line))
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

    # 3. Reach / range check
    has_reach_in_line = bool(
        re.search(r"reaching about|within about|up to about \d+ away|teleports to about|charges forward", line)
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

    # 4. Block check
    if block_of(m) is None:
        if m["effect"] in ("lift", "grab"):
            findings.append((
                "block",
                "REAL_GAP",
                f"offensive utility ({m['effect']}) — enemykit line omits whether a block stops it (kind 10/11 lift & kind 3 grab bypass kind-0 block)",
            ))
        else:
            extra = " (though weapon dash swing has bdefend=60)" if m.get("weapon") else ""
            findings.append(("block", "N/A", f"non-attack utility{extra}"))

    # 5. Ball class check
    if ball_class_of(m) is None and not m.get("shield"):
        if m["form"] == "charge":
            findings.append((
                "ball_class",
                "REAL_GAP",
                "enemykit line omits charge body-fire vs ball interaction (fire effect 2 destroys normal balls; ground fire effect 20 ignores balls)",
            ))
        else:
            findings.append(("ball_class", "N/A", f"{m['kind']} move spawns no projectile or field"))

    # 6. Utility/mechanics thin-description checks (data-driven on effect/fields)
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


def print_coverage_and_audit(
    fighters: dict,
    special_facts: list[dict],
    rule_facts: list[dict],
    rows: list[dict],
    sample_stats: dict,
) -> None:
    # Index facts and rows by (F, move, dim)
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

    header = (
        f"{'Fighter':<8} {'Special':<16} {'MP':>4} | "
        + " ".join(f"{d[:6]:>6}" for d in CORE_DIMS)
        + " | {'Facts':>5} {'Rows':>5}"
    )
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

    # Group & split summary
    by_grp_split = Counter((r["group"], r["split"]) for r in rows)
    by_kind = Counter((r["group"], r["kind"], r["split"]) for r in rows)
    by_fighter = Counter((r["character"], r["split"]) for r in rows)
    print("\nGROUP & SPLIT SUMMARY:")
    for g in ("special", "game_rule", "state_reading"):
        tr = by_grp_split[(g, "train")]
        te = by_grp_split[(g, "test")]
        print(f"  {g:<14}: train={tr:>5}, test={te:>5}, total={tr + te:>5}")
    tr_all = sum(v for (_, s), v in by_grp_split.items() if s == "train")
    te_all = sum(v for (_, s), v in by_grp_split.items() if s == "test")
    print(f"  {'ALL':<14}: train={tr_all:>5}, test={te_all:>5}, total={tr_all + te_all:>5}")
    print(f"  Special facts: {len(special_facts)} | Game-rule facts: {len(rule_facts)}")
    print(
        f"  State-reading sources: price logged={sample_stats['price_logged']} synth={sample_stats['price_synth']} | "
        f"recall logged={sample_stats['recall_logged']} synth={sample_stats['recall_synth']}"
    )
    print("\nROWS BY FAMILY (train / test / total)")
    for group, kind in sorted({(group, kind) for group, kind, _ in by_kind}):
        train, test = (by_kind[group, kind, split] for split in ("train", "test"))
        print(f"  {group}/{kind}: {train} / {test} / {train + test}")
    print("\nROWS BY FIGHTER (train / test / total)")
    for fighter in sorted({fighter for fighter, _ in by_fighter}):
        train, test = (by_fighter[fighter, split] for split in ("train", "test"))
        print(f"  {fighter}: {train} / {test} / {train + test}")

    print("\n" + "=" * 114)
    print("THIN MOVE-LIST LINES AUDIT (enemykit.mjs vs core dimensions)")
    print("=" * 114)
    print("Fighter-level passive gap (absent from ALL enemykit.mjs move-list lines & profile.moves):")
    print("  - Louis [REAL_GAP]: Louis's passive armour (takes 1/10 dmg & no stagger from plain hits while standing/walking/running/jumping/blocking with guard_meter <= 1; bypassed by fire, ice, John's biscuit, Henry's super arrow; off 45t after a full hit; lost after transform to LouisEX) has NO representation in enemykit.mjs.")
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


# ---------------------------------------------------------------------------
# 8. Main
# ---------------------------------------------------------------------------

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

    print("Extracting live fighter move tables and enemykit lines from jev-harness (read-only)...")
    fighters = run_node_json(NODE_EXTRACT_FIGHTERS)

    print(f"Sampling clean state-reading fights (excluded {len(excluded_runs)} val/sealed runs)...")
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
    rule_facts = generate_game_rule_facts(fighters) + generate_part2_facts(fighters)

    rows: list[dict] = []
    rows.extend(materialize_fact_rows(special_facts))
    rows.extend(materialize_fact_rows(rule_facts))
    state_rows, sample_stats = materialize_state_reading_rows(samples, fighters)
    rows.extend(state_rows)

    print("Running strict validation checks...")
    validate_rows(rows, fighters, excluded_runs, test_ticks, test_window)
    print("Validation passed.")

    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open("w", encoding="utf-8") as fh:
        for r in rows:
            fh.write(json.dumps(r, ensure_ascii=False) + "\n")

    print(f"Wrote {len(rows)} rows to {args.out}\n")
    print_coverage_and_audit(fighters, special_facts, rule_facts, rows, sample_stats)
    return 0


if __name__ == "__main__":
    sys.exit(main())
