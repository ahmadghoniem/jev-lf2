import assert from 'node:assert/strict';
import { createReceipts } from '../src/executor/receipts.mjs';
import { runLoop } from '../src/executor/loop.mjs';

const r = createReceipts();
const t = [];
t.push(r.step({ action: 'special_energy_blast', by: 'model', fresh: true, target: 11, keys: ['KeyK'] }));
t.push(r.step({ action: 'special_energy_blast', by: 'model', keys: ['KeyK'], ownSlots: [60] }));
t.push(r.step({ action: 'block', by: 'reflex:block_thrown', keys: ['Period'], ownSlots: [60] }));
t.push(r.step({ action: 'special_energy_blast', by: 'model', keys: [], ownSlots: [60] }));
t.push(r.step({ action: 'special_energy_blast', by: 'model', fresh: true, keys: ['KeyK'], ownSlots: [60, 61] }));
const ids = t.map((x) => x.exec.id);
console.log('execution ids by tick:', ids.join(' '), '| ball 60 cast by', t[4].owners[60], '| ball 61 by', t[4].owners[61], '| pressed', t.map((x) => x.pressed.join('+') || '-').join(' '));
assert.deepStrictEqual(ids, [1, 1, 2, 3, 4], 'a reflex interruption and each accepted answer are their own execution');
assert.strictEqual(t[4].owners[60], 1, 'the delayed ball keeps the execution that cast it');
assert.strictEqual(t[4].owners[61], 4);
assert.deepStrictEqual(t.map((x) => x.pressed.join('+') || '-'), ['KeyK', '-', 'Period', '-', 'KeyK']);
assert.strictEqual(t[0].exec.target, 11);

{
  let tick = 0;
  let resolveSecond;
  let calls = 0;
  const clock = Date.now;
  const rows = [];
  const base = clock();
  Date.now = () => base + tick * 33;
  const result = (action) => ({ action, answers: { action: { probabilities: { special_teleport_to_enemy: 0.6, close_distance: 1 } } } });
  const policy = { name: 'student', questions: () => ({}), readyInMs: () => calls === 0 || (calls === 1 && tick >= 14) ? 0 : 100000, decide: () => {
    calls++;
    if (calls === 1) return Promise.resolve(result('special_teleport_to_enemy'));
    if (calls === 2) return new Promise((resolve) => { resolveSecond = resolve; });
    return new Promise(() => {});
  } };
  const pool = { next: async () => {
    tick++;
    return [
      { slot: 0, type: 0, id: 10, name: 'Woody', x: 100, y: 0, z: 300, Ts: 0, waiting: 0,
        qe: 500, je: 500, Ke: 500, As: 0, group: 0, bo: true, Eh: 2, Fh: 2, _h: -1 },
      { slot: 1, type: 0, id: 11, name: 'Davis', x: 400, y: 0, z: 300, Ts: tick >= 14 ? 60 : 0,
        waiting: 0, qe: 500, je: 500, Ke: 500, As: 1, group: 1, _h: -1 },
    ];
  } };
  const kb = { unseen: [], stats: { down: [] }, input: {}, holdsDirection: () => true,
    hold: async (keys) => { kb.stats.down = [...keys]; kb.unseen = [...keys]; },
    tap: async (key) => { kb.stats.down.push(key); kb.unseen.push(key); return true; },
    releaseAll: async () => { kb.stats.down = []; kb.unseen = []; }, quickDouble: async () => {} };
  try {
    await runLoop({ cdp: { scopeVars: async () => { throw new Error('offline'); } }, pool, kb, policy,
      name: 'Woody', seconds: 0.7, decideEveryMs: 0, verifyInput: false,
      onTick: (row) => {
        rows.push({ tick: row.tick, action: row.action });
        if (row.tick === 2) kb.unseen = [];
        if (row.tick === 15) resolveSecond?.(result('close_distance'));
      } });
  } finally { Date.now = clock; }
  assert.equal(rows.find((row) => row.tick === 15)?.action, 'special_teleport_to_enemy');
  assert.equal(rows.find((row) => row.tick === 16)?.action, 'close_distance');
}
console.log('all passed');
