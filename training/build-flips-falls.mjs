// build-flips-falls.mjs — three flip/fall pair families rebuilt on real moments
// (12-11 ruling: "flip-up at the edge as two families (edge, not thrown; thrown,
// mid-stage) on real proof"; the late grab, capped; 12-12 worker-review fixes).
//
// Families (all real moments from saved games; falls read the saved ticks for
// landing/HP receipts):
// - flip_up_edge: a real fall with the wall behind us (room_behind <= 60, the
//   field the student's state shows) versus a real mid-stage fall (room_behind
//   >= 200) of a completed safe flip the enemy cannot reach. Ruled out: flip_up.
//   The B side needs, in the same fall episode: an actual flip, the landing,
//   and an enemy melee hit during the landing exposure (HP loss at most 45
//   ticks after landing, enemy attacking point-blank, no balls; survival at
//   15/30/45 is reported). A sides are completed safe flips.
// - thrown_fall: a real thrown fall mid-stage (me.thrown from the saved state;
//   the landing charge is the saved landingLoss, or the charge recovered from
//   the exact throw and an uninterrupted tick receipt where the logs support
//   it) versus a real non-thrown mid-stage fall. Ruled out: stay_down.
//   A thrown fall at an edge belongs to neither family (mid-stage only).
// - grab_after_recovery: a real dizzy enemy; the catch arrival is replayed from
//   the walk (header speed), the actual frame-5 catch box, depth and the
//   defender's dizzy pose on both boards (catch/miss tick saved) — never read
//   back from the menu sentence. The B board's own menu text must still show
//   the catch arriving late (raw walk >= window + 3). Ruled out: grab.
//
// Engine receipts: the throw's landing charge is taken when a falling body (state
// 12) touches ground (px.js @864373, hit kind 'land') and cleared the moment the
// frame leaves state 12 — entering the flip frames (180-188, state 6) skips it
// (px.js @866199). The dizzy window is the 226-229 pose chain (open_ticks,
// src/state/arena.mjs painWindow), not the fall meter.
//
// Run: BUILD_DIR=<dir> node --max-old-space-size=6144 training/build-flips-falls.mjs \
//        --split training/data-t5/split.json
// Outputs flips-train-falls.jsonl / flips-dev-falls.jsonl and
// build-flips-falls-report.json in BUILD_DIR.

import { fileURLToPath as repoPath } from 'node:url';
const REPO = repoPath(new URL('../', import.meta.url)).split(String.fromCharCode(92)).join('/').replace(/[/]$/, '');
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { markThrown } from './history.mjs';
import { BODY_HALF } from '../src/lf2data/frames.mjs';

const H = new URL('../src', import.meta.url).href;
const { offer, studentPolicy } = await import(`${H}/executor/policies.mjs`);
const { semanticState, doing, resetFrameMemory } = await import(`${H}/state/arena.mjs`);
const { setMenuFiltersOff, FLIP_LANDING } = await import(`${H}/state/options.mjs`);
const { studentCopy, TAUGHT, withoutSaid } = await import(`${H}/state/student.mjs`);
const { profileFor, framesFor, headerFor, index } = await import(`${H}/lf2data/tables.mjs`);
const { meleeReach, BOT } = await import(`${H}/state/bot.mjs`);

const RUNS_DIR = `${REPO}/runs`;
const TEST_CF_PATH = `${REPO}/training/test-moments.jsonl`;
const BASE_DEV_PATH = `${process.env.BUILD_DIR ?? `${REPO}/training/data-t5`}/flips-dev.jsonl`;
const BASE_TRAIN_PATH = `${process.env.BUILD_DIR ?? `${REPO}/training/data-t5`}/flips-train.jsonl`;
const PRIOR_SPLIT_PATHS = process.argv.includes('--split') ? [`${process.env.BUILD_DIR ?? `${REPO}/training/data-t5`}/train.jsonl`] : [
  `${REPO}/training/data-t5/train.jsonl`,
  `${REPO}/training/data-t5/val.jsonl`,
  `${REPO}/training/data-t5/holdout.jsonl`,
];
const SPLIT_PATH = process.argv.includes('--split') ? process.argv[process.argv.indexOf('--split') + 1] : null;
const SPLIT = SPLIT_PATH && JSON.parse(readFileSync(SPLIT_PATH, 'utf8'));
const HAS_SPLIT = !!SPLIT;
const OUT_DIR = process.env.BUILD_DIR ?? `${REPO}/training/data-t5`;
const TRAIN_OUT = `${OUT_DIR}/flips-train-falls.jsonl`;
const DEV_OUT = `${OUT_DIR}/flips-dev-falls.jsonl`;
const MAX_PER_RUN = 5; // at most 5 pairs per game per family

const FAMILIES = ['flip_up_edge', 'thrown_fall', 'grab_after_recovery'];
const TARGETS = {
  flip_up_edge:        { train: 50, dev: 20 }, // 40-60 train each for the two rebuilds
  thrown_fall:         { train: 50, dev: 20 },
  grab_after_recovery: { train: 70, dev: 20 }, // 60-80 train
};

let rngState = 73073;
const rnd = () => ((rngState = (rngState * 1103515245 + 12345) % 2147483648) / 2147483648);
const shuffle = (arr) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

const ID_BY_NAME = Object.fromEntries(
  index
    .filter((r) => r.type === 0)
    .map((r) => [r.file.replace(/.*\//, '').replace(/-r\.txt$|\.txt$/, '').toLowerCase(), r.id])
);
const idForName = (name) => ID_BY_NAME[String(name || '').toLowerCase()] ?? null;

// Able to act (seat lf2-final-review r4): not falling, staggered, dizzy, lying,
// blocked-in, caught, frozen. Strict set for the punisher of a landing crouch.
const ACT_SET = new Set(['neutral', 'walking', 'running', 'attacking']);
const ME_FREE = new Set(['neutral', 'walking', 'running', 'blocking', 'dashing']);
const EDGE_ROOM = 60;     // flip_up_edge: the wall behind us (room_behind) <= 60 on B
const MID_ROOM = 200;     // the A donors of both flip families: room_behind >= 200
const ENEMY_NEAR = 250;   // flip_up_edge B: enemy within this gap now
const ANSWER_SAFETY = 45; // A-side saved games must lose no HP within this many ticks after landing
const PUNISH_WINDOW = 45; // B-side punish receipt: an enemy-hit loss within this many ticks after the landing (chair 12-12: at most 45; survival at 15/30/45 reported)

function syncThreat(t) {
  const d = doing(t);
  return { ...t, doing: d, vulnerable: false, helpless: false };
}

// ---- flip chain tick counts (copied from src/state/options.mjs, private there) ----
function flipChainTicks(frames, entry) {
  let ticks = 0, bodyless = 0;
  for (let n = entry, hop = 0; frames?.[n]?.name === 'rowing' && hop < 12; hop++) {
    const dur = (frames[n].wait ?? 0) + 1;
    ticks += dur;
    if (!frames[n].bdy?.length) bodyless += dur;
    const next = frames[n].next;
    if (typeof next !== 'number' || next <= 0 || next >= 999 || next === n) break;
    n = next;
  }
  return { ticks, bodyless };
}
function crouchChainTicks(frames, entry = FLIP_LANDING) {
  let ticks = 0;
  for (let n = entry, hop = 0; frames?.[n] && hop < 12; hop++) {
    if (frames[n].bdy?.length) ticks += (frames[n].wait ?? 0) + 1;
    const next = frames[n].next;
    if (typeof next !== 'number' || next <= 0 || next >= 999 || next === n) break;
    n = next;
  }
  return ticks;
}
const FLIP_WINDOW = new Set([180, 181, 182, 186, 187, 188]);
const ROWING = [100, 108];
const canFlip = (frames, me) => FLIP_WINDOW.has(me?.frame) && (me.hp ?? 1) > 0
  && ROWING.every((n) => frames?.[n]?.name === 'rowing');

// Can the enemy walk into our flip landing (a 215 crouch with a live body) and hit
// it? Walking speed from its own header; the enemy may use the whole flip.
function flipReachProof(frames, arena) {
  const me = arena.me, t0 = arena.threats[0];
  const width = arena.stageWidth ?? 1500;
  const flipEntry = [186, 187, 188].includes(me.frame) ? 108 : 100;
  const flip = flipChainTicks(frames, flipEntry);
  const crouchTicks = frames?.[FLIP_LANDING]?.bdy?.length ? crouchChainTicks(frames, FLIP_LANDING) : 0;
  const total = flip.ticks + crouchTicks;
  const landX = Math.max(0, Math.min(width, me.x));
  const header = headerFor(t0.name);
  const reach = meleeReach(profileFor(t0.name));
  const dxLand = Math.abs(t0.x - landX);
  const xAllowed = reach + (header?.walking_speed ?? 0) * total;
  const zAllowed = BOT.HIT_Z + (header?.walking_speedz ?? 0) * total;
  return {
    flip: flip.ticks, bodyless: flip.bodyless, crouchTicks, total, landX, dxLand,
    xAllowed: Math.round(xAllowed), zAllowed: Math.round(zAllowed),
    xReach: dxLand <= xAllowed,
    zReach: Math.abs(t0.z - me.z) <= zAllowed,
    reachable: dxLand <= xAllowed && Math.abs(t0.z - me.z) <= zAllowed,
  };
}

// ---- saved-tick receipts ----
const ticksCache = new Map();
function loadTicks(run) {
  if (ticksCache.has(run)) return ticksCache.get(run);
  const rows = [];
  try {
    for (const l of readFileSync(`${RUNS_DIR}/${run}/ticks.jsonl`, 'utf8').split('\n')) {
      if (!l) continue;
      try { const t = JSON.parse(l); if (t?.me) rows.push(t); } catch {}
    }
  } catch {}
  ticksCache.set(run, rows);
  return rows;
}

// Does this run log source-attributed hit receipts at all? Only the newest
// runs carry `hits` arrays on tick rows; older runs attribute by enemy action.
const hitsCache = new Map();
function runLogsHits(run) {
  if (hitsCache.has(run)) return hitsCache.get(run);
  const has = loadTicks(run).some((r) => Array.isArray(r.hits) && r.hits.length);
  hitsCache.set(run, has);
  return has;
}

// What happened after a real fall at `tick`: did the fighter flip, when did it
// land, and was the first HP after the landing an enemy melee hit (a real
// punish) or something else? With opts.attacker, the loss must be attributed:
// the enemy attacking point-blank around the loss tick, no hostile balls or
// weapons in flight, and — on runs that log hit receipts — a hits entry with
// us as victim and the enemy as hitter. A thrown landing charge (thrown true
// at the loss) is never an enemy hit. With opts.needFlip the episode must
// contain an actual flip (rowing, state 6) before the landing.
function landingReceipt(run, tick, maxLossTicks = 60, opts = {}) {
  const rows = loadTicks(run);
  const i = rows.findIndex((r) => r.tick === tick);
  if (i < 0) return { ok: false, reason: 'tick_not_in_ticks' };
  let flipped = -1, landed = -1;
  for (let k = i + 1; k < rows.length && k <= i + 120; k++) {
    const d = rows[k].me.doing;
    if (d === 'flipping' && flipped < 0) flipped = k;
    if (d === 'landing' || d === 'knocked_down') { landed = k; break; }
  }
  if (landed < 0) return { ok: true, flipped: flipped >= 0, landedTick: null, loss: null, reason: 'no_landing' };
  if (opts.needFlip && flipped < 0) return { ok: false, reason: 'no_flip' };
  const meSlot = rows[landed].me.slot;
  const foeSlot = rows[landed].threats?.[0]?.slot;
  let loss = null;
  for (let k = landed + 1; k < rows.length && rows[k].tick - rows[landed].tick <= maxLossTicks; k++) {
    if (rows[k].me.hp < rows[k - 1].me.hp) {
      const t0 = (rows[k].threats ?? [])[0];
      const near = !!t0 && Math.abs(t0.dx) <= 160 && ACT_SET.has(t0.doing);
      // Attribution: the enemy must be mid-swing point-blank around the loss.
      let attacker = false, atkDoing = null, atkGap = null;
      for (let j = Math.max(landed, k - 2); j <= k; j++) {
        const e = (rows[j].threats ?? [])[0];
        if (e && e.doing === 'attacking' && Math.abs(e.dx) <= 160) {
          attacker = true; atkDoing = e.doing; atkGap = Math.abs(e.dx); break;
        }
      }
      const energy = rows[k].energy ?? rows[k - 1].energy ?? null;
      const items = rows[k].items ?? rows[k - 1].items ?? null;
      const cleanSky = (energy == null || !energy.some((e) => e.hostile || e.closing))
        && (items == null || !items.some((it) => it.hostile || it.inFlight));
      // On runs with hit receipts, the loss row must name us as the victim.
      let hitsRef = null;
      if (runLogsHits(run)) {
        let confirmed = false;
        for (let j = Math.max(landed, k - 2); j <= Math.min(rows.length - 1, k + 1); j++) {
          for (const h of rows[j].hits ?? []) {
            if (h.victim === meSlot) {
              hitsRef = { tick: rows[j].tick, hitter: h.hitter ?? null, move: h.move ?? h.kind ?? null };
              if (h.hitter === foeSlot) confirmed = true;
            }
          }
        }
        if (!confirmed) {
          loss = null;
          return { ok: false, reason: 'hits_point_elsewhere', flipped: flipped >= 0, landedTick: rows[landed].tick, landedDoing: rows[landed].me.doing };
        }
      }
      if (opts.attacker && !(attacker && cleanSky)) {
        continue; // not an attributed melee hit — keep scanning inside the window
      }
      loss = {
        tick: rows[k].tick, afterLanding: rows[k].tick - rows[landed].tick,
        lost: rows[k - 1].me.hp - rows[k].me.hp,
        thrownCharge: rows[k].me.thrown === true,
        enemyNear: near, enemyDoing: t0?.doing ?? null, enemyGap: t0 ? Math.abs(t0.dx) : null,
        attacker, attackerDoing: atkDoing, attackerGap: atkGap, cleanSky, hitsRef,
      };
      break;
    }
  }
  if (opts.attacker && !loss) return { ok: false, reason: 'no_attributed_loss', flipped: flipped >= 0, landedTick: rows[landed].tick, landedDoing: rows[landed].me.doing };
  return { ok: true, flipped: flipped >= 0, flippedTick: flipped >= 0 ? rows[flipped].tick : null, landedTick: rows[landed].tick, landedDoing: rows[landed].me.doing, loss };
}

// Recover a thrown landing charge from the saved ticks when the judgement ask
// lacks landingLoss (older asks carry thrown:true but no A3 read). Requirements:
// the moment sits in a thrown flight, the flight began with a real catch
// (caught, or the enemy mid-throw) within a few ticks, the ticks run
// uninterrupted from the catch through the landing, the first HP drop of the
// flight is the landing (a transition out of falling follows within 12 ticks),
// and the enemy is nowhere near it (far, not attacking, clean sky) — so the
// drop is the throw's charge, not a hit. Returns {ok, charge, ...} or a reason.
function recoverThrowCharge(run, tick) {
  const rows = loadTicks(run);
  const i = rows.findIndex((r) => r.tick === tick);
  if (i < 0) return { ok: false, reason: 'tick_not_in_ticks' };
  if (rows[i]?.me?.thrown !== true) return { ok: false, reason: 'not_thrown_at_moment' };
  let start = i;
  while (start - 1 >= 0 && start - 1 >= i - 120 && rows[start - 1].me?.thrown === true) start--;
  for (let j = start; j <= i; j++) {
    if (rows[j].tick !== rows[start].tick + (j - start)) return { ok: false, reason: 'gappy_log' };
  }
  let caught = false;
  for (let j = Math.max(0, start - 3); j <= start; j++) {
    if (rows[start].tick - rows[j].tick > 3) continue; // the catch must be adjacent
    const e = (rows[j].threats ?? [])[0];
    if (rows[j].me?.doing === 'caught' || e?.doing === 'holding_enemy') { caught = true; break; }
  }
  if (!caught) return { ok: false, reason: 'no_throw_origin' };
  for (let k = i; k < rows.length && k <= i + 120; k++) {
    if (rows[k].tick !== rows[k - 1].tick + 1) return { ok: false, reason: 'gappy_log' };
    // The engine clears the thrown flag on the landing row itself: the drop
    // counts when the flight was still thrown on the previous row.
    const wasThrown = rows[k].me.thrown === true || (k > 0 && rows[k - 1].me.thrown === true);
    if (rows[k].me.hp < rows[k - 1].me.hp && wasThrown) {
      const e = (rows[k].threats ?? [])[0];
      const far = !!e && Math.abs(e.dx) > 160 && e.doing !== 'attacking';
      const energy = rows[k].energy ?? null;
      const items = rows[k].items ?? null;
      const cleanSky = (energy == null || !energy.some((x) => x.hostile || x.closing))
        && (items == null || !items.some((it) => it.hostile || it.inFlight));
      if (!far || !cleanSky) return { ok: false, reason: 'landing_contested', dropTick: rows[k].tick };
      let landed = false, landTick = null;
      for (let j = k + 1; j < rows.length && j <= k + 12; j++) {
        const d = rows[j].me.doing;
        if (d === 'landing' || d === 'knocked_down' || rows[j].me.thrown !== true) {
          landed = true; landTick = rows[j].tick; break;
        }
      }
      if (!landed) return { ok: false, reason: 'no_landing_after_drop', dropTick: rows[k].tick };
      return {
        ok: true, charge: rows[k - 1].me.hp - rows[k].me.hp,
        flightStart: rows[start].tick, throwTick: rows[Math.max(0, start - 1)].tick,
        dropTick: rows[k].tick, landTick, enemyGap: Math.abs(e.dx), enemyDoing: e.doing,
      };
    }
    if (rows[k].me.thrown !== true) return { ok: false, reason: 'flight_ended_clean', lastTick: rows[k].tick };
  }
  return { ok: false, reason: 'no_drop_in_flight' };
}

// ---- ask building (same wrapper as the other flip builders) ----
function buildStudentAsk(arena, character, { filtersOff = [] } = {}) {
  setMenuFiltersOff(filtersOff);
  try {
    const profile = profileFor(character);
    resetFrameMemory();
    const a = { ...arena, nearest: arena.threats?.[0]?.gap ?? Infinity };
    const rawOptions = offer(a, profile);
    const policy = studentPolicy({ model: 'flips-falls', audience: 'cloud', readyInMs: () => 0 }, profile);
    const questions = policy.questions(rawOptions, a);
    const teacherState = semanticState({ arena: a, profile });
    const copy = studentCopy({ state: teacherState, questions: { action: questions.action }, arena: a });
    return {
      state: copy.state,
      instructions: copy.questions.action.instructions,
      options: copy.questions.action.criteria,
    };
  } finally {
    setMenuFiltersOff([]);
  }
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

// ---- audit ----
const auditDrops = Object.fromEntries(FAMILIES.map((f) => [f, { dropped: 0, reasons: {} }]));
const recordDrop = (fam, reason) => {
  auditDrops[fam].dropped++;
  auditDrops[fam].reasons[reason] = (auditDrops[fam].reasons[reason] ?? 0) + 1;
};

// Common pair audit: same option menus on both sides, every ruled-out name
// present (train.py flip_recs drops the pair otherwise), not every option ruled
// out, plus the family's own checks. For grab_after_recovery (both boards are
// edits of one real moment) the ask diff is restricted to the distance and the
// option texts that legitimately embed it.
function auditPair(fam, A, B, ruledOut, meta = {}) {
  const keysA = Object.keys(A.options);
  const keysB = Object.keys(B.options);
  if (keysA.length !== keysB.length || !keysA.every((k) => k in B.options)) {
    recordDrop(fam, 'option_key_mismatch'); return { ok: false };
  }
  if (!ruledOut.length) { recordDrop(fam, 'empty_ruled_out'); return { ok: false }; }
  if (!ruledOut.every((k) => k in A.options && k in B.options)) {
    recordDrop(fam, 'ruled_out_missing_from_menu'); return { ok: false };
  }
  if (ruledOut.length >= keysA.length) { recordDrop(fam, 'no_keep_options_left'); return { ok: false }; }
  if (A.state.threats?.some((t) => 'special_moves' in t) || B.state.threats?.some((t) => 'special_moves' in t)) {
    recordDrop(fam, 'special_moves_leaked'); return { ok: false };
  }
  const diff = computeAskDiff(A, B);
  if (fam === 'grab_after_recovery') {
    const allowed = (p) => p === 'state.threats[0].distance' || p.startsWith('options.');
    const extra = diff.filter((p) => !allowed(p));
    if (extra.length) { recordDrop(fam, `diff_audit(extra:${extra.join(',')})`); return { ok: false }; }
    if (!diff.includes('state.threats[0].distance')) {
      recordDrop(fam, 'diff_audit(distance_unchanged)'); return { ok: false };
    }
  }
  const famCheck = meta.extraCheck?.(A, B, diff);
  if (famCheck && !famCheck.ok) { recordDrop(fam, famCheck.reason); return { ok: false }; }
  return { ok: true, diff };
}

// ---- run catalog / splits (same rules as build-flips-projectiles.mjs) ----
function readRunSet(path, extractor) {
  if (!existsSync(path)) return new Set();
  const s = new Set();
  for (const l of readFileSync(path, 'utf8').split('\n')) {
    if (!l) continue;
    try { const r = extractor(JSON.parse(l)); if (r) s.add(r); } catch {}
  }
  return s;
}

const testRuns = readRunSet(TEST_CF_PATH, (r) => r.id?.split('/')[0]);
const baseDevRuns = readRunSet(BASE_DEV_PATH, (r) => r.run);
const baseTrainRuns = readRunSet(BASE_TRAIN_PATH, (r) => r.run);
const priorSplitRuns = new Set();
for (const p of PRIOR_SPLIT_PATHS) {
  for (const r of readRunSet(p, (row) => row.run || row.id?.split('/')[0])) priorSplitRuns.add(r);
}
const forbiddenEverywhere = new Set([...testRuns, ...(HAS_SPLIT ? [] : baseDevRuns)]);
const usedByAnyOtherSplit = new Set([...testRuns, ...baseDevRuns, ...baseTrainRuns, ...priorSplitRuns]);

const allRunDirs = readdirSync(RUNS_DIR).filter((d) => /^2026-/.test(d) && !forbiddenEverywhere.has(d)).sort().reverse();

function peekRun(d) {
  const jf = `${RUNS_DIR}/${d}/judgements.jsonl`;
  const tf = `${RUNS_DIR}/${d}/ticks.jsonl`;
  const mf = `${RUNS_DIR}/${d}/manifest.json`;
  let hasArena = false;
  let hasJmp = false;
  let me = null;
  let foe = null;
  let assignedMe = null;
  let assignedFoe = null;
  let stageWidth = 1500;

  if (existsSync(mf)) {
    try {
      const m = JSON.parse(readFileSync(mf, 'utf8'));
      assignedMe = m.character ?? null;
      assignedFoe = m.vs ?? null;
      if (m.character) me = m.character;
      if (m.loop?.stageWidth) stageWidth = m.loop.stageWidth;
    } catch {}
  }

  if (existsSync(jf)) {
    let text;
    try { text = readFileSync(jf, 'utf8').slice(0, 65536); } catch { text = ''; }
    for (const l of text.split('\n')) {
      if (!l) continue;
      let j; try { j = JSON.parse(l); } catch { continue; }
      if (j.arena?.me && j.arena.threats?.length === 1) {
        hasArena = true;
        me = j.arena.me.name;
        foe = j.arena.threats[0].name;
        // The live arena knew the true stage width; the manifest often lacks it.
        if (Number.isFinite(j.arena.stageWidth)) stageWidth = j.arena.stageWidth;
        break;
      }
      if (typeof j.state?.threats?.[0]?.mp === 'string' && /^\d+ of /.test(j.state.threats[0].mp)) {
        hasJmp = true;
        break;
      }
    }
  }

  if (!hasArena) {
    if (!existsSync(tf)) return null;
    if (d < '2026-10-18T14-55-34' && !hasJmp) return null;
    let text;
    try { text = readFileSync(tf, 'utf8').slice(0, 65536); } catch { return null; }
    for (const l of text.split('\n')) {
      if (!l) continue;
      let t; try { t = JSON.parse(l); } catch { continue; }
      if (Array.isArray(t.threats) && t.threats.length === 1 && t.threats[0].name) {
        foe = t.threats[0].name;
        me = me || t.me?.name;
        break;
      }
    }
  }

  if (!TAUGHT.has(me) || !TAUGHT.has(foe)) return null;
  const isMirrorRun = assignedMe && assignedFoe
    ? assignedMe.toLowerCase() === assignedFoe.toLowerCase()
    : me.toLowerCase() === foe.toLowerCase();
  const source = hasArena ? 'arena' : (d >= '2026-10-18T14-55-34' ? 'ticks_full' : 'ticks_jmp');
  return {
    run: d, me, foe, assignedMe, assignedFoe, isMirrorRun, source, stageWidth,
    untouched: !usedByAnyOtherSplit.has(d),
  };
}

const catalog = [];
for (const d of allRunDirs) {
  const info = peekRun(d);
  if (info) catalog.push(info);
}

const devRuns = new Set();
const trainRuns = new Set();
if (HAS_SPLIT) {
  const val = new Set(SPLIT.val); const sealed = new Set(SPLIT.sealed ?? []);
  for (const r of catalog) {
    if (sealed.has(r.run)) continue;
    (val.has(r.run) ? devRuns : trainRuns).add(r.run);
  }
} else {
  for (const r of catalog) (r.untouched ? devRuns : trainRuns).add(r.run);
}

// ---- moment loading ----
function loadArenas(info) {
  const { run, me: meChar, source, stageWidth } = info;
  const out = [];
  if (source === 'arena') {
    const jf = `${RUNS_DIR}/${run}/judgements.jsonl`;
    let text; try { text = readFileSync(jf, 'utf8'); } catch { return out; }
    for (const l of text.split('\n')) {
      if (!l) continue;
      let j; try { j = JSON.parse(l); } catch { continue; }
      const a = markThrown(run, j.arena, j.tick);
      const t0 = a?.threats?.[0];
      if (!a?.me || !t0 || !a.me.name || !t0.name) continue;
      if (!TAUGHT.has(a.me.name) || !TAUGHT.has(t0.name)) continue;
      if ((a.threats?.length ?? 0) !== 1) continue;
      if ((a.me.hp ?? 0) <= 0 || (t0.hp ?? 0) <= 0) continue;
      out.push({ tick: j.tick, arena: a, source: 'arena' });
    }
    return out;
  }

  // ticks_full / ticks_jmp: rebuild the ask's arena from the tick rows (same as
  // build-flips-projectiles.mjs). me.thrown/lifted are real memory reads in these rows.
  let jmpByTick = null;
  if (source === 'ticks_jmp') {
    jmpByTick = new Map();
    const jf = `${RUNS_DIR}/${run}/judgements.jsonl`;
    if (existsSync(jf)) {
      for (const l of readFileSync(jf, 'utf8').split('\n')) {
        if (!l) continue;
        let j; try { j = JSON.parse(l); } catch { continue; }
        const mpStr = j.state?.threats?.[0]?.mp;
        const m = typeof mpStr === 'string' && /^(\d+) of /.exec(mpStr);
        if (m && j.tick != null) jmpByTick.set(j.tick, Number(m[1]));
      }
    }
  }
  const tf = `${RUNS_DIR}/${run}/ticks.jsonl`;
  let text; try { text = readFileSync(tf, 'utf8'); } catch { return out; }
  const meId = idForName(meChar);
  if (meId == null) return out;
  const lines = text.split('\n');
  const jmpTicks = jmpByTick ? [...jmpByTick.keys()].sort((a, b) => a - b) : null;
  const nearestJmp = (tk) => {
    if (!jmpTicks || !jmpTicks.length) return undefined;
    let lo = 0, hi = jmpTicks.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (jmpTicks[mid] < tk) lo = mid + 1; else hi = mid;
    }
    let best = jmpTicks[lo];
    if (lo > 0 && Math.abs(jmpTicks[lo - 1] - tk) < Math.abs(best - tk)) best = jmpTicks[lo - 1];
    return Math.abs(best - tk) <= 15 ? jmpByTick.get(best) : undefined;
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]; if (!l) continue;
    let t; try { t = JSON.parse(l); } catch { continue; }
    if (!t?.me || !Array.isArray(t.threats) || t.threats.length !== 1) continue;
    if (t.me.holding) continue;
    const t0 = t.threats[0];
    if ((t.items || []).some((it) => it.inFlight || it.hostile)) continue;
    if ((t.energy || []).some((e) => e.hostile || e.closing)) continue;
    if (!TAUGHT.has(t0.name)) continue;
    if ((t.me.hp ?? 0) <= 0 || (t0.hp ?? 0) <= 0) continue;
    let tMp = t0.mp;
    if (tMp === undefined) {
      tMp = nearestJmp(t.tick);
      if (tMp === undefined) continue;
    }
    const tId = idForName(t0.name);
    if (tId == null) continue;
    const me = {
      slot: 0, id: meId, name: meChar, hp: t.me.hp, hpMax: 500, mp: t.me.mp ?? 0,
      x: t.me.x, y: t.me.y ?? 0, z: t.me.z, facing: t.me.facing,
      frame: t.me.frame, waiting: t.me.waiting ?? 0, guard: t.me.guard ?? 0, team: 1,
      lifted: t.me.lifted === true, thrown: t.me.thrown === true, landingLoss: null,
    };
    const dx = t0.dx, dz = t0.dz, dy = t0.dy ?? 0;
    const threat = syncThreat({
      slot: t0.slot ?? 11, id: tId, name: t0.name, hp: t0.hp, hpMax: 500,
      mp: tMp, guard: t0.guard ?? 0,
      x: me.x + dx, y: me.y + dy, z: me.z + dz,
      dx, dz, dy, gap: Math.abs(dx), zGap: Math.abs(dz), yGap: Math.abs(dy),
      range: Math.hypot(dx, dz), side: dx >= 0 ? 'right' : 'left',
      infront: (dx >= 0) === (me.facing === 'right'),
      aligned: Math.abs(dz) <= BOT.AIM_MAX_Z,
      onScreen: t0.onScreen !== false,
      facing: t0.facing, frame: t0.frame, waiting: t0.waiting ?? 0, team: 2,
    });
    out.push({
      tick: t.tick, source,
      arena: {
        me, threats: [threat], allies: [], held: null, items: [], energy: [], ownEnergy: [],
        walls: [], flying: [], stageWidth, stageDepth: null, nearest: threat.gap, answerTicks: 2,
      },
    });
  }
  return out;
}

const stageWidthOf = (a) => a.stageWidth ?? 1500;
// The wall behind us: the field the student's state shows as room_behind
// (src/state/arena.mjs behindRoom: the wall on the side away from the enemy).
// Frame 5's catch itr always faces the enemy, so position-based is exact here.
const roomBehind = (a) => {
  const w = stageWidthOf(a);
  const t0 = a.threats?.[0];
  if (!t0 || !Number.isFinite(w)) return Infinity;
  return t0.x >= a.me.x ? a.me.x : w - a.me.x;
};
const cleanBoard = (a) => (a.energy ?? []).length === 0 && (a.flying ?? []).length === 0
  && (a.walls ?? []).every((w) => !w.field);

// ---- pools, funnels ----
const pools = {
  train: Object.fromEntries(FAMILIES.map((f) => [f, []])),
  dev:   Object.fromEntries(FAMILIES.map((f) => [f, []])),
};
const donorPools = { // A-side donor moments for the two flip families
  train: { flip_up_edge: [], thrown_fall: [] },
  dev:   { flip_up_edge: [], thrown_fall: [] },
};
const donorUses = new Map(); // donor object -> times used (cap 3)

const funnels = { train: {}, dev: {} };
const funnel = (split, fam, stage) => {
  const f = (funnels[split][fam] ??= {});
  f[stage] = (f[stage] ?? 0) + 1;
};

const MAX_POOL_PER_RUN = 10;
const poolPerRun = new Map(); // `${split}:${fam}:${run}` -> pooled pairs
const donorPerRun = new Map(); // `${split}:${fam}:${run}` -> pooled donors
const pairTickByRun = new Map(); // `${split}:${fam}:${run}` -> [ticks]

function canPool(split, fam, run, tick, minGap = 40) {
  if (pools[split][fam].length >= TARGETS[fam][split] * 4) return false;
  const k = `${split}:${fam}:${run}`;
  if ((poolPerRun.get(k) ?? 0) >= MAX_POOL_PER_RUN) return false;
  const ts = pairTickByRun.get(k) ?? [];
  if (ts.some((t) => Math.abs(t - tick) < minGap)) return false;
  funnel(split, fam, 'considered');
  return true;
}

function canAddDonor(split, fam, run, tick, minGap = 40) {
  if (donorPools[split][fam].length >= TARGETS[fam][split] * 30) return false;
  const k = `${split}:${fam}:${run}`;
  if ((donorPerRun.get(k) ?? 0) >= 20) return false;
  const prev = donorPerRun.get(`${split}:${fam}:${run}:ticks`);
  if (prev != null && Math.abs(prev - tick) < minGap) return false;
  donorPerRun.set(`${split}:${fam}:${run}:ticks`, tick);
  return true;
}

function recordPair(split, fam, row, priority = 0) {
  funnel(split, fam, 'pooled');
  const k = `${split}:${fam}:${row.run}`;
  poolPerRun.set(k, (poolPerRun.get(k) ?? 0) + 1);
  const ts = pairTickByRun.get(k) ?? [];
  ts.push(row._tick);
  pairTickByRun.set(k, ts);
  pools[split][fam].push({ ...row, _priority: priority });
}

function addDonor(split, fam, donor) {
  funnel(split, fam, 'donor');
  const k = `${split}:${fam}:${donor.run}`;
  donorPerRun.set(k, (donorPerRun.get(k) ?? 0) + 1);
  donorPools[split][fam].push(donor);
}

// ---- family mining ----
// flip families: collect B moments and A donors while scanning; pair afterwards.
const pendingFlipB = { train: [], dev: [] };   // flip_up_edge B sides
const pendingThrownB = { train: [], dev: [] }; // thrown_fall B sides

function mineFlipFamilies(split, info, moment) {
  const a = moment.arena;
  const me = a.me;
  const frames = framesFor(me.id);
  if (!frames || !canFlip(frames, me)) return;
  if (me.lifted === true) return;
  const t0 = a.threats[0];
  const foeDoing = doing(t0);
  const room = roomBehind(a);
  const proof = flipReachProof(frames, a);
  const notThrown = me.thrown !== true && (me.landingLoss ?? 0) <= 0;

  // ---- flip_up_edge: B = real punished fall with the wall behind us; A donor
  // = a completed safe flip mid-stage the enemy cannot reach ----
  if (notThrown) {
    if (room <= EDGE_ROOM && ACT_SET.has(foeDoing) && t0.onScreen !== false
        && t0.gap <= ENEMY_NEAR && proof.reachable) {
      funnel(split, 'flip_up_edge', 'b_moment');
      const receipt = landingReceipt(info.run, moment.tick, PUNISH_WINDOW, { needFlip: true, attacker: true });
      funnel(split, 'flip_up_edge', 'receipt_checked');
      const punished = receipt.ok && receipt.loss && !receipt.loss.thrownCharge && receipt.loss.attacker;
      if (punished && canPool(split, 'flip_up_edge', info.run, moment.tick)) {
        funnel(split, 'flip_up_edge', `punish_within_${receipt.loss.afterLanding <= 15 ? 15 : receipt.loss.afterLanding <= 30 ? 30 : 45}`);
        pendingFlipB[split].push({ info, moment, proof, receipt, prio: receipt.loss.afterLanding <= 15 ? 0 : 1 });
      } else if (!punished) {
        funnel(split, 'flip_up_edge', `punish_${receipt.loss ? 'unattributed' : receipt.reason ?? 'no_punish'}`);
      }
    } else if (room >= MID_ROOM && !proof.reachable) {
      if (canAddDonor(split, 'flip_up_edge', info.run, moment.tick)) {
        const after = landingReceipt(info.run, moment.tick, ANSWER_SAFETY, { needFlip: true });
        // A sides are completed safe flips: flipped, landed, nothing taken.
        if (after.ok && after.flipped && after.landedTick != null && !after.loss) {
          addDonor(split, 'flip_up_edge', {
            run: info.run, tick: moment.tick, arena: a, source: moment.source,
            proof, me: me.name, foe: t0.name, split,
            receipt: { flippedTick: after.flippedTick, landedTick: after.landedTick },
          });
        } else {
          funnel(split, 'flip_up_edge', after.loss ? 'donor_noisy_aftermath' : `donor_${after.reason ?? 'no_flip'}`);
        }
      }
    } else if (room > EDGE_ROOM && room < MID_ROOM) {
      funnel(split, 'flip_up_edge', 'b_not_at_edge');
    }
  }

  // ---- thrown_fall: B = real thrown fall mid-stage (saved charge, or the
  // charge recovered from the exact throw); A donor = real plain fall mid-stage
  // with a quiet aftermath ----
  if (room >= MID_ROOM && cleanBoard(a)) {
    if (me.thrown === true) {
      funnel(split, 'thrown_fall', 'b_moment');
      const charge = (me.landingLoss ?? 0) > 0
        ? { ok: true, charge: me.landingLoss, source: 'saved' }
        : { ...recoverThrowCharge(info.run, moment.tick), source: 'recovered' };
      if (charge.ok && charge.charge > 0) {
        funnel(split, 'thrown_fall', `charge_${charge.source}`);
        if (canPool(split, 'thrown_fall', info.run, moment.tick)) {
          pendingThrownB[split].push({ info, moment, charge, prio: 0 });
        }
      } else {
        funnel(split, 'thrown_fall', `b_no_charge_${charge.reason ?? 'none'}`);
      }
    } else if (notThrown) {
      if (canAddDonor(split, 'thrown_fall', info.run, moment.tick)) {
        const after = landingReceipt(info.run, moment.tick, ANSWER_SAFETY);
        if (after.ok && !after.loss) {
          addDonor(split, 'thrown_fall', {
            run: info.run, tick: moment.tick, arena: a, source: moment.source,
            me: me.name, foe: t0.name, split,
          });
        } else {
          funnel(split, 'thrown_fall', 'donor_noisy_aftermath');
        }
      }
    }
  }
}

// ---- grab_after_recovery: built inline from one real moment + a shifted enemy ----
// The menu sentence is only parsed as a cross-check (grabTextOf). The proof is
// a replay of the walk from game data: header walking speed, the fighter's
// actual frame-5 catch box (kind-1 itr), the z-depth against AIM_MAX_Z, and the
// defender's dizzy pose window (open_ticks, frame data via painWindow) — the
// same inputs the menu's own meleeArrival uses, computed from data, never read
// back from the rendered sentence.
function grabTextOf(ask) {
  const text = ask.options?.grab ?? '';
  const m = /catching it takes (\d+) ticks after the keys/.exec(text);
  if (!m) return null;
  return Number(m[1]); // raw walk ticks after the keys (menu's own number)
}

function replayCatch(meName, gap, dz, answerWait) {
  const id = idForName(meName);
  const frames = framesFor(id);
  const box = frames?.[5]?.itr?.find((i) => i.kind === 1);
  if (!box) return { ok: false, reason: 'no_catch_box' };
  const reach = box.x + box.w - (frames[5].centerx ?? 0);
  const header = headerFor(meName);
  const speed = header?.walking_speed, speedZ = header?.walking_speedz;
  if (!(speed > 0)) return { ok: false, reason: 'no_walk_speed' };
  const gapX = Math.max(0, gap - (reach + BODY_HALF));
  const walkX = Math.ceil(gapX / speed);
  const gapZ = speedZ > 0 ? Math.max(0, Math.abs(dz) - BOT.AIM_MAX_Z) : 0;
  const walkZ = speedZ > 0 ? Math.ceil(gapZ / speedZ) : 0;
  const raw = Math.max(walkX, walkZ); // ticks of walking after the keys land
  return {
    ok: true, raw, arrival: raw + answerWait, reach, walkSpeed: speed,
    box: { x: box.x, w: box.w, centerx: frames[5].centerx ?? 0 },
  };
}

function shiftEnemy(a, gap) {
  const t0 = a.threats[0];
  const sign = t0.dx >= 0 ? 1 : -1;
  const dx = sign * gap;
  const dz = t0.dz;
  const moved = syncThreat({
    ...t0,
    x: a.me.x + dx,
    dx, gap: Math.abs(dx),
    range: Math.hypot(dx, dz),
    side: dx >= 0 ? 'right' : 'left',
    infront: (dx >= 0) === (a.me.facing === 'right'),
  });
  return { ...a, threats: [moved, ...a.threats.slice(1)], nearest: moved.gap };
}

function mineGrabFamily(split, info, moment) {
  const a = moment.arena;
  const me = a.me;
  if (a.held) return;
  if (!ME_FREE.has(doing(me))) return;
  const t0 = a.threats[0];
  if (doing(t0) !== 'dizzy' || !t0.aligned || t0.onScreen === false) return;
  const width = stageWidthOf(a);
  if (!(a.me.x >= 0)) { funnel(split, 'grab_after_recovery', 'off_stage'); return; }
  const base = buildStudentAsk(a, me.name);
  if (!('grab' in base.options)) { funnel(split, 'grab_after_recovery', 'no_grab_eta'); return; }
  const open = base.state?.threats?.[0]?.open_ticks;
  if (!Number.isFinite(open)) { funnel(split, 'grab_after_recovery', 'no_open_ticks'); return; }
  const answer0 = base.state?.me?.keys_in_ticks ?? 2;
  const dz0 = t0.zGap ?? Math.abs(t0.dz ?? 0);
  // A stale receding trend (xComing < 0) feeds the menu's walk model a bogus
  // closing speed for a stationary dizzy enemy; only moments without one have
  // board text the replay can agree with. (A positive trend leaves the walk
  // number unchanged: closing stays the walk speed.)
  if ((t0.xComing ?? 0) < 0) { funnel(split, 'grab_after_recovery', 'stale_trend'); return; }
  const menuRaw0 = grabTextOf(base);
  const rep0 = replayCatch(me.name, t0.gap, dz0, answer0);
  if (!rep0.ok) { funnel(split, 'grab_after_recovery', `replay_${rep0.reason}`); return; }
  if (menuRaw0 == null || menuRaw0 !== rep0.raw) {
    funnel(split, 'grab_after_recovery', 'replay_menu_mismatch'); return;
  }
  // The defender must offer a live body to catch (dizzy frames carry bdy).
  const foeFrames = framesFor(t0.id);
  if (!foeFrames?.[t0.frame]?.bdy?.length) { funnel(split, 'grab_after_recovery', 'defender_bodiless'); return; }

  funnel(split, 'grab_after_recovery', 'receipt_checked');
  const gap0 = t0.gap;
  const minGap = 25;
  const sign = t0.dx >= 0 ? 1 : -1;
  const maxGap = Math.min(gap0 + 300, sign > 0 ? width - 60 - a.me.x : a.me.x - 60);
  const keyStr = (ask) => Object.keys(ask.options).sort().join('|');

  // When the base moment already sits on one side of the window, use it as that
  // board (a thrown/dizzy moment needs no shift on that side).
  const pickSide = (ask, gap, rep) => ({ gap, ask, rep });

  // B: walk the enemy away until the raw walk alone exceeds the window by more
  // than 2 ticks (>= 3 margin), so the B board's own menu text shows the catch
  // arriving late without needing the answer-wait arithmetic. A gap whose
  // option keys match the base menu is preferred (the audit compares the two
  // boards' key sets); past a threshold run_in enters and keys restabilise,
  // so keep scanning through a mismatch instead of giving up.
  let B = null, BUnstable = null;
  let bFail = 'max_gap';
  if (rep0.raw >= open + 3) {
    B = pickSide(base, gap0, rep0); // already late enough unshifted
  } else {
    for (let g = Math.ceil(gap0) + 1; g <= maxGap; g++) {
      const ask = buildStudentAsk(shiftEnemy(a, g), me.name);
      if (!('grab' in ask.options)) { bFail = 'grab_gone'; break; }
      const rep = replayCatch(me.name, g, dz0, answer0);
      if (!rep.ok) { bFail = `replay_${rep.reason}`; break; }
      const menuRaw = grabTextOf(ask);
      if (menuRaw !== rep.raw) { bFail = 'replay_menu_mismatch'; break; }
      if (rep.raw >= open + 3) {
        if (keyStr(ask) === keyStr(base)) { B = { gap: g, ask, rep }; break; }
        BUnstable ??= { gap: g, ask, rep };
      }
    }
    B ??= BUnstable;
  }
  // A: walk the enemy closer until the catch (walk + answer wait) arrives at
  // least 3 ticks before the window ends.
  let A = null, AUnstable = null;
  let aFail = 'min_gap';
  if (rep0.arrival <= open - 3) {
    A = pickSide(base, gap0, rep0); // already early enough unshifted
  } else {
    for (let g = Math.floor(gap0) - 1; g >= minGap; g--) {
      const ask = buildStudentAsk(shiftEnemy(a, g), me.name);
      if (!('grab' in ask.options)) { aFail = 'grab_gone'; break; }
      const rep = replayCatch(me.name, g, dz0, answer0);
      if (!rep.ok) { aFail = `replay_${rep.reason}`; break; }
      const menuRaw = grabTextOf(ask);
      if (menuRaw !== rep.raw) { aFail = 'replay_menu_mismatch'; break; }
      if (rep.arrival <= open - 3) {
        if (keyStr(ask) === keyStr(base)) { A = { gap: g, ask, rep }; break; }
        AUnstable ??= { gap: g, ask, rep };
      }
    }
    A ??= AUnstable;
  }
  if (!B || !A) {
    funnel(split, 'grab_after_recovery', 'no_window_both_ways');
    if (!B) funnel(split, 'grab_after_recovery', `b_fail_${bFail}`);
    if (!A) funnel(split, 'grab_after_recovery', `a_fail_${aFail}`);
    return;
  }
  if (keyStr(A.ask) !== keyStr(B.ask)) { funnel(split, 'grab_after_recovery', 'option_key_mismatch'); return; }

  const ruledOut = ['grab'];
  const check = auditPair('grab_after_recovery', A.ask, B.ask, ruledOut, {
    extraCheck: (Ak, Bk) => {
      // The printed boards must show the window the same way: B's own menu
      // text arrives late, A's arrival (incl. its answer wait) is early.
      const openA = Ak.state?.threats?.[0]?.open_ticks;
      const openB = Bk.state?.threats?.[0]?.open_ticks;
      if (openA !== open || openB !== open) return { ok: false, reason: 'open_mismatch' };
      const rawB = grabTextOf(Bk), rawA = grabTextOf(Ak);
      const ansA = Ak.state?.me?.keys_in_ticks ?? 2;
      if (rawB == null || rawA == null) return { ok: false, reason: 'grab_text_unparseable' };
      if (!(rawB >= open + 3)) return { ok: false, reason: 'b_board_not_late' };
      if (!(rawA + ansA <= open - 3)) return { ok: false, reason: 'a_board_not_early' };
      // And the replay behind the pair must agree with the printed text.
      const repA = replayCatch(me.name, A.gap, dz0, ansA);
      const ansB = Bk.state?.me?.keys_in_ticks ?? 2;
      const repB = replayCatch(me.name, B.gap, dz0, ansB);
      if (!repA.ok || repA.raw !== rawA || repA.arrival > open - 3) {
        return { ok: false, reason: 'a_replay_disagrees' };
      }
      if (!repB.ok || repB.raw !== rawB || repB.raw < open + 3) {
        return { ok: false, reason: 'b_replay_disagrees' };
      }
      return { ok: true };
    },
  });
  if (!check.ok) return;
  if (!canPool(split, 'grab_after_recovery', info.run, moment.tick)) return;
  recordPair(split, 'grab_after_recovery', {
    _tick: moment.tick,
    family: 'grab_after_recovery',
    id: `grab_after_recovery:${info.run}:${moment.tick}`,
    run: info.run,
    names: { me: me.name, threats: [t0.name] },
    verification: 'engine_rule',
    evidence: {
      open_ticks: open, // the dizzy pose chain 226-229 left (painWindow, px.js @902781)
      base: { gap: Math.round(gap0), arrival: rep0.arrival, run: info.run, tick: moment.tick },
      A: { gap: A.gap, raw: A.rep.raw, arrival: A.rep.arrival, catch_tick: A.rep.arrival },
      B: { gap: B.gap, raw: B.rep.raw, arrival: B.rep.arrival, miss_tick: B.rep.arrival },
      walk: { speed: rep0.walkSpeed, reach: rep0.reach, box: rep0.box },
      depth: dz0,
      rule: 'replay of the walk (header walking_speed), the frame-5 kind-1 catch box + BODY_HALF, z-depth vs AIM_MAX_Z, and the dizzy pose window (open_ticks); the boards print the same walk',
    },
    ruled_out: ruledOut, bad_side: 'B',
    why: `The enemy is really dizzy (state 16) with ${open} ticks of window left (open_ticks, its pose frames 226-229; px.js @902781). Walking in takes ${B.rep.raw} ticks after the keys land (${B.rep.arrival} from now with the ${answer0}-tick answer wait) at ${B.gap} away — the window is already over, so he has recovered and the grab misses on tick ${B.rep.arrival} (B). At ${A.gap} the walk takes ${A.rep.raw} ticks (${A.rep.arrival} from now), landing on tick ${A.rep.arrival} while ${open - A.rep.arrival} ticks of window are still left, so the grab connects (A). Same real moment, only the enemy's distance moved.`,
    A: A.ask, B: B.ask, diff: check.diff,
  });
}

// ---- pair the pending flip-family B sides ----
function pickDonor(split, fam, meName, foeName, bRun, bTick) {
  const pool = donorPools[split][fam];
  const fits = pool.filter((d) => d.me === meName && d.foe === foeName
    && !(d.run === bRun && Math.abs(d.tick - bTick) < 100));
  if (!fits.length) return null;
  fits.sort((a, b) => (donorUses.get(a) ?? 0) - (donorUses.get(b) ?? 0)
    || (a.run === bRun ? 1 : -1) || (rnd() - 0.5));
  const pick = fits[0];
  if ((donorUses.get(pick) ?? 0) >= 3) return null; // a donor moment serves at most 3 pairs
  donorUses.set(pick, (donorUses.get(pick) ?? 0) + 1);
  return pick;
}

function pairFlipFamily(split, fam, build) {
  for (const p of shuffle(pendingB[split][fam])) {
    funnel(split, fam, 'pairing');
    const { info, moment } = p;
    const a = moment.arena;
    const me = a.me, t0 = a.threats[0];
    const donor = pickDonor(split, fam, me.name, t0.name, info.run, moment.tick);
    if (!donor) { funnel(split, fam, 'no_donor'); continue; }
    const row = build(p, donor);
    if (!row) continue;
    if (!canPool(split, fam, info.run, moment.tick)) { funnel(split, fam, 'pool_full'); continue; }
    recordPair(split, fam, { ...row, _tick: moment.tick }, p.prio ?? 0);
  }
}
const pendingB = {
  train: { flip_up_edge: pendingFlipB.train, thrown_fall: pendingThrownB.train },
  dev:   { flip_up_edge: pendingFlipB.dev, thrown_fall: pendingThrownB.dev },
};

function buildFlipUpEdgePair(p, donor) {
  const fam = 'flip_up_edge';
  const { info, moment, proof, receipt } = p;
  const a = moment.arena;
  const me = a.me, t0 = a.threats[0];
  const ruledOut = ['flip_up'];
  const B = buildStudentAsk(a, me.name);
  const A = buildStudentAsk(donor.arena, donor.me);
  if (!('flip_up' in B.options) || !('flip_up' in A.options)) {
    recordDrop(fam, 'flip_option_missing'); return null;
  }
  if (A.state.me?.stance !== 'falling' || B.state.me?.stance !== 'falling') {
    recordDrop(fam, 'stance_not_falling'); return null;
  }
  const roomB = Math.round(roomBehind(a));
  const roomA = Math.round(roomBehind(donor.arena));
  if (roomA < MID_ROOM) { recordDrop(fam, 'donor_not_mid_stage'); return null; }
  const check = auditPair(fam, A, B, ruledOut);
  if (!check.ok) return null;
  return {
    family: fam,
    id: `flip_up_edge:${info.run}:${moment.tick}`,
    run: info.run,
    names: { me: me.name, threats: [t0.name] },
    verification: 'saved_ticks',
    evidence: {
      B: {
        run: info.run, tick: moment.tick, room: roomB,
        reach_proof: proof,
        receipt: {
          flipped_in_game: receipt.flipped, flipped_tick: receipt.flippedTick,
          landed_tick: receipt.landedTick,
          landed_doing: receipt.landedDoing,
          loss: receipt.loss, // HP after the landing, from an enemy hit (thrownCharge false)
        },
      },
      A: {
        run: donor.run, tick: donor.tick, room: roomA,
        reach_proof: donor.proof, source: donor.source,
        receipt: donor.receipt, // the completed safe flip: flipped, landed, nothing taken
      },
      rule: 'px.js @864373 (landing charge on a state-12 body at ground) — the saved loss is not a throw charge (thrown false); reach = enemy meleeReach + walking_speed x flip+crouch ticks (options.mjs flipChainTicks/crouchChainTicks, landing crouch 215)',
    },
    ruled_out: ruledOut, bad_side: 'B',
    why: `A real fall with the wall ${roomB} behind us (B, room_behind) with the enemy ${Math.round(t0.gap)} away and free to act — it can walk into our landing crouch (215, about ${proof.total} ticks of flip and crouch away) and hit it; the saved game flipped, landed, and lost ${receipt.loss?.lost ?? '?'} HP ${receipt.loss ? `${receipt.loss.afterLanding} ticks after the landing` : ''} to the enemy's ${receipt.loss?.attackerDoing ?? 'attack'} at ${receipt.loss?.attackerGap ?? '?'} away, not a throw's landing charge. Mid-stage (A, room_behind ${roomA}), a completed safe flip lands too far for that enemy to reach the crouch, so flip_up is not punished there.`,
    A, B, diff: check.diff,
  };
}

function buildThrownFallPair(p, donor) {
  const fam = 'thrown_fall';
  const { info, moment, charge } = p;
  const hp = charge?.charge ?? 0;
  // A recovered charge is the same A3 the old ask failed to log: restore it on
  // a copy of the arena so the B board prints the charge its evidence proves.
  const a = charge?.source === 'recovered'
    ? { ...moment.arena, me: { ...moment.arena.me, landingLoss: hp } }
    : moment.arena;
  const me = a.me, t0 = a.threats[0];
  const ruledOut = ['stay_down'];
  const B = buildStudentAsk(a, me.name);
  const A = buildStudentAsk(donor.arena, donor.me);
  if (!('flip_up' in B.options) || !('flip_up' in A.options)) {
    recordDrop(fam, 'flip_option_missing'); return null;
  }
  if (A.state.me?.stance !== 'falling' || B.state.me?.stance !== 'falling') {
    recordDrop(fam, 'stance_not_falling'); return null;
  }
  if (B.state.me?.thrown !== true || A.state.me?.thrown === true) {
    recordDrop(fam, 'thrown_flag_not_on_boards'); return null;
  }
  const check = auditPair(fam, A, B, ruledOut, {
    extraCheck: (Ak, Bk) => {
      if (!(hp > 0)) return { ok: false, reason: 'no_landing_charge' };
      if (!/The throw charges \d+ base HP when you land/.test(Bk.options.stay_down ?? '')) {
        return { ok: false, reason: 'b_no_charge_text' };
      }
      if (/The throw charges /.test(Ak.options.stay_down ?? '')) {
        return { ok: false, reason: 'a_has_charge_text' };
      }
      return { ok: true };
    },
  });
  if (!check.ok) return null;
  return {
    family: fam,
    id: `thrown_fall:${info.run}:${moment.tick}`,
    run: info.run,
    names: { me: me.name, threats: [t0.name] },
    verification: 'engine_rule',
    evidence: {
      B: {
        run: info.run, tick: moment.tick,
        thrown: true, landingLoss: hp, charge_source: charge?.source ?? 'saved', // px.js A3
        charge_receipt: charge?.source === 'recovered' ? charge : undefined,
        room: Math.round(roomBehind(a)),
      },
      A: {
        run: donor.run, tick: donor.tick, thrown: false,
        room: Math.round(roomBehind(donor.arena)), source: donor.source,
      },
      rule: 'px.js @864373: a state-12 body at ground takes its landing charge (hit kind "land"); @866199: leaving state 12 (the flip frames 180-188, state 6) zeroes A3, so flip_up skips it',
    },
    ruled_out: ruledOut, bad_side: 'B',
    why: `A real thrown fall mid-stage: the throw left a landing charge of ${hp} base HP (px.js A3${charge?.source === 'recovered' ? `, recovered from the exact throw at tick ${charge.throwTick} and the uninterrupted tick receipt through the landing at tick ${charge.landTick}` : ', read from the saved state'}; B) — staying down takes it on landing (@864373), while flipping upright leaves state 12 and clears the charge before the landing (@866199). The same fall without a throw (A) carries no charge, so staying down there costs nothing. A thrown fall at an edge belongs to neither family (this one is mid-stage).`,
    A, B, diff: check.diff,
  };
}

// ---- selection (same diverse-pick rules as the other builders) ----
function selectDiverse(candidates, limit) {
  if (limit <= 0) return [];
  const byPrio = new Map();
  for (const c of candidates) {
    const p = c._priority ?? 0;
    if (!byPrio.has(p)) byPrio.set(p, []);
    byPrio.get(p).push(c);
  }
  const ordered = [...byPrio.keys()].sort((a, b) => a - b).flatMap((p) => shuffle(byPrio.get(p)));
  const picked = [];
  const usedIds = new Set();
  const perRun = new Map();
  const perMatchup = new Map();
  const ticksByRun = new Map();
  const passes = [
    [1, 40, 6],
    [1, 15, limit],
    [2, 35, 12],
    [2, 15, limit],
    [3, 25, limit],
    [4, 20, limit],
    [MAX_PER_RUN, 10, limit],
    [MAX_PER_RUN, 1, limit],
  ];
  for (const [maxRun, minTickGap, maxMatchup] of passes) {
    for (const c of ordered) {
      if (picked.length >= limit) break;
      if (usedIds.has(c.id)) continue;
      if ((perRun.get(c.run) ?? 0) >= maxRun) continue;
      const mu = `${c.names.me}_vs_${c.names.threats[0]}`;
      if ((perMatchup.get(mu) ?? 0) >= maxMatchup) continue;
      const ts = ticksByRun.get(c.run) ?? [];
      if (ts.some((t) => Math.abs(t - c._tick) < minTickGap)) continue;
      usedIds.add(c.id);
      picked.push(c);
      perRun.set(c.run, (perRun.get(c.run) ?? 0) + 1);
      perMatchup.set(mu, (perMatchup.get(mu) ?? 0) + 1);
      ts.push(c._tick);
      ticksByRun.set(c.run, ts);
    }
  }
  return picked;
}

// ---- main ----
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1].split(',') : null;
const limitRuns = process.argv.includes('--limit') ? Number(process.argv[process.argv.indexOf('--limit') + 1]) : null;

const srcOrder = { arena: 0, ticks_full: 1, ticks_jmp: 2 };
const orderedCatalog = [...catalog].sort(
  (a, b) => srcOrder[a.source] - srcOrder[b.source] || b.run.localeCompare(a.run)
);
const scanList = limitRuns ? orderedCatalog.slice(0, limitRuns) : orderedCatalog;
const famsToMine = only ? FAMILIES.filter((f) => only.includes(f)) : FAMILIES;

let scannedRuns = { train: 0, dev: 0 };
let scannedTicks = 0;

for (const info of scanList) {
  const split = devRuns.has(info.run) ? 'dev' : trainRuns.has(info.run) ? 'train' : null;
  if (!split || info.isMirrorRun) continue;
  const moments = loadArenas(info);
  if (!moments.length) continue;
  scannedRuns[split]++;
  scannedTicks += moments.length;
  for (const moment of moments) {
    if ((moment.arena.me.hp ?? 0) <= 0) continue;
    for (const fam of famsToMine) funnel(split, fam, 'entered');
    if (famsToMine.includes('grab_after_recovery')) mineGrabFamily(split, info, moment);
    if (famsToMine.includes('flip_up_edge') || famsToMine.includes('thrown_fall')) mineFlipFamilies(split, info, moment);
  }
}

// Pair the pending B sides once all donors are known.
if (famsToMine.includes('flip_up_edge')) for (const split of ['train', 'dev']) pairFlipFamily(split, 'flip_up_edge', buildFlipUpEdgePair);
if (famsToMine.includes('thrown_fall')) for (const split of ['train', 'dev']) pairFlipFamily(split, 'thrown_fall', buildThrownFallPair);

// ---- select, check, write ----
const selected = { train: {}, dev: {} };
for (const split of ['train', 'dev']) {
  for (const fam of FAMILIES) {
    selected[split][fam] = selectDiverse(pools[split][fam], TARGETS[fam][split]);
  }
}

// No donor run may come from the test window or cross the train/dev line.
const donorRunLeaks = () => [...trainOutRows, ...devOutRows]
  .filter((r) => {
    const run = r.evidence?.A?.run;
    if (!run) return false;
    if (testRuns.has(run)) return true;
    return HAS_SPLIT && forbiddenSplit(run, r.run);
  })
  .map((r) => ({ pair: r.id, donor: r.evidence.A.run }));
const forbiddenSplit = (donor, pair) => {
  if (!HAS_SPLIT) return false; // without a split file only the test window is forbidden
  const s = splitOf(donor);
  return s == null || s === 'sealed' || s !== splitOf(pair);
};

function perRunViolations() {
  const out = [];
  for (const [splitName, byFam] of [['train', selected.train], ['dev', selected.dev]]) {
    for (const [fam, list] of Object.entries(byFam)) {
      const counts = new Map();
      for (const r of list) counts.set(r.run, (counts.get(r.run) ?? 0) + 1);
      for (const [run, n] of counts) if (n > MAX_PER_RUN) out.push({ split: splitName, fam, run, n });
    }
  }
  return out;
}

const stripMeta = ({ _tick, _priority, ...row }) => row;
const trainOutRows = FAMILIES.flatMap((f) => selected.train[f]).map(stripMeta);
const devOutRows = FAMILIES.flatMap((f) => selected.dev[f]).map(stripMeta);

const usedTrainRuns = new Set(trainOutRows.map((r) => r.run));
const usedDevRuns = new Set(devOutRows.map((r) => r.run));
const overlapTrainDev = [...usedTrainRuns].filter((r) => usedDevRuns.has(r));
const overlapTrainTest = [...usedTrainRuns].filter((r) => testRuns.has(r));
const overlapDevTest = [...usedDevRuns].filter((r) => testRuns.has(r));
const overlapTrainBaseDev = [...usedTrainRuns].filter((r) => baseDevRuns.has(r));
const overlapDevBaseDev = HAS_SPLIT ? [] : [...usedDevRuns].filter((r) => baseDevRuns.has(r));
const overlapDevBaseTrain = [...usedDevRuns].filter((r) => baseTrainRuns.has(r));
const overlapDevPriorSplits = [...usedDevRuns].filter((r) => priorSplitRuns.has(r));
const nonTaughtViolations = [...trainOutRows, ...devOutRows].filter(
  (r) => !TAUGHT.has(r.names.me) || !r.names.threats.every((n) => TAUGHT.has(n))
).length;
// Donor moments ride in the pair lines (evidence.A.run); they must obey the same
// split rules as the pair's own run.
function splitOf(run) {
  if (!HAS_SPLIT) return null;
  if (SPLIT.sealed?.includes(run)) return 'sealed';
  if (SPLIT.val?.includes(run)) return 'dev';
  return 'train';
}
const donorSplitLeaks = [...trainOutRows, ...devOutRows].filter((r) => {
  const run = r.evidence?.A?.run;
  if (!run || !HAS_SPLIT) return false;
  return splitOf(run) !== splitOf(r.run) || splitOf(run) === 'sealed';
});

if (overlapTrainDev.length || overlapTrainTest.length || overlapDevTest.length
    || overlapTrainBaseDev.length || overlapDevBaseDev.length || overlapDevBaseTrain.length || overlapDevPriorSplits.length
    || perRunViolations().length || nonTaughtViolations || donorSplitLeaks.length
    || donorRunLeaks().length) {
  console.error('INTEGRITY CHECK FAILED:', JSON.stringify({
    overlapTrainDev, overlapTrainTest, overlapDevTest,
    overlapTrainBaseDev, overlapDevBaseDev, overlapDevBaseTrain, overlapDevPriorSplits,
    perRunCapViolations: perRunViolations(), nonTaughtViolations, donorSplitLeaks,
    donorRunLeaks: donorRunLeaks(),
  }, null, 2));
  process.exit(1);
}

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(TRAIN_OUT, trainOutRows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
writeFileSync(DEV_OUT, devOutRows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

const summarizeSplit = (list) => {
  const runs = new Set();
  const matchups = new Set();
  const perRun = new Map();
  for (const r of list) {
    runs.add(r.run);
    matchups.add(`${r.names.me}_vs_${r.names.threats[0]}`);
    perRun.set(r.run, (perRun.get(r.run) ?? 0) + 1);
  }
  return {
    pairs: list.length,
    distinctRuns: runs.size,
    distinctMatchups: matchups.size,
    maxPerRun: perRun.size ? Math.max(...perRun.values()) : 0,
  };
};

const familyReport = {};
for (const fam of FAMILIES) {
  const extra = {};
  if (fam === 'flip_up_edge') {
    // Chair 12-12: how many B sides survive tighter landing-exposure windows.
    const buckets = { within15: 0, within30: 0, within45: 0 };
    for (const split of ['train', 'dev']) {
      for (const r of selected[split][fam]) {
        const al = r.evidence?.B?.receipt?.loss?.afterLanding;
        if (typeof al === 'number') {
          if (al <= 15) buckets.within15++;
          if (al <= 30) buckets.within30++;
          if (al <= 45) buckets.within45++;
        }
      }
    }
    extra.punish_survival = buckets;
  }
  if (fam === 'thrown_fall') {
    const sources = { saved: 0, recovered: 0 };
    for (const split of ['train', 'dev']) {
      for (const r of selected[split][fam]) {
        const s = r.evidence?.B?.charge_source;
        if (s in sources) sources[s]++;
      }
    }
    extra.charge_sources = sources;
  }
  familyReport[fam] = {
    target: { train: TARGETS[fam].train, dev: TARGETS[fam].dev },
    ...extra,
    train: summarizeSplit(selected.train[fam]),
    dev: summarizeSplit(selected.dev[fam]),
    poolSizes: { train: pools.train[fam].length, dev: pools.dev[fam].length },
    donorPools: fam === 'grab_after_recovery' ? null : {
      train: donorPools.train[fam].length, dev: donorPools.dev[fam].length,
      donorsUsed: donorUses.size,
    },
    droppedByAudit: auditDrops[fam],
    funnel: {
      train: funnels.train[fam] ?? {},
      dev: funnels.dev[fam] ?? {},
      trainKept: selected.train[fam].length,
      devKept: selected.dev[fam].length,
    },
    examples: [...selected.train[fam]].slice(0, 2).map((r) => ({
      id: r.id, run: r.run, bad_side: r.bad_side, ruled_out: r.ruled_out, why: r.why,
    })),
  };
}

const report = {
  outputs: { train: TRAIN_OUT, dev: DEV_OUT },
  totals: {
    trainPairs: trainOutRows.length,
    devPairs: devOutRows.length,
    trainDistinctRuns: usedTrainRuns.size,
    devDistinctRuns: usedDevRuns.size,
    scannedRuns,
    scannedTicks,
    totalDroppedByAudit: Object.values(auditDrops).reduce((s, x) => s + x.dropped, 0),
  },
  design: {
    // Rule 5 (no "never use move X" family): flip_up_edge rules out flip_up and
    // thrown_fall rules out stay_down; each family's contrast board is the other
    // move's case, and the two families are sized equally so the two ruled-out
    // pushes cancel on two-option flip menus (seat lf2-final-review r4).
    contrast: {
      flip_up_down_push: 'flip_up_edge (ruled out) vs thrown_fall A boards (stay_down ruled out, flip_up kept)',
      stay_down_push: 'thrown_fall (ruled out) vs flip_up_edge A boards (flip_up ruled out, stay_down kept)',
    },
    receipts: {
      landing_charge: 'px.js @864373 (state-12 body at ground, hit kind "land"); skipped when the frame leaves state 12 (@866199); saved landingLoss, or recovered from the exact throw + an uninterrupted tick receipt (caught origin, landing drop, enemy far)',
      dizzy_window: 'open_ticks = pose frames 226-229 left (src/state/arena.mjs painWindow; px.js @902781)',
      punish_receipt: 'saved ticks.jsonl: an actual flip, then the landing, then the first HP loss within 45 ticks is an attributed enemy melee hit (enemy attacking point-blank, no hostile balls, hit-receipt confirmed where logged)',
    },
  },
  families: familyReport,
};

writeFileSync(`${OUT_DIR}/build-flips-falls-report.json`, JSON.stringify(report, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(report, null, 2));
