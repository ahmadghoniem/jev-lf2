// The value lists of the price and HP-limit pairs (training/pair-twins.mjs): margins kept, the last two digits match, both sides spread.
import assert from 'node:assert/strict';
import { mpTwins, TRANSFORM, valueStore } from '../training/pair-twins.mjs';
import { marginOk } from '../training/pair-margins.mjs';

for (const cost of [40, 50, 70, 75, 100, 125, 150, 200, 225, 250, 300, 350]) {
  for (const split of ['train', 'dev']) {
    const pairs = mpTwins(cost, split === 'train' ? 8 : 4, split);
    assert.ok(pairs.length >= 3, `${cost} ${split}: ${pairs.length} pairs`);
    assert.equal(new Set(pairs.map(String)).size, pairs.length, `${cost}: a pair twice`);
    for (const [fails, works] of pairs) assert.ok(fails >= 0 && works <= 500 && marginOk('mp', works, cost, fails), `${cost}: ${fails}/${works}`);
    const twins = pairs.filter(([a, b]) => (b - a) % 100 === 0);
    assert.ok(twins.length >= pairs.length - 2, `${cost} ${split}: only ${twins.length} of ${pairs.length} share the last two digits`);
    assert.ok(Math.max(...pairs.map((p) => p[1])) >= (split === 'train' ? 475 : 400), `${cost} ${split}: nothing near a full bar`);
  }
}
for (const list of Object.values(TRANSFORM)) for (const [fails, works] of list) assert.ok(marginOk('hp', works, 150, fails), `${fails}/${works}`);

const v = valueStore();
v.add('train', 'John', 176, 'a/1'); v.add('train', 'John', 376, 'b/2'); v.add('dev', 'John', 175, 'c/3'); v.add('train', 'John', 176, 'd/4');
assert.deepEqual(v.find('train', 'John', [175, 375]), { fails: 176, works: 376, failsAt: 'a/1', worksAt: 'b/2' }, 'both sides move together, first receipt kept');
assert.equal(v.find('dev', 'John', [175, 375]), null, 'a value of the other split is never used');
assert.equal(v.find('train', 'John', [175, 375], (f) => f < 176), null, 'the margin is asked of the real values');
v.add('train', 'John', 502, 'e/5'); v.add('train', 'John', 202, 'f/6');
assert.equal(v.find('train', 'John', [200, 500]), null, 'no value past the full bar');
console.log('check-pair-twins ok');
