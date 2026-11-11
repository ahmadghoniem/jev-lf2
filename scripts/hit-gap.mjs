/**
 * The farthest x gap at which a melee move hits, measured in the game: our
 * fighter faces a computer enemy held standing on its spot (every animation
 * frame, until it is hit), on the same z, at a set gap, and presses the move.
 * A binary search on the gap; each gap is one press. With the enemy's fields
 * locked (below) Woody's super punch read 75 in 4 runs of 4 and his cleg 214
 * in 3 of 3; the plain punch (two alternating swings, and a miss when the
 * bodies overlap at 20-30) and Davis's many punch (50, 150 and 175 from
 * different starting bounds) are not repeatable yet and stay off the table
 * (2026-11-11).
 *
 *   node scripts/menu.mjs --setup --fighter Woody --vs Henry --difficulty easy
 *   node scripts/hit-gap.mjs <move name> <keys, e.g. D,U,A> <lo> <hi> [out.jsonl]
 *
 * Keys: D defend, U up, N down, F forward (right), A attack, J jump. The enemy
 * faces us. Written 2026-11-11 for the "already inside its reach" check (the
 * user: "this needs fixing and a deterministic check").
 */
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
    // Speeds too (Cs x, Xs y, vs z): the super punch ends at dvx -5, and a
    // fighter placed with it kept sliding, so one gap gave 76 and later 67.
    foe.os = foe.x = x0; foe.ns = foe.z = z; foe.As = 1; foe.qe = 500; foe.$e = 500; foe.Ts = 0; foe.waiting = 0; foe.Cs = foe.Xs = foe.vs = 0;
    me.os = me.x = x0 - gap; me.ns = me.z = z; me.As = 0; me.je = 500; me.qe = 500; me.$e = 500; me.Ts = 0; me.waiting = 0; me.Cs = me.Xs = me.vs = 0;
    // Locked, not reset each animation frame: reset per frame, the computer's
    // own steps and turns between resets made one gap hit in one run and miss
    // in the next (the super punch read 60, 67 and 77). Each field reads its
    // pinned value until the enemy is hit (its HP below 500); our z is held
    // too, so the Up of D U A cannot step us off its line.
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

// The plain Attack alternates between two punches: each gap is pressed twice
// and counts as a hit only if both land, so the gap is the shorter punch's.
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
  // The gap as the keys go in, which is what the option text compares.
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
// Placed and pressed gaps differ when either fighter moved in the 200 ms between.
const drift = Math.max(...pressGaps.map((p) => Math.abs(p.at - p.placed)));
const row = { fighter: me?.name, move: moveName, keys: keysArg, hitGap: lo, missGap: hi, drift, vs: (await read()).find((f) => !f.human)?.name };
console.log(JSON.stringify(row));
if (out) appendFileSync(out, `${JSON.stringify(row)}\n`);
await unpin();
await cdp.close();
process.exit(0);
