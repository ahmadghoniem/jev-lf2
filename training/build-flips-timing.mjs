// build-flips-timing.mjs: four lessons the owner agreed to (12-25, daaa290f:12424 notes 13, 14, 17). fixed_at_falling stays parked
// (select_flips.py DROPPED_BY_RULING).
//
//   jump_at_falling   Lowers the jump attack and the leap attack, raises nothing (`bad_only`). B: the enemy is falling, and at every
//                     tick the swing's hit boxes can be out he has no body box in the saved game (he is on the floor), or he was
//                     thrown and is 25 or more out of the swing's path. He neither gets up nor flips before its last hit tick.
//                     A: he is on our line and lands 3 or more ticks after the strike, and the swing's boxes meet him where the saved
//                     game had him, whichever of ticks 2-4 it starts on. Any logged tick counts, also from the enemy's side
//                     (tick-arena.mjs, mirrored.mjs). In training at least a third of them show him falling, so "falling" alone does
//                     not say no. A real fall that high in front of a standing fighter was logged 4 times in all, so most of those are
//                     a real jump with one thing changed: same place, height and speed, but knocked up (a falling frame). A weak hit
//                     (fall 40 or less) passes through a falling body, so there it is no A.
//   fixed_at_falling  B: the enemy is on the floor before a special that can't be stopped first hits, and stays there past its last hit
//                     tick. A: the same special picked at a standing enemy, and it hit him.
//   drain_stop        B: a drain move (fire run, fire breath, whirlwind kick) with the enemy on the floor, or already run past.
//                     A: the enemy in front, and the same move hit him after an answer could have stopped it. Ruled out on B:
//                     carry_on, only where the move was still running at the answer and hit nobody for the rest of it. Stopping is
//                     never ruled out. Both from the move's first tick (12-26, F58: the model stops in the first ticks).
//   own_ball          Raises the block on A and lowers it on B; the one lesson that praises a block against a shot. The enemy is calm
//                     or getting up and 80+ away on both, and only one side's shot flies. A: it is his, on our line, and a block holds:
//                     our block took it in the saved game for under 20 HP, or its flight meets our body and the guard stays whole
//                     (engine-targets fighterResult). B: it is ours, arrows and stars included, and nothing comes at us.
//
// Boards are saved moments of the same fighter. A rests on what the log shows happened, B on the move's own frames: a lying body
// (230/231) has no body box (px.js XNl6 @893296). Who picked what is never read as right.
// An enemy can flip up out of a fall (38 of 508 falls in the t9 games, scratch/fixed-at-falling.mjs), stand, and be hit after all.
// So a B board of the two falling families also needs the saved game to show him still down until the last hit tick.
// A drain pair keeps the same enemy on both boards. "Already passed" needs him 80 behind for Dennis's kick, which also hits a
// little behind him, and is not used for Firen, whose flames stay where he ran (council lf2-final-data, 12-26).
// Run: node training/build-flips-timing.mjs --out <dir> --shard 0/4 (each of the four)   then   --merge <dir>
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { studentAsk, foeObjects, foeStrikes, contacts, fighterHit, fighterResult, sampleOf } from './engine-targets.mjs';
import { keptOut } from './kept-out.mjs';
import { tickGame, tickArena } from './tick-arena.mjs';
import { createUseLedger, momentKey, boardRefs } from './flip-partners.mjs';
import { framesFor, headerFor, idFor, profileFor } from '../src/lf2data/tables.mjs';
import { mpLoopFrames, drainFrames } from '../src/lf2data/frames.mjs';
import { JUMP_TO_ATTACK } from '../src/state/bot.mjs';
import { doing } from '../src/state/arena.mjs';
import { TAUGHT, withoutSaid } from '../src/state/student.mjs';

const arg = (k, d = null) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const split = JSON.parse(readFileSync(arg('split', 'training/split-final.json'), 'utf8'));
const VAL = new Set(split.val ?? []), OUT_OF_DATA = keptOut(split);
const FAMILIES = ['jump_at_falling', 'fixed_at_falling', 'drain_stop', 'own_ball'];
const TARGET = { jump_at_falling: { train: 20, dev: 8 }, own_ball: { train: 40, dev: 10 } }, TARGET_REST = { train: 40, dev: 15 };
const PER_RUN = 2, PER_RUN_OF = { drain_stop: 5, own_ball: 4 }, APART = { train: 260, dev: 600 }, GAP = 30, LYING = 41;
// Ticks from the question to the first tick of the jump or leap in the t9 games (scratch/final-1230/draft/timing/leaps.mjs): mostly 2-6.
const STARTS = [1, 2, 3, 4, 5, 6, 7, 8], USUAL_STARTS = [2, 3, 4], SPARE = 25, GRAVITY = 1.7, STILL_UP = 3, ON_LINE = 10, STRONG = 40;
// The leap first: a moment serves one move, and only three fighters have a leap. NEAR: farther than this he is too far as well as too late.
const JUMPS = ['special_leap_attack', 'jump_attack'], NEAR = { special_leap_attack: 260, jump_attack: 150 };
const FIXED = { Louis: ['shadowless_kick'], Woody: ['turning_kick', 'tiger_dash'], Deep: ['dash_sword', 'strike'],
  Davis: ['dragon_punch', 'many_punch'], Dennis: ['many_foot'] };
const CALM = new Set(['neutral', 'walking', 'running']), SHOT = /\bball\b|ball-breaker|arrow|star\b/, BLOCK_BY = 15;
const hitsIn = (text) => { const m = /It hits (\d+) ticks? after the keys/.exec(text ?? ''); return m ? Number(m[1]) : null; };
const label = (m) => (m.name ?? '').replace(/[^a-z0-9_]+/gi, '_');
const moveOf = (profile, key) => profile.moves.find((m) => (m.category === 'special' ? `special_${label(m)}` : label(m)) === key);

// Frames with a hit box from the move's strike on, and the ticks from its first to its last one.
function strikeOf(frames, entry) {
  const ids = new Set(); let t = 0, first = null, last = null;
  for (let n = entry, seen = new Set(); frames[n] && !seen.has(n) && seen.size < 60; n = frames[n].next) {
    seen.add(n);
    if (frames[n].itr?.some((i) => i.kind === 0 && i.injury > 0)) { ids.add(n); first ??= t; last = t + (frames[n].wait ?? 0); }
    t += (frames[n].wait ?? 0) + 1;
    if (!frames[n].next || frames[n].next >= 999) break;
  }
  return { ids, span: first == null ? null : last - first };
}

// Where a jump attack or leap attack started on the ground is on each tick its hit boxes are out, n = 1 being its first tick.
// Checked against the logged swings of the t9 games: height within 1 on the median tick. Our code presses the second Attack of
// Davis's and Deep's leap as soon as the frame takes it, so they strike on the way up.
function swingOf(who, move, frames) {
  const out = [], hot = (f) => f?.itr?.some((i) => i.kind === 0 && i.injury > 0), jump = move.input === 'j+a';
  let at = move.entry, w = 0, n = 0, x = 0, y = 0, vx = 0, vy = 0;
  if (jump) { vy = headerFor(who).jump_height; y = vy; vy += GRAVITY; y += vy; n = JUMP_TO_ATTACK + 1; w = 1; if (hot(frames[at])) out.push({ n, x, y, frame: frames[at] }); }
  while (++n < 60) {
    const f = frames[at]; if (f.dvx) vx = f.dvx;
    if (y < 0 || f.dvy) vy += (y < 0 ? GRAVITY : 0) + (f.dvy || 0);
    x += vx; y += vy; if (y >= 0 && vy > 0) break;
    if (f.transitions?.a) { at = f.transitions.a; w = 1; } else if (++w > f.wait) { at = f.next; w = 0; }
    if (!(at > 0 && at < 999) || !frames[at]) break;
    if (hot(frames[at])) out.push({ n, x, y, frame: frames[at] });
  }
  return out;
}
const bodyOf = (t) => { const f = t?.threats?.[0]; return f && { id: f.id, x: f.x ?? t.me.x + f.dx, y: f.y ?? t.me.y + f.dy, z: f.z ?? t.me.z + f.dz, dir: f.facing === 'right' ? 1 : -1, frame: framesFor(f.id)?.[f.frame] }; };
const ourBody = (t, id) => t && { id, x: t.me.x, y: t.me.y, z: t.me.z, dir: t.me.facing === 'right' ? 1 : -1, frame: framesFor(id)?.[t.me.frame] };
const fallFrame = (vy) => 180 + (vy < -8 ? 0 : vy < 1 ? 1 : vy < 8 ? 2 : 3); // px.js @863187
const strongOnly = (swing) => swing.map((p) => ({ ...p, frame: { ...p.frame, itr: p.frame.itr.filter((i) => (i.fall || 20) > STRONG) } }));
// Does the swing, started `start` ticks after the question, meet the enemy where the saved game had him? `spare` widens the miss.
function meets(swing, me, dir, start, bodyAt, spare = 0) {
  return swing.some((p) => { const him = bodyAt(start + p.n - 1); return him?.frame?.bdy?.length > 0 && [-spare, 0, spare].some((s) =>
    contacts({ id: me.id, x: me.x + dir * (p.x + s), y: p.y, z: me.z, dir, frame: p.frame }, him).length > 0); });
}

// Does a block raised after the answer hold against his shot? The shot is flown from the saved moment into our standing body.
function blockHolds(a, track, delay) {
  const me = a.me, at = track.arrival?.tick; if (at == null || at <= delay + 1 || at > BLOCK_BY) return false;
  const him = sampleOf(me, framesFor(me.id)?.[me.frame]), hit = fighterHit(track.arrival, him);
  return fighterResult(hit, track.arrival, him, me, true)?.value === 'block_holds';
}

// The A boards of jump_at_falling, from every logged tick of a game and from both sides of it.
function inTheAir(run, sp, pools, count) {
  const game = run >= '2026-11-22' ? tickGame(run) : null; if (!game) return; // before that the log gives landing times up to 3 ticks off
  const found = [], last = STARTS.at(-1) + 25;
  for (let i = 0; i + last < game.ticks.length; i++) for (const mirror of [false, true]) {
    const t = game.ticks[i], up = mirror ? t.me : t.threats?.[0], low = mirror ? t.threats?.[0] : t.me;
    if (!up || !low || (mirror ? (t.me.y ?? -1) : (up.y ?? up.dy)) > -20) continue;
    const who = mirror ? game.foe : game.me, profile = profileFor(who), him = profileFor(mirror ? game.me : game.foe).name, F = framesFor(idFor(who)), hisId = idFor(him);
    if (![0, 1].includes(F[low.frame]?.state) || ![4, 5, 12].includes(framesFor(hisId)?.[up.frame]?.state) || Math.abs(t.threats[0].dz ?? 0) > ON_LINE || Math.abs(t.threats[0].dx ?? 0) > NEAR.special_leap_attack - 10) continue;
    const a = tickArena(game, i, 3, { mirror }); if (!a || a.me.y !== 0) continue;
    const foe = a.threats[0], dir = Math.sign(foe.dx) || 1, at = (falling) => (n) => { const q = game.ticks[i + n], b = mirror ? ourBody(q, hisId) : bodyOf(q), vy = mirror ? q.me.vy : q.threats?.[0]?.vy; return b && (falling ? { ...b, id: hisId, frame: framesFor(hisId)[fallFrame(vy)] } : { ...b, id: hisId, frame: framesFor(hisId)[(mirror ? q.me : q.threats[0]).frame] }); };
    for (const key of JUMPS) {
      const move = moveOf(profile, key); if (!move || move.kind !== 'melee' || (move.mp ?? 0) > a.me.mp || foe.gap > NEAR[key]) continue;
      const swing = swingOf(who, move, F), strikeIn = 3 + swing[0].n, fell = foe.doing === 'falling', boards = [];
      for (const falling of fell ? [true] : [false, true]) {
        const strikes = falling ? strongOnly(swing) : swing, path = at(falling && !fell); if (!USUAL_STARTS.every((s) => meets(strikes, a.me, dir, s, path))) continue;
        // A jumper comes flying at us, a man knocked up rarely does and the question doesn't say so: the changed fall is hit from straight above his place too.
        if (falling && !fell && !USUAL_STARTS.every((s) => meets(strikes, a.me, dir, s, (n) => { const b = path(n); return b && { ...b, x: foe.x }; }))) { count(`${key} A: hit only because he flies toward us`); continue; }
        // A man knocked up shows 28-42 on his guard meter, a jumper mostly 0-12 (12-30).
        const shownFoe = falling && !fell ? { ...foe, frame: fallFrame(foe.vy), waiting: 0, fall: 0, guard: Math.max(foe.guard ?? 0, 28 + (t.tick % 15)) } : foe; if (shownFoe !== foe) shownFoe.doing = doing(shownFoe);
        const q = studentAsk({ run, fighter: who }, { tick: null, arena: structuredClone({ ...a, threats: [shownFoe] }) }), s = q?.state.threats[0];
        if (!q?.options || !(key in q.options) || s.doing !== (falling ? 'falling' : 'in_the_air')) { count(`${key} A: not offered, or shown as something else`); continue; }
        if (!(s.lands_in_ticks >= strikeIn + STILL_UP) || q.state.danger?.length || s.on_screen === false) { count(`${key} A: too low by the strike`); continue; }
        boards.push({ fam: 'jump_at_falling', side: 'A', key, sp, run, tick: t.tick, me: who, foe: him, extra: { met: s.doing, gap: Math.round(foe.gap), landsIn: s.lands_in_ticks, strikeIn, ...(mirror && { mirrored: true }), ...(falling && !fell && { edited: 'a real jump shown as a fall' }) }, board: { state: q.state, instructions: q.instructions, options: q.options } });
      }
      if (boards.length) { found.push({ tick: t.tick, boards }); break; }
    }
  }
  // One tick of each jump, one where he can be shown falling if there is any.
  const used = [], shows = (m) => m.boards.some((b) => b.extra.met === 'falling');
  for (const m of [...found.filter(shows), ...found.filter((x) => !shows(x))]) if (!used.some((x) => Math.abs(x - m.tick) < GAP)) { used.push(m.tick); pools.push(...m.boards); count('jump_at_falling A'); }
}

function scan(run, pools, funnel) {
  const count = (k) => { funnel[k] = (funnel[k] ?? 0) + 1; };
  let meta; try { meta = JSON.parse(readFileSync(`runs/${run}/manifest.json`, 'utf8')); } catch { return; }
  if (!meta.endedAt || meta.policy === 'force' || meta.difficulty !== 'crazy' || meta.character === meta.vs
    || !TAUGHT.has(meta.character) || !TAUGHT.has(meta.vs) || !existsSync(`runs/${run}/judgements.jsonl`)) return;
  const parse = (f) => readFileSync(`runs/${run}/${f}`, 'utf8').split('\n').flatMap((l) => { if (!l) return []; try { return [JSON.parse(l)]; } catch { return []; } });
  let ticks = null; const from = new Map();
  const after = (tick, n) => { if (!ticks) { ticks = parse('ticks.jsonl').filter((t) => t.me); ticks.forEach((t, i) => from.set(t.tick, i)); }
    const i = from.get(tick); return i == null ? [] : ticks.slice(i, i + n); };
  const taken = {};
  const slotOf = (fam, side, key) => fam + side + (fam === 'jump_at_falling' ? key : '');
  const free = (fam, side, tick, key) => { const t = taken[slotOf(fam, side, key)] ??= []; return t.length < (PER_RUN_OF[fam] ?? PER_RUN) && t.every((x) => Math.abs(x - tick) >= GAP); };
  const sp = VAL.has(run) ? 'dev' : 'train', profile = profileFor(meta.character), frames = framesFor(profile.id ?? 0) ?? null;
  inTheAir(run, sp, pools, count);
  for (const j of parse('judgements.jsonl')) {
    const a = j.arena, me = a?.me, foe = a?.threats?.[0];
    if (!me || a.threats.length !== 1 || me.name !== meta.character || foe.name !== meta.vs || !(me.hp > 0) || !(foe.hp > 0) || a.held) continue;
    const F = framesFor(me.id), mine = doing(me), his = doing(foe), foeState = framesFor(foe.id)?.[foe.frame]?.state, delay = Math.max(1, Math.ceil(a.answerTicks ?? 3));
    let ask = null; const render = () => ask ??= studentAsk({ run, fighter: me.name }, j);
    const put = (fam, side, key, extra) => { if (!free(fam, side, j.tick, key)) return; const q = render(); if (!q?.options || !(key in q.options)) { count(`${fam} ${side}: ${key} not offered`); return; }
      if (q.state.threats[0].on_screen === false) { count(`${fam} ${side}: off the camera`); return; } // F46
      (taken[slotOf(fam, side, key)] ??= []).push(j.tick);
      pools.push({ fam, side, key, sp, run, tick: j.tick, me: me.name, foe: foe.name, extra, board: { state: q.state, instructions: q.instructions, options: q.options } }); count(`${fam} ${side}`); };
    const drain = drainFrames(F), stoppable = mpLoopFrames(F);
    if (drain.has(me.frame)) {
      const front = Math.sign(foe.x - me.x) === (me.facing === 'right' ? 1 : -1), gap = Math.abs(foe.x - me.x), level = Math.abs(foe.z - me.z) <= 16;
      const wasted = () => { const w = after(j.tick, 60), end = w.findIndex((t) => !drain.has(t.me.frame)), rest = end < 0 ? w : w.slice(0, end + 1);
        return rest.length > delay + 1 && rest.every((t, i) => !i || (t.threats?.[0]?.hp ?? foe.hp) >= (rest[i - 1].threats?.[0]?.hp ?? foe.hp)); };
      if (his === 'knocked_down') { if (free('drain_stop', 'B', j.tick)) wasted() ? put('drain_stop', 'B', 'carry_on', { reason: 'on the floor' }) : count('drain_stop B: ended before the answer, or hit him later'); }
      else if (!front && me.name !== 'Firen' && gap >= 80 && CALM.has(his) && (F[me.frame].state === 19 || F[me.frame].name === 'c_foot')) { if (free('drain_stop', 'B', j.tick)) wasted() ? put('drain_stop', 'B', 'carry_on', { reason: 'already passed' }) : count('drain_stop B: ended before the answer, or hit him later'); }
      // Firen's flames are his drain moves themselves; any other ball of ours in play could be what hit him.
      else if (front && (me.name === 'Firen' || !(a.ownEnergy ?? []).length) && level && gap <= 130 && foeState !== 12 && free('drain_stop', 'A', j.tick)) {
        const w = after(j.tick, 18); const k = w.findIndex((t, i) => i > delay && drain.has(t.me.frame) && stoppable.has(w[i - 1].me.frame) && (t.threats?.[0]?.hp ?? foe.hp) < (w[i - 1].threats?.[0]?.hp ?? foe.hp) - 5);
        if (k > 0 && w.slice(0, k).every((t) => drain.has(t.me.frame))) put('drain_stop', 'A', 'carry_on', { hitAfter: k, first_ticks: !stoppable.has(me.frame) });
      }
      continue;
    }
    if (!CALM.has(mine)) continue;
    const keys = (FIXED[me.name] ?? []).map((k) => ['fixed_at_falling', `special_${k}`]);
    if (foe.y < 0 && foeState === 12 && mine !== 'running' && !(a.allies ?? []).length) {
      const dir = Math.sign(foe.x - me.x) || (me.facing === 'right' ? 1 : -1);
      for (const key of JUMPS) {
        const move = moveOf(profile, key); if (!move || move.kind !== 'melee' || (move.mp ?? 0) > me.mp || foe.gap > NEAR[key] || !free('jump_at_falling', 'B', j.tick, key)) continue;
        const swing = swingOf(me.name, move, F), last = swing.at(-1).n + STARTS.at(-1), rest = after(j.tick, last + 1); if (rest.length <= last) continue;
        const bodyAt = (t) => bodyOf(rest[t]), clear = () => { const s = render()?.state; return s && !s.danger?.length && !s.own_projectiles?.length && !s.own_objects?.length; };
        const strikeIn = delay + swing[0].n;
        if (rest.some((t) => ![12, 14].includes(framesFor(foe.id)?.[t.threats?.[0]?.frame]?.state))) { count(`${key} B: he got up or flipped before the last hit`); continue; }
        if (STARTS.some((s) => meets(swing, me, dir, s, bodyAt, SPARE))) { count(`${key} B: the swing could still meet him`); continue; }
        const down = STARTS.every((s) => swing.every((p) => !bodyOf(rest[s + p.n - 1])?.frame?.bdy?.length));
        const thrown = after(j.tick - 40, 41).some((t) => t.me.caughtSlot != null || t.threats?.[0]?.caughtBy != null);
        if (!down && !thrown) { count(`${key} B: out of reach without a throw`); continue; }
        if (!clear()) { count(`${key} B: a shot in play`); continue; }
        const shown = render().state.threats[0]; if (shown.doing !== 'falling' || !Number.isFinite(shown.lands_in_ticks)) { count(`${key} B: the question does not say he falls, or when he lands`); continue; }
        // The question must show why: he lands no later than the strike. (Some falling frames have no body box before he lands.)
        if (down && shown.lands_in_ticks > strikeIn) { count(`${key} B: he lands after the strike`); continue; }
        const extra = { landsIn: shown.lands_in_ticks, strikeIn, lastHitIn: last, gap: Math.round(foe.gap), thrown, reason: down ? 'on the floor by then' : 'thrown out of reach' };
        put('jump_at_falling', 'B', key, extra); break;
      }
    }
    if (foeState === 12 && foe.y < 0) {
      if (keys.every(([fam]) => !free(fam, 'B', j.tick))) continue;
      const q = render(), land = q?.state.threats[0]?.lands_in_ticks;
      if (!Number.isFinite(land)) continue;
      for (const [fam, key] of keys) {
        const move = moveOf(profile, key), text = q.options[key]; if (!move || !text || (move.mp ?? 0) > me.mp) continue;
        const inTicks = hitsIn(text) ?? (move.kind === 'melee' ? move.hitTicks : null); if (inTicks == null) { count(`${key}: no hit tick in the text`); continue; }
        const { span } = strikeOf(F, move.entry), strike = delay + inTicks, end = strike + (span ?? 0);
        if (strike <= land + 1) { count(`${fam} B: the strike could still meet the fall`); continue; }
        if (end >= land + LYING) { count(`${fam} B: he may be up again`); continue; }
        const rest = after(j.tick, end + 1); if (rest.length <= end || rest.some((t) => ![12, 14].includes(framesFor(foe.id)?.[t.threats?.[0]?.frame]?.state))) { count(`${fam} B: he got up or flipped before the last hit`); continue; }
        put(fam, 'B', key, { landsIn: land, strikeIn: strike, lastHitIn: end }); break;
      }
    } else if (CALM.has(his) && !(a.ownEnergy ?? []).length && keys.some(([, k]) => k === j.action)) {
      const [fam, key] = keys.find(([, k]) => k === j.action), move = moveOf(profile, key); if (!move || !free(fam, 'A', j.tick)) continue;
      const inTicks = hitsIn(render()?.options[key]) ?? (move.kind === 'melee' ? move.hitTicks : null); if (inTicks == null) continue;
      const w = after(j.tick, delay + inTicks + 14), hit = w.find((t, i) => i > delay && F[t.me.frame]?.itr?.some((b) => b.kind === 0 && b.injury > 0) && (t.threats?.[0]?.hp ?? foe.hp) < (w[i - 1].threats?.[0]?.hp ?? foe.hp) - 5);
      if (hit) put(fam, 'A', key, { hitTick: hit.tick - j.tick });
    }
    if (!(CALM.has(his) || his === 'recovering') || foe.gap < 80 || foeStrikes(a).length || !((a.energy ?? []).length || (a.items ?? []).length || (a.ownEnergy ?? []).length)) continue;
    const s = render()?.state; if (!s || s.own_objects?.length) continue;
    const danger = s.danger ?? [], ours = s.own_projectiles ?? [], ballAt = (x) => ({ gap: Math.round(foe.gap), his: s.threats[0].doing, keys: s.me.keys_in_ticks ?? delay, mp: Math.round(me.mp), foeMp: Math.round(foe.mp), stance: s.me.stance, ball: x.what, ballAt: x.distance });
    const tracks = foeObjects(a);
    if (!danger.length && ours.length && ours.every((x) => SHOT.test(x.what)) && !tracks.length) put('own_ball', 'B', 'defend', ballAt(ours[0]));
    else if (danger.length === 1 && !ours.length && SHOT.test(danger[0].what) && danger[0].distance >= 80 && (danger[0].line ?? 'on your line') === 'on your line' && (me.guard ?? 0) <= 15) {
      // The block that took it may have been pressed by our code: it shows that a block holds, and it had to come late enough for his own.
      const w = after(j.tick, 40), k = w.findIndex((t) => t.me.frame === 111), due = danger[0].arrives_in_ticks, log = k > delay + 1 && due <= BLOCK_BY && Math.abs(k - due) <= 5 && w.slice(0, k + 3).every((t) => t.me.hp > me.hp - 20);
      if (log || (tracks.length === 1 && blockHolds(a, tracks[0], delay))) put('own_ball', 'A', 'defend', { ...ballAt(danger[0]), arrives: danger[0].arrives_in_ticks ?? null, proof: log ? `blocked in the saved game after ${k} ticks` : 'its flight meets our guard', picked: j.action });
      else count('own_ball A: no proof that a block holds');
    }
  }
}

const OUT = arg('out') ?? arg('merge'); if (!OUT) throw new Error('--out or --merge <dir>'); mkdirSync(OUT, { recursive: true });
if (arg('out')) {
  const [n, of] = arg('shard', '0/1').split('/').map(Number), pools = [], funnel = {};
  const runs = readdirSync('runs').filter((d) => /^2026-/.test(d) && d >= arg('since', '2026-10-22') && !OUT_OF_DATA.has(d)).filter((_, i) => i % of === n);
  for (const run of runs) if (existsSync(`runs/${run}/ticks.jsonl`)) scan(run, pools, funnel);
  writeFileSync(`${OUT}/pool-${n}.json`, JSON.stringify({ pools, funnel, runs: runs.length })); console.log(n, runs.length, JSON.stringify(funnel));
} else {
  const parts = readdirSync(OUT).filter((f) => /^pool-\d+\.json$/.test(f)).map((f) => JSON.parse(readFileSync(`${OUT}/${f}`, 'utf8')));
  const all = parts.flatMap((p) => p.pools).sort((x, y) => x.run.localeCompare(y.run) || x.tick - y.tick), rows = { train: [], dev: [] }, why = {
    jump_at_falling: (b) => (b.extra.reason === 'thrown out of reach' ? 'He was thrown and flies out of the swing\'s reach before the strike.'
      : `He lands in ${b.extra.landsIn} tick${b.extra.landsIn === 1 ? '' : 's'}, the strike comes in ${b.extra.strikeIn}, and by then his body can't be hit.`),
    fixed_at_falling: (b) => `He lands in ${b.extra.landsIn} tick${b.extra.landsIn === 1 ? "" : "s"} and the move first hits in ${b.extra.strikeIn}. It can't be stopped, and its last hit is over before he gets up.`,
    drain_stop: (b) => (b.extra.reason === 'on the floor' ? 'He lies on the floor and can\'t be hit, while the move keeps taking MP.' : 'The move runs one way and he is behind it, so it can\'t reach him, while it keeps taking MP.'),
    own_ball: () => 'The only shot in play is ours and he is calm, so there is nothing to block.' };
  const diff = (x, y, at) => (JSON.stringify(x) === JSON.stringify(y) ? [] : x && y && typeof x === 'object' && typeof y === 'object' && !Array.isArray(x) === !Array.isArray(y)
    ? [...new Set([...Object.keys(x), ...Object.keys(y)])].flatMap((k) => diff(x[k], y[k], Array.isArray(x) ? `${at}[${k}]` : `${at}.${k}`)) : [at]);
  const table = {};
  // Only the movement options check-data.py allows may be on one side alone: an attack missing there would be the lesson.
  const MOVES = new Set(['run_in', 'close_in', 'jump_back', 'line_up']);
  const sameMenu = (x, y) => [...Object.keys(x.options), ...Object.keys(y.options)].every((k) => MOVES.has(k) || (k in x.options && k in y.options));
  const BAD_ONLY = new Set(['jump_at_falling']);
  // The two boards of an own-ball pair are alike in distance, answer time, stance and MP, and he gets up on both or on neither, so whose ball it is
  // stays the difference. Older games answered later (9 ticks, not 3-4): left alone, that would have told the two boards apart.
  // Only 10 checking moments show his ball, so there an unlike pair costs distance instead of being left out: they teach nothing.
  const unlike = (x, b) => (x.extra.his === 'recovering') !== (b.extra.his === 'recovering') || Math.abs(x.extra.keys - b.extra.keys) > 4;
  const apart = (x, b) => (unlike(x, b) ? (b.sp === 'dev' ? 150 : Infinity) : 0) + (Math.abs(x.extra.gap - b.extra.gap) + Math.abs(x.extra.ballAt - b.extra.ballAt) / 2 + 20 * Math.abs(x.extra.keys - b.extra.keys) + Math.abs(x.extra.mp - b.extra.mp) / 5 + Math.abs(x.extra.foeMp - b.extra.foeMp) / 3 + (x.extra.stance === b.extra.stance ? 0 : 150));
  const stance = (m) => m.board.state.me.stance;
  const partnersOf = (b, goods, want) => goods.filter((x) => x.me === b.me && x.key === b.key && sameMenu(x.board, b.board) && (b.fam === 'own_ball' ? apart(x, b) <= APART[b.sp] : b.fam === 'jump_at_falling' || x.foe === b.foe))
    .sort((x, y) => (b.fam === 'own_ball' ? apart(x, b) - apart(y, b) : 0) + 100 * ((y.foe === b.foe) - (x.foe === b.foe)) + (b.fam === 'jump_at_falling' ? 200 * ((stance(y) === stance(b)) - (stance(x) === stance(b))) + 400 * ((y.extra.met === want) - (x.extra.met === want)) : 0));
  // Fighters in turn, so no fighter's moments fill a family before the others are read; falls after a throw first, up to a third. Our stance
  // on the late boards is walking as often as standing, as on the good ones.
  const inTurn = (list, target) => { const by = {}, thrown = list.filter((m) => m.extra.thrown).slice(0, Math.floor(target / 3)), rest = list.filter((x) => !x.extra.thrown), walk = rest.filter((m) => stance(m) === 'walking'), other = rest.filter((m) => stance(m) !== 'walking');
    const even = list[0]?.fam === 'jump_at_falling' ? [...Array(Math.max(walk.length, other.length))].flatMap((_, i) => [walk[i], other[i]].filter(Boolean)) : rest;
    for (const m of [...thrown, ...even]) (by[`${m.me} ${m.key}`] ??= []).push(m); const q = Object.values(by), out = []; while (q.some((l) => l.length)) for (const l of q) if (l.length) out.push(l.shift()); return out; };
  for (const sp of ['train', 'dev']) for (const fam of FAMILIES) {
    const ledger = createUseLedger(1), per = {}, target = (TARGET[fam] ?? TARGET_REST)[sp]; let n = 0, falling = 0; const goods = all.filter((m) => m.sp === sp && m.fam === fam && m.side === 'A'), bads = all.filter((m) => m.sp === sp && m.fam === fam && m.side === 'B');
    if (fam === 'own_ball') { const nearest = new Map(bads.map((b) => [b, Math.min(Infinity, ...goods.filter((x) => x.me === b.me).map((x) => apart(x, b)))])); bads.sort((x, y) => (nearest.get(x) < nearest.get(y) ? -1 : nearest.get(x) > nearest.get(y) ? 1 : 0)); }
    const airborne = sp === 'train' && fam === 'jump_at_falling' ? 2 * new Set(goods.filter((m) => m.extra.met === 'falling').map(momentKey)).size : Infinity;
    const cap = Math.max(3, Math.ceil(target / (fam === 'own_ball' ? 4 : 5)));
    for (const b of TARGET[fam] ? inTurn(bads, target) : bads) { if (n >= target) break; const cell = `${b.me} ${b.key} ${b.extra.reason ?? ''}`; if ((per[cell] ?? 0) >= cap) continue;
      const g = partnersOf(b, goods, 2 * falling <= n ? 'falling' : 'in_the_air').find((x) => ledger.canUse(momentKey(x))); if (!g || (g.extra.met === 'in_the_air' && n - falling >= airborne)) continue; const shared = Object.keys(b.board.options).filter((k) => k in g.board.options); if (shared.length < 2) continue;
      ledger.claim(momentKey(g)); falling += g.extra.met === 'falling'; per[cell] = (per[cell] ?? 0) + 1; n++;
      rows[sp].push({ family: fam, id: `${fam}:${b.run}/${b.tick}`, run: b.run, names: { me: b.me, threats: [b.foe] }, ruled_out: [b.key], bad_side: 'B', ...(BAD_ONLY.has(fam) && { bad_only: true }), shared_options: shared, verification: 'saved moments, fall clock and frame chain',
        diff: [...diff(g.board.state, b.board.state, 'state'), ...shared.filter((k) => withoutSaid(g.board.options[k]) !== withoutSaid(b.board.options[k])).map((k) => `options.${k}`)].sort(), boards: boardRefs(g, b), evidence: { A: g.extra, B: b.extra }, why: why[fam](b), A: g.board, B: b.board }); }
    table[`${fam} ${sp}`] = { pairs: n, A: goods.length, B: bads.length, by: JSON.stringify(per) };
  }
  for (const sp of ['train', 'dev']) writeFileSync(`${OUT}/flips-${sp}-timing.jsonl`, rows[sp].map((r) => `${JSON.stringify(r)}\n`).join(''));
  console.table(table);
}
