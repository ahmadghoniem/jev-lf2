// build-flips-falls.mjs — three flip/fall pair families rebuilt on real moments
// (12-11 ruling: "flip-up at the edge as two families (edge, not thrown; thrown,
// mid-stage) on real proof"; the late grab, capped; 12-12 worker-review fixes).
//
// Families (all real moments from saved games; falls read the saved ticks for
// landing/HP receipts):
// - flip_up_edge: LOWERS flip_up beside the wall, raises nothing (`bad_only`,
//   the owner 12-28: "so we wouldn't praise flipping in the good half"). B: a
//   real fall, not thrown, with at most a quarter of that fighter's landing
//   dash behind him (47-71; the owner's line of 12-26), whose flip is hit in
//   the landing crouch while lying down is not (flipFails). A: a real fall
//   with 72 or more behind him and a recorded safe flip. Some A rooms have two
//   digits (72-99) and the others end like B's (he reads numbers digit by
//   digit, F66), and A is the closest in HP, MP, answer time and landing time.
// - thrown_fall: the counterpart, raising and lowering stay_down. LOWERS it on
//   B, a real thrown fall mid-stage: staying down takes the throw's landing
//   charge for certain (the saved landingLoss, or the charge recovered from the
//   exact throw), and the flip was not hit. RAISES it on A, a real mid-stage
//   fall without a throw while the enemy attacks or shoots. At least half of the
//   A boards: the flip is hit in the landing crouch and lying down is not
//   (flipFails), a shot still far off when he lands is none (the owner, 12-18).
//   The others have the thrower himself attacking, and he stayed down unhurt
//   (saved_fall): nearly every throw is Louis's and his attacks almost never
//   hit the flip, so without them the pairs would teach "Louis: flip" instead
//   of "thrown: flip". No thrown board has an attacking enemy: every one is Louis going on
//   from his throw, and in the 5 saved throws where he flipped, the flip
//   was hit too (12-30). A thrown fall at an edge belongs to neither family.
// - grab_after_recovery: a real dizzy enemy; the catch arrival is replayed from
//   the walk (header speed), the walking catch boxes on the fighter's existing line and the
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
//        --split <split.json>
// Outputs flips-train-falls.jsonl / flips-dev-falls.jsonl and
// build-flips-falls-report.json in BUILD_DIR.

import { drawnStop } from './stop-draw.mjs';
import { fileURLToPath as repoPath } from 'node:url';
const REPO = repoPath(new URL('../', import.meta.url)).split(String.fromCharCode(92)).join('/').replace(/[/]$/, '');
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { straightCatchWindow } from './engine-targets.mjs';
import { fallBranches, savedFlipHit } from './fall-branches.mjs';
import { savedArena } from './history.mjs';
import { createUseLedger, rotatePartners, momentKey, boardRefs } from './flip-partners.mjs';
import { keptOut, runOrder } from './kept-out.mjs';

const H = new URL('../src', import.meta.url).href;
const { offer, studentPolicy } = await import(`${H}/executor/policies.mjs`);
const { semanticState, doing, resetFrameMemory } = await import(`${H}/state/arena.mjs`);
const { setMenuFiltersOff, canFlip, landsIn, ticksToFlip, FLIP_LANDING } = await import(`${H}/state/options.mjs`);
const { studentCopy, TAUGHT, withoutSaid } = await import(`${H}/state/student.mjs`);
const { profileFor, framesFor, headerFor, index } = await import(`${H}/lf2data/tables.mjs`);
const { LINE_Z } = await import(`${H}/state/bot.mjs`);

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
const TRAIN_OUT = `${OUT_DIR}/flips-train-falls.jsonl`;
const DEV_OUT = `${OUT_DIR}/flips-dev-falls.jsonl`;
const MAX_PER_RUN = 5; // at most 5 pairs per game per family

const FAMILIES = ['flip_up_edge', 'thrown_fall', 'grab_after_recovery'];
const TARGETS = {
  flip_up_edge:        { train: 30, dev: 8 }, // the two flip families equal in size
  thrown_fall:         { train: 30, dev: 8 },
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

const ME_FREE = new Set(['neutral', 'walking', 'running', 'blocking', 'dashing']);
const MID_ROOM = 200;     // both boards of thrown_fall: room_behind >= 200
const SAFE_ROOM = 72;     // the A boards of flip_up_edge: past every fighter's edgeRoom (47-71)
const ATTACKING = new Set(['attacking', 'winding_up_attack', 'shooting', 'casting']);
// flip_up_edge B: at most a quarter of the landing dash behind him, the line of
// landing_dash_edge (build-flips-landing.mjs, the owner 12-26), with the menu's own dash length.
const edgeRoom = (name) => {
  const h = headerFor(name);
  return Math.round((h.dash_distance * 2 * Math.abs(h.dash_height)) / 1.7 / 10) * 10 / 4;
};

function syncThreat(t) {
  const d = doing(t);
  return { ...t, doing: d, vulnerable: false, helpless: false };
}

// ---- saved-tick receipts ----
let ticksCache;
function loadTicks(run) {
  if (ticksCache?.run === run) return ticksCache.rows;
  const rows = [];
  try {
    for (const l of readFileSync(`${RUNS_DIR}/${run}/ticks.jsonl`, 'utf8').split('\n')) {
      if (!l) continue;
      try { const t = JSON.parse(l); if (t?.me) rows.push(t); } catch {}
    }
  } catch {}
  ticksCache = { run, rows };
  return rows;
}

const freshDamage = (prev, cur) => cur.me.hp < prev.me.hp
  || cur.threats[0].hp < prev.threats[0].hp || (cur.hits ?? []).length > 0;

// Follow a single uninterrupted episode: a flip that lands with nothing taken
// (the A boards of flip_up_edge). Leaving the crouch ends the exposure.
function safeFlip(run, tick, meId) {
  const rows = loadTicks(run);
  const frames = framesFor(meId);
  const start = rows.findIndex((r) => r.tick === tick);
  const startMe = start >= 0 ? rows[start].me : null;
  // Older ticks.jsonl logs recorded me.doing='staggered' for frames 180-188
  // (state 12 falling); check the frame table via canFlip as well.
  if (!startMe || (startMe.doing !== 'falling' && !canFlip(frames, startMe))) {
    return { ok: false, reason: 'no_initial_fall' };
  }
  let flippedTick = null, landedTick = null;
  for (let k = start + 1; k < rows.length && k <= start + 120; k++) {
    const prev = rows[k - 1], row = rows[k], me = row.me;
    if (row.tick !== prev.tick + 1 || row.threats?.length !== 1 || prev.threats?.length !== 1) {
      return { ok: false, reason: 'discontinuous_log' };
    }
    if (freshDamage(prev, row)) return { ok: false, reason: 'hit_in_the_flip' };
    if (landedTick != null) {
      if (me.frame === FLIP_LANDING) continue;
      if (me.doing === 'falling') return { ok: false, reason: 'new_fall' };
      return { ok: true, flippedTick, landedTick, controlTick: row.tick };
    }
    if (me.doing === 'flipping') {
      flippedTick ??= row.tick;
      continue;
    }
    if (flippedTick != null && me.frame === FLIP_LANDING) {
      landedTick = row.tick;
    } else if (me.doing !== 'falling' || flippedTick != null) {
      return { ok: false, reason: 'fall_episode_ended' };
    }
  }
  return { ok: false, reason: 'incomplete_receipt' };
}

// What really followed the question: did he flip, and when was he first hit?
function whatFollowed(rows, start, ticks) {
  const out = { flipped: null, hurt: null };
  for (let k = start + 1; k < rows.length && rows[k].tick - rows[start].tick <= ticks; k++) {
    const at = rows[k].tick - rows[start].tick;
    if (rows[k].me.doing === 'flipping') out.flipped ??= at;
    if (rows[k].me.hp < rows[k - 1].me.hp) { out.hurt = at; break; }
  }
  return out;
}

// The flip fails and lying down does not. Either the attack under way at the
// question (a swing, a shot in the air or being let go), replayed from the
// frames, meets the landing crouch whichever tick the flip starts and can't hit
// the falling body; or he did flip and was hit as he landed, while the same
// recorded attacks miss the fall without a flip (savedFlipHit). A replay the
// saved game contradicts is dropped.
const DOWN_TICKS = 30; // frames 230/231, no body
function flipFails(run, tick, arena) {
  const rows = loadTicks(run), i = rows.findIndex((r) => r.tick === tick);
  if (i < 0 || rows[i + 2]?.tick !== tick + 2) return { ok: false, reason: 'no_ticks' };
  const replay = fallBranches(arena, rows[i + 2].me.x - rows[i + 1].me.x);
  if (replay?.someHit) {
    if (replay.downHit) return { ok: false, reason: 'lying_down_is_hit_too' };
    const landed = replay.lands.at(-1) + 3, real = whatFollowed(rows, i, Math.max(landed, DOWN_TICKS));
    const hurtLanding = real.flipped != null && real.hurt != null && real.hurt >= replay.lands[0] - 1 && real.hurt <= landed;
    if (real.flipped != null && !hurtLanding) return { ok: false, reason: 'saved_flip_disagrees' };
    if (real.flipped == null && real.hurt != null) return { ok: false, reason: 'saved_fall_disagrees' };
    // Hit whichever tick the flip starts; or for some start only, and the saved flip was hit there.
    if (replay.flipHit || hurtLanding) return { ok: true, proof: 'replayed_attack', replay, real };
  }
  const saved = savedFlipHit(rows, i, arena);
  return saved.ok ? { ok: true, proof: 'saved_flip', saved } : { ok: false, reason: saved.reason };
}
const failText = (p) => (p.proof === 'saved_fall' ? `In the saved game he stays down and nothing hits him within ${DOWN_TICKS} ticks.` : p.proof === 'saved_flip'
  ? `In the saved game he flips and is hit as he lands, ${p.saved.hit.tick} ticks later, for ${p.saved.hit.lost} HP; without the flip he lies on the floor ${p.saved.down} ticks later, where nothing can hit him.`
  : `The ${p.replay.someHit.by} already under way meets the flip's landing crouch ${p.replay.someHit.tick} ticks later (${p.replay.someHit.injury} base HP); it misses the falling body, and a lying one can't be hit.`);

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
    const a = { ...drawnStop(arena), nearest: arena.threats?.[0]?.gap ?? Infinity };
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

const MOVEMENT_OPTIONS = new Set(['run_in', 'close_in', 'jump_back', 'line_up']);

// Common pair audit: every ruled-out name is present (train.py flip_recs drops the pair otherwise), not every option ruled
// out, plus the family's own checks. For grab_after_recovery (both boards are
// edits of one real moment) the ask diff is restricted to the distance and the
// option texts that legitimately embed it.
function auditPair(fam, A, B, ruledOut, meta = {}) {
  const keysA = Object.keys(A.options);
  const keysB = Object.keys(B.options);
  const changed = [...keysA, ...keysB].filter((k) => !(k in A.options) || !(k in B.options));
  const shared = keysA.filter((k) => k in B.options);
  if (changed.length && (fam !== 'grab_after_recovery' || changed.some((k) => !MOVEMENT_OPTIONS.has(k)))) {
    recordDrop(fam, 'option_key_mismatch'); return { ok: false };
  }
  if (!ruledOut.length) { recordDrop(fam, 'empty_ruled_out'); return { ok: false }; }
  if (!ruledOut.every((k) => k in A.options && k in B.options)) {
    recordDrop(fam, 'ruled_out_missing_from_menu'); return { ok: false };
  }
  if (ruledOut.length >= shared.length) { recordDrop(fam, 'no_keep_options_left'); return { ok: false }; }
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
  return { ok: true, diff, ...(changed.length && { shared_options: shared }) };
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

// The retired counterfactual test's 129 games are released to train (owner 12-19,
// L25); their moments are no longer held out, so no scan or leak check
// references the retired test list any more.
const baseDevRuns = readRunSet(BASE_DEV_PATH, (r) => r.run);
const baseTrainRuns = readRunSet(BASE_TRAIN_PATH, (r) => r.run);
const priorSplitRuns = new Set();
for (const p of PRIOR_SPLIT_PATHS) {
  for (const r of readRunSet(p, (row) => row.run || row.id?.split('/')[0])) priorSplitRuns.add(r);
}
const forbiddenEverywhere = new Set([...(HAS_SPLIT ? keptOut(SPLIT) : baseDevRuns)]);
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
  const val = new Set(SPLIT.val); const sealed = keptOut(SPLIT);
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
      const a = savedArena(run, j.arena, j.tick);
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
      aligned: Math.abs(dz) <= LINE_Z,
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
const donorLedger = createUseLedger(); // donor moment (run/tick) -> times used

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
  if (donorPools[split][fam].length >= 4000) return false; // many, to find a close partner
  const k = `${split}:${fam}:${run}`;
  if ((donorPerRun.get(k) ?? 0) >= 20) return false;
  const prev = donorPerRun.get(`${split}:${fam}:${run}:ticks`);
  if (prev != null && Math.abs(prev - tick) < minGap) return false;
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
  donorPerRun.set(`${k}:ticks`, donor.tick);
  donorPools[split][fam].push(donor);
}

// ---- family mining ----
// flip families: collect B moments and A donors while scanning; pair afterwards.
const pendingFlipB = { train: [], dev: [] };   // flip_up_edge B sides
const pendingThrownB = { train: [], dev: [] }; // thrown_fall B sides

// Plain falls under an attack where he stayed down and nothing hit him: the same-enemy A boards of thrown_fall.
const quietFalls = { train: [], dev: [] };
function addQuietFall(split, info, moment) {
  const me = moment.arena.me.name, foe = moment.arena.threats[0].name, pool = quietFalls[split];
  if (pool.some((d) => d.run === info.run && Math.abs(d.tick - moment.tick) < 200)
    || pool.filter((d) => d.me === me && d.foe === foe).length >= 30) return;
  const rows = loadTicks(info.run), i = rows.findIndex((r) => r.tick === moment.tick);
  if (rows[i + 2]?.tick !== moment.tick + 2) return;
  const real = whatFollowed(rows, i, DOWN_TICKS), replay = fallBranches(moment.arena, rows[i + 2].me.x - rows[i + 1].me.x);
  if (real.flipped != null || real.hurt != null || !replay || replay.downHit) return;
  pool.push({ run: info.run, tick: moment.tick, arena: moment.arena, source: moment.source, me, foe, split, proof: { proof: 'saved_fall', real } });
}

function mineFlipFamilies(split, info, moment) {
  const a = moment.arena;
  const me = a.me;
  const frames = framesFor(me.id);
  if (!frames || !canFlip(frames, me)) return;
  if (me.lifted === true) return;
  const t0 = a.threats[0];
  const room = roomBehind(a);
  const notThrown = me.thrown !== true && (me.landingLoss ?? 0) <= 0;

  // An enemy off the camera is left out: only build-flips-offscreen.mjs may show that line on one board (F46).
  if (t0.onScreen === false) return;

  // ---- flip_up_edge: B = a fall beside the wall whose flip is hit; A donor
  // = a completed safe flip mid-stage ----
  if (notThrown) {
    if (room <= edgeRoom(me.name)) {
      funnel(split, 'flip_up_edge', 'b_moment');
      const proof = flipFails(info.run, moment.tick, a);
      if (proof.ok && canPool(split, 'flip_up_edge', info.run, moment.tick)) {
        funnel(split, 'flip_up_edge', `flip_fails_${proof.proof}`);
        // Most of these falls end right at the wall: the ones a little off it go first, to spread the room.
        pendingFlipB[split].push({ info, moment, proof, prio: room > 0 ? 0 : 1 });
      } else if (!proof.ok) funnel(split, 'flip_up_edge', `no_proof_${proof.reason}`);
    } else if (room >= SAFE_ROOM) {
      // Not in a hit's pause: he does not know yet when he lands (no landing time in the state, or a false one).
      if (ticksToFlip(me) == null || landsIn(me) == null) funnel(split, 'flip_up_edge', 'donor_in_hit_pause');
      else if (canAddDonor(split, 'flip_up_edge', info.run, moment.tick)) {
        const after = safeFlip(info.run, moment.tick, me.id);
        if (after.ok) {
          addDonor(split, 'flip_up_edge', {
            run: info.run, tick: moment.tick, arena: a, source: moment.source,
            me: me.name, foe: t0.name, split,
            receipt: { flippedTick: after.flippedTick, landedTick: after.landedTick, controlTick: after.controlTick },
          });
        } else {
          funnel(split, 'flip_up_edge', `donor_${after.reason}`);
        }
      }
    } else {
      funnel(split, 'flip_up_edge', 'b_not_at_edge');
    }
  }

  // ---- thrown_fall: B = real thrown fall mid-stage (saved charge, or the
  // charge recovered from the exact throw) whose flip was not hit; A donor =
  // real plain fall mid-stage under an attack that hits the flip ----
  if (room >= MID_ROOM) {
    if (me.thrown === true && cleanBoard(a)) {
      funnel(split, 'thrown_fall', 'b_moment');
      const charge = (me.landingLoss ?? 0) > 0
        ? { ok: true, charge: me.landingLoss, source: 'saved' }
        : { ...recoverThrowCharge(info.run, moment.tick), source: 'recovered' };
      const rows = loadTicks(info.run), i = rows.findIndex((r) => r.tick === moment.tick);
      const real = i < 0 ? null : whatFollowed(rows, i, DOWN_TICKS);
      if (ATTACKING.has(doing(t0))) {
        funnel(split, 'thrown_fall', 'b_enemy_attacking');
      } else if (real?.flipped != null && real.hurt != null) {
        funnel(split, 'thrown_fall', 'b_flip_was_hit');
      } else if (charge.ok && charge.charge > 0) {
        funnel(split, 'thrown_fall', `charge_${charge.source}`);
        if (canPool(split, 'thrown_fall', info.run, moment.tick)) {
          pendingThrownB[split].push({ info, moment, charge, prio: 0 });
        }
      } else {
        funnel(split, 'thrown_fall', `b_no_charge_${charge.reason ?? 'none'}`);
      }
    } else if (notThrown && ATTACKING.has(doing(t0))) {
      if (canAddDonor(split, 'thrown_fall', info.run, moment.tick)) {
        const proof = flipFails(info.run, moment.tick, a);
        if (proof.ok) {
          addDonor(split, 'thrown_fall', {
            run: info.run, tick: moment.tick, arena: a, source: moment.source,
            me: me.name, foe: t0.name, split, proof,
          });
        } else {
          funnel(split, 'thrown_fall', `donor_${proof.reason}`);
          addQuietFall(split, info, moment);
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
  const m = /catching it takes (\d+) ticks after the keys/i.exec(text); // the 12-12 grab text starts "Catching it"
  if (!m) return null;
  return Number(m[1]); // raw walk ticks after the keys (menu's own number)
}

function replayCatch(arena, answerWait) {
  const proof = straightCatchWindow(arena);
  if (!proof || proof.earliest == null || proof.latest == null) return { ok: false, reason: 'straight_catch_unresolved' };
  return {
    ok: true, first: proof.earliest, last: proof.latest,
    firstArrival: proof.earliest + answerWait, lastArrival: proof.latest + answerWait,
    walkSpeed: proof.speed, depthGap: proof.depthGap,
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
  const menuRaw0 = grabTextOf(base);
  const rep0 = replayCatch(a, answer0);
  if (!rep0.ok) { funnel(split, 'grab_after_recovery', `replay_${rep0.reason}`); return; }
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
  if (rep0.first >= open + 3 && menuRaw0 >= open + 3) {
    B = pickSide(base, gap0, rep0); // already late enough unshifted
  } else {
    for (let g = Math.ceil(gap0) + 1; g <= maxGap; g++) {
      const ask = buildStudentAsk(shiftEnemy(a, g), me.name);
      if (!('grab' in ask.options)) { bFail = 'grab_gone'; break; }
      const rep = replayCatch(shiftEnemy(a, g), answer0);
      if (!rep.ok) { bFail = `replay_${rep.reason}`; continue; }
      const menuRaw = grabTextOf(ask);
      if (rep.first >= open + 3 && menuRaw >= open + 3) {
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
  if (rep0.lastArrival <= open - 3 && menuRaw0 != null && menuRaw0 + answer0 <= open - 3) {
    A = pickSide(base, gap0, rep0); // already early enough unshifted
  } else {
    for (let g = Math.floor(gap0) - 1; g >= minGap; g--) {
      const ask = buildStudentAsk(shiftEnemy(a, g), me.name);
      if (!('grab' in ask.options)) { aFail = 'grab_gone'; break; }
      const rep = replayCatch(shiftEnemy(a, g), answer0);
      if (!rep.ok) { aFail = `replay_${rep.reason}`; continue; }
      const menuRaw = grabTextOf(ask);
      if (rep.lastArrival <= open - 3 && menuRaw != null && menuRaw + answer0 <= open - 3) {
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
      const repA = replayCatch(shiftEnemy(a, A.gap), ansA);
      const ansB = Bk.state?.me?.keys_in_ticks ?? 2;
      const repB = replayCatch(shiftEnemy(a, B.gap), ansB);
      if (!repA.ok || repA.lastArrival > open - 3) {
        return { ok: false, reason: 'a_replay_disagrees' };
      }
      if (!repB.ok || repB.first < open + 3) {
        return { ok: false, reason: 'b_replay_disagrees' };
      }
      return { ok: true };
    },
  });
  if (!check.ok) return;
  if (!canPool(split, 'grab_after_recovery', info.run, moment.tick)) return;
  recordPair(split, 'grab_after_recovery', {
    _tick: moment.tick,
    ...(check.shared_options && { shared_options: check.shared_options }),
    family: 'grab_after_recovery',
    id: `grab_after_recovery:${info.run}:${moment.tick}`,
    run: info.run,
    names: { me: me.name, threats: [t0.name] },
    verification: 'engine_rule',
    evidence: {
      open_ticks: open, // the dizzy pose chain 226-229 left (painWindow, px.js @902781)
      base: { gap: Math.round(gap0), ...rep0, run: info.run, tick: moment.tick },
      A: { gap: A.gap, ...A.rep },
      B: { gap: B.gap, ...B.rep },
      walk: { speed: rep0.walkSpeed, depthGap: rep0.depthGap },
      depth: rep0.depthGap,
      rule: 'straight-walk replay (header walking_speed) of the walking frames 5-8 kind-1 catch boxes against the dizzy bodies 226-229 on our own line (engine-targets straightCatchWindow), and the dizzy pose window (open_ticks); the boards print the same walk',
    },
    ruled_out: ruledOut, bad_side: 'B',
    why: `The dizzy window is ${open} ticks. At ${B.gap} away the first possible straight-walk contact is ${B.rep.firstArrival} ticks from now, after recovery. At ${A.gap} away contact is possible by ${A.rep.firstArrival} and guaranteed by ${A.rep.lastArrival} ticks under the same straight walk.`,
    A: A.ask, B: B.ask, diff: check.diff,
  });
}

// ---- pair the pending flip-family B sides ----
// Donor rotation (owner 12-12). Real partner moments are tried least-used first; a moment that
// fails to build or audit is not spent (trying the next matching candidate), and only a kept pair
// claims its donor. The ledger keys on the moment (run/tick), not the object, so the same
// real board offered by both the edge and thrown pools is rotated to an unused moment instead of
// being reused across families. flip_up_edge runs first, so the sparse edge flip wins a moment
// contested with thrown_fall.
// Closest first: HP, MP, answer time, landing time, the guard meter after a throw, and the last two digits of the room
// at the wall. `lean` is the sum of the differences so far: a partner that differs the way earlier ones did is put back.
const differences = (fam, d, b) => {
  const m = d.arena.me, n = b.me, edge = fam === 'flip_up_edge';
  return [(m.hp - n.hp) / 60, ((m.mp ?? 0) - (n.mp ?? 0)) / 40, ((d.arena.answerTicks ?? 10) - (b.answerTicks ?? 10)) / 1.5,
    ((landsIn(m) ?? 0) - (landsIn(n) ?? 0)) / 4, edge ? 0 : ((m.guard ?? 0) - (n.guard ?? 0)) / 15];
};
const leans = { train: {}, dev: {} };
function apart(split, fam, d, b) {
  const lean = (leans[split][fam] ??= [0, 0, 0, 0, 0]), room = roomBehind(d.arena);
  const digits = fam === 'flip_up_edge' && room >= 100 ? Math.abs((Math.round(room) % 100) - Math.round(roomBehind(b))) / 5 : 0;
  return digits + differences(fam, d, b).reduce((sum, x, i) => sum + Math.abs(x) + (Math.sign(x) * lean[i] > 0 ? Math.min(3, Math.abs(lean[i])) : 0), 0);
}

function donorCandidates(split, fam, b, bRun, bTick) {
  const meName = b.me.name, foeName = b.threats[0].name;
  // The same foe on both boards at the wall. After a throw: an attack that hits the flip, from any foe, and in turn
  // with it a quiet fall against the thrower himself. Of these the closest partner; rotatePartners then lifts unused
  // moments ahead of used ones.
  const thrown = fam === 'thrown_fall', quiet = pools[split][fam].filter((r) => r.evidence.A.proof?.proof === 'saved_fall').length;
  const pool = thrown && quiet < pools[split][fam].length - quiet ? quietFalls[split] : donorPools[split][fam];
  const fits = pool
    .filter((d) => d.me === meName && (thrown && pool !== quietFalls[split] ? true : d.foe === foeName)
      && !(thrown && donorLedger.used(momentKey(d)))
      && !(d.run === bRun && Math.abs(d.tick - bTick) < 100))
    .map((d) => ({ d, far: apart(split, fam, d, b) }))
    .sort((x, y) => x.far - y.far);
  return rotatePartners(fits, donorLedger, (x) => momentKey(x.d)).map((x) => x.d);
}

function pairFlipFamily(split, fam, build) {
  // Falls a little off the wall pick their partners first.
  for (const p of shuffle(pendingB[split][fam]).sort((x, y) => x.prio - y.prio)) {
    funnel(split, fam, 'pairing');
    const { info, moment } = p;
    const candidates = donorCandidates(split, fam, moment.arena, info.run, moment.tick);
    if (!candidates.length) { funnel(split, fam, 'no_donor'); continue; }
    let kept = null, failReason = null;
    for (const donor of candidates) {
      const row = build(p, donor);
      if (!row) { failReason = 'build_rejected'; continue; }
      kept = { row, donor };
      break;
    }
    if (!kept) { funnel(split, fam, `donor_${failReason ?? 'none'}`); continue; }
    if (!canPool(split, fam, info.run, moment.tick)) { funnel(split, fam, 'pool_full'); continue; }
    // The pair passed: claim the donor moment only now, so rejected rows never reserve a partner.
    donorLedger.claim(momentKey(kept.donor));
    differences(fam, kept.donor, moment.arena).forEach((x, i) => { (leans[split][fam] ??= [0, 0, 0, 0, 0])[i] += x; });
    recordPair(split, fam, { ...kept.row, _tick: moment.tick }, p.prio ?? 0);
  }
}
const pendingB = {
  train: { flip_up_edge: pendingFlipB.train, thrown_fall: pendingThrownB.train },
  dev:   { flip_up_edge: pendingFlipB.dev, thrown_fall: pendingThrownB.dev },
};

function buildFlipUpEdgePair(p, donor) {
  const fam = 'flip_up_edge';
  const { info, moment, proof } = p;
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
  if (roomA < SAFE_ROOM) { recordDrop(fam, 'donor_near_the_wall'); return null; }
  if (![A, B].every((x) => Number.isFinite(x.state.me.lands_in_ticks))) { recordDrop(fam, 'no_landing_time'); return null; }
  const check = auditPair(fam, A, B, ruledOut);
  if (!check.ok) return null;
  return {
    family: fam,
    id: `flip_up_edge:${info.run}:${moment.tick}`,
    run: info.run,
    names: { me: me.name, threats: [t0.name] },
    verification: proof.proof,
    // Both complete boards, explicit for the selector worker's cross-family ownership check.
    boards: boardRefs(donor, { run: info.run, tick: moment.tick }),
    evidence: {
      B: { run: info.run, tick: moment.tick, room: roomB, line: edgeRoom(me.name), proof },
      A: {
        run: donor.run, tick: donor.tick, room: roomA,
        source: donor.source,
        receipt: donor.receipt, // the completed safe flip: flipped, landed, nothing taken
      },
      rule: 'A flip lands in body-bearing frame 215. In the stay-down branch the same strikes pass through state 12 (fall at most 40), and frames 230/231 have no body.',
    },
    ruled_out: ruledOut, bad_side: 'B', bad_only: true,
    why: `${roomB} behind him (B). ${failText(proof)} In the saved flip with ${roomA} behind him (A) he lands without a hit; that board is not trained.`,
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
    // Both complete boards, explicit for the selector worker's cross-family ownership check.
    boards: boardRefs(donor, { run: info.run, tick: moment.tick }),
    evidence: {
      B: {
        run: info.run, tick: moment.tick,
        thrown: true, landingLoss: hp, charge_source: charge?.source ?? 'saved', // px.js A3
        charge_receipt: charge?.source === 'recovered' ? charge : undefined,
        room: Math.round(roomBehind(a)),
      },
      A: {
        run: donor.run, tick: donor.tick, thrown: false,
        room: Math.round(roomBehind(donor.arena)), source: donor.source, proof: donor.proof,
      },
      rule: 'px.js @864373: a state-12 body at ground takes its landing charge (hit kind "land"); @866199: leaving state 12 (the flip frames 180-188, state 6) zeroes A3, so flip_up skips it',
    },
    ruled_out: ruledOut, bad_side: 'B',
    why: `A real thrown fall mid-stage: the throw left a landing charge of ${hp} base HP (px.js A3${charge?.source === 'recovered' ? `, recovered from the exact throw at tick ${charge.throwTick} and the uninterrupted tick receipt through the landing at tick ${charge.landTick}` : ', read from the saved state'}; B) — staying down takes it on landing (@864373), while flipping upright leaves state 12 and clears the charge before the landing (@866199). In the fall without a throw (A) the enemy attacks: ${failText(donor.proof)}`,
    A, B, diff: check.diff,
  };
}

// ---- selection (same diverse-pick rules as the other builders) ----
function selectDiverse(candidates, limit, usedIds = new Set()) {
  if (limit <= 0) return [];
  const byPrio = new Map();
  for (const c of candidates) {
    const p = c._priority ?? 0;
    if (!byPrio.has(p)) byPrio.set(p, []);
    byPrio.get(p).push(c);
  }
  const ordered = [...byPrio.keys()].sort((a, b) => a - b).flatMap((p) => shuffle(byPrio.get(p)));
  const picked = [];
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
      const refs = c.boards ? [momentKey(c.boards.A), momentKey(c.boards.B)] : [c.id];
      if (refs.some((ref) => usedIds.has(ref))) continue;
      if ((perRun.get(c.run) ?? 0) >= maxRun) continue;
      const mu = `${c.names.me}_vs_${c.names.threats[0]}`;
      if ((perMatchup.get(mu) ?? 0) >= maxMatchup) continue;
      const ts = ticksByRun.get(c.run) ?? [];
      if (ts.some((t) => Math.abs(t - c._tick) < minTickGap)) continue;
      for (const ref of refs) usedIds.add(ref);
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
// flip_up_edge in training: at most a third stands right at the wall (0 behind him), or he learns the zero (F64).
// The two flip families: neither more than 1.5 times the other.
const FLIP_RATIO = 1.5;
const selected = { train: {}, dev: {} };
for (const split of ['train', 'dev']) {
  for (const fam of FAMILIES) {
    const pool = pools[split][fam], limit = TARGETS[fam][split], used = new Set();
    if (fam === 'flip_up_edge' && split === 'train') {
      const off = selectDiverse(pool.filter((r) => r.evidence.B.room > 0), limit, used);
      selected[split][fam] = [...off, ...selectDiverse(pool.filter((r) => r.evidence.B.room === 0), Math.min(limit - off.length, Math.floor(off.length / 2)), used)];
    } else if (fam === 'thrown_fall') {
      const most = Math.min(limit, Math.floor(FLIP_RATIO * selected[split].flip_up_edge.length));
      const quiet = (r) => r.evidence.A.proof.proof === 'saved_fall';
      const same = selectDiverse(pool.filter(quiet), Math.floor(most / 2), used);
      const hit = selectDiverse(pool.filter((r) => !quiet(r)), most - same.length, used);
      selected[split][fam] = [...hit, ...same.slice(0, hit.length)];
    } else {
      selected[split][fam] = selectDiverse(pool, limit, used);
    }
  }
  const { flip_up_edge: edge, thrown_fall: thrown } = selected[split];
  edge.length = Math.min(edge.length, Math.floor(FLIP_RATIO * thrown.length));
}

// No donor run may cross the train/dev line.
const donorRunLeaks = () => [...trainOutRows, ...devOutRows]
  .filter((r) => r.evidence?.A?.run && HAS_SPLIT && forbiddenSplit(r.evidence.A.run, r.run))
  .map((r) => ({ pair: r.id, donor: r.evidence.A.run }));
const forbiddenSplit = (donor, pair) => {
  if (!HAS_SPLIT) return false; // without a split file no line to cross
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
  if (keptOut(SPLIT).has(run)) return 'sealed';
  if (SPLIT.val?.includes(run)) return 'dev';
  return 'train';
}
const donorSplitLeaks = [...trainOutRows, ...devOutRows].filter((r) => {
  const run = r.evidence?.A?.run;
  if (!run || !HAS_SPLIT) return false;
  return splitOf(run) !== splitOf(r.run) || splitOf(run) === 'sealed';
});

if (overlapTrainDev.length
    || overlapTrainBaseDev.length || overlapDevBaseDev.length || overlapDevBaseTrain.length || overlapDevPriorSplits.length
    || perRunViolations().length || nonTaughtViolations || donorSplitLeaks.length
    || donorRunLeaks().length) {
  console.error('INTEGRITY CHECK FAILED:', JSON.stringify({
    overlapTrainDev,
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
    extra.rooms = Object.fromEntries(['train', 'dev'].map((s) => [s, selected[s][fam].map((r) => r.evidence.B.room).sort((a, b) => a - b)]));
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
      donorsUsed: donorLedger.claimed(),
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
    // Rule 5 (no "never use move X" family): the menu has two moves, so lowering one raises the other. Flipping up
    // goes down beside the wall and under an attack, staying down goes down after a throw.
    contrast: {
      flip_up_down: 'flip_up_edge B, thrown_fall A',
      stay_down_down: 'thrown_fall B',
    },
    receipts: {
      landing_charge: 'px.js @864373 (state-12 body at ground, hit kind "land"); skipped when the frame leaves state 12 (@866199); saved landingLoss, or recovered from the exact throw + an uninterrupted tick receipt (caught origin, landing drop, enemy far)',
      dizzy_window: 'open_ticks = pose frames 226-229 left (src/state/arena.mjs painWindow; px.js @902781)',
      flip_fails: 'the attack under way at the question replayed against both answers (training/fall-branches.mjs), or the saved flip hit as it landed, with the recorded attacks replayed against the same fall without the flip',
    },
  },
  families: familyReport,
};

writeFileSync(`${OUT_DIR}/build-flips-falls-report.json`, JSON.stringify(report, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(report, null, 2));
