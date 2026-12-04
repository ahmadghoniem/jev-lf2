
import { connect } from '../src/cdp/client.mjs';
import { openEntityPool, fighters } from '../src/state/entities.mjs';
import { openRun } from '../src/telemetry/log.mjs';
import { arg } from '../src/cli.mjs';

const seconds = Number(arg('seconds', 60));
const hz = Number(arg('hz', 30));
const label = arg('label', 'com-baseline');

const cdp = await connect();
const pool = await openEntityPool(cdp);

process.stdout.write('waiting for fighters');
let live = [];
while (fighters(live).length < 2) {
  live = await pool.read();
  process.stdout.write('.');
  await sleep(500);
}
console.log(` ${fighters(live).length} in play: ${fighters(live).map((f) => f.name).join(', ')}`);

const run = openRun({
  meta: { label, purpose: 'baseline + field calibration', seconds, hz,
          fighters: fighters(live).map((f) => ({ slot: f.slot, name: f.name })) },
});

const latencies = [];
const track = new Map();
const until = Date.now() + seconds * 1000;
let tick = 0;

while (Date.now() < until) {
  const t0 = performance.now();
  const entities = await pool.read();
  latencies.push(performance.now() - t0);

  const fs = fighters(entities);
  run.tick({
    tick: tick++,
    fighters: fs,
    others: entities.filter((e) => e.type !== 0)
      .map((e) => ({ slot: e.slot, name: e.name, type: e.type, x: e.x, y: e.y, z: e.z })),
  });

  for (const f of fs) observe(f);
  if (hz) await sleep(Math.max(0, 1000 / hz - (performance.now() - t0)));
}

function observe(f) {
  for (const [k, v] of Object.entries(f)) {
    if (typeof v !== 'number') continue;
    const id = `${f.slot}.${k}`;
    let s = track.get(id);
    if (!s) track.set(id, (s = { name: f.name, field: k, min: v, max: v, first: v, rises: 0, falls: 0 }));
    if (s.last !== undefined) {
      if (v > s.last) s.rises++;
      else if (v < s.last) s.falls++;
    }
    s.min = Math.min(s.min, v); s.max = Math.max(s.max, v); s.last = v;
  }
}

const manifest = await run.close({ latencyMs: stats(latencies) });
await cdp.close();

console.log(`\n${tick} ticks in ${seconds}s → ${run.dir}`);
console.log(`pool read: p50 ${stats(latencies).p50} ms, p95 ${stats(latencies).p95} ms, max ${stats(latencies).max} ms`);
console.log(`sustainable tick rate: ~${Math.floor(1000 / stats(latencies).p95)} Hz\n`);

const moved = [...track.values()].filter((s) => s.min !== s.max);
console.log('fields that changed during the run:');
console.log('  fighter        field     min      max     first     last   rises  falls');
for (const s of moved.sort((a, b) => a.field.localeCompare(b.field))) {
  console.log(`  ${s.name.padEnd(12)} ${s.field.padEnd(8)} ${pad(s.min)} ${pad(s.max)} ${pad(s.first)} ${pad(s.last)} ${String(s.rises).padStart(6)} ${String(s.falls).padStart(6)}`);
}
console.log(`\n${[...track.values()].length - moved.length} fields never changed (caps, ids, flags).`);
console.log(`manifest: ${manifest.counts.ticks} tick rows`);

function pad(n) { return String(Math.round(n * 100) / 100).padStart(8); }
function stats(xs) {
  const s = [...xs].sort((a, b) => a - b);
  const at = (q) => Math.round(s[Math.floor(s.length * q)] ?? 0);
  return { n: s.length, p50: at(0.5), p95: at(0.95), max: Math.round(s.at(-1) ?? 0) };
}
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
