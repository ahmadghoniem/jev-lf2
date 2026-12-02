/**
 * T1 check (neon-plan/housekeeping-1202.md): the per-hit and per-phase records the profile builder writes, against the
 * values the council verified from the game's own data (lf2-s11 rounds 1-2: `_res_data/henry_wind-r.txt`,
 * `framechain.py`). Rebuild the tables first: node scripts/build-move-tables.mjs
 *   node scripts/check-engine-table.mjs
 */
import { profileFor, index } from '../src/lf2data/tables.mjs';
import { ticksToMeet } from '../src/state/enemykit.mjs';

let bad = 0;
const eq = (got, want, what) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'ok ' : 'BAD'} ${what}: ${JSON.stringify(got)}${ok ? '' : ` (want ${JSON.stringify(want)})`}`);
  if (!ok) bad++;
};
const move = (f, name) => profileFor(f).moves.find((m) => m.name === name);
const cols = (m, k) => m.phases.map((p) => p[k]);

const hw = move('Henry', 'blastpush');
eq(cols(hw, 'injury'), [80, 55, 20, 5], "Henry's wind: damage by phase");
eq(cols(hw, 'fall'), [70, 60, 40, 20], "Henry's wind: fall by phase");
eq(cols(hw, 'bdefend'), [60, 36, 16, 16], "Henry's wind: guard cost by phase");
eq(hw.phases.map((p) => [p.from, p.until]), [[0, 5], [5, 9], [9, 12], [12, 15]], "Henry's wind: ticks of each phase (engine-proofs table)");
eq(hw.boxlessTicks, 0, "Henry's wind: live at spawn");

const lw = move('Louis', 'blastpush');
eq(lw.boxlessTicks, 6, "Louis's wind: six box-less ticks (frames 50-52)");
eq([lw.phases[0].injury, lw.phases[0].fall, lw.phases[0].bdefend], [60, 70, 60], "Louis's wind: frame 53");
eq(cols(lw, 'bdefend'), [60, 36, 16, 16], "Louis's wind: guard cost by phase");

const bis = move('John', 'biscuit');
eq([bis.hitTicks, bis.boxlessTicks, bis.hitTicks + bis.boxlessTicks], [10, 8, 18], "John's biscuit: spawn +10, live at +18");

const ch = move('Dennis', 'chase_ball');
eq(ch.phases.map((p) => [p.injury, p.fall]), [[65, 70], [40, 70]], "Dennis's chaser: 65 then 40, fall 70 throughout");
const star = move('Rudolf', 'punch_Fa');
eq(star.phases.map((p) => [p.injury, p.fall, p.bdefend]), [[25, 20, 12], [22, 20, 12]], "Rudolf's star: 25 then 22, fall 20, guard 12");

const mp = move('Davis', 'many_punch');
eq({ d: mp.hitDamages, at: mp.hitAt, g: mp.hitGuard }, { d: [25, 25, 25, 25], at: [2, 9, 18, 29], g: [16, 16, 16, 60] }, "Davis's many_punch per hit");
const tk = move('Louis', '1000foot');
eq([tk.hitGuard.at(-1), tk.hitFalls.at(-1)], [60, 70], "Louis's 1000-foot: the last kick (frame 257) guard 60, fall 70");

// ticksToMeet from a box-less spawn frame: John's biscuit on frame 40, a body 300 ahead.
const biscuitId = index.find((r) => /john_biscuit/.test(r.file))?.id;
const davis = index.find((r) => r.type === 0 && r.character === 'Davis')?.id;
const meet = ticksToMeet({ id: biscuitId, frame: 40, x: 0 }, { id: davis, frame: 0, x: 300, facing: 'left' }, 1);
eq(meet != null && meet > 8, true, `ticksToMeet from the biscuit's box-less frame 40 is a number past its 8 box-less ticks (${meet})`);

// Henry's wind ends after about 15 ticks: it never meets a body 1,000 away (sol's review, 12-02: it read 18).
{
  const wind = index.find((r) => r.file === 'henry_wind').id;
  eq(ticksToMeet({ id: wind, frame: 0, x: 0, speed: 0 }, { id: 11, frame: 0, x: 1000, facing: 'left' }, 1), null, "Henry's wind v a body 1,000 away");
}
console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
