// build-flips-hold.mjs: what a neck hold does not allow (the owner, 12-23). How many punches come before a throw or a
// special, from none to four, is the model's choice ("i want to leave room for the model punching 2 or 3 not a fixed 4
// then follow with whatever"), so no pair calls an early throw or an early special wrong.
//
// The pairs about punching too late are gone (12-25, "agreed"): hold_fifth_punch in build-flips.mjs already teaches it.
//
//   hold_special_mp      Every special the hold menu offers, at its price from a hold: B at least 25 MP short, A the
//                        same board with at least 25 MP to spare. Ruled out on B: the special. One of the two MP values
//                        is the saved one. Both halves count, so each "not without the MP" comes with one "with the MP
//                        it is allowed": the trainer only asks that the special sits higher on A than on B, never first.
//
// At most 3 pairs per special for training and 2 for checking (12-26), spread over the holds first: the 12-23 draft had up to 14,
// many of them the same hold after 0, 1, 2, 3 and 4 punches (12-25: "aren't they too many?"). The edited MP value stays
// within 40 of the price, so the pair shows where the limit is.
//
// The pairs compare only the punch, the throws and the one special (`shared_options`). Timer proof: gripTimes below,
// engine rules H1-H3 (training/clashes/engine-proofs.md).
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
import { boardRefs } from './flip-partners.mjs';
import { keptOut } from './kept-out.mjs';
import { MP_MARGIN, marginReceipt } from './pair-margins.mjs';

const arg = (k, d = null) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const OUT = arg('out');
if (!OUT) throw new Error('--out <dir> is required');
const split = JSON.parse(readFileSync(arg('split', 'training/split-final.json'), 'utf8'));
const VAL = new Set(split.val ?? []), SEALED = keptOut(split);
const THROWS = ['throw_forward', 'throw_backward'];
const HOLD_MENU = ['punch_held', ...THROWS];
const PER_SPECIAL = { train: 3, dev: 2 };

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
// Only these may differ: the pair then shows the punch count and the timer as the reason.
const MAY_DIFFER = /^(me\.(punches_this_hold|hold_timer_at_grip|hp|mp|guard_meter|fall_meter|keys_in_ticks|room_behind)|threats\.0\.(hp|mp|distance|line_gap|lands_in_ticks|guard_meter|fall_meter)|own_objects\.\d+\.(ticks_left|distance))$/;
const diffs = (x, y, at = '') => (JSON.stringify(x) === JSON.stringify(y) ? []
  : x && y && typeof x === 'object' && typeof y === 'object'
    ? [...new Set([...Object.keys(x), ...Object.keys(y)])].flatMap((k) => diffs(x[k], y[k], at ? `${at}.${k}` : k)) : [at]);
function add(family, bad, good, A, B, ruled, shared, why, evidence, extra = {}) {
  const missing = shared.filter((k) => !(k in A.options) || !(k in B.options));
  if (missing.length) { count(`${family}: ${missing[0]} not on both menus`); return false; }
  if (A.state.danger?.length || B.state.danger?.length) { count(`${family}: danger`); return false; }
  const diff = diffs(A.state, B.state), odd = diff.filter((p) => !MAY_DIFFER.test(p));
  if (odd.length) { count(`${family}: also differs in ${odd[0]}`); return false; }
  rows.push({ family, id: `${bad.run}/${bad.tick}`, run: bad.run, split: bad.split, names: { me: bad.me, threats: [bad.foe] },
    ruled_out: ruled, bad_side: 'B', shared_options: shared, verification: 'saved_grip_timer_and_frame_chain',
    punches: { A: good.punches, B: bad.punches }, boards: boardRefs(good, bad), evidence,
    diff: [...diff.map((p) => `state.${p.replace('threats.0', 'threats[0]')}`),
      ...shared.filter((k) => A.options[k] !== B.options[k]).map((k) => `options.${k}`)].sort(), why, ...extra, A, B });
  return true;
}
const usedMoments = new Set();                          // one pair per saved moment, whichever special it is about (12-26)
const candidates = new Map();                           // split|fighter|special -> hold -> moments
const isSpecial = (name) => name === 'turn_into_held' || name.startsWith('then_');
const priceOf = (text) => Number(/MP cost (\d+)/.exec(text ?? '')?.[1]) || null;
const withMp = (b, mp) => ({ ...b.arena, me: { ...b.arena.me, mp } });
for (const hold of holds) {
  const inTime = hold.filter((b) => b.times.now[0] >= 0);
  if (!inTime.length) continue;
  // A rich copy of the first board names the specials and their prices.
  const menu = render(withMp(inTime[0], 500)).options;
  for (const special of Object.keys(menu).filter(isSpecial)) {
    const cost = priceOf(menu[special]);
    if (!cost) { count(`no price in ${special}`); continue; }
    const cell = `${hold[0].split}|${hold[0].me}|${special}|${cost}`;
    if (!candidates.has(cell)) candidates.set(cell, []);
    candidates.get(cell).push(inTime);
  }
}
for (const [cell, holdsOf] of candidates) {
  const [splitName, , special, price] = cell.split('|'), cost = Number(price), shared = [...HOLD_MENU, special], perCount = {};
  let kept = 0, left = holdsOf.map((moments) => [...moments]);
  // One pair per hold and round, at the punch count shown least so far.
  while (kept < PER_SPECIAL[splitName] && left.some((moments) => moments.length)) {
    for (const moments of left) {
      while (moments.length && kept < PER_SPECIAL[splitName]) {
        moments.sort((x, y) => (perCount[x.punches] ?? 0) - (perCount[y.punches] ?? 0) || x.tick - y.tick);
        const b = moments.shift(), mp = Math.round(b.arena.me.mp), away = MP_MARGIN + (b.tick % 16);
        if (usedMoments.has(`${b.run}/${b.tick}`)) { count('hold_special_mp: moment already used'); continue; }
        if (Math.abs(mp - cost) < MP_MARGIN) { count('hold_special_mp: saved MP within 25 of the price'); continue; }
        const short = mp < cost ? mp : cost - away, enough = mp > cost ? mp : cost + away;
        if (!add('hold_special_mp', b, b, render(withMp(b, enough)), render(withMp(b, short)), [special], shared,
          `The special costs ${cost} MP from a hold. With ${short} the game does not take it; with ${enough} it does, so there it is allowed.`,
          { mp: { saved: mp, A: enough, B: short, cost } },
          { special, margin: marginReceipt('mp', cost, enough, short) })) continue;
        usedMoments.add(`${b.run}/${b.tick}`);
        kept++; perCount[b.punches] = (perCount[b.punches] ?? 0) + 1;
        for (let i = moments.length - 1; i >= 0; i--) if (moments[i].punches === b.punches) moments.splice(i, 1);
        break;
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
  const w = (who[`${r.names.me} ${r.special ?? ''}`] ??= {}), k = `${r.family} ${r.split}`;
  w[k] = (w[k] ?? 0) + 1;
}
console.table(who);
