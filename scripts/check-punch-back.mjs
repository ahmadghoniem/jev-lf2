/**
 * A plain punch takes the keys from the block only for a normal ball it can send back, in time, when blocking
 * is a bad answer. The punch's text says the timing, and Freeze's ice line names the balls that turn.
 *
 *   node scripts/check-punch-back.mjs
 */

import assert from 'node:assert/strict';
import { buildOptions } from '../src/state/options.mjs';
import { planAction } from '../src/executor/actions.mjs';
import { punchBack } from '../src/executor/reflex.mjs';
import { enemyMoves, punchReturnReason } from '../src/state/enemykit.mjs';
import { profileFor, index } from '../src/lf2data/tables.mjs';

const davis = index.find((r) => r.character === 'Davis');
const profile = profileFor('davis');
const punch = profile.moves.find((m) => m.name === 'punch');
const me = { slot: 1, id: davis.id, name: 'Davis', frame: 0, waiting: 0, guard: 0, mp: 500, hp: 400,
  x: 0, z: 100, y: 0, facing: 'right' };
const foe = { slot: 2, id: 1, name: 'John', frame: 0, doing: 'neutral', x: 400, z: 140,
  dx: 400, dz: 40, gap: 400, zGap: 40, infront: true, facing: 'left' };

function ball(over = {}) {
  return { slot: 9, name: 'davis_ball', id: 207, frame: 0, energy: true, hostile: true, infront: true,
    speed: 8, range: 130, dz: 0, vz: 0, dx: 100, x: 100, z: 100, y: 0, ...over };
}
const arena = (over = {}, b = ball()) => ({ me: { ...me, ...over }, threats: [foe], items: [], energy: b ? [b] : [], flying: [] });

const back = (a, delay = 0) => punchBack(a, profile, { action: 'punch', delay });

// Davis's and Firen's balls come back. Deep's does not. Firen's flame, Dennis's chase and Henry's wind do not.
assert.equal(punchReturnReason(207, 0), null);
assert.equal(punchReturnReason(210, 0), null);
assert.equal(punchReturnReason(203, 0), 'no_return');
assert.equal(punchReturnReason(211, 0), 'no_return');
assert.equal(punchReturnReason(211, 1), 'not_normal');
assert.equal(punchReturnReason(215, 0), 'homing');
assert.equal(punchReturnReason(204, 0), 'not_normal');

// A ball inside the punch's short window (the box is up for openTicks, and a little further out than the body).
function findBall(speed, over = {}, delay = 0, want = (row) => row.inTime, ballOver = {}) {
  let found = null;
  for (let range = 30; range <= 500; range += 1) {
    const row = back(arena(over, ball({ range, speed, ...ballOver })), delay);
    found = row;
    if (want(row)) return row;
  }
  assert.fail(`no matching ball at speed ${speed}: last ${found?.reason} eta ${found?.eta} stop ${found?.stopMp}`);
}

const worn = findBall(8, { guard: 45 }, 0, (row) => row.reason === 'yield');
assert.equal(worn.reason, 'yield', `worn guard should yield, got ${worn.reason} eta ${worn.eta}`);
assert.equal(worn.yield, true);
assert.ok(worn.openTicks >= 1 && worn.openTicks <= 4, worn.openTicks);

const early = back(arena({ guard: 45 }, ball({ range: 70, speed: 40 })));
assert.equal(early.tell, true);
assert.equal(early.yield, false);
assert.equal(early.reason, 'too_early');

const late = back(arena({ guard: 45 }, ball({ range: 120, speed: 8 })));
assert.equal(late.tell, true);
assert.equal(late.yield, false);
assert.equal(late.reason, 'too_late');

const held = findBall(5, { guard: 0, mp: 500 }, 0, (row) => row.reason === 'guard_and_mp');
assert.equal(held.yield, false);
assert.equal(held.reason, 'guard_and_mp', `expected the block to stay, got ${held.reason} stop ${held.stopMp} eta ${held.eta}`);

const broken = findBall(5, { guard: 0, mp: 500, frame: 112 }, 0, (row) => row.broken && row.inTime);
assert.equal(broken.broken, true);
assert.equal(broken.yield, true, broken.reason);

const deep = back(arena({ guard: 45 }, ball({ id: 203, name: 'deep_ball' })));
assert.equal(deep.reason, 'no_return');
assert.equal(deep.yield, false);
const firen = findBall(23, { guard: 45 }, 0, (row) => row.reason === 'yield', { id: 210, name: 'firen_ball' });
assert.equal(firen.reason, 'yield');
assert.equal(firen.yield, true);
const chase = back(arena({ guard: 45 }, ball({ id: 215, name: 'dennis_chase' })));
assert.equal(chase.reason, 'homing');
const behind = back(arena({ guard: 45 }, ball({ infront: false })));
assert.equal(behind.reason, 'behind');
const off = back(arena({ guard: 45 }, ball({ dz: 20 })));
assert.equal(off.reason, 'off_line');
assert.equal(back(arena({ guard: 45 }), 0).yield && punchBack(arena({ guard: 45 }), profile, { action: 'run_attack' }).yield, false);

// The guard holds and the ball is in time. Below the cheapest special that stops it, the punch takes the keys;
// at or above that cost, the block stays.
const roomy = ball({ range: held.ball.range, speed: held.ball.speed });
const poor = back(arena({ guard: 0, mp: 0 }, roomy));
assert.equal(poor.inTime, true, poor.reason);
assert.equal(poor.worn, false);
assert.ok(poor.stopMp > 0, poor.stopMp);
assert.equal(poor.yield, true, `mp 0 should yield (stop ${poor.stopMp})`);
const rich = back(arena({ guard: 0, mp: 500 }, roomy));
assert.equal(rich.yield, false);
assert.equal(rich.reason, 'guard_and_mp');

function asTold(row) {
  return { eta: row.eta, reason: row.reason, inTime: row.inTime, hit: row.hit };
}
const saidRow = findBall(8, { guard: 45 }, 8, (row) => row.inTime);
const said = buildOptions({ profile, hasTarget: true, nearest: 200, mp: 500, hp: 400, aligned: true,
  myId: davis.id, myFrame: 0, answerTicks: 8, ballBack: asTold(saidRow) });
assert.match(said.punch, /hits in \d+ ticks; the ball arrives in \d+, so a punch now sends it back/);
const soonRow = back(arena({ guard: 45 }, ball({ range: 50, speed: 40 })), 8);
const soon = buildOptions({ profile, hasTarget: true, nearest: 200, mp: 500, hp: 400, aligned: true,
  myId: davis.id, myFrame: 0, answerTicks: 8, ballBack: asTold(soonRow) });
assert.equal(soonRow.reason, 'too_early');
assert.match(soon.punch, /the ball arrives before your punch lands/);
const lateRow = back(arena({ guard: 45 }, ball({ range: 140, speed: 5 })), 8);
const lateText = buildOptions({ profile, hasTarget: true, nearest: 200, mp: 500, hp: 400, aligned: true,
  myId: davis.id, myFrame: 0, answerTicks: 8, ballBack: asTold(lateRow) });
assert.equal(lateRow.reason, 'too_late');
assert.match(lateText.punch, /the punch is over before the ball arrives/);
const plain = buildOptions({ profile, hasTarget: true, nearest: 200, mp: 500, hp: 400, aligned: true, myId: davis.id, myFrame: 0 });
assert.doesNotMatch(plain.punch, /sends it back|arrives before your punch|punch is over/);
const hits = 8 + (punch.hitTicks ?? punch.startupTicks);
assert.match(said.punch, new RegExp(`hits in ${hits} ticks`));

// In that case the punch swings here, instead of walking to a far enemy off the line.
const live = arena({ guard: 45 }, ball({ range: worn.ball.range, speed: worn.ball.speed }));
const step = planAction('punch', { arena: live, profile }).step(live);
assert.ok(step.tap?.includes('KeyK'), `expected the punch, got ${JSON.stringify(step)}`);
assert.equal(step.hold?.length ?? 0, 0);
const quiet = arena({ guard: 0, mp: 500 }, ball({ range: 40, speed: 30, dz: 0 }));
const waited = planAction('punch', { arena: quiet, profile }).step(quiet);
assert.ok(!waited.tap?.includes('KeyK'), `a ball that is not the case should not be punched now: ${JSON.stringify(waited)}`);

// Freeze's ice line names the balls that turn, and nobody else's ball gets that sentence.
const lineOf = (name) => enemyMoves({ id: index.find((r) => r.character === name).id, name });
const ice = lineOf('Freeze').find((l) => l.includes('turns to ice'));
assert.ok(ice, 'Freeze should say when a ball turns to ice');
assert.match(ice, /if yours is John's, Deep's, Dennis's, Woody's, Davis's or Jack's, yours turns to ice and flies back at you while this one flies on/);
assert.doesNotMatch(ice, /if it can be/);
for (const name of ['Firen', 'Henry', 'Rudolf']) {
  assert.ok(!lineOf(name).some((l) => l.includes('turns to ice')), `${name} should not say a ball turns to ice`);
}

console.log('check-punch-back: ok', { worn: worn.eta, open: worn.openTicks, punchHit: punch.hitTicks, poor: poor.reason, stopMp: poor.stopMp, rich: rich.reason, late: late.eta });
