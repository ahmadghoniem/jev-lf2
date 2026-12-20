
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { profileFor, framesFor, idFor } from '../lf2data/tables.mjs';
import { GUARD_BREAK } from '../executor/reflex.mjs';
import { MP_CAP } from '../state/fields.mjs';
import { BODY_HALF } from '../lf2data/frames.mjs';

const DIR = { F: 'forward', U: 'up', D: 'down' };
const KEY = { a: 'A', j: 'J' };

function keysOf(input) {
  if (/^[FUD][aj]$/.test(input)) return `D → ${DIR[input[0]]} → ${KEY[input[1]]}`;
  if (input === 'ja') return 'D → J → A';
  return input.split('+').map((k) => KEY[k] ?? k).join(' + ');
}

function reachOf(m) {
  if (m.kind === 'melee') return `melee, reach ${m.hitReach ?? m.reach}${m.leaps ? `, leaps forward about ${m.travel}` : ''}`;
  if (m.kind === 'utility') return m.effect ? `utility (${m.effect})` : 'utility';
  const bands = m.falloff?.length > 1
    ? `; ${m.falloff.map((b) => `${b.injury} to ${b.to}`).join(', ')}` : '';
  return `shot (projectile)${m.range ? `, flies about ${m.range}` : ', flies until it hits'}${bands}`
    + `${m.homes ? ', chases its target' : ''}${volleyOf(m)}`;
}

function volleyOf(m) {
  const shots = m.volley?.shots;
  if (!shots?.length) return '';
  const first = shots.filter((s) => s.tick === shots[0].tick).length;
  const more = shots.length > first ? `, up to ${shots.length} while A is held (${shots.at(-1).mp} MP in all)` : '';
  return `, ${first} shot${first > 1 ? 's' : ''} at once${more}`;
}

function damageOf(m, name) {
  if (m.hitDamages?.length) return `${m.hitDamages.join(' + ')} (${m.totalDamage ?? m.hitDamages.reduce((a, b) => a + b, 0)} total)`;
  if (m.volley?.shots?.length) return `${m.volley.shots.map((x) => x.damage).join(' + ')} if all shots hit`;
  if (m.effect === 'grab') {
    const f = framesFor(idFor(name));
    const hits = Object.values(f ?? {}).filter((r) => r.state === 9 && r.name?.includes('throw')).flatMap((r) => (r.cpoint ?? []).map((c) => Math.abs(c.injury ?? 0))).filter(Boolean);
    if (hits.length) return `${hits.join(' + ')} (throw frame damage; landing separate)`;
  }
  return m.damage ?? '-';
}

function moveTable(name) {
  const p = profileFor(name);
  if (!p) return `No move data for ${name}.`;
  const seen = new Set();
  const rows = p.moves.filter((m) => !seen.has(m.name) && seen.add(m.name)).map((m) => [
    m.name, keysOf(m.input), reachOf(m), damageOf(m, p.name), m.mp || 0, m.startupTicks ?? '-',
    m.knocksDown ? 'yes' : 'no', m.bdefend ?? '-',
  ].join(' | '));
  const plain = p.basicAttack;
  const note = plain?.kind === 'ranged'
    ? `\n${p.name}'s plain attack (A, named "${plain.name}" in the log) fires a shot; it is not a punch, and it hits from far away.`
    : '';
  return [`### ${p.name}${p.archetype ? ` (${p.archetype})` : ''}`, '',
    '| move (log name) | keys | kind | damage | MP | start-up ticks | knocks down | guard cost |',
    '|---|---|---|---|---|---|---|---|', ...rows.map((r) => `| ${r} |`)].join('\n') + note;
}

function glossary(repo) {
  const md = readFileSync(join(repo, 'docs', 'option-rules.md'), 'utf8');
  const table = (head) => md.split(`## ${head}`)[1].split('\n## ')[0].split('\n')
    .filter((l) => l.startsWith('| ') && !/^\| (gate|rule) \|/.test(l)).map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
  return ['Distances are game pixels; `nearest` is the x gap to the nearest foe.', '', 'Gates:',
    ...table('Gates').map(([g, meaning]) => `- ${g}: ${meaning}`), '', 'Rules:',
    ...table('Rules').map(([id, options, when]) => `- ${id} (${options}): withheld when ${when}`)].join('\n');
}

export function gameContext({ repo, us, foe, manifest, forms = [us, foe] }) {
  const decide = manifest.decideEveryMs ?? 33;
  return `# The game and the harness

## The game
- Little Fighter 2 runs at 30 ticks a second. Positions are game pixels: x along the stage, z the depth on the ground (higher z is lower on screen). A hit lands only when the attacker's hitbox reaches the target in x and the two overlap in depth and height. About 16 pixels in depth is a common melee limit; individual hitboxes and moving attacks vary.
- Keys: left/right walk (twice quickly runs), up/down step in depth, A attacks, J jumps, D defends. Specials are D, then a direction (forward, up, down) or J, then A or J.
- Blocking (D, or the block pose) usually reduces damage to chip damage, but each blocked hit adds its guard cost to a meter that drains about 1 a tick. When the meter goes over ${GUARD_BREAK}, the guard breaks and the fighter is left open. The guard meter can also rise on an unblocked hit; use the blocked and guardBroken fields of the receipt to distinguish them. A blocked hit restarts the block pose, so a fighter blocking a string of punches stays in it until the string ends or the guard breaks.
- A fighter that is hit is stunned for some ticks; a heavy hit or enough hits knock it down, and it cannot act until it gets up. Ticks spent in a move, reeling, falling or lying down cannot be used to act.
- MP goes up to ${MP_CAP} and refills faster the lower the fighter's HP. Specials cost MP; a fighter short of MP cannot start them.

## The harness
- The student is asked one question at a time, with a minimum ${decide} ms gap and event-driven opportunities. The band names the active order and its source. The logged askedAt identifies which judgement supplied the active answer; deferred, waiting and dropped answers can have different dispositions.
- Reflexes act faster than the model: block an attack about to land or step off the line of a shot. Attack preparation can line up or brake, recorded as did. When a reflex has the keys, the source is "reflex" and the log gives its reason. "idle" means nothing pressed keys.
- An order is carried out as keys; an order whose keys are "-" pressed nothing that tick.
- A melee reach in the log is from the game data; the harness counts a hit as connecting at reach plus half a body width (${BODY_HALF} px).
- Options can be withheld from the model by the harness's rules, and the log names the rule:

${glossary(repo)}

## The fighters' moves (game data)
Guard cost is what the move adds to a blocker's guard meter. A move with a guard cost over ${GUARD_BREAK} breaks a fresh guard on its own. Damage lists each hit and the total when frame data provides a combo. Actual damage, including chip, comes from hit receipts. Distance-dependent shots list damage bands. The recorded harness commit is ${manifest.commit ?? "unknown"}; these move tables come from the current checkout, so historical differences are possible.

${[...new Set(forms.filter(Boolean))].map(moveTable).join('\n\n')}
`;
}
