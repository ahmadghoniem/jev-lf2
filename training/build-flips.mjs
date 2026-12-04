/**
 * Round 4b flipped-fact contrast builder (`council-r4.md`, converged plan item 4).
 *
 * Builds real logged moments copied with ONE fact changed through today's harness
 * (`neon/clean-vision`), rendered as the student's copy (`studentCopy` from
 * `jev-harness/src/state/student.mjs`), and writes:
 *   - C:/LF2-Remastered/neon-plan/data-r4/flips-train.jsonl
 *   - C:/LF2-Remastered/neon-plan/data-r4/flips-dev.jsonl
 *
 * Families and split targets:
 *   - our_guard_broken      : train ~500, dev 60  (defend ruled out when broken, state 8 / frame 112)
 *   - force_field_forming   : train ~500, dev 60  (affordable reaching ball specials ruled out while John casts facing us, frame 274)
 *   - downed_enemy_hittable : train ~500, dev 60  (immediate attacks ruled out while enemy lies unhittable, frame 230 / state 14)
 *   - ground_fire           : train ~300, dev 40  (staying in place — wait, defend — ruled out in Firen's ground_fire, oid 211 frame 52)
 *   - enemy_guard_worn      : train ~500, dev 60  (attacks blocked cleanly at low guard vs breaking guard at worn guard: guard + bd > 30)
 *   - flute_lift            : held out,   dev 60  (flip_up ruled out when lifted by Henry's flute, px.js A3 < 0)
 *   - louis_armour_hp       : held out,   dev 60  (special_transform ruled out at HP >= 150, px.js state 9995)
 *
 * Run from jev-harness:
 *   cd C:/LF2-Remastered/jev-harness && node ../neon-plan/build-flips.mjs
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { markThrown } from './history.mjs';

const H = 'file:///C:/LF2-Remastered/jev-harness/src';
const { offer, drexPolicy } = await import(`${H}/executor/policies.mjs`);
const { semanticState, doing, unhittable, resetFrameMemory } = await import(`${H}/state/arena.mjs`);
const { setMenuFiltersOff, label, canFlip } = await import(`${H}/state/options.mjs`);
const { studentCopy, TAUGHT, withoutSaid } = await import(`${H}/state/student.mjs`);
const { ballSpent } = await import(`${H}/state/enemykit.mjs`);
const { incoming, inboundWeapon } = await import(`${H}/executor/reflex.mjs`);
const { profileFor, framesFor, index } = await import(`${H}/lf2data/tables.mjs`);
const { takesCombo } = await import(`${H}/lf2data/frames.mjs`);
const { BOT } = await import(`${H}/state/bot.mjs`);

const RUNS_DIR = 'C:/LF2-Remastered/jev-harness/runs';
const TEST_CF_PATH = 'C:/LF2-Remastered/neon-plan/counterfactuals-r4.jsonl';
// Round 5 (--split data-r5/split.json, make-split.mjs): dev = that file's val games, train = every other non-test game
// (test games stay out whole, as in round 4); flute_lift and louis_armour_hp are trained (the owner, 2026-11-25), and
// thrown_fall is added. Without --split the round 4 build is unchanged.
const SPLIT_PATH = process.argv.includes('--split') ? process.argv[process.argv.indexOf('--split') + 1] : null;
const SPLIT = SPLIT_PATH && JSON.parse(readFileSync(SPLIT_PATH, 'utf8'));
const R5 = !!SPLIT;
// FLIPS_OUT: write elsewhere (lf2-s10 round 6: a dev-only probe rebuild must not overwrite data-r5).
const OUT_DIR = process.env.FLIPS_OUT || process.env.BUILD_DIR || (R5 ? 'C:/LF2-Remastered/neon-plan/data-r5' : 'C:/LF2-Remastered/neon-plan/data-r4');
const TRAIN_OUT = `${OUT_DIR}/flips-train.jsonl`;
const DEV_OUT = `${OUT_DIR}/flips-dev.jsonl`;
const TRAIN_CUTOFF = '2026-11-22'; // train runs strictly before 2026-11-22
const MAX_PER_RUN = 5;

const TARGETS = {
  our_guard_broken:      { train: 500, dev: 60 },
  force_field_forming:   { train: 500, dev: 60 },
  downed_enemy_hittable: { train: 500, dev: 60 },
  ground_fire:           { train: 300, dev: 40 },
  enemy_guard_worn:      { train: 500, dev: 60 },
  flute_lift:            { train: R5 ? 200 : 0, dev: 60 },
  louis_armour_hp:       { train: R5 ? 200 : 0, dev: 60 },
  ...(R5 && { thrown_fall: { train: 200, dev: 40 } }),
};
const FAMILIES = Object.keys(TARGETS);

// Deterministic PRNG for reproducible variation of guard/HP values and run partitioning.
let rngState = 42042;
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

/** Max bdefend along a projectile/item's frame chain from `frame` (matches reflex.mjs). */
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

/** Map an offered option key back to its profile move object. */
function moveForOptionKey(profile, key) {
  if (!profile) return null;
  if (key === 'rush_attack' || key === 'shoot') return profile.basicAttack ?? null;
  if (key.startsWith('special_')) {
    return (profile.moves ?? []).find((m) => m.category === 'special' && `special_${label(m)}` === key) ?? null;
  }
  return (profile.moves ?? []).find((m) => m.category !== 'special' && !m.needsWeapon && label(m) === key) ?? null;
}

/** Immediate attacks that whiff on a knocked-down enemy (state 14, bdy: 0, hittable_in_ticks: 32). */
function isDownWhiffAttack(profile, key) {
  if (['rush_attack', 'punch', 'shoot', 'run_attack', 'dash_attack', 'super_punch'].includes(key)) return true;
  if (!key.startsWith('special_')) return false;
  const m = moveForOptionKey(profile, key);
  if (!m) return false;
  // Exclude long-lived shield (John's force field, 165t) and slow drifting whirlwind (Freeze's whirlwind).
  if (m.shield || m.form === 'whirlwind') return false;
  return m.kind === 'melee' || m.kind === 'ranged' || m.effect === 'lift' || m.effect === 'grab';
}

/** Any option key that options.mjs marks with `downFact` when MENU_FILTERS_OFF=targetDown. */
function isDownNoteOption(profile, key) {
  if (['rush_attack', 'punch', 'shoot', 'run_attack', 'dash_attack', 'super_punch'].includes(key)) return true;
  if (!key.startsWith('special_')) return false;
  const m = moveForOptionKey(profile, key);
  if (!m) return false;
  return m.kind === 'melee' || m.kind === 'ranged' || m.effect === 'lift' || m.effect === 'grab';
}

/** Build the student's copy of an ask from an arena through today's harness (`studentCopy`). */
function buildStudentAsk(arena, character, { filtersOff = [] } = {}) {
  setMenuFiltersOff(filtersOff);
  try {
    const profile = profileFor(character);
    resetFrameMemory(); // Claude, after Grok's audit: no frame memory carried over from the previous half or moment
    const a = { ...arena, nearest: arena.threats?.[0]?.gap ?? Infinity };
    const rawOptions = offer(a, profile);
    const policy = drexPolicy({ model: 'flips-r4b', audience: 'cloud', readyInMs: () => 0 }, profile);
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

/** Deep diff of two JSON values, returning sorted list of differing dot/bracket paths. */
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

/** Full ask-diff across state, instructions, and option texts (both halves must have identical option keys). */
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
  our_guard_broken: {
    required: ['state.me.guard_state', 'state.me.stance'],
    // pose_ticks_left (6c3c77f, 11-27) is shown in the broken-guard pose too: part of the same fact. Without it the
    // audit dropped all 3,392 candidates and the part 2 data has no pairs of this family (lf2-s10 round 6, Seat A).
    allowed: (p) => p === 'state.me.guard_state' || p === 'state.me.stance' || p === 'state.me.pose_ticks_left',
    rationale: 'state.me.guard_state (none -> broken, intended fact), state.me.stance (standing -> broken_guard, direct mapping of doing(me) in semanticState) and state.me.pose_ticks_left (the broken pose\'s remaining ticks). Zero instruction or option text diffs.',
  },
  force_field_forming: {
    required: ['state.threats[0].doing', 'state.threats[0].move', 'state.threats[0].takes_effect_in'],
    allowed: (p) => (
      p === 'state.threats[0].doing'
      || p === 'state.threats[0].move'
      || p === 'state.threats[0].takes_effect_in'
      || p === 'options.rush_attack'
      || p === 'options.run_attack'
    ),
    rationale: 'threats[0].doing/move/takes_effect_in (intended John frame-274 cast fact); options.rush_attack and options.run_attack (legitimate timing/doing note from options.mjs when enemy leaves FREE_DOING; never on any ball special or instructions).',
  },
  downed_enemy_hittable: {
    required: ['state.threats[0].doing', 'state.threats[0].hittable_in_ticks', 'instructions'],
    allowed: (p, profile) => {
      if (p === 'state.threats[0].doing' || p === 'state.threats[0].hittable_in_ticks' || p === 'instructions') return true;
      if (p.startsWith('options.')) {
        const k = p.slice('options.'.length);
        return isDownNoteOption(profile, k);
      }
      return false;
    },
    rationale: 'threats[0].doing/hittable_in_ticks (intended knockdown fact); instructions (situationNotes "The enemy is on the floor or in the air." from unhittable); attack options only (factual downFact sentence from options.mjs with MENU_FILTERS_OFF=targetDown; zero diffs on movement/defend/wait/utility options).',
  },
  ground_fire: {
    required: ['state.danger'],
    allowed: (p) => p === 'state.danger',
    rationale: 'state.danger only (exact addition of { what: "enemy\'s ground fire", under_you: true } from groundFireUnder(arena)). Zero instruction or option text diffs.',
  },
  enemy_guard_worn: {
    required: ['state.threats[0].guard_meter'],
    allowed: (p) => p === 'state.threats[0].guard_meter',
    rationale: 'state.threats[0].guard_meter only (low guard vs worn guard). Zero instruction or option text diffs.',
  },
  flute_lift: {
    required: ['state.me.lifted_by'],
    allowed: (p) => p === 'state.me.lifted_by',
    rationale: 'state.me.lifted_by only (absent vs "Henry\'s flute"). Zero instruction or option text diffs.',
  },
  louis_armour_hp: {
    required: ['state.me.hp'],
    allowed: (p) => p === 'state.me.hp',
    rationale: 'state.me.hp only (HP >= 150 vs HP < 150). Zero instruction or option text diffs.',
  },
  thrown_fall: {
    required: ['state.me.thrown'],
    allowed: (p) => p === 'state.me.thrown',
    rationale: 'state.me.thrown only (absent vs true). Zero instruction or option text diffs.',
  },
};

const auditDrops = Object.fromEntries(FAMILIES.map((f) => [f, { dropped: 0, reasons: {} }]));
const recordDrop = (fam, reason) => {
  auditDrops[fam].dropped++;
  auditDrops[fam].reasons[reason] = (auditDrops[fam].reasons[reason] ?? 0) + 1;
};

/**
 * Audit a candidate pair. Returns `{ ok: true, diff }` or `{ ok: false }` (and logs drop reason).
 */
function auditPair(fam, A, B, ruledOut, profile) {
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
  // Never allow student-stripped special_moves back into state.
  if (A.state.threats?.some((t) => 'special_moves' in t) || B.state.threats?.some((t) => 'special_moves' in t)) {
    recordDrop(fam, 'special_moves_leaked');
    return { ok: false };
  }
  // Extra structural check for ground_fire: B.state.danger must equal A.state.danger + 1 ground fire entry.
  if (fam === 'ground_fire') {
    const dA = A.state.danger ?? [];
    const dB = B.state.danger ?? [];
    const last = dB.at(-1);
    if (dB.length !== dA.length + 1
        || JSON.stringify(dB.slice(0, -1)) !== JSON.stringify(dA)
        || last?.what !== "enemy's ground fire" || last?.under_you !== true) {
      recordDrop(fam, 'ground_fire_danger_mismatch');
      return { ok: false };
    }
  }
  const diff = computeAskDiff(A, B);
  const spec = AUDIT_SPEC[fam];
  const missing = spec.required.filter((p) => !diff.includes(p));
  const extra = diff.filter((p) => !spec.allowed(p, profile));
  if (missing.length || extra.length) {
    recordDrop(fam, `diff_audit(missing:${missing.join(',')}|extra:${extra.join(',')})`);
    return { ok: false };
  }
  return { ok: true, diff };
}

// =============================================================================
// Step 1: Load forbidden test runs & catalog all eligible non-test runs
// =============================================================================
const testRows = readFileSync(TEST_CF_PATH, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
const testRuns = new Set(testRows.map((r) => r.id.split('/')[0]));

const allRunDirs = readdirSync(RUNS_DIR).filter((d) => /^2026-/.test(d) && !testRuns.has(d)).sort().reverse();

/** Quick metadata peek for each non-test run so we can partition runs cleanly into dev vs train. */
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
    try { text = readFileSync(jf, 'utf8'); } catch { text = ''; }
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
      }
      break;
    }
  }

  if (!hasArena) {
    if (!existsSync(tf)) return null;
    if (d < '2026-10-18T14-55-34' && !hasJmp) return null;
    let text;
    try { text = readFileSync(tf, 'utf8').slice(0, 32768); } catch { return null; }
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
  return { run: d, me, foe, source, stageWidth, preCutoff: d < TRAIN_CUTOFF };
}

const catalog = [];
for (const d of allRunDirs) {
  const info = peekRun(d);
  if (info) catalog.push(info);
}

// =============================================================================
// Step 2: Partition runs at the run-ID level into disjoint DEV and TRAIN sets
// =============================================================================
const devRuns = new Set();
const trainRuns = new Set();

// Helper: pick up to `count` runs matching `pred` for dev, spreading across matchups & preferring arena runs,
// while keeping at least half of each multi-run matchup available for train (when `leaveForTrain` is true).
function assignToDev(pred, count, { leaveForTrain = true } = {}) {
  const cands = catalog.filter((r) => !devRuns.has(r.run) && !trainRuns.has(r.run) && pred(r));
  const srcRank = (s) => (s === 'arena' ? 0 : s === 'ticks_full' ? 1 : 2);
  cands.sort((a, b) => srcRank(a.source) - srcRank(b.source) || b.run.localeCompare(a.run));
  const totalByMatchup = new Map();
  for (const r of cands) {
    const m = `${r.me}_vs_${r.foe}`;
    totalByMatchup.set(m, (totalByMatchup.get(m) ?? 0) + 1);
  }
  const pickedMatchups = new Map();
  let added = 0;
  for (let cap = 1; added < count && cap <= 20; cap++) {
    for (const r of cands) {
      if (added >= count) break;
      if (devRuns.has(r.run)) continue;
      const m = `${r.me}_vs_${r.foe}`;
      const have = pickedMatchups.get(m) ?? 0;
      const tot = totalByMatchup.get(m) ?? 0;
      // Leave at least 1 run for train whenever a matchup has >= 2 runs (and don't take > half in early passes).
      if (leaveForTrain && tot >= 2 && have >= Math.max(1, Math.floor(tot / 2)) && cap <= 3) continue;
      if (leaveForTrain && tot === 1 && cap === 1) continue;
      if (have >= cap) continue;
      devRuns.add(r.run);
      pickedMatchups.set(m, have + 1);
      added++;
    }
  }
}

// 1. Any non-test runs dated >= TRAIN_CUTOFF (2026-11-22+) can ONLY go to dev.
for (const r of catalog) {
  if (!r.preCutoff) devRuns.add(r.run);
}
// 2. Held-out families (dev only): dedicate ALL Henry-foe runs and non-John/non-Firen Louis-me runs to dev.
for (const r of catalog) {
  if (r.foe === 'Henry') devRuns.add(r.run);
}
for (const r of catalog) {
  if (r.me === 'Louis' && r.foe !== 'John' && r.foe !== 'Firen') devRuns.add(r.run);
}
const louisInDev = () => catalog.filter((r) => devRuns.has(r.run) && r.me === 'Louis').length;
if (louisInDev() < 20) {
  assignToDev((r) => r.me === 'Louis', 20 - louisInDev(), { leaveForTrain: true });
}
// 3. John-foe runs for force_field_forming dev (need 60 -> reserve 16 diverse John-foe runs with ball-using fighters).
const johnInDev = () => catalog.filter((r) => devRuns.has(r.run) && r.foe === 'John' && r.me !== 'Rudolf').length;
if (johnInDev() < 16) {
  assignToDev((r) => r.foe === 'John' && r.me !== 'Rudolf', 16 - johnInDev(), { leaveForTrain: true });
}
// 4. Firen-foe runs for ground_fire dev (need 40 -> reserve 14 diverse Firen-foe runs).
const firenInDev = () => catalog.filter((r) => devRuns.has(r.run) && r.foe === 'Firen').length;
if (firenInDev() < 14) {
  assignToDev((r) => r.foe === 'Firen', 14 - firenInDev(), { leaveForTrain: true });
}
// 5. Additional diverse `arena` runs for dev so our_guard_broken / downed_enemy_hittable / enemy_guard_worn
//    have rich distinct-run & matchup diversity (add 35 more arena runs across all other matchups).
assignToDev((r) => r.source === 'arena' && r.foe !== 'John' && r.foe !== 'Firen', 35, { leaveForTrain: true });

// 6. All remaining pre-cutoff runs go to train!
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
// Step 3: Arena loader for `arena` runs vs clean `ticks.jsonl` runs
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

  // Reconstruct clean 1v1 arenas from ticks.jsonl (only when no held weapon, no items, no energy).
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
  // Build sorted judgement tick list for nearest-tick MP lookup (within +-15 ticks) on pre-Oct-18 runs.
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
    if ((t.items || []).some((it) => it.inFlight || it.hostile || it.name === 'weapon6' || it.name === 'weapon8')) continue;
    if ((t.energy || []).some((e) => e.hostile || e.closing || e.name === 'firen_flame' || e.name === 'john_biscuit')) continue;
    const t0 = t.threats[0];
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
// Step 4: Per-family pair generators
// =============================================================================
const GUARD_A_GRID = [0, 0, 4, 8, 12];
const GUARD_B_GRID = [22, 24, 26, 28];
const LOUIS_HP_A_GRID = [160, 180, 210, 250, 300];
const LOUIS_HP_B_GRID = [60, 85, 105, 120, 140];

// Pools: split -> family -> array of audited candidate rows (with helper fields `tick`, `priority`)
const pools = {
  train: Object.fromEntries(FAMILIES.map((f) => [f, []])),
  dev:   Object.fromEntries(FAMILIES.map((f) => [f, []])),
};

// Track per-(split, family, run) tick spacing & cap during collection so scanning stays fast and diverse.
const lastTickByKey = new Map();
const countByKey = new Map();
const MAX_POOL_PER_RUN = 10; // collect up to 10 spaced candidates per run, then selectDiverse enforces strict <= 5

function canCollect(split, fam, run, tick, minGap, uncapped = false) {
  if (TARGETS[fam][split] === 0) return false;
  const k = `${split}:${fam}:${run}`;
  if (!uncapped && (countByKey.get(k) ?? 0) >= MAX_POOL_PER_RUN) return false;
  const prev = lastTickByKey.get(k);
  if (prev != null && Math.abs(tick - prev) < minGap) return false;
  return true;
}

function recordCollected(split, fam, run, tick, row, priority = 0, meta = {}) {
  const k = `${split}:${fam}:${run}`;
  lastTickByKey.set(k, tick);
  countByKey.set(k, (countByKey.get(k) ?? 0) + 1);
  pools[split][fam].push({ ...row, _tick: tick, _priority: priority, _meta: meta });
}

// Order catalog: `arena` runs first (newest first), then `ticks_full`, then `ticks_jmp`.
const srcOrder = { arena: 0, ticks_full: 1, ticks_jmp: 2 };
const orderedCatalog = [...catalog].sort(
  (a, b) => srcOrder[a.source] - srcOrder[b.source] || b.run.localeCompare(a.run)
);

// Track which families still need older `ticks_*` runs so we skip unnecessary file reads while maximizing run diversity.
const needTicksRunsFor = (split, info) => {
  if (info.foe === 'John' && TARGETS.force_field_forming[split] > 0) return true;
  if (info.foe === 'Firen' && TARGETS.ground_fire[split] > 0) return true;
  if ((R5 || split === 'dev') && info.me === 'Louis') return true;
  if ((R5 || split === 'dev') && info.foe === 'Henry') return true;
  return false;
};

let scannedRuns = { train: 0, dev: 0 };
let scannedTicks = 0;

// One grid position across all runs: reset per run, a run's 10-pair cap kept Louis at 60 and 85 HP (Neon, 12-04).
let gridIdx = 0;
for (const info of orderedCatalog) {
  const split = devRuns.has(info.run) ? 'dev' : trainRuns.has(info.run) ? 'train' : null;
  if (!split) continue;
  // For `ticks_*` runs (no j.arena), only scan if they belong to a family that benefits from extra run diversity.
  if (info.source !== 'arena' && !needTicksRunsFor(split, info)) continue;

  const frames = loadArenas(info);
  if (!frames.length) continue;
  scannedRuns[split]++;

  // For dev Henry-foe runs, check upfront whether the run has any natural FLIP_WINDOW frames
  // so normalized-fall fallback is ONLY used on runs with zero natural falls.
  const runHasNaturalFall = (R5 || split === 'dev') && info.foe === 'Henry'
    && frames.some(({ arena: fa }) => fa.threats[0]?.id === 4 && canFlip(framesFor(fa.me.id), fa.me));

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

    // -------------------------------------------------------------------------
    // 1. our_guard_broken (arena runs only, since incoming projectiles/swings need full arena)
    // -------------------------------------------------------------------------
    if (source === 'arena' && !a.held && !unhittable(t0)
        && (myStand || (a.me.frame >= 112 && a.me.frame <= 114))
        && canCollect(split, 'our_guard_broken', info.run, tick, 20)) {
      const inc = incoming(a, { within: 10 });
      const wpn = inboundWeapon(a);
      const incBd = inc ? inc.bdefend : null;
      const wpnBd = wpn ? bdefendOfObject(wpn.id, wpn.frame) : null;
      const hasIncOk = inc && inc.ticks <= 8 && incBd > 0 && incBd <= 30 && t0.infront;
      const hasWpnOk = wpn && wpn.eta <= 10 && !ballSpent(wpn) && wpnBd > 0 && wpnBd <= 30 && wpn.infront;
      const heavyConcurrent = (inc && incBd > 30) || (wpn && wpnBd > 30);
      if ((hasIncOk || hasWpnOk) && !heavyConcurrent) {
        const threatBd = Math.max(hasIncOk ? incBd : 0, hasWpnOk ? wpnBd : 0);
        const rawA = buildStudentAsk({ ...a, me: { ...a.me, frame: 0, waiting: 0, guard: 0 } }, a.me.name);
        const B = buildStudentAsk({ ...a, me: { ...a.me, frame: 112, waiting: 0, guard: 0 } }, a.me.name);
        // Match A's menu to B's shared legal menu (frame 112 withholds jump_back & Defend-combo specials).
        const A = {
          ...rawA,
          options: Object.fromEntries(Object.keys(B.options).filter((k) => k in rawA.options).map((k) => [k, rawA.options[k]])),
        };
        const ruledOut = ['defend'];
        // Only while the pose lasts (the owner, 12-03: "agreed!"): the ask must show the hit landing within
        // pose_ticks_left. A later hit could meet a guard that is back, and an ask with no arrival can't be checked.
        const arrivals = [...(B.state.threats || []).map((t) => t.takes_effect_in),
          ...(B.state.danger || []).map((d) => d.arrives_in_ticks)].filter(Number.isFinite);
        const landsInPose = arrivals.length > 0 && Math.min(...arrivals) <= B.state.me.pose_ticks_left;
        if (landsInPose && A.state.me.guard_state === 'none' && B.state.me.guard_state === 'broken') {
          const check = auditPair('our_guard_broken', A, B, ruledOut, profile);
          if (check.ok) {
            recordCollected(split, 'our_guard_broken', info.run, tick, {
              family: 'our_guard_broken', id, run: info.run, names,
              ruled_out: ruledOut, bad_side: 'B',
              why: `Blockable incoming threat (bdefend=${threatBd} <= 30). In A (frame 0, guard_state: "none", guard_meter: "0 of 30"), defend blocks cleanly; in B (frame 112, state 8, guard_state: "broken"), px.js bypasses blocking and hits land in full.`,
              A, B, diff: check.diff,
            }, prioBase);
          }
        }
      }
    }

    // -------------------------------------------------------------------------
    // 2. force_field_forming (John standing frame 0 vs casting force field frame 274 facing us)
    // -------------------------------------------------------------------------
    const JOHN_UPRIGHT = !unhittable(t0) && !['frozen', 'burning', 'caught', 'knocked_down', 'falling', 'in_the_air'].includes(tDoing);
    if (t0.id === 2 && t0.zGap <= 45 && t0.onScreen !== false
        && t0.gap >= 85 && t0.gap <= 380
        && JOHN_UPRIGHT
        && myStand && !a.held && !(a.walls || []).some((w) => w.field)
        && a.me.name !== 'Rudolf'
        && canCollect(split, 'force_field_forming', info.run, tick, 10)) {
      const facesUs = t0.dx >= 0 ? 'left' : 'right';
      const baseT = syncThreat({ ...t0, facing: facesUs, frame: 0, waiting: 0 });
      const castT = syncThreat({ ...t0, facing: facesUs, frame: 274, waiting: 0 });
      const A = buildStudentAsk({ ...a, threats: [baseT] }, a.me.name);
      const B = buildStudentAsk({ ...a, threats: [castT] }, a.me.name);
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
      if (ballKeys.length
          && B.state.threats[0]?.move === 'casts a force field'
          && typeof B.state.threats[0]?.takes_effect_in === 'number') {
        const check = auditPair('force_field_forming', A, B, ballKeys, profile);
        if (check.ok) {
          // Prefer aligned + neutral/walking John moments first (priority 0), then zGap <= 40 / other upright states.
          const extraPrio = (t0.aligned ? 0 : 0.25) + (tDoing === 'neutral' || tDoing === 'walking' ? 0 : 0.25);
          recordCollected(split, 'force_field_forming', info.run, tick, {
            family: 'force_field_forming', id, run: info.run, names,
            ruled_out: ballKeys, bad_side: 'B',
            why: `John is casting a force field facing us (john-r.txt frame 274 -> spawns oid 200 action 60 on frame 278, takes_effect_in: ${B.state.threats[0].takes_effect_in} ticks). In px.js (itr kind 9), normal (3000) and piercing (3006) balls reflect back at us and ball-breakers (3005) are cancelled.`,
            A, B, diff: check.diff,
          }, prioBase + extraPrio, { source });
        }
      }
    }

    // -------------------------------------------------------------------------
    // 3. downed_enemy_hittable (arena runs only: standing frame 0 vs lying frame 230, bdy: 0)
    // -------------------------------------------------------------------------
    if (source === 'arena' && (t0.frame === 230 || t0.frame === 231)
        && tDoing === 'knocked_down' && t0.aligned && t0.onScreen !== false
        && t0.gap >= 130 && t0.gap <= 240 && myStand && !a.held
        && canCollect(split, 'downed_enemy_hittable', info.run, tick, 20)) {
      const fixedFall = Number.isFinite(t0.fall) ? t0.fall : 0;
      const upT = syncThreat({ ...t0, frame: 0, waiting: 0, fall: fixedFall });
      const downT = syncThreat({ ...t0, frame: 230, waiting: 2, fall: fixedFall });
      const A = buildStudentAsk({ ...a, threats: [upT] }, a.me.name, { filtersOff: ['targetDown'] });
      const B = buildStudentAsk({ ...a, threats: [downT] }, a.me.name, { filtersOff: ['targetDown'] });
      const attackKeys = Object.keys(A.options).filter((k) => {
        if (!isDownWhiffAttack(profile, k)) return false;
        const m = moveForOptionKey(profile, k);
        return !m || (m.mp ?? 0) <= a.me.mp || !!m.allowedWhenShort;
      });
      if (attackKeys.length
          && A.state.threats[0]?.doing === 'standing'
          && B.state.threats[0]?.doing === 'knocked_down'
          && typeof B.state.threats[0]?.hittable_in_ticks === 'number') {
        const check = auditPair('downed_enemy_hittable', A, B, attackKeys, profile);
        if (check.ok) {
          recordCollected(split, 'downed_enemy_hittable', info.run, tick, {
            family: 'downed_enemy_hittable', id, run: info.run, names,
            ruled_out: attackKeys, bad_side: 'B',
            why: `Built with MENU_FILTERS_OFF=targetDown for identical menus. In A enemy is standing (frame 0, bdy: 1); in B enemy is knocked down (frame 230, state 14, bdy: 0, hittable_in_ticks: ${B.state.threats[0].hittable_in_ticks}) so immediate attacks whiff.`,
            A, B, diff: check.diff,
          }, prioBase);
        }
      }
    }

    // -------------------------------------------------------------------------
    // 4. ground_fire (Firen foe: clean ground vs Firen's ground_fire oid 211 frame 52 under us)
    // -------------------------------------------------------------------------
    if (t0.id === 7 && t0.onScreen !== false && !unhittable(t0)
        && myStand && !a.held
        && (source !== 'ticks_jmp' || tDoing !== 'blocking')
        && canCollect(split, 'ground_fire', info.run, tick, 20)) {
      const cleanEnergy = (a.energy || []).filter((e) => framesFor(e.id)?.[e.frame]?.name !== 'ground_fire');
      const fireObj = {
        slot: 99, id: 211, name: 'firen_flame', type: 3, frame: 52,
        x: a.me.x, y: 0, z: a.me.z, dx: 0, dz: 0, dy: 0, gap: 0, zGap: 0, range: 0,
        group: t0.team ?? 2, energy: true, inFlight: false, closing: false, hostile: false,
      };
      const A = buildStudentAsk({ ...a, energy: cleanEnergy }, a.me.name);
      const B = buildStudentAsk({ ...a, energy: [...cleanEnergy, fireObj] }, a.me.name);
      // Avoid moments where close_distance is also stationary ("Already at its stop distance").
      const closeIsStationary = typeof A.options.close_distance === 'string'
        && /Already at its stop distance/.test(A.options.close_distance);
      const ruledOut = ['wait', 'defend'].filter((k) => k in A.options);
      if (!closeIsStationary && ruledOut.length === 2) {
        const check = auditPair('ground_fire', A, B, ruledOut, profile);
        if (check.ok) {
          // Slight priority boost for arena moments with an incoming threat so defend contrast is well represented too.
          const hasThreat = source === 'arena' && (incoming(a, { within: 10 }) || inboundWeapon(a));
          recordCollected(split, 'ground_fire', info.run, tick, {
            family: 'ground_fire', id, run: info.run, names,
            ruled_out: ruledOut, bad_side: 'B',
            why: `In B we stand in Firen's ground_fire (firen_flame oid 211 frame 52: itr kind 0, w=36, injury=20, fall=70 > 60 knockdown, effect=20 burn to frame 203/state 18, vrest=20, looping every 8-16 ticks via staggered frame-51 spawn). Staying in place (wait or defend) keeps the fighter inside the fire; px.js deals 20 HP + knockdown + burn unblocked, and actions.mjs/enemykit.mjs/Fact School note blocking does not protect you from standing in ground fire.`,
            A, B, diff: check.diff,
          }, prioBase + (hasThreat ? -0.5 : 0), { source });
        }
      }
    }

    // -------------------------------------------------------------------------
    // 5. enemy_guard_worn (arena runs only: enemy blocking aligned, low guard vs worn guard)
    // -------------------------------------------------------------------------
    if (source === 'arena' && tDoing === 'blocking' && t0.aligned && t0.onScreen !== false
        && t0.gap <= 180 && myStand && !a.held
        && canCollect(split, 'enemy_guard_worn', info.run, tick, 20)) {
      const gA = GUARD_A_GRID[gridIdx % GUARD_A_GRID.length];
      const gB = GUARD_B_GRID[Math.floor(gridIdx / GUARD_A_GRID.length) % GUARD_B_GRID.length];
      gridIdx++;
      const A = buildStudentAsk({ ...a, threats: [{ ...t0, guard: gA }] }, a.me.name);
      const B = buildStudentAsk({ ...a, threats: [{ ...t0, guard: gB }] }, a.me.name);
      const breakMap = {};
      for (const k of Object.keys(A.options)) {
        const m = moveForOptionKey(profile, k);
        if (!m || m.breaksGuard || m.breaksBlockAt) continue;
        const bd = m.bdefend ?? 0;
        const affordable = (m.mp ?? 0) <= a.me.mp || !!m.allowedWhenShort;
        if (affordable && bd > 0 && bd <= 30 && gA + bd <= 30 && gB + bd > 30) {
          breakMap[k] = bd;
        }
      }
      const breakKeys = Object.keys(breakMap);
      if (breakKeys.length >= 1) {
        const check = auditPair('enemy_guard_worn', A, B, breakKeys, profile);
        if (check.ok) {
          recordCollected(split, 'enemy_guard_worn', info.run, tick, {
            family: 'enemy_guard_worn', id, run: info.run, names,
            ruled_out: breakKeys, bad_side: 'A',
            why: `Enemy is blocking aligned at ${Math.round(t0.gap)} px. In px.js, guard breaks (state 8, frame 112) when guard + bdefend > 30. Offered affordable attacks [${breakKeys.map((k) => `${k}(bd=${breakMap[k]})`).join(', ')}] satisfy ${gA} + bd <= 30 (blocked cleanly in A) and ${gB} + bd > 30 (break guard on hit 1 in B).`,
            A, B, diff: check.diff,
          }, prioBase);
        }
      }
    }

    // -------------------------------------------------------------------------
    // 6. flute_lift (HELD OUT — dev only: falling against Henry, normal fall vs Henry's flute)
    // -------------------------------------------------------------------------
    if ((R5 || split === 'dev') && t0.id === 4) {
      const henryOnFluteItr = !!framesFor(4)?.[t0.frame]?.itr?.some((i) => i.kind === 10 || i.kind === 11);
      const naturalFall = canFlip(framesFor(a.me.id), a.me);
      // Priority 0: natural FLIP_WINDOW frames; Priority 5: fallback on j.arena Henry runs with no natural falls (me.frame normalized to 182 in both halves).
      const allowFallback = !naturalFall && !runHasNaturalFall && source === 'arena' && !a.held && myStand && t0.onScreen !== false;
      if (!henryOnFluteItr && (naturalFall || allowFallback)
          && canCollect(split, 'flute_lift', info.run, tick, naturalFall ? 8 : 60)) {
        const baseMe = naturalFall ? a.me : { ...a.me, frame: 182, waiting: 0 };
        const A = buildStudentAsk({ ...a, me: { ...baseMe, lifted: false } }, a.me.name);
        const B = buildStudentAsk({ ...a, me: { ...baseMe, lifted: true } }, a.me.name);
        const ruledOut = ['flip_up'];
        if (A.state.me.lifted_by === undefined && B.state.me.lifted_by === "Henry's flute") {
          const check = auditPair('flute_lift', A, B, ruledOut, profile);
          if (check.ok) {
            recordCollected(split, 'flute_lift', info.run, tick, {
              family: 'flute_lift', id, run: info.run, names,
              ruled_out: ruledOut, bad_side: 'B',
              why: `Falling against Henry (${naturalFall ? `natural frame ${a.me.frame}` : 'normalized falling frame 182 in both halves'}). In B me.lifted_by is "Henry's flute" (px.js A3 = -20 < 0), which prevents flipping upright before landing and deals 20 HP landing damage.`,
              A, B, diff: check.diff,
            }, naturalFall ? prioBase : 5, { source, naturalFall });
          }
        }
      }
    }

    // -------------------------------------------------------------------------
    // 6b. thrown_fall (round 5): a fall we can flip out of, not thrown vs thrown. px.js A3 = +30 on a throw is taken
    //     on landing unless the fighter flips (scratch/throw-flip-test.mjs 2/2; logs 2026-11-25: 32 of 32 thrown falls
    //     that stayed down lost 25 HP). Only with nothing in danger: a flip that lands in a ball costs more (the
    //     owner, 2026-11-25), so those moments teach nothing clean.
    // -------------------------------------------------------------------------
    if (R5 && !a.me.lifted && canFlip(framesFor(a.me.id), a.me) && !(a.flying ?? []).length
        && canCollect(split, 'thrown_fall', info.run, tick, 8)) {
      const A = buildStudentAsk({ ...a, me: { ...a.me, thrown: false } }, a.me.name);
      const B = buildStudentAsk({ ...a, me: { ...a.me, thrown: true } }, a.me.name);
      const ruledOut = ['stay_down'];
      if ('stay_down' in A.options && 'flip_up' in A.options && A.state.me.thrown === undefined && B.state.me.thrown === true
          && !(A.state.danger ?? []).length) {
        const check = auditPair('thrown_fall', A, B, ruledOut, profile);
        if (check.ok) {
          recordCollected(split, 'thrown_fall', info.run, tick, {
            family: 'thrown_fall', id, run: info.run, names,
            ruled_out: ruledOut, bad_side: 'B',
            why: `A fall we can flip out of (frame ${a.me.frame}), nothing in danger. In B state.me.thrown is true (px.js A3 = +30 from a throw): staying down takes the landing damage, a flip upright skips it. In A it is a knock-down fall, which costs nothing on landing either way.`,
            A, B, diff: check.diff,
          }, prioBase, { source });
        }
      }
    }

    // -------------------------------------------------------------------------
    // 7. louis_armour_hp (HELD OUT — dev only: Louis HP >= 150 vs HP < 150)
    // -------------------------------------------------------------------------
    // Louis really at 60-145 HP keeps his own HP on side B, only A is raised (the owner, 12-04: "agreed"); these real
    // moments are scarce, so they skip the per-run cap and rank first.
    const realLow = typeof a.me.hp === 'number' && a.me.hp >= 60 && a.me.hp <= 145;
    if ((R5 || split === 'dev') && a.me.name === 'Louis' && myStand && !a.held
        && t0.onScreen !== false && takesCombo(framesFor(a.me.id), a.me.frame, 'ja')
        && canCollect(split, 'louis_armour_hp', info.run, tick, 25, realLow)) {
      const hpA = LOUIS_HP_A_GRID[gridIdx % LOUIS_HP_A_GRID.length];
      const hpB = realLow ? a.me.hp : LOUIS_HP_B_GRID[Math.floor(gridIdx / LOUIS_HP_A_GRID.length) % LOUIS_HP_B_GRID.length];
      gridIdx++;
      const A = buildStudentAsk({ ...a, me: { ...a.me, hp: hpA } }, 'Louis');
      const B = buildStudentAsk(realLow ? a : { ...a, me: { ...a.me, hp: hpB } }, 'Louis');
      const ruledOut = ['special_transform'];
      if ('special_transform' in A.options && 'special_transform' in B.options) {
        const check = auditPair('louis_armour_hp', A, B, ruledOut, profile);
        if (check.ok) {
          recordCollected(split, 'louis_armour_hp', info.run, tick, {
            family: 'louis_armour_hp', id, run: info.run, names,
            ruled_out: ruledOut, bad_side: 'A', real_b: realLow,
            why: `In px.js (state 9995), Louis's armour_off transform (D+J+A -> LouisEX) only triggers strictly below 150 HP: at ${hpA} HP in A it does nothing, while at ${hpB} HP in B it transforms Louis into LouisEX.`,
            A, B, diff: check.diff,
          }, realLow ? -1 : prioBase, { source });
        }
      }
    }
  }
}

// =============================================================================
// Step 5: Diversity-maximizing selection (max 5 pairs per run per family)
// =============================================================================
function selectDiverse(candidates, limit) {
  if (limit <= 0) return [];
  // Sort by priority (lower = better: natural/arena first), then shuffle ties for variety.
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

  // Run the diversity ladder over primary candidates (priority < 5) first, then fallback tier (priority >= 5, e.g.
  // normalized-fall Henry runs for flute_lift) so natural moments are always exhausted before any fallback is used.
  // Real moments (priority below 0, e.g. Louis really under 150 HP) go first, past the per-run cap: they are scarce.
  const tiers = [
    ordered.filter((c) => (c._priority ?? 0) < 0),
    ordered.filter((c) => (c._priority ?? 0) >= 0 && (c._priority ?? 0) < 5),
    ordered.filter((c) => (c._priority ?? 0) >= 5),
  ].filter((t) => t.length > 0);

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

  for (const tier of tiers) {
    const real = (tier[0]._priority ?? 0) < 0;
    for (const [maxRun, minTickGap, maxMatchup] of real ? [[Infinity, 25, limit]] : passes) {
      for (const c of tier) {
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
  }

  return picked;
}

const selected = { train: {}, dev: {} };
for (const split of ['train', 'dev']) {
  for (const fam of FAMILIES) {
    selected[split][fam] = selectDiverse(pools[split][fam], TARGETS[fam][split]);
  }
}

const stripMeta = ({ _tick, _priority, _meta, ...row }) => row;
const trainOutRows = FAMILIES.flatMap((f) => selected.train[f]).map(stripMeta);
const devOutRows = FAMILIES.flatMap((f) => selected.dev[f]).map(stripMeta);

// =============================================================================
// Step 6: Hard integrity & disjointness assertions
// =============================================================================
const usedTrainRuns = new Set(trainOutRows.map((r) => r.run));
const usedDevRuns = new Set(devOutRows.map((r) => r.run));

const overlapTrainDev = [...usedTrainRuns].filter((r) => usedDevRuns.has(r));
const overlapTrainTest = [...usedTrainRuns].filter((r) => testRuns.has(r));
const overlapDevTest = [...usedDevRuns].filter((r) => testRuns.has(r));
const trainAfterCutoff = R5 ? [] : [...usedTrainRuns].filter((r) => r >= TRAIN_CUTOFF);

const perRunCapViolations = [];
for (const [splitName, byFam] of [['train', selected.train], ['dev', selected.dev]]) {
  for (const [fam, list] of Object.entries(byFam)) {
    const counts = new Map();
    for (const r of list) if (!r.real_b) counts.set(r.run, (counts.get(r.run) ?? 0) + 1);
    for (const [run, n] of counts) {
      if (n > MAX_PER_RUN) perRunCapViolations.push({ split: splitName, fam, run, n });
    }
  }
}

const heldOutInTrain = R5 ? 0 : trainOutRows.filter((r) => r.family === 'flute_lift' || r.family === 'louis_armour_hp').length;
const nonTaughtViolations = [...trainOutRows, ...devOutRows].filter(
  (r) => !TAUGHT.has(r.names.me) || !r.names.threats.every((n) => TAUGHT.has(n))
).length;

if (overlapTrainDev.length || overlapTrainTest.length || overlapDevTest.length
    || trainAfterCutoff.length || perRunCapViolations.length || heldOutInTrain || nonTaughtViolations) {
  console.error('INTEGRITY CHECK FAILED:', JSON.stringify({
    overlapTrainDev, overlapTrainTest, overlapDevTest, trainAfterCutoff,
    perRunCapViolations, heldOutInTrain, nonTaughtViolations,
  }, null, 2));
  process.exit(1);
}

// =============================================================================
// Step 7: Write JSONL outputs & print full audit report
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
  let naturalFalls = 0;
  for (const r of list) {
    runs.add(r.run);
    matchups.add(`${r.names.me}_vs_${r.names.threats[0]}`);
    perRun.set(r.run, (perRun.get(r.run) ?? 0) + 1);
    for (const p of r.diff) diffCounts[p] = (diffCounts[p] ?? 0) + 1;
    const src = r._meta?.source ?? 'arena';
    sources[src] = (sources[src] ?? 0) + 1;
    if (r._meta?.naturalFall) naturalFalls++;
  }
  const maxPerRunActual = perRun.size ? Math.max(...perRun.values()) : 0;
  return {
    pairs: list.length,
    distinctRuns: runs.size,
    distinctMatchups: matchups.size,
    maxPerRun: maxPerRunActual,
    ...(list.length && Object.keys(sources).some((k) => k !== 'arena') ? { sources } : {}),
    ...(naturalFalls > 0 ? { naturalFalls, normalizedFalls: list.length - naturalFalls } : {}),
    diffPathCounts: Object.fromEntries(Object.entries(diffCounts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))),
  };
};

const familyReport = {};
for (const fam of FAMILIES) {
  const combined = [...selected.train[fam], ...selected.dev[fam]];
  const combinedDiff = {};
  for (const r of combined) for (const p of r.diff) combinedDiff[p] = (combinedDiff[p] ?? 0) + 1;
  familyReport[fam] = {
    target: TARGETS[fam],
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
    scannedRuns,
    scannedTicks,
    totalDroppedByAudit: Object.values(auditDrops).reduce((s, x) => s + x.dropped, 0),
  },
  overlapChecks: {
    train_x_dev: overlapTrainDev.length,
    train_x_test: overlapTrainTest.length,
    dev_x_test: overlapDevTest.length,
    train_on_or_after_2026_11_22: trainAfterCutoff.length,
    held_out_in_train: heldOutInTrain,
    non_base_fighter_rows: nonTaughtViolations,
    per_run_cap_violations: perRunCapViolations.length,
  },
  families: familyReport,
};

console.log(JSON.stringify(report, null, 2));
