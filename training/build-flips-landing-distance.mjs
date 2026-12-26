// build-flips-landing-distance.mjs: two landing lessons decided by distance, asked at the moment the live question comes (4-6 ticks before
// touchdown; the 106 pairs of data-t9 all show 1 tick before, F52). DRAFT: not called by build-data.sh and not in select_flips.py KEEP
// until the owner has seen the pairs (the owner, 12-26, 7a6b4e0e:960 note 22: "agreed" to drafting and being shown).
//
//   landing_dash_short  "dash toward the enemy" is marked down where the dash comes down in front of him: the enemy is farther than the
//                       dash carries, so he meets us on a landing that can't go into another dash (px.js: frame 219 opens none).
//                       The other moment has him close enough for the dash to end past him.
//   landing_stand_close "wait" is marked down where the enemy's strike is already on its way and reaches the spot we land on, before
//                       anything else could start. The other moment has the same enemy out of his own reach.
// Both only lower (`bad_only`): neither side says which landing move to pick instead, so dash away, roll and the rest stay the model's
// choice ("i don't want the model to be spoon fed the jump away", 12-26 dictation).
// Same fighter against the same enemy on both boards, on one line, no shot in play, real moments only.
// Run: node --max-old-space-size=6144 training/build-flips-landing-distance.mjs --out <dir> [--split training/split-final.json]
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { studentAsk } from './engine-targets.mjs';
import { savedArena } from './history.mjs';
import { boardRefs } from './flip-partners.mjs';
import { keptOut } from './kept-out.mjs';
import { doing, resetFrameMemory } from '../src/state/arena.mjs';
import { inTheAir, landsIn } from '../src/state/options.mjs';
import { TAUGHT, withoutSaid } from '../src/state/student.mjs';
import { framesFor, headerFor } from '../src/lf2data/tables.mjs';
import { nextHit, BODY_HALF } from '../src/lf2data/frames.mjs';

const arg = (k, d = null) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const OUT = arg('out'); if (!OUT) throw new Error('--out <dir>'); mkdirSync(OUT, { recursive: true });
const split = JSON.parse(readFileSync(arg('split', 'training/split-final.json'), 'utf8')), VAL = new Set(split.val ?? []), OUT_OF_DATA = keptOut(split);
const LINE_Z = 10, SHORT = 40, PAST = 60, LIVE = [4, 6], TARGET = { train: 30, dev: 8 }, PER_RUN = 1;
// Between touchdown and the first thing a waiting fighter can start: the crouch (frame 215) plays out first.
const crouch = (frames) => (frames[215]?.wait ?? 2) + 1;
const ON_FEET = new Set(['neutral', 'walking', 'running']), STRIKE = new Set(['winding_up_attack', 'attacking']);
const n = {}, count = (k) => { n[k] = (n[k] ?? 0) + 1; }, pools = { train: {}, dev: {} };
const add = (sp, fam, key, side, m) => { ((pools[sp][fam] ??= {})[key] ??= { fails: [], works: [] })[side].push(m); };

for (const run of readdirSync('runs').filter((d) => d >= '2026-10-22' && !OUT_OF_DATA.has(d)).reverse()) {
  if (!existsSync(`runs/${run}/manifest.json`) || !existsSync(`runs/${run}/judgements.jsonl`)) continue;
  let m; try { m = JSON.parse(readFileSync(`runs/${run}/manifest.json`, 'utf8')); } catch { continue; }
  if (!m.endedAt || m.policy === 'force' || m.difficulty !== 'crazy' || !TAUGHT.has(m.character) || !TAUGHT.has(m.vs)) continue;
  const sp = VAL.has(run) ? 'dev' : 'train';
  for (const l of readFileSync(`runs/${run}/judgements.jsonl`, 'utf8').split('\n')) {
    if (!l) continue; let j; try { j = JSON.parse(l); } catch { continue; }
    if (!j.arena?.me || j.arena.threats?.length !== 1) continue;
    const a = savedArena(run, j.arena, j.tick), me = a?.me, foe = a?.threats?.[0];
    if (!me || !foe || me.name !== m.character || foe.name !== m.vs || !(me.hp > 0) || !(foe.hp > 0)) continue;
    resetFrameMemory();
    const frames = framesFor(me.id), T = landsIn(me);
    if (!inTheAir(frames, me) || T < LIVE[0] || T > LIVE[1]) continue;
    count('landings asked 4-6 ticks before');
    if (Math.abs(foe.z - me.z) > LINE_Z || (foe.y ?? 0) < 0) { count('off the line or enemy in the air'); continue; }
    if ([...(a.energy ?? []), ...(a.items ?? [])].some((o) => o.hostile && (o.inFlight ?? true))) { count('a shot in play'); continue; }
    const h = headerFor(me.name), carry = Math.round((h.dash_distance * 2 * Math.abs(h.dash_height)) / 1.7 / 10) * 10;
    const at = me.x + (me.vx ?? 0) * T, gap = Math.abs(foe.x - me.x), cls = me.frame === 212 ? 'jump' : 'flip', what = doing(foe);
    const mo = { run, tick: j.tick, j: { arena: a, tick: j.tick }, me: me.name, foe: foe.name, gap: Math.round(gap), carry, T, what };
    const key = `${me.name}|${foe.name}|${cls}`;
    if (ON_FEET.has(what)) {
      if (gap - carry >= SHORT && gap <= 450) add(sp, 'landing_dash_short', key, 'fails', mo);
      else if (carry - gap >= PAST) add(sp, 'landing_dash_short', key, 'works', mo);
    }
    if (STRIKE.has(what)) {
      const hit = nextHit(framesFor(foe.id), foe.frame, foe.waiting ?? 0, 30); const reach = hit ? Math.max(hit.reach ?? 0, hit.sweep ?? 0) : 0;
      const front = Math.sign(me.x - foe.x) === (foe.facing === 'right' ? 1 : -1); const there = Math.abs(foe.x - at);
      if (hit && front && hit.ticks > T && hit.ticks <= T + crouch(frames) && Math.max(there, gap) <= reach + BODY_HALF - 5) add(sp, 'landing_stand_close', key, 'fails', { ...mo, hit: hit.ticks, reach: Math.round(reach) });
      else if (hit && Math.min(there, gap) > reach + BODY_HALF + 60) add(sp, 'landing_stand_close', key, 'works', { ...mo, hit: hit.ticks, reach: Math.round(reach) });
    }
  }
}
const MOVE = { landing_dash_short: 'land_dash_toward', landing_stand_close: 'wait' }, rows = { train: [], dev: [] };
const board = (q) => ({ state: q.state, instructions: q.instructions, options: q.options });
for (const sp of ['train', 'dev']) for (const fam of Object.keys(MOVE)) {
  const groups = Object.entries(pools[sp][fam] ?? {}), used = new Set(), perRun = {}, perMe = {}; let kept = 0;
  for (const [, g] of groups) { n[`${sp} ${fam} moments: marked down`] = (n[`${sp} ${fam} moments: marked down`] ?? 0) + g.fails.length; n[`${sp} ${fam} moments: fine`] = (n[`${sp} ${fam} moments: fine`] ?? 0) + g.works.length; }
  for (let round = 0; round < 12 && kept < TARGET[sp]; round++) for (const [, g] of groups) {
    if (kept >= TARGET[sp]) break;
    const F = g.fails.find((x) => !used.has(`${x.run}/${x.tick}`) && (perRun[x.run] ?? 0) < PER_RUN && (perMe[x.me] ?? 0) < Math.ceil(TARGET[sp] / 5)); if (!F) continue;
    const W = g.works.find((x) => !used.has(`${x.run}/${x.tick}`) && x.run !== F.run && (perRun[x.run] ?? 0) < PER_RUN); used.add(`${F.run}/${F.tick}`); if (!W) continue;
    const A = studentAsk({ run: F.run, fighter: F.me }, F.j), B = studentAsk({ run: W.run, fighter: W.me }, W.j), k = MOVE[fam];
    if (!A?.options?.[k] || !B?.options?.[k] || withoutSaid(A.options[k]) !== withoutSaid(B.options[k])) { count(`${fam}: move missing or worded differently`); continue; }
    const ka = Object.keys(A.options).sort().join(), kb = Object.keys(B.options).sort().join(); if (ka !== kb) { count(`${fam}: menus differ`); continue; }
    used.add(`${W.run}/${W.tick}`); perRun[F.run] = 1; perRun[W.run] = 1; perMe[F.me] = (perMe[F.me] ?? 0) + 1; kept++;
    const strip = ({ j, ...x }) => x;
    rows[sp].push({ family: fam, id: `${fam}:${F.run}/${F.tick}`, run: F.run, names: { me: F.me, threats: [F.foe] }, tested_move: k, ruled_out: [k], bad_side: 'A', bad_only: true,
      verification: fam === 'landing_dash_short' ? 'dash carry against the distance' : 'frame_chain enemy_hit', boards: boardRefs(F, W), evidence: { fails: strip(F), works: strip(W) },
      why: fam === 'landing_dash_short' ? `A: ${F.foe} is ${F.gap} away and the dash carries ${F.carry}, so it comes down in front of him. B: he is ${W.gap} away, so the dash ends ${W.carry - W.gap} past him.`
        : `A: ${F.foe}'s strike lands in ${F.hit} ticks and reaches ${F.reach}; we touch down in ${F.T} and are ${F.gap} away. B: he strikes ${W.gap} away, out of his reach of ${W.reach}.`,
      A: board(A), B: board(B) });
  }
  n[`${sp} ${fam} KEPT`] = kept;
}
for (const sp of ['train', 'dev']) writeFileSync(`${OUT}/flips-${sp}-landing-distance.jsonl`, rows[sp].map((r) => `${JSON.stringify(r)}\n`).join(''));
console.log(n);
