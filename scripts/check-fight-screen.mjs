// Offline check for L27 (false/phantom win): READ_LIVE / READ_NEXT / readArena must stop reading
// fighters once the game has left the active fight screen (px.js Sh7E.J0 !== 0).
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { pathToFileURL } from 'node:url';

const entitiesMod = await import(process.env.CHECK_ENTITIES_PATH ? pathToFileURL(process.env.CHECK_ENTITIES_PATH).href : '../src/state/entities.mjs');
const arenaMod = await import(process.env.CHECK_ARENA_PATH ? pathToFileURL(process.env.CHECK_ARENA_PATH).href : '../src/state/arena.mjs');

const { READ_LIVE, READ_NEXT } = entitiesMod;
const { readArena } = arenaMod;

const IDENTITY = ['name', 'filename', 'id', 'type'];

function makePool(groups = [10, 11]) {
  return [
    { index: 10, x: 2400, y: 0, z: 393, Ts: 227, waiting: 0, qe: 288, $e: 500, Ke: 500, ts: 89, As: 0, group: groups[0], nh: 1, e0: { name: 'John', filename: 'john.dat', id: 5, type: 0 } },
    { index: 11, x: 2350, y: 0, z: 393, Ts: 70, waiting: 0, qe: 338, $e: 500, Ke: 500, ts: 100, As: 1, group: groups[1], nh: 0, e0: { name: 'Davis', filename: 'davis.dat', id: 4, type: 0 } },
  ];
}

function runReadLive(pool, gameState, hits = []) {
  const ctx = {
    Sh7E: { _hits: hits.slice() },
    ...(gameState !== undefined ? { FouV: gameState } : {}),
  };
  const fn = vm.runInNewContext(`(${READ_LIVE})`, ctx);
  return JSON.parse(fn.call(pool, IDENTITY));
}

async function runReadNext(pool, gameState, lastSig = 0) {
  const ctx = {
    Sh7E: { _hits: [] },
    performance: { now: () => 0 },
    requestAnimationFrame: (cb) => setTimeout(cb, 0),
    ...(gameState !== undefined ? { FouV: gameState } : {}),
  };
  const fn = vm.runInNewContext(`(${READ_NEXT})`, ctx);
  return JSON.parse(await fn.call(pool, IDENTITY, lastSig, 50));
}

// 1. Active fight (J0 === 0): both fighters are read.
const fightRes = runReadLive(makePool([10, 11]), { _: { J0: 0 } });
assert.equal(fightRes.screen, 0, 'READ_LIVE should report screen: 0 during a fight');
assert.equal(fightRes.entities.length, 2, 'READ_LIVE should read both fighters during a fight');

// 2. Left fight (J0 = 1, 2, 10, 28): groups clamped to 0 as in ChAz (px.js @744936), must return no entities.
for (const screen of [1, 2, 10, 28]) {
  const menuRes = runReadLive(makePool([0, 0]), { _: { J0: screen } });
  assert.equal(menuRes.screen, screen, `READ_LIVE should report screen: ${screen}`);
  assert.deepEqual(menuRes.entities, [], `READ_LIVE must return no entities when J0 === ${screen}`);
}

// 3. No FouV global (isolated mock): still reads entities.
const noGlobal = runReadLive(makePool([10, 11]), undefined);
assert.equal(noGlobal.entities.length, 2, 'READ_LIVE should still read entities when FouV is absent');

// 4. READ_NEXT returns immediately with empty entities when J0 !== 0 even if sig matches lastSig.
const initNext = await runReadNext(makePool([10, 11]), { _: { J0: 0 } }, 0);
const exitNext = await runReadNext(makePool([0, 0]), { _: { J0: 2 } }, initNext.sig);
assert.equal(exitNext.live.screen, 2, 'READ_NEXT should report screen: 2 after leaving fight');
assert.deepEqual(exitNext.live.entities, [], 'READ_NEXT must return empty entities when J0 === 2');

// 5. readArena returns null whenever entities.screen is set and !== 0 (defense against stale tagged reads).
const rawFight = runReadLive(makePool([10, 11]), { _: { J0: 0 } }).entities;
Object.defineProperty(rawFight, 'screen', { value: 0, enumerable: false });
const arenaFight = readArena(rawFight, { name: 'John' });
assert.ok(arenaFight, 'readArena should return an arena when screen === 0');
assert.equal(arenaFight.threats.length, 1, 'readArena should see Davis as a threat when screen === 0');

const rawClamped = runReadLive(makePool([0, 0]), undefined).entities;
for (const screen of [1, 2, 10]) {
  const tagged = rawClamped.slice();
  Object.defineProperty(tagged, 'screen', { value: screen, enumerable: false });
  assert.equal(readArena(tagged, { name: 'John' }), null, `readArena must return null when screen === ${screen}`);
}

// 6. A ball the game has finished (exists flag off) is not told to the model, ours (F32) or the enemy's; a live one is.
const ball = (logActive, group) => ({ slot: 60, id: 200, type: 3, name: 'john_ball', group, x: 500, y: -40, z: 300, frame: 0, hp: 500, logActive });
for (const [active, listed] of [[true, 1], [false, 0]]) {
  assert.equal(readArena([...rawFight, ball(active, arenaFight.me.team)], { name: 'John' }).ownEnergy.length, listed, `own ball with exists flag ${active}`);
  assert.equal(readArena([...rawFight, ball(active, arenaFight.me.team + 1)], { name: 'John' }).energy.length, listed, `enemy ball with exists flag ${active}`);
}

// 7. startMatch: a full-HP round is taken as it is, but a recorded game (`force`) restarts it exactly once first.
{
  const { startMatch } = await import('../src/executor/match.mjs');
  const { F } = await import('../src/state/fields.mjs');
  const play = async (opts, hp = 500) => {
    const keys = [];
    let round = 1, inFight = true;
    const cdp = { key: async (k) => {
      keys.push(k);
      if (k === 'KeyQ') inFight = false;
      if (k === 'Enter') { inFight = true; round++; hp = 500; }
    } };
    const pool = { read: async () => (inFight ? runReadLive(makePool([10, 11]), { _: { J0: 0 } }).entities.map((e) => ({ ...e, [F.hp]: hp, [F.human]: e.index === 10 })) : []) };
    const alive = await startMatch(cdp, pool, { gapMs: 100, tries: 3, ...opts });
    return { keys: keys.join(' '), round, n: alive?.length };
  };
  assert.deepEqual(await play({}), { keys: '', round: 1, n: 2 });
  assert.deepEqual(await play({ force: true }), { keys: 'Escape KeyQ Enter', round: 2, n: 2 });
  assert.deepEqual(await play({}, 300), { keys: 'Escape KeyQ Enter', round: 2, n: 2 });
}

console.log('check-fight-screen: ok (8 assertions passed; recorded games restart the round)');
