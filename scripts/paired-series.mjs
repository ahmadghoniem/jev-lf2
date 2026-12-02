/**
 * The paired game test (council lf2-s10, Seat C's design; lf2-s11 fixes, housekeeping-1202.md C2): two shown students
 * on the same CRAZY fixtures (src/paired.mjs: a ring of 20 fixtures, each fighter twice), repeated `--reps` times (2: 40
 * pairs, 80 games). Each fixture is played in both arm orders across two reps. Each arm has its own student server, so
 * no model switches mid-run; every game checks the served model (play.mjs --expect-model, fails closed).
 *
 * The series is pinned on its first start (runs/paired-<label>.series.json: arms and models, fixtures, reps, seconds,
 * difficulty, commit); a restart with other settings is refused. A journal records each finished game; on a restart
 * every journalled game is checked against its own manifest (finished, the arm's model, the fixture, one key per run),
 * and a game that fails the check is played again.
 *
 *   node scripts/paired-series.mjs --arms arms.json --label touchup [--reps 2] [--seconds 300]
 * arms.json: [{"name": "challenger", "url": "http://127.0.0.1:8090", "model": "<folder>"},
 *             {"name": "control", "url": "http://127.0.0.1:8091", "model": "r8-plain-shown-bf16"}]
 */
import { spawnSync, execSync } from 'node:child_process';
import { readFileSync, writeFileSync, appendFileSync, existsSync, readdirSync, mkdirSync } from 'node:fs';
import { arg } from '../src/cli.mjs';
import { FIXTURES, armOrder, checkArms, seriesSpec, sameSpec, checkSpec, readJournal, validGames, checkGame, rendererPin } from '../src/paired.mjs';
import { VARIANT, NUMBERS } from '../src/state/student.mjs';

const arms = checkArms(JSON.parse(readFileSync(arg('arms'), 'utf8')));
const label = arg('label', 'paired');
const reps = Number(arg('reps', 2));
const seconds = arg('seconds', '300');
mkdirSync('runs', { recursive: true });
const journal = `runs/paired-${label}.jsonl`, specFile = `runs/paired-${label}.series.json`;
const git = (cmd) => { try { return execSync(`git ${cmd}`, { encoding: 'utf8' }).trim(); } catch { return null; } };
const commit = git('rev-parse --short HEAD');
// The renderer is the harness's src/ as committed: a modified tree is refused, so every game's ask is the pinned one.
const renderer = rendererPin();
if (!renderer) throw new Error('src/ has uncommitted changes (or no git): commit them before a series (the renderer is pinned)');
const health = async (url) => { try { const r = await fetch(`${url}/health`, { signal: AbortSignal.timeout(5000) }); return r.ok ? await r.json() : null; } catch { return null; } };
// The arm's model, its content digest and the harness's one copy, from /health (lf2-s11; muse B9: names alone pinned nothing).
const serves = (h, a) => h?.model === a.model && h?.variant === VARIANT && h?.numbers === NUMBERS && (!a.sha256 || h?.sha256 === a.sha256);
for (const a of arms) {
  const h = await health(a.url);
  if (!serves(h, a) || !h?.sha256) throw new Error(`${a.name}: ${a.url} serves ${h?.model ?? 'nothing'} (${h?.variant}/${h?.numbers}, digest ${h?.sha256 ?? 'none'}), not ${a.model} (${VARIANT}/${NUMBERS})`);
  a.sha256 = h.sha256; a.bf16 = h.bf16 ?? null; a.compile = h.compile ?? null;
}
const spec = seriesSpec({ arms, reps, seconds, commit, renderer });
const specWhy = checkSpec(spec);
if (specWhy.length) throw new Error(`not a valid series: ${specWhy.join('; ')}`);
if (existsSync(specFile)) {
  const pinned = JSON.parse(readFileSync(specFile, 'utf8'));
  if (!sameSpec(pinned, spec)) throw new Error(`${specFile} pins other settings (arms, fixtures, reps, seconds); start a new --label`);
} else writeFileSync(specFile, JSON.stringify(spec, null, 1));

const { good, problems } = validGames(readJournal(journal), spec);
for (const p of problems) console.error(`journal ${p.key} (run ${p.run}): ${p.why}; played again`);
const done = new Set(good.keys());
const latestRun = () => readdirSync('runs').filter((d) => /^\d{4}-/.test(d)).sort().at(-1);
// Every child has a time limit, so a hung menu or game cannot stall the night.
const node = (script, args, env = {}, timeoutMs = 300000) => {
  const r = spawnSync(process.execPath, [script, ...args], { stdio: 'inherit', env: { ...process.env, ...env }, timeout: timeoutMs, killSignal: 'SIGKILL' });
  return r.error ? -1 : r.status;
};

let n = 0;
for (let rep = 1; rep <= reps; rep++) {
  for (const [i, [fighter, vs]] of FIXTURES.entries()) {
    for (const a of armOrder(arms, i, rep)) {
      const key = `${rep}|${fighter}|${vs}|${a.name}`;
      if (done.has(key)) continue;
      if (existsSync('runs/STOP')) { console.error('runs/STOP found; stopping'); process.exit(2); }
      // A server that went down stops the series instead of journalling a string of failures.
      const h = await health(a.url);
      if (!serves(h, a)) { console.error(`${a.name}: ${a.url} serves ${h?.model ?? 'nothing'}, not ${a.model}; stopping`); process.exit(1); }
      n++;
      console.log(`\n=== ${label} rep ${rep}, ${fighter} v ${vs}, ${a.name} (${a.model})`);
      let run = null, status = null;
      const tried = [];   // every attempt's run, journalled with a failed game so its notes are read too (sol's review)
      for (let attempt = 1; attempt <= 3 && !run; attempt++) {
        if (node('scripts/menu.mjs', ['--setup', '--fighter', fighter, '--vs', vs, '--difficulty', 'crazy'], {}, 180000) !== 0) { console.error(`setup failed (try ${attempt})`); continue; }
        const before = latestRun();
        status = node('scripts/play.mjs', ['--name', fighter, '--policy', 'drex', '--seconds', seconds, '--label', `${label}-${a.name}`,
          '--in-flight', '1', '--expect-model', a.model], { STUDENT_URL: a.url, DREX_PROVIDER: 'local' }, (Number(seconds) + 240) * 1000);
        const after = latestRun();
        // The run is checked as the report will check it before it is journalled as done (muse B11).
        const why = after === before ? 'no new run' : status !== 0 ? `play exit ${status}` : checkGame({ key, rep, fighter, vs, arm: a.name, run: after }, spec);
        if (after !== before) tried.push(after);
        if (!why) run = after;
        else console.error(`no good run (try ${attempt}: ${why})`);
      }
      // A game that never recorded is journalled under another key, so a restart plays it again.
      appendFileSync(journal, JSON.stringify({ key: run ? key : `${key}#failed`, rep, fighter, vs, arm: a.name, model: a.model, run, status,
        tried: tried.filter((r) => r !== run), at: new Date().toISOString() }) + '\n');
    }
  }
}
console.log(`\n${n} games played this session; journal ${journal}`);
