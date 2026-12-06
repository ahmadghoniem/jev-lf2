
import { connect } from '../src/cdp/client.mjs';
import { openEntityPool } from '../src/state/entities.mjs';
import { startMatch, living } from '../src/executor/match.mjs';
import { arg, has, takeDriveLock } from '../src/cli.mjs';
import { setupMatch, menuState, DIFFICULTY } from '../src/executor/setup.mjs';
import { readBindings } from '../src/executor/keyboard.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const fighterLine = (f) => `${f.name} ${f.hp}/${f.hpMax}${f.human ? ' (human)' : ''}`;

async function fresh(pool) {
  const alive = await living(pool);
  const me = alive.find((f) => f.human);
  if (!me || me.hp !== me.hpMax) return null;
  const foe = alive.find((f) => f !== me && f.hp === f.hpMax);
  return foe ? [me, foe] : null;
}

async function inProgress(pool) {
  const alive = await living(pool);
  const me = alive.find((f) => f.human);
  if (!me) return null;
  const foe = alive.find((f) => f !== me);
  return foe ? [me, foe] : null;
}

if (has('setup')) {
  const fighter = String(arg('fighter', 'Henry')).toLowerCase();
  const opponents = String(arg('vs', 'Rudolf')).split(',').map((name) => name.trim().toLowerCase());
  if (opponents.includes(fighter)) throw new Error('A fighter cannot face itself');
}

takeDriveLock('menu.mjs');
const cdp = await connect();

const same = (a, b) => a?.toLowerCase() === b?.toLowerCase();
const sameMatch = (alive, me, foes) => {
  const ours = alive.find((f) => f.human);
  const theirs = alive.filter((f) => !f.human).map((f) => f.name.toLowerCase());
  return ours?.name.toLowerCase() === me.toLowerCase()
    && foes.every((f) => theirs.includes(f.toLowerCase()));
};

if (has('setup')) {
  const me = arg('fighter', 'Henry');
  const foes = String(arg('vs', 'Rudolf')).split(',').map((s) => s.trim()).filter(Boolean);
  const difficulty = arg('difficulty', 'normal');
  const menu = await menuState(cdp).catch(() => null);
  const lineup = (menu?.boxes ?? []).filter((b) => b.join === 3 || b.join === 13);
  const wanted = lineup.length === 1 + foes.length
    && same(lineup.find((b) => b.join === 3)?.name, me)
    && foes.every((f) => lineup.some((b) => b.join === 13 && same(b.name, f)));
  if (menu?.difficulty !== DIFFICULTY[difficulty]) console.log(`setup: difficulty is not ${difficulty}; walking the menus`);
  else if (!wanted) console.log(`setup: the menu line-up is ${lineup.map((b) => b.name).join(' v ') || 'unknown'}; walking the menus`);
  else if (!has('reload')) {
    try {
      const pool = await openEntityPool(cdp);
      const started = await startMatch(cdp, pool, { tries: 4 });
      if (started && sameMatch(started, me, foes)) {
        console.log(`fresh match (restarted): ${started.map(fighterLine).join(', ')}`);
        process.exit(0);
      }
      console.log('setup: restart did not give that match; walking the menus');
    } catch (e) {
      console.log(`setup: restart failed (${e.message}); walking the menus`);
    }
  }
  await setupMatch(cdp, {
    keys: await readBindings(cdp), me, foes, difficulty, reload: has('reload'),
    log: (m) => console.log(`setup: ${m}`),
  });
  const pool = await openEntityPool(cdp);
  let alive = [];
  for (let i = 0; i < 20 && alive.length < 1 + foes.length; i++) { await sleep(250); alive = await living(pool); }
  if (!sameMatch(alive, me, foes)) {
    console.error(`set up the wrong match: ${alive.map(fighterLine).join(', ')}`);
    process.exit(1);
  }
  console.log(`fresh match: ${alive.map(fighterLine).join(', ')}`);
  process.exit(0);
}

const pool = await openEntityPool(cdp);

const already = await fresh(pool);
if (already) {
  console.log(`fresh match already running: ${already.map((f) => f.name).join(' vs ')}`);
  process.exit(0);
}

const running = await inProgress(pool);
if (running && !has('force')) {
  console.error(`a round is already under way: ${running.map(fighterLine).join(', ')}`);
  console.error('  refusing to spend attack presses on a live fight; pass --force to start over');
  process.exit(2);
}

const started = await startMatch(cdp, pool);

if (!started) {
  const seen = (await living(pool)).map(fighterLine);
  console.error('could not reach a fresh match');
  if (seen.length) console.error(`  fighters in pool: ${seen.join(', ')}`);
  console.error('  from the title screen, or to change fighters, re-run with --setup');
  process.exit(1);
}

console.log(`fresh match: ${started.map((f) => f.name).join(', ')}`);
process.exit(0);
