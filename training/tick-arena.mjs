// tick-arena.mjs: any logged tick of a saved one-on-one game as the arena a question at that tick would have been built from, so a moment
// needs no saved question. With mirrored.mjs the computer's own moves become boards too (the owner, 12-30: "use the enemy examples towards us").
//
// Only clean ticks: one living enemy, nothing held, no ball, thrown weapon or field in play; from 2026-10-18 on, when the log has both fighters'
// MP and guard. What an older tick lacks is worked out from the game's own rules, or the tick is left out (null):
//   rising or falling speed   until 11-22: the height's last step plus gravity; in the pause after a knock-up his next step, else null
//   fall meter   until 11-22: 0 while he falls and after a knock-down; while dizzy 60, down 1 a tick after the pause (as his guard clock from 45); 0 when
//                nothing raised it for 70 ticks (a blocked hit adds nothing); else null. Hidden and worked out again on the 90 games of 12-23: 2,668 of
//                2,688 blocking ticks, 635 of 635 dizzy ones, speed in the pause 235 of 239 (scratch/final-1230/dennis-search/check-worked.mjs)
//   the enemy's name   until 10-29: the one fighter its ticks name
//   our height   until 12-19 only the difference was logged: exact while one of the two stands on the ground, else null
//   our frame clock   until 12-19: ticks since the frame came up, never more than the frame lasts (one more when a key opened it)
//   who we are   until 12-19: a game is used up to 120 ticks before we change into another fighter
//   the camera   read by history.mjs as for any saved arena
// Checked on ticks that do have a question: scripts/check-tick-arena.mjs.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { framesFor, idFor } from '../src/lf2data/tables.mjs';
import { createDepthTrend, readArena, resetFrameMemory } from '../src/state/arena.mjs';
import { F } from '../src/state/fields.mjs';
import { mirrored } from './mirrored.mjs';

const RUNS = fileURLToPath(new URL('../runs/', import.meta.url));
const AIR = new Set([4, 5, 6, 12, 13, 18]);
const GRAVITY = 1.7, FALL_FULL = 70, DIZZY_AT = 60, GUARD_AT = 45, BLOCKED = new Set([110, 111, 112]), DOWN = (f) => f >= 180 && f <= 191;

const lines = (file) => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').flatMap((l) => { if (!l) return []; try { return [JSON.parse(l)]; } catch { return []; } }) : []);

// One game: { run, me, foe, stage, ticks }, ticks in order; null when it can't be used at all.
export function tickGame(run) {
  let m; try { m = JSON.parse(readFileSync(`${RUNS}/${run}/manifest.json`, 'utf8')); } catch { return null; }
  m.vs ??= foeOf(run);
  if (!m.character || !m.vs || m.character === m.vs || idFor(m.character) == null || idFor(m.vs) == null) return null;
  const asked = /"stageWidth":(\d+),"stageDepth":(\{[^}]*\}|null)/.exec(existsSync(`${RUNS}/${run}/judgements.jsonl`) ? readFileSync(`${RUNS}/${run}/judgements.jsonl`, 'utf8') : '');
  const width = Number(asked?.[1] ?? m.loop?.stageWidth);
  if (!Number.isFinite(width)) return null;
  let ticks = lines(`${RUNS}/${run}/ticks.jsonl`).filter((t) => t.me && t.tick != null);
  if (!ticks[0]?.me.name && asked) {
    const other = [...asked.input.matchAll(/^\{(?:"t":\d+,)?"tick":(\d+).*?"arena":\{"me":\{"slot":\d+,"name":"([^"]+)"/gm)].find((q) => q[2] !== m.character);
    if (other) ticks = ticks.filter((t) => t.tick < Number(other[1]) - 120);
  }
  return { run, me: m.character, foe: m.vs, stage: { stageWidth: width, stageDepth: asked ? JSON.parse(asked[2]) : null }, ticks };
}

// The one enemy a log names in all its ticks, for a manifest without him.
export function foeOf(run) {
  const seen = new Set();
  for (const t of lines(`${RUNS}/${run}/ticks.jsonl`)) { if ((t.threats ?? []).length > 1) return undefined; for (const e of t.threats ?? []) seen.add(e.name); }
  return seen.size === 1 ? [...seen][0] : undefined;
}

function clock(ticks, i, of, frames) {
  const frame = of(ticks[i]).frame; let n = 0;
  while (n < 40 && of(ticks[i - n - 1] ?? {})?.frame === frame) n++;
  const before = of(ticks[i - n - 1] ?? {})?.frame;
  return Math.min(n + (before != null && frames[before]?.next !== frame ? 1 : 0), frames[frame]?.wait ?? 0);
}

// The frames of a fighter that can be in the air: what follows a frame that lifts him, and the jump and dash attacks (80, 90).
const flyingOf = new Map();
function flying(frames) {
  if (!flyingOf.has(frames)) {
    const out = new Set(), go = (n) => { for (; frames[n] && !out.has(n) && frames[n].state !== 0; n = Math.abs(frames[n].next)) { out.add(n); if (frames[n].transitions?.a) go(frames[n].transitions.a); } };
    for (const [n, f] of Object.entries(frames)) if (f.dvy < 0 || n === '80' || n === '90') go(Number(n));
    flyingOf.set(frames, out);
  }
  return flyingOf.get(frames);
}

// Speed and fall meter for a log without them, once his height is known. `place` gives his height on another tick, or null.
function worked(ticks, i, of, f, y, state, place) {
  if (Number.isFinite(f.vy) && Number.isFinite(f.fall)) return f;
  const up = AIR.has(state) || y < 0, before = up ? place(i - 1) : null;
  // The same height twice in the air is the pause after a hit: his speed is his next step up, if he was knocked up.
  const next = up ? place(i + 1) : null, paused = state === 12 && before === y && next != null && next < y;
  if (up && !paused && (before == null || (y === before && y < 0))) return null;
  const vy = paused ? next - y : !up || (y === 0 && before === 0) ? 0 : y - before + GRAVITY;
  if (state === 16) return { ...f, vy, fall: Math.max(0, DIZZY_AT - Math.max(0, GUARD_AT - (f.guard ?? GUARD_AT))) };
  let calm = true;
  for (let k = i; k > i - FALL_FULL && calm; k--) {
    const now = of(ticks[k] ?? {}), was = of(ticks[k - 1] ?? {});
    if (k < i && DOWN(now?.frame)) break;
    calm = was?.hp != null && (was.hp <= now.hp || BLOCKED.has(now.frame) || DOWN(now.frame));
  }
  return state === 12 || calm ? { ...f, vy, fall: 0 } : null;
}

function entity(slot, name, f, place, waiting) {
  return { slot, id: idFor(name), name, type: 0, ...place, group: slot ? 21 : 10,
    [F.hp]: f.hp, [F.darkHp]: f.darkHp ?? f.hp, [F.hpMax]: 500, [F.mp]: f.mp, [F.frame]: f.frame, [F.waiting]: waiting, [F.facing]: f.facing === 'right' ? 0 : 1,
    [F.team]: slot ? 21 : 10, [F.human]: !slot, [F.guard]: f.guard, [F.fall]: f.fall, [F.vy]: f.vy, [F.landingLoss]: f.landingLoss ?? (f.thrown ? 30 : f.lifted ? -1 : 0),
    [F.blink]: f.blink ?? 0, [F.turnedFrom]: -1, [F.lastForm]: -1 };
}

// The arena of tick number `i` of the game (its place in `ticks`), in our own view, or in the enemy's with `mirror` (then ask with
// `tick: null`). `answerTicks` is what the question would say.
export function tickArena(game, i, answerTicks, { mirror = false } = {}) {
  const mine = framesFor(idFor(game.me)), his = framesFor(idFor(game.foe));
  // Both fighters' heights and states at a tick, or null.
  const heights = (k) => {
    const t = game.ticks[k], e = t?.threats?.[0], me = t?.me;
    if (!e || t.threats.length !== 1 || (me.name ?? game.me) !== game.me || e.name !== game.foe || !mine[me.frame] || !his[e.frame]) return null;
    const states = [mine[me.frame].state, his[e.frame].state];
    if (states.some((s) => s === 9 || s === 10)) return null;   // one holds the other
    // Without a speed in the log, an attack or a cast is in the air when its move leaves the ground.
    const up = (f, s, frames) => AIR.has(s) || (f.vy == null ? flying(frames).has(f.frame) && e.dy !== 0 : f.vy !== 0);
    const y = me.y ?? (!up(me, states[0], mine) ? 0 : !up(e, states[1], his) ? -e.dy : null);
    return y == null || !Number.isFinite(e.y ?? e.dy) ? null : { y: [y, e.y ?? y + e.dy], states };
  };
  const at = (k) => {
    const h = heights(k); if (!h) return null;
    const t = game.ticks[k], place = (n) => (q) => heights(q)?.y[n] ?? null;
    const me = worked(game.ticks, k, (x) => x.me, t.me, h.y[0], h.states[0], place(0));
    const e = worked(game.ticks, k, (x) => x.threats?.[0], t.threats[0], h.y[1], h.states[1], place(1));
    if (!me || !e || ![me.guard, me.mp, e.guard, e.mp].every(Number.isFinite)) return null;
    return [entity(me.slot ?? 0, game.me, me, { x: me.x, y: h.y[0], z: me.z }, me.waiting ?? clock(game.ticks, k, (x) => x.me, mine)),
      entity(e.slot, game.foe, e, { x: e.x ?? me.x + e.dx, y: h.y[1], z: e.z ?? me.z + e.dz }, e.waiting)];
  };
  const t = game.ticks[i];
  if (!t || !(t.me.hp > 0) || !(t.threats?.[0]?.hp > 0) || t.me.holding || t.threats[0].holding || t.me.caughtBy != null) return null;
  // A box or stone lying about counts as a wall in the log; the question doesn't name it, so only one close by matters.
  const crate = (w) => !w.field && Math.abs(w.dx) > 100 && (/^weapon/.test(w.name) || (t.items ?? []).some((o) => o.name === w.name));
  if ((t.energy ?? []).length || !(t.walls ?? []).every(crate) || (t.items ?? []).some((o) => o.inFlight || o.hostile || o.carried || o.holder != null)) return null;
  const trend = createDepthTrend(); let arena = null;
  resetFrameMemory();
  for (let k = Math.max(0, i - 3); k <= i; k++) {
    const pair = at(k); if (!pair) { if (k === i) return null; continue; }
    arena = readArena(pair, { slot: pair[0].slot, ...game.stage });
    if (!arena?.threats.length) return null;
    if (mirror) arena = mirrored(arena);
    trend(arena);
  }
  return { ...arena, answerTicks };
}
