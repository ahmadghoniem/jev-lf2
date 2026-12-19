import { spawnSync, execSync } from 'node:child_process';
import { readFileSync, writeFileSync, appendFileSync, existsSync, readdirSync, mkdirSync } from 'node:fs';
import { arg, has } from '../src/cli.mjs';
import { FIXTURES, checkArms, seriesSpec, readJournal, validGames, checkGame, rendererPin } from '../src/paired.mjs';
import { sameSeries, mergePins, checkStarted } from './series-pins.mjs';
import { VARIANT, NUMBERS } from '../src/state/student.mjs';

const arms = checkArms(JSON.parse(readFileSync(arg('arms'), 'utf8')));
const label = arg('label', 'paired');
const reps = Number(arg('reps', 2));
const seconds = arg('seconds', '300');
mkdirSync('runs', { recursive: true });
const journal = `runs/paired-${label}.jsonl`, specFile = `runs/paired-${label}.series.json`;
const git = (cmd) => { try { return execSync(`git ${cmd}`, { encoding: 'utf8' }).trim(); } catch { return null; } };
const commit = git('rev-parse --short HEAD');
const renderer = rendererPin();
if (!renderer) throw new Error('src/ has uncommitted changes (or no git): commit them before a series (the renderer is pinned)');
const health = async (url) => { try { const r = await fetch(`${url}/health`, { signal: AbortSignal.timeout(5000) }); return r.ok ? await r.json() : null; } catch { return null; } };
const serves = (h, a) => h?.model === a.model && h?.variant === VARIANT && h?.numbers === NUMBERS && (!a.sha256 || h?.sha256 === a.sha256);
const pinnedSpec = existsSync(specFile) ? JSON.parse(readFileSync(specFile, 'utf8')) : null;
for (const a of arms) Object.assign(a, Object.fromEntries(['sha256', 'bf16', 'compile'].map((k) => [k, pinnedSpec?.arms.find((x) => x.name === a.name)?.[k] ?? null])));
const keysOf = (a) => Array.from({ length: reps }, (_, r) => FIXTURES.map(([f, vs]) => `${r + 1}|${f}|${vs}|${a.name}`)).flat();
const doneNow = (s) => {
  const { good, problems } = validGames(readJournal(journal), s);
  return { done: new Set(good.keys()), problems };
};
const { done: doneBefore } = doneNow(seriesSpec({ arms, reps, seconds, commit, renderer }));
const current = arms.find((a) => keysOf(a).some((k) => !doneBefore.has(k)));
if (!current) { console.log(`all ${arms.length * keysOf(arms[0]).length} games are in ${journal}; run paired-report.mjs`); process.exit(0); }
const h0 = await health(current.url);
if (!serves(h0, current) || !h0?.sha256) throw new Error(`${current.name}'s turn: ${current.url} serves ${h0?.model ?? 'nothing'} (${h0?.variant}/${h0?.numbers}, digest ${h0?.sha256 ?? 'none'}), not ${current.model} (${VARIANT}/${NUMBERS}). One student plays at a time: serve ${current.model} alone`);
const other = arms.find((a) => a !== current);
if (other.url && serves(await health(other.url), other)) throw new Error(`${other.name} is also being served at ${other.url}: one student at a time, stop its server first`);
Object.assign(current, { sha256: h0.sha256, bf16: h0.bf16 ?? null, compile: h0.compile ?? null });
let spec = seriesSpec({ arms, reps, seconds, commit, renderer });
const specWhy = checkStarted(spec);
if (specWhy.length) throw new Error(`not a valid series: ${specWhy.join('; ')}`);
if (pinnedSpec) {
  if (!sameSeries(pinnedSpec, spec)) throw new Error(`${specFile} pins other settings (arms, fixtures, reps, seconds or model digests); start a new --label`);
  spec = mergePins(pinnedSpec, spec);
}
writeFileSync(specFile, JSON.stringify(spec, null, 1));

const { done, problems } = doneNow(spec);
for (const p of problems) console.error(`journal ${p.key} (run ${p.run}): ${p.why}; played again`);
const latestRun = () => readdirSync('runs').filter((d) => /^\d{4}-/.test(d)).sort().at(-1);
const node = (script, args, env = {}, timeoutMs = 300000) => {
  const r = spawnSync(process.execPath, [script, ...args], { stdio: 'inherit', env: { ...process.env, ...env }, timeout: timeoutMs, killSignal: 'SIGKILL' });
  return r.error ? -1 : r.status;
};

let n = 0;
console.log(`${current.name} plays its games now (one student at a time); ${other.name} plays after it`);
for (let rep = 1; rep <= reps; rep++) {
  for (const [fighter, vs] of FIXTURES) {
    for (const a of [current]) {
      const key = `${rep}|${fighter}|${vs}|${a.name}`;
      if (done.has(key)) continue;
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
          '--expect-model', a.model, ...(has('video') ? ['--video'] : [])], { STUDENT_URL: a.url }, (Number(seconds) + 240) * 1000);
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
const { done: after } = doneNow(spec);
const mine = keysOf(current).filter((k) => !after.has(k)).length, left = keysOf(other).filter((k) => !after.has(k)).length;
console.log(`\n${n} games played this session; journal ${journal}`);
if (mine) console.log(`${current.name} still has ${mine} games without a good run; run the same command again to retry them.`);
else if (left) console.log(`${current.name} is done. Stop its server, serve ${other.model} at ${other.url}, and run the same command again for ${other.name}'s ${left} games.`);
