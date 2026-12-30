// build-flips-offscreen.mjs: what `on_screen: false` means, and John's own force field in front of him (both 12-26).
//
//   offscreen_no_attack  Every attack, flying shots included, and running away are lowered while the enemy's whole body is off
//                        the camera (`bad_only`: on it they are left as they are). The owner: attacks down with no exception.
//   offscreen_close_in   Walking or running to him is raised there (`good_only`: on the camera it is left alone).
//                        Both are one saved moment shown twice; the line is the only thing that differs (council
//                        lf2-final-data, "same moment twice"), at 380-520 away, which the game's camera allows both on and off it.
//   own_field_shot       John's own field stands in front of him on his row: it turns his energy blast and his energy disk back
//                        (engine-proofs F1), so both are lowered. The other board is the same moment without the field.
//   own_field_spot       John's own field already stands where a new one would form: 51 ahead of him, and a field never moves (object
//                        200, frames 60-65). Lowers casting another, raises nothing (`bad_only`). The other board is the same moment
//                        without the field. It has 60 or more of its 167 ticks left, nothing is coming, and in the saved game nothing
//                        touched it while the new one would have formed. The push that opens the cast (2 hits of 20) misses too: the
//                        enemy is out of its reach, or on the floor until it is over. So a second one had nothing to do (the owner,
//                        12-26: "having two force fields at the same exact place is just bad practice"). A field elsewhere: no pair.
//
// Only saved moments with a known camera (training/camera.mjs) and nothing dangerous in play.
// Run: node training/build-flips-offscreen.mjs --out <dir> [--split training/split-final.json]
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { studentAsk } from './engine-targets.mjs';
import { savedArena } from './history.mjs';
import { keptOut, overnight, runOrder } from './kept-out.mjs';
import { boardRefs } from './flip-partners.mjs';
import { profileFor, framesFor } from '../src/lf2data/tables.mjs';
import { contactReach } from '../src/lf2data/frames.mjs';
import { doing } from '../src/state/arena.mjs';
import { TAUGHT } from '../src/state/student.mjs';

const arg = (k, d = null) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const OUT = arg('out') ?? process.env.BUILD_DIR; if (!OUT) throw new Error('--out <dir> is required');
const split = JSON.parse(readFileSync(arg('split', 'training/split-final.json'), 'utf8')), VAL = new Set(split.val), KEPT_OUT = keptOut(split);
// Per fighter. MP shares follow where he shoots off the camera (F62): mostly with 200 MP or more.
const PER = { offscreen_no_attack: { train: 8, dev: 2 }, offscreen_close_in: { train: 6, dev: 2 }, own_field_shot: { train: 12, dev: 6 }, own_field_spot: { train: 20, dev: 8 } };
const MP_SHARE = [[0, 0.25], [100, 0.25], [200, 0.5]];
const PER_RUN = 2, PER_RUN_SPOT = 3, GAP = 30, NEAR = 380, FAR = 520, FIELD = 200, SPOT = 20, SPOT_LEFT = 60, PUSH_SPARE = 25;
// Ticks from the question until the push that opens a new cast is over (its last hit comes 11 ticks in) and until the new field stands,
// from a stance he can cast from at once, and later while the first cast still plays, where most second casts are picked.
const CAST_OVER = { push: 20, field: 30 }, CASTING_OVER = { push: 34, field: 44 };
const CALM = new Set(['neutral', 'walking', 'running']), CLOSER = ['close_distance', 'close_in', 'run_in'];
const label = (m) => (m.name ?? '').replace(/[^a-z0-9_]+/gi, '_');
const isAttack = (profile, key) => {
  if (['punch', 'shoot', 'super_punch', 'run_attack', 'dash_attack', 'jump_attack'].includes(key)) return true;
  const m = key.startsWith('special_') && profile.moves.find((x) => x.category === 'special' && `special_${label(x)}` === key);
  return !!m && (m.kind === 'melee' || m.kind === 'ranged');
};
const mpBand = (mp) => (mp >= 200 ? 200 : mp >= 100 ? 100 : 0);
const rows = { train: [], dev: [] }, kept = {}, funnel = {}, count = (k) => { funnel[k] = (funnel[k] ?? 0) + 1; };
const ourField = (e) => e.id === FIELD && framesFor(FIELD)?.[e.frame]?.itr?.some((i) => i.kind === 9);
const board = (q) => ({ state: q.state, instructions: q.instructions, options: q.options });
// Every sight of our fields in a saved game, from its questions and its tick log (which lists our own balls only since mid-December).
const fieldsOf = (run) => ['judgements', 'ticks'].flatMap((file) => readFileSync(`runs/${run}/${file}.jsonl`, 'utf8').split('\n').flatMap((l) => {
  try { const r = JSON.parse(l); return (r.arena?.ownEnergy ?? r.energy ?? []).filter(ourField).map((e) => ({ tick: r.tick, slot: e.slot, x: e.x, hp: e.hp })); } catch { return []; } }));
// Does the push that opens the cast miss him on every tick it could be out, where the saved game had him: out of its reach by 25 or
// more, behind John, or without a body box (on the floor)?
function pushMisses(run, tick, me, foe, reach, over) {
  const dir = me.facing === 'right' ? 1 : -1, seen = readFileSync(`runs/${run}/ticks.jsonl`, 'utf8').split('\n').flatMap((l) => { try { const t = JSON.parse(l); return t.tick >= tick && t.tick <= tick + over ? [t] : []; } catch { return []; } });
  return seen.length > over - 2 && seen.every((t) => {
    const him = t.threats?.[0], ahead = him && ((him.x ?? t.me.x + him.dx) - me.x) * dir;
    return him && (ahead > reach + PUSH_SPARE || ahead < -2 * PUSH_SPARE || framesFor(foe.id)?.[him.frame]?.bdy?.length === 0);
  });
}
// Is this same field seen again `after` ticks later or more, in place and down only the 3 HP a tick it loses by itself?
const stands = (seen, tick, field, after) => seen.some((e) => e.tick >= tick + after && e.slot === field.slot && e.x === field.x && Math.abs(field.hp - 3 * (e.tick - tick) - e.hp) <= 6);

for (const run of runOrder(readdirSync('runs').filter((d) => /^2026-/.test(d) && !KEPT_OUT.has(d)))) {
  if (!existsSync(`runs/${run}/manifest.json`) || !existsSync(`runs/${run}/judgements.jsonl`)) continue;
  let meta; try { meta = JSON.parse(readFileSync(`runs/${run}/manifest.json`, 'utf8')); } catch { continue; }
  if (!meta.endedAt || meta.policy === 'force' || meta.difficulty !== 'crazy' || meta.character === meta.vs || !TAUGHT.has(meta.character) || !TAUGHT.has(meta.vs)) continue;
  const sp = VAL.has(run) ? 'dev' : 'train', who = meta.character, profile = profileFor(who);
  const open = (fam, cell, most) => (kept[`${fam} ${sp} ${cell}`] ?? 0) < most;
  const fams = Object.keys(PER).filter((f) => who === 'John' || !f.startsWith('own_field'))
    .filter((f) => open(f, who, PER[f][sp]));
  if (!fams.length) continue;
  const taken = [], inRun = {}; let fieldsSeen = null;
  for (const line of readFileSync(`runs/${run}/judgements.jsonl`, 'utf8').split('\n')) {
    if (!line) continue;
    let j; try { j = JSON.parse(line); } catch { continue; }
    const foe0 = j.arena?.threats?.[0], me0 = j.arena?.me;
    if (!me0 || j.arena.threats.length !== 1 || me0.name !== who || foe0.name !== meta.vs || !(me0.hp > 0) || !(foe0.hp > 0) || j.arena.held) continue;
    if (taken.some((t) => Math.abs(t - j.tick) < GAP) || !(CALM.has(doing(me0)) || (who === 'John' && ['casting', 'blocking'].includes(doing(me0))))) continue;
    const onFeet = CALM.has(doing(me0));
    const far = Math.abs(foe0.x - me0.x), farEnough = far >= NEAR && far <= FAR;
    const own = who === 'John' && (j.arena.ownEnergy ?? []).some(ourField);
    if (!farEnough && !own) continue;
    const a = savedArena(run, j.arena, j.tick), foe = a.threats[0], me = a.me;
    const put = (fam, A, B, ruled, extra) => {
      if (!open(fam, who, PER[fam][sp]) || (inRun[fam] ?? 0) >= (fam === 'own_field_spot' ? PER_RUN_SPOT : PER_RUN)) return false;
      kept[`${fam} ${sp} ${who}`] = (kept[`${fam} ${sp} ${who}`] ?? 0) + 1; inRun[fam] = (inRun[fam] ?? 0) + 1; taken.push(j.tick);
      rows[sp].push({ family: fam, id: `${run}/${j.tick}`, run, names: { me: who, threats: [foe.name] }, ruled_out: ruled, bad_side: 'B',
        verification: 'saved moment', boards: boardRefs({ run, tick: j.tick }, { run, tick: j.tick }), ...extra, A: board(A), B: board(B) });
      return true;
    };
    const render = (arena) => studentAsk({ run, fighter: who }, { tick: null, arena: structuredClone(arena) });
    const withoutField = () => render({ ...a, ownEnergy: a.ownEnergy.filter((e) => !ourField(e)), walls: (a.walls ?? []).filter((w) => w.id !== FIELD) });
    const ours = own ? a.ownEnergy.filter(ourField) : [];
    if (ours.length === 1 && fams.includes('own_field_spot') && foe.onScreen !== false) {
      const f = ours[0], dir = me.facing === 'right' ? 1 : -1, off = (f.x - me.x) * dir - profile.moves.find((m) => m.shield).shield.ahead;
      if (Math.abs(off) <= SPOT && Math.abs(f.z - me.z) <= 8 && (f.hp ?? 0) >= 3 * SPOT_LEFT && !['attacking', 'winding_up_attack', 'shooting', 'casting', 'throwing'].includes(doing(foe))) {
        const B = render(a), A = withoutField(), key = Object.keys(B?.options ?? {}).find((k) => /energy_shield/.test(k));
        const over = doing(me) === 'casting' ? CASTING_OVER : CAST_OVER;
        // Any MP that pays for it: the pair does not test the price, and it is the same on both boards.
        if (!key || me.mp < 105) count('field spot: not offered or no MP');
        else if (!A || JSON.stringify(A.options) !== JSON.stringify(B.options) || !B.state.own_objects?.length || A.state.own_objects?.length) count('field spot: another difference');
        else if (B.state.danger?.length || B.state.own_projectiles?.length) count('field spot: a shot in play');
        else if (!pushMisses(run, j.tick, me, foe, contactReach(profile.moves.find((m) => m.shield)), over.push)) count('field spot: the push could hit him');
        else if (!stands(fieldsSeen ??= fieldsOf(run), j.tick, f, over.field)) count('field spot: it was touched');
        else if (put('own_field_spot', A, B, [key], { bad_only: true, diff: ['state.own_objects'], evidence: { from_spot: Math.round(off), ticks_left: Math.ceil(f.hp / 3), enemy: Math.round(foe.gap), enemy_doing: doing(foe) },
          why: 'His own field already stands where the new one would form, with time left and nothing coming, so a second one adds nothing.' })) continue;
      }
    }
    if (!onFeet) continue;
    if (own && fams.includes('own_field_shot')) {
      // One field, 30-100 ahead (he shoots into his own field from there, not from far: 15 of 296 against 2 of 219), and the enemy on
      // his row and clearly behind it: he lines up before he shoots, and from another row the shot can pass the field (the owner, 12-27).
      // Nearly all sit at 51, where the cast puts it: no saved moment at 60-100 passes these checks (F65).
      const dir = Math.sign(foe.x - me.x), ahead = (e) => Math.abs(e.x - me.x);
      const f = ours.length === 1 && Math.sign(ours[0].x - me.x) === dir && ahead(ours[0]) >= 30 && ahead(ours[0]) <= 100 && ahead(ours[0]) + 40 <= ahead(foe)
        && Math.abs(ours[0].z - me.z) < 9 && Math.abs(foe.z - me.z) <= 17 && (ours[0].hp ?? 0) > 90 ? ours[0] : null;
      if (f && foe.onScreen !== false && !(a.energy ?? []).some((e) => e.hostile) && !(a.items ?? []).some((e) => e.hostile && e.inFlight)) {
        const B = render(a), A = withoutField();
        const ruled = ['special_energy_blast', 'special_energy_disk'].filter((k) => B?.options?.[k] && k in (A?.options ?? {}));
        const same = A && B && JSON.stringify(A.options) === JSON.stringify(B.options) && B.state.own_objects?.length && !A.state.own_objects?.length;
        if (!ruled.length || me.mp < 75) count('own field: not offered or no MP');
        else if (!same) count('own field: another difference');
        else if (put('own_field_shot', A, B, ruled, { bad_only: true, diff: ['state.own_objects'], evidence: { field_ahead: Math.round(Math.abs(f.x - me.x)), field_hp: f.hp, enemy: Math.round(foe.gap) },
          why: 'His own field stands in front of him on his row and sends his energy blast and energy disk back, so the enemy is never reached (engine-proofs F1).' })) continue;
      }
    }
    if (!farEnough || foe.onScreen !== false) continue;
    count('off camera at 380-520');
    if (['knocked_down', 'falling'].includes(doing(foe)) || (a.walls ?? []).some((w) => w.field)) { count('off camera: down, or a field in play'); continue; }
    const off = render({ ...a, threats: [{ ...foe, onScreen: false }] }), on = render({ ...a, threats: [{ ...foe, onScreen: true }] });
    if (!off?.options || !on?.options) continue;
    if (off.state.danger?.length || off.state.threats[0].on_screen !== false) { count('off camera: danger'); continue; }
    if (JSON.stringify(off.options) !== JSON.stringify(on.options) || off.instructions !== on.instructions) { count('off camera: the menu differs'); continue; }
    const band = mpBand(me.mp), share = MP_SHARE.find(([lo]) => lo === band)[1];
    const names = Object.keys(off.options), attacks = names.filter((k) => isAttack(profile, k)), closer = names.filter((k) => CLOSER.includes(k));
    const room = (fam) => fams.includes(fam) && open(fam, `${who} ${band}`, Math.max(1, Math.round(PER[fam][sp] * share)));
    const extra = { diff: ['state.threats[0].on_screen'], evidence: { distance: Math.round(far), mp: Math.round(me.mp), overnight: overnight(run) } };
    const order = (kept[`offscreen_close_in ${sp} ${who}`] ?? 0) / PER.offscreen_close_in[sp] < (kept[`offscreen_no_attack ${sp} ${who}`] ?? 0) / PER.offscreen_no_attack[sp]
      ? ['offscreen_close_in', 'offscreen_no_attack'] : ['offscreen_no_attack', 'offscreen_close_in'];
    for (const fam of order) {
      if (!room(fam)) continue;
      const ok = fam === 'offscreen_no_attack'
        ? attacks.length > 0 && put(fam, on, off, [...attacks, ...(names.includes('run_out') ? ['run_out'] : [])], { ...extra, bad_only: true,
          why: 'His whole body is off the camera: the owner rules out attacking or running away there.' })
        : closer.length > 0 && put(fam, off, on, closer, { ...extra, good_only: true, why: 'His whole body is off the camera: close in.' });
      if (ok) { kept[`${fam} ${sp} ${who} ${band}`] = (kept[`${fam} ${sp} ${who} ${band}`] ?? 0) + 1; break; }
    }
  }
}
mkdirSync(OUT, { recursive: true });
for (const s of ['train', 'dev']) writeFileSync(`${OUT}/flips-${s}-offscreen.jsonl`, rows[s].map((r) => `${JSON.stringify(r)}\n`).join(''));
const table = {};
for (const s of ['train', 'dev']) for (const r of rows[s]) { const t = table[`${r.family} ${s}`] ??= { pairs: 0, games: new Set(), overnight: 0 }; t.pairs++; t.games.add(r.run); t.overnight += overnight(r.run); }
for (const t of Object.values(table)) t.games = t.games.size;
console.table(table); console.log(JSON.stringify(funnel), JSON.stringify(Object.fromEntries(Object.entries(kept).filter(([k]) => k.split(' ').length === 3))));
