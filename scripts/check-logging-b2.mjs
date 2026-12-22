import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { buildAsk, offer } from '../src/executor/policies.mjs';
import { profileFor } from '../src/lf2data/tables.mjs';
import { createLogObservation, readArena } from '../src/state/arena.mjs';
import { installLogging, READ_LIVE } from '../src/state/entities.mjs';
import { runLoop } from '../src/executor/loop.mjs';
import { openRun } from '../src/telemetry/log.mjs';
import { loadReview, auditReview } from '../src/capture/review-audit.mjs';

const base = 'b76b55943fcd99158a85390f47896592a5f1fd52';
const runs = ['2026-12-19T23-31-30', '2026-12-19T23-33-14', '2026-12-19T23-34-23', '2026-12-19T23-41-58', '2026-12-19T23-44-25'];
const jsonl = (path) => readFileSync(path, 'utf8').trim().split('\n').map(JSON.parse);
const tmp = mkdtempSync(join(tmpdir(), 'lf2-logging-b2-'));
try {
  const archive = join(tmp, 'base.tar');
  writeFileSync(archive, execFileSync('git', ['archive', base, 'src'], { maxBuffer: 20_000_000 }));
  execFileSync('tar', ['-xf', 'base.tar'], { cwd: tmp });
  cpSync('build', join(tmp, 'build'), { recursive: true });
  const old = await import(pathToFileURL(join(tmp, 'src/executor/policies.mjs')));
  const oldTables = await import(pathToFileURL(join(tmp, 'src/lf2data/tables.mjs')));
  const oldArena = await import(pathToFileURL(join(tmp, 'src/state/arena.mjs')));
  let total = 0;
  for (const name of runs) {
    const rows = jsonl(`runs/${name}/judgements.jsonl`);
    const observe = createLogObservation();
    let example;
    for (const row of rows) {
      assert(row.arena, `${name} tick ${row.tick} must have arena`);
      const original = structuredClone(row.arena), current = structuredClone(row.arena);
      const p0 = oldTables.profileFor(original.me.name), p1 = profileFor(current.me.name);
      const options = old.offer(original, p0);
      const expected = JSON.stringify(old.buildAsk({ arena: original, options, profile: p0 }));
      const before = JSON.stringify(current);
      const log = observe(current, [], row.tick);
      log.finish();
      assert.equal(JSON.stringify(current), before, `${name} tick ${row.tick} observation mutated arena`);
      const actual = JSON.stringify(buildAsk({ arena: current, options: offer(current, p1), profile: p1 }));
      assert.equal(actual, expected, `${name} tick ${row.tick}: ask changed`);
      if (!example && log.energy.length) {
        const e = log.energy[0];
        example = { tick: row.tick, activeMove: log.me.activeMove, camera: log.camera, object: { slot: e.slot, id: e.id, frame: e.frame, name: e.name, x: e.x, y: e.y, z: e.z, owner: e.owner } };
      }
      total++;
    }
    console.log(`${name}: ${rows.length} byte-identical asks; sample ${JSON.stringify(example)}`);
  }
  console.log(`${total} asks byte-identical against ${base.slice(0, 7)}`);

  const fighter = (slot, id, name, extra = {}) => ({ slot, id, name, type: 0, x: slot === 0 ? 100 : 110, y: 0, z: 300,
    Ts: 0, waiting: 0, qe: 500, $e: 500, Ke: 500, je: 500, As: slot, group: slot + 10, bo: slot === 0,
    ls: slot, i3: 300, qu: -1, t3: -1, _h: -1, ...extra });
  const projectile = (slot, id, name, extra = {}) => ({ slot, id, name, type: 3, x: 120, y: -20, z: 300, Ts: 0, waiting: 0,
    qe: 100, group: 11, ls: 1, Cs: 0, Xs: 0, ...extra });
  const raw = [fighter(0, 9, 'Dennis', { Ts: 121, qu: 1 }), fighter(1, 6, 'Louis', { Ts: 130, t3: 0, x: 950 }),
    projectile(55, 204, 'henry_wind', { Ts: 53, Cs: 55, objectTelemetry: { objectId: 1, generationId: 1, owner: 1, originalOwner: 1, casterId: 6, casterFrame: 238, originObserved: true } }),
    projectile(56, 200, 'john_ball', { Ts: 61, qe: 300, objectTelemetry: { objectId: 2, generationId: 2, owner: 1, originalOwner: 1, casterId: 5, originObserved: true } }),
    { ...projectile(57, 123, 'weapon8', { type: 6, y: -500, Xs: 2, v3: 20, ls: 99 }) }];
  Object.defineProperty(raw, 'observation', { value: { camera: { left: 0, right: 794 }, engineTick: 100, roundTick: 20 } });
  const observe = createLogObservation();
  const fixtureOptions = { name: 'Dennis', stageWidth: 1000 };
  const arena = readArena(raw, fixtureOptions);
  assert.equal(JSON.stringify(arena), JSON.stringify(oldArena.readArena(raw, fixtureOptions)), 'live read keeps the gameplay arena byte-identical');
  const snapshot = observe(arena, raw, 1);
  assert.equal(snapshot.me.caughtSlot, 1);
  assert.equal(snapshot.me.gripTimer, 300);
  assert.equal(snapshot.threats[0].caughtBy, 0);
  assert.equal(snapshot.threats[0].onScreen, false);
  assert.equal(snapshot.energy.find((o) => o.slot === 55).move, 'phoenix_palm');
  assert.equal(snapshot.energy.find((o) => o.slot === 56).move, 'force_field');
  assert.equal(snapshot.energy.find((o) => o.slot === 56).activeTicks, 100);
  assert.equal(snapshot.items[0].state, 'falling');
  assert.equal(snapshot.items[0].weaponHp, 20);
  assert.equal(snapshot.items[0].kind, 'beer');
  snapshot.finish();
  raw[0].qu = -1;
  raw[1].t3 = -1;
  raw[2].objectTelemetry = { ...raw[2].objectTelemetry, objectId: 3, generationId: 3, casterId: 50, casterFrame: 260 };
  raw[2].Ts = 0;
  const after = observe(readArena(raw, { name: 'Dennis', stageWidth: 1000 }), raw, 2);
  assert.equal(after.me.caughtSlot, null);
  assert.equal(after.me.holding, null);
  assert.equal(after.energy.find((o) => o.slot === 55).move, 'air_push');
  assert.notEqual(after.energy.find((o) => o.slot === 55).objectId, snapshot.energy.find((o) => o.slot === 55).objectId);
  after.finish();

  const pxPath = new URL('../../LF2-Remastered(The Game)/resources/app/px.js', import.meta.url);
  let px = readFileSync(pxPath, 'utf8');
  for (const hunk of JSON.parse(readFileSync(new URL('../training/game-patch/px-patches.json', import.meta.url), 'utf8'))) {
    if (px.includes(hunk.find)) px = px.replace(hunk.find, () => hunk.replace);
    else assert(px.includes(hunk.replace));
  }
  function source(name) {
    const start = px.indexOf(`function ${name}(`);
    assert(start > 0);
    let depth = 0;
    for (let n = px.indexOf('{', start); n < px.length; n++) {
      if (px[n] === '{') depth++;
      if (px[n] === '}' && --depth === 0) return px.slice(start, n + 1);
    }
    throw Error(`No end for ${name}`);
  }
  const itr = { kind: 0, x: 0, y: 0, w: 50, t1: 50, To: 5, Co: 0, Xo: 20, vo: 3, Ao: 10, xo: 0, Uo: 10, Yo: 25, No: 0, effect: 0, Ro: 0, zo: 0, Go: 0, Zo: 0, Po: 0, Wo: 0 };
  const f = (state) => ({ state, Tn: 1, In: [itr], Ln: null, kn: null });
  const make = (index, id, type, frame, group, owner) => ({ index, e0: { id, type, ur: -1, cr: -1, f: { [frame]: f(type === 3 ? 3000 : 3), 20: f(3002), 30: f(3003), 31: f(3003), 10: { ...f(3000), Co: 0 } } },
    Ts: frame, $u: frame, ku: frame, Lu: frame, qe: 100, $e: 100, fa: 0, h3: 0, Xo: 0, A3: 0,
    x: 100, y: 0, z: 300, Cs: 0, Xs: 0, vs: 0, Qu: 0, ju: 0, Ku: 0,
    As: 0, group, ls: owner, ga: 0, Hu: 0, U3: 0, dh: 0, _h: -1, e3: -1, t3: -1, qu: -1, w3: 0, s3: 0, v3: 100,
    D3: new Array(400).fill(0), M3: 0, V3: [], B3: [] });
  const sandbox = vm.createContext({ Sh7E: { j0: 100, _hits: [] }, T7ES: { de: 0, e0: [] }, PCo6() {}, T0tL() {},
    LWAh: class { Qe(data) { this.e0 = data; } }, GLOBAL_ZOOM_WIDTH: 794 });
  vm.runInContext(`${source('IgUc')}\n${source('VuC1')}`, sandbox);
  assert.equal(vm.runInContext(`(${installLogging.toString()})()`, sandbox), true, 'real engine anchors install');
  const engine = sandbox.__lf2LoggingB2;
  const makeCollision = () => {
    const a = make(50, 207, 3, 0, 10, 0), b = make(55, 200, 3, 0, 11, 1);
    Object.assign(a, { M3: 1, V3: [55], B3: [0] });
    const game = { Je: new Array(400).fill(null), We: new Array(400).fill(false), Vc: { ...itr }, Fl: 0, we: () => 0 };
    game.Je[50] = a; game.Je[55] = b; game.We[50] = game.We[55] = true;
    return game;
  };
  const plain = vm.createContext({ Sh7E: { j0: 100, _hits: [] }, T7ES: sandbox.T7ES, PCo6() {}, T0tL() {} });
  vm.runInContext(source('IgUc'), plain);
  const beforeHit = makeCollision(), afterHit = makeCollision();
  plain.IgUc(beforeHit, 50);
  sandbox.IgUc(afterHit, 50);
  assert.deepEqual(afterHit.Je, beforeHit.Je, 'collision telemetry preserves engine state');
  assert.equal(engine.impacts.length, 1);
  assert.equal(engine.impacts[0].victim, 55);
  assert.equal(engine.impacts[0].hitter, 50);
  const stoneBefore = makeCollision(), stoneAfter = makeCollision();
  for (const game of [stoneBefore, stoneAfter]) {
    game.Je[55].e0.id = 150;
    game.Je[55].e0.type = 2;
    game.Je[55].e0.f[0].state = 2004;
  }
  plain.IgUc(stoneBefore, 50);
  sandbox.IgUc(stoneAfter, 50);
  assert.deepEqual(stoneAfter.Je, stoneBefore.Je, 'ball on stone engine state unchanged');
  assert.equal(engine.impacts.at(-1).victimId, 150);
  assert.equal(engine.impacts.at(-1).victimAfter.weaponHp, 75);

  const reflected = makeCollision();
  reflected.Je[50] = make(50, 11, 0, 61, 10, 0);
  Object.assign(reflected.Je[50], { M3: 1, V3: [55], B3: [0] });
  const parent = reflected.Je[55];
  sandbox.LWAh.prototype.Qe.call(parent, parent.e0);
  const origin = engine.snapshot(parent);
  assert.equal(origin.originalOwner, 1);
  sandbox.IgUc(reflected, 50);
  assert.equal(engine.snapshot(parent).currentOwner, 0);
  assert.equal(engine.snapshot(parent).originalOwner, 1);
  assert.equal(engine.snapshot(parent).objectId, origin.objectId);
  parent.Ts = 31;
  const lineage = engine.snapshot(parent).objectId;
  const child = Object.assign(new sandbox.LWAh(), { index: 56, Ts: 0, ls: 0 });
  child.Qe(parent.e0);
  reflected.Je[56] = child;
  engine.spawn(reflected, 56, 55, 0);
  assert.equal(engine.snapshot(child).objectId, lineage, 'reflected copy keeps lineage');
  const generation = engine.snapshot(child).generationId;
  child.Qe(parent.e0);
  assert.notEqual(engine.snapshot(child).generationId, generation, 'slot reuse starts new generation');
  assert.notEqual(engine.snapshot(child).objectId, lineage);

  engine.firstRoundTick = 0;
  engine.roundStartMs = 123;
  engine.firstEngineTick = 100;
  const readingPool = afterHit.Je.filter(Boolean);
  sandbox.FouV = { _: { J0: 0, Vs: 2, _a: 0, eo: [0], We: afterHit.We } };
  sandbox.Sh7E.j0 = 102;
  sandbox.Sh7E._hits.push({ tick: 101, victim: 0, hitter: 1, hp: 20 });
  engine.spawned(parent);
  const read = vm.runInContext(`(${READ_LIVE})`, sandbox);
  read.call(readingPool, ['id', 'type'], false);
  const expectedImpacts = engine.impacts.length;
  const opening = JSON.parse(read.call(readingPool, ['id', 'type'], true)).observation;
  assert(opening.preStart.complete);
  assert.equal(opening.preStart.hits.length, 1, 'menu pool reads preserve opening hits');
  assert.equal(opening.preStart.objects.length, 1);
  assert.equal(opening.preStart.objectHits.length, expectedImpacts);
  assert.equal(opening.camera.right, 794);
  assert.equal(JSON.parse(read.call(readingPool, ['id', 'type'], true)).observation.preStart, undefined);

  const deferredLog = openRun({ dir: tmp, id: 'dispositions' });
  deferredLog.judgement({ tick: 1, action: 'defend', arrivalTick: 2 });
  deferredLog.disposition({ askedAt: 1, tick: 3, status: 'deferred', why: 'committed_move' });
  deferredLog.disposition({ askedAt: 1, tick: 4, status: 'applied' });
  deferredLog.judgement({ tick: 5, action: 'wait', arrivalTick: 6 });
  deferredLog.disposition({ askedAt: 5, tick: 7, status: 'dropped', why: 'too_old' });
  await deferredLog.close();
  const dispositions = jsonl(join(deferredLog.dir, 'judgements.jsonl'));
  assert.deepEqual(dispositions[0].dispositions.map((d) => d.status), ['deferred', 'applied']);
  assert.equal(dispositions[0].dispositionTick, 4);
  assert.equal(dispositions[1].disposition, 'dropped');
  assert.equal(dispositions[1].dispositionTick, 7);

  const log = openRun({ dir: tmp, id: 'smoke', meta: { character: 'Dennis', difficulty: 'crazy' } });
  let tick = 0;
  const realNow = Date.now, start = realNow();
  const kb = { stats: { down: [] }, unseen: [], input: {}, holdsDirection: () => true,
    hold: async (keys) => { kb.stats.down = [...keys]; }, tap: async () => true,
    quickDouble: async () => {}, releaseAll: async () => { kb.stats.down = []; } };
  const policy = { name: 'offline', questions: () => ({}), decide: async () => ({ action: 'defend', answers: {} }) };
  Date.now = () => start + tick * 33;
  try {
    await runLoop({ name: 'Dennis', cdp: { scopeVars: async () => { throw Error('offline'); } }, kb, policy, run: log,
      seconds: 0.9, decideEveryMs: 0, verifyInput: false, pool: { next: async () => {
        tick++;
        const arr = [fighter(0, 9, 'Dennis', tick === 3 ? { Ts: 280, P3: [2, 9, 0, 2, 5] } : tick === 4 ? { Ts: 200 } : tick > 5 ? { Ts: 180, qe: -1 } : {}), fighter(1, 6, 'Louis')];
        Object.defineProperty(arr, 'observation', { value: { engineTick: tick + 10, roundTick: tick, camera: { left: 0, right: 794 }, afterMatch: tick > 22 ? 144 : 0, ...(tick === 3 && { inputTransitions: [{ tick: 13, slot: 0, id: 9, from: 0, to: 280, history: [2, 9, 0, 2, 5], keyHistory: [9, 0, 2, 5, 9] }] }) } });
        return arr;
      } } });
    await log.close();
  } finally { Date.now = realNow; }
  const ticks = jsonl(join(log.dir, 'ticks.jsonl'));
  const asks = jsonl(join(log.dir, 'judgements.jsonl'));
  assert(ticks[0].preStart);
  assert(ticks.some((r) => r.keysOwner != null && Object.keys(r.keySources ?? {}).length));
  assert(ticks.some((r) => r.activeMove === 'whirlwind_kick' && r.moveTriggeredBy.kind === 'key_history'));
  assert(ticks.some((r) => r.lockedReason === 'frozen' && r.source === 'locked'));
  assert(ticks.some((r) => r.phase === 'ko_fall' && r.me.hp < 0));
  assert(ticks.some((r) => r.phase === 'end_screen' && r.me.x === 100));
  assert(ticks.every((r) => (r.action || (r.phase !== 'fight' && r.lockedReason)) && r.source && Array.isArray(r.keys) && r.me.name && 'askSuppressed' in r));
  assert(asks.every((r) => Number.isInteger(r.arrivalTick) && Number.isInteger(r.dispositionTick) && ['applied', 'dropped'].includes(r.disposition)));
  const review = loadReview(log.dir);
  for (const j of asks) assert(review.arrivals.get(j.arrivalTick).includes(j.tick));
  assert.equal(auditReview(review).loggedTicks, ticks.length);
  console.log(`Offline engine collision, lineage, grips, view, item height and ${ticks.length} no-model logger ticks checked (${asks.length} judgements)`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
