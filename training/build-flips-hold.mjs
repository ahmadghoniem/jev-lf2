// build-flips-hold.mjs: the hold pairs agreed on 11-07 (65a5618e:21992 "hold pairs: the same hold asked at 0, 1, 2, 3
// and 4 punches, the way the MP pairs taught MP", so it does "the 4 punches into throw and also ... transform") and
// brought back on 12-22 (daaa290f:4370 note 1; the owner sees the pairs before they go into the training data).
// DRAFT: not called by build-data.sh and not in select_flips.py KEEP until the owner has seen them.
//
//   hold_throw_early     B: 0-2 punches in, where the game leaves time for another punch AND a throw after it, so a
//                        throw now gives a punch away. A: the same hold later, the last board a throw still fits.
//                        Ruled out on B: both throws.
//   hold_punch_late      B: the last board a throw fits (the next punch outlasts the grip). A: the same hold earlier.
//                        Ruled out on B: punch_held. (Same lesson as hold_fifth_punch, from 0-3 punches, not only 3.)
//   hold_transform_mp    Rudolf at 0-4 punches: B under the transform's MP cost, A the same board with enough.
//                        Ruled out on B: turn_into_held. One of the two MP values is the saved one.
//
// The three compare only the hold's own moves (`shared_options`): a special out of the hold may beat a throw, so no
// pair says anything about it. Timer proof: gripTimes below, engine rules H1-H3 (training/clashes/engine-proofs.md).
// Every game that logged the grip timer was played by the student (12-04 on), so the boards come from its games, as 907
// of data-t9's 2,502 pairs already do; the right and wrong answers come from the timer rules, never from its picks.
// Run: node training/build-flips-hold.mjs --out <dir> [--split training/split-final.json]
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { offer, studentPolicy } from '../src/executor/policies.mjs';
import { semanticState, resetFrameMemory } from '../src/state/arena.mjs';
import { NECK_HOLD, holdGripProgress } from '../src/state/options.mjs';
import { holdTransform } from '../src/lf2data/frames.mjs';
import { studentCopy, TAUGHT } from '../src/state/student.mjs';
import { profileFor, framesFor } from '../src/lf2data/tables.mjs';
import { drawnStop } from './stop-draw.mjs';
import { dropGone } from './history.mjs';
import { createUseLedger, momentKey, boardRefs } from './flip-partners.mjs';

const arg = (k, d = null) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const OUT = arg('out');
if (!OUT) throw new Error('--out <dir> is required');
const split = JSON.parse(readFileSync(arg('split', 'training/split-final.json'), 'utf8'));
const VAL = new Set(split.val ?? []), SEALED = new Set(split.sealed ?? []);
const THROWS = ['throw_forward', 'throw_backward'];
const HOLD_MENU = ['punch_held', ...THROWS];
const LOW_HP = 100;                                     // under this the enemy may die in the hold: no lesson there

// The timer on the first tick a throw could start now, and after one more punch: [with the hit's extra tick, without].
function gripTimes(a) {
  const me = a.me, frames = framesFor(me.id);
  if (!Number.isFinite(me.holdTimer) || !Number.isFinite(a.answerTicks)) return null;
  const to = holdGripProgress(frames, me.frame, me.waiting);
  const punch = to && holdGripProgress(frames, Math.abs(to.grip.aaction), 1);
  if (!punch) return null;
  const idle = -to.grip.decrease, delay = Math.max(1, Math.ceil(a.answerTicks)), left = me.holdTimer - to.cost;
  const early = left - idle * (1 + Math.max(0, delay - 1 - to.ticks - to.hitstopTicks));
  const late = left - to.hitstopCost - idle * (1 + Math.max(0, delay - 1 - to.ticks));
  return { now: [late, early], afterPunch: [late - punch.cost - punch.hitstopCost - idle, early - punch.cost - idle] };
}

function render(arena) {
  resetFrameMemory();
  const profile = profileFor(arena.me.name.toLowerCase());
  const a = { ...drawnStop(arena), nearest: arena.threats[0].gap ?? Infinity };
  const options = offer(a, profile);
  const q = studentPolicy({ model: 'flips-hold', audience: 'cloud', readyInMs: () => 0 }, profile).questions(options, a);
  const copy = studentCopy({ state: semanticState({ arena: a, profile }), questions: { action: q.action }, arena: a });
  return { state: copy.state, instructions: copy.questions.action.instructions, options: copy.questions.action.criteria };
}

const funnel = {};
const count = (k) => { funnel[k] = (funnel[k] ?? 0) + 1; };
const holds = [];
for (const run of readdirSync('runs').filter((d) => /^2026-/.test(d) && !SEALED.has(d)).sort()) {
  const dir = `runs/${run}`;
  if (!existsSync(`${dir}/judgements.jsonl`) || !existsSync(`${dir}/manifest.json`)) continue;
  const text = readFileSync(`${dir}/judgements.jsonl`, 'utf8');
  if (!text.includes('"holdTimer"')) continue;
  let last = null;
  for (const line of text.split('\n')) {
    if (!line.includes('"holdTimer"')) continue;
    let r; try { r = JSON.parse(line); } catch { continue; }
    const a = dropGone(run, r.arena, r.tick), me = a?.me, foe = a?.threats?.[0];
    if (!me || !NECK_HOLD.has(me.frame) || a.threats.length !== 1 || !(foe.hp > 0) || !(me.hp > 0)) continue;
    if (!TAUGHT.has(me.name) || !TAUGHT.has(foe.name) || a.held || me.turnedFrom != null) { count('not_ours'); continue; }
    const times = gripTimes(a);
    if (!times || me.holdPunches == null) { count('no_timer_or_count'); continue; }
    const b = { run, tick: r.tick, arena: a, times, punches: me.holdPunches, split: VAL.has(run) ? 'dev' : 'train', me: me.name, foe: foe.name };
    if (last && r.tick - last.at(-1).tick <= 40 && me.holdTimer < last.at(-1).arena.me.holdTimer
      && b.punches >= last.at(-1).punches) last.push(b);
    else holds.push(last = [b]);
  }
}
count(`holds_${holds.length}`);

const rows = [];
const ledger = createUseLedger(1);
const board = (b, arena = b.arena) => (b.ask && arena === b.arena ? b.ask : render(arena));
// Only these may differ: the pair then shows the punch count and the timer as the reason.
const MAY_DIFFER = /^(me\.(punches_this_hold|hold_timer_at_grip|hp|mp|guard_meter|fall_meter|keys_in_ticks|room_behind)|threats\.0\.(hp|mp|distance|line_gap|lands_in_ticks|guard_meter|fall_meter)|own_objects\.\d+\.(ticks_left|distance))$/;
const diffs = (x, y, at = '') => (JSON.stringify(x) === JSON.stringify(y) ? []
  : x && y && typeof x === 'object' && typeof y === 'object'
    ? [...new Set([...Object.keys(x), ...Object.keys(y)])].flatMap((k) => diffs(x[k], y[k], at ? `${at}.${k}` : k)) : [at]);
function add(family, bad, good, A, B, ruled, shared, why, evidence) {
  const missing = shared.filter((k) => !(k in A.options) || !(k in B.options));
  if (missing.length) { count(`${family}: ${missing[0]} not on both menus`); return false; }
  if (good !== bad && (A.state.danger?.length || B.state.danger?.length)) { count(`${family}: danger`); return false; }
  const diff = diffs(A.state, B.state), odd = diff.filter((p) => !MAY_DIFFER.test(p));
  if (odd.length) { count(`${family}: also differs in ${odd[0]}`); return false; }
  rows.push({ family, id: `${bad.run}/${bad.tick}`, run: bad.run, split: bad.split, names: { me: bad.me, threats: [bad.foe] },
    ruled_out: ruled, bad_side: 'B', shared_options: shared, verification: 'saved_grip_timer_and_frame_chain',
    punches: { A: good.punches, B: bad.punches }, boards: boardRefs(good, bad), evidence,
    diff: [...diff.map((p) => `state.${p.replace('threats.0', 'threats[0]')}`),
      ...shared.filter((k) => A.options[k] !== B.options[k]).map((k) => `options.${k}`)].sort(), why, A, B });
  return true;
}
for (const hold of holds) {
  const lastThrow = hold.filter((b) => b.times.now[0] >= 0 && b.times.afterPunch[1] < 0);
  const spare = hold.filter((b) => b.times.afterPunch[0] >= 0 && b.arena.threats[0].hp >= LOW_HP);
  if (lastThrow.length && spare.length) count('holds_with_both_boards');
  for (const [family, bads, goods] of [
    ['hold_throw_early', spare.filter((b) => b.punches <= 2), lastThrow],
    ['hold_punch_late', lastThrow, spare],
  ]) {
    const doneCounts = new Set();
    for (const bad of bads) {
      if (doneCounts.has(bad.punches) || !ledger.canUse(`${family}|${momentKey(bad)}`)) continue;
      // Turn through the early counts, so every count 0-3 is a partner, not only the nearest one.
      const order = [...goods].sort((x, y) => ledger.used(`${family}|good|${momentKey(x)}`) - ledger.used(`${family}|good|${momentKey(y)}`)
        || rows.filter((r) => r.family === family && r.punches.A === x.punches).length - rows.filter((r) => r.family === family && r.punches.A === y.punches).length);
      for (const good of order) {
        if (good.punches === bad.punches) continue;   // the count is the lesson
        good.ask ??= render(good.arena); bad.ask ??= render(bad.arena);
        const early = family === 'hold_throw_early';
        const why = early
          ? `${bad.punches} punches in, one more punch still leaves ${bad.times.afterPunch[0]} on the timer for a throw, so throwing now gives that punch away. At ${good.punches} punches the next one would end the hold (${good.times.afterPunch[1]}), so there the throw is right.`
          : `${bad.punches} punches in, the next one leaves ${bad.times.afterPunch[1]} on the timer, so the enemy gets free before a throw. At ${good.punches} punches there was still time for both (${good.times.afterPunch[0]}).`;
        if (!add(family, bad, good, good.ask, bad.ask, early ? THROWS : ['punch_held'], HOLD_MENU, why, { A: good.times, B: bad.times })) continue;
        ledger.claim(`${family}|${momentKey(bad)}`); ledger.claim(`${family}|good|${momentKey(good)}`); doneCounts.add(bad.punches);
        break;
      }
    }
  }
  const cost = holdTransform(framesFor(hold[0].arena.me.id))?.mp;
  if (!cost) continue;
  const seen = new Set();
  for (const b of hold) {
    if (seen.has(b.punches) || b.times.now[0] < 0) continue;
    const mp = Math.round(b.arena.me.mp), jump = 10 + (b.tick % 120);
    const at = (v) => ({ ...b.arena, me: { ...b.arena.me, mp: v } });
    const short = mp < cost ? mp : Math.max(5, cost - jump), enough = mp >= cost ? mp : cost + jump;
    if (add('hold_transform_mp', b, b, render(at(enough)), render(at(short)), ['turn_into_held'], [...HOLD_MENU, 'turn_into_held'],
      `The transform costs ${cost} MP. With ${short} the game does not take it; with ${enough} it does, at ${b.punches} punches as at any other.`,
      { mp: { saved: mp, A: enough, B: short, cost } })) seen.add(b.punches);
  }
}
mkdirSync(OUT, { recursive: true });
for (const s of ['train', 'dev']) writeFileSync(`${OUT}/flips-${s}-hold.jsonl`, rows.filter((r) => r.split === s).map((r) => `${JSON.stringify(r)}\n`).join(''));
const table = {};
for (const r of rows) { const k = `${r.family} ${r.split}`; (table[k] ??= { pairs: 0 }).pairs++; const c = `B at ${r.punches.B}`; table[k][c] = (table[k][c] ?? 0) + 1; }
console.log(JSON.stringify(funnel, null, 1)); console.table(table);
const who = {}; for (const r of rows) { (who[r.names.me] ??= {})[r.family] = (who[r.names.me][r.family] ?? 0) + 1; } console.table(who);
