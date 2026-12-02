/**
 * B8 check (housekeeping-1202.md): execution receipts. A delayed shot keeps the execution that cast it after another
 * move takes over; a reflex interruption is its own execution and the model's answer after it a new one; two answers
 * of the same name accepted one after the other are two executions.
 *   node scripts/check-receipts.mjs
 */
import assert from 'node:assert/strict';
import { createReceipts } from '../src/executor/receipts.mjs';

const r = createReceipts();
const t = [];
t.push(r.step({ action: 'special_ball1', by: 'model', fresh: true, target: 11, keys: ['KeyK'] }));
t.push(r.step({ action: 'special_ball1', by: 'model', keys: ['KeyK'], ownSlots: [60] }));            // the ball spawns
t.push(r.step({ action: 'block', by: 'reflex:block_thrown', keys: ['Period'], ownSlots: [60] }));     // reflex interrupts
t.push(r.step({ action: 'special_ball1', by: 'model', keys: [], ownSlots: [60] }));                    // the model again
t.push(r.step({ action: 'special_ball1', by: 'model', fresh: true, keys: ['KeyK'], ownSlots: [60, 61] })); // same name, new answer
const ids = t.map((x) => x.exec.id);
console.log('execution ids by tick:', ids.join(' '), '| ball 60 cast by', t[4].owners[60], '| ball 61 by', t[4].owners[61], '| pressed', t.map((x) => x.pressed.join('+') || '-').join(' '));
assert.deepStrictEqual(ids, [1, 1, 2, 3, 4], 'a reflex interruption and each accepted answer are their own execution');
assert.strictEqual(t[4].owners[60], 1, 'the delayed ball keeps the execution that cast it');
assert.strictEqual(t[4].owners[61], 4);
assert.deepStrictEqual(t.map((x) => x.pressed.join('+') || '-'), ['KeyK', '-', 'Period', '-', 'KeyK']);
assert.strictEqual(t[0].exec.target, 11);
console.log('all passed');
