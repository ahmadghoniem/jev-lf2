/**
 * What every script under scripts/ needs: flags, the API key, and run data.
 */

import { existsSync, readFileSync, readdirSync, writeFileSync, unlinkSync, mkdirSync } from 'node:fs';

/** `--name value`, or the fallback when the flag is absent. */
export const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
};

/** Whether a bare `--name` flag was passed. */
export const has = (name) => process.argv.includes(`--${name}`);

/** Loads the API keys from the repo's `.env` unless the environment already has them. */
export function loadApiKey(envFile = new URL('../.env', import.meta.url)) {
  if (!existsSync(envFile)) return;
  const text = readFileSync(envFile, 'utf8');
  for (const name of ['DREX_API_KEY', 'BASETEN_API_KEY', 'FASTINO_API_KEY']) {
    const found = text.match(new RegExp(`^${name}=(.+)$`, 'm'));
    if (found && !process.env[name]) process.env[name] = found[1].trim();
  }
}

/**
 * One script drives the game at a time: every script that presses keys or
 * reloads the page takes `runs/.play.lock` (the pid) and refuses to start,
 * exit 3, while another live process holds it. Only play.mjs used to: a batch
 * stopped from outside left its play.mjs running, and the next batch's
 * menu.mjs walked the menus while it still pressed keys. Released on exit.
 */
export function takeDriveLock(script) {
  const lock = 'runs/.play.lock';
  if (existsSync(lock)) {
    const pid = Number(readFileSync(lock, 'utf8'));
    let alive = false;
    try { process.kill(pid, 0); alive = true; } catch { /* gone */ }
    if (alive && pid !== process.pid) {
      console.error(`${script}: another script (pid ${pid}) is driving the game; stop it first`);
      process.exit(3);
    }
  }
  mkdirSync('runs', { recursive: true });
  writeFileSync(lock, String(process.pid));
  process.on('exit', () => { try { if (Number(readFileSync(lock, 'utf8')) === process.pid) unlinkSync(lock); } catch { /* already gone */ } });
}

/** The newest recorded run under runs/, as a path. */
export function latestRun(dir = 'runs') {
  const id = readdirSync(dir).filter((d) => /^\d{4}-/.test(d) && existsSync(`${dir}/${d}/ticks.jsonl`))
    .sort().at(-1);
  if (!id) throw new Error(`no recorded runs under ${dir}/`);
  return `${dir}/${id}`;
}

/** One parsed row per line; a torn last line from a killed run is skipped. */
export function readJsonl(path) {
  if (!existsSync(path)) return [];
  const rows = [];
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { rows.push(JSON.parse(line)); } catch { /* torn line */ }
  }
  return rows;
}
