import assert from 'node:assert/strict';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openEntityPool, READ_LIVE, READ_NEXT } from '../src/state/entities.mjs';
import { runLoop } from '../src/executor/loop.mjs';
import { createReceipts } from '../src/executor/receipts.mjs';
import { enrichHitReceipts, resolveMoveName, hitsText } from '../src/executor/hitlog.mjs';
import { analyzeRun } from './report-run.mjs';

// 1. Apply px-patches.json in memory to px.js (never touching the game install) and compile IgUc in a vm sandbox.
const pxPath = new URL('../../LF2-Remastered(The Game)/resources/app/px.js', import.meta.url);
const patchesPath = new URL('../training/game-patch/px-patches.json', import.meta.url);
let px = readFileSync(pxPath, 'utf8');
const hunks = JSON.parse(readFileSync(patchesPath, 'utf8'));
for (const h of hunks) {
  if (px.includes(h.find)) {
    assert.equal(px.split(h.find).length - 1, 1, `hunk "${h.why}" must match once`);
    px = px.replace(h.find, () => h.replace);
  } else {
    assert.equal(px.split(h.replace).length - 1, 1, `hunk "${h.why}" must be present`);
  }
}
const fnSource = (name) => {
  const start = px.indexOf(`function ${name}(`);
  assert.ok(start > 0, `${name} found in patched px.js`);
  let depth = 0;
  for (let i = px.indexOf('{', start); i < px.length; i++) {
    if (px[i] === '{') depth++;
    else if (px[i] === '}') { depth--; if (depth === 0) return px.slice(start, i + 1); }
  }
  throw new Error(`${name} has no end`);
};
const igUcSrc = fnSource('IgUc');

const sandbox = {
  Sh7E: { j0: 100, _hits: [] },
  T7ES: { de: 1, e0: [{ id: 209, f: {} }] },
  PCo6: () => {},
  T0tL: () => {},
  T0tL_hard: () => {},
  T0tL_guard: () => {},
  Q_F2: () => {},
  Math,
};
vm.createContext(sandbox);
vm.runInContext(igUcSrc, sandbox);
vm.runInContext(fnSource('Rqv3'), sandbox);
vm.runInContext(fnSource('PMGc'), sandbox);
vm.runInContext(fnSource('EAyD'), sandbox);
const IgUc = sandbox.IgUc;
const Rqv3 = sandbox.Rqv3;
const PMGc = sandbox.PMGc;
const EAyD = sandbox.EAyD;
sandbox.TIJj = { Dr: 10000 };
sandbox.T7ES.ke = [{ hs: -50, ss: 1000 }];

const makeItr = (overrides = {}) => ({
  kind: 0, x: 0, y: 0, w: 50, t1: 50, To: 5, Co: 0, Xo: 20, vo: 3, Ao: 10,
  xo: 0, Uo: 10, Yo: 25, No: 0, effect: 0, Ro: 0, zo: 0, Go: 0, Zo: 0, Po: 0, Wo: 0,
  ...overrides,
});
const baseFrame = (state, extra = {}) => ({ state, Dn: 0, Vn: 0, Tn: 1, In: [makeItr()], Ln: null, kn: null, ...extra });
const makeEntity = (index, id, type, frame, overrides = {}) => ({
  index, id, e0: { id, type, ur: -1, cr: -1, f: {
    [frame]: baseFrame(0),
    0: baseFrame(0), 10: baseFrame(3000, { Co: 0 }), 20: baseFrame(3002), 30: baseFrame(3003), 40: baseFrame(3003),
    110: baseFrame(7), 111: baseFrame(7), 112: baseFrame(8),
    180: baseFrame(12), 182: baseFrame(12), 186: baseFrame(12),
    200: baseFrame(13), 203: baseFrame(18),
    220: baseFrame(11), 222: baseFrame(11), 224: baseFrame(11), 226: baseFrame(16),
  } },
  $u: frame, Ts: frame, ku: frame, Lu: frame,
  qe: 500, $e: 500, Ke: 500, je: 500, fa: 0, h3: 0, Xo: 0, A3: 0,
  x: 100, y: 0, z: 300, Cs: 0, Xs: 0, vs: 0, Qu: 0, ju: 0, Ku: 0,
  As: 0, group: 0, ls: index, parent: -1, ga: 0, N3: 0, x3: 0, U3: 0, Hu: 0,
  dh: 0, _h: -1, e3: -1, t3: -1, qu: -1, w3: 0, s3: 0, y3: 0, v3: 100, z3: 0,
  W3: [], G3: [], Z3: [], D3: new Array(400).fill(0),
  M3: 0, V3: [], B3: [],
  ...overrides,
});
const makeState = () => ({
  Je: new Array(400).fill(null),
  We: new Array(400).fill(false),
  Vc: makeItr(),
  Fl: 0,
  zh: [0, 0],
  Gh: [0, 0],
  we: () => 0,
});

// 1a. Henry arrow vanishes on the hit tick (t.We[s] = false) and still emits full receipt
{
  sandbox.Sh7E.j0 = 420;
  sandbox.Sh7E._hits = [];
  const t = makeState();
  t.Je[0] = makeEntity(0, 4, 0, 0, { group: 10 });
  t.Je[1] = makeEntity(1, 11, 0, 0, { group: 20, qe: 400 });
  t.Je[52] = makeEntity(52, 201, 1, 40, { group: 10, ls: 0, M3: 1, V3: [1], B3: [0] });
  t.Je[52].e0.f[40] = baseFrame(1002, { In: [makeItr({ Yo: 25, Xo: 15, Uo: 10 })] });
  t.We[0] = t.We[1] = t.We[52] = true;

  IgUc(t, 52);
  assert.equal(t.We[52], false, 'Henry arrow (201) is removed on the hit tick');
  assert.equal(t.Je[1].qe, 375, 'victim lost 25 HP');
  assert.equal(sandbox.Sh7E._hits.length, 1);
  assert.deepStrictEqual({ ...sandbox.Sh7E._hits[0] }, {
    tick: 420, victim: 1, hitter: 52, id: 201, frame: 40, owner: 0,
    hp: 25, blocked: false, guardBroken: false,
  });
}

// 1b. Two hits on one tick keep two receipts
{
  sandbox.Sh7E.j0 = 500;
  sandbox.Sh7E._hits = [];
  const t = makeState();
  t.Je[1] = makeEntity(1, 9, 0, 282, { group: 20, ls: 1, M3: 2, V3: [0, 2], B3: [0, 0] });
  t.Je[1].e0.f[282] = baseFrame(15, { In: [makeItr({ Yo: 30, Uo: 12 })] });
  t.Je[0] = makeEntity(0, 4, 0, 0, { group: 10, qe: 500 });
  t.Je[2] = makeEntity(2, 5, 0, 0, { group: 10, qe: 500 });
  t.We[0] = t.We[1] = t.We[2] = true;

  IgUc(t, 1);
  assert.equal(sandbox.Sh7E._hits.length, 2);
  assert.equal(sandbox.Sh7E._hits[0].victim, 0);
  assert.equal(sandbox.Sh7E._hits[1].victim, 2);
}

// 1c. Blocked hit records chip and guardBroken flag
{
  sandbox.Sh7E.j0 = 600;
  sandbox.Sh7E._hits = [];
  const t = makeState();
  t.Je[1] = makeEntity(1, 7, 0, 257, { group: 20, ls: 1, M3: 1, V3: [0], B3: [0] });
  t.Je[1].e0.f[257] = baseFrame(19, { In: [makeItr({ Yo: 45, Uo: 16, effect: 2 })] });
  t.Je[0] = makeEntity(0, 4, 0, 110, { group: 10, qe: 500, h3: 10, As: 1 });
  t.We[0] = t.We[1] = true;

  IgUc(t, 1);
  assert.equal(t.Je[0].qe, 496, 'blocked hit takes floor(45/10) = 4 chip');
  assert.equal(sandbox.Sh7E._hits.length, 1);
  assert.deepStrictEqual({ ...sandbox.Sh7E._hits[0] }, {
    tick: 600, victim: 0, hitter: 1, id: 7, frame: 257, owner: 1,
    hp: 4, blocked: true, guardBroken: false,
  });

  // Guard broken when h3 + Uo > 30
  sandbox.Sh7E.j0 = 601;
  sandbox.Sh7E._hits = [];
  t.Je[0].h3 = 20;
  t.Je[0].$u = t.Je[0].Ts = 111;
  t.Je[0].D3[1] = 0;
  IgUc(t, 1);
  assert.equal(t.Je[0].Ts, 112);
  assert.equal(sandbox.Sh7E._hits[0].blocked, true);
  assert.equal(sandbox.Sh7E._hits[0].guardBroken, true);
  assert.equal(sandbox.Sh7E._hits[0].hp, 4);
}

// 1d. Lift (kind 10) and Whirlwind (kind 15 pull, kind 16 freeze) branches push receipts
{
  sandbox.Sh7E.j0 = 700;
  sandbox.Sh7E._hits = [];
  const t = makeState();
  t.Je[0] = makeEntity(0, 4, 0, 253, { group: 10, ls: 0, M3: 1, V3: [1], B3: [0] });
  t.Je[0].e0.f[253] = baseFrame(15, { In: [makeItr({ kind: 10, Yo: 0 })] });
  t.Je[1] = makeEntity(1, 11, 0, 0, { group: 20, qe: 500 });
  t.Je[53] = makeEntity(53, 212, 3, 170, { group: 10, ls: 0, M3: 1, V3: [1], B3: [0] });
  t.Je[53].e0.f[170] = baseFrame(3000, { In: [makeItr({ kind: 15, Yo: 0 })] });
  t.Je[54] = makeEntity(54, 212, 3, 172, { group: 10, ls: 0, M3: 1, V3: [1], B3: [0] });
  t.Je[54].e0.f[172] = baseFrame(3000, { In: [makeItr({ kind: 16, Yo: 75 })] });
  t.We[0] = t.We[1] = t.We[53] = t.We[54] = true;

  IgUc(t, 0);
  IgUc(t, 53);
  IgUc(t, 54);
  assert.equal(sandbox.Sh7E._hits.length, 3);
  assert.equal(sandbox.Sh7E._hits[0].hp, 0, 'sonata lift emits hp 0');
  assert.equal(sandbox.Sh7E._hits[1].hp, 0, 'whirlwind pull (kind 15) emits hp 0');
  assert.equal(sandbox.Sh7E._hits[2].hp, 75, 'whirlwind freeze (kind 16) emits hp 75');
}

// 1e. Reflected ball updates ls (current owner) in IgUc
{
  sandbox.Sh7E.j0 = 800;
  sandbox.Sh7E._hits = [];
  const t = makeState();
  t.Je[1] = makeEntity(1, 11, 0, 61, { group: 20, ls: 1, M3: 1, V3: [55], B3: [0] });
  t.Je[1].e0.f[61] = baseFrame(3, { In: [makeItr({ Yo: 10 })] });
  t.Je[55] = makeEntity(55, 200, 3, 0, { group: 10, ls: 0, qe: 100 });
  t.Je[55].e0.f[0] = baseFrame(3000, { In: [makeItr({ Yo: 40 })] });
  t.We[1] = t.We[55] = true;
  IgUc(t, 1);
  assert.equal(t.Je[55].ls, 1, 'reflected ball ls becomes reflector slot');
  assert.equal(t.Je[55].Ts, 30);
  assert.equal(sandbox.Sh7E._hits.length, 0, 'hitting a ball (type 3) does not emit a fighter hit receipt');
}

// 1f. A grab punch (cpoint injury in Rqv3) emits one receipt per punch, marked grab
{
  sandbox.Sh7E.j0 = 700;
  sandbox.Sh7E._hits = [];
  const holder = { e0: { id: 6, type: 0, f: { 121: { state: 9, Dn: 0, Vn: 0, Ln: { kind: 1, sn: 0, Ho: 131, Yo: 15, x: 0, y: 0, Jo: 10 } } } },
    Ts: 121, $u: 121, qu: 1, waiting: 0, ls: 0, x: 300, y: 0, z: 200, As: 0, N3: 0, x3: 0 };
  const held = { e0: { id: 4, type: 0, f: { 131: { state: 16, Dn: 0, Vn: 0, Ln: { kind: 2, x: 0, y: 0 } } } },
    Ts: 131, t3: 0, s3: 0, fa: 0, qe: 400, $e: 500, parent: -1, ga: 0, U3: 0, x: 330, y: 0, z: 200, As: 1 };
  const g = { xs: 2, We: [true, true], zh: [0, 0], Gh: [0, 0], Je: [holder, held] };
  Rqv3(g);
  assert.equal(held.qe, 385, 'held fighter lost 15 HP');
  assert.deepStrictEqual({ ...sandbox.Sh7E._hits[0] }, {
    tick: 700, victim: 1, hitter: 0, id: 6, frame: 121, owner: 0, hp: 15, blocked: false, guardBroken: false, grab: true,
  });
  Rqv3(g);
  assert.equal(sandbox.Sh7E._hits.length, 1, 'the same punch frame (waiting=1) does not hit or emit twice');
  const [enriched] = enrichHitReceipts([{ ...sandbox.Sh7E._hits[0] }], { live: [], arena: null });
  assert.equal(enriched.grab, true, 'enriched receipt keeps the grab mark');
}

// 2. entities.mjs drains the queue once per read across repeated reads
{
  const poolArr = [
    { index: 0, x: 100, y: 0, z: 300, Ts: 0, waiting: 0, qe: 500, group: 10, e0: { id: 4, name: 'Henry', filename: 'henry.dat', type: 0 } },
    { index: 1, x: 200, y: 0, z: 300, Ts: 0, waiting: 0, qe: 475, group: 20, e0: { id: 11, name: 'Davis', filename: 'davis.dat', type: 0 } },
  ];
  const Sh7E = {
    _hits: [{ tick: 420, victim: 1, hitter: 52, id: 201, frame: 40, owner: 0, hp: 25, blocked: false, guardBroken: false }],
  };
  let rafQueue = [];
  const fakeCdp = {
    scopeVars: async () => ({ vars: [{ name: 'LWAh', value: { objectId: 'proto:LWAh' } }] }),
    getProps: async () => ({ result: [{ name: 'prototype', value: { objectId: 'proto:LWAh' } }] }),
    send: async (method, params) => {
      if (method === 'Runtime.queryObjects') return { result: { objects: { objectId: 'pool:1' } } };
      if (method === 'Runtime.callFunctionOn') {
        const fn = new Function('Sh7E', 'performance', 'requestAnimationFrame', `return (${params.functionDeclaration});`)(
          Sh7E,
          { now: () => Date.now() },
          (cb) => setTimeout(cb, 0),
        );
        const args = (params.arguments ?? []).map((a) => a.value);
        const value = await fn.apply(poolArr, args);
        return { result: { result: { value } } };
      }
      throw new Error(`unexpected method ${method}`);
    },
  };
  const pool = await openEntityPool(fakeCdp);
  const r1 = await pool.read();
  assert.ok(Array.isArray(r1), 'pool.read() still returns an array');
  assert.equal(r1.hasHits, true);
  assert.equal(r1.hits.length, 1);
  assert.equal(r1.hits[0].id, 201);

  const r2 = await pool.read();
  assert.equal(r2.hits.length, 0, 'second read sees empty queue (drained once)');

  // Also test pool.next() drains once on repeated reads
  Sh7E._hits.push({ tick: 421, victim: 0, hitter: 1, id: 11, frame: 60, owner: 1, hp: 20, blocked: false, guardBroken: false });
  const n1 = await pool.next(20);
  assert.equal(n1.hits.length, 1);
  const n2 = await pool.next(20);
  assert.equal(n2.hits.length, 0, 'second next() sees empty queue');
}

// 3. loop.mjs integration:
//    - Henry arrow that vanishes on the hit tick still names its source in hits[]
//    - two hits on one tick keep two receipts
//    - blocked hit records chip
//    - reflected ball carries original cast and current owner
{
  let tick = 0;
  const rows = [];
  const realNow = Date.now;
  const base = realNow();
  Date.now = () => base + tick * 33;

  let stepCalls = 0;
  const policy = {
    name: 'student',
    questions: () => ({}),
    readyInMs: () => (stepCalls === 0 ? 0 : 100000),
    decide: () => {
      stepCalls++;
      return Promise.resolve({ action: stepCalls === 1 ? 'special_energy_blast' : 'shoot' });
    },
  };

  const makeLive = (arr, hits = []) => {
    Object.defineProperty(arr, 'hits', { value: hits, enumerable: false });
    Object.defineProperty(arr, 'hasHits', { value: true, enumerable: false });
    return arr;
  };

  // Frame 1: Henry casts/shoots arrow (slot 52, id 201) + John ball (slot 60, id 200)
  // Frame 2: Arrow (52) hits Davis and vanishes (not in entities on tick 2!); ball (60) is reflected (frame 30, group 20, ls 1)
  // Frame 3: Ball (60) spawns replacement slot 61 (frame 0, group 20, ls 1)
  // Frame 4: Ball (61) hits us while blocking (chip 4) AND Dennis whirlwind_kick hits us + ally on same tick (2 hits)
  const pool = {
    next: async () => {
      tick++;
      const henry = { slot: 0, type: 0, id: 4, name: 'Henry', x: 100, y: 0, z: 300, Ts: 0, waiting: 0, qe: 500, $e: 500, Ke: 500, je: 500, As: 0, group: 10, bo: true, ls: 0, _h: -1 };
      const davis = { slot: 1, type: 0, id: 11, name: 'Davis', x: 250, y: 0, z: 300, Ts: 0, waiting: 0, qe: 500, $e: 500, Ke: 500, je: 500, As: 1, group: 20, ls: 1, _h: -1 };
      if (tick === 1) {
        return makeLive([
          henry, davis,
          { slot: 52, type: 1, id: 201, name: 'henry_arrow1', x: 180, y: -30, z: 300, Ts: 40, As: 0, group: 10, ls: 0, dh: 0 },
          { slot: 60, type: 3, id: 200, name: 'john_ball', x: 190, y: -30, z: 300, Ts: 0, As: 0, group: 10, qe: 100, ls: 0 },
        ]);
      }
      if (tick === 2) {
        return makeLive(
          [
            henry, { ...davis, qe: 475 },
            { slot: 60, type: 3, id: 200, name: 'john_ball', x: 240, y: -30, z: 300, Ts: 30, As: 1, group: 20, qe: 100, ls: 1 },
          ],
          [{ tick: 102, victim: 1, hitter: 52, id: 201, frame: 40, owner: 0, hp: 25, blocked: false, guardBroken: false }],
        );
      }
      if (tick === 3) {
        return makeLive([
          henry, { ...davis, qe: 475 },
          { slot: 61, type: 3, id: 200, name: 'john_ball', x: 235, y: -30, z: 300, Ts: 0, As: 1, group: 20, qe: 100, ls: 1 },
        ]);
      }
      if (tick === 4) {
        return makeLive(
          [{ ...henry, Ts: 111, qe: 496 }, { ...davis, qe: 475 }],
          [
            { tick: 104, victim: 0, hitter: 61, id: 200, frame: 0, owner: 1, hp: 4, blocked: true, guardBroken: false },
            { tick: 104, victim: 0, hitter: 1, id: 9, frame: 282, owner: 1, hp: 20, blocked: false, guardBroken: false },
          ],
        );
      }
      return makeLive([henry, davis]);
    },
  };
  const kb = {
    unseen: [], stats: { down: [] }, input: {}, holdsDirection: () => true,
    hold: async (k) => { kb.stats.down = [...k]; kb.unseen = [...k]; },
    tap: async (k) => { kb.stats.down.push(k); kb.unseen.push(k); return true; },
    releaseAll: async () => { kb.stats.down = []; kb.unseen = []; },
    quickDouble: async () => {},
  };
  const run = {
    useSchema: (q) => ({ schema: 's', questions: q }),
    judgement: () => {},
    tick: (row) => rows.push(row),
  };
  let counts;
  try {
    counts = await runLoop({
      cdp: { scopeVars: async () => { throw new Error('offline'); } },
      pool, kb, run, policy, name: 'Henry', seconds: 0.16, decideEveryMs: 0, verifyInput: false,
    });
  } finally { Date.now = realNow; }

  assert.equal(counts.hitReceipts, true);
  assert.equal(rows[0].hits, undefined, 'empty hits omitted from ticks.jsonl row');
  // The 12-18 logging pass (L10): our height on every row, and the question behind each tick the model drives.
  assert.equal(typeof rows[0].me.y, 'number', 'our height logged');
  for (const r of rows.filter((x) => x.source === policy.name)) assert.equal(typeof r.askedAt, 'number', `tick ${r.tick} names its question`);

  const row2 = rows.find((r) => r.tick === 2);
  assert.equal(row2.hits?.length, 1, 'vanished Henry arrow kept receipt on hit tick');
  assert.equal(row2.hits[0].move, 'arrow');
  assert.equal(row2.hits[0].source, 'henry_arrow1');
  assert.equal(row2.hits[0].owner, 0);
  assert.equal(row2.hits[0].cast, rows[0].cast[52], 'vanished arrow keeps its original cast id');

  const row4 = rows.find((r) => r.tick === 4);
  assert.equal(row4.hits?.length, 2, 'two hits on one tick keep two receipts');
  assert.equal(row4.hits[0].blocked, true);
  assert.equal(row4.hits[0].hp, 4, 'blocked hit records chip');
  assert.equal(row4.hits[0].owner, 1, 'reflected ball carries current owner');
  assert.equal(row4.hits[0].cast, rows[0].cast[60], 'reflected ball carries original cast id across frame 30->31 respawn');
  assert.equal(row4.hits[1].move, 'whirlwind_kick', 'Dennis frame 282 resolves to whirlwind_kick');
}

// 4. Old logs without receipts read as unknown & damage-source.mjs shows hits when present
{
  assert.equal(hitsText({ tick: 10, me: { hp: 400 } }), 'unknown');
  assert.equal(resolveMoveName({ id: 9, frame: 282, owner: 1 }), 'whirlwind_kick');
  assert.equal(resolveMoveName({ id: 215, frame: 0, owner: 1 }), 'chasing_ball');
  const txt = hitsText({ hits: enrichHitReceipts([{ tick: 10, victim: 0, hitter: 1, id: 9, frame: 282, owner: 1, hp: 20, blocked: false, guardBroken: false }]) });
  assert.match(txt, /whirlwind_kick/);

  const tmp = mkdtempSync(join(tmpdir(), 'hitlog-ds-'));
  try {
    const newRun = join(tmp, 'new-run');
    mkdirSync(newRun);
    writeFileSync(join(newRun, 'ticks.jsonl'), [
      JSON.stringify({ tick: 1, me: { slot: 0, hp: 500, doing: 'neutral' }, threats: [{ slot: 1, frame: 280, doing: 'winding_up_attack', dx: 40, dz: 0 }], items: [], action: 'wait', source: 'idle' }),
      JSON.stringify({ tick: 2, me: { slot: 0, hp: 480, doing: 'staggered' }, threats: [{ slot: 1, frame: 282, doing: 'attacking', dx: 30, dz: 0 }], items: [], action: 'wait', source: 'idle', hits: [{ tick: 10, victim: 0, hitter: 1, id: 9, frame: 282, owner: 1, hp: 20, blocked: false, guardBroken: false, move: 'whirlwind_kick' }] }),
    ].join('\n'));
    const out = execFileSync(process.execPath, [fileURLToPath(new URL('./damage-source.mjs', import.meta.url)), newRun], { encoding: 'utf8', cwd: fileURLToPath(new URL('../', import.meta.url)) });
    assert.match(out, /whirlwind_kick/, 'damage-source shows hits when present');

    const oldRun = join(tmp, 'old-run');
    mkdirSync(oldRun);
    writeFileSync(join(oldRun, 'ticks.jsonl'), [
      JSON.stringify({ tick: 1, me: { hp: 500, doing: 'neutral' }, threats: [{ slot: 1, frame: 280, doing: 'winding_up_attack', dx: 40, dz: 0 }], items: [], action: 'wait', source: 'idle' }),
      JSON.stringify({ tick: 2, me: { hp: 480, doing: 'staggered' }, threats: [{ slot: 1, frame: 282, doing: 'attacking', dx: 30, dz: 0 }], items: [], action: 'wait', source: 'idle' }),
    ].join('\n'));
    const oldOut = execFileSync(process.execPath, [fileURLToPath(new URL('./damage-source.mjs', import.meta.url)), oldRun], { encoding: 'utf8', cwd: fileURLToPath(new URL('../', import.meta.url)) });
    assert.match(oldOut, /hits=unknown/, 'damage-source reads missing receipts as unknown');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

// 5. report-run.mjs C4 fixtures: completed empty invisibility (wasted), hit landed (useful), mid-effect (ungraded), old log (ungraded), + clones
{
  const tmp = mkdtempSync(join(tmpdir(), 'hitlog-c4-'));
  try {
    const writeFix = (name, manifest, rows) => {
      const dir = join(tmp, name);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest));
      writeFileSync(join(dir, 'ticks.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n'));
      return dir;
    };
    const baseRow = (tick, extra = {}) => ({
      tick,
      me: { slot: 0, frame: 0, doing: 'neutral', hp: 500, mp: 100, ...(extra.me ?? {}) },
      threats: extra.threats ?? [{ slot: 1, name: 'Davis', hp: 500, doing: 'neutral', dx: 300, dz: 0 }],
      items: extra.items ?? [],
      energy: extra.energy ?? [],
      ...(extra.allies ? { allies: extra.allies } : {}),
      ...(extra.hits ? { hits: extra.hits } : {}),
      action: extra.action ?? 'wait',
      source: 'student',
    });

    // 5a. Completed empty invisibility -> wasted: 1
    const emptyInvis = writeFix('empty-invis', { character: 'Rudolf', loop: { hitReceipts: true } }, [
      baseRow(1, { me: { frame: 257 }, action: 'special_invisibility' }),
      baseRow(2, { me: { frame: 0, blink: -180 } }),
      baseRow(3, { me: { frame: 0, blink: -1 } }),
      baseRow(4, { me: { frame: 0 } }),
    ]);
    const rEmpty = analyzeRun(emptyInvis);
    assert.deepStrictEqual(
      { useful: rEmpty.utilityCasts.invisibility.useful, wasted: rEmpty.utilityCasts.invisibility.wasted, ungraded: rEmpty.utilityCasts.invisibility.ungraded },
      { useful: 0, wasted: 1, ungraded: 0 },
      'completed empty invisibility counts as wasted',
    );

    // 5b. Completed invisibility with hit landed -> useful: 1
    const hitInvis = writeFix('hit-invis', { character: 'Rudolf', loop: { hitReceipts: true } }, [
      baseRow(1, { me: { frame: 257 }, action: 'special_invisibility' }),
      baseRow(2, { me: { frame: 0, blink: -180 } }),
      baseRow(3, { me: { frame: 60, blink: -120 }, hits: [{ tick: 103, victim: 1, hitter: 0, id: 5, frame: 60, owner: 0, hp: 20, blocked: false, guardBroken: false, move: 'punch' }] }),
      baseRow(4, { me: { frame: 0 } }),
    ]);
    const rHit = analyzeRun(hitInvis);
    assert.deepStrictEqual(
      { useful: rHit.utilityCasts.invisibility.useful, wasted: rHit.utilityCasts.invisibility.wasted, ungraded: rHit.utilityCasts.invisibility.ungraded },
      { useful: 1, wasted: 0, ungraded: 0 },
      'completed invisibility with hit landed counts as useful',
    );

    // 5c. Log ending mid-effect -> ungraded: 1
    const midInvis = writeFix('mid-invis', { character: 'Rudolf', loop: { hitReceipts: true } }, [
      baseRow(1, { me: { frame: 257 }, action: 'special_invisibility' }),
      baseRow(2, { me: { frame: 0, blink: -180 } }),
      baseRow(3, { me: { frame: 0, blink: -90 } }),
    ]);
    const rMid = analyzeRun(midInvis);
    assert.deepStrictEqual(
      { useful: rMid.utilityCasts.invisibility.useful, wasted: rMid.utilityCasts.invisibility.wasted, ungraded: rMid.utilityCasts.invisibility.ungraded },
      { useful: 0, wasted: 0, ungraded: 1 },
      'invisibility ending mid-effect is ungraded',
    );

    // 5d. Old log without receipts -> ungraded: 1
    const oldInvis = writeFix('old-invis', { character: 'Rudolf', loop: { ticks: 4 } }, [
      { tick: 1, me: { frame: 257, doing: 'casting', hp: 500, mp: 100 }, threats: [], action: 'special_disappear', source: 'student' },
      { tick: 2, me: { frame: 0, doing: 'neutral', hp: 500, mp: 100 }, threats: [], action: 'wait', source: 'student' },
      { tick: 190, me: { frame: 0, doing: 'neutral', hp: 500, mp: 100 }, threats: [], action: 'wait', source: 'student' },
    ]);
    const rOld = analyzeRun(oldInvis);
    assert.deepStrictEqual(
      { useful: rOld.utilityCasts.invisibility.useful, wasted: rOld.utilityCasts.invisibility.wasted, ungraded: rOld.utilityCasts.invisibility.ungraded },
      { useful: 0, wasted: 0, ungraded: 1 },
      'old log without receipts grades completed invisibility as ungraded',
    );

    // 5e. Shadow clones: useful (landed/soaked hit), wasted (never came into play), mid-effect (ungraded)
    const clonesMixed = writeFix('clones-mixed', { character: 'Rudolf', loop: { hitReceipts: true } }, [
      // Cast 1: spawns clones 10, 11; clone 10 hits foe -> useful
      baseRow(1, { me: { frame: 260 }, action: 'special_shadow_clones' }),
      baseRow(2, { me: { frame: 271 } }),
      baseRow(3, { allies: [{ slot: 10, name: 'Rudolf', hp: 10, frame: 0, parent: 0 }, { slot: 11, name: 'Rudolf', hp: 10, frame: 0, parent: 0 }] }),
      baseRow(4, {
        allies: [{ slot: 10, name: 'Rudolf', hp: 10, frame: 60, parent: 0 }],
        hits: [{ tick: 204, victim: 1, hitter: 10, id: 5, frame: 60, owner: 0, hp: 20, blocked: false, guardBroken: false, move: 'punch' }],
      }),
      baseRow(5, {}),
      // Cast 2: spawns clones 12, 13; vanish with 0 hits -> wasted
      baseRow(6, { me: { frame: 260 }, action: 'special_shadow_clones' }),
      baseRow(7, { me: { frame: 271 } }),
      baseRow(8, { allies: [{ slot: 12, name: 'Rudolf', hp: 10, frame: 0, parent: 0 }, { slot: 13, name: 'Rudolf', hp: 10, frame: 0, parent: 0 }] }),
      baseRow(9, {}),
      // Cast 3: spawns clones 14, 15; still alive at end -> ungraded
      baseRow(10, { me: { frame: 260 }, action: 'special_shadow_clones' }),
      baseRow(11, { me: { frame: 271 } }),
      baseRow(12, { allies: [{ slot: 14, name: 'Rudolf', hp: 10, frame: 0, parent: 0 }] }),
    ]);
    const rClones = analyzeRun(clonesMixed);
    assert.deepStrictEqual(
      { useful: rClones.utilityCasts.shadow_clones.useful, wasted: rClones.utilityCasts.shadow_clones.wasted, ungraded: rClones.utilityCasts.shadow_clones.ungraded },
      { useful: 1, wasted: 1, ungraded: 1 },
      'shadow_clones grades useful / wasted / ungraded accurately',
    );
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

// 6. Review-wave2 regression repros (1-6)
{
  const tmp = mkdtempSync(join(tmpdir(), 'hitlog-rev2-'));
  try {
    const writeFix = (name, manifest, rows) => {
      const dir = join(tmp, name);
      mkdirSync(dir, { recursive: true });
      if (manifest != null) writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest));
      writeFileSync(join(dir, 'ticks.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n'));
      return dir;
    };
    const baseRow = (tick, extra = {}) => ({
      tick,
      me: { slot: 0, frame: 0, doing: 'neutral', hp: 500, mp: 100, ...(extra.me ?? {}) },
      threats: extra.threats ?? [{ slot: 1, name: 'Davis', hp: 500, doing: 'neutral', dx: 300, dz: 0 }],
      items: extra.items ?? [],
      energy: extra.energy ?? [],
      ...(extra.allies ? { allies: extra.allies } : {}),
      ...(extra.hits ? { hits: extra.hits } : {}),
      action: extra.action ?? 'wait',
      source: 'student',
    });

    // Item 1: unpatched run with no manifest.loop and me.slot / me.blink present -> hasReceipts must be false -> ungraded
    const unpatchedNoLoop = writeFix('unpatched-noloop', { character: 'Rudolf' }, [
      baseRow(1, { me: { frame: 257 }, action: 'special_invisibility' }),
      baseRow(2, { me: { frame: 0, blink: -180 } }),
      baseRow(3, { me: { frame: 0, blink: -1 } }),
      baseRow(4, { me: { frame: 0 } }),
    ]);
    const rUnpatched = analyzeRun(unpatchedNoLoop);
    assert.equal(rUnpatched.utilityCasts.hasReceipts, false, 'me.slot/me.blink alone must not enable hasReceipts');
    assert.deepStrictEqual(
      { useful: rUnpatched.utilityCasts.invisibility.useful, wasted: rUnpatched.utilityCasts.invisibility.wasted, ungraded: rUnpatched.utilityCasts.invisibility.ungraded },
      { useful: 0, wasted: 0, ungraded: 1 },
      'unpatched run without manifest.loop grades invisibility as ungraded',
    );

    // Item 2: second shadow_clones cast reuses slots 50, 51 after first cast completes -> both graded
    const reusedSlots = writeFix('clones-reused-slots', { character: 'Rudolf', loop: { hitReceipts: true } }, [
      baseRow(1, { me: { frame: 260 }, action: 'special_shadow_clones' }),
      baseRow(2, { me: { frame: 271 } }),
      baseRow(3, { allies: [{ slot: 50, name: 'Rudolf', hp: 10, frame: 0, parent: 0 }, { slot: 51, name: 'Rudolf', hp: 10, frame: 0, parent: 0 }] }),
      baseRow(4, {}), // Cast 1 completes with 0 hits -> wasted
      baseRow(5, { me: { frame: 260 }, action: 'special_shadow_clones' }),
      baseRow(6, { me: { frame: 271 } }),
      baseRow(7, { allies: [{ slot: 50, name: 'Rudolf', hp: 10, frame: 0, parent: 0 }, { slot: 51, name: 'Rudolf', hp: 10, frame: 0, parent: 0 }] }),
      baseRow(8, {
        allies: [{ slot: 50, name: 'Rudolf', hp: 10, frame: 60, parent: 0 }],
        hits: [{ tick: 108, victim: 1, hitter: 50, id: 5, frame: 60, owner: 0, hp: 20, blocked: false, guardBroken: false, move: 'punch' }],
      }),
      baseRow(9, {}), // Cast 2 completes after landing hit -> useful
    ]);
    const rReused = analyzeRun(reusedSlots);
    assert.deepStrictEqual(
      { useful: rReused.utilityCasts.shadow_clones.useful, wasted: rReused.utilityCasts.shadow_clones.wasted, ungraded: rReused.utilityCasts.shadow_clones.ungraded },
      { useful: 1, wasted: 1, ungraded: 0 },
      'reused slots 50/51 on second shadow_clones cast are reclaimed and graded',
    );

    // Item 3a: jump from frame 270 -> 0 with clones present promotes pending cast (no double count)
    const skipped271 = writeFix('clones-skip-271', { character: 'Rudolf', loop: { hitReceipts: true } }, [
      baseRow(1, { me: { frame: 260 }, action: 'special_shadow_clones' }),
      baseRow(2, { me: { frame: 270 } }),
      baseRow(3, { me: { frame: 0 }, allies: [{ slot: 50, name: 'Rudolf', hp: 10, frame: 0, parent: 0 }, { slot: 51, name: 'Rudolf', hp: 10, frame: 0, parent: 0 }] }),
      baseRow(4, {
        allies: [{ slot: 50, name: 'Rudolf', hp: 10, frame: 60, parent: 0 }],
        hits: [{ tick: 104, victim: 1, hitter: 50, id: 5, frame: 60, owner: 0, hp: 20, blocked: false, guardBroken: false, move: 'punch' }],
      }),
      baseRow(5, {}),
    ]);
    const rSkip271 = analyzeRun(skipped271);
    assert.deepStrictEqual(
      { useful: rSkip271.utilityCasts.shadow_clones.useful, wasted: rSkip271.utilityCasts.shadow_clones.wasted, ungraded: rSkip271.utilityCasts.shadow_clones.ungraded, total: rSkip271.utilityCasts.shadow_clones.total },
      { useful: 1, wasted: 0, ungraded: 0, total: 1 },
      'frame 270->0 jump with clones promotes pending cast without double-counting',
    );

    // Item 3b: interrupted clone wind-up (never spawned) is ungraded, not wasted
    const abortedClone = writeFix('clones-aborted', { character: 'Rudolf', loop: { hitReceipts: true } }, [
      baseRow(1, { me: { frame: 260 }, action: 'special_shadow_clones' }),
      baseRow(2, { me: { frame: 269 } }),
      baseRow(3, { me: { frame: 180, doing: 'falling' } }),
    ]);
    const rAborted = analyzeRun(abortedClone);
    assert.deepStrictEqual(
      { useful: rAborted.utilityCasts.shadow_clones.useful, wasted: rAborted.utilityCasts.shadow_clones.wasted, ungraded: rAborted.utilityCasts.shadow_clones.ungraded },
      { useful: 0, wasted: 0, ungraded: 1 },
      'interrupted shadow_clones startup (never spawned) is ungraded, not wasted',
    );

    // Item 4: roll_away alone with no threat during invisibility stays wasted
    const rollAwayEmpty = writeFix('invis-roll-away', { character: 'Rudolf', loop: { hitReceipts: true } }, [
      baseRow(1, { me: { frame: 257 }, action: 'special_invisibility' }),
      baseRow(2, { me: { frame: 102, blink: -180 }, action: 'roll_away' }),
      baseRow(3, { me: { frame: 0, blink: -1 } }),
      baseRow(4, { me: { frame: 0 } }),
    ]);
    const rRoll = analyzeRun(rollAwayEmpty);
    assert.deepStrictEqual(
      { useful: rRoll.utilityCasts.invisibility.useful, wasted: rRoll.utilityCasts.invisibility.wasted, ungraded: rRoll.utilityCasts.invisibility.ungraded },
      { useful: 0, wasted: 1, ungraded: 0 },
      'roll_away without an actual threat does not mark empty invisibility useful',
    );
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }

  // Item 5: object 212 frames >= 150 (pull frames 153..157 and freeze frame 170) resolve to 'whirlwind'
  assert.equal(resolveMoveName({ id: 212, frame: 153, owner: 0 }), 'whirlwind');
  assert.equal(resolveMoveName({ id: 212, frame: 157, owner: 0 }), 'whirlwind');
  assert.equal(resolveMoveName({ id: 212, frame: 170, owner: 0 }), 'whirlwind');
  assert.equal(resolveMoveName({ id: 212, frame: 100, owner: 0 }), 'icicle');

  // Item 6: receipts.step resets lastProj on ticks with zero projectiles
  const rc = createReceipts();
  rc.step({
    action: 'special_energy_blast', by: 'model', fresh: true,
    ownSlots: [60], liveSlots: [60],
    projectiles: [{ slot: 60, id: 200, frame: 30, x: 200, z: 300 }],
  });
  // Next tick has zero projectiles -> slot 60 vanished without replacement, lastProj must reset
  rc.step({
    action: 'wait', by: 'model',
    ownSlots: [], liveSlots: [],
    projectiles: [],
  });
  // Subsequent tick spawns a brand-new enemy ball at the old coordinates -> must NOT inherit cast 1
  const later = rc.step({
    action: 'wait', by: 'model',
    ownSlots: [], liveSlots: [61],
    projectiles: [{ slot: 61, id: 200, frame: 0, x: 200, z: 300 }],
  });
  assert.equal(later.owners[61], undefined, 'stale frame-30 projectile is cleared on zero-projectile tick');
}

// 7. New HP-record kinds execute in the real patched engine code (sandboxed PMGc, EAyD, IgUc kind 8).
// Burn ticks and John's S3 countdown live in VuC1's giant per-tick update, too heavy to sandbox;
// they are covered by the patch-once assertion above, the kind unit tests below, and a live game.
// 7a. Transform split (PMGc, floored /2) emits one halve record with the actual HP lost
{
  sandbox.Sh7E.j0 = 900;
  sandbox.Sh7E._hits = [];
  sandbox.T7ES.de = 3;
  sandbox.T7ES.e0 = [{ id: 6 }, { id: 7 }, { id: 51 }].map((r) => ({
    ...r, f: { 0: { state: 0 }, 8: { state: 0 }, 112: { state: 0 }, 290: { state: 0 } },
  }));
  const Je = new Array(20).fill(0);
  const We = new Array(20).fill(false);
  Je[10] = {
    e0: { id: 51, type: 0 }, Iu: 1, Ts: 8, Cu: 0, Tu: 11, Xu: 6, vu: 7,
    qe: 400, $e: 400, Ke: 500, je: 100, group: 10, x: 100, z: 300, As: 0, Cs: 0, Lu: 0, ku: 0, ls: 10,
  };
  Je[11] = { x3: 0, U3: 0, Y3: 0, N3: 0, R3: 0, Qe(dat) { this.e0 = dat; } };
  We[10] = true;
  PMGc({ xs: 20, Je, We });
  assert.equal(Je[10].qe, 200, 'split halves the surviving fighter 400 -> 200');
  assert.equal(Je[10].Iu, -1, 'split clears the transform timer');
  assert.equal(Je[11].qe, 200, 'split-off copy starts at half');
  assert.equal(We[11], true, 'split-off copy is spawned');
  assert.equal(sandbox.Sh7E._hits.length, 1);
  assert.deepStrictEqual({ ...sandbox.Sh7E._hits[0] }, {
    tick: 900, kind: 'halve', victim: 10, hp: 200,
  });
}

// 7b. Milk drink (EAyD, id 122) emits one heal record with the actual HP gained; beer (123) is MP only
{
  sandbox.Sh7E.j0 = 910;
  sandbox.Sh7E._hits = [];
  const sFrame = { state: 17, kn: null };
  const holder = {
    e0: { id: 5, type: 0, f: { 60: sFrame } }, Ts: 60, dh: 5, _h: 0,
    qe: 400, $e: 500, Ke: 500, je: 100, x: 100, y: 0, z: 300, ns: 300, As: 0,
  };
  const milk = {
    e0: { id: 122, type: 6 }, dh: -1, e3: 1, qe: 6, Ts: 0,
    x: 120, y: -30, z: 299, ns: 299, os: 120, rs: -30, As: 0,
  };
  EAyD({ xs: 2, Le: 0, We: [true, true], Je: [milk, holder] });
  assert.equal(milk.qe, 5, 'milk ticks down one per drink tick');
  assert.equal(holder.qe, 404, 'drinker gains 4 HP on every 5th milk tick');
  assert.equal(holder.$e, 500, 'dark HP clamps at the max');
  assert.equal(sandbox.Sh7E._hits.length, 1);
  assert.deepStrictEqual({ ...sandbox.Sh7E._hits[0] }, {
    tick: 910, kind: 'heal', victim: 1, hp: 4, blocked: false, guardBroken: false, src: 'drink',
  });

  // Non-5th milk tick: HP unchanged, no record (guards against stale-temp phantoms)
  sandbox.Sh7E._hits = [];
  const holder0 = {
    e0: { id: 5, type: 0, f: { 60: sFrame } }, Ts: 60, dh: 5, _h: 0,
    qe: 400, $e: 500, Ke: 500, je: 100, x: 100, y: 0, z: 300, ns: 300, As: 0,
  };
  const milk0 = {
    e0: { id: 122, type: 6 }, dh: -1, e3: 1, qe: 7, Ts: 0,
    x: 120, y: -30, z: 299, ns: 299, os: 120, rs: -30, As: 0,
  };
  EAyD({ xs: 2, Le: 0, We: [true, true], Je: [milk0, holder0] });
  assert.equal(milk0.qe, 6, 'milk ticks down one per drink tick');
  assert.equal(holder0.qe, 400, 'no heal on a non-5th milk tick');
  assert.equal(sandbox.Sh7E._hits.length, 0, 'no phantom record from a stale temp');

  sandbox.Sh7E._hits = [];
  const holder2 = { ...holder, qe: 400, $e: 500, je: 100, dh: 5, _h: 0, Ts: 60, e0: { id: 5, type: 0, f: { 60: sFrame } } };
  const beer = { ...milk, e0: { id: 123, type: 6 }, qe: 10, e3: 1 };
  EAyD({ xs: 2, Le: 0, We: [true, true], Je: [beer, holder2] });
  assert.equal(beer.qe, 8, 'beer ticks down two per drink tick');
  assert.equal(holder2.je, 103, 'beer restores 3 MP');
  assert.equal(holder2.qe, 400, 'beer restores no HP');
  assert.equal(sandbox.Sh7E._hits.length, 0, 'beer emits no HP heal record');
}

// 7c. John's heal ball (IgUc, itr kind 8) sets the S3 timer and emits no record: the HP gains come later
{
  sandbox.Sh7E.j0 = 920;
  sandbox.Sh7E._hits = [];
  const t = makeState();
  t.Vc = makeItr({ kind: 8, Yo: 100, To: 0 });
  t.Je[0] = makeEntity(0, 200, 3, 0, { group: 10, ls: 0, M3: 1, V3: [1], B3: [0] });
  t.Je[0].e0.f[0] = baseFrame(3000, { In: [makeItr({ kind: 8, Yo: 100, To: 0 })] });
  t.Je[1] = makeEntity(1, 5, 0, 0, { group: 10, qe: 400 });
  t.We[0] = t.We[1] = true;
  IgUc(t, 0);
  assert.equal(t.Je[1].S3, 1100, 'kind 8 itr sets the heal timer from its injury');
  assert.equal(t.Je[1].qe, 400, 'setting the timer changes no HP');
  assert.equal(sandbox.Sh7E._hits.length, 0, 'timer set emits no hit record');
}

// 7d. Lift (IgUc, itr kind 10) emits the hp:0 record and stashes the lifter for the later ticks
{
  sandbox.Sh7E.j0 = 930;
  sandbox.Sh7E._hits = [];
  sandbox.Sh7E._liftBy = undefined;
  const t = makeState();
  t.Vc = makeItr({ kind: 10, Yo: 0, To: 0 });
  t.Je[0] = makeEntity(0, 4, 0, 253, { group: 10, ls: 0, M3: 1, V3: [1], B3: [0] });
  t.Je[0].e0.f[253] = baseFrame(15, { In: [makeItr({ kind: 10, Yo: 0 })] });
  t.Je[1] = makeEntity(1, 11, 0, 0, { group: 20, qe: 500 });
  t.We[0] = t.We[1] = true;
  IgUc(t, 0);
  assert.equal(t.Je[1].A3, -20, 'lift sets A3 to -20');
  assert.equal(sandbox.Sh7E._hits.length, 1);
  assert.equal(sandbox.Sh7E._hits[0].hp, 0, 'lift itself records hp 0');
  assert.deepStrictEqual({ ...sandbox.Sh7E._liftBy[1] }, {
    hitter: 0, id: 4, frame: 253, owner: 0,
  });
  const [lifted] = enrichHitReceipts(
    [{ tick: 930, kind: 'lift_damage', victim: 1, hp: 9, ...sandbox.Sh7E._liftBy[1] }],
    { live: [], arena: null },
  );
  assert.equal(lifted.move, 'sonata_of_the_death', 'stashed lifter resolves the lift move');
  assert.equal(lifted.hitter, 0);
}

// 7e. Negative cpoint injury (Rqv3 else branch, e.g. Louis -20) emits a cpoint record with the loss
{
  sandbox.Sh7E.j0 = 940;
  sandbox.Sh7E._hits = [];
  const holder = { e0: { id: 6, type: 0, f: { 121: { state: 9, Dn: 0, Vn: 0, Ln: { kind: 1, sn: 0, Ho: 131, Yo: -20, x: 0, y: 0, Jo: 10 } } } },
    Ts: 121, $u: 121, qu: 1, waiting: 0, ls: 0, x: 300, y: 0, z: 200, As: 0, N3: 0, x3: 0 };
  const held = { e0: { id: 4, type: 0, f: { 131: { state: 16, Dn: 0, Vn: 0, Ln: { kind: 2, x: 0, y: 0 } } } },
    Ts: 131, t3: 0, s3: 0, fa: 0, qe: 400, $e: 500, parent: -1, ga: 0, U3: 0, x: 330, y: 0, z: 200, As: 1 };
  const g = { xs: 2, We: [true, true], zh: [0, 0], Gh: [0, 0], Je: [holder, held] };
  Rqv3(g);
  assert.equal(held.qe, 380, 'held fighter lost 20 HP');
  assert.deepStrictEqual({ ...sandbox.Sh7E._hits[0] }, {
    tick: 940, kind: 'cpoint', victim: 1, hitter: 0, id: 6, frame: 121, owner: 0, hp: 20, blocked: false, guardBroken: false, grab: true,
  });
  Rqv3(g);
  assert.equal(sandbox.Sh7E._hits.length, 1, 'the same punch frame does not emit twice');
  const [neg] = enrichHitReceipts([{ ...sandbox.Sh7E._hits[0] }], { live: [], arena: null });
  assert.equal(neg.move, 'catching', 'cpoint record resolves the grab move from id/frame');
  assert.equal(neg.grab, true);
}

// 8. New kinds enrich, print, and reconcile; consumers ignore the fields they do not read
{
  const raw = [
    { tick: 100, kind: 'burn', victim: 1, hp: 9 },
    { tick: 104, kind: 'heal', victim: 1, hp: 8, src: 'john' },
    { tick: 108, kind: 'halve', victim: 0, hp: 200 },
    { tick: 112, kind: 'heal', victim: 0, hp: 4, src: 'drink' },
  ];
  const [burn, john, halve, drink] = enrichHitReceipts(raw, { live: [], arena: null });
  // Old kind 'burn' still enriches (backward compatibility with saved runs)
  assert.equal(burn.move, 'burn');
  assert.equal(burn.blocked, false);
  // New kinds: id-carrying records resolve real move names, the rest use kind labels
  const [lifted2, landed, shattered, cpointed, leeched] = enrichHitReceipts([
    { tick: 200, kind: 'lift_damage', victim: 1, hp: 9, blocked: false, guardBroken: false, hitter: 0, id: 4, frame: 253, owner: 0 },
    { tick: 204, kind: 'land', victim: 1, hp: 14, blocked: false, guardBroken: false },
    { tick: 208, kind: 'shatter', victim: 1, hp: 10, blocked: false, guardBroken: false },
    { tick: 212, kind: 'cpoint', victim: 1, hp: 20, blocked: false, guardBroken: false, grab: true, hitter: 0, id: 6, frame: 261, owner: 0 },
    { tick: 216, kind: 'leech', victim: 0, hp: 8, blocked: false, guardBroken: false },
  ], { live: [], arena: null });
  assert.equal(lifted2.move, 'sonata_of_the_death');
  assert.equal(landed.move, 'land');
  assert.equal(shattered.move, 'shatter');
  assert.equal(cpointed.move, 'whirlwind_throw');
  assert.equal(cpointed.grab, true);
  assert.equal(leeched.move, 'leech');
  assert.match(hitsText({ hits: [lifted2, landed, shattered, cpointed, leeched] }), /sonata_of_the_death.*land.*shatter.*whirlwind_throw.*leech/);
  assert.equal(john.move, 'heal');
  assert.equal(john.source, 'john');
  assert.equal(halve.move, 'halve');
  assert.equal(drink.source, 'drink');
  assert.match(hitsText({ hits: [burn] }), /burn/);
  assert.match(hitsText({ hits: [john, halve, drink] }), /heal.*halve.*heal/);
  // Old kinds enrich exactly as before (no renames)
  const [old] = enrichHitReceipts(
    [{ tick: 1, victim: 1, hitter: 52, id: 201, frame: 40, owner: 0, hp: 25, blocked: false, guardBroken: false }],
    { live: [], arena: null },
  );
  assert.equal(old.move, 'arrow');
  assert.equal(old.source, 'henry_arrow1');

  const tmp = mkdtempSync(join(tmpdir(), 'hitlog-reconcile-'));
  try {
    const dir = join(tmp, 'rec');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ character: 'Firen', loop: { hitReceipts: true } }));
    writeFileSync(join(dir, 'ticks.jsonl'), [
      JSON.stringify({ tick: 1, me: { slot: 0, hp: 500, doing: 'neutral' }, threats: [{ slot: 1, name: 'John', hp: 500, doing: 'neutral', dx: 100, dz: 0 }], items: [], action: 'wait', source: 'student' }),
      JSON.stringify({ tick: 2, me: { slot: 0, hp: 500, doing: 'neutral' }, threats: [{ slot: 1, name: 'John', hp: 475, doing: 'staggered', dx: 100, dz: 0 }], items: [], action: 'wait', source: 'student', hits: [{ tick: 32, victim: 1, hitter: 0, id: 210, frame: 0, owner: 0, hp: 25, blocked: false, guardBroken: false, move: 'fire_ball', source: 'fire_ball' }] }),
      JSON.stringify({ tick: 3, me: { slot: 0, hp: 500, doing: 'neutral' }, threats: [{ slot: 1, name: 'John', hp: 466, doing: 'burning', dx: 100, dz: 0 }], items: [], action: 'wait', source: 'student', hits: [{ tick: 33, kind: 'burn', victim: 1, hp: 9, move: 'burn' }] }),
      JSON.stringify({ tick: 4, me: { slot: 0, hp: 300, doing: 'neutral' }, threats: [{ slot: 1, name: 'John', hp: 474, doing: 'neutral', dx: 100, dz: 0 }], items: [], action: 'wait', source: 'student', hits: [{ tick: 34, kind: 'heal', victim: 1, hp: 8, src: 'john', move: 'heal', source: 'john' }, { tick: 34, kind: 'halve', victim: 0, hp: 200, move: 'halve' }] }),
    ].join('\n'));
    const drops = { foe: 500 - 474, me: 500 - 300 };
    assert.equal(drops.foe, 25 + 9 - 8, 'foe HP drop equals hit + burn - john heal');
    assert.equal(drops.me, 200, 'own HP drop equals the halve record');
    const out = execFileSync(process.execPath, [fileURLToPath(new URL('./damage-source.mjs', import.meta.url)), dir], { encoding: 'utf8', cwd: fileURLToPath(new URL('../', import.meta.url)) });
    assert.match(out, /halve/, 'damage-source shows halve records without crashing');
    analyzeRun(dir);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

console.log('hit log checks: ok');
