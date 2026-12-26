// build-flips-count.mjs: five arrows (Henry) and five ninja stars (Rudolf) are good against several enemies (the owner, 12-25,
// daaa290f:13277 "go", note 7 "yes" to teaching only that; pairs plus the quiz, 12-26 "agreed").
// DRAFT: not called by build-data.sh and not in select_flips.py KEEP until the council and the owner have seen the pairs.
//
// A: a real moment with Rudolf's clones alive, where different paths of the five meet at least two enemies on their feet (two on one
//    path count once: the nearer one takes the arrow).
// B: the same moment with only the real Rudolf. The move still works there, so `good_only: true`: training raises it on A and
// leaves B alone (`training/train/train.py`). `ruled_out` names the taught move; on B it is not wrong.
// Games: every saved game with several living enemies (scratch/multi-enemy-1226.json, F56). Only four save the full fight with a question; the
// older ones are rebuilt from their ticks (`rebuild`), which lack the enemy's MP. The owner, 12-26: "we can make up the enemy's magic
// points": each enemy gets one, the same on both boards, from the range seen in the four full games (Rudolf 100-494, a copy 10-150).
// Sealed and excluded games are left out (training/split-final.json); DEV_GAMES are for checking and must be in its `val` before a build.
// The taught move reads the same on both boards, and a moment is used once, for one fighter.
// Rudolf as our fighter is an edit: the one exception to no same-fighter boards ("we can make an exception because rudolf has both the
// disease and the cure", 12-22).
// Run: node training/build-flips-count.mjs --out <dir>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { studentAsk } from './engine-targets.mjs';
import { framesFor, idFor } from '../src/lf2data/tables.mjs';
import { doing, resetFrameMemory } from '../src/state/arena.mjs';
import { boardRefs } from './flip-partners.mjs';

const OUT = process.argv[process.argv.indexOf('--out') + 1]; mkdirSync(OUT, { recursive: true });
const rd = (f) => readFileSync(f, 'utf8').split('\n').flatMap((l) => { if (!l) return []; try { return [JSON.parse(l)]; } catch { return []; } });
const TPL = rd('runs/2026-11-19T03-24-35/judgements.jsonl').find((j) => j.arena?.threats?.length > 1).arena, S = (f) => (f === 'right' ? 1 : -1);
// The five leave at z speeds 0, +-2.5 and +-5 a tick, at 22 (arrows) or 17 (stars) a tick forward; a body within 15 in depth is met.
const FAN = { Henry: { key: 'special_five_arrows', cost: 150, v: 22 }, Rudolf: { key: 'special_five_ninja_stars', cost: 100, v: 17 } };
const VZ = [0, 2.5, -2.5, 5, -5], HIT_Z = 15, GAP = 30, PER_RUN = 3, PER_FIGHTER = { train: 16, dev: 5 };
const SPLIT = JSON.parse(readFileSync('training/split-final.json', 'utf8')), OUT_OF_DATA = new Set([...SPLIT.sealed, ...(SPLIT.excluded ?? [])]), VAL = new Set(SPLIT.val);
const SHARED = new Set(['run_in', 'close_in', 'jump_back', 'line_up']); // the menu differences check-data.py allows
// The same made-up number for the same enemy in the same moment, whatever else changes.
const madeUp = (run, tick, slot, lo, hi) => { let h = 2166136261; for (const c of `${run}/${tick}/${slot}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return lo + ((h >>> 0) % (hi - lo + 1)); };
const up = (t) => ![12, 14].includes(framesFor(t.id)?.[t.frame]?.state) && !['knocked_down', 'falling', 'getting_up'].includes(doing(t));
// The enemies hit: each path takes the nearest one on it, and nobody is counted twice.
function hits(me, threats, v) {
  const got = new Set();
  for (const vz of VZ) {
    const t = threats.filter((x) => (x.x - me.x) * S(me.facing) > 0 && Math.abs((x.z - me.z) - (vz * Math.abs(x.x - me.x)) / v) <= HIT_Z)
      .sort((p, q) => Math.abs(p.x - me.x) - Math.abs(q.x - me.x))[0];
    if (t) got.add(t);
  }
  return [...got];
}
function rebuild(t, meName) { // only the fields the September ticks have
  const base = structuredClone(TPL), id = idFor(meName), m = t.me; const me = { ...base.me, id, name: meName, frame: m.frame, waiting: 0, hp: m.hp, darkHp: m.darkHp, hpMax: 500, mp: m.mp, x: m.x, y: 0, z: m.z, vx: 0, vy: 0, facing: m.facing, holding: null, guard: m.guard ?? 0, fall: 0, turnedFrom: null, lastForm: null, blink: 0, heal: 0 }; me.doing = doing(me);
  const threats = t.threats.filter((x) => x.hp > 0).map((x) => { const f = { ...base.threats[0], slot: x.slot, id: idFor(x.name), name: x.name, frame: x.frame, waiting: x.waiting ?? 0, hp: x.hp, darkHp: x.hp, hpMax: x.hp > 10 ? 500 : 10, x: m.x + x.dx, y: 0, z: m.z + x.dz, facing: x.facing ?? 'left', dx: x.dx, dz: x.dz, dy: 0, gap: Math.abs(x.dx), zGap: Math.abs(x.dz), range: Math.hypot(x.dx, x.dz), side: x.dx >= 0 ? 'right' : 'left', infront: x.dx * S(m.facing) >= 0, aligned: Math.abs(x.dz) <= 13, guard: 0, fall: 0, onScreen: true, vulnerable: false, helpless: false, zClosing: 0, xClosing: 0, xComing: 0, blink: 0, turnedFrom: null }; f.doing = doing(f); return f; }).sort((a, b) => a.range - b.range);
  return { ...base, me, threats, nearest: threats[0]?.gap ?? Infinity, items: [], energy: [], ownEnergy: [], flying: [], walls: [], held: null }; }
const rows = { train: [], dev: [] }, n = {}, kept = {}, count = (k) => { n[k] = (n[k] ?? 0) + 1; };
const GAMES = JSON.parse(readFileSync('scratch/multi-enemy-1226.json', 'utf8')).map(([run]) => run).filter((run) => !OUT_OF_DATA.has(run));
const DEV_GAMES = new Set(GAMES.filter((run, i) => VAL.has(run) || i % 4 === 3)), used = new Set();
GAMES.forEach((run) => {
  const m = JSON.parse(readFileSync(`runs/${run}/manifest.json`, 'utf8')), sp = DEV_GAMES.has(run) ? 'dev' : 'train';
  const full = rd(`runs/${run}/judgements.jsonl`).filter((j) => (j.arena?.threats?.length ?? 0) > 1);
  const moments = full.length ? full.map((j) => ({ tick: j.tick, arena: j.arena, how: 'as asked' }))
    : rd(`runs/${run}/ticks.jsonl`).filter((t) => t.me?.facing && t.me.z != null && (t.threats ?? []).filter((x) => x.hp > 0).length > 1 && !(t.items ?? []).some((o) => o.hostile)).map((t) => ({ tick: t.tick, t, how: 'rebuilt from ticks' }));
  for (const who of ['Henry', 'Rudolf']) {
    if (who === 'Henry' && m.character !== 'Henry') continue;
    const { key, cost, v } = FAN[who]; let last = -99, here = 0;
    for (const x of moments) {
      if (here >= PER_RUN || (kept[`${who} ${sp}`] ?? 0) >= PER_FIGHTER[sp]) break; if (x.tick - last < GAP) continue;
      if (x.t && (!['neutral', 'walking', 'running'].includes(x.t.me.doing) || x.t.threats.some((q) => q.name !== 'Rudolf'))) continue;
      if (used.has(`${run}/${x.tick}`)) continue;
      const a = structuredClone(x.arena ?? rebuild(x.t, m.character)); a.held = null; if (a.threats.some((q) => q.name !== 'Rudolf')) continue;
      if (x.t) for (const q of a.threats) q.mp = q.hpMax > 10 ? madeUp(run, x.tick, q.slot, 100, 494) : madeUp(run, x.tick, q.slot, 10, 150);
      if (who !== m.character) a.me = { ...a.me, id: 5, name: 'Rudolf', frame: 0, waiting: 0, turnedFrom: null, lastForm: null };
      if (!['neutral', 'walking', 'running'].includes(doing(a.me))) continue;
      const reached = hits(a.me, a.threats.filter(up), v), main = a.threats.reduce((p, q) => (q.hp > p.hp ? q : p));
      if (reached.length < 2) { count(`${who}: under two on different paths`); continue; } if (!reached.includes(main) || main.hp <= 10) { count(`${who}: the real Rudolf is not hit`); continue; }
      a.me.mp = Math.max(a.me.mp, cost + 25 + (x.tick % 60)); resetFrameMemory();
      const j = { tick: x.tick, arena: a }, A = studentAsk({ run, fighter: who }, j), B = studentAsk({ run, fighter: who }, { tick: x.tick, arena: { ...structuredClone(a), threats: [structuredClone(main)] } });
      if (!A?.options?.[key] || !B?.options?.[key]) { count(`${who}: not offered`); continue; }
      if (A.options[key] !== B.options[key]) { count(`${who}: the move reads differently`); continue; }
      if ([...Object.keys(A.options), ...Object.keys(B.options)].some((k) => !SHARED.has(k) && !(k in A.options && k in B.options))) { count(`${who}: another move only on one side`); continue; }
      used.add(`${run}/${x.tick}`);
      const b = (q) => ({ state: q.state, instructions: q.instructions, options: q.options }), at = { run, tick: x.tick }; last = x.tick; here++; kept[`${who} ${sp}`] = (kept[`${who} ${sp}`] ?? 0) + 1;
      rows[sp].push({ family: 'fan_enemy_count', id: `fan_enemy_count:${who}:${run}/${x.tick}`, run, names: { me: who, threats: a.threats.map((t) => t.name) }, ruled_out: [key], bad_side: 'B', good_only: true,
        shared_options: Object.keys(A.options).filter((k) => k in B.options), verification: 'fan paths', diff: ['state.threats'], boards: boardRefs(at, at),
        evidence: { reached: reached.length, enemies: a.threats.length, fighter_swapped: who !== m.character, board: x.how, enemy_mp: x.t ? 'made up' : 'logged', difficulty: m.difficulty ?? 'not logged' },
        why: `Different paths of the five meet ${reached.length} enemies here and one there. It still works on one, so nothing is wrong on that side.`, A: b(A), B: b(B) });
    }
  }
});
for (const sp of ['train', 'dev']) writeFileSync(`${OUT}/flips-${sp}-count.jsonl`, rows[sp].map((r) => `${JSON.stringify(r)}\n`).join(''));
console.log(n, kept, 'games', Object.fromEntries(Object.entries(rows).map(([k, r]) => [k, new Set(r.map((x) => x.run)).size])));
