/**
 * A live decision panel drawn over the game.
 *
 * The game's own interface is DOM rather than canvas, so the overlay is DOM too
 * and lands in the same layer instead of fighting the renderer. What it draws
 * is the part of a decision that a recording cannot show you while it happens:
 * which options were on the table, how close the second choice was, and whether
 * the action on screen came from Jev or from the reflex layer overruling it.
 *
 * The page-side half lives in `overlay.page.js` so its CSS and markup can be
 * edited as code. The page answers each update with two things: whether the
 * game is paused, and any notes typed into the pause box since the last one.
 */

import { readFileSync } from 'node:fs';
import { classPrototype } from '../state/entities.mjs';
import { framesFor, index } from '../lf2data/tables.mjs';
import { label, plainName } from '../state/options.mjs';
import { ballNow } from '../state/enemykit.mjs';
import { findSpecial } from './actions.mjs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const PAGE = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'overlay.page.js'), 'utf8');

/**
 * Canonical LF2 names for specials whose `.dat` frame name is an internal
 * shorthand rather than what players call the move. Keyed strictly by move id
 * (`label(move)`), never by fighter name; everything else is derived from move
 * and frame data (`effect`, `becomes`, `form`, `element`, `weaponId`, `homes`).
 */
const MOVE_NAMES = {
  singlong: 'Dragon Punch',
  Down_punch: 'Icicle',
  c_foot: 'Whirlwind Kick',
  cleg: 'Turning Kick',
  fly_crash: 'Tiger Dash',
  super_punch_Ua: 'Flip Kick',
  jumphit: 'Leap Attack',
  many_punch: 'Rapid Punch',
  many_foot: 'Shredding Kick',
  chase_ball: 'Chasing Blast',
  jump_sword_Uj: 'Leap Slash',
  jump_sword_Da: 'Strafe Slash',
  dash_sword: 'Dashing Strafe',
  jump_sword: 'Leap Stab',
  punch_Fa: '5-Star Volley',
  blastpush: 'Dragon Palm',
  '5_arrow': '5-Arrow Volley',
  flute: 'Sonata of Death',
  biscuit: 'Energy Disk',
  '1000foot': 'Thunder Kick',
  air_push: 'Phoenix Palm',
  up_spear: 'Rising Spear',
  bat: 'Bat Swarm',
};

const ACTION_NAMES = {
  turn_into_held: 'Transform',
  punch_held: 'Grip Punch',
  throw_backward: 'Throw Back',
};

const titleCase = (s) => String(s || '')
  .split(/[\s_-]+/)
  .filter(Boolean)
  .map((w) => w[0].toUpperCase() + w.slice(1))
  .join(' ');

/** Human-readable LF2 move name for an action key, derived from move data where possible. */
export function friendlyMoveName(action, profile = null) {
  if (!action) return '';
  if (ACTION_NAMES[action]) return ACTION_NAMES[action];
  if (!action.startsWith('special_')) return titleCase(action);

  const id = action.slice('special_'.length);
  const move = profile ? findSpecial(profile, action) : null;
  if (MOVE_NAMES[id]) return MOVE_NAMES[id];

  if (move) {
    if (move.becomes === 'armour_off') return 'Armor Break';
    if (move.becomes === 'last_caught') return 'Transform';
    if (move.effect === 'heal_self') return 'Heal Self';
    if (move.effect === 'heal_ally') return 'Heal Ally';
    if (move.effect === 'teleport_to_enemy') return 'Teleport';
    if (move.effect === 'teleport_to_ally') return 'Ally Teleport';
    if (move.effect === 'invisible') return 'Invisibility';
    if (move.effect === 'clone') return 'Clone';
    if (move.effect === 'grab') return 'Whirlwind Throw';
    if (move.effect === 'lift') return 'Demon Flute';
    if (move.effect === 'weapon') {
      const row = index.find((r) => r.id === move.weaponId);
      return row ? titleCase(plainName(row.file)) : 'Summon Weapon';
    }
    if (move.form === 'shield' || move.shield) return 'Energy Shield';
    if (move.form === 'whirlwind') return move.element === 'ice' ? 'Ice Whirlwind' : 'Whirlwind';
    if (move.form === 'burst') return 'Explosion';
    if (move.form === 'charge') return move.element === 'fire' ? 'Blaze Run' : 'Charge';
    if (move.form === 'stream') return move.element === 'fire' ? 'Blaze' : 'Energy Cannon';
    if (id === 'ball1' || id === 'ball' || id === 'blast' || id.startsWith('DA_action') || id.startsWith('standing_')) {
      if (move.element === 'fire') return 'Fire Ball';
      if (move.element === 'ice') return 'Ice Ball';
      if (move.homes) return 'Homing Blast';
      if (move.clash === 'all') return 'Palm Blast';
      if (move.kind === 'utility') return 'Blessing';
      if ((move.mp ?? 0) >= 100 || id === 'blast' || id.startsWith('DA_action')) return 'Energy Blast';
      return 'Energy Ball';
    }
    if (move.kind === 'melee' && move.held) return 'Power Charge';
    if (id === 'punch_Fj') return 'Dash Punch';
    if (id === 'punch_Da') return 'Heavy Punch';
  }

  const stripped = id.replace(/_(Fa|Fj|Ua|Uj|Da|Dj|ja)$/, '').replace(/^_+/, '');
  return MOVE_NAMES[stripped] ?? titleCase(stripped || id);
}

/** Display-name table for every special on `profile`, plus any extra action keys offered this tick. */
export function moveNamesFor(profile, actions = []) {
  const out = {};
  for (const m of profile?.moves ?? []) {
    if (m.category === 'special') {
      const key = `special_${label(m)}`;
      out[key] = friendlyMoveName(key, profile);
    }
  }
  for (const a of actions) {
    if (a && !(a in out)) out[a] = friendlyMoveName(a, profile);
  }
  return out;
}

const TOP_SPECIAL_EFFECTS = new Set(['transform', 'clone', 'invisible', 'lift', 'heal_self', 'heal_ally']);

/**
 * Signature top-tier specials for the subtle final-key glow, derived strictly
 * from `build/_profiles.json` move fields (never fighter names).
 */
export function isTopTierSpecial(action, profile = null) {
  if (action === 'turn_into_held') return true;
  const move = profile && action?.startsWith('special_') ? findSpecial(profile, action) : null;
  if (!move || move.category !== 'special') return false;
  const effDmg = Math.max(move.damage ?? 0, move.totalDamage ?? 0);
  return (move.mp ?? 0) >= 200
    || (move.hpCost ?? 0) > 0
    || effDmg >= 115
    || move.form === 'burst'
    || move.form === 'whirlwind'
    || TOP_SPECIAL_EFFECTS.has(move.effect);
}

/** Human-readable LF2 name for an incoming flying weapon or cast projectile. */
export function friendlyThreatName(item) {
  if (!item) return null;
  if (!item.energy) {
    const plain = plainName(item.name).replace(/^[A-Za-z]+'s\s+/, '');
    return titleCase(plain);
  }
  const frames = framesFor(item.id);
  const chain = [];
  if (frames) {
    if (item.frame != null && frames[item.frame]) {
      for (let id = item.frame, seen = new Set(); frames[id] && !seen.has(id) && seen.size < 40;) {
        seen.add(id);
        const f = frames[id];
        if ((f.itr ?? []).length) chain.push(f);
        if (typeof f.next !== 'number' || f.next === 0 || f.next >= 999) break;
        id = Math.abs(f.next);
      }
    } else {
      for (const f of Object.values(frames)) if ((f.itr ?? []).length) chain.push(f);
    }
  }
  if (chain.length) {
    const states = new Set(chain.map((f) => f.state));
    const effects = new Set(chain.flatMap((f) => (f.itr ?? []).map((it) => it.effect)));
    const kinds = new Set(chain.flatMap((f) => (f.itr ?? []).map((it) => it.kind)));
    const isIce = effects.has(3) || effects.has(30);
    const isFire = effects.has(2) || effects.has(20) || effects.has(21) || effects.has(22);
    if (kinds.has(15) || kinds.has(16)) return isIce ? 'Ice Whirlwind' : 'Whirlwind';
    if (states.has(15) && isIce) return 'Icicle';
    if (states.has(18)) return 'Flame';
    if (states.has(3005)) return 'Shockwave';
    if (states.has(3006)) {
      const tail = (item.name ?? '').replace(/^[a-z]+_/, '');
      if (MOVE_NAMES[tail]) return MOVE_NAMES[tail];
      if (tail.startsWith('arrow')) return 'Super Arrow';
      return 'Piercing Blast';
    }
    if (states.has(3000)) {
      if (isFire) return 'Fire Ball';
      if (isIce) return 'Ice Ball';
      if (/_chase/.test(item.name ?? '')) return 'Chasing Blast';
      return 'Energy Ball';
    }
  }
  const byClass = ballNow(item);
  if (byClass) return titleCase(byClass.replace(/^an?\s+/i, ''));
  return titleCase(plainName(item.name).replace(/^[a-z]+_/, ''));
}

export function createOverlay(cdp, { enabled = true, minIntervalMs = 100 } = {}) {
  let installed = false;
  let last = 0;

  return {
    get enabled() { return enabled; },

    async install() {
      if (!enabled) return false;
      await cdp.evaluate(PAGE);
      // The pause flag lives on the game's one `Sh7E` instance, which nothing
      // on `window` reaches; give the page a reference so the note box can
      // follow it. Without it the panel still draws and the box never opens.
      try {
        const proto = await classPrototype(cdp, 'Sh7E');
        const q = await cdp.send('Runtime.queryObjects', { prototypeObjectId: proto });
        await cdp.send('Runtime.callFunctionOn', { objectId: q.result.objects.objectId,
          functionDeclaration: 'function () { window.__jevGameRef = this[0]; }' });
      } catch { /* no pause notes this run */ }
      installed = true;
      return true;
    },

    /**
     * Throttled, because the loop runs at 30 Hz and the eye does not. A new
     * decision passes `force` so it is never the update that gets dropped.
     */
    async update(data, { force = false } = {}) {
      if (!installed) return null;
      const now = Date.now();
      if (!force && now - last < minIntervalMs) return null;
      last = now;
      try {
        return await cdp.evaluate(`window.__jev && window.__jev(${JSON.stringify(data)})`) ?? null;
      } catch {
        // A reload or a scene change can take the panel with it; the next
        // install puts it back. Never let drawing break the fight.
        installed = false;
        return null;
      }
    },

    async remove() {
      if (!installed) return;
      await cdp.evaluate("document.getElementById('jev-overlay')?.remove();"
        + "document.getElementById('jev-overlay-style')?.remove();"
        + " document.getElementById('jev-keys')?.remove();"
        + ' window.__jevNoteCleanup?.();'
        + 'delete window.__jev; delete window.__jevGameRef;');
      installed = false;
    },
  };
}
