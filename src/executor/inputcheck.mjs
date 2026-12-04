
import { fighters } from '../state/entities.mjs';
import { F } from '../state/fields.mjs';
import { framesFor } from '../lf2data/tables.mjs';

const ACTIONABLE_MAX_FRAME = 15;

export async function proveInput({ cdp, pool, name, keys, gateOnly = false }) {
  const wanted = name.toLowerCase();
  const me = async () => fighters(await pool.read()).find((f) => f.name?.toLowerCase() === wanted);

  const start = await me();
  if (!start) throw new Error(`${name} is not in play — start a match with that fighter first`);

  const frames = framesFor(start.id);
  if (!frames) throw new Error(`no frame data for ${name} (data id ${start.id}) — rebuild build/`);
  const attacking = (f) => frames[f[F.frame]]?.state === 3;

  const delta = (s, field) => s.at(-1)[field] - s[0][field];

  const ready = async (timeoutMs = 6000) => {
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
      const f = await me();
      if (f && f[F.frame] <= ACTIONABLE_MAX_FRAME) return f;
    }
    return null;
  };

  const check = async ({ name: label, slot, holdMs, gate = false, pass, detail }) => {
    const before = await ready();
    if (!before) {
      return { name: label, gate, status: 'inconclusive',
        detail: 'never became actionable — down the whole window' };
    }
    const samples = [];
    const sampling = (async () => {
      const until = Date.now() + holdMs + 400;
      while (Date.now() < until) {
        const f = await me();
        if (f) samples.push(f);
      }
    })();
    await cdp.key(keys[slot], { holdMs });
    await sampling;
    const s = [before, ...samples];
    return { name: label, gate, status: pass(s) ? 'pass' : 'fail', detail: detail(s) };
  };

  const attack = () => check({ name: 'attack', slot: 'attack', holdMs: 400, gate: true,
    pass: (s) => s.some(attacking),
    detail: (s) => `frames ${[...new Set(s.map((f) => f[F.frame]))].join(',')}` });

  if (gateOnly) {
    const gate = await attack();
    if (gate.status === 'pass') return [gate];
    return [...(await proveInput({ cdp, pool, name, keys })).filter((r) => !r.gate), gate];
  }

  return [
    await check({ name: 'walk left', slot: 'left', holdMs: 600,
      pass: (s) => delta(s, 'x') < -10, detail: (s) => `x moved ${delta(s, 'x').toFixed(0)}` }),
    await check({ name: 'walk right', slot: 'right', holdMs: 600,
      pass: (s) => delta(s, 'x') > 10, detail: (s) => `x moved ${delta(s, 'x').toFixed(0)}` }),
    await check({ name: 'jump', slot: 'jump', holdMs: 250,
      pass: (s) => Math.min(...s.map((f) => f.y)) < -5,
      detail: (s) => `peak height ${Math.min(...s.map((f) => f.y)).toFixed(0)}` }),
    await attack(),
    await check({ name: 'defend', slot: 'defend', holdMs: 400,
      pass: (s) => s.some((f) => f[F.frame] !== start[F.frame]),
      detail: (s) => `frames ${[...new Set(s.map((f) => f[F.frame]))].join(',')}` }),
  ];
}

export function reportProbe(results, log = console.log) {
  log('\n  check        result          detail');
  for (const r of results) {
    log(`  ${r.name.padEnd(12)} ${r.status.toUpperCase().padEnd(14)} ${r.detail}`);
  }
}
