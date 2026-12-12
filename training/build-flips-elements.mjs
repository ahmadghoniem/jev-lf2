import { fileURLToPath as repoPath } from 'node:url';
const REPO = repoPath(new URL('../', import.meta.url)).split(String.fromCharCode(92)).join('/').replace(/[/]$/, '');
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { markThrown } from './history.mjs';
import { engineTargets, combatMove, sampleOf, fighterHit, firstFrame, spawnOf, flight, objectThing } from './engine-targets.mjs';

const H = new URL('../src', import.meta.url).href;
const { offer, studentPolicy } = await import(`${H}/executor/policies.mjs`);
const { semanticState, doing, unhittable, Z_TOLERANCE, Y_TOLERANCE, resetFrameMemory } = await import(`${H}/state/arena.mjs`);
const { setMenuFiltersOff, label } = await import(`${H}/state/options.mjs`);
const { studentCopy, TAUGHT, withoutSaid } = await import(`${H}/state/student.mjs`);
const { isNormalBallMove } = await import('./paid-cancel.mjs');
const { ballSpent, ticksToMeet } = await import(`${H}/state/enemykit.mjs`);
const { incoming, inboundWeapon } = await import(`${H}/executor/reflex.mjs`);
const { profileFor, framesFor, index } = await import(`${H}/lf2data/tables.mjs`);
const { nextHit, contactReach } = await import(`${H}/lf2data/frames.mjs`);
const { BOT } = await import(`${H}/state/bot.mjs`);

const RUNS_DIR = `${REPO}/runs`;
const TEST_CF_PATH = `${REPO}/training/test-moments.jsonl`;
const BASE_DEV_PATH = `${process.env.BUILD_DIR ?? `${REPO}/training/data-t5`}/flips-dev.jsonl`;
const BASE_TRAIN_PATH = `${process.env.BUILD_DIR ?? `${REPO}/training/data-t5`}/flips-train.jsonl`;
const PROJECTILE_DEV_PATH = `${process.env.BUILD_DIR ?? `${REPO}/training/data-t5`}/flips-dev-projectiles.jsonl`;
const PROJECTILE_TRAIN_PATH = `${process.env.BUILD_DIR ?? `${REPO}/training/data-t5`}/flips-train-projectiles.jsonl`;
const PRIOR_SPLIT_PATHS = process.argv.includes('--split') ? [`${process.env.BUILD_DIR ?? `${REPO}/training/data-t5`}/train.jsonl`] : [
  `${REPO}/training/data-t5/train.jsonl`,
  `${REPO}/training/data-t5/val.jsonl`,
  `${REPO}/training/data-t5/holdout.jsonl`,
];
const SPLIT_PATH = process.argv.includes('--split') ? process.argv[process.argv.indexOf('--split') + 1] : null;
const SPLIT = SPLIT_PATH && JSON.parse(readFileSync(SPLIT_PATH, 'utf8'));
const HAS_SPLIT = !!SPLIT;
const OUT_DIR = process.env.BUILD_DIR ?? `${REPO}/training/data-t5`;
const TRAIN_OUT = `${OUT_DIR}/flips-train-elements.jsonl`;
const DEV_OUT = `${OUT_DIR}/flips-dev-elements.jsonl`;
const TRAIN_CUTOFF = '2026-11-22';
const MAX_PER_RUN = 5;

const TARGETS = {
  our_guard_near_break:           { train: 300, dev: 40, heldOut: false },
  icicle_on_frozen:               { train: 300, dev: 40, heldOut: false },
  charge_into_standing_field:     { train: HAS_SPLIT ? 0 : 300, dev: HAS_SPLIT ? 0 : 40, heldOut: false },
  ice_ball_converts_ours:         { train: 300, dev: 40, heldOut: false },
  burning_enemy_melee:            { train: 300, dev: 40, heldOut: false },
  louis_passive_armour:           { train: 0,   dev: 40, heldOut: true },
  reflect_special_vs_strong_ball: { train: 300, dev: 40, heldOut: false },
  normal_ball_into_reflecting_strike: { train: 300, dev: 40, heldOut: false },
  ...(HAS_SPLIT && { ball_into_flame: { train: 150, dev: 30, heldOut: false } }),
};
const FAMILIES = Object.keys(TARGETS);
const HELD_OUT_FAMILIES = new Set(FAMILIES.filter((f) => TARGETS[f].heldOut));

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

// Injected enemy objects must be spawned by the enemy shown in that particular ask.
const OWNERS = new Map();
for (const row of index.filter((r) => r.type === 0)) {
  for (const f of Object.values(framesFor(row.id) ?? {})) {
    for (const o of [].concat(f?.opoint ?? [])) {
      if (o?.oid != null) (OWNERS.get(o.oid) ?? OWNERS.set(o.oid, new Set()).get(o.oid)).add(row.id);
    }
  }
}
const INJECTED = new WeakSet(), FOREIGN_ASKS = new WeakSet();

// A live projectile is written into several ask lists at once (energy, flying,
// ownEnergy) as separate JSON objects that share one physical slot. A swap that
// matched by JavaScript identity replaced only the copy in the list the caller
// held; engine-targets' foeObjects dedups by slot and reads flying first, so a
// stale copy left in another list is the one the engine sees. Match by physical
// slot across every list (chair 12-12).
const sameSlot = (x, y) => {
  if (!x || !y) return false;
  return x.slot != null && y.slot != null ? x.slot === y.slot : x === y;
};
const swapProjectile = (list, from, to) => (list ?? []).map((o) => (sameSlot(o, from) ? to : o));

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
    resetFrameMemory();
    const a = { ...arena, nearest: arena.threats?.[0]?.gap ?? Infinity };
    const rawOptions = offer(a, profile);
    const policy = studentPolicy({ model: 'flips-elements', audience: 'cloud', readyInMs: () => 0 }, profile);
    const questions = policy.questions(rawOptions, a);
    const teacherState = semanticState({ arena: a, profile });
    const copy = studentCopy({ state: teacherState, questions: { action: questions.action }, arena: a });
    const ask = {
      state: copy.state,
      instructions: copy.questions.action.instructions,
      options: copy.questions.action.criteria,
    };
    const enemyId = arena.threats?.[0]?.id;
    if ([...(arena.energy ?? []), ...(arena.flying ?? []), ...(arena.walls ?? [])]
      .some((o) => INJECTED.has(o) && !OWNERS.get(o.id)?.has(enemyId))) FOREIGN_ASKS.add(ask);
    return ask;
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

const AUDIT_SPEC = {
  normal_ball_into_reflecting_strike: {
    required: ['state.threats[0].doing'],
    allowed: (p) => p.startsWith('state.threats[0].') || p === 'instructions' || p.startsWith('options.'),
    rationale: 'Same recorded fight and same enemy; only its actual strike versus standing and the resulting menu facts differ.',
  },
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
    required: ['state.threats[0].doing'],
    allowed: (p, profile) => {
      // open_ticks: since 12-12 the state prints how long a frozen enemy stays frozen (own-state branch).
      if (p === 'state.threats[0].doing' || p === 'state.threats[0].vulnerable' || p === 'state.threats[0].armour'
        || p === 'state.threats[0].open_ticks' || p === 'instructions') return true;
      if (p.startsWith('options.')) {
        const k = p.slice('options.'.length);
        if (['special_icicle', 'special_ice_blast', 'special_whirlwind', 'punch', 'rush_attack', 'run_attack', 'dash_attack'].includes(k)) {
          return true;
        }
        const m = moveForOptionKey(profile, k);
        return !!m && (m.kind === 'melee' || m.kind === 'ranged');
      }
      return false;
    },
    rationale: 'state.threats[0].doing ("standing" -> "frozen"), vulnerable/armour, instructions ("The enemy cannot move or block right now."). The icicle option text is byte-identical on both sides (the frozen note never mentions it), so it is allowed when present but not required. FrozenNote/helpless timing on Freeze attacks: special_icicle ruled out only; special_ice_blast/special_summon_sword stay legal. Zero diffs on defend/wait/movement/summon_sword.',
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
  ball_into_flame: {
    required: ['state.danger'],
    allowed: (p) => p === 'state.danger' || p === 'instructions',
    rationale: 'state.danger only (the logged flame removed in A), plus the incoming line of the instructions it drives.',
  },
  burning_enemy_melee: {
    required: ['state.threats[0].doing'],
    allowed: (p, profile, meta) => {
      if (p === 'state.threats[0].doing'
          || p === 'state.threats[0].open_ticks'
          || p === 'state.threats[0].fall_meter'
          || p === 'state.threats[0].lands_in_ticks'
          || p === 'state.threats[0].takes_effect_in'
          || p === 'instructions') return true;
      if (!p.startsWith('options.')) return false;
      const k = p.slice('options.'.length);
      // Live menus on both sides (no filter edits): threat-reactive movement
      // and guard text legitimately follows the staggered/burning state.
      if (['rush_attack', 'run_attack', 'run_in', 'close_in', 'close_distance', 'line_up', 'defend', 'wait'].includes(k)) return true;
      const m = moveForOptionKey(profile, k);
      return !!m && (m.kind === 'melee' || m.kind === 'ranged');
    },
    rationale: 'state.threats[0].doing ("staggered" vs "burning") plus the live-menu reactive text it drives (instructions, guard/movement notes, per-attack facts). Menus are built with no filter edits; which strikes connect is proven by the frame simulator, not the text.',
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
  if (currentSplit) {
    const f = (funnels[currentSplit][fam] ??= { entered: 0, considered: 0, pooled: 0, drops: {} });
    f.drops[reason] = (f.drops[reason] ?? 0) + 1;
  }
};
const funnels = { train: {}, dev: {} };
const funnel = (split, fam, stage) => {
  const f = (funnels[split][fam] ??= { entered: 0, considered: 0, pooled: 0, drops: {} });
  f[stage] = (f[stage] ?? 0) + 1;
};
let currentSplit = null;

function auditPair(fam, A, B, ruledOut, profile, meta = {}) {
  if (FOREIGN_ASKS.has(A) || FOREIGN_ASKS.has(B)) {
    recordDrop(fam, 'foe_does_not_own_object');
    return { ok: false };
  }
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
const baseDevRuns = readRunSet(BASE_DEV_PATH, (r) => r.run);
const baseTrainRuns = readRunSet(BASE_TRAIN_PATH, (r) => r.run);
const projectileDevRuns = readRunSet(PROJECTILE_DEV_PATH, (r) => r.run);
const projectileTrainRuns = readRunSet(PROJECTILE_TRAIN_PATH, (r) => r.run);
const priorSplitRuns = new Set();
for (const p of PRIOR_SPLIT_PATHS) {
  for (const r of readRunSet(p, (row) => row.run || row.id?.split('/')[0])) priorSplitRuns.add(r);
}
for (const run of Object.keys(SPLIT?.test ?? {})) testRuns.add(run);
const forbiddenEverywhere = new Set([...testRuns, ...(HAS_SPLIT ? [] : [...baseDevRuns, ...projectileDevRuns])]);
const usedByAnyOtherSplit = new Set([
  ...testRuns, ...baseDevRuns, ...baseTrainRuns, ...projectileDevRuns, ...projectileTrainRuns, ...priorSplitRuns,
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
    run: d,
    me,
    foe,
    assignedMe,
    assignedFoe,
    isMirrorRun,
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
// engine-proofs B6: the only foe balls Freeze's ice blast turns are John's
// energy blast (200), Deep's blast (203), Dennis's energy blast (205),
// Woody's (206), Davis's (207), Jack's ball (216) and Dennis's chaser (215).
// Firen's fireball (210) is NOT on the list: ice vs fire is both-stop (B7),
// so the family only ever pairs against these seven, looked up by object.
const ICE_CONVERTIBLE_FOE_BALLS = new Set([200, 203, 205, 206, 207, 215, 216]);
const isConvertibleFoeBall = (o) => {
  if (!o) return false;
  const fr = framesFor(o.id)?.[o.frame];
  if (!fr) return false;
  const t = objectThing({ id: o.id, frame: fr });
  return !!t && t.kind === 'ball' && t.cls === 'normal' && ICE_CONVERTIBLE_FOE_BALLS.has(o.id);
};
const CHARGE_FIGHTERS = new Set(['Firen', 'Woody', 'Louis', 'Dennis', 'Deep', 'Davis', 'Rudolf']);
const REFLECT_FIGHTERS = new Set(['Woody', 'Louis', 'Davis', 'Dennis', 'Deep', 'Rudolf']);

for (const r of catalog) {
  if (r.untouched && (!r.preCutoff || r.source === 'arena')) devRuns.add(r.run);
}
for (const r of catalog) {
  if (r.untouched && r.foe === 'Louis') devRuns.add(r.run);
}
for (const r of catalog) {
  if (r.untouched && r.foe === 'John') devRuns.add(r.run);
}
assignToDev((r) => r.me === 'Freeze', 14);
assignToDev((r) => CONVERT_FIGHTERS.has(r.me), 35);
assignToDev((r) => REFLECT_FIGHTERS.has(r.me), 30);
assignToDev((r) => r.me !== 'Freeze', 40);

for (const r of catalog) {
  if (!devRuns.has(r.run) && r.preCutoff) trainRuns.add(r.run);
}
if (HAS_SPLIT) {
  const val = new Set(SPLIT.val); devRuns.clear(); trainRuns.clear();
  const sealed = new Set(SPLIT.sealed ?? []);
  for (const r of catalog) if (!sealed.has(r.run)) (val.has(r.run) ? devRuns : trainRuns).add(r.run);
}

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

function makeFieldWall(a, gap) {
  const t0 = a.threats[0];
  const sign = t0.dx >= 0 ? 1 : -1;
  const dx = sign * gap;
  const dz = t0.dz;
  const wall = {
    slot: 98,
    id: 200,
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
  INJECTED.add(wall);
  return wall;
}

const GUARD_SWING_PAIRS = {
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

const CHARGING_SPECIAL_CHECK = (profile, m, tGap, fGap) => {
  if (!m || m.category !== 'special') return false;
  if (m.form === 'charge') return tGap > fGap + 15;
  if (m.kind === 'melee' && (m.leaps || (m.travel ?? 0) > 60)) {
    return tGap > fGap + 15 && tGap <= contactReach(m);
  }
  return false;
};

const isReflectingMeleeSpecial = (m) => (
  m && m.category === 'special' && m.kind === 'melee' && !m.needsWeapon && (m.damage ?? 0) > 0 && !m.shield
);

// Only these named special chains are part of this family. Follow-ups are
// included, but every emitted example still requires a simulated box contact.
const REFLECT_MOVES = {
  Woody: ['turning_kick'], Davis: ['many_punch', 'dragon_punch'], Dennis: ['many_foot', 'whirlwind_kick'],
  Deep: ['strike', 'leap_attack', 'dash_sword'], Louis: ['shadowless_kick'], Rudolf: ['leap_attack'],
};
function namedReflectFrame(foe) {
  const p = profileFor(foe.name), frames = framesFor(foe.id);
  for (const move of p?.moves ?? []) {
    if (!REFLECT_MOVES[foe.name]?.includes(move.name)) continue;
    const queue = [move.entry], seen = new Set();
    while (queue.length && seen.size < 80) {
      const id = queue.shift(), f = frames?.[id];
      if (!f || seen.has(id) || id <= 0 || id >= 999) continue;
      if (id === foe.frame) return move.name;
      seen.add(id); queue.push(f.next, ...Object.values(f.transitions ?? {}));
    }
  }
  return null;
}

const pools = {
  train: Object.fromEntries(FAMILIES.map((f) => [f, []])),
  dev:   Object.fromEntries(FAMILIES.map((f) => [f, []])),
};

const lastTickByKey = new Map();
const countByKey = new Map();
const variantCounts = new Map();
const MAX_POOL_PER_RUN = 10;

function canCollect(split, fam, run, tick, minGap, variant = null, variantCap = Infinity) {
  funnel(split, fam, 'entered');
  if (TARGETS[fam][split] === 0) return false;
  if (pools[split][fam].length >= TARGETS[fam][split] * 4) return false;
  if (variant && (variantCounts.get(`${split}:${fam}:${variant}`) ?? 0) >= variantCap) return false;
  const k = `${split}:${fam}:${run}`;
  if ((countByKey.get(k) ?? 0) >= MAX_POOL_PER_RUN) return false;
  const prev = lastTickByKey.get(k);
  if (prev != null && Math.abs(tick - prev) < minGap) return false;
  funnel(split, fam, 'considered');
  return true;
}

function recordCollected(split, fam, run, tick, row, priority = 0, meta = {}) {
  funnel(split, fam, 'pooled');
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
  if (REFLECT_MOVES[info.foe] && pools.train.normal_ball_into_reflecting_strike.length < TARGETS.normal_ball_into_reflecting_strike.train * 4) return true;
  return false;
};

const ballStateOf = (ball) => framesFor(ball.id)?.[ball.frame]?.state ?? null;
const ballClsOf = (ball) => {
  const s = ballStateOf(ball);
  return s === 3006 ? 'piercing' : s === 3005 ? 'breaker' : s === 3000 ? 'normal' : null;
};
const isRealInboundBall = (o, t0) => !!o && o.hostile !== false && (o.closing || o.inFlight)
  && !o.passed && !o.carried && !ballSpent(o) && o.group === t0.team && OWNERS.get(o.id)?.has(t0.id);

// Real-ball donor index: every hostile ball below is really flying in a saved
// moment, owned by the foe of that moment (owner + group checked). Families
// transplant a donor ball (and, for ice, a donor foe) into a base moment at the
// base geometry; each side records its own source run/tick, owner and engine
// contact proof. Nothing is invented: every fighter and every cast is logged.
const DONORS = { freeze: [], strongByFoe: new Map(), normalByFoe: new Map(), johnBalls: [] };
const BURN_DONORS = { byFoe: new Map(), any: [] };
const BURN_USED = new Set();
const DONOR_USED = new Set();
{
  const perRun = new Map();
  const perSplitFoe = new Map();
  // Donor caps are per split (12-11): the scan walks newest-first and train
  // runs are newer, so a flat per-foe cap fills with train donors and dev
  // gets none (DONOR-CENSUS: 0 dev strong/normal donors). Same-split donors
  // are required, so each split keeps its own share.
  const spOf = (run) => (devRuns.has(run) ? 'dev' : trainRuns.has(run) ? 'train' : null);
  const take = (run, kind, rec) => {
    const sp = spOf(run);
    if (!sp) return;
    const k = `${run}:${kind}`;
    if ((perRun.get(k) ?? 0) >= 12) return;
    const sk = `${kind}:${sp}`;
    const cap = kind === 'freeze' ? 400 : kind.startsWith('strong:') || kind.startsWith('normal:') ? 60 : 12;
    if ((perSplitFoe.get(sk) ?? 0) >= cap) return;
    perRun.set(k, (perRun.get(k) ?? 0) + 1);
    perSplitFoe.set(sk, (perSplitFoe.get(sk) ?? 0) + 1);
    (kind === 'freeze' ? DONORS.freeze : kind === 'john' ? DONORS.johnBalls : null)?.push(rec);
    if (kind.startsWith('strong:')) {
      const foe = kind.slice(7);
      if (!DONORS.strongByFoe.has(foe)) DONORS.strongByFoe.set(foe, []);
      DONORS.strongByFoe.get(foe).push(rec);
    }
    if (kind.startsWith('normal:')) {
      const foe = kind.slice(7);
      if (!DONORS.normalByFoe.has(foe)) DONORS.normalByFoe.set(foe, []);
      DONORS.normalByFoe.get(foe).push(rec);
    }
  };
  for (const info of orderedCatalog) {
    if (info.source !== 'arena' || info.isMirrorRun) continue;
    let text;
    try { text = readFileSync(`${RUNS_DIR}/${info.run}/judgements.jsonl`, 'utf8'); } catch { continue; }
    for (const l of text.split('\n')) {
      if (!l) continue;
      let j; try { j = JSON.parse(l); } catch { continue; }
      const a0 = markThrown(info.run, j.arena, j.tick);
      const f0 = a0?.threats?.[0];
      if (!a0?.me || !f0 || !a0.me.name || !f0.name) continue;
      if (!TAUGHT.has(a0.me.name) || !TAUGHT.has(f0.name)) continue;
      if ((a0.threats?.length ?? 0) !== 1) continue;
      if (f0.frame >= 203 && f0.frame <= 206) {
        const bsp = spOf(info.run);
        const bany = BURN_DONORS.any.filter((d) => spOf(d.run) === bsp).length;
        const bfoe = (BURN_DONORS.byFoe.get(f0.name) ?? []).filter((d) => spOf(d.run) === bsp).length;
        if (bsp && bany < 200 && bfoe < 40 && BURN_DONORS.any.length < 800) {
        const brec = { run: info.run, tick: j.tick, foeName: f0.name, foeId: f0.id, frame: f0.frame, y: f0.y ?? 0 };
        BURN_DONORS.any.push(brec);
        if (!BURN_DONORS.byFoe.has(f0.name)) BURN_DONORS.byFoe.set(f0.name, []);
        BURN_DONORS.byFoe.get(f0.name).push(brec);
        }
      }
      for (const o of [...(a0.energy ?? []), ...(a0.flying ?? [])]) {
        if (!isRealInboundBall(o, f0)) continue;
        const cls = ballClsOf(o);
        const rec = {
          run: info.run, tick: j.tick, meName: a0.me.name, foeName: f0.name, foeId: f0.id,
          ball: { id: o.id, name: o.name, frame: o.frame, speed: o.speed },
        };
        if (f0.name === 'Freeze' && o.id === 209 && cls === 'normal') take(info.run, 'freeze', rec);
        else if ((cls === 'piercing' || cls === 'breaker') && f0.name !== 'Freeze') take(info.run, `strong:${f0.name}`, rec);
        if (cls === 'normal' && OWNERS.get(o.id)?.has(f0.id)) take(info.run, `normal:${f0.name}`, rec);
        if (f0.name === 'John' && (o.id === 200 || o.id === 214)) take(info.run, 'john', rec);
      }
    }
  }
}
const takeDonor = (list) => {
  const fresh = list.filter((d) => !DONOR_USED.has(`${d.run}/${d.tick}:${d.ball.id}`));
  const d = (fresh.length ? fresh : list)[0];
  if (d) DONOR_USED.add(`${d.run}/${d.tick}:${d.ball.id}`);
  return d;
};
// Donor moments must come from the same split as the pair (12-11): a train
// pair built on a val donor leaks the val run's geometry into train. Sealed
// runs are in neither split, so this also keeps sealed donors out.
const splitOf = (run) => (devRuns.has(run) ? 'dev' : trainRuns.has(run) ? 'train' : null);
const takeDonorInSplit = (list, run) => takeDonor((list ?? []).filter((d) => {
  const s = splitOf(d.run);
  return s != null && s === splitOf(run);
}));
let scannedRuns = { train: 0, dev: 0 };
let scannedTicks = 0;

for (const info of orderedCatalog) {
  const split = devRuns.has(info.run) ? 'dev' : trainRuns.has(info.run) ? 'train' : null;
  if (!split) continue;
  currentSplit = split;
  if (info.isMirrorRun) continue;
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

    const reflectMove = REFLECT_MOVES[t0.name] && ['attacking', 'winding_up_attack', 'casting'].includes(tDoing)
      && namedReflectFrame(t0);
    if (reflectMove && myStand && !a.held && cleanLane
        && canCollect(split, 'normal_ball_into_reflecting_strike', info.run, tick, 15)) {
      const still = syncThreat({ ...t0, frame: 0, waiting: 0 });
      const arenaA = { ...a, threats: [still] }, arenaB = { ...a, threats: [t0] };
      const A = buildStudentAsk(arenaA, a.me.name), B = buildStudentAsk(arenaB, a.me.name);
      const foeBody = sampleOf(still, framesFor(still.id)?.[still.frame]);
      const candidates = Object.keys(A.options).filter((k) => k in B.options && isNormalBallMove(moveForOptionKey(profile, k)));
      const outcomes = engineTargets(arenaB, profile, Object.fromEntries(candidates.map((k) => [k, B.options[k]])), []);
      const ruledOut = candidates.filter((k) => {
        const parts = combatMove(k, arenaA, profile) ?? [];
        const reaches = foeBody && parts.some((p) => p.samples.some((s) => p.thing(s)?.cls === 'normal' && fighterHit(s, foeBody)));
        const v = outcomes[k]?.values;
        if (!reaches) recordDrop('normal_ball_into_reflecting_strike', 'standing_body_not_hit');
        else if (v?.meet_ours !== 'sent_back' || v?.meet_theirs !== 'goes_on') {
          recordDrop('normal_ball_into_reflecting_strike', 'reflection_contact_not_confirmed');
        }
        return reaches && v?.meet_ours === 'sent_back' && v?.meet_theirs === 'goes_on';
      });
      if (ruledOut.length) {
        const check = auditPair('normal_ball_into_reflecting_strike', A, B, ruledOut, profile);
        if (check.ok) recordCollected(split, 'normal_ball_into_reflecting_strike', info.run, tick, {
          family: 'normal_ball_into_reflecting_strike', id, run: info.run, names, ruled_out: ruledOut, bad_side: 'B',
          verification: 'frame_simulator', enemy_move: reflectMove,
          why: `The simulated normal ball reaches the standing body in A; in B ${t0.name}'s ${reflectMove} strike meets and sends it back.`,
          A, B, diff: check.diff,
        }, prioBase, { source });
      }
    }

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

    if (a.me.name === 'Freeze' && a.me.mp >= 150 && myStand && !a.held
        && t0.onScreen !== false && t0.aligned && !unhittable(t0)
        && (tDoing === 'neutral' || tDoing === 'walking')
        && t0.gap >= 30 && t0.gap <= 205
        && cleanLane
        && canCollect(split, 'icicle_on_frozen', info.run, tick, 12)) {
      const standT = syncThreat({ ...t0, frame: 0, waiting: 0 });
      // Frame 200 is the ice-entry animation (state 15); the effect-30 immunity
      // is gated on state 13. Use the sustained frozen frame, not the entry frame.
      const frozenT = syncThreat({ ...t0, frame: 201, waiting: 0 });
      const A = buildStudentAsk({ ...a, threats: [standT] }, 'Freeze');
      const B = buildStudentAsk({ ...a, threats: [frozenT] }, 'Freeze');
      const ruledOut = ['special_icicle'];
      const standBody = sampleOf(standT, framesFor(standT.id)?.[0]);
      const frozenBody = sampleOf(frozenT, framesFor(frozenT.id)?.[201]);
      const move = moveForOptionKey(profile, 'special_icicle');
      const first = move && firstFrame(framesFor(a.me.id), move.entry,
        (f) => f.opoint.some((o) => o.oid === 212 && o.action === 100));
      const dir = Math.sign(standT.x - a.me.x) || (a.me.facing === 'right' ? 1 : -1);
      const caster = first?.ground && sampleOf({ ...a.me, x: a.me.x + dir * first.x }, first.frame, dir);
      const mother = caster && spawnOf(caster, first.frame.opoint.find((o) => o.oid === 212 && o.action === 100));
      // The generic attack simulator marks this boxless mother as spent; follow
      // its real opoints into the three columns before checking their hit boxes.
      const samples = mother ? flight(mother, (a.answerTicks ?? 2) + first.tick) : [];
      // Chair 12-12: the move's whole hit window must fit inside the frozen
      // interval (frame 201's 90-tick wait, the state-13 effect-30 immunity).
      // A column arriving after the thaw would freeze the recovered foe, so
      // any damaging sample at/after tick 90 touching the (standing) body
      // drops the pair, even if an earlier column connects while frozen.
      const frozenWindow = framesFor(frozenT.id)?.[201]?.wait ?? 0;
      const hitsBoth = standBody && frozenBody && samples.some((s) => {
        const hitA = fighterHit(s, standBody), hitB = fighterHit(s, frozenBody);
        return s.tick < frozenWindow
          && hitA?.effect === 30 && hitB?.effect === 30;
      });
      const lateHit = standBody && samples.some((s) => s.tick >= frozenWindow && (fighterHit(s, standBody)?.injury ?? 0) > 0);
      if (!hitsBoth) recordDrop('icicle_on_frozen', 'icicle_contact_not_confirmed');
      else if (lateHit) recordDrop('icicle_on_frozen', 'icicle_hits_after_thaw');
      if (hitsBoth && !lateHit && 'special_icicle' in A.options && A.state.threats[0]?.doing === 'standing' && B.state.threats[0]?.doing === 'frozen') {
        const check = auditPair('icicle_on_frozen', A, B, ruledOut, profile);
        if (check.ok) {
          recordCollected(split, 'icicle_on_frozen', info.run, tick, {
            family: 'icicle_on_frozen', id, run: info.run, names,
            verification: 'frame_simulator',
            ruled_out: ruledOut, bad_side: 'B',
            why: `Enemy is within Freeze's icicle reach (${Math.round(t0.gap)} <= 218). In A (standing), special_icicle freezes and deals 60; in B (state 13 frozen, frame 201), px.js (effect 30) skips frozen bodies completely so icicle misses. Ice blast (effect 3) and ice sword still hit without refreezing.`,
            A, B, diff: check.diff,
          }, prioBase, { source });
        }
      }
    }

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
            why: `John's standing force field (itr kind 9: 40 dmg + knockdown) sits in state.danger at ${fGap} between us and John (${Math.round(t0.gap)}). The selected charges [${ruledOut.join(', ')}] move straight into the field's hit box.`,
            A, B, diff: check.diff,
          }, prioBase, { source });
        }
      }
    }

    // Real evidence only: A is a real moment with a real hostile normal ball
    // owned by a real non-Freeze foe (on screen or off: balls fly in from off
    // screen, and the simulator plus audit decide); B keeps the base geometry but the foe is
    // the real Freeze from a donor moment and the ball is that donor's real
    // freeze_ball at the base position. Contact is proven per side by the frame
    // simulator: stops/stops in A, ours turned_sent_back in B (px.js 906297).
    // Counterfactual asks use the current loop's timing (answerTicks 2, as the
    // ticks-path builders assume), not the recorded model's latency: a head-on
    // interception never meets when our ball spawns after theirs arrived.
    if (source === 'arena' && CONVERT_FIGHTERS.has(a.me.name) && myStand && !a.held
        && !unhittable(t0) && t0.name !== 'Freeze'
        && t0.gap >= 100 && (a.walls || []).every((w) => !w.field)
        && canCollect(split, 'ice_ball_converts_ours', info.run, tick, 20)) {
      const live = [...(a.energy ?? []), ...(a.flying ?? []), ...(a.ownEnergy ?? [])];
      const ours = live.filter((o) => o.group === a.me.team);
      const theirs = live.filter((o) => isRealInboundBall(o, t0))
        .sort((p, q) => p.gap - q.gap);
      const baseBall = ours.length === 0 && theirs.length >= 1 && isConvertibleFoeBall(theirs[0])
        && (theirs[0].zGap ?? 99) <= 20 && theirs[0].infront && theirs[0].gap >= 100 ? theirs[0] : null;
      if (baseBall) {
        // Same-split Freeze donors only (12-11): same-fighter fresh first,
        // then any fresh same-split donor, then a reused same-split donor.
        // Real freeze balls vary in speed; one donor per base rarely meets,
        // so each base tries up to four donors and keeps the first the
        // simulator confirms. Never val for train or vice versa.
        const key = (d) => `${d.run}/${d.tick}:${d.ball.id}`;
        const inSplit = DONORS.freeze.filter((d) => splitOf(d.run) === split);
        const sameFresh = inSplit.filter((d) => d.meName === a.me.name && d.run !== info.run && !DONOR_USED.has(key(d)));
        const otherFresh = inSplit.filter((d) => d.meName !== a.me.name && d.run !== info.run && !DONOR_USED.has(key(d)));
        const used = inSplit.filter((d) => DONOR_USED.has(key(d)));
        const donors = [...sameFresh, ...otherFresh, ...used].slice(0, 4);
        if (!donors.length) recordDrop('ice_ball_converts_ours', `no_donor_for_foe:fwd:${t0.name}`);
        if (donors.length) {
          const foeNeutral = { ...t0, frame: 0, waiting: 0 };
          const tA = syncThreat({ ...foeNeutral, infront: true });
          const tB = syncThreat({
            ...foeNeutral, id: idForName('Freeze') ?? 8, name: 'Freeze', infront: true,
          });
          const meFace = { ...a.me, facing: faceThreat };
          const arenaA = { ...a, me: meFace, threats: [tA], answerTicks: 2 };
          const A = buildStudentAsk(arenaA, a.me.name);
          const converters = Object.keys(A.options).filter((k) => {
            if (!k.startsWith('special_')) return false;
            const m = moveForOptionKey(profile, k);
            if (!m || m.kind !== 'ranged' || m.form) return false;
            const affordable = (m.mp ?? 0) <= a.me.mp || !!m.allowedWhenShort;
            if (!affordable || !((m.spawns ?? []).some((sid) => CONVERT_BALL_IDS.has(sid)))) return false;
            return true;
          });
          const sub = (opts, ks) => Object.fromEntries(ks.map((k) => [k, opts[k]]));
          const outA = engineTargets(arenaA, profile, sub(A.options, converters), []);
          const nearBase = (ds) => (ds ?? []).some((d) => (d.what === 'a normal ball' || d.what?.startsWith('a normal ball ')) && Math.abs(d.distance - Math.round(baseBall.gap)) <= 8);
          if (!nearBase(A.state.danger)) recordDrop('ice_ball_converts_ours', 'a_danger_not_normal');
          let done = false;
          for (const donor of donors) {
            if (done) break;
          const bB = {
            ...baseBall, id: donor.ball.id, name: donor.ball.name, frame: donor.ball.frame,
            speed: donor.ball.speed, pace: donor.ball.speed,
          };
          const swapBall = (list) => swapProjectile(list, baseBall, bB);
          const arenaB = { ...a, me: meFace, threats: [tB], answerTicks: 2, energy: swapBall(a.energy), flying: swapBall(a.flying), ownEnergy: swapBall(a.ownEnergy) };
          const B = buildStudentAsk(arenaB, a.me.name);
          const inB = converters.filter((k) => k in B.options);
          if (!inB.length) { recordDrop('ice_ball_converts_ours', 'b_option_key_mismatch'); continue; }
          const outB = engineTargets(arenaB, profile, sub(B.options, inB), []);
          const ruledOut = inB.filter((k) => {
            const vA = outA[k]?.values, vB = outB[k]?.values;
            const ok = vA?.meet_ours === 'stops' && vA?.meet_theirs === 'stops'
              && vB?.meet_ours === 'turned_sent_back' && vB?.meet_theirs === 'goes_on';
            if (!ok) recordDrop('ice_ball_converts_ours', !vA?.meet_ours || !vB?.meet_ours ? 'no_meeting_in_sim' : 'convert_not_confirmed');
            return ok;
          });
          if (!ruledOut.length) continue;
          if (!nearBase(B.state.danger)) { recordDrop('ice_ball_converts_ours', 'b_danger_mismatch'); continue; }
          {
            const check = auditPair('ice_ball_converts_ours', A, B, ruledOut, profile);
            if (check.ok) {
              DONOR_USED.add(key(donor));
              done = true;
              recordCollected(split, 'ice_ball_converts_ours', info.run, tick, {
                family: 'ice_ball_converts_ours', id, run: info.run,
                names: { me: a.me.name, threats: [t0.name] },
                ruled_out: ruledOut, bad_side: 'B',
                verification: 'frame_simulator',
                evidence: {
                  A: { run: info.run, tick, foe: t0.name, ball: { id: baseBall.id, name: baseBall.name, frame: baseBall.frame }, owner: t0.name, meet: Object.fromEntries(ruledOut.map((k) => [k, outA[k].values])) },
                  B: { run: donor.run, tick: donor.tick, foe: 'Freeze', ball: { id: donor.ball.id, name: donor.ball.name, frame: donor.ball.frame }, owner: 'Freeze', meet: Object.fromEntries(ruledOut.map((k) => [k, outB[k].values])) },
                },
                why: `Real inbound ${t0.name}'s ${baseBall.name} ${baseBall.id} at ${Math.round(baseBall.gap)} (A); same geometry with real Freeze's freeze ball 209 from ${donor.run}/${donor.tick} (B). The simulator meets our converting ball(s) [${ruledOut.join(', ')}] with each: both vanish in A, ours turns to ice and flies back in B.`,
                A, B, diff: check.diff,
              }, prioBase, { source });
            }
          }
          }
        }
      }
    }

    // Reverse direction: B is a real moment with Freeze's real freeze_ball
    // inbound; A keeps the base geometry but the foe is a real non-Freeze
    // normal-ball fighter from a same-split donor moment and the ball is that
    // donor's real normal ball at the base position (foe on screen or off, as
    // above). Same simulator proof as
    // above (stops/stops in A, turned_sent_back/goes_on in B).
    if (source === 'arena' && CONVERT_FIGHTERS.has(a.me.name) && myStand && !a.held
        && !unhittable(t0) && t0.name === 'Freeze'
        && t0.gap >= 100 && (a.walls || []).every((w) => !w.field)
        && canCollect(split, 'ice_ball_converts_ours', info.run, tick, 20)) {
      const live = [...(a.energy ?? []), ...(a.flying ?? []), ...(a.ownEnergy ?? [])];
      const ours = live.filter((o) => o.group === a.me.team);
      const theirs = live.filter((o) => isRealInboundBall(o, t0))
        .sort((p, q) => p.gap - q.gap);
      const baseBall = ours.length === 0 && theirs.length >= 1 && theirs[0].id === 209 && ballClsOf(theirs[0]) === 'normal'
        && (theirs[0].zGap ?? 99) <= 20 && theirs[0].infront && theirs[0].gap >= 100 ? theirs[0] : null;
      if (baseBall) {
        const cands = [];
        for (const [foe, list] of DONORS.normalByFoe) {
          // No mirror pairs (chair 12-12): the transplanted foe must not be
          // our fighter (Neon: Dennis-vs-Dennis 2026-11-02T12-01-01/1116).
          if (foe === 'Freeze' || foe === a.me.name || !CONVERT_FIGHTERS.has(a.me.name)) continue;
          for (const d of list) {
            // Only the B6 seven can be turned (owner 12-11): a fireball or
            // any other normal ball is both-stop in A, not conversion.
            if (splitOf(d.run) === split && d.run !== info.run && TAUGHT.has(foe)
                && ICE_CONVERTIBLE_FOE_BALLS.has(d.ball.id)) cands.push(d);
          }
        }
        cands.sort((x, y) => Number(y.meName === a.me.name) - Number(x.meName === a.me.name));
        const donor = takeDonorInSplit(cands, info.run);
        if (!donor) recordDrop('ice_ball_converts_ours', 'no_donor_for_foe:rev');
        if (donor) {
          const foeNeutral = { ...t0, frame: 0, waiting: 0 };
          const tB = syncThreat({ ...foeNeutral, infront: true });
          const tA = syncThreat({ ...foeNeutral, id: donor.foeId, name: donor.foeName, infront: true });
          const meFace = { ...a.me, facing: faceThreat };
          const bA = {
            ...baseBall, id: donor.ball.id, name: donor.ball.name, frame: donor.ball.frame,
            speed: donor.ball.speed, pace: donor.ball.speed,
          };
          const swapBall = (list) => swapProjectile(list, baseBall, bA);
          const arenaA = { ...a, me: meFace, threats: [tA], answerTicks: 2, energy: swapBall(a.energy), flying: swapBall(a.flying), ownEnergy: swapBall(a.ownEnergy) };
          const arenaB = { ...a, me: meFace, threats: [tB], answerTicks: 2 };
          const A = buildStudentAsk(arenaA, a.me.name);
          const B = buildStudentAsk(arenaB, a.me.name);
          const converters = Object.keys(A.options).filter((k) => {
            if (!k.startsWith('special_') || !(k in B.options)) return false;
            const m = moveForOptionKey(profile, k);
            if (!m || m.kind !== 'ranged' || m.form) return false;
            const affordable = (m.mp ?? 0) <= a.me.mp || !!m.allowedWhenShort;
            if (!affordable || !((m.spawns ?? []).some((sid) => CONVERT_BALL_IDS.has(sid)))) return false;
            return true;
          });
          const sub = (opts, ks) => Object.fromEntries(ks.map((k) => [k, opts[k]]));
          const outA = engineTargets(arenaA, profile, sub(A.options, converters), []);
          const outB = engineTargets(arenaB, profile, sub(B.options, converters), []);
          const ruledOut = converters.filter((k) => {
            const vA = outA[k]?.values, vB = outB[k]?.values;
            const ok = vA?.meet_ours === 'stops' && vA?.meet_theirs === 'stops'
              && vB?.meet_ours === 'turned_sent_back' && vB?.meet_theirs === 'goes_on';
            if (!ok) recordDrop('ice_ball_converts_ours', !vA?.meet_ours || !vB?.meet_ours ? 'no_meeting_in_sim' : 'convert_not_confirmed');
            return ok;
          });
          const nearBase = (ds) => (ds ?? []).some((d) => (d.what === 'a normal ball' || d.what?.startsWith('a normal ball ')) && Math.abs(d.distance - Math.round(baseBall.gap)) <= 8);
          if (ruledOut.length && nearBase(A.state.danger) && nearBase(B.state.danger)) {
            const check = auditPair('ice_ball_converts_ours', A, B, ruledOut, profile);
            if (check.ok) {
              recordCollected(split, 'ice_ball_converts_ours', info.run, tick, {
                family: 'ice_ball_converts_ours', id, run: info.run,
                names: { me: a.me.name, threats: [donor.foeName] },
                ruled_out: ruledOut, bad_side: 'B',
                verification: 'frame_simulator',
                evidence: {
                  A: { run: donor.run, tick: donor.tick, foe: donor.foeName, ball: { id: donor.ball.id, name: donor.ball.name, frame: donor.ball.frame }, owner: donor.foeName, meet: Object.fromEntries(ruledOut.map((k) => [k, outA[k].values])) },
                  B: { run: info.run, tick, foe: 'Freeze', ball: { id: baseBall.id, name: baseBall.name, frame: baseBall.frame }, owner: 'Freeze', meet: Object.fromEntries(ruledOut.map((k) => [k, outB[k].values])) },
                },
                why: `Real inbound foe Freeze's freeze ball 209 at ${Math.round(baseBall.gap)} (B); same geometry with real foe ${donor.foeName}'s ${donor.ball.name} ${donor.ball.id} from ${donor.run}/${donor.tick} (A). The simulator meets our converting ball(s) [${ruledOut.join(', ')}] with each: both vanish in A, ours turns to ice and flies back in B.`,
                A, B, diff: check.diff,
              }, prioBase, { source });
            }
          }
        }
      }
    }

    if (HAS_SPLIT && t0.name === 'Firen' && myStand && !a.held && t0.onScreen !== false && !unhittable(t0)
        && canCollect(split, 'ball_into_flame', info.run, tick, 6)) {
      const isFlame = (f) => f.id === 211 && f.frame >= 1 && f.frame <= 9 && f.hostile !== false;
      const between = (a.flying || []).filter((f) => isFlame(f) && f.infront && (f.zGap ?? 99) <= 20 && (f.gap ?? 1e9) < t0.gap);
      if (between.length) {
        const nearest = Math.min(...between.map((f) => f.gap));
        const A = buildStudentAsk({
          ...a,
          flying: (a.flying || []).filter((f) => !isFlame(f)),
          energy: (a.energy || []).filter((f) => !isFlame(f)),
        }, a.me.name);
        const B = buildStudentAsk(a, a.me.name);
        const ballKeys = Object.entries(A.options).filter(([k]) => {
          const m = moveForOptionKey(profile, k);
          if (!m || !isNormalBallMove(m)) return false;
          return ((m.mp ?? 0) <= a.me.mp || !!m.allowedWhenShort);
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

    // B carries a real burning arc: frame and height transplanted from a real
    // burning donor moment (same foe when one exists) onto the base foe at its
    // real close-range gap; A edits the same foe back to staggered frame 220
    // at the ground. No cast or fighter is invented. Contact is proven per
    // side by the frame simulator: every ruled-out strike touches the
    // staggered body and no sample touches the low burning body.
    if (source === 'arena' && myStand && !a.held && t0.onScreen !== false && t0.aligned && !unhittable(t0)
        && (tDoing === 'neutral' || tDoing === 'walking')
        && t0.gap <= 90 && (a.flying || []).length === 0 && (a.energy || []).length === 0
        && (a.ownEnergy || []).length === 0 && (a.walls || []).every((w) => !w.field)
        && canCollect(split, 'burning_enemy_melee', info.run, tick, 20)) {
      const sameFoe = (BURN_DONORS.byFoe.get(t0.name) ?? []).filter((d) => !BURN_USED.has(`${d.run}/${d.tick}`) && splitOf(d.run) === split);
      const anyLow = BURN_DONORS.any.filter((d) => !BURN_USED.has(`${d.run}/${d.tick}`) && splitOf(d.run) === split && (d.y ?? 0) <= -15);
      const donor = sameFoe.find((d) => (d.y ?? 0) <= -15) ?? sameFoe[0] ?? anyLow[0] ?? BURN_DONORS.any.find((d) => splitOf(d.run) === split && !BURN_USED.has(`${d.run}/${d.tick}`));
      if (donor) BURN_USED.add(`${donor.run}/${donor.tick}`);
      if (donor) {
        const stagT = syncThreat({ ...t0, frame: 220, waiting: 0, y: 0, dy: 0 });
        const burnT = syncThreat({ ...t0, frame: donor.frame, waiting: 0, y: donor.y, dy: 0 });
      const arenaA = { ...a, threats: [stagT] };
      const arenaB = { ...a, threats: [burnT] };
      const A = buildStudentAsk(arenaA, a.me.name);
      const B = buildStudentAsk(arenaB, a.me.name);
      if (A.state.threats[0]?.doing === 'staggered' && B.state.threats[0]?.doing === 'burning') {
        const stagBody = sampleOf(stagT, framesFor(stagT.id)?.[220]);
        const burnBody = sampleOf(burnT, framesFor(burnT.id)?.[burnT.frame]);
        const burnItr = (framesFor(burnT.id)?.[burnT.frame]?.itr ?? []).filter((h) => (h.injury ?? 0) > 0);
        const candidates = Object.keys(A.options).filter((k) => {
          if (!(k in B.options) || k === 'rush_attack' || k === 'run_in') return false;
          // Melee only (12-11): the family rules out melee strikes against a
          // burning foe. Ranged shots and shields (special_super_arrow,
          // special_energy_shield, ...) are never ruled out here (shields
        // carry kind melee, e.g. John's energy_shield, so they need the ban).
          const m = moveForOptionKey(profile, k);
          if (!m || m.kind !== 'melee' || m.needsWeapon || m.shield) return false;
          const parts = combatMove(k, arenaA, profile);
          return parts?.some((part) => part.samples.length);
        });
        const ruledOut = candidates.filter((k) => {
          const parts = combatMove(k, arenaA, profile) ?? [];
          const hitsA = stagBody && parts.some((p) => p.samples.some((s) => fighterHit(s, stagBody)));
          const hitsB = burnBody && parts.some((p) => p.samples.some((s) => fighterHit(s, burnBody)));
          if (!hitsA) recordDrop('burning_enemy_melee', 'staggered_contact_not_confirmed');
          else if (hitsB) recordDrop('burning_enemy_melee', 'burning_no_contact_not_proven');
          return hitsA && !hitsB;
        });
        if (ruledOut.length) {
          const check = auditPair('burning_enemy_melee', A, B, ruledOut, profile);
          if (check.ok) {
            recordCollected(split, 'burning_enemy_melee', info.run, tick, {
              family: 'burning_enemy_melee', id, run: info.run, names,
              ruled_out: ruledOut, bad_side: 'B',
              verification: 'frame_simulator',
              evidence: {
                base: { run: info.run, tick, foe: t0.name },
                burning_arc: { run: donor.run, tick: donor.tick, foe: donor.foeName, frame: donor.frame, y: donor.y },
                contact_A: 'simulated strike touches the staggered body',
                contact_B: burnItr.length
                  ? `no simulated strike sample touches the burning body; its active hitbox (${burnItr.map((h) => `${h.injury} dmg, effect ${h.effect}`).join('; ')}) burns us back`
                  : 'no simulated strike sample touches the burning body',
              },
              why: `Real ${t0.name} at distance ${Math.round(t0.gap)}. In A (staggered, frame 220), strikes [${ruledOut.join(', ')}] connect cleanly; in B (burning, state 18 frame ${donor.frame} at height ${donor.y}, as in ${donor.run}/${donor.tick}), the same strikes skip the low body and its burn hitbox burns us back (balls stay legal).`,
              A, B, diff: check.diff,
            }, prioBase, { source });
          }
        }
      }
      }
    }

    if (split === 'dev' && t0.id === 6 && myStand && !a.held
        && t0.onScreen !== false && t0.aligned && !unhittable(t0)
        && (tDoing === 'neutral' || tDoing === 'walking' || tDoing === 'running')
        && t0.gap <= 140 && cleanLane
        && canCollect('dev', 'louis_passive_armour', info.run, tick, 20)) {
      const gA = (varIdx % 2);
      const gB = 5 + (varIdx % 12);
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

    // Real evidence only: A is a real moment with a real hostile normal ball
    // owned by the foe; B keeps the same foe and geometry but the ball is a
    // real piercing/breaker ball owned by that same foe, from a donor moment
    // (foe on screen or off: the swing is proven by the simulator, not the
    // camera). Contact is proven per side: the reflecting swing sends the normal ball
    // back in A, and the simulator proves no meeting with the strong ball in B.
    if (source === 'arena' && REFLECT_FIGHTERS.has(a.me.name) && myStand && !a.held
        && t0.aligned && !unhittable(t0)
        && (a.walls || []).every((w) => !w.field)
        && canCollect(split, 'reflect_special_vs_strong_ball', info.run, tick, 20)) {
      const live = [...(a.energy ?? []), ...(a.flying ?? []), ...(a.ownEnergy ?? [])];
      const ours = live.filter((o) => o.group === a.me.team);
      const theirs = live.filter((o) => isRealInboundBall(o, t0))
        .sort((p, q) => p.gap - q.gap);
      const baseBall = ours.length === 0 && theirs.length >= 1 && ballClsOf(theirs[0]) === 'normal'
        && (theirs[0].zGap ?? 99) <= 16 && theirs[0].infront && theirs[0].gap >= 60 ? theirs[0] : null;
      if (!baseBall && theirs.length) recordDrop('reflect_special_vs_strong_ball', 'no_base_ball');
      const foeDonors = (DONORS.strongByFoe.get(t0.name) ?? []).filter((d) => splitOf(d.run) === split);
      const bySpeed = (list) => [...list].sort((x, y) => Math.abs(x.ball.speed - baseBall.speed) - Math.abs(y.ball.speed - baseBall.speed));
      const donors = foeDonors.filter((d) => d.meName === a.me.name);
      const donor = baseBall ? takeDonorInSplit(bySpeed(donors.length ? donors : foeDonors), info.run) : null;
      if (baseBall && !donor) recordDrop('reflect_special_vs_strong_ball', `no_donor_for_foe:fwd:${t0.name}`);
      if (baseBall && donor) {
        const bB = {
          ...baseBall, id: donor.ball.id, name: donor.ball.name, frame: donor.ball.frame,
          speed: donor.ball.speed, pace: donor.ball.speed,
        };
        const meFace = { ...a.me, facing: faceThreat };
        const tSame = syncThreat({ ...t0, frame: 0, waiting: 0, infront: true });
        const swapBall = (list) => swapProjectile(list, baseBall, bB);
        const arenaA = { ...a, me: meFace, threats: [tSame], answerTicks: 2 };
        const arenaB = { ...a, me: meFace, threats: [tSame], answerTicks: 2, energy: swapBall(a.energy), flying: swapBall(a.flying), ownEnergy: swapBall(a.ownEnergy) };
        const A = buildStudentAsk(arenaA, a.me.name);
        const B = buildStudentAsk(arenaB, a.me.name);
        const candidates = Object.keys(A.options).filter((k) => {
          if (!(k in B.options)) return false;
          const m = moveForOptionKey(profile, k);
          if (!isReflectingMeleeSpecial(m)) return false;
          const affordable = (m.mp ?? 0) <= a.me.mp || !!m.allowedWhenShort;
          if (!affordable) return false;
          // No static reach or timing check on the ball: an inbound ball comes
          // to us, so the frame simulator decides the meeting per candidate.
          // (A keysTicks+hitT<eta prefilter was stricter than the sim and
          // dropped meetings the simulator confirms, 12-11.)
          return true;
        });
        if (!candidates.length) recordDrop('reflect_special_vs_strong_ball', 'no_reflect_candidates');
        const sub = (opts, ks) => Object.fromEntries(ks.map((k) => [k, opts[k]]));
        const outA = engineTargets(arenaA, profile, sub(A.options, candidates), []);
        const outB = engineTargets(arenaB, profile, sub(B.options, candidates), []);
        const clsB = ballClsOf(bB);
        const ruledOut = candidates.filter((k) => {
          const vA = outA[k]?.values, vB = outB[k]?.values;
          const aOk = vA?.meet_theirs === 'sent_back' || vA?.meet_theirs === 'stops';
          if (!aOk) { recordDrop('reflect_special_vs_strong_ball', 'a_no_meeting_in_sim'); return false; }
          const bRules = outB[k]?.rules ?? [];
        const ok = vB?.meet_ours === 'no_meeting' && bRules.includes('M1');
          if (!ok) { recordDrop('reflect_special_vs_strong_ball', !vB ? 'b_no_meeting_in_sim' : 'b_reflect_not_confirmed'); }
          return ok;
        });
        if (ruledOut.length && (A.state.danger?.[0]?.what === 'a normal ball' || A.state.danger?.[0]?.what?.startsWith('a normal ball '))
            && (B.state.danger?.[0]?.what === 'a piercing ball' || B.state.danger?.[0]?.what?.startsWith('a piercing ball ')
              || B.state.danger?.[0]?.what === 'a ball-breaker' || B.state.danger?.[0]?.what?.startsWith('a ball-breaker '))) {
          const check = auditPair('reflect_special_vs_strong_ball', A, B, ruledOut, profile);
          if (check.ok) {
            recordCollected(split, 'reflect_special_vs_strong_ball', info.run, tick, {
              family: 'reflect_special_vs_strong_ball', id, run: info.run, names,
              ruled_out: ruledOut, bad_side: 'B',
              verification: 'frame_simulator',
              evidence: {
                A: { run: info.run, tick, foe: t0.name, ball: { id: baseBall.id, name: baseBall.name, frame: baseBall.frame }, owner: t0.name, meet: Object.fromEntries(ruledOut.map((k) => [k, outA[k].values])) },
                B: { run: donor.run, tick: donor.tick, foe: donor.foeName, ball: { id: donor.ball.id, name: donor.ball.name, frame: donor.ball.frame }, owner: donor.foeName, meet: Object.fromEntries(ruledOut.map((k) => [k, outB[k].values])), rules: Object.fromEntries(ruledOut.map((k) => [k, outB[k]?.rules])) },
              },
              why: `Real inbound normal ball at ${Math.round(baseBall.gap)} owned by real foe ${t0.name} (A); same foe and geometry with that foe's real ${clsB} ball ${donor.ball.name} from ${donor.run}/${donor.tick} (B). The simulator meets reflecting swing(s) [${ruledOut.join(', ')}] with each: sent back in A, no meeting in B (it hits through).`,
              A, B, diff: check.diff,
            }, prioBase, { source });
          }
        }
      }
    }

    // Reverse direction: B is a real moment with the foe's real piercing or
    // breaker ball inbound; A keeps the same foe and geometry but the ball is
    // that foe's real normal ball from a same-split donor moment at the base
    // position (foe on screen or off, as above). Same simulator proof (sent back in A, no meeting in B).
    if (source === 'arena' && REFLECT_FIGHTERS.has(a.me.name) && myStand && !a.held
        && t0.aligned && !unhittable(t0)
        && (a.walls || []).every((w) => !w.field)
        && canCollect(split, 'reflect_special_vs_strong_ball', info.run, tick, 20)) {
      const live = [...(a.energy ?? []), ...(a.flying ?? []), ...(a.ownEnergy ?? [])];
      const ours = live.filter((o) => o.group === a.me.team);
      const theirs = live.filter((o) => isRealInboundBall(o, t0))
        .sort((p, q) => p.gap - q.gap);
      const cls0 = theirs.length ? ballClsOf(theirs[0]) : null;
      const baseBall = ours.length === 0 && theirs.length >= 1 && (cls0 === 'piercing' || cls0 === 'breaker')
        && (theirs[0].zGap ?? 99) <= 16 && theirs[0].infront && theirs[0].gap >= 60 ? theirs[0] : null;
      const foeNormals = ((DONORS.normalByFoe.get(t0.name) ?? []).filter((d) => splitOf(d.run) === split));
      const bySpeedN = (list) => [...list].sort((x, y) => Math.abs(x.ball.speed - baseBall.speed) - Math.abs(y.ball.speed - baseBall.speed));
      const donor = baseBall ? takeDonorInSplit(bySpeedN(foeNormals), info.run) : null;
      if (baseBall && !donor) recordDrop('reflect_special_vs_strong_ball', `no_donor_for_foe:rev:${t0.name}`);
      if (baseBall && donor) {
        const bA = {
          ...baseBall, id: donor.ball.id, name: donor.ball.name, frame: donor.ball.frame,
          speed: donor.ball.speed, pace: donor.ball.speed,
        };
        const meFace = { ...a.me, facing: faceThreat };
        const tSame = syncThreat({ ...t0, frame: 0, waiting: 0, infront: true });
        const swapBall = (list) => swapProjectile(list, baseBall, bA);
        const arenaA = { ...a, me: meFace, threats: [tSame], answerTicks: 2, energy: swapBall(a.energy), flying: swapBall(a.flying), ownEnergy: swapBall(a.ownEnergy) };
        const arenaB = { ...a, me: meFace, threats: [tSame], answerTicks: 2 };
        const A = buildStudentAsk(arenaA, a.me.name);
        const B = buildStudentAsk(arenaB, a.me.name);
        const candidates = Object.keys(A.options).filter((k) => {
          if (!(k in B.options)) return false;
          const m = moveForOptionKey(profile, k);
          if (!isReflectingMeleeSpecial(m)) return false;
          const affordable = (m.mp ?? 0) <= a.me.mp || !!m.allowedWhenShort;
          if (!affordable) return false;
          // No static reach or timing check on the ball: an inbound ball comes
          // to us, so the frame simulator decides the meeting per candidate.
          // (A keysTicks+hitT<eta prefilter was stricter than the sim and
          // dropped meetings the simulator confirms, 12-11.)
          return true;
        });
        if (!candidates.length) recordDrop('reflect_special_vs_strong_ball', 'no_reflect_candidates');
        const sub = (opts, ks) => Object.fromEntries(ks.map((k) => [k, opts[k]]));
        const outA = engineTargets(arenaA, profile, sub(A.options, candidates), []);
        const outB = engineTargets(arenaB, profile, sub(B.options, candidates), []);
        const ruledOut = candidates.filter((k) => {
          const vA = outA[k]?.values, vB = outB[k]?.values;
          const aOk = vA?.meet_theirs === 'sent_back' || vA?.meet_theirs === 'stops';
          if (!aOk) { recordDrop('reflect_special_vs_strong_ball', 'a_no_meeting_in_sim'); return false; }
          const bRules = outB[k]?.rules ?? [];
        const ok = vB?.meet_ours === 'no_meeting' && bRules.includes('M1');
          if (!ok) { recordDrop('reflect_special_vs_strong_ball', !vB ? 'b_no_meeting_in_sim' : 'b_reflect_not_confirmed'); }
          return ok;
        });
        if (ruledOut.length && (A.state.danger?.[0]?.what === 'a normal ball' || A.state.danger?.[0]?.what?.startsWith('a normal ball '))
            && (B.state.danger?.[0]?.what === 'a piercing ball' || B.state.danger?.[0]?.what?.startsWith('a piercing ball ')
              || B.state.danger?.[0]?.what === 'a ball-breaker' || B.state.danger?.[0]?.what?.startsWith('a ball-breaker '))) {
          const check = auditPair('reflect_special_vs_strong_ball', A, B, ruledOut, profile);
          if (check.ok) {
            recordCollected(split, 'reflect_special_vs_strong_ball', info.run, tick, {
              family: 'reflect_special_vs_strong_ball', id, run: info.run, names,
              ruled_out: ruledOut, bad_side: 'B',
              verification: 'frame_simulator',
              evidence: {
                A: { run: donor.run, tick: donor.tick, foe: t0.name, ball: { id: donor.ball.id, name: donor.ball.name, frame: donor.ball.frame }, owner: t0.name, meet: Object.fromEntries(ruledOut.map((k) => [k, outA[k].values])) },
                B: { run: info.run, tick, foe: t0.name, ball: { id: baseBall.id, name: baseBall.name, frame: baseBall.frame }, owner: t0.name, meet: Object.fromEntries(ruledOut.map((k) => [k, outB[k].values])), rules: Object.fromEntries(ruledOut.map((k) => [k, outB[k]?.rules])) },
              },
              why: `Real inbound ${cls0} ball at ${Math.round(baseBall.gap)} owned by real foe ${t0.name} (B); same foe and geometry with that foe's real normal ball ${donor.ball.name} from ${donor.run}/${donor.tick} (A). The simulator meets reflecting swing(s) [${ruledOut.join(', ')}] with each: sent back in A, no meeting in B (it hits through).`,
              A, B, diff: check.diff,
            }, prioBase, { source });
          }
        }
      }
    }
  }
}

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

const usedTrainRuns = new Set(trainOutRows.map((r) => r.run));
const usedDevRuns = new Set(devOutRows.map((r) => r.run));

const overlapTrainDev = [...usedTrainRuns].filter((r) => usedDevRuns.has(r));
const overlapTrainTest = [...usedTrainRuns].filter((r) => testRuns.has(r));
const overlapDevTest = [...usedDevRuns].filter((r) => testRuns.has(r));
const overlapTrainBaseDev = [...usedTrainRuns].filter((r) => baseDevRuns.has(r));
const overlapTrainProjectileDev = [...usedTrainRuns].filter((r) => projectileDevRuns.has(r));
const overlapDevBaseDev = HAS_SPLIT ? [] : [...usedDevRuns].filter((r) => baseDevRuns.has(r));
const overlapDevBaseTrain = [...usedDevRuns].filter((r) => baseTrainRuns.has(r));
const overlapDevProjectileDev = HAS_SPLIT ? [] : [...usedDevRuns].filter((r) => projectileDevRuns.has(r));
const overlapDevProjectileTrain = [...usedDevRuns].filter((r) => projectileTrainRuns.has(r));
const overlapDevPriorSplits = [...usedDevRuns].filter((r) => priorSplitRuns.has(r));
const trainAfterCutoff = HAS_SPLIT ? [] : [...usedTrainRuns].filter((r) => r >= TRAIN_CUTOFF);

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
    || overlapTrainBaseDev.length || overlapTrainProjectileDev.length
    || overlapDevBaseDev.length || overlapDevBaseTrain.length
    || overlapDevProjectileDev.length || overlapDevProjectileTrain.length
    || overlapDevPriorSplits.length
    || trainAfterCutoff.length || perRunCapViolations.length || heldOutInTrain || devHeldOutMissingFlag || nonTaughtViolations) {
  console.error('INTEGRITY CHECK FAILED:', JSON.stringify({
    overlapTrainDev, overlapTrainTest, overlapDevTest,
    overlapTrainBaseDev, overlapTrainProjectileDev,
    overlapDevBaseDev, overlapDevBaseTrain, overlapDevProjectileDev, overlapDevProjectileTrain, overlapDevPriorSplits,
    trainAfterCutoff, perRunCapViolations, heldOutInTrain, devHeldOutMissingFlag, nonTaughtViolations,
  }, null, 2));
  process.exit(1);
}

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
    funnel: {
      train: { ...{ entered: 0, considered: 0, pooled: 0, drops: {} }, ...(funnels.train[fam] ?? {}), kept: selected.train[fam].length },
      dev: { ...{ entered: 0, considered: 0, pooled: 0, drops: {} }, ...(funnels.dev[fam] ?? {}), kept: selected.dev[fam].length },
    },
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
    baseDevDistinctRuns: baseDevRuns.size,
    baseTrainDistinctRuns: baseTrainRuns.size,
    projectileDevDistinctRuns: projectileDevRuns.size,
    projectileTrainDistinctRuns: projectileTrainRuns.size,
    scannedRuns,
    scannedTicks,
    totalDroppedByAudit: Object.values(auditDrops).reduce((s, x) => s + x.dropped, 0),
  },
  overlapChecks: {
    train_x_dev: overlapTrainDev.length,
    train_x_test: overlapTrainTest.length,
    dev_x_test: overlapDevTest.length,
    train_x_base_dev: overlapTrainBaseDev.length,
    train_x_projectile_dev: overlapTrainProjectileDev.length,
    dev_x_base_dev: overlapDevBaseDev.length,
    dev_x_base_train: overlapDevBaseTrain.length,
    dev_x_projectile_dev: overlapDevProjectileDev.length,
    dev_x_projectile_train: overlapDevProjectileTrain.length,
    dev_x_prior_splits: overlapDevPriorSplits.length,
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

writeFileSync(`${OUT_DIR}/report-flips-elements.json`, JSON.stringify(report, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(report, null, 2));
