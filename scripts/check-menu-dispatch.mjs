import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { offer } from '../src/executor/policies.mjs';
import { readArena, semanticState, enemyHitWindow, ownProjectiles } from '../src/state/arena.mjs';
import { createInvalidationCounter, isStampValid, runLoop, STALE_MS, hitClose } from '../src/executor/loop.mjs';
import { P4_KEYS } from '../src/executor/keyboard.mjs';
import { framesFor, profileFor, idFor } from '../src/lf2data/tables.mjs';
import { drainFrames, nextWindow, findLink } from '../src/lf2data/frames.mjs';
import { drainOptions } from '../src/state/options.mjs';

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
  assert.match(o258.special_super_arrow ?? '', /Fall meter \+[0-9]+\./, 't258 arrow carries its raw fall');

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
  // John is mid-jump here (frame 212, 55 up), so the ask gets the air menu (12-19): no ground moves, and the jump
  // attack is held back by the same rule while the enemy gets up.
  const o542 = offer(r542.arena, profileFor('John'), ex542);
  for (const k of ['dash_attack', 'run_attack', 'punch', 'special_energy_shield', 'special_heal_self', 'close_distance', 'defend']) {
    assert.ok(!(k in o542), `08-49-09 t542 (in the air) offers no ground move ${k}`);
  }
  assert.ok(!('jump_attack' in o542), '08-49-09 t542 hides the jump attack arriving before the rising enemy can be hit');
  assert.ok(ex542.withheld.some((w) => w.option === 'jump_attack' && w.rule === 'targetDown' && /before the enemy can be hit/.test(w.because)),
    '08-49-09 t542 rising withheld reason for the jump attack');
  // Still rising, so this is the jump's first question (ledger L23): wait, and no landing moves yet.
  assert.ok('wait' in o542, '08-49-09 t542 air menu has wait');
  for (const k of ['land_roll', 'land_dash_away', 'land_dash_toward']) assert.ok(!(k in o542), `08-49-09 t542 take-off question has no ${k}`);
  // The same jump about to land: its second question holds the landing moves and wait only.
  const o542land = offer({ ...r542.arena, me: { ...r542.arena.me, y: -10, vy: 8 } }, profileFor('John'));
  assert.deepEqual(Object.keys(o542land).sort(), ['land_dash_away', 'land_dash_toward', 'land_roll', 'wait'],
    '08-49-09 t542 about to land: the landing moves and wait only');
  // The same moment with John standing: the ground menu hides the attacks that would arrive too early.
  const ground542 = { ...r542.arena, me: { ...r542.arena.me, frame: 0, y: 0, vy: 0 } };
  const exG = {};
  const oG = offer(ground542, profileFor('John'), exG);
  for (const k of ['dash_attack', 'run_attack', 'punch']) {
    assert.ok(!(k in oG), `08-49-09 t542 standing must hide ${k} arriving before rising enemy can be hit`);
    assert.ok(exG.withheld.some((w) => w.option === k && w.rule === 'targetDown' && /before the enemy can be hit/.test(w.because)),
      `08-49-09 t542 standing: rising withheld reason for ${k}`);
  }
  assert.ok('special_energy_shield' in oG && 'special_heal_self' in oG, 'shield and heal stay on rising enemy');
  assert.ok(!('land_roll' in oG), 'no landing moves on the ground');

  // John vs falling Woody (09-16-29 t728): weak punch and dash attack stay offered, shield & heal stay.
  const r728 = savedAt('2026-12-05T09-16-29', 728);
  const ex728 = {};
  const o728 = offer(r728.arena, profileFor('John'), ex728);
  assert.ok('punch' in o728 && 'dash_attack' in o728, '09-16-29 t728 offers weak/late attacks on a falling enemy');
  assert.match(o728.punch ?? '', /Fall meter \+20\./, 't728 punch carries its raw fall');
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
  assert.ok('then_teleport_to_enemy' in woodyLying && !('then_teleport_to_friend' in woodyLying), 'the non-striking teleport to the enemy stays while he lies down; the one to an ally is never offered (12-14)');

  // The air menus (the owner, 12-18/19): in a jump or a flip only what can still start there; no ground moves.
  const GROUND = ['punch', 'defend', 'close_distance', 'run_in', 'run_out', 'dash_attack', 'run_attack', 'jump_up', 'jump_over',
    'jump_back', 'roll_away', 'shoot'];
  const noGround = (opts, what) => {
    for (const k of GROUND) assert.ok(!(k in opts), `${what}: no ground move ${k}`);
    assert.ok(!Object.keys(opts).some((k) => k.startsWith('special_')), `${what}: no special started from the ground`);
  };
  const foeUp = foeBase({ x: 200, dx: 200, gap: 200, range: 200 });
  const woodyAir = offer(wrap(meWoodyJump, foeUp), profileFor('Woody'));
  noGround(woodyAir, 'Woody in a jump');
  // A plain jump's two questions (ledger L23): the moves in the air first, the landing moves a reply's time before touchdown.
  for (const k of ['jump_attack', 'then_teleport_to_enemy', 'wait']) assert.ok(k in woodyAir, `Woody in a jump is offered ${k}`);
  for (const k of ['land_roll', 'land_dash_away', 'land_dash_toward']) assert.ok(!(k in woodyAir), `Woody's take-off question has no ${k}`);
  const woodyLanding = offer(wrap({ ...meWoodyJump, y: -10, vy: 8 }, foeUp), profileFor('Woody'));
  assert.deepEqual(Object.keys(woodyLanding).sort(), ['land_dash_away', 'land_dash_toward', 'land_roll', 'wait'],
    "Woody's landing question: the landing moves and wait, no jump attack or teleport");
  assert.match(woodyAir.jump_attack, /^Attack in the air\. It hits \d+ ticks after the keys\./, 'the jump attack reads as pressed in the air');
  assert.ok(!/Jump straight up|straight up from where you stand/.test(woodyAir.jump_attack), 'no take-off in the air text');
  const meHenryJump = { ...meWoodyJump, id: 4, name: 'Henry' };
  const henryAir = offer(wrap(meHenryJump, foeUp), profileFor('Henry'));
  noGround(henryAir, 'Henry in a jump');
  assert.match(henryAir.jump_attack ?? '', /^MP cost 20\. .*Fire from the air, angled down\./, 'Henry fires his arrow from the air, angled down, at its MP cost');
  assert.ok(!/Reaches/.test(henryAir.jump_attack), 'no reach number from the air (it depends on the height)');
  const meRudolfFlip = { ...meWoodyJump, id: 5, name: 'Rudolf', frame: 108, y: -40, vy: 2 };
  const rudolfFlip = offer(wrap(meRudolfFlip, foeUp), profileFor('Rudolf'));
  noGround(rudolfFlip, 'Rudolf mid-flip');
  assert.ok(!('jump_attack' in rudolfFlip), 'no jump attack from a flip');
  for (const k of ['then_leap_attack', 'land_roll', 'land_dash_away', 'land_dash_toward', 'wait']) assert.ok(k in rudolfFlip, `Rudolf mid-flip is offered ${k}`);
  const davisFlip = offer(wrap({ ...meRudolfFlip, id: 11, name: 'Davis', frame: 100 }, foeUp), profileFor('Davis'));
  assert.deepEqual(Object.keys(davisFlip).sort(), ['land_dash_away', 'land_dash_toward', 'land_roll', 'wait'], 'a plain flip offers the landing moves and wait only');
  const blade = { id: 124, name: 'weapon9', slot: 50 };
  const davisJumpKnife = offer({ ...wrap({ ...meWoodyJump, id: 11, name: 'Davis' }, foeUp), held: blade }, profileFor('Davis'));
  assert.match(davisJumpKnife.jump_attack ?? '', /^Swing your blade in the air/, 'a held light weapon swings in the air');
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
  // New geometry keys (distance, side, line, line_gap) match danger flying rows on every row.
  for (const s of liveShots) {
    assert.equal(typeof s.distance, 'number', 'own_projectiles carries numeric distance');
    assert.ok(s.side === 'front' || s.side === 'behind', 'own_projectiles carries front/behind side');
    assert.equal(s.line, 'on your line', 'own_projectiles carries line');
    assert.equal(s.line_gap, 0, 'own_projectiles carries line_gap');
  }
  assert.equal(st242.own_projectiles[0].distance, 56, '00-46-57 t242 arrow distance');
  assert.equal(st242.own_projectiles[0].side, 'front', '00-46-57 t242 arrow side');
  assert.equal(st242.own_projectiles[0].line, 'on your line', '00-46-57 t242 arrow line');
  assert.equal(st242.own_projectiles[0].line_gap, 1, '00-46-57 t242 arrow line_gap');

  // 3b. Fixed numbers in own_projectiles (Item 2): whirlwind, homing, hit_a drain, Z-drift/fans,
  // stationary columns, live-speed thrown weapons, Louis group-0 armour, and legacy missing fields.
  const mkMe = (over = {}) => ({ slot: 0, id: 8, name: 'Freeze', x: 200, y: 0, z: 400, facing: 'right', team: 10, hp: 500, hpMax: 500, mp: 500, frame: 0, waiting: 0, ...over });
  const mkFoe = (over = {}) => ({ slot: 11, id: 11, name: 'Davis', x: 350, y: 0, z: 400, dx: 150, dz: 0, dy: 0, gap: 150, zGap: 0, yGap: 0, range: 150, side: 'right', infront: true, aligned: true, onScreen: true, facing: 'left', hp: 500, mp: 500, frame: 0, waiting: 0, doing: 'neutral', ...over });
  const mkArena = (me, foe, extra = {}) => ({ me, threats: [foe], allies: [], held: null, items: [], energy: [], ownEnergy: [], walls: [], flying: [], nearest: foe.gap, answerTicks: 3, ...extra });

  // Freeze whirlwind: spawned facing reversed (left) with dvx=-2 moves forward (right); child f170 deduplicated.
  const whirl = ownProjectiles(mkArena(mkMe(), mkFoe({ x: 320 }), {
    ownEnergy: [
      { slot: 50, id: 212, name: 'freeze_column', frame: 153, x: 220, z: 400, dx: 20, dz: 0, range: 20, infront: true, facing: 'left', hp: 500, energy: true },
      { slot: 51, id: 212, name: 'freeze_column', frame: 170, x: 220, z: 401, dx: 20, dz: 1, range: 20, infront: true, facing: 'left', hp: 500, energy: true },
    ],
  }));
  assert.equal(whirl.length, 1, 'Freeze whirlwind shows one row (child f170 deduplicated)');
  assert.equal(whirl[0].what, 'a whirlwind');
  assert.equal(whirl[0].distance, 20);
  assert.equal(whirl[0].side, 'front');
  assert.equal(whirl[0].line, 'on your line');
  assert.equal(whirl[0].line_gap, 0);
  assert.ok(whirl[0].arrives_in_ticks > 0 && whirl[0].arrives_in_ticks < 20, `whirlwind eta reasonable (${whirl[0].arrives_in_ticks})`);
  assert.equal(ownProjectiles(mkArena(mkMe(), mkFoe({ x: 80 }), {
    ownEnergy: [{ slot: 50, id: 212, name: 'freeze_column', frame: 153, x: 220, z: 400, dx: 20, dz: 0, range: 20, infront: true, facing: 'left', hp: 500, energy: true }],
  })).length, 0, 'Freeze whirlwind ignores enemy behind it');

  // Dennis chaser & John disk: no arrives_in_ticks: 0 after passing or once homing ended.
  assert.equal(ownProjectiles(mkArena(mkMe({ id: 9, name: 'Dennis' }), mkFoe({ x: 350 }), {
    ownEnergy: [{ slot: 50, id: 215, name: 'dennis_chase', frame: 1, x: 500, z: 400, dx: 300, dz: 0, range: 300, infront: true, facing: 'right', hp: 0, energy: true }],
  })).length, 0, 'spent Dennis chaser past enemy is dropped');
  const turningChase = ownProjectiles(mkArena(mkMe({ id: 9, name: 'Dennis' }), mkFoe({ x: 350 }), {
    ownEnergy: [{ slot: 50, id: 215, name: 'dennis_chase', frame: 1, x: 500, z: 400, dx: 300, dz: 0, range: 300, infront: true, facing: 'right', hp: 400, energy: true }],
  }));
  assert.equal(turningChase.length, 1, 'active Dennis chaser with enough HP can turn back');
  assert.ok(turningChase[0].arrives_in_ticks > 20, `turning chaser does not report 0 (got ${turningChase[0].arrives_in_ticks})`);
  assert.equal(ownProjectiles(mkArena(mkMe({ id: 2, name: 'John' }), mkFoe({ x: 350 }), {
    ownEnergy: [{ slot: 50, id: 214, name: 'john_biscuit', frame: 4, x: 500, z: 400, dx: 300, dz: 0, range: 300, infront: true, facing: 'right', hp: 0, energy: true }],
  })).length, 0, 'spent John disk (f4) past enemy is dropped');
  assert.equal(ownProjectiles(mkArena(mkMe({ id: 2, name: 'John' }), mkFoe({ x: 500, z: 440 }), {
    ownEnergy: [{ slot: 50, id: 214, name: 'john_biscuit', frame: 4, x: 300, z: 400, dx: 100, dz: 0, range: 100, infront: true, facing: 'right', hp: 0, energy: true }],
  })).length, 0, 'spent John disk (f4) off line is dropped');

  // Deep sword wave cannot arrive past its hit_a HP drain range (~150 px).
  assert.equal(ownProjectiles(mkArena(mkMe({ id: 1, name: 'Deep' }), mkFoe({ x: 550 }), {
    ownEnergy: [{ slot: 50, id: 203, name: 'deep_ball', frame: 0, x: 200, z: 400, dx: 0, dz: 0, range: 0, infront: true, facing: 'right', hp: 500, energy: true }],
  })).length, 0, 'Deep sword wave 350 away dies before arrival');
  assert.equal(ownProjectiles(mkArena(mkMe({ id: 1, name: 'Deep' }), mkFoe({ x: 350 }), {
    ownEnergy: [{ slot: 50, id: 203, name: 'deep_ball', frame: 0, x: 200, z: 400, dx: 0, dz: 0, range: 0, infront: true, facing: 'right', hp: 500, energy: true }],
  })).length, 1, 'Deep sword wave 150 away still arrives');

  // Z-drifting balls (Woody hit_j=51) and fan shots (Henry 5 arrows) judged at arrival.
  assert.equal(ownProjectiles(mkArena(mkMe({ id: 10, name: 'Woody' }), mkFoe({ x: 560, z: 400 }), {
    ownEnergy: [{ slot: 50, id: 206, name: 'woody_ball', frame: 0, x: 200, z: 400, dx: 0, dz: 0, range: 0, infront: true, facing: 'right', hp: 500, energy: true }],
  })).length, 0, 'Woody drifting ball misses far on-line enemy');
  assert.equal(ownProjectiles(mkArena(mkMe({ id: 10, name: 'Woody' }), mkFoe({ x: 560, z: 420 }), {
    ownEnergy: [{ slot: 50, id: 206, name: 'woody_ball', frame: 0, x: 200, z: 400, dx: 0, dz: 0, range: 0, infront: true, facing: 'right', hp: 500, energy: true }],
  })).length, 1, 'Woody drifting ball hits far enemy on its arrival line');
  const fanOnLine = ownProjectiles(mkArena(mkMe({ id: 4, name: 'Henry' }), mkFoe({ x: 420, z: 400 }), {
    items: [-5, -2.5, 0, 2.5, 5].map((vz, idx) => ({ slot: 50 + idx, id: 201, name: 'henry_arrow1', frame: 40, x: 220, z: 400, dx: 20, dz: 0, range: 20, infront: true, facing: 'right', group: 10, holder: null, carried: false, vx: 22 - Math.abs(vz), vz })),
  }));
  assert.equal(fanOnLine.length, 1, '5-arrow fan on-line keeps only the center arrow');
  const fanOffLine = ownProjectiles(mkArena(mkMe({ id: 4, name: 'Henry' }), mkFoe({ x: 420, z: 445 }), {
    items: [-5, -2.5, 0, 2.5, 5].map((vz, idx) => ({ slot: 50 + idx, id: 201, name: 'henry_arrow1', frame: 40, x: 220, z: 400, dx: 20, dz: 0, range: 20, infront: true, facing: 'right', group: 10, holder: null, carried: false, vx: 22 - Math.abs(vz), vz })),
  }));
  assert.equal(fanOffLine.length, 1, '5-arrow fan off-line keeps the outer arrow converging on target');

  // Stationary Freeze ice column (rising or standing) gets no phantom arrival, even when
  // Freeze walks toward it (motionTracker speed > 0 from range closing, real 12-12 t384 case).
  assert.equal(ownProjectiles(mkArena(mkMe(), mkFoe({ x: 420 }), {
    ownEnergy: [
      { slot: 50, id: 212, name: 'freeze_column', frame: 0, x: 270, z: 400, dx: 70, dz: 0, range: 70, infront: true, facing: 'right', hp: 500, speed: 7.7, energy: true },
      { slot: 51, id: 212, name: 'freeze_column', frame: 5, x: 270, z: 400, dx: 70, dz: 0, range: 70, infront: true, facing: 'right', hp: 500, speed: 7.7, energy: true },
    ],
  })).length, 0, 'stationary rising/standing ice column gets no phantom arrival');

  // Thrown weapon7 tracked on tick 0 from live Cs (vx); Louis group-0 transform armour excluded.
  const thrownSwordArena = readArena([
    { slot: 0, name: 'Freeze', id: 8, type: 0, x: 200, y: 0, z: 400, qe: 500, $e: 500, Ke: 500, je: 500, Ts: 0, waiting: 0, As: 0, group: 10, bo: true, es: 0 },
    { slot: 11, name: 'Davis', id: 11, type: 0, x: 360, y: 0, z: 400, qe: 500, $e: 500, Ke: 500, je: 500, Ts: 0, waiting: 0, As: 1, group: 21, bo: false, es: 0 },
    { slot: 52, name: 'weapon7', id: 213, type: 1, x: 220, y: -30, z: 400, Ts: 40, As: 0, Cs: 14, vs: 0, group: 10, dh: 0 },
  ], { slot: 0, stageWidth: 1800 });
  const swordShots = ownProjectiles(thrownSwordArena);
  assert.equal(swordShots.length, 1, 'thrown ice sword tracked from live vx on tick 0');
  assert.equal(swordShots[0].what, 'ice sword');
  assert.equal(swordShots[0].distance, 20);
  assert.equal(swordShots[0].side, 'front');
  assert.equal(swordShots[0].line, 'on your line');
  assert.equal(swordShots[0].line_gap, 0);
  assert.equal(swordShots[0].arrives_in_ticks, 9);

  const louisArmourArena = readArena([
    { slot: 0, name: 'LouisEX', id: 50, type: 0, x: 200, y: 0, z: 400, qe: 140, $e: 140, Ke: 500, je: 500, Ts: 0, waiting: 0, As: 0, group: 10, bo: true, es: 0 },
    { slot: 11, name: 'Davis', id: 11, type: 0, x: 320, y: 0, z: 400, qe: 500, $e: 500, Ke: 500, je: 500, Ts: 0, waiting: 0, As: 1, group: 21, bo: false, es: 0 },
    { slot: 52, name: 'weapon10', id: 217, type: 2, x: 220, y: -20, z: 400, Ts: 2, As: 0, Cs: 12, vs: 0, group: 0, dh: 0 },
  ], { slot: 0, stageWidth: 1800 });
  assert.equal(ownProjectiles(louisArmourArena).length, 0, 'Louis transform armour (group 0, hits everyone) is not counted as own projectile');

  // Legacy arena lacking facing/range/dx/dz/infront still computes geometry from coordinates without crashing or NaN.
  const legacyShot = ownProjectiles(mkArena(mkMe({ id: 2, name: 'John', x: 200, z: 400, facing: 'right' }), mkFoe({ x: 400, z: 420 }), {
    ownEnergy: [{ slot: 50, id: 200, name: 'john_ball', frame: 0, x: 250, z: 420, hp: 500, energy: true }],
  }));
  assert.equal(legacyShot.length, 1, 'legacy shot without facing/range/dx/dz works');
  assert.equal(legacyShot[0].distance, 54);
  assert.equal(legacyShot[0].side, 'front');
  assert.equal(legacyShot[0].line, 'below you');
  assert.equal(legacyShot[0].line_gap, 20);
}

// 4. The two-rule invalidation counter and dispatch-route guards in loop.mjs.
// An answer is late only when it is over 250 ms old, or the reflex took the
// keys, or we were hit. Swings, wind-ups, dizzies, danger lines and foe
// switches do not invalidate.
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

  // 4a. The two-rule event list on createInvalidationCounter: only a hit or
  // the reflex taking the keys advances the epoch.
  {
    const c = createInvalidationCounter();
    let e = c.observeArena(makeArena(meStand, [foeBase(1)]));
    c.observeReflex(null, 'idle');
    assert.equal(c.observeArena(makeArena(meStand, [foeBase(1)])), e, 'unchanged arena does not advance');

    // None of the old triggers advance any more: danger, swings, dizzies,
    // foe-down states and foe switches.
    const star52 = { slot: 52, id: 202, name: 'rudolf_weapon', frame: 40, x: 520, z: 400, dx: 120, dz: 0, range: 120, inFlight: true, hurts: true, closing: true, hostile: true, speed: 18, pace: 18, vz: 0 };
    assert.equal(c.observeArena(makeArena(meStand, [foeBase(1)], { items: [star52] })), e, 'danger entering does not advance');
    assert.equal(c.observeArena(makeArena(meStand, [foeBase(1)], { items: [star52] })), e, 'danger staying does not advance');
    assert.equal(c.observeArena(makeArena(meStand, [foeBase(1)])), e, 'danger leaving does not advance');
    assert.equal(c.observeArena(makeArena(meStand, [foeBase(1, { frame: 60, doing: 'winding_up_attack' })])), e, 'wind-up starts do not advance');
    assert.equal(c.observeArena(makeArena(meStand, [foeBase(1, { frame: 61, doing: 'attacking' })])), e, 'swing starts do not advance');
    assert.equal(c.observeArena(makeArena(meStand, [foeBase(1, { id: 9, name: 'Dennis', frame: 298, doing: 'shooting' })])), e, 'projectile wind-up does not advance');
    assert.equal(c.observeArena(makeArena(meStand, [foeBase(1, { frame: 220, doing: 'staggered' })])), e, 'foe entering down does not advance');
    assert.equal(c.observeArena(makeArena(meStand, [foeBase(1, { frame: 226, doing: 'dizzy' })])), e, 'dizzy window does not advance');
    assert.equal(c.observeArena(makeArena(meStand, [foeBase(2), foeBase(1, { gap: 350, range: 350 })])), e, 'focused foe changing does not advance');
    assert.equal(c.observeArena(makeArena({ ...meStand, frame: 100 }, [foeBase(1)])), e, 'flipping does not advance');
    assert.equal(c.observeArena(makeArena({ ...meStand, frame: 215 }, [foeBase(1)])), e, 'landing on frame 215 does not advance');
    assert.equal(c.observeArena(makeArena(meStand, [foeBase(1)])), e, 'return to neutral does not advance');

    // The owner, 12-13: an HP drop no longer advances; entering a down state does.
    assert.equal(c.observeArena(makeArena({ ...meStand, hp: 390 }, [foeBase(1)])), e, 'HP drop does not advance');
    assert.equal(c.observeArena(makeArena({ ...meStand, hp: 390 }, [foeBase(1)])), e, 'same HP does not advance again');
    assert.equal(c.observeArena(makeArena({ ...meStand, hp: 390, frame: 180 }, [foeBase(1)])), ++e, 'entering down advances');
    assert.equal(c.observeArena(makeArena({ ...meStand, hp: 390, frame: 181 }, [foeBase(1)])), e, 'staying down does not advance');
    assert.equal(c.observeArena(makeArena(meStand, [foeBase(1)])), e, 'getting back up advances nothing by itself');

    // The owner, 12-13: only the reflex taking the keys advances, not each tick it holds them.
    assert.equal(c.observeReflex({ kind: 'block_thrown', action: 'defend', slot: 52, thrown: true, eta: 3 }, 'idle'), ++e, 'defence reflex takes keys');
    assert.equal(c.observeReflex({ kind: 'block_thrown', action: 'defend', slot: 52, thrown: true, eta: 2 }, 'reflex'), e, 'same defence still holds the keys');
    assert.equal(c.observeReflex({ kind: 'block_swing', action: 'defend', threat: { slot: 2 } }, 'reflex'), e, 'switched defence still holds the keys');
    assert.equal(c.observeReflex(null, 'reflex'), e, 'reflex ending advances nothing');

    // Stamp & age check (> 250 ms discarded, matching stamp <= 250 ms valid)
    assert.equal(isStampValid({ epoch: e, askedAtMs: 1000 }, e, 1000 + STALE_MS), true);
    assert.equal(isStampValid({ epoch: e, askedAtMs: 1000 }, e, 1000 + STALE_MS + 1), false);
    assert.equal(isStampValid({ epoch: e - 1, askedAtMs: 1000 }, e, 1100), false);
  }

  // 4a2. A parked block is let through only when a hit is about to land: a shot within 6 ticks (12-16, Astra's rule).
  {
    const woody = { id: 10, name: 'Woody', frame: 0, waiting: 0, x: 400, y: 0, z: 400, facing: 'right', mp: 450, hp: 400, hpMax: 500, team: 10 };
    const deep = foeBase(11, { id: 1, name: 'Deep', gap: 400, range: 400, dx: 400 });
    const ball = (range) => ({ slot: 52, id: 203, name: 'deep_ball', energy: true, frame: 1, x: 400 + range, z: 400,
      dx: range, dz: 0, range, inFlight: true, closing: true, hostile: true, speed: 15, pace: 15, vz: 0, hp: 500 });
    assert.equal(hitClose(makeArena(woody, [deep], { energy: [ball(250)] })), false, 'a ball 6+ ticks out does not release');
    assert.equal(hitClose(makeArena(woody, [deep], { energy: [ball(100)] })), true, 'a ball about to land releases');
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
  async function runScripted({ frames, decide, seconds = 0.45, onTick, name = 'Woody' }) {
    let tick = 0;
    const realNow = Date.now;
    const base = realNow();
    Date.now = () => base + tick * 33;
    const taps = [];
    const holds = [];
    const releases = [];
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
      hold: async (keys, { again = false } = {}) => { holds.push({ tick, keys: [...keys], again }); kb.stats.down = [...keys]; kb.unseen = [...keys]; },
      tap: async (key) => { taps.push({ tick, key }); kb.stats.down.push(key); kb.unseen.push(key); return true; },
      releaseAll: async () => { releases.push(tick); kb.stats.down = []; kb.unseen = []; },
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
        pool, kb, policy, name, seconds, decideEveryMs: 0, verifyInput: false,
        onTick: (row) => { rows.push(row); onTick?.(row, kb); },
      });
    } finally {
      Date.now = realNow;
    }
    return { counts, taps, holds, releases, rows };
  }
  const woodyEnt = (extra = {}) => ({
    slot: 0, type: 0, id: 10, name: 'Woody', x: 100, y: 0, z: 300, Ts: 0, waiting: 0,
    qe: 500, je: 500, Ke: 500, As: 0, group: 0, bo: true, Eh: 2, Fh: 2, _h: -1, ...extra,
  });
  const davisEnt = (extra = {}) => ({
    slot: 1, type: 0, id: 11, name: 'Davis', x: 140, y: 0, z: 300, Ts: 0, waiting: 0,
    qe: 500, je: 500, Ke: 500, As: 1, group: 1, _h: -1, ...extra,
  });

  // Rear projectile: turn to the object instead of facing its owner, then press Defend.
  {
    const star = (x, As = 0) => ({ slot: 52, type: 1, id: 202, name: 'rudolf_weapon',
      x, y: 0, z: 300, Ts: 40, As, group: 1, dh: -1 });
    const rear = await runScripted({
      seconds: 0.2,
      frames: (t) => [woodyEnt({ x: 400, As: t >= 4 ? 1 : 0 }), davisEnt({ x: 550 }),
        star(t === 1 ? 296 : t === 2 ? 314 : t === 3 ? 376 : 388)],
      decide: async () => ({ action: 'wait' }),
    });
    assert.deepEqual(rear.holds.find(({ tick }) => tick === 3)?.keys, [P4_KEYS.left], 'the rear star first gets a turn');
    assert.deepEqual(rear.holds.find(({ tick }) => tick === 4)?.keys, [P4_KEYS.defend], 'block follows the turn toward the star');

    const terminalFight = (cloneHp) => runScripted({
      seconds: 0.2,
      frames: (t) => [woodyEnt({ x: 400 }), davisEnt({ id: 5, name: 'Rudolf', x: 550, qe: t < 3 ? 500 : 0 }),
        davisEnt({ id: 5, name: 'Rudolf', slot: 2, x: 540, qe: cloneHp }),
        star(t === 1 ? 504 : t === 2 ? 486 : t === 3 ? 424 : 412, 1)],
      decide: async () => ({ action: 'defend' }),
    });
    const defeated = await terminalFight(0);
    assert.equal(defeated.rows.find(({ tick }) => tick === 3)?.arena.foesDown, true);
    assert.ok(defeated.releases.includes(3), 'all keys release on the first post-KO tick');
    assert.ok(defeated.rows.filter(({ tick }) => tick >= 3).every(({ source, action }) => source === 'idle' && action === 'wait'));
    assert.ok(defeated.taps.every(({ tick }) => tick < 3), 'no fresh keys after KO even with an incoming star');
    const clone = await terminalFight(5);
    assert.equal(clone.rows.find(({ tick }) => tick === 3)?.arena.foesDown, false);
    assert.deepEqual(clone.holds.find(({ tick }) => tick === 3)?.keys, [P4_KEYS.defend],
      'a living clone keeps the fight and front projectile block active');
  }

  // The burning run's Defend and Jump exits go to the same frame: one option, pressed as Defend (the owner, 12-16).
  {
    const burning = (t) => [woodyEnt({ id: 7, name: 'Firen', Ts: 260 }), davisEnt({ x: 450, z: 350 })];
    const fight = await runScripted({
      seconds: 0.15, frames: burning,
      decide: (_tick, { options }) => {
        assert.ok('then_stop_running' in options, 'then_stop_running appears on the burning-run frame');
        assert.ok(!Object.keys(options).some((o) => /^then_stop_running_/.test(o)), 'no per-key copy of the stop');
        return Promise.resolve({ action: 'then_stop_running' });
      },
    });
    assert.ok(fight.taps.some((tap) => tap.key === P4_KEYS.defend), 'frame 260 dispatches Defend');
    assert.ok(!fight.taps.some((tap) => tap.key === P4_KEYS.jump), 'frame 260 never dispatches Jump for the stop');
    const waiting = await runScripted({ seconds: 0.15, frames: burning, decide: async () => ({ action: 'wait' }) });
    assert.equal(waiting.taps.length, 0);
    // A move that takes MP as it plays offers two choices, carry on and one stop (the owner, 12-25). Carrying on
    // presses nothing. Every frame of the three moves is asked, the fire breath's overlapping exits included.
    // From the first tick of the move (12-26: before, the first 6-8 ticks had the full menu).
    for (const [name, id, first, last] of [['Firen', 7, 255, 261], ['Firen', 7, 267, 275], ['Dennis', 9, 280, 287]]) {
      for (let Ts = first; Ts <= last; Ts++) {
        const going = await runScripted({
          seconds: 0.15, name, frames: () => [woodyEnt({ id, name, Ts }), davisEnt({ x: 450, z: 350 })],
          decide: (_tick, { options }) => {
            const names = Object.keys(options);
            assert.equal(names.length, 2, `${name} ${Ts}: ${names}`);
            assert.ok(names[0] === 'carry_on' && names[1].startsWith('then_stop_'), `${name} ${Ts}: ${names}`);
            assert.match(options.carry_on, Ts >= 267 && Ts <= 275 ? /pouring fire/ : name === 'Firen' ? /for 45\. It/ : /35 a hit/, `${name} ${Ts} says what it hits`);
            return Promise.resolve({ action: 'carry_on' });
          },
        });
        assert.equal(going.taps.length, 0, `${name} ${Ts}: carrying on taps nothing`);
        assert.ok(going.holds.every(({ keys }) => !keys.includes(P4_KEYS.defend)), `${name} ${Ts}: carrying on never blocks`);
      }
    }
    // "Stop" keeps one name through the whole move, and an answer from any frame is found on every other (12-26: the fire
    // breath had four names, and 6 of its 12 positions lost a "stop" that came 3 ticks later).
    for (const fighter of ['Davis', 'Deep', 'Dennis', 'Firen', 'Freeze', 'Henry', 'John', 'Louis', 'LouisEX', 'Rudolf', 'Woody']) {
      const F = framesFor(idFor(fighter));
      const names = {};
      for (const id of drainFrames(F)) {
        for (let waiting = 0; waiting <= F[id].wait; waiting++) {
          const win = nextWindow(F, id, waiting);
          const stop = Object.keys(drainOptions(F, { frame: id }, win, profileFor(fighter)) ?? {}).find((o) => o.startsWith('then_'));
          assert.ok(stop, `${fighter} ${id}+${waiting} offers a stop`);
          (names[F[id].name] ??= new Set()).add(stop);
          assert.ok(findLink(F, win, stop.slice(5), fighter), `${fighter} ${id}+${waiting} finds its own stop`);
        }
      }
      for (const [move, set] of Object.entries(names)) assert.equal(set.size, 1, `${fighter} ${move}: one name for stop, got ${[...set]}`);
    }
    // Picked before the game takes it, "stop" waits and is pressed as soon as it does.
    const early = await runScripted({ seconds: 0.4, name: 'Dennis',
      frames: (t) => [woodyEnt({ id: 9, name: 'Dennis', Ts: t < 4 ? 280 : t < 6 ? 283 : 284 }), davisEnt({ x: 450, z: 350 })],
      decide: async (_tick, { options }) => ({ action: Object.keys(options).find((o) => o.startsWith('then_stop')) ?? 'wait' }) });
    assert.ok(early.taps.some(({ key }) => key === P4_KEYS.defend), 'the early stop is pressed');
    assert.ok(early.taps.every(({ tick }) => tick >= 4), `and not before it can work: ${JSON.stringify(early.taps)}`);
    // The move can end before the reply, or start before it (12-25). Late "carry on": dropped, the fighter does not
    // idle on it. A block asked for before the move: dropped, it would end the move. "Carry on" ends with the move.
    const drainFoe = davisEnt({ x: 450, z: 350 });
    const burnt = (Ts) => [woodyEnt({ id: 7, name: 'Firen', Ts }), drainFoe];
    const lateCarry = await runScripted({ seconds: 0.2, name: 'Firen', frames: () => burnt(0), decide: async () => ({ action: 'carry_on' }) });
    assert.ok((lateCarry.counts.answers.windowClosed ?? 0) >= 1, 'a "carry on" after the move is dropped');
    assert.ok(lateCarry.rows.every(({ action }) => action !== 'carry_on'), 'and never becomes the action');
    const earlyBlock = await runScripted({ seconds: 0.2, name: 'Firen', frames: () => burnt(260), decide: async () => ({ action: 'defend' }) });
    assert.ok((earlyBlock.counts.answers.windowClosed ?? 0) >= 1, 'a block asked for before the move is dropped inside it');
    assert.ok(earlyBlock.holds.every(({ keys }) => !keys.includes(P4_KEYS.defend)), 'and does not press Defend');
    const asked = [];
    const ended = await runScripted({ seconds: 0.3, name: 'Firen', frames: (t) => burnt(t < 5 ? 260 : 0),
      decide: async (_tick, { options }) => { asked.push(Object.keys(options)); return { action: 'carry_on' in options ? 'carry_on' : 'wait' }; } });
    assert.ok(ended.rows.some(({ action, tick }) => action === 'carry_on' && tick < 5), '"carry on" runs during the move');
    assert.ok(ended.rows.filter(({ tick }) => tick >= 5).every(({ action }) => action !== 'carry_on'), 'and ends with it');
    assert.ok(asked.some((names) => !names.includes('carry_on')), 'the next question has the ordinary menu');
    // LouisEX's run hits by itself and is still a run: a special brakes it first, and a block with nothing coming does too.
    for (const pick of ['special_air_push', 'defend']) {
      const run = await runScripted({ seconds: 0.2, name: 'Louis',
        frames: () => [woodyEnt({ id: 50, name: 'LouisEX', Ts: 9, x: 400, As: 1 }), davisEnt({ x: 800 })], decide: async () => ({ action: pick }) });
      const first = run.holds.find(({ keys }) => keys.length);
      assert.deepEqual(first?.keys, [P4_KEYS.right], `${pick} in LouisEX's run brakes first: ${JSON.stringify(run.holds)}`);
    }
    // A follow-up that waits for its window is dropped when the enemy lands on the floor before its first key, and only
    // then (12-28, clip 20.1: runs/2026-12-23T00-57-24 ticks 558-577, Davis's many punch into a leap attack).
    const menusDown = [];
    const punches = (down, again = false) => {
      let asks = 0;
      return runScripted({
        seconds: 0.9, name: 'Davis',
        frames: (t) => [woodyEnt({ id: 11, name: 'Davis', Ts: t < 24 ? Math.min(282, 270 + (t >> 1)) : 0, waiting: t % 2 }),
          davisEnt({ id: 7, name: 'Firen', x: 180, Ts: down && t >= down ? 230 : 0 })],
        decide: async (t, { options }) => { if (down && t >= down) menusDown.push([t, Object.keys(options)]);
          return { action: (asks++ === 0 || again) && 'then_leap_attack' in options ? 'then_leap_attack' : 'wait' }; },
      });
    };
    const fell = await punches(12);
    assert.ok(menusDown[0]?.[0] <= 14 && menusDown[0][1].includes('then_leap_attack'), 'he is asked again at once, with the leap still on the menu');
    const chose = await punches(12, true);
    assert.equal(chose.counts.answers.enemyDown, 1, 'a leap picked with him on the floor is not dropped again');
    assert.ok(chose.taps.some(({ key }) => key === P4_KEYS.jump), 'it is the model\'s own pick and is played');
    assert.ok(fell.rows.some(({ action, tick }) => action === 'then_leap_attack' && tick < 12), 'the follow-up waits while the enemy is up');
    assert.equal(fell.counts.answers.enemyDown, 1, 'it is dropped once, when he lies down');
    assert.ok(fell.rows.filter(({ tick }) => tick >= 12).every(({ action }) => action !== 'then_leap_attack'), 'and does not come back');
    assert.ok(!fell.taps.some(({ key }) => key === P4_KEYS.jump), 'its Jump is never pressed');
    assert.ok(fell.counts.decisions >= 2, 'a fresh question goes out');
    const stood = await punches(null);
    assert.equal(stood.counts.answers.enemyDown ?? 0, 0, 'nothing is dropped while he stays up');
    assert.ok(stood.taps.some(({ key }) => key === P4_KEYS.jump), 'the same follow-up is pressed at its window');

    // A brake before a special goes out on its first tick, past the double-tap guard (12-25).
    const braked = await runScripted({
      seconds: 0.2, name: 'Firen', frames: () => [woodyEnt({ id: 7, name: 'Firen', Ts: 9, x: 400, As: 1 }), davisEnt({ x: 800 })],
      decide: async () => ({ action: 'special_fire_ball' }),
    });
    const brake = braked.holds.find(({ keys }) => keys.includes(P4_KEYS.right));
    assert.ok(brake?.again, `the brake passes the double-tap guard: ${JSON.stringify(braked.holds)}`);

    // 12-14 (the owner: a late landing answer "would no longer replace the current action ... this would apply to all
    // submenus"): a landing pick or a `then_` link arriving with its window closed is dropped, and the fighter keeps
    // what it was doing instead of going idle.
    const standing = (t) => [woodyEnt({ id: 7, name: 'Firen', Ts: 0 }), davisEnt({ x: 450 })];
    for (const late of ['land_roll', 'then_stop_running']) {
      let n = 0;
      const fight = await runScripted({
        seconds: 0.2, frames: standing,
        decide: async () => ({ action: n++ === 0 ? 'close_in' : late }),
      });
      assert.ok((fight.counts.answers.windowClosed ?? 0) >= 1, `${late} with its window closed is counted`);
      assert.ok(fight.rows.every(({ action }) => action !== late), `${late} never becomes the action`);
      assert.ok(!fight.rows.some(({ idleWhy }) => idleWhy === 'landed'), `${late} does not idle the fighter`);
    }
    assert.ok(waiting.holds.every(({ keys }) => keys.length === 0), 'a steerable pose adds no depth key on wait');

    for (const first of [275, 290]) {
      const frames = framesFor(10);
      for (let frame = first; frame <= first + 13; frame++) {
        assert.equal(frames[frame].name, 'teleport');
        assert.deepEqual(frames[frame].transitions, frame >= first + 11 ? { Ua: 70, Fj: 252 } : {});
      }
      const fight = await runScripted({
        seconds: 0.25,
        frames: (t) => [woodyEnt({ Ts: t < 3 ? first + 10 : first + 11 }), davisEnt({ x: 450 })],
        decide: async () => ({ action: 'then_flip_kick' }),
      });
      assert.ok(fight.releases.includes(2), 'keys release before the teleport link opens');
      assert.ok(fight.taps.length > 0 && fight.taps.every((tap) => tap.tick >= 3), 'the live teleport link types');
      assert.ok(fight.taps.some((tap) => tap.key === P4_KEYS.attack), 'the follow-up sends its Attack trigger');
    }
  }

  // 4c. Immediate route: unchanged context executes; a threat change on the
  // settle tick no longer invalidates (only age, reflex or a hit do), so the
  // answer executes. Defensive takeover still parks the model answer: only
  // the reflex keys go out.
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
    assert.equal(ok.counts.answers.used, 1, 'one record per answer: used');

    // Threat change on settle tick executes too: one used record, model keys out
    let resolveThreat;
    const threatGo = await runScripted({
      frames: (t) => {
        if (t === 3) resolveThreat?.({ action: 'close_distance' });
        return [woodyEnt(), davisEnt({ x: 400, Ts: t >= 3 ? 60 : 0 })];
      },
      decide: (t) => (t === 1 ? new Promise((r) => { resolveThreat = r; }) : new Promise(() => {})),
    });
    assert.equal(threatGo.counts.droppedDelayed ?? 0, 0, 'threat change alone drops nothing');
    assert.equal(threatGo.counts.answers.used, 1, 'one record per answer: used');
    assert.equal(threatGo.rows.find((r) => r.tick === 3)?.action, 'close_distance', 'threat-change reply executes');
    assert.deepStrictEqual(threatGo.holds.find((x) => x.tick === 3)?.keys, [P4_KEYS.right], 'threat-change reply holds walk-in keys');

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
    assert.equal(defDrop.rows.find((r) => r.tick === 3)?.source, 'reflex', 'reflex holds the keys on takeover tick');
    assert.deepStrictEqual(defDrop.holds.find((x) => x.tick === 3)?.keys, [P4_KEYS.defend], 'only reflex defend held, zero model keys');
    assert.ok(!defDrop.rows.some((r) => r.source === 'student' && r.action === 'close_distance'), 'parked answer never dispatches while the reflex owns the keys');
  }

  // 4d. Deferred route: an answer that lands mid-typing queues, then
  // dispatches once the keys are free. A threat change in between no longer
  // discards it; only age, reflex or a hit do.
  {
    let resolveSecond;
    let calls = 0;
    const defQueued = await runScripted({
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
    assert.ok((defQueued.counts.deferred ?? 0) <= 1, 'at most one queued answer');
    assert.ok(defQueued.rows.some((r) => r.action === 'close_distance' && r.source === 'student'), 'queued answer dispatches despite the threat change');
    assert.equal(defQueued.counts.answers.used, 2, 'both answers recorded used');

    // Queued in deferred first (tick 3, after the dash Jump key),
    // still dispatched after the threat change at tick 4: the keys are free
    // and nothing hit us or took them.
    let resolveQueued;
    let calls2 = 0;
    const queuedGo = await runScripted({
      seconds: 0.4,
      frames: (t) => {
        if (t === 3) resolveQueued?.({ action: 'close_distance' });
        return [woodyEnt({ Ts: t === 2 ? 9 : t === 3 ? 213 : 0 }), davisEnt({ x: 400, Ts: t >= 4 ? 60 : 226 })];
      },
      decide: () => {
        calls2++;
        if (calls2 === 1) return Promise.resolve({ action: 'dash_attack' });
        if (calls2 === 2) return new Promise((r) => { resolveQueued = r; });
        return new Promise(() => {});
      },
      onTick: (row, kb) => { if (row.tick === 2) kb.unseen = []; },
    });
    assert.equal(queuedGo.counts.deferred, 1, 'answer settling mid-typing queues into deferred');
    assert.equal(queuedGo.counts.droppedDelayed ?? 0, 0, 'the threat change at tick 4 discards nothing');

    // The same queue, but a drain move has begun when its turn comes (12-26): the waiting block is dropped, Defend is
    // never pressed, and a fresh question goes out with the move's own two choices.
    let resolveOld;
    const menus = [];
    const queuedInDrain = await runScripted({
      seconds: 0.4, name: 'Dennis',
      frames: (t) => {
        if (t === 3) resolveOld?.({ action: 'defend' });
        return [woodyEnt({ id: 9, name: 'Dennis', Ts: t === 2 ? 9 : t === 3 ? 213 : t >= 4 ? 280 : 0 }), davisEnt({ x: 400, Ts: 0 })];
      },
      decide: (_tick, { options }) => {
        menus.push(Object.keys(options));
        if (menus.length === 1) return Promise.resolve({ action: 'dash_attack' });
        if (menus.length === 2) return new Promise((r) => { resolveOld = r; });
        return Promise.resolve({ action: 'carry_on' in options ? 'carry_on' : 'wait' });
      },
      onTick: (row, kb) => { if (row.tick === 2) kb.unseen = []; },
    });
    assert.equal(queuedInDrain.counts.deferred, 1, 'the block waits behind the keys');
    assert.ok((queuedInDrain.counts.answers.windowClosed ?? 0) >= 1, 'and is dropped once the drain move has begun');
    assert.ok(queuedInDrain.rows.every(({ action }) => action !== 'defend'), 'it never becomes the action');
    assert.ok(menus.slice(2).some((m) => m.includes('carry_on')), 'a fresh question goes out inside the move');
  }

  // 4e. No setup hold, no close call: a new answer takes over at once while
  // the keys are free, whatever its probability. Standing still restores only
  // after the reflex releases the keys, and only if nothing hit us since.
  {
    let resolveKept;
    let calls = 0;
    const keptGone = await runScripted({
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
    assert.equal(keptGone.counts.keptSetup ?? 0, 0, 'no setup hold: the close call is gone');
    assert.equal(keptGone.counts.answers.used, 2, 'both answers recorded used');
    assert.equal(keptGone.rows.find((r) => r.tick === 3)?.action, 'close_distance', 'the new answer takes over at once');

    // New answer takes over on unchanged tick 3, then the reflex parks it at
    // tick 4 and the restore fails: the reflex took the keys since the ask.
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
    assert.equal(keptStanding.rows.find((r) => r.tick === 3)?.action, 'close_distance', 'new answer takes over on unchanged tick 3');
    assert.equal(keptStanding.rows.find((r) => r.tick === 5)?.action, 'wait', 'parked answer invalidated after the reflex took the keys');
    assert.equal(keptStanding.taps.filter((x) => x.tick === 5).length, 0, 'invalidated parked answer emits zero tap keys');
    assert.deepStrictEqual(keptStanding.holds.find((x) => x.tick === 5)?.keys, [], 'invalidated parked answer holds zero keys');
  }

  // 4e2. "Answer too old" (the owner, 12-17, council lf2-lastbuild Q3): the answer in force when a reflex starts is
  // dropped then, counted as replaced by the reflex, so the hand-back reads "no answer since the reflex", not "answer
  // too old". (The ask at the hand-back only lifts the gap between asks; a question still out keeps the slot.)
  {
    let calls = 0;
    const handBack = await runScripted({
      seconds: 0.3,
      frames: (t) => [woodyEnt(), davisEnt({ x: t === 4 ? 140 : 400, Ts: t === 4 ? 60 : 0 })],
      decide: () => (++calls === 1 ? Promise.resolve({ action: 'dash_attack' }) : new Promise(() => {})),
    });
    assert.equal(handBack.rows.find((r) => r.tick === 4)?.source, 'reflex', 'the reflex takes the keys on tick 4');
    assert.equal(handBack.rows.find((r) => r.tick === 5)?.source, 'idle', 'it hands back to idle with nothing usable');
    assert.equal(handBack.counts.answers.replacedByReflex, 1, 'the pre-reflex answer is counted as replaced by the reflex');
    assert.equal(handBack.counts.answers.stale ?? 0, 0, 'nothing is filed as too old');
    // 12-19 logging: the idle spell after the hand-back, per tick and per game.
    assert.equal(handBack.counts.idleAfterReflex?.spells, 1, 'one idle spell after a reflex');
    assert.equal(handBack.counts.idleAfterReflex?.byWhy?.['no answer since the reflex'], 1, 'filed under its reason');
  }

  // 4e2b. A move that repeats while MP lasts ends on Defend, so no automatic block starts during it (the owner, 11-12
  // and 12-22: "add it back"). The same swing on the same fighter standing still is blocked.
  for (const [name, id, frames] of [['Firen', 7, [257, 258, 259, 260]], ['Dennis', 9, [284, 285, 286, 287]]]) {
    for (const looping of [true, false]) {
      const swing = await runScripted({
        name, seconds: 0.3,
        frames: (t) => [woodyEnt({ id, name, Ts: looping ? frames[t % 4] : 0 }), davisEnt({ x: t >= 4 ? 140 : 400, Ts: t >= 4 ? 60 : 0 })],
        decide: () => new Promise(() => {}),
      });
      assert.equal(swing.holds.some((h) => h.keys.includes(P4_KEYS.defend)) || swing.taps.some((x) => x.key === P4_KEYS.defend), !looping,
        `${name}: ${looping ? 'no automatic block during a repeating move' : 'a swing is blocked while standing'}`);
    }
  }

  // 4e3. Held (frames 130-144) or frozen (201): no question goes out, an answer that lands then is dropped, and a
  // question goes out on the first free tick (the owner, 12-18/19, ledger L21).
  {
    for (const [what, heldFrame] of [['held', 131], ['frozen', 201]]) {
      const asked = [];
      let resolveFirst;
      const held = await runScripted({
        seconds: 0.5,
        frames: (t) => {
          if (t === 4) resolveFirst?.({ action: 'punch' });
          return [woodyEnt({ Ts: t >= 2 && t <= 9 ? heldFrame : 0 }), davisEnt({ x: 400 })];
        },
        decide: (t) => {
          asked.push(t);
          if (asked.length === 1) return new Promise((r) => { resolveFirst = r; });
          return new Promise(() => {});
        },
      });
      assert.ok(!asked.some((t) => t >= 2 && t <= 9), `${what}: no question while ${what} (asked at ${asked})`);
      assert.ok(asked.includes(10), `${what}: a question goes out on the first free tick (asked at ${asked})`);
      const dropped = (held.counts.answers.whileHeld ?? 0) + (held.counts.answers.invalidated ?? 0);
      assert.equal(dropped, 1, `${what}: the answer that landed while ${what} is dropped`);
      assert.ok(!held.rows.some((r) => r.tick >= 4 && r.tick <= 9 && r.action === 'punch'), `${what}: the dropped answer is never acted on`);
    }
  }

  // 4f. Landing route: a valid land_* answer rolls on frame 215, and a threat
  // change in between no longer cancels it. Only age, reflex or a hit do.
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

    // Threat change on frame 215 when land_roll settles: still rolls.
    let resolveLandDrop;
    let callsDrop = 0;
    const landKept = await runScripted({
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
    assert.equal(landKept.counts.landings?.land_roll, 1, 'land_roll survives the threat change on frame 215');
    assert.ok(landKept.taps.some((x) => x.tick === 2 && x.key === P4_KEYS.defend), 'kept landing reply taps defend on frame 215');
    assert.equal(landKept.counts.answers.used, 1, 'one record per answer: used');

    // Settled before landing, threat change on frame 215: still rolls.
    let resolveLandPre;
    let callsPre = 0;
    const landPreKept = await runScripted({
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
    assert.equal(landPreKept.counts.landings?.land_roll, 1, 'stored landing survives the threat change on frame 215');
    assert.ok(landPreKept.taps.some((x) => x.key === P4_KEYS.defend), 'stored landing taps defend for the roll');
  }

  // 4g. The three landing fixes (the owner, 12-17: "fix all 3"; Neon 3705da7c).
  {
    // A plain jump toward the ground: frame 212 in the air, then the 215 crouch, then the dash (213).
    const air = (y, vy) => ({ Ts: 212, y, Xs: vy });
    // 1. The dash's direction stays held from the Jump tap until the dash starts (it was released the tick after).
    const dash = await runScripted({
      seconds: 0.25,
      frames: (t) => [woodyEnt(t <= 1 ? air(-60, 2) : t === 2 ? air(-10, 5) : t === 3 ? air(-2, 6) : t <= 5 ? { Ts: 215 }
        : { Ts: 213 }), davisEnt({ x: 450 })],
      decide: async () => ({ action: 'land_dash_toward' }),
    });
    const jumpTap = dash.taps.find((x) => x.key === P4_KEYS.jump);
    assert.ok(jumpTap, 'land_dash_toward taps Jump before touchdown');
    assert.equal(dash.taps.filter((x) => x.key === P4_KEYS.jump).length, 1, 'Jump is tapped once');
    for (const tick of [3, 4, 5]) {
      if (tick <= jumpTap.tick) continue;
      assert.ok(dash.holds.find((h) => h.tick === tick)?.keys.includes(P4_KEYS.right),
        `the toward key (right) is still held on tick ${tick}, through the crouch`);
    }
    assert.ok(!dash.holds.find((h) => h.tick === 6)?.keys.includes(P4_KEYS.right), 'released once the dash has started');

    // 2. A landing pick that arrives during a jump attack runs on the crouch instead of being dropped.
    let resolveLand, resolved = false, calls = 0;
    const jumpAttack = await runScripted({
      seconds: 0.4,
      frames: (t) => {
        if (t >= 4 && resolveLand && !resolved) { resolved = true; resolveLand({ action: 'land_roll' }); }
        const me = t <= 1 ? { Ts: 0 } : t <= 3 ? air(-40, -2) : t <= 6 ? { Ts: 80 + t - 4, y: -45, Xs: 0 }
          : t === 7 ? air(-30, 3) : t === 8 ? air(-10, 5) : t === 9 ? air(-2, 6) : t <= 11 ? { Ts: 215 } : { Ts: 0 };
        return [woodyEnt(me), davisEnt({ x: 250 })];
      },
      decide: () => {
        calls++;
        if (calls === 1) return Promise.resolve({ action: 'jump_attack' });
        if (calls === 2) return new Promise((r) => { resolveLand = r; });
        return new Promise(() => {});
      },
    });
    assert.ok(resolved, 'a second question went out during the jump attack');
    assert.equal(jumpAttack.counts.answers.windowClosed ?? 0, 0, 'the landing pick is not dropped as too late');
    assert.equal(jumpAttack.counts.landings?.land_roll, 1, 'the landing pick made during a jump attack rolls on landing');
    assert.ok(jumpAttack.taps.some((x) => x.key === P4_KEYS.defend && x.tick >= 8), 'Defend is tapped for the roll');

    // 3. A landing pick made early in a long jump still runs at the landing, past 250 ms (about 7.5 ticks).
    let resolveEarly, callsEarly = 0;
    const early = await runScripted({
      seconds: 0.6,
      frames: (t) => {
        if (t === 2) resolveEarly?.({ action: 'land_roll' });
        return [woodyEnt(t <= 14 ? air(-50, 0) : t === 15 ? air(-10, 5) : t === 16 ? air(-2, 6) : { Ts: 215 }),
          davisEnt({ x: 450 })];
      },
      decide: () => {
        callsEarly++;
        if (callsEarly === 1) return new Promise((r) => { resolveEarly = r; });
        return new Promise(() => {});
      },
    });
    assert.equal(early.counts.landings?.land_roll, 1, 'a landing pick answered 13+ ticks before touchdown still rolls');
    assert.ok(early.taps.some((x) => x.key === P4_KEYS.defend && x.tick >= 15), 'Defend is tapped at the landing');

    // 4. The air menu (12-19): a landing pick, then a jump attack picked in the air. The attack goes in at once and the
    // landing pick still rolls after it.
    // Since L23 (12-19) the jump attack comes from the take-off question and the landing pick from the one before
    // touchdown, after the swing.
    let c4 = 0;
    const airThen = await runScripted({
      seconds: 0.6,
      frames: (t) => {
        const me = t <= 5 ? air(-60, 0) : t <= 8 ? { Ts: 80 + t - 6, y: -55, Xs: 0 }
          : t === 9 ? air(-30, 3) : t === 10 ? air(-10, 5) : t === 11 ? air(-2, 6) : t <= 13 ? { Ts: 215 } : { Ts: 0 };
        return [woodyEnt(me), davisEnt({ x: 250 })];
      },
      decide: async () => ({ action: ++c4 === 1 ? 'jump_attack' : 'land_roll' }),
    });
    assert.ok(airThen.taps.some((x) => x.key === P4_KEYS.attack && x.tick >= 2 && x.tick <= 4), 'the jump attack picked at take-off presses Attack at once');
    assert.equal(airThen.counts.landings?.land_roll, 1, 'the landing pick after the jump attack rolls');
    assert.ok(airThen.taps.some((x) => x.key === P4_KEYS.defend && x.tick >= 9), 'Defend is tapped for the roll at the landing');

    // 5. A landing pick, then wait: the landing pick still runs (12-19: a later answer never cancels it).
    let resolveA, resolveB, waited = false, c5 = 0;
    const thenWait = await runScripted({
      seconds: 0.5,
      frames: (t) => {
        if (t === 2) resolveA?.({ action: 'land_roll' });
        if (t >= 4 && resolveB && !waited) { waited = true; resolveB({ action: 'wait' }); }
        return [woodyEnt(t <= 8 ? air(-50, 0) : t === 9 ? air(-10, 5) : t === 10 ? air(-2, 6) : t <= 12 ? { Ts: 215 } : { Ts: 0 }),
          davisEnt({ x: 450 })];
      },
      decide: () => {
        c5++;
        if (c5 === 1) return new Promise((r) => { resolveA = r; });
        if (c5 === 2) return new Promise((r) => { resolveB = r; });
        return new Promise(() => {});
      },
    });
    assert.equal(thenWait.counts.landingPicks?.land_roll, 1, 'the landing pick was made');
    assert.equal(thenWait.counts.landings?.land_roll, 1, 'a later wait does not cancel the held landing pick');
    assert.ok(thenWait.taps.some((x) => x.key === P4_KEYS.defend && x.tick >= 9), 'Defend is tapped at the landing');
  }

  // 4h. One question per moment the game reads a key (the owner, 12-19, ledger L23; Neon a7a3dc46 §4).
  {
    // A body thrown up at `vy` from `y`, one tick at a time, until it reaches the ground.
    const arc = (y, vy) => { const out = []; while (y < 0) { out.push({ y, vy }); y += vy; vy += 1.7; } return out; };
    const asking = (answer) => {
      const asks = [];
      return { asks, decide: (t, ctx) => { asks.push({ t, options: Object.keys(ctx.options) }); return answer(asks.length, t); } };
    };

    // 1. A plain jump: one question at take-off (air moves, no landing moves), none in between, one before touchdown
    // (landing moves, no jump attack or teleport).
    {
      const path = arc(-16, -14.3);
      const at = (t) => (t <= 1 ? { Ts: 0 } : t - 2 < path.length ? { Ts: 212, y: path[t - 2].y, Xs: path[t - 2].vy }
        : t - 2 < path.length + 2 ? { Ts: 215 } : { Ts: 0 });
      const { asks, decide } = asking(async () => ({ action: 'wait' }));
      await runScripted({ seconds: (path.length + 6) / 30, frames: (t) => [woodyEnt(at(t)), davisEnt({ x: 400 })], decide });
      const inAir = asks.filter((a) => a.t >= 2 && a.t < 2 + path.length);
      assert.equal(inAir.length, 2, `a plain jump asks twice (asked at ${inAir.map((a) => a.t)} of ${path.length} air ticks)`);
      assert.equal(inAir[0].t, 2, 'the first question goes out at take-off');
      for (const k of ['jump_attack', 'then_teleport_to_enemy', 'wait']) assert.ok(inAir[0].options.includes(k), `take-off question offers ${k}`);
      assert.ok(!inAir[0].options.some((k) => k.startsWith('land_')), 'take-off question has no landing moves');
      const left = 2 + path.length - inAir[1].t;
      assert.ok(left >= 2 && left <= 5, `the landing question goes out a reply's time before touchdown (${left} ticks before)`);
      assert.deepEqual([...inAir[1].options].sort(), ['land_dash_away', 'land_dash_toward', 'land_roll', 'wait'], 'landing question: landing moves and wait');
    }

    // 2. A jump picked as a jump attack has no take-off question: only the landing one.
    {
      const path = arc(-16, -14.3);
      const at = (t) => (t <= 1 ? { Ts: 0 } : t - 2 < path.length ? { Ts: 212, y: path[t - 2].y, Xs: path[t - 2].vy } : { Ts: 215 });
      const { asks, decide } = asking(async (n) => ({ action: n === 1 ? 'jump_attack' : 'wait' }));
      await runScripted({ seconds: (path.length + 3) / 30, frames: (t) => [woodyEnt(at(t)), davisEnt({ x: 400 })], decide });
      const inAir = asks.filter((a) => a.t >= 2 && a.t < 2 + path.length);
      assert.equal(inAir.length, 1, `a jump attack's jump asks once in the air (asked at ${inAir.map((a) => a.t)})`);
      assert.ok(inAir[0].options.includes('land_roll'), 'that one question is the landing question');
    }

    // 3. A flip: one question, and the landing keys go in the tick before touchdown or on the crouch, not 5-10 ticks early.
    {
      const path = arc(-60, -2);
      const at = (t) => (t - 1 < path.length ? { Ts: t <= 3 ? 100 : 101, y: path[t - 1].y, Xs: path[t - 1].vy }
        : t - 1 < path.length + 2 ? { Ts: 215 } : { Ts: 0 });
      const { asks, decide } = asking(async () => ({ action: 'land_roll' }));
      const flip = await runScripted({ seconds: (path.length + 4) / 30, frames: (t) => [woodyEnt(at(t)), davisEnt({ x: 400 })], decide });
      const inFlip = asks.filter((a) => a.t < 1 + path.length);
      assert.equal(inFlip.length, 1, `a flip asks once (asked at ${inFlip.map((a) => a.t)} of ${path.length} ticks)`);
      assert.ok(inFlip[0].options.includes('land_roll') && inFlip[0].options.includes('wait'), 'the flip question offers the landing moves and wait');
      const touchdown = 1 + path.length;
      const roll = flip.taps.find((x) => x.key === P4_KEYS.defend);
      assert.ok(roll && roll.tick >= touchdown - 1, `Defend goes in the tick before touchdown or on it (tick ${roll?.tick}, touchdown ${touchdown})`);
      assert.equal(flip.counts.landings?.land_roll, 1, 'the flip lands in a roll');
    }

    // 4. The fall window: nothing during the hit's pause or the early fall; one question timed just before frame 182,
    // and the flip's Jump goes in by 182. A frozen fighter thawing (201 -> 202 -> 182) gets the same one question at 182.
    {
      const fall = [];
      for (let i = 0; i < 2; i++) fall.push({ Ts: 180, y: -40, Xs: 0 });
      let y = -40, vy = -9;
      while (fall.length < 16) { vy += 1.7; y += vy; fall.push({ Ts: vy < -8 ? 180 : vy < 1 ? 181 : vy < 8 ? 182 : 183, y, Xs: vy }); }
      const open = 1 + fall.findIndex((f) => f.Ts === 182);
      const { asks, decide } = asking(async () => ({ action: 'flip_up' }));
      const run = await runScripted({ seconds: 16 / 30, frames: (t) => [woodyEnt(fall[t - 1] ?? { Ts: 183 }), davisEnt({ x: 400 })], decide });
      const inFall = asks.filter((a) => a.t <= 16);
      assert.equal(inFall.length, 1, `the fall window asks once (asked at ${inFall.map((a) => a.t)}, 182 opens on ${open})`);
      assert.ok(inFall[0].t > 2 && inFall[0].t >= open - 4 && inFall[0].t <= open, `asked just before 182 opens (tick ${inFall[0].t}, opens ${open})`);
      assert.ok(inFall[0].options.includes('flip_up'), 'the fall question offers the flip');
      assert.ok(run.taps.some((x) => x.key === P4_KEYS.jump && x.tick <= open), 'Jump goes in by the time 182 opens');

      const thaw = (t) => (t <= 1 ? { Ts: 0 } : t <= 6 ? { Ts: 201 } : t <= 8 ? { Ts: 202 } : t <= 12 ? { Ts: 182, y: -20, Xs: 2 + t - 9 } : { Ts: 183, y: -5, Xs: 6 });
      const thawed = asking(async () => ({ action: 'stay_down' }));
      await runScripted({ seconds: 14 / 30, frames: (t) => [woodyEnt(thaw(t)), davisEnt({ x: 400 })], decide: thawed.decide });
      const during = thawed.asks.filter((a) => a.t >= 2 && a.t <= 12);
      assert.deepEqual(during.map((a) => a.t), [9], `frozen then falling: one question, on 182 (asked at ${during.map((a) => a.t)})`);
    }

    // 5. A grip: one question at its start and one as each punch starts while a throw is still possible after it.
    {
      const grip = [{ Ts: 120 }, { Ts: 120 }, { Ts: 120 }];
      for (let p = 0; p < 5; p++) { grip.push({ Ts: 121 }); for (let i = 0; i < 6; i++) grip.push({ Ts: 122 }); for (let i = 0; i < 5; i++) grip.push({ Ts: 123 }); }
      const punches = grip.reduce((acc, f, i) => (f.Ts === 122 && grip[i - 1]?.Ts !== 122 ? [...acc, i + 1] : acc), []);
      const { asks, decide } = asking(async () => ({ action: 'punch_held' }));
      await runScripted({ seconds: grip.length / 30, frames: (t) => [woodyEnt(grip[t - 1] ?? { Ts: 0 }), davisEnt({ x: 160 })], decide });
      const inGrip = asks.filter((a) => a.t <= grip.length);
      assert.deepEqual(inGrip.map((a) => a.t), [1, ...punches.slice(0, 4)],
        `a grip asks at its start and at punches 1-4, not at the 5th, after which no throw is possible (asked at ${inGrip.map((a) => a.t)})`);
      for (const a of inGrip) assert.ok(a.options.includes('throw_forward') && a.options.includes('punch_held'), `tick ${a.t} offers the punch and the throw`);
    }

    // 6. A one-off question with no answer is asked again once while its moment is open, and only once.
    {
      const path = arc(-16, -14.3);
      const at = (t) => (t <= 1 ? { Ts: 0 } : t - 2 < path.length ? { Ts: 212, y: path[t - 2].y, Xs: path[t - 2].vy } : { Ts: 215 });
      const { asks, decide } = asking(async (n) => (n >= 3 ? { action: null, miss: 'test' } : { action: 'wait' }));
      const run = await runScripted({ seconds: (path.length + 3) / 30, frames: (t) => [woodyEnt(at(t)), davisEnt({ x: 400 })], decide });
      const inAir = asks.filter((a) => a.t >= 2 && a.t < 2 + path.length);
      assert.equal(inAir.length, 3, `take-off, landing, and the landing asked again once (asked at ${inAir.map((a) => a.t)})`);
      assert.ok(inAir[2].options.includes('land_roll'), 'the question asked again is the landing question');
      assert.equal(run.counts.gateRetries, 1, 'one retry');
    }
  }

  {
    // Dennis starting chasing-ball shooting wind-up (frame 298) on the settle
    // tick drops nothing by itself: no reflex took the keys and nobody was hit.
    let resolveShoot;
    const shootGo = await runScripted({
      seconds: 0.2,
      frames: (t) => {
        if (t === 3) resolveShoot?.({ action: 'close_distance' });
        return [woodyEnt(), { ...davisEnt({ id: 9, name: 'Dennis', x: 400 }), Ts: t >= 3 ? 298 : 0 }];
      },
      decide: (t) => (t === 1 ? new Promise((r) => { resolveShoot = r; }) : new Promise(() => {})),
    });
    assert.equal(shootGo.counts.droppedDelayed ?? 0, 0, 'enemy wind-up alone drops nothing');
    assert.equal(shootGo.counts.answers.used, 1, 'one record per answer: used');
    assert.equal(shootGo.rows.find((r) => r.tick === 3)?.action, 'close_distance', 'reply survives the shooting wind-up');
  }
}

console.log('menu dispatch checks: ok');
