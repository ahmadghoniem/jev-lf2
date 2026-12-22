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
//   hold_special_mp      Every special the hold menu offers, at its price from a hold: B at least 25 MP short, A the
//                        same board with at least 25 MP to spare. Ruled out on B: the special. One of the two MP values
//                        is the saved one. `bad_only` (the special is never rewarded, only ruled out when short) unless
//                        it is the last board, 4 or more punches in, where every special beats the throw (12-23, note 5
//                        "Reward it only after 4 punches").
//   hold_special_early   B: 0-2 punches in with the MP for the special and time for another punch and a key after it,
//                        so the special now gives a punch away. A: 4 punches in, the last board. Ruled out on B: the
//                        special.
//
// The throw and punch pairs compare only the punch and the throws (`shared_options`), the special pairs those and the
// one special. Timer proof: gripTimes below, engine rules H1-H3 (training/clashes/engine-proofs.md).
// Every game that logged the grip timer was played by the student (12-04 on), so the boards come from its games, as 907
// of data-t9's 2,502 pairs already do; the right and wrong answers come from the timer rules, never from its picks.
// Run: node training/build-flips-hold.mjs --out <dir> [--split training/split-final.json]
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { offer, studentPolicy } from '../src/executor/policies.mjs';
import { semanticState, resetFrameMemory } from '../src/state/arena.mjs';
import { NECK_HOLD, holdGripProgress } from '../src/state/options.mjs';
import { studentCopy, TAUGHT } from '../src/state/student.mjs';
import { profileFor, framesFor } from '../src/lf2data/tables.mjs';
import { drawnStop } from './stop-draw.mjs';
import { dropGone } from './history.mjs';
import { createUseLedger, momentKey, boardRefs } from './flip-partners.mjs';
import { keptOut } from './kept-out.mjs';
import { MP_MARGIN, marginReceipt } from './pair-margins.mjs';

const arg = (k, d = null) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const OUT = arg('out');
if (!OUT) throw new Error('--out <dir> is required');
const split = JSON.parse(readFileSync(arg('split', 'training/split-final.json'), 'utf8'));
const VAL = new Set(split.val ?? []), SEALED = keptOut(split);
const THROWS = ['throw_forward', 'throw_backward'];
const HOLD_MENU = ['punch_held', ...THROWS];
const LOW_HP = 100;                                     // under this the enemy may die in the hold: no lesson there
const FULL_COUNT = 4;                                   // punches a hold has room for before the throw or the special
const PER_CELL = Number(arg('per-cell', 3));            // special pairs per split, family, fighter, special, punch count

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
function add(family, bad, good, A, B, ruled, shared, why, evidence, extra = {}) {
  const missing = shared.filter((k) => !(k in A.options) || !(k in B.options));
  if (missing.length) { count(`${family}: ${missing[0]} not on both menus`); return false; }
  if (good !== bad && (A.state.danger?.length || B.state.danger?.length)) { count(`${family}: danger`); return false; }
  const diff = diffs(A.state, B.state), odd = diff.filter((p) => !MAY_DIFFER.test(p));
  if (odd.length) { count(`${family}: also differs in ${odd[0]}`); return false; }
  rows.push({ family, id: `${bad.run}/${bad.tick}`, run: bad.run, split: bad.split, names: { me: bad.me, threats: [bad.foe] },
    ruled_out: ruled, bad_side: 'B', shared_options: shared, verification: 'saved_grip_timer_and_frame_chain',
    punches: { A: good.punches, B: bad.punches }, boards: boardRefs(good, bad), evidence,
    diff: [...diff.map((p) => `state.${p.replace('threats.0', 'threats[0]')}`),
      ...shared.filter((k) => A.options[k] !== B.options[k]).map((k) => `options.${k}`)].sort(), why, ...extra, A, B });
  return true;
}
const cells = new Map();
const room = (key) => (cells.get(key) ?? 0) < PER_CELL;
const fill = (key) => cells.set(key, (cells.get(key) ?? 0) + 1);
const isSpecial = (name) => name === 'turn_into_held' || name.startsWith('then_');
const priceOf = (text) => Number(/MP cost (\d+)/.exec(text ?? '')?.[1]) || null;
const withMp = (b, mp) => ({ ...b.arena, me: { ...b.arena.me, mp } });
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
  const inTime = hold.filter((b) => b.times.now[0] >= 0);
  if (!inTime.length) continue;
  // A rich copy of the first board names the specials and their prices.
  const menu = render(withMp(inTime[0], 500)).options;
  const lastFull = lastThrow.filter((b) => b.punches >= FULL_COUNT && b.arena.threats[0].hp >= LOW_HP);
  for (const special of Object.keys(menu).filter(isSpecial)) {
    const cost = priceOf(menu[special]);
    if (!cost) { count(`no price in ${special}`); continue; }
    const shared = [...HOLD_MENU, special], seen = new Set();
    for (const b of inTime) {
      const cell = `mp|${b.split}|${b.me}|${special}|${b.punches}`;
      if (seen.has(b.punches) || !room(cell)) continue;
      const mp = Math.round(b.arena.me.mp), away = MP_MARGIN + (b.tick % Math.min(100, cost - MP_MARGIN - 5));
      if (Math.abs(mp - cost) < MP_MARGIN) { count('hold_special_mp: saved MP within 25 of the price'); continue; }
      const short = mp < cost ? mp : cost - away, enough = mp > cost ? mp : cost + away;
      const reward = lastFull.includes(b);
      if (add('hold_special_mp', b, b, render(withMp(b, enough)), render(withMp(b, short)), [special], shared,
        `The special costs ${cost} MP from a hold. With ${short} the game does not take it; with ${enough} it does.`
          + (reward ? ` ${b.punches} punches in, no other punch fits, so with the MP it is the best way to end the hold.` : ' There is still time to punch first or the enemy is nearly out, so having the MP is not rewarded here.'),
        { mp: { saved: mp, A: enough, B: short, cost } },
        { special, margin: marginReceipt('mp', cost, enough, short), ...(reward ? {} : { bad_only: true }) })) { seen.add(b.punches); fill(cell); }
    }
    const canPay = (b) => b.arena.me.mp >= cost + MP_MARGIN;
    for (const bad of spare.filter((b) => b.punches <= 2 && canPay(b))) {
      const cell = `early|${bad.split}|${bad.me}|${special}|${bad.punches}`;
      if (!room(cell) || seen.has(`early${bad.punches}`)) continue;
      for (const good of lastFull.filter(canPay)) {
        good.ask ??= render(good.arena); bad.ask ??= render(bad.arena);
        if (!add('hold_special_early', bad, good, good.ask, bad.ask, [special], shared,
          `${bad.punches} punches in, one more punch still leaves ${bad.times.afterPunch[0]} on the timer for the special, so using it now gives that punch away. At ${good.punches} punches the next one would end the hold (${good.times.afterPunch[1]}), so there the special is right.`,
          { A: good.times, B: bad.times, mp: { cost, A: Math.round(good.arena.me.mp), B: Math.round(bad.arena.me.mp) } }, { special })) continue;
        seen.add(`early${bad.punches}`); fill(cell); break;
      }
    }
  }
}
mkdirSync(OUT, { recursive: true });
for (const s of ['train', 'dev']) writeFileSync(`${OUT}/flips-${s}-hold.jsonl`, rows.filter((r) => r.split === s).map((r) => `${JSON.stringify(r)}\n`).join(''));
const table = {};
for (const r of rows) { const k = `${r.family} ${r.split}`; (table[k] ??= { pairs: 0 }).pairs++; const c = `B at ${r.punches.B}`; table[k][c] = (table[k][c] ?? 0) + 1; }
console.log(JSON.stringify(funnel, null, 1)); console.table(table);
const who = {};
for (const r of rows) {
  const w = (who[`${r.names.me} ${r.special ?? ''}`] ??= {}), k = r.family === 'hold_special_mp' ? `mp ${r.bad_only ? 'short only' : 'both halves'}` : r.family;
  w[k] = (w[k] ?? 0) + 1;
}
console.table(who);
