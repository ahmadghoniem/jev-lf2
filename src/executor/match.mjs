
import { setTimeout as sleep } from 'node:timers/promises';
import { fighters } from '../state/entities.mjs';
import { readFighter } from '../state/fields.mjs';
import { menuState } from './setup.mjs';

export const living = async (pool) =>
  fighters(await pool.read()).map(readFighter).filter((f) => f.alive);

const SUMMARY_AT = 144;

async function toFightPanel(cdp, { up = 'KeyI', waitMs = 15000 } = {}) {
  const until = Date.now() + waitMs;
  while (Date.now() < until) {
    const s = await menuState(cdp).catch(() => null);
    if (!s) { await sleep(250); continue; }
    if (s.screen !== 0 && s.phase === 3) {
      for (let i = 0; i < 8 && s.panel !== 0; i++) {
        await cdp.key(up, { holdMs: 80 });
        await sleep(200);
        s.panel = (await menuState(cdp)).panel;
      }
      return s.panel === 0;
    }
    if (s.paused) { await cdp.key('Escape', { holdMs: 80 }); await sleep(500); continue; }
    if (s.screen === 0 && s.afterMatch >= SUMMARY_AT) { await cdp.key('Escape', { holdMs: 80 }); await sleep(800); continue; }
    await sleep(250);
  }
  return false;
}

// `force` restarts once even when both fighters are at full HP: a recorded game must begin after its recorder does.
export async function startMatch(cdp, pool, { attack = 'KeyK', tries = 12, gapMs = 1500, force = false } = {}) {
  let restarted = false;
  let escaped = false;
  for (let i = 0; i <= tries; i++) {
    const alive = await living(pool);
    const me = alive.find((f) => f.human);
    const ready = me && me.hp === me.hpMax
      && alive.some((f) => f !== me && f.hp === f.hpMax);
    if (ready && (!force || restarted)) return alive.filter((f) => f.hp === f.hpMax);
    if (i === tries) break;
    if (!restarted && me && alive.some((f) => f !== me)) {
      restarted = true;
      await cdp.key('Escape', { holdMs: 80 });
      await sleep(400);
      await cdp.key('KeyQ', { holdMs: 80 });
      await sleep(800);
      const left = !(await living(pool)).length;
      await cdp.key('Enter', { holdMs: 80 });
      // Once the old round is gone from the read, take the new one as soon as it shows: the CPU does not wait for us.
      for (let ms = 0; ms < gapMs && !(left && (await living(pool)).length > 1); ms += 50) await sleep(50);
      continue;
    }
    if (!escaped) {
      escaped = true;
      if (await toFightPanel(cdp)) {
        await cdp.key('Enter', { holdMs: 80 });
        await sleep(gapMs);
        continue;
      }
    }
    const s = await menuState(cdp).catch(() => null);
    if (s && s.screen !== 0 && s.phase === 3) {
      if (await toFightPanel(cdp, { waitMs: 3000 })) await cdp.key('Enter', { holdMs: 80 });
    } else {
      await cdp.key(attack, { holdMs: 150 });
    }
    await sleep(gapMs);
  }
  return null;
}
