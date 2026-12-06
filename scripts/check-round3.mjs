import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { offer } from '../src/executor/policies.mjs';
import { readArena, semanticState, enemyHitWindow, ownProjectiles } from '../src/state/arena.mjs';
import { threatSnapshot, canAnswerOwnReflex, shouldDropDelayedAnswer } from '../src/executor/loop.mjs';
import { ROLL_START_TICKS } from '../src/executor/actions.mjs';
import { profileFor } from '../src/lf2data/tables.mjs';

const savedAt = (run, tick) => readFileSync(`runs/${run}/judgements.jsonl`, 'utf8')
  .split('\n').filter(Boolean).map(JSON.parse).find((r) => r.tick === tick);

// 1. Saved asks: hide attacks that can't land
{
  // 00-46-57 tick 258: Henry vs falling Rudolf (lands in 9 ticks); attacks arriving after landing are withheld.
  const r258 = savedAt('2026-12-05T00-46-57', 258);
  assert.ok(r258?.arena, '00-46-57 tick 258 missing');
  const ex258 = {};
  const o258 = offer(r258.arena, profileFor('Henry'), ex258);
  for (const k of ['shoot', 'rush_attack', 'dash_attack', 'run_attack', 'special_blastpush', 'special_super_arrow', 'special_multiple_shot', 'special_sonata_of_the_death']) {
    assert.ok(!(k in o258), `00-46-57 t258 must hide ${k}`);
    assert.ok(ex258.withheld.some((w) => w.option === k && w.rule === 'targetDown' && /after the falling enemy lands/.test(w.because)),
      `00-46-57 t258 withheld reason for ${k}`);
  }
  assert.ok('wait' in o258 && 'defend' in o258, 'non-attacks stay on 00-46-57 t258');

  // 00-57-11 tick 380: Rudolf vs falling John; fall-20 shots/follow-ups hidden as too weak.
  const r380 = savedAt('2026-12-05T00-57-11', 380);
  const ex380 = {};
  const o380 = offer(r380.arena, profileFor('Rudolf'), ex380);
  for (const k of ['shoot', 'then_punch', 'special_ninja_stars', 'rush_attack']) {
    assert.ok(!(k in o380), `00-57-11 t380 must hide weak-fall ${k}`);
    assert.ok(ex380.withheld.some((w) => w.option === k && w.rule === 'targetDown' && /too weak/.test(w.because)),
      `00-57-11 t380 weak-fall reason for ${k}`);
  }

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
  assert.ok(!('special_ninja_stars' in o1125) && !('special_leap_attack' in o1125), '09-13-14 t1125 hides striking specials');
  assert.ok('special_shadow_clones' in o1125 && 'special_invisibility' in o1125, '09-13-14 t1125 keeps non-striking utilities');
  const st1125 = semanticState({ arena: r1125.arena, profile: profileFor('Rudolf') });
  assert.equal(st1125.own_projectiles?.length, 2, '09-13-14 t1125 shows both live Rudolf stars in flight');
  assert.equal(st1125.threats[0].hittable_in_ticks, 32, 'lying hittable_in_ticks includes 15-tick get-up blink');

  // Rising-enemy ask from John's games (08-49-09 t542 & t692): attacks arriving during get-up blink hidden; shield & heal stay.
  const r542 = savedAt('2026-12-05T08-49-09', 542);
  const ex542 = {};
  const o542 = offer(r542.arena, profileFor('John'), ex542);
  for (const k of ['dash_attack', 'run_attack', 'rush_attack', 'punch']) {
    assert.ok(!(k in o542), `08-49-09 t542 must hide ${k} arriving before rising enemy can be hit`);
    assert.ok(ex542.withheld.some((w) => w.option === k && w.rule === 'targetDown' && /before the enemy can be hit/.test(w.because)),
      `08-49-09 t542 rising withheld reason for ${k}`);
  }
  assert.ok('special_energy_shield' in o542 && 'special_heal_self' in o542, 'shield and heal stay on rising enemy');

  // John vs falling Woody (09-16-29 t728): punch hidden as too weak, shield & heal stay.
  const r728 = savedAt('2026-12-05T09-16-29', 728);
  const o728 = offer(r728.arena, profileFor('John'));
  assert.ok(!('punch' in o728) && !('dash_attack' in o728), '09-16-29 t728 hides weak/late attacks');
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

  // Boxless falling frame 185 (bdy: []) treated as lying/unhittable even if doing label is not knocked_down.
  const boxlessWin = enemyHitWindow(foeBase({ frame: 185, doing: 'falling' }));
  assert.equal(boxlessWin.lying, true, 'boxless falling frame 185 is unhittable (lying)');
  assert.ok(boxlessWin.hittableIn >= 45, 'frame 185 hittableIn spans 185 -> 230 -> 219 + 15 blink');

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

// 4. Delayed-answer dropping in loop.mjs (08-50-35 ticks 586-591 and 00-46-57 ticks 60-71 shapes)
{
  const woodyProf = profileFor('Woody');
  const henryProf = profileFor('Henry');
  const makeArena = (me, foe, { items = [], energy = [] } = {}) => ({
    me, threats: [foe], allies: [], held: null, items, energy, ownEnergy: [], walls: [],
    flying: [...items, ...energy].filter((i) => i.hostile), nearest: foe.gap, answerTicks: 3,
  });

  // Shape A: 08-50-35 ticks 586-591 (Woody vs Deep)
  // Ask sent at t=586 (tMs=1000) while deep_ball slot 52 is at range 143; reflex engages at t=589 (tMs=1100);
  // delayed special_energy_blast answer arrives at t=591 (tMs=1160) while deep_ball is at range 53.
  const woody = { id: 10, name: 'Woody', frame: 110, waiting: 0, x: 400, y: 0, z: 400, facing: 'right', mp: 450, hp: 400, hpMax: 500, team: 10 };
  const deep = { slot: 11, id: 1, name: 'Deep', frame: 0, waiting: 0, x: 700, y: 0, z: 400, dx: 300, dz: 0, dy: 0, gap: 300, zGap: 0, yGap: 0, range: 300, side: 'right', infront: true, aligned: true, onScreen: true, facing: 'left', hp: 400, mp: 300, doing: 'neutral' };
  const ballAt586 = { slot: 52, id: 203, name: 'deep_ball', energy: true, frame: 1, x: 543, z: 400, dx: 143, dz: 0, range: 143, inFlight: true, closing: true, hostile: true, speed: 15, pace: 15, vz: 0 };
  const ballAt591 = { ...ballAt586, x: 453, dx: 53, range: 53 };
  const arena586 = makeArena({ ...woody, frame: 8 }, deep, { energy: [ballAt586] });
  const arena591 = makeArena(woody, deep, { energy: [ballAt591] });
  const asked586 = { action: 'special_energy_blast', askedAtMs: 1000, askedThreats: threatSnapshot(arena586) };
  const reflex591 = { kind: 'block_thrown', action: 'defend', slot: 52, thrown: true, eta: 3 };
  assert.equal(canAnswerOwnReflex({
    over: false, reflex: reflex591, answered: asked586, since: 830, nowMs: 1160,
    source: 'reflex', reflexStartedAtMs: 1100, reflexSlotStartedAtMs: 1100,
  }), false, '08-50-35 t591: pre-reflex special_energy_blast must NOT cancel active block_thrown');
  assert.equal(shouldDropDelayedAnswer(asked586, {
    arena: arena591, profile: woodyProf, reflex: reflex591, reflexHandledAtMs: 1130,
  }), true, '08-50-35 t591: delayed special_energy_blast dropped while reflex handles deep_ball');

  // Shape B: 00-46-57 ticks 60-71 (Henry vs Rudolf)
  // Ask sent at t=64 (tMs=2000) seeing star 55 (range 31) and star 53 (range 140);
  // reflex blocks star 53 starting at t=66 (tMs=2066); delayed special_blastpush lands at t=69 (tMs=2160).
  const henry = { id: 4, name: 'Henry', frame: 110, waiting: 0, x: 400, y: 0, z: 400, facing: 'right', mp: 253, hp: 400, hpMax: 500, team: 10 };
  const rudolf = { slot: 11, id: 5, name: 'Rudolf', frame: 0, waiting: 0, x: 700, y: 0, z: 400, dx: 300, dz: 0, dy: 0, gap: 300, zGap: 0, yGap: 0, range: 300, side: 'right', infront: true, aligned: true, onScreen: true, facing: 'left', hp: 400, mp: 300, doing: 'neutral' };
  const star55 = { slot: 55, id: 202, name: 'rudolf_weapon', frame: 41, x: 431, z: 400, dx: 31, dz: 0, range: 31, inFlight: true, hurts: true, closing: true, hostile: true, speed: 18, pace: 18, vz: 0 };
  const star53Far = { slot: 53, id: 202, name: 'rudolf_weapon', frame: 40, x: 540, z: 400, dx: 140, dz: 0, range: 140, inFlight: true, hurts: true, closing: true, hostile: true, speed: 18, pace: 18, vz: 0 };
  const star53Near = { ...star53Far, x: 456, dx: 56, range: 56 };
  const arena64 = makeArena(henry, rudolf, { items: [star55, star53Far] });
  const arena69 = makeArena(henry, rudolf, { items: [star53Near] });
  const asked64 = { action: 'special_blastpush', askedAtMs: 2000, askedThreats: threatSnapshot(arena64) };
  const reflex69 = { kind: 'block_thrown', action: 'defend', slot: 53, thrown: true, eta: 3 };
  assert.equal(canAnswerOwnReflex({
    over: false, reflex: reflex69, answered: asked64, since: 1960, nowMs: 2160,
    source: 'reflex', reflexStartedAtMs: 1700, reflexSlotStartedAtMs: 2066,
  }), false, '00-46-57 t69: pre-reflex blastpush must NOT cancel block_thrown on star 53');
  assert.equal(shouldDropDelayedAnswer(asked64, {
    arena: arena69, profile: henryProf, reflex: reflex69, reflexHandledAtMs: 2130,
  }), true, '00-46-57 t69: delayed blastpush dropped while star 53 is incoming');

  // Even between reflex blocks (reflex=null at t=60), stashed standing blastpush is dropped while next star is still inbound.
  assert.equal(shouldDropDelayedAnswer(asked64, {
    arena: arena69, profile: henryProf, reflex: null, reflexHandledAtMs: 2130,
  }), true, '00-46-57 t60/64: stashed blastpush dropped while another star is inbound');

  // Counter-case 1: Once all threats are gone, a delayed defend/roll is dropped, whereas a valid attack on a standing enemy is kept.
  const arenaClear = makeArena({ ...henry, frame: 0 }, rudolf, {});
  assert.equal(shouldDropDelayedAnswer({ action: 'defend', askedAtMs: 2000, askedThreats: threatSnapshot(arena64) }, {
    arena: arenaClear, profile: henryProf, reflex: null, reflexHandledAtMs: 2130,
  }), true, 'stale defend dropped once threat is gone');
  assert.equal(shouldDropDelayedAnswer({ action: 'shoot', askedAtMs: 2000, askedThreats: threatSnapshot(arena64) }, {
    arena: arenaClear, profile: henryProf, reflex: null, reflexHandledAtMs: 2130,
  }), false, 'valid attack on open standing enemy kept once threat is gone');

  // Counter-case 2: Delayed attack dropped if enemy was knocked down meanwhile (no longer offered).
  const arenaDown = makeArena({ ...henry, frame: 0 }, { ...rudolf, frame: 230, doing: 'knocked_down' }, {});
  assert.equal(shouldDropDelayedAnswer({ action: 'shoot', askedAtMs: 2000, askedThreats: threatSnapshot(arena64) }, {
    arena: arenaDown, profile: henryProf, reflex: null, reflexHandledAtMs: 2130,
  }), true, 'delayed attack dropped if enemy is now knocked down');

  // Counter-case 3: Reflex fallback preserved — roll_away with eta >= ROLL_START_TICKS is NOT dropped.
  assert.equal(shouldDropDelayedAnswer({ action: 'roll_away', askedAtMs: 1000, askedThreats: threatSnapshot(arena586) }, {
    arena: arena586, profile: woodyProf,
    reflex: { kind: 'block_thrown', action: 'defend', slot: 52, thrown: true, eta: ROLL_START_TICKS },
    reflexHandledAtMs: 1050,
  }), false, 'roll_away reflex fallback with eta >= ROLL_START_TICKS preserved');
}

console.log('round 3 checks: ok');
