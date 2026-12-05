// node scripts/check-one-question.mjs: one question at a time, end to end (CLAUDE.md, the owner 12-05: "so batching
// never comes back"). Fails if the harness can keep more than one question waiting, puts more than one question in an
// ask, or offers a flag for either, or if the server batches asks or compiles more than one row per width.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MAX_IN_FLIGHT } from '../src/executor/loop.mjs';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const loop = read('../src/executor/loop.mjs');
const play = read('../scripts/play.mjs');
const policies = read('../src/executor/policies.mjs');
const server = fs.readFileSync('C:/LF2-Remastered/neon-plan/serve/scripts/vela_server.py', 'utf8');

assert.equal(MAX_IN_FLIGHT, 1, 'MAX_IN_FLIGHT must stay 1');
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
console.log('one question at a time, end to end: ok');
