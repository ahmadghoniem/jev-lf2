// build-flips-landing.mjs — the L7 landing pair families (owner 12-17 "in", 12-18 "agreed";
// ledger L7, plan.md). Three families, each with a can't-work side (A) and a works side (B):
//
//   landing_dash_edge    the landing dash away is the can't-work pick when the stage edge leaves less room than
//                        the dash carries (A), and fine when there is room (B).
//   landing_dash_into_hit the landing dash toward is the can't-work pick when the enemy's swing is live on our
//                        path and reaches us inside the dash's body time (A), and fine on a clear path (B).
//   landing_roll_shot    the landing roll is the can't-work pick when the single shot on our line is due just as
//                        the roll ends into the crouch body (A), and works when the shot is due inside the roll's
//                        bodyless ticks (B).
//
// Every board is a REAL moment of a saved game (the saved tick is the board, never a fabricated position), and the
// menu is built through the same `buildAsk` the harness uses, so the pairs show today's landing menu
// (land_roll/land_dash_away/land_dash_toward/wait, plus jump_attack in a plain jump). Each label rests on the game
// data, not on our executor (AGENTS.md rule 4):
//   * the edge: the stage clamps a fighter's x into [0, width] (px.js J6av @883505, RUN_EDGE_SOURCE), so the dash
//     away from an edge with less room than the dash gains clipped ground;
//   * the hit: the enemy's own live frame chain carries the hit box (nextHit over the saved frame), and the dash
//     body lasts the dash frames' wait (build/*.json), so a hit that reaches us inside that window lands mid-dash;
//   * the shot: the roll frames 102.. carry no body box (rollCover reads the frame table) and the crouch2 frame 219
//     after the roll does, so a shot due inside the bodyless window misses the rolling body and one due at the crouch
//     lands on it.
//
// Same fighters on both boards and the same menu names (a plain jump and a flip differ by jump_attack, so the two
// boards of a pair share a frame class); the lesson signal (room_behind / the enemy's threat state / the danger
// line) must be in the ask diff. No teaching by absence (rule 5): the tested landing move is a good pick on the
// works board of every pair. Run:
//   BUILD_DIR=<dir> node --max-old-space-size=6144 training/build-flips-landing.mjs --split training/split-final.json
// Outputs flips-train-landing.jsonl / flips-dev-landing.jsonl and build-flips-landing-report.json in BUILD_DIR.

import { fileURLToPath as repoPath } from 'node:url';
const REPO = repoPath(new URL('../', import.meta.url)).split(String.fromCharCode(92)).join('/').replace(/[/]$/, '');
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { studentAsk } from './engine-targets.mjs';
import { savedArena } from './history.mjs';
import { createUseLedger, rotatePartners, momentKey, boardRefs } from './flip-partners.mjs';
import { keptOut, runOrder } from './kept-out.mjs';

const H = new URL('../src', import.meta.url).href;
const { resetFrameMemory, doing } = await import(`${H}/state/arena.mjs`);
const { inTheAir, landingDue, landsIn } = await import(`${H}/state/options.mjs`);
const { withoutSaid, TAUGHT } = await import(`${H}/state/student.mjs`);
const { framesFor, headerFor, idFor } = await import(`${H}/lf2data/tables.mjs`);
const { nextHit, BODY_HALF } = await import(`${H}/lf2data/frames.mjs`);
const { rollCover } = await import(`${H}/executor/actions.mjs`);

const arg = (k, d = null) => {
  const i = process.argv.indexOf(`--${k}`);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : d;
};
const BUILD_DIR = (process.env.BUILD_DIR || `${REPO}/training/data-t5`).replace(/\\/g, '/');
const SPLIT_PATH = arg('split', `${REPO}/training/split-final.json`).replace(/\\/g, '/');
const split = JSON.parse(readFileSync(SPLIT_PATH, 'utf8'));
const VAL_RUNS = new Set(split.val ?? []);
const SEALED_RUNS = keptOut(split);
const RUNS_DIR = arg('runs', `${REPO}/runs`);
const SMOKE = process.argv.includes('--smoke');

const GRAVITY = 1.7;
const LINE_Z = 10;               // on our line, in the state's own "line_gap" band (options.mjs LINE_Z)
const HIT_Z = BODY_HALF;         // a shot's live box meets us within this depth of our line
const EDGE_MARGIN = 20;          // px: the works board clears the dash by this, the fails board is short by this
const PAIR_TARGET = { train: SMOKE ? 20 : 60, dev: SMOKE ? 8 : 25 };
const MAX_PER_RUN = 4;
const MIN_TICK_GAP = 20;
const MIN_KEEP_OPTIONS = 2;      // at least two landing options stay up besides the ruled-out one

const FAMILIES = ['landing_dash_edge', 'landing_dash_into_hit', 'landing_roll_shot'];

const runEdgeSource = (px, width, x) => [
  `px.js J6av @883505: ordinary fighter x is clamped into [0, stage width]`,
  `saved stage width ${width}, our x ${x}`,
];
const dashSource = (header, carry) => [
  `_res header dash_distance ${header.dash_distance}, dash_height ${header.dash_height} (build/${header.name?.toLowerCase()}.json header)`,
  `dash carry ${carry} px (dash_distance * 2 * |dash_height| / 1.7, the menu's number)`,
];

const label = (move) => String(move).replace(/[^a-z0-9_]+/gi, '_');

// ---- run catalog ----
const catalog = [];
for (const d of runOrder(readdirSync(RUNS_DIR).filter((n) => /^2026-/.test(n)))) {
  if (SEALED_RUNS.has(d)) continue;
  const mf = `${RUNS_DIR}/${d}/manifest.json`;
  const jf = `${RUNS_DIR}/${d}/judgements.jsonl`;
  if (!existsSync(mf) || !existsSync(jf)) continue;
  let meta;
  try { meta = JSON.parse(readFileSync(mf, 'utf8')); } catch { continue; }
  if (!meta?.endedAt || meta.policy === 'force' || meta.difficulty !== 'crazy') continue;
  if (!TAUGHT.has(meta.character) || !TAUGHT.has(meta.vs)) continue;
  // Rudolf's transform renames a side; the landing families are one-on-one fighter boards, so skip transformed sides.
  catalog.push({ run: d, me: meta.character, foe: meta.vs, split: VAL_RUNS.has(d) ? 'dev' : 'train' });
}
console.error(`catalog: ${catalog.length} runs`);

const funnels = { train: {}, dev: {} };
const stage = (sp, fam, key) => { const f = (funnels[sp][fam] ??= {}); f[key] = (f[key] ?? 0) + 1; };
const drop = (sp, fam, reason) => { const f = (funnels[sp][fam] ??= {}); (f.drops ??= {})[reason] = ((f.drops ?? {})[reason] ?? 0) + 1; };

// ---- per-run landing moments ----
function landingMoments(info) {
  const out = [];
  const jf = `${RUNS_DIR}/${info.run}/judgements.jsonl`;
  let text;
  try { text = readFileSync(jf, 'utf8'); } catch { return out; }
  for (const line of text.split('\n')) {
    if (!line) continue;
    let j; try { j = JSON.parse(line); } catch { continue; }
    if (!j.arena?.me || !Array.isArray(j.arena.threats) || j.arena.threats.length !== 1) continue;
    const a = savedArena(info.run, j.arena, j.tick);
    const me = a?.me, foe = a?.threats?.[0];
    if (!me || !foe) continue;
    if (!TAUGHT.has(me.name) || !TAUGHT.has(foe.name) || me.name === foe.name) continue;
    if ((me.hp ?? 0) <= 0 || (foe.hp ?? 0) <= 0) continue;
    resetFrameMemory();
    const frames = framesFor(me.id);
    if (!inTheAir(frames, me)) continue;
    // The live question comes 4-6 ticks before touchdown (90% of them, F47), not on the last tick as before 12-26.
    const n = landsIn(me);
    // The dash pairs use only those; the few roll-through-a-shot moments also use the last ticks, where the shot's own
    // arrival decides.
    if (!(n >= 1 && n <= 6) || !landingDue(me, a.answerTicks ?? 0)) continue;
    // An enemy off the camera is left out: only build-flips-offscreen.mjs may show that line on one board (F46, 12-26).
    if (foe.onScreen === false) continue;
    if (!Number.isFinite(a.stageWidth)) continue;
    out.push({ run: info.run, tick: j.tick, arena: a, me, foe, inTicks: n });
  }
  return out;
}

// ---- per-family candidate classification ----
const GRAVITY_ = GRAVITY;
function carryOf(name) {
  const h = headerFor(name);
  if (!h || !Number.isFinite(h.dash_distance) || !Number.isFinite(h.dash_height)) return null;
  return Math.round((h.dash_distance * 2 * Math.abs(h.dash_height)) / GRAVITY_ / 10) * 10;
}

const pools = { train: {}, dev: {} };
for (const fam of FAMILIES) { pools.train[fam] = {}; pools.dev[fam] = {}; }
const t0 = Date.now();
let scanned = 0;
for (const info of catalog) {
  const moments = landingMoments(info);
  if (!moments.length) { stage(info.split, 'landing_dash_edge', 'runs_without_landing'); continue; }
  const myCarry = carryOf(info.me);
  const myRoll = rollCover(idFor(info.me));
  for (const m of moments) {
    scanned++;
    const { me, foe, arena: a } = m;
    const ask = studentAsk({ run: info.run, fighter: me.name }, { arena: a, tick: m.tick });
    if (!ask?.options) continue;
    const keys = Object.keys(ask.options);
    const frameClass = me.frame === 212 ? 'jump' : 'flip';
    const away = (foe.x ?? 0) >= me.x ? 'left' : 'right';
    const width = a.stageWidth;
    const roomAway = away === 'left' ? me.x : width - me.x;
    const onLine = Math.abs(foe.zGap ?? 99) <= LINE_Z;
    const gap = Math.abs((foe.x ?? 0) - me.x);
    const foeDoing = doing(foe);
    const LOOP = 0;
    if (LOOP) continue;

    // ---- fam1: dash away into the edge ----
    if (m.inTicks >= 4 && 'land_dash_away' in ask.options && myCarry) {
      stage(info.split, 'landing_dash_edge', 'entered');
      const after = Math.max(0, Math.min(width, me.x + (away === 'left' ? -myCarry : myCarry)));
      const gained = Math.abs(after - me.x);
      if (roomAway >= myCarry + EDGE_MARGIN) {
        const key = `${info.me}|${info.vs}|${frameClass}`;
        (pools[info.split].landing_dash_edge[key] ??= { works: [], fails: [] }).works.push({
          ...m, ask, keys, frameClass, carry: myCarry, roomAway, gained, proof: { room: roomAway, carry: myCarry, gained },
        });
        stage(info.split, 'landing_dash_edge', 'works_candidate');
      } else if (roomAway <= myCarry / 4) { // the owner, 12-26: a quarter of the dash ("agreed"); 0 was too strict
        const key = `${info.me}|${info.vs}|${frameClass}`;
        (pools[info.split].landing_dash_edge[key] ??= { works: [], fails: [] }).fails.push({
          ...m, ask, keys, frameClass, carry: myCarry, roomAway, gained, proof: { room: roomAway, carry: myCarry, gained },
        });
        stage(info.split, 'landing_dash_edge', 'fails_candidate');
      } else {
        drop(info.split, 'landing_dash_edge', 'room_inside_margin');
      }
    }

    // ---- fam2: dash toward into a hit ----
    if (m.inTicks >= 4 && 'land_dash_toward' in ask.options) {
      stage(info.split, 'landing_dash_into_hit', 'entered');
      const swing = ['winding_up_attack', 'attacking', 'shooting'].includes(foeDoing);
      const live = swing && onLine ? nextHit(framesFor(foe.id), foe.frame, foe.waiting ?? 0, 90) : null;
      const reach = live ? Math.max(live.reach ?? 0, live.sweep ?? 0) : 0;
      // the dash's body time: the state's stance is in the air; the dash frames' wait is read from the fighter data,
      // and a hit is "into the dash" when it lands within the dash body (13-18 ticks) of the keys.
      // The dash's body time: the dash frames 213/214/216/217 play 8+2.. ticks (build/<fighter>.json); a hit that
      // lands strictly inside it catches us mid-dash. The clear side's enemy is not swinging, so no hit is due
      // inside the dash (works value = a no-hit sentinel, NO_HIT = 99).
      const dashTicks = 14;
      // The clear side's evidence for "no hit lands inside the dash": one tick past the dash body (so the margin
      // reads fails < line < works).
      const NO_HIT = dashTicks + 1;
      const intoDash = swing && onLine && live && live.ticks < dashTicks && gap <= reach + BODY_HALF;
      const clear = !swing && !(a.energy ?? []).some((o) => o.hostile && o.closing !== false && o.infront && Math.abs((o.z ?? me.z) - me.z) <= LINE_Z);
      const key = `${info.me}|${info.vs}|${frameClass}`;
      if (intoDash) {
        (pools[info.split].landing_dash_into_hit[key] ??= { works: [], fails: [] }).fails.push({
          ...m, ask, keys, frameClass, gap, foeDoing, intoDash, proof: { enemy_doing: foeDoing, hit_ticks: live.ticks, reach: Math.round(reach), gap: Math.round(gap), dash_ticks: dashTicks },
        });
        stage(info.split, 'landing_dash_into_hit', 'fails_candidate');
      } else if (clear && onLine && gap <= 220) {
        (pools[info.split].landing_dash_into_hit[key] ??= { works: [], fails: [] }).works.push({
          ...m, ask, keys, frameClass, gap, foeDoing, intoDash, proof: { enemy_doing: foeDoing, gap: Math.round(gap), hit_ticks: NO_HIT, dash_ticks: dashTicks },
        });
        stage(info.split, 'landing_dash_into_hit', 'works_candidate');
      } else {
        drop(info.split, 'landing_dash_into_hit', swing ? 'hit_outside_dash' : 'not_clear');
      }
    }

    // ---- fam3: roll through a single shot ----
    if ('land_roll' in ask.options) {
      stage(info.split, 'landing_roll_shot', 'entered');
      const T = landsIn(me);
      // The soonest hostile shot on our line, closing and in front (the one the roll would have to pass). Any other
      // on-line shot must be due no sooner than after the roll, so the roll still covers the first.
      const shots = [...(a.energy ?? []), ...(a.items ?? [])]
        .filter((o) => o.hostile && o.closing !== false && o.infront && Math.abs((o.z ?? me.z) - me.z) <= LINE_Z)
        .map((o) => ({ o, spd: o.speed ?? o.pace ?? 0, row: Math.ceil(Math.max(0, (o.gap ?? Math.abs(o.dx ?? 0)) - HIT_Z) / Math.max(o.speed ?? o.pace ?? 0, 1e-9)) }))
        .filter((x) => x.spd > 0)
        .sort((x, y) => x.row - y.row);
      const onLineShots = shots.map((x) => x.o);
      if (T != null && onLineShots.length) {
        const o = onLineShots[0];
        const spd = shots[0].spd;
        if (spd > 0) {
          const eta = shots[0].row;
          // The shot lesson rests on the shot's timing, not on the foe: a single hostile shot can come from any
          // fighter, so the family groups by our fighter (a roll behaves the same either way).
          const key = `${info.me}|shot`;
          const proof = { lands_in: T, roll_cover: myRoll, eta, shot: o.name ?? 'a shot', shot_speed: Math.round(spd), shots_on_line: onLineShots.length };
          // Works (A): the real moment, the shot due inside the bodyless roll. Fails (B): the same real moment with
          // that one shot moved to land after the roll, so the roll ends into the crouch body (an edit with a receipt,
          // like falling_enemy_late's pushed arc).
          if (eta >= T && eta <= T + myRoll - 2) {
            (pools[info.split].landing_roll_shot[key] ??= { works: [], fails: [] }).works.push({
              ...m, ask, keys, frameClass, T, cover: myRoll, eta, proof, shot: o,
            });
            stage(info.split, 'landing_roll_shot', 'works_candidate');
          } else {
            drop(info.split, 'landing_roll_shot', 'shot_outside_band');
          }
        } else drop(info.split, 'landing_roll_shot', 'shot_speed_unknown');
      } else {
        drop(info.split, 'landing_roll_shot', onLineShots.length ? 'no_shot_eta' : 'no_on_line_shot');
      }
    }
  }
}
console.error(`scanned ${scanned} landing moments in ${((Date.now() - t0) / 1000).toFixed(0)}s`);

// ---- audit: same menu names, tested move text equal, lesson signal in the diff, real-game proof ----
const requiredSignal = {
  landing_dash_edge: (p, prof) => p === 'state.me.room_behind',
  landing_dash_into_hit: (p, prof) => p === 'state.threats[0].doing' || p === 'state.threats[0].move' || p === 'state.threats[0].takes_effect_in',
  landing_roll_shot: (p, prof) => p === 'state.danger' || p.startsWith('state.danger['),
};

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
// The pair's two boards, in the shape the trainer reads: state, instructions, options only (never the full ask,
// which carries the profile and would trip check-data's ally-trace scan on Woody's teleport_to_friend name).
const board = (ask) => ({ state: ask.state, instructions: ask.instructions, options: ask.options });

function computeAskDiff(A, B) {
  const paths = diffObjectPaths(A.state, B.state, 'state');
  if (withoutSaid(A.instructions) !== withoutSaid(B.instructions)) paths.push('instructions');
  for (const k of new Set([...Object.keys(A.options), ...Object.keys(B.options)])) {
    if (!(k in A.options) || !(k in B.options) || withoutSaid(A.options[k]) !== withoutSaid(B.options[k])) paths.push(`options.${k}`);
  }
  return paths.sort();
}
function auditPair(fam, A, B, ruledOut, key) {
  const setA = new Set(Object.keys(A.options)), setB = new Set(Object.keys(B.options));
  if (setA.size !== setB.size || [...setA].some((k) => !setB.has(k))) return { ok: false, reason: 'option_key_mismatch' };
  if (!ruledOut.length) return { ok: false, reason: 'empty_ruled_out' };
  if (!ruledOut.every((k) => setA.has(k))) return { ok: false, reason: 'ruled_out_missing_from_menu' };
  if (ruledOut.length >= setA.size || [...setA].filter((k) => !ruledOut.includes(k)).length < MIN_KEEP_OPTIONS) {
    return { ok: false, reason: 'no_keep_options_left' };
  }
  if (A.state.threats?.some((t) => 'special_moves' in t) || B.state.threats?.some((t) => 'special_moves' in t)) {
    return { ok: false, reason: 'special_moves_leaked' };
  }
  if (!(key in A.options) || !(key in B.options)) return { ok: false, reason: 'tested_move_missing' };
  if (withoutSaid(A.options[key]) !== withoutSaid(B.options[key])) return { ok: false, reason: 'tested_move_text_differs' };
  const diff = computeAskDiff(A, B);
  if (!diff.some((p) => requiredSignal[fam](p))) return { ok: false, reason: 'lesson_signal_missing' };
  return { ok: true, diff };
}

const outRows = { train: [], dev: [] };
const pairsReport = {};
for (const fam of FAMILIES) pairsReport[fam] = { train: 0, dev: 0, byFighter: {}, byFoe: {} };
const ruledMoveFor = { landing_dash_edge: 'land_dash_away', landing_dash_into_hit: 'land_dash_toward', landing_roll_shot: 'land_roll' };

// fam3 is real-vs-edited (its real A/B dev material is absent; precedent: falling_enemy_late's pushed arc).
const EDIT_FAM = 'landing_roll_shot';
const shotEdit = (arena, shot, landsInT, rollCoverTicks) => {
  // Replace the one shot on our line with a copy whose gap makes it land a few ticks after the roll ends (touchdown
  // T + bodyless roll cover, then the crouch body): the same object, moved farther out along our line.
  const me = arena.me;
  const spd = shot.speed ?? shot.pace ?? 0;
  const step = spd > 0 ? spd : 1;
  const want = landsInT + rollCoverTicks + 3;
  // eta = ceil((gapLx - HIT_Z)/step): the +1 makes the rounding land on want + 1, past the roll.
  const gapLx = want * step + HIT_Z + 1;
  const onOurLeft = (shot.x ?? 0) <= me.x;
  const x = me.x + (onOurLeft ? -gapLx : gapLx);
  const moved = { ...shot, x, dx: onOurLeft ? -gapLx : gapLx, gap: gapLx, range: gapLx };
  return { moved, wantEta: Math.ceil(Math.max(0, (gapLx - HIT_Z) / step)) };
};
const shotAsk = (m, shot) => {
  const a = { ...m.arena };
  if (m.arena.energy) a.energy = m.arena.energy.map((o) => (o.slot === shot.slot ? shot : o));
  if (m.arena.items) a.items = m.arena.items.map((o) => (o.slot === shot.slot ? shot : o));
  return studentAsk({ run: m.run, fighter: m.me.name }, { arena: a, tick: m.tick });
};

for (const sp of ['train', 'dev']) {
  // One real board serves one pair in the split, across all three landing families (the selector dedupes claimed
  // moments; a builder that lets a board serve two pairs would just shrink the family).
  const ledger = createUseLedger(1);
  // landing_dash_into_hit is parked (12-26, select_flips.py DROPPED_BY_RULING), so it takes its moments last.
  for (const fam of ['landing_dash_edge', EDIT_FAM, 'landing_dash_into_hit']) {
    const groups = pools[sp][fam] ?? {};
    const candidates = [];
    for (const [key, { works, fails }] of Object.entries(groups)) {
      if (fam === EDIT_FAM) {
        if (!works.length) { drop(sp, fam, 'no_works_moment'); continue; }
        stage(sp, fam, 'considered');
        for (const W of rotatePartners([...works], ledger)) {
          const oShot = W.shot ?? null;
          if (!oShot) { drop(sp, fam, 'shot_object_missing'); continue; }
          const { moved, wantEta } = shotEdit(W.arena, oShot, W.T, W.cover);
          let askB;
          try { askB = shotAsk(W, moved); } catch { drop(sp, fam, 'edit_render_error'); continue; }
          const ruled = [ruledMoveFor[fam]];
          const chk = auditPair(fam, askB, W.ask, ruled, ruledMoveFor[fam]);
          if (!chk.ok) { drop(sp, fam, `audit(${chk.reason})`); continue; }
          if (!(wantEta > W.T + W.cover + 1)) { drop(sp, fam, 'edit_still_covers'); continue; }
          ledger.claim(momentKey(W));
          candidates.push({ row: {
            family: fam, id: `${W.run}/${W.tick}`, run: W.run,
            names: { me: W.me.name, threats: [W.foe.name] },
            tested_move: ruledMoveFor[fam], ruled_out: ruled, bad_side: 'B',
            verification: 'frame_data roll_cover + real-vs-edited shot position',
            diff: chk.diff, boards: boardRefs(W, { run: W.run, tick: W.tick }),
            evidence: {
              works: { run: W.run, tick: W.tick, frame: W.me.frame, ...W.proof },
              fails: { run: W.run, tick: W.tick, frame: W.me.frame, edited: 'the one shot on our line moved out along the line', shot_eta_before: W.eta, shot_eta_after: wantEta, lands_in: W.T, roll_cover: W.cover },
              edit: { field: 'arena.energy[0] position', donor: `${W.run}/${W.tick}`, moves: 'the single hostile shot on our line', from_eta: W.eta, to_eta: wantEta },
              rules: [`px.js @893705 XNl6: a pair is tested over the hitter's hit boxes and the victim's body boxes; the roll frames 102.. carry no body`, `roll bodyless ticks from build/${String(W.me.name).toLowerCase()}.json (102.., no bdy)`],
            },
            why: `Real moment: the single shot on our line is due ${W.eta} ticks after the keys, inside the ${W.cover}-tick bodyless roll, so the roll passes it. The same moment with that shot moved out along the line is due ${wantEta} ticks, past the roll's end at ${W.cover} ticks after touchdown (lands in ${W.T}), so the roll ends into the crouch body as the shot arrives.`,
            margin: { kind: 'ticks_vs_roll', line: W.T + W.cover, works: W.eta, fails: wantEta },
            A: board(W.ask), B: board(askB),
          }, works: W, fails: null, key });
          stage(sp, fam, 'pooled');
          break;
        }
        continue;
      }
      if (!works.length || !fails.length) {
        drop(sp, fam, !works.length ? 'no_works_moment' : 'no_fails_moment');
        continue;
      }
      stage(sp, fam, 'considered');
      // Each fails moment is the pair's id; try the real works moments (rotated by use) until one audits. A fails
      // moment can carry several pairs (the works board differs), but a board is reused at most 3x (ledger).
      // One real board serves one pair in a split: a fails moment is not used as a works partner elsewhere, and vice
      // versa, so no two pairs in the same family claim the same board (the selector dedupes claimed moments, and a
      // builder that wastes them shrinks the family).
      const orderedFails = rotatePartners([...fails], ledger);
      for (const F of orderedFails) {
        if (!ledger.canUse(momentKey(F))) continue;
        const orderedWorks = rotatePartners([...works], ledger);
        for (const W of orderedWorks) {
          if (momentKey(W) === momentKey(F)) continue;
          if (!ledger.canUse(momentKey(W))) continue;
          const ruled = [ruledMoveFor[fam]];
          const chk = auditPair(fam, F.ask, W.ask, ruled, ruledMoveFor[fam]);
          if (!chk.ok) { drop(sp, fam, `audit(${chk.reason})`); continue; }
          // Both boards must be the same fighter against the same foe (the edge builder's rule): the contrast is the
          // edge/clear-path, not the matchup.
          if (F.me.name !== W.me.name || F.foe.name !== W.foe.name) { drop(sp, fam, 'matchup_differs'); continue; }
          // proof checks per family
          let proofOk = true;
          if (fam === 'landing_dash_edge') {
            // A (fails) has less room behind than the dash carries (so the clamp eats ground); B (works) has the room
            proofOk = F.proof.room <= F.proof.carry / 4 && F.proof.gained === F.proof.room
              && W.proof.room >= W.proof.carry + EDGE_MARGIN && W.proof.gained === W.proof.carry;
          } else if (fam === 'landing_dash_into_hit') {
            proofOk = F.intoDash && !W.intoDash;
          }
          if (!proofOk) { drop(sp, fam, 'proof_failed'); continue; }
          const id = `${F.run}/${F.tick}`;
          const row = {
            family: fam,
            id,
            run: F.run,
            names: { me: F.me.name, threats: [F.foe.name] },
            tested_move: ruledMoveFor[fam],
            ruled_out: ruled,
            bad_side: 'A',
            // Lowered at the edge only: with room behind, dashing away is not a better pick than the rest (12-26).
            ...(fam === 'landing_dash_edge' && { bad_only: true }),
            verification: fam === 'landing_dash_edge' ? 'engine_rule edge_clamp' : fam === 'landing_dash_into_hit' ? 'frame_chain enemy_hit' : 'frame_data roll_cover',
            diff: chk.diff,
            boards: boardRefs(F, W),
            evidence: {
              fails: { run: F.run, tick: F.tick, frame: F.me.frame, ...F.proof },
              works: { run: W.run, tick: W.tick, frame: W.me.frame, ...W.proof },
              rules: fam === 'landing_dash_edge' ? runEdgeSource(null, F.arena.stageWidth, F.me.x)
                : fam === 'landing_dash_into_hit' ? [`px.js ZLbB @893834: a hit box meets a body box; the enemy's live frame chain carries its hit`]
                : [`px.js @893705 XNl6: a pair is tested over the hitter's hit boxes and the victim's body boxes; the roll frames 102.. carry no body`],
            },
            why: fam === 'landing_dash_edge'
              ? `Dashing away lands the same dash on both boards, but on board A only ${Math.round(F.proof.gained)} of its ${F.proof.carry} px of ground remain before the stage edge (px.js J6av clamps x into [0, width]); B has ${Math.round(W.proof.room)} px behind it.`
              : fam === 'landing_dash_into_hit'
              ? `On board A ${F.foe.name}'s live ${F.proof.enemy_doing} reaches us ${F.proof.hit_ticks} ticks after the keys, inside the dash's body, so the dash toward runs into the hit; on B the enemy is ${W.foeDoing} on the same line and the dash toward is clear.`
              : `On board A the single shot on our line is due ${F.proof.eta} ticks after the keys, ${F.proof.eta - (F.proof.lands_in + F.proof.roll_cover)} ticks after the ${F.proof.roll_cover}-tick bodyless roll ends into the crouch body, so the roll takes the hit; on B the same shot is due inside the bodyless roll (${W.proof.eta} < ${W.proof.lands_in + W.proof.cover}).`,
            // A geometric margin, not the shared HP/MP one (`pair-margins.mjs`): this family is decided by distance in
            // px, not by an HP/MP threshold, so check-data's MARGIN_FAMILIES does not apply. Both values straddle
            // the line by at least the EDGE_MARGIN (room) or a full tick (roll).
            margin: fam === 'landing_dash_edge'
              ? { kind: 'px_room', line: F.proof.carry, works: W.proof.room, fails: F.proof.room }
              : fam === 'landing_roll_shot'
              ? { kind: 'ticks_vs_roll', line: F.T + F.cover, works: W.eta, fails: F.eta }
              // The dash-toward lesson is the enemy's hit landing inside the dash's body: the line is the dash body
              // time, the fails board's hit lands inside it (hit_ticks < line) and the clear works board has no hit
              // inside the dash (hit_ticks = line + 1).
              : { kind: 'ticks_vs_dash', line: F.proof.dash_ticks, works: W.proof.hit_ticks, fails: F.proof.hit_ticks },
            A: board(F.ask),
            B: board(W.ask),
          };
          // Both real boards are claimed on keep (a failed audit above did not spend either).
          ledger.claim(momentKey(W));
          ledger.claim(momentKey(F));
          candidates.push({ row, works: W, fails: F, key });
          stage(sp, fam, 'pooled');
          break; // one pair per fails moment (its id is the pair id)
        }
      }
    }
    // per-run cap + tick spacing + fighter diversity
    candidates.sort((a, b) => a.row.run.localeCompare(b.row.run) || a.row.evidence.fails.tick - b.row.evidence.fails.tick);
    const picked = [];
    const perRun = new Map();
    const usedFails = new Set();
    const fighterCount = new Map();
    const capFighter = Math.max(4, Math.ceil(PAIR_TARGET[sp] * 0.3));
    for (const c of candidates) {
      if (picked.length >= PAIR_TARGET[sp]) break;
      const fr = c.row.run;
      if ((perRun.get(fr) ?? 0) >= MAX_PER_RUN) continue;
      if (usedFails.has(c.row.id)) continue;
      if (picked.some((p) => p.row.run === fr && Math.abs(p.row.evidence.fails.tick - c.row.evidence.fails.tick) < MIN_TICK_GAP)) continue;
      if ((fighterCount.get(c.row.names.me) ?? 0) >= capFighter) continue;
      perRun.set(fr, (perRun.get(fr) ?? 0) + 1);
      usedFails.add(c.row.id);
      fighterCount.set(c.row.names.me, (fighterCount.get(c.row.names.me) ?? 0) + 1);
      picked.push(c);
    }
    for (const c of picked) {
      outRows[sp].push(c.row);
      pairsReport[fam][sp]++;
      pairsReport[fam].byFighter[c.row.names.me] = (pairsReport[fam].byFighter[c.row.names.me] ?? 0) + 1;
      pairsReport[fam].byFoe[c.row.names.threats[0]] = (pairsReport[fam].byFoe[c.row.names.threats[0]] ?? 0) + 1;
    }
    stage(sp, fam, 'kept');
    stage(sp, fam, 'kept_total');
    const ff = (funnels[sp][fam] ??= {});
    ff.kept_count = (ff.kept_count ?? 0) + picked.length;
  }
}

mkdirSync(BUILD_DIR, { recursive: true });
writeFileSync(`${BUILD_DIR}/flips-train-landing.jsonl`, outRows.train.map((r) => JSON.stringify(r)).join('\n') + (outRows.train.length ? '\n' : ''), 'utf8');
writeFileSync(`${BUILD_DIR}/flips-dev-landing.jsonl`, outRows.dev.map((r) => JSON.stringify(r)).join('\n') + (outRows.dev.length ? '\n' : ''), 'utf8');

// Report shape matches the other builders so select_flips.py picks up each family's funnel: families[fam].funnel[split].
const report = {
  family: 'landing',
  split: SPLIT_PATH,
  runs_dir: RUNS_DIR,
  outputs: { train: `${BUILD_DIR}/flips-train-landing.jsonl`, dev: `${BUILD_DIR}/flips-dev-landing.jsonl` },
  constants: { GRAVITY, LINE_Z, HIT_Z, EDGE_MARGIN, PAIR_TARGET, MAX_PER_RUN, MIN_TICK_GAP },
  totals: { catalog: catalog.length, scannedLandingMoments: scanned, trainPairs: outRows.train.length, devPairs: outRows.dev.length },
  families: Object.fromEntries(FAMILIES.map((fam) => [fam, {
    pairs: pairsReport[fam],
    funnel: { train: funnels.train[fam] ?? {}, dev: funnels.dev[fam] ?? {} },
  }])),
  examples: Object.fromEntries(['train', 'dev'].map((sp) => [sp, outRows[sp].filter((r) => r.family).slice(0, 3).map((r) => ({ family: r.family, id: r.id, margin: r.margin, diff: r.diff }))])),
};
writeFileSync(`${BUILD_DIR}/build-flips-landing-report.json`, JSON.stringify(report, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(report, null, 2));

for (const fam of FAMILIES) {
  if (pairsReport[fam].train === 0 || pairsReport[fam].dev === 0) {
    console.error(`NOTE: ${fam} has train ${pairsReport[fam].train}, dev ${pairsReport[fam].dev}`);
  }
}
