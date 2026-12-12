// Check the keys for the two walk-ins and the plain run on saved off-lane asks.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planAction } from '../src/executor/actions.mjs';
import { P4_KEYS } from '../src/executor/keyboard.mjs';
import { profileFor } from '../src/lf2data/tables.mjs';
import { doing } from '../src/state/arena.mjs';
import { attackReach, BOT } from '../src/state/bot.mjs';

const games = readFileSync('runs/paired-t5-loop.jsonl', 'utf8')
  .trim().split('\n').map(JSON.parse).filter((r) => r.run && r.status === 0);
const keys = P4_KEYS;
let checked = 0;
for (const game of games) {
  const rows = readFileSync(`runs/${game.run}/judgements.jsonl`, 'utf8').trim().split('\n');
  for (const line of rows) {
    const { arena } = JSON.parse(line);
    const target = arena?.threats?.[0];
    if (!target || arena.walls?.length || !['neutral', 'walking'].includes(doing(arena.me))) continue;
    const profile = profileFor(arena.me.name);
    if (!profile) continue;
    const dx = target.x - arena.me.x;
    const dz = target.z - arena.me.z;
    if (Math.abs(dx) <= attackReach(profile, target) || Math.abs(dz) <= BOT.AIM_MAX_Z) continue;
    const horizontal = dx > 0 ? keys.right : keys.left;
    const depth = dz > 0 ? keys.down : keys.up;
    const step = (action) => planAction(action, { arena, profile, keys }).step(arena);
    assert.deepEqual(step('run_in'), { hold: [horizontal], run: horizontal });
    assert.deepEqual(step('close_in').hold, [horizontal, depth]);
    assert.deepEqual(step('line_up').hold, [depth]);
    checked++;
  }
}
assert.ok(checked >= 100, `expected at least 100 off-lane asks outside punch reach, got ${checked}`);
console.log(`walk-in keys checked on ${checked} saved asks`);
