
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { arg } from '../src/cli.mjs';

const fighter = arg('fighter', 'Henry');
const vs = arg('vs', 'Rudolf');
if (String(vs).split(',').some((name) => name.trim().toLowerCase() === fighter.toLowerCase())) {
  throw new Error('A fighter cannot face itself');
}
const games = Number(arg('games', 3));
const difficulty = arg('difficulty', 'difficult');
const seconds = arg('seconds', '300');
const policy = arg('policy', 'student');
const passthroughAt = process.argv.indexOf('--');
const passthrough = passthroughAt === -1 ? [] : process.argv.slice(passthroughAt + 1);

const node = (script, args) => spawnSync(process.execPath, [script, ...args], { stdio: 'inherit' }).status;
const latestRun = () => readdirSync('runs').filter((d) => /^\d{4}-/.test(d)).sort().at(-1);

const played = [];
for (let i = 1; i <= games; i++) {
  console.log(`\n=== game ${i} of ${games}: ${fighter} v ${vs}`);
  if (node('scripts/menu.mjs', ['--setup', '--fighter', fighter, '--vs', vs, '--difficulty', difficulty]) !== 0) {
    console.error('setup failed; stopping');
    break;
  }
  const before = latestRun();
  const status = node('scripts/play.mjs', ['--name', fighter, '--policy', policy, '--seconds', seconds, ...passthrough]);
  const after = latestRun();
  if (after !== before) played.push(after);
  if (status !== 0) { console.error(`play.mjs exited with ${status}; stopping`); break; }
}
console.log(`\nruns: ${played.join(' ') || 'none'}`);
