import assert from 'node:assert/strict';
import { profileFor, framesFor, index } from '../src/lf2data/tables.mjs';
import { MOVE_NAMES, renameMove } from '../src/lf2data/move-names.mjs';
import { readSavedRow } from '../src/lf2data/saved-runs.mjs';
import { label } from '../src/state/options.mjs';
import { nextWindow, linkName } from '../src/lf2data/frames.mjs';
import { offer } from '../src/executor/policies.mjs';

const TEN = ['Henry', 'Woody', 'Davis', 'Louis', 'Firen', 'Freeze', 'Dennis', 'Deep', 'John', 'Rudolf'];
const SCOPE = [...TEN, 'LouisEX'];
const RETIRED_RE = /(?:\b|_)(ball1|DA_action|force_field|biscuit|singlong|jumphit|jump_sword_Da|jump_sword_Uj|c_foot|chase_ball|burn_run|Down_punch|Sword|5_arrow|flute|1000foot|r-catch|r_catch|punch_Fa|\+man|_man|super_punch_Ua|cleg|teleport_Uj|teleport_Dj|fly_crash|disappear|Whirlwind|special_flame|multiple_shot|ninja_stars|blastpush|chasing_blast|energy_blast_2|energy_blast_3|energy_blast_4)\b/;

// A retired-name match counts only when it is not part of a name that is current
// for that fighter. Old names are fighter-specific (move-names.json): energy_blast_2
// is retired for Davis, Dennis, and Deep, and ninja_stars lives on inside
// Rudolf's current five_ninja_stars. Returns the offending match, or null.
const _currentCache = new Map();
function currentNames(fighter) {
  if (!_currentCache.has(fighter)) {
    const table = fighter.toLowerCase() === 'louisex' ? 'louis' : fighter.toLowerCase();
    const names = new Set(profileFor(fighter).moves.map((m) => m.name));
    for (const group of [MOVE_NAMES.specials[table], MOVE_NAMES.followups[table],
                         {}]) {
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
    // One option per move: no two keys from one frame into the same frame (the owner, 12-18 "agreed", L2).
    const opened = win.links.map((l) => `${l.frame}>${l.to}`);
    assert.equal(new Set(opened).size, opened.length, `${fighter} frame ${fid} offers one move under two keys: ${win.links.map((l) => `${l.key}@${l.frame}>${l.to}`)}`);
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
assert.equal(readSavedRow({ action: 'special_ball1' }, 'Firen').action, 'special_fire_ball');
assert.equal(readSavedRow({ action: 'special_ball1' }, 'Freeze').action, 'special_ice_blast');
assert.equal(readSavedRow({ action: 'special_ball1' }, 'Davis').action, 'special_energy_ball');
assert.equal(readSavedRow({ action: 'special_ball1' }, 'Dennis').action, 'special_energy_ball');
assert.equal(readSavedRow({ action: 'special_ball1' }, 'Woody').action, 'special_energy_ball');
assert.equal(readSavedRow({ action: 'special_DA_action' }, 'John').action, 'special_energy_blast');
assert.equal(readSavedRow({ action: 'special_blastpush' }, 'Henry').action, 'special_dragon_palm');
assert.equal(readSavedRow({ action: 'special_blastpush' }, 'Louis').action, 'special_phoenix_palm');
assert.equal(readSavedRow({ action: 'special_5_arrow' }, 'Henry').action, 'special_five_arrows');
assert.equal(readSavedRow({ action: 'special_punch_Fa' }, 'Rudolf').action, 'special_five_ninja_stars');
assert.equal(readSavedRow({ action: 'special_flame' }, 'Firen').action, 'special_inferno');
assert.equal(readSavedRow({ action: 'then_ball2' }, 'Davis').action, 'then_energy_ball_2');
assert.equal(readSavedRow({ action: 'then_ball34' }, 'Dennis').action, 'then_energy_ball_3');
assert.equal(readSavedRow({ action: 'special__man' }, 'Rudolf').action, 'special_shadow_clones');
assert.equal(readSavedRow({ action: 'special_jump_sword_Da' }, 'Rudolf').action, 'special_strike');
assert.equal(readSavedRow({ action: 'special_jump_sword' }, 'Rudolf').action, 'special_leap_attack');
assert.equal(readSavedRow({ action: 'then_ball2' }, 'Firen').action, 'then_fire_ball_2');
assert.equal(readSavedRow({ action: 'special_multiple_shot' }, 'Davis').action, 'special_five_arrows', 'unique old names map fighter-agnostically');
assert.equal(readSavedRow({ action: 'then_singlong' }, 'Davis').action, 'then_dragon_punch');
assert.equal(readSavedRow({ action: 'then_teleport_Uj' }, 'Woody').action, 'then_teleport_to_enemy');
assert.equal(renameMove('Firen', 'burn_run'), 'fire_run');

// Positive and negative controls for the retired-name matcher itself: a retired name
// after _ (or at a boundary) is a hit, unless it sits inside a name current for
// that fighter (five_ninja_stars for Rudolf; energy_blast for John).
assert.ok(retiredHit('Henry', 'special_blastpush'), 'retired blastpush after _ must be a hit');
assert.ok(retiredHit('Dennis', 'then_chasing_blast'), 'retired chasing_blast after _ must be a hit');
assert.equal(retiredHit('Rudolf', 'special_five_ninja_stars'), null, 'current five_ninja_stars is not retired');
assert.ok(retiredHit('Deep', 'then_energy_blast_2'), 'Deep energy_blast_2 is retired');
assert.equal(readSavedRow({ action: 'then_energy_blast_2' }, 'Deep').action, 'then_sword_wave_2');
assert.equal(readSavedRow({ action: 'special_energy_blast' }, 'John').action, 'special_energy_blast');
const saved = readSavedRow({ action: 'special_blastpush', criteria: { action: { special_blastpush: 'old' } }, answers: { action: { choice: 'special_blastpush', probabilities: { special_blastpush: 0.4, special_dragon_palm: 0.6 } } }, withheld: [{ option: 'special_blastpush' }] }, 'Henry');
assert.equal(saved.action, 'special_dragon_palm');
assert.deepEqual(Object.keys(saved.criteria.action), ['special_dragon_palm']);
assert.equal(saved.answers.action.probabilities.special_dragon_palm, 1);
assert.equal(saved.answers.action.choice, 'special_dragon_palm');
assert.equal(saved.withheld[0].option, 'special_dragon_palm');

// 5. Woody hitGaps preserved on renamed moves.
const woody = profileFor('Woody');
assert.equal(woody.moves.find((m) => m.name === 'flip_kick')?.hitGap, 75);
assert.equal(woody.moves.find((m) => m.name === 'turning_kick')?.hitGap, 214);

console.log('move names, uniqueness, and aliases: ok');
