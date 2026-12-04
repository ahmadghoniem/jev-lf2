import { index } from '../src/lf2data/tables.mjs';
import { ticksToMeet } from '../src/state/enemykit.mjs';

let bad = 0;
const eq = (got, want, what) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'ok ' : 'BAD'} ${what}: ${JSON.stringify(got)}${ok ? '' : ` (want ${JSON.stringify(want)})`}`);
  if (!ok) bad++;
};

const biscuitId = index.find((r) => /john_biscuit/.test(r.file))?.id;
const davis = index.find((r) => r.type === 0 && r.character === 'Davis')?.id;
const meet = ticksToMeet({ id: biscuitId, frame: 40, x: 0 }, { id: davis, frame: 0, x: 300, facing: 'left' }, 1);
eq(meet != null && meet > 8, true, `ticksToMeet from the biscuit's box-less frame 40 is a number past its 8 box-less ticks (${meet})`);

{
  const wind = index.find((r) => r.file === 'henry_wind').id;
  eq(ticksToMeet({ id: wind, frame: 0, x: 0, speed: 0 }, { id: 11, frame: 0, x: 1000, facing: 'left' }, 1), null, "Henry's wind v a body 1,000 away");
}
console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
