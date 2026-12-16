// Step 4 menu-text cuts: every option states what the move does with this
// moment's numbers (description, distance, ticks, MP), and nothing else.
// Verdicts and duplicates were removed where they are written
// (src/state/options.mjs, src/state/enemykit.mjs), so this check builds
// synthetic menus straight from the move data: no runs/ needed.
import assert from 'node:assert/strict';
import { buildOptions, fallFacts, fallOptions } from '../src/state/options.mjs';
import { buildAsk } from '../src/executor/policies.mjs';
import { offer } from '../src/executor/policies.mjs';
import { profileFor } from '../src/lf2data/tables.mjs';
import { semanticState } from '../src/state/arena.mjs';
import { enemyMoves } from '../src/state/enemykit.mjs';

// Verdict or duplicate sentences that must not appear in any option.
const FORBIDDEN = {
  hit_outcome: /On the enemy as it is now|knocks it down|dizzies it|only staggers it|Its hits add up|Its hits stagger a fresh enemy/,
  cant_act: /The enemy can't act for|\(enemy open \d+ more\)|in the dance of pain/,
  arrival_dup: /Arrives \d+ ticks after the keys/,
  ordinary: /This is this fighter's ordinary attack/,
  no_walkin: /with no walk in or lining up first/,
  grab_seq: /Holding it you then punch|or throw it \(/,
  ground_only: /it works only on the ground/,
  line_gap_dup: /\(\d+ off\)|The enemy is \d+ off your line\./,
  steer_howto: /steering onto its line|It breaks off quickly to reset the distance|until it is back on screen/,
  already_stop: /Already at its stop distance/,
  so_clause: /so from there|so there |so it can move, block and hit back/,
  nothing_coming: /Nothing is coming at you right now/,
  broken_guard: /blocking does nothing while your guard is broken/,
  jump_conclusion: /where your shot reaches it|a punch or kick that starts after that misses|outside its punch reach|already past punching range|out of its reach|land turned toward it and ready|The enemy is down\. Jump back/,
  roll_verdict: /Nothing can hit you during the tumble|until then you can be hit|You cannot attack or block until it finishes|through each other/,
  need_clause: /so it needs no lining up|needs no lining up/,
  early_band: /if it hits within its first \d+ ticks out|in its first \d+ ticks out, then/,
  punch_conclusion: /sends it back|before your punch lands|is over before the ball arrives/,
  band_dump: /Damage (drops|changes) with distance|nothing past that/,
  land_count: /with all \d+ shots.*landing|landing at most/,
  old_volley: /repeats it for as long as the MP lasts|keeps it going|hit only/,
  mp_echo: /MP you have \d/,
  away_echo: /; the enemy is \d+ away/,
  short_echo: /You are \d+ short/,
  frozen_verdict: /does not hit a frozen enemy|The enemy is frozen already/,
  about_number: /\babout \d/,
  flip_invuln: /where nothing can hit you|Nothing can hit you while you roll|Nothing can hit you during the tumble|You can be hit while you roll|until then you can be hit|You cannot attack or block until it finishes|can be hit for \d+ ticks|avoids that landing charge|inside punching range|flying at you included/,
  roll_invuln: /Nothing can hit you while you roll|You can be hit while you roll|flying at you included/,
  follow_height: /above the \d+ this round's strike reaches/,
};

const hits = Object.fromEntries(Object.keys(FORBIDDEN).map((k) => [k, 0]));
const examples = {};
let options = 0, emptyOpts = 0, chars = 0;

const snap = (name, text) => {
  options++;
  chars += name.length + text.length;
  assert.ok(text.trim().length > 0, `empty option ${name}`);
  for (const [rule, re] of Object.entries(FORBIDDEN)) {
    if (re.test(text)) {
      hits[rule]++;
      examples[rule] ??= `${name}: ${text}`;
    }
  }
};

const base = { mp: 300, hp: 400, hpMax: 500, hasTarget: true, aligned: true, depth: 0, answerTicks: 10 };
const situations = [
  {},
  { nearest: 40 },
  { nearest: 400, depth: 40 },
  { enemyDoing: 'staggered', vulnerable: true, windowLeft: 20, pain: { left: 20, gone: 8 } },
  { enemyDoing: 'falling', enemyAirTicks: 5, enemyLandTicks: 12 },
  { enemyDoing: 'frozen' },
  { nearest: 200, depth: 40 },
];
const IDS = { Henry: 4, Woody: 10, Davis: 11, Louis: 6, Firen: 7, Freeze: 8, Dennis: 9, Deep: 1, John: 2, Rudolf: 5 };
for (const [name, id] of Object.entries(IDS)) {
  const profile = profileFor(name);
  for (const extra of situations) {
    const gap = extra.nearest ?? 150;
    for (const [k, v] of Object.entries(buildOptions({ profile, myId: id, ...base, nearest: gap, ...extra }))) snap(`${name}@${gap} ${k}`, v);
  }
  // Punch-back numbers without conclusions.
  const told = buildOptions({ profile, myId: id, ...base, nearest: 200,
    ballBack: { eta: 14, reason: 'yield', inTime: true, hit: 2 } });
  if ('punch' in told) {
    assert.match(told.punch, /It hits in \d+ ticks; the ball arrives in \d+\./, `${name} punch prints both ETAs`);
    snap(`${name} punch-back punch`, told.punch);
  }
}

// The owner's descriptions are wired in, with this moment's numbers.
const firen = buildOptions({ profile: profileFor('Firen'), myId: 7, nearest: 60, mp: 300, ...base });
assert.match(firen.special_explosion, /Set off a blast around you once: it hits anyone within 93 around you, 37 off line\./);
assert.match(firen.special_inferno ?? buildOptions({ profile: profileFor('Firen'), myId: 7, nearest: 150, mp: 500, ...base }).special_inferno,
  /Pour fire out in front of you, reaching 173/);
assert.match(buildOptions({ profile: profileFor('Firen'), myId: 7, nearest: 150, mp: 500, ...base }).special_fire_run,
  /Charge forward on fire, hitting anything in your way and leaving fire on the ground behind you\./);
assert.match(buildOptions({ profile: profileFor('Freeze'), myId: 8, nearest: 100, mp: 300, ...base }).special_whirlwind,
  /Raise a whirlwind that drifts 195 forward, pulling in and lifting anyone it touches, then hitting and freezing them\. It reaches 75 behind/);
const d7 = 'casts a force field in front that reflects most balls back, stops the rest, and hurts anyone who walks into it (40, knocks down unblocked)';
const john = buildOptions({ profile: profileFor('John'), myId: 2, nearest: 50, mp: 500, hp: 200, ...base });
assert.ok(john.special_energy_shield.includes(`Cast ${d7.slice('casts '.length)}`), 'John menu keeps the ruled shield wording');
assert.match(john.special_heal_self, /Heals up to 100 HP over 100 ticks; once started, a hit does not stop it\./);
assert.ok(!('special_heal_other' in john), 'the heal orb is a teammate move: not on the one-on-one menu (12-15)');
assert.ok(!john.special_heal_self.includes('grow back'), 'no dark-HP clause past the retired fact');
assert.ok(enemyMoves({ id: 2, name: 'John' }).some((l) => l.includes(d7)), 'John kit keeps the ruled shield wording');
assert.match(buildOptions({ profile: profileFor('Rudolf'), myId: 5, nearest: 50, mp: 500, hp: 200, ...base }).special_shadow_clones,
  /2 copies.*10 HP each/);
assert.match(buildOptions({ profile: profileFor('Louis'), myId: 6, nearest: 15, mp: 500, hp: 200, ...base }).special_whirlwind_throw,
  /65 if you are close, 50 from a spin/);
assert.match(buildOptions({ profile: profileFor('Henry'), myId: 4, nearest: 100, mp: 500, ...base }).special_sonata_of_the_death,
  /loses 20 HP when it lands/);
assert.match(buildOptions({ profile: profileFor('Louis'), myId: 6, nearest: 200, mp: 500, hp: 100, ...base }).special_transform,
  /It only works below 150 HP\./);

// The ruled volley sentence, with this volley's numbers.
for (const [name, key] of [['Davis', 'special_energy_ball'], ['Henry', 'special_five_arrows'], ['Rudolf', 'special_five_ninja_stars']]) {
  const text = buildOptions({ profile: profileFor(name), myId: IDS[name], nearest: 150, mp: 500, ...base })[key] ?? '';
  assert.match(text, /Pressing Attack again while it fires adds a round: .* more shots? of .* for \d+ MP, taking \d+ ticks\./,
    `${name} volley uses the ruled sentence`);
  snap(`${name} ${key}`, text);
}

// Retired fall facts live in the options as raw Fall numbers.
const woodyDizzy = buildOptions({ profile: profileFor('Woody'), myId: 10, nearest: 60, mp: 500, ...base,
  enemyDoing: 'dizzy', vulnerable: true, windowLeft: 20, pain: { left: 20, gone: 8 } });
assert.match(woodyDizzy.punch, /Fall 70\./);
assert.doesNotMatch(woodyDizzy.punch, /super punch|knocks it down|dizzies/);

// MP costs print once; costs the model cannot check are not echoed.
const davis = buildOptions({ profile: profileFor('Davis'), myId: 11, nearest: 150, mp: 300, ...base });
assert.match(davis.special_dragon_punch, /MP cost 225\./);
assert.doesNotMatch(davis.special_dragon_punch, /MP you have/);

// The lying note is a plain label; the hittable timer lives in state.
const { setMenuFiltersOff } = await import('../src/state/options.mjs');
setMenuFiltersOff(['targetDown']);
const lyingOpts = buildOptions({ profile: profileFor('Davis'), myId: 11, nearest: 60, mp: 300, ...base, targetDown: true, enemyDoing: 'knocked_down' });
setMenuFiltersOff([]);
assert.ok('punch' in lyingOpts, 'filter off keeps attacks on the menu against a downed enemy');
// The owner, 12-17 (F16): no note on the option; the state says the enemy is down and when it can be hit.
assert.doesNotMatch(lyingOpts.punch, /lying on the ground|in the air\.|cannot be hit right now/);
assert.doesNotMatch(lyingOpts.punch, /can be hit again/);

// Instructions are one fixed sentence; off-screen lives on the threat row.
const foe = (x, z, over = {}) => ({ slot: 1, name: 'John', x, z, facing: 'left', hp: 500, frame: 0,
  dx: x, dz: z, gap: Math.abs(x), zGap: Math.abs(z), range: Math.hypot(x, z),
  side: x >= 0 ? 'right' : 'left', infront: true, aligned: Math.abs(z) <= 13, doing: 'none', ...over });
const me = { id: 11, name: 'Davis', frame: 0, x: 0, z: 0, y: 0, facing: 'right', mp: 300, hp: 400, hpMax: 500 };
const arenaAt = (t) => ({ me, threats: [t], items: [], held: null, flying: [], allies: [], walls: [], nearest: Math.abs(t.x), answerTicks: 3 });
const ask = buildAsk({ arena: arenaAt(foe(120, 40)), options: offer(arenaAt(foe(120, 40)), profileFor('Davis')), profile: profileFor('Davis'), audience: 'student' });
assert.strictEqual(ask.questions.action.instructions, 'Choose what to do next in this fight.');
const offScreen = semanticState({ arena: arenaAt(foe(5000, 0, { onScreen: false })), profile: profileFor('Davis') });
assert.strictEqual(offScreen.threats[0].on_screen, false);
const onScreen = semanticState({ arena: arenaAt(foe(120, 0)), profile: profileFor('Davis') });
assert.ok(!('on_screen' in onScreen.threats[0]), 'on_screen appears only when off screen');
const henry = profileFor('Henry');
const offCameraInBowRange = { ...arenaAt(foe(420, 0, { onScreen: false })), me: { ...me, id: 4, name: 'Henry' } };
assert.ok(henry.basicAttack.range >= 420);
assert.equal(semanticState({ arena: offCameraInBowRange, profile: henry }).threats[0].on_screen, false);
const cameraOptions = offer(offCameraInBowRange, henry);
assert.equal(cameraOptions.close_distance, 'Walk toward the enemy.');
assert.ok('close_in' in cameraOptions, 'camera text leaves previous close-in eligibility in bow range');

for (const [rule, n] of Object.entries(hits)) {
  assert.equal(n, 0, `forbidden text ${rule} still appears: ${examples[rule]}`);
}
console.log(JSON.stringify({ options, avgChars: +(chars / options).toFixed(1), avgTokensDiv4: +(chars / options / 4).toFixed(1) }, null, 2));
console.log('menu-cuts checks: ok');
