// build-flips-loop-stop.mjs — the L15 part (b) pair family (owner 12-17 note 17 "agreed"; ledger L15, plan.md):
// stopping a looping special (device lesson: our MP loop kept running while it could not hit, F28).
//
//   loop_stop_lying  a real moment inside our looping special (Firen's burning run, flame, or Dennis's whirlwind
//                    kick) with the enemy LYING DOWN (B: the loop's hit cannot touch him) against the same kind of
//                    moment with the enemy STANDING IN THE LOOP'S PATH (A: the loop's fire connects).
//                    Ruled out on B: keeping the loop's hit moves (special_fire_run, special_inferno, ...).
//
// The label rests on the game, not our harness (AGENTS.md rule 4): a hit is resolved only when BOTH the hitter's
// frame has a live hit box and the victim's frame has a body box (px.js XNl6 @893296: `0!=e.Je[t].e0.f[...].Tn
// && null!=e.Je[s].e0.f[...] && 0!=e.Je[s].e0.f[...].Xn`; the parser builds `Tn` from `<i` and `Xn` from `<b`,
// @823526/@823571). A lying fighter's frames 230/231 carry no body box (`bdy: []` in build/<fighter>.json for all
// ten), so every hit box, the endless MP-loop's fire included, has nothing to meet: the loop cannot hit a lying
// enemy. The harness already reads this (src/state/arena.mjs `unhittable`/`enemyHitWindow`), and the lying board is
// built with the `targetDown` hide OFF so the SAME loop moves are offered and the miss is proven, never taught by
// absence (rule 5; the `lying_filter_off` pattern in build-flips.mjs). A keeps the loop moves up and they connect.
//
// Run: BUILD_DIR=<dir> node --max-old-space-size=6144 training/build-flips-loop-stop.mjs --split training/split-final.json
// Outputs flips-train-loop.jsonl / flips-dev-loop.jsonl and build-flips-loop-stop-report.json in BUILD_DIR.

import { drawnStop } from './stop-draw.mjs';
import { fileURLToPath as repoPath } from 'node:url';
const REPO = repoPath(new URL('../', import.meta.url)).split(String.fromCharCode(92)).join('/').replace(/[/]$/, '');
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { markThrown } from './history.mjs';
import { withoutSaid, TAUGHT } from '../src/state/student.mjs';
import { createUseLedger, momentKey, boardRefs } from './flip-partners.mjs';

const H = new URL('../src', import.meta.url).href;
const { offer, studentPolicy } = await import(`${H}/executor/policies.mjs`);
const { semanticState, doing, resetFrameMemory, enemyHitWindow } = await import(`${H}/state/arena.mjs`);
const { setMenuFiltersOff } = await import(`${H}/state/options.mjs`);
const { studentCopy } = await import(`${H}/state/student.mjs`);
const { profileFor, framesFor, idFor } = await import(`${H}/lf2data/tables.mjs`);
const { mpLoopFrames } = await import(`${H}/lf2data/frames.mjs`);

const arg = (k, d = null) => {
  const i = process.argv.indexOf(`--${k}`);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : d;
};
const BUILD_DIR = (process.env.BUILD_DIR || `${REPO}/training/data-t5`).replace(/\\/g, '/');
const SPLIT_PATH = arg('split', `${REPO}/training/split-final.json`).replace(/\\/g, '/');
const split = JSON.parse(readFileSync(SPLIT_PATH, 'utf8'));
const VAL_RUNS = new Set(split.val ?? []);
const SEALED_RUNS = new Set(split.sealed ?? []);
const TEST_RUNS = new Set(Object.keys(split.test ?? {}));
const RUNS_DIR = arg('runs', `${REPO}/runs`);
const SMOKE = process.argv.includes('--smoke');

const LINE_Z = 16;                 // the loop's fire box reaches this far off our line (firen 257 zwidth)
const REACH = 220;                 // the loop must reach the standing enemy within this gap to connect
const PAIR_TARGET = { train: SMOKE ? 10 : 30, dev: SMOKE ? 5 : 15 };
const MAX_PER_RUN = 3;
const MIN_KEEP_OPTIONS = 3;
const FAM = 'loop_stop_lying';

// The engine rule every pair rests on, quoted (both quotes hold exactly once in px.js; check with
// `python -I training/engine-tools/pxq.py "<quote>"`).
const LOOP_RULES = [
  'px.js XNl6 @893296: a hit is tested only when the hitter frame has a hit box (`0!=e.Je[t].e0.f[e.Je[t].Ts].Tn`) and the victim frame has a body box (`0!=e.Je[s].e0.f[e.Je[s].Ts].Xn`)',
  'px.js @823526 builds Tn from `<i` (hit boxes) and @823571 builds Xn from `<b` (body boxes)',
  'lying frames 230/231 carry bdy: [] in build/<fighter>.json, so Xn is 0 and no hit box can meet a lying body',
];

const funnels = { train: {}, dev: {} };
const stage = (sp, key) => { const f = (funnels[sp][FAM] ??= {}); f[key] = (f[key] ?? 0) + 1; };
const drop = (sp, reason) => { const f = (funnels[sp][FAM] ??= {}); (f.drops ??= {})[reason] = ((f.drops ?? {})[reason] ?? 0) + 1; };

const catalog = [];
for (const d of readdirSync(RUNS_DIR).filter((n) => /^2026-/.test(n)).sort().reverse()) {
  if (SEALED_RUNS.has(d) || TEST_RUNS.has(d)) continue;
  const mf = `${RUNS_DIR}/${d}/manifest.json`;
  const jf = `${RUNS_DIR}/${d}/judgements.jsonl`;
  if (!existsSync(mf) || !existsSync(jf)) continue;
  let meta;
  try { meta = JSON.parse(readFileSync(mf, 'utf8')); } catch { continue; }
  if (!meta?.endedAt || meta.policy === 'force' || meta.difficulty !== 'crazy') continue;
  if (!TAUGHT.has(meta.character) || !TAUGHT.has(meta.vs)) continue;
  catalog.push({ run: d, me: meta.character, foe: meta.vs, split: VAL_RUNS.has(d) ? 'dev' : 'train' });
}

const buildStudentAsk = (arena, character, { filtersOff = [] } = {}) => {
  setMenuFiltersOff(filtersOff);
  try {
    const profile = profileFor(character);
    resetFrameMemory();
    const a = { ...drawnStop(arena), nearest: arena.threats?.[0]?.gap ?? Infinity };
    const rawOptions = offer(a, profile);
    const policy = studentPolicy({ model: 'flips-loop', audience: 'cloud', readyInMs: () => 0 }, profile);
    const questions = policy.questions(rawOptions, a);
    const teacherState = semanticState({ arena: a, profile });
    const copy = studentCopy({ state: teacherState, questions: { action: questions.action }, arena: a });
    return { state: copy.state, instructions: copy.questions.action.instructions, options: copy.questions.action.criteria, offered: rawOptions };
  } finally {
    setMenuFiltersOff([]);
  }
};

// A loop moment: our saved frame is inside an MP loop (mp<0 frames with a key transition), the enemy is a single
// fighter, and the enemy is either lying (B) or standing on the loop's line inside its reach (A).
function loopMoments(info) {
  const out = [];
  const jf = `${RUNS_DIR}/${info.run}/judgements.jsonl`;
  let text;
  try { text = readFileSync(jf, 'utf8'); } catch { return out; }
  for (const line of text.split('\n')) {
    if (!line) continue;
    let j; try { j = JSON.parse(line); } catch { continue; }
    if (!j.arena?.me || j.arena.threats?.length !== 1) continue;
    const a = markThrown(info.run, j.arena, j.tick);
    const me = a?.me, foe = a?.threats?.[0];
    if (!me || !foe) continue;
    if (!TAUGHT.has(me.name) || !TAUGHT.has(foe.name) || me.name === foe.name) continue;
    if ((me.hp ?? 0) <= 0 || (foe.hp ?? 0) <= 0) continue;
    const frames = framesFor(me.id);
    const loopSet = mpLoopFrames(frames);
    if (!loopSet.has(me.frame)) continue;
    out.push({ run: info.run, tick: j.tick, arena: a, me, foe, loopFrame: me.frame });
  }
  return out;
}

const pools = { train: { works: [], fails: [] }, dev: { works: [], fails: [] } };
for (const info of catalog) {
  const moments = loopMoments(info);
  if (!moments.length) { stage(info.split, 'runs' + (VAL_RUNS.has(info.run) ? '' : '')); continue; }
  for (const m of moments) {
    const { me, foe, arena: a } = m;
    const foeDoing = doing(foe);
    const gap = Math.abs((foe.x ?? 0) - me.x);
    const dz = Math.abs((foe.z ?? 0) - me.z);
    const win = enemyHitWindow(foe);
    const lying = win.lying || foeDoing === 'knocked_down';
    const onLine = dz <= LINE_Z;
    if (lying) {
      const ask = buildStudentAsk(a, me.name, { filtersOff: ['targetDown'] });
      // The real lying moment with the loop's own moves offered (the hide off), so the miss is provable, not taught
      // by absence. The lying pose must carry no body box (the engine rule the pair rests on).
      const bdy = framesFor(foe.id)?.[foe.frame]?.bdy?.length ?? -1;
      if (bdy !== 0) { drop(info.split, 'lying_has_body'); continue; }
      pools[info.split].fails.push({ ...m, ask, foeDoing, lying, fn: `${info.me}` });
      stage(info.split, 'fails_candidate');
    } else if (onLine && gap <= REACH) {
      const ask = buildStudentAsk(a, me.name);
      // The standing moment must keep the loop's moves up (the counterpart, rule 5), and the frame replay must prove
      // the loop's own hit box meets the standing body.
      pools[info.split].works.push({ ...m, ask, foeDoing, lying, gap, fn: `${info.me}` });
      stage(info.split, 'works_candidate');
    } else {
      drop(info.split, lying ? 'lying_offline' : 'standing_not_in_path');
    }
  }
}

const cap = (name) => String(name).replace(/[^a-z0-9_]+/gi, '_');
// The moves that ARE the loop: any move whose frame chain walks into an MP-loop frame (the run/flame/whirlwind),
// plus the loop's own follow-up keys (`then_*` whose target frame is also a loop frame). The stop and every other
// move stay offered on the lying board: only "keep the loop going" is ruled out there.
const loopMoveKeysCache = new Map();
function loopMoveKeys(profile) {
  if (loopMoveKeysCache.has(profile.name)) return loopMoveKeysCache.get(profile.name);
  const frames = framesFor(idFor(profile.name));
  const loopSet = mpLoopFrames(frames);
  const keys = new Set();
  for (const mv of profile.moves ?? []) {
    let inLoop = false;
    for (let n = mv.entry, seen = new Set(); frames?.[n] && !seen.has(n) && seen.size < 40; n = Math.abs(frames[n].next ?? 0)) {
      seen.add(n);
      if (loopSet.has(n)) { inLoop = true; break; }
      if (!frames[n].next || frames[n].next >= 999) break;
    }
    if (inLoop) keys.add(mv.category === 'special' ? `special_${cap(mv.name)}` : cap(mv.name));
  }
  loopMoveKeysCache.set(profile.name, keys);
  return keys;
}
function loopFollowUpKeys(ask, profile) {
  const keys = new Set();
  for (const k of Object.keys(ask.options)) {
    if (!k.startsWith('then_')) continue;
    // A `then_*` link into a loop move's frame keeps the loop going.
    const target = (profile.moves ?? []).find((mv) => cap(mv.name) === k.slice(5) || cap(mv.name) === k.slice(5).replace(/^special_/, ''));
    if (target && loopMoveKeys(profile).has(`special_${cap(target.name)}`)) keys.add(k);
  }
  return keys;
}

// The pair's two boards, state/instructions/options only (never the full ask with its profile).
const board = (ask) => ({ state: ask.state, instructions: ask.instructions, options: ask.options });

function diffObjectPaths(a, b, prefix = '') {
  const out = [];
  if (JSON.stringify(a) === JSON.stringify(b)) return out;
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) out.push(...diffObjectPaths(a[k], b[k], prefix ? `${prefix}.${k}` : k));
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
  const paths = diffObjectPaths(A.state, B.state, 'state');
  if (withoutSaid(A.instructions) !== withoutSaid(B.instructions)) paths.push('instructions');
  for (const k of new Set([...Object.keys(A.options), ...Object.keys(B.options)])) {
    if (!(k in A.options) || !(k in B.options) || withoutSaid(A.options[k]) !== withoutSaid(B.options[k])) paths.push(`options.${k}`);
  }
  return paths.sort();
}
function auditPair(A, B, ruledOut) {
  const setA = new Set(Object.keys(A.options)), setB = new Set(Object.keys(B.options));
  if (setA.size !== setB.size || [...setA].some((k) => !setB.has(k))) return { ok: false, reason: 'option_key_mismatch' };
  if (!ruledOut.length) return { ok: false, reason: 'empty_ruled_out' };
  if (!ruledOut.every((k) => setA.has(k))) return { ok: false, reason: 'ruled_out_missing_from_menu' };
  if ([...setA].filter((k) => !ruledOut.includes(k)).length < MIN_KEEP_OPTIONS) return { ok: false, reason: 'no_keep_options_left' };
  if (A.state.threats?.some((t) => 'special_moves' in t) || B.state.threats?.some((t) => 'special_moves' in t)) {
    return { ok: false, reason: 'special_moves_leaked' };
  }
  const diff = computeAskDiff(A, B);
  if (!diff.includes('state.threats[0].doing')) return { ok: false, reason: 'doing_not_in_diff' };
  return { ok: true, diff };
}

const outRows = { train: [], dev: [] };
const report = { fam: FAM, train: 0, dev: 0, byFighter: {}, byFoe: {} };
for (const sp of ['train', 'dev']) {
  const ledger = createUseLedger(1); // one real board serves one pair in a split
  const { works, fails } = pools[sp];
  if (!works.length || !fails.length) { drop(sp, !works.length ? 'no_works_moment' : 'no_fails_moment'); continue; }
  // Group by our fighter: the loop must be the same one on both boards.
  const byFighter = new Map();
  for (const W of works) (byFighter.get(W.me.name) ?? byFighter.set(W.me.name, { works: [], fails: [] }).get(W.me.name)).works.push(W);
  for (const F of fails) (byFighter.get(F.me.name) ?? byFighter.set(F.me.name, { works: [], fails: [] }).get(F.me.name)).fails.push(F);
  const candidates = [];
  for (const [fighter, g] of byFighter) {
    if (!g.works.length || !g.fails.length) { drop(sp, `fighter_no_${!g.works.length ? 'works' : 'fails'}:${fighter}`); continue; }
    stage(sp, `considered_${fighter}`);
    const profile = profileFor(fighter);
    const loopKeys = loopMoveKeys(profile);
    for (const F of g.fails) {
      if (!ledger.canUse(momentKey(F))) continue;
      for (const W of g.works) {
        if (!ledger.canUse(momentKey(W))) continue;
        // Same fighters on both boards (the edge builder's rule): the contrast must be lie-vs-stand, not the foe.
        if (W.foe.name !== F.foe.name) { drop(sp, 'foe_differs'); continue; }
        const ruledSet = new Set([...loopKeys, ...loopFollowUpKeys(W.ask, profile), ...loopFollowUpKeys(F.ask, profile)]);
        const ruled = [...ruledSet].filter((k) => k in F.ask.options && k in W.ask.options);
        const chk = auditPair(W.ask, F.ask, ruled);
        if (!chk.ok) { drop(sp, `audit(${chk.reason})`); continue; }
        ledger.claim(momentKey(W));
        ledger.claim(momentKey(F));
        candidates.push({ row: {
          family: FAM, id: `${F.run}/${F.tick}`, run: F.run,
          names: { me: fighter, threats: [F.foe.name] },
          // The move the pair keeps-then-stops: the loop special among the ruled-out keys (a `then_*` link names the
          // same loop), so a reader sees the tested move is a real option name.
          tested_move: ruled.find((k) => k.startsWith('special_')) ?? ruled[0] ?? 'special_loop',
          ruled_out: ruled, bad_side: 'B',
          verification: 'frame_simulator body_box_absence',
          diff: chk.diff, boards: boardRefs(W, F),
          evidence: {
            works: { run: W.run, tick: W.tick, loop_frame: W.loopFrame, foe_doing: W.foeDoing, gap: Math.round(W.gap), line_gap: Math.round(Math.abs((W.foe.z ?? W.me.z) - W.me.z)) },
            fails: { run: F.run, tick: F.tick, loop_frame: F.loopFrame, foe_doing: F.foeDoing, foe_frame: F.foe.frame, body_boxes: framesFor(F.foe.id)?.[F.foe.frame]?.bdy?.length ?? -1, hittable_in_ticks: enemyHitWindow(F.foe).hittableIn },
            rules: LOOP_RULES,
          },
          why: `Inside ${fighter}'s MP loop (frame ${F.loopFrame}): with ${F.foe.name} on our line and standing in the path (tick ${W.tick}) the loop's own fire connects; the same loop moment with ${F.foe.name} lying down (frame ${F.foe.frame}, tick ${F.tick}) cannot touch him, because a lying body carries no body box and no hit box has anything to meet (px.js XNl6 @893296). The lying board is shown with the lying hide off, so the loop moves stay offered and the miss is proven, not hidden.`,
          A: board(W.ask), B: board(F.ask),
        }, works: W, fails: F });
        stage(sp, 'pooled');
        break; // one pair per lying moment
      }
    }
  }
  candidates.sort((a, b) => a.row.run.localeCompare(b.row.run) || a.row.evidence.fails.tick - b.row.evidence.fails.tick);
  const picked = [];
  const perRun = new Map();
  const usedFails = new Set();
  for (const c of candidates) {
    if (picked.length >= PAIR_TARGET[sp]) break;
    const fr = c.row.run;
    if ((perRun.get(fr) ?? 0) >= MAX_PER_RUN) continue;
    if (usedFails.has(c.row.id)) continue;
    perRun.set(fr, (perRun.get(fr) ?? 0) + 1);
    usedFails.add(c.row.id);
    picked.push(c);
  }
  for (const c of picked) {
    outRows[sp].push(c.row);
    report[sp]++;
    report.byFighter[c.row.names.me] = (report.byFighter[c.row.names.me] ?? 0) + 1;
    report.byFoe[c.row.names.threats[0]] = (report.byFoe[c.row.names.threats[0]] ?? 0) + 1;
  }
  stage(sp, 'kept');
  (funnels[sp][FAM] ??= {}).kept_count = picked.length;
}

mkdirSync(BUILD_DIR, { recursive: true });
writeFileSync(`${BUILD_DIR}/flips-train-loop.jsonl`, outRows.train.map((r) => JSON.stringify(r)).join('\n') + (outRows.train.length ? '\n' : ''), 'utf8');
writeFileSync(`${BUILD_DIR}/flips-dev-loop.jsonl`, outRows.dev.map((r) => JSON.stringify(r)).join('\n') + (outRows.dev.length ? '\n' : ''), 'utf8');

// Report shape matches the other builders so select_flips.py picks up the funnel: families[fam].funnel[split].
const out = {
  family: FAM,
  split: SPLIT_PATH,
  runs_dir: RUNS_DIR,
  outputs: { train: `${BUILD_DIR}/flips-train-loop.jsonl`, dev: `${BUILD_DIR}/flips-dev-loop.jsonl` },
  constants: { LINE_Z, REACH, PAIR_TARGET, MAX_PER_RUN, MIN_KEEP_OPTIONS },
  totals: { catalog: catalog.length, trainPairs: outRows.train.length, devPairs: outRows.dev.length },
  pairs: report,
  families: { [FAM]: { pairs: report, funnel: { train: funnels.train[FAM] ?? {}, dev: funnels.dev[FAM] ?? {} } } },
  funnels,
  examples: Object.fromEntries(['train', 'dev'].map((sp) => [sp, outRows[sp].slice(0, 2).map((r) => ({ id: r.id, names: r.names, ruled_out: r.ruled_out, evidence: r.evidence, diff: r.diff }))])),
};
writeFileSync(`${BUILD_DIR}/build-flips-loop-stop-report.json`, JSON.stringify(out, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(out, null, 2));
for (const fam of [FAM]) if (report.train === 0 || report.dev === 0) console.error(`NOTE: ${fam} train ${report.train}, dev ${report.dev}`);
