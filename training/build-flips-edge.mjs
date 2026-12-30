// Real CRAZY boards for run_out_at_edge. LOWERS run_out with 0-59 behind him; raises nothing (`bad_only`).
// Proof: a second of running at the header's running speed, stopped by the stage end (px.js J6av). With under 60 behind
// him he is at the wall within 7 ticks (about 0.2 s) and has gained only that room; saved games: 15-20 a second under
// 60, 70 and more above it (findings.md F65). The failing rooms are spread over 0-59, a few at 0 (agreed 12-27,
// 28414f6f:764 note 9): with all of them at 0 he went on running at 1-59. Where a game has one, the other board's room
// ends in the same two digits (he reads numbers digit by digit, F66), and it is the one closest in MP, HP and distance
// to the enemy: at the wall he is usually short of MP, and the pair must not teach "low MP: don't run". The other board has
// 70-99, 100-199 and 200 or more behind him in turn (12-30): with 200 or more on all of them, three digits against two told the boards apart.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { studentAsk } from './engine-targets.mjs';
import { dropGone } from './history.mjs';
import { runEdgeProof, RUN_EDGE_SOURCE } from './run-edge.mjs';
import { withoutSaid } from '../src/state/student.mjs';
import { boardRefs } from './flip-partners.mjs';

// Ask diff like the other builders (build-flips.mjs, build-flips-knowledge.mjs):
// state paths plus instruction/option text, so select_flips and check-data see
// the same lesson signal the pair teaches.
function diffObjectPaths(a, b, prefix = '') {
  const out = [];
  if (JSON.stringify(a) === JSON.stringify(b)) return out;
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) out.push(...diffObjectPaths(a[k], b[k], prefix ? `${prefix}.${k}` : k));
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
    if (!(k in A.options) || !(k in B.options) || withoutSaid(A.options[k]) !== withoutSaid(B.options[k])) paths.push(`options.${k}`);
  }
  return paths.sort();
}
import { TAUGHT } from '../src/state/student.mjs';
import { keptOut, runOrder } from './kept-out.mjs';

const training = fileURLToPath(new URL('./', import.meta.url));
const runs = fileURLToPath(new URL('../runs/', import.meta.url));
const splitAt = process.argv.indexOf('--split');
const split = JSON.parse(readFileSync(splitAt > 0 ? process.argv[splitAt + 1] : join(training, 'split-final.json'), 'utf8'));
const out = resolve(process.env.BUILD_DIR ?? join(training, 'data-t5'));
const family = 'run_out_at_edge';
const maxPerRun = { edge: 3, mid: 40 }; // many boards with room, to find a close partner
const RUN_TICKS = 30;
const BANDS = [[0, 0], [1, 19], [20, 39], [40, 59]]; // filled in turn, so none of them carries the lesson alone
const NEAR_ROOM = 59, FAR_ROOM = 70;
const ROOMS = [[70, 99], [200, Infinity], [100, 199]];
const target = { train: 40, dev: 10 };
const bandOf = (room) => BANDS.findIndex(([lo, hi]) => room >= lo && room <= hi);
const gained = (proof) => Math.min(proof.room, Math.floor(proof.step * RUN_TICKS));
const movement = new Set(['run_in', 'close_in', 'jump_back', 'line_up']);
const validation = new Set(split.val);
// The retired counterfactual test's 129 games are released to train (owner 12-19,
// L25); only sealed games stay forbidden here.
const forbidden = keptOut(split);
const pools = { train: { edge: [], mid: [] }, dev: { edge: [], mid: [] } };
const counts = { train: {}, dev: {} };
const count = (splitName, key) => { counts[splitName][key] = (counts[splitName][key] ?? 0) + 1; };
const parse = (line) => {
  try { return JSON.parse(line); } catch { return null; }
};

for (const run of runOrder(readdirSync(runs).filter((dir) => /^2026-/.test(dir)))) {
  if (forbidden.has(run)) continue;
  const splitName = validation.has(run) ? 'dev' : 'train';
  const manifest = join(runs, run, 'manifest.json');
  const judgements = join(runs, run, 'judgements.jsonl');
  if (!existsSync(manifest) || !existsSync(judgements)) continue;
  const meta = parse(readFileSync(manifest, 'utf8'));
  if (!meta?.endedAt || meta.policy === 'force' || meta.difficulty !== 'crazy'
      || !TAUGHT.has(meta.character) || !TAUGHT.has(meta.vs) || meta.character === meta.vs) continue;
  count(splitName, 'scannedGames');
  const kept = { edge: [], mid: [] };
  for (const line of readFileSync(judgements, 'utf8').split('\n')) {
    if (!line) continue;
    const row = parse(line);
    if (!Number.isInteger(row?.tick) || !row.arena?.me) continue;
    count(splitName, 'savedBoards');
    const arena = dropGone(run, row.arena, row.tick);
    const me = arena.me;
    const foe = arena.threats?.[0];
    // An enemy off the camera is left out: only build-flips-offscreen.mjs may show that line on one board (F46, 12-26).
    if (me.name !== meta.character || foe?.name !== meta.vs || foe.x === me.x || foe.onScreen === false) continue;
    const proof = runEdgeProof(arena, NEAR_ROOM, FAR_ROOM);
    if (!proof) continue;
    proof.runTicks = RUN_TICKS;
    proof.runGain = gained(proof);
    const side = proof.atEdge ? 'edge' : 'mid';
    count(splitName, side + 'DisplacementProven');
    if (kept[side].length >= maxPerRun[side] || kept[side].some((tick) => Math.abs(row.tick - tick) < 30)) continue;
    const ask = studentAsk({ run, fighter: me.name }, row);
    if (!ask?.options || !Object.hasOwn(ask.options, 'run_out') || ask.state.me.room_behind !== proof.room) continue;
    const { state, instructions, options } = ask;
    pools[splitName][side].push({
      fighter: me.name, enemy: foe.name,
      board: { state, instructions, options },
      receipt: { run, tick: row.tick, difficulty: meta.difficulty, hp: me.hp, mp: me.mp, ...proof },
    });
    kept[side].push(row.tick);
    count(splitName, side + 'MenuEligible');
  }
}

function sharedNames(a, b) {
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  const shared = aKeys.filter((name) => Object.hasOwn(b, name));
  const different = [...aKeys, ...bKeys].filter((name) => !Object.hasOwn(a, name) || !Object.hasOwn(b, name));
  // Keep at least two alternatives and follow the trainer's allowance for
  // movement-only menu differences. Both menus retain their real text.
  return shared.length >= 3 && shared.includes('run_out') && different.every((name) => movement.has(name)) ? shared : null;
}

function makePairs(splitName) {
  const { edge, mid } = pools[splitName];
  const pairs = [], roomy = ROOMS.map(() => 0);
  const roomOf = (room) => ROOMS.findIndex(([lo, hi]) => room >= lo && room <= hi);
  // Donor rotation (owner 12-12): a mid-stage board serves one pair, keyed on its moment
  // (run/tick) so the same real board seen twice is still one partner. A donor is only reserved
  // once a pair is kept; a failed render/audit tries the next matching candidate.
  const used = new Set();
  // One failing board per band in turn; inside a band the fighter with the fewest pairs so far goes first.
  const queues = BANDS.map((_, i) => edge.filter((b) => bandOf(b.receipt.room) === i));
  const byFighter = {};
  // MP (in 25s), HP and distance (in 100s) of a partner against the failing board. `lean` is the sum so far: a partner
  // that differs the way earlier ones did is put back, so none of them points one way over the family.
  const differences = (a, b) => [(a.receipt.mp - b.receipt.mp) / 25, (a.receipt.hp - b.receipt.hp) / 100,
    (a.board.state.threats[0].distance - b.board.state.threats[0].distance) / 100];
  const lean = [0, 0, 0];
  for (let turn = 0; queues.some((q) => q.length) && pairs.length < target[splitName]; turn++) {
    const queue = queues[turn % BANDS.length];
    if (!queue.length) continue;
    const least = queue.reduce((m, x, i) => ((byFighter[x.fighter] ?? 0) < (byFighter[queue[m].fighter] ?? 0) ? i : m), 0);
    const [b] = queue.splice(least, 1);
    // Council round 6: the same fighters on both boards. Pairing across
    // matchups (Dennis vs Deep on A with Dennis vs Rudolf on B) teaches
    // nothing about the edge, so only same-foe donors are tried. Donors
    // come from another run, keeping the split clean.
    const variants = mid.filter((a) => a.fighter === b.fighter && a.enemy === b.enemy
      && a.receipt.run !== b.receipt.run && !used.has(`${a.receipt.run}/${a.receipt.tick}`));
    const apart = (a) => 20 * (roomy[roomOf(a.receipt.room)] - Math.min(...roomy)) + (a.receipt.room < 100 ? 0 : Math.abs((a.receipt.room % 100) - b.receipt.room) / 5)
      + differences(a, b).reduce((sum, d, i) => sum + Math.abs(d) + (Math.sign(d) * lean[i] > 0 ? 2 : 0), 0);
    variants.sort((p, q) => apart(p) - apart(q));
    if (!variants.length) count(splitName, 'noSameFoeDonor');
    for (const a of variants) {
      const shared = sharedNames(a.board.options, b.board.options);
      if (!shared) { count(splitName, 'donorMenuMismatch'); continue; }
      const diff = computeAskDiff(a.board, b.board);
      // The lesson is the clipped step, so the diff must carry the nearer-edge field on every kept pair. The run_out
      // text no longer names the edge (9880766, 12-17: a sentence that changed only on the ruled-out option gave the
      // answer away, F16), so the state's room behind is the only cue, as in play.
      if (!diff.includes('state.me.room_behind')) {
        count(splitName, 'donorDiffMismatch'); continue;
      }
      const pair = {
        family, id: `${family}:${b.receipt.run}:${b.receipt.tick}`, run: b.receipt.run,
        names: { me: b.fighter, threats: [b.enemy] },
        A: a.board, B: b.board,
        shared_options: shared, ruled_out: ['run_out'], bad_side: 'B', verification: 'engine_rule',
        diff,
        // Only board B trains: "don't run at the wall", and nothing pushes running up where there is room (owner
        // 12-22, daaa290f:4370 note 21). train.py skips the good board's half for such a pair.
        bad_only: true,
        // Both complete boards, explicit for the selector worker's cross-family ownership check.
        boards: boardRefs(a.receipt, b.receipt),
        why: `Board B has ${b.receipt.room} behind him: a second of running away gains ${b.receipt.runGain} and ends at the stage edge. On board A the same second gains ${a.receipt.runGain}.`,
        evidence: { A: a.receipt, B: b.receipt, rules: RUN_EDGE_SOURCE },
      };
      pairs.push(pair);
      roomy[roomOf(a.receipt.room)]++;
      differences(a, b).forEach((d, i) => { lean[i] += d; });
      used.add(`${a.receipt.run}/${a.receipt.tick}`);
      byFighter[b.fighter] = (byFighter[b.fighter] ?? 0) + 1;
      count(splitName, 'pairsKept');
      break;
    }
  }
  return pairs;
}

const selected = { train: makePairs('train'), dev: makePairs('dev') };
const report = { family, counts, target, rooms: {}, examples: {} };
mkdirSync(out, { recursive: true });
for (const [splitName, rows] of Object.entries(selected)) {
  report.rooms[splitName] = BANDS.map(([lo, hi], i) => `${lo}-${hi}: ${rows.filter((r) => bandOf(r.evidence.B.room) === i).length}`);
  report.examples[splitName] = rows.slice(0, 2).map(({ id, evidence, shared_options }) => ({ id, evidence, shared_options }));
}
writeFileSync(join(out, 'build-flips-edge-report.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));

for (const [splitName, rows] of Object.entries(selected)) {
  if (!rows.length) throw new Error(`No ${splitName} ${family} pairs. See stage counts in build-flips-edge-report.json.`);
  for (const row of rows) {
    const referencedRuns = JSON.stringify(row).match(/\b\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\b/g) ?? [];
    if (referencedRuns.some((run) => forbidden.has(run) || validation.has(run) !== (splitName === 'dev'))) {
      throw new Error(`Split leak in ${row.id}`);
    }
    const { A, B } = row.evidence;
    if (A.atEdge || A.runGain < FAR_ROOM || !B.atEdge || B.runGain > NEAR_ROOM
        || A.step !== B.step || !row.shared_options.includes('run_out')) throw new Error(`Invalid proof for ${row.id}`);
    // Council round 6: every row carries the ask diff, and both boards show
    // the same fighters (B's foe is no longer a different enemy than A's).
    if (!Array.isArray(row.diff) || !row.diff.length) throw new Error(`Missing diff for ${row.id}`);
    if (!row.diff.includes('state.me.room_behind')) {
      throw new Error(`Lesson signal missing from diff for ${row.id}`);
    }
    if (row.A.state.me.name !== row.B.state.me.name
        || row.A.state.threats?.[0]?.name !== row.B.state.threats?.[0]?.name) {
      throw new Error(`Fighters differ across boards for ${row.id}`);
    }
  }
}
for (const [splitName, rows] of Object.entries(selected)) {
  writeFileSync(join(out, `flips-${splitName}-edge.jsonl`), rows.map((row) => JSON.stringify(row)).join('\n') + '\n');
}
