/**
 * The part 2 game test (council lf2-s10, Seat C's design, adopted): paired CRAZY games, the challenger and a baseline
 * on the same fixtures. A fixed ring (Henry, Rudolf, John, Woody, Deep, Davis, Dennis, Freeze, Louis, Firen), each
 * fighter against the one 1 and 3 places ahead (wrapping): 20 fixtures, each fighter twice. Repeated `--reps` times
 * (2: 40 pairs, 80 games, the owner's "60 80 games"). Arms alternate which plays first in blocks of 5 fixtures. Each arm has its own student
 * server (two at once fit the laptop GPU), so no model switches mid-run; every game checks the served model and copy
 * (play.mjs --expect-model, fails closed). A journal records each finished game, so a restart picks up where it left.
 *
 *   node scripts/paired-series.mjs --arms arms.json --label p2-final [--reps 3] [--seconds 300]
 * arms.json: [{"name": "challenger", "url": "http://127.0.0.1:8090", "model": "r8-plain-shown-bf16", "variant": "calc",
 *              "numbers": "shown"}, {"name": "r7Y", "url": "http://127.0.0.1:8091", "model": "r7Y-bf16",
 *              "variant": "calc", "numbers": "legacy", "baseline": true}]
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, appendFileSync, existsSync, readdirSync, mkdirSync } from 'node:fs';
import { arg } from '../src/cli.mjs';

const RING = ['Henry', 'Rudolf', 'John', 'Woody', 'Deep', 'Davis', 'Dennis', 'Freeze', 'Louis', 'Firen'];
const FIXTURES = RING.flatMap((f, i) => [[f, RING[(i + 1) % RING.length]], [f, RING[(i + 3) % RING.length]]]);
const arms = JSON.parse(readFileSync(arg('arms'), 'utf8'));
const label = arg('label', 'paired');
const reps = Number(arg('reps', 2));
const seconds = arg('seconds', '300');
mkdirSync('runs', { recursive: true });
const journal = `runs/paired-${label}.jsonl`;
// A line cut short by a crash is skipped, so its game is played again.
const parse = (l) => { try { return JSON.parse(l); } catch { return null; } };
const done = new Set(existsSync(journal) ? readFileSync(journal, 'utf8').split('\n').filter(Boolean).map(parse).filter(Boolean).map((r) => r.key) : []);
const latestRun = () => readdirSync('runs').filter((d) => /^\d{4}-/.test(d)).sort().at(-1);
// Every child has a time limit, so a hung menu or game cannot stall the night.
const node = (script, args, env = {}, timeoutMs = 300000) => {
  const r = spawnSync(process.execPath, [script, ...args], { stdio: 'inherit', env: { ...process.env, ...env }, timeout: timeoutMs, killSignal: 'SIGKILL' });
  return r.error ? -1 : r.status;
};
// A finished game: play exited 0 and the run's manifest names how the game ended.
const finished = (run) => { try { return ['won', 'lost', 'time'].includes(JSON.parse(readFileSync(`runs/${run}/manifest.json`, 'utf8')).loop?.outcome); } catch { return false; } };

const health = async (url) => { try { const r = await fetch(`${url}/health`, { signal: AbortSignal.timeout(5000) }); return r.ok ? await r.json() : null; } catch { return null; } };
for (const a of arms) {
  const h = await health(a.url);
  if (h?.model !== a.model) throw new Error(`${a.name}: ${a.url} serves ${h?.model ?? 'nothing'}, not ${a.model}`);
}

let n = 0;
for (let rep = 1; rep <= reps; rep++) {
  for (const [i, [fighter, vs]] of FIXTURES.entries()) {
    const order = Math.floor((i + (rep - 1) * FIXTURES.length) / 5) % 2 === 0 ? arms : [...arms].reverse();
    for (const a of order) {
      const key = `${rep}|${fighter}|${vs}|${a.name}`;
      if (done.has(key)) continue;
      if (existsSync('runs/STOP')) { console.error('runs/STOP found; stopping'); process.exit(2); }
      // A server that went down stops the series instead of journalling a string of failures.
      const h = await health(a.url);
      if (h?.model !== a.model) { console.error(`${a.name}: ${a.url} serves ${h?.model ?? 'nothing'}, not ${a.model}; stopping`); process.exit(1); }
      n++;
      console.log(`\n=== ${label} rep ${rep}, ${fighter} v ${vs}, ${a.name} (${a.model})`);
      let run = null, status = null;
      for (let attempt = 1; attempt <= 3 && !run; attempt++) {
        if (node('scripts/menu.mjs', ['--setup', '--fighter', fighter, '--vs', vs, '--difficulty', 'crazy'], {}, 180000) !== 0) { console.error(`setup failed (try ${attempt})`); continue; }
        const before = latestRun();
        status = node('scripts/play.mjs', ['--name', fighter, '--policy', 'drex', '--seconds', seconds, '--label', `${label}-${a.name}`,
          '--in-flight', '1', '--expect-model', a.model, ...(a.baseline ? ['--baseline', a.model] : [])],
        { STUDENT_URL: a.url, STUDENT_VARIANT: a.variant, STUDENT_NUMBERS: a.numbers, DREX_PROVIDER: 'local' }, (Number(seconds) + 240) * 1000);
        const after = latestRun();
        if (after !== before && status === 0 && finished(after)) run = after;
        else console.error(`no finished run (try ${attempt}, play exit ${status}, run ${after !== before ? after : 'none'})`);
      }
      // A game that never recorded is journalled under another key, so a restart plays it again.
      appendFileSync(journal, JSON.stringify({ key: run ? key : `${key}#failed`, rep, fighter, vs, arm: a.name, model: a.model, run, status, at: new Date().toISOString() }) + '\n');
    }
  }
}
console.log(`\n${n} games played this session; journal ${journal}`);
