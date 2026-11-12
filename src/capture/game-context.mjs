/**
 * What a video reviewer needs to know about the game and the harness before it watches a clip:
 * the rules of the game the harness plays by, how an order reaches the keys, and both fighters'
 * moves from the game data (`build/_profiles.json`). agy assumed Henry has a melee punch and
 * called a correct arrow shot at 300 px a mistake (batch 1, 2026-10-17); his plain attack fires
 * an arrow, which the move list says. Written per run to `clips/context.md` by
 * `scripts/review-clips.mjs` and sent with each clip (the user, 2026-10-18).
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { profileFor } from '../lf2data/tables.mjs';
import { GUARD_BREAK } from '../executor/reflex.mjs';
import { DECIDE_EVERY_MS } from '../executor/loop.mjs';
import { MP_CAP } from '../state/fields.mjs';
import { REACH_SLACK } from '../lf2data/frames.mjs';

const DIR = { F: 'forward', U: 'up', D: 'down' };
const KEY = { a: 'A', j: 'J' };

/** A move's keys as the player presses them: "D → forward → A", "run + A". */
function keysOf(input) {
  if (/^[FUD][aj]$/.test(input)) return `D → ${DIR[input[0]]} → ${KEY[input[1]]}`;
  if (input === 'ja') return 'D → J → A';
  return input.split('+').map((k) => KEY[k] ?? k).join(' + ');
}

/** Reach for a melee move, range and damage by distance for a shot. */
function reachOf(m) {
  if (m.kind === 'melee') return `melee, reach ${m.hitReach ?? m.reach}${m.leaps ? `, leaps forward about ${m.travel}` : ''}`;
  if (m.kind === 'utility') return m.effect ? `utility (${m.effect})` : 'utility';
  const bands = m.falloff?.length > 1
    ? `; ${m.falloff.map((b) => `${b.injury} to ${b.to}`).join(', ')}` : '';
  return `shot (projectile)${m.range ? `, flies about ${m.range}` : ', flies until it hits'}${bands}`
    + `${m.homes ? ', homes in' : ''}${volleyOf(m)}`;
}

/** "5 shots at once, up to 10 while A is held (250 MP in all)": the volley's first burst and its most. */
function volleyOf(m) {
  const shots = m.volley?.shots;
  if (!shots?.length) return '';
  const first = shots.filter((s) => s.tick === shots[0].tick).length;
  const more = shots.length > first ? `, up to ${shots.length} while A is held (${shots.at(-1).mp} MP in all)` : '';
  return `, ${first} shot${first > 1 ? 's' : ''} at once${more}`;
}

function moveTable(name) {
  const p = profileFor(name);
  if (!p) return `No move data for ${name}.`;
  const seen = new Set();
  const rows = p.moves.filter((m) => !seen.has(m.name) && seen.add(m.name)).map((m) => [
    m.name, keysOf(m.input), reachOf(m), m.damage ?? '-', m.mp || 0, m.startupTicks ?? '-',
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

/** The option-rule glossary of docs/option-rules.md: the gates and the rules, one line each. */
function glossary(repo) {
  const md = readFileSync(join(repo, 'docs', 'option-rules.md'), 'utf8');
  const table = (head) => md.split(`## ${head}`)[1].split('\n## ')[0].split('\n')
    .filter((l) => l.startsWith('| ') && !/^\| (gate|rule) \|/.test(l)).map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
  return ['Distances are game pixels; `nearest` is the x gap to the nearest foe.', '', 'Gates:',
    ...table('Gates').map(([g, meaning]) => `- ${g}: ${meaning}`), '', 'Rules:',
    ...table('Rules').map(([id, options, when]) => `- ${id} (${options}): withheld when ${when}`)].join('\n');
}

export function gameContext({ repo, us, foe, manifest }) {
  const decide = manifest.decideEveryMs ?? DECIDE_EVERY_MS;
  return `# The game and the harness

## The game
- Little Fighter 2 runs at 30 ticks a second. Positions are game pixels: x along the stage, z the depth on the ground (higher z is lower on screen). A hit lands only when the attacker's hitbox reaches the target in x and the two are within about 16 in depth; standing off the foe's line in depth avoids its punches.
- Keys: left/right walk (twice quickly runs), up/down step in depth, A attacks, J jumps, D defends. Specials are D, then a direction (forward, up, down) or J, then A or J.
- Blocking (D, or the block pose) stops a hit's damage, but each blocked hit adds its guard cost to a meter that drains about 1 a tick. When the meter goes over ${GUARD_BREAK}, the guard breaks and the fighter is left open. A blocked hit restarts the block pose, so a fighter blocking a string of punches stays in it until the string ends or the guard breaks.
- A fighter that is hit is stunned for some ticks; a heavy hit or enough hits knock it down, and it cannot act until it gets up. Ticks spent in a move, reeling, falling or lying down cannot be used to act.
- MP goes up to ${MP_CAP} and refills faster the lower the fighter's HP. Specials cost MP; a fighter short of MP cannot start them.

## The harness
- The local student model is asked what to do every ${decide} ms and answers with one of the options offered; the band calls the result the order, with the source "drex". An answer takes effect a few ticks after its ask and is dropped if it arrives too late.
- Reflexes act faster than the model: block an attack or thrown weapon about to land, step off the line of a shot, walk into a dizzy enemy close by to grab it, and punch a held enemy until the model answers. When a reflex has the keys, the source is "reflex" and the log gives its reason. "idle" means nothing pressed keys.
- An order is carried out as keys; an order whose keys are "-" pressed nothing that tick.
- A melee reach in the log is from the game data; the harness allows ${REACH_SLACK} px of slack on it.
- Options can be withheld from the model by the harness's rules, and the log names the rule:

${glossary(repo)}

## The fighters' moves (game data)
Guard cost is what the move adds to a blocker's guard meter. A move with a guard cost over ${GUARD_BREAK} breaks a fresh guard on its own. Damage is per hit at its closest range; a shot whose damage falls with distance lists "damage to distance" bands.

${moveTable(us)}

${foe && foe.toLowerCase() !== us.toLowerCase() ? moveTable(foe) : ''}
`;
}
