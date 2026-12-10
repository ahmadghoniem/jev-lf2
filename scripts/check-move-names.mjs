import assert from 'node:assert/strict';
import { profileFor, framesFor, index } from '../src/lf2data/tables.mjs';
import { MOVE_NAMES, aliasAction, renameMove } from '../src/lf2data/move-names.mjs';
import { label } from '../src/state/options.mjs';
import { nextWindow, linkName } from '../src/lf2data/frames.mjs';
import { offer } from '../src/executor/policies.mjs';

const TEN = ['Henry', 'Woody', 'Davis', 'Louis', 'Firen', 'Freeze', 'Dennis', 'Deep', 'John', 'Rudolf'];
const SCOPE = [...TEN, 'LouisEX'];
const RETIRED_RE = /(?:\b|_)(ball1|DA_action|force_field|biscuit|singlong|jumphit|jump_sword_Da|jump_sword_Uj|c_foot|chase_ball|burn_run|Down_punch|Sword|5_arrow|flute|1000foot|r-catch|r_catch|punch_Fa|\+man|_man|super_punch_Ua|cleg|teleport_Uj|teleport_Dj|fly_crash|disappear|Whirlwind|special_flame|multiple_shot|ninja_stars|blastpush|chasing_blast|energy_blast_2|energy_blast_3|energy_blast_4)\b/;

// A retired-name match counts only when it is not part of a name that is current
// for that fighter. Old names are fighter-specific (move-names.json): energy_blast_2
// is retired for Davis/Dennis but current for Deep, and ninja_stars lives on inside
// Rudolf's current five_ninja_stars. Returns the offending match, or null.
const _currentCache = new Map();
function currentNames(fighter) {
  if (!_currentCache.has(fighter)) {
    const table = fighter.toLowerCase() === 'louisex' ? 'louis' : fighter.toLowerCase();
    const names = new Set(profileFor(fighter).moves.map((m) => m.name));
    for (const group of [MOVE_NAMES.specials[table], MOVE_NAMES.followups[table],
                         MOVE_NAMES.aliases.specials?.[table], MOVE_NAMES.aliases.followups?.[table]]) {
      for (const n of Object.values(group ?? {})) names.add(n);
    }
    _currentCache.set(fighter, [...names].filter(Boolean));
  }
  return _currentCache.get(fighter);
}
function retiredHit(fighter, str) {
  const current = currentNames(fighter);
  const re = new RegExp(RETIRED_RE.source, 'g');
  for (let m; (m = re.exec(str));) {
    const at = m.index + m[0].length - m[1].length;
    const end = at + m[1].length;
    const covered = current.some((n) => {
      let i = -1;
      while ((i = str.indexOf(n, i + 1)) !== -1) if (i <= at && end <= i + n.length) return true;
      return false;
    });
    if (!covered) return m[0];
  }
  return null;
}

// 1. Every fighter's special keys and follow-up (then_*) keys are unique within each fighter and window.
for (const fighter of SCOPE) {
  const profile = profileFor(fighter);
  assert.ok(profile, `missing profile for ${fighter}`);
  const specialKeys = profile.moves.filter((m) => m.category === 'special').map((m) => `special_${label(m)}`);
  assert.equal(new Set(specialKeys).size, specialKeys.length, `${fighter} duplicate special keys: ${specialKeys}`);

  const row = index.find((r) => r.type === 0 && r.character?.toLowerCase() === fighter.toLowerCase());
  const frames = framesFor(row.id);
  for (const fid of Object.keys(frames).map(Number)) {
    const win = nextWindow(frames, fid, 0);
    if (!win) continue;
    const byName = new Map();
    for (const l of win.links) {
      const k = `then_${linkName(frames, l, win.links, fighter)}`;
      // Two keys targeting the exact same destination frame (e.g. Deep j/Uj -> 266) are the same move and deduplicated;
      // two distinct destination frames must never share a then_* key.
      if (byName.has(k)) {
        assert.equal(byName.get(k), l.to, `${fighter} frame ${fid} key collision ${k}: to=${byName.get(k)} vs ${l.to}`);
      } else {
        byName.set(k, l.to);
      }
      assert.ok(!retiredHit(fighter, k), `${fighter} frame ${fid} retired then_* key: ${k}`);
    }
  }
}

// 2. Every renamed special in move-names.json exists on its fighter's rebuilt profile, and no retired name remains.
for (const [fighter, pairs] of Object.entries(MOVE_NAMES.specials)) {
  const profile = profileFor(fighter);
  const names = new Set(profile.moves.filter((m) => m.category === 'special').map((m) => m.name));
  for (const [oldName, newName] of Object.entries(pairs)) {
    assert.ok(names.has(newName), `${fighter} missing renamed special ${newName} (from ${oldName})`);
    assert.ok(!names.has(oldName), `${fighter} still has retired special ${oldName}`);
  }
}
assert.ok(profileFor('Henry').moves.some((m) => m.name === 'dragon_palm'), 'Henry has dragon_palm');
assert.ok(!profileFor('Henry').moves.some((m) => m.name === 'blastpush'), 'Henry retired blastpush');
assert.ok(!profileFor('Louis').moves.some((m) => m.name === 'blastpush'), 'Louis retired blastpush');
assert.ok(profileFor('Louis').moves.some((m) => m.name === 'phoenix_palm'), 'Louis keeps phoenix_palm (the owner, 12-08)');
assert.ok(profileFor('Firen').moves.some((m) => m.name === 'inferno'), 'Firen has inferno');
assert.ok(!profileFor('Firen').moves.some((m) => m.name === 'flame'), 'Firen retired flame');
assert.ok(profileFor('Rudolf').moves.some((m) => m.name === 'five_ninja_stars'), 'Rudolf has five_ninja_stars');
assert.ok(profileFor('Davis').moves.some((m) => m.name === 'energy_ball'), 'Davis has energy_ball');
assert.ok(profileFor('Deep').moves.some((m) => m.name === 'sword_wave'), 'Deep has sword_wave');
assert.ok(profileFor('Dennis').moves.some((m) => m.name === 'chasing_ball'), 'Dennis has chasing_ball');
assert.ok(profileFor('Woody').moves.some((m) => m.name === 'energy_ball'), 'Woody has energy_ball');
assert.ok(profileFor('John').moves.some((m) => m.name === 'energy_blast'), 'John keeps energy_blast');
assert.ok(!profileFor('Davis').moves.some((m) => m.name === 'energy_blast'), 'Davis retired energy_blast');

// 3. Live offer() keys and text for all 10 fighters + LouisEX contain zero retired move names.
const foe = { slot: 11, id: 11, name: 'Davis', x: 180, y: 0, z: 400, dx: 180, dz: 0, dy: 0, gap: 180, zGap: 0, yGap: 0,
  range: 180, side: 'right', infront: true, aligned: true, onScreen: true, facing: 'left', hp: 400, mp: 200, doing: 'neutral', frame: 0, waiting: 0 };
for (const fighter of SCOPE) {
  const row = index.find((r) => r.type === 0 && r.character?.toLowerCase() === fighter.toLowerCase());
  const me = { slot: 0, id: row.id, name: fighter, frame: 0, waiting: 0, x: 0, y: 0, z: 400, facing: 'right', mp: 500, hp: 100, hpMax: 500, team: 10, guard: 0 };
  const arena = { me, threats: [foe.name === fighter ? { ...foe, id: 2, name: 'John' } : foe], allies: [], held: null, items: [], energy: [], ownEnergy: [], walls: [], flying: [], nearest: 180, answerTicks: 3 };
  const opts = offer(arena, profileFor(fighter));
  for (const [k, text] of Object.entries(opts)) {
    assert.ok(!retiredHit(fighter, k), `${fighter} retired key in offer(): ${k}`);
    assert.ok(!retiredHit(fighter, text), `${fighter} retired name in menu text for ${k}: ${text}`);
    if (fighter === 'Louis') {
      assert.ok(!/blastpush/.test(k) && !/blastpush/.test(text), `Louis still mentions blastpush in ${k}`);
    }
  }
}

// 4. Per-fighter alias check (including shared old names like special_ball1 & special_blastpush and Rudolf transforms).
assert.equal(aliasAction('Firen', 'special_ball1'), 'special_fire_ball');
assert.equal(aliasAction('Freeze', 'special_ball1'), 'special_ice_blast');
assert.equal(aliasAction('Davis', 'special_ball1'), 'special_energy_ball');
assert.equal(aliasAction('Dennis', 'special_ball1'), 'special_energy_ball');
assert.equal(aliasAction('Woody', 'special_ball1'), 'special_energy_ball');
assert.equal(aliasAction('John', 'special_DA_action'), 'special_energy_blast');
assert.equal(aliasAction('Henry', 'special_blastpush'), 'special_dragon_palm');
assert.equal(aliasAction('Louis', 'special_blastpush'), 'special_phoenix_palm');
assert.equal(aliasAction('Henry', 'special_5_arrow'), 'special_five_arrows');
assert.equal(aliasAction('Rudolf', 'special_punch_Fa'), 'special_five_ninja_stars');
assert.equal(aliasAction('Firen', 'special_flame'), 'special_inferno');
assert.equal(aliasAction('Davis', 'then_ball2'), 'then_energy_ball_2');
assert.equal(aliasAction('Dennis', 'then_ball34'), 'then_energy_ball_3');
assert.equal(aliasAction('Rudolf', 'special__man'), 'special_shadow_clones');
assert.equal(aliasAction('Rudolf', 'special_jump_sword_Da'), 'special_strike');
assert.equal(aliasAction('Rudolf', 'special_jump_sword'), 'special_leap_attack');
assert.equal(aliasAction('Firen', 'then_ball2'), 'then_fire_ball_2');
assert.equal(aliasAction('Davis', 'special_multiple_shot'), 'special_five_arrows', 'unique old names map fighter-agnostically');
assert.equal(aliasAction('Davis', 'then_singlong'), 'then_dragon_punch');
assert.equal(aliasAction('Woody', 'then_teleport_Uj'), 'then_teleport_to_enemy');
assert.equal(renameMove('Firen', 'burn_run'), 'fire_run');

// Positive and negative controls for the retired-name matcher itself: a retired name
// after _ (or at a boundary) is a hit, unless it sits inside a name current for
// that fighter (five_ninja_stars for Rudolf; energy_blast_2 for Deep).
assert.ok(retiredHit('Henry', 'special_blastpush'), 'retired blastpush after _ must be a hit');
assert.ok(retiredHit('Dennis', 'then_chasing_blast'), 'retired chasing_blast after _ must be a hit');
assert.equal(retiredHit('Rudolf', 'special_five_ninja_stars'), null, 'current five_ninja_stars is not retired');
assert.equal(retiredHit('Deep', 'then_energy_blast_2'), null, 'energy_blast_2 is current for Deep');

// 5. Woody hitGaps preserved on renamed moves.
const woody = profileFor('Woody');
assert.equal(woody.moves.find((m) => m.name === 'flip_kick')?.hitGap, 75);
assert.equal(woody.moves.find((m) => m.name === 'turning_kick')?.hitGap, 214);

console.log('move names, uniqueness, and aliases: ok');
