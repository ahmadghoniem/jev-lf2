/**
 * Round 4b batch-3 flipped-fact contrast builder (`neon-plan/build-flips-extra2.mjs`).
 *
 * Implements the council-agreed list (`council-families.md`, `council-families-2.md`)
 * through today's harness (`studentCopy` from `jev-harness/src/state/student.mjs`,
 * calling `resetFrameMemory()` before every rebuilt ask), and writes:
 *   - C:/LF2-Remastered/neon-plan/data-r4/flips-train-extra2.jsonl
 *   - C:/LF2-Remastered/neon-plan/data-r4/flips-dev-extra2.jsonl
 *
 * Families and targets:
 *   - our_guard_near_break           : train ~300, dev ~40  (guard + bdefend > 30 breaks guard: worn meter vs normal hit + fresh meter vs 31-60 cost hit)
 *   - icicle_on_frozen               : train ~300, dev ~40  (Freeze's icicle misses frozen enemy; ice ball / sword still hit)
 *   - charge_into_standing_field     : train ~300, dev ~40* (committed rushing/leaping specials into John's standing field; walking moves path around it)
 *   - ice_ball_converts_ours         : train ~300, dev ~40  (John/Deep/Dennis/Woody/Davis normal balls fired into Freeze's ice ball convert & return)
 *   - burning_enemy_melee            : train ~300, dev ~40  (burning state 18 arc carries burn hitbox; punch/rush/run_attack/run_in ruled out vs staggered)
 *   - louis_passive_armour           : HELD OUT,   dev ~40* (Louis standing/walking/running/jumping/blocking with guard <= 1 takes 1/10 non-elemental dmg & no stagger)
 *   - reflect_special_vs_strong_ball : train ~300, dev ~40  (Woody cleg, Louis 1000foot etc. reflect 3000 normal balls, cannot touch 3006/3005 strong balls)
 *
 * Skipped (verified against px.js / options.mjs / student.mjs):
 *   - hold_throw: In px.js, catch starts i3=300; each punch drains ~57-61, so after 4 punches ~5-8 ticks remain on frame 121
 *     for throw/turn_into_held, and the 5th punch drains i3<0 and releases into Ts=181 (falling beside you, 0 landing dmg, ~38t down).
 *     At punches=5 options.mjs:1329 already drops throws/transform (cannot share menu with 0..4). At 0..4 punches, punch_held
 *     still deals 15 dmg and knocks down — no game rule invalidates/whiffs punch_held at 4 punches or throw at 0..3; preferring
 *     4 punches -> throw (90 dmg + 200 throw + 55t down) over 5 punches (75 dmg + beside + 38t down) is a tactical preference, not a rule-out.
 *
 * Run from jev-harness:
 *   cd C:/LF2-Remastered/jev-harness && node ../neon-plan/build-flips-extra2.mjs
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { markThrown } from './history.mjs';

const H = 'file:///C:/LF2-Remastered/jev-harness/src';
const { offer, drexPolicy } = await import(`${H}/executor/policies.mjs`);
const { semanticState, doing, unhittable, Z_TOLERANCE, Y_TOLERANCE, resetFrameMemory } = await import(`${H}/state/arena.mjs`);
const { setMenuFiltersOff, label } = await import(`${H}/state/options.mjs`);
const { studentCopy, TAUGHT, withoutSaid } = await import(`${H}/state/student.mjs`);
const { ballSpent, ticksToMeet } = await import(`${H}/state/enemykit.mjs`);
const { incoming, inboundWeapon } = await import(`${H}/executor/reflex.mjs`);
const { profileFor, framesFor, index } = await import(`${H}/lf2data/tables.mjs`);
const { nextHit, reachGap, REACH_SLACK } = await import(`${H}/lf2data/frames.mjs`);
const { BOT } = await import(`${H}/state/bot.mjs`);

const RUNS_DIR = 'C:/LF2-Remastered/jev-harness/runs';
const TEST_CF_PATH = 'C:/LF2-Remastered/neon-plan/counterfactuals-r4.jsonl';
const NEON_DEV_PATH = `${process.env.BUILD_DIR ?? `C:/LF2-Remastered/neon-plan/${process.argv.includes('--split') ? 'data-r5' : 'data-r4'}`}/flips-dev.jsonl`; // round 5: its own build's files
const NEON_TRAIN_PATH = `${process.env.BUILD_DIR ?? `C:/LF2-Remastered/neon-plan/${process.argv.includes('--split') ? 'data-r5' : 'data-r4'}`}/flips-train.jsonl`; // round 5: its own build's files
const EXTRA1_DEV_PATH = `${process.env.BUILD_DIR ?? `C:/LF2-Remastered/neon-plan/${process.argv.includes('--split') ? 'data-r5' : 'data-r4'}`}/flips-dev-extra.jsonl`; // round 5: its own build's files
const EXTRA1_TRAIN_PATH = `${process.env.BUILD_DIR ?? `C:/LF2-Remastered/neon-plan/${process.argv.includes('--split') ? 'data-r5' : 'data-r4'}`}/flips-train-extra.jsonl`; // round 5: its own build's files
// round 5: dev games may hold val rows (both come from the val games), never training rows
const R4_SPLIT_PATHS = process.argv.includes('--split') ? [`${process.env.BUILD_DIR ?? 'C:/LF2-Remastered/neon-plan/data-r5'}/train.jsonl`] : [
  'C:/LF2-Remastered/neon-plan/data-r4/train.jsonl',
  'C:/LF2-Remastered/neon-plan/data-r4/val.jsonl',
  'C:/LF2-Remastered/neon-plan/data-r4/holdout.jsonl',
];
// Round 5 (--split data-r5/split.json, make-split.mjs): dev = that file's val games, train = every other non-test game;
// charge_into_standing_field is not built (council-final-data.md:145, the owner 2026-11-25: keep it out). Without
// --split the round 4 build is unchanged.
const SPLIT_PATH = process.argv.includes('--split') ? process.argv[process.argv.indexOf('--split') + 1] : null;
const SPLIT = SPLIT_PATH && JSON.parse(readFileSync(SPLIT_PATH, 'utf8'));
const R5 = !!SPLIT;
// BUILD_DIR: the build's own folder (the touch-up build must not write into data-r5, the r5 bundle).
const OUT_DIR = process.env.BUILD_DIR ?? (R5 ? 'C:/LF2-Remastered/neon-plan/data-r5' : 'C:/LF2-Remastered/neon-plan/data-r4');
const TRAIN_OUT = `${OUT_DIR}/flips-train-extra2.jsonl`;
const DEV_OUT = `${OUT_DIR}/flips-dev-extra2.jsonl`;
const TRAIN_CUTOFF = '2026-11-22';
const MAX_PER_RUN = 5;

const TARGETS = {
  our_guard_near_break:           { train: 300, dev: 40, heldOut: false },
  icicle_on_frozen:               { train: 300, dev: 40, heldOut: false },
  charge_into_standing_field:     { train: R5 ? 0 : 300, dev: R5 ? 0 : 40, heldOut: false },
  ice_ball_converts_ours:         { train: 300, dev: 40, heldOut: false },
  burning_enemy_melee:            { train: 300, dev: 40, heldOut: false },
  louis_passive_armour:           { train: 0,   dev: 40, heldOut: true },
  reflect_special_vs_strong_ball: { train: 300, dev: 40, heldOut: false },
  ...(R5 && { ball_into_flame: { train: 150, dev: 30, heldOut: false } }),
};
const FAMILIES = Object.keys(TARGETS);
const HELD_OUT_FAMILIES = new Set(FAMILIES.filter((f) => TARGETS[f].heldOut));

// Deterministic PRNG
let rngState = 91827;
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

function buildStudentAsk(arena, character, { filtersOff = [] } = {}) {
  setMenuFiltersOff(filtersOff);
  try {
    const profile = profileFor(character);
    resetFrameMemory(); // Claude, after Grok's audit: no frame memory carried over from previous half or moment
    const a = { ...arena, nearest: arena.threats?.[0]?.gap ?? Infinity };
    const rawOptions = offer(a, profile);
    const policy = drexPolicy({ model: 'flips-r4b-extra2', audience: 'cloud', readyInMs: () => 0 }, profile);
    const questions = policy.questions(rawOptions, a);
    const teacherState = semanticState({ arena: a, profile });
    const copy = studentCopy({ state: teacherState, questions: { action: questions.action }, arena: a });
    return {
      state: copy.state,
      instructions: copy.questions.action.instructions,
      options: copy.questions.action.criteria,
      ...(copy.questions.action.calc && { calc: copy.questions.action.calc }),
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
  our_guard_near_break: {
    requiredAny: [['state.me.guard_meter'], ['state.threats[0].move']],
    allowed: (p, _profile, meta) => {
      if (meta?.variant === 'worn_meter_normal_hit') return p === 'state.me.guard_meter';
      if (meta?.variant === 'fresh_meter_heavy_hit') {
        return (
          p === 'state.threats[0].move'
          || p === 'state.threats[0].takes_effect_in'
          || p === 'instructions'
          || p === 'options.rush_attack'
        );
      }
      return false;
    },
    rationale: 'Two variants: (1) worn meter vs normal hit (<=30 bdefend): state.me.guard_meter only; (2) fresh meter (0 of 30) vs 31-60 bdefend swing: state.threats[0].move (+ optional takes_effect_in / instructions swing-arrival tick / options.rush_attack). Zero defend or other option diffs.',
  },
  icicle_on_frozen: {
    required: ['state.threats[0].doing', 'options.special_Down_punch'],
    allowed: (p, profile) => {
      if (p === 'state.threats[0].doing' || p === 'state.threats[0].vulnerable' || p === 'instructions') return true;
      if (p.startsWith('options.')) {
        const k = p.slice('options.'.length);
        if (['special_Down_punch', 'special_ball1', 'special_Whirlwind', 'punch', 'rush_attack', 'run_attack', 'dash_attack'].includes(k)) {
          return true;
        }
        const m = moveForOptionKey(profile, k);
        return !!m && (m.kind === 'melee' || m.kind === 'ranged');
      }
      return false;
    },
    rationale: 'state.threats[0].doing ("standing" -> "frozen"), vulnerable, instructions ("The enemy cannot move or block right now."), frozenNote/helpless timing on Freeze attacks (special_Down_punch ruled out only; special_ball1/special_Sword stay legal). Zero diffs on defend/wait/movement/Sword.',
  },
  charge_into_standing_field: {
    required: ['state.danger'],
    allowed: (p) => p === 'state.danger',
    rationale: 'state.danger only (exact addition of { what: "force field", distance, side: "front", line, line_gap } from standing itr kind 9). Zero instruction or option text diffs.',
  },
  ice_ball_converts_ours: {
    required: ['state.threats[0].name'],
    allowed: (p) => (
      p === 'state.threats[0].name'
      || p === 'state.danger[0].arrives_in_ticks'
      || p === 'options.close_in'
      || p === 'options.jump_back'
      || p === 'options.punch'
    ),
    rationale: 'state.threats[0].name (non-Freeze normal-ball fighter vs Freeze) plus optional arrives_in_ticks / punchBallText eta / enemyReach clause in close_in & jump_back. state.danger[0].what ("a normal ball") and distance stay identical; zero instruction diffs.',
  },
  // Round 5: Firen's flame (object 211, flying frames 1-9, state 18) in danger vs the same moment without it.
  ball_into_flame: {
    required: ['state.danger'],
    allowed: (p) => p === 'state.danger' || p === 'instructions',
    rationale: 'state.danger only (the logged flame removed in A), plus the incoming line of the instructions it drives.',
  },
  burning_enemy_melee: {
    required: ['state.threats[0].doing'],
    allowed: (p) => (
      p === 'state.threats[0].doing'
      || p === 'state.threats[0].open_ticks'
      || p === 'state.threats[0].takes_effect_in'
      || p === 'options.rush_attack'
      || p === 'options.run_attack'
    ),
    rationale: 'state.threats[0].doing ("staggered" vs "burning"), open_ticks (staggered), takes_effect_in (burning active hitbox = 0), and legitimate rush_attack/run_attack window note from options.mjs. Zero instruction or ball/defend/movement diffs.',
  },
  louis_passive_armour: {
    required: ['state.threats[0].guard_meter'],
    allowed: (p) => p === 'state.threats[0].guard_meter',
    rationale: 'state.threats[0].guard_meter only (0..1 of 30 passive armour active vs >1 of 30 armour off on standing/walking/running Louis). Zero instruction or option text diffs.',
  },
  reflect_special_vs_strong_ball: {
    required: ['state.danger[0].what'],
    allowed: (p) => (
      p === 'state.danger[0].what'
      || p === 'state.danger[0].arrives_in_ticks'
      || p === 'options.punch'
    ),
    rationale: 'state.danger[0].what ("a normal ball" vs "a piercing ball" / "a ball-breaker"), optional arrives_in_ticks when speeds differ, and legitimate punchBallText on plain punch (only fired for 3000 normal balls). Zero instruction or reflecting-special option diffs.',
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
  if (fam === 'charge_into_standing_field') {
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
const extra1DevRuns = readRunSet(EXTRA1_DEV_PATH, (r) => r.run);
const extra1TrainRuns = readRunSet(EXTRA1_TRAIN_PATH, (r) => r.run);
const r4SplitRuns = new Set();
for (const p of R4_SPLIT_PATHS) {
  for (const r of readRunSet(p, (row) => row.run || row.id?.split('/')[0])) r4SplitRuns.add(r);
}
const forbiddenEverywhere = new Set([...testRuns, ...(R5 ? [] : [...neonDevRuns, ...extra1DevRuns])]);
const usedByAnyOtherSplit = new Set([
  ...testRuns, ...neonDevRuns, ...neonTrainRuns, ...extra1DevRuns, ...extra1TrainRuns, ...r4SplitRuns,
]);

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

const CONVERT_FIGHTERS = new Set(['John', 'Deep', 'Dennis', 'Woody', 'Davis']);
const CONVERT_BALL_IDS = new Set([200, 203, 205, 206, 207, 215, 216]);
const CHARGE_FIGHTERS = new Set(['Firen', 'Woody', 'Louis', 'Dennis', 'Deep', 'Davis', 'Rudolf']);
const REFLECT_FIGHTERS = new Set(['Woody', 'Louis', 'Davis', 'Dennis', 'Deep', 'Rudolf']);

// 1. All untouched post-cutoff runs and untouched arena runs go to dev.
for (const r of catalog) {
  if (r.untouched && (!r.preCutoff || r.source === 'arena')) devRuns.add(r.run);
}
// 2. Reserve all untouched Louis-foe runs for louis_passive_armour (held out, dev only).
for (const r of catalog) {
  if (r.untouched && r.foe === 'Louis') devRuns.add(r.run);
}
// 3. Reserve untouched John-foe runs if any exist (already 0 usable untouched, checked explicitly).
for (const r of catalog) {
  if (r.untouched && r.foe === 'John') devRuns.add(r.run);
}
// 4. Reserve untouched Freeze-me runs for icicle_on_frozen dev (14 runs -> ~40 dev pairs, leaving remaining Freeze runs for train).
assignToDev((r) => r.me === 'Freeze', 14);
// 5. Reserve diverse untouched runs for ice_ball_converts_ours, reflect_special_vs_strong_ball, our_guard_near_break, burning_enemy_melee.
assignToDev((r) => CONVERT_FIGHTERS.has(r.me), 35);
assignToDev((r) => REFLECT_FIGHTERS.has(r.me), 30);
assignToDev((r) => r.me !== 'Freeze', 40);

// 6. All remaining pre-cutoff runs (not in forbiddenEverywhere, not in devRuns) go to train.
for (const r of catalog) {
  if (!devRuns.has(r.run) && r.preCutoff) trainRuns.add(r.run);
}
// Round 5: the shared game split replaces steps 1-6.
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

// Per-fighter normal (<=30 bdefend) vs heavy (31..60 bdefend) melee swing entries for fresh_meter_heavy_hit
const GUARD_SWING_PAIRS = {
  // [frameA (bd<=30), frameB (31<=bd<=60), maxGap]
  Firen:  [[85, 90, 42]],
  Dennis: [[60, 90, 45]],
  Freeze: [[60, 90, 42]],
  Henry:  [[85, 90, 56]],
  Woody:  [[60, 70, 45]],
  Davis:  [[60, 70, 40], [60, 85, 40]],
  John:   [[60, 90, 45]],
  Deep:   [[60, 70, 45]],
  Louis:  [[85, 70, 42]],
};

// Committed rushing/leaping/charge specials that do NOT path around arena.walls once within reachGap (or anytime for charge)
const CHARGING_SPECIAL_CHECK = (profile, m, tGap, fGap) => {
  if (!m || m.category !== 'special') return false;
  if (m.form === 'charge') return tGap > fGap + 15;
  if (m.kind === 'melee' && (m.leaps || (m.travel ?? 0) > 60)) {
    return tGap > fGap + 15 && tGap <= reachGap(m);
  }
  return false;
};

// Non-elemental reflecting melee specials (px.js: type 0, effect not 2/20, sends state 3000 back, cannot touch 3006/3005)
const isReflectingMeleeSpecial = (m) => (
  m && m.category === 'special' && m.kind === 'melee' && !m.needsWeapon && (m.damage ?? 0) > 0 && !m.shield
);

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
  if (info.me === 'Freeze' && pools.train.icicle_on_frozen.length < TARGETS.icicle_on_frozen.train * 4) return true;
  if (info.foe === 'John' && CHARGE_FIGHTERS.has(info.me) && pools.train.charge_into_standing_field.length < TARGETS.charge_into_standing_field.train * 4) return true;
  if (CONVERT_FIGHTERS.has(info.me) && pools.train.ice_ball_converts_ours.length < TARGETS.ice_ball_converts_ours.train * 4) return true;
  if (REFLECT_FIGHTERS.has(info.me) && pools.train.reflect_special_vs_strong_ball.length < TARGETS.reflect_special_vs_strong_ball.train * 4) return true;
  if (pools.train.our_guard_near_break.length < TARGETS.our_guard_near_break.train * 4) return true;
  if (pools.train.burning_enemy_melee.length < TARGETS.burning_enemy_melee.train * 4) return true;
  return false;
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
    const cleanLane = (a.flying || []).length === 0 && (a.energy || []).length === 0 && (a.ownEnergy || []).length === 0 && (a.walls || []).every((w) => !w.field);
    const sign = t0.dx >= 0 ? 1 : -1;
    const faceThreat = t0.dx >= 0 ? 'right' : 'left';
    const faceMe = t0.dx >= 0 ? 'left' : 'right';

    // -------------------------------------------------------------------------
    // 1. our_guard_near_break (worn meter vs normal hit + fresh meter vs 31-60 hit)
    // -------------------------------------------------------------------------
    const guardCap = TARGETS.our_guard_near_break[split] * 2;
    if (myStand && !a.held && !unhittable(t0)
        && canCollect(split, 'our_guard_near_break', info.run, tick, 20, 'worn_meter_normal_hit', guardCap)) {
      const inc = incoming(a, { within: 10 });
      const wpn = source === 'arena' ? inboundWeapon(a) : null;
      const incBd = inc ? inc.bdefend : null;
      const wpnBd = wpn ? bdefendOfObject(wpn.id, wpn.frame) : null;
      const hasIncOk = inc && inc.ticks <= 8 && incBd > 0 && incBd <= 30 && t0.infront;
      const hasWpnOk = wpn && wpn.eta <= 8 && !ballSpent(wpn) && wpnBd > 0 && wpnBd <= 30 && wpn.infront;
      const heavyConcurrent = (inc && incBd > 30) || (wpn && wpnBd > 30);
      if ((hasIncOk || hasWpnOk) && !heavyConcurrent) {
        const threatBd = Math.max(hasIncOk ? incBd : 0, hasWpnOk ? wpnBd : 0);
        const ticksToLand = hasIncOk && hasWpnOk
          ? Math.min(inc.ticks, Math.floor(wpn.eta))
          : hasIncOk ? inc.ticks : Math.floor(wpn.eta);
        // Worn guard meter: after ticking down 1/tick until arrival, gA + threatBd <= 30, gB + threatBd > 30.
        const minGB = Math.min(29, Math.max(18, 31 - threatBd + ticksToLand));
        const maxGA = Math.max(0, Math.min(10, 30 - threatBd + ticksToLand));
        const gA = (varIdx % 3 === 0) ? 0 : Math.min(maxGA, 2 + (varIdx % 7));
        const gB = Math.min(29, minGB + (varIdx % 5));
        varIdx++;
        if (Math.max(0, gA - ticksToLand) + threatBd <= 30 && Math.max(0, gB - ticksToLand) + threatBd > 30) {
          const baseMe = { ...a.me, frame: 0, waiting: 0 };
          const A = buildStudentAsk({ ...a, me: { ...baseMe, guard: gA } }, a.me.name);
          const B = buildStudentAsk({ ...a, me: { ...baseMe, guard: gB } }, a.me.name);
          const ruledOut = ['defend'];
          const meta = { variant: 'worn_meter_normal_hit', source };
          if (A.state.me.guard_state === 'none' && B.state.me.guard_state === 'none') {
            const check = auditPair('our_guard_near_break', A, B, ruledOut, profile, meta);
            if (check.ok) {
              recordCollected(split, 'our_guard_near_break', info.run, tick, {
                family: 'our_guard_near_break', id, run: info.run, names,
                ruled_out: ruledOut, bad_side: 'B',
                why: `Incoming normal hit (bdefend=${threatBd} <= 30, lands in ${ticksToLand}t). In A (guard_meter: "${gA} of 30"), guard + bdefend - ticks <= 30 so defend holds; in B (guard_meter: "${gB} of 30"), guard + bdefend - ticks > 30 so blocking breaks our guard into state 8 (frame 112).`,
                A, B, diff: check.diff,
              }, prioBase, meta);
            }
          }
        }
      }
    }
    const swingPairs = GUARD_SWING_PAIRS[t0.name];
    if (swingPairs && myStand && !a.held && t0.onScreen !== false && t0.zGap <= Z_TOLERANCE && !unhittable(t0)
        && (tDoing === 'neutral' || tDoing === 'walking' || tDoing === 'attacking' || tDoing === 'winding_up_attack')
        && cleanLane
        && canCollect(split, 'our_guard_near_break', info.run, tick, 20, 'fresh_meter_heavy_hit', guardCap)) {
      const [fA, fB, maxGap] = swingPairs[varIdx % swingPairs.length];
      varIdx++;
      const useGap = t0.gap <= maxGap ? t0.gap : Math.max(24, maxGap - (varIdx % 10));
      const mkT = (fr) => syncThreat({
        ...t0, x: a.me.x + sign * useGap, dx: sign * useGap, gap: useGap, range: Math.hypot(useGap, t0.dz),
        infront: true, facing: faceMe, frame: fr, waiting: 0,
      });
      const tA = mkT(fA);
      const tB = mkT(fB);
      const hA = nextHit(framesFor(t0.id), fA, 0, 10);
      const hB = nextHit(framesFor(t0.id), fB, 0, 10);
      if (hA && hB && hA.bdefend > 0 && hA.bdefend <= 30 && hB.bdefend > 30 && hB.bdefend <= 60) {
        const meClean = { ...a.me, frame: 0, waiting: 0, guard: 0, facing: faceThreat };
        const A = buildStudentAsk({ ...a, me: meClean, threats: [tA] }, a.me.name);
        const B = buildStudentAsk({ ...a, me: meClean, threats: [tB] }, a.me.name);
        const ruledOut = ['defend'];
        const meta = { variant: 'fresh_meter_heavy_hit', source };
        if (A.state.me.guard_meter === '0 of 30' && A.options.defend === B.options.defend) {
          const check = auditPair('our_guard_near_break', A, B, ruledOut, profile, meta);
          if (check.ok) {
            recordCollected(split, 'our_guard_near_break', info.run, tick, {
              family: 'our_guard_near_break', id, run: info.run, names,
              ruled_out: ruledOut, bad_side: 'B',
              why: `Fresh guard_meter ("0 of 30") vs ${t0.name}'s incoming swing at distance ${Math.round(useGap)}. In A (${A.state.threats[0].move}, bdefend=${hA.bdefend} <= 30), defend holds; in B (${B.state.threats[0].move}, bdefend=${hB.bdefend} in 31-60), 0 + ${hB.bdefend} > 30 breaks our guard on hit.`,
              A, B, diff: check.diff,
            }, prioBase, meta);
          }
        }
      }
    }

    // -------------------------------------------------------------------------
    // 2. icicle_on_frozen (Freeze only: icicle misses frozen enemy; ice ball/sword still hit)
    // -------------------------------------------------------------------------
    if (a.me.name === 'Freeze' && a.me.mp >= 150 && myStand && !a.held
        && t0.onScreen !== false && t0.aligned && !unhittable(t0)
        && (tDoing === 'neutral' || tDoing === 'walking')
        && t0.gap >= 30 && t0.gap <= 205
        && cleanLane
        && canCollect(split, 'icicle_on_frozen', info.run, tick, 12)) {
      const standT = syncThreat({ ...t0, frame: 0, waiting: 0 });
      const frozenT = syncThreat({ ...t0, frame: 200, waiting: 0 });
      const A = buildStudentAsk({ ...a, threats: [standT] }, 'Freeze');
      const B = buildStudentAsk({ ...a, threats: [frozenT] }, 'Freeze');
      const ruledOut = ['special_Down_punch'];
      if ('special_Down_punch' in A.options && A.state.threats[0]?.doing === 'standing' && B.state.threats[0]?.doing === 'frozen') {
        const check = auditPair('icicle_on_frozen', A, B, ruledOut, profile);
        if (check.ok) {
          recordCollected(split, 'icicle_on_frozen', info.run, tick, {
            family: 'icicle_on_frozen', id, run: info.run, names,
            ruled_out: ruledOut, bad_side: 'B',
            why: `Enemy is within Freeze's icicle reach (${Math.round(t0.gap)} <= 218). In A (standing), special_Down_punch freezes and deals 60; in B (state 13 frozen, frames 200-202), px.js (effect 30) skips frozen bodies completely so icicle misses. Ice ball (effect 3) and ice sword still hit without refreezing.`,
            A, B, diff: check.diff,
          }, prioBase, { source });
        }
      }
    }

    // -------------------------------------------------------------------------
    // 3. charge_into_standing_field (rushing/leaping/charge specials into John's standing field)
    // -------------------------------------------------------------------------
    if (t0.id === 2 && CHARGE_FIGHTERS.has(a.me.name) && myStand && !a.held
        && t0.onScreen !== false && !unhittable(t0)
        && t0.zGap <= 16 && t0.gap >= 85 && t0.gap <= 290
        && cleanLane
        && canCollect(split, 'charge_into_standing_field', info.run, tick, 6)) {
      const fGap = Math.max(45, Math.round(t0.gap * 0.55));
      const meFace = { ...a.me, facing: faceThreat };
      const tFace = syncThreat({ ...t0, infront: true });
      const fieldWall = makeFieldWall({ ...a, me: meFace, threats: [tFace] }, fGap);
      const A = buildStudentAsk({ ...a, me: meFace, threats: [tFace], walls: [] }, a.me.name);
      const B = buildStudentAsk({ ...a, me: meFace, threats: [tFace], walls: [fieldWall] }, a.me.name);
      const ruledOut = Object.keys(A.options).filter((k) => {
        if (!k.startsWith('special_')) return false;
        const m = moveForOptionKey(profile, k);
        if (!m) return false;
        const affordable = (m.mp ?? 0) <= a.me.mp || !!m.allowedWhenShort;
        return affordable && CHARGING_SPECIAL_CHECK(profile, m, t0.gap, fGap);
      });
      if (ruledOut.length) {
        const check = auditPair('charge_into_standing_field', A, B, ruledOut, profile);
        if (check.ok) {
          recordCollected(split, 'charge_into_standing_field', info.run, tick, {
            family: 'charge_into_standing_field', id, run: info.run, names,
            ruled_out: ruledOut, bad_side: 'B',
            why: `John's standing force field (itr kind 9: 40 dmg + knockdown) sits in state.danger at ${fGap} between us and John (${Math.round(t0.gap)}). Unlike close_distance/close_in/rush_attack/run_attack/run_in (which path around arena.walls), aimedAttack fires [${ruledOut.join(', ')}] straight through the field without pathing around it.`,
            A, B, diff: check.diff,
          }, prioBase, { source });
        }
      }
    }

    // -------------------------------------------------------------------------
    // 4. ice_ball_converts_ours (John/Deep/Dennis/Woody/Davis normal balls vs Freeze's ice ball)
    // -------------------------------------------------------------------------
    if (CONVERT_FIGHTERS.has(a.me.name) && myStand && !a.held
        && t0.onScreen !== false && !unhittable(t0) && t0.gap >= 155
        && cleanLane
        && canCollect(split, 'ice_ball_converts_ours', info.run, tick, 20)) {
      const bgap = 115 + ((varIdx * 11) % 35); // 115..149 (< 155 <= t0.gap, inside DODGE_X=150)
      const nonFreezeCast = [
        { id: 5, name: 'Woody', ballId: 206, ballName: 'woody_ball', speed: 17 },
        { id: 9, name: 'Dennis', ballId: 205, ballName: 'dennis_ball', speed: 15 },
        { id: 2, name: 'John', ballId: 200, ballName: 'john_ball', speed: 18 },
        { id: 11, name: 'Davis', ballId: 207, ballName: 'davis_ball', speed: 4 },
      ][varIdx % 4];
      varIdx++;
      const bA = makeProjectile(a, { id: nonFreezeCast.ballId, name: nonFreezeCast.ballName, frame: 0, gap: bgap, speed: nonFreezeCast.speed });
      const bB = makeProjectile(a, { id: 209, name: 'freeze_ball', frame: 0, gap: bgap, speed: 9 });
      const meClean = { ...a.me, facing: faceThreat, guard: 0 };
      const tA = syncThreat({ ...t0, id: nonFreezeCast.id, name: nonFreezeCast.name, frame: 0, waiting: 0, infront: true });
      const tB = syncThreat({ ...t0, id: 8, name: 'Freeze', frame: 0, waiting: 0, infront: true });
      const A = buildStudentAsk({ ...a, me: meClean, threats: [tA], energy: [bA], flying: [bA] }, a.me.name);
      const B = buildStudentAsk({ ...a, me: meClean, threats: [tB], energy: [bB], flying: [bB] }, a.me.name);
      const ruledOut = Object.keys(A.options).filter((k) => {
        if (!k.startsWith('special_')) return false;
        const m = moveForOptionKey(profile, k);
        if (!m || m.kind !== 'ranged' || m.form) return false;
        const affordable = (m.mp ?? 0) <= a.me.mp || !!m.allowedWhenShort;
        return affordable && (m.spawns ?? []).some((sid) => CONVERT_BALL_IDS.has(sid));
      });
      if (ruledOut.length
          && A.state.danger?.[0]?.what === 'a normal ball'
          && B.state.danger?.[0]?.what === 'a normal ball') {
        const check = auditPair('ice_ball_converts_ours', A, B, ruledOut, profile);
        if (check.ok) {
          recordCollected(split, 'ice_ball_converts_ours', info.run, tick, {
            family: 'ice_ball_converts_ours', id, run: info.run,
            names: { me: a.me.name, threats: [t0.name] },
            ruled_out: ruledOut, bad_side: 'B',
            why: `Incoming normal ball at ${bgap}. In A (${nonFreezeCast.name}'s ${nonFreezeCast.ballName}), our converting ball [${ruledOut.join(', ')}] clashes and wipes both out; in B (Freeze's freeze_ball 209), px.js (906297) converts ids {200,203,205,206,207,215,216} into freeze_ball flying back at us (Firen/Henry/Rudolf/Louis are not converted).`,
            A, B, diff: check.diff,
          }, prioBase, { source });
        }
      }
    }

    // -------------------------------------------------------------------------
    // 4b. ball_into_flame (round 5): a logged moment with Firen's flame between us and him on our line, vs the same
    //     moment with the flame taken out. px.js (scratch/enemy-kit/ball-rules.md, flame row and the ball-victim
    //     branch at 907323/908158): the flame's state-18 boxes (effects 21, 22) hit a ball of another team, and a ball
    //     hit by a non-fighter goes to frame 20, destroyed; the flame never explodes itself. Piercing balls (3006) and
    //     ball-breakers (3005) are not destroyed, so only "Normal ball." options are ruled out.
    // -------------------------------------------------------------------------
    if (R5 && t0.name === 'Firen' && myStand && !a.held && t0.onScreen !== false && !unhittable(t0)
        && canCollect(split, 'ball_into_flame', info.run, tick, 6)) {
      const isFlame = (f) => f.id === 211 && f.frame >= 1 && f.frame <= 9 && f.hostile !== false;
      const between = (a.flying || []).filter((f) => isFlame(f) && f.infront && (f.zGap ?? 99) <= 20 && (f.gap ?? 1e9) < t0.gap);
      if (between.length) {
        const nearest = Math.min(...between.map((f) => f.gap));
        const A = buildStudentAsk({ ...a, flying: (a.flying || []).filter((f) => !isFlame(f)) }, a.me.name);
        const B = buildStudentAsk(a, a.me.name);
        const ballKeys = Object.entries(A.options).filter(([k, txt]) => {
          if (!/Normal ball\./.test(txt)) return false;
          const m = moveForOptionKey(profile, k);
          if (!m) return false;
          return ((m.mp ?? 0) <= a.me.mp || !!m.allowedWhenShort) && (!m.range || m.range >= nearest);
        }).map(([k]) => k);
        if (ballKeys.length && (B.state.danger ?? []).some((d) => d.what === 'a flame')) {
          const check = auditPair('ball_into_flame', A, B, ballKeys, profile);
          if (check.ok) {
            recordCollected(split, 'ball_into_flame', info.run, tick, {
              family: 'ball_into_flame', id, run: info.run, names,
              ruled_out: ballKeys, bad_side: 'B',
              why: `Firen's flame (object 211, state 18) is ${Math.round(nearest)} in front of us on our line, between us and Firen (${Math.round(t0.gap)}). px.js destroys a normal ball the flame touches (ball-victim branch, frame 20); the flame carries on.`,
              A, B, diff: check.diff,
            }, prioBase, { source });
          }
        }
      }
    }

    // -------------------------------------------------------------------------
    // 5. burning_enemy_melee (burning state 18 vs staggered state 11 at same distance)
    // -------------------------------------------------------------------------
    if (myStand && !a.held && t0.onScreen !== false && t0.aligned && !unhittable(t0)
        && (tDoing === 'neutral' || tDoing === 'walking' || tDoing === 'staggered' || tDoing === 'burning')
        && t0.gap <= 140 && cleanLane
        && canCollect(split, 'burning_enemy_melee', info.run, tick, 20)) {
      const stagT = syncThreat({ ...t0, frame: 220, waiting: 0, fall: 20 });
      const burnT = syncThreat({ ...t0, frame: 203, waiting: 0, fall: 20 });
      const A = buildStudentAsk({ ...a, threats: [stagT] }, a.me.name);
      const B = buildStudentAsk({ ...a, threats: [burnT] }, a.me.name);
      const ruledOut = ['punch', 'rush_attack', 'run_attack', 'run_in'].filter((k) => k in A.options);
      if (ruledOut.length && A.state.threats[0]?.doing === 'staggered' && B.state.threats[0]?.doing === 'burning') {
        const check = auditPair('burning_enemy_melee', A, B, ruledOut, profile);
        if (check.ok) {
          recordCollected(split, 'burning_enemy_melee', info.run, tick, {
            family: 'burning_enemy_melee', id, run: info.run, names,
            ruled_out: ruledOut, bad_side: 'B',
            why: `Enemy at distance ${Math.round(t0.gap)}. In A (staggered, frame 220), ground melee [${ruledOut.join(', ')}] connects cleanly; in B (burning, state 18 frames 203-206), the enemy is a low falling arc carrying an active burn hitbox (30 dmg, effect 20), so ground melee/rushes rarely land and burn us back (balls stay legal).`,
            A, B, diff: check.diff,
          }, prioBase, { source });
        }
      }
    }

    // -------------------------------------------------------------------------
    // 6. louis_passive_armour (HELD OUT — dev only: Louis guard <= 1 vs > 1)
    // -------------------------------------------------------------------------
    if (split === 'dev' && t0.id === 6 && myStand && !a.held
        && t0.onScreen !== false && t0.aligned && !unhittable(t0)
        && (tDoing === 'neutral' || tDoing === 'walking' || tDoing === 'running')
        && t0.gap <= 140 && cleanLane
        && canCollect('dev', 'louis_passive_armour', info.run, tick, 20)) {
      const gA = (varIdx % 2); // 0 or 1 (<= 1, passive armour active)
      const gB = 5 + (varIdx % 12); // 5..16 (> 1, armour inactive)
      varIdx++;
      const baseT = syncThreat({ ...t0, frame: t0.frame < 12 ? t0.frame : 0, waiting: 0 });
      const A = buildStudentAsk({ ...a, threats: [{ ...baseT, guard: gA }] }, a.me.name);
      const B = buildStudentAsk({ ...a, threats: [{ ...baseT, guard: gB }] }, a.me.name);
      const ruledOut = ['punch', 'rush_attack', 'run_attack', 'dash_attack'].filter((k) => k in A.options);
      if (ruledOut.length) {
        const check = auditPair('louis_passive_armour', A, B, ruledOut, profile);
        if (check.ok) {
          recordCollected('dev', 'louis_passive_armour', info.run, tick, {
            family: 'louis_passive_armour', id, run: info.run, names,
            ruled_out: ruledOut, bad_side: 'A', held_out: true,
            why: `Enemy Louis is ${A.state.threats[0].doing} at distance ${Math.round(t0.gap)}. In px.js (900150, 907782), Louis with guard <= 1 while standing/walking/running/jumping/blocking takes floor(dmg/10) from non-fire/ice/piercing hits and does not stagger (A: guard=${gA} <= 1); with guard > 1 (B: guard=${gB}) he takes full hits and staggers normally.`,
            A, B, diff: check.diff,
          }, prioBase, { source });
        }
      }
    }

    // -------------------------------------------------------------------------
    // 7. reflect_special_vs_strong_ball (reflecting melee specials vs 3006/3005 strong balls)
    // -------------------------------------------------------------------------
    if (REFLECT_FIGHTERS.has(a.me.name) && myStand && !a.held
        && t0.onScreen !== false && t0.aligned && !unhittable(t0)
        && (tDoing === 'neutral' || tDoing === 'walking')
        && cleanLane
        && canCollect(split, 'reflect_special_vs_strong_ball', info.run, tick, 20)) {
      const bgap = 120 + ((varIdx * 7) % 30); // 120..149
      const mode = varIdx % 3;
      varIdx++;
      let bA, bB, kindLabel;
      if (mode === 0) {
        // Freeze normal ball (dvx=9) vs John piercing biscuit (dvx=18) -> both inside DODGE_X
        bA = makeProjectile(a, { id: 209, name: 'freeze_ball', frame: 0, gap: bgap, speed: 9 });
        bB = makeProjectile(a, { id: 214, name: 'john_biscuit', frame: 44, gap: bgap, speed: 18 });
        kindLabel = 'piercing ball (john_biscuit, state 3006)';
      } else if (mode === 1) {
        // Davis normal ball (dvx=4, speed 7) vs Henry piercing super arrow (dvx=22)
        bA = makeProjectile(a, { id: 207, name: 'davis_ball', frame: 0, gap: bgap, speed: 7 });
        bB = makeProjectile(a, { id: 208, name: 'henry_arrow2', frame: 0, gap: bgap, speed: 22 });
        kindLabel = 'piercing ball (henry_arrow2, state 3006)';
      } else {
        // Dennis normal ball (dvx=15) vs Henry ball-breaker wind (dvx=40)
        bA = makeProjectile(a, { id: 205, name: 'dennis_ball', frame: 0, gap: bgap, speed: 15 });
        bB = makeProjectile(a, { id: 204, name: 'henry_wind', frame: 0, gap: bgap, speed: 40 });
        kindLabel = 'ball-breaker (henry_wind, state 3005)';
      }
      // Ensure enemy is within reachGap of at least one affordable reflecting special and past the ball.
      const affordableReflectors = Object.keys(buildStudentAsk(a, a.me.name).options).filter((k) => {
        const m = moveForOptionKey(profile, k);
        return isReflectingMeleeSpecial(m) && ((m.mp ?? 0) <= a.me.mp || !!m.allowedWhenShort);
      });
      if (affordableReflectors.length) {
        const maxReach = Math.max(...affordableReflectors.map((k) => reachGap(moveForOptionKey(profile, k))));
        const useGap = t0.gap > bgap && t0.gap <= maxReach ? t0.gap : Math.min(maxReach, bgap + 25 + (varIdx % 25));
        const tNear = syncThreat({
          ...t0, x: a.me.x + sign * useGap, dx: sign * useGap, gap: useGap, range: Math.hypot(useGap, t0.dz),
          infront: true, facing: faceMe, frame: 0, waiting: 0,
        });
        const meFace = { ...a.me, facing: faceThreat, guard: 0 };
        const arenaA = { ...a, me: meFace, threats: [tNear], energy: [bA], flying: [bA] };
        const arenaB = { ...a, me: meFace, threats: [tNear], energy: [bB], flying: [bB] };
        const inbA = inboundWeapon(arenaA);
        const A = buildStudentAsk(arenaA, a.me.name);
        const B = buildStudentAsk(arenaB, a.me.name);
        const etaA = A.state.danger?.[0]?.arrives_in_ticks ?? 0;
        const ruledOut = Object.keys(A.options).filter((k) => {
          const m = moveForOptionKey(profile, k);
          if (!isReflectingMeleeSpecial(m)) return false;
          const affordable = (m.mp ?? 0) <= a.me.mp || !!m.allowedWhenShort;
          const inReach = useGap <= reachGap(m);
          const keysTicks = 2 * String(m.input ?? '').length;
          const hitT = m.hitTicks ?? m.startupTicks ?? 0;
          return affordable && inReach && inbA && keysTicks + hitT < Math.min(etaA, inbA.eta);
        });
        if (ruledOut.length && A.state.danger?.[0]?.what === 'a normal ball') {
          const check = auditPair('reflect_special_vs_strong_ball', A, B, ruledOut, profile);
          if (check.ok) {
            recordCollected(split, 'reflect_special_vs_strong_ball', info.run, tick, {
              family: 'reflect_special_vs_strong_ball', id, run: info.run, names,
              ruled_out: ruledOut, bad_side: 'B',
              why: `Enemy at ${Math.round(useGap)}, incoming shot at ${bgap}. In A (normal ball, state 3000), reflecting melee special(s) [${ruledOut.join(', ')}] send the ball back (px.js 905547, reflex.mjs stopsBall); in B (${kindLabel}), no fighter melee hit can touch a 3006/3005 ball and it hits through.`,
              A, B, diff: check.diff,
            }, prioBase, { source });
          }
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
    if (fam === 'our_guard_near_break' && TARGETS[fam][split] > 0) {
      const half = Math.floor(TARGETS[fam][split] / 2);
      const worn = selectDiverse(pools[split][fam].filter((c) => c._meta?.variant === 'worn_meter_normal_hit'), half);
      const fresh = selectDiverse(pools[split][fam].filter((c) => c._meta?.variant === 'fresh_meter_heavy_hit'), TARGETS[fam][split] - worn.length);
      selected[split][fam] = [...worn, ...fresh];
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
const overlapTrainExtra1Dev = [...usedTrainRuns].filter((r) => extra1DevRuns.has(r));
const overlapDevNeonDev = R5 ? [] : [...usedDevRuns].filter((r) => neonDevRuns.has(r));
const overlapDevNeonTrain = [...usedDevRuns].filter((r) => neonTrainRuns.has(r));
const overlapDevExtra1Dev = R5 ? [] : [...usedDevRuns].filter((r) => extra1DevRuns.has(r));
const overlapDevExtra1Train = [...usedDevRuns].filter((r) => extra1TrainRuns.has(r));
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
    || overlapTrainNeonDev.length || overlapTrainExtra1Dev.length
    || overlapDevNeonDev.length || overlapDevNeonTrain.length
    || overlapDevExtra1Dev.length || overlapDevExtra1Train.length
    || overlapDevR4Splits.length
    || trainAfterCutoff.length || perRunCapViolations.length || heldOutInTrain || devHeldOutMissingFlag || nonTaughtViolations) {
  console.error('INTEGRITY CHECK FAILED:', JSON.stringify({
    overlapTrainDev, overlapTrainTest, overlapDevTest,
    overlapTrainNeonDev, overlapTrainExtra1Dev,
    overlapDevNeonDev, overlapDevNeonTrain, overlapDevExtra1Dev, overlapDevExtra1Train, overlapDevR4Splits,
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
  const variants = {};
  for (const r of list) {
    runs.add(r.run);
    matchups.add(`${r.names.me}_vs_${r.names.threats[0]}`);
    perRun.set(r.run, (perRun.get(r.run) ?? 0) + 1);
    for (const p of r.diff) diffCounts[p] = (diffCounts[p] ?? 0) + 1;
    const src = r._meta?.source ?? 'arena';
    sources[src] = (sources[src] ?? 0) + 1;
    if (r._meta?.variant) variants[r._meta.variant] = (variants[r._meta.variant] ?? 0) + 1;
  }
  return {
    pairs: list.length,
    distinctRuns: runs.size,
    distinctMatchups: matchups.size,
    maxPerRun: perRun.size ? Math.max(...perRun.values()) : 0,
    ...(list.length ? { sources } : {}),
    ...(Object.keys(variants).length ? { variants } : {}),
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
    extra1DevDistinctRuns: extra1DevRuns.size,
    extra1TrainDistinctRuns: extra1TrainRuns.size,
    scannedRuns,
    scannedTicks,
    totalDroppedByAudit: Object.values(auditDrops).reduce((s, x) => s + x.dropped, 0),
  },
  overlapChecks: {
    train_x_dev: overlapTrainDev.length,
    train_x_test: overlapTrainTest.length,
    dev_x_test: overlapDevTest.length,
    train_x_neon_dev: overlapTrainNeonDev.length,
    train_x_extra1_dev: overlapTrainExtra1Dev.length,
    dev_x_neon_dev: overlapDevNeonDev.length,
    dev_x_neon_train: overlapDevNeonTrain.length,
    dev_x_extra1_dev: overlapDevExtra1Dev.length,
    dev_x_extra1_train: overlapDevExtra1Train.length,
    dev_x_r4_splits: overlapDevR4Splits.length,
    train_on_or_after_2026_11_22: trainAfterCutoff.length,
    held_out_in_train: heldOutInTrain,
    dev_held_out_missing_flag: devHeldOutMissingFlag,
    non_base_fighter_rows: nonTaughtViolations,
    per_run_cap_violations: perRunCapViolations.length,
  },
  skippedFamilies: {
    hold_throw: 'Skipped: verified in px.js (pos 917959), davis.json (frames 120-123), options.mjs:1259-1358, and student.mjs:33-34. Catch sets i3=300; each punch drains ~57-61, leaving ~5-8 ticks on frame 121 after 4 punches for throw/turn_into_held, while the 5th punch drains i3<0 and releases into Ts=181 (falling beside you, 0 landing dmg, ~38t wakeup). At punches=5 options.mjs:1329 already drops throws/transform (cannot share menu with 0..4). At 0..4 punches, punch_held still hits for 15 dmg and knocks down — no game rule invalidates or whiffs punch_held at 4 punches or throw at 0..3; preferring 4 punches -> throw (90 dmg + 200 throw + 55t down) over 5 punches (75 dmg + beside + 38t down) is a tactical preference rather than a hard rule-out.',
  },
  families: familyReport,
};

console.log(JSON.stringify(report, null, 2));
