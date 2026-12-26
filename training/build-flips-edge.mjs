// Real CRAZY boards for run_out_at_edge. Both sides demonstrate the
// displacement of a straight running step with the same fighter.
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
const maxPerRun = 3;
const target = { train: 60, dev: 20 };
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
    const proof = runEdgeProof(arena);
    if (!proof) continue;
    const side = proof.atEdge ? 'edge' : 'mid';
    count(splitName, side + 'DisplacementProven');
    if (kept[side].length >= maxPerRun || kept[side].some((tick) => Math.abs(row.tick - tick) < 30)) continue;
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
  const pairs = [];
  // Donor rotation (owner 12-12): a mid-stage board serves one pair, keyed on its moment
  // (run/tick) so the same real board seen twice is still one partner. A donor is only reserved
  // once a pair is kept; a failed render/audit tries the next matching candidate.
  const used = new Set();
  for (const b of edge) {
    // Council round 6: the same fighters on both boards. Pairing across
    // matchups (Dennis vs Deep on A with Dennis vs Rudolf on B) teaches
    // nothing about the edge, so only same-foe donors are tried. Donors
    // come from another run, keeping the split clean.
    const variants = mid.filter((a) => a.fighter === b.fighter && a.enemy === b.enemy
      && a.receipt.run !== b.receipt.run && !used.has(`${a.receipt.run}/${a.receipt.tick}`));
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
        why: 'Board A has room for a full running step. On board B the stage clips that same step at the boundary, so the fighter gains no ground.',
        evidence: { A: a.receipt, B: b.receipt, rules: RUN_EDGE_SOURCE },
      };
      pairs.push(pair);
      used.add(`${a.receipt.run}/${a.receipt.tick}`);
      count(splitName, 'pairsKept');
      break;
    }
    if (pairs.length >= target[splitName]) break;
  }
  return pairs;
}

const selected = { train: makePairs('train'), dev: makePairs('dev') };
const report = { family, counts, target, examples: {} };
mkdirSync(out, { recursive: true });
for (const [splitName, rows] of Object.entries(selected)) {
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
    if (A.atEdge || A.pixelsGainedAtLeast < 1 || !B.atEdge || B.pixelsGainedAtLeast !== 0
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
