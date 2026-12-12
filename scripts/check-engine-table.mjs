import { index } from '../src/lf2data/tables.mjs';
import { ticksToMeet } from '../src/state/enemykit.mjs';

let bad = 0;
const eq = (got, want, what) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'ok ' : 'BAD'} ${what}: ${JSON.stringify(got)}${ok ? '' : ` (want ${JSON.stringify(want)})`}`);
  if (!ok) bad++;
};

const diskId = index.find((r) => /john_biscuit/.test(r.file))?.id;
const davis = index.find((r) => r.type === 0 && r.character === 'Davis')?.id;
const meet = ticksToMeet({ id: diskId, frame: 40, x: 0 }, { id: davis, frame: 0, x: 300, facing: 'left' }, 1);
eq(meet != null && meet > 8, true, `ticksToMeet from the energy disk's box-less frame 40 is a number past its 8 box-less ticks (${meet})`);

{
  const wind = index.find((r) => r.file === 'henry_wind').id;
  eq(ticksToMeet({ id: wind, frame: 0, x: 0, speed: 0 }, { id: 11, frame: 0, x: 1000, facing: 'left' }, 1), null, "Henry's wind v a body 1,000 away");
}
{
  // Deep's sword wave drains hit_a=50/tick from 500 HP -> dies after 10 ticks (~150 px travel).
  const deepBall = index.find((r) => r.file === 'deep_ball').id;
  const near = ticksToMeet({ id: deepBall, frame: 0, x: 0, hp: 500 }, { id: davis, frame: 0, x: 150, facing: 'left' }, 1);
  eq(near != null && near <= 10, true, `Deep's sword wave reaches 150 away within 10 ticks (${near})`);
  eq(ticksToMeet({ id: deepBall, frame: 0, x: 0, hp: 500 }, { id: davis, frame: 0, x: 350, facing: 'left' }, 1), null, "Deep's sword wave dies before 350 away");
  eq(ticksToMeet({ id: deepBall, frame: 0, x: 0, hp: 100 }, { id: davis, frame: 0, x: 150, facing: 'left' }, 1), null, "Deep's sword wave with 100 HP (2 ticks left) dies before 150 away");

  // Freeze's whirlwind uses itr kind 15/16 and dvx=-2 (with facing reversed, dir=+1 moves forward).
  const colId = index.find((r) => r.file === 'freeze_column').id;
  const whirl = ticksToMeet({ id: colId, frame: 153, x: 220, hp: 500 }, { id: davis, frame: 0, x: 320, facing: 'left' }, 1);
  eq(whirl != null && whirl > 0 && whirl < 30, true, `Freeze's whirlwind (kind 15, dvx -2) reaches 100 ahead (${whirl})`);
  eq(ticksToMeet({ id: colId, frame: 153, x: 220, hp: 500 }, { id: davis, frame: 0, x: 80, facing: 'right' }, 1), null, "Freeze's whirlwind ignores enemy behind it");
  eq(ticksToMeet({ id: colId, frame: 0, x: 270, hp: 500, speed: 8 }, { id: davis, frame: 0, x: 420, facing: 'left' }, 1), null, "Freeze's stationary rising column cannot reach 150 away even if caster walks toward it (speed=8)");

  // Spent homing shots past the target return null, never 0.
  const chaseId = index.find((r) => r.file === 'dennis_chase').id;
  eq(ticksToMeet({ id: chaseId, frame: 1, x: 500, hp: 0 }, { id: davis, frame: 0, x: 350, facing: 'right' }, 1), null, "Spent Dennis chaser past enemy returns null");
  eq(ticksToMeet({ id: diskId, frame: 4, x: 500, hp: 0 }, { id: davis, frame: 0, x: 350, facing: 'right' }, 1), null, "Spent John disk (f4) past enemy returns null");
}
console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
