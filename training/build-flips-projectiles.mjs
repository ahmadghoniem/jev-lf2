import { drawnStop } from './stop-draw.mjs';
import { fileURLToPath as repoPath } from 'node:url';
const REPO = repoPath(new URL('../', import.meta.url)).split(String.fromCharCode(92)).join('/').replace(/[/]$/, '');
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { savedArena } from './history.mjs';
import { engineTargets } from './engine-targets.mjs';
import { EXPLOSION_REACH, MP_MARGIN, marginOk, marginReceipt } from './pair-margins.mjs';
import { keptOut, overnight, runOrder } from './kept-out.mjs';

const H = new URL('../src', import.meta.url).href;
const { offer, studentPolicy } = await import(`${H}/executor/policies.mjs`);
const { reachStopFor } = await import(`${H}/executor/actions.mjs`);
const { semanticState, ownObjects, doing, unhittable, Z_TOLERANCE, resetFrameMemory } = await import(`${H}/state/arena.mjs`);
const { setMenuFiltersOff, label } = await import(`${H}/state/options.mjs`);
const { studentCopy, TAUGHT, withoutSaid } = await import(`${H}/state/student.mjs`);
const { isNormalBallMove, isBallShotMove } = await import('./paid-cancel.mjs');
const { ballSpent, ticksToMeet } = await import(`${H}/state/enemykit.mjs`);
const { incoming, inboundWeapon } = await import(`${H}/executor/reflex.mjs`);
const { profileFor, framesFor, index } = await import(`${H}/lf2data/tables.mjs`);
const { contactReach, nextHit, BODY_HALF } = await import(`${H}/lf2data/frames.mjs`);
const { BOT, LINE_Z } = await import(`${H}/state/bot.mjs`);

const RUNS_DIR = `${REPO}/runs`;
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
const TRAIN_OUT = `${OUT_DIR}/flips-train-projectiles.jsonl`;
const DEV_OUT = `${OUT_DIR}/flips-dev-projectiles.jsonl`;
const TRAIN_CUTOFF = '2026-11-22';
const MAX_PER_RUN = 5;

const TARGETS = {
  ball_overlap_miss:               { train: 300, dev: 40, heldOut: false },
  incoming_piercing_vs_our_normal: { train: 300, dev: 40, heldOut: false },
  punch_back_vs_strong_ball:       { train: 300, dev: 40, heldOut: false },
  unblockable_incoming:            { train: 300, dev: 120, heldOut: false },
  standing_field_between:          { train: 300, dev: 40, heldOut: false },
  mp_unaffordable_special:         { train: 440, dev: 40, heldOut: false },
  block_from_behind:               { train: 0,   dev: HAS_SPLIT ? 0 : 40, heldOut: !HAS_SPLIT },
  flip_air_invulnerable:           { train: HAS_SPLIT ? 200 : 0, dev: 40, heldOut: !HAS_SPLIT },
};
const FAMILIES = Object.keys(TARGETS);
const HELD_OUT_FAMILIES = new Set(FAMILIES.filter((f) => TARGETS[f].heldOut));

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

// One miss distance per move, read off the move (computed once in
// src/lf2data/profile.mjs). Never recomputed here.
const spawnDeadzoneFor = (move) => move?.spawnDeadzone ?? null;

// Chair 12-12 D7: threshold sides use HP/MP values the game actually produced
// for that fighter in the base moment's own run (same run => same split, zero
// leak surface), each with a run/tick receipt. `key` is 'hp' or 'mp'.
function observedRunVals(frames) {
  const byName = new Map();
  for (const { tick, arena } of frames) {
    const me = arena?.me;
    if (me?.name && Number.isFinite(me.hp) && Number.isFinite(me.mp)) {
      if (!byName.has(me.name)) byName.set(me.name, []);
      byName.get(me.name).push({ tick, hp: me.hp, mp: me.mp });
    }
  }
  return byName;
}
// Largest observed value <= cap (the base moment's own value preferred when
// it qualifies), all with receipts.

// Data check (the owner, 12-05: "i'd want some data checks so we don't run into problems like these"): an injected
// projectile must be one the enemy can fire, from his own frames' opoints. The retired piercing family put John's and
// Henry's balls into any fight; auditPair now drops such a pair (`foe_does_not_own_object` in the summary).
const OWNERS = new Map();
for (const row of index.filter((r) => r.type === 0)) {
  for (const f of Object.values(framesFor(row.id) ?? {})) {
    for (const o of [].concat(f?.opoint ?? [])) {
      if (o?.oid != null) (OWNERS.get(o.oid) ?? OWNERS.set(o.oid, new Set()).get(o.oid)).add(row.id);
    }
  }
}
const FOREIGN = new WeakSet(), FOREIGN_ASKS = new WeakSet();

const ballStateOf = (ball) => framesFor(ball.id)?.[ball.frame]?.state ?? null;
const ballClsOf = (ball) => {
  const s = ballStateOf(ball);
  return s === 3006 ? 'piercing' : s === 3005 ? 'breaker' : s === 3000 ? 'normal' : null;
};
const isRealInboundBall = (o, t0) => !!o && o.hostile !== false && (o.closing || o.inFlight)
  && !o.passed && !o.carried && !ballSpent(o) && o.group === t0.team && OWNERS.get(o.id)?.has(t0.id);

// Real John energy-disk donors: hostile biscuits owned by a real John foe.
// The piercing family transplants a donor disk onto a real john_ball moment at
// the same geometry; both sides record their source run/tick and engine proof.
// BLAST_DONORS are the reverse: John's real energy blasts (200), transplanted
// onto a real disk moment for the reverse direction. Same-split only (12-11).
const BISCUIT_DONORS = [];
const BLAST_DONORS = [];
const BISCUIT_USED = new Set();
const BLAST_USED = new Set();
let BISCUIT_READY = false;
function ensureBiscuitDonors() {
  if (BISCUIT_READY) return;
  BISCUIT_READY = true;
  const perRun = new Map();
  const perSplitKind = new Map();
  const spOf = (run) => (devRuns.has(run) ? 'dev' : trainRuns.has(run) ? 'train' : null);
  // Donor caps are per split (12-11): the scan walks newest-first and train
  // runs are newer, so a flat cap fills with train donors and dev gets none.
  // Same-split donors are required, so each split keeps its own share.
  const takeSp = (run, kind) => {
    const sp = spOf(run);
    if (!sp) return false;
    if ((perRun.get(`${run}:${kind}`) ?? 0) >= 12) return false;
    const cap = sp === 'train' ? 300 : 120;
    if ((perSplitKind.get(`${sp}:${kind}`) ?? 0) >= cap) return false;
    perRun.set(`${run}:${kind}`, (perRun.get(`${run}:${kind}`) ?? 0) + 1);
    perSplitKind.set(`${sp}:${kind}`, (perSplitKind.get(`${sp}:${kind}`) ?? 0) + 1);
    return true;
  };
  for (const info of catalog) {
    if (info.source !== 'arena' || info.isMirrorRun) continue;
    let text;
    try { text = readFileSync(`${RUNS_DIR}/${info.run}/judgements.jsonl`, 'utf8'); } catch { continue; }
    for (const l of text.split('\n')) {
      if (!l) continue;
      let j; try { j = JSON.parse(l); } catch { continue; }
      const a0 = savedArena(info.run, j.arena, j.tick);
      const f0 = a0?.threats?.[0];
      if (!a0?.me || !f0 || f0.name !== 'John') continue;
      if (!TAUGHT.has(a0.me.name)) continue;
      if ((a0.threats?.length ?? 0) !== 1) continue;
      for (const o of [...(a0.energy ?? []), ...(a0.flying ?? [])]) {
        if (!isRealInboundBall(o, f0)) continue;
        const cls = ballClsOf(o);
        if (o.id === 214 && cls === 'piercing') {
          if (!takeSp(info.run, 'disk')) continue;
          BISCUIT_DONORS.push({
            run: info.run, tick: j.tick, meName: a0.me.name,
            ball: { id: o.id, name: o.name, frame: o.frame, speed: o.speed },
          });
        } else if (o.id === 200 && cls === 'normal') {
          if (!takeSp(info.run, 'blast')) continue;
          BLAST_DONORS.push({
            run: info.run, tick: j.tick, meName: a0.me.name,
            ball: { id: o.id, name: o.name, frame: o.frame, speed: o.speed },
          });
        }
        if (BISCUIT_DONORS.length >= 600 && BLAST_DONORS.length >= 600) return;
      }
    }
  }
}
// Ordered blast donors for the reverse direction: same-run fresh first,
// then any fresh same-split donor, then a reused same-split donor.
const blastCands = (run) => {
  const want = devRuns.has(run) ? 'dev' : 'train';
  const inSplit = BLAST_DONORS.filter((d) => {
    const s = devRuns.has(d.run) ? 'dev' : trainRuns.has(d.run) ? 'train' : null;
    return s === want;
  });
  const key = (d) => `${d.run}/${d.tick}`;
  const sameFresh = inSplit.filter((d) => d.run === run && !BLAST_USED.has(key(d)));
  const otherFresh = inSplit.filter((d) => d.run !== run && !BLAST_USED.has(key(d)));
  const used = inSplit.filter((d) => BLAST_USED.has(key(d)));
  return [...sameFresh, ...otherFresh, ...used].slice(0, 6);
};
// Ordered disk donors for one base moment: same-run fresh first, then any
// fresh same-split donor, then (12-11) a reused same-split donor. Disks are
// rare; refusing reuse leaves real base moments with no B side at all.
const biscuitCands = (run) => {
  const want = devRuns.has(run) ? 'dev' : 'train';
  const inSplit = BISCUIT_DONORS.filter((d) => {
    const s = devRuns.has(d.run) ? 'dev' : trainRuns.has(d.run) ? 'train' : null;
    return s === want;
  });
  const key = (d) => `${d.run}/${d.tick}`;
  const sameFresh = inSplit.filter((d) => d.run === run && !BISCUIT_USED.has(key(d)));
  const otherFresh = inSplit.filter((d) => d.run !== run && !BISCUIT_USED.has(key(d)));
  const used = inSplit.filter((d) => BISCUIT_USED.has(key(d)));
  return [...sameFresh, ...otherFresh, ...used].slice(0, 6);
};

function buildStudentAsk(arena, character, { filtersOff = [] } = {}) {
  const foreign = [...(arena.energy ?? []), ...(arena.flying ?? [])].some((o) => FOREIGN.has(o));
  const ask = buildStudentAskInner(arena, character, { filtersOff });
  if (foreign) FOREIGN_ASKS.add(ask);
  return ask;
}

// Draw the distance and choose the wording from the original moment, before either MP edit.
// Otherwise crossing the cheapest shot's price changes "close the distance" on just one board.
function buildMpPair(arena, profile, low, high) {
  const base = drawnStop(arena);
  const reachStop = reachStopFor(base, profile, base.threats[0]);
  return [low, high].map((mp) => buildStudentAsk({ ...base, reachStop, me: { ...base.me, mp } }, base.me.name));
}

function buildStudentAskInner(arena, character, { filtersOff = [] } = {}) {
  setMenuFiltersOff(filtersOff);
  try {
    const profile = profileFor(character);
    resetFrameMemory();
    const a = { ...drawnStop(arena), nearest: arena.threats?.[0]?.gap ?? Infinity };
    const rawOptions = offer(a, profile);
    const policy = studentPolicy({ model: 'flips-projectiles', audience: 'cloud', readyInMs: () => 0 }, profile);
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

const AUDIT_SPEC = {
  ball_overlap_miss: {
    required: ['state.threats[0].distance'],
    allowed: (p) => p === 'state.threats[0].distance',
    rationale: 'state.threats[0].distance (overlapping inside spawnDeadzone vs outside deadzone inside punch reach). Zero instruction or option text diffs.',
  },
  incoming_piercing_vs_our_normal: {
    required: ['state.danger[0].what'],
    allowed: (p) => p === 'state.danger[0].what' || p === 'state.danger[0].arrives_in_ticks'
      || p === 'options.punch',
    rationale: "John's energy blast versus his energy disk changes state.danger[0].what and, when their speeds differ, arrives_in_ticks, plus the punch eta the menu prints against each (legitimate punchBallText, as in reflect). Zero instruction or other option diffs.",
  },
  punch_back_vs_strong_ball: {
    required: ['state.danger[0].what'],
    allowed: (p) => p === 'state.danger[0].what' || p === 'state.danger[0].arrives_in_ticks',
    rationale: 'state.danger[0].what ("a normal ball" vs "a piercing ball" / "a ball-breaker") with enemy inside punch reach so punch swings immediately. Zero instruction or option text diffs.',
  },
  unblockable_incoming: {
    required: ['state.threats[0].move'],
    allowed: (p, _profile, meta) => {
      return p === 'state.threats[0].move' || p === 'options.rush_attack';
    },
    rationale: 'Deep punch (bdefend=30) vs run_attack (bdefend=65 > 60): threats[0].move + legitimate rush_attack window timing. Zero instruction diffs.',
  },
  standing_field_between: {
    required: ['state.danger'],
    allowed: (p) => p === 'state.danger',
    rationale: 'state.danger only (exact addition of { what: "force field", distance, side: "front", line, line_gap } from standing itr kind 9). Zero instruction or option text diffs.',
  },
  mp_unaffordable_special: {
    required: ['state.me.mp'],
    allowed: (p) => p === 'state.me.mp',
    rationale: 'state.me.mp only (strictly below vs at/above a single offered special MP cost, non-held fighters). Zero instruction or option text diffs.',
  },
  block_from_behind: {
    required: ['state.me.facing', 'state.threats[0].side'],
    allowed: (p) => (
      p === 'state.me.facing'
      || p === 'state.threats[0].side'
      || p === 'options.close_distance'
      || ['options.close_in', 'options.close_distance'].includes(p)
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

// The retired counterfactual test's 129 games are released to train (owner 12-19,
// L25); their moments are no longer held out, so no scan or integrity check
// references the retired test list any more.
const baseDevRuns = readRunSet(BASE_DEV_PATH, (r) => r.run);
const baseTrainRuns = readRunSet(BASE_TRAIN_PATH, (r) => r.run);
const priorSplitRuns = new Set();
for (const p of PRIOR_SPLIT_PATHS) {
  for (const r of readRunSet(p, (row) => row.run || row.id?.split('/')[0])) priorSplitRuns.add(r);
}
const forbiddenEverywhere = new Set([...(HAS_SPLIT ? [] : baseDevRuns)]);
const usedByAnyOtherSplit = new Set([...baseDevRuns, ...baseTrainRuns, ...priorSplitRuns]);

const allRunDirs = runOrder(readdirSync(RUNS_DIR).filter((d) => /^2026-/.test(d) && !forbiddenEverywhere.has(d)));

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

for (const r of catalog) {
  if (r.untouched && (!r.preCutoff || r.source === 'arena')) devRuns.add(r.run);
}
for (const r of catalog) {
  if (r.untouched && r.foe === 'John') devRuns.add(r.run);
}
assignToDev((r) => r.foe === 'Deep', 25);
assignToDev((r) => r.foe === 'Freeze', 20);
assignToDev((r) => ['Henry', 'Woody', 'Davis', 'Dennis', 'Deep', 'John', 'Firen', 'Freeze'].includes(r.me), 60);
assignToDev(() => true, 30);

for (const r of catalog) {
  if (!devRuns.has(r.run) && r.preCutoff) trainRuns.add(r.run);
}
if (HAS_SPLIT) {
  const val = new Set(SPLIT.val); devRuns.clear(); trainRuns.clear();
  const sealed = keptOut(SPLIT);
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
      const a = savedArena(run, j.arena, j.tick);
      const t0 = a?.threats?.[0];
      if (!a?.me || !t0 || !a.me.name || !t0.name) continue;
      if (!TAUGHT.has(a.me.name) || !TAUGHT.has(t0.name)) continue;
      if ((a.threats?.length ?? 0) !== 1) continue;
      if ((a.me.hp ?? 0) <= 0 || (t0.hp ?? 0) <= 0) continue;
      // John's heal orb is off the menu since 12-15, so a moment that still shows one no longer happens (the owner, 12-27).
      if (ownObjects(a).some((o) => o.what === 'heal orb')) continue;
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
      aligned: Math.abs(dz) <= LINE_Z,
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

const OVERLAP_FIGHTERS = new Set(['Henry', 'Woody', 'Davis', 'Dennis', 'Deep', 'John']);
const NORMAL_BALL_FIGHTERS = new Set(['Woody', 'Davis', 'Firen', 'Freeze', 'Dennis', 'Deep', 'John']);
const PUNCH_BALL_FIGHTERS = new Set(['Woody', 'Davis', 'Firen', 'Freeze', 'Dennis', 'John']);
// Firen and Dennis joined on 12-16, once their held moves stopped printing a run length that changed with MP.
const NON_HELD_FIGHTERS = new Set(['Henry', 'Woody', 'Davis', 'Louis', 'Freeze', 'Deep', 'John', 'Rudolf', 'Firen', 'Dennis']);

// mp_unaffordable_special teaches "fails below its price, works above it". A move that does nothing on the board where
// it is affordable must not be taught as working there (the owner, 12-14, session ffb9f88e:3480: "the training data told
// Woody to teleport to an ally that is not there ... They shouldn't be getting that much emphasis"; data-t8 had
// teleport-to-ally on 11 pairs and heal-ally on 15, every good board with `phase.allies: 0`, and Henry's flute on 11,
// every one against a single enemy: "it's not really wise to use [the flute] against one enemy"). Since 12-14 the games
// are one-on-one only ("i'd drop the ally related matters"): the teleport to an ally is never offered, and the heal orb
// heals whoever touches it first, which MP alone does not settle, so neither is ever an MP pair's move.
const NEVER_MP_PAIR = new Set(['heal_ally', 'teleport_to_ally']);
function worksOnBoard(move, arena) {
  if (NEVER_MP_PAIR.has(move.effect)) return false;
  if (move.effect === 'lift') return (arena.threats ?? []).length >= 2;
  return true;
}
// An even spread across specials (the owner, 12-14: Henry had 43/43/42 pairs on three specials while others had 2).
// While pooling, the candidate whose special has been ruled out least so far is taken first; at selection
// (`selectDiverse`), no special, counting every move a pair rules out, appears in more than this many pairs per split.
// The cap is applied at selection, not while pooling, so the per-run limits there still have runs to choose from
// (Neon's review 8bd8b551: capping the pool left 2-4 runs per special and starved a dev special to 0).
// Counted by the price the pair tests (12-26): far short of John's heal every other special of his is short too, and counting
// those used up their own limits and left the heal 8 pairs and Firen's explosion 4, the two he most often picks unpaid.
const MP_PAIRS_PER_SPECIAL = { train: 12, dev: 4 };
const mpPooledByMove = new Map(), mpTested = new Map();
// The pairs of one special spread over the whole range: "can't pay" boards from near 0 up to its price less the margin, "can
// pay" boards from its price plus the margin up to 500, one slice of about 50 MP after the other (F64: he learned the MP values
// the pairs showed, not "350 or more", and picked the heal unpaid 6.5% of the time 40+ MP away from the nearest pair, 1.4% nearer).
// Only the tested price keeps the margin. Asking it of every price of the fighter had shut 51-124 MP out for John.
const MP_SLICE = 50, mpSlices = new Map();
const slicesBelow = (cost) => Math.max(1, Math.round((cost - MP_MARGIN) / MP_SLICE));
const sliceBelow = (cost, mp) => Math.min(slicesBelow(cost) - 1, Math.floor(mp / ((cost - MP_MARGIN + 1) / slicesBelow(cost))));
const slicesAbove = (cost) => Math.max(1, Math.min(4, Math.round((500 - cost - MP_MARGIN) / MP_SLICE)));
const sliceAbove = (cost, mp) => Math.min(slicesAbove(cost) - 1, Math.floor((mp - cost - MP_MARGIN) / ((501 - cost - MP_MARGIN) / slicesAbove(cost))));
// Picked unpaid far more often than any other (12-19 to 12-26, F63: 317 of 358, 219 of 247, 192 of 427), so twice the pairs.
const OFTEN_UNPAID = new Set(['John:special_heal_self', 'Firen:special_explosion', 'Freeze:special_icicle']);

function makeProjectile(a, { id, name, frame, gap, speed }) {
  const t0 = a.threats[0];
  const sign = t0.dx >= 0 ? 1 : -1;
  const dx = sign * gap;
  const ball = {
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
  if (!OWNERS.get(id)?.has(t0.id)) FOREIGN.add(ball);
  return ball;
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
    aligned: Math.abs(dz) <= LINE_Z,
    onScreen: true,
    half: 12,
    zHalf: 16,
    breaks: false,
    field: true,
    damage: 40,
    knocksDown: true,
  };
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
  if (overnight(run) && pools[split][fam].filter((r) => overnight(r.run)).length >= TARGETS[fam][split]) return false;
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
  if (info.foe === 'John' && pools.train.standing_field_between.length < TARGETS.standing_field_between.train * 3) return true;
  if (info.foe === 'Deep' && pools.train.unblockable_incoming.length < TARGETS.unblockable_incoming.train * 3) return true;
  if (info.foe === 'Freeze' && pools.train.unblockable_incoming.length < TARGETS.unblockable_incoming.train * 3) return true;
  return !splitPoolsFull('train') && info.source === 'ticks_full';
};

let scannedRuns = { train: 0, dev: 0 };
let scannedTicks = 0;
ensureBiscuitDonors();

for (const info of orderedCatalog) {
  const split = devRuns.has(info.run) ? 'dev' : trainRuns.has(info.run) ? 'train' : null;
  if (!split) continue;
  currentSplit = split;
  if (info.isMirrorRun) continue;
  if (!needRunFor(split, info)) continue;

  const frames = loadArenas(info);
  if (!frames.length) continue;
  scannedRuns[split]++;
  // Observed HP/MP per fighter for this run (D7 provenance).
  const runVals = observedRunVals(frames);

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

    if (OVERLAP_FIGHTERS.has(a.me.name) && myStand && !a.held
        && t0.onScreen !== false && t0.aligned && !unhittable(t0)
        && (tDoing === 'neutral' || tDoing === 'walking')
        && cleanLane
        && a.me.x >= 80 && a.me.x <= (info.stageWidth ?? 1500) - 80
        && canCollect(split, 'ball_overlap_miss', info.run, tick, 20)) {
      const gapA = 4 + (varIdx % 4);
      const plainReach = profile.basicAttack?.kind === 'melee' ? profile.basicAttack.reach : 45;
      const gapB = a.me.name === 'Deep' ? 22 + (varIdx % 5)
        : a.me.name === 'John' ? 32 + (varIdx % 6)
        : 26 + (varIdx % 8);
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
        const dead = spawnDeadzoneFor(m);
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

    // Real evidence only: A is a real moment with John's real energy blast
    // (200) inbound and owned by him (on screen or off: disks and blasts fly
    // in from off screen, and the simulator plus audit decide); B keeps the same foe and geometry but
    // the ball is a real piercing energy disk (214) from a donor John moment.
    // Contact is proven per side: our normal ball stops both in A, while the
    // disk goes on in B (px.js B1/B2 rank rule).
    if (source === 'arena' && NORMAL_BALL_FIGHTERS.has(a.me.name) && t0.name === 'John' && myStand && !a.held
        && !unhittable(t0)
        && (a.walls || []).every((w) => !w.field)
        && canCollect(split, 'incoming_piercing_vs_our_normal', info.run, tick, 20)) {
      const live = [...(a.energy ?? []), ...(a.flying ?? []), ...(a.ownEnergy ?? [])];
      const ours = live.filter((o) => o.group === a.me.team);
      const theirs = live.filter((o) => isRealInboundBall(o, t0))
        .sort((p, q) => p.gap - q.gap);
      const baseBall = ours.length === 0 && theirs.length >= 1 && theirs[0].id === 200
        && (theirs[0].zGap ?? 99) <= 20 && theirs[0].infront && theirs[0].gap >= 100 ? theirs[0] : null;
      const donors = baseBall ? biscuitCands(info.run) : [];
      if (baseBall && !donors.length) recordDrop('incoming_piercing_vs_our_normal', 'no_donor_for_foe');
      if (baseBall && donors.length) {
        const meFace = { ...a.me, facing: faceThreat };
        const tFace = syncThreat({ ...t0, frame: 0, waiting: 0, infront: true });
        // Counterfactual asks use the current loop's timing (answerTicks 2,
        // as the ticks-path builders assume), not the recorded model's latency
        // (8-10 ticks on old runs): a head-on interception sim never meets when
        // our ball spawns after theirs already arrived.
        const arenaA = { ...a, me: meFace, threats: [tFace], answerTicks: 2 };
        const A = buildStudentAsk(arenaA, a.me.name);
        const candidates = Object.keys(A.options).filter((k) => {
          if (!(k in A.options)) return false;
          const m = moveForOptionKey(profile, k);
          if (!m || !isNormalBallMove(m)) return false;
          if (!((m.mp ?? 0) <= a.me.mp || !!m.allowedWhenShort)) return false;
          // Our ball must reach the incoming ball: out-of-range shots never
          // meet it in the simulator (12-11: most no_meeting drops).
          return !m.range || m.range >= baseBall.gap;
        });
        const sub = (opts, ks) => Object.fromEntries(ks.map((k) => [k, opts[k]]));
        const targetA = engineTargets(arenaA, profile, sub(A.options, candidates), []);
        const aOk = candidates.filter((k) => targetA[k]?.values?.meet_ours === 'stops' && targetA[k]?.values?.meet_theirs === 'stops');
        if (!aOk.length) recordDrop('incoming_piercing_vs_our_normal', 'a_no_meeting_in_sim');
        const nearBaseA = (ds) => (ds ?? []).some((d) => d.what === 'a normal ball' && Math.abs(d.distance - Math.round(baseBall.gap)) <= 8);
        if (aOk.length && !nearBaseA(A.state.danger)) recordDrop('incoming_piercing_vs_our_normal', 'a_danger_not_normal');
        // The disk flies a lower lane than every normal ball (disk box.y 2 vs
        // 14-65 for our shots): at the blast's exact height the boxes touch at
        // best edge-on, which the engine's strict overlap excludes. Nudge the
        // transplanted disk's height (x/z gap and danger distance identical,
        // within 12px) until the simulator meets it with our ball; the shift
        // is recorded in evidence. The B1/B2 rank rule itself is height-free.
        const SHIFTS = [0, 3, 6, 9, 12, -3, -6];
        let done = false;
        for (const donor of donors) {
          if (done) break;
          for (const dy of SHIFTS) {
            if (done) break;
          const bB = {
            ...baseBall, id: donor.ball.id, name: donor.ball.name, frame: donor.ball.frame,
            speed: donor.ball.speed, pace: donor.ball.speed, y: baseBall.y + dy,
          };
          const swapBall = (list) => (list ?? []).map((o) => (o === baseBall ? bB : o));
          const arenaB = { ...a, me: meFace, threats: [tFace], answerTicks: 2, energy: swapBall(a.energy), flying: swapBall(a.flying), ownEnergy: swapBall(a.ownEnergy) };
          const targetB = engineTargets(arenaB, profile, sub(A.options, aOk.filter((k) => k in A.options)), []);
          const ruledOut = aOk.filter((key) => {
            const second = targetB[key]?.values;
            const ok = second?.meet_ours === 'stops' && second?.meet_theirs === 'goes_on';
            if (!ok) recordDrop('incoming_piercing_vs_our_normal', !second?.meet_ours ? 'b_no_meeting_in_sim' : 'b_collision_not_confirmed');
            return ok;
          });
          if (!ruledOut.length) continue;
          const B = buildStudentAsk(arenaB, a.me.name);
          if (!ruledOut.every((k) => k in B.options)) { recordDrop('incoming_piercing_vs_our_normal', 'b_option_key_mismatch'); continue; }
          const nearBase = (ds, what) => (ds ?? []).some((d) => (d.what === what || d.what?.startsWith(what + ' ')) && Math.abs(d.distance - Math.round(baseBall.gap)) <= 8);
          if (!nearBase(A.state.danger, 'a normal ball') || !nearBase(B.state.danger, 'a piercing ball')) { recordDrop('incoming_piercing_vs_our_normal', 'b_danger_mismatch'); continue; }
          {
            const check = auditPair('incoming_piercing_vs_our_normal', A, B, ruledOut, profile);
            if (check.ok) {
              BISCUIT_USED.add(`${donor.run}/${donor.tick}`);
              done = true;
              recordCollected(split, 'incoming_piercing_vs_our_normal', info.run, tick, {
                family: 'incoming_piercing_vs_our_normal', id, run: info.run, names,
                verification: 'frame_simulator',
                evidence: {
                  A: { run: info.run, tick, foe: 'John', ball: { id: 200, name: 'john_ball', frame: baseBall.frame }, owner: 'John', meet: Object.fromEntries(ruledOut.map((k) => [k, targetA[k].values])) },
                  B: { run: donor.run, tick: donor.tick, foe: 'John', ball: { id: 214, name: 'john_biscuit', frame: donor.ball.frame }, owner: 'John', y_shift: dy, meet: Object.fromEntries(ruledOut.map((k) => [k, targetB[k].values])) },
                },
                ruled_out: ruledOut, bad_side: 'B',
                why: `John's real energy blast (200) at ${Math.round(baseBall.gap)} (A) vs John's real piercing energy disk (214) from ${donor.run}/${donor.tick} at the same geometry (B). The simulator meets our normal ball(s) [${ruledOut.join(', ')}] with each: both vanish in A, the disk goes on in B.${dy ? ` The disk rides ${dy}px off the blast's height so the lanes meet (x/z gap identical); the B1/B2 rank rule is height-free.` : ''}`,
                A, B, diff: check.diff,
              }, prioBase, { source });
            }
          }
          }
        }
      }
    }

    // Reverse direction: B is a real moment with John's real piercing disk
    // (214) inbound; A keeps the same foe and geometry but the ball is John's
    // real energy blast (200) from a same-split donor moment at the base
    // position (foe on screen or off, as above). Same simulator proof (both vanish in A, the disk goes on).
    if (source === 'arena' && NORMAL_BALL_FIGHTERS.has(a.me.name) && t0.name === 'John' && myStand && !a.held
        && !unhittable(t0)
        && (a.walls || []).every((w) => !w.field)
        && canCollect(split, 'incoming_piercing_vs_our_normal', info.run, tick, 20)) {
      const live = [...(a.energy ?? []), ...(a.flying ?? []), ...(a.ownEnergy ?? [])];
      const ours = live.filter((o) => o.group === a.me.team);
      const theirs = live.filter((o) => isRealInboundBall(o, t0))
        .sort((p, q) => p.gap - q.gap);
      const baseBall = ours.length === 0 && theirs.length >= 1 && theirs[0].id === 214
        && (theirs[0].zGap ?? 99) <= 20 && theirs[0].infront && theirs[0].gap >= 100 ? theirs[0] : null;
      const donors = baseBall ? blastCands(info.run) : [];
      if (baseBall && !donors.length) recordDrop('incoming_piercing_vs_our_normal', 'no_donor_for_foe');
      if (baseBall && donors.length) {
        const meFace = { ...a.me, facing: faceThreat };
        const tFace = syncThreat({ ...t0, frame: 0, waiting: 0, infront: true });
        const arenaB = { ...a, me: meFace, threats: [tFace], answerTicks: 2 };
        const B = buildStudentAsk(arenaB, a.me.name);
        const candidates = Object.keys(B.options).filter((k) => {
          if (!(k in B.options)) return false;
          const m = moveForOptionKey(profile, k);
          if (!m || !isNormalBallMove(m)) return false;
          if (!((m.mp ?? 0) <= a.me.mp || !!m.allowedWhenShort)) return false;
          return !m.range || m.range >= baseBall.gap;
        });
        const sub = (opts, ks) => Object.fromEntries(ks.map((k) => [k, opts[k]]));
        const targetB = engineTargets(arenaB, profile, sub(B.options, candidates), []);
        const bOk = candidates.filter((k) => targetB[k]?.values?.meet_ours === 'stops' && targetB[k]?.values?.meet_theirs === 'goes_on');
        if (!bOk.length) recordDrop('incoming_piercing_vs_our_normal', 'b_no_meeting_in_sim');
        // Same lane problem as forward, mirrored: the transplanted blast
        // flies a different height than the real disk it replaces. Nudge its
        // height (x/z gap identical, within 24px) until the simulator meets
        // it with our ball; the shift is recorded in evidence.
        const SHIFTS = [0, 6, 12, 18, 24, -6, -12];
        let done = false;
        for (const donor of donors) {
          if (done) break;
          for (const dy of SHIFTS) {
            if (done) break;
            const bA = {
              ...baseBall, id: donor.ball.id, name: donor.ball.name, frame: donor.ball.frame,
              speed: donor.ball.speed, pace: donor.ball.speed, y: baseBall.y + dy,
            };
            const swapBall = (list) => (list ?? []).map((o) => (o === baseBall ? bA : o));
            const arenaA = { ...a, me: meFace, threats: [tFace], answerTicks: 2, energy: swapBall(a.energy), flying: swapBall(a.flying), ownEnergy: swapBall(a.ownEnergy) };
            const outA = engineTargets(arenaA, profile, sub(B.options, bOk), []);
            const ruledOut = bOk.filter((key) => {
              if (!(key in B.options)) return false;
              const first = outA[key]?.values, second = targetB[key]?.values;
              const ok = first?.meet_ours === 'stops' && first?.meet_theirs === 'stops'
                && second?.meet_ours === 'stops' && second?.meet_theirs === 'goes_on';
              if (!ok) recordDrop('incoming_piercing_vs_our_normal', !first?.meet_ours || !second?.meet_ours ? 'a_no_meeting_in_sim' : 'a_collision_not_confirmed');
              return ok;
            });
            if (!ruledOut.length) continue;
            const A = buildStudentAsk(arenaA, a.me.name);
            if (!ruledOut.every((k) => k in A.options)) continue;
            const nearBase = (ds, what) => (ds ?? []).some((d) => (d.what === what || d.what?.startsWith(what + ' ')) && Math.abs(d.distance - Math.round(baseBall.gap)) <= 8);
            if (nearBase(A.state.danger, 'a normal ball') && nearBase(B.state.danger, 'a piercing ball')) {
              const check = auditPair('incoming_piercing_vs_our_normal', A, B, ruledOut, profile);
              if (check.ok) {
                BLAST_USED.add(`${donor.run}/${donor.tick}`);
                done = true;
                recordCollected(split, 'incoming_piercing_vs_our_normal', info.run, tick, {
                  family: 'incoming_piercing_vs_our_normal', id, run: info.run, names,
                  verification: 'frame_simulator',
                  evidence: {
                    A: { run: donor.run, tick: donor.tick, foe: 'John', ball: { id: 200, name: 'john_ball', frame: donor.ball.frame }, owner: 'John', meet: Object.fromEntries(ruledOut.map((k) => [k, outA[k].values])) },
                    B: { run: info.run, tick, foe: 'John', ball: { id: 214, name: 'john_biscuit', frame: baseBall.frame }, owner: 'John', meet: Object.fromEntries(ruledOut.map((k) => [k, targetB[k].values])) },
                  },
                  ruled_out: ruledOut, bad_side: 'B',
                  why: `John's real energy blast (200) from ${donor.run}/${donor.tick} at ${Math.round(baseBall.gap)} (A) vs John's real piercing energy disk (214) at the same geometry (B). The simulator meets our normal ball(s) [${ruledOut.join(', ')}] with each: both vanish in A, the disk goes on in B.${dy ? ` The blast rides ${dy}px off the disk's height so the lanes meet (x/z gap identical); the B1/B2 rank rule is height-free.` : ''}`,
                  A, B, diff: check.diff,
                }, prioBase, { source });
              }
            }
          }
        }
      }
    }

    if (PUNCH_BALL_FIGHTERS.has(a.me.name) && myStand && !a.held
        && t0.onScreen !== false && t0.aligned && !unhittable(t0)
        && (tDoing === 'neutral' || tDoing === 'walking')
        && cleanLane
        && canCollect(split, 'punch_back_vs_strong_ball', info.run, tick, 20)) {
      const pReach = contactReach(profile.basicAttack);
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

    const unbCap = TARGETS.unblockable_incoming[split] * 2;
    if (t0.id === 1 && myStand && !a.held && t0.onScreen !== false && t0.aligned && !unhittable(t0)
        && (tDoing === 'neutral' || tDoing === 'walking' || tDoing === 'attacking' || tDoing === 'winding_up_attack')
        && cleanLane
        && canCollect(split, 'unblockable_incoming', info.run, tick, 20, 'deep_run_attack', unbCap)) {
      const gap = t0.gap <= 50 ? t0.gap : 38 + (varIdx % 12);
      varIdx++;
      const mkDeep = (frame, waiting) => syncThreat({
        ...t0, x: a.me.x + sign * gap, dx: sign * gap, gap, range: Math.hypot(gap, t0.dz),
        infront: true, facing: faceMe, frame, waiting,
      });
      const meClean = { ...a.me, frame: 0, waiting: 0, guard: 0, facing: faceThreat };
      // Chair 12-12: each board's hit is proved with engine timing at the
      // student's answer cadence (keys land tick 2), from frame data — never
      // displayed estimates. A: Deep's punch lands at T in [3,14] with us in
      // front and in reach and bdefend <= 30, so a timely block holds
      // (G1 block gate + G4 12-tick coverage). B: the run attack's bdefend
      // (65 > 60, read off its live frame) goes through any block (G1),
      // timing-independent. Sol's 2026-11-02T11-35-13/397 (punch in 4, keys
      // in 12) is decided the same way: arrival 4 with 2-tick student keys
      // blocks in time, so the pair is kept or dropped on the strike's own
      // terms, not the recorded latency's.
      const estA = nextHit(framesFor(t0.id), 60, 0, 90);
      const reachA = estA ? Math.max(estA.reach ?? 0, estA.sweep ?? 0) : 0;
      const estB = nextHit(framesFor(t0.id), 85, 1, 90);
      const blockInTimeA = !!estA && estA.ticks >= 3 && estA.ticks <= 14
        && (estA.bdefend ?? 99) <= 30 && gap <= reachA + BODY_HALF;
      const throughOnB = !!estB && (estB.bdefend ?? 0) > 60;
      if (!blockInTimeA) { recordDrop('unblockable_incoming', 'block_not_in_time_on_A'); }
      else if (!throughOnB) { recordDrop('unblockable_incoming', 'run_attack_not_through_on_B'); }
      else {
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
            why: `Deep's swing at distance ${Math.round(gap)}. In A (punch, bdefend=${estA.bdefend} <= 30, lands in ${estA.ticks}), a timely student block holds (G1 block gate + G4 12-tick coverage); in B (run_attack, frame 85->86, bdefend=${estB.bdefend} > 60), no block timing stops it (G1) and it goes through for 60 HP.`,
            A, B, diff: check.diff,
          }, prioBase, meta);
        }
      }
      }
    }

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
        .filter(([k]) => {
          const m = moveForOptionKey(profile, k);
          if (!m || !isBallShotMove(m)) return false;
          const affordable = (m.mp ?? 0) <= a.me.mp || !!m.allowedWhenShort;
          const reaches = !m.range || m.range >= t0.gap;
          return affordable && reaches;
        })
        .map(([k]) => k);
      if (ballKeys.length) {
        const check = auditPair('standing_field_between', A, B, ballKeys, profile);
        if (check.ok) {
          recordCollected(split, 'standing_field_between', info.run, tick, {
            family: 'standing_field_between', id, run: info.run, names, policy: 'owner_field_shot',
            ruled_out: ballKeys, bad_side: 'B',
            why: `A standing John force field sits at distance ${fGap} between us and John (${Math.round(t0.gap)}). The owner rules out shooting into its lane. On contact it returns ordinary reflectable balls and John's energy disk; Deep's energy blast, Henry's super arrow and ball-breakers vanish. Flame has no contact with the field.`,
            A, B, diff: check.diff,
          }, prioBase, { source });
        }
      }
    }

    if (NON_HELD_FIGHTERS.has(a.me.name) && myStand && !a.held
        && t0.onScreen !== false && !unhittable(t0)
        && canCollect(split, 'mp_unaffordable_special', info.run, tick, 25)) {
      // Every paid special, the cheapest ranged one and Davis's and Dennis's 40 MP balls included.
      const paidSpecials = (profile.moves ?? [])
        .filter((m) => m.category === 'special' && !m.needsWeapon && m.mp > 0 && !m.allowedWhenShort && !m.hpBelow)
        .sort((x, y) => x.mp - y.mp);
      // Chair 12-12 D7: both MP values are observed in this run for this fighter, with run/tick receipts. No synthesis.
      const vals = [...(Number.isFinite(a.me.mp) ? [{ mp: a.me.mp, tick }] : []), ...(runVals.get(a.me.name) ?? [])]
        .filter((v) => v.mp >= 0 && v.mp <= 500);
      const slot = (spec, side, slice) => `${split}:${a.me.name}:${label(spec)}:${side}:${slice}`;
      const leastFilled = (spec, side, keep, sliceOf) => {
        const bySlice = new Map();
        for (const v of vals) if (keep(v.mp)) { const s = sliceOf(spec.mp, v.mp); bySlice.set(s, [...(bySlice.get(s) ?? []), v]); }
        if (!bySlice.size) return null;
        const have = (s) => mpSlices.get(slot(spec, side, s)) ?? 0;
        const s = [...bySlice.keys()].reduce((x, y) => (have(y) < have(x) ? y : x));
        // Inside a slice, in turn the value nearest the price and the one farthest from it, so the values just short of the
        // price, which the earlier pairs taught well, stay covered.
        const near = (side === 'below') === (have(s) % 2 === 0);
        return bySlice.get(s).reduce((x, y) => ((near ? y.mp > x.mp : y.mp < x.mp) ? y : x));
      };
      const candidates = [];
      const used = (spec) => mpTested.get(`${split}:${a.me.name}:special_${label(spec)}`) ?? 0;
      for (const spec of paidSpecials) {
        if (!worksOnBoard(spec, a)) { recordDrop('mp_unaffordable_special', 'does_nothing_on_this_board'); continue; }
        // From many games: two or three games had filled the explosion's whole pool, and a game gives 5 pairs at most.
        if ((mpSlices.get(`${info.run}:${label(spec)}`) ?? 0) >= (OFTEN_UNPAID.has(`${a.me.name}:special_${label(spec)}`) ? 4 : 3)) continue;
        const lo = leastFilled(spec, 'below', (v) => v <= spec.mp - MP_MARGIN, sliceBelow);
        const hi = leastFilled(spec, 'above', (v) => v >= spec.mp + MP_MARGIN, sliceAbove);
        if (lo && hi && marginOk('mp', hi.mp, spec.mp, lo.mp)) {
          candidates.push({ spec, mpA: lo.mp, mpB: hi.mp, srcA: lo.tick, srcB: hi.tick });
        } else {
          recordDrop('mp_unaffordable_special', !lo ? 'no_observed_mp_below' : !hi ? 'no_observed_mp_above' : 'mp_inside_margin');
        }
      }
      if (candidates.length) {
        const share = (c) => used(c.spec) / (OFTEN_UNPAID.has(`${a.me.name}:special_${label(c.spec)}`) ? 2 : 1);
        const fewest = Math.min(...candidates.map(share));
        const least = candidates.filter((c) => share(c) === fewest);
        const { spec, mpA, mpB, srcA, srcB } = least[varIdx % least.length];
        varIdx++;
        const [A, B] = buildMpPair(a, profile, mpA, mpB);
        const ruledOut = Object.keys(A.options).filter((k) => {
          if (!k.startsWith('special_')) return false;
          const m = moveForOptionKey(profile, k);
          // Another move is ruled out too only when both sides clear its price by the margin as well.
          return m && !m.allowedWhenShort && m.mp - mpA >= MP_MARGIN && mpB - m.mp >= MP_MARGIN && worksOnBoard(m, a);
        });
        if (ruledOut.length) {
          const check = auditPair('mp_unaffordable_special', A, B, ruledOut, profile);
          if (check.ok) {
            for (const k of ruledOut) {
              const key = `${split}:${a.me.name}:${k}`;
              mpPooledByMove.set(key, (mpPooledByMove.get(key) ?? 0) + 1);
            }
            mpTested.set(`${split}:${a.me.name}:special_${label(spec)}`, used(spec) + 1);
            const slice = sliceBelow(spec.mp, mpA);
            for (const key of [slot(spec, 'below', slice), slot(spec, 'above', sliceAbove(spec.mp, mpB)), `${info.run}:${label(spec)}`]) mpSlices.set(key, (mpSlices.get(key) ?? 0) + 1);
            recordCollected(split, 'mp_unaffordable_special', info.run, tick, {
              family: 'mp_unaffordable_special', id, run: info.run, names, tested_move: `special_${label(spec)}`,
              mp_slice: slice, mp_slices: slicesBelow(spec.mp),
              ruled_out: ruledOut, bad_side: 'A',
              // With nobody in its reach the explosion is no good pick with the MP either, so it is only lowered.
              ...(ruledOut.includes('special_explosion') && t0.gap > EXPLOSION_REACH && { bad_only: true }),
              margin: marginReceipt('mp', spec.mp, mpB, mpA),
              value_receipts: { fails: `${info.run}/${srcA}`, works: `${info.run}/${srcB}` },
              why: `In A we have ${mpA} MP (observed at ${info.run}/${srcA}, < ${spec.mp} MP cost of ${ruledOut.join(', ')}); picking an unaffordable special does nothing and the fighter stands idle. In B we have ${mpB} MP (observed at ${info.run}/${srcB}) and can fire it. Every ruled-out move's price sits above A and at/below B, and B affords it.`,
              A, B, diff: check.diff,
            }, prioBase, { source });
          }
        }
      }
    }

    // Follow-up rounds that cost MP (the owner, 12-15: "Unaffordable picks: fix through training. Add follow-up rounds
    // to the MP pairs"; in the fair test Deep picked his second sword wave, 75 MP, without the MP 10 of 29 times and
    // Rudolf his extra star round, 100 MP, 5 of 42). A real moment inside a move whose follow-up window is on the menu,
    // the same moment with an observed MP below the round's price (A) and above it (B), as for the specials. The price
    // is read from the option's own "MP cost N." (the game takes it as the round starts, so short of it the key does
    // nothing). A round drained as it plays ("taken as it plays") is skipped.
    if (NON_HELD_FIGHTERS.has(a.me.name) && !myStand && !a.held
        && t0.onScreen !== false && !unhittable(t0)
        && canCollect(split, 'mp_unaffordable_special', info.run, tick, 25)) {
      const probe = buildStudentAsk(a, a.me.name);
      const roundCost = (k) => {
        const m = /(?:^|\s)MP cost (\d+)\.(?:\s|$)/.exec(probe.options[k] ?? '');
        return k.startsWith('then_') && m ? Number(m[1]) : 0;
      };
      const rounds = Object.keys(probe.options).filter((k) => roundCost(k) >= 50);
      const costs = (profile.moves ?? []).filter((m) => m.mp > 0 && !m.needsWeapon && !m.allowedWhenShort).map((m) => m.mp)
        .concat(rounds.map(roundCost));
      const vals = runVals.get(a.me.name) ?? [];
      const clearOf = (v) => v >= 0 && v <= 500 && costs.every((c) => Math.abs(v - c) >= MP_MARGIN);
      const nearest = (keep, better) => {
        if (Number.isFinite(a.me.mp) && keep(a.me.mp) && clearOf(a.me.mp)) return { mp: a.me.mp, tick };
        let best = null;
        for (const v of vals) if (keep(v.mp) && clearOf(v.mp) && (!best || better(v.mp, best.mp))) best = v;
        return best;
      };
      const used = (k) => mpPooledByMove.get(`${split}:${a.me.name}:${k}`) ?? 0;
      const k = rounds.sort((x, y) => used(x) - used(y))[0];
      if (k) {
        const cost = roundCost(k);
        const lo = nearest((v) => v <= cost - MP_MARGIN, (x, y) => x > y);
        const hi = nearest((v) => v >= cost + MP_MARGIN, (x, y) => x < y);
        if (lo && hi && marginOk('mp', hi.mp, cost, lo.mp)) {
          const [A, B] = buildMpPair(a, profile, lo.mp, hi.mp);
          const ruledOut = Object.keys(A.options).filter((o) => o in B.options && roundCost(o) === cost);
          const check = ruledOut.length ? auditPair('mp_unaffordable_special', A, B, ruledOut, profile) : { ok: false };
          if (check.ok) {
            for (const o of ruledOut) mpPooledByMove.set(`${split}:${a.me.name}:${o}`, used(o) + 1);
            recordCollected(split, 'mp_unaffordable_special', info.run, tick, {
              family: 'mp_unaffordable_special', id, run: info.run, names,
              ruled_out: ruledOut, bad_side: 'A',
              margin: marginReceipt('mp', cost, hi.mp, lo.mp),
              value_receipts: { fails: `${info.run}/${lo.tick}`, works: `${info.run}/${hi.tick}` },
              why: `In A we have ${lo.mp} MP (observed at ${info.run}/${lo.tick}, < ${cost} MP cost of ${ruledOut.join(', ')}); the follow-up round's key does nothing short of its price and the move ends. In B we have ${hi.mp} MP (observed at ${info.run}/${hi.tick}) and the round starts. The round's price sits above A and at/below B.`,
              A, B, diff: check.diff,
            }, prioBase, { source });
          }
        } else {
          recordDrop('mp_unaffordable_special', !lo ? 'round_no_observed_mp_below' : !hi ? 'round_no_observed_mp_above' : 'round_mp_inside_margin');
        }
      }
    }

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

    if ((HAS_SPLIT || split === 'dev') && myStand && !a.held
        && t0.onScreen !== false && t0.aligned && !unhittable(t0)
        && (tDoing === 'neutral' || tDoing === 'walking')
        && cleanLane
        && t0.gap <= contactReach(profile.basicAttack)
        && canCollect(split, 'flip_air_invulnerable', info.run, tick, 25)) {
      const standT = syncThreat({ ...t0, frame: 0, waiting: 0 });
      const flipT = syncThreat({ ...t0, frame: 100, waiting: 0 });
      const A = buildStudentAsk({ ...a, threats: [standT] }, a.me.name);
      const B = buildStudentAsk({ ...a, threats: [flipT] }, a.me.name);
      const ruledOut = Object.keys(A.options).filter((k) => {
        if (HAS_SPLIT) {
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
        return affordable && tHit <= 9;
      });
      if (ruledOut.length && A.state.threats[0]?.doing === 'standing' && B.state.threats[0]?.doing === 'flipping') {
        const check = auditPair('flip_air_invulnerable', A, B, ruledOut, profile);
        if (check.ok) {
          recordCollected(split, 'flip_air_invulnerable', info.run, tick, {
            family: 'flip_air_invulnerable', id, run: info.run, names,
            ruled_out: ruledOut, bad_side: 'B', ...(HAS_SPLIT ? {} : { held_out: true }),
            why: `Enemy is within immediate attack reach (${Math.round(t0.gap)}). In A enemy is standing (frame 0, bdy: 1); in B enemy is flipping upright in the air (frame 100, state 6, rowing, bdy: 0 for ~10 ticks) where nothing can hit it.`,
            A, B, diff: check.diff,
          }, prioBase, { source });
        }
      }
    }
  }
}

function selectDiverse(candidates, limit, { perMove = Infinity } = {}) {
  if (limit <= 0) return [];
  const perMoveCount = new Map();
  const moveKeys = (c) => (c.tested_move ? [c.tested_move] : c.ruled_out ?? []).map((k) => `${c.names.me}:${k}`);
  const most = (k) => perMove * (OFTEN_UNPAID.has(k) ? 2 : 1), sliceKey = (c, k) => `${k}:slice${c.mp_slice}`;
  const overMove = (c) => moveKeys(c).some((k) => (perMoveCount.get(k) ?? 0) >= most(k)
    || (c.mp_slices > 1 && (perMoveCount.get(sliceKey(c, k)) ?? 0) >= Math.ceil(most(k) / c.mp_slices)));
  const byPrio = new Map();
  for (const c of candidates) {
    const p = c._priority ?? 0;
    if (!byPrio.has(p)) byPrio.set(p, []);
    byPrio.get(p).push(c);
  }
  let ordered = [...byPrio.keys()].sort((a, b) => a - b).flatMap((p) => shuffle(byPrio.get(p)));
  if (Number.isFinite(perMove)) {
    // Pairs holding a rare move go first within their priority, so a rare special that only shows up beside a common
    // one is picked before the common one reaches its cap (else Deep's sword wave, leap attack and strike got 0).
    const seen = new Map();
    for (const c of candidates) for (const k of moveKeys(c)) seen.set(k, (seen.get(k) ?? 0) + 1);
    const rarity = (c) => Math.min(...moveKeys(c).map((k) => seen.get(k) ?? 0));
    ordered = ordered.map((c, i) => [c, i]).sort(([x, i], [y, j]) => ((x._priority ?? 0) - (y._priority ?? 0))
      || (rarity(x) - rarity(y)) || (i - j)).map(([c]) => c);
  }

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

  // The moves he most often picks unpaid go through every pass first: they come from few games, and the others filled the
  // family before the later passes let a second pair from the same game in. The follow-up rounds (no tested special) go with
  // them: once the specials came from many games, the family was full before the rounds' turn and four of them got no pair.
  const often = Number.isFinite(perMove) ? ordered.filter((c) => !c.tested_move || moveKeys(c).some((k) => OFTEN_UNPAID.has(k))) : [];
  for (const [[maxRun, minTickGap, maxMatchup], from] of [...passes.map((p) => [p, often]), ...passes.map((p) => [p, ordered])]) {
    for (const c of from) {
      if (picked.length >= limit) break;
      if (usedIds.has(c.id)) continue;
      if ((perRun.get(c.run) ?? 0) >= maxRun) continue;
      const mu = `${c.names.me}_vs_${c.names.threats[0]}`;
      if ((perMatchup.get(mu) ?? 0) >= maxMatchup) continue;
      const ts = ticksByRun.get(c.run) ?? [];
      if (ts.some((t) => Math.abs(t - c._tick) < minTickGap)) continue;
      if (overMove(c)) continue;
      if (overnight(c.run) && picked.filter((x) => overnight(x.run)).length >= Math.floor(limit / 5)) continue;
      usedIds.add(c.id);
      picked.push(c);
      for (const k of moveKeys(c)) for (const key of [k, sliceKey(c, k)]) perMoveCount.set(key, (perMoveCount.get(key) ?? 0) + 1);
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
    selected[split][fam] = selectDiverse(pools[split][fam], TARGETS[fam][split],
      fam === 'mp_unaffordable_special' ? { perMove: MP_PAIRS_PER_SPECIAL[split] } : {});
  }
}

const stripMeta = ({ _tick, _priority, _meta, ...row }) => row;
const trainOutRows = FAMILIES.flatMap((f) => selected.train[f]).map(stripMeta);
const devOutRows = FAMILIES.flatMap((f) => selected.dev[f]).map(stripMeta);

const usedTrainRuns = new Set(trainOutRows.map((r) => r.run));
const usedDevRuns = new Set(devOutRows.map((r) => r.run));

const overlapTrainDev = [...usedTrainRuns].filter((r) => usedDevRuns.has(r));
const overlapTrainBaseDev = [...usedTrainRuns].filter((r) => baseDevRuns.has(r));
const overlapDevBaseDev = HAS_SPLIT ? [] : [...usedDevRuns].filter((r) => baseDevRuns.has(r));
const overlapDevBaseTrain = [...usedDevRuns].filter((r) => baseTrainRuns.has(r));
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

if (overlapTrainDev.length
    || overlapTrainBaseDev.length || overlapDevBaseDev.length || overlapDevBaseTrain.length || overlapDevPriorSplits.length
    || trainAfterCutoff.length || perRunCapViolations.length || heldOutInTrain || devHeldOutMissingFlag || nonTaughtViolations) {
  console.error('INTEGRITY CHECK FAILED:', JSON.stringify({
    overlapTrainDev,
    overlapTrainBaseDev, overlapDevBaseDev, overlapDevBaseTrain, overlapDevPriorSplits,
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
    baseDevDistinctRuns: baseDevRuns.size,
    baseTrainDistinctRuns: baseTrainRuns.size,
    scannedRuns,
    scannedTicks,
    totalDroppedByAudit: Object.values(auditDrops).reduce((s, x) => s + x.dropped, 0),
  },
  overlapChecks: {
    train_x_dev: overlapTrainDev.length,
    train_x_base_dev: overlapTrainBaseDev.length,
    dev_x_base_dev: overlapDevBaseDev.length,
    dev_x_base_train: overlapDevBaseTrain.length,
    dev_x_prior_splits: overlapDevPriorSplits.length,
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

writeFileSync(`${OUT_DIR}/report-flips-projectiles.json`, JSON.stringify(report, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(report, null, 2));
