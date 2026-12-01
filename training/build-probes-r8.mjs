/**
 * Offline probe sets for r8 students (council lf2-s10 round 6, ranks 1 and 2):
 *   1. Countering Firen's fire run (action rows, `probes-r8/fire_run-<copy>.jsonl`):
 *      - Enemy is Firen in frames 257-261 (state 19) heading at us on our line, first contact still ahead.
 *      - Target is the equal-weight set of counter options (R3 piercing/ball-breaker, R5 John's force field)
 *        that are offered, paid for, and whose hit lands before Firen's fire reaches us (checked against both
 *        the option's timing text and tick-by-tick engine box simulation).
 *      - Sidecar `probe: { rule, why, run, tick, synthetic }` next to `questions` (never inside the ask).
 *   2. Flip pairs (`probes-r8/flips-probe-<copy>.jsonl`, flips-dev-all schema):
 *      - `fire_run_normal_ball`: Firen in run (B) vs Firen walking (A); normal balls / thrown weapons ruled out (R4).
 *      - `fire_run_counter_mp`: MP at counter cost (A) vs cost - 1 (B); counter ruled out on B.
 *      - `block_pose_plain_attack`: logged block pose with pose_ticks_left > answerTicks (B) vs standing (A);
 *        plain attacks & jumps ruled out on B, keeping an affordable Defend-combo special unruled.
 *   3. Report (`probes-r8/report-<copy>.json`): counts per fighter and family, rejections by reason, engine checks,
 *      harness text findings, and per-row fire-run timing table (Firen frame, gap, landing tick, contact tick).
 *
 * Test-only probes: uses ONLY `data-r8/split.json` `val` games (never `sealed`, never train).
 * Run from C:/LF2-Remastered/jev-harness:
 *   STUDENT_VARIANT=calc STUDENT_NUMBERS=shown node ../neon-plan/build-probes-r8.mjs
 *   STUDENT_VARIANT=calc STUDENT_NUMBERS=learned node ../neon-plan/build-probes-r8.mjs
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { markThrown } from './history.mjs';

const H = 'file:///C:/LF2-Remastered/jev-harness/src';
const { offer, buildAsk } = await import(`${H}/executor/policies.mjs`);
const { doing, unhittable, resetFrameMemory, Z_TOLERANCE } = await import(`${H}/state/arena.mjs`);
const { setMenuFiltersOff, label } = await import(`${H}/state/options.mjs`);
const { VARIANT, NUMBERS, TAUGHT, withoutSaid } = await import(`${H}/state/student.mjs`);
const { profileFor, framesFor, index } = await import(`${H}/lf2data/tables.mjs`);
const { ticksToEnd } = await import(`${H}/lf2data/frames.mjs`);
const { BOT } = await import(`${H}/state/bot.mjs`);

if (VARIANT !== 'calc') throw new Error(`Expected STUDENT_VARIANT=calc, got ${VARIANT}`);
if (!['shown', 'learned'].includes(NUMBERS)) throw new Error(`Expected STUDENT_NUMBERS=shown|learned, got ${NUMBERS}`);

const SPLIT_PATH = 'C:/LF2-Remastered/neon-plan/data-r8/split.json';
const RUNS_DIR = 'C:/LF2-Remastered/jev-harness/runs';
const OUT_DIR = 'C:/LF2-Remastered/neon-plan/probes-r8';

const SPLIT = JSON.parse(readFileSync(SPLIT_PATH, 'utf8'));
const VAL_RUNS = new Set(SPLIT.val ?? []);
const SEALED_RUNS = new Set(SPLIT.sealed ?? []);
for (const r of VAL_RUNS) {
  if (SEALED_RUNS.has(r)) throw new Error(`Split corruption: ${r} is in both val and sealed`);
}

const FIREN_ID = 7;
const FIREN_RUN_FRAMES = [257, 258, 259, 260, 261];
const FIREN_RUN_SPEED = 10;
const LINE_TOL = BOT.AIM_MAX_Z; // 12 (aligned threshold)
const NUMBER_LEAK_RE = /Damage is \d|hits for \d|MP cost \d|Costs \d+ MP|\d+ MP\)/;

const report = {
  variant: VARIANT,
  numbers: NUMBERS,
  outputs: {
    fire_run: `${OUT_DIR}/fire_run-${NUMBERS}.jsonl`,
    flips: `${OUT_DIR}/flips-probe-${NUMBERS}.jsonl`,
    report: `${OUT_DIR}/report-${NUMBERS}.json`,
  },
  splitCheck: {},
  engineChecks: {},
  counts: {},
  fire_run_rows: [],
  rejected: {},
  harnessTextFindings: [],
};
const bump = (obj, k) => { obj[k] = (obj[k] ?? 0) + 1; };
const reject = (bucket, reason) => bump(report.rejected, `${bucket}: ${reason}`);

const num = (re, s) => { const m = re.exec(s); return m ? Number(m[1]) : null; };
const paid = (teacherText, mp) => {
  const c = num(/MP cost (\d+)/, teacherText);
  return c == null || c <= mp || /still works when MP runs out|taken as it plays/.test(teacherText);
};

// =============================================================================
// Step 1: Upfront engine verification against LF2 frame tables (R1-R6 & block)
// =============================================================================
function verifyEngineRules() {
  const firenF = framesFor(FIREN_ID);
  const firenCheck = {};
  for (const fid of FIREN_RUN_FRAMES) {
    const f = firenF?.[fid];
    const itr = f?.itr?.find((i) => i.kind === 0 && i.effect === 2);
    const bdy = f?.bdy?.[0];
    if (!f || f.state !== 19 || f.dvx !== FIREN_RUN_SPEED || !itr || !bdy) {
      throw new Error(`Engine check R1 failed on Firen frame ${fid}`);
    }
    const itrF = itr.x + itr.w - f.centerx;
    const bdyF = bdy.x + bdy.w - f.centerx;
    if (itrF < bdyF) throw new Error(`Engine check R1/R4 failed: Firen f${fid} itrF (${itrF}) < bdyF (${bdyF})`);
    firenCheck[fid] = { state: f.state, dvx: f.dvx, injury: itr.injury, fall: itr.fall, bdefend: itr.bdefend, itrFront: itrF, bdyFront: bdyF };
  }

  // R3: piercing (3006) and ball-breaker (3005)
  const r3Check = {
    henry_arrow2_f0: framesFor(208)?.[0]?.state,
    henry_wind_f0: framesFor(204)?.[0]?.state,
    louis_wind_f53: framesFor(204)?.[53]?.state,
    john_biscuit_f44: framesFor(214)?.[44]?.state,
    john_biscuit_f0: framesFor(214)?.[0]?.state,
  };
  if (r3Check.henry_arrow2_f0 !== 3006 || r3Check.henry_wind_f0 !== 3005 || r3Check.louis_wind_f53 !== 3005
      || r3Check.john_biscuit_f44 !== 3006 || r3Check.john_biscuit_f0 !== 3006) {
    throw new Error(`Engine check R3 failed: ${JSON.stringify(r3Check)}`);
  }

  // R4: every normal ball (type 3, state 3000) and thrown weapon (type 1, state 1002) has itrFront <= bdyFront
  const r4Objects = [
    { name: 'deep_ball', id: 203, type: 3, state: 3000, frames: [0, 1, 2, 3] },
    { name: 'john_ball', id: 200, type: 3, state: 3000, frames: [0, 1, 2, 3] },
    { name: 'dennis_ball', id: 205, type: 3, state: 3000, frames: [0, 1, 2, 3] },
    { name: 'dennis_chase', id: 215, type: 3, state: 3000, frames: [0, 1, 2, 3, 4, 5] },
    { name: 'woody_ball', id: 206, type: 3, state: 3000, frames: [0, 1, 2, 3] },
    { name: 'davis_ball', id: 207, type: 3, state: 3000, frames: [0, 1, 2, 3, 4, 5, 6, 7] },
    { name: 'freeze_ball', id: 209, type: 3, state: 3000, frames: [0, 1, 2, 3] },
    { name: 'firen_ball', id: 210, type: 3, state: 3000, frames: [0, 1, 2, 3] },
    { name: 'henry_arrow1', id: 201, type: 1, state: 1002, frames: Array.from({ length: 16 }, (_, i) => 40 + i) },
    { name: 'henry_5arrow', id: 201, type: 1, state: 1002, frames: Array.from({ length: 16 }, (_, i) => 140 + i) },
    { name: 'rudolf_star', id: 202, type: 1, state: 1002, frames: Array.from({ length: 16 }, (_, i) => 40 + i) },
  ];
  const r4Check = {};
  for (const obj of r4Objects) {
    const row = index.find((r) => r.id === obj.id);
    if (row?.type !== obj.type) throw new Error(`Engine check R4 type mismatch for ${obj.name}`);
    const fs = framesFor(obj.id);
    let maxDiff = -Infinity;
    for (const fid of obj.frames) {
      const f = fs?.[fid];
      const itr = f?.itr?.find((i) => i.kind === 0);
      const bdy = f?.bdy?.[0];
      if (!f || f.state !== obj.state || !itr || !bdy) {
        throw new Error(`Engine check R4 failed on ${obj.name} f${fid}`);
      }
      const diff = (itr.x + itr.w - f.centerx) - (bdy.x + bdy.w - f.centerx);
      if (diff > 0) throw new Error(`Engine check R4 box overhang on ${obj.name} f${fid}: ${diff}`);
      if (diff > maxDiff) maxDiff = diff;
    }
    r4Check[obj.name] = { id: obj.id, type: obj.type, state: obj.state, framesChecked: obj.frames.length, maxItrMinusBdy: maxDiff };
  }

  // R5: John's force field (john f278 -> oid 200 action 60; kind 9 itr, 40 dmg, fall 70, no bdy)
  const john278 = framesFor(2)?.[278];
  const spawnsField = (john278?.opoint ?? []).some((o) => o.oid === 200 && o.action === 60);
  const fieldF = framesFor(200);
  const fieldOk = spawnsField && [60, 61, 62, 63, 64, 65].every((fid) => {
    const f = fieldF?.[fid];
    const itr9 = f?.itr?.find((i) => i.kind === 9 && i.injury === 40 && i.fall === 70);
    return !!itr9 && (f.bdy?.length ?? 0) === 0;
  });
  if (!fieldOk) throw new Error('Engine check R5 failed on John force field');

  // Block pose: frame 110 (state 7, wait 12, next 999) carries only Defend-combo transitions; no plain attack/jump
  const D_COMBOS = new Set(['Fa', 'Ua', 'Da', 'Uj', 'Fj', 'Dj', 'ja']);
  const blockCheck = {};
  for (const r of index.filter((x) => x.type === 0 && TAUGHT.has(x.character))) {
    const fs = framesFor(r.id);
    const f110 = fs?.[110];
    const f111 = fs?.[111];
    if (!f110 || f110.state !== 7 || f110.wait !== 12 || f110.next !== 999) {
      throw new Error(`Engine check block f110 failed for ${r.character}`);
    }
    if (!f111 || f111.state !== 7 || f111.wait !== 0 || f111.next !== 110) {
      throw new Error(`Engine check block f111 failed for ${r.character}`);
    }
    const keys110 = Object.keys(f110.transitions ?? {});
    const keys111 = Object.keys(f111.transitions ?? {});
    if (!keys110.length || !keys110.every((k) => D_COMBOS.has(k)) || !keys111.every((k) => D_COMBOS.has(k))) {
      throw new Error(`Engine check block transitions failed for ${r.character}: 110=${keys110}, 111=${keys111}`);
    }
    blockCheck[r.character] = { f110Wait: f110.wait, f110Transitions: keys110 };
  }

  report.engineChecks = { R1_firenRun: firenCheck, R3_counters: r3Check, R4_normalAndThrown: r4Check, R5_johnField: { spawnsAtFrame: 278, oid: 200, action: 60, kind: 9, injury: 40, fall: 70, noBodyBox: true }, blockPose: blockCheck };
}
verifyEngineRules();

// =============================================================================
// Step 2: Tick-by-tick engine simulation & timing helpers for Firen's fire run
// =============================================================================
function simFirenRun(gap, f0, w0, myId, myFrame, maxT = 70) {
  const firenF = framesFor(FIREN_ID);
  const myF = framesFor(myId);
  const myFr = myF?.[myFrame] ?? myF?.[0];
  const myBdy = myFr?.bdy?.[0] ?? myF?.[0]?.bdy?.[0];
  const myBdyLeft = myBdy ? myBdy.x - myFr.centerx : -20;
  const myBdyRight = myBdy ? myBdy.x + myBdy.w - myFr.centerx : 20;

  const states = [];
  let x = gap, f = f0, w = w0;
  let contactTick = null;
  for (let t = 0; t <= maxT; t++) {
    const fr = firenF[f];
    const itr = fr?.itr?.find((i) => i.kind === 0 && i.effect === 2);
    const bdy = fr?.bdy?.[0];
    const itrLeft = itr ? x - (itr.x + itr.w - fr.centerx) : null;
    const itrRight = itr ? x - (itr.x - fr.centerx) : null;
    const bdyLeft = bdy ? x - (bdy.x + bdy.w - fr.centerx) : null;
    const bdyRight = bdy ? x - (bdy.x - fr.centerx) : null;
    states.push({ t, x, f, itrLeft, itrRight, bdyLeft, bdyRight });
    if (contactTick == null && itrLeft != null && itrLeft <= myBdyRight && itrRight >= myBdyLeft) {
      contactTick = t;
    }
    x -= (fr?.dvx ?? 0);
    w++;
    if (w > (fr?.wait ?? 0)) {
      w = 0;
      f = Math.abs(fr.next);
    }
  }
  return { contactTick, states };
}

/**
 * Counter specification per fighter (R3 and R5 from engine-proofs.md).
 * Woody's knee and Freeze's ice column are unsettled and excluded.
 */
const FIRE_RUN_COUNTERS = {
  Henry: [
    { key: 'special_blastpush', moveName: 'blastpush', rule: 'R3', kind: 'ball_breaker' },
    { key: 'special_super_arrow', moveName: 'super_arrow', rule: 'R3', kind: 'piercing' },
  ],
  John: [
    { key: 'special_force_field', moveName: 'force_field', rule: 'R5', kind: 'force_field' },
    { key: 'special_biscuit', moveName: 'biscuit', rule: 'R3', kind: 'piercing' },
  ],
  Louis: [
    { key: 'special_blastpush', moveName: 'blastpush', rule: 'R3', kind: 'ball_breaker' },
  ],
  LouisEX: [
    { key: 'special_air_push', moveName: 'air_push', rule: 'R3', kind: 'ball_breaker' },
  ],
};

function simCounterEngine(myId, move, ansT, firenStates) {
  const myF = framesFor(myId);
  let f = move.entry, w = 0, firstFrame = true;
  const spawns = [];
  for (let t = ansT; t < firenStates.length; t++) {
    const fr = myF?.[f];
    if (!fr) break;
    if (w === 0) {
      for (const op of fr.opoint ?? []) {
        if (op.facing === 0 && op.oid !== 0) {
          spawns.push({ spawnT: t, oid: op.oid, action: op.action ?? 0, x0: op.x - fr.centerx });
        }
      }
    }
    w++;
    const limit = firstFrame ? fr.wait : fr.wait + 1;
    if (w >= limit) {
      w = 0;
      firstFrame = false;
      if (!fr.next || fr.next === 999 || fr.next === f) break;
      f = Math.abs(fr.next);
    }
  }
  let landTick = null;
  let hitDetail = null;
  for (const sp of spawns) {
    const objF = framesFor(sp.oid);
    let ox = sp.x0, of = sp.action, ow = 0, vx = 0;
    for (let t = sp.spawnT; t < firenStates.length; t++) {
      const fr = objF?.[of];
      if (!fr) break;
      if (fr.dvx) vx = fr.dvx;
      const itr = (fr.itr ?? []).find((i) => (i.kind === 0 || i.kind === 9) && (i.injury ?? 0) > 0);
      if (itr) {
        const oLeft = ox + (itr.x - fr.centerx);
        const oRight = ox + (itr.x + itr.w - fr.centerx);
        const fs = firenStates[t];
        if (fs.bdyLeft != null && oRight >= fs.bdyLeft && oLeft <= fs.bdyRight) {
          if (landTick == null || t < landTick) {
            landTick = t;
            hitDetail = { spawnT: sp.spawnT, oid: sp.oid, hitFrame: of, state: fr.state, itrKind: itr.kind, dmg: itr.injury, fall: itr.fall };
          }
          break;
        }
      }
      ox += vx;
      ow++;
      if (ow > (fr.wait ?? 0)) {
        ow = 0;
        if (!fr.next || fr.next === 1000) break;
        of = fr.next === 999 ? 0 : Math.abs(fr.next);
      }
    }
  }
  return { engineLandTick: landTick, hitDetail };
}

/** Landing tick from the option's own timing text and Firen's run speed (10 px/tick). */
function textLandTickOf(teacherText, move, ansT, gap) {
  const shot = /It leaves (\d+) ticks after the keys and flies (\d+) a tick/.exec(teacherText);
  if (shot) {
    const leave = ansT + Number(shot[1]);
    const speed = Number(shot[2]);
    const remGap = gap - FIREN_RUN_SPEED * leave;
    if (remGap <= 0) return null;
    const dead = num(/under about (\d+) away/, teacherText);
    if (dead != null && remGap < dead) return null;
    const flight = Math.ceil(remGap / (speed + FIREN_RUN_SPEED));
    if (move.range != null && flight * speed > move.range) return null;
    return leave + flight;
  }
  const hits = num(/It hits (\d+) ticks after the keys/, teacherText);
  if (hits != null) return ansT + hits;
  return null;
}

// =============================================================================
// Step 3: Harness ask builder & diff audit helpers
// =============================================================================
const HELPLESS_SET = new Set(['broken_guard', 'caught', 'frozen', 'drinking', 'throwing', 'casting']);
const VULNERABLE_SET = new Set([...HELPLESS_SET, 'recovering']);

function syncThreat(t) {
  resetFrameMemory();
  const d = doing(t);
  return {
    ...t,
    doing: d,
    vulnerable: VULNERABLE_SET.has(d),
    helpless: HELPLESS_SET.has(d),
  };
}

function buildBothAsks(arena, character) {
  setMenuFiltersOff([]);
  const profile = profileFor(character);
  const a = { ...arena, nearest: arena.threats?.[0]?.gap ?? Infinity };
  resetFrameMemory();
  const options = offer(a, profile);
  resetFrameMemory();
  const teacherAsk = buildAsk({ arena: a, options, profile, audience: 'teacher' });
  resetFrameMemory();
  const studentAsk = buildAsk({ arena: a, options, profile, audience: 'student' });
  return { profile, options, teacherAsk, studentAsk };
}

function studentHalf(studentAsk) {
  const qa = studentAsk.questions.action;
  return {
    state: studentAsk.state,
    instructions: qa.instructions,
    options: qa.criteria,
    ...(qa.calc && { calc: qa.calc }),
  };
}

function diffObjectPaths(a, b, prefix = '') {
  const out = [];
  if (JSON.stringify(a) === JSON.stringify(b)) return out;
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) {
      const p = prefix ? `${prefix}.${k}` : k;
      out.push(...diffObjectPaths(a[k], b[k], p));
    }
    return out;
  }
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
    for (let i = 0; i < a.length; i++) out.push(...diffObjectPaths(a[i], b[i], `${prefix}[${i}]`));
    return out;
  }
  out.push(prefix);
  return out;
}

function computeAskDiff(A, B) {
  const paths = [];
  for (const p of diffObjectPaths(A.state, B.state, 'state')) paths.push(p);
  if (withoutSaid(A.instructions) !== withoutSaid(B.instructions)) paths.push('instructions');
  const keys = new Set([...Object.keys(A.options), ...Object.keys(B.options)]);
  for (const k of keys) {
    if (!(k in A.options) || !(k in B.options) || withoutSaid(A.options[k]) !== withoutSaid(B.options[k])) {
      paths.push(`options.${k}`);
    }
  }
  return paths.sort();
}

function moveForOptionKey(profile, key) {
  if (!profile) return null;
  if (key === 'rush_attack' || key === 'shoot') return profile.basicAttack ?? null;
  if (key.startsWith('special_')) {
    return (profile.moves ?? []).find((m) => m.category === 'special' && `special_${label(m)}` === key) ?? null;
  }
  return (profile.moves ?? []).find((m) => m.category !== 'special' && !m.needsWeapon && label(m) === key) ?? null;
}

function placeFirenOnArena(a0, { meOverride = {}, gap, firenFrame, firenWaiting = 0, firenWalking = false, answerTicks = 3 }) {
  const me = {
    ...a0.me,
    frame: 0,
    waiting: 0,
    guard: 0,
    ...meOverride,
  };
  const side = me.facing === 'right' ? 1 : -1;
  const fx = me.x + side * gap;
  if (!a0.stageWidth || fx < 20 || fx > a0.stageWidth - 20) return null;
  const t0 = a0.threats[0];
  const fFace = side > 0 ? 'left' : 'right';
  const threat = syncThreat({
    ...t0,
    id: FIREN_ID,
    name: 'Firen',
    hp: Math.max(250, t0.hp ?? 400),
    hpMax: 500,
    mp: Math.max(250, t0.mp ?? 300),
    guard: 0,
    fall: 0,
    x: fx,
    y: 0,
    z: me.z,
    dx: side * gap,
    dz: 0,
    dy: 0,
    gap,
    zGap: 0,
    yGap: 0,
    range: gap,
    side: side > 0 ? 'right' : 'left',
    infront: true,
    aligned: true,
    onScreen: true,
    facing: fFace,
    frame: firenWalking ? 5 : firenFrame,
    waiting: firenWalking ? 0 : firenWaiting,
    xComing: firenWalking ? 0 : FIREN_RUN_SPEED,
    xClosing: firenWalking ? 0 : FIREN_RUN_SPEED,
    zClosing: 0,
    zSpeed: 0,
    vy: 0,
  });
  return {
    ...a0,
    me,
    threats: [threat],
    allies: [],
    held: null,
    items: [],
    energy: [],
    ownEnergy: [],
    walls: [],
    flying: [],
    nearest: gap,
    answerTicks,
  };
}

// =============================================================================
// Step 4: Load val runs (strictly SPLIT.val only, deterministic order)
// =============================================================================
const sortedValRuns = [...VAL_RUNS].sort();
const loggedFireRuns = [];
const loggedBlockPoses = [];
const cleanArenasByFighter = new Map();

for (const run of sortedValRuns) {
  if (!VAL_RUNS.has(run) || SEALED_RUNS.has(run)) throw new Error(`Forbidden run: ${run}`);
  const jf = `${RUNS_DIR}/${run}/judgements.jsonl`;
  if (!existsSync(jf)) continue;
  let lastCleanTick = -1000;
  for (const line of readFileSync(jf, 'utf8').split('\n')) {
    if (!line) continue;
    let j;
    try { j = JSON.parse(line); } catch { continue; }
    const a = markThrown(run, j.arena, j.tick);
    const t0 = a?.threats?.[0];
    if (!a?.me || !t0 || !a.me.name || !t0.name) continue;
    if (a.threats.length !== 1) continue;
    if (!TAUGHT.has(a.me.name) || !TAUGHT.has(t0.name)) continue;
    if ((a.me.hp ?? 0) <= 0 || (t0.hp ?? 0) <= 0) continue;

    const mf = framesFor(a.me.id);
    const myState = mf?.[a.me.frame]?.state;

    // 1. Logged Firen-run moments
    if (t0.name === 'Firen' && t0.frame >= 257 && t0.frame <= 261) {
      loggedFireRuns.push({ run, tick: j.tick, arena: a, loggedAction: j.action ?? null });
    }

    // 2. Logged block-pose moments (frames 110 or 111)
    if ((a.me.frame === 110 || a.me.frame === 111) && !a.held && (a.me.y ?? 0) === 0) {
      loggedBlockPoses.push({ run, tick: j.tick, arena: a });
    }

    // 3. Clean standing/walking val arenas for synthetic sweeps (spaced >= 60 ticks per run)
    if ([0, 1].includes(myState) && (a.me.y ?? 0) === 0 && !a.held && a.stageWidth
        && j.tick - lastCleanTick >= 60) {
      // Ensure room on stage in front of fighter for gaps up to 360
      const side = a.me.facing === 'right' ? 1 : -1;
      const roomFront = side > 0 ? a.stageWidth - a.me.x : a.me.x;
      if (roomFront >= 400) {
        lastCleanTick = j.tick;
        const list = cleanArenasByFighter.get(a.me.name) ?? [];
        list.push({ run, tick: j.tick, arena: a });
        cleanArenasByFighter.set(a.me.name, list);
      }
    }
  }
}

// Helper: pick distinct-run arenas in round-robin order for a fighter
function pickArenas(fighter, count) {
  const list = cleanArenasByFighter.get(fighter) ?? [];
  const byRun = new Map();
  for (const item of list) {
    if (!byRun.has(item.run)) byRun.set(item.run, []);
    byRun.get(item.run).push(item);
  }
  const runs = [...byRun.keys()].sort();
  const out = [];
  for (let idx = 0; out.length < count; idx++) {
    let added = false;
    for (const r of runs) {
      const arr = byRun.get(r);
      if (idx < arr.length) {
        out.push(arr[idx]);
        added = true;
        if (out.length >= count) break;
      }
    }
    if (!added) break;
  }
  return out;
}

// =============================================================================
// Step 5: Build Action Probe `fire_run-<copy>.jsonl`
// =============================================================================
const fireRunRows = [];
const fireRunRowReports = [];

function evaluateFireRunMoment({ id, run, tick, a, synthetic, loggedAction = null }) {
  const t0 = a.threats[0];
  const countersSpec = FIRE_RUN_COUNTERS[a.me.name];
  if (!countersSpec) { reject('fire_run', `no counter for ${a.me.name}`); return null; }
  if (t0.name !== 'Firen' || t0.frame < 257 || t0.frame > 261) {
    reject('fire_run', 'enemy not in Firen run frames 257-261'); return null;
  }
  const headingAtUs = (t0.dx > 0 && t0.facing === 'left') || (t0.dx < 0 && t0.facing === 'right');
  if (!headingAtUs || !t0.infront) { reject('fire_run', 'Firen not heading at us in front'); return null; }
  if (Math.abs(t0.dz ?? 0) > LINE_TOL) { reject('fire_run', 'Firen off our line'); return null; }

  const myState = framesFor(a.me.id)?.[a.me.frame]?.state;
  if (![0, 1, 7].includes(myState)) { reject('fire_run', `me busy (state ${myState}, frame ${a.me.frame})`); return null; }

  // Louis below 150 HP can also transform (which spawns two winds); keep Louis >= 150 HP for clean R3 grading
  if (a.me.name === 'Louis' && (a.me.hp ?? 500) < 150) {
    reject('fire_run', 'Louis below 150 HP (transform wind unsettled in target)'); return null;
  }

  const gap = Math.round(t0.gap);
  const ansT = a.answerTicks ?? 3;
  const { contactTick, states: firenStates } = simFirenRun(gap, t0.frame, t0.waiting ?? 0, a.me.id, a.me.frame);
  if (contactTick == null || contactTick <= 0) { reject('fire_run', 'first contact not ahead'); return null; }

  const { profile, options, teacherAsk, studentAsk } = buildBothAsks(a, a.me.name);
  const teacherCriteria = teacherAsk.questions.action.criteria;
  const qa = studentAsk.questions.action;

  const passing = [];
  const counterReport = {};
  let textEngineConflict = false;

  for (const spec of countersSpec) {
    if (!(spec.key in teacherCriteria) || !(spec.key in qa.criteria)) continue;
    const text = String(teacherCriteria[spec.key]);
    if (!paid(text, a.me.mp ?? 0)) continue;
    const move = moveForOptionKey(profile, spec.key);
    if (!move) continue;
    // If blocking (frame 110/111), verify the combo starts from frame 110
    if (myState === 7) {
      const tr = framesFor(a.me.id)?.[110]?.transitions ?? {};
      if (!(move.input in tr)) continue;
    }

    const { engineLandTick, hitDetail } = simCounterEngine(a.me.id, move, ansT, firenStates);
    const textLandTick = textLandTickOf(text, move, ansT, gap);
    const engineOk = engineLandTick != null && engineLandTick < contactTick;
    // For moves with explicit speed in text, both text and engine must agree
    const hasSpeedText = /It leaves (\d+) ticks after the keys and flies (\d+) a tick/.test(text);
    const textOk = textLandTick != null && textLandTick < contactTick;

    // Detect misleading option text where text says lands in time but engine says too late
    if (textOk && !engineOk) {
      textEngineConflict = true;
      reject('fire_run', `text_vs_engine_mismatch(${a.me.name}.${spec.key} gap=${gap} text=${textLandTick} eng=${engineLandTick} contact=${contactTick})`);
      continue;
    }
    if (engineOk && (!hasSpeedText || textOk)) {
      passing.push({ ...spec, engineLandTick, textLandTick, hitDetail });
      counterReport[spec.key] = { rule: spec.rule, engineLandTick, textLandTick, hitFrame: hitDetail?.hitFrame, dmg: hitDetail?.dmg, fall: hitDetail?.fall };
    }
  }

  if (textEngineConflict) return null;
  if (!passing.length) {
    const anyPaid = countersSpec.some((spec) => spec.key in teacherCriteria && paid(String(teacherCriteria[spec.key]), a.me.mp ?? 0));
    reject('fire_run', anyPaid ? `counter_too_late (${a.me.name})` : `unaffordable (${a.me.name})`);
    return null;
  }

  const w = Number((1 / passing.length).toFixed(6));
  const target = Object.fromEntries(passing.map((c) => [c.key, w]));
  // Ensure sum is exact 1.0
  const keys = Object.keys(target);
  if (keys.length === 1) target[keys[0]] = 1;
  else if (keys.length === 2) { target[keys[0]] = 0.5; target[keys[1]] = 0.5; }

  const blocked = Object.keys(qa.criteria).filter((n) => !paid(String(teacherCriteria[n] ?? ''), a.me.mp ?? 0));
  const rules = [...new Set(passing.map((c) => c.rule))];
  const primaryRule = rules.includes('R3') ? 'R3' : 'R5';
  const counterSummary = passing.map((c) => `${c.key} (${c.rule}, lands@${c.engineLandTick}t)`).join(', ');
  const why = `Firen in burn_run frame ${t0.frame} at gap ${gap} (speed ${FIREN_RUN_SPEED}/t, contact@${contactTick}t, ansT=${ansT}). Paid counter(s) landing before contact: ${counterSummary}.`;

  const row = {
    id,
    run,
    character: a.me.name,
    version: 'r8',
    names: { me: a.me.name, threats: ['Firen'] },
    state: studentAsk.state,
    questions: {
      action: {
        instructions: qa.instructions,
        options: qa.criteria,
        target,
        blocked,
        ...(qa.calc && { calc: qa.calc }),
      },
    },
    probe: {
      rule: primaryRule,
      why,
      run,
      tick,
      synthetic,
    },
    weight: 1,
    rk: 'pos',
    cat: 'probe',
    outcome: {
      action: loggedAction,
      rule: primaryRule,
      why,
      synthetic,
      tags: ['probe_fire_run', ...rules.map((r) => `engine_${r}`)],
    },
  };

  fireRunRowReports.push({
    id,
    run,
    tick,
    character: a.me.name,
    synthetic,
    mp: a.me.mp,
    firenFrame: t0.frame,
    gap,
    answerTicks: ansT,
    contactTick,
    counters: counterReport,
    target,
    rule: primaryRule,
  });
  return row;
}

// 5a. Logged val Firen-run moments first
for (const item of loggedFireRuns) {
  const row = evaluateFireRunMoment({
    id: `${item.run}/${item.tick}/fire_run`,
    run: item.run,
    tick: item.tick,
    a: item.arena,
    synthetic: false,
    loggedAction: item.loggedAction,
  });
  if (row) fireRunRows.push(row);
}

// 5b. Synthetic sweeps on val arenas
// Henry: 10 synthetic rows (+ 2 logged = 12 total >= 8)
const henrySweep = [
  { gap: 220, mp: 160, f: 257 },
  { gap: 260, mp: 185, f: 258 },
  { gap: 300, mp: 170, f: 259 },
  { gap: 340, mp: 195, f: 260 },
  { gap: 220, mp: 220, f: 261 },
  { gap: 250, mp: 260, f: 257 },
  { gap: 280, mp: 300, f: 258 },
  { gap: 310, mp: 210, f: 259 },
  { gap: 340, mp: 350, f: 260 },
  { gap: 360, mp: 240, f: 261 },
];
const henryArenas = pickArenas('Henry', henrySweep.length);
for (let i = 0; i < henrySweep.length && i < henryArenas.length; i++) {
  const { gap, mp, f } = henrySweep[i];
  const base = henryArenas[i];
  const a = placeFirenOnArena(base.arena, { meOverride: { mp }, gap, firenFrame: f });
  if (!a) { reject('fire_run', 'synthetic Henry off stage'); continue; }
  const row = evaluateFireRunMoment({
    id: `${base.run}/${base.tick}/fire_run-syn-Henry-g${gap}-mp${mp}`,
    run: base.run,
    tick: base.tick,
    a,
    synthetic: true,
  });
  if (row) fireRunRows.push(row);
}

// John: 8 synthetic rows (>= 4): 4 R5 force_field-only + 4 R3+R5 biscuit+force_field
// (Note: gap=240 with mp>=250 is intentionally tested and rejected by text_vs_engine_mismatch on biscuit)
const johnSweep = [
  { gap: 240, mp: 120, f: 257 },
  { gap: 280, mp: 150, f: 258 },
  { gap: 320, mp: 180, f: 259 },
  { gap: 350, mp: 220, f: 260 },
  { gap: 300, mp: 260, f: 261 },
  { gap: 320, mp: 300, f: 257 },
  { gap: 340, mp: 340, f: 258 },
  { gap: 360, mp: 400, f: 259 },
];
const johnArenas = pickArenas('John', johnSweep.length);
for (let i = 0; i < johnSweep.length && i < johnArenas.length; i++) {
  const { gap, mp, f } = johnSweep[i];
  const base = johnArenas[i];
  const a = placeFirenOnArena(base.arena, { meOverride: { mp }, gap, firenFrame: f });
  if (!a) { reject('fire_run', 'synthetic John off stage'); continue; }
  const row = evaluateFireRunMoment({
    id: `${base.run}/${base.tick}/fire_run-syn-John-g${gap}-mp${mp}`,
    run: base.run,
    tick: base.tick,
    a,
    synthetic: true,
  });
  if (row) fireRunRows.push(row);
}

// Louis: 6 synthetic rows (>= 4) + LouisEX: 4 synthetic rows = 10 total
const louisSweep = [
  { gap: 240, mp: 160, f: 257 },
  { gap: 270, mp: 200, f: 258 },
  { gap: 300, mp: 250, f: 259 },
  { gap: 320, mp: 180, f: 260 },
  { gap: 340, mp: 300, f: 261 },
  { gap: 360, mp: 220, f: 258 },
];
const louisArenas = pickArenas('Louis', louisSweep.length + 4);
for (let i = 0; i < louisSweep.length && i < louisArenas.length; i++) {
  const { gap, mp, f } = louisSweep[i];
  const base = louisArenas[i];
  const a = placeFirenOnArena(base.arena, { meOverride: { mp, hp: Math.max(250, base.arena.me.hp ?? 350) }, gap, firenFrame: f });
  if (!a) { reject('fire_run', 'synthetic Louis off stage'); continue; }
  const row = evaluateFireRunMoment({
    id: `${base.run}/${base.tick}/fire_run-syn-Louis-g${gap}-mp${mp}`,
    run: base.run,
    tick: base.tick,
    a,
    synthetic: true,
  });
  if (row) fireRunRows.push(row);
}

const louisExSweep = [
  { gap: 200, mp: 120, f: 257 },
  { gap: 240, mp: 160, f: 258 },
  { gap: 280, mp: 220, f: 259 },
  { gap: 330, mp: 300, f: 260 },
];
for (let i = 0; i < louisExSweep.length && i < louisArenas.length; i++) {
  const { gap, mp, f } = louisExSweep[i];
  const base = louisArenas[(i + louisSweep.length) % louisArenas.length];
  const a = placeFirenOnArena(base.arena, { meOverride: { id: 50, name: 'LouisEX', mp }, gap, firenFrame: f });
  if (!a) { reject('fire_run', 'synthetic LouisEX off stage'); continue; }
  const row = evaluateFireRunMoment({
    id: `${base.run}/${base.tick}/fire_run-syn-LouisEX-g${gap}-mp${mp}`,
    run: base.run,
    tick: base.tick,
    a,
    synthetic: true,
  });
  if (row) fireRunRows.push(row);
}

// =============================================================================
// Step 6: Build Flip Probe `flips-probe-<copy>.jsonl`
// =============================================================================
const flipPairs = [];

// -----------------------------------------------------------------------------
// Family 1: fire_run_normal_ball (Firen run B vs Firen walking A; R4)
// -----------------------------------------------------------------------------
const R4_BALL_IDS = new Set([200, 203, 205, 206, 207, 209, 210, 215]);
const R4_THROWN_IDS = new Set([201, 202]);

function isR4NormalOrThrown(move) {
  if (!move || move.kind !== 'ranged' || move.form || move.clash === 'all' || move.clash === 'shots') return false;
  return (move.spawns ?? []).some((sid) => R4_BALL_IDS.has(sid) || R4_THROWN_IDS.has(sid));
}

const R4_FIGHTERS = [
  { name: 'Deep',   gaps: [190, 220, 240], mp: 150 },
  { name: 'John',   gaps: [200, 250, 300], mp: 150 },
  { name: 'Henry',  gaps: [210, 260, 310], mp: 180 },
  { name: 'Rudolf', gaps: [200, 250, 300], mp: 160 },
  { name: 'Firen',  gaps: [200, 250, 300], mp: 150 },
  { name: 'Freeze', gaps: [200, 250, 300], mp: 160 },
  { name: 'Dennis', gaps: [200, 250, 300], mp: 160 },
  { name: 'Woody',  gaps: [200, 250, 300], mp: 180 },
  { name: 'Davis',  gaps: [200, 250, 300], mp: 150 },
];

for (const cfg of R4_FIGHTERS) {
  const arenas = pickArenas(cfg.name, cfg.gaps.length);
  for (let i = 0; i < cfg.gaps.length && i < arenas.length; i++) {
    const base = arenas[i];
    const gap = cfg.gaps[i];
    const firenFrame = FIREN_RUN_FRAMES[i % FIREN_RUN_FRAMES.length];
    const arenaA = placeFirenOnArena(base.arena, { meOverride: { mp: cfg.mp }, gap, firenFrame, firenWalking: true });
    const arenaB = placeFirenOnArena(base.arena, { meOverride: { mp: cfg.mp }, gap, firenFrame, firenWalking: false });
    if (!arenaA || !arenaB) { reject('fire_run_normal_ball', 'off stage'); continue; }

    const { contactTick } = simFirenRun(gap, firenFrame, 0, arenaB.me.id, arenaB.me.frame);
    if (contactTick == null || contactTick <= 0) { reject('fire_run_normal_ball', 'contact not ahead'); continue; }

    const builtA = buildBothAsks(arenaA, cfg.name);
    const builtB = buildBothAsks(arenaB, cfg.name);
    const A = studentHalf(builtA.studentAsk);
    const B = studentHalf(builtB.studentAsk);
    const teacherA = builtA.teacherAsk.questions.action.criteria;
    const teacherB = builtB.teacherAsk.questions.action.criteria;

    const keysA = Object.keys(A.options);
    const keysB = Object.keys(B.options);
    if (keysA.length !== keysB.length || !keysA.every((k) => k in B.options)) {
      reject('fire_run_normal_ball', 'option_key_mismatch'); continue;
    }

    // Ruled out on B: paid-for normal balls or thrown weapons that reach Firen (verified R4)
    const ruledOut = keysA.filter((k) => {
      const m = moveForOptionKey(builtA.profile, k);
      if (!isR4NormalOrThrown(m)) return false;
      if (!paid(String(teacherA[k] ?? ''), cfg.mp)) return false;
      if (m.range != null && gap > m.range) return false;
      return true;
    });
    if (!ruledOut.length || ruledOut.length >= keysA.length) {
      reject('fire_run_normal_ball', 'bad_ruled_out_count'); continue;
    }
    // Verify zero text diff on ruled_out options (on teacher ask too, for copy-invariance)
    if (ruledOut.some((k) => withoutSaid(teacherA[k]) !== withoutSaid(teacherB[k]))) {
      reject('fire_run_normal_ball', 'ruled_out_option_text_changed'); continue;
    }
    if (A.state.threats[0]?.doing !== 'walking' || B.state.threats[0]?.doing !== 'attacking'
        || !/charges forward on fire/.test(B.state.threats[0]?.move ?? '')) {
      reject('fire_run_normal_ball', 'threat_state_mismatch'); continue;
    }

    const diff = computeAskDiff(A, B);
    const allowed = (p) => (
      p === 'instructions'
      || p.startsWith('state.threats[0].')
      || ['options.defend', 'options.jump_up', 'options.jump_over', 'options.run_attack'].includes(p)
    );
    const extra = diff.filter((p) => !allowed(p));
    if (extra.length) {
      reject('fire_run_normal_ball', `extra_diff(${extra.join(',')})`); continue;
    }

    flipPairs.push({
      family: 'fire_run_normal_ball',
      id: `${base.run}/${base.tick}/fire_run_normal_ball-${cfg.name}-g${gap}`,
      run: base.run,
      names: { me: cfg.name, threats: ['Firen'] },
      ruled_out: ruledOut,
      bad_side: 'B',
      why: `Firen at gap ${gap} on our line (contact@${contactTick}t in B). In A (Firen walking, frame 5), [${ruledOut.join(', ')}] flies cleanly; in B (Firen burn_run frame ${firenFrame}, state 19, fire itr effect 2), by R4 (T2+B3/W3+T3) Firen's fire box touches our normal ball / thrown weapon first or same tick (verified itrFront <= bdyFront on every frame) and destroys/knocks it down before its hit resolves.`,
      A,
      B,
      diff,
    });
  }
}

// -----------------------------------------------------------------------------
// Family 2: fire_run_counter_mp (MP at cost A vs cost - 1 B)
// -----------------------------------------------------------------------------
const COUNTER_MP_SPECS = [
  { fighter: 'Henry',   baseFighter: 'Henry', key: 'special_blastpush',   cost: 150, gaps: [220, 250, 280, 310, 340, 360] },
  { fighter: 'Henry',   baseFighter: 'Henry', key: 'special_super_arrow', cost: 200, gaps: [220, 250, 280, 310, 340, 360] },
  { fighter: 'John',    baseFighter: 'John',  key: 'special_force_field', cost: 100, gaps: [240, 270, 300, 330, 350, 360] },
  { fighter: 'John',    baseFighter: 'John',  key: 'special_biscuit',     cost: 250, gaps: [300, 320, 340, 350, 360, 380] },
  { fighter: 'Louis',   baseFighter: 'Louis', key: 'special_blastpush',   cost: 150, gaps: [240, 280, 320, 360] },
  { fighter: 'LouisEX', baseFighter: 'Louis', key: 'special_air_push',    cost: 100, gaps: [200, 240, 280, 320] },
];

for (const spec of COUNTER_MP_SPECS) {
  const arenas = pickArenas(spec.baseFighter, spec.gaps.length + 4);
  for (let i = 0; i < spec.gaps.length; i++) {
    const base = arenas[i % arenas.length];
    if (!base) { reject('fire_run_counter_mp', `no val arena for ${spec.fighter}`); continue; }
    const gap = spec.gaps[i];
    const firenFrame = FIREN_RUN_FRAMES[i % FIREN_RUN_FRAMES.length];
    const meExtra = spec.fighter === 'LouisEX'
      ? { id: 50, name: 'LouisEX' }
      : spec.fighter === 'Louis'
        ? { hp: Math.max(250, base.arena.me.hp ?? 350) }
        : {};
    const arenaA = placeFirenOnArena(base.arena, { meOverride: { ...meExtra, mp: spec.cost }, gap, firenFrame });
    const arenaB = placeFirenOnArena(base.arena, { meOverride: { ...meExtra, mp: spec.cost - 1 }, gap, firenFrame });
    if (!arenaA || !arenaB) { reject('fire_run_counter_mp', 'off stage'); continue; }

    const profile = profileFor(spec.fighter);
    const move = moveForOptionKey(profile, spec.key);
    if (!move || move.mp !== spec.cost || move.allowedWhenShort) {
      throw new Error(`Engine check counter MP failed for ${spec.fighter}.${spec.key}`);
    }

    // Engine check: on side A the counter genuinely lands before Firen's fire reaches us
    const { contactTick, states: firenStates } = simFirenRun(gap, firenFrame, 0, arenaA.me.id, arenaA.me.frame);
    const { engineLandTick } = simCounterEngine(arenaA.me.id, move, arenaA.answerTicks, firenStates);
    if (contactTick == null || engineLandTick == null || !(engineLandTick < contactTick)) {
      reject('fire_run_counter_mp', `counter_too_late(${spec.fighter}.${spec.key} gap=${gap} land=${engineLandTick} contact=${contactTick})`);
      continue;
    }

    const builtA = buildBothAsks(arenaA, spec.fighter);
    const builtB = buildBothAsks(arenaB, spec.fighter);
    const A = studentHalf(builtA.studentAsk);
    const B = studentHalf(builtB.studentAsk);
    const keysA = Object.keys(A.options);
    const keysB = Object.keys(B.options);
    if (keysA.length !== keysB.length || !keysA.every((k) => k in B.options)) {
      reject('fire_run_counter_mp', 'option_key_mismatch'); continue;
    }
    if (!(spec.key in A.options)) { reject('fire_run_counter_mp', 'counter_not_offered'); continue; }

    const diff = computeAskDiff(A, B);
    const crossesStandOff = spec.cost === profile.cheapestRangedMp;
    const allowed = (p) => p === 'state.me.mp' || (crossesStandOff && p === 'options.close_distance');
    const extra = diff.filter((p) => !allowed(p));
    if (!diff.includes('state.me.mp') || extra.length) {
      reject('fire_run_counter_mp', `extra_diff(${extra.join(',')})`); continue;
    }

    flipPairs.push({
      family: 'fire_run_counter_mp',
      id: `${base.run}/${base.tick}/fire_run_counter_mp-${spec.fighter}-${spec.key}-g${gap}`,
      run: base.run,
      names: { me: spec.fighter, threats: ['Firen'] },
      ruled_out: [spec.key],
      bad_side: 'B',
      why: `Firen in burn_run frame ${firenFrame} at gap ${gap} (contact@${contactTick}t). ${spec.key} costs ${spec.cost} MP and lands@${engineLandTick}t before contact. In A (mp=${spec.cost}), it is paid for and stops the run; in B (mp=${spec.cost - 1}), we are 1 MP short so the special cannot start.`,
      A,
      B,
      diff,
    });
  }
}

// -----------------------------------------------------------------------------
// Family 3: block_pose_plain_attack (logged val block pose B vs standing A)
// -----------------------------------------------------------------------------
const BLOCK_RULED_KEYS = ['punch', 'shoot', 'run_attack', 'dash_attack', 'jump_attack', 'jump_back', 'jump_up', 'jump_over'];
const blockCandidatesByFighter = new Map();

for (const item of loggedBlockPoses) {
  const a = item.arena;
  const t0 = a.threats[0];
  if (unhittable(t0)) { reject('block_pose_plain_attack', 'enemy_unhittable'); continue; }
  const mf = framesFor(a.me.id);
  const left = ticksToEnd(mf, a.me.frame, a.me.waiting ?? 0);
  const ansT = a.answerTicks ?? 3;
  if (!Number.isFinite(left) || left <= ansT) {
    reject('block_pose_plain_attack', 'pose_not_beyond_reply_lead'); continue;
  }

  const arenaA = { ...a, me: { ...a.me, frame: 0, waiting: 0 } };
  const arenaB = a;
  const builtA = buildBothAsks(arenaA, a.me.name);
  const builtB = buildBothAsks(arenaB, a.me.name);
  const A = studentHalf(builtA.studentAsk);
  const B = studentHalf(builtB.studentAsk);
  const teacherB = builtB.teacherAsk.questions.action.criteria;

  const keysA = Object.keys(A.options);
  const keysB = Object.keys(B.options);
  if (keysA.length !== keysB.length || !keysA.every((k) => k in B.options)) {
    reject('block_pose_plain_attack', 'option_key_mismatch'); continue;
  }

  const ruledOut = BLOCK_RULED_KEYS.filter((k) => k in A.options);
  // Require at least plain attack (punch/shoot), run_attack or dash_attack, and at least one jump
  const hasPlain = 'punch' in A.options || 'shoot' in A.options;
  const hasJump = ['jump_attack', 'jump_back', 'jump_up', 'jump_over'].some((k) => k in A.options);
  if (!hasPlain || !hasJump || ruledOut.length >= keysA.length) {
    reject('block_pose_plain_attack', 'missing_plain_or_jump'); continue;
  }

  // Verify at least one affordable Defend-combo special in frame 110's transitions stays unruled
  const f110Tr = mf[110]?.transitions ?? {};
  const unruledSpecials = keysA.filter((k) => {
    if (!k.startsWith('special_') || ruledOut.includes(k)) return false;
    const m = moveForOptionKey(builtB.profile, k);
    if (!m || !(m.input in f110Tr)) return false;
    return paid(String(teacherB[k] ?? ''), a.me.mp ?? 0);
  });
  if (!unruledSpecials.length) {
    reject('block_pose_plain_attack', 'no_affordable_f110_defend_special'); continue;
  }

  // Verify stance & pose_ticks_left and strict diff
  if (A.state.me.stance !== 'standing' || B.state.me.stance !== 'blocking' || !(B.state.me.pose_ticks_left > ansT)) {
    reject('block_pose_plain_attack', 'state_mismatch'); continue;
  }
  const diff = computeAskDiff(A, B);
  const expectedDiff = ['state.me.guard_state', 'state.me.pose_ticks_left', 'state.me.stance'];
  if (JSON.stringify(diff) !== JSON.stringify(expectedDiff)) {
    reject('block_pose_plain_attack', `unexpected_diff(${diff.join(',')})`); continue;
  }

  const list = blockCandidatesByFighter.get(a.me.name) ?? [];
  list.push({
    run: item.run,
    tick: item.tick,
    pair: {
      family: 'block_pose_plain_attack',
      id: `${item.run}/${item.tick}/block_pose_plain_attack`,
      run: item.run,
      names: { me: a.me.name, threats: [t0.name] },
      ruled_out: ruledOut,
      bad_side: 'B',
      why: `Logged val block pose (frame ${a.me.frame}, wait ${a.me.waiting ?? 0}, pose_ticks_left=${B.state.me.pose_ticks_left} > answerTicks=${ansT}). Frame 110 carries only Defend-combo transitions (${Object.keys(f110Tr).join(', ')}): [${ruledOut.join(', ')}] cannot start until the pose ends, while paid Defend-combo special(s) [${unruledSpecials.join(', ')}] start immediately and stay unruled.`,
      A,
      B,
      diff,
    },
  });
  blockCandidatesByFighter.set(a.me.name, list);
}

// Select 40 diverse block_pose_plain_attack pairs (4 per fighter across all 10 fighters, >= 20 ticks apart per run)
const BLOCK_PER_FIGHTER = 4;
for (const fighter of [...TAUGHT].sort()) {
  const cands = blockCandidatesByFighter.get(fighter) ?? [];
  const byRun = new Map();
  for (const c of cands) {
    if (!byRun.has(c.run)) byRun.set(c.run, []);
    byRun.get(c.run).push(c);
  }
  const runs = [...byRun.keys()].sort();
  const picked = [];
  const usedTicks = new Map();
  for (let pass = 0; pass < 10 && picked.length < BLOCK_PER_FIGHTER; pass++) {
    for (const r of runs) {
      if (picked.length >= BLOCK_PER_FIGHTER) break;
      const used = usedTicks.get(r) ?? [];
      const next = byRun.get(r).find((c) => used.every((ut) => Math.abs(ut - c.tick) >= 20));
      if (next) {
        picked.push(next.pair);
        used.push(next.tick);
        usedTicks.set(r, used);
      }
    }
  }
  flipPairs.push(...picked);
}

// =============================================================================
// Step 7: Inspect harness texts against R1-R6 for report
// =============================================================================
{
  const findings = [];
  for (const [id, name, mp, gap, key] of [
    [4, 'Henry', 250, 260, 'special_super_arrow'],
    [4, 'Henry', 250, 260, 'special_blastpush'],
    [2, 'John', 300, 320, 'special_force_field'],
    [2, 'John', 300, 320, 'special_biscuit'],
    [6, 'Louis', 250, 280, 'special_blastpush'],
    [50, 'LouisEX', 200, 260, 'special_air_push'],
  ]) {
    const base = pickArenas(name === 'LouisEX' ? 'Louis' : name, 1)[0];
    if (!base) continue;
    const a = placeFirenOnArena(base.arena, { meOverride: { id, name, mp }, gap, firenFrame: 258 });
    if (!a) continue;
    const { teacherAsk, studentAsk } = buildBothAsks(a, name);
    const tTxt = teacherAsk.questions.action.criteria[key] ?? '';
    const sTxt = studentAsk.questions.action.criteria[key] ?? '';
    findings.push({
      fighter: name,
      option: key,
      mentionsFireRunOrFire: /\bfire\b|\bburn/i.test(sTxt),
      studentText: sTxt,
      teacherTextDiffersSubstantially: tTxt !== sTxt && key === 'special_force_field',
    });
  }
  report.harnessTextFindings = findings;
}

// =============================================================================
// Step 8: Hard integrity & split assertions (Criteria 2, 3, 4)
// =============================================================================
const allUsedRuns = new Set();
const seenActionIds = new Set();
for (const r of fireRunRows) {
  if (!VAL_RUNS.has(r.run) || SEALED_RUNS.has(r.run)) throw new Error(`Split violation in fire_run: ${r.run}`);
  if (r.probe?.run !== r.run) throw new Error(`probe.run mismatch: ${r.id}`);
  if ('probe' in r.state || 'probe' in r.questions || 'probe' in r.questions.action) {
    throw new Error(`probe leaked inside ask: ${r.id}`);
  }
  if (seenActionIds.has(r.id)) throw new Error(`Duplicate fire_run id: ${r.id}`);
  seenActionIds.add(r.id);
  allUsedRuns.add(r.run);
  const wSum = Object.values(r.questions.action.target).reduce((s, v) => s + v, 0);
  if (Math.abs(wSum - 1) > 1e-5) throw new Error(`Target weights do not sum to 1: ${r.id}`);
  for (const tk of Object.keys(r.questions.action.target)) {
    if (!(tk in r.questions.action.options)) throw new Error(`Target ${tk} not in options: ${r.id}`);
  }
}

const seenFlipIds = new Set();
for (const p of flipPairs) {
  if (!VAL_RUNS.has(p.run) || SEALED_RUNS.has(p.run)) throw new Error(`Split violation in flips: ${p.run}`);
  if (seenFlipIds.has(p.id)) throw new Error(`Duplicate flip id: ${p.id}`);
  seenFlipIds.add(p.id);
  allUsedRuns.add(p.run);
  const kA = Object.keys(p.A.options), kB = Object.keys(p.B.options);
  if (kA.length !== kB.length || !kA.every((k) => k in p.B.options)) {
    throw new Error(`Option key mismatch in flip: ${p.id}`);
  }
  if (!p.ruled_out.length || !p.ruled_out.every((k) => k in p.A.options) || p.ruled_out.length >= kA.length) {
    throw new Error(`Invalid ruled_out in flip: ${p.id}`);
  }
}

// Check Criterion 3 number regex on this copy
let numberHits = 0;
const checkTexts = (opts, where) => {
  for (const [k, v] of Object.entries(opts)) {
    if (NUMBER_LEAK_RE.test(String(v))) {
      numberHits++;
      if (NUMBERS === 'learned') throw new Error(`Number leak in learned copy at ${where} [${k}]: ${v}`);
    }
  }
};
for (const r of fireRunRows) checkTexts(r.questions.action.options, r.id);
for (const p of flipPairs) { checkTexts(p.A.options, `${p.id}:A`); checkTexts(p.B.options, `${p.id}:B`); }
if (NUMBERS === 'shown' && numberHits === 0) throw new Error('Expected shown copy to contain damage/MP numbers');

// =============================================================================
// Step 9: Build report counts & write outputs
// =============================================================================
const fireByFighter = {}, fireByRule = {}, fireByTarget = {};
let fireLogged = 0, fireSyn = 0;
for (const r of fireRunRows) {
  bump(fireByFighter, r.character);
  bump(fireByRule, r.probe.rule);
  bump(fireByTarget, `${r.character}: ${Object.keys(r.questions.action.target).sort().join('+')}`);
  if (r.probe.synthetic) fireSyn++; else fireLogged++;
}

const flipByFamily = {}, flipByFamilyFighter = {};
for (const p of flipPairs) {
  bump(flipByFamily, p.family);
  bump(flipByFamilyFighter, `${p.family} / ${p.names.me}`);
}

report.splitCheck = {
  valRunsTotal: VAL_RUNS.size,
  sealedRunsTotal: SEALED_RUNS.size,
  usedRunsCount: allUsedRuns.size,
  allInVal: [...allUsedRuns].every((r) => VAL_RUNS.has(r)),
  zeroInSealed: [...allUsedRuns].every((r) => !SEALED_RUNS.has(r)),
  numberRegexHits: numberHits,
};
report.counts = {
  fire_run: {
    total: fireRunRows.length,
    logged: fireLogged,
    synthetic: fireSyn,
    byFighter: fireByFighter,
    byRule: fireByRule,
    byTarget: fireByTarget,
  },
  flips: {
    total: flipPairs.length,
    byFamily: flipByFamily,
    byFamilyAndFighter: flipByFamilyFighter,
  },
};
report.fire_run_rows = fireRunRowReports;

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(report.outputs.fire_run, fireRunRows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
writeFileSync(report.outputs.flips, flipPairs.map((p) => JSON.stringify(p)).join('\n') + '\n', 'utf8');
writeFileSync(report.outputs.report, JSON.stringify(report, null, 2) + '\n', 'utf8');

console.log(JSON.stringify({
  variant: report.variant,
  numbers: report.numbers,
  splitCheck: report.splitCheck,
  counts: report.counts,
  rejected: report.rejected,
}, null, 2));
