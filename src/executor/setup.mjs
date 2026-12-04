
import { setTimeout as sleep } from 'node:timers/promises';
import { classPrototype } from '../state/entities.mjs';
import { profileFor } from '../lf2data/tables.mjs';

const READ = `function () {
  const s = this[0];
  if (!s) return null;
  const box = (i) => ({ join: s.join?.[i], fighter: s.Oh?.[i], name: s.Je?.[i]?.e0?.name, group: s.Je?.[i]?.group });
  return JSON.stringify({
    screen: s.J0,
    ready: Array.isArray(s.join),
    mode: s.Zs,
    phase: s.ha,
    boxes: Array.from({ length: 8 }, (_, i) => box(i)),
    countdown: s.Ca,
    computers: s.za,
    picking: s.Wa?.[s.Pa],
    panel: s.Ga,
    difficulty: s.Ie,
    paused: s.pause === 1,
    afterMatch: s._a,
  });
}`;

const JOIN = { open: 0, fighter: 1, team: 2, locked: 3, cpuFighter: 11, cpuTeam: 12, cpuLocked: 13 };
const PANEL = { fight: 0, resetAll: 1 };
const SUMMARY_AT = 144;
export const DIFFICULTY = { easy: 2, normal: 1, difficult: 0, crazy: -1 };

export async function menuState(cdp) {
  const proto = await classPrototype(cdp, 'Sh7E');
  const q = await cdp.send('Runtime.queryObjects', { prototypeObjectId: proto });
  const r = await cdp.send('Runtime.callFunctionOn', {
    objectId: q.result.objects.objectId, returnByValue: true, functionDeclaration: READ,
  });
  const v = r.result?.result?.value;
  return v ? JSON.parse(v) : null;
}

export async function stageWidth(cdp) {
  try {
    const proto = await classPrototype(cdp, 'Sh7E');
    const q = await cdp.send('Runtime.queryObjects', { prototypeObjectId: proto });
    const r = await cdp.send('Runtime.callFunctionOn', { objectId: q.result.objects.objectId,
      returnByValue: true, functionDeclaration: 'function () { return this[0]?.ph ?? null; }' });
    const w = r.result?.result?.value;
    return Number.isFinite(w) && w > 0 ? w : Infinity;
  } catch {
    return Infinity;
  }
}

export async function stageDepth(cdp) {
  try {
    const proto = await classPrototype(cdp, 'Sh7E');
    const q = await cdp.send('Runtime.queryObjects', { prototypeObjectId: proto });
    const r = await cdp.send('Runtime.callFunctionOn', { objectId: q.result.objects.objectId,
      returnByValue: true,
      functionDeclaration: 'function () { const bg = T7ES.ke?.[this[0]?.Le]; return bg ? [bg.hs, bg.ss] : null; }' });
    const [top, bottom] = r.result?.result?.value ?? [];
    return Number.isFinite(top) && Number.isFinite(bottom) ? { top, bottom } : null;
  } catch {
    return null;
  }
}

const same = (a, b) => a?.toLowerCase() === b?.toLowerCase();

export async function setupMatch(cdp, { keys, me, foes, difficulty = 'normal', reload = false, log = () => {} }) {
  if (!profileFor(me)?.moves?.some((m) => m.category === 'special')) {
    throw new Error(`${me} has no special moves and is not played as our fighter`);
  }
  const press = (code) => cdp.key(code, { holdMs: 90 });
  let state;
  const read = async () => (state = await menuState(cdp));

  async function until(what, done, code, { tries = 40, gapMs = 150 } = {}) {
    for (let i = 0; i < tries; i++) {
      await read();
      if (state && done(state)) return state;
      const c = Array.isArray(code) ? code[i % code.length] : code;
      if (c) await press(c);
      await sleep(gapMs);
    }
    throw new Error(`menu setup stuck at: ${what} (state ${JSON.stringify(state)})`);
  }

  const resetAll = async () => {
    try {
      const end = Date.now() + 12000;
      while (Date.now() < end) {
        await read();
        if (!state) return false;
        if (state.screen !== 0 && state.phase === 3) break;
        if (state.screen === 0 && (state.paused || state.afterMatch >= SUMMARY_AT)) { await press('Escape'); await sleep(600); continue; }
        if (state.screen === 0 && state.afterMatch > 0) { await sleep(250); continue; }
        return false;
      }
      if (!(state.screen !== 0 && state.phase === 3)) return false;
      await until('Reset All highlighted', (s) => s.panel === PANEL.resetAll, state.panel > PANEL.resetAll ? keys.up : keys.down, { tries: 8, gapMs: 200 });
      await until('character select', (s) => s.screen === 1 && s.phase === 0 && s.boxes.every((b) => b.join === JOIN.open),
        keys.attack, { tries: 6, gapMs: 600 });
      return true;
    } catch (e) {
      log(`Reset All did not work (${e.message})`);
      return false;
    }
  };
  if (!reload && await resetAll()) {
    log('Reset All -> character select');
  } else {
    log('reload');
    await cdp.send('Page.reload', {});
    await sleep(1500);
    await until('page load', (s) => s.screen === 10, null, { tries: 60, gapMs: 500 });

    log('title -> mode menu -> VS Mode');
    await until('mode menu', (s) => s.ready, keys.attack, { gapMs: 800 });
    await until('VS Mode highlighted', (s) => s.mode === 0, keys.up);
    await until('character select', (s) => s.screen === 1 && s.phase === 0,
      [...Array(5).fill(keys.attack), 'Enter'], { gapMs: 800 });
  }

  log(`join and pick ${me}`);
  const before = state.boxes.map((b) => b.join);
  await until('join', (s) => s.boxes.some((b, i) => b.join === JOIN.fighter && before[i] === JOIN.open), keys.attack);
  const mine = state.boxes.findIndex((b, i) => b.join === JOIN.fighter && before[i] === JOIN.open);
  await until(`fighter ${me}`, (s) => s.boxes[mine].fighter >= 0 && same(s.boxes[mine].name, me), keys.right);
  await until('lock fighter', (s) => s.boxes[mine].join === JOIN.team, keys.attack);
  await until('lock team', (s) => s.boxes[mine].join === JOIN.locked, keys.attack);

  log('wait out the join countdown');
  await until('computer-count prompt', (s) => s.phase === 1, null, { tries: 60, gapMs: 250 });

  log(`${foes.length} computer player(s)`);
  const step = foes.length > state.computers ? keys.right : keys.left;
  await until(`${foes.length} computers`, (s) => s.computers === foes.length, step);
  await until('computer picking', (s) => s.phase === 2 || s.phase === 3, keys.attack);

  for (const foe of foes) {
    const box = state.picking;
    log(`computer: ${foe}`);
    await until(`computer ${foe}`, (s) => s.boxes[box].fighter >= 0 && same(s.boxes[box].name, foe), keys.right);
    await until('lock computer fighter', (s) => s.boxes[box].join === JOIN.cpuTeam, keys.attack);
    await until('lock computer team', (s) => s.boxes[box].join === JOIN.cpuLocked, keys.attack);
  }

  await until('pre-fight panel', (s) => s.phase === 3, null);
  const want = DIFFICULTY[difficulty];
  if (want === undefined) throw new Error(`unknown difficulty ${difficulty}`);
  if (state.difficulty !== want) {
    await until('difficulty row', (s) => s.panel === 4, keys.down);
    await until(`difficulty ${difficulty}`, (s) => s.difficulty === want, keys.left);
  }
  log('Fight!');
  const rows = 6;
  const toFight = (state.panel - PANEL.fight + rows) % rows;
  await until('Fight highlighted', (s) => s.panel === PANEL.fight, toFight > rows / 2 ? keys.down : keys.up);
  await until('match start', (s) => s.screen === 0, keys.attack, { gapMs: 600 });
  return state;
}
