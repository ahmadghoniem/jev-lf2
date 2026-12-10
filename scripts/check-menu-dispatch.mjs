import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { offer } from '../src/executor/policies.mjs';
import { readArena, semanticState, enemyHitWindow, ownProjectiles } from '../src/state/arena.mjs';
import { createInvalidationCounter, isStampValid, runLoop, STALE_MS } from '../src/executor/loop.mjs';
import { P4_KEYS } from '../src/executor/keyboard.mjs';
import { profileFor } from '../src/lf2data/tables.mjs';

const savedAt = (run, tick) => readFileSync(`runs/${run}/judgements.jsonl`, 'utf8')
  .split('\n').filter(Boolean).map(JSON.parse).find((r) => r.tick === tick);

// 1. Saved asks: falling enemies hide nothing; lying/rising still hide striking moves.
{
  // 00-46-57 tick 258: Henry vs falling Rudolf (lands in 9 ticks); every attack stays
  // offered with its raw fall, even ones that arrive after the landing.
  const r258 = savedAt('2026-12-05T00-46-57', 258);
  assert.ok(r258?.arena, '00-46-57 tick 258 missing');
  const ex258 = {};
  const o258 = offer(r258.arena, profileFor('Henry'), ex258);
  for (const k of ['shoot', 'dash_attack', 'run_attack', 'special_dragon_palm', 'special_super_arrow', 'special_five_arrows', 'special_sonata_of_the_death']) {
    assert.ok(k in o258, `00-46-57 t258 still offers ${k} against a falling enemy`);
  }
  assert.ok(!(ex258.withheld ?? []).some((w) => /too weak|after the falling enemy lands/.test(w.because ?? '')),
    '00-46-57 t258 withholds nothing for falling-enemy reasons');
  assert.ok('wait' in o258 && 'defend' in o258, 'non-attacks stay on 00-46-57 t258');
  assert.match(o258.special_super_arrow ?? '', /Fall [0-9]+\./, 't258 arrow carries its raw fall');

  // 00-57-11 tick 380: Rudolf vs falling John; fall-20 shots/follow-ups stay offered.
  const r380 = savedAt('2026-12-05T00-57-11', 380);
  const ex380 = {};
  const o380 = offer(r380.arena, profileFor('Rudolf'), ex380);
  for (const k of ['shoot', 'then_punch', 'special_five_ninja_stars']) {
    assert.ok(k in o380, `00-57-11 t380 still offers weak-fall ${k} against a falling enemy`);
  }
  assert.ok(!(ex380.withheld ?? []).some((w) => /too weak|after the falling enemy lands/.test(w.because ?? '')),
    '00-57-11 t380 withholds nothing for falling-enemy reasons');

  // Rudolf then_punch into lying John (00-57-11 t390 and 09-13-14 t363) & Firen then_fire_ball_2 into lying Henry (09-07-06 t1999).
  for (const [run, tick, fighter, key] of [
    ['2026-12-05T00-57-11', 390, 'Rudolf', 'then_punch'],
    ['2026-12-05T09-13-14', 363, 'Rudolf', 'then_punch'],
    ['2026-12-05T09-07-06', 1999, 'Firen', 'then_fire_ball_2'],
  ]) {
    const row = savedAt(run, tick);
    const ex = {};
    const opts = offer(row.arena, profileFor(fighter), ex);
    assert.ok(!(key in opts), `${run} t${tick} must hide striking follow-up ${key} while enemy lies down`);
    assert.ok(ex.withheld.some((w) => w.option === key && w.rule === 'targetDown'), `${run} t${tick} withheld records ${key}`);
  }

  // 09-13-14 tick 1125: Rudolf vs lying John; striking specials hidden, non-striking utilities stay, both live stars shown.
  const r1125 = savedAt('2026-12-05T09-13-14', 1125);
  const ex1125 = {};
  const o1125 = offer(r1125.arena, profileFor('Rudolf'), ex1125);
  assert.ok(!('special_five_ninja_stars' in o1125) && !('special_leap_attack' in o1125), '09-13-14 t1125 hides striking specials');
  assert.ok('special_shadow_clones' in o1125 && 'special_invisibility' in o1125, '09-13-14 t1125 keeps non-striking utilities');
  const st1125 = semanticState({ arena: r1125.arena, profile: profileFor('Rudolf') });
  assert.equal(st1125.own_projectiles?.length, 2, '09-13-14 t1125 shows both live Rudolf stars in flight');
  assert.equal(st1125.threats[0].hittable_in_ticks, 32, 'lying hittable_in_ticks includes 15-tick get-up blink');

  // Rising-enemy ask from John's games (08-49-09 t542 & t692): attacks arriving during get-up blink hidden; shield & heal stay.
  const r542 = savedAt('2026-12-05T08-49-09', 542);
  const ex542 = {};
  const o542 = offer(r542.arena, profileFor('John'), ex542);
  for (const k of ['dash_attack', 'run_attack', 'punch']) {
    assert.ok(!(k in o542), `08-49-09 t542 must hide ${k} arriving before rising enemy can be hit`);
    assert.ok(ex542.withheld.some((w) => w.option === k && w.rule === 'targetDown' && /before the enemy can be hit/.test(w.because)),
      `08-49-09 t542 rising withheld reason for ${k}`);
  }
  assert.ok('special_energy_shield' in o542 && 'special_heal_self' in o542, 'shield and heal stay on rising enemy');

  // John vs falling Woody (09-16-29 t728): weak punch and dash attack stay offered, shield & heal stay.
  const r728 = savedAt('2026-12-05T09-16-29', 728);
  const ex728 = {};
  const o728 = offer(r728.arena, profileFor('John'), ex728);
  assert.ok('punch' in o728 && 'dash_attack' in o728, '09-16-29 t728 offers weak/late attacks on a falling enemy');
  assert.match(o728.punch ?? '', /Fall 20\./, 't728 punch carries its raw fall');
  assert.ok(!(ex728.withheld ?? []).some((w) => /too weak|after the falling enemy lands/.test(w.because ?? '')),
    '09-16-29 t728 withholds nothing for falling-enemy reasons');
  assert.ok('special_energy_shield' in o728 && 'special_heal_self' in o728, 'shield and heal stay on falling enemy');
}

// 2. Real-frame hittability checks (blink timer, bodyless frames, non-striking moves & then_*)
{
  const meJohn = { id: 2, name: 'John', frame: 0, waiting: 0, x: 0, y: 0, z: 0, facing: 'right', mp: 400, hp: 300, hpMax: 500, team: 10 };
  const foeBase = (extra) => ({ slot: 11, id: 10, name: 'Woody', x: 50, y: 0, z: 0, dx: 50, dz: 0, dy: 0, gap: 50, zGap: 0, yGap: 0,
    range: 50, side: 'right', infront: true, aligned: true, onScreen: true, facing: 'left', hp: 400, mp: 200, doing: 'neutral', waiting: 0, ...extra });
  const wrap = (me, foe) => ({ me, threats: [foe], allies: [], held: null, items: [], energy: [], ownEnergy: [], walls: [], flying: [], nearest: foe.gap, answerTicks: 3 });

  // Standing frame 0 with blink=12 (still in get-up invulnerability after 219) hides punch (arrives in 6 < 12).
  const blinkStand = offer(wrap(meJohn, foeBase({ frame: 0, doing: 'neutral', blink: 12 })), profileFor('John'));
  assert.ok(!('punch' in blinkStand), 'blink=12 on frame 0 hides early punch');
  assert.ok('special_energy_shield' in blinkStand && 'special_heal_self' in blinkStand, 'shield/heal stay during blink');

  // Frame 219 with blink=0 (post-roll crouch2, NOT from knockdown) keeps punch offered!
  const rollLand = offer(wrap(meJohn, foeBase({ frame: 219, doing: 'landing', blink: 0 })), profileFor('John'));
  assert.ok('punch' in rollLand, 'frame 219 with blink=0 (roll landing) keeps punch offered');

  // Invisible (blink counts up from -180 to 0): the menu stays, the model decides (owner 12-11).
  const invisible = offer(wrap(meJohn, foeBase({ frame: 0, blink: -150 })), profileFor('John'));
  assert.ok('punch' in invisible, 'an invisible enemy keeps the menu: negative blink hides nothing');
  assert.equal(enemyHitWindow(foeBase({ frame: 0, blink: -150 })).hittableIn, 0, 'negative blink is not a get-up blink');

  // Boxless falling frame 185 (bdy: []) counts as falling, not lying: nothing hidden.
  const boxlessWin = enemyHitWindow(foeBase({ frame: 185, doing: 'falling' }));
  assert.equal(boxlessWin.lying, false, 'boxless falling frame 185 is not lying');
  assert.equal(boxlessWin.falling, true, 'boxless falling frame 185 counts as falling');
  assert.equal(boxlessWin.hittableIn, 0, 'falling frames never hide: hittableIn is 0');
  const boxlessMenu = offer(wrap(meJohn, foeBase({ frame: 185, doing: 'falling' })), profileFor('John'));
  assert.ok('punch' in boxlessMenu, 'punch offered against boxless falling frame 185');

  // Lying frame 230 keeps John energy shield and Woody non-striking then_teleport_*.
  const johnLying = offer(wrap(meJohn, foeBase({ frame: 230, doing: 'knocked_down' })), profileFor('John'));
  assert.ok('special_energy_shield' in johnLying && 'special_heal_self' in johnLying, 'energy shield and heal stay while enemy lies down');
  assert.ok(!('punch' in johnLying) && !('special_energy_blast' in johnLying), 'striking moves hidden while enemy lies down');

  const meWoodyJump = { id: 10, name: 'Woody', frame: 212, waiting: 0, x: 0, y: -60, vy: 0, z: 0, facing: 'right', mp: 400, hp: 400, hpMax: 500, team: 10 };
  const woodyLying = offer(wrap(meWoodyJump, foeBase({ frame: 230, doing: 'knocked_down' })), profileFor('Woody'));
  assert.ok('then_teleport_to_enemy' in woodyLying && 'then_teleport_to_friend' in woodyLying, 'non-striking then_teleport_* stay while enemy lies down');
}

// 3. Our own projectile in flight: raw facts (what, arrives_in_ticks), no verdict text, shared live/replay helper
{
  // 00-46-57 tick 242: Henry's live arrow (slot 52, frame 40) is shown; dead stuck ground arrow (slot 54, frame 70, state 1003) is excluded.
  const r242 = savedAt('2026-12-05T00-46-57', 242);
  const st242 = semanticState({ arena: r242.arena, profile: profileFor('Henry') });
  assert.equal(st242.about_to_land, undefined, 'no verdict-laden about_to_land string');
  assert.ok(Array.isArray(st242.own_projectiles) && st242.own_projectiles.length === 1, '00-46-57 t242 shows the 1 live in-flight arrow');
  assert.equal(st242.own_projectiles[0].what, 'arrow');
  assert.ok(st242.own_projectiles[0].arrives_in_ticks >= 9 && st242.own_projectiles[0].arrives_in_ticks <= 13,
    `00-46-57 t242 arrow arrival ticks reasonable (got ${st242.own_projectiles[0].arrives_in_ticks})`);
  assert.ok(!/knock|block|dizzy|stagger/i.test(JSON.stringify(st242.own_projectiles)), 'own_projectiles has no verdict text');

  // 08-47-50 tick 1298: John's live ball (slot 56, frame 0) is shown; passed balls (slots 54, 55) are excluded.
  const r1298 = savedAt('2026-12-05T08-47-50', 1298);
  const st1298 = semanticState({ arena: r1298.arena, profile: profileFor('John') });
  assert.equal(st1298.own_projectiles?.length, 1, '08-47-50 t1298 shows only the live unpassed ball');
  assert.equal(st1298.own_projectiles[0].what, 'a normal ball');
  assert.ok(st1298.own_projectiles[0].arrives_in_ticks > 0 && st1298.own_projectiles[0].arrives_in_ticks <= 10);

  // Live readArena + semanticState path uses the exact same ownProjectiles helper for both balls and arrows.
  const entities = [
    { slot: 0, name: 'Henry', id: 4, type: 0, x: 500, y: 0, z: 400, qe: 400, $e: 400, Ke: 500, je: 200, Ts: 0, waiting: 0, As: 0, group: 10, bo: true, es: 0 },
    { slot: 11, name: 'Rudolf', id: 5, type: 0, x: 800, y: 0, z: 400, qe: 400, $e: 400, Ke: 500, je: 200, Ts: 0, waiting: 0, As: 1, group: 21, bo: false, es: 0 },
    { slot: 52, name: 'henry_arrow1', id: 201, type: 1, x: 560, y: -30, z: 400, Ts: 40, As: 0, group: 10 },
    { slot: 53, name: 'henry_arrow1', id: 201, type: 1, x: 670, y: -30, z: 400, Ts: 41, As: 0, group: 10 },
    { slot: 54, name: 'henry_arrow1', id: 201, type: 1, x: 920, y: 0, z: 400, Ts: 70, As: 0, group: 10 },
  ];
  const liveArena = readArena(entities, { slot: 0, stageWidth: 1800 });
  const liveShots = ownProjectiles(liveArena);
  assert.equal(liveShots.length, 2, 'live readArena + ownProjectiles shows two live arrows and drops stuck frame 70');
  assert.deepStrictEqual(semanticState({ arena: liveArena }).own_projectiles, liveShots);
}

// 4. C1 invalidation counter and dispatch-route guards in loop.mjs
{
  const makeArena = (me, threats, { items = [], energy = [] } = {}) => ({
    me, threats, allies: [], held: null, items, energy, ownEnergy: [], walls: [],
    flying: [...items, ...energy].filter((i) => i.hostile), nearest: threats[0]?.gap ?? Infinity, answerTicks: 3,
  });
  const meStand = { id: 10, name: 'Woody', frame: 0, waiting: 0, x: 400, y: 0, z: 400, facing: 'right', mp: 450, hp: 400, hpMax: 500, team: 10 };
  const foeBase = (slot, extra = {}) => ({
    slot, id: 11, name: 'Davis', frame: 0, waiting: 0, x: 700, y: 0, z: 400,
    dx: 300, dz: 0, dy: 0, gap: 300, zGap: 0, yGap: 0, range: 300,
    side: 'right', infront: true, aligned: true, onScreen: true, facing: 'left', hp: 400, mp: 300, doing: 'neutral',
    ...extra,
  });

  // 4a. Exact event list on createInvalidationCounter
  {
    const c = createInvalidationCounter();
    let e = c.observeArena(makeArena(meStand, [foeBase(1)]));
    c.observeReflex(null, 'idle');
    assert.equal(c.observeArena(makeArena(meStand, [foeBase(1)])), e, 'unchanged arena does not advance');

    // Relevant threat enters and leaves
    const star52 = { slot: 52, id: 202, name: 'rudolf_weapon', frame: 40, x: 520, z: 400, dx: 120, dz: 0, range: 120, inFlight: true, hurts: true, closing: true, hostile: true, speed: 18, pace: 18, vz: 0 };
    assert.equal(c.observeArena(makeArena(meStand, [foeBase(1)], { items: [star52] })), ++e, 'relevant threat enters');
    assert.equal(c.observeArena(makeArena(meStand, [foeBase(1)], { items: [star52] })), e, 'threat staying does not advance');
    assert.equal(c.observeArena(makeArena(meStand, [foeBase(1)])), ++e, 'relevant threat leaves');

    // Enemy wind-up / swing starts & ends, with wind-up -> swing as one threat (including shooting wind-up)
    assert.equal(c.observeArena(makeArena(meStand, [foeBase(1, { frame: 60, doing: 'winding_up_attack' })])), ++e, 'wind-up starts');
    assert.equal(c.observeArena(makeArena(meStand, [foeBase(1, { frame: 61, doing: 'attacking' })])), e, 'wind-up -> swing is one threat');
    assert.equal(c.observeArena(makeArena(meStand, [foeBase(1, { frame: 0, doing: 'neutral' })])), ++e, 'swing ends');
    assert.equal(c.observeArena(makeArena(meStand, [foeBase(1, { id: 9, name: 'Dennis', frame: 298, doing: 'shooting' })])), ++e, 'projectile wind-up (shooting) starts');
    assert.equal(c.observeArena(makeArena(meStand, [foeBase(1, { id: 9, name: 'Dennis', frame: 298, doing: 'shooting' })])), e, 'repeated shooting tick stays one threat');
    assert.equal(c.observeArena(makeArena(meStand, [foeBase(1, { frame: 60, doing: 'winding_up_attack' })])), e, 'shooting <-> swing stays one threat');
    assert.equal(c.observeArena(makeArena(meStand, [foeBase(1, { frame: 0, doing: 'neutral' })])), ++e, 'shooting/swing ends');

    // Enemy enters down state, then dizzy window starts (staggered -> dizzy still triggers dizzy start)
    assert.equal(c.observeArena(makeArena(meStand, [foeBase(1, { frame: 220, doing: 'staggered' })])), ++e, 'foe enters down state');
    assert.equal(c.observeArena(makeArena(meStand, [foeBase(1, { frame: 226, doing: 'dizzy' })])), ++e, 'dizzy window starts');
    assert.equal(c.observeArena(makeArena(meStand, [foeBase(1, { frame: 226, doing: 'dizzy' })])), e, 'repeated dizzy tick does not advance');
    assert.equal(c.observeArena(makeArena(meStand, [foeBase(1, { frame: 0, doing: 'neutral' })])), e, 'leaving dizzy/down does not advance');

    // Me enters down state, while expected flip -> landing does not advance
    assert.equal(c.observeArena(makeArena({ ...meStand, frame: 180 }, [foeBase(1)])), ++e, 'me enters down state (falling)');
    assert.equal(c.observeArena(makeArena({ ...meStand, frame: 100 }, [foeBase(1)])), e, 'flipping does not advance');
    assert.equal(c.observeArena(makeArena({ ...meStand, frame: 215 }, [foeBase(1)])), e, 'expected landing on frame 215 does not advance');
    assert.equal(c.observeArena(makeArena(meStand, [foeBase(1)])), e, 'landing -> neutral does not advance');

    // Focused foe changes
    assert.equal(c.observeArena(makeArena(meStand, [foeBase(2), foeBase(1, { gap: 350, range: 350 })])), ++e, 'focused foe changes');

    // Defensive reflex takes the keys, repeats without advance, switches threat, then ends without advance
    assert.equal(c.observeReflex({ kind: 'block_thrown', action: 'defend', slot: 52, thrown: true, eta: 3 }, 'idle'), ++e, 'defence reflex takes keys');
    assert.equal(c.observeReflex({ kind: 'block_thrown', action: 'defend', slot: 52, thrown: true, eta: 2 }, 'reflex'), e, 'repeated tick of same defence does not advance');
    assert.equal(c.observeReflex({ kind: 'block_thrown', action: 'defend', slot: 53, thrown: true, eta: 4 }, 'reflex'), ++e, 'defence reflex switches threat');
    assert.equal(c.observeReflex({ kind: 'block_swing', action: 'defend', threat: { slot: 2 } }, 'reflex'), ++e, 'defence reflex switches to swing');
    assert.equal(c.observeReflex(null, 'reflex'), e, 'defence reflex ending does not advance');

    // Stamp & age check (> 250 ms discarded, matching stamp <= 250 ms valid)
    assert.equal(isStampValid({ epoch: e, askedAtMs: 1000 }, e, 1000 + STALE_MS), true);
    assert.equal(isStampValid({ epoch: e, askedAtMs: 1000 }, e, 1000 + STALE_MS + 1), false);
    assert.equal(isStampValid({ epoch: e - 1, askedAtMs: 1000 }, e, 1100), false);
  }

  // 4b. Shape A (08-50-35 t586->t591) & Shape B (00-46-57 t64->t69) & no roll_away exception
  {
    const c = createInvalidationCounter();
    const woody = { id: 10, name: 'Woody', frame: 8, waiting: 0, x: 400, y: 0, z: 400, facing: 'right', mp: 450, hp: 400, hpMax: 500, team: 10 };
    const deep = foeBase(11, { id: 1, name: 'Deep' });
    const ball586 = { slot: 52, id: 203, name: 'deep_ball', energy: true, frame: 1, x: 543, z: 400, dx: 143, dz: 0, range: 143, inFlight: true, closing: true, hostile: true, speed: 15, pace: 15, vz: 0 };
    const ball591 = { ...ball586, x: 453, dx: 53, range: 53 };
    const stamp586 = c.observeArena(makeArena(woody, [deep], { energy: [ball586] }));
    c.observeReflex(null, 'idle');
    c.observeArena(makeArena({ ...woody, frame: 110 }, [deep], { energy: [ball591] }));
    const epoch591 = c.observeReflex({ kind: 'block_thrown', action: 'defend', slot: 52, thrown: true, eta: 9 }, 'idle');
    assert.equal(isStampValid({ epoch: stamp586, askedAtMs: 1000 }, epoch591, 1160), false, '08-50-35 t591: pre-reflex reply invalidated (no roll_away exception either)');
  }

  // Helper to run loop ticks with deterministic clock and key capture
  async function runScripted({ frames, decide, seconds = 0.45, onTick }) {
    let tick = 0;
    const realNow = Date.now;
    const base = realNow();
    Date.now = () => base + tick * 33;
    const taps = [];
    const holds = [];
    const rows = [];
    const pool = {
      next: async () => {
        tick++;
        const out = await frames(tick);
        await Promise.resolve();
        return out;
      },
    };
    const kb = {
      unseen: [], stats: { down: [] }, input: {}, holdsDirection: () => true,
      hold: async (keys) => { holds.push({ tick, keys: [...keys] }); kb.stats.down = [...keys]; kb.unseen = [...keys]; },
      tap: async (key) => { taps.push({ tick, key }); kb.stats.down.push(key); kb.unseen.push(key); return true; },
      releaseAll: async () => { kb.stats.down = []; kb.unseen = []; },
      quickDouble: async () => {},
    };
    const policy = {
      name: 'student', questions: () => ({}), readyInMs: () => 0,
      decide: (ctx) => decide(tick, ctx),
    };
    let counts;
    try {
      counts = await runLoop({
        cdp: { scopeVars: async () => { throw new Error('offline'); } },
        pool, kb, policy, name: 'Woody', seconds, decideEveryMs: 0, verifyInput: false,
        onTick: (row) => { rows.push(row); onTick?.(row, kb); },
      });
    } finally {
      Date.now = realNow;
    }
    return { counts, taps, holds, rows };
  }
  const woodyEnt = (extra = {}) => ({
    slot: 0, type: 0, id: 10, name: 'Woody', x: 100, y: 0, z: 300, Ts: 0, waiting: 0,
    qe: 500, je: 500, Ke: 500, As: 0, group: 0, bo: true, Eh: 2, Fh: 2, _h: -1, ...extra,
  });
  const davisEnt = (extra = {}) => ({
    slot: 1, type: 0, id: 11, name: 'Davis', x: 140, y: 0, z: 300, Ts: 0, waiting: 0,
    qe: 500, je: 500, Ke: 500, As: 1, group: 1, _h: -1, ...extra,
  });

  // 4c. Immediate route: unchanged context executes; same-tick threat change & defensive takeover emit zero keys
  {
    // Unchanged context executes
    let resolveOk;
    const ok = await runScripted({
      frames: (t) => {
        if (t === 2) resolveOk?.({ action: 'punch' });
        return [woodyEnt(), davisEnt()];
      },
      decide: (t) => (t === 1 ? new Promise((r) => { resolveOk = r; }) : new Promise(() => {})),
    });
    assert.ok(ok.taps.some((x) => x.tick === 2 && x.key === P4_KEYS.attack), 'immediate unchanged-context reply executes');

    // Threat change on settle tick emits zero keys
    let resolveThreat;
    const threatDrop = await runScripted({
      frames: (t) => {
        if (t === 3) resolveThreat?.({ action: 'close_distance' });
        return [woodyEnt(), davisEnt({ x: 400, Ts: t >= 3 ? 60 : 0 })];
      },
      decide: (t) => (t === 1 ? new Promise((r) => { resolveThreat = r; }) : new Promise(() => {})),
    });
    assert.equal(threatDrop.counts.droppedDelayed, 1, 'immediate threat-change reply discarded');
    assert.equal(threatDrop.taps.filter((x) => x.tick === 3).length, 0, 'immediate threat-change emits zero tap keys');
    assert.deepStrictEqual(threatDrop.holds.find((x) => x.tick === 3)?.keys, [], 'immediate threat-change holds zero keys');

    // Defensive takeover on settle tick emits zero model keys (only reflex defend)
    let resolveDef;
    const defDrop = await runScripted({
      frames: (t) => {
        if (t === 3) resolveDef?.({ action: 'close_distance' });
        const base = [woodyEnt(), davisEnt({ x: 400 })];
        const x = t === 1 ? 260 : t === 2 ? 245 : 150;
        base.push({ slot: 52, type: 1, id: 202, name: 'rudolf_weapon', x, y: 0, z: 300, Ts: 40, As: 1, group: 1, dh: -1 });
        return base;
      },
      decide: (t) => (t === 1 ? new Promise((r) => { resolveDef = r; }) : new Promise(() => {})),
    });
    assert.equal(defDrop.counts.droppedDelayed, 1, 'immediate defensive-takeover reply discarded');
    assert.equal(defDrop.rows.find((r) => r.tick === 3)?.source, 'reflex', 'reflex holds the keys on takeover tick');
    assert.deepStrictEqual(defDrop.holds.find((x) => x.tick === 3)?.keys, [P4_KEYS.defend], 'only reflex defend held, zero model keys');
  }

  // 4d. Deferred route: unchanged executes; same-tick threat change / queued invalidation emits zero keys
  {
    let resolveSecond;
    let calls = 0;
    const defInvalid = await runScripted({
      seconds: 0.35,
      frames: (t) => {
        if (t === 3) resolveSecond?.({ action: 'close_distance' });
        return [woodyEnt(), davisEnt({ x: 400, Ts: t >= 3 ? 60 : 0 })];
      },
      decide: () => {
        calls++;
        if (calls === 1) return Promise.resolve({ action: 'special_teleport_to_enemy' });
        if (calls === 2) return new Promise((r) => { resolveSecond = r; });
        return new Promise(() => {});
      },
      onTick: (row, kb) => { if (row.tick === 2) kb.unseen = []; },
    });
    assert.equal(defInvalid.counts.deferred ?? 0, 0, 'deferred reply settling on threat-change tick is discarded before queuing');
    assert.ok((defInvalid.counts.droppedDelayed ?? 0) >= 1, 'deferred reply settling on threat-change tick increments droppedDelayed');
    assert.ok(!defInvalid.rows.some((r) => r.action === 'close_distance'), 'invalidated deferred action never dispatches');
    assert.equal(defInvalid.taps.filter((x) => x.tick >= 3).length, 0);
    assert.ok(defInvalid.holds.filter((x) => x.tick >= 3).every((x) => x.keys.length === 0), 'zero keys emitted after deferred invalidation');

    // Queued in deferred first (tick 3, while the dash-in is still running),
    // then invalidated at tick 4 when the threat changes before dispatch.
    let resolveQueued;
    let calls2 = 0;
    const queuedInvalid = await runScripted({
      seconds: 0.4,
      frames: (t) => {
        if (t === 3) resolveQueued?.({ action: 'close_distance' });
        return [woodyEnt(), davisEnt({ x: 400, Ts: t >= 4 ? 60 : 226 })];
      },
      decide: () => {
        calls2++;
        if (calls2 === 1) return Promise.resolve({ action: 'dash_attack' });
        if (calls2 === 2) return new Promise((r) => { resolveQueued = r; });
        return new Promise(() => {});
      },
      onTick: (row, kb) => { if (row.tick === 2) kb.unseen = []; },
    });
    assert.equal(queuedInvalid.counts.deferred, 1, 'answer settling mid-typing queues into deferred');
    assert.ok((queuedInvalid.counts.droppedDelayed ?? 0) >= 1, 'queued deferred discarded when threat changes before dispatch');
    assert.ok(!queuedInvalid.rows.some((r) => r.action === 'close_distance'), 'invalidated queued deferred emits zero keys');
    assert.equal(queuedInvalid.taps.filter((x) => x.tick >= 4).length, 0, 'zero keys emitted after deferred invalidation');
  }

  // 4e. Kept-setup route: threat change on settle tick skips keptSetup & emits zero keys; standing from keptSetup also guarded
  {
    let resolveKept;
    let calls = 0;
    const keptInvalid = await runScripted({
      seconds: 0.25,
      frames: (t) => {
        if (t === 3) resolveKept?.({
          action: 'close_distance',
          answers: { action: { probabilities: { dash_attack: 0.8, close_distance: 1 } } },
        });
        return [woodyEnt(), davisEnt({ x: 400, Ts: t >= 3 ? 60 : 0 })];
      },
      decide: () => {
        calls++;
        if (calls === 1) return Promise.resolve({ action: 'dash_attack' });
        if (calls === 2) return new Promise((r) => { resolveKept = r; });
        return new Promise(() => {});
      },
    });
    assert.equal(keptInvalid.counts.keptSetup ?? 0, 0, 'kept-setup must not fire on threat-change tick');
    assert.ok((keptInvalid.counts.droppedDelayed ?? 0) >= 1, 'kept-setup reply invalidated on threat-change tick');

    // Kept-setup succeeds on unchanged tick 3, then standing is invalidated after defensive reflex on tick 4 -> wait on tick 5
    let resolveKept2;
    let calls2 = 0;
    const keptStanding = await runScripted({
      seconds: 0.3,
      frames: (t) => {
        if (t === 3) resolveKept2?.({
          action: 'close_distance',
          answers: { action: { probabilities: { dash_attack: 0.8, close_distance: 1 } } },
        });
        return [woodyEnt(), davisEnt({ x: t === 4 ? 140 : 400, Ts: t === 4 ? 60 : 0 })];
      },
      decide: () => {
        calls2++;
        if (calls2 === 1) return Promise.resolve({ action: 'dash_attack' });
        if (calls2 === 2) return new Promise((r) => { resolveKept2 = r; });
        return new Promise(() => {});
      },
    });
    assert.equal(keptStanding.counts.keptSetup, 1, 'unchanged context triggers keptSetup');
    assert.equal(keptStanding.rows.find((r) => r.tick === 5)?.action, 'wait', 'keptSetup standing invalidated after reflex');
    assert.equal(keptStanding.taps.filter((x) => x.tick === 5).length, 0, 'invalidated keptSetup standing emits zero tap keys');
    assert.deepStrictEqual(keptStanding.holds.find((x) => x.tick === 5)?.keys, [], 'invalidated keptSetup standing holds zero keys');
  }

  // 4f. Landing route: survives expected landing and rolls on frame 215; invalidated on threat change emits zero keys
  {
    // Expected landing: flipping frame 100 -> FLIP_LANDING 215 still rolls!
    let resolveLand;
    let calls = 0;
    const landOk = await runScripted({
      seconds: 0.2,
      frames: (t) => {
        if (t === 2) resolveLand?.({ action: 'land_roll' });
        return [woodyEnt({ Ts: t === 1 ? 100 : 215 }), davisEnt({ x: 400 })];
      },
      decide: () => {
        calls++;
        if (calls === 1) return new Promise((r) => { resolveLand = r; });
        return new Promise(() => {});
      },
    });
    assert.equal(landOk.counts.landings?.land_roll, 1, 'valid land_roll survives expected landing onto frame 215');
    assert.ok(landOk.taps.some((x) => x.tick === 2 && x.key === P4_KEYS.defend), 'land_roll taps defend on frame 215');

    // Threat change on frame 215 when land_roll settles: zero keys!
    let resolveLandDrop;
    let callsDrop = 0;
    const landDrop = await runScripted({
      seconds: 0.2,
      frames: (t) => {
        if (t === 2) resolveLandDrop?.({ action: 'land_roll' });
        return [woodyEnt({ Ts: t === 1 ? 100 : 215 }), davisEnt({ x: 400, Ts: t >= 2 ? 60 : 0 })];
      },
      decide: () => {
        callsDrop++;
        if (callsDrop === 1) return new Promise((r) => { resolveLandDrop = r; });
        return new Promise(() => {});
      },
    });
    assert.equal(landDrop.counts.landings?.land_roll ?? 0, 0, 'invalidated land_roll does not roll on frame 215');
    assert.ok((landDrop.counts.droppedDelayed ?? 0) >= 1);
    assert.equal(landDrop.taps.filter((x) => x.tick === 2).length, 0, 'invalidated landing reply emits zero tap keys on frame 215');
    assert.deepStrictEqual(landDrop.holds.find((x) => x.tick === 2)?.keys, [], 'invalidated landing reply holds zero keys on frame 215');

    // Settled before landing, then threat change on frame 215: zero keys!
    let resolveLandPre;
    let callsPre = 0;
    const landPreDrop = await runScripted({
      seconds: 0.25,
      frames: (t) => {
        if (t === 2) resolveLandPre?.({ action: 'land_roll' });
        return [woodyEnt({ Ts: t <= 2 ? 100 : 215 }), davisEnt({ x: 400, Ts: t >= 3 ? 60 : 0 })];
      },
      decide: () => {
        callsPre++;
        if (callsPre === 1) return new Promise((r) => { resolveLandPre = r; });
        return new Promise(() => {});
      },
    });
    assert.equal(landPreDrop.counts.landings?.land_roll ?? 0, 0, 'stored landing invalidated by threat change on frame 215');
    assert.equal(landPreDrop.taps.filter((x) => x.tick === 3).length, 0, 'stored landing emits zero tap keys on frame 215');
    assert.deepStrictEqual(landPreDrop.holds.find((x) => x.tick === 3)?.keys, [], 'stored landing holds zero keys on frame 215');
  }

  // 4g. Unplanned roll_away does not set rollUntil or suppress defence reflexes; Dennis shooting invalidates on start
  {
    // No enemy -> planAction('roll_away') returns null -> rollUntil stays 0 -> reflex on tick 3 is NOT suppressed
    let resolveRoll;
    let calls = 0;
    const noPlanRoll = await runScripted({
      seconds: 0.2,
      frames: (t) => {
        if (t === 2) resolveRoll?.({ action: 'roll_away' });
        const ents = [woodyEnt()];
        if (t >= 3) ents.push(davisEnt({ x: 140, Ts: 60 }));
        return ents;
      },
      decide: () => {
        calls++;
        if (calls === 1) return new Promise((r) => { resolveRoll = r; });
        return new Promise(() => {});
      },
    });
    assert.equal(noPlanRoll.rows.find((r) => r.tick === 2)?.action, 'roll_away');
    assert.equal(noPlanRoll.rows.find((r) => r.tick === 3)?.source, 'reflex', 'unplanned roll_away must not set rollUntil or suppress block_swing');

    // Planned roll_away (enemy present) DOES set rollUntil and suppresses block_swing on tick 3
    let resolvePlannedRoll;
    let callsPlanned = 0;
    const plannedRoll = await runScripted({
      seconds: 0.2,
      frames: (t) => {
        if (t === 2) resolvePlannedRoll?.({ action: 'roll_away' });
        return [woodyEnt({ x: 400 }), davisEnt({ x: 440, Ts: t >= 3 ? 60 : 0 })];
      },
      decide: () => {
        callsPlanned++;
        if (callsPlanned === 1) return new Promise((r) => { resolvePlannedRoll = r; });
        return new Promise(() => {});
      },
    });
    assert.equal(plannedRoll.rows.find((r) => r.tick === 3)?.source, 'student', 'planned roll_away sets rollUntil and keeps ownership');

    // Dennis starting chasing-ball shooting wind-up (frame 298) on settle tick invalidates pre-wind-up reply
    let resolveShoot;
    const shootDrop = await runScripted({
      seconds: 0.2,
      frames: (t) => {
        if (t === 3) resolveShoot?.({ action: 'close_distance' });
        return [woodyEnt(), { ...davisEnt({ id: 9, name: 'Dennis', x: 400 }), Ts: t >= 3 ? 298 : 0 }];
      },
      decide: (t) => (t === 1 ? new Promise((r) => { resolveShoot = r; }) : new Promise(() => {})),
    });
    assert.equal(shootDrop.counts.droppedDelayed, 1, 'enemy projectile wind-up (shooting) invalidates pre-cast reply');
    assert.equal(shootDrop.taps.filter((x) => x.tick === 3).length, 0, 'invalidated reply on shooting wind-up emits zero tap keys');
    assert.deepStrictEqual(shootDrop.holds.find((x) => x.tick === 3)?.keys, [], 'invalidated reply on shooting wind-up holds zero keys');
  }
}

console.log('menu dispatch checks: ok');
