import { spawnSync, execSync } from 'node:child_process';
import { readFileSync, writeFileSync, appendFileSync, existsSync, readdirSync, mkdirSync } from 'node:fs';
import { arg } from '../src/cli.mjs';
import { FIXTURES, armOrder, checkArms, seriesSpec, sameSpec, checkSpec, readJournal, validGames, checkGame, rendererPin } from '../src/paired.mjs';
import { VARIANT, NUMBERS } from '../src/state/student.mjs';

const arms = checkArms(JSON.parse(readFileSync(arg('arms'), 'utf8')));
const label = arg('label', 'paired');
const reps = Number(arg('reps', 2));
const seconds = arg('seconds', '300');
const only = arg('only', null);
if (only && !arms.some((a) => a.name === only)) throw new Error(`--only ${only}: no such arm`);
mkdirSync('runs', { recursive: true });
const journal = `runs/paired-${label}.jsonl`, specFile = `runs/paired-${label}.series.json`;
const git = (cmd) => { try { return execSync(`git ${cmd}`, { encoding: 'utf8' }).trim(); } catch { return null; } };
const commit = git('rev-parse --short HEAD');
const renderer = rendererPin();
if (!renderer) throw new Error('src/ has uncommitted changes (or no git): commit them before a series (the renderer is pinned)');
const health = async (url) => { try { const r = await fetch(`${url}/health`, { signal: AbortSignal.timeout(5000) }); return r.ok ? await r.json() : null; } catch { return null; } };
const serves = (h, a) => h?.model === a.model && h?.variant === VARIANT && h?.numbers === NUMBERS && (!a.sha256 || h?.sha256 === a.sha256);
const pinnedArms = existsSync(specFile) ? JSON.parse(readFileSync(specFile, 'utf8')).arms : [];
for (const a of arms) {
  const p = pinnedArms.find((x) => x.name === a.name);
  if (only && a.name !== only) {
    if (!p) throw new Error(`--only ${only}: ${a.name} is not pinned yet; start the series with both arms served`);
    a.sha256 = p.sha256; a.bf16 = p.bf16; a.compile = p.compile;
    continue;
  }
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
const node = (script, args, env = {}, timeoutMs = 300000) => {
  const r = spawnSync(process.execPath, [script, ...args], { stdio: 'inherit', env: { ...process.env, ...env }, timeout: timeoutMs, killSignal: 'SIGKILL' });
  return r.error ? -1 : r.status;
};

let n = 0;
for (let rep = 1; rep <= reps; rep++) {
  for (const [i, [fighter, vs]] of FIXTURES.entries()) {
    for (const a of armOrder(arms, i, rep)) {
      const key = `${rep}|${fighter}|${vs}|${a.name}`;
      if (done.has(key) || (only && a.name !== only)) continue;
      if (existsSync('runs/STOP')) { console.error('runs/STOP found; stopping'); process.exit(2); }
      const h = await health(a.url);
      if (!serves(h, a)) { console.error(`${a.name}: ${a.url} serves ${h?.model ?? 'nothing'}, not ${a.model}; stopping`); process.exit(1); }
      n++;
      console.log(`\n=== ${label} rep ${rep}, ${fighter} v ${vs}, ${a.name} (${a.model})`);
      let run = null, status = null;
      const tried = [];
      for (let attempt = 1; attempt <= 3 && !run; attempt++) {
        if (node('scripts/menu.mjs', ['--setup', '--fighter', fighter, '--vs', vs, '--difficulty', 'crazy'], {}, 180000) !== 0) { console.error(`setup failed (try ${attempt})`); continue; }
        const before = latestRun();
        status = node('scripts/play.mjs', ['--name', fighter, '--policy', 'student', '--seconds', seconds, '--label', `${label}-${a.name}`,
          '--in-flight', '1', '--expect-model', a.model], { STUDENT_URL: a.url }, (Number(seconds) + 240) * 1000);
        const after = latestRun();
        const why = after === before ? 'no new run' : status !== 0 ? `play exit ${status}` : checkGame({ key, rep, fighter, vs, arm: a.name, run: after }, spec);
        if (after !== before) tried.push(after);
        if (!why) run = after;
        else console.error(`no good run (try ${attempt}: ${why})`);
      }
      appendFileSync(journal, JSON.stringify({ key: run ? key : `${key}#failed`, rep, fighter, vs, arm: a.name, model: a.model, run, status,
        tried: tried.filter((r) => r !== run), at: new Date().toISOString() }) + '\n');
    }
  }
}
console.log(`\n${n} games played this session; journal ${journal}`);
