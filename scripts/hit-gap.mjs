import { appendFileSync } from 'node:fs';
import { connect } from '../src/cdp/client.mjs';
import { openEntityPool, fighters, classPrototype } from '../src/state/entities.mjs';
import { readFighter } from '../src/state/fields.mjs';
import { readBindings } from '../src/executor/keyboard.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const [moveName, keysArg, loArg, hiArg, out] = process.argv.slice(2);
const cdp = await connect();
const pool = await openEntityPool(cdp);
const K = await readBindings(cdp, 'P4');
const slot = { D: K.defend, U: K.up, A: K.attack, J: K.jump, F: K.right, N: K.down };
const keys = keysArg.split(',').map((k) => slot[k]);
const all = (await cdp.send('Runtime.queryObjects', { prototypeObjectId: await classPrototype(cdp, 'LWAh') })).result.objects.objectId;

const place = (gap) => cdp.send('Runtime.callFunctionOn', { objectId: all, returnByValue: true, arguments: [{ value: gap }],
  functionDeclaration: `function (gap) {
    const fs = [...this].filter((o) => o.e0 && o.e0.type === 0 && !(o.x === 0 && o.z === 0) && o.qe > 0);
    const me = fs.find((o) => o.bo), foe = fs.find((o) => !o.bo); if (!me || !foe) return 'missing';
    const z = 380, x0 = 600;
    foe.os = foe.x = x0; foe.ns = foe.z = z; foe.As = 1; foe.qe = 500; foe.$e = 500; foe.Ts = 0; foe.waiting = 0; foe.Cs = foe.Xs = foe.vs = 0;
    me.os = me.x = x0 - gap; me.ns = me.z = z; me.As = 0; me.je = 500; me.qe = 500; me.$e = 500; me.Ts = 0; me.waiting = 0; me.Cs = me.Xs = me.vs = 0;
    const lock = (o, k, v, until) => {
      const d = Object.getOwnPropertyDescriptor(o, k);
      let own = d && 'value' in d ? d.value : o[k];
      Object.defineProperty(o, k, { configurable: true, enumerable: true,
        get: () => (until() ? v : own), set: (n) => { own = n; } });
    };
    const fresh = () => foe.qe >= 500;
    globalThis.__pinUntil = Date.now() + 4000;
    const live = () => Date.now() < globalThis.__pinUntil;
    for (const [k, v] of [['os', x0], ['x', x0], ['ns', z], ['z', z], ['Ts', 0], ['waiting', 0], ['As', 1], ['Cs', 0], ['Xs', 0], ['vs', 0]])
      lock(foe, k, v, () => live() && fresh());
    for (const k of ['ns', 'z']) lock(me, k, z, live);
    return 'ok'; }` });
const unpin = () => cdp.send('Runtime.callFunctionOn', { objectId: all, functionDeclaration: 'function () { globalThis.__pinUntil = 0; }' });
const read = async () => fighters(await pool.read()).map(readFighter);
const tap = async (c) => { await cdp.keyEvent('keyDown', c); await sleep(40); await cdp.keyEvent('keyUp', c); await sleep(25); };

const presses = keysArg === 'A' ? 2 : 1;
const pressGaps = [];
async function hitsAt(gap) {
  for (let n = 0; n < presses; n++) if (!(await hitOnce(gap))) return false;
  return true;
}
async function hitOnce(gap) {
  for (let i = 0; i < 80; i++) { const me = (await read()).find((f) => f.human); if (me && me.frame < 20) break; await sleep(100); }
  const r = await place(gap);
  if (r.result?.result?.value !== 'ok') throw new Error(`place: ${JSON.stringify(r.result)}`);
  await sleep(200);
  const before = await read();
  const meX = before.find((f) => f.human)?.x, foeX = before.find((f) => !f.human)?.x;
  pressGaps.push({ placed: gap, at: Math.round(foeX - meX) });
  for (const k of keys) await tap(k);
  let hit = false;
  for (let i = 0; i < 70 && !hit; i++) { if ((await read()).some((f) => !f.human && f.hp < 500)) hit = true; await sleep(15); }
  await sleep(300);
  return hit;
}

let lo = Number(loArg), hi = Number(hiArg);
if (!(await hitsAt(lo))) { console.log(`${moveName}: no hit at ${lo}`); await unpin(); process.exit(1); }
if (await hitsAt(hi)) { console.log(`${moveName}: still hits at ${hi}`); await unpin(); process.exit(1); }
while (hi - lo > 1) { const mid = Math.floor((lo + hi) / 2); if (await hitsAt(mid)) lo = mid; else hi = mid; }
const me = (await read()).find((f) => f.human);
const drift = Math.max(...pressGaps.map((p) => Math.abs(p.at - p.placed)));
const row = { fighter: me?.name, move: moveName, keys: keysArg, hitGap: lo, missGap: hi, drift, vs: (await read()).find((f) => !f.human)?.name };
console.log(JSON.stringify(row));
if (out) appendFileSync(out, `${JSON.stringify(row)}\n`);
await unpin();
await cdp.close();
process.exit(0);
