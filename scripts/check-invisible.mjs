import assert from 'node:assert/strict';
import { offer } from '../src/executor/policies.mjs';
import { readArena, semanticState, enemyHitWindow } from '../src/state/arena.mjs';
import { profileFor, framesFor, index } from '../src/lf2data/tables.mjs';
import { BODY_HALF } from '../src/lf2data/frames.mjs';

// invisible_ticks (owner ruling 12-11, council lf2-final-review round 4):
// while Rudolf's blink counter is negative his body cannot be hit (px.js
// ZLbB skips every hit except itr kinds 8 and 14 when es != 0), but the menu
// stays. The state carries the raw neutral fact `invisible_ticks` (ticks left
// until blink returns to 0), present only while blink is negative.

const meJohn = { id: 2, name: 'John', frame: 0, waiting: 0, x: 0, y: 0, z: 0, facing: 'right', mp: 400, hp: 300, hpMax: 500, team: 10 };
const foeBase = (extra) => ({
  slot: 11, id: 6, name: 'Rudolf', x: 150, y: 0, z: 0, dx: 150, dz: 0, dy: 0, gap: 150, zGap: 0, yGap: 0,
  range: 150, side: 'right', infront: true, aligned: true, onScreen: true, facing: 'left',
  hp: 400, mp: 200, doing: 'standing', waiting: 0, frame: 0, ...extra,
});
const wrap = (me, foe) => ({
  me, threats: [foe], allies: [], held: null, items: [], energy: [], ownEnergy: [],
  walls: [], flying: [], nearest: foe.gap, answerTicks: 3,
});

// 1. Synthetic blink states: negative blink renders the field, zero or
// positive blink omits it, and a legacy arena without blink omits it too.
{
  const stNeg = semanticState({ arena: wrap(meJohn, foeBase({ blink: -180 })), profile: profileFor('John') });
  assert.equal(stNeg.threats[0].invisible_ticks, 180, 'blink -180 renders invisible_ticks 180');

  const stNeg1 = semanticState({ arena: wrap(meJohn, foeBase({ blink: -1 })), profile: profileFor('John') });
  assert.equal(stNeg1.threats[0].invisible_ticks, 1, 'blink -1 renders invisible_ticks 1');

  const stZero = semanticState({ arena: wrap(meJohn, foeBase({ blink: 0 })), profile: profileFor('John') });
  assert.equal(stZero.threats[0].invisible_ticks, undefined, 'blink 0 omits invisible_ticks');

  const stPos = semanticState({ arena: wrap(meJohn, foeBase({ blink: 12 })), profile: profileFor('John') });
  assert.equal(stPos.threats[0].invisible_ticks, undefined, 'positive blink (get-up invulnerability) omits invisible_ticks');

  const stLegacy = semanticState({ arena: wrap(meJohn, foeBase({ frame: 230 })) });
  assert.equal(stLegacy.threats[0].invisible_ticks, undefined, 'legacy arena without blink omits invisible_ticks');

  // A negative blink is not a get-up blink: nothing hides, the menu stays.
  assert.equal(enemyHitWindow(foeBase({ blink: -150 })).hittableIn, 0, 'negative blink is not a get-up blink');
  assert.equal(stNeg.threats[0].hittable_in_ticks, undefined, 'invisible foe carries no hittable_in_ticks');
  const menu = offer(wrap(meJohn, foeBase({ blink: -150 })), profileFor('John'));
  assert.ok('punch' in menu, 'punch stays offered against an invisible foe');
  assert.ok(JSON.stringify(stNeg.threats[0]).includes('invisible_ticks'), 'field present in rendered threat');
}

// 2. Frame-data fixture: Rudolf frame 257 (disappear, state 15) plays
// `next 1280`, which sets blink to 1100 - 1280 = -180, i.e. 180 ticks of
// invisibility counting back up to 0 (px.js @931568).
{
  const row = index.find((r) => r.type === 0 && r.character?.toLowerCase() === 'rudolf');
  assert.ok(row, 'rudolf fighter row exists');
  const fr = framesFor(row.id)?.[257];
  assert.ok(fr, 'rudolf frame 257 exists');
  assert.equal(fr.state, 15, 'rudolf frame 257 is state 15 (disappear)');
  assert.equal(fr.next, 1280, 'rudolf frame 257 plays next 1280');
  assert.equal(1100 - fr.next, -180, 'next 1280 sets blink to -180: 180 invisible ticks');
  assert.ok((fr.bdy?.length ?? 0) > 0, 'frame 257 still has a body box (visibility, not hittability, changes)');
}

// A standing ice column reaches the danger list like the field (12-11).
{
  const col = { slot: 30, name: 'freeze_column', x: 100, y: 0, z: 0, dx: 100, dz: 0, range: 100, infront: true,
    half: 20, zHalf: 12, breaks: true };
  const st = semanticState({ arena: { ...wrap(meJohn, foeBase({ x: 300, dx: 300, gap: 300, range: 300 })), walls: [col] },
    profile: profileFor('John') });
  const d = (st.danger ?? []).find((x) => x.what === 'ice column');
  assert.ok(d && d.distance === 100 && d.side === 'front' && d.line === 'on your line', `ice column in danger: ${JSON.stringify(st.danger)}`);
}

// Enemy ground fire reaches the danger list before we stand in it (owner 12-12). Flames 211 facing left have their
// box at x-20..x+16 (centerx 18, itr x 2 w 36); touching flames are one patch; a flame lives while its hp lasts
// (frame 57 hit_a 60 each of its 2 ticks, px.js @859485); a burnt-out flame (hp 0, frames 70-73, no box) is not listed.
{
  const flame = (slot, x, frame, hp) => ({ slot, id: 211, name: 'firen_flame', type: 3, x, y: 0, z: 0, dx: x, dz: 0,
    frame, hp, facing: 'left', range: Math.abs(x), energy: true, inFlight: false, speed: 0 });
  const energy = [flame(50, 100, 52, 500), flame(51, 115, 52, 500), flame(52, 130, 52, 500), flame(53, 400, 55, 80),
    flame(54, 0, 71, 0)];
  const st = semanticState({ arena: { ...wrap(meJohn, foeBase({ x: 600, dx: 600, gap: 600, range: 600 })), energy },
    profile: profileFor('John') });
  const fires = (st.danger ?? []).filter((x) => x.what === "enemy's ground fire");
  assert.equal(fires.length, 2, `two patches: ${JSON.stringify(st.danger)}`);
  assert.deepEqual(fires[0], { what: "enemy's ground fire", distance: 80 - BODY_HALF, side: 'front', length: 66,
    line: 'on your line', burns_for_ticks: 75 });
  assert.equal(fires[1].distance, 380 - BODY_HALF);
  assert.equal(fires[1].burns_for_ticks, 6);
  assert.ok(!fires.some((f) => f.under_you), 'a burnt-out flame under us is not fire');
}

// 3. own_objects: our force field, heal orb, ice columns (leaving danger while enemy columns stay),
// and merged ground fire patches. Missing hp/waiting/facing never crashes or invents values.
{
  const meJohnWithSlot = { ...meJohn, slot: 0 };
  const foeFar = foeBase({ x: 600, dx: 600, gap: 600, range: 600 });
  const field = { slot: 50, id: 200, name: 'john_ball', type: 3, x: 51, y: 0, z: 0, dx: 51, dz: 0,
    range: 51, infront: true, frame: 62, hp: 400, facing: 'right', group: 10 };
  const fieldFading = { ...field, slot: 51, frame: 67, hp: 0 };
  const fieldNoHp = { ...field, slot: 52, hp: undefined };
  const orb = { slot: 53, id: 200, name: 'john_ball', type: 3, x: 42, y: 0, z: 5, dx: 42, dz: 5,
    range: 42, infront: true, frame: 52, hp: 450, facing: 'right', group: 10 };
  const orbFading = { ...orb, slot: 54, frame: 55, hp: 0 };
  const ownCol = { slot: 55, id: 212, name: 'freeze_column', type: 3, x: 110, y: 0, z: 0, dx: 110, dz: 0,
    range: 110, infront: true, frame: 5, waiting: 10, hp: 500, group: 10 };
  const ownColRiseEnd = { ...ownCol, slot: 56, x: 160, dx: 160, range: 160, frame: 4, waiting: 0 };
  const ownColNoWait = { ...ownCol, slot: 57, x: 210, dx: 210, range: 210, frame: 5, waiting: undefined };
  const ownWall = { slot: 55, name: 'freeze_column', x: 110, y: 0, z: 0, dx: 110, dz: 0, range: 110,
    infront: true, half: 31, zHalf: 16, breaks: true }; // legacy wall without `ours`: matched by ownEnergy slot
  const foeWall = { slot: 60, name: 'freeze_column', x: 260, y: 0, z: 0, dx: 260, dz: 0, range: 260,
    infront: true, half: 31, zHalf: 16, breaks: true };
  const ownFlame = (slot, x, frame, hp, facing = 'left') => ({
    slot, id: 211, name: 'firen_flame', type: 3, x, y: 0, z: 0, dx: x, dz: 0,
    frame, hp, facing, range: Math.abs(x), energy: true, inFlight: false, speed: 0, group: 10,
  });

  const st = semanticState({
    arena: {
      ...wrap(meJohnWithSlot, foeFar),
      ownEnergy: [
        field, fieldFading, orb, orbFading, ownCol, ownColRiseEnd, ownColNoWait,
        ownFlame(70, -100, 52, 500), ownFlame(71, -115, 52, 500), ownFlame(72, -130, 52, 500), ownFlame(73, 0, 71, 0),
      ],
      walls: [ownWall, foeWall],
    },
    profile: profileFor('John'),
  });
  assert.ok(Array.isArray(st.own_objects), 'own_objects present');
  assert.deepEqual(st.own_objects.find((o) => o.what === 'force field'), {
    what: 'force field', distance: 51, side: 'front', line: 'on your line', ticks_left: 134,
  });
  assert.deepEqual(st.own_objects.find((o) => o.what === 'heal orb'), {
    what: 'heal orb', distance: 42, side: 'front', line: 'on your line', ticks_left: 50,
  });
  const cols = st.own_objects.filter((o) => o.what === 'ice column');
  assert.equal(cols.length, 3, 'all 3 own standing columns in own_objects');
  assert.deepEqual(cols[0], { what: 'ice column', distance: 110, side: 'front', line: 'on your line', ticks_left: 166 });
  assert.deepEqual(cols[1], { what: 'ice column', distance: 160, side: 'front', line: 'on your line', ticks_left: 180 });
  assert.deepEqual(cols[2], { what: 'ice column', distance: 210, side: 'front', line: 'on your line' },
    'missing waiting omits ticks_left on standing ice column');
  const ownFires = st.own_objects.filter((o) => o.what === 'ground fire');
  assert.equal(ownFires.length, 1, 'touching own flames merge into one patch');
  assert.deepEqual(ownFires[0], {
    what: 'ground fire', distance: 84 - BODY_HALF, side: 'behind', length: 66, line: 'on your line', ticks_left: 75,
  });
  // Our own ice column and our own ground fire must NOT be in danger; enemy column stays in danger.
  const dangerCols = (st.danger ?? []).filter((d) => d.what === 'ice column');
  assert.equal(dangerCols.length, 1, 'only enemy ice column stays in danger');
  assert.equal(dangerCols[0].distance, 260);
  assert.ok(!(st.danger ?? []).some((d) => d.what.includes('ground fire')), 'own ground fire stays out of danger');

  // Missing hp on field/flame omits ticks_left; missing facing on flame works without crash.
  const stMissing = semanticState({
    arena: { ...wrap(meJohnWithSlot, foeFar), ownEnergy: [fieldNoHp, ownFlame(74, 100, 52, undefined, undefined)] },
    profile: profileFor('John'),
  });
  assert.equal(stMissing.own_objects.find((o) => o.what === 'force field').ticks_left, undefined);
  assert.equal(stMissing.own_objects.find((o) => o.what === 'ground fire').ticks_left, undefined);

  // Empty own_objects is omitted.
  assert.equal(semanticState({ arena: wrap(meJohnWithSlot, foeFar), profile: profileFor('John') }).own_objects, undefined);

  // Casting energy_shield again while our own force field is active stays on the menu (model's choice).
  const menu = offer({ ...wrap(meJohnWithSlot, foeFar), ownEnergy: [field] }, profileFor('John'));
  assert.ok('special_energy_shield' in menu, 'energy_shield stays offered with own field active');
}

// 4. me symmetry & new fields: invisible_ticks, armour, fall_meter, hittable_in_ticks, lands_in_ticks,
// pose_ticks_left, healing_ticks, holding_hp, turned_from, stored_form. No hp_ceiling (the owner, 12-09 and 12-13).
{
  const foe = foeBase({ x: 200, dx: 200, gap: 200, range: 200 });

  // Rudolf invisible_ticks + transformed_from / stored_form
  const rudolfInvis = { ...meJohn, slot: 0, id: 5, name: 'Rudolf', blink: -120, lastForm: 11, turnedFrom: null };
  const stRud = semanticState({ arena: wrap(rudolfInvis, foe), profile: profileFor('Rudolf') });
  assert.equal(stRud.me.invisible_ticks, 120);
  assert.equal(stRud.me.hittable_in_ticks, undefined, 'negative blink does not emit hittable_in_ticks');
  assert.equal(stRud.me.stored_form, 'Davis');
  assert.equal(stRud.me.turned_from, undefined);
  // 12-14 (the owner: "keep it so that the state would show it"): before any catch Rudolf reads stored_form 'none';
  // a fighter without a turn-into-the-last-caught special has no such field.
  const rudolfNoForm = { ...rudolfInvis, lastForm: null };
  assert.equal(semanticState({ arena: wrap(rudolfNoForm, foe), profile: profileFor('Rudolf') }).me.stored_form, 'none');
  assert.equal(semanticState({ arena: wrap({ ...meJohn, slot: 0, lastForm: null }, foe), profile: profileFor('John') }).me.stored_form, undefined);

  // Rudolf currently transformed into Davis: turned_from is Rudolf, stored_form omitted (same as current form)
  const rudolfAsDavis = { ...meJohn, slot: 0, id: 11, name: 'Davis', turnedFrom: 5, lastForm: 11 };
  const stTrans = semanticState({ arena: wrap(rudolfAsDavis, foe), profile: profileFor('Davis') });
  assert.equal(stTrans.me.turned_from, 'Rudolf');
  assert.equal(stTrans.me.stored_form, undefined);

  // Louis armour on / off (guard above 1) / off (attacking), and omitted on LouisEX
  const louisBase = { ...meJohn, slot: 0, id: 6, name: 'Louis', guard: 0, frame: 0 };
  assert.equal(semanticState({ arena: wrap(louisBase, foe), profile: profileFor('Louis') }).me.armour, 'on');
  assert.equal(semanticState({ arena: wrap({ ...louisBase, guard: 5 }, foe), profile: profileFor('Louis') }).me.armour, 'off (guard above 1)');
  assert.equal(semanticState({ arena: wrap({ ...louisBase, frame: 60 }, foe), profile: profileFor('Louis') }).me.armour, 'off (attacking)');
  assert.equal(semanticState({ arena: wrap({ ...louisBase, id: 50, name: 'LouisEX' }, foe) }).me.armour, undefined);

  // fall_meter, hittable_in_ticks (get-up/thaw blink), lands_in_ticks
  const meAir = { ...meJohn, slot: 0, id: 11, name: 'Davis', fall: 40, blink: 12, y: -40, vy: -2, frame: 212 };
  const stAir = semanticState({ arena: wrap(meAir, foe), profile: profileFor('Davis') });
  assert.equal(stAir.me.fall_meter, '40 of 70');
  assert.equal(stAir.me.hittable_in_ticks, 12);
  assert.ok(Number.isInteger(stAir.me.lands_in_ticks) && stAir.me.lands_in_ticks > 0, `lands_in_ticks: ${stAir.me.lands_in_ticks}`);
  assert.equal(stAir.me.pose_ticks_left, undefined, 'in_the_air omits pose_ticks_left');

  // pose_ticks_left across locked poses: staggered, dizzy, frozen (f200/f201/thaw f202), casting (Rudolf f257 next 1280)
  const pose = (overrides, held = null) => semanticState({
    arena: { ...wrap({ ...meJohn, slot: 0, id: 11, name: 'Davis', ...overrides }, foe), held },
  }).me;
  assert.equal(pose({ frame: 0 }).pose_ticks_left, undefined, 'standing omits pose_ticks_left');
  assert.equal(pose({ frame: 220, waiting: 2 }).pose_ticks_left, 5, 'staggered pose_ticks_left');
  assert.equal(pose({ frame: 226, waiting: 0 }).pose_ticks_left, 28, 'dizzy pose_ticks_left');
  assert.equal(pose({ frame: 200, waiting: 0 }).pose_ticks_left, 94, 'frozen f200 pose_ticks_left');
  assert.equal(pose({ frame: 201, waiting: 20 }).pose_ticks_left, 71, 'frozen f201 pose_ticks_left');
  assert.equal(pose({ frame: 201, waiting: undefined }).pose_ticks_left, undefined, 'frozen without waiting omits pose_ticks_left');
  assert.equal(pose({ frame: 202, waiting: 0, blink: 20 }).pose_ticks_left, undefined, 'thaw f202 omits pose_ticks_left');
  assert.equal(pose({ frame: 202, waiting: 0, blink: 20 }).hittable_in_ticks, 20, 'thaw f202 emits hittable_in_ticks');
  assert.equal(pose({ id: 5, name: 'Rudolf', frame: 257, waiting: 0 }).pose_ticks_left, 2, 'Rudolf f257 (next 1280) pose_ticks_left');

  // healing_ticks (S3, Gs, milk drinking) on both me and threat; recoverable HP is not stated
  const stHeal = semanticState({
    arena: wrap(
      { ...meJohn, slot: 0, hp: 310, darkHp: 420, hpMax: 500, heal: 1064, healTick: 0 },
      foeBase({ hp: 250, darkHp: 380, hpMax: 500, heal: 0, healTick: 48 }),
    ),
    profile: profileFor('John'),
  });
  assert.equal(stHeal.me.hp_ceiling, undefined);
  assert.equal(stHeal.me.healing_ticks, 64);
  assert.equal(stHeal.threats[0].hp_ceiling, undefined);
  assert.equal(stHeal.threats[0].healing_ticks, 48);

  // Inactive heal omits healing_ticks
  const stFull = semanticState({
    arena: wrap({ ...meJohn, slot: 0, darkHp: 500, hpMax: 500, heal: 0 }, foeBase({ darkHp: undefined })),
    profile: profileFor('John'),
  });
  assert.equal(stFull.me.hp_ceiling, undefined);
  assert.equal(stFull.me.healing_ticks, undefined);
  assert.equal(stFull.threats[0].hp_ceiling, undefined);
  assert.equal(stFull.threats[0].healing_ticks, undefined);

  // Milk drinking emits healing_ticks; beer drinking does not (beer refills MP only)
  const milk = { slot: 50, id: 122, name: 'weapon6', hp: 180, weaponHp: 450, holder: 0 };
  const beer = { slot: 51, id: 123, name: 'weapon8', hp: 180, weaponHp: 450, holder: 0 };
  const stMilk = pose({ frame: 55, waiting: 0 }, milk);
  assert.equal(stMilk.healing_ticks, 90, 'drinking milk emits healing_ticks (EAyD runs 2x/tick)');
  assert.equal(stMilk.pose_ticks_left, 90, 'drinking milk emits pose_ticks_left');
  assert.equal(pose({ frame: 55, waiting: 0 }, beer).healing_ticks, undefined, 'drinking beer omits healing_ticks');
  assert.equal(pose({ frame: 55, waiting: 0 }, beer).pose_ticks_left, 45, 'drinking beer emits pose_ticks_left (4/tick)');

  // holding_hp: present when weaponHp finite, omitted when missing (legacy arena)
  const sword = { slot: 52, id: 213, name: 'weapon7', hp: 500, weaponHp: 165, holder: 0 };
  const stHeld = pose({ frame: 0 }, sword);
  assert.equal(stHeld.holding, 'ice sword');
  assert.equal(stHeld.holding_hp, 165);
  assert.equal(pose({ frame: 0 }, { ...sword, weaponHp: undefined }).holding_hp, undefined);
}

// 5. Threat rows: lifted, open_ticks for frozen, holding (any weapon, not only bottles).
{
  const meHenry = { ...meJohn, slot: 0, id: 4, name: 'Henry' };
  const foeLifted = foeBase({ slot: 11, id: 11, name: 'Davis', doing: 'falling', lifted: true, frame: 182, y: -60, vy: -3 });
  const stLift = semanticState({ arena: wrap(meHenry, foeLifted), profile: profileFor('Henry') });
  assert.equal(stLift.threats[0].lifted, true);
  assert.equal(semanticState({ arena: wrap(meHenry, foeBase({ lifted: false })), profile: profileFor('Henry') }).threats[0].lifted, undefined);

  const foeFrozen = foeBase({ slot: 11, id: 11, name: 'Davis', doing: 'frozen', frame: 201, waiting: 20 });
  const stFrz = semanticState({ arena: wrap(meHenry, foeFrozen), profile: profileFor('Henry') });
  assert.equal(stFrz.threats[0].open_ticks, 71, 'frozen threat gets open_ticks');
  const foeThaw = foeBase({ slot: 11, id: 11, name: 'Davis', doing: 'frozen', frame: 202, waiting: 0, blink: 20 });
  const stThaw = semanticState({ arena: wrap(meHenry, foeThaw), profile: profileFor('Henry') });
  assert.equal(stThaw.threats[0].open_ticks, undefined, 'thawing threat omits open_ticks');
  assert.equal(stThaw.threats[0].hittable_in_ticks, 20);

  const foeSword = { slot: 60, id: 213, name: 'weapon7', hp: 500, weaponHp: 130, holder: 11 };
  const stFoeHold = semanticState({
    arena: { ...wrap(meHenry, foeBase({ slot: 11, weaponId: 213 })), items: [foeSword] },
    profile: profileFor('Henry'),
  });
  assert.equal(stFoeHold.threats[0].holding, 'ice sword');
  assert.equal(stFoeHold.threats[0].holding_hp, 130);
  assert.equal(stFoeHold.threats[0].bottle, undefined, 'bottle replaced by holding');

  // Fallback to weaponId when items list omits the held weapon
  const stFoeIdOnly = semanticState({
    arena: wrap(meHenry, foeBase({ slot: 11, weaponId: 213 })),
    profile: profileFor('Henry'),
  });
  assert.equal(stFoeIdOnly.threats[0].holding, 'ice sword');
  assert.equal(stFoeIdOnly.threats[0].holding_hp, undefined);
}

// 6. Rudolf's clones: positions, hp, doing, invisible_ticks, kept apart from real allies.
// Also exercises readArena end-to-end (S3, Gs, v3, waiting, ours, parent).
{
  const raw = [
    { slot: 0, name: 'Rudolf', id: 5, type: 0, x: 200, y: 0, z: 400, qe: 300, $e: 420, Ke: 500, je: 200,
      Ts: 0, waiting: 0, As: 0, group: 10, bo: true, S3: 1080, Gs: 0, es: -120, dh: 1, _h: 52, parent: -1 },
    { slot: 11, name: 'Davis', id: 11, type: 0, x: 500, y: 0, z: 400, qe: 400, $e: 450, Ke: 500, je: 100,
      Ts: 0, waiting: 0, As: 1, group: 21, bo: false, parent: -1 },
    // Two Rudolf clones (parent: 0)
    { slot: 50, name: 'Rudolf', id: 5, type: 0, x: 260, y: 0, z: 400, qe: 10, $e: 10, Ke: 10, je: 50,
      Ts: 9, waiting: 0, As: 0, group: 10, bo: false, es: -120, parent: 0 },
    { slot: 51, name: 'Rudolf', id: 5, type: 0, x: 140, y: 0, z: 430, qe: 10, $e: 10, Ke: 10, je: 50,
      Ts: 0, waiting: 0, As: 0, group: 10, bo: false, es: 0, parent: 0 },
    // One real ally (parent: -1)
    { slot: 2, name: 'John', id: 2, type: 0, x: 100, y: 0, z: 400, qe: 350, $e: 500, Ke: 500, je: 200,
      Ts: 0, waiting: 0, As: 0, group: 10, bo: false, parent: -1 },
    // Held weapon (v3 = 165)
    { slot: 52, name: 'weapon7', id: 213, type: 1, x: 200, y: 0, z: 400, qe: 500, v3: 165,
      Ts: 20, As: 0, group: 10, dh: -1, e3: 0 },
    // Own standing ice column (waiting: 25)
    { slot: 53, name: 'freeze_column', id: 212, type: 3, x: 300, y: 0, z: 400, qe: 500,
      Ts: 5, waiting: 25, As: 0, group: 10 },
  ];
  const arena = readArena(raw, { slot: 0, stageWidth: 1800 });
  const st = semanticState({ arena, profile: profileFor('Rudolf') });
  assert.equal(st.me.hp_ceiling, undefined);
  assert.equal(st.me.healing_ticks, 80);
  assert.equal(st.me.invisible_ticks, 120);
  assert.equal(st.me.holding, 'ice sword');
  assert.equal(st.me.holding_hp, 165);
  assert.equal(st.threats[0].hp_ceiling, undefined);
  assert.deepEqual(st.own_objects, [
    { what: 'ice column', distance: 100, side: 'front', line: 'on your line', ticks_left: 151 },
  ]);
  assert.ok(!st.danger.some((d) => d.what === 'ice column'), 'own column from readArena leaves danger');
  assert.deepEqual(st.own_clones, [
    { distance: 60, side: 'front', line: 'on your line', hp: '10 of 10', doing: 'running', invisible_ticks: 120 },
    { distance: 60, side: 'behind', line: 'below you', hp: '10 of 10', doing: 'standing' },
  ]);
  // 12-14 (the owner: one-on-one only, no ally traces): phase carries no ally fields even with a teammate on stage.
  assert.deepEqual(st.phase, { enemies_left: 1 }, 'phase has no ally fields');
}

console.log('check-invisible: ok');
