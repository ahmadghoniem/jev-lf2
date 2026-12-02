/**
 * The paired game test's rules, shared by scripts/paired-series.mjs (plays) and scripts/paired-report.mjs (judges), and
 * checked by scripts/check-paired.mjs (housekeeping-1202.md C2; council lf2-s10 Seat C's design, lf2-s11's fixes).
 */
import { readFileSync, existsSync } from 'node:fs';

/** A fixed ring, each fighter against the one 1 and 3 places ahead (wrapping): 20 fixtures, each fighter twice. */
export const RING = ['Henry', 'Rudolf', 'John', 'Woody', 'Deep', 'Davis', 'Dennis', 'Freeze', 'Louis', 'Firen'];
export const FIXTURES = RING.flatMap((f, i) => [[f, RING[(i + 1) % RING.length]], [f, RING[(i + 3) % RING.length]]]);

/**
 * Which arm plays a fixture first: alternating in blocks of 5 fixtures, and the other way round in every even
 * repetition, so each fixture is played in both orders across two reps. (Part 2's formula added 20 fixtures a rep,
 * an even number of blocks, so rep 2 repeated rep 1's order on all 20: lf2-s11 Seats C and D.)
 */
export function armOrder(arms, i, rep) {
  return (Math.floor(i / 5) + (rep - 1)) % 2 === 0 ? arms : [...arms].reverse();
}

/** Two named shown arms, nothing else (no kept-baseline bypass). */
export function checkArms(arms) {
  if (!Array.isArray(arms) || arms.length !== 2) throw new Error('arms: exactly two');
  const names = new Set();
  for (const a of arms) {
    for (const k of ['name', 'url', 'model']) if (!a?.[k]) throw new Error(`arm ${JSON.stringify(a)} has no ${k}`);
    if ('baseline' in a || 'variant' in a || 'numbers' in a) throw new Error(`arm ${a.name}: baseline, variant and numbers are not arm settings (one shown copy)`);
    if (names.has(a.name)) throw new Error(`two arms named ${a.name}`);
    names.add(a.name);
  }
  if (arms[0].model === arms[1].model) throw new Error('both arms serve the same model');
  return arms;
}

/** What a series is pinned to; a resume with anything else is refused. */
export function seriesSpec({ arms, reps, seconds, commit }) {
  return { arms: arms.map(({ name, model }) => ({ name, model })), fixtures: FIXTURES, reps, seconds: String(seconds), difficulty: 'crazy', commit };
}

export function sameSpec(a, b) {
  const pick = ({ arms, fixtures, reps, seconds, difficulty }) => JSON.stringify({ arms, fixtures, reps, seconds, difficulty });
  return pick(a) === pick(b);
}

const parse = (l) => { try { return JSON.parse(l); } catch { return null; } };
export const readJournal = (file) => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map(parse).filter(Boolean) : []);
export const readManifest = (runsDir, run) => { try { return JSON.parse(readFileSync(`${runsDir}/${run}/manifest.json`, 'utf8')); } catch { return null; } };

/**
 * The finished games of a journal, each checked against its own manifest: the run exists and finished (won, lost or
 * time), it was played by the arm's pinned model, the fighter and enemy match, and no run is claimed by two keys.
 * Returns the good entries by key and the problems found; the series replays a key with a problem, the report fails.
 */
export function validGames(journal, spec, runsDir = 'runs') {
  const model = Object.fromEntries(spec.arms.map((a) => [a.name, a.model]));
  const good = new Map(), problems = [], owner = new Map();
  for (const r of journal) {
    if (!r.run || r.key.endsWith('#failed')) continue;
    const m = readManifest(runsDir, r.run);
    const why = !m ? 'no manifest'
      : !['won', 'lost', 'time'].includes(m.loop?.outcome) ? `not finished (${m.loop?.outcome})`
      : m.student?.model !== model[r.arm] ? `played by ${m.student?.model}, not ${model[r.arm]}`
      : m.student?.numbers !== 'shown' ? `copy ${m.student?.numbers}, not shown`
      : m.character !== r.fighter || m.vs !== r.vs ? `fixture ${m.character} v ${m.vs}, not ${r.fighter} v ${r.vs}`
      : owner.has(r.run) && owner.get(r.run) !== r.key ? `run also claimed by ${owner.get(r.run)}`
      : null;
    if (why) { problems.push({ key: r.key, run: r.run, why }); continue; }
    owner.set(r.run, r.key);
    good.set(r.key, r); // the latest good entry per key wins
  }
  return { good, problems };
}

/** Every key the spec needs: rep x fixture x arm. */
export function allKeys(spec) {
  const out = [];
  for (let rep = 1; rep <= spec.reps; rep++) for (const [f, vs] of spec.fixtures) for (const a of spec.arms) out.push(`${rep}|${f}|${vs}|${a.name}`);
  return out;
}
