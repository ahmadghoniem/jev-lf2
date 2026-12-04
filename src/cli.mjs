
import { existsSync, readFileSync, readdirSync, writeFileSync, unlinkSync, mkdirSync } from 'node:fs';

export const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
};

export const has = (name) => process.argv.includes(`--${name}`);

export function loadApiKey(envFile = new URL('../.env', import.meta.url)) {
  if (!existsSync(envFile)) return;
  const text = readFileSync(envFile, 'utf8');
  for (const name of ['DREX_API_KEY']) {
    const found = text.match(new RegExp(`^${name}=(.+)$`, 'm'));
    if (found && !process.env[name]) process.env[name] = found[1].trim();
  }
}

export function takeDriveLock(script) {
  const lock = 'runs/.play.lock';
  if (existsSync(lock)) {
    const pid = Number(readFileSync(lock, 'utf8'));
    let alive = false;
    try { process.kill(pid, 0); alive = true; } catch {   }
    if (alive && pid !== process.pid) {
      console.error(`${script}: another script (pid ${pid}) is driving the game; stop it first`);
      process.exit(3);
    }
  }
  mkdirSync('runs', { recursive: true });
  writeFileSync(lock, String(process.pid));
  process.on('exit', () => { try { if (Number(readFileSync(lock, 'utf8')) === process.pid) unlinkSync(lock); } catch {   } });
}

export function latestRun(dir = 'runs') {
  const id = readdirSync(dir).filter((d) => /^\d{4}-/.test(d) && existsSync(`${dir}/${d}/ticks.jsonl`))
    .sort().at(-1);
  if (!id) throw new Error(`no recorded runs under ${dir}/`);
  return `${dir}/${id}`;
}

export function readJsonl(path) {
  if (!existsSync(path)) return [];
  const rows = [];
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { rows.push(JSON.parse(line)); } catch {   }
  }
  return rows;
}
