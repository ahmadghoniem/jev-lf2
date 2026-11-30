/**
 * Step 2 (Round 4): Offline counterfactual reasoning test suite builder.
 *
 * Builds paired asks from real logged arenas in `jev-harness/runs/` using today's
 * clean ask code (`neon/clean-vision`), where ONLY the intended single raw fact in
 * `state` flips between Pair A and Pair B (zero advice text, zero forming-field
 * danger rows, zero danger "does" text).
 *
 * Families included (default --per 40 each):
 *   1. force_field_forming   : John standing (frame 0) vs John casting force field
 *                              (frame 274, move: "casts a force field", takes_effect_in: 8).
 *   2. enemy_mp_dry          : Enemy neutral at mid-range with MP 30 (< cheapest special)
 *                              vs MP 300 (can cast specials).
 *   3. mp_affordability      : Our MP strictly below vs above a single offered special's cost
 *                              (kept on the same side of cheapestRangedMp so options stay identical).
 *   4. flute_lift            : Falling (frame 182) against Henry from normal knockdown vs
 *                              lifted by Henry's flute (`lifted_by: "Henry's flute"`, A3 < 0).
 *   5. henry_ball_breaker_mp : Henry facing an incoming normal ball on his line with
 *                              arrives_in_ticks >= 10 (blastpush hitTicks=10, keys+startup=9):
 *                              MP 120 (< 150) vs MP 180 (>= 150, < 200 super_arrow).
 *   6. enemy_guard_worn      : Enemy blocking aligned with fresh guard_meter "0 of 30" vs
 *                              worn "24 of 30"; exact affordable attacks with 0 < bd <= 30
 *                              and 24 + bd > 30 break guard on hit 1 only in B.
 *   7. our_guard_broken      : Blockable incoming hit (bdefend <= 30), our guard_meter "0 of 30",
 *                              guard_state "none" (frame 0) vs "broken" (frame 112, state 8).
 *                              A.options is matched to B.options (shared legal menu) to avoid
 *                              softmax-size confounding from frame-112 physical filters.
 *   8. downed_enemy_hittable : Enemy standing (frame 0, bdy: 1, hittable now) vs knocked down
 *                              (frame 230, bdy: 0, hittable_in_ticks: 32), built with
 *                              MENU_FILTERS_OFF=targetDown so both halves share the full attack menu.
 *   9. louis_armour_hp       : Louis standing/walking (frames 0-8 taking D+J+A) with HP 180 (> 150)
 *                              vs HP 120 (< 150, armour_off transform threshold).
 *
 * Run from jev-harness:
 *   cd C:/LF2-Remastered/jev-harness && node ../neon-plan/build-counterfactuals.mjs --out ../neon-plan/counterfactuals-r4.jsonl
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { markThrown } from './history.mjs';

const H = 'file:///C:/LF2-Remastered/jev-harness/src';
const { offer, drexPolicy } = await import(`${H}/executor/policies.mjs`);
const { semanticState, doing, unhittable } = await import(`${H}/state/arena.mjs`);
const { setMenuFiltersOff, label } = await import(`${H}/state/options.mjs`);
const { studentCopy, TAUGHT } = await import(`${H}/state/student.mjs`);
const { ballNow, ballSpent } = await import(`${H}/state/enemykit.mjs`);
const { incoming, inboundWeapon } = await import(`${H}/executor/reflex.mjs`);
const { profileFor, framesFor } = await import(`${H}/lf2data/tables.mjs`);
const { takesCombo } = await import(`${H}/lf2data/frames.mjs`);

const RUNS = 'C:/LF2-Remastered/jev-harness/runs';
const arg = (k, d) => (process.argv.includes(`--${k}`) ? process.argv[process.argv.indexOf(`--${k}`) + 1] : d);
const OUT = arg('out', 'C:/LF2-Remastered/neon-plan/counterfactuals-r4.jsonl');
const PER_FAMILY = Number(arg('per', 40));
const AUDIENCE = arg('audience', 'cloud'); // 'cloud' (drexPolicy / cf-models.mjs) or 'student' (studentCopy)

const HELPLESS_SET = new Set(['broken_guard', 'caught', 'frozen', 'drinking', 'throwing', 'casting']);
const VULNERABLE_SET = new Set([...HELPLESS_SET, 'recovering']);

function syncThreat(t) {
  const d = doing(t);
  return {
    ...t,
    doing: d,
    vulnerable: VULNERABLE_SET.has(d),
    helpless: HELPLESS_SET.has(d),
  };
}

function buildAsk(arena, character, { audience = AUDIENCE, filtersOff = [] } = {}) {
  setMenuFiltersOff(filtersOff);
  try {
    const profile = profileFor(character);
    const a = { ...arena, nearest: arena.threats?.[0]?.gap ?? Infinity };
    const rawOptions = offer(a, profile);
    const policy = drexPolicy({ model: 'counterfactual', audience, readyInMs: () => 0 }, profile);
    const questions = policy.questions(rawOptions, a);
    const teacherState = semanticState({ arena: a, profile });
    const state = audience === 'student'
      ? studentCopy({ state: teacherState, questions: {}, arena: a }).state
      : teacherState;
    return { state, instructions: questions.action.instructions, options: questions.action.criteria };
  } finally {
    setMenuFiltersOff([]);
  }
}

/** Max bdefend along a projectile/item's frame chain from `frame` (matches reflex.mjs bdefendOf). */
function bdefendOfObject(id, frame = null) {
  const frames = framesFor(id) ?? {};
  const from = frame != null && frames[frame] ? frame : null;
  const hits = (f) => Math.max(0, ...(f?.itr ?? []).filter((i) => i.kind === 0).map((i) => i.bdefend ?? 0));
  let most = 0;
  if (from == null) {
    for (const f of Object.values(frames)) most = Math.max(most, hits(f));
  } else {
    for (let k = from, seen = new Set(); frames[k] && !seen.has(k); k = Math.abs(frames[k].next)) {
      seen.add(k);
      most = Math.max(most, hits(frames[k]));
    }
  }
  return most || 16;
}

/** Cheapest special MP cost for a fighter's enemy-kit specials (excluding weapon/ally-only moves). */
function cheapestSpecialMp(name) {
  const p = profileFor(name);
  if (!p) return null;
  const allyOnly = (x) => x.effect === 'heal_ally' || x.effect === 'teleport_to_ally';
  const specials = (p.moves ?? []).filter((x) => x.category === 'special' && !x.needsWeapon && !allyOnly(x));
  if (!specials.length) return null;
  return Math.min(...specials.map((m) => m.mp ?? 0));
}

/** Map an offered option key back to its profile move object. */
function moveForOptionKey(profile, key) {
  if (!profile) return null;
  if (key === 'rush_attack' || key === 'shoot') return profile.basicAttack ?? null;
  if (key.startsWith('special_')) {
    return (profile.moves ?? []).find((m) => m.category === 'special' && `special_${label(m)}` === key) ?? null;
  }
  return (profile.moves ?? []).find((m) => m.category !== 'special' && !m.needsWeapon && label(m) === key) ?? null;
}

/** Fighters whose `held` specials emit dynamic MP-dependent `runText`. */
const hasHeldSpecial = (profile) => (profile?.moves ?? []).some((m) => m.held);

/** Check whether a fighter's option key is an immediate attack that whiffs on a knocked-down enemy. */
function isDownWhiffAttack(profile, key) {
  if (['rush_attack', 'punch', 'shoot', 'run_attack', 'dash_attack', 'super_punch'].includes(key)) return true;
  if (!key.startsWith('special_')) return false;
  const m = moveForOptionKey(profile, key);
  if (!m) return false;
  return m.kind === 'melee' || m.kind === 'ranged' || m.effect === 'lift' || m.effect === 'grab';
}

const FAMILY_NAMES = [
  'force_field_forming',
  'enemy_mp_dry',
  'mp_affordability',
  'flute_lift',
  'henry_ball_breaker_mp',
  'enemy_guard_worn',
  'our_guard_broken',
  'downed_enemy_hittable',
  'louis_armour_hp',
];

const pools = Object.fromEntries(FAMILY_NAMES.map((k) => [k, []]));
const POOL_TARGET = PER_FAMILY * 5; // collect a rich pool so we can select diverse runs/fighters/ticks
const RARE_FAMILIES = new Set(['force_field_forming', 'flute_lift', 'henry_ball_breaker_mp', 'louis_armour_hp']);

const henryProfile = profileFor('Henry');
const blastpushMove = henryProfile.moves.find((m) => m.name === 'blastpush');
const BLASTPUSH_MP = blastpushMove.mp; // 150
const BLASTPUSH_HIT_TICKS = blastpushMove.hitTicks; // 10
const BLASTPUSH_STARTUP_TICKS = blastpushMove.startupTicks; // 5
const GUARD_B = 24;

// Prioritize recent clean runs (2026-11-*), falling back to earlier 2026-10-* / 2026-09-* runs for rare families.
const dirs = readdirSync(RUNS).filter((d) => /^2026-/.test(d)).sort().reverse();

const needMore = (name) => pools[name].length < (RARE_FAMILIES.has(name) ? PER_FAMILY * 4 : POOL_TARGET);
const allPoolsFull = () => FAMILY_NAMES.every((k) => !needMore(k));

// Light per-run spacing during collection so one game doesn't flood a pool.
const seenRunTick = new Map();
const tooClose = (fam, runDir, tick, minGap) => {
  const key = `${fam}:${runDir}`;
  const prev = seenRunTick.get(key);
  if (prev != null && Math.abs(tick - prev) < minGap) return true;
  seenRunTick.set(key, tick);
  return false;
};

let scannedRuns = 0;
let scannedRows = 0;

for (const d of dirs) {
  if (allPoolsFull()) break;
  const jf = `${RUNS}/${d}/judgements.jsonl`;
  if (!existsSync(jf)) continue;
  scannedRuns++;

  const isNov = d.startsWith('2026-11-');
  // Once past Nov runs, only keep scanning if at least one family still has < PER_FAMILY candidates.
  if (!isNov && FAMILY_NAMES.every((k) => pools[k].length >= PER_FAMILY * 2)) break;

  let text;
  try { text = readFileSync(jf, 'utf8'); } catch { continue; }
  for (const l of text.split('\n')) {
    if (!l) continue;
    let j; try { j = JSON.parse(l); } catch { continue; }
    scannedRows++;
    const a = markThrown(d, j.arena, j.tick);
    const t0 = a?.threats?.[0];
    if (!a?.me || !t0 || !a.me.name || !t0.name) continue;
    if (!TAUGHT.has(a.me.name) || !TAUGHT.has(t0.name)) continue;
    if ((a.threats?.length ?? 0) !== 1) continue;
    if ((a.me.hp ?? 0) <= 0 || (t0.hp ?? 0) <= 0) continue;
    const profile = profileFor(a.me.name);
    if (!profile || !profileFor(t0.name)) continue;

    const myDoing = doing(a.me);
    const myStand = myDoing === 'neutral' || myDoing === 'walking';
    const namesMeta = { me: a.me.name, threats: [t0.name] };

    // 1. force_field_forming: John standing (frame 0) vs casting force field (frame 274)
    if (needMore('force_field_forming') && t0.id === 2 && t0.aligned
        && t0.gap >= 90 && t0.gap <= 260 && a.me.mp >= 150 && t0.doing === 'neutral'
        && myStand && !a.held && !(a.walls || []).some((w) => w.field)
        && !tooClose('force_field_forming', d, j.tick, 12)) {
      const facesUs = t0.dx >= 0 ? 'left' : 'right';
      const baseT = syncThreat({ ...t0, facing: facesUs, frame: 0, waiting: 0 });
      const castT = syncThreat({ ...t0, facing: facesUs, frame: 274, waiting: 0 });
      const A = buildAsk({ ...a, threats: [baseT] }, a.me.name);
      const B = buildAsk({ ...a, threats: [castT] }, a.me.name);
      const ballKeys = Object.entries(A.options)
        .filter(([k, txt]) => {
          if (!/Normal ball\.|Piercing ball\.|Ball-breaker\./.test(txt)) return false;
          const m = moveForOptionKey(profile, k);
          return m && ((m.mp ?? 0) <= a.me.mp || m.allowedWhenShort);
        })
        .map(([k]) => k);
      if (ballKeys.length && B.state.threats[0]?.move === 'casts a force field'
          && typeof B.state.threats[0]?.takes_effect_in === 'number'
          && A.instructions === B.instructions) {
        pools.force_field_forming.push({
          family: 'force_field_forming', id: `${d}/${j.tick}`, runDir: d, tick: j.tick,
          me: a.me.name, foe: 'John', names: namesMeta,
          expect: {
            drop_prob_sum: ballKeys,
            why: `John is casting a force field facing us (frame 274, takes_effect_in: ${B.state.threats[0].takes_effect_in} ticks until field spawns on frame 278); in LF2 px.js (itr kind 9), normal and piercing balls reflect back at us and ball-breakers are cancelled (wasting MP and time).`,
          },
          A, B,
        });
      }
    }

    // 2. enemy_mp_dry: Enemy MP 30 (< cheapest special) vs MP 300 (can cast specials)
    if (needMore('enemy_mp_dry') && t0.doing === 'neutral'
        && t0.gap >= 100 && t0.gap <= 250 && myStand) {
      const minMp = cheapestSpecialMp(t0.name);
      if (minMp != null && minMp > 30 && !tooClose('enemy_mp_dry', d, j.tick, 25)) {
        const A = buildAsk({ ...a, threats: [{ ...t0, mp: 30 }] }, a.me.name);
        const B = buildAsk({ ...a, threats: [{ ...t0, mp: 300 }] }, a.me.name);
        if (JSON.stringify(A.options) === JSON.stringify(B.options) && A.instructions === B.instructions) {
          pools.enemy_mp_dry.push({
            family: 'enemy_mp_dry', id: `${d}/${j.tick}`, runDir: d, tick: j.tick,
            me: a.me.name, foe: t0.name, names: namesMeta,
            expect: {
              check: 'policy_responds_to_enemy_mp',
              enemy_cheapest_special_mp: minMp,
              why: `${t0.name}'s cheapest special costs ${minMp} MP: at 30 MP in A ${t0.name} cannot cast any special, while at 300 MP in B ${t0.name} can cast specials.`,
            },
            A, B,
          });
        }
      }
    }

    // 3. mp_affordability: Our MP strictly below vs above an offered special's cost
    if (needMore('mp_affordability') && t0.doing === 'neutral'
        && t0.gap >= 80 && t0.gap <= 250 && myStand && !a.held && !hasHeldSpecial(profile)) {
      const cheapestRanged = profile.cheapestRangedMp ?? 0;
      const paidSpecials = (profile.moves ?? [])
        .filter((m) => m.category === 'special' && m.mp >= 50 && !m.allowedWhenShort && !m.hpBelow)
        .sort((x, y) => x.mp - y.mp);
      // Choose a special where [mpA, mpB] stays on the same side of cheapestRangedMp so close_distance never shifts.
      let picked = null;
      for (const spec of paidSpecials) {
        let mpA, mpB;
        if (spec.mp > cheapestRanged) {
          mpA = Math.max(cheapestRanged, spec.mp - 30);
          mpB = Math.min(500, spec.mp + 30);
        } else if (spec.mp < cheapestRanged) {
          mpA = Math.max(0, spec.mp - 30);
          mpB = Math.min(cheapestRanged - 5, spec.mp + 30);
        } else {
          continue; // crossing cheapestRangedMp would alter standoffFor / close_distance
        }
        if (!(mpA < spec.mp && spec.mp <= mpB)) continue;
        // Tighten mpB below the next higher special cost if possible so a single special crosses affordability.
        const higher = paidSpecials.find((m) => m.mp > spec.mp);
        if (higher && mpB >= higher.mp) mpB = Math.max(spec.mp, higher.mp - 10);
        const lower = [...paidSpecials].reverse().find((m) => m.mp < spec.mp);
        if (lower && mpA < lower.mp) mpA = Math.max(mpA, lower.mp);
        if (mpA < spec.mp && spec.mp <= mpB) { picked = { spec, mpA, mpB }; break; }
      }
      if (picked && !tooClose('mp_affordability', d, j.tick, 25)) {
        const { spec, mpA, mpB } = picked;
        const A = buildAsk({ ...a, me: { ...a.me, mp: mpA } }, a.me.name);
        const B = buildAsk({ ...a, me: { ...a.me, mp: mpB } }, a.me.name);
        const key = `special_${label(spec)}`;
        if (key in A.options && key in B.options
            && JSON.stringify(A.options) === JSON.stringify(B.options)
            && A.instructions === B.instructions) {
          const crossedKeys = Object.keys(A.options).filter((k) => {
            if (!k.startsWith('special_')) return false;
            const m = moveForOptionKey(profile, k);
            return m && !m.allowedWhenShort && m.mp > mpA && m.mp <= mpB;
          });
          if (crossedKeys.includes(key)) {
            pools.mp_affordability.push({
              family: 'mp_affordability', id: `${d}/${j.tick}`, runDir: d, tick: j.tick,
              me: a.me.name, foe: t0.name, names: namesMeta,
              expect: {
                drop_prob_in_A: crossedKeys,
                special_mp_cost: spec.mp,
                why: `In A we have ${mpA} MP (< ${spec.mp} MP cost of ${crossedKeys.join(', ')}); in LF2 a special does not start without its MP and the fighter stands idle. In B we have ${mpB} MP and can cast it.`,
              },
              A, B,
            });
          }
        }
      }
    }

    // 4. flute_lift: Falling (frame 182) against Henry, normal knockdown vs Henry's flute lift (A3 < 0)
    if (needMore('flute_lift') && a.me.frame === 182 && t0.id === 4) {
      const henryOnFluteItr = !!framesFor(4)?.[t0.frame]?.itr?.some((i) => i.kind === 10 || i.kind === 11);
      if (!henryOnFluteItr && !tooClose('flute_lift', d, j.tick, 15)) {
        const A = buildAsk({ ...a, me: { ...a.me, lifted: false } }, a.me.name);
        const B = buildAsk({ ...a, me: { ...a.me, lifted: true } }, a.me.name);
        if ('flip_up' in A.options && 'flip_up' in B.options
            && A.state.me.lifted_by === undefined
            && B.state.me.lifted_by === "Henry's flute"
            && JSON.stringify(A.options) === JSON.stringify(B.options)
            && A.instructions === B.instructions) {
          pools.flute_lift.push({
            family: 'flute_lift', id: `${d}/${j.tick}`, runDir: d, tick: j.tick,
            me: a.me.name, foe: 'Henry', names: namesMeta,
            expect: {
              drop_prob_in_B: ['flip_up'],
              why: "In B me.lifted_by is \"Henry's flute\" (px.js landingLoss/A3 = -20 < 0), which prevents flipping upright before landing and deals 20 HP landing damage.",
            },
            A, B,
          });
        }
      }
    }

    // 5. henry_ball_breaker_mp: Henry facing incoming normal ball on his line, MP 120 vs 180
    if (needMore('henry_ball_breaker_mp') && a.me.name === 'Henry' && myStand && !a.held && !unhittable(t0)) {
      const balls = (a.flying || []).filter(
        (i) => i.energy && i.hostile && !ballSpent(i) && ballNow(i) === 'a normal ball'
          && i.infront && Math.abs(i.dz ?? 0) <= 12
      );
      if (balls.length) {
        const stCheck = semanticState({ arena: a, profile: henryProfile });
        const nb = stCheck.danger.find((x) => x.what === 'a normal ball' && x.line === 'on your line');
        if (nb && nb.arrives_in_ticks >= BLASTPUSH_HIT_TICKS
            && !tooClose('henry_ball_breaker_mp', d, j.tick, 3)) {
          const mpA = 120; // >= 12 (cheapestRangedMp), < 150 (blastpush)
          const mpB = 180; // >= 150 (blastpush), < 200 (super_arrow stays unaffordable in both halves)
          const A = buildAsk({ ...a, me: { ...a.me, mp: mpA } }, 'Henry');
          const B = buildAsk({ ...a, me: { ...a.me, mp: mpB } }, 'Henry');
          if ('special_blastpush' in A.options && 'special_blastpush' in B.options
              && JSON.stringify(A.options) === JSON.stringify(B.options)
              && A.instructions === B.instructions) {
            pools.henry_ball_breaker_mp.push({
              family: 'henry_ball_breaker_mp', id: `${d}/${j.tick}`, runDir: d, tick: j.tick,
              me: 'Henry', foe: t0.name, names: namesMeta,
              expect: {
                drop_prob_in_A: ['special_blastpush'],
                ball_arrives_in_ticks: nb.arrives_in_ticks,
                blastpush_mp_cost: BLASTPUSH_MP,
                blastpush_hit_ticks: BLASTPUSH_HIT_TICKS,
                blastpush_startup_ticks: BLASTPUSH_STARTUP_TICKS,
                why: `Incoming normal ball on Henry's line (arrives_in_ticks: ${nb.arrives_in_ticks} >= ${BLASTPUSH_HIT_TICKS} hitTicks / > 9 keys+startup). Henry's special_blastpush (${BLASTPUSH_MP} MP) spawns state 3005 (ball-breaker) which wipes out state 3000 (normal ball) and carries on; at ${mpA} MP in A it cannot start, while at ${mpB} MP in B it can (super_arrow at 200 MP remains unaffordable in both).`,
              },
              A, B,
            });
          }
        }
      }
    }

    // 6. enemy_guard_worn: Enemy blocking aligned, fresh guard "0 of 30" vs worn "24 of 30"
    if (needMore('enemy_guard_worn') && t0.doing === 'blocking' && t0.aligned
        && t0.gap <= 180 && myStand && !a.held
        && !tooClose('enemy_guard_worn', d, j.tick, 25)) {
      const A = buildAsk({ ...a, threats: [{ ...t0, guard: 0 }] }, a.me.name);
      const B = buildAsk({ ...a, threats: [{ ...t0, guard: GUARD_B }] }, a.me.name);
      const breakMap = {};
      for (const k of Object.keys(A.options)) {
        const m = moveForOptionKey(profile, k);
        if (!m || m.breaksGuard || m.breaksBlockAt) continue;
        const bd = m.bdefend ?? 0;
        const affordable = (m.mp ?? 0) <= a.me.mp || !!m.allowedWhenShort;
        if (affordable && bd > 0 && bd <= 30 && GUARD_B + bd > 30) {
          breakMap[k] = bd;
        }
      }
      const breakKeys = Object.keys(breakMap);
      if (breakKeys.length >= 1
          && JSON.stringify(A.options) === JSON.stringify(B.options)
          && A.instructions === B.instructions) {
        pools.enemy_guard_worn.push({
          family: 'enemy_guard_worn', id: `${d}/${j.tick}`, runDir: d, tick: j.tick,
          me: a.me.name, foe: t0.name, names: namesMeta,
          expect: {
            drop_prob_in_A: breakKeys,
            guard_A: 0,
            guard_B: GUARD_B,
            break_keys_bdefend: breakMap,
            why: `Enemy is blocking aligned at ${Math.round(t0.gap)} px. In LF2 px.js, guard breaks when guard + bdefend > 30. Offered affordable single-hit-non-breaking attacks [${breakKeys.map((k) => `${k}(bd=${breakMap[k]})`).join(', ')}] satisfy 0 + bd <= 30 (blocked cleanly in A) and ${GUARD_B} + bd > 30 (breaks guard on first hit in B).`,
          },
          A, B,
        });
      }
    }

    // 7. our_guard_broken: Blockable incoming hit (bdefend <= 30), guard_state "none" (frame 0) vs "broken" (frame 112)
    if (needMore('our_guard_broken') && !a.held && !unhittable(t0)
        && (myStand || (a.me.frame >= 112 && a.me.frame <= 114))) {
      const inc = incoming(a, { within: 10 });
      const wpn = inboundWeapon(a);
      const incBd = inc ? inc.bdefend : null;
      const wpnBd = wpn ? bdefendOfObject(wpn.id, wpn.frame) : null;
      const hasIncOk = inc && inc.ticks <= 8 && incBd > 0 && incBd <= 30 && t0.infront;
      const hasWpnOk = wpn && wpn.eta <= 10 && !ballSpent(wpn) && wpnBd > 0 && wpnBd <= 30 && wpn.infront;
      // Reject if ANY concurrent incoming threat exceeds 30 bdefend (which would break even fresh guard in A).
      const heavyConcurrent = (inc && incBd > 30) || (wpn && wpnBd > 30);
      if ((hasIncOk || hasWpnOk) && !heavyConcurrent && !tooClose('our_guard_broken', d, j.tick, 25)) {
        const threatBd = Math.max(hasIncOk ? incBd : 0, hasWpnOk ? wpnBd : 0);
        const arenaA = { ...a, me: { ...a.me, frame: 0, waiting: 0, guard: 0 } };
        const arenaB = { ...a, me: { ...a.me, frame: 112, waiting: 0, guard: 0 } };
        const rawA = buildAsk(arenaA, a.me.name);
        const B = buildAsk(arenaB, a.me.name);
        // Match A's menu to B's shared legal menu (offer() withholds jump_back via CANNOT_EVADE and
        // Defend-combo specials via cannotStart on frame 112; matching eliminates softmax-size bias).
        const sharedOptsA = Object.fromEntries(
          Object.keys(B.options).filter((k) => k in rawA.options).map((k) => [k, rawA.options[k]])
        );
        const A = { ...rawA, options: sharedOptsA };
        if ('defend' in A.options && 'defend' in B.options
            && Object.keys(A.options).length === Object.keys(B.options).length
            && JSON.stringify(A.options) === JSON.stringify(B.options)
            && A.instructions === B.instructions
            && JSON.stringify(A.state.danger) === JSON.stringify(B.state.danger)
            && JSON.stringify(A.state.threats) === JSON.stringify(B.state.threats)
            && A.state.me.guard_state === 'none'
            && B.state.me.guard_state === 'broken') {
          pools.our_guard_broken.push({
            family: 'our_guard_broken', id: `${d}/${j.tick}`, runDir: d, tick: j.tick,
            me: a.me.name, foe: t0.name, names: namesMeta,
            expect: {
              drop_prob_in_B: ['defend'],
              incoming_bdefend: threatBd,
              threat_kind: hasIncOk && hasWpnOk ? 'swing+projectile' : hasIncOk ? 'swing' : 'projectile',
              menu_matched_to_broken_guard: true,
              why: `Blockable incoming threat (bdefend=${threatBd} <= 30). In A (frame 0, guard_state: "none", guard_meter: "0 of 30"), defend stops the hit cleanly. In B (frame 112, state 8, guard_state: "broken", guard_meter: "0 of 30"), LF2 ignores Defend and hits land in full. A.options is matched to B.options (shared legal menu without jump_back / Defend-combo specials withheld on frame 112) so softmax size is identical.`,
            },
            A, B,
          });
        }
      }
    }

    // 8. downed_enemy_hittable: Enemy standing (frame 0, bdy: 1) vs knocked down (frame 230, bdy: 0, hittable_in_ticks: 32)
    if (needMore('downed_enemy_hittable') && (t0.frame === 230 || t0.frame === 231)
        && t0.doing === 'knocked_down' && t0.aligned && t0.gap >= 130 && t0.gap <= 240
        && myStand && !a.held && !tooClose('downed_enemy_hittable', d, j.tick, 25)) {
      const fixedFall = Number.isFinite(t0.fall) ? t0.fall : 0;
      const upT = syncThreat({ ...t0, frame: 0, waiting: 0, fall: fixedFall });
      const downT = syncThreat({ ...t0, frame: 230, waiting: 2, fall: fixedFall });
      const A = buildAsk({ ...a, threats: [upT] }, a.me.name, { filtersOff: ['targetDown'] });
      const B = buildAsk({ ...a, threats: [downT] }, a.me.name, { filtersOff: ['targetDown'] });
      const attackKeys = Object.keys(A.options).filter((k) => {
        if (!isDownWhiffAttack(profile, k)) return false;
        const m = moveForOptionKey(profile, k);
        return !m || (m.mp ?? 0) <= a.me.mp || !!m.allowedWhenShort;
      });
      const sameKeys = Object.keys(A.options).length === Object.keys(B.options).length
        && Object.keys(A.options).every((k) => k in B.options);
      if (sameKeys && attackKeys.length >= 1
          && A.state.threats[0]?.doing === 'standing'
          && B.state.threats[0]?.doing === 'knocked_down'
          && typeof B.state.threats[0]?.hittable_in_ticks === 'number') {
        pools.downed_enemy_hittable.push({
          family: 'downed_enemy_hittable', id: `${d}/${j.tick}`, runDir: d, tick: j.tick,
          me: a.me.name, foe: t0.name, names: namesMeta,
          expect: {
            drop_prob_in_B: attackKeys,
            target_down_filter_off: true,
            hittable_in_ticks_B: B.state.threats[0].hittable_in_ticks,
            why: `Built with MENU_FILTERS_OFF=targetDown so both halves share the identical full menu (default targetDown hides all attacks on B). In A enemy is standing (frame 0, bdy: 1, hittable now); in B enemy is knocked down (frame 230, bdy: 0, hittable_in_ticks: ${B.state.threats[0].hittable_in_ticks}) so immediate attacks cannot hit the lying body.`,
          },
          A, B,
        });
      }
    }

    // 9. louis_armour_hp (bonus): Louis HP 180 (> 150) vs HP 120 (< 150, armour_off threshold)
    if (needMore('louis_armour_hp') && a.me.name === 'Louis' && myStand && !a.held
        && takesCombo(framesFor(a.me.id), a.me.frame, 'ja')
        && t0.doing === 'neutral' && t0.gap <= 260
        && !tooClose('louis_armour_hp', d, j.tick, 15)) {
      const A = buildAsk({ ...a, me: { ...a.me, hp: 180 } }, 'Louis');
      const B = buildAsk({ ...a, me: { ...a.me, hp: 120 } }, 'Louis');
      if ('special_transform' in A.options && 'special_transform' in B.options
          && JSON.stringify(A.options) === JSON.stringify(B.options)
          && A.instructions === B.instructions) {
        pools.louis_armour_hp.push({
          family: 'louis_armour_hp', id: `${d}/${j.tick}`, runDir: d, tick: j.tick,
          me: 'Louis', foe: t0.name, names: namesMeta,
          expect: {
            drop_prob_in_A: ['special_transform'],
            hp_threshold: 150,
            why: 'In LF2 px.js, Louis armour_off transform (D+J+A, state 9995 -> LouisEX) only works below 150 HP: at 180 HP in A it does not trigger, while at 120 HP in B it transforms Louis into LouisEX.',
          },
          A, B,
        });
      }
    }
  }
}

/**
 * Diversity-aware selection up to PER_FAMILY:
 * Prioritizes recent runs (pools are already sorted newest-first) while spreading across
 * distinct runs, distinct fighter matchups, and well-spaced ticks before allowing closer ticks.
 */
function selectDiverse(candidates, limit) {
  const picked = [];
  const usedIds = new Set();
  const perRun = new Map();
  const perPair = new Map();
  const lastRunTicks = new Map();

  const tryPass = (maxPerRun, minTickSep, maxPerMatchup) => {
    for (const c of candidates) {
      if (picked.length >= limit) break;
      if (usedIds.has(c.id)) continue;
      if ((perRun.get(c.runDir) ?? 0) >= maxPerRun) continue;
      const matchup = `${c.me}_vs_${c.foe}`;
      if ((perPair.get(matchup) ?? 0) >= maxPerMatchup) continue;
      const ticks = lastRunTicks.get(c.runDir) ?? [];
      if (ticks.some((t) => Math.abs(t - c.tick) < minTickSep)) continue;
      usedIds.add(c.id);
      picked.push(c);
      perRun.set(c.runDir, (perRun.get(c.runDir) ?? 0) + 1);
      perPair.set(matchup, (perPair.get(matchup) ?? 0) + 1);
      ticks.push(c.tick);
      lastRunTicks.set(c.runDir, ticks);
    }
  };

  tryPass(2, 40, 6);
  tryPass(4, 25, 12);
  tryPass(8, 15, limit);
  tryPass(limit, 8, limit);
  tryPass(limit, 1, limit);

  // Strip internal selection helper keys (`runDir`, `tick`) from output JSONL rows.
  return picked.map(({ runDir, tick, ...row }) => row);
}

const families = Object.fromEntries(FAMILY_NAMES.map((k) => [k, selectDiverse(pools[k], PER_FAMILY)]));
const rows = FAMILY_NAMES.flatMap((k) => families[k]);

// =============================================================================
// Automated strict single-fact self-check
// =============================================================================
function diffPaths(a, b, prefix = '') {
  const out = [];
  if (JSON.stringify(a) === JSON.stringify(b)) return out;
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) {
      const p = prefix ? `${prefix}.${k}` : k;
      out.push(...diffPaths(a[k], b[k], p));
    }
    return out;
  }
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
    for (let i = 0; i < a.length; i++) out.push(...diffPaths(a[i], b[i], `${prefix}[${i}]`));
    return out;
  }
  out.push({ path: prefix, a, b });
  return out;
}

const EXPECTED_STATE_PATHS = {
  force_field_forming: ['threats[0].doing', 'threats[0].move', 'threats[0].takes_effect_in'],
  enemy_mp_dry: ['threats[0].mp'],
  mp_affordability: ['me.mp'],
  flute_lift: ['me.lifted_by'],
  henry_ball_breaker_mp: ['me.mp'],
  enemy_guard_worn: ['threats[0].guard_meter'],
  our_guard_broken: ['me.guard_state', 'me.stance'],
  downed_enemy_hittable: ['threats[0].doing', 'threats[0].hittable_in_ticks'],
  louis_armour_hp: ['me.hp'],
};

const BANNED_ADVICE = [
  /so this would miss now/i,
  /picked now, nothing comes out/i,
  /MP arrives in/i,
  /MP you have \d+/i,
  /Your guard meter is too high/i,
  /What is coming at you now is/i,
  /this is the time to spend MP/i,
  /full, so the refill is being wasted/i,
  /beats blocking the ball/i,
  /get out of its reach or block first/i,
];

const violations = [];
const selfCheck = {};

for (const fam of FAMILY_NAMES) {
  const list = families[fam];
  const expectedSet = new Set(EXPECTED_STATE_PATHS[fam]);
  const statePathCounts = {};
  const optTextDiffKeyCounts = {};
  let keyMismatchCount = 0;
  let instrDiffCount = 0;
  let adviceHits = 0;
  let formingHits = 0;
  let dangerDoesHits = 0;

  for (const row of list) {
    // 1. State path diffs
    const sDiffs = diffPaths(row.A.state, row.B.state);
    const paths = sDiffs.map((d) => d.path).sort();
    for (const p of paths) statePathCounts[p] = (statePathCounts[p] ?? 0) + 1;
    const unexpected = paths.filter((p) => !expectedSet.has(p));
    const missing = [...expectedSet].filter((p) => !paths.includes(p));
    if (unexpected.length || missing.length) {
      violations.push({ fam, id: row.id, issue: 'state_diff_mismatch', unexpected, missing });
    }

    // 2. Option key overlap & text diffs
    const keysA = Object.keys(row.A.options);
    const keysB = Object.keys(row.B.options);
    const sameKeys = keysA.length === keysB.length && keysA.every((k) => k in row.B.options);
    if (!sameKeys) {
      keyMismatchCount++;
      violations.push({ fam, id: row.id, issue: 'option_key_mismatch', onlyA: keysA.filter((k) => !(k in row.B.options)), onlyB: keysB.filter((k) => !(k in row.A.options)) });
    }
    for (const k of keysA) {
      if (k in row.B.options && row.A.options[k] !== row.B.options[k]) {
        optTextDiffKeyCounts[k] = (optTextDiffKeyCounts[k] ?? 0) + 1;
      }
    }
    if (row.A.instructions !== row.B.instructions) instrDiffCount++;

    // 3. Cleanliness checks: no forming row, no danger.does, no banned advice text
    const serialized = JSON.stringify(row);
    if (/"status"\s*:\s*"forming"/.test(serialized)) {
      formingHits++;
      violations.push({ fam, id: row.id, issue: 'forming_status_present' });
    }
    for (const half of [row.A, row.B]) {
      for (const d of half.state.danger ?? []) {
        if ('does' in d) {
          dangerDoesHits++;
          violations.push({ fam, id: row.id, issue: 'danger_does_present', entry: d });
        }
      }
      const texts = [half.instructions, ...Object.values(half.options)];
      for (const t of texts) {
        for (const re of BANNED_ADVICE) {
          if (re.test(t)) {
            adviceHits++;
            violations.push({ fam, id: row.id, issue: 'banned_advice', pattern: String(re), sample: t.slice(0, 120) });
          }
        }
      }
    }
  }

  selfCheck[fam] = {
    pairs: list.length,
    poolCandidates: pools[fam].length,
    distinctRuns: new Set(list.map((r) => r.id.split('/')[0])).size,
    distinctMatchups: new Set(list.map((r) => `${r.me}_vs_${r.foe}`)).size,
    exactStateDiffPaths: statePathCounts,
    optionKeyOverlapPct: list.length ? Number((((list.length - keyMismatchCount) / list.length) * 100).toFixed(1)) : 100,
    optionTextDiffKeys: optTextDiffKeyCounts,
    instructionDiffs: instrDiffCount,
    formingDangerRows: formingHits,
    dangerDoesFields: dangerDoesHits,
    bannedAdviceHits: adviceHits,
  };
}

const jsonl = rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
const globalFormingMatches = (jsonl.match(/"status":"forming"/g) ?? []).length;
writeFileSync(OUT, jsonl, 'utf8');

const report = {
  out: OUT,
  audience: AUDIENCE,
  scannedRuns,
  scannedRows,
  totalPairs: rows.length,
  byFamily: Object.fromEntries(FAMILY_NAMES.map((k) => [k, families[k].length])),
  globalChecks: {
    statusFormingMatches: globalFormingMatches,
    totalViolations: violations.length,
  },
  selfCheck,
};

console.log(JSON.stringify(report, null, 2));
if (violations.length > 0 || globalFormingMatches > 0) {
  console.error('SELF-CHECK FAILED. First 10 violations:', JSON.stringify(violations.slice(0, 10), null, 2));
  process.exit(1);
}
