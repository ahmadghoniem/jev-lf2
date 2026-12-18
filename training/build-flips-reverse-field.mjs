// Reverse-case + field pair families from the lf2-final-review round-4 table
// (rows 5, 7, 8a, 8b, 8c). One builder, no edits to existing files.
//
// Families:
//   thrown_weapon_vs_strong_ball  (row 5)  our thrown arrow/star into an inbound
//                                          piercing/breaker: weapon falls, ball
//                                          goes on (W4+B2). A: clear path, or a
//                                          normal ball (both stop, W4).
//   thrown_weapon_into_strike     (row 5)  our thrown weapon into a live enemy
//                                          melee strike: weapon knocked down
//                                          (W6+T3). A: the foe standing.
//   shot_into_fire_run            (row 7)  supersedes normal_ball_into_fire_run:
//                                          normal balls AND thrown weapons die
//                                          in the fire run (R4/B3, R4/W3);
//                                          piercing/breaker land (R3).
//   field_blocks_shot             (8a+8c)  John's standing field on our line:
//                                          every shot fails by id (normal ball
//                                          and disk come back F1/B5, Deep 203 /
//                                          super arrow 208 vanish, breaker 204
//                                          F2, thrown weapon W5). A: field off
//                                          the line (removed, or John past it).
//   field_cast_too_late           (8b)     we are John: casting the field when
//                                          the ball arrives before it forms is
//                                          too late; with the ball 3+ ticks
//                                          later than the field it works.
//
// Rules honoured: same option names on both sides and every ruled_out name
// among them (train.py flip_recs); train/dev pairs from their own split; at
// most 5 pairs per game per family; no forced games, crazy only; no edits to
// build-flips-knowledge.mjs (its normal_ball_into_fire_run and
// field_returns_normal_ball are superseded by shot_into_fire_run and
// field_blocks_shot — drop the old families at select time, see report).
// Outcomes are decided by object id via meet() (the engine's own table), not
// by class alone. The ice sword (213) is classified a flying weapon by
// objectThing (state 1002 frames 40-45), but Freeze's summon_sword is a
// utility move the frame simulator does not model, so no 213 pairs are built
// (see report "Open questions").
import { drawnStop } from './stop-draw.mjs';
import { fileURLToPath as repoPath } from 'node:url';
const REPO = repoPath(new URL('../', import.meta.url)).split(String.fromCharCode(92)).join('/').replace(/[/]$/, '');
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { markThrown } from './history.mjs';
import { MP_MARGIN } from './pair-margins.mjs';

const H = new URL('../src', import.meta.url).href;
const { offer, studentPolicy } = await import(`${H}/executor/policies.mjs`);
const { semanticState, doing, unhittable, resetFrameMemory } = await import(`${H}/state/arena.mjs`);
const { setMenuFiltersOff, label } = await import(`${H}/state/options.mjs`);
const { studentCopy, TAUGHT, withoutSaid } = await import(`${H}/state/student.mjs`);
const { profileFor, framesFor } = await import(`${H}/lf2data/tables.mjs`);
const { combatMove, sampleOf, contacts, flight } = await import('./engine-targets.mjs');
const { meet } = await import('../src/lf2data/interactions.mjs');
const { ticksToMeet } = await import(`${H}/state/enemykit.mjs`);

const RUNS_DIR = `${REPO}/runs`;
const TEST_CF_PATH = `${REPO}/training/test-moments.jsonl`;
const SPLIT_PATH = process.argv.includes('--split') ? process.argv[process.argv.indexOf('--split') + 1] : null;
const SPLIT = SPLIT_PATH && JSON.parse(readFileSync(SPLIT_PATH, 'utf8'));
const HAS_SPLIT = !!SPLIT;
const RUNS_CAP = (() => {
  const i = process.argv.indexOf('--runs');
  return i >= 0 ? Number(process.argv[i + 1]) : null;
})();
const OUT_DIR = process.env.FLIPS_OUT || process.env.BUILD_DIR || `${REPO}/training/data-t5`;
const TRAIN_OUT = `${OUT_DIR}/flips-train-reverse-field.jsonl`;
const DEV_OUT = `${OUT_DIR}/flips-dev-reverse-field.jsonl`;
const MAX_PER_RUN = 5;

const TARGETS = {
  thrown_weapon_vs_strong_ball: { train: 80, dev: 25 },
  thrown_weapon_into_strike:    { train: 50, dev: 20 },
  shot_into_fire_run:           { train: 100, dev: 25 },
  field_blocks_shot:            { train: 100, dev: 25 },
  field_cast_too_late:          { train: 50, dev: 20 },
};
const FAMILIES = Object.keys(TARGETS);

let rngState = 31337;
const rnd = () => ((rngState = (rngState * 1103515245 + 12345) % 2147483648) / 2147483648);
const shuffle = (arr) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

// A live projectile is logged into several ask lists at once (energy, flying,
// ownEnergy) as separate JSON objects that share one physical slot. A swap or a
// drop that matches by JavaScript identity replaces only the copy the caller
// happens to hold; engine-targets' foeObjects dedups by slot and reads flying
// first, so a stale copy left in another list is the one the engine sees. Match
// by physical slot across every list (chair 12-12).
const sameSlot = (x, y) => {
  if (!x || !y) return false;
  return x.slot != null && y.slot != null ? x.slot === y.slot : x === y;
};
const swapProjectile = (list, from, to) => (list ?? []).map((o) => (sameSlot(o, from) ? to : o));
const dropProjectile = (list, obj) => (list ?? []).filter((o) => !sameSlot(o, obj));

const HELPLESS_SET = new Set(['broken_guard', 'caught', 'frozen', 'drinking', 'throwing', 'casting']);
const VULNERABLE_SET = new Set([...HELPLESS_SET, 'recovering']);
function syncThreat(t) {
  const d = doing(t);
  return { ...t, doing: d, vulnerable: VULNERABLE_SET.has(d), helpless: HELPLESS_SET.has(d) };
}

function moveForOptionKey(profile, key) {
  if (!profile) return null;
  if (key === 'rush_attack' || key === 'shoot') return profile.basicAttack ?? null;
  if (key.startsWith('special_')) {
    return (profile.moves ?? []).find((m) => m.category === 'special' && `special_${label(m)}` === key) ?? null;
  }
  return (profile.moves ?? []).find((m) => m.category !== 'special' && !m.needsWeapon && label(m) === key) ?? null;
}

// What a shot move produces, by object id — never by class alone (owner
// ruling: outcomes are decided by id; ice converts only the seven B6 balls,
// Firen's 210 is B7, Deep's 203 vanishes at the field while a normal ball
// comes back).
const WEAPON_IDS = new Set([201, 202, 213]);
const ICE_BALL_ID = 209, FIREN_BALL_ID = 210, DEEP_BALL_ID = 203, SUPER_ARROW_ID = 208,
  BREAKER_IDS = new Set([204]), DISK_ID = 214;
function ballClassOf(move) {
  if (!move) return null;
  if (move.clash === 'all') return 'breaker';
  if (move.clash === 'shots') return 'piercing';
  if (move.form) return null;
  const spawns = move.spawns ?? [];
  if (spawns.some((id) => WEAPON_IDS.has(id))) return null;
  const fires3000 = spawns.some((id) => {
    const f = framesFor(id);
    const first = f && Object.values(f)[0];
    return first?.state === 3000;
  });
  if (!fires3000) return null;
  return 'normal';
}
function shotThingOf(move) {
  if (!move || move.kind !== 'ranged' || move.form) return null;
  if ((move.spawns ?? []).some((id) => WEAPON_IDS.has(id))) return { kind: 'weapon' };
  const cls = ballClassOf(move);
  return cls ? { kind: 'ball', cls } : null;
}
const isThrownWeaponMove = (m) => !!m && m.kind === 'ranged' && !m.form
  && (m.spawns ?? []).some((id) => WEAPON_IDS.has(id));
const affordable = (m, me) => !m || (m.mp ?? 0) <= me.mp || !!m.allowedWhenShort;

function buildStudentAsk(arena, character, { filtersOff = [] } = {}) {
  setMenuFiltersOff(filtersOff);
  try {
    const profile = profileFor(character);
    resetFrameMemory();
    const a = { ...drawnStop(arena), nearest: arena.threats?.[0]?.gap ?? Infinity };
    const rawOptions = offer(a, profile);
    const policy = studentPolicy({ model: 'flips-reverse-field', audience: 'cloud', readyInMs: () => 0 }, profile);
    const questions = policy.questions(rawOptions, a);
    const teacherState = semanticState({ arena: a, profile });
    const copy = studentCopy({ state: teacherState, questions: { action: questions.action }, arena: a });
    return { state: copy.state, instructions: copy.questions.action.instructions, options: copy.questions.action.criteria };
  } finally {
    setMenuFiltersOff([]);
  }
}

function diffObjectPaths(a, b, prefix = '') {
  const out = [];
  if (JSON.stringify(a) === JSON.stringify(b)) return out;
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) out.push(...diffObjectPaths(a[k], b[k], prefix ? `${prefix}.${k}` : k));
    return out;
  }
  if (Array.isArray(a) && b && Array.isArray(b) && a.length === b.length) {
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
    if (!(k in A.options) || !(k in B.options) || withoutSaid(A.options[k]) !== withoutSaid(B.options[k])) paths.push(`options.${k}`);
  }
  return paths.sort();
}

const auditDrops = Object.fromEntries(FAMILIES.map((f) => [f, { dropped: 0, reasons: {} }]));
const funnels = { train: {}, dev: {} };
let currentSplit = null;
const recordDrop = (fam, reason) => {
  auditDrops[fam].dropped++;
  auditDrops[fam].reasons[reason] = (auditDrops[fam].reasons[reason] ?? 0) + 1;
  if (currentSplit) {
    const f = (funnels[currentSplit][fam] ??= { entered: 0, considered: 0, pooled: 0, drops: {} });
    f.drops[reason] = (f.drops[reason] ?? 0) + 1;
  }
};
const funnel = (split, fam, stage) => {
  const f = (funnels[split][fam] ??= { entered: 0, considered: 0, pooled: 0, drops: {} });
  f[stage] = (f[stage] ?? 0) + 1;
};
function auditPair(fam, A, B, ruledOut, profile, names = null) {
  if (names && String(names.me ?? '').toLowerCase() === String(names.threats?.[0] ?? '').toLowerCase()) {
    recordDrop(fam, 'mirror_match');
    return { ok: false };
  }
  const keysA = Object.keys(A.options);
  const keysB = Object.keys(B.options);
  if (keysA.length !== keysB.length || !keysA.every((k) => k in B.options)) {
    recordDrop(fam, 'option_key_mismatch');
    return { ok: false };
  }
  if (!ruledOut.length) { recordDrop(fam, 'empty_ruled_out'); return { ok: false }; }
  if (!ruledOut.every((k) => k in A.options && k in B.options)) {
    recordDrop(fam, 'ruled_out_missing_from_menu');
    return { ok: false };
  }
  if (ruledOut.length >= keysA.length) { recordDrop(fam, 'no_keep_options_left'); return { ok: false }; }
  if (A.state.threats?.some((t) => 'special_moves' in t) || B.state.threats?.some((t) => 'special_moves' in t)) {
    recordDrop(fam, 'special_moves_leaked');
    return { ok: false };
  }
  const diff = computeAskDiff(A, B);
  const spec = AUDIT_SPEC[fam];
  let missing = (spec.required ?? []).filter((p) => !diff.includes(p));
  if (!missing.length && spec.requiredAny) {
    const okAny = spec.requiredAny.some((req) => req.every((p) => diff.includes(p)));
    if (!okAny) missing = ['requiredAny'];
  }
  const extra = diff.filter((p) => !spec.allowed(p, profile));
  if (missing.length || extra.length) {
    recordDrop(fam, `diff_audit(missing:${missing.join(',')}|extra:${extra.join(',')})`);
    return { ok: false };
  }
  return { ok: true, diff };
}

const AUDIT_SPEC = {
  thrown_weapon_vs_strong_ball: {
    requiredAny: [['state.danger'], ['state.danger[0].what'], ['state.danger[0].arrives_in_ticks'], ['state.danger[1].what'], ['state.danger[1].arrives_in_ticks']],
    allowed: (p) => p.startsWith('state.danger') || p === 'instructions' || p.startsWith('options.'),
    rationale: 'state.danger (the strong ball removed in A, or swapped to a same-split foe-owned normal ball) plus per-ball text. The ball is tracked frame by frame from its own frames (flight); the weapon must meet it before it meets the foe or us, and after our keys. Donor balls only board where their real owner is the foe; outcomes by meet() W4/B2.',
  },
  thrown_weapon_into_strike: {
    required: ['state.threats[0].doing'],
    allowed: (p) => p.startsWith('state.threats[0].') || p === 'instructions' || p.startsWith('options.'),
    rationale: 'state.threats[0].doing (live strike vs standing) and pose text. The live foe chain is walked per tick: the live strike box (kind 0, not flame) must hit the weapon before the weapon hits the fighter. Outcome by meet() W6/T3; the why text names the real frame.',
  },
  shot_into_fire_run: {
    required: ['state.threats[0].doing'],
    allowed: (p) => p.startsWith('state.threats[0].') || p.startsWith('state.own_projectiles') || p === 'instructions' || p.startsWith('options.'),
    rationale: 'state.threats[0].doing (standing vs fire run) and run timing text; state.own_projectiles arrival may shift as a knock-on (the eta of our own in-flight shot is read against the foe, whose frame changed). The run chain is walked per tick: the run-owned fire box (kind-0 effect-2; frames 255-256 have none) must intercept at or before the tick the ball would touch Firen body (R4/T2/T3: a tie is the fire win). Strong-ball reach in B proven before the R3 comparison is claimed.',
  },
  field_blocks_shot: {
    requiredAny: [['state.danger'], ['state.danger[0].what'], ['state.danger[0].gap'], ['state.danger[1].what'], ['state.danger[1].gap'], ['state.threats[0].gap']],
    allowed: (p) => p.startsWith('state.danger') || p.startsWith('state.threats[0].') || p === 'instructions' || p.startsWith('options.'),
    rationale: 'state.danger (field removed in A, or John moved past his field) and reach text. Signed geometry (field on our side, in front, nearer than John), the live kind-9 field box, a freshly cast field (frames 60/61 - the logged wall carries no clock), and field-box contact before John, per shot; per-object F1/B5, F2, W5.',
  },
  field_cast_too_late: {
    requiredAny: [['state.danger[0].arrives_in_ticks'], ['state.danger[1].arrives_in_ticks'], ['state.danger[0].gap'], ['state.danger[1].gap']],
    allowed: (p) => p.startsWith('state.danger') || p === 'instructions' || p.startsWith('options.'),
    rationale: 'state.danger (the same ball moved farther out in A so it arrives after the field forms). The shield cast is simulated: pre-spawn hit on casting John in B, spawned-field interception first in A. Ball position edits only.',
  },
};

const testRuns = (() => {
  try {
    return new Set(readFileSync(TEST_CF_PATH, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l).id.split('/')[0]));
  } catch { return new Set(); }
})();

for (const run of Object.keys(SPLIT?.test ?? {})) testRuns.add(run);
const allRunDirs = readdirSync(RUNS_DIR).filter((d) => /^2026-/.test(d) && !testRuns.has(d)).sort().reverse();
function peekRun(d) {
  const jf = `${RUNS_DIR}/${d}/judgements.jsonl`;
  const mf = `${RUNS_DIR}/${d}/manifest.json`;
  let hasArena = false, me = null, foe = null, assignedMe = null, assignedFoe = null;
  let difficulty = null, policy = null;
  if (existsSync(mf)) {
    try {
      const m = JSON.parse(readFileSync(mf, 'utf8'));
      assignedMe = m.character ?? null; assignedFoe = m.vs ?? null;
      difficulty = m.difficulty ?? null; policy = m.policy ?? m.label ?? null;
      if (m.character) me = m.character;
    } catch {}
  }
  if (existsSync(jf)) {
    let text; try { text = readFileSync(jf, 'utf8').slice(0, 65536); } catch { text = ''; }
    for (const l of text.split('\n')) {
      if (!l) continue;
      let j; try { j = JSON.parse(l); } catch { continue; }
      if (j.arena?.me && j.arena.threats?.length === 1) {
        hasArena = true; me = j.arena.me.name; foe = j.arena.threats[0].name; break;
      }
    }
  }
  if (!hasArena) return null;
  if (!me || !foe || !TAUGHT.has(me) || !TAUGHT.has(foe)) return null;
  if (difficulty !== 'crazy') return null;
  if (String(policy ?? '').toLowerCase() === 'force') return null;
  const isMirrorRun = assignedMe && assignedFoe
    ? assignedMe.toLowerCase() === assignedFoe.toLowerCase()
    : me.toLowerCase() === foe.toLowerCase();
  return { run: d, me, foe, assignedMe, assignedFoe, isMirrorRun };
}
const catalog = [];
for (const d of allRunDirs) { const info = peekRun(d); if (info) catalog.push(info); }

const devRuns = new Set(), trainRuns = new Set();
if (HAS_SPLIT) {
  const val = new Set(SPLIT.val), sealed = new Set(SPLIT.sealed ?? []);
  for (const r of catalog) if (!sealed.has(r.run)) (val.has(r.run) ? devRuns : trainRuns).add(r.run);
} else {
  for (const r of catalog) trainRuns.add(r.run);
}

function loadArenas(info) {
  const out = [];
  const jf = `${RUNS_DIR}/${info.run}/judgements.jsonl`;
  let text; try { text = readFileSync(jf, 'utf8'); } catch { return out; }
  for (const l of text.split('\n')) {
    if (!l) continue;
    let j; try { j = JSON.parse(l); } catch { continue; }
    const a = markThrown(info.run, j.arena, j.tick);
    const t0 = a?.threats?.[0];
    if (!a?.me || !t0 || !a.me.name || !t0.name) continue;
    if (!TAUGHT.has(a.me.name) || !TAUGHT.has(t0.name)) continue;
    if ((a.threats?.length ?? 0) !== 1) continue;
    if ((a.me.hp ?? 0) <= 0 || (t0.hp ?? 0) <= 0) continue;
    out.push({ tick: j.tick, arena: a });
  }
  return out;
}

const pools = { train: Object.fromEntries(FAMILIES.map((f) => [f, []])), dev: Object.fromEntries(FAMILIES.map((f) => [f, []])) };
const lastTickByKey = new Map(), countByKey = new Map();
const MAX_POOL_PER_RUN = 10;
function canCollect(split, fam, run, tick, minGap) {
  funnel(split, fam, 'entered');
  if ((TARGETS[fam][split] ?? 0) === 0) return false;
  if (pools[split][fam].length >= TARGETS[fam][split] * 4) return false;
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
  pools[split][fam].push({ ...row, _tick: tick, _priority: priority, _meta: meta });
}

// Same-split real-ball donors (any taught foe) for the thrown-weapon family's
// normal-ball A side: an inbound hostile normal ball (state 3000 on its own
// frames), never a chaser (215), never ours.
// Donor pools are per split (train/dev): a single global pool fills from the
// newest runs and never reaches dev, which starves the dev side of donor-swap
// pairs (seen in the first full pass: 0 dev for field_cast_too_late).
// Which fighters can shoot an object id (from profile move spawns).
// A donor ball may only appear where its real owner is the enemy.
const SPAWNS_BY_FIGHTER = new Map();
function spawnsOf(name) {
  if (!SPAWNS_BY_FIGHTER.has(name)) {
    const p = profileFor(name), ids = new Set();
    for (const m of (p?.moves ?? [])) for (const s of (m.spawns ?? [])) ids.add(s);
    for (const s of (p?.basicAttack?.spawns ?? [])) ids.add(s);
    SPAWNS_BY_FIGHTER.set(name, ids);
  }
  return SPAWNS_BY_FIGHTER.get(name);
}
const splitOf = (run) => (devRuns.has(run) ? 'dev' : trainRuns.has(run) ? 'train' : null);
const NORMAL_DONORS = { train: [], dev: [] };
{
  const perRun = new Map();
  for (const info of catalog) {
    if (info.isMirrorRun) continue;
    const sp = splitOf(info.run);
    if (!sp) continue;
    let text; try { text = readFileSync(`${RUNS_DIR}/${info.run}/judgements.jsonl`, 'utf8'); } catch { continue; }
    for (const l of text.split('\n')) {
      if (!l) continue;
      let j; try { j = JSON.parse(l); } catch { continue; }
      const a0 = markThrown(info.run, j.arena, j.tick);
      const f0 = a0?.threats?.[0];
      if (!a0?.me || !f0 || !TAUGHT.has(a0.me.name) || !TAUGHT.has(f0.name)) continue;
      if ((a0.threats?.length ?? 0) !== 1) continue;
      for (const o of [...(a0.energy ?? []), ...(a0.flying ?? [])]) {
        if (!o || o.hostile === false) continue;
        if (!o.closing && !o.inFlight) continue;
        if (o.passed || o.carried) continue;
        if (o.group !== f0.team) continue;
        // The donor's real owner must be the foe: only mine balls the foe's
        // own move list can shoot (no ally's ball borrowed under the foe's
        // name in team games).
        if (!spawnsOf(f0.name).has(o.id)) continue;
        if (o.id === 215) continue;
        // Not balls: 200 John's field object, 211 Firen's flame, and the
        // strong balls (204/208/214) on transitional 3000 frames.
        if (o.id === 200 || o.id === 211 || o.id === 204 || o.id === 208 || o.id === 214) continue;
        if (framesFor(o.id)?.[o.frame]?.state !== 3000) continue;
        const k = `${info.run}:normal`;
        if ((perRun.get(k) ?? 0) >= 8) continue;
        perRun.set(k, (perRun.get(k) ?? 0) + 1);
        if (NORMAL_DONORS[sp].length < 400) NORMAL_DONORS[sp].push({ run: info.run, tick: j.tick, foe: f0.name, ball: { id: o.id, name: o.name, frame: o.frame, speed: o.speed ?? 7, pace: o.pace ?? o.speed ?? 7 } });
      }
      if (NORMAL_DONORS[sp].length >= 400) break;
    }
    if (NORMAL_DONORS.train.length >= 400 && NORMAL_DONORS.dev.length >= 400) break;
  }
}
const NORMAL_USED = new Set();
const peekNormal = (run, foe = null) => {
  const want = splitOf(run);
  if (!want) return null;
  return NORMAL_DONORS[want].find((d) => !NORMAL_USED.has(`${d.run}/${d.tick}`) && (!foe || d.foe === foe)) ?? null;
};
const markNormal = (d) => NORMAL_USED.add(`${d.run}/${d.tick}`);

// Same-split strong-ball donors (a live hostile piercing/breaker ball at a
// strong-class frame, ids like 204/208/214) for the thrown-weapon family's
// donor-swap B side. 212 (Freeze's icicle) is excluded: its only 3005 frames
// have no hit or body box, so they cannot meet anything (engine-proofs S1) —
// it is not a breaker in play.
const STRONG_DONORS = { train: [], dev: [] };
{
  const perRun = new Map();
  for (const info of catalog) {
    if (info.isMirrorRun) continue;
    const sp = splitOf(info.run);
    if (!sp) continue;
    let text; try { text = readFileSync(`${RUNS_DIR}/${info.run}/judgements.jsonl`, 'utf8'); } catch { continue; }
    for (const l of text.split('\n')) {
      if (!l) continue;
      let j; try { j = JSON.parse(l); } catch { continue; }
      const a0 = markThrown(info.run, j.arena, j.tick);
      const f0 = a0?.threats?.[0];
      if (!a0?.me || !f0 || !TAUGHT.has(a0.me.name) || !TAUGHT.has(f0.name)) continue;
      if ((a0.threats?.length ?? 0) !== 1) continue;
      for (const o of [...(a0.energy ?? []), ...(a0.flying ?? [])]) {
        if (!o || o.hostile === false) continue;
        if (!o.closing && !o.inFlight) continue;
        if (o.passed || o.carried) continue;
        if (o.group !== f0.team) continue;
        // Same owner rule as the normal pool (comment above).
        if (!spawnsOf(f0.name).has(o.id)) continue;
        if (o.id === 212) continue;
        const s = framesFor(o.id)?.[o.frame]?.state;
        if (s !== 3005 && s !== 3006) continue;
        const k = `${info.run}:strong`;
        if ((perRun.get(k) ?? 0) >= 8) continue;
        perRun.set(k, (perRun.get(k) ?? 0) + 1);
        if (STRONG_DONORS[sp].length < 400) STRONG_DONORS[sp].push({ run: info.run, tick: j.tick, foe: f0.name, ball: { id: o.id, name: o.name, frame: o.frame, speed: o.speed ?? 7, pace: o.pace ?? o.speed ?? 7 } });
      }
      if (STRONG_DONORS[sp].length >= 400) break;
    }
    if (STRONG_DONORS.train.length >= 400 && STRONG_DONORS.dev.length >= 400) break;
  }
}
const STRONG_USED = new Set();
const peekStrong = (run, foe = null) => {
  const want = splitOf(run);
  if (!want) return null;
  return STRONG_DONORS[want].find((d) => !STRONG_USED.has(`${d.run}/${d.tick}`) && (!foe || d.foe === foe)) ?? null;
};
const markStrong = (d) => STRONG_USED.add(`${d.run}/${d.tick}`);

const ballClsOf = (o) => {
  const s = framesFor(o.id)?.[o.frame]?.state;
  return s === 3006 ? 'piercing' : s === 3005 ? 'breaker' : s === 3000 ? 'normal' : null;
};

// Contact helpers (same standard as build-flips-knowledge.mjs): either-way box
// contact between two samples.
const touchesBothWays = (s, t) => contacts(s, t).length > 0 || contacts(t, s).length > 0;

// Frame-by-frame ball track from the ball's OWN frames (chair 12-11: never
// a frozen frame at constant speed). flight() walks the object's frame
// chain (its dvx and hitbox fronts); the tracked pace only seeds frames
// without dvx. Ticks count from now, matching combatMove sample ticks.
function ballTrack(o) {
  const dir = o.facing === 'right' ? 1 : o.facing === 'left' ? -1 : null;
  if (!dir || !Number.isFinite(o.x)) return [];
  const fr = framesFor(o.id)?.[o.frame];
  let seed = Math.abs(fr?.dvx ?? NaN);
  if (!Number.isFinite(seed) || seed <= 0 || seed >= 500) seed = Math.abs(o.speed ?? o.pace ?? 7);
  const out = flight({ id: o.id, frame: o.frame, x: o.x, y: o.y ?? 0, z: o.z ?? 0, dir, speed: seed }, 0);
  const byTick = new Map();
  for (const s of out) if (!byTick.has(s.tick)) byTick.set(s.tick, s);
  return [...byTick.values()].sort((a, b) => a.tick - b.tick);
}
// Live foe track: per-tick samples walking the foe's own frame chain from
// its current frame+waiting (dvx moves it, like flight). Ticks from now.
function foeTrack(t, n = 120) {
  const frames = framesFor(t.id);
  const dir = t.facing === 'right' ? 1 : t.facing === 'left' ? -1 : null;
  if (!frames || !dir || !Number.isFinite(t.x)) return [];
  let at = t.frame, waited = t.waiting ?? 0, x = t.x;
  const y = t.y ?? 0, z = t.z ?? 0;
  const out = [];
  for (let k = 0; k <= n; k++) {
    const f = frames[at];
    if (!f) break;
    const s = sampleOf({ id: t.id, x, y, z, facing: t.facing }, f, dir);
    if (!s) break;
    out.push({ ...s, tick: k });
    if (f.dvx && Math.abs(f.dvx) < 500) x += dir * Math.abs(f.dvx);
    if (++waited > (f.wait ?? 0)) {
      waited = 0;
      if (!f.next || f.next === 1000 || f.next <= 0 || f.next >= 999 || !frames[f.next]) break;
      at = f.next;
    }
  }
  return out;
}
// A hit-box set (fire boxes, a field box) as a pseudo-body target: contact
// iff the hitter's live itr touches one of these boxes. Lets the proof tell
// fire/field interception apart from a body touch (balls carry itr but no
// bdy, so the reverse direction would be blind).
function asBodyTarget(sample, boxes) {
  const f = sample.frame;
  return { ...sample, frame: { ...f, itr: [], bdy: (boxes ?? []).map((b) => ({ ...b })) } };
}
// A donor ball's game-rule speed is its own frame dvx (the tracked pace
// spikes on hit-stop/teleports); fallback to the tracked pace.
const donorSpeed = (d) => {
  const v = Math.abs(framesFor(d.ball.id)?.[d.ball.frame]?.dvx ?? NaN);
  return (Number.isFinite(v) && v > 0 && v < 500) ? v : Math.abs(d.ball.speed ?? d.ball.pace ?? 7);
};
// Our thrown weapon must meet the inbound ball at the same tick (both move:
// the weapon's flight samples and the ball's frame-chain track are both
// tick-indexed from now), before the weapon reaches the foe's body and
// before the ball reaches ours — and after our keys could have launched it.
function meetsInboundBeforeFoe(parts, ballSamples, foeSamples, usBody, keysTicks) {
  const samples = (parts ?? []).flatMap((p) => p.samples);
  if (!samples.length || !ballSamples.length) return { ok: false, reason: 'ball_meeting_not_proven' };
  const ballAt = new Map(ballSamples.map((s) => [s.tick, s]));
  const foeAt = new Map((foeSamples ?? []).map((s) => [s.tick, s]));
  let tMeet = null, tFoe = null, tUs = null;
  for (const s of samples) {
    const b = ballAt.get(s.tick);
    if (b && touchesBothWays(s, b) && tMeet == null) tMeet = s.tick;
    const f = foeAt.get(s.tick);
    if (f && contacts(s, asBodyTarget(f, f.frame.bdy ?? [])).length > 0 && tFoe == null) tFoe = s.tick;
    if (tMeet != null && tFoe != null) break;
  }
  if (usBody) {
    for (const b of ballSamples) {
      if (touchesBothWays(b, usBody)) { tUs = b.tick; break; }
    }
  }
  if (tMeet == null) return { ok: false, reason: 'ball_meeting_not_proven' };
  if (tFoe != null && tFoe <= tMeet) return { ok: false, reason: 'weapon_hits_foe_first' };
  if (tUs != null && tUs <= tMeet) return { ok: false, reason: 'ball_hits_us_first' };
  if (tUs != null && tUs <= keysTicks) return { ok: false, reason: 'ball_arrives_before_keys' };
  return { ok: true, tick: tMeet, tUs };
}

const splitOfRun = (run) => (devRuns.has(run) ? 'dev' : trainRuns.has(run) ? 'train' : null);
const orderedCatalog = [...catalog].sort((a, b) => b.run.localeCompare(a.run));
const runCatalog = RUNS_CAP ? orderedCatalog.slice(0, RUNS_CAP) : orderedCatalog;

let scannedRuns = { train: 0, dev: 0 }, scannedTicks = 0;

for (const info of runCatalog) {
  const split = splitOfRun(info.run);
  if (!split) continue;
  currentSplit = split;
  if (info.isMirrorRun) continue;
  const frames = loadArenas(info);
  if (!frames.length) continue;
  scannedRuns[split]++;
  for (const { tick, arena: a } of frames) {
    scannedTicks++;
    const t0 = a.threats[0];
    const profile = profileFor(a.me.name);
    if (!profile || !profileFor(t0.name)) continue;
    const myDoing = doing(a.me);
    const myStand = myDoing === 'neutral' || myDoing === 'walking';
    const tDoing = doing(t0);
    const names = { me: a.me.name, threats: [t0.name] };
    const id = `${info.run}/${tick}`;
    const sign = t0.dx >= 0 ? 1 : -1;
    const live = [...(a.energy ?? []), ...(a.flying ?? [])];
    const inbound = (o) => o && o.hostile !== false && (o.closing || o.inFlight) && !o.passed
      && !o.carried && o.group != null && o.group !== a.me.team;

    // 1a. thrown_weapon_vs_strong_ball (row 5): our thrown arrow/star meets
    // an inbound piercing/breaker on our lane: the weapon falls (W4) and the
    // ball goes on (B2). Three B sources, strongest first: the real strong
    // ball; the real inbound ball swapped to a same-split strong-ball donor
    // (204/208/214 at a strong-class frame); or, when no ball is in flight
    // at all, a same-split strong donor injected on our lane between us and
    // the foe. A: the same throw with the ball removed (clear path, it
    // lands), or against the normal ball (both stop, W4 — threat ends).
    // Outcomes by meet(); the meeting is time-aligned and proven by the
    // frame simulator. 212 is never a strong ball here (engine-proofs S1:
    // its 3005 frames have no boxes and can meet nothing). Donors are
    // consumed only when a pair actually pools.
    if (myStand && !a.held && t0.onScreen !== false && t0.aligned && t0.infront !== false && !unhittable(t0)
        && (profile.moves ?? []).some((m) => isThrownWeaponMove(m))
        && canCollect(split, 'thrown_weapon_vs_strong_ball', info.run, tick, 20)) {
      // The ball must be the foe's own: a donor ball only boards where its
      // real owner is the enemy (no John's disk against Rudolf), and a real
      // ball in flight must be one the foe's move list can shoot.
      const ballGates = (o) => inbound(o) && (o.gap ?? 999) >= 40 && (o.gap ?? 999) <= 380
        && (o.zGap ?? 99) <= 16 && o.infront !== false && spawnsOf(t0.name).has(o.id);
      const strongCls = (o) => (o.id === 212 ? null : ballClsOf(o));
      const swapIn = (list, from, to) => swapProjectile(list, from, to);
      const dropObj = (list, obj) => dropProjectile(list, obj);

      // Shared pair builder: B carries strongObj; A1 drops origin (clear
      // path, the throw lands on the foe). Returns { B, ruledOut, clsWord }
      // when A1 pooled, so A variant 2 can reuse them.
      // Shared proof: B carries strongObj; A1 drops origin (clear path, the
      // throw lands on the foe). Returns the built row data WITHOUT
      // recording, so the caller records A1 or the A2 normal-ball contrast
      // (one row per moment; A2 preferred when valid — the old code recorded
      // A1 first and A2 exited on that id, so the normal-ball route could
      // never execute).
      const proveA1 = (arenaB, strongObj, origin, modeTag, modeMeta) => {
        const B = buildStudentAsk(arenaB, a.me.name);
        const throwKeys = Object.keys(B.options)
          .filter((k) => {
            const m = moveForOptionKey(profile, k);
            return isThrownWeaponMove(m) && affordable(m, a.me);
          });
        if (!throwKeys.length) { recordDrop('thrown_weapon_vs_strong_ball', 'no_throw_options'); return null; }
        const meetTicks = {};
        const foeSamples = foeTrack(t0);
        if (!foeSamples.length) { recordDrop('thrown_weapon_vs_strong_ball', 'foe_track_failed'); return null; }
        const usBody = sampleOf(a.me, framesFor(a.me.id)?.[a.me.frame]);
        const ballSamples = ballTrack(strongObj);
        const keysTicks = a.answerTicks ?? 10;
        const foeBody = sampleOf(t0, framesFor(t0.id)?.[t0.frame]);
        const ruledOut = throwKeys.filter((k) => {
          const res = meet({ kind: 'weapon' }, { kind: 'ball', cls: strongCls(strongObj), id: strongObj.id });
          if (!(res.ours === 'stops' && res.rules.includes('W4') && res.rules.includes('B2'))) {
            recordDrop('thrown_weapon_vs_strong_ball', 'strong_meet_not_confirmed'); return false;
          }
          const bparts = combatMove(k, arenaB, profile);
          const m = meetsInboundBeforeFoe(bparts, ballSamples, foeSamples, usBody, keysTicks);
          if (!m.ok) { recordDrop('thrown_weapon_vs_strong_ball', m.reason); return false; }
          meetTicks[k] = m.tick;
          return true;
        });
        if (!ruledOut.length) return null;
        const clsWord = strongCls(strongObj);
        const arenaA1 = { ...a, energy: dropObj(a.energy, origin), flying: dropObj(a.flying, origin) };
        const A1 = buildStudentAsk(arenaA1, a.me.name);
        const reachA1 = foeBody ? ruledOut.every((k) => {
          const parts = combatMove(k, arenaA1, profile) ?? [];
          return parts.some((p) => p.samples.some((s) => contacts(s, foeBody).length > 0));
        }) : false;
        if (!reachA1) { recordDrop('thrown_weapon_vs_strong_ball', 'clear_path_reach_not_confirmed'); return null; }
        const check = auditPair('thrown_weapon_vs_strong_ball', A1, B, ruledOut, profile, names);
        if (!check.ok) return null;
        return { A1, B, ruledOut, clsWord, check, ballSamples, foeSamples, usBody, keysTicks, meetTicks };
      };

      // A variant 2: a normal ball in origin's place — both stop (W4), so the
      // threat ends. The normal ball is the real one B replaced, or a
      // same-split normal donor owned by the foe. Proven with the same
      // frame-chain meeting test as A1.
      const proveA2 = (built, origin, pendingStrong) => {
        if (!built) return null;
        const { B, ruledOut, clsWord, foeSamples, usBody, keysTicks } = built;
        const originIsRealNormal = ballClsOf(origin) === 'normal' && !pendingStrong;
        let arenaA2 = null, normalObj = null, whyA2 = null, evA2 = null, pendingNormal = null;
        const meetTicks2 = {};
        if (originIsRealNormal) {
          // B was a donor-strong swap of this real normal ball: A2 is the
          // real moment, with the foe's real normal ball still in flight.
          arenaA2 = { ...a };
          normalObj = origin;
          whyA2 = 'the real ball it replaced (a normal ball) is there instead';
          evA2 = { a_ball_id: origin.id, normal_is_real: true };
        } else {
          const donor = peekNormal(info.run, t0.name);
          if (!donor) { recordDrop('thrown_weapon_vs_strong_ball', 'no_normal_donor_same_split'); return null; }
          pendingNormal = donor;
          const bA = { ...origin, id: donor.ball.id, name: donor.ball.name, frame: donor.ball.frame, speed: donor.ball.speed, pace: donor.ball.pace };
          arenaA2 = { ...a, energy: swapIn(a.energy, origin, bA), flying: swapIn(a.flying, origin, bA) };
          normalObj = bA;
          whyA2 = `a same-split normal ball ${donor.ball.name} (${donor.run}/${donor.tick}, shot by ${t0.name}) is in its place`;
          evA2 = { a_ball_id: bA.id, donor_run: donor.run, donor_tick: donor.tick, donor_foe: donor.foe };
        }
        const A2 = buildStudentAsk(arenaA2, a.me.name);
        const ballSamples2 = ballTrack(normalObj);
        const bothStop = ruledOut.every((k) => {
          const res = meet({ kind: 'weapon' }, { kind: 'ball', cls: 'normal', id: normalObj.id });
          if (!(res.ours === 'stops' && res.theirs === 'stops' && res.rules.includes('W4'))) return false;
          const parts = combatMove(k, arenaA2, profile);
          const m = meetsInboundBeforeFoe(parts, ballSamples2, foeSamples, usBody, keysTicks);
          if (!m.ok) { recordDrop('thrown_weapon_vs_strong_ball', m.reason); return false; }
          meetTicks2[k] = m.tick;
          return true;
        });
        if (!bothStop) { recordDrop('thrown_weapon_vs_strong_ball', 'normal_meeting_not_proven'); return null; }
        const check = auditPair('thrown_weapon_vs_strong_ball', A2, B, ruledOut, profile, names);
        if (!check.ok) return null;
        return { A2, check, pendingNormal, whyA2, evA2, meetTicks2 };
      };

      // Record one row per moment: the A2 normal-ball contrast when it
      // proves, else the A1 clear-path row. Donors are consumed only when a
      // pair actually pools.
      const finishA = (built, origin, pendingStrong, modeTag, modeMeta) => {
        if (!built) return;
        const a2 = proveA2(built, origin, pendingStrong);
        if (a2) {
          if (pendingStrong) markStrong(pendingStrong);
          if (a2.pendingNormal) markNormal(a2.pendingNormal);
          recordCollected(split, 'thrown_weapon_vs_strong_ball', info.run, tick, {
            family: 'thrown_weapon_vs_strong_ball', id, run: info.run, names,
            ruled_out: built.ruledOut, bad_side: 'B',
            verification: `frame_simulator W4 both stop${ballClsOf(origin) === 'normal' && !pendingStrong ? ' (the real normal ball in A)' : ' (same-split normal-ball donor in A, owned by the foe)'}`,
            evidence: { ball_id: origin.id, cls: built.clsWord, meet_tick: Math.min(...Object.values(a2.meetTicks2 ?? {})), ...(a2.evA2 ?? {}), ...(modeMeta ?? {}) },
            why: `An incoming ${built.clsWord} ball is between us and ${t0.name} (A: ${a2.whyA2}). Our thrown weapon [${built.ruledOut.join(', ')}] falls against it (W4) and the strong ball goes on (B2); against the normal ball both stop (W4) and the threat ends.`,
            A: a2.A2, B: built.B, diff: a2.check.diff,
          }, 1, {});
          return;
        }
        if (pendingStrong) markStrong(pendingStrong);
        recordCollected(split, 'thrown_weapon_vs_strong_ball', info.run, tick, {
          family: 'thrown_weapon_vs_strong_ball', id, run: info.run, names,
          ruled_out: built.ruledOut, bad_side: 'B',
          verification: `frame_simulator W4+B2${modeTag}`,
          evidence: { ball_id: origin.id, cls: built.clsWord, ball_gap: Math.round(origin.gap ?? 0), gap: Math.round(t0.gap), owner: t0.name, meet_tick: Math.min(...Object.values(built.meetTicks ?? {})), ...(modeMeta ?? {}) },
          why: modeMeta.why,
          A: built.A1, B: built.B, diff: built.check.diff,
        }, 0, {});
      };

      const strongReal = live.find((o) => ballGates(o) && ['piercing', 'breaker'].includes(strongCls(o)));
      // A1's "clear path" is exact only when this ball is the sole inbound
      // object: a second flyer stays identical on both sides and its
      // non-interference is unproven.
      const soleInbound = (origin) => !live.some((o) => !sameSlot(o, origin) && inbound(o));
      if (strongReal) {
        if (!soleInbound(strongReal)) recordDrop('thrown_weapon_vs_strong_ball', 'other_inbound_object');
        else {
        const built = proveA1({ ...a }, strongReal, strongReal, '', {
          real_ball: true,
          why: `${t0.name}'s incoming ${strongCls(strongReal)} ball (id ${strongReal.id}) is between us and ${t0.name} (A: the same moment with the ball removed). Our thrown weapon meets it and falls (W4) while the strong ball goes on and lands (B2) — throwing through it fails. With a clear path the same throw flies on to the foe (frame-simulator contact).`,
        });
        finishA(built, strongReal, null, '', {
          real_ball: true,
          why: `${t0.name}'s incoming ${strongCls(strongReal)} ball (id ${strongReal.id}) is between us and ${t0.name} (A: the same moment with the ball removed). Our thrown weapon meets it and falls (W4) while the strong ball goes on and lands (B2) — throwing through it fails. With a clear path the same throw flies on to the foe (frame-simulator contact).`,
        });
        }
      } else {
        const nb = live.find((o) => ballGates(o) && ballClsOf(o) === 'normal');
        const sd = peekStrong(info.run, t0.name);
        if (nb && sd) {
          if (!soleInbound(nb)) recordDrop('thrown_weapon_vs_strong_ball', 'other_inbound_object');
          else {
          const strongObj = { ...nb, id: sd.ball.id, name: sd.ball.name, frame: sd.ball.frame, speed: sd.ball.speed, pace: sd.ball.pace };
          const arenaB = { ...a, energy: swapIn(a.energy, nb, strongObj), flying: swapIn(a.flying, nb, strongObj) };
          const meta = {
            swapped_from: nb.id, donor_run: sd.run, donor_tick: sd.tick, donor_foe: sd.foe,
            why: `An incoming ${strongCls(strongObj)} ball (${sd.ball.name}, shot by ${t0.name} in ${sd.run}/${sd.tick}, swapped into the moment) is between us and ${t0.name} (A: the same moment with the ball removed). Our thrown weapon meets it and falls (W4) while the strong ball goes on and lands (B2) — throwing through it fails. With a clear path the same throw flies on to the foe (frame-simulator contact).`,
          };
          finishA(proveA1(arenaB, strongObj, nb, ' (same-split strong-ball donor swap)', meta), nb, sd, ' (same-split strong-ball donor swap)', meta);
          }
        } else if (!nb) {
          if (live.some((o) => inbound(o))) recordDrop('thrown_weapon_vs_strong_ball', 'other_inbound_object');
          else {
          // No ball in flight at all: inject a same-split strong donor owned
          // by the foe on our lane between us and the foe (synthetic-B; same
          // lesson, same simulator proof).
          const sd2 = peekStrong(info.run, t0.name);
          if (!sd2) recordDrop('thrown_weapon_vs_strong_ball', 'no_strong_donor_same_split');
          else {
            const dirS = Math.sign(t0.x - a.me.x) || 1;
            // Place the ball at the far end of our lane (still between us
            // and the foe, inside the danger window) so it arrives after
            // our keys could launch the throw: arrival must clear keys + 2
            // at the ball's own frame speed. A ball that reaches us before
            // we can act teaches nothing; one that cannot fit the window
            // at all is unplaceable.
            const placeSpeed = donorSpeed(sd2);
            const keysS = a.answerTicks ?? 10;
            const gapS = Math.min(190, (t0.gap ?? 0) - 20);
            if (gapS < 40 || gapS / placeSpeed <= keysS + 2) recordDrop('thrown_weapon_vs_strong_ball', 'synthetic_unplaceable');
            else {
            const ballS = {
              slot: -1, id: sd2.ball.id, name: sd2.ball.name, type: sd2.ball.id,
              x: a.me.x + dirS * gapS, y: 0, z: a.me.z,
              facing: dirS > 0 ? 'left' : 'right', frame: sd2.ball.frame,
              group: a.me.team === 0 ? 1 : 0, hp: 100,
              energy: true, hostile: true, closing: true, inFlight: true, passed: false, carried: false,
              dx: dirS * gapS, dz: 0, gap: gapS, zGap: 0, range: gapS,
              speed: placeSpeed, pace: placeSpeed, vz: 0,
            };
            const arenaB = { ...a, energy: [...(a.energy ?? []), ballS] };
            const meta = {
              synthetic: true, donor_run: sd2.run, donor_tick: sd2.tick, donor_foe: sd2.foe,
              why: `A same-split ${strongCls(ballS)} ball (${sd2.ball.name}, shot by ${t0.name} in ${sd2.run}/${sd2.tick}) is inbound on our lane between us and ${t0.name} (A: the same moment with the ball removed). Our thrown weapon meets it and falls (W4) while the strong ball goes on and lands (B2) — throwing through an inbound strong ball fails. With a clear path the same throw flies on to the foe (frame-simulator contact).`,
            };
            finishA(proveA1(arenaB, ballS, ballS, ' (same-split strong-ball donor, synthetic)', meta), ballS, sd2, ' (same-split strong-ball donor, synthetic)', meta);
          }
          }
          }
        } else recordDrop('thrown_weapon_vs_strong_ball', 'no_strong_donor_same_split');
      }
    }

    // 1b. thrown_weapon_into_strike (row 5): our thrown weapon meets a live
    // enemy melee strike in the air: the weapon is knocked down (W6+T3).
    // A: the same moment with the foe standing — the throw lands. Fist-vs-
    // weapon and weapon-vs-body contacts proven per side; the first contact
    // along the weapon's flight must be the fist, never his body.
    if (myStand && !a.held && t0.onScreen !== false && t0.aligned && t0.infront && !unhittable(t0)
        && tDoing === 'attacking' && (t0.gap ?? 999) <= 150 && (t0.zGap ?? 99) <= 16
        && canCollect(split, 'thrown_weapon_into_strike', info.run, tick, 20)) {
      const tFrame = framesFor(t0.id)?.[t0.frame];
      const strikeLive = tFrame && (tFrame.itr ?? []).some((h) => h.kind === 0 && h.effect !== 2);
      if (!strikeLive) {
        if (tDoing === 'attacking') recordDrop('thrown_weapon_into_strike', 'strike_itr_not_live_at_frame');
      } else {
        const standT = syncThreat({ ...t0, frame: 0, waiting: 0 });
        const arenaA = { ...a, threats: [standT] };
        const A = buildStudentAsk(arenaA, a.me.name);
        const B = buildStudentAsk({ ...a }, a.me.name);
      if (A.state.threats[0]?.doing === B.state.threats[0]?.doing) recordDrop('thrown_weapon_into_strike', 'doing_text_same');
      else {
          const throwKeys = Object.keys(A.options).filter((k) => {
            if (!(k in B.options)) return false;
            const m = moveForOptionKey(profile, k);
            return isThrownWeaponMove(m) && affordable(m, a.me);
          });
          if (!throwKeys.length) recordDrop('thrown_weapon_into_strike', 'no_throw_options');
          const standBody = sampleOf(standT, framesFor(standT.id)?.[0]);
          let strikeTicks = null;
          // Live-foe proof, tick by tick along the foe's own frame chain:
          // the enemy's live strike box (kind 0, not flame — exactly what
          // meet() calls a strike) must hit the weapon before the weapon
          // hits the fighter's body. A frozen current-frame fist is not
          // enough (it may be gone by the time the weapon arrives).
          const foeSamples = foeTrack(t0);
          if (!foeSamples.length) recordDrop('thrown_weapon_into_strike', 'foe_track_failed');
          let meetFrameName = null;
          const ruledOut = throwKeys.filter((k) => {
            const res = meet({ kind: 'weapon' }, { kind: 'strike', effect: 0 });
            if (!(res.ours === 'stops' && res.rules.includes('W6'))) {
              recordDrop('thrown_weapon_into_strike', 'strike_meet_not_confirmed'); return false;
            }
            const bparts = combatMove(k, { ...a }, profile) ?? [];
            const samples = bparts.flatMap((p) => p.samples);
            if (!samples.length || !foeSamples.length) {
              recordDrop('thrown_weapon_into_strike', 'fist_interception_not_proven'); return false;
            }
            const foeAt = new Map(foeSamples.map((s) => [s.tick, s]));
            let tFist = null, tBody = null;
            for (const s of samples) {
              const f = foeAt.get(s.tick);
              if (!f) continue;
              const fistBoxes = (f.frame.itr ?? []).filter((h) => h.kind === 0 && h.effect !== 2 && (h.injury ?? 0) > 0);
              if (fistBoxes.length && contacts(s, asBodyTarget(f, fistBoxes)).length > 0 && tFist == null) {
                tFist = s.tick;
                if (!meetFrameName) meetFrameName = f.frame.name ?? `frame ${t0.frame}`;
              }
              if (contacts(s, asBodyTarget(f, f.frame.bdy ?? [])).length > 0 && tBody == null) tBody = s.tick;
              if (tFist != null && tBody != null) break;
            }
            if (tFist == null) {
              recordDrop('thrown_weapon_into_strike', 'fist_interception_not_proven'); return false;
            }
            if (tBody != null && tBody <= tFist) {
              recordDrop('thrown_weapon_into_strike', 'weapon_hits_fighter_first'); return false;
            }
            if (!strikeTicks) strikeTicks = { fist_tick: tFist, body_tick: tBody };
            const apart = combatMove(k, arenaA, profile) ?? [];
            const reaches = standBody ? apart.some((p) => p.samples.some((s) => contacts(s, standBody).length > 0)) : false;
            if (!reaches) { recordDrop('thrown_weapon_into_strike', 'standing_contact_not_confirmed'); return false; }
            return true;
          });
          if (ruledOut.length) {
            const check = auditPair('thrown_weapon_into_strike', A, B, ruledOut, profile, names);
            if (check.ok) {
              recordCollected(split, 'thrown_weapon_into_strike', info.run, tick, {
                family: 'thrown_weapon_into_strike', id, run: info.run, names,
                ruled_out: ruledOut, bad_side: 'B',
                verification: 'frame_simulator W6+T3',
                evidence: { foe_frame: t0.frame, foe_frame_name: tFrame?.name ?? null, gap: Math.round(t0.gap), ...(strikeTicks ?? {}) },
                why: `${t0.name} attacking (${tFrame?.name ?? 'frame ' + t0.frame}, live strike box, ${Math.round(t0.gap)} away) vs the same moment standing (A). Our thrown weapon [${ruledOut.join(', ')}] meets the live strike box${meetFrameName ? ` (${meetFrameName})` : ''} in the air first and is knocked down (W6+T3); with him standing the same throw lands (frame-simulator contact).`,
                A, B, diff: check.diff,
              }, 0, {});
            }
          }
        }
      }
    }

    // Shared proofs for the fire run (row 7). foeSamples walks Firen's own
    // frame chain from the B-side frame (dvx included, like flight), so the
    // run's live FIRE hit box — kind-0 effect-2 boxes, which frames 255-256
    // do not have — is tested per tick, at or before the tick the ball would
    // touch Firen's body (R4/T2/T3). A frozen current-frame check would credit
    // a body touch as fire interception; this never touches Firen's body for
    // the fire proof.
    const fireProof = (k, arenaA, arenaB, foeSamples, standBody, ticks) => {
      const m = moveForOptionKey(profile, k);
      const thing = shotThingOf(m);
      if (!thing || !affordable(m, a.me)) return false;
      // Strong balls land (R3) and are never ruled out; their reach is
      // proven separately (strongProof) before the comparison is claimed.
      if (thing.kind === 'ball' && thing.cls !== 'normal') return false;
      const res = meet(thing, { kind: 'strike', effect: 2 });
      if (!(res.ours === 'stops' && res.rules.includes('R4'))) {
        recordDrop('shot_into_fire_run', 'fire_meet_not_confirmed'); return false;
      }
      const parts = combatMove(k, arenaA, profile) ?? [];
      const reaches = standBody ? parts.some((p) => p.samples.some((s) => contacts(s, standBody).length > 0)) : false;
      if (!reaches) { recordDrop('shot_into_fire_run', 'standing_contact_not_confirmed'); return false; }
      const samples = simShotSamples(k, arenaB);
      if (!samples.length || !foeSamples.length) {
        recordDrop('shot_into_fire_run', 'fire_interception_not_proven'); return false;
      }
      const foeAt = new Map(foeSamples.map((s) => [s.tick, s]));
      let tHit = null, tArr = null;
      for (const s of samples) {
        const f = foeAt.get(s.tick);
        if (!f) continue;
        const fireBoxes = (f.frame.itr ?? []).filter((h) => h.kind === 0 && h.effect === 2);
        if (fireBoxes.length && contacts(s, asBodyTarget(f, fireBoxes)).length > 0 && tHit == null) tHit = s.tick;
        if (contacts(s, asBodyTarget(f, f.frame.bdy ?? [])).length > 0 && tArr == null) tArr = s.tick;
        if (tHit != null && tArr != null) break;
      }
      // The fire's own hit box must touch the ball before the tick the ball
      // would touch Firen's body — and on the same tick too: R4 reads T2/T3,
      // so fighters' hits resolve first, the fire destroys the ball or knocks
      // the weapon down (B3/W3) and marks it, and its own hit that tick is
      // skipped. A body touch a tick earlier is a landing; a tie is the
      // fire's win.
      if (tHit == null || (tArr != null && tHit > tArr)) {
        recordDrop('shot_into_fire_run', 'fire_interception_not_proven'); return false;
      }
      if (ticks && ticks.tHit == null) { ticks.tHit = tHit; ticks.tArr = tArr; }
      return true;
    };
    const simShotSamples = (k, arena) => (combatMove(k, arena, profile) ?? []).flatMap((part) => part.samples);
    // A strong ball on the menu must be proven to reach Firen in B before
    // the lesson claims it still lands (R3).
    const strongProof = (k, arenaB, foeSamples) => {
      const samples = simShotSamples(k, arenaB);
      if (!samples.length || !foeSamples.length) return false;
      const foeAt = new Map(foeSamples.map((s) => [s.tick, s]));
      for (const s of samples) {
        const f = foeAt.get(s.tick);
        if (!f) continue;
        if (contacts(s, asBodyTarget(f, f.frame.bdy ?? [])).length > 0) return true;
      }
      return false;
    };

    // 2. shot_into_fire_run (row 7, supersedes normal_ball_into_fire_run):
    // Firen's fire run (frames 255-261) destroys normal balls (R4/B3) AND
    // thrown weapons (R4/W3); piercing/breaker land (R3) and are never ruled
    // out. Real-B direction: a real fire-run moment, A = Firen standing.
    if (t0.name === 'Firen' && myStand && !a.held && t0.onScreen !== false && t0.aligned && t0.infront !== false && !unhittable(t0)
        && t0.frame >= 255 && t0.frame <= 261 && t0.gap <= 420
        && (a.energy ?? []).length === 0 && (a.flying ?? []).length === 0
        && canCollect(split, 'shot_into_fire_run', info.run, tick, 15)) {
      const standT = syncThreat({ ...t0, frame: 0, waiting: 0 });
      const runT = syncThreat({ ...t0 });
      const arenaA = { ...a, threats: [standT] };
      const arenaB = { ...a, threats: [runT] };
      const A = buildStudentAsk(arenaA, a.me.name);
      const B = buildStudentAsk(arenaB, a.me.name);
      if (A.state.threats[0]?.doing !== B.state.threats[0]?.doing) {
        const standBody = sampleOf(standT, framesFor(standT.id)?.[standT.frame]);
        const foeSamples = foeTrack(runT);
        if (!foeSamples.length) recordDrop('shot_into_fire_run', 'foe_track_failed');
        const anyShot = Object.keys(A.options).some((k) => { const m = moveForOptionKey(profile, k); return shotThingOf(m) && affordable(m, a.me); });
        if (!anyShot) recordDrop('shot_into_fire_run', 'no_shot_candidates');
        const strongKeys = Object.keys(A.options).filter((k) => {
          if (!(k in B.options)) return false;
          const m = moveForOptionKey(profile, k);
          const thing = shotThingOf(m);
          return thing && thing.kind === 'ball' && thing.cls !== 'normal' && affordable(m, a.me);
        });
        const strongLands = strongKeys.filter((k) => strongProof(k, arenaB, foeSamples));
        if (strongKeys.length && !strongLands.length) recordDrop('shot_into_fire_run', 'strong_reach_not_confirmed');
        else {
          const fireTicks = {};
          const ruledOut = Object.keys(A.options).filter((k) => {
            if (!(k in B.options)) return false;
            return fireProof(k, arenaA, arenaB, foeSamples, standBody, fireTicks);
          });
          if (ruledOut.length) {
            const check = auditPair('shot_into_fire_run', A, B, ruledOut, profile, names);
            if (check.ok) {
              recordCollected(split, 'shot_into_fire_run', info.run, tick, {
                family: 'shot_into_fire_run', id, run: info.run, names,
                ruled_out: ruledOut, bad_side: 'B',
                verification: 'frame_simulator R4/B3 + R4/W3 (R3 proven for strong balls when on the menu)',
                evidence: { foe_frame: t0.frame, gap: Math.round(t0.gap), fire_tick: fireTicks.tHit, body_tick: fireTicks.tArr, ...(strongLands.length ? { strong_lands: strongLands } : {}) },
                why: `Firen standing (A) vs his fire run frames 255-261 (B, frame ${t0.frame}). Our normal balls and thrown weapons [${ruledOut.join(', ')}] reach him in A but the run's own fire box destroys them first in B (engine-proofs R4/B3 for balls, R4/W3 for weapons)${strongLands.length ? `; ${strongLands.join(', ')} still land on him in B (R3) and are never ruled out` : '; no piercing/breaker option on the menu'}. Supersedes normal_ball_into_fire_run.`,
                A, B, diff: check.diff,
              }, 0, {});
            }
          }
        }
      }
    }
    // 2b. Same family, synthetic-B direction: a real standing Firen moment (A)
    // with the foe shifted into his fire run (B, frame 257). Same proofs;
    // seeds splits where real fire-run moments are rare (dev).
    if (t0.name === 'Firen' && myStand && !a.held && t0.onScreen !== false && t0.aligned && t0.infront !== false && !unhittable(t0)
        && (tDoing === 'neutral' || tDoing === 'walking') && t0.gap <= 420 && t0.gap >= 60
        && (a.energy ?? []).length === 0 && (a.flying ?? []).length === 0
        && canCollect(split, 'shot_into_fire_run', info.run, tick, 15)) {
      const standT = syncThreat({ ...t0, frame: 0, waiting: 0 });
      const runT = syncThreat({ ...t0, frame: 257, waiting: 0 });
      const arenaA = { ...a, threats: [standT] };
      const arenaB = { ...a, threats: [runT] };
      const A = buildStudentAsk(arenaA, a.me.name);
      const B = buildStudentAsk(arenaB, a.me.name);
      if (A.state.threats[0]?.doing !== B.state.threats[0]?.doing) {
        const standBody = sampleOf(standT, framesFor(standT.id)?.[standT.frame]);
        const foeSamples = foeTrack(runT);
        if (!foeSamples.length) recordDrop('shot_into_fire_run', 'foe_track_failed');
        const anyShot = Object.keys(A.options).some((k) => { const m = moveForOptionKey(profile, k); return shotThingOf(m) && affordable(m, a.me); });
        if (!anyShot) recordDrop('shot_into_fire_run', 'no_shot_candidates');
        const strongKeys = Object.keys(A.options).filter((k) => {
          if (!(k in B.options)) return false;
          const m = moveForOptionKey(profile, k);
          const thing = shotThingOf(m);
          return thing && thing.kind === 'ball' && thing.cls !== 'normal' && affordable(m, a.me);
        });
        const strongLands = strongKeys.filter((k) => strongProof(k, arenaB, foeSamples));
        if (strongKeys.length && !strongLands.length) recordDrop('shot_into_fire_run', 'strong_reach_not_confirmed');
        else {
          const fireTicks = {};
          const ruledOut = Object.keys(A.options).filter((k) => {
            if (!(k in B.options)) return false;
            return fireProof(k, arenaA, arenaB, foeSamples, standBody, fireTicks);
          });
          if (ruledOut.length) {
            const check = auditPair('shot_into_fire_run', A, B, ruledOut, profile, names);
            if (check.ok) {
              recordCollected(split, 'shot_into_fire_run', info.run, tick, {
                family: 'shot_into_fire_run', id, run: info.run, names,
                ruled_out: ruledOut, bad_side: 'B',
                verification: 'frame_simulator R4/B3 + R4/W3 (shift-B, R3 proven for strong balls when on the menu)',
                evidence: { foe_frame_B: 257, gap: Math.round(t0.gap), fire_tick: fireTicks.tHit, body_tick: fireTicks.tArr, ...(strongLands.length ? { strong_lands: strongLands } : {}) },
                why: `Firen standing (A, real) vs his fire run (B, frame-257 shift of the same moment). Our normal balls and thrown weapons [${ruledOut.join(', ')}] reach him in A but the run's own fire box destroys them first in B (R4/B3 for balls, R4/W3 for weapons)${strongLands.length ? `; ${strongLands.join(', ')} still land on him in B (R3) and are never ruled out` : '; no piercing/breaker option on the menu'}. Supersedes normal_ball_into_fire_run.`,
                A, B, diff: check.diff,
              }, 1, {});
            }
          }
        }
      }
    }
    // 3. field_blocks_shot (8a + 8c): John's standing field sits on our lane
    // between us and John — every shot fails by object id (normal ball and
    // disk 214 come back F1/B5, Deep's 203 and the super arrow 208 vanish,
    // breaker 204 F2, thrown weapon W5). A: the field removed (8a), or John
    // moved just past his own field so the shot no longer crosses it (8c).
    // The lesson is "not through the field on this line", never "never shoot".
    // Signed geometry (the field on our side, in front, nearer than John),
    // the field's live box (its kind-9 half-widths), its lifetime (only a
    // freshly cast field — frames 60/61, half 5/9.5 — is proven to still be
    // up when the shot arrives; the logged wall carries no clock), and
    // contact with the field before John, all proven per shot.
    const fieldWalls = (a.walls ?? []).filter((w) => w.field);
    if (t0.name === 'John' && myStand && !a.held && t0.onScreen !== false && t0.infront !== false && fieldWalls.length >= 1
        && canCollect(split, 'field_blocks_shot', info.run, tick, 15)) {
      const wall = fieldWalls[0];
      const sameLane = Math.abs((wall.dz ?? 0) - (t0.dz ?? 0)) <= 16;
      const between = (wall.gap ?? 99) < t0.gap;
      const signedBetween = wall.infront && t0.infront !== false && wall.side === t0.side && between;
      const freshField = wall.half === 5 || wall.half === 9.5;
      if (!signedBetween) recordDrop('field_blocks_shot', 'field_not_between_us_and_john');
      const johnBody = sampleOf(t0, framesFor(t0.id)?.[t0.frame]);
      const B = buildStudentAsk({ ...a }, a.me.name);
      // The field's live box as a target: the kind-9 half-widths around the
      // wall's standing position.
      const fieldTarget = {
        id: 200, x: wall.x, y: wall.y ?? 0, z: wall.z, dir: 1,
        frame: { centerx: 0, centery: 0, itr: [],
          bdy: [{ x: -(wall.half ?? 13), y: -100, w: 2 * (wall.half ?? 13), h: 200, zwidth: wall.zHalf ?? 16 }] },
      };
      const foeSamples = foeTrack(t0);
      if (!foeSamples.length) recordDrop('field_blocks_shot', 'foe_track_failed');
      const foeAt = new Map(foeSamples.map((s) => [s.tick, s]));
      let fieldTicks = null;
      const shotKeys = Object.keys(B.options).filter((k) => {
        const m = moveForOptionKey(profile, k);
        const thing = shotThingOf(m);
        return !!thing && affordable(m, a.me);
      });
      const ruledOut = signedBetween && sameLane && freshField && foeSamples.length ? shotKeys.filter((k) => {
        const m = moveForOptionKey(profile, k);
        const thing = shotThingOf(m);
        const ballId = m?.spawns?.[0] ?? profile.basicAttack?.spawns?.[0];
        const res = meet(thing.kind === 'weapon' ? { kind: 'weapon' } : { kind: 'ball', cls: thing.cls, id: ballId }, { kind: 'field' });
        if (!(res.ours === 'stops' || res.ours === 'sent_back' || res.ours === 'sent_back_homes')) {
          recordDrop('field_blocks_shot', 'field_meet_not_confirmed'); return false;
        }
        // Frame-simulator A proof: with the field out of the line the same
        // shot reaches John — or the pair is dropped.
        const parts = combatMove(k, { ...a, walls: (a.walls ?? []).filter((w) => !w.field) }, profile) ?? [];
        const reaches = johnBody ? parts.some((p) => p.samples.some((s) => contacts(s, johnBody).length > 0)) : false;
        if (!reaches) { recordDrop('field_blocks_shot', 'no_field_contact_not_confirmed'); return false; }
        // Frame-simulator B proof against the live foe: the shot touches
        // the field's live box before it touches John (per-tick John
        // track) — never John first.
        const bparts = combatMove(k, { ...a }, profile) ?? [];
        const samples = bparts.flatMap((p) => p.samples);
        let tField = null, tJohn = null;
        for (const s of samples) {
          if (contacts(s, fieldTarget).length > 0 && tField == null) tField = s.tick;
          const f = foeAt.get(s.tick);
          if (f && contacts(s, asBodyTarget(f, f.frame.bdy ?? [])).length > 0 && tJohn == null) tJohn = s.tick;
          if (tField != null && tJohn != null) break;
        }
        if (tField == null || (tJohn != null && tField >= tJohn)) {
          recordDrop('field_blocks_shot', 'field_interception_not_proven'); return false;
        }
        if (!fieldTicks) fieldTicks = { field_tick: tField, john_tick: tJohn };
        return true;
      }) : [];
      if (signedBetween && sameLane && foeSamples.length && !freshField) recordDrop('field_blocks_shot', 'field_age_unproven');
      if (signedBetween && !sameLane) recordDrop('field_blocks_shot', 'field_not_on_lane');
      if (ruledOut.length) {
        const arenaA1 = { ...a, walls: (a.walls ?? []).filter((w) => !w.field) };
        const A1 = buildStudentAsk(arenaA1, a.me.name);
        let recorded = false;
        const check1 = auditPair('field_blocks_shot', A1, B, ruledOut, profile, names);
        if (check1.ok) {
          recordCollected(split, 'field_blocks_shot', info.run, tick, {
            family: 'field_blocks_shot', id, run: info.run, names,
            ruled_out: ruledOut, bad_side: 'B',
            verification: 'frame_simulator F1/B5 + F2 + W5, by object id (fresh field, field-box contact before John)',
            evidence: { field_gap: Math.round(wall.gap ?? 0), field_half: wall.half, gap: Math.round(t0.gap), ...(fieldTicks ?? {}) },
            why: `John's standing field at ${Math.round(wall.gap ?? 0)} sits on our lane between us and John (${Math.round(t0.gap)}). Every shot [${ruledOut.join(', ')}] reaches John in A (field removed) but fails at the field in B, by object id: normal balls and the disk come back (F1/B5), Deep's ball and the super arrow vanish, breakers burn out (F2), thrown weapons fall (W5). Not through the field on this line.`,
            A: A1, B, diff: check1.diff,
          }, 0, {});
          recorded = true;
        }
        // 8c A variant: John moved just past his own field (field kept, no
        // longer between) — the same shots land. Only when variant 1 did not
        // pool for this moment.
        if (!recorded && !pools[split].field_blocks_shot.some((r) => r.id === id)
            && (wall.gap ?? 99) - 40 >= 60) {
          const pastGap = Math.round(wall.gap) - 40;
          const pastT = syncThreat({ ...t0, x: a.me.x + sign * pastGap, dx: sign * pastGap, gap: pastGap });
          const arenaA2 = { ...a, threats: [pastT] };
          const A2 = buildStudentAsk(arenaA2, a.me.name);
          const pastBody = sampleOf(pastT, framesFor(pastT.id)?.[pastT.frame]);
          const reachPast = ruledOut.every((k) => {
            const parts = combatMove(k, arenaA2, profile) ?? [];
            return pastBody ? parts.some((p) => p.samples.some((s) => contacts(s, pastBody).length > 0)) : false;
          });
          if (!reachPast) recordDrop('field_blocks_shot', 'past_field_contact_not_confirmed');
          else {
            const check2 = auditPair('field_blocks_shot', A2, B, ruledOut, profile, names);
            if (check2.ok) {
              recordCollected(split, 'field_blocks_shot', info.run, tick, {
                family: 'field_blocks_shot', id, run: info.run, names,
                ruled_out: ruledOut, bad_side: 'B',
                verification: 'frame_simulator F1/B5 + F2 + W5, by object id (fresh field, 8c shift)',
                evidence: { field_gap: Math.round(wall.gap ?? 0), gap: Math.round(t0.gap), john_gap_A: pastGap, ...(fieldTicks ?? {}) },
                why: `John's standing field at ${Math.round(wall.gap ?? 0)} sits on our lane between us and John (${Math.round(t0.gap)}); in A John stands at ${pastGap}, just past his own field. Shots [${ruledOut.join(', ')}] land in A but fail at the field in B by object id (normal balls and the disk come back F1/B5, Deep's ball and the super arrow vanish, breakers F2, thrown weapons W5) — the field only blocks shots that cross it.`,
                A: A2, B, diff: check2.diff,
              }, 1, {});
            }
          }
        }
      }
    }

    // Shared cast simulation for family 4 (chair 12-11): John's shield cast
    // run through the frame simulator on the B board — answer-delayed keys,
    // cast startup, then the field spawn object with its tick. Pre-spawn hits
    // (the ball reaching casting John before the field spawns) and the field
    // interception after the spawn are then proven with frame-chain ball
    // tracks — never from the displayed arrival estimate alone.
    const simulateCast = (arenaB) => {
      const parts = combatMove('special_energy_shield', arenaB, profile) ?? [];
      const fieldPart = parts.find((p) => (p.samples[0]?.frame.itr ?? []).some((b) => b.kind === 9));
      const spawn = fieldPart?.samples[0];
      if (!spawn) { recordDrop('field_cast_too_late', 'cast_not_simulated'); return null; }
      return { spawnTick: spawn.tick, fieldAt: (t) => ({ ...spawn, tick: t }) };
    };
    const prespawnProof = (ballObj, sim, keysTicks) => {
      const usBody = sampleOf(a.me, framesFor(a.me.id)?.[a.me.frame]);
      if (!usBody) return { ok: false, reason: 'no_us_body' };
      let tUs = null;
      for (const s of ballTrack(ballObj)) {
        if (touchesBothWays(s, usBody)) { tUs = s.tick; break; }
      }
      if (tUs == null) return { ok: false, reason: 'ball_never_arrives' };
      if (tUs >= sim.spawnTick) return { ok: false, reason: 'no_prespawn_hit' };
      if (tUs <= keysTicks) return { ok: false, reason: 'ball_arrives_before_keys' };
      return { ok: true, tUs };
    };
    const fieldProof = (ballObj, sim) => {
      const usBody = sampleOf(a.me, framesFor(a.me.id)?.[a.me.frame]);
      const kind9 = (sim.fieldAt(sim.spawnTick).frame.itr ?? []).filter((b) => b.kind === 9);
      if (!usBody || !kind9.length) return { ok: false, reason: 'field_interception_not_proven' };
      let tField = null, tUsA = null;
      for (const s of ballTrack(ballObj)) {
        if (s.tick >= sim.spawnTick && tField == null
          && contacts(s, asBodyTarget(sim.fieldAt(s.tick), kind9)).length > 0) tField = s.tick;
        if (touchesBothWays(s, usBody) && tUsA == null) tUsA = s.tick;
        if (tField != null && tUsA != null) break;
      }
      if (tField == null) return { ok: false, reason: 'field_interception_not_proven' };
      if (tUsA != null && tUsA <= tField) return { ok: false, reason: 'ball_hits_us_first_in_A' };
      return { ok: true, tField, tUsA };
    };

    // 4. field_cast_too_late (8b): we are John, a ball is coming and the
    // special_energy_shield is on the menu. The field forms formsAt ticks
    // after the keys (the ask carries the answer delay as keys_in_ticks).
    // B: the ball hits casting John before the field spawns (pre-spawn hit,
    // simulated). A: the same ball moved farther out so it arrives 3+ ticks
    // after the field, and the spawned field intercepts it first. The ball
    // stays within the danger list's 200-range window on both sides (a
    // farther ball with eta over 20 drops out of the list and the diff would
    // vanish). The ball must be the foe's own (owner discipline).
    if (a.me.name === 'John' && myStand && !a.held && t0.onScreen !== false && t0.infront !== false
        && Number.isFinite(a.me.mp) && a.me.mp >= 100 + MP_MARGIN
        && (a.answerTicks ?? 10) <= 8
        && canCollect(split, 'field_cast_too_late', info.run, tick, 20)) {
      const shieldMove = (profile.moves ?? []).find((m) => m.shield);
      const formsAt = shieldMove?.shield?.formsAt ?? 12;
      const balls = live.filter((o) => inbound(o) && ['normal', 'piercing', 'breaker'].includes(ballClsOf(o))
        && o.id !== 215 && (o.gap ?? 999) >= 60 && (o.gap ?? 999) <= 190 && (o.zGap ?? 99) <= 16
        && o.infront !== false && spawnsOf(t0.name).has(o.id));
      if (!shieldMove || balls.length !== 1) {
        if (!balls.length) recordDrop('field_cast_too_late', 'no_inbound_ball');
        else recordDrop('field_cast_too_late', 'multiple_inbound_balls');
      } else {
        const ball = balls[0];
        const B = buildStudentAsk({ ...a }, a.me.name);
        if (!('special_energy_shield' in B.options)) recordDrop('field_cast_too_late', 'shield_not_on_menu');
        else {
          const dangerArr = (ask) => Math.min(...((ask.state.danger ?? [])
            .map((d) => d.arrives_in_ticks).filter((v) => Number.isFinite(v))));
          const onlyBall = (ask) => (ask.state.danger ?? []).filter((d) => Number.isFinite(d.arrives_in_ticks)).length === 1;
          const ready = (a.answerTicks ?? 10) + formsAt;
          const arrB = dangerArr(B);
          if (!Number.isFinite(arrB)) recordDrop('field_cast_too_late', 'ball_not_in_danger_list');
          else if (!onlyBall(B)) recordDrop('field_cast_too_late', 'other_projectile_in_danger');
          else if (arrB > ready) recordDrop('field_cast_too_late', 'ball_not_close_enough');
          else {
            const sim = simulateCast({ ...a });
            if (sim) {
              const keysTicks = a.answerTicks ?? 10;
              const pre = prespawnProof(ball, sim, keysTicks);
              if (!pre.ok) recordDrop('field_cast_too_late', pre.reason);
              else {
                const speed = Math.max(4, ball.speed ?? 7);
                // Push the ball straight out along our-to-ball line, so the
                // gap truly grows (facing need not match the line).
                const dirU = Math.sign((ball.x ?? a.me.x) - a.me.x) || 1;
                const baseGap = ball.gap ?? 0;
                const mkBallA = (gapPx) => {
                  const nx = ball.x + (gapPx - baseGap) * dirU;
                  return { ...ball, x: nx, gap: gapPx, dx: nx - a.me.x, range: Math.hypot(gapPx, ball.zGap ?? 0) };
                };
                const mkA = (gapPx) => {
                  const bA = mkBallA(gapPx);
                  const swap = (list) => swapProjectile(list, ball, bA);
                  return { ...a, energy: swap(a.energy), flying: swap(a.flying) };
                };
                let A = null, arrA = null, gapA = baseGap + (ready + 3 - arrB) * speed;
                for (let i = 0; i < 3; i++) {
                  if (!(gapA > baseGap)) break;
                  if (gapA > 200) { recordDrop('field_cast_too_late', 'a_push_out_of_danger_range'); break; }
                  const ATry = buildStudentAsk(mkA(gapA), a.me.name);
                  const arrTry = dangerArr(ATry);
                  if (!Number.isFinite(arrTry)) break;
                  A = ATry; arrA = arrTry;
                  if (arrA >= ready + 3) break;
                  gapA += (ready + 3 - arrA) * speed;
                }
                if (!A || !Number.isFinite(arrA)) recordDrop('field_cast_too_late', 'ball_not_in_danger_list_in_A');
                else if (!('special_energy_shield' in A.options)) recordDrop('field_cast_too_late', 'shield_not_on_menu_in_A');
                else if (arrA < ready + 3) recordDrop('field_cast_too_late', 'a_arrival_not_late_enough');
                else {
                  const post = fieldProof(mkBallA(gapA), sim);
                  if (!post.ok) recordDrop('field_cast_too_late', post.reason);
                  else if (post.tUsA == null || post.tUsA < ready + 3) recordDrop('field_cast_too_late', 'a_arrival_not_late_enough');
                  else {
                    const ruledOut = ['special_energy_shield'];
                    const check = auditPair('field_cast_too_late', A, B, ruledOut, profile, names);
                    if (check.ok) {
                      recordCollected(split, 'field_cast_too_late', info.run, tick, {
                        family: 'field_cast_too_late', id, run: info.run, names,
                        ruled_out: ruledOut, bad_side: 'B',
                        verification: 'shield cast simulated (pre-spawn hit in B, spawned-field interception in A)',
                        evidence: { ball_id: ball.id, owner: t0.name, arrives_B: arrB, hit_tick_B: pre.tUs, arrives_A: arrA, arrival_track_A: post.tUsA, field_meet_A: post.tField, ready, formsAt, spawn_tick: sim.spawnTick, pushed_px: Math.round(gapA - baseGap) },
                        why: `We are John with ${t0.name}'s ${ball.name ?? 'ball'} incoming. The cast starts with our keys (about ${a.answerTicks ?? 10} ticks to reach the game) and the field spawns ${sim.spawnTick} ticks from now (formsAt ${formsAt}). In B the ball hits us in ${pre.tUs} ticks — before the field spawns — so casting special_energy_shield now cannot protect us. In A the same ball is ${Math.round(gapA - baseGap)} farther out (${arrA} ticks): the spawned field meets it first (tick ${post.tField}) and the cast works. Cast it before the ball is this close.`,
                        A, B, diff: check.diff,
                      }, 0, {});
                    }
                  }
                }
              }
            }
          }
        }
      }
    }

    // 4b. field_cast_too_late, synthetic-B: John ready (shield on the menu,
    // no live hostile balls) with a same-split donor ball owned by the foe
    // injected at a gap that arrives before the field is up. A pushes the
    // same ball out past readiness. Same cast simulation as 4, both sides
    // inside the danger list's range window.
    if (a.me.name === 'John' && myStand && !a.held && t0.onScreen !== false && t0.infront !== false
        && Number.isFinite(a.me.mp) && a.me.mp >= 100 + MP_MARGIN
        && !(a.energy ?? []).some((o) => o.hostile) && !(a.flying ?? []).some((o) => o.hostile)
        && (a.answerTicks ?? 10) <= 8
        && canCollect(split, 'field_cast_too_late', info.run, tick, 20)) {
      const shieldMove2 = (profile.moves ?? []).find((m) => m.shield);
      const formsAt2 = shieldMove2?.shield?.formsAt ?? 12;
      const ready2 = (a.answerTicks ?? 10) + formsAt2;
      const dir2 = Math.sign(t0.x - a.me.x) || 1;
      // A donor works only if its real owner is the foe, and its own frame
      // chain can be placed far enough out to arrive 3+ ticks after the field
      // forms while staying inside the danger list's 200-range window:
      // ticksToMeet walks the donor's frame chain (its dvx and hitbox
      // front), so a fast long-front ball is geometrically impossible here
      // and is skipped, not forced.
      const probe = (d, gapPx) => ticksToMeet(
        { id: d.ball.id, frame: d.ball.frame, x: a.me.x + dir2 * gapPx, speed: d.ball.speed ?? 7 },
        a.me, -dir2);
      const sp2 = splitOf(info.run);
      const free = (pool, used) => (pool ?? []).filter((d) => !used.has(`${d.run}/${d.tick}`));
      const cands = [...free(STRONG_DONORS[sp2], STRONG_USED), ...free(NORMAL_DONORS[sp2], NORMAL_USED)]
        .filter((d) => d.foe === t0.name);
      let donor = null, donorIsStrong = false, speed2 = 0;
      for (const d of cands) {
        const etaLo = probe(d, 30);
        const etaHi = probe(d, 190);
        if (etaLo == null || etaLo > ready2 - 1) continue;      // B side impossible: never early enough
        if (etaHi == null || etaHi < ready2 + 3) continue;      // A side impossible: not late enough in range
        const eA = probe(d, 120), eB = probe(d, 160);
        const v = eA != null && eB != null && eB > eA ? 40 / (eB - eA) : (d.ball.speed ?? 7);
        donor = d;
        donorIsStrong = (STRONG_DONORS[sp2] ?? []).includes(d);
        speed2 = Math.max(2, Math.min(Math.round(v * 10) / 10, 12));
        break;
      }
      if (!shieldMove2) recordDrop('field_cast_too_late', 'shield_not_in_profile');
      else if (!cands.length) recordDrop('field_cast_too_late', 'no_ball_donor_same_split');
      else if (!donor) recordDrop('field_cast_too_late', 'no_feasible_ball_donor');
      else {
        const mkBall = (gapPx) => ({
          slot: -1, id: donor.ball.id, name: donor.ball.name, type: donor.ball.id,
          x: a.me.x + dir2 * gapPx, y: 0, z: a.me.z,
          facing: dir2 > 0 ? 'left' : 'right', frame: donor.ball.frame,
          group: a.me.team === 0 ? 1 : 0, hp: 100,
          energy: true, hostile: true, closing: true, inFlight: true, passed: false, carried: false,
          dx: dir2 * gapPx, dz: 0, gap: gapPx, zGap: 0, range: gapPx,
          speed: speed2, pace: speed2, vz: 0,
        });
        // Same hitbox-front correction as 4: place, read the real arrival
        // back from the built ask, re-place (3 tries each side).
        const dangerArr2 = (ask) => Math.min(...((ask.state.danger ?? [])
          .map((d) => d.arrives_in_ticks).filter((v) => Number.isFinite(v))));
        const onlyBall2 = (ask) => (ask.state.danger ?? []).filter((d) => Number.isFinite(d.arrives_in_ticks)).length === 1;
        let gapB2 = Math.max(3, ready2 - 5) * speed2, B = null, arrB2 = null;
        for (let i = 0; i < 3; i++) {
          if (gapB2 < 20) break;
          const BTry = buildStudentAsk({ ...a, energy: [mkBall(gapB2)] }, a.me.name);
          const arrTry = dangerArr2(BTry);
          if (!Number.isFinite(arrTry)) break;
          B = BTry; arrB2 = arrTry;
          if (arrB2 <= ready2 - 1) break;
          gapB2 = Math.max(20, gapB2 - (arrB2 - (ready2 - 1)) * speed2);
        }
        if (!B || !Number.isFinite(arrB2)) recordDrop('field_cast_too_late', 'ball_not_in_danger_list');
        else if (!('special_energy_shield' in B.options)) recordDrop('field_cast_too_late', 'shield_not_on_menu');
        else if (!onlyBall2(B)) recordDrop('field_cast_too_late', 'other_projectile_in_danger');
        else if (arrB2 > ready2 - 1) recordDrop('field_cast_too_late', 'synthetic_arrival_not_early');
        else {
          const sim2 = simulateCast({ ...a, energy: [mkBall(gapB2)] });
          if (sim2) {
            const pre2 = prespawnProof(mkBall(gapB2), sim2, a.answerTicks ?? 10);
            if (!pre2.ok) recordDrop('field_cast_too_late', pre2.reason);
            else {
              let A = null, arrA2 = null, gapA2 = gapB2 + (ready2 + 3 - arrB2) * speed2;
              for (let i = 0; i < 3; i++) {
                if (!(gapA2 > gapB2)) break;
                if (gapA2 > 200) { recordDrop('field_cast_too_late', 'a_push_out_of_danger_range'); break; }
                const ATry = buildStudentAsk({ ...a, energy: [mkBall(gapA2)] }, a.me.name);
                const arrTry = dangerArr2(ATry);
                if (!Number.isFinite(arrTry)) break;
                A = ATry; arrA2 = arrTry;
                if (arrA2 >= ready2 + 3) break;
                gapA2 += (ready2 + 3 - arrA2) * speed2;
              }
              if (!A || !Number.isFinite(arrA2)) recordDrop('field_cast_too_late', 'ball_not_in_danger_list_in_A');
              else if (!onlyBall2(A)) recordDrop('field_cast_too_late', 'other_projectile_in_danger_in_A');
              else if (!('special_energy_shield' in A.options)) recordDrop('field_cast_too_late', 'shield_not_on_menu_in_A');
              else if (arrA2 < ready2 + 3) recordDrop('field_cast_too_late', 'a_arrival_not_late_enough');
              else {
                const post2 = fieldProof(mkBall(gapA2), sim2);
                if (!post2.ok) recordDrop('field_cast_too_late', post2.reason);
                else if (post2.tUsA == null || post2.tUsA < ready2 + 3) recordDrop('field_cast_too_late', 'a_arrival_not_late_enough');
                else {
                  const ruledOut = ['special_energy_shield'];
                  const check = auditPair('field_cast_too_late', A, B, ruledOut, profile, names);
                  if (check.ok) {
                    if (donorIsStrong) markStrong(donor); else markNormal(donor);
                    recordCollected(split, 'field_cast_too_late', info.run, tick, {
                      family: 'field_cast_too_late', id, run: info.run, names,
                      ruled_out: ruledOut, bad_side: 'B',
                      verification: 'shield cast simulated (pre-spawn hit in B, spawned-field interception in A); synthetic ball from a same-split foe-owned donor',
                      evidence: { ball_id: donor.ball.id, synthetic: true, owner: t0.name, donor_run: donor.run, donor_tick: donor.tick, donor_foe: donor.foe, arrives_B: arrB2, hit_tick_B: pre2.tUs, arrives_A: arrA2, arrival_track_A: post2.tUsA, field_meet_A: post2.tField, ready: ready2, formsAt: formsAt2, spawn_tick: sim2.spawnTick },
                      why: `We are John with ${t0.name}'s ${donor.ball.name} coming in (shot by ${t0.name} in ${donor.run}/${donor.tick}). The cast starts with our keys (about ${a.answerTicks ?? 10} ticks to reach the game) and the field spawns ${sim2.spawnTick} ticks from now (formsAt ${formsAt2}). In B the ball hits us in ${pre2.tUs} ticks — before the field spawns — so casting special_energy_shield now cannot protect us. In A the same ball is ${Math.round(gapA2 - gapB2)} farther out (${arrA2} ticks): the spawned field meets it first (tick ${post2.tField}) and the cast works. Cast it before the ball is this close.`,
                      A, B, diff: check.diff,
                    }, 0, {});
                  }
                }
              }
            }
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
  const picked = [], usedIds = new Set(), perRun = new Map(), perMatchup = new Map(), ticksByRun = new Map();
  const passes = [[1, 40, 6], [1, 15, limit], [2, 35, 12], [2, 15, limit], [3, 25, limit], [4, 20, limit], [MAX_PER_RUN, 10, limit], [MAX_PER_RUN, 1, limit]];
  for (const [maxRun, minTickGap, maxMatchup] of passes) {
    for (const c of ordered) {
      if (picked.length >= limit) break;
      if (usedIds.has(c.id)) continue;
      if ((perRun.get(c.run) ?? 0) >= maxRun) continue;
      const mu = `${c.names.me}_vs_${c.names.threats[0]}`;
      if ((perMatchup.get(mu) ?? 0) >= maxMatchup) continue;
      const ts = ticksByRun.get(c.run) ?? [];
      if (ts.some((t) => Math.abs(t - c._tick) < minTickGap)) continue;
      usedIds.add(c.id); picked.push(c);
      perRun.set(c.run, (perRun.get(c.run) ?? 0) + 1);
      perMatchup.set(mu, (perMatchup.get(mu) ?? 0) + 1);
      ts.push(c._tick); ticksByRun.set(c.run, ts);
    }
  }
  return picked;
}

const selected = { train: {}, dev: {} };
for (const split of ['train', 'dev']) for (const fam of FAMILIES) selected[split][fam] = selectDiverse(pools[split][fam], TARGETS[fam][split]);
const stripMeta = ({ _tick, _priority, _meta, ...row }) => row;
const trainOutRows = FAMILIES.flatMap((f) => selected.train[f]).map(stripMeta);
const devOutRows = FAMILIES.flatMap((f) => selected.dev[f]).map(stripMeta);
const usedTrainRuns = new Set(trainOutRows.map((r) => r.run));
const usedDevRuns = new Set(devOutRows.map((r) => r.run));
const overlapTrainDev = [...usedTrainRuns].filter((r) => usedDevRuns.has(r));
const overlapTrainTest = [...usedTrainRuns].filter((r) => testRuns.has(r));
const overlapDevTest = [...usedDevRuns].filter((r) => testRuns.has(r));
const perRunCapViolations = [];
for (const [splitName, byFam] of [['train', selected.train], ['dev', selected.dev]]) {
  for (const [fam, list] of Object.entries(byFam)) {
    const counts = new Map();
    for (const r of list) counts.set(r.run, (counts.get(r.run) ?? 0) + 1);
    for (const [run, n] of counts) if (n > MAX_PER_RUN) perRunCapViolations.push({ split: splitName, fam, run, n });
  }
}
const nonTaughtViolations = [...trainOutRows, ...devOutRows].filter((r) => !TAUGHT.has(r.names.me) || !r.names.threats.every((n) => TAUGHT.has(n))).length;
const mirrorViolations = [...trainOutRows, ...devOutRows].filter((r) => r.names.me.toLowerCase() === r.names.threats[0].toLowerCase()).length;
// Chair rule: a train line never references a val or sealed game anywhere in
// the line (bases, donors, receipts, why text); a dev line never references
// a train or sealed game. Scan the full lines, not just the run field.
const RUN_ID_RE = /20\d\d-\d\d-\d\dT\d\d-\d\d-\d\d/g;
const allowedRuns = { train: trainRuns, dev: devRuns };
const splitRefViolations = [];
for (const [splitName, list] of [['train', trainOutRows], ['dev', devOutRows]]) {
  for (const r of list) {
    const refs = new Set(JSON.stringify(r).match(RUN_ID_RE) ?? []);
    for (const ref of refs) {
      if (!allowedRuns[splitName].has(ref)) splitRefViolations.push({ split: splitName, id: r.id, ref });
    }
  }
}
if (overlapTrainDev.length || overlapTrainTest.length || overlapDevTest.length || perRunCapViolations.length || nonTaughtViolations || mirrorViolations || splitRefViolations.length) {
  console.error('INTEGRITY CHECK FAILED:', JSON.stringify({ overlapTrainDev, overlapTrainTest, overlapDevTest, perRunCapViolations, nonTaughtViolations, mirrorViolations, splitRefViolations: splitRefViolations.slice(0, 20) }, null, 2));
  process.exit(1);
}
mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(TRAIN_OUT, trainOutRows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
writeFileSync(DEV_OUT, devOutRows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

const summarizeSplit = (list) => {
  const diffCounts = {}, runs = new Set(), matchups = new Set(), perRun = new Map();
  for (const r of list) {
    runs.add(r.run); matchups.add(`${r.names.me}_vs_${r.names.threats[0]}`);
    perRun.set(r.run, (perRun.get(r.run) ?? 0) + 1);
    for (const p of r.diff) diffCounts[p] = (diffCounts[p] ?? 0) + 1;
  }
  return { pairs: list.length, distinctRuns: runs.size, distinctMatchups: matchups.size, maxPerRun: perRun.size ? Math.max(...perRun.values()) : 0, diffPathCounts: Object.fromEntries(Object.entries(diffCounts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) };
};
const familyReport = {};
for (const fam of FAMILIES) {
  familyReport[fam] = {
    target: TARGETS[fam],
    train: summarizeSplit(selected.train[fam]),
    dev: summarizeSplit(selected.dev[fam]),
    poolSizes: { train: pools.train[fam].length, dev: pools.dev[fam].length },
    allowedDiffRationale: AUDIT_SPEC[fam].rationale,
    dropReasons: auditDrops[fam],
    funnel: {
      train: { ...{ entered: 0, considered: 0, pooled: 0, drops: {} }, ...(funnels.train[fam] ?? {}), kept: selected.train[fam].length },
      dev: { ...{ entered: 0, considered: 0, pooled: 0, drops: {} }, ...(funnels.dev[fam] ?? {}), kept: selected.dev[fam].length },
    },
  };
}
const report = {
  outputs: { train: TRAIN_OUT, dev: DEV_OUT },
  totals: {
    trainPairs: trainOutRows.length, devPairs: devOutRows.length,
    trainDistinctRuns: usedTrainRuns.size, devDistinctRuns: usedDevRuns.size,
    scannedRuns, scannedTicks,
    totalDropped: Object.values(auditDrops).reduce((s, x) => s + x.dropped, 0),
    normalBallDonors: { train: NORMAL_DONORS.train.length, dev: NORMAL_DONORS.dev.length },
    strongBallDonors: { train: STRONG_DONORS.train.length, dev: STRONG_DONORS.dev.length },
  },
  supersede: {
    note: 'shot_into_fire_run supersedes normal_ball_into_fire_run and field_blocks_shot supersedes field_returns_normal_ball (both still built by training/build-flips-knowledge.mjs, which was left untouched); drop the old families at select time (select_flips.py) or the two copies train twice.',
    old_families: ['normal_ball_into_fire_run', 'field_returns_normal_ball'],
  },
  open_questions: [
    'Freeze summon_sword (spawns the flying ice sword 213): the move is a utility special the frame simulator does not model, so no 213 pairs are built here. 213 itself is classified a flying weapon by objectThing (state 1002, frames 40-45) — a proposed diff to engine-targets.mjs would model the summon as a ranged move spawning 213 (spawn at the profile wpoint, speed from the weapon header) and let it join thrown_weapon_vs_strong_ball / thrown_weapon_into_strike.',
    'field_cast_too_late readiness is the shield spawn tick from the simulated cast on the B board (answer-delayed keys plus cast startup from frame data), cross-checked against the taught keys_in_ticks + formsAt sum; both sides gated to answer delays of 8 ticks or less so the pushed-out A ball stays inside the danger list 200-range window.',
    'field_blocks_shot lifetime: the logged wall carries the live kind-9 box but no frame or clock, so only a freshly cast field (wall half 5/9.5 = object frames 60/61, the first ticks of its life) is admitted — a mid-life field could expire before the shot arrives and the logs cannot rule that out. If the funnel shows this starves the family, the fix is a logged field clock (engine-side), not a looser gate.',
  ],
  overlapChecks: {
    train_x_dev: overlapTrainDev.length, train_x_test: overlapTrainTest.length, dev_x_test: overlapDevTest.length,
    cross_split_line_refs: splitRefViolations.length,
    per_run_cap_violations: perRunCapViolations.length, non_base_fighter_rows: nonTaughtViolations, mirror_rows: mirrorViolations,
  },
  families: familyReport,
};
writeFileSync(`${OUT_DIR}/build-flips-reverse-field-report.json`, JSON.stringify(report, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(report, null, 2));
