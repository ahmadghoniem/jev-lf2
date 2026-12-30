import { fileURLToPath as repoPath } from 'node:url';
const REPO = repoPath(new URL('../', import.meta.url)).split(String.fromCharCode(92)).join('/').replace(/[/]$/, '');
// node scripts/check-one-question.mjs: one question at a time, end to end (CLAUDE.md, the owner 12-05: "so batching
// never comes back"). Fails if the harness can keep more than one question waiting, puts more than one question in an
// ask, or offers a flag for either, or if the server batches asks or compiles more than one row per width.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MAX_IN_FLIGHT, runLoop, supersedeRequest } from '../src/executor/loop.mjs';
import { createClient } from '../src/student/client.mjs';
import { F } from '../src/state/fields.mjs';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const loop = read('../src/executor/loop.mjs');
const play = read('../scripts/play.mjs');
const policies = read('../src/executor/policies.mjs');
const server = fs.readFileSync(`${REPO}/training/serve/scripts/vela_server.py`, 'utf8');

assert.equal(MAX_IN_FLIGHT, 1, 'MAX_IN_FLIGHT must stay 1');
let finish;
const pending = { settled: false, onChange: false };
const inFlight = [pending];
const answer = new Promise((resolve) => { finish = resolve; }).then(() => { pending.settled = true; });
assert.equal(supersedeRequest(inFlight), pending);
assert.equal(inFlight.length, 1, 'superseded request occupies the slot until it settles');
assert.equal(supersedeRequest(inFlight), undefined);
finish();
await answer;
assert.equal(inFlight.filter((r) => !r.settled).length, 0);
assert.match(loop, /const usable = landed\.filter\(\(r\) => !r\.superseded\)/);
assert.doesNotMatch(loop, /inFlight\s*=\s*inFlight\.filter\(\(r\) => r !== dropped\)/);
assert.match(loop, /const inFlightMax = MAX_IN_FLIGHT;/, 'runLoop must not take inFlightMax from its caller');
assert.doesNotMatch(play, /arg\('in-flight'/, 'play.mjs must not offer --in-flight');
assert.match(play, /const inFlightMax = MAX_IN_FLIGHT;/, 'play.mjs records the fixed value');

const qs = policies.match(/function questionSet\([^)]*\) \{([\s\S]*?)\n\}/)?.[1] ?? '';
assert.ok(qs, 'questionSet not found in policies.mjs');
assert.doesNotMatch(qs, /questions\.\w+\s*=/, 'questionSet must build exactly one question (action)');
assert.equal((qs.match(/type: 'choice'/g) ?? []).length, 1, 'questionSet must build exactly one question (action)');

assert.match(server, /max_rows=1\)/, 'Compiled must default to max_rows=1');
assert.doesNotMatch(server, /max_rows=[2-9]/, 'no other row count may be compiled');
assert.doesNotMatch(server, /--max-batch|max_batch|max_wait/, 'the server must not batch asks or offer a flag for it');
assert.match(server, /jobs = \[q\.get\(\)\]\n\s+t0 = time\.perf_counter\(\)/, 'gpu_worker must take one ask at a time');
{
  let finish;
  const client = createClient({ deadlineMs: 1, budget: { take: () => true },
    fetchImpl: () => new Promise((resolve) => { finish = () => resolve({ ok: true, headers: new Headers(),
      text: async () => JSON.stringify({ answers: { action: { choice: 'wait' } } }) }); }) });
  const promise = client.ask({ state: {}, questions: { action: { type: 'choice', instructions: 'Choose', criteria: { wait: 'Wait' } } } });
  let settled = false;
  promise.then(() => { settled = true; });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(settled, false, 'deadline must not release a request while server work remains');
  finish();
  assert.equal(await promise, null, 'a late reply remains a deadline miss');
  const disconnected = createClient({ budget: { take: () => true }, fetchImpl: async () => { throw new Error('disconnected'); } });
  assert.equal(await disconnected.ask({ state: {}, questions: { action: { type: 'choice', instructions: 'Choose',
    criteria: { wait: 'Wait' } } } }), null, 'a lost connection is a miss and the game plays on (the owner, 12-05)');
}
{
  let tick = 0, finishFirst, outstanding = 0, peak = 0;
  const calls = [];
  const realNow = Date.now;
  const base = realNow();
  Date.now = () => base + tick * 33;
  const policy = {
    name: 'student', questions: () => ({}), readyInMs: () => 0,
    decide: () => {
      calls.push(tick); outstanding++; peak = Math.max(peak, outstanding);
      if (calls.length === 1) return new Promise((resolve) => { finishFirst = () => { outstanding--; resolve({ action: 'wait' }); }; });
      outstanding--; return Promise.resolve({ action: 'wait' });
    },
  };
  const pool = { next: async () => {
    tick++;
    return [
      { slot: 0, type: 0, id: 10, name: 'Woody', x: 100, y: 0, z: 300, Ts: 0, waiting: 0,
        qe: 500, je: 500, Ke: 500, As: 0, group: 0, bo: true, Eh: 2, Fh: 2, _h: -1 },
      { slot: 1, type: 0, id: 11, name: 'Davis', x: 400, y: 0, z: 300, Ts: tick >= 3 ? 60 : 0,
        waiting: 0, qe: 500, je: 500, Ke: 500, As: 1, group: 1, _h: -1 },
    ];
  } };
  const kb = { unseen: [], stats: { down: [] }, input: {}, holdsDirection: () => true,
    hold: async () => {}, tap: async () => true, releaseAll: async () => {}, quickDouble: async () => {} };
  let result;
  try {
    result = await runLoop({ cdp: { scopeVars: async () => { throw new Error('offline'); } }, pool, kb, policy,
      name: 'Woody', seconds: 0.6, decideEveryMs: 0, verifyInput: false,
      onTick: ({ tick: current }) => { if (current === 8) finishFirst(); } });
  } finally { Date.now = realNow; }
  assert.equal(result.superseded, 1, 'the fixture must exercise change-triggered supersession');
  assert.equal(peak, 1, `overlapping requests at ticks ${calls}`);
  assert.ok(calls.length > 1 && calls[1] >= 9, `change ask did not wait for settlement: ${calls}`);
}
{
  let tick = 0, finishFirst, outstanding = 0, peak = 0;
  const calls = [];
  const tapped = [];
  const held = [];
  const realNow = Date.now;
  const base = realNow();
  Date.now = () => base + tick * 33;
  const policy = {
    name: 'student', questions: () => ({}), readyInMs: () => 0,
    decide: () => {
      calls.push(tick); outstanding++; peak = Math.max(peak, outstanding);
      if (calls.length === 1) return new Promise((resolve) => { finishFirst = () => { outstanding--; resolve({ action: 'punch' }); }; });
      outstanding--; return Promise.resolve({ action: 'wait' });
    },
  };
  const pool = { next: async () => {
    tick++;
    if (tick === 4) { finishFirst?.(); await Promise.resolve(); }
    return [
      { slot: 0, type: 0, id: 10, name: 'Woody', x: 100, y: 0, z: 300, Ts: 0, waiting: 0,
        qe: 500, je: 500, Ke: 500, As: 0, group: 0, bo: true, Eh: 2, Fh: 2, _h: -1 },
      { slot: 1, type: 0, id: 11, name: 'Davis', x: 400, y: 0, z: 300, Ts: tick >= 4 ? 60 : 0,
        waiting: 0, qe: 500, je: 500, Ke: 500, As: 1, group: 1, _h: -1 },
    ];
  } };
  const kb = { unseen: [], stats: { down: [] }, input: {}, holdsDirection: () => true,
    hold: async (k) => { held.push({ tick, keys: [...k] }); },
    tap: async (k) => { tapped.push({ tick, key: k }); return true; },
    releaseAll: async () => {}, quickDouble: async () => {} };
  let result;
  const rows = [];
  const run = { tick: (row) => rows.push(row), judgement: () => {}, note: () => {}, useSchema: (q) => ({}) };
  try {
    result = await runLoop({ cdp: { scopeVars: async () => { throw new Error('offline'); } }, pool, kb, policy, run,
      name: 'Woody', seconds: 0.35, decideEveryMs: 0, verifyInput: false });
  } finally { Date.now = realNow; }
  assert.equal(peak, 1, 'C1 invalidation must keep MAX_IN_FLIGHT = 1');
  assert.equal(result.droppedDelayed ?? 0, 0, 'a threat change alone invalidates nothing');
  assert.ok(result.answers.used >= 1, 'each settled answer lands in exactly one bucket');
  assert.equal(rows.find((r) => r.tick === 4)?.action, 'punch', 'reply settling on the threat-change tick executes');
}
// The enemy is knocked up, dizzied, or his guard breaks, while Davis's heavy punch runs and its leap can still follow: one more question, asked once (the
// owner, 12-30: "go for it"). Nothing else asks inside the punch, and a punch with no follow-up left asks nothing.
// A falling body that bounces off the floor (185) was not hit again.
for (const [mine, theirs, extra] of [[75, 180, 1], [75, 112, 1], [75, 226, 1], [75, 0, 0], [75, 185, 0], [62, 180, 0]]) {
  let tick = 0;
  const calls = [], realNow = Date.now, base = realNow();
  Date.now = () => base + tick * 33;
  const policy = { name: 'student', questions: () => ({}), readyInMs: () => 0, decide: () => { calls.push(tick); return Promise.resolve({ action: 'wait' }); } };
  const body = (slot, id, name, x, more) => ({ slot, type: 0, id, name, x, y: 0, z: 300, waiting: 0, qe: 500, je: 500, Ke: 500, As: slot, group: slot, _h: -1, ...more });
  // The hit lands on tick 4 and his speed shows on tick 6, as in the game.
  const up = () => (theirs === 185 ? (tick < 6 ? { Ts: 183, y: -20, [F.vy]: 8 } : { Ts: 185, y: 0, [F.vy]: -3.5 }) : theirs !== 180 || tick < 4 ? {} : tick < 6 ? { Ts: 180, y: 0, [F.vy]: 0 } : { Ts: 180, y: -13 * (tick - 5), [F.vy]: -13 + 1.7 * (tick - 6) });
  const pool = { next: async () => { tick++; return [body(0, 11, 'Davis', 100, { Ts: mine, bo: true, Eh: 2, Fh: 2 }), body(1, 10, 'Woody', 140, { Ts: tick >= 6 ? theirs : 0, ...up() })]; } };
  const kb = { unseen: [], stats: { down: [] }, input: {}, holdsDirection: () => true, hold: async () => {}, tap: async () => true, releaseAll: async () => {}, quickDouble: async () => {} };
  try {
    await runLoop({ cdp: { scopeVars: async () => { throw new Error('offline'); } }, pool, kb, policy, name: 'Davis', seconds: 0.35, decideEveryMs: 0, verifyInput: false });
  } finally { Date.now = realNow; }
  // His frame stands still here, so the window counts as asked up to tick 9 only.
  assert.equal(calls.filter((t) => t >= 3 && t <= 9).length, extra, `Davis on frame ${mine}, the enemy turning to ${theirs} at tick 6: asked at ${calls}`);
}
console.log('one question at a time, end to end: ok');
