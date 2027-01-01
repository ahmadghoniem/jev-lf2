// build-flips-timing.mjs: four lessons the owner agreed to (12-25, daaa290f:12424 notes 13, 14, 17). drain_stop and own_ball are in
// the build; jump_at_falling and fixed_at_falling are parked for the behaviour stage (select_flips.py DROPPED_BY_RULING).
//
//   jump_at_falling   B: the enemy falls and is on the floor before the strike of a jump or leap attack comes out, and stays
//                     there past its last hit tick. A: the same attack picked at a standing enemy, and it hit him; for the jump
//                     attack the same moment with him standing there (edited), at least 25 inside its reach.
//   fixed_at_falling  The same for a special that plays to its end once started (it can't be stopped).
//   drain_stop        B: a drain move (fire run, fire breath, whirlwind kick) with the enemy on the floor, or already run past.
//                     A: the enemy in front, and the same move hit him after an answer could have stopped it. Ruled out on B:
//                     carry_on, only where the move was still running at the answer and hit nobody for the rest of it. Stopping is
//                     never ruled out. Both from the move's first tick (12-26, F58: the model stops in the first ticks).
//   own_ball          B: a live ball of ours, no shot of his, and the enemy on the floor or 200+ away and not attacking: there is
//                     nothing to block. A: his ball comes at us and the block took it. Ruled out on B: defend. `bad_only`:
//                     the block is lowered on B and not raised on A, because the model already blocks too much.
//
// Both boards are saved moments of the same fighter, but for that jump attack. A rests on what the log shows happened (he lost HP
// while our move's hit frames were out; our block frame 111 took the ball), B on the fall clock and the move's own frames: a
// lying body (230/231) has no body box (px.js XNl6 @893296). Who picked what is never read as right.
// An enemy can flip up out of a fall (38 of 508 falls in the t9 games, scratch/fixed-at-falling.mjs), stand, and be hit after all.
// So a B board of the two falling families also needs the saved game to show him still down until the last hit tick.
// A drain pair keeps the same enemy on both boards. "Already passed" needs him 80 behind for Dennis's kick, which also hits a
// little behind him, and is not used for Firen, whose flames stay where he ran (council lf2-final-data, 12-26).
// Run: node training/build-flips-timing.mjs --out <dir> --shard 0/4 (each of the four)   then   --merge <dir>
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { studentAsk, foeObjects, foeStrikes } from './engine-targets.mjs';
import { keptOut, overnight } from './kept-out.mjs';
import { createUseLedger, momentKey, boardRefs } from './flip-partners.mjs';
import { framesFor, profileFor } from '../src/lf2data/tables.mjs';
import { mpLoopFrames, drainFrames, contactReach } from '../src/lf2data/frames.mjs';
import { doing } from '../src/state/arena.mjs';
import { TAUGHT, withoutSaid } from '../src/state/student.mjs';

const arg = (k, d = null) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const split = JSON.parse(readFileSync(arg('split', 'training/split-final.json'), 'utf8'));
const VAL = new Set(split.val ?? []), OUT_OF_DATA = keptOut(split);
const FAMILIES = ['jump_at_falling', 'fixed_at_falling', 'drain_stop', 'own_ball'];
const TARGET = { train: 40, dev: 15 }, PER_RUN = 2, PER_RUN_DRAIN = 5, GAP = 30, LYING = 41;
const JUMPS = ['jump_attack', 'special_leap_attack'];
const FIXED = { Louis: ['shadowless_kick'], Woody: ['turning_kick', 'tiger_dash'], Deep: ['dash_sword', 'strike'],
  Davis: ['dragon_punch', 'many_punch'], Dennis: ['many_foot'] };
const CALM = new Set(['neutral', 'walking', 'running']);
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
  const free = (fam, side, tick) => { const t = taken[fam + side] ??= []; return t.length < (fam === 'drain_stop' ? PER_RUN_DRAIN : PER_RUN) && t.every((x) => Math.abs(x - tick) >= GAP); };
  const sp = VAL.has(run) ? 'dev' : 'train', profile = profileFor(meta.character), frames = framesFor(profile.id ?? 0) ?? null;
  for (const j of parse('judgements.jsonl')) {
    const a = j.arena, me = a?.me, foe = a?.threats?.[0];
    if (!me || a.threats.length !== 1 || me.name !== meta.character || foe.name !== meta.vs || !(me.hp > 0) || !(foe.hp > 0) || a.held) continue;
    const F = framesFor(me.id), mine = doing(me), his = doing(foe), foeState = framesFor(foe.id)?.[foe.frame]?.state, delay = Math.max(1, Math.ceil(a.answerTicks ?? 3));
    let ask = null; const render = () => ask ??= studentAsk({ run, fighter: me.name }, j);
    const put = (fam, side, key, extra) => { if (!free(fam, side, j.tick)) return; const q = render(); if (!q?.options || !(key in q.options)) { count(`${fam} ${side}: ${key} not offered`); return; }
      if (q.state.threats[0].on_screen === false) { count(`${fam} ${side}: off the camera`); return; } // F46
      (taken[fam + side] ??= []).push(j.tick);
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
    const keys = [...JUMPS.map((k) => ['jump_at_falling', k]), ...(FIXED[me.name] ?? []).map((k) => ['fixed_at_falling', `special_${k}`])];
    if (foeState === 12 && foe.y < 0) {
      if (keys.every(([fam]) => !free(fam, 'B', j.tick))) continue;
      const q = render(), land = q?.state.threats[0]?.lands_in_ticks;
      if (!Number.isFinite(land)) continue;
      for (const [fam, key] of keys) {
        const move = moveOf(profile, key), text = q.options[key]; if (!move || !text || (move.mp ?? 0) > me.mp) continue;
        const inTicks = hitsIn(text) ?? (move.kind === 'melee' ? move.hitTicks : null); if (inTicks == null) { count(`${key}: no hit tick in the text`); continue; }
        const { span } = strikeOf(F, move.followUp ? F[move.entry]?.id : move.entry), strike = delay + inTicks, end = strike + Math.max(span ?? 0, key === 'jump_attack' ? 15 : 0);
        if (strike <= land + 1) { count(`${fam} B: the strike could still meet the fall`); continue; }
        if (end >= land + LYING) { count(`${fam} B: he may be up again`); continue; }
        const rest = after(j.tick, end + 1); if (rest.length <= end || rest.some((t) => ![12, 14].includes(framesFor(foe.id)?.[t.threats?.[0]?.frame]?.state))) { count(`${fam} B: he got up or flipped before the last hit`); continue; }
        const reach = key === 'jump_attack' && move.kind === 'melee' ? contactReach(move) : null;
        if (reach && foe.gap <= reach - 25 && Math.abs(foe.z - me.z) <= 10 && (foe.infront ?? true)) {
          const up = { ...foe, frame: 0, waiting: 0, y: 0, dy: 0 - (me.y ?? 0), vy: 0, vx: 0, fall: 0 }; up.doing = doing(up); up.vulnerable = false; up.helpless = false;
          const g = studentAsk({ run, fighter: me.name }, { ...j, arena: { ...a, threats: [up] } });
          if (g?.options && key in g.options && g.state.threats[0].doing === 'standing' && free(fam, 'B', j.tick)) {
            put(fam, 'B', key, { landsIn: land, strikeIn: strike, lastHitIn: end, gap: Math.round(foe.gap), reach,
              partner: { state: g.state, instructions: g.instructions, options: g.options } }); break; }
        }
        if (key === 'jump_attack') continue;
        put(fam, 'B', key, { landsIn: land, strikeIn: strike, lastHitIn: end }); break;
      }
    } else if (CALM.has(his) && !(a.ownEnergy ?? []).length && keys.some(([, k]) => k === j.action)) {
      const [fam, key] = keys.find(([, k]) => k === j.action), move = moveOf(profile, key); if (!move || !free(fam, 'A', j.tick)) continue;
      const inTicks = hitsIn(render()?.options[key]) ?? (move.kind === 'melee' ? move.hitTicks : null); if (inTicks == null) continue;
      const w = after(j.tick, delay + inTicks + 14), hit = w.find((t, i) => i > delay && F[t.me.frame]?.itr?.some((b) => b.kind === 0 && b.injury > 0) && (t.threats?.[0]?.hp ?? foe.hp) < (w[i - 1].threats?.[0]?.hp ?? foe.hp) - 5);
      if (hit) put(fam, 'A', key, { hitTick: hit.tick - j.tick });
    }
    const shots = foeObjects(a), own = (a.ownEnergy ?? []).length > 0;
    if (!shots.length && own && free('own_ball', 'B', j.tick)) {
      const q = render(), far = Math.abs(foe.x - me.x) >= 200 && CALM.has(his);
      if (q?.state.own_projectiles?.length && !q.state.own_projectiles.some((x) => /bottle|milk|beer/i.test(x.what)) && !q.state.danger?.length && (his === 'knocked_down' || far) && !foeStrikes(a).length) put('own_ball', 'B', 'defend', { his: his === 'knocked_down' ? 'on the floor' : 'far and calm' });
    } else if (shots.length && !own && j.action === 'defend' && free('own_ball', 'A', j.tick)) {
      const w = after(j.tick, 30), k = w.findIndex((t) => t.me.frame === 111);
      if (k > delay && render()?.state.danger?.some((x) => /ball/.test(x.what)) && w.slice(0, k + 3).every((t) => t.me.hp > me.hp - 20)) put('own_ball', 'A', 'defend', { blockedAfter: k });
    }
  }
}

const OUT = arg('out') ?? arg('merge'); if (!OUT) throw new Error('--out or --merge <dir>'); mkdirSync(OUT, { recursive: true });
if (arg('out')) {
  const [n, of] = arg('shard', '0/1').split('/').map(Number), pools = [], funnel = {};
  const runs = readdirSync('runs').filter((d) => d >= arg('since', '2026-10-22') && (d < '2026-12-19T22' || overnight(d)) && !OUT_OF_DATA.has(d)).filter((_, i) => i % of === n);
  for (const run of runs) if (existsSync(`runs/${run}/ticks.jsonl`)) scan(run, pools, funnel);
  writeFileSync(`${OUT}/pool-${n}.json`, JSON.stringify({ pools, funnel, runs: runs.length })); console.log(n, runs.length, JSON.stringify(funnel));
} else {
  const parts = readdirSync(OUT).filter((f) => /^pool-\d+\.json$/.test(f)).map((f) => JSON.parse(readFileSync(`${OUT}/${f}`, 'utf8')));
  const all = parts.flatMap((p) => p.pools).sort((x, y) => x.run.localeCompare(y.run) || x.tick - y.tick), rows = { train: [], dev: [] }, why = {
    jump_at_falling: (b) => `He lands in ${b.extra.landsIn} tick${b.extra.landsIn === 1 ? "" : "s"} and the strike comes out in ${b.extra.strikeIn}: he is on the floor by then, and a lying body can't be hit.`,
    fixed_at_falling: (b) => `He lands in ${b.extra.landsIn} tick${b.extra.landsIn === 1 ? "" : "s"} and the move first hits in ${b.extra.strikeIn}. It can't be stopped, and its last hit is over before he gets up.`,
    drain_stop: (b) => (b.extra.reason === 'on the floor' ? 'He lies on the floor and can\'t be hit, while the move keeps taking MP.' : 'The move runs one way and he is behind it, so it can\'t reach him, while it keeps taking MP.'),
    own_ball: () => 'The only ball in play is ours and he is not attacking, so there is nothing to block.' };
  const diff = (x, y, at) => (JSON.stringify(x) === JSON.stringify(y) ? [] : x && y && typeof x === 'object' && typeof y === 'object' && !Array.isArray(x) === !Array.isArray(y)
    ? [...new Set([...Object.keys(x), ...Object.keys(y)])].flatMap((k) => diff(x[k], y[k], Array.isArray(x) ? `${at}[${k}]` : `${at}.${k}`)) : [at]);
  const table = {};
  // Only the movement options check-data.py allows may be on one side alone: an attack missing there would be the lesson.
  const MOVES = new Set(['run_in', 'close_in', 'jump_back', 'line_up']);
  const sameMenu = (x, y) => [...Object.keys(x.options), ...Object.keys(y.options)].every((k) => MOVES.has(k) || (k in x.options && k in y.options));
  for (const sp of ['train', 'dev']) for (const fam of FAMILIES) {
    const ledger = createUseLedger(1), per = {}; let n = 0; const goods = all.filter((m) => m.sp === sp && m.fam === fam && m.side === 'A'), bads = all.filter((m) => m.sp === sp && m.fam === fam && m.side === 'B');
    const cap = Math.max(3, Math.ceil(TARGET[sp] / 5));
    for (const b of bads) { if (n >= TARGET[sp]) break; const cell = `${b.me} ${b.key} ${b.extra.reason ?? ''}`; if ((per[cell] ?? 0) >= cap) continue;
      const { partner, ...evidence } = b.extra;
      const g = partner ? { run: b.run, tick: b.tick, board: partner, extra: { standing_at: b.extra.gap, reach: b.extra.reach, edited: 'enemy standing' } } : goods.find((x) => x.me === b.me && x.foe === b.foe && x.key === b.key && ledger.canUse(momentKey(x)) && sameMenu(x.board, b.board));
      if (!g) continue; const shared = Object.keys(b.board.options).filter((k) => k in g.board.options); if (shared.length < 2) continue;
      if (!partner) ledger.claim(momentKey(g)); per[cell] = (per[cell] ?? 0) + 1; n++;
      rows[sp].push({ family: fam, id: `${fam}:${b.run}/${b.tick}`, run: b.run, names: { me: b.me, threats: [b.foe] }, ruled_out: [b.key], bad_side: 'B', ...(fam === 'own_ball' && { bad_only: true }), shared_options: shared, verification: 'saved moments, fall clock and frame chain',
        diff: [...diff(g.board.state, b.board.state, 'state'), ...shared.filter((k) => withoutSaid(g.board.options[k]) !== withoutSaid(b.board.options[k])).map((k) => `options.${k}`)].sort(), boards: boardRefs(g, b), evidence: { A: g.extra, B: evidence }, why: why[fam](b), A: g.board, B: b.board }); }
    table[`${fam} ${sp}`] = { pairs: n, A: goods.length, B: bads.length, by: JSON.stringify(per) };
  }
  for (const sp of ['train', 'dev']) writeFileSync(`${OUT}/flips-${sp}-timing.jsonl`, rows[sp].map((r) => `${JSON.stringify(r)}\n`).join(''));
  console.table(table);
}
