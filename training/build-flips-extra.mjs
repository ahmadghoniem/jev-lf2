/**
 * Round 4b extra flipped-fact contrast builder (`neon-plan/build-flips-extra.mjs`).
 *
 * Extends Neon's `build-flips.mjs` approach to more LF2 game rules from Fact School
 * (`neon-plan/factschool-r4.jsonl`) and game data (`jev-harness/src/lf2data/`, `build/*.json`),
 * without modifying Neon's script or outputs.
 *
 * Writes:
 *   - C:/LF2-Remastered/neon-plan/data-r4/flips-train-extra.jsonl
 *   - C:/LF2-Remastered/neon-plan/data-r4/flips-dev-extra.jsonl
 *
 * Families and targets:
 *   - ball_overlap_miss              : train ~300, dev ~40  (shot spawned past overlapping enemy body misses: spawnDeadzone)
 *   - incoming_piercing_vs_our_normal: train ~300, dev ~40  (our normal ball wiped out by incoming 3006/3005 vs clashes with 3000)
 *   - punch_back_vs_strong_ball      : train ~300, dev ~40  (punch sends incoming 3000 ball back, fails on 3006/3005)
 *   - unblockable_incoming           : train ~300, dev ~40  (defend bypassed by bdefend > 60 [Deep run_attack] or Freeze whirlwind)
 *   - standing_field_between         : train ~300, dev ~40* (ball specials reflected/cancelled by standing force field in danger)
 *   - mp_unaffordable_special        : train ~300, dev ~40  (special with MP cost > current MP does nothing; fighter stands idle)
 *   - block_from_behind              : HELD OUT,   dev ~40  (blocking state 7 facing away from incoming hit lands in full)
 *   - flip_air_invulnerable          : HELD OUT,   dev ~40  (immediate attacks miss enemy flipping upright in air, state 6 / bdy 0)
 *
 * Skipped (justified from game data & harness):
 *   - heal_at_full_hp: `options.mjs` (`needs.heal_self = hp < hpMax`) omits `special_heal_self` at full HP (500/500),
 *     making a shared-menu pair impossible without `option_key_mismatch`, and `darkHp` is absent from `semanticState`.
 *   - wake_up_invulnerability: wake-up blink invulnerability is not read into `arena` or `semanticState` (`PLAN.md`).
 *
 * Run from jev-harness:
 *   cd C:/LF2-Remastered/jev-harness && node ../neon-plan/build-flips-extra.mjs
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { markThrown } from './history.mjs';

const H = 'file:///C:/LF2-Remastered/jev-harness/src';
const { offer, drexPolicy } = await import(`${H}/executor/policies.mjs`);
const { semanticState, doing, unhittable, Z_TOLERANCE, resetFrameMemory } = await import(`${H}/state/arena.mjs`);
const { setMenuFiltersOff, label } = await import(`${H}/state/options.mjs`);
const { studentCopy, TAUGHT, withoutSaid } = await import(`${H}/state/student.mjs`);
const { ballSpent, ticksToMeet } = await import(`${H}/state/enemykit.mjs`);
const { incoming, inboundWeapon } = await import(`${H}/executor/reflex.mjs`);
const { profileFor, framesFor, index } = await import(`${H}/lf2data/tables.mjs`);
const { reachGap, BODY_HALF } = await import(`${H}/lf2data/frames.mjs`);
const { BOT } = await import(`${H}/state/bot.mjs`);

const RUNS_DIR = 'C:/LF2-Remastered/jev-harness/runs';
const TEST_CF_PATH = 'C:/LF2-Remastered/neon-plan/counterfactuals-r4.jsonl';
const NEON_DEV_PATH = `${process.env.BUILD_DIR ?? `C:/LF2-Remastered/neon-plan/${process.argv.includes('--split') ? 'data-r5' : 'data-r4'}`}/flips-dev.jsonl`; // round 5: its own build's files
const NEON_TRAIN_PATH = `${process.env.BUILD_DIR ?? `C:/LF2-Remastered/neon-plan/${process.argv.includes('--split') ? 'data-r5' : 'data-r4'}`}/flips-train.jsonl`; // round 5: its own build's files
// round 5: dev games may hold val rows (both come from the val games), never training rows
const R4_SPLIT_PATHS = process.argv.includes('--split') ? [`${process.env.BUILD_DIR ?? 'C:/LF2-Remastered/neon-plan/data-r5'}/train.jsonl`] : [
  'C:/LF2-Remastered/neon-plan/data-r4/train.jsonl',
  'C:/LF2-Remastered/neon-plan/data-r4/val.jsonl',
  'C:/LF2-Remastered/neon-plan/data-r4/holdout.jsonl',
];
// Round 5 (--split data-r5/split.json, make-split.mjs): dev = that file's val games, train = every other non-test game;
// flip_air_invulnerable is trained and only rules out moves that land inside the flip (no shot: a ball fired then can
// arrive after the landing, Grok round 1); block_from_behind is dropped (frame 110 turns on a direction key, 173 of
// 173 in the logs, 2026-11-25). Without --split the round 4 build is unchanged.
const SPLIT_PATH = process.argv.includes('--split') ? process.argv[process.argv.indexOf('--split') + 1] : null;
const SPLIT = SPLIT_PATH && JSON.parse(readFileSync(SPLIT_PATH, 'utf8'));
const R5 = !!SPLIT;
// BUILD_DIR: the build's own folder (the touch-up build must not write into data-r5, the r5 bundle).
const OUT_DIR = process.env.BUILD_DIR ?? (R5 ? 'C:/LF2-Remastered/neon-plan/data-r5' : 'C:/LF2-Remastered/neon-plan/data-r4');
const TRAIN_OUT = `${OUT_DIR}/flips-train-extra.jsonl`;
const DEV_OUT = `${OUT_DIR}/flips-dev-extra.jsonl`;
const TRAIN_CUTOFF = '2026-11-22';
const MAX_PER_RUN = 5;

const TARGETS = {
  ball_overlap_miss:               { train: 300, dev: 40, heldOut: false },
  incoming_piercing_vs_our_normal: { train: 300, dev: 40, heldOut: false },
  punch_back_vs_strong_ball:       { train: 300, dev: 40, heldOut: false },
  unblockable_incoming:            { train: 300, dev: 120, heldOut: false },  // D3: enough state-only dev pairs (20 of 40 were text-also)
  standing_field_between:          { train: 300, dev: 40, heldOut: false },
  mp_unaffordable_special:         { train: 300, dev: 40, heldOut: false },
  block_from_behind:               { train: 0,   dev: R5 ? 0 : 40, heldOut: !R5 },
  flip_air_invulnerable:           { train: R5 ? 200 : 0, dev: 40, heldOut: !R5 },
};
const FAMILIES = Object.keys(TARGETS);
const HELD_OUT_FAMILIES = new Set(FAMILIES.filter((f) => TARGETS[f].heldOut));

// Deterministic PRNG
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

const HELPLESS_SET = new Set(['broken_guard', 'caught', 'frozen', 'drinking', 'throwing', 'casting']);
const VULNERABLE_SET = new Set([...HELPLESS_SET, 'recovering']);

function syncThreat(t) {
  const d = doing(t);
  return {
    ...t,
    doing: d,
    vulnerable: VULNERABLE_SET.has(d),
    helpless: HELPLESS_SET.has(d),
  };
}

function bdefendOfObject(id, frame = null) {
  const frames = framesFor(id) ?? {};
  const from = frame != null && frames[frame] ? frame : null;
  const hits = (f) => Math.max(0, ...(f?.itr ?? []).filter((i) => i.kind === 0).map((i) => i.bdefend ?? 0));
  let most = 0;
  if (from == null) {
    for (const f of Object.values(frames)) most = Math.max(most, hits(f));
  } else {
    for (let k = from, seen = new Set(); frames[k] && !seen.has(k); k = Math.abs(frames[k].next)) {
      seen.add(k);
      most = Math.max(most, hits(frames[k]));
    }
  }
  return most || 16;
}

function moveForOptionKey(profile, key) {
  if (!profile) return null;
  if (key === 'rush_attack' || key === 'shoot') return profile.basicAttack ?? null;
  if (key.startsWith('special_')) {
    return (profile.moves ?? []).find((m) => m.category === 'special' && `special_${label(m)}` === key) ?? null;
  }
  return (profile.moves ?? []).find((m) => m.category !== 'special' && !m.needsWeapon && label(m) === key) ?? null;
}

/** Exact copy of options.mjs spawnDeadzone(move, myId) logic. */
function spawnDeadzoneFor(move, myId) {
  if (!move || myId == null || move.kind !== 'ranged' || move.form || !move.spawns?.length) return null;
  const fdata = framesFor(myId);
  if (!fdata?.[move.entry]) return null;
  let f = move.entry;
  const seen = new Set();
  for (let hop = 0; hop < 20 && fdata[f] && !seen.has(f); hop++) {
    seen.add(f);
    const fr = fdata[f];
    for (const op of fr.opoint ?? []) {
      if (!move.spawns.includes(op.oid)) continue;
      const pf = framesFor(op.oid)?.[op.action ?? 0];
      const pit = pf?.itr?.find((i) => i.kind === 0 && (i.injury ?? 0) > 0);
      if (!pit) continue;
      const pLeft = (op.x - (fr.centerx ?? 0)) + (pit.x - (pf.centerx ?? 0));
      const dead = Math.round(pLeft - BODY_HALF);
      return dead >= 10 ? dead : null;
    }
    const next = fr.next;
    if (typeof next !== 'number' || next <= 0 || next >= 999) break;
    f = next;
  }
  return null;
}

function buildStudentAsk(arena, character, { filtersOff = [] } = {}) {
  setMenuFiltersOff(filtersOff);
  try {
    const profile = profileFor(character);
    resetFrameMemory(); // Claude, after Grok's audit: no frame memory carried over from the previous half or moment
    const a = { ...arena, nearest: arena.threats?.[0]?.gap ?? Infinity };
    const rawOptions = offer(a, profile);
    const policy = drexPolicy({ model: 'flips-r4b-extra', audience: 'cloud', readyInMs: () => 0 }, profile);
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

// =============================================================================
// Strict Ask-Diff Audit specification per family
// =============================================================================
const AUDIT_SPEC = {
  ball_overlap_miss: {
    required: ['state.threats[0].distance'],
    // edge_behind (harness 51d070b) is derived from the enemy's position, so it moves with the distance
    allowed: (p) => p === 'state.threats[0].distance' || p === 'state.threats[0].edge_behind',
    rationale: 'state.threats[0].distance (overlapping inside spawnDeadzone vs outside deadzone inside punch reach), plus threats[0].edge_behind, which follows the enemy position. Zero instruction or option text diffs.',
  },
  incoming_piercing_vs_our_normal: {
    required: ['state.danger[0].what'],
    allowed: (p) => p === 'state.danger[0].what' || p === 'state.danger[0].arrives_in_ticks',
    rationale: 'state.danger[0].what ("a normal ball" vs "a piercing ball" / "a ball-breaker") and optional arrives_in_ticks when ball velocities differ (henry_arrow2/henry_wind). Zero instruction or option text diffs.',
  },
  punch_back_vs_strong_ball: {
    required: ['state.danger[0].what'],
    allowed: (p) => p === 'state.danger[0].what' || p === 'state.danger[0].arrives_in_ticks',
    rationale: 'state.danger[0].what ("a normal ball" vs "a piercing ball" / "a ball-breaker") with enemy inside punch reach so punch swings immediately. Zero instruction or option text diffs.',
  },
  unblockable_incoming: {
    requiredAny: [['state.threats[0].move'], ['state.danger[0].what']],
    allowed: (p, _profile, meta) => {
      if (meta?.variant === 'deep_run_attack') {
        return p === 'state.threats[0].move' || p === 'options.rush_attack';
      }
      if (meta?.variant === 'freeze_whirlwind') {
        return p === 'state.danger[0].what' || p === 'state.danger[0].arrives_in_ticks';
      }
      return false;
    },
    rationale: 'Two variants: (1) Deep punch (bdefend=30) vs run_attack (bdefend=65 > 60): threats[0].move + legitimate rush_attack window timing; (2) Freeze normal ball vs Freeze whirlwind (itr kind 15): danger[0].what + arrives_in_ticks. Zero instruction diffs.',
  },
  standing_field_between: {
    required: ['state.danger'],
    allowed: (p) => p === 'state.danger',
    rationale: 'state.danger only (exact addition of { what: "force field", distance, side: "front", line, line_gap } from standing itr kind 9). Zero instruction or option text diffs.',
  },
  mp_unaffordable_special: {
    required: ['state.me.mp'],
    allowed: (p) => p === 'state.me.mp',
    rationale: 'state.me.mp only (strictly below vs at/above a single offered special MP cost on the same side of cheapestRangedMp, non-held fighters). Zero instruction or option text diffs.',
  },
  block_from_behind: {
    required: ['state.me.facing', 'state.threats[0].side'],
    allowed: (p) => (
      p === 'state.me.facing'
      || p === 'state.threats[0].side'
      || p === 'options.close_distance'
      || p === 'options.close_in'
    ),
    rationale: 'state.me.facing and state.threats[0].side (front vs behind while already blocking on frame 110), plus legitimate "Turn to face..." / "Turn around..." clause on close_distance/close_in. Zero instruction or other option diffs.',
  },
  flip_air_invulnerable: {
    required: ['state.threats[0].doing'],
    allowed: (p) => p === 'state.threats[0].doing' || p === 'options.rush_attack' || p === 'options.run_attack',
    rationale: 'state.threats[0].doing ("standing" vs "flipping", frame 100 state 6 bdy=0) and optional rush_attack/run_attack doing label when outside reach. Zero instruction or other option diffs.',
  },
};

const auditDrops = Object.fromEntries(FAMILIES.map((f) => [f, { dropped: 0, reasons: {} }]));
const recordDrop = (fam, reason) => {
  auditDrops[fam].dropped++;
  auditDrops[fam].reasons[reason] = (auditDrops[fam].reasons[reason] ?? 0) + 1;
};

function auditPair(fam, A, B, ruledOut, profile, meta = {}) {
  const keysA = Object.keys(A.options);
  const keysB = Object.keys(B.options);
  if (keysA.length !== keysB.length || !keysA.every((k) => k in B.options)) {
    recordDrop(fam, 'option_key_mismatch');
    return { ok: false };
  }
  if (!ruledOut.length) {
    recordDrop(fam, 'empty_ruled_out');
    return { ok: false };
  }
  if (!ruledOut.every((k) => k in A.options && k in B.options)) {
    recordDrop(fam, 'ruled_out_missing_from_menu');
    return { ok: false };
  }
  if (ruledOut.length >= keysA.length) {
    recordDrop(fam, 'no_keep_options_left');
    return { ok: false };
  }
  if (A.state.threats?.some((t) => 'special_moves' in t) || B.state.threats?.some((t) => 'special_moves' in t)) {
    recordDrop(fam, 'special_moves_leaked');
    return { ok: false };
  }
  if (fam === 'standing_field_between') {
    const dA = A.state.danger ?? [];
    const dB = B.state.danger ?? [];
    const last = dB.at(-1);
    if (dB.length !== dA.length + 1
        || JSON.stringify(dB.slice(0, -1)) !== JSON.stringify(dA)
        || last?.what !== 'force field' || last?.side !== 'front') {
      recordDrop(fam, 'standing_field_danger_mismatch');
      return { ok: false };
    }
  }
  const diff = computeAskDiff(A, B);
  const spec = AUDIT_SPEC[fam];
  let missing = [];
  if (spec.required) {
    missing = spec.required.filter((p) => !diff.includes(p));
  } else if (spec.requiredAny) {
    const okAny = spec.requiredAny.some((req) => req.every((p) => diff.includes(p)));
    if (!okAny) missing = ['requiredAny'];
  }
  const extra = diff.filter((p) => !spec.allowed(p, profile, meta));
  if (missing.length || extra.length) {
    recordDrop(fam, `diff_audit(missing:${missing.join(',')}|extra:${extra.join(',')})`);
    return { ok: false };
  }
  return { ok: true, diff };
}

// =============================================================================
// Step 1: Load existing split runs & catalog all eligible runs
// =============================================================================
function readRunSet(path, extractor) {
  if (!existsSync(path)) return new Set();
  const s = new Set();
  for (const l of readFileSync(path, 'utf8').split('\n')) {
    if (!l) continue;
    try {
      const r = extractor(JSON.parse(l));
      if (r) s.add(r);
    } catch {}
  }
  return s;
}

const testRuns = readRunSet(TEST_CF_PATH, (r) => r.id?.split('/')[0]);
const neonDevRuns = readRunSet(NEON_DEV_PATH, (r) => r.run);
const neonTrainRuns = readRunSet(NEON_TRAIN_PATH, (r) => r.run);
const r4SplitRuns = new Set();
for (const p of R4_SPLIT_PATHS) {
  for (const r of readRunSet(p, (row) => row.run || row.id?.split('/')[0])) r4SplitRuns.add(r);
}
const forbiddenEverywhere = new Set([...testRuns, ...(R5 ? [] : neonDevRuns)]);
const usedByAnyOtherSplit = new Set([...testRuns, ...neonDevRuns, ...neonTrainRuns, ...r4SplitRuns]);

const allRunDirs = readdirSync(RUNS_DIR).filter((d) => /^2026-/.test(d) && !forbiddenEverywhere.has(d)).sort().reverse();

function peekRun(d) {
  const jf = `${RUNS_DIR}/${d}/judgements.jsonl`;
  const tf = `${RUNS_DIR}/${d}/ticks.jsonl`;
  const mf = `${RUNS_DIR}/${d}/manifest.json`;
  let hasArena = false;
  let hasJmp = false;
  let me = null;
  let foe = null;
  let stageWidth = 1500;

  if (existsSync(mf)) {
    try {
      const m = JSON.parse(readFileSync(mf, 'utf8'));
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
  const source = hasArena ? 'arena' : (d >= '2026-10-18T14-55-34' ? 'ticks_full' : 'ticks_jmp');
  return {
    run: d,
    me,
    foe,
    source,
    stageWidth,
    preCutoff: d < TRAIN_CUTOFF,
    untouched: !usedByAnyOtherSplit.has(d),
  };
}

const catalog = [];
for (const d of allRunDirs) {
  const info = peekRun(d);
  if (info) catalog.push(info);
}

// =============================================================================
// Step 2: Partition runs cleanly: dev from UNTOUCHED runs only, train from preCutoff non-dev
// =============================================================================
const devRuns = new Set();
const trainRuns = new Set();

function assignToDev(pred, count) {
  const cands = catalog.filter((r) => r.untouched && !devRuns.has(r.run) && pred(r));
  const srcRank = (s) => (s === 'arena' ? 0 : s === 'ticks_full' ? 1 : 2);
  cands.sort((a, b) => srcRank(a.source) - srcRank(b.source) || b.run.localeCompare(a.run));
  const pickedMatchups = new Map();
  let added = 0;
  for (let cap = 1; added < count && cap <= 25; cap++) {
    for (const r of cands) {
      if (added >= count) break;
      if (devRuns.has(r.run)) continue;
      const m = `${r.me}_vs_${r.foe}`;
      const have = pickedMatchups.get(m) ?? 0;
      if (have >= cap) continue;
      devRuns.add(r.run);
      pickedMatchups.set(m, have + 1);
      added++;
    }
  }
}

// 1. All untouched post-cutoff runs and untouched arena runs go to dev.
for (const r of catalog) {
  if (r.untouched && (!r.preCutoff || r.source === 'arena')) devRuns.add(r.run);
}
// 2. Reserve any untouched John-foe runs for standing_field_between dev.
for (const r of catalog) {
  if (r.untouched && r.foe === 'John') devRuns.add(r.run);
}
// 3. Reserve diverse untouched runs for Deep-foe, Freeze-foe, and all 10 me fighters.
assignToDev((r) => r.foe === 'Deep', 25);
assignToDev((r) => r.foe === 'Freeze', 20);
assignToDev((r) => ['Henry', 'Woody', 'Davis', 'Dennis', 'Deep', 'John', 'Firen', 'Freeze'].includes(r.me), 60);
assignToDev(() => true, 30);

// 4. All remaining pre-cutoff runs (not in testRuns, not in neonDevRuns, not in devRuns) go to train.
for (const r of catalog) {
  if (!devRuns.has(r.run) && r.preCutoff) trainRuns.add(r.run);
}
// Round 5: the shared game split replaces steps 1-4.
if (R5) {
  const val = new Set(SPLIT.val); devRuns.clear(); trainRuns.clear();
  // the sealed test games (make-split.mjs, lf2-s10 Seat C) go to neither: they stay unseen
  const sealed = new Set(SPLIT.sealed ?? []);
  for (const r of catalog) if (!sealed.has(r.run)) (val.has(r.run) ? devRuns : trainRuns).add(r.run);
}

// =============================================================================
// Step 3: Arena loader (arena runs + clean ticks_* reconstruction)
// =============================================================================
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
    if ((t.items || []).some((it) => it.inFlight || it.hostile || ((it.name === 'weapon6' || it.name === 'weapon8') && it.dx != null && Math.hypot(it.dx - t0.dx, (it.dz ?? 0) - (t0.dz ?? 0)) <= 60))) continue;
    if ((t.energy || []).some((e) => e.hostile || e.closing || e.name === 'firen_flame' || e.name === 'john_biscuit')) continue;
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
      slot: 0, id: meId, name: meChar, hp: t.me.hp, hpMax: 500, mp: t.me.mp,
      x: t.me.x, y: t.me.y ?? 0, z: t.me.z, facing: t.me.facing,
      frame: t.me.frame, waiting: t.me.waiting ?? 0, guard: t.me.guard ?? 0, team: 1,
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
      tick: t.tick,
      source,
      arena: {
        me, threats: [threat], allies: [], held: null, items: [], energy: [], ownEnergy: [],
        walls: [], flying: [], stageWidth, stageDepth: null, nearest: threat.gap, answerTicks: 2,
      },
    });
  }
  return out;
}

// =============================================================================
// Step 4: Helpers for synthetic projectile / wall / move-rule construction
// =============================================================================
const OVERLAP_FIGHTERS = new Set(['Henry', 'Woody', 'Davis', 'Dennis', 'Deep', 'John']);
const NORMAL_BALL_FIGHTERS = new Set(['Woody', 'Davis', 'Firen', 'Freeze', 'Dennis', 'Deep', 'John']);
const PUNCH_BALL_FIGHTERS = new Set(['Woody', 'Davis', 'Firen', 'Freeze', 'Dennis', 'John']);
const NON_HELD_FIGHTERS = new Set(['Henry', 'Woody', 'Davis', 'Louis', 'Freeze', 'Deep', 'John', 'Rudolf']);

function makeProjectile(a, { id, name, frame, gap, speed }) {
  const t0 = a.threats[0];
  const sign = t0.dx >= 0 ? 1 : -1;
  const dx = sign * gap;
  return {
    slot: 50,
    id,
    name,
    type: 3,
    frame,
    hp: 500,
    x: a.me.x + dx,
    y: 0,
    z: a.me.z,
    dx,
    dz: 0,
    dy: 0,
    gap: Math.abs(dx),
    zGap: 0,
    yGap: 0,
    range: Math.abs(dx),
    side: dx >= 0 ? 'right' : 'left',
    infront: (dx >= 0) === (a.me.facing === 'right'),
    aligned: true,
    group: t0.team ?? 2,
    energy: true,
    inFlight: true,
    closing: true,
    passed: false,
    hostile: true,
    speed,
    pace: speed,
    vz: 0,
  };
}

function makeFieldWall(a, gap) {
  const t0 = a.threats[0];
  const sign = t0.dx >= 0 ? 1 : -1;
  const dx = sign * gap;
  const dz = t0.dz;
  return {
    slot: 98,
    name: 'john_ball',
    x: a.me.x + dx,
    y: 0,
    z: a.me.z + dz,
    dx,
    dz,
    dy: 0,
    gap: Math.abs(dx),
    zGap: Math.abs(dz),
    yGap: 0,
    range: Math.hypot(dx, dz),
    side: dx >= 0 ? 'right' : 'left',
    infront: (dx >= 0) === (a.me.facing === 'right'),
    aligned: Math.abs(dz) <= BOT.AIM_MAX_Z,
    onScreen: true,
    half: 12,
    zHalf: 16,
    breaks: false,
    field: true,
    damage: 40,
    knocksDown: true,
  };
}

// =============================================================================
// Step 5: Per-family candidate collection
// =============================================================================
const pools = {
  train: Object.fromEntries(FAMILIES.map((f) => [f, []])),
  dev:   Object.fromEntries(FAMILIES.map((f) => [f, []])),
};

const lastTickByKey = new Map();
const countByKey = new Map();
const variantCounts = new Map();
const MAX_POOL_PER_RUN = 10;

function canCollect(split, fam, run, tick, minGap, variant = null, variantCap = Infinity) {
  if (TARGETS[fam][split] === 0) return false;
  if (pools[split][fam].length >= TARGETS[fam][split] * 4) return false;
  if (variant && (variantCounts.get(`${split}:${fam}:${variant}`) ?? 0) >= variantCap) return false;
  const k = `${split}:${fam}:${run}`;
  if ((countByKey.get(k) ?? 0) >= MAX_POOL_PER_RUN) return false;
  const prev = lastTickByKey.get(k);
  if (prev != null && Math.abs(tick - prev) < minGap) return false;
  return true;
}

function recordCollected(split, fam, run, tick, row, priority = 0, meta = {}) {
  const k = `${split}:${fam}:${run}`;
  lastTickByKey.set(k, tick);
  countByKey.set(k, (countByKey.get(k) ?? 0) + 1);
  if (meta.variant) {
    const vk = `${split}:${fam}:${meta.variant}`;
    variantCounts.set(vk, (variantCounts.get(vk) ?? 0) + 1);
  }
  pools[split][fam].push({ ...row, _tick: tick, _priority: priority, _meta: meta });
}

const srcOrder = { arena: 0, ticks_full: 1, ticks_jmp: 2 };
const orderedCatalog = [...catalog].sort(
  (a, b) => srcOrder[a.source] - srcOrder[b.source] || b.run.localeCompare(a.run)
);

const splitPoolsFull = (split) => FAMILIES.every((f) => TARGETS[f][split] === 0 || pools[split][f].length >= TARGETS[f][split] * 4);

const needRunFor = (split, info) => {
  if (split === 'dev') return true;
  if (info.source === 'arena') return !splitPoolsFull('train');
  if (info.foe === 'John' && pools.train.standing_field_between.length < TARGETS.standing_field_between.train * 3) return true;
  if (info.foe === 'Deep' && pools.train.unblockable_incoming.length < TARGETS.unblockable_incoming.train * 3) return true;
  if (info.foe === 'Freeze' && pools.train.unblockable_incoming.length < TARGETS.unblockable_incoming.train * 3) return true;
  return !splitPoolsFull('train') && info.source === 'ticks_full';
};

let scannedRuns = { train: 0, dev: 0 };
let scannedTicks = 0;

for (const info of orderedCatalog) {
  const split = devRuns.has(info.run) ? 'dev' : trainRuns.has(info.run) ? 'train' : null;
  if (!split) continue;
  if (!needRunFor(split, info)) continue;

  const frames = loadArenas(info);
  if (!frames.length) continue;
  scannedRuns[split]++;

  let varIdx = 0;
  for (const { tick, arena: a, source } of frames) {
    scannedTicks++;
    const t0 = a.threats[0];
    const profile = profileFor(a.me.name);
    if (!profile || !profileFor(t0.name)) continue;

    const myDoing = doing(a.me);
    const myStand = myDoing === 'neutral' || myDoing === 'walking';
    const tDoing = doing(t0);
    const names = { me: a.me.name, threats: [t0.name] };
    const id = `${info.run}/${tick}`;
    const prioBase = source === 'arena' ? 0 : source === 'ticks_full' ? 1 : 2;
    const heldOutFlag = HELD_OUT_FAMILIES.has;
    const cleanLane = (a.flying || []).length === 0 && (a.energy || []).length === 0 && (a.walls || []).every((w) => !w.field);
    const sign = t0.dx >= 0 ? 1 : -1;
    const faceThreat = t0.dx >= 0 ? 'right' : 'left';
    const faceMe = t0.dx >= 0 ? 'left' : 'right';

    // -------------------------------------------------------------------------
    // 1. ball_overlap_miss
    // -------------------------------------------------------------------------
    if (OVERLAP_FIGHTERS.has(a.me.name) && myStand && !a.held
        && t0.onScreen !== false && t0.aligned && !unhittable(t0)
        && (tDoing === 'neutral' || tDoing === 'walking')
        && cleanLane
        && a.me.x >= 80 && a.me.x <= (info.stageWidth ?? 1500) - 80
        && canCollect(split, 'ball_overlap_miss', info.run, tick, 20)) {
      const gapA = 4 + (varIdx % 4); // 4..7, strictly < 10 <= min deadzone
      const plainReach = profile.basicAttack?.kind === 'melee' ? profile.basicAttack.reach : 45;
      const gapB = a.me.name === 'Deep' ? 22 + (varIdx % 5) // 22..26 (dead=12, plainReach=28)
        : a.me.name === 'John' ? 32 + (varIdx % 6) // 32..37 (dead=26, plainReach=57)
        : 26 + (varIdx % 8); // 26..33 (dead=10..20, plainReach=41..48)
      varIdx++;
      const mkT = (gap) => syncThreat({
        ...t0, x: a.me.x + sign * gap, dx: sign * gap, gap, range: Math.hypot(gap, t0.dz),
        infront: true, facing: faceMe, frame: 0, waiting: 0,
      });
      const A = buildStudentAsk({ ...a, me: { ...a.me, facing: faceThreat }, threats: [mkT(gapA)] }, a.me.name);
      const B = buildStudentAsk({ ...a, me: { ...a.me, facing: faceThreat }, threats: [mkT(gapB)] }, a.me.name);
      const deadMoves = {};
      for (const k of Object.keys(A.options)) {
        const m = moveForOptionKey(profile, k);
        const dead = spawnDeadzoneFor(m, a.me.id);
        if (!dead) continue;
        const affordable = (m.mp ?? 0) <= a.me.mp || !!m.allowedWhenShort;
        if (affordable && gapA < dead - 1 && gapB > dead + 4) deadMoves[k] = dead;
      }
      const ruledOut = Object.keys(deadMoves);
      if (ruledOut.length) {
        const check = auditPair('ball_overlap_miss', A, B, ruledOut, profile);
        if (check.ok) {
          recordCollected(split, 'ball_overlap_miss', info.run, tick, {
            family: 'ball_overlap_miss', id, run: info.run, names,
            ruled_out: ruledOut, bad_side: 'A',
            why: `At distance ${gapA} in A, offered shots [${ruledOut.map((k) => `${k}(deadzone=${deadMoves[k]})`).join(', ')}] spawn their hitbox strictly ahead of the overlapping enemy body (BODY_HALF=20) and miss; at distance ${gapB} in B they connect.`,
            A, B, diff: check.diff,
          }, prioBase, { source });
        }
      }
    }

    // -------------------------------------------------------------------------
    // 2. incoming_piercing_vs_our_normal
    // -------------------------------------------------------------------------
    if (NORMAL_BALL_FIGHTERS.has(a.me.name) && myStand && !a.held
        && t0.onScreen !== false && !unhittable(t0) && t0.gap >= 260
        && cleanLane
        && canCollect(split, 'incoming_piercing_vs_our_normal', info.run, tick, 20)) {
      const mode = t0.gap >= 380 && (varIdx % 3 === 2) ? 2 : (varIdx % 2);
      varIdx++;
      let bA, bB, kindLabel;
      if (mode === 0) {
        // John normal ball (200@0, dvx=18) vs John piercing ball (214@44, dvx=18): exact same speed & ETA
        const bgap = 225 + ((varIdx * 17) % 30);
        bA = makeProjectile(a, { id: 200, name: 'john_ball', frame: 0, gap: bgap, speed: 18 });
        bB = makeProjectile(a, { id: 214, name: 'john_biscuit', frame: 44, gap: bgap, speed: 18 });
        kindLabel = 'piercing ball (john_biscuit, state 3006)';
      } else if (mode === 1) {
        // Firen normal ball (210@0, dvx=23) vs Henry piercing arrow (208@0, dvx=22)
        const bgap = 240 + ((varIdx * 13) % 20);
        bA = makeProjectile(a, { id: 210, name: 'firen_ball', frame: 0, gap: bgap, speed: 23 });
        bB = makeProjectile(a, { id: 208, name: 'henry_arrow2', frame: 0, gap: bgap, speed: 22 });
        kindLabel = 'piercing ball (henry_arrow2, state 3006)';
      } else {
        // Firen normal ball (210@0, dvx=23, eta ~14-15) vs Henry ball-breaker (204@0, dvx=40..55, eta ~8)
        const bgap = 365 + ((varIdx * 7) % 15);
        bA = makeProjectile(a, { id: 210, name: 'firen_ball', frame: 0, gap: bgap, speed: 23 });
        bB = makeProjectile(a, { id: 204, name: 'henry_wind', frame: 0, gap: bgap, speed: 40 });
        kindLabel = 'ball-breaker (henry_wind, state 3005)';
      }
      const meFace = { ...a.me, facing: faceThreat };
      const tFace = syncThreat({ ...t0, infront: true });
      const A = buildStudentAsk({ ...a, me: meFace, threats: [tFace], energy: [bA], flying: [bA] }, a.me.name);
      const B = buildStudentAsk({ ...a, me: meFace, threats: [tFace], energy: [bB], flying: [bB] }, a.me.name);
      const etaA = A.state.danger?.[0]?.arrives_in_ticks ?? 0;
      const etaB = B.state.danger?.[0]?.arrives_in_ticks ?? 0;
      const ruledOut = Object.entries(A.options)
        .filter(([k, txt]) => {
          if (!/Normal ball\./.test(txt)) return false;
          const m = moveForOptionKey(profile, k);
          if (!m) return false;
          const affordable = (m.mp ?? 0) <= a.me.mp || !!m.allowedWhenShort;
          const inTime = 2 + (m.startupTicks ?? 5) <= Math.min(etaA, etaB);
          return affordable && inTime;
        })
        .map(([k]) => k);
      if (ruledOut.length && etaA >= 6 && etaB >= 6) {
        const check = auditPair('incoming_piercing_vs_our_normal', A, B, ruledOut, profile);
        if (check.ok) {
          recordCollected(split, 'incoming_piercing_vs_our_normal', info.run, tick, {
            family: 'incoming_piercing_vs_our_normal', id, run: info.run, names,
            ruled_out: ruledOut, bad_side: 'B',
            why: `Incoming ball arrives in ${etaA}/${etaB} ticks. In A (${A.state.danger[0].what}, state 3000), our normal ball [${ruledOut.join(', ')}] clashes and wipes both out; in B (${kindLabel}), the incoming shot wipes out our normal ball and carries on.`,
            A, B, diff: check.diff,
          }, prioBase, { source });
        }
      }
    }

    // -------------------------------------------------------------------------
    // 3. punch_back_vs_strong_ball
    // -------------------------------------------------------------------------
    if (PUNCH_BALL_FIGHTERS.has(a.me.name) && myStand && !a.held
        && t0.onScreen !== false && t0.aligned && !unhittable(t0)
        && (tDoing === 'neutral' || tDoing === 'walking')
        && cleanLane
        && canCollect(split, 'punch_back_vs_strong_ball', info.run, tick, 20)) {
      const pReach = reachGap(profile.basicAttack);
      const pHit = profile.basicAttack?.hitTicks ?? 3;
      const tGap = Math.max(62, pReach - (varIdx % 4));
      const bGap = tGap - 3;
      varIdx++;
      const tNear = syncThreat({
        ...t0, x: a.me.x + sign * tGap, dx: sign * tGap, gap: tGap, range: Math.hypot(tGap, t0.dz),
        infront: true, facing: faceMe, frame: 0, waiting: 0,
      });
      const bA = makeProjectile(a, { id: 207, name: 'davis_ball', frame: 0, gap: bGap, speed: 7 });
      const etaPreview = ticksToMeet(bA, { ...a.me, facing: faceThreat }, -sign) ?? 6;
      const bB = makeProjectile(a, { id: 214, name: 'john_biscuit', frame: 43, gap: bGap, speed: Math.max(8, Math.round(bGap / etaPreview)) });
      const meFace = { ...a.me, facing: faceThreat, guard: 0 };
      const A = buildStudentAsk({ ...a, me: meFace, threats: [tNear], energy: [bA], flying: [bA] }, a.me.name);
      const B = buildStudentAsk({ ...a, me: meFace, threats: [tNear], energy: [bB], flying: [bB] }, a.me.name);
      const etaA = A.state.danger?.[0]?.arrives_in_ticks ?? 0;
      const etaB = B.state.danger?.[0]?.arrives_in_ticks ?? 0;
      const ruledOut = ['punch'];
      if ('punch' in A.options && etaA >= 2 + pHit && etaB >= 2 + pHit) {
        const check = auditPair('punch_back_vs_strong_ball', A, B, ruledOut, profile);
        if (check.ok) {
          recordCollected(split, 'punch_back_vs_strong_ball', info.run, tick, {
            family: 'punch_back_vs_strong_ball', id, run: info.run, names,
            ruled_out: ruledOut, bad_side: 'B',
            why: `Enemy is within punch reach (${tGap} <= ${pReach}), so punch swings immediately (${pHit}t + 2t answer = ${2 + pHit}t <= ${etaA}t ball arrival). In A (normal ball, state 3000), punch sends the ball back; in B (piercing ball, state 3006), no punch sends it back and the ball hits through.`,
            A, B, diff: check.diff,
          }, prioBase, { source });
        }
      }
    }

    // -------------------------------------------------------------------------
    // 4. unblockable_incoming (Deep run_attack bdefend=65 > 60, or Freeze whirlwind)
    // -------------------------------------------------------------------------
    const unbCap = TARGETS.unblockable_incoming[split] * 2;
    if (t0.id === 1 && myStand && !a.held && t0.onScreen !== false && t0.aligned && !unhittable(t0)
        && (tDoing === 'neutral' || tDoing === 'walking' || tDoing === 'attacking' || tDoing === 'winding_up_attack')
        && cleanLane
        && canCollect(split, 'unblockable_incoming', info.run, tick, 20, 'deep_run_attack', unbCap)) {
      const gap = t0.gap <= 50 ? t0.gap : 38 + (varIdx % 12); // inside Deep punch reach+slack (28+25=53) & run_attack (58+25=83)
      varIdx++;
      const mkDeep = (frame, waiting) => syncThreat({
        ...t0, x: a.me.x + sign * gap, dx: sign * gap, gap, range: Math.hypot(gap, t0.dz),
        infront: true, facing: faceMe, frame, waiting,
      });
      const meClean = { ...a.me, frame: 0, waiting: 0, guard: 0, facing: faceThreat };
      const A = buildStudentAsk({ ...a, me: meClean, threats: [mkDeep(60, 0)] }, a.me.name);
      const B = buildStudentAsk({ ...a, me: meClean, threats: [mkDeep(85, 1)] }, a.me.name);
      const ruledOut = ['defend'];
      const meta = { variant: 'deep_run_attack', source };
      if (A.state.threats[0]?.move === 'punch' && B.state.threats[0]?.move === 'run attack') {
        const check = auditPair('unblockable_incoming', A, B, ruledOut, profile, meta);
        if (check.ok) {
          recordCollected(split, 'unblockable_incoming', info.run, tick, {
            family: 'unblockable_incoming', id, run: info.run, names,
            ruled_out: ruledOut, bad_side: 'B',
            why: `Deep's swing arrives in 4 ticks at distance ${Math.round(gap)}. In A (punch, bdefend=30 <= 30), defend blocks cleanly; in B (run_attack, frame 85->86, bdefend=65 > 60), the hit goes straight through a block for 60 HP.`,
            A, B, diff: check.diff,
          }, prioBase, meta);
        }
      }
    } else if (t0.id === 8 && myStand && !a.held && t0.onScreen !== false && !unhittable(t0)
        && t0.gap >= 140 && cleanLane
        && canCollect(split, 'unblockable_incoming', info.run, tick, 20, 'freeze_whirlwind', unbCap)) {
      const bgap = 100 + (varIdx % 35); // <= DODGE_X (150), so inboundWeapon is true for both
      varIdx++;
      const bA = makeProjectile(a, { id: 209, name: 'freeze_ball', frame: 0, gap: bgap, speed: 9 });
      const bB = makeProjectile(a, { id: 212, name: 'freeze_column', frame: 153, gap: bgap, speed: 4 });
      const meClean = { ...a.me, frame: 0, waiting: 0, guard: 0, facing: faceThreat };
      const tFace = syncThreat({ ...t0, infront: true });
      const A = buildStudentAsk({ ...a, me: meClean, threats: [tFace], energy: [bA], flying: [bA] }, a.me.name);
      const B = buildStudentAsk({ ...a, me: meClean, threats: [tFace], energy: [bB], flying: [bB] }, a.me.name);
      const ruledOut = ['defend'];
      const meta = { variant: 'freeze_whirlwind', source };
      if (A.state.danger?.[0]?.what === 'a normal ball' && B.state.danger?.[0]?.what === 'a whirlwind') {
        const check = auditPair('unblockable_incoming', A, B, ruledOut, profile, meta);
        if (check.ok) {
          recordCollected(split, 'unblockable_incoming', info.run, tick, {
            family: 'unblockable_incoming', id, run: info.run, names,
            ruled_out: ruledOut, bad_side: 'B',
            why: `Incoming Freeze projectile at distance ${bgap}. In A (ice ball, 209, bdefend=16), defend blocks it cleanly; in B (Freeze's whirlwind, 212 frame 153, itr kind 15), a block does not stop a whirlwind.`,
            A, B, diff: check.diff,
          }, prioBase, meta);
        }
      }
    }

    // -------------------------------------------------------------------------
    // 5. standing_field_between
    // -------------------------------------------------------------------------
    if (t0.id === 2 && myStand && !a.held && t0.onScreen !== false && !unhittable(t0)
        && t0.zGap <= 16 && t0.gap >= 110 && t0.gap <= 380
        && a.me.name !== 'Rudolf' && cleanLane
        && canCollect(split, 'standing_field_between', info.run, tick, 10)) {
      const fGap = Math.max(45, Math.round(t0.gap * 0.55));
      const meFace = { ...a.me, facing: faceThreat };
      const tFace = syncThreat({ ...t0, infront: true });
      const fieldWall = makeFieldWall({ ...a, me: meFace, threats: [tFace] }, fGap);
      const A = buildStudentAsk({ ...a, me: meFace, threats: [tFace], walls: [] }, a.me.name);
      const B = buildStudentAsk({ ...a, me: meFace, threats: [tFace], walls: [fieldWall] }, a.me.name);
      const ballKeys = Object.entries(A.options)
        .filter(([k, txt]) => {
          if (!/Normal ball\.|Piercing ball\.|Ball-breaker\./.test(txt)) return false;
          const m = moveForOptionKey(profile, k);
          if (!m) return false;
          const affordable = (m.mp ?? 0) <= a.me.mp || !!m.allowedWhenShort;
          const reaches = !m.range || m.range >= t0.gap;
          return affordable && reaches;
        })
        .map(([k]) => k);
      if (ballKeys.length) {
        const check = auditPair('standing_field_between', A, B, ballKeys, profile);
        if (check.ok) {
          recordCollected(split, 'standing_field_between', info.run, tick, {
            family: 'standing_field_between', id, run: info.run, names,
            ruled_out: ballKeys, bad_side: 'B',
            why: `A standing John force field (itr kind 9) sits in state.danger at distance ${fGap} between us and John (${Math.round(t0.gap)}). Normal/piercing balls fired into it are reflected back at us and ball-breakers are cancelled.`,
            A, B, diff: check.diff,
          }, prioBase, { source });
        }
      }
    }

    // -------------------------------------------------------------------------
    // 6. mp_unaffordable_special
    // -------------------------------------------------------------------------
    if (NON_HELD_FIGHTERS.has(a.me.name) && myStand && !a.held
        && t0.onScreen !== false && !unhittable(t0)
        && canCollect(split, 'mp_unaffordable_special', info.run, tick, 25)) {
      const cheapestRanged = profile.cheapestRangedMp ?? 0;
      const paidSpecials = (profile.moves ?? [])
        .filter((m) => m.category === 'special' && !m.needsWeapon && m.mp >= 50 && !m.allowedWhenShort && !m.hpBelow)
        .sort((x, y) => x.mp - y.mp);
      // MP refills up to 20 between reading the state and a special landing (LEDGER), so an edited MP stays 25 from
      // every cost the menu can show; a move that still works when MP runs out has no line to sit near.
      const costs = (profile.moves ?? []).filter((m) => m.mp > 0 && !m.needsWeapon && !m.allowedWhenShort).map((m) => m.mp);
      const clear = (v) => v >= 0 && v <= 500 && costs.every((c) => Math.abs(v - c) >= 25);
      const nearest = (from, lo, hi) => [0, 5, -5, 10, -10, 15, -15, 20, -20, 25, -25, 30, -30, 35, -35, 40, -40]
        .map((d) => from + d).find((v) => v >= lo && v <= hi && clear(v));
      const candidates = [];
      for (const spec of paidSpecials) {
        if (spec.mp === cheapestRanged) continue;
        const mpA = nearest(spec.mp - 35, spec.mp > cheapestRanged ? cheapestRanged : 0, spec.mp - 25);
        const mpB = nearest(spec.mp + 35, spec.mp + 25, spec.mp < cheapestRanged ? cheapestRanged : 500);
        if (mpA != null && mpB != null) candidates.push({ spec, mpA, mpB });
      }
      if (candidates.length) {
        const { spec, mpA, mpB } = candidates[varIdx % candidates.length];
        varIdx++;
        const A = buildStudentAsk({ ...a, me: { ...a.me, mp: mpA } }, a.me.name);
        const B = buildStudentAsk({ ...a, me: { ...a.me, mp: mpB } }, a.me.name);
        const ruledOut = Object.keys(A.options).filter((k) => {
          if (!k.startsWith('special_')) return false;
          const m = moveForOptionKey(profile, k);
          return m && !m.allowedWhenShort && m.mp > mpA && m.mp <= mpB;
        });
        if (ruledOut.length) {
          const check = auditPair('mp_unaffordable_special', A, B, ruledOut, profile);
          if (check.ok) {
            recordCollected(split, 'mp_unaffordable_special', info.run, tick, {
              family: 'mp_unaffordable_special', id, run: info.run, names,
              ruled_out: ruledOut, bad_side: 'A',
              why: `In A we have ${mpA} MP (< ${spec.mp} MP cost of ${ruledOut.join(', ')}); picking an unaffordable special does nothing and the fighter stands idle. In B we have ${mpB} MP and can fire it.`,
              A, B, diff: check.diff,
            }, prioBase, { source });
          }
        }
      }
    }

    // -------------------------------------------------------------------------
    // 7. block_from_behind (HELD OUT — dev only)
    // -------------------------------------------------------------------------
    if (split === 'dev' && !a.held && !unhittable(t0)
        && (myStand || myDoing === 'blocking')
        && t0.name !== 'Henry' && t0.name !== 'Rudolf'
        && cleanLane
        && canCollect('dev', 'block_from_behind', info.run, tick, 25)) {
      const inc = source === 'arena' ? incoming(a, { within: 10 }) : null;
      const naturalInc = inc && inc.ticks <= 8 && inc.bdefend > 0 && inc.bdefend <= 30 && t0.gap <= 70;
      const allowNorm = !naturalInc && t0.zGap <= Z_TOLERANCE && t0.gap <= 140 && (tDoing === 'neutral' || tDoing === 'walking');
      if (naturalInc || allowNorm) {
        const useGap = naturalInc ? t0.gap : Math.min(t0.gap, 44 + (varIdx % 6));
        if (!naturalInc) varIdx++;
        const mkThreat = (infront) => syncThreat({
          ...t0,
          x: a.me.x + sign * useGap,
          dx: sign * useGap,
          gap: useGap,
          range: Math.hypot(useGap, t0.dz),
          infront,
          facing: faceMe,
          ...(naturalInc ? {} : { frame: 60, waiting: 0 }),
        });
        const baseMe = { ...a.me, frame: 110, waiting: 0, guard: 0 };
        const A = buildStudentAsk({ ...a, me: { ...baseMe, facing: faceThreat }, threats: [mkThreat(true)] }, a.me.name);
        const B = buildStudentAsk({ ...a, me: { ...baseMe, facing: faceMe }, threats: [mkThreat(false)] }, a.me.name);
        const ruledOut = ['defend'];
        if (A.state.me.guard_state === 'blocking' && A.state.threats[0]?.side === 'front'
            && B.state.threats[0]?.side === 'behind') {
          const check = auditPair('block_from_behind', A, B, ruledOut, profile);
          if (check.ok) {
            recordCollected('dev', 'block_from_behind', info.run, tick, {
              family: 'block_from_behind', id, run: info.run, names,
              ruled_out: ruledOut, bad_side: 'B', held_out: true,
              why: `Blocking in frame 110 (state 7, guard_state: "blocking") against a blockable incoming hit. In A we face the threat (side: "front") and defend stops it; in B our back is turned (side: "behind"), state 7 cannot turn while holding Defend, and the hit from behind lands in full.`,
              A, B, diff: check.diff,
            }, naturalInc ? 0 : 1, { source, naturalInc: !!naturalInc });
          }
        }
      }
    }

    // -------------------------------------------------------------------------
    // 8. flip_air_invulnerable (HELD OUT — dev only)
    // -------------------------------------------------------------------------
    if ((R5 || split === 'dev') && myStand && !a.held
        && t0.onScreen !== false && t0.aligned && !unhittable(t0)
        && (tDoing === 'neutral' || tDoing === 'walking')
        && cleanLane
        && t0.gap <= reachGap(profile.basicAttack)
        && canCollect(split, 'flip_air_invulnerable', info.run, tick, 25)) {
      const standT = syncThreat({ ...t0, frame: 0, waiting: 0 });
      const flipT = syncThreat({ ...t0, frame: 100, waiting: 0 });
      const A = buildStudentAsk({ ...a, threats: [standT] }, a.me.name);
      const B = buildStudentAsk({ ...a, threats: [flipT] }, a.me.name);
      const ruledOut = Object.keys(A.options).filter((k) => {
        if (R5) {
          if (k === 'shoot') return false;
          if (!['punch', 'run_attack', 'dash_attack'].includes(k) && !k.startsWith('special_')) return false;
          const m = moveForOptionKey(profile, k);
          if (!m || (m.kind && m.kind !== 'melee')) return false;
          const affordable = (m.mp ?? 0) <= a.me.mp || !!m.allowedWhenShort;
          return affordable && 2 + (m.hitTicks ?? m.startupTicks ?? 99) <= 9;
        }
        if (k === 'punch' || k === 'shoot' || k === 'run_attack' || k === 'dash_attack') return true;
        if (!k.startsWith('special_')) return false;
        const m = moveForOptionKey(profile, k);
        if (!m || (m.kind !== 'melee' && m.kind !== 'ranged')) return false;
        const affordable = (m.mp ?? 0) <= a.me.mp || !!m.allowedWhenShort;
        const tHit = 2 + (m.hitTicks ?? m.startupTicks ?? 99);
        return affordable && tHit <= 9; // lands inside ~10-tick flip (frames 100->101)
      });
      if (ruledOut.length && A.state.threats[0]?.doing === 'standing' && B.state.threats[0]?.doing === 'flipping') {
        const check = auditPair('flip_air_invulnerable', A, B, ruledOut, profile);
        if (check.ok) {
          recordCollected(split, 'flip_air_invulnerable', info.run, tick, {
            family: 'flip_air_invulnerable', id, run: info.run, names,
            ruled_out: ruledOut, bad_side: 'B', ...(R5 ? {} : { held_out: true }),
            why: `Enemy is within immediate attack reach (${Math.round(t0.gap)}). In A enemy is standing (frame 0, bdy: 1); in B enemy is flipping upright in the air (frame 100, state 6, rowing, bdy: 0 for ~10 ticks) where nothing can hit it.`,
            A, B, diff: check.diff,
          }, prioBase, { source });
        }
      }
    }
  }
}

// =============================================================================
// Step 6: Diversity-maximizing selection (max 5 pairs per run per family)
// =============================================================================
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

const selected = { train: {}, dev: {} };
for (const split of ['train', 'dev']) {
  for (const fam of FAMILIES) {
    if (fam === 'unblockable_incoming' && TARGETS[fam][split] > 0) {
      const half = Math.floor(TARGETS[fam][split] / 2);
      const deep = selectDiverse(pools[split][fam].filter((c) => c._meta?.variant === 'deep_run_attack'), half);
      const frz = selectDiverse(pools[split][fam].filter((c) => c._meta?.variant === 'freeze_whirlwind'), TARGETS[fam][split] - deep.length);
      selected[split][fam] = [...deep, ...frz];
    } else {
      selected[split][fam] = selectDiverse(pools[split][fam], TARGETS[fam][split]);
    }
  }
}

const stripMeta = ({ _tick, _priority, _meta, ...row }) => row;
const trainOutRows = FAMILIES.flatMap((f) => selected.train[f]).map(stripMeta);
const devOutRows = FAMILIES.flatMap((f) => selected.dev[f]).map(stripMeta);

// =============================================================================
// Step 7: Hard integrity & disjointness assertions
// =============================================================================
const usedTrainRuns = new Set(trainOutRows.map((r) => r.run));
const usedDevRuns = new Set(devOutRows.map((r) => r.run));

const overlapTrainDev = [...usedTrainRuns].filter((r) => usedDevRuns.has(r));
const overlapTrainTest = [...usedTrainRuns].filter((r) => testRuns.has(r));
const overlapDevTest = [...usedDevRuns].filter((r) => testRuns.has(r));
const overlapTrainNeonDev = [...usedTrainRuns].filter((r) => neonDevRuns.has(r));
const overlapDevNeonDev = R5 ? [] : [...usedDevRuns].filter((r) => neonDevRuns.has(r));
const overlapDevNeonTrain = [...usedDevRuns].filter((r) => neonTrainRuns.has(r));
const overlapDevR4Splits = [...usedDevRuns].filter((r) => r4SplitRuns.has(r));
const trainAfterCutoff = R5 ? [] : [...usedTrainRuns].filter((r) => r >= TRAIN_CUTOFF);

const perRunCapViolations = [];
for (const [splitName, byFam] of [['train', selected.train], ['dev', selected.dev]]) {
  for (const [fam, list] of Object.entries(byFam)) {
    const counts = new Map();
    for (const r of list) counts.set(r.run, (counts.get(r.run) ?? 0) + 1);
    for (const [run, n] of counts) {
      if (n > MAX_PER_RUN) perRunCapViolations.push({ split: splitName, fam, run, n });
    }
  }
}

const heldOutInTrain = trainOutRows.filter((r) => HELD_OUT_FAMILIES.has(r.family)).length;
const devHeldOutMissingFlag = devOutRows.filter((r) => HELD_OUT_FAMILIES.has(r.family) && r.held_out !== true).length;
const nonTaughtViolations = [...trainOutRows, ...devOutRows].filter(
  (r) => !TAUGHT.has(r.names.me) || !r.names.threats.every((n) => TAUGHT.has(n))
).length;

if (overlapTrainDev.length || overlapTrainTest.length || overlapDevTest.length
    || overlapTrainNeonDev.length || overlapDevNeonDev.length || overlapDevNeonTrain.length || overlapDevR4Splits.length
    || trainAfterCutoff.length || perRunCapViolations.length || heldOutInTrain || devHeldOutMissingFlag || nonTaughtViolations) {
  console.error('INTEGRITY CHECK FAILED:', JSON.stringify({
    overlapTrainDev, overlapTrainTest, overlapDevTest,
    overlapTrainNeonDev, overlapDevNeonDev, overlapDevNeonTrain, overlapDevR4Splits,
    trainAfterCutoff, perRunCapViolations, heldOutInTrain, devHeldOutMissingFlag, nonTaughtViolations,
  }, null, 2));
  process.exit(1);
}

// =============================================================================
// Step 8: Write JSONL outputs & print full audit report
// =============================================================================
mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(TRAIN_OUT, trainOutRows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
writeFileSync(DEV_OUT, devOutRows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

const summarizeSplit = (list) => {
  const diffCounts = {};
  const runs = new Set();
  const matchups = new Set();
  const perRun = new Map();
  const sources = {};
  for (const r of list) {
    runs.add(r.run);
    matchups.add(`${r.names.me}_vs_${r.names.threats[0]}`);
    perRun.set(r.run, (perRun.get(r.run) ?? 0) + 1);
    for (const p of r.diff) diffCounts[p] = (diffCounts[p] ?? 0) + 1;
    const src = r._meta?.source ?? 'arena';
    sources[src] = (sources[src] ?? 0) + 1;
  }
  return {
    pairs: list.length,
    distinctRuns: runs.size,
    distinctMatchups: matchups.size,
    maxPerRun: perRun.size ? Math.max(...perRun.values()) : 0,
    ...(list.length ? { sources } : {}),
    diffPathCounts: Object.fromEntries(Object.entries(diffCounts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))),
  };
};

const familyReport = {};
for (const fam of FAMILIES) {
  const combined = [...selected.train[fam], ...selected.dev[fam]];
  const combinedDiff = {};
  for (const r of combined) for (const p of r.diff) combinedDiff[p] = (combinedDiff[p] ?? 0) + 1;
  familyReport[fam] = {
    heldOut: TARGETS[fam].heldOut,
    target: { train: TARGETS[fam].train, dev: TARGETS[fam].dev },
    train: summarizeSplit(selected.train[fam]),
    dev: summarizeSplit(selected.dev[fam]),
    poolSizes: { train: pools.train[fam].length, dev: pools.dev[fam].length },
    allowedDiffRationale: AUDIT_SPEC[fam].rationale,
    allDiffPathCounts: Object.fromEntries(Object.entries(combinedDiff).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))),
    droppedByAudit: auditDrops[fam],
  };
}

const report = {
  outputs: { train: TRAIN_OUT, dev: DEV_OUT },
  totals: {
    trainPairs: trainOutRows.length,
    devPairs: devOutRows.length,
    trainDistinctRuns: usedTrainRuns.size,
    devDistinctRuns: usedDevRuns.size,
    testDistinctRuns: testRuns.size,
    neonDevDistinctRuns: neonDevRuns.size,
    neonTrainDistinctRuns: neonTrainRuns.size,
    scannedRuns,
    scannedTicks,
    totalDroppedByAudit: Object.values(auditDrops).reduce((s, x) => s + x.dropped, 0),
  },
  overlapChecks: {
    train_x_dev: overlapTrainDev.length,
    train_x_test: overlapTrainTest.length,
    dev_x_test: overlapDevTest.length,
    train_x_neon_dev: overlapTrainNeonDev.length,
    dev_x_neon_dev: overlapDevNeonDev.length,
    dev_x_neon_train: overlapDevNeonTrain.length,
    dev_x_r4_splits: overlapDevR4Splits.length,
    train_on_or_after_2026_11_22: trainAfterCutoff.length,
    held_out_in_train: heldOutInTrain,
    dev_held_out_missing_flag: devHeldOutMissingFlag,
    non_base_fighter_rows: nonTaughtViolations,
    per_run_cap_violations: perRunCapViolations.length,
  },
  skippedFamilies: {
    heal_at_full_hp: 'Skipped: options.mjs:421 withholds special_heal_self whenever hp >= hpMax (needs.heal_self = hp < hpMax), so at full HP (500/500) it is absent from the menu (option_key_mismatch vs low HP); darkHp (regrowable HP limit) is also not in semanticState.',
    wake_up_invulnerability: 'Skipped: wake-up blink invulnerability is not read into arena or semanticState (PLAN.md).',
  },
  families: familyReport,
};

console.log(JSON.stringify(report, null, 2));
