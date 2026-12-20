import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { buildAsk, offer } from '../src/executor/policies.mjs';
import { idFor, profileFor } from '../src/lf2data/tables.mjs';
import { arenaForLog, createLogObservation, readArena } from '../src/state/arena.mjs';
import { installLogging, READ_LIVE } from '../src/state/entities.mjs';
import { createCastTracker, createControlLog, createReceipts } from '../src/executor/receipts.mjs';
import { enrichHitReceipts, objectMoveName } from '../src/executor/hitlog.mjs';
import { P4_KEYS } from '../src/executor/keyboard.mjs';
import { runLoop } from '../src/executor/loop.mjs';
import { openRun, runValidity } from '../src/telemetry/log.mjs';
import { loadReview, auditReview } from '../src/capture/review-audit.mjs';

const base = 'fca94384e695a44c38bf25ac5bc4cccd61e0c88e';
const runs = ['00-11-57', '00-19-16', '00-23-08', '00-28-15', '00-29-20', '00-32-14', '05-05-02', '05-09-22'];
const jsonl = (path) => readFileSync(path, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
const tmp = mkdtempSync(join(tmpdir(), 'lf2-logging-b3-'));
try {
  const archive = join(tmp, 'base.tar');
  writeFileSync(archive, execFileSync('git', ['archive', base, 'src'], { maxBuffer: 20_000_000 }));
  execFileSync('tar', ['-xf', 'base.tar'], { cwd: tmp });
  cpSync('build', join(tmp, 'build'), { recursive: true });
  const old = await import(pathToFileURL(join(tmp, 'src/executor/policies.mjs')));
  const oldTables = await import(pathToFileURL(join(tmp, 'src/lf2data/tables.mjs')));
  const oldArena = await import(pathToFileURL(join(tmp, 'src/state/arena.mjs')));
  const oldReview = await import(pathToFileURL(join(tmp, 'src/capture/review-audit.mjs')));
  let total = 0;
  const before = {}, after = {};
  for (const name of runs) {
    const dir = `runs/2026-12-20T${name}`;
    const rows = jsonl(join(dir, 'judgements.jsonl'));
    const observe = createLogObservation();
    for (const row of rows) {
      const original = structuredClone(row.arena), current = structuredClone(row.arena);
      const p0 = oldTables.profileFor(original.me.name), p1 = profileFor(current.me.name);
      const expected = JSON.stringify(old.buildAsk({ arena: original, options: old.offer(original, p0), profile: p0 }));
      const saved = JSON.stringify(current);
      const log = observe(current, [], row.tick);
      const logged = arenaForLog(current, log);
      log.finish();
      assert.equal(JSON.stringify(current), saved, `${name} tick ${row.tick}: observation mutated arena`);
      for (const arena of [current, logged]) {
        assert.equal(JSON.stringify(buildAsk({ arena, options: offer(arena, p1), profile: p1 })), expected, `${name} tick ${row.tick}: ask changed`);
      }
      total++;
    }
    console.log(`${name}: ${rows.length} byte-identical asks`);
    if (name.startsWith('00')) {
      const data = loadReview(dir), audit = auditReview(data);
      const prior = oldReview.auditReview(oldReview.loadReview(dir));
      for (const [kind, n] of Object.entries(prior.counts)) before[kind] = (before[kind] ?? 0) + n;
      for (const [kind, n] of Object.entries(audit.counts)) after[kind] = (after[kind] ?? 0) + n;
      if (name === '00-11-57') {
        assert.equal(audit.valid.valid, false);
        assert(audit.valid.reasons.includes('loop_below_25hz_over_5s'));
        assert.equal(audit.valid.hz, 9);
      }
      if (name === '00-32-14') assert.deepEqual(audit.moments.filter((m) => m.kind === 'reflex_cancel_hit').map((m) => m.lo), [930, 1109, 1174]);
      for (const m of audit.moments.filter((m) => m.kind === 'hp_loss')) {
        const damage = (r) => Math.max(0, ...(r.hits ?? []).filter((h) => h.victim === r.me?.slot && h.kind !== 'heal').map((h) => h.hp));
        assert.equal(damage(data.byTick.get(m.center)), Math.max(...data.ticks.filter((r) => r.tick >= m.lo && r.tick <= m.hi).map(damage)));
      }
      for (const m of audit.moments.filter((m) => m.kind === 'defend_release_hit')) assert(m.evidence.hits.every((h) => !h.blocked && !h.guardBroken));
      for (const m of audit.moments.filter((m) => m.kind === 'landing_dash_hit')) assert(m.hi - m.lo <= 20 && m.evidence.hits.length);
      console.log(`  audit ${JSON.stringify(prior.counts)} -> ${JSON.stringify(audit.counts)}; validity ${JSON.stringify(audit.valid)}`);
    } else {
      const ticks = jsonl(join(dir, 'ticks.jsonl')), tracker = createCastTracker();
      let observed = 0, bound = 0;
      for (const t of ticks) {
        if (!t.me) continue;
        tracker.observe(t.me, { engineTick: t.engineTick, inputTransitions: t.inputTransitions, spawns: t.spawns }, t.tick);
        for (const o of t.spawns ?? []) {
          if (o.casterSlot !== t.me.slot || o.originalOwner !== t.me.slot) continue;
          observed++;
          if (tracker.objectCast(o)?.exec != null) bound++;
        }
        if (t.dispatchedKeys?.length) tracker.input({ tick: t.tick, exec: t.exec?.id, action: t.action,
          trigger: t.dispatchedKeys.some((k) => [P4_KEYS.attack, P4_KEYS.jump].includes(k)), keys: t.dispatchedKeys }, t.engineTick);
      }
      console.log(`  ${bound}/${observed} observed original-player spawns bound to a key execution`);
      assert(observed > 0 && bound > 0);
    }
  }
  console.log(`${total} asks byte-identical against ${base.slice(0, 7)}`);
  console.log('audit totals', JSON.stringify(before), '->', JSON.stringify(after));

  const timing = (n, gap, extra = {}) => Array.from({ length: n }, (_, i) => ({ t: i * gap, ...extra }));
  assert(runValidity(timing(101, 50)).valid);
  assert(!runValidity(timing(102, 50)).valid);
  assert(runValidity(timing(200, 33, { windowFocused: false })).valid);
  assert(runValidity(timing(200, 33, { windowFocused: false })).pageUnfocused);
  assert(!runValidity(timing(10, 33, { windowHidden: true })).valid);
  assert(!runValidity(timing(10, 33, { pageWasHidden: true })).valid);
  const document = { hidden: true, hasFocus: () => false };
  const read = vm.runInNewContext(`(${READ_LIVE})`, { document });
  const view = JSON.parse(read.call([], ['id'], true)).observation;
  assert.equal(view.windowHidden, true);
  assert.equal(view.windowFocused, false);
  const listeners = {};
  const reused = vm.createContext({ document: { hidden: false, hasFocus: () => true, addEventListener: (key, fn) => { listeners[key] = fn; } },
    addEventListener: (key, fn) => { listeners[key] = fn; },
    FouV: { _: { J0: 0, Vs: 1 } }, Sh7E: { j0: 111, _hits: [] }, LWAh: class {}, VuC1: () => {},
    __lf2LoggingB2: { firstEngineTick: 110, logging: true, safe: (fn) => fn() } });
  vm.runInContext("IgUc = (game, slot) => Sh7E._hits.push({ hitter: slot, victim: 0, blocked: true })", reused);
  assert(vm.runInContext(`(${installLogging.toString()})()`, reused));
  const wrapped = reused.IgUc;
  assert(vm.runInContext(`(${installLogging.toString()})()`, reused));
  assert.equal(reused.IgUc, wrapped);
  reused.IgUc({ Je: [{ e0: { id: idFor('Louis'), type: 0 }, Ts: 212, h3: 0 }, { V3: [0], M3: 1 }] }, 1);
  assert.equal(reused.Sh7E._hits[0].victimBefore.frame, 212);
  reused.document.hidden = true;
  listeners.visibilitychange();
  reused.document.hidden = false;
  listeners.blur();
  const reopened = JSON.parse(vm.runInContext(`(${READ_LIVE})`, reused).call([], ['id'])).observation;
  assert.equal(reopened.windowHidden, false);
  assert.equal(reopened.pageWasHidden, true);
  assert.equal(reopened.pageWasUnfocused, true);
  const log = openRun({ dir: tmp, id: 'validity' });
  timing(102, 50, { windowHidden: false, windowFocused: true }).forEach((r, i) => log.tick({ ...r, tick: i + 1 }));
  const manifest = await log.close();
  assert.equal(manifest.valid.valid, false);
  assert.equal(jsonl(join(log.dir, 'ticks.jsonl')).at(-1).loopHz, 20);

  const fighter = (name, frame = 0) => ({ slot: 0, name, id: idFor(name), frame });
  const cast = (name, action, entry, exec, tick) => {
    const tracker = createCastTracker();
    tracker.input({ action, exec, tick: tick - 1, trigger: true }, tick + 999);
    tracker.observe(fighter(name, entry), { engineTick: tick + 1000,
      inputTransitions: [{ slot: 0, id: idFor(name), to: entry, tick: tick + 999 }] }, tick);
    return tracker;
  };
  const spawn = (name, casterFrame, id, objectId, slot = 54, extra = {}) => ({
    objectId, generationId: objectId, slot, id, frame: 0, originalOwner: 0, casterSlot: 0, casterId: idFor(name),
    casterFrame, originObserved: true, ...extra,
  });
  const dennis = cast('Dennis', 'special_energy_ball', 235, 18, 194);
  dennis.input({ action: 'special_whirlwind_kick', exec: 19, tick: 199, trigger: true }, 1199);
  dennis.observe(fighter('Dennis', 238), { engineTick: 1199 }, 199);
  const ball = spawn('Dennis', 239, 205, 1, 54, { spawnTick: 1201 });
  dennis.observe(fighter('Dennis', 239), { engineTick: 1201, spawns: [ball] }, 201);
  assert.deepEqual(dennis.objectCast(ball), { exec: 18, tick: 194 });
  const enemy = spawn('Firen', 238, 210, 2, 54, { originalOwner: 11, casterSlot: 11, spawnTick: 1202 });
  dennis.observe(fighter('Dennis', 240), { engineTick: 1202, spawns: [enemy] }, 202);
  assert.equal(dennis.objectCast(enemy), null);
  const hit = (o) => enrichHitReceipts([{ tick: 1202, victim: 11, hitter: o.slot, id: o.id, frame: 0, owner: 0, hp: 30, objectTelemetry: o }], { castTracker: dennis, arena: { me: fighter('Dennis') } })[0];
  assert.equal(hit(ball).cast, 18);
  assert.equal(hit(enemy).cast, undefined);
  const receipt = createReceipts().step({ action: 'wait', by: 'idle', attributedObjects: [{ slot: 54, spawnExecution: 18 }] });
  assert.equal(receipt.owners[54], 18);

  const woody = cast('Woody', 'special_energy_ball', 235, 8, 190);
  const one = spawn('Woody', 240, 206, 10, 50, { spawnTick: 1200 });
  const two = spawn('Woody', 244, 206, 11, 51, { spawnTick: 1207 });
  woody.observe(fighter('Woody', 240), { engineTick: 1200, spawns: [one] }, 200);
  woody.input({ action: 'defend', exec: 9, tick: 202 }, 1202);
  woody.observe(fighter('Woody', 244), { engineTick: 1207, spawns: [two] }, 207);
  assert.equal(woody.objectCast(one).exec, 8);
  assert.equal(woody.objectCast(two).exec, 8);
  const clone = { ...two, objectId: 12, casterSlot: 55 };
  woody.observe(fighter('Woody', 244), { engineTick: 1208, spawns: [clone] }, 208);
  assert.equal(woody.objectCast(clone), null);

  const firen = cast('Firen', 'special_fire_run', 255, 126, 920);
  const fire = spawn('Firen', 257, 211, 20, 65, { spawnTick: 1925 });
  firen.observe(fighter('Firen', 257), { engineTick: 1925, spawns: [fire] }, 925);
  const flame = { ...fire, objectId: 21, generationId: 21, slot: 69, frame: 52, parentObjectId: 20, spawnTick: 2029 };
  firen.observe(fighter('Firen', 0), { engineTick: 2029, spawns: [flame] }, 1029);
  assert.deepEqual(firen.objectCast(flame), { exec: 126, tick: 920 });
  const deep = cast('Deep', 'special_leap_attack', 266, 38, 279);
  deep.observe(fighter('Deep', 268), { engineTick: 1281 }, 281);
  deep.input({ action: 'run_attack', exec: 39, tick: 284 }, 1284);
  deep.observe(fighter('Deep', 271), { engineTick: 1287 }, 287);
  assert.deepEqual(deep.hitCast({ hitter: 0, id: idFor('Deep'), frame: 271, tick: 1287 }, fighter('Deep')), { exec: 38, tick: 279 });
  console.log('cast examples', JSON.stringify({ dennis: hit(ball), woodySecondBall: woody.objectCast(two), flame: firen.objectCast(flame), deep: deep.hitCast({ hitter: 0, id: idFor('Deep'), frame: 271, tick: 1287 }, fighter('Deep')) }));

  const rawFighter = (slot, name, extra = {}) => ({ slot, id: idFor(name), name, type: 0, x: 100 + slot * 200, y: 0, z: 300,
    Ts: 0, waiting: 0, qe: 500, $e: 500, Ke: 500, je: 500, As: slot, group: slot + 10, bo: slot === 0, ls: slot, h3: 0, _h: -1, ...extra });
  const rawObject = (slot, id, name, frame, extra = {}) => ({ slot, id, name, type: 3, x: 150, y: -20, z: 300, Ts: frame, qe: 500, group: 11, ls: 1, ...extra });
  const live = [rawFighter(0, 'Henry'), rawFighter(1, 'John'),
    rawObject(52, 200, 'john_ball', 60, { qe: 0 }),
    rawObject(53, 999, 'broken_weapon', 150, { type: 5, y: 0 }),
    rawObject(54, 200, 'john_ball', 60)];
  const arena = readArena(live, { name: 'Henry' });
  assert.equal(JSON.stringify(arena), JSON.stringify(oldArena.readArena(live, { name: 'Henry' })));
  const observation = createLogObservation()(arena, live, 1);
  const logged = arenaForLog(arena, observation, live);
  assert.equal(observation.energy.find((o) => o.slot === 52).alive, false);
  assert.equal(logged.energy.find((o) => o.slot === 52).alive, false);
  assert.equal(logged.energy.find((o) => o.slot === 54).logName, 'force_field');
  assert.equal(observation.items.find((o) => o.slot === 53).name, 'broken_weapon');
  assert.equal(arena.items.some((o) => o.slot === 53), false);
  assert.equal(objectMoveName({ id: 204, frame: 20, casterId: idFor('Woody'), casterFrame: 253 }), 'tiger_dash');
  assert.equal(objectMoveName({ id: 204, frame: 0, casterId: idFor('Woody') }), 'tiger_dash');
  assert.equal(objectMoveName({ id: 200, frame: 0, casterId: idFor('John'), casterFrame: 278 }), 'force_field');
  assert.equal(objectMoveName({ id: 100, frame: 40 }), 'stick');
  const armorHit = enrichHitReceipts([{ tick: 1, victim: 0, hitter: 1, id: 204, frame: 0, hp: 5, blocked: true,
    victimBefore: { id: idFor('Louis'), frame: 212, guard: 0 } }], { arena: { me: fighter('Louis') }, previousKeys: ['Space'], defendKey: P4_KEYS.defend })[0];
  assert.equal(armorHit.blockedBy, 'armor');
  console.log('object examples', JSON.stringify({ dead: observation.energy.find((o) => o.slot === 52), shard: observation.items.find((o) => o.slot === 53), armorHit }));

  const reflex = { kind: 'block_thrown', action: 'defend' };
  const testEnd = (held, next, expected, cross = null) => {
    const control = createControlLog(P4_KEYS, 'student');
    const me = { slot: 0, doing: 'blocking' };
    control.observe({ tick: 1, held, reflex, me });
    if (cross) control.observe({ tick: 2, held: cross, reflex, me });
    const row = control.observe({ tick: cross ? 3 : 2, held: [], reflex: null, me, ...next });
    assert.equal(row.reflexEndReason, expected);
    return row;
  };
  assert.deepEqual(testEnd(['Period'], {}, 'expired').released, ['Period']);
  testEnd(['Period'], { source: 'student' }, 'answerArrived');
  testEnd(['Period'], { me: { slot: 0, doing: 'broken_guard' } }, 'guardBroken');
  testEnd(['Period'], { hits: [{ victim: 0, hp: 30, blocked: false }] }, 'hitOutOfBlock');
  testEnd(['KeyL'], {}, 'turnOnlyNoBlock');
  testEnd(['Period', 'KeyL'], {}, 'crossUpTurn', ['Period', 'KeyJ']);
  const overlap = createControlLog(P4_KEYS, 'student').observe({ tick: 1, held: ['KeyL', 'KeyJ', 'KeyI', 'Comma'], me: {}, dispatched: ['KeyK'] });
  assert(overlap.opposingKeys);
  assert.deepEqual(overlap.released, ['KeyK']);
  console.log('control examples', JSON.stringify({ overlap, crossUp: testEnd(['Period', 'KeyL'], {}, 'crossUpTurn', ['Period', 'KeyJ']) }));

  let tick = 0;
  const realNow = Date.now, start = realNow();
  const rows = [];
  const kb = { stats: { down: [] }, unseen: [], input: {}, holdsDirection: () => true,
    hold: async (keys) => { kb.stats.down = [...keys]; }, tap: async () => true,
    quickDouble: async () => {}, releaseAll: async () => { kb.stats.down = []; } };
  Date.now = () => start + tick * 33;
  try {
    await runLoop({ name: 'Louis', cdp: { scopeVars: async () => { throw Error('offline'); } }, kb,
      policy: { name: 'offline', questions: () => ({}), decide: async () => ({ action: 'wait' }) },
      run: { tick: (row) => rows.push(row) }, seconds: 0.2, verifyInput: false,
      pool: { next: async () => {
        tick++;
        const arr = [rawFighter(0, 'Louis', { Ts: 212 }), rawFighter(1, 'Henry'), rawObject(52, 200, 'john_ball', 60, { qe: 0 })];
        Object.defineProperty(arr, 'observation', { value: { engineTick: tick + 10, roundTick: tick, windowHidden: false, windowFocused: true } });
        Object.defineProperty(arr, 'hits', { value: tick === 2 ? [{ tick: 12, victim: 0, kind: 'heal', hp: 8, src: 'john' }, { tick: 12, victim: 0, hitter: 1, id: 204, frame: 0, hp: 5, blocked: true, victimBefore: { id: idFor('Louis'), frame: 212, guard: 0 } }] : [] });
        return arr;
      } } });
  } finally { Date.now = realNow; }
  const healing = rows.find((r) => r.tick === 2);
  assert.equal(healing.selfEffects[0].hp, 8);
  assert(!healing.energy.some((o) => o.slot === 52));
  assert.equal(healing.hits.length, 1);
  assert.equal(healing.hits[0].blockedBy, 'armor');
  assert(rows.every((r) => Array.isArray(r.released) && typeof r.opposingKeys === 'boolean' && r.windowFocused === true));
  console.log('heal/armor tick', JSON.stringify({ tick: healing.tick, selfEffects: healing.selfEffects, hits: healing.hits }));
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
