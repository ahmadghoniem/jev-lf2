// leap-airborne.mjs: the pairs of `leap_at_airborne` (L15, the owner 12-30: "you use the enemy examples towards us as a refernce doesn't need to be us
// who's doing the move"). The leap attack at an enemy in the air. It only RAISES the leap where it hits (`good_only`; the owner, 12-30, "agreed!" to "Teach
// only the good side: the leap after the heavy punch, on a standing enemy too, and at an enemy who jumped. Nothing about the many punch"). Board B, where
// the leap misses, is only what A is compared with: nothing is taught on it.
// Every logged tick is a source (tick-arena.mjs), ours or the computer's, whose fighter then becomes "me" (mirrored.mjs, `mirrored` in the evidence).
//
//   out of the heavy punch (`then_leap_attack`, Davis, frame 39 -> 290)
//     A: the punch knocked him up, standing or already in the air, and the leap out of it hit him in the log, or its replay on his logged way touches him.
//     B: he flips, is about to land or was not knocked up, and the leap missed in the log or its replay misses by SPARE.
//     The question is two ticks before the link opens, or one: where his new speed shows and the harness asks again (`linkAsk` in loop.mjs). The answer
//     comes 3 ticks later (319 of 397 real ones), so A also needs the replay to touch him when the leap starts that late.
//   Out of his many punch the leap hits nobody: that punch's last hit keeps every later one off the same enemy for 15 ticks, and the leap strikes 8-14
//   ticks after it (30 struck, 2 hit, both 15-16 ticks after; frame 280, vrest 15; scratch/final-1230/shadow/leapstrike.py).
//   from the ground (`special_leap_attack`, Davis and Deep) at an enemy who jumped by himself
//     A: the leap hit him in the log, or the replay touches him on his logged way and on the free fall of his jump, started 1 or 2 ticks after the answer.
//     B: it missed in the log, or is missed by SPARE on both, started 1 to 5 ticks after, and nearer or farther than the leap ever works: inside that span only his drift
//        decides, and the question doesn't show it.
//
// Left out: Deep's leap out of the ground slash (hits and misses at the same distance, height and landing time).
// The two boards of a pair share our stance, whether he faces us, the answer time, and where they can the enemy, the MP and HP; from the ground the distances
// also share their last two digits (F66), out of the punch they are within 10. A checking pair trains nothing and its games hold few moments, so there our stance and his
// facing may differ, and the punch distances by 20.
import { studentAsk } from './engine-targets.mjs';
import { tickArena, tickGame } from './tick-arena.mjs';
import { carriedPath, touches } from './carried-moves.mjs';
import { boardRefs } from './flip-partners.mjs';
import { framesFor, idFor } from '../src/lf2data/tables.mjs';
import { MP_MARGIN } from './pair-margins.mjs';

const LEAPS = { Davis: { entry: 290, strike: [293], damage: 50, mp: 25, links: [39] }, Deep: { entry: 266, strike: [269, 270, 271], damage: 78, mp: 75 } };
const SPARE = 25, INSIDE = 10, GRAVITY = 1.7, ANSWER = 3, BEFORE_LINK = [2, 1], KNOCKED_UP = 10;
const FAR = 400;   // the camera shows 527 ahead of the way we face, and he is always in front
// Against a flipping or landing enemy the live menu leaves these out; the trainer reads only the options both boards have.
// Only a dizzy enemy can be grabbed.
const HIDDEN = ['punch', 'special_dragon_punch', 'special_many_punch', 'grab'];
const TARGET = { train: { link: 30, Davis: 14, Deep: 12 }, dev: { link: 6, Davis: 4, Deep: 3 } }, PER_RUN = 2;

const sides = (mirror) => (mirror ? { me: (t) => t?.threats?.[0], him: (t) => t?.me } : { me: (t) => t?.me, him: (t) => t?.threats?.[0] });
const xOf = (t, f) => (f === t.me ? f.x : f.x ?? t.me.x + f.dx);

// Every leap moment of one game: { kind, works, run, tick, event, mirror, fighter, key, why, arena }.
export function leapMoments(run) {
  const game = tickGame(run), out = []; if (!game) return out;
  const T = game.ticks;
  for (const mirror of [false, true]) {
    const fighter = mirror ? game.foe : game.me, foe = mirror ? game.me : game.foe, L = LEAPS[fighter]; if (!L) continue;
    const { me, him } = sides(mirror), F = framesFor(idFor(fighter)), G = framesFor(idFor(foe));
    // His logged way, his height worked out as in the arena. Ticks on which that fails read null.
    const seen = new Map(), way = (k) => {
      if (!seen.has(k)) { const a = tickArena(game, k, ANSWER, { mirror }); seen.set(k, a && { id: a.threats[0].id, frame: G[a.threats[0].frame], dir: a.threats[0].facing === 'right' ? 1 : -1, x: a.threats[0].x, y: a.threats[0].y, z: a.threats[0].z }); }
      return seen.get(k);
    };
    const leap = (x, z, dir, hold = 0) => carriedPath(idFor(fighter), L.entry, { x, z, dir, hold, stageWidth: game.stage.stageWidth }).hitters;
    const push = (kind, works, i, event, why, stood = null) => {
      const arena = tickArena(game, i, ANSWER, { mirror });
      if (arena && arena.me.mp >= L.mp + MP_MARGIN && arena.threats[0].aligned && (kind === 'link' || arena.threats[0].infront) && arena.threats[0].gap <= FAR) {
        out.push({ kind, works, run, tick: T[i].tick, event, mirror, fighter, foe, key: kind === 'link' ? 'then_leap_attack' : 'special_leap_attack', why, stood, arena });
      }
    };
    let jump = 0;
    for (let i = 4; i < T.length - 30; i++) {
      const f = me(T[i]), e = him(T[i]); if (!f || !e || !G[e.frame] || !F[f.frame]) continue;
      if (L.links?.includes(f.frame) && me(T[i - 1])?.frame !== f.frame) {
        // Two ticks before, or one while he still hangs in the pause of the hit.
        const found = BEFORE_LINK.map((n) => ({ late: ANSWER - n, b: i - n, a: tickArena(game, i - n, ANSWER, { mirror }) })).find((q) => q.a && (q.a.threats[0].doing !== 'falling' || landing(q.a.threats[0]) != null));
        if (!found) continue;
        const { a, b, late: wait } = found, fresh = a.threats[0].doing === 'falling' && landing(a.threats[0]) >= KNOCKED_UP;
        const landed = [7, 6, 5, 4, 3, 2, 1].map((n) => i - n).find((k) => him(T[k - 1])?.hp - him(T[k])?.hp >= 20);
        const stood = landed != null && G[him(T[landed - 1]).frame]?.state !== 12;
        const start = [0, 1, 2, 3].find((k) => me(T[i + k])?.frame === L.entry);
        if (start != null) {
          const struck = [...Array(9).keys()].find((k) => L.strike.includes(me(T[i + start + k])?.frame)); if (struck == null) continue;
          let hit = false;
          for (let k = i + start + struck; k < i + start + struck + 6; k++) if (him(T[k - 1]) && him(T[k]) && him(T[k - 1]).hp - him(T[k]).hp >= L.damage * 0.6) hit = true;
          const dir = f.facing === 'right' ? 1 : -1;
          // His fall from the punch, at the tick the answer lets it start: place as logged up to the hit, height by his speed.
          const h0 = a.threats[0], later = (n) => { const k = i + wait + 1 + n, q = T[Math.min(k, i + start + struck - 1)], y = fallen(h0, k - b);
            return y != null && him(q) ? { id: h0.id, frame: G[him(q).frame], dir: him(q).facing === 'right' ? 1 : -1, x: xOf(q, him(q)), y, z: 0 } : null; };
          if (hit && !touches(leap(xOf(T[i + start], me(T[i + start])), 0, dir), later).length) { out.late = (out.late ?? 0) + 1; continue; }
          if (hit === fresh) push('link', hit, b, `link${i}`, hit ? 'it hit him in the log' : 'it missed him in the log', stood);
        } else if (fresh) {
          // Knocked up and no leap followed (our own Davis never tried it): the replay on his logged way, from when the answer comes.
          const x = xOf(T[i], f), dir = f.facing === 'right' ? 1 : -1;
          if ([wait, wait + 1].every((late) => touches(leap(x, 0, dir), (n) => { const w = way(i + late + n); return w && { ...w, z: 0 }; }).length)) push('link', true, b, `link${i}`, 'its replay touches him on his logged way', stood);
        } else {
          const x = xOf(T[i], f), dir = f.facing === 'right' ? 1 : -1; let never = true;
          for (const late of [0, 1, 2]) for (const hold of [0, 1]) {
            const h = leap(x, 0, dir, hold);
            if (never && touches(h, (n) => { const w = way(i + late + n); return w && { ...w, z: 0 }; }, SPARE).length) never = false;
            if (!strikesSeen(h, L, (n) => way(i + late + n))) never = false;
          }
          if (never) push('link', false, b, `link${i}`, `its replay on his logged way misses by ${SPARE}`);
        }
        continue;
      }
      if (G[e.frame].state !== 4) { jump = i; continue; }
      if (![0, 1].includes(F[f.frame].state)) continue;
      const a = tickArena(game, i, ANSWER, { mirror }); if (!a) continue;
      const him0 = a.threats[0], w0 = way(i - 1); if (!(him0.y < 0) || !Number.isFinite(him0.vy) || !w0) continue;
      // A leap the log shows, started a tick after the answer would come.
      const went = i + ANSWER + 1, struck = me(T[went])?.frame === L.entry && [...Array(9).keys()].find((k) => L.strike.includes(me(T[went + k])?.frame));
      if (Number.isInteger(struck) && me(T[went - 1])?.frame !== L.entry) {
        let hit = false; for (let k = went + struck; k < went + struck + 6; k++) if (him(T[k - 1]) && him(T[k]) && him(T[k - 1]).hp - him(T[k]).hp >= L.damage * 0.6) hit = true;
        push('jump', hit, i, `jump${jump}`, hit ? 'it hit him in the log' : 'it missed him in the log'); continue;
      }
      const vx = him0.x - w0.x, fall = []; for (let y = him0.y, v = him0.vy; y < 0 && fall.length < 60; v += GRAVITY) { fall.push(y); y += v; }
      const dir = Math.sign(him0.x - a.me.x) || 1, dz = him0.z;
      const free = (n) => { const up = n < fall.length; return { id: him0.id, frame: up ? G[him0.frame] : G[0], dir: him0.facing === 'right' ? 1 : -1, x: him0.x + vx * Math.min(n, fall.length), y: up ? fall[n] : 0, z: dz }; };
      let never = true, always = true;
      for (const after of [1, 2, 3, 4, 5]) for (const shift of [-10, 0, 10]) {
        if (!never && !always) break;
        const s = ANSWER + after;
        for (const hold of [0, 1]) if (never) {
          const h = leap(a.me.x + shift, a.me.z, dir, hold), level = (g) => (n) => { const p = g(n); return p && { ...p, z: a.me.z }; };
          never = strikesSeen(h, L, (n) => way(i + s + n)) && [free, (n) => way(i + n)].every((g) => !touches(h, (n) => level(g)(s + n), SPARE).length);
        }
        if (always && after <= 2 && !shift) { const h = leap(a.me.x, a.me.z, dir); always = [free, (n) => way(i + n)].every((g) => touches(h, (n) => g(s + n), -INSIDE).length > 0); }
      }
      if (never || always) push('jump', !never, i, `jump${jump}`, never ? `its replay misses by ${SPARE} on his logged way and on the fall of his jump` : 'its replay touches him on his logged way and on the fall of his jump');
    }
  }
  return out;
}
// He is in the log on every tick the leap's hit boxes are out.
function strikesSeen(hitters, L, way) {
  const out = hitters.filter((h) => h.frame.itr?.some((b) => b.kind === 0 && b.injury > 0));
  return out.length > 0 && out.every((h) => way(h.tick));
}
// The height of a falling body n ticks on, or null once it is on the floor.
function fallen(t, n) { let y = t.y, v = t.vy; for (let k = 0; k < n; k++) { y += v; v += GRAVITY; if (y >= 0 && v > 0) return null; } return y; }
// Ticks until a falling body is on the floor, by his height and speed.
function landing(t) { let y = t.y, v = t.vy, n = 0; if (!Number.isFinite(v) || (y === 0 && v === 0)) return null; if (y === 0 && v > 0) return null; do { y += v; v += GRAVITY; n++; } while (y < 0 && n < 60); return n; }

export function leapPairs(moments, splitName, { audit, diffOf, claimed }) {
  const dev = splitName === 'dev', rows = [], perRun = new Map(), event = (m) => `${m.run}:${m.mirror}:${m.event}`, spent = new Set(), funnel = {};
  const count = (k) => { funnel[k] = (funnel[k] ?? 0) + 1; };
  const free = (m) => !spent.has(event(m)) && !claimed.has(`${m.run}/${m.tick}`) && (perRun.get(m.run) ?? 0) < (dev ? 3 : PER_RUN);
  const ask = (m) => (m.ask ??= studentAsk({ run: m.run, fighter: m.fighter }, { tick: m.mirror ? null : m.tick, arena: m.arena }) ?? {});
  const gap = (m) => m.arena.threats[0].gap, faces = (m) => m.arena.me.facing !== m.arena.threats[0].facing;
  const tens = (a, b) => { const x = Math.round(a) % 100, y = Math.round(b) % 100; return Math.floor(x / 10) === Math.floor(y / 10) && Math.abs(x - y) <= 2; };
  for (const [part, n] of Object.entries(TARGET[splitName])) {
    const pool = moments.filter((m) => (part === 'link' ? m.kind === 'link' : m.kind === 'jump' && m.fighter === part));
    const works = pool.filter((m) => m.works), at = works.map(gap).sort((a, b) => a - b);
    const lo = at[Math.floor(at.length * 0.05)] - SPARE, hi = at[Math.ceil(at.length * 0.95) - 1] + SPARE;
    const fails = pool.filter((m) => !m.works && (m.kind === 'link' || gap(m) < lo || gap(m) > hi));
    count(`${part}: works ${new Set(works.map(event)).size} events, fails ${new Set(fails.map(event)).size}`); if (part !== 'link') count(`${part}: works at ${Math.round(lo + SPARE)}-${Math.round(hi - SPARE)}`);
    const seen = new Map(), times = (k) => seen.get(k) ?? 0, sort = (m) => (m.kind === 'link' ? m.arena.threats[0].doing : gap(m) < lo ? 'near' : 'far');
    const from = (A) => (A.stood == null ? 'A' : A.stood ? 'A stood' : 'A in the air');
    let made = 0;
    while (made < n) {
      const bads = fails.filter((m) => free(m) && !m.dead).sort((a, b) => times(sort(a)) - times(sort(b)) || times(a.foe) - times(b.foe) || a.run.localeCompare(b.run) || a.tick - b.tick);
      let pair = null;
      for (const B of bads) {
        // Half of the link's good boards at an enemy who stood.
        const like = (A) => (part === 'link' && times(from(A)) * 2 > made) * 4 + (A.foe !== B.foe) * 2 + (Math.abs(A.arena.me.mp - B.arena.me.mp) > 100) + (Math.abs(A.arena.me.hp - B.arena.me.hp) > 150) + times(`A ${A.foe}`) / 4;
        const goods = works.filter((A) => free(A) && A.run !== B.run && (dev || (faces(A) === faces(B) && stance(A) === stance(B)))
          && (part === 'link' ? Math.abs(gap(A) - gap(B)) <= (dev ? 20 : 10) : tens(gap(A), gap(B)))).sort((x, y) => like(x) - like(y));
        for (const A of goods.slice(0, 20)) {
          const a = ask(A), b = ask(B);
          if (!a.options || !b.options) { count(`${part}: not rendered`); continue; }
          if (a.state.threats[0].on_screen === false || b.state.threats[0].on_screen === false) { count(`${part}: off camera`); continue; }
          const chk = audit(A.key, a, b, part === 'link' ? HIDDEN : []); if (!chk.ok) { count(`${part}: ${chk.reason}`); continue; }
          pair = { A, B, a, b, chk }; break;
        }
        if (pair) break; B.dead = true;
      }
      if (!pair) break;
      const { A, B, a, b, chk } = pair, side = (q) => ({ state: q.state, instructions: q.instructions, options: q.options }), told = (m) => ({ run: m.run, tick: m.tick, mirrored: m.mirror, proof: m.why, distance: Math.round(gap(m)), he: m.arena.threats[0].doing, up: Math.round(-m.arena.threats[0].y), ...(m.works && m.stood != null && { stood: m.stood }) });
      rows.push({ family: 'leap_at_airborne', variant: part === 'link' ? 'out_of_a_strike' : 'from_the_ground', id: `${B.run}/${B.tick}`, run: B.run, names: { me: B.fighter, threats: [B.foe] },
        tested_move: B.key, ruled_out: [B.key], bad_side: 'B', good_only: true, verification: 'game log and frame_replay', shared_options: chk.shared, option_name_diff: chk.nameDiff, boards: boardRefs(A, B),
        evidence: { A: told(A), B: told(B) },
        why: `A: ${A.why}${A.mirror ? ' (the computer\'s own leap at us, seen from its side)' : ''}. B: ${B.why}${B.mirror ? ' (seen from the computer\'s side)' : ''}.`, A: side(a), B: side(b), diff: diffOf(a, b) });
      for (const m of [A, B]) { spent.add(event(m)); claimed.add(`${m.run}/${m.tick}`); perRun.set(m.run, (perRun.get(m.run) ?? 0) + 1); }
      for (const k of [sort(B), B.foe, from(A), `A ${A.foe}`]) seen.set(k, times(k) + 1);
      made++;
    }
    count(`${part}: pairs ${made}`);
  }
  return { rows, funnel };
}
const stance = (m) => framesFor(m.arena.me.id)[m.arena.me.frame].state;
