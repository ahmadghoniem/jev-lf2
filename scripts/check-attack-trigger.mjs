import assert from 'node:assert/strict';
import { planAction } from '../src/executor/actions.mjs';
import { keyboard, P4_KEYS as keys } from '../src/executor/keyboard.mjs';
import { profileFor } from '../src/lf2data/tables.mjs';
import { createAttackReceipts, observeBurstKeys } from '../src/executor/receipts.mjs';
import { runLoop } from '../src/executor/loop.mjs';

const profile = profileFor('woody');
const at = (frame, readers = {}) => ({
  me: { id: 10, name: 'Woody', frame, waiting: 0, x: 0, y: 0, z: 0, facing: 'right', hp: 500, mp: 500, readers },
  threats: [{ slot: 11, x: 200, y: 0, z: 0, dx: 200, dz: 0, gap: 200, zGap: 0, range: 200, infront: true, aligned: true }],
  items: [], flying: [], held: null, nearest: 200,
});
const plan = planAction('special_teleport_to_enemy', { arena: at(0), profile, keys });
const prep = plan.step(at(0), { down: [] });
assert.equal(prep.trigger ?? null, null); // one-tick typing (d1a890d): the first step is the reader reset (Down), no trigger
for (let i = 0; i < 12; i++) plan.step(at(110, { 'up+jump': 2 }), { down: [] });
const final = plan.step(at(0, { 'up+jump': 2 }), { down: [] });
assert.equal(final.trigger, keys.jump);
const holdPunch = planAction('punch_held', { arena: at(121), profile, keys }).step(at(121));
assert.deepEqual(holdPunch.tap, [keys.attack]);
const holdThrow = planAction('throw_forward', { arena: at(121), profile, keys }).step(at(121));
assert.deepEqual(holdThrow.tap, [keys.attack]);
assert.equal(holdThrow.entry, 232);
const events = [];
const kb = keyboard({ keyEvent: async (...event) => events.push(event) }, keys);
assert.equal(await kb.tap(keys.jump, 1000, { intended: true }), true);
assert.equal(await kb.tap(keys.jump, 1000, { intended: true }), false);
assert.equal(kb.dispatchCount(keys.jump), 1);
assert.equal(events.filter(([kind]) => kind === 'keyDown').length, 1);
await kb.releaseAll();
const held = keyboard({ keyEvent: async () => {} }, keys);
await held.hold([keys.attack]);
const before = held.dispatchCount(keys.attack);
assert.equal(await held.tap(keys.attack, 1000, { intended: true }), true);
assert.equal(held.dispatchCount(keys.attack), before, 'an already held key has no new keyDown');
await held.releaseAll();
const burstKb = keyboard({ keyEvent: async () => {} }, keys);
const burstEvents = [];
const burst = observeBurstKeys(burstKb, keys.attack, (key) => burstEvents.push(key));
await burst.tap(keys.up, 1000, { intended: true });
assert.deepEqual(burstEvents, []);
await burst.tap(keys.attack, 1000, { intended: true });
assert.deepEqual(burstEvents, [keys.attack]);
await burst.tap(keys.attack, 1000, { intended: true });
assert.deepEqual(burstEvents, [keys.attack]);
await burstKb.releaseAll();
const receipts = createAttackReceipts();
receipts.begin({ action: 'special_teleport_to_enemy', judgementTick: 7, tick: 10, entry: 282 });
receipts.observe({ tick: 11, previousFrame: 0, frame: 282 });
assert.equal(receipts.counts.starts, 0, 'a frame before the trigger is not a receipt');
receipts.trigger({ tick: 12, key: keys.jump });
receipts.observe({ tick: 13, previousFrame: 0, frame: 282 });
assert.deepEqual(receipts.drain().map((event) => event.event), ['attempt', 'trigger', 'started', 'end']);
assert.equal(receipts.counts.starts, 1);
receipts.begin({ action: 'shoot', judgementTick: 13, tick: 14, entry: 60,
  frames: { 60: { next: 61 }, 61: { next: 0 } } });
receipts.trigger({ tick: 14, key: keys.attack });
receipts.observe({ tick: 15, previousFrame: 0, frame: 61 });
assert.equal(receipts.counts.starts, 2, 'a sampled successor confirms a skipped entry frame');
receipts.drain();
receipts.begin({ action: 'shoot', judgementTick: 14, tick: 15, entry: 60 });
receipts.close('reflex', 16);
assert.equal(receipts.drain().at(-1).reason, 'reflex');
assert.deepEqual(receipts.counts, { attempts: 3, triggers: 2, starts: 2, terminal: { started: 2, reflex: 1 },
  followUps: { picked: 0, landed: 0, late: 0, ended: {} } });
{
  // 12-15 follow-up tally: a picked follow-up that starts counts as landed, any other end by its reason.
  const r = createAttackReceipts();
  r.begin({ action: 'then_ball1', judgementTick: 1, tick: 2, entry: 70 });
  r.trigger({ tick: 3, key: keys.attack });
  r.observe({ tick: 4, previousFrame: 0, frame: 70 });
  r.begin({ action: 'then_ball1', judgementTick: 5, tick: 6, entry: 70 });
  r.close('short_mp', 6);
  assert.deepEqual(r.counts.followUps, { picked: 2, landed: 1, late: 0, ended: { short_mp: 1 } });
}
{
  let tick = 0, fired = false, asks = 0;
  const logs = [];
  const clock = Date.now, base = clock();
  Date.now = () => base + tick * 33;
  const policy = { name: 'student', questions: () => ({}), readyInMs: () => asks ? 100000 : 0,
    decide: () => { asks++; return Promise.resolve({ action: 'shoot' }); } };
  const pool = { next: async () => {
    tick++;
    return [
      { slot: 0, type: 0, id: 4, name: 'Henry', x: 100, y: 0, z: 300, Ts: fired ? 60 : 0, waiting: 0,
        qe: 500, je: 500, Ke: 500, As: 0, group: 0, bo: true, Eh: 2, Fh: 2, _h: -1 },
      { slot: 1, type: 0, id: 11, name: 'Davis', x: 300, y: 0, z: 300, Ts: 0, waiting: 0,
        qe: 500, je: 500, Ke: 500, As: 1, group: 1, _h: -1 },
    ];
  } };
  const fakeKeys = { unseen: [], stats: { down: [] }, input: {}, holdsDirection: () => true,
    hold: async () => {}, tap: async (key) => { if (key === keys.attack) fired = true; return true; },
    quickDouble: async () => {}, releaseAll: async () => {} };
  const run = { useSchema: () => ({}), judgement: () => {}, tick: (row) => logs.push(row) };
  let counts;
  try {
    counts = await runLoop({ cdp: { scopeVars: async () => { throw new Error('offline'); } }, pool,
      kb: fakeKeys, policy, run, name: 'Henry', seconds: 0.5, decideEveryMs: 0, verifyInput: false });
  } finally { Date.now = clock; }
  const events = logs.flatMap((row) => row.attackEvents ?? []);
  assert.equal(events.find((event) => event.event === 'attempt')?.judgementTick, 1);
  assert.ok(events.some((event) => event.event === 'trigger' && event.key === keys.attack));
  assert.ok(events.some((event) => event.event === 'started' && event.frame === 60));
  assert.equal(counts.attackReceipts.starts, 1);
}
{
  // 12-15 (the owner: "Ask early: as soon as a move with a follow-up window starts ... send the follow-up question right
  // away"): on the first frame of Davis's ball (240), his next-round window is 10 ticks away, yet the question goes
  // out on that tick as a change (before 12-15 it waited until the window was a reply's time away).
  let tick = 0;
  const clock = Date.now, base = clock();
  Date.now = () => base + tick * 33;
  const asked = [];
  const policy = { name: 'student', questions: () => ({}), readyInMs: () => 0,
    decide: () => { asked.push(tick); return new Promise(() => {}); } };
  const pool = { next: async () => {
    tick++;
    return [
      { slot: 0, type: 0, id: 11, name: 'Davis', x: 100, y: 0, z: 300, Ts: 240, waiting: 0,
        qe: 500, je: 500, Ke: 400, As: 0, group: 0, bo: true, _h: -1 },
      { slot: 1, type: 0, id: 4, name: 'Henry', x: 500, y: 0, z: 300, Ts: 0, waiting: 0,
        qe: 500, je: 500, Ke: 500, As: 1, group: 1, _h: -1 },
    ];
  } };
  const fakeKeys = { unseen: [], stats: { down: [] }, input: {}, holdsDirection: () => true,
    hold: async () => {}, tap: async () => true, quickDouble: async () => {}, releaseAll: async () => {} };
  let counts;
  try {
    counts = await runLoop({ cdp: { scopeVars: async () => { throw new Error('offline'); } }, pool, kb: fakeKeys,
      policy, run: { useSchema: () => ({}), judgement: () => {}, tick: () => {} }, name: 'Davis', seconds: 0.2,
      decideEveryMs: 0, verifyInput: false });
  } finally { Date.now = clock; }
  assert.equal(asked[0], 1, `asked on the move's first frame: ${asked}`);
  assert.equal(counts.changeAsks, 1, 'the follow-up window made it a change ask');
  console.log('12-15 follow-up window asked on the move\'s first frame: ok');
}
{
  const jumpFoe = { slot: 11, id: 9, name: 'Dennis', frame: 212, x: 100, y: -50, vy: 0, z: 0,
    dx: 100, dz: 0, dy: -50, gap: 100, zGap: 0, range: 100, infront: true, aligned: true, doing: 'in_the_air' };
  const woodyJump = { ...at(0), threats: [jumpFoe] };
  const tiger = planAction('special_tiger_dash', { arena: woodyJump, profile, keys }).step(woodyJump, { down: [] });
  assert.deepEqual(tiger.tap, [keys.defend, keys.right]);
  const davisJump = { me: { ...at(0).me, id: 11, name: 'Davis' }, threats: [jumpFoe], items: [], flying: [], held: null, nearest: 100 };
  const dragon = planAction('special_dragon_punch', { arena: davisJump, profile: profileFor('Davis'), keys }).step(davisJump, { down: [] });
  assert.deepEqual(dragon.tap, [keys.defend, keys.up]);
  const farPunch = { ...at(0), threats: [{ ...at(0).threats[0], x: 150, dx: 150, gap: 150, range: 150 }] };
  const punchStep = planAction('punch', { arena: farPunch, profile: profileFor('Davis'), keys }).step(farPunch, { down: [] });
  assert.deepEqual(punchStep.hold, []);
  assert.deepEqual(punchStep.tap, [keys.attack]);
}
console.log('attack trigger: final Jump and actual keyboard dispatch verified');
{
  // The menu preserves the measured contact distance. The executor types the
  // same input on either side of it.
  const { buildOptions } = await import('../src/state/options.mjs');
  const mk = (id, name, gap) => ({
    me: { id, name, frame: 0, waiting: 0, x: 0, y: 0, z: 0, facing: 'right', hp: 500, mp: 500 },
    threats: [{ slot: 11, x: gap, y: 0, z: 0, dx: gap, dz: 0, gap, zGap: 0, range: gap, infront: true, aligned: true }],
    items: [], flying: [], held: null, nearest: gap,
  });
  const fires = (action, arena, profile) => (planAction(action, { arena, profile, keys }).step(arena, { down: [] }).tap ?? []).length > 0;
  const firen = profileFor('Firen');
  assert.match(buildOptions({ profile: firen, myId: 7, nearest: 59, mp: 500, hp: 500, hpMax: 500,
    hasTarget: true, aligned: true }).punch, /^Punch from where you stand\./, 'Firen punch prints no reach');
  assert.ok(fires('punch', mk(7, 'Firen', 59), firen), 'Firen punch fires at 59');
  assert.ok(fires('punch', mk(7, 'Firen', 60), firen), 'Firen punch still fires at 60');
  const davis = profileFor('Davis');
  assert.match(buildOptions({ profile: davis, myId: 11, nearest: 150, mp: 500, hp: 500, hpMax: 500,
    hasTarget: true, aligned: true }).special_dragon_punch, /^(?!.*reaching)/, 'dragon_punch prints no reach');
  assert.ok(fires('special_dragon_punch', mk(11, 'Davis', 136), davis), 'dragon_punch fires at 136');
  assert.ok(fires('special_dragon_punch', mk(11, 'Davis', 137), davis), 'dragon_punch still fires at 137');
  assert.match(buildOptions({ profile: firen, myId: 7, nearest: 93, mp: 500, hp: 500, hpMax: 500,
    hasTarget: true, aligned: true }).special_explosion, /within 93 around you/, 'explosion prints 93');
  assert.ok(fires('special_explosion', mk(7, 'Firen', 93), firen), 'explosion fires at 93');
  assert.ok(fires('special_explosion', mk(7, 'Firen', 94), firen), 'explosion still fires at 94');
  console.log('measured reach remains in the menu and does not veto an input');
}
