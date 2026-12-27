// Ten recorded crazy games on the harness fixes of 12-26 evening and night (the owner, 12-27: "yes"), same matchups as ten-games-1226.mjs.
// node scratch/ten-games-1227.mjs [--limit N] [--hibernate]; resumes from its journal; runs/STOP stops it.
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, openSync, readFileSync, readdirSync, statSync, statfsSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { arg, has } from '../src/cli.mjs';

const LABEL = 't9-fixed-1227', MODEL = 't9-step360-bf16', URL8 = 'http://127.0.0.1:8090', HOURS = 2;
const JOURNAL = `runs/overnight-${LABEL}.jsonl`;
const fixtures = [['Firen', 'Davis'], ['Dennis', 'Rudolf'], ['Woody', 'Louis'], ['Firen', 'Henry'], ['Louis', 'Firen'],
  ['Deep', 'Woody'], ['Dennis', 'John'], ['Davis', 'Freeze'], ['Rudolf', 'Dennis'], ['John', 'Deep']];

const log = (m) => { const s = `${new Date().toLocaleTimeString('en-GB')} ${m}`; console.log(s); appendFileSync(`runs/overnight-${LABEL}.log`, s + '\n'); };
const sh = (exe, args, timeout = 60000) => spawnSync(exe, args, { encoding: 'utf8', timeout });
const ps = (c) => sh('powershell', ['-NoProfile', '-Command', c]).stdout ?? '';
const out = openSync(`runs/overnight-${LABEL}.out`, 'a');
const node = (script, args, timeout) => {
  const r = spawnSync(process.execPath, [script, ...args], { stdio: ['ignore', out, out], timeout, killSignal: 'SIGKILL', env: { ...process.env, STUDENT_URL: URL8 } });
  return r.error ? -1 : r.status;
};
const health = async () => { try { return await (await fetch(`${URL8}/health`, { signal: AbortSignal.timeout(5000) })).json(); } catch { return null; } };
const killServer = () => ps("Get-CimInstance Win32_Process -Filter \"Name='python.exe'\" | ? { $_.CommandLine -match 'vela_server.py' } | % { Stop-Process -Id $_.ProcessId -Force }");
const killOrphans = () => ps("Get-CimInstance Win32_Process -Filter \"Name='ffmpeg.exe'\" | ? { $_.CommandLine -match 'game.mkv' } | % { Stop-Process -Id $_.ProcessId -Force }");
async function ensureServer() {
  if ((await health())?.model === MODEL) return true;
  killServer();
  log('starting the model server');
  const so = openSync(`runs/overnight-${LABEL}-server.log`, 'a');
  spawn(`${process.cwd()}/training/serve/.venv/Scripts/python.exe`, ['-I', 'scripts/vela_server.py', '--model', `${process.cwd()}/training/train/models/${MODEL}`, '--port', '8090'],
    { cwd: 'training/serve', detached: true, stdio: ['ignore', so, so], windowsHide: true }).unref();
  for (let i = 0; i < 180; i++) { await sleep(5000); if ((await health())?.model === MODEL) return true; }
  return false;
}
const latest = () => readdirSync('runs').filter((d) => /^\d{4}-/.test(d)).sort().at(-1);
const check = (id, me, vs) => {
  const m = JSON.parse(readFileSync(`runs/${id}/manifest.json`, 'utf8'));
  const why = [];
  if (m.valid && !m.valid.valid) why.push(`invalid: ${m.valid.reasons}`);
  if (m.character !== me || m.vs !== vs) why.push(`played ${m.character} v ${m.vs}`);
  if (m.difficulty !== 'crazy') why.push(m.difficulty);
  if (m.student?.model !== MODEL || !m.counts.answers) why.push('no model answers');
  const v = `runs/${id}/game.mkv`;
  if (!existsSync(v) || statSync(v).size < 200000) why.push('no video');
  const cov = [m.video?.coveredAtStart?.covered ?? 0, m.video?.coveredAtEnd?.covered ?? 0];
  if (Math.max(...cov) > 2) why.push(`window covered ${cov}`); else if (Math.max(...cov)) log(`${id}: ${cov} of 12 points covered at start, end (kept)`);
  return { why: why.join('; '), m };
};

const doneKeys = () => new Set(existsSync(JOURNAL) ? readFileSync(JOURNAL, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse).filter((r) => r.run).map((r) => r.key) : []);
const t0 = Date.now(), limit = Number(arg('limit', 90));
let played = 0, failedRow = 0, why = 'all fixtures tried';
for (const pass of [1, 2]) {
  if (why !== 'all fixtures tried') break;
  for (const [me, vs] of fixtures) {
    const key = `${me}|${vs}`;
    if (doneKeys().has(key)) continue;
    if (played >= limit) { why = 'limit reached'; break; }
    if (existsSync('runs/STOP')) { why = 'runs/STOP found'; break; }
    if (Date.now() - t0 > HOURS * 3600e3) { why = `${HOURS} h passed`; break; }
    const disk = statfsSync('C:/'); if (disk.bavail * disk.bsize < 10e9) { why = 'under 10 GB free'; break; }
    if (failedRow >= 4) { why = '4 fixtures failed in a row'; break; }
    let run = null; const tried = [];
    for (let t = 1; t <= 3 && !run; t++) {
      if (!await ensureServer()) { log('model server did not start'); continue; }
      if (t === 3) { log('restarting the game'); sh('taskkill', ['//F', '//IM', 'lf2.exe'].map((x) => x.replace('//', '/'))); await sleep(4000); }
      if (node('scripts/launch-game.mjs', [], 60000) !== 0) { log('game did not launch'); continue; }
      if (node('scripts/menu.mjs', ['--setup', '--fighter', me, '--vs', vs, '--difficulty', 'crazy', ...(t > 1 ? ['--reload'] : [])], 180000) !== 0) { log(`${key}: menu setup failed (try ${t})`); continue; }
      const before = latest();
      const status = node('scripts/play.mjs', ['--name', me, '--policy', 'student', '--seconds', '300', '--label', LABEL, '--expect-model', MODEL, '--video'], 540000);
      const id = latest();
      if (id === before) { log(`${key}: no run (exit ${status}, try ${t})`); killOrphans(); continue; }
      let c; try { c = check(id, me, vs); } catch (e) { c = { why: `no manifest (${e.message})` }; }
      if (status !== 0) c.why = `exit ${status}; ${c.why}`;
      if (c.why) { log(`${key}: ${id} not kept: ${c.why}`); tried.push(id); killOrphans(); continue; }
      run = id; log(`${key}: ${id} ${c.m.loop.outcome}, ${Math.round(c.m.durationMs / 1000)} s`);
    }
    appendFileSync(JOURNAL, JSON.stringify({ key, run, tried, at: new Date().toISOString() }) + '\n');
    played++; failedRow = run ? 0 : failedRow + 1;
  }
}
log(`finished: ${why}; ${doneKeys().size} of 90 games saved`);
if (has('hibernate')) {
  killServer(); sh('taskkill', ['/IM', 'lf2.exe']); await sleep(5000); sh('taskkill', ['/F', '/IM', 'lf2.exe']);
  log('model server and game closed; hibernating');
  await sleep(20000);
  const h = sh('C:/Windows/System32/shutdown.exe', ['/h']); if (h.status !== 0) log(`hibernate failed: ${h.stderr || h.stdout}`);
}
